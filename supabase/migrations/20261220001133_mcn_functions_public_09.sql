CREATE OR REPLACE FUNCTION public.get_academic_year_identity_reviews(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_rows jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar a revisão de identidades.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'review_id', r.id,
      'current_student_id', r.current_student_id,
      'student_name', y.student_name,
      'process_number', y.process_number,
      'class_code', y.class_code,
      'group_name', y.group_name,
      'identity_status', y.identity_status,
      'review_status', r.review_status,
      'candidate_student_ids', to_jsonb(r.candidate_student_ids),
      'candidates', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id, 'full_name', s.full_name,
          'process_number', s.process_number,
          'birth_date', s.birth_date
        ) order by s.full_name)
        from public.academic_history_students s
        where s.id = any(r.candidate_student_ids)
      ), '[]'::jsonb)
    ) order by y.class_code,y.student_name
  ), '[]'::jsonb)
  into v_rows
  from public.academic_year_identity_reviews r
  join public.academic_year_results y
    on y.closure_id = r.closure_id and y.current_student_id = r.current_student_id
  where r.closure_id = p_closure_id;

  return v_rows;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_academic_year_test_state(p_closure_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_state jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar o estado da reversão experimental.';
  end if;

  select jsonb_build_object(
    'is_test',s.is_test,
    'snapshot_status',s.snapshot_status,
    'sealed_at',s.sealed_at,
    'rolled_back_at',s.rolled_back_at,
    'blocked_reason',s.blocked_reason
  ) into v_state
  from public.academic_year_test_snapshots s
  where s.closure_id=p_closure_id;

  return coalesce(v_state,jsonb_build_object('is_test',false,'snapshot_status',null));
end;
$function$;
