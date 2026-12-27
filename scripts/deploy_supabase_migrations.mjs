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

export function validateMigrationHistory(output, targetName = "base") {
  const lines = String(output || "").split(/\r?\n/);
  if (!lines.some((line) => line.includes("LOCAL") && line.includes("REMOTE"))) {
    throw new Error(`Não foi possível ler o histórico de migrações da base ${targetName}.`);
  }

  const localVersions = new Set();
  const remoteVersions = new Set();
  for (const line of lines) {
    if (!line.includes("│")) continue;
    const columns = line.split("│");
    if (columns.length < 3) continue;
    const local = columns[0].trim();
    const remote = columns[1].trim();
    if (/^\d{14}$/.test(local)) localVersions.add(local);
    if (/^\d{14}$/.test(remote)) remoteVersions.add(remote);
  }

  if (remoteVersions.size === 0) {
    throw new Error(`A base ${targetName} não tem histórico remoto de migrações. É necessária uma inicialização/alinhamento controlado antes da automatização; nenhuma migração será aplicada.`);
  }

  for (const version of remoteVersions) {
    if (!localVersions.has(version)) {
      throw new Error(`A base ${targetName} contém a migração ${version}, que não existe na pasta local; revisão do histórico necessária.`);
    }
  }

  const latestRemote = [...remoteVersions].sort().at(-1);
  const missing = [...localVersions].filter((version) => version <= latestRemote && !remoteVersions.has(version)).sort();
  if (missing.length) {
    throw new Error(`O histórico da base ${targetName} tem lacunas antes de ${latestRemote}: ${missing.join(", ")}. Nenhuma migração será aplicada.`);
  }

  return { localVersions, remoteVersions, latestRemote };
}

function runCli(target, args, runner, operation) {
  const result = runner("supabase", args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  });

  // Não imprimir a saída bruta do CLI: algumas versões podem incluir a URL
  // de ligação ou partes dela nas mensagens de diagnóstico.
  if (result.error) {
    // A mensagem nativa pode incluir argumentos de execução; não a expor nos logs.
    throw new Error(`Não foi possível iniciar o Supabase CLI (${operation}) no destino ${target.name}.`);
  }
  if (result.status !== 0) {
    throw new Error(`Supabase CLI falhou em ${operation} no destino ${target.name} (código ${result.status ?? "desconhecido"}).`);
  }
  return result;
}

export function deployDatabaseTargets(targets, runner = spawnSync) {
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error("Não existem bases de dados configuradas.");
  }

  // Pré-validar o histórico e o plano de todas as bases antes de qualquer escrita.
  const preflightFailures = [];
  for (const target of targets) {
    try {
      console.log(`[Histórico] ${target.name}`);
      const history = runCli(target, ["migration", "list", `--remote=${target.url}`], runner, "consulta do histórico");
      validateMigrationHistory(`${history.stdout || ""}\n${history.stderr || ""}`, target.name);

      console.log(`[Pré-validação] ${target.name}`);
      runCli(target, ["db", "push", `--remote=${target.url}`, "--dry-run"], runner, "pré-validação");
    } catch (error) {
      preflightFailures.push({ name: target.name, message: error.message });
      console.error(`[Pré-validação falhou] ${target.name}: ${error.message}`);
    }
  }
  if (preflightFailures.length) {
    throw new Error(`Pré-validação falhou em: ${preflightFailures.map((item) => item.name).join(", ")}. Nenhuma migração foi aplicada.`);
  }

  console.log("Históricos e pré-validações concluídos em todas as bases. A iniciar aplicação.");
  const failures = [];

  for (const target of targets) {
    try {
      console.log(`[Aplicação] ${target.name}`);
      runCli(target, ["db", "push", `--remote=${target.url}`, "--yes"], runner, "aplicação");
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
