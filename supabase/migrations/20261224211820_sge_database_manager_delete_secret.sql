begin;

create or replace function public.sge_db_manager_delete_secret(p_secret_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Acesso reservado ao serviço interno do SGE.';
  end if;
  delete from vault.secrets where id = p_secret_id;
end;
$$;

alter function public.sge_db_manager_delete_secret(uuid) owner to postgres;
revoke all on function public.sge_db_manager_delete_secret(uuid) from public, anon, authenticated;
grant execute on function public.sge_db_manager_delete_secret(uuid) to service_role;

commit;
