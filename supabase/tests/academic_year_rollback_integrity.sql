-- Teste de integração da reversão experimental do Ano Lectivo.
-- Executar apenas numa sessão administrativa depois de aplicar a migração.
-- O teste cria dados temporários, valida a restauração e termina com ROLLBACK;
-- nenhuma alteração fica persistida na base de dados.

begin;

select set_config(
  'request.jwt.claim.sub',
  (select p.id::text from public.profiles p where p.role='admin' and p.status='active' order by p.created_at limit 1),
  true
);
select set_config('request.jwt.claim.role','authenticated',true);

do $test$
declare
  v_year text;
  v_next text;
  v_closure_id uuid;
  v_blocked_closure_id uuid;
  v_student_id text;
  v_original_data jsonb;
  v_identity_id uuid;
  v_enrollment_id uuid;
  v_grade_id uuid;
  v_curriculum_id uuid;
  v_process text;
  v_result jsonb;
  v_blocked_result jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'TEST_FAIL: não foi possível estabelecer o contexto de administrador.';
  end if;

  select data #>> '{v,ano}' into v_year from public.cfg where id='main';
  if v_year is null or split_part(v_year,'/',2)='' then
    raise exception 'TEST_FAIL: formato do Ano Lectivo activo inesperado.';
  end if;
  v_next := (split_part(v_year,'/',1)::integer+1)::text||'/'||
            (split_part(v_year,'/',2)::integer+1)::text;

  select id,data into v_student_id,v_original_data
  from public.alunos a
  where a.data->>'anoLectivo'=v_year
    and a.data->>'classe'='7'
    and not exists (
      select 1 from public.academic_history_student_links l
      where l.current_student_id=a.id and l.current_school_year=v_year
    )
  order by id
  limit 1;
  if v_student_id is null then
    raise exception 'TEST_FAIL: não existe aluno de 7.ª Classe sem ligação histórica para o teste.';
  end if;

  select id into v_curriculum_id
  from public.academic_history_curricula
  where class_code='7' and learning_path='regular' and is_active=true
  order by id limit 1;
  if v_curriculum_id is null then
    raise exception 'TEST_FAIL: currículo activo da 7.ª Classe não encontrado.';
  end if;

  v_process := 'ROLLBACK-TEST-'||gen_random_uuid()::text;
  insert into public.academic_history_students(
    process_number,process_number_normalized,full_name,full_name_normalized,identity_data,created_by
  ) values (
    v_process,v_process,
    'Identidade temporária de teste',
    'IDENTIDADE TEMPORARIA DE TESTE',
    jsonb_build_object('created_from','rollback_integrity_test'),
    auth.uid()
  ) returning id into v_identity_id;

  insert into public.academic_history_student_links(
    academic_student_id,current_student_id,current_school_year,linked_by,link_method
  ) values (
    v_identity_id,v_student_id,v_year,auth.uid(),'manual'
  );

  insert into public.academic_history_enrollments(
    academic_student_id,curriculum_id,school_year,class_code,group_name,
    learning_path,attempt_number,source_record_key,created_by
  ) values (
    v_identity_id,v_curriculum_id,v_year,'7','RB_BASE',
    'regular',1,'rollback-integrity-baseline:'||gen_random_uuid()::text,auth.uid()
  ) returning id into v_enrollment_id;

  insert into public.academic_history_grades(
    enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,
    discipline_variant,grade_value,raw_value,is_applicable,created_by
  ) values (
    v_enrollment_id,'RB_TEST','Disciplina temporária de teste','MT1','1.º Trimestre',
    '',10,'10',true,auth.uid()
  ) returning id into v_grade_id;

  v_closure_id := public.begin_academic_year_test_closure(v_year,v_next);
  if not exists (
    select 1 from public.academic_year_test_snapshots
    where closure_id=v_closure_id and is_test=true
      and snapshot_status='sealed'
      and before_snapshot is not null
      and after_snapshot is not null
  ) then
    raise exception 'TEST_FAIL: fotografia inicial não foi armada.';
  end if;

  -- Escritas paralelas sem contexto da RPC têm de ser recusadas.
  perform set_config('app.academic_year_test_closure_id','',true);
  begin
    update public.alunos
       set data=data||jsonb_build_object('_rollback_probe','must_be_blocked')
     where id=v_student_id;
    raise exception 'TEST_FAIL: o trigger não bloqueou uma escrita paralela.';
  exception when sqlstate '55000' then
    null;
  end;
  begin
    update public.academic_history_grades set grade_value=3 where id=v_grade_id;
    raise exception 'TEST_FAIL: o trigger não bloqueou uma alteração paralela de classificação histórica.';
  exception when sqlstate '55000' then
    null;
  end;

  -- Simula alterações efectuadas pela transição, depois sela a fotografia posterior.
  perform set_config('app.academic_year_test_closure_id',v_closure_id::text,true);
  update public.alunos
     set data=data||jsonb_build_object('_rollback_probe','must_be_restored'),
         updated_at=now()
   where id=v_student_id;
  update public.academic_history_student_links
     set link_method='reviewed_candidate'
   where current_student_id=v_student_id and current_school_year=v_year;
  update public.academic_history_enrollments
     set group_name='RB_CHANGED',updated_at=now()
   where id=v_enrollment_id;
  update public.academic_history_grades
     set grade_value=2
   where id=v_grade_id;
  update public.academic_year_closures set updated_at=now() where id=v_closure_id;

  v_result := public.rollback_academic_year_test(
    v_closure_id,'Teste transaccional de integridade da reversão.'
  );
  if v_result->>'status'<>'rolled_back' then
    raise exception 'TEST_FAIL: reversão válida não foi concluída: %',v_result;
  end if;
  if (select data ? '_rollback_probe' from public.alunos where id=v_student_id) then
    raise exception 'TEST_FAIL: a reversão não restaurou a linha operacional original.';
  end if;
  if (select group_name from public.academic_history_enrollments where id=v_enrollment_id)<>'RB_BASE' then
    raise exception 'TEST_FAIL: a reversão não restaurou a matrícula histórica anterior.';
  end if;
  if (select grade_value from public.academic_history_grades where id=v_grade_id)<>10 then
    raise exception 'TEST_FAIL: a reversão não restaurou a classificação histórica anterior.';
  end if;
  if (select link_method from public.academic_history_student_links where current_student_id=v_student_id and current_school_year=v_year)<>'manual' then
    raise exception 'TEST_FAIL: a reversão não restaurou a ligação histórica anterior.';
  end if;
  if not exists (
    select 1 from public.academic_year_test_snapshots
    where closure_id=v_closure_id and snapshot_status='rolled_back'
  ) then
    raise exception 'TEST_FAIL: o snapshot não ficou marcado como revertido.';
  end if;
  if not exists (
    select 1 from public.academic_year_audit_log
    where closure_id=v_closure_id and action='academic_year_test_rolled_back'
  ) then
    raise exception 'TEST_FAIL: falta o registo de auditoria da reversão.';
  end if;

  -- Depois da reversão, o bloqueio tem de ser libertado.
  perform set_config('app.academic_year_test_closure_id','',true);
  update public.alunos
     set data=data||jsonb_build_object('_rollback_probe','released')
   where id=v_student_id;
  update public.alunos set data=v_original_data where id=v_student_id;

  -- Uma fotografia final divergente deve bloquear sem restaurar parcialmente.
  v_blocked_closure_id := public.begin_academic_year_test_closure(v_year,v_next);
  update public.academic_year_test_snapshots
     set after_snapshot=after_snapshot||jsonb_build_object('_integrity_probe','tampered')
   where closure_id=v_blocked_closure_id;
  v_blocked_result := public.rollback_academic_year_test(
    v_blocked_closure_id,'Teste de bloqueio por divergência da fotografia.'
  );
  if v_blocked_result->>'status'<>'blocked' then
    raise exception 'TEST_FAIL: divergência da fotografia não bloqueou a reversão: %',v_blocked_result;
  end if;
  if (select data ? '_rollback_probe' from public.alunos where id=v_student_id) then
    raise exception 'TEST_FAIL: o bloqueio por divergência alterou dados operacionais.';
  end if;
  if not exists (
    select 1 from public.academic_year_test_snapshots
    where closure_id=v_blocked_closure_id and snapshot_status='blocked'
  ) then
    raise exception 'TEST_FAIL: o snapshot divergente não ficou bloqueado.';
  end if;
end;
$test$;

select jsonb_build_object(
  'admin_context',private.is_admin(),
  'restore_student','passed',
  'restore_history_link','passed',
  'restore_enrollment','passed',
  'restore_grade','passed',
  'parallel_write_guard','passed',
  'snapshot_mismatch_guard','passed',
  'audit_preserved','passed'
) as integrity_test_result;

rollback;
