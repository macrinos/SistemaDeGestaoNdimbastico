-- Importação operacional de anos lectivos.
-- Esta migração é deliberadamente NÃO aplicada à produção nesta fase.
-- Escritas operacionais só acontecem nas RPCs SECURITY DEFINER, numa transacção.
create table if not exists public.operational_academic_years (
  school_year text primary key,
  status text not null default 'imported' check (status in ('imported','active','closed','rolled_back')),
  is_first_operational_year boolean not null default false,
  source_fingerprint text not null,
  imported_at timestamptz not null default now(),
  imported_by uuid references auth.users(id) on delete set null,
  last_import_batch_id text
);

create table if not exists public.operational_year_import_batches (
  batch_id text primary key,
  school_year text not null,
  fingerprint text not null,
  status text not null default 'committed' check (status in ('committed','rolled_back')),
  payload jsonb not null,
  created_student_ids text[] not null default '{}',
  created_note_ids text[] not null default '{}',
  created_identity_ids uuid[] not null default '{}',
  created_link_ids uuid[] not null default '{}',
  created_enrollment_ids uuid[] not null default '{}',
  created_link_snapshot jsonb not null default '[]'::jsonb,
  created_identity_snapshot jsonb not null default '[]'::jsonb,
  created_enrollment_snapshot jsonb not null default '[]'::jsonb,
  created_grade_snapshot jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  rolled_back_at timestamptz,
  rolled_back_by uuid references auth.users(id) on delete set null,
  rollback_report jsonb
);
create unique index if not exists operational_year_import_batch_fingerprint_uq
  on public.operational_year_import_batches(school_year,fingerprint)
  where status='committed';
create index if not exists operational_year_import_batches_year_idx
  on public.operational_year_import_batches(school_year,created_at desc);

create table if not exists public.operational_year_import_pending_reviews (
  review_id text not null,
  batch_id text not null references public.operational_year_import_batches(batch_id) on delete cascade,
  school_year text not null,
  student_name text not null,
  class_code text not null,
  group_name text not null default '',
  file_name text not null default '',
  reasons jsonb not null default '[]'::jsonb,
  candidates jsonb not null default '[]'::jsonb,
  item jsonb not null,
  status text not null default 'pending' check (status in ('pending','resolved','cancelled','rolled_back')),
  resolution jsonb,
  resolved_student_id text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  primary key(batch_id,review_id)
);
alter table public.operational_year_import_pending_reviews
  drop constraint if exists operational_year_import_pending_reviews_status_check;
alter table public.operational_year_import_pending_reviews
  add constraint operational_year_import_pending_reviews_status_check
  check (status in ('pending','resolved','cancelled','rolled_back'));
create index if not exists operational_year_import_pending_reviews_batch_idx
  on public.operational_year_import_pending_reviews(batch_id,status,created_at);
create index if not exists operational_year_import_pending_reviews_year_idx
  on public.operational_year_import_pending_reviews(school_year,status,created_at);

-- As componentes MAC/NPT/NPP/NP são armazenadas como OTHER e distinguidas
-- pelo assessment_period (ex.: MAC1, NPT1). A chave anterior perdia essa
-- distinção e provocava colisões entre componentes da mesma disciplina.
-- Detectar duplicados antes de substituir a chave. A migração deve falhar
-- sem remover dados caso já existam registos incompatíveis com a nova unicidade.
do $$
declare v_duplicates bigint;
begin
  select count(*) into v_duplicates
  from (
    select 1
    from public.academic_history_grades
    where enrollment_id is not null
      and discipline_code is not null
      and discipline_variant is not null
      and grade_type is not null
      and assessment_period is not null
    group by enrollment_id,discipline_code,discipline_variant,grade_type,assessment_period
    having count(*)>1
  ) duplicates;
  if v_duplicates>0 then
    raise exception 'Migração bloqueada: existem % combinações duplicadas em academic_history_grades para a nova chave de unicidade.',v_duplicates;
  end if;
end;
$$;

alter table public.academic_history_grades
  drop constraint if exists academic_history_grades_unique;
alter table public.academic_history_grades
  add constraint academic_history_grades_unique
  unique (enrollment_id,discipline_code,discipline_variant,grade_type,assessment_period);

create or replace function private.can_manage_operational_year_import()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select exists (
    select 1 from public.profiles p
    where p.id=(select auth.uid())
      and p.status='active'
      and lower(coalesce(p.role,''))='admin'
  );
$function$;
revoke all on function private.can_manage_operational_year_import() from public,anon;
grant execute on function private.can_manage_operational_year_import() to authenticated;

alter table public.operational_academic_years enable row level security;
alter table public.operational_year_import_batches enable row level security;
alter table public.operational_year_import_pending_reviews enable row level security;
revoke all on public.operational_academic_years,public.operational_year_import_batches,public.operational_year_import_pending_reviews from anon,authenticated;
grant select on public.operational_academic_years,public.operational_year_import_batches,public.operational_year_import_pending_reviews to authenticated;
drop policy if exists operational_academic_years_admin_read on public.operational_academic_years;
create policy operational_academic_years_admin_read on public.operational_academic_years
  for select to authenticated using (private.can_manage_operational_year_import());
drop policy if exists operational_year_import_batches_admin_read on public.operational_year_import_batches;
create policy operational_year_import_batches_admin_read on public.operational_year_import_batches
  for select to authenticated using (private.can_manage_operational_year_import());
drop policy if exists operational_year_import_pending_reviews_admin_read on public.operational_year_import_pending_reviews;
create policy operational_year_import_pending_reviews_admin_read on public.operational_year_import_pending_reviews
  for select to authenticated using (private.can_manage_operational_year_import());

create or replace function public.sge_commit_operational_year_import(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch_id text;
  v_year text;
  v_fingerprint text;
  v_item jsonb;
  v_student jsonb;
  v_note jsonb;
  v_grade jsonb;
  v_student_id text;
  v_note_id text;
  v_matched_id text;
  v_academic_id uuid;
  v_identity_created boolean;
  v_link_id uuid;
  v_enrollment_id uuid;
  v_curriculum_id uuid;
  v_class text;
  v_path text;
  v_language text;
  v_final_status text;
  v_grade_type text;
  v_grade_value numeric(5,2);
  v_created_students text[] := '{}';
  v_created_notes text[] := '{}';
  v_created_identities uuid[] := '{}';
  v_created_links uuid[] := '{}';
  v_created_enrollments uuid[] := '{}';
  v_count integer := 0;
  v_is_first_operational_year boolean := false;
  v_existing public.operational_year_import_batches%rowtype;
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas Administração/Secretaria podem importar anos lectivos.' using errcode='42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or jsonb_typeof(p_payload->'students') is distinct from 'array'
     or (jsonb_array_length(coalesce(p_payload->'students','[]'::jsonb))=0
         and jsonb_array_length(coalesce(p_payload->'pending_review_students','[]'::jsonb))=0) then
    raise exception 'Pré-visualização vazia ou inválida.';
  end if;
  v_batch_id := nullif(trim(p_payload->>'id'),'');
  v_year := nullif(trim(p_payload->>'school_year'),'');
  v_fingerprint := nullif(trim(p_payload->>'fingerprint'),'');
  if v_batch_id is null or v_year is null or v_fingerprint is null then
    raise exception 'Identificador, ano lectivo ou fingerprint em falta.';
  end if;
  if length(v_fingerprint)>160 then raise exception 'Fingerprint inválido.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_year||':'||v_fingerprint,0));
  select * into v_existing from public.operational_year_import_batches
    where school_year=v_year and fingerprint=v_fingerprint and status='committed'
    limit 1 for update;
  if found then
    return jsonb_build_object('batch_id',v_existing.batch_id,'status','already_imported','school_year',v_year,
      'pending_review_count',(select count(*) from public.operational_year_import_pending_reviews where batch_id=v_existing.batch_id and status='pending'));
  end if;
  if exists(select 1 from public.operational_year_import_batches where batch_id=v_batch_id) then
    raise exception 'Identificador de lote já utilizado.';
  end if;
  if exists(select 1 from public.operational_academic_years where school_year=v_year and status<>'rolled_back') then
    raise exception 'Este ano lectivo já foi importado. Reverta o lote anterior antes de o substituir.';
  end if;
  select not exists(select 1 from public.operational_academic_years where status<>'rolled_back')
    into v_is_first_operational_year;

  insert into public.operational_year_import_batches(batch_id,school_year,fingerprint,payload,created_by)
  values(v_batch_id,v_year,v_fingerprint,p_payload,auth.uid());

  insert into public.operational_year_import_pending_reviews(
    review_id,batch_id,school_year,student_name,class_code,group_name,file_name,reasons,candidates,item
  )
  select
    pending.review->>'review_id',v_batch_id,v_year,coalesce(pending.review->>'student_name','Aluno sem nome'),
    coalesce(pending.review->>'class_code',''),coalesce(pending.review->>'group_name',''),coalesce(pending.review->>'file_name',''),
    coalesce(pending.review->'reasons','[]'::jsonb),coalesce(pending.review->'candidates','[]'::jsonb),pending.review->'item'
  from jsonb_array_elements(coalesce(p_payload->'pending_review_students','[]'::jsonb)) as pending(review)
  where nullif(pending.review->>'review_id','') is not null and jsonb_typeof(pending.review->'item')='object';

  for v_item in select value from jsonb_array_elements(p_payload->'students')
  loop
    v_student := v_item->'student';
    v_student_id := nullif(trim(v_student->>'id'),'');
    v_class := nullif(trim(v_student->>'classe'),'');
    v_path := case when v_class in ('EJA1','EJA2') then 'eja' else 'regular' end;
    if v_student_id is null or v_class is null or coalesce(v_student->>'anoLectivo','')<>v_year then
      raise exception 'Matrícula inválida no lote para o aluno %.',coalesce(v_student->>'nome','sem nome');
    end if;
    if exists(select 1 from public.alunos where id=v_student_id) then
      raise exception 'O identificador operacional do aluno % já existe.',v_student_id;
    end if;
    insert into public.alunos(id,data) values(v_student_id,v_student);
    v_created_students := array_append(v_created_students,v_student_id);

    v_matched_id := nullif(trim(v_item->>'matched_existing_id'),'');
    v_academic_id := null;
    if v_matched_id is not null then
      select l.academic_student_id into v_academic_id
      from public.academic_history_student_links l
      where l.current_student_id=v_matched_id
      order by l.linked_at desc limit 1;
    end if;
    v_identity_created := false;
    if v_academic_id is null then
      insert into public.academic_history_students(
        process_number,process_number_normalized,full_name,full_name_normalized,birth_date,sex,identity_data,created_by
      ) values(
        nullif(v_student->>'processo',''),
        nullif(regexp_replace(lower(coalesce(v_student->>'processo','')),'[^a-z0-9]','','g'),''),
        coalesce(nullif(trim(v_student->>'nome'),''),'Aluno sem nome'),
        regexp_replace(lower(coalesce(v_student->>'nome','')),'[^a-z0-9]+',' ','g'),
        case when nullif(v_student->>'dnasc','') is null then null else (v_student->>'dnasc')::date end,
        nullif(v_student->>'sexo',''),
        jsonb_build_object('operational_import_batch_id',v_batch_id,'source',v_item->'source','masterId',v_student->>'masterId'),
        auth.uid()
      ) returning id into v_academic_id;
      v_identity_created := true;
      v_created_identities := array_append(v_created_identities,v_academic_id);
    end if;

    insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method)
    values(v_academic_id,v_student_id,v_year,auth.uid(),case when v_matched_id is null then 'migration' else 'reviewed_candidate' end)
    returning id into v_link_id;
    v_created_links := array_append(v_created_links,v_link_id);

    select id into v_curriculum_id from public.academic_history_curricula
    where class_code=v_class and learning_path=v_path and is_active=true
    order by created_at desc limit 1;
    if v_curriculum_id is null then
      raise exception 'Currículo activo não encontrado para a classe %.',v_class;
    end if;

    v_final_status := case
      when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'desist' then 'desistente'
      when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'nao apto|não apto|nao transita|não transita|reprov' then 'reprovado'
      when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'apto|transita|aprov' then 'aprovado'
      else 'por_apurar' end;
    v_language := case
      when lower(coalesce(v_student->>'lingua','')) ~ 'fran' then 'frances'
      when lower(coalesce(v_student->>'lingua','')) ~ 'ingl' then 'ingles'
      else null end;
    insert into public.academic_history_enrollments(
      academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,
      learning_path,foreign_language,attempt_number,final_status,source_file_name,source_sheet,source_row,source_record_key,created_by
    ) values(
      v_academic_id,v_curriculum_id,v_year,v_class,nullif(v_student->>'turma',''),
      nullif(v_item->'source'->>'order_number',''),nullif(v_student->>'periodo',''),
      v_path,v_language,
      greatest(1,coalesce(nullif(regexp_replace(coalesce(v_student->>'vez',''),'[^0-9]','','g'),'')::integer,1)),
      v_final_status,nullif(v_item->'source'->>'file',''),nullif(v_item->'source'->>'sheet',''),
      nullif(v_item->'source'->>'row','')::integer,v_batch_id||':'||v_student_id,auth.uid()
    ) returning id into v_enrollment_id;
    v_created_enrollments := array_append(v_created_enrollments,v_enrollment_id);

    for v_note in select value from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb))
    loop
      v_note_id := nullif(trim(v_note->>'id'),'');
      if v_note_id is null or coalesce(v_note->>'alunoId','')<>v_student_id then
        raise exception 'Nota inválida para o aluno %.',v_student_id;
      end if;
      if exists(select 1 from public.notas where id=v_note_id) then
        raise exception 'O identificador da nota % já existe.',v_note_id;
      end if;
      insert into public.notas(id,data) values(v_note_id,v_note);
      v_created_notes := array_append(v_created_notes,v_note_id);

      for v_grade in select value from jsonb_array_elements(coalesce(v_note->'_sourceGrades','[]'::jsonb))
      loop
        v_grade_type := upper(coalesce(v_grade->>'grade_type',''));
        if v_grade_type !~ '^(MAC[123]|NPT[123]|NPP[123]|NP[123]|MT[123]|MFD|MF|NE|REC)$' then
          raise exception 'Tipo de classificação inválido (%) no lote %.',v_grade_type,v_batch_id;
        end if;
        v_grade_value := nullif(v_grade->>'grade_value','')::numeric;
        if v_grade_value is null then continue; end if;
        insert into public.academic_history_grades(
          enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,
          grade_value,raw_value,raw_formula,is_applicable,source_sheet,source_cell,source_row
        ) values(
          v_enrollment_id,coalesce(nullif(v_grade->>'discipline_code',''),nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
          coalesce(nullif(v_grade->>'discipline_name',''),v_note->>'disciplina'),
          case when v_grade_type ~ '^(MAC|NPT|NPP|NP)[123]$' or v_grade_type='MF' then 'OTHER' else v_grade_type end,
          case when v_grade_type ~ '^(MAC|NPT|NPP|NP)[123]$' then v_grade_type when v_grade_type='MF' then 'MF' else '' end,
          coalesce(v_grade->>'discipline_variant',''),v_grade_value,
          coalesce(v_grade->>'raw_value',v_grade->>'grade_value'),nullif(v_grade->>'raw_formula',''),
          coalesce((v_grade->>'is_applicable')::boolean,true),nullif(v_grade->>'source_sheet',''),
          nullif(v_grade->>'source_cell',''),nullif(v_grade->>'source_row','')::integer
        );
      end loop;
      if nullif(v_note->>'_officialMfd','') is not null then
        insert into public.academic_history_grades(
          enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,grade_value,is_applicable
        ) values(
          v_enrollment_id,coalesce(nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
          v_note->>'disciplina','MFD','',coalesce(v_note->>'discipline_variant',''),
          coalesce(nullif(v_note->>'_officialMfdRaw','')::numeric,(v_note->>'_officialMfd')::numeric),true
        ) on conflict(enrollment_id,discipline_code,discipline_variant,grade_type,assessment_period)
          do update set grade_value=excluded.grade_value;
      end if;
    end loop;
    insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
    values('operational_year_import',v_batch_id,'created',
      jsonb_build_object('student_id',v_student_id,'academic_student_id',v_academic_id,'enrollment_id',v_enrollment_id,'source',v_item->'source',
        'grade_audit',coalesce(v_item->'source'->'grade_audit','[]'::jsonb)),
      'Importação operacional XLSM',auth.uid());
    v_count := v_count+1;
  end loop;

  insert into public.operational_academic_years(school_year,status,is_first_operational_year,source_fingerprint,imported_by,last_import_batch_id)
  values(v_year,'imported',v_is_first_operational_year,v_fingerprint,auth.uid(),v_batch_id)
  on conflict(school_year) do update set status='imported',source_fingerprint=excluded.source_fingerprint,
    imported_by=excluded.imported_by,last_import_batch_id=excluded.last_import_batch_id;

  update public.operational_year_import_batches set
    created_student_ids=v_created_students,created_note_ids=v_created_notes,
    created_identity_ids=v_created_identities,created_link_ids=v_created_links,
    created_enrollment_ids=v_created_enrollments,
    created_link_snapshot=(select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb)
      from public.academic_history_student_links l where l.id=any(v_created_links)),
    created_identity_snapshot=(select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb)
      from public.academic_history_students s where s.id=any(v_created_identities)),
    created_enrollment_snapshot=(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb)
      from public.academic_history_enrollments e where e.id=any(v_created_enrollments)),
    created_grade_snapshot=(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb)
      from public.academic_history_grades g where g.enrollment_id=any(v_created_enrollments))
  where batch_id=v_batch_id;
  return jsonb_build_object('batch_id',v_batch_id,'school_year',v_year,'status','committed',
    'students_imported',v_count,'notes_imported',cardinality(v_created_notes),
    'pending_review_count',(select count(*) from public.operational_year_import_pending_reviews where batch_id=v_batch_id and status='pending'),
    'reversible',true);
end;
$$;

create or replace function public.sge_rollback_operational_year_import(p_batch_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.operational_year_import_batches%rowtype;
  v_item jsonb;
  v_student jsonb;
  v_note jsonb;
  v_id text;
  v_current jsonb;
  v_deleted_students integer := 0;
  v_deleted_notes integer := 0;
  v_enrollment uuid;
  v_identity uuid;
  v_current_snapshot jsonb;
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas administradores activos podem reverter importações.' using errcode='42501';
  end if;
  select * into v_batch from public.operational_year_import_batches where batch_id=p_batch_id for update;
  if not found then raise exception 'Importação não encontrada.'; end if;
  if v_batch.status='rolled_back' then
    return jsonb_build_object('batch_id',p_batch_id,'status','already_rolled_back',
      'student_ids',to_jsonb(v_batch.created_student_ids),'note_ids',to_jsonb(v_batch.created_note_ids));
  end if;
  if not exists(
    select 1 from public.operational_academic_years y
    where y.school_year=v_batch.school_year
      and y.status='imported'
      and y.source_fingerprint=v_batch.fingerprint
      and y.last_import_batch_id=p_batch_id
    for update
  ) then
    raise exception 'O ano lectivo já foi activado, encerrado ou alterado. Reversão bloqueada.';
  end if;

  -- Pré-validação completa: qualquer edição posterior bloqueia a reversão inteira.
  select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_student_links l where l.id=any(v_batch.created_link_ids);
  if v_current_snapshot is distinct from v_batch.created_link_snapshot then
    raise exception 'As ligações de identidade foram alteradas após a importação. Reversão bloqueada.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_students s where s.id=any(v_batch.created_identity_ids);
  if v_current_snapshot is distinct from v_batch.created_identity_snapshot then
    raise exception 'As identidades académicas foram alteradas após a importação. Reversão bloqueada.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_enrollments e where e.id=any(v_batch.created_enrollment_ids);
  if v_current_snapshot is distinct from v_batch.created_enrollment_snapshot then
    raise exception 'As matrículas históricas foram alteradas após a importação. Reversão bloqueada.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) into v_current_snapshot
    from public.academic_history_grades g where g.enrollment_id=any(v_batch.created_enrollment_ids);
  if v_current_snapshot is distinct from v_batch.created_grade_snapshot then
    raise exception 'As classificações históricas foram alteradas após a importação. Reversão bloqueada.';
  end if;
  for v_item in select value from jsonb_array_elements(v_batch.payload->'students')
  loop
    v_student:=v_item->'student';v_id:=v_student->>'id';
    select data into v_current from public.alunos where id=v_id;
    if not found or v_current is distinct from v_student then
      raise exception 'O aluno % foi alterado após a importação. Reversão bloqueada.',coalesce(v_student->>'nome',v_id);
    end if;
    for v_note in select value from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb))
    loop
      v_id:=v_note->>'id';
      select data into v_current from public.notas where id=v_id;
      if not found or v_current is distinct from v_note then
        raise exception 'A nota % foi alterada após a importação. Reversão bloqueada.',v_id;
      end if;
    end loop;
  end loop;

  foreach v_enrollment in array v_batch.created_enrollment_ids loop
    delete from public.academic_history_grades where enrollment_id=v_enrollment;
  end loop;
  delete from public.academic_history_enrollments where id=any(v_batch.created_enrollment_ids);
  delete from public.academic_history_student_links where id=any(v_batch.created_link_ids);
  foreach v_identity in array v_batch.created_identity_ids loop
    if not exists(select 1 from public.academic_history_student_links where academic_student_id=v_identity)
       and not exists(select 1 from public.academic_history_enrollments where academic_student_id=v_identity) then
      delete from public.academic_history_students where id=v_identity;
    end if;
  end loop;
  delete from public.notas where id=any(v_batch.created_note_ids);
  get diagnostics v_deleted_notes = row_count;
  delete from public.alunos where id=any(v_batch.created_student_ids);
  get diagnostics v_deleted_students = row_count;

  -- Pendências ainda não tratadas são canceladas; as já resolvidas
  -- ficam auditáveis como revertidas, sem aparentar que continuam válidas.
  update public.operational_year_import_pending_reviews set status='rolled_back'
    where batch_id=p_batch_id and status='resolved';
  update public.operational_year_import_pending_reviews set status='cancelled'
    where batch_id=p_batch_id and status='pending';
  update public.operational_year_import_batches set status='rolled_back',rolled_back_at=now(),rolled_back_by=auth.uid(),
    rollback_report=jsonb_build_object('students_deleted',v_deleted_students,'notes_deleted',v_deleted_notes)
  where batch_id=p_batch_id;
  if not exists(select 1 from public.operational_year_import_batches
    where school_year=v_batch.school_year and status='committed' and batch_id<>p_batch_id) then
    delete from public.operational_academic_years where school_year=v_batch.school_year and last_import_batch_id=p_batch_id;
  end if;
  insert into public.academic_history_audit_log(entity_type,entity_id,action,before_data,reason,actor_id)
  values('operational_year_import',p_batch_id,'deleted',v_batch.payload,'Reversão integral da importação operacional',auth.uid());
  return jsonb_build_object('batch_id',p_batch_id,'status','rolled_back',
    'students_deleted',v_deleted_students,'notes_deleted',v_deleted_notes,
    'student_ids',to_jsonb(v_batch.created_student_ids),'note_ids',to_jsonb(v_batch.created_note_ids));
end;
$$;


create or replace function public.sge_list_operational_year_import_reviews(p_school_year text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $list$
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas administradores activos podem consultar revisões pendentes.' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'review_id',r.review_id,'batch_id',r.batch_id,'school_year',r.school_year,
      'student_name',r.student_name,'class_code',r.class_code,'group_name',r.group_name,
      'file_name',r.file_name,'reasons',r.reasons,'candidates',r.candidates,
      'status',r.status,'created_at',r.created_at
    ) order by r.created_at,r.student_name)
    from public.operational_year_import_pending_reviews r
    where r.status='pending' and (p_school_year is null or r.school_year=p_school_year)
  ),'[]'::jsonb);
end;
$list$;
revoke all on function public.sge_list_operational_year_import_reviews(text) from public,anon;
grant execute on function public.sge_list_operational_year_import_reviews(text) to authenticated;

create or replace function public.sge_resolve_operational_year_import_review(
  p_batch_id text,
  p_review_id text,
  p_matched_student_id text default null,
  p_confirm_new boolean default false,
  p_approve_existing_match boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $resolve$
declare
  v_batch public.operational_year_import_batches%rowtype;
  v_review public.operational_year_import_pending_reviews%rowtype;
  v_item jsonb;
  v_student jsonb;
  v_note jsonb;
  v_grade jsonb;
  v_candidate_data jsonb;
  v_candidate_class text;
  v_candidate_year text;
  v_student_id text;
  v_note_id text;
  v_matched_id text;
  v_academic_id uuid;
  v_link_id uuid;
  v_enrollment_id uuid;
  v_curriculum_id uuid;
  v_class text;
  v_path text;
  v_language text;
  v_final_status text;
  v_grade_type text;
  v_grade_value numeric(5,2);
  v_identity_count integer;
  v_process_normalized text;
  v_master_id text;
  v_created_students text[];
  v_created_notes text[];
  v_created_identities uuid[];
  v_created_links uuid[];
  v_created_enrollments uuid[];
begin
  if auth.uid() is null or not private.can_manage_operational_year_import() then
    raise exception 'Apenas administradores activos podem resolver revisões.' using errcode='42501';
  end if;
  if ((p_matched_student_id is null and not p_confirm_new and not p_approve_existing_match)
     or (p_matched_student_id is not null and (p_confirm_new or p_approve_existing_match))
     or (p_confirm_new and p_approve_existing_match)) then
    raise exception 'Seleccione um candidato, confirme a associação existente ou confirme explicitamente um aluno novo.';
  end if;

  select * into v_batch from public.operational_year_import_batches
   where batch_id=p_batch_id and status='committed' for update;
  if not found then raise exception 'Lote de importação não encontrado ou já revertido.'; end if;
  if not exists(select 1 from public.operational_academic_years y
    where y.school_year=v_batch.school_year and y.status='imported'
      and y.last_import_batch_id=p_batch_id and y.source_fingerprint=v_batch.fingerprint) then
    raise exception 'O ano lectivo já foi activado, encerrado ou alterado. Revisão bloqueada.';
  end if;
  select * into v_review from public.operational_year_import_pending_reviews
   where review_id=p_review_id and batch_id=p_batch_id for update;
  if not found then raise exception 'Revisão administrativa não encontrada.'; end if;
  if v_review.status='resolved' then
    return jsonb_build_object('status','already_resolved','review_id',p_review_id,
      'student_id',v_review.resolved_student_id,'batch_id',p_batch_id);
  end if;
  if v_review.status<>'pending' then raise exception 'Esta revisão já não está pendente.'; end if;

  v_item:=v_review.item;
  v_student:=v_item->'student';
  v_student_id:=nullif(trim(v_student->>'id'),'');
  v_class:=nullif(trim(v_student->>'classe'),'');
  if v_student_id is null or v_class is null or coalesce(v_student->>'anoLectivo','')<>v_batch.school_year then
    raise exception 'Dados do aluno pendente inválidos.';
  end if;
  if exists(select 1 from public.alunos where id=v_student_id) then
    raise exception 'O aluno pendente já existe operacionalmente. Não será duplicado.';
  end if;

  v_matched_id:=case when p_approve_existing_match then nullif(v_item->>'matched_existing_id','') else p_matched_student_id end;
  if p_approve_existing_match and v_matched_id is null then
    raise exception 'Esta pendência não contém uma associação automática para confirmar.';
  end if;
  if p_matched_student_id is not null and not exists(
    select 1 from jsonb_array_elements(coalesce(v_review.candidates,'[]'::jsonb)) as candidate(value)
    where candidate.value->>'id'=p_matched_student_id
  ) then
    raise exception 'O aluno seleccionado não pertence aos candidatos desta revisão.';
  end if;
  if v_matched_id is not null then
    select data into v_candidate_data from public.alunos where id=v_matched_id;
    if not found then raise exception 'O aluno seleccionado já não existe.'; end if;
    v_candidate_year:=coalesce(v_candidate_data->>'anoLectivo','');
    v_candidate_class:=upper(regexp_replace(coalesce(v_candidate_data->>'classe',v_candidate_data->>'class_code',''),'[[:space:]]+','','g'));
    if v_candidate_year=v_batch.school_year then
      if v_candidate_class<>upper(v_class) then
        raise exception 'O candidato do ano de destino pertence a outra classe.';
      end if;
    elsif v_candidate_year=((substring(v_batch.school_year from 1 for 4)::integer-1)::text||'/'||substring(v_batch.school_year from 1 for 4)) then
      if not (
        (upper(v_class)='7' and v_candidate_class='7') or
        (upper(v_class)='8' and v_candidate_class in ('7','8')) or
        (upper(v_class)='9' and v_candidate_class in ('8','9')) or
        (upper(v_class)='EJA1' and v_candidate_class='EJA1') or
        (upper(v_class)='EJA2' and v_candidate_class in ('EJA1','EJA2'))
      ) then raise exception 'A classe do candidato não é compatível com a transição permitida.'; end if;
    else
      raise exception 'O candidato já não pertence ao ano de destino nem ao ano imediatamente anterior.';
    end if;
    v_item:=jsonb_set(v_item,'{matched_existing_id}',to_jsonb(v_matched_id),true);
    v_item:=jsonb_set(v_item,'{match_status}',to_jsonb('reviewed_candidate'::text),true);
    v_student:=jsonb_set(v_student,'{masterId}',to_jsonb(coalesce(nullif(v_candidate_data->>'masterId',''),v_matched_id)),true);
    v_item:=jsonb_set(v_item,'{student}',v_student,true);
  else
    v_item:=jsonb_set(v_item,'{matched_existing_id}','null'::jsonb,true);
    v_item:=jsonb_set(v_item,'{match_status}',to_jsonb('new_student'::text),true);
  end if;

  insert into public.alunos(id,data) values(v_student_id,v_student);
  select l.academic_student_id into v_academic_id
    from public.academic_history_student_links l
    where l.current_student_id=v_matched_id
    order by l.linked_at desc limit 1;
  v_master_id:=nullif(v_student->>'masterId','');
  if v_academic_id is null and v_master_id is not null then
    select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
      from public.academic_history_students s
     where s.identity_data->>'masterId'=v_master_id;
    if v_identity_count>1 then
      raise exception 'O masterId do aluno pendente está associado a várias identidades históricas. Revisão manual adicional obrigatória.';
    end if;
  end if;
  v_process_normalized:=nullif(regexp_replace(lower(coalesce(v_student->>'processo','')),'[^a-z0-9]','','g'),'');
  if v_academic_id is null and v_process_normalized is not null then
    select count(*)::integer,min(s.id::text)::uuid into v_identity_count,v_academic_id
      from public.academic_history_students s
     where s.process_number_normalized=v_process_normalized;
    if v_identity_count>1 then
      raise exception 'O número de processo do aluno pendente está associado a várias identidades históricas.';
    end if;
    if v_identity_count=1 and v_matched_id is null then
      raise exception 'O número de processo já existe no Histórico Escolar. Associe a identidade existente em vez de confirmar um novo aluno.';
    end if;
  end if;
  if v_academic_id is null then
    insert into public.academic_history_students(
      process_number,process_number_normalized,full_name,full_name_normalized,birth_date,sex,identity_data,created_by
    ) values(
      nullif(v_student->>'processo',''),
      nullif(regexp_replace(lower(coalesce(v_student->>'processo','')),'[^a-z0-9]','','g'),''),
      coalesce(nullif(trim(v_student->>'nome'),''),'Aluno sem nome'),
      regexp_replace(lower(coalesce(v_student->>'nome','')),'[^a-z0-9]+',' ','g'),
      case when nullif(v_student->>'dnasc','') is null then null else (v_student->>'dnasc')::date end,
      nullif(v_student->>'sexo',''),
      jsonb_build_object('operational_import_batch_id',p_batch_id,'source',v_item->'source','masterId',v_student->>'masterId'),
      auth.uid()
    ) returning id into v_academic_id;
    v_created_identities:=array_append(coalesce(v_batch.created_identity_ids,'{}'::uuid[]),v_academic_id);
  else
    v_created_identities:=coalesce(v_batch.created_identity_ids,'{}'::uuid[]);
  end if;

  insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method)
  values(v_academic_id,v_student_id,v_batch.school_year,auth.uid(),case when v_matched_id is null then 'migration' else 'reviewed_candidate' end)
  returning id into v_link_id;

  v_path:=case when v_class in ('EJA1','EJA2') then 'eja' else 'regular' end;
  select id into v_curriculum_id from public.academic_history_curricula
   where class_code=v_class and learning_path=v_path and is_active=true order by created_at desc limit 1;
  if v_curriculum_id is null then raise exception 'Currículo activo não encontrado para a classe %.',v_class; end if;
  v_final_status:=case
    when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'desist' then 'desistente'
    when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'nao apto|não apto|nao transita|não transita|reprov' then 'reprovado'
    when lower(coalesce(v_item->'source'->>'final_status','')) ~ 'apto|transita|aprov' then 'aprovado'
    else 'por_apurar' end;
  v_language:=case when lower(coalesce(v_student->>'lingua','')) ~ 'fran' then 'frances'
    when lower(coalesce(v_student->>'lingua','')) ~ 'ingl' then 'ingles' else null end;
  insert into public.academic_history_enrollments(
    academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,
    learning_path,foreign_language,attempt_number,final_status,final_observation,source_file_name,source_sheet,source_row,source_record_key,created_by
  ) values(
    v_academic_id,v_curriculum_id,v_batch.school_year,v_class,nullif(v_student->>'turma',''),
    nullif(v_item->'source'->>'order_number',''),nullif(v_student->>'periodo',''),v_path,v_language,
    greatest(1,coalesce(nullif(regexp_replace(coalesce(v_student->>'vez',''),'[^0-9]','','g'),'')::integer,1)),
    case when coalesce(v_item->>'requires_transition_review','false')='true' then 'por_apurar' else v_final_status end,
    case when coalesce(v_item->>'requires_transition_review','false')='true' then 'VERIFICAR ALUNO' else null end,
    nullif(v_item->'source'->>'file',''),nullif(v_item->'source'->>'sheet',''),
    nullif(v_item->'source'->>'row','')::integer,p_batch_id||':'||v_student_id,auth.uid()
  ) returning id into v_enrollment_id;

  for v_note in select value from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb)) loop
    v_note_id:=nullif(trim(v_note->>'id'),'');
    if v_note_id is null or coalesce(v_note->>'alunoId','')<>v_student_id then
      raise exception 'Nota inválida para o aluno pendente %.',v_student_id;
    end if;
    insert into public.notas(id,data) values(v_note_id,v_note);
    for v_grade in select value from jsonb_array_elements(coalesce(v_note->'_sourceGrades','[]'::jsonb)) loop
      v_grade_type:=upper(coalesce(v_grade->>'grade_type',''));
      if v_grade_type not in ('MAC1','MAC2','MAC3','NPT1','NPT2','NPT3','NPP1','NPP2','NPP3','NP1','NP2','NP3','MT1','MT2','MT3','MFD','MF','NE','REC') then
        raise exception 'Tipo de classificação inválido (%) no lote %.',v_grade_type,p_batch_id;
      end if;
      v_grade_value:=nullif(v_grade->>'grade_value','')::numeric;
      if v_grade_value is null then continue; end if;
      insert into public.academic_history_grades(
        enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,
        grade_value,raw_value,raw_formula,is_applicable,source_sheet,source_cell,source_row
      ) values(
        v_enrollment_id,coalesce(nullif(v_grade->>'discipline_code',''),nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
        coalesce(nullif(v_grade->>'discipline_name',''),v_note->>'disciplina'),
        case when v_grade_type in ('MAC1','MAC2','MAC3','NPT1','NPT2','NPT3','NPP1','NPP2','NPP3','NP1','NP2','NP3','MF') then 'OTHER' else v_grade_type end,
        case when v_grade_type in ('MAC1','MAC2','MAC3','NPT1','NPT2','NPT3','NPP1','NPP2','NPP3','NP1','NP2','NP3') then v_grade_type when v_grade_type='MF' then 'MF' else '' end,
        coalesce(v_grade->>'discipline_variant',''),v_grade_value,
        coalesce(v_grade->>'raw_value',v_grade->>'grade_value'),nullif(v_grade->>'raw_formula',''),
        coalesce((v_grade->>'is_applicable')::boolean,true),nullif(v_grade->>'source_sheet',''),
        nullif(v_grade->>'source_cell',''),nullif(v_grade->>'source_row','')::integer
      );
    end loop;
    if nullif(v_note->>'_officialMfd','') is not null then
      insert into public.academic_history_grades(
        enrollment_id,discipline_code,discipline_name,grade_type,assessment_period,discipline_variant,grade_value,is_applicable
      ) values(
        v_enrollment_id,coalesce(nullif(v_note->>'discipline_code',''),regexp_replace(lower(v_note->>'disciplina'),'[^a-z0-9]+','_','g')),
        v_note->>'disciplina','MFD','',coalesce(v_note->>'discipline_variant',''),
        coalesce(nullif(v_note->>'_officialMfdRaw','')::numeric,(v_note->>'_officialMfd')::numeric),true
      ) on conflict(enrollment_id,discipline_code,discipline_variant,grade_type,assessment_period)
        do update set grade_value=excluded.grade_value;
    end if;
  end loop;

  v_created_students:=array_append(coalesce(v_batch.created_student_ids,'{}'::text[]),v_student_id);
  v_created_notes:=coalesce(v_batch.created_note_ids,'{}'::text[])||array(
    select note->>'id' from jsonb_array_elements(coalesce(v_item->'notes','[]'::jsonb)) as notes(note)
  );
  v_created_links:=array_append(coalesce(v_batch.created_link_ids,'{}'::uuid[]),v_link_id);
  v_created_enrollments:=array_append(coalesce(v_batch.created_enrollment_ids,'{}'::uuid[]),v_enrollment_id);

  update public.operational_year_import_batches set
    payload=jsonb_set(v_batch.payload,'{students}',coalesce(v_batch.payload->'students','[]'::jsonb)||jsonb_build_array(v_item),true),
    created_student_ids=v_created_students,created_note_ids=v_created_notes,
    created_identity_ids=coalesce(v_created_identities,'{}'::uuid[]),
    created_link_ids=v_created_links,created_enrollment_ids=v_created_enrollments,
    created_link_snapshot=(select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) from public.academic_history_student_links l where l.id=any(v_created_links)),
    created_identity_snapshot=(select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) from public.academic_history_students s where s.id=any(coalesce(v_created_identities,'{}'::uuid[]))),
    created_enrollment_snapshot=(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.academic_history_enrollments e where e.id=any(v_created_enrollments)),
    created_grade_snapshot=(select coalesce(jsonb_agg(to_jsonb(g) order by g.id),'[]'::jsonb) from public.academic_history_grades g where g.enrollment_id=any(v_created_enrollments))
  where batch_id=p_batch_id;

  update public.operational_year_import_pending_reviews set status='resolved',
    resolution=jsonb_build_object('matched_student_id',v_matched_id,'confirmed_new',p_confirm_new),
    resolved_student_id=v_student_id,resolved_at=now(),resolved_by=auth.uid()
  where review_id=p_review_id and batch_id=p_batch_id;

  insert into public.academic_history_audit_log(entity_type,entity_id,action,after_data,reason,actor_id)
  values('operational_year_import_review',p_review_id,'updated',
    jsonb_build_object('batch_id',p_batch_id,'student_id',v_student_id,'academic_student_id',v_academic_id,
      'matched_student_id',v_matched_id,'confirmed_new',p_confirm_new),
    'Resolução administrativa de registo pendente da importação operacional',auth.uid());

  return jsonb_build_object('status','resolved','batch_id',p_batch_id,'review_id',p_review_id,
    'student_id',v_student_id,'student',v_student,'notes',coalesce(v_item->'notes','[]'::jsonb),
    'notes_imported',jsonb_array_length(coalesce(v_item->'notes','[]'::jsonb)));
end;
$resolve$;
revoke all on function public.sge_resolve_operational_year_import_review(text,text,text,boolean,boolean) from public,anon;
grant execute on function public.sge_resolve_operational_year_import_review(text,text,text,boolean,boolean) to authenticated;

revoke all on function public.sge_commit_operational_year_import(jsonb) from public,anon;
revoke all on function public.sge_rollback_operational_year_import(text) from public,anon;
grant execute on function public.sge_commit_operational_year_import(jsonb) to authenticated;
grant execute on function public.sge_rollback_operational_year_import(text) to authenticated;

-- A suite PostgreSQL temporária cobre importação parcial, resolução administrativa, idempotência e reversão protegida.
