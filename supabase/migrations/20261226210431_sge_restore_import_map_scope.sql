-- Limita o remapeamento SHA-256 às cinco tabelas que contêm referências
-- à importação; evita reprocessar arrays JSONB grandes sem necessidade.
CREATE OR REPLACE FUNCTION public.sge_backup_restore_commit(p_restore_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_job public.sge_backup_restore_jobs%rowtype;
  v_diag jsonb; v_pending text[]; v_done text[]:=array[]::text[];
  v_table text; v_candidate text; v_cols text; v_select text; v_pk text; v_updates text;
  v_sql text; v_rows jsonb; v_count bigint; v_total bigint:=0;
  v_note_batch jsonb; v_note_result jsonb; v_identity_clause text;
  v_sequence text; v_sequence_last bigint; v_sequence_called boolean; v_max_audit_id bigint;
  v_pkcols text[]; v_insertcols text[]; v_updatecols text[];
  v_import_id_map jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not private.is_admin_vip() then raise exception 'Apenas o Administrador VIP pode confirmar o restauro integral.'; end if;
  select * into v_job from public.sge_backup_restore_jobs
    where id=p_restore_id and requested_by=auth.uid() and status='staging' for update;
  if not found then raise exception 'Processo de restauro inexistente ou já concluído.'; end if;
  v_diag:=public.sge_backup_restore_diagnose(p_restore_id);
  if coalesce((v_diag->>'compatible')::boolean,false) is not true then
    raise exception 'Restauro bloqueado pelo diagnóstico: %',v_diag->'issues';
  end if;
  -- Se o mesmo ficheiro já foi importado no destino, reutilizar o ID existente.
  -- Isto preserva a unicidade SHA-256 e permite restaurar as linhas e referências
  -- da importação original sem criar um segundo registo para o mesmo ficheiro.
  select coalesce(jsonb_object_agg(staged.row_value->>'id',existing.id::text),'{}'::jsonb)
    into v_import_id_map
  from public.sge_backup_restore_chunks c
  cross join lateral jsonb_array_elements(c.rows_data) as staged(row_value)
  join public.academic_history_imports existing
    on existing.file_sha256=staged.row_value->>'file_sha256'
   and existing.import_status not in ('failed','cancelled')
  where c.restore_id=p_restore_id
    and c.table_name='academic_history_imports'
    and existing.id::text is distinct from staged.row_value->>'id';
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
    if v_import_id_map <> '{}'::jsonb and v_table in ('academic_history_imports','academic_history_import_rows','academic_history_enrollments','academic_history_import_row_archive','academic_history_audit_log') then
      select coalesce(jsonb_agg(
        case
          when v_table='academic_history_imports' and v_import_id_map ? (row_value->>'id')
            then jsonb_set(row_value,'{id}',to_jsonb(v_import_id_map->>(row_value->>'id')),true)
          when v_table in ('academic_history_import_rows','academic_history_enrollments')
               and v_import_id_map ? (row_value->>'import_id')
            then jsonb_set(row_value,'{import_id}',to_jsonb(v_import_id_map->>(row_value->>'import_id')),true)
          when v_table='academic_history_import_row_archive'
               and v_import_id_map ? (row_value->>'source_import_id')
            then jsonb_set(row_value,'{source_import_id}',to_jsonb(v_import_id_map->>(row_value->>'source_import_id')),true)
          when v_table='academic_history_audit_log'
               and row_value->>'entity_type' in ('import','import_row_archive')
               and v_import_id_map ? (row_value->>'entity_id')
            then jsonb_set(row_value,'{entity_id}',to_jsonb(v_import_id_map->>(row_value->>'entity_id')),true)
          else row_value
        end order by ord
      ),'[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) with ordinality as items(row_value,ord);
    end if;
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
$function$
;
