'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/sge-backup-integral/index.ts'), 'utf8');
const client = fs.readFileSync(path.join(root, 'js/sge-backup-integral.js'), 'utf8');
const sync = fs.readFileSync(path.join(root, 'js/sge-sync.js'), 'utf8');
const noteSyncSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');

test('a exportação em lote pagina até à contagem total mesmo quando PostgREST limita cada resposta', () => {
  const batchAt = edge.indexOf('if(body.action==="export_batch")');
  const batchEnd = edge.indexOf('if(body.action!=="export_page")', batchAt);
  assert.ok(batchAt >= 0 && batchEnd > batchAt);
  const batch = edge.slice(batchAt, batchEnd);
  assert.match(batch, /let pageSize=cursor\?Number\(cursor\.page_size\|\|1000\):1000/);
  assert.match(batch, /let pageLimit=pageSize/);
  assert.match(batch, /query\.range\(offset,offset\+pageLimit-1\)/);
  assert.match(batch, /offset\+=pageRows\.length/);
  assert.match(batch, /pageRows\.length<pageLimit&&offset<Number\(total\)\)pageSize=pageRows\.length/);
  assert.match(batch, /if\(!pageRows\.length&&offset<Number\(total\)\)/);
  assert.match(batch, /offset===Number\(total\)/);
  assert.doesNotMatch(batch, /pageRows\.length\s*<\s*pageLimit\s*\)\s*break/);

  // Simula max-rows=350 com bloco pedido de 1000: nenhum offset é saltado.
  const total = 2407, serverMaxRows = 350;
  let offset = 0, calls = 0, pageSize = 1000;
  while (offset < total) {
    const returned = Math.min(serverMaxRows, pageSize, total - offset);
    assert.ok(returned > 0);
    offset += returned;
    if (returned < pageSize && offset < total) pageSize = returned;
    calls++;
  }
  assert.equal(offset, total);
  assert.equal(calls, 7);
});

test('cada invocação limita páginas, bytes e tempo e devolve cursor de continuação', () => {
  const batchAt = edge.indexOf('if(body.action==="export_batch")');
  const batchEnd = edge.indexOf('if(body.action!=="export_page")', batchAt);
  const batch = edge.slice(batchAt, batchEnd);
  assert.match(batch, /Math\.min\(12,Number\(body\.max_pages\)\|\|8\)/);
  assert.match(batch, /Math\.min\(8\*1024\*1024,Number\(body\.max_bytes\)\|\|5\*1024\*1024\)/);
  assert.match(batch, /Math\.min\(10000,Number\(body\.max_ms\)\|\|8500\)/);
  assert.match(batch, /const responseReserve=4096/);
  assert.match(batch, /pageBytes>maxBytes-responseReserve-usedBytes/);
  assert.match(batch, /AbortSignal\.timeout/);
  assert.match(batch, /signal\.aborted&&pages>0/);
  assert.match(batch, /pageTimedOut\|\|batchBudgetReached/);
  assert.match(batch, /next_cursor:complete\?null:\{table,offset,total,page_size:pageSize\}/);
  assert.match(batch, /complete,next_cursor/);
  assert.match(client, /max_pages:12/);
});

test('uma falha a meio ou uma resposta parcial impede a criação do ZIP', () => {
  assert.match(client, /if \(error \|\| !data \|\| data\.error\)/);
  assert.match(client, /exportação parcial/);
  assert.match(client, /a contagem total mudou durante a exportação/);
  assert.match(client, /cursor de continuação inválido ou sem progresso/);
  assert.match(client, /data\.next_cursor\.page_size/);
  assert.match(client, /Backup interrompido: não foi possível garantir a recolha integral/);
});

test('a exportação valida chaves primárias e completude antes de adicionar a tabela ao ZIP', () => {
  assert.match(client, /const seenKeys = new Set\(\)/);
  assert.match(client, /foi detectada uma chave primária repetida/);
  assert.match(client, /registo sem chave primária válida/);
  assert.match(client, /pk\.some\(field => row\[field\] === null \|\| row\[field\] === undefined\)/);
  assert.match(client, /rows\.length !== expectedCount/);
  assert.match(client, /files\[path\] = JSON\.stringify\(rows\)/);
});

test('há um bloqueio exclusivo entre separadores e contra duplo clique', () => {
  assert.match(client, /_backupExportActive/);
  assert.match(client, /navigator\.locks\.request\('sge-backup-integral-export'/);
  assert.match(client, /ifAvailable:true/);
  assert.match(client, /Já existe uma exportação integral em curso noutro separador/);
});

test('a autenticação VIP e a validação da sessão continuam a ocorrer uma vez por invocação', () => {
  assert.equal((edge.match(/await requireVip\(req\)/g) || []).length, 1);
  assert.match(edge, /caller\.auth\.getUser\(token\)/);
  assert.match(edge, /data\.user\.email/);
  assert.match(edge, /profile\.role!==\"admin\"\|\|profile\.status!==\"active\"/);
});

test('o formato ZIP e os blocos de restauro de 500 linhas permanecem compatíveis com backups antigos', () => {
  assert.match(client, /const CHUNK = 500/);
  assert.match(client, /const RESTORE_STAGE_MAX_ROWS = 500/);
  assert.match(client, /function buildLegacyRestoreStageBatches\(rows\)/);
  assert.match(client, /selectRestoreStageBatches\(rows,stagedMap,table\)/);
  assert.match(client, /manifest\.format!=='SGE_BACKUP_INTEGRAL'/);
  assert.match(client, /\['2\.0\.0','3\.0\.0'\]/);
  assert.match(client, /p_chunk_index:task\.index/);
});

function extractRequireVip() {
  const start = edge.indexOf('async function requireVip(req:Request)');
  const end = edge.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start);
  const source = edge.slice(start, end).replace('async function requireVip(req:Request)', 'async function requireVip(req)');
  return new Function('createClient', 'url', 'anon', 'admin', 'return (' + source + ')');
}

function mockVip({ user, authError, profile, profileError }) {
  let authCalls = 0, profileReads = 0;
  const createClient = () => ({
    auth: { getUser: async () => { authCalls++; return { data: { user }, error: authError || null }; } }
  });
  const admin = {
    from(table) {
      assert.equal(table, 'profiles');
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => { profileReads++; return { data: profile || null, error: profileError || null }; }
      };
    }
  };
  const factory = extractRequireVip();
  return {
    requireVip: factory(createClient, 'https://example.supabase.co', 'anon-test', admin),
    get authCalls() { return authCalls; },
    get profileReads() { return profileReads; }
  };
}

test('a sessão expirada e um utilizador não VIP são rejeitados antes de ler o perfil', async () => {
  const request = { headers: { get: () => 'Bearer test-token' } };
  const expired = mockVip({ user: null, authError: new Error('expired') });
  await assert.rejects(() => expired.requireVip(request), /Sessão inválida ou expirada/);
  assert.equal(expired.authCalls, 1);
  assert.equal(expired.profileReads, 0);

  const nonVip = mockVip({ user: { id: 'u-2', email: 'other@example.com' } });
  await assert.rejects(() => nonVip.requireVip(request), /Administrador VIP/);
  assert.equal(nonVip.authCalls, 1);
  assert.equal(nonVip.profileReads, 0);
});

test('o backup só aceita a conta VIP com perfil admin activo', async () => {
  const request = { headers: { get: () => 'Bearer test-token' } };
  const inactive = mockVip({
    user: { id: 'vip-id', email: 'macrinondimba@gmail.com' },
    profile: { id: 'vip-id', role: 'admin', status: 'disabled' }
  });
  await assert.rejects(() => inactive.requireVip(request), /Administrador VIP activo/);
  assert.equal(inactive.profileReads, 1);

  const active = mockVip({
    user: { id: 'vip-id', email: 'macrinondimba@gmail.com' },
    profile: { id: 'vip-id', role: 'admin', status: 'active' }
  });
  const user = await active.requireVip(request);
  assert.equal(user.id, 'vip-id');
  assert.equal(active.authCalls, 1);
  assert.equal(active.profileReads, 1);
});

test('o modelo de 113 mil linhas mantém todos os offsets e agrupa até 12 páginas mesmo com max-rows inferior a 1000', () => {
  for (const serverMaxRows of [1000, 500, 350, 200]) {
    const total = 113000;
    let offset = 0, pageSize = 1000, pages = 0, batches = 0, pagesInBatch = 0;
    while (offset < total) {
      const returned = Math.min(serverMaxRows, pageSize, total - offset);
      assert.ok(returned > 0);
      offset += returned;
      pages++;
      pagesInBatch++;
      if (returned < pageSize && offset < total) pageSize = returned;
      if (pagesInBatch === 12 || offset === total) {
        batches++;
        pagesInBatch = 0;
      }
    }
    const oldInvocations = Math.ceil(total / Math.min(500, serverMaxRows));
    assert.equal(offset, total);
    assert.ok(batches < oldInvocations * 0.2);
  }
});

test('a Edge Function distingue sessão inválida (401), utilizador não VIP (403) e erro interno (500)', () => {
  assert.match(edge, /Sessão não autenticada\."\),\{status:401\}/);
  assert.match(edge, /Sessão inválida ou expirada\."\),\{status:401\}/);
  assert.match(edge, /Operação reservada ao Administrador VIP\."\),\{status:403\}/);
  assert.match(edge, /const status=Number\(\(error as any\)\?\.status\)\|\|500/);
});


function createBatchRunner() {
  const start = edge.indexOf('if(body.action==="export_batch"){');
  const end = edge.indexOf('if(body.action!=="export_page")', start);
  assert.ok(start >= 0 && end > start);
  const source = edge.slice(start, end)
    .replace(',rows:unknown[]=[];', ',rows=[];')
    .replace('let pageRows:unknown[]=[];', 'let pageRows=[];')
    .replace(' as unknown[]', '');
  return new Function('body', 'admin', 'TABLES', 'EXCLUDED', 'response', 'scrub', 'performance', 'AbortSignal', 'TextEncoder',
    'return (async () => {' + source + ' return null; })();');
}

function createMockAdmin(rows, serverMaxRows, options = {}) {
  let failed = false;
  return {
    from() {
      let start = 0, end = 0, countRequested = false;
      const query = {
        select(_columns, config) { countRequested = !!(config && config.count === 'exact'); return this; },
        order() { return this; },
        range(from, to) { start = from; end = to; return this; },
        abortSignal(signal) {
          if (options.timeoutAt === start && !failed) {
            failed = true;
            signal.aborted = true;
            return Promise.resolve({ data: null, error: { message: 'aborted' }, count: null });
          }
          if (options.errorAt === start) {
            return Promise.resolve({ data: null, error: { message: 'database unavailable', code: '08006' }, count: null });
          }
          if (options.emptyAt === start) {
            return Promise.resolve({ data: [], error: null, count: countRequested ? rows.length : null });
          }
          const stop = Math.min(end + 1, start + serverMaxRows, rows.length);
          return Promise.resolve({
            data: rows.slice(start, stop),
            error: null,
            count: countRequested ? rows.length : null
          });
        }
      };
      return query;
    }
  };
}

async function runBatch(runner, rows, serverMaxRows, cursor = null, options = {}) {
  const admin = createMockAdmin(rows, serverMaxRows, options);
  const result = await runner(
    { action: 'export_batch', table: 'records', cursor, max_pages: 12, max_bytes: 5 * 1024 * 1024, max_ms: 8500 },
    admin,
    [['records', ['id']]],
    new Set(),
    (status, data) => ({ status, data }),
    value => value,
    { now: (() => { let n = 0; return () => n++; })() },
    { timeout: () => ({ aborted: false }) },
    class TestTextEncoder { encode(value) { return new Uint8Array(String(value).length); } }
  );
  return result;
}

test('a implementação real export_batch recolhe 113 mil linhas sem saltos com max-rows de 1000, 500, 350 e 200', async () => {
  const runner = createBatchRunner();
  for (const serverMaxRows of [1000, 500, 350, 200]) {
    const rows = Array.from({ length: 113000 }, (_, id) => ({ id }));
    let cursor = null, offset = 0, invocations = 0, exported = [];
    do {
      const result = await runBatch(runner, rows, serverMaxRows, cursor);
      assert.equal(result.status, 200);
      assert.equal(result.data.offset, offset);
      exported.push(...result.data.rows);
      offset += result.data.returned;
      cursor = result.data.next_cursor;
      invocations++;
      assert.ok(invocations < 1000);
    } while (cursor);
    assert.equal(exported.length, rows.length);
    assert.equal(exported[0].id, 0);
    assert.equal(exported[exported.length - 1].id, rows.length - 1);
    for (let i = 1; i < exported.length; i++) assert.equal(exported[i].id, i);
    const oldCalls = Math.ceil(rows.length / Math.min(500, serverMaxRows));
    assert.ok(invocations <= oldCalls * 0.2);
  }
});

test('a falha temporária a meio do lote devolve cursor e permite continuar sem repetir nem saltar linhas', async () => {
  const runner = createBatchRunner();
  const rows = Array.from({ length: 1200 }, (_, id) => ({ id }));
  const first = await runBatch(runner, rows, 100, null, { timeoutAt: 200 });
  assert.equal(first.status, 200);
  assert.equal(first.data.complete, false);
  assert.equal(first.data.returned, 200);
  assert.equal(first.data.next_cursor.offset, 200);

  let cursor = first.data.next_cursor, exported = [...first.data.rows];
  while (cursor) {
    const next = await runBatch(runner, rows, 100, cursor);
    exported.push(...next.data.rows);
    cursor = next.data.next_cursor;
  }
  assert.equal(exported.length, rows.length);
  for (let i = 0; i < exported.length; i++) assert.equal(exported[i].id, i);
});

test('uma falha real da Data API não é convertida em exportação completa', async () => {
  const runner = createBatchRunner();
  const rows = Array.from({ length: 1200 }, (_, id) => ({ id }));
  await assert.rejects(
    () => runBatch(runner, rows, 100, null, { errorAt: 200 }),
    /Falha ao exportar records: database unavailable/
  );
});


test('o limite de bytes reduz o tamanho das páginas e mantém o cursor sem perda', async () => {
  const runner = createBatchRunner();
  const rows = Array.from({ length: 300 }, (_, id) => ({ id, payload: 'x'.repeat(20000) }));
  const first = await runBatch(runner, rows, 1000);
  assert.equal(first.status, 200);
  assert.ok(first.data.bytes < 5 * 1024 * 1024);
  assert.ok(first.data.returned > 0 && first.data.returned < rows.length);
  assert.equal(first.data.next_cursor.offset, first.data.returned);
  const second = await runBatch(runner, rows, 1000, first.data.next_cursor);
  const exported = [...first.data.rows, ...second.data.rows];
  assert.equal(second.data.complete, true);
  assert.equal(exported.length, rows.length);
  for (let i = 0; i < exported.length; i++) assert.equal(exported[i].id, i);
});

test('uma página vazia antes da contagem total falha em vez de declarar completude', async () => {
  const runner = createBatchRunner();
  const rows = Array.from({ length: 1200 }, (_, id) => ({ id }));
  await assert.rejects(
    () => runBatch(runner, rows, 100, null, { emptyAt: 0 }),
    /terminou antes da contagem total/
  );
});


function testScrub(value) {
  if (Array.isArray(value)) return value.map(testScrub);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (!/(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)/i.test(key)) {
      out[key] = testScrub(item);
    }
  }
  return out;
}

function extractCfgRestore() {
  const start = client.indexOf("const cfgRows=parsed['dados/cfg.json']||[];");
  const end = client.indexOf("for(const store of ['sync_queue','sync_deletions'])", start);
  assert.ok(start >= 0 && end > start, 'O bloco de restauro cfg deve existir.');
  const source = client.slice(start, end);
  return new Function('parsed', 'local', 'dbPut', 'window', 'scrub', 'updateProgress',
    'return (async () => {' + source + ' return { cfgByKey, mainSettings }; })();');
}

test('a fotografia remota do ZIP prevalece sobre cfg local não pendente com timestamp posterior', async () => {
  const applied = [];
  let appliedSettings = null;
  const run = extractCfgRestore();
  const result = await run(
    {
      'dados/cfg.json': [{
        id: 'main',
        data: { v: { escola: 'Escola da origem', directores: [{ classe: '7', turma: 'A', nome: 'Director da origem' }] }, _updatedAt: 100 }
      }],
      'dados/config.json': []
    },
    {
      cfg: [{ id: 'main', k: 'main', v: { escola: 'Snapshot local desactualizado', directores: [] }, _updatedAt: 200 }],
      sync_deletions: [],
      sync_queue: []
    },
    async (store, row) => { applied.push({ store, row }); },
    { _sgeApplyRemoteSettings: value => { appliedSettings = value; } },
    testScrub,
    () => {}
  );

  assert.equal(result.mainSettings.v.escola, 'Escola da origem');
  assert.equal(result.mainSettings.v.directores[0].nome, 'Director da origem');
  assert.equal(applied.length, 1);
  assert.equal(applied[0].store, 'cfg');
  assert.equal(applied[0].row.v.directores[0].nome, 'Director da origem');
  assert.equal(appliedSettings.directores[0].nome, 'Director da origem');
});

test('uma configuração cfg local pendente prevalece sobre o ZIP até à sincronização', async () => {
  const applied = [];
  const run = extractCfgRestore();
  const result = await run(
    {
      'dados/cfg.json': [{
        id: 'main',
        data: { v: { escola: 'Escola do ZIP', directores: [] }, _updatedAt: 100 }
      }],
      'dados/config.json': []
    },
    {
      cfg: [{
        id: 'main', k: 'main',
        v: { escola: 'Alteração local pendente', directores: [{ classe: '7', turma: 'A', nome: 'Director local' }] },
        _updatedAt: 200, _syncPending: true
      }],
      sync_deletions: [],
      sync_queue: [{
        id: 'cfg/main', recordId: 'main', store: 'cfg', table: 'cfg',
        data: {
          id: 'main', k: 'main',
          v: { escola: 'Alteração mais recente na fila', directores: [{ classe: '7', turma: 'A', nome: 'Director da fila' }] },
          _updatedAt: 300, _syncPending: true
        }
      }]
    },
    async (store, row) => { applied.push({ store, row }); },
    { _sgeApplyRemoteSettings: () => {} },
    testScrub,
    () => {}
  );

  assert.equal(result.mainSettings.v.escola, 'Alteração mais recente na fila');
  assert.equal(result.mainSettings.v.directores[0].nome, 'Director da fila');
  assert.equal(result.mainSettings._syncPending, true);
  assert.equal(applied[0].row.v.escola, 'Alteração mais recente na fila');
});

test('uma configuração cfg sem fila mas marcada _syncPending também mantém o conteúdo local', async () => {
  const run = extractCfgRestore();
  const result = await run(
    {
      'dados/cfg.json': [{
        id: 'main',
        data: { v: { escola: 'Escola do ZIP', directores: [] }, _updatedAt: 100 }
      }],
      'dados/config.json': []
    },
    {
      cfg: [{
        id: 'main', k: 'main',
        v: { escola: 'Alteração local sem fila', directores: [{ classe: '8', turma: 'B', nome: 'Director pendente' }] },
        _updatedAt: 200, _syncPending: true
      }],
      sync_deletions: [],
      sync_queue: []
    },
    async () => {},
    { _sgeApplyRemoteSettings: () => {} },
    testScrub,
    () => {}
  );

  assert.equal(result.mainSettings.v.escola, 'Alteração local sem fila');
  assert.equal(result.mainSettings.v.directores[0].nome, 'Director pendente');
  assert.equal(result.mainSettings._syncPending, true);
});

test('uma eliminação local autorizada não é revertida pela linha cfg ainda presente na IndexedDB', async () => {
  const run = extractCfgRestore();
  const result = await run(
    {
      'dados/cfg.json': [{
        id: 'main',
        data: { v: { escola: 'Escola do ZIP', directores: [] }, _updatedAt: 100 }
      }],
      'dados/config.json': []
    },
    {
      cfg: [{ id: 'main', k: 'main', v: { escola: 'Configuração eliminada' }, _updatedAt: 200 }],
      sync_deletions: [{ id: 'cfg/main', store: 'cfg', recordId: 'main', deletedByRole: 'admin' }],
      sync_queue: []
    },
    async () => {},
    {},
    testScrub,
    () => {}
  );

  assert.equal(result.cfgByKey.has('main'), false);
  assert.equal(result.mainSettings, undefined);
});

test('o restauro mantém configurações locais que não existem no ZIP', async () => {
  const applied = [];
  const run = extractCfgRestore();
  const result = await run(
    { 'dados/cfg.json': [], 'dados/config.json': [] },
    {
      cfg: [{ id: 'local-only', k: 'local-only', v: { custom: true }, _updatedAt: 300 }],
      sync_deletions: [],
      sync_queue: []
    },
    async (store, row) => { applied.push({ store, row }); },
    {},
    testScrub,
    () => {}
  );

  assert.equal(result.cfgByKey.get('local-only').v.custom, true);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].row.v.custom, true);
});


class TestTextEncoder {
  encode(value) {
    const encoded = encodeURIComponent(String(value));
    return new Uint8Array(encoded.replace(/%[0-9A-F]{2}/gi, 'x').length);
  }
}

function extractRestoreStageBatchers() {
  const start = client.indexOf('const RESTORE_STAGE_MAX_ROWS = 500;');
  const end = client.indexOf('async function restoreRemote', start);
  assert.ok(start >= 0 && end > start, 'As funções de divisão dos blocos de restauro devem existir.');
  const source = client.slice(start, end);
  return new Function('TextEncoder', source +
    ' return { buildRestoreStageBatches, buildLegacyRestoreStageBatches, selectRestoreStageBatches };'
  )(TestTextEncoder);
}

test('o staging remoto limita os blocos por bytes sem perder linhas nem exceder 500 registos', () => {
  const { buildRestoreStageBatches } = extractRestoreStageBatchers();
  const rows = Array.from({ length: 896 }, (_, id) => ({
    id: String(id),
    raw_student_data: { full_name: 'Aluno '.repeat(4) + 'x'.repeat(18000) }
  }));
  const batches = buildRestoreStageBatches(rows);
  assert.ok(batches.length > 2);
  assert.equal(batches.reduce((total, block) => total + block.length, 0), rows.length);
  assert.ok(batches.every(block => block.length > 0 && block.length <= 500));
  for (const block of batches) {
    const bytes = new TestTextEncoder().encode(JSON.stringify(block)).length;
    assert.ok(bytes <= 512 * 1024, 'Um bloco excedeu 512 KiB: ' + bytes);
  }
  const restored = batches.flat();
  for (let index = 0; index < rows.length; index++) assert.equal(restored[index].id, rows[index].id);
});

test('a tabela de linhas de importação (2.416 registos grandes) é dividida em blocos seguros', () => {
  const { buildRestoreStageBatches } = extractRestoreStageBatchers();
  const raw = { full_name: 'x'.repeat(18000) };
  const rows = Array.from({ length: 2416 }, (_, id) => ({ id: String(id), raw_student_data: raw }));
  const batches = buildRestoreStageBatches(rows);
  assert.equal(batches.reduce((total, block) => total + block.length, 0), rows.length);
  assert.ok(batches.length > 40);
  assert.ok(batches.every(block => block.length <= 500));
  for (const block of batches) {
    assert.ok(new TestTextEncoder().encode(JSON.stringify(block)).length <= 512 * 1024);
  }
});

test('tabelas pequenas mantêm blocos de 500 linhas e são compatíveis com restauros anteriores', () => {
  const { buildRestoreStageBatches, selectRestoreStageBatches } = extractRestoreStageBatchers();
  const rows = Array.from({ length: 1201 }, (_, id) => ({ id }));
  const batches = buildRestoreStageBatches(rows);
  assert.equal(batches.length, 3);
  assert.equal(batches[0].length, 500);
  assert.equal(batches[1].length, 500);
  assert.equal(batches[2].length, 201);

  // Um worker pode concluir o bloco 1 antes do bloco 0. Como a divisão
  // adaptativa e a antiga são idênticas, a retoma continua determinística.
  const staged = new Map([['small:1', 500]]);
  const resumed = selectRestoreStageBatches(rows, staged, 'small');
  assert.equal(resumed[0].length, 500);
  assert.equal(resumed[1].length, 500);
  assert.equal(resumed[2].length, 201);
});

test('a retoma reconhece blocos antigos de 500 linhas e blocos adaptativos por bytes', () => {
  const { buildRestoreStageBatches, selectRestoreStageBatches } = extractRestoreStageBatchers();
  const rows = Array.from({ length: 896 }, (_, id) => ({
    id: String(id),
    raw_student_data: { full_name: 'x'.repeat(18000) }
  }));
  const adaptive = buildRestoreStageBatches(rows);
  const legacyStaged = new Map([['archive:0', 500], ['archive:1', 396]]);
  const legacyResume = selectRestoreStageBatches(rows, legacyStaged, 'archive');
  assert.equal(legacyResume.length, 2);
  assert.equal(legacyResume[0].length, 500);
  assert.equal(legacyResume[1].length, 396);

  const adaptiveStaged = new Map(adaptive.slice(0, 3).map((block, index) => ['archive:' + index, block.length]));
  const adaptiveResume = selectRestoreStageBatches(rows, adaptiveStaged, 'archive');
  assert.equal(adaptiveResume.length, adaptive.length);
  for (let index = 0; index < adaptive.length; index++) {
    assert.equal(adaptiveResume[index].length, adaptive[index].length);
  }
});


function extractProgressHelpers(document, timers) {
  const start=client.indexOf('  // Painel não modal;');
  const end=client.indexOf('  async function client()',start);
  assert.ok(start>=0&&end>start);
  const source=client.slice(start,end);
  return new Function('document','console','setTimeout','clearTimeout',
    source+' return {updateProgress,finishProgress,finishRestoreProgress};'
  )(document,{debug(){}},timers.setTimeout,timers.clearTimeout);
}

test('o painel flutuante acompanha exportação e importação sem interceptar a interface', () => {
  const nodes=[];
  const children={
    '[data-role="title"]':{textContent:''},
    '[data-role="detail"]':{textContent:''},
    '[data-role="percent"]':{textContent:''},
    '[data-role="bar"]':{style:{width:'',background:''}}
  };
  const document={
    body:{appendChild(node){nodes.push(node);},contains(node){return nodes.includes(node);}},
    createElement(){return {
      style:{cssText:'',display:''},attrs:{},setAttribute(key,value){this.attrs[key]=value;},
      innerHTML:'',querySelector(selector){return children[selector];}
    };}
  };
  let pendingTimer=null;
  const timers={
    setTimeout(callback,ms){pendingTimer={callback,ms};return 1;},
    clearTimeout(){pendingTimer=null;}
  };
  const {updateProgress,finishProgress,finishRestoreProgress}=extractProgressHelpers(document,timers);
  updateProgress('A exportar backup','alunos · 30/100 registos',30);
  const panel=nodes[0];
  assert.ok(panel);
  assert.equal(panel.style.display,'block');
  assert.match(panel.style.cssText,/pointer-events:none/);
  const panelZ=Number(panel.style.cssText.match(/z-index:(\d+)/)?.[1]);
  const modalZ=Number(styles.match(/\.mo\{[^}]*z-index:(\d+)/)?.[1]);
  const loginZ=Number(styles.match(/#login-screen\{[^}]*z-index:(\d+)/)?.[1]);
  assert.ok(Number.isFinite(panelZ)&&Number.isFinite(modalZ)&&Number.isFinite(loginZ));
  assert.ok(panelZ>modalZ&&panelZ>loginZ,'o painel deve ficar acima dos modais e do ecrã de autenticação');
  assert.equal(children['[data-role="title"]'].textContent,'A exportar backup');
  assert.equal(children['[data-role="percent"]'].textContent,'30%');
  assert.equal(children['[data-role="bar"]'].style.width,'30%');

  finishProgress('Exportação interrompida','Ligação perdida',true);
  assert.equal(children['[data-role="percent"]'].textContent,'30%');
  assert.equal(children['[data-role="bar"]'].style.background,'#dc6b6b');
  assert.equal(pendingTimer.ms,9000);
  pendingTimer.callback();
  assert.equal(panel.style.display,'none');

  updateProgress('A importar ZIP','A validar ficheiros',20);
  finishProgress('Importação concluída','Recuperação local concluída',false);
  assert.equal(children['[data-role="percent"]'].textContent,'100%');
  assert.equal(children['[data-role="bar"]'].style.background,'#16a36a');
  assert.equal(pendingTimer.ms,4500);
  pendingTimer.callback();
  assert.equal(panel.style.display,'none');

  updateProgress('A preparar restauro remoto','Diagnóstico',88);
  finishRestoreProgress('Importação',{status:'blocked'});
  assert.equal(children['[data-role="percent"]'].textContent,'88%');
  assert.equal(children['[data-role="bar"]'].style.background,'#d69e2e');
  assert.match(children['[data-role="title"]'].textContent,/requer atenção/);
  assert.equal(pendingTimer.ms,9000);

  finishRestoreProgress('Importação',{status:'committed_with_asset_errors'});
  assert.equal(children['[data-role="percent"]'].textContent,'100%');
  assert.equal(children['[data-role="bar"]'].style.background,'#d69e2e');

  finishRestoreProgress('Importação',{status:'committed'});
  assert.equal(children['[data-role="percent"]'].textContent,'100%');
  assert.equal(children['[data-role="bar"]'].style.background,'#16a36a');

  finishRestoreProgress('Importação',{status:'not_performed'});
  assert.equal(children['[data-role="percent"]'].textContent,'100%');
  assert.equal(children['[data-role="bar"]'].style.background,'#d69e2e');
  assert.match(children['[data-role="detail"]'].textContent,/não inclui restauro remoto/);
});

test('notas de ZIP sem commit remoto confirmado entram na fila manual como criação segura', () => {
  assert.match(client, /const restoredNotesForSync=\[\]/);
  assert.match(client, /if\(!remoteCommitted&&restoredNotesForSync\.length\)/);
  assert.match(client, /registarNotaImportada\(note,\{createOnly:true\}\)/);
  assert.match(client, /notesQueuedForSync=queued/);
  assert.match(sync, /async function _registerImportedNote\(note, options\)/);
  assert.match(sync, /const forceCreate = !!\(options && options\.createOnly\)/);
  assert.match(sync, /_syncCreatePending: forceCreate \|\| !previous/);
  assert.match(sync, /createOnly: !!noteData\._syncCreatePending/);
  assert.match(sync, /_dbGet\('sync_queue', 'notas\/' \+ String\(note\.id\)\)/);
  assert.match(sync, /queuedData\._syncMutationId !== pending\._syncMutationId/);
  assert.match(sync, /queuedData\._syncCreatePending !== true/);
  assert.match(sync, /_NOTE_SYNC_FIELDS\.every\(field => Object\.is/);
  assert.match(sync, /if \(opts\.pendingOnly\) \{\s*await _loadPersistedWriteQueue\(\)/);
  assert.match(sync, /const result = await _sendLocalRecords\(aEnviar\)/);
  assert.match(noteSyncSql, /ELSIF COALESCE\(\(v_item->>'createOnly'\)::boolean, false\) THEN/);
  assert.match(noteSyncSql, /A nota marcada para criação já existe no servidor/);
});

test('o progresso dos registos locais usa o total realmente preparado por tabela', () => {
  assert.match(client, /const restoredTotal=restoredRows\.length/);
  assert.match(client, /const tableFraction=restoredTotal\?\(rowIndex\+1\)\/restoredTotal:1/);
  assert.doesNotMatch(client, /operationalTotal|operationalDone/);
});
