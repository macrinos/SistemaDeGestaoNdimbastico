-- Recuperação transaccional de uma salvaguarda preventiva criada antes de um restauro anual.
-- Não altera Auth, profiles ou users. A migração apenas instala funções e metadados.
alter table public.academic_year_restore_runs
  add column if not exists backup_manifest jsonb,
  add column if not exists source_kind text not null default 'annual_archive'
    check (source_kind in ('annual_archive','preventive_snapshot')),
  add column if not exists source_manifest jsonb,
  add column if not exists source_storage_path text,
  add column if not exists source_sha256 text,
  add column if not exists source_file_size_bytes bigint;

drop function if exists public.begin_academic_year_restore(uuid,text,text,bigint);

create or replace function private.sge_is_valid_preventive_snapshot_manifest(
  p_manifest jsonb,p_closure_id uuid,p_school_year text
)
returns boolean language sql immutable set search_path = pg_catalog
as $function$
  with expected(path) as (values
    ('operacional/alunos.json'),
    ('operacional/notas.json'),
    ('operacional/medias-certificados.json'),
    ('operacional/estatisticas-escolares.json'),
    ('operacional/ano-operacional.json'),
    ('escola/definicoes-escola.json'),
    ('escola/configuracoes-ano.json'),
    ('escola/configuracao-global.json'),
    ('docentes/quadro-docente.json'),
    ('docentes/permissoes-docentes.json'),
    ('comunicacao/comunicados.json'),
    ('comunicacao/chat-comunicados.json'),
    ('historico/identidades.json'),
    ('historico/ligacoes-todos-os-anos.json'),
    ('historico/matriculas-todas-as-classes-e-anos.json'),
    ('historico/classificacoes.json'),
    ('historico/curriculos.json'),
    ('historico/disciplinas-curriculares.json'),
    ('historico/importacoes.json'),
    ('historico/linhas-importadas.json'),
    ('historico/auditoria-importacoes.json'),
    ('historico/linhas-importadas-arquivadas.json'),
    ('operacional/lotes-importacao-ano.json'),
    ('operacional/revisoes-importacao-ano.json'),
    ('operacional/lotes-reconciliacao-turmas.json'),
    ('operacional/itens-reconciliacao-turmas.json'),
    ('operacional/revisoes-reconciliacao-turmas.json'),
    ('encerramento/fotografia-teste.json'),
    ('auditoria/historico-legado-relacionado.json'),
    ('encerramento/processo.json'),
    ('encerramento/resultados.json'),
    ('encerramento/revisoes-identidade.json'),
    ('encerramento/transicoes.json'),
    ('encerramento/auditoria.json')
  ), entries as (
    select e.value->>'path' as path,e.value->>'sha256' as sha256,
      case when e.value->>'size_bytes' ~ '^[0-9]+$' then (e.value->>'size_bytes')::bigint else -1 end as size_bytes,
      case when e.value->>'records' ~ '^[0-9]+$' then (e.value->>'records')::bigint else -1 end as records
    from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(p_manifest->'files')='array' then p_manifest->'files' else '[]'::jsonb end) e(value)
  )
  select coalesce(
    p_manifest->>'kind'='pre_restore_snapshot'
    and p_manifest->>'schema_version'='1.1.0'
    and p_manifest->>'closure_id'=p_closure_id::text
    and p_manifest->>'school_year'=p_school_year
    and pg_catalog.jsonb_typeof(p_manifest->'files')='array'
    and pg_catalog.jsonb_array_length(p_manifest->'files')=34
    and (select count(*)=34 and count(distinct path)=34 from entries)
    and not exists(select 1 from entries e where e.path is null or e.sha256 is null or e.sha256 !~ '^[0-9a-f]{64}
    and not exists(select 1 from expected x where not exists(select 1 from entries e where e.path=x.path))
    and not exists(select 1 from entries e where not exists(select 1 from expected x where x.path=e.path)),
    false
  );
$function$;
revoke all on function private.sge_is_valid_preventive_snapshot_manifest(jsonb,uuid,text) from public,anon,authenticated;

create or replace function public.begin_academic_year_restore(
  p_archive_id uuid,
  p_backup_storage_path text,
  p_backup_sha256 text,
  p_backup_file_size_bytes bigint,
  p_backup_manifest jsonb default null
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
    raise exception 'Apenas o Administrador VIP pode restaurar um Ano Lectivo.';
  end if;
  if p_archive_id is null or nullif(trim(p_backup_storage_path),'') is null
     or p_backup_storage_path not like 'restore-backups/%'
     or p_backup_sha256 is null or p_backup_sha256 !~ '^[0-9a-f]{64}$'
     or p_backup_file_size_bytes is null or p_backup_file_size_bytes <= 0
     or p_backup_file_size_bytes > 104857600
     or jsonb_typeof(p_backup_manifest->'files') is distinct from 'array'
     or jsonb_array_length(p_backup_manifest->'files')<>34
     or p_backup_manifest->>'kind' is distinct from 'pre_restore_snapshot'
     or p_backup_manifest->>'schema_version' is distinct from '1.1.0' then
    raise exception 'Metadados ou manifesto da salvaguarda preventiva inválidos.';
  end if;
  select * into v_archive from public.academic_year_archives
  where id=p_archive_id and archive_status='verified' for share;
  if not found or coalesce(v_archive.is_test_archive,false) then
    raise exception 'Arquivo anual final não encontrado, não verificado ou marcado como teste.';
  end if;
  if not private.sge_is_valid_preventive_snapshot_manifest(p_backup_manifest,v_archive.closure_id,v_archive.manifest->>'school_year') then
    raise exception 'Manifesto da salvaguarda preventiva incompleto, duplicado ou incompatível com o arquivo anual.';
  end if;
  if p_backup_manifest->>'closure_id' is distinct from v_archive.closure_id::text
     or p_backup_manifest->>'school_year' is distinct from v_archive.manifest->>'school_year' then
    raise exception 'A salvaguarda preventiva não corresponde ao arquivo anual seleccionado.';
  end if;
  select * into v_closure from public.academic_year_closures
  where id=v_archive.closure_id for share;
  if not found or v_closure.school_year is distinct from v_archive.manifest->>'school_year'
     or v_archive.manifest->>'schema_version' is distinct from '1.1.0' then
    raise exception 'O arquivo não corresponde a um processo anual compatível.';
  end if;
  select nullif(o.metadata->>'size','')::bigint into v_size
  from storage.objects o
  where o.bucket_id='academic-year-archives' and o.name=p_backup_storage_path;
  if not found or v_size is distinct from p_backup_file_size_bytes then
    raise exception 'A salvaguarda preventiva não existe no Storage ou o tamanho não corresponde.';
  end if;
  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_storage_path,backup_sha256,
    backup_file_size_bytes,backup_manifest,requested_by
  ) values (
    p_archive_id,v_archive.closure_id,v_closure.school_year,p_backup_storage_path,
    p_backup_sha256,p_backup_file_size_bytes,p_backup_manifest,auth.uid()
  ) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'school_year',v_closure.school_year,'status','staging');
end;
$function$;

revoke all on function public.begin_academic_year_restore(uuid,text,text,bigint,jsonb) from public,anon;
grant execute on function public.begin_academic_year_restore(uuid,text,text,bigint,jsonb) to authenticated;

drop function if exists public.begin_academic_year_preventive_recovery(uuid,text,text,bigint);

create or replace function public.begin_academic_year_preventive_recovery(
  p_source_restore_id uuid,
  p_safety_storage_path text,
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
  if not private.sge_is_valid_preventive_snapshot_manifest(p_safety_manifest,v_source.closure_id,v_source.school_year) then
    raise exception 'Manifesto da nova salvaguarda de segurança inválido ou incompleto.';
  end if;
  if p_safety_storage_path is null or p_safety_storage_path not like 'restore-backups/%'
     or p_safety_sha256 is null or p_safety_sha256 !~ '^[0-9a-f]{64}$'
     or p_safety_file_size_bytes is null or p_safety_file_size_bytes<=0
     or p_safety_file_size_bytes>104857600
     or p_safety_manifest->>'kind' is distinct from 'pre_restore_snapshot'
     or p_safety_manifest->>'schema_version' is distinct from '1.1.0'
     or p_safety_manifest->>'closure_id' is distinct from v_source.closure_id::text
     or p_safety_manifest->>'school_year' is distinct from v_source.school_year
     or jsonb_typeof(p_safety_manifest->'files') is distinct from 'array'
     or jsonb_array_length(p_safety_manifest->'files')<>34 then
    raise exception 'A salvaguarda de segurança actual é inválida.';
  end if;
  select nullif(metadata->>'size','')::bigint into v_size from storage.objects
  where bucket_id='academic-year-archives' and name=p_safety_storage_path;
  if not found or v_size is distinct from p_safety_file_size_bytes then
    raise exception 'A salvaguarda de segurança actual não está disponível no Storage.';
  end if;
  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_storage_path,backup_sha256,
    backup_file_size_bytes,backup_manifest,source_kind,source_manifest,
    source_storage_path,source_sha256,source_file_size_bytes,requested_by
  ) values (
    v_source.archive_id,v_source.closure_id,v_source.school_year,
    p_safety_storage_path,p_safety_sha256,p_safety_file_size_bytes,
    p_safety_manifest,'preventive_snapshot',v_source.backup_manifest,
    v_source.backup_storage_path,v_source.backup_sha256,v_source.backup_file_size_bytes,auth.uid()
  ) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'source_restore_id',p_source_restore_id,'status','staging');
end;
$function$;

create or replace function public.stage_academic_year_preventive_recovery_chunk(
  p_restore_id uuid,p_file_path text,p_chunk_index integer,p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare v_run public.academic_year_restore_runs%rowtype; v_count integer;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode preparar a recuperação.';
  end if;
  if p_chunk_index is null or p_chunk_index<0 or p_file_path !~ '^[a-zA-Z0-9_./-]+\.json$'
     or p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>500 then
    raise exception 'Bloco de recuperação inválido (máximo 500 registos).';
  end if;
  select * into v_run from public.academic_year_restore_runs
  where id=p_restore_id and requested_by=auth.uid() and restore_status='staging'
    and source_kind='preventive_snapshot' for update;
  if not found or not exists(select 1 from jsonb_array_elements(v_run.source_manifest->'files') f
    where f->>'path'=p_file_path and p_file_path<>'manifest.json') then
    raise exception 'Processo de recuperação ou ficheiro não declarado no manifesto inválido.';
  end if;
  v_count:=jsonb_array_length(p_rows);
  insert into public.academic_year_restore_staging(restore_id,file_path,chunk_index,rows_data,row_count)
  values(p_restore_id,p_file_path,p_chunk_index,p_rows,v_count)
  on conflict(restore_id,file_path,chunk_index) do update
  set rows_data=excluded.rows_data,row_count=excluded.row_count,staged_at=now();
  return jsonb_build_object('file_path',p_file_path,'chunk_index',p_chunk_index,'rows',v_count);
end;
$function$;

create or replace function public.commit_academic_year_preventive_recovery(p_restore_id uuid)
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
  if not exists(select 1 from storage.objects where bucket_id='academic-year-archives'
    and name=v_run.source_storage_path
    and nullif(metadata->>'size','')::bigint=v_run.source_file_size_bytes)
    or not exists(select 1 from storage.objects where bucket_id='academic-year-archives'
    and name=v_run.backup_storage_path
    and nullif(metadata->>'size','')::bigint=v_run.backup_file_size_bytes) then
    raise exception 'A cópia de origem ou a salvaguarda de segurança deixou de existir.';
  end if;
  if not private.sge_is_valid_preventive_snapshot_manifest(v_run.source_manifest,v_run.closure_id,v_run.school_year) then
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

revoke all on function public.begin_academic_year_preventive_recovery(uuid,text,text,bigint,jsonb) from public,anon;
revoke all on function public.stage_academic_year_preventive_recovery_chunk(uuid,text,integer,jsonb) from public,anon;
revoke all on function public.commit_academic_year_preventive_recovery(uuid) from public,anon;
grant execute on function public.begin_academic_year_preventive_recovery(uuid,text,text,bigint,jsonb) to authenticated;
grant execute on function public.stage_academic_year_preventive_recovery_chunk(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.commit_academic_year_preventive_recovery(uuid) to authenticated;
 or e.size_bytes<=0 or e.records<0)
    and not exists(select 1 from expected x where not exists(select 1 from entries e where e.path=x.path))
    and not exists(select 1 from entries e where not exists(select 1 from expected x where x.path=e.path)),
    false
  );
$function$;
revoke all on function private.sge_is_valid_preventive_snapshot_manifest(jsonb,uuid,text) from public,anon,authenticated;

create or replace function public.begin_academic_year_restore(
  p_archive_id uuid,
  p_backup_storage_path text,
  p_backup_sha256 text,
  p_backup_file_size_bytes bigint,
  p_backup_manifest jsonb default null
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
    raise exception 'Apenas o Administrador VIP pode restaurar um Ano Lectivo.';
  end if;
  if p_archive_id is null or nullif(trim(p_backup_storage_path),'') is null
     or p_backup_storage_path not like 'restore-backups/%'
     or p_backup_sha256 is null or p_backup_sha256 !~ '^[0-9a-f]{64}$'
     or p_backup_file_size_bytes is null or p_backup_file_size_bytes <= 0
     or p_backup_file_size_bytes > 104857600
     or jsonb_typeof(p_backup_manifest->'files') is distinct from 'array'
     or jsonb_array_length(p_backup_manifest->'files')<>34
     or p_backup_manifest->>'kind' is distinct from 'pre_restore_snapshot'
     or p_backup_manifest->>'schema_version' is distinct from '1.1.0' then
    raise exception 'Metadados ou manifesto da salvaguarda preventiva inválidos.';
  end if;
  select * into v_archive from public.academic_year_archives
  where id=p_archive_id and archive_status='verified' for share;
  if not found or coalesce(v_archive.is_test_archive,false) then
    raise exception 'Arquivo anual final não encontrado, não verificado ou marcado como teste.';
  end if;
  if not private.sge_is_valid_preventive_snapshot_manifest(p_backup_manifest,v_archive.closure_id,v_archive.manifest->>'school_year') then
    raise exception 'Manifesto da salvaguarda preventiva incompleto, duplicado ou incompatível com o arquivo anual.';
  end if;
  if p_backup_manifest->>'closure_id' is distinct from v_archive.closure_id::text
     or p_backup_manifest->>'school_year' is distinct from v_archive.manifest->>'school_year' then
    raise exception 'A salvaguarda preventiva não corresponde ao arquivo anual seleccionado.';
  end if;
  select * into v_closure from public.academic_year_closures
  where id=v_archive.closure_id for share;
  if not found or v_closure.school_year is distinct from v_archive.manifest->>'school_year'
     or v_archive.manifest->>'schema_version' is distinct from '1.1.0' then
    raise exception 'O arquivo não corresponde a um processo anual compatível.';
  end if;
  select nullif(o.metadata->>'size','')::bigint into v_size
  from storage.objects o
  where o.bucket_id='academic-year-archives' and o.name=p_backup_storage_path;
  if not found or v_size is distinct from p_backup_file_size_bytes then
    raise exception 'A salvaguarda preventiva não existe no Storage ou o tamanho não corresponde.';
  end if;
  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_storage_path,backup_sha256,
    backup_file_size_bytes,backup_manifest,requested_by
  ) values (
    p_archive_id,v_archive.closure_id,v_closure.school_year,p_backup_storage_path,
    p_backup_sha256,p_backup_file_size_bytes,p_backup_manifest,auth.uid()
  ) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'school_year',v_closure.school_year,'status','staging');
end;
$function$;

revoke all on function public.begin_academic_year_restore(uuid,text,text,bigint,jsonb) from public,anon;
grant execute on function public.begin_academic_year_restore(uuid,text,text,bigint,jsonb) to authenticated;

drop function if exists public.begin_academic_year_preventive_recovery(uuid,text,text,bigint);

create or replace function public.begin_academic_year_preventive_recovery(
  p_source_restore_id uuid,
  p_safety_storage_path text,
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
  if not private.sge_is_valid_preventive_snapshot_manifest(p_safety_manifest,v_source.closure_id,v_source.school_year) then
    raise exception 'Manifesto da nova salvaguarda de segurança inválido ou incompleto.';
  end if;
  if p_safety_storage_path is null or p_safety_storage_path not like 'restore-backups/%'
     or p_safety_sha256 is null or p_safety_sha256 !~ '^[0-9a-f]{64}$'
     or p_safety_file_size_bytes is null or p_safety_file_size_bytes<=0
     or p_safety_file_size_bytes>104857600
     or p_safety_manifest->>'kind' is distinct from 'pre_restore_snapshot'
     or p_safety_manifest->>'schema_version' is distinct from '1.1.0'
     or p_safety_manifest->>'closure_id' is distinct from v_source.closure_id::text
     or p_safety_manifest->>'school_year' is distinct from v_source.school_year
     or jsonb_typeof(p_safety_manifest->'files') is distinct from 'array'
     or jsonb_array_length(p_safety_manifest->'files')<>34 then
    raise exception 'A salvaguarda de segurança actual é inválida.';
  end if;
  select nullif(metadata->>'size','')::bigint into v_size from storage.objects
  where bucket_id='academic-year-archives' and name=p_safety_storage_path;
  if not found or v_size is distinct from p_safety_file_size_bytes then
    raise exception 'A salvaguarda de segurança actual não está disponível no Storage.';
  end if;
  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_storage_path,backup_sha256,
    backup_file_size_bytes,backup_manifest,source_kind,source_manifest,
    source_storage_path,source_sha256,source_file_size_bytes,requested_by
  ) values (
    v_source.archive_id,v_source.closure_id,v_source.school_year,
    p_safety_storage_path,p_safety_sha256,p_safety_file_size_bytes,
    p_safety_manifest,'preventive_snapshot',v_source.backup_manifest,
    v_source.backup_storage_path,v_source.backup_sha256,v_source.backup_file_size_bytes,auth.uid()
  ) returning id into v_id;
  return jsonb_build_object('restore_id',v_id,'source_restore_id',p_source_restore_id,'status','staging');
end;
$function$;

create or replace function public.stage_academic_year_preventive_recovery_chunk(
  p_restore_id uuid,p_file_path text,p_chunk_index integer,p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare v_run public.academic_year_restore_runs%rowtype; v_count integer;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP pode preparar a recuperação.';
  end if;
  if p_chunk_index is null or p_chunk_index<0 or p_file_path !~ '^[a-zA-Z0-9_./-]+\.json$'
     or p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>500 then
    raise exception 'Bloco de recuperação inválido (máximo 500 registos).';
  end if;
  select * into v_run from public.academic_year_restore_runs
  where id=p_restore_id and requested_by=auth.uid() and restore_status='staging'
    and source_kind='preventive_snapshot' for update;
  if not found or not exists(select 1 from jsonb_array_elements(v_run.source_manifest->'files') f
    where f->>'path'=p_file_path and p_file_path<>'manifest.json') then
    raise exception 'Processo de recuperação ou ficheiro não declarado no manifesto inválido.';
  end if;
  v_count:=jsonb_array_length(p_rows);
  insert into public.academic_year_restore_staging(restore_id,file_path,chunk_index,rows_data,row_count)
  values(p_restore_id,p_file_path,p_chunk_index,p_rows,v_count)
  on conflict(restore_id,file_path,chunk_index) do update
  set rows_data=excluded.rows_data,row_count=excluded.row_count,staged_at=now();
  return jsonb_build_object('file_path',p_file_path,'chunk_index',p_chunk_index,'rows',v_count);
end;
$function$;

create or replace function public.commit_academic_year_preventive_recovery(p_restore_id uuid)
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
  if not exists(select 1 from storage.objects where bucket_id='academic-year-archives'
    and name=v_run.source_storage_path
    and nullif(metadata->>'size','')::bigint=v_run.source_file_size_bytes)
    or not exists(select 1 from storage.objects where bucket_id='academic-year-archives'
    and name=v_run.backup_storage_path
    and nullif(metadata->>'size','')::bigint=v_run.backup_file_size_bytes) then
    raise exception 'A cópia de origem ou a salvaguarda de segurança deixou de existir.';
  end if;
  if not private.sge_is_valid_preventive_snapshot_manifest(v_run.source_manifest,v_run.closure_id,v_run.school_year) then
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

revoke all on function public.begin_academic_year_preventive_recovery(uuid,text,text,bigint,jsonb) from public,anon;
revoke all on function public.stage_academic_year_preventive_recovery_chunk(uuid,text,integer,jsonb) from public,anon;
revoke all on function public.commit_academic_year_preventive_recovery(uuid) from public,anon;
grant execute on function public.begin_academic_year_preventive_recovery(uuid,text,text,bigint,jsonb) to authenticated;
grant execute on function public.stage_academic_year_preventive_recovery_chunk(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.commit_academic_year_preventive_recovery(uuid) to authenticated;
