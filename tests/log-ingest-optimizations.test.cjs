'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('listener global das Mini-Pautas aguarda sessão autenticada antes de consultar cfg', () => {
  const source = read('js/app.js');
  const start = source.indexOf('(function _initBloqueioEdicaoMiniPautas()');
  const end = source.indexOf('// BLOQUEIO DE DESISTIDOS', start);
  assert.ok(start >= 0 && end > start, 'bloco do listener global encontrado');
  const block = source.slice(start, end);
  const sessionCheck = block.indexOf('await client.auth.getSession()');
  const remoteListener = block.indexOf('unsubscribe = _onSnap(');
  assert.ok(sessionCheck >= 0 && remoteListener > sessionCheck, 'a sessão tem de ser confirmada antes do listener remoto');
  assert.match(block, /client\.auth\.onAuthStateChange/);
  assert.match(block, /if \(!session\) \{[\s\S]*?listenerStarting = false;\s*return;/);
  assert.match(block, /if \(typeof unsubscribe === 'function'\)[\s\S]*?unsubscribe = null;/);
});

test('arranque Supabase não faz uma segunda leitura remota de cfg só para testar conectividade', () => {
  const source = read('js/supabase-init.js');
  assert.match(source, /rpc\('sge_get_reset_generation'\)/);
  assert.doesNotMatch(source, /_testarLigacaoSupabase/);
  assert.doesNotMatch(source, /from\('cfg'\)\.select\('id'\)\.limit\(1\)/);
});

test('scripts alterados e Service Worker recebem versões novas de cache', () => {
  const index = read('index.html');
  const sw = read('sw.js');
  assert.match(index, /supabase-init\.js\?v=log-ingest-auth-gate-20261224/);
  assert.match(index, /app\.js\?v=[^"]*log-ingest-optimizations-20261224/);
  assert.match(sw, /SW_VERSION\s*=\s*'[^']*log-ingest-20261224[^']*'/);
});

test('painel de professores reutiliza a cache de 10 segundos do bloqueio de notas', () => {
  const source = read('js/app.js');
  const start = source.indexOf('async function decorar(el, profs)');
  const end = source.indexOf('async function aplicar(botao, novo, mensagem)', start);
  assert.ok(start >= 0 && end > start, 'função de apresentação dos controlos encontrada');
  const block = source.slice(start, end);
  assert.match(source, /const VALIDADE = 10000/);
  assert.match(block, /await ler\(false\)/);
  assert.doesNotMatch(block, /await ler\(true\)/);
});

test('bloqueio de notas não consulta cfg sem sessão autenticada', () => {
  const source = read('js/app.js');
  const start = source.indexOf('async function ler(forcar)');
  const end = source.indexOf('async function gravar(novo)', start);
  assert.ok(start >= 0 && end > start, 'função de leitura do bloqueio encontrada');
  const block = source.slice(start, end);
  assert.match(block, /raw\.auth\.getSession\(\)/);
  assert.match(block, /if \(!sessionData \|\| !sessionData\.session\) \{ estado = lerCache\(\); return estado; \}/);
  assert.ok(block.indexOf('raw.auth.getSession()') < block.indexOf("raw.from('cfg')"));
});
test('listener Mini-Pautas cancela arranque se a sessão terminar durante getSession', () => {
  const source = read('js/app.js');
  const start = source.indexOf('(function _initBloqueioEdicaoMiniPautas()');
  const end = source.indexOf('// BLOQUEIO DE DESISTIDOS', start);
  assert.ok(start >= 0 && end > start, 'bloco do listener encontrado');
  const block = source.slice(start, end);
  assert.match(block, /authSubscription = null, authRevision = 0/);
  assert.match(block, /authRevision\+\+/);
  assert.match(block, /const attemptRevision = authRevision/);
  assert.match(block, /if \(attemptRevision !== authRevision\) return/);
  assert.ok(block.indexOf('if (attemptRevision !== authRevision) return') > block.indexOf('await client.auth.getSession()'));
});
