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
