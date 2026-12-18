# Especificação — Ciclo de Vida dos Anos Lectivos, Histórico e Reabertura

Estado: implementação integrada em branch de preparação baseada na `main`; testes locais unitários e PostgreSQL isolado executados com sucesso em 18/12/2026. A validação funcional no navegador e a revisão de integração permanecem pendentes. Nenhuma migração remota ou alteração de produção foi autorizada.  
Base de trabalho: `fix/operational-year-import-main-reconciled` (PR #113).  
Produção: nenhuma migração ou alteração de dados autorizada por este documento.

## 1. Objectivo

Implementar um ciclo académico contínuo em que cada ano lectivo é uma unidade de dados independente, com:
- importação inicial dos livros XLSM de 2024/2025;
- fecho formal e transição para 2025/2026;
- importação dos livros de 2025/2026 com associação de identidades e histórico;
- novo fecho e transição para 2026/2027;
- importação da lista actual de alunos de 2026/2027, sem exigir livros de notas;
- recuperação automática do histórico por aluno/classe para Termos de Frequência e Certificados;
- correcção auditada de anos concluídos, com propagação controlada aos anos posteriores.

A lista/sistema mais recente é sempre a fonte de verdade para a composição do ano actual: alunos, classes, turmas, turnos e números de ordem. Os anos anteriores são fonte de histórico académico, não fonte da organização actual.

## 2. Princípios e invariantes

1. **Isolamento por ano:** um registo operacional pertence a um único ano lectivo. Importar ou corrigir um ano não pode apagar/substituir dados de outro ano.
2. **Identidade estável:** a pessoa/aluno tem uma identidade académica central estável; cada frequência numa classe/ano é uma matrícula/tentativa independente.
3. **Matrícula não é identidade:** o mesmo aluno pode ter várias matrículas em anos/classes diferentes e mais de uma tentativa na mesma classe.
4. **Histórico imutável por defeito:** anos concluídos ficam bloqueados para edição normal. Alterações exigem reabertura explícita e ficam auditadas.
5. **Sem propagação destrutiva:** corrigir um ano anterior actualiza apenas os campos históricos derivados nos anos seguintes. Nunca substitui notas oficiais, decisões de Conselho ou dados actuais introduzidos independentemente.
6. **Origem rastreável:** cada campo importado, corrigido ou propagado deve manter origem, autor, data, versão e referência à matrícula/ano de origem.
7. **Sem associações por adivinhação:** correspondências ambíguas ou com conflitos de identificadores ficam em revisão manual.
8. **Transacções atómicas:** fecho, reabertura, gravação de correcção e propagação são operações transaccionais no servidor, com pré-validação integral.
9. **Offline seguro:** alterações históricas críticas não são consideradas concluídas enquanto o servidor não confirmar a transacção; a cache local é actualizada depois da confirmação.
10. **Compatibilidade:** preservar IDs/classes/data-attributes, regras de notas, Conselho, autenticação, permissões e sincronização existentes, salvo alterações explicitamente especificadas e testadas.

## 3. Modelo conceptual

### 3.1 Identidade académica
Uma identidade representa a pessoa ao longo dos anos. Deve manter número de processo e dados de identificação, com ligações auditáveis aos registos operacionais (`academic_history_students` e `academic_history_student_links`, ou modelo equivalente já existente).

### 3.2 Matrícula/frequência anual
Cada frequência é uma matrícula própria com:
- identidade académica;
- ano lectivo;
- classe e percurso (Regular/EJA);
- turma, turno e número de ordem;
- língua estrangeira/opção curricular;
- número da tentativa (`attempt_number`);
- situação final oficial;
- origem (livro XLSM, lista de alunos, correcção manual);
- referência à importação e à versão.

Uma repetência cria uma nova tentativa; nunca reutiliza a matrícula anterior nem apaga as notas da tentativa reprovada.

### 3.3 Classificações
As notas pertencem à matrícula/tentativa e à disciplina/componente/período. Preservar separação entre MFD histórica e classificação final oficial do Conselho. Não inferir nem fabricar notas ausentes.

### 3.4 Projecção histórica para documentos
Os Termos de Frequência e Certificados devem consultar as matrículas históricas por identidade e classe, não reconstruir o passado a partir do roster actual. Campos em falta permanecem explicitamente vazios e editáveis no fluxo autorizado.

A informação manual introduzida nos Termos deve ser persistida como correcção histórica estruturada, com origem `manual`, autor, data e versão, para ser reutilizada pelos Certificados.

## 4. Fluxo operacional por ano

### 4.1 Primeiro ano — 2024/2025
- Importar os livros XLSM seleccionados em conjunto.
- Pré-visualizar todos os alunos, inclusive alunos sem linha na Pauta Final, e todas as notas reconhecidas nas Mini-Pautas.
- A Pauta Final prevalece quando existe registo oficial; ausência de linha é aviso auditável, não exclusão.
- Criar identidades e matrículas de 2024/2025. Por ser o primeiro ano da sequência, não procurar histórico anterior.
- Não escrever sobre alunos/notas de outros anos.
- A confirmação deve ser transaccional e reversível antes de o ano ser fechado ou alterado.

### 4.2 Fecho de 2024/2025 e transição
- O fecho deve validar pendências, decisões oficiais e consistência das matrículas.
- Criar snapshot/versão final de 2024/2025, marcar o ano como `closed`, registar autor/data e hash.
- Preparar 2025/2026 como ano activo sem apagar o arquivo anterior.
- Não assumir que alterar apenas `S.ano` equivale a concluir um ano: a implementação actual de `executarNovoAno()` apenas muda configuração e reinicia listeners; precisa de ser substituída por um workflow transaccional.

### 4.3 Importação 2025/2026
- Os livros de 2025/2026 definem a composição actual de 2025/2026: alunos, classe, turma, turno, ordem e dados actuais.
- Associar cada aluno ao registo de 2024/2025 usando a identidade académica confirmada e o roster do ano imediatamente anterior.
- A associação automática exige correspondência única e ausência de conflitos de processo, data de nascimento e outros identificadores disponíveis.
- Casos ambíguos ou contraditórios bloqueiam a confirmação até revisão.
- Alunos sem correspondência anterior são novos para o histórico: campos de classes anteriores ficam vazios.
- Recuperar para os Termos apenas os dados da frequência anterior relevante, mantendo o detalhe de todas as tentativas no arquivo.

### 4.4 Fecho de 2025/2026 e ano 2026/2027
- Fechar 2025/2026 com snapshot, autor, data e hash; não eliminar matrículas nem notas.
- Preparar 2026/2027 como ano activo.
- Importar a lista de alunos de 2026/2027 (não exigir livros XLSM).
- A lista actual determina o roster e os dados actuais. Associar identidades ao ano anterior e consultar todo o histórico necessário para preencher as colunas de classe dos Termos/Certificados.
- Se uma classe não tiver frequência histórica confirmada para o aluno, deixar essa coluna vazia, não preencher com zero nem copiar dados de outra classe.
- Permitir completar manualmente o histórico em falta nos Termos; persistir essa correcção para os Certificados.

## 5. Regras de progressão, repetência e alerta

### 5.1 Progressão normal
Aluno aprovado/transita na classe C no ano N e aparece na classe seguinte no ano N+1:
- ligar à mesma identidade;
- criar nova matrícula na classe seguinte;
- conservar a matrícula e notas da classe anterior;
- preencher a coluna histórica da classe anterior com notas, número de ordem, turma e ano correspondentes.

### 5.2 Repetente
Aluno reprovado na classe C e aparece novamente na mesma classe no ano seguinte:
- ligar à mesma identidade;
- criar nova matrícula/tentativa para a mesma classe;
- incrementar `attempt_number`;
- não transportar as notas da tentativa reprovada para os campos da nova tentativa nem apresentá-las como conclusão válida da classe;
- conservar integralmente a tentativa reprovada no histórico, marcada como reprovada;
- manter histórico de classes anteriores concluídas, que não é apagado pela repetência actual.

### 5.3 Reprovado que aparece na classe seguinte
Se a situação oficial do ano anterior for reprovado/não transita e a lista actual o colocar na classe seguinte:
- associar a identidade apenas se a correspondência for segura;
- marcar o registo actual com a observação **VERIFICAR ALUNO**, a vermelho;
- criar pendência administrativa e bloquear a confirmação automática dessa progressão;
- não corrigir a situação nem mover o aluno automaticamente;
- exigir decisão explícita da Administração/Secretaria, guardando autor, data, motivo e decisão.

### 5.4 Situações não conclusivas
Situações sem decisão oficial ou com dados contraditórios não podem ser tratadas como aprovação. Devem ficar como `por_apurar`/revisão e não gerar progressão automática.

## 6. Reabertura e edição — Definições > Gestão de Ano Lectivo

O botão existente **🗂️ Consultar Anos Anteriores** passa a suportar consulta e reabertura controlada.

### 6.1 Consulta
- Listar anos concluídos, estado, número de alunos/matrículas, última alteração e indicador de versão.
- Abrir um ano em modo de leitura por defeito.
- Permitir consultar alunos, matrículas/tentativas, classificações, turmas, números de ordem, situações, Termos e origem dos dados.

### 6.2 Reabrir para edição
- Acção explícita **Reabrir para edição**, apenas para Administração autorizada.
- Requer motivo obrigatório e confirmação.
- Criar registo de reabertura (autor, data, motivo, versão anterior).
- Abrir um contexto de edição isolado do ano seleccionado. Não mudar silenciosamente o ano activo global `S.ano`, nem permitir que a edição de um arquivo altere o roster corrente por acidente.
- Mostrar aviso persistente: **A EDITAR ANO HISTÓRICO — [ANO]**.
- Permitir editar dados do aluno, turma, ordem, matrícula, situação e notas, respeitando as regras de Conselho e permissões existentes.
- Guardar por transacção, com controlo optimista de versão para impedir sobrescrever alterações concorrentes.
- Após validação e gravação, fechar novamente o ano (ou mantê-lo em estado `reopened` até o administrador concluir explicitamente a revisão).

### 6.3 Propagação das correcções aos anos posteriores
Ao guardar uma alteração histórica:
1. Determinar a identidade académica e o conjunto de anos posteriores afectados.
2. Calcular um plano de impacto antes de gravar: matrículas, colunas históricas dos Termos, dados de Certificados e alertas de progressão afectados.
3. Propagar apenas campos derivados cuja origem seja a matrícula corrigida.
4. Preservar valores manuais posteriores e decisões oficiais; se um valor manual divergir do valor que seria propagado, criar conflito para revisão em vez de o substituir.
5. Recalcular a observação `VERIFICAR ALUNO` se a correcção mudar a situação de aprovação/reprovação.
6. Guardar a alteração original, valor anterior, valor novo, motivo, utilizador, timestamp, versão e relatório da propagação.
7. A operação completa é atómica: ou grava a correcção e todas as projecções elegíveis, ou não grava nada.

A propagação não deve alterar:
- notas próprias de anos posteriores;
- classe/turma/ordem da lista actual, salvo se a correcção explicitamente disser respeito a esses dados do próprio ano;
- dados manuais sem origem derivada;
- decisões de Conselho já formalizadas, sem fluxo específico de revisão do Conselho.

### 6.4 Reversão
- Cada edição/reabertura gera snapshot anterior e posterior.
- Reverter exige que as linhas afectadas ainda correspondam à versão produzida pela operação; caso tenham sido novamente editadas, bloquear a reversão e apresentar conflito.
- Não apagar o registo de auditoria.
- Reversão da importação original continua distinta da reversão de uma correcção histórica.

## 7. Permissões e segurança

- Consulta: manter as permissões existentes de consulta do Histórico Escolar, sujeitas à política central.
- Reabertura, edição integral de arquivo, fecho, propagação e reversão: exclusivamente Administração (admin), com autorização validada no servidor. Secretaria mantém apenas as permissões já existentes para edição de Termos; não herda permissões de importação nem de reabertura.
- Verificar autorização no servidor/RPC, não apenas esconder botões no browser.
- RLS nas tabelas expostas; RPCs com validação de utilizador, papel, estado do ano e versão.
- Não usar dados editáveis de `user_metadata` como autorização.
- Registar auditoria append-only; utilizadores comuns não podem editar/eliminar auditoria.

## 8. Modelo de dados a validar antes da migração

Reutilizar as tabelas centrais existentes quando forem adequadas:
- `academic_history_students`: identidade académica;
- `academic_history_student_links`: ligação identidade ↔ registo operacional/ano;
- `academic_history_enrollments`: frequência anual/tentativa;
- `academic_history_grades`: classificações da matrícula;
- `operational_academic_years`: estado do ano;
- `operational_year_import_batches`: lote e reversão da importação.

Extensões propostas (nomes provisórios; confirmar após inspecção de todas as migrações existentes):
- `academic_year_closures`: snapshot, hash, estado, autor, data, versão e lote de fecho;
- `academic_year_reopen_events`: motivo, autor, estado, snapshot e versão de reabertura;
- `academic_history_change_sets`: alterações atómicas, before/after, motivo, actor, idempotency key e relatório de propagação;
- `academic_history_change_items`: campos alterados por matrícula/identidade, origem e versões;
- campos de proveniência/versionamento para valores históricos manuais e derivados, ou tabela de projecção específica para os Termos.

Não criar já estas tabelas. Primeiro confirmar se migrações anteriores já fornecem estruturas equivalentes e definir chaves/constraints com base no esquema real.

## 9. Interface

Em **Definições > 🏁 Gestão de Ano Lectivo > 🗂️ Consultar Anos Anteriores**:
- cada ano mostra estado: Concluído, Reaberto para edição ou Activo;
- acções: Consultar, Reabrir para edição, Guardar alterações, Validar impacto, Concluir revisão e Consultar auditoria;
- edição começa sempre em modo de leitura;
- antes de propagar, apresentar um resumo claro do número de alunos, matrículas, anos e documentos afectados;
- alertas **VERIFICAR ALUNO** a vermelho nas listas, mini-pautas/consultas relevantes e detalhes do aluno;
- manter o layout responsivo e utilizável offline para consulta; operações críticas de gravação exigem confirmação do servidor.

## 10. Testes obrigatórios

Executar em PostgreSQL temporário e fixtures, nunca em produção. Os testes abaixo constituem o conjunto de aceitação integrado; os casos específicos do contrato técnico estão incluídos.

1. Importar 2024/2025 como primeiro ano; verificar alunos/notas, ausência de histórico anterior, fecho e arquivo verificado.
2. Importar 2025/2026 e associar identidades ao roster de 2024/2025; confirmar que alunos novos ficam sem histórico.
3. Repetente: conservar a matrícula reprovada, criar nova matrícula/tentativa e não copiar notas anteriores para a tentativa actual.
4. Reprovado na classe C que aparece na classe seguinte: gerar **VERIFICAR ALUNO** a vermelho e bloquear confirmação até decisão administrativa auditada.
5. Fechar 2025/2026 e importar a lista simples de 2026/2027 sem livros de notas nem classificações artificiais.
6. Reconciliar um roster já existente (incluindo o cenário de 2.504 alunos) sem duplicar nem eliminar IDs operacionais.
7. Reimportar exactamente a mesma lista e confirmar idempotência, sem duplicar links ou matrículas.
8. Alterar turma/ordem em 2026/2027 e confirmar que as matrículas históricas não são alteradas.
9. Aluno ausente da lista actual: reportar como ausente, sem apagar automaticamente o aluno ou histórico.
10. Aluno sem matrícula histórica: manter células vazias; testar edição manual dos Termos e consumo do mesmo valor pelos Certificados.
11. Corrigir 2024/2025 enquanto 2026/2027 permanece activo; confirmar que cfg/main, S.ano e o roster activo não mudam.
12. Corrigir uma nota histórica e confirmar que Termos/Certificados posteriores que dependem dessa frequência apresentam o valor corrigido.
13. Confirmar que a correcção histórica não altera notas próprias de 2025/2026 ou 2026/2027.
14. Alterar situação final oficial: a pré-visualização e aplicação administrativa criam um change set pendente; a situação oficial mantém-se inalterada até à ratificação. A ratificação aplica `final_status`, actualiza o alerta `VERIFICAR ALUNO` na matrícula imediatamente posterior quando aplicável e liberta os bloqueios; antes dela, a reabertura/transição dos anos afectados é rejeitada. A reversão antes da ratificação restaura o estado anterior. Teste PostgreSQL acrescentado; execução local ainda pendente.
15. Criar sobreposição manual posterior divergente: gerar conflito e nunca substituir silenciosamente o valor manual.
16. Secretaria tenta chamar directamente a RPC de reabertura/correcção de arquivo: rejeição no servidor; manter apenas as permissões existentes de edição de Termos.
17. Simular falha durante a aplicação do change set: rollback transaccional integral, sem alterações parciais.
18. Tentar reverter depois de edição concorrente: bloquear a reversão e devolver diff/relatório do conflito.
19. Testar offline, reconexão, cache, idempotência e reentrada; operações críticas só são consideradas concluídas após confirmação do servidor.
20. Confirmar que Termos, Certificados e relatório histórico apresentam os mesmos dados consolidados e proveniência.

## 11. Fases de implementação

**Fase A — Auditoria do esquema e contratos**
- Inspeccionar todas as migrações existentes e o fluxo de fecho actual.
- Mapear as colunas efectivas e as RPCs existentes.
- Confirmar como Termos e Certificados lêem os dados históricos.
- Produzir diagrama de relações e matriz de propagação por campo.

**Fase B — Motor de ciclo académico**
- Fecho transaccional, snapshot, estado e transição.
- Importação XLSM/lista com associação de identidade e tentativas.
- Regras de progressão/repetência/alerta.

**Fase C — Projecção documental**
- Histórico por classe para Termos e Certificados.
- Campos em falta e edição manual persistente com proveniência.

**Fase D — Reabertura e correcção propagada**
- Workspace histórico isolado.
- Controlo de versão, change sets, auditoria, plano de impacto e propagação atómica.
- Reversão condicionada.

**Fase E — Validação integral**
- Simular 2024/2025 → 2025/2026 → 2026/2027.
- Testar edição retroactiva e propagação.
- Testar reversão, permissões e offline.
- Só depois preparar migração e publicação; produção requer autorização explícita.


## 12. Auditoria do que já existe no repositório (17/12/2026)

A auditoria da branch de trabalho identificou componentes que devem ser reutilizados, não duplicados:

### 13.1 Infra-estrutura de fecho/transição já existente
As migrações `20261214210000_academic_year_lifecycle_foundation.sql`, `20261214224500_begin_academic_year_closure.sql`, `20261214240000_execute_academic_year_transition.sql`, `20261214243000_open_academic_year.sql` e `20261214250000_reopen_academic_year_closure.sql` já definem:
- `academic_year_closures` com versões e estados do fecho;
- `academic_year_results`, revisões de identidade e decisões de transição;
- arquivo com SHA-256 e manifesto;
- auditoria de antes/depois;
- RPCs de início, materialização, abertura e reabertura;
- reabertura que cria uma nova versão ligada à anterior e exige motivo com pelo menos 10 caracteres.

A função `open_academic_year()` já valida arquivo integral verificado, correspondência do ano activo, matrículas e revisões pendentes. A função `execute_academic_year_transition()` materializa matrículas e classificações históricas. Estes mecanismos devem ser auditados e completados, não substituídos por um segundo motor.

### 13.2 Reabertura actual ainda não é edição propagada
A RPC `reopen_academic_year_closure()` cria uma nova versão `reopened`, mas não oferece, por si só, um editor do conteúdo arquivado nem calcula/propaga correcções para anos posteriores. A nova versão também verifica a relação com o ano activo da configuração, pelo que o desenho de edição de anos muito anteriores deve evitar mudar `cfg/main` globalmente.

### 13.3 Consulta actual
`abrirConsultaAnos()` consulta `AcademicHistory.listSchoolYears()`; `abrirAnoDetalhe()` usa `AcademicHistory.getYearData()`. A interface mostra o arquivo em modo de consulta e oculta explicitamente os botões de guardar/voltar. O botão existente é, portanto, uma consulta real ao Histórico Escolar central, não uma reabertura funcional.

### 13.4 Edição manual de Termos já existente, mas limitada
A migração `20261215195000_manual_academic_history_term_edits.sql` cria `save_manual_academic_history_term()` e marca origem `manual` em matrículas/notas. A função:
- permite editar apenas classes `7`, `8` e `EJA1`;
- associa a matrícula ao aluno operacional actual;
- exige conjunto de disciplinas e classificações;
- regista before/after em `academic_history_audit_log`.

Isto é uma base útil para Termos, mas não cobre todas as classes/frequências históricas, edição integral de livros anuais, edição de situações, propagação para Termos/Certificados nem conflitos com alterações posteriores. Deve ser generalizada com compatibilidade e testes, não contornada por escrita directa em `alunos`/`notas`.

### 13.5 Importação operacional recente
A migração `20261217100000_operational_year_import.sql` cria `operational_academic_years` e `operational_year_import_batches`, e as RPCs de confirmação/reversão do lote. A reversão já bloqueia se o ano tiver sido activado/encerrado ou se identidades/ligações/matrículas tiverem mudado. A nova especificação tem de integrar esta protecção com o ciclo de fecho existente.

### 13.6 Lacunas concretas a resolver
1. Harmonizar o estado do ano em `operational_academic_years` com `academic_year_closures` (não manter dois estados contraditórios).
2. Fazer o fluxo de importação operacional registar/associar as matrículas e notas ao mesmo ciclo/versionamento que o fecho anual.
3. Implementar importação de lista simples para 2026/2027 reutilizando o motor de identidade e matrícula, sem criar notas artificiais.
4. Definir projecção histórica por aluno/classe/tentativa para Termos e Certificados.
5. Completar a lógica de repetência e o alerta vermelho `VERIFICAR ALUNO` no fluxo de importação da lista actual.
6. Criar edição administrativa de arquivo histórico por nova versão, com editor isolado e change set.
7. Calcular e apresentar plano de propagação antes da gravação; propagar apenas campos derivados e preservar valores manuais/decisões posteriores.
8. Expandir a edição manual de Termos para todos os anos/classes suportados, com validação curricular correcta por ano.
9. Rever o actual `executarNovoAno()`, que hoje altera `S.ano`, directores e configuração após backup, sem chamar o workflow transaccional completo de fecho, arquivo e abertura descrito nas migrações.
10. Garantir que a UI de reabertura chama as RPCs com autorização do servidor; nunca basta voltar a mostrar os botões escondidos.

## 13. Resultado da auditoria técnica e contratos

A auditoria das migrações, RPCs, interfaces e consumo documental está concluída ao nível de especificação. O contrato complementar está em [`docs/contrato-tecnico-reconciliacao-e-propagacao-historica.md`](contrato-tecnico-reconciliacao-e-propagacao-historica.md).

Conclusões vinculativas:
- Reutilizar as tabelas e RPCs centrais de identidade, matrícula, fecho, transição, arquivo e auditoria já existentes.
- Não usar a reabertura actual de encerramento para editar um ano remoto; a sua validação depende do ano activo e não implementa edição.
- Criar um fluxo separado de correcção retroactiva do Histórico Escolar, sem alterar `cfg/main`, com change sets, snapshots, impacto, versionamento, auditoria e reversão condicional.
- Criar um modo `roster_reconcile` para a lista de 2026/2027; a RPC de importação XLSM actual só insere novos IDs e rejeita anos já importados.
- Tratar a matrícula histórica central como fonte de Termos e Certificados; propagar a correcção aos documentos derivados, sem reescrever notas próprias dos anos posteriores.
- Situações oficiais do Conselho exigem revalidação formal; não se recalculam decisões oficiais apenas porque uma nota foi corrigida.

**Estado da implementação (18/12/2026):** foram acrescentados o importador operacional XLSM, a reconciliação parcial do roster, a propagação de identidade histórica, as correcções retroactivas auditadas e a revisão da situação final sujeita a ratificação do Conselho. A sintaxe JavaScript foi validada; `tests/academic-operational-import.test.js` passou 33/33; `tests/academic-history-retroactive-corrections-postgres.test.js` passou numa base PostgreSQL local isolada. Permanecem pendentes a validação funcional no navegador, a revisão final da integração e a confirmação de compatibilidade das migrações com o estado remoto. Não aplicar migrações nem alterar dados de produção nesta fase.

## 14. Critério de conclusão

A funcionalidade só pode ser considerada concluída quando os testes 1–20 passarem em base de dados temporária, as exportações/Termos/Certificados forem coerentes e a reversão estiver demonstrada. Uma simples mudança de `S.ano`, uma vista de consulta ou uma edição apenas em IndexedDB não satisfazem esta especificação.
