const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
const start = source.indexOf('function authBanRestoreDuration(');
const end = source.indexOf('\nfunction normalizedNamePart(', start);
assert.ok(start >= 0 && end > start, 'Helpers de paginação/ban não encontrados.');
const sandbox = { Date, Math, Number, Array, String, Error, Promise };
const helperCode = source.slice(start, end)
  .replace(/:any\b/g, '')
  .replace(/:string\b/g, '');
vm.createContext(sandbox);
vm.runInContext(helperCode, sandbox, { timeout: 5000 });

test('listAllAuthUsers percorre todas as páginas até receber uma página incompleta', async () => {
  const calls = [];
  const pages = {
    1:[{id:'u1'},{id:'u2'}],
    2:[{id:'u3'},{id:'u4'}],
    3:[{id:'u5'}]
  };
  const users = await sandbox.listAllAuthUsers({
    async listUsers({page,perPage}) {
      calls.push({page,perPage});
      return {data:{users:pages[page] || []},error:null};
    }
  },2);
  assert.deepEqual(Array.from(users, u => u.id), ['u1','u2','u3','u4','u5']);
  assert.deepEqual(calls, [{page:1,perPage:2},{page:2,perPage:2},{page:3,perPage:2}]);
});

test('listAllAuthUsers interrompe e propaga erros de qualquer página', async () => {
  let calls = 0;
  await assert.rejects(
    sandbox.listAllAuthUsers({
      async listUsers() {
        calls++;
        if(calls===2)return {data:{users:[]},error:{message:'auth page failed'}};
        return {data:{users:[{id:'u1'},{id:'u2'}]},error:null};
      }
    },2),
    (error) => error?.message === 'auth page failed'
  );
  assert.equal(calls,2);
});

test('listAllRows usa intervalos inclusivos e não perde linhas entre páginas', async () => {
  const rows = Array.from({length:5},(_,i)=>({id:String(i+1)}));
  const ranges = [];
  const db = {
    from(table) {
      assert.equal(table,'profiles');
      return {
        select(columns) { assert.equal(columns,'id'); return this; },
        order(column,options) { assert.equal(column,'id'); assert.equal(options.ascending,true); return this; },
        range(from,to) {
          ranges.push([from,to]);
          const data=rows.slice(from,to+1);
          return Promise.resolve({data,error:null});
        }
      };
    }
  };
  const result = await sandbox.listAllRows(db,'profiles','id','id',2);
  assert.deepEqual(Array.from(result,r=>r.id),['1','2','3','4','5']);
  assert.deepEqual(ranges,[[0,1],[2,3],[4,5]]);
});

test('listAllRows não devolve resultados parciais quando uma página falha', async () => {
  let calls=0;
  const db = {
    from() {
      return {
        select() { return this; },
        order() { return this; },
        range() {
          calls++;
          if(calls===2)return Promise.resolve({data:null,error:{message:'profiles page failed'}});
          return Promise.resolve({data:[{id:'1'},{id:'2'}],error:null});
        }
      };
    }
  };
  await assert.rejects(sandbox.listAllRows(db,'profiles','id','id',2),(error) => error?.message === 'profiles page failed');
  assert.equal(calls,2);
});

test('authBanRestoreDuration conserva o tempo restante do bloqueio em segundos', () => {
  const until = new Date(Date.now()+60000).toISOString();
  const duration = sandbox.authBanRestoreDuration({banned_until:until});
  assert.match(duration,/^\d+s$/);
  const seconds = Number(duration.slice(0,-1));
  assert.ok(seconds>=1 && seconds<=60, 'O tempo restante deve ser restaurado sem criar um bloqueio de longa duração.');
});

test('authBanRestoreDuration remove bloqueio expirado ou inexistente', () => {
  assert.equal(sandbox.authBanRestoreDuration({banned_until:null}),'none');
  assert.equal(sandbox.authBanRestoreDuration({banned_until:'2000-01-01T00:00:00.000Z'}),'none');
});
