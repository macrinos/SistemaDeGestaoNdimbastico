-- Restauro integral de um arquivo anual com staging e commit transaccional.
-- A migração prepara o mecanismo; não executa qualquer restauro nem altera dados escolares.

create table if not exists public.academic_year_restore_runs (
  id uuid primary key default gen_random_uuid(),
  archive_id uuid not null references public.academic_year_archives(id),
  closure_id uuid not null references public.academic_year_closures(id),
  school_year text not null,
  backup_storage_path text not null,
  backup_sha256 text not null check (backup_sha256 ~ '^[0-9a-f]{64}$'),
  backup_file_size_bytes bigint not null check (backup_file_size_bytes > 0),
  restore_status text not null default 'staging'
    check (restore_status in ('staging','completed','failed')),
  requested_by uuid not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  result_data jsonb not null default '{}'::jsonb
);

create table if not exists public.academic_year_restore_staging (
  restore_id uuid not null references public.academic_year_restore_runs(id) on delete cascade,
  file_path text not null,
  chunk_index integer not null check (chunk_index >= 0),
  rows_data jsonb not null check (jsonb_typeof(rows_data) = 'array'),
  row_count integer not null check (row_count >= 0),
  staged_at timestamptz not null default now(),
  primary key (restore_id,file_path,chunk_index)
);

alter table public.academic_year_restore_runs enable row level security;
alter table public.academic_year_restore_staging enable row level security;

drop policy if exists academic_year_restore_runs_admin_select on public.academic_year_restore_runs;
create policy academic_year_restore_runs_admin_select on public.academic_year_restore_runs
for select to authenticated using (private.is_admin());

drop policy if exists academic_year_restore_staging_admin_select on public.academic_year_restore_staging;
create policy academic_year_restore_staging_admin_select on public.academic_year_restore_staging
for select to authenticated using (private.is_admin());

revoke all on public.academic_year_restore_runs from anon, authenticated;
revoke all on public.academic_year_restore_staging from anon, authenticated;
grant select on public.academic_year_restore_runs, public.academic_year_restore_staging to authenticated;

create or replace function private.is_admin_vip()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.is_admin() and exists(
    select 1 from auth.users u
    where u.id=(select auth.uid())
      and lower(btrim(coalesce(u.email,'')))='macrinondimba@gmail.com'
  );
$function$;

revoke all on function private.is_admin_vip() from public,anon,authenticated;

create or replace function private.sge_restore_upsert(p_table text,p_rows jsonb)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_pk text;
  v_update text;
  v_insert_columns text;
  v_select_columns text;
  v_count bigint;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows)=0 then
    return 0;
  end if;
  if p_table !~ '^(alunos|notas|certificado_medias_ciclo|estatisticas_escolares|operational_academic_years|school_settings|cfg|config|teachers|teacher_permissions|comunicados_store|chat_comunicados|academic_history_students|academic_history_student_links|academic_history_enrollments|academic_history_grades|academic_history_curricula|academic_history_curriculum_disciplines|academic_history_imports|academic_history_import_rows|academic_history_audit_log|academic_history_import_row_archive|operational_year_import_batches|operational_year_import_pending_reviews|operational_year_roster_reconcile_batches|operational_year_roster_reconcile_items|operational_year_roster_reconcile_pending_reviews|academic_year_test_snapshots|historico|academic_year_closures|academic_year_results|academic_year_identity_reviews|academic_year_transitions|academic_year_audit_log)$' then
    raise exception 'Tabela não autorizada para restauro: %',p_table;
  end if;

  select string_agg(format('%I',a.attname),',' order by k.ord)
    into v_pk
  from pg_index i
  cross join lateral unnest(i.indkey) with ordinality as k(attnum,ord)
  join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.attnum
  where i.indrelid=format('public.%I',p_table)::regclass and i.indisprimary;

  if v_pk is null then raise exception 'Chave primária não encontrada para %',p_table; end if;

  select
    string_agg(format('%I',a.attname),',' order by a.attnum),
    string_agg(format('x.%I',a.attname),',' order by a.attnum)
  into v_insert_columns,v_select_columns
  from pg_attribute a
  where a.attrelid=format('public.%I',p_table)::regclass
    and a.attnum > 0 and not a.attisdropped
    and a.attgenerated = '' and a.attidentity <> 'a';

  select string_agg(format('%1$I = excluded.%1$I',a.attname),',' order by a.attnum)
    into v_update
  from pg_attribute a
  where a.attrelid=format('public.%I',p_table)::regclass
    and a.attnum > 0 and not a.attisdropped
    and a.attgenerated = '' and a.attidentity <> 'a'
    and a.attname <> all(string_to_array(replace(replace(v_pk,'"',''), ' ',''),','));

  if v_update is null then
    execute format(
      'insert into public.%1$I (%2$s) select %3$s from jsonb_populate_recordset(null::public.%1$I,$1) as x on conflict (%4$s) do nothing',
      p_table,v_insert_columns,v_select_columns,v_pk
    ) using p_rows;
  else
    execute format(
      'insert into public.%1$I (%2$s) select %3$s from jsonb_populate_recordset(null::public.%1$I,$1) as x on conflict (%4$s) do update set %5$s',
      p_table,v_insert_columns,v_select_columns,v_pk,v_update
    ) using p_rows;
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function private.sge_restore_upsert(text,jsonb) from public,anon,authenticated;

create or replace function public.begin_academic_year_restore(
  p_archive_id uuid,
  p_backup_storage_path text,
  p_backup_sha256 text,
  p_backup_file_size_bytes bigint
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
  if p_archive_id is null or nullif(trim(p_backup_storage_path),'') is null
     or p_backup_storage_path not like 'restore-backups/%'
     or p_backup_sha256 is null or p_backup_sha256 !~ '^[0-9a-f]{64}$'
     or p_backup_file_size_bytes is null or p_backup_file_size_bytes <= 0
     or p_backup_file_size_bytes > 104857600 then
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

  select nullif(o.metadata->>'size','')::bigint into v_size
  from storage.objects o
  where o.bucket_id='academic-year-archives' and o.name=p_backup_storage_path;
  if not found or v_size is distinct from p_backup_file_size_bytes then
    raise exception 'A salvaguarda preventiva não existe no Storage ou o tamanho não corresponde.';
  end if;

  insert into public.academic_year_restore_runs(
    archive_id,closure_id,school_year,backup_storage_path,backup_sha256,
    backup_file_size_bytes,requested_by
  ) values (
    p_archive_id,v_archive.closure_id,v_closure.school_year,p_backup_storage_path,
    p_backup_sha256,p_backup_file_size_bytes,auth.uid()
  ) returning id into v_id;

  return jsonb_build_object('restore_id',v_id,'school_year',v_closure.school_year,'status','staging');
end;
$function$;

create or replace function public.stage_academic_year_restore_chunk(
  p_restore_id uuid,
  p_file_path text,
  p_chunk_index integer,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare
  v_status text;
  v_count integer;
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o administrador pode preparar a restauração.';
  end if;
  if p_chunk_index is null or p_chunk_index < 0
     or p_file_path is null or p_file_path !~ '^[a-zA-Z0-9_./-]+\.json$'
     or p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) > 500 then
    raise exception 'Bloco de restauro inválido (máximo de 500 registos por bloco).';
  end if;
  select r.restore_status into v_status
  from public.academic_year_restore_runs r
  join public.academic_year_archives a on a.id=r.archive_id
  where r.id=p_restore_id and r.requested_by=auth.uid()
    and exists(select 1 from jsonb_array_elements(a.manifest->'files') f
      where f->>'path'=p_file_path)
  for update of r;
  if not found or v_status <> 'staging' then
    raise exception 'Processo de restauração inexistente, encerrado ou ficheiro não declarado no manifesto.';
  end if;
  v_count:=jsonb_array_length(p_rows);
  insert into public.academic_year_restore_staging(restore_id,file_path,chunk_index,rows_data,row_count)
  values(p_restore_id,p_file_path,p_chunk_index,p_rows,v_count)
  on conflict(restore_id,file_path,chunk_index) do update
    set rows_data=excluded.rows_data,row_count=excluded.row_count,staged_at=now();
  return jsonb_build_object('file_path',p_file_path,'chunk_index',p_chunk_index,'rows',v_count);
end;
$function$;

create or replace function public.commit_academic_year_restore(p_restore_id uuid)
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
  where id=p_restore_id and requested_by=auth.uid() for update;
  if not found or v_run.restore_status <> 'staging' then
    raise exception 'Processo de restauração inexistente ou já encerrado.';
  end if;
  select * into v_archive from public.academic_year_archives
  where id=v_run.archive_id and archive_status='verified' for share;
  if not found then raise exception 'O arquivo anual deixou de estar verificado.'; end if;
  perform pg_advisory_xact_lock(hashtext(v_run.closure_id::text));
  perform 1 from public.academic_year_closures where id=v_run.closure_id for update;
  if not found then raise exception 'O processo anual deixou de existir.'; end if;
  if not exists(
    select 1 from storage.objects o
    where o.bucket_id='academic-year-archives'
      and o.name=v_run.backup_storage_path
      and nullif(o.metadata->>'size','')::bigint=v_run.backup_file_size_bytes
  ) then raise exception 'A salvaguarda preventiva deixou de estar disponível.'; end if;
  select next_school_year into v_next_year from public.academic_year_closures where id=v_run.closure_id;

  -- Impedir que um arquivo adulterado introduza alunos/notas de outro ano
  -- dentro do conjunto que será substituído.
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

revoke all on function public.begin_academic_year_restore(uuid,text,text,bigint) from public,anon;
revoke all on function public.stage_academic_year_restore_chunk(uuid,text,integer,jsonb) from public,anon;
revoke all on function public.commit_academic_year_restore(uuid) from public,anon;
grant execute on function public.begin_academic_year_restore(uuid,text,text,bigint) to authenticated;
grant execute on function public.stage_academic_year_restore_chunk(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.commit_academic_year_restore(uuid) to authenticated;
