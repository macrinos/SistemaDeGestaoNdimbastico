# Conclusão e transição do Ano Lectivo

## Decisões administrativas vinculativas

1. Alunos reprovados: revisão administrativa obrigatória; não criar matrícula automaticamente.
2. Finalistas: apenas alunos aprovados na 9.ª Classe e no 2.º Ano EJA são finalistas e ficam sem matrícula automática. Não aprovados podem repetir após revisão.
3. Arquivo: persistência no Supabase e cópia integral exportável para o administrador.
4. Reabertura: permitida exclusivamente ao administrador, com motivo obrigatório, versionamento e auditoria; nunca apagar a versão anterior.

## Princípios de integridade

- A identidade permanente do aluno não muda entre anos.
- A matrícula de cada ano é um registo próprio; a matrícula encerrada não é transformada.
- As classificações históricas permanecem no Histórico Escolar central. Não copiar notas antigas para a tabela operacional do novo ano.
- A classificação oficial considera decisões concluídas do Conselho de Notas.
- A transição deve ser idempotente e transaccional.
- O ano activo só muda depois de arquivo, revisão e preparação das matrículas concluídos.
- Falhas de consulta ao Supabase não podem ser tratadas como listas vazias nem substituídas silenciosamente por dados locais incompletos.

## Etapas

1. Fundação e auditoria de dados por ano lectivo.
2. Consolidação de classificações oficiais e decisões do Conselho.
3. Arquivo permanente e exportação integral verificável.
4. Revisão administrativa de reprovados, desistentes, transferidos e situações por apurar.
5. Preparação e criação idempotente de matrículas do novo ano.
6. Validação de Termos de Frequência, Certificados e restantes documentos.
7. Activação do novo ano.
8. Reabertura versionada e auditada.

## Regras de destino

- 7.ª aprovada -> 8.ª; 8.ª aprovada -> 9.ª; EJA1 aprovado -> EJA2.
- Reprovados: revisão administrativa; repetir a mesma classe só após decisão explícita.
- 9.ª aprovada e EJA2 aprovado: finalista, sem matrícula seguinte automática.
- 9.ª/EJA2 não aprovado: revisão administrativa; repetição possível após decisão.
- Desistente, transferido, anulado ou por apurar: revisão administrativa.

## Fase 1 — acesso fiável aos dados de cada ano

- Criar consultas explícitas por ano para os dados operacionais do ano a encerrar (alunos e notas).
- Consultar Supabase com paginação; não assumir o limite de 1.000 linhas como total.
- Em modo online, erro remoto deve propagar-se e bloquear a operação, não simular ausência de dados.
- Em modo offline, usar IndexedDB e filtrar pelo ano exacto, identificando o resultado como cópia local.
- Manter caches do ano activo separadas das consultas por ano.
- Não procurar anos anteriores na tabela operacional `alunos`: os anos importados pertencem ao Histórico Escolar central e devem ser consultados através das identidades ligadas. O encerramento do ano activo, por sua vez, parte da tabela operacional actual e consolida os resultados no Histórico Escolar central.

## Segurança e entrega

- Desenvolvimento nesta branch; não integrar na main até todas as fases, migrações, testes e revisão de regressão estarem concluídos.
- Nenhuma migração de produção ou operação destrutiva durante a fase de auditoria.
- Criar PR apenas quando o trabalho estiver completo e validado; manter sem merge até confirmação final.
