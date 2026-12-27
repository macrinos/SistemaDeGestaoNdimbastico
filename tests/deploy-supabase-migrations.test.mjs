import test from "node:test";
import assert from "node:assert/strict";
import { parseDatabaseTargets, deployDatabaseTargets } from "../scripts/deploy_supabase_migrations.mjs";

const validTargets = [
  { name: "milca", url: "postgresql://postgres:secret@db.example-one.supabase.co:5432/postgres?sslmode=require" },
  { name: "mcn", url: "postgresql://postgres:secret@db.example-two.supabase.co:5432/postgres?sslmode=require" }
];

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

test("faz pré-validação de todos os destinos antes de aplicar qualquer migração", () => {
  const calls = [];
  const runner = (_bin, args) => {
    calls.push(args);
    return { status: calls.length === 1 ? 1 : 0, stdout: "", stderr: "" };
  };
  assert.throws(() => deployDatabaseTargets(validTargets, runner), /Pré-validação/);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((args) => args.includes("--dry-run")));
  assert.ok(calls.every((args) => !args.includes("--yes")));
});

test("só aplica depois de todos os dry-runs passarem", () => {
  const calls = [];
  const runner = (_bin, args) => {
    calls.push(args);
    return { status: 0, stdout: "", stderr: "" };
  };
  deployDatabaseTargets(validTargets, runner);
  assert.equal(calls.length, 4);
  assert.ok(calls.slice(0, 2).every((args) => args.includes("--dry-run")));
  assert.ok(calls.slice(2).every((args) => args.includes("--yes") && !args.includes("--dry-run")));
});

test("selecciona cada base pelo argumento --remote com a URL exacta", () => {
  const calls = [];
  const runner = (_bin, args) => {
    calls.push(args);
    return { status: 0, stdout: "", stderr: "" };
  };
  deployDatabaseTargets(validTargets, runner);
  for (const target of validTargets) {
    assert.ok(calls.some((args) => args.includes(`--remote=${target.url}`)));
  }
});

test("tenta as restantes bases se uma aplicação falhar", () => {
  const calls = [];
  const runner = (_bin, args) => {
    calls.push(args);
    const isApply = args.includes("--yes");
    const isFirstTarget = args.some((arg) => arg.includes("db.example-one"));
    return { status: isApply && isFirstTarget ? 1 : 0, stdout: "", stderr: "" };
  };
  assert.throws(() => deployDatabaseTargets(validTargets, runner), /milca/);
  assert.equal(calls.length, 4);
});
