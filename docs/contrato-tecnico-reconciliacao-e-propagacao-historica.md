# Contrato técnico — Reconciliação de listas e correcção retroactiva do Histórico Escolar

Auditoria original: 17/12/2026, inicialmente documentada na branch `spec/academic-year-lifecycle-and-reopen`. Consolidação documental: 18/12/2026, na branch isolada `docs/consolidacao-ciclo-academico-20261218`. O texto técnico e os 20 casos de teste foram preservados e harmonizados com a especificação principal.

## 1. Modelo existente confirmado

O repositório já separa quatro entidades fundamentais:

- `academic_history_students`: identidade académica permanente.
- `academic_history_student_links`: ligação de um ID operacional a uma identidade, única por `(current_student_id,current_school_year)`.
- `academic_history_enrollments`: matrícula/frequência por ano, classe, turma, número de ordem, turno, percurso, língua, tentativa e situação.
- `academic_history_grades`: classificações ligadas a uma matrícula.

A matrícula tem unicidade por `(academic_student_id,class_code,school_year)`. Repetências em anos diferentes são suportadas por novas matrículas e `attempt_number`; não remover esta restrição para simular repetência. O ID operacional de cada ano é distinto e `masterId` não é FK para a identidade central.

## 2. O que já funciona e deve ser reutilizado

- Fecho anual com fotografia de alunos/notas/decisões de Conselho.
- Revisão de identidades e decisões de transição.
- Materialização transaccional de matrículas e notas no Histórico Escolar.
- Arquivo verificado por SHA-256, versionamento e auditoria.
- Reabertura administrativa versionada com motivo obrigatório.
- Consulta de anos e de históricos por identidade.
- O patch de Certificados consulta `AcademicHistory.getStudentHistory()` para preencher as classes anteriores. A matrícula central mais recente por classe determina os dados históricos apresentados.

## 3. Lacunas verificadas

### 3.1 Reabertura de ano remoto
A RPC `reopen_academic_year_closure()` cria uma nova versão de fecho, mas valida que `cfg/main` ainda corresponda ao ano de origem ou ao seu sucessor. Não permite reabrir 2024/2025 enquanto 2026/2027 está activo. Também não implementa editor de matrículas/notas.

**Contrato:** a correcção retroactiva de um arquivo remoto deve ser uma operação separada do fecho/transição. Não muda `cfg/main`, não muda `S.ano`, não muda o roster activo e não chama a RPC actual de reabertura como atalho.

### 3.2 Consulta de anos
`abrirConsultaAnos()` e `abrirAnoDetalhe()` apresentam o arquivo central em modo de leitura. Os controlos de guardar/voltar estão ocultos. A edição antiga remanescente grava no modelo operacional e não é adequada para corrigir uma matrícula histórica central.

**Contrato:** manter consulta como padrão. A acção «Reabrir para edição» cria uma sessão administrativa de correcção com aviso persistente, motivo obrigatório, versão esperada e resumo de impacto. A edição deve seleccionar uma matrícula histórica por UUID, não por índice de aluno nem pelo ID operacional actual.

### 3.3 Edição manual dos Termos
`save_manual_academic_history_term()` actualmente limita a edição às classes 7, 8 e EJA1, procura a identidade a partir do aluno operacional actual e grava MT1/MT2/MT3/MFD. Não cobre a edição integral de um ano arquivado, nem 9/EJA2, nem a propagação e conflitos retroactivos.

**Contrato:** generalizar a edição dos Termos para 7/8/9/EJA1/EJA2, mas manter a edição de Termos distinta da reabertura integral. Notas manuais devem ter origem `manual`; não criar FINAL nem substituir uma decisão do Conselho.

### 3.4 Importador operacional
A RPC `sge_commit_operational_year_import()` rejeita um ano já existente em `operational_academic_years`, rejeita IDs já existentes em `public.alunos` e insere novos alunos, links, matrículas e notas. Por isso, não serve para reconciliar a lista de 2026/2027, onde já existem alunos operacionais. Reutilizá-la sem outro modo causaria rejeições ou duplicações. O estado de ano também não pode ser rebaixado de `active` para `imported`.

**Contrato:** criar um modo distinto `roster_reconcile`:
1. Ler roster remoto completo e paginado do ano activo.
2. Associar identidades por link anual e critérios confirmados; nome isolado nunca basta.
3. Preservar IDs operacionais existentes.
4. Actualizar apenas classe/turma/ordem/dados autorizados dos alunos reconhecidos.
5. Criar apenas novos alunos e novas ligações/matrículas anuais necessárias.
6. Não criar notas artificiais.
7. Não apagar automaticamente alunos ausentes; apenas reportar.
8. Não duplicar matrícula/link em reimportações idênticas; operação idempotente.
9. Não alterar o estado `active` do ano operacional.
10. Mostrar pré-visualização: exactos, revistos, novos, repetentes, progressões irregulares, ambiguidades, ausentes e inalterados.

## 4. Regras de progressão/repetência

- Aprovado na 7.ª → aparece na 8.ª; aprovado na 8.ª → aparece na 9.ª; aprovado na EJA1 → aparece na EJA2.
- Reprovado que aparece novamente na mesma classe: mesma identidade, nova matrícula anual e novo `attempt_number`. As notas da tentativa reprovada ficam no arquivo, mas não são copiadas para a nova tentativa. O histórico de classes anteriores concluídas permanece.
- Reprovado que aparece na classe seguinte: associar só se a identidade for inequívoca, mostrar **VERIFICAR ALUNO** a vermelho e bloquear confirmação automática até decisão administrativa auditada.
- Aluno novo sem correspondência: criar identidade/matrícula e deixar todas as colunas de histórico anterior vazias.
- Resultado `por_apurar`, recurso ou ausência de decisão oficial nunca equivale a aprovação.

## 5. Propagação de uma correcção retroactiva

As tabelas centrais são a fonte de verdade dos históricos consumidos pelos Termos e Certificados. Corrigir uma matrícula central deve actualizar os documentos futuros que consultam essa frequência. Não se deve copiar notas para as matrículas próprias dos anos posteriores.

### Campos e efeitos

| Campo corrigido em N | Efeito em N | Efeito em anos posteriores |
|---|---|---|
| Nota de disciplina | Corrige a classificação da frequência N | Termos/Certificados que consultam essa frequência mostram a nota corrigida |
| Turma ou número de ordem | Corrige metadados da matrícula N | Termos históricos dessa classe mostram os metadados corrigidos |
| Identificação do aluno | Corrige identidade central, sem trocar IDs operacionais | Todos os anos ligados apresentam a identidade corrigida |
| Situação final oficial | Pré-visualização e change set pendente; `final_status` só é actualizado após ratificação do Conselho | A ratificação recalcula `VERIFICAR ALUNO` na matrícula imediatamente posterior, quando aplicável; a pendência bloqueia reabertura/transição do ano de origem e dos anos posteriores afectados |
| Turma/ordem de N+1 | É dado próprio de N+1 | Nunca é substituído por dados de N |
| Valor manual de Termo em N+1 | É uma sobreposição manual explícita | Se divergir do valor derivado, cria conflito; não sobrescreve |

Alterar notas não pode alterar automaticamente uma decisão de Conselho já formalizada. Se a correcção afectar aprovação/reprovação, cria-se pendência de revalidação do Conselho; até decisão, a transição fica bloqueada. Depois da ratificação, recalculam-se os alertas «VERIFICAR ALUNO».

### Implementação da correcção da situação final

A migração `20261218120224_academic_history_final_status_council_review.sql` acrescenta RPCs específicas para pré-visualizar, aplicar administrativamente e reverter propostas de alteração de `final_status`. A aplicação administrativa não altera o resultado oficial: mantém a proposta pendente no change set e exige a sessão de correcção histórica aberta. A RPC de ratificação existente activa o trigger que actualiza o resultado oficial, sincroniza o snapshot e ajusta o alerta operacional `VERIFICAR ALUNO` na matrícula do ano imediatamente seguinte. A pendência bloqueia a reabertura/transição do ano de origem e dos anos posteriores identificados. A reversão é permitida apenas antes da ratificação.

A cobertura PostgreSQL foi acrescentada ao teste `tests/academic-history-retroactive-corrections-postgres.test.js` e executada com sucesso numa base PostgreSQL local isolada em 18/12/2026. O teste confirmou sessão auditada, arquivo verificado obrigatório, reutilização da sessão aberta, bloqueios sem sessão/expirada/fechada, renovação após expiração, idempotência, identidade propagada aos três anos, unicidade do processo, impacto posterior, conflitos, aplicação, Conselho, ratificação, rollback e concorrência. Os 33 testes de `tests/academic-operational-import.test.js` também passaram. Esta validação local não substitui a validação funcional no navegador nem autoriza migrações remotas.

### Estruturas de auditoria propostas

Criar tabelas append-only:
- `academic_history_change_sets`: motivo, autor, estado, idempotency key, versão esperada, impacto, timestamps.
- `academic_history_change_items`: entidade/campo, valor anterior/novo, origem e versões.
- `academic_history_change_dependencies`: matrículas/anos posteriores afectados e estado de propagação/conflito.
- `academic_history_change_snapshots`: fotografias before/after e hash das linhas tocadas.

RPCs:
- `preview_academic_history_correction(enrollment_id, patch, reason)`: valida e devolve diff/impacto sem gravar.
- `apply_academic_history_correction(change_set_id, expected_version)`: locks, valida versão, snapshot, aplica campos permitidos, audita e calcula dependências atomicamente.
- `rollback_academic_history_correction(change_set_id, reason)`: só restaura se os valores actuais ainda forem os valores after desse change set; conflito posterior bloqueia a reversão.
- RPCs de consulta do change set e histórico de alterações.

A autorização para reabrir/editar arquivo, propagar e reverter é exclusivamente `admin`, verificada no servidor. Secretaria mantém apenas as permissões já existentes para edição de Termos, sem herdar permissão de reabertura.

## 6. Termos e Certificados

- A matrícula central por identidade/classe/ano fornece turma, número de ordem, notas e situação.
- Uma classe sem matrícula histórica fica vazia; não usar zero, não copiar notas de outra classe e não inferir dados.
- A edição manual no Termo cria/actualiza uma matrícula histórica manual com origem por campo, autor, data e motivo.
- Os Certificados consultam a mesma fonte central, incluindo os valores manuais confirmados.
- A correcção retroactiva da fonte central reflecte nos documentos futuros sem reescrever notas dos anos posteriores.
- A emissão deve bloquear ou sinalizar quando existir conflito de identidade, decisão do Conselho pendente ou propagação incompleta.

## 7. Casos de teste obrigatórios

1. 2024/2025 importado como primeiro ano, fecho e arquivo verificado.
2. 2025/2026 importado e associado ao roster 2024/2025; aluno novo fica sem histórico.
3. Repetente mantém matrícula reprovada anterior e recebe nova tentativa sem copiar notas.
4. Reprovado da classe C presente na classe seguinte gera alerta vermelho e bloqueio.
5. 2025/2026 fechado; 2026/2027 recebe lista simples sem livros de notas.
6. Reconciliação sobre roster já existente de 2.504 alunos não duplica nem elimina IDs.
7. Segunda importação idêntica é idempotente.
8. Mudança de turma/ordem em 2026/2027 não altera matrículas históricas.
9. Aluno ausente da lista é reportado, não apagado.
10. Aluno sem histórico fica com células vazias; edição manual nos Termos persiste e surge nos Certificados.
11. Reabrir/corrigir 2024/2025 enquanto 2026/2027 permanece activo não altera `cfg/main`.
12. Nota corrigida em 2024/2025 surge nos Termos/Certificados posteriores que dependem dela.
13. A correcção não altera notas próprias de 2025/2026 ou 2026/2027.
14. Alteração de situação final cria revisão do Conselho, não promove/reprova automaticamente.
15. Sobreposição manual posterior gera conflito e nunca é silenciosamente substituída.
16. Secretaria chama RPC de reabertura directamente: rejeição no servidor.
17. Falha no meio da aplicação: rollback transaccional completo.
18. Reversão após edição concorrente: bloqueada com diff de conflito.
19. Testes de offline, reconexão, cache, idempotência e reentrada.
20. Termos, Certificados e relatório histórico apresentam os mesmos dados consolidados.

## 8. Ordem de implementação segura

A. Testar e documentar o estado actual das migrações/RPCs num PostgreSQL temporário.  
B. Corrigir o contrato de importação operacional e integrar o estado `operational_academic_years` com o ciclo de fecho existente.  
C. Implementar `roster_reconcile` para a lista 2026/2027.  
D. Implementar reabertura/correcção remota com change sets, snapshots, impacto e reversão.  
E. Generalizar Termos e validar a leitura central dos Certificados.  
F. Simular integralmente 2024/2025 → 2025/2026 → 2026/2027 e correcção retroactiva.  
G. Só depois preparar PR de implementação; nenhuma migração ou operação em produção sem autorização explícita.

## 9. Restrições de segurança

- Não alterar `main`, Supabase de produção, Netlify de produção nem dados reais nesta fase.
- Não executar migrações no projecto remoto.
- Não fazer edição histórica por escrita directa no browser/IndexedDB.
- Não tratar cache local como prova de que o roster remoto está completo.
- Não propagar alterações a notas próprias de anos posteriores.
- Não substituir decisões oficiais do Conselho sem fluxo formal.


## 10. Estado da consolidação documental

Este contrato é complementar à [especificação do ciclo de vida dos anos lectivos](especificacao-ciclo-vida-anos-lectivos.md). Os 20 casos de teste deste contrato e da especificação principal formam um único conjunto de aceitação; a especificação principal deve permanecer alinhada com esta lista sempre que um requisito for alterado.

A autorização de edição integral de arquivo, propagação e reversão é exclusivamente admin, validada no servidor. A Secretaria conserva apenas as permissões já existentes de edição de Termos. Nenhuma das alterações documentais constitui autorização para aplicar migrações, alterar dados de produção, integrar branches ou publicar a aplicação.
