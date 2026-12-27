'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Realtime observa apenas o perfil e as atribuições do utilizador autenticado', () => {
  const auth = read('js/sge-auth.js');
  assert.match(auth, /table:\s*'profiles',[\s\S]*?filter:\s*'id=eq\.'\s*\+\s*id/);
  assert.match(auth, /table:\s*'teacher_permissions',[\s\S]*?filter:\s*'user_id=eq\.'\s*\+\s*id/);
  assert.match(auth, /profile\.status\s*!==\s*'active'/);
  assert.match(auth, /profile\.role\s*!==\s*user\.role/);
  assert.match(auth, /JSON\.stringify\(profile\.permissions\s*\|\|\s*\{\}\)/);
});

test('Revogação bloqueia a sessão local, limpa credenciais offline e encerra apenas a sessão deste dispositivo', () => {
  const auth = read('js/sge-auth.js');
  assert.match(auth, /window\.__SGE_ACCESS_REVOKED\s*=\s*true/);
  assert.match(auth, /clearOfflineProfile\(user\.id\)/);
  assert.match(auth, /clearOfflineCredential\(user\.email\)/);
  assert.match(auth, /window\.SGESync\.parar\(\)/);
  assert.match(auth, /signOut\(\{\s*scope:\s*'local'\s*\}\)/);
  assert.match(auth, /if \(window\.__SGE_ACCESS_REVOKED === true\) return false/);
  assert.match(auth, /else if \(window\.currentUser\) \{\s*await revokeCurrentAccess/);
});

test('A sincronização falha fechada depois de uma revogação', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /window\.__SGE_ACCESS_REVOKED !== true/);
  assert.match(sync, /if \(window\.__SGE_ACCESS_REVOKED === true\) return false/);
  assert.match(sync, /sge-access-revoked/);
});

test('A migração adiciona profiles e teacher_permissions à publicação de forma idempotente', () => {
  const migration = read('supabase/migrations/20261227232000_enable_realtime_access_control_tables.sql');
  assert.match(migration, /pg_publication_tables/);
  assert.match(migration, /alter publication supabase_realtime add table public\.profiles/i);
  assert.match(migration, /alter publication supabase_realtime add table public\.teacher_permissions/i);
  assert.equal((migration.match(/alter publication supabase_realtime add table/gi) || []).length, 2);
});

test('O HTML e o Service Worker invalidam os scripts e caches anteriores', () => {
  const html = read('index.html');
  const sw = read('sw.js');
  assert.match(html, /sge-sync\.js\?v=access-watch-v1-20261227/);
  assert.match(html, /sge-auth\.js\?v=access-watch-v1-20261227/);
  assert.match(sw, /access-watch-20261227-v1/);
});

test('IndexedDB cria um store isolado para a quarentena e aumenta a versão do esquema', () => {
  const app = read('js/app.js');
  assert.match(app, /createObjectStore\('access_quarantine', \{keyPath:'id'\}\)/);
  assert.match(app, /'sync_deletions','sync_queue','access_quarantine'/);
  assert.match(app, /Math\.max\(12, info\.version/);
});

test('Notas sem atribuição são preservadas e retiradas da cache e da fila activas', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /function _teacherNoteStillAllowed/);
  assert.match(sync, /_teacherNoteStillAllowed\(note, studentMap, assignments, council\)/);
  assert.match(sync, /window\.dbPut\('access_quarantine', record\)/);
  assert.match(sync, /window\.dbDelLocalOnly\('notas', item\.note\.id\)/);
  assert.match(sync, /window\.dbDelLocalOnly\('sync_queue', 'notas\/' \+ item\.noteId\)/);
  assert.match(sync, /quarentenarNotasSemAcesso: _quarentenarNotasSemAcesso/);
});

test('Revogação executa a quarentena antes de parar a sincronização', () => {
  const auth = read('js/sge-auth.js');
  const quarantine = auth.indexOf('await window.SGESync.quarentenarNotasSemAcesso');
  const stop = auth.indexOf('window.SGESync.parar()', quarantine);
  assert.ok(quarantine >= 0 && stop > quarantine);
  assert.match(auth, /payload\.new\.data/);
  assert.match(auth, /await window\.SGESync\.quarentenarNotasSemAcesso\(/);
});

test('A quarentena também isola uma versão pendente divergente da nota em cache', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /const queuedData = queueItem && queueItem\.data/);
  assert.match(sync, /const queuedVersionAllowed = !queuedData/);
  assert.match(sync, /if \(noteAllowed && queuedVersionAllowed\) continue/);
  assert.match(sync, /remainingDelete = await window\.dbGet\('sync_deletions'/);
  assert.match(sync, /window\.dbGet\('sync_queue', 'notas\/' \+ item\.noteId\)/);
});

test('O registo em quarentena mantém a nota original e a versão pendente completa', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /note: note,/);
  assert.match(sync, /pendingQueueItem: queueItem/);
  assert.match(sync, /pendingDeletion: item/);
  assert.match(sync, /verified\.note\.id/);
});
