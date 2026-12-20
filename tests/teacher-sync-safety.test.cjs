'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html'), 'utf8');
const authConfig = html.match(/auth:\\{[^}]+\\}/);
assert.ok(authConfig, 'Configuração de autenticação Supabase não encontrada.');

test('o arranque não executa consultas nem refresh automático ao Supabase', () => {
  const startAt = html.indexOf('async function start(){');
  const endAt = html.indexOf('const syncButton=btn();', startAt);
  assert.ok(startAt >= 0 && endAt > startAt, 'Função start() não encontrada.');
  const start = html.slice(startAt, endAt);
  assert.doesNotMatch(start, /client\\.from\\(|client\\.functions\\.invoke\\(|client\\.auth\\.getSession\\(/);
  assert.match(authConfig[0], /autoRefreshToken:false/);
  assert.match(authConfig[0], /detectSessionInUrl:false/);
});

test('a validação remota só é chamada pelo botão de sincronização manual', () => {
  const handlerAt = html.indexOf('const syncButton=btn();');
  const startAt = html.indexOf('async function start(){');
  const handler = html.slice(handlerAt, html.indexOf('start().catch', handlerAt));
  assert.match(handler, /await validateRemoteAccess\\(\\)/);
  assert.match(handler, /await refreshRemote\\(\\)/);
  assert.ok(handler.indexOf('await refreshRemote()') < handler.indexOf('await saveRemote({manual:true})'),
    'A lista central deve ser consultada antes de enviar dados locais.');
  assert.equal((html.match(/await validateRemoteAccess\\(\\)/g) || []).length, 1);
  assert.ok(startAt >= 0);
});

test('o envio bloqueia listas locais vazias ou inválidas', () => {
  assert.match(html, /if\\(!Array\\.isArray\\(DB\\.profs\\)\\|\\|DB\\.profs\\.length===0\\)throw new Error/);
});

test('refreshRemote comunica falha e impede o envio subsequente', () => {
  const at = html.indexOf('async function refreshRemote(){');
  const end = html.indexOf('window.__SGE_TEACHERS_QUEUE_SYNC', at);
  assert.ok(at >= 0 && end > at, 'refreshRemote() não encontrada.');
  const fn = html.slice(at, end);
  assert.match(fn, /return true;/);
  assert.match(fn, /return false;/);
});
