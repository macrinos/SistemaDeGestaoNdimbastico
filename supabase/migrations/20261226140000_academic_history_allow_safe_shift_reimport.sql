-- Permite reimportar a mesma turma quando só mudou o turno.
-- A decisão automática continua condicionada a uma identidade operacional única
-- e à coincidência exacta da turma; o cliente rejeita os restantes casos.

create or replace function public.get_academic_history_import_review_context(p_import_id uuid)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $function$
declare
 v_result jsonb;
begin
 if auth.uid() is null or not private.can_manage_academic_history() then
  raise exception 'Apenas a Administração ou a Secretaria podem consultar a revisão automática.';
 end if;

 select jsonb_build_object(
  'import',to_jsonb(i),
  'rows',coalesce(jsonb_agg(jsonb_build_object(
   'row_id',r.id,
   'candidates',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',c.id,'process_number',c.process_number,'full_name',c.full_name,
      'process_number_normalized',c.process_number_normalized,
      'full_name_normalized',c.full_name_normalized
    ) order by c.full_name)
    from (
     select s.* from public.academic_history_students s
     where (
      select count(distinct src.token)
      from regexp_split_to_table(coalesce(r.source_name_normalized,''),'[[:space:]]+') as src(token)
      where exists(
       select 1 from regexp_split_to_table(coalesce(s.full_name_normalized,''),'[[:space:]]+') as dst(token)
       where src.token=dst.token
        or (length(src.token)=1 and dst.token like src.token||'%')
        or (length(dst.token)=1 and src.token like dst.token||'%')
      )
     )>=2
    ) c
   ),'[]'::jsonb),
   'duplicates',coalesce((
    select jsonb_agg(jsonb_build_object(
     'student_id',s.id,'full_name',s.full_name,'enrollment_id',e.id,
     'source_file_name',e.source_file_name,'source_sheet',e.source_sheet,
     'source_row',e.source_row,'group_name',e.group_name,'shift',e.shift
    ) order by e.created_at desc)
    from public.academic_history_students s
    join public.academic_history_enrollments e on e.academic_student_id=s.id
    where s.full_name_normalized=r.source_name_normalized
     and (nullif(r.source_process_normalized,'') is null
       or s.process_number_normalized=r.source_process_normalized)
     and e.class_code=i.source_class_code and e.school_year=i.source_school_year
   ),'[]'::jsonb)
  ) order by r.source_sheet,r.source_row) filter(where r.id is not null),'[]'::jsonb)
 ) into v_result
 from public.academic_history_imports i
 left join public.academic_history_import_rows r on r.import_id=i.id
 where i.id=p_import_id group by i.id;

 if v_result is null then raise exception 'Importação não encontrada.'; end if;
 return v_result;
end;
$function$;

revoke all on function public.get_academic_history_import_review_context(uuid) from public,anon;
grant execute on function public.get_academic_history_import_review_context(uuid) to authenticated;
