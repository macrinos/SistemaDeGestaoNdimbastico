# Reconciliação das migrações Supabase do SGE

Data da preparação: 2026-12-24

## Fonte e método

- Base de referência estrutural: histórico `supabase_migrations.schema_migrations` da MCN.
- Commit da `main` usado como ponto de partida: `1898c291e070c8aa8834f6299e6385eb9ece3155`.
- Conteúdo das 73 migrações remotas recuperado do campo `statements`, preservado sem reescrita SQL.
- As 51 migrações `mcn_rebuild_*` e `mcn_functions_*` constituem a reconstrução-base.
- As 22 migrações seguintes reproduzem a evolução registada na MCN.
- As duas migrações presentes na `main` mas ausentes do histórico MCN são acrescentadas no fim:
  - `20261223070000_sge_note_sync_v3_hardening.sql`
  - `20261223130000_sge_minipautas_global_edit_lock.sql`

Resultado: 75 ficheiros SQL no nível principal de `supabase/migrations`.

## Correspondência com a main

- 19 das 22 migrações posteriores à reconstrução têm conteúdo SQL equivalente a ficheiros existentes na `main` (comparação lexical, ignorando comentários e espaços).
- Três migrações existem no histórico da MCN sem ficheiro equivalente na `main`:
  - `validate_current_student_identity`
  - `sge_flexible_note_permissions_and_audit`
  - `20261223140000_academic_year_local_zip_only`
- Duas migrações da `main` ainda não aplicadas na MCN são acrescentadas após as 73 migrações recuperadas.

## Arquivo

Os 86 ficheiros SQL que estavam na `main` foram preservados, sem alteração de conteúdo, em:

`supabase/migrations/_archive/main-before-reconciliation/`

O arquivo é histórico e **não deve ser aplicado**. Apenas os 75 ficheiros SQL directamente no nível principal de `supabase/migrations` constituem a sequência executável desta preparação.

## Segurança e limites

- Esta sequência destina-se à instalação num projecto Supabase novo e vazio.
- Não aplicar esta sequência sobre a MCN existente nem sobre uma base de dados com dados.
- Não executar `supabase db reset` para preparar uma base de dados com dados.
- A sequência SQL não transfere dados escolares nem substitui a configuração de Auth, Storage, Edge Functions, secrets ou serviços Realtime; esses elementos exigem provisionamento próprio.
- O SQL das migrações foi recuperado do histórico remoto; não foi executado novamente nesta operação.
- Não foi criada nem aplicada qualquer migração na MCN.
- A validação integral por instalação num projecto descartável continua pendente.

## Contagens esperadas

| Elemento | Quantidade |
|---|---:|
| Migrações-base recuperadas | 51 |
| Migrações posteriores recuperadas | 22 |
| Migrações adicionais da main | 2 |
| **Migrações activas** | **75** |
| Ficheiros originais preservados no arquivo | 86 |
