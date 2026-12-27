'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('a configuração global da base activa é central e só o serviço a pode ler/escrever directamente', () => {
  const sql = read('supabase/migrations/20261227190000_sge_global_active_database.sql');
  assert.match(sql, /create table if not exists public\.sge_active_database_config/i);
  assert.match(sql, /active_project_ref text not null/i);
  assert.match(sql, /revision bigint not null/i);
  assert.match(sql, /values \(true, 'tdqjtzimvnusdopnmjrs', 1\)/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on table public\.sge_active_database_config from public, anon, authenticated/i);
  assert.match(sql, /grant select, insert, update on table public\.sge_active_database_config to service_role/i);
  assert.match(sql, /create or replace function public\.sge_set_active_database/i);
  assert.match(sql, /length\(p_project_ref\) < 8 or p_project_ref ~ '\[\^a-z0-9-\]'/i);
  assert.match(sql, /revision = revision \+ 1/i);
  assert.match(sql, /grant execute on function public\.sge_set_active_database\(text, uuid\) to service_role/i);
});

test('só o Administrador VIP pode mudar a base global e o destino tem de estar totalmente preparado', () => {
  const source = read('supabase/functions/sge-database-provisioner/index.ts');
  assert.match(source, /async function requireVip\(/);
  assert.match(source, /async function setActiveDatabase\(/);
  assert.match(source, /health\.provisioning_status !== "ready"/);
  assert.match(source, /health\.schema_status !== "installed"/);
  assert.match(source, /health\.functions_status !== "installed"/);
  assert.match(source, /targetUrl\.hostname !== ref \+ "\.supabase\.co"/);
  assert.match(source, /function isPublicSupabaseKey\(/);
  assert.match(source, /admin\.rpc\("sge_set_active_database"/);
  assert.match(source, /action === "set_active_database"/);
  assert.match(source, /global_active_database_changed/);
  const config = read('supabase/config.toml');
  assert.match(config, /\[functions\.sge-active-database\]/);
  assert.match(config, /\[functions\.sge-database-provisioner\][\s\S]*?verify_jwt = false/);
  assert.match(config, /verify_jwt = false/);
});

test('o Administrador VIP grava a selecção central e notifica os outros dispositivos', () => {
  const manager = read('js/sge-database-manager.js');
  const init = read('js/supabase-init.js');
  const auth = read('js/sge-auth.js');
  assert.match(manager, /provisionerCall\('set_active_database'/);
  assert.match(manager, /broadcastGlobalChange\(\)/);
  assert.match(auth, /registry\.setGlobalActive\('rqmkhnzuovpcgrsbbcdm'\)/);
  assert.match(init, /setGlobalActive: async projectId/);
  assert.match(init, /channel\('sge-global-active-database'/);
  assert.match(init, /_refreshGlobalActiveDatabase\(true\)/);
});

test('a leitura pública devolve apenas configuração pública da base activa', () => {
  const source = read('supabase/functions/sge-active-database/index.ts');
  assert.match(source, /from\("sge_active_database_config"\)/);
  assert.match(source, /from\("sge_managed_projects"\)/);
  assert.match(source, /publishable_key/);
  assert.match(source, /health\.provisioning_status !== "ready"/);
  assert.match(source, /supabaseAnonKey: publishableKey/);
  assert.match(source, /function isPublicSupabaseKey\(/);
  assert.match(source, /toLowerCase\(\) === "anon"/);
  assert.doesNotMatch(source, /secret_key_secret_id|SUPABASE_SERVICE_ROLE_KEY\s*:/);
});

test('o arranque usa a base global do servidor e bloqueia a selecção local quando está online', () => {
  const source = read('js/supabase-init.js');
  assert.match(source, /functions\/v1\/sge-active-database/);
  assert.match(source, /async function _singleSchoolBoot\(/);
  assert.match(source, /window\._SGE_GLOBAL_DB_UNVERIFIED && navigator\.onLine !== false/);
  assert.match(source, /window\.location\.reload\(\)/);
  assert.match(source, /broadcastGlobalChange/);
});

test('as chaves de autenticação offline e sincronização são resolvidas depois de determinar a base activa', () => {
  const auth = read('js/sge-auth.js');
  const sync = read('js/sge-sync.js');
  assert.match(auth, /const OFFLINE_CREDENTIAL_KEY = \(\) => window\._sgeProjectStorageKey/);
  assert.match(auth, /const OFFLINE_CREDENTIALS_KEY = \(\) => window\._sgeProjectStorageKey/);
  assert.match(auth, /const OFFLINE_PROFILES_KEY = \(\) => window\._sgeProjectStorageKey/);
  assert.match(sync, /function _resetGenerationKey\(\)/);
  assert.match(sync, /function _syncCursorPrefix\(\)/);
  assert.match(sync, /function _syncQueueBackfillKey\(\)/);
  assert.match(sync, /_confirmGlobalDatabaseBeforeSync/);
});

test('a sincronização dos professores confirma a base global e usa o registo incremental no servidor', () => {
  const sync = read('js/sge-sync.js');
  const provisioner = read('supabase/functions/sge-database-provisioner/index.ts');
  assert.match(sync, /async function _confirmGlobalDatabaseBeforeSync\(/);
  assert.match(sync, /client\.rpc\('sge_sync_change_watermark'\)/);
  assert.match(sync, /client\.from\('sge_sync_changes'\)/);
  assert.match(sync, /sincronizarAgora: async \(\.\.\.args\) => \{ await _confirmGlobalDatabaseBeforeSync\(\);/);
  assert.match(sync, /sincronizarNotasIncremental: async \(\.\.\.args\) => \{ await _confirmGlobalDatabaseBeforeSync\(\);/);
  assert.match(sync, /flushPendentes: async function \(silent\) \{\s*await _confirmGlobalDatabaseBeforeSync\(\);/);
  assert.match(sync, /flushEliminacoes: async \(\.\.\.args\) => \{ await _confirmGlobalDatabaseBeforeSync\(\); return _flushPendingDeletes\(\.\.\.args\); \}/);
  assert.match(provisioner, /20261222235900_sge_incremental_sync_change_log\\.sql/);
});

test('caches e filas específicas da escola não são partilhados entre projectos', () => {
  const app = read('js/app.js');
  const mobile = read('js/mobile.js');
  assert.match(app, /_sgeProjectStorageKey\('sge_teacher_assignments'\)/);
  assert.match(app, /_sgeProjectStorageKey\('cn_acta'\)/);
  assert.match(app, /_sgeProjectStorageKey\('sge_pending_profile_emoji'\)/);
  assert.match(app, /const pendingPrefix = window\._sgeProjectStorageKey\('sge_sync_pending'\)/);
  assert.match(app, /const cacheKey = \(\) => window\._sgeProjectStorageKey\('sge_bloqueio_notas'\)/);
  assert.match(mobile, /removeItem\(window\._sgeProjectStorageKey\('sge_current_user'\)\)/);
  const history = read('js/academic-history.js');
  const yearLifecycle = read('js/academic-year-lifecycle.js');
  const certificates = read('js/certificados.js');
  assert.match(history, /_sgeProjectStorageKey\('sge_academic_history_review_draft'\)/);
  assert.match(history, /_sgeProjectStorageKey\('sge_academic_history_report_import_ids'\)/);
  assert.match(history, /_sgeProjectStorageKey\('sge_academic_history_sync_generation'\)/);
  assert.match(yearLifecycle, /_sgeProjectStorageKey\('sge_academic_history_sync_generation'\)/);
  assert.match(certificates, /_sgeProjectStorageKey\('sge_cert_medias_ciclo_local'\)/);
  const html = read('index.html');
  const sw = read('sw.js');
  assert.match(html, /global-active-db-20261227-v1/);
  assert.match(sw, /global-db-switch-20261227-v1/);
});
