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

// Regressão sintética: reproduz os seis formatos/volumes sem reutilizar listas reais.
// Os nomes, matrículas e observações são inteiramente fictícios e gerados em memória.
const fixtures = [
  { file: '7ª classe sintética', groups: 18, students: 1046, declared: 1043 },
  { file: '8ª classe sintética', groups: 10, students: 573, declared: 575 },
  { file: '9ª classe sintética', groups: 8, students: 521, declared: 521 },
  { file: '1º EJA sintético', groups: 6, students: 194, declared: 194 },
  { file: '2º EJA sintético', groups: 6, students: 175, declared: 175 },
  { file: '8ª classe XLSX sintético', groups: 10, students: 573, declared: 575 }
];
const results = [];
for (const expected of fixtures) {
  const rows = [[`Total de alunos da ${expected.file}`, expected.declared]];
  let sequence = 0;
  for (let groupIndex = 0; groupIndex < expected.groups; groupIndex++) {
    const size = Math.floor(expected.students / expected.groups) +
      (groupIndex < expected.students % expected.groups ? 1 : 0);
    const students = Array.from({ length: size }, (_, index) => ({
      order: index + 1,
      gender: (index + groupIndex) % 2 === 0 ? 'M' : 'F'
    }));
    const male = students.filter(student => student.gender === 'M').length;
    const female = students.length - male;
    // Uma discrepância deliberada por ficheiro sintético confirma que o parser
    // preserva os totais declarados e não corrige estatísticas automaticamente.
    rows.push([], ['', '', '', 'M', male + (groupIndex === 0 ? 1 : 0)]);
    rows.push(['', '', '', 'F', female]);
    rows.push(['Ordem', 'Matrícula', 'Nome', 'Idade', 'Género', 'Língua', 'Vez', 'Observações']);
    for (const student of students) {
      sequence++;
      rows.push([
        student.order,
        `SYN-${String(sequence).padStart(5, '0')}`,
        `Aluno Fictício ${String(sequence).padStart(5, '0')}`,
        14 + (sequence % 5),
        student.gender,
        sequence % 2 ? 'Inglês' : 'Francês',
        '1',
        ''
      ]);
    }
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Capa sem alunos']]), 'Início');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Lista');
  const selected = sandbox.selectWorksheet(workbook);
  assert.ok(selected, `Não foi encontrada folha/lista reconhecível em ${expected.file}`);
  assert.equal(selected.sheetName, 'Lista');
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
  assert.equal(genderDiscrepancies.length, 1,
    `A discrepância sintética de género deve ser assinalada uma única vez em ${expected.file}`);
  for (const student of selected.result.students) {
    assert.ok(student.name.startsWith('Aluno Fictício '));
    assert.ok(Number.isInteger(student.order) && student.order > 0);
  }
  results.push({
    ficheiroSintetico: expected.file,
    folha: selected.sheetName,
    blocos: selected.result.groups.length,
    alunos: selected.result.students.length,
    totalDeclarado: selected.result.declaredTotal,
    reinicioNumeracao: 'validado',
    divergenciasMFAssinalizadas: genderDiscrepancies.length
  });
}
console.log(JSON.stringify({
  resultado: 'PASSOU',
  testeSintetico: { folha: synthetic.sheetName, blocos: 2, alunos: 3 },
  fixturesSinteticas: results,
  nota: 'Todos os dados são fictícios e gerados em memória; não são descarregados ficheiros escolares.'
}, null, 2));
