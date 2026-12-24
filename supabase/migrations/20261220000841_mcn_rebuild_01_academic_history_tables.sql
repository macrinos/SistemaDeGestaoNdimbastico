
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE public.academic_history_audit_log (
 id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
 entity_type text NOT NULL, entity_id text NOT NULL, action text NOT NULL,
 before_data jsonb, after_data jsonb, reason text, actor_id uuid,
 occurred_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_history_curricula (
 id uuid DEFAULT gen_random_uuid() NOT NULL, curriculum_key text NOT NULL,
 curriculum_name text NOT NULL, learning_path text NOT NULL, class_code text NOT NULL,
 certificate_template_key text, valid_from_school_year text, valid_to_school_year text,
 is_active boolean DEFAULT true NOT NULL, created_at timestamptz DEFAULT now() NOT NULL,
 created_by uuid
);
CREATE TABLE public.academic_history_curriculum_disciplines (
 id uuid DEFAULT gen_random_uuid() NOT NULL, curriculum_id uuid NOT NULL,
 discipline_code text NOT NULL, discipline_name text NOT NULL,
 aliases text[] DEFAULT '{}'::text[] NOT NULL, sort_order integer NOT NULL,
 required_for_enrollment boolean DEFAULT true NOT NULL,
 counts_in_average boolean DEFAULT true NOT NULL,
 counts_in_final_result boolean DEFAULT true NOT NULL,
 appears_on_certificate boolean DEFAULT true NOT NULL,
 is_foreign_language_slot boolean DEFAULT false NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_history_enrollments (
 id uuid DEFAULT gen_random_uuid() NOT NULL, academic_student_id uuid NOT NULL,
 import_id uuid, import_row_id uuid, curriculum_id uuid NOT NULL,
 school_year text NOT NULL, class_code text NOT NULL, group_name text,
 order_number text, order_number_source text, shift text,
 learning_path text DEFAULT 'regular'::text NOT NULL, foreign_language text,
 attempt_number integer DEFAULT 1 NOT NULL, final_status text, final_observation text,
 source_file_name text, source_sheet text, source_row integer, source_record_key text,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL,
 created_by uuid, record_source text DEFAULT 'import'::text NOT NULL
);
CREATE TABLE public.academic_history_grades (
 id uuid DEFAULT gen_random_uuid() NOT NULL, enrollment_id uuid NOT NULL,
 discipline_code text NOT NULL, discipline_name text NOT NULL, grade_type text NOT NULL,
 assessment_period text DEFAULT ''::text NOT NULL,
 discipline_variant text DEFAULT ''::text NOT NULL, grade_value numeric(5,2),
 raw_value text, raw_formula text, is_applicable boolean DEFAULT true NOT NULL,
 source_sheet text, source_cell text, source_row integer,
 created_at timestamptz DEFAULT now() NOT NULL, created_by uuid,
 grade_source text DEFAULT 'import'::text NOT NULL
);
CREATE TABLE public.academic_history_import_row_archive (
 id uuid DEFAULT gen_random_uuid() NOT NULL, archive_batch_id uuid NOT NULL,
 source_import_id uuid NOT NULL, file_name text NOT NULL, file_sha256 text,
 source_system text NOT NULL, source_school_year text, source_class_code text,
 source_group text, source_shift text, parser_version text,
 import_created_at timestamptz NOT NULL, source_import_row_id uuid NOT NULL,
 source_sheet text NOT NULL, source_row integer NOT NULL, source_process_number text,
 source_process_normalized text, source_full_name text, source_name_normalized text,
 source_birth_date date, source_sex text, raw_student_data jsonb DEFAULT '{}'::jsonb NOT NULL,
 match_status text NOT NULL, proposed_student_id uuid, match_method text, match_score numeric,
 reviewed_by uuid, reviewed_at timestamptz, review_note text, row_created_at timestamptz NOT NULL,
 archived_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_history_import_rows (
 id uuid DEFAULT gen_random_uuid() NOT NULL, import_id uuid NOT NULL,
 source_sheet text NOT NULL, source_row integer NOT NULL, source_process_number text,
 source_process_normalized text, source_full_name text, source_name_normalized text,
 source_birth_date date, source_sex text, raw_student_data jsonb DEFAULT '{}'::jsonb NOT NULL,
 match_status text DEFAULT 'pending'::text NOT NULL, proposed_student_id uuid,
 match_method text, match_score numeric(5,2), reviewed_by uuid, reviewed_at timestamptz,
 review_note text, created_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_history_imports (
 id uuid DEFAULT gen_random_uuid() NOT NULL, file_name text NOT NULL, file_sha256 text,
 file_size_bytes bigint, storage_path text, source_system text DEFAULT 'excel_xlsm'::text NOT NULL,
 source_school_year text, source_class_code text, source_group text, source_shift text,
 import_status text DEFAULT 'uploaded'::text NOT NULL, total_rows integer DEFAULT 0 NOT NULL,
 accepted_rows integer DEFAULT 0 NOT NULL, rejected_rows integer DEFAULT 0 NOT NULL,
 duplicate_rows integer DEFAULT 0 NOT NULL, parser_version text, notes text,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL,
 created_by uuid, committed_at timestamptz, committed_by uuid,
 row_archive_batch_id uuid DEFAULT gen_random_uuid() NOT NULL
);
CREATE TABLE public.academic_history_student_links (
 id uuid DEFAULT gen_random_uuid() NOT NULL, academic_student_id uuid NOT NULL,
 current_student_id text NOT NULL, current_school_year text NOT NULL,
 linked_at timestamptz DEFAULT now() NOT NULL, linked_by uuid,
 link_method text DEFAULT 'manual'::text NOT NULL
);
CREATE TABLE public.academic_history_students (
 id uuid DEFAULT gen_random_uuid() NOT NULL, process_number text, process_number_normalized text,
 full_name text NOT NULL, full_name_normalized text NOT NULL, birth_date date, sex text,
 identity_data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL,
 created_by uuid
);
