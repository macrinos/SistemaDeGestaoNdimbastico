CREATE OR REPLACE FUNCTION public.repair_academic_history_import_committed_grades(p_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.repair_academic_history_import_committed_grades(p_import_id,p_rows);
$function$;

CREATE OR REPLACE FUNCTION public.replace_academic_history_import_with_rows(p_metadata jsonb, p_rows jsonb)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.replace_academic_history_import_with_rows(p_metadata,p_rows);
$function$;
