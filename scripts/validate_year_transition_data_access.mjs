import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const lifecycleSource = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
new Function(source); // valida sintaxe sem executar a aplicação/browser
new Function(lifecycleSource);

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

const offlineApi = new Function(
  'window', 'dbByIdx', 'dbAll', '_sgeCarregarDecisoesConselho',
  helper + '; return { getAlunosAnoLectivo };'
)(
  { __SGE_OFFLINE_MODE: true },
  async () => { throw new Error('índice indisponível'); },
  async () => [
    { id: 'offline', anoLectivo: '2025/2026' },
    { id: 'outro-ano', anoLectivo: '2024/2025' }
  ],
  async () => {}
);
const offlineRows = await offlineApi.getAlunosAnoLectivo('2025/2026');
assert.deepEqual(offlineRows.map(row => row.id), ['offline'], 'Fallback offline filtra pelo ano exacto');

const failingClient = {
  from() {
    const query = {
      select() { return query; },
      filter() { return query; },
      order() { return query; },
      range() { return Promise.resolve({ data: null, error: { message: 'RLS/network failure' } }); }
    };
    return query;
  }
};
const failingApi = new Function(
  'window', 'dbByIdx', 'dbAll', '_sgeCarregarDecisoesConselho',
  helper + '; return { getAlunosAnoLectivo };'
)(
  { _SB: { _client: failingClient }, __SGE_OFFLINE_MODE: false },
  async () => [{ id: 'stale', anoLectivo: '2025/2026' }],
  async () => [{ id: 'stale', anoLectivo: '2025/2026' }],
  async () => {}
);
await assert.rejects(() => failingApi.getAlunosAnoLectivo('2025/2026'), /RLS\/network failure/,
  'Falha remota online não pode ser disfarçada com cache local');
assert.match(source, /async function getAlunosAnoLectivo\\(ano\\)/);
assert.match(source, /async function getNotasAnoLectivo\\(ano\\)/);
assert.match(source, /window\\.getAlunosAnoLectivo = getAlunosAnoLectivo/);
assert.match(source, /window\\.getNotasAnoLectivo = getNotasAnoLectivo/);

console.log('PASS — acesso separado e paginado aos dados de cada ano lectivo.');
