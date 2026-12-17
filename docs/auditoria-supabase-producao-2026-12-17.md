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


## Complemento — introspecção de catálogo (17/12/2026)

### Estrutura das tabelas próprias
- As 37 tabelas em `public/private` têm **374 colunas** no total (soma das contagens por tabela obtidas de `information_schema.columns`).
- As tabelas com mais colunas são: `academic_history_import_row_archive` (31), `academic_history_enrollments` (24), `academic_history_imports` (23), `academic_year_closures` (21), `academic_history_import_rows` (19) e `academic_history_grades` (17).
- Não existem enums definidos em `public/private`, nem materialized views ou sequences nesses esquemas, segundo as consultas efectuadas.
- As políticas RLS estão distribuídas por 36 tabelas; a tabela de cópia `private.users_legacy_duplicates_backup_20261214` não tem política RLS.
- Foram identificadas 9 funções `SECURITY DEFINER` no esquema `private` e 5 no `public`; os nomes foram inventariados, mas os corpos ainda carecem de revisão individual.
- Foram listados os nomes dos triggers por tabela; a contagem de 143 do resumo inicial é a contagem de eventos/linhas em `information_schema.triggers`, não necessariamente o número de triggers distintos.

### Verificação de exposição da tabela de cópia
- `private.users_legacy_duplicates_backup_20261214`: RLS desactivado, 68 registos, sem políticas.
- A verificação de privilégios efectivos indicou que `anon`, `authenticated` e `service_role` **não têm SELECT/INSERT/UPDATE/DELETE** nessa tabela; apenas `postgres` tem esses privilégios. A exposição directa através dos papéis normais da Data API não ficou demonstrada.
- Portanto, o alerta do inventário sobre RLS desactivado deve ser tratado como **falha de defesa em profundidade**, não como prova de que os 68 registos estão actualmente acessíveis publicamente. Não activar RLS sem definir primeiro o modelo de acesso e sem validar o processo que criou/usa a cópia.
- A consulta de todos os esquemas também encontrou tabelas internas de Auth, Realtime, Storage e Vault com RLS desactivado. São objectos geridos pelo Supabase e não devem ser alterados como parte desta reconstrução de `public/private`; a avaliação do seu acesso exige considerar os privilégios e o modelo interno de cada extensão.

### Limites desta fase
- Os metadados das colunas foram contados e inspeccionados, mas a exportação integral de todas as definições de colunas, constraints, índices e políticas foi demasiado extensa para ser validada num único retorno. A extração deve continuar por tabela/lotes pequenos.
- Os corpos das 14 funções `SECURITY DEFINER` ainda não foram auditados; é necessário rever `search_path`, verificação de identidade/autorização e privilégios de execução antes de considerar a réplica funcional.
- Nenhuma alteração foi executada na base de dados de produção ou no projecto Testes.


## Revisão inicial das funções SECURITY DEFINER

Foram inspeccionadas as definições das cinco funções `SECURITY DEFINER` do esquema `public`:

- `find_academic_history_import_by_sha256(text)`: exige `auth.uid()` e valida `private.can_manage_academic_history()`; valida o formato SHA-256 antes da consulta. Executável por authenticated, não por anon.
- `handle_new_auth_user()`: trigger de criação de perfil; atribui perfil inicial de administrador apenas quando ainda não existe administrador activo e o email corresponde ao endereço inicial configurado. Não é executável directamente por anon/authenticated (função trigger).
- `sge_enforce_reset_generation()`: trigger de protecção das escritas; valida o cabeçalho de geração. A função tem EXECUTE concedido a anon/authenticated, mas é uma função trigger, não invocável como função SQL normal. Rever futuramente a necessidade de revogar EXECUTE a PUBLIC por higiene de privilégios.
- `sge_execute_system_reset(uuid)`: executável apenas por `service_role` entre os papéis testados; valida se o UUID recebido corresponde a um perfil admin activo antes de executar a limpeza transaccional. Não está executável por anon/authenticated. O backend que a invoca continua a ser parte crítica do perímetro de segurança.
- `sge_get_reset_generation()`: executável por anon/authenticated/service_role; devolve apenas o número da geração, não dados escolares. A exposição parece intencional para validação do cliente, mas deve ser confirmada com a implementação do frontend.

Todas as cinco funções usam `search_path` definido explicitamente. Nas funções privadas SECURITY DEFINER também foi confirmado `search_path='' ` (lista vazia), o que reduz risco de resolução de objectos por schemas não confiáveis. Os corpos das nove funções privadas ainda não foram analisados individualmente.

### Conclusão provisória de segurança
- Não foi detectada, nesta amostra, uma função de reset executável por anon/authenticated.
- A função de geração expõe apenas um contador; o trigger de guarda tem ACL de execução ampla, mas não é directamente invocável como função comum.
- Esta revisão não substitui auditoria integral de grants, dependências, políticas e corpos das funções privadas.


## Revisão complementar das funções privadas privilegiadas

Foram também lidos os corpos das funções privadas seguintes:

- `archive_academic_history_import_exceptions(uuid)`: exige sessão autenticada e `private.can_manage_academic_history()`; arquiva linhas rejeitadas/duplicadas antes de as remover das tabelas operacionais, e regista auditoria.
- `clear_academic_history_enrollment_grades(uuid)`: exige sessão e permissão de gestão do Histórico Escolar; confirma que a matrícula existe antes de apagar as classificações associadas.
- `repair_academic_history_import_committed_grades(uuid,jsonb)`: exige sessão e permissão; valida o formato da lista, associa linhas à importação, compara o nome original e valida códigos/tipos/variantes antes de inserir/actualizar classificações.
- `replace_academic_history_import_with_rows(jsonb,jsonb)`: exige sessão e permissão; valida metadados e SHA-256, serializa reimportações com advisory lock, regista auditoria, substitui as versões da mesma combinação ano/classe/turma/turno e volta a preparar as linhas.
- `save_manual_academic_history_term_internal(text,jsonb,jsonb,text)`: exige sessão e permissão; bloqueia o aluno actual, associa/cria identidade histórica, valida classe/currículo/disciplinas e língua estrangeira, regista valores anteriores/novos e auditoria. A função calcula MFD pela média simples MT1/MT2/MT3 com arredondamento a inteiro; confirmar compatibilidade histórica deste cálculo por currículo/ano antes de reutilizar a função fora do fluxo manual actual.
- `private.is_active_staff()` e `private.is_admin()`: verificam o perfil associado a `auth.uid()`, estado activo e papel autorizado; usam `search_path` vazio.
- `private.teacher_has_council(text,text)`: valida o utilizador autenticado e compara a classe/turmas de Conselho no registo de utilizador.

Nesta amostra, as funções de escrita do Histórico Escolar verificam autenticação e autorização antes das operações. A revisão é estática dos corpos, não um teste funcional nem uma auditoria de todos os chamadores, políticas ou dependências.


## Constraints, relações, índices, RLS e privilégios — verificação de catálogo

### Contagens confirmadas em 17/12/2026

| Objecto | public | private | Total |
|---|---:|---:|---:|
| Tabelas base | — | — | 37 |
| Constraints | 142 | 4 | 146 |
| Chaves estrangeiras | 39 | 0 | 39 |
| Índices | 82 | 3 | 85 |
| Políticas RLS | 82 | 4 | 86 |
| Triggers distintos | 61 | 0 | 61 |
| Linhas de eventos de trigger | 143 | 0 | 143 |

A contagem anterior de 143 triggers correspondia a linhas/eventos em `information_schema.triggers`. A contagem de triggers distintos é 61. Os 39 relacionamentos FK foram enumerados individualmente; as relações do Histórico Escolar e do Fecho do Ano usam predominantemente `ON DELETE RESTRICT`, enquanto referências a utilizadores Auth usam `ON DELETE SET NULL` e `profiles.id` usa `ON DELETE CASCADE`.

### Cobertura RLS

- Todas as tabelas próprias de `public` têm RLS activo e pelo menos uma política.
- A única tabela própria sem RLS é `private.users_legacy_duplicates_backup_20261214`; não tem políticas e os papéis `anon`, `authenticated` e `service_role` não têm privilégios de tabela nela.
- O esquema `private` não concede USAGE a `anon`; concede USAGE a `authenticated`. A tabela de cópia mantém apenas o alerta de defesa em profundidade já descrito.
- As 86 políticas são permissivas. A política da tabela de cópia não existe; a tabela `private.conselho_decisoes` tem políticas separadas para SELECT/INSERT/UPDATE/DELETE. As tabelas operacionais gerais usam as políticas `active_staff_*` e `admin_delete`; Histórico Escolar e Fecho do Ano têm políticas próprias de administração.

### Privilégios de anon — observação relevante

O papel `anon` tem privilégios SQL de tabela (SELECT/INSERT/UPDATE/DELETE) em duas tabelas públicas: `certificado_medias_ciclo` e `estatisticas_escolares`. Também tem SELECT em `sge_system_reset_state`. Porém, as políticas RLS destas três tabelas estão explicitamente limitadas ao papel `authenticated`, e RLS está activo. Assim, a concessão SQL por si só **não demonstra acesso efectivo aos dados por sessões anónimas**; o filtro RLS não tem política aplicável a `anon` nestas tabelas. Continua a ser uma concessão excessiva e desnecessária a rever, mas não foi revogada nesta auditoria.

O papel `anon` também apresenta privilégios SELECT/UPDATE em duas sequences de auditoria. Não foi demonstrado privilégio USAGE/UPDATE suficiente para consumir valores dessas sequences; avaliar os ACLs exactos das sequences antes de propor revogação.

### Índices e extensões

- 85 índices: 60 índices únicos em `public` e 3 índices únicos em `private`; 9 índices parciais em `public`.
- Extensões instaladas: `pg_stat_statements 1.11`, `pg_trgm 1.6`, `pgcrypto 1.3`, `plpgsql 1.0`, `supabase_vault 0.3.2` e `uuid-ossp 1.1`.
- Foram enumeradas as definições dos índices das tabelas operacionais principais; a extracção integral dos restantes índices e da expressão completa de todas as políticas deve ser preservada em lotes pequenos antes da reconstrução.

### Decisão de segurança

Não executar revogações, alterações RLS ou mudanças de grants em produção nesta fase. A eventual limpeza dos privilégios de `anon` exige primeiro verificar se algum fluxo legado depende de permissões SQL, mesmo que actualmente a política RLS não permita operações anónimas. A reconstrução do staging deve reproduzir o estado actual primeiro e separar melhorias de segurança numa migração posterior, testada.


## Triggers e protecções transaccionais

A relação de triggers foi normalizada por trigger distinto e função chamada. Os principais grupos são:

- `sge_enforce_reset_generation`: 34 triggers em tabelas públicas. Executa antes de INSERT/UPDATE/DELETE e exige que o cabeçalho do cliente corresponda à geração actual; só contorna a validação quando `sge.allow_reset='on'` na transacção privilegiada do reset.
- `private.guard_academic_year_test_scope_mutation`: 7 triggers em `alunos`, `cfg` e tabelas centrais do Histórico Escolar. Bloqueia alterações aos anos abrangidos por um teste reversível activo, excepto quando a transacção identifica explicitamente o fecho autorizado ou o reset.
- `set_updated_at`: 13 triggers de actualização de timestamps em tabelas operacionais.
- Protecção de perfis: trigger `protect_profile_privileges` em `profiles`; para utilizadores não-admin impede alteração de role, status, permissions e email, permitindo apenas os campos próprios autorizados.
- Teste reversível do ano: triggers BEFORE/AFTER em `academic_year_closures` e `academic_year_identity_reviews` criam/actualizam snapshots e impedem substituir uma versão de teste antes da reversão.
- Rotação do arquivo de importação: `private.rotate_academic_history_archive_batch` gera novo identificador de lote quando a assinatura SHA-256 é limpa para reimportação.
- Reset: `sge_clear_school_statistics_on_reset` elimina estatísticas escolares quando a geração aumenta e inclui a contagem no relatório do reset.

Foram lidos os corpos das funções de guarda e snapshot. As funções de teste reversível não são SECURITY DEFINER e usam `search_path=public, pg_temp`; as funções privilegiadas de reset/perfil usam `search_path` explícito. A revisão confirma a intenção estrutural, mas ainda não é um teste de execução de cenários concorrentes nem de rollback.

## Próxima camada de reconstrução

A estrutura relacional e os mecanismos de protecção próprios estão agora inventariados em contagem e em amostras de definições. Para tornar a réplica de staging reprodutível faltam: (1) extrair as colunas completas por tabela em blocos pequenos; (2) completar as expressões integrais das políticas e ACLs de funções/sequences; (3) inventariar publicação Realtime e objectos Storage; (4) comparar as definições actuais com as migrações versionadas no repositório para separar divergências reais de diferenças de timestamp/histórico.


## Realtime, Storage e inventário de rotinas

### Realtime

A publicação `supabase_realtime` contém 14 tabelas públicas: `alunos`, `cfg`, `chat_comunicados`, `comunicados_store`, `config`, `conversas_privadas`, `historico`, `msgs_conversas`, `notas`, `profiles`, `school_settings`, `teacher_permissions`, `typing_indicators` e `users`. As tabelas de Histórico Escolar e Fecho do Ano não estão nesta publicação. A reconstrução deve manter esta selecção exacta até existir decisão funcional em contrário.

### Storage

Foram encontrados dois buckets:

- `academic-year-archives`: privado, limite 100 MiB, apenas ZIP. As políticas de `storage.objects` restringem leitura/inserção a utilizadores autenticados administradores; a eliminação só é permitida para objectos órfãos (sem registo correspondente em `academic_year_archives`).
- `school-assets`: público, limite 5 MiB, formatos PNG/JPEG/WebP/GIF/SVG. A leitura pública é intencional segundo a política `school_assets_public_read`; inserção/actualização/eliminação estão limitadas a administradores activos autenticados.

Não foram consultados nomes de ficheiros nem conteúdos de objectos Storage. O inventário registou apenas metadados dos buckets e políticas.

### Rotinas SQL

O catálogo devolveu 65 funções/procedures em `public/private`. Foram identificadas 9 funções `SECURITY DEFINER` privadas e 5 públicas; as restantes rotinas são invoker/trigger helpers. A função `private.can_manage_academic_history()` é invoker (não SECURITY DEFINER), usa `search_path='' ` e é usada pelas rotinas privadas de escrita para validar o perfil da sessão. A função de protecção de perfis é trigger-only e não tem EXECUTE directo concedido aos papéis verificados.

O inventário inclui ainda as rotinas de Conselho (`sge_conselho_guardar_voto`, `sge_conselho_concluir`, `sge_conselho_decisoes_ano`), transição/fecho do ano, Histórico Escolar, snapshots reversíveis, sincronização de geração e reset. A análise funcional integral das 65 rotinas ainda não foi concluída; o objectivo desta fase é preservar assinaturas, permissões, dependências e definições, sem as executar.


## ACL e privilégios predefinidos — aprofundamento

### Privilégios predefinidos para novos objectos

Foram confirmadas entradas `pg_default_acl` para os roles criadores `postgres` e `supabase_admin` no esquema `public`:

- Novas tabelas: privilégios SQL amplos para `anon`, `authenticated`, `postgres` e `service_role` (incluindo SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER e MAINTAIN).
- Novas sequences: SELECT/USAGE/UPDATE para os mesmos papéis.
- Novas funções: EXECUTE para os mesmos papéis.

Isto é compatível com o modelo habitual de permissões da Data API Supabase, em que RLS deve restringir o acesso efectivo. Na produção actual, todas as 35 tabelas próprias públicas têm RLS activo. O risco é de regressão futura: uma tabela pública criada sem RLS herdará privilégios SQL para `anon`. Portanto, todas as futuras migrações devem activar RLS e criar políticas explícitas na mesma migração, antes de disponibilizar a tabela.

### Execução de funções por anon

Foram identificadas funções com EXECUTE para `anon` e/ou PUBLIC. As duas funções de escrita do Fecho do Ano com EXECUTE para anon são invoker (não SECURITY DEFINER) e começam por validar `auth.uid()` e `private.is_admin()` antes de qualquer escrita:

- `public.begin_academic_year_closure(text,text)`
- `public.consolidate_academic_year_results(uuid,text,text,jsonb,jsonb,jsonb)`

Assim, a concessão de EXECUTE não permite a um pedido anónimo iniciar ou consolidar um fecho, dado o controlo de autorização explícito. Ainda assim, a permissão é desnecessária e deve ser revista numa futura migração de hardening, após verificar os chamadores do frontend.

Outras permissões EXECUTE para anon correspondem a funções trigger-only (`set_updated_at`, `sge_enforce_reset_generation`, `sge_clear_school_statistics_on_reset`) ou à leitura do contador `sge_get_reset_generation()`. Funções trigger-only não são invocáveis como funções SQL normais; `sge_get_reset_generation()` expõe apenas o contador de geração.

### Sequências de auditoria

Ao contrário da leitura inicial por `information_schema.role_table_grants`, a verificação directa de ACLs confirmou que anon tem SELECT/USAGE/UPDATE nas duas sequences de auditoria (`academic_history_audit_log_id_seq` e `academic_year_audit_log_id_seq`). É uma consequência dos privilégios predefinidos; não concede por si só acesso aos registos de auditoria. Recomenda-se restringir o acesso directo às sequences numa migração de hardening, depois de validar o uso por funções e clientes.

### Snapshot de privilégios predefinidos

O ficheiro `docs/auditoria-supabase/snapshot-default-privileges-2026-12-17.sql` contém as 24 entradas observadas em `pg_default_acl`. É um registo do estado de produção, não uma recomendação para copiar cegamente para staging ou produção.


## Validação estrutural final desta ronda

- 146/146 constraints validadas; nenhuma constraint NOT VALID e nenhuma DEFERRABLE.
- 85/85 índices válidos e prontos; 63 únicos e 9 parciais.
- 2 sequences de identidade, correspondentes às colunas identity dos dois logs de auditoria; não existem colunas geradas.
- Não foram encontrados outros objectos de tabela particionada ou views nos esquemas próprios nesta verificação.

## Artefactos técnicos extraídos do catálogo de produção

Os ficheiros seguintes foram criados na branch isolada `audit/producao-schema-inventory`. São snapshots documentais do catálogo, não migrações aprovadas nem instruções para executar em produção:

1. [Tabelas, constraints e índices](auditoria-supabase/snapshot-tabelas-constraints-indices-2026-12-17.sql) — 37 tabelas, 146 constraints e 30 índices adicionais (os índices de PK/UNIQUE são gerados pelas constraints).
2. [Políticas RLS](auditoria-supabase/snapshot-rls-policies-2026-12-17.sql) — 36 tabelas com RLS activo e 86 políticas.
3. [Triggers](auditoria-supabase/snapshot-triggers-2026-12-17.sql) — 61 triggers distintos.
4. [Funções e procedures](auditoria-supabase/snapshot-funcoes-2026-12-17.sql) — 65 definições, 219.952 bytes, sem correspondências aos padrões de tokens/chaves/passwords pesquisados.
5. [Privilégios predefinidos](auditoria-supabase/snapshot-default-privileges-2026-12-17.sql) — 24 entradas de default ACL para os roles criadores observados.

### Limitação de aplicação

Os snapshots foram extraídos directamente do catálogo e têm consistência estrutural, mas ainda não foram aplicados nem validados num PostgreSQL de staging. A ordem das funções, ownership, ACLs directos, políticas de Storage, publicação Realtime, extensões e dependências entre esquemas têm de ser orquestradas antes de uma reconstrução. Em particular, o ficheiro de funções está ordenado por schema/nome para facilitar auditoria, não por dependência de criação; não deve ser executado como script único sem reordenar.

### Próxima etapa técnica

Comparar estes snapshots com as 61 migrações versionadas em `main/supabase/migrations` e as 71 migrações registadas no Supabase, associando cada objecto à migração que o introduziu/alterou. Depois gerar um plano de reconstrução para o projecto Testes, com ordem de criação, ACLs, políticas, Storage e Realtime. O projecto Testes permanece intocado nesta fase.


## Reconciliação rigorosa do histórico de migrações (17/12/2026)

A comparação actualizada confirmou 71 registos em produção e 61 ficheiros em `main/supabase/migrations`, mas clarificou a interpretação da diferença por timestamp:

- 20 ficheiros têm correspondência exacta por versão.
- 38 ficheiros têm o mesmo nome de migração em produção, mas timestamp/versão diferente.
- Apenas 3 ficheiros de `main` não têm nome correspondente no histórico de produção: `teacher_scope_access_rls`, `school_assets_storage` e `certificado_medias_ciclo`.
- 11 nomes de migração existem em produção mas não em `main`.
- Há dois nomes duplicados no histórico de produção: `academic_history_precise_matching_delete_pending` e `reset_bypass_test_scope_guard`, cada um com duas versões registadas.

Isto corrige a leitura simplista dos 51/41 casos por versão: 38 são sobretudo deriva de timestamp para o mesmo nome, não prova de funcionalidades ausentes. O nome igual também não prova que o conteúdo SQL seja idêntico. O histórico de migrações não guarda o conteúdo aplicado; a prova tem de vir da comparação dos objectos actuais com as definições versionadas.

[Ver reconciliação completa, ficheiro a ficheiro](auditoria-supabase/reconciliacao-migracoes-2026-12-17.md).

**Regra mantida:** não alinhar timestamps artificialmente, não inserir/remover linhas no histórico de migrações e não marcar migrações como aplicadas. A reconciliação deve ser feita por objecto real e apenas depois gerar migrações correctivas idempotentes.
