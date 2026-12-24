const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-transfer.js'), 'utf8');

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
