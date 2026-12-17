-- O reset autorizado deve ultrapassar a protecção de escopo dos testes reversíveis.
-- A flag é local à transacção e só é activada por sge_execute_system_reset.
CREATE OR REPLACE FUNCTION private.guard_academic_year_test_scope_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_test record;
  v_old jsonb;
  v_new jsonb;
  v_in_scope boolean;
  v_allowed_id text;
BEGIN
  -- O reset global é uma operação administrativa autenticada e transaccional.
  -- Sem este bypass, cada DELETE volta a percorrer snapshots e pode expirar
  -- mesmo quando não existem testes reversíveis activos.
  IF current_setting('sge.allow_reset', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  v_old := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  v_new := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  v_allowed_id := nullif(current_setting('app.academic_year_test_closure_id', true), '');

  FOR v_test IN
    SELECT s.closure_id, c.school_year, c.next_school_year
    FROM public.academic_year_test_snapshots s
    JOIN public.academic_year_closures c ON c.id = s.closure_id
    WHERE s.is_test = true
      AND s.snapshot_status IN ('prepared', 'sealed', 'blocked')
      AND c.status <> 'rolled_back'
  LOOP
    IF v_allowed_id = v_test.closure_id::text THEN
      CONTINUE;
    END IF;

    v_in_scope := false;
    IF TG_TABLE_NAME = 'alunos' THEN
      v_in_scope :=
        coalesce(v_old->'data'->>'anoLectivo', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->'data'->>'anoLectivo', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_student_links' THEN
      v_in_scope :=
        coalesce(v_old->>'current_school_year', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->>'current_school_year', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_enrollments' THEN
      v_in_scope :=
        coalesce(v_old->>'school_year', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->>'school_year', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_grades' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.academic_history_enrollments e
        WHERE e.id::text IN (coalesce(v_old->>'enrollment_id', ''), coalesce(v_new->>'enrollment_id', ''))
          AND e.school_year IN (v_test.school_year, v_test.next_school_year)
      ) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'academic_history_students' THEN
      SELECT (
        coalesce(v_old->>'id', '') IN (
          SELECT l.academic_student_id::text
          FROM public.academic_history_student_links l
          WHERE l.current_school_year IN (v_test.school_year, v_test.next_school_year)
        )
        OR coalesce(v_new->>'id', '') IN (
          SELECT l.academic_student_id::text
          FROM public.academic_history_student_links l
          WHERE l.current_school_year IN (v_test.school_year, v_test.next_school_year)
        )
        OR v_old->'identity_data'->>'closure_id' = v_test.closure_id::text
        OR v_new->'identity_data'->>'closure_id' = v_test.closure_id::text
      ) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'academic_history_import_rows' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.academic_history_students s
        WHERE s.id::text IN (coalesce(v_old->>'proposed_student_id', ''), coalesce(v_new->>'proposed_student_id', ''))
          AND s.identity_data->>'closure_id' = v_test.closure_id::text
      ) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'cfg' THEN
      v_in_scope := coalesce(v_old->>'id', '') = 'main' OR coalesce(v_new->>'id', '') = 'main';
    END IF;

    IF v_in_scope THEN
      RAISE EXCEPTION 'Os dados dos anos % e % estão protegidos pelo teste reversível %. Reverta o teste antes de efectuar alterações.',
        v_test.school_year, v_test.next_school_year, v_test.closure_id
        USING errcode = '55000';
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
