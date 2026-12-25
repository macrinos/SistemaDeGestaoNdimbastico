-- Torna a preparação de blocos idempotente quando o servidor grava o bloco,
-- mas a resposta se perde por timeout/rede. Nunca substituir um bloco já sanitizado.
create or replace function public.sge_backup_restore_stage(
  p_restore_id uuid,
  p_table text,
  p_chunk_index integer,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_job public.sge_backup_restore_jobs%rowtype;
  v_count integer;
  v_inserted integer;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode preparar o restauro.';
  end if;
  if p_table is null or not (p_table=any(private.sge_backup_restore_tables()))
     or p_chunk_index is null or p_chunk_index<0
     or p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>500 then
    raise exception 'Bloco de restauro inválido (máximo 500 registos).';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_rows) as items(row_value)
    where jsonb_typeof(row_value)<>'object'
       or private.sge_backup_contains_secret_keys(row_value)
  ) then
    raise exception 'O bloco contém registos inválidos ou campos de credenciais/segredos.';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(p_rows) as items(row_value)
    where exists(
      select 1
      from pg_index idx
      cross join lateral unnest(idx.indkey) with ordinality keycols(attnum,ord)
      join pg_attribute att on att.attrelid=idx.indrelid and att.attnum=keycols.attnum
      where idx.indrelid=to_regclass('public.'||p_table) and idx.indisprimary
        and nullif(items.row_value->>att.attname::text,'') is null
    )
  ) then
    raise exception 'O bloco contém um registo sem todas as colunas da chave primária.';
  end if;

  select * into v_job
  from public.sge_backup_restore_jobs
  where id=p_restore_id and requested_by=auth.uid() and status='staging'
  for update;
  if not found or not exists(
    select 1 from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item)
    where item->>'name'=p_table
  ) then
    raise exception 'Processo ou tabela não autorizados neste restauro.';
  end if;

  v_count:=jsonb_array_length(p_rows);
  insert into public.sge_backup_restore_chunks(
    restore_id,table_name,chunk_index,rows_data,row_count
  )
  values(p_restore_id,p_table,p_chunk_index,p_rows,v_count)
  on conflict(restore_id,table_name,chunk_index) do nothing;

  get diagnostics v_inserted=row_count;
  return jsonb_build_object(
    'table',p_table,'chunk_index',p_chunk_index,
    'rows',v_count,'inserted',v_inserted,
    'already_staged',v_inserted=0
  );
end;
$function$;
