# Auditoria estrutural — Supabase produção

> Inventário de metadados, sem exportar registos escolares. Nenhum DDL ou escrita foi executado na produção.

## Alvos
- Produção: `fffnlfuaivihjyychffy`
- Staging: `xutoongdtokqtafrizfy`
- Repositório: `macrinos/SistemaDeGestaoNdimbastico`, branch `main`

## Resumo verificado
- Migrações registadas em produção: **71**
- Ficheiros SQL no repositório: **61**
- Tabelas nos esquemas public/private: **37**
- Funções/procedures public/private: **65**
- Políticas RLS public/private: **86**
- Triggers public/private: **143**
- Índices public/private: **85**
- Views public/private: **0**

## Migrações registadas em produção sem ficheiro com a mesma versão no repositório
- `20261212083523_initial_single_school_schema`
- `20261212083555_tighten_single_school_rls`
- `20261212083602_protect_profile_role_fields`
- `20261212083623_bootstrap_first_admin_by_invite`
- `20261212083726_resolve_security_advisor_findings`
- `20261212084443_set_first_admin_profile_name`
- `20261212091228_connect_sge_tables_realtime_and_auth_access`
- `20261212092210_allow_server_admin_profile_updates`
- `20261212173459_restrict_teacher_permissions_config`
- `20261212184712_add_profile_avatar_emoji`
- `20261213201416_academic_history_core`
- `20261213201418_academic_history_workflows`
- `20261213202543_consolidate_academic_history_audit_rls`
- `20261214044712_academic_history_bulk_duplicate_review`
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
- `20261214183658_academic_history_replace_import`
- `20261214191741_academic_history_update_existing_enrollment`
- `20261214191758_academic_history_secure_grade_replacement`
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
- `20261215162354_academic_history_replace_all_imports_and_report_statuses`
- `20261215162758_academic_history_audit_replaced_action`
- `20261215164903_academic_history_archive_rejected_duplicates`
- `20261215175638_academic_history_archive_report_transition_statuses`
- `20261215193628_manual_academic_history_term_edits`
- `20261217031412_batch_reset_history_enrollments`
- `20261217032223_reset_bypass_test_scope_guard`
- `20261217032233_reset_bypass_test_scope_guard`
- `20261217033920_fix_reset_statistics_trigger_delete_guard`
- `20261217034438_reset_skip_history_grade_row_triggers`
- `20261217035418_reset_skip_all_row_guards`

## Ficheiros SQL do repositório sem registo com a mesma versão em produção
- `20261212124000_teacher_scope_access_rls.sql`
- `20261212143000_school_assets_storage.sql`
- `20261212174000_restrict_teacher_permissions_config.sql`
- `20261212195000_add_profile_avatar_emoji.sql`
- `20261213200000_academic_history_core.sql`
- `20261213213000_academic_history_workflows.sql`
- `20261213220000_consolidate_academic_history_audit_rls.sql`
- `20261214044500_academic_history_bulk_duplicate_review.sql`
- `20261214060000_academic_history_import_parser_refresh.sql`
- `20261214061500_academic_history_import_parser_refresh_v2.sql`
- `20261214090000_academic_history_precise_matching_delete_pending.sql`
- `20261214104000_conselho_notas_transacional.sql`
- `20261214111000_conselho_resolver_decisoes.sql`
- `20261214120000_conselho_snapshot_acta.sql`
- `20261214123000_conselho_validar_votos.sql`
- `20261214130000_conselho_juri_rls_leitura.sql`
- `20261214150000_academic_history_bulk_reject_all.sql`
- `20261214180000_certificado_medias_ciclo.sql`
- `20261214190000_academic_history_replace_import.sql`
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
- `20261215162000_academic_history_replace_all_imports_and_report_statuses.sql`
- `20261215163000_academic_history_audit_replaced_action.sql`
- `20261215174500_academic_history_archive_rejected_duplicates.sql`
- `20261215180000_academic_history_archive_report_transition_statuses.sql`
- `20261215195000_manual_academic_history_term_edits.sql`
- `20261217003000_batch_reset_history_enrollments.sql`
- `20261217040000_reset_bypass_test_scope_guard.sql`
- `20261217043000_fix_reset_statistics_trigger_delete_guard.sql`
- `20261217050000_reset_skip_history_grade_row_triggers.sql`
- `20261217060000_reset_skip_all_row_guards.sql`

## Conclusões e limitações
1. A comparação é pela versão (timestamp), não pelo nome. Migrações com nomes semelhantes mas versões diferentes não são consideradas equivalentes.
2. A consulta de metadados confirma tabelas, contagens de rotinas, políticas, triggers e índices, mas não constitui dump DDL integral.
3. Não foram copiados dados de negócio nem utilizadores de Auth.
4. Não aplicar automaticamente os ficheiros actuais ao projecto Testes: o histórico de migrações diverge.
5. Próximo passo: obter DDL completo dos objectos próprios e dependências Supabase, reconstruir num ambiente descartável e comparar antes de ligar previews ao staging.

## Segurança
- Produção foi consultada apenas por listagens e SELECTs de catálogo.
- Projecto Testes permaneceu sem alterações.
- Não foram alteradas variáveis Netlify nem configurações de preview.
- Não foram lidos dados de alunos, notas, utilizadores, configurações ou tabelas operacionais.
