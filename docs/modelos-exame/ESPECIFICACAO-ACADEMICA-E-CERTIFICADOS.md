# Especificação académica e de certificados — modelos oficiais

**Estado:** especificação académica fechada após confirmação expressa da política EJA para Educação Física; a selecção da língua estrangeira continua definida por matrícula/currículo.  
**Âmbito:** modelos XLSM e DOCX em `docs/modelos-exame/`.  
**Regra de segurança:** os XLSM são referências de leitura; as macros não são executadas no navegador. Esta especificação descreve o comportamento encontrado, não certifica por si só a validade legal de regras que não estejam expressas nos modelos.

## 1. Modelos analisados

| Modelo | Folhas / estrutura relevante | Resultado da inspecção |
|---|---|---|
| `9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm` | 19 folhas; Mini-Pautas, MT1/MT2/MT3, MFD, Pauta Final, Pauta - Recurso, Termos de Frequência | 12 disciplinas activas no cálculo final; duas línguas alternativas; Empreendedorismo não integrado no modelo “Sem Empreend.” |
| `2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm` | 18 folhas; Mini-Pautas, MT1/MT2/MT3, MFD, Pauta Final, Pauta - Recurso, Termos de Frequência | 11 disciplinas no percurso EJA após decisão normativa; o modelo Excel tem 12 blocos na Pauta Final, mas Educação Física é excluída no sistema Web; duas línguas alternativas |
| `MODELOS DE CERTIFICADOS - 9ª Classe - SEM EMPREEND..docx` | A4 vertical; 1 tabela, 16 linhas × 5 colunas | Notas da 7.ª, 8.ª e 9.ª; linhas distintas para Francês e Inglês; Empreendedorismo com traços |
| `MODELOS DE CERTIFICADOS - EJA - Cópia.docx` | A4 vertical; 1 tabela, 14 linhas × 5 colunas | Notas do 1.º e 2.º Ano; linhas distintas para Francês e Inglês; Educação Laboral e Empreendedorismo numa única linha |

## 2. Regras de cálculo comuns encontradas

### 2.1 Avaliações e MFD

Nas Mini-Pautas dos dois modelos:

1. MT1 = média das duas provas da primeira avaliação, arredondada a inteiro.
2. MT2 = média das duas provas da segunda avaliação, arredondada a inteiro.
3. MT3 = nota da terceira avaliação, arredondada a inteiro.
4. MFD = média de MT1, MT2 e MT3, arredondada a inteiro.

A pauta final apresenta os campos MFD, NE/MEC, MFED, Recurso e Nota. A nota final é calculada com ponderação de 60% para MFD e 40% para NE/MEC, com arredondamento a inteiro, quando existe nota de exame/MEC. Na ausência desta, a folha usa a MFD como valor de fallback em determinadas fórmulas da Pauta Final.

**Implementação Web:** reproduzir os arredondamentos explícitos das fórmulas: MT1/MT2 e MFD a inteiro; MFED = `ROUND(0,6 × MFD + 0,4 × NE, 0)`. Se MFD e NE estiverem ambas vazias, MFED permanece vazia; se apenas uma existir, a parcela em falta vale zero no cálculo. A gravação continua a distinguir campo vazio de nota zero.

### 2.2 Aprovação, reprovação e recurso

As duas pastas VBA contêm a mesma lógica em `RESULTADOFINAL` e `RESULTADORECURSO`. A Pauta Final conta as notas de 12 blocos:

- **Negativa inferior a 6:** cada disciplina com nota inferior a 6 conta como negativa directa; uma nota vazia também é contada.
- **Negativa para recurso:** nota inferior a 9,5; uma nota vazia também é contada.
- **Disciplinas nucleares:** Língua Portuguesa e Matemática (cabeçalhos identificados como `L.PORT.` e `MAT.`).
- **Disciplinas não nucleares:** os outros 10 blocos da Pauta Final.
- **Total de negativas:** soma das negativas nucleares e não nucleares.

Ordem da função `RESULTADOFINAL`:

1. Zero negativas → APROVADO / APROVADA / APROVADO(A), conforme o género.
2. Pelo menos uma nota inferior a 6 (ou em falta, conforme os contadores) → REPROVADO.
3. Mais de uma negativa nuclear → REPROVADO.
4. Entre 1 e 3 negativas, sem as condições de reprovação anteriores, e quando a cadeia de disciplinas não é exactamente “Trimestre” → RECURSO à [disciplinas].
5. Nos restantes casos → REPROVADO.

Após recurso, `RESULTADORECURSO` aprova apenas quando o contador de negativas passa a zero; caso contrário reprova.

A Pauta Final permite ainda uma situação/observação explícita substituir o resultado calculado, convertendo-a para maiúsculas.

**Implicação para o sistema:** diferenciar nota inexistente, disciplina não aplicável e nota efectivamente negativa. O Excel conta vazios como negativos; uma disciplina não aplicável (por exemplo, a língua não frequentada) não deve ser tratada como nota vazia de uma disciplina activa. Deve ser excluída do universo de disciplinas do aluno, e não receber zero.

## 3. Especificação da 9.ª Classe

### 3.1 Disciplinas e cálculo da média geral

A folha `9ª Classe (Sem Empreend.)` tem 12 disciplinas activas no cálculo geral:

1. Língua Portuguesa
2. Língua Estrangeira (Francês **ou** Inglês)
3. Matemática
4. Biologia
5. Física
6. Química
7. Geografia
8. História
9. Educação Física
10. Educação Moral e Cívica
11. Educação Visual e Plástica
12. Educação Laboral

A fórmula da média geral usa 12 parcelas: `P + CJ + AE + AJ + AO + AT + AY + BD + BI + BN + BS + BX`, divididas por 12 e arredondadas. A célula `CJ` escolhe o maior valor entre as médias de Francês e Inglês (`U` e `Z`).

**Risco identificado:** a escolha do maior valor entre Francês e Inglês não é uma forma segura de identificar a língua efectivamente frequentada. No sistema Web, a língua deve ser determinada pela matrícula/disciplinas da turma/aluno. A nota da língua não frequentada deve ficar como “não aplicável” e ser impressa com traços no certificado. Não se deve escolher automaticamente a nota mais alta se ambas tiverem valores.

### 3.2 Certificado da 9.ª Classe — correspondência

A tabela DOCX tem 5 colunas: Disciplina, 7.ª Classe, 8.ª Classe, 9.ª Classe e Média Final por extenso.

| Linha do DOCX | Origem no histórico académico | Regra |
|---|---|---|
| Língua Portuguesa | MFD final da 7.ª, 8.ª e 9.ª | Mostrar os três valores e a média final da disciplina por extenso |
| Língua Francesa | Histórico de Francês | Preencher apenas se for a língua frequentada; caso contrário “--” |
| Língua Inglesa | Histórico de Inglês | Preencher apenas se for a língua frequentada; caso contrário “--” |
| Matemática | Histórico de Matemática | Três classes e média final por extenso |
| Biologia | Histórico de Biologia | Idem |
| Física | Histórico de Física | Idem |
| Química | Histórico de Química | Idem |
| Geografia | Histórico de Geografia | Idem |
| História | Histórico de História | Idem |
| Educação Física | Histórico de Educação Física | Idem |
| Educação Moral e Cívica | Histórico de EMC | Idem |
| Educação Visual e Plástica | Histórico de EVP | Idem |
| Educação Laboral | Histórico de Educação Laboral | Idem |
| Empreendedorismo | Não existe no modelo Excel “Sem Empreend.” | Manter “--” enquanto esta variante do currículo não o contempla |
| Média Geral | Média geral final calculada pelo motor | Uma única média geral por extenso na célula final; não repetir valores de média por classe nas células que o modelo usa apenas como rótulos |

A tabela contém 14 linhas de disciplinas, mas, num percurso sem Empreendedorismo e com uma única língua, apenas 12 disciplinas têm classificação aplicável. A linha da língua não frequentada e a de Empreendedorismo devem apresentar traços, não zero.

## 4. Especificação EJA — divergências encontradas

### 4.1 Disciplinas do percurso EJA

A folha `2º Ano (EJA)` tem campos para Português, Francês, Inglês, Matemática, Biologia, Física, Química, Geografia, História, EMC, EVP e Educação Laboral, além de campos opcionais duplicados para línguas. A fórmula de média geral `BR` divide por 11 e contém 11 parcelas:

`O + AA + AE + AI + AM + AQ + W + AY + BC + BG + AU`

Estas parcelas correspondem a Português, Inglês, Matemática, Biologia, Física, Química, Geografia, História, EMC, EVP e Educação Laboral. A célula `BQ` calcula separadamente a língua estrangeira escolhendo o maior valor entre Francês (`S`) e Inglês (`W`):

`=ROUND(IF(OR(S2>W2,S2=W2),S2,W2),0)`

**Inconsistência concreta:** a média geral `BR` usa directamente `W` (Inglês) em vez de `BQ` (Língua Estrangeira seleccionada). Assim, quando a língua efectivamente frequentada é Francês, a média geral pode usar a nota errada. O motor Web não deve reproduzir este erro: deve usar a língua seleccionada na matrícula e a respectiva classificação.

### 4.2 Educação Física: divergência entre folhas e certificado

Foram encontradas três representações incompatíveis:

- A média geral `BR` divide por 11 e não inclui Educação Física. Esta exclusão fica confirmada como regra normativa do sistema Web.
- A macro `TransferirNotas_TermosParaPauta` também exclui Educação Física e transfere 11 disciplinas.
- A macro `PreencherNotasNosTermos` e a Pauta Final trabalham com 12 blocos, incluindo Educação Física.
- Os contadores de negativas da Pauta Final incluem os 12 blocos, incluindo Educação Física.
- O certificado EJA não tem linha de Educação Física; tem uma linha “Educação Laboral e Empreendedorismo”.

O ficheiro Excel apresenta uma divergência interna: a média geral e o certificado excluem Educação Física, mas a Pauta Final e uma rotina VBA incluem-na nos contadores de negativas.

**Decisão normativa confirmada pelo responsável do sistema:** Educação Física **não conta** para aprovação, reprovação ou recurso no EJA. Deve ser excluída integralmente dos critérios de resultado, da média geral e do certificado. Assim, o universo de disciplinas avaliáveis do EJA é de **11 disciplinas**, incluindo apenas a língua estrangeira efectivamente frequentada (Francês ou Inglês).

**Regra de implementação:** qualquer nota ou bloco de Educação Física eventualmente existente nos dados importados pode ser conservado como dado histórico/técnico, mas não pode alterar o resultado, o número de negativas, a elegibilidade para recurso ou a média geral. A ausência de nota de Educação Física nunca pode reprovar o aluno nem gerar negativa. A disciplina não deve surgir no certificado EJA. Esta regra substitui, para o sistema Web, o comportamento divergente dos contadores da Pauta Final e da macro `PreencherNotasNosTermos`.

### 4.3 Certificado EJA — correspondência

A tabela DOCX tem 5 colunas físicas: Disciplina, 1.º Ano, 2.º Ano, uma coluna intermédia vazia/estrutural e Média Final por extenso.

| Linha do DOCX | Origem | Regra |
|---|---|---|
| Língua Portuguesa | MFD do 1.º e 2.º Ano | Mostrar ambas as classificações e média final por extenso |
| Língua Francesa | Histórico de Francês | Preencher apenas se for a língua frequentada; caso contrário “-” |
| Língua Inglesa | Histórico de Inglês | Preencher apenas se for a língua frequentada; caso contrário “-” |
| Matemática | Histórico de Matemática | Dois anos e média por extenso |
| Biologia | Histórico de Biologia | Idem |
| Física | Histórico de Física | Idem |
| Química | Histórico de Química | Idem |
| Geografia | Histórico de Geografia | Idem |
| História | Histórico de História | Idem |
| Educação Moral e Cívica | Histórico de EMC | Idem |
| Educação Visual e Plástica | Histórico de EVP | Idem |
| Educação Laboral e Empreendedorismo | Histórico da disciplina combinada | Idem; confirmar designação curricular oficial aplicável ao aluno |
| Média Geral | Média geral EJA validada | Mostrar uma única média geral por extenso na última célula |

A tabela do certificado EJA não contém Educação Física. A linha da língua não frequentada não é uma disciplina negativa: deve apresentar traços. A coluna intermédia vazia faz parte da estrutura visual do DOCX e deve ser preservada.

**Implementação Web:** a média geral EJA usa 11 parcelas curriculares fixas, com a língua efectivamente frequentada como uma única parcela. Educação Física é excluída mesmo que existam registos importados. O certificado DOCX é gerado sobre o ficheiro original, preenchendo apenas o XML do documento e preservando os restantes componentes do pacote Word.

## 5. Campos variáveis dos certificados

### 5.1 Dados pessoais do aluno

- Nome completo.
- Nome do pai e da mãe.
- Data de nascimento.
- Naturalidade.
- Município e província de naturalidade.
- Tipo e número do documento de identificação.
- Arquivo/serviço emissor do documento.
- Data de emissão do documento.

### 5.2 Dados académicos e de emissão

- Ano lectivo de conclusão.
- Classe/curso e modalidade (Ensino Geral ou Educação de Adultos).
- Classificações por classe/ano de cada disciplina.
- Média final por disciplina, em número e por extenso.
- Média geral, em número e por extenso.
- Número do certificado.
- Número do processo individual.
- Número do livro de registo.
- Nome do Director.
- Denominação oficial da escola/complexo, número e decreto de criação.
- Local e data de emissão.

Os valores de exemplo que já aparecem nos DOCX (nomes, BI, números, directores, datas e notas) são conteúdo demonstrativo e nunca devem ser tratados como valores fixos do sistema.

## 6. Regras para gerar os DOCX

1. Usar os dois DOCX originais como modelos distintos; não reconstruir os certificados em HTML.
2. Substituir apenas os dados variáveis, preservando estilos, imagens, cabeçalhos, rodapés, tabelas, margens, alinhamentos e dimensões.
3. Preservar a coluna estrutural vazia do certificado EJA.
4. Não escrever a classificação da língua escolhida nas duas linhas de línguas. Uma linha recebe os valores; a outra recebe traços.
5. No certificado da 9.ª Classe, Empreendedorismo fica com traços para a variante “Sem Empreend.”.
6. Não incluir Educação Física no certificado EJA enquanto o modelo oficial continuar sem essa linha.
7. Calcular médias e valores por extenso no motor académico central, não no módulo DOCX.
8. Emitir o DOCX preenchido como ficheiro editável. A impressão/PDF é uma acção separada.
9. Guardar o número do certificado, processo, livro e data de emissão no registo do aluno/certificado para evitar duplicações e permitir reemissão auditável.

## 7. Casos de teste obrigatórios

- Aluno com Francês e sem Inglês.
- Aluno com Inglês e sem Francês.
- Aluno com ambas as línguas registadas (não seleccionar automaticamente a maior nota; validar a disciplina oficial frequentada).
- Aluno com nota 5 numa disciplina.
- Aluno com nota 6.
- Aluno com nota 9.
- Aluno com nota 9,5 antes do arredondamento e nota 10 após arredondamento.
- Aluno com uma negativa nuclear.
- Aluno com duas negativas nucleares.
- Aluno com uma, três e quatro negativas totais.
- Nota em falta numa disciplina obrigatória.
- Disciplina não aplicável (língua não frequentada).
- Aluno em recurso aprovado e reprovado.
- Aluno transferido, desistente ou falecido com situação explícita.
- Média geral EJA calculada com Francês e com Inglês.
- EJA com notas de Educação Física diferentes (incluindo em falta), confirmando que o resultado, o número de negativas, a elegibilidade para recurso e a média geral permanecem rigorosamente iguais.
- Comparação dos DOCX preenchidos com os originais, verificando paginação, tabela, imagem e formatação.

## 8. Regras normativas fechadas e ponto de validação

1. **EJA — Educação Física:** decisão confirmada: não conta para aprovação, reprovação, recurso ou média geral e não aparece no certificado. O motor académico deve ignorar Educação Física em todos os contadores e cálculos do EJA, mesmo que existam valores importados ou blocos residuais na pauta.
2. **EJA — língua estrangeira:** a média geral deve usar a língua efectivamente frequentada (Francês ou Inglês), e não o campo Inglês fixo. A fórmula actual `BR` parece não usar o campo combinado `BQ`; esta divergência não deve ser reproduzida no sistema Web.
3. **Línguas em ambos os modelos:** a selecção deve vir do currículo/matrícula do aluno, nunca do maior valor entre Francês e Inglês. Os modelos usam a função “máximo” como aproximação, que não é fiável se ambas as notas estiverem preenchidas.

A política de Educação Física no EJA está fechada. A selecção da língua estrangeira também fica especificada: deve ser baseada na disciplina oficialmente frequentada pelo aluno. A fórmula Excel que escolhe o maior valor é apenas um comportamento legado, não uma regra a reproduzir.

## 9. Dados pessoais e identificação do aluno

1. **Fonte única:** o registo individual do aluno, editado através de **✏️ Editar Aluno** na lista de alunos, é a fonte oficial dos dados pessoais. Os termos de frequência, certificados e restantes documentos devem ler o registo actualizado do mesmo aluno; não devem manter cópias independentes desses dados.
2. **Persistência:** ao guardar a ficha, actualizar o registo local e a fila de sincronização, invalidar a cache de alunos e disponibilizar os novos dados aos módulos documentais. A edição deve funcionar também offline e sincronizar quando a ligação regressar.
3. **Divisão administrativa:** usar a divisão político-administrativa oficial em vigor, com 21 províncias e 326 municípios, conforme a Lei n.º 14/24, de 5 de Setembro. O município apresentado deve ser filtrado pela província seleccionada.
4. **Naturalidade:** preencher automaticamente com o município seleccionado e manter o campo sincronizado com esse valor.
5. **Local de emissão do BI:** apresentar uma lista suspensa de municípios, agrupados por província. Valores antigos que não constem da lista actual devem ser preservados como opções legadas até o utilizador os substituir.
6. **Encarregado:** preencher automaticamente com o nome do pai, quando existente; na ausência do nome do pai, utilizar o nome da mãe. O campo é derivado e não deve divergir dos nomes parentais.
7. **Compatibilidade:** não apagar nem reescrever silenciosamente valores pessoais antigos durante a actualização da aplicação. Quando um valor legado não existir na nova lista administrativa, mantê-lo visível como opção anterior até à correcção manual.

## 10. Fontes técnicas

- XLSM 9.ª Classe: SHA-256 `beaf27f52047a1b920dd9fffc3543d629fceb2841f563f797522744bed9e5365`.
- XLSM 2.º Ano EJA: SHA-256 `c6ccee0b4a20bd2705cab02241758453b32db0ff2d738823c5850666e7e4b354`.
- Inspecção DOCX executada por MarkItDown e leitura estrutural de tabelas/ secções; artefacto de execução GitHub Actions `49087586969`.
- Macros VBA extraídas estaticamente; não foram executadas. A ferramenta de extracção assinalou que a detecção de VBA stomping não é suportada para estes ficheiros em memória.
