# Auditoria inicial — dados para conclusão do Ano Lectivo

Consulta de leitura ao projecto Supabase associado ao SGE. Não foram alterados registos nem executadas migrações nesta auditoria.

## Dados operacionais observados

Ano operacional activo: **2026/2027**.

| Classe | Alunos | Alunos com pelo menos um registo de nota |
|---|---:|---:|
| 7.ª | 1.047 | 325 |
| 8.ª | 572 | 207 |
| 9.ª | 519 | 128 |
| EJA 1 | 192 | 0 |
| EJA 2 | 174 | 0 |
| **Total** | **2.504** | **660** |

Existem 672 registos na tabela operacional `notas` para 2026/2027 e 82 para 2025/2026. Os registos de 2026/2027 observados contêm MT1 em parte das disciplinas/alunos; MT2 e MT3 ainda não têm valores. Esta fotografia é compatível com um ano em curso e **não autoriza qualquer encerramento agora**.

A tabela operacional `alunos` contém 2.504 registos de 2026/2027 e não contém registos operacionais de 2025/2026 na consulta efectuada. Por isso, os anos importados anteriores não podem ser recuperados por um filtro simples à tabela operacional.

## Histórico Escolar central

As tabelas existentes são:
- `academic_history_students`
- `academic_history_student_links`
- `academic_history_enrollments`
- `academic_history_grades`
- `academic_history_curricula`
- `academic_history_curriculum_disciplines`
- `academic_history_audit_log`

A base central contém matrículas até 2025/2026 na consulta efectuada; não foram encontrados registos de 2026/2027 em `academic_history_enrollments`. A consolidação do ano activo terá, portanto, de criar/actualizar os registos históricos a partir dos dados operacionais, sem duplicar identidades.

Em 2025/2026 existem matrículas centrais para 7.ª, 8.ª e EJA1. Não foram encontrados registos para 9.ª nem EJA2 nesse ano. Os estados por apurar são significativos: 7.ª (23), 8.ª (105) e EJA1 (196) na consulta agrupada mais recente. Estes registos precisam de ser regularizados antes de serem usados para transições passadas.

## Associação de identidades

- Todos os 2.504 alunos operacionais actuais têm `masterId`, mas esse campo não coincide com o UUID `academic_student_id` do Histórico Escolar central.
- A relação válida entre as duas fontes é `academic_history_student_links`, por `current_student_id` e `academic_student_id`.
- A junção da tabela de ligações com a lista operacional 2026/2027 encontrou 1.534 IDs operacionais distintos ligados ao histórico; não se deve presumir que os restantes estejam associados.
- 856 registos operacionais têm o campo `processo` vazio na consulta efectuada. O número de processo, isoladamente, não é uma chave fiável para toda a população.

**Decisão técnica:** a transição deve usar o ID operacional como referência da matrícula corrente e a tabela de ligações como referência para a identidade histórica. `masterId` não será tratado como FK para `academic_history_students`.

## Riscos que bloqueiam uma transição segura

1. Não há ainda matrículas históricas consolidadas para 2026/2027.
2. A cobertura de notas é parcial e não existem MT2/MT3 na fotografia consultada.
3. EJA1 e EJA2 não têm registos de notas operacionais na fotografia consultada.
4. Nem todos os alunos operacionais estão ligados a uma identidade histórica.
5. A situação final dos registos importados anteriores inclui muitos casos por apurar.

## Consequências para a implementação

- A primeira análise de encerramento deve ler o ano activo directamente do Supabase com paginação e exigir confirmação remota das decisões do Conselho.
- A consolidação central deve preservar identidades já ligadas e criar novas identidades apenas após validação de correspondência.
- Alunos sem ligação histórica não podem ser automaticamente associados por semelhança de nome nem por `masterId`; devem ir para uma revisão de identidade.
- A ausência de notas não pode ser interpretada como desistência. A situação deve ficar pendente até validação administrativa.
- A interface de análise é apenas de leitura nesta primeira fase. Não muda o ano activo, não cria matrículas e não grava classificações.
