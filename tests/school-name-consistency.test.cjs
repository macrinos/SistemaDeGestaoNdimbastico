'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const pauta = read('js/pauta-trimestral-template-print.js');
const app = read('js/app.js');
const documents = read('js/documents-models.js');
const terms78 = read('js/print-templates-78.js');
const pautaXlsm = read('js/pauta-xlsm-engine.js');
const termsXlsm = read('js/termos-xlsm-engine.js');
const certificates = read('js/certificados.js');
const statistics = read('js/statistics-model-78.js');

test('Pauta Trimestral separa Administração e Direcção Municipal em linhas distintas', () => {
  assert.match(pauta, /A6:school\.administration/);
  assert.match(pauta, /A7:school\.education/);
  const schoolInfo = pauta.slice(pauta.indexOf('function schoolInfo'), pauta.indexOf('function css'));
  assert.equal((schoolInfo.match(/^\s+education:/gm) || []).length, 1);
  assert.match(schoolInfo, /administration:s\.cab3/);
  assert.match(schoolInfo, /education:s\.cab4/);
});

test('A Direcção Municipal fica mesclada e centrada em A7:O7', () => {
  assert.match(pauta, /normalizedMerges\.push\('A7:O7'\)/);
  assert.match(pauta, /startRow <= 7 && endRow >= 7 && startCol <= 15 && endCol >= 1/);
  assert.match(pauta, /buildRows\(template,1,17,overrides,\['A7'\]\)/);
});

test('O Excel exportado grava A7:O7 mesclada e centrada em cada pauta', () => {
  assert.match(pauta, /function applyWorksheetMerges\(sheetDoc, merges\)/);
  assert.match(pauta, /followingElements=new Set\(\[/);
  assert.match(pauta, /sheetRoot\.insertBefore\(mergeCells,nextElement\|\|null\)/);
  assert.match(pauta, /merges\.filter\(ref=>ref==='A7:O7'\)\.length!==1/);
  assert.match(pauta, /savedMerges\.filter\(ref=>ref==='A7:O7'\)\.length!==1/);
  assert.match(pauta, /mergeCells\.setAttribute\('count',String\(mergeCells\.children\.length\)\)/);
  assert.equal((pauta.match(/applyWorksheetMerges\((?:template\.sheetDoc|sheetDoc),template\.merges\)/g) || []).length, 2);
  assert.equal((pauta.match(/applyCellHorizontalAlignment\((?:template\.sheetDoc|sheetDoc),template\.stylesDoc,\['A7'\]/g) || []).length, 2);
  assert.match(pauta, /normalizedMerges\.push\('A7:O7'\)/);
});

test('O nome da escola vem exclusivamente de Definições → Nome da Escola', () => {
  assert.match(pauta, /name:s\.escola\s*\|\|\s*''/);
  assert.match(documents, /Sv\.escola/);
  assert.doesNotMatch(documents, /Sv\.cab5/);
  assert.match(terms78, /st\.escola\|\|''/);
  assert.doesNotMatch(terms78, /st\.cab5/);
  assert.match(pautaXlsm, /window\.S && window\.S\.escola/);
  assert.match(termsXlsm, /\[S\.cab1,S\.cab2,S\.cab3,S\.cab4,S\.escola\]/);
  assert.match(certificates, /const colegio\s*=\s*Sv\.escola/);
  assert.doesNotMatch(certificates, /Sv\.certColegio\s*\|\|\s*Sv\.cab5/);
  assert.match(statistics, /st\.escola/);
  assert.doesNotMatch(statistics, /st\.cab5/);
  assert.match(app, /aoa\.push\(\[S\.escola\|\|''\]\)/);
});

test('A Pauta Geral XLSM escreve em Início!C4 o nome exacto definido no SGE', () => {
  assert.match(pautaXlsm, /const schoolCell = addr\(meta\.school\);/);
  assert.match(pautaXlsm, /if \(cellFormula\(getCell\(doc, schoolCell\)\)\) clearCellInput\(doc, schoolCell\);/);
  assert.match(pautaXlsm, /setCellValue\(doc, schoolCell, window\.S && window\.S\.escola != null \? String\(window\.S\.escola\) : '', 'text'\);/);
});

test('O nome da escola mantém a capitalização definida nas configurações', () => {
  assert.doesNotMatch(app, /\.escola[^;\n]*toUpperCase\(\)|toUpperCase\(\)[^;\n]*\.escola/);
  assert.doesNotMatch(documents, /\.escola[^;\n]*toUpperCase\(\)|toUpperCase\(\)[^;\n]*\.escola/);
  assert.doesNotMatch(terms78, /\.s4\{[^}]*text-transform:uppercase/);
});

test('A assinatura do Director de Turma fica centrada na impressão e no Excel oficial', () => {
  assert.match(pauta, /centerCells\.includes\(ref\)/);
  assert.match(pauta, /buildRows\(template,78,80,overrides,\['B80'\]\)/);
  assert.match(pauta, /applyCellHorizontalAlignment\(template\.sheetDoc,template\.stylesDoc,\['B'\+\(80\+extraRows\)\]/);
  assert.match(pauta, /alignment\.setAttribute\('horizontal','center'\)/);
  assert.match(pauta, /node\.localName==='protection'\|\|node\.localName==='extLst'/);
});

test('O Excel simples da Pauta Trimestral mescla todas as linhas novas do cabeçalho', () => {
  const start = app.indexOf('async function exportarExcelPT');
  const end = app.indexOf('// ========== EXPORTAR EXCEL — PAUTA GERAL ==========', start);
  const exportSource = app.slice(start, end);
  for (const row of [0, 1, 2, 3, 4, 6, 7]) {
    assert.match(exportSource, new RegExp('\\{s:\\{r:' + row + ',c:0\\},e:\\{r:' + row + ',c:dd\\.length\\+2\\}\\}'));
  }
  assert.doesNotMatch(exportSource, /\{s:\{r:5,c:0\},e:\{r:5,c:dd\.length\+2\}\}/);
});
