create schema if not exists auth;
create schema if not exists private;
create table auth.users(id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select '11111111-1111-4111-8111-111111111111'::uuid
$$;
create table public.profiles(id uuid primary key references auth.users(id),status text,role text);
create or replace function private.can_manage_academic_history() returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.status='active' and lower(p.role)='admin')
$$;
create table public.alunos(id text primary key,data jsonb not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.notas(id text primary key,data jsonb not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.academic_history_curricula(
 id uuid primary key default gen_random_uuid(),curriculum_key text not null unique,curriculum_name text not null,
 learning_path text not null,class_code text not null,certificate_template_key text,valid_from_school_year text,
 valid_to_school_year text,is_active boolean not null default true,created_at timestamptz not null default now(),
 created_by uuid references auth.users(id)
);
create table public.academic_history_students(
 id uuid primary key default gen_random_uuid(),process_number text,process_number_normalized text,full_name text not null,
 full_name_normalized text not null,birth_date date,sex text,identity_data jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),created_by uuid references auth.users(id)
);
create table public.academic_history_student_links(
 id uuid primary key default gen_random_uuid(),academic_student_id uuid not null references public.academic_history_students(id) on delete restrict,
 current_student_id text not null,current_school_year text not null,linked_at timestamptz not null default now(),
 linked_by uuid references auth.users(id),link_method text not null default 'manual',
 constraint academic_history_student_links_current_unique unique(current_student_id,current_school_year)
);
create table public.academic_history_enrollments(
 id uuid primary key default gen_random_uuid(),academic_student_id uuid not null references public.academic_history_students(id) on delete restrict,
 import_id uuid,import_row_id uuid,curriculum_id uuid not null references public.academic_history_curricula(id) on delete restrict,
 school_year text not null,class_code text not null,group_name text,order_number text,order_number_source text,shift text,
 learning_path text not null default 'regular',foreign_language text,attempt_number integer not null default 1,
 final_status text,final_observation text,source_file_name text,source_sheet text,source_row integer,source_record_key text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),created_by uuid references auth.users(id),
 constraint academic_history_enrollments_student_class_year_unique unique(academic_student_id,class_code,school_year)
);
create table public.academic_history_grades(
 id uuid primary key default gen_random_uuid(),enrollment_id uuid not null references public.academic_history_enrollments(id) on delete restrict,
 discipline_code text not null,discipline_name text not null,
 grade_type text not null check(grade_type in ('MT1','MT2','MT3','MFD','NE','MFED','REC','FINAL','OTHER')),
 assessment_period text not null default '',discipline_variant text not null default '' check(discipline_variant in ('','frances','ingles')),
 grade_value numeric(5,2),raw_value text,raw_formula text,is_applicable boolean not null default true,
 source_sheet text,source_cell text,source_row integer,created_at timestamptz not null default now(),
 created_by uuid references auth.users(id),
 constraint academic_history_grades_unique unique(enrollment_id,discipline_code,discipline_variant,grade_type)
);
create table public.academic_history_audit_log(
 id bigint generated always as identity primary key,entity_type text not null,entity_id text not null,
 action text not null check(action in ('created','updated','matched','rejected','committed','corrected','exported','deleted')),
 before_data jsonb,after_data jsonb,reason text,actor_id uuid references auth.users(id),occurred_at timestamptz not null default now()
);

create table public.academic_history_curriculum_disciplines(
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
 constraint academic_history_curriculum_disciplines_unique unique(curriculum_id,discipline_code)
);
