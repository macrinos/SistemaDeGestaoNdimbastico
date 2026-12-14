import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const improvements = readFileSync(new URL('../js/melhorias.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
const mobileSource = readFileSync(new URL('../js/mobile.js', import.meta.url), 'utf8');
const mobileListsSource = readFileSync(new URL('../js/mobile-lists.js', import.meta.url), 'utf8');
const redesignCssMarker = '/* ═══════════════════════════════════════════════════════════════════════\n   CABEÇALHO DESKTOP — FASE 2 (769px+)';
const redesignCssStart = styles.indexOf(redesignCssMarker);
assert.ok(redesignCssStart > 0 && styles.slice(0, redesignCssStart).trimEnd().endsWith('@media screen {'), 'Todo o CSS acrescentado no redesign deve estar isolado em @media screen.');
assert.ok(styles.trimEnd().endsWith('}'), 'O bloco global @media screen do redesign deve estar correctamente fechado.');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://sge.test/' });
const { document, Event } = dom.window;

// Registar e desligar os MutationObservers dos módulos testados antes de fechar cada JSDOM.
function trackMutationObservers(window) {
  const NativeMutationObserver = window.MutationObserver;
  const observers = new Set();
  window.MutationObserver = class TrackedMutationObserver extends NativeMutationObserver {
    constructor(callback) {
      super(callback);
      observers.add(this);
    }
    disconnect() {
      observers.delete(this);
      return super.disconnect();
    }
  };
  return () => {
    for (const observer of observers) observer.disconnect();
    observers.clear();
  };
}

const requiredIds = [
  'topbar','page-title','tb-section-crumb','tb-crumb-separator','sge-global-search','sge-global-results',
  'btn-notif-bell','notif-badge','notif-panel','btn-notif-mark-all','notif-panel-list',
  'tb-year-label','tb-date','tb-sync-pill','tb-sync-label','tb-user-menu-toggle','tb-user-menu','tb-user-name','tb-user-role',
  'tb-user-avatar-img','tb-user-avatar-fallback','tb-change-photo','btn-backup','clock','btn-sync-cloud',
  'sidebar','s-name','user-name','sidebar-avatar-emoji','user-role','sidebar-avatar','sidebar-avatar-img','sidebar-foto-input',
  's-year','sb-status','sb-status-text','logout-btn','s-nav','mobile-bottom-nav'
];
const tabs = ['dashboard','comunicados','matricula','alunos','dados','minipautas','pautastrim','pautageral','conselho','boletim','termos','certificados','cartao','estatistica','definicoes','users','controlo','historico'];
const dashboardIds = ['ds-ano','ds-tot','ds-mf','ds-cls','ds-trm','ds-bkp','prazo-countdown-banner','year-banner-area','btn-concluir-ano','btn-anos-ant','btn-goto-def'];
for (const id of [...requiredIds,...tabs.map(x=>'tab-'+x),...dashboardIds]) {
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'ID deve existir uma única vez: #'+id);
}
const dashboardShortcuts = [...document.querySelectorAll('#tab-dashboard [data-dash-shortcut]')];
assert.ok(dashboardShortcuts.length >= 15, 'O dashboard deve disponibilizar atalhos por categoria.');
for (const shortcut of dashboardShortcuts) {
  assert.equal(shortcut.dataset.tab, shortcut.dataset.dashShortcut, 'Cada atalho deve apontar para o separador declarado.');
  assert.equal(document.querySelectorAll('#tab-'+shortcut.dataset.tab).length, 1, 'O destino do atalho deve existir: '+shortcut.dataset.tab);
  assert.ok(shortcut.classList.contains('nav-btn'), 'Os atalhos devem reutilizar o contrato de navegação existente.');
}
for (const id of ['ds-ano','ds-tot','ds-mf','ds-cls','ds-trm','ds-bkp','ds-prof-total','ds-prof-turmas','ch-cls','ch-sex','ch-tri','ch-dis','notif-card','notif-list','dash-comparacao-turmas']) {
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O dashboard deve preservar o contrato funcional: #'+id);
}
assert.ok(document.querySelector('#tab-dashboard .dash-shortcut-category.admin-only'), 'Os atalhos administrativos devem conservar a restrição admin-only.');
assert.ok(document.querySelector('#sidebar .user-info'), 'A classe .user-info deve permanecer na barra lateral.');
assert.ok(document.querySelector('#topbar .tb-right'), 'A classe .tb-right deve permanecer no cabeçalho.');
assert.equal(document.getElementById('notif-panel').style.display, 'none', 'O painel de notificações deve iniciar fechado para compatibilidade com o handler existente.');
assert.equal(document.querySelectorAll('#topbar .theme-dots .tdot').length, 5, 'Os cinco seletores de tema devem continuar disponíveis no menu do utilizador.');
assert.deepEqual([...document.querySelectorAll('#topbar .theme-dots .tdot')].map(x=>x.dataset.theme), ['t-blue','t-green','t-purple','t-orange','t-light']);
const scriptOrder = [...document.querySelectorAll('script[defer]')].map(x=>x.getAttribute('src'));
assert.ok(scriptOrder.indexOf('js/app.js') < scriptOrder.indexOf('js/melhorias.js'), 'app.js deve carregar antes de melhorias.js.');
assert.equal(scriptOrder.indexOf('js/sge-topbar.js'), scriptOrder.indexOf('js/melhorias.js') + 1, 'sge-topbar.js deve carregar imediatamente depois de melhorias.js.');
assert.ok(scriptOrder.indexOf('js/sge-topbar.js') < scriptOrder.indexOf('js/mobile.js'), 'sge-topbar.js deve carregar antes de mobile.js.');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
assert.ok(sw.includes("'/js/sge-topbar.js'"), 'O novo módulo deve estar no pré-cache do service worker.');

assert.equal(document.querySelectorAll('#s-nav .nav-section[data-section]').length, 5, 'Devem existir os cinco grupos do menu.');
assert.deepEqual([...document.querySelectorAll('#s-nav .nav-section[data-section]')].map(x=>x.dataset.section), ['secretaria','avaliacao','documentos','relatorios','administracao']);

// Extract the real overlay creator and opener; do not run the full app or its data handlers.
const start = improvements.indexOf('function _criarPesquisaGlobal()');
const end = improvements.indexOf('\nlet _gsSelectedIdx', start);
assert.ok(start >= 0 && end > start, 'Não foi possível localizar o criador do painel da pesquisa avançada.');
const openerStart = improvements.indexOf('function abrirPesquisaGlobal()', end);
const openerEnd = improvements.indexOf('\nfunction fecharPesquisaGlobal()', openerStart);
assert.ok(openerStart >= 0 && openerEnd > openerStart, 'Não foi possível localizar abrirPesquisaGlobal().');
const closeStart = improvements.indexOf('function fecharPesquisaGlobal()', openerEnd);
const closeEnd = improvements.indexOf('\n// Atalho de teclado', closeStart);
assert.ok(closeStart >= 0 && closeEnd > closeStart, 'Não foi possível localizar fecharPesquisaGlobal().');
const injectStart = improvements.indexOf('function _injectGlobalSearchBtn()', closeEnd);
const injectEnd = improvements.indexOf('\n}', injectStart) + 2;
assert.ok(injectStart >= 0 && injectEnd > injectStart, 'Não foi possível localizar o botão da pesquisa avançada.');
const source = 'let _globalSearchOpen = false; let _globalSearchOverlay = null;\n' +
  improvements.slice(start,end) + '\n' +
  improvements.slice(openerStart,openerEnd) + '\n' +
  improvements.slice(closeStart,closeEnd) + '\n' +
  improvements.slice(injectStart,injectEnd);
dom.window.eval(source);
dom.window._injectGlobalSearchBtn();
assert.equal(document.querySelectorAll('#btn-global-search').length, 1, 'O botão da pesquisa avançada deve ser injectado uma única vez no .tb-right.');
dom.window.abrirPesquisaGlobal();
assert.equal(document.querySelectorAll('#sge-global-search').length, 1, 'Deve existir um único campo com id sge-global-search após abrir a pesquisa avançada.');
assert.equal(document.querySelectorAll('#sge-global-search-overlay').length, 1, 'O painel avançado deve usar o novo ID sge-global-search-overlay.');
assert.equal(document.querySelectorAll('#sge-global-search-overlay #gs-input').length, 1, 'O painel avançado deve conservar o campo gs-input.');

// Teste comportamental do módulo do cabeçalho: teclado dos temas e fecho do menu.
const topbarSource = readFileSync(new URL('../js/sge-topbar.js', import.meta.url), 'utf8');
const behaviorDom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://sge.test/' });
const behaviorWindow = behaviorDom.window;
const behaviorDocument = behaviorWindow.document;
const themeButtons = [...behaviorDocument.querySelectorAll('#topbar .theme-dots .tdot[role="button"]')];
const themeClicks = new Map(themeButtons.map(button => [button, 0]));
themeButtons.forEach(button => button.addEventListener('click', () => themeClicks.set(button, themeClicks.get(button) + 1)));
let photoInputClicks = 0, logoutClicks = 0;
behaviorDocument.getElementById('sidebar-foto-input').click = () => { photoInputClicks++; };
behaviorDocument.getElementById('logout-btn').addEventListener('click', () => { logoutClicks++; });
const stopBehaviorDomObservers = trackMutationObservers(behaviorWindow);
behaviorWindow.eval(topbarSource);
behaviorDocument.dispatchEvent(new behaviorWindow.Event('DOMContentLoaded'));
for (const button of themeButtons) {
  button.dispatchEvent(new behaviorWindow.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(themeClicks.get(button), 1, 'Enter deve activar o selector de tema através de click().');
  button.dispatchEvent(new behaviorWindow.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  assert.equal(themeClicks.get(button), 2, 'Espaço deve activar o selector de tema através de click().');
}
const userToggle = behaviorDocument.getElementById('tb-user-menu-toggle');
const userMenu = behaviorDocument.getElementById('tb-user-menu');
const openUserMenu = () => { if (userMenu.hidden) userToggle.click(); assert.equal(userMenu.hidden, false); };
openUserMenu();
behaviorDocument.getElementById('tb-change-photo').click();
assert.equal(userMenu.hidden, true, 'Alterar foto deve fechar o menu do utilizador.');
assert.equal(photoInputClicks, 1, 'Alterar foto deve continuar a accionar o input original.');
openUserMenu();
behaviorDocument.getElementById('btn-backup').click();
assert.equal(userMenu.hidden, true, 'Backup deve fechar o menu do utilizador.');
openUserMenu();
behaviorDocument.getElementById('tb-user-logout').click();
assert.equal(userMenu.hidden, true, 'Terminar sessão deve fechar o menu do utilizador.');
assert.equal(logoutClicks, 1, 'Terminar sessão deve continuar a accionar o botão original.');
stopBehaviorDomObservers();
behaviorDom.window.close();

// Teste reutilizável dos menus «Mais acções»: item, clique fora e Escape.
const menuDom = new JSDOM('<!doctype html><body><div id="topbar"></div><details class="mais-accoes"><summary>Mais acções</summary><div><button id="menu-item">Executar</button></div></details><button id="outside">Fora</button></body>', { runScripts: 'outside-only', url: 'https://sge.test/' });
const menuWindow = menuDom.window;
const menuDocument = menuWindow.document;
const stopMenuDomObservers = trackMutationObservers(menuWindow);
menuWindow.eval(topbarSource);
menuDocument.dispatchEvent(new menuWindow.Event('DOMContentLoaded'));
const menuDetails = menuDocument.querySelector('details.mais-accoes');
const menuSummary = menuDetails.querySelector('summary');
const menuItem = menuDocument.getElementById('menu-item');
const openActionsMenu = () => { menuDetails.hidden = false; menuDetails.open = true; };
openActionsMenu();
menuItem.click();
assert.equal(menuDetails.open, false, 'Clicar num item deve fechar o menu.');
assert.equal(menuDocument.activeElement, menuSummary, 'Após fechar pelo item, o foco deve regressar ao summary.');
openActionsMenu();
menuDocument.getElementById('outside').click();
assert.equal(menuDetails.open, false, 'Clicar fora deve fechar o menu.');
assert.equal(menuDocument.activeElement, menuSummary, 'Após fechar por clique fora, o foco deve regressar ao summary.');
openActionsMenu();
menuDocument.dispatchEvent(new menuWindow.KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }));
assert.equal(menuDetails.open, false, 'Escape deve fechar o menu.');
assert.equal(menuDocument.activeElement, menuSummary, 'Após fechar com Escape, o foco deve regressar ao summary.');
stopMenuDomObservers();
menuDom.window.close();

// Teste de visibilidade das categorias dos atalhos, usando o index.html real.
async function flushMutationObservers(window) {
  await Promise.resolve();
  await new Promise(resolve => window.setTimeout(resolve, 0));
}
const categoryDom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://sge.test/' });
const categoryWindow = categoryDom.window;
const categoryDocument = categoryWindow.document;
const stopCategoryDomObservers = trackMutationObservers(categoryWindow);
categoryWindow.eval(topbarSource);
categoryDocument.dispatchEvent(new categoryWindow.Event('DOMContentLoaded'));
const categories = [...categoryDocument.querySelectorAll('#tab-dashboard .dash-shortcut-category')];
assert.equal(categories.length, 5, 'O dashboard deve conter cinco categorias de atalhos.');
const categoryByName = Object.fromEntries(categories.map(category => [
  category.querySelector('h3').textContent.trim(), category
]));
// Administrador: todos os cinco grupos permanecem visíveis, incluindo admin-only.
await flushMutationObservers(categoryWindow);
assert.ok(categories.every(category => !category.hidden), 'Administrador deve ver as cinco categorias.');

// Professor: só Mini-Pautas e Comunicados autorizados; as restantes categorias desaparecem.
for (const shortcut of categoryDocument.querySelectorAll('#tab-dashboard .dash-shortcut')) {
  if (!['minipautas', 'comunicados'].includes(shortcut.dataset.tab)) {
    shortcut.style.display = 'none';
    shortcut.classList.add('d-none');
  }
}
await flushMutationObservers(categoryWindow);
assert.equal(categoryByName['Gestão Escolar'].hidden, false, 'Gestão Escolar deve permanecer visível enquanto Comunicados estiver visível.');
assert.equal(categoryByName['Avaliação'].hidden, false, 'Avaliação deve permanecer visível com Mini-Pautas.');
for (const name of ['Documentos', 'Relatórios']) {
  assert.equal(categoryByName[name].hidden, true, name+' deve ficar oculta sem atalhos visíveis.');
}
assert.equal(categoryByName['Administração'].hidden, false, 'A categoria admin-only deve manter o comportamento original.');

// Se Comunicados também ficar oculto, Gestão Escolar desaparece; ao restaurá-lo, reaparece.
const comunicadosShortcut = categoryDocument.querySelector('#tab-dashboard .dash-shortcut[data-tab="comunicados"]');
comunicadosShortcut.style.display = 'none';
comunicadosShortcut.classList.add('d-none');
await flushMutationObservers(categoryWindow);
assert.equal(categoryByName['Gestão Escolar'].hidden, true, 'Gestão Escolar deve ocultar-se quando todos os seus atalhos ficam ocultos.');
comunicadosShortcut.style.display = '';
comunicadosShortcut.classList.remove('d-none');
await flushMutationObservers(categoryWindow);
assert.equal(categoryByName['Gestão Escolar'].hidden, false, 'Gestão Escolar deve reaparecer quando um atalho volta a ficar visível.');
stopCategoryDomObservers();
categoryWindow.close();

// FASE 6 — a Pauta Geral recebe apenas apresentação CSS no ecrã.
// O conteúdo de #pg-container continua a ser gerado exclusivamente pelo módulo funcional.
const pgVisualStart = styles.indexOf('/* PAUTA GERAL — FASE 6: apresentação do conteúdo no ecrã */');
assert.ok(pgVisualStart >= 0, 'Os estilos visuais da Pauta Geral — FASE 6 devem existir.');
const pgVisualCss = styles.slice(pgVisualStart);
assert.ok(pgVisualCss.startsWith('/* PAUTA GERAL — FASE 6'));
assert.ok(pgVisualCss.includes('@media screen'), 'Os novos estilos devem estar limitados ao ecrã.');
assert.ok(pgVisualCss.includes('#tab-pautageral #pg-container .print-zone'), 'A apresentação deve actuar sobre o resultado dinâmico sem alterar o seu HTML.');
assert.ok(pgVisualCss.includes('overflow-x:auto'), 'A tabela deve ter rolagem horizontal interna quando necessário.');
const pgTableRule = pgVisualCss.match(/#tab-pautageral #pg-container \.print-zone table\s*\{([^}]*)\}/)?.[1] || '';
assert.ok(pgTableRule.includes('border-collapse:collapse!important;'), 'A tabela deve preservar o border-collapse:collapse definido pelo app.js.');
assert.ok(!pgTableRule.includes('border-spacing'), 'A tabela não deve introduzir espaçamento entre células.');
const pgHoverRule = pgVisualCss.match(/#tab-pautageral #pg-container \.print-zone tbody tr:hover td\s*\{([^}]*)\}/)?.[1] || '';
assert.ok(pgHoverRule.includes('box-shadow:inset 0 0 0 9999px rgba(37,99,235,.06);'), 'O hover deve realçar sem substituir cores inline de estado.');
assert.ok(!/background-color\s*:[^;]*!important/i.test(pgHoverRule), 'O hover não deve sobrepor cores de estado definidas inline.');
assert.ok(!pgVisualCss.includes('@media print'), 'A FASE 6 não deve acrescentar nem alterar regras de impressão.');
for (const protectedId of ['pg-cls','pg-trm','pg-container','btn-edit-rec-pg','btn-exp-excel-pg','btn-gerar-pauta-xlsm','btn-print-pg']) {
  assert.equal(document.querySelectorAll('#'+protectedId).length, 1, 'A FASE 6 deve preservar #'+protectedId+'.');
}

// SECRETARIA — FASE 7, GRUPO 1: uniformização visual de Matrícula e Dados dos Alunos.
const secretariaVisualStart = styles.indexOf('/* SECRETARIA — FASE 7 — GRUPO 1: matrícula e dados dos alunos */');
assert.ok(secretariaVisualStart >= 0, 'Os estilos da Secretaria — FASE 7, Grupo 1 devem existir.');
const secretariaVisualCss = styles.slice(secretariaVisualStart);
assert.ok(secretariaVisualCss.includes('@media screen'), 'Os estilos da FASE 7 devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-matricula #mat-nova > .card',
  '#tab-matricula #mat-confirmar .tbl-wrap',
  '#tab-dados > .fbar',
  '#tab-dados #da-list > .card',
  '#tab-dados #da-list > .empty'
]) {
  assert.ok(secretariaVisualCss.includes(selector), 'A Secretaria deve uniformizar o componente: '+selector);
}
assert.ok(secretariaVisualCss.includes('@media screen and (max-width:768px)'), 'Matrícula e Dados dos Alunos devem ter adaptação móvel.');
assert.ok(!secretariaVisualCss.includes('@media print'), 'A FASE 7 não deve alterar regras de impressão.');
for (const id of [
  'tab-matricula','mat-nova','mat-confirmar','m-nome','m-proc','m-sexo','m-dnasc','m-pai','m-mae',
  'm-enc','m-tel','m-email','m-nat','m-mun','m-prov','m-deficiencia','m-bi','m-biloc','m-bidat',
  'm-cls','m-per','m-lng','m-foto-area','m-foto-input','m-foto-data','btn-matricular','btn-limpar-mat',
  'cf-cls','cf-trm','btn-conf-todos','btn-exp-conf-docx','cf-tbody',
  'tab-dados','da-search','da-cls','da-trm','da-list','btn-exp-dados-excel','btn-print-dados'
]) {
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'A FASE 7 deve preservar o contrato da Secretaria: #'+id+'.');
}
assert.ok(document.querySelector('#tab-alunos .alunos-header'), 'A FASE 7 deve preservar a reformulação da Lista dos Alunos da FASE 4.');

// Contratos e estrutura visual da Lista dos Alunos — FASE 4.
const alunosTab = document.getElementById('tab-alunos');
assert.ok(alunosTab, 'A Lista dos Alunos deve manter #tab-alunos.');
const alunosIds = [
  'al-actions-com-turma','al-actions-sem-turma','al-subtabs','al-sub-comturma','al-sub-semturma',
  'al-search','al-cls','al-trm','al-per','al-tbody','al-count',
  'st-search','st-cls','st-per','st-check-all','st-tbody','st-count',
  'btn-imp-excel','btn-imp-modelo','btn-migrar-xlsm','btn-paste-lista','excel-input','migrar-xlsm-input',
  'btn-exp-excel','btn-limpar-lista','btn-apagar-todas-listas','btn-print-lista',
  'btn-paste-lista-st','btn-sel-alunos-st','btn-add-turmas-st','btn-dist-aleatoria-st','btn-add-sel-st'
];
for (const id of alunosIds) {
  assert.equal(alunosTab.querySelectorAll('#'+id).length, 1, 'A Lista dos Alunos deve preservar o ID #'+id+' uma única vez.');
}
assert.ok(alunosTab.querySelector('.alunos-title-block .sh-title'), 'O título da Lista dos Alunos deve estar presente no cabeçalho organizado.');
assert.equal(alunosTab.querySelectorAll('#al-actions-com-turma .alunos-primary-actions > #btn-imp-excel, #al-actions-com-turma .alunos-primary-actions > #btn-paste-lista, #al-actions-com-turma .alunos-primary-actions > #btn-exp-excel, #al-actions-com-turma .alunos-primary-actions > #btn-print-lista').length, 4, 'As quatro acções principais devem permanecer directamente acessíveis.');
const moreActions = alunosTab.querySelector('#al-actions-com-turma .alunos-more-actions');
assert.ok(moreActions && moreActions.querySelector('summary') && moreActions.querySelector('.alunos-more-menu'), 'As acções secundárias devem estar agrupadas num menu acessível.');
for (const id of ['btn-imp-modelo','btn-migrar-xlsm','btn-limpar-lista','btn-apagar-todas-listas']) {
  assert.ok(moreActions.querySelector('#'+id), 'A acção secundária #'+id+' deve estar no menu.');
}
assert.ok(alunosTab.querySelector('#al-actions-sem-turma .alunos-primary-actions'), 'As acções contextuais de alunos sem turma devem manter-se agrupadas.');
assert.equal(alunosTab.querySelectorAll('.alunos-filters[role="search"]').length, 2, 'As duas sub-abas devem manter os seus filtros e semântica de pesquisa.');
assert.equal(alunosTab.querySelectorAll('#al-sub-comturma #al-search, #al-sub-semturma #st-search').length, 2, 'Os campos de pesquisa devem permanecer nas respectivas sub-abas.');
// Contratos estruturais das três abas de Avaliação — FASE 5.
const evaluationContracts = {
  minipautas: {
    tab:'tab-minipautas',
    ids:['btn-imp-notas','btn-paste-notas','notas-input','btn-editar-desistidos','btn-print-mp','mp-cls','mp-trm','mp-dis','mp-tri','mp-container'],
    print:'btn-print-mp',
    primary:['btn-imp-notas','btn-paste-notas','btn-print-mp'],
    secondary:['btn-editar-desistidos']
  },
  pautastrim: {
    tab:'tab-pautastrim',
    ids:['btn-toggle-desistidos-pt','btn-exp-excel-pt','btn-print-pt','pt-cls','pt-trm','pt-tri','pt-container'],
    print:'btn-print-pt',
    primary:['btn-exp-excel-pt','btn-print-pt'],
    secondary:['btn-toggle-desistidos-pt']
  },
  pautageral: {
    tab:'tab-pautageral',
    ids:['btn-toggle-desistidos-pg','btn-edit-rec-pg','btn-exp-excel-pg','btn-gerar-pauta-xlsm','btn-print-pg','pg-cls','pg-trm','pg-container'],
    print:'btn-print-pg',
    primary:['btn-edit-rec-pg','btn-exp-excel-pg','btn-gerar-pauta-xlsm','btn-print-pg'],
    secondary:['btn-toggle-desistidos-pg']
  }
};
for (const [name, contract] of Object.entries(evaluationContracts)) {
  const pane = document.getElementById(contract.tab);
  assert.ok(pane, 'Aba de avaliação em falta: '+contract.tab);
  for (const id of contract.ids) {
    assert.equal(document.querySelectorAll('#'+id).length, 1, 'ID de avaliação deve existir uma única vez: #'+id);
    assert.ok(pane.querySelector('#'+id), '#'+id+' deve permanecer dentro de #'+contract.tab);
  }
  const actions = pane.querySelector('.eval-actions.sh-actions');
  assert.ok(actions, name+' deve conservar .sh-actions como contentor de acções.');
  for (const id of contract.primary) {
    assert.equal(actions.querySelectorAll(':scope > #'+id).length, 1, '#'+id+' deve ser filho directo das acções principais.');
  }
  assert.equal(actions.querySelectorAll(':scope > #'+contract.print).length, 1, 'O botão Imprimir deve ser filho directo de .sh-actions.');
  assert.ok(!pane.querySelector('details #'+contract.print), 'O botão Imprimir não pode ficar dentro de Mais acções.');
  const menu = actions.querySelector(':scope > details.mais-accoes');
  assert.ok(menu && menu.querySelector('summary') && menu.querySelector('.mais-accoes-menu'), name+' deve ter menu Mais acções.');
  for (const id of contract.secondary) assert.ok(menu.querySelector('#'+id), '#'+id+' deve estar no menu secundário.');
  for (const selectId of contract.ids.filter(id=>/-cls$|-trm$|-dis$|-tri$/.test(id))) {
    const select = pane.querySelector('#'+selectId);
    const label = select.closest('.fg').querySelector('label');
    assert.equal(label.getAttribute('for'), selectId, 'O filtro #'+selectId+' deve ter label associado.');
  }
  assert.ok(pane.querySelector('.eval-header .eval-title-block .eval-eyebrow'), name+' deve apresentar a marca da secção.');
  assert.ok(pane.querySelector('.eval-header .eval-title-block .eval-intro'), name+' deve apresentar texto de apoio.');
  assert.ok(pane.querySelector('.eval-filters.fbar'), name+' deve usar a barra de filtros organizada.');
}
for (const generatedId of ['mp-print-area','pt-print-area','pg-print-area','mp-main-table','btn-salvar-notas-mp','btn-lancar-ne-mp','ne-panel-mp','th-ne-col','rec-edit-barra-pg']) {
  assert.equal(document.querySelectorAll('#'+generatedId).length, 0, '#'+generatedId+' é criado em execução e não pode ser pré-criado no HTML.');
}
// Simular a injecção real de PDF: o botão deve ser inserido imediatamente antes do Imprimir.
const pdfStart = improvements.indexOf('function _injectPdfButtons()');
const pdfEnd = improvements.indexOf('\n}', pdfStart) + 2;
assert.ok(pdfStart >= 0 && pdfEnd > pdfStart, 'Não foi possível localizar _injectPdfButtons().');
dom.window.eval(improvements.slice(pdfStart,pdfEnd));
dom.window._injectPdfButtons();
for (const [name, contract] of Object.entries(evaluationContracts)) {
  const print = document.getElementById(contract.print);
  assert.equal(print.previousElementSibling?.getAttribute('data-pdf-area'), ({
    minipautas:'mp-print-area',pautastrim:'pt-print-area',pautageral:'pg-print-area'
  })[name], 'O botão PDF deve aparecer imediatamente à esquerda de '+contract.print+'.');
}

// Perfil administrador e professor: menu Mini-Pautas acompanha a visibilidade real da acção.
const evalDom = new JSDOM(html, { runScripts:'outside-only', url:'https://sge.test/' });
const evalWindow = evalDom.window;
const evalDocument = evalWindow.document;
const stopEvalDomObservers = trackMutationObservers(evalWindow);
evalWindow.eval(topbarSource);
evalDocument.dispatchEvent(new evalWindow.Event('DOMContentLoaded'));
const mpMenu = evalDocument.querySelector('#tab-minipautas details.mais-accoes');
const desistidos = evalDocument.getElementById('btn-editar-desistidos');
assert.ok(mpMenu && desistidos, 'Menu e botão de desistidos devem existir na Mini-Pauta.');
desistidos.style.display = 'inline-flex';
await flushMutationObservers(evalWindow);
assert.equal(mpMenu.hidden, false, 'Administrador deve ver o menu quando a acção de desistidos está visível.');
desistidos.style.display = 'none';
await flushMutationObservers(evalWindow);
assert.equal(mpMenu.hidden, true, 'Professor sem acesso à acção de desistidos não deve ver um menu vazio.');
desistidos.style.display = 'inline-flex';
await flushMutationObservers(evalWindow);
assert.equal(mpMenu.hidden, false, 'O menu deve reaparecer quando a acção volta a estar visível.');
stopEvalDomObservers();
evalDom.window.close();



// CONSELHO DE NOTAS — FASE 7, GRUPO 2: apenas apresentação do ecrã.
const conselhoSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const conselhoVisualStart = styles.indexOf('/* AVALIAÇÃO — FASE 7 — GRUPO 2: Conselho de Notas */');
assert.ok(conselhoVisualStart >= 0, 'Os estilos do Conselho de Notas — FASE 7, Grupo 2 devem existir.');
const conselhoVisualCss = styles.slice(conselhoVisualStart);
assert.ok(conselhoVisualCss.includes('@media screen'), 'Os novos estilos do Conselho devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-conselho > .sh',
  '#tab-conselho > .fbar',
  '#tab-conselho #cn-container > .empty',
  '#tab-conselho #cn-print-area',
  '#tab-conselho #cn-print-area #cn-main-table',
  '#tab-conselho #cn-print-area #cn-main-table tbody tr:hover td'
]) {
  assert.ok(conselhoVisualCss.includes(selector), 'O Conselho deve uniformizar o componente: '+selector);
}
assert.ok(conselhoVisualCss.includes('grid-template-columns:repeat(4,minmax(0,1fr))'), 'Os quatro filtros devem ficar alinhados em grelha no desktop.');
assert.ok(conselhoVisualCss.includes('@media screen and (max-width:768px)'), 'O Conselho deve adaptar-se a ecrãs móveis.');
assert.ok(!conselhoVisualCss.includes('@media print'), 'O Grupo 2 não pode acrescentar regras de impressão.');
const conselhoPrintRules = conselhoVisualCss.match(/#tab-conselho #cn-print-area\s*\{[^}]*\}|#tab-conselho #cn-print-area #cn-main-table(?: tbody tr:hover td)?\s*\{[^}]*\}/g) || [];
assert.ok(conselhoPrintRules.length >= 3, 'As regras do conteúdo gerado devem ser isoladas e verificáveis.');
const conselhoPrintCss = conselhoPrintRules.join('\n');
assert.ok(!/background(?:-color)?\s*:/i.test(conselhoPrintCss), 'O CSS do conteúdo gerado não pode substituir os fundos inline.');
assert.ok(!/border(?:-collapse|-spacing)?\s*:/i.test(conselhoPrintCss), 'O CSS do conteúdo gerado não pode substituir as bordas inline.');
assert.ok(!/padding\s*:/i.test(conselhoPrintCss), 'O CSS do conteúdo gerado não pode substituir os espaçamentos inline.');
for (const inlineContract of [
  '<div id="cn-print-area" class="print-zone">',
  '<div style="background:white;color:#111;padding:10px 10px 4px 10px;border-radius:10px;border:1px solid #ddd">',
  '<table id="cn-main-table" style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif">',
  '<div id="cn-acta-section" style="margin-top:14px;background:#fff;border:1px solid #ddd;border-radius:10px;padding:14px">'
]) {
  assert.ok(conselhoSource.includes(inlineContract), 'O teste deve confirmar a estrutura inline existente no HTML gerado: '+inlineContract);
}
assert.ok(conselhoSource.includes("'<td style=\"text-align:center;border:1px solid "), 'As células geradas devem continuar a conservar as suas bordas inline.');
for (const id of ['tab-conselho','btn-concluir-conselho','btn-exportar-actas','btn-print-conselho','cn-cls','cn-trm','cn-neg','cn-disc','cn-container']) {
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O Grupo 2 deve preservar o contrato do Conselho: #'+id+'.');
}
for (const generatedId of ['cn-print-area','cn-main-table','cn-acta-section','cn-acta-preview','btn-print-acta-cn']) {
  assert.equal(document.querySelectorAll('#'+generatedId).length, 0, '#'+generatedId+' é gerado em execução e não pode ser pré-criado no HTML.');
}



// BOLETIM DO ALUNO — FASE 7, GRUPO 3A: contratos e apresentação apenas no ecrã.
const boletimSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const boletimVisualStart = styles.indexOf('/* DOCUMENTOS — FASE 7 — GRUPO 3A: Boletim do Aluno */');
assert.ok(boletimVisualStart >= 0, 'Os estilos do Boletim — FASE 7, Grupo 3A devem existir.');
const boletimVisualCss = styles.slice(boletimVisualStart);
assert.ok(boletimVisualCss.includes('@media screen'), 'Os estilos do Boletim devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-boletim > .sh',
  '#tab-boletim > .fbar',
  '#tab-boletim #bol-container > .empty',
  '#tab-boletim #bol-print-area'
]) {
  assert.ok(boletimVisualCss.includes(selector), 'O Boletim deve uniformizar o componente: '+selector);
}
assert.ok(boletimVisualCss.includes('grid-template-columns:repeat(4,minmax(0,1fr))'), 'Os quatro filtros devem ficar alinhados em grelha no desktop.');
assert.ok(boletimVisualCss.includes('@media screen and (max-width:768px)'), 'O Boletim deve adaptar-se a ecrãs móveis.');
assert.ok(!boletimVisualCss.includes('@media print'), 'O Grupo 3A não pode acrescentar regras de impressão.');
assert.ok(!/(?:^|[;:{\\s])[a-z-]*\\s*:\\s*#[0-9a-f]{3,8}(?:[;),\\s}]|$)/i.test(boletimVisualCss), 'O CSS do Grupo 3A deve usar tokens de tema, sem cores hexadecimais fixas.');
const boletimPrintOuter = (boletimVisualCss.match(/#tab-boletim #bol-print-area\s*\{[^}]*\}/g) || []).join('\n');
assert.ok(boletimPrintOuter.includes('overflow-x:auto'), 'A área gerada deve permitir consulta horizontal no ecrã sem alterar os cartões.');
assert.ok(!/(?:^|[;{])\s*(?:background(?:-color)?|border(?:-(?:collapse|spacing|width|style|color))?|padding|color)\s*:/i.test(boletimPrintOuter), 'O CSS não pode substituir os estilos inline do boletim gerado.');
assert.ok(boletimSource.includes('bol-print-area') && boletimSource.includes('class="print-zone"') && boletimSource.includes('cont.innerHTML='), 'A geração dinâmica de #bol-print-area deve continuar no app.js.');
assert.ok(boletimSource.includes('color:#111'), 'O contentor gerado deve conservar o estilo inline color:#111.');
assert.ok(boletimSource.includes("grid-template-columns:repeat('+COLS+',1fr);grid-template-rows:repeat('+ROWS+',1fr);gap:3mm;height:285mm;"), 'A página A4 deve manter a grelha 3×3 original.');
assert.ok(boletimSource.includes('width:202mm;box-sizing:border-box;display:grid;'), 'A página gerada deve manter a largura e o modelo de grelha originais.');
for (const id of ['btn-print-bol','bol-cls','bol-trm','bol-tri','bol-search','bol-container']) {
  const node=document.getElementById(id);
  assert.ok(node, 'O contrato do Boletim deve preservar #'+id+'.');
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O ID do Boletim deve existir uma única vez: #'+id+'.');
  assert.ok(document.querySelector('#tab-boletim').contains(node), '#'+id+' deve permanecer dentro de #tab-boletim.');
}
assert.equal(document.querySelector('#tab-boletim #btn-print-bol').parentElement.classList.contains('sh-actions'), true, '#btn-print-bol deve continuar filho directo de .sh-actions.');
assert.equal(document.querySelectorAll('#bol-print-area').length, 0, '#bol-print-area é gerado em execução e não pode ser pré-criado no HTML.');



// TERMOS DE FREQUÊNCIA — FASE 7, GRUPO 3B: contratos e apresentação apenas no ecrã.
const termosSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const termosPrintSource = readFileSync(new URL('../js/print-templates-78.js', import.meta.url), 'utf8');
const termosVisualStart = styles.indexOf('/* DOCUMENTOS — FASE 7 — GRUPO 3B: Termos de Frequência */');
assert.ok(termosVisualStart >= 0, 'Os estilos dos Termos — FASE 7, Grupo 3B devem existir.');
const termosVisualCss = styles.slice(termosVisualStart);
assert.ok(termosVisualCss.includes('@media screen'), 'Os estilos dos Termos devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-termos > .sh',
  '#tab-termos > .fbar',
  '#tab-termos #ter-lista > .card',
  '#tab-termos #ter-lista .btn-ter.active',
  '#tab-termos #ter-preview #ter-print-area',
  '#tab-termos #ter-preview #ter-print-area > div[style*="display:flex"][style*="gap:6px"]'
]) {
  assert.ok(termosVisualCss.includes(selector), 'Os Termos devem uniformizar o componente: '+selector);
}
assert.ok(termosVisualCss.includes('grid-template-columns:minmax(0,2fr) repeat(2,minmax(0,1fr))'), 'Os filtros dos Termos devem ter pesquisa larga e dois filtros.');
assert.ok(termosVisualCss.includes('@media screen and (max-width:768px)'), 'Os Termos devem adaptar-se a ecrãs móveis.');

assert.ok(termosVisualCss.includes('background:var(--bg2)') && termosVisualCss.includes('color:var(--tx)') && termosVisualCss.includes('border-color:var(--ac)') && termosVisualCss.includes('box-shadow:inset 0 0 0 1px var(--ac)') && termosVisualCss.includes('font-weight:750') && termosVisualCss.includes('content:"✓ "'), 'O aluno activo deve usar fundo neutro, texto de tema, contorno e marca ✓.');
assert.ok(!termosVisualCss.includes('flex:1 0 150px'), 'Não deve existir a regra flex que perde para o flex e min-width inline das colunas.');
function parseThemeColor(value) {
  const v=value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) return v.slice(1).split('').map(x=>parseInt(x+x,16));
  if (/^#[0-9a-f]{6}$/.test(v)) return [parseInt(v.slice(1,3),16),parseInt(v.slice(3,5),16),parseInt(v.slice(5,7),16)];
  const m=v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  assert.ok(m, 'A cor de tema deve ser RGB/hex válida: '+value);
  return [Number(m[1]),Number(m[2]),Number(m[3])];
}
function relativeLuminance(rgb) {
  const c=rgb.map(n=>{const x=n/255;return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4);});
  return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];
}
function contrastRatio(foreground,background) {
  const a=relativeLuminance(parseThemeColor(foreground));
  const b=relativeLuminance(parseThemeColor(background));
  return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}
for (const theme of ['blue','green','purple','orange','light']) {
  const match=styles.match(new RegExp('body\\.t-'+theme+'\\s*\\{([^}]*)\\}'));
  assert.ok(match, 'O tema deve existir: '+theme);
  const vars={};
  for (const name of ['ac','bg1','tx','bg2']) {
    const value=match[1].match(new RegExp('--'+name+'\\s*:\\s*([^;]+)'));
    assert.ok(value, 'O tema '+theme+' deve definir --'+name+'.');
    vars[name]=value[1].trim();
  }
  const ratio=contrastRatio(vars.tx,vars.bg2);
  assert.ok(ratio>=4.5, 'Contraste do texto activo abaixo de 4,5:1 no tema '+theme+' ('+ratio.toFixed(2)+':1).');
}

assert.ok(!termosVisualCss.includes('@media print'), 'O Grupo 3B não pode acrescentar regras de impressão.');
assert.ok(!/(?:^|[;:{\\s])[a-z-]*\\s*:\\s*#[0-9a-f]{3,8}(?:[;),\\s}]|$)/i.test(termosVisualCss), 'O CSS do Grupo 3B deve usar tokens de tema, sem cores hexadecimais fixas.');
const termosGeneratedOuter = (termosVisualCss.match(/#tab-termos #ter-preview #ter-print-area\s*\{[^}]*\}/g) || []).join('\n');
assert.ok(termosGeneratedOuter.includes('max-width:100%'), 'O documento gerado deve caber no contentor de ecrã.');
assert.ok(!/(?:^|[;{])\s*(?:background(?:-color)?|border(?:-(?:collapse|spacing|width|style|color))?|padding|color)\s*:/i.test(termosGeneratedOuter), 'O CSS não pode substituir os estilos inline do documento gerado.');
assert.ok(termosSource.includes('ter-print-area') && termosSource.includes('background:white;color:#111;padding:14px') && termosSource.includes('border:1px solid var(--br)'), 'O contentor de impressão deve manter os estilos inline originais.');
assert.ok(termosSource.includes('lista.innerHTML=h') && termosSource.includes('btn btn-s btn-sm btn-ter') && termosSource.includes('data-id=') && termosSource.includes('data-classe='), 'A lista dinâmica deve manter os botões .btn-ter e os seus atributos data-*.');
assert.ok(termosPrintSource.includes("if(id==='ter-print-area')") && termosPrintSource.includes("const active=$('ter-lista')&&$('ter-lista').querySelector('.btn-ter.active'"), 'O modelo oficial deve continuar a localizar o aluno pela classe .btn-ter.active em #ter-lista.');
for (const id of ['btn-edit-ter','btn-exp-excel-ter','btn-print-ter','ter-search','ter-cls','ter-trm','ter-lista','ter-preview']) {
  const node=document.getElementById(id);
  assert.ok(node, 'O contrato dos Termos deve preservar #'+id+'.');
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O ID dos Termos deve existir uma única vez: #'+id+'.');
  assert.ok(document.querySelector('#tab-termos').contains(node), '#'+id+' deve permanecer dentro de #tab-termos.');
}
for (const id of ['btn-edit-ter','btn-exp-excel-ter','btn-print-ter']) {
  assert.equal(document.querySelector('#tab-termos #'+id).parentElement.classList.contains('sh-actions'), true, '#'+id+' deve continuar filho directo de .sh-actions.');
}
for (const generatedId of ['ter-print-area','btn-ter-salvar','btn-ter-cancelar']) {
  assert.equal(document.querySelectorAll('#'+generatedId).length, 0, '#'+generatedId+' é gerado em execução e não pode ser pré-criado no HTML.');
}



// CERTIFICADOS E CARTÕES — FASE 7, GRUPO 3C: contratos e apresentação apenas no ecrã.
const certificadosSource = readFileSync(new URL('../js/certificados.js', import.meta.url), 'utf8');
const cartoesSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const documentosVisualStart = styles.indexOf('/* DOCUMENTOS — FASE 7 — GRUPO 3C: Certificados e Cartões */');
assert.ok(documentosVisualStart >= 0, 'Os estilos dos Certificados e Cartões — FASE 7, Grupo 3C devem existir.');
const documentosVisualCss = styles.slice(documentosVisualStart);
assert.ok(documentosVisualCss.includes('@media screen'), 'Os estilos dos Certificados e Cartões devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-certificados > .sh',
  '#tab-cartao > .sh',
  '#tab-certificados > .fbar',
  '#tab-cartao > .fbar',
  '#tab-certificados #cert-lista > .card',
  '#tab-certificados .btn-cert.active',
  '#tab-certificados #cert-preview #cert-print-area',
  '#tab-cartao #cart-container'
]) {
  assert.ok(documentosVisualCss.includes(selector), 'O Grupo 3C deve uniformizar o componente: '+selector);
}
assert.ok(documentosVisualCss.includes('grid-template-columns:minmax(0,2fr) repeat(2,minmax(0,1fr))'), 'Os filtros devem ter pesquisa larga e dois filtros.');
assert.ok(documentosVisualCss.includes('@media screen and (max-width:768px)'), 'Certificados e Cartões devem adaptar-se a ecrãs móveis.');
assert.ok(!documentosVisualCss.includes('@media print'), 'O Grupo 3C não pode acrescentar regras de impressão.');
assert.ok(!/(?:^|[;:{\\s])[a-z-]*\\s*:\\s*#[0-9a-f]{3,8}(?:[;),\\s}]|$)/i.test(documentosVisualCss), 'O CSS do Grupo 3C deve usar tokens de tema, sem cores hexadecimais fixas.');
const certOuter = (documentosVisualCss.match(/#tab-certificados #cert-preview #cert-print-area\s*\{[^}]*\}/g)||[]).join('\n');
assert.ok(certOuter.includes('max-width:100%') && certOuter.includes('overflow-x:auto'), 'A pré-visualização deve caber no ecrã sem alterar o documento certificado.');
assert.ok(!/(?:^|[;{])\s*(?:background(?:-color)?|border(?:-(?:collapse|spacing|width|style|color))?|padding|color|font(?:-family|-size|-weight)?)\s*:/i.test(certOuter), 'O CSS não pode substituir os estilos inline do certificado oficial.');
assert.ok(certificadosSource.includes('id="cert-print-area" class="print-zone"') && certificadosSource.includes('background:white;color:#111;padding:24px 28px') && certificadosSource.includes('max-width:820px'), 'O certificado gerado deve conservar o seu contentor e modelo inline.');
assert.ok(certificadosSource.includes('class="btn btn-s btn-sm btn-cert"') && certificadosSource.includes('class="cert-aluno-check"') && certificadosSource.includes('id="cert-select-all"'), 'A lista dinâmica deve manter os botões, caixas de selecção e selecção global.');
assert.ok(certificadosSource.includes('id="btn-exportar-certificado-docx"') && certificadosSource.includes('id="cert-print-area"'), 'A exportação DOCX deve continuar ligada ao certificado gerado.');
assert.ok(cartoesSource.includes("let html = '<div id=\"cart-print-area\">'") && cartoesSource.includes('class="cartao-grid-page"') && cartoesSource.includes('class="cartao-item"'), 'A grelha de cartões deve continuar a ser gerada dinamicamente pelo app.js.');
assert.ok(!documentosVisualCss.includes('.cartao-grid-page') && !documentosVisualCss.includes('.cartao-item'), 'O Grupo 3C não deve alterar a estrutura visual interna dos cartões de impressão.');
for (const id of ['btn-exp-excel-cert','btn-print-cert','btn-certificados-zip','cert-search','cert-cls','cert-trm','cert-lista','cert-preview']) {
  const node=document.getElementById(id);
  assert.ok(node, 'O contrato dos Certificados deve preservar #'+id+'.');
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O ID dos Certificados deve existir uma única vez: #'+id+'.');
  assert.ok(document.querySelector('#tab-certificados').contains(node), '#'+id+' deve permanecer dentro de #tab-certificados.');
}
for (const id of ['btn-exp-excel-cert','btn-print-cert','btn-certificados-zip']) {
  assert.equal(document.querySelector('#tab-certificados #'+id).parentElement.classList.contains('sh-actions'), true, '#'+id+' deve continuar filho directo de .sh-actions.');
}
for (const id of ['btn-print-cart','cart-search','cart-cls','cart-trm','cart-container']) {
  const node=document.getElementById(id);
  assert.ok(node, 'O contrato dos Cartões deve preservar #'+id+'.');
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O ID dos Cartões deve existir uma única vez: #'+id+'.');
  assert.ok(document.querySelector('#tab-cartao').contains(node), '#'+id+' deve permanecer dentro de #tab-cartao.');
}
assert.equal(document.querySelector('#tab-cartao #btn-print-cart').parentElement.classList.contains('sh-actions'), true, '#btn-print-cart deve continuar filho directo de .sh-actions.');
for (const generatedId of ['cert-print-area','btn-exportar-certificado-docx','cart-print-area']) {
  assert.equal(document.querySelectorAll('#'+generatedId).length, 0, '#'+generatedId+' é gerado em execução e não pode ser pré-criado no HTML.');
}



// ESTATÍSTICA — FASE 7, GRUPO 3D: contratos, gráficos e conteúdo dinâmico.
const estatisticaSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const estatisticaModelSource = readFileSync(new URL('../js/statistics-model-78.js', import.meta.url), 'utf8');
const estatisticaVisualStart = styles.indexOf('/* ESTATÍSTICA — FASE 7 — GRUPO 3D */');
assert.ok(estatisticaVisualStart >= 0, 'Os estilos da Estatística — FASE 7, Grupo 3D devem existir.');
const estatisticaVisualCss = styles.slice(estatisticaVisualStart);
assert.ok(estatisticaVisualCss.includes('@media screen'), 'Os estilos da Estatística devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-estatistica > .sh',
  '#tab-estatistica > .fbar',
  '#tab-estatistica > .g4',
  '#tab-estatistica .sc',
  '#tab-estatistica .cw',
  '#tab-estatistica .tbl-wrap',
  '#tab-estatistica #est-progress-bars',
  '#tab-estatistica #est-ranking-turmas',
  '#tab-estatistica #honra-container .hc',
  '#tab-estatistica #btn-print-honra'
]) {
  assert.ok(estatisticaVisualCss.includes(selector), 'A Estatística deve uniformizar o componente: '+selector);
}
assert.ok(estatisticaVisualCss.includes('@media screen and (max-width:900px)') && estatisticaVisualCss.includes('@media screen and (max-width:768px)'), 'A Estatística deve adaptar-se a tablet e telemóvel.');
assert.ok(!estatisticaVisualCss.includes('@media print'), 'O Grupo 3D não pode acrescentar regras de impressão.');
assert.ok(!/(?:^|[;:{\\s])[a-z-]*\\s*:\\s*#[0-9a-f]{3,8}(?:[;),\\s}]|$)/i.test(estatisticaVisualCss), 'O CSS do Grupo 3D deve usar tokens de tema, sem cores hexadecimais fixas.');
assert.ok(!/display\s*:\s*none/i.test(estatisticaVisualCss), 'O Grupo 3D não pode ocultar os gráficos.');
const estatisticaCanvasIds=['est-ch-ap','est-ch-evolucao','est-ch-dis','est-ch-hist'];
for (const id of ['btn-exp-excel-est','btn-print-est','est-cls','est-trm','est-tri','kpi-total','kpi-genero','kpi-taxa-ap','kpi-ap-n','kpi-media','kpi-media-sub','kpi-disc-crit','kpi-disc-crit-sub','est-tbody','est-progress-bars','est-ch-abs-btn','est-ch-pct-btn',...estatisticaCanvasIds,'est-dis-tbody','est-ranking-turmas','est-ch-hist','btn-print-honra','honra-container']) {
  const node=document.getElementById(id);
  assert.ok(node, 'O contrato da Estatística deve preservar #'+id+'.');
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O ID da Estatística deve existir uma única vez: #'+id+'.');
  assert.ok(document.querySelector('#tab-estatistica').contains(node), '#'+id+' deve permanecer dentro de #tab-estatistica.');
}
for (const id of ['btn-exp-excel-est','btn-print-est']) {
  assert.equal(document.querySelector('#tab-estatistica #'+id).parentElement.classList.contains('sh-actions'), true, '#'+id+' deve continuar filho directo de .sh-actions.');
}
assert.equal(document.querySelector('#tab-estatistica #btn-print-honra').parentElement.classList.contains('sh-actions'), false, '#btn-print-honra não pode ser movido para .sh-actions.');
for (const id of estatisticaCanvasIds) {
  const canvas=document.querySelector('#tab-estatistica #'+id);
  assert.equal(canvas.tagName,'CANVAS', '#'+id+' deve continuar a ser um canvas Chart.js.');
  assert.equal(canvas.parentElement.classList.contains('cw'),true,'#'+id+' deve permanecer dentro do contentor .cw.');
  assert.ok(canvas.getAttribute('style')?.includes('max-height:'), '#'+id+' deve conservar a altura máxima definida no HTML.');
}
assert.ok(estatisticaSource.includes("new Chart(ct1") && estatisticaSource.includes("new Chart(ctH") && estatisticaSource.includes("charts['est-ch-evolucao']") && estatisticaSource.includes("charts['est-ch-dis']"), 'Os quatro gráficos devem continuar a ser criados pelo app.js.');
assert.ok(estatisticaSource.includes("cont.innerHTML=m.map") && estatisticaSource.includes("class=\"hc\"") && estatisticaSource.includes("class=\"h-avg\""), 'O Quadro de Honra deve continuar a gerar cartões .hc dinamicamente.');
assert.ok(estatisticaModelSource.includes("bar.insertAdjacentHTML('afterend',html)") && estatisticaModelSource.includes("style.id='est-modelo-78-css'") && estatisticaModelSource.includes('id="est-modelo-78"'), 'O relatório oficial 7.ª/8.ª deve continuar dinâmico e manter o seu CSS próprio.');
assert.equal(document.querySelectorAll('#est-modelo-78').length,0,'#est-modelo-78 é gerado em execução e não pode ser pré-criado no HTML.');



// ADMINISTRAÇÃO — FASE 7, GRUPO 3E: quatro áreas administrativas e conteúdo dinâmico.
const adminTabs = [
  'users','controlo','definicoes','historico'
];
const adminTabIds = ["tab-users","users-search","btn-refresh-users","btn-gerar-contas-professores","btn-mapa-credenciais-professores","teacher-accounts-status","users-pending","users-approved-controls","users-sort","users-filter-class","users-filter-turma","users-filter-gender","users-approved","tab-controlo","btn-salvar-controlo","controlo-tabs-acesso-grid","controlo-tabs-edicao-grid","controlo-btns-grid","controlo-juris-lista","controlo-juris-empty","tab-definicoes","btn-salvar-def","def-subtabs","def-sub-escola","d-emoji","d-sname","d-escola","d-ano","sig-area","sig-input","btn-sig-load","btn-sig-rm","d-cab1","d-cab2","d-cab3","d-cab4","d-cab5","d-dir","d-sped","d-sadm","d-csec","d-cert-conferido","d-doc-sigs","d-pauta-numero","d-pauta-local","d-pauta-dia","d-pauta-mes","d-pauta-ano","d-pauta-data-preview","d-conselho-local","d-conselho-dia","d-conselho-mes","d-conselho-ano","d-conselho-data-preview","d-cert-num","d-cert-decreto","d-cert-processo","d-cert-livro","d-cert-colegio","d-cert-b-branco","d-cert-municipio-escola","d-dt-list","btn-add-dt","d-mg-top","d-mg-bot","d-mg-left","d-mg-right","typo-panel-certificado","typo-panel-pautageral","typo-panel-pautatrim","typo-panel-minipauta","typo-panel-boletim","typo-panel-termo","typo-panel-cartao","typo-panel-lista","d-cert-texto-completo","d-cert-ciclo-basico","d-cert-ciclo-eja","d-cert-label-conferido","d-cert-label-dir","d-cert-rodape-a","d-cert-rodape-b","d-prazo-data","d-prazo-dias","prazo-status-preview","btn-def-prazo","btn-limpar-prazo","def-sub-sistema","d-bloquear-admin-reg","btn-salvar-controlo-reg","section-discs-classe","def-discs-classe-list","btn-salvar-discs-classe","section-discs-prof","def-profs-list","btn-refresh-profs-discs","section-autosync-config","d-autosync-interval","btn-salvar-autosync","autosync-status","quota-pct-label","quota-bar","quota-ops-label","btn-bkp-now","btn-restore","restore-input","btn-limpar-navegacao","limpar-nav-status","btn-concluir-ano-def","btn-consultar-anos","btn-exp-ano-completo","quota-backoff-section","quota-backoff-label","quota-backoff-bar","quota-alert","tab-historico","btn-export-hist","btn-limpar-hist","hist-fil-user","hist-fil-area","hist-fil-de","hist-fil-ate","hist-fil-tipo","btn-hist-filtrar","hist-fil-origem","hist-stats","hist-tbody","hist-empty","hist-pagination"];
const adminTabVisualStart = styles.indexOf('/* ADMINISTRAÇÃO — FASE 7 — GRUPO 3E */');
assert.ok(adminTabVisualStart >= 0, 'Os estilos de Administração — FASE 7, Grupo 3E devem existir.');
const adminTabVisualCss = styles.slice(adminTabVisualStart);
assert.ok(adminTabVisualCss.includes('@media screen'), 'Os estilos de Administração devem estar limitados ao ecrã.');
for (const selector of [
  '#tab-users > .sh','#tab-controlo > .sh','#tab-definicoes > .sh','#tab-historico > .sh',
  '#tab-users .user-card','#tab-users #users-approved-controls',
  '#tab-controlo #controlo-tabs-acesso-grid','#tab-controlo #controlo-tabs-edicao-grid',
  '#tab-controlo #controlo-btns-grid','#tab-controlo #controlo-juris-lista',
  '#tab-definicoes #def-subtabs','#tab-definicoes #def-sub-escola > .g2',
  '#tab-definicoes #def-sub-sistema > .card','#tab-historico #hist-stats',
  '#tab-historico #hist-pagination','#tab-historico #hist-tbody'
]) {
  assert.ok(adminTabVisualCss.includes(selector), 'O Grupo 3E deve uniformizar o componente: '+selector);
}
assert.ok(adminTabVisualCss.includes('@media screen and (max-width:900px)') && adminTabVisualCss.includes('@media screen and (max-width:768px)'), 'As quatro áreas administrativas devem adaptar-se a tablet e telemóvel.');
assert.ok(!adminTabVisualCss.includes('@media print'), 'O Grupo 3E não pode acrescentar regras de impressão.');
assert.ok(!/(?:^|[;:{\\s])[a-z-]*\\s*:\\s*#[0-9a-f]{3,8}(?:[;),\\s}]|$)/i.test(adminTabVisualCss), 'O CSS do Grupo 3E deve usar tokens de tema, sem cores hexadecimais fixas.');
assert.ok(!/display\s*:\s*none/i.test(adminTabVisualCss), 'O Grupo 3E não pode alterar a visibilidade funcional das sub-abas.');
for (const id of adminTabIds) {
  const node=document.getElementById(id);
  assert.ok(node, 'O contrato de Administração deve preservar #'+id+'.');
  assert.equal(document.querySelectorAll('#'+id).length, 1, 'O ID administrativo deve existir uma única vez: #'+id+'.');
  const tab=adminTabs.find(t=>document.getElementById('tab-'+t)?.contains(node));
  assert.ok(tab, '#'+id+' deve permanecer dentro de uma das quatro abas administrativas.');
}
for (const id of ['btn-refresh-users','btn-gerar-contas-professores','btn-mapa-credenciais-professores']) {
  assert.equal(document.querySelector('#tab-users #'+id).parentElement.classList.contains('sh-actions'), true, '#'+id+' deve continuar dentro das acções do cabeçalho.');
}
for (const id of ['btn-salvar-controlo','btn-salvar-def','btn-export-hist','btn-limpar-hist']) {
  const tab=id==='btn-salvar-controlo'?'controlo':id==='btn-salvar-def'?'definicoes':'historico';
  assert.equal(document.querySelector('#tab-'+tab+' #'+id).parentElement.classList.contains('sh-actions'), true, '#'+id+' deve continuar dentro das acções do cabeçalho.');
}
for (const id of ['tab-acesso-cb','tab-edicao-cb','btn-cb','juris-cls-sel','juris-trm-chk','hist-pg','user-card']) {
  assert.equal(document.querySelectorAll('.'+id).length,0,'A classe dinâmica '+id+' não deve ser pré-criada no HTML.');
}
const adminAppSource=readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
assert.ok(adminAppSource.includes('pendingDiv.innerHTML') && adminAppSource.includes('approvedDiv.innerHTML') && adminAppSource.includes('class="user-card"'), 'Os cartões de utilizadores devem continuar a ser gerados pelo app.js.');
assert.ok(adminAppSource.includes('function loadControlTab') && adminAppSource.includes('gAcesso.innerHTML') && adminAppSource.includes('gEdicao.innerHTML') && adminAppSource.includes('gB.innerHTML'), 'As grelhas de permissões devem continuar dinâmicas e ligadas às permissões.');
assert.ok(adminAppSource.includes('function loadJurisConselho') && adminAppSource.includes('class="juris-trm-chk"') && adminAppSource.includes('juris-cls-sel'), 'A configuração de Júris deve continuar gerada dinamicamente.');
assert.ok(adminAppSource.includes('function renderHistStats') && adminAppSource.includes('function renderHistTable') && adminAppSource.includes('hist-pg'), 'As estatísticas, linhas e paginação do Histórico devem continuar dinâmicas.');
assert.ok(adminTabVisualCss.includes('#def-subtabs') && !/#[^\\s,{]*def-sub-sistema[^}]*display\\s*:/i.test(adminTabVisualCss), 'O Grupo 3E não deve substituir a lógica de visibilidade de #def-sub-sistema.');

for (const id of ['sge-mob-topbar','sge-mob-botnav','sge-mob-sidebar','sge-mob-overlay']) assert.ok(mobileSource.includes("id = '"+id+"'"), 'mobile.js deve criar #'+id+'.');
for (const id of ['al-tbody','al-search','al-cls','al-trm','users-pending','users-approved','hist-tbody','hist-pagination','com-subtabs','comunicados-container','conversas-lista']) assert.equal(document.querySelectorAll('#'+id).length,1,'Contrato M3 #'+id+' preservado.');
const mobileAppSource=readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
for (const token of ['btn-ver','btn-edit','btn-del','class="user-card"']) assert.ok(mobileAppSource.includes(token),'Contrato '+token+' preservado.');
assert.ok(mobileListsSource.includes('data-label')&&mobileListsSource.includes('sge-mob-avatar'),'Listas móveis acrescentam data-label e avatares.');

console.log(JSON.stringify({ resultado:'PASS', idsProtegidos:requiredIds.length+tabs.length+dashboardIds.length, abas:tabs.length, grupos:5, pesquisa:{campoRapidoUnico:true,painelAvancadoRenomeado:true} }, null, 2));
dom.window.close();
