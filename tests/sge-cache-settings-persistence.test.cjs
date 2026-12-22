'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

function section(startMarker, endMarker) {
  const start = app.indexOf(startMarker);
  const end = app.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'Secção não encontrada: ' + startMarker);
  return app.slice(start, end);
}

test('a limpeza apaga apenas armazenamento e caches identificados como pertencentes ao SGE', () => {
  const fn = section('async function limparDadosNavegacao()', '// ========== RESET GLOBAL DO SISTEMA');
  assert.match(fn, /indexedDB\.deleteDatabase\(dbName\)/);
  assert.match(fn, /const dbName = 'SGEv4_MCN_rqmkhnzuovpcgrsbbcdm'/);
  assert.match(fn, /cacheNames\.filter\(name => \/\^sge-\/i\.test\(name\)\)/);
  assert.match(fn, /protectedKeys\.has\(key\)/);
  assert.match(fn, /protectedKeys\.has\(name\)/);
  assert.match(fn, /A base de dados Supabase, a sessão de autenticação e os dados de outros sites não serão afectados/);
  assert.doesNotMatch(fn, /caches\.keys\(\)[\s\S]*?caches\.delete\(name\)[\s\S]*?filter\(name => !/);
  assert.doesNotMatch(fn, /localStorage\.clear\(|sessionStorage\.clear\(|caches\.delete\(name\)[\s\S]*?\.unregister\(/);
  assert.doesNotMatch(fn, /indexedDB\.deleteDatabase\('SGEv4'\)/);
  assert.doesNotMatch(fn, /window\._SB\.terminate/);
});

test('a gravação das definições usa o cliente Supabase real e só retira o estado pendente após confirmação', () => {
  const fn = section('async function saveCfg()', '// ========== SUPABASE ==========');
  assert.match(fn, /const supabaseClient = cliente && \(cliente\._client/);
  assert.match(fn, /\.from\('cfg'\)\s*\.upsert\(\{ id:'main', data:cfgCloud \}, \{ onConflict:'id' \}\)/);
  assert.match(fn, /_syncPending:true/);
  assert.match(fn, /await dbPut\('cfg', \{ \.\.\.cfgLocal, _syncPending:false \}\)/);
  assert.match(fn, /Supabase não confirmou a gravação em cfg\/main/);
  assert.doesNotMatch(fn, /cliente\.setDoc\(/);
});

test('a remoção da insígnia aguarda a gravação e restaura a pré-visualização em caso de falha', () => {
  const fn = section("const btnSigRm = document.getElementById('btn-sig-rm');", "const btnAddDt = document.getElementById('btn-add-dt');");
  assert.match(fn, /async \(\)=>/);
  assert.match(fn, /await saveCfg\(\)/);
  assert.match(fn, /S\.insignia = insigniaAnterior/);
  assert.match(fn, /Não foi possível remover a insígnia na base de dados/);
});
