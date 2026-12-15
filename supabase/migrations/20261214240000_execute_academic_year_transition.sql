-- Materialização transaccional do Histórico Escolar e das matrículas do ano seguinte.
-- Só pode ser executada depois da revisão administrativa e da resolução de identidades; o arquivo final é criado após esta materialização.

alter table public.academic_history_student_links
  drop constraint if exists academic_history_student_links_link_method_check;
alter table public.academic_history_student_links
  add constraint academic_history_student_links_link_method_check
  check (link_method in ('manual','exact_process_and_name','reviewed_candidate','migration','year_transition'));

create or replace function private.academic_year_grade_value(p_data jsonb,p_key text)
returns numeric
language plpgsql
immutable
security invoker
set search_path = ''
as $$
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
$$;

create or replace function private.upsert_academic_year_grades_batch(
  p_enrollment_id uuid,
  p_grades jsonb
)
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function private.upsert_academic_year_grades_batch(uuid,jsonb) from public,anon;
grant execute on function private.upsert_academic_year_grades_batch(uuid,jsonb) to authenticated;

create or replace function public.execute_academic_year_transition(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
      or (r.final_status='reprovado' and (t.transition_type<>'repeat' or t.review_status<>'approved'))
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
$$;

revoke all on function private.academic_year_grade_value(jsonb,text) from public,anon;
revoke all on function public.execute_academic_year_transition(uuid) from public,anon;
grant execute on function private.academic_year_grade_value(jsonb,text) to authenticated;
grant execute on function public.execute_academic_year_transition(uuid) to authenticated;

grant select,insert,update on public.academic_history_enrollments to authenticated;
grant select,insert,update on public.academic_history_grades to authenticated;
grant select,insert,update on public.academic_history_student_links to authenticated;
grant select,insert,update on public.alunos to authenticated;
grant select,update on public.academic_year_transitions to authenticated;
grant select,update on public.academic_year_closures to authenticated;
grant select,insert on public.academic_history_audit_log to authenticated;
grant select,insert on public.academic_year_audit_log to authenticated;

comment on function public.execute_academic_year_transition(uuid)
is 'Materializa classificações oficiais no Histórico Escolar e cria novos registos/matrículas sem alterar os registos operacionais do ano anterior.';
