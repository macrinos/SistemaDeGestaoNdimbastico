const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const init = fs.readFileSync(require.resolve('../js/supabase-init.js'), 'utf8');
const auth = fs.readFileSync(require.resolve('../js/sge-auth.js'), 'utf8');
const sync = fs.readFileSync(require.resolve('../js/sge-sync.js'), 'utf8');

test('a confirmação da base global tem timeout e aborta o pedido pendurado', () => {
  assert.match(init, /new AbortController\(\)/);
  assert.match(init, /\}, tempoLimiteMs \|\| 4500\)/);
  assert.match(init, /signal: controller\.signal/);
  const fetchStart = init.indexOf('async function _fetchGlobalActiveConfig(tempoLimiteMs)');
  const fetchEnd = init.indexOf('\nasync function _singleSchoolBoot()', fetchStart);
  const fetchConfig = init.slice(fetchStart, fetchEnd);
  assert.match(fetchConfig, /clearTimeout\(timeoutId\)/);
  assert.doesNotMatch(fetchConfig, /clearTimeout\(timeout\)/);
});

test('falha transitória usa configuração guardada mesmo quando navigator indica online', () => {
  const start = init.indexOf('async function _singleSchoolBoot()');
  const end = init.indexOf('\nfunction _activeProjectId()', start);
  const boot = init.slice(start, end);
  assert.match(boot, /const transient = navigator\.onLine === false/);
  assert.match(boot, /error\.name === 'TimeoutError'/);
  assert.match(boot, /tempo limite/);
  assert.match(boot, /const cached = JSON\.parse\(localStorage\.getItem\(_GLOBAL_ACTIVE_CONFIG_CACHE_KEY\)/);
  assert.doesNotMatch(boot, /if \(navigator\.onLine !== false\)/);
  assert.match(boot, /_SGE_GLOBAL_DB_UNVERIFIED = true/);
});

test('arranque local não fica bloqueado só porque a configuração global não foi confirmada', () => {
  assert.doesNotMatch(init, /if \(window\._SGE_GLOBAL_DB_UNVERIFIED && navigator\.onLine !== false\)/);
  assert.match(init, /O Sync verifica _SGE_GLOBAL_DB_UNVERIFIED e bloqueia o remoto/);
});

test('sessão usa perfil local quando a configuração global não pode ser confirmada', () => {
  const start = auth.indexOf('async function enterWithSession(session, entryGeneration)');
  const end = auth.indexOf('\n  async function signIn()', start);
  const entry = auth.slice(start, end);
  assert.ok(entry.indexOf('if (window._SGE_GLOBAL_DB_UNVERIFIED)') < entry.indexOf('client.auth.getUser()'));
  assert.match(entry, /return enterOfflineSession\(session, cached, entryGeneration\)/);
});

test('a autenticação tem watchdog independente da inicialização Supabase', () => {
  assert.match(auth, /supabaseBootWatchdog = setTimeout/);
  assert.match(auth, /\}, 30000\)/);
  assert.match(auth, /window\._SGE_GLOBAL_DB_UNVERIFIED = true/);
  assert.match(auth, /!window\._SGE_GLOBAL_DB_UNVERIFIED/);
  assert.match(sync, /if \(window\._SGE_GLOBAL_DB_UNVERIFIED\)/);
  assert.match(sync, /sincronização permanece bloqueada/);
});

test('HTML e Service Worker publicam a correcção de arranque Offline', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const sw = fs.readFileSync(require.resolve('../sw.js'), 'utf8');
  assert.match(html, /supabase-init\.js\?v=control-plane-milca-20261228-v2-retry-20270102/);
  assert.match(sw, /offline-boot-fallback-v1-20261228/);
});

test('HTML publica versões coerentes para IndexedDB init e app', () => {
  const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const init = html.indexOf('js/supabase-init.js?v=control-plane-milca-20261228-v2-retry-20270102');
  const app = html.indexOf('js/app.js?v=teacher-freeze-fix-v1-20270102');
  assert.ok(init >= 0, 'supabase-init.js deve usar a versão cache-bust');
  assert.ok(app > init, 'app.js deve carregar depois do init e usar a mesma versão de correcção');
  assert.match(fs.readFileSync(require.resolve('../sw.js'), 'utf8'), /indexeddb-name-api-v1-20261228/);
});

test('login usa credenciais offline quando a configuração global não foi confirmada', () => {
  const auth = fs.readFileSync(require.resolve('../js/sge-auth.js'), 'utf8');
  const start = auth.indexOf('async function signIn()');
  const end = auth.indexOf('async function forgotPassword()', start);
  const signIn = auth.slice(start, end);
  assert.match(signIn, /window\._SGE_GLOBAL_DB_UNVERIFIED \|\| !navigator\.onLine/);
  assert.ok(signIn.indexOf('enterWithOfflineCredentials(email, password)') < signIn.indexOf('client.auth.signInWithPassword'));
  assert.match(signIn, /base de dados activa ainda não foi confirmada/);
  assert.match(signIn, /window\._SGE_GLOBAL_DB_UNVERIFIED \|\| !navigator\.onLine/);
  assert.match(auth, /async function verifyOfflineCredential\(email, password\)/);
  assert.match(auth, /function readOfflineProfile\(userId\)/);
  assert.match(auth, /cached\.profile\.status !== 'active'/);
  assert.match(auth, /window\.__SGE_ACCESS_REVOKED === true/);
});


test('o login só mostra a aplicação depois de concluir a restrição da cache docente', () => {
  const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
  const start = app.indexOf('async function iniciarSessaoUI(user, authGeneration)');
  const end = app.indexOf('\nwindow._sgeStartSession', start);
  const startup = app.slice(start, end);
  const restriction = startup.indexOf('() => _sgeRestrictTeacherLocalCache()');
  const reveal = startup.indexOf("document.getElementById('login-screen').style.display = 'none'");
  assert.ok(restriction >= 0 && reveal > restriction, 'A cache deve ser protegida antes de mostrar a sessão.');
  assert.ok(startup.includes('protecção da cache local do professor'));
});

test('a quarentena docente tem limite de espera e falha de forma fechada sem repetir a operação bloqueada', () => {
  const start = auth.indexOf('Validação da autorização pedagógica antes de abrir a sessão');
  const end = auth.indexOf('if (typeof window._sgeStartSession', start);
  const block = auth.slice(start - 500, end);
  assert.ok(block.includes('await withTimeout('));
  assert.ok(block.includes('15000'));
  assert.ok(block.includes('Tempo limite ao proteger os dados locais'));
  assert.ok(block.includes('window.__SGE_ACCESS_REVOKED = true'));
  assert.ok(!block.includes('await revokeCurrentAccess'));
});

test('falha ao preparar a cache não deixa a sessão autenticada parcialmente aberta', () => {
  const start = auth.indexOf('try {\n      await window._sgeStartSession(user, entryGeneration);', auth.indexOf('async function enterWithSession'));
  const end = auth.indexOf('window.dispatchEvent(new CustomEvent(\'sge-login-ok\'', start);
  const block = auth.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(block.includes('catch (startupError)'));
  assert.ok(block.includes("signOut({ scope: 'local' })"));
  assert.ok(block.includes("failedMain.style.display = 'none'"));
});
