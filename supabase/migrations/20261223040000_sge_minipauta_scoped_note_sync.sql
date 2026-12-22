-- Sincronização restrita das classificações do trimestre aberto na Mini-Pauta.
-- A função actualiza apenas macN/nptN/mtN, preservando atomicamente os restantes
-- campos JSONB e mantendo as políticas RLS e os triggers existentes de notas.

CREATE OR REPLACE FUNCTION public.sge_sync_minipauta_notes(p_notes jsonb)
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
       OR NOT (v_fields ?& v_keys)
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

    v_updated_at := CASE
      WHEN COALESCE(v_item ->> 'updatedAt', '') ~ '^[0-9]{1,16}$'
        THEN (v_item ->> 'updatedAt')::bigint
      ELSE floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
    END;
    v_updated_by := NULLIF(v_item ->> 'updatedBy', '');
    v_updated_by_name := NULLIF(v_item ->> 'updatedByName', '');
    v_updated_by_role := NULLIF(v_item ->> 'updatedByRole', '');

    v_data := NULL;
    v_status := 'conflict';
    v_error := NULL;

    BEGIN
      IF v_expected IS NULL THEN
        -- Caminho rápido: a aplicação já identificou a nota pendente na fila
        -- local. Actualizar directamente por chave e identidade, sem SELECT remoto.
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
          AND CASE
            WHEN COALESCE(n.data ->> '_updatedAt', '') ~ '^[0-9]{1,16}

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
            -- A chave já existe com outra identidade; não sobrescrever.
            SELECT n.data INTO v_data
            FROM public.notas AS n
            WHERE n.id = v_id;
            v_status := 'conflict';
          END IF;
        END IF;
      ELSE
        -- Compatibilidade com chamadas antigas que ainda enviem expected.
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

REVOKE EXECUTE ON FUNCTION public.sge_sync_minipauta_notes(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_sync_minipauta_notes(jsonb) TO authenticated;

COMMENT ON FUNCTION public.sge_sync_minipauta_notes(jsonb) IS
  'Actualiza exclusivamente MAC/NPT/MT do trimestre indicado na Mini-Pauta, com comparação optimista dos valores remotos e fusão JSONB atómica sob RLS.';

              THEN (n.data ->> '_updatedAt')::bigint
            ELSE 0
          END <= v_updated_at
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
            -- A chave já existe com outra identidade; não sobrescrever.
            SELECT n.data INTO v_data
            FROM public.notas AS n
            WHERE n.id = v_id;
            v_status := 'conflict';
          END IF;
        END IF;
      ELSE
        -- Compatibilidade com chamadas antigas que ainda enviem expected.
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

REVOKE EXECUTE ON FUNCTION public.sge_sync_minipauta_notes(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_sync_minipauta_notes(jsonb) TO authenticated;

COMMENT ON FUNCTION public.sge_sync_minipauta_notes(jsonb) IS
  'Actualiza exclusivamente MAC/NPT/MT do trimestre indicado na Mini-Pauta, com comparação optimista dos valores remotos e fusão JSONB atómica sob RLS.';
