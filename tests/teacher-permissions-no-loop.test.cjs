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

test('os controlos de navegação, instalação, actualização e Sync não são bloqueados pelas permissões de negócio', () => {
  const start = app.indexOf('function _sgeBotaoEssencial');
  const end = app.indexOf('\n}', start) + 2;
  const body = app.slice(start, end);
  for (const id of [
    'sge-mob-menu-btn', 'sge-mob-install-btn', 'sge-mob-refresh-btn',
    'sge-mobile-sync-btn', 'sge-mob-logout-btn', 'sge-desktop-refresh-btn',
    'sge-pwa-install-btn', 'sge-pwa-dismiss-btn'
  ]) assert.match(body, new RegExp(id));
  assert.match(body, /\.msid-item/);
  assert.match(body, /\.mob-nav-btn/);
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
  assert.doesNotMatch(body, /if \(existingSidebar && existingOverlay\)[\s\S]{0,900}?return;/);
});

test('a reconstrução móvel não depende de uma topbar anterior nem termina antes de criar os controlos', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.match(body, /existingTopbar\.remove\(\)/);
  assert.match(body, /existingSidebar\.remove\(\)/);
  assert.match(body, /existingOverlay\.remove\(\)/);
  assert.doesNotMatch(body, /existingSidebar && existingOverlay[\s\S]{0,900}?return;/);
  assert.match(body, /topbar\.appendChild\(syncBtn\)/);
});

test('o menu lateral, instalação, actualização e Sync são criados na topbar móvel', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  for (const id of ['sge-mob-menu-btn', 'sge-mob-install-btn', 'sge-mob-refresh-btn', 'sge-mobile-sync-btn']) {
    assert.match(body, new RegExp(id));
  }
  assert.match(mobile, /const instructions = 'Para instalar o SGE:/);
  assert.match(body, /if \(menuButton\) menuButton\.addEventListener/);
  assert.match(body, /if \(refreshButton\) refreshButton\.addEventListener/);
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


test('os controlos móveis ficam acima dos contentores e recebem eventos de toque', () => {
  const start = mobile.indexOf('function _initMobileNav()');
  const end = mobile.indexOf('// ── Activar', start);
  const body = mobile.slice(start, end);
  assert.match(body, /document\.body\.appendChild\(topbar\)/);
  assert.match(body, /z-index:20010!important/);
  assert.match(body, /pointer-events:auto!important/);
  assert.match(body, /button\.disabled = false/);
  assert.match(body, /overlay\.style\.setProperty\('pointer-events', 'none', 'important'\)/);
  assert.match(body, /overlay\.style\.setProperty\('pointer-events', 'auto', 'important'\)/);
  assert.match(body, /z-index', '20012'/);
});


test('a navegação inferior móvel usa os IDs e classes realmente criados pelo JavaScript', () => {
  assert.match(mobile, /#mobile-bottom-nav\{position:fixed!important/);
  assert.match(mobile, /#mobile-bottom-nav \.mob-nav-btn/);
  assert.match(mobile, /z-index:20000!important;pointer-events:auto!important/);
  assert.match(mobile, /botNav\.id = 'mobile-bottom-nav'/);
  assert.match(mobile, /class="mob-nav-btn/);
});


test('as abas explicitamente autorizadas no Controlo de Acessos não exigem atribuição de Director de Turma', () => {
  const start = app.indexOf('function _sgeTeacherCanAccessDirectorTab');
  const end = app.indexOf('\n}', start) + 2;
  const body = app.slice(start, end);
  assert.match(body, /getPermTabsAcesso\(\)\.includes\(tab\)/);
  assert.doesNotMatch(body, /DIRECTOR_ONLY_TABS/);
  assert.doesNotMatch(body, /_sgeGetTeacherDirectorAssignments\(target\)\.length/);
  const applyStart = app.indexOf('function aplicarPermissoesParaProfessor()');
  const applyEnd = app.indexOf('\n}\n\n// Botões sem', applyStart);
  assert.match(app.slice(applyStart, applyEnd), /atualizarVisibilidadeSecoesNav\(\)/);
});

test('a barra inferior mobile não contém um segundo botão para abrir o menu lateral', () => {
  const start = mobile.indexOf('const botItems = [');
  const end = mobile.indexOf('];', start) + 2;
  const items = mobile.slice(start, end);
  assert.doesNotMatch(items, /tab:\s*['"]more['"]/);
  assert.doesNotMatch(items, /lbl:\s*['"]Mais['"]/);
  const clickStart = mobile.indexOf("botNav.querySelectorAll('.mob-nav-btn[data-mob-tab]')");
  const clickEnd = mobile.indexOf("sidebar.querySelectorAll('.msid-tdot", clickStart);
  assert.doesNotMatch(mobile.slice(clickStart, clickEnd), /openNav\(\)/);
});


test('a selecção de alunos dos Termos respeita a permissão explícita da aba', () => {
  const loadStart = app.indexOf('async function loadTermos()');
  const previewStart = app.indexOf('async function previewTermo(', loadStart);
  const loadBody = app.slice(loadStart, previewStart);
  const previewEnd = app.indexOf('\n}', previewStart) + 2;
  const previewBody = app.slice(previewStart, previewEnd);
  assert.match(loadBody, /_sgeTeacherCanAccessDirectorTab\('termos'\)/);
  assert.doesNotMatch(loadBody, /_sgeFilterStudentsForDirector/);
  assert.doesNotMatch(previewBody, /_sgeTeacherIsDirectorOfClass/);
  assert.match(loadBody, /querySelectorAll\('\.btn-ter'\)/);
  assert.match(loadBody, /previewTermo\(alunos\[0\]\.id\)/);
});
