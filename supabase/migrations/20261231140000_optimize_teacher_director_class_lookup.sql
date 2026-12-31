-- Optimise Director-of-Class lookup for repeated RLS checks.
-- The roster uses stable, canonical keys such as "7ª A" and "1º Ano EJA A".
-- Looking up the JSON object key directly avoids expanding every assignment for
-- every student/note row evaluated by row-level security.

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
     WHERE profile.id = (SELECT auth.uid())
       AND profile.role = 'teacher'
       AND profile.status = 'active'
       AND profile.teacher_id IS NOT NULL
       AND CASE upper(trim(coalesce(p_class, '')))
         WHEN '7' THEN roster.data->'dtm'->>('7ª ' || upper(trim(coalesce(p_turma, ''))))
         WHEN '8' THEN roster.data->'dtm'->>('8ª ' || upper(trim(coalesce(p_turma, ''))))
         WHEN '9' THEN roster.data->'dtm'->>('9ª ' || upper(trim(coalesce(p_turma, ''))))
         WHEN 'EJA1' THEN roster.data->'dtm'->>('1º Ano EJA ' || upper(trim(coalesce(p_turma, ''))))
         WHEN 'EJA2' THEN roster.data->'dtm'->>('2º Ano EJA ' || upper(trim(coalesce(p_turma, ''))))
         ELSE NULL
       END = profile.teacher_id
  );
$function$;

ALTER FUNCTION private.teacher_is_director_of_class(text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.teacher_is_director_of_class(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.teacher_is_director_of_class(text, text) TO authenticated;
