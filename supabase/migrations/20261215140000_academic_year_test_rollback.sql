-- Reversão integral e auditada de uma execução experimental do encerramento anual.
-- O snapshot é criado automaticamente quando nasce a versão de encerramento.
-- O arquivo ZIP e os registos de auditoria são preservados; apenas os dados operacionais
-- alterados/criados no âmbito do processo são restaurados.

alter table public.academic_year_closures
  drop constraint if exists academic_year_closures_status_check;
alter table public.academic_year_closures
  add constraint academic_year_closures_status_check
  check (status in (
    'draft','validating','blocked','results_consolidated','archived','reviewing',
    'transition_ready','opened','reopened','superseded','rolled_back'
  ));

create table if not exists public.academic_year_test_snapshots (
  closure_id uuid primary key references public.academic_year_closures(id) on delete restrict,
  before_snapshot jsonb not null,
  after_snapshot jsonb,
  snapshot_status text not null default 'prepared'
    check (snapshot_status in ('prepared','sealed','blocked','rolled_back')),
  snapshot_sha256 text,
  sealed_at timestamptz,
  rolled_back_at timestamptz,
  blocked_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.academic_year_test_snapshots enable row level security;
drop policy if exists academic_year_test_snapshots_admin_all on public.academic_year_test_snapshots;
create policy academic_year_test_snapshots_admin_all
  on public.academic_year_test_snapshots
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

grant select,insert,update on public.academic_year_test_snapshots to authenticated;
revoke delete on public.academic_year_test_snapshots from authenticated;
revoke all on public.academic_year_test_snapshots from anon;

create or replace function private.capture_academic_year_test_snapshot(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closure public.academic_year_closures%rowtype;
  v_snapshot jsonb;
begin
  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id;
  if not found then
    raise exception 'Processo anual não encontrado para criar a fotografia de reversão.';
  end if;

  select jsonb_build_object(
    'school_year',v_closure.school_year,
    'next_school_year',v_closure.next_school_year,
    'alunos',coalesce((
      select jsonb_agg(to_jsonb(a) order by a.id)
      from public.alunos a
      where a.data->>'anoLectivo'=v_closure.school_year
         or a.id in (
           select t.new_student_id
           from public.academic_year_transitions t
           where t.closure_id=p_closure_id and t.new_student_id is not null
         )
         or (
           a.data->>'anoLectivo'=v_closure.next_school_year
           and nullif(a.data->>'masterId','') in (
             select nullif(src.data->>'masterId','')
             from public.alunos src
             where src.data->>'anoLectivo'=v_closure.school_year
               and nullif(src.data->>'masterId','') is not null
           )
         )
    ),'[]'::jsonb),
    'links',coalesce((
      select jsonb_agg(to_jsonb(l) order by l.id)
      from public.academic_history_student_links l
      where l.current_school_year in (v_closure.school_year,v_closure.next_school_year)
    ),'[]'::jsonb),
    'enrollments',coalesce((
      select jsonb_agg(to_jsonb(e) order by e.id)
      from public.academic_history_enrollments e
      where e.school_year in (v_closure.school_year,v_closure.next_school_year)
    ),'[]'::jsonb),
    'grades',coalesce((
      select jsonb_agg(to_jsonb(g) order by g.id)
      from public.academic_history_grades g
      where exists (
        select 1 from public.academic_history_enrollments e
        where e.id=g.enrollment_id
          and e.school_year in (v_closure.school_year,v_closure.next_school_year)
      )
    ),'[]'::jsonb),
    'history_students',coalesce((
      select jsonb_agg(to_jsonb(s) order by s.id)
      from public.academic_history_students s
      where s.id in (
        select l.academic_student_id
        from public.academic_history_student_links l
        where l.current_school_year in (v_closure.school_year,v_closure.next_school_year)
      )
         or s.identity_data->>'closure_id'=p_closure_id::text
    ),'[]'::jsonb),
    'cfg',(
      select to_jsonb(c) from public.cfg c where c.id='main'
    )
  ) into v_snapshot;

  return coalesce(v_snapshot,'{}'::jsonb);
end;
$$;

revoke all on function private.capture_academic_year_test_snapshot(uuid) from public,anon;
grant execute on function private.capture_academic_year_test_snapshot(uuid) to authenticated;

create or replace function private.capture_academic_year_test_snapshot_trigger()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closure_id uuid;
  v_before jsonb;
begin
  v_closure_id := case when tg_op='DELETE' then old.id else new.id end;

  if tg_op='INSERT' then
    v_before := private.capture_academic_year_test_snapshot(v_closure_id);
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,snapshot_status,created_by
    ) values (
      v_closure_id,v_before,'prepared',auth.uid()
    ) on conflict (closure_id) do nothing;
    return new;
  end if;

  if tg_op='UPDATE' then
    if new.status in ('transition_ready','opened')
       and old.status is distinct from new.status then
      update public.academic_year_test_snapshots
         set after_snapshot=private.capture_academic_year_test_snapshot(v_closure_id),
             snapshot_status='sealed',
             sealed_at=now(),
             updated_at=now(),
             blocked_reason=null
       where closure_id=v_closure_id
         and snapshot_status<>'rolled_back';
      if not found then
        raise exception 'A fotografia inicial de reversão não existe para este encerramento.';
      end if;
    end if;
    return new;
  end if;

  return old;
end;
$$;

revoke all on function private.capture_academic_year_test_snapshot_trigger() from public,anon;

create or replace function private.ensure_academic_year_test_snapshot_before_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.academic_year_test_snapshots s
    where s.closure_id=old.id
  ) then
    insert into public.academic_year_test_snapshots(
      closure_id,before_snapshot,snapshot_status,created_by
    ) values (
      old.id,private.capture_academic_year_test_snapshot(old.id),'prepared',auth.uid()
    ) on conflict (closure_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function private.ensure_academic_year_test_snapshot_before_update() from public,anon;

drop trigger if exists academic_year_test_snapshot_before_update on public.academic_year_closures;
create trigger academic_year_test_snapshot_before_update
  before update on public.academic_year_closures
  for each row execute function private.ensure_academic_year_test_snapshot_before_update();

drop trigger if exists academic_year_test_snapshot_after_insert on public.academic_year_closures;
create trigger academic_year_test_snapshot_after_insert
  after insert on public.academic_year_closures
  for each row execute function private.capture_academic_year_test_snapshot_trigger();

drop trigger if exists academic_year_test_snapshot_after_update on public.academic_year_closures;
create trigger academic_year_test_snapshot_after_update
  after update on public.academic_year_closures
  for each row execute function private.capture_academic_year_test_snapshot_trigger();

create or replace function public.rollback_academic_year_test(
  p_closure_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closure public.academic_year_closures%rowtype;
  v_snapshot public.academic_year_test_snapshots%rowtype;
  v_current jsonb;
  v_before jsonb;
  v_created_identity_ids uuid[];
  v_created_student_ids text[];
  v_before_student_ids text[];
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode reverter uma execução experimental.';
  end if;
  if length(trim(coalesce(p_reason,'')))<10 then
    raise exception 'A reversão exige uma justificação com pelo menos 10 caracteres.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then
    raise exception 'Processo anual não encontrado.';
  end if;
  if v_closure.status='rolled_back' then
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','rolled_back','idempotent',true
    );
  end if;
  if v_closure.status not in ('transition_ready','archived','opened') then
    raise exception 'A reversão só é permitida depois da materialização do Histórico Escolar. Estado actual: %.',v_closure.status;
  end if;

  select * into v_snapshot
  from public.academic_year_test_snapshots
  where closure_id=p_closure_id
  for update;
  if not found or v_snapshot.snapshot_status<>'sealed' or v_snapshot.after_snapshot is null then
    raise exception 'Não existe uma fotografia posterior íntegra. A reversão foi bloqueada.';
  end if;

  v_current := private.capture_academic_year_test_snapshot(p_closure_id);
  if v_current is distinct from v_snapshot.after_snapshot then
    update public.academic_year_test_snapshots
       set snapshot_status='blocked',
           blocked_reason='Foram detectadas alterações nos dados abrangidos depois da última fotografia do encerramento.',
           updated_at=now()
     where closure_id=p_closure_id;

    insert into public.academic_year_audit_log(
      closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values (
      p_closure_id,'academic_year_rollback',p_closure_id::text,'rollback_blocked',
      jsonb_build_object('snapshot_status',v_snapshot.snapshot_status),
      jsonb_build_object('snapshot_status','blocked'),
      'A reversão automática foi bloqueada porque os dados actuais já não coincidem com a fotografia final. '||trim(p_reason),
      auth.uid()
    );
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','blocked',
      'message','Existem alterações posteriores. Nenhum dado operacional foi restaurado ou eliminado.'
    );
  end if;

  v_before := v_snapshot.before_snapshot;

  select coalesce(array_agg(t.new_student_id),array[]::text[])
    into v_created_student_ids
  from public.academic_year_transitions t
  where t.closure_id=p_closure_id
    and t.new_student_id is not null
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'alunos','[]'::jsonb)) b
      where b->>'id'=t.new_student_id
    );

  select coalesce(array_agg(s.id),array[]::uuid[])
    into v_created_identity_ids
  from public.academic_history_students s
  where s.identity_data->>'closure_id'=p_closure_id::text;

  -- Uma identidade criada durante o encerramento pode ter sido entretanto usada
  -- por uma importação histórica independente. Nesse caso não é seguro eliminá-la.
  if exists (
    select 1 from public.academic_history_import_rows ir
    where ir.proposed_student_id=any(v_created_identity_ids)
  ) then
    update public.academic_year_test_snapshots
       set snapshot_status='blocked',
           blocked_reason='Uma identidade criada pelo encerramento passou a ser referenciada por uma importação histórica.',
           updated_at=now()
     where closure_id=p_closure_id;
    insert into public.academic_year_audit_log(
      closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values (
      p_closure_id,'academic_year_rollback',p_closure_id::text,'rollback_blocked',
      jsonb_build_object('created_identity_ids',to_jsonb(v_created_identity_ids)),
      jsonb_build_object('status','blocked','dependency','academic_history_import_rows'),
      'A reversão foi bloqueada para preservar uma importação histórica que utiliza uma identidade criada nesta execução. '||trim(p_reason),
      auth.uid()
    );
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','blocked',
      'message','Uma identidade criada nesta execução já é utilizada por uma importação histórica. Nenhum dado operacional foi eliminado.'
    );
  end if;

  -- Desassocia referências operacionais às identidades que nasceram nesta execução.
  update public.academic_year_results
     set academic_student_id=null,identity_status='pending'
   where closure_id=p_closure_id
     and academic_student_id=any(v_created_identity_ids);

  update public.academic_year_identity_reviews
     set selected_academic_student_id=null,
         resolution_type=null,
         review_status='pending',
         decision_note=null,
         decided_by=null,
         decided_at=null,
         updated_at=now()
   where closure_id=p_closure_id
     and selected_academic_student_id=any(v_created_identity_ids);

  update public.academic_year_transitions
     set new_student_id=null,updated_at=now()
   where closure_id=p_closure_id
     and new_student_id=any(v_created_student_ids);

  -- Restaura ligações e remove apenas ligações dos dois anos que não existiam na fotografia inicial.
  delete from public.academic_history_student_links l
  where l.current_school_year in (v_closure.school_year,v_closure.next_school_year)
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'links','[]'::jsonb)) b
      where b->>'id'=l.id::text
    );

  insert into public.academic_history_student_links(
    id,academic_student_id,current_student_id,current_school_year,linked_at,linked_by,link_method
  )
  select r.id,r.academic_student_id,r.current_student_id,r.current_school_year,r.linked_at,r.linked_by,r.link_method
  from jsonb_populate_recordset(null::public.academic_history_student_links,v_before->'links') r
  on conflict (id) do update set
    academic_student_id=excluded.academic_student_id,
    current_student_id=excluded.current_student_id,
    current_school_year=excluded.current_school_year,
    linked_at=excluded.linked_at,
    linked_by=excluded.linked_by,
    link_method=excluded.link_method;

  -- Remove classificações novas e repõe os valores anteriores das matrículas abrangidas.
  delete from public.academic_history_grades g
  where exists (
    select 1 from public.academic_history_enrollments e
    where e.id=g.enrollment_id
      and e.school_year in (v_closure.school_year,v_closure.next_school_year)
  )
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'grades','[]'::jsonb)) b
      where b->>'id'=g.id::text
    );

  delete from public.academic_history_enrollments e
  where e.school_year in (v_closure.school_year,v_closure.next_school_year)
    and not exists (
      select 1
      from jsonb_array_elements(coalesce(v_before->'enrollments','[]'::jsonb)) b
      where b->>'id'=e.id::text
    );

  insert into public.academic_history_enrollments(
    id,academic_student_id,import_id,import_row_id,curriculum_id,school_year,class_code,
    group_name,order_number,order_number_source,shift,learning_path,foreign_language,
    attempt_number,final_status,final_observation,source_file_name,source_sheet,source_row,
    source_record_key,created_at,updated_at,created_by
  )
  select r.id,r.academic_student_id,r.import_id,r.import_row_id,r.curriculum_id,r.school_year,r.class_code,
    r.group_name,r.order_number,r.order_number_source,r.shift,r.learning_path,r.foreign_language,
    r.attempt_number,r.final_status,r.final_observation,r.source_file_name,r.source_sheet,r.source_row,
    r.source_record_key,r.created_at,r.updated_at,r.created_by
  from jsonb_populate_recordset(null::public.academic_history_enrollments,v_before->'enrollments') r
  on conflict (id) do update set
    academic_student_id=excluded.academic_student_id,
    import_id=excluded.import_id,
    import_row_id=excluded.import_row_id,
    curriculum_id=excluded.curriculum_id,
    school_year=excluded.school_year,
    class_code=excluded.class_code,
    group_name=excluded.group_name,
    order_number=excluded.order_number,
    order_number_source=excluded.order_number_source,
    shift=excluded.shift,
    learning_path=excluded.learning_path,
    foreign_language=excluded.foreign_language,
    attempt_number=excluded.attempt_number,
    final_status=excluded.final_status,
    final_observation=excluded.final_observation,
    source_file_name=excluded.source_file_name,
    source_sheet=excluded.source_sheet,
    source_row=excluded.source_row,
    source_record_key=excluded.source_record_key,
    created_at=excluded.created_at,
    updated_at=excluded.updated_at,
    created_by=excluded.created_by;

  insert into public.academic_history_grades(
    id,enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,
    discipline_variant,grade_value,raw_value,raw_formula,is_applicable,
    source_sheet,source_cell,source_row,created_at,created_by
  )
  select r.id,r.enrollment_id,r.discipline_code,r.discipline_name,r.grade_type,r.assessment_period,
    r.discipline_variant,r.grade_value,r.raw_value,r.raw_formula,r.is_applicable,
    r.source_sheet,r.source_cell,r.source_row,r.created_at,r.created_by
  from jsonb_populate_recordset(null::public.academic_history_grades,v_before->'grades') r
  on conflict (id) do update set
    enrollment_id=excluded.enrollment_id,
    discipline_code=excluded.discipline_code,
    discipline_name=excluded.discipline_name,
    grade_type=excluded.grade_type,
    assessment_period=excluded.assessment_period,
    discipline_variant=excluded.discipline_variant,
    grade_value=excluded.grade_value,
    raw_value=excluded.raw_value,
    raw_formula=excluded.raw_formula,
    is_applicable=excluded.is_applicable,
    source_sheet=excluded.source_sheet,
    source_cell=excluded.source_cell,
    source_row=excluded.source_row,
    created_at=excluded.created_at,
    created_by=excluded.created_by;

  -- As identidades criadas exclusivamente por esta versão deixam de integrar o Histórico Escolar.
  delete from public.academic_history_students s
  where s.id=any(v_created_identity_ids)
    and not exists (
      select 1 from public.academic_history_student_links l where l.academic_student_id=s.id
    )
    and not exists (
      select 1 from public.academic_history_enrollments e where e.academic_student_id=s.id
    );

  -- Apaga apenas os novos registos operacionais identificados pela transição e repõe os anteriores.
  delete from public.alunos a
  where a.id=any(v_created_student_ids);

  insert into public.alunos(id,data,created_at,updated_at)
  select r.id,r.data,r.created_at,r.updated_at
  from jsonb_populate_recordset(null::public.alunos,v_before->'alunos') r
  on conflict (id) do update set
    data=excluded.data,
    created_at=excluded.created_at,
    updated_at=excluded.updated_at;

  -- A configuração central só é reposta depois de a fotografia final ter sido validada.
  if v_before->'cfg' is not null then
    update public.cfg
       set data=v_before->'cfg'->'data',
           created_at=(v_before->'cfg'->>'created_at')::timestamptz,
           updated_at=(v_before->'cfg'->>'updated_at')::timestamptz
     where id='main';
  end if;

  update public.academic_year_closures
     set status='rolled_back',updated_by=auth.uid(),updated_at=now()
   where id=p_closure_id;

  update public.academic_year_test_snapshots
     set snapshot_status='rolled_back',rolled_back_at=now(),updated_at=now(),
         blocked_reason=null
   where closure_id=p_closure_id;

  insert into public.academic_year_audit_log(
    closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id
  ) values (
    p_closure_id,'academic_year_rollback',p_closure_id::text,'academic_year_test_rolled_back',
    jsonb_build_object(
      'school_year',v_closure.school_year,
      'next_school_year',v_closure.next_school_year,
      'status',v_closure.status
    ),
    jsonb_build_object(
      'status','rolled_back',
      'restored_tables',jsonb_build_array(
        'alunos','cfg','academic_history_student_links',
        'academic_history_enrollments','academic_history_grades','academic_history_students'
      ),
      'archive_retained',true,
      'audit_retained',true
    ),
    trim(p_reason),auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,'status','rolled_back','idempotent',false,
    'archive_retained',true,'audit_retained',true,
    'removed_test_students',coalesce(cardinality(v_created_student_ids),0),
    'removed_test_identities',coalesce(cardinality(v_created_identity_ids),0)
  );
end;
$$;

revoke all on function public.rollback_academic_year_test(uuid,text) from public,anon;
grant execute on function public.rollback_academic_year_test(uuid,text) to authenticated;

comment on table public.academic_year_test_snapshots
is 'Fotografias antes/depois do encerramento anual para reversão experimental com validação de integridade.';
comment on function public.rollback_academic_year_test(uuid,text)
is 'Restaura a fotografia operacional anterior apenas quando os dados actuais coincidem integralmente com a fotografia final; preserva arquivos e auditoria.';
