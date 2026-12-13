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

A «Pauta Final» fornece o número de ordem na **coluna B**, com os dados dos alunos a começar na **linha 16**. O parser lê directamente a célula B de cada linha de aluno, preservando o valor original; células vazias permanecem vazias e nunca são preenchidas por sequência calculada. O número de processo é ignorado na origem. Um nome normalizado exacto pode ser sugerido como correspondência automática apenas quando é único entre os candidatos; nomes repetidos ou apenas semelhantes exigem revisão. Mesmo uma sugestão exacta só é gravada após confirmação explícita da Secretaria. O número de ordem é preservado como metadado da matrícula e não é usado como identificador permanente do aluno.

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

- Os seis ficheiros XLSM foram convertidos com MarkItDown antes da leitura estrutural. O texto convertido, nomes de alunos e valores de classificações não são publicados nos logs.
- A leitura da folha única «Pauta Final» identificou inicialmente **308 linhas candidatas**; os 308 nomes coincidiram com as respectivas células físicas originais. Foram encontrados **290 números de ordem** na coluna identificada pelo cabeçalho «Nº» e 18 células vazias (3 por ficheiro). Esses 18 casos estão a ser distinguidos entre alunos sem número de ordem e linhas de resumo; não é criada qualquer sequência artificial.
- O parser não tenta extrair número de processo da «Pauta Final». O número de ordem é preservado como metadado da matrícula e não é usado como identificador permanente do aluno.
- A auditoria detectou cabeçalhos de estatísticas e colunas auxiliares que podiam contaminar a extracção. O parser foi alterado para identificar, pela densidade dos rótulos, a linha de disciplinas e a linha dos tipos MT1/MT2/MT3/MFD da tabela oficial. A nova leitura estrutural está em execução.
- Em cinco modelos, o primeiro bloco T–W corresponde à disciplina **Física** e o segundo bloco AV–AY corresponde à disciplina **Educação Física**. São disciplinas distintas, não duplicações. O parser atribui códigos curriculares diferentes (`fisica` e `educacao_fisica`), importa ambas separadamente e não compara, consolida ou abre conflitos entre os dois blocos. Educação Física continua excluída dos critérios EJA, sem excluir Física.
- A auditoria passou a comparar cada classificação extraída com o valor/fórmula da célula física original e a identificar cabeçalhos duplicados, colunas ocultas e proporção de fórmulas, sem imprimir notas nem dados pessoais. Células mescladas são resolvidas apenas no cabeçalho; nunca são propagadas para linhas de alunos, evitando criar notas em células fisicamente vazias.
- As classificações repetidas idênticas são consolidadas. Valores divergentes bloqueiam a confirmação até aceitação explícita da primeira ocorrência ou rejeição da linha.
- O parser de Excel foi actualizado de SheetJS 0.18.5 para **0.20.3**, versão distribuída pelo CDN oficial, porque a versão antiga apresentava vulnerabilidades conhecidas ao ler ficheiros preparados. O CI confirma a versão instalada e a auditoria automática do npm.
- Os testes automatizados, a análise sintáctica SQL, as invariantes RLS e a nova extracção estrutural ainda têm de ficar verdes no último commit para se considerar esta auditoria concluída. A validação estática não substitui execução numa base Supabase real nem testes ponta a ponta no navegador.
- Os modelos de 9.ª Classe e 2.º Ano EJA não fazem parte dos seis ficheiros auditados e continuam pendentes.
- As migrações não foram aplicadas numa base de desenvolvimento nem em produção. A `main` e o deploy de produção no Netlify permanecem sem alterações.

**Limite actual:** a identificação dos nomes e dos números de ordem está estruturalmente confirmada, mas a contagem final de classificações, a resolução dos blocos duplicados de Educação Física, a validação das 18 linhas sem ordem e a execução final do CI continuam pendentes.
## 11. Próxima etapa técnica
1. Fechar a nova auditoria estrutural dos seis XLSM, confirmando as linhas de cabeçalho, as colunas duplicadas de Educação Física e a comparação de cada classificação com a sua célula original.
2. Classificar as 18 linhas sem número de ordem como alunos sem ordem ou linhas não pertencentes à lista de alunos; manter vazio quando a fonte não tiver ordem.
3. Comparar os valores oficiais MT1, MT2, MT3 e MFD com os valores extraídos, resolvendo os conflitos de colunas duplicadas sem inferir qual é a correcta.
4. Incluir e auditar modelos reais de 9.ª Classe e 2.º Ano EJA, caso sejam necessários para o fluxo final.
5. Após a preparação do ambiente de desenvolvimento pelo responsável do projecto, aplicar as migrações numa base Supabase isolada e testar RLS, permissões, importação, duplicados, rollback e consulta.
6. Executar testes ponta a ponta no navegador: importar os seis ficheiros, rever correspondências, confirmar, consultar o histórico, verificar Termos e Certificados e comparar os modelos DOCX oficiais sem alterações de layout.

**Critério de saída:** extracção exacta e comprovada de todas as classificações, número de ordem validado ou explicitamente vazio, migrações testadas em desenvolvimento, fluxos completos aprovados e documentos oficiais preservados.