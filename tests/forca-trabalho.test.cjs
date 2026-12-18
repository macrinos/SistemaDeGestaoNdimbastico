const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const htmlPath = path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html');
const html = fs.readFileSync(htmlPath, 'utf8');
const d0Match = html.match(/const D0=(\{[\s\S]*?\});\r?\nconst KEY=/);
assert.ok(d0Match, 'Não foi possível localizar o snapshot D0 do módulo.');
const D0 = JSON.parse(d0Match[1]);

const helperStart = html.indexOf('function forcaNorm(');
const helperEnd = html.indexOf('\nfunction forcaView(', helperStart);
const importerStart = html.indexOf('async function importarForca(inp){');
const importerEnd = html.indexOf('const dmy=', importerStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Funções auxiliares da Força de Trabalho não encontradas.');
assert.ok(importerStart >= 0 && importerEnd > importerStart, 'Função importarForca não encontrada.');

const importCode = html.slice(helperStart, helperEnd) + '\n' +
  html.slice(importerStart, importerEnd);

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
        '',
        '',
        '',
        employee.sexo || '',
        ''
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
  assert.ok(uniqueByAgent.length >= 65, 'O D0 deixou de conter 65 agentes únicos.');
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
  const db = clone(D0);
  db.forcaTrabalho = [];
  const initialDtm = clone(db.dtm || {});
  const rows = buildRows(db, options);
  const worksheet = {
    rowCount: rows.length,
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

test('importação integral reconcilia 89 registos sem reutilizar correspondências', async () => {
  const h = createHarness();
  await h.importAgain();

  assert.equal(h.db.forcaTrabalho.length, 89);
  assert.equal(h.db.forcaTrabalhoMeta.total, 89);
  assert.equal(h.db.forcaTrabalhoMeta.porAgente, 65);
  assert.equal(h.db.forcaTrabalhoMeta.porNome, 2);
  assert.equal(h.db.forcaTrabalhoMeta.novosProfessores, 5);
  assert.equal(h.db.forcaTrabalhoMeta.legadosPreservados, 3);
  assert.equal(h.db.profs.filter(p => p.func === 'Registo legado (não operacional)').length, 3);

  const teacherRows = h.db.forcaTrabalho.filter(r => r.grupo === 'Professores frente ao aluno');
  const linkedIds = teacherRows.map(r => String(r.operacionalProfessorId));
  assert.equal(teacherRows.length, 72);
  assert.equal(new Set(linkedIds).size, 72, 'Um perfil operacional foi reutilizado por mais de um funcionário.');
  assert.equal(h.db.profs.filter(p => !p.func || p.func === 'Professor').length, 72);
});

test('vínculo antigo de 1º Ano EJA C é removido sem ser transferido ao novo Feliciano', async () => {
  const h = createHarness();
  const oldDtm = h.initialDtm;
  const oldFeliciano = h.db.profs.find(p => p.nome === 'Feliciano Celso Tchingando');
  assert.ok(oldFeliciano);
  assert.equal(String(oldDtm['1º Ano EJA C']), String(oldFeliciano.id));

  await h.importAgain();

  assert.equal(h.db.dtm['1º Ano EJA C'], undefined);
  const newFeliciano = h.db.forcaTrabalho.find(r => r.nome === 'Feliciano Celso Chingando');
  assert.ok(newFeliciano);
  assert.notEqual(newFeliciano.operacionalProfessorId, oldFeliciano.id);
  assert.equal(Object.values(h.db.dtm).some(id => String(id) === String(newFeliciano.operacionalProfessorId)), false);

  const expectedRemaining = Object.entries(oldDtm).filter(([turma]) => turma !== '1º Ano EJA C');
  assert.deepEqual(Object.entries(h.db.dtm), expectedRemaining, 'Os restantes vínculos de Director de Turma foram alterados.');
  assert.equal(Object.keys(h.db.dtm).length, 46);
});

test('reimportação é idempotente e não cria professores duplicados', async () => {
  const h = createHarness();
  await h.importAgain();
  const firstCount = h.db.profs.length;
  const firstIds = h.db.profs.map(p => String(p.id)).sort();

  await h.importAgain();

  assert.equal(h.db.forcaTrabalho.length, 89);
  assert.equal(h.db.profs.length, firstCount);
  assert.deepEqual(h.db.profs.map(p => String(p.id)).sort(), firstIds);
  assert.equal(h.db.forcaTrabalhoMeta.porAgente, 65);
  assert.equal(h.db.forcaTrabalhoMeta.novosProfessores, 0);
  assert.equal(h.db.forcaTrabalhoMeta.legadosPreservados, 3);
});

test('perfil operacional convertido em funcionário mantém snapshot e ID anterior', async () => {
  const h = createHarness({ snapshotEmployee: true });
  await h.importAgain();

  const employee = h.db.forcaTrabalho.find(r => r.grupo === 'Direcção do Colégio' && r.nome === 'Joaquim Nepunga Januário');
  assert.ok(employee);
  assert.equal(String(employee.registoOperacionalAnterior.id), '70');
  assert.equal(h.db.profs.some(p => String(p.id) === '70'), false);
  assert.equal(h.db.forcaTrabalhoMeta.legadosRemovidos, 1);
});

test('reimportação preserva o snapshot do registo operacional anterior', async () => {
  const h = createHarness({ snapshotEmployee: true });
  await h.importAgain();
  const first = h.db.forcaTrabalho.find(r => r.grupo === 'Direcção do Colégio' && r.registoOperacionalAnterior);
  assert.ok(first);
  const snapshotId = String(first.registoOperacionalAnterior.id);

  await h.importAgain();

  const second = h.db.forcaTrabalho.find(r => r.grupo === 'Direcção do Colégio' && r.registoOperacionalAnterior);
  assert.ok(second);
  assert.equal(String(second.registoOperacionalAnterior.id), snapshotId);
  assert.equal(h.db.profs.some(p => String(p.id) === snapshotId), false);
});

test('manage-users elimina apenas contas obsoletas e preserva legados, snapshots e restantes tabelas', async () => {
  const fnPath = path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts');
  const fnSource = fs.readFileSync(fnPath, 'utf8');
  const start = fnSource.indexOf('async function syncTeacherRoster(db:any,roster:any){');
  const end = fnSource.indexOf('Deno.serve(', start);
  assert.ok(start >= 0 && end > start, 'Função syncTeacherRoster não encontrada.');

  const code = fnSource.slice(start, end)
    .replace(/:any\[\]/g, '')
    .replace(/:any/g, '')
    .replace(/new Set<string>/g, 'new Set');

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

    const builder = {
      select() {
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
          const matching = rows.filter(row => filters.every(filter => filter(row)));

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

  assert.equal(result.removed, 1, 'Deve eliminar exactamente uma conta obsoleta.');
  assert.equal(result.failed.length, 0, 'Não devem existir falhas de sincronização.');

  assert.deepEqual(deletedAuthIds, ['auth-obsoleto'],
    'Apenas a conta Auth obsoleta pode ser eliminada.');

  const expectedRemaining = [
    'auth-operacional',
    'auth-legado',
    'auth-snapshot',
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

  assert.deepEqual(operations, [
    { table: 'teacher_permissions', ids: ['auth-obsoleto'] },
    { table: 'profiles', ids: ['auth-obsoleto'] },
    { table: 'users', ids: ['auth-obsoleto'] }
  ], 'As três eliminações devem atingir exclusivamente a conta obsoleta e respeitar a ordem esperada.');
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
    /const result\s*=\s*await syncTeacherRoster\(db,\s*row\.data\);/,
    'sync_teachers deve passar db e row.data a syncTeacherRoster.'
  );
});

test('a aba Lista dos Professores é substituída por Força de Trabalho com as 5 secções e 13 colunas do modelo', () => {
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
    /const cols=\['Nº de ordem','Nº de agente','Segurança Social','Nome','Categoria','Habilitações literárias','Especialidade','Instituição de formação','Instituição de formação média','Data de nascimento','Data de início de funções','Sexo','Observações'\]/,
    'As 13 colunas devem respeitar a ordem do modelo.');
  assert.match(view, /ed\('d',r\.nascimento/,
    'A data de nascimento deve ser editável.');
  assert.match(view, /ed\('d',r\.inicioFuncoes/,
    'A data de início de funções deve ser editável.');
  assert.match(view, /operacionalProfessorId/,
    'As alterações devem continuar ligadas ao registo operacional do docente.');
});
