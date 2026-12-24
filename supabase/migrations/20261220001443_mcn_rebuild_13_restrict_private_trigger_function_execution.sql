
REVOKE ALL ON FUNCTION private.capture_academic_year_test_snapshot_trigger() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.ensure_academic_year_test_snapshot_before_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.guard_academic_year_test_scope_mutation() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.protect_profile_privileges() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.refresh_academic_year_test_snapshot_after_identity_review() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM PUBLIC, anon, authenticated, service_role;
