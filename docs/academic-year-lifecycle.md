# Conclusão e transição do Ano Lectivo

## Decisões administrativas vinculativas

1. Alunos reprovados: revisão administrativa obrigatória; não criar matrícula automaticamente.
2. Finalistas: apenas alunos aprovados na 9.ª Classe e no 2.º Ano EJA são finalistas e ficam sem matrícula automática. Não aprovados podem repetir após revisão.
3. Arquivo: persistência no Supabase e cópia integral exportável para o administrador.
4. Reabertura: permitida exclusivamente ao administrador, com motivo obrigatório, versionamento e auditoria; nunca apagar a versão anterior.

## Princípios de integridade

- A identidade permanente do aluno não muda entre anos.
- A matrícula de cada ano é um registo próprio; a matrícula encerrada não é transformada.
- As classificações históricas permanecem no Histórico Escolar central. Não copiar notas antigas para a tabela operacional do novo ano.
- A classificação oficial considera decisões concluídas do Conselho de Notas.
- A análise guarda uma fotografia determinística dos alunos, notas e decisões do Conselho. Antes de consolidar, a interface invalida as caches e volta a consultar as fontes remotas; se detectar alterações, actualiza a análise e exige nova revisão pelo administrador.
- A RPC de consolidação compara, dentro da transacção, o conjunto de alunos, os dados integrais de cada aluno e todas as classificações com as tabelas operacionais. Qualquer divergência rejeita a gravação, incluindo alunos/notas adicionados, alterados ou removidos depois da análise.

- A transição deve ser idempotente e transaccional.
- O ano activo só muda depois de arquivo, revisão e preparação das matrículas concluídos.
- Falhas de consulta ao Supabase não podem ser tratadas como listas vazias nem substituídas silenciosamente por dados locais incompletos.

## Etapas

1. Fundação e auditoria de dados por ano lectivo.
2. Consolidação de classificações oficiais e decisões do Conselho.
3. Associação das identidades permanentes do Histórico Escolar e revisão administrativa dos resultados que exigem decisão.
4. Materialização do Histórico Escolar e criação idempotente das matrículas do novo ano.
5. Arquivo final no Supabase e exportação integral verificável, já com os registos materializados.
6. Validação dos Termos de Frequência, Certificados e restantes documentos.
7. Activação do novo ano.
8. Reabertura versionada e auditada.

## Regras de destino

- 7.ª aprovada -> 8.ª; 8.ª aprovada -> 9.ª; EJA1 aprovado -> EJA2.
- Reprovados: revisão administrativa; o administrador decide expressamente entre autorizar a repetência na mesma classe ou não autorizar continuidade/matrícula no ano seguinte. Ambas as decisões exigem fundamentação e auditoria.
- 9.ª aprovada e EJA2 aprovado: finalista, sem matrícula seguinte automática.
- 9.ª/EJA2 não aprovado: revisão administrativa; repetição possível após decisão.
- Recurso e situações por apurar: permanecem bloqueados até existir resultado oficial definitivo; não podem ser convertidos em repetência por simples decisão de transição.
- Desistente, transferido e anulado: mantêm destinos próprios; não originam matrícula de continuidade.

## Fase 1 — acesso fiável aos dados de cada ano

- Criar consultas explícitas por ano para os dados operacionais do ano a encerrar (alunos e notas).
- Consultar Supabase com paginação; não assumir o limite de 1.000 linhas como total.
- Em modo online, erro remoto deve propagar-se e bloquear a operação, não simular ausência de dados.
- Em modo offline, usar IndexedDB e filtrar pelo ano exacto, identificando o resultado como cópia local.
- Manter caches do ano activo separadas das consultas por ano.
- Não procurar anos anteriores na tabela operacional `alunos`: os anos importados pertencem ao Histórico Escolar central e devem ser consultados através das identidades ligadas. O encerramento do ano activo, por sua vez, parte da tabela operacional actual e consolida os resultados no Histórico Escolar central.

## Fase 2 — consolidação das classificações oficiais

- A análise utiliza os alunos e as notas do ano de origem consultados directamente no Supabase, com a fotografia das decisões oficiais do Conselho de Notas.
- A situação final é calculada pelo motor académico do SGE. Apenas aprovados na 9.ª Classe e no 2.º Ano EJA são finalistas; os restantes resultados seguem as regras de promoção, revisão ou bloqueio.
- Classificações ausentes/incompletas, recursos e situações por apurar bloqueiam a materialização. Reprovados ficam sujeitos a revisão administrativa e não recebem matrícula automática.
- A análise guarda uma fotografia determinística dos alunos, notas e decisões do Conselho. Antes de consolidar, a interface invalida caches e reconsulta as fontes; se houver alterações, actualiza a análise e exige nova revisão.
- A RPC compara, dentro da transacção, a quantidade e os dados integrais dos alunos, todas as classificações e a fotografia actual do Conselho. Uma divergência rejeita a consolidação.
- A consolidação grava resultados, decisões do Conselho e relatório de validação na mesma transacção, com auditoria. Não cria matrículas nem altera o ano activo.
- A reconsolidação só é permitida antes de iniciar a revisão administrativa; depois disso, as decisões auditadas ficam protegidas.

## Segurança e entrega

- Desenvolvimento nesta branch; não integrar na main até todas as fases, migrações, testes e revisão de regressão estarem concluídos.
- Nenhuma migração de produção ou operação destrutiva durante a fase de auditoria.
- Criar PR apenas quando o trabalho estiver completo e validado; manter sem merge até confirmação final.

## Fase 3 — identidade histórica e revisão administrativa

- Reutilizar primeiro uma ligação já confirmada em `academic_history_student_links` para o aluno operacional e o ano lectivo.
- Sem ligação anterior, propor candidatos por número de processo normalizado exacto; apenas se não houver correspondência, procurar nome normalizado exacto.
- As propostas nunca associam automaticamente: o administrador confirma uma identidade existente, pode pesquisar manualmente outras identidades centrais ou decide criar uma nova identidade permanente.
- A criação de identidade grava nome, número de processo, data de nascimento e sexo quando disponíveis, e cria a ligação ao aluno operacional para o ano lectivo.
- Uma ligação já existente para outra identidade impede a confirmação e cancela a transacção.
- Cada resolução exige justificação e gera auditoria com actor, decisão e identidade seleccionada/criada.
- Os resultados classificados como reprovados ficam em revisão administrativa. Só depois da decisão explícita do administrador podem passar a repetência na mesma classe.
- Recursos e resultados por apurar não podem ser aprovados como repetência enquanto não existir classificação final.
- A aprovação da repetência não cria matrícula; apenas regista o destino administrativo para a fase de transição. A decisão de não autorizar continuidade também é explícita, fundamentada e auditada, e materializa-se sem matrícula no ano seguinte.
- A consolidação dos resultados fica bloqueada depois de iniciada a revisão, para impedir que alterações posteriores substituam silenciosamente as decisões auditadas.
- A RPC de aprovação de repetência exige que a versão continue no estado `reviewing`; versões substituídas, arquivadas ou abertas não podem receber decisões retroactivas.

## Estado desta implementação

- Implementadas na branch as RPCs de preparação/consulta/resolução de identidades, aprovação de repetência e decisão fundamentada de não continuidade.
- Implementada a interface administrativa para confirmar candidatos, pesquisar identidades, criar identidade, autorizar repetência, não autorizar continuidade e retomar a revisão persistida depois de recarregar a página.
- Testes estáticos, verificação de sintaxe JavaScript e workflow GitHub Actions concluídos com sucesso no commit `8eee0858573abace201381c76d861499fa2f04c5`.
- Migrações ainda não aplicadas no projecto Supabase de produção.
- A fase seguinte materializa o Histórico Escolar e cria as matrículas do novo ano; só depois é produzido o arquivo final completo.

## Fase 4 — materialização do Histórico Escolar e matrículas do ano seguinte

- A execução só é permitida depois de concluídas as revisões de identidade e administrativas. O processo passa a `transition_ready`; o ano activo não muda nesta etapa.
- Para cada aluno com identidade histórica resolvida, é criada ou reconciliada a matrícula histórica do ano que termina, com classe, turma, turno, percurso, língua e resultado final.
- As classificações são retiradas da fotografia de notas consolidada em `academic_year_results.result_data.grades`, mapeadas pelo currículo central da classe e gravadas em lote por aluno para evitar uma chamada SQL por cada componente de nota. Isto impede que alterações posteriores nas notas operacionais mudem silenciosamente o resultado arquivado. São preservadas MT1, MT2, MT3, MFD, NE e REC. A classificação oficial final é registada separadamente em `FINAL`.
- O cálculo de MFD e a fórmula de exame EJA/9.ª reproduzem as regras usadas no sistema operacional. As decisões do Conselho de Notas são fotografadas na mesma consolidação em `academic_year_closures.council_decisions_snapshot`; o arquivo ZIP e a materialização histórica usam exactamente essa fotografia. Quando existe decisão, a nota original é validada e a nota oficial fica em `FINAL`, sem apagar MFD/NE/REC.
- Cada sincronização de classificações fica auditada por matrícula; alterações a classificações já importadas mantêm o arquivo anterior como prova do estado anterior.
- Para cada transição `promote` ou `repeat` autorizada, é criado um novo registo em `alunos`, com novo identificador, preservando os dados pessoais e o `masterId`. A identidade histórica permanente é ligada ao novo identificador no ano seguinte.
- A promoção segue 7.ª→8.ª, 8.ª→9.ª e EJA1→EJA2. A repetência mantém a classe e só é aceite depois da revisão administrativa. Quando o administrador não autoriza a repetência, o aluno mantém o resultado `reprovado` no Histórico Escolar, recebe destino `no_continuation` e não ganha matrícula no próximo ano. A turma e o turno são preservados como destino inicial para os casos autorizados, incluindo quando já existia uma matrícula do próximo ano criada anteriormente.
- Os aprovados da 9.ª Classe e EJA2 são finalistas e não recebem matrícula no ano seguinte. Transferidos, desistentes e anulados também não recebem matrícula automática.
- A execução é transaccional: falha de currículo, identidade, classificação, duplicação ou conflito em qualquer aluno reverte todo o lote. A RPC é idempotente; repetir a chamada depois de concluída devolve o resumo sem duplicar alunos ou matrículas.
- A transição termina em `transition_ready`. Nesta fase já existem as matrículas históricas e os novos registos operacionais; o arquivo final é produzido em seguida. Não altera automaticamente `S.ano`.

## Validação da Fase 4

- Incluídos testes estáticos para segurança da RPC, arquivo prévio, identidade, currículos, notas oficiais, Conselho de Notas, finalistas, idempotência e interface.
- A validação end-to-end com dados reais não foi executada: as migrações do ciclo anual continuam fora da base de produção e não serão aplicadas antes de a implementação estar completa.
- A cópia de arquivo continua limitada a 100 MB; a execução das matrículas não altera esse limite.

## Fase 5 — arquivo integral verificável

- O arquivo é produzido depois da materialização da transição e reúne os alunos e notas operacionais do ano, configurações, médias de certificados, identidades permanentes, ligações de todos os anos, matrículas e classificações históricas, currículos/disciplinas, importações e linhas interpretadas, auditoria histórica, resultados finais, decisões oficiais do Conselho, revisões, transições, novos registos operacionais do ano seguinte e auditoria do encerramento.
- A exportação é um ZIP com JSON por domínio, `LEIA-ME.txt` e `manifest.json`. O manifesto contém contagens, tamanhos e SHA-256 de cada ficheiro.
- O ZIP é enviado para o bucket privado `academic-year-archives`; o sistema descarrega-o novamente e compara SHA-256 e tamanho antes de o registar como verificado.
- A exportação inclui o registo canónico `cfg/main` (incluindo `v.ano` e as definições centrais), além das definições da escola; não filtra a configuração por um campo `data.ano` inexistente no nível superior.
- A RPC de registo bloqueia a versão anual com `FOR UPDATE`, exige administrador, confirma a existência do objecto no Storage, impede arquivos duplicados da mesma versão, verifica o manifesto e só permite arquivar quando não existirem identidades por resolver, transições pendentes, resultados por apurar ou materialização incompleta.
- O registo do arquivo, a mudança do estado de `transition_ready` para `archived` e a auditoria são efectuados na mesma transacção. A cópia ZIP pode ser descarregada no momento e novamente depois de recarregar a aplicação, com nova verificação de integridade.
- O bucket limita cada arquivo a 100 MB; se o ZIP exceder esse limite, a operação é interrompida sem marcar a versão como arquivada.
- Limitação dos dados actuais: as importações históricas existentes não têm os binários Excel originais guardados no Storage (`storage_path` vazio). O ZIP inclui os hashes, metadados e linhas interpretadas dessas importações, mas não consegue reconstruir os ficheiros Excel originais.

## Estado da Fase 5

- Implementada na branch a geração ZIP paginada, o manifesto com hashes por ficheiro, o upload privado, o download de verificação e o registo transaccional do arquivo.
- Implementada a recuperação e descarga de um arquivo já verificado após recarregar a página.
- Testes estáticos do arquivo, validação da identidade, regressões e `node --check` concluídos com sucesso no commit `c3e2aff28776527195ebe7da5f7302a3a19bfcb5` (workflow «Validação da transição do Ano Lectivo», todos os passos concluídos).
- O teste de CI não executa uma migração nem simula o upload real no navegador; a verificação end-to-end só poderá ocorrer quando todas as fases estiverem integradas para teste.
- Não integrar na `main` nem aplicar migrações em produção antes de concluir as fases seguintes.
- A materialização do Histórico Escolar e as matrículas do novo ano antecedem o arquivo final; o ZIP contém também os novos registos operacionais criados para os alunos autorizados.

## Fase 6 — validação dos documentos oficiais

- O Termo de Frequência recebe as matrículas e classificações históricas através de `AcademicHistory.getTermData`. A propriedade `_historicMFD` representa exclusivamente o registo `MFD`; a classificação `FINAL` fica separada em `_historicFinal`.
- A emissão de Certificados, incluindo Excel, DOCX e ZIP em lote, prefere a classificação `FINAL` arquivada quando existe. Esta nota já incorpora a decisão oficial do Conselho e não deve ser recalculada com o identificador operacional actual.
- A emissão oficial está limitada a alunos aprovados na 9.ª Classe ou no 2.º Ano EJA. Quando existe matrícula central do ano final, usa `final_status`; antes da materialização, valida a situação oficial com o Conselho e o cálculo de aprovação. Pré-visualização, Excel, DOCX e ZIP bloqueiam ou excluem alunos em recurso, reprovados ou por apurar.
- Para importações históricas anteriores à materialização anual que ainda não tenham `FINAL`, o Certificado mantém a MFD histórica como fallback. Se não existir MFD nem FINAL, não fabrica uma classificação a partir das MT.
- O ano activo continua a validar as decisões do Conselho em tempo real. Os anos arquivados usam as classificações e situações já materializadas no Histórico Escolar; os Certificados consultam o Conselho remotamente apenas quando recorrem a dados importados antigos sem `FINAL`, mas com MFD disponível.
- Testes de integração cobrem a separação MFD/FINAL, precedência de FINAL nos Certificados, fallback de MFD, aprovação obrigatória para emissão, Termo individual com histórico central, ciclos regular e EJA, consulta de anos arquivados, Mini-Pauta, Pautas, Boletim e ligação do Certificado DOCX ao cálculo central.
- A consulta de anos anteriores passou a listar os anos a partir de `academic_history_enrollments`, carregar alunos/notas do Histórico Escolar central e emitir Termos a partir da identidade histórica permanente. Deixou de depender de `getAllAlunosAno()`, que filtra pelo ano activo.
- A vista de anos arquivados é de consulta: não altera matrículas nem classificações imutáveis; correcções seguem a importação de substituição auditada.
- A Pauta Geral, a Pauta Trimestral, a Mini-Pauta, o Boletim e a exportação Excel do Termo continuam limitados aos registos operacionais de `S.ano`; não recebem notas de anos arquivados. A verificação visual dos modelos DOCX originais continua pendente.
- GitHub Actions: regressão completa #804 concluída com sucesso — 45 testes aprovados, 0 falhas — incluindo consulta anual central, Termos, Certificados (apenas aprovados), Mini-Pauta, Pautas, Boletim, DOCX, ZIP e validadores das oito fases.
- Limite actual: os 45 testes automatizados não substituem a emissão real no navegador com uma cópia isolada da base de dados nem a verificação visual dos modelos DOCX originais. Essas duas validações manuais continuam pendentes antes de activar o novo ano.

## Fase 7 — abertura explícita do novo Ano Lectivo

- A abertura só é permitida depois da materialização do Histórico Escolar e das matrículas do novo ano, com arquivo final integral verificado.
- A RPC valida que o ano activo em `cfg/main` ainda é o ano de origem; se a configuração tiver sido alterada por outra via, a abertura é bloqueada em vez de sobrescrever a alteração.
- A RPC valida que existe uma matrícula histórica do ano de origem para cada resultado e que cada aluno autorizado a continuar tem novo registo operacional, ligação histórica e matrícula do próximo ano.
- A RPC confirma que os finalistas não receberam nova matrícula.
- A alteração de `cfg/main.v.ano`, a mudança do processo para `opened`, a data de abertura e o registo de auditoria são feitos na mesma transacção.
- A interface relê a configuração central, actualiza a cache local, invalida as caches de alunos/notas, reinicia o listener de notas e actualiza o painel activo.
- A operação é idempotente. Se o processo já estiver aberto e a configuração continuar no ano de destino, a RPC devolve o resumo sem reescrever a configuração.
- O processo aberto continua localizável através do ano seguinte, mesmo depois de a aplicação passar a usar esse ano como activo.

## Validação da Fase 7

- Incluídos testes estáticos para a RPC, validação da configuração, matrículas, finalistas, auditoria, idempotência e interface.
- A abertura real não foi executada na base de produção: as migrações anuais continuam por aplicar até à conclusão integral do fluxo.
- A reabertura administrativa auditada está implementada na Fase 8; o trabalho pendente é a validação end-to-end com dados reais e a revisão final antes da integração na `main`.

## Fase 8 — reabertura administrativa auditada

- A reabertura é exclusiva do administrador e exige motivo com pelo menos 10 caracteres.
- A versão anterior nunca é alterada para apagar ou substituir o arquivo. É criada uma nova versão com `previous_version_id`, número sequencial, motivo e data de reabertura.
- Se a versão anterior estava em `transition_ready` (materializada, mas ainda sem arquivo final), passa a `superseded`; os registos e a auditoria dessa versão permanecem preservados. Se estava `archived` ou `opened`, o arquivo verificado anterior mantém-se intacto.
- O início normal de um encerramento bloqueia a criação de uma nova versão quando já existe uma versão arquivada, aberta ou substituída. A nova versão só pode nascer pela RPC de reabertura.
- A reanálise recebe explicitamente o ano de origem; não altera `S.ano` nem muda o ano activo do sistema.
- Se o ano seguinte já estiver aberto, a reconciliação reutiliza os registos operacionais existentes e preserva as classificações já lançadas quando a classe de destino continua igual.
- Se a nova decisão exigir retirar uma matrícula existente, mudar a classe de um aluno com classificações no novo ano, ou converter um finalista que já tenha matrícula, a operação bloqueia. Não elimina nem desloca dados do ano activo automaticamente; exige reconciliação administrativa explícita.
- Se o ano seguinte ainda não tiver sido aberto, a nova versão pode voltar a executar a transição normal, desde que não existam classificações incompatíveis no destino.
- A conclusão da nova versão mantém o ano activo quando este já tinha sido aberto; a RPC regista `academic_year_reconciled` em vez de alterar novamente `cfg/main`.

## Validação da Fase 8

- Incluídos testes estáticos para autorização, motivo obrigatório, linhagem de versões, auditoria, bloqueio de novas versões sem reabertura, preservação das classificações do ano activo e reanálise do ano de origem.
- A reabertura real não foi executada em produção; nenhuma migração do ciclo anual foi aplicada.

## Estado global da implementação

- Branch de trabalho: `feat/conclusao-transicao-ano-lectivo`.
- Validação GitHub Actions: regressão completa #804 aprovada (45/45 testes, 0 falhas, verificações de sintaxe e validadores das oito fases, incluindo os dois destinos administrativos dos reprovados) no commit `3cfe8562ca6e6def1d30c9ed627e845daa3a983e`; validação dedicada da transição anual #242 aprovada no mesmo commit.
- A validação não executa as migrações nem simula uma operação completa com dados reais no navegador. A verificação end-to-end fica para a integração controlada.
- A implementação continua isolada na branch de trabalho; a `main` permanece intacta.
- A migração adicional `20261215120000_academic_year_final_audit_guards.sql` é append-only: preserva as migrações anteriores e acrescenta validação transaccional da fotografia de alunos, notas e decisões do Conselho, além do bloqueio de decisões retroactivas em versões inactivas.
- A migração `20261215130000_academic_year_repeat_decision_outcomes.sql` é append-only: acrescenta o destino `no_continuation`, a decisão negativa de repetência com motivo/auditoria e a validação correspondente na transição transaccional.
- As dez migrações anteriores do ciclo anual foram aplicadas ao Supabase de produção e verificadas. A migração própria de reversão experimental permanece nesta branch e ainda não foi aplicada.
- Não integrar na `main` até terminar a revisão final das migrações, validar os fluxos completos e resolver eventuais conflitos com a versão actual.


## Auditoria complementar à Fase 4 — materialização do Histórico Escolar e transição

- A materialização é executada por `execute_academic_year_transition`, numa única transacção, apenas depois da revisão administrativa e da resolução de todas as identidades.
- Para cada resultado, a função confirma o registo operacional do ano de origem, a identidade histórica associada, a classe, o currículo e a ligação entre o aluno e o Histórico Escolar.
- As matrículas do ano de origem são criadas ou actualizadas com o resultado final oficial. As classificações são mapeadas pelo currículo central e gravadas em lote, com MT1, MT2, MT3, MFD, NE, REC e FINAL. A nota FINAL mantém a nota oficial do Conselho separada da nota original calculada, com a decisão preservada em `raw_formula`.
- Os aprovados transitam para 8.ª, 9.ª ou EJA2 conforme o percurso; os reprovados só repetem depois de aprovação administrativa ou recebem decisão fundamentada de não continuidade, sem matrícula; os finalistas aprovados não recebem matrícula no ano seguinte. Recursos, resultados por apurar, transferências, desistências e anulações não geram matrícula de promoção/repetência.
- Os novos registos operacionais preservam os dados pessoais do aluno, mantêm o mesmo `masterId`, recebem novo identificador e são ligados à mesma identidade histórica permanente. A matrícula histórica do novo ano usa o currículo e a língua correspondentes.
- A execução é transaccional e idempotente. Matrículas, ligações e classificações duplicadas são impedidas pelas restrições existentes e pelos bloqueios da RPC. A repetição depois de concluída devolve o resumo anterior, sem criar novos registos.
- A abertura do ano é uma operação separada: só depois do arquivo verificado, da conferência de matrículas e das ligações é que `open_academic_year` actualiza `cfg/main` e muda o estado para `opened`.
- A reabertura cria uma nova versão com ligação à anterior. Ao retomar uma versão reaberta, a transição recupera o estado da versão anterior para distinguir uma reabertura antes da abertura do ano de uma reabertura depois de o ano seguinte já ter sido activado. Quando o ano seguinte já foi aberto, as classificações já lançadas nessa matrícula são preservadas.

## Correcções de auditoria da Fase 4

- Declaradas as variáveis de reconciliação que faltavam na RPC de abertura do Ano Lectivo (`v_previous_status` e `v_reconciled_after_open`).
- A RPC de transição recupera agora o estado da versão anterior através de `previous_version_id`; sem isso, uma reabertura depois da abertura do novo ano não conseguia activar o ramo que preserva as classificações já lançadas.
- O estado auxiliar de existência da matrícula é reiniciado em cada aluno, evitando que a auditoria de uma matrícula corrente herde o valor do aluno processado anteriormente.
- A reconsolidação recebeu os privilégios SQL necessários para substituir as revisões de identidade da própria versão; RLS continua a limitar a operação ao administrador.
- Os workflows GitHub Actions dos testes de Histórico Escolar e da transição anual concluíram com sucesso no commit `7af4067a7f1c620ef97f695003400231c7ec5a22`.

## Limites da validação actual

- Os testes GitHub Actions verificam regras, integrações estáticas, sintaxe JavaScript e regressões do Histórico Escolar. Não substituem uma execução end-to-end das RPCs com uma cópia isolada da base de dados nem um teste real de upload/download no navegador.
- As dez migrações anteriores do ciclo anual estão aplicadas no Supabase de produção. A migração de reversão experimental ainda não foi aplicada; durante este trabalho não foi iniciado qualquer encerramento nem alteradas matrículas ou classificações reais.
- A integração na `main` permanece bloqueada até à revisão integral do fluxo e dos testes end-to-end.


## Reversão de execução experimental — Fase de segurança

- A migração append-only `20261215140000_academic_year_test_rollback.sql` cria `academic_year_test_snapshots`, com fotografia anterior e fotografia posterior, e acrescenta o estado `rolled_back` ao encerramento.
- O modo experimental é explícito. A interface apresenta a opção **Iniciar em modo de teste reversível**; o RPC `begin_academic_year_test_closure` só o activa antes da consolidação dos resultados. Encerramentos normais não ficam sujeitos ao bloqueio experimental. A tabela de snapshots permanece interna, sem dependência de exposição directa na Data API; a interface consulta o estado através do RPC administrativo `get_academic_year_test_state`.
- A fotografia inicial só é criada quando o administrador activa explicitamente o modo de teste; os encerramentos normais não geram snapshots pesados nem bloqueios. A fotografia posterior é actualizada nas alterações do processo e nas resoluções de identidade, permitindo cancelar também durante a revisão administrativa, antes da materialização.
- Durante um teste activo, triggers de base de dados bloqueiam alterações paralelas a alunos dos dois anos, ligações históricas, matrículas históricas, classificações históricas, identidades abrangidas, `cfg/main` e referências de importação a identidades criadas pelo teste. As RPCs oficiais do próprio encerramento recebem um contexto transaccional que lhes permite executar as alterações autorizadas.
- A reversão compara a fotografia actual com a fotografia final antes de modificar qualquer dado. Se houver divergência, ou se uma identidade criada pelo teste já for usada por uma importação histórica, a operação é bloqueada e auditada, sem restauração parcial.
- Quando autorizada, a reversão repõe os registos operacionais anteriores, as matrículas e classificações históricas, as ligações e a configuração central. Remove apenas os alunos e identidades criados pela execução experimental, depois de remover as referências internas correspondentes.
- O ZIP no Storage, os metadados do arquivo, os resultados do processo e todos os registos de auditoria são preservados. O registo do arquivo recebe `is_test_archive=true`, distinguindo a cópia experimental de um arquivo final válido do ano. A versão fica marcada como `rolled_back`; a reabertura administrativa dessa versão fica impedida até à reversão.
- A opção de reversão fica disponível durante a revisão, depois da materialização, após o arquivo e depois da abertura do ano. Assim, o teste pode percorrer o fluxo completo e regressar ao ano original.
- A validação foi executada na base de produção dentro de uma única transacção `BEGIN … ROLLBACK`, incluindo a migração e o teste de integração `supabase/tests/academic_year_rollback_integrity.sql`. Foram comprovadas a restauração de aluno, ligação histórica, matrícula e classificação; a recusa de escritas paralelas; o bloqueio por divergência da fotografia; e a preservação da auditoria. A transacção terminou com `ROLLBACK`: não ficaram encerramentos, alunos de teste, classificações de teste nem alterações de esquema persistidas. A migração continua por aplicar até à integração final.
