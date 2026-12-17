-- SNAPSHOT DE ROTINAS SQL — SGE Ndimbástico
-- Origem: catálogo Supabase produção, 17/12/2026.
-- Total: 65 funções/procedures public/private.
-- Os corpos foram verificados por padrões comuns de tokens/chaves/passwords; nenhum
-- padrão suspeito foi encontrado. Isto não substitui uma revisão manual de segurança.
-- NÃO aplicar directamente como migração: rever ownership, ACL/GRANT, dependências,
-- extensões, tipos, políticas RLS, ordem de criação e compatibilidade do PostgreSQL.
-- Este ficheiro não contém dados operacionais.

CREATE OR REPLACE FUNCTION private.academic_year_grade_value(p_data jsonb, p_key text)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_text text;
  v_value numeric;
begin
  v_text := nullif(trim(coalesce(p_data->>p_key,'')),'');
  if v_text is null then return null; end if;
  if v_text !~ '^-?[0-9]+([.,][0-9]+)?$' then
    raise exception 'Classificação inválida no campo %: %.',p_key,v_text;
  end if;
  v_value := replace(v_text,',','.')::numeric;
  if v_value < 0 or v_value > 20 then
    raise exception 'Classificação fora do intervalo 0–20 no campo %: %.',p_key,v_text;
  end if;
  return v_value;
end;
$function$;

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

CREATE OR REPLACE FUNCTION private.capture_academic_year_test_snapshot_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure_id uuid;
  v_before jsonb;
begin
  v_closure_id := case when tg_op='DELETE' then old.id else new.id end;

  if tg_op='INSERT' then
    if current_setting('app.academic_year_test_mode',true) is distinct from 'true' then
      return new;
    end if;
    v_before := private.capture_academic_year_test_snapshot(v_closure_id);
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,after_snapshot,is_test,snapshot_status,sealed_at,created_by
    ) values (
      v_closure_id,v_before,v_before,true,'sealed',now(),auth.uid()
    ) on conflict (closure_id) do nothing;
    return new;
  end if;

  if tg_op='UPDATE' then
    if new.status<>'rolled_back' then
      update public.academic_year_test_snapshots
         set after_snapshot=private.capture_academic_year_test_snapshot(v_closure_id),
             snapshot_status='sealed',
             sealed_at=now(),
             updated_at=now(),
             blocked_reason=null
       where closure_id=v_closure_id
         and is_test=true
         and snapshot_status<>'rolled_back';
    end if;
    return new;
  end if;

  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION private.clear_academic_history_enrollment_grades(p_enrollment_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_deleted integer;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar classificações históricas.';
  end if;
  if not exists(select 1 from public.academic_history_enrollments where id=p_enrollment_id) then
    raise exception 'Matrícula histórica não encontrada.';
  end if;
  delete from public.academic_history_grades where enrollment_id=p_enrollment_id;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

CREATE OR REPLACE FUNCTION private.ensure_academic_year_test_snapshot_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_setting('app.academic_year_test_mode',true)='true'
     and not exists (
       select 1 from public.academic_year_test_snapshots s
       where s.closure_id=old.id
     ) then
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,after_snapshot,is_test,snapshot_status,sealed_at,created_by
    ) values (
      old.id,
      private.capture_academic_year_test_snapshot(old.id),
      private.capture_academic_year_test_snapshot(old.id),
      true,'sealed',now(),auth.uid()
    ) on conflict (closure_id) do nothing;
  end if;
  if new.status='superseded' and exists (
    select 1 from public.academic_year_test_snapshots s
    where s.closure_id=old.id and s.is_test=true and s.snapshot_status<>'rolled_back'
  ) then
    raise exception 'Um teste reversível tem de ser revertido antes de reabrir ou substituir a versão.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.guard_academic_year_test_scope_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_test record;
  v_old jsonb;
  v_new jsonb;
  v_in_scope boolean;
  v_allowed_id text;
BEGIN
  IF current_setting('sge.allow_reset', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  v_old := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  v_new := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  v_allowed_id := nullif(current_setting('app.academic_year_test_closure_id', true), '');
  FOR v_test IN
    SELECT s.closure_id, c.school_year, c.next_school_year
    FROM public.academic_year_test_snapshots s
    JOIN public.academic_year_closures c ON c.id = s.closure_id
    WHERE s.is_test = true
      AND s.snapshot_status IN ('prepared', 'sealed', 'blocked')
      AND c.status <> 'rolled_back'
  LOOP
    IF v_allowed_id = v_test.closure_id::text THEN CONTINUE; END IF;
    v_in_scope := false;
    IF TG_TABLE_NAME = 'alunos' THEN
      v_in_scope := coalesce(v_old->'data'->>'anoLectivo', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->'data'->>'anoLectivo', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_student_links' THEN
      v_in_scope := coalesce(v_old->>'current_school_year', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->>'current_school_year', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_enrollments' THEN
      v_in_scope := coalesce(v_old->>'school_year', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->>'school_year', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_grades' THEN
      SELECT EXISTS (SELECT 1 FROM public.academic_history_enrollments e
        WHERE e.id::text IN (coalesce(v_old->>'enrollment_id', ''), coalesce(v_new->>'enrollment_id', ''))
          AND e.school_year IN (v_test.school_year, v_test.next_school_year)) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'academic_history_students' THEN
      SELECT (coalesce(v_old->>'id', '') IN (SELECT l.academic_student_id::text FROM public.academic_history_student_links l WHERE l.current_school_year IN (v_test.school_year, v_test.next_school_year))
        OR coalesce(v_new->>'id', '') IN (SELECT l.academic_student_id::text FROM public.academic_history_student_links l WHERE l.current_school_year IN (v_test.school_year, v_test.next_school_year))
        OR v_old->'identity_data'->>'closure_id' = v_test.closure_id::text
        OR v_new->'identity_data'->>'closure_id' = v_test.closure_id::text) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'academic_history_import_rows' THEN
      SELECT EXISTS (SELECT 1 FROM public.academic_history_students s
        WHERE s.id::text IN (coalesce(v_old->>'proposed_student_id', ''), coalesce(v_new->>'proposed_student_id', ''))
          AND s.identity_data->>'closure_id' = v_test.closure_id::text) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'cfg' THEN
      v_in_scope := coalesce(v_old->>'id', '') = 'main' OR coalesce(v_new->>'id', '') = 'main';
    END IF;
    IF v_in_scope THEN
      RAISE EXCEPTION 'Os dados dos anos % e % estão protegidos pelo teste reversível %. Reverta o teste antes de efectuar alterações.',
        v_test.school_year, v_test.next_school_year, v_test.closure_id USING errcode = '55000';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.is_active_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from public.profiles p
 where p.id=(select auth.uid()) and p.status='active'
 and p.role in ('admin','director','subdirector_pedagogico','subdirector_administrativo','chefe_secretaria','secretario_administrativo','secretario_pedagogico','teacher'));
$function$;

CREATE OR REPLACE FUNCTION private.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin' and p.status = 'active'
  );
$function$;

CREATE OR REPLACE FUNCTION private.normalize_teacher_disc(p_value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  select case
    when v like '%port%' then 'linguaportuguesa'
    when v like '%ingl%' then 'linguainglesa'
    when v like '%franc%' then 'linguafrancesa'
    when v like '%mat%' then 'matematica'
    when v like '%biolog%' then 'biologia'
    when v like '%quim%' then 'quimica'
    when v like '%edfis%' or v like '%educacaofis%' then 'edf'
    when v like '%fis%' then 'fisica'
    when v like '%geo%' then 'geografia'
    when v like '%hist%' then 'historia'
    when v like '%laboral%' then 'edlaboral'
    when v like '%evp%' or v like '%visual%' then 'evp'
    when v like '%emc%' or v like '%moral%' or v like '%cidadania%' then 'emc'
    else v
  end
  from (
    select regexp_replace(
      translate(lower(coalesce(p_value, '')),
        'áàâãéêíóôõúç',
        'aaaaeeiooouc'),
      '[^a-z0-9]', '', 'g'
    ) as v
  ) normalized;
$function$;

CREATE OR REPLACE FUNCTION private.protect_profile_privileges()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.is_admin() then
    if new.id <> (select auth.uid()) then
      raise exception 'profile update not permitted';
    end if;
    new.role := old.role;
    new.status := old.status;
    new.permissions := old.permissions;
    new.email := old.email;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.refresh_academic_year_test_snapshot_after_identity_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if exists (
    select 1 from public.academic_year_test_snapshots s
    where s.closure_id=new.closure_id
      and s.is_test=true
      and s.snapshot_status in ('prepared','sealed','blocked')
  ) then
    update public.academic_year_closures
       set updated_at=now()
     where id=new.closure_id
       and status<>'rolled_back';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.repair_academic_history_import_committed_grades(p_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row jsonb;
  v_grade jsonb;
  v_import_row public.academic_history_import_rows%rowtype;
  v_enrollment_id uuid;
  v_name text;
  v_grade_array jsonb;
  v_processed_rows integer := 0;
  v_skipped_rows integer := 0;
  v_upserted integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem reparar classificações históricas.';
  end if;
  if not exists(select 1 from public.academic_history_imports where id=p_import_id for update) then
    raise exception 'Importação histórica não encontrada.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas reparadas têm de ser enviadas como uma lista.';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    select r.* into v_import_row
      from public.academic_history_import_rows r
      join public.academic_history_enrollments e on e.import_row_id=r.id and e.import_id=p_import_id
     where r.import_id=p_import_id
       and r.source_sheet=v_row->>'source_sheet'
       and r.source_row=(v_row->>'source_row')::integer
     for update of r;
    if not found then
      v_skipped_rows:=v_skipped_rows+1;
      continue;
    end if;

    v_name:=coalesce(v_row->>'source_full_name','');
    if v_name='' or v_name<>coalesce(v_import_row.source_full_name,'') then
      raise exception 'A identidade da linha % foi alterada; reparação cancelada.',v_import_row.source_row;
    end if;
    v_grade_array:=v_row->'raw_student_data'->'grades';
    if coalesce(jsonb_typeof(v_grade_array),'')<>'array' or jsonb_array_length(v_grade_array)=0 then
      v_skipped_rows:=v_skipped_rows+1;
      continue;
    end if;

    select e.id into v_enrollment_id
      from public.academic_history_enrollments e
     where e.import_row_id=v_import_row.id and e.import_id=p_import_id;
    if v_enrollment_id is null then
      v_skipped_rows:=v_skipped_rows+1;
      continue;
    end if;

    for v_grade in select value from jsonb_array_elements(v_grade_array)
    loop
      if coalesce(v_grade->>'discipline_code','')='' or coalesce(v_grade->>'discipline_name','')=''
         or coalesce(v_grade->>'grade_type','') not in ('MT1','MT2','MT3','MFD','NE','MFED','REC','FINAL','OTHER')
         or coalesce(v_grade->>'discipline_variant','') not in ('','frances','ingles') then
        raise exception 'Classificação inválida na linha % (%).',v_import_row.source_row,v_grade->>'discipline_name';
      end if;
      insert into public.academic_history_grades(
        enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,
        discipline_variant,grade_value,raw_value,raw_formula,is_applicable,
        source_sheet,source_cell,source_row,created_by
      ) values (
        v_enrollment_id,v_grade->>'discipline_code',v_grade->>'discipline_name',
        v_grade->>'grade_type',coalesce(v_grade->>'assessment_period',''),
        coalesce(v_grade->>'discipline_variant',''),nullif(v_grade->>'grade_value','')::numeric,
        v_grade->>'raw_value',v_grade->>'raw_formula',
        coalesce((v_grade->>'is_applicable')::boolean,true),
        v_grade->>'source_sheet',v_grade->>'source_cell',
        nullif(v_grade->>'source_row','')::integer,auth.uid()
      )
      on conflict (enrollment_id,discipline_code,discipline_variant,grade_type)
      do update set
        discipline_name=excluded.discipline_name,
        assessment_period=excluded.assessment_period,
        grade_value=coalesce(excluded.grade_value,public.academic_history_grades.grade_value),
        raw_value=coalesce(excluded.raw_value,public.academic_history_grades.raw_value),
        raw_formula=coalesce(excluded.raw_formula,public.academic_history_grades.raw_formula),
        is_applicable=excluded.is_applicable,
        source_sheet=excluded.source_sheet,
        source_cell=excluded.source_cell,
        source_row=excluded.source_row;
      v_upserted:=v_upserted+1;
    end loop;

    update public.academic_history_import_rows
       set raw_student_data=coalesce(v_row->'raw_student_data','{}'::jsonb)
     where id=v_import_row.id;
    v_processed_rows:=v_processed_rows+1;
  end loop;

  return jsonb_build_object(
    'processed_rows',v_processed_rows,'skipped_rows',v_skipped_rows,
    'grade_rows_upserted',v_upserted
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.replace_academic_history_import_with_rows(p_metadata jsonb, p_rows jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_import_id uuid;
  v_import_ids uuid[];
  v_before jsonb;
  v_class text;
  v_year text;
  v_group text;
  v_shift text;
  v_deleted_grades integer := 0;
  v_deleted_enrollments integer := 0;
  v_deleted_rows integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar históricos escolares.';
  end if;
  if coalesce(p_metadata->>'file_name','') = ''
     or nullif(p_metadata->>'source_class_code','') is null
     or nullif(p_metadata->>'source_school_year','') is null then
    raise exception 'Ficheiro, classe e ano lectivo são obrigatórios.';
  end if;
  if nullif(p_metadata->>'file_sha256','') is null
     or (p_metadata->>'file_sha256') !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'A assinatura SHA-256 do ficheiro é inválida.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' or jsonb_array_length(p_rows)=0 then
    raise exception 'O ficheiro não contém linhas de alunos para actualizar.';
  end if;

  v_class := p_metadata->>'source_class_code';
  v_year := p_metadata->>'source_school_year';
  v_group := nullif(trim(p_metadata->>'source_group'),'');
  v_shift := nullif(trim(p_metadata->>'source_shift'),'');

  -- Serializa reimportações simultâneas da mesma combinação académica.
  perform pg_advisory_xact_lock(hashtextextended(
    concat_ws('|','academic-history-reimport',v_class,v_year,coalesce(v_group,''),coalesce(v_shift,'')),0
  ));

  -- Bloqueia todos os registos anteriores exactamente da mesma origem.
  perform i.id
    from public.academic_history_imports i
   where i.source_class_code=v_class
     and i.source_school_year=v_year
     and coalesce(i.source_group,'')=coalesce(v_group,'')
     and coalesce(i.source_shift,'')=coalesce(v_shift,'')
   order by i.created_at, i.id
   for update;

  select array_agg(i.id order by i.created_at, i.id)
    into v_import_ids
    from public.academic_history_imports i
   where i.source_class_code=v_class
     and i.source_school_year=v_year
     and coalesce(i.source_group,'')=coalesce(v_group,'')
     and coalesce(i.source_shift,'')=coalesce(v_shift,'');

  if coalesce(cardinality(v_import_ids),0)>0 then
    -- Mantém um único registo de importação (o mais recentemente actualizado).
    select i.id into v_import_id
      from public.academic_history_imports i
     where i.id=any(v_import_ids)
     order by i.updated_at desc nulls last, i.created_at desc, i.id desc
     limit 1;

    -- Regista cada versão anterior antes de remover os seus dados dependentes.
    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    select 'import',i.id::text,'replaced',to_jsonb(i),
      jsonb_build_object(
        'replacement_file',p_metadata->>'file_name',
        'school_year',v_year,'class_code',v_class,'group_name',v_group,'shift',v_shift
      ),
      'Importação substituída por nova versão da mesma combinação ano/classe/turma/turno.',auth.uid()
    from public.academic_history_imports i
    where i.id=any(v_import_ids);

    -- As FKs são RESTRICT: eliminar primeiro classificações, depois matrículas e linhas.
    delete from public.academic_history_grades g
     using public.academic_history_enrollments e
     where g.enrollment_id=e.id and e.import_id=any(v_import_ids);
    get diagnostics v_deleted_grades = row_count;

    delete from public.academic_history_enrollments
     where import_id=any(v_import_ids);
    get diagnostics v_deleted_enrollments = row_count;

    delete from public.academic_history_import_rows
     where import_id=any(v_import_ids);
    get diagnostics v_deleted_rows = row_count;

    -- Remove cabeçalhos redundantes; conserva apenas o registo que será reutilizado.
    delete from public.academic_history_imports
     where id=any(v_import_ids) and id<>v_import_id;

    select to_jsonb(i) into v_before
      from public.academic_history_imports i where i.id=v_import_id;

    -- Libertar primeiro a assinatura anterior para respeitar eventual índice único.
    update public.academic_history_imports
       set file_sha256=null,
           file_name=p_metadata->>'file_name',
           file_size_bytes=nullif(p_metadata->>'file_size_bytes','')::bigint,
           source_system='excel_xlsm',
           source_school_year=v_year,
           source_class_code=v_class,
           source_group=v_group,
           source_shift=v_shift,
           import_status='parsing',
           total_rows=0,accepted_rows=0,rejected_rows=0,duplicate_rows=0,
           parser_version=coalesce(p_metadata->>'parser_version','academic-history-xlsm/1.0.0'),
           notes=concat_ws(E'\\n',nullif(notes,''),'Todas as versões anteriores desta turma foram substituídas em '||now()::text||
             '. Removidos: '||v_deleted_rows||' linhas, '||v_deleted_enrollments||' matrículas e '||v_deleted_grades||' classificações.'),
           committed_at=null,committed_by=null,updated_at=now()
     where id=v_import_id;

    update public.academic_history_imports
       set file_sha256=lower(p_metadata->>'file_sha256')
     where id=v_import_id;

    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values
      ('import',v_import_id::text,'updated',v_before,
       jsonb_build_object(
         'file_name',p_metadata->>'file_name',
         'file_sha256',lower(p_metadata->>'file_sha256'),
         'source_class_code',v_class,'source_school_year',v_year,
         'source_group',v_group,'source_shift',v_shift,
         'replaced_import_ids',to_jsonb(v_import_ids),
         'deleted_import_rows',v_deleted_rows,
         'deleted_enrollments',v_deleted_enrollments,
         'deleted_grades',v_deleted_grades
       ),
       'Reimportação integral: todas as importações anteriores da mesma origem foram substituídas.',auth.uid());
  else
    v_import_id := public.create_academic_history_import(p_metadata);
  end if;

  perform public.stage_academic_history_rows(v_import_id,p_rows);
  return v_import_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rotate_academic_history_archive_batch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.file_sha256 is not null and new.file_sha256 is null then
    new.row_archive_batch_id := gen_random_uuid();
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.save_manual_academic_history_term_internal(p_current_student_id text, p_enrollment jsonb, p_grades jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_current_data jsonb;
  v_full_name text;
  v_process_number text;
  v_process_normalized text;
  v_name_normalized text;
  v_academic_student_id uuid;
  v_curriculum_id uuid;
  v_enrollment_id uuid;
  v_existing public.academic_history_enrollments%rowtype;
  v_class_code text;
  v_school_year text;
  v_learning_path text;
  v_foreign_language text;
  v_grade jsonb;
  v_code text;
  v_name text;
  v_variant text;
  v_mt1 numeric(5,2);
  v_mt2 numeric(5,2);
  v_mt3 numeric(5,2);
  v_mfd numeric(5,2);
  v_before jsonb;
  v_after jsonb;
  v_created boolean := false;
  v_existing_found boolean := false;
  v_grade_count integer := 0;
  v_attempt integer;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem editar Termos de Frequência.';
  end if;
  if nullif(trim(p_current_student_id),'') is null
     or jsonb_typeof(p_enrollment) is distinct from 'object'
     or jsonb_typeof(p_grades) is distinct from 'array'
     or jsonb_array_length(coalesce(p_grades,'[]'::jsonb))=0 then
    raise exception 'Dados incompletos para guardar o Termo de Frequência.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_current_student_id,0));
  select a.data into v_current_data
  from public.alunos a
  where a.id::text=p_current_student_id
  for update;
  if not found then
    raise exception 'O aluno actual seleccionado já não existe.';
  end if;
  v_full_name := coalesce(nullif(trim(v_current_data->>'nome'),''),'Aluno sem nome');
  v_process_number := nullif(trim(v_current_data->>'processo'),'');
  v_process_normalized := case when v_process_number is null then null else upper(regexp_replace(v_process_number,'[[:space:]]+','','g')) end;
  v_name_normalized := trim(upper(regexp_replace(
    translate(v_full_name,
      'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç',
      'AAAAAEEEEIIIIOOOOOUUUUCAAAAAEEEEIIIIOOOOOUUUUC'),
    '[^A-Z0-9]+',' ','g'
  )));

  v_class_code := nullif(trim(p_enrollment->>'class_code'),'');
  v_school_year := nullif(trim(p_enrollment->>'school_year'),'');
  if v_class_code is null or v_class_code not in ('7','8','EJA1') then
    raise exception 'Só é possível editar o histórico da 7.ª Classe, 8.ª Classe ou 1.º Ano EJA.';
  end if;
  if v_school_year is null then
    raise exception 'Indique o ano lectivo da matrícula histórica.';
  end if;
  v_learning_path := case when v_class_code='EJA1' then 'eja' else 'regular' end;
  v_foreign_language := case lower(coalesce(p_enrollment->>'foreign_language',''))
    when 'frances' then 'frances' when 'francês' then 'frances'
    when 'ingles' then 'ingles' when 'inglês' then 'ingles'
    else null end;
  if exists (
    select 1 from jsonb_array_elements(p_grades) supplied
    where supplied->>'discipline_code'='lingua_estrangeira'
  ) and v_foreign_language is null then
    raise exception 'Indique se o aluno frequentou Francês ou Inglês no ano histórico.';
  end if;

  select l.academic_student_id into v_academic_student_id
  from public.academic_history_student_links l
  where l.current_student_id=p_current_student_id
  order by (l.current_school_year=coalesce(v_current_data->>'anoLectivo','')) desc,
           l.linked_at desc
  limit 1
  for update;

  if v_academic_student_id is null then
    insert into public.academic_history_students (
      process_number,process_number_normalized,full_name,full_name_normalized,
      birth_date,sex,created_by
    ) values (
      v_process_number,
      v_process_normalized,
      v_full_name,
      v_name_normalized,
      case when coalesce(v_current_data->>'dnasc','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (v_current_data->>'dnasc')::date else null end,
      nullif(v_current_data->>'sexo',''),
      auth.uid()
    ) returning id into v_academic_student_id;

    insert into public.academic_history_student_links (
      academic_student_id,current_student_id,current_school_year,linked_by,link_method
    ) values (
      v_academic_student_id,p_current_student_id,
      coalesce(nullif(v_current_data->>'anoLectivo',''),v_school_year),
      auth.uid(),'manual'
    )
    on conflict (current_student_id,current_school_year) do nothing;

    select l.academic_student_id into v_academic_student_id
    from public.academic_history_student_links l
    where l.current_student_id=p_current_student_id
    order by (l.current_school_year=coalesce(v_current_data->>'anoLectivo','')) desc,
             l.linked_at desc
    limit 1;
  end if;

  if nullif(p_enrollment->>'enrollment_id','') is not null then
    select * into v_existing
    from public.academic_history_enrollments e
    where e.id=(p_enrollment->>'enrollment_id')::uuid
      and e.academic_student_id=v_academic_student_id
    for update;
    if not found then
      raise exception 'A matrícula histórica indicada não pertence a este aluno ou já não existe.';
    end if;
  else
    select * into v_existing
    from public.academic_history_enrollments e
    where e.academic_student_id=v_academic_student_id
      and e.class_code=v_class_code
      and e.school_year=v_school_year
    for update;
  end if;
  v_existing_found := found;

  if v_existing_found and v_existing.class_code=v_class_code and v_existing.school_year=v_school_year then
    v_curriculum_id := v_existing.curriculum_id;
  else
    select c.id into v_curriculum_id
    from public.academic_history_curricula c
    where c.learning_path=v_learning_path
      and c.class_code=v_class_code
      and c.is_active=true
      and (c.valid_from_school_year is null or c.valid_from_school_year<=v_school_year)
      and (c.valid_to_school_year is null or c.valid_to_school_year>=v_school_year)
    order by c.created_at desc
    limit 1;
  end if;
  if v_curriculum_id is null then
    raise exception 'Não existe currículo activo para a classe % no ano lectivo %.',v_class_code,v_school_year;
  end if;
  if exists (
    select 1 from public.academic_history_curriculum_disciplines d
    where d.curriculum_id=v_curriculum_id
      and d.required_for_enrollment=true
      and not exists (
        select 1 from jsonb_array_elements(p_grades) supplied
        where supplied->>'discipline_code'=d.discipline_code
      )
  ) then
    raise exception 'O Termo não contém todas as disciplinas obrigatórias do currículo da classe %.',v_class_code;
  end if;

  if v_existing_found then
    v_enrollment_id := v_existing.id;
    select jsonb_build_object(
      'enrollment',to_jsonb(v_existing),
      'grades',coalesce((select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type)
                         from public.academic_history_grades g where g.enrollment_id=v_existing.id),'[]'::jsonb)
    ) into v_before;
    if v_existing.class_code is distinct from v_class_code
       or v_existing.school_year is distinct from v_school_year then
      select coalesce(max(e.attempt_number),0)+1 into v_attempt
      from public.academic_history_enrollments e
      where e.academic_student_id=v_academic_student_id
        and e.class_code=v_class_code
        and e.id<>v_enrollment_id;
    end if;
    update public.academic_history_enrollments
       set class_code=v_class_code,
           school_year=v_school_year,
           attempt_number=coalesce(v_attempt,v_existing.attempt_number),
           learning_path=v_learning_path,
           group_name=nullif(trim(p_enrollment->>'group_name'),''),
           order_number=nullif(trim(p_enrollment->>'order_number'),''),
           order_number_source=case when nullif(trim(p_enrollment->>'order_number'),'') is null then null else 'manual' end,
           shift=nullif(trim(p_enrollment->>'shift'),''),
           foreign_language=v_foreign_language,
           curriculum_id=v_curriculum_id,
           record_source=case when record_source='manual' then 'manual' else record_source end,
           updated_at=now()
     where id=v_enrollment_id;
  else
    select coalesce(max(e.attempt_number),0)+1 into v_attempt
    from public.academic_history_enrollments e
    where e.academic_student_id=v_academic_student_id and e.class_code=v_class_code;
    insert into public.academic_history_enrollments (
      academic_student_id,curriculum_id,school_year,class_code,group_name,
      order_number,order_number_source,shift,learning_path,foreign_language,
      attempt_number,final_status,record_source,created_by
    ) values (
      v_academic_student_id,v_curriculum_id,v_school_year,v_class_code,
      nullif(trim(p_enrollment->>'group_name'),''),
      nullif(trim(p_enrollment->>'order_number'),''),
      case when nullif(trim(p_enrollment->>'order_number'),'') is null then null else 'manual' end,
      nullif(trim(p_enrollment->>'shift'),''),
      v_learning_path,v_foreign_language,
      v_attempt,'por_apurar','manual',auth.uid()
    ) returning id into v_enrollment_id;
    v_created := true;
    v_before := null;
  end if;

  for v_grade in select value from jsonb_array_elements(p_grades)
  loop
    v_code := nullif(trim(v_grade->>'discipline_code'),'');
    v_name := nullif(trim(v_grade->>'discipline_name'),'');
    if v_code is null or v_name is null then
      raise exception 'Cada disciplina deve ter código e designação.';
    end if;
    if not exists (
      select 1 from public.academic_history_curriculum_disciplines d
      where d.curriculum_id=v_curriculum_id and d.discipline_code=v_code
    ) then
      raise exception 'A disciplina % não pertence ao currículo da classe %.',v_name,v_class_code;
    end if;
    v_variant := case
      when v_code='lingua_estrangeira' then coalesce(
        case lower(coalesce(v_grade->>'discipline_variant',''))
          when 'frances' then 'frances' when 'francês' then 'frances'
          when 'ingles' then 'ingles' when 'inglês' then 'ingles' else null end,
        v_foreign_language
      )
      else '' end;
    if v_code='lingua_estrangeira' and v_variant is null then
      raise exception 'Indique se o aluno frequentou Francês ou Inglês no ano histórico.';
    end if;
    if v_code<>'lingua_estrangeira' then v_variant:=''; end if;

    if v_code='lingua_estrangeira' then
      update public.academic_history_grades g
         set discipline_variant=v_variant
       where g.enrollment_id=v_enrollment_id
         and g.discipline_code=v_code
         and g.discipline_variant=''
         and not exists (
           select 1 from public.academic_history_grades existing
           where existing.enrollment_id=g.enrollment_id
             and existing.discipline_code=g.discipline_code
             and existing.discipline_variant=v_variant
             and existing.grade_type=g.grade_type
         );
    end if;

    v_mt1 := nullif(trim(v_grade->>'mt1'),'')::numeric;
    v_mt2 := nullif(trim(v_grade->>'mt2'),'')::numeric;
    v_mt3 := nullif(trim(v_grade->>'mt3'),'')::numeric;
    if v_mt1 not between 0 and 20 or v_mt2 not between 0 and 20 or v_mt3 not between 0 and 20 then
      raise exception 'As notas de % têm de estar entre 0 e 20.',v_name;
    end if;
    v_mfd := case
      when v_mt1 is null and v_mt2 is null and v_mt3 is null then null
      else round((coalesce(v_mt1,0)+coalesce(v_mt2,0)+coalesce(v_mt3,0))/3,0)
    end;

    insert into public.academic_history_grades as current_grade (
      enrollment_id,discipline_code,discipline_name,grade_type,discipline_variant,
      grade_value,raw_value,raw_formula,is_applicable,grade_source,created_by
    ) values
      (v_enrollment_id,v_code,v_name,'MT1',v_variant,v_mt1,v_mt1::text,null,true,'manual',auth.uid()),
      (v_enrollment_id,v_code,v_name,'MT2',v_variant,v_mt2,v_mt2::text,null,true,'manual',auth.uid()),
      (v_enrollment_id,v_code,v_name,'MT3',v_variant,v_mt3,v_mt3::text,null,true,'manual',auth.uid()),
      (v_enrollment_id,v_code,v_name,'MFD',v_variant,v_mfd,v_mfd::text,'(MT1+MT2+MT3)/3; arredondamento padrão do sistema',true,'manual',auth.uid())
    on conflict (enrollment_id,discipline_code,discipline_variant,grade_type)
    do update set
      discipline_name=excluded.discipline_name,
      grade_value=excluded.grade_value,
      raw_value=excluded.raw_value,
      raw_formula=excluded.raw_formula,
      grade_source=case when current_grade.grade_value is distinct from excluded.grade_value then 'manual' else current_grade.grade_source end;
    v_grade_count := v_grade_count+1;
  end loop;

  select jsonb_build_object(
    'enrollment',to_jsonb(e),
    'grades',coalesce((select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type)
                       from public.academic_history_grades g where g.enrollment_id=e.id),'[]'::jsonb)
  ) into v_after
  from public.academic_history_enrollments e where e.id=v_enrollment_id;

  insert into public.academic_history_audit_log (
    entity_type,entity_id,action,before_data,after_data,reason,actor_id
  ) values (
    'academic_history_enrollment',v_enrollment_id::text,
    case when v_created then 'created' else 'corrected' end,
    v_before,v_after,
    coalesce(nullif(trim(p_reason),''),'Edição manual no Termo de Frequência'),
    auth.uid()
  );

  return jsonb_build_object(
    'enrollment_id',v_enrollment_id,
    'academic_student_id',v_academic_student_id,
    'created',v_created,
    'grades_updated',v_grade_count,
    'mfd_formula','(MT1+MT2+MT3)/3'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.teacher_has_assignment(p_class text, p_turma text, p_disciplina text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.teacher_permissions tp
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(tp.data->'assignments') = 'array' then tp.data->'assignments'
        else '[]'::jsonb
      end
    ) as assignment(item)
    where tp.user_id = (select auth.uid())
      and assignment.item->>'classe' = p_class
      and upper(coalesce(assignment.item->>'turma', '')) = upper(coalesce(p_turma, ''))
      and (
        p_disciplina is null
        or private.normalize_teacher_disc(assignment.item->>'disciplina')
           = private.normalize_teacher_disc(p_disciplina)
      )
  );
$function$;

CREATE OR REPLACE FUNCTION private.teacher_has_council(p_class text, p_turma text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.users u
     where u.id = (select auth.uid())::text
       and u.data->>'role' = 'teacher'
       and u.data->>'conselhoClasse' = p_class
       and coalesce(u.data->'conselhoTurmas', '[]'::jsonb)
           @> jsonb_build_array(p_turma)
  );
$function$;

CREATE OR REPLACE FUNCTION private.upsert_academic_year_grades_batch(p_enrollment_id uuid, p_grades jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_rows integer := 0;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode materializar classificações históricas.';
  end if;
  if p_enrollment_id is null or jsonb_typeof(p_grades) is distinct from 'array' then
    raise exception 'Lote de classificações inválido.';
  end if;
  if jsonb_array_length(p_grades)=0 then return 0; end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_grades) as g(
      discipline_code text,discipline_name text,discipline_variant text,
      grade_type text,assessment_period text,grade_value numeric,
      raw_value text,raw_formula text
    )
    where nullif(trim(g.discipline_code),'') is null
       or nullif(trim(g.discipline_name),'') is null
       or g.grade_type is null or g.grade_type not in ('MT1','MT2','MT3','MFD','NE','REC','FINAL')
       or coalesce(g.discipline_variant,'') not in ('','ingles','frances')
       or g.grade_value is null or g.grade_value<0 or g.grade_value>20
  ) then
    raise exception 'O lote contém classificações fora do formato ou intervalo permitido.';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_grades) as g(
      discipline_code text,discipline_name text,discipline_variant text,
      grade_type text,assessment_period text,grade_value numeric,
      raw_value text,raw_formula text
    )
    group by g.discipline_code,coalesce(g.discipline_variant,''),g.grade_type
    having count(*)>1
  ) then
    raise exception 'O lote contém classificações duplicadas para a mesma disciplina e componente.';
  end if;

  insert into public.academic_history_grades as current_grade (
    enrollment_id,discipline_code,discipline_name,discipline_variant,
    grade_type,assessment_period,grade_value,raw_value,raw_formula,
    is_applicable,created_by
  )
  select
    p_enrollment_id,g.discipline_code,g.discipline_name,coalesce(g.discipline_variant,''),
    g.grade_type,coalesce(g.assessment_period,''),g.grade_value,g.raw_value,g.raw_formula,
    true,auth.uid()
  from jsonb_to_recordset(p_grades) as g(
    discipline_code text,discipline_name text,discipline_variant text,
    grade_type text,assessment_period text,grade_value numeric,
    raw_value text,raw_formula text
  )
  on conflict (enrollment_id,discipline_code,discipline_variant,grade_type)
  do update set
    discipline_name=excluded.discipline_name,
    assessment_period=excluded.assessment_period,
    grade_value=excluded.grade_value,
    raw_value=excluded.raw_value,
    raw_formula=excluded.raw_formula,
    is_applicable=true
  where current_grade.discipline_name is distinct from excluded.discipline_name
     or current_grade.assessment_period is distinct from excluded.assessment_period
     or current_grade.grade_value is distinct from excluded.grade_value
     or current_grade.raw_value is distinct from excluded.raw_value
     or current_grade.raw_formula is distinct from excluded.raw_formula
     or current_grade.is_applicable is distinct from true;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.approve_academic_year_repeat(p_transition_id uuid, p_decision_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_transition public.academic_year_transitions%rowtype;
  v_result public.academic_year_results%rowtype;
  v_closure public.academic_year_closures%rowtype;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode aprovar a repetência.';
  end if;
  if length(trim(coalesce(p_decision_reason,''))) < 5 then
    raise exception 'Registe a fundamentação da decisão administrativa.';
  end if;

  select * into v_transition
  from public.academic_year_transitions
  where id = p_transition_id
  for update;
  if not found or v_transition.review_status <> 'pending'
     or v_transition.transition_type <> 'manual_review' then
    raise exception 'A transição não está pendente de revisão administrativa.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = v_transition.closure_id
  for update;
  if not found or v_closure.status <> 'reviewing' then
    raise exception 'A revisão administrativa deste encerramento já não está activa.';
  end if;

  select * into v_result
  from public.academic_year_results
  where closure_id = v_transition.closure_id
    and current_student_id = v_transition.current_student_id
  for update;

  if not found or v_result.final_status <> 'reprovado' then
    raise exception 'Só um aluno com resultado final reprovado pode ser autorizado a repetir. Recursos e situações por apurar continuam pendentes.';
  end if;

  update public.academic_year_transitions
     set transition_type = 'repeat',
         to_class = from_class,
         review_status = 'approved',
         decision_reason = trim(p_decision_reason),
         decided_by = auth.uid(),
         decided_at = now(),
         updated_at = now()
   where id = v_transition.id;

  update public.academic_year_closures c
     set result_counts = coalesce(c.result_counts,'{}'::jsonb) || jsonb_build_object(
       'administrative_review',(select count(*) from public.academic_year_transitions t where t.closure_id=v_transition.closure_id and t.review_status='pending'),
       'repeat_approved',(select count(*) from public.academic_year_transitions t where t.closure_id=v_transition.closure_id and t.transition_type='repeat' and t.review_status='approved')
     ), updated_by=auth.uid(), updated_at=now()
   where c.id=v_transition.closure_id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    v_transition.closure_id,'academic_year_transition',v_transition.id::text,
    'repeat_approved',
    jsonb_build_object('transition_type',v_transition.transition_type,'review_status',v_transition.review_status),
    jsonb_build_object('transition_type','repeat','to_class',v_transition.from_class,'review_status','approved'),
    trim(p_decision_reason),auth.uid()
  );

  return jsonb_build_object('transition_id',v_transition.id,'transition_type','repeat','review_status','approved');
end;
$function$;

CREATE OR REPLACE FUNCTION public.begin_academic_year_closure(p_school_year text, p_next_school_year text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_id uuid;
  v_version integer;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode iniciar o encerramento do Ano Lectivo.'
      using errcode = '42501';
  end if;
  if nullif(trim(p_school_year),'') is null or nullif(trim(p_next_school_year),'') is null
     or p_school_year = p_next_school_year then
    raise exception 'Os anos lectivos de origem e destino são inválidos.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('academic-year-closure:'||p_school_year));

  select id into v_id
  from public.academic_year_closures
  where school_year=p_school_year
    and status in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready','reopened')
  order by closure_version desc
  limit 1
  for update;

  if v_id is not null then
    update public.academic_year_closures
    set next_school_year=p_next_school_year,updated_by=auth.uid(),updated_at=now()
    where id=v_id;
    return v_id;
  end if;

  if exists (
    select 1 from public.academic_year_closures
    where school_year=p_school_year and status in ('archived','opened','superseded')
  ) then
    raise exception 'Este Ano Lectivo já foi encerrado. Para alterar os resultados, use a reabertura administrativa auditada.';
  end if;

  select coalesce(max(closure_version),0)+1 into v_version
  from public.academic_year_closures where school_year=p_school_year;

  insert into public.academic_year_closures(
    school_year,next_school_year,closure_version,status,created_by,updated_by
  ) values (
    p_school_year,p_next_school_year,v_version,'draft',auth.uid(),auth.uid()
  ) returning id into v_id;

  insert into public.academic_year_audit_log(
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    v_id,'academic_year_closure',v_id::text,'closure_started',
    jsonb_build_object('school_year',p_school_year,'next_school_year',p_next_school_year,'version',v_version),
    'Início do processo de encerramento.',auth.uid()
  );
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.begin_academic_year_test_closure(p_school_year text, p_next_school_year text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure_id uuid;
  v_status text;
  v_existing_next_year text;
  v_before jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode iniciar um teste reversível.';
  end if;

  select id,status,next_school_year
    into v_closure_id,v_status,v_existing_next_year
  from public.academic_year_closures
  where school_year=p_school_year
    and status in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready')
  order by closure_version desc
  limit 1
  for update;

  if found then
    if v_status<>'draft' or v_existing_next_year is distinct from p_next_school_year then
      raise exception 'O modo de teste só pode ser activado num processo ainda em rascunho e com o mesmo ano de destino. Estado actual: %.',v_status;
    end if;
    if exists (
      select 1 from public.academic_year_test_snapshots s
      where s.closure_id=v_closure_id and s.is_test=true
    ) then
      return v_closure_id;
    end if;
    v_before := private.capture_academic_year_test_snapshot(v_closure_id);
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,after_snapshot,is_test,snapshot_status,sealed_at,created_by
    ) values (
      v_closure_id,v_before,v_before,true,'sealed',now(),auth.uid()
    )
    on conflict (closure_id) do update set
      before_snapshot=excluded.before_snapshot,
      after_snapshot=excluded.after_snapshot,
      is_test=true,
      snapshot_status='sealed',
      sealed_at=now(),
      blocked_reason=null,
      updated_at=now();
  else
    perform set_config('app.academic_year_test_mode','true',true);
    v_closure_id := public.begin_academic_year_closure(p_school_year,p_next_school_year);
    perform set_config('app.academic_year_test_mode','',true);
    select status,next_school_year into v_status,v_existing_next_year
    from public.academic_year_closures where id=v_closure_id;
    if v_status<>'draft' or v_existing_next_year is distinct from p_next_school_year then
      raise exception 'O modo de teste só pode ser activado num novo processo em rascunho e com o ano de destino indicado.';
    end if;

    update public.academic_year_test_snapshots
       set is_test=true,
           after_snapshot=private.capture_academic_year_test_snapshot(v_closure_id),
           snapshot_status='sealed',
           sealed_at=now(),
           updated_at=now()
     where closure_id=v_closure_id and snapshot_status<>'rolled_back';
    if not found then
      raise exception 'Não foi possível armar a fotografia inicial do teste reversível.';
    end if;
  end if;

  insert into public.academic_year_audit_log(
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    v_closure_id,'academic_year_rollback',v_closure_id::text,'rollback_test_armed',
    jsonb_build_object('is_test',true,'school_year',p_school_year,'next_school_year',p_next_school_year),
    'Modo experimental reversível activado antes da consolidação.',auth.uid()
  );

  return v_closure_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_academic_history_duplicate(p_process_normalized text, p_name_normalized text, p_class_code text, p_school_year text)
 RETURNS TABLE(student_id uuid, full_name text, enrollment_id uuid, source_file_name text, source_sheet text, source_row integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem verificar duplicados.';
  end if;
  if nullif(p_name_normalized,'') is null then
    return;
  end if;
  return query
  select s.id,s.full_name,e.id,e.source_file_name,e.source_sheet,e.source_row
  from public.academic_history_students s
  join public.academic_history_enrollments e on e.academic_student_id=s.id
  where s.full_name_normalized=p_name_normalized
    and (nullif(p_process_normalized,'') is null or s.process_number_normalized=p_process_normalized)
    and e.class_code=p_class_code
    and e.school_year=p_school_year
  order by e.created_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.commit_academic_history_import(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_row public.academic_history_import_rows%rowtype;
  v_review jsonb;
  v_current jsonb;
  v_new jsonb;
  v_student_id uuid;
  v_current_id text;
  v_name_matches integer := 0;
  v_curriculum_id uuid;
  v_learning_path text;
  v_attempt integer;
  v_enrollment_id uuid;
  v_grade jsonb;
  v_created integer := 0;
  v_skipped integer := 0;
  v_grade_count integer := 0;
  v_file text;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem confirmar importações.';
  end if;

  select * into v_import
  from public.academic_history_imports
  where id = p_import_id
  for update;

  if not found or v_import.import_status <> 'review' then
    raise exception 'Importação inexistente ou não está em revisão.';
  end if;

  if exists (
    select 1 from public.academic_history_import_rows
    where import_id = p_import_id
      and match_status in ('pending','candidate')
  ) then
    raise exception 'Existem linhas por rever. Confirme ou rejeite todas antes de gravar.';
  end if;

  for v_row in
    select * from public.academic_history_import_rows
    where import_id = p_import_id
    order by source_sheet, source_row
    for update
  loop
    if v_row.match_status in ('rejected','duplicate') then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    if jsonb_typeof(v_row.raw_student_data->'grade_conflicts') = 'array'
       and jsonb_array_length(v_row.raw_student_data->'grade_conflicts') > 0
       and coalesce(v_row.review_note,'') not like 'Aceite explícito da primeira ocorrência%' then
      raise exception 'A linha % contém classificações divergentes; a Secretaria tem de aceitar explicitamente a primeira ocorrência ou rejeitar a linha.', v_row.id;
    end if;

    v_review := coalesce(v_row.raw_student_data->'review','{}'::jsonb);
    v_current := v_review->'current_student';
    v_new := v_review->'new_student';
    v_student_id := v_row.proposed_student_id;
    v_current_id := null;

    if v_row.match_status = 'create_new' then
      insert into public.academic_history_students (
        process_number, process_number_normalized, full_name, full_name_normalized,
        birth_date, sex, identity_data, created_by
      ) values (
        null,
        null,
        coalesce(v_new->>'full_name',v_row.source_full_name),
        coalesce(v_new->>'full_name_normalized',v_row.source_name_normalized),
        nullif(coalesce(v_new->>'birth_date',v_row.source_birth_date::text),'')::date,
        coalesce(v_new->>'sex',v_row.source_sex),
        coalesce(v_new->'identity_data','{}'::jsonb),
        auth.uid()
      ) returning id into v_student_id;
    elsif v_row.match_status = 'confirmed_existing' and v_current is not null
          and coalesce(v_current->>'id','') <> '' then
      v_current_id := v_current->>'id';

      -- O processo vem exclusivamente do aluno actual seleccionado pela Secretaria,
      -- nunca do ficheiro histórico. Reutilizar identidade apenas com nome e processo
      -- do registo actual coincidentes; sem processo actual, exigir nome exacto e único.
      if v_student_id is null then
        select count(*) into v_name_matches
        from public.academic_history_students s
        where s.full_name_normalized = nullif(v_current->>'full_name_normalized','')
          and (
            nullif(v_current->>'process_number_normalized','') is null
             or s.process_number_normalized = v_current->>'process_number_normalized'
          );
        if v_name_matches > 1 then
          raise exception 'Existem várias identidades históricas com este nome exacto; a Secretaria deve resolver a correspondência manualmente.';
        elsif v_name_matches = 1 then
          select s.id into v_student_id
          from public.academic_history_students s
          where s.full_name_normalized = nullif(v_current->>'full_name_normalized','')
            and (
              nullif(v_current->>'process_number_normalized','') is null
             or s.process_number_normalized = v_current->>'process_number_normalized'
            )
          limit 1;
        end if;
      end if;

      if v_student_id is null then
        insert into public.academic_history_students (
          process_number, process_number_normalized, full_name, full_name_normalized,
          birth_date, sex, created_by
        ) values (
          nullif(v_current->>'process_number',''),
          nullif(v_current->>'process_number_normalized',''),
          coalesce(v_current->>'full_name',v_row.source_full_name),
          coalesce(v_current->>'full_name_normalized',v_row.source_name_normalized),
          nullif(v_current->>'birth_date','')::date,
          nullif(v_current->>'sex',''),
          auth.uid()
        ) returning id into v_student_id;
      end if;

      insert into public.academic_history_student_links (
        academic_student_id, current_student_id, current_school_year, linked_by, link_method
      ) values (
        v_student_id, v_current_id, v_import.source_school_year, auth.uid(), 'reviewed_candidate'
      )
      on conflict (current_student_id,current_school_year) do nothing;

      if exists (
        select 1 from public.academic_history_student_links l
        where l.current_student_id = v_current_id
          and l.current_school_year = v_import.source_school_year
          and l.academic_student_id <> v_student_id
      ) then
        raise exception 'O aluno actual já está ligado a outra identidade histórica; a transacção foi cancelada.';
      end if;
    end if;

    if v_student_id is null then
      raise exception 'A linha % não tem identidade confirmada.', v_row.id;
    end if;

    v_learning_path := case when v_import.source_class_code in ('EJA1','EJA2') then 'eja' else 'regular' end;
    select c.id into v_curriculum_id
    from public.academic_history_curricula c
    where c.learning_path = v_learning_path
      and c.class_code = v_import.source_class_code
      and c.is_active = true
    order by c.created_at desc
    limit 1;
    if v_curriculum_id is null then
      raise exception 'Não existe currículo activo para a classe %.', v_import.source_class_code;
    end if;

    -- Serializar importações concorrentes da mesma identidade antes de
    -- verificar duplicados e calcular o número da tentativa.
    perform 1 from public.academic_history_students s
    where s.id = v_student_id
    for update;
    if not found then
      raise exception 'A identidade histórica do aluno deixou de existir.';
    end if;

    select coalesce(max(e.attempt_number),0) + 1 into v_attempt
    from public.academic_history_enrollments e
    where e.academic_student_id = v_student_id
      and e.class_code = v_import.source_class_code;

    insert into public.academic_history_enrollments (
      academic_student_id, import_id, import_row_id, curriculum_id,
      school_year, class_code, group_name, order_number, order_number_source, shift, learning_path,
      foreign_language, attempt_number, final_status, final_observation,
      source_file_name, source_sheet, source_row, source_record_key, created_by
    ) values (
      v_student_id, p_import_id, v_row.id, v_curriculum_id,
      v_import.source_school_year, v_import.source_class_code,
      v_import.source_group, nullif(v_row.raw_student_data->>'order_number',''),
      nullif(v_row.raw_student_data->>'order_number_source',''),
      v_import.source_shift, v_learning_path,
      case lower(coalesce(v_row.raw_student_data->>'foreign_language',''))
        when 'francês' then 'frances' when 'frances' then 'frances'
        when 'inglês' then 'ingles' when 'ingles' then 'ingles' else null end,
      v_attempt,
      nullif(v_row.raw_student_data->>'final_status',''),
      nullif(v_row.raw_student_data->>'final_observation',''),
      v_import.file_name, v_row.source_sheet, v_row.source_row,
      p_import_id::text || ':' || v_row.source_sheet || ':' || v_row.source_row,
      auth.uid()
    )
    on conflict (academic_student_id,class_code,school_year)
    do update set
      import_id=excluded.import_id,
      import_row_id=excluded.import_row_id,
      curriculum_id=excluded.curriculum_id,
      group_name=excluded.group_name,
      order_number=excluded.order_number,
      order_number_source=excluded.order_number_source,
      shift=excluded.shift,
      learning_path=excluded.learning_path,
      foreign_language=excluded.foreign_language,
      final_status=excluded.final_status,
      final_observation=excluded.final_observation,
      source_file_name=excluded.source_file_name,
      source_sheet=excluded.source_sheet,
      source_row=excluded.source_row,
      source_record_key=excluded.source_record_key
    returning id into v_enrollment_id;

    -- A matrícula mantém o mesmo ID e número de tentativa. Só substituímos
    -- as classificações pela leitura mais recente da origem.
    perform private.clear_academic_history_enrollment_grades(v_enrollment_id);

    for v_grade in
      select value from jsonb_array_elements(coalesce(v_row.raw_student_data->'grades','[]'::jsonb))
    loop
      insert into public.academic_history_grades (
        enrollment_id, discipline_code, discipline_name, grade_type,
        assessment_period, discipline_variant, grade_value, raw_value, raw_formula,
        is_applicable, source_sheet, source_cell, source_row, created_by
      ) values (
        v_enrollment_id,
        v_grade->>'discipline_code',
        v_grade->>'discipline_name',
        v_grade->>'grade_type',
        coalesce(v_grade->>'assessment_period',''),
        coalesce(v_grade->>'discipline_variant',''),
        nullif(v_grade->>'grade_value','')::numeric,
        v_grade->>'raw_value',
        v_grade->>'raw_formula',
        coalesce((v_grade->>'is_applicable')::boolean,true),
        coalesce(v_grade->>'source_sheet',v_row.source_sheet),
        v_grade->>'source_cell',
        coalesce(nullif(v_grade->>'source_row','')::integer,v_row.source_row),
        auth.uid()
      );
      v_grade_count := v_grade_count + 1;
    end loop;

    insert into public.academic_history_audit_log
      (entity_type, entity_id, action, after_data, reason, actor_id)
    values (
      'enrollment', v_enrollment_id::text, 'committed',
      jsonb_build_object('student_id',v_student_id,'class_code',v_import.source_class_code,
                         'school_year',v_import.source_school_year,'grade_count',
                         jsonb_array_length(coalesce(v_row.raw_student_data->'grades','[]'::jsonb))),
      'Importação ' || v_import.file_name, auth.uid()
    );

    v_created := v_created + 1;
  end loop;

  update public.academic_history_imports
  set import_status = 'committed',
      accepted_rows = v_created,
      rejected_rows = (select count(*) from public.academic_history_import_rows where import_id=p_import_id and match_status='rejected'),
      duplicate_rows = (select count(*) from public.academic_history_import_rows where import_id=p_import_id and match_status='duplicate'),
      committed_at = now(),
      committed_by = auth.uid(),
      updated_at = now()
  where id = p_import_id;

  insert into public.academic_history_audit_log
    (entity_type, entity_id, action, after_data, actor_id)
  values (
    'import', p_import_id::text, 'committed',
    jsonb_build_object('enrollments_created',v_created,'rows_skipped',v_skipped,'grades_created',v_grade_count),
    auth.uid()
  );

  return jsonb_build_object(
    'import_id',p_import_id,
    'enrollments_created',v_created,
    'rows_skipped',v_skipped,
    'grades_created',v_grade_count,
    'status','committed'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.commit_academic_history_import_ready_rows(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_original jsonb;
  v_pending integer := 0;
  v_accepted integer := 0;
  v_rejected integer := 0;
  v_duplicates integer := 0;
  v_status text;
  v_archive_batch_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem confirmar importações.';
  end if;

  select row_archive_batch_id into v_archive_batch_id
    from public.academic_history_imports
   where id = p_import_id and import_status = 'review'
   for update;
  if not found then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;

  drop table if exists pg_temp._ah_ready_hold;
  create temporary table _ah_ready_hold (
    row_id uuid primary key,
    original_status text not null,
    original_reviewed_at timestamptz,
    original_reviewed_by uuid
  ) on commit drop;

  insert into _ah_ready_hold(row_id,original_status,original_reviewed_at,original_reviewed_by)
  select id,match_status,reviewed_at,reviewed_by
  from public.academic_history_import_rows
  where import_id=p_import_id
    and match_status in ('pending','candidate','committed');

  -- O commit legado exige zero linhas pendentes. Isolamos temporariamente
  -- as linhas pendentes e as já gravadas; a operação é invisível fora da transacção.
  update public.academic_history_import_rows r
  set match_status=case when h.original_status='committed' then 'duplicate' else 'rejected' end,
      reviewed_at=coalesce(r.reviewed_at,now()),
      reviewed_by=coalesce(r.reviewed_by,auth.uid())
  from _ah_ready_hold h
  where r.id=h.row_id;

  v_original := public.commit_academic_history_import(p_import_id);

  update public.academic_history_import_rows r
  set match_status=h.original_status,
      reviewed_at=h.original_reviewed_at,
      reviewed_by=h.original_reviewed_by
  from _ah_ready_hold h
  where r.id=h.row_id;

  update public.academic_history_import_rows
  set match_status='committed'
  where import_id=p_import_id
    and match_status in ('confirmed_existing','create_new');

  select count(*) into v_pending
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status in ('pending','candidate');
  select count(*) into v_accepted
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status='committed';
  select count(*) into v_rejected
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status='rejected';
  select count(*) into v_duplicates
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status='duplicate';

  v_status := case when v_pending>0 then 'partially_committed' else 'committed' end;

  update public.academic_history_imports
  set import_status=case when v_pending>0 then 'review' else 'committed' end,
      accepted_rows=v_accepted,
      rejected_rows=v_rejected,
      duplicate_rows=v_duplicates,
      committed_at=case when v_pending>0 then null else now() end,
      committed_by=case when v_pending>0 then null else auth.uid() end,
      updated_at=now()
  where id=p_import_id;

  if v_pending>0 then
    update public.academic_history_audit_log
    set action='updated',
        after_data=coalesce(after_data,'{}'::jsonb) || jsonb_build_object(
          'accepted_rows',v_accepted,
          'pending_rows',v_pending,
          'rows_skipped',v_rejected+v_duplicates
        ),
        reason='As linhas consistentes foram copiadas; aguardam-se apenas as identidades ambíguas.'
    where id=(
      select id from public.academic_history_audit_log
      where entity_type='import' and entity_id=p_import_id::text and action='committed'
      order by occurred_at desc limit 1
    );
  end if;

  perform private.archive_academic_history_import_exceptions(p_import_id);

  select
    count(*) filter (where a.match_status='rejected')::integer,
    count(*) filter (where a.match_status='duplicate')::integer
    into v_rejected, v_duplicates
    from public.academic_history_import_row_archive a
   where a.archive_batch_id = v_archive_batch_id;

  return coalesce(v_original,'{}'::jsonb) || jsonb_build_object(
    'status',v_status,
    'accepted_rows',v_accepted,
    'pending_rows',v_pending,
    'rejected_rows',v_rejected,
    'duplicate_rows',v_duplicates
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.consolidate_academic_year_results(p_closure_id uuid, p_school_year text, p_next_school_year text, p_results jsonb, p_validation_report jsonb DEFAULT '{}'::jsonb, p_council_decisions jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_count integer;
  v_pending integer;
  v_result jsonb;
  v_student_id text;
  v_status text;
  v_transition text;
  v_to_class text;
  v_finalist boolean;
  v_current_student_count integer;
  v_current_note_count integer;
  v_snapshot_note_count bigint;
  v_current_council jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consolidar resultados do Ano Lectivo.'
      using errcode = '42501';
  end if;

  if p_closure_id is null or nullif(trim(p_school_year), '') is null
     or nullif(trim(p_next_school_year), '') is null then
    raise exception 'Identificação do encerramento incompleta.' using errcode = '22023';
  end if;

  if p_results is null or jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) = 0 then
    raise exception 'A consolidação exige uma lista não vazia de resultados.' using errcode = '22023';
  end if;
  if p_council_decisions is null or jsonb_typeof(p_council_decisions) <> 'array' then
    raise exception 'A fotografia das decisões oficiais do Conselho tem de ser uma lista JSON.' using errcode = '22023';
  end if;

  select public.sge_conselho_decisoes_ano(p_school_year) into v_current_council;
  if v_current_council is distinct from p_council_decisions then
    raise exception 'As decisões do Conselho foram alteradas depois da análise. Actualize a análise antes de consolidar.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = p_closure_id
  for update;

  if not found then
    raise exception 'Processo de encerramento não encontrado.' using errcode = 'P0002';
  end if;

  if v_closure.school_year <> p_school_year
     or v_closure.next_school_year <> p_next_school_year then
    raise exception 'O ano lectivo informado não corresponde ao processo de encerramento.'
      using errcode = '22023';
  end if;

  if v_closure.status not in ('draft','validating','blocked','results_consolidated','reopened') then
    raise exception 'O estado actual do encerramento não permite consolidar resultados: %', v_closure.status
      using errcode = '55000';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_results) as rows(e)
    where nullif(trim(e->>'current_student_id'), '') is null
       or nullif(trim(e->>'student_name'), '') is null
       or nullif(trim(e->>'class_code'), '') is null
       or coalesce(e->>'final_status','') not in
          ('aprovado','reprovado','recurso','transferido','desistente','anulado','por_apurar')
  ) then
    raise exception 'Existem resultados sem identidade, nome, classe ou situação válida.'
      using errcode = '22023';
  end if;

  if (
    select count(*) from jsonb_array_elements(p_results)
  ) <> (
    select count(distinct e->>'current_student_id') from jsonb_array_elements(p_results) as rows(e)
  ) then
    raise exception 'A lista contém identificadores de alunos repetidos.' using errcode = '23505';
  end if;

  -- Confirma, dentro da própria transacção, que a fotografia recebida ainda
  -- corresponde aos registos operacionais do ano. A validação no navegador é
  -- repetida para UX; esta verificação impede consolidar uma fotografia antiga.
  select count(*) into v_current_student_count
  from public.alunos a
  where a.data->>'anoLectivo'=p_school_year;

  if v_current_student_count <> jsonb_array_length(p_results) then
    raise exception 'Os alunos do Ano Lectivo foram alterados depois da análise. Actualize a análise antes de consolidar.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_results) as rows(e)
    where jsonb_typeof(e->'result_data'->'student_snapshot') is distinct from 'object'
       or not exists (
         select 1
         from public.alunos a
         where a.id::text=e->>'current_student_id'
           and a.data->>'anoLectivo'=p_school_year
           and (a.data - 'id') is not distinct from (e->'result_data'->'student_snapshot')
       )
  ) then
    raise exception 'Os dados de um ou mais alunos foram alterados depois da análise. Actualize a análise antes de consolidar.';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_results) as rows(e)
    where jsonb_typeof(e->'result_data'->'grades') is distinct from 'array'
       or coalesce((
         select jsonb_agg(jsonb_build_object('id',n.id::text) || n.data order by n.id::text collate "C")
         from public.notas n
         where n.data->>'anoLectivo'=p_school_year
           and n.data->>'alunoId'=e->>'current_student_id'
       ),'[]'::jsonb) is distinct from coalesce(e->'result_data'->'grades','[]'::jsonb)
  ) then
    raise exception 'As classificações de um ou mais alunos foram alteradas depois da análise. Actualize a análise antes de consolidar.';
  end if;

  select count(*) into v_current_note_count
  from public.notas n
  where n.data->>'anoLectivo'=p_school_year;

  select coalesce(sum(jsonb_array_length(coalesce(e->'result_data'->'grades','[]'::jsonb))),0)
    into v_snapshot_note_count
  from jsonb_array_elements(p_results) as rows(e);

  if v_current_note_count <> v_snapshot_note_count then
    raise exception 'O conjunto de classificações do Ano Lectivo foi alterado depois da análise. Actualize a análise antes de consolidar.';
  end if;

  -- Limpa apenas os resultados desta versão, dentro da mesma transacção.
  delete from public.academic_year_transitions where closure_id = p_closure_id;
  delete from public.academic_year_identity_reviews where closure_id = p_closure_id;
  delete from public.academic_year_results where closure_id = p_closure_id;

  for v_result in select value from jsonb_array_elements(p_results)
  loop
    v_student_id := trim(v_result->>'current_student_id');
    v_status := v_result->>'final_status';
    v_finalist := coalesce(nullif(v_result->>'is_finalist','')::boolean, false);

    if v_finalist and not (
      (v_result->>'class_code' in ('9','9ª','9.ª','9ª Classe','9.ª Classe') and v_status='aprovado')
      or (upper(v_result->>'class_code') in ('EJA2','2º EJA','2.º EJA','2º ANO EJA','2.º ANO EJA') and v_status='aprovado')
    ) then
      raise exception 'Apenas alunos aprovados na 9.ª Classe ou no 2.º Ano EJA podem ser finalistas.'
        using errcode = '22023';
    end if;

    insert into public.academic_year_results (
      closure_id,current_student_id,academic_student_id,identity_status,
      process_number,student_name,class_code,group_name,shift,foreign_language,
      final_status,is_finalist,result_data
    ) values (
      p_closure_id,v_student_id,
      nullif(v_result->>'academic_student_id','')::uuid,
      coalesce(nullif(v_result->>'identity_status',''),'pending'),
      nullif(v_result->>'process_number',''),
      trim(v_result->>'student_name'),
      trim(v_result->>'class_code'),
      nullif(v_result->>'group_name',''),
      nullif(v_result->>'shift',''),
      nullif(v_result->>'foreign_language',''),
      v_status,v_finalist,
      coalesce(v_result->'result_data','{}'::jsonb)
    );

    v_transition := case
      when v_finalist then 'finalist'
      when v_status='aprovado' then 'promote'
      when v_status in ('reprovado','recurso','por_apurar') then 'manual_review'
      when v_status='transferido' then 'transfer'
      when v_status='desistente' then 'dropout'
      when v_status='anulado' then 'void'
      else 'pending'
    end;

    v_to_class := case
      when v_transition='promote' then
        case
          when trim(v_result->>'class_code') in ('7','7ª','7.ª','7ª Classe','7.ª Classe') then '8'
          when trim(v_result->>'class_code') in ('8','8ª','8.ª','8ª Classe','8.ª Classe') then '9'
          when upper(trim(v_result->>'class_code')) in ('EJA1','1º EJA','1.º EJA','1º ANO EJA','1.º ANO EJA') then 'EJA2'
          else null
        end
      when v_transition='manual_review' then trim(v_result->>'class_code')
      else null
    end;

    insert into public.academic_year_transitions (
      closure_id,current_student_id,from_class,to_class,transition_type,
      review_status,decision_reason
    ) values (
      p_closure_id,v_student_id,trim(v_result->>'class_code'),v_to_class,v_transition,
      case when v_transition='manual_review' then 'pending' else 'not_required' end,
      case when v_transition='manual_review' then 'Revisão administrativa obrigatória antes de qualquer matrícula.' else null end
    );
  end loop;

  select count(*) into v_count
  from public.academic_year_results where closure_id=p_closure_id;

  select count(*) into v_pending
  from public.academic_year_results
  where closure_id=p_closure_id and final_status='por_apurar';

  update public.academic_year_closures
  set status=case when v_pending>0 then 'blocked' else 'results_consolidated' end,
      result_counts=jsonb_build_object(
        'total',v_count,
        'approved',(select count(*) from public.academic_year_results where closure_id=p_closure_id and final_status='aprovado' and not is_finalist),
        'finalists',(select count(*) from public.academic_year_results where closure_id=p_closure_id and is_finalist),
        'administrative_review',(select count(*) from public.academic_year_transitions where closure_id=p_closure_id and review_status='pending'),
        'pending',v_pending
      ),
      validation_report=coalesce(p_validation_report,'{}'::jsonb),
      council_decisions_snapshot=p_council_decisions,
      results_consolidated_at=case when v_pending=0 then now() else null end,
      updated_by=auth.uid(),
      updated_at=now()
  where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_closure',p_closure_id::text,'results_consolidated',
    jsonb_build_object('school_year',p_school_year,'counts',(
      select result_counts from public.academic_year_closures where id=p_closure_id
    )),
    'Consolidação transaccional dos resultados oficiais.',auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,
    'school_year',p_school_year,
    'total',v_count,
    'pending',v_pending,
    'status',case when v_pending>0 then 'blocked' else 'results_consolidated' end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_academic_history_import(p_metadata jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem importar históricos escolares.';
  end if;

  if coalesce(p_metadata->>'file_name','') = '' then
    raise exception 'Nome do ficheiro obrigatório.';
  end if;

  if nullif(p_metadata->>'file_sha256','') is not null and exists (
    select 1 from public.academic_history_imports i
    where i.file_sha256 = lower(p_metadata->>'file_sha256')
      and i.import_status in ('parsing','review','validated','committed')
  ) then
    raise exception 'Este ficheiro já foi importado ou está em revisão (SHA-256 repetido).';
  end if;

  insert into public.academic_history_imports (
    file_name, file_sha256, file_size_bytes, source_system,
    source_school_year, source_class_code, source_group, source_shift,
    import_status, parser_version, created_by
  ) values (
    p_metadata->>'file_name',
    lower(nullif(p_metadata->>'file_sha256','')),
    nullif(p_metadata->>'file_size_bytes','')::bigint,
    'excel_xlsm',
    nullif(p_metadata->>'source_school_year',''),
    nullif(p_metadata->>'source_class_code',''),
    nullif(p_metadata->>'source_group',''),
    nullif(p_metadata->>'source_shift',''),
    'parsing',
    coalesce(p_metadata->>'parser_version','academic-history-xlsm/1.0.0'),
    auth.uid()
  ) returning id into v_id;

  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_academic_history_import_with_rows(p_metadata jsonb, p_rows jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem importar históricos escolares.';
  end if;
  if coalesce(jsonb_typeof(p_rows), '') <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'O ficheiro não contém linhas de alunos para importar.';
  end if;

  v_import_id := public.create_academic_history_import(p_metadata);
  perform public.stage_academic_history_rows(v_import_id, p_rows);
  return v_import_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_academic_history_import_pending(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_deleted_rows integer := 0;
  v_preserved_rows integer := 0;
  v_preserved_enrollments integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem eliminar importações.';
  end if;
  select * into v_import from public.academic_history_imports where id=p_import_id for update;
  if not found then raise exception 'Importação não encontrada.'; end if;
  if v_import.import_status <> 'review' then
    raise exception 'Só é possível limpar importações que ainda estejam em revisão.';
  end if;

  select count(*) into v_preserved_enrollments
    from public.academic_history_enrollments where import_id=p_import_id;

  -- Remove todas as linhas que ainda não produziram matrícula. Linhas com
  -- matrícula ficam intactas, incluindo as respectivas classificações.
  delete from public.academic_history_import_rows r
   where r.import_id=p_import_id
     and not exists (
       select 1 from public.academic_history_enrollments e where e.import_row_id=r.id
     );
  get diagnostics v_deleted_rows = row_count;

  if v_preserved_enrollments > 0 then
    select count(*) into v_preserved_rows
      from public.academic_history_import_rows where import_id=p_import_id;
    update public.academic_history_imports
       set import_status='committed',
           file_sha256=null,
           total_rows=v_preserved_rows,
           committed_at=coalesce(committed_at,now()),
           committed_by=coalesce(committed_by,auth.uid()),
           notes=concat_ws(E'\n',nullif(notes,''),'Linhas pendentes removidas a pedido da Secretaria; históricos já gravados preservados.'),
           updated_at=now()
     where id=p_import_id;
  else
    delete from public.academic_history_imports where id=p_import_id;
  end if;

  return jsonb_build_object(
    'deleted_rows',v_deleted_rows,
    'preserved_enrollments',v_preserved_enrollments,
    'import_deleted',(v_preserved_enrollments=0),
    'import_id',p_import_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.execute_academic_year_transition(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_previous_closure_status text;
  v_result public.academic_year_results%rowtype;
  v_transition public.academic_year_transitions%rowtype;
  v_existing_enrollment public.academic_history_enrollments%rowtype;
  v_new_enrollment public.academic_history_enrollments%rowtype;
  v_new_enrollment_was_existing boolean;
  v_student_data jsonb;
  v_new_data jsonb;
  v_current_link uuid;
  v_curriculum_id uuid;
  v_curriculum_count integer;
  v_discipline public.academic_history_curriculum_disciplines%rowtype;
  v_discipline_count integer;
  v_note_data jsonb;
  v_note_name text;
  v_note_count integer;
  v_decision jsonb;
  v_decision_count integer;
  v_foreign_language text;
  v_variant text;
  v_discipline_name text;
  v_learning_path text;
  v_mt1 numeric;
  v_mt2 numeric;
  v_mt3 numeric;
  v_mfd numeric;
  v_ne numeric;
  v_rec numeric;
  v_final numeric;
  v_official numeric;
  v_original numeric;
  v_enrollment_id uuid;
  v_new_student_id text;
  v_master_id text;
  v_existing_next_id text;
  v_existing_next_class text;
  v_existing_next_group text;
  v_existing_next_shift text;
  v_group text;
  v_shift text;
  v_attempt integer;
  v_now_ms bigint;
  v_council jsonb;
  v_enrollment_count integer := 0;
  v_grade_count integer := 0;
  v_student_grade_count integer := 0;
  v_grade_batch jsonb := '[]'::jsonb;
  v_batch_upserted_count integer := 0;
  v_new_students_count integer := 0;
  v_finalists_count integer := 0;
  v_skipped_count integer := 0;
  v_before jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode executar a transição do Ano Lectivo.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then raise exception 'Processo anual não encontrado.'; end if;
  perform set_config('app.academic_year_test_closure_id',p_closure_id::text,true);

  if v_closure.previous_version_id is not null then
    select status into v_previous_closure_status
    from public.academic_year_closures
    where id=v_closure.previous_version_id;
  end if;

  if v_closure.status in ('transition_ready','archived','opened') then
    return jsonb_build_object(
      'closure_id',p_closure_id,'status',v_closure.status,'idempotent',true,
      'current_year_enrollments',(select count(*) from public.academic_history_enrollments e where e.school_year=v_closure.school_year and e.source_record_key like 'academic-year-closure:'||p_closure_id::text||':%'),
      'next_year_students',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.new_student_id is not null),
      'finalists_without_next_enrollment',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.transition_type='finalist'),
      'other_outcomes_without_next_enrollment',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.new_student_id is null and t.transition_type<>'finalist')
    );
  end if;

  if v_closure.status<>'reviewing' then
    raise exception 'A revisão administrativa tem de estar concluída antes da materialização do Histórico Escolar e das matrículas.';
  end if;

  if not exists (select 1 from public.academic_year_results where closure_id=p_closure_id) then
    raise exception 'Não existem resultados consolidados para materializar.';
  end if;

  if exists (select 1 from public.academic_year_identity_reviews r where r.closure_id=p_closure_id and r.review_status='pending')
     or exists (select 1 from public.academic_year_results r where r.closure_id=p_closure_id and r.identity_status not in ('linked','created_new'))
     or exists (select 1 from public.academic_year_transitions t where t.closure_id=p_closure_id and (t.review_status='pending' or t.transition_type in ('manual_review','pending')))
     or exists (select 1 from public.academic_year_results r where r.closure_id=p_closure_id and r.final_status in ('recurso','por_apurar')) then
    raise exception 'A transição está bloqueada por identidades, revisões administrativas ou resultados ainda não definitivos.';
  end if;

  if exists (
    select 1
    from public.academic_year_results r
    left join public.academic_year_transitions t
      on t.closure_id=r.closure_id and t.current_student_id=r.current_student_id
    where r.closure_id=p_closure_id and (
      t.id is null
      or (r.final_status='aprovado' and r.class_code in ('9','EJA2') and (t.transition_type<>'finalist' or not r.is_finalist))
      or (r.final_status='aprovado' and r.class_code not in ('9','EJA2') and (t.transition_type<>'promote' or r.is_finalist))
      or (r.final_status='reprovado' and not (
        (t.transition_type='repeat' and t.review_status='approved')
        or (t.transition_type='no_continuation' and t.review_status='rejected')
      ))
      or (r.final_status='transferido' and t.transition_type<>'transfer')
      or (r.final_status='desistente' and t.transition_type<>'dropout')
      or (r.final_status='anulado' and t.transition_type<>'void')
    )
  ) then
    raise exception 'Existem destinos que não correspondem ao resultado final oficial. Reveja a classificação e a decisão administrativa.';
  end if;

  v_council := coalesce(v_closure.council_decisions_snapshot,'[]'::jsonb);
  if jsonb_typeof(v_council)<>'array' then
    raise exception 'As decisões oficiais do Conselho de Notas não puderam ser validadas.';
  end if;
  v_now_ms := floor(extract(epoch from clock_timestamp())*1000)::bigint;

  for v_result in
    select * from public.academic_year_results
    where closure_id=p_closure_id
    order by class_code,student_name,current_student_id
    for update
  loop
    v_new_enrollment_was_existing := false;
    v_student_grade_count := 0;
    v_grade_batch := '[]'::jsonb;
    v_batch_upserted_count := 0;
    select * into v_transition
    from public.academic_year_transitions
    where closure_id=p_closure_id and current_student_id=v_result.current_student_id
    for update;

    select data into v_student_data
    from public.alunos
    where id=v_result.current_student_id
    for update;
    if not found or coalesce(v_student_data->>'anoLectivo','')<>v_closure.school_year
       or coalesce(v_student_data->>'classe','')<>v_result.class_code then
      raise exception 'O registo operacional do aluno % não corresponde ao Ano Lectivo/classe consolidados.',v_result.student_name;
    end if;

    select academic_student_id into v_current_link
    from public.academic_history_student_links
    where current_student_id=v_result.current_student_id
      and current_school_year=v_closure.school_year
    for update;
    if not found or v_current_link is distinct from v_result.academic_student_id then
      raise exception 'A ligação histórica do aluno % não corresponde à identidade revista.',v_result.student_name;
    end if;

    v_learning_path := case when v_result.class_code in ('EJA1','EJA2') then 'eja' else 'regular' end;
    select count(*) into v_curriculum_count
    from public.academic_history_curricula
    where class_code=v_result.class_code and learning_path=v_learning_path and is_active
      and (valid_from_school_year is null or valid_from_school_year<=v_closure.school_year)
      and (valid_to_school_year is null or valid_to_school_year>=v_closure.school_year);
    if v_curriculum_count<>1 then
      raise exception 'O currículo activo da classe % (percurso %) não é único. Corrija o currículo antes da transição.',v_result.class_code,v_learning_path;
    end if;
    select id into v_curriculum_id from public.academic_history_curricula
    where class_code=v_result.class_code and learning_path=v_learning_path and is_active limit 1;

    v_foreign_language := case
      when lower(coalesce(v_student_data->>'lingua','')) like '%fran%' then 'frances'
      when lower(coalesce(v_student_data->>'lingua','')) like '%ingl%' then 'ingles'
      else null
    end;

    select * into v_existing_enrollment
    from public.academic_history_enrollments
    where academic_student_id=v_result.academic_student_id
      and class_code=v_result.class_code
      and school_year=v_closure.school_year
    for update;

    if found then
      v_before := to_jsonb(v_existing_enrollment);
      v_enrollment_id := v_existing_enrollment.id;
      update public.academic_history_enrollments
         set curriculum_id=v_curriculum_id,
             group_name=v_result.group_name,
             shift=v_result.shift,
             learning_path=v_learning_path,
             foreign_language=v_foreign_language,
             final_status=v_result.final_status,
             final_observation=coalesce(v_result.result_data->>'calculated_status',v_result.final_status),
             source_record_key='academic-year-closure:'||p_closure_id::text||':'||v_result.current_student_id,
             updated_at=now()
       where id=v_enrollment_id;
      insert into public.academic_history_audit_log
        (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
      values (
        'enrollment',v_enrollment_id::text,'updated',v_before,
        jsonb_build_object('school_year',v_closure.school_year,'class_code',v_result.class_code,'final_status',v_result.final_status,'closure_id',p_closure_id,'preserved_existing_grades',v_new_enrollment_was_existing and v_previous_closure_status='opened'),
        'Actualização da matrícula histórica com o resultado oficial do encerramento.',auth.uid()
      );
    else
      select coalesce(max(attempt_number),0)+1 into v_attempt
      from public.academic_history_enrollments
      where academic_student_id=v_result.academic_student_id and class_code=v_result.class_code;
      insert into public.academic_history_enrollments
        (academic_student_id,curriculum_id,school_year,class_code,group_name,shift,
         learning_path,foreign_language,attempt_number,final_status,final_observation,
         source_record_key,created_by)
      values
        (v_result.academic_student_id,v_curriculum_id,v_closure.school_year,v_result.class_code,
         v_result.group_name,v_result.shift,v_learning_path,v_foreign_language,v_attempt,
         v_result.final_status,coalesce(v_result.result_data->>'calculated_status',v_result.final_status),
         'academic-year-closure:'||p_closure_id::text||':'||v_result.current_student_id,auth.uid())
      returning id into v_enrollment_id;
      insert into public.academic_history_audit_log
        (entity_type,entity_id,action,after_data,reason,actor_id)
      values (
        'enrollment',v_enrollment_id::text,'created',
        jsonb_build_object('school_year',v_closure.school_year,'class_code',v_result.class_code,'final_status',v_result.final_status,'closure_id',p_closure_id),
        'Matrícula histórica criada pelo encerramento anual.',auth.uid()
      );
    end if;
    v_enrollment_count := v_enrollment_count+1;

    if jsonb_typeof(coalesce(v_result.result_data->'grades','[]'::jsonb)) is distinct from 'array' then
      raise exception 'A fotografia de classificações do aluno % está inválida.',v_result.student_name;
    end if;

    for v_discipline in
      select d.*,
             note_match.note_count,
             note_match.note_data,
             name_match.note_name,
             council_match.decision_count,
             council_match.decision_data
      from public.academic_history_curriculum_disciplines d
      cross join lateral (
        select count(*)::integer as note_count,
               (array_agg(grade_rows.grade))[1] as note_data
        from jsonb_array_elements(coalesce(v_result.result_data->'grades','[]'::jsonb)) as grade_rows(grade)
        where lower(trim(coalesce(grade_rows.grade->>'disciplina','')))=lower(trim(d.discipline_name))
           or exists (
             select 1 from unnest(d.aliases) as aliases(alias_value)
             where lower(trim(alias_value))=lower(trim(coalesce(grade_rows.grade->>'disciplina','')))
           )
      ) note_match
      cross join lateral (
        select case
          when d.is_foreign_language_slot
           and (nullif(trim(note_match.note_data->>'disciplina'),'') is null
             or lower(trim(note_match.note_data->>'disciplina'))=lower(trim(d.discipline_name)))
          then case when v_foreign_language='frances' then 'Língua Francesa'
                    when v_foreign_language='ingles' then 'Língua Inglesa'
                    else d.discipline_name end
          else coalesce(nullif(trim(note_match.note_data->>'disciplina'),''),d.discipline_name)
        end as note_name
      ) name_match
      cross join lateral (
        select count(*)::integer as decision_count,
               (array_agg(council_rows.decision))[1] as decision_data
        from jsonb_array_elements(v_council) as council_rows(decision)
        where council_rows.decision->>'alunoId'=v_result.current_student_id
          and (
            lower(trim(coalesce(council_rows.decision->>'disciplina','')))=lower(trim(name_match.note_name))
            or lower(trim(coalesce(council_rows.decision->>'disciplina','')))=lower(trim(d.discipline_name))
            or (d.is_foreign_language_slot and lower(trim(coalesce(council_rows.decision->>'disciplina',''))) in (
              case when lower(name_match.note_name) like '%fran%' then 'francês' else 'inglês' end,
              case when lower(name_match.note_name) like '%fran%' then 'língua francesa' else 'língua inglesa' end
            ))
            or (not d.is_foreign_language_slot and exists (
              select 1 from unnest(d.aliases) as aliases(alias_value)
              where lower(trim(alias_value))=lower(trim(coalesce(council_rows.decision->>'disciplina','')))
            ))
          )
      ) council_match
      where d.curriculum_id=v_curriculum_id
      order by d.sort_order
    loop
      v_note_count := v_discipline.note_count;
      if v_note_count>1 then
        raise exception 'Existem várias fichas operacionais para a disciplina % do aluno %.',v_discipline.discipline_name,v_result.student_name;
      end if;
      v_note_data := coalesce(v_discipline.note_data,'{}'::jsonb);
      v_note_name := v_discipline.note_name;
      v_decision_count := v_discipline.decision_count;
      if v_decision_count>1 then
        raise exception 'Existem decisões duplicadas do Conselho para % / %.',v_result.student_name,v_note_name;
      end if;
      v_decision := v_discipline.decision_data;

      v_variant := '';
      v_discipline_name := v_discipline.discipline_name;
      if v_discipline.is_foreign_language_slot then
        v_variant := case
          when lower(v_note_name) like '%fran%' then 'frances'
          when lower(v_note_name) like '%ingl%' then 'ingles'
          else v_foreign_language
        end;
        if v_variant is null then
          raise exception 'A língua estrangeira do aluno % não está definida; não é possível preservar as notas.',v_result.student_name;
        end if;
        v_foreign_language := coalesce(v_foreign_language,v_variant);
        v_discipline_name := case when v_variant='frances' then 'Língua Francesa' else 'Língua Inglesa' end;
      end if;

      v_mt1 := private.academic_year_grade_value(v_note_data,'mt1');
      v_mt2 := private.academic_year_grade_value(v_note_data,'mt2');
      v_mt3 := private.academic_year_grade_value(v_note_data,'mt3');
      v_ne := private.academic_year_grade_value(v_note_data,'ne');
      v_rec := private.academic_year_grade_value(v_note_data,'rec');
      v_mfd := case
        when v_mt1 is null and v_mt2 is null and v_mt3 is null then null
        else round((coalesce(v_mt1,0)+coalesce(v_mt2,0)+coalesce(v_mt3,0))/3)
      end;
      v_final := case
        when v_result.class_code in ('9','EJA2') then
          case
            when v_rec is not null then round(v_rec)
            when v_mfd is null and v_ne is null then null
            else round(round(coalesce(v_mfd,0))*0.6+coalesce(v_ne,0)*0.4)
          end
        else v_mfd
      end;

      if v_mt1 is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MT1','assessment_period','T1','grade_value',v_mt1,'raw_value',v_note_data->>'mt1','raw_formula',null));
      end if;
      if v_mt2 is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MT2','assessment_period','T2','grade_value',v_mt2,'raw_value',v_note_data->>'mt2','raw_formula',null));
      end if;
      if v_mt3 is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MT3','assessment_period','T3','grade_value',v_mt3,'raw_value',v_note_data->>'mt3','raw_formula',null));
      end if;
      if v_mfd is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MFD','assessment_period','','grade_value',v_mfd,'raw_value',null,'raw_formula','Média arredondada das MT1, MT2 e MT3.'));
      end if;
      if v_ne is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','NE','assessment_period','','grade_value',v_ne,'raw_value',v_note_data->>'ne','raw_formula',null));
      end if;
      if v_rec is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','REC','assessment_period','','grade_value',v_rec,'raw_value',v_note_data->>'rec','raw_formula',null));
      end if;

      v_official := v_final;
      v_original := v_final;
      if v_decision_count=1 then
        v_original := private.academic_year_grade_value(jsonb_build_object('value',v_decision->'notaOriginal'),'value');
        v_official := private.academic_year_grade_value(jsonb_build_object('value',v_decision->'notaOficial'),'value');
        if v_official is null then v_official := 10; end if;
        if v_original is not null and v_final is not null and v_original is distinct from v_final then
          raise exception 'A nota original da acta do Conselho não coincide com o cálculo oficial de % / %. Reveja a acta antes de encerrar.',v_result.student_name,v_note_name;
        end if;
      end if;
      if v_result.final_status='aprovado' and v_official is null then
        raise exception 'O aluno aprovado % não tem classificação final oficial na disciplina %.',v_result.student_name,v_note_name;
      end if;
      if v_official is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object(
          'discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,
          'discipline_variant',v_variant,'grade_type','FINAL','assessment_period','',
          'grade_value',v_official,'raw_value',v_official::text,
          'raw_formula',jsonb_build_object(
            'original_calculated',v_original,
            'council_decision',case when v_decision_count=1 then v_decision else null end,
            'official_result',v_official
          )::text
        ));
      end if;
    end loop;
    v_student_grade_count := jsonb_array_length(v_grade_batch);
    v_batch_upserted_count := private.upsert_academic_year_grades_batch(v_enrollment_id,v_grade_batch);
    v_grade_count := v_grade_count+v_student_grade_count;
    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,after_data,reason,actor_id)
    values (
      'enrollment_grades',v_enrollment_id::text,'committed',
      jsonb_build_object('closure_id',p_closure_id,'school_year',v_closure.school_year,'grade_records',v_student_grade_count,'rows_inserted_or_updated',v_batch_upserted_count),
      'Lote de classificações sincronizado a partir das notas operacionais e decisões oficiais do Conselho.',auth.uid()
    );

    if v_foreign_language is not null then
      update public.academic_history_enrollments set foreign_language=v_foreign_language,updated_at=now() where id=v_enrollment_id;
    end if;

    if v_transition.transition_type='finalist' then
      v_finalists_count := v_finalists_count+1;
      continue;
    end if;

    if v_transition.transition_type not in ('promote','repeat') then
      v_skipped_count := v_skipped_count+1;
      continue;
    end if;

    if v_transition.to_class is null then
      raise exception 'A classe de destino não está definida para %.',v_result.student_name;
    end if;
    if v_transition.transition_type='promote' and (
      (v_result.class_code='7' and v_transition.to_class<>'8')
      or (v_result.class_code='8' and v_transition.to_class<>'9')
      or (v_result.class_code='EJA1' and v_transition.to_class<>'EJA2')
    ) then
      raise exception 'A promoção de % para % não corresponde à progressão curricular prevista.',v_result.class_code,v_transition.to_class;
    end if;
    if v_transition.transition_type='repeat' and (
      v_transition.to_class<>v_result.class_code or v_result.final_status<>'reprovado'
      or v_transition.review_status<>'approved'
    ) then
      raise exception 'A repetência de % não está devidamente autorizada.',v_result.student_name;
    end if;

    v_group := coalesce(v_transition.destination_group,v_result.group_name,v_student_data->>'turma');
    v_shift := coalesce(v_transition.destination_shift,v_result.shift,v_student_data->>'periodo');
    v_learning_path := case when v_transition.to_class in ('EJA1','EJA2') then 'eja' else 'regular' end;
    select count(*) into v_curriculum_count
    from public.academic_history_curricula
    where class_code=v_transition.to_class and learning_path=v_learning_path and is_active
      and (valid_from_school_year is null or valid_from_school_year<=v_closure.next_school_year)
      and (valid_to_school_year is null or valid_to_school_year>=v_closure.next_school_year);
    if v_curriculum_count<>1 then
      raise exception 'O currículo activo da classe de destino % não é único.',v_transition.to_class;
    end if;
    select id into v_curriculum_id from public.academic_history_curricula
    where class_code=v_transition.to_class and learning_path=v_learning_path and is_active limit 1;

    v_master_id := nullif(trim(coalesce(v_student_data->>'masterId','')),'');
    if v_master_id is null then
      v_master_id := gen_random_uuid()::text;
      update public.alunos
         set data=v_student_data||jsonb_build_object('masterId',v_master_id,'_updatedAt',v_now_ms),
             updated_at=now()
       where id=v_result.current_student_id;
      v_student_data := v_student_data||jsonb_build_object('masterId',v_master_id,'_updatedAt',v_now_ms);
    end if;

    if (select count(*) from public.alunos
        where data->>'anoLectivo'=v_closure.school_year
          and data->>'masterId'=v_master_id)<>1 then
      raise exception 'O masterId do aluno % não é exclusivo no Ano Lectivo de origem.',v_result.student_name;
    end if;

    if (select count(*) from public.alunos
        where data->>'anoLectivo'=v_closure.next_school_year
          and data->>'masterId'=v_master_id)>1 then
      raise exception 'Existem vários registos do próximo ano associados ao mesmo masterId de %.',v_result.student_name;
    end if;

    select id,data->>'classe',data->>'turma',data->>'periodo'
      into v_existing_next_id,v_existing_next_class,v_existing_next_group,v_existing_next_shift
    from public.alunos
    where data->>'anoLectivo'=v_closure.next_school_year
      and data->>'masterId'=v_master_id
    limit 1;
    if v_existing_next_id is not null then
      if v_existing_next_class is distinct from v_transition.to_class then
        raise exception 'Já existe um registo de % no próximo ano com classe diferente da transição aprovada.',v_result.student_name;
      end if;
      v_new_student_id := v_existing_next_id;
      v_group := coalesce(v_existing_next_group,v_group);
      v_shift := coalesce(v_existing_next_shift,v_shift);
      update public.alunos
         set data=data||jsonb_build_object('turma',v_group,'periodo',v_shift,'repetente',v_transition.transition_type='repeat','_sitAnoAnterior',coalesce(v_result.result_data->>'calculated_status',v_result.final_status),'_clsAnterior',v_result.class_code,'_anoAnterior',v_closure.school_year,'_updatedAt',v_now_ms),
             updated_at=now()
       where id=v_new_student_id;
    else
      v_new_student_id := gen_random_uuid()::text;
      v_new_data := v_student_data||jsonb_build_object(
        'id',v_new_student_id,
        'masterId',v_master_id,
        'anoLectivo',v_closure.next_school_year,
        'classe',v_transition.to_class,
        'turma',v_group,
        'periodo',v_shift,
        'lingua',case when v_foreign_language='frances' then 'Francês' when v_foreign_language='ingles' then 'Inglês' else coalesce(v_student_data->>'lingua','') end,
        'repetente',v_transition.transition_type='repeat',
        'criadoEm',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        '_sitAnoAnterior',coalesce(v_result.result_data->>'calculated_status',v_result.final_status),
        '_clsAnterior',v_result.class_code,
        '_anoAnterior',v_closure.school_year,
        '_updatedAt',v_now_ms
      );
      insert into public.alunos(id,data) values(v_new_student_id,v_new_data);
    end if;

    insert into public.academic_history_student_links
      (academic_student_id,current_student_id,current_school_year,linked_by,link_method)
    values
      (v_result.academic_student_id,v_new_student_id,v_closure.next_school_year,auth.uid(),'year_transition')
    on conflict (current_student_id,current_school_year) do nothing;

    if exists (
      select 1 from public.academic_history_student_links l
      where l.current_student_id=v_new_student_id
        and l.current_school_year=v_closure.next_school_year
        and l.academic_student_id<>v_result.academic_student_id
    ) then
      raise exception 'O registo operacional do próximo ano já está ligado a outra identidade histórica.';
    end if;

    v_new_enrollment_was_existing := false;
    select * into v_new_enrollment
    from public.academic_history_enrollments
    where academic_student_id=v_result.academic_student_id
      and class_code=v_transition.to_class
      and school_year=v_closure.next_school_year
    for update;

    if found then
      v_new_enrollment_was_existing := true;
      v_before := to_jsonb(v_new_enrollment);
      if v_new_enrollment.final_status is not null or exists (select 1 from public.academic_history_grades g where g.enrollment_id=v_new_enrollment.id) then
        if v_previous_closure_status='opened' then
          -- O ano seguinte já está activo: preservar as classificações que já foram lançadas.
          if v_new_enrollment.curriculum_id is distinct from v_curriculum_id
             or v_new_enrollment.learning_path is distinct from v_learning_path
             or v_new_enrollment.foreign_language is distinct from v_foreign_language then
            raise exception 'A reabertura alteraria o currículo ou a língua de uma matrícula do ano activo para %; é necessária reconciliação manual.',v_result.student_name;
          end if;
          update public.academic_history_enrollments set group_name=v_group,shift=v_shift,updated_at=now() where id=v_new_enrollment.id;
          v_enrollment_id := v_new_enrollment.id;
        else
          raise exception 'Já existem resultados ou classificações no Histórico Escolar para a matrícula do próximo ano de %; é necessária revisão antes de continuar.',v_result.student_name;
        end if;
      else
        update public.academic_history_enrollments
           set curriculum_id=v_curriculum_id,group_name=v_group,shift=v_shift,
               learning_path=v_learning_path,foreign_language=v_foreign_language,
               updated_at=now()
         where id=v_new_enrollment.id;
        v_enrollment_id := v_new_enrollment.id;
      end if;
    else
      select coalesce(max(attempt_number),0)+1 into v_attempt
      from public.academic_history_enrollments
      where academic_student_id=v_result.academic_student_id and class_code=v_transition.to_class;
      insert into public.academic_history_enrollments
        (academic_student_id,curriculum_id,school_year,class_code,group_name,shift,
         learning_path,foreign_language,attempt_number,source_record_key,created_by)
      values
        (v_result.academic_student_id,v_curriculum_id,v_closure.next_school_year,v_transition.to_class,
         v_group,v_shift,v_learning_path,v_foreign_language,v_attempt,
         'year-transition:'||p_closure_id::text||':'||v_transition.id::text,auth.uid())
      returning id into v_enrollment_id;
    end if;

    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values (
      'enrollment',v_enrollment_id::text,case when v_new_enrollment_was_existing and v_previous_closure_status='opened' then 'committed' when v_new_enrollment_was_existing then 'updated' else 'created' end,
      case when v_new_enrollment_was_existing then v_before else null end,
      jsonb_build_object('school_year',v_closure.next_school_year,'class_code',v_transition.to_class,'group_name',v_group,'shift',v_shift,'attempt_number',case when v_new_enrollment_was_existing then v_new_enrollment.attempt_number else v_attempt end,'closure_id',p_closure_id),
      'Matrícula do novo Ano Lectivo criada ou confirmada pela transição anual.',auth.uid()
    );

    insert into public.academic_year_audit_log
      (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values (
      p_closure_id,'student_transition',v_result.current_student_id,'next_year_student_materialized',
      jsonb_build_object('current_student_id',v_result.current_student_id,'academic_student_id',v_result.academic_student_id),
      jsonb_build_object('new_student_id',v_new_student_id,'school_year',v_closure.next_school_year,'class_code',v_transition.to_class,'group_name',v_group,'shift',v_shift,'transition_type',v_transition.transition_type,'master_id',v_master_id),
      'Novo registo operacional e matrícula histórica associados à mesma identidade permanente.',auth.uid()
    );

    update public.academic_year_transitions
       set destination_group=v_group,destination_shift=v_shift,new_student_id=v_new_student_id,updated_at=now()
     where id=v_transition.id;
    v_new_students_count := v_new_students_count+1;
  end loop;

  update public.academic_year_closures
     set status='transition_ready',updated_by=auth.uid(),updated_at=now()
   where id=p_closure_id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    p_closure_id,'academic_year_closure',p_closure_id::text,'academic_year_transition_materialized',
    jsonb_build_object('status','archived'),
    jsonb_build_object(
      'status','transition_ready','current_year_enrollments',v_enrollment_count,
      'official_grade_records',v_grade_count,'next_year_students',v_new_students_count,
      'finalists_without_next_enrollment',v_finalists_count,'other_outcomes_without_next_enrollment',v_skipped_count
    ),
    'Histórico Escolar materializado e matrículas do novo Ano Lectivo criadas transaccionalmente.',auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,'status','transition_ready','idempotent',false,
    'current_year_enrollments',v_enrollment_count,'official_grade_records',v_grade_count,
    'next_year_students',v_new_students_count,'finalists_without_next_enrollment',v_finalists_count,
    'other_outcomes_without_next_enrollment',v_skipped_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.fail_academic_history_import(p_import_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem encerrar uma importação com erro.';
  end if;
  update public.academic_history_imports
  set import_status='failed',
      notes=coalesce(nullif(left(p_reason,1000),''),notes),
      updated_at=now()
  where id=p_import_id and import_status in ('parsing','review');
  if not found then
    raise exception 'A importação não existe ou já não pode ser marcada como falhada.';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.find_academic_history_import_by_sha256(p_file_sha256 text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_result jsonb;
  v_hash text := lower(trim(coalesce(p_file_sha256, '')));
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar importações.';
  end if;

  if v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'SHA-256 inválido.';
  end if;

  select jsonb_build_object(
    'id', i.id,
    'file_name', i.file_name,
    'import_status', i.import_status,
    'total_rows', i.total_rows,
    'accepted_rows', i.accepted_rows,
    'created_at', i.created_at
  )
  into v_result
  from public.academic_history_imports i
  where i.file_sha256 = v_hash
    and i.import_status in ('parsing', 'review', 'validated', 'committed')
  order by i.created_at desc
  limit 1;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_history_import(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar importações.';
  end if;
  select jsonb_build_object(
    'import', to_jsonb(i),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.source_sheet,r.source_row)
      from public.academic_history_import_rows r where r.import_id=i.id
    ),'[]'::jsonb)
  ) into v_result
  from public.academic_history_imports i
  where i.id=p_import_id;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_history_import_report()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar o relatório de importações.';
  end if;

  with versions as (
    select
      i.row_archive_batch_id as version_id,
      i.id as source_import_id,
      i.file_name,
      i.source_school_year,
      i.source_class_code,
      i.source_group,
      i.source_shift,
      i.created_at as import_created_at,
      true as is_current
    from public.academic_history_imports i

    union all

    select
      a.archive_batch_id as version_id,
      min(a.source_import_id::text)::uuid as source_import_id,
      max(a.file_name) as file_name,
      max(a.source_school_year) as source_school_year,
      max(a.source_class_code) as source_class_code,
      max(a.source_group) as source_group,
      max(a.source_shift) as source_shift,
      max(a.import_created_at) as import_created_at,
      false as is_current
    from public.academic_history_import_row_archive a
    where not exists (
      select 1 from public.academic_history_imports i
      where i.row_archive_batch_id = a.archive_batch_id
    )
    group by a.archive_batch_id
  ),
  all_rows as (
    select
      i.row_archive_batch_id as version_id,
      i.id as source_import_id,
      i.file_name,
      r.source_sheet,
      r.source_row,
      r.source_process_number,
      r.source_full_name,
      r.match_status,
      r.review_note
    from public.academic_history_import_rows r
    join public.academic_history_imports i on i.id = r.import_id

    union all

    select
      a.archive_batch_id as version_id,
      a.source_import_id,
      a.file_name,
      a.source_sheet,
      a.source_row,
      a.source_process_number,
      a.source_full_name,
      a.match_status,
      a.review_note
    from public.academic_history_import_row_archive a
  ),
  row_stats as (
    select
      r.version_id,
      count(*)::integer as total,
      count(*) filter (where r.match_status='committed')::integer as copied,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'classCode',v.source_class_code,
        'group',coalesce(v.source_group,'—'),
        'year',v.source_school_year
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status='rejected'
          and r.review_note ilike '%Ignorado automaticamente: aluno não encontrado na lista actual do sistema%'
      ),'[]'::jsonb) as missing,
      coalesce(jsonb_agg(jsonb_build_object(
        'sourceRow',r.source_row,
        'sourceSheet',r.source_sheet,
        'processNumber',coalesce(r.source_process_number,''),
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'status',coalesce(r.match_status,'<NULL>'),
        'reason',coalesce(nullif(btrim(r.review_note),''),'Sem motivo registado'),
        'fileName',r.file_name,
        'importId',r.source_import_id
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status is distinct from 'committed'
      ),'[]'::jsonb) as exceptions
    from all_rows r
    join versions v on v.version_id = r.version_id
    group by r.version_id
  ),
  status_stats as (
    select grouped.version_id,
      jsonb_object_agg(grouped.status_key,grouped.amount) as status_counts
    from (
      select version_id,coalesce(match_status,'<NULL>') as status_key,count(*)::integer as amount
      from all_rows
      group by version_id,coalesce(match_status,'<NULL>')
    ) grouped
    group by grouped.version_id
  ),
  enrollment_stats as (
    select e.import_id,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(s.full_name),''),'Identidade histórica sem nome'),
        'classCode',e.class_code,
        'group',coalesce(e.group_name,'—'),
        'year',e.school_year,
        'status','Não Transita'
      ) order by s.full_name) filter (
        where lower(btrim(coalesce(e.final_status,''))) in ('reprovado','não transita','nao transita')
           or lower(btrim(coalesce(e.final_observation,''))) in ('não transita','nao transita','reprovado')
      ),'[]'::jsonb) as blocked,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(s.full_name),''),'Identidade histórica sem nome'),
        'classCode',e.class_code,
        'group',coalesce(e.group_name,'—'),
        'year',e.school_year,
        'status',coalesce(nullif(btrim(e.final_observation),''),nullif(btrim(e.final_status),''),'Situação não registada')
      ) order by s.full_name) filter (
        where (nullif(btrim(e.final_status),'') is null
          or lower(btrim(e.final_status)) in ('por_apurar','recurso'))
          and not (
            lower(btrim(coalesce(e.final_status,''))) in ('reprovado','não transita','nao transita')
            or lower(btrim(coalesce(e.final_observation,''))) in ('não transita','nao transita','reprovado')
          )
      ),'[]'::jsonb) as indeterminate
    from public.academic_history_enrollments e
    left join public.academic_history_students s on s.id=e.academic_student_id
    where e.import_id is not null
    group by e.import_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.version_id,
    'sourceImportId',v.source_import_id,
    'fileName',v.file_name,
    'year',coalesce(v.source_school_year,''),
    'classCode',coalesce(v.source_class_code,''),
    'group',coalesce(v.source_group,''),
    'shift',coalesce(v.source_shift,''),
    'total',coalesce(rs.total,0),
    'copied',coalesce(rs.copied,0),
    'missing',coalesce(rs.missing,'[]'::jsonb),
    'statusCounts',coalesce(ss.status_counts,'{}'::jsonb),
    'exceptions',coalesce(rs.exceptions,'[]'::jsonb),
    'blocked',case when v.is_current then coalesce(es.blocked,'[]'::jsonb) else '[]'::jsonb end,
    'indeterminate',case when v.is_current then coalesce(es.indeterminate,'[]'::jsonb) else '[]'::jsonb end
  ) order by v.source_school_year,v.source_class_code,v.source_group,v.source_shift,v.import_created_at),'[]'::jsonb)
  into v_result
  from versions v
  left join row_stats rs on rs.version_id=v.version_id
  left join status_stats ss on ss.version_id=v.version_id
  left join enrollment_stats es on es.import_id=v.source_import_id and v.is_current;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_history_import_review_context(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
 if auth.uid() is null or not private.can_manage_academic_history() then
  raise exception 'Apenas a Administração ou a Secretaria podem consultar a revisão automática.';
 end if;
 select jsonb_build_object(
  'import',to_jsonb(i),
  'rows',coalesce(jsonb_agg(jsonb_build_object(
   'row_id',r.id,
   'candidates',coalesce((
    select jsonb_agg(jsonb_build_object('id',c.id,'process_number',c.process_number,'full_name',c.full_name,
      'process_number_normalized',c.process_number_normalized,'full_name_normalized',c.full_name_normalized) order by c.full_name)
    from (
     select s.* from public.academic_history_students s
     where (
      select count(distinct src.token)
      from regexp_split_to_table(coalesce(r.source_name_normalized,''),'[[:space:]]+') as src(token)
      where exists(
       select 1 from regexp_split_to_table(coalesce(s.full_name_normalized,''),'[[:space:]]+') as dst(token)
       where src.token=dst.token
        or (length(src.token)=1 and dst.token like src.token||'%')
        or (length(dst.token)=1 and src.token like dst.token||'%')
      )
     )>=2
    ) c
   ),'[]'::jsonb),
   'duplicates',coalesce((
    select jsonb_agg(jsonb_build_object('student_id',s.id,'full_name',s.full_name,'enrollment_id',e.id,
     'source_file_name',e.source_file_name,'source_sheet',e.source_sheet,'source_row',e.source_row) order by e.created_at desc)
    from public.academic_history_students s
    join public.academic_history_enrollments e on e.academic_student_id=s.id
    where s.full_name_normalized=r.source_name_normalized
     and (nullif(r.source_process_normalized,'') is null or s.process_number_normalized=r.source_process_normalized)
     and e.class_code=i.source_class_code and e.school_year=i.source_school_year
   ),'[]'::jsonb)
  ) order by r.source_sheet,r.source_row) filter(where r.id is not null),'[]'::jsonb)
 ) into v_result
 from public.academic_history_imports i
 left join public.academic_history_import_rows r on r.import_id=i.id
 where i.id=p_import_id group by i.id;
 if v_result is null then raise exception 'Importação não encontrada.'; end if;
 return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_year_identity_reviews(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_rows jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar a revisão de identidades.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'review_id', r.id,
      'current_student_id', r.current_student_id,
      'student_name', y.student_name,
      'process_number', y.process_number,
      'class_code', y.class_code,
      'group_name', y.group_name,
      'identity_status', y.identity_status,
      'review_status', r.review_status,
      'candidate_student_ids', to_jsonb(r.candidate_student_ids),
      'candidates', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id, 'full_name', s.full_name,
          'process_number', s.process_number,
          'birth_date', s.birth_date
        ) order by s.full_name)
        from public.academic_history_students s
        where s.id = any(r.candidate_student_ids)
      ), '[]'::jsonb)
    ) order by y.class_code,y.student_name
  ), '[]'::jsonb)
  into v_rows
  from public.academic_year_identity_reviews r
  join public.academic_year_results y
    on y.closure_id = r.closure_id and y.current_student_id = r.current_student_id
  where r.closure_id = p_closure_id;

  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_year_test_state(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_state jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar o estado da reversão experimental.';
  end if;

  select jsonb_build_object(
    'is_test',s.is_test,
    'snapshot_status',s.snapshot_status,
    'sealed_at',s.sealed_at,
    'rolled_back_at',s.rolled_back_at,
    'blocked_reason',s.blocked_reason
  ) into v_state
  from public.academic_year_test_snapshots s
  where s.closure_id=p_closure_id;

  return coalesce(v_state,jsonb_build_object('is_test',false,'snapshot_status',null));
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_year_transition_reviews(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_rows jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar a revisão das transições.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'transition_id',t.id,
    'current_student_id',t.current_student_id,
    'student_name',r.student_name,
    'class_code',r.class_code,
    'final_status',r.final_status,
    'transition_type',t.transition_type,
    'review_status',t.review_status,
    'decision_reason',t.decision_reason
  ) order by r.class_code,r.student_name),'[]'::jsonb)
  into v_rows
  from public.academic_year_transitions t
  join public.academic_year_results r
    on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
  where t.closure_id=p_closure_id
    and t.review_status='pending';
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_student_academic_history(p_current_student_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar históricos escolares.';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'enrollment', to_jsonb(e),
      'curriculum', jsonb_build_object('key',c.curriculum_key,'name',c.curriculum_name),
      'grades', coalesce((
        select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type,g.assessment_period)
        from public.academic_history_grades g where g.enrollment_id=e.id
      ),'[]'::jsonb)
    ) order by e.school_year,e.class_code,e.attempt_number
  ),'[]'::jsonb) into v_result
  from (
    select distinct l.academic_student_id
    from public.academic_history_student_links l
    where l.current_student_id=p_current_student_id
  ) l
  join public.academic_history_enrollments e on e.academic_student_id=l.academic_student_id
  join public.academic_history_curricula c on c.id=e.curriculum_id;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare first_admin boolean;
declare profile_name text;
begin
  select not exists (
    select 1 from public.profiles p where p.role='admin' and p.status='active'
  ) into first_admin;

  profile_name := case
    when lower(coalesce(new.email,''))='macrinondimba@gmail.com'
      then 'Macrino Gregório Ndimba Salvador'
    else coalesce(new.raw_user_meta_data ->> 'full_name','')
  end;

  insert into public.profiles (id, full_name, email, role, status)
  values (
    new.id,
    profile_name,
    coalesce(new.email, ''),
    case when first_admin and lower(coalesce(new.email,''))='macrinondimba@gmail.com' then 'admin' else 'pending' end,
    case when first_admin and lower(coalesce(new.email,''))='macrinondimba@gmail.com' then 'active' else 'pending' end
  )
  on conflict (id) do update set email = excluded.email, full_name = excluded.full_name;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_academic_history_imports()
 RETURNS TABLE(id uuid, file_name text, source_school_year text, source_class_code text, import_status text, total_rows integer, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem listar importações.';
  end if;
  return query
  select i.id,i.file_name,i.source_school_year,i.source_class_code,
         i.import_status,i.total_rows,i.created_at
  from public.academic_history_imports i
  order by i.created_at desc
  limit 30;
end;
$function$;

CREATE OR REPLACE FUNCTION public.open_academic_year(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_cfg_data jsonb;
  v_new_cfg jsonb;
  v_current_year text;
  v_results_count integer;
  v_current_enrollments_count integer;
  v_next_transitions_count integer;
  v_finalists_count integer;
  v_now_ms bigint;
  v_previous_status text;
  v_reconciled_after_open boolean := false;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode abrir o novo Ano Lectivo.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then raise exception 'Processo anual não encontrado.'; end if;
  perform set_config('app.academic_year_test_closure_id',p_closure_id::text,true);

  select data into v_cfg_data
  from public.cfg
  where id='main'
  for update;
  if not found or jsonb_typeof(v_cfg_data->'v') is distinct from 'object' then
    raise exception 'As definições principais do sistema não estão disponíveis no Supabase.';
  end if;
  v_current_year := v_cfg_data #>> '{v,ano}';

  if v_closure.status='opened' then
    if v_current_year is distinct from v_closure.next_school_year then
      raise exception 'O processo já foi aberto, mas o ano activo da configuração foi alterado. Não será sobrescrito automaticamente.';
    end if;
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','opened','idempotent',true,
      'previous_school_year',v_closure.school_year,'active_school_year',v_closure.next_school_year,
      'current_year_enrollments',(select count(*) from public.academic_history_enrollments e where e.school_year=v_closure.school_year and e.source_record_key like 'academic-year-closure:'||p_closure_id::text||':%'),
      'next_year_students',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.new_student_id is not null),
      'finalists_without_next_enrollment',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.transition_type='finalist')
    );
  end if;

  if v_closure.status<>'archived' then
    raise exception 'O arquivo final verificado tem de estar concluído antes da abertura do novo Ano Lectivo.';
  end if;
  if v_closure.previous_version_id is not null then
    select status into v_previous_status from public.academic_year_closures where id=v_closure.previous_version_id;
    if v_previous_status='opened' and v_current_year=v_closure.next_school_year then
      v_reconciled_after_open := true;
    end if;
  end if;
  if v_current_year is distinct from v_closure.school_year and not v_reconciled_after_open then
    raise exception 'O ano activo nas definições (%), não corresponde ao ano de origem (%). Actualize ou reveja a configuração antes de abrir o novo ano.',v_current_year,v_closure.school_year;
  end if;
  if not exists (
    select 1 from public.academic_year_archives a
    where a.closure_id=p_closure_id and a.archive_status='verified'
  ) then
    raise exception 'A abertura exige o arquivo integral verificado.';
  end if;

  select count(*) into v_results_count
  from public.academic_year_results
  where closure_id=p_closure_id;
  if v_results_count=0 then
    raise exception 'Não existem resultados anuais consolidados.';
  end if;

  select count(*) into v_current_enrollments_count
  from public.academic_history_enrollments e
  where e.school_year=v_closure.school_year
    and e.source_record_key like 'academic-year-closure:'||p_closure_id::text||':%';
  if v_current_enrollments_count<>v_results_count then
    raise exception 'O Histórico Escolar do ano de origem está incompleto (% matrículas para % resultados).',v_current_enrollments_count,v_results_count;
  end if;

  if exists (select 1 from public.academic_year_identity_reviews i where i.closure_id=p_closure_id and i.review_status='pending')
     or exists (select 1 from public.academic_year_results r where r.closure_id=p_closure_id and (r.identity_status not in ('linked','created_new') or r.final_status in ('recurso','por_apurar'))) then
    raise exception 'Ainda existem identidades ou resultados por resolver.';
  end if;

  if exists (
    select 1
    from public.academic_year_transitions t
    join public.academic_year_results r
      on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
    left join public.academic_history_student_links l
      on l.current_student_id=t.new_student_id
     and l.current_school_year=v_closure.next_school_year
     and l.academic_student_id=r.academic_student_id
    left join public.academic_history_enrollments e
      on e.academic_student_id=r.academic_student_id
     and e.class_code=t.to_class
     and e.school_year=v_closure.next_school_year
    left join public.alunos a
      on a.id=t.new_student_id
     and a.data->>'anoLectivo'=v_closure.next_school_year
     and a.data->>'classe'=t.to_class
    where t.closure_id=p_closure_id
      and t.transition_type in ('promote','repeat')
      and (t.new_student_id is null or l.id is null or e.id is null or a.id is null)
  ) then
    raise exception 'Existem alunos autorizados sem registo operacional, ligação histórica ou matrícula no novo ano.';
  end if;

  if exists (
    select 1
    from public.academic_year_transitions t
    join public.academic_year_results r
      on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
    where t.closure_id=p_closure_id
      and t.transition_type not in ('promote','repeat')
      and (
        t.new_student_id is not null
        or exists (select 1 from public.academic_history_student_links l where l.academic_student_id=r.academic_student_id and l.current_school_year=v_closure.next_school_year)
        or exists (select 1 from public.academic_history_enrollments e where e.academic_student_id=r.academic_student_id and e.school_year=v_closure.next_school_year)
        or exists (
          select 1 from public.alunos current_row
          join public.alunos next_row
            on next_row.data->>'masterId'=current_row.data->>'masterId'
           and next_row.data->>'anoLectivo'=v_closure.next_school_year
          where current_row.id=r.current_student_id
            and nullif(current_row.data->>'masterId','') is not null
        )
      )
  ) or exists (
    select 1 from public.academic_year_transitions t
    where t.closure_id=p_closure_id
      and (t.review_status='pending' or t.transition_type in ('manual_review','pending'))
  ) then
    raise exception 'Existem destinos indevidos, finalistas matriculados ou revisões pendentes.';
  end if;

  select count(*) into v_next_transitions_count
  from public.academic_year_transitions
  where closure_id=p_closure_id and transition_type in ('promote','repeat') and new_student_id is not null;

  select count(*) into v_finalists_count
  from public.academic_year_transitions
  where closure_id=p_closure_id and transition_type='finalist';

  v_now_ms := floor(extract(epoch from clock_timestamp())*1000)::bigint;
  v_new_cfg := v_cfg_data;
  if not v_reconciled_after_open then
    v_new_cfg := jsonb_set(
      jsonb_set(v_cfg_data,'{v,ano}',to_jsonb(v_closure.next_school_year),true),
      '{_updatedAt}',to_jsonb(v_now_ms),true
    );
    update public.cfg set data=v_new_cfg,updated_at=now() where id='main';
  end if;

  update public.academic_year_closures
     set status='opened',opened_at=now(),updated_by=auth.uid(),updated_at=now()
   where id=p_closure_id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    p_closure_id,'academic_year_closure',p_closure_id::text,case when v_reconciled_after_open then 'academic_year_reconciled' else 'academic_year_opened' end,
    jsonb_build_object('active_school_year',v_current_year,'status','transition_ready'),
    jsonb_build_object(
      'active_school_year',v_closure.next_school_year,'status','opened',
      'current_year_enrollments',v_current_enrollments_count,
      'next_year_students',v_next_transitions_count,
      'finalists_without_next_enrollment',v_finalists_count,
      'cfg_updated_at_ms',v_now_ms
    ),
    'Abertura explícita do novo Ano Lectivo depois da verificação do arquivo, Histórico Escolar e matrículas.',auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,'status','opened','idempotent',false,
    'previous_school_year',v_closure.school_year,'active_school_year',v_closure.next_school_year,
    'current_year_enrollments',v_current_enrollments_count,
    'next_year_students',v_next_transitions_count,
    'finalists_without_next_enrollment',v_finalists_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_academic_year_identity_reviews(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_result public.academic_year_results%rowtype;
  v_candidates uuid[];
  v_created integer := 0;
  v_pending integer := 0;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode preparar a revisão de identidades.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = p_closure_id
  for update;

  if not found or v_closure.status not in ('results_consolidated','blocked','reviewing') then
    raise exception 'O processo anual não está num estado que permita rever identidades.';
  end if;

  for v_result in
    select * from public.academic_year_results
    where closure_id = p_closure_id
      and identity_status in ('pending','ambiguous')
    order by class_code, student_name
    for update
  loop
    v_candidates := '{}'::uuid[];

    -- Uma ligação histórica previamente confirmada para este aluno/ano tem prioridade.
    select coalesce(array_agg(l.academic_student_id), '{}'::uuid[])
      into v_candidates
      from public.academic_history_student_links l
     where l.current_student_id = v_result.current_student_id
       and l.current_school_year = v_closure.school_year;

    if coalesce(cardinality(v_candidates),0) = 0
       and nullif(v_result.result_data->>'process_number_normalized','') is not null then
      select coalesce(array_agg(s.id order by s.full_name), '{}'::uuid[])
      into v_candidates
      from public.academic_history_students s
      where s.process_number_normalized = v_result.result_data->>'process_number_normalized';
    end if;

    -- O nome exacto só é usado como segunda hipótese; nunca se faz associação automática.
    if coalesce(cardinality(v_candidates),0) = 0
       and nullif(v_result.result_data->>'full_name_normalized','') is not null then
      select coalesce(array_agg(s.id order by s.full_name), '{}'::uuid[])
      into v_candidates
      from public.academic_history_students s
      where s.full_name_normalized = v_result.result_data->>'full_name_normalized';
    end if;

    insert into public.academic_year_identity_reviews (
      closure_id, current_student_id, candidate_student_ids, created_by
    ) values (
      p_closure_id, v_result.current_student_id, coalesce(v_candidates,'{}'::uuid[]), auth.uid()
    )
    on conflict (closure_id,current_student_id) do update
      set candidate_student_ids = excluded.candidate_student_ids,
          updated_at = now()
      where public.academic_year_identity_reviews.review_status = 'pending';

    update public.academic_year_results
       set identity_status = case when cardinality(coalesce(v_candidates,'{}'::uuid[])) > 1
                                  then 'ambiguous' else 'pending' end
     where id = v_result.id;

    v_created := v_created + 1;
  end loop;

  select count(*) into v_pending
  from public.academic_year_identity_reviews
  where closure_id = p_closure_id and review_status = 'pending';

  update public.academic_year_closures
     set status = 'reviewing', updated_at = now(), updated_by = auth.uid()
   where id = p_closure_id;

  insert into public.academic_year_audit_log
    (closure_id, entity_type, entity_id, action, after_data, actor_id)
  values
    (p_closure_id, 'identity_review', p_closure_id::text, 'identity_candidates_prepared',
     jsonb_build_object('processed_results',v_created,'pending_reviews',v_pending), auth.uid());

  return jsonb_build_object('processed_results',v_created,'pending_reviews',v_pending);
end;
$function$;

CREATE OR REPLACE FUNCTION public.refresh_academic_history_import_pending_rows(p_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_row jsonb;
  v_name_cell text;
  v_identity_source text;
  v_expected_col text;
  v_updated integer := 0;
  v_inserted integer := 0;
  v_retired integer := 0;
  v_already_committed integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar importações.';
  end if;
  select * into v_import from public.academic_history_imports
   where id=p_import_id for update;
  if not found or v_import.import_status not in ('review','committed') then
    raise exception 'Importação inexistente ou num estado que não permite reconciliação.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas actualizadas têm de ser enviadas como uma lista.';
  end if;

  update public.academic_history_import_rows r
     set match_status='duplicate',
         reviewed_by=coalesce(r.reviewed_by,auth.uid()),
         reviewed_at=coalesce(r.reviewed_at,now()),
         review_note=coalesce(r.review_note,'') ||
           case when coalesce(r.review_note,'')='' then '' else ' ' end ||
           'Já gravado anteriormente; registo histórico preservado.'
   where r.import_id=p_import_id
     and exists(select 1 from public.academic_history_enrollments e where e.import_row_id=r.id);
  get diagnostics v_already_committed = row_count;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_name_cell := coalesce(v_row->'raw_student_data'->>'source_name_cell','');
    v_identity_source := coalesce(v_row->'raw_student_data'->>'identity_source','');
    v_expected_col := case when v_identity_source='Lista dos alunos' then 'D' else 'C' end;
    if coalesce(v_row->>'source_sheet','') <> 'Pauta Final'
       or coalesce((v_row->>'source_row')::integer,0) < 16
       or nullif(trim(v_row->>'source_full_name'),'') is null
       or v_name_cell !~ ('^' || v_expected_col || '[0-9]+$')
       or (v_row->>'source_row')::integer <> substring(v_name_cell from 2)::integer then
      raise exception 'Linha incompatível com a folha de identidade do modelo histórico (coluna C ou D, a partir da linha 16).';
    end if;

    update public.academic_history_import_rows r
       set source_full_name=v_row->>'source_full_name',
           source_name_normalized=nullif(v_row->>'source_name_normalized',''),
           raw_student_data=coalesce(v_row->'raw_student_data','{}'::jsonb),
           match_status='candidate',match_method='parser_refresh',
           proposed_student_id=null,match_score=null,
           reviewed_by=null,reviewed_at=null,review_note=null
     where r.import_id=p_import_id and r.source_sheet=v_row->>'source_sheet'
       and r.source_row=(v_row->>'source_row')::integer
       and not exists(select 1 from public.academic_history_enrollments e where e.import_row_id=r.id)
       and (
         r.match_status in ('candidate','pending')
         or (r.match_status='rejected'
             and coalesce(r.raw_student_data->>'source_name_cell','') !~ '^[CD][0-9]+$')
       );
    if found then v_updated:=v_updated+1;
    elsif not exists(
      select 1 from public.academic_history_import_rows r
       where r.import_id=p_import_id and r.source_sheet=v_row->>'source_sheet'
         and r.source_row=(v_row->>'source_row')::integer
    ) then
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      );
      v_inserted:=v_inserted+1;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna de identidade.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set import_status='review',
         total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.6.0-fixed-2025-headers',
         committed_at=null,committed_by=null,updated_at=now()
   where id=p_import_id;
  return jsonb_build_object(
    'updated_rows',v_updated,'inserted_rows',v_inserted,
    'retired_invalid_rows',v_retired,'already_committed_rows',v_already_committed
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.register_academic_year_archive(p_closure_id uuid, p_storage_path text, p_file_name text, p_sha256 text, p_file_size_bytes bigint, p_manifest jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_existing public.academic_year_archives%rowtype;
  v_archive_id uuid;
  v_object_size bigint;
  v_pending_identities integer;
  v_unlinked_results integer;
  v_pending_transitions integer;
  v_unresolved_results integer;
  v_missing_current_history integer;
  v_missing_next_enrollments integer;
  v_excluded_next_enrollments integer;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode registar o arquivo anual.';
  end if;

  if p_closure_id is null
     or p_storage_path is null
     or p_storage_path not like 'closures/' || p_closure_id::text || '/%'
     or nullif(trim(p_file_name),'') is null
     or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > 104857600
     or coalesce(jsonb_typeof(p_manifest),'') <> 'object'
     or p_manifest->>'closure_id' is distinct from p_closure_id::text
     or jsonb_typeof(p_manifest->'files') is distinct from 'array'
     or nullif(p_manifest->>'schema_version','') is null then
    raise exception 'Metadados do arquivo inválidos ou fora dos limites permitidos.';
  end if;

  -- Bloqueia primeiro a versão anual para serializar tentativas concorrentes.
  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then
    raise exception 'Processo anual não encontrado.';
  end if;

  select * into v_existing
  from public.academic_year_archives
  where closure_id=p_closure_id and archive_status='verified'
  for update;

  if found then
    if v_existing.sha256=p_sha256 and v_existing.storage_path=p_storage_path then
      return jsonb_build_object(
        'archive_id',v_existing.id,'archive_status','verified',
        'sha256',v_existing.sha256,'idempotent',true
      );
    end if;
    raise exception 'Esta versão do Ano Lectivo já tem um arquivo verificado. Reabra o processo para criar uma nova versão.';
  end if;

  if v_closure.status <> 'transition_ready' then
    raise exception 'A transição e a materialização histórica têm de estar concluídas antes do arquivo final.';
  end if;
  if p_manifest->>'school_year' is distinct from v_closure.school_year
     or p_manifest->>'next_school_year' is distinct from v_closure.next_school_year then
    raise exception 'O manifesto não corresponde ao Ano Lectivo desta versão.';
  end if;

  select count(*) into v_pending_identities
  from public.academic_year_identity_reviews
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unlinked_results
  from public.academic_year_results
  where closure_id=p_closure_id and identity_status not in ('linked','created_new');

  select count(*) into v_pending_transitions
  from public.academic_year_transitions
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unresolved_results
  from public.academic_year_results
  where closure_id=p_closure_id and final_status='por_apurar';

  if v_pending_identities>0 or v_unlinked_results>0
     or v_pending_transitions>0 or v_unresolved_results>0 then
    raise exception 'Arquivo bloqueado: identidades pendentes %, resultados sem identidade %, revisões administrativas pendentes %, resultados por apurar %.',
      v_pending_identities,v_unlinked_results,v_pending_transitions,v_unresolved_results;
  end if;

  select count(*) into v_missing_current_history
  from public.academic_year_results r
  where r.closure_id=p_closure_id
    and not exists (
      select 1 from public.academic_history_enrollments e
      where e.academic_student_id=r.academic_student_id
        and e.school_year=v_closure.school_year
        and e.class_code=r.class_code
        and e.source_record_key='academic-year-closure:'||p_closure_id::text||':'||r.current_student_id
    );

  select count(*) into v_missing_next_enrollments
  from public.academic_year_transitions t
  join public.academic_year_results r
    on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
  where t.closure_id=p_closure_id
    and t.transition_type in ('promote','repeat')
    and (
      t.new_student_id is null
      or not exists (
        select 1 from public.alunos a
        where a.id=t.new_student_id
          and a.data->>'anoLectivo'=v_closure.next_school_year
          and a.data->>'classe'=t.to_class
      )
      or not exists (
        select 1 from public.academic_history_student_links l
        where l.academic_student_id=r.academic_student_id
          and l.current_student_id=t.new_student_id
          and l.current_school_year=v_closure.next_school_year
      )
      or not exists (
        select 1 from public.academic_history_enrollments e
        where e.academic_student_id=r.academic_student_id
          and e.school_year=v_closure.next_school_year
          and e.class_code=t.to_class
      )
    );

  select count(*) into v_excluded_next_enrollments
  from public.academic_year_transitions t
  join public.academic_year_results r
    on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
  where t.closure_id=p_closure_id
    and t.transition_type not in ('promote','repeat')
    and (
      t.new_student_id is not null
      or exists (
        select 1 from public.academic_history_student_links l
        where l.academic_student_id=r.academic_student_id
          and l.current_school_year=v_closure.next_school_year
      )
      or exists (
        select 1 from public.academic_history_enrollments e
        where e.academic_student_id=r.academic_student_id
          and e.school_year=v_closure.next_school_year
      )
      or exists (
        select 1 from public.alunos current_row
        join public.alunos next_row
          on next_row.data->>'masterId'=current_row.data->>'masterId'
         and next_row.data->>'anoLectivo'=v_closure.next_school_year
        where current_row.id=r.current_student_id
          and nullif(current_row.data->>'masterId','') is not null
      )
    );

  if v_missing_current_history>0 or v_missing_next_enrollments>0 or v_excluded_next_enrollments>0 then
    raise exception 'Arquivo bloqueado: matrículas históricas em falta %, novas matrículas incompletas %, destinos excluídos com matrícula indevida %.',
      v_missing_current_history,v_missing_next_enrollments,v_excluded_next_enrollments;
  end if;

  select nullif(o.metadata->>'size','')::bigint
    into v_object_size
    from storage.objects o
   where o.bucket_id='academic-year-archives'
     and o.name=p_storage_path;

  if not found or v_object_size is distinct from p_file_size_bytes then
    raise exception 'O ficheiro não existe no bucket privado ou o tamanho não corresponde ao arquivo verificado.';
  end if;

  insert into public.academic_year_archives (
    closure_id,storage_bucket,storage_path,file_name,sha256,file_size_bytes,
    manifest,archive_status,uploaded_by,verified_at
  ) values (
    p_closure_id,'academic-year-archives',p_storage_path,p_file_name,p_sha256,
    p_file_size_bytes,p_manifest,'verified',auth.uid(),now()
  ) returning id into v_archive_id;

  update public.academic_year_closures
     set status='archived',archived_at=now(),updated_at=now(),updated_by=auth.uid()
   where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_archive',v_archive_id::text,'archive_uploaded_verified',
    jsonb_build_object(
      'storage_path',p_storage_path,'sha256',p_sha256,
      'file_size_bytes',p_file_size_bytes,'manifest',p_manifest
    ),
    'Arquivo integral enviado para Storage privado e verificado por SHA-256 após download.',auth.uid()
  );

  return jsonb_build_object(
    'archive_id',v_archive_id,'archive_status','verified',
    'sha256',p_sha256,'file_size_bytes',p_file_size_bytes,'idempotent',false
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.reject_academic_year_repeat(p_transition_id uuid, p_decision_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_transition public.academic_year_transitions%rowtype;
  v_result public.academic_year_results%rowtype;
  v_closure public.academic_year_closures%rowtype;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode decidir a revisão de repetência.';
  end if;
  if length(trim(coalesce(p_decision_reason,''))) < 5 then
    raise exception 'Registe a fundamentação da decisão administrativa.';
  end if;

  select * into v_transition
  from public.academic_year_transitions
  where id=p_transition_id
  for update;
  if not found or v_transition.review_status<>'pending'
     or v_transition.transition_type<>'manual_review' then
    raise exception 'A revisão de repetência não está pendente.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=v_transition.closure_id
  for update;
  if not found or v_closure.status<>'reviewing' then
    raise exception 'A revisão administrativa deste encerramento já não está activa.';
  end if;

  select * into v_result
  from public.academic_year_results
  where closure_id=v_transition.closure_id
    and current_student_id=v_transition.current_student_id
  for update;
  if not found or v_result.final_status<>'reprovado' then
    raise exception 'Só um aluno com resultado final reprovado pode receber esta decisão.';
  end if;

  update public.academic_year_transitions
     set transition_type='no_continuation',
         to_class=null,
         review_status='rejected',
         decision_reason=trim(p_decision_reason),
         decided_by=auth.uid(),
         decided_at=now(),
         updated_at=now()
   where id=v_transition.id;

  update public.academic_year_closures c
     set result_counts=coalesce(c.result_counts,'{}'::jsonb)||jsonb_build_object(
       'administrative_review',(select count(*) from public.academic_year_transitions t where t.closure_id=v_transition.closure_id and t.review_status='pending'),
       'repeat_approved',(select count(*) from public.academic_year_transitions t where t.closure_id=v_transition.closure_id and t.transition_type='repeat' and t.review_status='approved'),
       'repeat_not_authorized',(select count(*) from public.academic_year_transitions t where t.closure_id=v_transition.closure_id and t.transition_type='no_continuation' and t.review_status='rejected')
     ),updated_by=auth.uid(),updated_at=now()
   where c.id=v_transition.closure_id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    v_transition.closure_id,'academic_year_transition',v_transition.id::text,
    'repeat_not_authorized',
    jsonb_build_object('transition_type',v_transition.transition_type,'review_status',v_transition.review_status),
    jsonb_build_object('transition_type','no_continuation','review_status','rejected','new_enrollment',false),
    trim(p_decision_reason),auth.uid()
  );

  return jsonb_build_object('transition_id',v_transition.id,'transition_type','no_continuation','review_status','rejected');
end;
$function$;

CREATE OR REPLACE FUNCTION public.reopen_academic_year_closure(p_closure_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_parent public.academic_year_closures%rowtype;
  v_school_year text;
  v_cfg_data jsonb;
  v_active_year text;
  v_version integer;
  v_new_id uuid;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode reabrir um encerramento anual.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'O motivo da reabertura é obrigatório e deve ter pelo menos 10 caracteres.';
  end if;

  select school_year into v_school_year from public.academic_year_closures where id=p_closure_id;
  if not found then raise exception 'Versão do encerramento não encontrada.'; end if;
  perform pg_advisory_xact_lock(hashtext('academic-year-closure:'||v_school_year));

  select * into v_parent
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then raise exception 'Versão do encerramento não encontrada.'; end if;
  if v_parent.status not in ('archived','transition_ready','opened') then
    raise exception 'Só é possível reabrir um encerramento arquivado ou já aberto.';
  end if;
  if v_parent.status in ('archived','opened') and not exists (
    select 1 from public.academic_year_archives a
    where a.closure_id=p_closure_id and a.archive_status='verified'
  ) then
    raise exception 'A versão anterior não possui arquivo integral verificado.';
  end if;

  select data into v_cfg_data
  from public.cfg
  where id='main'
  for update;
  if not found or jsonb_typeof(v_cfg_data->'v') is distinct from 'object' then
    raise exception 'A configuração central cfg/main não está disponível.';
  end if;
  v_active_year := v_cfg_data #>> '{v,ano}';

  if v_parent.status='opened' and v_active_year is distinct from v_parent.next_school_year then
    raise exception 'O Ano Lectivo activo foi alterado depois da abertura anterior. A reabertura exige reconciliação manual da configuração.';
  end if;
  if v_parent.status in ('archived','transition_ready') and v_active_year is distinct from v_parent.school_year then
    raise exception 'O Ano Lectivo activo não corresponde ao ano arquivado. Não será alterado automaticamente.';
  end if;

  if exists (
    select 1 from public.academic_year_closures
    where school_year=v_parent.school_year
      and id<>p_closure_id
      and status in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready','reopened')
  ) then
    raise exception 'Já existe outra versão activa deste Ano Lectivo.';
  end if;

  if v_parent.status='transition_ready' then
    update public.academic_year_closures set status='superseded',updated_by=auth.uid(),updated_at=now() where id=p_closure_id;
  end if;

  select coalesce(max(closure_version),0)+1 into v_version
  from public.academic_year_closures
  where school_year=v_parent.school_year;

  insert into public.academic_year_closures (
    school_year,next_school_year,closure_version,status,previous_version_id,
    source_counts,result_counts,validation_report,council_decisions_snapshot,
    reopened_at,reopen_reason,created_by,updated_by
  ) values (
    v_parent.school_year,v_parent.next_school_year,v_version,'reopened',v_parent.id,
    v_parent.source_counts,'{}'::jsonb,
    jsonb_build_object('reopened_from',v_parent.id,'previous_status',v_parent.status,'reason',trim(p_reason)),
    v_parent.council_decisions_snapshot,
    now(),trim(p_reason),auth.uid(),auth.uid()
  ) returning id into v_new_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_closure',p_closure_id::text,'closure_reopened_as_new_version',
    jsonb_build_object('status',v_parent.status,'closure_version',v_parent.closure_version),
    jsonb_build_object('new_closure_id',v_new_id,'new_closure_version',v_version,'status','reopened','parent_status_after',case when v_parent.status='transition_ready' then 'superseded' else v_parent.status end),
    trim(p_reason),auth.uid()
  );

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    v_new_id,'academic_year_closure',v_new_id::text,'closure_reopened',
    jsonb_build_object(
      'school_year',v_parent.school_year,'next_school_year',v_parent.next_school_year,
      'closure_version',v_version,'previous_version_id',v_parent.id,
      'previous_status',v_parent.status,'active_school_year',v_active_year
    ),
    trim(p_reason),auth.uid()
  );

  return jsonb_build_object(
    'closure_id',v_new_id,'previous_version_id',v_parent.id,
    'school_year',v_parent.school_year,'next_school_year',v_parent.next_school_year,
    'closure_version',v_version,'previous_status',v_parent.status,
    'active_school_year',v_active_year,'status','reopened'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.repair_academic_history_import_committed_grades(p_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.repair_academic_history_import_committed_grades(p_import_id,p_rows);
$function$;

CREATE OR REPLACE FUNCTION public.replace_academic_history_import_with_rows(p_metadata jsonb, p_rows jsonb)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.replace_academic_history_import_with_rows(p_metadata,p_rows);
$function$;

CREATE OR REPLACE FUNCTION public.resolve_academic_year_identity(p_review_id uuid, p_resolution_type text, p_academic_student_id uuid DEFAULT NULL::uuid, p_decision_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_review public.academic_year_identity_reviews%rowtype;
  v_result public.academic_year_results%rowtype;
  v_closure public.academic_year_closures%rowtype;
  v_student_id uuid;
  v_process text;
  v_process_norm text;
  v_name text;
  v_name_norm text;
  v_birth_date date;
  v_sex text;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode resolver identidades.';
  end if;
  if p_resolution_type is null or p_resolution_type not in ('link_existing','create_new') then
    raise exception 'Tipo de resolução inválido.';
  end if;
  if length(trim(coalesce(p_decision_note,''))) < 5 then
    raise exception 'Registe uma justificação com pelo menos 5 caracteres.';
  end if;

  select * into v_review
  from public.academic_year_identity_reviews
  where id = p_review_id
  for update;
  if not found or v_review.review_status <> 'pending' then
    raise exception 'A revisão não existe ou já foi resolvida.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = v_review.closure_id
  for update;
  if not found or v_closure.status not in ('reviewing','blocked','results_consolidated') then
    raise exception 'O encerramento não permite resolver identidades neste estado.';
  end if;
  perform set_config('app.academic_year_test_closure_id',v_closure.id::text,true);

  select * into v_result
  from public.academic_year_results
  where closure_id = v_review.closure_id
    and current_student_id = v_review.current_student_id
  for update;
  if not found then raise exception 'Resultado anual associado à revisão não encontrado.'; end if;

  if p_resolution_type = 'link_existing' then
    if p_academic_student_id is null or not exists (
      select 1 from public.academic_history_students s where s.id = p_academic_student_id
    ) then
      raise exception 'Seleccione uma identidade existente válida.';
    end if;
    v_student_id := p_academic_student_id;
  else
    v_process := nullif(v_result.process_number,'');
    v_process_norm := nullif(v_result.result_data->>'process_number_normalized','');
    v_name := nullif(trim(v_result.student_name),'');
    v_name_norm := nullif(v_result.result_data->>'full_name_normalized','');
    v_birth_date := nullif(v_result.result_data->>'birth_date','')::date;
    v_sex := nullif(v_result.result_data->>'sex','');

    if v_name is null or v_name_norm is null then
      raise exception 'Os dados do aluno não permitem criar uma identidade permanente.';
    end if;
    if v_process_norm is not null and exists (
      select 1 from public.academic_history_students s
      where s.process_number_normalized = v_process_norm
    ) then
      raise exception 'Já existe uma identidade histórica com este número de processo. Pesquise e associe a identidade existente.';
    end if;

    insert into public.academic_history_students (
      process_number, process_number_normalized, full_name, full_name_normalized,
      birth_date, sex, identity_data, created_by
    ) values (
      v_process, v_process_norm, v_name, v_name_norm,
      v_birth_date, v_sex,
      jsonb_build_object(
        'created_from','academic_year_closure',
        'closure_id',v_review.closure_id,
        'current_student_id',v_review.current_student_id,
        'school_year',v_closure.school_year
      ),
      auth.uid()
    ) returning id into v_student_id;
  end if;

  insert into public.academic_history_student_links (
    academic_student_id,current_student_id,current_school_year,linked_by,link_method
  ) values (
    v_student_id,v_review.current_student_id,v_closure.school_year,auth.uid(),'manual'
  )
  on conflict (current_student_id,current_school_year) do nothing;

  if exists (
    select 1 from public.academic_history_student_links l
    where l.current_student_id = v_review.current_student_id
      and l.current_school_year = v_closure.school_year
      and l.academic_student_id <> v_student_id
  ) then
    raise exception 'Este aluno operacional já está associado a outra identidade histórica neste Ano Lectivo.';
  end if;

  update public.academic_year_results
     set academic_student_id = v_student_id,
         identity_status = case when p_resolution_type = 'create_new' then 'created_new' else 'linked' end
   where id = v_result.id;

  update public.academic_year_identity_reviews
     set selected_academic_student_id = v_student_id,
         resolution_type = p_resolution_type,
         review_status = 'resolved',
         decision_note = trim(p_decision_note),
         decided_by = auth.uid(),
         decided_at = now(),
         updated_at = now()
   where id = v_review.id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    v_review.closure_id,'academic_year_identity',v_review.current_student_id,
    'identity_resolved',
    jsonb_build_object('identity_status',v_result.identity_status),
    jsonb_build_object('academic_student_id',v_student_id,'resolution_type',p_resolution_type),
    trim(p_decision_note),auth.uid()
  );

  return jsonb_build_object(
    'academic_student_id',v_student_id,
    'resolution_type',p_resolution_type,
    'review_status','resolved'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_academic_history_row(p_row_id uuid, p_action text, p_student_id uuid DEFAULT NULL::uuid, p_current_student jsonb DEFAULT NULL::jsonb, p_new_student jsonb DEFAULT NULL::jsonb, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.academic_history_import_rows%rowtype;
  v_import_id uuid;
  v_import_status text;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem rever correspondências.';
  end if;
  if p_action not in ('confirmed_existing','create_new','rejected','duplicate') then
    raise exception 'Decisão de revisão inválida.';
  end if;

  select import_id into v_import_id
  from public.academic_history_import_rows
  where id = p_row_id;
  if not found then raise exception 'Linha de importação não encontrada.'; end if;

  -- Mesma ordem de bloqueio do commit: primeiro importação, depois linha.
  select import_status into v_import_status
  from public.academic_history_imports
  where id = v_import_id
  for update;
  if not found or v_import_status <> 'review' then
    raise exception 'A importação já não está em revisão; a decisão não pode ser alterada.';
  end if;

  select * into v_row
  from public.academic_history_import_rows
  where id = p_row_id and import_id = v_import_id
  for update;
  if not found then raise exception 'Linha de importação não encontrada.'; end if;

  if p_action = 'confirmed_existing' and p_student_id is null and
     (p_current_student is null or coalesce(p_current_student->>'id','') = '') then
    raise exception 'Seleccione uma identidade histórica ou um aluno actual.';
  end if;
  if p_action = 'create_new' and coalesce(p_new_student->>'full_name',v_row.source_full_name,'') = '' then
    raise exception 'Nome obrigatório para criar uma identidade.';
  end if;

  update public.academic_history_import_rows
  set match_status = p_action,
      proposed_student_id = case when p_action = 'confirmed_existing' then p_student_id else null end,
      raw_student_data = raw_student_data || jsonb_build_object(
        'review', jsonb_build_object(
          'current_student', case when p_action = 'confirmed_existing' then p_current_student else null end,
          'new_student', case when p_action = 'create_new' then p_new_student else null end
        )
      ),
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_note = p_note
  where id = p_row_id;

  insert into public.academic_history_audit_log
    (entity_type, entity_id, action, after_data, reason, actor_id)
  values
    ('import_row', p_row_id::text, 'matched',
     jsonb_build_object('decision',p_action,'student_id',p_student_id),
     p_note, auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_academic_history_rows_bulk(p_import_id uuid, p_decisions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_decision jsonb;
  v_row_id uuid;
  v_action text;
  v_reviewed integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem rever correspondências.';
  end if;

  if coalesce(jsonb_typeof(p_decisions), '') <> 'array' then
    raise exception 'As decisões automáticas têm de ser enviadas como uma lista.';
  end if;

  if not exists (
    select 1
    from public.academic_history_imports i
    where i.id = p_import_id and i.import_status = 'review'
  ) then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;

  for v_decision in select value from jsonb_array_elements(p_decisions)
  loop
    v_row_id := nullif(v_decision->>'row_id', '')::uuid;
    v_action := v_decision->>'action';

    if v_row_id is null or v_action not in ('confirmed_existing', 'create_new', 'duplicate', 'rejected') then
      raise exception 'Decisão automática inválida.';
    end if;

    if not exists (
      select 1 from public.academic_history_import_rows r
      where r.id = v_row_id
        and r.import_id = p_import_id
        and r.match_status in ('candidate', 'pending')
    ) then
      raise exception 'Uma das linhas já não pertence à importação ou já foi revista.';
    end if;

    perform public.review_academic_history_row(
      v_row_id,
      v_action,
      nullif(v_decision->>'student_id', '')::uuid,
      v_decision->'current_student',
      v_decision->'new_student',
      nullif(v_decision->>'note', '')
    );

    v_reviewed := v_reviewed + 1;
  end loop;

  return jsonb_build_object('reviewed_rows', v_reviewed);
end;
$function$;

CREATE OR REPLACE FUNCTION public.rollback_academic_year_test(p_closure_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_snapshot public.academic_year_test_snapshots%rowtype;
  v_current jsonb;
  v_before jsonb;
  v_created_identity_ids uuid[];
  v_created_student_ids text[];
  v_before_student_ids text[];
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode reverter uma execução experimental.';
  end if;
  if length(trim(coalesce(p_reason,'')))<10 then
    raise exception 'A reversão exige uma justificação com pelo menos 10 caracteres.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then
    raise exception 'Processo anual não encontrado.';
  end if;
  if v_closure.status='rolled_back' then
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','rolled_back','idempotent',true
    );
  end if;
  if v_closure.status not in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened') then
    raise exception 'A reversão não é permitida neste estado do encerramento: %.',v_closure.status;
  end if;

  select * into v_snapshot
  from public.academic_year_test_snapshots
  where closure_id=p_closure_id
  for update;
  if not found or not v_snapshot.is_test or v_snapshot.snapshot_status<>'sealed' or v_snapshot.after_snapshot is null then
    raise exception 'Não existe uma fotografia experimental posterior íntegra. A reversão foi bloqueada.';
  end if;

  v_current := private.capture_academic_year_test_snapshot(p_closure_id);
  if v_current is distinct from v_snapshot.after_snapshot then
    update public.academic_year_test_snapshots
       set snapshot_status='blocked',
           blocked_reason='Foram detectadas alterações nos dados abrangidos depois da última fotografia do encerramento.',
           updated_at=now()
     where closure_id=p_closure_id;

    insert into public.academic_year_audit_log(
      closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values (
      p_closure_id,'academic_year_rollback',p_closure_id::text,'rollback_blocked',
      jsonb_build_object('snapshot_status',v_snapshot.snapshot_status),
      jsonb_build_object('snapshot_status','blocked'),
      'A reversão automática foi bloqueada porque os dados actuais já não coincidem com a fotografia final. '||trim(p_reason),
      auth.uid()
    );
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','blocked',
      'message','Existem alterações posteriores. Nenhum dado operacional foi restaurado ou eliminado.'
    );
  end if;

  v_before := v_snapshot.before_snapshot;
  perform set_config('app.academic_year_test_closure_id',p_closure_id::text,true);

  select coalesce(array_agg(t.new_student_id),array[]::text[])
    into v_created_student_ids
  from public.academic_year_transitions t
  where t.closure_id=p_closure_id
    and t.new_student_id is not null
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'alunos','[]'::jsonb)) b
      where b->>'id'=t.new_student_id
    );

  select coalesce(array_agg(s.id),array[]::uuid[])
    into v_created_identity_ids
  from public.academic_history_students s
  where s.identity_data->>'closure_id'=p_closure_id::text;

  -- Uma identidade criada durante o encerramento pode ter sido entretanto usada
  -- por uma importação histórica independente. Nesse caso não é seguro eliminá-la.
  if exists (
    select 1 from public.academic_history_import_rows ir
    where ir.proposed_student_id=any(v_created_identity_ids)
  ) then
    update public.academic_year_test_snapshots
       set snapshot_status='blocked',
           blocked_reason='Uma identidade criada pelo encerramento passou a ser referenciada por uma importação histórica.',
           updated_at=now()
     where closure_id=p_closure_id;
    insert into public.academic_year_audit_log(
      closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values (
      p_closure_id,'academic_year_rollback',p_closure_id::text,'rollback_blocked',
      jsonb_build_object('created_identity_ids',to_jsonb(v_created_identity_ids)),
      jsonb_build_object('status','blocked','dependency','academic_history_import_rows'),
      'A reversão foi bloqueada para preservar uma importação histórica que utiliza uma identidade criada nesta execução. '||trim(p_reason),
      auth.uid()
    );
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','blocked',
      'message','Uma identidade criada nesta execução já é utilizada por uma importação histórica. Nenhum dado operacional foi eliminado.'
    );
  end if;

  -- Desassocia referências operacionais às identidades que nasceram nesta execução.
  update public.academic_year_results
     set academic_student_id=null,identity_status='pending'
   where closure_id=p_closure_id
     and academic_student_id=any(v_created_identity_ids);

  update public.academic_year_identity_reviews
     set selected_academic_student_id=null,
         resolution_type=null,
         review_status='pending',
         decision_note=null,
         decided_by=null,
         decided_at=null,
         updated_at=now()
   where closure_id=p_closure_id
     and selected_academic_student_id=any(v_created_identity_ids);

  update public.academic_year_transitions
     set new_student_id=null,updated_at=now()
   where closure_id=p_closure_id
     and new_student_id=any(v_created_student_ids);

  -- Restaura ligações e remove apenas ligações dos dois anos que não existiam na fotografia inicial.
  delete from public.academic_history_student_links l
  where l.current_school_year in (v_closure.school_year,v_closure.next_school_year)
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'links','[]'::jsonb)) b
      where b->>'id'=l.id::text
    );

  insert into public.academic_history_student_links(
    id,academic_student_id,current_student_id,current_school_year,linked_at,linked_by,link_method
  )
  select r.id,r.academic_student_id,r.current_student_id,r.current_school_year,r.linked_at,r.linked_by,r.link_method
  from jsonb_populate_recordset(null::public.academic_history_student_links,v_before->'links') r
  on conflict (id) do update set
    academic_student_id=excluded.academic_student_id,
    current_student_id=excluded.current_student_id,
    current_school_year=excluded.current_school_year,
    linked_at=excluded.linked_at,
    linked_by=excluded.linked_by,
    link_method=excluded.link_method;

  -- Remove classificações novas e repõe os valores anteriores das matrículas abrangidas.
  delete from public.academic_history_grades g
  where exists (
    select 1 from public.academic_history_enrollments e
    where e.id=g.enrollment_id
      and e.school_year in (v_closure.school_year,v_closure.next_school_year)
  )
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'grades','[]'::jsonb)) b
      where b->>'id'=g.id::text
    );

  delete from public.academic_history_enrollments e
  where e.school_year in (v_closure.school_year,v_closure.next_school_year)
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'enrollments','[]'::jsonb)) b
      where b->>'id'=e.id::text
    );

  insert into public.academic_history_enrollments(
    id,academic_student_id,import_id,import_row_id,curriculum_id,school_year,class_code,
    group_name,order_number,order_number_source,shift,learning_path,foreign_language,
    attempt_number,final_status,final_observation,source_file_name,source_sheet,source_row,
    source_record_key,created_at,updated_at,created_by
  )
  select r.id,r.academic_student_id,r.import_id,r.import_row_id,r.curriculum_id,r.school_year,r.class_code,
    r.group_name,r.order_number,r.order_number_source,r.shift,r.learning_path,r.foreign_language,
    r.attempt_number,r.final_status,r.final_observation,r.source_file_name,r.source_sheet,r.source_row,
    r.source_record_key,r.created_at,r.updated_at,r.created_by
  from jsonb_populate_recordset(null::public.academic_history_enrollments,v_before->'enrollments') r
  on conflict (id) do update set
    academic_student_id=excluded.academic_student_id,
    import_id=excluded.import_id,
    import_row_id=excluded.import_row_id,
    curriculum_id=excluded.curriculum_id,
    school_year=excluded.school_year,
    class_code=excluded.class_code,
    group_name=excluded.group_name,
    order_number=excluded.order_number,
    order_number_source=excluded.order_number_source,
    shift=excluded.shift,
    learning_path=excluded.learning_path,
    foreign_language=excluded.foreign_language,
    attempt_number=excluded.attempt_number,
    final_status=excluded.final_status,
    final_observation=excluded.final_observation,
    source_file_name=excluded.source_file_name,
    source_sheet=excluded.source_sheet,
    source_row=excluded.source_row,
    source_record_key=excluded.source_record_key,
    created_at=excluded.created_at,
    updated_at=excluded.updated_at,
    created_by=excluded.created_by;

  insert into public.academic_history_grades(
    id,enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,
    discipline_variant,grade_value,raw_value,raw_formula,is_applicable,
    source_sheet,source_cell,source_row,created_at,created_by
  )
  select r.id,r.enrollment_id,r.discipline_code,r.discipline_name,r.grade_type,r.assessment_period,
    r.discipline_variant,r.grade_value,r.raw_value,r.raw_formula,r.is_applicable,
    r.source_sheet,r.source_cell,r.source_row,r.created_at,r.created_by
  from jsonb_populate_recordset(null::public.academic_history_grades,v_before->'grades') r
  on conflict (id) do update set
    enrollment_id=excluded.enrollment_id,
    discipline_code=excluded.discipline_code,
    discipline_name=excluded.discipline_name,
    grade_type=excluded.grade_type,
    assessment_period=excluded.assessment_period,
    discipline_variant=excluded.discipline_variant,
    grade_value=excluded.grade_value,
    raw_value=excluded.raw_value,
    raw_formula=excluded.raw_formula,
    is_applicable=excluded.is_applicable,
    source_sheet=excluded.source_sheet,
    source_cell=excluded.source_cell,
    source_row=excluded.source_row,
    created_at=excluded.created_at,
    created_by=excluded.created_by;

  -- As identidades criadas exclusivamente por esta versão deixam de integrar o Histórico Escolar.
  delete from public.academic_history_students s
  where s.id=any(v_created_identity_ids)
    and not exists (
      select 1 from public.academic_history_student_links l where l.academic_student_id=s.id
    )
    and not exists (
      select 1 from public.academic_history_enrollments e where e.academic_student_id=s.id
    );

  -- Apaga apenas os novos registos operacionais identificados pela transição e repõe os anteriores.
  delete from public.alunos a
  where a.id=any(v_created_student_ids);

  insert into public.alunos(id,data,created_at,updated_at)
  select r.id,r.data,r.created_at,r.updated_at
  from jsonb_populate_recordset(null::public.alunos,v_before->'alunos') r
  on conflict (id) do update set
    data=excluded.data,
    created_at=excluded.created_at,
    updated_at=excluded.updated_at;

  -- A configuração central só é reposta depois de a fotografia final ter sido validada.
  if v_before->'cfg' is not null then
    update public.cfg
       set data=v_before->'cfg'->'data',
           created_at=(v_before->'cfg'->>'created_at')::timestamptz,
           updated_at=(v_before->'cfg'->>'updated_at')::timestamptz
     where id='main';
  end if;

  update public.academic_year_closures
     set status='rolled_back',updated_by=auth.uid(),updated_at=now()
   where id=p_closure_id;

  update public.academic_year_test_snapshots
     set snapshot_status='rolled_back',rolled_back_at=now(),updated_at=now(),
         blocked_reason=null
   where closure_id=p_closure_id;

  update public.academic_year_archives
     set is_test_archive=true
   where closure_id=p_closure_id;

  insert into public.academic_year_audit_log(
    closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_rollback',p_closure_id::text,'academic_year_test_rolled_back',
    jsonb_build_object(
      'school_year',v_closure.school_year,
      'next_school_year',v_closure.next_school_year,
      'status',v_closure.status
    ),
    jsonb_build_object(
      'status','rolled_back',
      'restored_tables',jsonb_build_array(
        'alunos','cfg','academic_history_student_links',
        'academic_history_enrollments','academic_history_grades','academic_history_students'
      ),
      'archive_retained',true,
      'audit_retained',true
    ),
    trim(p_reason),auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,'status','rolled_back','idempotent',false,
    'archive_retained',true,'audit_retained',true,
    'removed_test_students',coalesce(cardinality(v_created_student_ids),0),
    'removed_test_identities',coalesce(cardinality(v_created_identity_ids),0)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_manual_academic_history_term(p_current_student_id text, p_enrollment jsonb, p_grades jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.save_manual_academic_history_term_internal(
    p_current_student_id,p_enrollment,p_grades,p_reason
  );
$function$;

CREATE OR REPLACE FUNCTION public.search_academic_history_candidates(p_process_normalized text DEFAULT NULL::text, p_name_normalized text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, process_number text, full_name text, process_number_normalized text, full_name_normalized text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar candidatos.';
  end if;
  return query
  select s.id, s.process_number, s.full_name,
         s.process_number_normalized, s.full_name_normalized
  from public.academic_history_students s
  where (
    (nullif(p_process_normalized,'') is not null and s.process_number_normalized = p_process_normalized)
    or
    (nullif(p_name_normalized,'') is not null and (
      s.full_name_normalized = p_name_normalized
      or position(p_name_normalized in s.full_name_normalized) > 0
      or position(s.full_name_normalized in p_name_normalized) > 0
    ))
  )
  order by
    case when s.process_number_normalized = p_process_normalized
           and s.full_name_normalized = p_name_normalized then 0
         when s.process_number_normalized = p_process_normalized then 1
         when s.full_name_normalized = p_name_normalized then 2
         else 3 end,
    s.full_name
  limit 30;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin new.updated_at = now(); return new; end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_clear_school_statistics_on_reset()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_deleted bigint := 0;
BEGIN
  IF NEW.generation > OLD.generation THEN
    DELETE FROM public.estatisticas_escolares WHERE true;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    NEW.report := coalesce(NEW.report, '{}'::jsonb)
      || jsonb_build_object('estatisticas_escolares', v_deleted);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sge_conselho_concluir(p_ano text, p_classe text, p_turma text, p_texto text, p_votos_esperados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_draft_id text;
  v_acta_id text;
  v_acta_cfg_id text;
  v_draft jsonb;
  v_acta jsonb;
  v_votos jsonb;
  v_voto jsonb;
  v_aluno_id text;
  v_aluno jsonb;
  v_disc text;
  v_nota jsonb;
  v_mt1 numeric;
  v_mt2 numeric;
  v_mt3 numeric;
  v_ne numeric;
  v_rec numeric;
  v_mfd numeric;
  v_original numeric;
  v_decisoes jsonb := '[]'::jsonb;
  v_decisao_id text;
  v_qtd integer := 0;
  v_now timestamptz := clock_timestamp();
begin
  if not private.is_admin() then
    raise exception 'Apenas o administrador pode concluir o Conselho.' using errcode = '42501';
  end if;
  if coalesce(trim(p_ano), '') = '' or coalesce(trim(p_classe), '') = ''
     or coalesce(trim(p_turma), '') = '' then
    raise exception 'Ano, classe e turma são obrigatórios.' using errcode = '22023';
  end if;

  v_acta_id := 'acta_' || p_ano || '_' || p_classe || '_' || p_turma;
  v_acta_cfg_id := '__acta_' || v_acta_id;
  v_draft_id := '__cn_votos_' || p_ano || '_' || p_classe || '_' || p_turma;

  select data into v_acta from public.cfg where id = v_acta_cfg_id for update;
  if found and (v_acta ? 'concluidoEm' or v_acta->>'estado' = 'concluido' or v_acta->>'status' = 'concluido') then
    return v_acta;
  end if;

  select data into v_draft from public.cfg where id = v_draft_id for update;
  if not found then
    raise exception 'Não existe um rascunho persistido para esta turma. Registe os votos antes de concluir.' using errcode = 'P0002';
  end if;
  if v_draft->>'estado' = 'concluido' then
    raise exception 'O rascunho já foi concluído.' using errcode = '55000';
  end if;

  v_votos := coalesce(v_draft->'votos', '{}'::jsonb);

  if p_votos_esperados is null or v_votos is distinct from p_votos_esperados then
    raise exception 'Os votos foram alterados depois da última leitura. Actualize o Conselho e tente novamente.'
      using errcode = '40001';
  end if;

  for v_aluno_id, v_voto in
    select key, value from jsonb_each(v_votos)
  loop
    if jsonb_typeof(v_voto->'discsVotadas') <> 'array' then
      raise exception 'Voto inválido para o aluno %: disciplinas votadas ausentes.', v_aluno_id using errcode = '22023';
    end if;

    select a.data into v_aluno
      from public.alunos a
     where a.id = v_aluno_id
       and a.data->>'anoLectivo' = p_ano
       and a.data->>'classe' = p_classe
       and a.data->>'turma' = p_turma;
    if not found then
      raise exception 'O aluno % já não pertence a esta turma/ano lectivo.', v_aluno_id using errcode = '23503';
    end if;

    for v_disc in select jsonb_array_elements_text(v_voto->'discsVotadas')
    loop
      select n.data into v_nota
        from public.notas n
       where n.id = v_aluno_id || '__' || v_disc || '__' || replace(p_ano, '/', '_')
         and n.data->>'alunoId' = v_aluno_id
         and n.data->>'anoLectivo' = p_ano
         and n.data->>'disciplina' = v_disc
       for update;
      if not found then
        raise exception 'Não foi encontrada a nota original de % na disciplina %.', v_aluno_id, v_disc using errcode = 'P0002';
      end if;

      v_mt1 := nullif(v_nota->>'mt1', '')::numeric;
      v_mt2 := nullif(v_nota->>'mt2', '')::numeric;
      v_mt3 := nullif(v_nota->>'mt3', '')::numeric;
      v_ne := nullif(v_nota->>'ne', '')::numeric;
      v_rec := nullif(v_nota->>'rec', '')::numeric;

      if v_mt1 is null and v_mt2 is null and v_mt3 is null then
        v_mfd := null;
      else
        v_mfd := round((coalesce(v_mt1, 0) + coalesce(v_mt2, 0) + coalesce(v_mt3, 0)) / 3.0);
      end if;

      if p_classe in ('9', 'EJA2') then
        if v_rec is not null then
          v_original := round(v_rec);
        elsif v_mfd is null and v_ne is null then
          v_original := null;
        else
          v_original := round(round(coalesce(v_mfd, 0)) * 0.6 + coalesce(v_ne, 0) * 0.4);
        end if;
      else
        v_original := v_mfd;
      end if;

      if v_original is null or v_original >= 10 then
        raise exception 'A nota de % em % já não é negativa (nota actual: %). Actualize a votação antes de concluir.',
          v_aluno_id, v_disc, coalesce(v_original::text, 'sem nota') using errcode = '23514';
      end if;

      v_decisao_id := md5(p_ano || '|' || v_aluno_id || '|' || v_disc);
      insert into private.conselho_decisoes(
        id, ano, classe, turma, aluno_id, disciplina,
        nota_original, nota_oficial, dados_nota_original, voto,
        acta_id, aprovado_por, aprovado_em
      ) values (
        v_decisao_id, p_ano, p_classe, p_turma, v_aluno_id, v_disc,
        v_original, 10, v_nota, v_voto, v_acta_id, (select auth.uid()), v_now
      );

      v_decisoes := v_decisoes || jsonb_build_array(jsonb_build_object(
        'alunoId', v_aluno_id,
        'disciplina', v_disc,
        'notaOriginal', v_original,
        'notaOficial', 10,
        'actaId', v_acta_id
      ));
      v_qtd := v_qtd + 1;
    end loop;
  end loop;

  v_acta := jsonb_build_object(
    'id', v_acta_id,
    'ano', p_ano,
    'classe', p_classe,
    'turma', p_turma,
    'votos', v_votos,
    'texto', coalesce(p_texto, ''),
    'estado', 'concluido',
    'status', 'concluido',
    'decisoes', v_decisoes,
    'totalDisciplinasAprovadas', v_qtd,
    'concluidoEm', floor(extract(epoch from v_now) * 1000)::bigint,
    'concluidoPor', (select auth.uid())::text
  );

  insert into public.cfg(id, data)
  values (v_acta_cfg_id, v_acta)
  on conflict (id) do update set data = excluded.data;

  update public.cfg
     set data = data || jsonb_build_object(
       'estado', 'concluido',
       'concluidoEm', floor(extract(epoch from v_now) * 1000)::bigint,
       'actaId', v_acta_id
     )
   where id = v_draft_id;

  return v_acta;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_conselho_decisoes_ano(p_ano text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'ano', d.ano,
        'classe', d.classe,
        'turma', d.turma,
        'alunoId', d.aluno_id,
        'disciplina', d.disciplina,
        'notaOriginal', d.nota_original,
        'notaOficial', d.nota_oficial,
        'actaId', d.acta_id,
        'aprovadoEm', d.aprovado_em
      )
      order by d.classe, d.turma, d.aluno_id, d.disciplina
    ),
    '[]'::jsonb
  )
  from private.conselho_decisoes d
  where d.ano = p_ano;
$function$;

CREATE OR REPLACE FUNCTION public.sge_conselho_guardar_voto(p_ano text, p_classe text, p_turma text, p_aluno_id text, p_voto jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id text;
  v_acta_id text;
  v_data jsonb;
  v_votos jsonb;
  v_user public.users%rowtype;
begin
  if not private.is_active_staff() then
    raise exception 'Sem sessão activa ou sem permissões para o Conselho.' using errcode = '42501';
  end if;

  if coalesce(trim(p_ano), '') = '' or coalesce(trim(p_classe), '') = ''
     or coalesce(trim(p_turma), '') = '' or coalesce(trim(p_aluno_id), '') = '' then
    raise exception 'Parâmetros obrigatórios do voto em falta.' using errcode = '22023';
  end if;

  if p_voto is not null and jsonb_typeof(p_voto) <> 'object' then
    raise exception 'O voto tem de ser um objecto JSON.' using errcode = '22023';
  end if;

  if p_voto is not null then
    if jsonb_typeof(p_voto->'discsVotadas') is distinct from 'array' then
      raise exception 'O voto tem de conter uma lista de disciplinas votadas.' using errcode = '22023';
    end if;
    if jsonb_array_length(p_voto->'discsVotadas') = 0 then
      raise exception 'O voto tem de conter pelo menos uma disciplina votada.' using errcode = '22023';
    end if;

    perform 1
      from public.alunos a
     where a.id = p_aluno_id
       and a.data->>'anoLectivo' = p_ano
       and a.data->>'classe' = p_classe
       and a.data->>'turma' = p_turma;
    if not found then
      raise exception 'O aluno não pertence à classe, turma e ano lectivo indicados.' using errcode = '23503';
    end if;
  end if;

  if not private.is_admin() then
    select * into v_user
      from public.users u
     where u.id = (select auth.uid())::text
       and u.data->>'role' = 'teacher';
    if not found
       or v_user.data->>'conselhoClasse' is distinct from p_classe
       or not coalesce(v_user.data->'conselhoTurmas', '[]'::jsonb) @> jsonb_build_array(p_turma) then
      raise exception 'O professor não tem autorização de júri para esta classe e turma.' using errcode = '42501';
    end if;
  end if;

  v_id := '__cn_votos_' || p_ano || '_' || p_classe || '_' || p_turma;
  v_acta_id := '__acta_acta_' || p_ano || '_' || p_classe || '_' || p_turma;

  perform 1 from public.cfg where id = v_acta_id for update;
  if found then
    select data into v_data from public.cfg where id = v_acta_id;
    if v_data ? 'concluidoEm' or v_data->>'estado' = 'concluido' or v_data->>'status' = 'concluido' then
      raise exception 'Este Conselho já foi concluído. Reabra a acta através do procedimento administrativo.' using errcode = '55000';
    end if;
  end if;

  insert into public.cfg(id, data)
  values (
    v_id,
    jsonb_build_object(
      'id', v_id, 'ano', p_ano, 'classe', p_classe, 'turma', p_turma,
      'estado', 'rascunho', 'votos', '{}'::jsonb
    )
  )
  on conflict (id) do nothing;

  select data into v_data from public.cfg where id = v_id for update;
  if not found then
    raise exception 'Não foi possível carregar o rascunho do Conselho.' using errcode = 'P0002';
  end if;
  if v_data->>'estado' = 'concluido' then
    raise exception 'Este rascunho já está concluído.' using errcode = '55000';
  end if;

  v_votos := coalesce(v_data->'votos', '{}'::jsonb);
  if p_voto is null then
    v_votos := v_votos - p_aluno_id;
  else
    v_votos := v_votos || jsonb_build_object(p_aluno_id, p_voto);
  end if;

  v_data := v_data || jsonb_build_object(
    'id', v_id,
    'ano', p_ano,
    'classe', p_classe,
    'turma', p_turma,
    'estado', 'rascunho',
    'votos', v_votos,
    'actualizadoEm', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'actualizadoPor', (select auth.uid())::text
  );

  update public.cfg set data = v_data where id = v_id;
  return v_data;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_enforce_reset_generation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_generation bigint;
  v_header text;
  v_client_info text;
  v_client_generation bigint;
begin
  if current_setting('sge.allow_reset', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select generation into v_generation
    from public.sge_system_reset_state
   where id = true;

  v_client_info := coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-client-info';
  v_header := coalesce(
    coalesce(current_setting('request.headers', true), '{}')::jsonb ->> 'x-sge-generation',
    substring(coalesce(v_client_info, '') from 'sge-generation=([0-9]+)')
  );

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
$function$;

CREATE OR REPLACE FUNCTION public.sge_execute_system_reset(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_generation bigint;
  v_counts jsonb := '{}'::jsonb;
  v_n bigint;
  v_total bigint;
BEGIN
  IF p_admin_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_admin_id AND role = 'admin' AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Administrador activo não validado.';
  END IF;

  PERFORM set_config('sge.allow_reset', 'on', true);

  DELETE FROM public.academic_year_results WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_results', v_n);

  DELETE FROM public.academic_year_identity_reviews WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_identity_reviews', v_n);

  DELETE FROM public.academic_year_transitions WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_transitions', v_n);

  DELETE FROM public.academic_year_archives WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_archives', v_n);

  DELETE FROM public.academic_year_audit_log WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_audit_log', v_n);

  DELETE FROM public.academic_year_test_snapshots WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_test_snapshots', v_n);

  DELETE FROM public.academic_year_closures WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_closures', v_n);

  DELETE FROM public.academic_history_grades WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_grades', v_n);

  -- Apagar matrículas históricas em lotes para evitar statement_timeout
  -- durante as verificações da FK academic_history_grades_enrollment_id_fkey.
  v_total := 0;
  LOOP
    WITH batch AS (
      SELECT id
      FROM public.academic_history_enrollments
      ORDER BY id
      LIMIT 100
    )
    DELETE FROM public.academic_history_enrollments e
    USING batch
    WHERE e.id = batch.id;

    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
    EXIT WHEN v_n = 0;
  END LOOP;
  v_counts := v_counts || jsonb_build_object('academic_history_enrollments', v_total);

  DELETE FROM public.academic_history_student_links WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_student_links', v_n);

  DELETE FROM public.academic_history_import_rows WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_import_rows', v_n);

  DELETE FROM public.academic_history_import_row_archive WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_import_row_archive', v_n);

  DELETE FROM public.academic_history_imports WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_imports', v_n);

  DELETE FROM public.academic_history_audit_log WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_audit_log', v_n);

  DELETE FROM public.academic_history_students WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_students', v_n);

  DELETE FROM public.estatisticas_escolares WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('estatisticas_escolares', v_n);

  DELETE FROM public.certificado_medias_ciclo WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('certificado_medias_ciclo', v_n);

  DELETE FROM public.notas WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('notas', v_n);

  DELETE FROM public.alunos WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('alunos', v_n);

  DELETE FROM public.historico WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('historico', v_n);

  DELETE FROM public.comunicados_store WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('comunicados_store', v_n);

  DELETE FROM public.chat_comunicados WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('chat_comunicados', v_n);

  DELETE FROM public.msgs_conversas WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('msgs_conversas', v_n);

  DELETE FROM public.conversas_privadas WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('conversas_privadas', v_n);

  DELETE FROM public.typing_indicators WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('typing_indicators', v_n);

  DELETE FROM public.teachers WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('teachers', v_n);

  DELETE FROM public.teacher_permissions WHERE user_id <> p_admin_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('teacher_permissions', v_n);

  DELETE FROM public.users WHERE id <> p_admin_id::text;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('users', v_n);

  DELETE FROM public.profiles WHERE id <> p_admin_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('profiles', v_n);

  UPDATE public.sge_system_reset_state
  SET generation = generation + 1,
      reset_at = now(),
      reset_by = p_admin_id,
      report = v_counts
  WHERE id = true
  RETURNING generation INTO v_generation;

  RETURN jsonb_build_object(
    'generation', v_generation,
    'counts', v_counts,
    'preserved', jsonb_build_array(
      'conta do administrador',
      'public.cfg',
      'public.config',
      'public.school_settings',
      'insígnia e recursos em school-assets',
      'currículos e disciplinas-base'
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.sge_get_reset_generation()
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select generation
  from public.sge_system_reset_state
  where id = true;
$function$;

CREATE OR REPLACE FUNCTION public.stage_academic_history_rows(p_import_id uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_row jsonb;
  v_count integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem preparar importações.';
  end if;
  select * into v_import
  from public.academic_history_imports
  where id = p_import_id
  for update;

  if not found or v_import.import_status <> 'parsing' then
    raise exception 'Importação inexistente ou num estado que não permite preparação.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas da importação devem ser enviadas como uma lista.';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    insert into public.academic_history_import_rows (
      import_id, source_sheet, source_row,
      source_process_number, source_process_normalized,
      source_full_name, source_name_normalized,
      source_birth_date, source_sex, raw_student_data,
      match_status, match_method
    ) values (
      p_import_id,
      coalesce(v_row->>'source_sheet',''),
      (v_row->>'source_row')::integer,
      null,
       null,
      nullif(v_row->>'source_full_name',''),
      nullif(v_row->>'source_name_normalized',''),
      nullif(v_row->>'source_birth_date','')::date,
      nullif(v_row->>'source_sex',''),
      coalesce(v_row->'raw_student_data','{}'::jsonb),
      'candidate',
      'human_review_required'
    )
    on conflict (import_id, source_sheet, source_row) do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;

  update public.academic_history_imports
  set import_status = 'review',
      total_rows = (select count(*) from public.academic_history_import_rows where import_id = p_import_id),
      updated_at = now()
  where id = p_import_id;

  return v_count;
end;
$function$;
