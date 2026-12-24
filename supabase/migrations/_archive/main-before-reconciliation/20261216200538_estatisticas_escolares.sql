-- Estatísticas escolares agregadas por ano lectivo.
-- Guarda apenas totais por classe/turma/trimestre; não duplica dados pessoais dos alunos.
CREATE TABLE IF NOT EXISTS public.estatisticas_escolares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ano_lectivo text NOT NULL UNIQUE,
  dados jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(dados) = 'array'),
  gerado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  gerado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.estatisticas_escolares IS
  'Fotografia agregada da matrícula e aproveitamento por turma e trimestre; sem dados pessoais de alunos.';

ALTER TABLE public.estatisticas_escolares ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.estatisticas_escolares TO authenticated;

CREATE POLICY "Direcção pode consultar estatísticas escolares"
  ON public.estatisticas_escolares
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.status = 'active'
        AND p.role IN (
          'admin', 'director', 'subdirector_pedagogico',
          'subdirector_administrativo', 'chefe_secretaria',
          'secretario_administrativo', 'secretario_pedagogico'
        )
    )
  );

CREATE POLICY "Administração pode inserir estatísticas escolares"
  ON public.estatisticas_escolares
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.status = 'active'
        AND p.role IN ('admin', 'director', 'subdirector_pedagogico')
    )
  );

CREATE POLICY "Administração pode actualizar estatísticas escolares"
  ON public.estatisticas_escolares
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.status = 'active'
        AND p.role IN ('admin', 'director', 'subdirector_pedagogico')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.status = 'active'
        AND p.role IN ('admin', 'director', 'subdirector_pedagogico')
    )
  );

CREATE POLICY "Admin pode eliminar estatísticas escolares"
  ON public.estatisticas_escolares
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND p.status = 'active'
        AND p.role = 'admin'
    )
  );

-- O reset escolar incrementa generation; elimina também as fotografias estatísticas
-- para impedir que um relatório do sistema anterior sobreviva ao reset.
CREATE OR REPLACE FUNCTION public.sge_clear_school_statistics_on_reset()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
DECLARE
  v_deleted bigint := 0;
BEGIN
  IF NEW.generation > OLD.generation THEN
    DELETE FROM public.estatisticas_escolares;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    NEW.report := coalesce(NEW.report, '{}'::jsonb)
      || jsonb_build_object('estatisticas_escolares', v_deleted);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS sge_clear_school_statistics_after_reset
  ON public.sge_system_reset_state;
DROP TRIGGER IF EXISTS sge_clear_school_statistics_before_reset
  ON public.sge_system_reset_state;

CREATE TRIGGER sge_clear_school_statistics_before_reset
  BEFORE UPDATE OF generation ON public.sge_system_reset_state
  FOR EACH ROW
  EXECUTE FUNCTION public.sge_clear_school_statistics_on_reset();
