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

test('manual SQL export is compatible with SQL Editor and guards against existing SGE databases', () => {
  assert.match(provisioner, /psql incompatíveis com o SQL Editor/);
  assert.match(provisioner, /sge_manual_preflight/);
  assert.match(provisioner, /histórico interno de migrações Supabase/);
  assert.match(provisioner, /Instalação manual cancelada para evitar sobrescrever uma base existente/);
  assert.match(provisioner, /migrations\.join\("\\n"\)/);
  assert.match(provisioner, /sql: "BEGIN;\\\\n" \\+ preflight/);
  assert.match(provisioner, /verification \\+ "\\\\nCOMMIT;\\\\n"/);
  assert.match(provisioner, /CREATE TABLE public\.sge_manual_installation_marker/);
  assert.match(provisioner, /GRANT SELECT ON TABLE public\.sge_manual_installation_marker TO service_role/);
});

test('manual SQL export validates critical tables, RLS, VIP helpers, transfer RPC and Realtime before writing marker', () => {
  assert.match(provisioner, /sge_manual_verify/);
  assert.match(provisioner, /c\.relrowsecurity/);
  assert.match(provisioner, /private\.is_admin_vip\(\)/);
  assert.match(provisioner, /public\.sge_get_reset_generation\(\)/);
  assert.match(provisioner, /p\.proname = 'sge_transfer_rows'/);
  assert.match(provisioner, /tablename = 'notas'/);\n  assert.match(provisioner, /id = 'school-assets' AND public = true/);\n  assert.match(provisioner, /id = 'academic-year-archives' AND public = false/);
});

test('manual verification only marks the matching immutable manifest as installed', () => {
  assert.match(provisioner, /async function verifyManualSchema\(/);
  assert.match(provisioner, /sge_manual_installation_marker\?select=source_commit,migration_count/);
  assert.match(provisioner, /marker\.source_commit !== MIGRATION_SOURCE_COMMIT/);
  assert.match(provisioner, /Number\(marker\.migration_count\) !== MIGRATION_PATHS\.length/);
  assert.match(provisioner, /health\.schema_status = "installed"/);
  assert.match(provisioner, /health\.provisioning_status = "database_ready"/);
  assert.match(provisioner, /action === "verify_manual_schema"/);
  assert.match(provisioner, /action === "export_manual_sql"/);
});

test('manager exposes download and verification actions and explains Storage bucket prerequisite', () => {
  assert.match(manager, /Descarregar SQL de preparação manual/);
  assert.match(manager, /provisionerCall\('export_manual_sql'/);
  assert.match(manager, /Já executei o SQL — verificar instalação/);
  assert.match(manager, /provisionerCall\('verify_manual_schema'/);
  assert.match(manager, /academic-year-archives/);
  assert.match(manager, /school-assets/);
  assert.match(manager, /URL\.createObjectURL/);
});

test('manager cache and service worker are invalidated for the new UI', () => {
  assert.match(html, /sge-database-manager\.js\?v=supabase-db-manager-v16/);
  assert.match(sw, /-database-manager-20261224-[^"' ]*-v21/);
});
