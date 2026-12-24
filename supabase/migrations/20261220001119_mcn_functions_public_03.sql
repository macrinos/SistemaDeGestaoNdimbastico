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
