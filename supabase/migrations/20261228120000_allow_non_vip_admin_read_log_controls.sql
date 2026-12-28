BEGIN;

-- Todos os administradores podem consultar o estado do controlo de logs.
-- A alteração das regras e da automação continua exclusivamente VIP.
CREATE OR REPLACE FUNCTION private.sge_get_log_controls()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = (SELECT auth.uid())
       AND p.role = 'admin'
       AND p.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Apenas administradores activos podem consultar o Controlo de Consumo de Logs.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'rules', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.profile_key, r.operation_key)
      FROM public.sge_log_control_rules r
    ), '[]'::jsonb),
    'audit', COALESCE((
      SELECT jsonb_agg(to_jsonb(a) ORDER BY a.created_at DESC, a.id DESC)
      FROM (
        SELECT * FROM public.sge_log_control_audit
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      ) a
    ), '[]'::jsonb),
    'automaticEnabled', COALESCE((
      SELECT c.enabled
      FROM public.sge_log_automation_control c
      WHERE c.singleton = true
    ), true)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

COMMIT;
