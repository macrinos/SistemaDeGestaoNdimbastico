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
  assert.match(functionSource, /organization_plan: organization\.plan/);
  assert.doesNotMatch(functionSource, /payload\.plan\s*=/);
});

test('schema installer is pinned to an immutable commit and the 83 active migrations', () => {
  assert.match(functionSource, /MIGRATION_SOURCE_COMMIT = "[0-9a-f]{40}"/);
  const manifestEntries = functionSource.match(/"supabase\/migrations\/\d{14}_[^"]+\.sql"/g) || [];
  assert.equal(manifestEntries.length, 83);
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
