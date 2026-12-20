const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const section = (source, start, end) => {
  const a = source.indexOf(start);
  assert.notEqual(a, -1, `missing section start: ${start}`);
  const b = source.indexOf(end, a + start.length);
  assert.notEqual(b, -1, `missing section end: ${end}`);
  return source.slice(a, b);
};

test('automatic sync is disabled in both application and sync queue', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  assert.match(section(app, 'function _getAutoSyncInterval()', 'function _setAutoSyncInterval'), /return 0;/);
  assert.match(section(sync, 'function _getAutoSyncIntervalMs()', 'const _localWriteQueue'), /return 0;/);
});

test('login and app boot do not download remote school data or start realtime listeners', () => {
  const app = read('js/app.js');
  const listeners = section(app, 'function _iniciarListeners()', '// ── Listener em tempo real para alunos');
  assert.doesNotMatch(listeners, /_iniciarListenerHistoricoProfessores\(|_iniciarListenerNotasTempoReal\(|_iniciarListenerAlunosTempoReal\(|_iniciarListenerUsersTempoReal\(/);
  assert.doesNotMatch(app, /syncFromSupabase\(true,\s*\{\s*legacyHistoryOnly:\s*true\s*\}\)/);
  assert.doesNotMatch(section(app, 'async function init()', '// Após initSupabase, adicionar:'), /await carregarPermissoesDoSupabase\(\)/);
});

test('history and notifications do not run periodic polling', () => {
  const app = read('js/app.js');
  const history = section(app, 'function _iniciarListenerHistoricoProfessores()', 'async function _pollHistoricoProfessores');
  const notifications = section(app, 'function iniciarVerificacaoNotificacoes()', 'let _sgeFlashTitleTimer');
  assert.doesNotMatch(history, /setInterval\s*\(/);
  assert.doesNotMatch(notifications, /setInterval\s*\(/);
  assert.match(notifications, /_notifCheckTimer\s*=\s*null/);
});

test('mobile navigation has no permanent polling loop', () => {
  const mobile = read('js/mobile.js');
  assert.doesNotMatch(mobile, /setInterval\s*\(\s*_sync/);
  assert.match(mobile, /sge-mob-network-indicator\[data-state="offline"\][\s\S]*?#ef4444/);
  assert.match(mobile, /setTimeout\(_sync, 800\)/);
});

test('audit history is persisted locally and never retried to the server in background', () => {
  const app = read('js/app.js');
  const queue = section(app, 'async function _flushLogQueue()', 'function logAction');
  const manualSync = section(app, 'async function syncToSupabase(silent)', 'async function dbPutSafe');
  assert.match(queue, /await dbPut\('historico', entry\)/);
  assert.doesNotMatch(queue, /fbWrite\(|setTimeout\s*\(/);
  assert.match(manualSync, /await _flushLogQueue\(\)/);
});

test('service worker serves navigation from cache first and waits for approval to update', () => {
  const sw = read('sw.js');
  const html = read('index.html');
  assert.match(sw, /const SW_VERSION = 'sge-v6\.12-manual-sync-offline-notices-20261220'/);
  assert.match(sw, /caches\.match\(req, \{ ignoreSearch: true \}\)\.then\(function\(cachedPage\)/);
  assert.match(sw, /event\.data\.type === 'SKIP_WAITING'/);
  assert.match(sw, /if \(!self\.registration\.active\) return self\.skipWaiting\(\)/);
  assert.doesNotMatch(html, /reg\.update\(\)/);
  assert.match(html, /worker\.postMessage\(\{ type: 'SKIP_WAITING' \}\)/);
  assert.doesNotMatch(html, /addEventListener\('controllerchange',[\s\S]{0,180}window\.location\.reload\(\)/);
});

test('security validation and quota recovery do not schedule background network retries', () => {
  const sync = read('js/sge-sync.js');
  const app = read('js/app.js');
  const retry = section(sync, 'function _scheduleResetGenerationRetry()', '// Revalidar periodicamente a geração');
  assert.doesNotMatch(retry, /setTimeout\s*\(/);
  assert.doesNotMatch(section(app, 'function _marcarQuotaExcedida', '// ─── Forçar reconexão Supabase'), /setTimeout\s*\(/);
});

test('desktop manual Sync downloads remote data through the same explicit flow as mobile', () => {
  const app = read('js/app.js');
  const manualSync = section(app, 'async function syncToSupabase(silent)', 'async function dbPutSafe');
  assert.match(manualSync, /service\.sincronizarAgora\(\{ manual: true \}\)/);
  assert.match(manualSync, /service\.sincronizarTudo\(\{ silent: true \}\)/);
  assert.match(manualSync, /service\.flushPendentes\(true\)/);
  assert.doesNotMatch(manualSync, /syncFromSupabase\(true\)/);
});

test('offline state has no persistent text notice and quota warning is temporary', () => {
  const app = read('js/app.js');
  const status = section(app, 'function updateSBStatus(status)', '// SISTEMA DE SYNC ROBUSTO');
  assert.match(status, /if \(txt\) txt\.textContent = ''/);
  assert.doesNotMatch(status, /Offline · Local/);
  assert.match(status, /const syncNotice = document\.getElementById\('sync-status'\)/);
  assert.match(status, /if \(syncNotice\) syncNotice\.textContent = ''/);
  const mobile = read('js/mobile.js');
  assert.match(mobile, /sge-mob-network-indicator\[data-state="offline"\][\s\S]*?#ef4444/);
  assert.match(mobile, /'warning',5000\)/);
  const quota = section(app, 'function _marcarQuotaExcedida', '// ─── Forçar reconexão Supabase');
  assert.match(quota, /toast\([^;]*'warning', 5000\)/);
  assert.doesNotMatch(quota, /ss\.innerHTML/);
});

test('mobile service worker update waits for explicit approval', () => {
  const mobile = read('js/mobile.js');
  assert.doesNotMatch(mobile, /nw\.postMessage\(\{ type: 'SKIP_WAITING' \}\)/);
  assert.match(mobile, /confirmação de actualização é gerida pelo aviso explícito/);
});


test('abandoned-student Realtime listener is singleton and never polls while offline', () => {
  const app = read('js/app.js');
  const listener = section(app, '(function _initBloqueioDesistidos()', 'const btnPnImport');
  assert.match(listener, /window\.__sgeBloqueioDesistidosBooted/);
  assert.match(listener, /navigator\.onLine === false \|\| window\.__SGE_OFFLINE_MODE/);
  assert.doesNotMatch(listener, /setTimeout\(_iniciarListener/);
  assert.match(listener, /addEventListener\('supabase-ready', _iniciarListener\)/);
  assert.match(listener, /addEventListener\('online', _iniciarListener\)/);
  assert.match(listener, /listenerFailed = true/);

  const realtime = read('js/supabase-init.js');
  const mux = section(realtime, 'function _connect() {', '// A ligação só é iniciada depois');
  assert.match(mux, /navigator\.onLine === false \|\| window\.__SGE_OFFLINE_MODE === true/);
  assert.match(mux, /O estado offline não consome tentativas/);
  assert.match(realtime, /window\.addEventListener\('offline'/);
  assert.match(realtime, /window\.addEventListener\('online'/);
});

test('offline dashboard tolerates missing Chart.js without throwing', () => {
  const app = read('js/app.js');
  const charts = section(app, 'function renderDashCharts(alunos,notas)', '// ========== ALUNOS SEM TURMA ==========');
  assert.match(charts, /typeof Chart !== 'function'/);
  assert.match(charts, /return;/);
});

test('offline Council reads its local snapshot once and keeps official document validation blocked', () => {
  const app = read('js/app.js');
  const loader = section(app, 'async function _sgeCarregarDecisoesConselho', 'async function _sgeExigirDecisoesConselhoActualizadas');
  const validation = section(app, 'async function _sgeExigirDecisoesConselhoActualizadas', 'function _sgeHtmlCelulaNotaOficial');
  assert.match(loader, /if \(window\.__SGE_OFFLINE_MODE\)/);
  assert.match(loader, /if \(_sgeConselhoDecisoesPorAno\.has\(anoKey\)\) return/);
  assert.match(loader, /dbGet\('cfg','__cn_decisoes_'/);
  assert.match(validation, /if\(window\._sgeConselhoDecisoesErro===anoKey\)/);
});

test('dashboard uses only the locally cached teacher roster and does not recalculate comparison on every menu return', () => {
  const app = read('js/app.js');
  const roster = section(app, 'async function _sgeLoadTeacherRoster(force, localOnly)', 'async function _sgeGetOwnMiniPautaAssignments');
  assert.match(roster, /if\(localOnly\)/);
  assert.match(roster, /localStorage\.getItem\('rh_prof_v2_rqmkhnzuovpcgrsbbcdm'\)/);
  const stats = section(app, 'async function _sgeLoadTeacherDashboardStats()', 'window.addEventListener\(' + "'focus'" + ',function()');
  assert.match(stats, /_sgeLoadTeacherRoster\(false, true\)/);
  assert.doesNotMatch(stats, /_sgeLoadTeacherRoster\(true\)/);
  assert.doesNotMatch(app, /showTab = function\(tab\)[\s\S]{0,180}loadDashboardComparacaoTurmas/);
  assert.match(app, /setTimeout\(loadDashboardComparacaoTurmas, 600\)/);
});
