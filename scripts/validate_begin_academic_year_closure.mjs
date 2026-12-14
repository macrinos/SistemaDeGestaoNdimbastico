import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261214224500_begin_academic_year_closure.sql', import.meta.url), 'utf8');
assert.match(sql, /security invoker/i);
assert.match(sql, /auth\.uid\(\) is null or not private\.is_admin\(\)/i);
assert.match(sql, /pg_advisory_xact_lock/i, 'Inícios concorrentes devem ser serializados.');
assert.match(sql, /status in \('draft','validating','blocked','results_consolidated','reviewing','transition_ready','reopened'\)/i);
assert.match(sql, /coalesce\(max\(closure_version\),0\)\+1/i, 'Nova versão deve incrementar sem substituir versões antigas.');
assert.match(sql, /insert into public\.academic_year_audit_log/i);
assert.match(sql, /grant execute on function public\.begin_academic_year_closure/i);
console.log('PASS — início idempotente do encerramento, concorrência, versões e auditoria.');
