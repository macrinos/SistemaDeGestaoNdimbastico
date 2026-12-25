# Revisão técnica — Gestor de Bases de Dados Supabase

## Resumo da alteração

A branch `feature/sge-database-manager-integration-20261225` integra o gestor de bases Supabase com a base de código de referência `main`, sem alterar a branch `main` nem executar operações na MCN.

A integração acrescenta:
- painel VIP para gerir projectos e alternar a base activa;
- registo de projectos com sessão/armazenamento/IndexedDB isolados por projectId;
- provisionador server-side baseado em OAuth 2.0 + PKCE;
- armazenamento de segredos no Vault;
- instalação do esquema por manifesto de 85 migrações;
- exportação de SQL manual para uma base nova e vazia;
- instalação separada das Edge Functions e configuração Auth/VIP;
- transferência selectiva de dados com RPC dedicada, RLS e auditoria.

## Base e proveniência

- Base de comparação: `main` em `b77547586b86737d70e5c758fe3bf471bfc3a211`.
- Branch de integração: `feature/sge-database-manager-integration-20261225`.
- Commit da integração antes desta documentação: `f0b0b8d593270756a687ccd085a9e4ed714106a1`.
- Fonte imutável das 85 migrações e ficheiros associados: `provisioning/sge-schema-source-85`, commit `e68a307125fe4cb182e4f771e50687c61fad2a72`.
- Estado previamente comparado: 1 commit à frente e 0 atrás da `main`, com 24 ficheiros de código/configuração/testes alterados antes dos documentos.

A criação destes documentos acrescenta commits à branch de integração; não altera a base `main`.

## Revisão de segurança realizada por leitura estática

### Controlos confirmados no código consultado

- O provisionador exige token Supabase válido e confirma o perfil VIP `admin`, estado `active`, identidade e endereço esperado.
- A criação de projectos exige confirmação explícita no payload e valida organização, plano, região e tamanho de instância.
- OAuth usa state aleatório, hash do state, PKCE S256, validade de 10 minutos e consumo de utilização única.
- Os segredos OAuth, verificadores PKCE, passwords de base de dados e chaves secretas de projectos são mantidos no Vault.
- As tabelas de controlo do gestor têm RLS e não concedem acesso a `anon`/ `authenticated`.
- A RPC de transferência é `SECURITY DEFINER`, valida `auth.uid()` e `private.is_admin_vip()`, limita tabelas, modo de conflito e lote a 250 registos, e grava auditoria.
- O cliente de transferência valida sessão, perfil VIP e geração de segurança tanto na origem como no destino.
- A transferência não transporta Auth, perfis, utilizadores, professores, permissões ou filas internas de sincronização.
- As chaves de sessão Supabase e os dados offline de autenticação/perfil consultados são derivados do projectId.
- A comparação directa dos diffs de `js/sge-auth.js` e `js/sge-sync.js` contra a base confirmou que as alterações se limitam à derivação por projecto das chaves de credenciais/perfis offline, cursor de notas, permissões em cache, sessão local, geração de reset, cursor incremental e fila/backfill. Não foram identificadas alterações às restantes funções nesses dois ficheiros.

### Riscos e limites que permanecem

1. **Transferência não atómica entre tabelas:** cada lote é confirmado separadamente. Uma falha posterior pode deixar dados já gravados no destino.
2. **Concorrência durante a transferência:** a leitura paginada não representa um snapshot transaccional global. Alterações concorrentes na origem podem produzir um conjunto temporalmente misto. Congelar alterações e obter backup antes da operação.
3. **Sobrescrever:** o modo `overwrite` actualiza todas as colunas não-PK incluídas no registo, inclusive valores nulos. Não é merge campo a campo.
4. **Retoma de migrações:** uma chamada à Management API sem confirmação pode ficar em estado ambíguo. O código bloqueia repetição automática e exige conferência do histórico remoto.
5. **OAuth e permissões do fornecedor:** a disponibilidade/semântica de Scoped access e das permissões finas depende da Supabase e da configuração da OAuth App. Não foi possível validar o consentimento real nesta revisão.
6. **Armazenamento de tokens:** a segurança operacional depende também da protecção da MCN, das credenciais de serviço, das políticas Vault e da publicação correcta da Edge Function.
7. **Fallbacks de logout fora do fluxo principal:** foi observado em `js/mobile.js` um fallback que remove chaves globais de sessão. Não foi alterado por estar fora do âmbito desta integração; deve ser avaliado separadamente antes de prometer isolamento absoluto em todos os caminhos de logout.
8. **Compatibilidade de esquema:** a instalação manual usa um marcador SGE próprio e não reconcilia `supabase_migrations.schema_migrations`. Não executar `supabase db push` sem reconciliação explícita.

## Dependências externas

- Supabase Edge Runtime / Deno.
- `@supabase/supabase-js@2`.
- `fflate@0.8.2`.
- Supabase Management API, OAuth 2.0 + PKCE e permissões Scoped access.
- Supabase Vault, Auth, Storage, Realtime e PostgreSQL/RLS.
- GitHub Raw Content no commit fixado para obter o manifesto e os ficheiros de migração/funções.

## Lista de revisão antes de integrar

- [ ] Rever os diffs completos de `js/sge-auth.js` e `js/sge-sync.js` contra a `main`; estes dois ficheiros foram transportados integralmente da branch de trabalho original e não apenas integrados por hunks selectivos.
- [ ] Confirmar que o deploy da Edge Function inclui as variáveis de ambiente necessárias e que o Vault está activo na MCN.
- [ ] Confirmar a publicação da OAuth App, Redirect URL, âmbitos e permissões finas.
- [ ] Confirmar a ordem das 85 migrações e a compatibilidade com uma base Supabase nova e vazia.
- [ ] Rever a semântica de cada tabela/campo na transferência, incluindo FKs, constraints únicas, colunas de identidade e campos de utilizador.
- [ ] Validar o comportamento de retoma após falha/timeout na Management API.
- [ ] Validar alternância entre projectos com sessões VIP independentes e filas offline pendentes.
- [ ] Rever a integração com o controlo VIP de logs já existente na `main`.

## Testes e estado de validação

**Não foram executados nesta fase:** testes locais, testes de browser, chamadas reais à Supabase Management API, execução de SQL, publicação de Edge Functions, OAuth real ou transferência entre bases.

As verificações já registadas antes desta documentação foram estáticas: manifesto com 85 entradas únicas presentes no commit fonte; commit fonte consistente; comparação da branch de integração com a `main`; e preservação de partes identificadas do controlo VIP de logs. A contagem de casos de teste preparada nos ficheiros não representa testes executados.

Os testes locais e reais ficam a cargo do utilizador. A branch não deve ser considerada aprovada para produção até esses testes e a revisão dos riscos acima estarem concluídos.

## Decisão de integração

A integração está preparada para revisão técnica, não para deploy automático. Não foi criado Pull Request, não foi feito merge e não foi alterada a `main` nem a MCN.
