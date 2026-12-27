# Configurar a aplicação automática de migrações Supabase

O workflow `.github/workflows/deploy-supabase-migrations.yml` aplica as migrações versionadas em `supabase/migrations/` nas bases de dados explicitamente registadas. É executado quando alterações de migrações chegam à branch `main`, ou manualmente através de **Actions → Aplicar migrações Supabase nas bases SGE → Run workflow**. Mesmo quando iniciado manualmente a partir de outra branch, o job só prossegue se a referência seleccionada for `main`.

## 1. Criar o ambiente protegido

No GitHub, abrir **Settings → Environments** e criar o ambiente:

`production-supabase`

Configurar revisores obrigatórios e restringir os ramos autorizados a `main`. O job também contém uma condição que impede a execução fora de `main`. O workflow só lê o segredo deste ambiente.

## 2. Configurar as bases autorizadas

No ambiente `production-supabase`, criar o segredo:

`SGE_SUPABASE_DATABASE_URLS`

O valor é uma lista JSON. Exemplo ilustrativo (substituir pelos dados reais de cada projecto):

```json
[
  {
    "name": "milca",
    "url": "postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres?sslmode=require"
  },
  {
    "name": "mcn",
    "url": "postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres?sslmode=require"
  }
]
```

- Cada destino tem um nome único e uma URL PostgreSQL completa.
- Adicionar uma nova base significa acrescentar um objecto à lista.
- Não colocar URLs, palavras-passe ou chaves Supabase no repositório, em variáveis públicas, no código do navegador ou nos registos.
- Usar a palavra-passe de base de dados apropriada e codificar caracteres especiais da URL conforme RFC 3986.
- O segredo deve conter apenas bases que estão autorizadas a receber todas as migrações pendentes deste repositório.

## 3. Como funciona a execução

1. Valida o formato e a unicidade de todos os destinos.
2. Consulta `supabase migration list --remote=<URL>` e exige um histórico remoto coerente com as migrações locais: não aceita bases sem histórico, lacunas anteriores nem versões remotas sem ficheiro correspondente.
3. Executa `supabase db push --remote=<URL> --dry-run` em todas as bases.
4. Se qualquer consulta de histórico ou pré-validação falhar, não aplica migrações em nenhuma base.
5. Se todas passarem, executa `supabase db push --remote=<URL> --yes` em cada base.
6. O Supabase regista as migrações aplicadas e ignora-as em execuções posteriores.
7. Se uma base falhar durante a aplicação, tenta as restantes e termina com erro identificando apenas os nomes dos destinos afectados.
8. A pré-validação reduz falhas previsíveis, mas não garante que a execução SQL vá terminar em todas as bases. Se uma falhar durante a aplicação, outras podem já ter concluído; consultar o registo do workflow e o histórico de migrações antes de repetir.

O CLI está fixado na versão 3.7.0. Antes da pré-validação, o workflow executa `supabase config validate`. O repositório inclui `supabase/config.toml` mínimo para o CLI localizar e validar o projecto e a pasta de migrações. O workflow não usa a chave `service_role` nem executa SQL a partir do browser.

## 4. Limites e operação segura

- A automatização só começa depois de a alteração chegar a `main`; abrir uma PR não altera bases de dados.
- Todas as bases listadas recebem as migrações pendentes existentes na pasta `supabase/migrations/`, não apenas a migração mais recente.
- Bases sem histórico remoto, com lacunas ou com migrações remotas sem ficheiro local são bloqueadas. A primeira instalação/regularização dessas bases tem de ser feita de forma controlada; o workflow nunca executa `migration repair` automaticamente.
- Bases não incluídas no segredo não são contactadas.
- A execução manual também usa exactamente a lista configurada no segredo; não permite introduzir uma URL arbitrária pelo formulário do workflow.
- A instalação inicial de uma base deve ter o histórico de migrações alinhado com o estado real do schema antes de activar a aplicação automática.

## 5. Validação local

Executar os testes específicos:

```powershell
node --check scripts/deploy_supabase_migrations.mjs
node --test tests/deploy-supabase-migrations.test.mjs
supabase config validate
```

Para validar apenas o segredo sem contactar bases de dados:

```powershell
$env:SGE_SUPABASE_DATABASE_URLS = '[{"name":"teste","url":"postgresql://postgres:senha@db.example.supabase.co:5432/postgres?sslmode=require"}]'
node scripts/deploy_supabase_migrations.mjs --validate-only
Remove-Item Env:SGE_SUPABASE_DATABASE_URLS
```
