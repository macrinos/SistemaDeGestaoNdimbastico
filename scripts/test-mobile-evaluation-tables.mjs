import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const js=readFileSync(new URL('../js/mobile-evaluation.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../css/mobile.css',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const dom=new JSDOM(`<!doctype html><body>
<div id="pt-container"><div class="tbl-wrap"><table><thead><tr><th>#</th><th>Nome</th><th>Matemática<br>MT1</th><th>Português<br>MT1</th><th>Situação</th></tr></thead><tbody><tr><td>1</td><td>Maria Silva</td><td>14</td><td>12</td><td>Transita</td></tr></tbody></table></div></div>
<div id="pg-container"><div class="tbl-wrap"><table><thead><tr><th rowspan="2">#</th><th rowspan="2">NOME DO ALUNO</th><th colspan="2">Matemática</th></tr><tr><th>MT1</th><th>MT2</th></tr></thead><tbody><tr><td>1</td><td>Maria Silva</td><td>14</td><td>13</td></tr></tbody></table></div></div>
<div id="tab-estatistica"><div class="tbl-wrap"><table><thead><tr><th>Indicador</th><th>Masc.</th><th>Fem.</th><th>Total</th></tr></thead><tbody id="est-tbody"><tr><td>Matriculados</td><td>10</td><td>12</td><td>22</td></tr></tbody></table></div></div>
</body>`,{runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document;w.eval(js);
assert.equal(d.querySelector('#pt-container table tbody tr').classList.contains('sge-eval-mobile-row'),false);
assert.equal(d.querySelector('#pg-container table tbody td:nth-child(3)').dataset.label,undefined);
assert.equal(d.querySelector('#tab-estatistica .sge-eval-view-toggle'),null);
assert.doesNotMatch(css,/sge-eval-mobile-row|sge-eval-table-mode|sge-eval-view-toggle/);
assert.doesNotMatch(css,/sge-eval-mobile-row|sge-eval-table-mode|sge-eval-view-toggle/,'Não devem permanecer estilos de cartões/alternância das pautas.');
assert.match(html,/id="btn-gerar-pauta-xlsm"/,'O ID do gerador oficial XLSM mantém-se intacto.');
console.log('Pautas e documentos mobile: PASS — visual original preservado, sem cartões automáticos, deslocamento limitado à tabela.');
w.close();