# Matriz de reconciliação de objectos — Supabase produção
**Data:** 17/12/2026  
**Repositório:** `macrinos/SistemaDeGestaoNdimbastico`  
**Branch de auditoria:** `audit/producao-schema-inventory`  
**Projecto analisado:** produção `fffnlfuaivihjyychffy`

> Documento de auditoria. Não é uma migração. Não executar os snapshots SQL como scripts de reconstrução sem revisão e ordenação.

## 1. Conclusão executiva

A reconciliação foi feita por três fontes: histórico de migrações do Supabase, ficheiros SQL actualmente em `main` e snapshots do catálogo de produção recolhidos em 17/12/2026.

| Evidência | Produção | Repositório main |
|---|---:|---:|
| Registos de migração | 71 | — |
| Ficheiros SQL em `supabase/migrations` | — | 61 |
| Versões exactamente coincidentes | 20 | 20 |
| Ficheiros com o mesmo nome lógico mas timestamp diferente | 38 | 38 |
| Ficheiros sem nome lógico correspondente no histórico | — | 3 |
| Nomes de migração só no histórico de produção | 11 | — |
| Nomes duplicados no histórico de produção | 2 nomes | — |

**Não se deve inferir ausência de funcionalidade a partir de timestamps diferentes.** O histórico guarda versão/nome, não o conteúdo SQL aplicado. Da mesma forma, a presença actual de uma tabela ou função não demonstra que a migração de `main` seja byte-a-byte equivalente à que foi aplicada.

## 2. Objectos actuais e família funcional

A tabela seguinte liga os objectos encontrados no catálogo às famílias de migrações que os introduzem ou alteram no repositório. A associação é funcional/estrutural; não representa prova de identidade histórica do SQL.

| Família | Objectos actuais observados | Migrações de main relacionadas | Estado da reconciliação |
|---|---|---|---|
| Base da escola e autenticação | `alunos`, `notas`, `historico`, `cfg`, `config`, `profiles`, `users`, `school_settings`, chat e comunicação | Migrações iniciais registadas apenas em produção | Objectos presentes; SQL original inicial não está em main. |
| Professores | `teachers`, `teacher_permissions`, `private.normalize_teacher_disc`, `private.teacher_has_assignment` e políticas de acesso | `teacher_roster_shared_accounts`, `teacher_scope_access_rls`, `restrict_teacher_permissions_config`, `add_profile_avatar_emoji` | Tabela e funções presentes. A migração `teacher_scope_access_rls` não tem nome no histórico; as restantes têm nomes correspondentes com diferenças de timestamp em alguns casos. |
| Recursos institucionais | Bucket `school-assets` e políticas de leitura/escrita | `school_assets_storage` | Bucket/políticas documentados no inventário. Não existe registo com o mesmo nome no histórico de migrações. |
| Histórico Escolar — núcleo | `academic_history_curricula`, `academic_history_curriculum_disciplines`, `academic_history_students`, `academic_history_imports`, `academic_history_import_rows`, `academic_history_student_links`, `academic_history_enrollments`, `academic_history_grades`, `academic_history_audit_log` | `academic_history_core`, `academic_history_workflows`, `academic_history_batch_review`, `academic_history_fast_import` | Tabelas presentes; funções de importação e revisão presentes. Várias versões têm timestamp diferente. |
| Histórico Escolar — revisão, substituição e arquivo | `academic_history_import_row_archive`, funções de revisão em lote, eliminação pendente, substituição de importação, reparação de classificações e relatório | `academic_history_bulk_duplicate_review`, `academic_history_precise_matching_delete_pending`, `academic_history_bulk_reject_all`, `academic_history_replace_import`, `academic_history_reimport_secure_delete`, `academic_history_archive_rejected_duplicates`, migrações de relatório e reparação | Objectos presentes. Existem migrações de produção sem ficheiro correspondente em main; a equivalência dos corpos das funções requer comparação individual. |
| Conselho | `private.conselho_decisoes`, `sge_conselho_guardar_voto`, `sge_conselho_concluir`, `sge_conselho_decisoes_ano`, políticas RLS | `conselho_notas_transacional`, `conselho_resolver_decisoes`, `conselho_snapshot_acta`, `conselho_validar_votos`, `conselho_juri_rls_leitura` | Tabela, funções e políticas presentes. Nomes lógicos existem no histórico, com timestamps diferentes. |
| Certificados | `certificado_medias_ciclo` | `certificado_medias_ciclo` | Tabela e constraints presentes; não existe registo com o mesmo nome no histórico. |
| Fecho e transição do ano lectivo | `academic_year_closures`, `academic_year_results`, `academic_year_identity_reviews`, `academic_year_transitions`, `academic_year_archives`, `academic_year_audit_log` e RPCs de fecho/transição | `academic_year_lifecycle_foundation`, `consolidate_academic_year_results`, `begin_academic_year_closure`, `academic_year_identity_review`, `register_academic_year_archive`, `execute_academic_year_transition`, `open_academic_year`, `reopen_academic_year_closure`, guardas e decisões | Objectos presentes. Histórico regista os nomes, mas com timestamps diferentes dos ficheiros actuais. |
| Modo de teste e reversão | `academic_year_test_snapshots`, funções de captura, estado e rollback, guardas de mutação | `academic_year_test_rollback`, `academic_year_test_rollback_index`, `reset_bypass_test_scope_guard` e migrações de protecção | Objectos presentes. O histórico tem duas entradas com o nome `reset_bypass_test_scope_guard`; não se deve escolher uma delas como equivalente sem comparar o estado final. |
| Reset e geração | `sge_system_reset_state`, `sge_execute_system_reset`, `sge_get_reset_generation`, `sge_enforce_reset_generation` e triggers associados | Migrações `add_admin_system_reset` e `reset_generation_handshake`, seguidas de correcções e optimizações do reset | Estado final presente; várias migrações posteriores só no histórico ou com versões distintas. |
| Estatísticas | `estatisticas_escolares`, `sge_clear_school_statistics_on_reset` e trigger associado | `estatisticas_escolares`, `system_reset_clear_statistics` e correcções do reset | Objectos presentes. |
| Infra-estrutura transversal | `set_updated_at`, protecção de perfis, funções de autorização, RLS, triggers, publicação Realtime | Migrações iniciais e migrações específicas de cada módulo | O catálogo confirma o estado actual, mas a reconstrução exige preservar dependências, permissões, publicação e ordem de criação. |

## 3. Migrações exclusivamente registadas em produção

Os seguintes nomes aparecem no histórico de produção, mas não têm ficheiro com o mesmo nome em `main`:

- Migrações iniciais: `initial_single_school_schema`, `tighten_single_school_rls`, `protect_profile_role_fields`, `bootstrap_first_admin_by_invite`, `resolve_security_advisor_findings`, `set_first_admin_profile_name`, `connect_sge_tables_realtime_and_auth_access`, `allow_server_admin_profile_updates`.
- Histórico Escolar: `ignore_unmatched_academic_history_students`, `academic_history_update_existing_enrollment`, `academic_history_secure_grade_replacement`.
- Existem ainda versões históricas com o mesmo nome lógico de ficheiros actuais, mas timestamps diferentes; estas estão discriminadas no relatório de reconciliação.

Os objectos finais relacionados com estas áreas aparecem nos snapshots actuais. Para reconstruir o projecto de testes, o SQL exacto destas migrações não deve ser inventado: deve ser recuperado de backups/versionamento disponível ou reconstruído a partir dos objectos actuais, assinalando explicitamente quando a reconstrução não reproduz o histórico original.

## 4. Nomes duplicados no histórico

Há duas famílias com duas versões registadas em produção:

- `academic_history_precise_matching_delete_pending`: `20261214053359` e `20261214053456`.
- `reset_bypass_test_scope_guard`: `20261217032223` e `20261217032233`.

Não apagar, inserir, renomear ou reordenar registos em `supabase_migrations.schema_migrations`. A reconstrução deve partir do estado final dos objectos, não de uma tentativa de “corrigir” retroactivamente o histórico.

## 5. Dependências e ordem de reconstrução proposta

A ordem abaixo é uma proposta lógica, ainda não um plano SQL executável:

1. **Pré-requisitos Supabase:** extensões necessárias, schemas, roles Supabase existentes, tipos e funções auxiliares de autenticação.
2. **Base escolar:** tabelas nucleares, chaves, índices, triggers base, funções de protecção de perfis.
3. **Professores e permissões:** tabela de professores, funções privadas de normalização/atribuição, políticas RLS.
4. **Histórico Escolar:** núcleo de tabelas e relações; depois funções de importação; depois revisão, substituição, arquivo, relatórios e edição manual.
5. **Conselho:** tabela privada, políticas e funções transaccionais; dependência das funções de autorização e das tabelas escolares.
6. **Fecho do Ano:** tabelas e relações; funções de consolidação; revisão de identidade; arquivo; transição; reabertura.
7. **Reversão de testes:** snapshots, funções de captura/rollback e guardas de mutação; validar dependência com Histórico Escolar e Fecho do Ano.
8. **Reset e estatísticas:** estado do reset, função de reset, geração, triggers e limpeza de estatísticas. Esta fase deve ser testada por último, em ambiente descartável.
9. **Segurança e integração:** RLS/policies, grants directos, default privileges, Storage, Realtime, publicação e validação de acesso por perfil.

## 6. Bloqueios antes de reconstruir

- O snapshot de funções contém 65 definições, mas está ordenado por schema/nome e não por dependência. Não executar como script único.
- O snapshot RLS contém 86 políticas e pressupõe que as tabelas, funções e roles referenciadas já existem.
- O snapshot de triggers contém 61 triggers distintos; funções referenciadas têm de estar criadas antes dos triggers.
- O snapshot de tabelas/constraints/índices não inclui ownership, grants, RLS, funções, triggers, Storage ou Realtime.
- Os privilégios predefinidos encontrados em produção concedem permissões SQL amplas a `anon` e `authenticated`. Não copiar cegamente para testes nem para futuras migrações; cada tabela exposta deve ter RLS e políticas adequadas.
- A reconstrução de Storage tem de preservar buckets, limites, MIME types e políticas, sem copiar ficheiros ou dados operacionais.
- A publicação Realtime deve ser reconstruída explicitamente e validada com os nomes das tabelas esperadas.

## 7. Próxima sequência de trabalho

1. Extrair dos snapshots a lista normalizada de cada tabela, coluna, constraint, índice, função, política e trigger.
2. Fazer o mapeamento individual de cada objecto para a primeira migração que o cria e para as migrações posteriores que o alteram.
3. Marcar cada correspondência como **confirmada no catálogo**, **provável por nome/propósito** ou **não demonstrada**.
4. Produzir um manifesto ordenado de reconstrução e uma lista de verificações pós-criação.
5. Só depois pedir autorização explícita para reconstruir o projecto Testes `xutoongdtokqtafrizfy`.

## 8. Limites desta auditoria

- Consultas ao catálogo e histórico de migrações foram de leitura.
- Não foram executados DDL, DML, migrações, reset, importações ou operações Storage.
- O projecto Testes não foi alterado.
- Não foram lidos registos escolares nem conteúdos de objectos Storage.
- A presença dos objectos actuais não prova equivalência exacta com o SQL histórico.
