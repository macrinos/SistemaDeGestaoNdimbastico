-- Transferência selectiva SGE: RPC VIP dedicada, sem expor service_role ao browser.
begin;

do $$
begin
  if to_regprocedure('private.is_admin_vip()') is null then
    raise exception 'A migração de transferência exige private.is_admin_vip() previamente instalada.';
  end if;
end;
$$;

create table if not exists public.sge_data_transfer_audit (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null,
  table_name text not null,
  conflict_mode text not null check (conflict_mode in ('skip','overwrite')),
  submitted_rows integer not null check (submitted_rows >= 0),
  affected_rows integer not null check (affected_rows >= 0),
  created_at timestamptz not null default now()
);

create index if not exists sge_data_transfer_audit_created_idx
  on public.sge_data_transfer_audit(created_at desc);

alter table public.sge_data_transfer_audit enable row level security;
revoke all on table public.sge_data_transfer_audit from public, anon, authenticated;
grant select on table public.sge_data_transfer_audit to service_role;
revoke all on sequence public.sge_data_transfer_audit_id_seq from public, anon, authenticated;
grant usage, select on sequence public.sge_data_transfer_audit_id_seq to service_role;

create or replace function public.sge_transfer_rows(
  p_table_name text,
  p_rows jsonb,
  p_conflict_mode text default 'skip'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table regclass;
  v_columns text;
  v_select_columns text;
  v_pk_columns text;
  v_pk_attnums smallint[];
  v_update_set text;
  v_conflict_clause text;
  v_sql text;
  v_submitted integer;
  v_affected integer;
  v_allowed_tables text[] := array[
    'cfg',
    'config',
    'school_settings',
    'alunos',
    'academic_history_students',
    'academic_history_curricula',
    'academic_history_imports',
    'academic_history_curriculum_disciplines',
    'academic_history_import_rows',
    'academic_history_import_row_archive',
    'academic_history_student_links',
    'academic_history_enrollments',
    'academic_history_grades',
    'notas',
    'historico',
    'certificado_medias_ciclo',
    'estatisticas_escolares',
    'operational_academic_years',
    'operational_year_import_batches',
    'operational_year_import_pending_reviews',
    'operational_year_roster_reconcile_batches',
    'operational_year_roster_reconcile_items',
    'operational_year_roster_reconcile_pending_reviews'
  ];
begin
  if auth.uid() is null or not private.is_admin_vip() then
    raise exception 'Apenas o Administrador VIP activo pode transferir dados.'
      using errcode = '42501';
  end if;

  if p_table_name is null or not (p_table_name = any(v_allowed_tables)) then
    raise exception 'Tabela não autorizada para transferência selectiva.'
      using errcode = '22023';
  end if;

  if p_conflict_mode not in ('skip','overwrite') then
    raise exception 'Modo de conflito inválido.' using errcode = '22023';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Os registos têm de ser enviados como uma lista JSON.'
      using errcode = '22023';
  end if;

  v_submitted := jsonb_array_length(p_rows);
  if v_submitted > 250 then
    raise exception 'Cada lote de transferência está limitado a 250 registos.'
      using errcode = '22023';
  end if;

  if v_submitted = 0 then
    return jsonb_build_object(
      'table', p_table_name,
      'submitted_rows', 0,
      'affected_rows', 0,
      'conflict_mode', p_conflict_mode
    );
  end if;

  v_table := to_regclass(format('public.%I', p_table_name));
  if v_table is null then
    raise exception 'A tabela de destino não existe: %.', p_table_name
      using errcode = '42P01';
  end if;

  select
    string_agg(format('%I', a.attname), ', ' order by a.attnum),
    string_agg(format('x.%I', a.attname), ', ' order by a.attnum)
  into v_columns, v_select_columns
  from pg_attribute a
  where a.attrelid = v_table
    and a.attnum > 0
    and not a.attisdropped
    and a.attgenerated = ''
    and a.attidentity = '';

  select
    array_agg(k.attnum::smallint order by k.ordinality),
    string_agg(format('%I', a.attname), ', ' order by k.ordinality)
  into v_pk_attnums, v_pk_columns
  from pg_index i
  cross join lateral unnest(i.indkey) with ordinality as k(attnum, ordinality)
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
  where i.indrelid = v_table
    and i.indisprimary;

  if v_columns is null or v_pk_columns is null then
    raise exception 'A tabela % não tem colunas transferíveis ou chave primária.', p_table_name
      using errcode = '22023';
  end if;

  select string_agg(format('%I = EXCLUDED.%I', a.attname, a.attname), ', ' order by a.attnum)
  into v_update_set
  from pg_attribute a
  where a.attrelid = v_table
    and a.attnum > 0
    and not a.attisdropped
    and a.attgenerated = ''
    and a.attidentity = ''
    and not (a.attnum::smallint = any(v_pk_attnums));

  if p_conflict_mode = 'overwrite' and v_update_set is not null then
    v_conflict_clause := 'ON CONFLICT (' || v_pk_columns || ') DO UPDATE SET ' || v_update_set;
  else
    -- skip deve respeitar qualquer restrição UNIQUE, não apenas a chave primária.
    v_conflict_clause := 'ON CONFLICT DO NOTHING';
  end if;

  v_sql := format(
    'INSERT INTO %s (%s) SELECT %s FROM jsonb_populate_recordset(NULL::%s, $1) AS x %s',
    v_table,
    v_columns,
    v_select_columns,
    v_table,
    v_conflict_clause
  );

  execute v_sql using p_rows;
  get diagnostics v_affected = row_count;

  insert into public.sge_data_transfer_audit (
    actor_user_id, table_name, conflict_mode, submitted_rows, affected_rows
  ) values (
    auth.uid(), p_table_name, p_conflict_mode, v_submitted, v_affected
  );

  return jsonb_build_object(
    'table', p_table_name,
    'submitted_rows', v_submitted,
    'affected_rows', v_affected,
    'conflict_mode', p_conflict_mode
  );
end;
$$;

alter function public.sge_transfer_rows(text,jsonb,text) owner to postgres;
revoke all on function public.sge_transfer_rows(text,jsonb,text) from public, anon, service_role;
grant execute on function public.sge_transfer_rows(text,jsonb,text) to authenticated;

commit;
