# Auditoria aprofundada — modelo de dados e segurança

## Estado actual do projecto Supabase novo — verificado em 12/12/2026

Projecto `fffnlfuaivihjyychffy`: 14 tabelas públicas, sete migrações aplicadas, conta Auth do Administrador confirmada e perfil `admin` activo. Todas as tabelas têm RLS activa. As 14 tabelas estão na publicação `supabase_realtime`. O papel `anon` não tem privilégios directos nas tabelas públicas; o papel `authenticated` tem SELECT/INSERT/UPDATE/DELETE sujeitos a RLS. O teste sob a identidade autenticada do Administrador confirmou `private.is_admin() = true` e acesso ao seu perfil e ao espelho em `users`. A base de dados não foi alterada.

## Persistência actual

O adaptador `js/supabase-init.js` traduz operações Firestore para PostgREST e trabalha essencialmente com linhas `id` + payload JSONB `data`. O painel Master e a janela de licença também assumem esse formato. A nova implementação não deve manter esse adaptador nem criar tabelas sem contratos verificados.

### Colecções escolares e funcionais identificadas

| Colecção | Uso | Campos/estrutura observados |
|---|---|---|
| `alunos` | Matrículas, listagens e dados do aluno | `id`, `anoLectivo`, restantes campos usados em pautas/importação |
| `notas` | Notas e sincronização | `id`, `anoLectivo`, restantes campos de avaliação |
| `users` | Contas, aprovação e papéis | `id`, `email`, `nome`, `cargo`, `role`, `disciplinas`, `status`, `createdAt`, `createdBy`; legado contém `senha`, `resetAprovado), `resetSolicitado` |
| `cfg` | Configuração escolar | IDs observados: `main` (com `v`), `main_insignia`, `desistidos_bloqueio`, `licence_status`, `sge_activation`, `_ping` |
| `config` | Configuração auxiliar | `permissoes_professores` |
| `historico` | Auditoria de acções | utilizador, tipo, descrição, timestamp |
| `comunicados_store` | Comunicados | `titulo`, `corpo`, `tipo`, `publico`, `turma`, `permitirResposta`, `anexo`, `autorId`, `autorNome`, `criadoEm`, `ts`, `visualizacoes`, `reacoes`, `removidoDe` |
| `chat_comunicados` | Mensagens em comunicados | `comId`, `texto`, `autorId`, `autorNome`, `autorRole`, `ts`, `criadoEm`, `reacoes`, `entregueA`, `lidoPor` |
| `conversas_privadas` | Conversas | `membros` (array de IDs), `nomeCustom`, `ultimaMsg`, `ultimaMsgTexto`, `ultimaMsgAutor), mapas de leitura |
| `msgs_conversas` | Mensagens privadas | `convId`, `texto`, `autorId`, `autorNome`, `autorRole`, `ts`, `entregueA`, `lidoPor`, `_updatedAt` |
| `typing_indicators` | Indicadores temporários de escrita | `context`, `type` e identidade do utilizador; restantes campos ainda por confirmar |

### Stores locais que não são tabelas remotas

`conversas_store`, `conv_msgs_store` e `chat_store` são caches locais de conversas/mensagens. `_syncPending` e filas offline são metadados locais, não devem ser tratados como autoridade do servidor.

## Painel Master e licenciamento legado

Tabelas encontradas: `databases`, `pendings`, `master_logs`, `master_settings`, `access_codes` e `cfg`. O código suporta registo de escolas, geração/validação/revogação de licenças, aprovação de pedidos e estado de activação. Existem também ecrãs e funções antigas para apagar colecções Firebase e importar SDK Firebase. Como não serão migrados dados antigos, a lógica Master/licenciamento tem de ser redesenhada ou removida; não copiar o modelo actual.

## Autenticação legada a substituir

- `registerUser()` cria registos em `users`, guarda hash próprio e transforma automaticamente o primeiro registo em `admin`.
- `login()` compara SHA-256/base64/texto simples e estabelece `currentUser` localmente.
- A restauração usa `sge_adm_session_id` e consulta `users`; existem fallbacks IndexedDB.
- Patches interceptam login, aprovação e sessão.
- Novo fluxo: Supabase Auth para login, logout, recuperação e estado de sessão. Perfil separado, sem palavra-passe. O primeiro administrador recebe convite e papel atribuído no servidor, sem auto-elevação via browser.

## Riscos de segurança prioritários

1. `sge-config.js` contém uma chave privilegiada (`service_role`) do projecto Master antigo.
2. O painel Master e a janela de licença têm fallback literal para essa chave e criam clientes privilegiados no browser.
3. `supabase-init.js` aceita `supabaseServiceRoleKey` e cria cliente separado para escrita.
4. A janela de licença incorpora a chave no objecto de configuração/activação e persiste configurações em localStorage/sessionStorage.
5. Os links de activação codificam URL/chaves, podendo transportar a chave privilegiada.
6. O painel contém SQL de exemplo que desactiva RLS em tabelas escolares. Essa abordagem será rejeitada.
7. O login e as permissões legadas não constituem uma fronteira de segurança adequada para uma API pública.

**Acção urgente fora do repositório:** considerar a chave privilegiada do projecto Master antigo comprometida e rodá-la/revogá-la no dashboard desse projecto. A migração não pode invalidar uma chave do projecto antigo em nome do utilizador. Nunca reutilizar essa chave no projecto novo.

## Modelo de destino aplicado parcialmente

- `profiles`: UUID igual a `auth.users.id`, nome, cargo, disciplinas, estado e timestamps; sem senha.
- Tabelas próprias para `alunos`, `notas`, `historico`, `comunicados`, `chat_comunicados`, `conversas_privadas`, `mensagens_conversa`, `typing_indicators`, `school_settings` e `teacher_permissions`.
- JSONB apenas para estruturas variáveis ainda não estabilizadas; não substituirá colunas necessárias a filtros, relações, índices ou RLS.
- RLS activa em todas as tabelas expostas, com políticas específicas por papel e relação.
- Papel administrativo derivado de `app_metadata` ou tabela privada protegida, nunca de `user_metadata`.
- Nenhuma chave privilegiada no browser, no URL ou em ficheiros públicos.

## Fechos obrigatórios antes da primeira migração SQL

1. Extrair contrato completo de aluno e nota a partir de formulários, importação Excel, pautas, estatísticas e validações.
2. Confirmar todos os campos de `typing_indicators`.
3. Mapear cada leitura/escrita a papéis e âmbito (administrador, professor e outros papéis existentes).
4. Fechar se o projecto novo será dedicado a uma única escola ou se manterá multi-escola. O código actual usa configuração por escola e links de activação; o novo projecto indicado é um projecto único.
5. Definir se licenciamento será removido ou refeito. Não transportar dados Master, códigos, hashes ou licenças antigos.

**Pendências reais:** normalizar as tabelas operacionais actualmente em formato transitório `id + data jsonb`; fechar políticas pedagógicas por turma/disciplina; concluir gestão de utilizadores por Auth/Edge Functions; activar protecção contra palavras-passe comprometidas; concluir testes de ponta a ponta no Netlify. O código usa Supabase Auth e PostgREST, mas vários módulos ainda chamam a camada de compatibilidade para preservar a lógica existente.
