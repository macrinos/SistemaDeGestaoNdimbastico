const test = require('node:test');
const assert = require('node:assert/strict');
const importar = require('../js/sge-import-modelo.js');

test('a lista remota completa inclui alunos que ainda não existem na cache local', () => {
  const remotos = [
    { id: 'srv-1', nome: 'Ana Silva', processo: '100/6' },
    { id: 'srv-2', nome: 'Bruno Pedro', processo: '101/6' }
  ];
  const locais = [{ id: 'srv-1', nome: 'Ana Silva antiga', processo: '100/6' }];
  const combinados = importar.combinarRegistosAlunos(remotos, locais);

  assert.deepEqual(combinados.map(a => a.id).sort(), ['srv-1', 'srv-2']);
  assert.equal(combinados.find(a => a.id === 'srv-1').nome, 'Ana Silva');
});

test('as alterações locais pendentes prevalecem e são mantidas mesmo sem cópia remota', () => {
  const remotos = [{ id: 'srv-1', nome: 'Nome remoto', _updatedAt: 20 }];
  const locais = [
    { id: 'srv-1', nome: 'Nome local pendente', _syncPending: true, _updatedAt: 30 },
    { id: 'srv-2', nome: 'Novo aluno pendente', _syncPending: true }
  ];
  const combinados = importar.combinarRegistosAlunos(remotos, locais);

  assert.equal(combinados.length, 2);
  assert.equal(combinados.find(a => a.id === 'srv-1').nome, 'Nome local pendente');
  assert.equal(combinados.find(a => a.id === 'srv-2').nome, 'Novo aluno pendente');
});

test('um registo local antigo ausente do servidor não é ressuscitado', () => {
  const remotos = [{ id: 'srv-1', nome: 'Aluno actual' }];
  const locais = [
    { id: 'srv-1', nome: 'Aluno actual antigo' },
    { id: 'apagado-no-servidor', nome: 'Duplicado eliminado' }
  ];
  const combinados = importar.combinarRegistosAlunos(remotos, locais);

  assert.deepEqual(combinados.map(a => a.id), ['srv-1']);
});

test('a reimportação reutiliza o mesmo aluno pelo número de processo, mesmo já usado no lote', () => {
  const aluno = { id: 'aluno-existente', nome: 'Ana Silva', processo: '100/6', classe: '8', turma: 'A' };
  const resultado = importar.encontrarAlunoExistente(
    [aluno],
    { nome: 'Ana Silva', processo: '100 / 6' },
    { classe: '8', turma: 'A' },
    { 'aluno-existente': true }
  );

  assert.equal(resultado.id, 'aluno-existente');
});

test('alunos homónimos com processos diferentes continuam a ser distinguidos', () => {
  const primeiro = { id: 'aluno-1', nome: 'Ana Silva', processo: '100/6', classe: '8', turma: 'A' };
  const segundo = { id: 'aluno-2', nome: 'Ana Silva', processo: '200/6', classe: '8', turma: 'A' };
  const resultado = importar.encontrarAlunoExistente(
    [primeiro, segundo],
    { nome: 'Ana Silva', processo: '200/6' },
    { classe: '8', turma: 'A' },
    { 'aluno-1': true }
  );

  assert.equal(resultado.id, 'aluno-2');
});

test('um processo diferente não faz corresponder um homónimo já registado', () => {
  const aluno = { id: 'aluno-existente', nome: 'Ana Silva', processo: '100/6', classe: '8', turma: 'A' };
  const resultado = importar.encontrarAlunoExistente(
    [aluno],
    { nome: 'Ana Silva', processo: '999/6' },
    { classe: '8', turma: 'A' },
    {}
  );

  assert.equal(resultado, null);
});

test('o mesmo nome sem processo, na mesma turma, reutiliza o registo existente', () => {
  const aluno = { id: 'aluno-existente', nome: 'Ana Silva', processo: '', classe: '8', turma: 'A' };
  const resultado = importar.encontrarAlunoExistente(
    [aluno],
    { nome: 'Ana Silva', processo: '' },
    { classe: '8', turma: 'A' },
    { 'aluno-existente': true }
  );

  assert.equal(resultado.id, 'aluno-existente');
});
