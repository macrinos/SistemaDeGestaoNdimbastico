-- Optimise MCN note sync without changing its existing active-staff visibility rules.
CREATE INDEX IF NOT EXISTS notas_ano_lectivo_id_idx
  ON public.notas ((data->>'anoLectivo'), id);

CREATE OR REPLACE FUNCTION private.sge_sync_visible_notes(p_ano_lectivo text)
RETURNS TABLE(id text, data jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT n.id, n.data
    FROM public.notas n
   WHERE private.is_active_staff()
     AND (p_ano_lectivo IS NULL OR n.data->>'anoLectivo' = p_ano_lectivo)
   ORDER BY n.id;
$function$;

REVOKE ALL ON FUNCTION private.sge_sync_visible_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.sge_sync_visible_notes(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sge_sync_visible_notes(p_ano_lectivo text)
RETURNS TABLE(id text, data jsonb)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT scoped.id, scoped.data
    FROM private.sge_sync_visible_notes(p_ano_lectivo) AS scoped;
$function$;

REVOKE ALL ON FUNCTION public.sge_sync_visible_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_sync_visible_notes(text) TO authenticated;
