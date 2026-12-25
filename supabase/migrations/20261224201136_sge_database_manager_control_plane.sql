-- SGE — Control Plane do Gestor de Bases de Dados Supabase.
-- Segredos ficam no Supabase Vault; as tabelas de gestão só são acessíveis por service_role.
begin;

create table if not exists public.sge_database_manager_config (
  id boolean primary key default true check (id),
  oauth_client_id text not null,
  oauth_client_secret_id uuid not null,
  oauth_redirect_uri text not null,
  return_url text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.sge_database_oauth_states (
  state_hash text primary key,
  owner_user_id uuid not null,
  code_verifier_secret_id uuid not null,
  redirect_uri text not null,
  return_url text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.sge_database_connections (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  label text not null,
  access_token_secret_id uuid not null,
  refresh_token_secret_id uuid,
  token_expires_at timestamptz,
  granted_scopes jsonb not null default '[]'::jsonb,
  project_refs jsonb,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sge_managed_projects (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  connection_id uuid not null references public.sge_database_connections(id) on delete restrict,
  project_ref text not null unique,
  organization_slug text not null,
  organization_name text,
  organization_plan text,
  project_name text not null,
  region text not null,
  compute_instance_size text,
  supabase_url text,
  publishable_key text,
  secret_key_secret_id uuid,
  db_password_secret_id uuid,
  status text not null default 'provisioning'
    check (status in ('provisioning','active','failed','paused','unknown')),
  health jsonb not null default '{}'::jsonb,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sge_database_transfer_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  source_project_id uuid not null references public.sge_managed_projects(id) on delete restrict,
  target_project_id uuid not null references public.sge_managed_projects(id) on delete restrict,
  selected_tables text[] not null default '{}',
  status text not null default 'queued'
    check (status in ('queued','running','completed','partial','failed','cancelled')),
  progress jsonb not null default '{}'::jsonb,
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  check (source_project_id <> target_project_id)
);

create table if not exists public.sge_database_audit_log (
  id bigint generated always as identity primary key,
  owner_user_id uuid not null,
  action text not null,
  resource_type text,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists sge_database_oauth_states_owner_expiry_idx
  on public.sge_database_oauth_states(owner_user_id, expires_at);
create index if not exists sge_database_connections_owner_idx
  on public.sge_database_connections(owner_user_id, created_at desc);
create index if not exists sge_managed_projects_owner_idx
  on public.sge_managed_projects(owner_user_id, created_at desc);
create index if not exists sge_managed_projects_connection_idx
  on public.sge_managed_projects(connection_id);
create index if not exists sge_database_transfer_jobs_owner_idx
  on public.sge_database_transfer_jobs(owner_user_id, created_at desc);

alter table public.sge_database_manager_config enable row level security;
alter table public.sge_database_oauth_states enable row level security;
alter table public.sge_database_connections enable row level security;
alter table public.sge_managed_projects enable row level security;
alter table public.sge_database_transfer_jobs enable row level security;
alter table public.sge_database_audit_log enable row level security;

revoke all on table public.sge_database_manager_config from public, anon, authenticated;
revoke all on table public.sge_database_oauth_states from public, anon, authenticated;
revoke all on table public.sge_database_connections from public, anon, authenticated;
revoke all on table public.sge_managed_projects from public, anon, authenticated;
revoke all on table public.sge_database_transfer_jobs from public, anon, authenticated;
revoke all on table public.sge_database_audit_log from public, anon, authenticated;

grant select, insert, update, delete on table public.sge_database_manager_config to service_role;
grant select, insert, update, delete on table public.sge_database_oauth_states to service_role;
grant select, insert, update, delete on table public.sge_database_connections to service_role;
grant select, insert, update, delete on table public.sge_managed_projects to service_role;
grant select, insert, update, delete on table public.sge_database_transfer_jobs to service_role;
grant select, insert, update, delete on table public.sge_database_audit_log to service_role;
grant usage, select on sequence public.sge_database_audit_log_id_seq to service_role;

create or replace function public.sge_db_manager_store_secret(p_secret text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Acesso reservado ao serviço interno do SGE.';
  end if;
  if p_secret is null or length(p_secret) = 0 then
    raise exception 'O segredo não pode estar vazio.';
  end if;
  select vault.create_secret(p_secret, nullif(p_name, ''), 'SGE Supabase database manager', null)
    into v_id;
  return v_id;
end;
$$;

create or replace function public.sge_db_manager_read_secret(p_secret_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Acesso reservado ao serviço interno do SGE.';
  end if;
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where id = p_secret_id;
  if v_secret is null then
    raise exception 'Segredo não encontrado no Vault.';
  end if;
  return v_secret;
end;
$$;

create or replace function public.sge_db_manager_update_secret(p_secret_id uuid, p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Acesso reservado ao serviço interno do SGE.';
  end if;
  if p_secret is null or length(p_secret) = 0 then
    raise exception 'O segredo não pode ser vazio.';
  end if;
  perform vault.update_secret(p_secret_id, p_secret, null, null, null);
end;
$$;

revoke all on function public.sge_db_manager_store_secret(text,text) from public, anon, authenticated;
revoke all on function public.sge_db_manager_read_secret(uuid) from public, anon, authenticated;
revoke all on function public.sge_db_manager_update_secret(uuid,text) from public, anon, authenticated;
grant execute on function public.sge_db_manager_store_secret(text,text) to service_role;
grant execute on function public.sge_db_manager_read_secret(uuid) to service_role;
grant execute on function public.sge_db_manager_update_secret(uuid,text) to service_role;

commit;
