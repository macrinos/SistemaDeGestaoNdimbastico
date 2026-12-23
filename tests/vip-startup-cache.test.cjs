'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('alunos e notas permanecem em cache até uma alteração concreta', () => {
  const app = read('js/app.js');
  assert.match(app, /if \(_memCache\.alunos && _memCache\._anoAlunos === _anoActivo\)/);
  assert.match(app, /if \(_memCache\.notas && _memCache\._anoNotas === String\(_anoActivo \|\| ''\)\)/);
  assert.doesNotMatch(app, /Date\.now\(\) - _memCache\._tsNotas\) < 1000/);
  assert.doesNotMatch(app, /Date\.now\(\) - _memCache\._tsAlunos\) < _CACHE_TTL/);
  assert.match(app, /_sgeActualizarCacheRegisto\(store, preparado\)/);
  assert.match(app, /_sgeRemoverCacheRegisto\(store, anterior/);
});

test('comparação de turmas usa arrays em cache e mapa indexado de notas', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function loadDashboardComparacaoTurmas()');
  const end = app.indexOf('// ═══════════════════════════════════════════════════════════════════════════\n// INIT NOVOS MÓDULOS', start);
  const scope = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /getAllAlunosAno\(\)/);
  assert.match(scope, /getAllNotasAno\(\)/);
  assert.match(scope, /_buildNotasMap\(notas\)/);
  assert.match(scope, /getN_map\(notasMap/);
  assert.doesNotMatch(scope, /getN\(notas/);
  assert.match(scope, /_sgeDashboardComparacaoCacheKey === cacheKey/);
});

test('dashboard reutiliza a cache de notas em vez de voltar à IndexedDB', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function loadDash()');
  const end = app.indexOf('function sv_inner', start);
  const scope = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /const notas = await getAllNotasAno\(\)/);
  assert.doesNotMatch(scope, /dbByIdx\('notas'/);
  assert.match(scope, /loadDashboardComparacaoTurmas\(\)/);
});

test('dashboard e notificações partilham uma única leitura recente do histórico', () => {
  const app = read('js/app.js');
  assert.match(app, /store\.index\('timestamp'\)\.openCursor\(null, 'prev'\)/);
  assert.match(app, /ownLogins >= 2 && rows\.length >= 30/);
  const dash = app.slice(app.indexOf('async function renderDashNotifications()'), app.indexOf('function destroyChart', app.indexOf('async function renderDashNotifications()')));
  const notifications = app.slice(app.indexOf('async function verificarNotificacoes()'), app.indexOf('function iniciarVerificacaoNotificacoes', app.indexOf('async function verificarNotificacoes()')));
  assert.match(dash, /_sgeGetAdminHistoryWindow\(\)/);
  assert.match(notifications, /_sgeGetAdminHistoryWindow\(\)/);
  assert.doesNotMatch(dash, /dbAll\('historico'\)/);
  assert.doesNotMatch(notifications, /dbAll\('historico'\)/);
  assert.match(app, /window\._sgeInvalidateAdminHistoryWindow = function/);
});

test('estatísticas dos professores só são recalculadas quando a cache do roster muda', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function _sgeLoadTeacherDashboardStats');
  const end = app.indexOf('async function loadMP()', start);
  const scope = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /if \(!force && !_sgeTeacherDashboardStatsDirty\) return/);
  assert.match(scope, /rosterRaw !== _sgeTeacherDashboardStatsSourceRaw/);
  assert.match(scope, /&&_sgeTeacherDashboardStatsDirty/);
  assert.doesNotMatch(scope, /window\.addEventListener\('focus',[\s\S]*?_sgeTeacherRosterCache=null/);
});

test('regresso à janela não volta a renderizar automaticamente a aba activa', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('function _iniciarVisibilityHandler()');
  const end = sync.indexOf('// Recepção leve de notas', start);
  const scope = sync.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(scope, /_recarregarTabAtiva/);
});

test('arranque Local-First não inicia sincronização completa nem descarrega colecções', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('async function _arrancar()');
  const end = sync.indexOf('// ════════════════════════════════════════════════════════════════\n  // FILA OFFLINE PERSISTIDA', start);
  const scope = sync.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /_iniciarListenerNotasImportadas\(\)/);
  assert.match(scope, /sincronizarNotasImportadas\(\{ startup: true \}\)/);
  assert.doesNotMatch(scope, /_iniciarTodosListeners\(\)/);
  assert.doesNotMatch(scope, /sincronizacaoInicial\(/);
});

test('Realtime aplica apenas a nota alterada e mantém o merge de campos pendentes', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('function _iniciarListenerNotasImportadas()');
  const end = sync.indexOf('// ════════════════════════════════════════════════════════════════\n  // ARRANQUE', start);
  const scope = sync.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /table: 'notas'/);
  assert.match(scope, /const id = row && row\.id/);
  assert.match(scope, /pendingFields\.forEach/);
  assert.match(scope, /_dbPut\('notas'/);
  assert.doesNotMatch(scope, /select\('\*'\)/);
});

test('Mini-Pauta, Pauta Trimestral e Boletim reutilizam dados em cache e mapa de notas', () => {
  const app = read('js/app.js');
  for (const [name, startMarker] of [
    ['Mini-Pauta', 'async function loadMP()'],
    ['Pauta Trimestral', 'async function loadPT()'],
    ['Boletim', 'async function loadBol(){']
  ]) {
    const start = app.indexOf(startMarker);
    const candidates = [app.indexOf('\nasync function ', start + startMarker.length), app.indexOf('\nfunction ', start + startMarker.length)].filter(x => x >= 0);
    const end = candidates.length ? Math.min(...candidates) : app.length;
    const scope = app.slice(start, end);
    assert.ok(start >= 0 && end > start, name + ' encontrada');
    assert.match(scope, /getAllNotasAno\(\)/, name + ' usa cache de notas');
    assert.match(scope, /_buildNotasMap\(notas\)/, name + ' cria mapa de notas');
    assert.match(scope, /getN_map\(notasMap/, name + ' usa lookup indexado');
  }
});

test('Cartões, Boletins, Termos e Estatística reutilizam a cache de alunos', () => {
  const app = read('js/app.js');
  for (const [name, startMarker] of [
    ['Cartões', 'async function loadCart(){'],
    ['Boletim', 'async function loadBol(){'],
    ['Termos', 'async function loadTermos(){'],
    ['Estatística', 'async function loadEst(){']
  ]) {
    const start = app.indexOf(startMarker);
    const candidates = [app.indexOf('\nasync function ', start + startMarker.length), app.indexOf('\nfunction ', start + startMarker.length)].filter(x => x >= 0);
    const end = candidates.length ? Math.min(...candidates) : app.length;
    const scope = app.slice(start, end);
    assert.ok(start >= 0 && end > start, name + ' encontrada');
    assert.match(scope, /getAllAlunosAno\(\)/, name + ' usa cache de alunos');
    assert.doesNotMatch(scope, /dbByIdx\('alunos','ano',S\.ano\)/, name + ' não relê directamente a IndexedDB');
  }
});

test('Histórico Escolar guarda histórico por utilizador/aluno e só o invalida após Sync', () => {
  const history = read('js/academic-history.js');
  const app = read('js/app.js');
  assert.match(history, /studentHistoryMemoryCache=new Map\(\)/);
  assert.match(history, /window\.dbGet\('cfg',context\.key\)/);
  assert.match(history, /window\.dbPutRemote\('cfg'/);
  assert.match(history, /syncGeneration:context\.generation/);
  assert.match(history, /navigator\.onLine===false/);
  assert.match(history, /getStudentHistory\(student\.id,\{force:true\}\)/);
  assert.match(history, /getStudentHistory\(studentId,\{force:true\}\)/);
  assert.match(app, /sge:academic-history:sync-generation:/);
});

test('alterações locais e remotas actualizam a cache sem a reconstruir integralmente', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  assert.match(app, /_sgeDadosRevision\[store\]\+\+/);
  assert.match(app, /window\._sgeActualizarCacheRegisto\(store, obj\)/);
  assert.match(sync, /_dbPut\('notas'/);
  assert.doesNotMatch(sync, /for \(const store of alteradas\) _invalidarCache/);
  assert.doesNotMatch(sync, /_invalidarCache\('notas'\)/);
});


test('cache de alunos e notas é isolada por ano lectivo', () => {
  const app = read('js/app.js');
  assert.match(app, /_anoAlunos: null/);
  assert.match(app, /_anoNotas: null/);
  assert.match(app, /_memCache\._anoAlunos === _anoActivo/);
  assert.match(app, /_memCache\._anoNotas === String\(_anoActivo \|\| ''\)/);
  assert.match(app, /_memCache\._anoAlunos = _anoActivo/);
  assert.match(app, /_memCache\._anoNotas = String\(_anoActivo \|\| ''\)/);
});

test('actualização de registo move-o entre caches de anos sem o manter no ano antigo', () => {
  const app = read('js/app.js');
  const start = app.indexOf('function _sgeActualizarCacheRegisto(store, record)');
  const end = app.indexOf('window._sgeRemoverCacheRegisto = _sgeRemoverCacheRegisto;', start);
  const scope = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /actualizarArray\(cache\.rows, cacheYear === ano\)/);
  assert.match(scope, /actualizarArray\(_memCache\[memKey\], !cachedYear \|\| ano === cachedYear\)/);
  assert.match(scope, /for \(const cache of _sgeAnoLectivoCache\.values\(\)\)/);
});

test('histórico administrativo invalida a cache depois de persistir novos registos', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function _flushLogQueue()');
  const end = app.indexOf('function logAction(', start);
  const scope = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(scope, /let persisted = false/);
  assert.match(scope, /persisted = true/);
  assert.match(scope, /if \(persisted && typeof window\._sgeInvalidateAdminHistoryWindow/);
});


test('bases IndexedDB existentes recebem o índice timestamp sem recriar o histórico', () => {
  const app = read('js/app.js');
  assert.match(app, /if \(!h\.indexNames\.contains\('timestamp'\)\) h\.createIndex\('timestamp','timestamp'\)/);
  assert.match(app, /hasTimestampIndex:/);
  assert.match(app, /!info\.hasTimestampIndex/);
  assert.match(app, /Math\.max\(11, info\.version/);
  assert.match(app, /indexNames\.contains\('timestamp'\)/);
});

test('cursor do histórico tem limite máximo quando não encontra dois logins', () => {
  const app = read('js/app.js');
  assert.match(app, /rows\.length >= 2000/);
});

test('alterações no Histórico Escolar invalidam apenas a geração da cache do utilizador', () => {
  const history = read('js/academic-history.js');
  assert.match(history, /function invalidateStudentHistoryCacheForCurrentUser\(\)/);
  assert.match(history, /name==='commit_academic_history_import_ready_rows'/);
  assert.match(history, /name==='save_manual_academic_history_term'/);
  assert.match(history, /studentHistoryMemoryCache\.clear\(\)/);
});
