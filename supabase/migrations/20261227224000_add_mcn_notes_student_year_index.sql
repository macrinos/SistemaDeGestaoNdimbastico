-- Match the student/year lookup index already used by MILCA.
-- Supports the teacher-scope EXISTS lookup without changing row visibility.
CREATE INDEX IF NOT EXISTS notas_aluno_ano_id_idx
  ON public.notas ((data->>'alunoId'), (data->>'anoLectivo'), id);