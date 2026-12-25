begin;

-- O restauro integral não deve bloquear todas as tabelas de negócio quando
-- o destino não possui os mesmos perfis/Auth do sistema de origem.
-- O trigger de sanitização já omite perfis inexistentes e desliga ou omite
-- referências a profiles/auth.users conforme a nulabilidade das FKs.
-- A ausência de um perfil não deve impedir a reposição de professores,
-- históricos escolares, alunos, notas e restantes dados independentes.

create or replace function public.sge_backup_restore_diagnose(p_restore_id uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
declare
  v_job public.sge_backup_restore_jobs%rowtype;
  v_source jsonb; v_target jsonb; v_src_table jsonb; v_dst_table jsonb;
  v_src_col jsonb; v_dst_col jsonb; v_issue jsonb:='[]'::jsonb;
  v_name text; v_count bigint; v_expected bigint; v_missing bigint:=0;
  v_fk record; v_fk_sql text; v_pk_expr text;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode diagnosticar o restauro.';
  end if;

  select * into v_job from public.sge_backup_restore_jobs
    where id=p_restore_id and requested_by=auth.uid() and status='staging';
  if not found then
    raise exception 'Processo de restauro inexistente ou encerrado.';
  end if;

  v_source:=v_job.manifest->'schema_snapshot';
  v_target:=private.sge_backup_schema_snapshot();

  if v_target->'critical_functions' is distinct from v_source->'critical_functions' then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','critical_function_mismatch'));
  end if;

  for v_src_table in
    select item from jsonb_array_elements(v_source->'tables') as items(item)
  loop
    v_name:=v_src_table->>'name';
    select item into v_dst_table
      from jsonb_array_elements(v_target->'tables') as items(item)
      where item->>'name'=v_name;

    if v_dst_table is null then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','missing_table','table',v_name));
      continue;
    end if;

    for v_src_col in
      select item from jsonb_array_elements(v_src_table->'columns') as items(item)
    loop
      select item into v_dst_col
        from jsonb_array_elements(v_dst_table->'columns') as items(item)
        where item->>'name'=v_src_col->>'name';

      if v_dst_col is null then
        v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
          'code','missing_column','table',v_name,'column',v_src_col->>'name'));
      elsif v_dst_col->>'udt_name' is distinct from v_src_col->>'udt_name'
        or v_dst_col->>'is_nullable' is distinct from v_src_col->>'is_nullable'
        or v_dst_col->>'is_identity' is distinct from v_src_col->>'is_identity'
        or v_dst_col->>'is_generated' is distinct from v_src_col->>'is_generated' then
        v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
          'code','column_type_mismatch','table',v_name,'column',v_src_col->>'name',
          'source',v_src_col->>'udt_name','target',v_dst_col->>'udt_name'));
      end if;
    end loop;

    if v_dst_table->'primary_key' is distinct from v_src_table->'primary_key'
      or not exists(
        select 1 from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item)
        where item->>'name'=v_name
          and item->'primary_key' is not distinct from v_src_table->'primary_key'
      ) then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','primary_key_mismatch','table',v_name));
    end if;

    if v_dst_table->'foreign_keys' is distinct from v_src_table->'foreign_keys' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','foreign_key_mismatch','table',v_name));
    end if;
    if v_dst_table->'other_constraints' is distinct from v_src_table->'other_constraints' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','unique_or_check_constraint_mismatch','table',v_name));
    end if;
    if v_dst_table->'unique_indexes' is distinct from v_src_table->'unique_indexes' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','unique_index_mismatch','table',v_name));
    end if;
    if v_dst_table->'rls_enabled' is distinct from v_src_table->'rls_enabled'
      or v_dst_table->'rls_forced' is distinct from v_src_table->'rls_forced'
      or v_dst_table->'policies' is distinct from v_src_table->'policies' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','rls_policy_mismatch','table',v_name));
    end if;
    if v_dst_table->'triggers' is distinct from v_src_table->'triggers' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','trigger_mismatch','table',v_name));
    end if;

    for v_dst_col in
      select item from jsonb_array_elements(v_dst_table->'columns') as items(item)
    loop
      if not exists(
        select 1 from jsonb_array_elements(v_src_table->'columns') as source_columns(column_data)
        where column_data->>'name'=v_dst_col->>'name'
      )
        and v_dst_col->>'is_nullable'='NO'
        and v_dst_col->>'column_default' is null
        and coalesce(v_dst_col->>'is_generated','NEVER')='NEVER' then
        v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
          'code','required_target_column_missing_in_source','table',v_name,
          'column',v_dst_col->>'name'));
      end if;
    end loop;

    select coalesce((item->>'records')::bigint,0) into v_expected
      from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item)
      where item->>'name'=v_name;
    select coalesce(sum(row_count),0) into v_count
      from public.sge_backup_restore_chunks
      where restore_id=p_restore_id and table_name=v_name;

    if v_count<>v_expected then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
        'code','staging_count_mismatch','table',v_name,'expected',v_expected,'received',v_count));
    end if;

    if not exists(
      select 1 from public.sge_backup_restore_chunks
      where restore_id=p_restore_id and table_name=v_name
    ) then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','staging_missing','table',v_name));
    elsif (
      select min(chunk_index) from public.sge_backup_restore_chunks
      where restore_id=p_restore_id and table_name=v_name
    )<>0
      or (
        select max(chunk_index)+1 from public.sge_backup_restore_chunks
        where restore_id=p_restore_id and table_name=v_name
      )<>(
        select count(*) from public.sge_backup_restore_chunks
        where restore_id=p_restore_id and table_name=v_name
      ) then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','staging_chunk_gap','table',v_name));
    end if;

    select string_agg(format('items.row_value->%L',key_name),',')
      into v_pk_expr
      from jsonb_array_elements_text(v_src_table->'primary_key') as keys(key_name);
    v_fk_sql:=format(
      'select count(*) from (select %1$s from public.sge_backup_restore_chunks c cross join lateral jsonb_array_elements(c.rows_data) as items(row_value) where c.restore_id=$1 and c.table_name=$2 group by %1$s having count(*)>1) duplicate_rows',
      v_pk_expr);
    execute v_fk_sql into v_missing using p_restore_id,v_name;

    if v_missing>0 then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
        'code','duplicate_primary_keys','table',v_name,'duplicate_groups',v_missing));
    end if;
  end loop;

  if to_regprocedure('public.sge_sync_note_fields(jsonb)') is null then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','note_sync_rpc_missing'));
  end if;

  select count(*) into v_missing
  from public.sge_backup_restore_chunks c
  cross join lateral jsonb_array_elements(c.rows_data) as items(row_value)
  where c.restore_id=p_restore_id and c.table_name='notas'
    and (
      jsonb_typeof(items.row_value->'data') is distinct from 'object'
      or nullif(btrim(items.row_value->'data'->>'alunoId'),'') is null
      or nullif(btrim(items.row_value->'data'->>'disciplina'),'') is null
      or nullif(btrim(items.row_value->'data'->>'anoLectivo'),'') is null
      or not exists(
        select 1 from unnest(array['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec']) k(key)
        where items.row_value->'data' ? k.key
      )
      or exists(
        select 1 from unnest(array['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec']) k(key)
        where items.row_value->'data' ? k.key
          and jsonb_typeof(items.row_value->'data'->k.key) not in ('number','null')
      )
    );

  if v_missing>0 then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
      'code','invalid_note_restore_payload','count',v_missing));
  end if;

  select count(*) into v_missing
  from public.sge_backup_restore_chunks c
  cross join lateral jsonb_array_elements(c.rows_data) as items(row_value)
  join public.notas existing on existing.id=items.row_value->>'id'
  where c.restore_id=p_restore_id and c.table_name='notas'
    and (
      existing.data->>'alunoId' is distinct from items.row_value->'data'->>'alunoId'
      or existing.data->>'disciplina' is distinct from items.row_value->'data'->>'disciplina'
      or existing.data->>'anoLectivo' is distinct from items.row_value->'data'->>'anoLectivo'
    );

  if v_missing>0 then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
      'code','note_identity_mismatch','count',v_missing));
  end if;

  -- Validar FKs Auth de todas as tabelas. As referências em falta devem ter
  -- sido desligadas ou omitidas pelo trigger de sanitização antes do diagnóstico.
  for v_fk in
    select src.relname as table_name,att.attname::text as column_name
    from pg_constraint con
    join pg_class src on src.oid=con.conrelid
    join pg_namespace sn on sn.oid=src.relnamespace
    cross join lateral unnest(con.conkey) keycols(attnum)
    join pg_attribute att on att.attrelid=con.conrelid and att.attnum=keycols.attnum
    where con.contype='f' and con.confrelid='auth.users'::regclass
      and sn.nspname='public' and src.relname=any(private.sge_backup_restore_tables())
  loop
    v_fk_sql:=format(
      'select count(*) from public.sge_backup_restore_chunks c cross join lateral jsonb_array_elements(c.rows_data) as items(row_value) left join auth.users au on au.id=nullif(items.row_value->>%L,'''')::uuid where c.restore_id=$1 and c.table_name=$2 and nullif(items.row_value->>%L,'''') is not null and au.id is null',
      v_fk.column_name,v_fk.column_name);
    execute v_fk_sql into v_missing using p_restore_id,v_fk.table_name;

    if v_missing>0 then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
        'code','missing_auth_users','table',v_fk.table_name,
        'column',v_fk.column_name,'count',v_missing));
    end if;
  end loop;

  update public.sge_backup_restore_jobs set diagnostic=jsonb_build_object(
    'compatible',jsonb_array_length(v_issue)=0,
    'issues',v_issue,
    'checked_at',now(),
    'source_schema_version',v_source->>'version',
    'target_schema_version',v_target->>'version'
  ) where id=p_restore_id;

  return (
    select diagnostic from public.sge_backup_restore_jobs where id=p_restore_id
  );
end;
$$;

revoke all on function public.sge_backup_restore_diagnose(uuid) from public,anon;
grant execute on function public.sge_backup_restore_diagnose(uuid) to authenticated;

commit;
