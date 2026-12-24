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
