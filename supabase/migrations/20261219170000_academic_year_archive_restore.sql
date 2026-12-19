-- Restauro transaccional de arquivos anuais.
-- A migração é aditiva e só cria infraestrutura; não altera dados operacionais.
create table if not exists public.academic_year_restore_jobs (
  id uuid primary key default gen_random_uuid(),
  source_archive_id uuid references public.academic_year_archives(id) on delete restrict,
  closure_id uuid not null references public.academic_year_closures(id) on delete restrict,
  school_year text not null,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_manifest jsonb not null,
  restore_point_storage_path text,
  restore_point_sha256 text check (restore_point_sha256 is null or restore_point_sha256 ~ '^[0-9a-f]{64}$'),
  restore_point_size_bytes bigint check (restore_point_size_bytes is null or restore_point_size_bytes > 0),
  restore_point_manifest jsonb,
  status text not null default 'staging' check (status in ('staging','applied','failed','cancelled')),
  reason text not null check (length(trim(reason)) >= 10),
  result_counts jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);

create index if not exists academic_year_restore_jobs_year_idx
  on public.academic_year_restore_jobs(school_year, created_at desc);
create index if not exists academic_year_restore_jobs_active_idx
  on public.academic_year_restore_jobs(created_at desc) where status = 'staging';

create table if not exists public.academic_year_restore_staging (
  restore_id uuid not null references public.academic_year_restore_jobs(id) on delete cascade,
  table_name text not null,
  chunk_index integer not null check (chunk_index >= 0),
  rows jsonb not null check (jsonb_typeof(rows) = 'array'),
  row_count integer not null check (row_count >= 0),
  created_at timestamptz not null default now(),
  primary key (restore_id, table_name, chunk_index)
);

create or replace function private.sge_block_writes_during_academic_restore()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if current_setting('app.sge_restore', true) = 'on' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if exists (
    select 1 from public.academic_year_restore_jobs
    where status = 'staging'
      and created_at > now() - interval '2 hours'
  ) then
    raise exception 'O sistema está a preparar/restaurar um Ano Lectivo. As gravações estão temporariamente bloqueadas; tente novamente dentro de instantes.'
      using errcode = '55006';
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'alunos','notas','certificado_medias_ciclo','users','profiles','teacher_permissions','teachers',
    'cfg','config','school_settings','historico','comunicados_store','chat_comunicados',
    'conversas_privadas','msgs_conversas','academic_history_curricula',
    'academic_history_curriculum_disciplines','academic_history_students','academic_history_imports',
    'academic_history_import_rows','academic_history_audit_log','academic_history_student_links','academic_history_enrollments',
    'academic_history_grades','academic_year_audit_log','academic_year_closures','academic_year_results',
    'academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots',
    'academic_history_import_row_archive','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('drop trigger if exists sge_guard_academic_year_restore on public.%I', v_table);
    execute format(
      'create trigger sge_guard_academic_year_restore before insert or update or delete on public.%I for each row execute function private.sge_block_writes_during_academic_restore()',
      v_table
    );
  end loop;
end;
$$;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'cfg','config','school_settings','academic_history_curricula',
    'academic_history_curriculum_disciplines','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('drop trigger if exists sge_reset_generation_guard on public.%I', v_table);
    execute format(
      'create trigger sge_reset_generation_guard before insert or update or delete on public.%I for each row execute function public.sge_enforce_reset_generation()',
      v_table
    );
  end loop;
end;
$$;

alter table public.academic_year_restore_jobs enable row level security;
alter table public.academic_year_restore_staging enable row level security;

drop policy if exists academic_year_restore_jobs_admin_read on public.academic_year_restore_jobs;
create policy academic_year_restore_jobs_admin_read on public.academic_year_restore_jobs
  for select to authenticated using (private.is_admin());

drop policy if exists academic_year_restore_staging_admin_read on public.academic_year_restore_staging;
create policy academic_year_restore_staging_admin_read on public.academic_year_restore_staging
  for select to authenticated using (private.is_admin());

grant select on public.academic_year_restore_jobs, public.academic_year_restore_staging to authenticated;
revoke insert, update, delete on public.academic_year_restore_jobs, public.academic_year_restore_staging from authenticated;
revoke all on public.academic_year_restore_jobs, public.academic_year_restore_staging from anon;

create or replace function private.sge_restore_staged_rows(p_restore_id uuid, p_table_name text)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public, private
as $$
  select coalesce(
    jsonb_agg(item.value order by staged.chunk_index, item.ordinality),
    '[]'::jsonb
  )
  from public.academic_year_restore_staging staged
  cross join lateral jsonb_array_elements(staged.rows) with ordinality as item(value, ordinality)
  where staged.restore_id = p_restore_id
    and staged.table_name = p_table_name;
$$;

create or replace function private.sge_restore_filter_rows(p_rows jsonb, p_field text, p_value text)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(item.value), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) as item(value)
  where item.value ->> p_field = p_value;
$$;

create or replace function private.sge_restore_upsert_table(p_table_name text, p_rows jsonb)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  allowed_tables text[] := array[
    'alunos','notas','certificado_medias_ciclo','users','profiles','teacher_permissions','teachers',
    'cfg','config','school_settings','historico','comunicados_store','chat_comunicados',
    'conversas_privadas','msgs_conversas','academic_history_curricula',
    'academic_history_curriculum_disciplines','academic_history_students','academic_history_imports',
    'academic_history_import_rows','academic_history_audit_log','academic_history_student_links','academic_history_enrollments',
    'academic_history_grades','academic_year_audit_log','academic_year_closures','academic_year_results',
    'academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots',
    'academic_history_import_row_archive','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
  v_rows jsonb := coalesce(p_rows, '[]'::jsonb);
  v_rel regclass;
  v_pk text;
  v_cols text;
  v_select text;
  v_updates text;
  v_override text := '';
  v_field text;
  v_count bigint := 0;
begin
  if not (p_table_name = any(allowed_tables)) then
    raise exception 'Tabela não autorizada para restauro: %', p_table_name;
  end if;
  if jsonb_typeof(v_rows) <> 'array' then
    raise exception 'O conteúdo de % não é uma lista JSON.', p_table_name;
  end if;
  if jsonb_array_length(v_rows) = 0 then return 0; end if;

  v_rel := to_regclass(format('public.%I', p_table_name));
  if v_rel is null then raise exception 'Tabela de restauro inexistente: %', p_table_name; end if;

  if p_table_name = 'profiles' then
    select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
    from jsonb_array_elements(v_rows) item(value)
    join auth.users auth_user on auth_user.id = nullif(item.value ->> 'id','')::uuid;
  elsif p_table_name = 'teacher_permissions' then
    select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
    from jsonb_array_elements(v_rows) item(value)
    join public.profiles profile on profile.id = nullif(item.value ->> 'user_id','')::uuid;
  end if;
  if jsonb_array_length(v_rows) = 0 then return 0; end if;

  -- Preserva os registos de auditoria, anulando apenas referências a contas Auth
  -- que já não existem. Nunca são importadas palavras-passe ou sessões.
  foreach v_field in array array[
    'created_by','updated_by','decided_by','linked_by','reviewed_by','resolved_by',
    'committed_by','rolled_back_by','imported_by','gerado_por','actor_id'
  ] loop
    if exists (
      select 1 from pg_attribute
      where attrelid = v_rel and attname = v_field and attnum > 0 and not attisdropped
    ) then
      select coalesce(jsonb_agg(
        case
          when nullif(item.value ->> v_field,'') is not null
           and not exists (
             select 1 from auth.users auth_user
             where auth_user.id = (item.value ->> v_field)::uuid
           )
          then item.value || jsonb_build_object(v_field, null)
          else item.value
        end
      ), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value);
    end if;
  end loop;

  select string_agg(format('%I', attribute.attname), ', ' order by key_column.ordinality)
    into v_pk
  from pg_index index_data
  cross join lateral unnest(index_data.indkey::smallint[]) with ordinality as key_column(attnum, ordinality)
  join pg_attribute attribute
    on attribute.attrelid = index_data.indrelid
   and attribute.attnum = key_column.attnum
  where index_data.indrelid = v_rel and index_data.indisprimary;

  select
    string_agg(format('%I', attribute.attname), ', ' order by attribute.attnum),
    string_agg(format('source_row.%I', attribute.attname), ', ' order by attribute.attnum)
    into v_cols, v_select
  from pg_attribute attribute
  where attribute.attrelid = v_rel
    and attribute.attnum > 0
    and not attribute.attisdropped
    and attribute.attgenerated = '';

  if v_pk is null or v_cols is null or v_select is null then
    raise exception 'Não foi possível identificar a chave primária/colunas de %.', p_table_name;
  end if;

  select string_agg(
    format('%1$s = EXCLUDED.%1$s', quote_ident(attribute.attname)),
    ', ' order by attribute.attnum
  ) into v_updates
  from pg_attribute attribute
  where attribute.attrelid = v_rel
    and attribute.attnum > 0
    and not attribute.attisdropped
    and attribute.attgenerated = ''
    and not exists (
      select 1
      from pg_index index_data
      cross join lateral unnest(index_data.indkey::smallint[]) as key_column(attnum)
      where index_data.indrelid = v_rel
        and index_data.indisprimary
        and key_column.attnum = attribute.attnum
    );

  if exists (
    select 1 from pg_attribute
    where attrelid = v_rel and attnum > 0 and not attisdropped and attidentity <> ''
  ) then
    v_override := ' OVERRIDING SYSTEM VALUE';
  end if;

  if p_table_name in ('academic_history_audit_log','academic_year_audit_log') or v_updates is null then
    execute format(
      'insert into public.%I (%s)%s select %s from jsonb_populate_recordset(null::public.%I, $1) as source_row on conflict (%s) do nothing',
      p_table_name, v_cols, v_override, v_select, p_table_name, v_pk
    ) using v_rows;
  else
    execute format(
      'insert into public.%I (%s)%s select %s from jsonb_populate_recordset(null::public.%I, $1) as source_row on conflict (%s) do update set %s',
      p_table_name, v_cols, v_override, v_select, p_table_name, v_pk, v_updates
    ) using v_rows;
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.begin_academic_year_restore(
  p_source_archive_id uuid,
  p_school_year text,
  p_closure_id uuid,
  p_source_sha256 text,
  p_manifest jsonb,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_archive public.academic_year_archives%rowtype;
  v_closure_year text;
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode restaurar arquivos anuais.'; end if;
  perform pg_advisory_xact_lock(hashtext('sge_academic_year_restore')::bigint);
  update public.academic_year_restore_jobs
  set status = 'cancelled',
      reason = left(reason || ' [cancelado automaticamente: processo abandonado há mais de 2 horas]', 1000)
  where status = 'staging' and created_at <= now() - interval '2 hours';
  delete from public.academic_year_restore_staging
  where restore_id in (
    select id from public.academic_year_restore_jobs
    where status = 'cancelled' and created_at <= now() - interval '2 hours'
  );
  if exists (select 1 from public.academic_year_restore_jobs where status = 'staging' and created_at > now() - interval '2 hours') then
    raise exception 'Já existe um restauro em preparação. Aguarde a sua conclusão ou cancele-o antes de iniciar outro.';
  end if;
  if length(trim(coalesce(p_reason,''))) < 10 then raise exception 'A justificação deve ter pelo menos 10 caracteres.'; end if;
  if p_school_year is null or p_closure_id is null then raise exception 'Ano Lectivo e processo de encerramento são obrigatórios.'; end if;
  if coalesce(p_manifest ->> 'schema_version','') <> '1.1.0'
     or coalesce(p_manifest ->> 'is_test_archive','false') = 'true'
     or p_manifest ->> 'school_year' <> p_school_year
     or p_manifest ->> 'closure_id' <> p_closure_id::text then
    raise exception 'O arquivo não corresponde ao formato, Ano Lectivo ou processo indicado.';
  end if;
  if coalesce(p_source_sha256,'') !~ '^[0-9a-f]{64}

  insert into public.academic_year_restore_jobs(
    source_archive_id, closure_id, school_year, source_sha256, source_manifest, reason, created_by
  ) values (
    p_source_archive_id, p_closure_id, p_school_year, p_source_sha256, p_manifest, trim(p_reason), auth.uid()
  ) returning id into v_id;

  perform set_config('app.sge_restore','on',true);
  insert into public.academic_year_audit_log(
    closure_id, entity_type, entity_id, action, reason, actor_id
  ) values (
    p_closure_id, 'academic_year_restore', v_id::text, 'restore_started', trim(p_reason), auth.uid()
  );
  return v_id;
end;
$$;

create or replace function public.attach_academic_year_restore_point(
  p_restore_id uuid,
  p_storage_path text,
  p_sha256 text,
  p_file_size_bytes bigint,
  p_manifest jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode anexar a cópia pré-restauro.'; end if;
  if coalesce(p_sha256,'') !~ '^[0-9a-f]{64}$' or coalesce(p_file_size_bytes,0) <= 0 then
    raise exception 'Metadados da cópia pré-restauro inválidos.';
  end if;
  update public.academic_year_restore_jobs
  set restore_point_storage_path = p_storage_path,
      restore_point_sha256 = p_sha256,
      restore_point_size_bytes = p_file_size_bytes,
      restore_point_manifest = p_manifest
  where id = p_restore_id
    and status = 'staging'
    and p_storage_path like ('restore-points/' || p_restore_id::text || '/%');
  if not found then raise exception 'Processo de restauro inexistente ou caminho da cópia pré-restauro inválido.'; end if;
end;
$$;

create or replace function public.stage_academic_year_restore_chunk(
  p_restore_id uuid,
  p_table_name text,
  p_chunk_index integer,
  p_rows jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  allowed_tables text[] := array[
    'alunos','notas','certificado_medias_ciclo','users','profiles','teacher_permissions','teachers',
    'cfg','config','school_settings','historico','comunicados_store','chat_comunicados',
    'conversas_privadas','msgs_conversas','academic_history_curricula',
    'academic_history_curriculum_disciplines','academic_history_students','academic_history_imports',
    'academic_history_import_rows','academic_history_audit_log','academic_history_student_links','academic_history_enrollments',
    'academic_history_grades','academic_year_audit_log','academic_year_closures','academic_year_results',
    'academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots',
    'academic_history_import_row_archive','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
  v_status text;
  v_count integer;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode preparar um restauro.'; end if;
  if not (p_table_name = any(allowed_tables)) then raise exception 'Tabela não autorizada para restauro: %', p_table_name; end if;
  if p_chunk_index < 0 or jsonb_typeof(p_rows) <> 'array' then raise exception 'Bloco de dados inválido.'; end if;
  v_count := jsonb_array_length(p_rows);
  if v_count > 100 then raise exception 'Cada bloco pode conter no máximo 100 registos.'; end if;
  select status into v_status from public.academic_year_restore_jobs
  where id = p_restore_id and restore_point_storage_path is not null
  for update;
  if v_status is distinct from 'staging' then raise exception 'O restauro não está na fase de preparação ou falta a cópia prévia.'; end if;

  insert into public.academic_year_restore_staging(restore_id, table_name, chunk_index, rows, row_count)
  values (p_restore_id, p_table_name, p_chunk_index, p_rows, v_count)
  on conflict (restore_id, table_name, chunk_index) do update
    set rows = excluded.rows, row_count = excluded.row_count, created_at = now();
  return v_count;
end;
$$;

create or replace function public.cancel_academic_year_restore(
  p_restore_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_job public.academic_year_restore_jobs%rowtype;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode cancelar um restauro.'; end if;
  select * into v_job from public.academic_year_restore_jobs where id = p_restore_id for update;
  if not found then raise exception 'Processo de restauro não encontrado.'; end if;
  if v_job.status = 'applied' then return 'applied'; end if;
  if v_job.status = 'staging' then
    update public.academic_year_restore_jobs
    set status = 'cancelled',
        reason = left(reason || E'\nCancelado: ' || coalesce(nullif(trim(p_reason),''),'operação interrompida'), 1000)
    where id = p_restore_id;
    delete from public.academic_year_restore_staging where restore_id = p_restore_id;
    perform set_config('app.sge_restore','on',true);
    insert into public.academic_year_audit_log(
      closure_id, entity_type, entity_id, action, reason, actor_id, after_data
    ) values (
      v_job.closure_id, 'academic_year_restore', p_restore_id::text, 'restore_cancelled',
      coalesce(nullif(trim(p_reason),''),'Restauro cancelado pelo administrador.'), auth.uid(),
      jsonb_build_object('school_year',v_job.school_year,'source_sha256',v_job.source_sha256)
    );
    return 'cancelled';
  end if;
  return v_job.status;
end;
$$;

create or replace function public.apply_academic_year_restore(p_restore_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_job public.academic_year_restore_jobs%rowtype;
  v_rows jsonb;
  v_count bigint;
  v_generation bigint;
  v_counts jsonb := '{}'::jsonb;
  v_required text[] := array[
    'alunos','notas','certificado_medias_ciclo','users','profiles','teacher_permissions','teachers',
    'cfg','config','school_settings','historico','comunicados_store','chat_comunicados',
    'conversas_privadas','msgs_conversas','academic_history_curricula',
    'academic_history_curriculum_disciplines','academic_history_students','academic_history_imports',
    'academic_history_import_rows','academic_history_audit_log','academic_history_student_links','academic_history_enrollments',
    'academic_history_grades','academic_year_audit_log','academic_year_closures','academic_year_results',
    'academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots',
    'academic_history_import_row_archive','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
  v_table text;
  v_year text;
  v_closure uuid;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode executar um restauro.'; end if;
  select * into v_job from public.academic_year_restore_jobs where id = p_restore_id for update;
  if not found or v_job.status <> 'staging' then raise exception 'Processo de restauro inexistente ou já executado.'; end if;
  if coalesce((v_job.source_manifest -> 'counts' ->> 'operacional/alunos.json')::integer, 0) <= 0
     or coalesce((v_job.source_manifest -> 'counts' ->> 'encerramento/processo.json')::integer, 0) <> 1 then
    raise exception 'O arquivo não contém uma lista de alunos e um processo anual íntegros.';
  end if;
  if v_job.restore_point_storage_path is null or v_job.restore_point_sha256 is null then
    raise exception 'A cópia pré-restauro verificada tem de estar guardada antes do restauro.';
  end if;
  foreach v_table in array v_required loop
    if not exists (
      select 1 from public.academic_year_restore_staging
      where restore_id = p_restore_id and table_name = v_table
    ) then raise exception 'O arquivo está incompleto: falta preparar a tabela %.', v_table; end if;
  end loop;
  v_year := v_job.school_year;
  v_closure := v_job.closure_id;
  perform set_config('app.sge_restore','on',true);

  -- Bloqueia escritas concorrentes nestas tabelas durante a transacção de reposição.
  lock table
    public.alunos, public.notas, public.certificado_medias_ciclo,
    public.users, public.profiles, public.teacher_permissions, public.teachers,
    public.cfg, public.config, public.school_settings, public.historico,
    public.comunicados_store, public.chat_comunicados, public.conversas_privadas, public.msgs_conversas,
    public.academic_history_curricula, public.academic_history_curriculum_disciplines,
    public.academic_history_students, public.academic_history_imports, public.academic_history_import_rows,
    public.academic_history_audit_log, public.academic_year_audit_log, public.academic_history_student_links, public.academic_history_enrollments, public.academic_history_grades,
    public.academic_year_closures, public.academic_year_results, public.academic_year_identity_reviews,
    public.academic_year_transitions, public.academic_year_test_snapshots,
    public.academic_history_import_row_archive, public.operational_academic_years,
    public.operational_year_import_batches, public.operational_year_import_pending_reviews,
    public.operational_year_roster_reconcile_batches, public.operational_year_roster_reconcile_items,
    public.operational_year_roster_reconcile_pending_reviews, public.estatisticas_escolares
  in share row exclusive mode;

  -- Reposição estritamente limitada ao Ano Lectivo seleccionado.
  delete from public.academic_history_grades g
   using public.academic_history_enrollments e
   where g.enrollment_id = e.id and e.school_year = v_year;
  delete from public.academic_history_enrollments where school_year = v_year;
  delete from public.academic_history_student_links where current_school_year = v_year;
  delete from public.academic_history_import_rows
   where import_id in (select id from public.academic_history_imports where source_school_year = v_year);
  delete from public.academic_history_imports where source_school_year = v_year;
  delete from public.academic_history_import_row_archive where source_school_year = v_year;

  delete from public.operational_year_import_pending_reviews where school_year = v_year;
  delete from public.operational_year_roster_reconcile_items
   where batch_id in (select batch_id from public.operational_year_roster_reconcile_batches where school_year = v_year);
  delete from public.operational_year_roster_reconcile_pending_reviews where school_year = v_year;
  delete from public.operational_year_roster_reconcile_batches where school_year = v_year;
  delete from public.operational_year_import_batches where school_year = v_year;
  delete from public.operational_academic_years where school_year = v_year;

  delete from public.alunos where data ->> 'anoLectivo' = v_year;
  delete from public.notas where data ->> 'anoLectivo' = v_year;
  delete from public.certificado_medias_ciclo where ano_lectivo = v_year;
  delete from public.estatisticas_escolares where ano_lectivo = v_year;

  delete from public.academic_year_results where closure_id = v_closure;
  delete from public.academic_year_identity_reviews where closure_id = v_closure;
  delete from public.academic_year_transitions where closure_id = v_closure;
  delete from public.academic_year_test_snapshots where closure_id = v_closure;
  delete from public.cfg where id = '__cn_decisoes_' || v_year;

  -- Identidades/currículos primeiro; depois matrículas, classificações e dados operacionais.
  foreach v_table in array array[
    'academic_history_curricula','academic_history_curriculum_disciplines','academic_history_students',
    'academic_history_imports','academic_history_import_rows','academic_history_audit_log','academic_history_student_links',
    'academic_history_enrollments','academic_history_grades','alunos','notas','certificado_medias_ciclo',
    'school_settings','config','cfg','users','teachers','profiles','teacher_permissions',
    'comunicados_store','chat_comunicados','conversas_privadas','msgs_conversas',
    'academic_year_closures','academic_year_audit_log','academic_year_results','academic_year_identity_reviews',
    'academic_year_transitions','academic_year_test_snapshots','academic_history_import_row_archive',
    'operational_academic_years','operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares','historico'
  ] loop
    v_rows := private.sge_restore_staged_rows(p_restore_id, v_table);

    if v_table = 'academic_history_curricula' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'id' in (
        select enrollment.value ->> 'curriculum_id'
        from jsonb_array_elements(private.sge_restore_staged_rows(p_restore_id,'academic_history_enrollments')) enrollment(value)
        where enrollment.value ->> 'school_year' = v_year
      );
    elsif v_table = 'academic_history_curriculum_disciplines' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'curriculum_id' in (
        select enrollment.value ->> 'curriculum_id'
        from jsonb_array_elements(private.sge_restore_staged_rows(p_restore_id,'academic_history_enrollments')) enrollment(value)
        where enrollment.value ->> 'school_year' = v_year
      );
    elsif v_table = 'cfg' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'id' in (
        'main','config_permissoes_professores','desistidos_bloqueio','__cn_decisoes_' || v_year
      );
    elsif v_table = 'notas' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value -> 'data' ->> 'anoLectivo' = v_year;
    elsif v_table = 'certificado_medias_ciclo' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'ano_lectivo', v_year);
    elsif v_table = 'academic_history_imports' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'source_school_year', v_year);
    elsif v_table = 'academic_history_import_rows' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'import_id' in (
        select id::text from public.academic_history_imports where source_school_year = v_year
      );
    elsif v_table = 'academic_history_student_links' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'current_school_year', v_year);
    elsif v_table = 'academic_history_enrollments' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'school_year', v_year);
    elsif v_table = 'academic_history_grades' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'enrollment_id' in (
        select id::text from public.academic_history_enrollments where school_year = v_year
      );
    elsif v_table = 'academic_year_closures' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'id', v_closure::text);
    elsif v_table in ('academic_year_results','academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots') then
      v_rows := private.sge_restore_filter_rows(v_rows, 'closure_id', v_closure::text);
    elsif v_table = 'academic_history_import_row_archive' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'source_school_year', v_year);
    elsif v_table in (
      'operational_academic_years','operational_year_import_batches',
      'operational_year_import_pending_reviews','operational_year_roster_reconcile_batches',
      'operational_year_roster_reconcile_pending_reviews'
    ) then
      v_rows := private.sge_restore_filter_rows(v_rows, 'school_year', v_year);
    elsif v_table = 'estatisticas_escolares' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'ano_lectivo', v_year);
    end if;

    v_count := private.sge_restore_upsert_table(v_table, v_rows);
    v_counts := v_counts || jsonb_build_object(v_table, v_count);
  end loop;

  -- A aplicação regressa explicitamente ao ano arquivado como ano operacional.
  -- O arquivo guarda a fotografia completa de cfg/main, mas esta pode ter sido
  -- capturada depois de preparada a transição para o ano seguinte.
  update public.cfg
  set data = jsonb_set(data, '{v,ano}', to_jsonb(v_year), true),
      updated_at = now()
  where id = 'main';

  update public.academic_year_restore_jobs
  set status = 'applied', result_counts = v_counts, applied_at = now()
  where id = p_restore_id;

  insert into public.academic_year_audit_log(
    closure_id, entity_type, entity_id, action, reason, actor_id, after_data
  ) values (
    v_closure, 'academic_year_restore', p_restore_id::text, 'restore_applied',
    v_job.reason, auth.uid(),
    jsonb_build_object(
      'school_year', v_year,
      'source_sha256', v_job.source_sha256,
      'restore_point_sha256', v_job.restore_point_sha256,
      'result_counts', v_counts
    )
  );
  delete from public.academic_year_restore_staging where restore_id = p_restore_id;
  -- Incrementa a geração global para que todos os dispositivos invalidem caches antigos
  -- antes de voltarem a sincronizar; impede que notas locais antigas reescrevam o arquivo.
  update public.sge_system_reset_state
  set generation = generation + 1,
      reset_at = now(),
      reset_by = auth.uid(),
      report = coalesce(report,'{}'::jsonb) || jsonb_build_object(
        'last_operation','academic_year_restore',
        'restore_id',p_restore_id,
        'school_year',v_year,
        'source_sha256',v_job.source_sha256,
        'restore_point_sha256',v_job.restore_point_sha256,
        'counts',v_counts
      )
  where id = true
  returning generation into v_generation;
  if v_generation is null then raise exception 'Não foi possível actualizar a geração de sincronização após o restauro.'; end if;
  return jsonb_build_object('restore_id', p_restore_id, 'school_year', v_year, 'generation',v_generation, 'counts', v_counts);
end;
$$;

revoke all on function private.sge_restore_staged_rows(uuid,text) from public, anon, authenticated;
revoke all on function private.sge_restore_filter_rows(jsonb,text,text) from public, anon, authenticated;
revoke all on function private.sge_restore_upsert_table(text,jsonb) from public, anon, authenticated;
revoke all on function public.begin_academic_year_restore(uuid,text,uuid,text,jsonb,text) from public, anon;
revoke all on function public.attach_academic_year_restore_point(uuid,text,text,bigint,jsonb) from public, anon;
revoke all on function public.stage_academic_year_restore_chunk(uuid,text,integer,jsonb) from public, anon;
revoke all on function public.apply_academic_year_restore(uuid) from public, anon;
revoke all on function public.cancel_academic_year_restore(uuid,text) from public, anon;
revoke all on function private.sge_block_writes_during_academic_restore() from public, anon, authenticated;
grant execute on function public.begin_academic_year_restore(uuid,text,uuid,text,jsonb,text) to authenticated;
grant execute on function public.attach_academic_year_restore_point(uuid,text,text,bigint,jsonb) to authenticated;
grant execute on function public.stage_academic_year_restore_chunk(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.apply_academic_year_restore(uuid) to authenticated;
grant execute on function public.cancel_academic_year_restore(uuid,text) to authenticated;

comment on table public.academic_year_restore_jobs is 'Processos auditáveis de reposição de arquivos anuais, com cópia prévia do estado actual.';
comment on table public.academic_year_restore_staging is 'Blocos temporários validados de dados de um arquivo anual antes da reposição transaccional.';
 then
    raise exception 'SHA-256 do arquivo inválido.';
  end if;
  if p_source_archive_id is not null then
    select * into v_archive
    from public.academic_year_archives
    where id = p_source_archive_id and archive_status = 'verified';
    if not found then raise exception 'O arquivo de origem não existe ou não está verificado no Supabase.'; end if;
    if v_archive.is_test_archive or v_archive.sha256 <> p_source_sha256 or v_archive.closure_id <> p_closure_id then
      raise exception 'Os metadados do arquivo de origem não correspondem ao ZIP validado.';
    end if;
  end if;

  insert into public.academic_year_restore_jobs(
    source_archive_id, closure_id, school_year, source_sha256, source_manifest, reason, created_by
  ) values (
    p_source_archive_id, p_closure_id, p_school_year, p_source_sha256, p_manifest, trim(p_reason), auth.uid()
  ) returning id into v_id;

  perform set_config('app.sge_restore','on',true);
  insert into public.academic_year_audit_log(
    closure_id, entity_type, entity_id, action, reason, actor_id
  ) values (
    p_closure_id, 'academic_year_restore', v_id::text, 'restore_started', trim(p_reason), auth.uid()
  );
  return v_id;
end;
$$;

create or replace function public.attach_academic_year_restore_point(
  p_restore_id uuid,
  p_storage_path text,
  p_sha256 text,
  p_file_size_bytes bigint,
  p_manifest jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode anexar a cópia pré-restauro.'; end if;
  if coalesce(p_sha256,'') !~ '^[0-9a-f]{64}$' or coalesce(p_file_size_bytes,0) <= 0 then
    raise exception 'Metadados da cópia pré-restauro inválidos.';
  end if;
  update public.academic_year_restore_jobs
  set restore_point_storage_path = p_storage_path,
      restore_point_sha256 = p_sha256,
      restore_point_size_bytes = p_file_size_bytes,
      restore_point_manifest = p_manifest
  where id = p_restore_id
    and status = 'staging'
    and p_storage_path like ('restore-points/' || p_restore_id::text || '/%');
  if not found then raise exception 'Processo de restauro inexistente ou caminho da cópia pré-restauro inválido.'; end if;
end;
$$;

create or replace function public.stage_academic_year_restore_chunk(
  p_restore_id uuid,
  p_table_name text,
  p_chunk_index integer,
  p_rows jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  allowed_tables text[] := array[
    'alunos','notas','certificado_medias_ciclo','users','profiles','teacher_permissions','teachers',
    'cfg','config','school_settings','historico','comunicados_store','chat_comunicados',
    'conversas_privadas','msgs_conversas','academic_history_curricula',
    'academic_history_curriculum_disciplines','academic_history_students','academic_history_imports',
    'academic_history_import_rows','academic_history_audit_log','academic_history_student_links','academic_history_enrollments',
    'academic_history_grades','academic_year_audit_log','academic_year_closures','academic_year_results',
    'academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots',
    'academic_history_import_row_archive','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
  v_status text;
  v_count integer;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode preparar um restauro.'; end if;
  if not (p_table_name = any(allowed_tables)) then raise exception 'Tabela não autorizada para restauro: %', p_table_name; end if;
  if p_chunk_index < 0 or jsonb_typeof(p_rows) <> 'array' then raise exception 'Bloco de dados inválido.'; end if;
  v_count := jsonb_array_length(p_rows);
  if v_count > 100 then raise exception 'Cada bloco pode conter no máximo 100 registos.'; end if;
  select status into v_status from public.academic_year_restore_jobs
  where id = p_restore_id and restore_point_storage_path is not null
  for update;
  if v_status is distinct from 'staging' then raise exception 'O restauro não está na fase de preparação ou falta a cópia prévia.'; end if;

  insert into public.academic_year_restore_staging(restore_id, table_name, chunk_index, rows, row_count)
  values (p_restore_id, p_table_name, p_chunk_index, p_rows, v_count)
  on conflict (restore_id, table_name, chunk_index) do update
    set rows = excluded.rows, row_count = excluded.row_count, created_at = now();
  return v_count;
end;
$$;

create or replace function public.cancel_academic_year_restore(
  p_restore_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_job public.academic_year_restore_jobs%rowtype;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode cancelar um restauro.'; end if;
  select * into v_job from public.academic_year_restore_jobs where id = p_restore_id for update;
  if not found then raise exception 'Processo de restauro não encontrado.'; end if;
  if v_job.status = 'applied' then return 'applied'; end if;
  if v_job.status = 'staging' then
    update public.academic_year_restore_jobs
    set status = 'cancelled',
        reason = left(reason || E'\nCancelado: ' || coalesce(nullif(trim(p_reason),''),'operação interrompida'), 1000)
    where id = p_restore_id;
    delete from public.academic_year_restore_staging where restore_id = p_restore_id;
    perform set_config('app.sge_restore','on',true);
    insert into public.academic_year_audit_log(
      closure_id, entity_type, entity_id, action, reason, actor_id, after_data
    ) values (
      v_job.closure_id, 'academic_year_restore', p_restore_id::text, 'restore_cancelled',
      coalesce(nullif(trim(p_reason),''),'Restauro cancelado pelo administrador.'), auth.uid(),
      jsonb_build_object('school_year',v_job.school_year,'source_sha256',v_job.source_sha256)
    );
    return 'cancelled';
  end if;
  return v_job.status;
end;
$$;

create or replace function public.apply_academic_year_restore(p_restore_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_job public.academic_year_restore_jobs%rowtype;
  v_rows jsonb;
  v_count bigint;
  v_generation bigint;
  v_counts jsonb := '{}'::jsonb;
  v_required text[] := array[
    'alunos','notas','certificado_medias_ciclo','users','profiles','teacher_permissions','teachers',
    'cfg','config','school_settings','historico','comunicados_store','chat_comunicados',
    'conversas_privadas','msgs_conversas','academic_history_curricula',
    'academic_history_curriculum_disciplines','academic_history_students','academic_history_imports',
    'academic_history_import_rows','academic_history_audit_log','academic_history_student_links','academic_history_enrollments',
    'academic_history_grades','academic_year_audit_log','academic_year_closures','academic_year_results',
    'academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots',
    'academic_history_import_row_archive','operational_academic_years',
    'operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares'
  ];
  v_table text;
  v_year text;
  v_closure uuid;
begin
  if not private.is_admin() then raise exception 'Apenas o administrador pode executar um restauro.'; end if;
  select * into v_job from public.academic_year_restore_jobs where id = p_restore_id for update;
  if not found or v_job.status <> 'staging' then raise exception 'Processo de restauro inexistente ou já executado.'; end if;
  if coalesce((v_job.source_manifest -> 'counts' ->> 'operacional/alunos.json')::integer, 0) <= 0
     or coalesce((v_job.source_manifest -> 'counts' ->> 'encerramento/processo.json')::integer, 0) <> 1 then
    raise exception 'O arquivo não contém uma lista de alunos e um processo anual íntegros.';
  end if;
  if v_job.restore_point_storage_path is null or v_job.restore_point_sha256 is null then
    raise exception 'A cópia pré-restauro verificada tem de estar guardada antes do restauro.';
  end if;
  foreach v_table in array v_required loop
    if not exists (
      select 1 from public.academic_year_restore_staging
      where restore_id = p_restore_id and table_name = v_table
    ) then raise exception 'O arquivo está incompleto: falta preparar a tabela %.', v_table; end if;
  end loop;
  v_year := v_job.school_year;
  v_closure := v_job.closure_id;
  perform set_config('app.sge_restore','on',true);

  -- Bloqueia escritas concorrentes nestas tabelas durante a transacção de reposição.
  lock table
    public.alunos, public.notas, public.certificado_medias_ciclo,
    public.users, public.profiles, public.teacher_permissions, public.teachers,
    public.cfg, public.config, public.school_settings, public.historico,
    public.comunicados_store, public.chat_comunicados, public.conversas_privadas, public.msgs_conversas,
    public.academic_history_curricula, public.academic_history_curriculum_disciplines,
    public.academic_history_students, public.academic_history_imports, public.academic_history_import_rows,
    public.academic_history_audit_log, public.academic_year_audit_log, public.academic_history_student_links, public.academic_history_enrollments, public.academic_history_grades,
    public.academic_year_closures, public.academic_year_results, public.academic_year_identity_reviews,
    public.academic_year_transitions, public.academic_year_test_snapshots,
    public.academic_history_import_row_archive, public.operational_academic_years,
    public.operational_year_import_batches, public.operational_year_import_pending_reviews,
    public.operational_year_roster_reconcile_batches, public.operational_year_roster_reconcile_items,
    public.operational_year_roster_reconcile_pending_reviews, public.estatisticas_escolares
  in share row exclusive mode;

  -- Reposição estritamente limitada ao Ano Lectivo seleccionado.
  delete from public.academic_history_grades g
   using public.academic_history_enrollments e
   where g.enrollment_id = e.id and e.school_year = v_year;
  delete from public.academic_history_enrollments where school_year = v_year;
  delete from public.academic_history_student_links where current_school_year = v_year;
  delete from public.academic_history_import_rows
   where import_id in (select id from public.academic_history_imports where source_school_year = v_year);
  delete from public.academic_history_imports where source_school_year = v_year;
  delete from public.academic_history_import_row_archive where source_school_year = v_year;

  delete from public.operational_year_import_pending_reviews where school_year = v_year;
  delete from public.operational_year_roster_reconcile_items
   where batch_id in (select batch_id from public.operational_year_roster_reconcile_batches where school_year = v_year);
  delete from public.operational_year_roster_reconcile_pending_reviews where school_year = v_year;
  delete from public.operational_year_roster_reconcile_batches where school_year = v_year;
  delete from public.operational_year_import_batches where school_year = v_year;
  delete from public.operational_academic_years where school_year = v_year;

  delete from public.alunos where data ->> 'anoLectivo' = v_year;
  delete from public.notas where data ->> 'anoLectivo' = v_year;
  delete from public.certificado_medias_ciclo where ano_lectivo = v_year;
  delete from public.estatisticas_escolares where ano_lectivo = v_year;

  delete from public.academic_year_results where closure_id = v_closure;
  delete from public.academic_year_identity_reviews where closure_id = v_closure;
  delete from public.academic_year_transitions where closure_id = v_closure;
  delete from public.academic_year_test_snapshots where closure_id = v_closure;
  delete from public.cfg where id = '__cn_decisoes_' || v_year;

  -- Identidades/currículos primeiro; depois matrículas, classificações e dados operacionais.
  foreach v_table in array array[
    'academic_history_curricula','academic_history_curriculum_disciplines','academic_history_students',
    'academic_history_imports','academic_history_import_rows','academic_history_audit_log','academic_history_student_links',
    'academic_history_enrollments','academic_history_grades','alunos','notas','certificado_medias_ciclo',
    'school_settings','config','cfg','users','teachers','profiles','teacher_permissions',
    'comunicados_store','chat_comunicados','conversas_privadas','msgs_conversas',
    'academic_year_closures','academic_year_audit_log','academic_year_results','academic_year_identity_reviews',
    'academic_year_transitions','academic_year_test_snapshots','academic_history_import_row_archive',
    'operational_academic_years','operational_year_import_batches','operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches','operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews','estatisticas_escolares','historico'
  ] loop
    v_rows := private.sge_restore_staged_rows(p_restore_id, v_table);

    if v_table = 'academic_history_curricula' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'id' in (
        select enrollment.value ->> 'curriculum_id'
        from jsonb_array_elements(private.sge_restore_staged_rows(p_restore_id,'academic_history_enrollments')) enrollment(value)
        where enrollment.value ->> 'school_year' = v_year
      );
    elsif v_table = 'academic_history_curriculum_disciplines' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'curriculum_id' in (
        select enrollment.value ->> 'curriculum_id'
        from jsonb_array_elements(private.sge_restore_staged_rows(p_restore_id,'academic_history_enrollments')) enrollment(value)
        where enrollment.value ->> 'school_year' = v_year
      );
    elsif v_table = 'cfg' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'id' in (
        'main','config_permissoes_professores','desistidos_bloqueio','__cn_decisoes_' || v_year
      );
    elsif v_table = 'notas' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value -> 'data' ->> 'anoLectivo' = v_year;
    elsif v_table = 'certificado_medias_ciclo' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'ano_lectivo', v_year);
    elsif v_table = 'academic_history_imports' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'source_school_year', v_year);
    elsif v_table = 'academic_history_import_rows' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'import_id' in (
        select id::text from public.academic_history_imports where source_school_year = v_year
      );
    elsif v_table = 'academic_history_student_links' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'current_school_year', v_year);
    elsif v_table = 'academic_history_enrollments' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'school_year', v_year);
    elsif v_table = 'academic_history_grades' then
      select coalesce(jsonb_agg(item.value), '[]'::jsonb) into v_rows
      from jsonb_array_elements(v_rows) item(value)
      where item.value ->> 'enrollment_id' in (
        select id::text from public.academic_history_enrollments where school_year = v_year
      );
    elsif v_table = 'academic_year_closures' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'id', v_closure::text);
    elsif v_table in ('academic_year_results','academic_year_identity_reviews','academic_year_transitions','academic_year_test_snapshots') then
      v_rows := private.sge_restore_filter_rows(v_rows, 'closure_id', v_closure::text);
    elsif v_table = 'academic_history_import_row_archive' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'source_school_year', v_year);
    elsif v_table in (
      'operational_academic_years','operational_year_import_batches',
      'operational_year_import_pending_reviews','operational_year_roster_reconcile_batches',
      'operational_year_roster_reconcile_pending_reviews'
    ) then
      v_rows := private.sge_restore_filter_rows(v_rows, 'school_year', v_year);
    elsif v_table = 'estatisticas_escolares' then
      v_rows := private.sge_restore_filter_rows(v_rows, 'ano_lectivo', v_year);
    end if;

    v_count := private.sge_restore_upsert_table(v_table, v_rows);
    v_counts := v_counts || jsonb_build_object(v_table, v_count);
  end loop;

  -- A aplicação regressa explicitamente ao ano arquivado como ano operacional.
  -- O arquivo guarda a fotografia completa de cfg/main, mas esta pode ter sido
  -- capturada depois de preparada a transição para o ano seguinte.
  update public.cfg
  set data = jsonb_set(data, '{v,ano}', to_jsonb(v_year), true),
      updated_at = now()
  where id = 'main';

  update public.academic_year_restore_jobs
  set status = 'applied', result_counts = v_counts, applied_at = now()
  where id = p_restore_id;

  insert into public.academic_year_audit_log(
    closure_id, entity_type, entity_id, action, reason, actor_id, after_data
  ) values (
    v_closure, 'academic_year_restore', p_restore_id::text, 'restore_applied',
    v_job.reason, auth.uid(),
    jsonb_build_object(
      'school_year', v_year,
      'source_sha256', v_job.source_sha256,
      'restore_point_sha256', v_job.restore_point_sha256,
      'result_counts', v_counts
    )
  );
  delete from public.academic_year_restore_staging where restore_id = p_restore_id;
  -- Incrementa a geração global para que todos os dispositivos invalidem caches antigos
  -- antes de voltarem a sincronizar; impede que notas locais antigas reescrevam o arquivo.
  update public.sge_system_reset_state
  set generation = generation + 1,
      reset_at = now(),
      reset_by = auth.uid(),
      report = coalesce(report,'{}'::jsonb) || jsonb_build_object(
        'last_operation','academic_year_restore',
        'restore_id',p_restore_id,
        'school_year',v_year,
        'source_sha256',v_job.source_sha256,
        'restore_point_sha256',v_job.restore_point_sha256,
        'counts',v_counts
      )
  where id = true
  returning generation into v_generation;
  if v_generation is null then raise exception 'Não foi possível actualizar a geração de sincronização após o restauro.'; end if;
  return jsonb_build_object('restore_id', p_restore_id, 'school_year', v_year, 'generation',v_generation, 'counts', v_counts);
end;
$$;

revoke all on function private.sge_restore_staged_rows(uuid,text) from public, anon, authenticated;
revoke all on function private.sge_restore_filter_rows(jsonb,text,text) from public, anon, authenticated;
revoke all on function private.sge_restore_upsert_table(text,jsonb) from public, anon, authenticated;
revoke all on function public.begin_academic_year_restore(uuid,text,uuid,text,jsonb,text) from public, anon;
revoke all on function public.attach_academic_year_restore_point(uuid,text,text,bigint,jsonb) from public, anon;
revoke all on function public.stage_academic_year_restore_chunk(uuid,text,integer,jsonb) from public, anon;
revoke all on function public.apply_academic_year_restore(uuid) from public, anon;
revoke all on function public.cancel_academic_year_restore(uuid,text) from public, anon;
revoke all on function private.sge_block_writes_during_academic_restore() from public, anon, authenticated;
grant execute on function public.begin_academic_year_restore(uuid,text,uuid,text,jsonb,text) to authenticated;
grant execute on function public.attach_academic_year_restore_point(uuid,text,text,bigint,jsonb) to authenticated;
grant execute on function public.stage_academic_year_restore_chunk(uuid,text,integer,jsonb) to authenticated;
grant execute on function public.apply_academic_year_restore(uuid) to authenticated;
grant execute on function public.cancel_academic_year_restore(uuid,text) to authenticated;

comment on table public.academic_year_restore_jobs is 'Processos auditáveis de reposição de arquivos anuais, com cópia prévia do estado actual.';
comment on table public.academic_year_restore_staging is 'Blocos temporários validados de dados de um arquivo anual antes da reposição transaccional.';
