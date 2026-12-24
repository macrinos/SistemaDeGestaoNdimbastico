CREATE OR REPLACE FUNCTION private.archive_academic_history_import_exceptions(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_inserted integer := 0;
  v_deleted integer := 0;
  v_rejected integer := 0;
  v_duplicates integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem arquivar excepções do Histórico Escolar.';
  end if;

  select * into v_import
    from public.academic_history_imports
   where id = p_import_id
   for update;

  if not found then
    raise exception 'Importação não encontrada para arquivo.';
  end if;

  insert into public.academic_history_import_row_archive (
    archive_batch_id, source_import_id, file_name, file_sha256, source_system,
    source_school_year, source_class_code, source_group, source_shift,
    parser_version, import_created_at, source_import_row_id, source_sheet,
    source_row, source_process_number, source_process_normalized,
    source_full_name, source_name_normalized, source_birth_date, source_sex,
    raw_student_data, match_status, proposed_student_id, match_method,
    match_score, reviewed_by, reviewed_at, review_note, row_created_at
  )
  select
    v_import.row_archive_batch_id, v_import.id, v_import.file_name,
    v_import.file_sha256, v_import.source_system, v_import.source_school_year,
    v_import.source_class_code, v_import.source_group, v_import.source_shift,
    v_import.parser_version, v_import.created_at, r.id, r.source_sheet,
    r.source_row, r.source_process_number, r.source_process_normalized,
    r.source_full_name, r.source_name_normalized, r.source_birth_date,
    r.source_sex, r.raw_student_data, r.match_status, r.proposed_student_id,
    r.match_method, r.match_score, r.reviewed_by, r.reviewed_at,
    r.review_note, r.created_at
  from public.academic_history_import_rows r
  where r.import_id = p_import_id
    and r.match_status in ('rejected','duplicate')
  on conflict (source_import_row_id) do nothing;
  get diagnostics v_inserted = row_count;

  delete from public.academic_history_import_rows r
   where r.import_id = p_import_id
     and r.match_status in ('rejected','duplicate')
     and exists (
       select 1
         from public.academic_history_import_row_archive a
        where a.source_import_row_id = r.id
          and a.archive_batch_id = v_import.row_archive_batch_id
     );
  get diagnostics v_deleted = row_count;

  select
    count(*) filter (where a.match_status='rejected')::integer,
    count(*) filter (where a.match_status='duplicate')::integer
    into v_rejected, v_duplicates
    from public.academic_history_import_row_archive a
   where a.archive_batch_id = v_import.row_archive_batch_id;

  update public.academic_history_imports
     set rejected_rows = v_rejected,
         duplicate_rows = v_duplicates,
         updated_at = now()
   where id = p_import_id;

  if v_inserted > 0 or v_deleted > 0 then
    insert into public.academic_history_audit_log
      (entity_type, entity_id, action, after_data, reason, actor_id)
    values (
      'import_row_archive', p_import_id::text, 'updated',
      jsonb_build_object(
        'archive_batch_id', v_import.row_archive_batch_id,
        'newly_archived', v_inserted,
        'removed_from_operational_tables', v_deleted,
        'rejected_rows', v_rejected,
        'duplicate_rows', v_duplicates
      ),
      'Linhas rejeitadas e duplicadas transferidas para o arquivo permanente de auditoria.',
      auth.uid()
    );
  end if;

  return jsonb_build_object(
    'archive_batch_id', v_import.row_archive_batch_id,
    'archived_new', v_inserted,
    'removed_operational', v_deleted,
    'rejected_rows', v_rejected,
    'duplicate_rows', v_duplicates
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.can_manage_academic_history()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
      and lower(coalesce(p.role,'')) in (
        'admin','chefe_secretaria','secretario_administrativo','secretario_pedagogico'
      )
  );
$function$;

CREATE OR REPLACE FUNCTION private.can_manage_operational_year_import()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.profiles p
    where p.id=(select auth.uid())
      and p.status='active'
      and lower(coalesce(p.role,''))='admin'
  );
$function$;

CREATE OR REPLACE FUNCTION private.capture_academic_year_test_snapshot(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_snapshot jsonb;
begin
  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id;
  if not found then
    raise exception 'Processo anual não encontrado para criar a fotografia de reversão.';
  end if;

  select jsonb_build_object(
    'school_year',v_closure.school_year,
    'next_school_year',v_closure.next_school_year,
    'alunos',coalesce((
      select jsonb_agg(to_jsonb(a) order by a.id)
      from public.alunos a
      where a.data->>'anoLectivo'=v_closure.school_year
         or a.id in (
           select t.new_student_id
           from public.academic_year_transitions t
           where t.closure_id=p_closure_id and t.new_student_id is not null
         )
         or (
           a.data->>'anoLectivo'=v_closure.next_school_year
           and nullif(a.data->>'masterId','') in (
             select nullif(src.data->>'masterId','')
             from public.alunos src
             where src.data->>'anoLectivo'=v_closure.school_year
               and nullif(src.data->>'masterId','') is not null
           )
         )
    ),'[]'::jsonb),
    'links',coalesce((
      select jsonb_agg(to_jsonb(l) order by l.id)
      from public.academic_history_student_links l
      where l.current_school_year in (v_closure.school_year,v_closure.next_school_year)
    ),'[]'::jsonb),
    'enrollments',coalesce((
      select jsonb_agg(to_jsonb(e) order by e.id)
      from public.academic_history_enrollments e
      where e.school_year in (v_closure.school_year,v_closure.next_school_year)
    ),'[]'::jsonb),
    'grades',coalesce((
      select jsonb_agg(to_jsonb(g) order by g.id)
      from public.academic_history_grades g
      where exists (
        select 1 from public.academic_history_enrollments e
        where e.id=g.enrollment_id
          and e.school_year in (v_closure.school_year,v_closure.next_school_year)
      )
    ),'[]'::jsonb),
    'history_students',coalesce((
      select jsonb_agg(to_jsonb(s) order by s.id)
      from public.academic_history_students s
      where s.id in (
        select l.academic_student_id
        from public.academic_history_student_links l
        where l.current_school_year in (v_closure.school_year,v_closure.next_school_year)
      )
         or s.identity_data->>'closure_id'=p_closure_id::text
    ),'[]'::jsonb),
    'cfg',(
      select to_jsonb(c) from public.cfg c where c.id='main'
    )
  ) into v_snapshot;

  return coalesce(v_snapshot,'{}'::jsonb);
end;
$function$;
