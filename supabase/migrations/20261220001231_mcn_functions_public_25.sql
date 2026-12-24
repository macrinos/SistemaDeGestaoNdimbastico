CREATE OR REPLACE FUNCTION public.sge_reconcile_operational_year_roster(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_year text:=trim(coalesce(p_payload->>'school_year',''));
  v_prior text:=trim(coalesce(p_payload->>'previous_school_year',''));
  v_batch text:=trim(coalesce(p_payload->>'batch_id',''));
  v_fingerprint text:=trim(coalesce(p_payload->>'fingerprint',''));
  v_items jsonb:=coalesce(p_payload->'students','[]'::jsonb);
  v_item jsonb;
  v_child_payload jsonb;
  v_child_id text;
  v_child_fingerprint text;
  v_index bigint;
  v_student jsonb;
  v_student_id text;
  v_seen_ids text[]:='{}';
  v_students jsonb:='[]'::jsonb;
  v_child_ids jsonb:='[]'::jsonb;
  v_result jsonb;
  v_created integer:=0;
  v_updated integer:=0;
  v_linked integer:=0;
  v_review integer:=0;
  v_pending integer:=0;
  v_pending_id uuid;
  v_name text;
  v_class text;
  v_group text;
  v_file text;
  v_sqlstate text;
  v_message text;
  v_existing public.operational_year_roster_reconcile_batches%rowtype;
begin
  if not private.can_manage_operational_year_import() then
    raise exception 'Apenas o administrador activo pode reconciliar listas nominais.';
  end if;
  if p_payload->>'mode' is distinct from 'roster_reconcile' then
    raise exception 'Modo de importação inválido para reconciliação nominal.';
  end if;
  if v_year !~ '^[0-9]{4}/[0-9]{4}$' then raise exception 'Ano lectivo inválido.'; end if;
  if v_batch='' or v_fingerprint='' then raise exception 'Lote e impressão digital são obrigatórios.'; end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items)=0 then
    raise exception 'A reconciliação não contém alunos.';
  end if;
  if v_prior is distinct from
    ((substring(v_year from '^([0-9]{4})/')::integer-1)::text||'/'||substring(v_year from '^([0-9]{4})/')) then
    raise exception 'O ano anterior indicado no payload não corresponde ao ano imediatamente anterior.';
  end if;
  if v_year<>'2024/2025' and not exists(
    select 1 from public.operational_academic_years y
    where y.school_year=v_prior and y.status<>'rolled_back'
  ) then
    raise exception 'O ano operacional imediatamente anterior (%) não está importado.',v_prior;
  end if;
  if v_year='2024/2025' and exists(
    select 1 from public.operational_academic_years y where y.status<>'rolled_back' and y.school_year<>v_year
  ) then raise exception '2024/2025 só pode ser reconciliado como primeiro ano operacional.'; end if;

  perform pg_advisory_xact_lock(hashtext('operational-roster-reconcile:'||v_year));
  select * into v_existing from public.operational_year_roster_reconcile_batches
   where batch_id=v_batch for update;
  if found then
    if v_existing.status<>'committed' or v_existing.fingerprint<>v_fingerprint then
      raise exception 'O identificador do lote já foi utilizado.';
    end if;
    if v_existing.partial_parent then
      select coalesce(jsonb_agg(i.after_student_data order by i.created_at),'[]'::jsonb),
        count(*) filter(where i.student_created)::integer,
        count(*) filter(where not i.student_created)::integer,
        count(*) filter(where i.link_created)::integer,
        count(*) filter(where i.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO')::integer
      into v_students,v_created,v_updated,v_linked,v_review
      from public.operational_year_roster_reconcile_items i
      where i.batch_id in (select jsonb_array_elements_text(coalesce(v_existing.payload->'partial_child_batch_ids','[]'::jsonb)));
      select count(*)::integer into v_pending from public.operational_year_roster_reconcile_pending_reviews
       where batch_id=v_batch and status='pending';
    else
      select coalesce(jsonb_agg(i.after_student_data order by i.created_at),'[]'::jsonb),
        count(*) filter(where i.student_created)::integer,
        count(*) filter(where not i.student_created)::integer,
        count(*) filter(where i.link_created)::integer,
        count(*) filter(where i.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO')::integer
      into v_students,v_created,v_updated,v_linked,v_review
      from public.operational_year_roster_reconcile_items i where i.batch_id=v_batch;
      v_pending:=0;
    end if;
    return jsonb_build_object('status','already_reconciled','batch_id',v_batch,
      'students_created',v_created,'students_updated',v_updated,'identities_linked',v_linked,
      'verificar_aluno',v_review,'pending_review_count',v_pending,'students',v_students);
  end if;
  select * into v_existing from public.operational_year_roster_reconcile_batches
   where school_year=v_year and fingerprint=v_fingerprint and status='committed'
   order by created_at desc limit 1 for update;
  if found then
    if v_existing.partial_parent then
      select coalesce(jsonb_agg(i.after_student_data order by i.created_at),'[]'::jsonb),
        count(*) filter(where i.student_created)::integer,
        count(*) filter(where not i.student_created)::integer,
        count(*) filter(where i.link_created)::integer,
        count(*) filter(where i.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO')::integer
      into v_students,v_created,v_updated,v_linked,v_review
      from public.operational_year_roster_reconcile_items i
      where i.batch_id in (select jsonb_array_elements_text(coalesce(v_existing.payload->'partial_child_batch_ids','[]'::jsonb)));
      select count(*)::integer into v_pending from public.operational_year_roster_reconcile_pending_reviews
       where batch_id=v_existing.batch_id and status='pending';
    else
      select coalesce(jsonb_agg(i.after_student_data order by i.created_at),'[]'::jsonb),
        count(*) filter(where i.student_created)::integer,
        count(*) filter(where not i.student_created)::integer,
        count(*) filter(where i.link_created)::integer,
        count(*) filter(where i.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO')::integer
      into v_students,v_created,v_updated,v_linked,v_review
      from public.operational_year_roster_reconcile_items i where i.batch_id=v_existing.batch_id;
      v_pending:=0;
    end if;
    return jsonb_build_object('status','already_reconciled','batch_id',v_existing.batch_id,
      'students_created',v_created,'students_updated',v_updated,'identities_linked',v_linked,
      'verificar_aluno',v_review,'pending_review_count',v_pending,'students',v_students);
  end if;
  if exists(select 1 from public.operational_academic_years
    where school_year=v_year and status in ('active','closed')) then
    raise exception 'O ano lectivo % está activo ou concluído. Utilize primeiro a reabertura administrativa.',v_year;
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_student:=coalesce(v_item->'student','{}'::jsonb);
    v_student_id:=nullif(trim(v_student->>'id'),'');
    if v_student_id is null then raise exception 'Existe um aluno sem ID operacional na pré-visualização.'; end if;
    if v_student_id=any(v_seen_ids) then raise exception 'O mesmo ID operacional aparece mais de uma vez no lote: %.',v_student_id; end if;
    v_seen_ids:=array_append(v_seen_ids,v_student_id);
  end loop;

  insert into public.operational_year_roster_reconcile_batches(
    batch_id,school_year,previous_school_year,fingerprint,payload,
    operational_year_created,operational_year_before,created_by,partial_parent
  ) values(v_batch,v_year,v_prior,v_fingerprint,
    p_payload||jsonb_build_object('partial_parent',true,'partial_child_batch_ids','[]'::jsonb),
    false,null,auth.uid(),true);

  for v_item,v_index in
    select value,ordinality from jsonb_array_elements(v_items) with ordinality
  loop
    v_student:=coalesce(v_item->'student','{}'::jsonb);
    v_student_id:=v_student->>'id';
    v_child_id:=left(v_batch||'__item_'||lpad(v_index::text,5,'0'),240);
    v_child_fingerprint:=v_fingerprint||'_item_'||v_index::text;
    v_child_payload:=jsonb_set(
      jsonb_set(
        jsonb_set(p_payload,'{batch_id}',to_jsonb(v_child_id),true),
        '{fingerprint}',to_jsonb(v_child_fingerprint),true
      ),
      '{students}',jsonb_build_array(v_item),true
    );
    v_child_payload:=jsonb_set(v_child_payload,'{partial_child_of}',to_jsonb(v_batch),true);
    begin
      if coalesce(v_item->>'match_status','')='manual_review' then
        if coalesce(v_item->>'admin_review_reason','') like 'IDENTITY_REVIEW_REQUIRED:%' then
          raise exception using errcode='P0001',
            message=coalesce(v_item->>'admin_review_reason','IDENTITY_REVIEW_REQUIRED: Identidade ambígua.');
        else
          raise exception using errcode='P0001',
            message=coalesce(v_item->>'admin_review_reason','ROSTER_REVIEW_REQUIRED: Associação insegura.');
        end if;
      end if;
      v_result:=public.sge_reconcile_operational_year_roster_single_student(v_child_payload);
      update public.operational_year_roster_reconcile_batches
       set partial_child_of=v_batch
       where batch_id=v_child_id;
      update public.operational_year_roster_reconcile_batches
       set payload=jsonb_set(payload,'{partial_child_batch_ids}',
         coalesce(payload->'partial_child_batch_ids','[]'::jsonb)||jsonb_build_array(v_child_id),true)
       where batch_id=v_batch;
      v_child_ids:=v_child_ids||jsonb_build_array(v_child_id);
      v_students:=v_students||coalesce(v_result->'students','[]'::jsonb);
      v_created:=v_created+coalesce((v_result->>'students_created')::integer,0);
      v_updated:=v_updated+coalesce((v_result->>'students_updated')::integer,0);
      v_linked:=v_linked+coalesce((v_result->>'identities_linked')::integer,0);
      v_review:=v_review+coalesce((v_result->>'verificar_aluno')::integer,0);
    exception when others then
      get stacked diagnostics v_sqlstate=returned_sqlstate,v_message=message_text;
      v_name:=coalesce(nullif(trim(v_student->>'nome'),''),'Aluno sem nome');
      v_class:=coalesce(nullif(trim(v_student->>'classe'),''),'');
      v_group:=coalesce(nullif(trim(v_student->>'turma'),''),'');
      v_file:=nullif(v_item->'source'->>'file','');
      insert into public.operational_year_roster_reconcile_pending_reviews(
        batch_id,school_year,student_id,student_name,class_code,group_name,file_name,
        reasons,candidates,item,error_code,error_message
      ) values(
        v_batch,v_year,v_student_id,v_name,v_class,v_group,v_file,
        jsonb_build_array(jsonb_build_object('code','roster_item_requires_review','message',v_message,'sqlstate',v_sqlstate)),
        coalesce(v_item->'source'->'match_candidates',v_item->'candidates','[]'::jsonb),
        v_item,v_sqlstate,v_message
      ) returning review_id into v_pending_id;
      insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
      values('operational_roster_reconcile_review',v_pending_id::text,'created',
        jsonb_build_object('batch_id',v_batch,'student_id',v_student_id,'school_year',v_year,
          'class_code',v_class,'group_name',v_group,'error_code',v_sqlstate),
        'Registo colocado em revisão administrativa na reconciliação nominal.',auth.uid());
      v_pending:=v_pending+1;
    end;
  end loop;

  return jsonb_build_object('status','committed','batch_id',v_batch,'school_year',v_year,
    'students_created',v_created,'students_updated',v_updated,'identities_linked',v_linked,
    'verificar_aluno',v_review,'pending_review_count',v_pending,'students',v_students);
end;
$function$;

CREATE OR REPLACE FUNCTION public.sge_reconcile_operational_year_roster_single_student(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_year text:=trim(coalesce(p_payload->>'school_year',''));
  v_prior text;
  v_batch text:=trim(coalesce(p_payload->>'batch_id',''));
  v_fingerprint text:=trim(coalesce(p_payload->>'fingerprint',''));
  v_items jsonb:=coalesce(p_payload->'students','[]'::jsonb);
  v_item jsonb;
  v_student jsonb;
  v_source jsonb;
  v_student_id text;
  v_previous_id text;
  v_current_id text;
  v_previous_data jsonb;
  v_current_data jsonb;
  v_before_data jsonb;
  v_after_data jsonb;
  v_academic_id uuid;
  v_identity_created boolean;
  v_link public.academic_history_student_links%rowtype;
  v_link_created boolean;
  v_previous_link_id uuid;
  v_previous_link_created boolean:=false;
  v_enrollment public.academic_history_enrollments%rowtype;
  v_previous_enrollment public.academic_history_enrollments%rowtype;
  v_next_class text;
  v_transition_review_confirmed boolean:=false;
  v_before_enrollment jsonb;
  v_after_enrollment jsonb;
  v_enrollment_created boolean;
  v_curriculum_id uuid;
  v_learning_path text;
  v_language text;
  v_attempt integer;
  v_operational_year public.operational_academic_years%rowtype;
  v_operational_year_created boolean:=false;
  v_operational_year_before jsonb;
  v_created integer:=0;
  v_updated integer:=0;
  v_linked integer:=0;
  v_review integer:=0;
  v_return_students jsonb:='[]'::jsonb;
  v_name text;
  v_process text;
  v_process_normalized text;
  v_identity_count integer;
  v_academic_master text;
  v_birth date;
  v_sex text;
  v_master text;
  v_seen_ids text[]:='{}';
begin
  if not private.can_manage_operational_year_import() then
    raise exception 'Apenas o administrador activo pode reconciliar listas nominais.';
  end if;
  if p_payload->>'mode' is distinct from 'roster_reconcile' then
    raise exception 'Modo de importação inválido para reconciliação nominal.';
  end if;
  if v_year !~ '^[0-9]{4}/[0-9]{4}$' then raise exception 'Ano lectivo inválido.'; end if;
  if v_batch='' or v_fingerprint='' then raise exception 'Lote e impressão digital são obrigatórios.'; end if;
  if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items)=0 then
    raise exception 'A reconciliação não contém alunos.';
  end if;
  v_prior:=(substring(v_year from '^([0-9]{4})/')::integer-1)::text||'/'||substring(v_year from '^([0-9]{4})/');
  if nullif(trim(coalesce(p_payload->>'previous_school_year','')),'') is distinct from v_prior then
    raise exception 'O ano anterior indicado no payload não corresponde ao ano imediatamente anterior (%).',v_prior;
  end if;
  if v_year<>'2024/2025' and not exists(
    select 1 from public.operational_academic_years y
    where y.school_year=v_prior and y.status<>'rolled_back'
  ) then
    raise exception 'O ano operacional imediatamente anterior (%) não está importado. Não são permitidas associações a outros anos.',v_prior;
  end if;
  if v_year='2024/2025' and exists(
    select 1 from public.operational_academic_years y where y.status<>'rolled_back' and y.school_year<>v_year
  ) then
    raise exception '2024/2025 só pode ser reconciliado como primeiro ano operacional.';
  end if;
  if exists(select 1 from public.operational_year_roster_reconcile_batches b
    where b.school_year=v_year and b.fingerprint=v_fingerprint and b.status='committed') then
    select batch_id into v_batch from public.operational_year_roster_reconcile_batches
     where school_year=v_year and fingerprint=v_fingerprint and status='committed' limit 1;
    select coalesce(jsonb_agg(i.after_student_data order by i.created_at),'[]'::jsonb),
           count(*) filter(where i.student_created)::integer,
           count(*) filter(where not i.student_created)::integer,
           count(*) filter(where i.link_created)::integer,
           count(*) filter(where i.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO')::integer
      into v_return_students,v_created,v_updated,v_linked,v_review
      from public.operational_year_roster_reconcile_items i where i.batch_id=v_batch;
    return jsonb_build_object('status','already_reconciled','batch_id',v_batch,
      'students_created',v_created,'students_updated',v_updated,'identities_linked',v_linked,
      'verificar_aluno',v_review,'students',v_return_students);
  end if;
  if exists(select 1 from public.operational_year_roster_reconcile_batches b where b.batch_id=v_batch) then
    raise exception 'O identificador do lote já foi utilizado.';
  end if;

  perform pg_advisory_xact_lock(hashtext('operational-roster-reconcile:'||v_year));
  if exists(select 1 from public.operational_year_roster_reconcile_batches b
    where b.school_year=v_year and b.fingerprint=v_fingerprint and b.status='committed') then
    select batch_id into v_batch from public.operational_year_roster_reconcile_batches
     where school_year=v_year and fingerprint=v_fingerprint and status='committed' limit 1;
    select coalesce(jsonb_agg(i.after_student_data order by i.created_at),'[]'::jsonb),
           count(*) filter(where i.student_created)::integer,
           count(*) filter(where not i.student_created)::integer,
           count(*) filter(where i.link_created)::integer,
           count(*) filter(where i.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO')::integer
      into v_return_students,v_created,v_updated,v_linked,v_review
      from public.operational_year_roster_reconcile_items i where i.batch_id=v_batch;
    return jsonb_build_object('status','already_reconciled','batch_id',v_batch,
      'students_created',v_created,'students_updated',v_updated,'identities_linked',v_linked,
      'verificar_aluno',v_review,'students',v_return_students);
  end if;
  if exists(select 1 from public.operational_year_roster_reconcile_batches b where b.batch_id=v_batch) then
    raise exception 'O identificador do lote já foi utilizado.';
  end if;
  select * into v_operational_year from public.operational_academic_years where school_year=v_year for update;
  if found then
    if v_operational_year.status in ('active','closed') then
      raise exception 'O ano lectivo % está activo ou concluído. Para corrigir listas nominais, utilize primeiro a reabertura administrativa do ano.',v_year;
    end if;
    v_operational_year_before:=to_jsonb(v_operational_year);
  else
    v_operational_year_created:=true;
  end if;

  insert into public.operational_year_roster_reconcile_batches(
    batch_id,school_year,previous_school_year,fingerprint,payload,
    operational_year_created,operational_year_before,created_by
  ) values(v_batch,v_year,v_prior,v_fingerprint,p_payload,
    v_operational_year_created,v_operational_year_before,auth.uid());

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_student:=coalesce(v_item->'student','{}'::jsonb);
    v_source:=coalesce(v_item->'source','{}'::jsonb);
    v_student_id:=nullif(trim(v_student->>'id'),'');
    v_previous_id:=nullif(trim(v_item->>'matched_previous_student_id'),'');
    v_current_id:=nullif(trim(v_item->>'existing_current_student_id'),'');
    v_name:=nullif(trim(v_student->>'nome'),'');
    v_process:=nullif(trim(v_student->>'processo'),'');
    v_sex:=nullif(trim(v_student->>'sexo'),'');
    v_master:=nullif(trim(v_student->>'masterId'),'');
    if v_name is null then raise exception 'Existe um aluno sem nome na pré-visualização.'; end if;
    if v_student->>'anoLectivo' is distinct from v_year then raise exception 'O aluno % não pertence ao ano seleccionado.',v_name; end if;
    if nullif(trim(v_student->>'classe'),'') is null or nullif(trim(v_student->>'turma'),'') is null then
      raise exception 'Classe e turma são obrigatórias para %.',v_name;
    end if;
    if v_student_id is null then raise exception 'ID operacional em falta para %.',v_name; end if;
    if v_student_id=any(v_seen_ids) then raise exception 'O mesmo ID operacional aparece mais de uma vez no lote: %.',v_student_id; end if;
    v_seen_ids:=array_append(v_seen_ids,v_student_id);

    v_previous_data:=null;
    v_current_data:=null;
    v_previous_link_id:=null;
    v_previous_link_created:=false;
    if v_previous_id is not null then
      if v_year='2024/2025' then raise exception 'O primeiro ano operacional não pode associar alunos a anos anteriores.'; end if;
      select data into v_previous_data from public.alunos
       where id=v_previous_id and data->>'anoLectivo'=v_prior for update;
      if not found then raise exception 'O candidato % não pertence ao ano imediatamente anterior (%).',v_previous_id,v_prior; end if;
      -- A compatibilidade da classe é validada também no servidor; a pré-visualização
      -- do browser não pode ser a única barreira contra associações indevidas.
      if not (
        (regexp_replace(upper(coalesce(v_student->>'classe','')) ,'[[:space:]]','','g')='7'
          and regexp_replace(upper(coalesce(v_previous_data->>'classe','')) ,'[[:space:]]','','g')='7')
        or (regexp_replace(upper(coalesce(v_student->>'classe','')) ,'[[:space:]]','','g')='8'
          and regexp_replace(upper(coalesce(v_previous_data->>'classe','')) ,'[[:space:]]','','g') in ('7','8'))
        or (regexp_replace(upper(coalesce(v_student->>'classe','')) ,'[[:space:]]','','g')='9'
          and regexp_replace(upper(coalesce(v_previous_data->>'classe','')) ,'[[:space:]]','','g') in ('8','9'))
        or (regexp_replace(upper(coalesce(v_student->>'classe','')) ,'[[:space:]]','','g')='EJA1'
          and regexp_replace(upper(coalesce(v_previous_data->>'classe','')) ,'[[:space:]]','','g')='EJA1')
        or (regexp_replace(upper(coalesce(v_student->>'classe','')) ,'[[:space:]]','','g')='EJA2'
          and regexp_replace(upper(coalesce(v_previous_data->>'classe','')) ,'[[:space:]]','','g') in ('EJA1','EJA2'))
      ) then
        raise exception 'A classe do candidato do ano anterior não é compatível com a classe de destino. Revisão manual obrigatória.';
      end if;
      if v_master is not null
         and nullif(v_previous_data->>'masterId','') is not null
         and v_master<>v_previous_data->>'masterId' then
        raise exception 'O masterId do payload diverge do aluno do ano anterior. Revisão manual obrigatória.';
      end if;
    end if;
    if v_current_id is not null then
      if v_current_id<>v_student_id then raise exception 'O ID do aluno existente não coincide com o ID preservado no payload.'; end if;
      select data into v_current_data from public.alunos
       where id=v_current_id and data->>'anoLectivo'=v_year for update;
      if not found then raise exception 'O aluno existente % não pertence ao ano de destino (%).',v_current_id,v_year; end if;
      if v_previous_data is not null
         and nullif(v_current_data->>'masterId','') is not null
         and nullif(v_previous_data->>'masterId','') is not null
         and v_current_data->>'masterId'<>v_previous_data->>'masterId' then
        raise exception 'O ID actual e o candidato do ano anterior têm masterId diferentes. Revisão manual obrigatória.';
      end if;
    else
      select data into v_current_data from public.alunos where id=v_student_id for update;
      if found and v_current_data->>'anoLectivo' is distinct from v_year then
        raise exception 'O ID % já pertence a outro ano lectivo; não será reutilizado.',v_student_id;
      end if;
      if found and v_previous_data is not null
         and nullif(v_current_data->>'masterId','') is not null
         and nullif(v_previous_data->>'masterId','') is not null
         and v_current_data->>'masterId'<>v_previous_data->>'masterId' then
        raise exception 'O ID actual e o candidato do ano anterior têm masterId diferentes. Revisão manual obrigatória.';
      end if;
    end if;

    v_academic_id:=null;
    v_identity_created:=false;
    if v_previous_id is not null then
      select l.academic_student_id into v_academic_id
       from public.academic_history_student_links l
       where l.current_student_id=v_previous_id and l.current_school_year=v_prior;
      if v_academic_id is null and nullif(v_previous_data->>'masterId','') is not null then
        select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
        from public.academic_history_students s
        where s.identity_data->>'masterId'=v_previous_data->>'masterId';
        if v_identity_count>1 then
          raise exception 'O masterId do aluno % está associado a várias identidades históricas. Revisão manual obrigatória.',v_previous_id;
        end if;
      end if;
      if v_academic_id is null then
        v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_previous_data->>'processo','')),'[^a-z0-9]','','g'),'');
        if v_process_normalized is not null then
          select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
          from public.academic_history_students s
          where s.process_number_normalized=v_process_normalized;
          if v_identity_count>1 then
            raise exception 'O número de processo do aluno % está associado a várias identidades históricas.',v_previous_id;
          end if;
        end if;
      end if;
      if v_academic_id is null then
        insert into public.academic_history_students(
          process_number,process_number_normalized,full_name,full_name_normalized,birth_date,sex,identity_data,created_by
        ) values(
          nullif(v_previous_data->>'processo',''),
          nullif(regexp_replace(lower(coalesce(v_previous_data->>'processo','')),'[^a-z0-9]','','g'),''),
          coalesce(nullif(v_previous_data->>'nome',''),v_name),
          regexp_replace(lower(trim(coalesce(nullif(v_previous_data->>'nome',''),v_name))),'[^a-z0-9]+',' ','g'),
          nullif(v_previous_data->>'dnasc','')::date,
          nullif(v_previous_data->>'sexo',''),
          jsonb_build_object('masterId',v_previous_data->>'masterId','legacy_student_id',v_previous_id),
          auth.uid()
        ) returning id into v_academic_id;
        v_identity_created:=true;
      end if;
      insert into public.academic_history_student_links(
        academic_student_id,current_student_id,current_school_year,linked_by,link_method
      ) values(v_academic_id,v_previous_id,v_prior,auth.uid(),'migration')
      on conflict(current_student_id,current_school_year) do nothing
      returning id into v_previous_link_id;
      v_previous_link_created:=v_previous_link_id is not null;
      if v_previous_link_id is null then
        select * into v_link from public.academic_history_student_links l
         where l.current_student_id=v_previous_id and l.current_school_year=v_prior;
        if not found or v_link.academic_student_id<>v_academic_id then
          raise exception 'Conflito de identidade no vínculo do ano anterior para %.',v_previous_id;
        end if;
        v_previous_link_id:=v_link.id;
      end if;
    elsif v_current_data is not null then
      select l.academic_student_id into v_academic_id from public.academic_history_student_links l
       where l.current_student_id=v_student_id and l.current_school_year=v_year;
    end if;

    -- Um registo já existente no ano de destino pode ainda não ter link central.
    -- Recuperar a identidade por masterId/processo antes de considerar criar uma nova.
    if v_academic_id is null and v_current_data is not null then
      v_master:=coalesce(v_master,nullif(v_current_data->>'masterId',''));
      if v_master is not null then
        select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
          from public.academic_history_students s
         where s.identity_data->>'masterId'=v_master;
        if v_identity_count>1 then
          raise exception 'O masterId do aluno actual % está associado a várias identidades históricas.',v_student_id;
        end if;
      end if;
      if v_academic_id is null then
        v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_process,'')),'[^a-z0-9]','','g'),'');
        if v_process_normalized is not null then
          select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
            from public.academic_history_students s
           where s.process_number_normalized=v_process_normalized;
          if v_identity_count>1 then
            raise exception 'O número de processo do aluno actual % está associado a várias identidades históricas.',v_student_id;
          end if;
        end if;
      end if;
    end if;

    if v_academic_id is null then
      v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_process,'')),'[^a-z0-9]','','g'),'');
      if v_process_normalized is not null and exists(
        select 1 from public.academic_history_students s where s.process_number_normalized=v_process_normalized
      ) then
        raise exception 'O número de processo de % já existe no Histórico Escolar. Confirme a associação com o ano anterior antes de criar outra identidade.',v_name;
      end if;
      insert into public.academic_history_students(
        process_number,process_number_normalized,full_name,full_name_normalized,birth_date,sex,identity_data,created_by
      ) values(
        v_process,
        nullif(regexp_replace(lower(coalesce(v_process,'')),'[^a-z0-9]','','g'),''),
        v_name,regexp_replace(lower(trim(v_name)),'[^a-z0-9]+',' ','g'),
        nullif(v_student->>'dnasc','')::date,v_sex,
        jsonb_build_object('masterId',v_master,'source','roster_reconcile'),auth.uid()
      ) returning id into v_academic_id;
      v_identity_created:=true;
    end if;

    if v_current_data is not null then
      select * into v_link from public.academic_history_student_links l
       where l.current_student_id=v_student_id and l.current_school_year=v_year;
      if found and v_link.academic_student_id<>v_academic_id then
        raise exception 'O aluno % já está ligado a outra identidade histórica. Revisão manual obrigatória.',v_name;
      end if;
    end if;

    select s.identity_data->>'masterId' into v_academic_master
      from public.academic_history_students s where s.id=v_academic_id;
    if v_master is not null and v_academic_master is not null and v_master<>v_academic_master then
      raise exception 'O masterId do payload diverge da identidade histórica central. Revisão manual obrigatória.';
    end if;
    v_master:=coalesce(v_master,
      case when v_previous_data is not null then nullif(v_previous_data->>'masterId','') end,
      case when v_current_data is not null then nullif(v_current_data->>'masterId','') end,
      v_academic_master,v_academic_id::text);

    -- A confirmação administrativa anterior só é reutilizada quando está
    -- comprovada por um lote ainda comprometido para o mesmo aluno/identidade/ano.
    v_transition_review_confirmed:=coalesce(v_item->>'transition_review_approved','false')='true'
      or exists(
        select 1
          from public.operational_year_roster_reconcile_items ri
          join public.operational_year_roster_reconcile_batches rb on rb.batch_id=ri.batch_id
         where ri.student_id=v_student_id
           and ri.academic_student_id=v_academic_id
           and rb.school_year=v_year
           and rb.status='committed'
           and ri.after_student_data->>'academicRosterReview'='VERIFICAR ALUNO'
      );

    update public.academic_history_students
       set identity_data=coalesce(identity_data,'{}'::jsonb)||jsonb_build_object('masterId',v_master)
     where id=v_academic_id and nullif(identity_data->>'masterId','') is null;
    v_before_data:=v_current_data;
    v_after_data:=(coalesce(v_current_data,'{}'::jsonb)-'academicRosterReview')||jsonb_strip_nulls(jsonb_build_object(
      'id',v_student_id,'masterId',v_master,'nome',v_name,'processo',v_process,'sexo',v_sex,
      'dnasc',nullif(v_student->>'dnasc',''),'idadeFicheiro',nullif(v_student->>'idadeFicheiro','')::numeric,
      'classe',v_student->>'classe','turma',v_student->>'turma','periodo',v_student->>'periodo',
      'lingua',v_student->>'lingua','anoLectivo',v_year,'matricula',v_student->>'matricula',
      'vez',v_student->>'vez','academicRosterReview',case when v_transition_review_confirmed then 'VERIFICAR ALUNO' else null end,
      '_operationalImport',v_student->'_operationalImport'
    ));
    if v_current_data is null then
      insert into public.alunos(id,data) values(v_student_id,v_after_data);
      v_created:=v_created+1;
    else
      update public.alunos set data=v_after_data where id=v_student_id;
      v_updated:=v_updated+1;
    end if;

    select * into v_link from public.academic_history_student_links l
     where l.current_student_id=v_student_id and l.current_school_year=v_year;
    v_link_created:=false;
    if found then
      if v_link.academic_student_id<>v_academic_id then
        raise exception 'Conflito de identidade histórica para o aluno %.',v_name;
      end if;
    else
      insert into public.academic_history_student_links(
        academic_student_id,current_student_id,current_school_year,linked_by,link_method
      ) values(v_academic_id,v_student_id,v_year,auth.uid(),
        case when v_previous_id is not null then 'reviewed_candidate' else 'manual' end)
      returning * into v_link;
      v_link_created:=true;
      v_linked:=v_linked+1;
    end if;

    v_learning_path:=case when v_student->>'classe' in ('EJA1','EJA2') then 'eja' else 'regular' end;
    select c.id into v_curriculum_id from public.academic_history_curricula c
     where c.class_code=v_student->>'classe' and c.learning_path=v_learning_path and c.is_active
       and (c.valid_from_school_year is null or c.valid_from_school_year<=v_year)
       and (c.valid_to_school_year is null or c.valid_to_school_year>=v_year)
     order by c.created_at desc limit 1;
    if v_curriculum_id is null then raise exception 'Currículo activo não encontrado para a classe %.',v_student->>'classe'; end if;

    v_language:=case lower(coalesce(v_student->>'lingua',''))
      when 'francês' then 'frances' when 'frances' then 'frances'
      when 'inglês' then 'ingles' when 'ingles' then 'ingles' else null end;
    v_attempt:=greatest(1,coalesce(nullif(regexp_replace(coalesce(v_student->>'vez',''),'[^0-9]','','g'),'')::integer,1));
    select * into v_enrollment from public.academic_history_enrollments e
     where e.academic_student_id=v_academic_id and e.school_year=v_year and e.class_code=v_student->>'classe'
     for update;
    v_before_enrollment:=null;
    v_enrollment_created:=false;
    if found then
      v_before_enrollment:=to_jsonb(v_enrollment);
      update public.academic_history_enrollments
       set curriculum_id=v_curriculum_id,group_name=v_student->>'turma',
           order_number=nullif(v_source->>'order_number',''),
           order_number_source='import',shift=nullif(v_student->>'periodo',''),
           foreign_language=v_language,updated_at=now()
       where id=v_enrollment.id returning * into v_enrollment;
      if v_previous_id is not null then
        select * into v_previous_enrollment from public.academic_history_enrollments e
         where e.academic_student_id=v_academic_id and e.school_year=v_prior
         order by e.attempt_number desc,e.updated_at desc limit 1;
        v_next_class:=case v_previous_enrollment.class_code
          when '7' then '8' when '8' then '9' when 'EJA1' then 'EJA2' else null end;
        if found and v_previous_enrollment.final_status='reprovado'
           and v_student->>'classe'=v_next_class
           and coalesce(v_enrollment.final_observation,'') not ilike '%VERIFICAR ALUNO%' then
          update public.academic_history_enrollments
           set final_status='por_apurar',
               final_observation=concat_ws(' · ',nullif(trim(final_observation),''),'VERIFICAR ALUNO'),
               updated_at=now()
           where id=v_enrollment.id returning * into v_enrollment;
          update public.alunos
           set data=jsonb_set(coalesce(data,'{}'::jsonb),'{academicRosterReview}','"VERIFICAR ALUNO"'::jsonb,true)
           where id=v_student_id;
        elsif found and v_previous_enrollment.final_status='reprovado'
           and v_student->>'classe'=v_previous_enrollment.class_code
           and v_enrollment.attempt_number<v_previous_enrollment.attempt_number+1 then
          update public.academic_history_enrollments
           set attempt_number=v_previous_enrollment.attempt_number+1,updated_at=now()
           where id=v_enrollment.id returning * into v_enrollment;
        end if;
      end if;
    else
      if v_previous_id is not null then
        select e.attempt_number into v_attempt from public.academic_history_enrollments e
         where e.academic_student_id=v_academic_id and e.school_year=v_prior
           and e.class_code=v_student->>'classe' and e.final_status='reprovado'
         order by e.attempt_number desc limit 1;
        if found then v_attempt:=v_attempt+1; else
          v_attempt:=greatest(1,coalesce(nullif(regexp_replace(coalesce(v_student->>'vez',''),'[^0-9]','','g'),'')::integer,1));
        end if;
      end if;
      insert into public.academic_history_enrollments(
        academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,order_number_source,
        shift,learning_path,foreign_language,attempt_number,final_status,source_file_name,source_sheet,source_row,
        source_record_key,created_by
      ) values(
        v_academic_id,v_curriculum_id,v_year,v_student->>'classe',v_student->>'turma',
        nullif(v_source->>'order_number',''),'import',nullif(v_student->>'periodo',''),
        v_learning_path,v_language,v_attempt,'por_apurar',nullif(v_source->>'file',''),
        nullif(v_source->>'sheet',''),nullif(v_source->>'row','')::integer,
        v_batch||':'||v_student_id,auth.uid()
      ) returning * into v_enrollment;
      v_enrollment_created:=true;
    end if;

    -- A reprovação na classe imediatamente anterior nunca deve resultar numa progressão silenciosa.
    -- Esta validação também cobre matrículas novas, não apenas matrículas já existentes no destino.
    if v_previous_id is not null then
      select * into v_previous_enrollment from public.academic_history_enrollments e
       where e.academic_student_id=v_academic_id and e.school_year=v_prior
       order by e.attempt_number desc,e.updated_at desc limit 1;
      if found then
        v_next_class:=case v_previous_enrollment.class_code
          when '7' then '8' when '8' then '9' when 'EJA1' then 'EJA2' else null end;
        if v_previous_enrollment.final_status='reprovado'
           and v_student->>'classe'=v_next_class
           and not v_transition_review_confirmed then
          raise exception 'A progressão de aluno reprovado exige confirmação administrativa explícita antes da reconciliação.';
        end if;
        if v_previous_enrollment.final_status='reprovado'
           and v_student->>'classe'=v_next_class
           and coalesce(v_enrollment.final_observation,'') not ilike '%VERIFICAR ALUNO%' then
          update public.academic_history_enrollments
           set final_status='por_apurar',
               final_observation=concat_ws(' · ',nullif(trim(final_observation),''),'VERIFICAR ALUNO'),
               updated_at=now()
           where id=v_enrollment.id returning * into v_enrollment;
          update public.alunos
           set data=jsonb_set(coalesce(data,'{}'::jsonb),'{academicRosterReview}','"VERIFICAR ALUNO"'::jsonb,true)
           where id=v_student_id;
        end if;
      end if;
    end if;
    v_after_enrollment:=to_jsonb(v_enrollment);
    select data into v_after_data from public.alunos where id=v_student_id;

    insert into public.operational_year_roster_reconcile_items(
      batch_id,student_id,student_created,before_student_data,after_student_data,
      academic_student_id,identity_created,link_id,link_created,previous_link_id,previous_link_created,
      enrollment_id,enrollment_created,before_enrollment,after_enrollment
    ) values(v_batch,v_student_id,v_current_data is null,v_before_data,v_after_data,
      v_academic_id,v_identity_created,v_link.id,v_link_created,v_previous_link_id,v_previous_link_created,
      v_enrollment.id,v_enrollment_created,v_before_enrollment,v_after_enrollment);

    insert into public.academic_history_audit_log(
      entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values('operational_roster_reconcile',v_student_id,
      case when v_current_data is null then 'created' else 'updated' end,
      v_before_data,v_after_data,'Reconciliação nominal do ano lectivo '||v_year,auth.uid());

    if coalesce(v_item->>'requires_transition_review','false')='true'
       or coalesce(v_enrollment.final_observation,'') ilike '%VERIFICAR ALUNO%' then
      v_review:=v_review+1;
    end if;
    v_return_students:=v_return_students||jsonb_build_array(v_after_data);
  end loop;

  if v_operational_year_created then
    insert into public.operational_academic_years(
      school_year,status,is_first_operational_year,source_fingerprint,imported_by,last_import_batch_id,last_roster_reconcile_batch_id
    ) values(v_year,'imported',v_year='2024/2025',v_fingerprint,auth.uid(),null,v_batch);
  elsif v_operational_year.status='rolled_back' then
    update public.operational_academic_years
       set status='imported',is_first_operational_year=(v_year='2024/2025'),
           source_fingerprint=v_fingerprint,last_roster_reconcile_batch_id=v_batch
     where school_year=v_year;
  else
    update public.operational_academic_years
       set last_roster_reconcile_batch_id=v_batch
     where school_year=v_year;
  end if;

  return jsonb_build_object('status','committed','batch_id',v_batch,'school_year',v_year,
    'students_created',v_created,'students_updated',v_updated,'identities_linked',v_linked,
    'verificar_aluno',v_review,'students',v_return_students);
end;
$function$;
