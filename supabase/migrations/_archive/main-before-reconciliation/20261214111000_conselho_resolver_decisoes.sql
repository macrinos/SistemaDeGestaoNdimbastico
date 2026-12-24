-- Expor apenas as decisões oficiais visíveis ao utilizador autenticado.
-- A tabela permanece no schema private; esta RPC aplica RLS e não altera notas.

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
    )
  );

create or replace function public.sge_conselho_decisoes_ano(p_ano text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'ano', d.ano,
        'classe', d.classe,
        'turma', d.turma,
        'alunoId', d.aluno_id,
        'disciplina', d.disciplina,
        'notaOriginal', d.nota_original,
        'notaOficial', d.nota_oficial,
        'actaId', d.acta_id,
        'aprovadoEm', d.aprovado_em
      )
      order by d.classe, d.turma, d.aluno_id, d.disciplina
    ),
    '[]'::jsonb
  )
  from private.conselho_decisoes d
  where d.ano = p_ano;
$function$;

revoke all on function public.sge_conselho_decisoes_ano(text) from public, anon;
grant execute on function public.sge_conselho_decisoes_ano(text) to authenticated;
