const test = require('node:test');
const assert = require('node:assert/strict');
const matching = require('../js/academic-history-matching.js');

test('normaliza acentos, caixa e espaços no nome', () => {
  assert.equal(matching.normalizeStudentName('  João   da   Conceição '), 'JOAO DA CONCEICAO');
});

test('normaliza número de processo sem remover separadores', () => {
  assert.equal(matching.normalizeProcessNumber(' ab / 001 '), 'AB/001');
  assert.notEqual(matching.normalizeProcessNumber('AB/001'), matching.normalizeProcessNumber('AB001'));
});

test('associa automaticamente apenas por processo e nome exactos e únicos', () => {
  const aluno = { id: 'a1', process: '2024/001', name: 'João Manuel' };
  const result = matching.evaluateMatch(
    { process: '2024/001', name: 'JOAO MANUEL' },
    [aluno]
  );
  assert.equal(result.decision, 'auto_link');
  assert.equal(result.reason, 'exact_process_and_name');
  assert.equal(result.student.id, 'a1');
});

test('mesmo processo com nome diferente exige revisão', () => {
  const result = matching.evaluateMatch(
    { process: '001', name: 'João Manuel' },
    [{ id: 'a1', process: '001', name: 'João M. Manuel' }]
  );
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.candidates[0].reason, 'same_process_name_mismatch');
});

test('mesmo nome com processo diferente exige revisão', () => {
  const result = matching.evaluateMatch(
    { process: '002', name: 'Maria José' },
    [{ id: 'a1', process: '001', name: 'Maria Jose' }]
  );
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.candidates[0].reason, 'same_name_process_mismatch');
});

test('nome semelhante nunca gera associação automática', () => {
  const result = matching.evaluateMatch(
    { process: '002', name: 'Ana Paula Nunes' },
    [{ id: 'a1', process: '001', name: 'Ana Paula Nunez' }]
  );
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.candidates[0].reason, 'similar_name_requires_review');
});

test('duplicados exactos exigem escolha manual', () => {
  const result = matching.evaluateMatch(
    { process: '001', name: 'Carlos Alberto' },
    [
      { id: 'a1', process: '001', name: 'Carlos Alberto' },
      { id: 'a2', process: '001', name: 'Carlos Alberto' }
    ]
  );
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.reason, 'duplicate_exact_identities');
});

test('sem candidato não cria identidade automaticamente', () => {
  const result = matching.evaluateMatch(
    { process: '999', name: 'Nome Novo' },
    [{ id: 'a1', process: '001', name: 'Outro Nome' }]
  );
  assert.equal(result.decision, 'no_candidate');
  assert.match(result.reason, /requires_review/);
});

test('nome de origem em falta bloqueia associação', () => {
  const result = matching.evaluateMatch({ process: '001', name: '' }, []);
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.reason, 'missing_source_name');
});
