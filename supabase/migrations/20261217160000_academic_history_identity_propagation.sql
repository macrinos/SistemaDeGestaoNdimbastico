-- Propagação controlada de correcções de identidade para registos operacionais posteriores.
-- Só actualiza campos que ainda correspondem ao valor histórico anterior; conflitos manuais são preservados.

create table if not exists public.academic_history_change_operational_snapshots (
  id uuid primary key default gen_random_uuid(),
  change_set_id uuid not null references public.academic_history_change_sets(id) on delete restrict,
  target_student_id text not null,
  school_year text not null,
  before_data jsonb not null,
  after_data jsonb not null,
  before_hash text not null,
  after_hash text not null,
  created_at timestamptz not null default now(),
  unique(change_set_id,target_student_id)
);

alter table public.academic_history_change_operational_snapshots enable row level security;
revoke all on table public.academic_history_change_operational_snapshots from public,anon,authenticated;
grant select on table public.academic_history_change_operational_snapshots to authenticated;
drop policy if exists academic_history_change_operational_snapshots_admin_read
  on public.academic_history_change_operational_snapshots;
create policy academic_history_change_operational_snapshots_admin_read
  on public.academic_history_change_operational_snapshots
  for select to authenticated using (private.is_admin());

create or replace function private.capture_later_operational_identity_snapshots()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  v_academic_student_id uuid;
  v_source jsonb;
  v_link record;
  v_before jsonb;
  v_after jsonb;
  v_key text;
  v_data_key text;
  v_old_value text;
  v_new_value text;
  v_current_value text;
  v_changed_fields integer;
begin
  if coalesce(new.patch->'student','{}'::jsonb)='{}'::jsonb then
    return new;
  end if;

  select academic_student_id into v_academic_student_id
  from public.academic_history_enrollments where id=new.enrollment_id;
  if not found then raise exception 'A identidade da matrícula histórica não foi encontrada para propagação.'; end if;
  select to_jsonb(s) into v_source
  from public.academic_history_students s where s.id=v_academic_student_id;
  if not found then raise exception 'A identidade central não foi encontrada para propagação.'; end if;

  for v_link in
    select l.current_student_id,l.current_school_year
    from public.academic_history_student_links l
    where l.academic_student_id=v_academic_student_id
      and l.current_school_year>new.school_year
    order by l.current_school_year,l.current_student_id
  loop
    select a.data into v_before from public.alunos a
    where a.id=v_link.current_student_id for share;
    if not found then continue; end if;
    v_after:=v_before;
    v_changed_fields:=0;

    for v_key in select jsonb_object_keys(new.patch->'student') loop
      v_data_key:=case v_key
        when 'full_name' then 'nome'
        when 'process_number' then 'processo'
        when 'birth_date' then 'dnasc'
        when 'sex' then 'sexo'
        else null end;
      if v_data_key is null then continue; end if;

      v_old_value:=v_source->>v_key;
      v_new_value:=case when jsonb_typeof(new.patch->'student'->v_key)='null'
        then null else new.patch->'student'->>v_key end;
      v_current_value:=v_before->>v_data_key;

      if v_current_value is not distinct from v_new_value then
        continue;
      elsif (not (v_before ? v_data_key) and v_old_value is not null)
         or v_current_value is not distinct from v_old_value then
        v_after:=v_after||jsonb_build_object(v_data_key,v_new_value);
        v_changed_fields:=v_changed_fields+1;
      else
        insert into public.academic_history_change_dependencies(
          change_set_id,enrollment_id,school_year,dependency_type,dependency_status,details
        ) values(
          new.id,
          (select e.id from public.academic_history_enrollments e
           where e.academic_student_id=v_academic_student_id and e.school_year=v_link.current_school_year
           order by e.attempt_number desc limit 1),
          v_link.current_school_year,
          'manual_override','manual_conflict',
          jsonb_build_object('target_student_id',v_link.current_student_id,
            'field',v_key,'operational_field',v_data_key,
            'historical_before',v_old_value,'operational_current',v_current_value,
            'proposed_value',v_new_value,
            'message','O campo foi alterado manualmente num ano posterior e não será sobrescrito.')
        );
      end if;
    end loop;

    if v_changed_fields>0 and v_after is distinct from v_before then
      insert into public.academic_history_change_operational_snapshots(
        change_set_id,target_student_id,school_year,before_data,after_data,before_hash,after_hash
      ) values(new.id,v_link.current_student_id,v_link.current_school_year,
        v_before,v_after,md5(v_before::text),md5(v_after::text));
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists academic_history_capture_later_operational_identity
  on public.academic_history_change_sets;
create trigger academic_history_capture_later_operational_identity
after insert on public.academic_history_change_sets
for each row when (new.status='previewed')
execute function private.capture_later_operational_identity_snapshots();

create or replace function private.recount_academic_history_correction_impact()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  v_conflicts integer;
  v_operational_records integer;
  v_impact jsonb;
begin
  if new.status<>'previewed' then return new; end if;
  select count(*)::integer into v_conflicts
  from public.academic_history_change_dependencies d
  where d.change_set_id=new.id and d.dependency_type='manual_override'
    and d.dependency_status='manual_conflict';
  select count(*)::integer into v_operational_records
  from public.academic_history_change_operational_snapshots s where s.change_set_id=new.id;
  v_impact:=coalesce(new.impact,'{}'::jsonb)||jsonb_build_object(
    'manual_override_conflicts',v_conflicts,
    'operational_identity_records_to_update',v_operational_records
  );
  if v_impact is distinct from new.impact then
    update public.academic_history_change_sets set impact=v_impact where id=new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists academic_history_recount_correction_impact
  on public.academic_history_change_sets;
create trigger academic_history_recount_correction_impact
after update of impact on public.academic_history_change_sets
for each row when (new.status='previewed')
execute function private.recount_academic_history_correction_impact();

create or replace function private.apply_or_rollback_operational_identity_snapshots()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  v_snapshot public.academic_history_change_operational_snapshots%rowtype;
  v_current jsonb;
  v_reason text;
  v_action text;
  v_before jsonb;
  v_after jsonb;
begin
  if not (
    (old.status='previewed' and new.status='applied')
    or (old.status='applied' and new.status='rolled_back')
  ) then
    return new;
  end if;
  select reason into v_reason from public.academic_history_change_sets where id=new.id;

  for v_snapshot in
    select * from public.academic_history_change_operational_snapshots
    where change_set_id=new.id order by school_year,target_student_id
  loop
    select data into v_current from public.alunos
    where id=v_snapshot.target_student_id for update;
    if not found then
      raise exception 'O registo operacional % deixou de existir; a correcção histórica não pode continuar.',v_snapshot.target_student_id;
    end if;

    if new.status='applied' then
      if v_current is distinct from v_snapshot.before_data then
        raise exception 'O registo operacional % mudou depois da pré-visualização. Faça nova análise.',v_snapshot.target_student_id;
      end if;
      v_before:=v_snapshot.before_data;
      v_after:=v_snapshot.after_data;
      v_action:='identity_propagated';
    else
      if v_current is distinct from v_snapshot.after_data then
        raise exception 'O registo operacional % foi novamente alterado depois da correcção. Reversão bloqueada.',v_snapshot.target_student_id;
      end if;
      v_before:=v_snapshot.after_data;
      v_after:=v_snapshot.before_data;
      v_action:='identity_propagation_rolled_back';
    end if;

    update public.alunos set data=v_after,updated_at=now()
    where id=v_snapshot.target_student_id;

    insert into public.academic_history_audit_log(
      entity_type,entity_id,action,before_data,after_data,reason,actor_id
    ) values('academic_history_operational_student',v_snapshot.target_student_id,
      v_action,v_before,v_after,coalesce(v_reason,'Correcção de identidade histórica.'),auth.uid());
  end loop;
  return new;
end;
$$;

drop trigger if exists academic_history_operational_identity_apply_rollback
  on public.academic_history_change_sets;
create trigger academic_history_operational_identity_apply_rollback
after update of status on public.academic_history_change_sets
for each row execute function private.apply_or_rollback_operational_identity_snapshots();

revoke all on function private.capture_later_operational_identity_snapshots() from public,anon;
revoke all on function private.recount_academic_history_correction_impact() from public,anon;
revoke all on function private.apply_or_rollback_operational_identity_snapshots() from public,anon;
