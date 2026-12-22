'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('gravação local de notas calcula os campos alterados antes de actualizar a IndexedDB', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  const start = app.indexOf('const dbPutInternal = async (store, obj, remote = false) =>');
  const end = app.indexOf('\nconst dbDel = async', start);
  assert.ok(start >= 0 && end > start);
  const dbPut = app.slice(start, end);
  assert.match(dbPut, /DB\.transaction\('notas', 'readonly'\)/);
  assert.match(dbPut, /prepararGravacaoLocal\(store, obj, anterior\)/);
  assert.match(dbPut, /const remoto = !!remote \|\| \(!!window\.__SGE_SUPPRESS_AUTO_SYNC && store !== 'notas'\)/);
  assert.match(sync, /const _NOTE_SYNC_FIELDS = \['mac1'.*?'rec'\]/);
  assert.match(sync, /previous\._syncChangedFields/);
  assert.match(sync, /prepared\._syncChangedFields = _NOTE_SYNC_FIELDS\.filter/);
});

test('todas as notas pendentes usam RPC por campos e nunca upsert JSONB integral', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('async function _sendLocalRecords(items, options)');
  const end = sync.indexOf('function _agendarNovaTentativaNotasImportadas', start);
  assert.ok(start >= 0 && end > start);
  const sender = sync.slice(start, end);
  const notesBranch = sender.indexOf("if (table === 'notas')");
  const genericWrite = sender.indexOf('batch.set(');
  assert.ok(notesBranch >= 0 && genericWrite > notesBranch);
  assert.match(sender, /client\.rpc\('sge_sync_note_fields'/);
  assert.match(sender, /_NOTE_SYNC_FIELDS\.includes\(field\)/);
  assert.match(sender, /continue;\s*}\s*try\s*\{/);
  assert.match(sender, /_syncChangedFields/);
});

test('as reconciliações remotas não criam novas alterações pendentes locais', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  assert.match(app, /const dbPutInternal = async \(store, obj, remote = false\) =>/);
  assert.match(app, /const dbPutRemote = \(store, obj\) => dbPutInternal\(store, obj, true\)/);
  assert.match(app, /window\.dbPutRemote\s*=\s*dbPutRemote/);
  assert.match(sync, /const putRemote = window\.dbPutRemote/);
  assert.match(sync, /A escrita remota segura na IndexedDB não está disponível/);
  assert.doesNotMatch(sync, /window\.__SGE_SUPPRESS_AUTO_SYNC = true/);
  assert.match(sync, /window\.__SGE_SUPPRESS_AUTO_SYNC && store !== 'notas'/);
  assert.match(sync, /function _registerLocalWrite[\s\S]*?window\.__SGE_SUPPRESS_AUTO_SYNC && store !== 'notas'/);
  assert.match(app, /dbPutRemote\('notas', \{ \.\.\.serverData, id: docId \}\)/);
  assert.match(app, /dbPutRemote\('notas', \{\.\.\.data, id: docId\}\)/);
  assert.match(app, /return dbPutRemote\('notas', x\)/);
});

test('pedidos concorrentes de lançamento individual aguardam e voltam a tentar a nota seguinte', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('async function flushNotasPendentes(options = {})');
  const end = sync.indexOf('async function sincronizarNotasImportadas', start);
  const flush = sync.slice(start, end);
  assert.match(flush, /const running = _notesWriteFlush/);
  assert.match(flush, /return Array\.isArray\(options\.noteIds\) \? flushNotasPendentes\(options\) : running/);
  assert.match(flush, /await _localWriteFlush\.catch\(\(\) => \{\}\);[\s\S]*return flushNotasPendentes\(options\)/);
});

test('Realtime nunca substitui uma nota local com alterações pendentes', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('function _iniciarListenerNotasImportadas()');
  const end = sync.indexOf('// ARRANQUE', start);
  assert.ok(start >= 0 && end > start);
  const listener = sync.slice(start, end);
  assert.match(listener, /if \(local && local\._syncPending && !Array\.isArray\(local\._syncChangedFields\)\) \{[\s\S]*?return;/);
  assert.match(listener, /pendingFields\.forEach\(field => \{/);
  assert.match(listener, /_syncRemoteConflicts/);
  assert.doesNotMatch(listener, /if \(local && localTs > remoteTs\) return/);
  assert.match(listener, /_dbPut\('notas', \{ \.\.\.data, _syncPending: !!\(local && local\._syncPending\) \}\)/);
});

test('o lançamento individual sincroniza apenas a nota editada', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  assert.match(app, /flushNotasPendentes\(\{ noteIds: \[String\(nota\.id\)\] \}\)/);
  assert.match(sync, /const noteIds = Array\.isArray\(options\.noteIds\)/);
  assert.match(sync, /!noteIds \|\| noteIds\.has\(String\(item\.id\)\)/);
});

test('o lançamento normal de notas não faz upsert integral e confirma pela fila RPC', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  const start = app.indexOf('async function _guardarNotaNoServidor(nota)');
  const end = app.indexOf('\nfunction _sgeSincronizarNotasEmSegundoPlano', start);
  assert.ok(start >= 0 && end > start);
  const save = app.slice(start, end);
  assert.match(save, /await dbPut\('notas', pendente\)/);
  assert.match(save, /syncApi\.flushNotasPendentes\(\{ noteIds: \[String\(nota\.id\)\] \}\)/);
  assert.doesNotMatch(save, /\.upsert\(/);
  assert.match(sync, /async function flushNotasPendentes\(/);
  assert.match(sync, /flushNotasPendentes,/);
  assert.doesNotMatch(app, /fbWrite\('notas', n\.id, n\)/);
});

test('importação Excel de Mini-Pauta regista notas novas na fila incremental persistente', () => {
  const app = read('js/app.js');
  const sync = read('js/sge-sync.js');
  const importStart = app.indexOf('async function importarNotasExcel(file,config)');
  const importEnd = app.indexOf('// ── Detecção automática', importStart);
  assert.ok(importStart >= 0 && importEnd > importStart);
  const importer = app.slice(importStart, importEnd);
  assert.match(importer, /saveNota\(aluno\.id,disc,config\.ano,'mac'\+config\.tri,row\.mac,\{localFirst:true,imported:true\}\)/);
  assert.match(importer, /saveNota\(aluno\.id,disc,config\.ano,'npt'\+config\.tri,row\.npt,\{localFirst:true,imported:true\}\)/);
  assert.match(importer, /Use ☁️ Sync para as enviar/);

  const saveStart = app.indexOf('async function saveNota(');
  const saveEnd = app.indexOf('\nasync function ', saveStart + 1);
  const save = app.slice(saveStart, saveEnd);
  assert.match(save, /if\(_localFirst\)[\s\S]*?await dbPut\('notas',n\)[\s\S]*?registarNotaImportada\(n\)/);

  const registerStart = sync.indexOf('async function _registerImportedNote(note)');
  const registerEnd = sync.indexOf('// Eliminações offline', registerStart);
  const register = sync.slice(registerStart, registerEnd);
  assert.match(register, /_syncPending: true/);
  assert.match(register, /_syncChangedFields: _NOTE_SYNC_FIELDS\.filter/);
  assert.match(register, /await _queueLocalRecord\('notas', pending\)/);

  const miniStart = app.indexOf("const btnSalvar = document.getElementById('btn-salvar-notas-mp')");
  const miniEnd = app.indexOf('\n  }', miniStart);
  const mini = app.slice(miniStart, miniEnd);
  assert.match(mini, /flushNotasMiniPauta\(\{[\s\S]*?alunoIds: alunos\.map/);
  assert.match(mini, /disciplina: String\(d\)/);
  assert.match(mini, /anoLectivo: String\(S\.ano\)/);
  assert.match(mini, /trimestre: parseInt\(tri, 10\)/);
});

test('patch da importação Excel preserva a configuração recebida pelo importador', () => {
  const patch = read('js/sge-migration-patch.js');
  const start = patch.indexOf('function _patchImportarNotasExcel()');
  const end = patch.indexOf('// 7. PATCH DE importarPasteLista', start);
  assert.ok(start >= 0 && end > start);
  const wrapper = patch.slice(start, end);
  assert.match(wrapper, /window\.importarNotasExcel = async function \(\.\.\.args\)/);
  assert.match(wrapper, /_origImport\.apply\(this, args\)/);
  assert.doesNotMatch(wrapper, /_origImport\.call\(this, file\)/);
});

test('Mini-Pauta envia apenas os campos alterados e preserva os restantes do servidor', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('async function flushNotasMiniPauta(options = {})');
  const end = sync.indexOf('async function _flushLocalWriteQueue', start);
  assert.ok(start >= 0 && end > start);
  const flush = sync.slice(start, end);
  assert.match(flush, /nota\._syncChangedFields\.includes\(campo\)/);
  assert.match(flush, /if \(!Object\.keys\(fields\)\.length\)/);
  assert.match(flush, /const restantes = .*_syncChangedFields/);
  assert.match(flush, /restantes\.forEach\(campo =>/);
  assert.match(flush, /_localWriteQueue\.delete\(key\)/);
  assert.match(flush, /alterações pendentes antigas sem identificação dos campos/);
});

test('alterações pendentes antigas sem campos identificados não são enviadas integralmente', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /alterações pendentes antigas sem lista de campos alterados/);
  assert.match(sync, /Volte a guardar as classificações pendentes/);
});

test('a RPC de notas funde apenas campos autorizados e mantém RLS como invoker', () => {
  const migration = read('supabase/migrations/20261222181606_sge_note_field_level_sync_and_least_privilege.sql');
  assert.match(migration, /SECURITY INVOKER/i);
  assert.match(migration, /SET search_path = ''/i);
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /n\.data \|\| v_fields/);
  assert.match(migration, /'mac1'.*?'rec'/s);
  assert.match(migration, /REVOKE EXECUTE[\s\S]*FROM PUBLIC, anon/i);
  assert.match(migration, /GRANT EXECUTE[\s\S]*TO authenticated/i);
  assert.match(migration, /REVOKE TRUNCATE, REFERENCES, TRIGGER[\s\S]*FROM authenticated/i);
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE, DELETE[\s\S]*TO authenticated/i);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
});

test('Mini-Pauta não limpa uma edição concorrente feita no mesmo milissegundo', () => {
  const sync = read('js/sge-sync.js');
  const start = sync.indexOf('async function flushNotasMiniPauta(options = {})');
  const end = sync.indexOf('async function _flushLocalWriteQueue', start);
  const flush = sync.slice(start, end);
  assert.match(flush, /const camposConfirmados = atual \? enviadosFields\.filter/);
  assert.match(flush, /const conflitosRemotos = atual && atual\._syncRemoteConflicts/);
  assert.match(flush, /if \(atual && camposConfirmados\.length\)/);
  assert.match(flush, /else if \(atual && atual\._syncPending\)/);
});

test('migração da Mini-Pauta permite campos parciais apenas no trimestre seleccionado', () => {
  const migration = read('supabase/migrations/20261222183303_sge_minipauta_partial_field_sync.sql');
  assert.match(migration, /NOT \(v_fields \?\| v_keys\)/);
  assert.match(migration, /\(v_fields - v_keys\) <> '\{\}'::jsonb/);
  assert.doesNotMatch(migration, /NOT \(v_fields \?& v_keys\)/);
  assert.match(migration, /GRANT EXECUTE[\s\S]*TO authenticated/i);
  assert.match(migration, /REVOKE EXECUTE[\s\S]*FROM PUBLIC, anon/i);
});

test('validação JSON da RPC evita iterar estruturas que não sejam arrays ou objectos', () => {
  const migration = read('supabase/migrations/20261222181755_sge_note_sync_input_validation.sql');
  assert.match(migration, /IF p_notes IS NULL OR jsonb_typeof\(p_notes\) IS DISTINCT FROM 'array' THEN/);
  assert.match(migration, /IF jsonb_typeof\(v_fields\) IS DISTINCT FROM 'object' OR v_fields = '\{\}'::jsonb THEN/);
  assert.match(migration, /jsonb_object_keys\(v_fields\)/);
});

test('verificação de cache remota completa só ocorre quando ainda não foi validada', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /_syncCacheVerificationKey\(cursorKey, anoActivo\)/);
  assert.match(sync, /localStorage\.getItem\(cacheVerificationKey\) !== '1'/);
  assert.match(sync, /localStorage\.setItem\(cacheVerificationKey, '1'\)/);
  assert.match(sync, /localStorage\.removeItem\(cacheVerificationKey\)/);
});
