import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sync = fs.readFileSync(new URL('../js/sge-sync.js', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

test('falhas transitórias de rede não activam bloqueio permanente da geração', () => {
  assert.match(sync, /function _isTransientGenerationError\(error\)/);
  assert.match(sync, /navigator\.onLine === false/);
  assert.match(sync, /failed to fetch\|fetch failed\|network\|timeout/);
  assert.match(sync, /\[0,408,425,429,500,502,503,504\]/);
  const catchStart = sync.indexOf('})().catch(error => {\n      _resetGenerationCheckedAt = 0;');
  const catchEnd = sync.indexOf('}).finally(() => {', catchStart);
  assert.ok(catchStart >= 0 && catchEnd > catchStart, 'bloco de tratamento da validação encontrado');
  const handler = sync.slice(catchStart, catchEnd);
  const transient = handler.indexOf('if (_isTransientGenerationError(error))');
  const permanent = handler.indexOf('_resetGenerationBlocked = true');
  assert.ok(transient >= 0 && permanent > transient, 'só erros não transitórios bloqueiam a sincronização');
  assert.match(handler, /_scheduleResetGenerationRetry\(\)/);
});

test('a recuperação tenta validar a geração antes de reenviar dados pendentes', () => {
  const onlineStart = sync.indexOf("window.addEventListener('online', () => {", sync.indexOf('// Reconexão automática: validar primeiro'));
  const onlineEnd = sync.indexOf('\n  });', onlineStart);
  const handler = sync.slice(onlineStart, onlineEnd);
  assert.match(handler, /_resetGenerationCheckedAt = 0/);
  assert.match(handler, /await _ensureResetGeneration\(\)/);
  assert.ok(handler.indexOf('await _ensureResetGeneration()') < handler.indexOf('await _flushPendingDeletes()'));
  assert.match(handler, /if \(!_inicializado\)\s*\{\s*await _arrancar\(\)/);
});

test('as alterações e eliminações continuam persistidas localmente para recuperação', () => {
  assert.match(sync, /_prepareLocalWrite[\s\S]*?_syncPending: true/);
  assert.match(sync, /sync_deletions/);
  assert.match(sync, /_flushPendingDeletes\(\)/);
  assert.match(sync, /_dbAll\('sync_deletions'\)/);
});

test('o Service Worker publica uma nova versão para renovar a cache dos scripts', () => {
  assert.match(sw, /offline-sync-recovery1/);
});


test('leituras por ID são agrupadas em consultas IN e não em GET individuais', async () => {
  const init = fs.readFileSync(new URL('../js/supabase-init.js', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');

  assert.match(init, /op === 'in'\s*\)\s*q = q\.in\(field, Array\.isArray\(value\) \? value : \[\]\)/);
  assert.match(init, /op === 'in'\s*\)\s*return Array\.isArray\(value\)/);

  assert.match(sync, /fb\.where\('id', 'in', ids\)/);
  assert.match(sync, /offset \+= 250/);
  assert.doesNotMatch(sync, /fb\.getDoc\(fb\.doc\(fb\.collection\(fb\.db, item\.table\), item\.id\)\)/);

  assert.match(app, /SB\.where\('id', 'in', loteIds\)/);
  assert.match(app, /offset \+= 250/);
  assert.doesNotMatch(app, /SB\.getDoc\(SB\.doc\(SB\.collection\(SB\.db, item\.col\), item\.id\)\)/);
});

test('cache de leituras deduplica pedidos e é invalidada por alterações', () => {
  const init = fs.readFileSync(new URL('../js/supabase-init.js', import.meta.url), 'utf8');
  assert.match(init, /const _readQueryInflight = new Map\(\)/);
  assert.match(init, /const _READ_QUERY_CACHE_TTL = 12000/);
  assert.match(init, /function _invalidateReadQueryCache\(tableName\)/);
  assert.match(init, /_invalidateReadQueryCache\(docRef\.col\)/);
  assert.match(init, /_invalidateReadQueryCache\(col\)/);
  assert.match(init, /function _applyListenerEvent\(/);
  assert.match(init, /function _notifyAll\(eventType, newRow, oldRow\)/);
});

test('arranque aguarda autenticação e reduz polling redundante', () => {
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /window\.addEventListener\('sge-login-ok', iniciarDepoisDaSessao/);
  assert.doesNotMatch(app, /getDoc\(doc\(db, 'cfg', 'main'\)\)/);
  assert.match(app, /_histPollingInterval = 15 \* 60 \* 1000/);
  assert.match(app, /setInterval\(verificarNotificacoes, 60000\)/);
  assert.match(sync, /_RESET_GENERATION_RECHECK_MS = 5 \* 60 \* 1000/);
});

test('o canal Realtime só liga depois de o primeiro listener estar registado', () => {
  const init = fs.readFileSync(new URL('../js/supabase-init.js', import.meta.url), 'utf8');
  const muxStart = init.indexOf('function _muxGetOrCreate(col)');
  const muxEnd = init.indexOf('function onSnapshot(queryOrDocRef', muxStart);
  const onSnapshotEnd = init.indexOf('async function enableNetwork', muxEnd);
  assert.ok(muxStart >= 0 && muxEnd > muxStart && onSnapshotEnd > muxEnd, 'blocos do multiplexador encontrados');

  const mux = init.slice(muxStart, muxEnd);
  const listener = init.slice(muxEnd, onSnapshotEnd);
  assert.match(mux, /entry\.connect = _connect;/);
  assert.match(mux, /entry\.listeners\.size === 0 \|\| entry\.channel\) return/);
  assert.doesNotMatch(mux, /_connect\(\);\s*return entry;/);

  const registerAt = listener.indexOf('entry.listeners.set(listenId, listener);');
  const connectAt = listener.indexOf('entry.connect();', registerAt);
  assert.ok(registerAt >= 0 && connectAt > registerAt, 'o canal é ligado depois do registo do listener');
});

test('dispatcher Realtime síncrono não tenta usar catch de Promise', () => {
  const init = fs.readFileSync(new URL('../js/supabase-init.js', import.meta.url), 'utf8');
  assert.match(init, /function _notifyAll\(eventType, newRow, oldRow\)/);
  assert.match(init, /_notifyAll\(eventType, newRow, oldRow\);/);
  assert.doesNotMatch(init, /_notifyAll\(eventType, newRow, oldRow\)\.catch/);
});
