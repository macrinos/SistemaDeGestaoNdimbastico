import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const improvements = readFileSync(new URL('../js/melhorias.js', import.meta.url), 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://sge.test/' });
const { document, Event } = dom.window;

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

console.log(JSON.stringify({ resultado:'PASS', idsProtegidos:requiredIds.length+tabs.length+dashboardIds.length, abas:tabs.length, grupos:5, pesquisa:{campoRapidoUnico:true,painelAvancadoRenomeado:true} }, null, 2));
dom.window.close();
