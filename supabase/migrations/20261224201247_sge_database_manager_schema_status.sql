-- Estado independente da saúde Supabase e da instalação do esquema SGE.
begin;
alter table public.sge_managed_projects
  add column if not exists sge_schema_status text not null default 'not_installed'
  check (sge_schema_status in ('not_installed','installing','ready','failed'));
alter table public.sge_managed_projects
  add column if not exists provisioning_error text;
commit;
