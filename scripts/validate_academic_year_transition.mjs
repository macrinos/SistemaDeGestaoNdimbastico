import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261214240000_execute_academic_year_transition.sql', import.meta.url), 'utf8');
const finalOutcomes = readFileSync(new URL('../supabase/migrations/20261215130000_academic_year_repeat_decision_outcomes.sql', import.meta.url), 'utf8');
const lifecycle = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
const history = readFileSync(new URL('../js/academic-history.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

assert.ok(migration.includes('security invoker'), 'A RPC de transição deve respeitar RLS.');
assert.ok(/select\s+status\s+into\s+v_previous_closure_status[\s\S]+?where id=v_closure\.previous_version_id/i.test(migration), 'A transição deve recuperar o estado da versão anterior ao reabrir.');
assert.ok(migration.includes('auth.uid() is null or not private.is_admin()'), 'Apenas o administrador pode executar a transição.');
assert.ok(migration.includes("v_closure.status<>'reviewing'"), 'A revisão administrativa tem de anteceder a materialização.');
assert.ok(migration.includes('v_new_enrollment_was_existing := false;'), 'O estado de existência da matrícula seguinte deve ser reiniciado em cada aluno para não contaminar a auditoria da matrícula corrente.');
assert.ok(migration.includes("v_closure.status in ('transition_ready','archived','opened')"), 'A repetição da transição deve ser idempotente depois da materialização e do arquivo.');
assert.ok(!migration.includes("a.archive_status='verified'"), 'A materialização deve anteceder o arquivo final.');
assert.ok(migration.includes("identity_status not in ('linked','created_new')"), 'Identidades pendentes bloqueiam a transição.');
assert.ok(migration.includes("t.review_status='pending' or t.transition_type in ('manual_review','pending')"), 'Revisões pendentes bloqueiam a transição.');
assert.ok(migration.includes("v_council := coalesce(v_closure.council_decisions_snapshot"), 'As decisões oficiais do Conselho têm de ser lidas da fotografia congelada no encerramento.');
assert.ok(migration.includes("v_result.result_data->'grades'"), 'As notas devem vir da fotografia consolidada, não de uma leitura operacional posterior.');
assert.ok(!migration.includes('from public.notas n'), 'A materialização não pode divergir das notas fotografadas na consolidação.');
assert.ok(migration.includes("from public.academic_history_curriculum_disciplines d"), 'As classificações são mapeadas pelo currículo central.');
assert.ok(migration.includes('upsert_academic_year_grades_batch') && migration.includes('jsonb_to_recordset(p_grades)'), 'As classificações devem ser gravadas em lote por aluno.');
assert.ok(migration.includes('having count(*)>1'), 'O lote deve rejeitar componentes duplicadas antes do upsert.');
assert.ok(migration.includes('cross join lateral'), 'As notas e decisões devem ser agrupadas numa leitura por currículo.');
assert.ok(migration.includes("case when lower(name_match.note_name) like '%fran%' then 'francês' else 'inglês' end"), 'As decisões do Conselho devem reconhecer os aliases da língua estrangeira correcta.');
assert.ok(!migration.includes('private.upsert_academic_year_grade('), 'A transição não pode executar uma chamada SQL por cada classificação.');
assert.ok(migration.includes("'FINAL'"), 'A nota oficial final deve ser preservada separadamente da MFD.');
assert.ok(migration.includes("'MT1'") && migration.includes("'MT2'") && migration.includes("'MT3'") && migration.includes("'MFD'") && migration.includes("'NE'") && migration.includes("'REC'"), 'As componentes de classificação devem ser preservadas.');
assert.ok(migration.includes("v_result.final_status='aprovado' and v_official is null"), 'Não pode existir aprovação sem nota final oficial por disciplina.');
assert.ok(migration.includes("v_transition.transition_type='finalist'"), 'Os finalistas são tratados separadamente.');
assert.ok(migration.includes("if v_transition.transition_type not in ('promote','repeat') then"), 'Finalistas e outros resultados não recebem matrícula do próximo ano.');
assert.ok(finalOutcomes.includes("t.transition_type='no_continuation' and t.review_status='rejected'"),
  'A transição deve aceitar decisão administrativa negativa sem matrícula para um reprovado.');
assert.ok(finalOutcomes.includes("'no_continuation'"), 'A decisão negativa deve ser reconhecida como destino sem matrícula.');
assert.ok(finalOutcomes.includes("check (transition_type in ('promote','repeat','finalist','manual_review','transfer','dropout','void','pending','no_continuation'))"),
  'O esquema deve permitir o destino administrativo sem continuidade.');

assert.ok(migration.includes("data->>'masterId'=v_master_id"), 'A identidade operacional masterId deve ser preservada e verificada.');
assert.ok(migration.includes("'anoLectivo',v_closure.next_school_year"), 'O novo registo operacional deve pertencer ao ano seguinte.');
assert.ok(migration.includes("'year_transition'"), 'A ligação histórica do novo ano deve identificar a transição.');
assert.ok(migration.includes("max(attempt_number),0)+1"), 'As tentativas de repetência devem ser numeradas.');
assert.ok(migration.includes("set status='transition_ready'"), 'A transição deve terminar em estado próprio, sem abrir automaticamente o ano.');
assert.ok(migration.includes("if v_closure.status in ('transition_ready','archived','opened') then"), 'A execução tem de ser idempotente.');

assert.ok(lifecycle.includes("rpc('execute_academic_year_transition'"), 'A interface deve chamar a RPC transaccional.');
assert.ok(lifecycle.includes('window.confirm('), 'A criação das novas matrículas exige confirmação explícita.');
assert.ok(lifecycle.includes("lastClosureStatus='transition_ready'"), 'A interface deve reflectir o estado concluído.');
assert.ok(history.includes("else if(type==='FINAL')by[key].final=g.grade_value"), 'O Histórico Escolar deve ler a nota oficial FINAL.');
assert.ok(history.includes('_historicMFD:g.mfd'), 'Os Termos devem preservar a MFD histórica original.');
assert.ok(history.includes('_historicFinal:g.final??null'), 'A nota FINAL oficial deve permanecer disponível separadamente da MFD.');
assert.ok(history.includes('Number.isFinite(finalArquivada)'), 'Os Certificados devem preferir a nota FINAL oficial arquivada quando existe.');
assert.ok(history.includes('<th>Final oficial</th>'), 'A consulta do Histórico Escolar deve distinguir MFD de nota final oficial.');
assert.ok(index.includes('academic-year-lifecycle.js?v=20261215-entryfix2'), 'A referência actual do assistente deve renovar a cache.');
assert.ok(index.includes('academic-history.js?v=20261215-archive-transition-incomplete1'), 'A referência actual do Histórico Escolar deve renovar a cache após a integração do relatório.');
assert.ok(index.includes('20261214-official-final1'), 'A cache da nota final oficial deve continuar renovada.');

console.log('PASS — transição transaccional, arquivo prévio, identidades, classificações oficiais, finalistas, idempotência e interface.');
