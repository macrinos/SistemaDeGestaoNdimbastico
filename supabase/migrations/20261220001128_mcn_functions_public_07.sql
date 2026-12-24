CREATE OR REPLACE FUNCTION public.find_academic_history_import_by_sha256(p_file_sha256 text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

CREATE OR REPLACE FUNCTION public.get_academic_history_import(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar importações.';
  end if;
  select jsonb_build_object(
    'import', to_jsonb(i),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.source_sheet,r.source_row)
      from public.academic_history_import_rows r where r.import_id=i.id
    ),'[]'::jsonb)
  ) into v_result
  from public.academic_history_imports i
  where i.id=p_import_id;
  return v_result;
end;
$function$;
