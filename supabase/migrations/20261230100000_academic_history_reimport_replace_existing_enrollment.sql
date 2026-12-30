-- Permite actualizar apenas o turno de uma matrícula existente quando a
-- identidade operacional foi confirmada, a turma coincide e o turno mudou.
-- A matrícula mantém o mesmo ID e as classificações existentes são preservadas.
create or replace function public.commit_academic_history_import(p_import_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_import public.academic_history_imports%rowtype;
  v_row public.academic_history_import_rows%rowtype;
  v_review jsonb;
  v_current jsonb;
  v_new jsonb;
  v_student_id uuid;
  v_current_id text;
  v_current_data jsonb;
  v_current_name text;
  v_current_process text;
  v_current_birth_date text;
  v_current_sex text;
  v_name_matches integer := 0;
  v_curriculum_id uuid;
  v_learning_path text;
  v_attempt integer;
  v_enrollment_id uuid;
  v_existing_enrollment public.academic_history_enrollments%rowtype;
  v_existing_enrollment_count integer := 0;
  v_shift_update boolean := false;
  v_grade jsonb;
  v_created integer := 0;
  v_updated integer := 0;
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
    elsif v_row.match_status = 'confirmed_existing'
          and v_current is not null and v_current <> 'null'::jsonb then
      v_current_id := nullif(btrim(v_current->>'id'), '');
      if v_current_id is null then
        raise exception 'A identidade actual seleccionada não contém um identificador válido. A operação foi cancelada.';
      end if;

      -- O ID é a única informação operacional aceite do navegador. Os restantes
      -- campos são relidos e bloqueados no servidor para impedir falsificação.
      select a.data into v_current_data
      from public.alunos a
      where a.id = v_current_id
      for share;

      if not found then
        raise exception 'O aluno actual com o identificador % não existe ou não está acessível. A operação foi cancelada.', v_current_id;
      end if;
      if jsonb_typeof(v_current_data) <> 'object' then
        raise exception 'Os dados do aluno actual % não têm um formato válido. A operação foi cancelada.', v_current_id;
      end if;

      v_current_name := coalesce(
        nullif(v_current_data->>'nome',''),
        nullif(v_current_data->>'full_name',''),
        ''
      );
      if btrim(v_current_name) = '' then
        raise exception 'O aluno actual % não tem nome válido no registo operacional. A operação foi cancelada.', v_current_id;
      end if;
      v_current_name := regexp_replace(
        btrim(regexp_replace(
          upper(regexp_replace(normalize(v_current_name, NFD), U&'[\0300-\036F]', '', 'g')),
          '[^A-Z0-9]+', ' ', 'g'
        )),
        '\s+', ' ', 'g'
      );

      v_current_process := coalesce(
        nullif(v_current_data->>'processo',''),
        nullif(v_current_data->>'process_number',''),
        ''
      );
      v_current_process := regexp_replace(
        upper(normalize(v_current_process, NFKC)),
        U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028-\2029\202F\205F\3000\FEFF]+',
        '', 'g'
      );
      v_current_birth_date := coalesce(
        nullif(v_current_data->>'dnasc',''),
        nullif(v_current_data->>'birth_date','')
      );
      v_current_sex := coalesce(
        nullif(v_current_data->>'sexo',''),
        nullif(v_current_data->>'sex','')
      );

      -- Substituir integralmente os dados do navegador pelos dados operacionais.
      v_current := jsonb_build_object(
        'id', v_current_id,
        'process_number', coalesce(nullif(v_current_data->>'processo',''), nullif(v_current_data->>'process_number',''), ''),
        'process_number_normalized', v_current_process,
        'full_name', coalesce(nullif(v_current_data->>'nome',''), nullif(v_current_data->>'full_name',''), ''),
        'full_name_normalized', v_current_name,
        'birth_date', v_current_birth_date,
        'sex', v_current_sex
      );

      -- Uma identidade histórica enviada pelo cliente só é aceite se corresponder
      -- ao nome e, quando disponível, ao número de processo do registo operacional.
      if v_student_id is not null and not exists (
        select 1 from public.academic_history_students s
        where s.id = v_student_id
          and s.full_name_normalized = v_current_name
          and (
            nullif(v_current_process,'') is null
            or s.process_number_normalized = v_current_process
          )
      ) then
        raise exception 'A identidade histórica seleccionada não corresponde ao nome e ao número de processo do aluno actual. A operação foi cancelada.';
      end if;

      -- Reutilizar identidade histórica apenas com nome e processo actuais coincidentes.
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

    -- Nunca escolher arbitrariamente uma matrícula quando existem várias
    -- para a mesma identidade/classe/ano. O bloqueio do aluno acima serializa
    -- esta contagem face a outros commits do mesmo aluno.
    select count(*) into v_existing_enrollment_count
    from public.academic_history_enrollments e
    where e.academic_student_id = v_student_id
      and e.school_year = v_import.source_school_year
      and e.class_code = v_import.source_class_code;

    if v_existing_enrollment_count > 1 then
      raise exception 'Existem várias matrículas históricas para esta identidade, classe e ano lectivo; a mudança de turno exige revisão manual.';
    elsif v_existing_enrollment_count = 1 then
      select * into v_existing_enrollment
      from public.academic_history_enrollments e
      where e.academic_student_id = v_student_id
        and e.school_year = v_import.source_school_year
        and e.class_code = v_import.source_class_code
      for update;
      v_shift_update := found;
    else
      v_shift_update := false;
    end if;
    if v_shift_update then
      -- Reutilizar a matrícula encontrada para a mesma identidade/classe/ano.
      v_enrollment_id := v_existing_enrollment.id;
    else
      select coalesce(max(e.attempt_number),0) + 1 into v_attempt
      from public.academic_history_enrollments e
      where e.academic_student_id = v_student_id
        and e.class_code = v_import.source_class_code;
    end if;

    if v_shift_update then
      -- Substituir os dados da matrícula existente, sem criar outro registo.
      update public.academic_history_enrollments
      set import_id = p_import_id,
          import_row_id = v_row.id,
          curriculum_id = v_curriculum_id,
          group_name = v_import.source_group,
          order_number = nullif(v_row.raw_student_data->>'order_number',''),
          order_number_source = nullif(v_row.raw_student_data->>'order_number_source',''),
          shift = v_import.source_shift,
          learning_path = v_learning_path,
          foreign_language = case lower(coalesce(v_row.raw_student_data->>'foreign_language',''))
            when 'francês' then 'frances' when 'frances' then 'frances'
            when 'inglês' then 'ingles' when 'ingles' then 'ingles' else null end,
          final_status = nullif(v_row.raw_student_data->>'final_status',''),
          final_observation = nullif(v_row.raw_student_data->>'final_observation',''),
          source_file_name = v_import.file_name,
          source_sheet = v_row.source_sheet,
          source_row = v_row.source_row,
          source_record_key = p_import_id::text || ':' || v_row.source_sheet || ':' || v_row.source_row,
          updated_at = now()
      where id = v_enrollment_id;
      -- Remover as classificações antigas desta matrícula antes de inserir as novas.
      delete from public.academic_history_grades where enrollment_id = v_enrollment_id;
    else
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
      ) returning id into v_enrollment_id;
    end if;

    -- A matrícula nova ou reutilizada recebe somente as classificações da importação actual.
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
      'enrollment', v_enrollment_id::text, case when v_shift_update then 'updated' else 'committed' end,
      jsonb_build_object('student_id',v_student_id,'class_code',v_import.source_class_code,
                         'school_year',v_import.source_school_year,'grade_count',
                         jsonb_array_length(coalesce(v_row.raw_student_data->'grades','[]'::jsonb))),
      case when v_shift_update then 'Matrícula e classificações substituídas por reimportação: ' else 'Importação ' end || v_import.file_name, auth.uid()
    );

    if v_shift_update then
      v_updated := v_updated + 1;
    else
      v_created := v_created + 1;
    end if;
  end loop;

  update public.academic_history_imports
  set import_status = 'committed',
      accepted_rows = v_created + v_updated,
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
    jsonb_build_object('enrollments_created',v_created,'enrollments_updated',v_updated,
                       'rows_skipped',v_skipped,'grades_replaced_or_created',v_grade_count),
    auth.uid()
  );

  return jsonb_build_object(
    'import_id',p_import_id,
    'enrollments_created',v_created,
    'enrollments_updated',v_updated,
    'rows_skipped',v_skipped,
    'grades_replaced_or_created',v_grade_count,
    'status','committed'
  );
end;
$$;

revoke all on function public.commit_academic_history_import(uuid) from public, anon;
grant execute on function public.commit_academic_history_import(uuid) to authenticated, service_role;
