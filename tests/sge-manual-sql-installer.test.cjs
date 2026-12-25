const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const provisioner = fs.readFileSync(path.join(root, 'supabase/functions/sge-database-provisioner/index.ts'), 'utf8');
const manager = fs.readFileSync(path.join(root, 'js/sge-database-manager.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('manual SQL export uses the exact pinned 84-migration manifest', () => {
  assert.match(provisioner, /MIGRATION_SOURCE_COMMIT = "c3c2e93db0b2ff0ffad78b34f61eced5b2194bd7"/);
  assert.match(provisioner, /async function buildManualSqlExport\(\)/);
  assert.match(provisioner, /new Array<string>\(MIGRATION_PATHS.length\)/);
  assert.match(provisioner, /const workers = Array.from\(\{ length: 6 \}/);
  assert.match(provisioner, /stripOuterTransaction\(originalSql\)/);
  const entries = provisioner.match(/"supabase\/migrations\/\d{14}_[^"]+\.sql"/g) || [];
  assert.equal(entries.length, 84);
});

test('manual SQL export is atomic, SQL Editor compatible and guarded against an existing SGE database', () => {
  assert.match(provisioner, /psql incompatíveis com o SQL Editor/);
  assert.match(provisioner, /sge_manual_preflight/);
  assert.match(provisioner, /n\.nspname = 'public'/);
  assert.match(provisioner, /O schema public não está vazio/);
  assert.match(provisioner, /migrations\.join\("\\n"\)/);
  assert.match(provisioner, /sql: "BEGIN;\\n" \+ preflight/);
  assert.match(provisioner, /verification \+ "\\nCOMMIT;\\n"/);
  assert.match(provisioner, /histórico interno de migrações Supabase/);
  assert.match(provisioner, /CREATE TABLE public\.sge_manual_installation_marker/);
  assert.match(provisioner, /GRANT SELECT ON TABLE public\.sge_manual_installation_marker TO service_role/);
});

test('manual SQL validates core tables, RLS, VIP helpers, transfer RPC, Realtime and Storage', () => {
  assert.match(provisioner, /sge_manual_verify/);
  assert.match(provisioner, /c\.relrowsecurity/);
  assert.match(provisioner, /private\.is_admin_vip\(\)/);
  assert.match(provisioner, /public\.sge_get_reset_generation\(\)/);
  assert.match(provisioner, /public\.sge_transfer_rows\(text,jsonb,text\)/);
  assert.match(provisioner, /tablename = 'notas'/);
  assert.match(provisioner, /id = 'school-assets' AND public = true/);
  assert.match(provisioner, /id = 'academic-year-archives' AND public = false/);
  assert.match(provisioner, /'sge_data_transfer_audit'/);
  assert.match(provisioner, /i\\.indisprimary/);
  assert.match(provisioner, /'sge_sync_changes'/);
});

test('manual verification only accepts the matching immutable manifest marker', () => {
  assert.match(provisioner, /async function verifyManualSchema\(/);
  assert.match(provisioner, /sge_manual_installation_marker\?select=source_commit,migration_count/);
  assert.match(provisioner, /marker\.source_commit !== MIGRATION_SOURCE_COMMIT/);
  assert.match(provisioner, /Number\(marker\.migration_count\) !== MIGRATION_PATHS\.length/);
  assert.match(provisioner, /health\.schema_status = "installed"/);
  assert.match(provisioner, /health\.provisioning_status = "database_ready"/);
  assert.match(provisioner, /action === "verify_manual_schema"/);
  assert.match(provisioner, /action === "export_manual_sql"/);
});

test('manager exposes SQL download, manual verification and the correct Storage instructions', () => {
  assert.match(manager, /Descarregar SQL de preparação manual/);
  assert.match(manager, /provisionerCall\('export_manual_sql'/);
  assert.match(manager, /Já executei o SQL — verificar instalação/);
  assert.match(manager, /provisionerCall\('verify_manual_schema'/);
  assert.match(manager, /O SQL também prepara os dois buckets Storage/);
  assert.match(manager, /URL\.createObjectURL/);
});

test('manager cache and service worker are invalidated for the new UI', () => {
  assert.match(html, /sge-database-manager\.js\?v=supabase-db-manager-v16/);
  assert.match(sw, /-database-manager-20261224-[^"' ]*-v21/);
});
