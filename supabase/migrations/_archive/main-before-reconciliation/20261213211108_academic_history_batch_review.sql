create or replace function public.get_academic_history_import_review_context(p_import_id uuid)
returns jsonb
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar a revisão automática.';
  end if;

  select jsonb_build_object(
    'import', to_jsonb(i),
    'rows', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'row_id', r.id,
          'candidates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', c.id,
              'process_number', c.process_number,
              'full_name', c.full_name,
              'process_number_normalized', c.process_number_normalized,
              'full_name_normalized', c.full_name_normalized
            ) order by
              case
                when c.process_number_normalized = r.source_process_normalized
                 and c.full_name_normalized = r.source_name_normalized then 0
                when c.process_number_normalized = r.source_process_normalized then 1
                when c.full_name_normalized = r.source_name_normalized then 2
                else 3
              end,
              c.full_name
            )
            from (
              select s.*
              from public.academic_history_students s
              where (
                (nullif(r.source_process_normalized, '') is not null
                  and s.process_number_normalized = r.source_process_normalized)
                or
                (nullif(r.source_name_normalized, '') is not null and (
                  s.full_name_normalized = r.source_name_normalized
                  or position(r.source_name_normalized in s.full_name_normalized) > 0
                  or position(s.full_name_normalized in r.source_name_normalized) > 0
                ))
              )
              order by
                case
                  when s.process_number_normalized = r.source_process_normalized
                   and s.full_name_normalized = r.source_name_normalized then 0
                  when s.process_number_normalized = r.source_process_normalized then 1
                  when s.full_name_normalized = r.source_name_normalized then 2
                  else 3
                end,
                s.full_name
              limit 30
            ) c
          ), '[]'::jsonb),
          'duplicates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'student_id', s.id,
              'full_name', s.full_name,
              'enrollment_id', e.id,
              'source_file_name', e.source_file_name,
              'source_sheet', e.source_sheet,
              'source_row', e.source_row
            ) order by e.created_at desc)
            from public.academic_history_students s
            join public.academic_history_enrollments e on e.academic_student_id = s.id
            where s.full_name_normalized = r.source_name_normalized
              and (nullif(r.source_process_normalized, '') is null
                   or s.process_number_normalized = r.source_process_normalized)
              and e.class_code = i.source_class_code
              and e.school_year = i.source_school_year
          ), '[]'::jsonb)
        )
        order by r.source_sheet, r.source_row
      ) filter (where r.id is not null),
      '[]'::jsonb
    )
  )
  into v_result
  from public.academic_history_imports i
  left join public.academic_history_import_rows r on r.import_id = i.id
  where i.id = p_import_id
  group by i.id;

  if v_result is null then
    raise exception 'Importação não encontrada.';
  end if;

  return v_result;
end;
$function$;

create or replace function public.review_academic_history_rows_bulk(
  p_import_id uuid,
  p_decisions jsonb
)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_decision jsonb;
  v_row_id uuid;
  v_action text;
  v_reviewed integer := 0;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem rever correspondências.';
  end if;

  if coalesce(jsonb_typeof(p_decisions), '') <> 'array' then
    raise exception 'As decisões automáticas têm de ser enviadas como uma lista.';
  end if;

  if not exists (
    select 1
    from public.academic_history_imports i
    where i.id = p_import_id and i.import_status = 'review'
  ) then
    raise exception 'Importação inexistente ou fora do estado de revisão.';
  end if;

  for v_decision in select value from jsonb_array_elements(p_decisions)
  loop
    v_row_id := nullif(v_decision->>'row_id', '')::uuid;
    v_action := v_decision->>'action';

    if v_row_id is null or coalesce(v_action, '') not in ('confirmed_existing', 'create_new') then
      raise exception 'Decisão automática inválida.';
    end if;

    if not exists (
      select 1 from public.academic_history_import_rows r
      where r.id = v_row_id
        and r.import_id = p_import_id
        and r.match_status in ('candidate', 'pending')
    ) then
      raise exception 'Uma das linhas já não pertence à importação ou já foi revista.';
    end if;

    perform public.review_academic_history_row(
      v_row_id,
      v_action,
      nullif(v_decision->>'student_id', '')::uuid,
      v_decision->'current_student',
      v_decision->'new_student',
      nullif(v_decision->>'note', '')
    );

    v_reviewed := v_reviewed + 1;
  end loop;

  return jsonb_build_object('reviewed_rows', v_reviewed);
end;
$function$;

revoke all on function public.get_academic_history_import_review_context(uuid) from public, anon;
revoke all on function public.review_academic_history_rows_bulk(uuid, jsonb) from public, anon;
grant execute on function public.get_academic_history_import_review_context(uuid) to authenticated;
grant execute on function public.review_academic_history_rows_bulk(uuid, jsonb) to authenticated;
