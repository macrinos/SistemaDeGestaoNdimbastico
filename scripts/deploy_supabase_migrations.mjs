import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SECRET_NAME = "SGE_SUPABASE_DATABASE_URLS";

export function parseDatabaseTargets(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error(`O segredo ${SECRET_NAME} não está configurado no ambiente GitHub production-supabase.`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`O segredo ${SECRET_NAME} não contém JSON válido.`);
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(`O segredo ${SECRET_NAME} deve ser uma lista JSON não vazia.`);
  }

  const names = new Set();
  const urls = new Set();

  return parsed.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`Destino ${index + 1}: esperado um objecto com name e url.`);
    }

    const name = typeof item.name === "string" ? item.name.trim() : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";

    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(name)) {
      throw new Error(`Destino ${index + 1}: nome inválido.`);
    }
    if (!url || url.length > 2048) {
      throw new Error(`Destino ${name}: URL em falta ou demasiado longa.`);
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error(`Destino ${name}: URL PostgreSQL inválida.`);
    }

    if (!["postgres:", "postgresql:"].includes(parsedUrl.protocol)
        || !parsedUrl.hostname
        || !parsedUrl.username
        || !parsedUrl.password) {
      throw new Error(`Destino ${name}: exige URL PostgreSQL com utilizador, palavra-passe e servidor.`);
    }

    if (names.has(name)) {
      throw new Error(`Nome de destino repetido: ${name}.`);
    }
    if (urls.has(url)) {
      throw new Error(`A mesma URL foi configurada mais de uma vez (destino ${name}).`);
    }

    names.add(name);
    urls.add(url);
    return Object.freeze({ name, url });
  });
}

function runCli(target, dryRun, runner) {
  const args = ["db", "push", `--remote=${target.url}`];
  if (dryRun) args.push("--dry-run");
  else args.push("--yes");

  const result = runner("supabase", args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  });

  const sanitize = (value) => String(value || "").split(target.url).join("[URL protegida]");
  if (result.stdout) process.stdout.write(sanitize(result.stdout));
  if (result.stderr) process.stderr.write(sanitize(result.stderr));

  if (result.error) {
    throw new Error(`Falha ao executar Supabase CLI no destino ${target.name}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`Supabase CLI terminou com código ${result.status ?? "desconhecido"} no destino ${target.name}.`);
  }
}

export function deployDatabaseTargets(targets, runner = spawnSync) {
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("Não existem bases de dados configuradas.");
  }

  // Pré-validar todos os destinos antes de permitir qualquer alteração.
  const preflightFailures = [];
  for (const target of targets) {
    try {
      console.log(`[Pré-validação] ${target.name}`);
      runCli(target, true, runner);
    } catch (error) {
      preflightFailures.push({ name: target.name, message: error.message });
      console.error(`[Pré-validação falhou] ${target.name}: ${error.message}`);
    }
  }
  if (preflightFailures.length) {
    throw new Error(`Pré-validação falhou em: ${preflightFailures.map((item) => item.name).join(", ")}. Nenhuma migração foi aplicada.`);
  }

  console.log("Pré-validação concluída em todas as bases. A iniciar aplicação.");
  const failures = [];

  // As bases são independentes: tentar todas e apresentar apenas os nomes que falharam.
  for (const target of targets) {
    try {
      console.log(`[Aplicação] ${target.name}`);
      runCli(target, false, runner);
    } catch (error) {
      failures.push({ name: target.name, message: error.message });
      console.error(`[Falha] ${target.name}: ${error.message}`);
    }
  }

  if (failures.length) {
    throw new Error(`Migrações não concluídas em: ${failures.map((item) => item.name).join(", ")}.`);
  }

  console.log(`Migrações concluídas em ${targets.length} base(s) configurada(s).`);
}

function main() {
  const targets = parseDatabaseTargets(process.env[SECRET_NAME]);
  if (process.argv.includes("--validate-only")) {
    console.log(`Configuração válida: ${targets.length} destino(s): ${targets.map((target) => target.name).join(", ")}.`);
    return;
  }
  deployDatabaseTargets(targets);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
