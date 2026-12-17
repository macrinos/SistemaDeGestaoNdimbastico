# Perfis de fórmulas — importação operacional de anos lectivos

Este documento regista a leitura estrutural dos dez livros XLSM presentes em
`modelos-historico-escolar/`. A auditoria foi feita em modo de leitura e os
relatórios não incluem nomes, classificações ou outros dados pessoais.

## Regras transversais

- As fórmulas são específicas do ano lectivo e da estrutura do respectivo livro.
- Não executar VBA nem fórmulas arbitrárias do Excel.
- MT, MFD e MF entram no sistema arredondadas ao inteiro mais próximo; .5 arredonda para cima.
- Valores originais do ficheiro e fórmulas/células de origem serão preservados na auditoria da importação.
- A Pauta Final mantém autoridade sobre os valores oficiais; a reconciliação de componentes é uma etapa posterior e não altera estes perfis históricos.

## Perfis 2024/2025

| Classe | MT1 | MT2 | MT3 | MFD | MF de exame |
|---|---|---|---|---|---|
| 7.ª | (T1a+T1b+T1c)/3 | (T2a+T2b+T2c)/3 | (T3a+T3b+T3c)/3 | (MT1+MT2+MT3)/3 | — |
| 8.ª | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | — |
| 1.º EJA | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | — |
| 9.ª | Soma de 3 componentes / 3 | Soma de 3 componentes / 3 | Por disciplina/linha | (MT1+MT2+MT3)/3 | 0,4×MFD + 0,6×NE |
| 2.º EJA | Soma de 3 componentes / 3 | Soma de 3 componentes / 3 | Por disciplina/linha | (MT1+MT2+MT3)/3 | 0,4×MFD + 0,6×NE |

### Terceiro trimestre — 9.ª Classe

O divisor padrão é 2. Nas disciplinas abaixo, passa a 3 nas linhas físicas 59–74 da folha da disciplina:

- Língua Portuguesa
- Língua Estrangeira
- Matemática
- Física
- Química
- Geografia
- História
- Educação Física
- Educação Visual e Plástica

Biologia, E.M.C. e Educação Laboral mantêm divisor 2 em todas as linhas auditadas.

### Terceiro trimestre — 2.º Ano EJA

O divisor padrão é 2.

- Língua Portuguesa: divisor 3 nas linhas 54–74.
- Matemática, Biologia, Física, Geografia, História, Educação Física, E.M.C., E.V.P. e Educação Laboral: divisor 3 nas linhas 60–74.
- Língua Estrangeira e Química: divisor 2 em todas as linhas auditadas.

As linhas referem-se à numeração física do Excel, não ao índice zero-based de arrays JavaScript.

## Perfis 2025/2026

| Classe | MT1 | MT2 | MT3 | MFD | MF de exame |
|---|---|---|---|---|---|
| 7.ª | (MAC1+NPT1)/2 | (MAC2+NPT2)/2 | (MAC3+NPT3)/2 | (MT1+MT2+MT3)/3 | — |
| 8.ª | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | — |
| 1.º EJA | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | Igual à 7.ª | — |
| 9.ª | (MAC1+NPT1)/2 | (MAC2+NPT2)/2 | MAC3 | (MT1+MT2+MT3)/3 | 0,6×MFD + 0,4×NE |
| 2.º EJA | (MAC1+NPT1)/2 | (MAC2+NPT2)/2 | MAC3 | (MT1+MT2+MT3)/3 | 0,6×MFD + 0,4×NE |

## Evidência e limites

A auditoria estrutural encontrou os padrões de fórmulas e intervalos acima nos livros
originais. Os perfis em JavaScript são uma representação explícita e testável desses
padrões; não executam as fórmulas VBA ou o motor do Excel.

A validação funcional com cópias dos livros, incluindo comparação célula a célula
entre resultados calculados e a Pauta Final, ainda é uma etapa obrigatória antes de
ligar estes perfis ao importador operacional.
