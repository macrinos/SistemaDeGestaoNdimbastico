# Reconciliação do histórico de migrações — 17/12/2026

## Resumo

- Produção: **71** registos de migração.
- Repositório `main`: **61** ficheiros SQL.
- Correspondência exacta por versão: **20**.
- Mesmo nome mas timestamp diferente: **38** ficheiros do repositório.
- Ficheiros do repositório sem qualquer nome correspondente em produção: **3**.
- Nomes existentes em produção mas ausentes no repositório: **11**.
- Nomes duplicados no histórico de produção: **2**.

**Interpretação:** a diferença 51/41 por timestamp não significa que 51 funcionalidades estejam ausentes ou que 41 ficheiros nunca tenham sido aplicados. A maioria dos casos corresponde a migrações com o mesmo nome e timestamp diferente. A tabela `supabase_migrations.schema_migrations` guarda versão/nome, não o conteúdo SQL aplicado; por isso, a equivalência de conteúdo não pode ser provada apenas por estes metadados. A comparação com o snapshot actual do catálogo é necessária para perceber o estado final dos objectos.

## Ficheiros do repositório comparados com produção

| Ficheiro em main | Versão registada em produção | Resultado |
|---|---|---|
| `20261212105018_teacher_roster_shared_accounts.sql` | `20261212105018` | VERSÃO EXACTA |
| `20261212124000_teacher_scope_access_rls.sql` | — | SEM NOME CORRESPONDENTE |
| `20261212143000_school_assets_storage.sql` | — | SEM NOME CORRESPONDENTE |
| `20261212174000_restrict_teacher_permissions_config.sql` | `20261212173459` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261212195000_add_profile_avatar_emoji.sql` | `20261212184712` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261213200000_academic_history_core.sql` | `20261213201416` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261213211108_academic_history_batch_review.sql` | `20261213211108` | VERSÃO EXACTA |
| `20261213213000_academic_history_workflows.sql` | `20261213201418` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261213213521_academic_history_fast_import.sql` | `20261213213521` | VERSÃO EXACTA |
| `20261213220000_consolidate_academic_history_audit_rls.sql` | `20261213202543` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261213220656_academic_history_resume_duplicate_import.sql` | `20261213220656` | VERSÃO EXACTA |
| `20261213223340_grant_academic_history_student_update.sql` | `20261213223340` | VERSÃO EXACTA |
| `20261214044500_academic_history_bulk_duplicate_review.sql` | `20261214044712` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214045510_academic_history_audit_log_update_privilege.sql` | `20261214045510` | VERSÃO EXACTA |
| `20261214060000_academic_history_import_parser_refresh.sql` | `20261214051011` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214061500_academic_history_import_parser_refresh_v2.sql` | `20261214051136` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214090000_academic_history_precise_matching_delete_pending.sql` | `20261214053359`, `20261214053456` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214104000_conselho_notas_transacional.sql` | `20261214093842` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214111000_conselho_resolver_decisoes.sql` | `20261214093943` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214120000_conselho_snapshot_acta.sql` | `20261214095546` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214123000_conselho_validar_votos.sql` | `20261214095734` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214130000_conselho_juri_rls_leitura.sql` | `20261214095908` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214143141_academic_history_grade_repair.sql` | `20261214143141` | VERSÃO EXACTA |
| `20261214143550_academic_history_grade_repair_privileges.sql` | `20261214143550` | VERSÃO EXACTA |
| `20261214143815_academic_history_grade_repair_private_function.sql` | `20261214143815` | VERSÃO EXACTA |
| `20261214150000_academic_history_bulk_reject_all.sql` | `20261214135231` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214180000_certificado_medias_ciclo.sql` | — | SEM NOME CORRESPONDENTE |
| `20261214190000_academic_history_replace_import.sql` | `20261214183658` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214190839_academic_history_reimport_secure_delete.sql` | `20261214190839` | VERSÃO EXACTA |
| `20261214191946_academic_history_enrollment_update_permissions.sql` | `20261214191946` | VERSÃO EXACTA |
| `20261214210000_academic_year_lifecycle_foundation.sql` | `20261215060901` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214223000_consolidate_academic_year_results.sql` | `20261215060903` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214224500_begin_academic_year_closure.sql` | `20261215060905` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214230000_academic_year_identity_review.sql` | `20261215060907` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214233000_register_academic_year_archive.sql` | `20261215060910` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214240000_execute_academic_year_transition.sql` | `20261215060912` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214243000_open_academic_year.sql` | `20261215060914` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261214250000_reopen_academic_year_closure.sql` | `20261215060916` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215120000_academic_year_final_audit_guards.sql` | `20261215060918` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215130000_academic_year_repeat_decision_outcomes.sql` | `20261215060920` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215140000_academic_year_test_rollback.sql` | `20261215064140` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215143000_academic_year_test_rollback_index.sql` | `20261215064203` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215154748_academic_history_import_report_aggregate.sql` | `20261215154748` | VERSÃO EXACTA |
| `20261215162000_academic_history_replace_all_imports_and_report_statuses.sql` | `20261215162354` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215163000_academic_history_audit_replaced_action.sql` | `20261215162758` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215174500_academic_history_archive_rejected_duplicates.sql` | `20261215164903` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215180000_academic_history_archive_report_transition_statuses.sql` | `20261215175638` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261215195000_manual_academic_history_term_edits.sql` | `20261215193628` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261216134628_add_admin_system_reset.sql` | `20261216134628` | VERSÃO EXACTA |
| `20261216140741_reset_generation_handshake.sql` | `20261216140741` | VERSÃO EXACTA |
| `20261216141621_enforce_reset_generation.sql` | `20261216141621` | VERSÃO EXACTA |
| `20261216141727_guard_preserved_settings_generation.sql` | `20261216141727` | VERSÃO EXACTA |
| `20261216143051_use_cors_safe_reset_generation_header.sql` | `20261216143051` | VERSÃO EXACTA |
| `20261216160249_fix_system_reset_delete_where_guards.sql` | `20261216160249` | VERSÃO EXACTA |
| `20261216200538_estatisticas_escolares.sql` | `20261216200538` | VERSÃO EXACTA |
| `20261216234401_system_reset_clear_statistics.sql` | `20261216234401` | VERSÃO EXACTA |
| `20261217003000_batch_reset_history_enrollments.sql` | `20261217031412` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261217040000_reset_bypass_test_scope_guard.sql` | `20261217032223`, `20261217032233` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261217043000_fix_reset_statistics_trigger_delete_guard.sql` | `20261217033920` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261217050000_reset_skip_history_grade_row_triggers.sql` | `20261217034438` | MESMO NOME / TIMESTAMP DIFERENTE |
| `20261217060000_reset_skip_all_row_guards.sql` | `20261217035418` | MESMO NOME / TIMESTAMP DIFERENTE |

## Migrações registadas em produção sem ficheiro com o mesmo nome em main

| Nome em produção | Versões |
|---|---|
| `initial_single_school_schema` | `20261212083523` |
| `tighten_single_school_rls` | `20261212083555` |
| `protect_profile_role_fields` | `20261212083602` |
| `bootstrap_first_admin_by_invite` | `20261212083623` |
| `resolve_security_advisor_findings` | `20261212083726` |
| `set_first_admin_profile_name` | `20261212084443` |
| `connect_sge_tables_realtime_and_auth_access` | `20261212091228` |
| `allow_server_admin_profile_updates` | `20261212092210` |
| `ignore_unmatched_academic_history_students` | `20261214062030` |
| `academic_history_update_existing_enrollment` | `20261214191741` |
| `academic_history_secure_grade_replacement` | `20261214191758` |

## Nomes duplicados no histórico de produção

| Nome | Versões |
|---|---|
| `academic_history_precise_matching_delete_pending` | `20261214053359`, `20261214053456` |
| `reset_bypass_test_scope_guard` | `20261217032223`, `20261217032233` |

## Limitações e decisão

- Uma migração com o mesmo nome e versão diferente pode ser idêntica, uma cópia re-timestamped, uma alteração de conteúdo ou uma revisão posterior; não assumir equivalência.
- Os três ficheiros em main sem nome correspondente em produção são `teacher_scope_access_rls`, `school_assets_storage` e `certificado_medias_ciclo`. Os objectos correspondentes existem no catálogo/Storage actual em parte, mas é necessário comparar as definições SQL e políticas antes de classificar o conteúdo como divergente.
- As onze migrações com nomes apenas em produção incluem a fundação inicial do esquema, políticas/RLS, bootstrap de administrador e revisões do Histórico Escolar. Algumas funcionalidades podem ter sido incorporadas em migrações posteriores com outro nome.
- Não reescrever o histórico de migrações nem marcar versões como aplicadas para “alinhar” os números. Primeiro comparar DDL, funções, policies, triggers, Storage e Realtime; depois produzir migrações de reconciliação idempotentes apenas para divergências demonstradas.
- Nenhuma alteração foi feita na tabela de migrações de produção.
