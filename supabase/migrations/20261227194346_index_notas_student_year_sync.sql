CREATE INDEX IF NOT EXISTS notas_aluno_ano_id_idx ON public.notas ((data->>'alunoId'), (data->>'anoLectivo'), id);
