-- Histórico escolar centralizado
-- FASE 2: modelo de dados. Esta migração é aditiva e ainda NÃO foi aplicada
-- à base de dados de produção. Todas as tabelas ficam protegidas por RLS.
--
-- Princípios:
-- 1. Identidade do aluno separada das matrículas anuais.
-- 2. Cada repetição gera uma nova matrícula; nunca substitui a anterior.
-- 3. Cada classificação mantém proveniência até ao ficheiro/folha/linha/célula.
-- 4. Linhas importadas ficam em revisão até haver correspondência confirmada.
-- 5. Apenas Administração e perfis autorizados da Secretaria podem operar o histórico.

-- O schema privado não é garantido em projectos Supabase novos.
-- As RPCs SECURITY INVOKER precisam de USAGE e EXECUTE para chamar este helper.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.academic_history_curricula (
  id uuid primary key default gen_random_uuid(),
  curriculum_key text not null unique,
  curriculum_name text not null,
  learning_path text not null check (learning_path in ('regular','eja')),
  class_code text not null,
  certificate_template_key text,
  valid_from_school_year text,
  valid_to_school_year text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.academic_history_curriculum_disciplines (
  id uuid primary key default gen_random_uuid(),
  curriculum_id uuid not null references public.academic_history_curricula(id) on delete restrict,
  discipline_code text not null,
  discipline_name text not null,
  aliases text[] not null default '{}',
  sort_order integer not null,
  required_for_enrollment boolean not null default true,
  counts_in_average boolean not null default true,
  counts_in_final_result boolean not null default true,
  appears_on_certificate boolean not null default true,
  is_foreign_language_slot boolean not null default false,
  created_at timestamptz not null default now(),
  constraint academic_history_curriculum_disciplines_unique unique (curriculum_id, discipline_code),
  constraint academic_history_curriculum_disciplines_order_unique unique (curriculum_id, sort_order),
  constraint academic_history_curriculum_disciplines_name_nonempty check (length(trim(discipline_name)) > 0)
);

create index if not exists academic_history_curricula_class_idx
  on public.academic_history_curricula (learning_path, class_code, is_active);

-- Currículos iniciais identificados nos modelos Excel/DOCX auditados.
insert into public.academic_history_curricula
  (curriculum_key, curriculum_name, learning_path, class_code, certificate_template_key)
values
  ('regular-7-v1','Ensino Geral — 7.ª Classe','regular','7',null),
  ('regular-8-v1','Ensino Geral — 8.ª Classe','regular','8',null),
  ('regular-9-sem-empreend-v1','Ensino Geral — 9.ª Classe (sem Empreendedorismo)','regular','9','certificado-9a-sem-empreend'),
  ('eja-1-v1','Educação de Adultos — 1.º Ano','eja','EJA1',null),
  ('eja-2-v1','Educação de Adultos — 2.º Ano','eja','EJA2','certificado-eja')
on conflict (curriculum_key) do nothing;

with curriculum_subjects(curriculum_key, discipline_code, discipline_name, aliases, sort_order, counts_in_average, counts_in_final_result, appears_on_certificate, is_foreign_language_slot) as (
  values
  ('regular-7-v1','lingua_portuguesa','Língua Portuguesa',array['Português','L. Portuguesa','L.PORT.'],1,true,true,true,false),
  ('regular-7-v1','lingua_estrangeira','Língua Estrangeira',array['Francês','Inglês','Língua Francesa','Língua Inglesa'],2,true,true,true,true),
  ('regular-7-v1','matematica','Matemática',array['MAT.'],3,true,true,true,false),
  ('regular-7-v1','biologia','Biologia',array['BIO.'],4,true,true,true,false),
  ('regular-7-v1','fisica','Física',array['FIS.'],5,true,true,true,false),
  ('regular-7-v1','quimica','Química',array['QUI.'],6,true,true,true,false),
  ('regular-7-v1','geografia','Geografia',array['GEO.'],7,true,true,true,false),
  ('regular-7-v1','historia','História',array['HIST.'],8,true,true,true,false),
  ('regular-7-v1','educacao_fisica','Educação Física',array['Ed. Física','ED. FÍSICA'],9,true,true,true,false),
  ('regular-7-v1','educacao_moral_civica','Educação Moral e Cívica',array['E.M.C','EMC'],10,true,true,true,false),
  ('regular-7-v1','educacao_visual_plastica','Educação Visual e Plástica',array['E.V.P','EVP'],11,true,true,true,false),
  ('regular-7-v1','educacao_laboral','Educação Laboral',array['Ed. Laboral'],12,true,true,true,false),
  ('regular-8-v1','lingua_portuguesa','Língua Portuguesa',array['Português','L. Portuguesa','L.PORT.'],1,true,true,true,false),
  ('regular-8-v1','lingua_estrangeira','Língua Estrangeira',array['Francês','Inglês','Língua Francesa','Língua Inglesa'],2,true,true,true,true),
  ('regular-8-v1','matematica','Matemática',array['MAT.'],3,true,true,true,false),
  ('regular-8-v1','biologia','Biologia',array['BIO.'],4,true,true,true,false),
  ('regular-8-v1','fisica','Física',array['FIS.'],5,true,true,true,false),
  ('regular-8-v1','quimica','Química',array['QUI.'],6,true,true,true,false),
  ('regular-8-v1','geografia','Geografia',array['GEO.'],7,true,true,true,false),
  ('regular-8-v1','historia','História',array['HIST.'],8,true,true,true,false),
  ('regular-8-v1','educacao_fisica','Educação Física',array['Ed. Física','ED. FÍSICA'],9,true,true,true,false),
  ('regular-8-v1','educacao_moral_civica','Educação Moral e Cívica',array['E.M.C','EMC'],10,true,true,true,false),
  ('regular-8-v1','educacao_visual_plastica','Educação Visual e Plástica',array['E.V.P','EVP'],11,true,true,true,false),
  ('regular-8-v1','educacao_laboral','Educação Laboral',array['Ed. Laboral'],12,true,true,true,false),
  ('regular-9-sem-empreend-v1','lingua_portuguesa','Língua Portuguesa',array['Português','L. Portuguesa','L.PORT.'],1,true,true,true,false),
  ('regular-9-sem-empreend-v1','lingua_estrangeira','Língua Estrangeira',array['Francês','Inglês','Língua Francesa','Língua Inglesa'],2,true,true,true,true),
  ('regular-9-sem-empreend-v1','matematica','Matemática',array['MAT.'],3,true,true,true,false),
  ('regular-9-sem-empreend-v1','biologia','Biologia',array['BIO.'],4,true,true,true,false),
  ('regular-9-sem-empreend-v1','fisica','Física',array['FIS.'],5,true,true,true,false),
  ('regular-9-sem-empreend-v1','quimica','Química',array['QUI.'],6,true,true,true,false),
  ('regular-9-sem-empreend-v1','geografia','Geografia',array['GEO.'],7,true,true,true,false),
  ('regular-9-sem-empreend-v1','historia','História',array['HIST.'],8,true,true,true,false),
  ('regular-9-sem-empreend-v1','educacao_fisica','Educação Física',array['Ed. Física','ED. FÍSICA'],9,true,true,true,false),
  ('regular-9-sem-empreend-v1','educacao_moral_civica','Educação Moral e Cívica',array['E.M.C','EMC'],10,true,true,true,false),
  ('regular-9-sem-empreend-v1','educacao_visual_plastica','Educação Visual e Plástica',array['E.V.P','EVP'],11,true,true,true,false),
  ('regular-9-sem-empreend-v1','educacao_laboral','Educação Laboral',array['Ed. Laboral'],12,true,true,true,false),
  ('eja-1-v1','lingua_portuguesa','Língua Portuguesa',array['Português','L. Portuguesa','L.PORT.'],1,true,true,true,false),
  ('eja-1-v1','lingua_estrangeira','Língua Estrangeira',array['Francês','Inglês','Língua Francesa','Língua Inglesa'],2,true,true,true,true),
  ('eja-1-v1','matematica','Matemática',array['MAT.'],3,true,true,true,false),
  ('eja-1-v1','biologia','Biologia',array['BIO.'],4,true,true,true,false),
  ('eja-1-v1','fisica','Física',array['FIS.'],5,true,true,true,false),
  ('eja-1-v1','quimica','Química',array['QUI.'],6,true,true,true,false),
  ('eja-1-v1','geografia','Geografia',array['GEO.'],7,true,true,true,false),
  ('eja-1-v1','historia','História',array['HIST.'],8,true,true,true,false),
  ('eja-1-v1','educacao_moral_civica','Educação Moral e Cívica',array['E.M.C','EMC'],9,true,true,true,false),
  ('eja-1-v1','educacao_visual_plastica','Educação Visual e Plástica',array['E.V.P','EVP'],10,true,true,true,false),
  ('eja-1-v1','educacao_laboral_empreendedorismo','Educação Laboral e Empreendedorismo',array['Ed. Laboral','Empreendedorismo'],11,true,true,true,false),
  ('eja-2-v1','lingua_portuguesa','Língua Portuguesa',array['Português','L. Portuguesa','L.PORT.'],1,true,true,true,false),
  ('eja-2-v1','lingua_estrangeira','Língua Estrangeira',array['Francês','Inglês','Língua Francesa','Língua Inglesa'],2,true,true,true,true),
  ('eja-2-v1','matematica','Matemática',array['MAT.'],3,true,true,true,false),
  ('eja-2-v1','biologia','Biologia',array['BIO.'],4,true,true,true,false),
  ('eja-2-v1','fisica','Física',array['FIS.'],5,true,true,true,false),
  ('eja-2-v1','quimica','Química',array['QUI.'],6,true,true,true,false),
  ('eja-2-v1','geografia','Geografia',array['GEO.'],7,true,true,true,false),
  ('eja-2-v1','historia','História',array['HIST.'],8,true,true,true,false),
  ('eja-2-v1','educacao_moral_civica','Educação Moral e Cívica',array['E.M.C','EMC'],9,true,true,true,false),
  ('eja-2-v1','educacao_visual_plastica','Educação Visual e Plástica',array['E.V.P','EVP'],10,true,true,true,false),
  ('eja-2-v1','educacao_laboral_empreendedorismo','Educação Laboral e Empreendedorismo',array['Ed. Laboral','Empreendedorismo'],11,true,true,true,false)
)
insert into public.academic_history_curriculum_disciplines
  (curriculum_id, discipline_code, discipline_name, aliases, sort_order, counts_in_average, counts_in_final_result, appears_on_certificate, is_foreign_language_slot)
select c.id, s.discipline_code, s.discipline_name, s.aliases, s.sort_order,
       s.counts_in_average, s.counts_in_final_result, s.appears_on_certificate, s.is_foreign_language_slot
from curriculum_subjects s
join public.academic_history_curricula c on c.curriculum_key = s.curriculum_key
on conflict (curriculum_id, discipline_code) do nothing;

create table if not exists public.academic_history_students (
  id uuid primary key default gen_random_uuid(),
  process_number text,
  process_number_normalized text,
  full_name text not null,
  full_name_normalized text not null,
  birth_date date,
  sex text,
  identity_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint academic_history_students_name_nonempty
    check (length(trim(full_name)) > 0)
);

create index if not exists academic_history_students_process_idx
  on public.academic_history_students (process_number_normalized)
  where process_number_normalized is not null;

create index if not exists academic_history_students_name_idx
  on public.academic_history_students (full_name_normalized);

create table if not exists public.academic_history_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_sha256 text,
  file_size_bytes bigint,
  storage_path text,
  source_system text not null default 'excel_xlsm',
  source_school_year text,
  source_class_code text,
  source_group text,
  source_shift text,
  import_status text not null default 'uploaded'
    check (import_status in ('uploaded','parsing','review','validated','committed','failed','cancelled')),
  total_rows integer not null default 0 check (total_rows >= 0),
  accepted_rows integer not null default 0 check (accepted_rows >= 0),
  rejected_rows integer not null default 0 check (rejected_rows >= 0),
  duplicate_rows integer not null default 0 check (duplicate_rows >= 0),
  parser_version text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  committed_at timestamptz,
  committed_by uuid references auth.users(id) on delete set null,
  constraint academic_history_import_file_name_nonempty
    check (length(trim(file_name)) > 0),
  constraint academic_history_import_sha256_format
    check (file_sha256 is null or file_sha256 ~ '^[0-9a-fA-F]{64}$')
);

create unique index if not exists academic_history_imports_sha256_unique
  on public.academic_history_imports (file_sha256)
  where file_sha256 is not null and import_status not in ('failed','cancelled');

create index if not exists academic_history_imports_status_idx
  on public.academic_history_imports (import_status, created_at desc);

-- A verificação na RPC fornece uma mensagem legível; o índice parcial fecha
-- a janela de concorrência entre duas tentativas com o mesmo SHA-256.
create unique index if not exists academic_history_imports_active_sha256_unique
  on public.academic_history_imports (file_sha256)
  where file_sha256 is not null
    and import_status in ('parsing','review','validated','committed');

create table if not exists public.academic_history_import_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.academic_history_imports(id) on delete restrict,
  source_sheet text not null,
  source_row integer not null check (source_row > 0),
  source_process_number text,
  source_process_normalized text,
  source_full_name text,
  source_name_normalized text,
  source_birth_date date,
  source_sex text,
  raw_student_data jsonb not null default '{}'::jsonb,
  match_status text not null default 'pending'
    check (match_status in ('pending','candidate','confirmed_existing','create_new','rejected','duplicate')),
  proposed_student_id uuid references public.academic_history_students(id) on delete restrict,
  match_method text,
  match_score numeric(5,2) check (match_score is null or (match_score >= 0 and match_score <= 100)),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  constraint academic_history_import_rows_source_unique
    unique (import_id, source_sheet, source_row),
  constraint academic_history_import_rows_name_nonempty
    check (source_full_name is null or length(trim(source_full_name)) > 0),
  constraint academic_history_import_rows_review_consistency
    check (
      (match_status in ('confirmed_existing','create_new','rejected','duplicate') and reviewed_at is not null)
      or match_status in ('pending','candidate')
    )
);

create index if not exists academic_history_import_rows_review_idx
  on public.academic_history_import_rows (import_id, match_status, source_sheet, source_row);

create index if not exists academic_history_import_rows_process_idx
  on public.academic_history_import_rows (source_process_normalized)
  where source_process_normalized is not null;

create table if not exists public.academic_history_student_links (
  id uuid primary key default gen_random_uuid(),
  academic_student_id uuid not null references public.academic_history_students(id) on delete restrict,
  current_student_id text not null,
  current_school_year text not null,
  linked_at timestamptz not null default now(),
  linked_by uuid references auth.users(id) on delete set null,
  link_method text not null default 'manual'
    check (link_method in ('manual','exact_process_and_name','reviewed_candidate','migration')),
  constraint academic_history_student_links_current_unique
    unique (current_student_id, current_school_year)
);

create index if not exists academic_history_student_links_academic_idx
  on public.academic_history_student_links (academic_student_id);

create table if not exists public.academic_history_enrollments (
  id uuid primary key default gen_random_uuid(),
  academic_student_id uuid not null references public.academic_history_students(id) on delete restrict,
  import_id uuid references public.academic_history_imports(id) on delete restrict,
  import_row_id uuid references public.academic_history_import_rows(id) on delete restrict,
  curriculum_id uuid not null references public.academic_history_curricula(id) on delete restrict,
  school_year text not null,
  class_code text not null,
  group_name text,
  order_number text,
  order_number_source text,
  shift text,
  learning_path text not null default 'regular'
    check (learning_path in ('regular','eja')),
  foreign_language text
    check (foreign_language is null or foreign_language in ('frances','ingles')),
  attempt_number integer not null default 1 check (attempt_number > 0),
  final_status text
    check (final_status is null or final_status in ('aprovado','reprovado','recurso','transferido','desistente','anulado','por_apurar')),
  final_observation text,
  source_file_name text,
  source_sheet text,
  source_row integer,
  source_record_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint academic_history_enrollments_source_row_check
    check ((source_sheet is null and source_row is null) or (source_sheet is not null and source_row > 0)),
  constraint academic_history_enrollments_student_class_year_unique
    unique (academic_student_id, class_code, school_year)
);

create unique index if not exists academic_history_enrollments_import_row_unique
  on public.academic_history_enrollments (import_row_id)
  where import_row_id is not null;

create index if not exists academic_history_enrollments_student_idx
  on public.academic_history_enrollments (academic_student_id, school_year, class_code);

-- Impede duplicados concorrentes da mesma identidade/classe/ano.
-- Repetências continuam permitidas em anos lectivos diferentes.
create unique index if not exists academic_history_enrollments_student_year_class_unique
  on public.academic_history_enrollments (academic_student_id, school_year, class_code);

create index if not exists academic_history_enrollments_class_idx
  on public.academic_history_enrollments (class_code, school_year, group_name);

create unique index if not exists academic_history_enrollments_source_unique
  on public.academic_history_enrollments (import_id, source_sheet, source_row)
  where import_id is not null and source_sheet is not null and source_row is not null;

create table if not exists public.academic_history_grades (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.academic_history_enrollments(id) on delete restrict,
  discipline_code text not null,
  discipline_name text not null,
  grade_type text not null
    check (grade_type in ('MT1','MT2','MT3','MFD','NE','MFED','REC','FINAL','OTHER')),
  assessment_period text not null default '',
  discipline_variant text not null default '' check (discipline_variant in ('','frances','ingles')),
  grade_value numeric(5,2)
    check (grade_value is null or (grade_value >= 0 and grade_value <= 20)),
  raw_value text,
  raw_formula text,
  is_applicable boolean not null default true,
  source_sheet text,
  source_cell text,
  source_row integer,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  constraint academic_history_grades_discipline_nonempty
    check (length(trim(discipline_code)) > 0 and length(trim(discipline_name)) > 0),
  constraint academic_history_grades_unique
    unique (enrollment_id, discipline_code, discipline_variant, grade_type)
);

create index if not exists academic_history_grades_enrollment_idx
  on public.academic_history_grades (enrollment_id, discipline_code);

create table if not exists public.academic_history_audit_log (
  id bigint generated always as identity primary key,
  entity_type text not null,
  entity_id text not null,
  action text not null
    check (action in ('created','updated','matched','rejected','committed','corrected','exported','deleted')),
  before_data jsonb,
  after_data jsonb,
  reason text,
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now()
);

create index if not exists academic_history_audit_entity_idx
  on public.academic_history_audit_log (entity_type, entity_id, occurred_at desc);

-- Todas as tabelas são privadas por política: apenas Administração e perfis autorizados da Secretaria.
-- Administração e Secretaria podem operar o Histórico Escolar.
create or replace function private.can_manage_academic_history()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
      and lower(coalesce(p.role,'')) in (
        'admin','chefe_secretaria','secretario_administrativo','secretario_pedagogico'
      )
  );
$$;
revoke all on function private.can_manage_academic_history() from public, anon;
grant execute on function private.can_manage_academic_history() to authenticated;
do $rls$
declare
  table_name text;
begin
  foreach table_name in array array[
    'academic_history_curricula',
    'academic_history_curriculum_disciplines',
    'academic_history_students',
    'academic_history_imports',
    'academic_history_import_rows',
    'academic_history_student_links',
    'academic_history_enrollments',
    'academic_history_grades',
    'academic_history_audit_log'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from anon', table_name);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_admin_all', table_name);
    execute format(
      'create policy %I on public.%I for all to authenticated using (private.can_manage_academic_history()) with check (private.can_manage_academic_history())',
      table_name || '_admin_all', table_name
    );
  end loop;
end $rls$;

-- Os dados históricos confirmados são append-only nesta fase. As RPCs podem
-- criar matrículas/notas, mas os perfis da Secretaria não podem apagar ou
-- reescrever directamente os registos já confirmados.
revoke insert, update, delete on table public.academic_history_curricula from authenticated;
revoke insert, update, delete on table public.academic_history_curriculum_disciplines from authenticated;
revoke update, delete on table public.academic_history_students from authenticated;
revoke update, delete on table public.academic_history_student_links from authenticated;
revoke update, delete on table public.academic_history_enrollments from authenticated;
revoke update, delete on table public.academic_history_grades from authenticated;
revoke delete on table public.academic_history_imports from authenticated;
revoke delete on table public.academic_history_import_rows from authenticated;

-- O registo de auditoria é append-only para clientes autenticados:
-- a política administrativa acima não concede UPDATE/DELETE depois do revoke específico.
revoke update, delete on table public.academic_history_audit_log from authenticated;
grant select, insert on table public.academic_history_audit_log to authenticated;

drop policy if exists academic_history_audit_log_admin_insert on public.academic_history_audit_log;
create policy academic_history_audit_log_admin_insert
  on public.academic_history_audit_log
  for insert to authenticated
  with check (private.can_manage_academic_history());

drop policy if exists academic_history_audit_log_admin_select on public.academic_history_audit_log;
create policy academic_history_audit_log_admin_select
  on public.academic_history_audit_log
  for select to authenticated
  using (private.can_manage_academic_history());
