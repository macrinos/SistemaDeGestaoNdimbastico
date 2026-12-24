CREATE OR REPLACE FUNCTION public.get_academic_year_transition_reviews(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_rows jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar a revisão das transições.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'transition_id',t.id,
    'current_student_id',t.current_student_id,
    'student_name',r.student_name,
    'class_code',r.class_code,
    'final_status',r.final_status,
    'transition_type',t.transition_type,
    'review_status',t.review_status,
    'decision_reason',t.decision_reason
  ) order by r.class_code,r.student_name),'[]'::jsonb)
  into v_rows
  from public.academic_year_transitions t
  join public.academic_year_results r
    on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
  where t.closure_id=p_closure_id
    and t.review_status='pending';
  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_student_academic_history(p_current_student_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar históricos escolares.';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'enrollment', to_jsonb(e),
      'curriculum', jsonb_build_object('key',c.curriculum_key,'name',c.curriculum_name),
      'grades', coalesce((
        select jsonb_agg(to_jsonb(g) order by g.discipline_code,g.grade_type,g.assessment_period)
        from public.academic_history_grades g where g.enrollment_id=e.id
      ),'[]'::jsonb)
    ) order by e.school_year,e.class_code,e.attempt_number
  ),'[]'::jsonb) into v_result
  from (
    select distinct l.academic_student_id
    from public.academic_history_student_links l
    where l.current_student_id=p_current_student_id
  ) l
  join public.academic_history_enrollments e on e.academic_student_id=l.academic_student_id
  join public.academic_history_curricula c on c.id=e.curriculum_id;
  return v_result;
end;
$function$;
