# Migração para Supabase — instalação de escola única

## Projecto de destino
- Project ref: `fffnlfuaivihjyychffy`
- Região: `eu-west-1`
- URL: `https://fffnlfuaivihjyychffy.supabase.co`
- Modelo: uma única instituição, sem `school_id` e sem multi-tenant.
- Dados escolares: instalação vazia; nenhum aluno, nota ou histórico antigo foi importado.

## Estado aplicado na base de dados
Foram aplicadas quatro migrações no projecto Supabase:
1. `initial_single_school_schema`
2. `tighten_single_school_rls`
3. `protect_profile_role_fields`
4. `bootstrap_first_admin_by_invite`
5. `resolve_security_advisor_findings`

Tabelas criadas:
- `profiles`: identidade e permissões ligadas a `auth.users`.
- `alunos`, `notas`, `users`, `cfg`, `config`, `historico`.
- `comunicados_store`, `chat_comunicados`, `conversas_privadas`, `msgs_conversas`, `typing_indicators`.
- `teacher_permissions`, `school_settings`.

Todas as tabelas públicas têm RLS activa. As funções privilegiadas de autorização estão no schema privado. Não existe chave `service_role` no cliente.

> As tabelas operacionais usam actualmente o formato transitório `id + data jsonb` para compatibilidade com o modelo de dados legado. A normalização dos campos e as políticas por turma/disciplina devem ser concluídas antes de colocar dados reais de alunos e notas.

## Autenticação
- O login do frontend usa Supabase Auth (`signInWithPassword`).
- O registo público foi desactivado.
- A recuperação de palavra-passe usa `resetPasswordForEmail`.
- Cada utilizador autenticado recebe um perfil por trigger; o estado inicial é pendente.
- O primeiro convite para `macrinondimba@gmail.com`, se ainda não existir administrador activo, recebe o papel `admin` e estado `active`.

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
1. Converter todos os módulos de sincronização e comunicados para chamadas Supabase nativas, eliminando o adaptador de compatibilidade Firestore e os nomes/eventos legados.
2. Remover do `app.js` os fluxos antigos de activação, licenças, Firebase REST e sincronização com nomes legados.
3. Normalizar as tabelas e aplicar RLS de acordo com cargo, turma e disciplina. As políticas transitórias de dados escolares ainda não substituem a autorização pedagógica por turma.
4. Configurar no Supabase Auth o Site URL e Redirect URLs do domínio Netlify para convites e recuperação de palavra-passe.
5. Testar login, logout, sessão persistente, recuperação, leitura/escrita, Realtime, comunicados e permissões de cada cargo.
6. Confirmar o deploy e o funcionamento no domínio Netlify.

## Segurança
A antiga chave privilegiada do projecto Supabase Master foi exposta no repositório histórico. Deve ser considerada comprometida e revogada/rodada no projecto antigo. A remoção dos ficheiros do repositório actual não revoga essa chave nem apaga o projecto antigo.
