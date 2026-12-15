-- Reversão integral e auditada de uma execução experimental do encerramento anual.
-- O snapshot é criado automaticamente quando nasce a versão de encerramento.
-- O arquivo ZIP e os registos de auditoria são preservados; apenas os dados operacionais
-- alterados/criados no âmbito do processo são restaurados.

alter table public.academic_year_archives
  add column if not exists is_test_archive boolean not null default false;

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

alter table public.academic_year_test_snapshots
  add column if not exists is_test boolean not null default false;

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
$$;

revoke all on function private.capture_academic_year_test_snapshot_trigger() from public,anon;

create or replace function private.ensure_academic_year_test_snapshot_before_update()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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

-- O modo experimental é explícito: encerramentos normais não bloqueiam a operação corrente.
create or replace function public.begin_academic_year_test_closure(
  p_school_year text,
  p_next_school_year text
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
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
$$;

revoke all on function public.begin_academic_year_test_closure(text,text) from public,anon;
grant execute on function public.begin_academic_year_test_closure(text,text) to authenticated;

-- Durante um teste, impede alterações paralelas aos anos abrangidos. As RPCs do próprio
-- encerramento recebem o identificador da versão através de set_config(..., true).
create or replace function private.guard_academic_year_test_scope_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_test record;
  v_old jsonb;
  v_new jsonb;
  v_in_scope boolean;
  v_allowed_id text;
begin
  v_old := case when tg_op='INSERT' then null else to_jsonb(old) end;
  v_new := case when tg_op='DELETE' then null else to_jsonb(new) end;
  v_allowed_id := nullif(current_setting('app.academic_year_test_closure_id',true),'');

  for v_test in
    select s.closure_id,c.school_year,c.next_school_year
    from public.academic_year_test_snapshots s
    join public.academic_year_closures c on c.id=s.closure_id
    where s.is_test=true
      and s.snapshot_status in ('prepared','sealed','blocked')
      and c.status<>'rolled_back'
  loop
    if v_allowed_id=v_test.closure_id::text then
      continue;
    end if;

    v_in_scope := false;
    if tg_table_name='alunos' then
      v_in_scope :=
        coalesce(v_old->'data'->>'anoLectivo','') in (v_test.school_year,v_test.next_school_year)
        or coalesce(v_new->'data'->>'anoLectivo','') in (v_test.school_year,v_test.next_school_year);
    elsif tg_table_name='academic_history_student_links' then
      v_in_scope :=
        coalesce(v_old->>'current_school_year','') in (v_test.school_year,v_test.next_school_year)
        or coalesce(v_new->>'current_school_year','') in (v_test.school_year,v_test.next_school_year);
    elsif tg_table_name='academic_history_enrollments' then
      v_in_scope :=
        coalesce(v_old->>'school_year','') in (v_test.school_year,v_test.next_school_year)
        or coalesce(v_new->>'school_year','') in (v_test.school_year,v_test.next_school_year);
    elsif tg_table_name='academic_history_grades' then
      select exists (
        select 1 from public.academic_history_enrollments e
        where e.id::text in (coalesce(v_old->>'enrollment_id',''),coalesce(v_new->>'enrollment_id',''))
          and e.school_year in (v_test.school_year,v_test.next_school_year)
      ) into v_in_scope;
    elsif tg_table_name='academic_history_students' then
      select (
        coalesce(v_old->>'id','') in (
          select l.academic_student_id::text
          from public.academic_history_student_links l
          where l.current_school_year in (v_test.school_year,v_test.next_school_year)
        )
        or coalesce(v_new->>'id','') in (
          select l.academic_student_id::text
          from public.academic_history_student_links l
          where l.current_school_year in (v_test.school_year,v_test.next_school_year)
        )
        or v_old->'identity_data'->>'closure_id'=v_test.closure_id::text
        or v_new->'identity_data'->>'closure_id'=v_test.closure_id::text
      ) into v_in_scope;
    elsif tg_table_name='academic_history_import_rows' then
      select exists (
        select 1 from public.academic_history_students s
        where s.id::text in (coalesce(v_old->>'proposed_student_id',''),coalesce(v_new->>'proposed_student_id',''))
          and s.identity_data->>'closure_id'=v_test.closure_id::text
      ) into v_in_scope;
    elsif tg_table_name='cfg' then
      v_in_scope := coalesce(v_old->>'id','')='main' or coalesce(v_new->>'id','')='main';
    end if;

    if v_in_scope then
      raise exception 'Os dados dos anos % e % estão protegidos pelo teste reversível %. Reverta o teste antes de efectuar alterações.',
        v_test.school_year,v_test.next_school_year,v_test.closure_id
        using errcode='55000';
    end if;
  end loop;

  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.guard_academic_year_test_scope_mutation() from public,anon;

drop trigger if exists academic_year_test_guard_alunos on public.alunos;
create trigger academic_year_test_guard_alunos
  before insert or update or delete on public.alunos
  for each row execute function private.guard_academic_year_test_scope_mutation();

drop trigger if exists academic_year_test_guard_history_links on public.academic_history_student_links;
create trigger academic_year_test_guard_history_links
  before insert or update or delete on public.academic_history_student_links
  for each row execute function private.guard_academic_year_test_scope_mutation();

drop trigger if exists academic_year_test_guard_history_enrollments on public.academic_history_enrollments;
create trigger academic_year_test_guard_history_enrollments
  before insert or update or delete on public.academic_history_enrollments
  for each row execute function private.guard_academic_year_test_scope_mutation();

drop trigger if exists academic_year_test_guard_history_grades on public.academic_history_grades;
create trigger academic_year_test_guard_history_grades
  before insert or update or delete on public.academic_history_grades
  for each row execute function private.guard_academic_year_test_scope_mutation();

drop trigger if exists academic_year_test_guard_history_students on public.academic_history_students;
create trigger academic_year_test_guard_history_students
  before insert or update or delete on public.academic_history_students
  for each row execute function private.guard_academic_year_test_scope_mutation();

drop trigger if exists academic_year_test_guard_import_rows on public.academic_history_import_rows;
create trigger academic_year_test_guard_import_rows
  before insert or update or delete on public.academic_history_import_rows
  for each row execute function private.guard_academic_year_test_scope_mutation();

drop trigger if exists academic_year_test_guard_cfg on public.cfg;
create trigger academic_year_test_guard_cfg
  before insert or update or delete on public.cfg
  for each row execute function private.guard_academic_year_test_scope_mutation();

create or replace function public.resolve_academic_year_identity(
  p_review_id uuid,
  p_resolution_type text,
  p_academic_student_id uuid default null,
  p_decision_note text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_review public.academic_year_identity_reviews%rowtype;
  v_result public.academic_year_results%rowtype;
  v_closure public.academic_year_closures%rowtype;
  v_student_id uuid;
  v_process text;
  v_process_norm text;
  v_name text;
  v_name_norm text;
  v_birth_date date;
  v_sex text;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode resolver identidades.';
  end if;
  if p_resolution_type is null or p_resolution_type not in ('link_existing','create_new') then
    raise exception 'Tipo de resolução inválido.';
  end if;
  if length(trim(coalesce(p_decision_note,''))) < 5 then
    raise exception 'Registe uma justificação com pelo menos 5 caracteres.';
  end if;

  select * into v_review
  from public.academic_year_identity_reviews
  where id = p_review_id
  for update;
  if not found or v_review.review_status <> 'pending' then
    raise exception 'A revisão não existe ou já foi resolvida.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id = v_review.closure_id
  for update;
  if not found or v_closure.status not in ('reviewing','blocked','results_consolidated') then
    raise exception 'O encerramento não permite resolver identidades neste estado.';
  end if;
  perform set_config('app.academic_year_test_closure_id',v_closure.id::text,true);

  select * into v_result
  from public.academic_year_results
  where closure_id = v_review.closure_id
    and current_student_id = v_review.current_student_id
  for update;
  if not found then raise exception 'Resultado anual associado à revisão não encontrado.'; end if;

  if p_resolution_type = 'link_existing' then
    if p_academic_student_id is null or not exists (
      select 1 from public.academic_history_students s where s.id = p_academic_student_id
    ) then
      raise exception 'Seleccione uma identidade existente válida.';
    end if;
    v_student_id := p_academic_student_id;
  else
    v_process := nullif(v_result.process_number,'');
    v_process_norm := nullif(v_result.result_data->>'process_number_normalized','');
    v_name := nullif(trim(v_result.student_name),'');
    v_name_norm := nullif(v_result.result_data->>'full_name_normalized','');
    v_birth_date := nullif(v_result.result_data->>'birth_date','')::date;
    v_sex := nullif(v_result.result_data->>'sex','');

    if v_name is null or v_name_norm is null then
      raise exception 'Os dados do aluno não permitem criar uma identidade permanente.';
    end if;
    if v_process_norm is not null and exists (
      select 1 from public.academic_history_students s
      where s.process_number_normalized = v_process_norm
    ) then
      raise exception 'Já existe uma identidade histórica com este número de processo. Pesquise e associe a identidade existente.';
    end if;

    insert into public.academic_history_students (
      process_number, process_number_normalized, full_name, full_name_normalized,
      birth_date, sex, identity_data, created_by
    ) values (
      v_process, v_process_norm, v_name, v_name_norm,
      v_birth_date, v_sex,
      jsonb_build_object(
        'created_from','academic_year_closure',
        'closure_id',v_review.closure_id,
        'current_student_id',v_review.current_student_id,
        'school_year',v_closure.school_year
      ),
      auth.uid()
    ) returning id into v_student_id;
  end if;

  insert into public.academic_history_student_links (
    academic_student_id,current_student_id,current_school_year,linked_by,link_method
  ) values (
    v_student_id,v_review.current_student_id,v_closure.school_year,auth.uid(),'manual'
  )
  on conflict (current_student_id,current_school_year) do nothing;

  if exists (
    select 1 from public.academic_history_student_links l
    where l.current_student_id = v_review.current_student_id
      and l.current_school_year = v_closure.school_year
      and l.academic_student_id <> v_student_id
  ) then
    raise exception 'Este aluno operacional já está associado a outra identidade histórica neste Ano Lectivo.';
  end if;

  update public.academic_year_results
     set academic_student_id = v_student_id,
         identity_status = case when p_resolution_type = 'create_new' then 'created_new' else 'linked' end
   where id = v_result.id;

  update public.academic_year_identity_reviews
     set selected_academic_student_id = v_student_id,
         resolution_type = p_resolution_type,
         review_status = 'resolved',
         decision_note = trim(p_decision_note),
         decided_by = auth.uid(),
         decided_at = now(),
         updated_at = now()
   where id = v_review.id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    v_review.closure_id,'academic_year_identity',v_review.current_student_id,
    'identity_resolved',
    jsonb_build_object('identity_status',v_result.identity_status),
    jsonb_build_object('academic_student_id',v_student_id,'resolution_type',p_resolution_type),
    trim(p_decision_note),auth.uid()
  );

  return jsonb_build_object(
    'academic_student_id',v_student_id,
    'resolution_type',p_resolution_type,
    'review_status','resolved'
  );
end;
$$;

create or replace function public.execute_academic_year_transition(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closure public.academic_year_closures%rowtype;
  v_previous_closure_status text;
  v_result public.academic_year_results%rowtype;
  v_transition public.academic_year_transitions%rowtype;
  v_existing_enrollment public.academic_history_enrollments%rowtype;
  v_new_enrollment public.academic_history_enrollments%rowtype;
  v_new_enrollment_was_existing boolean;
  v_student_data jsonb;
  v_new_data jsonb;
  v_current_link uuid;
  v_curriculum_id uuid;
  v_curriculum_count integer;
  v_discipline public.academic_history_curriculum_disciplines%rowtype;
  v_discipline_count integer;
  v_note_data jsonb;
  v_note_name text;
  v_note_count integer;
  v_decision jsonb;
  v_decision_count integer;
  v_foreign_language text;
  v_variant text;
  v_discipline_name text;
  v_learning_path text;
  v_mt1 numeric;
  v_mt2 numeric;
  v_mt3 numeric;
  v_mfd numeric;
  v_ne numeric;
  v_rec numeric;
  v_final numeric;
  v_official numeric;
  v_original numeric;
  v_enrollment_id uuid;
  v_new_student_id text;
  v_master_id text;
  v_existing_next_id text;
  v_existing_next_class text;
  v_existing_next_group text;
  v_existing_next_shift text;
  v_group text;
  v_shift text;
  v_attempt integer;
  v_now_ms bigint;
  v_council jsonb;
  v_enrollment_count integer := 0;
  v_grade_count integer := 0;
  v_student_grade_count integer := 0;
  v_grade_batch jsonb := '[]'::jsonb;
  v_batch_upserted_count integer := 0;
  v_new_students_count integer := 0;
  v_finalists_count integer := 0;
  v_skipped_count integer := 0;
  v_before jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode executar a transição do Ano Lectivo.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then raise exception 'Processo anual não encontrado.'; end if;
  perform set_config('app.academic_year_test_closure_id',p_closure_id::text,true);

  if v_closure.previous_version_id is not null then
    select status into v_previous_closure_status
    from public.academic_year_closures
    where id=v_closure.previous_version_id;
  end if;

  if v_closure.status in ('transition_ready','archived','opened') then
    return jsonb_build_object(
      'closure_id',p_closure_id,'status',v_closure.status,'idempotent',true,
      'current_year_enrollments',(select count(*) from public.academic_history_enrollments e where e.school_year=v_closure.school_year and e.source_record_key like 'academic-year-closure:'||p_closure_id::text||':%'),
      'next_year_students',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.new_student_id is not null),
      'finalists_without_next_enrollment',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.transition_type='finalist'),
      'other_outcomes_without_next_enrollment',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.new_student_id is null and t.transition_type<>'finalist')
    );
  end if;

  if v_closure.status<>'reviewing' then
    raise exception 'A revisão administrativa tem de estar concluída antes da materialização do Histórico Escolar e das matrículas.';
  end if;

  if not exists (select 1 from public.academic_year_results where closure_id=p_closure_id) then
    raise exception 'Não existem resultados consolidados para materializar.';
  end if;

  if exists (select 1 from public.academic_year_identity_reviews r where r.closure_id=p_closure_id and r.review_status='pending')
     or exists (select 1 from public.academic_year_results r where r.closure_id=p_closure_id and r.identity_status not in ('linked','created_new'))
     or exists (select 1 from public.academic_year_transitions t where t.closure_id=p_closure_id and (t.review_status='pending' or t.transition_type in ('manual_review','pending')))
     or exists (select 1 from public.academic_year_results r where r.closure_id=p_closure_id and r.final_status in ('recurso','por_apurar')) then
    raise exception 'A transição está bloqueada por identidades, revisões administrativas ou resultados ainda não definitivos.';
  end if;

  if exists (
    select 1
    from public.academic_year_results r
    left join public.academic_year_transitions t
      on t.closure_id=r.closure_id and t.current_student_id=r.current_student_id
    where r.closure_id=p_closure_id and (
      t.id is null
      or (r.final_status='aprovado' and r.class_code in ('9','EJA2') and (t.transition_type<>'finalist' or not r.is_finalist))
      or (r.final_status='aprovado' and r.class_code not in ('9','EJA2') and (t.transition_type<>'promote' or r.is_finalist))
      or (r.final_status='reprovado' and not (
        (t.transition_type='repeat' and t.review_status='approved')
        or (t.transition_type='no_continuation' and t.review_status='rejected')
      ))
      or (r.final_status='transferido' and t.transition_type<>'transfer')
      or (r.final_status='desistente' and t.transition_type<>'dropout')
      or (r.final_status='anulado' and t.transition_type<>'void')
    )
  ) then
    raise exception 'Existem destinos que não correspondem ao resultado final oficial. Reveja a classificação e a decisão administrativa.';
  end if;

  v_council := coalesce(v_closure.council_decisions_snapshot,'[]'::jsonb);
  if jsonb_typeof(v_council)<>'array' then
    raise exception 'As decisões oficiais do Conselho de Notas não puderam ser validadas.';
  end if;
  v_now_ms := floor(extract(epoch from clock_timestamp())*1000)::bigint;

  for v_result in
    select * from public.academic_year_results
    where closure_id=p_closure_id
    order by class_code,student_name,current_student_id
    for update
  loop
    v_new_enrollment_was_existing := false;
    v_student_grade_count := 0;
    v_grade_batch := '[]'::jsonb;
    v_batch_upserted_count := 0;
    select * into v_transition
    from public.academic_year_transitions
    where closure_id=p_closure_id and current_student_id=v_result.current_student_id
    for update;

    select data into v_student_data
    from public.alunos
    where id=v_result.current_student_id
    for update;
    if not found or coalesce(v_student_data->>'anoLectivo','')<>v_closure.school_year
       or coalesce(v_student_data->>'classe','')<>v_result.class_code then
      raise exception 'O registo operacional do aluno % não corresponde ao Ano Lectivo/classe consolidados.',v_result.student_name;
    end if;

    select academic_student_id into v_current_link
    from public.academic_history_student_links
    where current_student_id=v_result.current_student_id
      and current_school_year=v_closure.school_year
    for update;
    if not found or v_current_link is distinct from v_result.academic_student_id then
      raise exception 'A ligação histórica do aluno % não corresponde à identidade revista.',v_result.student_name;
    end if;

    v_learning_path := case when v_result.class_code in ('EJA1','EJA2') then 'eja' else 'regular' end;
    select count(*) into v_curriculum_count
    from public.academic_history_curricula
    where class_code=v_result.class_code and learning_path=v_learning_path and is_active
      and (valid_from_school_year is null or valid_from_school_year<=v_closure.school_year)
      and (valid_to_school_year is null or valid_to_school_year>=v_closure.school_year);
    if v_curriculum_count<>1 then
      raise exception 'O currículo activo da classe % (percurso %) não é único. Corrija o currículo antes da transição.',v_result.class_code,v_learning_path;
    end if;
    select id into v_curriculum_id from public.academic_history_curricula
    where class_code=v_result.class_code and learning_path=v_learning_path and is_active limit 1;

    v_foreign_language := case
      when lower(coalesce(v_student_data->>'lingua','')) like '%fran%' then 'frances'
      when lower(coalesce(v_student_data->>'lingua','')) like '%ingl%' then 'ingles'
      else null
    end;

    select * into v_existing_enrollment
    from public.academic_history_enrollments
    where academic_student_id=v_result.academic_student_id
      and class_code=v_result.class_code
      and school_year=v_closure.school_year
    for update;

    if found then
      v_before := to_jsonb(v_existing_enrollment);
      v_enrollment_id := v_existing_enrollment.id;
      update public.academic_history_enrollments
         set curriculum_id=v_curriculum_id,
             group_name=v_result.group_name,
             shift=v_result.shift,
             learning_path=v_learning_path,
             foreign_language=v_foreign_language,
             final_status=v_result.final_status,
             final_observation=coalesce(v_result.result_data->>'calculated_status',v_result.final_status),
             source_record_key='academic-year-closure:'||p_closure_id::text||':'||v_result.current_student_id,
             updated_at=now()
       where id=v_enrollment_id;
      insert into public.academic_history_audit_log
        (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
      values (
        'enrollment',v_enrollment_id::text,'updated',v_before,
        jsonb_build_object('school_year',v_closure.school_year,'class_code',v_result.class_code,'final_status',v_result.final_status,'closure_id',p_closure_id,'preserved_existing_grades',v_new_enrollment_was_existing and v_previous_closure_status='opened'),
        'Actualização da matrícula histórica com o resultado oficial do encerramento.',auth.uid()
      );
    else
      select coalesce(max(attempt_number),0)+1 into v_attempt
      from public.academic_history_enrollments
      where academic_student_id=v_result.academic_student_id and class_code=v_result.class_code;
      insert into public.academic_history_enrollments
        (academic_student_id,curriculum_id,school_year,class_code,group_name,shift,
         learning_path,foreign_language,attempt_number,final_status,final_observation,
         source_record_key,created_by)
      values
        (v_result.academic_student_id,v_curriculum_id,v_closure.school_year,v_result.class_code,
         v_result.group_name,v_result.shift,v_learning_path,v_foreign_language,v_attempt,
         v_result.final_status,coalesce(v_result.result_data->>'calculated_status',v_result.final_status),
         'academic-year-closure:'||p_closure_id::text||':'||v_result.current_student_id,auth.uid())
      returning id into v_enrollment_id;
      insert into public.academic_history_audit_log
        (entity_type,entity_id,action,after_data,reason,actor_id)
      values (
        'enrollment',v_enrollment_id::text,'created',
        jsonb_build_object('school_year',v_closure.school_year,'class_code',v_result.class_code,'final_status',v_result.final_status,'closure_id',p_closure_id),
        'Matrícula histórica criada pelo encerramento anual.',auth.uid()
      );
    end if;
    v_enrollment_count := v_enrollment_count+1;

    if jsonb_typeof(coalesce(v_result.result_data->'grades','[]'::jsonb)) is distinct from 'array' then
      raise exception 'A fotografia de classificações do aluno % está inválida.',v_result.student_name;
    end if;

    for v_discipline in
      select d.*,
             note_match.note_count,
             note_match.note_data,
             name_match.note_name,
             council_match.decision_count,
             council_match.decision_data
      from public.academic_history_curriculum_disciplines d
      cross join lateral (
        select count(*)::integer as note_count,
               (array_agg(grade_rows.grade))[1] as note_data
        from jsonb_array_elements(coalesce(v_result.result_data->'grades','[]'::jsonb)) as grade_rows(grade)
        where lower(trim(coalesce(grade_rows.grade->>'disciplina','')))=lower(trim(d.discipline_name))
           or exists (
             select 1 from unnest(d.aliases) as aliases(alias_value)
             where lower(trim(alias_value))=lower(trim(coalesce(grade_rows.grade->>'disciplina','')))
           )
      ) note_match
      cross join lateral (
        select case
          when d.is_foreign_language_slot
           and (nullif(trim(note_match.note_data->>'disciplina'),'') is null
             or lower(trim(note_match.note_data->>'disciplina'))=lower(trim(d.discipline_name)))
          then case when v_foreign_language='frances' then 'Língua Francesa'
                    when v_foreign_language='ingles' then 'Língua Inglesa'
                    else d.discipline_name end
          else coalesce(nullif(trim(note_match.note_data->>'disciplina'),''),d.discipline_name)
        end as note_name
      ) name_match
      cross join lateral (
        select count(*)::integer as decision_count,
               (array_agg(council_rows.decision))[1] as decision_data
        from jsonb_array_elements(v_council) as council_rows(decision)
        where council_rows.decision->>'alunoId'=v_result.current_student_id
          and (
            lower(trim(coalesce(council_rows.decision->>'disciplina','')))=lower(trim(name_match.note_name))
            or lower(trim(coalesce(council_rows.decision->>'disciplina','')))=lower(trim(d.discipline_name))
            or (d.is_foreign_language_slot and lower(trim(coalesce(council_rows.decision->>'disciplina',''))) in (
              case when lower(name_match.note_name) like '%fran%' then 'francês' else 'inglês' end,
              case when lower(name_match.note_name) like '%fran%' then 'língua francesa' else 'língua inglesa' end
            ))
            or (not d.is_foreign_language_slot and exists (
              select 1 from unnest(d.aliases) as aliases(alias_value)
              where lower(trim(alias_value))=lower(trim(coalesce(council_rows.decision->>'disciplina','')))
            ))
          )
      ) council_match
      where d.curriculum_id=v_curriculum_id
      order by d.sort_order
    loop
      v_note_count := v_discipline.note_count;
      if v_note_count>1 then
        raise exception 'Existem várias fichas operacionais para a disciplina % do aluno %.',v_discipline.discipline_name,v_result.student_name;
      end if;
      v_note_data := coalesce(v_discipline.note_data,'{}'::jsonb);
      v_note_name := v_discipline.note_name;
      v_decision_count := v_discipline.decision_count;
      if v_decision_count>1 then
        raise exception 'Existem decisões duplicadas do Conselho para % / %.',v_result.student_name,v_note_name;
      end if;
      v_decision := v_discipline.decision_data;

      v_variant := '';
      v_discipline_name := v_discipline.discipline_name;
      if v_discipline.is_foreign_language_slot then
        v_variant := case
          when lower(v_note_name) like '%fran%' then 'frances'
          when lower(v_note_name) like '%ingl%' then 'ingles'
          else v_foreign_language
        end;
        if v_variant is null then
          raise exception 'A língua estrangeira do aluno % não está definida; não é possível preservar as notas.',v_result.student_name;
        end if;
        v_foreign_language := coalesce(v_foreign_language,v_variant);
        v_discipline_name := case when v_variant='frances' then 'Língua Francesa' else 'Língua Inglesa' end;
      end if;

      v_mt1 := private.academic_year_grade_value(v_note_data,'mt1');
      v_mt2 := private.academic_year_grade_value(v_note_data,'mt2');
      v_mt3 := private.academic_year_grade_value(v_note_data,'mt3');
      v_ne := private.academic_year_grade_value(v_note_data,'ne');
      v_rec := private.academic_year_grade_value(v_note_data,'rec');
      v_mfd := case
        when v_mt1 is null and v_mt2 is null and v_mt3 is null then null
        else round((coalesce(v_mt1,0)+coalesce(v_mt2,0)+coalesce(v_mt3,0))/3)
      end;
      v_final := case
        when v_result.class_code in ('9','EJA2') then
          case
            when v_rec is not null then round(v_rec)
            when v_mfd is null and v_ne is null then null
            else round(round(coalesce(v_mfd,0))*0.6+coalesce(v_ne,0)*0.4)
          end
        else v_mfd
      end;

      if v_mt1 is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MT1','assessment_period','T1','grade_value',v_mt1,'raw_value',v_note_data->>'mt1','raw_formula',null));
      end if;
      if v_mt2 is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MT2','assessment_period','T2','grade_value',v_mt2,'raw_value',v_note_data->>'mt2','raw_formula',null));
      end if;
      if v_mt3 is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MT3','assessment_period','T3','grade_value',v_mt3,'raw_value',v_note_data->>'mt3','raw_formula',null));
      end if;
      if v_mfd is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','MFD','assessment_period','','grade_value',v_mfd,'raw_value',null,'raw_formula','Média arredondada das MT1, MT2 e MT3.'));
      end if;
      if v_ne is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','NE','assessment_period','','grade_value',v_ne,'raw_value',v_note_data->>'ne','raw_formula',null));
      end if;
      if v_rec is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object('discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,'discipline_variant',v_variant,'grade_type','REC','assessment_period','','grade_value',v_rec,'raw_value',v_note_data->>'rec','raw_formula',null));
      end if;

      v_official := v_final;
      v_original := v_final;
      if v_decision_count=1 then
        v_original := private.academic_year_grade_value(jsonb_build_object('value',v_decision->'notaOriginal'),'value');
        v_official := private.academic_year_grade_value(jsonb_build_object('value',v_decision->'notaOficial'),'value');
        if v_official is null then v_official := 10; end if;
        if v_original is not null and v_final is not null and v_original is distinct from v_final then
          raise exception 'A nota original da acta do Conselho não coincide com o cálculo oficial de % / %. Reveja a acta antes de encerrar.',v_result.student_name,v_note_name;
        end if;
      end if;
      if v_result.final_status='aprovado' and v_official is null then
        raise exception 'O aluno aprovado % não tem classificação final oficial na disciplina %.',v_result.student_name,v_note_name;
      end if;
      if v_official is not null then
        v_grade_batch := v_grade_batch || jsonb_build_array(jsonb_build_object(
          'discipline_code',v_discipline.discipline_code,'discipline_name',v_discipline_name,
          'discipline_variant',v_variant,'grade_type','FINAL','assessment_period','',
          'grade_value',v_official,'raw_value',v_official::text,
          'raw_formula',jsonb_build_object(
            'original_calculated',v_original,
            'council_decision',case when v_decision_count=1 then v_decision else null end,
            'official_result',v_official
          )::text
        ));
      end if;
    end loop;
    v_student_grade_count := jsonb_array_length(v_grade_batch);
    v_batch_upserted_count := private.upsert_academic_year_grades_batch(v_enrollment_id,v_grade_batch);
    v_grade_count := v_grade_count+v_student_grade_count;
    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,after_data,reason,actor_id)
    values (
      'enrollment_grades',v_enrollment_id::text,'committed',
      jsonb_build_object('closure_id',p_closure_id,'school_year',v_closure.school_year,'grade_records',v_student_grade_count,'rows_inserted_or_updated',v_batch_upserted_count),
      'Lote de classificações sincronizado a partir das notas operacionais e decisões oficiais do Conselho.',auth.uid()
    );

    if v_foreign_language is not null then
      update public.academic_history_enrollments set foreign_language=v_foreign_language,updated_at=now() where id=v_enrollment_id;
    end if;

    if v_transition.transition_type='finalist' then
      v_finalists_count := v_finalists_count+1;
      continue;
    end if;

    if v_transition.transition_type not in ('promote','repeat') then
      v_skipped_count := v_skipped_count+1;
      continue;
    end if;

    if v_transition.to_class is null then
      raise exception 'A classe de destino não está definida para %.',v_result.student_name;
    end if;
    if v_transition.transition_type='promote' and (
      (v_result.class_code='7' and v_transition.to_class<>'8')
      or (v_result.class_code='8' and v_transition.to_class<>'9')
      or (v_result.class_code='EJA1' and v_transition.to_class<>'EJA2')
    ) then
      raise exception 'A promoção de % para % não corresponde à progressão curricular prevista.',v_result.class_code,v_transition.to_class;
    end if;
    if v_transition.transition_type='repeat' and (
      v_transition.to_class<>v_result.class_code or v_result.final_status<>'reprovado'
      or v_transition.review_status<>'approved'
    ) then
      raise exception 'A repetência de % não está devidamente autorizada.',v_result.student_name;
    end if;

    v_group := coalesce(v_transition.destination_group,v_result.group_name,v_student_data->>'turma');
    v_shift := coalesce(v_transition.destination_shift,v_result.shift,v_student_data->>'periodo');
    v_learning_path := case when v_transition.to_class in ('EJA1','EJA2') then 'eja' else 'regular' end;
    select count(*) into v_curriculum_count
    from public.academic_history_curricula
    where class_code=v_transition.to_class and learning_path=v_learning_path and is_active
      and (valid_from_school_year is null or valid_from_school_year<=v_closure.next_school_year)
      and (valid_to_school_year is null or valid_to_school_year>=v_closure.next_school_year);
    if v_curriculum_count<>1 then
      raise exception 'O currículo activo da classe de destino % não é único.',v_transition.to_class;
    end if;
    select id into v_curriculum_id from public.academic_history_curricula
    where class_code=v_transition.to_class and learning_path=v_learning_path and is_active limit 1;

    v_master_id := nullif(trim(coalesce(v_student_data->>'masterId','')),'');
    if v_master_id is null then
      v_master_id := gen_random_uuid()::text;
      update public.alunos
         set data=v_student_data||jsonb_build_object('masterId',v_master_id,'_updatedAt',v_now_ms),
             updated_at=now()
       where id=v_result.current_student_id;
      v_student_data := v_student_data||jsonb_build_object('masterId',v_master_id,'_updatedAt',v_now_ms);
    end if;

    if (select count(*) from public.alunos
        where data->>'anoLectivo'=v_closure.school_year
          and data->>'masterId'=v_master_id)<>1 then
      raise exception 'O masterId do aluno % não é exclusivo no Ano Lectivo de origem.',v_result.student_name;
    end if;

    if (select count(*) from public.alunos
        where data->>'anoLectivo'=v_closure.next_school_year
          and data->>'masterId'=v_master_id)>1 then
      raise exception 'Existem vários registos do próximo ano associados ao mesmo masterId de %.',v_result.student_name;
    end if;

    select id,data->>'classe',data->>'turma',data->>'periodo'
      into v_existing_next_id,v_existing_next_class,v_existing_next_group,v_existing_next_shift
    from public.alunos
    where data->>'anoLectivo'=v_closure.next_school_year
      and data->>'masterId'=v_master_id
    limit 1;
    if v_existing_next_id is not null then
      if v_existing_next_class is distinct from v_transition.to_class then
        raise exception 'Já existe um registo de % no próximo ano com classe diferente da transição aprovada.',v_result.student_name;
      end if;
      v_new_student_id := v_existing_next_id;
      v_group := coalesce(v_existing_next_group,v_group);
      v_shift := coalesce(v_existing_next_shift,v_shift);
      update public.alunos
         set data=data||jsonb_build_object('turma',v_group,'periodo',v_shift,'repetente',v_transition.transition_type='repeat','_sitAnoAnterior',coalesce(v_result.result_data->>'calculated_status',v_result.final_status),'_clsAnterior',v_result.class_code,'_anoAnterior',v_closure.school_year,'_updatedAt',v_now_ms),
             updated_at=now()
       where id=v_new_student_id;
    else
      v_new_student_id := gen_random_uuid()::text;
      v_new_data := v_student_data||jsonb_build_object(
        'id',v_new_student_id,
        'masterId',v_master_id,
        'anoLectivo',v_closure.next_school_year,
        'classe',v_transition.to_class,
        'turma',v_group,
        'periodo',v_shift,
        'lingua',case when v_foreign_language='frances' then 'Francês' when v_foreign_language='ingles' then 'Inglês' else coalesce(v_student_data->>'lingua','') end,
        'repetente',v_transition.transition_type='repeat',
        'criadoEm',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        '_sitAnoAnterior',coalesce(v_result.result_data->>'calculated_status',v_result.final_status),
        '_clsAnterior',v_result.class_code,
        '_anoAnterior',v_closure.school_year,
        '_updatedAt',v_now_ms
      );
      insert into public.alunos(id,data) values(v_new_student_id,v_new_data);
    end if;

    insert into public.academic_history_student_links
      (academic_student_id,current_student_id,current_school_year,linked_by,link_method)
    values
      (v_result.academic_student_id,v_new_student_id,v_closure.next_school_year,auth.uid(),'year_transition')
    on conflict (current_student_id,current_school_year) do nothing;

    if exists (
      select 1 from public.academic_history_student_links l
      where l.current_student_id=v_new_student_id
        and l.current_school_year=v_closure.next_school_year
        and l.academic_student_id<>v_result.academic_student_id
    ) then
      raise exception 'O registo operacional do próximo ano já está ligado a outra identidade histórica.';
    end if;

    v_new_enrollment_was_existing := false;
    select * into v_new_enrollment
    from public.academic_history_enrollments
    where academic_student_id=v_result.academic_student_id
      and class_code=v_transition.to_class
      and school_year=v_closure.next_school_year
    for update;

    if found then
      v_new_enrollment_was_existing := true;
      v_before := to_jsonb(v_new_enrollment);
      if v_new_enrollment.final_status is not null or exists (select 1 from public.academic_history_grades g where g.enrollment_id=v_new_enrollment.id) then
        if v_previous_closure_status='opened' then
          -- O ano seguinte já está activo: preservar as classificações que já foram lançadas.
          if v_new_enrollment.curriculum_id is distinct from v_curriculum_id
             or v_new_enrollment.learning_path is distinct from v_learning_path
             or v_new_enrollment.foreign_language is distinct from v_foreign_language then
            raise exception 'A reabertura alteraria o currículo ou a língua de uma matrícula do ano activo para %; é necessária reconciliação manual.',v_result.student_name;
          end if;
          update public.academic_history_enrollments set group_name=v_group,shift=v_shift,updated_at=now() where id=v_new_enrollment.id;
          v_enrollment_id := v_new_enrollment.id;
        else
          raise exception 'Já existem resultados ou classificações no Histórico Escolar para a matrícula do próximo ano de %; é necessária revisão antes de continuar.',v_result.student_name;
        end if;
      else
        update public.academic_history_enrollments
           set curriculum_id=v_curriculum_id,group_name=v_group,shift=v_shift,
               learning_path=v_learning_path,foreign_language=v_foreign_language,
               updated_at=now()
         where id=v_new_enrollment.id;
        v_enrollment_id := v_new_enrollment.id;
      end if;
    else
      select coalesce(max(attempt_number),0)+1 into v_attempt
      from public.academic_history_enrollments
      where academic_student_id=v_result.academic_student_id and class_code=v_transition.to_class;
      insert into public.academic_history_enrollments
        (academic_student_id,curriculum_id,school_year,class_code,group_name,shift,
         learning_path,foreign_language,attempt_number,source_record_key,created_by)
      values
        (v_result.academic_student_id,v_curriculum_id,v_closure.next_school_year,v_transition.to_class,
         v_group,v_shift,v_learning_path,v_foreign_language,v_attempt,
         'year-transition:'||p_closure_id::text||':'||v_transition.id::text,auth.uid())
      returning id into v_enrollment_id;
    end if;

    insert into public.academic_history_audit_log
      (entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values (
      'enrollment',v_enrollment_id::text,case when v_new_enrollment_was_existing and v_previous_closure_status='opened' then 'committed' when v_new_enrollment_was_existing then 'updated' else 'created' end,
      case when v_new_enrollment_was_existing then v_before else null end,
      jsonb_build_object('school_year',v_closure.next_school_year,'class_code',v_transition.to_class,'group_name',v_group,'shift',v_shift,'attempt_number',case when v_new_enrollment_was_existing then v_new_enrollment.attempt_number else v_attempt end,'closure_id',p_closure_id),
      'Matrícula do novo Ano Lectivo criada ou confirmada pela transição anual.',auth.uid()
    );

    insert into public.academic_year_audit_log
      (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
    values (
      p_closure_id,'student_transition',v_result.current_student_id,'next_year_student_materialized',
      jsonb_build_object('current_student_id',v_result.current_student_id,'academic_student_id',v_result.academic_student_id),
      jsonb_build_object('new_student_id',v_new_student_id,'school_year',v_closure.next_school_year,'class_code',v_transition.to_class,'group_name',v_group,'shift',v_shift,'transition_type',v_transition.transition_type,'master_id',v_master_id),
      'Novo registo operacional e matrícula histórica associados à mesma identidade permanente.',auth.uid()
    );

    update public.academic_year_transitions
       set destination_group=v_group,destination_shift=v_shift,new_student_id=v_new_student_id,updated_at=now()
     where id=v_transition.id;
    v_new_students_count := v_new_students_count+1;
  end loop;

  update public.academic_year_closures
     set status='transition_ready',updated_by=auth.uid(),updated_at=now()
   where id=p_closure_id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    p_closure_id,'academic_year_closure',p_closure_id::text,'academic_year_transition_materialized',
    jsonb_build_object('status','archived'),
    jsonb_build_object(
      'status','transition_ready','current_year_enrollments',v_enrollment_count,
      'official_grade_records',v_grade_count,'next_year_students',v_new_students_count,
      'finalists_without_next_enrollment',v_finalists_count,'other_outcomes_without_next_enrollment',v_skipped_count
    ),
    'Histórico Escolar materializado e matrículas do novo Ano Lectivo criadas transaccionalmente.',auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,'status','transition_ready','idempotent',false,
    'current_year_enrollments',v_enrollment_count,'official_grade_records',v_grade_count,
    'next_year_students',v_new_students_count,'finalists_without_next_enrollment',v_finalists_count,
    'other_outcomes_without_next_enrollment',v_skipped_count
  );
end;
$$;

create or replace function public.open_academic_year(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_closure public.academic_year_closures%rowtype;
  v_cfg_data jsonb;
  v_new_cfg jsonb;
  v_current_year text;
  v_results_count integer;
  v_current_enrollments_count integer;
  v_next_transitions_count integer;
  v_finalists_count integer;
  v_now_ms bigint;
  v_previous_status text;
  v_reconciled_after_open boolean := false;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode abrir o novo Ano Lectivo.';
  end if;

  select * into v_closure
  from public.academic_year_closures
  where id=p_closure_id
  for update;
  if not found then raise exception 'Processo anual não encontrado.'; end if;
  perform set_config('app.academic_year_test_closure_id',p_closure_id::text,true);

  select data into v_cfg_data
  from public.cfg
  where id='main'
  for update;
  if not found or jsonb_typeof(v_cfg_data->'v') is distinct from 'object' then
    raise exception 'As definições principais do sistema não estão disponíveis no Supabase.';
  end if;
  v_current_year := v_cfg_data #>> '{v,ano}';

  if v_closure.status='opened' then
    if v_current_year is distinct from v_closure.next_school_year then
      raise exception 'O processo já foi aberto, mas o ano activo da configuração foi alterado. Não será sobrescrito automaticamente.';
    end if;
    return jsonb_build_object(
      'closure_id',p_closure_id,'status','opened','idempotent',true,
      'previous_school_year',v_closure.school_year,'active_school_year',v_closure.next_school_year,
      'current_year_enrollments',(select count(*) from public.academic_history_enrollments e where e.school_year=v_closure.school_year and e.source_record_key like 'academic-year-closure:'||p_closure_id::text||':%'),
      'next_year_students',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.new_student_id is not null),
      'finalists_without_next_enrollment',(select count(*) from public.academic_year_transitions t where t.closure_id=p_closure_id and t.transition_type='finalist')
    );
  end if;

  if v_closure.status<>'archived' then
    raise exception 'O arquivo final verificado tem de estar concluído antes da abertura do novo Ano Lectivo.';
  end if;
  if v_closure.previous_version_id is not null then
    select status into v_previous_status from public.academic_year_closures where id=v_closure.previous_version_id;
    if v_previous_status='opened' and v_current_year=v_closure.next_school_year then
      v_reconciled_after_open := true;
    end if;
  end if;
  if v_current_year is distinct from v_closure.school_year and not v_reconciled_after_open then
    raise exception 'O ano activo nas definições (%), não corresponde ao ano de origem (%). Actualize ou reveja a configuração antes de abrir o novo ano.',v_current_year,v_closure.school_year;
  end if;
  if not exists (
    select 1 from public.academic_year_archives a
    where a.closure_id=p_closure_id and a.archive_status='verified'
  ) then
    raise exception 'A abertura exige o arquivo integral verificado.';
  end if;

  select count(*) into v_results_count
  from public.academic_year_results
  where closure_id=p_closure_id;
  if v_results_count=0 then
    raise exception 'Não existem resultados anuais consolidados.';
  end if;

  select count(*) into v_current_enrollments_count
  from public.academic_history_enrollments e
  where e.school_year=v_closure.school_year
    and e.source_record_key like 'academic-year-closure:'||p_closure_id::text||':%';
  if v_current_enrollments_count<>v_results_count then
    raise exception 'O Histórico Escolar do ano de origem está incompleto (% matrículas para % resultados).',v_current_enrollments_count,v_results_count;
  end if;

  if exists (select 1 from public.academic_year_identity_reviews i where i.closure_id=p_closure_id and i.review_status='pending')
     or exists (select 1 from public.academic_year_results r where r.closure_id=p_closure_id and (r.identity_status not in ('linked','created_new') or r.final_status in ('recurso','por_apurar'))) then
    raise exception 'Ainda existem identidades ou resultados por resolver.';
  end if;

  if exists (
    select 1
    from public.academic_year_transitions t
    join public.academic_year_results r
      on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
    left join public.academic_history_student_links l
      on l.current_student_id=t.new_student_id
     and l.current_school_year=v_closure.next_school_year
     and l.academic_student_id=r.academic_student_id
    left join public.academic_history_enrollments e
      on e.academic_student_id=r.academic_student_id
     and e.class_code=t.to_class
     and e.school_year=v_closure.next_school_year
    left join public.alunos a
      on a.id=t.new_student_id
     and a.data->>'anoLectivo'=v_closure.next_school_year
     and a.data->>'classe'=t.to_class
    where t.closure_id=p_closure_id
      and t.transition_type in ('promote','repeat')
      and (t.new_student_id is null or l.id is null or e.id is null or a.id is null)
  ) then
    raise exception 'Existem alunos autorizados sem registo operacional, ligação histórica ou matrícula no novo ano.';
  end if;

  if exists (
    select 1
    from public.academic_year_transitions t
    join public.academic_year_results r
      on r.closure_id=t.closure_id and r.current_student_id=t.current_student_id
    where t.closure_id=p_closure_id
      and t.transition_type not in ('promote','repeat')
      and (
        t.new_student_id is not null
        or exists (select 1 from public.academic_history_student_links l where l.academic_student_id=r.academic_student_id and l.current_school_year=v_closure.next_school_year)
        or exists (select 1 from public.academic_history_enrollments e where e.academic_student_id=r.academic_student_id and e.school_year=v_closure.next_school_year)
        or exists (
          select 1 from public.alunos current_row
          join public.alunos next_row
            on next_row.data->>'masterId'=current_row.data->>'masterId'
           and next_row.data->>'anoLectivo'=v_closure.next_school_year
          where current_row.id=r.current_student_id
            and nullif(current_row.data->>'masterId','') is not null
        )
      )
  ) or exists (
    select 1 from public.academic_year_transitions t
    where t.closure_id=p_closure_id
      and (t.review_status='pending' or t.transition_type in ('manual_review','pending'))
  ) then
    raise exception 'Existem destinos indevidos, finalistas matriculados ou revisões pendentes.';
  end if;

  select count(*) into v_next_transitions_count
  from public.academic_year_transitions
  where closure_id=p_closure_id and transition_type in ('promote','repeat') and new_student_id is not null;

  select count(*) into v_finalists_count
  from public.academic_year_transitions
  where closure_id=p_closure_id and transition_type='finalist';

  v_now_ms := floor(extract(epoch from clock_timestamp())*1000)::bigint;
  v_new_cfg := v_cfg_data;
  if not v_reconciled_after_open then
    v_new_cfg := jsonb_set(
      jsonb_set(v_cfg_data,'{v,ano}',to_jsonb(v_closure.next_school_year),true),
      '{_updatedAt}',to_jsonb(v_now_ms),true
    );
    update public.cfg set data=v_new_cfg,updated_at=now() where id='main';
  end if;

  update public.academic_year_closures
     set status='opened',opened_at=now(),updated_by=auth.uid(),updated_at=now()
   where id=p_closure_id;

  insert into public.academic_year_audit_log
    (closure_id,entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values (
    p_closure_id,'academic_year_closure',p_closure_id::text,case when v_reconciled_after_open then 'academic_year_reconciled' else 'academic_year_opened' end,
    jsonb_build_object('active_school_year',v_current_year,'status','transition_ready'),
    jsonb_build_object(
      'active_school_year',v_closure.next_school_year,'status','opened',
      'current_year_enrollments',v_current_enrollments_count,
      'next_year_students',v_next_transitions_count,
      'finalists_without_next_enrollment',v_finalists_count,
      'cfg_updated_at_ms',v_now_ms
    ),
    'Abertura explícita do novo Ano Lectivo depois da verificação do arquivo, Histórico Escolar e matrículas.',auth.uid()
  );

  return jsonb_build_object(
    'closure_id',p_closure_id,'status','opened','idempotent',false,
    'previous_school_year',v_closure.school_year,'active_school_year',v_closure.next_school_year,
    'current_year_enrollments',v_current_enrollments_count,
    'next_year_students',v_next_transitions_count,
    'finalists_without_next_enrollment',v_finalists_count
  );
end;
$$;

create or replace function private.refresh_academic_year_test_snapshot_after_identity_review()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.academic_year_test_snapshots s
    where s.closure_id=new.closure_id
      and s.is_test=true
      and s.snapshot_status in ('prepared','sealed','blocked')
  ) then
    update public.academic_year_closures
       set updated_at=now()
     where id=new.closure_id
       and status<>'rolled_back';
  end if;
  return new;
end;
$$;

revoke all on function private.refresh_academic_year_test_snapshot_after_identity_review() from public,anon;

drop trigger if exists academic_year_test_snapshot_after_identity_review on public.academic_year_identity_reviews;
create trigger academic_year_test_snapshot_after_identity_review
  after update on public.academic_year_identity_reviews
  for each row execute function private.refresh_academic_year_test_snapshot_after_identity_review();

create or replace function public.get_academic_year_test_state(p_closure_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_state jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode consultar o estado da reversão experimental.';
  end if;

  select jsonb_build_object(
    'is_test',s.is_test,
    'snapshot_status',s.snapshot_status,
    'sealed_at',s.sealed_at,
    'rolled_back_at',s.rolled_back_at,
    'blocked_reason',s.blocked_reason
  ) into v_state
  from public.academic_year_test_snapshots s
  where s.closure_id=p_closure_id;

  return coalesce(v_state,jsonb_build_object('is_test',false,'snapshot_status',null));
end;
$$;

revoke all on function public.get_academic_year_test_state(uuid) from public,anon;
grant execute on function public.get_academic_year_test_state(uuid) to authenticated;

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
  if v_closure.status not in ('draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened') then
    raise exception 'A reversão não é permitida neste estado do encerramento: %.',v_closure.status;
  end if;

  select * into v_snapshot
  from public.academic_year_test_snapshots
  where closure_id=p_closure_id
  for update;
  if not found or not v_snapshot.is_test or v_snapshot.snapshot_status<>'sealed' or v_snapshot.after_snapshot is null then
    raise exception 'Não existe uma fotografia experimental posterior íntegra. A reversão foi bloqueada.';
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
  perform set_config('app.academic_year_test_closure_id',p_closure_id::text,true);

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

  update public.academic_year_archives
     set is_test_archive=true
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
