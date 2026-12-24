CREATE OR REPLACE FUNCTION public.sge_execute_system_reset(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_generation bigint;
  v_counts jsonb := '{}'::jsonb;
  v_n bigint;
  v_total bigint;
BEGIN
  IF p_admin_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_admin_id AND role = 'admin' AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Administrador activo não validado.';
  END IF;

  PERFORM set_config('sge.allow_reset', 'on', true);

  DELETE FROM public.academic_year_results WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_results', v_n);

  DELETE FROM public.academic_year_identity_reviews WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_identity_reviews', v_n);

  DELETE FROM public.academic_year_transitions WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_transitions', v_n);

  DELETE FROM public.academic_year_archives WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_archives', v_n);

  DELETE FROM public.academic_year_audit_log WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_audit_log', v_n);

  DELETE FROM public.academic_year_test_snapshots WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_test_snapshots', v_n);

  DELETE FROM public.academic_year_closures WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_year_closures', v_n);

  DELETE FROM public.academic_history_grades WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_grades', v_n);

  -- Apagar matrículas históricas em lotes para evitar statement_timeout
  -- durante as verificações da FK academic_history_grades_enrollment_id_fkey.
  v_total := 0;
  LOOP
    WITH batch AS (
      SELECT id
      FROM public.academic_history_enrollments
      ORDER BY id
      LIMIT 100
    )
    DELETE FROM public.academic_history_enrollments e
    USING batch
    WHERE e.id = batch.id;

    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
    EXIT WHEN v_n = 0;
  END LOOP;
  v_counts := v_counts || jsonb_build_object('academic_history_enrollments', v_total);

  DELETE FROM public.academic_history_student_links WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_student_links', v_n);

  DELETE FROM public.academic_history_import_rows WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_import_rows', v_n);

  DELETE FROM public.academic_history_import_row_archive WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_import_row_archive', v_n);

  DELETE FROM public.academic_history_imports WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_imports', v_n);

  DELETE FROM public.academic_history_audit_log WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_audit_log', v_n);

  DELETE FROM public.academic_history_students WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('academic_history_students', v_n);

  DELETE FROM public.estatisticas_escolares WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('estatisticas_escolares', v_n);

  DELETE FROM public.certificado_medias_ciclo WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('certificado_medias_ciclo', v_n);

  DELETE FROM public.notas WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('notas', v_n);

  DELETE FROM public.alunos WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('alunos', v_n);

  DELETE FROM public.historico WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('historico', v_n);

  DELETE FROM public.comunicados_store WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('comunicados_store', v_n);

  DELETE FROM public.chat_comunicados WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('chat_comunicados', v_n);

  DELETE FROM public.msgs_conversas WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('msgs_conversas', v_n);

  DELETE FROM public.conversas_privadas WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('conversas_privadas', v_n);

  DELETE FROM public.typing_indicators WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('typing_indicators', v_n);

  DELETE FROM public.teachers WHERE true;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('teachers', v_n);

  DELETE FROM public.teacher_permissions WHERE user_id <> p_admin_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('teacher_permissions', v_n);

  DELETE FROM public.users WHERE id <> p_admin_id::text;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('users', v_n);

  DELETE FROM public.profiles WHERE id <> p_admin_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('profiles', v_n);

  UPDATE public.sge_system_reset_state
  SET generation = generation + 1,
      reset_at = now(),
      reset_by = p_admin_id,
      report = v_counts
  WHERE id = true
  RETURNING generation INTO v_generation;

  RETURN jsonb_build_object(
    'generation', v_generation,
    'counts', v_counts,
    'preserved', jsonb_build_array(
      'conta do administrador',
      'public.cfg',
      'public.config',
      'public.school_settings',
      'insígnia e recursos em school-assets',
      'currículos e disciplinas-base'
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.sge_get_reset_generation()
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select generation
  from public.sge_system_reset_state
  where id = true;
$function$;
