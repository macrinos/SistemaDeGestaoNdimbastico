const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const app = read('js/app.js');
const sync = read('js/sge-sync.js');
const migration = read('supabase/migrations/20261223130000_sge_minipautas_global_edit_lock.sql');
const sw = read('sw.js');

test('Mini-Pautas expõe o botão global exclusivo do Admin VIP', () => {
  const pane = html.slice(html.indexOf('id="tab-minipautas"'), html.indexOf('<!-- PAUTAS TRIMESTRAIS -->'));
  assert.match(pane, /id="btn-bloquear-edicao-mini-pautas"/);
  assert.match(pane, /Apenas o Admin VIP/);
});

test('estado do bloqueio é persistente e propagado por Realtime', () => {
  assert.match(app, /window\._mpEdicaoGlobalBloqueada = false/);
  assert.match(app, /currentUser\.role === 'admin' && isVip === true/);
  assert.match(app, /minipautas_edicao_bloqueada/);
  assert.match(app, /onSnapshot/);
  assert.match(app, /setDoc/);
});

test('bloqueio impede gravação local e gravação pela função comum', () => {
  assert.match(app, /async function saveNota[\s\S]{0,500}window\._mpEdicaoGlobalBloqueada && !isVip/);
  assert.match(app, /async function salvarNotaLocal[\s\S]{0,500}window\._mpEdicaoGlobalBloqueada && !isVip/);
  assert.match(app, /if \(window\._mpEdicaoGlobalBloqueada && !isVip\) podeEditar = false/);
  assert.match(app, /n\._mpEditLockVersion = Number\(window\._mpEdicaoGlobalVersao \|\| 0\)/);
  assert.match(sync, /lockVersion: Number\(nota\._mpEditLockVersion \|\| 0\)/);
  assert.match(sync, /createOnly: nota\._syncCreatePending === true/);
  assert.match(app, /addEventListener\('sge-login-ok', _renderBtn\)/);
  assert.match(app, /dbPutRemote\('cfg', \{ \.\.\.cfgData, k: cfgId \}\)/);
});

test('servidor protege a configuração e bloqueia alterações directas às notas', () => {
  assert.match(migration, /enforce_minipauta_global_lock_cfg_vip/);
  assert.match(migration, /enforce_minipauta_global_edit_lock/);
  assert.match(migration, /mac1.*npt1.*mt1/s);
  assert.match(migration, /auth\.jwt\(\) ->> 'email'/);
  assert.match(migration, /macrinondimba@gmail\.com/);
  assert.match(migration, /before insert or update on public\.notas/i);
  assert.match(migration, /v_lock_version <> v_current_lock_version/);
  assert.match(migration, /v_expected \?& array\(select jsonb_object_keys\(v_fields\)\)/i);
  assert.match(migration, /and not exists \([\s\S]*jsonb_object_keys\(v_fields\)/i);
  assert.match(migration, /on conflict \(id\) do nothing/i);
  assert.match(migration, /v_create_only boolean := false/);
  assert.match(migration, /if v_create_only then/);
  assert.doesNotMatch(migration, /coalesce\(n\.data -> v_keys\[1\]/i);
  assert.equal((migration.match(/for share;/gi) || []).length, 2);
  assert.equal((migration.match(/\$\$/g) || []).length, 4);
  assert.equal((migration.match(/create or replace function/gi) || []).length, 3);
  assert.match(migration, /on conflict \(id\) do nothing/i);
  assert.match(migration, /versao.*old\.data/s);
  assert.match(migration, /before insert or update or delete on public\.cfg/i);
});

test('service worker invalida a cache anterior', () => {
  assert.match(sw, /sge-v6\.42-minipautas-global-lock-20261223/);
});

test('botão global reapresenta-se quando a autenticação VIP termina', () => {
  const start = app.indexOf('(function _initBloqueioEdicaoMiniPautas()');
  const end = app.indexOf('// BLOQUEIO DE DESISTIDOS', start);
  assert.ok(start >= 0 && end > start, 'módulo de bloqueio global encontrado');
  const module = app.slice(start, end);
  assert.match(module, /window\.addEventListener\('sge-login-ok', _renderBtn\)/);
  assert.match(module, /_renderBtn\(\);\s*_iniciarListener\(\)/);
});
