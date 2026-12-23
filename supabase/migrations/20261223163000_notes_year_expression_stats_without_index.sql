-- Preserva estatísticas do filtro JSONB por ano lectivo sem manter
-- um índice que não é escolhido para o percurso ordenado por ID.
CREATE STATISTICS IF NOT EXISTS public.notas_ano_lectivo_stats (mcv)
  ON (data ->> 'anoLectivo')
  FROM public.notas;

ANALYZE public.notas;
DROP INDEX IF EXISTS public.notas_ano_lectivo_id_idx;
ANALYZE public.notas;
