-- Evita executar triggers por cada uma das 112 mil linhas durante o reset.
-- A protecção de alterações mantém-se em todas as operações normais; só é
-- ignorada quando sge_execute_system_reset define explicitamente sge.allow_reset=on.

DROP TRIGGER IF EXISTS academic_year_test_guard_history_grades
  ON public.academic_history_grades;

CREATE TRIGGER academic_year_test_guard_history_grades
BEFORE INSERT OR DELETE OR UPDATE ON public.academic_history_grades
FOR EACH ROW
WHEN (current_setting('sge.allow_reset', true) IS DISTINCT FROM 'on')
EXECUTE FUNCTION private.guard_academic_year_test_scope_mutation();

DROP TRIGGER IF EXISTS sge_reset_generation_guard
  ON public.academic_history_grades;

CREATE TRIGGER sge_reset_generation_guard
BEFORE INSERT OR DELETE OR UPDATE ON public.academic_history_grades
FOR EACH ROW
WHEN (current_setting('sge.allow_reset', true) IS DISTINCT FROM 'on')
EXECUTE FUNCTION public.sge_enforce_reset_generation();
