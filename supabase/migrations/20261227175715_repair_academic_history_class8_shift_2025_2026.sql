-- Recuperação controlada do turno da 8.ª classe (2025/2026), turmas B–K.
-- A operação é invocada pela sessão autenticada da aplicação, nunca por SQL administrativo.
-- Mantém IDs, metadados, matrículas e classificações; altera apenas academic_history_enrollments.shift.

create or replace function public.sge_repair_academic_history_class8_2025_2026_shift()
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_group text;
  v_import_count integer;
  v_import public.academic_history_imports%rowtype;
  v_total integer;
  v_morning integer;
  v_afternoon integer;
  v_unmatched integer;
  v_updated integer := 0;
  v_group_updated integer;
  v_row record;
  v_results jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem corrigir turnos do Histórico Escolar.'
      using errcode = '42501';
  end if;

  -- Respeitar o bloqueio de operações definido pelo Administrador VIP.
  -- O trigger da tabela continua a validar o cabeçalho x-sge-generation.
  perform public.sge_check_log_operation('academic_history_write');
  perform set_config('sge.academic_history_write_checked', 'academic_history_write', true);

  foreach v_group in array array['B','C','D','E','F','G','H','I','J','K'] loop
    select count(*) into v_import_count
    from public.academic_history_imports i
    where i.import_status = 'committed'
      and i.source_school_year = '2025/2026'
      and i.source_class_code = '8'
      and upper(btrim(coalesce(i.source_group,''))) = v_group
      and lower(btrim(coalesce(i.source_shift,''))) = lower('Manhã');

    if v_import_count <> 1 then
      raise exception 'A turma % não tem exactamente uma importação committed de 8.ª classe/2025/2026/Manhã; operação cancelada.', v_group;
    end if;

    select * into v_import
    from public.academic_history_imports i
    where i.import_status = 'committed'
      and i.source_school_year = '2025/2026'
      and i.source_class_code = '8'
      and upper(btrim(coalesce(i.source_group,''))) = v_group
      and lower(btrim(coalesce(i.source_shift,''))) = lower('Manhã')
    for update;

    if not found or coalesce(v_import.accepted_rows,0) <= 0 then
      raise exception 'A importação committed da turma % não contém um total aceite válido.', v_group;
    end if;

    select
      count(*),
      count(*) filter (where lower(btrim(coalesce(e.shift,''))) = lower('Manhã')),
      count(*) filter (where lower(btrim(coalesce(e.shift,''))) = lower('Tarde'))
    into v_total, v_morning, v_afternoon
    from public.academic_history_enrollments e
    where e.import_id = v_import.id
      and e.school_year = '2025/2026'
      and e.class_code = '8'
      and upper(btrim(coalesce(e.group_name,''))) = v_group;

    if v_total <> v_import.accepted_rows then
      raise exception 'A turma % tem % matrículas associadas à importação, mas a importação declara % linhas aceites. Operação cancelada.',
        v_group, v_total, v_import.accepted_rows;
    end if;

    if v_total <> v_morning + v_afternoon then
      raise exception 'A turma % contém turnos inesperados; nenhuma alteração foi efectuada.', v_group;
    end if;

    select count(*) into v_unmatched
    from public.academic_history_enrollments e
    where e.school_year = '2025/2026'
      and e.class_code = '8'
      and upper(btrim(coalesce(e.group_name,''))) = v_group
      and e.import_id is distinct from v_import.id;

    if v_unmatched <> 0 then
      raise exception 'A turma % contém matrículas fora da importação committed validada. Operação cancelada.', v_group;
    end if;

    v_group_updated := 0;

    for v_row in
      select e.id, e.academic_student_id, e.group_name, e.shift
      from public.academic_history_enrollments e
      where e.import_id = v_import.id
        and e.school_year = '2025/2026'
        and e.class_code = '8'
        and upper(btrim(coalesce(e.group_name,''))) = v_group
        and lower(btrim(coalesce(e.shift,''))) = lower('Manhã')
      order by e.id
      for update
    loop
      update public.academic_history_enrollments
      set shift = 'Tarde'
      where id = v_row.id;

      if not found then
        raise exception 'Não foi possível actualizar a matrícula % da turma %.', v_row.id, v_group;
      end if;

      insert into public.academic_history_audit_log
        (entity_type, entity_id, action, before_data, after_data, reason, actor_id)
      values
        (
          'enrollment',
          v_row.id::text,
          'updated',
          jsonb_build_object(
            'academic_student_id', v_row.academic_student_id,
            'class_code', '8',
            'school_year', '2025/2026',
            'group_name', v_row.group_name,
            'shift', v_row.shift
          ),
          jsonb_build_object(
            'academic_student_id', v_row.academic_student_id,
            'class_code', '8',
            'school_year', '2025/2026',
            'group_name', v_row.group_name,
            'shift', 'Tarde'
          ),
          'Correcção autorizada do turno da 8.ª classe 2025/2026 — turma ' || v_group,
          auth.uid()
        );

      v_group_updated := v_group_updated + 1;
    end loop;

    v_updated := v_updated + v_group_updated;
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'group', v_group,
      'enrollments', v_total,
      'updated', v_group_updated,
      'already_tarde', v_afternoon
    ));
  end loop;

  return jsonb_build_object(
    'status', 'completed',
    'school_year', '2025/2026',
    'class_code', '8',
    'target_shift', 'Tarde',
    'groups', v_results,
    'enrollments_updated', v_updated,
    'grades_modified', 0
  );
end;
$function$;

revoke all on function public.sge_repair_academic_history_class8_2025_2026_shift() from public, anon;
grant execute on function public.sge_repair_academic_history_class8_2025_2026_shift() to authenticated;
