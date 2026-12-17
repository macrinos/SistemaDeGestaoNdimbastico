import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';

const APP = fs.readFileSync(path.join(process.cwd(), 'js/app.js'), 'utf8');
const parserStart = APP.indexOf('function _impNormHeader(');
const parserEnd = APP.indexOf('function _impEscapeHtml(', parserStart);
const selectorStart = APP.indexOf('function _impSelectWorksheet(', parserEnd);
const selectorEnd = APP.indexOf('async function processarExcel(', selectorStart);
if ([parserStart, parserEnd, selectorStart, selectorEnd].some(index => index < 0)) {
  throw new Error('Não foi possível localizar as funções do importador no js/app.js.');
}
const source = APP.slice(parserStart, parserEnd) + APP.slice(selectorStart, selectorEnd) +
  '\nglobalThis.selectWorksheet = _impSelectWorksheet;';
const sandbox = { _detectarSexo: () => '', XLSX };
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { timeout: 5000 });

// Teste sintético: folha da lista fora da primeira posição e dois blocos.
const header = ['Ordem', 'Matrícula', 'Nome', 'Idade', 'Género', 'Língua', 'Vez', 'Observações'];
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['Capa do livro'], ['Folha sem lista de alunos']
]), 'Início');
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['Lista de alunos — teste sintético'], [], header,
  [1, 'MAT-001', 'Aluno de Teste Um', 14, 'M', 'Inglês', '1', 'Observação A'],
  [2, 'MAT-002', 'Aluna de Teste Dois', 15, 'F', 'Francês', '2', ''],
  [], header,
  [1, 'MAT-003', 'Aluno de Teste Três', 18, 'M', 'Inglês', '1', 'Observação B']
]), 'Lista');
const synthetic = sandbox.selectWorksheet(workbook);
assert.ok(synthetic, 'Deve encontrar uma folha com listas de alunos.');
assert.equal(synthetic.sheetName, 'Lista');
assert.equal(synthetic.result.groups.length, 2);
assert.equal(synthetic.result.students.length, 3);
const [first, second, third] = synthetic.result.students;
assert.equal(first.enrollment, 'MAT-001');
assert.equal(first.name, 'Aluno de Teste Um');
assert.equal(first.age, 14);
assert.equal(first.gender, 'M');
assert.equal(first.language, 'Inglês');
assert.equal(first.turn, '1');
assert.equal(first.notes, 'Observação A');
assert.equal(second.gender, 'F');
assert.equal(second.language, 'Francês');
assert.equal(third.enrollment, 'MAT-003');

// Garantia estática do fluxo: a análise/pré-visualização não pode gravar dados.
const processStart = APP.indexOf('async function processarExcel(file){');
const confirmStart = APP.indexOf('async function confirmarImportacaoExcel(){', processStart);
const cancelStart = APP.indexOf('function cancelarPreviewExcel(){', confirmStart);
assert.ok(processStart >= 0 && confirmStart > processStart && cancelStart > confirmStart,
  'As fases de análise, confirmação e cancelamento devem existir separadamente.');
const previewCode = APP.slice(processStart, confirmStart);
const confirmCode = APP.slice(confirmStart, cancelStart);
assert.doesNotMatch(previewCode, /\b(?:fbWrite|dbPut|scheduleAutoSync)\s*\(/,
  'A análise/pré-visualização não pode escrever nem iniciar sincronização.');
assert.match(previewCode, /_impRenderPreview\s*\(/,
  'A análise deve terminar na pré-visualização.');
assert.match(confirmCode, /fbWrite\s*\(/,
  'A gravação deve existir apenas na confirmação explícita.');
assert.match(confirmCode, /dbPut\s*\(/,
  'A cache local deve ser actualizada apenas na confirmação explícita.');
assert.match(APP, /btnImpConfirm\.addEventListener\('click',\s*confirmarImportacaoExcel\)/,
  'O botão de confirmação deve estar ligado ao handler de gravação.');

// Testes de regressão nos ficheiros de referência mantidos na branch docs/modelos-exame.
// A saída contém apenas contagens: nunca imprimir nomes, matrículas ou outros dados pessoais.
const fixtureDir = path.join(process.cwd(), 'fixtures-listas', 'docs', 'modelos-exame');
const fixtures = [
  { file: '7ª 2026-2027.csv', groups: 18, students: 1046, declared: 1043 },
  { file: '8ª 2026-2027.csv', groups: 10, students: 573, declared: 575 },
  { file: '9ª 2026-2027.csv', groups: 8, students: 521, declared: 521 },
  { file: '1º Ano do EJA-2026-2027.csv', groups: 6, students: 194, declared: 194 },
  { file: '2º Ano do EJA-2026-2027.csv', groups: 6, students: 175, declared: 175 },
  { file: '8ª 2026-2027.xlsx', groups: 10, students: 573, declared: 575 }
];
const results = [];
for (const expected of fixtures) {
  const filePath = path.join(fixtureDir, expected.file);
  assert.ok(fs.existsSync(filePath), `Ficheiro de referência em falta: ${expected.file}`);
  const options = expected.file.toLowerCase().endsWith('.csv') ? { codepage: 1252 } : {};
  const fileBuffer = fs.readFileSync(filePath);
  const sourceWorkbook = XLSX.read(fileBuffer, { type: 'buffer', ...options });
  const selected = sandbox.selectWorksheet(sourceWorkbook);
  assert.ok(selected, `Não foi encontrada folha/lista reconhecível em ${expected.file}`);
  assert.equal(selected.result.groups.length, expected.groups,
    `Número de blocos incorrecto em ${expected.file}`);
  assert.equal(selected.result.students.length, expected.students,
    `Número de alunos incorrecto em ${expected.file}`);
  assert.equal(selected.result.declaredTotal, expected.declared,
    `Total declarado incorrecto em ${expected.file}`);
  assert.equal(selected.result.students.length - selected.result.declaredTotal,
    expected.students - expected.declared,
    `A discrepância estatística foi alterada em ${expected.file}`);
  const genderDiscrepancies = [];
  for (const group of selected.result.groups) {
    assert.ok(group.students.length > 0, `Bloco vazio em ${expected.file}`);
    assert.equal(group.students[0].order, 1,
      `A numeração não reinicia no bloco ${group.index} de ${expected.file}`);
    const male = group.students.filter(student => student.gender === 'M').length;
    const female = group.students.filter(student => student.gender === 'F').length;
    assert.notEqual(group.expectedMale, null,
      `Contagem masculina declarada não detectada no bloco ${group.index} de ${expected.file}`);
    assert.notEqual(group.expectedFemale, null,
      `Contagem feminina declarada não detectada no bloco ${group.index} de ${expected.file}`);
    if (group.expectedMale !== male || group.expectedFemale !== female) {
      genderDiscrepancies.push({
        bloco: group.index,
        masculinoDeclarado: group.expectedMale,
        masculinoDetectado: male,
        femininoDeclarado: group.expectedFemale,
        femininoDetectado: female
      });
    }
  }
  results[results.length - 1].divergenciasMFAssinalizadas = genderDiscrepancies.length;
  for (const student of selected.result.students) {
    assert.ok(student.name.trim(), `Nome vazio detectado em ${expected.file}`);
    assert.ok(Number.isInteger(student.order) && student.order > 0,
      `Ordem inválida detectada em ${expected.file}`);
  }
  results.push({
    ficheiro: expected.file,
    folha: selected.sheetName,
    blocos: selected.result.groups.length,
    alunos: selected.result.students.length,
    reinicioNumeracao: 'validado',
    divergenciasMFAssinalizadas: 0
  });
}
console.log(JSON.stringify({
  resultado: 'PASSOU',
  testeSintetico: { folha: synthetic.sheetName, blocos: 2, alunos: 3 },
  ficheirosReais: results,
  nota: 'Apenas contagens e metadados estruturais; conteúdo pessoal omitido.'
}, null, 2));
