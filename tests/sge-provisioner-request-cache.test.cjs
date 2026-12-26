'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/sge-database-provisioner/index.ts'), 'utf8');
const client = fs.readFileSync(path.join(root, 'js/sge-database-manager.js'), 'utf8');

test('configuração e segredos Vault são reutilizados dentro do mesmo pedido', () => {
  assert.match(edge, /const REQUEST_CONTEXT = Symbol/);
  assert.match(edge, /secrets: new Map<string, Promise<string>>\(\)/);
  assert.match(edge, /const cached = context\?\.secrets\.get\(id\)/);
  assert.match(edge, /context\.secrets\.set\(id, pending\)/);
  assert.match(edge, /accessToken: null as Promise<string> \| null/);
  assert.match(edge, /if \(context\.accessToken\) return await context\.accessToken/);
  assert.match(edge, /bindRequestConfig\(connection, config\)/);
});

test('status, connect e instalação Auth reutilizam a configuração já lida no pedido', () => {
  assert.match(edge, /async function getStatus\(userId: string, config: Json \| null\)/);
  assert.match(edge, /getStatus\(user\.id, config\)/);
  assert.match(edge, /startOAuth\(req, user\.id, config\)/);
  assert.match(edge, /requestContext\(connection\)\.config \|\| await requireConfigured\(\)/);
  assert.match(edge, /const config = context\.config \|\| await requireConfigured\(\)/);
});

test('o refresh OAuth reutiliza token e segredos e preserva a rotação do refresh token', () => {
  assert.match(edge, /const pendingAccessToken = \(async \(\) =>/);
  assert.match(edge, /context\.accessToken = pendingAccessToken/);
  assert.match(edge, /readSecret\(connection\.refresh_token_secret_id, connection\)/);
  assert.match(edge, /await updateSecret\(connection\.refresh_token_secret_id, data\.refresh_token\)/);
  assert.match(edge, /context\.secrets\.set\(connection\.access_token_secret_id/);
});

test('o polling do provisioner usa backoff, suspende em separador oculto e tem limite', () => {
  assert.match(client, /let pollingDelay = 2500/);
  assert.match(client, /pollingDelay = Math\.min\(pollingDelay \* 2, 10000\)/);
  assert.match(client, /!document\.hidden/);
  assert.match(client, /pollingMaxMs = 5 \* 60 \* 1000/);
  assert.match(client, /A consulta automática foi suspensa porque o separador ficou oculto/);
  assert.match(client, /A consulta automática atingiu o limite de 5 minutos/);
});

test('os estados HTTP 401, 403, 404, 409 e 500 mantêm semântica explícita', () => {
  assert.match(edge, /Sessão SGE inválida ou expirada\.", 401/);
  assert.match(edge, /Administrador VIP activo pode gerir projectos Supabase\.", 403/);
  assert.match(edge, /Ligação Supabase não encontrada ou revogada\.", 404/);
  assert.match(edge, /integração OAuth Supabase ainda não está configurada\.", 409/);
  assert.match(edge, /Number\(\(error as any\)\?\.status\) \|\| 500/);
  assert.match(edge, /status >= 500 \? "O provisionador encontrou um erro/);
});

test('erros 5xx ficam diagnosticáveis sem expor tokens ou segredos', () => {
  assert.match(edge, /function safeErrorDiagnostic\(error: unknown\)/);
  assert.match(edge, /Bearer\s+\[redacted\]/);
  assert.match(edge, /client_secret\|secret_key\|secret\|password\|authorization\|code_verifier/);
  assert.match(edge, /if \(status >= 500\) \{[\s\S]*console\.error/);
  assert.match(edge, /OAuth callback failed/);
  assert.match(edge, /message: safeErrorDiagnostic\(error\)/);
});

test('diagnósticos redigem Basic Authorization e segredos em JSON ou texto', () => {
  assert.match(edge, /Basic\\s\+\[A-Za-z0-9\+\/=._-\]\+/);
  assert.match(edge, /\(\["']\?\(\?:access_token\|refresh_token\|client_secret\|secret_key\|secret\|password\|authorization\|code_verifier\|authorization_code\|oauth_code\|api_key\|apikey\|private_key\)/);
});

test('o refresh token rotativo fica actualizado na cache logo após a primeira escrita Vault', () => {
  const refreshWrite = edge.indexOf('await updateSecret(connection.refresh_token_secret_id, data.refresh_token)');
  const refreshCache = edge.indexOf('context.secrets.set(connection.refresh_token_secret_id, Promise.resolve(String(data.refresh_token)))');
  const accessWrite = edge.indexOf('await updateSecret(connection.access_token_secret_id, data.access_token)');
  assert.ok(refreshWrite >= 0 && refreshCache > refreshWrite && accessWrite > refreshCache);
});

test('a sanitização real remove Basic, Bearer, client secrets e verificadores OAuth', () => {
  const start = edge.indexOf('function safeErrorDiagnostic(error: unknown)');
  const end = edge.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start);
  const source = edge.slice(start, end).replace('function safeErrorDiagnostic(error: unknown)', 'function safeErrorDiagnostic(error)');
  const sanitize = new Function('error', source + '; return safeErrorDiagnostic(error);');
  const message = 'Authorization: Basic dXNlcjpzZWNyZXQ Bearer eyJhbGciOi... {"client_secret":"secret-value","code_verifier":"verifier-value","api_key":"api-value"}';
  const result = sanitize(new Error(message));
  for (const secret of ['dXNlcjpzZWNyZXQ', 'eyJhbGciOi', 'secret-value', 'verifier-value', 'api-value']) {
    assert.equal(result.includes(secret), false);
  }
});
