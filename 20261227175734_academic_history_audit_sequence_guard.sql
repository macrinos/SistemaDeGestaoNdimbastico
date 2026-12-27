-- Keep the academic-history audit identity sequence ahead of all existing IDs.
-- The statement trigger serializes audit inserts and repairs old drift before
-- PostgreSQL evaluates the identity default for any row in the statement.
create or replace function private.sge_prepare_academic_history_audit_log_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sequence regclass;
  v_sequence_last bigint;
  v_max_id bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sge:academic_history_audit_log:identity', 0)
  );

  v_sequence := pg_catalog.pg_get_serial_sequence(
    'public.academic_history_audit_log',
    'id'
  )::regclass;

  if v_sequence is null then
    raise exception 'A sequência de academic_history_audit_log.id não foi encontrada.';
  end if;

  execute pg_catalog.format('select last_value from %s', v_sequence)
    into v_sequence_last;

  select coalesce(max(id), 0)
    into v_max_id
    from public.academic_history_audit_log;

  if v_max_id > coalesce(v_sequence_last, 0) then
    perform pg_catalog.setval(v_sequence, v_max_id, true);
  end if;

  return null;
end;
$function$;

-- Also advance the sequence when a restore explicitly supplies identity IDs.
create or replace function private.sge_advance_academic_history_audit_log_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sequence regclass;
  v_sequence_last bigint;
begin
  v_sequence := pg_catalog.pg_get_serial_sequence(
    'public.academic_history_audit_log',
    'id'
  )::regclass;

  if v_sequence is null then
    raise exception 'A sequência de academic_history_audit_log.id não foi encontrada.';
  end if;

  execute pg_catalog.format('select last_value from %s', v_sequence)
    into v_sequence_last;

  if new.id > coalesce(v_sequence_last, 0) then
    perform pg_catalog.setval(v_sequence, new.id, true);
  end if;

  return new;
end;
$function$;

revoke all on function private.sge_prepare_academic_history_audit_log_identity()
  from public, anon, authenticated;
revoke all on function private.sge_advance_academic_history_audit_log_identity()
  from public, anon, authenticated;

drop trigger if exists sge_prepare_academic_history_audit_log_identity
  on public.academic_history_audit_log;
create trigger sge_prepare_academic_history_audit_log_identity
before insert on public.academic_history_audit_log
for each statement
execute function private.sge_prepare_academic_history_audit_log_identity();

drop trigger if exists sge_advance_academic_history_audit_log_identity
  on public.academic_history_audit_log;
create trigger sge_advance_academic_history_audit_log_identity
before insert on public.academic_history_audit_log
for each row
execute function private.sge_advance_academic_history_audit_log_identity();

-- One-time repair for databases that already contain imported identity values.
do $repair$
declare
  v_sequence regclass;
  v_sequence_last bigint;
  v_max_id bigint;
begin
  lock table public.academic_history_audit_log in share row exclusive mode;

  v_sequence := pg_catalog.pg_get_serial_sequence(
    'public.academic_history_audit_log',
    'id'
  )::regclass;

  if v_sequence is null then
    raise exception 'A sequência de academic_history_audit_log.id não foi encontrada.';
  end if;

  execute pg_catalog.format('select last_value from %s', v_sequence)
    into v_sequence_last;

  select coalesce(max(id), 0)
    into v_max_id
    from public.academic_history_audit_log;

  perform pg_catalog.setval(
    v_sequence,
    greatest(coalesce(v_sequence_last, 1), coalesce(v_max_id, 0)),
    true
  );
end;
$repair$;
