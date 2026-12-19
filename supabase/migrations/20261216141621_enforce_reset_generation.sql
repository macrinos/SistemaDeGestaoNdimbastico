-- Impede que clientes com uma geração anterior ao último reset escrevam
-- directamente nas tabelas operacionais via PostgREST.
create or replace function public.sge_enforce_reset_generation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_generation bigint;
  v_header text;
  v_client_generation bigint;
begin
  -- A operação transaccional de reset é a única excepção; a variável é local
  -- à transacção e não pode ser activada por um cliente PostgREST normal.
  if current_setting('sge.allow_reset', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select generation into v_generation
    from public.sge_system_reset_state
   where id = true;

  v_header := coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-sge-generation';

  if v_header is null or v_header !~ '^[0-9]+$' then
    raise exception using
      errcode = '42501',
      message = 'SGE_RESET_GENERATION_REQUIRED',
      detail = 'O cliente tem de validar a geração de segurança antes de escrever.';
  end if;

  v_client_generation := v_header::bigint;
  if v_generation is null or v_client_generation <> v_generation then
    raise exception using
      errcode = '42501',
      message = 'SGE_RESET_GENERATION_MISMATCH',
      detail = 'A geração local é antiga. Recarregue a aplicação e sincronize novamente.';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.sge_enforce_reset_generation() from public;

do $$
declare
  v_name text;
  v_table regclass;
  v_tables text[] := array[
    'alunos','notas','users','profiles','historico','certificado_medias_ciclo',
    'teachers','teacher_permissions','chat_comunicados','comunicados_store',
    'conversas_privadas','msgs_conversas','typing_indicators',
    'academic_history_students','academic_history_grades','academic_history_enrollments',
    'academic_history_student_links','academic_history_imports','academic_history_import_rows',
    'academic_history_import_row_archive','academic_history_audit_log',
    'academic_year_archives','academic_year_audit_log','academic_year_closures',
    'academic_year_identity_reviews','academic_year_results','academic_year_test_snapshots',
    'academic_year_transitions'
  ];
begin
  foreach v_name in array v_tables loop
    v_table := to_regclass('public.' || v_name);
    if v_table is not null then
      execute format('drop trigger if exists sge_reset_generation_guard on %s', v_table);
      execute format(
        'create trigger sge_reset_generation_guard before insert or update or delete on %s for each row execute function public.sge_enforce_reset_generation()',
        v_table
      );
    end if;
  end loop;
end;
$$;

-- A rotina privilegiada de reset activa a excepção apenas dentro da sua
-- transacção; o incremento da geração invalida imediatamente todos os clientes
-- que continuem a usar o cabeçalho anterior.
create or replace function public.sge_execute_system_reset(p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_generation bigint;
  v_counts jsonb := '{}'::jsonb;
  v_n bigint;
begin
  if p_admin_id is null or not exists (
    select 1 from public.profiles
    where id = p_admin_id and role = 'admin' and status = 'active'
  ) then
    raise exception 'Administrador activo não validado.';
  end if;

  perform set_config('sge.allow_reset','on',true);

  delete from public.academic_year_results;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_results',v_n);
  delete from public.academic_year_identity_reviews;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_identity_reviews',v_n);
  delete from public.academic_year_transitions;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_transitions',v_n);
  delete from public.academic_year_archives;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_archives',v_n);
  delete from public.academic_year_audit_log;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_audit_log',v_n);
  delete from public.academic_year_test_snapshots;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_test_snapshots',v_n);
  delete from public.academic_year_closures;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_year_closures',v_n);

  delete from public.academic_history_grades;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_grades',v_n);
  delete from public.academic_history_enrollments;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_enrollments',v_n);
  delete from public.academic_history_student_links;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_student_links',v_n);
  delete from public.academic_history_import_rows;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_import_rows',v_n);
  delete from public.academic_history_import_row_archive;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_import_row_archive',v_n);
  delete from public.academic_history_imports;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_imports',v_n);
  delete from public.academic_history_audit_log;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_audit_log',v_n);
  delete from public.academic_history_students;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('academic_history_students',v_n);

  delete from public.certificado_medias_ciclo;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('certificado_medias_ciclo',v_n);
  delete from public.notas;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('notas',v_n);
  delete from public.alunos;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('alunos',v_n);
  delete from public.historico;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('historico',v_n);
  delete from public.comunicados_store;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('comunicados_store',v_n);
  delete from public.chat_comunicados;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('chat_comunicados',v_n);
  delete from public.msgs_conversas;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('msgs_conversas',v_n);
  delete from public.conversas_privadas;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('conversas_privadas',v_n);
  delete from public.typing_indicators;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('typing_indicators',v_n);
  delete from public.teachers;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('teachers',v_n);
  delete from public.teacher_permissions where user_id <> p_admin_id;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('teacher_permissions',v_n);
  delete from public.users where id <> p_admin_id::text;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('users',v_n);
  delete from public.profiles where id <> p_admin_id;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('profiles',v_n);

  update public.sge_system_reset_state
     set generation = generation + 1,
         reset_at = now(),
         reset_by = p_admin_id,
         report = v_counts
   where id = true
   returning generation into v_generation;

  return jsonb_build_object(
    'generation',v_generation,
    'counts',v_counts,
    'preserved',jsonb_build_array('conta do administrador','public.cfg','public.config','public.school_settings','insígnia e recursos em school-assets','currículos e disciplinas-base')
  );
end;
$function$;
