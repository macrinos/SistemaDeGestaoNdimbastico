-- Enforce note deadline and manually enabled dropout restrictions in PostgreSQL.
-- The guard runs on actual grade changes only; metadata-only updates remain possible.
-- Existing RLS policies and table grants are intentionally preserved.

CREATE OR REPLACE FUNCTION private.sge_guard_note_deadline_and_dropout()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_grade_keys text[] := ARRAY[
    'mac1', 'npt1', 'mt1',
    'mac2', 'npt2', 'mt2',
    'mac3', 'npt3', 'mt3',
    'ne', 'rec'
  ];
  v_key text;
  v_old_value jsonb;
  v_new_value jsonb;
  v_note_changed boolean := false;
  v_max_dropout_tri integer := NULL;
  v_dropout_enabled boolean := false;
  v_dropout_tri integer := NULL;
  v_deadline_text text := NULL;
  v_deadline_date date := NULL;
  v_now_luanda timestamp without time zone;
BEGIN
  -- Preserve the existing, explicitly scoped system-reset bypass.
  IF current_setting('sge.allow_reset', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.data IS NULL OR jsonb_typeof(NEW.data) <> 'object' THEN
    RETURN NEW;
  END IF;

  FOREACH v_key IN ARRAY v_grade_keys LOOP
    v_old_value := NULL;
    IF TG_OP = 'UPDATE' THEN
      v_old_value := NULLIF(OLD.data -> v_key, 'null'::jsonb);
    END IF;
    v_new_value := NULLIF(NEW.data -> v_key, 'null'::jsonb);

    IF TG_OP = 'INSERT' THEN
      -- An empty note row is not a grade launch.
      IF v_new_value IS NOT NULL
         AND NULLIF(btrim(v_new_value #>> '{}'), '') IS NOT NULL THEN
        v_note_changed := true;
        IF v_key ~ '^(mac|npt|mt)[1-3]$' THEN
          v_max_dropout_tri := GREATEST(
            COALESCE(v_max_dropout_tri, 0),
            right(v_key, 1)::integer
          );
        END IF;
      END IF;
    ELSIF v_old_value IS DISTINCT FROM v_new_value THEN
      -- A changed grade includes edits and clearing an existing grade.
      v_note_changed := true;
      IF v_key ~ '^(mac|npt|mt)[1-3]$' THEN
        v_max_dropout_tri := GREATEST(
          COALESCE(v_max_dropout_tri, 0),
          right(v_key, 1)::integer
        );
      END IF;
    END IF;
  END LOOP;

  IF NOT v_note_changed THEN
    RETURN NEW;
  END IF;

  -- The manual dropout lock is shared with the existing UI setting.
  -- NE and REC are deliberately excluded from the dropout restriction,
  -- matching saveNota()/salvarNotaLocal() in the client.
  IF v_max_dropout_tri IS NOT NULL
     AND NULLIF(NEW.data ->> 'alunoId', '') IS NOT NULL THEN

    SELECT COALESCE(c.data ->> 'bloqueado' = 'true', false)
      INTO v_dropout_enabled
      FROM public.cfg AS c
     WHERE c.id = 'desistidos_bloqueio';

    IF COALESCE(v_dropout_enabled, false) THEN
      SELECT CASE
               WHEN COALESCE(a.data ->> '_desistidoTri', '') ~ '^[1-3]$'
                 THEN (a.data ->> '_desistidoTri')::integer
               ELSE NULL
             END
        INTO v_dropout_tri
        FROM public.alunos AS a
       WHERE a.id = NEW.data ->> 'alunoId';

      IF v_dropout_tri IS NOT NULL
         AND v_max_dropout_tri >= v_dropout_tri THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DROPOUT_BLOCKED',
          DETAIL = 'O aluno está marcado como desistente e o bloqueio de edição está activo para este trimestre.';
      END IF;
    END IF;
  END IF;

  -- The configured deadline is stored in cfg.main.data.v.prazoLancamento.
  -- Compare against Angola local time, independently of the device timezone.
  -- Active administrators retain the same deadline exemption as the UI.
  IF NOT private.is_admin() THEN
    SELECT NULLIF(btrim(c.data #>> '{v,prazoLancamento}'), '')
      INTO v_deadline_text
      FROM public.cfg AS c
     WHERE c.id = 'main';

    -- A ausência de prazo é válida; qualquer valor preenchido tem de ser uma
    -- data civil real. Uma configuração inválida bloqueia a alteração de notas.
    IF v_deadline_text IS NOT NULL THEN
      IF v_deadline_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END IF;

      BEGIN
        v_deadline_date := v_deadline_text::date;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END;

      IF v_deadline_date IS NULL THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END IF;

      v_now_luanda := clock_timestamp() AT TIME ZONE 'Africa/Luanda';

      IF v_now_luanda > (v_deadline_date + time '23:59:59.999999') THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_EXPIRED',
          DETAIL = 'O prazo de lançamento de notas terminou. Contacte o administrador.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM anon;
REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM authenticated;

DROP TRIGGER IF EXISTS sge_note_deadline_dropout_guard ON public.notas;

CREATE TRIGGER sge_note_deadline_dropout_guard
BEFORE INSERT OR UPDATE OF data
ON public.notas
FOR EACH ROW
EXECUTE FUNCTION private.sge_guard_note_deadline_and_dropout();

COMMENT ON FUNCTION private.sge_guard_note_deadline_and_dropout() IS
  'Enforces the configured note deadline and manually enabled dropout lock on actual grade changes.';
 THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END IF;

      BEGIN
        v_deadline_date := v_deadline_text::date;
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END;

      IF v_deadline_date IS NULL THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_INVALID',
          DETAIL = 'A data configurada para o prazo de lançamento é inválida. Contacte o administrador.';
      END IF
      v_now_luanda := clock_timestamp() AT TIME ZONE 'Africa/Luanda';

      IF v_now_luanda > (v_deadline_date + time '23:59:59.999999') THEN
        RAISE EXCEPTION USING
          ERRCODE = '42501',
          MESSAGE = 'SGE_NOTE_DEADLINE_EXPIRED',
          DETAIL = 'O prazo de lançamento de notas terminou. Contacte o administrador.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM anon;
REVOKE ALL ON FUNCTION private.sge_guard_note_deadline_and_dropout() FROM authenticated;

DROP TRIGGER IF EXISTS sge_note_deadline_dropout_guard ON public.notas;

CREATE TRIGGER sge_note_deadline_dropout_guard
BEFORE INSERT OR UPDATE OF data
ON public.notas
FOR EACH ROW
EXECUTE FUNCTION private.sge_guard_note_deadline_and_dropout();

COMMENT ON FUNCTION private.sge_guard_note_deadline_and_dropout() IS
  'Enforces the configured note deadline and manually enabled dropout lock on actual grade changes.';
