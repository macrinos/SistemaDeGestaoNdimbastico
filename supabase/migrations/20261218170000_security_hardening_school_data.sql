-- Endurecer as políticas das definições da escola, auditoria e comunicados.
-- A permissão manage_school_config só pode ser atribuída pela Administração:
-- private.protect_profile_privileges impede que o próprio utilizador altere permissions.

create or replace function private.can_manage_school_config()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
      and (
        p.role = 'admin'
        or coalesce(p.permissions, '{}'::jsonb) @> '{"manage_school_config": true}'::jsonb
      )
  );
$$;

revoke all on function private.can_manage_school_config() from public, anon;
grant execute on function private.can_manage_school_config() to authenticated;

-- CFG: leitura mantém-se para funcionários activos; escrita passa a depender
-- do Administrador ou da permissão explícita manage_school_config.
drop policy if exists active_staff_insert on public.cfg;
drop policy if exists active_staff_update on public.cfg;
drop policy if exists admin_delete on public.cfg;

create policy cfg_authorized_insert
  on public.cfg for insert to authenticated
  with check ((select private.can_manage_school_config()));

create policy cfg_authorized_update
  on public.cfg for update to authenticated
  using ((select private.can_manage_school_config()))
  with check ((select private.can_manage_school_config()));

create policy cfg_authorized_delete
  on public.cfg for delete to authenticated
  using ((select private.can_manage_school_config()));

-- HISTORICO: registos de auditoria são append-only.
drop policy if exists active_staff_update on public.historico;
drop policy if exists admin_delete on public.historico;

-- Revogar alterações, eliminações e esvaziamento integral da tabela
-- para os papéis da API e para PUBLIC. A auditoria mantém-se append-only.
revoke update, delete
  on table public.historico
  from anon, authenticated, public;

revoke truncate
  on table public.historico
  from anon, authenticated, public;

-- COMUNICADOS: todos os funcionários activos podem actualizar apenas
-- metadados de utilização (leituras/reacções); conteúdo só pelo autor/Admin.
create or replace function private.guard_comunicado_content_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_metadata_keys text[] := array[
    'visualizacoes',
    'reacoes',
    '_updatedAt'
  ];
begin
  if new.id is distinct from old.id then
    raise exception using
      errcode = '42501',
      message = 'O identificador do comunicado não pode ser alterado.';
  end if;

  -- Operações internas com service_role continuam permitidas.
  if coalesce((select auth.jwt() ->> 'role'), '') = 'service_role' then
    return new;
  end if;

  if private.is_admin()
     or old.data ->> 'autorId' = (select auth.uid())::text then
    return new;
  end if;

  if (old.data - v_metadata_keys) is distinct from (new.data - v_metadata_keys) then
    raise exception using
      errcode = '42501',
      message = 'Só o autor do comunicado ou o Administrador pode alterar o seu conteúdo.';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_comunicado_content_update() from public, anon, authenticated;

drop trigger if exists guard_comunicado_content_update on public.comunicados_store;
create trigger guard_comunicado_content_update
  before update on public.comunicados_store
  for each row
  execute function private.guard_comunicado_content_update();

-- Verificações estruturais: a migração falha se alguma tabela estiver sem RLS.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.cfg'::regclass) then
    raise exception 'RLS tem de permanecer activo em public.cfg';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.historico'::regclass) then
    raise exception 'RLS tem de permanecer activo em public.historico';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.comunicados_store'::regclass) then
    raise exception 'RLS tem de permanecer activo em public.comunicados_store';
  end if;
end;
$$;
