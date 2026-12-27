'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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

test('A sessão é bloqueada se o canal Realtime cair depois de subscrito', () => {
  const auth = read('js/sge-auth.js');
  assert.match(auth, /status === 'CHANNEL_ERROR' \|\| status === 'TIMED_OUT' \|\| status === 'CLOSED'/);
  assert.match(auth, /accessChannel === channel && accessWatchUserId === id/);
  assert.match(auth, /reject\(new Error\('O canal de controlo de acesso em tempo real foi interrompido:/);
  assert.match(auth, /revokeCurrentAccess\([\s\S]*?ligação de controlo de acesso em tempo real foi interrompida/);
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

test('A quarentena comporta-se correctamente com notas atribuídas, Conselho de Classe e filas pendentes', async () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('  // ── Quarentena local de notas cuja autorização foi retirada');
  const end = sync.indexOf('  // ════════════════════════════════════════════════════════════════\n  // INICIAR TODOS OS LISTENERS', start);
  assert.ok(start >= 0 && end > start, 'bloco de quarentena encontrado');
  const block = sync.slice(start, end);
  const clone = value => JSON.parse(JSON.stringify(value));
  const db = {
    notas: [
      { id: 'n-allowed', alunoId: 's-1', disciplina: 'Matemática' },
      { id: 'n-revoked', alunoId: 's-2', disciplina: 'Inglês', _syncPending: true },
      { id: 'n-council', alunoId: 's-3', disciplina: 'História' },
      { id: 'n-unknown', alunoId: 'missing', disciplina: 'Biologia' },
      { id: 'n-queued-diverged', alunoId: 's-1', disciplina: 'Matemática' },
      { id: 'n-pending-other-discipline', alunoId: 's-1', disciplina: 'História' },
      { id: 'n-memory-only', alunoId: 's-1', disciplina: 'Matemática' }
    ],
    alunos: [
      { id: 's-1', classe: '7', turma: 'A' },
      { id: 's-2', classe: '8', turma: 'B' },
      { id: 's-3', classe: '9', turma: 'C' }
    ],
    users: [{ id: 'teacher-1', conselhoClasse: '9', conselhoTurmas: ['C'] }],
    sync_queue: [
      { id: 'notas/n-revoked', table: 'notas', store: 'notas', recordId: 'n-revoked',
        data: { id: 'n-revoked', alunoId: 's-2', disciplina: 'Inglês', _syncPending: true } },
      { id: 'notas/n-queued-diverged', table: 'notas', store: 'notas', recordId: 'n-queued-diverged',
        data: { id: 'n-queued-diverged', alunoId: 's-2', disciplina: 'Inglês', _syncPending: true } },
      { id: 'notas/n-pending-other-discipline', table: 'notas', store: 'notas', recordId: 'n-pending-other-discipline',
        data: { id: 'n-pending-other-discipline', alunoId: 's-1', disciplina: 'História', _syncPending: true } }
    ],
    sync_deletions: [
      { id: 'notas/n-deleted', store: 'notas', table: 'notas', recordId: 'n-deleted', deletedBy: 'teacher-1' }
    ],
    access_quarantine: []
  };
  const window = {
    dbAllStrict: async store => db[store].map(clone),
    dbPut: async (store, row) => {
      const index = db[store].findIndex(item => item.id === row.id);
      if (index >= 0) db[store][index] = clone(row);
      else db[store].push(clone(row));
    },
    dbGet: async (store, id) => clone(db[store].find(item => item.id === id) || null),
    dbDelLocalOnly: async (store, id) => { db[store] = db[store].filter(item => item.id !== id); }
  };
  const localWriteQueue = new Map([
    ['notas/n-revoked', { store: 'notas', table: 'notas', id: 'n-revoked', data: { id: 'n-revoked', alunoId: 's-2', disciplina: 'Inglês' } }],
    ['notas/n-queued-diverged', { store: 'notas', table: 'notas', id: 'n-queued-diverged', data: { id: 'n-queued-diverged', alunoId: 's-2', disciplina: 'Inglês' } }],
    ['notas/n-pending-other-discipline', { store: 'notas', table: 'notas', id: 'n-pending-other-discipline', data: { id: 'n-pending-other-discipline', alunoId: 's-1', disciplina: 'História' } }],
    ['notas/n-memory-only', { store: 'notas', table: 'notas', id: 'n-memory-only', data: { id: 'n-memory-only', alunoId: 's-2', disciplina: 'Inglês' } }]
  ]);
  const context = {
    window,
    _ensurePendingQueueLoaded: async () => {},
    _localWriteQueue: localWriteQueue,
    Map, Set, Date, String, Array, JSON
  };
  vm.runInNewContext(block + '\nthis.quarantine = _quarentenarNotasSemAcesso;', context);
  const result = await context.quarantine('teacher-1', {
    assignments: [{ classe: '7', turma: 'A', disciplina: 'Matemática' }]
  }, { includeCouncil: true, reason: 'teste' });

  assert.equal(result.quarantinedNotes, 5);
  assert.equal(result.quarantinedDeletions, 1);
  assert.ok(db.notas.some(note => note.id === 'n-allowed'));
  assert.ok(db.notas.some(note => note.id === 'n-council'));
  for (const id of ['n-revoked', 'n-unknown']) {
    assert.ok(!db.notas.some(note => note.id === id));
    assert.ok(db.access_quarantine.some(item => item.recordId === id && item.note));
  }
  assert.ok(db.notas.some(note => note.id === 'n-memory-only'),
    'a nota legível permanece activa mesmo quando a versão pendente em memória é inválida');
  assert.ok(db.access_quarantine.some(item =>
    item.recordId === 'n-memory-only' && item.kind === 'note-pending-write'
  ));
  assert.ok(db.notas.some(note => note.id === 'n-queued-diverged'),
    'a nota continua visível porque o aluno original pertence à turma atribuída');
  assert.ok(db.access_quarantine.some(item =>
    item.recordId === 'n-queued-diverged' && item.kind === 'note-pending-write' && item.pendingQueueItem
  ), 'a alteração pendente com identidade fora da turma é isolada');
  assert.ok(db.notas.some(note => note.id === 'n-pending-other-discipline'),
    'a nota de outra disciplina continua visível na turma atribuída');
  assert.ok(db.access_quarantine.some(item =>
    item.recordId === 'n-pending-other-discipline' && item.kind === 'note-pending-write'
  ), 'a alteração pendente da disciplina não atribuída é isolada sem apagar a nota legível');
  assert.ok(db.access_quarantine.find(item => item.recordId === 'n-queued-diverged').pendingQueueItem);
  assert.ok(db.access_quarantine.find(item => item.recordId === 'n-memory-only').pendingQueueItem);
  assert.equal(db.sync_queue.length, 0);
  assert.equal(db.sync_deletions.length, 0);
  assert.ok(db.access_quarantine.some(item => item.kind === 'note-deletion' && item.pendingDeletion));
  assert.equal(localWriteQueue.size, 0);
});
