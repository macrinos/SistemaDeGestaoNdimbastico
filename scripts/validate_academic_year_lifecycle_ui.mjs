import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
assert.match(js, /client\.rpc\(requestedTestMode\?'begin_academic_year_test_closure':'begin_academic_year_closure'/, 'A UI deve iniciar o processo anual normal ou em modo de teste reversível.');
assert.match(js, /id=\"ayl-test-mode\"/, 'A UI deve expor a opção explícita de teste reversível.');
assert.match(js, /rpc\('rollback_academic_year_test'/, 'A UI deve disponibilizar a RPC de reversão.');
assert.match(js, /client\.rpc\('consolidate_academic_year_results'/, 'A UI deve chamar a consolidação transaccional.');
assert.match(js, /status==='Recurso'\?'recurso'/, 'Recurso não pode ser classificado como aprovado.');
assert.match(js, /status==='Desistido\/a'\?'desistente'/, 'Desistências devem manter situação própria.');
assert.match(js, /result\.key==='finalist'/, 'Finalistas devem ser explicitamente identificados.');
assert.match(js, /academic_student_id:null[\s\S]*identity_status:'pending'/, 'A identidade histórica não pode ser presumida nem confundida com masterId.');
assert.match(js, /Nenhuma matrícula foi criada/, 'A consolidação não pode criar matrículas.');

assert.match(js, /function buildSourceSnapshot\(students,notes,councilDecisions\)/,
  'A análise deve guardar uma fotografia determinística dos dados e decisões.');
const analyzeBlock = js.slice(js.indexOf('async function analyze('), js.indexOf('async function persistResults('));
assert.ok(analyzeBlock.includes('sourceSnapshot'), 'A análise deve guardar a fotografia da fonte usada.');
assert.ok(analyzeBlock.includes('councilDecisions:councilResult.data'), 'A análise deve associar a fotografia do Conselho.');
const persistBlock = js.slice(js.indexOf('async function persistResults('), js.indexOf('async function loadIdentityReviews('));
assert.ok(persistBlock.indexOf('window._invalidarCache()') < persistBlock.indexOf('window.getAlunosAnoLectivo(analyzed.year)'),
  'A consolidação deve invalidar caches antes da leitura remota.');
assert.ok(persistBlock.indexOf('freshSnapshot!==analyzed.sourceSnapshot') < persistBlock.indexOf("requestedTestMode?'begin_academic_year_test_closure':'begin_academic_year_closure'"),
  'A consolidação deve detectar alterações antes de iniciar o encerramento.');
assert.ok(persistBlock.includes('student_snapshot:Object.fromEntries'), 'A consolidação deve enviar a fotografia completa do aluno para validação transaccional.');
assert.ok(js.includes('lastPendingIdentityCount===0&&lastPendingTransitionCount===0'),
  'A materialização só deve ser desbloqueada quando as duas filas de revisão estiverem vazias.');
assert.ok(js.includes("lastPendingIdentityCount=list.filter(row=>row.review_status==='pending').length"),
  'A interface deve contar as identidades ainda não resolvidas.');
assert.ok(js.includes("lastPendingTransitionCount=rows.filter(row=>row.review_status==='pending').length"),
  'A interface deve contar as decisões administrativas ainda pendentes.');
assert.ok(!js.includes('Revisão administrativa concluída. Identidades e destinos estão prontos'),
  'A interface não pode declarar a revisão concluída enquanto existirem pendências.');
assert.ok(js.includes("rpc('reject_academic_year_repeat'"),
  'A interface deve registar a decisão administrativa de não autorizar repetência.');
assert.ok(js.includes('Não autorizar continuidade'),
  'A interface deve expor claramente a decisão de não criar matrícula para o reprovado.');
assert.ok(persistBlock.includes('await analyze(analyzed.year)'),
  'Se os dados mudarem, a análise deve ser actualizada e a gravação interrompida.');

const helperStart = js.indexOf('function stableSnapshotValue');
const helperEnd = js.indexOf('function classify', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Funções de snapshot encontradas.');
const snapshot = new Function(js.slice(helperStart, helperEnd) + '; return buildSourceSnapshot;')();
const original = snapshot(
  [{ id: 'A1', nome: 'Aluno', classe: '7' }],
  [{ id: 'N1', alunoId: 'A1', mt1: 10 }],
  [{ id: 'A1', disciplina: 'Matemática', nota: 12 }]
);
assert.equal(original, snapshot(
  [{ classe: '7', nome: 'Aluno', id: 'A1' }],
  [{ mt1: 10, alunoId: 'A1', id: 'N1' }],
  [{ nota: 12, disciplina: 'Matemática', id: 'A1' }]
), 'A fotografia deve ignorar apenas a ordem das propriedades e ordenar registos por ID.');
assert.notEqual(original, snapshot(
  [{ id: 'A1', nome: 'Aluno', classe: '7' }],
  [{ id: 'N1', alunoId: 'A1', mt1: 11 }],
  [{ id: 'A1', disciplina: 'Matemática', nota: 12 }]
), 'Uma alteração de nota deve invalidar a análise anterior.');
assert.notEqual(original, snapshot(
  [{ id: 'A1', nome: 'Aluno', classe: '7' }],
  [{ id: 'N1', alunoId: 'A1', mt1: 10 }],
  [{ id: 'A1', disciplina: 'Matemática', nota: 13 }]
), 'Uma alteração da decisão do Conselho deve invalidar a análise anterior.');

console.log('PASS — integração da interface com as RPCs e preservação das regras de transição.');
