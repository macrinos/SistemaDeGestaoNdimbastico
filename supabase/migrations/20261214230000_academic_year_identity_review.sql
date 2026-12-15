-- Associação das identidades históricas e revisão administrativa de repetências.
-- Todas as operações são transaccionais, administrativas e auditadas.

create or replace function public.prepare_academic_year_identity_reviews(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

create or replace function public.get_academic_year_identity_reviews(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
stable
set search_path = public, pg_temp
as $$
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
$$;

create or replace function public.resolve_academic_year_identity(
  p_review_id uuid,
  p_resolution_type text,
  p_academic_student_id uuid default null,
  p_decision_note text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

create or replace function public.approve_academic_year_repeat(
  p_transition_id uuid,
  p_decision_reason text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;


create or replace function public.get_academic_year_transition_reviews(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
stable
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.prepare_academic_year_identity_reviews(uuid) from public, anon;
revoke all on function public.get_academic_year_identity_reviews(uuid) from public, anon;
revoke all on function public.resolve_academic_year_identity(uuid,text,uuid,text) from public, anon;
revoke all on function public.approve_academic_year_repeat(uuid,text) from public, anon;
revoke all on function public.get_academic_year_transition_reviews(uuid) from public, anon;
grant execute on function public.prepare_academic_year_identity_reviews(uuid) to authenticated;
grant execute on function public.get_academic_year_identity_reviews(uuid) to authenticated;
grant execute on function public.resolve_academic_year_identity(uuid,text,uuid,text) to authenticated;
grant execute on function public.approve_academic_year_repeat(uuid,text) to authenticated;
grant execute on function public.get_academic_year_transition_reviews(uuid) to authenticated;

-- SECURITY INVOKER exige privilégios nas tabelas de destino; as políticas RLS
-- já existentes continuam a limitar estas operações aos perfis autorizados.
grant select, insert on public.academic_history_students to authenticated;
grant select, insert on public.academic_history_student_links to authenticated;
grant select, update on public.academic_year_identity_reviews to authenticated;
grant select, update on public.academic_year_results to authenticated;
grant select, update on public.academic_year_transitions to authenticated;
grant select, insert on public.academic_year_audit_log to authenticated;
