CREATE OR REPLACE FUNCTION public.save_manual_academic_history_term(p_current_student_id text, p_enrollment jsonb, p_grades jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select private.save_manual_academic_history_term_internal(
    p_current_student_id,p_enrollment,p_grades,p_reason
  );
$function$;

CREATE OR REPLACE FUNCTION public.search_academic_history_candidates(p_process_normalized text DEFAULT NULL::text, p_name_normalized text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, process_number text, full_name text, process_number_normalized text, full_name_normalized text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar candidatos.';
  end if;
  return query
  select s.id, s.process_number, s.full_name,
         s.process_number_normalized, s.full_name_normalized
  from public.academic_history_students s
  where (
    (nullif(p_process_normalized,'') is not null and s.process_number_normalized = p_process_normalized)
    or
    (nullif(p_name_normalized,'') is not null and (
      s.full_name_normalized = p_name_normalized
      or position(p_name_normalized in s.full_name_normalized) > 0
      or position(s.full_name_normalized in p_name_normalized) > 0
    ))
  )
  order by
    case when s.process_number_normalized = p_process_normalized
           and s.full_name_normalized = p_name_normalized then 0
         when s.process_number_normalized = p_process_normalized then 1
         when s.full_name_normalized = p_name_normalized then 2
         else 3 end,
    s.full_name
  limit 30;
end;
$function$;
