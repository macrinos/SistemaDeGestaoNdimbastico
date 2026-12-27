import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migration = readFileSync(
  new URL("../supabase/migrations/20261227171000_academic_history_audit_sequence_guard.sql", import.meta.url),
  "utf8"
);

test("serializa inserções e repara a sequência antes de gerar IDs automáticos", () => {
  assert.match(migration, /create or replace function private\.sge_prepare_academic_history_audit_log_identity\(\)/i);
  assert.match(migration, /pg_advisory_xact_lock\([\s\S]*?sge:academic_history_audit_log:identity/i);
  assert.match(migration, /before insert on public\.academic_history_audit_log\s+for each statement/i);
  assert.match(migration, /pg_get_serial_sequence\([\s\S]*?academic_history_audit_log[\s\S]*?'id'/i);
  assert.match(migration, /select coalesce\(max\(id\), 0\)[\s\S]*?from public\.academic_history_audit_log/i);
  assert.match(migration, /if v_max_id > coalesce\(v_sequence_last, 0\) then[\s\S]*?setval\(v_sequence, v_max_id, true\)/i);
});

test("avança a sequência quando uma reposição fornece IDs explícitos", () => {
  assert.match(migration, /create or replace function private\.sge_advance_academic_history_audit_log_identity\(\)/i);
  assert.match(migration, /before insert on public\.academic_history_audit_log\s+for each row/i);
  assert.match(migration, /if new\.id > coalesce\(v_sequence_last, 0\) then[\s\S]*?setval\(v_sequence, new\.id, true\)/i);
  assert.match(migration, /overriding system value/i) === false;
});

test("as funções de trigger são SECURITY DEFINER e não ficam executáveis por clientes", () => {
  const functions = migration.split(/create or replace function /i).slice(1);
  assert.equal(functions.length, 2);
  for (const definition of functions) {
    assert.match(definition, /security definer/i);
    assert.match(definition, /set search_path = ''/i);
  }
  assert.match(migration, /revoke all on function private\.sge_prepare_academic_history_audit_log_identity\(\)\s+from public, anon, authenticated/i);
  assert.match(migration, /revoke all on function private\.sge_advance_academic_history_audit_log_identity\(\)\s+from public, anon, authenticated/i);
});

test("a migração também repara sequências atrasadas já existentes e pode ser reaplicada", () => {
  assert.match(migration, /drop trigger if exists sge_prepare_academic_history_audit_log_identity/i);
  assert.match(migration, /drop trigger if exists sge_advance_academic_history_audit_log_identity/i);
  assert.match(migration, /lock table public\.academic_history_audit_log in share row exclusive mode/i);
  assert.match(migration, /greatest\(coalesce\(v_sequence_last, 1\), coalesce\(v_max_id, 0\)\)/i);
});
