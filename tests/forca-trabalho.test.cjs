const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const htmlPath = path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html');
const html = fs.readFileSync(htmlPath, 'utf8');
// Fixture sintética: os testes não dependem de dados reais embutidos no HTML.
function makeBaseDB() {
  const profs = [];
  for (let id = 1; id <= 67; id++) {
    profs.push({
      id,
      nome: 'Professor Base ' + id,
      ag: [25, 46].includes(id) ? '' : String(id).padStart(3, '0'),
      sexo: id % 2 ? 'M' : 'F',
      func: '',
      turno: 'MANHÃ',
      ds: ['Matemática'],
      hor: []
    });
  }
  profs.push({
    id: 70, nome: 'Funcionário Direcção Um', ag: '', sexo: 'M',
    func: 'Serviço Administrativo', turno: '', ds: [], hor: []
  });
  return {
    ano: '2026/2027', cfg: { col: 'Colégio de Teste' }, profs,
    hs: [], extra: [], dtm: { '9-A': 1 }, hr: []
  };
}

const helperStart = html.indexOf('function forcaNorm(');
const helperEnd = html.indexOf('\nfunction forcaView(', helperStart);
const importerStart = html.indexOf('async function importarForca(inp){');
const importerEnd = html.indexOf('const dmy=', importerStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Funções auxiliares da Força de Trabalho não encontradas.');
assert.ok(importerStart >= 0 && importerEnd > importerStart, 'Função importarForca não encontrada.');

const importCode = html.slice(helperStart, helperEnd) + '\n' +
  html.slice(importerStart, importerEnd);


function stripManageUsersTypes(code) {
  return code
    .replace(/\?:string\b/g, '')
    .replace(/\?:boolean\b/g, '')
    .replace(/\?:number\b/g, '')
    .replace(/:any\[\]/g, '')
    .replace(/:any\b/g, '')
    .replace(/:unknown\b/g, '')
    .replace(/:string\b/g, '')
    .replace(/:boolean\b/g, '')
    .replace(/:number\b/g, '')
    .replace(/<string,\s*any>/g, '')
    .replace(/<string>/g, '')
    .replace(/:\s*\[string,\s*any\]/g, '');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function buildRows(db, options = {}) {
  const rows = [];
  function addGroup(label, employees) {
    rows.push([label]);
    employees.forEach((employee, index) => {
      const values = [
        String(index + 1),
        employee.agente || '',
        '',
        employee.nome,
        employee.categoria || '',
        employee.habilitacoes || '',
        employee.especialidade || '',
        employee.instituicao || '',
        employee.instituicaoMedia || '',
        employee.medioHab || '', employee.medioEsp || '', employee.medioInst || '',
        employee.superiorHab || '', employee.superiorEsp || '', employee.superiorInst || '',
        employee.mestradoHab || '', employee.mestradoEsp || '', employee.mestradoInst || '',
        employee.nascimento || '', employee.inicioFuncoes || '',
        employee.sexo || '', employee.observacoes || ''
      ];
      rows.push(values);
    });
  }

  const uniqueByAgent = [];
  const usedAgents = new Set();
  for (const p of db.profs) {
    const agent = String(p.ag || '').trim();
    if (agent && !usedAgents.has(agent)) {
      usedAgents.add(agent);
      uniqueByAgent.push(p);
    }
  }
  assert.ok(uniqueByAgent.length >= 65, 'A fixture sintética deve conter 65 agentes únicos.');
  const teacherRows = uniqueByAgent.slice(0, 65).map(p => ({
    nome: p.nome,
    agente: p.ag,
    categoria: 'Professor',
    sexo: p.sexo
  }));

  for (const id of [25, 46]) {
    const p = db.profs.find(item => item.id === id);
    assert.ok(p, 'Perfil de teste por nome exacto em falta: ' + id);
    assert.equal(String(p.ag || '').trim(), '', 'O perfil por nome exacto deve não ter agente.');
    teacherRows.push({ nome: p.nome, agente: '', categoria: 'Professor', sexo: p.sexo });
  }

  [
    'Feliciano Celso Chingando',
    'Novo Professor Teste Dois',
    'Novo Professor Teste Três',
    'Novo Professor Teste Quatro',
    'Novo Professor Teste Cinco'
  ].forEach(nome => teacherRows.push({ nome, agente: '', categoria: 'Professor', sexo: 'M' }));
  assert.equal(teacherRows.length, 72);

  const direction = [
    { nome: 'Funcionário Direcção Um', agente: '', categoria: 'Direcção' },
    { nome: 'Funcionário Direcção Dois', agente: '', categoria: 'Direcção' },
    { nome: 'Funcionário Direcção Três', agente: '', categoria: 'Direcção' }
  ];
  if (options.snapshotEmployee) {
    const p = db.profs.find(item => item.id === 70);
    direction[0] = { nome: p.nome, agente: p.ag, categoria: 'Direcção' };
  }

  addGroup('DIRECÇÃO DO COLÉGIO', direction);
  addGroup('PROFESSORES FRENTE AO ALUNO', teacherRows);
  addGroup('PROFESSORES SEM HORÁRIOS', [
    { nome: 'Professor Sem Horário Um', categoria: 'Professor' },
    { nome: 'Professor Sem Horário Dois', categoria: 'Professor' },
    { nome: 'Professor Sem Horário Três', categoria: 'Professor' }
  ]);
  addGroup('PESSOAL ADMINISTRATIVO', Array.from({ length: 9 }, (_, i) => ({
    nome: 'Funcionário Administrativo ' + (i + 1),
    categoria: 'Administrativo'
  })));
  addGroup('FUNCIONÁRIOS DOENTES', [
    { nome: 'Funcionário Doente Um', categoria: 'Funcionário' },
    { nome: 'Funcionário Doente Dois', categoria: 'Funcionário' }
  ]);
  return rows;
}

function createHarness(options = {}) {
  const db = clone(makeBaseDB());
  db.forcaTrabalho = [];
  const initialDtm = clone(db.dtm || {});
  const rows = buildRows(db, options);
  const worksheet = {
    rowCount: rows.length,
    columnCount: 22,
    getRow(index) {
      const row = rows[index - 1] || [];
      return {
        getCell(column) {
          const value = row[column - 1];
          return { value: value == null ? null : value, text: value == null ? '' : String(value) };
        }
      };
    }
  };
  const ExcelJS = {
    Workbook: class {
      constructor() {
        this.xlsx = { load: async () => undefined };
      }
      getWorksheet() {
        return worksheet;
      }
    }
  };
  const sandbox = {
    DB: db,
    ExcelJS,
    window: { ExcelJS },
    confirm: () => true,
    alert: () => undefined,
    console: { error: () => undefined },
    isTec: p => /^(T[eé]c|T\. )/.test(p.hab || ''),
    mkP(options) {
      const p = Object.assign({ id: 0, func: '' }, options);
      db.profs.push(p);
      return p;
    },
    save: () => undefined,
    show: () => undefined
  };
  vm.runInNewContext(importCode, sandbox, { timeout: 5000 });
  const file = {
    name: 'forca-trabalho-fixture.xlsx',
    arrayBuffer: async () => new ArrayBuffer(0)
  };
  return {
    db,
    initialDtm,
    rows,
    async importAgain() {
      await sandbox.importarForca({ files: [file], value: '' });
    }
  };
}

test('importação de 89 registos actualiza apenas os 72 professores frente ao aluno', async () => {
  const h = createHarness();
  const before = h.db.profs.length;
  await h.importAgain();
  assert.equal(h.db.forcaTrabalho.length, 89);
  assert.equal(h.db.forcaTrabalhoMeta.total, 89);
  assert.equal(h.db.forcaTrabalho.filter(r => r.grupo === 'Professores frente ao aluno').length, 72);
  assert.equal(h.db.forcaTrabalho.filter(r => r.grupo !== 'Professores frente ao aluno' && r.operacionalProfessorId == null).length, 17);
  assert.ok(h.db.profs.length >= before);
  assert.equal(h.db.profs.filter(p => p.func === 'Registo legado (não operacional)').length, 0);
});

test('importação lê os 22 campos e preserva a formação académica por nível', async () => {
  const h = createHarness();
  const row = h.rows.find(r => Array.isArray(r) && r[3] === 'Professor Base 1');
  assert.ok(row, 'Professor de teste não encontrado.');
  row[5] = 'Licenciatura';
  row[6] = 'Especialidade geral';
  row[7] = 'Instituição geral';
  row[8] = 'Instituição média antiga';
  row[9] = 'Ensino Médio';
  row[10] = 'Especialidade Médio';
  row[11] = 'Instituto Médio';
  row[12] = 'Licenciatura';
  row[13] = 'Especialidade Superior';
  row[14] = 'Universidade Superior';
  row[15] = 'Mestrado';
  row[16] = 'Especialidade Mestrado';
  row[17] = 'Universidade Mestrado';
  row[18] = '12/11/1971';
  row[19] = '03/09/2001';
  row[20] = 'M';
  row[21] = 'Observação de teste';
  await h.importAgain();
  const imported = h.db.forcaTrabalho.find(r => r.nome === 'Professor Base 1');
  assert.ok(imported, 'Registo não foi importado.');
  assert.equal(imported.nascimento, '1971-11-12');
  assert.equal(imported.inicioFuncoes, '2001-09-03');
  assert.equal(imported.sexo, 'M');
  assert.equal(imported.observacoes, 'Observação de teste');
  assert.equal(imported.formacao.medio.habilitacoes, 'Ensino Médio');
  assert.equal(imported.formacao.medio.especialidade, 'Especialidade Médio');
  assert.equal(imported.formacao.medio.instituicao, 'Instituto Médio');
  assert.equal(imported.formacao.superior.habilitacoes, 'Licenciatura');
  assert.equal(imported.formacao.superior.especialidade, 'Especialidade Superior');
  assert.equal(imported.formacao.superior.instituicao, 'Universidade Superior');
  assert.equal(imported.formacao.mestrado.habilitacoes, 'Mestrado');
  assert.equal(imported.formacao.mestrado.especialidade, 'Especialidade Mestrado');
  assert.equal(imported.formacao.mestrado.instituicao, 'Universidade Mestrado');
});

test('importação não elimina perfis existentes nem altera vínculos de Director de Turma', async () => {
  const h = createHarness();
  const beforeIds = h.db.profs.map(p => String(p.id)).sort();
  const beforeDtm = clone(h.db.dtm);
  await h.importAgain();
  assert.deepEqual(h.db.profs.filter(p => beforeIds.includes(String(p.id))).map(p => String(p.id)).sort(), beforeIds);
  assert.deepEqual(h.db.dtm, beforeDtm);
});

test('os dois pares reais de Segurança Social repetidos são deixados em branco', async () => {
  const h = createHarness();
  const records = [
    ['Funcionário Direcção Um', 'João Baptista Pedro Oliveira', '001085718'],
    ['Funcionário Direcção Dois', 'João Chimongala Camoli Sipecua', '001085718'],
    ['Funcionário Administrativo 1', 'Macrino Gregório Ndimba Salvador', '004357917'],
    ['Funcionário Administrativo 2', 'Maurício Alfredo Lucindo', '004357917']
  ];
  records.forEach(([fixtureName, sourceName, number]) => {
    const row = h.rows.find(r => Array.isArray(r) && r[3] === fixtureName);
    assert.ok(row, 'Registo de teste em falta: ' + fixtureName);
    row[3] = sourceName;
    row[2] = number;
    row[21] = 'TEST_DUPLICATE_SS_PAIR';
  });
  await h.importAgain();
  const affected = h.db.forcaTrabalho.filter(r => r.observacoes === 'TEST_DUPLICATE_SS_PAIR');
  assert.equal(affected.length, 4);
  assert.deepEqual(Array.from(affected, r => r.segurançaSocial), ['', '', '', '']);
  assert.equal(h.db.forcaTrabalhoMeta.segurancasSociaisRepetidas, 2);
});

test('datas em DD/MM/AAAA e números de série Excel são convertidos correctamente', () => {
  const sandbox = { DB: { profs: [] }, window: {} };
  vm.runInNewContext(importCode, sandbox, { timeout: 5000 });
  const cell = value => ({ value, text: String(value) });
  assert.equal(sandbox.forcaDate(cell('12/11/1971')), '1971-11-12');
  assert.equal(sandbox.forcaDate(cell('00/00/2011')), '');
  assert.equal(sandbox.forcaDate(cell('2020-02-29')), '2020-02-29');
  assert.equal(sandbox.forcaDate(cell(43831)), '2020-01-01');
});

test('a importação nunca converte um funcionário não docente em professor por correspondência', async () => {
  const h = createHarness();
  const row = h.rows.find(r => Array.isArray(r) && r[3] && r[1]);
  assert.ok(row, 'Professor de teste com número de agente não encontrado.');
  const original = h.db.profs.find(p => String(p.ag || '').trim() === String(row[1]).trim());
  assert.ok(original, 'Perfil operacional original não encontrado.');
  const originalId = String(original.id);
  original.func = 'Serviço Administrativo';
  await h.importAgain();
  const preserved = h.db.profs.find(p => String(p.id) === originalId);
  assert.equal(preserved.func, 'Serviço Administrativo');
  const newTeacher = h.db.profs.find(p => p !== preserved && p.nome === row[3] && (!p.func || p.func === 'Professor'));
  assert.ok(newTeacher, 'Deve ser criado um perfil docente separado, sem alterar o funcionário.');
  const imported = h.db.forcaTrabalho.find(r => r.nome === row[3]);
  assert.equal(String(imported.operacionalProfessorId), String(newTeacher.id));
});

test('importação conserva o ID operacional existente quando a correspondência por agente é única', async () => {
  const h = createHarness();
  const sourceRow = h.rows.find(r => Array.isArray(r) && r[1] && r[3]);
  assert.ok(sourceRow, 'Registo docente com número de agente não encontrado.');
  const original = h.db.profs.find(p => String(p.ag || '').trim() === String(sourceRow[1]).trim());
  assert.ok(original, 'Perfil operacional original não encontrado.');
  const originalId = String(original.id);
  const originalAgent = String(sourceRow[1]).trim();

  await h.importAgain();

  const imported = h.db.forcaTrabalho.find(r => r.agente === originalAgent);
  assert.ok(imported, 'Registo importado por agente não encontrado.');
  assert.equal(String(imported.operacionalProfessorId), originalId,
    'A importação deve manter o ID do perfil operacional já existente.');
  assert.equal(h.db.profs.filter(p => String(p.ag || '').trim() === originalAgent).length, 1,
    'Uma correspondência única por agente não pode criar um segundo perfil para o mesmo agente.');
  assert.equal(h.db.profs.find(p => String(p.id) === originalId), original,
    'O perfil operacional deve ser actualizado in-place, sem substituição do seu ID.');
});

test('importação preserva o snapshot de um perfil legado associado a funcionário não operacional', async () => {
  const h = createHarness({ snapshotEmployee: true });
  const sourceRow = h.rows.find(r => Array.isArray(r) && r[3] === h.db.profs.find(p => p.id === 70)?.nome);
  assert.ok(sourceRow, 'Funcionário usado no snapshot não encontrado na origem.');
  const legacyProfile = h.db.profs.find(p => p.id === 70);
  assert.ok(legacyProfile, 'Perfil operacional legado de referência não encontrado.');
  const before = {
    id: String(legacyProfile.id),
    nome: legacyProfile.nome,
    agente: legacyProfile.ag,
    func: legacyProfile.func || ''
  };
  const snapshot = {
    id: before.id,
    nome: before.nome,
    agente: before.agente,
    categoriaAnterior: 'Professor',
    dadosOriginais: { turno: legacyProfile.turno || '', disciplinas: clone(legacyProfile.ds || []) }
  };
  h.db.forcaTrabalho = [{
    nome: sourceRow[3],
    agente: String(sourceRow[1] || '').trim(),
    registoOperacionalAnterior: clone(snapshot)
  }];

  await h.importAgain();

  const imported = h.db.forcaTrabalho.find(r => r.nome === sourceRow[3]);
  assert.ok(imported, 'Registo não operacional não foi importado.');
  assert.equal(imported.operacionalProfessorId, null,
    'Um funcionário não operacional não pode manter vínculo operacional activo.');
  assert.deepEqual(imported.registoOperacionalAnterior, snapshot,
    'O snapshot anterior deve permanecer associado ao registo histórico.');
  assert.deepEqual({
    id: String(legacyProfile.id),
    nome: legacyProfile.nome,
    agente: legacyProfile.ag,
    func: legacyProfile.func || ''
  }, before, 'A importação não pode alterar nem eliminar o perfil legado original.');
});

test('reimportação conserva snapshots históricos já associados à Força de Trabalho', async () => {
  const h = createHarness();
  await h.importAgain();
  const imported = h.db.forcaTrabalho.find(r => r.grupo === 'Professores frente ao aluno' && r.operacionalProfessorId != null);
  assert.ok(imported, 'Registo docente operacional não encontrado após a primeira importação.');
  const snapshot = {
    id: String(imported.operacionalProfessorId),
    nome: imported.nome,
    origem: 'arquivo-anterior',
    dados: { anoLectivo: '2025/2026', turno: 'Manhã', disciplinas: ['Matemática'] }
  };
  imported.registoOperacionalAnterior = clone(snapshot);

  await h.importAgain();

  const repeated = h.db.forcaTrabalho.find(r => r.nome === imported.nome && r.agente === imported.agente);
  assert.ok(repeated, 'Registo não foi localizado após a reimportação.');
  assert.deepEqual(repeated.registoOperacionalAnterior, snapshot,
    'A reimportação deve transportar integralmente o snapshot histórico anterior.');
});

test('correspondência ambígua interrompe a importação antes de alterar dados', async () => {
  const h = createHarness();
  const first = h.db.profs[0];
  h.db.profs.push({ ...first, id: 99999 });
  const before = h.db.profs.length;
  await h.importAgain();
  assert.equal(h.db.forcaTrabalho.length, 0);
  assert.equal(h.db.profs.length, before);
});

test('reimportação não cria perfis operacionais duplicados', async () => {
  const h = createHarness();
  await h.importAgain();
  const firstCount = h.db.profs.length;
  await h.importAgain();
  assert.equal(h.db.forcaTrabalho.length, 89);
  assert.equal(h.db.profs.length, firstCount);
});

test('manage-users preserva todas as contas ausentes do roster e sinaliza candidatos a revisão', async () => {
  const fnPath = path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts');
  const fnSource = fs.readFileSync(fnPath, 'utf8');
  const start = fnSource.indexOf('async function syncTeacherRoster(');
  const end = fnSource.indexOf('Deno.serve(', start);
  assert.ok(start >= 0 && end > start, 'Função syncTeacherRoster não encontrada.');

  const helpersStart = fnSource.indexOf('async function listAllAuthUsers(');
  const helpersEnd = fnSource.indexOf('\nfunction normalizedNamePart(', helpersStart);
  assert.ok(helpersStart >= 0 && helpersEnd > helpersStart, 'Helpers de paginação não encontrados.');
  const code = stripManageUsersTypes(fnSource.slice(helpersStart, helpersEnd) + '\n' + fnSource.slice(start, end));

  const initialProfiles = [
    { id: 'auth-operacional', teacher_id: 'op-1', role: 'teacher' },
    { id: 'auth-legado', teacher_id: 'legacy-1', role: 'teacher' },
    { id: 'auth-snapshot', teacher_id: 'snapshot-1', role: 'teacher' },
    { id: 'auth-obsoleto', teacher_id: 'stale-1', role: 'teacher' },
    { id: 'auth-sem-vinculo', teacher_id: null, role: 'teacher' },
    { id: 'auth-admin', teacher_id: 'admin-1', role: 'admin' }
  ];

  const tables = {
    profiles: initialProfiles.map(row => ({ ...row })),
    teacher_permissions: initialProfiles.map(row => ({
      user_id: row.id,
      permission: 'mini-pauta'
    })),
    users: initialProfiles.map(row => ({
      id: row.id,
      role: row.role
    }))
  };

  const deletedAuthIds = [];
  const operations = [];

  function queryBuilder(table) {
    assert.ok(tables[table], `Tabela inesperada: ${table}`);

    const filters = [];
    let deleting = false;
    let pageRange = null;

    const builder = {
      select() {
        return this;
      },

      order() {
        return this;
      },

      range(from, to) {
        pageRange = [from, to];
        return this;
      },

      eq(column, value) {
        filters.push(row => row[column] === value);
        return this;
      },

      not(column, operator, value) {
        assert.equal(operator, 'is', 'Operador .not() inesperado.');
        assert.equal(value, null, 'Valor .not() inesperado.');
        filters.push(row => row[column] !== null && row[column] !== undefined);
        return this;
      },

      delete() {
        deleting = true;
        return this;
      },

      then(resolve, reject) {
        try {
          const rows = tables[table];
          const matchingAll = rows.filter(row => filters.every(filter => filter(row)));
          const matching = pageRange ? matchingAll.slice(pageRange[0], pageRange[1] + 1) : matchingAll;

          if (deleting) {
            const ids = matching.map(row => row.id ?? row.user_id);
            operations.push({ table, ids });

            const matchingSet = new Set(matching);
            tables[table] = rows.filter(row => !matchingSet.has(row));

            return Promise.resolve({ error: null }).then(resolve, reject);
          }

          return Promise.resolve({
            data: matching.map(row => ({ ...row })),
            error: null
          }).then(resolve, reject);
        } catch (error) {
          return Promise.reject(error).then(resolve, reject);
        }
      }
    };

    return builder;
  }

  const db = {
    from: table => queryBuilder(table),
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        deleteUser: async id => {
          deletedAuthIds.push(String(id));
          return { error: null };
        }
      }
    }
  };

  const sandbox = {};
  vm.runInNewContext(code, sandbox, { timeout: 5000 });

  const roster = {
    profs: [
      { id: 'op-1', nome: 'Professor Operacional', func: 'Professor' },
      { id: 'legacy-1', nome: 'Professor Legado', func: 'Registo legado (não operacional)' }
    ],
    forcaTrabalho: [
      { registoOperacionalAnterior: { id: 'snapshot-1' } }
    ]
  };

  const result = await sandbox.syncTeacherRoster(db, roster);

  assert.equal(result.removed, 0, 'A sincronização automática nunca deve eliminar contas.');
  assert.equal(result.preservedUnmatched, 1, 'A conta ausente do roster deve ser sinalizada para revisão.');
  assert.equal(result.failed.length, 0, 'Não devem existir falhas de sincronização.');

  assert.deepEqual(deletedAuthIds, [], 'Nenhuma conta Auth pode ser eliminada automaticamente.');

  const expectedRemaining = [
    'auth-operacional',
    'auth-legado',
    'auth-snapshot',
    'auth-obsoleto',
    'auth-sem-vinculo',
    'auth-admin'
  ];

  const ids = table => tables[table]
    .map(row => row.id ?? row.user_id)
    .sort();

  assert.deepEqual(ids('profiles'), [...expectedRemaining].sort(),
    'A tabela profiles deve preservar todos os perfis protegidos.');

  assert.deepEqual(ids('teacher_permissions'), [...expectedRemaining].sort(),
    'A tabela teacher_permissions deve preservar todas as permissões protegidas.');

  assert.deepEqual(ids('users'), [...expectedRemaining].sort(),
    'A tabela users deve preservar todos os utilizadores protegidos.');

  assert.deepEqual(operations, [],
    'A sincronização do roster não deve executar eliminações nas tabelas operacionais.');
});

test('sincronização de perfil repõe os dados anteriores se uma escrita intermédia falhar', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('async function upsertTeacherProfile(');
  const end = source.indexOf('async function upsertStaffProfile(', start);
  assert.ok(start >= 0 && end > start, 'upsertTeacherProfile não encontrada.');
  const fn = source.slice(start, end);
  assert.match(fn, /oldProfile/);
  assert.match(fn, /oldPermission/);
  assert.match(fn, /oldMirror/);
  assert.match(fn, /await restore\("users","id",oldMirror\)/);
  assert.match(fn, /await restore\("teacher_permissions","user_id",oldPermission\)/);
  assert.match(fn, /await restore\("profiles","id",oldProfile\)/);
  assert.match(fn, /reposi[cç][aã]o dos dados anteriores/);
});


test('sincronização de funcionário remove permissões pedagógicas antigas e inclui rollback', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('async function upsertStaffProfile(');
  const end = source.indexOf('function validatedTeacherEmail(', start);
  assert.ok(start >= 0 && end > start, 'upsertStaffProfile não encontrada.');
  const fn = source.slice(start, end);
  assert.match(fn, /teacher_permissions/);
  assert.match(fn, /permissionDeleteError/);
  assert.match(fn, /oldPermission/);
  assert.match(fn, /permissionResult/);
  assert.match(fn, /teacher_permissions: /);
});




test('geração de contas reporta estado recuperável se falhar a gravação final do roster', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('if(action==="generate_teacher_accounts"){');
  const end = source.indexOf('if(action==="list"){', start);
  assert.ok(start >= 0 && end > start, 'Operação generate_teacher_accounts não encontrada.');
  const branch = source.slice(start, end);
  assert.match(branch, /if\(saveError\)return response\(207/);
  assert.match(branch, /rosterSaved:false/);
  assert.match(branch, /Repita a geração para reconciliar as contas existentes/);
});

test('save_teacher_roster repõe o roster anterior quando a sincronização global falha', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('if(action==="save_teacher_roster"){');
  const end = source.indexOf('if(action==="sync_teachers"){', start);
  assert.ok(start >= 0 && end > start, 'Operação save_teacher_roster não encontrada.');
  const branch = source.slice(start, end);
  assert.match(branch, /select\("data,updated_at"\)/);
  assert.match(branch, /catch\(syncError\)/);
  assert.match(branch, /data:old\.data,updated_at:old\.updated_at/);
  assert.match(branch, /teachers.*delete\(\).*eq\("id","main"\)/s);
});

test('listagem identifica perfis sem conta Auth e contas Auth sem perfil', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('if(action==="list"){');
  const end = source.indexOf('if(action==="invite"){', start);
  assert.ok(start >= 0 && end > start, 'Operação list não encontrada.');
  const list = source.slice(start, end);
  assert.match(list, /authAccountMissing:!a\.id/);
  assert.match(list, /orphanAuthAccounts=allAuthUsers\.filter/);
  assert.match(list, /profileIds\.has\(String\(a\.id\)\)/);
});

test('convites para cargos não docentes não criam permissões pedagógicas', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('if(action==="invite"){');
  const end = source.indexOf('if(action==="restore_first_access"){', start);
  assert.ok(start >= 0 && end > start, 'Operação invite não encontrada.');
  const invite = source.slice(start, end);
  assert.match(invite, /teacher_id:null/);
  assert.match(invite, /disciplinas:role==="teacher"\?disc:\[\]/);
  assert.match(invite, /if\(role==="teacher"\).*teacher_permissions/s);
});

test('update repõe profiles, permissões e espelho se uma etapa falhar', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('if(action==="update"){');
  const end = source.indexOf('if(action==="delete"){', start);
  assert.ok(start >= 0 && end > start, 'Ramo update não encontrado.');
  const branch = source.slice(start, end);
  assert.match(branch, /readAccountSnapshots\(db,id\)/, 'A edição deve guardar o estado anterior das tabelas.');
  assert.match(branch, /restoreAccountSnapshots\(db,snapshots,id\)/, 'A edição deve repor os dados se falhar.');
  assert.ok(branch.indexOf('await saveMirror(db,p,extra)') < branch.indexOf('auth.admin.updateUserById'),
    'A alteração Auth deve ser a última etapa com efeitos laterais.');
  assert.match(branch, /auth.admin.getUserById\(id\)/, 'O estado Auth deve ser validado antes da edição.');
});

test('delete remove primeiro os registos DB e só depois Auth, com reposição em falha', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('if(action==="delete"){');
  const end = source.indexOf('return response(400,{error:"Acção desconhecida."});', start);
  assert.ok(start >= 0 && end > start, 'Ramo delete não encontrado.');
  const branch = source.slice(start, end);
  assert.match(branch, /readAccountSnapshots\(db,id\)/, 'A eliminação deve guardar snapshots.');
  assert.match(branch, /restoreAccountSnapshots\(db,snapshots,id\)/, 'A eliminação deve repor tabelas se uma operação DB falhar.');
  const lastDbDelete = branch.lastIndexOf('.delete().eq(item.key,id)');
  const authDelete = branch.indexOf('auth.admin.deleteUser(id)');
  assert.ok(lastDbDelete >= 0 && authDelete > lastDbDelete,
    'A conta Auth só pode ser eliminada depois das tabelas DB.');
  assert.match(branch, /auth.admin.getUserById\(id\)/, 'A falha de eliminação Auth deve ser verificada.');
});

test('sync_teachers passa db e roster à função de sincronização', () => {
  const fnPath = path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts');
  const source = fs.readFileSync(fnPath, 'utf8');

  const start = source.indexOf('if(action==="sync_teachers"){');
  const end = source.indexOf('if(action==="generate_teacher_accounts"){', start);

  assert.ok(start >= 0 && end > start, 'Ramo sync_teachers não encontrado.');

  const branch = source.slice(start, end);

  assert.match(
    branch,
    /const result\s*=\s*await syncTeacherRoster\(db,\s*row\.data,\s*false\);/,
    'sync_teachers deve passar db e row.data a syncTeacherRoster.'
  );
});

test('a aba Lista dos Professores é substituída por Força de Trabalho com as 5 secções e 22 colunas do modelo', () => {
  const tabsStart = html.indexOf('const TABS=[');
  const tabsEnd = html.indexOf('let fsel=', tabsStart);
  assert.ok(tabsStart >= 0 && tabsEnd > tabsStart, 'Lista de separadores não encontrada.');
  const tabs = html.slice(tabsStart, tabsEnd);

  assert.doesNotMatch(tabs, /\['Lista dos Professores'/,
    'A aba antiga Lista dos Professores não pode continuar visível.');
  assert.equal((tabs.match(/\['Força de Trabalho',\(\)=>forcaView\(\)\]/g) || []).length, 1,
    'Deve existir exactamente uma aba Força de Trabalho.');

  const viewStart = html.indexOf('function forcaView(){');
  const viewEnd = html.indexOf('async function importarForca(inp){', viewStart);
  assert.ok(viewStart >= 0 && viewEnd > viewStart, 'Vista da Força de Trabalho não encontrada.');
  const view = html.slice(viewStart, viewEnd);

  for (const section of [
    'Direcção do Colégio',
    'Professores frente ao aluno',
    'Professores sem horários',
    'Pessoal administrativo',
    'Funcionários doentes'
  ]) {
    assert.ok(view.includes(section), 'Secção em falta: ' + section);
  }

  assert.match(view,
    /const cols=\['Nº de ordem','Nº de agente','Segurança Social','Nome','Categoria','Habilitações literárias \(gerais\)','Especialidade \(geral\)','Instituição de formação \(geral\)','Instituição de formação média','Habilitações — Médio','Especialidade — Médio','Instituição — Médio','Habilitações — Superior','Especialidade — Superior','Instituição — Superior','Habilitações — Mestrado','Especialidade — Mestrado','Instituição — Mestrado','Data de nascimento','Data de início de funções','Sexo','Observações'\]/,
    'As 13 colunas devem respeitar a ordem do modelo.');
  assert.match(view, /cols\.ftHeader=true/, 'A vista deve usar cabeçalhos hierárquicos do modelo.');
  assert.match(html, /<th colspan="3">Número<\/th><th rowspan="3">Nome<\/th>/, 'Os cabeçalhos agrupados devem incluir três níveis.');
  assert.match(html, /forca-table\{width:2203px;min-width:2203px;max-width:none;table-layout:fixed/, 'A tabela deve ter largura ampla e permitir deslocamento horizontal.');
  assert.match(html, /<colgroup>\$\{widths\.map/, 'As larguras das 22 colunas devem ser definidas individualmente.');
  assert.match(view, /ed\('d',r\.nascimento/,
    'A data de nascimento deve ser editável.');
  assert.match(view, /ed\('d',r\.inicioFuncoes/,
    'A data de início de funções deve ser editável.');
  const helpers = html.slice(helperStart, helperEnd);
  assert.match(helpers, /function forcaSet\(r,key,value\)/,
    'A função de edição deve existir no bloco auxiliar.');
  assert.match(helpers, /r\.operacionalProfessorId/,
    'A função de edição deve localizar o registo operacional do docente.');
  assert.match(helpers, /DB\.profs/,
    'A função de edição deve actualizar o cadastro operacional.');
});

test('dashboard da Força de Trabalho contabiliza os 5 grupos e o sexo de todo o pessoal', () => {
  const dashStart = html.indexOf('function dash(){');
  const dashEnd = html.indexOf('function defs(){', dashStart);
  assert.ok(dashStart >= 0 && dashEnd > dashStart, 'Dashboard não encontrado.');
  const dash = html.slice(dashStart, dashEnd);
  for (const group of ['Professores frente ao aluno','Professores sem horários','Direcção do Colégio','Pessoal administrativo','Funcionários doentes']) assert.ok(dash.includes(group), 'Dashboard sem secção: ' + group);
  assert.match(dash, /const N=staff\.length/, 'Total geral deve usar o mapa completo da Força de Trabalho.');
  assert.match(dash, /Sexo não indicado/, 'O dashboard deve expor os sexos não indicados sem os presumir.');
});

test('gerador cria contas para professores, Direcção e pessoal administrativo', () => {
  const fn = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  assert.match(fn, /roster\.forcaTrabalho[\s\S]*?Direcção do Colégio[\s\S]*?Pessoal administrativo/, 'A geração deve incluir os funcionários do mapa.');
  assert.match(fn, /role=t\.grupo==="Direcção do Colégio"\?"director":"admin"/, 'A Direcção mantém perfil director e o pessoal administrativo recebe admin não VIP.');
  assert.match(fn, /vipOnlyActions=new Set\(\["list","invite","create_user","reconcile_generated_accounts","update","delete","restore_first_access","generate_teacher_accounts"\]\)/, 'A gestão de utilizadores e a geração de contas devem ser exclusivas do Admin VIP.');
  assert.match(fn, /action==="check_admin_vip"/, 'A autenticação deve poder validar o estatuto VIP no servidor.');
  assert.match(fn, /profileMatches=!!profile&&profile\.id===authUser\.id&&profile\.role==="teacher"/, 'Contas existentes de professores exigem perfil inequívoco.');
  assert.match(fn, /profileMatches=!!profile&&profile\.id===authUser\.id&&profile\.role===role&&profile\.teacher_id==null/, 'Contas existentes de funcionários exigem perfil inequívoco.');
  assert.match(fn, /if\(isVip&&removes\)throw new Error\("O Administrador VIP não pode ser bloqueado, desactivado ou rebaixado\."\)/, 'A identidade VIP deve ser protegida contra bloqueio, desactivação ou rebaixamento.');
  assert.match(fn, /String\(existing\.teacher_id\|\|""\)!==String\(t\.id\)/, 'A sincronização não pode associar uma conta a outro identificador docente.');
  assert.match(fn, /direction\.length!==3\|\|administrative\.length!==9/, 'A geração deve validar os 3 membros da Direcção e os 9 administrativos.');
  assert.match(fn, /direction=force\.filter\(\(t:any\)=>t&&t\.grupo==="Direcção do Colégio"\),administrative=force\.filter\(\(t:any\)=>t&&t\.grupo==="Pessoal administrativo"\),staff=\[\.\.\.direction,\.\.\.administrative\]/, 'Apenas Direcção e pessoal administrativo recebem contas; sem horários e doentes ficam de fora.');
  assert.match(fn, /upsertStaffProfile/, 'O perfil não docente deve ser separado do perfil pedagógico.');
});

test('a autenticação preserva perfis funcionais sem os converter em professores', () => {
  const auth = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-auth.js'), 'utf8');
  const fn = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  assert.match(auth, /role: data\.role \|\| 'teacher'/, 'O perfil funcional deve chegar intacto ao sistema.');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.match(app, /const isTeacher = String\(currentUser\.profileRole\|\|currentUser\.role/, 'As restrições de professor devem aplicar-se apenas a professores.');
  assert.match(app, /const isAdminVip = isAdmin && isVip/, 'O acesso à secção de Administração exige perfil admin e estatuto VIP.');
  assert.match(app, /if \(name === 'users' && \(!isAdmin \|\| !isVip\)\)/, 'A navegação directa bloqueia Gestão de Utilizadores para qualquer perfil que não seja Admin VIP.');
  assert.match(app, /if \(tab === 'users' && !isAdminVip\)/, 'A aba Gestão de Utilizadores fica oculta para perfis que não sejam Admin VIP.');
  assert.match(app, /if \(!isAdminVip && tabUsersPane && tabUsersPane\.classList\.contains\('active'\)\) \{\s*showTab\('dashboard'\);/, 'Uma sessão sem estatuto VIP é retirada da aba users se esta já estiver aberta.');
  assert.match(app, /if \(n === 'users' && !isAdminVip\) return;/, 'O carregamento do conteúdo de Gestão de Utilizadores também exige Admin VIP.');
  assert.match(app, /async function loadUsers\(options=\{\}\) \{\s*if \(!currentUser \|\| currentUser\.role !== 'admin' \|\| !isVip\) return;/, 'A função de leitura da Gestão de Utilizadores não pode ser chamada por administradores não VIP.');
  assert.match(app, /function _carregarTab\(n\) \{[\s\S]*?if \(n === 'users' && !isAdminVip\) return;/, 'O carregador interno também bloqueia a aba users sem estatuto VIP.');
  assert.match(app, /currentUser\.role === 'admin' && isVip && document\.querySelector\('#tab-users\.active'\)/, 'A sincronização em segundo plano só actualiza a aba users numa sessão VIP.');
  assert.match(app, /if \(!pane \|\| !currentUser \|\| currentUser\.role !== 'admin' \|\| !isVip\) return;/, 'A secção de pedidos de reposição de senha também exige Admin VIP.');
  assert.match(fn, /if\(!isVip\)assertNonVipRosterIntegrity\(previousRows,incomingRows\)/, 'Admins não VIP não podem remover professores/contas nem alterar vínculos através da sincronização do roster.');
  assert.match(app, /\['definicoes','users','controlo','historico'\]\.includes\(tab\)/, 'Admins não VIP não podem abrir separadores administrativas.');
  assert.match(app, /document\.querySelectorAll\('\.admin-only'\)\.forEach\(el => el\.style\.display = isAdmin \? '' : 'none'\)/, 'Os admins não VIP mantêm as acções administrativas distribuídas nas restantes áreas.');
  assert.match(auth, /data\.isVip = data\.role === 'admin' &&[\s\S]*macrinondimba@gmail\.com/, 'A interface só identifica como VIP o perfil admin associado ao e-mail fixo.');
});


test('autorização do servidor bloqueia admin não VIP nas operações exclusivas do VIP', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('function isActiveVipProfile(');
  const end = source.indexOf('async function requireAdmin(', start);
  assert.ok(start >= 0 && end > start, 'Helpers de autorização não encontrados.');
  const sandbox = {};
  vm.runInNewContext(stripManageUsersTypes(source.slice(start, end)), sandbox, { timeout: 3000 });
  const admin = { id: 'admin-2', role: 'admin', status: 'active' };
  for (const action of ['list', 'invite', 'create_user', 'reconcile_generated_accounts', 'update', 'delete', 'restore_first_access', 'generate_teacher_accounts']) {
    let denied = false;
    try { sandbox.assertAdminActionAccess(admin, false, action); } catch (error) { denied = /Apenas o Administrador VIP/.test(error.message); }
    assert.equal(denied, true, 'Admin não VIP não pode executar: ' + action);
  }
  for (const action of ['get_teacher_roster', 'save_teacher_roster', 'sync_teachers', 'check_admin_vip']) {
    assert.equal(sandbox.assertAdminActionAccess(admin, false, action), true, 'Admin não VIP deve poder executar: ' + action);
  }
  let inactiveDenied = false;
  try { sandbox.assertAdminActionAccess({ ...admin, status: 'blocked' }, false, 'save_teacher_roster'); } catch (error) { inactiveDenied = /Administrador activo/.test(error.message); }
  assert.equal(inactiveDenied, true, 'Um admin bloqueado não pode executar operações.');
});

test('estatuto VIP exige identidade fixa, perfil admin activo e correspondência de utilizador', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('function isActiveVipProfile(');
  const end = source.indexOf('async function requireAdmin(', start);
  const sandbox = {};
  sandbox.str = (v, n = 160) => String(v ?? "").trim().slice(0, n);
  sandbox.ADMIN_VIP_EMAIL = 'macrinondimba@gmail.com';
  vm.runInNewContext(stripManageUsersTypes(source.slice(start, end)), sandbox, { timeout: 3000 });
  assert.equal(sandbox.isActiveVipProfile({ id: 'vip-1', email: 'macrinondimba@gmail.com', role: 'admin', status: 'active' }, 'vip-1', 'macrinondimba@gmail.com'), true);
  assert.equal(sandbox.isActiveVipProfile({ id: 'vip-1', email: 'macrinondimba@gmail.com', role: 'admin', status: 'blocked' }, 'vip-1', 'macrinondimba@gmail.com'), false);
  assert.equal(sandbox.isActiveVipProfile({ id: 'vip-1', email: 'macrinondimba@gmail.com', role: 'teacher', status: 'active' }, 'vip-1', 'macrinondimba@gmail.com'), false);
  assert.equal(sandbox.isActiveVipProfile({ id: 'vip-1', email: 'macrinondimba@gmail.com', role: 'admin', status: 'active' }, 'admin-2', 'macrinondimba@gmail.com'), false);
  assert.equal(sandbox.isActiveVipProfile({ id: 'vip-1', email: 'outro@example.com', role: 'admin', status: 'active' }, 'vip-1', 'outro@example.com'), false);
  assert.equal(sandbox.isActiveVipProfile({ id: 'vip-1', email: 'macrinondimba@gmail.com', role: 'admin', status: 'active' }, 'vip-1', 'outro@example.com'), false);
});

test('sincronização usa validador de e-mail e não sobrescreve Auth', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('async function syncTeacherRoster(');
  const end = source.indexOf('Deno.serve(', start);
  const sync = source.slice(start, end);
  assert.ok(sync.includes('listAllAuthUsers(db.auth.admin,1000)'), 'A sincronização deve carregar todas as páginas Auth.');
  assert.ok(sync.includes('authById.get(String(t.authUserId))'), 'A sincronização deve resolver o utilizador Auth pelo ID.');
  assert.ok(sync.includes('validatedTeacherEmail(existing.email,authRecord?.email,t.email)'), 'A sincronização deve validar os três e-mails.');
  assert.ok(sync.includes('upsertTeacherProfile(db,t,String(t.authUserId),profileEmail,true)'), 'O perfil deve ser actualizado com o e-mail validado.');
  const saveStart = source.indexOf('if(action==="save_teacher_roster"){');
  const saveEnd = source.indexOf('if(action==="sync_teachers"){', saveStart);
  assert.ok(source.slice(saveStart, saveEnd).includes('assertRosterAccountEmailsStable(previousRows,incomingRows)'), 'A gravação deve validar a estabilidade dos e-mails antes de guardar o roster.');
  const emailGuardStart = source.indexOf('function assertRosterAccountEmailsStable(');
  const emailGuardEnd = source.indexOf('async function requireAdmin(', emailGuardStart);
  assert.match(source.slice(emailGuardStart, emailGuardEnd), /O e-mail de uma conta ligada não pode ser alterado através da Força de Trabalho/);
});

test('sessão offline nunca herda o estatuto VIP guardado em cache', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-auth.js'), 'utf8');
  const start = source.indexOf('function buildSessionUser(');
  const end = source.indexOf('function showConnectionStatus(', start);
  assert.ok(start >= 0 && end > start, 'Construtor da sessão offline não encontrado.');
  const win = {
    _sgeSetAuthUser(user) { win.authUser = user; },
    async _sgeStartSession(user) { win.startedUser = user; },
    dispatchEvent() {}
  };
  const sandbox = {
    window: win,
    document: { getElementById() { return null; } },
    CustomEvent: function CustomEvent() {},
    cargoLabel() { return 'Administrador'; },
    showError() {},
    showConnectionStatus() {},
    console: { warn() {} }
  };
  vm.runInNewContext(source.slice(start, end), sandbox, { timeout: 3000 });
  const cached = {
    userId: 'vip-1',
    profile: { id: 'vip-1', full_name: 'Admin VIP', email: 'vip@example.com', role: 'admin', isVip: true }
  };
  const session = { user: { id: 'vip-1', email: 'vip@example.com' } };
  assert.equal(await sandbox.enterOfflineSession(session, cached), true);
  assert.equal(win.authUser.isVip, false, 'A sessão autenticada da interface não pode preservar VIP offline.');
  assert.equal(win.startedUser.isVip, false, 'O arranque da aplicação deve receber perfil não VIP em modo offline.');
});

test('admin não VIP pode editar dados permitidos, mas não remover professores nem alterar vínculos', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('function assertNonVipRosterIntegrity(');
  const end = source.indexOf('async function requireAdmin(', start);
  assert.ok(start >= 0 && end > start, 'Validador de integridade do roster não encontrado.');
  const sandbox = {};
  vm.runInNewContext('const str=(v,n=160)=>String(v??\"\").trim().slice(0,n);\n' + stripManageUsersTypes(source.slice(start, end)), sandbox, { timeout: 3000 });
  const previous = [
    { id: 'teacher-1', nome: 'Nome original', authUserId: 'auth-1', email: 'professor@example.com' },
    { id: 'teacher-2', nome: 'Outro professor', authUserId: null, email: '' }
  ];
  const edited = [
    { ...previous[0], nome: 'Nome corrigido', disciplinas: ['Matemática'] },
    { ...previous[1], nome: 'Outro nome corrigido' }
  ];
  assert.equal(sandbox.assertNonVipRosterIntegrity(previous, edited), undefined);
  assert.equal(sandbox.assertRosterAccountEmailsStable(previous, edited), undefined);
  let removalDenied = false;
  try { sandbox.assertNonVipRosterIntegrity(previous, [edited[0]]); } catch (error) { removalDenied = /remover professores/.test(error.message); }
  assert.equal(removalDenied, true, 'Admin não VIP não pode remover professor operacional.');
  let relinkDenied = false;
  try { sandbox.assertNonVipRosterIntegrity(previous, [{ ...edited[0], authUserId: 'auth-other' }, edited[1]]); } catch (error) { relinkDenied = /vínculos/.test(error.message); }
  assert.equal(relinkDenied, true, 'Admin não VIP não pode alterar authUserId.');
  let attachDenied = false;
  try { sandbox.assertNonVipRosterIntegrity(previous, [edited[0], { ...edited[1], authUserId: 'auth-new' }]); } catch (error) { attachDenied = /associar contas/.test(error.message); }
  assert.equal(attachDenied, true, 'Admin não VIP não pode associar conta existente.');
  let initialAttachDenied = false;
  try { sandbox.assertNonVipRosterIntegrity([], [{ id: 'teacher-new', authUserId: 'auth-existing' }]); } catch (error) { initialAttachDenied = /associar contas/.test(error.message); }
  assert.equal(initialAttachDenied, true, 'Admin não VIP também não pode associar contas ao inicializar um roster vazio.');
});

test('alteração de e-mail de conta ligada é bloqueada para qualquer admin', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('function assertRosterAccountEmailsStable(');
  const end = source.indexOf('async function requireAdmin(', start);
  const sandbox = {};
  vm.runInNewContext('const str=(v,n=160)=>String(v??"").trim().slice(0,n);\n' + stripManageUsersTypes(source.slice(start, end)), sandbox, { timeout: 3000 });
  const previous = [{ id: 'teacher-1', authUserId: 'auth-1', email: 'old@example.com' }];
  assert.equal(sandbox.assertRosterAccountEmailsStable(previous, [{ ...previous[0], nome: 'Nome alterado' }]), undefined);
  let denied = false;
  try { sandbox.assertRosterAccountEmailsStable(previous, [{ ...previous[0], email: 'new@example.com' }]); } catch (error) { denied = /e-mail de uma conta ligada/.test(error.message); }
  assert.equal(denied, true, 'Nem o Admin VIP pode deixar o roster divergente de Auth.');
});

test('Admin VIP não pode auto-desactivar nem auto-rebaixar a própria conta', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const vipStart = source.indexOf('function isActiveVipProfile(');
  const vipEnd = source.indexOf('async function requireAdmin(', vipStart);
  const protectStart = source.indexOf('async function protectLastAdmin(');
  const protectEnd = source.indexOf('async function saveMirror(', protectStart);
  assert.ok(vipStart >= 0 && vipEnd > vipStart && protectStart >= 0 && protectEnd > protectStart, 'Protecção da conta VIP não encontrada.');
  const sandbox = {};
  sandbox.str = (v, n = 160) => String(v ?? "").trim().slice(0, n);
  sandbox.ADMIN_VIP_EMAIL = 'macrinondimba@gmail.com';
  const isolated = source.slice(vipStart, vipEnd) + source.slice(protectStart, protectEnd);
  vm.runInNewContext(stripManageUsersTypes(isolated), sandbox, { timeout: 3000 });
  const profiles = [
    { id: 'vip-1', email: 'macrinondimba@gmail.com', role: 'admin', status: 'active', created_at: '2020-01-01' },
    { id: 'admin-2', email: 'outro-admin@example.com', role: 'admin', status: 'active', created_at: '2021-01-01' }
  ];
  const db = {
    from(table) {
      assert.equal(table, 'profiles');
      let filters = [];
      return {
        select() { return this; },
        eq(column, value) { filters.push(row => row[column] === value); return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() { return { data: profiles.find(row => filters.every(fn => fn(row))) || null, error: null }; },
        then(resolve, reject) {
          const rows = profiles.filter(row => filters.every(fn => fn(row)));
          return Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve, reject);
        }
      };
    }
  };
  let vipDenied = false;
  try { await sandbox.protectLastAdmin(db, 'vip-1', 'teacher', 'active'); } catch (error) { vipDenied = /Administrador VIP não pode/.test(error.message); }
  assert.equal(vipDenied, true, 'O VIP não pode rebaixar a própria conta.');
  let vipBlocked = false;
  try { await sandbox.protectLastAdmin(db, 'vip-1', 'admin', 'blocked'); } catch (error) { vipBlocked = /Administrador VIP não pode/.test(error.message); }
  assert.equal(vipBlocked, true, 'O VIP não pode bloquear a própria conta.');
  let vipDeleteDenied = false;
  try { await sandbox.protectLastAdmin(db, 'vip-1', 'deleted', 'deleted'); } catch (error) { vipDeleteDenied = /Administrador VIP não pode/.test(error.message); }
  assert.equal(vipDeleteDenied, true, 'O VIP não pode eliminar a própria conta.');
  assert.equal(await sandbox.protectLastAdmin(db, 'admin-2', 'teacher', 'active'), undefined,
    'Um admin não VIP pode ser rebaixado quando existe outro admin activo.');
});


test('validação de e-mail impede divergência entre Auth, perfil e Força de Trabalho', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = source.indexOf('function validatedTeacherEmail(');
  const end = source.indexOf('async function syncTeacherRoster(', start);
  assert.ok(start >= 0 && end > start, 'Validador de e-mail não encontrado.');
  const sandbox = {};
  const isolated = 'const str=(v,n=160)=>String(v??"").trim().slice(0,n);\n' + stripManageUsersTypes(source.slice(start, end));
  vm.runInNewContext(isolated, sandbox, { timeout: 3000 });
  assert.equal(sandbox.validatedTeacherEmail('user@example.com', 'user@example.com', ''), 'user@example.com');
  assert.equal(sandbox.validatedTeacherEmail('User@Example.com', 'user@example.com', 'USER@example.com'), 'user@example.com');
  let profileAuthMismatch = false;
  try { sandbox.validatedTeacherEmail('profile@example.com', 'auth@example.com', 'profile@example.com'); } catch (error) { profileAuthMismatch = /diverge do e-mail Auth/.test(error.message); }
  assert.equal(profileAuthMismatch, true, 'Não pode actualizar perfil quando o e-mail Auth diverge.');
  let rosterMismatch = false;
  try { sandbox.validatedTeacherEmail('user@example.com', 'user@example.com', 'changed@example.com'); } catch (error) { rosterMismatch = /não pode ser alterado/.test(error.message); }
  assert.equal(rosterMismatch, true, 'Não pode aceitar alteração de e-mail pelo roster.');
});
