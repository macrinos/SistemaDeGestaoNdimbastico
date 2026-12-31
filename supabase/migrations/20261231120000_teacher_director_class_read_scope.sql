-- Allow a teacher to read the complete student and grade data for their own
-- Director-of-Class assignments. Note writes remain limited to teaching assignments.

CREATE OR REPLACE FUNCTION private.teacher_is_director_of_class(
  p_class text,
  p_turma text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles profile
      JOIN public.teachers roster
        ON roster.id = 'main'
      CROSS JOIN LATERAL jsonb_each_text(
        CASE
          WHEN jsonb_typeof(roster.data->'dtm') = 'object'
            THEN roster.data->'dtm'
          ELSE '{}'::jsonb
        END
      ) AS assignment(label, teacher_id)
     WHERE profile.id = (SELECT auth.uid())
       AND profile.role = 'teacher'
       AND profile.status = 'active'
       AND profile.teacher_id IS NOT NULL
       AND assignment.teacher_id = profile.teacher_id
       AND (
         (
           (regexp_match(
             assignment.label,
             '^([789])ª?\\s*(?:Classe\\s*)?([A-R])$',
             'i'
           ))[1] = upper(trim(coalesce(p_class, '')))
           AND upper((
             regexp_match(
               assignment.label,
               '^([789])ª?\\s*(?:Classe\\s*)?([A-R])$',
               'i'
             )
           )[2]) = upper(trim(coalesce(p_turma, '')))
         )
         OR
         (
           ('EJA' || (regexp_match(
             assignment.label,
             '^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$',
             'i'
           ))[1]) = upper(trim(coalesce(p_class, '')))
           AND upper((
             regexp_match(
               assignment.label,
               '^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$',
               'i'
             )
           )[2]) = upper(trim(coalesce(p_turma, '')))
         )
       )
  );
$function$;

REVOKE ALL ON FUNCTION private.teacher_is_director_of_class(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.teacher_is_director_of_class(text, text) TO authenticated;

-- The Director can read the complete student roster for their assigned class.
DROP POLICY IF EXISTS active_staff_read ON public.alunos;
CREATE POLICY active_staff_read ON public.alunos
FOR SELECT TO authenticated
USING (
  private.is_active_staff()
  AND (
    COALESCE((SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid())), '') <> 'teacher'
    OR private.teacher_has_assignment(data->>'classe', data->>'turma', NULL)
    OR private.teacher_is_director_of_class(data->>'classe', data->>'turma')
  )
);

-- The Director can read every discipline's grades in their own class.
-- The write policy is deliberately not changed.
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

REVOKE ALL ON FUNCTION private.can_read_note(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_read_note(text, text) TO authenticated;

DROP POLICY IF EXISTS active_staff_read ON public.notas;
CREATE POLICY active_staff_read ON public.notas
FOR SELECT TO authenticated
USING (
  private.can_read_note(data->>'alunoId', data->>'disciplina')
);

-- The local-first sync RPC must return the same Director-scoped notes as RLS.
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
  director_assignments AS MATERIALIZED (
    SELECT DISTINCT
      COALESCE(
        (regexp_match(assignment.label, '^([789])ª?\\s*(?:Classe\\s*)?([A-R])$', 'i'))[1],
        'EJA' || (regexp_match(assignment.label, '^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$', 'i'))[1]
      ) AS classe,
      upper(COALESCE(
        (regexp_match(assignment.label, '^([789])ª?\\s*(?:Classe\\s*)?([A-R])$', 'i'))[2],
        (regexp_match(assignment.label, '^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$', 'i'))[2]
      )) AS turma
    FROM public.profiles profile
    JOIN public.teachers roster ON roster.id = 'main'
    CROSS JOIN LATERAL jsonb_each_text(
      CASE
        WHEN jsonb_typeof(roster.data->'dtm') = 'object' THEN roster.data->'dtm'
        ELSE '{}'::jsonb
      END
    ) AS assignment(label, teacher_id)
    WHERE profile.id = (SELECT auth.uid())
      AND profile.role = 'teacher'
      AND profile.status = 'active'
      AND profile.teacher_id IS NOT NULL
      AND assignment.teacher_id = profile.teacher_id
      AND (
        assignment.label ~* '^([789])ª?\\s*(?:Classe\\s*)?([A-R])$'
        OR assignment.label ~* '^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$'
      )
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
      JOIN director_assignments da
        ON da.classe = a.data->>'classe'
       AND da.turma = upper(coalesce(a.data->>'turma', ''))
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
