-- Fundação persistente para o encerramento, arquivo e transição anual.
-- Esta migração é aditiva: não altera nem elimina dados operacionais existentes.

create table if not exists public.academic_year_closures (
  id uuid primary key default gen_random_uuid(),
  school_year text not null,
  next_school_year text not null,
  closure_version integer not null default 1 check (closure_version > 0),
  status text not null default 'draft'
    check (status in ('draft','validating','blocked','results_consolidated','archived','reviewing','transition_ready','opened','reopened','superseded')),
  previous_version_id uuid references public.academic_year_closures(id) on delete restrict,
  source_snapshot_sha256 text check (source_snapshot_sha256 is null or source_snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  source_counts jsonb not null default '{}'::jsonb,
  result_counts jsonb not null default '{}'::jsonb,
  validation_report jsonb not null default '{}'::jsonb,
  council_decisions_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(council_decisions_snapshot)='array'),
  started_at timestamptz not null default now(),
  results_consolidated_at timestamptz,
  archived_at timestamptz,
  opened_at timestamptz,
  reopened_at timestamptz,
  reopen_reason text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_year, closure_version)
);

-- Só pode existir um processo de trabalho activo por ano.
-- Versões já arquivadas permanecem preservadas e podem coexistir com a versão reaberta.
create unique index if not exists academic_year_closures_one_active_version
  on public.academic_year_closures(school_year)
  where status in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready','reopened');

create index if not exists academic_year_closures_status_idx
  on public.academic_year_closures(status, school_year);

create table if not exists public.academic_year_results (
  id uuid primary key default gen_random_uuid(),
  closure_id uuid not null references public.academic_year_closures(id) on delete restrict,
  current_student_id text not null,
  academic_student_id uuid references public.academic_history_students(id) on delete restrict,
  identity_status text not null default 'pending'
    check (identity_status in ('pending','linked','created_new','ambiguous')),
  process_number text,
  student_name text not null,
  class_code text not null,
  group_name text,
  shift text,
  foreign_language text,
  final_status text not null
    check (final_status in ('aprovado','reprovado','recurso','transferido','desistente','anulado','por_apurar')),
  is_finalist boolean not null default false,
  result_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (closure_id, current_student_id)
);

create table if not exists public.academic_year_identity_reviews (
  id uuid primary key default gen_random_uuid(),
  closure_id uuid not null references public.academic_year_closures(id) on delete restrict,
  current_student_id text not null,
  candidate_student_ids uuid[] not null default '{}'::uuid[],
  selected_academic_student_id uuid references public.academic_history_students(id) on delete restrict,
  resolution_type text check (resolution_type is null or resolution_type in ('link_existing','create_new')),
  review_status text not null default 'pending'
    check (review_status in ('pending','resolved','rejected')),
  decision_note text,
  created_by uuid references auth.users(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (closure_id, current_student_id)
);

create index if not exists academic_year_identity_reviews_status_idx
  on public.academic_year_identity_reviews(closure_id, review_status);

create index if not exists academic_year_results_class_idx
  on public.academic_year_results(closure_id, class_code, group_name);

create index if not exists academic_year_results_status_idx
  on public.academic_year_results(closure_id, final_status);

create table if not exists public.academic_year_transitions (
  id uuid primary key default gen_random_uuid(),
  closure_id uuid not null references public.academic_year_closures(id) on delete restrict,
  current_student_id text not null,
  from_class text not null,
  to_class text,
  transition_type text not null
    check (transition_type in ('promote','repeat','finalist','manual_review','transfer','dropout','void','pending')),
  review_status text not null default 'not_required'
    check (review_status in ('not_required','pending','approved','rejected')),
  destination_group text,
  destination_shift text,
  new_student_id text,
  decision_reason text,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (closure_id, current_student_id)
);

create index if not exists academic_year_transitions_review_idx
  on public.academic_year_transitions(closure_id, review_status, transition_type);

create table if not exists public.academic_year_archives (
  id uuid primary key default gen_random_uuid(),
  closure_id uuid not null references public.academic_year_closures(id) on delete restrict,
  storage_bucket text not null default 'academic-year-archives',
  storage_path text not null unique,
  file_name text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_size_bytes bigint not null check (file_size_bytes > 0),
  manifest jsonb not null default '{}'::jsonb,
  archive_status text not null default 'uploaded'
    check (archive_status in ('uploaded','verified','failed')),
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists academic_year_archives_closure_idx
  on public.academic_year_archives(closure_id, uploaded_at desc);

create table if not exists public.academic_year_audit_log (
  id bigint generated always as identity primary key,
  closure_id uuid references public.academic_year_closures(id) on delete restrict,
  entity_type text not null,
  entity_id text,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  reason text,
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now()
);

create index if not exists academic_year_audit_closure_idx
  on public.academic_year_audit_log(closure_id, occurred_at desc);

alter table public.academic_year_closures enable row level security;
alter table public.academic_year_results enable row level security;
alter table public.academic_year_identity_reviews enable row level security;
alter table public.academic_year_transitions enable row level security;
alter table public.academic_year_archives enable row level security;
alter table public.academic_year_audit_log enable row level security;

drop policy if exists academic_year_closures_admin_all on public.academic_year_closures;
create policy academic_year_closures_admin_all on public.academic_year_closures
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists academic_year_results_admin_all on public.academic_year_results;
create policy academic_year_results_admin_all on public.academic_year_results
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists academic_year_identity_reviews_admin_all on public.academic_year_identity_reviews;
create policy academic_year_identity_reviews_admin_all on public.academic_year_identity_reviews
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists academic_year_transitions_admin_all on public.academic_year_transitions;
create policy academic_year_transitions_admin_all on public.academic_year_transitions
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists academic_year_archives_admin_all on public.academic_year_archives;
create policy academic_year_archives_admin_all on public.academic_year_archives
  for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists academic_year_audit_admin_read on public.academic_year_audit_log;
create policy academic_year_audit_admin_read on public.academic_year_audit_log
  for select to authenticated using (private.is_admin());

-- Escritas apenas por RPCs transaccionais SECURITY DEFINER, com validação
-- explícita de private.is_admin() e registo obrigatório na tabela de auditoria.
grant select on public.academic_year_closures to authenticated;
grant select on public.academic_year_results to authenticated;
grant select on public.academic_year_identity_reviews to authenticated;
grant select on public.academic_year_transitions to authenticated;
grant select on public.academic_year_archives to authenticated;
grant select on public.academic_year_audit_log to authenticated;
revoke insert, update, delete on public.academic_year_closures,
  public.academic_year_results, public.academic_year_identity_reviews, public.academic_year_transitions,
  public.academic_year_archives, public.academic_year_audit_log from authenticated;
revoke all on sequence public.academic_year_audit_log_id_seq from authenticated;
revoke all on public.academic_year_closures, public.academic_year_results,
  public.academic_year_identity_reviews, public.academic_year_transitions,
  public.academic_year_archives, public.academic_year_audit_log from anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('academic-year-archives','academic-year-archives',false,104857600,array['application/zip'])
on conflict (id) do update
set public=false, file_size_limit=104857600, allowed_mime_types=array['application/zip'];

drop policy if exists academic_year_archive_objects_admin_select on storage.objects;
create policy academic_year_archive_objects_admin_select on storage.objects
  for select to authenticated
  using (bucket_id='academic-year-archives' and private.is_admin());

drop policy if exists academic_year_archive_objects_admin_insert on storage.objects;
create policy academic_year_archive_objects_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id='academic-year-archives' and private.is_admin());

drop policy if exists academic_year_archive_objects_admin_delete_orphan on storage.objects;
create policy academic_year_archive_objects_admin_delete_orphan on storage.objects
  for delete to authenticated
  using (
    bucket_id='academic-year-archives'
    and private.is_admin()
    and not exists (
      select 1 from public.academic_year_archives a
      where a.storage_bucket='academic-year-archives' and a.storage_path=storage.objects.name
    )
  );

comment on table public.academic_year_closures is 'Versões auditáveis do encerramento de cada Ano Lectivo.';
comment on table public.academic_year_results is 'Resultados oficiais consolidados por aluno no encerramento anual.';
comment on table public.academic_year_identity_reviews is 'Revisão humana das ligações entre alunos operacionais e identidades do Histórico Escolar.';
comment on table public.academic_year_transitions is 'Destino e revisão administrativa de cada aluno na passagem de ano.';
comment on table public.academic_year_archives is 'Metadados e integridade das cópias ZIP integrais no Supabase Storage.';
comment on table public.academic_year_audit_log is 'Auditoria imutável das operações de encerramento, reabertura e transição.';
