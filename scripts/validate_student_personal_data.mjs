import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const dpaContext = { window: {} };
vm.runInNewContext(fs.readFileSync('js/angola-locations.js','utf8'), dpaContext);
const dpa = dpaContext.window.SGE_ANGOLA_DPA;
assert.equal(Object.keys(dpa).length, 21, 'a DPA deve conter exactamente 21 províncias');
const total = Object.values(dpa).reduce((n, list) => n + list.length, 0);
assert.equal(total, 326, 'a DPA deve conter exactamente 326 municípios');
const expectedCounts = [10,11,23,12,16,7,17,24,27,19,14,12,9,19,17,23,9,23,14,11,9];
assert.deepEqual(Object.values(dpa).map(x=>x.length), expectedCounts, 'a quantidade de municípios por província deve corresponder à Lei 14/24');
assert.ok(dpa.Benguela.includes('Lobito') && dpa.Benguela.includes('Catumbela'));
assert.ok(dpa['Icolo e Bengo'].includes('Sequele'));
assert.ok(dpa['Moxico Leste'].includes('Cazombo'));
assert.ok(dpa.Cuando.includes('Mavinga'));

const app = fs.readFileSync('js/app.js','utf8');
const start = app.indexOf('const _SGE_DPA = window.SGE_ANGOLA_DPA || {};');
const end = app.indexOf('async function editarAluno(id){', start);
assert.ok(start >= 0 && end > start, 'helpers do formulário Editar Aluno devem existir');
const helpers = app.slice(start, end);
const mockElements = {};
const context = {
  window: { SGE_ANGOLA_DPA: dpa },
  $: id => mockElements[id],
  escAttr: s => String(s||'').replace(/"/g,'&quot;')
};
vm.runInNewContext(helpers, context);
assert.match(context._sgeProvinceOptions('Benguela'), /value="Benguela" selected/);
assert.match(context._sgeMunicipalityOptions('Benguela','Lobito'), /value="Lobito" selected/);
assert.match(context._sgeMunicipalityOptions('Huambo','Lobito'), /Registo anterior — Lobito/);
assert.doesNotMatch(context._sgeMunicipalityOptions('Huambo',''), /value="Lobito"/);
assert.match(context._sgeBiIssueOptions('Lobito'), /optgroup label="Benguela"/);
assert.match(context._sgeBiIssueOptions('Lobito'), /value="Lobito" selected/);
assert.match(context._sgeMunicipalityOptions('Benguela','Município legado'), /Registo anterior/);

// Simular os eventos da ficha: pai prioritário, mãe como alternativa,
// município dependente da província e naturalidade sincronizada.
function fakeInput(value='') {
  return { value, innerHTML:'', listeners:{}, addEventListener(type,fn){this.listeners[type]=fn;} };
}
for (const [id,value] of Object.entries({
  'ed-prov':'Benguela','ed-mun':'Lobito','ed-nat':'Lobito',
  'ed-pai':'Pai Teste','ed-mae':'Mãe Teste','ed-enc':''
})) mockElements[id]=fakeInput(value);
context._sgeBindEditPersonalFields();
assert.equal(mockElements['ed-enc'].value,'Pai Teste','o pai deve ter prioridade como encarregado');
mockElements['ed-pai'].value='';
mockElements['ed-pai'].listeners.input();
assert.equal(mockElements['ed-enc'].value,'Mãe Teste','a mãe deve ser encarregada quando o pai está ausente');
mockElements['ed-prov'].value='Huambo';
mockElements['ed-prov'].listeners.change();
assert.match(mockElements['ed-mun'].innerHTML,/value="Huambo"/);
assert.doesNotMatch(mockElements['ed-mun'].innerHTML,/value="Lobito"/);
assert.equal(mockElements['ed-nat'].value,'','a naturalidade deve ser limpa ao mudar de província');
mockElements['ed-mun'].value='Huambo';
mockElements['ed-mun'].listeners.change();
assert.equal(mockElements['ed-nat'].value,'Huambo','a naturalidade deve acompanhar o município');

assert.match(app, /a\.enc=a\.pai \|\| a\.mae \|\| ''/);
assert.match(app, /a\.nat=a\.mun \|\| ''/);
assert.match(app, /a\.biLoc=gv\('ed-biloc'\)/);
assert.match(app, /await dbPut\('alunos',a\)/);
assert.match(app, /scheduleAutoSync\(\)/);
assert.match(app, /_sgeBindEditPersonalFields\(\)/);
assert.match(app, /if \(typeof loadTermos === 'function'\) loadTermos\(\)/);
assert.match(app, /if \(typeof loadCertificados === 'function'\) loadCertificados\(\)/);

const index = fs.readFileSync('index.html','utf8');
assert.ok(index.indexOf('js/angola-locations.js') < index.indexOf('js/app.js'), 'DPA deve carregar antes do app.js');
const sw = fs.readFileSync('sw.js','utf8');
assert.match(sw, /sge-v6\.3-student-personal-data-angola-dpa/);
assert.match(sw, /\/js\/angola-locations\.js/);
console.log('Validação dos dados pessoais: 21 províncias, 326 municípios, listas dependentes, encarregado automático e integração documental aprovados.');
