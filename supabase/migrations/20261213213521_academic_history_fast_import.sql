-- Leitura rápida e revisão em lote do Histórico Escolar.
-- pg_trgm permite encontrar nomes históricos semelhantes sem percorrer
-- integralmente a tabela para cada aluno importado.
create extension if not exists pg_trgm with schema extensions;

create index if not exists academic_history_students_name_trgm_idx
  on public.academic_history_students
  using gin (full_name_normalized extensions.gin_trgm_ops);

create or replace function public.create_academic_history_import_with_rows(
  p_metadata jsonb,
  p_rows jsonb
)
returns uuid
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_import_id uuid;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem importar históricos escolares.';
  end if;
  if coalesce(jsonb_typeof(p_rows), '') <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'O ficheiro não contém linhas de alunos para importar.';
  end if;

  v_import_id := public.create_academic_history_import(p_metadata);
  perform public.stage_academic_history_rows(v_import_id, p_rows);
  return v_import_id;
end;
$function$;

create or replace function public.get_academic_history_import_review_context(p_import_id uuid)
returns jsonb
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar a revisão automática.';
  end if;

  select jsonb_build_object(
    'import', to_jsonb(i),
    'rows', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'row_id', r.id,
          'candidates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', c.id,
              'process_number', c.process_number,
              'full_name', c.full_name,
              'process_number_normalized', c.process_number_normalized,
              'full_name_normalized', c.full_name_normalized
            ) order by
              case
                when c.process_number_normalized = r.source_process_normalized
                 and c.full_name_normalized = r.source_name_normalized then 0
                when c.process_number_normalized = r.source_process_normalized then 1
                when c.full_name_normalized = r.source_name_normalized then 2
                else 3
              end,
              extensions.similarity(c.full_name_normalized, r.source_name_normalized) desc,
              c.full_name
            )
            from (
              select s.*
              from public.academic_history_students s
              where (
                (nullif(r.source_process_normalized, '') is not null
                  and s.process_number_normalized = r.source_process_normalized)
                or
                (nullif(r.source_name_normalized, '') is not null and
                  s.full_name_normalized OPERATOR(extensions.%) r.source_name_normalized)
              )
              order by
                case
                  when s.process_number_normalized = r.source_process_normalized
                   and s.full_name_normalized = r.source_name_normalized then 0
                  when s.process_number_normalized = r.source_process_normalized then 1
                  when s.full_name_normalized = r.source_name_normalized then 2
                  else 3
                end,
                extensions.similarity(s.full_name_normalized, r.source_name_normalized) desc,
                s.full_name
              limit 30
            ) c
          ), '[]'::jsonb),
          'duplicates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'student_id', s.id,
              'full_name', s.full_name,
              'enrollment_id', e.id,
              'source_file_name', e.source_file_name,
              'source_sheet', e.source_sheet,
              'source_row', e.source_row
            ) order by e.created_at desc)
            from public.academic_history_students s
            join public.academic_history_enrollments e on e.academic_student_id = s.id
            where s.full_name_normalized = r.source_name_normalized
              and (nullif(r.source_process_normalized, '') is null
                   or s.process_number_normalized = r.source_process_normalized)
              and e.class_code = i.source_class_code
              and e.school_year = i.source_school_year
          ), '[]'::jsonb)
        )
        order by r.source_sheet, r.source_row
      ) filter (where r.id is not null),
      '[]'::jsonb
    )
  )
  into v_result
  from public.academic_history_imports i
  left join public.academic_history_import_rows r on r.import_id = i.id
  where i.id = p_import_id
  group by i.id;

  if v_result is null then
    raise exception 'Importação não encontrada.';
  end if;
  return v_result;
end;
$function$;

revoke all on function public.create_academic_history_import_with_rows(jsonb, jsonb) from public, anon;
revoke all on function public.get_academic_history_import_review_context(uuid) from public, anon;
grant execute on function public.create_academic_history_import_with_rows(jsonb, jsonb) to authenticated;
grant execute on function public.get_academic_history_import_review_context(uuid) to authenticated;


-- Permitir gravar imediatamente as linhas consistentes, mantendo em revisão
-- apenas as linhas ambíguas. Cada linha já gravada fica marcada como committed
-- e nunca volta a ser inserida numa chamada posterior.
alter table public.academic_history_import_rows
  drop constraint if exists academic_history_import_rows_match_status_check;
alter table public.academic_history_import_rows
  add constraint academic_history_import_rows_match_status_check
  check (match_status = any (array[
    'pending'::text,'candidate'::text,'confirmed_existing'::text,
    'create_new'::text,'rejected'::text,'duplicate'::text,'committed'::text
  ]));

alter table public.academic_history_import_rows
  drop constraint if exists academic_history_import_rows_review_consistency;
alter table public.academic_history_import_rows
  add constraint academic_history_import_rows_review_consistency
  check (
    (match_status = any (array[
      'confirmed_existing'::text,'create_new'::text,'rejected'::text,
      'duplicate'::text,'committed'::text
    ]) and reviewed_at is not null)
    or match_status = any (array['pending'::text,'candidate'::text])
  );

create or replace function public.commit_academic_history_import_ready_rows(p_import_id uuid)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_original jsonb;
  v_pending integer := 0;
  v_accepted integer := 0;
  v_rejected integer := 0;
  v_duplicates integer := 0;
  v_status text;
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

  -- O commit legado exige zero linhas pendentes. Isolamos temporariamente
  -- essas linhas e as já gravadas; a operação é invisível fora desta transacção.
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

  return coalesce(v_original,'{}'::jsonb) || jsonb_build_object(
    'status',v_status,
    'accepted_rows',v_accepted,
    'pending_rows',v_pending,
    'rejected_rows',v_rejected,
    'duplicate_rows',v_duplicates
  );
end;
$function$;

revoke all on function public.commit_academic_history_import_ready_rows(uuid) from public, anon;
grant execute on function public.commit_academic_history_import_ready_rows(uuid) to authenticated;
