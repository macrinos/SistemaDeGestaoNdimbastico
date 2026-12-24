-- Índice para consultas de notas por ano lectivo, ordenadas por ID.
-- A expressão corresponde ao filtro JSONB usado pelo SGE e mantém RLS activo.
CREATE INDEX IF NOT EXISTS notas_ano_lectivo_id_idx
  ON public.notas ((data ->> 'anoLectivo'), id);

ANALYZE public.notas;
