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
