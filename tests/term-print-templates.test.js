import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../js/print-templates-78.js',import.meta.url),'utf8');
const termStart=source.indexOf('async function printTerm(win)');
const termEnd=source.indexOf('\nfunction handles(',termStart);
const termSource=source.slice(termStart,termEnd);

test('Termos usam o mesmo motor e estrutura para 7.ª, 8.ª, 9.ª e EJA',()=>{
 assert.match(source,/const termClassAllowed=c=>\['7','8','9'\]\.includes\(String\(c==null\?'':c\)\.trim\(\)\)\|\|isEjaClass\(c\)/);
 assert.match(termSource,/const termIsEja=isEjaClass\(a\.classe\)/);
 assert.match(termSource,/termIsEja\?\['EJA1','EJA2',''\]:\['7','8','9'\]/);
 assert.match(termSource,/term-panel-meta-top/);
 assert.doesNotMatch(source,/printTermEja|eja-page|eja-panels|EJA_LOGO_DATA/);
 assert.match(source,/if\(id==='ter-print-area'\).*termClassAllowed/s);
});

test('Termo apresenta Ano Lectivo, classe, turma e período em cada coluna, sem linha geral nem Resultado Final',()=>{
 assert.match(termSource,/const meta='';/);
 assert.match(termSource,/term-panel-meta-bottom/);
 assert.match(termSource,/Período: /);
 assert.match(termSource,/Ano Lectivo /);
 assert.doesNotMatch(termSource,/Resultado Final:/);
 assert.doesNotMatch(termSource,/term-result/);
});

test('As três colunas mantêm dimensões iguais mesmo com notas em falta',()=>{
 assert.match(termSource,/\.term-panels\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:2mm;align-items:stretch;height:105mm;min-height:105mm\}/);
 assert.match(termSource,/\.term-panel\{height:105mm;min-height:105mm;max-height:105mm;display:flex;flex-direction:column/);
 assert.match(termSource,/.term-panel table{height:70mm;min-height:70mm;max-height:70mm;flex:0 0 70mm/);
 assert.match(termSource,/.term-panel tbody tr{height:5mm;max-height:5mm}/);
 assert.match(termSource,/overflow:hidden;line-height:1/);
 assert.match(termSource,/\.term-panel th:first-child,\.term-panel td:first-child\{text-align:left;width:36mm;white-space:nowrap\}/);
 assert.match(termSource,/\.term-panel \.director-sign\{height:8mm;min-height:8mm;max-height:8mm;flex:0 0 8mm\}/);
 assert.match(termSource,/\.term-panel \.term-date\{height:6mm;min-height:6mm;max-height:6mm;flex:0 0 6mm;margin-top:1mm\}/);
});

test('Termos mantêm uma única página A4 horizontal e não alteram a Pauta Final',()=>{
 const termPrint=source.slice(source.indexOf("openPrint('Termo de Frequência ·"),termEnd);
 assert.match(termPrint,/openPrint\('Termo de Frequência · '\+a\.nome,'A4','landscape'/);
 assert.match(termPrint,/\.page\{width:297mm;height:210mm;padding:0!important;margin:0!important;overflow:hidden;font-family:/);
 const finalStart=source.indexOf("openPrint('Pauta Final");
 const finalEnd=source.indexOf('return true;',finalStart);
 assert.doesNotMatch(source.slice(finalStart,finalEnd),/\.page\{width:297mm/);
});


test('Termos apresentam os nomes completos das disciplinas e alargam a primeira coluna',()=>{
 assert.match(source,/const termDisciplineLabel=d=>/);
 assert.match(termSource,/esc\(termDisciplineLabel\(d\)\)/);
 assert.match(termSource,/width:36mm;white-space:nowrap/);
 assert.ok(!termSource.includes("esc(abbr(d))+'</td><td>'+dec(n.mt1)"));
});

test('Cada coluna identifica a classe, turma, número de ordem, período e ano lectivo',()=>{
 assert.match(source,/function termOrderNumber\(student,allStudents\)/);
 assert.match(source,/student\.ordem,student\.numeroOrdem,student\.nOrdem,student\._historicoEnrollment\?\.order_number/);
 assert.match(source,/if\(student\._historicoCentral\)return ''/);
 assert.match(termSource,/Nº '\+esc\(orderNumber\|\|'--'\)/);
 assert.match(termSource,/Turma: '\+esc\(h\?h\.turma:'--'\)/);
 assert.match(termSource,/Período: '\+esc\(period\)/);
 assert.match(termSource,/Ano Lectivo '\+esc\(hy\|\|'---'\)/);
 assert.ok(termSource.includes("label+'</b><span>Turma:"));
});

test('Termos usam 8pt nas tabelas, títulos, dados pessoais e assinaturas',()=>{
 assert.match(termSource,/\.page \.term-panel table,\.page \.term-panel th,\.page \.term-panel td\{font-family:"Times New Roman",serif!important;font-size:8pt!important\}/);
 assert.match(termSource,/\.page \.term-panel-meta,\.page \.term-panel-meta-top,\.page \.term-panel-meta-bottom\{font-family:"Times New Roman",serif!important;font-size:8pt!important\}/);
 assert.match(termSource,/\.page \.personal-grid,\.page \.sigs,\.page \.sig,\.page \.sig b,\.page \.sig span,\.page \.director-sign,\.page \.term-date\{font-family:"Times New Roman",serif!important;font-size:8pt!important\}/);
});

test('Cabeçalho usa 10pt e preserva o nome exacto da escola, com o título do documento a negrito',()=>{
 assert.match(termSource,/\.page \.sl,\.page \.s4\{font-family:"Times New Roman",serif!important;font-size:10pt!important\}/);
 assert.match(termSource,/\.page \.sl\{font-weight:400!important\}/);
 assert.match(termSource,/\.page \.s0\{font-weight:400!important\}/);
 assert.match(termSource,/\.page \.s4\{font-weight:700!important\}/);
 assert.doesNotMatch(termSource,/\.page \.s4\{[^}]*text-transform:uppercase/);
 assert.match(source,/st\.escola\|\|''/);
 assert.match(termSource,/\.page \.doc-title\{font-family:"Times New Roman",serif!important;font-size:10pt!important;font-weight:700!important\}/);
});

test('MFD é arredondada à unidade em todos os modelos e exportações',()=>{
 const app=fs.readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
 const xlsm=fs.readFileSync(new URL('../js/pauta-xlsm-engine.js',import.meta.url),'utf8');
 const cert=fs.readFileSync(new URL('../js/certificados.js',import.meta.url),'utf8');
 const docx=fs.readFileSync(new URL('../js/certificados-docx.js',import.meta.url),'utf8');
 assert.ok(app.includes('return Math.round(((v1||0)+(v2||0)+(v3||0))/3);'));
 assert.ok(app.includes('String(Math.round(Number(mfd)))'));
 assert.ok(app.includes('_sgeHtmlCelulaNotaOficial(notaOficial,0,'));
 assert.ok(app.includes('_sgeHtmlCelulaNotaOficial(oficial,0,'));
 assert.ok(!app.includes('_sgeHtmlCelulaNotaOficial(oficial,2,'));
 assert.ok(!app.includes('mfd !== null ? parseFloat(mfd).toFixed(2)'));
 assert.ok(!app.includes('mfd != null ? parseFloat(mfd).toFixed(2)'));
 assert.ok(source.includes("?Math.round(v.reduce("));
 assert.ok(termSource.includes('class="mfd">\'+num(f)'));
 assert.ok(xlsm.includes("Math.round(Number(mfd))"));
 assert.ok(cert.includes("const mediaFinalDisciplina = Math.round(media)"));
 assert.ok(docx.includes("const mediaDisciplina = Math.round(valores.reduce"));
});
