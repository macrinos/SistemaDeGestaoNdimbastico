CREATE OR REPLACE FUNCTION private.capture_academic_year_test_snapshot_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_closure_id uuid;
  v_before jsonb;
begin
  v_closure_id := case when tg_op='DELETE' then old.id else new.id end;

  if tg_op='INSERT' then
    if current_setting('app.academic_year_test_mode',true) is distinct from 'true' then
      return new;
    end if;
    v_before := private.capture_academic_year_test_snapshot(v_closure_id);
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,after_snapshot,is_test,snapshot_status,sealed_at,created_by
    ) values (
      v_closure_id,v_before,v_before,true,'sealed',now(),auth.uid()
    ) on conflict (closure_id) do nothing;
    return new;
  end if;

  if tg_op='UPDATE' then
    if new.status<>'rolled_back' then
      update public.academic_year_test_snapshots
         set after_snapshot=private.capture_academic_year_test_snapshot(v_closure_id),
             snapshot_status='sealed',
             sealed_at=now(),
             updated_at=now(),
             blocked_reason=null
       where closure_id=v_closure_id
         and is_test=true
         and snapshot_status<>'rolled_back';
    end if;
    return new;
  end if;

  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION private.clear_academic_history_enrollment_grades(p_enrollment_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_deleted integer;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem actualizar classificações históricas.';
  end if;
  if not exists(select 1 from public.academic_history_enrollments where id=p_enrollment_id) then
    raise exception 'Matrícula histórica não encontrada.';
  end if;
  delete from public.academic_history_grades where enrollment_id=p_enrollment_id;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

CREATE OR REPLACE FUNCTION private.ensure_academic_year_test_snapshot_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_setting('app.academic_year_test_mode',true)='true'
     and not exists (
       select 1 from public.academic_year_test_snapshots s
       where s.closure_id=old.id
     ) then
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,after_snapshot,is_test,snapshot_status,sealed_at,created_by
    ) values (
      old.id,
      private.capture_academic_year_test_snapshot(old.id),
      private.capture_academic_year_test_snapshot(old.id),
      true,'sealed',now(),auth.uid()
    ) on conflict (closure_id) do nothing;
  end if;
  if new.status='superseded' and exists (
    select 1 from public.academic_year_test_snapshots s
    where s.closure_id=old.id and s.is_test=true and s.snapshot_status<>'rolled_back'
  ) then
    raise exception 'Um teste reversível tem de ser revertido antes de reabrir ou substituir a versão.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.guard_academic_year_test_scope_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_test record;
  v_old jsonb;
  v_new jsonb;
  v_in_scope boolean;
  v_allowed_id text;
BEGIN
  IF current_setting('sge.allow_reset', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  v_old := CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  v_new := CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END;
  v_allowed_id := nullif(current_setting('app.academic_year_test_closure_id', true), '');
  FOR v_test IN
    SELECT s.closure_id, c.school_year, c.next_school_year
    FROM public.academic_year_test_snapshots s
    JOIN public.academic_year_closures c ON c.id = s.closure_id
    WHERE s.is_test = true
      AND s.snapshot_status IN ('prepared', 'sealed', 'blocked')
      AND c.status <> 'rolled_back'
  LOOP
    IF v_allowed_id = v_test.closure_id::text THEN CONTINUE; END IF;
    v_in_scope := false;
    IF TG_TABLE_NAME = 'alunos' THEN
      v_in_scope := coalesce(v_old->'data'->>'anoLectivo', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->'data'->>'anoLectivo', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_student_links' THEN
      v_in_scope := coalesce(v_old->>'current_school_year', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->>'current_school_year', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_enrollments' THEN
      v_in_scope := coalesce(v_old->>'school_year', '') IN (v_test.school_year, v_test.next_school_year)
        OR coalesce(v_new->>'school_year', '') IN (v_test.school_year, v_test.next_school_year);
    ELSIF TG_TABLE_NAME = 'academic_history_grades' THEN
      SELECT EXISTS (SELECT 1 FROM public.academic_history_enrollments e
        WHERE e.id::text IN (coalesce(v_old->>'enrollment_id', ''), coalesce(v_new->>'enrollment_id', ''))
          AND e.school_year IN (v_test.school_year, v_test.next_school_year)) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'academic_history_students' THEN
      SELECT (coalesce(v_old->>'id', '') IN (SELECT l.academic_student_id::text FROM public.academic_history_student_links l WHERE l.current_school_year IN (v_test.school_year, v_test.next_school_year))
        OR coalesce(v_new->>'id', '') IN (SELECT l.academic_student_id::text FROM public.academic_history_student_links l WHERE l.current_school_year IN (v_test.school_year, v_test.next_school_year))
        OR v_old->'identity_data'->>'closure_id' = v_test.closure_id::text
        OR v_new->'identity_data'->>'closure_id' = v_test.closure_id::text) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'academic_history_import_rows' THEN
      SELECT EXISTS (SELECT 1 FROM public.academic_history_students s
        WHERE s.id::text IN (coalesce(v_old->>'proposed_student_id', ''), coalesce(v_new->>'proposed_student_id', ''))
          AND s.identity_data->>'closure_id' = v_test.closure_id::text) INTO v_in_scope;
    ELSIF TG_TABLE_NAME = 'cfg' THEN
      v_in_scope := coalesce(v_old->>'id', '') = 'main' OR coalesce(v_new->>'id', '') = 'main';
    END IF;
    IF v_in_scope THEN
      RAISE EXCEPTION 'Os dados dos anos % e % estão protegidos pelo teste reversível %. Reverta o teste antes de efectuar alterações.',
        v_test.school_year, v_test.next_school_year, v_test.closure_id USING errcode = '55000';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
