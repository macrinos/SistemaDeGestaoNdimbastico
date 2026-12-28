const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const functionSource = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'functions', 'sge-database-provisioner', 'index.ts'),
  'utf8'
);
const manageUsersSource = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'),
  'utf8'
);
const resetSystemSource = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'functions', 'reset-system', 'index.ts'),
  'utf8'
);
const managerSource = fs.readFileSync(
  path.join(__dirname, '..', 'js', 'sge-database-manager.js'),
  'utf8'
);
const seedMigrationSource = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'migrations', '20261224214028_sge_seed_reset_generation_state.sql'),
  'utf8'
);

test('provisioner validates the authenticated VIP profile for every management action', () => {
  assert.match(functionSource, /caller\.auth\.getUser\(token\)/);
  assert.match(functionSource, /profile\.role !== "admin"/);
  assert.match(functionSource, /profile\.status !== "active"/);
  assert.match(functionSource, /VIP_EMAIL/);
});

test('OAuth uses PKCE, hashed single-use state and a short expiry', () => {
  assert.match(functionSource, /code_challenge_method/);
  assert.match(functionSource, /code_verifier/);
  assert.match(functionSource, /sha256Base64Url\(state\)/);
  assert.match(functionSource, /\.is\("used_at", null\)/);
  assert.match(functionSource, /10 \* 60 \* 1000/);
});

test('OAuth and database credentials are stored through Vault RPC only', () => {
  assert.match(functionSource, /sge_db_manager_store_secret/);
  assert.match(functionSource, /sge_db_manager_read_secret/);
  assert.match(functionSource, /sge_db_manager_update_secret/);
  assert.match(functionSource, /sge_db_manager_delete_secret/);
  assert.doesNotMatch(functionSource, /console\.(log|info|debug)\([^\n]*(access_token|refresh_token|clientSecret|dbPassword)/i);
});

test('refresh-token rotation persists the new refresh token before the access token', () => {
  const refresh = functionSource.indexOf('await updateSecret(connection.refresh_token_secret_id, data.refresh_token)');
  const access = functionSource.indexOf('await updateSecret(connection.access_token_secret_id, data.access_token)');
  assert.ok(refresh >= 0 && access > refresh);
});

test('project creation requires explicit confirmation and validates organisation, region and compute size', () => {
  assert.match(functionSource, /body\.confirm_create !== true/);
  assert.match(functionSource, /await listOrganizations\(connection\)/);
  assert.match(functionSource, /await listRegions\(connection, organizationSlug\)/);
  assert.match(functionSource, /ALLOWED_SIZES\.has\(size\)/);
  assert.match(managerSource, /confirm_create: true/);
});

test('project database passwords and secret API keys never return to the browser', () => {
  assert.match(functionSource, /db_password_secret_id: dbPasswordSecretId/);
  assert.match(functionSource, /secret_key_secret_id: secretKeyId/);
  assert.doesNotMatch(functionSource, /return \{[^\n]*(dbPassword|secretKey)/);
});

test('the project plan is taken from its organisation and is not sent as a deprecated project field', () => {
  assert.match(functionSource, /organization_plan: organizationPlan/);
  assert.doesNotMatch(functionSource, /payload\.plan\s*=/);
});

test('schema installer pins the current incremental migrations and the complete 95-migration manifest', () => {
  assert.match(functionSource, /MIGRATION_SOURCE_COMMIT = "958f9480f1311331859bf5429dfee102b94821a2"/);
  assert.match(functionSource, /BASE_MIGRATION_SOURCE_COMMIT = "e68a307125fe4cb182e4f771e50687c61fad2a72"/);
  assert.match(functionSource, /previous\.commit !== MIGRATION_SOURCE_COMMIT \|\| previous\.base_commit !== BASE_MIGRATION_SOURCE_COMMIT/);
  assert.match(functionSource, /base_commit: BASE_MIGRATION_SOURCE_COMMIT/);
  assert.match(functionSource, /marker\.source_commit !== \(BASE_MIGRATION_SOURCE_COMMIT \+ ":" \+ MIGRATION_SOURCE_COMMIT\)/);
  const sourceVersionGuard = functionSource.indexOf('previous.base_commit !== BASE_MIGRATION_SOURCE_COMMIT');
  const completedShortcut = functionSource.indexOf('health.schema_status === "installed" && MIGRATION_PATHS.every');
  assert.ok(sourceVersionGuard >= 0 && completedShortcut > sourceVersionGuard, 'A versão das duas fontes deve ser validada antes do atalho de instalação concluída.');
  assert.match(functionSource, /EDGE_FUNCTION_SOURCE_COMMIT = "c68adb54ef8b7ff355dc98a08a13fa44abd22e20"/);
  const manifestBlock = functionSource.match(/const MIGRATION_PATHS = \[([\s\S]*?)\n\];/);
  assert.ok(manifestBlock, 'O manifesto de migrações deve estar declarado.');
  const manifestEntries = [...manifestBlock[1].matchAll(/"supabase\/migrations\/\d{14}_[^"]+\.sql"/g)].map(match => match[0]);
  assert.equal(manifestEntries.length, 95);
  assert.equal(new Set(manifestEntries).size, 95, 'O manifesto não pode repetir migrações.');
  assert.ok(manifestEntries.some(path => path.includes('20261227232000_enable_realtime_access_control_tables.sql')));
  assert.match(functionSource, /REALTIME_ACCESS_MIGRATION_SOURCE_COMMIT = "429f817214157821aecb3b2fbf82999b29e19696"/);
  assert.match(functionSource, /if \(path === "supabase\/migrations\/20261227232000_enable_realtime_access_control_tables\.sql"\)/);
  assert.ok(manifestEntries.some(path => path.includes('20261225120000_sge_integral_backup_restore.sql')));
  assert.ok(manifestEntries.some(path => path.includes('20261226110000_academic_history_director_name.sql')));
  assert.ok(manifestEntries.some(path => path.includes('20261222235900_sge_incremental_sync_change_log.sql')));
  assert.ok(manifestEntries.some(path => path.includes('20261223050000_school_insignia_storage_policies.sql')));
  assert.doesNotMatch(functionSource, /20261222031937_sge_incremental_sync_change_log|20261222192932_school_insignia_storage_policies/);
  assert.match(functionSource, /function migrationSourceCommitForPath/);
  assert.match(functionSource, /LEGACY_ONLY_MIGRATION_PATHS/);
  assert.match(functionSource, /20261221094229_validate_current_student_identity/);
  assert.match(functionSource, /20261222203221_sge_flexible_note_permissions_and_audit/);
  assert.match(functionSource, /slice\(applied\.length, applied\.length \+ 3\)/);
  assert.match(functionSource, /Idempotency-Key/);
  assert.match(functionSource, /schema_status = done \? "installed"/);
});

test('provisioner calls the central control plane rather than the active database', () => {
  assert.match(managerSource, /getControlPlaneConfig\(\)/);
  assert.match(managerSource, /functions\/v1\/sge-database-provisioner/);
  assert.match(managerSource, /install_schema/);
  assert.match(managerSource, /provisioning_status !== 'ready'/);
});

test('ambiguous migration outcomes are never retried automatically', () => {
  assert.match(functionSource, /previous\.status === "ambiguous"/);
  assert.match(functionSource, /const ambiguous = migrationRequestStarted/);
  assert.match(functionSource, /errorStatus === 0 \|\| errorStatus === 408 \|\| errorStatus >= 500/);
  const ambiguityRule = functionSource.match(/const ambiguous = (migrationRequestStarted && \(errorStatus === 0 \|\| errorStatus === 408 \|\| errorStatus >= 500\));/);
  assert.ok(ambiguityRule, 'A regra de classificação deve manter a expressão esperada.');
  const isAmbiguous = new Function('migrationRequestStarted', 'errorStatus', 'return ' + ambiguityRule[1] + ';');
  for (const [started, status, expected] of [
    [false, 0, false], [true, 400, false], [true, 401, false],
    [true, 403, false], [true, 429, false], [true, 408, true],
    [true, 500, true], [true, 502, true], [true, 503, true]
  ]) {
    assert.equal(isAmbiguous(started, status), expected, `started=${started}, HTTP=${status}`);
  }
  assert.doesNotMatch(functionSource, /errorStatus !== 401 && errorStatus !== 403 && errorStatus !== 429/);
  assert.match(managerSource, /progress\.status === 'ambiguous'/);
  assert.match(managerSource, /Não repitas automaticamente/);
});

test('stale running migration batches become ambiguous instead of being replayed', () => {
  assert.match(functionSource, /previous\.status === "running"/);
  assert.match(functionSource, /previous\.last_error = "A execução anterior terminou sem confirmar/);
  assert.match(managerSource, /await loadStatus\(\);/);
});

test('Edge Functions are deployed from the pinned PR source and include the intended CORS cache policy', () => {
  assert.match(functionSource, /EDGE_FUNCTION_SOURCE_COMMIT = "c68adb54ef8b7ff355dc98a08a13fa44abd22e20"/);
  assert.match(manageUsersSource, /Access-Control-Max-Age.*600/);
  assert.match(resetSystemSource, /Access-Control-Max-Age.*600/);
  assert.match(functionSource, /const sourceCommit = migrationSourceCommitForPath\(path\)/);
  assert.match(functionSource, /previous\.commit === EDGE_FUNCTION_SOURCE_COMMIT/);
  assert.match(manageUsersSource, /restore_mcn_teacher_roster/);
});

test('new projects receive only the two SGE operational Edge Functions with JWT verification', () => {
  assert.match(functionSource, /slug: "manage-users"/);
  assert.match(functionSource, /slug: "reset-system"/);
  assert.match(functionSource, /verify_jwt: true/);
  assert.match(functionSource, /functions\/deploy\?slug=/);
  assert.match(functionSource, /zipSync\(zipFiles/);
});

test('Auth setup creates or verifies the VIP without persisting the supplied password', () => {
  assert.match(functionSource, /disable_signup: true/);
  assert.match(functionSource, /email_confirm: true/);
  assert.match(functionSource, /profile\.role !== "admin"/);
  assert.match(functionSource, /profile\.status !== "active"/);
  assert.match(functionSource, /grant_type=password/);
  assert.match(functionSource, /rpc\/sge_get_reset_generation/);
  assert.match(functionSource, /cfg\?select=\*&limit=1/);
  assert.match(functionSource, /functions\/v1\/manage-users/);
  assert.match(functionSource, /provisioning_status = "ready"/);
  assert.doesNotMatch(functionSource, /storeSecret\(password/);
  assert.match(managerSource, /vip_password: vipPassword\.value/);
  assert.match(managerSource, /vipPassword\.value = ''/);
});

test('final provisioning verifies Storage buckets and all access-control Realtime tables', () => {
  assert.match(functionSource, /academic-year-archives/);
  assert.match(functionSource, /school-assets/);
  assert.ok(functionSource.includes("_enable_sge_realtime_publication.sql"));
  assert.ok(functionSource.includes("20261227232000_enable_realtime_access_control_tables.sql"));
  assert.ok(functionSource.includes("ARRAY['notas', 'profiles', 'teacher_permissions']"));
  assert.ok(functionSource.includes('endsWith("_enable_realtime_access_control_tables.sql")'));
  assert.match(functionSource, /storage_status = "verified"/);
  assert.ok(functionSource.includes("health.realtime_status = Array.isArray"));
  assert.ok(functionSource.includes('"configured_by_migration"'));
});
test('OAuth scopes are configured on the published app, not requested through the deprecated scope parameter', () => {
  assert.doesNotMatch(functionSource, /searchParams\.set\("scope"/);
  assert.match(managerSource, /activa Scoped access/);
  assert.match(managerSource, /Não uses o âmbito global/);
});

test('OAuth callback uses an exact clean URI with no query parameters', () => {
  assert.match(functionSource, /return SUPABASE_URL\.replace[\s\S]*FUNCTION_NAME;/);
  assert.doesNotMatch(functionSource, /FUNCTION_NAME \+ "\?action=callback"/);
  assert.match(managerSource, /functions\/v1\/sge-database-provisioner';/);
});

test('the compute choice is based on the authoritative organization plan', () => {
  assert.match(functionSource, /getOrganizationDetails\(connection, organizationSlug\)/);
  assert.match(functionSource, /organizationPlan === "free" && size/);
  assert.match(managerSource, /selectedOrganizationDetails \|\| organizations\.find/);
  assert.match(managerSource, /Automático \(Nano\/escala zero quando elegível\)/);
  assert.match(managerSource, /organization_admin_read/);
});

test('project creation uses the current region_selection field and not deprecated region', () => {
  assert.match(functionSource, /region_selection: \{ code: region, type: "specific" \}/);
  assert.doesNotMatch(functionSource, /const payload: Json = \{ name, organization_slug: organizationSlug, db_pass: dbPassword, region \}/);
  assert.match(managerSource, /organization_projects_create/);
  assert.match(managerSource, /api_gateway_keys_secret_read/);
  assert.match(managerSource, /database_migrations_write/);
});

test('project registration is shown only when the health provisioning state is ready', () => {
  assert.match(managerSource, /project\.health && project\.health\.provisioning_status === 'ready' && project\.publishable_key/);
  assert.doesNotMatch(managerSource, /project\.health && project\.provisioning_status === 'ready'/);
});

test('the roadmap and progress UI use the migration total returned by the provisioner', () => {
  assert.match(managerSource, /schemaMigrationTotal/);
  assert.match(managerSource, /project\.health\.schema_install\.total\) \|\| 95/);
  assert.doesNotMatch(managerSource, /\|\| 86\b/);
  assert.match(managerSource, /progress\.total \|\| schemaMigrationTotal/);
  assert.doesNotMatch(managerSource, /\|\| 86\b/);
});

test('the reset generation row is seeded by the final migration', () => {
  assert.match(functionSource, /20261224214028_sge_seed_reset_generation_state\.sql/);
  assert.match(seedMigrationSource, /sge_system_reset_state \(id, generation\)/);
  assert.match(seedMigrationSource, /set_config\('sge\.allow_reset', 'on', true\)/);
  assert.match(seedMigrationSource, /values \(true, 0\)\s+on conflict \(id\) do nothing/i);
});

test('final VIP verification probes the selective transfer RPC without writing data', () => {
  assert.match(functionSource, /__sge_capability_probe__/);
  assert.match(functionSource, /transferProbeResponse\.status !== 400/);
  assert.match(functionSource, /health\.transfer_rpc_status = "verified"/);
});

test('OAuth project grants block access to projects outside an explicit selection', () => {
  assert.match(functionSource, /function assertProjectGrant\(connection: Json, path: string, method = "GET"\)/);
  assert.match(functionSource, /if \(normalizedPath === "\/projects" && method\.toUpperCase\(\) === "POST"\)/);
  assert.match(functionSource, /if \(!grantedRefs\.includes\(projectRef\)\)/);
  assert.match(functionSource, /assertProjectGrant\(connection, path, init\.method \|\| "GET"\)/);
});

test('OAuth project grants distinguish all-project access from invalid grant data', () => {
  assert.match(functionSource, /if \(grantedRefs === null \|\| grantedRefs === undefined\) return/);
  assert.match(functionSource, /if \(!Array\.isArray\(grantedRefs\)/);
});

test('OAuth refresh persists an explicit null project_refs grant instead of retaining stale restrictions', () => {
  assert.match(functionSource, /Object\.prototype\.hasOwnProperty\.call\(data, "project_refs"\)[\s\S]*\? data\.project_refs[\s\S]*: connection\.project_refs/);
});

test('status do Control Plane permanece disponível antes de configurar OAuth', () => {
  const statusBranch = functionSource.indexOf('if (action === "status") {');
  const oauthGuard = functionSource.indexOf('const config = await requireConfigured();', statusBranch);
  assert.ok(statusBranch >= 0 && oauthGuard > statusBranch,
    'A consulta de estado deve preceder a exigência de configuração OAuth.');
  assert.match(functionSource, /const config = await getConfig\(\);\s*return json\(req, 200, await getStatus\(user\.id, config\)\);/);
});

test('manual installation marker accepts the current manifest count without a hard-coded legacy total', () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', '20261228210000_sge_manual_installation_marker_dynamic_count.sql'),
    'utf8'
  );
  assert.match(migration, /DROP CONSTRAINT IF EXISTS sge_manual_installation_marker_migration_count_check/);
  assert.match(migration, /CHECK \(migration_count >= 0\)/);
  assert.doesNotMatch(migration, /migration_count = 86/);
});
