# Migração integral Firebase/Firestore para Supabase

## Decisões vinculativas

- O Firebase será removido da aplicação e do processo de publicação.
- A autenticação será exclusivamente Supabase Auth.
- A base de dados de destino é o projecto Supabase `fffnlfuaivihjyychffy`.
- A base de dados escolar começa vazia: não importar alunos, notas, pautas, utilizadores, histórico, comunicados ou configurações antigas.
- O registo público de administradores fica desactivado.
- O primeiro administrador será convidado para `macrinondimba@gmail.com`; a palavra-passe será definida pelo próprio através do fluxo de convite.
- O projecto antigo e os seus dados não serão apagados por esta migração.
- Nenhuma chave `service_role` pode existir no frontend, no repositório ou em artefactos públicos.

## Isolamento da alteração

A implementação foi integrada na branch `main`. O frontend já aponta para o projecto Supabase dedicado `fffnlfuaivihjyychffy`, e a base de dados recebeu as migrações de esquema, RLS, perfil do Administrador, privilégios e Realtime.

## Inventário técnico confirmado

### Camada principal

- `js/supabase-init.js`: cria `window._FB`, uma API de compatibilidade Firestore sobre Supabase; gere configurações por escola e ainda transporta campos de service-role.
- `js/app.js`: contém autenticação própria por hash SHA-256/base64/texto simples, registo público, restauração de sessão por ID local, operações de dados e referências a Firebase.
- `js/sge-sync.js`: sincroniza dados através da API Firestore-like.
- `js/sge-comunicados.js`: comunicados, chat, mensagens privadas e indicadores de escrita, também através da API Firestore-like.
- `js/sge-login-patch.js`: altera o fluxo de login legado.
- `js/sge-app-patch.js`: altera logout, utilizadores e sincronização.
- `js/sge-migration-patch.js`: corrige o fluxo de importação Excel para a camada antiga.
- `index.html`: carrega os módulos e contém interface/fluxos legados.
- `sw.js`: cache PWA e lista de domínios com referências Firebase.
- `sge-config.js`: contém referências ao antigo projecto Master e uma chave privilegiada exposta. A chave deve ser considerada comprometida e rodada no projecto antigo; não a copiar para o novo projecto.

### Colecções/tabelas encontradas no código

- Dados escolares: `alunos`, `notas`, `historico`.
- Identidade/permissões: `users`, `config`, `cfg`.
- Comunicação: `comunicados_store`, `chat_comunicados`, `conversas_privadas`, `msgs_conversas`, `typing_indicators`.
- Painel Master/licenciamento legado: `databases`, `pendings`, `master_logs`, `cfg`, `master_settings`, `access_codes`.

A lista é um inventário inicial de nomes encontrados; não constitui ainda um esquema relacional validado. É necessário mapear os campos e relações efectivamente usados antes de definir as tabelas finais.

## Arquitectura de destino

1. Frontend/PWA usa apenas a chave pública Supabase (publishable/anon) e o cliente `supabase-js`.
2. Supabase Auth gere credenciais, sessão, recuperação e confirmação de e-mail.
3. PostgreSQL guarda os dados relacionais.
4. RLS protege todas as tabelas expostas.
5. Operações privilegiadas (convites, bootstrap do primeiro administrador e gestão de papéis) executam em Edge Functions com segredos apenas no ambiente protegido.
6. Realtime é activado apenas para as tabelas/canais que realmente necessitam de actualização em tempo real.
7. IndexedDB mantém-se apenas como cache/offline, nunca como fonte de autenticação ou autoridade de permissões.

## Modelo de identidade e segurança

- `auth.users` é a identidade autenticada.
- Uma tabela de perfil associada por UUID guarda nome, cargo, disciplinas, estado e metadados de aplicação.
- O papel administrativo é atribuído apenas por operação privilegiada, nunca por `user_metadata` enviado pelo browser.
- A primeira conta é criada por convite controlado e recebe papel `admin` no servidor.
- Registo público de administradores é proibido. O registo de professores, se mantido, cria sempre contas pendentes e sem privilégios.
- A sessão local antiga baseada em `sge_adm_session_id` será removida; a sessão válida será a sessão emitida por Supabase Auth.
- Palavras-passe e hashes próprios antigos deixam de ser consultados ou armazenados na tabela de perfil.

## Sequência de execução

1. Auditoria de todos os campos, consultas, mutações, permissões e dependências de cada colecção.
2. Definição inicial do esquema PostgreSQL, chaves estrangeiras, políticas RLS e testes SQL — aplicada; normalização e políticas pedagógicas finas continuam pendentes.
3. Bootstrap do primeiro Administrador através de trigger controlado e convite Auth — perfil criado e conta confirmada; gestão de convites adicionais continua pendente.
4. Substituição do login, recuperação de palavra-passe e logout por Supabase Auth — aplicada; registo público removido.
5. Ligação dos módulos de dados e sincronização ao projecto novo através do cliente Supabase/PostgREST — operacional através de adaptador transitório; conversão nativa módulo a módulo continua pendente.
6. Ligação dos comunicados, mensagens e Realtime — tabelas publicadas em `supabase_realtime`; validação funcional ponta a ponta continua pendente.
7. Reimplementação ou remoção do painel Master/licenciamento, sem dependência do projecto antigo.
8. Remoção de SDKs, wrappers, nomes, configurações e fallbacks Firebase.
9. Revisão de IndexedDB, PWA, service worker, cache e deploy preview.
10. Testes de segurança, permissões por papel, fluxos de ponta a ponta e validação no Netlify.
11. Merge para `main) apenas após aprovação e testes.

## Critérios de conclusão

- Nenhuma referência executável ou dependência Firebase permanece.
- Nenhuma chave privilegiada é enviada ao browser.
- Login, sessão, logout e recuperação usam Supabase Auth.
- Todas as tabelas expostas têm RLS testada.
- O primeiro administrador é criado sem registo público ou possibilidade de auto-elevação.
- Os dados escolares no novo projecto permanecem vazios até serem introduzidos pelo utilizador.
- O sistema funciona em desktop, mobile e PWA, incluindo os fluxos offline que forem suportados.
- O deploy de produção só é actualizado após validação do preview.
