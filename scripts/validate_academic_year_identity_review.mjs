import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migrationBase = readFileSync(new URL('../supabase/migrations/20261214230000_academic_year_identity_review.sql', import.meta.url), 'utf8');
const guardMigration = readFileSync(new URL('../supabase/migrations/20261215120000_academic_year_final_audit_guards.sql', import.meta.url), 'utf8');
const repeatOutcomeMigration = readFileSync(new URL('../supabase/migrations/20261215130000_academic_year_repeat_decision_outcomes.sql', import.meta.url), 'utf8');
const migration = migrationBase + '\n' + guardMigration + '\n' + repeatOutcomeMigration;
const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');

for (const fn of [
  'prepare_academic_year_identity_reviews',
  'get_academic_year_identity_reviews',
  'resolve_academic_year_identity',
  'get_academic_year_transition_reviews',
  'approve_academic_year_repeat',
  'reject_academic_year_repeat'
]) assert.ok(migration.includes('function public.' + fn), 'RPC ausente: ' + fn);

assert.equal(migrationBase.split(String.fromCharCode(36).repeat(2)).length - 1, 10, 'As cinco RPCs originais devem manter delimitadores SQL completos.');
assert.equal(guardMigration.split(String.fromCharCode(36).repeat(2)).length - 1, 4, 'As duas RPCs adicionais de auditoria devem ter delimitadores SQL completos.');
assert.equal(repeatOutcomeMigration.split(String.fromCharCode(36).repeat(2)).length - 1, 4, 'A decisão negativa e a RPC de transição actualizada devem ter delimitadores SQL completos.');
assert.ok(migration.includes('security invoker'), 'As RPCs devem respeitar RLS.');
assert.ok(migration.includes('auth.uid() is null or not private.is_admin()'), 'As operações devem exigir administrador autenticado.');
assert.ok(migration.includes('from public.academic_history_student_links l'), 'Ligações históricas já confirmadas devem ter prioridade.');
assert.ok(migration.includes("process_number_normalized = v_result.result_data->>'process_number_normalized'"), 'A proposta deve priorizar o número de processo normalizado.');
assert.ok(migration.includes("full_name_normalized = v_result.result_data->>'full_name_normalized'"), 'O nome exacto só pode ser a segunda hipótese.');
assert.ok(migration.includes("'ambiguous' else 'pending'"), 'Candidatos ambíguos devem permanecer pendentes.');
assert.ok(migration.includes('insert into public.academic_history_student_links'), 'A resolução deve ligar a identidade permanente ao aluno operacional.');
assert.ok(migration.includes('on conflict (current_student_id,current_school_year) do nothing'), 'A ligação deve impedir duplicação por aluno/ano.');
assert.ok(migration.includes('Já existe uma identidade histórica com este número de processo'), 'Não deve criar duplicados quando o número de processo já existe.');
assert.ok(migration.includes("'repeat_approved'"), 'A aprovação de repetência deve actualizar os indicadores do processo.');
assert.ok(migration.includes('identity_resolved'), 'A decisão de identidade deve gerar auditoria.');
assert.ok(migration.includes("v_result.final_status <> 'reprovado'"), 'Só resultados finais reprovados podem ser autorizados a repetir.');
assert.ok(migration.includes('Recursos e situações por apurar continuam pendentes'), 'Recursos não podem ser convertidos automaticamente em repetência.');
assert.match(migration, /v_closure\.status <> 'reviewing'[\s\S]*A revisão administrativa deste encerramento já não está activa/i, 'A aprovação de repetência deve bloquear versões superseded, arquivadas ou abertas.');


assert.ok(js.includes('resumeCurrentClosure'), 'A revisão persistente deve poder ser retomada depois de recarregar a página.');
assert.ok(js.includes('ayl-resume'), 'A interface deve expor a retoma do processo existente.');
assert.ok(js.includes('prepare_academic_year_identity_reviews'), 'A interface deve preparar candidatos.');
assert.ok(js.includes('get_academic_year_identity_reviews'), 'A interface deve consultar a fila de revisão.');
assert.ok(js.includes('data-ayl-link'), 'A opção de associação deve continuar disponível após pesquisa manual.');
assert.ok(js.includes('search_academic_history_candidates'), 'A Secretaria deve poder pesquisar manualmente outras identidades existentes.');
assert.ok(js.includes('resolve_academic_year_identity'), 'A interface deve permitir associar/criar identidade.');
assert.ok(js.includes('get_academic_year_transition_reviews'), 'A interface deve consultar as reprovações pendentes.');
assert.ok(js.includes('approve_academic_year_repeat'), 'A interface deve permitir aprovar repetência.');
assert.ok(migration.includes('repeat_not_authorized'), 'A decisão de não autorizar repetência deve gerar auditoria própria.');
assert.ok(migration.includes("transition_type='no_continuation'"), 'A decisão negativa deve criar um destino sem matrícula.');
assert.ok(js.includes('reject_academic_year_repeat'), 'A interface deve permitir não autorizar a continuidade.');
assert.ok(js.includes('Não autorizar continuidade'), 'A interface deve apresentar a decisão negativa.');

assert.ok(js.includes('normalizeIdentityBirthDate'), 'A data de nascimento deve ser normalizada antes de criar uma identidade.');
assert.ok(js.includes('process_number_normalized:normalizeIdentityProcess'), 'Os resultados devem preservar o número de processo normalizado.');
assert.ok(js.includes('full_name_normalized:normalizeIdentityName'), 'Os resultados devem preservar o nome normalizado.');
assert.ok(js.includes('Nenhuma associação é automática'), 'A UI deve deixar explícito que a associação depende de decisão humana.');
assert.ok(js.includes('Ainda não foi criada matrícula'), 'A aprovação de repetência não pode criar matrícula.');

console.log('PASS — identidade histórica, revisão administrativa, controlo de repetência e auditoria.');
