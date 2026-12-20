'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Realtime regista o listener antes de abrir o canal', () => {
  const source = read('js/supabase-init.js');
  const register = source.indexOf('entry.listeners.set(listenId');
  const connect = source.indexOf('entry.connect();', register);
  assert.ok(register >= 0 && connect > register, 'o listener tem de existir antes de _connect()');
  assert.match(source, /entry\.connect = _connect/);
});

test('falha de leitura remota não é convertida em colecção vazia', () => {
  const source = read('js/sge-sync.js');
  assert.match(source, /Não foi possível carregar/);
  assert.match(source, /remoteTs > localTs/);
  assert.match(source, /if \(local\._syncPending\) continue/);
  assert.doesNotMatch(source, /catch\(e\)\s*\{\s*console\.warn\('\[SGE-SYNC\] Erro ao buscar',[\s\S]*?return \{ docs: \[\] \}/);
});

test('mobile disponibiliza sincronização manual através do serviço central', () => {
  const source = read('js/mobile.js');
  assert.match(source, /sge-mobile-sync-btn/);
  assert.match(source, /service\.sincronizarTudo\(\{ silent: false \}\)/);
  assert.match(source, /service\.flushPendentes\(false\)/);
});

test('módulo de professores não tenta publicar uma lista local vazia', () => {
  const source = read('Sistema_Gestao_Professores (11).html');
  assert.match(source, /if\(!Array\.isArray\(DB\.profs\)\|\|DB\.profs\.length===0\)/);
  assert.match(source, /Nenhum dado foi enviado nem apagado/);
});

test('migration activa Realtime apenas nas tabelas operacionais previstas', () => {
  const source = read('supabase/migrations/20261220103052_enable_sge_realtime_publication.sql');
  for (const table of ['alunos', 'notas', 'users', 'cfg', 'config']) assert.ok(source.includes(table));
  assert.match(source, /pg_publication_tables/);
});
