import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = process.cwd();
const map = JSON.parse(fs.readFileSync(root + '/docs/pauta-geral/maps/eja1-transicao.json', 'utf8'));
const engine = fs.readFileSync(root + '/js/pauta-xlsm-engine.js', 'utf8');

new Function(engine);

const protectStart = engine.indexOf('  function protectFormulaStrings(');
const protectEnd = engine.indexOf('\n  function shiftFormulaForSheet(', protectStart);
const deletionStart = engine.indexOf('  function shiftFormulaForSheetDeletion(');
const deletionEnd = engine.indexOf('\n  function protectFormulaStrings(', deletionStart);
assert.ok(protectStart >= 0 && protectEnd > protectStart, 'Função protectFormulaStrings não encontrada.');
assert.ok(deletionStart >= 0 && deletionEnd > deletionStart, 'Função shiftFormulaForSheetDeletion não encontrada.');

const shiftFormulaForSheetDeletion = new Function(
  engine.slice(protectStart, protectEnd) + '\n' +
  engine.slice(deletionStart, deletionEnd) +
  '\nreturn shiftFormulaForSheetDeletion;'
)();

const cases = [
  {
    name: 'COUNTIF com intervalo qualificado apenas no primeiro extremo',
    formula: `COUNTIF('Pauta Final'!$BG$16:$BG$115,"TRANSITA")`,
    expected: `COUNTIF('Pauta Final'!$BG$16:$BG$16,"TRANSITA")`,
    currentSheet: 'Estatística'
  },
  {
    name: 'COUNTIFS com dois intervalos entre folhas',
    formula: `COUNTIFS('Pauta Final'!$BG$16:$BG$115,"TRANSITA",'Pauta Final'!$AZ$16:$AZ$115,"F")`,
    expected: `COUNTIFS('Pauta Final'!$BG$16:$BG$16,"TRANSITA",'Pauta Final'!$AZ$16:$AZ$16,"F")`,
    currentSheet: 'Estatística'
  },
  {
    name: 'Referência individual para rodapé deslocado',
    formula: `'Pauta Final'!BI117`,
    expected: `'Pauta Final'!BI18`,
    currentSheet: 'Termos de Frequência'
  },
  {
    name: 'Intervalo não qualificado na própria folha',
    formula: 'SUM(A16:A115)',
    expected: 'SUM(A16:A16)',
    currentSheet: 'Pauta Final'
  },
  {
    name: 'Função LOG100 não pode ser confundida com célula',
    formula: 'LOG100(A16)',
    expected: 'LOG100(A16)',
    currentSheet: 'Pauta Final'
  },
  {
    name: 'Texto literal não pode ser alterado',
    formula: 'IF(A16="A115",A115,"")',
    expected: 'IF(A16="A115",A16,"")',
    currentSheet: 'Pauta Final'
  },
  {
    name: 'Não alterar referência a outra folha',
    formula: `'Other Sheet'!A115+'Pauta Final'!E115`,
    expected: `'Other Sheet'!A115+'Pauta Final'!E16`,
    currentSheet: 'Termos de Frequência'
  },
  {
    name: 'Área de impressão deve encolher até ao rodapé',
    formula: `'Pauta Final'!$A$16:$BJ$123`,
    expected: `'Pauta Final'!$A$16:$BJ$24`,
    currentSheet: 'Estatística'
  }
];

for (const test of cases) {
  const actual = shiftFormulaForSheetDeletion(
    test.formula, 'Pauta Final', test.currentSheet, 17, 99
  );
  assert.equal(actual, test.expected, test.name);
}

const drawingStart = engine.indexOf('  function shiftDrawingRowForDeletion(');
const drawingEnd = engine.indexOf('\n  function resolvePackagePath(', drawingStart);
const pathStart = engine.indexOf('  function resolvePackagePath(', drawingEnd);
const pathEnd = engine.indexOf('\n  async function shiftDrawingAnchorsForSheetDeletion(', pathStart);
assert.ok(drawingStart >= 0 && drawingEnd > drawingStart, 'Função de deslocamento das âncoras não encontrada.');
assert.ok(pathStart >= 0 && pathEnd > pathStart, 'Função de resolução de caminhos do pacote não encontrada.');
const shiftDrawingRowForDeletion = new Function(
  engine.slice(drawingStart, drawingEnd) + '\nreturn shiftDrawingRowForDeletion;'
)();
const resolvePackagePath = new Function(
  engine.slice(pathStart, pathEnd) + '\nreturn resolvePackagePath;'
)();
assert.equal(shiftDrawingRowForDeletion(0, 17, 99), 0, 'Desenho do cabeçalho não pode deslocar.');
assert.equal(shiftDrawingRowForDeletion(15, 17, 99), 15, 'Desenho acima da pauta não pode deslocar.');
assert.equal(shiftDrawingRowForDeletion(20, 17, 99), 15, 'Âncora dentro das linhas removidas deve encostar na última linha anterior.');
assert.equal(shiftDrawingRowForDeletion(115, 17, 99), 16, 'Legenda do rodapé deve acompanhar a linha deslocada.');
assert.equal(shiftDrawingRowForDeletion(117, 17, 99), 18, 'Limite inferior da legenda deve acompanhar o rodapé.');
assert.equal(resolvePackagePath('xl/worksheets/sheet10.xml', '../drawings/drawing9.xml'),
  'xl/drawings/drawing9.xml', 'Caminho relativo do desenho não foi resolvido correctamente.');

const eja2Formula = 'DATE(E5,IFERROR(MATCH(D5,{"Janeiro";"Fevereiro";"Março";"Abril";"Maio";"Junho";"Julho";"Agosto";"Setembro";"Outubro";"Novembro";"Dezembro"},0),D5),C5)';
const eja1Formula = String(map.studentData.birthDateFormulaFallback || '')
  .replace(/\{row\}/g, '5');
assert.ok(eja1Formula, 'O mapa EJA1 deve definir uma fórmula alternativa.');
assert.equal(eja1Formula, eja2Formula,
  'A fórmula alternativa EJA1 deve ser idêntica à fórmula do modelo EJA2.');

console.log('PASS: sintaxe do motor e mapa EJA1.');
console.log('PASS: ' + cases.length + ' cenários de contracção de referências.');
console.log('PASS: 5 cenários de âncoras gráficas e caminho do desenho.');
console.log('PASS: fórmula de data EJA1 idêntica à fórmula original EJA2.');
