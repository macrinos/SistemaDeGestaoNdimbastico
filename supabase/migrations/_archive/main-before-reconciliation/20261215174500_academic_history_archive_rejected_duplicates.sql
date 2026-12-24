-- Arquivo permanente de rejeitados/duplicados fora das tabelas operacionais.
-- O relatório agrega linhas operacionais e arquivadas, preservando os totais históricos.
-- A limpeza é transaccional, idempotente e conserva a linha original integral.

alter table public.academic_history_imports
  add column if not exists row_archive_batch_id uuid not null default gen_random_uuid();

create table if not exists public.academic_history_import_row_archive (
  id uuid primary key default gen_random_uuid(),
  archive_batch_id uuid not null,
  source_import_id uuid not null,
  file_name text not null,
  file_sha256 text,
  source_system text not null,
  source_school_year text,
  source_class_code text,
  source_group text,
  source_shift text,
  parser_version text,
  import_created_at timestamptz not null,
  source_import_row_id uuid not null unique,
  source_sheet text not null,
  source_row integer not null,
  source_process_number text,
  source_process_normalized text,
  source_full_name text,
  source_name_normalized text,
  source_birth_date date,
  source_sex text,
  raw_student_data jsonb not null default '{}'::jsonb,
  match_status text not null check (match_status in ('rejected','duplicate')),
  proposed_student_id uuid,
  match_method text,
  match_score numeric,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text,
  row_created_at timestamptz not null,
  archived_at timestamptz not null default now(),
  unique (archive_batch_id, source_sheet, source_row)
);

create index if not exists academic_history_import_row_archive_batch_idx
  on public.academic_history_import_row_archive (archive_batch_id, match_status);
create index if not exists academic_history_import_row_archive_source_idx
  on public.academic_history_import_row_archive
    (source_school_year, source_class_code, source_group, source_shift);

alter table public.academic_history_import_row_archive enable row level security;
revoke all on table public.academic_history_import_row_archive from public, anon;
grant select on table public.academic_history_import_row_archive to authenticated;
drop policy if exists academic_history_import_row_archive_admin_select
  on public.academic_history_import_row_archive;
create policy academic_history_import_row_archive_admin_select
  on public.academic_history_import_row_archive
  for select to authenticated
  using (private.can_manage_academic_history());

-- Cada substituição de ficheiro inicia uma versão de arquivo distinta, mesmo que
-- o cabeçalho da importação seja reutilizado pelo mecanismo de reimportação.
create or replace function private.rotate_academic_history_archive_batch()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if old.file_sha256 is not null and new.file_sha256 is null then
    new.row_archive_batch_id := gen_random_uuid();
  end if;
  return new;
end;
$function$;

drop trigger if exists academic_history_rotate_archive_batch
  on public.academic_history_imports;
create trigger academic_history_rotate_archive_batch
before update of file_sha256 on public.academic_history_imports
for each row
execute function private.rotate_academic_history_archive_batch();

-- Copia primeiro a linha integral e só depois a remove da tabela operacional.
-- A chave source_import_row_id torna a operação idempotente.
create or replace function private.archive_academic_history_import_exceptions(p_import_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_inserted integer := 0;
  v_deleted integer := 0;
  v_rejected integer := 0;
  v_duplicates integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem arquivar excepções do Histórico Escolar.';
  end if;

  select * into v_import
    from public.academic_history_imports
   where id = p_import_id
   for update;

  if not found then
    raise exception 'Importação não encontrada para arquivo.';
  end if;

  insert into public.academic_history_import_row_archive (
    archive_batch_id, source_import_id, file_name, file_sha256, source_system,
    source_school_year, source_class_code, source_group, source_shift,
    parser_version, import_created_at, source_import_row_id, source_sheet,
    source_row, source_process_number, source_process_normalized,
    source_full_name, source_name_normalized, source_birth_date, source_sex,
    raw_student_data, match_status, proposed_student_id, match_method,
    match_score, reviewed_by, reviewed_at, review_note, row_created_at
  )
  select
    v_import.row_archive_batch_id, v_import.id, v_import.file_name,
    v_import.file_sha256, v_import.source_system, v_import.source_school_year,
    v_import.source_class_code, v_import.source_group, v_import.source_shift,
    v_import.parser_version, v_import.created_at, r.id, r.source_sheet,
    r.source_row, r.source_process_number, r.source_process_normalized,
    r.source_full_name, r.source_name_normalized, r.source_birth_date,
    r.source_sex, r.raw_student_data, r.match_status, r.proposed_student_id,
    r.match_method, r.match_score, r.reviewed_by, r.reviewed_at,
    r.review_note, r.created_at
  from public.academic_history_import_rows r
  where r.import_id = p_import_id
    and r.match_status in ('rejected','duplicate')
  on conflict (source_import_row_id) do nothing;
  get diagnostics v_inserted = row_count;

  delete from public.academic_history_import_rows r
   where r.import_id = p_import_id
     and r.match_status in ('rejected','duplicate')
     and exists (
       select 1
         from public.academic_history_import_row_archive a
        where a.source_import_row_id = r.id
          and a.archive_batch_id = v_import.row_archive_batch_id
     );
  get diagnostics v_deleted = row_count;

  select
    count(*) filter (where a.match_status='rejected')::integer,
    count(*) filter (where a.match_status='duplicate')::integer
    into v_rejected, v_duplicates
    from public.academic_history_import_row_archive a
   where a.archive_batch_id = v_import.row_archive_batch_id;

  update public.academic_history_imports
     set rejected_rows = v_rejected,
         duplicate_rows = v_duplicates,
         updated_at = now()
   where id = p_import_id;

  if v_inserted > 0 or v_deleted > 0 then
    insert into public.academic_history_audit_log
      (entity_type, entity_id, action, after_data, reason, actor_id)
    values (
      'import_row_archive', p_import_id::text, 'updated',
      jsonb_build_object(
        'archive_batch_id', v_import.row_archive_batch_id,
        'newly_archived', v_inserted,
        'removed_from_operational_tables', v_deleted,
        'rejected_rows', v_rejected,
        'duplicate_rows', v_duplicates
      ),
      'Linhas rejeitadas e duplicadas transferidas para o arquivo permanente de auditoria.',
      auth.uid()
    );
  end if;

  return jsonb_build_object(
    'archive_batch_id', v_import.row_archive_batch_id,
    'archived_new', v_inserted,
    'removed_operational', v_deleted,
    'rejected_rows', v_rejected,
    'duplicate_rows', v_duplicates
  );
end;
$function$;

revoke all on function private.archive_academic_history_import_exceptions(uuid)
  from public, anon;
grant execute on function private.archive_academic_history_import_exceptions(uuid)
  to authenticated;

-- Backfill transaccional dos registos já existentes: 266 rejeitados + 162 duplicados.
-- Se a cópia não for possível, a transacção falha e nenhuma linha é apagada.
insert into public.academic_history_import_row_archive (
  archive_batch_id, source_import_id, file_name, file_sha256, source_system,
  source_school_year, source_class_code, source_group, source_shift,
  parser_version, import_created_at, source_import_row_id, source_sheet,
  source_row, source_process_number, source_process_normalized,
  source_full_name, source_name_normalized, source_birth_date, source_sex,
  raw_student_data, match_status, proposed_student_id, match_method,
  match_score, reviewed_by, reviewed_at, review_note, row_created_at
)
select
  i.row_archive_batch_id, i.id, i.file_name, i.file_sha256, i.source_system,
  i.source_school_year, i.source_class_code, i.source_group, i.source_shift,
  i.parser_version, i.created_at, r.id, r.source_sheet, r.source_row,
  r.source_process_number, r.source_process_normalized, r.source_full_name,
  r.source_name_normalized, r.source_birth_date, r.source_sex,
  r.raw_student_data, r.match_status, r.proposed_student_id, r.match_method,
  r.match_score, r.reviewed_by, r.reviewed_at, r.review_note, r.created_at
from public.academic_history_import_rows r
join public.academic_history_imports i on i.id = r.import_id
where r.match_status in ('rejected','duplicate')
on conflict (source_import_row_id) do nothing;

delete from public.academic_history_import_rows r
where r.match_status in ('rejected','duplicate')
  and exists (
    select 1 from public.academic_history_import_row_archive a
    where a.source_import_row_id = r.id
  );

update public.academic_history_imports i
set rejected_rows = (
      select count(*)::integer from public.academic_history_import_row_archive a
      where a.archive_batch_id = i.row_archive_batch_id and a.match_status='rejected'
    ),
    duplicate_rows = (
      select count(*)::integer from public.academic_history_import_row_archive a
      where a.archive_batch_id = i.row_archive_batch_id and a.match_status='duplicate'
    ),
    updated_at = now()
where exists (
  select 1 from public.academic_history_import_row_archive a
  where a.archive_batch_id = i.row_archive_batch_id
);

-- O commit pronto arquiva as excepções depois de calcular os respectivos totais.
create or replace function public.commit_academic_history_import_ready_rows(p_import_id uuid)
returns jsonb
language plpgsql
set search_path = public, private, pg_temp
as $function$
declare
  v_original jsonb;
  v_pending integer := 0;
  v_accepted integer := 0;
  v_rejected integer := 0;
  v_duplicates integer := 0;
  v_status text;
  v_archive_batch_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem confirmar importações.';
  end if;

  select row_archive_batch_id into v_archive_batch_id
    from public.academic_history_imports
   where id = p_import_id and import_status = 'review'
   for update;
  if not found then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;

  drop table if exists pg_temp._ah_ready_hold;
  create temporary table _ah_ready_hold (
    row_id uuid primary key,
    original_status text not null,
    original_reviewed_at timestamptz,
    original_reviewed_by uuid
  ) on commit drop;

  insert into _ah_ready_hold(row_id,original_status,original_reviewed_at,original_reviewed_by)
  select id,match_status,reviewed_at,reviewed_by
  from public.academic_history_import_rows
  where import_id=p_import_id
    and match_status in ('pending','candidate','committed');

  -- O commit legado exige zero linhas pendentes. Isolamos temporariamente
  -- as linhas pendentes e as já gravadas; a operação é invisível fora da transacção.
  update public.academic_history_import_rows r
  set match_status=case when h.original_status='committed' then 'duplicate' else 'rejected' end,
      reviewed_at=coalesce(r.reviewed_at,now()),
      reviewed_by=coalesce(r.reviewed_by,auth.uid())
  from _ah_ready_hold h
  where r.id=h.row_id;

  v_original := public.commit_academic_history_import(p_import_id);

  update public.academic_history_import_rows r
  set match_status=h.original_status,
      reviewed_at=h.original_reviewed_at,
      reviewed_by=h.original_reviewed_by
  from _ah_ready_hold h
  where r.id=h.row_id;

  update public.academic_history_import_rows
  set match_status='committed'
  where import_id=p_import_id
    and match_status in ('confirmed_existing','create_new');

  select count(*) into v_pending
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status in ('pending','candidate');
  select count(*) into v_accepted
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status='committed';
  select count(*) into v_rejected
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status='rejected';
  select count(*) into v_duplicates
  from public.academic_history_import_rows
  where import_id=p_import_id and match_status='duplicate';

  v_status := case when v_pending>0 then 'partially_committed' else 'committed' end;

  update public.academic_history_imports
  set import_status=case when v_pending>0 then 'review' else 'committed' end,
      accepted_rows=v_accepted,
      rejected_rows=v_rejected,
      duplicate_rows=v_duplicates,
      committed_at=case when v_pending>0 then null else now() end,
      committed_by=case when v_pending>0 then null else auth.uid() end,
      updated_at=now()
  where id=p_import_id;

  if v_pending>0 then
    update public.academic_history_audit_log
    set action='updated',
        after_data=coalesce(after_data,'{}'::jsonb) || jsonb_build_object(
          'accepted_rows',v_accepted,
          'pending_rows',v_pending,
          'rows_skipped',v_rejected+v_duplicates
        ),
        reason='As linhas consistentes foram copiadas; aguardam-se apenas as identidades ambíguas.'
    where id=(
      select id from public.academic_history_audit_log
      where entity_type='import' and entity_id=p_import_id::text and action='committed'
      order by occurred_at desc limit 1
    );
  end if;

  perform private.archive_academic_history_import_exceptions(p_import_id);

  select
    count(*) filter (where a.match_status='rejected')::integer,
    count(*) filter (where a.match_status='duplicate')::integer
    into v_rejected, v_duplicates
    from public.academic_history_import_row_archive a
   where a.archive_batch_id = v_archive_batch_id;

  return coalesce(v_original,'{}'::jsonb) || jsonb_build_object(
    'status',v_status,
    'accepted_rows',v_accepted,
    'pending_rows',v_pending,
    'rejected_rows',v_rejected,
    'duplicate_rows',v_duplicates
  );
end;
$function$;

revoke all on function public.commit_academic_history_import_ready_rows(uuid)
  from public, anon;
grant execute on function public.commit_academic_history_import_ready_rows(uuid)
  to authenticated;

-- Relatório unificado: cada versão da importação combina linhas activas e arquivadas.
-- Versões antigas continuam identificáveis mesmo quando o cabeçalho foi reutilizado.
create or replace function public.get_academic_history_import_report()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, private, pg_temp
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar o relatório de importações.';
  end if;

  with versions as (
    select
      i.row_archive_batch_id as version_id,
      i.id as source_import_id,
      i.file_name,
      i.source_school_year,
      i.source_class_code,
      i.source_group,
      i.source_shift,
      i.created_at as import_created_at
    from public.academic_history_imports i

    union all

    select
      a.archive_batch_id as version_id,
      min(a.source_import_id::text)::uuid as source_import_id,
      max(a.file_name) as file_name,
      max(a.source_school_year) as source_school_year,
      max(a.source_class_code) as source_class_code,
      max(a.source_group) as source_group,
      max(a.source_shift) as source_shift,
      max(a.import_created_at) as import_created_at
    from public.academic_history_import_row_archive a
    where not exists (
      select 1 from public.academic_history_imports i
      where i.row_archive_batch_id = a.archive_batch_id
    )
    group by a.archive_batch_id
  ),
  all_rows as (
    select
      i.row_archive_batch_id as version_id,
      i.id as source_import_id,
      i.file_name,
      r.source_sheet,
      r.source_row,
      r.source_process_number,
      r.source_full_name,
      r.match_status,
      r.review_note
    from public.academic_history_import_rows r
    join public.academic_history_imports i on i.id = r.import_id

    union all

    select
      a.archive_batch_id as version_id,
      a.source_import_id,
      a.file_name,
      a.source_sheet,
      a.source_row,
      a.source_process_number,
      a.source_full_name,
      a.match_status,
      a.review_note
    from public.academic_history_import_row_archive a
  ),
  row_stats as (
    select
      r.version_id,
      count(*)::integer as total,
      count(*) filter (where r.match_status='committed')::integer as copied,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'classCode',v.source_class_code,
        'group',coalesce(v.source_group,'—'),
        'year',v.source_school_year
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status='rejected'
          and r.review_note ilike '%Ignorado automaticamente: aluno não encontrado na lista actual do sistema%'
      ),'[]'::jsonb) as missing,
      coalesce(jsonb_agg(jsonb_build_object(
        'sourceRow',r.source_row,
        'sourceSheet',r.source_sheet,
        'processNumber',coalesce(r.source_process_number,''),
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'status',coalesce(r.match_status,'<NULL>'),
        'reason',coalesce(nullif(btrim(r.review_note),''),'Sem motivo registado'),
        'fileName',r.file_name,
        'importId',r.source_import_id
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status is distinct from 'committed'
      ),'[]'::jsonb) as exceptions
    from all_rows r
    join versions v on v.version_id = r.version_id
    group by r.version_id
  ),
  status_stats as (
    select grouped.version_id,
      jsonb_object_agg(grouped.status_key,grouped.amount) as status_counts
    from (
      select version_id,coalesce(match_status,'<NULL>') as status_key,count(*)::integer as amount
      from all_rows
      group by version_id,coalesce(match_status,'<NULL>')
    ) grouped
    group by grouped.version_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.version_id,
    'sourceImportId',v.source_import_id,
    'fileName',v.file_name,
    'year',coalesce(v.source_school_year,''),
    'classCode',coalesce(v.source_class_code,''),
    'group',coalesce(v.source_group,''),
    'shift',coalesce(v.source_shift,''),
    'total',coalesce(rs.total,0),
    'copied',coalesce(rs.copied,0),
    'missing',coalesce(rs.missing,'[]'::jsonb),
    'statusCounts',coalesce(ss.status_counts,'{}'::jsonb),
    'exceptions',coalesce(rs.exceptions,'[]'::jsonb)
  ) order by v.source_school_year,v.source_class_code,v.source_group,v.source_shift,v.import_created_at),'[]'::jsonb)
  into v_result
  from versions v
  left join row_stats rs on rs.version_id=v.version_id
  left join status_stats ss on ss.version_id=v.version_id;

  return v_result;
end;
$function$;

revoke all on function public.get_academic_history_import_report() from public, anon;
grant execute on function public.get_academic_history_import_report() to authenticated;

