'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
const start = source.indexOf('function resolveGeneratedAccountRoster(');
const end = source.indexOf('\\nfunction normalizedNamePart(', start);
assert.ok(start >= 0 && end > start, 'resolveGeneratedAccountRoster não encontrada.');
const helper = source.slice(start, end)
  .replace(/:any\[\]/g, '')
  .replace(/:any\b/g, '')
  .replace(/:string\b/g, '')
  .replace(/new Set<[^>]+>\(/g, 'new Set(');

const sandbox = {
  str: (value, limit = 160) => String(value ?? '').trim().slice(0, limit),
  normalizedPersonName: value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(),
  Set, String, Array
};
vm.createContext(sandbox);
vm.runInContext(helper + '\nthis.resolve = resolveGeneratedAccountRoster;', sandbox, { timeout: 5000 });

function fixture() {
  const profs = Array.from({ length: 75 }, (_, i) => ({
    id: i + 1, nome: 'Professor ' + (i + 1), func: 'Professor'
  }));
  const forcaTrabalho = [];
  for (let i = 0; i < 72; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Professores frente ao aluno',
    nome: 'Professor ' + (i + 1), operacionalProfessorId: i + 1
  });
  for (let i = 72; i < 75; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Professores sem horários',
    nome: 'Professor ' + (i + 1), operacionalProfessorId: i + 1
  });
  for (let i = 0; i < 3; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Direcção do Colégio', nome: 'Director ' + (i + 1)
  });
  for (let i = 0; i < 9; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Pessoal administrativo', nome: 'Funcionário ' + (i + 1)
  });
  for (let i = 0; i < 2; i++) forcaTrabalho.push({
    ativo: true, grupo: 'Funcionários doentes', nome: 'Doente ' + (i + 1)
  });
  return { profs, forcaTrabalho };
}

test('selecciona os 72 professores da secção correcta e os 12 funcionários activos', () => {
  const roster = fixture();
  // Perfis sem horário não podem ser contados como professores frente ao aluno.
  // Registos arquivados também não podem interferir nas contagens activas.
  roster.forcaTrabalho.push(
    { ativo: false, grupo: 'Professores frente ao aluno', nome: 'Arquivado', operacionalProfessorId: 999 },
    { ativo: false, grupo: 'Direcção do Colégio', nome: 'Director arquivado' },
    { ativo: false, grupo: 'Pessoal administrativo', nome: 'Funcionário arquivado' }
  );
  const result = sandbox.resolve(roster);
  assert.ok(result);
  assert.equal(result.teachers.length, 72);
  assert.equal(result.teachers[0].id, 1);
  assert.equal(result.teachers.at(-1).id, 72);
  assert.equal(result.direction.length, 3);
  assert.equal(result.administrative.length, 9);
  assert.equal(result.staff.length, 12);
});

test('bloqueia a geração se faltar a ligação operacional de um professor', () => {
  const roster = fixture();
  delete roster.forcaTrabalho[0].operacionalProfessorId;
  assert.equal(sandbox.resolve(roster), null);
});

test('bloqueia ligações duplicadas ou identidades divergentes sem criar contas', () => {
  const duplicate = fixture();
  duplicate.forcaTrabalho[1].operacionalProfessorId = 1;
  assert.equal(sandbox.resolve(duplicate), null);

  const mismatch = fixture();
  mismatch.forcaTrabalho[0].nome = 'Outra Pessoa';
  assert.equal(sandbox.resolve(mismatch), null);
});

test('bloqueia contagens incorrectas das secções administrativas e da Direcção', () => {
  const roster = fixture();
  roster.forcaTrabalho = roster.forcaTrabalho.filter(row =>
    !(row.grupo === 'Pessoal administrativo' && row.nome === 'Funcionário 9')
  );
  assert.equal(sandbox.resolve(roster), null);
});
