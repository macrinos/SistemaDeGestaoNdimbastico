-- SGE: restauro integral independente do encerramento do Ano Lectivo.
-- Instala apenas estrutura e RPCs; não aplica dados nem altera Auth/credenciais.
create table if not exists public.sge_backup_restore_jobs (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'staging' check (status in ('staging','committed','aborted')),
  manifest jsonb not null,
  diagnostic jsonb,
  result jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create table if not exists public.sge_backup_restore_chunks (
  restore_id uuid not null references public.sge_backup_restore_jobs(id) on delete cascade,
  table_name text not null,
  chunk_index integer not null check (chunk_index >= 0),
  rows_data jsonb not null check (jsonb_typeof(rows_data)='array'),
  row_count integer not null check (row_count between 0 and 500),
  staged_at timestamptz not null default now(),
  primary key (restore_id,table_name,chunk_index)
);
alter table public.sge_backup_restore_jobs enable row level security;
alter table public.sge_backup_restore_chunks enable row level security;
revoke all on public.sge_backup_restore_jobs,public.sge_backup_restore_chunks from public,anon,authenticated;

create or replace function private.sge_backup_restore_tables()
returns text[]
language sql immutable
set search_path=pg_catalog
as $$
  select array[
    'academic_history_audit_log','academic_history_curricula','academic_history_curriculum_disciplines',
    'academic_history_enrollments','academic_history_grades','academic_history_import_row_archive',
    'academic_history_import_rows','academic_history_imports','academic_history_student_links',
    'academic_history_students','academic_year_archives','academic_year_audit_log','academic_year_closures',
    'academic_year_identity_reviews','academic_year_results','academic_year_test_snapshots',
    'academic_year_transitions','alunos','certificado_medias_ciclo','cfg','chat_comunicados',
    'comunicados_store','config','conversas_privadas','estatisticas_escolares','historico',
    'msgs_conversas','notas','operational_academic_years','operational_year_import_batches',
    'operational_year_import_pending_reviews','operational_year_roster_reconcile_batches',
    'operational_year_roster_reconcile_items','operational_year_roster_reconcile_pending_reviews',
    'profiles','school_settings','sge_log_automation_control','sge_log_control_audit','sge_log_control_rules','teacher_permissions','teachers','typing_indicators','users'
  ]::text[];
$$;

create or replace function private.sge_backup_schema_snapshot()
returns jsonb
language sql stable security definer
set search_path=pg_catalog
as $$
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
      'definition',pg_get_triggerdef(tr.oid,true),'function_hash',md5(pg_get_functiondef(tr.tgfoid))) order by tr.tgname)
      from pg_trigger tr where tr.tgrelid=to_regclass('public.'||a.table_name) and not tr.tgisinternal),'[]'::jsonb) as triggers
  from allowed a
  where to_regclass('public.'||a.table_name) is not null
)
select jsonb_build_object('version',1,'schema','public',
  'critical_functions',jsonb_build_object(
    'note_sync', (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('public.sge_sync_note_fields(jsonb)')::oid),
    'vip_guard', (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('private.is_admin_vip()')::oid)
  ),
  'tables',coalesce(jsonb_agg(jsonb_build_object('name',table_name,'columns',columns,
    'primary_key',primary_key,'foreign_keys',foreign_keys,'other_constraints',other_constraints,'unique_indexes',unique_indexes,'rls_enabled',rls_enabled,'rls_forced',rls_forced,'policies',policies,'triggers',triggers) order by table_name),'[]'::jsonb))
from tables;
$$;

create or replace function private.sge_backup_contains_secret_keys(p_value jsonb)
returns boolean
language plpgsql immutable
set search_path=pg_catalog
as $$
declare v_item jsonb; v_key text;
begin
  if jsonb_typeof(p_value)='object' then
    for v_key,v_item in select key,value from jsonb_each(p_value) loop
      if v_key ~* '(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)' then return true; end if;
      if private.sge_backup_contains_secret_keys(v_item) then return true; end if;
    end loop;
  elsif jsonb_typeof(p_value)='array' then
    for v_item in select item from jsonb_array_elements(p_value) as items(item) loop
      if private.sge_backup_contains_secret_keys(v_item) then return true; end if;
    end loop;
  end if;
  return false;
end;
$$;

create or replace function private.sge_backup_preserve_secrets(p_existing jsonb,p_incoming jsonb)
returns jsonb
language plpgsql immutable
set search_path=pg_catalog
as $$
declare v_result jsonb; v_pair record;
begin
  if jsonb_typeof(p_existing)='object' then
    v_result:=case when jsonb_typeof(p_incoming)='object' then p_incoming else '{}'::jsonb end;
    for v_pair in select key,value from jsonb_each(p_existing) loop
      if v_pair.key ~* '(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)' then
        v_result:=jsonb_set(v_result,array[v_pair.key],v_pair.value,true);
      elsif jsonb_typeof(v_pair.value) in ('object','array') then
        v_result:=jsonb_set(v_result,array[v_pair.key],
          private.sge_backup_preserve_secrets(v_pair.value,v_result->v_pair.key),true);
      end if;
    end loop;
    return v_result;
  elsif jsonb_typeof(p_existing)='array' then
    if jsonb_typeof(p_incoming) is distinct from 'array' then
      v_result:='[]'::jsonb;
      for v_pair in select item,ord from jsonb_array_elements(p_existing) with ordinality as items(item,ord) loop
        v_result:=v_result||jsonb_build_array(private.sge_backup_preserve_secrets(v_pair.item,null));
      end loop;
      return v_result;
    end if;
    v_result:=p_incoming;
    while jsonb_array_length(v_result)<jsonb_array_length(p_existing) loop
      v_result:=v_result||'null'::jsonb;
    end loop;
    for v_pair in select item,ord from jsonb_array_elements(p_existing) with ordinality as items(item,ord) loop
      if v_pair.ord<=jsonb_array_length(v_result) then
        v_result:=jsonb_set(v_result,array[(v_pair.ord-1)::text],
          private.sge_backup_preserve_secrets(v_pair.item,v_result->((v_pair.ord-1)::integer)),true);
      end if;
    end loop;
    return v_result;
  end if;
  return p_incoming;
end;
$$;

revoke all on function private.sge_backup_restore_tables() from public,anon,authenticated;
revoke all on function private.sge_backup_schema_snapshot() from public,anon,authenticated;
revoke all on function private.sge_backup_contains_secret_keys(jsonb) from public,anon,authenticated;
revoke all on function private.sge_backup_preserve_secrets(jsonb,jsonb) from public,anon,authenticated;

create or replace function public.sge_backup_schema_snapshot()
returns jsonb
language sql stable security definer
set search_path=pg_catalog,private
as $$ select private.sge_backup_schema_snapshot(); $$;
revoke all on function public.sge_backup_schema_snapshot() from public,anon,authenticated;
grant execute on function public.sge_backup_schema_snapshot() to service_role;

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
  -- Limpar apenas processos de staging abandonados há mais de 24 horas.
  delete from public.sge_backup_restore_jobs
   where status='staging' and created_at<now()-interval '24 hours';
  insert into public.sge_backup_restore_jobs(requested_by,manifest)
  values(auth.uid(),p_manifest) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'status','staging');
end;
$$;

create or replace function public.sge_backup_restore_stage(
  p_restore_id uuid,p_table text,p_chunk_index integer,p_rows jsonb
)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
declare v_job public.sge_backup_restore_jobs%rowtype; v_count integer;
begin
  if auth.uid() is null or not private.is_admin_vip() then raise exception 'Apenas o Administrador VIP pode preparar o restauro.'; end if;
  if p_table is null or not (p_table=any(private.sge_backup_restore_tables()))
     or p_chunk_index is null or p_chunk_index<0
     or p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>500 then
    raise exception 'Bloco de restauro inválido (máximo 500 registos).';
  end if;
  if exists(select 1 from jsonb_array_elements(p_rows) as items(row_value) where jsonb_typeof(row_value)<>'object'
      or private.sge_backup_contains_secret_keys(row_value)) then
    raise exception 'O bloco contém registos inválidos ou campos de credenciais/segredos.';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_rows) as items(row_value)
    where exists(
      select 1 from pg_index idx
      cross join lateral unnest(idx.indkey) with ordinality keycols(attnum,ord)
      join pg_attribute att on att.attrelid=idx.indrelid and att.attnum=keycols.attnum
      where idx.indrelid=to_regclass('public.'||p_table) and idx.indisprimary
        and nullif(items.row_value->>att.attname::text,'') is null
    )
  ) then
    raise exception 'O bloco contém um registo sem todas as colunas da chave primária.';
  end if;
  select * into v_job from public.sge_backup_restore_jobs
  where id=p_restore_id and requested_by=auth.uid() and status='staging' for update;
  if not found or not exists(select 1 from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item)
    where item->>'name'=p_table) then raise exception 'Processo ou tabela não autorizados neste restauro.'; end if;
  v_count:=jsonb_array_length(p_rows);
  insert into public.sge_backup_restore_chunks(restore_id,table_name,chunk_index,rows_data,row_count)
  values(p_restore_id,p_table,p_chunk_index,p_rows,v_count)
  on conflict(restore_id,table_name,chunk_index) do update
    set rows_data=excluded.rows_data,row_count=excluded.row_count,staged_at=now();
  return jsonb_build_object('table',p_table,'chunk_index',p_chunk_index,'rows',v_count);
end;
$$;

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
  if auth.uid() is null or not private.is_admin_vip() then raise exception 'Apenas o Administrador VIP pode diagnosticar o restauro.'; end if;
  select * into v_job from public.sge_backup_restore_jobs
    where id=p_restore_id and requested_by=auth.uid() and status='staging';
  if not found then raise exception 'Processo de restauro inexistente ou encerrado.'; end if;
  v_source:=v_job.manifest->'schema_snapshot';
  v_target:=private.sge_backup_schema_snapshot();
  if v_target->'critical_functions' is distinct from v_source->'critical_functions' then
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
       or v_dst_table->'policies' is distinct from v_src_table->'policies' then
      v_issue:=v_issue||jsonb_build_array(jsonb_build_object('code','rls_policy_mismatch','table',v_name));
    end if;
    if v_dst_table->'triggers' is distinct from v_src_table->'triggers' then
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
$$;

create or replace function public.sge_backup_restore_status(p_restore_id uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
declare v_job public.sge_backup_restore_jobs%rowtype;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode consultar o estado do restauro.';
  end if;
  select * into v_job from public.sge_backup_restore_jobs
   where id=p_restore_id and requested_by=auth.uid();
  if not found then raise exception 'Processo de restauro não encontrado.'; end if;
  return jsonb_build_object('restore_id',v_job.id,'status',v_job.status,
    'result',v_job.result,'diagnostic',v_job.diagnostic,'completed_at',v_job.completed_at);
end;
$$;

create or replace function public.sge_backup_restore_abort(p_restore_id uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode cancelar a preparação do restauro.';
  end if;
  update public.sge_backup_restore_jobs set status='aborted',completed_at=now(),
    result=jsonb_build_object('status','aborted','business_data_applied',false)
  where id=p_restore_id and requested_by=auth.uid() and status='staging';
  if not found then raise exception 'Processo inexistente ou já encerrado.'; end if;
  delete from public.sge_backup_restore_chunks where restore_id=p_restore_id;
  return jsonb_build_object('restore_id',p_restore_id,'status','aborted','business_data_applied',false);
end;
$$;

create or replace function public.sge_backup_restore_commit(p_restore_id uuid)
returns jsonb
language plpgsql security definer
set search_path=pg_catalog
as $$
declare
  v_job public.sge_backup_restore_jobs%rowtype;
  v_diag jsonb; v_pending text[]; v_done text[]:=array[]::text[];
  v_table text; v_candidate text; v_cols text; v_select text; v_pk text; v_updates text;
  v_sql text; v_rows jsonb; v_count bigint; v_total bigint:=0;
  v_note_batch jsonb; v_note_result jsonb; v_identity_clause text;
  v_sequence text; v_sequence_last bigint; v_sequence_called boolean; v_max_audit_id bigint;
  v_pkcols text[]; v_insertcols text[]; v_updatecols text[];
begin
  if auth.uid() is null or not private.is_admin_vip() then raise exception 'Apenas o Administrador VIP pode confirmar o restauro integral.'; end if;
  select * into v_job from public.sge_backup_restore_jobs
    where id=p_restore_id and requested_by=auth.uid() and status='staging' for update;
  if not found then raise exception 'Processo de restauro inexistente ou já concluído.'; end if;
  v_diag:=public.sge_backup_restore_diagnose(p_restore_id);
  if coalesce((v_diag->>'compatible')::boolean,false) is not true then
    raise exception 'Restauro bloqueado pelo diagnóstico: %',v_diag->'issues';
  end if;
  v_pending:=array(select item->>'name' from jsonb_array_elements(v_job.manifest->'remote_tables') as items(item)
    where item->>'name'=any(private.sge_backup_restore_tables()));
  -- Ordenação topológica: pais antes dos filhos; ciclos FK bloqueiam antes de qualquer escrita.
  while cardinality(v_pending)>0 loop
    v_candidate:=null;
    foreach v_table in array v_pending loop
      if not exists(
        select 1 from pg_constraint fk
        join pg_class src on src.oid=fk.conrelid
        join pg_namespace sn on sn.oid=src.relnamespace
        join pg_class dst on dst.oid=fk.confrelid
        join pg_namespace dn on dn.oid=dst.relnamespace
        where fk.contype='f' and sn.nspname='public' and src.relname=v_table
          and dn.nspname='public' and dst.relname=any(v_pending) and dst.relname<>v_table
      ) and (v_table<>'notas' or ('alunos'=any(v_done) and 'sge_log_control_rules'=any(v_done) and 'sge_log_automation_control'=any(v_done))) then v_candidate:=v_table; exit; end if;
    end loop;
    if v_candidate is null then raise exception 'Dependências circulares entre tabelas impedem o restauro seguro: %',v_pending; end if;
    v_table:=v_candidate;
    select coalesce(array_agg(att.attname::text order by k.ord),'{}') into v_pkcols
      from pg_index i cross join lateral unnest(i.indkey) with ordinality k(attnum,ord)
      join pg_attribute att on att.attrelid=i.indrelid and att.attnum=k.attnum
      where i.indrelid=to_regclass('public.'||v_table) and i.indisprimary;
    if cardinality(v_pkcols)=0 then raise exception 'Tabela sem chave primária: %',v_table; end if;
    select array_agg(c.column_name order by c.ordinal_position) into v_insertcols
      from information_schema.columns c
      where c.table_schema='public' and c.table_name=v_table
        and c.is_generated='NEVER'
        and c.column_name !~* '(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)'
        and not (v_table='profiles' and c.column_name in ('role','status'));
    select array_agg(x) into v_updatecols from unnest(v_insertcols) x
      where not (x=any(v_pkcols)) and not (v_table='profiles' and x in ('role','status','email'));
    v_cols:=array_to_string(array(select format('%I',x) from unnest(v_insertcols) x),' ,');
    v_pk:=array_to_string(array(select format('%I',x) from unnest(v_pkcols) x),',');
    v_select:='';
    select string_agg(
      case
        when v_table='profiles' and c.column_name='email'
          then 'coalesce(existing.email,au.email) as email'
        when c.data_type='jsonb'
          then format('private.sge_backup_preserve_secrets(existing.%1$I,r.%1$I) as %1$I',c.column_name)
        else format('r.%1$I',c.column_name)
      end,', ' order by c.ordinal_position)
      into v_select
      from information_schema.columns c
      where c.table_schema='public' and c.table_name=v_table and c.column_name=any(v_insertcols);
    select coalesce(jsonb_agg(r order by c.chunk_index, x.ord),'[]'::jsonb) into v_rows
      from public.sge_backup_restore_chunks c
      cross join lateral jsonb_array_elements(c.rows_data) with ordinality x(r,ord)
      where c.restore_id=p_restore_id and c.table_name=v_table;
    if v_table='notas' then
      -- Notas passam pela RPC de campos, para manter validação, autoria e auditoria existentes.
      for v_note_batch in
        select jsonb_agg(payload order by note_id)
        from (
          select note_id,payload,floor((row_number() over(order by note_id)-1)/200)::integer as batch_no
          from (
            select row_value->>'id' as note_id,
              jsonb_build_object(
                'id',row_value->>'id',
                'alunoId',row_value->'data'->>'alunoId',
                'disciplina',row_value->'data'->>'disciplina',
                'anoLectivo',row_value->'data'->>'anoLectivo',
                'fields',field_data.fields,
                'expected',(
                  select jsonb_object_agg(keys.key,coalesce(existing.data->keys.key,'null'::jsonb))
                  from jsonb_object_keys(field_data.fields) as keys(key)
                ),
                'updatedByName','Restauro integral SGE'
              ) as payload
            from jsonb_array_elements(v_rows) as staged(row_value)
            left join public.notas existing on existing.id=row_value->>'id'
            cross join lateral (
              select coalesce(jsonb_object_agg(k.key,row_value->'data'->k.key),'{}'::jsonb) as fields
              from unnest(array['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec']) k(key)
              where row_value->'data' ? k.key
                and (existing.id is null
                  or coalesce(existing.data->k.key,'null'::jsonb)
                     is distinct from coalesce(row_value->'data'->k.key,'null'::jsonb))
            ) field_data
            where field_data.fields<>'{}'::jsonb
          ) note_rows
        ) numbered
        group by batch_no
        order by batch_no
      loop
        v_note_result:=public.sge_sync_note_fields(v_note_batch);
        if jsonb_array_length(v_note_result)<>jsonb_array_length(v_note_batch)
           or exists(select 1 from jsonb_array_elements(v_note_result) as results(result)
             where result->>'status' not in ('updated','inserted')) then
          raise exception 'A RPC segura de notas rejeitou o lote de restauro: %',v_note_result;
        end if;
        v_total:=v_total+jsonb_array_length(v_note_batch);
      end loop;
      v_done:=array_append(v_done,v_table);
      v_pending:=array_remove(v_pending,v_table);
      continue;
    end if;
    if v_table in ('historico','academic_history_audit_log','academic_year_audit_log','academic_history_import_row_archive','academic_year_transitions','sge_log_control_audit') then
      v_updatecols:='{}'::text[];
    end if;
    if cardinality(v_updatecols)>0 then
      v_updates:=array_to_string(array(select format('%1$I=excluded.%1$I',x) from unnest(v_updatecols) x),',');
    else v_updates:='';
    end if;
    select case when exists(select 1 from information_schema.columns
      where table_schema='public' and table_name=v_table and is_identity='YES')
      then ' overriding system value' else '' end into v_identity_clause;
    v_sql:=format('insert into public.%1$I (%2$s)%7$s select %3$s from jsonb_populate_recordset(null::public.%1$I,$1) r left join public.%1$I existing on %4$s %8$s on conflict (%5$s) %6$s',
      v_table,v_cols,v_select,
      (select string_agg(format('existing.%1$I=r.%1$I',x),' and ') from unnest(v_pkcols) x),
      v_pk,
      case when v_updates<>'' then 'do update set '||v_updates else 'do nothing' end,
      v_identity_clause,
      case when v_table='profiles' then 'left join auth.users au on au.id=r.id::uuid' else '' end);
    execute v_sql using v_rows;
    get diagnostics v_count=row_count;
    v_total:=v_total+v_count;
    v_done:=array_append(v_done,v_table);
    v_pending:=array_remove(v_pending,v_table);
  end loop;
  -- A tabela de auditoria usa identity ALWAYS: alinhar a sequência sem
  -- a fazer recuar relativamente ao valor já consumido no destino.
  v_sequence:=pg_get_serial_sequence('public.sge_log_control_audit','id');
  if v_sequence is not null then
    execute format('select last_value,is_called from %s',v_sequence) into v_sequence_last,v_sequence_called;
    select coalesce(max(id),0) into v_max_audit_id from public.sge_log_control_audit;
    perform setval(v_sequence::regclass,
      greatest(coalesce(v_sequence_last,1),coalesce(v_max_audit_id,0)),
      coalesce(v_sequence_called,false) or (coalesce(v_max_audit_id,0)>0 and coalesce(v_max_audit_id,0)>=coalesce(v_sequence_last,0)));
  end if;
  -- Os blocos só são mantidos enquanto o processo está em staging; após
  -- confirmação, libertar a cópia temporária na mesma transacção.
  delete from public.sge_backup_restore_chunks where restore_id=p_restore_id;
  update public.sge_backup_restore_jobs set status='committed',completed_at=now(),
    result=jsonb_build_object('tables',v_done,'affected_rows',v_total,'mode','upsert_without_deleting_unlisted_rows',
      'auth_users_created',0,'credentials_modified',false,'staging_chunks_deleted',true)
    where id=p_restore_id;
  return (select result||jsonb_build_object('status','committed','restore_id',id)
    from public.sge_backup_restore_jobs where id=p_restore_id);
end;
$$;

revoke all on function public.sge_backup_restore_begin(jsonb) from public,anon;
revoke all on function public.sge_backup_restore_stage(uuid,text,integer,jsonb) from public,anon;
revoke all on function public.sge_backup_restore_diagnose(uuid) from public,anon;
revoke all on function public.sge_backup_restore_status(uuid) from public,anon;
grant execute on function public.sge_backup_restore_status(uuid) to authenticated;
revoke all on function public.sge_backup_restore_abort(uuid) from public,anon;
grant execute on function public.sge_backup_restore_abort(uuid) to authenticated;
revoke all on function public.sge_backup_restore_commit(uuid) from public,anon;
grant execute on function public.sge_backup_restore_begin(jsonb) to authenticated;
grant execute on function public.sge_backup_restore_stage(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.sge_backup_restore_diagnose(uuid) to authenticated;
grant execute on function public.sge_backup_restore_commit(uuid) to authenticated;
