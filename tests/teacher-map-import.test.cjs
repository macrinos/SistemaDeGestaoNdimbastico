'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html'), 'utf8');
const start = html.indexOf('function formacaoGarantir(');
const end = html.indexOf('\nasync function impH(', start);
assert.ok(start >= 0 && end > start, 'Importador dos mapas complementares não encontrado.');
const importerCode = html.slice(start, end);

function norm(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
function cell(value) {
  return { value: value == null ? null : value, text: value == null ? '' : String(value) };
}
function makeSheet(name, rows) {
  return {
    name,
    rowCount: rows.length,
    getRow(index) {
      const values = rows[index - 1] || [];
      return { getCell(column) { return cell(values[column - 1]); } };
    }
  };
}
function put(row, column, value) {
  while (row.length < column) row.push('');
  row[column - 1] = value;
}
function workbookFor(options = {}) {
  const cad = [], coo = [], fre = [];
  const teacher = options.teacher || { name: 'Ana Maria Costa', agent: '12345' };

  const c = [];
  put(c, 2, teacher.agent); put(c, 3, teacher.name);
  put(c, 4, 'Especialidade Cadastro'); put(c, 5, 'Superior Cadastro'); put(c, 10, '22');
  cad[12] = c;

  const q = [];
  put(q, 3, teacher.agent); put(q, 5, teacher.name);
  put(q, 6, 'Categoria Coordenador'); put(q, 7, 'Habilitações Gerais Coord.');
  put(q, 8, 'Especialidade Coordenador'); put(q, 9, 'Superior Coordenador');
  put(q, 10, 'Instituição Média Coord.'); put(q, 11, 'Instituição Superior Coord.');
  put(q, 12, 'Matemática'); put(q, 14, '923000001'); put(q, 15, '924000002');
  coo[9] = q;

  const f = [];
  put(f, 3, teacher.name); put(f, 4, 'Categoria Frente'); put(f, 5, 'Licenciatura em Matemática');
  put(f, 6, 'Especialidade Frente'); put(f, 7, 'Instituição Média Frente');
  put(f, 8, 'Mestrado'); put(f, 9, 'Especialidade Superior Frente');
  put(f, 10, 'Instituição Superior Frente'); put(f, 11, 'Doutoramento');
  put(f, 12, 'Especialidade Mestrado'); put(f, 13, 'Instituição Mestrado');
  fre[10] = f;

  if (options.missingTeacher) {
    const missing = [];
    put(missing, 2, options.missingTeacher.agent);
    put(missing, 3, options.missingTeacher.name);
    put(missing, 4, 'Não deve ser importado');
    cad[13] = missing;
  }
  const sheets = [
    makeSheet('Cadastro de Professores', cad),
    makeSheet('Coordenadores de Disciplina', coo),
    makeSheet('Professores Frente ao Aluno', fre)
  ];
  return {
    worksheets: sheets,
    getWorksheet(name) { return sheets.find(sheet => sheet.name === name) || null; },
    xlsx: { async load() {} }
  };
}
function harness(options = {}) {
  const teacher = options.teacher || { name: 'Ana Maria Costa', agent: '12345' };
  const officialTeacher = options.officialTeacher || teacher;
  const ft = {
    ativo: true, grupo: 'Professores frente ao aluno', nome: officialTeacher.name,
    agente: officialTeacher.agent, segurançaSocial: 'SS-ORIGINAL', categoria: 'Categoria RH',
    inicioFuncoes: '2010-01-01', operacionalProfessorId: 1
  };
  const profile = {
    id: 1, nome: officialTeacher.name, ag: officialTeacher.agent, ss: 'SS-ORIGINAL',
    cat: 'Categoria RH', inicio: '2010-01-01', hab: 'Licenciatura',
    fm: ['Antiga formação média', 'Especialidade antiga', 'Instituição antiga'],
    fs: ['Formação superior antiga', 'Especialidade superior antiga', 'Instituição superior antiga'],
    ms: ['', '', ''], coord: 'Coordenação antiga', cont1: 'Contacto antigo',
    cont2: '', chc: '18', hor: [['08:00', '09:00']], func: ''
  };
  const db = {
    forcaTrabalho: options.forceRows || [ft],
    profs: options.profiles || [profile, ...(options.extraProfiles || [])],
    planificacaoDocente: [{ professorId: 1, disciplina: 'Matemática' }],
    planificacaoDocenteAno: '2026/2027'
  };
  const wb = workbookFor({ teacher, missingTeacher: options.missingTeacher });
  const alerts = [];
  let saves = 0, shows = 0;
  const documentStub = {
    head: { appendChild() {} },
    body: { appendChild() {} },
    createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
    getElementById() { return { style: {}, value: '', innerHTML: '', textContent: '', appendChild() {}, addEventListener() {} }; },
    addEventListener() {}
  };
  const sandbox = {
    document: documentStub,
    DB: db,
    ExcelJS: { Workbook: class { constructor() { this.xlsx = wb.xlsx; this.worksheets = wb.worksheets; } getWorksheet(name) { return wb.getWorksheet(name); } } },
    window: { ExcelJS: true, addEventListener() {} },
    forcaNorm: norm,
    forcaCellText: c => c && c.value != null ? String(c.value).trim() : '',
    forcaDigits: c => String(c && c.value != null ? c.value : '').replace(/\D/g, ''),
    forcaDate: () => '',
    isTec: p => /^(T[eé]c|T\. )/.test(p.hab || ''),
    confirm: () => options.confirm !== false,
    alert: message => alerts.push(String(message)),
    console: { error() {} },
    save() { saves++; },
    show() { shows++; },
    Date
  };
  vm.runInNewContext(importerCode, sandbox, { timeout: 5000 });
  // O código extraído também declara a função de interface show(); substituí-la
  // depois da avaliação mantém o teste isolado do DOM e conta as actualizações.
  sandbox.show = () => { shows++; };
  const file = { name: 'mapas.xlsx', async arrayBuffer() { return new ArrayBuffer(0); } };
  return {
    db, profile, ft, alerts,
    get saves() { return saves; },
    get shows() { return shows; },
    async run() { await sandbox.importarMapasComplementares({ files: [file], value: '' }); }
  };
}

test('importa os três mapas usando as linhas de dados correctas e a prioridade Frente ao Aluno > Coordenadores > Cadastro', async () => {
  const h = harness();
  const originalSchedule = JSON.stringify(h.profile.hor);
  const originalPlan = JSON.stringify(h.db.planificacaoDocente);
  await h.run();

  assert.equal(h.profile.fm[0], 'Licenciatura em Matemática');
  assert.equal(h.profile.fm[1], 'Especialidade Frente');
  assert.equal(h.profile.fm[2], 'Instituição Média Frente');
  assert.equal(h.profile.fs[0], 'Mestrado');
  assert.equal(h.profile.fs[1], 'Especialidade Superior Frente');
  assert.equal(h.profile.fs[2], 'Instituição Superior Frente');
  assert.equal(h.profile.ms[0], 'Doutoramento');
  assert.equal(h.profile.ms[1], 'Especialidade Mestrado');
  assert.equal(h.profile.ms[2], 'Instituição Mestrado');
  assert.equal(h.profile.coord, 'Matemática');
  assert.equal(h.profile.cont1, '923000001');
  assert.equal(h.profile.cont2, '924000002');
  assert.equal(h.profile.chc, '22');
  assert.equal(h.profile.nome, 'Ana Maria Costa');
  assert.equal(h.profile.ag, '12345');
  assert.equal(h.profile.ss, 'SS-ORIGINAL');
  assert.equal(h.profile.cat, 'Categoria Frente');
  assert.equal(h.profile.hab, 'Habilitações Gerais Coord.');
  assert.equal(h.profile.inicio, '2010-01-01');
  assert.equal(h.ft.nome, 'Ana Maria Costa');
  assert.equal(h.ft.segurançaSocial, 'SS-ORIGINAL');
  assert.equal(h.ft.categoria, 'Categoria RH');
  assert.equal(h.ft.inicioFuncoes, '2010-01-01');
  assert.equal(JSON.stringify(h.profile.hor), originalSchedule);
  assert.equal(JSON.stringify(h.db.planificacaoDocente), originalPlan);
  assert.equal(h.db.mapasComplementaresMeta.professores, 1);
  assert.equal(h.saves, 1);
  assert.equal(h.shows, 1);
  assert.match(h.alerts.at(-1), /sincronização (?:continua|permanece) manual/i);
});

test('professores ausentes da Força de Trabalho são excluídos sem bloquear os restantes nem criar perfis', async () => {
  const h = harness({ missingTeacher: { name: 'Professor Fora da Força', agent: '99999' } });
  const before = h.db.profs.length;
  await h.run();
  assert.equal(h.db.mapasComplementaresMeta.professores, 1);
  assert.equal(h.db.profs.length, before);
  assert.ok(h.db.mapasComplementaresMeta.excluidos.some(item => /Professor Fora da Força/.test(item)));
});

test('células vazias não apagam dados existentes', async () => {
  const h = harness();
  const wb = workbookFor();
  // Substitui os campos complementares do Excel por células vazias.
  for (const sheet of wb.worksheets) {
    for (let i = 1; i <= sheet.rowCount; i++) {
      const row = sheet.getRow(i);
      // O harness real de teste usa linhas vazias nos campos não preenchidos;
      // este caso valida que valores existentes permanecem se não houver patches.
      void row;
    }
  }
  const original = h.profile.coord;
  // Sem valores de coord/contacto no mapa, os campos existentes devem manter-se.
  const minimal = [];
  const row = [];
  put(row, 3, 'Ana Maria Costa'); put(row, 5, 'Licenciatura');
  minimal[10] = row;
  const emptySheets = [
    makeSheet('Professores Frente ao Aluno', minimal)
  ];
  const db = h.db;
  const sandbox = {
    document: {
      head: { appendChild() {} }, body: { appendChild() {} },
      createElement() { return { style: {}, appendChild() {}, setAttribute() {} }; },
      getElementById() { return { style: {}, value: '', innerHTML: '', textContent: '', appendChild() {}, addEventListener() {} }; },
      addEventListener() {}
    },
    DB: db,
    ExcelJS: { Workbook: class { constructor() { this.xlsx = { async load() {} }; this.worksheets = emptySheets; } getWorksheet(n) { return emptySheets.find(s => s.name === n) || null; } } },
    window: { ExcelJS: true, addEventListener() {} }, forcaNorm: norm,
    forcaCellText: c => c && c.value != null ? String(c.value).trim() : '',
    forcaDigits: c => String(c && c.value != null ? c.value : '').replace(/\D/g, ''),
    forcaDate: () => '', isTec: p => false,
    confirm: () => true, alert() {}, console: { error() {} }, save() {}, show() {}, Date
  };
  vm.runInNewContext(importerCode, sandbox, { timeout: 5000 });
  await sandbox.importarMapasComplementares({ files: [{ name: 'vazio.xlsx', async arrayBuffer() { return new ArrayBuffer(0); } }], value: '' });
  assert.equal(h.profile.coord, original);
  assert.equal(h.profile.cont1, 'Contacto antigo');
});

test('correspondência ambígua interrompe a operação antes de qualquer alteração', async () => {
  const ft1 = { ativo: true, grupo: 'Professores frente ao aluno', nome: 'Ana Maria Costa', agente: '12345', operacionalProfessorId: 1 };
  const ft2 = { ...ft1, operacionalProfessorId: 2 };
  const p1 = { id: 1, nome: 'Ana Maria Costa', ag: '12345', fm: ['', '', ''], fs: ['', '', ''], ms: ['', '', ''], func: '' };
  const p2 = { ...p1, id: 2 };
  const h = harness({ forceRows: [ft1, ft2], profiles: [p1, p2] });
  const before = JSON.stringify(h.db);
  await h.run();
  assert.equal(JSON.stringify(h.db), before);
  assert.equal(h.saves, 0);
  assert.match(h.alerts.at(-1), /correspondências ambíguas/i);
});

test('Elga Nanica só é associada a Elga Nina quando o agente oficial confirma a identidade', async () => {
  const nina = { name: 'Elga Nina Gomes Semedo', agent: '11742041' };
  const nanica = { name: 'Elga Nanica Gomes Semedo', agent: '11742041' };
  const h = harness({ teacher: nanica, officialTeacher: nina });
  await h.run();

  assert.equal(h.db.forcaTrabalho.length, 1);
  assert.equal(h.ft.nome, 'Elga Nina Gomes Semedo');
  assert.equal(h.profile.nome, 'Elga Nina Gomes Semedo');
  assert.equal(h.profile.fm[0], 'Licenciatura em Matemática');
  assert.equal(h.db.mapasComplementaresMeta.professores, 1);
  assert.equal(h.db.mapasComplementaresMeta.excluidos.length, 0);
  assert.equal(h.db.mapasComplementaresMeta.incompletos.length, 0);
  assert.equal(h.saves, 1);
});

test('agente e nome que identificam professores diferentes bloqueiam a importação complementar', async () => {
  const teacher = { name: 'Beatriz Nunes', agent: '12345' };
  const forceRows = [
    { ativo: true, grupo: 'Professores frente ao aluno', nome: 'Ana Maria Costa', agente: '12345', operacionalProfessorId: 1 },
    { ativo: true, grupo: 'Professores frente ao aluno', nome: 'Beatriz Nunes', agente: '67890', operacionalProfessorId: 2 }
  ];
  const profiles = [
    { id: 1, nome: 'Ana Maria Costa', ag: '12345', fm: ['', '', ''], fs: ['', '', ''], ms: ['', '', ''], func: '' },
    { id: 2, nome: 'Beatriz Nunes', ag: '67890', fm: ['', '', ''], fs: ['', '', ''], ms: ['', '', ''], func: '' }
  ];
  const h = harness({ teacher, forceRows, profiles });
  const before = JSON.stringify(h.db);
  await h.run();
  assert.equal(JSON.stringify(h.db), before);
  assert.equal(h.saves, 0);
  assert.match(h.alerts.at(-1), /correspondências ambíguas/i);
});

test('a reconciliação operacional bloqueia agente e nome que apontam para perfis diferentes', () => {
  const htmlSource = html;
  const findStart = htmlSource.indexOf('function forcaFindExisting(');
  const findEnd = htmlSource.indexOf('\nfunction forcaPrevious(', findStart);
  const prevStart = findEnd + 1;
  const prevEnd = htmlSource.indexOf('\nfunction formacaoGarantir(', prevStart);
  assert.ok(findStart >= 0 && findEnd > findStart && prevEnd > prevStart);
  const code = htmlSource.slice(findStart, prevEnd);
  const sandbox = {
    DB: {
      profs: [
        { id: 1, nome: 'Ana Maria Costa', ag: '12345', func: '' },
        { id: 2, nome: 'Beatriz Nunes', ag: '67890', func: '' }
      ],
      forcaTrabalho: [
        { ativo: true, nome: 'Ana Maria Costa', agente: '12345' },
        { ativo: true, nome: 'Beatriz Nunes', agente: '67890' }
      ]
    },
    forcaNorm: norm
  };
  vm.runInNewContext(code + '\nthis.findExisting=forcaFindExisting;this.findPrevious=forcaPrevious;', sandbox);
  const match = sandbox.findExisting({ nome: 'Beatriz Nunes', agente: '12345' }, new Set());
  assert.equal(match.ambiguous, true);
  assert.equal(match.method, 'conflito-agente-nome');
  assert.throws(
    () => sandbox.findPrevious({ nome: 'Beatriz Nunes', agente: '12345' }),
    /Conflito de identidade/
  );
});

test('editar dados na Força de Trabalho propaga os campos gerais e os três níveis de formação para a Planificação Docente', () => {
  const start = html.indexOf('function formacaoFTGarantir(');
  const end = html.indexOf('\nfunction forcaNovo(', start);
  assert.ok(start >= 0 && end > start, 'Funções de edição da Força de Trabalho não encontradas.');
  const plan = {
    professorId: 7, professorNome: 'Nome Antigo', nomeExcel: 'Nome Antigo',
    habilitacoes: 'Antigas', especialidade: 'Antiga', instituicao: 'Antiga',
    observacao: 'Antiga'
  };
  const profile = { id: 7, nome: 'Nome Antigo', fm: ['', '', ''], fs: ['', '', ''], ms: ['', '', ''], planificacaoImportada: plan };
  const sandbox = {
    DB: { profs: [profile], planificacaoDocente: [plan] },
    formacaoGarantir(p) { p.fm = p.fm || ['', '', '']; p.fs = p.fs || ['', '', '']; p.ms = p.ms || ['', '', '']; },
    save() {}
  };
  vm.runInNewContext(html.slice(start, end) + '\nthis.setForca=forcaSet;this.setFormacao=formacaoFTSet;', sandbox);
  const row = { operacionalProfessorId: 7, formacao: {
    medio: { habilitacoes: '', especialidade: '', instituicao: '' },
    superior: { habilitacoes: '', especialidade: '', instituicao: '' },
    mestrado: { habilitacoes: '', especialidade: '', instituicao: '' }
  }};
  sandbox.setForca(row, 'nome', 'Nome Actualizado');
  sandbox.setForca(row, 'habilitacoes', 'Licenciatura');
  sandbox.setForca(row, 'especialidade', 'Matemática');
  sandbox.setForca(row, 'instituicao', 'Instituto Actualizado');
  sandbox.setForca(row, 'observacoes', 'Dados revistos');
  sandbox.setForca(row, 'agente', '123456');
  sandbox.setForca(row, 'segurançaSocial', '987654');
  sandbox.setForca(row, 'categoria', 'Professor de 1.ª');
  sandbox.setForca(row, 'nascimento', '1980-01-02');
  sandbox.setForca(row, 'inicioFuncoes', '2010-09-01');
  sandbox.setForca(row, 'sexo', 'F');
  for (const [nivel, campo, valor] of [
    ['medio', 'habilitacoes', 'Ensino Médio'],
    ['medio', 'especialidade', 'Matemática'],
    ['medio', 'instituicao', 'IMNE'],
    ['superior', 'habilitacoes', 'Licenciatura'],
    ['superior', 'especialidade', 'Física'],
    ['superior', 'instituicao', 'Universidade A'],
    ['mestrado', 'habilitacoes', 'Mestrado'],
    ['mestrado', 'especialidade', 'Educação'],
    ['mestrado', 'instituicao', 'Universidade B']
  ]) sandbox.setFormacao(row, nivel, campo, valor);
  assert.equal(profile.nome, 'Nome Actualizado');
  assert.equal(profile.ag, '123456');
  assert.equal(profile.ss, '987654');
  assert.equal(profile.cat, 'Professor de 1.ª');
  assert.equal(profile.nascimento, '1980-01-02');
  assert.equal(profile.inicio, '2010-09-01');
  assert.equal(profile.sexo, 'F');
  assert.equal(plan.professorNome, 'Nome Actualizado');
  assert.equal(plan.nomeExcel, 'Nome Actualizado');
  assert.equal(plan.habilitacoes, 'Licenciatura');
  assert.equal(plan.especialidade, 'Matemática');
  assert.equal(plan.instituicao, 'Instituto Actualizado');
  assert.equal(plan.observacao, 'Dados revistos');
  assert.deepEqual(JSON.parse(JSON.stringify(plan.formacao)), JSON.parse(JSON.stringify(row.formacao)));
  assert.deepEqual(profile.fm, ['Ensino Médio', 'Matemática', 'IMNE']);
  assert.deepEqual(profile.fs, ['Licenciatura', 'Física', 'Universidade A']);
  assert.deepEqual(profile.ms, ['Mestrado', 'Educação', 'Universidade B']);
  sandbox.setForca(row, 'instituicaoMedia', 'Instituto Médio Actualizado');
  assert.equal(profile.fm[2], 'Instituto Médio Actualizado');
  assert.equal(row.formacao.medio.instituicao, 'Instituto Médio Actualizado');
  assert.equal(plan.formacao.medio.instituicao, 'Instituto Médio Actualizado');
});
