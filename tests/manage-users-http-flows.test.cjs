const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
const helperStart = source.indexOf('async function readAccountSnapshots(');
const helperEnd = source.indexOf('\nfunction normalizedNamePart(', helperStart);
const serveStart = source.indexOf('Deno.serve(async(req:Request)=>');
assert.ok(helperStart >= 0 && helperEnd > helperStart && serveStart > helperEnd, 'Helpers ou handler HTTP não encontrados.');

function stripTypes(code) {
  return code
    .replace(/\s+as const\b/g, '')
    .replace(/\s+as\s+string\[\]\[\]/g, '')
    .replace(/:any\[\]/g, '')
    .replace(/:string\[\]\[\]/g, '')
    .replace(/:string\[\]/g, '')
    .replace(/:\s*\[string,\s*any\]/g, '')
    .replace(/:Request\b/g, '')
    .replace(/:Record<string,unknown>/g, '')
    .replace(/:any\b/g, '')
    .replace(/:string\b/g, '')
    .replace(/:boolean\b/g, '')
    .replace(/new\s+(Set|Map)<[^>]+>\(/g, 'new $1(');
}

const helperCode = stripTypes(source.slice(helperStart, helperEnd));
const serveCode = stripTypes(source.slice(serveStart));
const profile0 = { id: 'target-1', full_name: 'Nome Original', email: 'target@example.com', role: 'teacher', status: 'active', disciplinas: ['Matemática'], permissions: { a: true } };
const permission0 = { user_id: 'target-1', data: { classes: ['7'], turmas: ['A'], disciplinas: ['Matemática'] } };
const mirror0 = { id: 'target-1', data: { nome: 'Nome Original' } };

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

function makeHarness(options = {}) {
  const tables = {
    profiles: [clone(options.profile || profile0)],
    teacher_permissions: [clone(permission0)],
    users: [clone(mirror0)]
  };
  const calls = [];
  const failureCounts = new Map(Object.entries(options.failures || {}).map(([k,v]) => [k,v]));
  const auth = {
    id: 'target-1', email: 'target@example.com', banned_until: options.authInitialBannedUntil || null,
    user_metadata: {}
  };
  let getCount = 0;
  let deleteCalls = 0;
  let updateCalls = 0;

  function fail(key) {
    const n = failureCounts.get(key) || 0;
    if (!n) return false;
    failureCounts.set(key, n - 1);
    return true;
  }

  const db = {
    from(table) {
      let op = 'select', payload = null, filter = null, selected = '*';
      const builder = {
        select(cols) { selected = cols || '*'; return this; },
        update(row) { op = 'update'; payload = clone(row); return this; },
        upsert(row, config) { op = 'upsert'; payload = clone(row); this.conflict = config?.onConflict; return this; },
        delete() { op = 'delete'; return this; },
        eq(column, value) { filter = { column, value }; return this; },
        maybeSingle() {
          const row = (tables[table] || []).find(x => filter && String(x[filter.column]) === String(filter.value));
          return Promise.resolve({ data: clone(row || null), error: null });
        },
        single() {
          let row = (tables[table] || []).find(x => filter && String(x[filter.column]) === String(filter.value));
          if (op === 'update' && row) Object.assign(row, clone(payload));
          return Promise.resolve({ data: clone(row || null), error: null });
        },
        then(resolve, reject) {
          const key = table + ':' + op;
          calls.push({ table, op, payload: clone(payload), filter: clone(filter) });
          if (fail(key)) return Promise.resolve({ data: null, error: { message: 'simulated ' + key } }).then(resolve, reject);
          let result = null;
          if (op === 'update') {
            const row = (tables[table] || []).find(x => filter && String(x[filter.column]) === String(filter.value));
            if (row) Object.assign(row, clone(payload));
            result = { data: clone(row || null), error: null };
          } else if (op === 'upsert') {
            const keyColumn = this.conflict || 'id';
            const rows = tables[table] || (tables[table] = []);
            const idx = rows.findIndex(x => String(x[keyColumn]) === String(payload[keyColumn]));
            if (idx >= 0) rows[idx] = clone(payload); else rows.push(clone(payload));
            result = { data: null, error: null };
          } else if (op === 'delete') {
            tables[table] = (tables[table] || []).filter(x => !filter || String(x[filter.column]) !== String(filter.value));
            result = { data: null, error: null };
          } else result = { data: [], error: null };
          return Promise.resolve(result).then(resolve, reject);
        }
      };
      return builder;
    },
    auth: { admin: {
      async getUserById() {
        getCount++;
        if (options.getUserErrors?.includes(getCount)) return { data: null, error: { message: 'auth read unavailable', status: 503 } };
        return { data: { user: clone(auth) }, error: null };
      },
      async updateUserById(id, patch) {
        updateCalls++;
        if (patch.ban_duration === 'none') auth.banned_until = null;
        else if (typeof patch.ban_duration === 'string' && /^\d+s$/.test(patch.ban_duration)) {
          auth.banned_until = new Date(Date.now() + Number(patch.ban_duration.slice(0,-1))*1000).toISOString();
        } else if (patch.ban_duration) auth.banned_until = '2099-01-01T00:00:00.000Z';
        if (options.authUpdateError) return { error: { message: 'auth update failed', status: 503 } };
        return { error: null };
      },
      async deleteUser() {
        deleteCalls++;
        if (options.authDeleteMode === 'deleted_with_error') {
          auth.deleted = true;
          return { error: { message: 'delete response lost', status: 503 } };
        }
        if (options.authDeleteMode === 'error') return { error: { message: 'auth delete failed', status: 503 } };
        auth.deleted = true;
        return { error: null };
      }
    } }
  };

  let handler;
  const sandbox = {
    Deno: { serve(fn) { handler = fn; } },
    cors: {},
    roles: new Set(['admin','director','subdirector_pedagogico','subdirector_administrativo','chefe_secretaria','secretario_administrativo','secretario_pedagogico','teacher']),
    str: (v, n = 160) => String(v ?? '').trim().slice(0, n),
    arr: v => Array.isArray(v) ? [...new Set(v.map(x => String(x ?? '').trim()).filter(Boolean))] : [],
    mirror: (p, x = {}) => ({ id:p.id, nome:p.full_name || p.email, email:p.email, role:p.role, status:p.status, disciplinas:p.disciplinas || [], classes:x.classes || [], turmas:x.turmas || [], permissions:p.permissions || {} }),
    saveMirror: async (d,p,x={}) => { const r = await d.from('users').upsert({ id:p.id, data:{ nome:p.full_name, ...clone(x) } }, { onConflict:'id' }); if (r.error) throw r.error; },
    protectLastAdmin: async () => {},
    requireAdmin: async () => ({ actor:{ id:'admin-1', role:'admin', status:'active' }, db, isVip:true }),
    response: (status, data) => ({ status, data }),
    console: { error() {} },
    Date,
    Error,
    Set,
    Map,
    String,
    Number,
    Object,
    Array,
    Promise
  };
  vm.createContext(sandbox);
  vm.runInContext(helperCode + '\n' + serveCode, sandbox, { timeout: 5000 });
  assert.equal(typeof handler, 'function', 'Deno.serve deve registar o handler.');
  async function request(action, body = {}) {
    return handler({ method:'POST', headers:{ get(){ return ''; } }, json:async()=>({ action, ...body }) });
  }
  return { request, tables, auth, calls, get deleteCalls(){return deleteCalls;}, get updateCalls(){return updateCalls;} };
}

test('update restaura os três snapshots se a escrita de permissões falhar', async () => {
  const h = makeHarness({ failures:{ 'teacher_permissions:upsert':1 } });
  const result = await h.request('update', { id:'target-1', full_name:'Nome Alterado', status:'blocked', classes:['9'] });
  assert.equal(result.status, 400);
  assert.deepEqual(h.tables.profiles, [profile0]);
  assert.deepEqual(h.tables.teacher_permissions, [permission0]);
  assert.deepEqual(h.tables.users, [mirror0]);
  assert.equal(h.updateCalls, 0, 'Auth não deve ser alterado antes de todas as escritas DB.');
});

test('update aceita erro de resposta Auth quando a verificação confirma o estado pretendido', async () => {
  const h = makeHarness({ authUpdateError:true });
  const result = await h.request('update', { id:'target-1', status:'blocked' });
  assert.equal(result.status, 200);
  assert.equal(h.tables.profiles[0].status, 'blocked');
  assert.equal(h.auth.banned_until, '2099-01-01T00:00:00.000Z');
});

test('update repõe o estado Auth anterior quando a verificação do primeiro pedido falha', async () => {
  const h = makeHarness({ authUpdateError:true, getUserErrors:[2] });
  const result = await h.request('update', { id:'target-1', status:'blocked' });
  assert.equal(result.status, 400);
  assert.deepEqual(h.tables.profiles, [profile0]);
  assert.deepEqual(h.tables.teacher_permissions, [permission0]);
  assert.deepEqual(h.tables.users, [mirror0]);
  assert.equal(h.auth.banned_until, null, 'A compensação deve remover o bloqueio aplicado apesar da resposta ambígua.');
  assert.equal(h.updateCalls, 2, 'Deve tentar a alteração original e a compensação do estado Auth.');
});



test('update restaura a expiração original de um bloqueio temporário no rollback', async () => {
  const originalUntil = new Date(Date.now()+120000).toISOString();
  const h = makeHarness({ authInitialBannedUntil:originalUntil, authUpdateError:true, getUserErrors:[2] });
  const result = await h.request('update', { id:'target-1', status:'blocked' });
  assert.equal(result.status, 400);
  assert.equal(h.updateCalls, 2);
  const restoredUntil = Date.parse(h.auth.banned_until);
  assert.ok(Number.isFinite(restoredUntil));
  assert.ok(Math.abs(restoredUntil-Date.parse(originalUntil)) < 30000,
    'O rollback não pode transformar um bloqueio temporário num bloqueio de 100 anos.');
});

test('update ao retirar o cargo de professor limpa vínculo e permissões pedagógicas', async () => {
  const h = makeHarness({ profile:{ ...profile0, teacher_id:'teacher-42' } });
  const result = await h.request('update', { id:'target-1', role:'director' });
  assert.equal(result.status, 200);
  assert.equal(h.tables.profiles[0].role, 'director');
  assert.equal(h.tables.profiles[0].teacher_id, null);
  assert.deepEqual(h.tables.profiles[0].disciplinas, []);
  assert.equal(h.tables.teacher_permissions.length, 0);
  assert.equal(h.tables.users[0].data.classes, undefined);
  assert.equal(h.tables.users[0].data.turmas, undefined);
});

test('update ao converter funcionário em professor não herda vínculo nem permissões antigas', async () => {
  const director = { ...profile0, role:'director', teacher_id:null, disciplinas:[] };
  const h = makeHarness({ profile:director });
  const result = await h.request('update', { id:'target-1', role:'teacher', disciplinas:['Matemática'], classes:['9'], turmas:['B'] });
  assert.equal(result.status, 200);
  assert.equal(h.tables.profiles[0].role, 'teacher');
  assert.equal(h.tables.profiles[0].teacher_id, null);
  assert.deepEqual(h.tables.profiles[0].disciplinas, []);
  assert.deepEqual(h.tables.teacher_permissions[0].data, {});
  assert.equal(h.tables.users[0].data.classes, undefined);
});

test('delete restaura os snapshots e não chama Auth se uma remoção DB falhar', async () => {
  const h = makeHarness({ failures:{ 'profiles:delete':1 } });
  const result = await h.request('delete', { id:'target-1' });
  assert.equal(result.status, 400);
  assert.deepEqual(h.tables.profiles, [profile0]);
  assert.deepEqual(h.tables.teacher_permissions, [permission0]);
  assert.deepEqual(h.tables.users, [mirror0]);
  assert.equal(h.deleteCalls, 0);
});

test('delete restaura os snapshots quando Auth confirma que a conta continua existente', async () => {
  const h = makeHarness({ authDeleteMode:'error' });
  const result = await h.request('delete', { id:'target-1' });
  assert.equal(result.status, 400);
  assert.deepEqual(h.tables.profiles, [profile0]);
  assert.deepEqual(h.tables.teacher_permissions, [permission0]);
  assert.deepEqual(h.tables.users, [mirror0]);
  assert.equal(h.deleteCalls, 1);
});

test('delete reporta resultado indeterminado sem fingir que a conta foi removida', async () => {
  const h = makeHarness({ authDeleteMode:'error', getUserErrors:[2] });
  const result = await h.request('delete', { id:'target-1' });
  assert.equal(result.status, 400);
  assert.match(result.data.error, /Resultado da eliminação Auth indeterminado/);
  assert.equal(h.tables.profiles.length, 0, 'Os dados ficam removidos enquanto o estado Auth é indeterminado.');
  assert.equal(h.deleteCalls, 1);
});


test('a eliminação em lote isola registos operacionais duplicados e continua a processar os restantes', () => {
  const start = source.indexOf('if(action==="delete_generated_accounts")');
  const end = source.indexOf('if(action==="generate_teacher_accounts")', start);
  const block = source.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /staffKeyCounts\.set\(key,\(staffKeyCounts\.get\(key\)\|\|0\)\+1\)/);
  assert.match(block, /reportedDuplicateStaff\.has\(key\)/);
  assert.match(block, /registos operacionais duplicados/i);
  assert.match(block, /if\(matches\.length>1\)[\s\S]*?failed\.push[\s\S]*?continue/);
  assert.doesNotMatch(block, /Existem funcionários com nomes repetidos ou inválidos[\s\S]*?Nenhuma conta foi eliminada/);
});


test('a resolução do roster para eliminação isola vínculos inválidos sem abortar contas válidas', () => {
  const helperStart = source.indexOf('function resolveGeneratedAccountRosterForDeletion');
  const helperEnd = source.indexOf('if(action==="delete_generated_accounts")', helperStart);
  const helper = source.slice(helperStart, helperEnd);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  assert.match(helper, /idCounts\.set\(id,\(idCounts\.get\(id\)\|\|0\)\+1\)/);
  assert.match(helper, /reportedDuplicateIds\.has\(id\)/);
  assert.match(helper, /matches\.length!==1/);
  assert.match(helper, /failures\.push/);
  assert.match(helper, /return \{teachers,unscheduledTeachers,direction,administrative,staff:validStaff,failures\}/);
  const deletionStart = source.indexOf('if(action==="delete_generated_accounts")');
  const deletionEnd = source.indexOf('if(action==="generate_teacher_accounts")', deletionStart);
  const deletion = source.slice(deletionStart, deletionEnd);
  assert.match(deletion, /resolveGeneratedAccountRosterForDeletion\(roster\)/);
  assert.match(deletion, /failed:any\[\]=\[\.\.\.\(resolved\.failures\|\|\[\]\)\]/);
});
