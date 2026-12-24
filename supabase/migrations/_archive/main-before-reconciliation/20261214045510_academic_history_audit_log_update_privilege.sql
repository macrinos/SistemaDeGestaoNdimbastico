-- A função commit_academic_history_import_ready_rows actualiza o registo de auditoria
-- quando a importação fica parcialmente confirmada. A RLS já restringe UPDATE
-- a Administração/Secretaria através de private.can_manage_academic_history().
grant update on table public.academic_history_audit_log to authenticated;
