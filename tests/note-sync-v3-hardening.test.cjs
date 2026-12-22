'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('o browser recebe a versão nova do sincronizador e invalida a cache anterior', () => {
  const html = read('index.html');
  const sw = read('sw.js');
  assert.match(html, /sge-sync\.js\?v=note-field-sync-v9-hardening-20261222/);
  assert.match(html, /app\.js\?v=lazy-tab-modules-v4-note-cache-scope-20261222/);
  assert.match(sw, /sge-v6\.39-note-sync-v3-hardening-20261222/);
});

test('notas normais enviam baseline por campo e não fazem confirmação por JSON.stringify integral', () => {
  const source = read('js/sge-sync.js');
  assert.match(source, /_syncExpectedFields/);
  assert.match(source, /expected: Object\.fromEntries\(/);
  assert.match(source, /const confirmedFields = current \? sentFields\.filter/);
  assert.match(source, /const remoteConflicts = current && current\._syncRemoteConflicts/);
  assert.doesNotMatch(source, /JSON\.stringify\(current\) === JSON\.stringify\(entry\.item\.data\)/);
});

test('Realtime funde campos remotos sem substituir os campos locais pendentes', () => {
  const source = read('js/sge-sync.js');
  assert.match(source, /const pendingFields = new Set\(/);
  assert.match(source, /pendingFields\.forEach\(field => \{/);
  assert.match(source, /_syncExpectedFields/);
  assert.match(source, /_persistQueueItem\(pendingItem\)/);
  assert.match(source, /_syncRemoteConflicts/);
  assert.match(source, /if \(!Object\.is\(localValue, remoteValue\)\) remoteConflicts\[field\] = remoteValue/);
  assert.match(source, /_syncLegacyUnresolved/);
  assert.match(source, /Uma fila antiga sem mapa de campos é preservada integralmente/);
});

test('Mini-Pauta envia expected por campo e confirma apenas os campos efectivamente enviados', () => {
  const source = read('js/sge-sync.js');
  assert.match(source, /expected: Object\.fromEntries\([\s\S]*?nota\._syncExpectedFields/);
  assert.match(source, /const camposConfirmados = atual \? enviadosFields\.filter/);
  assert.match(source, /notaServidor\._syncExpectedFields = Object\.fromEntries\(restantes/);
});

test('RLS mantém atribuição de professor e leitura de conselho sem alargar escrita', () => {
  const sql = read('supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql');
  assert.match(sql, /FUNCTION private\.can_write_note[\s\S]*?SECURITY INVOKER/);
  assert.match(sql, /FUNCTION private\.can_read_note[\s\S]*?SECURITY INVOKER/);
  assert.match(sql, /private\.is_active_staff\(\)/);
  assert.match(sql, /COALESCE\(\(SELECT p\.role[\s\S]*?\) <> 'teacher'/);
  assert.match(sql, /private\.teacher_has_assignment\(/);
  assert.match(sql, /private\.teacher_has_council\(/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS changed_fields text\[\]/);
  assert.match(sql, /ALTER POLICY active_staff_insert[\s\S]*?private\.can_write_note/);
  assert.match(sql, /ALTER POLICY active_staff_update[\s\S]*?private\.can_write_note/);
  assert.doesNotMatch(sql, /WITH CHECK \(private\.is_active_staff\(\)\)/);
});

test('RPC normal rejeita actualização sem baseline para todos os campos enviados', () => {
  const sql = read('supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql');
  assert.match(sql, /NOT \(v_expected \?& ARRAY\(SELECT jsonb_object_keys\(v_fields\)\)\)/);
  assert.match(sql, /Falta a versão anterior de um ou mais campos/);
  assert.match(sql, /COALESCE\(v_old->k\.key, 'null'::jsonb\)/);
});

test('RPC Mini-Pauta valida trimestre, usa timestamp do servidor e exige baseline por campo', () => {
  const sql = read('supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql');
  const mini = sql.slice(sql.lastIndexOf('CREATE OR REPLACE FUNCTION public.sge_sync_minipauta_notes'));
  assert.match(mini, /!~ '\^\[123\]\$'/);
  assert.match(mini, /clock_timestamp\(\)/);
  assert.match(mini, /NOT \(v_expected \?& ARRAY\(SELECT jsonb_object_keys\(v_fields\)\)\)/);
  assert.doesNotMatch(mini, /v_item->>'updatedAt'/);
});

test('mudança nas atribuições do professor invalida a verificação de cache anterior', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function _sgeRestrictTeacherLocalCache()');
  const end = app.indexOf('async function iniciarSessaoUI(user)', start);
  const scope = app.slice(start, end);
  assert.match(scope, /sge_teacher_cache_scope_v1_/);
  assert.match(scope, /scopeSignature/);
  assert.match(scope, /sge_sync_change_cursor_rqmkhnzuovpcgrsbbcdm_/);
  assert.match(scope, /_cache_verified_/);
  assert.match(scope, /localStorage\.removeItem\(key\)/);
});

test('auditoria guarda apenas campos de classificação alterados, não o JSONB integral', () => {
  const sql = read('supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql');
  assert.match(sql, /changed_fields text\[\]/);
  assert.match(sql, /old_values jsonb/);
  assert.match(sql, /new_values jsonb/);
  assert.doesNotMatch(sql, /old_data jsonb[\s\S]{0,100}new_data jsonb/);
  assert.doesNotMatch(sql, /INSERT INTO private\.notas_audit\(nota_id, operation, old_data, new_data/);
  assert.match(sql, /UPDATE private\.notas_audit a/);
  assert.match(sql, /jsonb_object_agg\(k\.key, a\.old_data->k\.key\)/);
  assert.doesNotMatch(sql, /UPDATE private\.notas_audit SET old_data = NULL/);
  assert.match(sql, /private\.is_admin\(\)/);
  assert.match(sql, /ALTER TABLE private\.notas_audit ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /GRANT SELECT, DELETE ON TABLE private\.notas_audit TO authenticated/);
  assert.match(sql, /CREATE POLICY admin_read_note_audit[\s\S]*?private\.is_admin\(\)/);
  assert.match(sql, /CREATE POLICY admin_delete_note_audit[\s\S]*?private\.is_admin\(\)/);
  assert.match(sql, /FUNCTION public\.sge_get_note_audit[\s\S]*?SECURITY INVOKER/);
  assert.match(sql, /FUNCTION public\.sge_purge_note_audit[\s\S]*?SECURITY INVOKER/);
});

test('filas antigas comparam cada campo e não enviam diferenças sem origem identificável', () => {
  const source = read('js/sge-sync.js');
  assert.match(source, /_syncLegacyNeedsReconcile/);
  assert.match(source, /from\('notas'\)[\s\S]*?select\('id,data'\)/);
  assert.match(source, /legacyEdited\.has\(field\) && Object\.is\(previousValue, remoteValue\)/);
  assert.match(source, /if \(Object\.is\(localValue, remoteValue\)\) return;/);
  assert.match(source, /remoteConflicts\[field\] = remoteValue/);
  assert.match(source, /_syncLegacyEditedFields/);
  assert.match(source, /_persistQueueItem\(reconciledItem\)/);
  assert.match(source, /diferenças locais e remotas sem origem identificável/);
  assert.doesNotMatch(source, /_syncChangedFields: _NOTE_SYNC_FIELDS\.slice\(\)/);
});

test('confirmação de INSERT vazio preserva alterações locais feitas durante o pedido', () => {
  const source = read('js/sge-sync.js');
  const app = read('js/app.js');
  assert.match(source, /const unchangedSinceInsert = sameIdentity &&\s*_syncRecordsEqual\(current, sentSnapshot\)/);
  assert.match(source, /const changedAfterInsert = _NOTE_SYNC_FIELDS\.filter/);
  assert.match(source, /_syncExpectedFields: Object\.fromEntries\(changedAfterInsert/);
  assert.match(source, /window\.dbPutIfMutationMatches/);
  assert.match(source, /const acknowledgedData = changedAfterInsert\.length[\s\S]*?_syncCleanRecord\(result\.data\)[\s\S]*?_syncCleanRecord\(current\)/);
  assert.doesNotMatch(source, /changedAfterInsert\.length \? latestData : \{ \.\.\._syncCleanRecord\(result\.data\)/);
  assert.match(source, /_persistQueueItem\(latestItem\)/);
  assert.match(source, /A identidade da nota mudou durante a criação no servidor/);
  assert.match(app, /const dbPutIfMutationMatches = async/);
  assert.match(app, /String\(current\._syncMutationId \|\| ''\) !== String\(expectedMutationId\)/);
  assert.match(app, /current\._updatedAt !== expectedUpdatedAt/);
  assert.match(app, /objectStore\.put\(obj\)/);
});
test('notas novas sem classificações enviam a identidade e só limpam a fila após INSERT confirmado', () => {
  const source = read('js/sge-sync.js');
  const sql = read('supabase/migrations/20261223070000_sge_note_sync_v3_hardening.sql');
  assert.match(source, /_syncCreatePending = true/);
  assert.match(source, /createOnly: !!noteData\._syncCreatePending/);
  assert.match(source, /!sentFields\.length && result\.status === 'inserted'/);
  assert.match(sql, /v_fields = '\{\}'::jsonb AND NOT COALESCE\(\(v_item->>'createOnly'\)::boolean, false\)/);
  assert.match(sql, /ELSIF COALESCE\(\(v_item->>'createOnly'\)::boolean, false\)/);
});
