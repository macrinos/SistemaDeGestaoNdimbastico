-- A função de commit bloqueia a identidade histórica com SELECT ... FOR UPDATE.
-- PostgreSQL exige UPDATE na tabela para esse bloqueio. A RLS continua a limitar
-- qualquer operação às contas autorizadas pela política academic_history_students_admin_all.
grant update on table public.academic_history_students to authenticated;
