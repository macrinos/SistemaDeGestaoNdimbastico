import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(
  new URL('../supabase/migrations/20261215140000_academic_year_test_rollback.sql', import.meta.url),
  'utf8'
);
const ui = await readFile(
  new URL('../js/academic-year-lifecycle.js', import.meta.url),
  'utf8'
);
const databaseTest = await readFile(
  new URL('../supabase/tests/academic_year_rollback_integrity.sql', import.meta.url),
  'utf8'
);

const requiredSql = [
  'academic_year_test_snapshots',
  'private.capture_academic_year_test_snapshot',
  'academic_year_test_snapshot_after_insert',
  'academic_year_test_snapshot_before_update',
  "new.status<>'rolled_back'",
  "snapshot_status='sealed'",
  'public.begin_academic_year_test_closure',
  'public.get_academic_year_test_state',
  'is_test=true',
  'private.guard_academic_year_test_scope_mutation',
  'academic_year_test_guard_alunos',
  'academic_year_test_guard_history_links',
  'academic_year_test_guard_history_enrollments',
  'academic_year_test_guard_history_grades',
  'academic_year_test_guard_history_students',
  'academic_year_test_guard_import_rows',
  'academic_year_test_guard_cfg',
  "set_config('app.academic_year_test_closure_id'",
  'private.refresh_academic_year_test_snapshot_after_identity_review',
  'public.rollback_academic_year_test',
  'is_test_archive=true',
  'v_current is distinct from v_snapshot.after_snapshot',
  "snapshot_status='blocked'",
  "status='rolled_back'",
  "'academic_history_student_links'",
  'public.academic_history_enrollments',
  'public.academic_history_grades',
  'public.academic_history_students',
  'public.academic_history_import_rows',
  'ir.proposed_student_id=any(v_created_identity_ids)',
  "set data=v_before->'cfg'->'data'",
  "'archive_retained',true",
  "'audit_retained',true"
];

for (const fragment of requiredSql) {
  assert.ok(migration.includes(fragment), `Migração de reversão sem salvaguarda obrigatória: ${fragment}`);
}

assert.equal((migration.match(/\$\$/g) || []).length % 2, 0, 'Blocos PL/pgSQL com delimitadores $$ desequilibrados.');
assert.ok(!/drop\s+table\s+public\.academic_year_(?:closures|results|archives|audit_log)/i.test(migration),
  'A migração não pode eliminar tabelas do ciclo anual.');
assert.ok(!/delete\s+from\s+public\.academic_year_audit_log/i.test(migration),
  'A reversão nunca pode apagar a auditoria.');
assert.ok(!/delete\s+from\s+public\.academic_year_archives/i.test(migration),
  'A reversão nunca pode apagar o registo do arquivo.');

assert.ok(databaseTest.trimStart().startsWith('-- Teste de integração'), 'O teste SQL deve identificar o seu objectivo.');
assert.match(databaseTest, /^--[\s\S]*?begin;/i, 'O teste SQL deve iniciar numa transacção.');
assert.match(databaseTest, /rollback;\s*$/i, 'O teste SQL deve terminar com ROLLBACK.');
for (const check of ['restore_student','restore_history_link','restore_enrollment','restore_grade','parallel_write_guard','snapshot_mismatch_guard','audit_preserved']) {
  assert.ok(databaseTest.includes(check), `O teste SQL não cobre ${check}.`);
}

assert.ok(ui.includes("rpc(requestedTestMode?'begin_academic_year_test_closure'"), 
  'A interface não activa o modo experimental explícito.');
assert.ok(ui.includes('id="ayl-test-mode"'), 'A interface não oferece a opção de teste reversível.');
assert.ok(ui.includes("rpc('get_academic_year_test_state'"), 'A interface deve consultar o estado do snapshot por RPC.');
assert.ok(!ui.includes("from('academic_year_test_snapshots')"), 'A tabela interna de snapshots não deve depender de exposição directa na Data API.');
assert.ok(ui.includes("rpc('rollback_academic_year_test'"),
  'A interface não chama a RPC de reversão.');
assert.ok(ui.includes('id="ayl-rollback-test"'),
  'A interface não expõe o controlo de reversão.');
assert.ok(ui.includes('Reverter execução experimental'),
  'O controlo não identifica claramente a reversão experimental.');
assert.ok(ui.includes('lastClosureStatus=\'rolled_back\''),
  'A interface não reflecte o estado revertido.');
assert.ok(ui.includes("'rolled_back'"), 'A retoma do processo não reconhece o estado revertido.');

// Modelo de integridade usado pelo contrato: qualquer diferença na fotografia final
// (incluindo notas, matrículas, alunos ou cfg/main) tem de bloquear a restauração.
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
};
const sameSnapshot = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

const finalSnapshot = {
  alunos: [{ id: 'aluno-1', data: { anoLectivo: '2025/2026', classe: '7' } }],
  links: [{ id: 'link-1', current_school_year: '2025/2026' }],
  enrollments: [{ id: 'mat-1', school_year: '2025/2026', final_status: 'aprovado' }],
  grades: [{ id: 'nota-1', grade_value: 14 }],
  cfg: { id: 'main', data: { v: { ano: '2026/2027' } } }
};

assert.equal(sameSnapshot(finalSnapshot, structuredClone(finalSnapshot)), true,
  'Uma fotografia inalterada deve permitir a reversão.');

for (const mutate of [
  snapshot => { snapshot.grades[0].grade_value = 15; },
  snapshot => { snapshot.alunos[0].data.classe = '8'; },
  snapshot => { snapshot.enrollments[0].final_status = 'reprovado'; },
  snapshot => { snapshot.links.push({ id: 'link-posterior' }); },
  snapshot => { snapshot.cfg.data.v.ano = '2027/2028'; },
  snapshot => { snapshot.alunos.push({ id: 'aluno-posterior' }); }
]) {
  const changed = structuredClone(finalSnapshot);
  mutate(changed);
  assert.equal(sameSnapshot(finalSnapshot, changed), false,
    'Uma alteração posterior tem de ser detectada e bloquear a reversão.');
}

console.log('Reversão do Ano Lectivo: contrato SQL/UI e 7 cenários de integridade aprovados.');
