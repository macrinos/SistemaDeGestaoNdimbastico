-- Correcções retroactivas do Histórico Escolar: pré-visualização, aplicação versionada e reversão.
-- Não altera cfg/main, o roster operacional nem as matrículas próprias dos anos posteriores.

create table if not exists public.academic_history_change_sets (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.academic_history_enrollments(id) on delete restrict,
  school_year text not null,
  reason text not null check (length(trim(reason)) >= 10),
  idempotency_key text not null unique,
  status text not null default 'previewed'
    check (status in ('previewed','applied','rolled_back')),
  version integer not null default 1 check (version > 0),
  patch jsonb not null check (jsonb_typeof(patch)='object'),
  impact jsonb not null default '{}'::jsonb,
  requires_council_review boolean not null default false,
  council_review_status text not null default 'not_required'
    check (council_review_status in ('not_required','pending','ratified')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  rolled_back_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists academic_history_change_sets_enrollment_idx
  on public.academic_history_change_sets(enrollment_id, created_at desc);
create index if not exists academic_history_change_sets_year_idx
  on public.academic_history_change_sets(school_year, status, council_review_status);

create table if not exists public.academic_history_change_items (
  id uuid primary key default gen_random_uuid(),
  change_set_id uuid not null references public.academic_history_change_sets(id) on delete restrict,
  target_type text not null check (target_type in ('enrollment','grade','student')),
  target_id uuid not null,
  field_name text not null,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz not null default now(),
  unique(change_set_id,target_type,target_id,field_name)
);

create table if not exists public.academic_history_change_dependencies (
  id uuid primary key default gen_random_uuid(),
  change_set_id uuid not null references public.academic_history_change_sets(id) on delete restrict,
  enrollment_id uuid references public.academic_history_enrollments(id) on delete restrict,
  school_year text,
  dependency_type text not null check (dependency_type in ('later_enrollment','manual_override','council_review')),
  dependency_status text not null check (dependency_status in ('affected','manual_conflict','pending','resolved')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.academic_history_change_snapshots (
  id uuid primary key default gen_random_uuid(),
  change_set_id uuid not null references public.academic_history_change_sets(id) on delete restrict,
  target_type text not null check (target_type in ('enrollment','grade','student')),
  target_id uuid not null,
  before_data jsonb not null,
  after_data jsonb not null,
  before_hash text not null,
  after_hash text not null,
  created_at timestamptz not null default now(),
  unique(change_set_id,target_type,target_id)
);

do $rls$
declare t text;
begin
  foreach t in array array[
    'academic_history_change_sets',
    'academic_history_change_items',
    'academic_history_change_dependencies',
    'academic_history_change_snapshots'
  ] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on table public.%I from anon,authenticated',t);
    execute format('grant select on table public.%I to authenticated',t);
    execute format('drop policy if exists %I on public.%I',t||'_admin_read',t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.is_admin())',
      t||'_admin_read',t
    );
  end loop;
end;
$rls$;

create or replace function public.preview_academic_history_correction(
  p_enrollment_id uuid,
  p_patch jsonb,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enrollment public.academic_history_enrollments%rowtype;
  v_student public.academic_history_students%rowtype;
  v_grade public.academic_history_grades%rowtype;
  v_item jsonb;
  v_key text;
  v_grade_id uuid;
  v_grade_value numeric(5,2);
  v_enrollment_patch jsonb;
  v_student_patch jsonb;
  v_grades_patch jsonb;
  v_process_normalized text;
  v_requires_council boolean := false;
  v_change_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_later_count integer := 0;
  v_conflict_count integer := 0;
  v_operational_snapshots integer := 0;
  v_existing public.academic_history_change_sets%rowtype;
  v_later record;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode preparar correcções retroactivas.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'O motivo da correcção é obrigatório e deve ter pelo menos 10 caracteres.';
  end if;
  if nullif(trim(p_idempotency_key),'') is null or length(trim(p_idempotency_key))>160 then
    raise exception 'Chave de idempotência inválida.';
  end if;
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'A correcção deve ser um objecto JSON.';
  end if;
  if exists(select 1 from jsonb_object_keys(p_patch) as keys(key) where key not in ('student','enrollment','grades')) then
    raise exception 'A correcção contém campos não autorizados.';
  end if;

  select * into v_existing from public.academic_history_change_sets
   where idempotency_key=trim(p_idempotency_key) for update;
  if found then
    if v_existing.enrollment_id<>p_enrollment_id or v_existing.patch<>p_patch or v_existing.reason<>trim(p_reason) then
      raise exception 'A chave de idempotência já foi utilizada noutra correcção.';
    end if;
    return jsonb_build_object(
      'change_set_id',v_existing.id,'status',v_existing.status,'version',v_existing.version,
      'school_year',v_existing.school_year,'impact',v_existing.impact,
      'requires_council_review',v_existing.requires_council_review,'idempotent',true
    );
  end if;

  select * into v_enrollment from public.academic_history_enrollments
   where id=p_enrollment_id for share;
  if not found then raise exception 'Matrícula histórica não encontrada.'; end if;

  v_enrollment_patch:=coalesce(p_patch->'enrollment','{}'::jsonb);
  v_student_patch:=coalesce(p_patch->'student','{}'::jsonb);
  v_grades_patch:=coalesce(p_patch->'grades','[]'::jsonb);
  if jsonb_typeof(v_enrollment_patch) is distinct from 'object'
     or jsonb_typeof(v_student_patch) is distinct from 'object'
     or jsonb_typeof(v_grades_patch) is distinct from 'array' then
    raise exception 'Os campos student, enrollment e grades têm formatos inválidos.';
  end if;
  if not (p_patch ? 'student') and not (p_patch ? 'enrollment') and not (p_patch ? 'grades') then
    raise exception 'Não foram indicados campos para corrigir.';
  end if;

  select * into v_student from public.academic_history_students
   where id=v_enrollment.academic_student_id for share;
  if not found then raise exception 'Identidade histórica central não encontrada.'; end if;

  for v_key in select jsonb_object_keys(v_student_patch) loop
    if v_key not in ('full_name','process_number','birth_date','sex') then
      raise exception 'O campo de identidade % não pode ser corrigido por esta operação.',v_key;
    end if;
    if jsonb_typeof(v_student_patch->v_key) not in ('string','null') then
      raise exception 'O campo de identidade % deve ser texto ou nulo.',v_key;
    end if;
    if v_key='full_name' and (jsonb_typeof(v_student_patch->v_key)='null' or length(trim(v_student_patch->>v_key))=0) then
      raise exception 'O nome do aluno não pode ficar vazio.';
    end if;
    if v_key='full_name' and length(trim(v_student_patch->>v_key))>200 then
      raise exception 'O nome do aluno excede 200 caracteres.';
    end if;
    if v_key='process_number' and length(coalesce(v_student_patch->>v_key,''))>64 then
      raise exception 'O número de processo excede 64 caracteres.';
    end if;
    if v_key='birth_date' and jsonb_typeof(v_student_patch->v_key)='string' then
      perform (v_student_patch->>v_key)::date;
    end if;
    if v_key='sex' and length(coalesce(v_student_patch->>v_key,''))>20 then
      raise exception 'O campo sexo excede 20 caracteres.';
    end if;
  end loop;

  if v_student_patch ? 'process_number' then
    v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_student_patch->>'process_number','')),'[^a-z0-9]','','g'),'');
    if v_process_normalized is not null and exists(
      select 1 from public.academic_history_students s
      where s.id<>v_student.id and s.process_number_normalized=v_process_normalized
    ) then
      raise exception 'O número de processo indicado já está associado a outro aluno no Histórico Escolar.';
    end if;
  end if;

  for v_key in select jsonb_object_keys(v_enrollment_patch) loop
    if v_key not in ('group_name','order_number','shift','foreign_language') then
      raise exception 'O campo de matrícula % não pode ser corrigido por esta operação.',v_key;
    end if;
    if jsonb_typeof(v_enrollment_patch->v_key) not in ('string','null') then
      raise exception 'O campo % deve ser texto ou nulo.',v_key;
    end if;
    if v_key='foreign_language' and jsonb_typeof(v_enrollment_patch->v_key)='string'
       and lower(v_enrollment_patch->>v_key) not in ('frances','ingles') then
      raise exception 'A língua estrangeira deve ser Francês, Inglês ou nula.';
    end if;
  end loop;

  if jsonb_array_length(v_grades_patch)>0 then
    v_requires_council:=true;
    for v_item in select value from jsonb_array_elements(v_grades_patch) loop
      if jsonb_typeof(v_item) is distinct from 'object'
         or nullif(v_item->>'grade_id','') is null
         or not (v_item ? 'grade_value') then
        raise exception 'Cada classificação deve indicar grade_id e grade_value.';
      end if;
      if jsonb_typeof(v_item->'grade_value') not in ('number','null') then
        raise exception 'A classificação deve ser um número entre 0 e 20 ou nula.';
      end if;
      if jsonb_typeof(v_item->'grade_value')='number'
         and (v_item->>'grade_value')::numeric not between 0 and 20 then
        raise exception 'As classificações têm de estar entre 0 e 20.';
      end if;
      v_grade_id:=(v_item->>'grade_id')::uuid;
      select * into v_grade from public.academic_history_grades
       where id=v_grade_id and enrollment_id=p_enrollment_id;
      if not found then raise exception 'A classificação % não pertence à matrícula seleccionada.',v_grade_id; end if;
      if v_grade.grade_type not in ('MT1','MT2','MT3','MFD','NE','REC') then
        raise exception 'O tipo de classificação % não pode ser corrigido nesta operação.',v_grade.grade_type;
      end if;
    end loop;
  end if;

  if not exists (
    select 1 from jsonb_each(v_student_patch) p
    where to_jsonb(v_student)->p.key is distinct from p.value
  ) and not exists (
    select 1 from jsonb_each(v_enrollment_patch) p
    where to_jsonb(v_enrollment)->p.key is distinct from p.value
  ) and not exists (
    select 1 from jsonb_array_elements(v_grades_patch) as grade_items(item)
    join public.academic_history_grades current_grade on current_grade.id=(item->>'grade_id')::uuid
    where current_grade.grade_value is distinct from nullif(item->>'grade_value','')::numeric
  ) then
    raise exception 'A correcção não altera nenhum valor.';
  end if;

  insert into public.academic_history_change_sets(
    enrollment_id,school_year,reason,idempotency_key,status,version,patch,
    requires_council_review,council_review_status,created_by
  ) values (
    p_enrollment_id,v_enrollment.school_year,trim(p_reason),trim(p_idempotency_key),
    'previewed',1,p_patch,v_requires_council,
    case when v_requires_council then 'pending' else 'not_required' end,auth.uid()
  ) returning id into v_change_id;

  if v_student_patch <> '{}'::jsonb then
    v_before:=to_jsonb(v_student);
    v_after:=v_before||v_student_patch;
    if v_student_patch ? 'full_name' then
      v_after:=v_after||jsonb_build_object('full_name_normalized',regexp_replace(lower(trim(v_student_patch->>'full_name')),'[^a-z0-9]+',' ','g'));
    end if;
    if v_student_patch ? 'process_number' then
      v_after:=v_after||jsonb_build_object('process_number_normalized',nullif(regexp_replace(lower(coalesce(v_student_patch->>'process_number','')),'[^a-z0-9]','','g'),''));
    end if;
    insert into public.academic_history_change_snapshots(
      change_set_id,target_type,target_id,before_data,after_data,before_hash,after_hash
    ) values(v_change_id,'student',v_student.id,v_before,v_after,md5(v_before::text),md5(v_after::text));
    for v_key in select jsonb_object_keys(v_student_patch) loop
      insert into public.academic_history_change_items(change_set_id,target_type,target_id,field_name,before_value,after_value)
      values(v_change_id,'student',v_student.id,v_key,v_before->v_key,v_after->v_key);
    end loop;
  end if;

  v_before:=to_jsonb(v_enrollment);
  v_after:=v_before||v_enrollment_patch;
  if v_enrollment_patch ? 'order_number' then
    v_after:=v_after||jsonb_build_object(
      'order_number_source',case when jsonb_typeof(v_enrollment_patch->'order_number')='null' then null else 'manual' end
    );
  end if;
  insert into public.academic_history_change_snapshots(
    change_set_id,target_type,target_id,before_data,after_data,before_hash,after_hash
  ) values(v_change_id,'enrollment',p_enrollment_id,v_before,v_after,md5(v_before::text),md5(v_after::text));

  for v_key in select jsonb_object_keys(v_enrollment_patch) loop
    insert into public.academic_history_change_items(change_set_id,target_type,target_id,field_name,before_value,after_value)
    values(v_change_id,'enrollment',p_enrollment_id,v_key,v_before->v_key,v_after->v_key);
  end loop;

  for v_item in select value from jsonb_array_elements(v_grades_patch) loop
    v_grade_id:=(v_item->>'grade_id')::uuid;
    select * into v_grade from public.academic_history_grades where id=v_grade_id and enrollment_id=p_enrollment_id;
    v_before:=to_jsonb(v_grade);
    v_after:=v_before||jsonb_build_object(
      'grade_value',v_item->'grade_value',
      'raw_value',case when jsonb_typeof(v_item->'grade_value')='null' then null else v_item->>'grade_value' end,
      'grade_source','manual'
    );
    insert into public.academic_history_change_snapshots(
      change_set_id,target_type,target_id,before_data,after_data,before_hash,after_hash
    ) values(v_change_id,'grade',v_grade_id,v_before,v_after,md5(v_before::text),md5(v_after::text));
    insert into public.academic_history_change_items(change_set_id,target_type,target_id,field_name,before_value,after_value)
    values(v_change_id,'grade',v_grade_id,'grade_value',v_before->'grade_value',v_after->'grade_value');
  end loop;

  for v_item in
    select to_jsonb(e) from public.academic_history_enrollments e
    where e.academic_student_id=v_enrollment.academic_student_id
      and e.id<>p_enrollment_id
      and substring(e.school_year from '^[0-9]{4}')::integer >
          substring(v_enrollment.school_year from '^[0-9]{4}')::integer
  loop
    v_later_count:=v_later_count+1;
    insert into public.academic_history_change_dependencies(
      change_set_id,enrollment_id,school_year,dependency_type,dependency_status,details
    ) values(
      v_change_id,(v_item->>'id')::uuid,v_item->>'school_year',
      'later_enrollment','affected',jsonb_build_object('class_code',v_item->>'class_code')
    );
  end loop;

  for v_item in select value from jsonb_array_elements(v_grades_patch) loop
    v_grade_id:=(v_item->>'grade_id')::uuid;
    select * into v_grade from public.academic_history_grades where id=v_grade_id;
    for v_later in
      select e.id,e.school_year,e.class_code
      from public.academic_history_enrollments e
      join public.academic_history_grades g on g.enrollment_id=e.id
      where e.academic_student_id=v_enrollment.academic_student_id
        and e.id<>p_enrollment_id
        and substring(e.school_year from '^[0-9]{4}')::integer >
            substring(v_enrollment.school_year from '^[0-9]{4}')::integer
        and g.discipline_code=v_grade.discipline_code
        and g.discipline_variant=v_grade.discipline_variant
        and g.grade_type=v_grade.grade_type
        and g.grade_source='manual'
        and g.grade_value is distinct from nullif(v_item->>'grade_value','')::numeric
    loop
      v_conflict_count:=v_conflict_count+1;
      insert into public.academic_history_change_dependencies(
        change_set_id,enrollment_id,school_year,dependency_type,dependency_status,details
      ) values(
        v_change_id,v_later.id,v_later.school_year,
        'manual_override','manual_conflict',
        jsonb_build_object('class_code',v_later.class_code,'grade_id',v_grade_id,'discipline_code',v_grade.discipline_code)
      );
    end loop;
  end loop;

  if v_requires_council then
    insert into public.academic_history_change_dependencies(
      change_set_id,enrollment_id,school_year,dependency_type,dependency_status,details
    ) values(
      v_change_id,p_enrollment_id,v_enrollment.school_year,
      'council_review','pending',jsonb_build_object('reason','Correcção de classificação exige revalidação do Conselho.')
    );
  end if;

  update public.academic_history_change_sets set impact=jsonb_build_object(
    'later_enrollments_affected',v_later_count,
    'manual_override_conflicts',v_conflict_count,
    'requires_council_review',v_requires_council
  ) where id=v_change_id;
  select count(*)::integer into v_conflict_count
  from public.academic_history_change_dependencies
  where change_set_id=v_change_id and dependency_type='manual_override'
    and dependency_status='manual_conflict';
  select count(*)::integer into v_operational_snapshots
  from public.academic_history_change_operational_snapshots where change_set_id=v_change_id;

  insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
  values('academic_history_correction',v_change_id::text,'created',
    jsonb_build_object('enrollment_id',p_enrollment_id,'school_year',v_enrollment.school_year,'patch',p_patch),
    trim(p_reason),auth.uid());

  return jsonb_build_object(
    'change_set_id',v_change_id,'status','previewed','version',1,
    'school_year',v_enrollment.school_year,
    'before',to_jsonb(v_enrollment),'patch',p_patch,
    'impact',jsonb_build_object(
      'later_enrollments_affected',v_later_count,
      'manual_override_conflicts',v_conflict_count,
      'operational_identity_records_to_update',v_operational_snapshots,
      'requires_council_review',v_requires_council
    ),
    'idempotent',false
  );
end;
$$;

create or replace function public.apply_academic_history_correction(
  p_change_set_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change public.academic_history_change_sets%rowtype;
  v_enrollment public.academic_history_enrollments%rowtype;
  v_snapshot public.academic_history_change_snapshots%rowtype;
  v_item jsonb;
  v_grade_id uuid;
  v_grade_value numeric(5,2);
  v_before jsonb;
  v_after jsonb;
  v_enrollment_patch jsonb;
  v_student_patch jsonb;
  v_process_normalized text;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode aplicar correcções retroactivas.';
  end if;
  select * into v_change from public.academic_history_change_sets where id=p_change_set_id for update;
  if not found then raise exception 'Conjunto de correcções não encontrado.'; end if;
  if v_change.status<>'previewed' or v_change.version<>p_expected_version then
    raise exception 'A pré-visualização está desactualizada ou já foi aplicada.';
  end if;
  select * into v_enrollment from public.academic_history_enrollments where id=v_change.enrollment_id for update;
  select * into v_snapshot from public.academic_history_change_snapshots
   where change_set_id=p_change_set_id and target_type='enrollment';
  if to_jsonb(v_enrollment) is distinct from v_snapshot.before_data then
    raise exception 'A matrícula foi alterada depois da pré-visualização. Faça nova análise.';
  end if;
  select * into v_snapshot from public.academic_history_change_snapshots
   where change_set_id=p_change_set_id and target_type='student';
  if found then
    select to_jsonb(s) into v_before from public.academic_history_students s where s.id=v_snapshot.target_id for update;
    if v_before is distinct from v_snapshot.before_data then
      raise exception 'A identidade do aluno foi alterada depois da pré-visualização. Faça nova análise.';
    end if;
  end if;
  for v_snapshot in
    select * from public.academic_history_change_snapshots
    where change_set_id=p_change_set_id and target_type='grade'
  loop
    select to_jsonb(g) into v_before from public.academic_history_grades g where g.id=v_snapshot.target_id for update;
    if v_before is distinct from v_snapshot.before_data then
      raise exception 'Uma classificação foi alterada depois da pré-visualização. Faça nova análise.';
    end if;
  end loop;

  v_student_patch:=coalesce(v_change.patch->'student','{}'::jsonb);
  if v_student_patch ? 'process_number' then
    v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_student_patch->>'process_number','')),'[^a-z0-9]','','g'),'');
    if v_process_normalized is not null then
      perform pg_advisory_xact_lock(hashtext(v_process_normalized));
      if exists(
        select 1 from public.academic_history_students s
        where s.id<>v_enrollment.academic_student_id
          and s.process_number_normalized=v_process_normalized
      ) then
        raise exception 'O número de processo indicado já está associado a outro aluno no Histórico Escolar.';
      end if;
    end if;
  end if;
  if v_student_patch <> '{}'::jsonb then
    update public.academic_history_students
    set full_name=case when v_student_patch ? 'full_name' then trim(v_student_patch->>'full_name') else full_name end,
        full_name_normalized=case when v_student_patch ? 'full_name' then regexp_replace(lower(trim(v_student_patch->>'full_name')),'[^a-z0-9]+',' ','g') else full_name_normalized end,
        process_number=case when v_student_patch ? 'process_number' then nullif(trim(v_student_patch->>'process_number'),'') else process_number end,
        process_number_normalized=case when v_student_patch ? 'process_number' then nullif(regexp_replace(lower(coalesce(v_student_patch->>'process_number','')),'[^a-z0-9]','','g'),'') else process_number_normalized end,
        birth_date=case when v_student_patch ? 'birth_date' then nullif(v_student_patch->>'birth_date','')::date else birth_date end,
        sex=case when v_student_patch ? 'sex' then nullif(trim(v_student_patch->>'sex'),'') else sex end,
        updated_at=now()
    where id=v_enrollment.academic_student_id;
  end if;

  v_enrollment_patch:=coalesce(v_change.patch->'enrollment','{}'::jsonb);
  update public.academic_history_enrollments
  set group_name=case when v_enrollment_patch ? 'group_name' then v_enrollment_patch->>'group_name' else group_name end,
      order_number=case when v_enrollment_patch ? 'order_number' then v_enrollment_patch->>'order_number' else order_number end,
      order_number_source=case when v_enrollment_patch ? 'order_number' then
        case when jsonb_typeof(v_enrollment_patch->'order_number')='null' then null else 'manual' end
        else order_number_source end,
      shift=case when v_enrollment_patch ? 'shift' then v_enrollment_patch->>'shift' else shift end,
      foreign_language=case when v_enrollment_patch ? 'foreign_language' then v_enrollment_patch->>'foreign_language' else foreign_language end,
      updated_at=now()
  where id=v_change.enrollment_id;

  for v_item in select value from jsonb_array_elements(coalesce(v_change.patch->'grades','[]'::jsonb)) loop
    v_grade_id:=(v_item->>'grade_id')::uuid;
    update public.academic_history_grades
    set grade_value=nullif(v_item->>'grade_value','')::numeric,
        raw_value=case when jsonb_typeof(v_item->'grade_value')='null' then null else v_item->>'grade_value' end,
        grade_source='manual'
    where id=v_grade_id and enrollment_id=v_change.enrollment_id;
  end loop;

  for v_snapshot in
    select * from public.academic_history_change_snapshots
    where change_set_id=p_change_set_id
  loop
    if v_snapshot.target_type='enrollment' then
      select to_jsonb(e) into v_after from public.academic_history_enrollments e where e.id=v_snapshot.target_id;
    elsif v_snapshot.target_type='grade' then
      select to_jsonb(g) into v_after from public.academic_history_grades g where g.id=v_snapshot.target_id;
    else
      select to_jsonb(s) into v_after from public.academic_history_students s where s.id=v_snapshot.target_id;
    end if;
    update public.academic_history_change_snapshots
       set after_data=v_after,after_hash=md5(v_after::text)
     where id=v_snapshot.id;
  end loop;

  update public.academic_history_change_sets
     set status='applied',version=version+1,applied_at=now(),updated_at=now()
   where id=p_change_set_id;

  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  select 'academic_history_correction',p_change_set_id::text,'corrected',
    jsonb_build_object('snapshots',(select jsonb_agg(jsonb_build_object('target_type',target_type,'target_id',target_id,'data',before_data)) from public.academic_history_change_snapshots where change_set_id=p_change_set_id)),
    jsonb_build_object('snapshots',(select jsonb_agg(jsonb_build_object('target_type',target_type,'target_id',target_id,'data',after_data)) from public.academic_history_change_snapshots where change_set_id=p_change_set_id)),
    v_change.reason,auth.uid();

  return jsonb_build_object(
    'change_set_id',p_change_set_id,'status','applied','version',v_change.version+1,
    'impact',v_change.impact,'requires_council_review',v_change.requires_council_review
  );
end;
$$;

create or replace function public.rollback_academic_history_correction(
  p_change_set_id uuid,
  p_expected_version integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change public.academic_history_change_sets%rowtype;
  v_snapshot public.academic_history_change_snapshots%rowtype;
  v_current jsonb;
  v_before jsonb;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode reverter correcções retroactivas.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'O motivo da reversão é obrigatório e deve ter pelo menos 10 caracteres.';
  end if;
  select * into v_change from public.academic_history_change_sets where id=p_change_set_id for update;
  if not found then raise exception 'Conjunto de correcções não encontrado.'; end if;
  if v_change.status<>'applied' or v_change.version<>p_expected_version then
    raise exception 'A correcção não está no estado/versionamento esperado para reversão.';
  end if;
  if v_change.council_review_status='ratified' then
    raise exception 'Uma correcção ratificada pelo Conselho não pode ser revertida por esta operação.';
  end if;

  for v_snapshot in
    select * from public.academic_history_change_snapshots
    where change_set_id=p_change_set_id
  loop
    if v_snapshot.target_type='enrollment' then
      select to_jsonb(e) into v_current from public.academic_history_enrollments e where e.id=v_snapshot.target_id for update;
    elsif v_snapshot.target_type='grade' then
      select to_jsonb(g) into v_current from public.academic_history_grades g where g.id=v_snapshot.target_id for update;
    else
      select to_jsonb(s) into v_current from public.academic_history_students s where s.id=v_snapshot.target_id for update;
    end if;
    if v_current is distinct from v_snapshot.after_data then
      raise exception 'O registo % foi novamente alterado depois da correcção. Reversão bloqueada para evitar perda de dados.',v_snapshot.target_id;
    end if;
  end loop;

  for v_snapshot in
    select * from public.academic_history_change_snapshots
    where change_set_id=p_change_set_id
  loop
    v_before:=v_snapshot.before_data;
    if v_snapshot.target_type='enrollment' then
      update public.academic_history_enrollments
      set group_name=v_before->>'group_name',
          order_number=v_before->>'order_number',
          order_number_source=v_before->>'order_number_source',
          shift=v_before->>'shift',
          foreign_language=v_before->>'foreign_language',
          updated_at=now()
      where id=v_snapshot.target_id;
    elsif v_snapshot.target_type='grade' then
      update public.academic_history_grades
      set grade_value=nullif(v_before->>'grade_value','')::numeric,
          raw_value=v_before->>'raw_value',
          grade_source=v_before->>'grade_source'
      where id=v_snapshot.target_id;
    else
      update public.academic_history_students
      set full_name=v_before->>'full_name',
          full_name_normalized=v_before->>'full_name_normalized',
          process_number=v_before->>'process_number',
          process_number_normalized=v_before->>'process_number_normalized',
          birth_date=nullif(v_before->>'birth_date','')::date,
          sex=v_before->>'sex',
          updated_at=now()
      where id=v_snapshot.target_id;
    end if;
  end loop;

  update public.academic_history_change_sets
     set status='rolled_back',version=version+1,rolled_back_at=now(),updated_at=now(),
         council_review_status='not_required'
   where id=p_change_set_id;
  update public.academic_history_change_dependencies
     set dependency_status='resolved',resolved_at=now()
   where change_set_id=p_change_set_id and dependency_status in ('affected','manual_conflict','pending');

  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values('academic_history_correction',p_change_set_id::text,'updated',
    jsonb_build_object('status','applied','version',v_change.version),
    jsonb_build_object('status','rolled_back'),trim(p_reason),auth.uid());

  return jsonb_build_object('change_set_id',p_change_set_id,'status','rolled_back','version',v_change.version+1);
end;
$$;

create or replace function public.ratify_academic_history_correction(
  p_change_set_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change public.academic_history_change_sets%rowtype;
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Apenas o administrador pode ratificar uma correcção histórica.';
  end if;
  if nullif(trim(p_reason),'') is null or length(trim(p_reason))<10 then
    raise exception 'O motivo da ratificação é obrigatório e deve ter pelo menos 10 caracteres.';
  end if;
  select * into v_change from public.academic_history_change_sets where id=p_change_set_id for update;
  if not found or v_change.status<>'applied' or v_change.council_review_status<>'pending' then
    raise exception 'Não existe uma correcção aplicada pendente de ratificação.';
  end if;
  update public.academic_history_change_sets
     set council_review_status='ratified',updated_at=now()
   where id=p_change_set_id;
  update public.academic_history_change_dependencies
     set dependency_status='resolved',resolved_at=now()
   where change_set_id=p_change_set_id and dependency_type='council_review';
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,after_data,reason,actor_id)
  values('academic_history_correction',p_change_set_id::text,'updated',
    jsonb_build_object('council_review_status','pending'),
    jsonb_build_object('council_review_status','ratified'),trim(p_reason),auth.uid());
  return jsonb_build_object('change_set_id',p_change_set_id,'council_review_status','ratified');
end;
$$;

create or replace function private.guard_academic_year_open_for_pending_corrections()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('opened','transition_ready') and old.status is distinct from new.status
     and exists(
       select 1 from public.academic_history_change_sets c
       where c.status='applied'
         and c.council_review_status='pending'
         and (
           c.school_year=new.school_year
           or exists(
             select 1 from public.academic_history_change_dependencies d
             where d.change_set_id=c.id
               and d.school_year=new.school_year
               and d.dependency_type='later_enrollment'
               and d.dependency_status='affected'
           )
         )
     ) then
    raise exception 'Existem correcções históricas pendentes de ratificação do Conselho que bloqueiam a reabertura/transição do ano lectivo %.',new.school_year;
  end if;
  return new;
end;
$$;

drop trigger if exists academic_year_open_guard_pending_corrections on public.academic_year_closures;
create trigger academic_year_open_guard_pending_corrections
before update of status on public.academic_year_closures
for each row execute function private.guard_academic_year_open_for_pending_corrections();

revoke all on function public.preview_academic_history_correction(uuid,jsonb,text,text) from public,anon;
revoke all on function public.apply_academic_history_correction(uuid,integer) from public,anon;
revoke all on function public.rollback_academic_history_correction(uuid,integer,text) from public,anon;
revoke all on function public.ratify_academic_history_correction(uuid,text) from public,anon;
revoke all on function private.guard_academic_year_open_for_pending_corrections() from public,anon;
grant execute on function public.preview_academic_history_correction(uuid,jsonb,text,text) to authenticated;
grant execute on function public.apply_academic_history_correction(uuid,integer) to authenticated;
grant execute on function public.rollback_academic_history_correction(uuid,integer,text) to authenticated;
grant execute on function public.ratify_academic_history_correction(uuid,text) to authenticated;
