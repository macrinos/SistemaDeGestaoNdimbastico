import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261214230000_academic_year_identity_review.sql', import.meta.url), 'utf8');
const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');

for (const fn of [
  'prepare_academic_year_identity_reviews',
  'get_academic_year_identity_reviews',
  'resolve_academic_year_identity',
  'get_academic_year_transition_reviews',
  'approve_academic_year_repeat'
]) {
  assert.match(migration, new RegExp('function public\\.' + fn, 'i'), 'RPC ausente: ' + fn);
}
assert.match(migration, /security invoker/i, 'As RPCs devem respeitar RLS.');
assert.match(migration, /auth\\.uid\\(\\) is null or not private\\.is_admin\\(\\)/i, 'As operações devem exigir administrador autenticado.');
assert.match(migration, /process_number_normalized = v_result\\.result_data->>'process_number_normalized'/i, 'A proposta deve priorizar o número de processo normalizado.');
assert.match(migration, /full_name_normalized = v_result\\.result_data->>'full_name_normalized'/i, 'O nome exacto só pode ser a segunda hipótese.');
assert.match(migration, /identity_status = case when cardinality[\\s\\S]*'ambiguous' else 'pending'/i, 'Candidatos ambíguos devem permanecer pendentes.');
assert.match(migration, /insert into public\\.academic_history_student_links/i, 'A resolução deve ligar a identidade permanente ao aluno operacional.');
assert.match(migration, /on conflict \\(current_student_id,current_school_year\\) do nothing/i, 'A ligação deve impedir duplicação por aluno/ano.');
assert.match(migration, /identity_resolved/i, 'A decisão de identidade deve gerar auditoria.');
assert.match(migration, /v_result\\.final_status <> 'reprovado'/i, 'Só resultados finais reprovados podem ser autorizados a repetir.');
assert.match(migration, /Resources? e situações por apurar continuam pendentes/i, 'Recursos não podem ser convertidos automaticamente em repetência.');

assert.match(js, /prepare_academic_year_identity_reviews/, 'A interface deve preparar candidatos.');
assert.match(js, /get_academic_year_identity_reviews/, 'A interface deve consultar a fila de revisão.');
assert.match(js, /resolve_academic_year_identity/, 'A interface deve permitir associar/criar identidade.');
assert.match(js, /get_academic_year_transition_reviews/, 'A interface deve consultar as reprovações pendentes.');
assert.match(js, /approve_academic_year_repeat/, 'A interface deve permitir aprovar repetência.');
assert.match(js, /process_number_normalized:normalizeIdentityProcess/, 'Os resultados devem preservar o número de processo normalizado.');
assert.match(js, /full_name_normalized:normalizeIdentityName/, 'Os resultados devem preservar o nome normalizado.');
assert.match(js, /Nenhuma associação é automática/, 'A UI deve deixar explícito que a associação depende de decisão humana.');
assert.match(js, /Ainda não foi criada matrícula/, 'A aprovação de repetência não pode criar matrícula.');

console.log('PASS — identidade histórica, revisão administrativa, controlo de repetência e auditoria.');
