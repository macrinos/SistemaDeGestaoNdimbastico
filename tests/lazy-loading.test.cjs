'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('o carregador leve é executado antes do app e os módulos opcionais saem do arranque', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('js/sge-lazy-loader.js') > -1);
  assert.ok(html.indexOf('js/sge-lazy-loader.js') < html.indexOf('js/app.js'));
  assert.ok(html.includes('xlsx.full.min.js'), 'XLSX mantém disponibilidade global para operações legadas e offline');
  assert.ok(html.includes('jszip.min.js'), 'JSZip mantém disponibilidade global para operações legadas e offline');
  for (const file of [
    'certificados-docx.js', 'certificados.js', 'pauta-xlsm-engine.js',
    'documents-models.js', 'print-templates-78.js',
    'pauta-trimestral-template-print.js', 'statistics-school-report.js',
    'statistics-model-78.js', 'academic-history-matching.js',
    'academic-history-xlsm.js', 'academic-history.js',
    'sge-import-modelo.js', 'sge-user-admin.js', 'utils.js', 'academic-year-lifecycle.js'
  ]) {
    assert.equal(html.includes('src="js/' + file), false, file + ' não deve carregar no arranque');
    assert.equal(html.includes('src="/js/' + file), false, file + ' não deve carregar no arranque');
  }
});

test('os módulos documentais e estatísticos são associados às secções certas', () => {
  const lazy = read('js/sge-lazy-loader.js');
  for (const tab of [
    'minipautas:', 'pautastrim:', 'pautageral:', 'boletim:',
    'termos:', 'cartao:', 'historicoescolar:', 'certificados:',
    'estatistica:', 'definicoes:', 'users:'
  ]) assert.ok(lazy.includes(tab), 'mapeamento em falta: ' + tab);
  assert.match(lazy, /pautastrim:[\s\S]*pauta-trimestral-template-print/);
  assert.match(lazy, /estatistica:[\s\S]*statistics-school-report\.js[\s\S]*statistics-model-78\.js/);
  assert.match(lazy, /users:[\s\S]*utils\.js[\s\S]*sge-user-admin\.js/);
});

test('os motores pesados de importação só carregam quando o utilizador os solicita', () => {
  const lazy = read('js/sge-lazy-loader.js');
  assert.match(lazy, /#btn-imp-modelo/);
  assert.match(lazy, /#btn-gerar-pauta-xlsm/);
  assert.match(lazy, /#btn-concluir-ano, #btn-concluir-ano-def, #btn-consultar-arquivos-anuais/);
  assert.match(lazy, /loadFeature\('pauta-xlsm', \[\.\.\.HISTORY, 'js\/pauta-xlsm-engine\.js/);
  assert.match(lazy, /loadFeature\('import-modelo', \['js\/sge-import-modelo\.js/);
  assert.match(lazy, /\.al-history-btn, \.btn-consultar-historico/);
});

test('a secção só inicializa depois do módulo e ignora respostas de navegação antigas', () => {
  const app = read('js/app.js');
  assert.match(app, /const pending = lazy && typeof lazy\.loadTab === 'function' \? lazy\.loadTab\(n\) : null/);
  assert.match(app, /pending\.then\(\(\) => \{[\s\S]*?_carregarTab\(n\)/);
  assert.match(app, /request !== _sgeLazyTabRequest/);
  assert.match(app, /if \(pane && !pane\.classList\.contains\('active'\)\) return/);
});

test('Histórico Escolar aplica o patch de certificados mesmo quando é carregado primeiro', () => {
  const history = read('js/academic-history.js');
  assert.match(history, /sge-certificados-ready[\\s\\S]*patchCertificateCalc\\(\\)/);
});

test('certificados suporta inicialização depois de DOMContentLoaded', () => {
  const cert = read('js/certificados.js');
  assert.match(cert, /function _sgeInitCertificadosSettings\(\)/);
  assert.match(cert, /if \(document\.readyState === 'loading'\)[\s\S]*?else \{\s*_sgeInitCertificadosSettings\(\);/);
});

test('Service Worker muda de versão para disponibilizar o novo carregador', () => {
  const sw = read('sw.js');
  assert.match(sw, /sge-v6\.32-lazy-history-cert-patch-20261222/);
});
