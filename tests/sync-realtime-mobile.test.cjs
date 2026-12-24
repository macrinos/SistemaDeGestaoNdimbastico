'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Realtime regista o listener antes de abrir o canal', () => {
  const source = read('js/supabase-init.js');
  const register = source.indexOf('entry.listeners.set(listenId');
  const connect = source.indexOf('entry.connect();', register);
  assert.ok(register >= 0 && connect > register, 'o listener tem de existir antes de _connect()');
  assert.match(source, /entry\.connect = _connect/);
});

test('falha de leitura remota não é convertida em colecção vazia', () => {
  const source = read('js/sge-sync.js');
  assert.match(source, /Não foi possível carregar/);
  assert.match(source, /remoteTs > localTs/);
  assert.match(source, /if \(local\._syncPending\) continue/);
  assert.doesNotMatch(source, /catch\(e\)\s*\{\s*console\.warn\('\[SGE-SYNC\] Erro ao buscar',[\s\S]*?return \{ docs: \[\] \}/);
});

test('mobile disponibiliza sincronização manual através do serviço central', () => {
  const source = read('js/mobile.js');
  assert.match(source, /sge-mobile-sync-btn/);
  assert.match(source, /service\.sincronizarTudo\(\{ silent: true, pendingOnly: true \}\)/);
  assert.match(source, /service\.flushPendentes\(false\)/);
  assert.match(source, /result\.offline \|\| result\.blocked \|\| result\.error/);
});

test('módulo de professores não tenta publicar uma lista local vazia', () => {
  const source = read('Sistema_Gestao_Professores (11).html');
  assert.match(source, /if\(!Array\.isArray\(DB\.profs\)\|\|DB\.profs\.length===0\)/);
  assert.match(source, /Nenhum dado foi enviado nem apagado/);
});

test('migration activa Realtime apenas nas tabelas operacionais previstas', () => {
  const source = read('supabase/migrations/20261220103052_enable_sge_realtime_publication.sql');
  for (const table of ['alunos', 'notas', 'users', 'cfg', 'config']) assert.ok(source.includes(table));
  assert.match(source, /pg_publication_tables/);
});

test('arranque do sistema principal é Local-First e não sincroniza automaticamente', () => {
  const source = read('js/sge-sync.js');
  const startAt = source.indexOf('async function _arrancar()');
  const queueAt = source.indexOf('// FILA OFFLINE', startAt);
  const start = source.slice(startAt, queueAt > startAt ? queueAt : startAt + 1800);
  assert.ok(start.includes('Modo Local-First'));
  assert.equal(start.includes('sincronizacaoInicial('), false);
  assert.equal(start.includes('sincronizarTudo('), false);
  assert.equal(start.includes('_iniciarTodosListeners('), false);
  assert.ok(source.includes('Ligação restaurada. Os dados locais permanecem intactos'));
});

test('Gestão de Professores só consulta o roster após clique explícito em Sync', () => {
  const source = read('Sistema_Gestao_Professores (11).html');
  const start = source.slice(source.indexOf('async function start(){'), source.indexOf(' const syncButton=btn();'));
  assert.equal(start.includes('refreshRemote('), false);
  assert.equal(start.includes('get_teacher_roster'), false);
  assert.equal(start.includes('client.from('), false);
  assert.equal(source.includes("addEventListener('focus'"), false);
  assert.equal(source.includes("addEventListener('visibilitychange'"), false);
  assert.equal(source.includes("addEventListener('online'"), false);
  assert.ok(source.includes('await refreshRemote({manual:true})'));
  assert.ok(source.includes('function autoSyncEnabled(){return false;}'));
});

test('ordem persistente da Lista dos Alunos é reutilizada em documentos', () => {
  const app = read('js/app.js');
  assert.ok(app.includes('window.sgeOrdenarAlunosPorLista=function'));
  assert.ok(read('js/certificados.js').includes('sgeOrdenarAlunosPorLista'));
  assert.ok(read('js/print-templates-78.js').includes('sgeOrdenarAlunosPorLista'));
  assert.ok(read('js/sge-perf2.js').includes('sgeOrdenarAlunosPorLista'));
});

test('falha ou execução ignorada na reconciliação inicial impede falso sucesso no Sync mobile', () => {
  const sync = read('js/sge-sync.js');
  const mobile = read('js/mobile.js');
  const start = sync.indexOf('async function sincronizacaoInicial(options = {})');
  const end = sync.indexOf('// HELPERS DE PERMISSÕES', start);
  assert.ok(start >= 0 && end > start, 'a função de reconciliação inicial deve ser localizada');
  const initial = sync.slice(start, end);
  assert.match(initial, /return \{ ok: false, skipped: true, reason: 'offline-or-unavailable' \}/);
  assert.match(initial, /return \{ ok: false, skipped: true, reason: 'sync-in-progress' \}/);
  assert.match(initial, /if \(!\(options && \(options\.manual \|\| options\.force\)\) && agora - _ultimaSyncCompleta/);
  assert.match(initial, /return \{ ok: true, recebidos: novosTotal \}/);
  assert.match(initial, /catch\(e\)\s*\{[\s\S]*?throw e;\s*\} finally/);
  assert.match(mobile, /let initial = await service\.sincronizarAgora\(\{ manual: true \}\s*\)/);
  assert.match(mobile, /initial && initial\.ok === true && initial\.requiresBootstrap/);
  assert.match(mobile, /service\.sincronizarAgora\(\{ manual: true, force: true \}\)/);
  assert.match(mobile, /initial\.requiresBootstrap\)\s*\{/);
});


test('avisos de ligação desaparecem e mobile mantém apenas indicador discreto', () => {
  const auth = read('js/sge-auth.js');
  const mobile = read('js/mobile.js');
  assert.match(auth, /connectionStatusTimer = setTimeout\(\(\) => \{ if \(el && el\.isConnected\) el\.style\.display = 'none'; \}, 5200\)/);
  assert.match(auth, /sge-connection-status-close/);
  assert.match(auth, /Fechar aviso de ligação/);
  assert.match(mobile, /sge-mob-network-indicator/);
  assert.match(mobile, /data-state="offline"/);
});

test('Sync manual guarda o roster de professores para utilização offline', () => {
  const app = read('js/app.js');
  const mobile = read('js/mobile.js');
  assert.match(app, /localStorage\.setItem\('rh_prof_v2_rqmkhnzuovpcgrsbbcdm', JSON\.stringify\(roster\)\)/);
  assert.match(app, /await _sgeGetTeacherRoster\(true\)/);
  assert.match(app, /window\.sgeCacheTeacherRosterOffline = function\(\)/);
  assert.match(mobile, /window\.sgeCacheTeacherRosterOffline\(\)/);
});

test('arranque do sistema não espera por uma leitura remota de cfg/main', () => {
  const app = read('js/app.js');
  assert.doesNotMatch(app, /getDoc\(doc\(db, 'cfg', 'main'\)\)/);
  assert.match(app, /Local-First: iniciar imediatamente a interface e os listeners locais/);
});

test('botão Sync desktop apresenta uma acção explícita em larguras compactas', () => {
  const topbar = read('js/sge-topbar.js');
  const css = read('css/styles.css');
  assert.match(topbar, /syncLabel\.textContent = '☁️ Sync'/);
  assert.match(topbar, /Sincronizar dados — estado actual:/);
  assert.match(css, /tb-sync-pill \{width:auto;min-width:72px/);
});


test('sync inicial não referencia contadores de colecções que não descarrega', () => {
  const source = read('js/sge-sync.js');
  const start = source.indexOf('async function sincronizacaoInicial(options = {})');
  const end = source.indexOf('// HELPERS DE PERMISSÕES', start);
  const body = source.slice(start, end);
  assert.match(body, /const nCom = 0, nConv = 0, nMsgs = 0/);
  assert.match(body, /const novosTotal = nAlunos \+ nNotas \+ nUsers \+ nCom \+ nConv \+ nMsgs/);
});

test('notificações toast têm fecho manual e remoção automática', () => {
  const app = read('js/app.js');
  const start = app.indexOf('function toast(msg, type, dur)');
  const end = app.indexOf('function openMo', start);
  const body = app.slice(start, end);
  assert.match(body, /className = 'toast-close'/);
  assert.match(body, /addEventListener\('click', removeToast\)/);
  assert.match(body, /removalTimer = setTimeout\(removeToast, dur\)/);
});

test('cursor incremental valida a cache apenas uma vez por utilizador e ano', () => {
  const source = read('js/sge-sync.js');
  assert.ok(source.includes('async function _syncCacheNeedsBootstrap(client, ano)'));
  assert.ok(source.includes(".select('id')"));
  assert.ok(source.includes(".order('id', { ascending: true })"));
  assert.ok(source.includes('request.range(from, from + 499)'));
  assert.ok(source.includes('!localIds.has(String(row.id))'));
  assert.ok(source.includes('_syncCacheVerificationKey(cursorKey, anoActivo)'));
  assert.ok(source.includes("localStorage.getItem(cacheVerificationKey) !== '1'"));
  assert.ok(source.includes("localStorage.setItem(cacheVerificationKey, '1')"));
  assert.ok(source.includes('localStorage.removeItem(cacheVerificationKey)'));
  assert.ok(source.includes('A reconstruir os dados a partir da base de dados'));
});
test('bootstrap mobile usa o ano lectivo remoto antes de filtrar alunos e notas', () => {
  const source = read('js/sge-sync.js');
  const start = source.indexOf('async function sincronizacaoInicial(options = {})');
  const end = source.indexOf('// HELPERS DE PERMISSÕES', start);
  const body = source.slice(start, end);
  const remoteConfig = body.indexOf("await client.from('cfg')");
  const cacheCheck = body.indexOf("_syncCacheNeedsBootstrap(client, anoActivo)");
  const bootstrapConfig = body.indexOf("const [cfgSnap, configSnap] = await Promise.all");
  const operationalFetch = body.indexOf("const [alunosSnap, notasSnap, usersSnap] = await Promise.all");
  assert.ok(remoteConfig >= 0 && cacheCheck > remoteConfig && bootstrapConfig > cacheCheck && operationalFetch > bootstrapConfig,
    'o ano remoto deve ser conhecido antes de validar o cursor e consultar alunos/notas');
  assert.match(body, /const anoActivo = String\(remoteYear/);
  assert.match(body, /const ano = String\(remoteYear/);
});

test('cache de professores pré-indexa disciplinas por classe e turma no arranque', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function _sgeRestrictTeacherLocalCache()');
  const end = app.indexOf('async function iniciarSessaoUI(user)', start);
  assert.ok(start >= 0 && end > start, 'rotina de restrição da cache encontrada');
  const scope = app.slice(start, end);
  assert.match(scope, /allowedDisciplinesByPair=new Map\(\)/);
  assert.match(scope, /allowedDisciplinesByPair\.get\(pair\)\.add\(_sgeCanonicalDisc\(x\.disciplina\)\)/);
  assert.doesNotMatch(scope, /assignments\.some\(/);
  const session = app.slice(end, app.indexOf('window._sgeStartSession', end));
  assert.match(session, /await _sgeRestrictTeacherLocalCache\(\)/);
});

test('o cursor incremental não salta eventos quando atinge o limite de 50.000', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('async function _applySyncChangeLog(');
  const end = sync.indexOf('async function _persistQueueItem(', start);
  assert.ok(start >= 0 && end > start, 'rotina incremental encontrada');
  const body = sync.slice(start, end);
  assert.match(body, /let fullyDrained = watermark <= cursorInicial/);
  assert.match(body, /if \(page\.length < 500\) \{\s*fullyDrained = true;\s*break;/);
  assert.match(body, /if \(total >= 50000\) break/);
  assert.ok(body.indexOf('if (seq > cursorMax) cursorMax = seq;') < body.indexOf('if (!event.record_id || !event.table_name) continue;'),
    'o cursor também avança sobre metadados inválidos já lidos');
  assert.match(body, /if \(fullyDrained\) cursorMax = Math\.max\(cursorMax, watermark\)/);
  assert.match(body, /const hasMore = !fullyDrained/);
  assert.match(body, /return \{ ok: true, recebidos: total, aplicados, cursor: cursorMax, hasMore \}/);
  assert.match(sync, /delta\.hasMore[\s\S]*reason: 'change-log-backlog'/);
  assert.match(read('js/app.js'), /change-log-backlog[\s\S]*pressione ☁️ Sync novamente/);
  assert.match(read('js/mobile.js'), /change-log-backlog[\s\S]*pressione Sync novamente/);
});


test('Realtime aplica eventos nas caches dos listeners sem reler colecções em cada alteração', () => {
  const source = read('js/supabase-init.js');
  const start = source.indexOf('async function _notifyAll(eventType, newRow, oldRow)');
  const end = source.indexOf('function _connect()', start);
  assert.ok(start >= 0 && end > start, 'dispatcher Realtime encontrado');
  const dispatcher = source.slice(start, end);
  assert.doesNotMatch(dispatcher, /getDocs\(ref\)/);
  assert.match(dispatcher, /listener\.pendingEvents\.push/);
  assert.match(source, /listener\.rows = new Map\(/);
  assert.match(source, /_applyRealtimeEvent\(listener, eventType, newRow, oldRow\)/);
});

test('Realtime distingue inserção, actualização, saída de filtro e eliminação usando a cache', () => {
  const source = read('js/supabase-init.js');
  const start = source.indexOf('async function _applyRealtimeEvent(');
  const end = source.indexOf('async function _notifyAll(', start);
  assert.ok(start >= 0 && end > start, 'aplicador incremental encontrado');
  const body = source.slice(start, end);
  assert.match(body, /type: previous \? 'modified' : 'added'/);
  assert.match(body, /type: 'removed'/);
  assert.match(body, /listener\.rows\.delete\(id\)/);
  assert.match(body, /_rowMatchesListener\(newRow, listener\.ref\)/);
});

test('Realtime preserva semântica de queries ordenadas/limitadas e eventos durante fetch inicial', () => {
  const source = read('js/supabase-init.js');
  assert.match(source, /if \(listener\.ref\.limitN \|\| listener\.ref\.orderByField\)/);
  assert.match(source, /Registar antes da leitura inicial/);
  assert.match(source, /const pending = listener\.pendingEvents\.splice\(0\)/);
  assert.match(source, /listener\.ready = true/);
});


test('Realtime serializa refreshes por listener para impedir snapshots fora de ordem', () => {
  const source = read('js/supabase-init.js');
  assert.match(source, /eventQueue: Promise\.resolve\(\)/);
  assert.match(source, /listener\.eventQueue = listener\.eventQueue[\s\S]*?\.then\(\(\) => _applyRealtimeEvent\(listener, eventType, newRow, oldRow\)\)/);
  assert.match(source, /await listener\.eventQueue/);
});


test('Realtime refresh em queries ordenadas preserva a ordem e emite diferenças reais', () => {
  const source = read('js/supabase-init.js');
  const start = source.indexOf('async function _refreshRealtimeListener(');
  const end = source.indexOf('async function _applyRealtimeEvent(', start);
  const body = source.slice(start, end);
  assert.match(source, /function _makeRealtimeSnapshot\(rows, changes, ref\)/);
  assert.match(source, /ref && ref\.orderByField\s*\?\s*\[\.\.\.rows\]/);
  assert.match(body, /type: 'added'/);
  assert.match(body, /type: 'modified'/);
  assert.match(body, /type: 'removed'/);
  assert.match(body, /if \(!nextRows\.has\(id\)\)/);
  assert.match(body, /_makeRealtimeSnapshot\(rows, changes, listener\.ref\)/);
});
