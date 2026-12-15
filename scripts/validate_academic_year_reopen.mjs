import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const reopen = readFileSync(new URL('../supabase/migrations/20261214250000_reopen_academic_year_closure.sql', import.meta.url), 'utf8');
const begin = readFileSync(new URL('../supabase/migrations/20261214224500_begin_academic_year_closure.sql', import.meta.url), 'utf8');
const transition = readFileSync(new URL('../supabase/migrations/20261214240000_execute_academic_year_transition.sql', import.meta.url), 'utf8');
const open = readFileSync(new URL('../supabase/migrations/20261214243000_open_academic_year.sql', import.meta.url), 'utf8');
const lifecycle = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

assert.ok(reopen.includes('security invoker'), 'A reabertura deve respeitar RLS.');
assert.ok(reopen.includes('auth.uid() is null or not private.is_admin()'), 'A reabertura é exclusiva do administrador.');
assert.ok(reopen.includes("length(trim(p_reason))<10"), 'O motivo da reabertura é obrigatório.');
assert.ok(reopen.includes("v_parent.status not in ('archived','transition_ready','opened')"), 'Só se podem reabrir versões encerradas.');
assert.ok(reopen.includes("a.archive_status='verified'"), 'A versão anterior tem de possuir arquivo verificado.');
assert.ok(reopen.includes("v_parent.status='opened' and v_active_year is distinct from v_parent.next_school_year"), 'A reabertura não pode alterar uma configuração activa divergente.');
assert.ok(reopen.includes("v_parent.status in ('archived','transition_ready') and v_active_year is distinct from v_parent.school_year"), 'A reabertura antes da activação exige que o ano de origem continue activo.');
assert.ok(reopen.includes("v_parent.next_school_year,v_version,'reopened'"), 'A reabertura deve criar uma nova versão.');
assert.ok(reopen.includes('previous_version_id'), 'A nova versão deve apontar para a anterior.');
assert.ok(reopen.includes("set status='superseded'"), 'A versão transition_ready substituída deve deixar de ser a versão activa.');
assert.ok(reopen.includes("'closure_reopened_as_new_version'") && reopen.includes("'closure_reopened'"), 'A reabertura deve auditar a versão anterior e a nova.');

assert.ok(begin.includes('use a reabertura administrativa auditada'), 'O início normal não pode criar versões sem reabertura explícita.');
assert.ok(transition.includes("v_previous_closure_status='opened'"), 'A reconciliação após abertura deve reconhecer a versão anterior aberta.');
assert.ok(transition.includes('preservar as classificações que já foram lançadas'), 'A reconciliação não pode apagar notas do ano activo.');
assert.ok(open.includes("v_previous_status='opened' and v_current_year=v_closure.next_school_year"), 'A reconciliação deve preservar o ano activo já aberto.');

const reopenUi = lifecycle.slice(lifecycle.indexOf('async function reopenCurrentClosure()'), lifecycle.indexOf('async function openNextAcademicYear()'));
assert.ok(reopenUi.includes("lastClosureIsTest||!['transition_ready','archived','opened'].includes(lastClosureStatus)"), 'A reabertura deve estar disponível antes do arquivo final ou depois de fechar o ano.');
assert.ok(reopenUi.includes('window.prompt('), 'A interface deve exigir motivo explícito.');
assert.ok(reopenUi.includes('window.confirm('), 'A criação da nova versão deve exigir confirmação explícita.');
assert.ok(reopenUi.includes("rpc('reopen_academic_year_closure'"), 'A interface deve chamar a RPC auditada.');
assert.ok(reopenUi.includes('analyze(lastClosureSchoolYear)'), 'A reabertura deve reanalisar o ano de origem sem trocar o ano activo.');
assert.ok(lifecycle.includes(".eq('next_school_year',year).in('status',['draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened','reopened','rolled_back'])"), 'A versão reaberta deve continuar localizável após recarregar.');
assert.match(index, /<script\s+defer\s+src=["']js\/academic-year-lifecycle\.js\?v=[^"']+["'][^>]*><\/script>/, 'A cache do assistente deve ser renovada através de uma versão não vazia do script.');

console.log('PASS — reabertura administrativa versionada, motivo obrigatório, auditoria, preservação do ano activo e reconciliação segura.');
