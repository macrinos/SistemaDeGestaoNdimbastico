import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/mobile.js', import.meta.url), 'utf8');

function load({ remote, local, localAno = '2026/2027', rpcMissing = false, rpcAvailable = true }) {
  const noop = () => {};
  const element = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    setAttribute: noop, addEventListener: noop, appendChild: noop, prepend: noop, remove: noop,
    querySelector: () => null, querySelectorAll: () => [], dataset: {}, innerHTML: '' });
  const document = { addEventListener: noop, getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], createElement: element, head: element(), body: element(), documentElement: element(),
    readyState: 'loading' };
  // Servidor simulado: filtra por ano quando recebe .filter('data->>anoLectivo','eq',ano).
  const makeRequest = (table, initialYear = null, initialError = null) => {
    let year = initialYear;
    const request = { select: () => request, eq: () => request, limit: () => request,
      order: () => request, range: () => request,
      filter(field, op, value) { year = value; return request; },
      then(resolve) {
        if (initialError) return resolve({ count: null, data: null, error: initialError });
        if (table === 'cfg') return resolve({ data: [{ id: 'main', data: { v: { ano: remote.ano } } }], error: null });
        const rows = remote[table].filter(row => !year || row.anoLectivo === year);
        return resolve({ count: rows.length, data: null, error: null });
      } };
    return request;
  };
  const client = {
    from(table) { return makeRequest(table); }
  };
  if (rpcAvailable) {
    client.rpc = (name, args) => {
      if (name !== 'sge_sync_visible_notes') throw new Error('RPC inesperada: ' + name);
      const error = rpcMissing ? { code: 'PGRST202', message: 'Could not find the function public.sge_sync_visible_notes in the schema cache' } : null;
      return makeRequest('notas', args && args.p_ano_lectivo || null, error);
    };
  }
  const window = { S: { ano: localAno }, _SB: { db: { _supabaseClient: client } }, addEventListener: noop,
    dbAll: async store => local[store] || [], matchMedia: () => ({ matches: false, addEventListener: noop }), setTimeout: noop };
  window.window = window;
  vm.runInNewContext(source, { window, document, navigator: { onLine: true, serviceWorker: { register: async () => ({ addEventListener: noop, update: noop }), addEventListener: noop, ready: new Promise(() => {}), controller: null, getRegistration: async () => undefined } }, console,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, setTimeout: noop, clearTimeout: noop,
    setInterval: noop, requestAnimationFrame: noop, location: { reload: noop }, Notification: undefined }, { filename: 'mobile.js' });
  return window;
}

const rows = (n, ano, prefix) => Array.from({ length: n }, (_, i) => ({ id: prefix + i, anoLectivo: ano }));

test('cache local vazia com servidor cheio é detectada como incompleta (caso da captura)', async () => {
  const win = load({ remote: { ano: '2026/2027', alunos: rows(300, '2026/2027', 'a'), notas: rows(900, '2026/2027', 'n') },
    local: { alunos: [], notas: [] } });
  const audit = await win._sgeMobileSyncAudit();
  assert.equal(audit.complete, false);
  assert.equal(audit.remoteAlunos, 300);
  assert.equal(audit.localAlunos, 0);
  assert.equal(audit.remoteNotas, 900);
});

test('cache local com o ano errado não conta para o ano lectivo remoto', async () => {
  const win = load({ remote: { ano: '2026/2027', alunos: rows(50, '2026/2027', 'a'), notas: rows(10, '2026/2027', 'n') },
    local: { alunos: rows(50, '2025/2026', 'a'), notas: rows(10, '2025/2026', 'n') }, localAno: '2025/2026' });
  const audit = await win._sgeMobileSyncAudit();
  assert.equal(audit.ano, '2026/2027');
  assert.equal(audit.localAlunos, 0);
  assert.equal(audit.complete, false);
});

test('base sem a RPC usa a leitura de notas protegida pela RLS', async () => {
  const win = load({ remote: { ano: '2026/2027', alunos: rows(12, '2026/2027', 'a'), notas: rows(27, '2026/2027', 'n') },
    local: { alunos: [], notas: [] }, rpcMissing: true });
  const audit = await win._sgeMobileSyncAudit();
  assert.equal(audit.remoteNotas, 27);
  assert.equal(audit.remoteNotasTodas, 27);
  assert.equal(audit.complete, false);
});

test('cache completa é aceite e o texto mostra os números reais', async () => {
  const win = load({ remote: { ano: '2026/2027', alunos: rows(5, '2026/2027', 'a'), notas: rows(8, '2026/2027', 'n') },
    local: { alunos: rows(5, '2026/2027', 'a'), notas: rows(8, '2026/2027', 'n') } });
  const audit = await win._sgeMobileSyncAudit();
  assert.equal(audit.complete, true);
});

test('servidor sem alunos do ano remoto mostra os totais para revelar desacerto de ano', async () => {
  const win = load({ remote: { ano: '2026/2027', alunos: rows(40, '2025/2026', 'a'), notas: rows(90, '2025/2026', 'n') },
    local: { alunos: [], notas: [] } });
  const audit = await win._sgeMobileSyncAudit();
  assert.equal(audit.remoteAlunos, 0);
  assert.equal(audit.remoteAlunosTodos, 40);
  assert.equal(audit.remoteNotasTodas, 90);
});

test('o botão Sync repete uma reconstrução forçada e só declara sucesso depois da auditoria', () => {
  const audit = source.indexOf('await _sgeMobileSyncAudit()');
  const force = source.indexOf("service.sincronizarAgora({ manual: true, force: true });\n          audit");
  const failure = source.indexOf("throw new Error('Os dados não foram todos descarregados.");
  const success = source.indexOf("'✅ Sincronização concluída. ' + (audit && audit.available");
  assert.ok(audit > 0 && force > audit && failure > force && success > failure);
  assert.match(source, /window\._invalidarCache\(\)/);
  assert.match(source, /loadDash/);
});
