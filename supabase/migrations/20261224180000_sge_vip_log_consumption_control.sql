-- Controlo VIP de operações que geram tráfego/logs no Supabase.
-- Defaults permissivos: nenhuma operação existente é bloqueada até decisão explícita do VIP.
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.sge_log_control_rules (
  profile_key text NOT NULL CHECK (profile_key IN ('teacher','admin_non_vip')),
  operation_key text NOT NULL CHECK (operation_key IN ('*','notes_write','data_sync_write','audit_log_write','manual_notes_sync','minipauta_sync','teacher_roster_read','teacher_roster_write','teacher_sync','sync_incremental','academic_history_write')),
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
  -- Operações de reset iniciadas pelo servidor não podem ser bloqueadas pelo painel.
  IF current_setting('sge.allow_reset', true) = 'on' THEN
    RETURN;
  END IF;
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

CREATE OR REPLACE FUNCTION public.sge_check_log_operation(p_operation text)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF p_operation NOT IN ('notes_write','data_sync_write','audit_log_write','manual_notes_sync','minipauta_sync','sync_incremental','academic_history_write') THEN
    RAISE EXCEPTION 'Operação de sincronização inválida.' USING ERRCODE = '22023';
  END IF;
  PERFORM private.sge_assert_log_operation(p_operation);
END;
$function$;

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
     OR p_operation NOT IN ('*','notes_write','data_sync_write','audit_log_write','manual_notes_sync','minipauta_sync','teacher_roster_read','teacher_roster_write','teacher_sync','sync_incremental','academic_history_write')
     OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Configuração de controlo inválida.';
  END IF;
  IF p_blocked_until IS NOT NULL AND p_blocked_until <= now() THEN
    RAISE EXCEPTION 'A data de fim do bloqueio tem de estar no futuro.';
  END IF;
  IF p_operation = '*' THEN
    FOREACH v_target IN ARRAY
      CASE WHEN p_profile = 'teacher'
        THEN ARRAY['notes_write','data_sync_write','audit_log_write','manual_notes_sync','minipauta_sync','sync_incremental']::text[]
        ELSE ARRAY['notes_write','data_sync_write','audit_log_write','manual_notes_sync','minipauta_sync','teacher_roster_read','teacher_roster_write','teacher_sync','sync_incremental','academic_history_write']::text[]
      END
    LOOP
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

CREATE OR REPLACE FUNCTION public.sge_sync_note_fields(p_notes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_item jsonb;
  v_result jsonb := '[]'::jsonb;
  v_id text;
  v_aluno_id text;
  v_disciplina text;
  v_ano_lectivo text;
  v_fields jsonb;
  v_key text;
  v_updated_at bigint;
  v_updated_by_name text;
  v_updated_by_role text;
  v_data jsonb;
  v_status text;
  v_error text;
  v_allowed text[] := ARRAY[
    'mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'
  ];
BEGIN
  PERFORM set_config('sge.log_operation', 'manual_notes_sync', true);
  PERFORM private.sge_assert_log_operation('manual_notes_sync');
  PERFORM set_config('sge.log_operation_checked', 'manual_notes_sync', true);
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'É necessária uma sessão autenticada para sincronizar notas.'
      USING ERRCODE = '42501';
  END IF;

  IF p_notes IS NULL OR jsonb_typeof(p_notes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A lista de notas tem de ser um array JSON.';
  END IF;
  IF jsonb_array_length(p_notes) < 1 OR jsonb_array_length(p_notes) > 200 THEN
    RAISE EXCEPTION 'O lote de notas tem de conter entre 1 e 200 registos.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_notes) AS item(value)
    GROUP BY item.value ->> 'id'
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'O lote contém identificadores de nota duplicados.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_notes)
  LOOP
    v_id := NULLIF(btrim(v_item ->> 'id'), '');
    v_aluno_id := NULLIF(btrim(v_item ->> 'alunoId'), '');
    v_disciplina := NULLIF(btrim(v_item ->> 'disciplina'), '');
    v_ano_lectivo := NULLIF(btrim(v_item ->> 'anoLectivo'), '');
    v_fields := v_item -> 'fields';
    v_updated_by_name := NULLIF(v_item ->> 'updatedByName', '');

    IF v_id IS NULL OR v_aluno_id IS NULL OR v_disciplina IS NULL OR v_ano_lectivo IS NULL THEN
      RAISE EXCEPTION 'A nota não identifica aluno, disciplina, ano lectivo e registo.';
    END IF;

    IF jsonb_typeof(v_fields) IS DISTINCT FROM 'object' OR v_fields = '{}'::jsonb THEN
      RAISE EXCEPTION 'A nota tem de conter pelo menos um campo de classificação.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_object_keys(v_fields) AS k(key)
      WHERE NOT (k.key = ANY(v_allowed))
    ) THEN
      RAISE EXCEPTION 'A nota contém campos de classificação inválidos.';
    END IF;

    FOR v_key IN SELECT jsonb_object_keys(v_fields)
    LOOP
      IF jsonb_typeof(v_fields -> v_key) NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'Os valores das classificações têm de ser números ou nulos.';
      END IF;
    END LOOP;

    v_updated_at := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
    SELECT p.role INTO v_updated_by_role
      FROM public.profiles AS p
     WHERE p.id = (SELECT auth.uid());

    v_data := NULL;
    v_status := 'conflict';
    v_error := NULL;

    BEGIN
      UPDATE public.notas AS n
         SET data = n.data || v_fields || jsonb_build_object(
           '_updatedAt', v_updated_at,
           '_updatedBy', (SELECT auth.uid())::text,
           '_updatedByName', v_updated_by_name,
           '_updatedByRole', v_updated_by_role
         )
       WHERE n.id = v_id
         AND n.data ->> 'alunoId' = v_aluno_id
         AND n.data ->> 'disciplina' = v_disciplina
         AND n.data ->> 'anoLectivo' = v_ano_lectivo
      RETURNING n.data INTO v_data;

      IF FOUND THEN
        v_status := 'updated';
      ELSE
        INSERT INTO public.notas (id, data)
        VALUES (
          v_id,
          jsonb_build_object(
            'alunoId', v_aluno_id,
            'disciplina', v_disciplina,
            'anoLectivo', v_ano_lectivo
          ) || v_fields || jsonb_build_object(
            '_updatedAt', v_updated_at,
            '_updatedBy', (SELECT auth.uid())::text,
            '_updatedByName', v_updated_by_name,
            '_updatedByRole', v_updated_by_role
          )
        )
        ON CONFLICT (id) DO NOTHING
        RETURNING data INTO v_data;

        IF FOUND THEN
          v_status := 'inserted';
        ELSE
          SELECT n.data INTO v_data
            FROM public.notas AS n
           WHERE n.id = v_id;
          v_status := 'conflict';
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_status := 'error';
      v_data := NULL;
      v_error := SQLERRM;
    END;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'id', v_id,
      'status', v_status,
      'data', v_data,
      'error', v_error
    ));
  END LOOP;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sge_sync_minipauta_notes(p_notes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_item jsonb;
  v_result jsonb := '[]'::jsonb;
  v_id text;
  v_aluno_id text;
  v_disciplina text;
  v_ano_lectivo text;
  v_trimestre integer;
  v_keys text[];
  v_key text;
  v_fields jsonb;
  v_expected jsonb;
  v_updated_at bigint;
  v_updated_by text;
  v_updated_by_name text;
  v_updated_by_role text;
  v_data jsonb;
  v_status text;
  v_error text;
BEGIN
  PERFORM set_config('sge.log_operation', 'minipauta_sync', true);
  PERFORM private.sge_assert_log_operation('minipauta_sync');
  PERFORM set_config('sge.log_operation_checked', 'minipauta_sync', true);
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'É necessária uma sessão autenticada para sincronizar notas.'
      USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_notes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A lista de notas da Mini-Pauta tem de ser um array JSON.';
  END IF;

  IF jsonb_array_length(p_notes) < 1 OR jsonb_array_length(p_notes) > 200 THEN
    RAISE EXCEPTION 'A sincronização da Mini-Pauta aceita entre 1 e 200 notas por lote.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_notes) AS item(value)
    GROUP BY item.value ->> 'id'
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'O lote da Mini-Pauta contém identificadores de nota duplicados.';
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_notes)
  LOOP
    v_id := NULLIF(btrim(v_item ->> 'id'), '');
    v_aluno_id := NULLIF(btrim(v_item ->> 'alunoId'), '');
    v_disciplina := NULLIF(btrim(v_item ->> 'disciplina'), '');
    v_ano_lectivo := NULLIF(btrim(v_item ->> 'anoLectivo'), '');
    v_trimestre := NULLIF(v_item ->> 'trimestre', '')::integer;
    v_fields := v_item -> 'fields';
    v_expected := NULLIF(v_item -> 'expected', 'null'::jsonb);

    IF v_id IS NULL OR v_aluno_id IS NULL OR v_disciplina IS NULL OR v_ano_lectivo IS NULL THEN
      RAISE EXCEPTION 'Uma nota da Mini-Pauta não identifica aluno, disciplina, ano lectivo e registo.';
    END IF;

    IF v_trimestre IS NULL OR v_trimestre NOT IN (1, 2, 3) THEN
      RAISE EXCEPTION 'O trimestre indicado para a Mini-Pauta é inválido.';
    END IF;

    v_keys := ARRAY[
      'mac' || v_trimestre::text,
      'npt' || v_trimestre::text,
      'mt' || v_trimestre::text
    ];

    IF jsonb_typeof(v_fields) IS DISTINCT FROM 'object'
       OR NOT (v_fields ?| v_keys)
       OR (v_fields - v_keys) <> '{}'::jsonb THEN
      RAISE EXCEPTION 'A nota contém campos fora do trimestre seleccionado.';
    END IF;

    IF v_expected IS NOT NULL AND (
      jsonb_typeof(v_expected) IS DISTINCT FROM 'object'
      OR NOT (v_expected ?& v_keys)
      OR (v_expected - v_keys) <> '{}'::jsonb
    ) THEN
      RAISE EXCEPTION 'A versão de referência da nota não corresponde ao trimestre seleccionado.';
    END IF;

    FOREACH v_key IN ARRAY v_keys LOOP
      IF jsonb_typeof(v_fields -> v_key) NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'Os valores do trimestre seleccionado têm de ser números ou nulos.';
      END IF;
    END LOOP;

    v_updated_at := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
    v_updated_by := (SELECT auth.uid())::text;
    v_updated_by_name := NULLIF(v_item ->> 'updatedByName', '');
    v_updated_by_role := NULLIF(v_item ->> 'updatedByRole', '');

    v_data := NULL;
    v_status := 'conflict';
    v_error := NULL;

    BEGIN
      IF v_expected IS NULL THEN
        UPDATE public.notas AS n
        SET data = n.data
          || v_fields
          || jsonb_build_object(
            '_updatedAt', v_updated_at,
            '_updatedBy', v_updated_by,
            '_updatedByName', v_updated_by_name,
            '_updatedByRole', v_updated_by_role
          )
        WHERE n.id = v_id
          AND n.data ->> 'alunoId' = v_aluno_id
          AND n.data ->> 'disciplina' = v_disciplina
          AND n.data ->> 'anoLectivo' = v_ano_lectivo

        RETURNING n.data INTO v_data;

        IF FOUND THEN
          v_status := 'updated';
        ELSE
          INSERT INTO public.notas (id, data)
          VALUES (
            v_id,
            jsonb_build_object(
              'alunoId', v_aluno_id,
              'disciplina', v_disciplina,
              'anoLectivo', v_ano_lectivo
            )
            || v_fields
            || jsonb_build_object(
              '_updatedAt', v_updated_at,
              '_updatedBy', v_updated_by,
              '_updatedByName', v_updated_by_name,
              '_updatedByRole', v_updated_by_role
            )
          )
          ON CONFLICT (id) DO NOTHING
          RETURNING data INTO v_data;

          IF FOUND THEN
            v_status := 'inserted';
          ELSE
            SELECT n.data INTO v_data
            FROM public.notas AS n
            WHERE n.id = v_id;
            v_status := 'conflict';
          END IF;
        END IF;
      ELSE
        UPDATE public.notas AS n
        SET data = n.data
          || v_fields
          || jsonb_build_object(
            '_updatedAt', v_updated_at,
            '_updatedBy', v_updated_by,
            '_updatedByName', v_updated_by_name,
            '_updatedByRole', v_updated_by_role
          )
        WHERE n.id = v_id
          AND n.data ->> 'alunoId' = v_aluno_id
          AND n.data ->> 'disciplina' = v_disciplina
          AND n.data ->> 'anoLectivo' = v_ano_lectivo
          AND COALESCE(n.data -> (v_keys[1]), 'null'::jsonb)
            IS NOT DISTINCT FROM COALESCE(v_expected -> (v_keys[1]), 'null'::jsonb)
          AND COALESCE(n.data -> (v_keys[2]), 'null'::jsonb)
            IS NOT DISTINCT FROM COALESCE(v_expected -> (v_keys[2]), 'null'::jsonb)
          AND COALESCE(n.data -> (v_keys[3]), 'null'::jsonb)
            IS NOT DISTINCT FROM COALESCE(v_expected -> (v_keys[3]), 'null'::jsonb)
        RETURNING n.data INTO v_data;

        IF FOUND THEN
          v_status := 'updated';
        ELSE
          SELECT n.data INTO v_data
          FROM public.notas AS n
          WHERE n.id = v_id;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_status := 'error';
      v_data := NULL;
      v_error := SQLERRM;
    END;

    v_result := v_result || jsonb_build_array(
      jsonb_build_object(
        'id', v_id,
        'status', v_status,
        'data', v_data,
        'error', v_error
      )
    );
  END LOOP;

  RETURN v_result;
END;
$function$;


CREATE OR REPLACE FUNCTION private.sge_guard_data_sync_write()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- Uma verificação por transacção para todos os registos das tabelas de sincronização.
  IF current_setting('sge.data_sync_write_checked', true) IS DISTINCT FROM 'data_sync_write' THEN
    PERFORM private.sge_assert_log_operation('data_sync_write');
    PERFORM set_config('sge.data_sync_write_checked', 'data_sync_write', true);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.sge_guard_audit_log_write()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- A auditoria de acções tem controlo próprio, independente dos dados gerais.
  IF current_setting('sge.audit_log_write_checked', true) IS DISTINCT FROM 'audit_log_write' THEN
    PERFORM private.sge_assert_log_operation('audit_log_write');
    PERFORM set_config('sge.audit_log_write_checked', 'audit_log_write', true);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.sge_guard_academic_history_write()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- Uma verificação por transacção para o fluxo de importação/revisão do histórico.
  IF current_setting('sge.academic_history_write_checked', true) IS DISTINCT FROM 'academic_history_write' THEN
    PERFORM private.sge_assert_log_operation('academic_history_write');
    PERFORM set_config('sge.academic_history_write_checked', 'academic_history_write', true);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.sge_guard_notes_log_control()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_operation text := COALESCE(NULLIF(current_setting('sge.log_operation', true), ''), 'notes_write');
  v_checked text := current_setting('sge.log_operation_checked', true);
BEGIN
  -- Uma verificação por operação/transacção, não uma consulta de permissões por nota.
  IF v_checked IS DISTINCT FROM v_operation THEN
    PERFORM private.sge_assert_log_operation(v_operation);
    PERFORM set_config('sge.log_operation_checked', v_operation, true);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;DROP TRIGGER IF EXISTS sge_notes_log_control_guard ON public.notas;
CREATE TRIGGER sge_notes_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.notas
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_notes_log_control();
  
DROP TRIGGER IF EXISTS sge_data_sync_write_guard ON public.alunos;
CREATE TRIGGER sge_data_sync_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.alunos
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_data_sync_write();
DROP TRIGGER IF EXISTS sge_data_sync_write_guard ON public.users;
CREATE TRIGGER sge_data_sync_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.users
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_data_sync_write();
DROP TRIGGER IF EXISTS sge_data_sync_write_guard ON public.cfg;
CREATE TRIGGER sge_data_sync_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.cfg
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_data_sync_write();
DROP TRIGGER IF EXISTS sge_data_sync_write_guard ON public.historico;
DROP TRIGGER IF EXISTS sge_audit_log_write_guard ON public.historico;
CREATE TRIGGER sge_audit_log_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.historico
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_audit_log_write();

DROP TRIGGER IF EXISTS sge_data_sync_write_guard ON public.config;
CREATE TRIGGER sge_data_sync_write_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.config
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_data_sync_write();

-- Importação/revisão do Histórico Escolar: bloquear escritas manuais no servidor.
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_imports;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_imports
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_import_rows;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_import_rows
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_import_row_archive;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_import_row_archive
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_students;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_students
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_student_links;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_student_links
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_enrollments;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_enrollments
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();
DROP TRIGGER IF EXISTS sge_academic_history_log_control_guard ON public.academic_history_grades;
CREATE TRIGGER sge_academic_history_log_control_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_history_grades
  FOR EACH ROW EXECUTE FUNCTION private.sge_guard_academic_history_write();

REVOKE ALL ON FUNCTION private.sge_is_admin_vip() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sge_assert_log_operation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_get_log_controls() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_log_operation_allowed(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_set_log_control(text,text,boolean,timestamptz,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.sge_guard_notes_log_control() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sge_guard_data_sync_write() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sge_guard_audit_log_write() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sge_guard_academic_history_write() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_is_admin_vip() TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_assert_log_operation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_get_log_controls() TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_log_operation_allowed(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.sge_set_log_control(text,text,boolean,timestamptz,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sge_check_log_operation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_check_log_operation(text) TO authenticated;
REVOKE ALL ON FUNCTION public.sge_get_log_controls() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sge_set_log_control(text,text,boolean,timestamptz,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_get_log_controls() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sge_set_log_control(text,text,boolean,timestamptz,text) TO authenticated;

-- Controlo global VIP da actividade automática que gera tráfego/logs.
-- A suspensão não afecta autenticação, validação de geração, permissões ou Sync manual.
CREATE TABLE IF NOT EXISTS public.sge_log_automation_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sge_log_automation_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sge_log_automation_control FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sge_log_automation_control TO service_role;

CREATE OR REPLACE FUNCTION public.sge_get_automatic_log_control()
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_enabled boolean;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'É necessária uma sessão autenticada.' USING ERRCODE = '42501';
  END IF;
  SELECT enabled INTO v_enabled
    FROM public.sge_log_automation_control
   WHERE singleton = true;
  RETURN coalesce(v_enabled, true);
END;
$$;

CREATE OR REPLACE FUNCTION public.sge_set_automatic_log_control(
  p_enabled boolean,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_old_enabled boolean;
BEGIN
  IF NOT private.sge_is_admin_vip() THEN
    RAISE EXCEPTION 'Apenas o Administrador VIP pode alterar a automação global.' USING ERRCODE = '42501';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Estado da automação inválido.';
  END IF;
  SELECT enabled INTO v_old_enabled
    FROM public.sge_log_automation_control
   WHERE singleton = true
   FOR UPDATE;
  INSERT INTO public.sge_log_automation_control(singleton,enabled,updated_by,updated_at)
  VALUES (true,p_enabled,(SELECT auth.uid()),now())
  ON CONFLICT (singleton) DO UPDATE
    SET enabled = EXCLUDED.enabled,
        updated_by = EXCLUDED.updated_by,
        updated_at = now();
  INSERT INTO public.sge_log_control_audit(
    profile_key,operation_key,old_enabled,new_enabled,reason,actor_id
  ) VALUES (
    'system','automatic_background',coalesce(v_old_enabled,true),p_enabled,
    left(btrim(coalesce(p_reason,'')),500),(SELECT auth.uid())
  );
  RETURN jsonb_build_object('saved',true,'enabled',p_enabled);
END;
$$;

REVOKE ALL ON FUNCTION public.sge_get_automatic_log_control() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sge_set_automatic_log_control(boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sge_get_automatic_log_control() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sge_set_automatic_log_control(boolean,text) TO authenticated;
