-- Regra de segurança para alunos reprovados que surgem numa classe superior no ano seguinte.
-- Mantém o vínculo de identidade, mas impede que a progressão seja tratada como aprovada.

create or replace function private.flag_failed_student_advanced_enrollment()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  v_start_year integer;
  v_previous_year text;
  v_previous public.academic_history_enrollments%rowtype;
  v_next_class text;
  v_flagged boolean:=false;
begin
  if new.school_year !~ '^[0-9]{4}/[0-9]{4}$' then
    return new;
  end if;
  v_start_year:=substring(new.school_year from '^([0-9]{4})/')::integer;
  if v_start_year<=1900 then return new; end if;
  v_previous_year:=(v_start_year-1)::text||'/'||v_start_year::text;

  select * into v_previous
  from public.academic_history_enrollments e
  where e.academic_student_id=new.academic_student_id
    and e.school_year=v_previous_year
  order by e.attempt_number desc,e.updated_at desc
  limit 1;

  if not found then return new; end if;

  v_next_class:=case v_previous.class_code
    when '7' then '8'
    when '8' then '9'
    when 'EJA1' then 'EJA2'
    else null
  end;

  if v_previous.final_status='reprovado' and new.class_code=v_next_class then
    new.final_status:='por_apurar';
    if coalesce(new.final_observation,'') not ilike '%VERIFICAR ALUNO%' then
      new.final_observation:=concat_ws(' · ',nullif(trim(new.final_observation),''),'VERIFICAR ALUNO');
    end if;
    v_flagged:=true;
  elsif v_previous.final_status='reprovado' and new.class_code=v_previous.class_code then
    new.attempt_number:=greatest(new.attempt_number,v_previous.attempt_number+1);
  end if;

  if v_flagged then
    update public.alunos a
       set data=jsonb_set(coalesce(a.data,'{}'::jsonb),'{academicRosterReview}','"VERIFICAR ALUNO"'::jsonb,true)
      from public.academic_history_student_links l
     where l.academic_student_id=new.academic_student_id
       and l.current_school_year=new.school_year
       and l.current_student_id=a.id;

    insert into public.academic_history_audit_log(
      entity_type,entity_id,action,after_data,reason,actor_id
    ) values(
      'academic_history_enrollment',new.id::text,'created',
      jsonb_build_object('school_year',new.school_year,'class_code',new.class_code,
        'previous_school_year',v_previous.school_year,'previous_class_code',v_previous.class_code,
        'previous_final_status',v_previous.final_status,'final_status','por_apurar',
        'final_observation','VERIFICAR ALUNO'),
      'Aluno reprovado no ano anterior surge numa classe superior; progressão requer verificação administrativa.',
      auth.uid()
    );
  end if;
  return new;
end;
$$;

drop trigger if exists academic_history_flag_failed_student_advanced
  on public.academic_history_enrollments;
create trigger academic_history_flag_failed_student_advanced
before insert or update of academic_student_id,school_year,class_code
on public.academic_history_enrollments
for each row execute function private.flag_failed_student_advanced_enrollment();

revoke all on function private.flag_failed_student_advanced_enrollment() from public,anon;
