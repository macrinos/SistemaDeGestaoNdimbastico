const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const functionSource = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'functions', 'sge-database-provisioner', 'index.ts'),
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

test('schema installer is pinned to an immutable commit and the 84 active migrations', () => {
  assert.match(functionSource, /MIGRATION_SOURCE_COMMIT = "[0-9a-f]{40}"/);
  assert.match(functionSource, /MIGRATION_SOURCE_COMMIT = "c3c2e93db0b2ff0ffad78b34f61eced5b2194bd7"/,
    'O provisionador deve buscar a versão revista da RPC no commit imutável que a contém.');
  const manifestEntries = functionSource.match(/"supabase\/migrations\/\d{14}_[^"]+\.sql"/g) || [];
  assert.equal(manifestEntries.length, 84);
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
  assert.match(managerSource, /progress\.status === 'ambiguous'/);
  assert.match(managerSource, /Não repitas automaticamente/);
});

test('stale running migration batches become ambiguous instead of being replayed', () => {
  assert.match(functionSource, /previous\.status === "running"/);
  assert.match(functionSource, /previous\.last_error = "A execução anterior terminou sem confirmar/);
  assert.match(managerSource, /await loadStatus\(\);/);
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

test('final provisioning verifies both required Storage buckets and the Realtime migration', () => {
  assert.match(functionSource, /academic-year-archives/);
  assert.match(functionSource, /school-assets/);
  assert.match(functionSource, /_enable_sge_realtime_publication\.sql/);
  assert.match(functionSource, /storage_status = "verified"/);
  assert.match(functionSource, /health\.realtime_status = Array\.isArray[\s\S]*"configured_by_migration"/);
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

test('the roadmap describes the implemented automated provisioning stages accurately', () => {
  assert.match(managerSource, /aplicar as 84 migrações oficiais, instalar as Edge Functions e configurar Auth/);
  assert.match(managerSource, /validar o Administrador VIP, Storage e Realtime/);
  assert.doesNotMatch(managerSource, /A instalação automática das migrações, Edge Functions, Auth, Storage e Realtime continua pendente/);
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
