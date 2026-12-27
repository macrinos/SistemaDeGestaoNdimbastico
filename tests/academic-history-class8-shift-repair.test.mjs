import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migration = readFileSync(
  new URL("../supabase/migrations/20261227175715_repair_academic_history_class8_shift_2025_2026.sql", import.meta.url),
  "utf8"
);

test("a recuperação é limitada à 8.ª classe de 2025/2026 e às turmas B–K", () => {
  assert.match(migration, /source_school_year = '2025\/2026'/i);
  assert.match(migration, /source_class_code = '8'/i);
  assert.match(migration, /array\['B','C','D','E','F','G','H','I','J','K'\]/i);
  assert.match(migration, /i\.import_status = 'committed'/i);
  assert.match(migration, /i\.source_shift[\s\S]*?Manhã/i);
});

test("a função exige sessão autenticada, permissão de gestão e controlo VIP", () => {
  assert.match(migration, /security invoker/i);
  assert.match(migration, /auth\.uid\(\) is null or not private\.can_manage_academic_history\(\)/i);
  assert.match(migration, /public\.sge_check_log_operation\('academic_history_write'\)/i);
  assert.match(migration, /grant execute on function public\.sge_repair_academic_history_class8_2025_2026_shift\(\) to authenticated/i);
  assert.match(migration, /revoke all on function public\.sge_repair_academic_history_class8_2025_2026_shift\(\) from public, anon/i);
  assert.doesNotMatch(migration, /security definer/i);
});

test("a validação bloqueia importações ambíguas, contagens divergentes e matrículas fora da importação", () => {
  assert.match(migration, /if v_import_count <> 1 then/i);
  assert.match(migration, /v_total <> v_import\.accepted_rows/i);
  assert.match(migration, /v_total <> v_morning \+ v_afternoon/i);
  assert.match(migration, /v_unmatched <> 0/i);
  assert.match(migration, /for update/i);
});

test("a operação altera exclusivamente shift e audita cada matrícula", () => {
  assert.match(migration, /set shift = 'Tarde'\s+where id = v_row\.id/i);
  assert.doesNotMatch(migration, /set\s+shift\s*=\s*'Tarde'\s*,/i);
  assert.match(migration, /insert into public\.academic_history_audit_log/i);
  assert.match(migration, /before_data, after_data, reason, actor_id/i);
  assert.match(migration, /'grades_modified', 0/i);
  assert.doesNotMatch(migration, /academic_history_grades/i);
  assert.doesNotMatch(migration, /delete\s+from/i);
});

test("a execução repetida é idempotente e mantém o turno já corrigido", () => {
  assert.match(migration, /where lower\(btrim\(coalesce\(e\.shift,''\)\)\) = lower\('Manhã'\)/i);
  assert.match(migration, /'already_tarde', v_afternoon/i);
  assert.match(migration, /'enrollments_updated', v_updated/i);
});
