-- A tabela notas contém actualmente apenas o ano lectivo activo.
-- Com RLS e ORDER BY id, o plano real usa notas_pkey; o índice por ano
-- não reduz as linhas examinadas e apenas acrescenta custo às gravações.
DROP INDEX IF EXISTS public.notas_ano_lectivo_id_idx;
