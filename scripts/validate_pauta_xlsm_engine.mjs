import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const specs = [
  ['eja2-exame.json', '2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm', true],
  ['9a-exame.json', '9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm', true],
  ['eja1-transicao.json', 'Pauta_do_1º_Ano_-_EJA (4).xlsm', false],
  ['7a-transicao.json', 'Pautas_da_7ª Classe - A.xlsm', false],
  ['8a-transicao.json', 'Pautas_da_8ª Classe - A - Cópia.xlsm', false]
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
assert.match(engine, /starts\[d\] \+ d \* extraPerBlock/);
const expandBlock = engine.slice(engine.indexOf('function expandForRoster'), engine.indexOf('async function verifyAndGenerate'));
assert.ok(expandBlock.indexOf('map.quarterSummarySheets') < expandBlock.indexOf('const finalCap'), 'As folhas trimestrais devem expandir antes da Pauta Final.');
assert.match(engine, /if \(raw\.formula\)/);
assert.match(engine, /btn-gerar-pauta-xlsm/);\nassert.match(engine, /window\\.dbAll\\('users'\\)/);\nassert.match(engine, /configuredTeacherFor/);\nassert.match(engine, /groups\\.some\\(value => groupMatches/);\nassert.doesNotMatch(engine, /window\\.prompt\\(/);\nassert.doesNotMatch(engine, /Confirme a associação dos professores/);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(html, /id="btn-gerar-pauta-xlsm"/);
assert.match(html, /js\/pauta-xlsm-engine\.js/);
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
assert.match(app, /btn-gerar-pauta-xlsm/);
console.log('OK motor, botão, permissões e validação de VBA');
