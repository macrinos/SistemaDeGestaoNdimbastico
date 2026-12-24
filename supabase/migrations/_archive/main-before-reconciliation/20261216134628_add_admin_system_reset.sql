-- Regista a geração de reset e disponibiliza a operação exclusivamente
-- à Edge Function com service_role. Não executa qualquer reset nesta migração.
create table if not exists public.sge_system_reset_state (
  id boolean primary key default true check (id = true),
  generation bigint not null default 0,
  reset_at timestamptz,
  reset_by uuid references auth.users(id) on delete set null,
  report jsonb not null default '{}'::jsonb
);

insert into public.sge_system_reset_state(id,generation)
values (true,0)
on conflict (id) do nothing;

alter table public.sge_system_reset_state enable row level security;
drop policy if exists sge_system_reset_state_read_authenticated on public.sge_system_reset_state;
create policy sge_system_reset_state_read_authenticated
  on public.sge_system_reset_state for select to authenticated using (true);
grant select on public.sge_system_reset_state to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.sge_system_reset_state from anon, authenticated;

create or replace function public.sge_execute_system_reset(p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare v_generation bigint; v_counts jsonb := '{}'::jsonb; v_n bigint;
begin
 if p_admin_id is null or not exists (
  select 1 from public.profiles where id=p_admin_id and role='admin' and status='active'
 ) then raise exception 'Administrador activo não validado.'; end if;
 perform set_config('sge.allow_reset','on',true);

 delete from public.academic_year_results; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_results',v_n);
 delete from public.academic_year_identity_reviews; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_identity_reviews',v_n);
 delete from public.academic_year_transitions; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_transitions',v_n);
 delete from public.academic_year_archives; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_archives',v_n);
 delete from public.academic_year_audit_log; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_audit_log',v_n);
 delete from public.academic_year_test_snapshots; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_test_snapshots',v_n);
 delete from public.academic_year_closures; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_year_closures',v_n);
 delete from public.academic_history_grades; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_grades',v_n);
 delete from public.academic_history_enrollments; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_enrollments',v_n);
 delete from public.academic_history_student_links; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_student_links',v_n);
 delete from public.academic_history_import_rows; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_import_rows',v_n);
 delete from public.academic_history_import_row_archive; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_import_row_archive',v_n);
 delete from public.academic_history_imports; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_imports',v_n);
 delete from public.academic_history_audit_log; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_audit_log',v_n);
 delete from public.academic_history_students; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('academic_history_students',v_n);
 delete from public.certificado_medias_ciclo; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('certificado_medias_ciclo',v_n);
 delete from public.notas; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('notas',v_n);
 delete from public.alunos; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('alunos',v_n);
 delete from public.historico; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('historico',v_n);
 delete from public.comunicados_store; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('comunicados_store',v_n);
 delete from public.chat_comunicados; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('chat_comunicados',v_n);
 delete from public.msgs_conversas; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('msgs_conversas',v_n);
 delete from public.conversas_privadas; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('conversas_privadas',v_n);
 delete from public.typing_indicators; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('typing_indicators',v_n);
 delete from public.teachers; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('teachers',v_n);
 delete from public.teacher_permissions where user_id <> p_admin_id; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('teacher_permissions',v_n);
 delete from public.users where id <> p_admin_id::text; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('users',v_n);
 delete from public.profiles where id <> p_admin_id; get diagnostics v_n=row_count; v_counts:=v_counts||jsonb_build_object('profiles',v_n);

 update public.sge_system_reset_state set generation=generation+1,reset_at=now(),reset_by=p_admin_id,report=v_counts
 where id=true returning generation into v_generation;

 return jsonb_build_object('generation',v_generation,'counts',v_counts,
 'preserved',jsonb_build_array('conta do administrador','public.cfg','public.config','public.school_settings','insígnia e recursos em school-assets','currículos e disciplinas-base'));
end;
$function$;

revoke all on function public.sge_execute_system_reset(uuid) from public, anon, authenticated;
grant execute on function public.sge_execute_system_reset(uuid) to service_role;
