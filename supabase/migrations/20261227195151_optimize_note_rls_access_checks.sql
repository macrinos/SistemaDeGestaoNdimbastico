
CREATE OR REPLACE FUNCTION private.can_write_note(p_aluno_id text, p_disciplina text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.is_active_staff()
    AND (
      COALESCE(
        (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid())),
        ''
      ) <> 'teacher'
      OR EXISTS (
        SELECT 1
          FROM public.alunos a
         WHERE a.id = p_aluno_id
           AND private.teacher_has_assignment(
             a.data->>'classe',
             a.data->>'turma',
             p_disciplina
           )
      )
    );
$function$;

CREATE OR REPLACE FUNCTION private.can_read_note(p_aluno_id text, p_disciplina text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND (
      private.can_write_note(p_aluno_id, p_disciplina)
      OR (
        private.is_active_staff()
        AND EXISTS (
          SELECT 1
            FROM public.alunos a
           WHERE a.id = p_aluno_id
             AND private.teacher_has_council(a.data->>'classe', a.data->>'turma')
        )
      )
    );
$function$;
