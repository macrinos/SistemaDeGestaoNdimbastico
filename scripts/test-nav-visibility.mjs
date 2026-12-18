import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = app.indexOf('function atualizarVisibilidadeSecoesNav()');
const endMarker = '\n}\n\nfunction abrirSeccaoDoTab';
const end = app.indexOf(endMarker, start);
assert.notEqual(start, -1, 'Função atualizarVisibilidadeSecoesNav não encontrada.');
assert.notEqual(end, -1, 'Limite da função de visibilidade não encontrado.');
const functionSource = app.slice(start, end + 2);

const cases = [
  { name: 'administrador', role: 'admin', visible: ['matricula','alunos','dados','minipautas','pautastrim','pautageral','conselho','boletim','termos','certificados','cartao','estatistica','definicoes','users','controlo','historico'], admin: true },
  { name: 'direcção', role: 'direccao', visible: ['matricula','alunos','dados','minipautas','pautastrim','pautageral','conselho','boletim','termos','certificados','cartao','estatistica'], admin: false },
  { name: 'professor', role: 'professor', visible: ['alunos','minipautas','pautastrim','boletim'], admin: false },
  { name: 'professor sem acesso a grupos', role: 'professor', visible: [], admin: false }
];

const sections = ['secretaria','avaliacao','documentos','relatorios','administracao'];
const results = [];

for (const scenario of cases) {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { window } = dom;
  const document = window.document;
  window.currentUser = { role: scenario.role };
  window.eval(functionSource);

  // Reproduz a estrutura gerada por mobile.js a partir do menu HTML real.
  const mobile = document.createElement('div');
  mobile.id = 'sge-mob-sidebar';
  document.body.appendChild(mobile);
  for (const sectionId of sections) {
    const original = document.querySelector('#s-nav .nav-section[data-section="' + sectionId + '"]');
    const heading = document.createElement('div');
    heading.className = 'msid-sec';
    heading.dataset.section = sectionId;
    mobile.appendChild(heading);
    for (const button of original.querySelectorAll('.nav-section-body > .nav-btn[data-tab]')) {
      const item = document.createElement('button');
      item.className = 'msid-item';
      item.dataset.tab = button.dataset.tab;
      mobile.appendChild(item);
    }
  }

  for (const button of document.querySelectorAll('#s-nav .nav-section-body > .nav-btn[data-tab]')) {
    const allowed = scenario.visible.includes(button.dataset.tab);
    button.style.display = allowed ? '' : 'none';
  }
  const adminSection = document.querySelector('#s-nav .nav-section[data-section="administracao"]');
  for (const button of adminSection.querySelectorAll('.nav-btn[data-tab]')) {
    button.style.display = scenario.admin ? '' : 'none';
  }

  assert.doesNotThrow(() => window.eval('atualizarVisibilidadeSecoesNav()'), scenario.name + ': a função não pode lançar excepções.');

  for (const sectionId of sections) {
    const section = document.querySelector('#s-nav .nav-section[data-section="' + sectionId + '"]');
    const visibleButtons = [...section.querySelectorAll('.nav-section-body > .nav-btn[data-tab]')]
      .filter(button => button.style.display !== 'none');
    const expectedVisible = visibleButtons.length > 0 && (sectionId !== 'administracao' || scenario.admin);
    assert.equal(section.style.display !== 'none', expectedVisible, scenario.name + ': visibilidade do grupo ' + sectionId);
    assert.ok(section.querySelector('.nav-section-hd > span'), scenario.name + ': título directo do grupo ' + sectionId);

    const mobileHeading = mobile.querySelector('.msid-sec[data-section="' + sectionId + '"]');
    assert.equal(mobileHeading.style.display !== 'none', expectedVisible, scenario.name + ': título móvel ' + sectionId);
  }

  const adminVisible = adminSection.style.display !== 'none';
  assert.equal(adminVisible, scenario.admin, scenario.name + ': Administração só pode aparecer a administrador.');
  results.push({ perfil: scenario.name, semExcepcoes: true, gruposVisiveis: sections.filter(id => document.querySelector('#s-nav .nav-section[data-section="' + id + '"]').style.display !== 'none'), administracaoVisivel: adminVisible });
  dom.window.close();
}

console.log(JSON.stringify({ resultado: 'PASS', cenarios: results }, null, 2));
