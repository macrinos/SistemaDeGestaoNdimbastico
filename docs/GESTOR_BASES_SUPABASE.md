# Gestor de Bases de Dados Supabase do SGE

## Âmbito e segurança

O gestor permite ao Administrador VIP gerir ligações a projectos Supabase, preparar novas bases, alternar entre projectos e transferir selectivamente dados SGE.

- A autorização de gestão é validada no servidor através do Supabase Auth e do perfil activo `admin` associado ao endereço VIP configurado no provisionador.
- O browser não recebe a chave `service_role`, tokens OAuth de gestão, segredos de projecto nem passwords de base de dados.
- Os tokens OAuth, verificadores PKCE, chaves secretas e passwords de base de dados são guardados no Supabase Vault da base central (Control Plane).
- As tabelas internas do gestor têm RLS activa e privilégios revogados para `anon` e `authenticated`; o provisionador acede-lhes com o cliente de serviço.
- A transferência de dados usa a sessão VIP de cada projecto e a RPC `public.sge_transfer_rows(text,jsonb,text)`. Não usa nem expõe `service_role` no browser.
- A ligação principal MCN não pode ser removida pelo registo local. Remover uma ligação local não elimina o projecto Supabase nem os dados locais.

O endereço VIP está fixado no provisionador e no cliente do gestor. Uma alteração desse endereço exige revisão coordenada do código e das regras de autorização.

## Pré-requisitos

1. A base central MCN tem de estar operacional e conter as migrações do gestor.
2. A conta VIP tem de conseguir iniciar sessão na MCN e ter perfil `admin`, estado `active`, com o endereço esperado pelo provisionador.
3. O Edge Function `sge-database-provisioner` tem de estar publicado na MCN, com as variáveis standard `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`.
4. A extensão/serviço Supabase Vault tem de estar disponível na base central.
5. Para provisionamento automático, é necessária uma OAuth App Supabase publicada e configurada com Scoped access. Os âmbitos e permissões finas são descritos no painel do gestor.
6. O utilizador tem de conceder à OAuth App acesso às organizações/projectos necessários. A configuração actual do painel recomenda “All current and future projects”, porque “Specific projects” pode não abranger um projecto acabado de criar.
7. O projecto de destino deve estar numa região e organização permitidas pela conta Supabase.

Não usar o âmbito global `all`. A disponibilidade de Scoped access depende da oferta actual da Supabase; se a opção não estiver disponível na consola, a publicação/configuração da OAuth App fica bloqueada até a Supabase a disponibilizar.

## Provisionamento automático

### 1. Configurar a OAuth App

1. Abrir o painel **Administração do Sistema → Gestor de Bases de Dados** com a conta VIP.
2. Copiar a URL de retorno apresentada pelo painel. É a URL da Edge Function `sge-database-provisioner` na MCN.
3. Criar/publicar a OAuth App na Supabase e registar exactamente essa URL como Redirect URL.
4. Activar Scoped access e conceder apenas os âmbitos/permissões indicados no painel.
5. Introduzir o OAuth Client ID e Client Secret no painel e guardar. O campo do segredo é limpo após a submissão; o servidor guarda-o no Vault.
6. Carregar em **Ligar conta Supabase** e concluir a autorização na Supabase.

A ligação OAuth usa Authorization Code + PKCE, estado aleatório de utilização única e validade limitada. Se o fluxo expirar ou for cancelado, voltar ao painel e iniciar uma nova ligação.

### 2. Criar o projecto

1. Seleccionar a organização, região e tamanho de computação permitido.
2. Confirmar explicitamente a criação.
3. Aguardar a criação no fornecedor e usar **Actualizar estado** até o projecto ficar `ACTIVE_HEALTHY`.
4. Se a criação remota terminar mas o registo interno falhar, não repetir imediatamente sem verificar primeiro a lista de projectos na Supabase. O provisionador tenta compensar eliminando o projecto remoto, mas a compensação também pode falhar.

A password inicial da base de dados é gerada aleatoriamente e guardada no Vault. Não é apresentada no browser.

### 3. Instalar o esquema

1. Com o projecto activo e saudável, executar **Instalar esquema**.
2. Cada chamada aplica no máximo três migrações, pela ordem do manifesto fixado.
3. Repetir a acção até o estado indicar conclusão. O progresso é guardado no registo do projecto.
4. O manifesto contém 85 migrações e está fixado no commit de origem `e68a307125fe4cb182e4f771e50687c61fad2a72`.

Se uma chamada tiver resultado ambíguo, o provisionador bloqueia a repetição automática. Consultar o histórico de migrações no Dashboard Supabase antes de retomar; não marcar manualmente uma migração como aplicada sem confirmar o seu resultado.

### 4. Instalar Edge Functions

Depois de o esquema estar instalado, executar **Instalar funções**. A instalação publicada pelo provisionador inclui as Edge Functions `manage-users` e `reset-system`, obtidas do mesmo commit de origem fixado.

Confirmar o estado de instalação no painel antes de avançar para a conta VIP.

### 5. Criar e validar a conta VIP

Executar **Instalar/validar Auth e VIP**, fornecer a password pretendida e seguir a confirmação apresentada pelo gestor.

A etapa só deve ser considerada concluída quando o painel confirmar, no projecto de destino, o utilizador Auth, o perfil VIP activo, o login, a leitura de `cfg`, as funções críticas, a RPC de transferência, os buckets Storage e a configuração Realtime.

A instalação de esquema, a instalação das funções e a configuração Auth/VIP são etapas separadas. Não assumir que uma delas conclui automaticamente as restantes.

## Instalação manual por SQL

Esta alternativa prepara um único ficheiro `PREPARAR_NOVA_BASE_SGE.sql` com as 85 migrações.

1. Criar um projecto Supabase novo e vazio.
2. No gestor, exportar o SQL.
3. Abrir o SQL Editor do projecto novo, colar o conteúdo integral e executar uma única vez.
4. O preflight bloqueia a execução se encontrar tabelas de aplicação no schema `public`.
5. Depois da execução, regressar ao gestor e executar **Verificar esquema manual** para confirmar o marcador e os componentes estruturais.

**Nunca executar este ficheiro na MCN, numa base em produção, numa base com dados, nem numa base existente que se pretenda preservar.** O script abre uma transacção única e cria/configura também os buckets Storage e as respectivas políticas.

A instalação manual:
- não publica Edge Functions;
- não cria nem valida a conta VIP;
- não instala a OAuth App;
- não reconcilia o histórico interno `supabase_migrations.schema_migrations`.

O marcador `sge_manual_installation_marker` identifica a origem e a quantidade de migrações aplicadas. A verificação estrutural actualiza o estado para `database_ready`, mas isso **não** significa que as Edge Functions ou a conta VIP estejam prontas.

**Não executar `supabase db push` nesta base depois da instalação manual sem reconciliar primeiro o histórico interno de migrações.** O marcador SGE não substitui esse histórico.

## Registar, validar e alternar projectos no dispositivo

1. Registar no gestor a URL e a chave pública (publishable/anon) do projecto.
2. Executar **Validar ligação**. A validação mínima exige a RPC `sge_get_reset_generation`; a validação completa exige também sessão VIP activa e leitura de `cfg`.
3. Só um projecto validado pode ser activado.
4. Antes de alternar, guardar os formulários abertos e fechar os outros separadores do SGE.
5. Se existirem alterações pendentes, decidir conscientemente se é seguro continuar. As filas ficam na IndexedDB do projecto de origem; a alternância não as envia nem as elimina.
6. Depois de alternar, o SGE reinicia e passa a usar a sessão, IndexedDB e armazenamento local associados ao projecto seleccionado.

Não remover a ligação activa. Remover uma ligação do registo local não apaga a base remota nem os dados locais.

## Transferência selectiva entre bases

A transferência está limitada às categorias apresentadas no gestor:

- configuração institucional;
- alunos;
- notas e resultados;
- Histórico Escolar;
- ano lectivo operacional.

Não transfere utilizadores, perfis, professores, permissões, Auth, segredos, filas de sincronização ou registos internos do gestor.

Antes de iniciar:

1. Iniciar sessão como VIP em ambos os projectos no mesmo dispositivo.
2. Confirmar que ambos estão registados e validados.
3. Executar a pré-visualização e rever as contagens por tabela.
4. Resolver/sincronizar as filas locais pendentes na origem e no destino. O gestor bloqueia a transferência quando detecta filas pendentes; não as envia nem as descarta.
5. Evitar alterações de dados nos dois projectos durante toda a transferência.

Cada chamada RPC recebe no máximo 250 registos. A RPC só aceita tabelas autorizadas e regista os totais submetidos/afectados em `sge_data_transfer_audit`.

Modos de conflito:
- **Ignorar conflitos (`skip`)**: não altera registos que colidam com restrições únicas.
- **Sobrescrever (`overwrite`)**: actualiza as colunas não pertencentes à chave primária dos registos em conflito, incluindo valores nulos enviados pela origem. Não é uma fusão campo a campo.

A transferência é executada por lotes e não constitui uma transacção global entre tabelas. Se uma tabela ou lote posterior falhar, os lotes anteriores podem já estar gravados no destino. Guardar backup do destino e rever o relatório antes de repetir. Para uma repetição segura, usar primeiro a pré-visualização e escolher o modo de conflito conscientemente.

As referências de utilizadores em campos explicitamente mapeados são ajustadas para o utilizador VIP do destino ou anuladas, conforme a regra definida para cada tabela. Isto não equivale a migrar contas de utilizador.

## Verificação e recuperação

- **Projecto ainda a criar:** actualizar o estado; não iniciar instalação do esquema antes de `ACTIVE_HEALTHY`.
- **Instalação de esquema falhou:** consultar o estado/progresso e o histórico de migrações remoto. Se o estado for ambíguo, não repetir até confirmar se a migração foi aplicada.
- **Edge Function falhou:** verificar o estado da função no Dashboard e os logs; voltar a executar apenas depois de identificar a causa.
- **OAuth expirado/revogado:** voltar a ligar a conta Supabase. Não apagar manualmente registos ou segredos no Vault.
- **Sessão VIP inválida:** iniciar sessão no projecto correcto e repetir a validação.
- **Transferência parcial:** preservar o relatório, identificar a última tabela/lote concluído, comparar contagens e dados antes de repetir. Não assumir rollback automático.
- **Projecto removido do dispositivo:** voltar a registar URL/chave pública; a remoção local não elimina o projecto remoto.

## Dependências técnicas

- Supabase Edge Runtime / Deno.
- `@supabase/supabase-js@2` para Auth e chamadas Supabase.
- `fflate@0.8.2` para operações ZIP usadas pelo provisionador.
- Supabase Management API e OAuth 2.0 + PKCE.
- Supabase Vault para armazenamento de segredos.
- Supabase Storage, Auth, Realtime e PostgreSQL com RLS.
- GitHub Raw Content no commit de origem fixado para obter as migrações e os ficheiros das Edge Functions.

A versão do manifesto não deve ser alterada isoladamente. Uma actualização exige novo commit de origem imutável, revisão da ordem e compatibilidade das migrações, actualização do manifesto e revisão dos mecanismos de retoma.

## Limites desta documentação

Este guia descreve o código preparado na branch de integração. Não confirma que a OAuth App esteja publicada, que a Edge Function esteja implantada, que as migrações tenham sido executadas ou que qualquer projecto novo esteja operacional. Essas verificações dependem dos testes locais e reais, que permanecem a cargo do utilizador.
