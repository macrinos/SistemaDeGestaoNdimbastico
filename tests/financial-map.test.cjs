'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const elements = {
  'mf-cls': { value: '7' },
  'mf-trm': { value: '' },
  'mf-tri': { value: '1' },
  'mf-import': { disabled: false, textContent: 'Importar' },
  'mf-summary': { textContent: '' },
  'mf-table': { innerHTML: '' },
  'mf-import-report': { innerHTML: '' },
  'tab-mapafinanceiro': { classList: { contains: () => true } }
};
const persisted = {};
let activeWorkbook = null;
const localValues = new Map([
  ['sge_adm_pautas_normais', 'false'],
  ['sge_adm_pautas_vetadas', 'true']
]);
const context = {
  window: {
    S: { ano: '2026/2027' },
    currentUser: { id: 'vip', role: 'admin', isVip: true },
    _sgeProjectStorageKey: key => key,
    XLSX: {
      read: () => activeWorkbook,
      utils: { sheet_to_json: sheet => sheet.rows }
    },
    dbGet: async (store, id) => persisted[id] || null,
    dbPut: async (store, record) => { persisted[record.id] = record; return record; },
    getAllAlunosAno: async () => [
      { id: 'a', classe: '7', turma: 'A', nome: 'Adelina Cassinda Corrente Tchiteculo', processo: '42' },
      { id: 'b', classe: '7', turma: 'A', nome: 'Agostinho Fausto Segunda Palanga', processo: '95' }
    ],
    sgeOrdenarAlunosPorLista: students => students,
    toast() {},
    logAction() {}
  },
  document: {
    readyState: 'loading',
    addEventListener() {},
    getElementById: id => elements[id] || null
  },
  console,
  Date,
  Set,
  Map,
  String,
  Number,
  Array,
  Object,
  Promise,
  localStorage: {
    getItem(key) { return localValues.has(key) ? localValues.get(key) : null; },
    setItem(key, value) { localValues.set(key, String(value)); }
  }
};
vm.runInNewContext(fs.readFileSync('js/financial-map.js', 'utf8'), context);
const api = context.window.SGEFinancialMap;

assert.equal(api.normalizeName('  Ána  Maria  de Carvalho '), 'ana maria de carvalho');
assert.equal(api.normalizeProcess('5.247/6'), '52476');
assert.equal(api.paidStatus('paga'), true);
assert.equal(api.paidStatus('Paga'), true);
assert.equal(api.paidStatus('✓'), true);
assert.equal(api.paidStatus('✔'), true);
assert.equal(api.paidStatus(''), false);
assert.equal(api.parseDate('12.11.2026'), '2026-11-12');
assert.equal(api.parseDate('12/11/2026'), '2026-11-12');
assert.equal(api.parseDate('12-11-2026'), '2026-11-12');
assert.equal(api.parseDate('31.02.2026'), null);
assert.equal(api.parseDate('2026-13-01'), null);
assert.equal(api.detectClassCode('7ª 2026-2027.xlsx'), '7');
assert.equal(api.detectClassCode('1º Ano EJA C.xlsx'), 'EJA1');
assert.equal(api.detectClassCode('1º EJA A.xlsx'), 'EJA1');
assert.equal(api.detectClassCode('2º EJA B.xlsx'), 'EJA2');
assert.equal(api.detectClassCode('Mapa de Pagamentos 1º Trimestre - 7ª Classe.xlsx'), '7');
assert.equal(api.detectClassCode('Mapa 1º Trimestre.xlsx'), null);
assert.equal(api.detectClassCode('Mapa 2º Tri - 8ª.xlsx'), '8');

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

(async function runImportAndPermissionTests() {
assert.equal((await api.filterPaidStudents([
  { id: 'a', nome: 'Adelina Cassinda Corrente Tchiteculo', processo: '42' }
], 1)).length, 0, 'Sem mapa financeiro, a exportação vetada deve continuar e ocultar as classificações de todos os alunos.');
const originalDbGet = context.window.dbGet;
context.window.dbGet = async () => { throw new Error('IndexedDB indisponível'); };
assert.equal((await api.filterPaidStudents([
  { id: 'a', nome: 'Adelina Cassinda Corrente Tchiteculo', processo: '42' }
], 1)).length, 0, 'Uma falha de leitura financeira não deve cancelar a exportação.');
context.window.dbGet = originalDbGet;

const workbookRows = [
  ['Número', null, 'Nome', '1º Trimestre', null, '2º Trimestre', null, '3º Trimestre', null],
  ['Ord.', 'Matrícula', null, 'Situação', 'Data', 'Situação', 'Data', 'Situação', 'Data'],
  [1, '42', 'Adelina Cassinda Corrente Tchiteculo', 'Paga', '12.11.2026', null, null, null, null],
  [2, '95', 'Agostinho Fausto Segunda Palanga', null, null, null, null, null, null]
];
activeWorkbook = {
  SheetNames: ['7ª 2026-27'],
  Sheets: { '7ª 2026-27': { rows: workbookRows } }
};
const importResult = await api.importFile({
  name: '7ª 2026-2027.xlsx',
  arrayBuffer: async () => new ArrayBuffer(1)
});
assert.equal(importResult.updated, 2);
assert.equal(importResult.paid, 1);
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.a['1'].data, '2026-11-12');
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.b['1'].pago, false);

workbookRows[2][3] = null;
workbookRows[2][4] = null;
activeWorkbook = {
  SheetNames: ['7ª 2026-27'],
  Sheets: { '7ª 2026-27': { rows: workbookRows } }
};
await api.importFile({ name: '7ª 2026-2027.xlsx', arrayBuffer: async () => new ArrayBuffer(1) });
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.a['1'].pago, false);

// A importação do T2 não pode apagar o estado já guardado no T1.
elements['mf-tri'].value = '2';
workbookRows[2][5] = 'Paga';
workbookRows[2][6] = '15.12.2026';
activeWorkbook = {
  SheetNames: ['7ª 2026-27'],
  Sheets: { '7ª 2026-27': { rows: workbookRows } }
};
await api.importFile({ name: 'Mapa 2º Trimestre - 7ª Classe.xlsx', arrayBuffer: async () => new ArrayBuffer(1) });
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.a['1'].pago, false);
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.a['2'].pago, true);
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.a['2'].data, '2026-12-15');

// Uma matrícula divergente impede a actualização desse aluno.
workbookRows[2][1] = '999';
activeWorkbook = {
  SheetNames: ['7ª 2026-27'],
  Sheets: { '7ª 2026-27': { rows: workbookRows } }
};
const mismatchResult = await api.importFile({ name: '7ª 2026-2027.xlsx', arrayBuffer: async () => new ArrayBuffer(1) });
assert.equal(mismatchResult.updated, 1);
assert.equal(mismatchResult.unmatched.length, 1);
assert.equal(persisted.mapa_financeiro_2026_2027.pagamentos.a['2'].pago, true);

// Um ficheiro identificado como outra classe é rejeitado antes de gravar.
elements['mf-tri'].value = '1';
await assert.rejects(
  api.importFile({ name: '8ª Classe.xlsx', arrayBuffer: async () => new ArrayBuffer(1) }),
  /pertencer à classe 8/
);

context.window.currentUser = { role: 'teacher' };
assert.equal(api.canExport('normal'), false);
assert.equal(api.canExport('vetada'), true);
console.log('Mapa Financeiro: testes de leitura, correspondência, reimportação e permissões concluídos.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
