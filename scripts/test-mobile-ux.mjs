import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../css/mobile.css',import.meta.url),'utf8');
const js=readFileSync(new URL('../js/mobile-ux.js',import.meta.url),'utf8');
assert.match(html,/mobile-ux\.js/);
assert.doesNotMatch(css,/sge-mob-form-card|sgeMobSheetIn|sgeMobShimmer/,'O rollback não deve reintroduzir os estilos experimentais de formulários, modais ou skeletons.');
const dom=new JSDOM(`<!doctype html><body>
<div id="tab-matricula"><div class="card"><div class="g2"><div class="fg"><label>Nome</label><input id="nome"></div></div></div></div>
<div id="notif-list"><div>Professor lançou notas</div><div>Nova actividade</div></div>
<div class="empty"><div class="empty-ico">⏳</div><h3>A carregar dados...</h3></div>
<div id="toasts"><div class="toast er">Falha ao guardar</div><div class="toast ok">Guardado</div></div>
<div class="mo open"><div class="mo-box"><div class="mo-hd">Título</div><div class="mo-ft">Fechar</div></div></div>
</body>`,{runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document;w.eval(js);w.sgeMobileUxRefresh();
assert.ok(d.querySelector('#tab-matricula .card.sge-mob-form-card'));
assert.equal(d.querySelectorAll('#notif-list .sge-mob-feed-item').length,2);
assert.ok(d.querySelector('.empty.sge-mob-skeleton-state[aria-busy="true"]'));
assert.equal(d.querySelector('.toast.er').getAttribute('role'),'alert');
assert.equal(d.querySelector('.toast.ok').getAttribute('role'),'status');
assert.ok(d.querySelector('.mo.sge-mob-sheet .mo-box'));
console.log('M6 mobile UX: PASS — formulários, feed, vazios/esqueletos, acessibilidade dos toasts e modais em bottom sheet.');
w.close();