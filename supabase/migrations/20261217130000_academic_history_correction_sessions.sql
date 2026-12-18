-- Sessões auditadas para correcções de anos históricos remotos.
-- Não altera o estado operacional nem cfg/main.

create table if not exists public.academic_history_correction_sessions (
  id uuid primary key default gen_random_uuid(),
  closure_id uuid not null references public.academic_year_closures(id) on delete restrict,
  school_year text not null,
  reason text not null check (length(trim(reason))>=10),
  status text not null default 'open' check (status in ('open','closed','expired')),
  opened_by uuid not null references auth.users(id) on delete restrict,
  opened_at timestamptz not null default now(),
  expires_at timestamptz not null default (now()+interval '2 hours'),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists academic_history_correction_sessions_one_open_year
  on public.academic_history_correction_sessions(school_year) where status='open';
create index if not exists academic_history_correction_sessions_user_idx
  on public.academic_history_correction_sessions(opened_by,school_year,status);

alter table public.academic_history_correction_sessions enable row level security;
revoke all on table public.academic_history_correction_sessions from anon,authenticated;
grant select on table public.academic_history_correction_sessions to authenticated;
drop policy if exists academic_history_correction_sessions_admin_read
  on public.academic_history_correction_sessions;
create policy academic_history_correction_sessions_admin_read
  on public.academic_history_correction_sessions for select to authenticated
  using (private.is_admin());

create or replace function public.open_historical_academic_correction_session(
  p_closure_id uuid,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_closure public.academic_year_closures%rowtype;
  v_session public.academic_history_correction_sessions%rowtype;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode reabrir um ano histórico para correcções.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'O motivo da reabertura é obrigatório e deve ter pelo menos 10 caracteres.';
  end if;

  select * into v_closure from public.academic_year_closures
   where id=p_closure_id for update;
  if not found then raise exception 'Fecho do ano lectivo não encontrado.'; end if;
  if v_closure.status not in ('archived','opened','reopened') then
    raise exception 'Só é possível abrir uma sessão de correcção para um ano arquivado.';
  end if;
  perform pg_advisory_xact_lock(hashtext('academic-history-correction-session:'||v_closure.school_year));
  if not exists(
    select 1 from public.academic_year_archives a
    where a.archive_status='verified'
      and a.closure_id in (v_closure.id,v_closure.previous_version_id)
  ) then
    raise exception 'O arquivo integral verificado deste ano não foi encontrado.';
  end if;

  update public.academic_history_correction_sessions
     set status='expired',closed_at=now(),updated_at=now()
   where school_year=v_closure.school_year and status='open' and expires_at<=now();

  select * into v_session from public.academic_history_correction_sessions
   where school_year=v_closure.school_year and status='open' for update;
  if found then
    if v_session.opened_by<>auth.uid() then
      raise exception 'Já existe uma sessão de correcção aberta por outro administrador.';
    end if;
    return jsonb_build_object('session_id',v_session.id,'school_year',v_session.school_year,
      'status',v_session.status,'expires_at',v_session.expires_at,'reused',true);
  end if;

  insert into public.academic_history_correction_sessions(
    closure_id,school_year,reason,opened_by
  ) values(v_closure.id,v_closure.school_year,trim(p_reason),auth.uid())
  returning * into v_session;

  insert into public.academic_history_audit_log(
    entity_type,entity_id,action,after_data,reason,actor_id
  ) values('academic_history_correction_session',v_session.id::text,'created',
    jsonb_build_object('school_year',v_session.school_year,'closure_id',v_session.closure_id,
      'expires_at',v_session.expires_at,'status','open'),
    trim(p_reason),auth.uid());

  return jsonb_build_object('session_id',v_session.id,'school_year',v_session.school_year,
    'status',v_session.status,'expires_at',v_session.expires_at,'reused',false);
end;
$$;

create or replace function public.close_historical_academic_correction_session(
  p_session_id uuid
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_session public.academic_history_correction_sessions%rowtype;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode encerrar uma sessão de correcção histórica.';
  end if;
  select * into v_session from public.academic_history_correction_sessions
   where id=p_session_id for update;
  if not found or v_session.opened_by<>auth.uid() then
    raise exception 'Sessão de correcção não encontrada para este administrador.';
  end if;
  if v_session.status='open' then
    update public.academic_history_correction_sessions
       set status='closed',closed_at=now(),updated_at=now()
     where id=v_session.id;
    insert into public.academic_history_audit_log(
      entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values('academic_history_correction_session',v_session.id::text,'updated',
      jsonb_build_object('status','open'),
      jsonb_build_object('status','closed','closed_at',now()),
      'Sessão de correcção encerrada pelo administrador.',auth.uid());
  end if;
  return jsonb_build_object('session_id',v_session.id,'status','closed');
end;
$$;

create or replace function private.guard_historical_correction_session()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  v_requires_session boolean:=false;
begin
  if tg_op='INSERT' then
    v_requires_session:=new.status='previewed';
  elsif tg_op='UPDATE' then
    v_requires_session:=new.status is distinct from old.status
      and new.status in ('applied','rolled_back');
  end if;
  if v_requires_session and (
    auth.uid() is null or not exists(
      select 1 from public.academic_history_correction_sessions s
      where s.school_year=new.school_year
        and s.opened_by=auth.uid()
        and s.status='open'
        and s.expires_at>now()
    )
  ) then
    raise exception 'Abra uma sessão auditada de correcção para este ano antes de alterar o Histórico Escolar.';
  end if;
  return new;
end;
$$;

drop trigger if exists academic_history_correction_session_guard
  on public.academic_history_change_sets;
create trigger academic_history_correction_session_guard
before insert or update of status on public.academic_history_change_sets
for each row execute function private.guard_historical_correction_session();

revoke all on function public.open_historical_academic_correction_session(uuid,text) from public,anon;
revoke all on function public.close_historical_academic_correction_session(uuid) from public,anon;
revoke all on function private.guard_historical_correction_session() from public,anon;
grant execute on function public.open_historical_academic_correction_session(uuid,text) to authenticated;
grant execute on function public.close_historical_academic_correction_session(uuid) to authenticated;
