
CREATE OR REPLACE FUNCTION private.can_write_note(p_aluno_id text, p_disciplina text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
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
             a.data->>'classe', a.data->>'turma', p_disciplina
           )
      )
    );
$function$;

CREATE OR REPLACE FUNCTION private.can_read_note(p_aluno_id text, p_disciplina text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.can_write_note(p_aluno_id, p_disciplina)
    OR (
      private.is_active_staff()
      AND EXISTS (
        SELECT 1
          FROM public.alunos a
         WHERE a.id = p_aluno_id
           AND private.teacher_has_council(a.data->>'classe', a.data->>'turma')
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.sge_sync_visible_notes(p_ano_lectivo text)
RETURNS TABLE(id text, data jsonb)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH actor AS MATERIALIZED (
    SELECT p.id, p.role
      FROM public.profiles p
     WHERE p.id = (SELECT auth.uid())
       AND p.status = 'active'
       AND p.role IN (
         'admin', 'director', 'subdirector_pedagogico',
         'subdirector_administrativo', 'chefe_secretaria',
         'secretario_administrativo', 'secretario_pedagogico', 'teacher'
       )
  ),
  teacher_assignments AS MATERIALIZED (
    SELECT
      assignment.item->>'classe' AS classe,
      upper(coalesce(assignment.item->>'turma', '')) AS turma,
      private.normalize_teacher_disc(assignment.item->>'disciplina') AS disciplina
    FROM public.teacher_permissions tp
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(tp.data->'assignments') = 'array' THEN tp.data->'assignments'
        ELSE '[]'::jsonb
      END
    ) AS assignment(item)
    WHERE tp.user_id = (SELECT auth.uid())
  ),
  council_assignments AS MATERIALIZED (
    SELECT
      u.data->>'conselhoClasse' AS classe,
      council.turma
    FROM public.users u
    CROSS JOIN LATERAL jsonb_array_elements_text(
      CASE
        WHEN jsonb_typeof(u.data->'conselhoTurmas') = 'array' THEN u.data->'conselhoTurmas'
        ELSE '[]'::jsonb
      END
    ) AS council(turma)
    WHERE u.id = (SELECT auth.uid())::text
      AND u.data->>'role' = 'teacher'
  ),
  allowed_student_disciplines AS MATERIALIZED (
    SELECT a.id, ta.disciplina
      FROM public.alunos a
      JOIN teacher_assignments ta
        ON ta.classe = a.data->>'classe'
       AND ta.turma = upper(coalesce(a.data->>'turma', ''))
    UNION
    SELECT a.id, NULL::text
      FROM public.alunos a
      JOIN council_assignments ca
        ON ca.classe = a.data->>'classe'
       AND ca.turma = a.data->>'turma'
  )
  SELECT n.id, n.data
    FROM public.notas n
    JOIN actor p ON true
   WHERE p_ano_lectivo IS NOT NULL
     AND n.data->>'anoLectivo' = p_ano_lectivo
     AND (
       p.role <> 'teacher'
       OR EXISTS (
         SELECT 1
           FROM allowed_student_disciplines allowed
          WHERE allowed.id = n.data->>'alunoId'
            AND (
              allowed.disciplina IS NULL
              OR allowed.disciplina = private.normalize_teacher_disc(n.data->>'disciplina')
            )
       )
     )
   ORDER BY n.id;

REVOKE ALL ON FUNCTION public.sge_sync_visible_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_sync_visible_notes(text) TO authenticated;
