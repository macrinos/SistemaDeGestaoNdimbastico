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
  -- Every stored note must remain a JSON object, including during reset.
  IF NEW.data IS NULL OR jsonb_typeof(NEW.data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SGE_NOTE_DATA_INVALID',
      DETAIL = 'Os dados da nota têm de ser um objecto JSON válido.';
  END IF;

  -- Preserve the existing, explicitly scoped system-reset bypass.
  IF current_setting('sge.allow_reset', true) = 'on' THEN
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

  -- A identidade de uma nota não pode ser deslocada para outro aluno,
  -- disciplina ou ano lectivo por um UPDATE. Campos legados nulos podem ser
  -- preenchidos, mas uma identidade já definida torna-se imutável.
  IF TG_OP = 'UPDATE' THEN
    IF NULLIF(btrim(OLD.data ->> 'alunoId'), '') IS NOT NULL
       AND NEW.data ->> 'alunoId' IS DISTINCT FROM OLD.data ->> 'alunoId' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'SGE_NOTE_IDENTITY_IMMUTABLE',
        DETAIL = 'O aluno associado a uma nota existente não pode ser alterado.';
    END IF;
    IF NULLIF(btrim(OLD.data ->> 'disciplina'), '') IS NOT NULL
       AND NEW.data ->> 'disciplina' IS DISTINCT FROM OLD.data ->> 'disciplina' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'SGE_NOTE_IDENTITY_IMMUTABLE',
        DETAIL = 'A disciplina associada a uma nota existente não pode ser alterada.';
    END IF;
    IF NULLIF(btrim(OLD.data ->> 'anoLectivo'), '') IS NOT NULL
       AND NEW.data ->> 'anoLectivo' IS DISTINCT FROM OLD.data ->> 'anoLectivo' THEN
      RAISE EXCEPTION USING
        ERRCODE = '42501',
        MESSAGE = 'SGE_NOTE_IDENTITY_IMMUTABLE',
        DETAIL = 'O ano lectivo associado a uma nota existente não pode ser alterado.';
    END IF;
  END IF;

  IF v_note_changed AND (
    NULLIF(btrim(NEW.data ->> 'alunoId'), '') IS NULL
    OR NULLIF(btrim(NEW.data ->> 'disciplina'), '') IS NULL
    OR NULLIF(btrim(NEW.data ->> 'anoLectivo'), '') IS NULL
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SGE_NOTE_IDENTITY_REQUIRED',
      DETAIL = 'Uma nota com classificações tem de identificar o aluno, a disciplina e o ano lectivo, tanto na criação como na actualização.';
  END IF;

  IF NOT v_note_changed THEN
    RETURN NEW;
  END IF;

  -- The manual dropout lock is shared with the existing UI setting.
  -- NE and REC are deliberately excluded from the dropout restriction,
  -- matching saveNota()/salvarNotaLocal() in the client.
  IF current_setting('sge.allow_xlsm_import', true) IS DISTINCT FROM 'on'
     AND v_max_dropout_tri IS NOT NULL
     AND NULLIF(btrim(NEW.data ->> 'alunoId'), '') IS NOT NULL THEN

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


-- Dedicated XLSM import endpoint. Only an authenticated administrator can
-- invoke it. The dropout bypass is transaction-local and cannot be enabled
-- by a client-supplied note field or metadata.
CREATE OR REPLACE FUNCTION public.sge_import_xlsm_notes(p_notes jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_item jsonb;
  v_data jsonb;
  v_update jsonb;
  v_import_fields jsonb;
  v_field text;
  v_id text;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'SGE_XLSM_IMPORT_ADMIN_REQUIRED',
      DETAIL = 'A importação XLSM de notas requer uma sessão de administrador activa.';
  END IF;

  IF p_notes IS NULL OR jsonb_typeof(p_notes) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'SGE_XLSM_IMPORT_INVALID_BATCH',
      DETAIL = 'O lote de importação XLSM tem de ser um array JSON.';
  END IF;

  IF jsonb_array_length(p_notes) > 20 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'SGE_XLSM_IMPORT_INVALID_BATCH',
      DETAIL = 'O lote de importação XLSM deve conter, no máximo, 20 notas.';
  END IF;

  PERFORM set_config('sge.allow_xlsm_import', 'on', true);

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_notes)
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'SGE_XLSM_IMPORT_INVALID_NOTE',
        DETAIL = 'Cada elemento do lote tem de ser um objecto JSON.';
    END IF;

    v_id := NULLIF(v_item ->> 'id', '');
    IF v_id IS NULL
       OR NULLIF(v_item ->> 'alunoId', '') IS NULL
       OR NULLIF(v_item ->> 'disciplina', '') IS NULL
       OR NULLIF(v_item ->> 'anoLectivo', '') IS NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'SGE_XLSM_IMPORT_INVALID_NOTE',
        DETAIL = 'Cada nota importada tem de conter id, alunoId, disciplina e anoLectivo.';
    END IF;

    v_import_fields := v_item -> '_sgeImportFields';
    IF jsonb_typeof(v_import_fields) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'SGE_XLSM_IMPORT_INVALID_FIELDS',
        DETAIL = 'A lista de campos importados tem de ser um array JSON.';
    END IF;

    IF jsonb_array_length(v_import_fields) = 0
       OR jsonb_array_length(v_import_fields) > 11 THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'SGE_XLSM_IMPORT_INVALID_FIELDS',
        DETAIL = 'A nota tem de identificar entre 1 e 11 campos avaliativos importados.';
    END IF;

    v_data := v_item - 'id' - '_syncPending' - '_sb_created_at' - '_sb_updated_at' - '_sgeImportFields';

    -- Merge only the grade fields included in this import. Concurrent edits
    -- to every other grade/metadata field remain untouched.
    v_update := jsonb_build_object(
      'alunoId', v_data -> 'alunoId',
      'disciplina', v_data -> 'disciplina',
      'anoLectivo', v_data -> 'anoLectivo'
    );

    FOR v_field IN SELECT jsonb_array_elements_text(v_import_fields)
    LOOP
      IF v_field IS NULL OR v_field NOT IN (
        'mac1','npt1','mt1','mac2','npt2','mt2',
        'mac3','npt3','mt3','ne','rec'
      ) OR NOT (v_data ? v_field) THEN
        RAISE EXCEPTION USING
          ERRCODE = '22023',
          MESSAGE = 'SGE_XLSM_IMPORT_INVALID_FIELDS',
          DETAIL = 'A lista de campos importados contém um campo inválido ou ausente.';
      END IF;

      v_update := v_update || jsonb_build_object(v_field, v_data -> v_field);
    END LOOP;

    INSERT INTO public.notas (id, data)
    VALUES (v_id, v_data)
    ON CONFLICT (id) DO UPDATE
      SET data = public.notas.data || v_update;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.sge_import_xlsm_notes(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sge_import_xlsm_notes(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.sge_import_xlsm_notes(jsonb) TO authenticated;

COMMENT ON FUNCTION public.sge_import_xlsm_notes(jsonb) IS
  'Admin-only XLSM note import. Bypasses the dropout lock transaction-locally; normal deadline and note identity guards remain active.';
