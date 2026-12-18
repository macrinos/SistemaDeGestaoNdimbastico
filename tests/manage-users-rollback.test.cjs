const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const sourcePath = path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts');
const source = fs.readFileSync(sourcePath, 'utf8');
const start = source.indexOf('async function restoreAccountSnapshots(');
const end = source.indexOf('\nfunction authUserIsBanned(', start);
assert.ok(start >= 0 && end > start, 'restoreAccountSnapshots não encontrada.');

const functionSource = source.slice(start, end)
  .replace(/:any\[\]/g, '')
  .replace(/:string\[\]/g, '')
  .replace(/:string\b/g, '')
  .replace(/:any\b/g, '');

const sandbox = {};
vm.runInNewContext(functionSource + '\nthis.restoreAccountSnapshots = restoreAccountSnapshots;', sandbox, { timeout: 5000 });

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createDb(initialRows, options = {}) {
  const tables = clone(initialRows);
  const calls = [];
  const failures = new Set(options.failures || []);

  function from(table) {
    let operation = 'select';
    let payload = null;
    let conflict = null;
    let filter = null;

    const builder = {
      upsert(row, config) {
        operation = 'upsert';
        payload = clone(row);
        conflict = config && config.onConflict;
        return this;
      },
      delete() {
        operation = 'delete';
        return this;
      },
      eq(column, value) {
        filter = { column, value };
        return this;
      },
      then(resolve, reject) {
        try {
          const key = table + ':' + operation;
          calls.push({ table, operation, payload: clone(payload), conflict, filter: clone(filter) });
          if (failures.has(key)) {
            return Promise.resolve({ error: { message: 'falha simulada em ' + key } }).then(resolve, reject);
          }

          if (operation === 'upsert') {
            const index = tables[table].findIndex(row => String(row[conflict]) === String(payload[conflict]));
            if (index >= 0) tables[table][index] = clone(payload);
            else tables[table].push(clone(payload));
          } else if (operation === 'delete' && filter) {
            tables[table] = tables[table].filter(row => String(row[filter.column]) !== String(filter.value));
          }

          return Promise.resolve({ error: null }).then(resolve, reject);
        } catch (error) {
          return Promise.reject(error).then(resolve, reject);
        }
      }
    };
    return builder;
  }

  return { db: { from }, tables, calls };
}

const snapshots = [
  { table: 'profiles', key: 'id', row: { id: 'u-1', role: 'teacher', status: 'active', full_name: 'Nome Original' } },
  { table: 'teacher_permissions', key: 'user_id', row: { user_id: 'u-1', data: { classes: ['7'], turmas: ['A'] } } },
  { table: 'users', key: 'id', row: { id: 'u-1', data: { nome: 'Nome Original' } } }
];

test('rollback dinâmico repõe os três registos completos após alterações parciais', async () => {
  const h = createDb({
    profiles: [{ id: 'u-1', role: 'admin', status: 'blocked', full_name: 'Valor Parcial' }],
    teacher_permissions: [{ user_id: 'u-1', data: { classes: ['9'] } }],
    users: []
  });

  const failures = Array.from(await sandbox.restoreAccountSnapshots(h.db, snapshots, 'u-1'));

  assert.deepEqual(failures, []);
  assert.deepEqual(h.tables.profiles, [snapshots[0].row]);
  assert.deepEqual(h.tables.teacher_permissions, [snapshots[1].row]);
  assert.deepEqual(h.tables.users, [snapshots[2].row]);
  assert.deepEqual(h.calls.map(call => call.table), ['profiles', 'teacher_permissions', 'users']);
});

test('rollback dinâmico remove registos que não existiam antes da operação', async () => {
  const h = createDb({
    profiles: [{ id: 'u-1', role: 'teacher' }],
    teacher_permissions: [{ user_id: 'u-1', data: {} }],
    users: [{ id: 'u-1', data: {} }]
  });
  const snapshotsWithoutOptionalRows = snapshots.map((item, index) => ({
    ...item,
    row: index === 0 ? item.row : null
  }));

  const failures = Array.from(await sandbox.restoreAccountSnapshots(h.db, snapshotsWithoutOptionalRows, 'u-1'));

  assert.deepEqual(failures, []);
  assert.deepEqual(h.tables.profiles, [snapshots[0].row]);
  assert.deepEqual(h.tables.teacher_permissions, []);
  assert.deepEqual(h.tables.users, []);
  assert.deepEqual(h.calls.map(call => call.operation), ['upsert', 'delete', 'delete']);
});

test('rollback dinâmico continua as compensações e reporta todas as falhas', async () => {
  const h = createDb({
    profiles: [{ id: 'u-1', role: 'admin' }],
    teacher_permissions: [],
    users: []
  }, { failures: ['profiles:upsert', 'users:upsert'] });

  const failures = Array.from(await sandbox.restoreAccountSnapshots(h.db, snapshots, 'u-1'));

  assert.equal(failures.length, 2);
  assert.match(failures[0], /profiles: falha simulada/);
  assert.match(failures[1], /users: falha simulada/);
  assert.equal(h.calls.length, 3, 'Uma falha não deve impedir as tentativas seguintes de reposição.');
  assert.deepEqual(h.tables.teacher_permissions, [snapshots[1].row]);
});
