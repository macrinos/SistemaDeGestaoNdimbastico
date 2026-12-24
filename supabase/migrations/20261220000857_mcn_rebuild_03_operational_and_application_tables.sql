
CREATE TABLE public.chat_comunicados (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.comunicados_store (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.config (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.conversas_privadas (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.estatisticas_escolares (
 id uuid DEFAULT gen_random_uuid() NOT NULL, ano_lectivo text NOT NULL,
 dados jsonb DEFAULT '[]'::jsonb NOT NULL, gerado_por uuid,
 gerado_em timestamptz DEFAULT now() NOT NULL, atualizado_em timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.historico (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.msgs_conversas (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.notas (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.operational_academic_years (
 school_year text NOT NULL, status text DEFAULT 'imported'::text NOT NULL,
 is_first_operational_year boolean DEFAULT false NOT NULL, source_fingerprint text NOT NULL,
 imported_at timestamptz DEFAULT now() NOT NULL, imported_by uuid,
 last_import_batch_id text, last_roster_reconcile_batch_id text
);
CREATE TABLE public.operational_year_import_batches (
 batch_id text NOT NULL, school_year text NOT NULL, fingerprint text NOT NULL,
 status text DEFAULT 'committed'::text NOT NULL, payload jsonb NOT NULL,
 created_student_ids text[] DEFAULT '{}'::text[] NOT NULL,
 created_note_ids text[] DEFAULT '{}'::text[] NOT NULL,
 created_identity_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
 created_link_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
 created_enrollment_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
 created_link_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
 created_identity_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
 created_enrollment_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
 created_grade_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, created_by uuid,
 rolled_back_at timestamptz, rolled_back_by uuid, rollback_report jsonb
);
CREATE TABLE public.operational_year_import_pending_reviews (
 review_id text NOT NULL, batch_id text NOT NULL, school_year text NOT NULL,
 student_name text NOT NULL, class_code text NOT NULL,
 group_name text DEFAULT ''::text NOT NULL, file_name text DEFAULT ''::text NOT NULL,
 reasons jsonb DEFAULT '[]'::jsonb NOT NULL, candidates jsonb DEFAULT '[]'::jsonb NOT NULL,
 item jsonb NOT NULL, status text DEFAULT 'pending'::text NOT NULL,
 resolution jsonb, resolved_student_id text, created_at timestamptz DEFAULT now() NOT NULL,
 resolved_at timestamptz, resolved_by uuid
);
CREATE TABLE public.operational_year_roster_reconcile_batches (
 batch_id text NOT NULL, school_year text NOT NULL, previous_school_year text NOT NULL,
 fingerprint text NOT NULL, status text DEFAULT 'committed'::text NOT NULL,
 payload jsonb NOT NULL, operational_year_created boolean DEFAULT false NOT NULL,
 operational_year_before jsonb, created_at timestamptz DEFAULT now() NOT NULL,
 created_by uuid, rolled_back_at timestamptz, rolled_back_by uuid, rollback_report jsonb,
 partial_parent boolean DEFAULT false NOT NULL, partial_child_of text
);
CREATE TABLE public.operational_year_roster_reconcile_items (
 id uuid DEFAULT gen_random_uuid() NOT NULL, batch_id text NOT NULL,
 student_id text NOT NULL, student_created boolean NOT NULL, before_student_data jsonb,
 after_student_data jsonb NOT NULL, academic_student_id uuid NOT NULL,
 identity_created boolean DEFAULT false NOT NULL, link_id uuid NOT NULL,
 link_created boolean DEFAULT false NOT NULL, previous_link_id uuid,
 previous_link_created boolean DEFAULT false NOT NULL, enrollment_id uuid NOT NULL,
 enrollment_created boolean DEFAULT false NOT NULL, before_enrollment jsonb,
 after_enrollment jsonb NOT NULL, created_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.operational_year_roster_reconcile_pending_reviews (
 review_id uuid DEFAULT gen_random_uuid() NOT NULL, batch_id text NOT NULL,
 school_year text NOT NULL, student_id text NOT NULL, student_name text NOT NULL,
 class_code text NOT NULL, group_name text NOT NULL, file_name text,
 reasons jsonb DEFAULT '[]'::jsonb NOT NULL, candidates jsonb DEFAULT '[]'::jsonb NOT NULL,
 item jsonb NOT NULL, status text DEFAULT 'pending'::text NOT NULL, error_code text,
 error_message text, resolved_child_batch_id text, resolved_at timestamptz, resolved_by uuid,
 created_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.profiles (
 id uuid NOT NULL, full_name text DEFAULT ''::text NOT NULL, email text NOT NULL,
 role text DEFAULT 'pending'::text NOT NULL, status text DEFAULT 'pending'::text NOT NULL,
 disciplinas jsonb DEFAULT '[]'::jsonb NOT NULL, permissions jsonb DEFAULT '{}'::jsonb NOT NULL,
 avatar_url text, created_at timestamptz DEFAULT now() NOT NULL,
 updated_at timestamptz DEFAULT now() NOT NULL, teacher_id text, avatar_emoji text
);
CREATE TABLE public.school_settings (
 id text DEFAULT 'main'::text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.sge_system_reset_state (
 id boolean DEFAULT true NOT NULL, generation bigint DEFAULT 0 NOT NULL,
 reset_at timestamptz, reset_by uuid, report jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE public.teacher_permissions (
 id uuid DEFAULT gen_random_uuid() NOT NULL, user_id uuid NOT NULL,
 data jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamptz DEFAULT now() NOT NULL,
 updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.teachers (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.typing_indicators (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.users (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
