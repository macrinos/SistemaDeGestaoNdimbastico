-- Controlo VIP de operações que geram tráfego/logs no Supabase.
-- Defaults permissivos: nenhuma operação existente é bloqueada até decisão explícita do VIP.
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.sge_log_control_rules (
  profile_key text NOT NULL CHECK (profile_key IN ('teacher','admin_non_vip')),
  operation_key text NOT NULL CHECK (operation_key IN ('*','notes_write','teacher_roster_read','teacher_roster_write','teacher_sync','sync_incremental')),
  enabled boolean NOT NULL DEFAULT true,
  blocked_until timestamptz,
  reason text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_key, operation_key)
);
ALTER TABLE public.sge_log_control_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sge_log_control_rules FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sge_log_control_rules TO service_role;

CREATE TABLE IF NOT EXISTS public.sge_log_control_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  profile_key text NOT NULL,
  operation_key text NOT NULL,
  old_enabled boolean,
  new_enabled boolean NOT NULL,
  old_blocked_until timestamptz,
  new_blocked_until timestamptz,
  reason text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sge_log_control_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sge_log_control_audit FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT ON public.sge_log_control_audit TO service_role;

CREATE OR REPLACE FUNCTION private.sge_is_admin_vip()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
     WHERE p.id = (SELECT auth.uid())
       AND p.role = 'admin'
       AND p.status = 'active'
       AND lower(btrim(p.email)) = 'macrinondimba@gmail.com'
       AND lower(btrim(coalesce(auth.jwt()->>'email',''))) = 'macrinondimba@gmail.com'
  );
$$;

CREATE OR REPLACE FUNCTION private.sge_assert_log_operation(p_operation text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_profile_key text;
  v_enabled boolean;
  v_blocked_until timestamptz;
  v_found boolean := false;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN;
  END IF;
  SELECT * INTO v_profile
    FROM public.profiles
   WHERE id = (SELECT auth.uid())
   LIMIT 1;
  IF NOT FOUND OR v_profile.status <> 'active' THEN
    RAISE EXCEPTION 'Conta não activa para executar esta operação.' USING ERRCODE = '42501';
  END IF;
  IF private.sge_is_admin_vip() THEN
    RETURN;
  END IF;
  IF v_profile.role = 'teacher' THEN
    v_profile_key := 'teacher';
  ELSIF v_profile.role IN ('admin','director','subdirector_pedagogico','subdirector_administrativo','chefe_secretaria','secretario_administrativo','secretario_pedagogico') THEN
    v_profile_key := 'admin_non_vip';
  ELSE
    RAISE EXCEPTION 'Perfil não autorizado para esta operação.' USING ERRCODE = '42501';
  END IF;

  SELECT r.enabled, r.blocked_until, true
    INTO v_enabled, v_blocked_until, v_found
    FROM public.sge_log_control_rules r
   WHERE r.profile_key = v_profile_key
     AND r.operation_key IN ('*', p_operation)
   ORDER BY CASE WHEN r.operation_key = p_operation THEN 0 ELSE 1 END
   LIMIT 1;
  IF v_found AND NOT v_enabled
     AND (v_blocked_until IS NULL OR v_blocked_until > now()) THEN
    RAISE EXCEPTION 'Operação temporariamente indisponível por decisão do Administrador VIP.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.sge_log_operation_allowed(p_operation text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_profile_key text;
  v_rule public.sge_log_control_rules%ROWTYPE;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR private.sge_is_admin_vip() THEN
    RETURN true;
  END IF;
  SELECT * INTO v_profile FROM public.profiles
   WHERE id = (SELECT auth.uid()) LIMIT 1;
  IF NOT FOUND OR v_profile.status <> 'active' THEN
    RETURN false;
  END IF;
  IF v_profile.role = 'teacher' THEN
    v_profile_key := 'teacher';
  ELSIF v_profile.role IN ('admin','director','subdirector_pedagogico','subdirector_administrativo','chefe_secretaria','secretario_administrativo','secretario_pedagogico') THEN
    v_profile_key := 'admin_non_vip';
  ELSE
    RETURN false;
  END IF;
  SELECT * INTO v_rule FROM public.sge_log_control_rules
   WHERE profile_key = v_profile_key
     AND operation_key IN ('*', p_operation)
   ORDER BY CASE WHEN operation_key = p_operation THEN 0 ELSE 1 END
   LIMIT 1;
  IF NOT FOUND THEN RETURN true; END IF;
  RETURN v_rule.enabled OR (v_rule.blocked_until IS NOT NULL AND v_rule.blocked_until <= now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.sge_sync_change_watermark()
RETURNS bigint
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF NOT private.sge_log_operation_allowed('sync_incremental') THEN
    RAISE EXCEPTION 'A sincronização incremental foi bloqueada pelo Administrador VIP.' USING ERRCODE = '42501';
  END IF;
  IF private.is_active_staff() THEN
    RETURN COALESCE((
      SELECT c.seq
      FROM public.sge_sync_changes AS c
      ORDER BY c.seq DESC
      LIMIT 1
    ), 0);
  END IF;
  RETURN COALESCE((
    SELECT c.seq
    FROM public.sge_sync_changes AS c
    WHERE c.scope_user_id = v_uid
    ORDER BY c.seq DESC
    LIMIT 1
  ), 0);
END;
$function$;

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
    ), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION private.sge_set_log_control(
  p_profile text,
  p_operation text,
  p_enabled boolean,
  p_blocked_until timestamptz DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old public.sge_log_control_rules%ROWTYPE;
  v_reason text := left(btrim(coalesce(p_reason,'')), 500);
  v_had_old boolean := false;
  v_target text;
BEGIN
  IF NOT private.sge_is_admin_vip() THEN
    RAISE EXCEPTION 'Apenas o Administrador VIP pode alterar o Controlo de Consumo de Logs.' USING ERRCODE = '42501';
  END IF;
  IF p_profile NOT IN ('teacher','admin_non_vip')
     OR p_operation NOT IN ('*','notes_write','teacher_roster_read','teacher_roster_write','teacher_sync','sync_incremental')
     OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Configuração de controlo inválida.';
  END IF;
  IF p_blocked_until IS NOT NULL AND p_blocked_until <= now() THEN
    RAISE EXCEPTION 'A data de fim do bloqueio tem de estar no futuro.';
  END IF;
  IF p_operation = '*' THEN
    FOREACH v_target IN ARRAY ARRAY['notes_write','teacher_roster_read','teacher_roster_write','teacher_sync','sync_incremental'] LOOP
      PERFORM private.sge_set_log_control(p_profile,v_target,p_enabled,p_blocked_until,p_reason);
    END LOOP;
  END IF;
  SELECT * INTO v_old
    FROM public.sge_log_control_rules
   WHERE profile_key = p_profile AND operation_key = p_operation
   FOR UPDATE;
  v_had_old := FOUND;
  INSERT INTO public.sge_log_control_rules(profile_key,operation_key,enabled,blocked_until,reason,updated_by,updated_at)
  VALUES (p_profile,p_operation,p_enabled,p_blocked_until,v_reason,(SELECT auth.uid()),now())
  ON CONFLICT (profile_key,operation_key) DO UPDATE
    SET enabled=EXCLUDED.enabled,
        blocked_until=EXCLUDED.blocked_until,
        reason=EXCLUDED.reason,
        updated_by=EXCLUDED.updated_by,
        updated_at=now();
  INSERT INTO public.sge_log_control_audit(
    profile_key,operation_key,old_enabled,new_enabled,old_blocked_until,new_blocked_until,reason,actor_id
  ) VALUES (
    p_profile,p_operation,
    CASE WHEN v_had_old THEN v_old.enabled ELSE NULL END,
    p_enabled,
    CASE WHEN v_had_old THEN v_old.blocked_until ELSE NULL END,
    p_blocked_until,v_reason,(SELECT auth.uid())
  );
  RETURN jsonb_build_object('saved',true);
END;
$$;

CREATE OR REPLACE FUNCTION public.sge_get_log_controls()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$ SELECT private.sge_get_log_controls(); $$;

CREATE OR REPLACE FUNCTION public.sge_set_log_control(
  p_profile text,
  p_operation text,
  p_enabled boolean,
  p_blocked_until timestamptz DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER
SET search_path = ''
AS $$ SELECT private.sge_set_log_control(p_profile,p_operation,p_enabled,p_blocked_until,p_reason); $$;

DROP POLICY IF EXISTS sge_sync_changes_log_control ON public.sge_sync_changes;
CREATE POLICY sge_sync_changes_log_control
  ON public.sge_sync_changes
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING ((SELECT private.sge_log_operation_allowed('sync_incremental')));

CREATE OR REPLACE FUNCTION private.sge_guard_notes_log_control()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.sge_assert_log_operation('notes_write');
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sge_notes_log_control_guard ON public.notas;
CREATE TRIGGER sge_notes_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.notas
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_notes_log_control();

REVOKE ALL ON FUNCTION private.sge_is_admin_vip() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sge_assert_log_operation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_get_log_controls() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_log_operation_allowed(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_set_log_control(text,text,boolean,timestamptz,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_guard_notes_log_control() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_is_admin_vip() TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_assert_log_operation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_get_log_controls() TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_log_operation_allowed(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_set_log_control(text,text,boolean,timestamptz,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sge_get_log_controls() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sge_set_log_control(text,text,boolean,timestamptz,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_get_log_controls() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sge_set_log_control(text,text,boolean,timestamptz,text) TO authenticated;
