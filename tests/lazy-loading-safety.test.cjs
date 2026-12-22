'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('XLSX, JSZip e Chart.js não são descarregados no arranque inicial', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<script[^>]+(?:xlsx\.full|Chart\.js|jszip)[^>]*>/i);
  assert.match(html, /sge-lazy-loader\.js\?v=tab-modules-v5/);
  assert.match(html, /app\.js\?v=lazy-tab-modules-v4-note-cache-scope-20261222/);
});

test('bibliotecas Excel e ZIP são carregadas apenas nos separadores e operações que as utilizam', () => {
  const loader = read('js/sge-lazy-loader.js');
  assert.match(loader, /const XLSX_LIB = \['https:\/\/cdn\.sheetjs\.com\/xlsx-0\.20\.3/);
  assert.match(loader, /const JSZIP_LIB = \['https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/jszip\/3\.10\.1/);
  for (const tab of ['matricula', 'alunos', 'dados', 'minipautas', 'pautastrim', 'pautageral', 'termos', 'historico', 'historicoescolar', 'certificados', 'estatistica']) {
    assert.match(loader, new RegExp('\\b' + tab + ':'));
  }
  assert.match(loader, /loadFeature\('import-modelo', \[\.\.\.XLSX_LIB, \.\.\.JSZIP_LIB/);
  assert.match(loader, /loadFeature\('pauta-xlsm', \[\.\.\.HISTORY, \.\.\.JSZIP_LIB/);
  assert.match(loader, /const CERTIFICATES = \[[\s\S]*?\.\.\.XLSX_LIB,[\s\S]*?\.\.\.JSZIP_LIB/);
  assert.match(loader, /definicoes: \[\.\.\.DOCS, \.\.\.CERTIFICATE_MODULES\]/);
  assert.match(loader, /users: \[\.\.\.JSZIP_LIB, 'js\/utils\.js', 'js\/sge-user-admin\.js'\]/);
  assert.match(loader, /pautastrim: \[\.\.\.XLSX_LIB, \.\.\.JSZIP_LIB/);
  assert.match(loader, /const YEAR_LIFECYCLE = \[\.\.\.JSZIP_LIB, 'js\/academic-year-lifecycle\.js/);
  assert.match(loader, /const MIGRATION_PATCH = \['js\/sge-migration-patch\.js/);
  assert.match(loader, /#btn-migrar-xlsm[\s\S]*#btn-paste-notas[\s\S]*#btn-pn-import/);
  assert.match(loader, /loadFeature\(feature, sources\)/);
  assert.match(loader, /#btn-imp-excel[\s\S]*#btn-exp-conf-docx/);
  assert.match(loader, /#btn-imp-notas-escolher/);
  assert.match(read('js/app.js'), /btn-imp-notas-escolher[\s\S]*iniciarSeleccaoFicheiroNotas/);
  assert.match(loader, /const libraries = withZip \? \[\.\.\.XLSX_LIB, \.\.\.JSZIP_LIB\] : XLSX_LIB/);
  assert.match(loader, /loadFeature\(feature, libraries\)/);
  assert.match(loader, /#ah-import-btn[\s\S]*#ah-generate-report/);
  assert.match(loader, /#btn-certificados-zip[\s\S]*#btn-exportar-certificado-docx[\s\S]*#btn-mapa-credenciais-professores/);
  assert.match(loader, /loadFeature\('zip-action', JSZIP_LIB\)/);
  assert.doesNotMatch(loader.slice(loader.indexOf('Operações Excel'), loader.indexOf('Exportações DOCX\/ZIP')), /btn-mapa-credenciais|btn-exportar-certificado-docx/);
});

test('falha ou lentidão do CDN não bloqueia a abertura da secção Local-First', () => {
  const loader = read('js/sge-lazy-loader.js');
  assert.ok(loader.includes('const isExternal = src =>'));
  assert.ok(loader.includes('const external = sources.filter(isExternal)'));
  assert.ok(loader.includes('const modules = sources.filter(src => !isExternal(src)'));
  assert.match(loader, /Biblioteca opcional indisponível/);
  assert.match(loader, /Promise\.race\(\[[\s\S]*?setTimeout\(resolve, 1200\)/);
});

test('Gestão do Ano Lectivo tem um único ponto de carregamento e repete o clique original', () => {
  const loader = read('js/sge-lazy-loader.js');
  assert.equal((loader.match(/loadFeature\('year-lifecycle'/g) || []).length, 1);
  assert.match(loader, /const YEAR_LIFECYCLE = \[\.\.\.JSZIP_LIB, 'js\/academic-year-lifecycle\.js\?/);
  assert.match(loader, /pautastrim: \[\.\.\.XLSX_LIB, \.\.\.JSZIP_LIB/);
  assert.match(loader, /users: \[\.\.\.JSZIP_LIB, 'js\/utils\.js'/);
  assert.match(loader, /#btn-print-pt, #btn-print-all-pt, #btn-certificados-zip/);
  assert.match(loader, /#btn-migrar-xlsm/);
  assert.match(loader, /button\.isConnected\) button\.click\(\)/);
  assert.doesNotMatch(loader, /loadFeature\('academic-year'/);
  assert.doesNotMatch(read('index.html'), /academic-year-lifecycle\.js/);
});

test('Chart.js é carregado em segundo plano no Painel e antes da Estatística, sem bloquear os cálculos se falhar', () => {
  const app = read('js/app.js');
  const dashboard = app.slice(app.indexOf('async function loadDash()'), app.indexOf('function destroyChart'));
  const statistics = app.slice(app.indexOf('async function loadEst()'), app.indexOf('function toggleEstChart'));
  assert.match(dashboard, /await loadCharts\(\)/);
  assert.match(dashboard, /renderDashCharts\(alunos, notas\)/);
  assert.match(statistics, /await loadCharts\(\)/);
  assert.match(statistics, /typeof Chart === 'function' && ct1/);
  assert.match(statistics, /typeof Chart === 'function' && ctEv/);
  assert.match(statistics, /typeof Chart === 'function' && ct2/);
  assert.match(statistics, /typeof Chart === 'function' && ctH/);
  assert.match(read('js/sge-lazy-loader.js'), /loadCharts: \(\) => loadFeature\('charts', CHARTS\)/);
});

test('Service Worker renova a cache dos módulos e bibliotecas diferidos', () => {
  const sw = read('sw.js');
  assert.match(sw, /sge-v6\.39-note-sync-v3-hardening-20261222/);
});
