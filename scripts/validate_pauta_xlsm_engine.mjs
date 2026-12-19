import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const specs = [
  ['eja2-exame.json', 'modelos/pauta-eja2.xlsm', true],
  ['9a-exame.json', 'modelos/pauta-9.xlsm', true],
  ['eja1-transicao.json', 'modelos/pauta-eja1.xlsm', false],
  ['7a-transicao.json', 'modelos/pauta-7.xlsm', false],
  ['8a-transicao.json', 'modelos/pauta-8.xlsm', false]
];

for (const [mapFile, template, exam] of specs) {
  const map = JSON.parse(fs.readFileSync(path.join(root, 'docs/pauta-geral/maps', mapFile), 'utf8'));
  assert.ok(fs.existsSync(path.join(root, template)), `Modelo em falta: ${template}`);
  assert.equal(map.subjectSlots.length, 12, `${mapFile}: slots de disciplina`);
  assert.equal(map.miniGrades.subjectBlockRows.length, 12, `${mapFile}: blocos Mini-Pautas`);
  assert.equal(map.finalGrade.subjectStartColumns.length, 12, `${mapFile}: blocos Pauta Final`);
  assert.equal(map.quarterSummarySheets.names.length, 3, `${mapFile}: folhas trimestrais`);
  assert.equal(map.students.firstRow, 16);
  assert.equal(map.students.lastPreparedRow, 115);
  for (const col of map.miniGrades.writeOnlyInputColumns) {
    assert.ok(!map.miniGrades.preserveFormulaColumns.includes(col), `${mapFile}: coluna de entrada sobrepõe fórmula ${col}`);
  }
  if (exam) {
    assert.equal(map.miniGrades.quarter3.npt, null);
    assert.equal(map.miniGrades.quarter3.mt, 'J');
    assert.equal(map.miniGrades.applicationToTemplate.ne, 'L');
    assert.equal(map.miniGrades.applicationToTemplate.rec, 'N');
  } else {
    assert.equal(map.miniGrades.quarter3.npt, 'J');
    assert.equal(map.miniGrades.quarter3.mt, 'K');
  }
  console.log(`OK ${map.id}: ${template}`);
}

const engine = fs.readFileSync(path.join(root, 'js/pauta-xlsm-engine.js'), 'utf8');
assert.match(engine, /JSZip\.loadAsync/);
assert.match(engine, /xl\/vbaProject\.bin/);
assert.match(engine, /vbaAfter\[i\] !== pkg\.vbaBefore\[i\]/);
assert.match(engine, /insertRowsInSheet/);
assert.match(engine, /writeMiniGrades/);
assert.match(engine, /function writeTermStudentIdentity\(pkg, map, students, disciplines\)/);
assert.match(engine, /student\.processo/);
assert.match(engine, /Encarregado de educação/);
assert.match(engine, /Local de trabalho/);
assert.match(engine, /Contactos/);
assert.match(engine, /function setRichText\(ref, runs, replaceFormula = false\)/);
assert.match(engine, /const underlineField = \(value, width\) =>/);
assert.match(engine, /bold\.setAttribute\('val', '0'\)/);
assert.match(engine, /text: '_'.repeat\(Math.max\(0, width - text.length\)\)/);
assert.match(engine, /function repairBrokenTermReferences\(pkg\)/);
assert.match(engine, /referências inválidas dos Termos reparadas/);
assert.doesNotMatch(engine, /function splitMerge\(ref, ranges\)/);
assert.doesNotMatch(engine, /writer\.splitMerge/);
assert.match(engine, /Não criar nem alterar mesclagens/);
assert.match(engine, /return \{ clear, set, setRichText \}/);
assert.doesNotMatch(engine, /writer\.addMerge/);
assert.match(engine, /writeTermStudentIdentity\(pkg, map, students, disciplines\)/);
assert.match(engine, /starts\[d\] \+ d \* extraPerBlock/);
const expandBlock = engine.slice(engine.indexOf('function expandForRoster'), engine.indexOf('async function verifyAndGenerate'));
assert.ok(expandBlock.indexOf('map.quarterSummarySheets') < expandBlock.indexOf('const finalCap'), 'As folhas trimestrais devem expandir antes da Pauta Final.');
assert.match(engine, /if \(raw\.formula\)/);
assert.match(engine, /btn-gerar-pauta-xlsm/);
assert.match(engine, /window\.dbAll\('users'\)/);
assert.match(engine, /configuredTeacherFor/);
assert.match(engine, /groups\.some\(value => groupMatches/);
assert.doesNotMatch(engine, /window\.prompt\(/);
assert.doesNotMatch(engine, /Confirme a associação dos professores/);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(html, /id="btn-gerar-pauta-xlsm"/);
assert.match(html, /js\/pauta-xlsm-engine\.js/);
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
assert.match(app, /btn-gerar-pauta-xlsm/);
console.log('OK motor, botão, permissões e validação de VBA');
