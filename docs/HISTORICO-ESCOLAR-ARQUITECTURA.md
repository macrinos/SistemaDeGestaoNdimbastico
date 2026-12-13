# FASE 2 — Arquitectura do Histórico Escolar Central

**Branch:** `feat/historico-escolar-central`  
**Estado:** modelo de dados e contrato de integração preparados; migração versionada ainda não aplicada; importação e interface ainda não implementadas.  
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
| `academic_history_students` | Identidade histórica canónica; número de processo normalizado, nome, nascimento e dados de identificação |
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

### Correspondência automática permitida

Apenas quando **número de processo normalizado e nome normalizado coincidem exactamente** com uma identidade histórica existente. Mesmo neste caso, a aplicação deve verificar se há mais do que um candidato.

### Correspondência que exige confirmação manual

- número de processo igual, mas nome diferente;
- nome igual, mas número de processo diferente ou ausente;
- semelhança aproximada de nomes;
- duas ou mais identidades candidatas;
- aluno com mudança de número de processo;
- registo sem número de processo.

**Não associar automaticamente por nome semelhante.** O revisor confirma uma identidade existente, cria uma nova identidade ou rejeita a linha. A decisão e o responsável ficam registados.

## 4. Repetições, duplicados e reconciliação

- Cada ano lectivo/classe gera uma matrícula histórica própria.
- Repetir a mesma classe noutro ano lectivo cria outra matrícula, sem actualizar ou apagar a anterior.
- Uma linha repetida dentro do mesmo ficheiro é identificada pela chave de origem (importação + folha + linha).
- Duas importações do mesmo ficheiro são detectáveis pelo SHA-256.
- O mesmo aluno/classe/ano em ficheiros diferentes gera um alerta de possível duplicado; não se fundem notas automaticamente.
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
- Nesta primeira fase, apenas `private.is_admin()` autoriza acesso.
- `anon` não recebe privilégios.
- O histórico não é exposto a professores nem a utilizadores comuns até serem definidos âmbitos e autorizações específicos.
- Ficheiros originais devem ficar num bucket privado; `storage_path` guarda apenas o caminho, nunca uma URL pública.
- Não guardar palavras-passe, credenciais VBA ou dados de autenticação provenientes dos livros Excel.
- O histórico e os ficheiros de alunos não devem ser publicados num repositório público.

## 9. Relação com o sistema actual

O sistema actual usa as colecções operacionais `alunos` e `notas`, com registos `id + data JSONB`, e o `DataManager` carrega os dados do ano lectivo activo. O histórico central é aditivo e separado: não altera o formato operacional nem muda a chave actual das notas.

A tabela `academic_history_student_links` liga o ID da colecção `alunos` à identidade histórica, por ano lectivo. A futura interface “Consultar Histórico Escolar” usa essa ligação para apresentar todas as classes, anos, tentativas, classificações e situações.

## 10. Fases seguintes

1. Validar a migração por parser SQL e revisão de constraints/RLS.
2. Aplicar a migração apenas depois de revisão e autorização explícita.
3. Criar o serviço de importação XLSM: extrair lista de alunos, folhas de notas, disciplinas e metadados, mantendo a origem por célula.
4. Criar ecrã de revisão de correspondências e duplicados.
5. Implementar commit transaccional da importação validada.
6. Criar API de consulta e painel “Consultar Histórico Escolar”.
7. Integrar Termos e Certificados, com testes de regressão dos modelos DOCX oficiais.

**Critério de saída da FASE 2:** esquema versionado, currículos iniciais registados, regras de correspondência/repetição/proveniência documentadas e validação SQL concluída. Não inclui importação real de alunos nem alteração de documentos oficiais.
