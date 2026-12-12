# Migração para Supabase — instalação de escola única

## Projecto de destino
- Project ref: `fffnlfuaivihjyychffy`
- Região: `eu-west-1`
- URL: `https://fffnlfuaivihjyychffy.supabase.co`
- Modelo: uma única instituição, sem `school_id` e sem multi-tenant.
- Dados escolares: instalação vazia; nenhum aluno, nota ou histórico antigo foi importado.

## Estado aplicado na base de dados
Foram aplicadas sete migrações no projecto Supabase:
1. `initial_single_school_schema`
2. `tighten_single_school_rls`
3. `protect_profile_role_fields`
4. `bootstrap_first_admin_by_invite`
5. `resolve_security_advisor_findings`
6. `set_first_admin_profile_name`
7. `connect_sge_tables_realtime_and_auth_access`

Tabelas criadas:
- `profiles`: identidade e permissões ligadas a `auth.users`.
- `alunos`, `notas`, `users`, `cfg`, `config`, `historico`.
- `comunicados_store`, `chat_comunicados`, `conversas_privadas`, `msgs_conversas`, `typing_indicators`.
- `teacher_permissions`, `school_settings`.

Todas as tabelas públicas têm RLS activa. As funções privilegiadas de autorização estão no schema privado. Não existe chave `service_role` no cliente.

A migração `connect_sge_tables_realtime_and_auth_access` também:
- removeu todos os privilégios directos do papel `anon` nas tabelas públicas;
- concedeu SELECT/INSERT/UPDATE/DELETE ao papel `authenticated`, sempre sujeito às políticas RLS;
- adicionou as 14 tabelas públicas à publicação `supabase_realtime` e definiu `REPLICA IDENTITY FULL` para suportar eventos de alteração e remoção.

> As tabelas operacionais usam actualmente o formato transitório `id + data jsonb` para compatibilidade com o modelo de dados legado. A normalização dos campos e as políticas por turma/disciplina devem ser concluídas antes de colocar dados reais de alunos e notas.

## Autenticação
- O login do frontend usa Supabase Auth (`signInWithPassword`).
- O registo público foi desactivado.
- A recuperação de palavra-passe usa `resetPasswordForEmail`.
- Cada utilizador autenticado recebe um perfil por trigger; o estado inicial é pendente.
- A conta `macrinondimba@gmail.com` já existe em Supabase Auth, com e-mail confirmado.
- O perfil associado está criado com papel `admin`, estado `active` e nome `Macrino Gregório Ndimba Salvador`.

### Convite do primeiro administrador
No Supabase Dashboard:
1. Abrir **Authentication → Users**.
2. Escolher **Invite user**.
3. Convidar `macrinondimba@gmail.com`.
4. O destinatário define a própria palavra-passe através do convite.

O trigger cria automaticamente o perfil de administrador apenas para esse endereço e apenas se ainda não existir administrador activo. Não criar a conta através de registo público.

## Frontend
- `js/supabase-init.js` aponta exclusivamente para o novo projecto e usa uma chave publishable.
- `js/sge-auth.js` implementa o fluxo de autenticação.
- `index.html` apresenta o login como ecrã inicial e remove o registo público.
- Os ficheiros do Painel Master, janela de licença, configuração Master e patch de login antigo foram removidos.
- O Service Worker deixou de pré-carregar a configuração antiga e recebeu uma nova versão de cache.

## Trabalho ainda necessário antes da produção
1. Concluir a substituição gradual do adaptador de compatibilidade por chamadas Supabase nativas nos módulos de sincronização, histórico, comunicados e conversas. O adaptador actual já executa operações PostgREST no projecto novo; não é Firebase, mas mantém a interface interna antiga para preservar o código existente.
2. Normalizar as tabelas operacionais e aplicar RLS por cargo, turma e disciplina. As políticas transitórias actuais ainda não substituem a autorização pedagógica por turma.
3. Ligar a gestão de utilizadores da aplicação ao Supabase Auth (convites, aprovação, bloqueio e alteração de cargos); o registo público está desactivado.
4. Configurar no Supabase Auth o Site URL e Redirect URLs do domínio Netlify para convites e recuperação de palavra-passe.
5. Testar login, logout, sessão persistente, recuperação, leitura/escrita, Realtime, comunicados e permissões de cada cargo.
6. Confirmar o deploy e o funcionamento no domínio Netlify.

## Segurança
A antiga chave privilegiada do projecto Supabase Master foi exposta no repositório histórico. Deve ser considerada comprometida e revogada/rodada no projecto antigo. A remoção dos ficheiros do repositório actual não revoga essa chave nem apaga o projecto antigo.


## Verificação da ligação — 12/12/2026

- Projecto Supabase confirmado: `fffnlfuaivihjyychffy`.
- Conta Auth do Administrador encontrada e e-mail confirmado.
- Perfil `admin` activo confirmado e espelho legado `users` presente.
- As 14 tabelas públicas têm RLS activa.
- As 14 tabelas estão na publicação Realtime.
- O papel `anon` não tem privilégios directos nas tabelas públicas; o teste de leitura anónima foi recusado pelo PostgreSQL.
- O teste SQL sob o papel `authenticated`, com a identidade do Administrador, confirmou `private.is_admin() = true` e acesso ao perfil e ao registo de utilizador.
- O projecto continua sem alunos, notas, histórico, comunicados ou conversas antigos importados.
- O advisor de segurança ainda assinala a protecção contra palavras-passe comprometidas como desactivada; activar em Authentication → Security and Protection antes da utilização real.
