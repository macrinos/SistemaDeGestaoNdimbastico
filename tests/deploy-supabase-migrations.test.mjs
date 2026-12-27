import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  parseDatabaseTargets,
  validateMigrationHistory,
  deployDatabaseTargets
} from "../scripts/deploy_supabase_migrations.mjs";

const validTargets = [
  { name: "milca", url: "postgresql://postgres:secret@db.example-one.supabase.co:5432/postgres?sslmode=require" },
  { name: "mcn", url: "postgresql://postgres:secret@db.example-two.supabase.co:5432/postgres?sslmode=require" }
];

const historyOutput = [
  "LOCAL      │     REMOTE     │     TIME (UTC)",
  "─────────────────┼────────────────┼──────────────────────",
  "20261226212137 │ 20261226212137 │ 2026-12-26 21:21:37",
  "20261227054914 │                │"
].join("\n");

function createRunner(calls, decide = () => ({ status: 0, stdout: "", stderr: "" })) {
  return (_bin, args) => {
    calls.push(args);
    if (args[0] === "migration") return { status: 0, stdout: historyOutput, stderr: "" };
    return decide(args, calls.length);
  };
}

test("aceita uma lista de destinos PostgreSQL válidos", () => {
  const targets = parseDatabaseTargets(JSON.stringify(validTargets));
  assert.deepEqual(targets.map((item) => item.name), ["milca", "mcn"]);
  assert.equal(Object.isFrozen(targets[0]), true);
});

test("rejeita segredo ausente, JSON inválido e lista vazia", () => {
  assert.throws(() => parseDatabaseTargets(""), /não está configurado/);
  assert.throws(() => parseDatabaseTargets("{"), /JSON válido/);
  assert.throws(() => parseDatabaseTargets("[]"), /não vazia/);
});

test("rejeita URLs não PostgreSQL, nomes repetidos e URLs repetidas", () => {
  assert.throws(() => parseDatabaseTargets(JSON.stringify([{ name: "x", url: "https://example.com" }])), /URL PostgreSQL/);
  assert.throws(() => parseDatabaseTargets(JSON.stringify([validTargets[0], { ...validTargets[1], name: "milca" }])), /repetido/);
  assert.throws(() => parseDatabaseTargets(JSON.stringify([validTargets[0], { ...validTargets[1], url: validTargets[0].url }])), /mais de uma vez/);
});

test("aceita histórico completo com migrações novas pendentes", () => {
  const result = validateMigrationHistory(historyOutput, "teste");
  assert.equal(result.latestRemote, "20261226212137");
  assert.ok(result.localVersions.has("20261227054914"));
  assert.ok(!result.remoteVersions.has("20261227054914"));
});

test("bloqueia base sem histórico remoto", () => {
  const empty = [
    "LOCAL      │     REMOTE     │     TIME (UTC)",
    "─────────────────┼────────────────┼──────────────────────",
    "20261226212137 │                │"
  ].join("\n");
  assert.throws(() => validateMigrationHistory(empty, "teste"), /não tem histórico remoto/);
});

test("bloqueia lacunas no histórico e versões remotas desconhecidas", () => {
  const gap = [
    "LOCAL      │     REMOTE     │     TIME (UTC)",
    "20261212105018 │ 20261212105018 │",
    "20261213200000 │                │",
    "20261214044500 │ 20261214044500 │"
  ].join("\n");
  assert.throws(() => validateMigrationHistory(gap, "teste"), /tem lacunas/);

  const unknown = [
    "LOCAL      │     REMOTE     │     TIME (UTC)",
    "20261226212137 │ 20261226212137 │",
    "                │ 20261227000000 │"
  ].join("\n");
  assert.throws(() => validateMigrationHistory(unknown, "teste"), /não existe na pasta local/);
});

test("faz histórico e pré-validação de todos os destinos antes de qualquer escrita", () => {
  const calls = [];
  const runner = createRunner(calls, (args) => ({
    status: args[0] === "db" && args.includes("--dry-run") && args.some((arg) => arg.includes("db.example-one")) ? 1 : 0,
    stdout: "",
    stderr: ""
  }));
  assert.throws(() => deployDatabaseTargets(validTargets, runner), /Nenhuma migração foi aplicada/);
  assert.equal(calls.length, 4);
  assert.equal(calls.filter((args) => args[0] === "migration").length, 2);
  assert.equal(calls.filter((args) => args.includes("--dry-run")).length, 2);
  assert.equal(calls.filter((args) => args.includes("--yes")).length, 0);
});

test("só aplica depois de todos os históricos e dry-runs passarem", () => {
  const calls = [];
  deployDatabaseTargets(validTargets, createRunner(calls));
  assert.equal(calls.length, 6);
  assert.equal(calls.filter((args) => args[0] === "migration").length, 2);
  assert.equal(calls.filter((args) => args.includes("--dry-run")).length, 2);
  assert.equal(calls.filter((args) => args.includes("--yes")).length, 2);
});

test("selecciona cada base pelo argumento --remote com a URL exacta", () => {
  const calls = [];
  deployDatabaseTargets(validTargets, createRunner(calls));
  for (const target of validTargets) {
    assert.ok(calls.some((args) => args.includes(`--remote=${target.url}`)));
  }
});

test("bloqueia todas as aplicações se a consulta do histórico falhar", () => {
  const calls = [];
  const runner = (_bin, args) => {
    calls.push(args);
    return { status: 1, stdout: "", stderr: "" };
  };
  assert.throws(() => deployDatabaseTargets(validTargets, runner), /Nenhuma migração foi aplicada/);
  assert.equal(calls.filter((args) => args.includes("--yes")).length, 0);
  assert.equal(calls.filter((args) => args.includes("--dry-run")).length, 0);
});

test("não expõe mensagens nativas que possam conter URLs ou credenciais", () => {
  const calls = [];
  const secret = validTargets[0].url;
  const runner = (_bin, args) => {
    calls.push(args);
    return { status: null, error: new Error(`spawn failed for ${secret}`), stdout: "", stderr: "" };
  };
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(" "));
  try {
    assert.throws(() => deployDatabaseTargets(validTargets, runner), /Nenhuma migração foi aplicada/);
  } finally {
    console.error = originalError;
  }
  assert.ok(logged.length > 0);
  assert.ok(logged.every((line) => !line.includes(secret)));
  assert.equal(calls.filter((args) => args.includes("--yes")).length, 0);
});

test("tenta as restantes bases se uma aplicação falhar", () => {
  const calls = [];
  const runner = createRunner(calls, (args) => {
    const isApply = args.includes("--yes");
    const isFirstTarget = args.some((arg) => arg.includes("db.example-one"));
    return { status: isApply && isFirstTarget ? 1 : 0, stdout: "", stderr: "" };
  });
  assert.throws(() => deployDatabaseTargets(validTargets, runner), /milca/);
  assert.equal(calls.length, 6);
  assert.equal(calls.filter((args) => args.includes("--yes")).length, 2);
});


test("migração adapta a função v_shift_update e mantém o bloqueio das classificações", () => {
  const base = readFileSync(new URL("../supabase/migrations/20261226150000_academic_history_safe_shift_commit.sql", import.meta.url), "utf8");
  const migration = readFileSync(new URL("../supabase/migrations/20261227054914_academic_history_shift_only_update.sql", import.meta.url), "utf8");
  const oldBlock = migration.match(/v_old_shift_update text := \$old_shift\$([\s\S]*?)\$old_shift\$;/)?.[1]?.replace(/^\r?\n|\r?\n$/g, "");
  const newBlock = migration.match(/v_new_shift_update text := \$new_shift\$([\s\S]*?)\$new_shift\$;/)?.[1]?.replace(/^\r?\n|\r?\n$/g, "");

  assert.ok(oldBlock, "bloco anterior de actualização não encontrado");
  assert.ok(newBlock, "bloco novo de actualização não encontrado");
  assert.equal(base.split(oldBlock).length - 1, 1, "a migração-base deve conter exactamente uma âncora compatível");

  const transformed = base.replace(oldBlock, newBlock);
  assert.equal(transformed.split("set shift = v_import.source_shift,").length - 1, 0);
  assert.ok(transformed.includes("set shift = v_import.source_shift\n      where id = v_enrollment_id;"));
  assert.ok(transformed.includes("if not v_shift_update then"), "a protecção das classificações deve permanecer activa");
  assert.ok(migration.includes("elsif position('v_shift_update boolean := false;' in v_definition) > 0 then"));
  assert.ok(migration.includes("if position('v_shift_only boolean := false;' in v_definition) > 0 then"));
  assert.ok(migration.includes("position('private.clear_academic_history_enrollment_grades(v_enrollment_id)' in v_definition) = 0"));
  assert.ok(migration.includes("position('v_grade_count := v_grade_count + 1;' in v_definition) = 0"));
});
