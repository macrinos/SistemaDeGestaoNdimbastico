-- Edição manual e auditada dos Termos de Frequência no Histórico Escolar Central.
-- Não altera o registo importado original nem permite escrita directa nas tabelas.
alter table public.academic_history_enrollments
  add column if not exists record_source text not null default 'import'
  check (record_source in ('import','manual'));

alter table public.academic_history_grades
  add column if not exists grade_source text not null default 'import'
  check (grade_source in ('import','manual'));

create or replace function public.save_manual_academic_history_term(
  p_current_student_id text,
  p_enrollment jsonb,
  p_grades jsonb,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_current_data jsonb;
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
  v_grade_count integer := 0;
  v_reason text;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem editar Termos de Frequência.';
  end if;
  if nullif(trim(p_current_student_id),'') is null
     or jsonb_typeof(p_enrollment) is distinct from 'object'
     or jsonb_typeof(p_grades) is distinct from 'array' then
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

  v_class_code := nullif(trim(p_enrollment->>'class_code'),'');
  v_school_year := nullif(trim(p_enrollment->>'school_year'),'');
  if v_class_code not in ('7','8','EJA1') then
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
      nullif(v_current_data->>'processo',''),
      nullif(v_current_data->>'processo',''),
      coalesce(nullif(trim(v_current_data->>'nome'),''),'Aluno sem nome'),
      lower(trim(coalesce(nullif(v_current_data->>'nome'),''),'Aluno sem nome')),
      case when coalesce(v_current_data->>'dnasc','') ~ '^\\d{4}-\\d{2}-\\d{2}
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

  select c.id into v_curriculum_id
  from public.academic_history_curricula c
  where c.learning_path=v_learning_path
    and c.class_code=v_class_code
    and c.is_active=true
    and (c.valid_from_school_year is null or c.valid_from_school_year<=v_school_year)
    and (c.valid_to_school_year is null or c.valid_to_school_year>=v_school_year)
  order by c.created_at desc
  limit 1;
  if v_curriculum_id is null then
    raise exception 'Não existe currículo activo para a classe % no ano lectivo %.',v_class_code,v_school_year;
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

  if found then
    v_enrollment_id := v_existing.id;
    select jsonb_build_object(
      'enrollment',to_jsonb(v_existing),
      'grades',coalesce((select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type)
                         from public.academic_history_grades g where g.enrollment_id=v_existing.id),'[]'::jsonb)
    ) into v_before;
    update public.academic_history_enrollments
       set class_code=v_class_code,
           school_year=v_school_year,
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
    select coalesce(max(e.attempt_number),0)+1 into v_existing.attempt_number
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
      v_existing.attempt_number,'por_apurar','manual',auth.uid()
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

    insert into public.academic_history_grades (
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
      grade_source=case when public.academic_history_grades.grade_value is distinct from excluded.grade_value then 'manual' else public.academic_history_grades.grade_source end,
      created_by=auth.uid();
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
$$;

revoke all on function public.save_manual_academic_history_term(text,jsonb,jsonb,text) from public,anon;
grant execute on function public.save_manual_academic_history_term(text,jsonb,jsonb,text) to authenticated;
 then (v_current_data->>'dnasc')::date else null end,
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

  select c.id into v_curriculum_id
  from public.academic_history_curricula c
  where c.learning_path=v_learning_path
    and c.class_code=v_class_code
    and c.is_active=true
    and (c.valid_from_school_year is null or c.valid_from_school_year<=v_school_year)
    and (c.valid_to_school_year is null or c.valid_to_school_year>=v_school_year)
  order by c.created_at desc
  limit 1;
  if v_curriculum_id is null then
    raise exception 'Não existe currículo activo para a classe % no ano lectivo %.',v_class_code,v_school_year;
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

  if found then
    v_enrollment_id := v_existing.id;
    select jsonb_build_object(
      'enrollment',to_jsonb(v_existing),
      'grades',coalesce((select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type)
                         from public.academic_history_grades g where g.enrollment_id=v_existing.id),'[]'::jsonb)
    ) into v_before;
    update public.academic_history_enrollments
       set class_code=v_class_code,
           school_year=v_school_year,
           learning_path=v_learning_path,
           group_name=nullif(trim(p_enrollment->>'group_name'),''),
           order_number=nullif(trim(p_enrollment->>'order_number'),''),
           shift=nullif(trim(p_enrollment->>'shift'),''),
           foreign_language=v_foreign_language,
           curriculum_id=v_curriculum_id,
           record_source=case when record_source='manual' then 'manual' else record_source end,
           updated_at=now()
     where id=v_enrollment_id;
  else
    select coalesce(max(e.attempt_number),0)+1 into v_existing.attempt_number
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
      v_existing.attempt_number,'por_apurar','manual',auth.uid()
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

    insert into public.academic_history_grades (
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
      grade_source='manual',
      created_by=auth.uid();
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
$$;

revoke all on function public.save_manual_academic_history_term(text,jsonb,jsonb,text) from public,anon;
grant execute on function public.save_manual_academic_history_term(text,jsonb,jsonb,text) to authenticated;
