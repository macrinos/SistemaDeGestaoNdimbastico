const test = require('node:test');
const assert = require('node:assert/strict');
const matching = require('../js/academic-history-matching.js');

test('normaliza acentos, caixa e espaços no nome', () => {
  assert.equal(matching.normalizeStudentName('  João   da   Conceição '), 'JOAO DA CONCEICAO');
});

test('associa automaticamente por nome exacto e único, sem exigir número de processo', () => {
  const aluno = { id: 'a1', name: 'João Manuel' };
  const result = matching.evaluateMatch(
    { name: 'JOAO MANUEL' },
    [aluno]
  );
  assert.equal(result.decision, 'auto_link');
  assert.equal(result.reason, 'exact_unique_name');
  assert.equal(result.student.id, 'a1');
});

test('nome semelhante nunca gera associação automática', () => {
  const result = matching.evaluateMatch(
    { name: 'Ana Paula Nunes' },
    [{ id: 'a1', name: 'Ana Paula Nunez' }]
  );
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.candidates[0].reason, 'similar_name_requires_review');
});

test('nomes exactos duplicados exigem escolha manual mesmo que os processos sejam diferentes', () => {
  const result = matching.evaluateMatch(
    { name: 'Carlos Alberto' },
    [
      { id: 'a1', process: '001', name: 'Carlos Alberto' },
      { id: 'a2', process: '002', name: 'Carlos Alberto' }
    ]
  );
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.reason, 'duplicate_exact_names');
});

test('sem candidato não cria identidade automaticamente', () => {
  const result = matching.evaluateMatch(
    { name: 'Nome Novo' },
    [{ id: 'a1', name: 'Outro Nome' }]
  );
  assert.equal(result.decision, 'no_candidate');
  assert.match(result.reason, /requires_review/);
});

test('nome de origem em falta bloqueia associação', () => {
  const result = matching.evaluateMatch({ name: '' }, []);
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.reason, 'missing_source_name');
});


test('associa automaticamente apenas quando nome e número de processo coincidem',()=>{
 const aluno={id:'a1',name:'João Manuel',process_number:'001/2024'};
 const result=matching.evaluateMatch(
  {name:'JOAO MANUEL',process_number:' 001/2024 '},
  [aluno]
 );
 assert.equal(result.decision,'auto_link');
 assert.equal(result.reason,'exact_name_and_process');
 assert.equal(result.student.id,'a1');
});

test('mesmo processo com nome divergente exige revisão manual',()=>{
 const result=matching.evaluateMatch(
  {name:'João Manuel',process_number:'001/2024'},
  [{id:'a1',name:'João Manel',process_number:'001/2024'}]
 );
 assert.equal(result.decision,'manual_review');
 assert.equal(result.reason,'process_match_name_mismatch');
});

test('mesmo nome com processo diferente ou ausente exige revisão manual',()=>{
 for(const process_number of ['002/2024','']){
  const result=matching.evaluateMatch(
   {name:'João Manuel',process_number:'001/2024'},
   [{id:'a1',name:'João Manuel',process_number}]
  );
  assert.equal(result.decision,'manual_review');
  assert.equal(result.reason,'name_match_process_mismatch_or_missing');
 }
});
