-- A verificação com a sessão de professor confirmou que, sem este índice,
-- o planner escolhe Seq Scan + Sort por subestimar as linhas visíveis via RLS.
-- Restaurar o índice composto para permitir o percurso ordenado por ano e ID.
CREATE INDEX IF NOT EXISTS notas_ano_lectivo_id_idx
  ON public.notas ((data ->> 'anoLectivo'), id);
ANALYZE public.notas;
