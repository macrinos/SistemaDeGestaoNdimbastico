-- Least-privilege note access and field-level note synchronization.
-- The client keeps SELECT/INSERT/UPDATE/DELETE; RLS continues to scope rows.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.notas FROM authenticated;
REVOKE ALL ON TABLE public.notas FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notas TO authenticated;

CREATE OR REPLACE FUNCTION public.sge_sync_note_fields(p_notes jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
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
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'É necessária uma sessão autenticada para sincronizar notas.'
      USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_notes) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_notes) < 1
     OR jsonb_array_length(p_notes) > 200 THEN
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

    IF jsonb_typeof(v_fields) IS DISTINCT FROM 'object'
       OR v_fields = '{}'::jsonb
       OR EXISTS (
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

REVOKE EXECUTE ON FUNCTION public.sge_sync_note_fields(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_sync_note_fields(jsonb) TO authenticated;
