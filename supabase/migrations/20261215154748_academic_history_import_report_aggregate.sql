-- Relatório agregado de importações do Histórico Escolar.
-- SECURITY INVOKER mantém as leituras sujeitas às permissões e políticas RLS do chamador.
create or replace function public.get_academic_history_import_report()
returns jsonb
language plpgsql
stable
security invoker
set search_path to 'public', 'private', 'pg_temp'
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar o relatório de importações.';
  end if;

  with row_stats as (
    select r.import_id,
      count(*)::integer as total,
      count(*) filter (where r.match_status = 'committed')::integer as copied,
      coalesce(jsonb_agg(jsonb_build_object(
        'name', coalesce(nullif(btrim(r.source_full_name), ''), 'Nome não registado'),
        'classCode', i.source_class_code,
        'group', coalesce(i.source_group, '—'),
        'year', i.source_school_year
      ) order by r.source_sheet, r.source_row) filter (
        where r.match_status = 'rejected'
          and r.review_note ilike '%Ignorado automaticamente: aluno não encontrado na lista actual do sistema%'
      ), '[]'::jsonb) as missing
    from public.academic_history_import_rows r
    join public.academic_history_imports i on i.id = r.import_id
    group by r.import_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'year', coalesce(i.source_school_year, ''),
    'classCode', coalesce(i.source_class_code, ''),
    'group', coalesce(i.source_group, ''),
    'shift', coalesce(i.source_shift, ''),
    'total', coalesce(rs.total, 0),
    'copied', coalesce(rs.copied, 0),
    'missing', coalesce(rs.missing, '[]'::jsonb)
  ) order by i.source_school_year, i.source_class_code, i.source_group, i.source_shift, i.created_at), '[]'::jsonb)
  into v_result
  from public.academic_history_imports i
  left join row_stats rs on rs.import_id = i.id;

  return v_result;
end;
$function$;

revoke all on function public.get_academic_history_import_report() from public, anon;
grant execute on function public.get_academic_history_import_report() to authenticated;
