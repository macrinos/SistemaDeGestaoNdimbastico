
CREATE TABLE public.academic_year_archives (
 id uuid DEFAULT gen_random_uuid() NOT NULL, closure_id uuid NOT NULL,
 storage_bucket text DEFAULT 'academic-year-archives'::text NOT NULL,
 storage_path text NOT NULL, file_name text NOT NULL, sha256 text NOT NULL,
 file_size_bytes bigint NOT NULL, manifest jsonb DEFAULT '{}'::jsonb NOT NULL,
 archive_status text DEFAULT 'uploaded'::text NOT NULL, uploaded_by uuid,
 uploaded_at timestamptz DEFAULT now() NOT NULL, verified_at timestamptz,
 is_test_archive boolean DEFAULT false NOT NULL
);
CREATE TABLE public.academic_year_audit_log (
 id bigint GENERATED ALWAYS AS IDENTITY NOT NULL, closure_id uuid,
 entity_type text NOT NULL, entity_id text, action text NOT NULL,
 before_data jsonb, after_data jsonb, reason text, actor_id uuid,
 occurred_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_year_closures (
 id uuid DEFAULT gen_random_uuid() NOT NULL, school_year text NOT NULL,
 next_school_year text NOT NULL, closure_version integer DEFAULT 1 NOT NULL,
 status text DEFAULT 'draft'::text NOT NULL, previous_version_id uuid,
 source_snapshot_sha256 text, source_counts jsonb DEFAULT '{}'::jsonb NOT NULL,
 result_counts jsonb DEFAULT '{}'::jsonb NOT NULL, validation_report jsonb DEFAULT '{}'::jsonb NOT NULL,
 council_decisions_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
 started_at timestamptz DEFAULT now() NOT NULL, results_consolidated_at timestamptz,
 archived_at timestamptz, opened_at timestamptz, reopened_at timestamptz,
 reopen_reason text, created_by uuid, updated_by uuid,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_year_identity_reviews (
 id uuid DEFAULT gen_random_uuid() NOT NULL, closure_id uuid NOT NULL,
 current_student_id text NOT NULL, candidate_student_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
 selected_academic_student_id uuid, resolution_type text,
 review_status text DEFAULT 'pending'::text NOT NULL, decision_note text,
 created_by uuid, decided_by uuid, decided_at timestamptz,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_year_results (
 id uuid DEFAULT gen_random_uuid() NOT NULL, closure_id uuid NOT NULL,
 current_student_id text NOT NULL, academic_student_id uuid,
 identity_status text DEFAULT 'pending'::text NOT NULL, process_number text,
 student_name text NOT NULL, class_code text NOT NULL, group_name text, shift text,
 foreign_language text, final_status text NOT NULL, is_finalist boolean DEFAULT false NOT NULL,
 result_data jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.academic_year_test_snapshots (
 closure_id uuid NOT NULL, before_snapshot jsonb NOT NULL, after_snapshot jsonb,
 snapshot_status text DEFAULT 'prepared'::text NOT NULL, snapshot_sha256 text,
 sealed_at timestamptz, rolled_back_at timestamptz, blocked_reason text,
 created_by uuid, created_at timestamptz DEFAULT now() NOT NULL,
 updated_at timestamptz DEFAULT now() NOT NULL, is_test boolean DEFAULT false NOT NULL
);
CREATE TABLE public.academic_year_transitions (
 id uuid DEFAULT gen_random_uuid() NOT NULL, closure_id uuid NOT NULL,
 current_student_id text NOT NULL, from_class text NOT NULL, to_class text,
 transition_type text NOT NULL, review_status text DEFAULT 'not_required'::text NOT NULL,
 destination_group text, destination_shift text, new_student_id text, decision_reason text,
 decided_by uuid, decided_at timestamptz, created_at timestamptz DEFAULT now() NOT NULL,
 updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.alunos (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.certificado_medias_ciclo (
 aluno_id text NOT NULL, classe text NOT NULL, ano_lectivo text NOT NULL,
 aluno_nome text DEFAULT ''::text NOT NULL, turma text DEFAULT ''::text NOT NULL,
 medias_disciplina jsonb DEFAULT '{}'::jsonb NOT NULL, medias_finais jsonb DEFAULT '{}'::jsonb NOT NULL,
 media_geral numeric(6,2) NOT NULL, classificacoes_zero jsonb DEFAULT '[]'::jsonb NOT NULL,
 numero_classes smallint NOT NULL, numero_disciplinas smallint NOT NULL,
 calculado_em timestamptz DEFAULT now() NOT NULL, salvo_por uuid DEFAULT auth.uid() NOT NULL,
 salvo_em timestamptz DEFAULT now() NOT NULL
);
CREATE TABLE public.cfg (
 id text NOT NULL, data jsonb DEFAULT '{}'::jsonb NOT NULL,
 created_at timestamptz DEFAULT now() NOT NULL, updated_at timestamptz DEFAULT now() NOT NULL
);
