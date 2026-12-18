-- Correcção auditada da situação final histórica, sujeita a ratificação do Conselho.
-- Mantém a situação proposta em change set versionado e só a aplica após a pré-visualização administrativa.

create or replace function public.preview_academic_history_final_status_correction(
  p_enrollment_id uuid,p_final_status text,p_reason text,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_enrollment public.academic_history_enrollments%rowtype;
  v_existing public.academic_history_change_sets%rowtype;
  v_change_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_later_count integer:=0;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode preparar correcções da situação final.';
  end if;
  if p_final_status is null or p_final_status not in ('aprovado','reprovado','recurso','transferido','desistente','anulado','por_apurar') then
    raise exception 'Situação final inválida.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'A fundamentação é obrigatória e deve ter pelo menos 10 caracteres.';
  end if;
  if nullif(trim(p_idempotency_key),'') is null or length(trim(p_idempotency_key))>160 then
    raise exception 'Chave de idempotência inválida.';
  end if;
  select * into v_existing from public.academic_history_change_sets
   where idempotency_key=trim(p_idempotency_key) for update;
  if found then
    if v_existing.enrollment_id<>p_enrollment_id
       or v_existing.patch->'enrollment'->>'final_status'<>p_final_status
       or v_existing.reason<>trim(p_reason) then
      raise exception 'A chave de idempotência já foi utilizada noutra correcção.';
    end if;
    return jsonb_build_object('change_set_id',v_existing.id,'status',v_existing.status,
      'version',v_existing.version,'school_year',v_existing.school_year,'impact',v_existing.impact,
      'requires_council_review',true,'idempotent',true);
  end if;
  select * into v_enrollment from public.academic_history_enrollments
   where id=p_enrollment_id for update;
  if not found then raise exception 'Matrícula histórica não encontrada.'; end if;
  if v_enrollment.final_status is not distinct from p_final_status then
    raise exception 'A situação final proposta é igual à situação actualmente registada.';
  end if;
  v_before:=to_jsonb(v_enrollment);
  v_after:=v_before||jsonb_build_object('final_status',p_final_status);
  insert into public.academic_history_change_sets(
    enrollment_id,school_year,reason,idempotency_key,status,version,patch,impact,
    requires_council_review,council_review_status,created_by
  ) values(p_enrollment_id,v_enrollment.school_year,trim(p_reason),trim(p_idempotency_key),
    'previewed',1,jsonb_build_object('enrollment',jsonb_build_object('final_status',p_final_status)),
    '{}'::jsonb,true,'pending',auth.uid()) returning id into v_change_id;
  insert into public.academic_history_change_snapshots(
    change_set_id,target_type,target_id,before_data,after_data,before_hash,after_hash
  ) values(v_change_id,'enrollment',p_enrollment_id,v_before,v_after,md5(v_before::text),md5(v_after::text));
  insert into public.academic_history_change_items(
    change_set_id,target_type,target_id,field_name,before_value,after_value
  ) values(v_change_id,'enrollment',p_enrollment_id,'final_status',
    to_jsonb(v_enrollment.final_status),to_jsonb(p_final_status));
  insert into public.academic_history_change_dependencies(
    change_set_id,enrollment_id,school_year,dependency_type,dependency_status,details
  ) values(v_change_id,p_enrollment_id,v_enrollment.school_year,'council_review','pending',
    jsonb_build_object('reason','Alteração da situação final exige ratificação formal do Conselho.'));
  insert into public.academic_history_change_dependencies(
    change_set_id,enrollment_id,school_year,dependency_type,dependency_status,details
  )
  select v_change_id,e.id,e.school_year,'later_enrollment','affected',
    jsonb_build_object('class_code',e.class_code,'reason','A situação final de um ano anterior foi proposta para correcção.')
    from public.academic_history_enrollments e
   where e.academic_student_id=v_enrollment.academic_student_id and e.id<>p_enrollment_id
     and substring(e.school_year from '^[0-9]{4}')::integer >
         substring(v_enrollment.school_year from '^[0-9]{4}')::integer;
  get diagnostics v_later_count=row_count;
  update public.academic_history_change_sets set impact=jsonb_build_object(
    'later_enrollments_affected',v_later_count,'requires_council_review',true,
    'proposed_final_status',p_final_status,'current_final_status',v_enrollment.final_status)
   where id=v_change_id;
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values('academic_history_final_status_correction',v_change_id::text,'created',
    jsonb_build_object('enrollment_id',p_enrollment_id,'final_status',v_enrollment.final_status),
    jsonb_build_object('enrollment_id',p_enrollment_id,'final_status',p_final_status,'status','previewed'),
    trim(p_reason),auth.uid());
  return jsonb_build_object('change_set_id',v_change_id,'status','previewed','version',1,
    'school_year',v_enrollment.school_year,'before',v_before,'proposed_final_status',p_final_status,
    'impact',jsonb_build_object('later_enrollments_affected',v_later_count,'requires_council_review',true),
    'idempotent',false);
end;
$$;

create or replace function public.apply_academic_history_final_status_correction(
  p_change_set_id uuid,p_expected_version integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_change public.academic_history_change_sets%rowtype;
  v_snapshot public.academic_history_change_snapshots%rowtype;
  v_current public.academic_history_enrollments%rowtype;
  v_final_status text;
  v_after jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode aplicar correcções da situação final.';
  end if;
  select * into v_change from public.academic_history_change_sets where id=p_change_set_id for update;
  if not found or v_change.status<>'previewed' or v_change.version<>p_expected_version
     or v_change.requires_council_review is not true
     or not coalesce((v_change.patch->'enrollment') ? 'final_status',false) then
    raise exception 'A pré-visualização da situação final está inválida, desactualizada ou já foi aplicada.';
  end if;
  v_final_status:=v_change.patch->'enrollment'->>'final_status';
  select * into v_snapshot from public.academic_history_change_snapshots
   where change_set_id=p_change_set_id and target_type='enrollment';
  if not found then raise exception 'Snapshot da matrícula histórica não encontrado.'; end if;
  select * into v_current from public.academic_history_enrollments where id=v_change.enrollment_id for update;
  if not found or to_jsonb(v_current) is distinct from v_snapshot.before_data then
    raise exception 'A matrícula foi alterada depois da pré-visualização. Faça nova análise.';
  end if;
  perform public.apply_academic_history_correction(p_change_set_id,p_expected_version);
  -- A situação oficial mantém-se inalterada enquanto aguarda ratificação do Conselho.
  -- A RPC genérica aplica apenas o change set e actualiza os snapshots de controlo.
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values('academic_history_final_status_correction',p_change_set_id::text,'updated',
    jsonb_build_object('final_status',v_snapshot.before_data->'final_status'),
    jsonb_build_object('proposed_final_status',v_final_status,'council_review_status','pending'),
    v_change.reason,auth.uid());
  return jsonb_build_object('change_set_id',p_change_set_id,'status','applied',
    'version',v_change.version+1,'final_status',v_final_status,
    'council_review_status','pending','impact',v_change.impact);
end;
$$;

create or replace function public.rollback_academic_history_final_status_correction(
  p_change_set_id uuid,p_expected_version integer,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_change public.academic_history_change_sets%rowtype;
  v_snapshot public.academic_history_change_snapshots%rowtype;
  v_previous_status text;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode reverter correcções da situação final.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'O motivo da reversão é obrigatório e deve ter pelo menos 10 caracteres.';
  end if;
  select * into v_change from public.academic_history_change_sets where id=p_change_set_id for update;
  if not found or not coalesce((v_change.patch->'enrollment') ? 'final_status',false) then
    raise exception 'Correcção da situação final não encontrada.';
  end if;
  select * into v_snapshot from public.academic_history_change_snapshots
   where change_set_id=p_change_set_id and target_type='enrollment';
  if not found then raise exception 'Snapshot da matrícula histórica não encontrado.'; end if;
  v_previous_status:=v_snapshot.before_data->>'final_status';
  perform public.rollback_academic_history_correction(p_change_set_id,p_expected_version,p_reason);
  update public.academic_history_enrollments set final_status=v_previous_status,updated_at=now()
   where id=v_change.enrollment_id;
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values('academic_history_final_status_correction',p_change_set_id::text,'updated',
    jsonb_build_object('final_status',v_snapshot.after_data->'final_status'),
    jsonb_build_object('final_status',v_previous_status,'status','rolled_back'),
    trim(p_reason),auth.uid());
  return jsonb_build_object('change_set_id',p_change_set_id,'status','rolled_back',
    'version',v_change.version+1,'final_status',v_previous_status);
end;
$$;

create or replace function private.apply_ratified_academic_history_final_status()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  v_enrollment public.academic_history_enrollments%rowtype;
  v_snapshot public.academic_history_change_snapshots%rowtype;
  v_final_status text;
  v_next_class text;
  v_next_year text;
  v_should_flag boolean:=false;
  v_link record;
  v_before jsonb;
  v_after jsonb;
  v_next_enrollment public.academic_history_enrollments%rowtype;
  v_next_before jsonb;
  v_next_after jsonb;
begin
  if old.council_review_status is distinct from 'ratified'
     and new.council_review_status='ratified'
     and coalesce((new.patch->'enrollment') ? 'final_status',false) then
    v_final_status:=new.patch->'enrollment'->>'final_status';
    select * into v_enrollment from public.academic_history_enrollments
     where id=new.enrollment_id for update;
    if not found then raise exception 'Matrícula histórica da proposta ratificada não encontrada.'; end if;

    update public.academic_history_enrollments
       set final_status=v_final_status,updated_at=now()
     where id=v_enrollment.id;

    select * into v_snapshot from public.academic_history_change_snapshots
     where change_set_id=new.id and target_type='enrollment' for update;
    select to_jsonb(e) into v_after from public.academic_history_enrollments e where e.id=v_enrollment.id;
    update public.academic_history_change_snapshots
       set after_data=v_after,after_hash=md5(v_after::text)
     where id=v_snapshot.id;

    v_next_class:=case v_enrollment.class_code
      when '7' then '8' when '8' then '9' when 'EJA1' then 'EJA2' else null end;
    v_next_year:=((substring(v_enrollment.school_year from '^[0-9]{4}')::integer+1)::text)
      ||'/'||((substring(v_enrollment.school_year from '^[0-9]{4}')::integer+2)::text);
    select exists(
      select 1 from public.academic_history_enrollments next_e
       where next_e.academic_student_id=v_enrollment.academic_student_id
         and next_e.school_year=v_next_year
         and next_e.class_code=v_next_class
    ) into v_should_flag;

    if v_final_status='reprovado' and v_should_flag then
      select * into v_next_enrollment
        from public.academic_history_enrollments
       where academic_student_id=v_enrollment.academic_student_id
         and school_year=v_next_year
         and class_code=v_next_class
       order by attempt_number desc,updated_at desc
       limit 1
       for update;
      if found then
        v_next_before:=to_jsonb(v_next_enrollment);
        update public.academic_history_enrollments
           set final_status='por_apurar',
               final_observation=case
                 when coalesce(final_observation,'') ilike '%VERIFICAR ALUNO%' then final_observation
                 else concat_ws(' · ',nullif(trim(final_observation),''),'VERIFICAR ALUNO')
               end,
               updated_at=now()
         where id=v_next_enrollment.id
         returning * into v_next_enrollment;
        v_next_after:=to_jsonb(v_next_enrollment);
        if v_next_after is distinct from v_next_before then
          insert into public.academic_history_audit_log(
            entity_type,entity_id,action,before_data,after_data,reason,actor_id
          ) values(
            'academic_history_enrollment_progression',v_next_enrollment.id::text,'updated',
            v_next_before,v_next_after,
            'Progressão colocada por apurar após ratificação da reprovação no ano anterior.',auth.uid()
          );
        end if;
      end if;
    end if;

    for v_link in
      select l.current_student_id,l.current_school_year,a.data
        from public.academic_history_student_links l
        join public.alunos a on a.id=l.current_student_id
       where l.academic_student_id=v_enrollment.academic_student_id
         and l.current_school_year=v_next_year
       for update of a
    loop
      v_before:=coalesce(v_link.data,'{}'::jsonb);
      if v_final_status='reprovado' and v_should_flag then
        v_after:=jsonb_set(v_before,'{academicRosterReview}','"VERIFICAR ALUNO"'::jsonb,true);
      else
        -- Não remover um alerta: pode ter sido criado por outra validação
        -- ou por uma reconciliação independente. A resolução é administrativa.
        v_after:=v_before;
      end if;
      if v_after is distinct from v_before then
        update public.alunos set data=v_after where id=v_link.current_student_id;
        insert into public.academic_history_audit_log(
          entity_type,entity_id,action,before_data,after_data,reason,actor_id
        ) values(
          'academic_history_final_status_alert',v_link.current_student_id,'updated',
          jsonb_build_object('school_year',v_link.current_school_year,'data',v_before),
          jsonb_build_object('school_year',v_link.current_school_year,'data',v_after),
          'Actualização do alerta de progressão após ratificação da situação final pelo Conselho.',auth.uid()
        );
      end if;
    end loop;

    insert into public.academic_history_audit_log(
      entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values(
      'academic_history_final_status_correction',new.id::text,'corrected',
      jsonb_build_object('final_status',v_enrollment.final_status,'council_review_status','pending'),
      jsonb_build_object('final_status',v_final_status,'council_review_status','ratified'),
      'Aplicação oficial após ratificação do Conselho.',auth.uid()
    );
  end if;
  return new;
end;
$$;

drop trigger if exists academic_history_apply_ratified_final_status
  on public.academic_history_change_sets;
create trigger academic_history_apply_ratified_final_status
after update of council_review_status on public.academic_history_change_sets
for each row execute function private.apply_ratified_academic_history_final_status();

revoke all on function private.apply_ratified_academic_history_final_status() from public,anon;

revoke all on function public.preview_academic_history_final_status_correction(uuid,text,text,text) from public,anon;
revoke all on function public.apply_academic_history_final_status_correction(uuid,integer) from public,anon;
revoke all on function public.rollback_academic_history_final_status_correction(uuid,integer,text) from public,anon;
grant execute on function public.preview_academic_history_final_status_correction(uuid,text,text,text) to authenticated;
grant execute on function public.apply_academic_history_final_status_correction(uuid,integer) to authenticated;
grant execute on function public.rollback_academic_history_final_status_correction(uuid,integer,text) to authenticated;
