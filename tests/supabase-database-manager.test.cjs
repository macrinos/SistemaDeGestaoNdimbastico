const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'supabase-init.js'), 'utf8');
const startMarker = 'const _PROJECTS_KEY';
const endMarker = '// ══════════════════════════════════════════════════════════════════\n// CLIENTE SUPABASE E ADAPTADOR';
const start = source.indexOf(startMarker);
const end = source.indexOf(endMarker, start);
assert.ok(start >= 0 && end > start, 'O núcleo do registo multi-projecto deve existir em supabase-init.js');
const registrySource = source.slice(start, end);

class MemoryStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.has(String(key)) ? this.values.get(String(key)) : null; }
  setItem(key, value) { this.values.set(String(key), String(value)); }
  removeItem(key) { this.values.delete(String(key)); }
  key(index) { return Array.from(this.values.keys())[index] || null; }
  get length() { return this.values.size; }
}

function createHarness() {
  const localStorage = new MemoryStorage();
  const sessionStorage = new MemoryStorage();
  const document = { cookie: '' };
  const window = {
    supabase: {
      createClient() {
        return {
          rpc: async () => ({ data: 0, error: null }),
          auth: {
            getSession: async () => ({ data: { session: null }, error: null }),
            getUser: async () => ({ data: { user: null }, error: null }),
            stopAutoRefresh() {}
          },
          from() { return { select() { return { limit: async () => ({ error: null }) }; } }; },
          removeAllChannels() {}
        };
      }
    }
  };
  const setup = `
    const _CFG_KEY = 'sge_supabase_config';
    const _SCHOOL_KEY = 'sge_school_id';
    const _CFG_PREFIX = 'sge_cfg_school_';
    function _writeAllLayers(key, value) {
      localStorage.setItem(key, JSON.stringify(value));
      sessionStorage.setItem(key, JSON.stringify(value));
      document.cookie = key + '=' + encodeURIComponent(JSON.stringify(value));
    }
    function _readLayer() { return null; }
    function _schoolStorageKey(projectId) { return _CFG_PREFIX + projectId; }
    function _cfgValida(cfg) { return !!(cfg && cfg.supabaseUrl && cfg.supabaseAnonKey); }
    ${registrySource}
    _singleSchoolBoot();
  `;
  const context = {
    window, localStorage, sessionStorage, document, URL,
    atob: value => Buffer.from(value, 'base64').toString('binary'),
    Date, Number, String, Array, Object, Set, Map, JSON, RegExp, Error, Math
  };
  vm.createContext(context);
  vm.runInContext(setup, context);
  return context;
}

test('preserva a identidade e a IndexedDB da MCN', () => {
  const { window } = createHarness();
  assert.equal(window._SGE_ACTIVE_CFG.projectId, 'rqmkhnzuovpcgrsbbcdm');
  assert.equal(window._sgeIndexedDbName(), 'SGEv4_MCN_rqmkhnzuovpcgrsbbcdm');
  assert.equal(
    window._sgeProjectStorageKey('sge_sync_cursor_notas'),
    'sge_sync_cursor_notas_rqmkhnzuovpcgrsbbcdm'
  );
});

test('rejeita chaves secret/service_role e referências inconsistentes', () => {
  const { window } = createHarness();
  assert.throws(() => window.SGEProjectRegistry.register({
    label: 'Inválido',
    supabaseUrl: 'https://abcdefghijklmno.supabase.co',
    supabaseAnonKey: 'sb_secret_not-for-browser'
  }), /service_role|secret/i);

  const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
  assert.throws(() => window.SGEProjectRegistry.register({
    label: 'Inválido',
    supabaseUrl: 'https://abcdefghijklmno.supabase.co',
    supabaseAnonKey: 'header.' + payload + '.signature'
  }), /service_role/i);

  assert.throws(() => window.SGEProjectRegistry.register({
    label: 'Inválido',
    projectId: 'wrongref123',
    supabaseUrl: 'https://abcdefghijklmno.supabase.co',
    supabaseAnonKey: 'sb_publishable_test'
  }), /não corresponde/i);
});

test('exige validação SGE antes de permitir alternância', async () => {
  const { window, localStorage } = createHarness();
  const project = window.SGEProjectRegistry.register({
    label: 'Projecto de teste',
    supabaseUrl: 'https://abcdefghijklmno.supabase.co',
    supabaseAnonKey: 'sb_publishable_test'
  });

  assert.equal(project.status, 'unknown');
  assert.throws(() => window.SGEProjectRegistry.activate(project.projectId), /Valida primeiro/i);

  const validation = await window.SGEProjectRegistry.validate(project.projectId);
  assert.equal(validation.status, 'ready');
  assert.equal(validation.generation, 0);
  assert.equal(validation.validationLevel, 'rpc');

  window.SGEProjectRegistry.activate(project.projectId);
  assert.equal(window._SGE_ACTIVE_CFG.projectId, project.projectId);
  assert.equal(window._sgeIndexedDbName(), 'SGEv4_abcdefghijklmno');
  assert.equal(
    window._sgeProjectStorageKey('sge_sync_cursor_notas'),
    'sge_sync_cursor_notas_abcdefghijklmno'
  );

  const stored = JSON.parse(localStorage.getItem('sge_database_projects_v1'));
  assert.equal(stored.some(item => Object.prototype.hasOwnProperty.call(item, 'supabaseServiceRoleKey')), false);
});

test('regressa à MCN sem apagar os dados locais do projecto secundário', async () => {
  const { window, localStorage } = createHarness();
  const project = window.SGEProjectRegistry.register({
    label: 'Projecto secundário',
    supabaseUrl: 'https://abcdefghijklmno.supabase.co',
    supabaseAnonKey: 'sb_publishable_test'
  });
  await window.SGEProjectRegistry.validate(project.projectId);
  window.SGEProjectRegistry.activate(project.projectId);
  const cacheKey = window._sgeProjectStorageKey('sge_sync_cursor_notas');
  localStorage.setItem(cacheKey, '42');
  window.SGEProjectRegistry.activate('rqmkhnzuovpcgrsbbcdm');

  assert.equal(window._sgeIndexedDbName(), 'SGEv4_MCN_rqmkhnzuovpcgrsbbcdm');
  assert.ok(localStorage.getItem('sge_database_projects_v1'));
  assert.equal(window.SGEProjectRegistry.remove(project.projectId), true);
  assert.equal(localStorage.getItem(cacheKey), '42');
});

test('mantém o Control Plane central na MILCA mesmo quando a base activa muda', async () => {
  const { window } = createHarness();
  const project = window.SGEProjectRegistry.register({
    label: 'Base secundária',
    supabaseUrl: 'https://abcdefghijklmno.supabase.co',
    supabaseAnonKey: 'sb_publishable_test'
  });
  await window.SGEProjectRegistry.validate(project.projectId);
  window.SGEProjectRegistry.activate(project.projectId);

  const controlPlane = window.SGEProjectRegistry.getControlPlaneConfig();
  assert.equal(controlPlane.projectId, 'tdqjtzimvnusdopnmjrs');
  assert.equal(controlPlane.supabaseUrl, 'https://tdqjtzimvnusdopnmjrs.supabase.co');
  assert.ok(window.SGEProjectRegistry.list().some(item => item.projectId === controlPlane.projectId));
  assert.equal(window._SGE_ACTIVE_CFG.projectId, project.projectId);
});

test('preserva a ligação OAuth recém-autorizada e limpa a região ao mudar de conta', () => {
  const managerSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-manager.js'), 'utf8');
  const indexSource = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const swSource = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.match(indexSource, /js\/supabase-init\.js\?v=control-plane-milca-20261228-v2-retry-20270102/,
    'A alteração do registo multi-projecto deve invalidar a versão anterior em cache.');
  assert.match(indexSource, /js\/sge-database-manager\.js\?v=control-plane-milca-20261228-v2/,
    'A alteração do gestor deve invalidar a versão anterior em cache.');
  assert.match(swSource, /const SW_VERSION = '[^']+-control-plane-milca-20261228-v1-vip-target-session-refresh-v1';/,
    'A shell HTML em cache-first exige uma nova versão do Service Worker.');
  const callbackCapture = managerSource.indexOf("const callbackConnection = callbackParams.get('sge_supabase_connection')");
  const callbackCleanup = managerSource.indexOf("cleanUrl.searchParams.delete('sge_supabase_connection')");
  assert.ok(callbackCapture >= 0 && callbackCleanup > callbackCapture,
    'A ligação recém-autorizada deve ser capturada antes de limpar os parâmetros OAuth.');

  const connectionChange = managerSource.indexOf("selectedConnection = connectionSelect.value;");
  const organizationReset = managerSource.indexOf("selectedOrganization = '';", connectionChange);
  const regionReset = managerSource.indexOf("selectedRegion = '';", connectionChange);
  const organizationsReset = managerSource.indexOf("organizations = [];", connectionChange);
  assert.ok(connectionChange >= 0 && organizationReset > connectionChange &&
    regionReset > organizationReset && organizationsReset > regionReset,
    'Mudar de conta deve limpar organização, região e lista de organizações anteriores.');
});


test('abre a configuração VIP de bases novas sem permitir submissão antes das Edge Functions', () => {
  const managerSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-manager.js'), 'utf8');
  assert.match(managerSource, /function isSgeSchemaInstalled\\(managedProject\\)/);
  assert.match(managerSource, /function areSgeFunctionsInstalled\\(managedProject\\)/);
  assert.match(managerSource, /openSwitchPanel\\(project, root, functionsReady\\)/);
  assert.match(managerSource, /submit\\.disabled = !functionsReady/);
  assert.match(managerSource, /if \\(!functionsReady\\) \\{[\\s\\S]*?A senha não foi enviada/);
  assert.match(managerSource, /if \\(!isSgeInstallationComplete\\(managedProject\\)\\)/,
    'A validação final continua a exigir esquema e Edge Functions antes do provisionamento VIP.');
});


test('mostra progresso enquanto as Edge Functions são publicadas e consulta o estado do servidor', () => {
  const managerSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-manager.js'), 'utf8');
  assert.match(managerSource, /Pedido aceite\. A iniciar a publicação de manage-users e reset-system/);
  assert.match(managerSource, /const installRequest = provisionerCall\('install_functions'/);
  assert.match(managerSource, /while \(!settled\)/);
  assert.match(managerSource, /provisionerCall\('status'\)/);
  assert.match(managerSource, /Instalação das Edge Functions em curso:/);
  assert.match(managerSource, /progress\.done === true/);
});

test('publica Edge Functions como ficheiros multipart individuais, não como um ZIP opaco', () => {
  const provisionerSource = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'functions', 'sge-database-provisioner', 'index.ts'),
    'utf8'
  );
  const deployStart = provisionerSource.indexOf('async function deployPinnedFunction(');
  const deployEnd = provisionerSource.indexOf('async function installFunctions(', deployStart);
  assert.ok(deployStart >= 0 && deployEnd > deployStart,
    'O publicador de Edge Functions deve existir.');
  const deploySource = provisionerSource.slice(deployStart, deployEnd);
  assert.ok(!provisionerSource.includes('zipSync') && !provisionerSource.includes('application/zip'),
    'A Management API não deve receber um ZIP como se fosse um ficheiro-fonte.');
  assert.ok(deploySource.includes('form.append("file", new Blob([source], { type: "application/typescript" }), localName)'),
    'Cada ficheiro-fonte deve ser enviado individualmente com o seu nome.');
  assert.ok(deploySource.includes('form.append("metadata"'),
    'Os metadados devem ser enviados como parte multipart JSON.');
  assert.ok(deploySource.includes('entrypoint_path: "index.ts"'));
  assert.ok(deploySource.includes('import_map_path: "deno.json"'));
  assert.ok(deploySource.includes('verify_jwt: true'));
});

test('a alternância regista automaticamente projectos existentes através de uma ligação OAuth autorizada', () => {
  const managerSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-manager.js'), 'utf8');
  assert.match(managerSource, /async function ensureManagedProject/);
  assert.match(managerSource, /provisionerCall\('list_existing_projects'/);
  assert.match(managerSource, /provisionerCall\('register_existing_project'/);
  assert.match(managerSource, /provisionerCall\('verify_manual_schema'/);
  assert.match(managerSource, /provisionerCall\('install_functions'/);
  assert.match(managerSource, /O Control Plane MILCA ainda não tem OAuth configurado/);
});


test('substitui uma sessão antiga do destino pela sessão do Administrador VIP fornecida', () => {
  const registrySource = fs.readFileSync(path.join(__dirname, '..', 'js', 'supabase-init.js'), 'utf8');
  const managerSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-database-manager.js'), 'utf8');
  assert.match(registrySource, /validate: async \(projectId, credentials\) =>/);
  const signInAt = registrySource.indexOf('probe.auth.signInWithPassword({ email, password })');
  const sessionAt = registrySource.indexOf('const sessionResult = await probe.auth.getSession();', signInAt);
  assert.ok(signInAt >= 0 && sessionAt > signInAt,
    'A autenticação VIP nova deve substituir a sessão guardada antes da validação de identidade.');
  assert.match(registrySource, /email !== 'macrinondimba@gmail\.com'/);
  assert.match(managerSource, /SGEProjectRegistry\.validate\(project\.projectId, credentials \|\| null\)/);
  assert.ok(managerSource.indexOf('SGEProjectRegistry.validate(project.projectId, credentials || null)') <
    managerSource.indexOf("if (credentials) credentials.password = '';"),
    'A palavra-passe só deve ser limpa depois da autenticação no projecto de destino.');
});
