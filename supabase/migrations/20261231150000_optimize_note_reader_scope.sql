-- Evaluate the note-read scope as a private, explicitly scoped definer helper.
-- This prevents the teacher_permissions RLS policy (and its admin check) from
-- being re-evaluated recursively for every note row while retaining auth.uid()
-- and active-profile checks inside the helper.

CREATE OR REPLACE FUNCTION private.can_read_note(p_aluno_id text, p_disciplina text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT private.is_active_staff()
    AND (
      COALESCE((SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid())), '') <> 'teacher'
      OR EXISTS (
        SELECT 1
          FROM public.alunos a
         WHERE a.id = p_aluno_id
           AND private.teacher_has_assignment(
             a.data->>'classe', a.data->>'turma', NULL
           )
      )
      OR EXISTS (
        SELECT 1
          FROM public.alunos a
         WHERE a.id = p_aluno_id
           AND private.teacher_has_council(a.data->>'classe', a.data->>'turma')
      )
      OR EXISTS (
        SELECT 1
          FROM public.alunos a
         WHERE a.id = p_aluno_id
           AND private.teacher_is_director_of_class(
             a.data->>'classe', a.data->>'turma'
           )
      )
    );
$function$;

ALTER FUNCTION private.can_read_note(text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.can_read_note(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_read_note(text, text) TO authenticated;
