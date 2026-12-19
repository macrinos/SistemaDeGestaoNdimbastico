import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../js/sge-topbar.js', import.meta.url), 'utf8');
const dom = new JSDOM(html, { runScripts:'outside-only', url:'https://sge.test/' });
const { window } = dom;
window.eval(script);
const tabs = ['dashboard','matricula','alunos','dados','minipautas','pautastrim','pautageral','conselho','boletim','termos','certificados','cartao','estatistica','definicoes','users','controlo','historico'];
assert.equal(window.document.querySelector('#s-nav .nav-btn[data-tab="comunicados"]'), null,
  'A navegação não deve apresentar a aba removida de Comunicados.');
const clean = value => String(value||'').replace(/^[^\p{L}\p{N}]+/u,'').trim();
const results=[];
for (const tab of tabs) {
  const button=window.document.querySelector('#s-nav .nav-btn[data-tab="'+tab+'"]');
  assert.ok(button,'Botão de navegação ausente: '+tab);
  const titleNode=button.cloneNode(true);
  titleNode.querySelectorAll('.nav-icon,#com-badge,#users-pending-badge').forEach(node=>node.remove());
  const title=clean(titleNode.textContent);
  window.document.getElementById('page-title').textContent=title;
  window.sgeAtualizarMigalhas(tab);
  const section=button.closest('.nav-section[data-section]');
  const expectedSection=section?clean(section.querySelector('.nav-section-hd > span').textContent).toLocaleLowerCase('pt-PT').replace(/^\p{L}/u,c=>c.toLocaleUpperCase('pt-PT')):'';
  const actualSection=window.document.getElementById('tb-section-crumb').textContent;
  const actualSeparator=window.document.getElementById('tb-crumb-separator').hidden;
  assert.equal(actualSection,expectedSection,tab+': texto da secção incorrecto');
  assert.equal(actualSeparator,!expectedSection,tab+': separador incorrecto');
  results.push({aba:tab,migalha:expectedSection?expectedSection+' › '+title:title});
}
console.log(JSON.stringify({resultado:'PASS',total:results.length,abas:results},null,2));
dom.window.close();
