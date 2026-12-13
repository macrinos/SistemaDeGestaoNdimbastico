# FASE 2 — Arquitectura do Histórico Escolar Central

**Branch:** `feat/historico-escolar-central`  
**Estado:** FASE 3 implementada na branch `feat/historico-escolar-central`; auditoria estrutural dos seis modelos e validações automatizadas concluídas. Falta executar as migrações numa base Supabase de desenvolvimento e realizar os testes ponta a ponta.  
**Regra de publicação:** não alterar `main`, não publicar no Netlify e não executar migrações na base de dados de produção nesta fase.

## 1. Objectivo

Criar uma fonte central e auditável para classificações de anos lectivos anteriores, consultada pelos Termos de Frequência e Certificados. O histórico não substitui nem altera as notas operacionais do ano lectivo corrente.

A identidade do aluno é permanente. Matrículas, repetições e notas pertencem a ocorrências escolares distintas.

## 2. Modelo conceptual

```text
academic_history_students
  ├── academic_history_student_links ── aluno actual (colecção alunos)
  └── academic_history_enrollments (uma linha por percurso anual/classe)
        └── academic_history_grades (notas por disciplina/tipo/período)

academic_history_imports
  └── academic_history_import_rows
        ├── correspondência pendente/candidata
        └── correspondência confirmada → academic_history_students

academic_history_curricula
  └── academic_history_curriculum_disciplines

academic_history_audit_log (registo append-only)
```

### Tabelas

| Tabela | Responsabilidade |
|---|---|
| `academic_history_students` | Identidade histórica canónica; número de processo (quando obtido de outra fonte autorizada), nome, nascimento e dados de identificação |
| `academic_history_student_links` | Liga uma identidade histórica ao ID do aluno na colecção operacional `alunos`, por ano lectivo |
| `academic_history_imports` | Ficheiro de origem, SHA-256, ano/classe/turma, estado e contadores da importação |
| `academic_history_import_rows` | Linha extraída do Excel, dados originais, estado de correspondência e decisão do revisor |
| `academic_history_enrollments` | Matrícula/ocorrência escolar por aluno, ano lectivo, classe, turma, turno, tentativa e versão curricular exacta (`curriculum_id`) |
| `academic_history_grades` | Classificações com disciplina, tipo de nota, variante linguística e localização exacta da origem |
| `academic_history_curricula` | Versão curricular aplicável a cada percurso/classe |
| `academic_history_curriculum_disciplines` | Disciplinas, aliases, ordem e participação na média, resultado e certificado |
| `academic_history_audit_log` | Registo de decisões e alterações, apenas com inserção/leitura pelo administrador |

## 3. Regras de identidade e correspondência

A normalização da aplicação deve:
- remover espaços duplicados e espaços nas extremidades;
- comparar sem distinção entre maiúsculas/minúsculas;
- normalizar acentos e pontuação para pesquisa;
- preservar sempre os valores originais da fonte para auditoria.

### Correspondência e confirmação de identidade

A «Pauta Final» fornece o número de ordem, não o número de processo. O parser ignora totalmente o número de processo na origem. Um nome normalizado exacto pode ser sugerido como correspondência automática apenas quando é único entre os candidatos; nomes repetidos ou apenas semelhantes exigem revisão. Mesmo uma sugestão exacta só é gravada após confirmação explícita da Secretaria. O número de ordem é preservado como metadado da matrícula e não é usado como identificador permanente do aluno.

### Correspondência que exige confirmação manual

- nome exacto repetido em mais de uma identidade histórica ou aluno actual;
- nome semelhante, mas não exactamente igual;
- duas ou mais identidades candidatas;
- nome incompleto ou ausente;
- número de ordem repetido ou inconsistente dentro da mesma pauta.

**Não associar automaticamente por nome semelhante.** O revisor confirma uma identidade existente, cria uma nova identidade ou rejeita a linha. A decisão e o responsável ficam registados.

## 4. Repetições, duplicados e reconciliação

- Cada ano lectivo/classe gera uma matrícula histórica própria.
- Repetir a mesma classe noutro ano lectivo cria outra matrícula, sem actualizar ou apagar a anterior.
- Uma linha repetida dentro do mesmo ficheiro é identificada pela chave de origem (importação + folha + linha).
- Duas importações do mesmo ficheiro são detectáveis pelo SHA-256.
- O mesmo aluno/classe/ano em ficheiros diferentes gera um alerta de possível duplicado; a gravação transaccional bloqueia a repetição até a linha duplicada ser rejeitada/marcada como duplicada. Não se fundem notas automaticamente.
- Correcções posteriores devem manter a nota original e produzir um evento de auditoria com valor anterior, valor novo, autor e motivo.

## 5. Proveniência das classificações

Cada nota deve conservar:
- matrícula histórica a que pertence;
- código e designação da disciplina;
- variante da língua estrangeira, quando aplicável;
- tipo de nota (MT1, MT2, MT3, MFD, NE, MFED, REC, FINAL ou OTHER);
- período/avaliação;
- valor numérico e valor textual original;
- fórmula original, quando exista;
- nome do ficheiro, folha, linha e célula de origem;
- utilizador e data de registo.

Valor vazio não é zero. Disciplina não aplicável não é negativa. Notas de Educação Física importadas para EJA podem ser conservadas como dado técnico, mas não participam nos critérios de resultado, média ou certificado EJA.

## 6. Currículos iniciais registados

A migração prepara cinco versões curriculares:
- Ensino Geral — 7.ª Classe;
- Ensino Geral — 8.ª Classe;
- Ensino Geral — 9.ª Classe sem Empreendedorismo;
- EJA — 1.º Ano;
- EJA — 2.º Ano.

O catálogo separa a disciplina canónica da sua designação no Excel. A língua estrangeira é uma única posição curricular, com variante Francês ou Inglês determinada pela matrícula. Nunca escolher automaticamente a nota mais alta.

### Regras fechadas

**Ensino Geral — 9.ª Classe:** 12 disciplinas aplicáveis. A linha de Empreendedorismo do certificado do modelo “Sem Empreend.” mantém traços. Francês e Inglês são alternativas, não duas disciplinas simultâneas.

**EJA — 1.º e 2.º Ano:** 11 disciplinas aplicáveis. Educação Física não conta para média, aprovação, reprovação, recurso ou certificado. A linha de língua não frequentada apresenta traços. A linha do certificado “Educação Laboral e Empreendedorismo” é tratada como uma linha curricular combinada até existir confirmação de uma separação oficial.

Os currículos ficam versionados para que alterações futuras não modifiquem retroactivamente os resultados antigos.

## 7. Integração com os documentos

| Documento | Origem das classificações |
|---|---|
| Termo de Frequência da 8.ª Classe | Histórico da 7.ª Classe + dados do percurso da 8.ª, conforme os campos do modelo |
| Termo de Frequência do 2.º Ano EJA | Histórico do 1.º Ano EJA + dados do percurso do 2.º Ano |
| Termo de Frequência da 9.ª Classe | Histórico da 7.ª e 8.ª + dados do percurso da 9.ª |
| Certificado da 9.ª Classe | MFD final da 7.ª, 8.ª e 9.ª; língua efectivamente frequentada |
| Certificado do 2.º Ano EJA | MFD final do 1.º e 2.º Ano; 11 disciplinas curriculares |

Os documentos devem consultar uma API de leitura do histórico, não procurar directamente em ficheiros Excel nem ler a tabela de importações. A integração só pode preencher um documento quando existir exactamente uma matrícula validada para cada classe/ano necessário. Ausência ou ambiguidade deve bloquear o preenchimento silenciosamente incorrecto e apresentar uma indicação clara para revisão.

O modelo DOCX oficial continua a ser a fonte do layout: preencher os campos variáveis no documento original, sem reconstruir a tabela ou alterar estilos.

## 8. Segurança

- RLS activa em todas as tabelas.
- A Administração e os perfis `chefe_secretaria`, `secretario_administrativo` e `secretario_pedagogico` podem operar o Histórico Escolar através de `private.can_manage_academic_history()`.
- `anon` não recebe privilégios.
- O histórico não é exposto a professores nem a utilizadores comuns até serem definidos âmbitos e autorizações específicos.
- A interface actual lê o XLSM no navegador e conserva nome, SHA-256, tamanho, folha, linha e célula de origem; não envia nem armazena o binário original. `storage_path` fica vazio nesta versão. Se for activado arquivo do original, deverá ser num bucket privado, sem URL pública.
- Não guardar palavras-passe, credenciais VBA ou dados de autenticação provenientes dos livros Excel.
- O histórico e os ficheiros de alunos não devem ser publicados num repositório público.

## 9. Relação com o sistema actual

O sistema actual usa as colecções operacionais `alunos` e `notas`, com registos `id + data JSONB`, e o `DataManager` carrega os dados do ano lectivo activo. O histórico central é aditivo e separado: não altera o formato operacional nem muda a chave actual das notas.

A tabela `academic_history_student_links` liga o ID da colecção `alunos` à identidade histórica, por ano lectivo. A futura interface “Consultar Histórico Escolar” usa essa ligação para apresentar todas as classes, anos, tentativas, classificações e situações.



## 10. FASE 3 — Implementação na branch

### 10.1 Leitura XLSM
- A página carrega SheetJS Community Edition 0.18.5 (cdnjs) antes do parser; para operação totalmente offline, a biblioteca deve ser vendorizada no repositório.
- A interface aceita ficheiros XLSM/XLSX/XLS em lote.
- O leitor usa SheetJS no navegador, lê valores em cache e fórmulas e não executa VBA.
- Classe, ano lectivo, turma e turno são inferidos do nome do ficheiro; existem valores por defeito quando o nome não é suficiente.
- O parser exige uma única folha «Pauta Final». Só dessa folha importa MT1, MT2, MT3 e MFD. «Mini-Pauta», «Pauta Geral», Termos, Certificados e restantes folhas nunca são fontes de classificações.
- Cada classificação conserva tipo, disciplina, variante linguística, valor, fórmula e coordenada de origem.
- O binário original não é enviado nem armazenado no servidor nesta versão.

### 10.2 Revisão e identidade
- O ecrã “Histórico Escolar” permite abrir importações e rever cada linha.
- Mostra candidatos históricos, alunos actuais e pesquisa manual na lista actual. Nomes exactos e únicos podem ser pré-seleccionados como sugestão, mas a Secretaria tem sempre de confirmar explicitamente a associação.
- A «Pauta Final» não fornece número de processo e o parser não o tenta extrair nem utiliza na correspondência. O número de ordem é guardado apenas quando o cabeçalho da coluna o identifica; não é usado para identificar o aluno entre anos lectivos. A associação por nome exacto e único é apenas uma sugestão pré-seleccionada e exige confirmação explícita; nomes repetidos ou semelhantes exigem escolha manual.
- O revisor pode associar a uma identidade existente, criar identidade nova, rejeitar ou marcar como duplicado.
- Duplicados já existentes para a mesma identidade/classe/ano são apresentados antes da confirmação.

### 10.3 Gravação e consulta
- A matrícula histórica conserva número de ordem, classe, ano lectivo, turma, turno/período e tentativa. O número de ordem só é preenchido quando é lido de uma coluna identificada no cabeçalho da «Pauta Final»; se não for possível identificá-lo, fica vazio. Nunca é derivado pela sequência das linhas.
- A gravação definitiva é executada por commit_academic_history_import, numa única transacção PostgreSQL.
- A função bloqueia a importação e as linhas durante a confirmação, valida que todas têm decisão, cria identidade/matrícula/classificações, regista auditoria e marca a importação como concluída.
- Se qualquer linha falhar ou existir matrícula repetida para a mesma identidade/classe/ano, toda a transacção é revertida.
- A ficha do aluno, acessível pela Lista dos Alunos, recebe o botão “Consultar Histórico Escolar” para Administração e Secretaria, com matrículas, tentativas, classificações e proveniência. A navegação da Secretaria inclui a entrada “Histórico Escolar” e permite importar vários ficheiros Excel.
- Os Termos de Frequência consultam o histórico central ligado ao ID actual; as colunas históricas são só de leitura.
- A rotina de Certificados consulta o histórico central para as classes anteriores, mantendo o modelo DOCX oficial. A língua estrangeira é consolidada numa única posição segundo a variante registada na matrícula histórica; se a variante não estiver identificada, não é inferida a partir da matrícula actual. Educação Física é excluída dos critérios EJA.

### 10.4 Migrações e RPCs
- 20261213200000_academic_history_core.sql: tabelas, currículos, índices, RLS e privilégios.
- 20261213213000_academic_history_workflows.sql: RPCs de criação/preparação de importação, pesquisa, revisão, verificação de duplicados, commit transaccional e consulta.
- As RPCs são SECURITY INVOKER, exigem sessão autenticada e validam `private.can_manage_academic_history()`; a função de autorização consulta os perfis efectivos na tabela `profiles`. Não existe service_role no navegador.

### 10.5 Validação automatizada
O workflow valida sintaxe JavaScript, testes de correspondência e parser, conversão dos seis XLSM com MarkItDown e auditoria estrutural que não imprime nomes, números de processo ou classificações. O parser PostgreSQL valida as duas migrações e invariantes de segurança.

### 10.6 Estado observado da validação dos modelos

- Os seis ficheiros XLSM foram convertidos com MarkItDown sem publicar o conteúdo convertido nem dados pessoais nos logs.
- Os seis ficheiros foram lidos exclusivamente pela folha «Pauta Final». Após excluir cabeçalhos e indicadores estatísticos que inicialmente estavam a ser confundidos com nomes, a validação estrutural identificou **308 linhas de alunos**. Os 308 nomes extraídos coincidem com as respectivas células físicas originais (308/308).
- Foram lidos **290 números de ordem** directamente das células da coluna identificada pelo cabeçalho «Nº». Em **18 linhas** a célula de ordem está fisicamente vazia (3 por ficheiro); esses campos ficam vazios. Não é gerada qualquer sequência artificial. A auditoria confirma também que o parser extrai **zero números de processo**.
- As 18 células de ordem vazias que exigem conferência nos modelos são: 1.º Ano EJA 2024/2025 — B70, B72, B74; 1.º Ano EJA 2025/2026 — B98, B100, B102; 7.ª Classe 2024/2025 — B70, B72, B74; 7.ª Classe 2025/2026 — B75, B77, B79; 8.ª Classe Manhã 2025/2026 — B75, B77, B79; 8.ª Classe Tarde 2024/2025 — B74, B76, B78.
- Foram reconhecidas **14 447 células de classificação**: MT1 = 3 575, MT2 = 3 606, MT3 = 3 832 e MFD = 3 434. Todas as seis pautas têm os quatro tipos de classificação. A auditoria não detectou colisões de número de ordem, duplicações sinalizadas pelo parser nem avisos de metadados.
- A auditoria estrutural não imprime nomes nem valores de notas. Confirma a localização, a quantidade e o tipo das classificações, mas **não equivale a uma comparação manual de cada nota com o resultado esperado no Excel**.
- A suite automatizada passou com **20 testes e 0 falhas**. As duas migrações passaram a análise sintáctica PostgreSQL: 66 instruções SQL, 9 tabelas e 10 RPCs; passaram igualmente as verificações estáticas de RLS, permissões, unicidade, bloqueio de alterações após revisão e controlo transaccional.
- O workflow também validou a sintaxe dos módulos JavaScript, o motor de pautas XLSM existente e os cinco mapas de integração. Os resultados são de CI/validação estática, não de execução numa base Supabase real.
- Os modelos de 9.ª Classe e 2.º Ano EJA não fazem parte destes seis ficheiros e, por isso, ainda não foram auditados com dados reais.
- As migrações continuam por aplicar numa base de desenvolvimento. Não houve alteração da `main`, migração para produção nem publicação de produção no Netlify.

**Limite de validação:** a leitura estrutural dos seis modelos está validada, mas ainda falta conferir as 18 células de ordem vazias, comparar as classificações com os valores oficiais, executar as migrações numa base Supabase de desenvolvimento e testar os fluxos completos no navegador.
## 11. Próxima etapa técnica
1. Conferir manualmente as 18 células de número de ordem vazias, identificadas na secção 10.6, e decidir se são alunos sem ordem ou se os modelos têm dados em falta.
2. Comparar as 14 447 classificações extraídas com os valores oficiais das seis folhas «Pauta Final», incluindo MT1, MT2, MT3 e MFD por aluno/disciplina.
3. Quando o responsável pelo ambiente de desenvolvimento o preparar, aplicar as duas migrações numa base Supabase de desenvolvimento e testar RLS, permissões, importação, duplicados, rollback e consulta.
4. Executar testes ponta a ponta no navegador: importar os seis ficheiros, rever correspondências, confirmar, consultar o histórico, verificar Termos e Certificados e garantir que os modelos DOCX oficiais não sofrem alterações de layout.
5. Incluir e auditar modelos reais de 9.ª Classe e 2.º Ano EJA, caso sejam necessários para o fluxo final.

**Critério de saída:** valores de todas as classificações comparados com as fontes, ordens em falta resolvidas ou explicitamente mantidas vazias, migrações executadas em ambiente de desenvolvimento, fluxos completos testados e documentos oficiais comparados com os resultados esperados.