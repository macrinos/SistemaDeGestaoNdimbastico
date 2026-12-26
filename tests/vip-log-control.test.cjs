'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('painel VIP tem separador próprio e é carregado apenas nessa área', () => {
  const html = read('index.html');
  const app = read('js/app.js');
  const moduleSource = read('js/sge-log-controls.js');
  const sw = read('sw.js');
  const tab = html.indexOf('<div class="tab-pane" id="tab-log-consumption">');
  const panel = html.indexOf('id="sge-log-control-panel"');
  assert.ok(tab >= 0 && panel > tab, 'painel dentro do separador próprio');
  assert.match(html, /data-tab="log-consumption"/);
  assert.match(html, /js\/sge-log-controls\.js\?v=/);
  assert.match(app, /n === 'log-consumption'.*?SGELogControls\.load/s);
  assert.match(moduleSource, /user\.isVip === true/);
  assert.match(sw, /SW_VERSION = '[^']*vip-log-control-auto-20261225/);
});

test('o painel usa RPCs e não escreve directamente nas tabelas de controlo', () => {
  const source = read('js/sge-log-controls.js');
  const sync = read('js/sge-sync.js');
  const app = read('js/app.js');
  const history = read('js/academic-history.js');
  assert.match(source, /rpc\('sge_get_log_controls'\)/);
  assert.match(source, /rpc\('sge_set_log_control'/);
  assert.match(source, /manual_notes_sync/);
  assert.match(source, /minipauta_sync/);
  assert.match(source, /data_sync_write/);
  assert.match(source, /academic_history_write/);
  assert.match(source, /audit_log_write/);
  assert.doesNotMatch(source, /from\(['"]sge_log_control_(rules|audit)['"]\)/);
  assert.match(source, /p_operation: operation/);
  assert.match(source, /Number\.isInteger\(hours\)/);
  assert.match(source, /profile\.key === 'teacher'[\s\S]*teacher_roster_read/);
  assert.match(source, /!\['teacher_roster_read','teacher_roster_write','teacher_sync','academic_history_write'\]/);
  assert.match(source, /button type="button"/);
  const sendStart = sync.indexOf('async function _sendLocalRecords');
  const preflight = sync.indexOf("sge_check_log_operation", sendStart);
  const batchRead = sync.indexOf("client.from(table).select('id,data').in('id', ids)", sendStart);
  assert.ok(sendStart >= 0 && preflight > sendStart && batchRead > preflight, 'preflight antes das leituras de reconciliação');
  const notePreflight = sync.indexOf("checkWritePermission('manual_notes_sync'", sendStart);
  const noteLegacyRead = sync.indexOf("client.from('notas')", sendStart);
  assert.ok(notePreflight > sendStart && noteLegacyRead > notePreflight, 'preflight antes da reconciliação de notas antigas');
  assert.match(sync, /auditWriteTables = tabelas\.filter\(table => table === 'historico'\)/);
  assert.match(sync, /checkWritePermission\('audit_log_write', auditWriteTables\)/);
  const deleteStart = sync.indexOf('async function _flushPendingDeletes');
  const deletePreflight = sync.indexOf('sge_check_log_operation', deleteStart);
  const deleteRead = sync.indexOf("client.from(table).select('id,data').in('id', ids)", deleteStart);
  assert.ok(deleteStart >= 0 && deletePreflight > deleteStart && deleteRead > deletePreflight, 'preflight antes das leituras de eliminações');
  assert.match(sync, /if \(blockedTables\.has\(table\)\) continue/);
  assert.match(sync, /checkDeletePermission\('audit_log_write'/);
  assert.match(sync, /if \(falhas && !blockedTables\.size && _isOnline\(\) && _automaticLogsEnabled\(\)\)/);
  const legacyFlushStart = app.indexOf('async function flushSyncQueue');
  const legacyPreflight = app.indexOf('sge_check_log_operation', legacyFlushStart);
  const legacyRead = app.indexOf('SB.getDoc(ref)', legacyFlushStart);
  assert.ok(legacyFlushStart >= 0 && legacyPreflight > legacyFlushStart && legacyRead > legacyPreflight, 'preflight antes das leituras da fila legada');
  assert.match(app, /As alterações continuam guardadas localmente/);
  const allUnsyncedStart = app.indexOf('async function _syncAllUnsyncedDocs');
  const allUnsyncedPreflight = app.indexOf('sge_check_log_operation', allUnsyncedStart);
  const allUnsyncedRead = app.indexOf('SB.getDoc(SB.doc(SB.collection(SB.db, item.col), item.id))', allUnsyncedStart);
  assert.ok(allUnsyncedStart >= 0 && allUnsyncedPreflight > allUnsyncedStart && allUnsyncedRead > allUnsyncedPreflight, 'preflight antes das leituras da reconciliação local');
  assert.match(app, /const changedAllowed = changed\.filter/);
  assert.match(app, /if \(!changedAllowed\.length\)/);
  assert.match(app, /Administrador VIP[\s\S]*_syncQueue\.set[\s\S]*_syncPending = true/);
  assert.match(app, /dbPutSafe\(col, local\)/);
  assert.match(app, /preflight\('audit_log_write', 'historico'\)/);
  assert.match(app, /preflight\('data_sync_write'/);
  const historyPreflight = history.indexOf('sge_check_log_operation');
  const historyWrite = history.indexOf('client.rpc(name,args||{})');
  assert.ok(historyPreflight >= 0 && historyWrite > historyPreflight, 'preflight antes das RPCs de escrita do Histórico Escolar');
  assert.match(history, /academic_history_write/);
  assert.match(history, /commit_academic_history_import_ready_rows/);
  assert.match(history, /save_manual_academic_history_term/);
});

test('a migração mantém regras privadas e defaults permissivos', () => {
  const sql = read('supabase/migrations/20261224180000_sge_vip_log_consumption_control.sql');
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /REVOKE ALL ON public\.sge_log_control_rules FROM anon, authenticated, PUBLIC/);
  assert.match(sql, /IF NOT FOUND THEN RETURN true/);
  assert.match(sql, /IF p_operation = '\*' THEN[\s\S]*FOREACH v_target/);
  assert.match(sql, /CASE WHEN p_profile = 'teacher'[\s\S]*ELSE ARRAY/);
  assert.match(sql, /blocked_until IS NOT NULL AND v_rule\.blocked_until <= now\(\)/);
  assert.match(sql, /macrinondimba@gmail\.com/);
  assert.match(sql, /current_setting\('sge\.allow_reset', true\) = 'on'/);
});

test('as notas e a sincronização incremental têm enforcement no PostgreSQL', () => {
  const sql = read('supabase/migrations/20261224180000_sge_vip_log_consumption_control.sql');
  assert.match(sql, /CREATE TRIGGER sge_notes_log_control_guard/);
  assert.match(sql, /sge_assert_log_operation\(v_operation\)/);
  assert.match(sql, /sge\.log_operation_checked/);
  assert.match(sql, /CREATE TRIGGER sge_data_sync_write_guard[\s\S]*ON public\.alunos/);
  assert.match(sql, /CREATE TRIGGER sge_data_sync_write_guard[\s\S]*ON public\.users/);
  assert.match(sql, /CREATE TRIGGER sge_data_sync_write_guard[\s\S]*ON public\.cfg/);
  assert.match(sql, /CREATE TRIGGER sge_data_sync_write_guard[\s\S]*ON public\.config/);
  assert.match(sql, /CREATE TRIGGER sge_audit_log_write_guard[\s\S]*ON public\.historico/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_imports/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_import_rows/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_import_row_archive/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_students/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_student_links/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_enrollments/);
  assert.match(sql, /CREATE TRIGGER sge_academic_history_log_control_guard[\s\S]*ON public\.academic_history_grades/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sge_check_log_operation/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.sge_check_log_operation\(text\) TO authenticated/);
  assert.match(sql, /p_operation NOT IN[\s\S]*manual_notes_sync[\s\S]*minipauta_sync/);
  assert.match(sql, /set_config\('sge\.log_operation', 'manual_notes_sync'/);
  assert.match(sql, /set_config\('sge\.log_operation', 'minipauta_sync'/);
  assert.match(sql, /sge_assert_log_operation\('manual_notes_sync'\)/);
  assert.match(sql, /sge_assert_log_operation\('minipauta_sync'\)/);
  assert.match(sql, /CREATE POLICY sge_sync_changes_log_control[\s\S]*AS RESTRICTIVE[\s\S]*sge_log_operation_allowed\('sync_incremental'\)/);
  assert.match(sql, /sge_sync_change_watermark\(\)[\s\S]*sge_log_operation_allowed\('sync_incremental'\)/);
});

test('as operações da Força de Trabalho são verificadas no servidor Edge', () => {
  const source = read('supabase/functions/manage-users/index.ts');
  assert.match(source, /controlledOperation/);
  assert.match(source, /sge_log_control_rules/);
  assert.match(source, /if\(controlledOperation && !isVip\)/);
  assert.match(source, /teacher_roster_read/);
  assert.match(source, /teacher_roster_write/);
  assert.match(source, /teacher_sync/);
});


test('o controlo global reduz chamadas repetidas e o painel usa uma única RPC', () => {
  const sync = read('js/sge-sync.js');
  const panel = read('js/sge-log-controls.js');
  const migration = read('supabase/migrations/20261226100000_reduce_redundant_log_control_requests.sql');
  const html = read('index.html');
  const sw = read('sw.js');
  assert.match(html, /log-refresh-20261226/);
  assert.match(html, /single-rpc-20261226/);
  assert.match(sw, /log-ingest-reduction-20261226-v1/);
  assert.match(sync, /_AUTOMATIC_LOGS_CONTROL_REFRESH_MS = 60000/);
  assert.match(sync, /now - _automaticLogsControlCheckedAt < _AUTOMATIC_LOGS_CONTROL_REFRESH_MS/);
  assert.match(sync, /_automaticLogsControlClient !== client \|\| _automaticLogsControlUserId !== userId/,
    'o throttle é isolado por cliente Supabase e utilizador');
  assert.match(sync, /requestScopeVersion !== _automaticLogsControlScopeVersion/,
    'respostas atrasadas de sessões/projectos anteriores são ignoradas');
  assert.match(sync, /_automaticLogsControlCheckedAt = 0;[\s\S]*_automaticLogsControlClient = null;[\s\S]*_automaticLogsControlUserId = ''/,
    'logout limpa a identidade em cache do controlo global');
  assert.match(migration, /'automaticEnabled', COALESCE\([\s\S]*sge_log_automation_control/);
  assert.match(panel, /rpc\('sge_get_log_controls'\)/);
  assert.doesNotMatch(panel, /rpc\('sge_get_automatic_log_control'\)/);
  assert.match(panel, /não desliga os registos de infraestrutura gerados pelo próprio Supabase/i);
});

test('o controlo global de automação é exclusivo do VIP e auditado no servidor', () => {
  const sql = read('supabase/migrations/20261224180000_sge_vip_log_consumption_control.sql');
  const panel = read('js/sge-log-controls.js');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.sge_log_automation_control/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sge_get_automatic_log_control/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sge_set_automatic_log_control/);
  assert.match(sql, /IF NOT private\.sge_is_admin_vip\(\) THEN[\s\S]*automação global/);
  assert.match(sql, /'system','automatic_background'/);
  assert.match(sql, /REVOKE ALL ON public\.sge_log_automation_control FROM anon, authenticated, PUBLIC/);
  assert.doesNotMatch(panel, /rpc\('sge_get_automatic_log_control'\)/,
    'a leitura do estado global é agregada à RPC do painel');
  assert.match(panel, /sge_set_automatic_log_control/);
  assert.match(panel, /data-log-automation/);
  assert.match(panel, /const automaticEnabled = !!\(controlsResult\.data && controlsResult\.data\.automaticEnabled === true\)/,
    'o painel falha fechado se o estado global não vier confirmado');
  assert.doesNotMatch(panel, /rpc\('sge_get_automatic_log_control'\)/,
    'o painel não faz uma segunda chamada para obter o mesmo estado');
  assert.match(panel, /if \(previousAutomaticEnabled !== automaticEnabled\)/,
    'o painel propaga também a primeira leitura do estado global');
});

test('automação suspensa preserva Sync manual e pára Realtime, retries e verificações periódicas', () => {
  const sync = read('js/sge-sync.js');
  const app = read('js/app.js');
  const html = read('index.html');
  assert.ok(html.indexOf('js/sge-sync.js') >= 0 && html.indexOf('js/sge-sync.js') < html.indexOf('js/app.js'),
    'o estado fail-closed é inicializado antes de app.js');
  assert.match(sync, /if \(_automaticLogsEnabled\(\)\) \{[\s\S]*_iniciarListenerNotasImportadas\(\)/);
  assert.match(sync, /if \(!_automaticLogsEnabled\(\)\) \{[\s\S]*_priorityNotesRetryTimer = null/);
  assert.match(sync, /sge-automatic-logs-changed/);
  assert.match(app, /window\.__SGE_AUTO_LOGS_ENABLED === false/);
  assert.match(app, /sge-automatic-logs-changed/);
  assert.match(sync, /sincronizarAgora: sincronizacaoInicial/);
  assert.match(sync, /sincronizarTudo/);
  assert.match(sync, /_automaticLogsEnabled\(\) && _getAutoSyncIntervalMs\(\) > 0/);
  assert.match(sync, /_isOnline\(\) && _automaticLogsEnabled\(\)/);
  assert.match(sync, /visibilitychange[\s\S]*_loadAutomaticLogsControl\(\)/);
  assert.match(sync, /if \(window\.__SGE_AUTO_LOGS_ENABLED === undefined\) \{\s*window\.__SGE_AUTO_LOGS_ENABLED = false;\s*\}/,
    'o módulo inicia fail-closed antes de app.js poder agendar automações');
  assert.match(sync, /if \(window\.__SGE_AUTO_LOGS_ENABLED === undefined\) _setAutomaticLogsEnabled\(false\)/,
    'a leitura do controlo mantém a automação suspensa até validar o estado remoto');
  assert.match(sync, /if \(error\) \{\s*_setAutomaticLogsEnabled\(false\)/,
    'uma falha na RPC não pode reactivar a automação');
  assert.match(sync, /reason: 'automatic-logs-disabled'/,
    'o envio prioritário de notas importadas respeita a suspensão');
  assert.match(sync, /if \(_deleteFlushTimer\) clearTimeout\(_deleteFlushTimer\)/,
    'a suspensão cancela o timer de eliminações automáticas');
  assert.match(sync, /if \(_localWriteTimer\) clearTimeout\(_localWriteTimer\)/,
    'a suspensão cancela o timer da fila automática');
  assert.match(app, /setTimeout\(async \(\) => \{\s*if \(window\.__SGE_AUTO_LOGS_ENABLED === false\) return;\s*await _marcarDocsPendentes\(\)\s*;\s*if \(window\.__SGE_AUTO_LOGS_ENABLED === false\) return;/,
    'a reconexão revalida a suspensão antes e depois da hidratação local');
  assert.match(app, /const envio = await service\.sincronizarTudo[\s\S]*?if \(window\.__SGE_AUTO_LOGS_ENABLED === false\) return/,
    'a auto-sync não inicia a fase seguinte depois da suspensão');
});


test('logout fecha o estado local da automação e cancela os retries automáticos', () => {
  const source = read('js/sge-sync.js');
  const start = source.indexOf('parar: function ()');
  const end = source.indexOf('sincronizarAgora: sincronizacaoInicial', start);
  assert.ok(start >= 0 && end > start, 'método parar() encontrado');
  const block = source.slice(start, end);
  assert.match(block, /_setAutomaticLogsEnabled\(false\)/);
  assert.match(block, /clearTimeout\(_priorityNotesRetryTimer\)/);
  assert.match(block, /clearTimeout\(_localWriteTimer\)/);
  assert.match(block, /clearTimeout\(_deleteFlushTimer\)/);
});

test('falha ao carregar o painel global suspende a automação local por segurança', () => {
  const source = read('js/sge-log-controls.js');
  const start = source.indexOf('async function load()');
  const end = source.indexOf('async function save(', start);
  assert.ok(start >= 0 && end > start, 'função load() do painel encontrada');
  const block = source.slice(start, end);
  assert.match(block, /previousAutomaticEnabled = window\.__SGE_AUTO_LOGS_ENABLED/);
  assert.match(block, /window\.__SGE_AUTO_LOGS_ENABLED = false/);
  assert.match(block, /detail: \{ enabled: false \}/);
});


test('painel de consumo de logs tem entrada própria na Administração VIP', () => {
  const html = read('index.html');
  const app = read('js/app.js');
  assert.match(html, /data-tab="log-consumption"[\s\S]*?Controlo de Consumo de Logs/);
  assert.match(html, /id="tab-log-consumption"[\s\S]*?id="sge-log-control-content"/);
  assert.match(app, /['"]log-consumption['"]:'Controlo de Consumo de Logs'/);
  assert.match(app, /n === 'log-consumption'[\s\S]*?SGELogControls\.load\(\)/);
});

test('painel de consumo de logs rejeita perfis que não sejam Admin VIP', () => {
  const app = read('js/app.js');
  const panel = read('js/sge-log-controls.js');
  assert.match(app, /\['definicoes','users','controlo','historico','log-consumption'\]\.includes\(name\)/);
  assert.match(panel, /user\.role \|\| ''\)\.toLowerCase\(\) === 'admin' && user\.isVip === true/);
});

test('tab de consumo de logs exige explicitamente Admin VIP', () => {
  const app = read('js/app.js');
  assert.match(app, /name === 'log-consumption' && \(!isAdmin \|\| !isVip\)/);
  assert.match(app, /n === 'log-consumption' && \(!isAdmin \|\| !isVip\)/);
});

test('logout Supabase chama SGESync.parar ao receber SIGNED_OUT', () => {
  const auth = read('js/sge-auth.js');
  const start = auth.indexOf("if (event === 'SIGNED_OUT')");
  const end = auth.indexOf("\n        }", start);
  assert.ok(start >= 0 && end > start, 'callback SIGNED_OUT encontrado');
  const block = auth.slice(start, end);
  assert.match(block, /window\.SGESync && typeof window\.SGESync\.parar === 'function'/);
  assert.match(block, /window\.SGESync\.parar\(\)/);
});
