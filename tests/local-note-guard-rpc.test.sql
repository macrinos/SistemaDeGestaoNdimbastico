-- Testes locais da migração PR #131.
-- Executar apenas contra a base LOCAL de desenvolvimento:
-- psql -v ON_ERROR_STOP=1 -f tests/local-note-guard-rpc.test.sql
-- Toda a execução é transaccional e termina em ROLLBACK.

\set ON_ERROR_STOP on
BEGIN;

DO $sge_test$
DECLARE
  v_admin uuid;
  v_non_admin uuid;
  v_student text;
  v_note_id text;
  v_missing text;
  v_data jsonb;
  v_failed boolean;
  v_rpc_oid oid;
  v_rpc_count integer;
BEGIN
  SELECT id INTO v_admin
    FROM public.profiles
   WHERE role = 'admin' AND status = 'active'
   ORDER BY id LIMIT 1;
  SELECT id INTO v_non_admin
    FROM public.profiles
   WHERE role <> 'admin' AND status = 'active'
   ORDER BY id LIMIT 1;
  SELECT id INTO v_student FROM public.alunos ORDER BY id LIMIT 1;

  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'TEST FIXTURE MISSING: é necessário um administrador activo na BD local.';
  END IF;
  IF v_non_admin IS NULL THEN
    RAISE EXCEPTION 'TEST FIXTURE MISSING: é necessário um utilizador activo não-admin na BD local.';
  END IF;
  IF v_student IS NULL THEN
    RAISE EXCEPTION 'TEST FIXTURE MISSING: é necessário pelo menos um aluno na BD local.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', v_admin::text, 'role', 'authenticated')::text, true);
  PERFORM set_config('sge.allow_xlsm_import', 'on', true);

  FOREACH v_missing IN ARRAY ARRAY['alunoId', 'disciplina', 'anoLectivo'] LOOP
    v_note_id := '__sge_pr131_identity_' || v_missing || '_' || txid_current()::text;
    v_data := jsonb_build_object(
      'alunoId', v_student,
      'disciplina', '__SGE_TESTE_IDENTIDADE__',
      'anoLectivo', '2099'
    ) - v_missing;
    INSERT INTO public.notas(id, data) VALUES (v_note_id, v_data);

    v_failed := false;
    BEGIN
      UPDATE public.notas
         SET data = data || jsonb_build_object('mac1', 12)
       WHERE id = v_note_id;
    EXCEPTION WHEN SQLSTATE '42501' THEN
      IF SQLERRM NOT LIKE '%SGE_NOTE_IDENTITY_REQUIRED%' THEN RAISE; END IF;
      v_failed := true;
    END;
    IF NOT v_failed THEN
      RAISE EXCEPTION 'FAIL: UPDATE de nota legada sem % aceitou uma classificação.', v_missing;
    END IF;

    UPDATE public.notas
       SET data = data || jsonb_build_object(
         'alunoId', v_student,
         'disciplina', '__SGE_TESTE_IDENTIDADE__',
         'anoLectivo', '2099',
         'mac1', 12
       )
     WHERE id = v_note_id;
    IF NOT EXISTS (
      SELECT 1 FROM public.notas
       WHERE id = v_note_id
         AND data->>'alunoId' = v_student
         AND data->>'disciplina' = '__SGE_TESTE_IDENTIDADE__'
         AND data->>'anoLectivo' = '2099'
         AND data->>'mac1' = '12'
    ) THEN
      RAISE EXCEPTION 'FAIL: UPDATE não foi aceite depois de completar a identidade em falta (%).', v_missing;
    END IF;
  END LOOP;

  SELECT p.oid INTO v_rpc_oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'sge_import_xlsm_notes'
     AND pg_get_function_identity_arguments(p.oid) = 'p_notes jsonb';
  IF v_rpc_oid IS NULL THEN
    RAISE EXCEPTION 'FAIL: RPC public.sge_import_xlsm_notes(jsonb) não encontrada.';
  END IF;
  IF NOT has_function_privilege('authenticated', v_rpc_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated não tem EXECUTE na RPC XLSM.';
  END IF;
  IF has_function_privilege('anon', v_rpc_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon tem EXECUTE na RPC XLSM.';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM pg_proc p,
           LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) acl
     WHERE p.oid = v_rpc_oid
       AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'FAIL: PUBLIC tem EXECUTE na RPC XLSM.';
  END IF;

  v_rpc_count := public.sge_import_xlsm_notes('[]'::jsonb);
  IF v_rpc_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: RPC não devolveu zero para um lote vazio autenticado como admin.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  v_failed := false;
  BEGIN
    PERFORM public.sge_import_xlsm_notes('[]'::jsonb);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM NOT LIKE '%SGE_XLSM_IMPORT_ADMIN_REQUIRED%' THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL: RPC XLSM aceitou uma sessão sem auth.uid().';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_non_admin::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', v_non_admin::text, 'role', 'authenticated')::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.sge_import_xlsm_notes('[]'::jsonb);
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM NOT LIKE '%SGE_XLSM_IMPORT_ADMIN_REQUIRED%' THEN RAISE; END IF;
    v_failed := true;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL: RPC XLSM aceitou um utilizador autenticado não-admin.';
  END IF;

  RAISE NOTICE 'PASS: UPDATE de nota legada exige identidade completa (3 campos).';
  RAISE NOTICE 'PASS: UPDATE com identidade completada é aceite.';
  RAISE NOTICE 'PASS: ACL da RPC permite authenticated e rejeita anon/PUBLIC.';
  RAISE NOTICE 'PASS: administrador activo pode invocar a RPC.';
  RAISE NOTICE 'PASS: RPC rejeita sessão sem auth.uid() e utilizador não-admin.';
END;
$sge_test$;

ROLLBACK;
