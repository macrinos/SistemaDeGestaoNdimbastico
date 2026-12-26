'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const init = fs.readFileSync(path.join(root, 'js/supabase-init.js'), 'utf8');
const sync = fs.readFileSync(path.join(root, 'js/sge-sync.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const edgePaths = [
  'supabase/functions/manage-users/index.ts',
  'supabase/functions/reset-system/index.ts',
  'supabase/functions/sge-backup-integral/index.ts',
  'supabase/functions/sge-database-provisioner/index.ts'
];

test('o diagnóstico de leituras de users/cfg só emite console.debug em desenvolvimento', () => {
  assert.match(init, /window\.__SGE_DEV_MODE === true/);
  assert.match(init, /location\.hostname === 'localhost'/);
  assert.match(init, /if \(!development \|\| !_SGE_READ_CACHE_TABLES\.has\(table\)\) return/);
  assert.match(init, /\[SGE-READ-TRACE\]/);
  assert.match(init, /stack: new Error\(\)\.stack/);
});

test('getDocs e getDoc partilham pedidos em curso e usam cache curta para users/cfg', () => {
  assert.match(init, /new Set\(\['users','cfg'\]\)/);
  assert.match(init, /_SGE_READ_CACHE_TTL_MS = 3000/);
  assert.match(init, /_sgeReadInflight\.get\(key\)/);
  assert.match(init, /in-flight-shared/);
  assert.match(init, /_sgeSetReadCache\(key, \{ rows: rows\.map\(_sgeCloneReadRow\), expiresAt: Date\.now\(\) \+ _SGE_READ_CACHE_TTL_MS \}\)/);
  assert.match(init, /_sgeSetReadCache\(key, \{ row: row \? _sgeCloneReadRow\(row\) : null/);
  assert.match(init, /function _sgeCloneReadRow\(row\)/);
});

test('leituras users/cfg não misturam respostas quando o projecto ou a sessão muda durante a paginação', () => {
  assert.match(init, /async function _fetchAllPages\(tableName, filters, orderByField, orderDir, limitN, clientOverride\)/);
  assert.match(init, /const readClient = clientOverride \|\| _supabaseClient/);
  assert.match(init, /let q = readClient\.from\(tableName\)\.select\('\*'\)/);
  assert.match(init, /const clientAtStart = _supabaseClient/);
  assert.match(init, /_fetchAllPages\(col, filters, orderByField, orderDir, limitN, clientAtStart\)/);
  assert.match(init, /pendingGeneration !== _sgeReadCacheGeneration \|\| pendingClient !== _supabaseClient/);
  assert.match(init, /retryScope = clientAtStart !== _supabaseClient \|\|/);
  assert.match(init, /if \(retryScope\) return retryForScopeChange\(\)/);
  assert.match(init, /async function getDoc\(docRef, options = \{\}\)/);
  assert.match(init, /clientAtStart\.from\(docRef\.col\)/);
});

test('o cache é invalidado por Realtime, sessão Auth e Sync manual', () => {
  assert.match(init, /_sgeInvalidateSupabaseReadCache\(col, 'realtime-event'\)/);
  assert.match(init, /onAuthStateChange\(event =>/);
  assert.match(init, /auth-' \+ event\.toLowerCase\(\)/);
  assert.match(sync, /_sgeInvalidateSupabaseReadCache\(null, 'manual-sync-start'\)/);
  assert.match(sync, /_sgeInvalidateSupabaseReadCache\(null, 'manual-full-sync-start'\)/);
  assert.match(init, /_sgeReadCacheGeneration\+\+/);
});

test('leituras remotas de cfg são bloqueadas antes do REST sem sessão autenticada válida', () => {
  assert.match(init, /async function _assertAuthenticatedCfgRead\(table\)/);
  assert.match(init, /SGE_AUTH_REQUIRED/);
  assert.match(init, /await _assertAuthenticatedCfgRead\(col\)/);
  assert.match(init, /await _assertAuthenticatedCfgRead\(docRef\.col\)/);
  assert.match(init, /if \(col === 'cfg' && !sessionChecked\)/);
  assert.match(sync, /window\._sgeGetCachedSupabaseDoc\(\{ col: 'cfg', id: 'main' \}\)/);
  assert.match(init, /window\._sgeGetCachedSupabaseDoc = getDoc/);
});

test('as quatro Edge Functions incluem Access-Control-Max-Age sem alterar RLS', () => {
  for (const relative of edgePaths) {
    const source = fs.readFileSync(path.join(root, relative), 'utf8');
    assert.match(source, /Access-Control-Max-Age/ , relative);
    assert.match(source, /Access-Control-Max-Age["']?\s*:\s*["']600["']/ , relative);
  }
});

test('leituras server-only ignoram cache e os pedidos em curso cacheados', () => {
  assert.match(init, /async function getDocs\(queryOrColRef, options = \{\}\)/);
  assert.match(init, /const cacheable = !options\.forceServer && _SGE_READ_CACHE_TABLES\.has\(col\)/);
  assert.match(init, /getDocsFromServer\(queryOrColRef\) \{ return getDocs\(queryOrColRef, \{ forceServer: true \}\); \}/);
});

test('Realtime invalida também documentos individuais e escritas locais invalidam users/cfg', () => {
  assert.match(init, /async function _notifyAll\(eventType, newRow, oldRow\) \{\s*if \(_SGE_READ_CACHE_TABLES\.has\(col\)\) _sgeInvalidateSupabaseReadCache\(col, 'realtime-event'\)/);
  assert.match(init, /_sgeInvalidateSupabaseReadCache\(docRef\.col, 'local-setDoc'\)/);
  assert.match(init, /_sgeInvalidateSupabaseReadCache\(docRef\.col, 'local-updateDoc'\)/);
  assert.match(init, /_sgeInvalidateSupabaseReadCache\(docRef\.col, 'local-deleteDoc'\)/);
  assert.match(init, /_sgeInvalidateSupabaseReadCache\(col, 'local-writeBatch'\)/);
});

test('uma recusa explícita de privilégio SELECT em cfg bloqueia novas leituras até uma fronteira explícita', () => {
  assert.match(init, /let _sgeCfgPermissionDenied = false/);
  assert.match(init, /if \(!\/permission denied for table cfg\/i\.test\(message\)\) return false/);
  assert.match(init, /if \(_sgeCfgPermissionDenied\) \{/);
  assert.match(init, /_sgeCfgPermissionDenied = false/);
  assert.match(init, /manual-sync\|auth-\(signed_in\|signed_out\|user_updated\|password_recovery\)\|supabase-client-bootstrap/);
  assert.match(init, /Object\.assign\(new Error\(error\.message\), \{ code: error\.code, status: error\.status \}\)/);
});

test('o cache é limpo antes da validação do projecto activo', () => {
  assert.match(init, /_sgeInvalidateSupabaseReadCache\(null, 'supabase-client-bootstrap'\);\s*\/\/ 1\. Determinar config activa/);
  assert.match(init, /_sgeMarkCfgPermissionDenied\(cfgProbe\.error\)/);
  assert.match(init, /project-validation-cfg-probe/);
});

test('leituras e escritas directas de cfg na aplicação são autenticadas e instrumentadas', () => {
  assert.match(app, /_sgeAssertAuthenticatedCfgRead\('cfg'\)/);
  assert.match(app, /direct-select', 'cfg'/);
  assert.match(app, /direct-upsert', 'cfg'/);
  assert.match(app, /_sgeReportCfgPermissionDenied\(error\)/);
  assert.match(app, /if \(!denied\) scheduleAutoSync\(\)/);
  assert.doesNotMatch(app, /const denied = code === '42501' \|\|/);
  assert.match(app, /const denied = code === 'SGE_AUTH_REQUIRED' \|\| code === 'SGE_CFG_PERMISSION_DENIED'/);
  assert.match(app, /if \(!supabaseClient \|\| typeof supabaseClient\.from !== 'function'\) \{\s*return false;/);
});

test('escritas directas em users invalidam a cache após confirmação', () => {
  assert.match(app, /_sgeInvalidateSupabaseReadCache\('users', 'direct-write'\)/);
});

test('setDoc, updateDoc, deleteDoc e writeBatch verificam a sessão antes de tocar cfg', () => {
  assert.match(init, /async function setDoc\(docRef, data, options\) \{\s*if \(!_supabaseWrite\).*?if \(docRef\.col === 'cfg'\) await _assertAuthenticatedCfgRead\('cfg'\)/s);
  assert.match(init, /async function updateDoc\(docRef, partialData\) \{\s*if \(!_supabaseWrite\).*?if \(docRef\.col === 'cfg'\) await _assertAuthenticatedCfgRead\('cfg'\)/s);
  assert.match(init, /async function deleteDoc\(docRef\) \{\s*if \(!_supabaseWrite\).*?if \(docRef\.col === 'cfg'\) await _assertAuthenticatedCfgRead\('cfg'\)/s);
  assert.match(init, /const touchesCfg = upsertByCol\.has\('cfg'\) \|\| deleteByCol\.has\('cfg'\) \|\| mergeOps\.some\(op => op\.ref\.col === 'cfg'\)/);
  assert.match(init, /_sgeMarkCfgPermissionDenied\(error\)/);
});

test('o trace não expõe valores de filtros, IDs ou emails', () => {
  assert.match(init, /const safeDetail = detail && typeof detail === 'object'/);
  assert.match(init, /field: filter\[0\], operator: filter\[1\]/);
  assert.match(init, /key === 'id' \|\| key === 'ids' \|\| key === 'email' \|\| key === 'userId'/);
});

test('a cache curta remove entradas expiradas e limita a memória a 256 consultas', () => {
  assert.match(init, /function _sgeSetReadCache\(key, value\)/);
  assert.match(init, /entry\.expiresAt <= now/);
  assert.match(init, /_sgeReadCache\.size >= 256/);
});

test('a proteção permanente de cfg só activa para permission denied for table cfg', () => {
  assert.match(init, /if \(!\/permission denied for table cfg\/i\.test\(message\)\) return false/);
  assert.doesNotMatch(init, /if \(code !== '42501' && !\/permission denied for table cfg/);
});
