-- Preserva o Director de Turma associado a cada matrícula histórica.
-- A coluna é aditiva: importações antigas e registos sem fonte continuam válidos.
alter table public.academic_history_enrollments
  add column if not exists director_name text;

-- O encerramento anual grava a associação em academic_year_results.result_data.
-- A chave de origem liga a matrícula ao resultado exacto do mesmo aluno/fecho.
create or replace function public.set_academic_history_enrollment_director_name()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_director_name text;
begin
  if new.source_record_key like 'academic-year-closure:%' then
    select nullif(btrim(r.result_data->>'director_name'),'')
      into v_director_name
    from public.academic_year_results r
    where new.source_record_key =
      'academic-year-closure:' || r.closure_id::text || ':' || r.current_student_id::text
    limit 1;

    -- Um resultado sem nome não apaga um nome histórico já existente.
    if v_director_name is not null then
      new.director_name := v_director_name;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists academic_history_enrollment_director_name
  on public.academic_history_enrollments;

create trigger academic_history_enrollment_director_name
before insert or update of source_record_key
on public.academic_history_enrollments
for each row
execute function public.set_academic_history_enrollment_director_name();

revoke all on function public.set_academic_history_enrollment_director_name() from public, anon;
grant execute on function public.set_academic_history_enrollment_director_name() to authenticated;
