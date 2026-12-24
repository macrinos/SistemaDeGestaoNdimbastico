-- Permite retomar uma importação pelo SHA-256 sem criar um registo duplicado.
-- A função só devolve metadados mínimos e exige utilizador autenticado com
-- permissões de Administração/Secretaria.
create or replace function public.find_academic_history_import_by_sha256(p_file_sha256 text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_result jsonb;
  v_hash text := lower(trim(coalesce(p_file_sha256, '')));
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar importações.';
  end if;

  if v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'SHA-256 inválido.';
  end if;

  select jsonb_build_object(
    'id', i.id,
    'file_name', i.file_name,
    'import_status', i.import_status,
    'total_rows', i.total_rows,
    'accepted_rows', i.accepted_rows,
    'created_at', i.created_at
  )
  into v_result
  from public.academic_history_imports i
  where i.file_sha256 = v_hash
    and i.import_status in ('parsing', 'review', 'validated', 'committed')
  order by i.created_at desc
  limit 1;

  return v_result;
end;
$function$;

revoke all on function public.find_academic_history_import_by_sha256(text) from public, anon;
grant execute on function public.find_academic_history_import_by_sha256(text) to authenticated;
