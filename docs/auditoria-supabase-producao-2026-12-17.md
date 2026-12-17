# Auditoria estrutural — Supabase produção

> Inventário somente de metadados. Nenhum registo de alunos, notas, utilizadores, configurações ou outros dados de negócio foi exportado. Nenhum DDL foi executado. Produção consultada apenas por SELECT/listagens.

## Alvos
- Produção: `fffnlfuaivihjyychffy`
- Staging: `xutoongdtokqtafrizfy` (vazio na verificação anterior)
- Repositório: `macrinos/SistemaDeGestaoNdimbastico`, branch `main`

## Resumo verificado
- Migrações registadas em produção: **71**
- Ficheiros SQL em `main/supabase/migrations`: **61**
- Tabelas nos esquemas public/private: **37**
- Funções/procedures encontradas nos esquemas public/private: **0** (inventário de nomes consultado)
- Políticas RLS encontradas: **0** (inventário de nomes consultado)
- Triggers encontrados: **0** (inventário de nomes consultado)

## Tabelas
- `public.profiles`
- `public.alunos`
- `public.notas`
- `public.users`
- `public.cfg`
- `public.config`
- `public.historico`
- `public.comunicados_store`
- `public.chat_comunicados`
- `public.conversas_privadas`
- `public.msgs_conversas`
- `public.typing_indicators`
- `public.teacher_permissions`
- `public.school_settings`
- `public.teachers`
- `public.academic_history_curricula`
- `public.academic_history_curriculum_disciplines`
- `public.academic_history_students`
- `public.academic_history_imports`
- `public.academic_history_import_rows`
- `public.academic_history_student_links`
- `public.academic_history_enrollments`
- `public.academic_history_grades`
- `public.academic_history_audit_log`
- `private.conselho_decisoes`
- `public.certificado_medias_ciclo`
- `private.users_legacy_duplicates_backup_20261214`
- `public.academic_year_closures`
- `public.academic_year_results`
- `public.academic_year_identity_reviews`
- `public.academic_year_transitions`
- `public.academic_year_archives`
- `public.academic_year_audit_log`
- `public.academic_year_test_snapshots`
- `public.academic_history_import_row_archive`
- `public.sge_system_reset_state`
- `public.estatisticas_escolares`

## Migrações de produção sem ficheiro correspondente em main
- `20261212083523_initial_single_school_schema`
- `20261212083555_tighten_single_school_rls`
- `20261212083602_protect_profile_role_fields`
- `20261212083623_bootstrap_first_admin_by_invite`
- `20261212083726_resolve_security_advisor_findings`
- `20261212084443_set_first_admin_profile_name`
- `20261212091228_connect_sge_tables_realtime_and_auth_access`
- `20261212092210_allow_server_admin_profile_updates`
- `20261212105018_teacher_roster_shared_accounts`
- `20261212173459_restrict_teacher_permissions_config`
- `20261212184712_add_profile_avatar_emoji`
- `20261213201416_academic_history_core`
- `20261213201418_academic_history_workflows`
- `20261213202543_consolidate_academic_history_audit_rls`
- `20261213211108_academic_history_batch_review`
- `20261213213521_academic_history_fast_import`
- `20261213220656_academic_history_resume_duplicate_import`
- `20261213223340_grant_academic_history_student_update`
- `20261214044712_academic_history_bulk_duplicate_review`
- `20261214045510_academic_history_audit_log_update_privilege`
- `20261214051011_academic_history_import_parser_refresh`
- `20261214051136_academic_history_import_parser_refresh_v2`
- `20261214053359_academic_history_precise_matching_delete_pending`
- `20261214053456_academic_history_precise_matching_delete_pending`
- `20261214062030_ignore_unmatched_academic_history_students`
- `20261214093842_conselho_notas_transacional`
- `20261214093943_conselho_resolver_decisoes`
- `20261214095546_conselho_snapshot_acta`
- `20261214095734_conselho_validar_votos`
- `20261214095908_conselho_juri_rls_leitura`
- `20261214135231_academic_history_bulk_reject_all`
- `20261214143141_academic_history_grade_repair`
- `20261214143550_academic_history_grade_repair_privileges`
- `20261214143815_academic_history_grade_repair_private_function`
- `20261214183658_academic_history_replace_import`
- `20261214190839_academic_history_reimport_secure_delete`
- `20261214191741_academic_history_update_existing_enrollment`
- `20261214191758_academic_history_secure_grade_replacement`
- `20261214191946_academic_history_enrollment_update_permissions`
- `20261215060901_academic_year_lifecycle_foundation`
- `20261215060903_consolidate_academic_year_results`
- `20261215060905_begin_academic_year_closure`
- `20261215060907_academic_year_identity_review`
- `20261215060910_register_academic_year_archive`
- `20261215060912_execute_academic_year_transition`
- `20261215060914_open_academic_year`
- `20261215060916_reopen_academic_year_closure`
- `20261215060918_academic_year_final_audit_guards`
- `20261215060920_academic_year_repeat_decision_outcomes`
- `20261215064140_academic_year_test_rollback`
- `20261215064203_academic_year_test_rollback_index`
- `20261215154748_academic_history_import_report_aggregate`
- `20261215162354_academic_history_replace_all_imports_and_report_statuses`
- `20261215162758_academic_history_audit_replaced_action`
- `20261215164903_academic_history_archive_rejected_duplicates`
- `20261215175638_academic_history_archive_report_transition_statuses`
- `20261215193628_manual_academic_history_term_edits`
- `20261216134628_add_admin_system_reset`
- `20261216140741_reset_generation_handshake`
- `20261216141621_enforce_reset_generation`
- `20261216141727_guard_preserved_settings_generation`
- `20261216143051_use_cors_safe_reset_generation_header`
- `20261216160249_fix_system_reset_delete_where_guards`
- `20261216200538_estatisticas_escolares`
- `20261216234401_system_reset_clear_statistics`
- `20261217031412_batch_reset_history_enrollments`
- `20261217032223_reset_bypass_test_scope_guard`
- `20261217032233_reset_bypass_test_scope_guard`
- `20261217033920_fix_reset_statistics_trigger_delete_guard`
- `20261217034438_reset_skip_history_grade_row_triggers`
- `20261217035418_reset_skip_all_row_guards`

## Ficheiros de migração em main sem registo correspondente em produção
- `20261212105018_teacher_roster_shared_accounts.sql`
- `20261212124000_teacher_scope_access_rls.sql`
- `20261212143000_school_assets_storage.sql`
- `20261212174000_restrict_teacher_permissions_config.sql`
- `20261212195000_add_profile_avatar_emoji.sql`
- `20261213200000_academic_history_core.sql`
- `20261213211108_academic_history_batch_review.sql`
- `20261213213000_academic_history_workflows.sql`
- `20261213213521_academic_history_fast_import.sql`
- `20261213220000_consolidate_academic_history_audit_rls.sql`
- `20261213220656_academic_history_resume_duplicate_import.sql`
- `20261213223340_grant_academic_history_student_update.sql`
- `20261214044500_academic_history_bulk_duplicate_review.sql`
- `20261214045510_academic_history_audit_log_update_privilege.sql`
- `20261214060000_academic_history_import_parser_refresh.sql`
- `20261214061500_academic_history_import_parser_refresh_v2.sql`
- `20261214090000_academic_history_precise_matching_delete_pending.sql`
- `20261214104000_conselho_notas_transacional.sql`
- `20261214111000_conselho_resolver_decisoes.sql`
- `20261214120000_conselho_snapshot_acta.sql`
- `20261214123000_conselho_validar_votos.sql`
- `20261214130000_conselho_juri_rls_leitura.sql`
- `20261214143141_academic_history_grade_repair.sql`
- `20261214143550_academic_history_grade_repair_privileges.sql`
- `20261214143815_academic_history_grade_repair_private_function.sql`
- `20261214150000_academic_history_bulk_reject_all.sql`
- `20261214180000_certificado_medias_ciclo.sql`
- `20261214190000_academic_history_replace_import.sql`
- `20261214190839_academic_history_reimport_secure_delete.sql`
- `20261214191946_academic_history_enrollment_update_permissions.sql`
- `20261214210000_academic_year_lifecycle_foundation.sql`
- `20261214223000_consolidate_academic_year_results.sql`
- `20261214224500_begin_academic_year_closure.sql`
- `20261214230000_academic_year_identity_review.sql`
- `20261214233000_register_academic_year_archive.sql`
- `20261214240000_execute_academic_year_transition.sql`
- `20261214243000_open_academic_year.sql`
- `20261214250000_reopen_academic_year_closure.sql`
- `20261215120000_academic_year_final_audit_guards.sql`
- `20261215130000_academic_year_repeat_decision_outcomes.sql`
- `20261215140000_academic_year_test_rollback.sql`
- `20261215143000_academic_year_test_rollback_index.sql`
- `20261215154748_academic_history_import_report_aggregate.sql`
- `20261215162000_academic_history_replace_all_imports_and_report_statuses.sql`
- `20261215163000_academic_history_audit_replaced_action.sql`
- `20261215174500_academic_history_archive_rejected_duplicates.sql`
- `20261215180000_academic_history_archive_report_transition_statuses.sql`
- `20261215195000_manual_academic_history_term_edits.sql`
- `20261216134628_add_admin_system_reset.sql`
- `20261216140741_reset_generation_handshake.sql`
- `20261216141621_enforce_reset_generation.sql`
- `20261216141727_guard_preserved_settings_generation.sql`
- `20261216143051_use_cors_safe_reset_generation_header.sql`
- `20261216160249_fix_system_reset_delete_where_guards.sql`
- `20261216200538_estatisticas_escolares.sql`
- `20261216234401_system_reset_clear_statistics.sql`
- `20261217003000_batch_reset_history_enrollments.sql`
- `20261217040000_reset_bypass_test_scope_guard.sql`
- `20261217043000_fix_reset_statistics_trigger_delete_guard.sql`
- `20261217050000_reset_skip_history_grade_row_triggers.sql`
- `20261217060000_reset_skip_all_row_guards.sql`

## Limitações e decisões
1. A comparação acima é por identificador/nome normalizado; não prova equivalência do conteúdo SQL.
2. O inventário de tabelas e metadados não é um dump DDL completo. Não contém corpos de funções, definições integrais de constraints, permissões de objectos, configuração de Auth, Storage, Realtime publications, Secrets, Edge Functions nem configurações de rede.
3. Não aplicar automaticamente as migrações existentes ao staging: há divergências de histórico e migrações ausentes.
4. Não importar dados de produção.
5. Próximo passo técnico: reconstruir um snapshot DDL controlado e versionado, incluindo dependências Supabase (Auth apenas por referências, sem copiar utilizadores), testar numa base descartável e comparar a estrutura resultante antes de apontar previews para staging.
6. Não ligar o preview PR #109 ao staging nem efectuar testes de escrita até validar o snapshot e configurar explicitamente as variáveis de ambiente.

## Proveniência
Consulta efectuada via ferramentas administrativas Supabase, exclusivamente leitura, em 17-12-2026.
