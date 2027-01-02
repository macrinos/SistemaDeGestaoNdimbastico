const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8').replace(/\r/g, '');

test('o observador do professor não volta a chamar a função que reescreve a página', () => {
  const start = app.indexOf('window._sgeTeacherButtonObserver = new MutationObserver');
  const body = app.slice(start, app.indexOf('.observe(document.body', start));
  assert.ok(start > 0);
  assert.doesNotMatch(body, /aplicarPermissoesParaProfessor\(/);
});

test('a aplicação de botões só altera atributos e estilos', () => {
  const start = app.indexOf('function _sgeAplicarPermissoesBotoes');
  const body = app.slice(start, app.indexOf('\n}\n', start));
  assert.ok(start > 0);
  assert.doesNotMatch(body, /innerHTML|textContent|appendChild|toast|popClasses|popDiscs/);
});

const mobile = fs.readFileSync(require.resolve('../js/mobile.js'), 'utf8').replace(/\\r/g, '');

test('a navegação móvel recupera uma topbar parcial e repõe o botão de menu', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(body, /existingTopbar/);
  assert.match(body, /existingMenuButton = document\.createElement\('button'\)/);
  assert.match(body, /setAttribute\('aria-label', 'Abrir menu lateral'\)/);
  assert.match(body, /existingSidebar && existingOverlay/);
  assert.match(body, /existingTopbar\.remove\(\)/);
});

test('os controlos do menu móvel são ligados com verificações de existência', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.match(body, /if \(menuButton\) menuButton\.addEventListener/);
  assert.match(body, /if \(closeButton\) closeButton\.addEventListener/);
  assert.match(body, /existingMenuButton\.dataset\.sgeBound/);
});


test('a topbar móvel parcial recupera o botão de actualização e mantém o menu visível', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.match(body, /existingRefreshButton = document\.createElement\('button'\)/);
  assert.match(body, /sge-mob-refresh-btn/);
  assert.match(body, /existingMenuButton\.style\.setProperty\('display', 'inline-flex', 'important'\)/);
  assert.match(body, /existingRefreshButton\.dataset\.sgeBound/);
});

test('o computador recupera o botão de actualização e o atalho Ctrl+Shift+R', () => {
  assert.match(mobile, /function _sgeEnsureDesktopRefreshButton\(\)/);
  assert.match(mobile, /sge-desktop-refresh-btn/);
  assert.match(mobile, /event\.ctrlKey && event\.shiftKey/);
  assert.match(mobile, /_sgeMobileForceRefresh/);
});

const indexHtml = fs.readFileSync(require.resolve('../index.html'), 'utf8').replace(/\\r/g, '');

test('o banner PWA mantém os botões Instalar e Agora não visíveis em mobile', () => {
  assert.match(indexHtml, /banner\.style\.bottom = 'calc\(62px \+ env\(safe-area-inset-bottom\) \+ 12px\)'/);
  assert.match(indexHtml, /button\.style\.setProperty\('display', 'inline-flex', 'important'\)/);
  assert.match(indexHtml, /sge-pwa-install-btn/);
  assert.match(indexHtml, /sge-pwa-dismiss-btn/);
});
