import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
new Function(source); // valida sintaxe sem executar a aplicação/browser

const start = source.indexOf('const _sgeAnoLectivoCache = new Map();');
const end = source.indexOf('// OPT-1+2: carregar alunos do ano activo', start);
assert.ok(start >= 0 && end > start, 'Carregadores por ano lectivo encontrados');
const helper = source.slice(start, end);

const records = {
  alunos: Array.from({ length: 1001 }, (_, i) => ({
    id: 'a' + i, data: { anoLectivo: '2025/2026', processo: String(i) }
  })).concat([{ id: 'novo', data: { anoLectivo: '2026/2027', processo: 'N' } }]),
  notas: [
    { id: 'n-ant', data: { anoLectivo: '2025/2026', valor: 10 } },
    { id: 'n-actual', data: { anoLectivo: '2026/2027', valor: 15 } }
  ]
};
const pages = [];
const client = {
  from(table) {
    let year = '', from = 0, to = 999;
    const query = {
      select() { return query; },
      filter(_column, _operator, value) { year = value; return query; },
      order() { return query; },
      range(a, b) {
        from = a; to = b;
        pages.push({ table, year, from, to });
        return Promise.resolve({
          data: records[table].filter(row => row.data.anoLectivo === year).slice(from, to + 1),
          error: null
        });
      }
    };
    return query;
  }
};
const loadedDecisionYears = [];
const windowMock = { _SB: { _client: client }, __SGE_OFFLINE_MODE: false };
const api = new Function(
  'window', 'dbByIdx', 'dbAll', '_sgeCarregarDecisoesConselho',
  helper + '; return { getAlunosAnoLectivo, getNotasAnoLectivo };'
)(
  windowMock,
  async () => [],
  async () => [],
  async year => loadedDecisionYears.push(year)
);

const previousStudents = await api.getAlunosAnoLectivo('2025/2026');
const currentStudents = await api.getAlunosAnoLectivo('2026/2027');
const previousGrades = await api.getNotasAnoLectivo('2025/2026');

assert.equal(previousStudents.length, 1001, 'Paginação deve recuperar mais de 1000 alunos');
assert.equal(currentStudents.length, 1, 'Consulta do ano actual não mistura anos');
assert.equal(previousGrades.length, 1, 'Notas do ano anterior são consultadas separadamente');
assert.deepEqual(loadedDecisionYears, ['2025/2026'], 'Decisões do Conselho são carregadas para o ano consultado');
assert.equal(pages.filter(p => p.table === 'alunos' && p.year === '2025/2026').length, 2, 'Consulta paginada deve pedir a segunda página');
assert.match(source.slice(source.indexOf('async function loadConf(){'), source.indexOf('async function execConf(){')), /getAlunosAnoLectivo\(ant\)/);
assert.match(source.slice(source.indexOf('async function verificarRepetente('), source.indexOf('\n}', source.indexOf('async function verificarRepetente('))), /getAlunosAnoLectivo\(anoAnterior\)/);

console.log('PASS — acesso separado e paginado aos dados de cada ano lectivo.');
