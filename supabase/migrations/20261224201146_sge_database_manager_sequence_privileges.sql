-- Reforço de privilégios da sequência de auditoria do gestor.
begin;
revoke all on sequence public.sge_database_audit_log_id_seq from public, anon, authenticated;
grant usage, select on sequence public.sge_database_audit_log_id_seq to service_role;
commit;
