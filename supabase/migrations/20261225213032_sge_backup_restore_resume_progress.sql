-- Expõe apenas os índices e contagens dos blocos já preparados ao Administrador VIP.
-- Permite retomar um restauro sem reenviar blocos já sanitizados nem ler rows_data.
create or replace function public.sge_backup_restore_status(p_restore_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_job public.sge_backup_restore_jobs%rowtype;
  v_chunks jsonb;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode consultar o estado do restauro.';
  end if;

  select * into v_job
  from public.sge_backup_restore_jobs
  where id=p_restore_id and requested_by=auth.uid();

  if not found then
    raise exception 'Processo de restauro não encontrado.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table_name',c.table_name,
        'chunk_index',c.chunk_index,
        'row_count',c.row_count
      ) order by c.table_name,c.chunk_index
    ),
    '[]'::jsonb
  )
  into v_chunks
  from public.sge_backup_restore_chunks c
  where c.restore_id=v_job.id;

  return jsonb_build_object(
    'restore_id',v_job.id,
    'status',v_job.status,
    'result',v_job.result,
    'diagnostic',v_job.diagnostic,
    'completed_at',v_job.completed_at,
    'staged_chunks',v_chunks
  );
end;
$function$;
