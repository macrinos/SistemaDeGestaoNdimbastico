-- Evita executar os guards linha a linha durante o reset global autorizado.
-- Fora do reset, os dois mecanismos continuam activos sem qualquer alteração
-- de comportamento. A condição WHEN impede inclusive a chamada PL/pgSQL por linha.
DO $migration$
DECLARE
  v_trigger record;
  v_definition text;
  v_guard_functions oid[] := ARRAY[
    to_regprocedure('public.sge_enforce_reset_generation()')::oid,
    to_regprocedure('private.guard_academic_year_test_scope_mutation()')::oid
  ];
BEGIN
  FOR v_trigger IN
    SELECT t.tgrelid, t.tgname, t.oid, p.oid AS function_oid
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND n.nspname = 'public'
      AND p.oid = ANY(v_guard_functions)
  LOOP
    v_definition := pg_get_triggerdef(v_trigger.oid);

    -- A trigger de academic_history_grades já recebeu esta condição na PR #100.
    IF position('current_setting(''sge.allow_reset''' IN v_definition) > 0 THEN
      CONTINUE;
    END IF;

    v_definition := replace(
      v_definition,
      ' FOR EACH ROW EXECUTE FUNCTION ',
      ' FOR EACH ROW WHEN (current_setting(''sge.allow_reset'', true) IS DISTINCT FROM ''on'') EXECUTE FUNCTION '
    );

    IF v_definition = pg_get_triggerdef(v_trigger.oid) THEN
      RAISE EXCEPTION 'Não foi possível preparar o bypass seguro do trigger %.%', v_trigger.tgrelid::regclass, v_trigger.tgname;
    END IF;

    EXECUTE format('DROP TRIGGER %I ON %s', v_trigger.tgname, v_trigger.tgrelid::regclass);
    EXECUTE v_definition;
  END LOOP;
END;
$migration$;
