-- Mantém o relatório agregado da PR #76 sem perder o arquivo permanente da PR #80.
-- Os indicadores de transição são associados apenas à versão operacional actual:
-- versões antigas arquivadas não herdam o estado de matrículas de uma reimportação posterior.
-- Relatório unificado: cada versão da importação combina linhas activas e arquivadas.
-- Versões antigas continuam identificáveis mesmo quando o cabeçalho foi reutilizado.
create or replace function public.get_academic_history_import_report()
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, private, pg_temp
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_academic_history() then
    raise exception 'Apenas a Administração ou a Secretaria podem consultar o relatório de importações.';
  end if;

  with versions as (
    select
      i.row_archive_batch_id as version_id,
      i.id as source_import_id,
      i.file_name,
      i.source_school_year,
      i.source_class_code,
      i.source_group,
      i.source_shift,
      i.created_at as import_created_at,
      true as is_current
    from public.academic_history_imports i

    union all

    select
      a.archive_batch_id as version_id,
      min(a.source_import_id::text)::uuid as source_import_id,
      max(a.file_name) as file_name,
      max(a.source_school_year) as source_school_year,
      max(a.source_class_code) as source_class_code,
      max(a.source_group) as source_group,
      max(a.source_shift) as source_shift,
      max(a.import_created_at) as import_created_at,
      false as is_current
    from public.academic_history_import_row_archive a
    where not exists (
      select 1 from public.academic_history_imports i
      where i.row_archive_batch_id = a.archive_batch_id
    )
    group by a.archive_batch_id
  ),
  all_rows as (
    select
      i.row_archive_batch_id as version_id,
      i.id as source_import_id,
      i.file_name,
      r.source_sheet,
      r.source_row,
      r.source_process_number,
      r.source_full_name,
      r.match_status,
      r.review_note
    from public.academic_history_import_rows r
    join public.academic_history_imports i on i.id = r.import_id

    union all

    select
      a.archive_batch_id as version_id,
      a.source_import_id,
      a.file_name,
      a.source_sheet,
      a.source_row,
      a.source_process_number,
      a.source_full_name,
      a.match_status,
      a.review_note
    from public.academic_history_import_row_archive a
  ),
  row_stats as (
    select
      r.version_id,
      count(*)::integer as total,
      count(*) filter (where r.match_status='committed')::integer as copied,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'classCode',v.source_class_code,
        'group',coalesce(v.source_group,'—'),
        'year',v.source_school_year
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status='rejected'
          and r.review_note ilike '%Ignorado automaticamente: aluno não encontrado na lista actual do sistema%'
      ),'[]'::jsonb) as missing,
      coalesce(jsonb_agg(jsonb_build_object(
        'sourceRow',r.source_row,
        'sourceSheet',r.source_sheet,
        'processNumber',coalesce(r.source_process_number,''),
        'name',coalesce(nullif(btrim(r.source_full_name),''),'Nome não registado'),
        'status',coalesce(r.match_status,'<NULL>'),
        'reason',coalesce(nullif(btrim(r.review_note),''),'Sem motivo registado'),
        'fileName',r.file_name,
        'importId',r.source_import_id
      ) order by r.source_sheet,r.source_row) filter (
        where r.match_status is distinct from 'committed'
      ),'[]'::jsonb) as exceptions
    from all_rows r
    join versions v on v.version_id = r.version_id
    group by r.version_id
  ),
  status_stats as (
    select grouped.version_id,
      jsonb_object_agg(grouped.status_key,grouped.amount) as status_counts
    from (
      select version_id,coalesce(match_status,'<NULL>') as status_key,count(*)::integer as amount
      from all_rows
      group by version_id,coalesce(match_status,'<NULL>')
    ) grouped
    group by grouped.version_id
  ),
  enrollment_stats as (
    select e.import_id,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(s.full_name),''),'Identidade histórica sem nome'),
        'classCode',e.class_code,
        'group',coalesce(e.group_name,'—'),
        'year',e.school_year,
        'status','Não Transita'
      ) order by s.full_name) filter (
        where lower(btrim(coalesce(e.final_status,''))) in ('reprovado','não transita','nao transita')
           or lower(btrim(coalesce(e.final_observation,''))) in ('não transita','nao transita','reprovado')
      ),'[]'::jsonb) as blocked,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',coalesce(nullif(btrim(s.full_name),''),'Identidade histórica sem nome'),
        'classCode',e.class_code,
        'group',coalesce(e.group_name,'—'),
        'year',e.school_year,
        'status',coalesce(nullif(btrim(e.final_observation),''),nullif(btrim(e.final_status),''),'Situação não registada')
      ) order by s.full_name) filter (
        where (nullif(btrim(e.final_status),'') is null
          or lower(btrim(e.final_status)) in ('por_apurar','recurso'))
          and not (
            lower(btrim(coalesce(e.final_status,''))) in ('reprovado','não transita','nao transita')
            or lower(btrim(coalesce(e.final_observation,''))) in ('não transita','nao transita','reprovado')
          )
      ),'[]'::jsonb) as indeterminate
    from public.academic_history_enrollments e
    left join public.academic_history_students s on s.id=e.academic_student_id
    where e.import_id is not null
    group by e.import_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.version_id,
    'sourceImportId',v.source_import_id,
    'fileName',v.file_name,
    'year',coalesce(v.source_school_year,''),
    'classCode',coalesce(v.source_class_code,''),
    'group',coalesce(v.source_group,''),
    'shift',coalesce(v.source_shift,''),
    'total',coalesce(rs.total,0),
    'copied',coalesce(rs.copied,0),
    'missing',coalesce(rs.missing,'[]'::jsonb),
    'statusCounts',coalesce(ss.status_counts,'{}'::jsonb),
    'exceptions',coalesce(rs.exceptions,'[]'::jsonb),
    'blocked',case when v.is_current then coalesce(es.blocked,'[]'::jsonb) else '[]'::jsonb end,
    'indeterminate',case when v.is_current then coalesce(es.indeterminate,'[]'::jsonb) else '[]'::jsonb end
  ) order by v.source_school_year,v.source_class_code,v.source_group,v.source_shift,v.import_created_at),'[]'::jsonb)
  into v_result
  from versions v
  left join row_stats rs on rs.version_id=v.version_id
  left join status_stats ss on ss.version_id=v.version_id
  left join enrollment_stats es on es.import_id=v.source_import_id and v.is_current;

  return v_result;
end;
$function$;

revoke all on function public.get_academic_history_import_report() from public, anon;
grant execute on function public.get_academic_history_import_report() to authenticated;

