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

  const writeFn = migration.match(/CREATE OR REPLACE FUNCTION private\.can_write_note[\s\S]*?\$function\$;/i);
  assert.equal(writeFn, null, 'a migração não substitui a validação de escrita por disciplina');
});

test('a RPC de sincronização devolve todas as disciplinas apenas das turmas atribuídas', () => {
  const migration = read('supabase/migrations/20261227234000_teacher_note_read_scope_by_class.sql');
  const syncFn = migration.match(/CREATE OR REPLACE FUNCTION private\.sge_sync_visible_notes[\s\S]*?\$function\$;/i);
  assert.ok(syncFn, 'função de sincronização encontrada');
  assert.match(syncFn[0], /teacher_assignments AS MATERIALIZED/);
  assert.match(syncFn[0], /assignment\.item->>'classe'/);
  assert.match(syncFn[0], /assignment\.item->>'turma'/);
  assert.match(syncFn[0], /allowed_students AS MATERIALIZED/);
  assert.match(syncFn[0], /allowed\.id = n\.data->>'alunoId'/);
  assert.doesNotMatch(syncFn[0], /normalize_teacher_disc|allowed_student_disciplines|assignment\.item->>'disciplina'/);
  assert.match(syncFn[0], /council_assignments/);
  assert.match(syncFn[0], /p_ano_lectivo IS NULL OR n\.data->>'anoLectivo' = p_ano_lectivo/);
});

test('a quarentena local preserva todas as disciplinas das turmas atribuídas e bloqueia outras turmas', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('function _teacherNoteStillAllowed(');
  const end = sync.indexOf('\n  async function _quarentenarNotasSemAcesso', start);
  assert.ok(start >= 0 && end > start, 'helper de autorização de leitura encontrado');
  const context = { Map, Set, String };
  vm.runInNewContext(sync.slice(start, end) + '\nthis.check = _teacherNoteStillAllowed;', context);
  const students = new Map([
    ['a1', { id: 'a1', classe: '8', turma: 'A' }],
    ['a2', { id: 'a2', classe: '8', turma: 'A' }],
    ['a3', { id: 'a3', classe: '8', turma: 'B' }],
    ['a4', { id: 'a4', classe: '9', turma: 'A' }],
    ['a5', { id: 'a5', classe: '7', turma: 'C' }]
  ]);
  const assignments = [{ classe: '8', turma: 'A', disciplina: 'Matemática' }];
  const council = { classe: '7', turmas: new Set(['C']) };

  assert.equal(context.check({ alunoId: 'a1', disciplina: 'Matemática' }, students, assignments, council), true);
  assert.equal(context.check({ alunoId: 'a2', disciplina: 'História' }, students, assignments, council), true);
  assert.equal(context.check({ alunoId: 'a3', disciplina: 'Matemática' }, students, assignments, council), false);
  assert.equal(context.check({ alunoId: 'a4', disciplina: 'Matemática' }, students, assignments, council), false);
  assert.equal(context.check({ alunoId: 'a5', disciplina: 'Biologia' }, students, assignments, council), true);
  assert.equal(context.check({ alunoId: 'missing', disciplina: 'Matemática' }, students, assignments, council), false);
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
