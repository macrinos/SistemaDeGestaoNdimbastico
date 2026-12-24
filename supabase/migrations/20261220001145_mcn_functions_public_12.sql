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
