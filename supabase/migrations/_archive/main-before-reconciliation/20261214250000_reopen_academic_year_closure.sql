-- Reabertura administrativa cria uma nova versão sem alterar o arquivo anterior.

create or replace function public.reopen_academic_year_closure(
  p_closure_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.reopen_academic_year_closure(uuid,text) from public,anon;
grant execute on function public.reopen_academic_year_closure(uuid,text) to authenticated;

comment on function public.reopen_academic_year_closure(uuid,text)
is 'Reabre um encerramento arquivado criando nova versão ligada à anterior, com motivo obrigatório e auditoria imutável.';
