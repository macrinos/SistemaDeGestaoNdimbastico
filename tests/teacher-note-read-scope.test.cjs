'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('a leitura RLS do professor é limitada à classe/turma, não à disciplina', () => {
  const migration = read('supabase/migrations/20261227234000_teacher_note_read_scope_by_class.sql');
  const readFn = migration.match(/CREATE OR REPLACE FUNCTION private\.can_read_note[\s\S]*?\$function\$;/i);
  assert.ok(readFn, 'função can_read_note encontrada');
  assert.match(readFn[0], /private\.teacher_has_assignment\([\s\S]*?NULL\s*\)/i);
  assert.match(readFn[0], /private\.teacher_has_council/);
  assert.doesNotMatch(readFn[0], /private\.can_write_note/);
  assert.match(migration, /DROP POLICY IF EXISTS active_staff_read ON public\.notas/i);
  assert.match(migration, /CREATE POLICY active_staff_read ON public\.notas[\s\S]*?private\.can_read_note/);

  const writeFn = migration.match(/CREATE OR REPLACE FUNCTION private\.can_write_note[\s\S]*?\$function\$;/i);
  assert.equal(writeFn, null, 'a migração não substitui a validação de escrita por disciplina');
  const originalWrite = read('supabase/migrations/20261227223000_restore_teacher_note_assignment_scope.sql');
  assert.match(originalWrite, /private\.teacher_has_assignment\([\s\S]*?p_disciplina[\s\S]*?\)/i);
  assert.match(originalWrite, /CREATE POLICY active_staff_insert[\s\S]*?private\.can_write_note/);
  assert.match(originalWrite, /CREATE POLICY active_staff_update[\s\S]*?private\.can_write_note/);
});

test('a RPC de sincronização devolve todas as disciplinas apenas das turmas atribuídas', () => {
  const migration = read('supabase/migrations/20261227234000_teacher_note_read_scope_by_class.sql');
  const syncFn = migration.match(/CREATE OR REPLACE FUNCTION private\.sge_sync_visible_notes[\s\S]*?\$function\$;/i);
  assert.ok(syncFn, 'função de sincronização encontrada');
  assert.match(syncFn[0], /teacher_assignments AS MATERIALIZED/);
  assert.match(syncFn[0], /assignment\.item->>'classe'/);
  assert.match(syncFn[0], /assignment\.item->>'turma'/);
  assert.match(syncFn[0], /allowed_students AS MATERIALIZED/);
  assert.match(syncFn[0], /allowed_students AS MATERIALIZED[\s\S]*?\),\s*scoped_notes AS\s*\(/,
    'a CTE allowed_students tem de ser separada de scoped_notes por vírgula');
  assert.match(syncFn[0], /n\.data->>'alunoId' = allowed\.id/);
  assert.match(syncFn[0], /scoped_notes AS/);
  assert.match(syncFn[0], /JOIN allowed_students allowed[\s\S]*?JOIN public\.notas n/);
  assert.doesNotMatch(syncFn[0], /normalize_teacher_disc|allowed_student_disciplines|assignment\.item->>'disciplina'/);
  assert.match(syncFn[0], /council_assignments/);
  assert.match(syncFn[0], /p_ano_lectivo IS NULL OR n\.data->>'anoLectivo' = p_ano_lectivo/);
});

test('a leitura é ao nível da turma e a escrita continua limitada à disciplina atribuída', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('function _normalizeTeacherDiscipline(');
  const end = sync.indexOf('\n  async function _quarentenarNotasSemAcesso', start);
  assert.ok(start >= 0 && end > start, 'helpers de leitura e escrita encontrados');
  const context = { Map, Set, String };
  vm.runInNewContext(sync.slice(start, end) + '\nthis.checkRead = _teacherNoteStillAllowed; this.checkWrite = _teacherNoteWriteStillAllowed;', context);
  const students = new Map([
    ['a1', { id: 'a1', classe: '8', turma: 'A' }],
    ['a2', { id: 'a2', classe: '8', turma: 'A' }],
    ['a3', { id: 'a3', classe: '8', turma: 'B' }],
    ['a4', { id: 'a4', classe: '9', turma: 'A' }],
    ['a5', { id: 'a5', classe: '7', turma: 'C' }]
  ]);
  const assignments = [{ classe: '8', turma: 'A', disciplina: 'Matemática' }];
  const council = { classe: '7', turmas: new Set(['C']) };

  assert.equal(context.checkRead({ alunoId: 'a1', disciplina: 'Matemática' }, students, assignments, council), true);
  assert.equal(context.checkRead({ alunoId: 'a2', disciplina: 'História' }, students, assignments, council), true);
  assert.equal(context.checkWrite({ alunoId: 'a2', disciplina: 'História' }, students, assignments), false);
  assert.equal(context.checkWrite({ alunoId: 'a2', disciplina: 'Matemática' }, students, assignments), true);
  assert.equal(context.checkRead({ alunoId: 'a3', disciplina: 'Matemática' }, students, assignments, council), false);
  assert.equal(context.checkRead({ alunoId: 'a4', disciplina: 'Matemática' }, students, assignments, council), false);
  assert.equal(context.checkRead({ alunoId: 'a5', disciplina: 'Biologia' }, students, assignments, council), true);
  assert.equal(context.checkRead({ alunoId: 'missing', disciplina: 'Matemática' }, students, assignments, council), false);
});

test('a alteração do âmbito de leitura invalida a verificação antiga da cache local', () => {
  const sync = read('js/sge-sync.js');
  const keyFn = sync.match(/function _syncCacheVerificationKey\\(cursorKey, ano\\) \\{[\\s\\S]*?\\n  \\}/);
  assert.ok(keyFn, 'helper da chave de verificação encontrado');
  const context = { String };
  vm.runInNewContext(keyFn[0] + '\\nthis.makeKey = _syncCacheVerificationKey;', context);
  const key = context.makeKey('cursor-professor-2026_2027', '2026/2027');
  assert.equal(key, 'cursor-professor-2026_2027_cache_verified_2026_2027_teacher_note_class_v2');
  assert.notEqual(key, 'cursor-professor-2026_2027_cache_verified_2026_2027',
    'o marcador antigo, criado quando a leitura era por disciplina, não pode validar a cache nova');
  assert.match(sync, /cacheNeedsBootstrap = await _syncCacheNeedsBootstrap\\(client, anoActivo\\)/);
  const index = read('index.html');
  const sw = read('sw.js');
  assert.match(index, /js\\/sge-sync\\.js\\?v=teacher-note-cache-rebootstrap-v3-20261227/);
  assert.match(sw, /teacher-note-cache-rebootstrap-v3-20261227/);
});

test('a Mini-Pauta continua a escolher apenas a disciplina seleccionada', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function loadMP()');
  const end = app.indexOf('\nfunction ', start);
  const miniPauta = start >= 0 ? app.slice(start, end > start ? end : start + 18000) : '';
  assert.ok(miniPauta, 'loadMP encontrada');
  assert.match(miniPauta, /getN_map\(notasMap,\s*a\.id,\s*d,\s*S\.ano\)/);
  assert.match(miniPauta, /_sgeGetMiniPautaTeachers\(c,t,d\)/);
});
