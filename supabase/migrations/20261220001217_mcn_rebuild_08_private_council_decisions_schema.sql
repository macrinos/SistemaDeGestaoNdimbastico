
CREATE TABLE private.conselho_decisoes (
 id text NOT NULL, ano text NOT NULL, classe text NOT NULL, turma text NOT NULL,
 aluno_id text NOT NULL, disciplina text NOT NULL, nota_original numeric(5,2) NOT NULL,
 nota_oficial numeric(5,2) DEFAULT 10 NOT NULL, dados_nota_original jsonb NOT NULL,
 voto jsonb NOT NULL, acta_id text NOT NULL, aprovado_por uuid NOT NULL,
 aprovado_em timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE private.conselho_decisoes ADD CONSTRAINT conselho_decisoes_nota_oficial_10 CHECK ((nota_oficial = (10)::numeric));
ALTER TABLE private.conselho_decisoes ADD CONSTRAINT conselho_decisoes_pkey PRIMARY KEY (id);
ALTER TABLE private.conselho_decisoes ADD CONSTRAINT conselho_decisoes_ano_aluno_disc_unique UNIQUE (ano, aluno_id, disciplina);
