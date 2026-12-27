-- Leitura de notas para professores ao nível da turma; escrita mantém-se por disciplina.
-- Mini-Pauta continua a seleccionar a disciplina na aplicação e a RPC de escrita
-- continua protegida por private.can_write_note.

CREATE OR REPLACE FUNCTION private.can_read_note(p_aluno_id text, p_disciplina text)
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
             a.data->>'classe', a.data->>'turma', NULL
           )
      )
      OR EXISTS (
        SELECT 1
          FROM public.alunos a
         WHERE a.id = p_aluno_id
           AND private.teacher_has_council(a.data->>'classe', a.data->>'turma')
      )
    );
$function$;

REVOKE ALL ON FUNCTION private.can_read_note(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_read_note(text,text) TO authenticated;

DROP POLICY IF EXISTS active_staff_read ON public.notas;
CREATE POLICY active_staff_read ON public.notas
FOR SELECT TO authenticated
USING (
  private.can_read_note(data->>'alunoId', data->>'disciplina')
);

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
    SELECT DISTINCT
      assignment.item->>'classe' AS classe,
      upper(coalesce(assignment.item->>'turma', '')) AS turma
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
  allowed_students AS MATERIALIZED (
    SELECT a.id
      FROM public.alunos a
      JOIN teacher_assignments ta
        ON ta.classe = a.data->>'classe'
       AND ta.turma = upper(coalesce(a.data->>'turma', ''))
    UNION
    SELECT a.id
      FROM public.alunos a
      JOIN council_assignments ca
        ON ca.classe = a.data->>'classe'
       AND ca.turma = a.data->>'turma'
  ),
  scoped_notes AS (
    SELECT n.id, n.data
      FROM actor p
      JOIN public.notas n
        ON (p_ano_lectivo IS NULL OR n.data->>'anoLectivo' = p_ano_lectivo)
     WHERE p.role <> 'teacher'
    UNION
    SELECT n.id, n.data
      FROM actor p
      JOIN allowed_students allowed
        ON p.role = 'teacher'
      JOIN public.notas n
        ON n.data->>'alunoId' = allowed.id
       AND (p_ano_lectivo IS NULL OR n.data->>'anoLectivo' = p_ano_lectivo)
  )
  SELECT scoped.id, scoped.data
    FROM scoped_notes scoped
   ORDER BY scoped.id;
$function$;

REVOKE ALL ON FUNCTION private.sge_sync_visible_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.sge_sync_visible_notes(text) TO authenticated;
