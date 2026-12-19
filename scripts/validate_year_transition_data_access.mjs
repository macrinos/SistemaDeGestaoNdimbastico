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
assert.ok(source.includes('async function getAlunosAnoLectivo(ano)'));
assert.ok(source.includes('async function getNotasAnoLectivo(ano)'));
assert.ok(source.includes('window.getAlunosAnoLectivo = getAlunosAnoLectivo'));
assert.ok(source.includes('window.getNotasAnoLectivo = getNotasAnoLectivo'));


const elements = {
  'ayl-analysis-result': { innerHTML: '' },
  'ayl-analyze': { disabled: false, textContent: 'Analisar' }
};
const documentMock = {
  getElementById: id => elements[id] || null,
  addEventListener() {}
};
const lifecycleStudents = [
  { id: 's7', nome: 'Aluno A', processo: '1', classe: '7', turma: 'A' },
  { id: 's9', nome: 'Aluno B', processo: '2', classe: '9', turma: 'B' },
  { id: 's8', nome: 'Aluno C', processo: '3', classe: '8', turma: 'C' },
  { id: 's9r', nome: 'Aluno D', processo: '4', classe: '9', turma: 'D' },
  { id: 's-no', nome: 'Aluno E', processo: '5', classe: 'EJA1', turma: 'E' }
];
const lifecycleNotes = lifecycleStudents.slice(0, 4).map(student => ({
  id: student.id, alunoId: student.id, disciplina: 'Matemática',
  mt1: 12, mt2: 13, mt3: 14, mac1: null, mac2: null, mac3: null, ne: 12, rec: null
}));
const lifecycleWindow = {
  currentUser: { role: 'admin' },
  S: { ano: '2026/2027' },
  __SGE_OFFLINE_MODE: false,
  _SB: { _client: { from() { return {}; }, async rpc() { return { data: [], error: null }; } } },
  getAlunosAnoLectivo: async () => lifecycleStudents,
  getNotasAnoLectivo: async () => lifecycleNotes,
  _sgeExigirDecisoesConselhoActualizadas: async () => {},
  _buildNotasMap: () => new Map(),
  discs: () => ['Matemática'],
  getN_map: (_map, id) => lifecycleNotes.find(note => note.id === id) || {},
  calcMFD: (a, b, c) => (a + b + c) / 3,
  calcSit: student => student.id === 's7' ? 'Transita'
    : student.id === 's9' ? 'Apto/a'
    : student.id === 's8' ? 'Não Transita' : 'Não Apto/a',
  addEventListener() {}
};
new Function('window', 'document', 'setTimeout', lifecycleSource)(
  lifecycleWindow, documentMock, () => {}
);
const analysis = await lifecycleWindow.AcademicYearLifecycle.analyze();
assert.equal(analysis.counts.approved, 1, 'Aprovado não finalista fica proposto para transição');
assert.equal(analysis.counts.finalist, 1, 'Aprovado na 9.ª fica finalista');
assert.equal(analysis.counts.review, 2, 'Reprovados ficam para revisão administrativa');
assert.equal(analysis.counts.pending, 1, 'Aluno sem notas fica pendente, não desistente');
assert.ok(elements['ayl-analysis-result'].innerHTML.includes('Encerramento bloqueado'),
  'Pendências impedem a conclusão');

console.log('PASS — acesso separado e paginado aos dados de cada ano lectivo.');
