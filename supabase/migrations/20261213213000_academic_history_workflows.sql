-- Fluxo transaccional de importação e consulta do Histórico Escolar.
-- Executado apenas por utilizadores autenticados com private.can_manage_academic_history().
-- As funções são SECURITY INVOKER: RLS continua a aplicar-se ao utilizador.

create or replace function public.create_academic_history_import(p_metadata jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

create or replace function public.stage_academic_history_rows(p_import_id uuid, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
      nullif(v_row->>'source_process_number',''),
      nullif(v_row->>'source_process_normalized',''),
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
$$;

create or replace function public.search_academic_history_candidates(
  p_process_normalized text default null,
  p_name_normalized text default null
)
returns table (
  id uuid,
  process_number text,
  full_name text,
  process_number_normalized text,
  full_name_normalized text
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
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
$$;

create or replace function public.review_academic_history_row(
  p_row_id uuid,
  p_action text,
  p_student_id uuid default null,
  p_current_student jsonb default null,
  p_new_student jsonb default null,
  p_note text default null
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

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

    if exists (
      select 1 from public.academic_history_enrollments e
      where e.academic_student_id = v_student_id
        and e.school_year = v_import.source_school_year
        and e.class_code = v_import.source_class_code
    ) then
      raise exception 'Duplicado: já existe uma matrícula histórica desta identidade para a classe % no ano lectivo %. Marque a linha repetida como duplicada e volte a confirmar.',
        v_import.source_class_code, v_import.source_school_year;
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
    ) returning id into v_enrollment_id;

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
$$;

create or replace function public.fail_academic_history_import(
  p_import_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.fail_academic_history_import(uuid,text) from public, anon;
grant execute on function public.fail_academic_history_import(uuid,text) to authenticated;

create or replace function public.get_academic_history_import(p_import_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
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
$$;

create or replace function public.get_student_academic_history(p_current_student_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.create_academic_history_import(jsonb) from public, anon;
revoke all on function public.stage_academic_history_rows(uuid,jsonb) from public, anon;
revoke all on function public.search_academic_history_candidates(text,text) from public, anon;
revoke all on function public.review_academic_history_row(uuid,text,uuid,jsonb,jsonb,text) from public, anon;
revoke all on function public.commit_academic_history_import(uuid) from public, anon;
revoke all on function public.get_academic_history_import(uuid) from public, anon;
revoke all on function public.get_student_academic_history(text) from public, anon;

grant execute on function public.create_academic_history_import(jsonb) to authenticated;
grant execute on function public.stage_academic_history_rows(uuid,jsonb) to authenticated;
grant execute on function public.search_academic_history_candidates(text,text) to authenticated;
grant execute on function public.review_academic_history_row(uuid,text,uuid,jsonb,jsonb,text) to authenticated;
grant execute on function public.commit_academic_history_import(uuid) to authenticated;
grant execute on function public.get_academic_history_import(uuid) to authenticated;
grant execute on function public.get_student_academic_history(text) to authenticated;


create or replace function public.list_academic_history_imports()
returns table (
  id uuid,
  file_name text,
  source_school_year text,
  source_class_code text,
  import_status text,
  total_rows integer,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.list_academic_history_imports() from public, anon;
grant execute on function public.list_academic_history_imports() to authenticated;


create or replace function public.check_academic_history_duplicate(
  p_process_normalized text,
  p_name_normalized text,
  p_class_code text,
  p_school_year text
)
returns table (
  student_id uuid,
  full_name text,
  enrollment_id uuid,
  source_file_name text,
  source_sheet text,
  source_row integer
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.check_academic_history_duplicate(text,text,text,text) from public, anon;
grant execute on function public.check_academic_history_duplicate(text,text,text,text) to authenticated;
