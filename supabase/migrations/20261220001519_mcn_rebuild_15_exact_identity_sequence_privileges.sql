
REVOKE ALL PRIVILEGES ON SEQUENCE public.academic_history_audit_log_id_seq FROM anon, authenticated, service_role;
GRANT SELECT, USAGE, UPDATE ON SEQUENCE public.academic_history_audit_log_id_seq TO anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON SEQUENCE public.academic_year_audit_log_id_seq FROM anon, authenticated, service_role;
GRANT SELECT, USAGE ON SEQUENCE public.academic_year_audit_log_id_seq TO anon, authenticated;
GRANT SELECT, USAGE, UPDATE ON SEQUENCE public.academic_year_audit_log_id_seq TO service_role;
