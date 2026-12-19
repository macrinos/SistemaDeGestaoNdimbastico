-- Consolidar políticas RLS redundantes da tabela de auditoria do Histórico Escolar.
-- A política admin_all já cobre SELECT, INSERT, UPDATE e DELETE para authenticated,
-- sempre condicionada a private.can_manage_academic_history().
drop policy if exists academic_history_audit_log_admin_insert
  on public.academic_history_audit_log;

drop policy if exists academic_history_audit_log_admin_select
  on public.academic_history_audit_log;

-- Garantir que a política abrangente esperada continua presente e inalterada.
do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'academic_history_audit_log'
      and policyname = 'academic_history_audit_log_admin_all'
      and cmd = 'ALL'
      and roles = array['authenticated']::name[]
  ) then
    raise exception 'A política RLS academic_history_audit_log_admin_all não existe ou foi alterada; migração cancelada.';
  end if;
end;
$$;
