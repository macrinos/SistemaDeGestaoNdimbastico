const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-transfer.js'), 'utf8');
const migrationSource = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261224202955_sge_selective_database_transfer_rpc.sql'), 'utf8');

function loadTransferApi() {
  const window = { addEventListener() {} };
  const document = { readyState: 'loading', getElementById() { return null; } };
  const context = { window, document, console, Set, Array, Object, String, Number, Error, Promise };
  vm.createContext(context);
  vm.runInContext(source, context);
  return window.SGEDatabaseTransfer;
}

test('manifesto só inclui tabelas explicitamente permitidas', () => {
  const api = loadTransferApi();
  const tables = Array.from(api.manifest, item => item.table);
  assert.ok(tables.includes('alunos'));
  assert.ok(tables.includes('notas'));
  assert.ok(tables.includes('academic_history_enrollments'));
  assert.ok(tables.includes('operational_year_import_batches'));
  for (const forbidden of ['profiles','users','teachers','teacher_permissions','sge_system_reset_state','sge_sync_changes','academic_year_archives','academic_year_restore_staging']) {
    assert.equal(tables.includes(forbidden), false, forbidden + ' não pode ser transferida por este fluxo.');
  }
});

test('manifesto do cliente coincide exactamente com a whitelist da RPC e o limite dos lotes', () => {
  const api = loadTransferApi();
  const block = migrationSource.match(/v_allowed_tables text\[\] := array\[([\s\S]*?)\n  \];/);
  assert.ok(block, 'A RPC deve declarar a whitelist de tabelas.');
  const serverTables = Array.from(block[1].matchAll(/'([^']+)'/g), match => match[1]);
  const clientTables = Array.from(api.manifest, item => item.table);
  assert.deepEqual(clientTables, serverTables);
  assert.match(source, /const CHUNK_SIZE = 250;/);
  assert.match(migrationSource, /if v_submitted > 250 then/);
  assert.match(migrationSource, /auth\.uid\(\) is null or not private\.is_admin_vip\(\)/);
  assert.match(migrationSource, /v_conflict_clause := 'ON CONFLICT DO NOTHING'/,
    'O modo skip deve preservar o destino perante qualquer restrição UNIQUE.');
  assert.match(migrationSource, /ON CONFLICT \(' \|\| v_pk_columns \|\| '\) DO UPDATE SET/,
    'O modo overwrite deve actualizar apenas colisões pela chave primária.');
});

test('ordem respeita dependências de Histórico Escolar e ano operacional', () => {
  const api = loadTransferApi();
  const order = Object.fromEntries(Array.from(api.manifest, item => [item.table, item.order]));
  assert.ok(order.academic_history_students < order.academic_history_import_rows);
  assert.ok(order.academic_history_imports < order.academic_history_import_rows);
  assert.ok(order.academic_history_curricula < order.academic_history_curriculum_disciplines);
  assert.ok(order.academic_history_import_rows < order.academic_history_enrollments);
  assert.ok(order.academic_history_enrollments < order.academic_history_grades);
  assert.ok(order.operational_year_import_batches < order.operational_year_import_pending_reviews);
  assert.ok(order.operational_year_roster_reconcile_batches < order.operational_year_roster_reconcile_items);
});

test('referências Auth são mapeadas para o VIP destino ou anuladas', () => {
  const api = loadTransferApi();
  const sourceVip = '11111111-1111-4111-8111-111111111111';
  const targetVip = '22222222-2222-4222-8222-222222222222';
  const row = {
    id: 'row-1',
    created_by: sourceVip,
    committed_by: '33333333-3333-4333-8333-333333333333',
    salvo_por: sourceVip,
    value: 'preserved'
  };
  const mapped = api.transformRow({
    auth: ['created_by','committed_by'],
    requiredAuth: ['salvo_por']
  }, row, sourceVip, targetVip);
  assert.equal(mapped.created_by, targetVip);
  assert.equal(mapped.committed_by, null);
  assert.equal(mapped.salvo_por, targetVip);
  assert.equal(mapped.value, 'preserved');
  assert.equal(row.committed_by, '33333333-3333-4333-8333-333333333333');
});


test('bloqueia transferência quando o projecto activo tem alterações pendentes', async () => {
  const window = {
    addEventListener() {},
    _SGE_ACTIVE_CFG: { projectId: 'source-project' },
    SGESync: { temAlteracoesPendentes: async () => true }
  };
  const document = { readyState: 'loading', getElementById() { return null; } };
  const context = { window, document, console, Set, Array, Object, String, Number, Error, Promise };
  vm.createContext(context);
  vm.runInContext(source, context);
  const pending = await window.SGEDatabaseTransfer.hasPendingLocalChanges('source-project');
  assert.equal(pending, true);
});


test('pré-visualiza e transfere Histórico Escolar usando VIP e sem escrever na origem', async () => {
  const writes = [];
  const VIP = 'macrinondimba@gmail.com';
  const window = {
    addEventListener() {},
    _SGE_ACTIVE_CFG: { projectId: 'source' },
    SGESync: { temAlteracoesPendentes: async () => false },
    _sgeProjectStorageKeyForProject: (base, id) => base + '_' + id,
    _sgeIndexedDbNameForProject: id => 'SGEv4_' + id,
    SGEProjectRegistry: {
      getConfig(id) {
        return { projectId: id, label: id.toUpperCase(), supabaseUrl: 'https://' + id + '.supabase.co', supabaseAnonKey: 'sb_publishable_' + id, status: 'ready' };
      },
      list() {
        return [{ projectId: 'source', label: 'SOURCE', status: 'ready' }, { projectId: 'target', label: 'TARGET', status: 'ready' }];
      }
    },
    supabase: {
      createClient(url) {
        const isSource = url.includes('source');
        const userId = isSource ? 'source-vip-id' : 'target-vip-id';
        return {
          auth: {
            getSession: async () => ({ data: { session: { access_token: 'test-session' } }, error: null }),
            getUser: async () => ({ data: { user: { id: userId, email: VIP } }, error: null }),
            stopAutoRefresh() {}
          },
          rpc: async (name, args) => {
            if (name === 'sge_get_reset_generation') return { data: 0, error: null };
            if (name === 'sge_transfer_rows') {
              if (args.p_table_name === '__sge_capability_probe__') {
                return { data: null, error: { message: 'Tabela não autorizada para transferência selectiva.' } };
              }
              if (isSource) throw new Error('A origem nunca pode receber escritas.');
              writes.push({ table: args.p_table_name, rows: args.p_rows, mode: args.p_conflict_mode });
              return { data: { affected_rows: args.p_rows.length }, error: null };
            }
            throw new Error('RPC inesperada: ' + name);
          },
          removeAllChannels() {},
          from(table) {
            if (table === 'profiles') {
              return { select() { return { eq() { return { maybeSingle: async () => ({ data: { id: userId, email: VIP, role: 'admin', status: 'active' }, error: null }) }; } }; } };
            }
            return {
              select(columns, options) {
                if (options && options.head) return Promise.resolve({ count: 1, error: null });
                return {
                  order() { return this; },
                  range: async start => {
                    if (start !== 0) return { data: [], error: null };
                    const row = { id: table + '_row' };
                    if (table === 'academic_history_students') row.created_by = userId;
                    if (table === 'academic_history_imports') {
                      row.created_by = userId;
                      row.committed_by = 'another-user-id';
                    }
                    return { data: [row], error: null };
                  }
                };
              },
              upsert: async () => { throw new Error('A transferência deve usar a RPC VIP, não upsert directo.'); }
            };
          }
        };
      }
    }
  };
  const document = { readyState: 'loading', getElementById() { return null; } };
  const localStorage = { getItem() { return null; }, key() { return null; }, get length() { return 0; } };
  const fakeDb = {
    objectStoreNames: { contains() { return true; } },
    transaction(name) {
      return { objectStore() { return { getAll() {
        const request = {};
        Promise.resolve().then(() => { request.result = []; request.onsuccess(); });
        return request;
      } }; } };
    },
    close() {}
  };
  const indexedDB = {
    open() {
      const request = { result: fakeDb };
      Promise.resolve().then(() => request.onsuccess());
      return request;
    }
  };
  window.indexedDB = indexedDB;
  const context = { window, document, localStorage, indexedDB, console, Set, Array, Object, String, Number, Error, Promise };
  vm.createContext(context);
  vm.runInContext(source, context);

  const api = window.SGEDatabaseTransfer;
  const preview = await api.preview('source', 'target', ['history']);
  assert.equal(preview.totalSource, 9);
  assert.equal(preview.totalTarget, 9);

  const result = await api.transfer('source', 'target', ['history'], 'skip');
  assert.equal(result.processed, 9);
  assert.equal(result.affected, 9);
  assert.equal(result.report.length, 9);
  assert.equal(writes.length, 9);
  assert.ok(writes.every(item => item.mode === 'skip'));
  const studentRow = writes.find(item => item.table === 'academic_history_students').rows[0];
  const importRow = writes.find(item => item.table === 'academic_history_imports').rows[0];
  assert.equal(studentRow.created_by, 'target-vip-id');
  assert.equal(importRow.created_by, 'target-vip-id');
  assert.equal(importRow.committed_by, null);
});
