-- Arquivos anuais ZIP exclusivamente locais. Registos antigos no Storage mantêm-se intactos.
alter table public.academic_year_archives alter column storage_bucket drop not null;
alter table public.academic_year_archives alter column storage_bucket drop default;
alter table public.academic_year_archives alter column storage_path drop not null;
alter table public.academic_year_restore_runs alter column backup_storage_path drop not null;
alter table public.academic_year_restore_runs alter column source_storage_path drop not null;

-- Impedir que clientes antigos ou chamadas directas continuem a criar backups remotos.
-- As políticas de leitura permanecem activas para descarregar arquivos históricos.
revoke all on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) from public,anon,authenticated;
drop policy if exists academic_year_archives_storage_admin_insert on storage.objects;
drop policy if exists academic_year_archives_storage_admin_update on storage.objects;
create or replace function public.register_academic_year_archive_local(
  p_closure_id uuid,
  p_file_name text,
  p_sha256 text,
  p_file_size_bytes bigint,
  p_manifest jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
     or nullif(trim(p_file_name),'') is null
     or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
     or p_file_size_bytes is null
     or p_file_size_bytes <= 0
     or p_file_size_bytes > 104857600
     or coalesce(jsonb_typeof(p_manifest),'') <> 'object'
     or p_manifest->>'closure_id' is distinct from p_closure_id::text
     or jsonb_typeof(p_manifest->'files') is distinct from 'array'
     or p_manifest->>'schema_version' is distinct from '1.1.0'
     or jsonb_array_length(case when jsonb_typeof(p_manifest->'files')='array' then p_manifest->'files' else '[]'::jsonb end)<>38 then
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
    if v_existing.sha256=p_sha256 then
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

  insert into public.academic_year_archives (
    closure_id,file_name,sha256,file_size_bytes,
    manifest,archive_status,uploaded_by,verified_at
  ) values (
    p_closure_id,p_file_name,p_sha256,
    p_file_size_bytes,p_manifest,'verified',auth.uid(),now()
  ) returning id into v_archive_id;

  update public.academic_year_closures
     set status='archived',archived_at=now(),updated_at=now(),updated_by=auth.uid()
   where id=p_closure_id;

  insert into public.academic_year_audit_log (
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_archive',v_archive_id::text,'archive_local_zip_verified',
    jsonb_build_object(
      'storage_mode','local_zip','sha256',p_sha256,
      'file_size_bytes',p_file_size_bytes,'manifest',p_manifest
    ),
    'Arquivo integral ZIP local validado por SHA-256 e registado sem armazenamento do ficheiro no servidor.',auth.uid()
  );

  return jsonb_build_object(
    'archive_id',v_archive_id,'archive_status','verified',
    'sha256',p_sha256,'file_size_bytes',p_file_size_bytes,'idempotent',false
  );
end;
$$;
revoke all on function public.register_academic_year_archive_local(uuid,text,text,bigint,jsonb) from public,anon;
grant execute on function public.register_academic_year_archive_local(uuid,text,text,bigint,jsonb) to authenticated;
create or replace function public.begin_academic_year_restore_local(
  p_archive_id uuid,
  p_backup_sha256 text,
  p_backup_file_size_bytes bigint,
  p_backup_manifest jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, storage, pg_temp
as $function$
declare
  v_archive public.academic_year_archives%rowtype;
  v_closure public.academic_year_closures%rowtype;
  v_size bigint;
  v_id uuid;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o administrador pode restaurar um Ano Lectivo.';
  end if;
  if p_archive_id is null or p_backup_sha256 is null or p_backup_sha256 !~ '^[0-9a-f]{64}$'
     or p_backup_file_size_bytes is null or p_backup_file_size_bytes <= 0
     or p_backup_file_size_bytes > 104857600
     or p_backup_manifest->>'kind' is distinct from 'pre_restore_snapshot'
     or p_backup_manifest->>'schema_version' is distinct from '1.1.0'
     or jsonb_typeof(p_backup_manifest->'files') is distinct from 'array' then
    raise exception 'Metadados da salvaguarda preventiva inválidos.';
  end if;

  select * into v_archive
  from public.academic_year_archives
  where id=p_archive_id and archive_status='verified'
  for share;
  if not found or coalesce(v_archive.is_test_archive,false) then
    raise exception 'Arquivo anual final não encontrado, não verificado ou marcado como teste.';
  end if;

  select * into v_closure from public.academic_year_closures
  where id=v_archive.closure_id for share;
  if not found or v_closure.school_year is distinct from v_archive.manifest->>'school_year'
     or v_archive.manifest->>'schema_version' is distinct from '1.1.0' then
    raise exception 'O arquivo não corresponde a um processo anual compatível.';
  end if;
  if p_backup_manifest->>'closure_id' is distinct from v_archive.closure_id::text
     or p_backup_manifest->>'school_year' is distinct from v_archive.manifest->>'school_year'
     or jsonb_array_length(p_backup_manifest->'files')<>34 then
    raise exception 'A salvaguarda preventiva não corresponde ao arquivo anual seleccionado.';
  end if;

  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_sha256,
    backup_file_size_bytes,backup_manifest,requested_by
  ) values (
    p_archive_id,v_archive.closure_id,v_closure.school_year,
    p_backup_sha256,p_backup_file_size_bytes,p_backup_manifest,auth.uid()
  ) returning id into v_id;

  return jsonb_build_object('restore_id',v_id,'school_year',v_closure.school_year,'status','staging');
end;
$function$;

revoke all on function public.begin_academic_year_restore_local(uuid,text,bigint,jsonb) from public,anon;
grant execute on function public.begin_academic_year_restore_local(uuid,text,bigint,jsonb) to authenticated;
create or replace function public.commit_academic_year_restore_local(p_restore_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private, storage, pg_temp
as $function$
declare
  v_run public.academic_year_restore_runs%rowtype;
  v_archive public.academic_year_archives%rowtype;
  v_manifest jsonb;
  v_entry jsonb;
  v_rows jsonb;
  v_total bigint:=0;
  v_applied bigint:=0;
  v_path text;
  v_table text;
  v_closure_id uuid;
  v_next_year text;
  v_batch_ids text[];
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o administrador pode concluir a restauração.';
  end if;
  select * into v_run from public.academic_year_restore_runs
  where id=p_restore_id and requested_by=auth.uid()
    and source_kind='annual_archive' for update;
  if not found or v_run.restore_status <> 'staging' then
    raise exception 'Processo de restauração anual inexistente, de outro tipo ou já encerrado.';
  end if;
  select * into v_archive from public.academic_year_archives
  where id=v_run.archive_id and archive_status='verified' for share;
  if not found then raise exception 'O arquivo anual deixou de estar verificado.'; end if;
  perform pg_advisory_xact_lock(hashtext(v_run.closure_id::text));
  perform 1 from public.academic_year_closures where id=v_run.closure_id for update;
  if not found then raise exception 'O processo anual deixou de existir.'; end if;
  select next_school_year into v_next_year
  from public.academic_year_closures where id=v_run.closure_id;

  -- Impedir que um ZIP adulterado introduza alunos/notas de outro ano.
  if exists(
    select 1 from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) r
    where s.restore_id=p_restore_id and s.file_path='operacional/alunos.json'
      and r->'data'->>'anoLectivo' is distinct from v_run.school_year
  ) or exists(
    select 1 from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) r
    where s.restore_id=p_restore_id and s.file_path='operacional/notas.json'
      and r->'data'->>'anoLectivo' is distinct from v_run.school_year
  ) or exists(
    select 1 from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) r
    where s.restore_id=p_restore_id and s.file_path='transicao/alunos-novo-ano.json'
      and r->'data'->>'anoLectivo' is distinct from v_next_year
  ) then
    raise exception 'O arquivo contém alunos ou notas associados a um Ano Lectivo diferente do manifesto.';
  end if;

  v_manifest:=v_archive.manifest;
  if v_manifest->>'schema_version' is distinct from '1.1.0'
     or v_manifest->>'school_year' is distinct from v_run.school_year
     or jsonb_typeof(v_manifest->'files') is distinct from 'array' then
    raise exception 'Manifesto incompatível com o processo de restauração.';
  end if;

  -- Todos os ficheiros JSON do manifesto têm de estar integralmente preparados.
  for v_entry in select value from jsonb_array_elements(v_manifest->'files')
  loop
    v_path:=v_entry->>'path';
    if v_path is null or v_path !~ '^[a-zA-Z0-9_./-]+\.json$' then
      continue;
    end if;
    select coalesce(sum(row_count),0) into v_total
    from public.academic_year_restore_staging
    where restore_id=p_restore_id and file_path=v_path;
    if v_total is distinct from coalesce((v_entry->>'records')::bigint,0) then
      raise exception 'Ficheiro não preparado integralmente: % (esperados %, recebidos %).',
        v_path,coalesce((v_entry->>'records')::bigint,0),v_total;
    end if;
    if not exists(select 1 from public.academic_year_restore_staging
      where restore_id=p_restore_id and file_path=v_path) then
      raise exception 'Ficheiro JSON sem bloco de preparação: %',v_path;
    end if;
    if (select min(chunk_index) from public.academic_year_restore_staging where restore_id=p_restore_id and file_path=v_path) <> 0
       or (select max(chunk_index)+1 from public.academic_year_restore_staging where restore_id=p_restore_id and file_path=v_path)
          <> (select count(*) from public.academic_year_restore_staging where restore_id=p_restore_id and file_path=v_path) then
      raise exception 'Sequência de blocos incompleta para o ficheiro: %',v_path;
    end if;
  end loop;

  -- Limpar apenas os filhos do processo arquivado; a linha do encerramento
  -- permanece porque é referenciada pelo registo do arquivo.
  delete from public.academic_year_identity_reviews where closure_id=v_run.closure_id;
  delete from public.academic_year_results where closure_id=v_run.closure_id;
  delete from public.academic_year_transitions where closure_id=v_run.closure_id;
  delete from public.academic_year_test_snapshots where closure_id=v_run.closure_id;
  delete from public.academic_year_audit_log where closure_id=v_run.closure_id;

  -- A ordem respeita as chaves estrangeiras do Histórico Escolar.
  -- A função auxiliar só aceita tabelas explicitamente autorizadas.
  for v_path,v_table in
    select * from (values
      ('historico/identidades.json','academic_history_students'),
      ('historico/curriculos.json','academic_history_curricula'),
      ('historico/disciplinas-curriculares.json','academic_history_curriculum_disciplines'),
      ('historico/importacoes.json','academic_history_imports'),
      ('historico/linhas-importadas.json','academic_history_import_rows'),
      ('historico/matriculas-todas-as-classes-e-anos.json','academic_history_enrollments'),
      ('historico/classificacoes.json','academic_history_grades'),
      ('historico/ligacoes-todos-os-anos.json','academic_history_student_links'),
      ('historico/linhas-importadas-arquivadas.json','academic_history_import_row_archive'),
      ('historico/auditoria-importacoes.json','academic_history_audit_log'),
      ('operacional/alunos.json','alunos'),
      ('transicao/alunos-novo-ano.json','alunos'),
      ('operacional/notas.json','notas'),
      ('operacional/medias-certificados.json','certificado_medias_ciclo'),
      ('operacional/estatisticas-escolares.json','estatisticas_escolares'),
      ('operacional/ano-operacional.json','operational_academic_years'),
      ('escola/definicoes-escola.json','school_settings'),
      ('escola/configuracoes-ano.json','cfg'),
      ('escola/configuracao-global.json','config'),
      ('docentes/quadro-docente.json','teachers'),
      ('docentes/permissoes-docentes.json','teacher_permissions'),
      ('comunicacao/comunicados.json','comunicados_store'),
      ('comunicacao/chat-comunicados.json','chat_comunicados'),
      ('operacional/lotes-importacao-ano.json','operational_year_import_batches'),
      ('operacional/revisoes-importacao-ano.json','operational_year_import_pending_reviews'),
      ('operacional/lotes-reconciliacao-turmas.json','operational_year_roster_reconcile_batches'),
      ('operacional/itens-reconciliacao-turmas.json','operational_year_roster_reconcile_items'),
      ('operacional/revisoes-reconciliacao-turmas.json','operational_year_roster_reconcile_pending_reviews'),
      ('encerramento/fotografia-teste.json','academic_year_test_snapshots'),
      ('auditoria/historico-legado-relacionado.json','historico'),
      ('encerramento/processo.json','academic_year_closures'),
      ('encerramento/resultados.json','academic_year_results'),
      ('encerramento/revisoes-identidade.json','academic_year_identity_reviews'),
      ('encerramento/transicoes.json','academic_year_transitions'),
      ('encerramento/auditoria.json','academic_year_audit_log')
    ) as mapping(path,table_name)
  loop
    select coalesce(jsonb_agg(e.value order by s.chunk_index,e.ordinality),'[]'::jsonb)
      into v_rows
    from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) with ordinality as e(value,ordinality)
    where s.restore_id=p_restore_id and s.file_path=v_path;
    if v_rows is not null then
      v_applied:=v_applied+private.sge_restore_upsert(v_table,v_rows);
    end if;
  end loop;

  -- Substituição controlada dos conjuntos operacionais do ano arquivado.
  delete from public.alunos where data->>'anoLectivo'=v_run.school_year;
  select coalesce(array_agg(batch_id),'{}'::text[]) into v_batch_ids
    from public.operational_year_roster_reconcile_batches where school_year=v_run.school_year;
  delete from public.operational_year_roster_reconcile_items where batch_id=any(v_batch_ids);
  delete from public.operational_year_roster_reconcile_pending_reviews where school_year=v_run.school_year;
  delete from public.operational_year_roster_reconcile_batches where school_year=v_run.school_year;
  delete from public.operational_year_import_pending_reviews where school_year=v_run.school_year;
  delete from public.operational_year_import_batches where school_year=v_run.school_year;
  delete from public.notas where data->>'anoLectivo'=v_run.school_year;
  delete from public.certificado_medias_ciclo where ano_lectivo=v_run.school_year;
  delete from public.estatisticas_escolares where ano_lectivo=v_run.school_year;
  delete from public.operational_academic_years where school_year=v_run.school_year;
  delete from public.academic_history_student_links where current_school_year=v_run.school_year;
  delete from public.academic_history_import_row_archive where source_school_year=v_run.school_year;

  -- Reaplicar os registos anuais depois da limpeza delimitada.
  for v_path,v_table in
    select * from (values
      ('operacional/alunos.json','alunos'),
      ('operacional/notas.json','notas'),
      ('operacional/medias-certificados.json','certificado_medias_ciclo'),
      ('operacional/estatisticas-escolares.json','estatisticas_escolares'),
      ('operacional/ano-operacional.json','operational_academic_years'),
      ('operacional/lotes-importacao-ano.json','operational_year_import_batches'),
      ('operacional/revisoes-importacao-ano.json','operational_year_import_pending_reviews'),
      ('operacional/lotes-reconciliacao-turmas.json','operational_year_roster_reconcile_batches'),
      ('operacional/itens-reconciliacao-turmas.json','operational_year_roster_reconcile_items'),
      ('operacional/revisoes-reconciliacao-turmas.json','operational_year_roster_reconcile_pending_reviews'),
      ('historico/ligacoes-ano-corrente.json','academic_history_student_links'),
      ('historico/linhas-importadas-arquivadas.json','academic_history_import_row_archive')
    ) as mapping(path,table_name)
  loop
    select coalesce(jsonb_agg(e.value order by s.chunk_index,e.ordinality),'[]'::jsonb)
      into v_rows
    from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) with ordinality as e(value,ordinality)
    where s.restore_id=p_restore_id and s.file_path=v_path;
    if v_rows is not null then
      v_applied:=v_applied+private.sge_restore_upsert(v_table,v_rows);
    end if;
  end loop;

  -- A configuração, docentes e comunicados são conjuntos globais presentes no arquivo.
  delete from public.school_settings;
  delete from public.cfg;
  delete from public.config;
  delete from public.teachers;
  delete from public.teacher_permissions;
  delete from public.comunicados_store;
  delete from public.chat_comunicados;

  for v_path,v_table in
    select * from (values
      ('escola/definicoes-escola.json','school_settings'),
      ('escola/configuracoes-ano.json','cfg'),
      ('escola/configuracao-global.json','config'),
      ('docentes/quadro-docente.json','teachers'),
      ('docentes/permissoes-docentes.json','teacher_permissions'),
      ('comunicacao/comunicados.json','comunicados_store'),
      ('comunicacao/chat-comunicados.json','chat_comunicados')
    ) as mapping(path,table_name)
  loop
    select coalesce(jsonb_agg(e.value order by s.chunk_index,e.ordinality),'[]'::jsonb)
      into v_rows
    from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) with ordinality as e(value,ordinality)
    where s.restore_id=p_restore_id and s.file_path=v_path;
    if v_rows is not null then
      v_applied:=v_applied+private.sge_restore_upsert(v_table,v_rows);
    end if;
  end loop;

  v_closure_id:=v_run.closure_id;
  -- O ZIP é criado antes do registo final, quando o processo ainda está
  -- transition_ready. Depois de repor a fotografia, restaurar o estado
  -- arquivado coerente com o registo verified que permanece na tabela.
  update public.academic_year_closures
     set status='archived',archived_at=coalesce(archived_at,now()),
         updated_at=now(),updated_by=auth.uid()
   where id=v_closure_id;
  delete from public.academic_year_restore_staging where restore_id=p_restore_id;

  update public.academic_year_restore_runs
    set restore_status='completed',completed_at=now(),
        result_data=jsonb_build_object('rows_applied',v_applied,'archive_id',v_run.archive_id)
  where id=p_restore_id;

  insert into public.academic_year_audit_log(
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    v_closure_id,'academic_year_restore',p_restore_id::text,'restore_completed',
    jsonb_build_object('archive_id',v_run.archive_id,'school_year',v_run.school_year,
      'preventive_backup_path',v_run.backup_storage_path,'preventive_backup_sha256',v_run.backup_sha256,
      'rows_applied',v_applied),
    'Restauração integral concluída a partir de arquivo verificado, após salvaguarda preventiva.',auth.uid()
  );

  return jsonb_build_object('restore_id',p_restore_id,'status','completed','school_year',v_run.school_year,'rows_applied',v_applied);
end;
$function$;

revoke all on function public.commit_academic_year_restore_local(uuid) from public,anon;
grant execute on function public.commit_academic_year_restore_local(uuid) to authenticated;
create or replace function public.begin_academic_year_preventive_recovery_local(
  p_source_restore_id uuid,
  p_safety_sha256 text,
  p_safety_file_size_bytes bigint,
  p_safety_manifest jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, storage, pg_temp
as $function$
declare
  v_source public.academic_year_restore_runs%rowtype;
  v_size bigint;
  v_id uuid;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode recuperar uma salvaguarda.';
  end if;
  select * into v_source from public.academic_year_restore_runs
  where id=p_source_restore_id and restore_status='completed'
    and requested_by=auth.uid() and backup_manifest->>'kind'='pre_restore_snapshot'
  for share;
  if not found then raise exception 'Salvaguarda preventiva não encontrada ou não recuperável.'; end if;
  if p_safety_sha256 is null or p_safety_sha256 !~ '^[0-9a-f]{64}$'
     or p_safety_file_size_bytes is null or p_safety_file_size_bytes<=0
     or p_safety_file_size_bytes>104857600
     or p_safety_manifest->>'kind' is distinct from 'pre_restore_snapshot'
     or p_safety_manifest->>'schema_version' is distinct from '1.1.0'
     or p_safety_manifest->>'closure_id' is distinct from v_source.closure_id::text
     or p_safety_manifest->>'school_year' is distinct from v_source.school_year
     or jsonb_typeof(p_safety_manifest->'files') is distinct from 'array'
     or jsonb_array_length(case when jsonb_typeof(p_safety_manifest->'files')='array' then p_safety_manifest->'files' else '[]'::jsonb end)<>34 then
    raise exception 'A salvaguarda de segurança actual é inválida.';
  end if;
  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_sha256,
    backup_file_size_bytes,backup_manifest,source_kind,source_manifest,
    source_sha256,source_file_size_bytes,requested_by
  ) values (
    v_source.archive_id,v_source.closure_id,v_source.school_year,
    p_safety_sha256,p_safety_file_size_bytes,p_safety_manifest,'preventive_snapshot',v_source.backup_manifest,
    v_source.backup_sha256,v_source.backup_file_size_bytes,auth.uid()
  ) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'source_restore_id',p_source_restore_id,'status','staging');
end;
$function$;

revoke all on function public.begin_academic_year_preventive_recovery_local(uuid,text,bigint,jsonb) from public,anon;
grant execute on function public.begin_academic_year_preventive_recovery_local(uuid,text,bigint,jsonb) to authenticated;
create or replace function public.commit_academic_year_preventive_recovery_local(p_restore_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private, storage, pg_temp
as $function$
declare
  v_run public.academic_year_restore_runs%rowtype;
  v_entry jsonb; v_path text; v_table text; v_rows jsonb;
  v_expected bigint; v_received bigint; v_applied bigint:=0;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode concluir a recuperação.';
  end if;
  select * into v_run from public.academic_year_restore_runs
  where id=p_restore_id and requested_by=auth.uid() and restore_status='staging'
    and source_kind='preventive_snapshot' for update;
  if not found then raise exception 'Processo de recuperação inexistente ou encerrado.'; end if;
  perform pg_advisory_xact_lock(hashtext(v_run.closure_id::text));
  perform 1 from public.academic_year_closures where id=v_run.closure_id for update;
  if not found then raise exception 'O processo anual associado à salvaguarda deixou de existir.'; end if;
  if v_run.source_manifest->>'kind'<>'pre_restore_snapshot'
     or v_run.source_manifest->>'schema_version'<>'1.1.0'
     or v_run.source_manifest->>'closure_id' is distinct from v_run.closure_id::text
     or v_run.source_manifest->>'school_year' is distinct from v_run.school_year
     or jsonb_typeof(v_run.source_manifest->'files')<>'array'
     or jsonb_array_length(v_run.source_manifest->'files')<>34 then
    raise exception 'Manifesto da salvaguarda preventiva inválido.';
  end if;
  for v_entry in select value from jsonb_array_elements(v_run.source_manifest->'files')
  loop
    v_path:=v_entry->>'path'; v_expected:=coalesce((v_entry->>'records')::bigint,0);
    select coalesce(sum(row_count),0) into v_received from public.academic_year_restore_staging
    where restore_id=p_restore_id and file_path=v_path;
    if v_received<>v_expected or not exists(select 1 from public.academic_year_restore_staging
      where restore_id=p_restore_id and file_path=v_path) then
      raise exception 'Ficheiro preventivo incompleto: % (esperados %, recebidos %).',v_path,v_expected,v_received;
    end if;
    if (select min(chunk_index) from public.academic_year_restore_staging where restore_id=p_restore_id and file_path=v_path)<>0
      or (select max(chunk_index)+1 from public.academic_year_restore_staging where restore_id=p_restore_id and file_path=v_path)
      <> (select count(*) from public.academic_year_restore_staging where restore_id=p_restore_id and file_path=v_path) then
      raise exception 'Sequência de blocos incompleta: %',v_path;
    end if;
  end loop;

  -- Remover primeiro os dependentes. Os encerramentos e metadados de arquivo são
  -- mantidos como registo histórico; as versões capturadas são repostas por UPSERT.
  delete from public.academic_year_audit_log;
  delete from public.academic_year_identity_reviews;
  delete from public.academic_year_results;
  delete from public.academic_year_transitions;
  delete from public.academic_year_test_snapshots;
  delete from public.academic_history_grades;
  delete from public.academic_history_enrollments;
  delete from public.academic_history_student_links;
  delete from public.academic_history_import_row_archive;
  delete from public.academic_history_audit_log;
  delete from public.academic_history_import_rows;
  delete from public.academic_history_imports;
  delete from public.academic_history_curriculum_disciplines;
  delete from public.academic_history_curricula;
  delete from public.academic_history_students;
  delete from public.operational_year_roster_reconcile_pending_reviews;
  delete from public.operational_year_roster_reconcile_items;
  delete from public.operational_year_roster_reconcile_batches;
  delete from public.operational_year_import_pending_reviews;
  delete from public.operational_year_import_batches;
  delete from public.notas;
  delete from public.alunos;
  delete from public.certificado_medias_ciclo;
  delete from public.estatisticas_escolares;
  delete from public.operational_academic_years;
  delete from public.teachers;
  delete from public.teacher_permissions;
  delete from public.comunicados_store;
  delete from public.chat_comunicados;
  delete from public.school_settings;
  delete from public.cfg;
  delete from public.config;
  delete from public.historico;

  -- Repor pais antes de filhos. Todas as tabelas são uma lista fechada.
  for v_path,v_table in select * from (values
    ('historico/identidades.json','academic_history_students'),
    ('historico/curriculos.json','academic_history_curricula'),
    ('escola/definicoes-escola.json','school_settings'),
    ('escola/configuracoes-ano.json','cfg'),
    ('escola/configuracao-global.json','config'),
    ('docentes/quadro-docente.json','teachers'),
    ('docentes/permissoes-docentes.json','teacher_permissions'),
    ('comunicacao/comunicados.json','comunicados_store'),
    ('comunicacao/chat-comunicados.json','chat_comunicados'),
    ('historico/disciplinas-curriculares.json','academic_history_curriculum_disciplines'),
    ('historico/importacoes.json','academic_history_imports'),
    ('historico/linhas-importadas.json','academic_history_import_rows'),
    ('historico/matriculas-todas-as-classes-e-anos.json','academic_history_enrollments'),
    ('historico/classificacoes.json','academic_history_grades'),
    ('historico/ligacoes-todos-os-anos.json','academic_history_student_links'),
    ('historico/auditoria-importacoes.json','academic_history_audit_log'),
    ('historico/linhas-importadas-arquivadas.json','academic_history_import_row_archive'),
    ('operacional/alunos.json','alunos'),
    ('operacional/notas.json','notas'),
    ('operacional/medias-certificados.json','certificado_medias_ciclo'),
    ('operacional/estatisticas-escolares.json','estatisticas_escolares'),
    ('operacional/ano-operacional.json','operational_academic_years'),
    ('operacional/lotes-importacao-ano.json','operational_year_import_batches'),
    ('operacional/revisoes-importacao-ano.json','operational_year_import_pending_reviews'),
    ('operacional/lotes-reconciliacao-turmas.json','operational_year_roster_reconcile_batches'),
    ('operacional/itens-reconciliacao-turmas.json','operational_year_roster_reconcile_items'),
    ('operacional/revisoes-reconciliacao-turmas.json','operational_year_roster_reconcile_pending_reviews'),
    ('encerramento/fotografia-teste.json','academic_year_test_snapshots'),
    ('auditoria/historico-legado-relacionado.json','historico'),
    ('encerramento/processo.json','academic_year_closures'),
    ('encerramento/resultados.json','academic_year_results'),
    ('encerramento/revisoes-identidade.json','academic_year_identity_reviews'),
    ('encerramento/transicoes.json','academic_year_transitions'),
    ('encerramento/auditoria.json','academic_year_audit_log')
  ) as m(path,table_name)
  loop
    select coalesce(jsonb_agg(e.value order by s.chunk_index,e.ordinality),'[]'::jsonb) into v_rows
    from public.academic_year_restore_staging s
    cross join lateral jsonb_array_elements(s.rows_data) with ordinality e(value,ordinality)
    where s.restore_id=p_restore_id and s.file_path=v_path;
    if v_rows is not null then v_applied:=v_applied+private.sge_restore_upsert(v_table,v_rows); end if;
  end loop;
  delete from public.academic_year_restore_staging where restore_id=p_restore_id;
  update public.academic_year_restore_runs set restore_status='completed',completed_at=now(),
    result_data=jsonb_build_object('rows_applied',v_applied,'recovered_from',v_run.source_storage_path,
      'safety_backup_path',v_run.backup_storage_path)
  where id=p_restore_id;
  insert into public.academic_year_audit_log(closure_id,entity_type,entity_id,action,after_data,reason,actor_id)
  values(v_run.closure_id,'academic_year_restore',p_restore_id::text,'restore_completed',
    jsonb_build_object('source_preventive_backup',v_run.source_storage_path,
      'safety_backup',v_run.backup_storage_path,'rows_applied',v_applied),
    'Recuperação integral de salvaguarda preventiva, com nova salvaguarda de segurança.',auth.uid());
  return jsonb_build_object('restore_id',p_restore_id,'status','completed','rows_applied',v_applied,
    'safety_backup_path',v_run.backup_storage_path);
end;
$function$;

revoke all on function public.commit_academic_year_preventive_recovery_local(uuid) from public,anon;
grant execute on function public.commit_academic_year_preventive_recovery_local(uuid) to authenticated;
