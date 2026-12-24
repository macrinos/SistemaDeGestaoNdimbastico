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
- Foi acrescentada uma migração de hardening para reproduzir a protecção RLS da MCN e remover privilégios DDL/destrutivos dos papéis de cliente:
  - `20261224120000_sge_public_rls_and_client_privilege_hardening.sql`
  - `20261224140000_sge_vip_database_authorization_hardening.sql`
  - `20261224141000_sge_vip_profile_scope_guard.sql`

Resultado inicial: 76 ficheiros SQL no nível principal de `supabase/migrations`. Foram depois acrescentadas duas migrações de hardening VIP e quatro migrações do gestor de bases de dados/transferência, totalizando 84 ficheiros activos.

## Correspondência com a main

- 20 das 22 migrações posteriores à reconstrução têm conteúdo SQL equivalente a ficheiros existentes na `main` (comparação lexical, ignorando comentários e espaços). A migração ZIP local foi renomeada para `20261223131951_academic_year_local_zip_only.sql`, o nome actualmente usado pela `main`; o conteúdo SQL é idêntico.
- Duas migrações existem no histórico da MCN sem ficheiro equivalente na `main`:
  - `validate_current_student_identity`
  - `sge_flexible_note_permissions_and_audit`
- Duas migrações da `main` ainda não aplicadas na MCN são acrescentadas após as 73 migrações recuperadas.
- A migração de hardening final activa RLS em todas as tabelas públicas existentes e instala um event trigger para tabelas públicas futuras. Também revoga `TRUNCATE`, `REFERENCES` e `TRIGGER` de `anon` e `authenticated`, incluindo os privilégios por omissão do proprietário `postgres`. Como o papel de migração `postgres` não é membro de `supabase_admin`, a migração não tenta alterar os privilégios por omissão deste último: exige que as tabelas públicas sejam criadas por `postgres` e bloqueia a criação de tabelas públicas por outros proprietários. Em PostgreSQL 17 ou superior, revoga também `MAINTAIN`. A migração valida a propriedade da função e do event trigger, o tipo de evento e bloqueia ACLs globais ou específicas do schema, incluindo privilégios herdados por associação a outros papéis, que possam reintroduzir esses privilégios em tabelas futuras criadas por `postgres`.

## Arquivo

Os 86 ficheiros SQL que estavam na `main` foram preservados, sem alteração de conteúdo, em:

`supabase/migrations/_archive/main-before-reconciliation/`

O arquivo é histórico e **não deve ser aplicado**. Apenas os 84 ficheiros SQL directamente no nível principal de `supabase/migrations` constituem a sequência executável desta preparação.

## Segurança e limites

- Esta sequência destina-se à instalação num projecto Supabase novo e vazio.
- Não aplicar esta sequência sobre a MCN existente nem sobre uma base de dados com dados.
- Não executar `supabase db reset` para preparar uma base de dados com dados.
- A sequência SQL não transfere dados escolares nem substitui a configuração de Auth, Storage, Edge Functions, secrets ou serviços Realtime; esses elementos exigem provisionamento próprio.
- A migração de hardening deve ser executada com o papel Supabase `postgres`, que tem capacidade Supabase para criar event triggers. Não tenta alterar os privilégios por omissão de `supabase_admin`.
- O SQL foi recuperado do histórico remoto e validado por instalação num projecto de teste isolado (ver secção de validação abaixo).
- Não foi criada nem aplicada qualquer migração na MCN.
- A validação SQL em projecto descartável foi concluída; a validação de invocação real das Edge Functions e a equivalência integral das definições de Auth continuam pendentes.

## Correcções confirmadas durante a validação experimental

A instalação revelou três dependências que não estavam completamente representadas nas migrações iniciais:

1. `private.can_read_note(text, text)` existia na MCN, mas não na sequência recuperada. Foi acrescentada a `20261220001102_mcn_functions_private_07.sql` com a definição observada na MCN (`SECURITY DEFINER`, `STABLE`, `search_path=''`) e ACL limitada a `authenticated`; `anon` não recebe `EXECUTE`.
2. A migração `20261222192932_school_insignia_storage_policies.sql` criava políticas para `school-assets`, mas não criava o bucket. Foi acrescentada a criação/reconciliação idempotente do bucket com a configuração observada na MCN: público, limite de 5 MiB e MIME types PNG/JPEG/WebP/GIF/SVG.
3. A migração `20261223130000_sge_minipautas_global_edit_lock.sql` inseria a configuração inicial em `public.cfg`, mas o trigger `sge_enforce_reset_generation()` bloqueava a inserção sem geração de cliente. A inserção foi envolvida num bloco transaccional que activa `sge.allow_reset` apenas durante essa operação e o desactiva imediatamente.

## Validação experimental em projecto Supabase isolado

- Projecto: `SGE-Migration-Validation-20261224` (`usddnemqmjnfpmmekiym`), organização `macrinos's Org`, região `eu-west-1`, PostgreSQL `17.12`, estado `ACTIVE_HEALTHY`.
- O destino estava inicialmente vazio: zero migrações registadas e zero tabelas de aplicação em `public`.
- As 76 migrações base distintas foram aplicadas. O histórico inicial ficou com 85 registos porque 9 migrações de definição de funções foram repetidas durante uma recuperação de execução em lotes. As 9 são ficheiros `mcn_functions_*`; não contêm DDL de tabelas nem criação de triggers. O conteúdo de função é `CREATE OR REPLACE` e foi reaplicado sem erro. Depois foram acrescentadas duas migrações VIP, cinco migrações do gestor/transferência e uma migração de seed da geração inicial: o estado actual tem 84 ficheiros SQL activos distintos e 93 registos no histórico (os mesmos 9 registos repetidos). Todos os seis ficheiros adicionais mais recentes correspondem agora aos nomes/versões dos registos aplicados.
- As versões corrigidas de `mcn_functions_private_07` e `school_insignia_storage_policies` foram reexecutadas no projecto de teste por `execute_sql`, porque as versões anteriores já tinham um registo no histórico. Assim, o esquema final foi validado com o conteúdo corrigido, mas esses dois registos históricos não representam um replay limpo das versões finais. A migração `sge_minipautas_global_edit_lock` corrigida foi aplicada como migração e registada normalmente.
- 44 tabelas públicas na baseline; após as migrações do gestor e transferência existem 51 tabelas públicas, todas com RLS activo (51/51); zero sem RLS. A única tabela adicional da MCN é `sge_backup_notas_mac4_20261223`, um backup operacional que não faz parte da estrutura de migrações e não foi copiado.
- O event trigger `ensure_rls` está activo, é propriedade de `postgres` e usa `ddl_command_end`. Testes reais de `CREATE TABLE`, `CREATE TABLE AS` e `SELECT INTO` confirmaram que as três formas criam tabelas públicas com RLS activo.
- Privilégios: em tabelas existentes e numa tabela de teste criada após as migrações, `anon` e `authenticated` não têm `TRUNCATE`, `REFERENCES`, `TRIGGER` nem `MAINTAIN`. `service_role` manteve `SELECT/INSERT/UPDATE/DELETE` nas 44 tabelas.
- Realtime: as cinco tabelas publicadas coincidem exactamente com a MCN (`alunos`, `cfg`, `config`, `notas` e `users`).
- Storage: os dois buckets e as cinco políticas em `storage.objects` coincidem com a MCN: `academic-year-archives` (privado, ZIP, 100 MiB) e `school-assets` (público, 5 MiB, imagens PNG/JPEG/WebP/GIF/SVG).
- Extensões instaladas coincidem com a MCN: `pg_stat_statements`, `pg_trgm`, `pgcrypto`, `plpgsql`, `supabase_vault` e `uuid-ossp`.
- Edge Functions `manage-users` e `reset-system` foram implantadas a partir da branch; ambas estão `ACTIVE` e com `verify_jwt=true`. O código só referencia variáveis Supabase injectadas (`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`); não foi identificada dependência de secrets personalizados.
- Auth: o projecto de teste tem zero utilizadores e zero identidades, como esperado. As definições de fornecedor, confirmação de email e restantes opções de Auth ao nível da plataforma não puderam ser comparadas com a MCN através das ferramentas disponíveis. As Edge Functions foram implantadas, mas não invocadas por não existir uma conta de teste autenticada.
- O relatório Supabase Issues mantém avisos sobre funções `SECURITY DEFINER` executáveis por clientes: 2 para `anon` e 23 para `authenticated`. Os avisos de `sge_enforce_reset_generation` e `sge_get_reset_generation` também existem na MCN; `rls_auto_enable` ficou mais restrita no teste, sem execução para `anon` ou `authenticated`. Há ainda 1 aviso de plano RLS, 32 FKs sem índice e 31 índices sem utilização observada (a base de teste não tem carga real). Estes avisos foram registados, não alterados fora do âmbito das migrações.
- Não foram criados utilizadores, alunos, professores nem dados escolares no projecto de teste.
- Não foi aplicada qualquer alteração na MCN, nem feita qualquer alteração na `main`, merge ou deploy de produção.


## Validação complementar de Auth e Edge Functions

### Edge Functions

- Foram consultadas as versões efectivamente implantadas de `manage-users` e `reset-system`.
- Os conteúdos implantados de ambos os `index.ts` coincidem byte a byte com os ficheiros da branch neste commit; o `deno.json` de `manage-users` também coincide.
- Ambas estão `ACTIVE`, versão 1, com `verify_jwt=true`.
- Foram executadas verificações estáticas automatizadas sobre o código implantado:
  - método HTTP limitado a POST (com OPTIONS para CORS);
  - validação da sessão com `auth.getUser(token)`;
  - exigência de perfil administrativo activo;
  - lista explícita de acções reservadas ao VIP em `manage-users`;
  - validação de geração nas operações mutáveis;
  - identidade VIP e perfil activo no reset;
  - confirmação literal `RESETAR` validada antes da chamada RPC;
  - RPC de reset, remoção de outras contas Auth e limpeza do bucket de arquivos;
  - preservação explícita do bucket `school-assets`;
  - nenhuma variável personalizada: apenas `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`.
- Todas as verificações estáticas acima passaram.
- A função `sge_execute_system_reset(uuid)` é `SECURITY DEFINER`, propriedade de `postgres`, e não concede `EXECUTE` a `anon` nem a `authenticated`; a Edge Function usa a chave de serviço no servidor. A função de leitura `sge_get_reset_generation()` continua executável por `anon` e `authenticated`, conforme o comportamento observado na MCN.
- Não foram enviados pedidos HTTP às Edge Functions: as ferramentas disponíveis nesta sessão permitem consultar e implantar código, mas não invocar endpoints. Os logs consultados não apresentaram uma fonte de logs de Edge Functions nem registos de invocação. Portanto, respostas HTTP, JWT inválido/ausente e fluxos autenticados não estão certificados por teste de execução.
- Não foi invocado `reset-system`: a operação é destrutiva (apaga dados escolares, contas Auth não VIP e objectos do arquivo). Não seria seguro usá-la como teste.

### Auth

- O projecto de teste está vazio em Auth: 0 utilizadores, 0 identidades, 0 sessões e 0 linhas em `auth.instances`.
- As definições de plataforma do Auth (signup, confirmação de email, provedores, URL/redirects, SMTP, expiração JWT/OTP, MFA e limites) não são representadas pelas migrações SQL.
- A documentação actual do Supabase indica que essas definições são obtidas pela Management API em `GET /v1/projects/{ref}/config/auth`. As ferramentas Supabase disponíveis nesta sessão não expõem essa operação de leitura nem permitem chamadas HTTP genéricas. Por isso, não foi possível comparar a configuração Auth da MCN com a do projecto de teste. Nenhuma configuração Auth foi alterada.
- Para provisionamento automático completo, o gestor deverá obter e aplicar essa configuração através da Management API com permissões de leitura/escrita Auth, protegendo e omitindo sempre segredos SMTP e de fornecedores nos relatórios.

### Estado desta fase

A validação estática das Edge Functions e a correspondência do código implantado com a branch passaram. A validação dinâmica dos endpoints e a equivalência das definições de Auth continuam pendentes por limitação de acesso às operações de Management API/HTTP. Não declarar esta fase como certificação integral de Auth/Edge Functions até esses testes serem executados num ambiente autenticado controlado.



## Varredura adicional de autorização do roster (2026-12-24)

Uma segunda revisão do caminho `save_teacher_roster` identificou que a Edge Function usa `service_role`, pelo que as políticas RLS, por si só, não protegem operações feitas por esse caminho. Foram fechados os seguintes caminhos para administradores não VIP:

- adição, remoção, reclassificação, alteração de identidade ou alteração de e-mail dos professores operacionais;
- alteração de turma, disciplina, horário/turno e metadados de turma, mesmo quando o professor ainda não tem conta Auth ligada;
- alteração de identidade, estado, grupo ou vínculo `operacionalProfessorId` nos registos de professores da Força de Trabalho;
- alteração de atribuições de Directores de Turma (`dtm`) e da Planificação Docente;
- execução directa da acção `sync_teachers` e sincronização privilegiada de perfis/permissões durante `save_teacher_roster`.

A revisão confirmou que as restantes acções mutáveis de gestão de contas, criação, eliminação, reconciliação e limpeza de horários estão na lista VIP ou têm verificação explícita de VIP. As acções de leitura do roster e verificação da identidade VIP permanecem acessíveis a administradores activos conforme o desenho existente.

A Edge Function `manage-users` foi novamente implantada no projecto experimental como versão 8, `ACTIVE`, com `verify_jwt=true`; o conteúdo de `index.ts` implantado coincide byte a byte com a branch (SHA-256 `56d03b59f9d8dda9f58fbc44e8d07284c4562707ba5c78c9ee5e40eeaa680007`). A `reset-system` mantém-se activa, versão 1, com `verify_jwt=true`, sem ter sido invocada.

Verificações estáticas finais confirmaram a presença de todas as guardas acima. O deploy foi aceite pelo Supabase e a função ficou activa. Não foram executados testes HTTP autenticados nem testes dinâmicos com perfis VIP/não VIP: o projecto experimental continua com zero utilizadores Auth, perfis, registos de professores e permissões de professores. A certificação dinâmica permanece pendente; não foram criadas contas de teste nem dados escolares.

A branch continua isolada. A `main` permanece no commit `d9c86c7c3f2dee0a2f8181ff4cebf935b6af87c0`; nenhuma migração ou Edge Function foi aplicada na MCN ou em produção. A comparação com `main` em 2026-12-24 indica mais de 220 commits à frente e 15 atrás; a branch inclui trabalho anterior de baseline/segurança e alterações não pertencentes ao gestor. Não deve ser integrada integralmente sem primeiro isolar os commits/ficheiros do objectivo activo.

## Contagens esperadas

| Elemento | Quantidade |
|---|---:|
| Migrações-base recuperadas | 51 |
| Migrações posteriores recuperadas | 22 |
| Migrações adicionais da main | 2 |
| Migrações adicionais de hardening | 3 |
| Migrações do gestor de bases de dados/transferência | 5 |
| Seed da geração inicial SGE | 1 |
| **Migrações activas** | **84** |
| Ficheiros originais preservados no arquivo | 86 |


## Hardening adicional de autorização VIP (2026-12-24)

Foram acrescentadas duas migrações após a validação de segurança do projecto experimental:

- `20261224140000_sge_vip_database_authorization_hardening.sql`:
  - cria `private.is_admin_vip()`, que exige simultaneamente o UUID autenticado do perfil, `role='admin'`, `status='active'` e o e-mail VIP fixo;
  - restringe INSERT de perfis, escrita de `teacher_permissions`, `teachers` e `users` ao VIP;
  - mantém as leituras administrativas existentes e a actualização dos próprios campos não privilegiados;
  - reforça `private.protect_profile_privileges()` para impedir que administradores normais alterem privilégios de outros perfis ou os seus próprios campos privilegiados.
- `20261224141000_sge_vip_profile_scope_guard.sql`:
  - estende a protecção do trigger aos campos `disciplinas` e `teacher_id`, evitando auto-alteração de âmbito/atribuições por utilizadores não VIP.

As duas migrações foram aplicadas no projecto experimental `usddnemqmjnfpmmekiym`, sem aplicação na MCN. Consultas de verificação confirmaram as políticas VIP, o proprietário `postgres` das funções, execução de `is_admin_vip()` por `authenticated` e negação a `anon`, e a presença do trigger na tabela `profiles`. Sem sessão, `is_admin()` e `is_admin_vip()` devolvem `false`.

Limite dos testes: o projecto experimental não tem contas Auth, pelo que não foram executados testes dinâmicos com sessões reais de Administrador VIP e não VIP. Os avisos SECURITY DEFINER anteriores permanecem, sem relação directa com as duas novas migrações. A validação de Auth/Edge Functions por HTTP continua pendente.


### Gestão de professores — protecção contra adição por administradores não VIP

### Protecção adicional da sincronização de professores por administradores não VIP
- A revisão adicional também protege o campo `func` dos registos existentes contra alterações de capitalização, espaços ou categoria, e uniformiza a detecção de professores nos quatro fluxos internos da Edge Function.

A revisão do fluxo com chave `service_role` identificou que a acção `sync_teachers` e o passo de sincronização executado após `save_teacher_roster` podiam actualizar `profiles`, `teacher_permissions` e o espelho `users` fora das políticas RLS. Foram corrigidos na branch:

- `sync_teachers` passou a ser uma acção exclusiva do Administrador VIP.
- Em `save_teacher_roster`, administradores não VIP continuam a poder guardar alterações não privilegiadas do roster, mas não executam a sincronização de perfis/permissões com `service_role`.
- A comparação do roster impede alterações às atribuições efectivas de turma/disciplina de todos os professores operacionais por administradores não VIP, independentemente de já terem ou não uma conta Auth ligada. Também compara as disciplinas planeadas (`ds`) para impedir alterações quando ainda não existem horários atribuídos.
- A validação também protege a identidade operacional dos professores (nome, agente, e-mail e categoria), os vínculos da Força de Trabalho (`ftId`, agente, nome, e-mail, grupo, estado e `operacionalProfessorId`), o turno e os metadados de turma, as atribuições de Directores de Turma (`dtm`) e as atribuições da Planificação Docente. Assim, o envio integral do roster não contorna a protecção através de campos fora de `profs`.
- A verificação mantém as protecções existentes contra adição, remoção e alteração de vínculos de contas.

A alteração foi revista estaticamente; falta executar testes HTTP autenticados com contas VIP e não VIP, que não existem no projecto experimental.

A Edge Function `manage-users` foi reforçada na branch e implantada no projecto experimental como versão 2:

- `assertNonVipRosterIntegrity()` já bloqueava remoções e alterações/associações de vínculos de contas;
- foi acrescentada a rejeição explícita de identificadores de professores novos no roster recebido por administradores não VIP; a identificação da função Professor normaliza espaços e maiúsculas/minúsculas para impedir bypass por variações textuais;
- administradores VIP mantêm o fluxo de criação e gestão;
- `verify_jwt=true` foi mantido.

A comparação do conteúdo implantado com a branch confirmou a presença desta validação. O teste funcional com sessão de administrador não VIP continua dependente de uma conta de teste autenticada, inexistente neste projecto isolado.


### Fecho da comparação de horários para administradores não VIP (2026-12-24)

A varredura identificou que a comparação baseada apenas nas atribuições interpretadas podia não detectar alterações a células de horário num formato não reconhecido pelo interpretador. A função `assertNonVipTeacherAssignmentsStable()` passou também a comparar integralmente os valores originais de `hor` e `hrs`, além das disciplinas, atribuições interpretadas, turno e metadados de turma. Assim, alterações a horários não reconhecidos são igualmente bloqueadas para administradores não VIP. A alteração foi aplicada apenas à branch experimental; a validação HTTP com sessões reais continua pendente.


## Gestor de bases de dados Supabase (2026-12-24)

Foram acrescentadas três migrações exclusivas do Control Plane do gestor:

- `20261224201136_sge_database_manager_control_plane.sql`: cria as tabelas de configuração OAuth, estados PKCE, ligações, projectos geridos, trabalhos de transferência e auditoria. Todas têm RLS activo; `anon` e `authenticated` não recebem privilégios de leitura/escrita. Os segredos são guardados no Supabase Vault através de funções `SECURITY DEFINER` executáveis apenas por `service_role`.
- `20261224201146_sge_database_manager_sequence_privileges.sql`: revoga explicitamente de `anon` e `authenticated` os privilégios da sequência de auditoria.
- `20261224201247_sge_database_manager_schema_status.sql`: separa a saúde do projecto Supabase do estado de instalação/validação do esquema SGE.

As três migrações do Control Plane foram aplicadas no projecto experimental `usddnemqmjnfpmmekiym`, nunca na MCN. A RPC de transferência foi aplicada através do fluxo de migrações Supabase. Os cinco nomes/versões dos ficheiros correspondem agora aos cinco registos de `supabase_migrations.schema_migrations` (`20261224201136`, `20261224201146`, `20261224201247`, `20261224202955`, `20261224211820`). Verificações SQL reais confirmaram RLS nas seis tabelas, ausência de SELECT para `anon` e `authenticated`, acesso de leitura para `service_role`, e execução das três funções Vault apenas por `service_role`. A sequência de auditoria também ficou sem privilégios de uso para os papéis de cliente.

## Primeira etapa do gestor na aplicação

- Foi criada a interface VIP `Definições → Sistema → Gestão de Bases de Dados Supabase`.
- É possível registar localmente projectos existentes usando URL e chave pública publishable/anon; chaves `sb_secret_` e JWT `service_role` são rejeitadas.
- Antes de alternar, o gestor exige a RPC `sge_get_reset_generation`. Se já existir sessão VIP nesse projecto, confirma também o perfil activo e a leitura de `cfg`; sem sessão, assinala explicitamente a validação como RPC-only e permite alternar para iniciar sessão.
- O cliente Supabase usa uma chave de armazenamento Auth própria por projecto.
- A IndexedDB mantém o nome original da MCN e usa uma base separada para cada projecto adicional.
- Os cursores de sincronização, caches de perfil, permissões e filas locais são separados por projecto. A fila pendente da origem não é enviada para o destino; permanece guardada na IndexedDB da origem.
- A transferência selectiva já está implementada no cliente para categorias explicitamente permitidas, usando sessões VIP independentes nos dois projectos e RLS. Não usa `service_role` no navegador.
- Antes da pré-visualização e novamente antes da cópia, bloqueia se encontrar alterações pendentes em `sync_queue`, `sync_deletions`, filas locais de configuração ou alterações pendentes do roster. O utilizador tem de sincronizar manualmente ambos os projectos.
- As categorias disponíveis são configuração institucional (`cfg`, `config`, `school_settings`), alunos (`alunos`), notas/resultados (`notas`, `historico`, `certificado_medias_ciclo`, `estatisticas_escolares`), Histórico Escolar (alunos, currículos, importações, matrículas e classificações) e ano lectivo operacional (lotes e reconciliações).
- A cópia preserva IDs e respeita a ordem das dependências. As referências Auth ao VIP de origem são mapeadas para o VIP do destino; referências a outros utilizadores são anuladas quando a coluna permite; `salvo_por` nos certificados passa a identificar o VIP do destino.
- O utilizador escolhe preservar registos coincidentes ou substituí-los. Não são apagados registos do destino. A operação é por lotes, não é transaccional e pode ficar parcialmente concluída; o relatório indica tabelas concluídas. Depois, é necessária sincronização manual do destino.
- A alternância notifica os outros separadores e reinicia a aplicação. Remover uma ligação não apaga a IndexedDB nem o projecto remoto.
- A branch foi alinhada, ao nível dos ficheiros de aplicação afectados, com as versões actuais da `main`; não foi feito merge nem alteração na `main`.

### RPC de transferência selectiva (2026-12-24)

Migração adicional: `20261224202955_sge_selective_database_transfer_rpc.sql`.

- Cria `public.sge_transfer_rows`, `SECURITY DEFINER`, owner `postgres`, `search_path = ''`.
- Exige `auth.uid()` e `private.is_admin_vip()`; execução concedida apenas a `authenticated`. `anon` e `service_role` não têm EXECUTE.
- A função só aceita as 23 tabelas da whitelist do gestor, lotes até 250 registos e modos `skip`/ `overwrite`. Deriva a chave primária do catálogo PostgreSQL; não aceita nomes de tabelas arbitrários e não executa DELETE.
- Cria `sge_data_transfer_audit`, com RLS activo; `anon` e `authenticated` não têm SELECT, e `service_role` tem SELECT. A sequência de auditoria também não é utilizável por papéis cliente.
- A migração foi aplicada no projecto experimental. SQL confirmou owner, SECURITY DEFINER, ACL exacta e RLS/ACL da auditoria. Um teste SQL com identidade ausente foi rejeitado com `42501`. O teste positivo com sessão Auth VIP real ainda não foi executado.
- O cliente testa a presença da RPC antes de pré-visualizar e chama-a para cada lote. A whitelist contém 23 tabelas existentes no projecto experimental; as 23 chaves primárias foram verificadas contra o catálogo PostgreSQL. Não envia `service_role` ao browser; a função é a única excepção privilegiada e verifica VIP em cada chamada.

### Provisionador OAuth e criação de projectos (2026-12-24)

Foi acrescentada a Edge Function `sge-database-provisioner`:

- `POST configure`: exige sessão SGE VIP, guarda o OAuth Client Secret no Vault e regista o Client ID e os URLs de retorno no Control Plane.
- `POST connect`: inicia Authorization Code + PKCE, guarda o estado com hash e o verifier no Vault, com validade de 10 minutos.
- `GET /functions/v1/sge-database-provisioner`: recebe o código OAuth no callback sem exigir JWT de utilizador, consome o estado uma única vez, troca o código por tokens e guarda access/refresh tokens no Vault. Os tokens nunca são devolvidos ao browser.
- `POST status`, `organizations`, `regions`, `create_project` e `refresh_project`: expõem apenas metadados necessários, verificam a identidade VIP e a propriedade da ligação, renovam tokens com rotação do refresh token e chamam a Management API.
- A criação gera uma password PostgreSQL aleatória no servidor, guarda-a no Vault antes de criar o projecto e remove o segredo se a criação falhar. O segredo da base de dados e a chave secreta do projecto nunca são devolvidos ao browser.
- A interface permite seleccionar organização, região e tamanho de computação. O plano é apresentado a partir da organização: a Management API actual ignora o campo `plan` no pedido de criação, porque o plano de subscrição pertence à organização.
- O projecto criado fica em estado `provisioning` até a plataforma ficar `ACTIVE_HEALTHY`. O cliente não permite registá-lo como base SGE enquanto o esquema SGE não estiver instalado.
- A Edge Function foi implantada apenas no projecto experimental `usddnemqmjnfpmmekiym`, versão 12, ACTIVE, com `verify_jwt=false` para permitir o callback OAuth. Todas as acções POST validam manualmente o JWT, a identidade Auth e o perfil VIP activo; o callback valida estado PKCE de uso único. A MCN não foi alterada.
- A gestão OAuth usa o Control Plane central da MCN independentemente da base escolar activa. `SGEProjectRegistry.getControlPlaneConfig()` expõe apenas URL e chave pública da MCN; as sessões são lidas no storage key da MCN. A função experimental não é chamada automaticamente pela aplicação em produção enquanto a função/migrações não forem autorizadas e implantadas na MCN.
- A acção `install_schema` instala as 84 migrações do repositório em lotes de três, só depois de o projecto ficar `ACTIVE_HEALTHY`.
- A migração `20261224214028_sge_seed_reset_generation_state.sql` cria, de forma idempotente, a linha inicial `id=true,generation=0` necessária ao controlo de geração do SGE. Foi aplicada no projecto experimental; a linha foi confirmada com geração 0, sem reset.
- A acção `install_functions` usa a Management API `POST /projects/{ref}/functions/deploy` e um ZIP criado no servidor para instalar `manage-users` e `reset-system`, ambos com `verify_jwt=true`. Só avança se cada função regressar `ACTIVE` e JWT obrigatório.
- A acção `install_auth_vip` configura Auth com URL de retorno do SGE, allow-list, rotação de refresh tokens e inscrições públicas desactivadas. Cria a conta VIP `macrinondimba@gmail.com` se não existir; se já existir, não altera a palavra-passe nem eleva privilégios. A palavra-passe é fornecida pelo VIP no formulário, usada apenas em memória para criar/verificar o utilizador e testar o login, e nunca é guardada pelo SGE.
- A validação final exige perfil `admin/active`, login Auth real, leitura de `sge_get_reset_generation`, leitura autenticada de `cfg`, chamada autenticada a `manage-users`, teste negativo-controlado da RPC VIP `sge_transfer_rows` (tabela fora da whitelist, sem escrita), existência dos buckets `academic-year-archives` e `school-assets`, e presença da migração que publica as tabelas no Realtime. Só então define `provisioning_status=ready` e permite registar o projecto no SGE.
- As etapas de deploy das Edge Functions e configuração Auth/VIP foram compiladas, mas não executadas contra um projecto novo por falta de OAuth App e autorização real. Não foram criados utilizadores nem projectos adicionais.
 A sequência é fixada ao commit `55ac4d14259e987fdad3ffd2c156be580ca826ce`; os SQL são obtidos de `raw.githubusercontent.com`, os wrappers exteriores `BEGIN`/`COMMIT` são removidos e cada pedido usa `Idempotency-Key`. O progresso e o commit de origem ficam guardados no Control Plane, permitindo retomar após falha sem repetir os lotes confirmados.
- A Management API atribui versões próprias às migrações aplicadas; o nome de cada migração conserva o timestamp e o nome originais do ficheiro. Assim, o histórico de um projecto criado por OAuth não terá os mesmos números de versão locais e exigirá reconciliação antes de qualquer `supabase db push` directo nesse projecto. O gestor deve ser a via de actualização até existir uma estratégia de alinhamento de versões.
- O instalador foi compilado e implantado na versão 8 da Edge Function, mas não foi executado contra um projecto remoto novo porque ainda não existe OAuth App registada nem ligação OAuth real. A instalação SQL completa continua por validar dinamicamente.
- A OAuth App ainda tem de ser publicada manualmente na organização Supabase do proprietário; a Supabase não disponibiliza operação pública da Management API para registar a OAuth App. O utilizador terá de introduzir o Client ID/Secret no SGE uma vez. A URL de callback é apresentada na interface e deve ser registada como correspondência exacta. Os âmbitos OAuth e as permissões finas são configurados na própria OAuth App; o fluxo não envia o parâmetro `scope` depreciado e não aceita o âmbito global `all`. Scoped access está em disponibilização limitada e pode exigir activação pela Supabase Support. A interface lista as permissões necessárias para criação, leitura de chaves, migrações, Edge Functions, Auth e Storage.
- Não foi possível testar o fluxo OAuth por HTTP real nesta sessão, nem criar um projecto remoto por ele: não há OAuth Client ID/Secret registados, nem a OAuth App foi publicada. A implantação confirma que a Edge Function foi aceite e ficou ACTIVE, mas não substitui testes reais do callback, refresh e criação.

### Limites ainda não concluídos

A interface cobre o registo e alternância entre projectos SGE existentes e a transferência selectiva das categorias indicadas. A transferência não inclui contas Auth, perfis, utilizadores, professores, permissões, comunicações, arquivos/ficheiros Storage, tabelas de arquivo de ano lectivo, logs de identidade nem filas de sincronização; essas áreas exigem procedimentos próprios e mapeamento adicional.

O provisionamento OAuth, a criação remota, a instalação das 84 migrações, o deploy das Edge Functions, a configuração Auth, a criação/verificação VIP e as verificações de Storage/Realtime estão implementados no servidor e na interface. Nenhuma destas etapas de ponta a ponta foi ainda executada com OAuth real; faltam testes reais e correcções decorrentes desses resultados. A OAuth App tem de ser publicada manualmente na organização Supabase antes de ser possível ligar a conta. A instalação via Management API atribui timestamps de migração próprios; não executar `supabase db push` directamente num projecto criado por este fluxo sem reconciliação do histórico.

### Testes desta etapa

- Verificação sintáctica executada para `supabase-init.js`, `app.js`, `sge-auth.js`, `sge-sync.js`, `sge-user-admin.js`, `sge-database-manager.js`, `sge-database-transfer.js`, os três ficheiros de teste e `sw.js`.
- Harness V8 executou os testes do registo multi-projecto (5/5), transferência selectiva (5/5) e provisionador OAuth (20/20). São execuções simuladas dos testes com dependências Node/VM mockadas; não equivalem a `node --test` no Windows.
- Harness comportamental V8 da alternância: 9 verificações passaram, incluindo preservação da IndexedDB MCN, chaves locais legadas, rejeição de `sb_secret_` e JWT `service_role`, validação RPC-only sem sessão, validação autenticada com VIP, rejeição de sessão não VIP e persistência do nível de validação.
- Harness comportamental V8 da transferência: manifesto e ordem das dependências verificados; 9 tabelas de Histórico Escolar pré-visualizadas e processadas num teste com clientes Supabase simulados através da RPC VIP; zero escritas na origem; referências do VIP mapeadas para o VIP destino e referências de outros utilizadores anuladas.
- Testes específicos da fila offline: alterações em memória, fila local de configuração e fila IndexedDB simulada bloquearam a transferência.
- Consulta SQL read-only na MCN confirmou que `anon` não tem SELECT em `cfg`, enquanto `authenticated` tem. Por isso, a validação foi corrigida: sem sessão verifica apenas a RPC; com sessão exige VIP activo e confirma `cfg`.
- As migrações do Control Plane e a RPC de transferência foram aplicadas e verificadas por SQL real no projecto experimental; a função rejeitou chamada sem identidade. Nenhuma migração foi aplicada na MCN.
- Os testes V8 são harnesses de execução e verificações estáticas de segurança/sintaxe; não substituem os testes Node/PowerShell nem testes no browser. Não foi executada transferência real entre duas bases; o teste de transferência usou clientes simulados. Ainda falta o utilizador executar `node --test tests/supabase-database-manager.test.cjs tests/sge-database-transfer.test.cjs tests/sge-database-provisioner.test.cjs` em PowerShell e testar no browser.
- A Edge Function `sge-database-provisioner` foi implantada no projecto experimental, versão 8 ACTIVE, com callback OAuth, criação de projectos, instalação faseada de migrações e Edge Functions, configuração Auth/VIP e verificações de prontidão. A compilação Deno foi confirmada pelo deploy. Não foi possível testar OAuth/Management API por HTTP real nesta sessão, porque a OAuth App ainda não foi publicada e não há Client ID/Secret configurados.
