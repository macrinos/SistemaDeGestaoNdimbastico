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

create or replace function public.sge_set_active_database(p_project_ref text, p_updated_by uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_project_ref is null or length(p_project_ref) < 8 or p_project_ref ~ '[^a-z0-9-]' then
    raise exception 'Identificador da base de dados inválido.' using errcode = '22023';
  end if;

  update public.sge_active_database_config
     set active_project_ref = p_project_ref,
         revision = revision + 1,
         updated_by = p_updated_by,
         updated_at = now()
   where id = true
   returning jsonb_build_object(
     'active_project_ref', active_project_ref,
     'revision', revision,
     'updated_at', updated_at
   ) into v_result;

  if v_result is null then
    raise exception 'A configuração global da base de dados não está instalada.' using errcode = 'P0002';
  end if;
  return v_result;
end;
$function$;

revoke all on function public.sge_set_active_database(text, uuid) from public, anon, authenticated;
grant execute on function public.sge_set_active_database(text, uuid) to service_role;

commit;
