'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
const start = source.indexOf('function resolveGeneratedAccountRoster(');
const end = source.indexOf('\nfunction normalizedNamePart(', start);
assert.ok(start >= 0 && end > start, 'resolveGeneratedAccountRoster não encontrada.');
const helper = source.slice(start, end)
  .replace(/:any\[\]/g, '')
  .replace(/:any\b/g, '')
  .replace(/:string\b/g, '')
  .replace(/new Set<[^>]+>\(/g, 'new Set(');

const sandbox = {
  str: (value, limit = 160) => String(value ?? '').trim().slice(0, limit),
  normalizedPersonName: value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(),
  teacherAssignments: teacher => ({ assignments: teacher && Array.isArray(teacher.hor) && teacher.hor.length ? [{}] : [] }),
  Set, String, Array
};
vm.createContext(sandbox);
vm.runInContext(helper + '\nthis.resolve = resolveGeneratedAccountRoster;', sandbox, { timeout: 5000 });

function fixture(frontCount = 72, directionCount = 3, administrativeCount = 9, withoutSchedule = 3) {
  const profs = Array.from({ length: frontCount + withoutSchedule }, (_, i) => ({
    id: i + 1, nome: 'Professor ' + (i + 1), func: 'Professor',
    hor: i < frontCount ? [[ '7ª Classe - A\\nMatemática' ]] : []
  }));
  const forcaTrabalho = [];
  for (let i = 0; i < frontCount; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Professores frente ao aluno',
    nome: 'Professor ' + (i + 1), operacionalProfessorId: i + 1
  });
  for (let i = frontCount; i < frontCount + withoutSchedule; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Professores sem horários',
    nome: 'Professor ' + (i + 1), operacionalProfessorId: i + 1
  });
  for (let i = 0; i < directionCount; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Direcção do Colégio', nome: 'Director ' + (i + 1)
  });
  for (let i = 0; i < administrativeCount; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Pessoal administrativo', nome: 'Funcionário ' + (i + 1)
  });
  for (let i = 0; i < 2; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Funcionários doentes', nome: 'Doente ' + (i + 1)
  });
  return { profs, forcaTrabalho };
}

test('aceita a quantidade real de professores frente ao aluno e funcionários sem contagens fixas', () => {
  const roster = fixture(71, 3, 9, 3);
  const result = sandbox.resolve(roster);
  assert.ok(result);
  assert.equal(result.teachers.length, 71);
  assert.equal(result.direction.length, 3);
  assert.equal(result.administrative.length, 9);
  assert.equal(result.staff.length, 12);
});

test('aceita outras dimensões de Força de Trabalho sem depender de uma base de dados específica', () => {
  const result = sandbox.resolve(fixture(14, 2, 5, 4));
  assert.ok(result);
  assert.equal(result.teachers.length, 14);
  assert.equal(result.direction.length, 2);
  assert.equal(result.administrative.length, 5);
  assert.equal(result.staff.length, 7);
});

test('exclui perfis sem horário e registos arquivados', () => {
  const roster = fixture();
  roster.forcaTrabalho.push(
    { ativo: false, grupo: 'Professores frente ao aluno', nome: 'Arquivado', operacionalProfessorId: 999 },
    { ativo: false, grupo: 'Direcção do Colégio', nome: 'Director arquivado' },
    { ativo: false, grupo: 'Pessoal administrativo', nome: 'Funcionário arquivado' }
  );
  const result = sandbox.resolve(roster);
  assert.ok(result);
  assert.equal(result.teachers.length, 72);
  assert.equal(result.direction.length, 3);
  assert.equal(result.administrative.length, 9);
});

test('bloqueia se faltar a ligação operacional de um professor', () => {
  const roster = fixture(71, 3, 9, 3);
  delete roster.forcaTrabalho[0].operacionalProfessorId;
  assert.equal(sandbox.resolve(roster), null);
});

test('bloqueia ligações duplicadas ou identidades divergentes sem criar contas', () => {
  const duplicate = fixture(71, 3, 9, 3);
  duplicate.forcaTrabalho[1].operacionalProfessorId = 1;
  assert.equal(sandbox.resolve(duplicate), null);

  const mismatch = fixture(71, 3, 9, 3);
  mismatch.forcaTrabalho[0].nome = 'Outra Pessoa';
  assert.equal(sandbox.resolve(mismatch), null);
});

test('bloqueia registos activos sem nome', () => {
  const roster = fixture(71, 3, 9, 3);
  roster.forcaTrabalho.push({ ativo: true, grupo: 'Pessoal administrativo', nome: ' ' });
  assert.equal(sandbox.resolve(roster), null);
});
