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

test('a navegação móvel reconstrói uma topbar parcial sem terminar antes dos controlos', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(body, /existingTopbar.remove()/);
  assert.match(body, /existingSidebar.remove()/);
  assert.match(body, /existingOverlay.remove()/);
  assert.doesNotMatch(body, /if (existingSidebar && existingOverlay)[sS]{0,900}?return;/);
});

test('os controlos do menu móvel são ligados com verificações de existência', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.match(body, /if \(menuButton\) menuButton\.addEventListener/);
  assert.match(body, /if \(closeButton\) closeButton\.addEventListener/);
  assert.match(body, /existingMenuButton\.dataset\.sgeBound/);
});


test('a topbar móvel contém menu, instalação e actualização visíveis', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.match(body, /sge-mob-menu-btn/);
  assert.match(body, /sge-mob-install-btn/);
  assert.match(body, /sge-mob-refresh-btn/);
  assert.match(body, /sge-mob-install-btn/);
  assert.match(body, /topbar.appendChild(syncBtn)/);
  assert.match(body, /sge-mobile-sync-btn/);
  assert.match(mobile, /const instructions = 'Para instalar o SGE:/);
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
