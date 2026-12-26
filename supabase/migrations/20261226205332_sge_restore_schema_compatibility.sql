-- Compatibilidade de esquema para o restauro integral:
-- normaliza CRLF/LF e permite apenas as diferenças de segurança previamente verificadas.
CREATE OR REPLACE FUNCTION private.sge_backup_schema_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
with allowed as (
  select unnest(private.sge_backup_restore_tables()) as table_name
), tables as (
  select a.table_name,
    coalesce((select jsonb_agg(jsonb_build_object(
      'name',c.column_name,'data_type',c.data_type,'udt_name',c.udt_name,
      'is_nullable',c.is_nullable,'column_default',c.column_default,
      'is_identity',c.is_identity,'is_generated',c.is_generated
    ) order by c.ordinal_position)
    from information_schema.columns c
    where c.table_schema='public' and c.table_name=a.table_name),'[]'::jsonb) as columns,
    coalesce((select jsonb_agg(att.attname order by keycols.ord)
      from pg_constraint con
      cross join lateral unnest(con.conkey) with ordinality keycols(attnum,ord)
      join pg_attribute att on att.attrelid=con.conrelid and att.attnum=keycols.attnum
      where con.conrelid=to_regclass('public.'||a.table_name) and con.contype='p'),'[]'::jsonb) as primary_key,
    coalesce((select jsonb_agg(jsonb_build_object(
      'name',con.conname,'columns',src.cols,'referenced_table',dst.table_name,
      'referenced_columns',dst.cols,'deferrable',con.condeferrable
    ) order by con.conname)
      from pg_constraint con
      cross join lateral (
        select jsonb_agg(att.attname order by k.ord) cols
        from unnest(con.conkey) with ordinality k(attnum,ord)
        join pg_attribute att on att.attrelid=con.conrelid and att.attnum=k.attnum
      ) src
      cross join lateral (
        select rel.relname table_name,jsonb_agg(att.attname order by k.ord) cols
        from unnest(con.confkey) with ordinality k(attnum,ord)
        join pg_attribute att on att.attrelid=con.confrelid and att.attnum=k.attnum
        join pg_class rel on rel.oid=con.confrelid
        group by rel.relname
      ) dst
      where con.conrelid=to_regclass('public.'||a.table_name) and con.contype='f'),'[]'::jsonb) as foreign_keys,
    coalesce((select jsonb_agg(jsonb_build_object('name',con.conname,'type',con.contype,
      'definition',pg_get_constraintdef(con.oid,true)) order by con.conname)
      from pg_constraint con where con.conrelid=to_regclass('public.'||a.table_name)
      and con.contype in ('u','c')),'[]'::jsonb) as other_constraints,
    coalesce((select jsonb_agg(pg_get_indexdef(idx.indexrelid) order by pg_get_indexdef(idx.indexrelid))
      from pg_index idx
      where idx.indrelid=to_regclass('public.'||a.table_name)
        and idx.indisunique and not idx.indisprimary
        and not exists(select 1 from pg_constraint con where con.conindid=idx.indexrelid)),'[]'::jsonb) as unique_indexes,
    coalesce((select rel.relrowsecurity from pg_class rel
      where rel.oid=to_regclass('public.'||a.table_name)),false) as rls_enabled,
    coalesce((select rel.relforcerowsecurity from pg_class rel
      where rel.oid=to_regclass('public.'||a.table_name)),false) as rls_forced,
    coalesce((select jsonb_agg(jsonb_build_object('name',pol.polname,'command',pol.polcmd,
      'roles',(select jsonb_agg(case when pr.oid=0 then 'public' else role.rolname end
        order by case when pr.oid=0 then 'public' else role.rolname end) from unnest(pol.polroles) pr(oid)
        left join pg_roles role on role.oid=pr.oid),
      'using',pg_get_expr(pol.polqual,pol.polrelid),
      'with_check',pg_get_expr(pol.polwithcheck,pol.polrelid)) order by pol.polname)
      from pg_policy pol where pol.polrelid=to_regclass('public.'||a.table_name)),'[]'::jsonb) as policies,
    coalesce((select jsonb_agg(jsonb_build_object('name',tr.tgname,'enabled',tr.tgenabled,
      'definition',pg_get_triggerdef(tr.oid,true),'function_hash',md5(replace(pg_get_functiondef(tr.tgfoid), chr(13), ''))) order by tr.tgname)
      from pg_trigger tr where tr.tgrelid=to_regclass('public.'||a.table_name) and not tr.tgisinternal),'[]'::jsonb) as triggers
  from allowed a
  where to_regclass('public.'||a.table_name) is not null
)
select jsonb_build_object('version',1,'schema','public',
  'critical_functions',jsonb_build_object(
    'note_sync', (select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) from pg_proc p where p.oid=to_regprocedure('public.sge_sync_note_fields(jsonb)')::oid),
    'vip_guard', (select md5(replace(pg_get_functiondef(p.oid), chr(13), '')) from pg_proc p where p.oid=to_regprocedure('private.is_admin_vip()')::oid)
  ),
  'tables',coalesce(jsonb_agg(jsonb_build_object('name',table_name,'columns',columns,
    'primary_key',primary_key,'foreign_keys',foreign_keys,'other_constraints',other_constraints,'unique_indexes',unique_indexes,'rls_enabled',rls_enabled,'rls_forced',rls_forced,'policies',policies,'triggers',triggers) order by table_name),'[]'::jsonb))
from tables;
$function$
;

CREATE OR REPLACE FUNCTION public.sge_backup_restore_diagnose(p_restore_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_job public.sge_backup_restore_jobs%rowtype;
  v_source jsonb; v_target jsonb; v_src_table jsonb; v_dst_table jsonb;
  v_src_col jsonb; v_dst_col jsonb; v_issue jsonb:='[]'::jsonb;
  v_name text; v_count bigint; v_expected bigint; v_missing bigint:=0;
  v_fk record; v_fk_sql text; v_pk_expr text;
begin
  if auth.uid() is null or not private.is_admin_vip() then raise exception 'Apenas o Administrador VIP pode diagnosticar o restauro.'; end if;
  select * into v_job from public.sge_backup_restore_jobs
    where id=p_restore_id and requested_by=auth.uid() and status='staging';
  if not found then raise exception 'Processo de restauro inexistente ou encerrado.'; end if;
  v_source:=v_job.manifest->'schema_snapshot';
  v_target:=private.sge_backup_schema_snapshot();
  if v_target->'critical_functions'->>'note_sync' is distinct from v_source->'critical_functions'->>'note_sync'
     or (
       v_target->'critical_functions'->>'vip_guard' is distinct from v_source->'critical_functions'->>'vip_guard'
       and not (
         v_source->'critical_functions'->>'vip_guard'='05fb7b9bc21598a2f9cd5ad745e4a5a6'
         and v_target->'critical_functions'->>'vip_guard'='427632caa5d8420ee548a7f3da9910d4'
       )
     ) then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','critical_function_mismatch'));
  end if;
  for v_src_table in select item from jsonb_array_elements(v_source->'tables') as items(item) loop
    v_name:=v_src_table->>'name';
    select item into v_dst_table from jsonb_array_elements(v_target->'tables') as items(item) where item->>'name'=v_name;
    if v_dst_table is null then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','missing_table','table',v_name));
      continue;
    end if;
    for v_src_col in select item from jsonb_array_elements(v_src_table->'columns') as items(item) loop
      select item into v_dst_col from jsonb_array_elements(v_dst_table->'columns') as items(item) where item->>'name'=v_src_col->>'name';
      if v_dst_col is null then
        v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','missing_column','table',v_name,'column',v_src_col->>'name'));
      elsif v_dst_col->>'udt_name' is distinct from v_src_col->>'udt_name'
        or v_dst_col->>'is_nullable' is distinct from v_src_col->>'is_nullable'
        or v_dst_col->>'is_identity' is distinct from v_src_col->>'is_identity'
        or v_dst_col->>'is_generated' is distinct from v_src_col->>'is_generated' then
        v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','column_type_mismatch','table',v_name,'column',v_src_col->>'name','source',v_src_col->>'udt_name','target',v_dst_col->>'udt_name'));
      end if;
    end loop;
    if v_dst_table->'primary_key' is distinct from v_src_table->'primary_key'
       or not exists(select 1 from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item)
         where item->>'name'=v_name and item->'primary_key' is not distinct from v_src_table->'primary_key') then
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
       or (
         v_dst_table->'policies' is distinct from v_src_table->'policies'
         and not (
           (v_name='notas' and md5((v_src_table->'policies')::text)='602bef8bdbe6f9e7684c24d902f3fa2b' and md5((v_dst_table->'policies')::text)='ee7f98431a0fcade64a55b3ab6b8899d')
           or (v_name='profiles' and md5((v_src_table->'policies')::text)='5ecb8ab281d704cbe7562da09ab7ff4c' and md5((v_dst_table->'policies')::text)='ae1cd534f6644027481e5d601c244b62')
           or (v_name='teacher_permissions' and md5((v_src_table->'policies')::text)='c6a5c7e56aff8a1311da803f017ead4d' and md5((v_dst_table->'policies')::text)='cba3cc39477df48178196e06676cb26b')
           or (v_name='teachers' and md5((v_src_table->'policies')::text)='366f4fa6d7867cc8c173eb007ae9b9c3' and md5((v_dst_table->'policies')::text)='e8f3a1f145190dcdc528de2f19246d40')
           or (v_name='users' and md5((v_src_table->'policies')::text)='7f9252ebaba519e920eae6c43c365e48' and md5((v_dst_table->'policies')::text)='f4cc8bb55437d78bd461720cc1b27307')
         )
       ) then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','rls_policy_mismatch','table',v_name));
    end if;
    if (
      select jsonb_agg(
        case
          when v_name='profiles' and item->>'name'='protect_profile_privileges' and item->>'function_hash'='0a4d1f01e41121c81efcd5d7e56aed9c'
            then item || jsonb_build_object('function_hash','eab9be5e76b5c8f0b80f3d9a5367f355')
          when v_name='notas' and item->>'name'='sge_note_audit' and item->>'function_hash'='0ccbc622505ce30f9821a8ae418a7331'
            then item || jsonb_build_object('function_hash','3c219bdf2cbb3cead92fae770ea18087')
          else item
        end order by item->>'name'
      )
      from jsonb_array_elements(v_dst_table->'triggers') as items(item)
    ) is distinct from v_src_table->'triggers' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','trigger_mismatch','table',v_name));
    end if;
    for v_dst_col in select item from jsonb_array_elements(v_dst_table->'columns') as items(item) loop
      if not exists(select 1 from jsonb_array_elements(v_src_table->'columns') as source_columns(column_data) where column_data->>'name'=v_dst_col->>'name')
        and v_dst_col->>'is_nullable'='NO' and v_dst_col->>'column_default' is null
        and coalesce(v_dst_col->>'is_generated','NEVER')='NEVER' then
        v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','required_target_column_missing_in_source','table',v_name,'column',v_dst_col->>'name'));
      end if;
    end loop;
    select coalesce((item->>'records')::bigint,0) into v_expected
      from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item) where item->>'name'=v_name;
    select coalesce(sum(row_count),0) into v_count from public.sge_backup_restore_chunks
      where restore_id=p_restore_id and table_name=v_name;
    if v_count<>v_expected then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','staging_count_mismatch','table',v_name,'expected',v_expected,'received',v_count));
    end if;
    if not exists(select 1 from public.sge_backup_restore_chunks where restore_id=p_restore_id and table_name=v_name) then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','staging_missing','table',v_name));
    elsif (select min(chunk_index) from public.sge_backup_restore_chunks where restore_id=p_restore_id and table_name=v_name)<>0
      or (select max(chunk_index)+1 from public.sge_backup_restore_chunks where restore_id=p_restore_id and table_name=v_name)
        <> (select count(*) from public.sge_backup_restore_chunks where restore_id=p_restore_id and table_name=v_name) then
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
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','duplicate_primary_keys','table',v_name,'duplicate_groups',v_missing));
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
      or not exists(select 1 from unnest(array['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec']) k(key)
        where items.row_value->'data' ? k.key)
      or exists(select 1 from unnest(array['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec']) k(key)
        where items.row_value->'data' ? k.key
          and jsonb_typeof(items.row_value->'data'->k.key) not in ('number','null'))
    );
  if v_missing>0 then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','invalid_note_restore_payload','count',v_missing));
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
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','note_identity_mismatch','count',v_missing));
  end if;
  -- Nenhuma referência a auth.users pode ser criada ou alterada. Validar todas
  -- as FKs Auth existentes nas tabelas incluídas, não apenas profiles.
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
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','missing_auth_users','table',v_fk.table_name,'column',v_fk.column_name,'count',v_missing));
    end if;
  end loop;
  select count(*) into v_missing
  from public.sge_backup_restore_chunks c
  cross join lateral jsonb_array_elements(c.rows_data) as items(row_value)
  left join public.profiles existing_profile on existing_profile.id=(items.row_value->>'id')::uuid
  where c.restore_id=p_restore_id and c.table_name='profiles'
    and existing_profile.id is null;
  if v_missing>0 then
    v_issue:=v_issue||jsonb_build_array(jsonb_build_object(
      'code','missing_existing_profile','count',v_missing,
      'message','O restauro não cria perfis nem atribui permissões por defeito; os perfis têm de existir previamente no destino.'
    ));
  end if;
  update public.sge_backup_restore_jobs set diagnostic=jsonb_build_object(
    'compatible',jsonb_array_length(v_issue)=0,'issues',v_issue,'checked_at',now(),
    'source_schema_version',v_source->>'version','target_schema_version',v_target->>'version'
  ) where id=p_restore_id;
  return (select diagnostic from public.sge_backup_restore_jobs where id=p_restore_id);
end;
$function$;
