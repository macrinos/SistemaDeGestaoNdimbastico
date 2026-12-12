-- Restrict teacher access to students and marks covered by their timetable.
-- Admins and other active staff retain the existing school-wide access.

create or replace function private.normalize_teacher_disc(p_value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when v like '%port%' then 'linguaportuguesa'
    when v like '%ingl%' then 'linguainglesa'
    when v like '%franc%' then 'linguafrancesa'
    when v like '%mat%' then 'matematica'
    when v like '%biolog%' then 'biologia'
    when v like '%quim%' then 'quimica'
    when v like '%edfis%' or v like '%educacaofis%' then 'edf'
    when v like '%fis%' then 'fisica'
    when v like '%geo%' then 'geografia'
    when v like '%hist%' then 'historia'
    when v like '%laboral%' then 'edlaboral'
    when v like '%evp%' or v like '%visual%' then 'evp'
    when v like '%emc%' or v like '%moral%' or v like '%cidadania%' then 'emc'
    else v
  end
  from (
    select regexp_replace(
      translate(lower(coalesce(p_value, '')),
        'áàâãéêíóôõúç',
        'aaaaeeiooouc'),
      '[^a-z0-9]', '', 'g'
    ) as v
  ) normalized;
$$;

create or replace function private.teacher_has_assignment(
  p_class text,
  p_turma text,
  p_disciplina text default null
)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.teacher_permissions tp
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(tp.data->'assignments') = 'array' then tp.data->'assignments'
        else '[]'::jsonb
      end
    ) as assignment(item)
    where tp.user_id = (select auth.uid())
      and assignment.item->>'classe' = p_class
      and upper(coalesce(assignment.item->>'turma', '')) = upper(coalesce(p_turma, ''))
      and (
        p_disciplina is null
        or private.normalize_teacher_disc(assignment.item->>'disciplina')
           = private.normalize_teacher_disc(p_disciplina)
      )
  );
$$;

grant execute on function private.normalize_teacher_disc(text) to authenticated;
grant execute on function private.teacher_has_assignment(text, text, text) to authenticated;

drop policy if exists active_staff_read on public.alunos;
create policy active_staff_read on public.alunos
for select to authenticated
using (
  private.is_active_staff()
  and (
    coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
    or private.teacher_has_assignment(data->>'classe', data->>'turma', null)
  )
);

drop policy if exists active_staff_insert on public.alunos;
create policy active_staff_insert on public.alunos
for insert to authenticated
with check (
  private.is_active_staff()
  and coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
);

drop policy if exists active_staff_update on public.alunos;
create policy active_staff_update on public.alunos
for update to authenticated
using (
  private.is_active_staff()
  and coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
)
with check (
  private.is_active_staff()
  and coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
);

drop policy if exists active_staff_read on public.notas;
create policy active_staff_read on public.notas
for select to authenticated
using (
  private.is_active_staff()
  and (
    coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
    or exists (
      select 1
      from public.alunos a
      where a.id = public.notas.data->>'alunoId'
        and private.teacher_has_assignment(
          a.data->>'classe',
          a.data->>'turma',
          public.notas.data->>'disciplina'
        )
    )
  )
);

drop policy if exists active_staff_insert on public.notas;
create policy active_staff_insert on public.notas
for insert to authenticated
with check (
  private.is_active_staff()
  and (
    coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
    or exists (
      select 1
      from public.alunos a
      where a.id = public.notas.data->>'alunoId'
        and private.teacher_has_assignment(
          a.data->>'classe',
          a.data->>'turma',
          public.notas.data->>'disciplina'
        )
    )
  )
);

drop policy if exists active_staff_update on public.notas;
create policy active_staff_update on public.notas
for update to authenticated
using (
  private.is_active_staff()
  and (
    coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
    or exists (
      select 1
      from public.alunos a
      where a.id = public.notas.data->>'alunoId'
        and private.teacher_has_assignment(
          a.data->>'classe',
          a.data->>'turma',
          public.notas.data->>'disciplina'
        )
    )
  )
)
with check (
  private.is_active_staff()
  and (
    coalesce((select p.role from public.profiles p where p.id = (select auth.uid())), '') <> 'teacher'
    or exists (
      select 1
      from public.alunos a
      where a.id = public.notas.data->>'alunoId'
        and private.teacher_has_assignment(
          a.data->>'classe',
          a.data->>'turma',
          public.notas.data->>'disciplina'
        )
    )
  )
);
