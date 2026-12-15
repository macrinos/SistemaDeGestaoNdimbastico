import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261214243000_open_academic_year.sql', import.meta.url), 'utf8');
const transitionSql = readFileSync(new URL('../supabase/migrations/20261214240000_execute_academic_year_transition.sql', import.meta.url), 'utf8');
const lifecycle = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

assert.ok(migration.includes('security invoker'), 'A abertura deve respeitar RLS.');
assert.ok(migration.includes('v_previous_status text;') && migration.includes('v_reconciled_after_open boolean := false;'), 'As variáveis de reconciliação da reabertura têm de estar declaradas antes de compilar a RPC.');
assert.ok(migration.includes('auth.uid() is null or not private.is_admin()'), 'A abertura deve ser exclusiva do administrador.');
assert.ok(migration.includes("v_closure.status<>'archived'"), 'Só se pode abrir depois do arquivo final verificado.');
assert.ok(migration.includes("a.archive_status='verified'"), 'A abertura exige arquivo integral verificado.');
assert.ok(migration.includes("v_current_year is distinct from v_closure.school_year"), 'A abertura não pode substituir um ano activo diferente.');
assert.ok(migration.includes("v_cfg_data #>> '{v,ano}'"), 'A RPC deve validar a configuração cfg/main real.');
assert.ok(migration.includes("jsonb_set(v_cfg_data,'{v,ano}'"), 'A alteração do ano activo deve preservar o restante conteúdo de cfg/main.');
assert.ok(migration.includes("set status='opened',opened_at=now()"), 'O processo anual deve ficar marcado como aberto.');
assert.ok(migration.includes("'academic_year_opened'"), 'A abertura deve ser auditada.');
assert.ok(migration.includes("v_current_enrollments_count<>v_results_count"), 'A abertura deve bloquear Histórico Escolar incompleto.');
assert.ok(migration.includes("t.new_student_id is null or l.id is null or e.id is null or a.id is null"), 'A abertura deve validar o registo operacional, matrícula e ligação histórica do próximo ano.');
assert.ok(migration.includes("t.transition_type not in ('promote','repeat')") && migration.includes('t.new_student_id is not null'), 'Finalistas e resultados sem transição não podem receber nova matrícula.');
assert.ok(migration.includes("next_row.data->>'anoLectivo'=v_closure.next_school_year"), 'A abertura deve detectar registos operacionais indevidos no ano seguinte.');
assert.ok(migration.includes("if v_closure.status='opened' then"), 'A RPC deve ser idempotente.');

assert.ok(transitionSql.includes("v_closure.status in ('transition_ready','archived','opened')"), 'O resumo da transição deve continuar disponível após a abertura.');
assert.ok(lifecycle.includes("rpc('open_academic_year'"), 'A interface deve chamar a RPC de abertura.');
assert.ok(lifecycle.includes("Object.assign(window.S,cfgData.v)"), 'A interface deve sincronizar as definições recebidas do Supabase.');
assert.ok(lifecycle.includes("window._invalidarCache?.('alunos')"), 'A abertura deve invalidar a cache operacional.');
assert.ok(lifecycle.includes("window._iniciarListenerNotasTempoReal?.()"), 'A abertura deve reiniciar o listener de notas para o novo ano.');
assert.ok(lifecycle.includes(".eq('next_school_year',year).in('status',['draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened','reopened','rolled_back'])"), 'O processo aberto deve continuar localizável após mudar o ano activo.');
assert.ok(lifecycle.includes("lastClosureStatus==='opened'"), 'A interface deve reconhecer o estado aberto.');
assert.match(index, /<script\\s+defer\\s+src=[\"']js\\/academic-year-lifecycle\\.js\\?v=[^\"']+[\"'][^>]*><\\/script>/, 'A cache do assistente deve ser renovada através de uma versão não vazia do script.');

console.log('PASS — abertura atómica do ano, cfg/main, validação de matrículas, auditoria, idempotência e interface.');
