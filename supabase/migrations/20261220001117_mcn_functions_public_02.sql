CREATE OR REPLACE FUNCTION public.begin_academic_year_test_closure(p_school_year text, p_next_school_year text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure_id uuid;
  v_status text;
  v_existing_next_year text;
  v_before jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode iniciar um teste reversível.';
  end if;

  select id,status,next_school_year
    into v_closure_id,v_status,v_existing_next_year
  from public.academic_year_closures
  where school_year=p_school_year
    and status in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready')
  order by closure_version desc
  limit 1
  for update;

  if found then
    if v_status<>'draft' or v_existing_next_year is distinct from p_next_school_year then
      raise exception 'O modo de teste só pode ser activado num processo ainda em rascunho e com o mesmo ano de destino. Estado actual: %.',v_status;
    end if;
    if exists (
      select 1 from public.academic_year_test_snapshots s
      where s.closure_id=v_closure_id and s.is_test=true
    ) then
      return v_closure_id;
    end if;
    v_before := private.capture_academic_year_test_snapshot(v_closure_id);
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,after_snapshot,is_test,snapshot_status,sealed_at,created_by
    ) values (
      v_closure_id,v_before,v_before,true,'sealed',now(),auth.uid()
    )
    on conflict (closure_id) do update set
      before_snapshot=excluded.before_snapshot,
      after_snapshot=excluded.after_snapshot,
      is_test=true,
      snapshot_status='sealed',
      sealed_at=now(),
      blocked_reason=null,
      updated_at=now();
  else
    perform set_config('app.academic_year_test_mode','true',true);
    v_closure_id := public.begin_academic_year_closure(p_school_year,p_next_school_year);
    perform set_config('app.academic_year_test_mode','',true);
    select status,next_school_year into v_status,v_existing_next_year
    from public.academic_year_closures where id=v_closure_id;
    if v_status<>'draft' or v_existing_next_year is distinct from p_next_school_year then
      raise exception 'O modo de teste só pode ser activado num novo processo em rascunho e com o ano de destino indicado.';
    end if;

    update public.academic_year_test_snapshots
       set is_test=true,
           after_snapshot=private.capture_academic_year_test_snapshot(v_closure_id),
           snapshot_status='sealed',
           sealed_at=now(),
           updated_at=now()
     where closure_id=v_closure_id and snapshot_status<>'rolled_back';
    if not found then
      raise exception 'Não foi possível armar a fotografia inicial do teste reversível.';
    end if;
  end if;

  insert into public.academic_year_audit_log(
    closure_id,entity_type,entity_id,action,after_data,reason,actor_id
  ) values (
    v_closure_id,'academic_year_rollback',v_closure_id::text,'rollback_test_armed',
    jsonb_build_object('is_test',true,'school_year',p_school_year,'next_school_year',p_next_school_year),
    'Modo experimental reversível activado antes da consolidação.',auth.uid()
  );

  return v_closure_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_academic_history_duplicate(p_process_normalized text, p_name_normalized text, p_class_code text, p_school_year text)
 RETURNS TABLE(student_id uuid, full_name text, enrollment_id uuid, source_file_name text, source_sheet text, source_row integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem verificar duplicados.';
  end if;
  if nullif(p_name_normalized,'') is null then
    return;
  end if;
  return query
  select s.id,s.full_name,e.id,e.source_file_name,e.source_sheet,e.source_row
  from public.academic_history_students s
  join public.academic_history_enrollments e on e.academic_student_id=s.id
  where s.full_name_normalized=p_name_normalized
    and (nullif(p_process_normalized,'') is null or s.process_number_normalized=p_process_normalized)
    and e.class_code=p_class_code
    and e.school_year=p_school_year
  order by e.created_at desc;
end;
$function$;
