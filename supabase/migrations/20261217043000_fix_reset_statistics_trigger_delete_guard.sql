-- O reset actualiza sge_system_reset_state e este trigger limpa as estatísticas.
-- O DELETE precisa de WHERE explícito para respeitar a política de segurança SQL.
CREATE OR REPLACE FUNCTION public.sge_clear_school_statistics_on_reset()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_deleted bigint := 0;
BEGIN
  IF NEW.generation > OLD.generation THEN
    DELETE FROM public.estatisticas_escolares WHERE true;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    NEW.report := coalesce(NEW.report, '{}'::jsonb)
      || jsonb_build_object('estatisticas_escolares', v_deleted);
  END IF;
  RETURN NEW;
END;
$function$;
