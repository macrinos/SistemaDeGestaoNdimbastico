import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../js/print-templates-78.js',import.meta.url),'utf8');
test('Termos usam o modelo 7.ª/8.ª também na 9.ª Classe, sem alargar os outros documentos',()=>{
 assert.match(source,/const termClassAllowed=c=>special\(c\)\|\|String\(c\)==='9'\|\|isEjaClass\(c\)/);
 assert.match(source,/if\(isEjaClass\(a\.classe\)\)\{await printTermEja/);
 assert.match(source,/const order=\['7','8','9'\]/);
 assert.match(source,/String\(a\.classe\)==='9'\?'9\.ª Classe'/);
 assert.match(source,/if\(id==='ter-print-area'\).*termClassAllowed/s);
});
test('Termos EJA reproduzem os três blocos e as secções do modelo oficial',()=>{
 for(const label of ['1º Ano','2º Ano - EJA','_____ Ano'])assert.ok(source.includes(label));
 for(const label of ['L. Portuguesa','L. Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E. M. Cívica','Ed. Visual e Plástica','Ed. Laboral','Empreendedorismo'])assert.ok(source.includes(label));
 for(const label of ['INFORMAÇÕES IMPORTANTES','Disciplina com maior aproveitamento','Tendências reveladas','Aproveitamento final do I Ciclo','Data de conclusão do I Ciclo','O CONSELHO DE NOTAS','O SUBDIRECTOR PEDAGÓGICO','O DIRECTOR'])assert.ok(source.includes(label));
 assert.match(source,/Rúbrica do\(a\) Director\(a\)/);
 assert.match(source,/const directorMarkup=showDirector\?'O DIRECTOR DE TURMA':''/);
 assert.match(source,/Resultado Final:/);
 assert.match(source,/data:image\/jpeg;base64,/);
});
test('Termos são impressos numa única página A4 paisagem sem margens',()=>{
 assert.match(source,/@page\{size:A4 landscape;margin:0\}/);
 assert.match(source,/\.page\.eja-page\{width:297mm!important;height:210mm!important/);
 assert.match(source,/\.page\{width:297mm;height:210mm;padding:0!important;margin:0!important;overflow:hidden\}/);
 assert.match(source,/\.eja-personal\{height:30mm;min-height:30mm/);
});
test('a regra de página única não altera a impressão da Pauta Final',()=>{
 const finalStart=source.indexOf("openPrint('Pauta Final");
 const finalEnd=source.indexOf("return true;",finalStart);
 assert.doesNotMatch(source.slice(finalStart,finalEnd),/\.page\{width:297mm/);
 const termStart=source.indexOf("openPrint('Termo de Frequência ·");
 const termEnd=source.indexOf("return true;",termStart);
 assert.match(source.slice(termStart,termEnd),/\.page\{width:297mm/);
});
test('MFED é calculada pela ponderação MFD/NE e NER/NEO mantém recurso separado',()=>{
 const i=source.indexOf('function ejaTermValue');
 const e=source.indexOf('function ejaTermPanel',i);
 const fn=source.slice(i,e);
 assert.match(fn,/\.6\*\(m==null\?0:Number\(m\)\)\+\.4\*\(ne==null\|\|ne===''\?0:Number\(ne\)\)/);
 assert.match(fn,/if\(key==='rec'\)return n\.rec/);
 assert.doesNotMatch(fn,/key==='mfed'[\s\S]{0,100}n\.rec/);
});
