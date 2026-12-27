
CREATE OR REPLACE FUNCTION private.sge_sync_visible_notes(p_ano_lectivo text)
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
   WHERE (p_ano_lectivo IS NULL OR n.data->>'anoLectivo' = p_ano_lectivo)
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
$function$;

REVOKE ALL ON FUNCTION private.sge_sync_visible_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.sge_sync_visible_notes(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sge_sync_visible_notes(p_ano_lectivo text)
RETURNS TABLE(id text, data jsonb)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT scoped.id, scoped.data
    FROM private.sge_sync_visible_notes(p_ano_lectivo) AS scoped;
$function$;

REVOKE ALL ON FUNCTION public.sge_sync_visible_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sge_sync_visible_notes(text) TO authenticated;
