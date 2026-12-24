-- Permite registar explicitamente a substituição integral de importações.
-- A nova acção é usada pela RPC transaccional de reimportação do Histórico Escolar.
alter table public.academic_history_audit_log
  drop constraint if exists academic_history_audit_log_action_check;

alter table public.academic_history_audit_log
  add constraint academic_history_audit_log_action_check
  check (action = any (array[
    'created'::text,
    'updated'::text,
    'matched'::text,
    'rejected'::text,
    'committed'::text,
    'corrected'::text,
    'exported'::text,
    'deleted'::text,
    'replaced'::text
  ]));
