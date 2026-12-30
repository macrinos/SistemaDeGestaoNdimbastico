'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = file => fs.readFileSync(require.resolve('../' + file), 'utf8');
const auth = read('js/sge-auth.js');
const app = read('js/app.js');
const sync = read('js/sge-sync.js');
const html = read('index.html');

test('falha ou demora do Realtime não bloqueia a abertura de uma sessão já validada', () => {
  const start = auth.indexOf('function startAccessWatch(userId, user)');
  const end = auth.indexOf('const OFFLINE_CREDENTIAL_KEY', start);
  const watch = auth.slice(start, end);
  assert.match(watch, /return Promise\.resolve\(true\)/);
  assert.match(watch, /startAccessFallbackWatch\(id, user, 5000\)/);
  const failure = watch.slice(watch.indexOf("status === 'CHANNEL_ERROR'"));
  assert.match(failure, /fallback\(\)/);
  assert.doesNotMatch(failure, /revokeCurrentAccess/);
});

test('quando Realtime falha, as permissões continuam a ser revalidadas por REST', () => {
  const start = auth.indexOf('async function verifyAccessSnapshot');
  const end = auth.indexOf('function startAccessWatch', start);
  const fallback = auth.slice(start, end);
  assert.match(fallback, /from\('profiles'\)/);
  assert.match(fallback, /from\('teacher_permissions'\)/);
  assert.match(fallback, /Tempo limite ao revalidar/);
  assert.match(fallback, /Falhas de transporte não equivalem a revogação/);
  assert.match(fallback, /startAccessFallbackWatch\(userId, user, 60000\)/);
});

test('a sincronização manual drena automaticamente lotes incrementais restantes', () => {
  assert.match(app, /const maxLotes = 8/);
  assert.match(app, /while \(recebido && recebido\.partial && recebido\.reason === 'change-log-backlog'/);
  assert.match(app, /A receber alterações restantes/);
});

test('a sincronização repete apenas falhas transitórias e não contorna erros de autorização', () => {
  assert.match(app, /const isTransient = error =>/);
  assert.match(app, /\[0,408,425,429,500,502,503,504\]/);
  assert.match(app, /if \(code === '42501' \|\| status === 401 \|\| status === 403\) return false/);
  assert.match(app, /401\/403\/42501 e restantes erros/);
  assert.match(app, /const semPermissao = erros\.some/);
  assert.match(app, /Os dados continuam guardados neste dispositivo/);
});

test('o HTML força o browser a carregar os módulos corrigidos', () => {
  assert.match(html, /js\/app\.js\?v=auth-sync-reliability-v1-20261230/);
  assert.match(html, /js\/sge-auth\.js\?v=auth-realtime-fallback-v1-20261230/);
});

test('o serviço expõe os detalhes das falhas sem perder a contagem de operações', () => {
  assert.match(sync, /falhasDetalhe: result\.falhas/);
  assert.match(app, /Array\.isArray\(resultado\.falhasDetalhe\)/);
  assert.match(app, /const numeroFalhasEnvio = Number\(resultado && resultado\.falhas \|\| 0\)/);
});

test('a subscrição Realtime activa mantém também um heartbeat REST de permissões', () => {
  const start = auth.indexOf('function startAccessWatch(userId, user)');
  const end = auth.indexOf('const OFFLINE_CREDENTIAL_KEY', start);
  const watch = auth.slice(start, end);
  assert.match(watch, /startAccessFallbackWatch\(id, user, 60000\)/);
  assert.ok(watch.indexOf("status === 'SUBSCRIBED'") < watch.lastIndexOf('startAccessFallbackWatch(id, user, 60000)'));
});

test('a sincronização manual aguarda e repete quando outra sincronização já está em curso', () => {
  assert.match(app, /resultado\.reason === 'sync-in-progress'/);
  assert.match(app, /Outra sincronização está a terminar\. A aguardar/);
  assert.match(app, /tentativa < 5/);
});


test('a aba Professores inclui professores registados na planificação mesmo sem horário', () => {
  const start = app.indexOf('async function loadDefProfDiscs');
  const end = app.indexOf('\n}', start);
  const loader = app.slice(start, end);
  assert.match(loader, /roster\.planificacaoDocente/);
  assert.match(loader, /row\.professorNome\|\|row\.nomeExcel\|\|row\.nome/);
  assert.match(loader, /teacherCandidates\.push/);
  assert.doesNotMatch(loader, /\.filter\(p=>_sgeTeacherHasClassOrSchedule/);
});

test('a inclusão pela planificação respeita professores eliminados e evita duplicados', () => {
  const start = app.indexOf('async function loadDefProfDiscs');
  const end = app.indexOf('\n}', start);
  const loader = app.slice(start, end);
  assert.match(loader, /removedTeacherIds\.has\(id\)/);
  assert.match(loader, /knownTeacherIds\.has\(id\)/);
  assert.match(loader, /knownTeacherNames\.has\(_sgeNormTeacherName\(name\)\)/);
});
