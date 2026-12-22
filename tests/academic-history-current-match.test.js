const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const matching = require('../js/academic-history-matching.js');
const source = fs.readFileSync(path.join(__dirname, '../js/academic-history.js'), 'utf8');
const window = { S: { ano: '2026/2027' }, currentUser: { role: 'admin' }, addEventListener() {}, AcademicHistoryMatching: matching };
const document = { addEventListener() {}, getElementById() { return null; } };
vm.runInNewContext(source, { window, document, navigator: { onLine: true }, console, setTimeout() { return 0; }, clearTimeout() {}, Uint8Array, crypto: globalThis.crypto }, { filename: 'academic-history.js' });
const { buildCurrentIndex, matchCurrentFast } = window.AcademicHistory;

const roster = names => names.map((nome, i) => ({ id: 'a' + i, nome }));

test('lista completa: irmãos com apelidos iguais não aparecem para revisão', () => {
  const index = buildCurrentIndex(roster(['Fabião Ernesto Ndimba Salvador']), true);
  assert.equal(matchCurrentFast('Macrino Gregório Ndimba Salvador', index).decision, 'no_candidate');
});

test('lista completa: abreviatura compatível e erro único associam sem revisão', () => {
  const index = buildCurrentIndex(roster(['Macrino Gregório Ndimba Salvador', 'Ana Maria de Carvalho']), true);
  const abbreviated = matchCurrentFast('Macrino Gregório N. Salvador', index);
  assert.equal(abbreviated.decision, 'auto_link');
  assert.equal(abbreviated.student.id, 'a0');
  assert.equal(matchCurrentFast('Ana maria di Carvalo', index).decision, 'auto_link');
});

test('lista completa: mesmo primeiro nome com nomes a mais ou a menos vai para revisão', () => {
  const index = buildCurrentIndex(roster(['Jairo Bernardo Jessé']), true);
  const result = matchCurrentFast('Jairo Jessé', index);
  assert.equal(result.decision, 'manual_review');
  assert.equal(result.candidates.length, 1);
});

test('lista completa: primeiro nome diferente (mesmo parecido) não é candidato', () => {
  const index = buildCurrentIndex(roster(['Maria Silva Costa']), true);
  assert.equal(matchCurrentFast('Marta Silva Costa', index).decision, 'no_candidate');
});

test('interface de revisão: sem botão de criar identidade nem associação a identidades históricas', () => {
  const src = fs.readFileSync(path.join(__dirname, '../js/academic-history.js'), 'utf8');
  assert.doesNotMatch(src, /ah-new/);
  assert.doesNotMatch(src, /action:'create_new'|save\('create_new'\)/);
  assert.doesNotMatch(src, /value:'history:'|kind==='history'|auto_link_history/);
});

test('homónimos exactos na lista actual exigem revisão', () => {
  const index = buildCurrentIndex(roster(['Ana Maria Silva', 'ANA MARIA SILVA']), true);
  assert.equal(matchCurrentFast('Ana Maria Silva', index).decision, 'manual_review');
});

test('lista incompleta nunca associa nem rejeita automaticamente', () => {
  const index = buildCurrentIndex(roster(['Ana Maria Silva']), false);
  assert.equal(matchCurrentFast('Ana Maria Silva', index).decision, 'manual_review');
  assert.equal(matchCurrentFast('Paulo Jorge Costa', index).decision, 'unavailable');
});

test('nome de origem vazio é mantido para revisão', () => {
  assert.equal(matchCurrentFast('  ', buildCurrentIndex(roster(['Ana Maria Silva']), true)).decision, 'manual_review');
});

test('desempenho: 2.800 linhas contra 1.500 alunos actuais', () => {
  const firsts = ['Ana', 'Paulo', 'Maria', 'João', 'Carlos', 'Isabel', 'Pedro', 'Rita', 'Luís', 'Sofia'];
  const mids = ['Manuel', 'Jorge', 'Paula', 'Augusto', 'Teresa', 'Miguel', 'Cândida', 'Domingos'];
  const lasts = ['Silva', 'Costa', 'Ndimba', 'Salvador', 'Kiala', 'Fernandes', 'Gomes', 'Tavares', 'Lopes', 'Neto'];
  const names = [];
  for (let i = 0; names.length < 1500; i += 1) {
    names.push(`${firsts[i % 10]} ${mids[(i * 3) % 8]} ${mids[(i * 5 + 1) % 8]} ${lasts[(i * 7) % 10]} ${i}`);
  }
  const index = buildCurrentIndex(roster(names), true);
  const started = Date.now();
  for (let i = 0; i < 2800; i += 1) matchCurrentFast(names[i % 1500].replace(/ \d+$/, ' ' + (i + 5000)), index);
  assert.ok(Date.now() - started < 10000, 'a correspondência demorou demasiado: ' + (Date.now() - started) + ' ms');
});
