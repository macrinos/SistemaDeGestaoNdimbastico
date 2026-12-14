-- Médias finais oficiais do ciclo para certificados.
-- Apenas administradores podem gravar; pessoal activo pode consultar.
create table if not exists public.certificado_medias_ciclo (
  aluno_id text not null,
  classe text not null check (classe in ('9','EJA2')),
  ano_lectivo text not null,
  aluno_nome text not null default '',
  turma text not null default '',
  medias_disciplina jsonb not null default '{}'::jsonb,
  medias_finais jsonb not null default '{}'::jsonb,
  media_geral numeric(6,2) not null,
  classificacoes_zero jsonb not null default '[]'::jsonb,
  numero_classes smallint not null check (numero_classes in (2,3)),
  numero_disciplinas smallint not null check (numero_disciplinas in (11,12)),
  calculado_em timestamptz not null default now(),
  salvo_por uuid not null default auth.uid(),
  salvo_em timestamptz not null default now(),
  constraint certificado_medias_ciclo_pk primary key (aluno_id, classe, ano_lectivo)
);

alter table public.certificado_medias_ciclo enable row level security;

drop policy if exists certificado_medias_read_staff on public.certificado_medias_ciclo;
drop policy if exists certificado_medias_read_admin on public.certificado_medias_ciclo;
create policy certificado_medias_read_admin
  on public.certificado_medias_ciclo for select to authenticated
  using (private.is_admin());

drop policy if exists certificado_medias_insert_admin on public.certificado_medias_ciclo;
create policy certificado_medias_insert_admin
  on public.certificado_medias_ciclo for insert to authenticated
  with check (private.is_admin() and salvo_por = auth.uid());

drop policy if exists certificado_medias_update_admin on public.certificado_medias_ciclo;
create policy certificado_medias_update_admin
  on public.certificado_medias_ciclo for update to authenticated
  using (private.is_admin())
  with check (private.is_admin());

grant select, insert, update on public.certificado_medias_ciclo to authenticated;
