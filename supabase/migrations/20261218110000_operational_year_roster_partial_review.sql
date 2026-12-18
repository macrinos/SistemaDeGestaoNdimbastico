-- Importação parcial da reconciliação nominal com fila própria de revisão.
-- Cada aluno seguro é reconciliado num sublote independente; falhas individuais
-- são isoladas e persistidas sem abortar os restantes alunos.

alter table public.operational_year_roster_reconcile_batches
  add column if not exists partial_parent boolean not null default false;
alter table public.operational_year_roster_reconcile_batches
  add column if not exists partial_child_of text;
create index if not exists operational_year_roster_partial_child_idx
  on public.operational_year_roster_reconcile_batches(partial_child_of)
  where partial_child_of is not null;

create table if not exists public.operational_year_roster_reconcile_pending_reviews (
  review_id uuid primary key default gen_random_uuid(),
  batch_id text not null references public.operational_year_roster_reconcile_batches(batch_id) on delete restrict,
  school_year text not null,
  student_id text not null,
  student_name text not null,
  class_code text not null,
  group_name text not null,
  file_name text,
  reasons jsonb not null default '[]'::jsonb,
  candidates jsonb not null default '[]'::jsonb,
  item jsonb not null,
  status text not null default 'pending'
    check(status in ('pending','resolved','cancelled','rolled_back')),
  error_code text,
  error_message text,
  resolved_child_batch_id text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(batch_id,student_id)
);
create index if not exists operational_year_roster_pending_batch_idx
  on public.operational_year_roster_reconcile_pending_reviews(batch_id,status,created_at);
alter table public.operational_year_roster_reconcile_pending_reviews enable row level security;
revoke all on table public.operational_year_roster_reconcile_pending_reviews from public,anon,authenticated;
grant select on table public.operational_year_roster_reconcile_pending_reviews to authenticated;
drop policy if exists operational_year_roster_pending_admin_read on public.operational_year_roster_reconcile_pending_reviews;
create policy operational_year_roster_pending_admin_read
  on public.operational_year_roster_reconcile_pending_reviews
  for select to authenticated using (private.can_manage_operational_year_import());

alter function public.sge_reconcile_operational_year_roster(jsonb)
  rename to sge_reconcile_operational_year_roster_single_student;
alter function public.sge_rollback_operational_year_roster_reconcile(text)
  rename to sge_rollback_operational_year_roster_reconcile_single_batch;

-- A sublote mantém exactamente a validação SQL original por aluno.
-- Apenas o administrador pode chamar os wrappers públicos; as funções internas
-- ficam inacessíveis directamente ao cliente.
revoke all on function public.sge_reconcile_operational_year_roster_single_student(jsonb) from public,anon,authenticated;
revoke all on function public.sge_rollback_operational_year_roster_reconcile_single_batch(text) from public,anon,authenticated;

create or replace function public.sge_reconcile_operational_year_roster(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path=''
as $$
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
$$;

create or replace function public.sge_resolve_operational_year_roster_review(
  p_batch_id text,p_review_id uuid,p_resolution jsonb
) returns jsonb
language plpgsql security definer set search_path=''
as $$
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
$$;

create or replace function public.sge_rollback_operational_year_roster_reconcile(p_batch_id text)
returns jsonb
language plpgsql security definer set search_path=''
as $$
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
$$;

revoke all on function public.sge_reconcile_operational_year_roster(jsonb) from public,anon;
revoke all on function public.sge_resolve_operational_year_roster_review(text,uuid,jsonb) from public,anon;
revoke all on function public.sge_rollback_operational_year_roster_reconcile(text) from public,anon;
grant execute on function public.sge_reconcile_operational_year_roster(jsonb) to authenticated;
grant execute on function public.sge_resolve_operational_year_roster_review(text,uuid,jsonb) to authenticated;
grant execute on function public.sge_rollback_operational_year_roster_reconcile(text) to authenticated;
