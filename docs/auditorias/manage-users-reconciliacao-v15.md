# Reconciliação de manage-users — produção v15

Base de referência: código da Edge Function efectivamente publicada no Supabase, versão 15.
Objectivo: corrigir a identidade Admin VIP e incorporar salvaguardas de segurança sem substituir indiscriminadamente a lógica de produção pela versão integral da main.

## Alterações funcionais nesta reconciliação

1. **Identidade VIP fixa:** e-mail autenticado do Supabase Auth e e-mail do perfil têm de coincidir, ambos normalizados por trim/lowercase, com `macrinondimba@gmail.com`; perfil também tem de ser `admin`, `active` e corresponder ao ID autenticado.
2. **Autorização no servidor:** operações `list`, `invite`, `update`, `delete`, `restore_first_access` e `generate_teacher_accounts` ficam reservadas ao VIP. `check_admin_vip` é leitura autenticada e não depende do cabeçalho de geração.
3. **Protecção da conta VIP:** não pode ser bloqueada, desactivada, rebaixada ou eliminada; a protecção verifica o endereço no perfil e na conta Auth.
4. **Último administrador:** mantém-se a protecção que impede remover o último administrador activo.
5. **Lista de professores:** alterações de roster por não VIP não podem remover registos operacionais nem alterar vínculos Auth existentes; os e-mails de contas ligadas não podem ser trocados pelo roster.
6. **Contas de professores:** a sincronização deixa de apagar contas Auth/perfis quando um professor desaparece do roster. Os casos ficam identificados para revisão; a sincronização valida o vínculo professor-conta e a coerência dos e-mails Auth/perfil/roster.
7. **Falhas de sincronização:** preserva-se a reposição do roster anterior quando a sincronização falha.
8. **Gestão de contas:** edição e eliminação passam a guardar snapshots e a tentar rollback dos registos quando uma operação falha; alterações de estado Auth são verificadas.
9. **Listagem e convites:** adopta-se a paginação e a limpeza/reversão mais robusta da versão actual da main para estas operações.

## Deliberadamente não importado

- Novo fluxo de criação de contas para os grupos de Direcção e Pessoal administrativo e as respectivas regras fixas de contagem.
- Alterações alheias ao objectivo VIP em módulos de professores, UI, autenticação ou tabelas.
- Qualquer migração, alteração de esquema, política RLS ou escrita directa de dados.

## Atenções para validação local

- Confirmar que o perfil e o Auth da conta VIP usam exactamente o mesmo e-mail canónico.
- Confirmar o acesso VIP e a recusa para outros administradores nas operações privilegiadas.
- Confirmar que o cabeçalho `sge-generation` continua exigido nas acções mutáveis.
- Confirmar que um não VIP não consegue remover professor nem alterar vínculos no roster.
- Confirmar que `sync_teachers` e `save_teacher_roster` nunca eliminam contas ausentes.
- Confirmar os rollbacks de edição/eliminação e o bloqueio da própria conta VIP.
