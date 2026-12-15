-- Retira rejeitados e duplicados das tabelas operacionais sem perder a prova no relatório.
-- O arquivo conserva a linha original em JSONB e os campos usados pelo relatório.
create table private.academic_history_import_exceptions_archive (
  source_row_id uuid primary key,
  import_id uuid not null references public.academic_history_imports(id) on delete cascade,
  source_sheet text not null,
  source_row integer not null,
  source_process_number text,
  source_full_name text,
  match_status text not null check (match_status in ('rejected','duplicate')),
  review_note text,
  row_data jsonb not null,
  archived_at timestamptz not null default now(),
  archived_by uuid
);

create index academic_history_import_exceptions_archive_import_idx
  on private.academic_history_import_exceptions_archive(import_id, match_status, source_sheet, source_row);

alter table private.academic_history_import_exceptions_archive enable row level security;
revoke all on table private.academic_history_import_exceptions_archive from public, anon, authenticated;
grant select on table private.academic_history_import_exceptions_archive to authenticated;
create policy academic_history_exception_archive_admin_read
  on private.academic_history_import_exceptions_archive
  for select to authenticated
  using (private.can_manage_academic_history());

-- Ao reutilizar um cabeçalho numa reimportação, os registos arquivados da versão anterior
-- deixam de pertencer à nova versão. Cabeçalhos removidos limpam o arquivo via FK.
create or replace function private.clear_academic_history_exception_archive_on_reimport()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem substituir históricos escolares.';
  end if;
  if new.import_status = 'parsing' and old.import_status is distinct from 'parsing' then
    delete from private.academic_history_import_exceptions_archive
    where import_id = new.id;
  end if;
  return new;
end;
$function$;

revoke all on function private.clear_academic_history_exception_archive_on_reimport() from public, anon;
grant execute on function private.clear_academic_history_exception_archive_on_reimport() to authenticated;

drop trigger if exists academic_history_clear_exception_archive_on_reimport
  on public.academic_history_imports;
create trigger academic_history_clear_exception_archive_on_reimport
after update of import_status on public.academic_history_imports
for each row
execute function private.clear_academic_history_exception_archive_on_reimport();

-- Só é chamada no final do commit/revisão. A função privilegiada valida novamente o utilizador
-- e faz arquivo + eliminação numa única transacção.
create or replace function private.archive_academic_history_import_exceptions(p_import_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rejected integer := 0;
  v_duplicates integer := 0;
  v_deleted integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem arquivar excepções do histórico escolar.';
  end if;

  perform 1
    from public.academic_history_imports
   where id = p_import_id
   for update;
  if not found then
    raise exception 'Importação inexistente.';
  end if;

  select count(*) filter (where match_status='rejected'),
         count(*) filter (where match_status='duplicate')
    into v_rejected, v_duplicates
    from public.academic_history_import_rows
   where import_id = p_import_id
     and match_status in ('rejected','duplicate');

  insert into private.academic_history_import_exceptions_archive (
    source_row_id, import_id, source_sheet, source_row,
    source_process_number, source_full_name, match_status,
    review_note, row_data, archived_at, archived_by
  )
  select r.id, r.import_id, r.source_sheet, r.source_row,
         r.source_process_number, r.source_full_name, r.match_status,
         r.review_note, to_jsonb(r), now(), auth.uid()
    from public.academic_history_import_rows r
   where r.import_id = p_import_id
     and r.match_status in ('rejected','duplicate')
  on conflict (source_row_id) do nothing;

  delete from public.academic_history_import_rows
   where import_id = p_import_id
     and match_status in ('rejected','duplicate');
  get diagnostics v_deleted = row_count;

  if v_deleted <> v_rejected + v_duplicates then
    raise exception 'Falha de integridade ao arquivar excepções: esperadas %, removidas %.',
      v_rejected + v_duplicates, v_deleted;
  end if;

  return jsonb_build_object(
    'archived_rejected_rows', v_rejected,
    'archived_duplicate_rows', v_duplicates,
    'deleted_operational_rows', v_deleted
  );
end;
$function$;

revoke all on function private.archive_academic_history_import_exceptions(uuid) from public, anon;
grant execute on function private.archive_academic_history_import_exceptions(uuid) to authenticated;

-- O commit mantém a lógica original, mas arquiva as excepções depois de obter os totais.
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
  v_archived jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem confirmar importações.';
  end if;

  if not exists (
    select 1 from public.academic_history_imports
    where id = p_import_id and import_status = 'review'
    for update
  ) then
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

  -- Arquivo e remoção ocorrem na mesma transacção. Se algo falhar, nada é apagado.
  v_archived := private.archive_academic_history_import_exceptions(p_import_id);

  update public.academic_history_audit_log
  set after_data=coalesce(after_data,'{}'::jsonb) || jsonb_build_object(
        'archived_rejected_rows',coalesce((v_archived->>'archived_rejected_rows')::integer,0),
        'archived_duplicate_rows',coalesce((v_archived->>'archived_duplicate_rows')::integer,0)
      )
  where id=(
    select id from public.academic_history_audit_log
    where entity_type='import' and entity_id=p_import_id::text
      and action in ('committed','updated')
    order by occurred_at desc limit 1
  );

  if v_pending>0 then
    update public.academic_history_audit_log
    set action='updated',
        after_data=coalesce(after_data,'{}'::jsonb) || jsonb_build_object(
          'accepted_rows',v_accepted,
          'pending_rows',v_pending,
          'rows_skipped',v_rejected+v_duplicates
        ),
        reason='As linhas consistentes foram copiadas; as rejeitadas e duplicadas foram arquivadas; aguardam-se apenas as identidades ambíguas.'
    where id=(
      select id from public.academic_history_audit_log
      where entity_type='import' and entity_id=p_import_id::text and action='committed'
      order by occurred_at desc limit 1
    );
  end if;

  return coalesce(v_original,'{}'::jsonb) || jsonb_build_object(
    'status',v_status,
    'accepted_rows',v_accepted,
    'pending_rows',v_pending,
    'rejected_rows',v_rejected,
    'duplicate_rows',v_duplicates,
    'archived_rejected_rows',coalesce((v_archived->>'archived_rejected_rows')::integer,0),
    'archived_duplicate_rows',coalesce((v_archived->>'archived_duplicate_rows')::integer,0)
  );
end;
$function$;

revoke all on function public.commit_academic_history_import_ready_rows(uuid) from public, anon;
grant execute on function public.commit_academic_history_import_ready_rows(uuid) to authenticated;

-- O relatório passa a ler as linhas operacionais e o arquivo de excepções.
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

  with all_rows as (
    select r.import_id, r.source_sheet, r.source_row, r.source_process_number,
           r.source_full_name, r.match_status, r.review_note
      from public.academic_history_import_rows r
    union all
    select a.import_id, a.source_sheet, a.source_row, a.source_process_number,
           a.source_full_name, a.match_status, a.review_note
      from private.academic_history_import_exceptions_archive a
  ),
  row_stats as (
    select r.import_id,
      count(*)::integer as total,
      count(*) filter (where r.match_status='committed')::integer as copied,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'classCode',i.source_class_code,
        'group',coalesce(i.source_group,'—'),
        'year',i.source_school_year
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
        'reason',coalesce(nullif(btrim(r.review_note),''),'Sem motivo registado')
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status is distinct from 'committed'
      ),'[]'::jsonb) as exceptions
    from all_rows r
    join public.academic_history_imports i on i.id=r.import_id
    group by r.import_id
  ),
  status_stats as (
    select grouped.import_id,
      jsonb_object_agg(grouped.status_key,grouped.amount) as status_counts
    from (
      select import_id,coalesce(match_status,'<NULL>') as status_key,count(*)::integer as amount
      from all_rows
      group by import_id,coalesce(match_status,'<NULL>')
    ) grouped
    group by grouped.import_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,
    'fileName',i.file_name,
    'year',coalesce(i.source_school_year,''),
    'classCode',coalesce(i.source_class_code,''),
    'group',coalesce(i.source_group,''),
    'shift',coalesce(i.source_shift,''),
    'total',coalesce(rs.total,0),
    'copied',coalesce(rs.copied,0),
    'missing',coalesce(rs.missing,'[]'::jsonb),
    'statusCounts',coalesce(ss.status_counts,'{}'::jsonb),
    'exceptions',coalesce(rs.exceptions,'[]'::jsonb)
  ) order by i.source_school_year,i.source_class_code,i.source_group,i.source_shift,i.created_at),'[]'::jsonb)
    into v_result
    from public.academic_history_imports i
    left join row_stats rs on rs.import_id=i.id
    left join status_stats ss on ss.import_id=i.id;

  return v_result;
end;
$function$;

revoke all on function public.get_academic_history_import_report() from public, anon;
grant execute on function public.get_academic_history_import_report() to authenticated;

-- Migra também os 428 registos históricos já identificados (266 rejeitados + 162 duplicados).
-- A migração corre como proprietária da base de dados; não depende de auth.uid().
insert into private.academic_history_import_exceptions_archive (
  source_row_id, import_id, source_sheet, source_row,
  source_process_number, source_full_name, match_status,
  review_note, row_data, archived_at, archived_by
)
select r.id, r.import_id, r.source_sheet, r.source_row,
       r.source_process_number, r.source_full_name, r.match_status,
       r.review_note, to_jsonb(r), now(), null
  from public.academic_history_import_rows r
 where r.match_status in ('rejected','duplicate')
on conflict (source_row_id) do nothing;

delete from public.academic_history_import_rows
 where match_status in ('rejected','duplicate');
