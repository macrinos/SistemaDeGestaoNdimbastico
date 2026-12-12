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
