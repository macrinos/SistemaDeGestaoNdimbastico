-- SNAPSHOT DE ESTRUTURA — SGE Ndimbástico
-- Origem: catálogo Supabase produção, 17/12/2026.
-- NÃO aplicar directamente como migração. Rever dependências, ownership, grants,
-- RLS/policies, funções, triggers, extensões e ordem de execução antes de qualquer uso.
-- Não contém dados de alunos, notas, utilizadores nem conteúdos Storage.
-- Contém apenas DDL de tabelas próprias public/private, constraints e índices não
-- associados a constraints. Os índices de PK/UNIQUE são criados pelas constraints.

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Tabelas (37)
CREATE TABLE IF NOT EXISTS private.conselho_decisoes (
  id text NOT NULL,
  ano text NOT NULL,
  classe text NOT NULL,
  turma text NOT NULL,
  aluno_id text NOT NULL,
  disciplina text NOT NULL,
  nota_original numeric(5,2) NOT NULL,
  nota_oficial numeric(5,2) DEFAULT 10 NOT NULL,
  dados_nota_original jsonb NOT NULL,
  voto jsonb NOT NULL,
  acta_id text NOT NULL,
  aprovado_por uuid NOT NULL,
  aprovado_em timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS private.users_legacy_duplicates_backup_20261214 (
  id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamp with time zone,
  updated_at timestamp with time zone,
  archived_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  action text NOT NULL,
  before_data jsonb,
  after_data jsonb,
  reason text,
  actor_id uuid,
  occurred_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_curricula (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  curriculum_key text NOT NULL,
  curriculum_name text NOT NULL,
  learning_path text NOT NULL,
  class_code text NOT NULL,
  certificate_template_key text,
  valid_from_school_year text,
  valid_to_school_year text,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid
);

CREATE TABLE IF NOT EXISTS public.academic_history_curriculum_disciplines (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  curriculum_id uuid NOT NULL,
  discipline_code text NOT NULL,
  discipline_name text NOT NULL,
  aliases text[] DEFAULT '{}'::text[] NOT NULL,
  sort_order integer NOT NULL,
  required_for_enrollment boolean DEFAULT true NOT NULL,
  counts_in_average boolean DEFAULT true NOT NULL,
  counts_in_final_result boolean DEFAULT true NOT NULL,
  appears_on_certificate boolean DEFAULT true NOT NULL,
  is_foreign_language_slot boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_enrollments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  academic_student_id uuid NOT NULL,
  import_id uuid,
  import_row_id uuid,
  curriculum_id uuid NOT NULL,
  school_year text NOT NULL,
  class_code text NOT NULL,
  group_name text,
  order_number text,
  order_number_source text,
  shift text,
  learning_path text DEFAULT 'regular'::text NOT NULL,
  foreign_language text,
  attempt_number integer DEFAULT 1 NOT NULL,
  final_status text,
  final_observation text,
  source_file_name text,
  source_sheet text,
  source_row integer,
  source_record_key text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  record_source text DEFAULT 'import'::text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_grades (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  enrollment_id uuid NOT NULL,
  discipline_code text NOT NULL,
  discipline_name text NOT NULL,
  grade_type text NOT NULL,
  assessment_period text DEFAULT ''::text NOT NULL,
  discipline_variant text DEFAULT ''::text NOT NULL,
  grade_value numeric(5,2),
  raw_value text,
  raw_formula text,
  is_applicable boolean DEFAULT true NOT NULL,
  source_sheet text,
  source_cell text,
  source_row integer,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  grade_source text DEFAULT 'import'::text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_import_row_archive (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  archive_batch_id uuid NOT NULL,
  source_import_id uuid NOT NULL,
  file_name text NOT NULL,
  file_sha256 text,
  source_system text NOT NULL,
  source_school_year text,
  source_class_code text,
  source_group text,
  source_shift text,
  parser_version text,
  import_created_at timestamp with time zone NOT NULL,
  source_import_row_id uuid NOT NULL,
  source_sheet text NOT NULL,
  source_row integer NOT NULL,
  source_process_number text,
  source_process_normalized text,
  source_full_name text,
  source_name_normalized text,
  source_birth_date date,
  source_sex text,
  raw_student_data jsonb DEFAULT '{}'::jsonb NOT NULL,
  match_status text NOT NULL,
  proposed_student_id uuid,
  match_method text,
  match_score numeric,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  review_note text,
  row_created_at timestamp with time zone NOT NULL,
  archived_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_import_rows (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  import_id uuid NOT NULL,
  source_sheet text NOT NULL,
  source_row integer NOT NULL,
  source_process_number text,
  source_process_normalized text,
  source_full_name text,
  source_name_normalized text,
  source_birth_date date,
  source_sex text,
  raw_student_data jsonb DEFAULT '{}'::jsonb NOT NULL,
  match_status text DEFAULT 'pending'::text NOT NULL,
  proposed_student_id uuid,
  match_method text,
  match_score numeric(5,2),
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  review_note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_imports (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  file_name text NOT NULL,
  file_sha256 text,
  file_size_bytes bigint,
  storage_path text,
  source_system text DEFAULT 'excel_xlsm'::text NOT NULL,
  source_school_year text,
  source_class_code text,
  source_group text,
  source_shift text,
  import_status text DEFAULT 'uploaded'::text NOT NULL,
  total_rows integer DEFAULT 0 NOT NULL,
  accepted_rows integer DEFAULT 0 NOT NULL,
  rejected_rows integer DEFAULT 0 NOT NULL,
  duplicate_rows integer DEFAULT 0 NOT NULL,
  parser_version text,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid,
  committed_at timestamp with time zone,
  committed_by uuid,
  row_archive_batch_id uuid DEFAULT gen_random_uuid() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_student_links (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  academic_student_id uuid NOT NULL,
  current_student_id text NOT NULL,
  current_school_year text NOT NULL,
  linked_at timestamp with time zone DEFAULT now() NOT NULL,
  linked_by uuid,
  link_method text DEFAULT 'manual'::text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_history_students (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  process_number text,
  process_number_normalized text,
  full_name text NOT NULL,
  full_name_normalized text NOT NULL,
  birth_date date,
  sex text,
  identity_data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  created_by uuid
);

CREATE TABLE IF NOT EXISTS public.academic_year_archives (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  closure_id uuid NOT NULL,
  storage_bucket text DEFAULT 'academic-year-archives'::text NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  sha256 text NOT NULL,
  file_size_bytes bigint NOT NULL,
  manifest jsonb DEFAULT '{}'::jsonb NOT NULL,
  archive_status text DEFAULT 'uploaded'::text NOT NULL,
  uploaded_by uuid,
  uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
  verified_at timestamp with time zone,
  is_test_archive boolean DEFAULT false NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_year_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  closure_id uuid,
  entity_type text NOT NULL,
  entity_id text,
  action text NOT NULL,
  before_data jsonb,
  after_data jsonb,
  reason text,
  actor_id uuid,
  occurred_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_year_closures (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  school_year text NOT NULL,
  next_school_year text NOT NULL,
  closure_version integer DEFAULT 1 NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  previous_version_id uuid,
  source_snapshot_sha256 text,
  source_counts jsonb DEFAULT '{}'::jsonb NOT NULL,
  result_counts jsonb DEFAULT '{}'::jsonb NOT NULL,
  validation_report jsonb DEFAULT '{}'::jsonb NOT NULL,
  council_decisions_snapshot jsonb DEFAULT '[]'::jsonb NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  results_consolidated_at timestamp with time zone,
  archived_at timestamp with time zone,
  opened_at timestamp with time zone,
  reopened_at timestamp with time zone,
  reopen_reason text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_year_identity_reviews (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  closure_id uuid NOT NULL,
  current_student_id text NOT NULL,
  candidate_student_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  selected_academic_student_id uuid,
  resolution_type text,
  review_status text DEFAULT 'pending'::text NOT NULL,
  decision_note text,
  created_by uuid,
  decided_by uuid,
  decided_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_year_results (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  closure_id uuid NOT NULL,
  current_student_id text NOT NULL,
  academic_student_id uuid,
  identity_status text DEFAULT 'pending'::text NOT NULL,
  process_number text,
  student_name text NOT NULL,
  class_code text NOT NULL,
  group_name text,
  shift text,
  foreign_language text,
  final_status text NOT NULL,
  is_finalist boolean DEFAULT false NOT NULL,
  result_data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_year_test_snapshots (
  closure_id uuid NOT NULL,
  before_snapshot jsonb NOT NULL,
  after_snapshot jsonb,
  snapshot_status text DEFAULT 'prepared'::text NOT NULL,
  snapshot_sha256 text,
  sealed_at timestamp with time zone,
  rolled_back_at timestamp with time zone,
  blocked_reason text,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  is_test boolean DEFAULT false NOT NULL
);

CREATE TABLE IF NOT EXISTS public.academic_year_transitions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  closure_id uuid NOT NULL,
  current_student_id text NOT NULL,
  from_class text NOT NULL,
  to_class text,
  transition_type text NOT NULL,
  review_status text DEFAULT 'not_required'::text NOT NULL,
  destination_group text,
  destination_shift text,
  new_student_id text,
  decision_reason text,
  decided_by uuid,
  decided_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.alunos (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.certificado_medias_ciclo (
  aluno_id text NOT NULL,
  classe text NOT NULL,
  ano_lectivo text NOT NULL,
  aluno_nome text DEFAULT ''::text NOT NULL,
  turma text DEFAULT ''::text NOT NULL,
  medias_disciplina jsonb DEFAULT '{}'::jsonb NOT NULL,
  medias_finais jsonb DEFAULT '{}'::jsonb NOT NULL,
  media_geral numeric(6,2) NOT NULL,
  classificacoes_zero jsonb DEFAULT '[]'::jsonb NOT NULL,
  numero_classes smallint NOT NULL,
  numero_disciplinas smallint NOT NULL,
  calculado_em timestamp with time zone DEFAULT now() NOT NULL,
  salvo_por uuid DEFAULT auth.uid() NOT NULL,
  salvo_em timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.cfg (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.chat_comunicados (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.comunicados_store (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.config (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.conversas_privadas (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.estatisticas_escolares (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  ano_lectivo text NOT NULL,
  dados jsonb DEFAULT '[]'::jsonb NOT NULL,
  gerado_por uuid,
  gerado_em timestamp with time zone DEFAULT now() NOT NULL,
  atualizado_em timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.historico (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.msgs_conversas (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.notas (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid NOT NULL,
  full_name text DEFAULT ''::text NOT NULL,
  email text NOT NULL,
  role text DEFAULT 'pending'::text NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  disciplinas jsonb DEFAULT '[]'::jsonb NOT NULL,
  permissions jsonb DEFAULT '{}'::jsonb NOT NULL,
  avatar_url text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  teacher_id text,
  avatar_emoji text
);

CREATE TABLE IF NOT EXISTS public.school_settings (
  id text DEFAULT 'main'::text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.sge_system_reset_state (
  id boolean DEFAULT true NOT NULL,
  generation bigint DEFAULT 0 NOT NULL,
  reset_at timestamp with time zone,
  reset_by uuid,
  report jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.teacher_permissions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.teachers (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.typing_indicators (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS public.users (
  id text NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- 2. Constraints (146)
ALTER TABLE private.conselho_decisoes ADD CONSTRAINT conselho_decisoes_ano_aluno_disc_unique UNIQUE (ano, aluno_id, disciplina);
ALTER TABLE private.conselho_decisoes ADD CONSTRAINT conselho_decisoes_nota_oficial_10 CHECK (nota_oficial = 10::numeric);
ALTER TABLE private.conselho_decisoes ADD CONSTRAINT conselho_decisoes_pkey PRIMARY KEY (id);
ALTER TABLE private.users_legacy_duplicates_backup_20261214 ADD CONSTRAINT users_legacy_duplicates_backup_20261214_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_audit_log ADD CONSTRAINT academic_history_audit_log_action_check CHECK (action = ANY (ARRAY['created'::text, 'updated'::text, 'matched'::text, 'rejected'::text, 'committed'::text, 'corrected'::text, 'exported'::text, 'deleted'::text, 'replaced'::text]));
ALTER TABLE public.academic_history_audit_log ADD CONSTRAINT academic_history_audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_audit_log ADD CONSTRAINT academic_history_audit_log_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_curricula ADD CONSTRAINT academic_history_curricula_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_curricula ADD CONSTRAINT academic_history_curricula_curriculum_key_key UNIQUE (curriculum_key);
ALTER TABLE public.academic_history_curricula ADD CONSTRAINT academic_history_curricula_learning_path_check CHECK (learning_path = ANY (ARRAY['regular'::text, 'eja'::text]));
ALTER TABLE public.academic_history_curricula ADD CONSTRAINT academic_history_curricula_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_curriculum_disciplines ADD CONSTRAINT academic_history_curriculum_disciplines_curriculum_id_fkey FOREIGN KEY (curriculum_id) REFERENCES academic_history_curricula(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_curriculum_disciplines ADD CONSTRAINT academic_history_curriculum_disciplines_name_nonempty CHECK (length(TRIM(BOTH FROM discipline_name)) > 0);
ALTER TABLE public.academic_history_curriculum_disciplines ADD CONSTRAINT academic_history_curriculum_disciplines_order_unique UNIQUE (curriculum_id, sort_order);
ALTER TABLE public.academic_history_curriculum_disciplines ADD CONSTRAINT academic_history_curriculum_disciplines_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_curriculum_disciplines ADD CONSTRAINT academic_history_curriculum_disciplines_unique UNIQUE (curriculum_id, discipline_code);
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_academic_student_id_fkey FOREIGN KEY (academic_student_id) REFERENCES academic_history_students(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_attempt_number_check CHECK (attempt_number > 0);
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_curriculum_id_fkey FOREIGN KEY (curriculum_id) REFERENCES academic_history_curricula(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_final_status_check CHECK (final_status IS NULL OR (final_status = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'recurso'::text, 'transferido'::text, 'desistente'::text, 'anulado'::text, 'por_apurar'::text])));
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_foreign_language_check CHECK (foreign_language IS NULL OR (foreign_language = ANY (ARRAY['frances'::text, 'ingles'::text])));
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_import_id_fkey FOREIGN KEY (import_id) REFERENCES academic_history_imports(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_import_row_id_fkey FOREIGN KEY (import_row_id) REFERENCES academic_history_import_rows(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_learning_path_check CHECK (learning_path = ANY (ARRAY['regular'::text, 'eja'::text]));
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_record_source_check CHECK (record_source = ANY (ARRAY['import'::text, 'manual'::text]));
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_source_row_check CHECK (source_sheet IS NULL AND source_row IS NULL OR source_sheet IS NOT NULL AND source_row > 0);
ALTER TABLE public.academic_history_enrollments ADD CONSTRAINT academic_history_enrollments_student_class_year_unique UNIQUE (academic_student_id, class_code, school_year);
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_discipline_nonempty CHECK (length(TRIM(BOTH FROM discipline_code)) > 0 AND length(TRIM(BOTH FROM discipline_name)) > 0);
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_discipline_variant_check CHECK (discipline_variant = ANY (ARRAY[''::text, 'frances'::text, 'ingles'::text]));
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_enrollment_id_fkey FOREIGN KEY (enrollment_id) REFERENCES academic_history_enrollments(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_grade_source_check CHECK (grade_source = ANY (ARRAY['import'::text, 'manual'::text]));
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_grade_type_check CHECK (grade_type = ANY (ARRAY['MT1'::text, 'MT2'::text, 'MT3'::text, 'MFD'::text, 'NE'::text, 'MFED'::text, 'REC'::text, 'FINAL'::text, 'OTHER'::text]));
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_grade_value_check CHECK (grade_value IS NULL OR grade_value >= 0::numeric AND grade_value <= 20::numeric);
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_grades ADD CONSTRAINT academic_history_grades_unique UNIQUE (enrollment_id, discipline_code, discipline_variant, grade_type);
ALTER TABLE public.academic_history_import_row_archive ADD CONSTRAINT academic_history_import_row_a_archive_batch_id_source_sheet_key UNIQUE (archive_batch_id, source_sheet, source_row);
ALTER TABLE public.academic_history_import_row_archive ADD CONSTRAINT academic_history_import_row_archive_match_status_check CHECK (match_status = ANY (ARRAY['rejected'::text, 'duplicate'::text]));
ALTER TABLE public.academic_history_import_row_archive ADD CONSTRAINT academic_history_import_row_archive_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_import_row_archive ADD CONSTRAINT academic_history_import_row_archive_source_import_row_id_key UNIQUE (source_import_row_id);
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_import_id_fkey FOREIGN KEY (import_id) REFERENCES academic_history_imports(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_match_score_check CHECK (match_score IS NULL OR match_score >= 0::numeric AND match_score <= 100::numeric);
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_match_status_check CHECK (match_status = ANY (ARRAY['pending'::text, 'candidate'::text, 'confirmed_existing'::text, 'create_new'::text, 'rejected'::text, 'duplicate'::text, 'committed'::text]));
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_name_nonempty CHECK (source_full_name IS NULL OR length(TRIM(BOTH FROM source_full_name)) > 0);
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_proposed_student_id_fkey FOREIGN KEY (proposed_student_id) REFERENCES academic_history_students(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_review_consistency CHECK ((match_status = ANY (ARRAY['confirmed_existing'::text, 'create_new'::text, 'rejected'::text, 'duplicate'::text, 'committed'::text])) AND reviewed_at IS NOT NULL OR (match_status = ANY (ARRAY['pending'::text, 'candidate'::text])));
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_source_row_check CHECK (source_row > 0);
ALTER TABLE public.academic_history_import_rows ADD CONSTRAINT academic_history_import_rows_source_unique UNIQUE (import_id, source_sheet, source_row);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_import_file_name_nonempty CHECK (length(TRIM(BOTH FROM file_name)) > 0);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_import_sha256_format CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-fA-F]{64}$'::text);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_accepted_rows_check CHECK (accepted_rows >= 0);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_committed_by_fkey FOREIGN KEY (committed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_duplicate_rows_check CHECK (duplicate_rows >= 0);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_import_status_check CHECK (import_status = ANY (ARRAY['uploaded'::text, 'parsing'::text, 'review'::text, 'validated'::text, 'committed'::text, 'failed'::text, 'cancelled'::text]));
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_rejected_rows_check CHECK (rejected_rows >= 0);
ALTER TABLE public.academic_history_imports ADD CONSTRAINT academic_history_imports_total_rows_check CHECK (total_rows >= 0);
ALTER TABLE public.academic_history_student_links ADD CONSTRAINT academic_history_student_links_academic_student_id_fkey FOREIGN KEY (academic_student_id) REFERENCES academic_history_students(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_history_student_links ADD CONSTRAINT academic_history_student_links_current_unique UNIQUE (current_student_id, current_school_year);
ALTER TABLE public.academic_history_student_links ADD CONSTRAINT academic_history_student_links_link_method_check CHECK (link_method = ANY (ARRAY['manual'::text, 'exact_process_and_name'::text, 'reviewed_candidate'::text, 'migration'::text, 'year_transition'::text]));
ALTER TABLE public.academic_history_student_links ADD CONSTRAINT academic_history_student_links_linked_by_fkey FOREIGN KEY (linked_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_student_links ADD CONSTRAINT academic_history_student_links_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_history_students ADD CONSTRAINT academic_history_students_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_history_students ADD CONSTRAINT academic_history_students_name_nonempty CHECK (length(TRIM(BOTH FROM full_name)) > 0);
ALTER TABLE public.academic_history_students ADD CONSTRAINT academic_history_students_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_archive_status_check CHECK (archive_status = ANY (ARRAY['uploaded'::text, 'verified'::text, 'failed'::text]));
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_closure_id_fkey FOREIGN KEY (closure_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_file_size_bytes_check CHECK (file_size_bytes > 0);
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_sha256_check CHECK (sha256 ~ '^[0-9a-f]{64}$'::text);
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_storage_path_key UNIQUE (storage_path);
ALTER TABLE public.academic_year_archives ADD CONSTRAINT academic_year_archives_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_audit_log ADD CONSTRAINT academic_year_audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_audit_log ADD CONSTRAINT academic_year_audit_log_closure_id_fkey FOREIGN KEY (closure_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_audit_log ADD CONSTRAINT academic_year_audit_log_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_closure_version_check CHECK (closure_version > 0);
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_council_decisions_snapshot_check CHECK (jsonb_typeof(council_decisions_snapshot) = 'array'::text);
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_previous_version_id_fkey FOREIGN KEY (previous_version_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_school_year_closure_version_key UNIQUE (school_year, closure_version);
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_source_snapshot_sha256_check CHECK (source_snapshot_sha256 IS NULL OR source_snapshot_sha256 ~ '^[0-9a-f]{64}$'::text);
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_status_check CHECK (status = ANY (ARRAY['draft'::text, 'validating'::text, 'blocked'::text, 'results_consolidated'::text, 'archived'::text, 'reviewing'::text, 'transition_ready'::text, 'opened'::text, 'reopened'::text, 'superseded'::text, 'rolled_back'::text]));
ALTER TABLE public.academic_year_closures ADD CONSTRAINT academic_year_closures_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_review_closure_id_current_student_id_key UNIQUE (closure_id, current_student_id);
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_review_selected_academic_student_id_fkey FOREIGN KEY (selected_academic_student_id) REFERENCES academic_history_students(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_reviews_closure_id_fkey FOREIGN KEY (closure_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_reviews_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_reviews_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_reviews_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_reviews_resolution_type_check CHECK (resolution_type IS NULL OR (resolution_type = ANY (ARRAY['link_existing'::text, 'create_new'::text])));
ALTER TABLE public.academic_year_identity_reviews ADD CONSTRAINT academic_year_identity_reviews_review_status_check CHECK (review_status = ANY (ARRAY['pending'::text, 'resolved'::text, 'rejected'::text]));
ALTER TABLE public.academic_year_results ADD CONSTRAINT academic_year_results_academic_student_id_fkey FOREIGN KEY (academic_student_id) REFERENCES academic_history_students(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_results ADD CONSTRAINT academic_year_results_closure_id_current_student_id_key UNIQUE (closure_id, current_student_id);
ALTER TABLE public.academic_year_results ADD CONSTRAINT academic_year_results_closure_id_fkey FOREIGN KEY (closure_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_results ADD CONSTRAINT academic_year_results_final_status_check CHECK (final_status = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'recurso'::text, 'transferido'::text, 'desistente'::text, 'anulado'::text, 'por_apurar'::text]));
ALTER TABLE public.academic_year_results ADD CONSTRAINT academic_year_results_identity_status_check CHECK (identity_status = ANY (ARRAY['pending'::text, 'linked'::text, 'created_new'::text, 'ambiguous'::text]));
ALTER TABLE public.academic_year_results ADD CONSTRAINT academic_year_results_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_test_snapshots ADD CONSTRAINT academic_year_test_snapshots_closure_id_fkey FOREIGN KEY (closure_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_test_snapshots ADD CONSTRAINT academic_year_test_snapshots_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_test_snapshots ADD CONSTRAINT academic_year_test_snapshots_pkey PRIMARY KEY (closure_id);
ALTER TABLE public.academic_year_test_snapshots ADD CONSTRAINT academic_year_test_snapshots_snapshot_status_check CHECK (snapshot_status = ANY (ARRAY['prepared'::text, 'sealed'::text, 'blocked'::text, 'rolled_back'::text]));
ALTER TABLE public.academic_year_transitions ADD CONSTRAINT academic_year_transitions_closure_id_current_student_id_key UNIQUE (closure_id, current_student_id);
ALTER TABLE public.academic_year_transitions ADD CONSTRAINT academic_year_transitions_closure_id_fkey FOREIGN KEY (closure_id) REFERENCES academic_year_closures(id) ON DELETE RESTRICT;
ALTER TABLE public.academic_year_transitions ADD CONSTRAINT academic_year_transitions_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.academic_year_transitions ADD CONSTRAINT academic_year_transitions_pkey PRIMARY KEY (id);
ALTER TABLE public.academic_year_transitions ADD CONSTRAINT academic_year_transitions_review_status_check CHECK (review_status = ANY (ARRAY['not_required'::text, 'pending'::text, 'approved'::text, 'rejected'::text]));
ALTER TABLE public.academic_year_transitions ADD CONSTRAINT academic_year_transitions_transition_type_check CHECK (transition_type = ANY (ARRAY['promote'::text, 'repeat'::text, 'finalist'::text, 'manual_review'::text, 'transfer'::text, 'dropout'::text, 'void'::text, 'pending'::text, 'no_continuation'::text]));
ALTER TABLE public.alunos ADD CONSTRAINT alunos_pkey PRIMARY KEY (id);
ALTER TABLE public.certificado_medias_ciclo ADD CONSTRAINT certificado_medias_ciclo_classe_check CHECK (classe = ANY (ARRAY['9'::text, 'EJA2'::text]));
ALTER TABLE public.certificado_medias_ciclo ADD CONSTRAINT certificado_medias_ciclo_numero_classes_check CHECK (numero_classes = ANY (ARRAY[2, 3]));
ALTER TABLE public.certificado_medias_ciclo ADD CONSTRAINT certificado_medias_ciclo_numero_disciplinas_check CHECK (numero_disciplinas = ANY (ARRAY[11, 12]));
ALTER TABLE public.certificado_medias_ciclo ADD CONSTRAINT certificado_medias_ciclo_pk PRIMARY KEY (aluno_id, classe, ano_lectivo);
ALTER TABLE public.cfg ADD CONSTRAINT cfg_pkey PRIMARY KEY (id);
ALTER TABLE public.chat_comunicados ADD CONSTRAINT chat_comunicados_pkey PRIMARY KEY (id);
ALTER TABLE public.comunicados_store ADD CONSTRAINT comunicados_store_pkey PRIMARY KEY (id);
ALTER TABLE public.config ADD CONSTRAINT config_pkey PRIMARY KEY (id);
ALTER TABLE public.conversas_privadas ADD CONSTRAINT conversas_privadas_pkey PRIMARY KEY (id);
ALTER TABLE public.estatisticas_escolares ADD CONSTRAINT estatisticas_escolares_ano_lectivo_key UNIQUE (ano_lectivo);
ALTER TABLE public.estatisticas_escolares ADD CONSTRAINT estatisticas_escolares_dados_check CHECK (jsonb_typeof(dados) = 'array'::text);
ALTER TABLE public.estatisticas_escolares ADD CONSTRAINT estatisticas_escolares_gerado_por_fkey FOREIGN KEY (gerado_por) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.estatisticas_escolares ADD CONSTRAINT estatisticas_escolares_pkey PRIMARY KEY (id);
ALTER TABLE public.historico ADD CONSTRAINT historico_pkey PRIMARY KEY (id);
ALTER TABLE public.msgs_conversas ADD CONSTRAINT msgs_conversas_pkey PRIMARY KEY (id);
ALTER TABLE public.notas ADD CONSTRAINT notas_pkey PRIMARY KEY (id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_emoji_length_check CHECK (avatar_emoji IS NULL OR char_length(avatar_emoji) <= 16);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_email_key UNIQUE (email);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role = ANY (ARRAY['admin'::text, 'director'::text, 'subdirector_pedagogico'::text, 'subdirector_administrativo'::text, 'chefe_secretaria'::text, 'secretario_administrativo'::text, 'secretario_pedagogico'::text, 'teacher'::text, 'pending'::text]));
ALTER TABLE public.profiles ADD CONSTRAINT profiles_status_check CHECK (status = ANY (ARRAY['active'::text, 'pending'::text, 'blocked'::text]));
ALTER TABLE public.school_settings ADD CONSTRAINT school_settings_pkey PRIMARY KEY (id);
ALTER TABLE public.sge_system_reset_state ADD CONSTRAINT sge_system_reset_state_id_check CHECK (id = true);
ALTER TABLE public.sge_system_reset_state ADD CONSTRAINT sge_system_reset_state_pkey PRIMARY KEY (id);
ALTER TABLE public.sge_system_reset_state ADD CONSTRAINT sge_system_reset_state_reset_by_fkey FOREIGN KEY (reset_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.teacher_permissions ADD CONSTRAINT teacher_permissions_pkey PRIMARY KEY (id);
ALTER TABLE public.teacher_permissions ADD CONSTRAINT teacher_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public.teacher_permissions ADD CONSTRAINT teacher_permissions_user_id_key UNIQUE (user_id);
ALTER TABLE public.teachers ADD CONSTRAINT teachers_pkey PRIMARY KEY (id);
ALTER TABLE public.typing_indicators ADD CONSTRAINT typing_indicators_pkey PRIMARY KEY (id);
ALTER TABLE public.users ADD CONSTRAINT users_pkey PRIMARY KEY (id);

-- 3. Índices adicionais (não backing de constraints)
CREATE INDEX academic_history_audit_entity_idx ON public.academic_history_audit_log USING btree (entity_type, entity_id, occurred_at DESC);
CREATE INDEX academic_history_curricula_class_idx ON public.academic_history_curricula USING btree (learning_path, class_code, is_active);
CREATE INDEX academic_history_enrollments_class_idx ON public.academic_history_enrollments USING btree (class_code, school_year, group_name);
CREATE UNIQUE INDEX academic_history_enrollments_import_row_unique ON public.academic_history_enrollments USING btree (import_row_id) WHERE (import_row_id IS NOT NULL);
CREATE UNIQUE INDEX academic_history_enrollments_source_unique ON public.academic_history_enrollments USING btree (import_id, source_sheet, source_row) WHERE ((import_id IS NOT NULL) AND (source_sheet IS NOT NULL) AND (source_row IS NOT NULL));
CREATE INDEX academic_history_enrollments_student_idx ON public.academic_history_enrollments USING btree (academic_student_id, school_year, class_code);
CREATE UNIQUE INDEX academic_history_enrollments_student_year_class_unique ON public.academic_history_enrollments USING btree (academic_student_id, school_year, class_code);
CREATE INDEX academic_history_grades_enrollment_idx ON public.academic_history_grades USING btree (enrollment_id, discipline_code);
CREATE INDEX academic_history_import_row_archive_batch_idx ON public.academic_history_import_row_archive USING btree (archive_batch_id, match_status);
CREATE INDEX academic_history_import_row_archive_source_idx ON public.academic_history_import_row_archive USING btree (source_school_year, source_class_code, source_group, source_shift);
CREATE INDEX academic_history_import_rows_process_idx ON public.academic_history_import_rows USING btree (source_process_normalized) WHERE (source_process_normalized IS NOT NULL);
CREATE INDEX academic_history_import_rows_review_idx ON public.academic_history_import_rows USING btree (import_id, match_status, source_sheet, source_row);
CREATE UNIQUE INDEX academic_history_imports_active_sha256_unique ON public.academic_history_imports USING btree (file_sha256) WHERE ((file_sha256 IS NOT NULL) AND (import_status = ANY (ARRAY['parsing'::text, 'review'::text, 'validated'::text, 'committed'::text])));
CREATE UNIQUE INDEX academic_history_imports_sha256_unique ON public.academic_history_imports USING btree (file_sha256) WHERE ((file_sha256 IS NOT NULL) AND (import_status <> ALL (ARRAY['failed'::text, 'cancelled'::text])));
CREATE INDEX academic_history_imports_status_idx ON public.academic_history_imports USING btree (import_status, created_at DESC);
CREATE INDEX academic_history_student_links_academic_idx ON public.academic_history_student_links USING btree (academic_student_id);
CREATE INDEX academic_history_students_name_idx ON public.academic_history_students USING btree (full_name_normalized);
CREATE INDEX academic_history_students_name_trgm_idx ON public.academic_history_students USING gin (full_name_normalized gin_trgm_ops);
CREATE INDEX academic_history_students_process_idx ON public.academic_history_students USING btree (process_number_normalized) WHERE (process_number_normalized IS NOT NULL);
CREATE INDEX academic_year_archives_closure_idx ON public.academic_year_archives USING btree (closure_id, uploaded_at DESC);
CREATE UNIQUE INDEX academic_year_archives_one_verified_per_closure ON public.academic_year_archives USING btree (closure_id) WHERE (archive_status = 'verified'::text);
CREATE INDEX academic_year_audit_closure_idx ON public.academic_year_audit_log USING btree (closure_id, occurred_at DESC);
CREATE UNIQUE INDEX academic_year_closures_one_active_version ON public.academic_year_closures USING btree (school_year) WHERE (status = ANY (ARRAY['draft'::text, 'validating'::text, 'blocked'::text, 'results_consolidated'::text, 'reviewing'::text, 'transition_ready'::text, 'reopened'::text]));
CREATE INDEX academic_year_closures_status_idx ON public.academic_year_closures USING btree (status, school_year);
CREATE INDEX academic_year_identity_reviews_status_idx ON public.academic_year_identity_reviews USING btree (closure_id, review_status);
CREATE INDEX academic_year_results_class_idx ON public.academic_year_results USING btree (closure_id, class_code, group_name);
CREATE INDEX academic_year_results_status_idx ON public.academic_year_results USING btree (closure_id, final_status);
CREATE INDEX academic_year_test_snapshots_created_by_idx ON public.academic_year_test_snapshots USING btree (created_by);
CREATE INDEX academic_year_transitions_review_idx ON public.academic_year_transitions USING btree (closure_id, review_status, transition_type);
CREATE UNIQUE INDEX profiles_teacher_id_uidx ON public.profiles USING btree (teacher_id) WHERE (teacher_id IS NOT NULL);
