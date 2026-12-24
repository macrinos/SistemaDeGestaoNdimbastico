-- Índice parcial para o ramo de watermark limitado a utilizadores com scope.
CREATE INDEX IF NOT EXISTS sge_sync_changes_scope_seq_idx
  ON public.sge_sync_changes (scope_user_id, seq DESC)
  WHERE scope_user_id IS NOT NULL;

-- Evita calcular simultaneamente o máximo global e o máximo por utilizador.
-- O ramo activo usa a PK seq; o ramo limitado usa o índice parcial acima.
CREATE OR REPLACE FUNCTION public.sge_sync_change_watermark()
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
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
