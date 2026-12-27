-- SGE — Selecção global da base de dados activa.
-- A configuração é lida publicamente apenas através da Edge Function dedicada;
-- escrita e leitura directa ficam reservadas a service_role.
begin;

create table if not exists public.sge_active_database_config (
  id boolean primary key default true check (id),
  active_project_ref text not null,
  revision bigint not null default 1 check (revision > 0),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

insert into public.sge_active_database_config (id, active_project_ref, revision)
values (true, 'tdqjtzimvnusdopnmjrs', 1)
on conflict (id) do nothing;

alter table public.sge_active_database_config enable row level security;
revoke all on table public.sge_active_database_config from public, anon, authenticated;
grant select, insert, update on table public.sge_active_database_config to service_role;

commit;
