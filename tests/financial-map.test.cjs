'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const context = {
  window: { XLSX: { utils: { sheet_to_json: sheet => sheet.rows } } },
  document: { readyState: 'loading', addEventListener() {} },
  console,
  Date,
  Set,
  Map,
  String,
  Number,
  Array,
  Object,
  Promise,
  localStorage: { getItem() { return null; }, setItem() {} }
};
vm.runInNewContext(fs.readFileSync('js/financial-map.js', 'utf8'), context);
const api = context.window.SGEFinancialMap;

assert.equal(api.normalizeName('  Ána  Maria  de Carvalho '), 'ana maria de carvalho');
assert.equal(api.normalizeProcess('5.247/6'), '52476');
assert.equal(api.paidStatus('paga'), true);
assert.equal(api.paidStatus('Paga'), true);
assert.equal(api.paidStatus(''), false);
assert.equal(api.parseDate('12.11.2026'), '2026-11-12');
assert.equal(api.detectClassCode('7ª 2026-2027.xlsx'), '7');
assert.equal(api.detectClassCode('1º Ano EJA C.xlsx'), 'EJA1');

const workbook = {
  SheetNames: ['7ª Classe'],
  Sheets: {
    '7ª Classe': {
      rows: [
        ['Número', null, 'Nome', '1º Trimestre', null, '2º Trimestre', null, '3º Trimestre', null],
        ['Ord.', 'Matrícula', null, 'Situação', 'Data', 'Situação', 'Data', 'Situação', 'Data'],
        [1, '42', 'Adelina Cassinda Corrente Tchiteculo', 'Paga', '12.11.2026', null, null, null, null],
        [2, '95', 'Agostinho Fausto Segunda Palanga', null, null, null, null, null, null],
        [null, null, null, null, null, null, null, null, null],
        ['Número', null, 'Nome', '1º Trimestre', null, '2º Trimestre', null, '3º Trimestre', null],
        ['Ord.', 'Matrícula', null, 'Situação', 'Data', 'Situação', 'Data', 'Situação', 'Data'],
        [1, '99', 'Maria Nené Pinto', 'paga', '08.12.2026', null, null, null, null]
      ]
    }
  }
};
const rows = api.extractPaymentRows(workbook, 1);
assert.equal(rows.length, 3);
assert.equal(rows[0].name, 'Adelina Cassinda Corrente Tchiteculo');
assert.equal(rows[1].process, '95');
assert.equal(rows[2].name, 'Maria Nené Pinto');

const students = [
  { id: 'a', nome: 'Adelina Cassinda Corrente Tchiteculo', processo: '42' },
  { id: 'b', nome: 'Agostinho Fausto Segunda Palanga', processo: '95' }
];
assert.equal(api.matchStudent(rows[0], students).student.id, 'a');
assert.equal(api.matchStudent({ name: students[0].nome, process: '999' }, students).student, null);
assert.match(api.matchStudent({ name: students[0].nome, process: '999' }, students).reason, /diferente/);
console.log('Mapa Financeiro: testes de normalização, leitura de cabeçalhos em duas linhas e correspondência preparados.');
