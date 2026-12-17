-- SNAPSHOT DE TRIGGERS — SGE Ndimbástico
-- Origem: catálogo Supabase produção, 17/12/2026.
-- Contém 61 triggers distintos; não inclui triggers internos de FK.
-- NÃO aplicar directamente sem criar/rever previamente as funções referenciadas,
-- tabelas, permissões, ownership e ordem de execução.

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_audit_log FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_curricula FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_curriculum_disciplines FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_history_enrollments BEFORE INSERT OR DELETE OR UPDATE ON academic_history_enrollments FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_enrollments FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_history_grades BEFORE INSERT OR DELETE OR UPDATE ON academic_history_grades FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_grades FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_import_row_archive FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_import_rows BEFORE INSERT OR DELETE OR UPDATE ON academic_history_import_rows FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_import_rows FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_history_rotate_archive_batch BEFORE UPDATE OF file_sha256 ON academic_history_imports FOR EACH ROW EXECUTE FUNCTION private.rotate_academic_history_archive_batch();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_imports FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_history_links BEFORE INSERT OR DELETE OR UPDATE ON academic_history_student_links FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_student_links FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_history_students BEFORE INSERT OR DELETE OR UPDATE ON academic_history_students FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_history_students FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_archives FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_audit_log FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_snapshot_after_insert AFTER INSERT ON academic_year_closures FOR EACH ROW EXECUTE FUNCTION private.capture_academic_year_test_snapshot_trigger();

CREATE TRIGGER academic_year_test_snapshot_after_update AFTER UPDATE ON academic_year_closures FOR EACH ROW EXECUTE FUNCTION private.capture_academic_year_test_snapshot_trigger();

CREATE TRIGGER academic_year_test_snapshot_before_update BEFORE UPDATE ON academic_year_closures FOR EACH ROW EXECUTE FUNCTION private.ensure_academic_year_test_snapshot_before_update();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_closures FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_snapshot_after_identity_review AFTER UPDATE ON academic_year_identity_reviews FOR EACH ROW EXECUTE FUNCTION private.refresh_academic_year_test_snapshot_after_identity_review();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_identity_reviews FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_results FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_test_snapshots FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON academic_year_transitions FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_alunos BEFORE INSERT OR DELETE OR UPDATE ON alunos FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON alunos FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON alunos FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON certificado_medias_ciclo FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER academic_year_test_guard_cfg BEFORE INSERT OR DELETE OR UPDATE ON cfg FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON cfg FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON cfg FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON chat_comunicados FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON chat_comunicados FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON comunicados_store FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON comunicados_store FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON config FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON config FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON conversas_privadas FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON conversas_privadas FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON historico FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON historico FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON msgs_conversas FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON msgs_conversas FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON notas FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON notas FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER protect_profile_privileges BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION private.protect_profile_privileges();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON profiles FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON school_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON school_settings FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_clear_school_statistics_before_reset BEFORE UPDATE OF generation ON sge_system_reset_state FOR EACH ROW EXECUTE FUNCTION sge_clear_school_statistics_on_reset();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON sge_system_reset_state FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON teacher_permissions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON teacher_permissions FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON teachers FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON typing_indicators FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON typing_indicators FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();

CREATE TRIGGER set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER sge_reset_generation_guard BEFORE INSERT OR DELETE OR UPDATE ON users FOR EACH ROW WHEN (current_setting('sge.allow_reset'::text, true) IS DISTINCT FROM 'on'::text) EXECUTE FUNCTION sge_enforce_reset_generation();
