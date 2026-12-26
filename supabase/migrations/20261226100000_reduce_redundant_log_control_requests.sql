-- Reduz uma chamada RPC ao abrir o painel: regras, auditoria e estado global
-- da automação passam a ser devolvidos por sge_get_log_controls().
-- Não altera a política de segurança nem desliga logs de infraestrutura Supabase.
CREATE OR REPLACE FUNCTION private.sge_get_log_controls()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_result jsonb;
BEGIN
  IF NOT private.sge_is_admin_vip() THEN
    RAISE EXCEPTION 'Apenas o Administrador VIP pode consultar o Controlo de Consumo de Logs.' USING ERRCODE = '42501';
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
