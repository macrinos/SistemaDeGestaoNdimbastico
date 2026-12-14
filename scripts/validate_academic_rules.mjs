import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source = fs.readFileSync('js/app.js', 'utf8');
const certSource = fs.readFileSync('js/certificados.js', 'utf8');
function extractFrom(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('Função não encontrada: ' + name);
  const end = src.indexOf('\n}', start);
  if (end < 0) throw new Error('Fim não encontrado: ' + name);
  return src.slice(start, end + 2);
}
function extract(name) { return extractFrom(source, name); }
const context = {
  Map,
  S: { directores: [], discsPorClasse: {} },
  DISC_BASE: ['Língua Portuguesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'],
  getN(notas, id, disc) {
    return notas.find(n => n.disciplina === disc) || {disciplina:disc,mt1:null,mt2:null,mt3:null,mac1:null,mac2:null,mac3:null,ne:null,rec:null};
  },
  getN_map(notasMap, id, disc, ano) {
    const key = id + '__' + disc + '__' + String(ano || '').replace(/\//g,'_');
    return notasMap.get(key) || {disciplina:disc,mt1:null,mt2:null,mt3:null,mac1:null,mac2:null,mac3:null,ne:null,rec:null};
  }
};
const names = ['pNota','discs','_sgeIsEducacaoFisica','_sgeDiscsResultado','calcMT','calcMFD','calcMediaGeral','calcNotaFinalEJA','calcSit'];
vm.createContext(context);
vm.runInContext(names.map(extract).join('\n') + '\n' + `function _sgeNotaFinalOficial(aluno,disciplina,nota,ano,mfd,isExame){ return isExame ? calcNotaFinalEJA(nota,mfd) : mfd; }` + '\nthis.api={discs,calcMT,calcMFD,calcMediaGeral,calcNotaFinalEJA,calcSit};', context);
vm.runInContext(extractFrom(certSource,'_sgeCanonicalCertSlot') + '\nthis.certSlot=_sgeCanonicalCertSlot;', context);
const api = context.api;
function marks(subjects, changes = {}) {
  return subjects.map(d => Object.assign({disciplina:d,mt1:12,mt2:12,mt3:12,mac1:12,mac2:12,mac3:12,ne:12,rec:null}, changes[d] || {}));
}
const subjects9 = ['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const subjectsEJA = ['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
assert.equal(api.calcMT(10,11),11);
assert.equal(api.calcMFD(9,10,11),10);
assert.equal(api.calcNotaFinalEJA({ne:9,rec:null},10),10);
assert.equal(api.calcNotaFinalEJA({ne:15,rec:null},null),6,'MFD vazia deve valer zero, mas a NE continua a contribuir com 40%');
assert.equal(api.calcNotaFinalEJA({ne:null,rec:null},null),null,'MFD e NE simultaneamente vazias devem manter MFED vazia');
context.S.directores = [{classe:'9',turma:'A',lingua:'Língua Francesa'}];
let selected = api.discs({classe:'9',turma:'A'});
assert(selected.includes('Língua Francesa') && !selected.includes('Língua Inglesa'));
context.S.directores = [];
selected = api.discs({classe:'9',turma:'B',lingua:'Francês'});
assert(selected.includes('Língua Francesa') && !selected.includes('Língua Inglesa'));
context.S.discsPorClasse = {'9':['Língua Portuguesa','Matemática','Empreendedorismo']};
selected = api.discs({classe:'9',turma:'B',lingua:'Francês'});
assert(!selected.includes('Empreendedorismo') && selected.includes('Língua Francesa'),'o modelo da 9.ª Classe não inclui Empreendedorismo e exige uma língua activa');
context.S.discsPorClasse = {};
let n = marks(subjects9);
assert.equal(api.calcSit({id:'1',classe:'9',turma:'A'},n,'2025/2026'),'Apto/a');
assert.equal(api.calcSit({id:'1b',classe:'9',turma:'A'},[],'2025/2026'),'Não Apto/a','notas em falta no modelo de exame contam como negativas, não como desistência automática');
n = marks(subjects9, {'Língua Portuguesa':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9}});
assert.equal(api.calcSit({id:'2',classe:'9',turma:'A'},n,'2025/2026'),'Recurso');
n = marks(subjects9, {'Biologia':{mt1:5,mt2:5,mt3:5,mac1:5,mac2:5,mac3:5,ne:5}});
assert.equal(api.calcSit({id:'3',classe:'9',turma:'A'},n,'2025/2026'),'Não Apto/a');
n = marks(subjects9, {'Língua Portuguesa':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9},'Matemática':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9}});
assert.equal(api.calcSit({id:'4',classe:'9',turma:'A'},n,'2025/2026'),'Não Apto/a');
n = marks(subjects9, {'Biologia':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9},'Física':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9},'Química':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9},'Geografia':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9}});
assert.equal(api.calcSit({id:'5',classe:'9',turma:'A'},n,'2025/2026'),'Não Apto/a');
n = marks(subjects9, {'Língua Portuguesa':{mt1:9,mt2:9,mt3:9,mac1:9,mac2:9,mac3:9,ne:9,rec:10}});
assert.equal(api.calcSit({id:'6',classe:'9',turma:'A'},n,'2025/2026'),'Apto/a');
n = marks(subjectsEJA, {'Ed. Física':{mt1:0,mt2:0,mt3:0,mac1:0,mac2:0,mac3:0,ne:0}});
assert.equal(api.calcSit({id:'7',classe:'EJA2',turma:'A'},n,'2025/2026'),'Apto/a');
assert.equal(api.calcMediaGeral({id:'8',classe:'EJA2',turma:'A'},n,'2025/2026'),12);
assert(Number.isInteger(api.calcMediaGeral({id:'8b',classe:'EJA2',turma:'A'},n,'2025/2026')),'média geral EJA deve ser arredondada a inteiro');
n = marks(subjectsEJA).filter(x => x.disciplina !== 'Ed. Física');
assert.equal(api.calcSit({id:'9',classe:'EJA2',turma:'A'},n,'2025/2026'),'Apto/a');
n = marks(subjectsEJA, {'Ed. Física':{mt1:0,mt2:0,mt3:0,mac1:0,mac2:0,mac3:0,ne:0}});
assert.equal(api.calcSit({id:'10',classe:'EJA1',turma:'A'},n,'2025/2026'),'Transita','Educação Física também não pode afectar a transição do 1.º Ano EJA');
assert.equal(api.calcMediaGeral({id:'11',classe:'EJA1',turma:'A'},n,'2025/2026'),12,'Educação Física deve ser excluída da média do 1.º Ano EJA');
const mapNotes = new Map(n.map(x => ['12__'+x.disciplina+'__2025_2026',x]));
assert.equal(api.calcSit({id:'12',classe:'EJA2',turma:'A'},mapNotes,'2025/2026'),'Apto/a','o caminho Map usado pelas vistas deve aplicar os mesmos critérios oficiais');
assert.equal(context.certSlot('Física',false),'Física','Física (disciplina) não pode ser confundida com Educação Física');
assert.equal(context.certSlot('Ed. Física',false),'Ed. Física','a abreviatura de Educação Física deve ser normalizada');
assert.equal(context.certSlot('Educação Física',true),'Ed. Física','a designação completa de Educação Física deve ser normalizada');
assert.equal(context.certSlot('Língua Francesa',false),'Língua Estrangeira','Francês e Inglês ocupam uma única parcela na média do ciclo');
assert.equal(context.certSlot('Educação Laboral e Empreendedorismo',true),'Ed. Laboral','a disciplina combinada EJA deve ocupar uma única parcela');
context.S.discsPorClasse.EJA2=['Língua Portuguesa','Matemática','Biologia','Física','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const notasEJASemQuimica=marks(subjectsEJA).filter(x=>x.disciplina!=='Química');
assert.equal(api.calcMediaGeral({id:'13',classe:'EJA2',turma:'A'},notasEJASemQuimica,'2025/2026'),11,'a disciplina EJA em falta deve valer zero no divisor fixo de 11');
assert.equal(api.calcSit({id:'13',classe:'EJA2',turma:'A'},notasEJASemQuimica,'2025/2026'),'Não Apto/a','uma disciplina oficial EJA sem qualquer nota não pode desaparecer dos critérios de aprovação');
context.S.discsPorClasse['9']=['Língua Portuguesa','Matemática','Biologia','Física','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const notas9SemQuimica=marks(subjects9).filter(x=>x.disciplina!=='Química');
assert.equal(api.calcMediaGeral({id:'14',classe:'9',turma:'A'},notas9SemQuimica,'2025/2026'),11,'a disciplina da 9.ª em falta deve valer zero no divisor fixo de 12');
assert.equal(api.calcSit({id:'14',classe:'9',turma:'A'},notas9SemQuimica,'2025/2026'),'Não Apto/a','uma disciplina oficial da 9.ª sem qualquer nota não pode desaparecer dos critérios de aprovação');
console.log('24 verificações académicas passaram.');
