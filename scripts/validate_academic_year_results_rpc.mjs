import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261214223000_consolidate_academic_year_results.sql', import.meta.url), 'utf8')
  + '\n' + readFileSync(new URL('../supabase/migrations/20261215120000_academic_year_final_audit_guards.sql', import.meta.url), 'utf8');
assert.match(sql, /security invoker/i, 'A RPC deve respeitar RLS do chamador.');
assert.match(sql, /auth\.uid\(\) is null or not private\.is_admin\(\)/i, 'A RPC deve exigir administrador autenticado.');
assert.match(sql, /v_closure.status not in \('draft','validating','blocked','results_consolidated','reopened'\)/i, 'A consolidação pode ser actualizada enquanto a revisão administrativa ainda não começou.');
assert.match(sql, /grant select, insert, update, delete on public\.academic_year_identity_reviews to authenticated/i, 'A reconsolidação precisa de privilégios CRUD protegidos por RLS de administrador.');
assert.match(sql, /delete from public\.academic_year_identity_reviews where closure_id = p_closure_id/i, 'A reconsolidação deve limpar revisões pendentes antigas para não manter ligações obsoletas.');
assert.match(sql, /for update/i, 'O processo deve ser bloqueado durante a consolidação concorrente.');
assert.match(sql, /jsonb_array_elements\(p_results\)/i, 'A RPC deve validar a lista de resultados.');
assert.match(sql, /count\(distinct e->>'current_student_id'\)/i, 'A RPC deve rejeitar alunos repetidos.');
assert.match(sql, /Apenas alunos aprovados na 9\.ª Classe ou no 2\.º Ano EJA podem ser finalistas/i, 'A regra de finalistas deve ser imposta na base de dados.');
assert.match(sql, /Revisão administrativa obrigatória antes de qualquer matrícula/i, 'Reprovados devem aguardar revisão administrativa.');
assert.match(sql, /delete from public\.academic_year_results where closure_id = p_closure_id/i, 'A substituição da consolidação deve limitar-se à mesma versão e ser transaccional.');
assert.match(sql, /jsonb_typeof\(p_council_decisions\) <> 'array'/i, 'A fotografia das decisões do Conselho deve ser validada como lista JSON.');
assert.match(sql, /council_decisions_snapshot=p_council_decisions/i, 'As decisões oficiais do Conselho devem ser congeladas com os resultados.');
assert.match(sql, /grant execute on function public\.consolidate_academic_year_results\(uuid,text,text,jsonb,jsonb,jsonb\)/i, 'A assinatura da RPC deve incluir a fotografia das decisões do Conselho.');
assert.match(sql, /insert into public\.academic_year_audit_log/i, 'A consolidação deve gerar auditoria na mesma transacção.');

assert.match(sql, /count\(\*\) into v_current_student_count[\s\S]*v_current_student_count <> jsonb_array_length\(p_results\)/i,
  'A consolidação deve detectar alunos adicionados ou removidos depois da análise.');
assert.match(sql, /student_snapshot[\s\S]*\(a\.data - 'id'\) is not distinct from/i,
  'A consolidação deve comparar a fotografia integral de cada aluno com a fonte actual.');
assert.match(sql, /jsonb_agg\(jsonb_build_object\('id',n\.id::text\) \|\| n\.data order by n\.id::text collate "C"\)/i,
  'A consolidação deve comparar as classificações completas por aluno com as notas actuais.');
assert.match(sql, /sge_conselho_decisoes_ano\(p_school_year\)[\s\S]*v_current_council is distinct from p_council_decisions/i,
  'A RPC deve confirmar que as decisões do Conselho não mudaram dentro da transacção.');
assert.match(sql, /v_current_note_count <> v_snapshot_note_count/i,
  'A consolidação deve detectar classificações novas ou removidas depois da análise.');

console.log('PASS — RPC transaccional, autorização, duplicados, finalistas, revisão, fotografia do Conselho e auditoria.');
