create or replace function private.sge_backup_restore_tables()
returns text[]
language sql immutable
set search_path=pg_catalog
as $$
  select array[
    'academic_history_audit_log',
    'academic_history_curricula',
    'academic_history_curriculum_disciplines',
    'academic_history_enrollments',
    'academic_history_grades',
    'academic_history_import_row_archive',
    'academic_history_import_rows',
    'academic_history_imports',
    'academic_history_student_links',
    'academic_history_students',
    'academic_year_archives',
    'academic_year_audit_log',
    'academic_year_closures',
    'academic_year_identity_reviews',
    'academic_year_results',
    'academic_year_restore_runs',
    'academic_year_test_snapshots',
    'academic_year_transitions',
    'alunos',
    'certificado_medias_ciclo',
    'cfg',
    'chat_comunicados',
    'comunicados_store',
    'config',
    'conversas_privadas',
    'estatisticas_escolares',
    'historico',
    'msgs_conversas',
    'notas',
    'operational_academic_years',
    'operational_year_import_batches',
    'operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches',
    'operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews',
    'profiles',
    'school_settings',
    'sge_data_transfer_audit',
    'sge_database_audit_log',
    'sge_log_automation_control',
    'sge_log_control_audit',
    'sge_log_control_rules',
    'sge_sync_changes',
    'teacher_permissions',
    'teachers',
    'typing_indicators',
    'users'
  ]::text[];
$$;

create or replace function private.sge_backup_align_identity_sequence()
returns trigger
language plpgsql security definer
set search_path=pg_catalog
as $$
declare
  v_sequence text;
  v_max_value bigint;
  v_last_value bigint;
  v_is_called boolean;
  v_column text := TG_ARGV[0];
begin
  if current_setting('sge.backup_restore_sequence_align',true) is distinct from 'on' then return null; end if;
  v_sequence:=pg_get_serial_sequence(format('%I.%I',TG_TABLE_SCHEMA,TG_TABLE_NAME),v_column);
  if v_sequence is null then return null; end if;
  execute format('select coalesce(max(%I),0) from %I.%I',v_column,TG_TABLE_SCHEMA,TG_TABLE_NAME)
    into v_max_value;
  execute format('select last_value,is_called from %s',v_sequence)
    into v_last_value,v_is_called;
  if v_max_value>0 and (not v_is_called or v_max_value>v_last_value) then
    perform setval(v_sequence::regclass,v_max_value,true);
  end if;
  return null;
end;
$$;

revoke all on function private.sge_backup_align_identity_sequence() from public,anon,authenticated;

drop trigger if exists sge_backup_align_identity_sequence on public.sge_data_transfer_audit;
create trigger sge_backup_align_identity_sequence
after insert or update on public.sge_data_transfer_audit
for each statement execute function private.sge_backup_align_identity_sequence('id');

drop trigger if exists sge_backup_align_identity_sequence on public.sge_database_audit_log;
create trigger sge_backup_align_identity_sequence
after insert or update on public.sge_database_audit_log
for each statement execute function private.sge_backup_align_identity_sequence('id');

drop trigger if exists sge_backup_align_identity_sequence on public.sge_sync_changes;
create trigger sge_backup_align_identity_sequence
after insert or update on public.sge_sync_changes
for each statement execute function private.sge_backup_align_identity_sequence('seq');


create or replace function private.sge_backup_restore_apply_chunk(
  p_restore_id uuid,
  p_table text,
  p_chunk_index integer,
  p_import_id_map jsonb
)
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_rows jsonb;
  v_pkcols text[];
  v_insertcols text[];
  v_updatecols text[];
  v_cols text;
  v_pk text;
  v_updates text;
  v_select text;
  v_sql text;
  v_identity_clause text;
  v_count bigint:=0;
  v_note_batch jsonb;
  v_note_result jsonb;
begin
  if p_table is null or not (p_table=any(private.sge_backup_restore_tables())) then
    raise exception 'Tabela não autorizada para restauro: %',p_table;
  end if;

  select rows_data into v_rows
  from public.sge_backup_restore_chunks
  where restore_id=p_restore_id and table_name=p_table
    and chunk_index=p_chunk_index and applied_at is null
  for update;

  if not found then
    raise exception 'Bloco de restauro inexistente ou já aplicado: %.%',p_table,p_chunk_index;
  end if;

  if coalesce(p_import_id_map,'{}'::jsonb)<>'{}'::jsonb
     and p_table in ('academic_history_imports','academic_history_import_rows',
                     'academic_history_enrollments','academic_history_import_row_archive',
                     'academic_history_audit_log') then
    select coalesce(jsonb_agg(
      case
        when p_table='academic_history_imports' and p_import_id_map ? (row_value->>'id')
          then jsonb_set(row_value,'{id}',to_jsonb(p_import_id_map->>(row_value->>'id')),true)
        when p_table in ('academic_history_import_rows','academic_history_enrollments')
             and p_import_id_map ? (row_value->>'import_id')
          then jsonb_set(row_value,'{import_id}',to_jsonb(p_import_id_map->>(row_value->>'import_id')),true)
        when p_table='academic_history_import_row_archive'
             and p_import_id_map ? (row_value->>'source_import_id')
          then jsonb_set(row_value,'{source_import_id}',to_jsonb(p_import_id_map->>(row_value->>'source_import_id')),true)
        when p_table='academic_history_audit_log'
             and row_value->>'entity_type' in ('import','import_row_archive')
             and p_import_id_map ? (row_value->>'entity_id')
          then jsonb_set(row_value,'{entity_id}',to_jsonb(p_import_id_map->>(row_value->>'entity_id')),true)
        else row_value
      end order by ord
    ),'[]'::jsonb) into v_rows
    from jsonb_array_elements(v_rows) with ordinality as items(row_value,ord);
  end if;

  if p_table='notas' then
    for v_note_batch in
      select jsonb_agg(payload order by note_id)
      from (
        select note_id,payload,
          floor((row_number() over(order by note_id)-1)/200)::integer as batch_no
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
      v_count:=v_count+jsonb_array_length(v_note_batch);
    end loop;
  else
    select coalesce(array_agg(att.attname::text order by k.ord),'{}')
      into v_pkcols
    from pg_index i
    cross join lateral unnest(i.indkey) with ordinality k(attnum,ord)
    join pg_attribute att on att.attrelid=i.indrelid and att.attnum=k.attnum
    where i.indrelid=to_regclass(format('public.%I',p_table)) and i.indisprimary;

    if cardinality(v_pkcols)=0 then
      raise exception 'Tabela sem chave primária: %',p_table;
    end if;

    select array_agg(c.column_name order by c.ordinal_position)
      into v_insertcols
    from information_schema.columns c
    where c.table_schema='public' and c.table_name=p_table
      and c.is_generated='NEVER'
      and c.column_name !~* '(password|passwd|pwd|senha|hash|verifier|credential|secret|access.?token|refresh.?token|service.?role.?key|anon.?key|api.?key|private.?key|jwt|session|token)'
      and not (p_table='profiles' and c.column_name in ('role','status'));

    select array_agg(x) into v_updatecols
    from unnest(v_insertcols) x
    where not (x=any(v_pkcols))
      and not (p_table='profiles' and x in ('role','status','email'));

    v_cols:=array_to_string(array(select format('%I',x) from unnest(v_insertcols) x),' ,');
    v_pk:=array_to_string(array(select format('%I',x) from unnest(v_pkcols) x),',');

    select string_agg(
      case
        when p_table='profiles' and c.column_name='email'
          then 'coalesce(existing.email,au.email) as email'
        when c.data_type='jsonb'
          then format('private.sge_backup_preserve_secrets(existing.%1$I,r.%1$I) as %1$I',c.column_name)
        else format('r.%1$I',c.column_name)
      end,', ' order by c.ordinal_position)
      into v_select
    from information_schema.columns c
    where c.table_schema='public' and c.table_name=p_table
      and c.column_name=any(v_insertcols);

    if p_table in ('historico','academic_history_audit_log','academic_year_audit_log',
                   'academic_history_import_row_archive','academic_year_transitions',
                   'academic_year_restore_runs','sge_data_transfer_audit',
                   'sge_database_audit_log','sge_sync_changes','sge_log_control_audit') then
      v_updatecols:='{}'::text[];
    end if;

    if cardinality(v_updatecols)>0 then
      v_updates:=array_to_string(array(
        select format('%1$I=excluded.%1$I',x) from unnest(v_updatecols) x
      ),',');
    else
      v_updates:='';
    end if;

    select case when exists(
      select 1 from information_schema.columns
      where table_schema='public' and table_name=p_table and is_identity='YES'
    ) then ' overriding system value' else '' end
    into v_identity_clause;

    v_sql:=format(
      'insert into public.%1$I (%2$s)%7$s select %3$s from jsonb_populate_recordset(null::public.%1$I,$1) r left join public.%1$I existing on %4$s %8$s on conflict (%5$s) %6$s',
      p_table,v_cols,v_select,
      (select string_agg(format('existing.%1$I=r.%1$I',x),' and ') from unnest(v_pkcols) x),
      v_pk,
      case when v_updates<>'' then 'do update set '||v_updates else 'do nothing' end,
      v_identity_clause,
      case when p_table='profiles' then 'left join auth.users au on au.id=r.id::uuid' else '' end
    );

    if p_table in ('sge_data_transfer_audit','sge_database_audit_log','sge_sync_changes') then
      perform set_config('sge.backup_restore_sequence_align','on',true);
    end if;
    execute v_sql using v_rows;
    get diagnostics v_count=row_count;
    if p_table in ('sge_data_transfer_audit','sge_database_audit_log','sge_sync_changes') then
      perform set_config('sge.backup_restore_sequence_align','off',true);
    end if;
  end if;

  update public.sge_backup_restore_chunks
  set applied_at=now(),applied_rows=v_count
  where restore_id=p_restore_id and table_name=p_table
    and chunk_index=p_chunk_index and applied_at is null;

  if not found then
    raise exception 'Não foi possível registar a aplicação do bloco %.%',p_table,p_chunk_index;
  end if;

  return v_count;
end;
$function$;

revoke all on function private.sge_backup_restore_apply_chunk(uuid,text,integer,jsonb)
  from public,anon,authenticated,service_role;

