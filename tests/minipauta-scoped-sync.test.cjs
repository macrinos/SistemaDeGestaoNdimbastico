'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const sync = fs.readFileSync(path.join(root, 'js', 'sge-sync.js'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261222175442_sge_minipauta_scoped_note_sync.sql'),
  'utf8'
);

function section(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'Secção não encontrada: ' + startMarker);
  return source.slice(start, end);
}

test('o botão da Mini-Pauta envia o contexto exacto da pauta aberta', () => {
  const handler = section(
    app,
    "const btnSalvar = document.getElementById('btn-salvar-notas-mp');",
    "// ── Botão \"Lançar Nota do Exame\""
  );
  assert.match(handler, /flushNotasMiniPauta/);
  assert.match(handler, /alunoIds:\s*alunos\.map\(a\s*=>\s*String\(a\.id\)\)/);
  assert.match(handler, /disciplina:\s*String\(d\)/);
  assert.match(handler, /anoLectivo:\s*String\(S\.ano\)/);
  assert.match(handler, /trimestre:\s*parseInt\(tri, 10\)/);
  assert.match(handler, /Promise\.all\(savesEmCurso\)/);
  assert.match(app, /_mpPendingSavePromises = new Set\(\)/);
  assert.doesNotMatch(handler, /flushPendentes|flushEliminacoes/);
});

test('notas recebidas invalidam e actualizam a pauta trimestral/geral activa sem interromper a Mini-Pauta', () => {
  const cache = section(
    app,
    '/* CACHE DE PAUTAS POR UTILIZADOR',
    '/* Aba Professores'
  );
  assert.match(cache, /const pendingNoteRefresh = new Set\(\)/);
  assert.match(cache, /const refreshingNotePautas = new Set\(\)/);
  assert.match(cache, /refreshingNotePautas\.has\(type\)/);
  assert.match(cache, /if\(pendingNoteRefresh\.has\(target\)\)scheduleNoteRefresh\(target\)/);
  assert.match(cache, /function scheduleNoteRefresh\(type\)/);
  assert.match(cache, /if\(type!=='pt'&&type!=='pg'\)return/);
  assert.match(cache, /tab-pautastrim/);
  assert.match(cache, /tab-pautageral/);
  assert.match(cache, /if\(noteRefreshTimer!==null\)clearTimeout\(noteRefreshTimer\)/);
  assert.match(cache, /store==='notas'&&\(pendingNoteRefresh\.has\(type\)\|\|refreshingNotePautas\.has\(type\)\)/);
  assert.match(cache, /if\(store==='notas'\)\{[\s\S]*?scheduleNoteRefresh\(type\)/);
  assert.match(cache, /target==='pt'\?window\.loadPT:window\.loadPG/);
  assert.match(cache, /\},350\)/);
});

test('a operação específica só recolhe notas pendentes dos alunos, disciplina e ano seleccionados', () => {
  const fn = section(
    sync,
    'async function flushNotasMiniPauta(options = {})',
    'async function _flushLocalWriteQueue(silent)'
  );
  assert.match(fn, /nota\._syncPending === true/);
  assert.match(fn, /_localWriteQueue\.values\(\)/);
  assert.match(fn, /_ensurePendingQueueLoaded\(\)/);
  assert.match(fn, /alunoSet\.has\(String\(nota\.alunoId/);
  assert.match(fn, /String\(nota\.disciplina[\s\S]*?=== disciplina/);
  assert.match(fn, /String\(nota\.anoLectivo[\s\S]*?=== anoLectivo/);
  assert.match(fn, /_ensureResetGeneration/);
  assert.match(fn, /expected: Object\.fromEntries\(/);
  assert.match(fn, /nota\._syncExpectedFields/);
  assert.match(fn, /mutationId: String\(nota\._syncMutationId/);
  assert.match(fn, /client\.rpc\('sge_sync_minipauta_notes'/);
  assert.doesNotMatch(fn, /_dbAll\(['"]notas['"]\)|client\.from|auth\.getSession/);
  assert.doesNotMatch(fn, /_sendLocalRecords|_flushPendingDeletes|flushPendentes/);
  assert.match(sync, /async function _arrancar\(\)[\s\S]*?_ensurePendingQueueLoaded\(\)/);
  assert.match(sync, /_loadPersistedWriteQueue\(\{ skipBackfill: backfillDone \}\)/);
  assert.match(sync, /!backfillDone && !options\.skipBackfill/);
});

test('a API específica é exportada sem substituir a sincronização global', () => {
  assert.match(sync, /flushNotasMiniPauta,/);
  assert.match(sync, /flushPendentes:\s*async function/);
  assert.match(sync, /_flushPendingDeletes\(\)/);
  assert.match(sync, /_flushLocalWriteQueue\(silent\)/);
});

test('a função SQL usa RLS, comparação optimista e fusão apenas dos campos do trimestre', () => {
  assert.match(migration, /SECURITY INVOKER/i);
  assert.match(migration, /SET search_path = ''/i);
  assert.match(migration, /v_keys := ARRAY\[/);
  assert.match(migration, /NOT \(v_fields \?& v_keys\)/);
  assert.match(migration, /n\.data\s*\|\|\s*v_fields/);
  assert.match(migration, /IF v_expected IS NULL THEN[\s\S]*?UPDATE public\.notas AS n[\s\S]*?RETURNING n\.data INTO v_data[\s\S]*?INSERT INTO public\.notas/);
  assert.match(migration, /IS NOT DISTINCT FROM COALESCE\(v_expected/);
  assert.match(migration, /jsonb_typeof\(n\.data -> '_updatedAt'\)[\s\S]*?<= v_updated_at/);
  assert.match(migration, /ON CONFLICT \(id\) DO NOTHING/);
  assert.match(migration, /REVOKE EXECUTE[\s\S]*FROM PUBLIC, anon/i);
  assert.match(migration, /GRANT EXECUTE[\s\S]*TO authenticated/i);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
  assert.match(migration, /EXCEPTION WHEN OTHERS THEN[\s\S]*v_status := 'error'/);
});


test('a edição normal da Mini-Pauta guarda localmente e não faz um upsert por campo', () => {
  const saveLocal = section(
    app,
    'async function salvarNotaLocal(',
    '\nfunction calcSit('
  );
  assert.match(saveLocal, /await dbPut\('notas', n\)/);
  assert.match(saveLocal, /n = await dbGet\('notas', id\)/);
  assert.match(saveLocal, /n\._syncPending !== true/);
  assert.match(saveLocal, /_sgeNotificarNotaActualizada\(n, 'local-pendente'\)/);
  assert.doesNotMatch(saveLocal, /_guardarNotaNoServidor|auth\.getSession|\.upsert\(/);
});

test('falhas de gravação local são mostradas e impedem confirmação falsa no Sync', () => {
  const handler = section(
    app,
    "const _mpPendingSavePromises = new Set();",
    "// ── Botão \"Lançar Nota do Exame\""
  );
  assert.match(handler, /const _mpSaveFailures = new Set\(\)/);
  assert.match(handler, /catch\(error\)[\s\S]*_mpSaveFailures\.add/);
  assert.match(handler, /if \(_mpSaveFailures\.size\)[\s\S]*Corrija-os antes de sincronizar/);
  assert.match(handler, /const falhasLista = Array\.isArray\(resultado && resultado\.falhas\)/);
  assert.match(handler, /Detalhe do servidor:/);
});

test('as importações mantêm as notas pendentes para o botão de sincronização da Mini-Pauta', () => {
  assert.ok(app.includes('imported:true'));
  assert.equal(app.includes('_sgeSincronizarNotasEmSegundoPlano();'), false);
  assert.ok(app.includes('que as envia pela RPC limitada'));
});


test('notas importadas são registadas explicitamente na fila mesmo quando o hook geral está suspenso', () => {
  assert.ok(sync.includes('async function _registerImportedNote(note)'));
  assert.ok(sync.includes('registarNotaImportada: _registerImportedNote'));
  assert.ok(sync.includes("await _queueLocalRecord('notas', pending)"));
  assert.ok(app.includes('window.SGESync.registarNotaImportada(n)'));
});
