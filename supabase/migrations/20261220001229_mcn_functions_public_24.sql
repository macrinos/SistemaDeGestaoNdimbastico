CREATE OR REPLACE FUNCTION public.sge_import_xlsm_notes(p_notes jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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

CREATE OR REPLACE FUNCTION public.sge_list_operational_year_import_reviews(p_school_year text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas administradores activos podem consultar revisões pendentes.' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'review_id',r.review_id,'batch_id',r.batch_id,'school_year',r.school_year,
      'student_name',r.student_name,'class_code',r.class_code,'group_name',r.group_name,
      'file_name',r.file_name,'reasons',r.reasons,'candidates',r.candidates,
      'status',r.status,'created_at',r.created_at
    ) order by r.created_at,r.student_name)
    from public.operational_year_import_pending_reviews r
    where r.status='pending' and (p_school_year is null or r.school_year=p_school_year)
  ),'[]'::jsonb);
end;
$function$;
