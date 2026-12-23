'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('alunos e notas permanecem em cache até uma alteração concreta', () => {
  const app = read('js/app.js');
  assert.match(app, /if \(_memCache\.alunos\) \{/);
  assert.match(app, /if \(_memCache\.notas\) \{/);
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
