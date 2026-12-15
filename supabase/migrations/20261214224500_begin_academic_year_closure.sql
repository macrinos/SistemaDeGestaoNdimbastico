-- Cria ou recupera o processo activo de encerramento, sem duplicar processos.
-- SECURITY INVOKER e RLS: só o administrador autenticado pode iniciar o processo.

create or replace function public.begin_academic_year_closure(
  p_school_year text,
  p_next_school_year text
)
returns uuid
language plpgsql
security invoker
set search_path = public, private, pg_temp
as $$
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
$$;

grant execute on function public.begin_academic_year_closure(text,text) to authenticated;
grant insert on public.academic_year_closures to authenticated;
grant insert on public.academic_year_audit_log to authenticated;
grant usage,select on sequence public.academic_year_audit_log_id_seq to authenticated;

comment on function public.begin_academic_year_closure(text,text)
is 'Inicia ou recupera um processo activo de encerramento anual, com bloqueio concorrente e auditoria.';
