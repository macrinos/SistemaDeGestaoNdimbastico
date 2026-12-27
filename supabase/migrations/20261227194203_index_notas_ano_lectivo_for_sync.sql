CREATE INDEX IF NOT EXISTS notas_ano_lectivo_id_idx ON public.notas ((data->>'anoLectivo'), id);
