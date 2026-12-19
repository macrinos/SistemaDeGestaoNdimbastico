# Mapas de integração — Pauta Geral (XLSM)

Esta pasta contém cinco mapas separados, um por modelo original. Foram construídos a partir do inventário estrutural read-only dos cinco XLSM e da leitura do modelo de dados já utilizado pelo sistema.

## Modelos

| Mapa | Modelo | Classe | Regime |
|---|---|---|---|
| `eja2-exame.json` | `2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm` | 2.º Ano EJA | Exame |
| `9a-exame.json` | `9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm` | 9.ª Classe | Exame |
| `eja1-transicao.json` | `Pauta_do_1º_Ano_-_EJA (4).xlsm` | 1.º Ano EJA | Transição |
| `7a-transicao.json` | `Pautas_da_7ª Classe - A.xlsm` | 7.ª Classe | Transição |
| `8a-transicao.json` | `Pautas_da_8ª Classe - A - Cópia.xlsm` | 8.ª Classe | Transição |

## Convenções de integração

- Origem dos alunos: registos da store `alunos`, filtrados por ano lectivo, classe e turma.
- Origem das notas: registos da store `notas`, indexados por aluno, disciplina e ano lectivo; campos trimestrais `mac1/npt1/mt1`, `mac2/npt2/mt2`, `mac3/npt3/mt3`, e, nos modelos de exame, `ne/rec`.
- Os campos calculados no XLSM não são dados de entrada. As colunas MT1/MT2/MT3, MFD, MFED e totais/resultados devem conservar as fórmulas do modelo.
- As 12 posições de disciplina são slots do modelo. A língua estrangeira ocupa o slot 2; não se cria um 13.º slot por causa de opções linguísticas individuais.
- A lista de alunos começa na linha 16; a mini-pauta começa na linha 15. As linhas de preparação do modelo não são um limite funcional: a expansão deve replicar estilos, fórmulas e configuração de impressão.
- A correspondência de professor deve ser validada por classe, turma e disciplina. Quando não houver correspondência inequívoca, o gerador deve pedir confirmação e não inventar um nome.
- A edição de XLSM não deve passar por uma regravação genérica que possa remover VBA, controlos, desenhos ou ligações. A estratégia de escrita tem de preservar o pacote original e verificar os hashes/partes VBA após a geração.

## Limites conhecidos nesta fase

Os mapas fixam os destinos e as regras que estão comprovados pelo inventário. Campos administrativos opcionais da ficha do aluno (encarregado, contacto, deficiência, observação e número de tentativas) só podem ser preenchidos quando existirem efectivamente no registo de origem. Os mapas não autorizam a preencher esses campos com valores inventados.

A construção destes mapas não altera os ficheiros XLSM originais nem implementa ainda o motor de escrita. A próxima etapa é ligar os mapas ao gerador, criar cópias de trabalho e executar testes de integridade e comparação visual/funcional dos cinco resultados.


## Estrutura exacta das notas

A chave usada pela aplicação é `alunoId + '__' + disciplinaNormalizada + '__' + anoLectivo` (com a barra do ano lectivo substituída por underscore). Os campos da store `notas` são:

- Trimestre 1: `mac1`, `npt1`, `mt1`.
- Trimestre 2: `mac2`, `npt2`, `mt2`.
- Trimestre 3: `mac3`, `npt3`, `mt3`.
- Exame/recurso: `ne`, `rec`.

Nos modelos de exame, o terceiro trimestre tem apenas MAC em `Mini-Pautas!I`; `Mini-Pautas!J` é MT3 calculada por fórmula. Não se deve escrever NPT3 nessa coluna. Nos modelos de transição, MAC3 e NPT3 ocupam I e J, e MT3 é calculada em K.

Nos modelos de exame, `ne` é escrito em `Mini-Pautas!L` e `rec` em `Mini-Pautas!N`. Na Pauta Final, o valor de recurso é colocado na coluna de entrada RECURSO de cada bloco; a coluna NOTA mantém a fórmula original que escolhe o recurso quando existe, ou MFED quando não existe.

## Geometria e expansão

Os cinco mapas guardam a dimensão real de cada folha e os 12 pontos de início dos blocos da Mini-Pauta. A expansão não pode consistir em acrescentar linhas apenas no fim da folha: deve inserir linhas dentro de cada bloco de disciplina, deslocar os blocos seguintes e actualizar as fórmulas que apontam para esses blocos. As linhas de separação, os estilos e as áreas de impressão têm de permanecer coerentes.

A sequência canónica de 12 disciplinas é a mesma ordem da função `discs(aluno)` no sistema. O segundo slot é sempre a língua estrangeira escolhida para a turma; a língua individual minoritária não cria um slot adicional.


## Folhas auxiliares MT1, MT2 e MT3

As três folhas trimestrais são resumos calculados. A primeira linha de alunos começa na linha 14; as disciplinas ocupam D:O e cada uma aponta para a coluna calculada da respectiva disciplina na Mini-Pauta:

- `MT1` lê a coluna E.
- `MT2` lê a coluna H.
- `MT3` lê a coluna J nos modelos de exame e K nos modelos de transição.

Estas folhas não recebem notas directamente do sistema. A origem de entrada continua a ser a Mini-Pauta, nas células MAC/NPT (e NE/recurso nos modelos de exame). As fórmulas das folhas MT1/MT2/MT3 são preservadas; nos modelos de transição, a Pauta Final utiliza estas folhas como origem para MT1, MT2 e MT3.


## Motor de geração

O motor está em `js/pauta-xlsm-engine.js` e é carregado imediatamente depois de `js/app.js`. O botão `Gerar Pauta XLSM` da aba Pauta Geral usa a classe e a turma actualmente seleccionadas e escolhe o mapa/modelo correspondente.

O motor:
1. Lê os cinco mapas JSON e os registos locais de alunos/notas do ano activo.
2. Resolve e confirma os professores antes de alterar a cópia do modelo.
3. Preenche apenas os campos de entrada da folha `Lista` e das 12 secções da folha `Mini-Pautas`.
4. Expande `Lista`, cada bloco de `Mini-Pautas`, as folhas MT1/MT2/MT3 e a `Pauta Final` quando a turma excede a capacidade original.
5. Preserva as fórmulas de médias e resultados, pede recálculo ao Excel e remove a cadeia de cálculo antiga.
6. Gera o ficheiro XLSM para descarregar e reabre o pacote gerado para comparar byte a byte o conteúdo de `xl/vbaProject.bin` com o original.

A escrita é feita directamente nos XML das folhas dentro de uma cópia do pacote ZIP original. O motor não regrava o livro com SheetJS e não altera os modelos originais. Cada utilização do botão gera o ficheiro da classe/turma seleccionada; os cinco modelos estão suportados.

## Validação

O workflow `.github/workflows/validar-pautas-xlsm.yml` executa `node --check` e verifica os cinco mapas, os modelos, os 12 slots de disciplina, as colunas de entrada/fórmula e a ligação do botão. Esta validação estrutural não substitui o teste funcional final de abrir cada ficheiro gerado no Microsoft Excel, incluindo um caso com mais alunos do que a capacidade inicial.
