import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sync = fs.readFileSync(new URL('../js/sge-sync.js', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

test('falhas transitÃ³rias de rede nÃ£o activam bloqueio permanente da geraÃ§Ã£o', () => {
  assert.match(sync, /function _isTransientGenerationError\(error\)/);
  assert.match(sync, /navigator\.onLine === false/);
  assert.match(sync, /failed to fetch\|fetch failed\|network\|timeout/);
  assert.match(sync, /\[0,408,425,429,500,502,503,504\]/);
  // Tolerar CRLF e pequenas variaÃ§Ãµes de espaÃ§os sem enfraquecer os limites do bloco.
  const catchMatch = sync.match(/\}\)\(\)\.catch\(error\s*=>\s*\{\s*_resetGenerationCheckedAt\s*=\s*0;/);
  const catchStart = catchMatch ? catchMatch.index : -1;
  const tail = catchStart >= 0 ? sync.slice(catchStart) : '';
  const finallyMatch = tail.match(/\}\)\.finally\s*\(\s*\(\)\s*=>\s*\{/);
  const catchEnd = finallyMatch ? catchStart + finallyMatch.index : -1;
  assert.ok(catchStart >= 0 && catchEnd > catchStart, 'bloco de tratamento da validaÃ§Ã£o encontrado');
  const handler = sync.slice(catchStart, catchEnd);
  const transient = handler.indexOf('if (_isTransientGenerationError(error))');
  const permanent = handler.indexOf('_resetGenerationBlocked = true');
  assert.ok(transient >= 0 && permanent > transient, 'sÃ³ erros nÃ£o transitÃ³rios bloqueiam a sincronizaÃ§Ã£o');
  assert.match(handler, /_scheduleResetGenerationRetry\(\)/);
});

test('a recuperaÃ§Ã£o tenta validar a geraÃ§Ã£o antes de reenviar dados pendentes', () => {
  const onlineStart = sync.indexOf("window.addEventListener('online', () => {", sync.indexOf('// ReconexÃ£o automÃ¡tica: validar primeiro'));
  const onlineEnd = sync.indexOf('\n  });', onlineStart);
  const handler = sync.slice(onlineStart, onlineEnd);
  assert.match(handler, /_resetGenerationCheckedAt = 0/);
  assert.match(handler, /await _ensureResetGeneration\(\)/);
  assert.ok(handler.indexOf('await _ensureResetGeneration()') < handler.indexOf('await _flushPendingDeletes()'));
  assert.match(handler, /if \(!_inicializado\)\s*\{\s*await _arrancar\(\)/);
});

test('as alteraÃ§Ãµes e eliminaÃ§Ãµes continuam persistidas localmente para recuperaÃ§Ã£o', () => {
  assert.match(sync, /_prepareLocalWrite[\s\S]*?_syncPending: true/);
  assert.match(sync, /sync_deletions/);
  assert.match(sync, /_flushPendingDeletes\(\)/);
  assert.match(sync, /_dbAll\('sync_deletions'\)/);
});

test('o Service Worker publica uma nova versÃ£o para renovar a cache dos scripts', () => {
  assert.match(sw, /sge-v6\.4-no-comunicados-20261219-autosync-cache-refresh1/);
});
