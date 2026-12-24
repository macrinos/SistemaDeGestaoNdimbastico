CREATE OR REPLACE FUNCTION public.sge_rollback_operational_year_import(p_batch_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_batch public.operational_year_import_batches%rowtype;
  v_item jsonb;
  v_student jsonb;
  v_note jsonb;
  v_id text;
  v_current jsonb;
  v_deleted_students integer := 0;
  v_deleted_notes integer := 0;
  v_enrollment uuid;
  v_identity uuid;
  v_current_snapshot jsonb;
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas administradores activos podem reverter importações.' using errcode='42501';
  end if;
  select * into v_batch from public.operational_year_import_batches where batch_id=p_batch_id for update;
  if not found then raise exception 'Importação não encontrada.'; end if;
  if v_batch.status='rolled_back' then
    return jsonb_build_object('batch_id',p_batch_id,'status','already_rolled_back',
      'student_ids',to_jsonb(v_batch.created_student_ids),'note_ids',to_jsonb(v_batch.created_note_ids));
  end if;
  if not exists(
    select 1 from public.operational_academic_years y
    where y.school_year=v_batch.school_year
      and y.status='imported'
      and y.source_fingerprint=v_batch.fingerprint
      and y.last_import_batch_id=p_batch_id
    for update
  ) then
    raise exception 'O ano lectivo já foi activado, encerrado ou alterado. Reversão bloqueada.';
  end if;

  -- Pré-validação completa: qualquer edição posterior bloqueia a reversão inteira.
  select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_student_links l where l.id=any(v_batch.created_link_ids);
  if v_current_snapshot is distinct from v_batch.created_link_snapshot then
    raise exception 'As ligações de identidade foram alteradas após a importação. Reversão bloqueada.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_students s where s.id=any(v_batch.created_identity_ids);
  if v_current_snapshot is distinct from v_batch.created_identity_snapshot then
    raise exception 'As identidades académicas foram alteradas após a importação. Reversão bloqueada.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_enrollments e where e.id=any(v_batch.created_enrollment_ids);
  if v_current_snapshot is distinct from v_batch.created_enrollment_snapshot then
    raise exception 'As matrículas históricas foram alteradas após a importação. Reversão bloqueada.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_grades g where g.enrollment_id=any(v_batch.created_enrollment_ids);
  if v_current_snapshot is distinct from v_batch.created_grade_snapshot then
    raise exception 'As classificações históricas foram alteradas após a importação. Reversão bloqueada.';
  end if;
  for v_item in select value from jsonb_array_elements(v_batch.payload->'students')
  loop
    v_student:=v_item->'student';v_id:=v_student->>'id';
    select data into v_current from public.alunos where id=v_id;
    if not found or v_current is distinct from v_student then
      raise exception 'O aluno % foi alterado após a importação. Reversão bloqueada.',coalesce(v_student->>'nome',v_id);
    end if;
    for v_note in select value from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb))
    loop
      v_id:=v_note->>'id';
      select data into v_current from public.notas where id=v_id;
      if not found or v_current is distinct from v_note then
        raise exception 'A nota % foi alterada após a importação. Reversão bloqueada.',v_id;
      end if;
    end loop;
  end loop;

  foreach v_enrollment in array v_batch.created_enrollment_ids loop
    delete from public.academic_history_grades where enrollment_id=v_enrollment;
  end loop;
  delete from public.academic_history_enrollments where id=any(v_batch.created_enrollment_ids);
  delete from public.academic_history_student_links where id=any(v_batch.created_link_ids);
  foreach v_identity in array v_batch.created_identity_ids loop
    if not exists(select 1 from public.academic_history_student_links where academic_student_id=v_identity)
       and not exists(select 1 from public.academic_history_enrollments where academic_student_id=v_identity) then
      delete from public.academic_history_students where id=v_identity;
    end if;
  end loop;
  delete from public.notas where id=any(v_batch.created_note_ids);
  get diagnostics v_deleted_notes = row_count;
  delete from public.alunos where id=any(v_batch.created_student_ids);
  get diagnostics v_deleted_students = row_count;

  -- Pendências ainda não tratadas são canceladas; as já resolvidas
  -- ficam auditáveis como revertidas, sem aparentar que continuam válidas.
  update public.operational_year_import_pending_reviews set status='rolled_back'
    where batch_id=p_batch_id and status='resolved';
  update public.operational_year_import_pending_reviews set status='cancelled'
    where batch_id=p_batch_id and status='pending';
  update public.operational_year_import_batches set status='rolled_back',rolled_back_at=now(),rolled_back_by=auth.uid(),
    rollback_report=jsonb_build_object('students_deleted',v_deleted_students,'notes_deleted',v_deleted_notes)
  where batch_id=p_batch_id;
  if not exists(select 1 from public.operational_year_import_batches
    where school_year=v_batch.school_year and status='committed' and batch_id<>p_batch_id) then
    delete from public.operational_academic_years where school_year=v_batch.school_year and last_import_batch_id=p_batch_id;
  end if;
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,reason,actor_id)
  values('operational_year_import',p_batch_id,'deleted',v_batch.payload,'Reversão integral da importação operacional',auth.uid());
  return jsonb_build_object('batch_id',p_batch_id,'status','rolled_back',
    'students_deleted',v_deleted_students,'notes_deleted',v_deleted_notes,
    'student_ids',to_jsonb(v_batch.created_student_ids),'note_ids',to_jsonb(v_batch.created_note_ids));
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_rollback_operational_year_roster_reconcile(p_batch_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_parent public.operational_year_roster_reconcile_batches%rowtype;
  v_child text;
  v_result jsonb;
  v_deleted jsonb:='[]'::jsonb;
  v_restored jsonb:='[]'::jsonb;
begin
  if not private.can_manage_operational_year_import() then
    raise exception 'Apenas o administrador activo pode reverter uma reconciliação nominal.';
  end if;
  select * into v_parent from public.operational_year_roster_reconcile_batches
   where batch_id=p_batch_id for update;
  if not found or v_parent.status<>'committed' then
    raise exception 'Lote de reconciliação não encontrado ou já revertido.';
  end if;
  if v_parent.partial_child_of is not null then
    raise exception 'Este sublote pertence a uma reconciliação parcial. Reverta o lote principal para preservar a ordem e a auditoria.';
  end if;
  if not v_parent.partial_parent then
    return public.sge_rollback_operational_year_roster_reconcile_single_batch(p_batch_id);
  end if;
  for v_child in
    select value from jsonb_array_elements_text(coalesce(v_parent.payload->'partial_child_batch_ids','[]'::jsonb))
     with ordinality as child(value,ord) order by ord desc
  loop
    v_result:=public.sge_rollback_operational_year_roster_reconcile_single_batch(v_child);
    v_deleted:=v_deleted||coalesce(v_result->'deleted_student_ids','[]'::jsonb);
    v_restored:=v_restored||coalesce(v_result->'restored_students','[]'::jsonb);
  end loop;
  update public.operational_year_roster_reconcile_pending_reviews
   set status=case when status='resolved' then 'rolled_back' else 'cancelled' end
   where batch_id=p_batch_id and status in ('pending','resolved');
  update public.operational_year_roster_reconcile_batches
   set status='rolled_back',rolled_back_at=now(),rolled_back_by=auth.uid(),
     rollback_report=jsonb_build_object('partial_child_batch_ids',coalesce(v_parent.payload->'partial_child_batch_ids','[]'::jsonb),
       'deleted_student_ids',v_deleted,'restored_count',jsonb_array_length(v_restored))
   where batch_id=p_batch_id;
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values('operational_roster_reconcile',p_batch_id,'updated',
    jsonb_build_object('status','committed'),jsonb_build_object('status','rolled_back'),
    'Reversão integral do lote parcial de reconciliação nominal, incluindo sublotes resolvidos.',auth.uid());
  return jsonb_build_object('status','rolled_back','deleted_student_ids',v_deleted,'restored_students',v_restored);
end;
$function$;
