CREATE OR REPLACE FUNCTION public.refresh_academic_history_import_pending_rows(p_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_row jsonb;
  v_name_cell text;
  v_identity_source text;
  v_expected_col text;
  v_updated integer := 0;
  v_inserted integer := 0;
  v_retired integer := 0;
  v_already_committed integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar importações.';
  end if;
  select * into v_import from public.academic_history_imports
   where id=p_import_id for update;
  if not found or v_import.import_status not in ('review','committed') then
    raise exception 'Importação inexistente ou num estado que não permite reconciliação.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas actualizadas têm de ser enviadas como uma lista.';
  end if;

  update public.academic_history_import_rows r
     set match_status='duplicate',
         reviewed_by=coalesce(r.reviewed_by,auth.uid()),
         reviewed_at=coalesce(r.reviewed_at,now()),
         review_note=coalesce(r.review_note,'') ||
           case when coalesce(r.review_note,'')='' then '' else ' ' end ||
           'Já gravado anteriormente; registo histórico preservado.'
   where r.import_id=p_import_id
     and exists(select 1 from public.academic_history_enrollments e where e.import_row_id=r.id);
  get diagnostics v_already_committed = row_count;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_name_cell := coalesce(v_row->'raw_student_data'->>'source_name_cell','');
    v_identity_source := coalesce(v_row->'raw_student_data'->>'identity_source','');
    v_expected_col := case when v_identity_source='Lista dos alunos' then 'D' else 'C' end;
    if coalesce(v_row->>'source_sheet','') <> 'Pauta Final'
       or coalesce((v_row->>'source_row')::integer,0) < 16
       or nullif(trim(v_row->>'source_full_name'),'') is null
       or v_name_cell !~ ('^' || v_expected_col || '[0-9]+$')
       or (v_row->>'source_row')::integer <> substring(v_name_cell from 2)::integer then
      raise exception 'Linha incompatível com a folha de identidade do modelo histórico (coluna C ou D, a partir da linha 16).';
    end if;

    update public.academic_history_import_rows r
       set source_full_name=v_row->>'source_full_name',
           source_name_normalized=nullif(v_row->>'source_name_normalized',''),
           raw_student_data=coalesce(v_row->'raw_student_data','{}'::jsonb),
           match_status='candidate',match_method='parser_refresh',
           proposed_student_id=null,match_score=null,
           reviewed_by=null,reviewed_at=null,review_note=null
     where r.import_id=p_import_id and r.source_sheet=v_row->>'source_sheet'
       and r.source_row=(v_row->>'source_row')::integer
       and not exists(select 1 from public.academic_history_enrollments e where e.import_row_id=r.id)
       and (
         r.match_status in ('candidate','pending')
         or (r.match_status='rejected'
             and coalesce(r.raw_student_data->>'source_name_cell','') !~ '^[CD][0-9]+$')
       );
    if found then v_updated:=v_updated+1;
    elsif not exists(
      select 1 from public.academic_history_import_rows r
       where r.import_id=p_import_id and r.source_sheet=v_row->>'source_sheet'
         and r.source_row=(v_row->>'source_row')::integer
    ) then
      insert into public.academic_history_import_rows(
       import_id,source_sheet,source_row,source_full_name,source_name_normalized,
       raw_student_data,match_status,match_method
      ) values (
       p_import_id,v_row->>'source_sheet',(v_row->>'source_row')::integer,
       v_row->>'source_full_name',nullif(v_row->>'source_name_normalized',''),
       coalesce(v_row->'raw_student_data','{}'::jsonb),'candidate','parser_refresh'
      );
      v_inserted:=v_inserted+1;
    end if;
  end loop;

  update public.academic_history_import_rows r
     set match_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),
         review_note='Linha retirada da revisão após correcção do leitor: não corresponde a um nome válido na coluna de identidade.'
   where r.import_id=p_import_id and r.match_status in ('candidate','pending')
     and not exists (
       select 1 from jsonb_array_elements(p_rows) x
       where x->>'source_sheet'=r.source_sheet
         and (x->>'source_row')::integer=r.source_row
     );
  get diagnostics v_retired = row_count;

  update public.academic_history_imports
     set import_status='review',
         total_rows=(select count(*) from public.academic_history_import_rows where import_id=p_import_id),
         parser_version='academic-history-ui/1.6.0-fixed-2025-headers',
         committed_at=null,committed_by=null,updated_at=now()
   where id=p_import_id;
  return jsonb_build_object(
    'updated_rows',v_updated,'inserted_rows',v_inserted,
    'retired_invalid_rows',v_retired,'already_committed_rows',v_already_committed
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.register_academic_year_archive(p_closure_id uuid, p_storage_path text, p_file_name text, p_sha256 text, p_file_size_bytes bigint, p_manifest jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure public.academic_year_closures%rowtype;
  v_existing public.academic_year_archives%rowtype;
  v_archive_id uuid;
  v_object_size bigint;
  v_pending_identities integer;
  v_unlinked_results integer;
  v_pending_transitions integer;
  v_unresolved_results integer;
  v_missing_current_history integer;
  v_missing_next_enrollments integer;
  v_excluded_next_enrollments integer;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode registar o arquivo anual.';
  end if;

  if p_closure_id is null
     or p_storage_path is null
     or p_storage_path not like 'closures/' || p_closure_id::text || '/%'
     or nullif(trim(p_file_name),'') is null
     or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > 104857600
     or coalesce(jsonb_typeof(p_manifest),'') <> 'object'
     or p_manifest->>'closure_id' is distinct from p_closure_id::text
     or jsonb_typeof(p_manifest->'files') is distinct from 'array'
     or nullif(p_manifest->>'schema_version','') is null then
    raise exception 'Metadados do arquivo inválidos ou fora dos limites permitidos.';
  end if;

  -- Bloqueia primeiro a versão anual para serializar tentativas concorrentes.
  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then
    raise exception 'Processo anual não encontrado.';
  end if;

  select * into v_existing
  from public.academic_year_archives
  where closure_id=p_closure_id and archive_status='verified'
  for update;

  if found then
    if v_existing.sha256=p_sha256 and v_existing.storage_path=p_storage_path then
      return jsonb_build_object(
        'archive_id',v_existing.id,'archive_status','verified',
        'sha256',v_existing.sha256,'idempotent',true
      );
    end if;
    raise exception 'Esta versão do Ano Lectivo já tem um arquivo verificado. Reabra o processo para criar uma nova versão.';
  end if;

  if v_closure.status <> 'transition_ready' then
    raise exception 'A transição e a materialização histórica têm de estar concluídas antes do arquivo final.';
  end if;
  if p_manifest->>'school_year' is distinct from v_closure.school_year
     or p_manifest->>'next_school_year' is distinct from v_closure.next_school_year then
    raise exception 'O manifesto não corresponde ao Ano Lectivo desta versão.';
  end if;

  select count(*) into v_pending_identities
  from public.academic_year_identity_reviews
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unlinked_results
  from public.academic_year_results
  where closure_id=p_closure_id and identity_status not in ('linked','created_new');

  select count(*) into v_pending_transitions
  from public.academic_year_transitions
  where closure_id=p_closure_id and review_status='pending';

  select count(*) into v_unresolved_results
  from public.academic_year_results
  where closure_id=p_closure_id and final_status='por_apurar';

  if v_pending_identities>0 or v_unlinked_results>0
     or v_pending_transitions>0 or v_unresolved_results>0 then
    raise exception 'Arquivo bloqueado: identidades pendentes %, resultados sem identidade %, revisões administrativas pendentes %, resultados por apurar %.',
      v_pending_identities,v_unlinked_results,v_pending_transitions,v_unresolved_results;
  end if;

  select count(*) into v_missing_current_history
  from public.academic_year_results r
  where r.closure_id=p_closure_id
    and not exists (
      select 1 from public.academic_history_enrollments e
      where e.academic_student_id=r.academic_student_id
        and e.school_year=v_closure.school_year
        and e.class_code=r.class_code
        and e.source_record_key='academic-year-closure:'||p_closure_id::text||':'||r.current_student_id
    );

  select count(*) into v_missing_next_enrollments
  from public.academic_year_transitions t
  join public.academic_year_results r
    on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
  where t.closure_id=p_closure_id
    and t.transition_type in ('promote','repeat')
    and (
      t.new_student_id is null
      or not exists (
        select 1 from public.alunos a
        where a.id=t.new_student_id
          and a.data->>'anoLectivo'=v_closure.next_school_year
          and a.data->>'classe'=t.to_class
      )
      or not exists (
        select 1 from public.academic_history_student_links l
        where l.academic_student_id=r.academic_student_id
          and l.current_student_id=t.new_student_id
          and l.current_school_year=v_closure.next_school_year
      )
      or not exists (
        select 1 from public.academic_history_enrollments e
        where e.academic_student_id=r.academic_student_id
          and e.school_year=v_closure.next_school_year
          and e.class_code=t.to_class
      )
    );

  select count(*) into v_excluded_next_enrollments
  from public.academic_year_transitions t
  join public.academic_year_results r
    on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
  where t.closure_id=p_closure_id
    and t.transition_type not in ('promote','repeat')
    and (
      t.new_student_id is not null
      or exists (
        select 1 from public.academic_history_student_links l
        where l.academic_student_id=r.academic_student_id
          and l.current_school_year=v_closure.next_school_year
      )
      or exists (
        select 1 from public.academic_history_enrollments e
        where e.academic_student_id=r.academic_student_id
          and e.school_year=v_closure.next_school_year
      )
      or exists (
        select 1 from public.alunos current_row
        join public.alunos next_row
          on next_row.data->>'masterId'=current_row.data->>'masterId'
         and next_row.data->>'anoLectivo'=v_closure.next_school_year
        where current_row.id=r.current_student_id
          and nullif(current_row.data->>'masterId','') is not null
      )
    );

  if v_missing_current_history>0 or v_missing_next_enrollments>0 or v_excluded_next_enrollments>0 then
    raise exception 'Arquivo bloqueado: matrículas históricas em falta %, novas matrículas incompletas %, destinos excluídos com matrícula indevida %.',
      v_missing_current_history,v_missing_next_enrollments,v_excluded_next_enrollments;
  end if;

  select nullif(o.metadata->>'size','')::bigint
    into v_object_size
    from storage.objects o
   where o.bucket_id='academic-year-archives'
     and o.name=p_storage_path;

  if not found or v_object_size is distinct from p_file_size_bytes then
    raise exception 'O ficheiro não existe no bucket privado ou o tamanho não corresponde ao arquivo verificado.';
  end if;

  insert into public.academic_year_archives (
    closure_id,storage_bucket,storage_path,file_name,sha256,file_size_bytes,
    manifest,archive_status,uploaded_by,verified_at
  ) values (
    p_closure_id,'academic-year-archives',p_storage_path,p_file_name,p_sha256,
    p_file_size_bytes,p_manifest,'verified',auth.uid(),now()
  ) returning id into v_archive_id;

  update public.academic_year_closures
     set status='archived',archived_at=now(),updated_at=now(),updated_by=auth.uid()
   where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_archive',v_archive_id::text,'archive_uploaded_verified',
    jsonb_build_object(
      'storage_path',p_storage_path,'sha256',p_sha256,
      'file_size_bytes',p_file_size_bytes,'manifest',p_manifest
    ),
    'Arquivo integral enviado para Storage privado e verificado por SHA-256 após download.',auth.uid()
  );

  return jsonb_build_object(
    'archive_id',v_archive_id,'archive_status','verified',
    'sha256',p_sha256,'file_size_bytes',p_file_size_bytes,'idempotent',false
  );
end;
$function$;
