-- Protege restauros parcialmente aplicados e limita a limpeza automática
-- aos processos antigos que ainda não escreveram dados operacionais.
begin;

create or replace function public.sge_backup_restore_begin(p_manifest jsonb)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
declare v_id uuid;
begin
  if auth.uid() is null or not private.is_admin_vip() then raise exception 'Apenas o Administrador VIP pode restaurar o backup integral.'; end if;
  if p_manifest is null
     or p_manifest->>'format' is distinct from 'SGE_BACKUP_INTEGRAL'
     or p_manifest->>'schema_version' is distinct from '3.0.0'
     or jsonb_typeof(p_manifest->'schema_snapshot') is distinct from 'object'
     or p_manifest->'schema_snapshot'->>'version' is distinct from '1'
     or p_manifest->'schema_snapshot'->>'schema' is distinct from 'public'
     or jsonb_typeof(p_manifest->'schema_snapshot'->'tables') is distinct from 'array'
     or jsonb_typeof(p_manifest->'remote_tables') is distinct from 'array'
     or jsonb_array_length(p_manifest->'remote_tables')=0 then
    raise exception 'Manifesto integral sem assinatura de esquema ou incompatível.';
  end if;
  if jsonb_array_length(p_manifest->'remote_tables')<>cardinality(private.sge_backup_restore_tables())
     or jsonb_array_length(p_manifest->'schema_snapshot'->'tables')<>cardinality(private.sge_backup_restore_tables())
     or exists(select 1 from unnest(private.sge_backup_restore_tables()) allowed(name)
       where not exists(select 1 from jsonb_array_elements(p_manifest->'remote_tables') as items(item) where item->>'name'=allowed.name)
          or not exists(select 1 from jsonb_array_elements(p_manifest->'schema_snapshot'->'tables') as items(item) where item->>'name'=allowed.name))
     or exists(select 1 from jsonb_array_elements(p_manifest->'remote_tables') as items(item)
       where not ((item->>'name')=any(private.sge_backup_restore_tables()))
          or coalesce((item->>'records')::bigint,-1)<0) then
    raise exception 'O manifesto não contém exactamente todas as tabelas autorizadas ou tem contagens inválidas.';
  end if;
  -- Só eliminar processos antigos sem qualquer bloco aplicado.
  delete from public.sge_backup_restore_jobs j
   where j.status='staging'
     and j.created_at<now()-interval '24 hours'
     and not exists (
       select 1 from public.sge_backup_restore_chunks c
       where c.restore_id=j.id
         and (c.applied_at is not null or c.applied_rows>0)
     );
  insert into public.sge_backup_restore_jobs(requested_by,manifest)
  values(auth.uid(),p_manifest) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'status','staging');
end;
$$;

create or replace function public.sge_backup_restore_abort(p_restore_id uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
declare v_job public.sge_backup_restore_jobs%rowtype;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode cancelar a preparação do restauro.';
  end if;
  select * into v_job
  from public.sge_backup_restore_jobs
  where id=p_restore_id and requested_by=auth.uid() and status='staging'
  for update;
  if not found then
    raise exception 'Processo inexistente ou já encerrado.';
  end if;
  if exists (
    select 1 from public.sge_backup_restore_chunks
    where restore_id=p_restore_id
      and (applied_at is not null or applied_rows>0)
  ) then
    raise exception 'Este restauro já aplicou blocos nas tabelas operacionais e não pode ser cancelado.';
  end if;
  update public.sge_backup_restore_jobs
  set status='aborted',completed_at=now(),
      result=jsonb_build_object('status','aborted','business_data_applied',false)
  where id=p_restore_id;
  delete from public.sge_backup_restore_chunks where restore_id=p_restore_id;
  return jsonb_build_object('restore_id',p_restore_id,'status','aborted','business_data_applied',false);
end;
$$;

commit;
