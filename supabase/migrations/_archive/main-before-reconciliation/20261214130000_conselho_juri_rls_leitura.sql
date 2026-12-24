-- Permitir que membros do júri leiam os alunos e as notas da turma do Conselho.
-- Não concede INSERT/UPDATE de classificações nem altera permissões de docência.

create or replace function private.teacher_has_council(
  p_class text,
  p_turma text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
      from public.users u
     where u.id = (select auth.uid())::text
       and u.data->>'role' = 'teacher'
       and u.data->>'conselhoClasse' = p_class
       and coalesce(u.data->'conselhoTurmas', '[]'::jsonb)
           @> jsonb_build_array(p_turma)
  );
$function$;

revoke all on function private.teacher_has_council(text,text) from public, anon;
grant execute on function private.teacher_has_council(text,text) to authenticated;

drop policy if exists active_staff_read on public.alunos;
create policy active_staff_read
  on public.alunos for select to authenticated
  using (
    private.is_active_staff()
    and (
      coalesce(
        (select p.role from public.profiles p where p.id = (select auth.uid())),
        ''
      ) <> 'teacher'
      or private.teacher_has_assignment(data->>'classe', data->>'turma', null)
      or private.teacher_has_council(data->>'classe', data->>'turma')
    )
  );

drop policy if exists active_staff_read on public.notas;
create policy active_staff_read
  on public.notas for select to authenticated
  using (
    private.is_active_staff()
    and (
      coalesce(
        (select p.role from public.profiles p where p.id = (select auth.uid())),
        ''
      ) <> 'teacher'
      or exists (
        select 1
          from public.alunos a
         where a.id = notas.data->>'alunoId'
           and (
             private.teacher_has_assignment(
               a.data->>'classe',
               a.data->>'turma',
               notas.data->>'disciplina'
             )
             or private.teacher_has_council(
               a.data->>'classe',
               a.data->>'turma'
             )
           )
      )
    )
  );

drop policy if exists conselho_decisoes_read_staff on private.conselho_decisoes;
create policy conselho_decisoes_read_staff
  on private.conselho_decisoes for select to authenticated
  using (
    private.is_active_staff()
    and (
      private.is_admin()
      or coalesce(
        (select p.role from public.profiles p where p.id = (select auth.uid())),
        ''
      ) <> 'teacher'
      or private.teacher_has_assignment(classe, turma, disciplina)
      or private.teacher_has_council(classe, turma)
    )
  );
