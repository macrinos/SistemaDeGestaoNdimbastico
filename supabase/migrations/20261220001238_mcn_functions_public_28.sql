CREATE OR REPLACE FUNCTION public.sge_rollback_operational_year_roster_reconcile_single_batch(p_batch_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_batch public.operational_year_roster_reconcile_batches%rowtype;
  v_item public.operational_year_roster_reconcile_items%rowtype;
  v_current_data jsonb;
  v_current_enrollment jsonb;
  v_deleted text[]:='{}';
  v_restored jsonb:='[]'::jsonb;
  v_has_notes boolean;
  v_has_grades boolean;
  v_latest_roster_batch text;
begin
  if not private.can_manage_operational_year_import() then
    raise exception 'Apenas o administrador activo pode reverter uma reconciliação nominal.';
  end if;
  select * into v_batch from public.operational_year_roster_reconcile_batches
   where batch_id=p_batch_id for update;
  if not found or v_batch.status<>'committed' then raise exception 'Lote de reconciliação não encontrado ou já revertido.'; end if;

  for v_item in
    select * from public.operational_year_roster_reconcile_items
    where batch_id=p_batch_id order by created_at desc
  loop
    select data into v_current_data from public.alunos where id=v_item.student_id for update;
    if not found or v_current_data is distinct from v_item.after_student_data then
      raise exception 'O aluno % foi alterado depois da reconciliação; a reversão integral foi bloqueada.',v_item.student_id;
    end if;
    select to_jsonb(e) into v_current_enrollment from public.academic_history_enrollments e
     where e.id=v_item.enrollment_id for update;
    if v_current_enrollment is distinct from v_item.after_enrollment then
      raise exception 'A matrícula histórica do aluno % foi alterada depois da reconciliação.',v_item.student_id;
    end if;
    select exists(select 1 from public.academic_history_grades g where g.enrollment_id=v_item.enrollment_id) into v_has_grades;
    if v_item.enrollment_created and v_has_grades then
      raise exception 'O aluno % já tem classificações; a reversão não pode remover a matrícula.',v_item.student_id;
    end if;
    select exists(select 1 from public.notas n where n.data->>'alunoId'=v_item.student_id) into v_has_notes;
    if v_item.student_created and v_has_notes then
      raise exception 'O aluno % já tem notas operacionais; a reversão não pode apagar o registo.',v_item.student_id;
    end if;
    -- Não remover um vínculo criado por este lote se a identidade já tiver
    -- continuidade em anos posteriores, mesmo quando o aluno/matrícula de
    -- destino já existiam antes da reconciliação.
    if (v_item.student_created or v_item.link_created or v_item.previous_link_created) and exists(
      select 1 from public.academic_history_student_links l
      where l.academic_student_id=v_item.academic_student_id
        and l.current_school_year>v_batch.school_year
    ) then
      raise exception 'A identidade do aluno % já está associada a um ano posterior. Reverta primeiro os anos posteriores.',v_item.student_id;
    end if;
    if v_item.enrollment_created and exists(
      select 1 from public.academic_history_enrollments e
      where e.academic_student_id=v_item.academic_student_id and e.school_year>v_batch.school_year
    ) then
      raise exception 'A matrícula de % tem dependências em anos posteriores. Reverta primeiro os anos posteriores.',v_item.student_id;
    end if;

    if v_item.enrollment_created then
      delete from public.academic_history_enrollments where id=v_item.enrollment_id;
    elsif v_item.before_enrollment is not null then
      update public.academic_history_enrollments
       set curriculum_id=(v_item.before_enrollment->>'curriculum_id')::uuid,
           group_name=v_item.before_enrollment->>'group_name',
           order_number=v_item.before_enrollment->>'order_number',
           order_number_source=v_item.before_enrollment->>'order_number_source',
           shift=v_item.before_enrollment->>'shift',
           foreign_language=v_item.before_enrollment->>'foreign_language',
           attempt_number=(v_item.before_enrollment->>'attempt_number')::integer,
           final_status=v_item.before_enrollment->>'final_status',
           final_observation=v_item.before_enrollment->>'final_observation',
           updated_at=(v_item.before_enrollment->>'updated_at')::timestamptz
       where id=v_item.enrollment_id;
    end if;

    if v_item.link_created then
      delete from public.academic_history_student_links where id=v_item.link_id;
    end if;
    if v_item.previous_link_created and v_item.previous_link_id is not null then
      delete from public.academic_history_student_links where id=v_item.previous_link_id;
    end if;
    if v_item.identity_created and not exists(
      select 1 from public.academic_history_student_links l where l.academic_student_id=v_item.academic_student_id
    ) and not exists(
      select 1 from public.academic_history_enrollments e where e.academic_student_id=v_item.academic_student_id
    ) then
      delete from public.academic_history_students where id=v_item.academic_student_id;
    end if;

    if v_item.student_created then
      delete from public.alunos where id=v_item.student_id;
      v_deleted:=array_append(v_deleted,v_item.student_id);
    else
      update public.alunos set data=v_item.before_student_data where id=v_item.student_id;
      v_restored:=v_restored||jsonb_build_array(v_item.before_student_data);
    end if;
  end loop;

  select last_roster_reconcile_batch_id into v_latest_roster_batch
   from public.operational_academic_years where school_year=v_batch.school_year for update;
  if v_latest_roster_batch is distinct from p_batch_id then
    raise exception 'Existe uma reconciliação nominal posterior. Reverta primeiro o lote mais recente.';
  end if;
  if v_batch.operational_year_created then
    update public.operational_academic_years
       set status='rolled_back',last_import_batch_id=null,last_roster_reconcile_batch_id=null
     where school_year=v_batch.school_year;
  elsif v_batch.operational_year_before->>'status'='rolled_back' then
    update public.operational_academic_years
       set status=v_batch.operational_year_before->>'status',
           is_first_operational_year=(v_batch.operational_year_before->>'is_first_operational_year')::boolean,
           source_fingerprint=v_batch.operational_year_before->>'source_fingerprint',
           last_import_batch_id=v_batch.operational_year_before->>'last_import_batch_id',
           last_roster_reconcile_batch_id=v_batch.operational_year_before->>'last_roster_reconcile_batch_id'
     where school_year=v_batch.school_year;
  else
    update public.operational_academic_years
       set last_roster_reconcile_batch_id=v_batch.operational_year_before->>'last_roster_reconcile_batch_id'
     where school_year=v_batch.school_year;
  end if;

  update public.operational_year_roster_reconcile_batches
     set status='rolled_back',rolled_back_at=now(),rolled_back_by=auth.uid(),
         rollback_report=jsonb_build_object('deleted_student_ids',v_deleted,'restored_count',jsonb_array_length(v_restored))
   where batch_id=p_batch_id;
  insert into public.academic_history_audit_log(
    entity_type,entity_id,action,before_data,after_data,reason,actor_id
  ) values('operational_roster_reconcile',p_batch_id,'updated',
    jsonb_build_object('status','committed'),jsonb_build_object('status','rolled_back'),
    'Reversão integral do lote de reconciliação nominal.',auth.uid());
  return jsonb_build_object('status','rolled_back','deleted_student_ids',v_deleted,'restored_students',v_restored);
end;
$function$;

CREATE OR REPLACE FUNCTION public.stage_academic_history_rows(p_import_id uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_import public.academic_history_imports%rowtype;
  v_row jsonb;
  v_count integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem preparar importações.';
  end if;
  select * into v_import
  from public.academic_history_imports
  where id = p_import_id
  for update;

  if not found or v_import.import_status <> 'parsing' then
    raise exception 'Importação inexistente ou num estado que não permite preparação.';
  end if;
  if coalesce(jsonb_typeof(p_rows),'') <> 'array' then
    raise exception 'As linhas da importação devem ser enviadas como uma lista.';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    insert into public.academic_history_import_rows (
      import_id, source_sheet, source_row,
      source_process_number, source_process_normalized,
      source_full_name, source_name_normalized,
      source_birth_date, source_sex, raw_student_data,
      match_status, match_method
    ) values (
      p_import_id,
      coalesce(v_row->>'source_sheet',''),
      (v_row->>'source_row')::integer,
      null,
       null,
      nullif(v_row->>'source_full_name',''),
      nullif(v_row->>'source_name_normalized',''),
      nullif(v_row->>'source_birth_date','')::date,
      nullif(v_row->>'source_sex',''),
      coalesce(v_row->'raw_student_data','{}'::jsonb),
      'candidate',
      'human_review_required'
    )
    on conflict (import_id, source_sheet, source_row) do nothing;
    if found then v_count := v_count + 1; end if;
  end loop;

  update public.academic_history_imports
  set import_status = 'review',
      total_rows = (select count(*) from public.academic_history_import_rows where import_id = p_import_id),
      updated_at = now()
  where id = p_import_id;

  return v_count;
end;
$function$;
