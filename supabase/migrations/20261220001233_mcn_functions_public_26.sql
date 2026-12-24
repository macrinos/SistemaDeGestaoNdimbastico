CREATE OR REPLACE FUNCTION public.sge_resolve_operational_year_import_review(p_batch_id text, p_review_id text, p_matched_student_id text DEFAULT NULL::text, p_confirm_new boolean DEFAULT false, p_approve_existing_match boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_batch public.operational_year_import_batches%rowtype;
  v_review public.operational_year_import_pending_reviews%rowtype;
  v_item jsonb;
  v_student jsonb;
  v_note jsonb;
  v_grade jsonb;
  v_candidate_data jsonb;
  v_candidate_class text;
  v_candidate_year text;
  v_student_id text;
  v_note_id text;
  v_matched_id text;
  v_academic_id uuid;
  v_link_id uuid;
  v_enrollment_id uuid;
  v_curriculum_id uuid;
  v_class text;
  v_path text;
  v_language text;
  v_final_status text;
  v_grade_type text;
  v_grade_value numeric(5,2);
  v_identity_count integer;
  v_process_normalized text;
  v_master_id text;
  v_created_students text[];
  v_created_notes text[];
  v_created_identities uuid[];
  v_created_links uuid[];
  v_created_enrollments uuid[];
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas administradores activos podem resolver revisões.' using errcode='42501';
  end if;
  if ((p_matched_student_id is null and not p_confirm_new and not p_approve_existing_match)
     or (p_matched_student_id is not null and (p_confirm_new or p_approve_existing_match))
     or (p_confirm_new and p_approve_existing_match)) then
    raise exception 'Seleccione um candidato, confirme a associação existente ou confirme explicitamente um aluno novo.';
  end if;

  select * into v_batch from public.operational_year_import_batches
   where batch_id=p_batch_id and status='committed' for update;
  if not found then raise exception 'Lote de importação não encontrado ou já revertido.'; end if;
  if not exists(select 1 from public.operational_academic_years y
    where y.school_year=v_batch.school_year and y.status='imported'
      and y.last_import_batch_id=p_batch_id and y.source_fingerprint=v_batch.fingerprint) then
    raise exception 'O ano lectivo já foi activado, encerrado ou alterado. Revisão bloqueada.';
  end if;
  select * into v_review from public.operational_year_import_pending_reviews
   where review_id=p_review_id and batch_id=p_batch_id for update;
  if not found then raise exception 'Revisão administrativa não encontrada.'; end if;
  if v_review.status='resolved' then
    return jsonb_build_object('status','already_resolved','review_id',p_review_id,
      'student_id',v_review.resolved_student_id,'batch_id',p_batch_id);
  end if;
  if v_review.status<>'pending' then raise exception 'Esta revisão já não está pendente.'; end if;

  v_item:=v_review.item;
  v_student:=v_item->'student';
  v_student_id:=nullif(trim(v_student->>'id'),'');
  v_class:=nullif(trim(v_student->>'classe'),'');
  if v_student_id is null or v_class is null or coalesce(v_student->>'anoLectivo','')<>v_batch.school_year then
    raise exception 'Dados do aluno pendente inválidos.';
  end if;
  if exists(select 1 from public.alunos where id=v_student_id) then
    raise exception 'O aluno pendente já existe operacionalmente. Não será duplicado.';
  end if;

  v_matched_id:=case when p_approve_existing_match then nullif(v_item->>'matched_existing_id','') else p_matched_student_id end;
  if p_approve_existing_match and v_matched_id is null then
    raise exception 'Esta pendência não contém uma associação automática para confirmar.';
  end if;
  if p_matched_student_id is not null and not exists(
    select 1 from jsonb_array_elements(coalesce(v_review.candidates,'[]'::jsonb)) as candidate(value)
    where candidate.value->>'id'=p_matched_student_id
  ) then
    raise exception 'O aluno seleccionado não pertence aos candidatos desta revisão.';
  end if;
  if v_matched_id is not null then
    select data into v_candidate_data from public.alunos where id=v_matched_id;
    if not found then raise exception 'O aluno seleccionado já não existe.'; end if;
    v_candidate_year:=coalesce(v_candidate_data->>'anoLectivo','');
    v_candidate_class:=upper(regexp_replace(coalesce(v_candidate_data->>'classe',v_candidate_data->>'class_code',''),'[[:space:]]+','','g'));
    if v_candidate_year=v_batch.school_year then
      if v_candidate_class<>upper(v_class) then
        raise exception 'O candidato do ano de destino pertence a outra classe.';
      end if;
    elsif v_candidate_year=((substring(v_batch.school_year from 1 for 4)::integer-1)::text||'/'||substring(v_batch.school_year from 1 for 4)) then
      if not (
        (upper(v_class)='7' and v_candidate_class='7') or
        (upper(v_class)='8' and v_candidate_class in ('7','8')) or
        (upper(v_class)='9' and v_candidate_class in ('8','9')) or
        (upper(v_class)='EJA1' and v_candidate_class='EJA1') or
        (upper(v_class)='EJA2' and v_candidate_class in ('EJA1','EJA2'))
      ) then raise exception 'A classe do candidato não é compatível com a transição permitida.'; end if;
    else
      raise exception 'O candidato já não pertence ao ano de destino nem ao ano imediatamente anterior.';
    end if;
    v_item:=jsonb_set(v_item,'{matched_existing_id}',to_jsonb(v_matched_id),true);
    v_item:=jsonb_set(v_item,'{match_status}',to_jsonb('reviewed_candidate'::text),true);
    v_student:=jsonb_set(v_student,'{masterId}',to_jsonb(coalesce(nullif(v_candidate_data->>'masterId',''),v_matched_id)),true);
    v_item:=jsonb_set(v_item,'{student}',v_student,true);
  else
    v_item:=jsonb_set(v_item,'{matched_existing_id}','null'::jsonb,true);
    v_item:=jsonb_set(v_item,'{match_status}',to_jsonb('new_student'::text),true);
  end if;

  insert into public.alunos(id,data) values(v_student_id,v_student);
  select l.academic_student_id into v_academic_id
    from public.academic_history_student_links l
    where l.current_student_id=v_matched_id
    order by l.linked_at desc limit 1;
  v_master_id:=nullif(v_student->>'masterId','');
  if v_academic_id is null and v_master_id is not null then
    select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
      from public.academic_history_students s
     where s.identity_data->>'masterId'=v_master_id;
    if v_identity_count>1 then
      raise exception 'O masterId do aluno pendente está associado a várias identidades históricas. Revisão manual adicional obrigatória.';
    end if;
  end if;
  v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_student->>'processo','')),'[^a-z0-9]','','g'),'');
  if v_academic_id is null and v_process_normalized is not null then
    select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
      from public.academic_history_students s
     where s.process_number_normalized=v_process_normalized;
    if v_identity_count>1 then
      raise exception 'O número de processo do aluno pendente está associado a várias identidades históricas.';
    end if;
    if v_identity_count=1 and v_matched_id is null then
      raise exception 'O número de processo já existe no Histórico Escolar. Associe a identidade existente em vez de confirmar um novo aluno.';
    end if;
  end if;
  if v_academic_id is null then
    insert into public.academic_history_students(
      process_number,process_number_normalized,full_name,full_name_normalized,birth_date,sex,identity_data,created_by
    ) values(
      nullif(v_student->>'processo',''),
      nullif(regexp_replace(lower(coalesce(v_student->>'processo','')),'[^a-z0-9]','','g'),''),
      coalesce(nullif(trim(v_student->>'nome'),''),'Aluno sem nome'),
      regexp_replace(lower(coalesce(v_student->>'nome','')),'[^a-z0-9]+',' ','g'),
      case when nullif(v_student->>'dnasc','') is null then null else (v_student->>'dnasc')::date end,
      nullif(v_student->>'sexo',''),
      jsonb_build_object('operational_import_batch_id',p_batch_id,'source',v_item->'source','masterId',v_student->>'masterId'),
      auth.uid()
    ) returning id into v_academic_id;
    v_created_identities:=array_append(coalesce(v_batch.created_identity_ids,'{}'::uuid[]),v_academic_id);
  else
    v_created_identities:=coalesce(v_batch.created_identity_ids,'{}'::uuid[]);
  end if;

  insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method)
  values(v_academic_id,v_student_id,v_batch.school_year,auth.uid(),case when v_matched_id is null then 'migration' else 'reviewed_candidate' end)
  returning id into v_link_id;

  v_path:=case when v_class in ('EJA1','EJA2') then 'eja' else 'regular' end;
  select id into v_curriculum_id from public.academic_history_curricula
   where class_code=v_class and learning_path=v_path and is_active=true order by created_at desc limit 1;
  if v_curriculum_id is null then raise exception 'Currículo activo não encontrado para a classe %.',v_class; end if;
  v_final_status:=case
    when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'desist' then 'desistente'
    when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'nao apto|não apto|nao transita|não transita|reprov' then 'reprovado'
    when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'apto|transita|aprov' then 'aprovado'
    else 'por_apurar' end;
  v_language:=case when lower(coalesce(v_student->>'lingua','')) ~ 'fran' then 'frances'
    when lower(coalesce(v_student->>'lingua','')) ~ 'ingl' then 'ingles' else null end;
  insert into public.academic_history_enrollments(
    academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,
    learning_path,foreign_language,attempt_number,final_status,final_observation,source_file_name,source_sheet,source_row,source_record_key,created_by
  ) values(
    v_academic_id,v_curriculum_id,v_batch.school_year,v_class,nullif(v_student->>'turma',''),
    nullif(v_item->'source'->>'order_number',''),nullif(v_student->>'periodo',''),v_path,v_language,
    greatest(1,coalesce(nullif(regexp_replace(coalesce(v_student->>'vez',''),'[^0-9]','','g'),'')::integer,1)),
    case when coalesce(v_item->>'requires_transition_review','false')='true' then 'por_apurar' else v_final_status end,
    case when coalesce(v_item->>'requires_transition_review','false')='true' then 'VERIFICAR ALUNO' else null end,
    nullif(v_item->'source'->>'file',''),nullif(v_item->'source'->>'sheet',''),
    nullif(v_item->'source'->>'row','')::integer,p_batch_id||':'||v_student_id,auth.uid()
  ) returning id into v_enrollment_id;

  for v_note in select value from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb)) loop
    v_note_id:=nullif(trim(v_note->>'id'),'');
    if v_note_id is null or coalesce(v_note->>'alunoId','')<>v_student_id then
      raise exception 'Nota inválida para o aluno pendente %.',v_student_id;
    end if;
    insert into public.notas(id,data) values(v_note_id,v_note);
    for v_grade in select value from jsonb_array_elements(coalesce(v_note->'_sourceGrades','[]'::jsonb)) loop
      v_grade_type:=upper(coalesce(v_grade->>'grade_type',''));
      if v_grade_type not in ('MAC1','MAC2','MAC3','NPT1','NPT2','NPT3','NPP1','NPP2','NPP3','NP1','NP2','NP3','MT1','MT2','MT3','MFD','MF','NE','REC') then
        raise exception 'Tipo de classificação inválido (%) no lote %.',v_grade_type,p_batch_id;
      end if;
      v_grade_value:=nullif(v_grade->>'grade_value','')::numeric;
      if v_grade_value is null then continue; end if;
      insert into public.academic_history_grades(
        enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,
        grade_value,raw_value,raw_formula,is_applicable,source_sheet,source_cell,source_row
      ) values(
        v_enrollment_id,coalesce(nullif(v_grade->>'discipline_code',''),nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
        coalesce(nullif(v_grade->>'discipline_name',''),v_note->>'disciplina'),
        case when v_grade_type in ('MAC1','MAC2','MAC3','NPT1','NPT2','NPT3','NPP1','NPP2','NPP3','NP1','NP2','NP3','MF') then 'OTHER' else v_grade_type end,
        case when v_grade_type in ('MAC1','MAC2','MAC3','NPT1','NPT2','NPT3','NPP1','NPP2','NPP3','NP1','NP2','NP3') then v_grade_type when v_grade_type='MF' then 'MF' else '' end,
        coalesce(v_grade->>'discipline_variant',''),v_grade_value,
        coalesce(v_grade->>'raw_value',v_grade->>'grade_value'),nullif(v_grade->>'raw_formula',''),
        coalesce((v_grade->>'is_applicable')::boolean,true),nullif(v_grade->>'source_sheet',''),
        nullif(v_grade->>'source_cell',''),nullif(v_grade->>'source_row','')::integer
      );
    end loop;
    if nullif(v_note->>'_officialMfd','') is not null then
      insert into public.academic_history_grades(
        enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,grade_value,is_applicable
      ) values(
        v_enrollment_id,coalesce(nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
        v_note->>'disciplina','MFD','',coalesce(v_note->>'discipline_variant',''),
        coalesce(nullif(v_note->>'_officialMfdRaw','')::numeric,(v_note->>'_officialMfd')::numeric),true
      ) on conflict(enrollment_id,discipline_code,discipline_variant,grade_type,assessment_period)
        do update set grade_value=excluded.grade_value;
    end if;
  end loop;

  v_created_students:=array_append(coalesce(v_batch.created_student_ids,'{}'::text[]),v_student_id);
  v_created_notes:=coalesce(v_batch.created_note_ids,'{}'::text[])||array(
    select note->>'id' from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb)) as notes(note)
  );
  v_created_links:=array_append(coalesce(v_batch.created_link_ids,'{}'::uuid[]),v_link_id);
  v_created_enrollments:=array_append(coalesce(v_batch.created_enrollment_ids,'{}'::uuid[]),v_enrollment_id);

  update public.operational_year_import_batches set
    payload=jsonb_set(v_batch.payload,'{students}',coalesce(v_batch.payload->'students','[]'::jsonb)||jsonb_build_array(v_item),true),
    created_student_ids=v_created_students,created_note_ids=v_created_notes,
    created_identity_ids=coalesce(v_created_identities,'{}'::uuid[]),
    created_link_ids=v_created_links,created_enrollment_ids=v_created_enrollments,
    created_link_snapshot=(select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) from public.academic_history_student_links l where l.id=any(v_created_links)),
    created_identity_snapshot=(select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) from public.academic_history_students s where s.id=any(coalesce(v_created_identities,'{}'::uuid[]))),
    created_enrollment_snapshot=(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.academic_history_enrollments e where e.id=any(v_created_enrollments)),
    created_grade_snapshot=(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) from public.academic_history_grades g where g.enrollment_id=any(v_created_enrollments))
  where batch_id=p_batch_id;

  update public.operational_year_import_pending_reviews set status='resolved',
    resolution=jsonb_build_object('matched_student_id',v_matched_id,'confirmed_new',p_confirm_new),
    resolved_student_id=v_student_id,resolved_at=now(),resolved_by=auth.uid()
  where review_id=p_review_id and batch_id=p_batch_id;

  insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
  values('operational_year_import_review',p_review_id,'updated',
    jsonb_build_object('batch_id',p_batch_id,'student_id',v_student_id,'academic_student_id',v_academic_id,
      'matched_student_id',v_matched_id,'confirmed_new',p_confirm_new),
    'Resolução administrativa de registo pendente da importação operacional',auth.uid());

  return jsonb_build_object('status','resolved','batch_id',p_batch_id,'review_id',p_review_id,
    'student_id',v_student_id,'student',v_student,'notes',coalesce(v_item->'notes','[]'::jsonb),
    'notes_imported',jsonb_array_length(coalesce(v_item->'notes','[]'::jsonb)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_resolve_operational_year_roster_review(p_batch_id text, p_review_id uuid, p_resolution jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_parent public.operational_year_roster_reconcile_batches%rowtype;
  v_pending public.operational_year_roster_reconcile_pending_reviews%rowtype;
  v_item jsonb;
  v_student jsonb;
  v_candidate jsonb;
  v_action text:=coalesce(p_resolution->>'action','');
  v_candidate_id text:=nullif(trim(p_resolution->>'candidate_id'),'');
  v_scope text:=coalesce(p_resolution->>'scope','');
  v_child_id text;
  v_fingerprint text;
  v_result jsonb;
  v_candidates jsonb;
  v_later_batch text;
  v_transition boolean:=coalesce((p_resolution->>'transition_approved')::boolean,false);
  v_year text;
begin
  if not private.can_manage_operational_year_import() then
    raise exception 'Apenas o administrador activo pode resolver pendências de listas nominais.';
  end if;
  -- Obter o ano sem bloquear a linha; adquirir primeiro o mesmo advisory lock
  -- usado pela reconciliação e só depois bloquear/revalidar o lote principal.
  select school_year into v_year
   from public.operational_year_roster_reconcile_batches
   where batch_id=p_batch_id and partial_parent and status='committed';
  if v_year is null then raise exception 'Lote parcial de reconciliação não encontrado ou já revertido.'; end if;
  perform pg_advisory_xact_lock(hashtext('operational-roster-reconcile:'||v_year));
  select * into v_parent from public.operational_year_roster_reconcile_batches
   where batch_id=p_batch_id and partial_parent and status='committed' for update;
  if not found then raise exception 'Lote parcial de reconciliação não encontrado ou já revertido.'; end if;
  select batch_id into v_later_batch
   from public.operational_year_roster_reconcile_batches
   where school_year=v_parent.school_year and status='committed'
     and created_at>v_parent.created_at
     and partial_child_of is distinct from p_batch_id
   order by created_at desc limit 1;
  if v_later_batch is not null then
    raise exception 'Existe um lote de reconciliação posterior (%). Reverta-o primeiro antes de resolver pendências deste lote.',v_later_batch;
  end if;
  select * into v_pending from public.operational_year_roster_reconcile_pending_reviews
   where review_id=p_review_id and batch_id=p_batch_id for update;
  if not found then raise exception 'Pendência de reconciliação não encontrada.'; end if;
  if v_pending.status='resolved' then
    return jsonb_build_object('status','already_resolved','batch_id',p_batch_id,'review_id',p_review_id);
  end if;
  if v_pending.status<>'pending' then raise exception 'Esta pendência já não está disponível para resolução.'; end if;
  if v_action not in ('confirm_new','approve_existing') then
    raise exception 'Acção de resolução inválida.';
  end if;

  v_item:=v_pending.item;
  v_student:=coalesce(v_item->'student','{}'::jsonb);
  v_candidates:=coalesce(v_pending.candidates,'[]'::jsonb);
  if v_candidate_id is not null then
    select value into v_candidate from jsonb_array_elements(v_candidates)
     where value->>'id'=v_candidate_id limit 1;
    if not found then raise exception 'O candidato seleccionado não pertence à lista de candidatos desta pendência.'; end if;
    if v_scope not in ('previous_year','current_year') then
      raise exception 'Indique se o candidato pertence ao ano anterior ou ao ano de destino.';
    end if;
    if v_scope='previous_year' then
      v_item:=jsonb_set(v_item,'{matched_previous_student_id}',to_jsonb(v_candidate_id),true);
      v_item:=jsonb_set(v_item,'{existing_current_student_id}','null'::jsonb,true);
      v_student:=jsonb_set(v_student,'{masterId}',coalesce(to_jsonb(nullif(v_candidate->>'masterId','')),'null'::jsonb),true);
    else
      v_student:=jsonb_set(v_student,'{id}',to_jsonb(v_candidate_id),true);
      v_student:=jsonb_set(v_student,'{masterId}',coalesce(to_jsonb(nullif(v_candidate->>'masterId','')),'null'::jsonb),true);
      v_item:=jsonb_set(v_item,'{existing_current_student_id}',to_jsonb(v_candidate_id),true);
      v_item:=jsonb_set(v_item,'{matched_previous_student_id}','null'::jsonb,true);
    end if;
    v_item:=jsonb_set(v_item,'{student}',v_student,true);
  elsif v_action<>'confirm_new' and
    nullif(v_item->>'matched_previous_student_id','') is null and
    nullif(v_item->>'existing_current_student_id','') is null then
    raise exception 'Seleccione um candidato ou confirme explicitamente um aluno novo.';
  end if;
  if v_action='confirm_new' and v_pending.error_message not like 'IDENTITY_REVIEW_REQUIRED:%' then
    raise exception 'A confirmação de aluno novo só é permitida para uma pendência de identidade ambígua.';
  end if;
  if v_action='confirm_new' and v_candidate_id is not null then
    raise exception 'A confirmação de aluno novo não pode incluir um candidato.';
  end if;
  -- A função interna valida novamente a progressão com os dados do ano anterior.
  -- Sem aprovação explícita, a chamada falha e a pendência permanece intacta.
  v_item:=jsonb_set(v_item,'{transition_review_approved}',to_jsonb(v_transition),true);
  v_item:=jsonb_set(v_item,'{requires_transition_review}',
    to_jsonb(coalesce((v_item->>'requires_transition_review')::boolean,false) or v_transition),true);

  v_child_id:=left(p_batch_id||'__review_'||replace(p_review_id::text,'-',''),240);
  v_fingerprint:=v_parent.fingerprint||'_review_'||replace(p_review_id::text,'-','');
  v_item:=jsonb_set(v_item,'{partial_child_of}',to_jsonb(p_batch_id),true);
  v_result:=public.sge_reconcile_operational_year_roster_single_student(
    jsonb_set(jsonb_set(jsonb_set(jsonb_set(v_parent.payload,'{batch_id}',to_jsonb(v_child_id),true),
      '{fingerprint}',to_jsonb(v_fingerprint),true),
      '{students}',jsonb_build_array(v_item),true),
      '{partial_child_of}',to_jsonb(p_batch_id),true)
  );
  update public.operational_year_roster_reconcile_batches
   set partial_child_of=p_batch_id
   where batch_id=v_child_id;
  update public.operational_year_roster_reconcile_batches
   set payload=jsonb_set(payload,'{partial_child_batch_ids}',
     coalesce(payload->'partial_child_batch_ids','[]'::jsonb)||jsonb_build_array(v_child_id),true)
   where batch_id=p_batch_id;
  update public.operational_year_roster_reconcile_pending_reviews
   set status='resolved',resolved_child_batch_id=v_child_id,resolved_at=now(),resolved_by=auth.uid()
   where review_id=p_review_id;
  insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
  values('operational_roster_reconcile_review',p_review_id::text,'updated',
    jsonb_build_object('batch_id',p_batch_id,'student_id',v_student->>'id',
      'candidate_id',v_candidate_id,'scope',v_scope,'transition_approved',v_transition),
    'Resolução administrativa de pendência da reconciliação nominal.',auth.uid());
  return jsonb_build_object('status','resolved','batch_id',p_batch_id,'review_id',p_review_id,
    'students',coalesce(v_result->'students','[]'::jsonb),
    'students_created',coalesce((v_result->>'students_created')::integer,0),
    'students_updated',coalesce((v_result->>'students_updated')::integer,0));
end;
$function$;
