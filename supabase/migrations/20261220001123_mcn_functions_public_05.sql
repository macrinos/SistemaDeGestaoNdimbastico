CREATE OR REPLACE FUNCTION public.create_academic_history_import_with_rows(p_metadata jsonb, p_rows jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem importar históricos escolares.';
  end if;
  if coalesce(jsonb_typeof(p_rows), '') <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'O ficheiro não contém linhas de alunos para importar.';
  end if;

  v_import_id := public.create_academic_history_import(p_metadata);
  perform public.stage_academic_history_rows(v_import_id, p_rows);
  return v_import_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_academic_history_import_pending(p_import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_deleted_rows integer := 0;
  v_preserved_rows integer := 0;
  v_preserved_enrollments integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem eliminar importações.';
  end if;
  select * into v_import from public.academic_history_imports where id=p_import_id for update;
  if not found then raise exception 'Importação não encontrada.'; end if;
  if v_import.import_status <> 'review' then
    raise exception 'Só é possível limpar importações que ainda estejam em revisão.';
  end if;

  select count(*) into v_preserved_enrollments
    from public.academic_history_enrollments where import_id=p_import_id;

  -- Remove todas as linhas que ainda não produziram matrícula. Linhas com
  -- matrícula ficam intactas, incluindo as respectivas classificações.
  delete from public.academic_history_import_rows r
   where r.import_id=p_import_id
     and not exists (
       select 1 from public.academic_history_enrollments e where e.import_row_id=r.id
     );
  get diagnostics v_deleted_rows = row_count;

  if v_preserved_enrollments > 0 then
    select count(*) into v_preserved_rows
      from public.academic_history_import_rows where import_id=p_import_id;
    update public.academic_history_imports
       set import_status='committed',
           file_sha256=null,
           total_rows=v_preserved_rows,
           committed_at=coalesce(committed_at,now()),
           committed_by=coalesce(committed_by,auth.uid()),
           notes=concat_ws(E'\n',nullif(notes,''),'Linhas pendentes removidas a pedido da Secretaria; históricos já gravados preservados.'),
           updated_at=now()
     where id=p_import_id;
  else
    delete from public.academic_history_imports where id=p_import_id;
  end if;

  return jsonb_build_object(
    'deleted_rows',v_deleted_rows,
    'preserved_enrollments',v_preserved_enrollments,
    'import_deleted',(v_preserved_enrollments=0),
    'import_id',p_import_id
  );
end;
$function$;
