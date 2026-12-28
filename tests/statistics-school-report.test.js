import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../supabase/migrations/20261216200538_estatisticas_escolares.sql',import.meta.url),'utf8');

function createHarness(ExcelJSOverride){
 const year='2025/2026';
 const students=[
  {id:'s7m',classe:'7',turma:'A',sexo:'M'},
  {id:'s7f',classe:'7',turma:'A',sexo:'F',_desistidoTri:2},
  {id:'s7f2',classe:'7',turma:'A',sexo:'F'},
  {id:'s7b',classe:'7',turma:'B',sexo:'M'},
  {id:'s9m',classe:'9',turma:'B',sexo:'M',obs:'TRANSFERIDA'},
  {id:'eja1f',classe:'EJA1',turma:'C',sexo:'F'}
 ];
 const notes=[];
 function add(id,disc,tri,mark){
  let note=notes.find(n=>n.alunoId===id&&n.disciplina===disc);
  if(!note){note={id:id+'__'+disc+'__'+year.replace('/','_'),alunoId:id,disciplina:disc,anoLectivo:year};notes.push(note);}
  note['mt'+tri]=mark;
 }
 ['Português','Matemática','Biologia'].forEach(d=>{
  add('s7m',d,1,12);add('s7m',d,2,13);add('s7m',d,3,14);
  add('s7f',d,1,d==='Matemática'?8:12);
  add('s7f2',d,1,12);
 });
 ['Português','Matemática','Biologia'].forEach(d=>{add('s9m',d,1,null);});
 ['Português','Matemática'].forEach(d=>{add('eja1f',d,1,11);add('eja1f',d,2,12);add('eja1f',d,3,13);});
 // Nota baixa de Educação Física não pode reprovar o EJA1, disciplina não incluída no currículo oficial EJA.
 add('eja1f','Ed. Física',1,0);
 const fallbackNote=notes.find(n=>n.alunoId==='s7m'&&n.disciplina==='Biologia');
 fallbackNote.mt1=null;fallbackNote.mac1=10;fallbackNote.npt1=14;
 const persisted={rows:[],upsertOptions:null};
 const workbook={blob:null,filename:null,clicked:false};
 const document={
  readyState:'loading',addEventListener(){},
  createElement(){return {style:{},click(){workbook.clicked=true;},remove(){},set download(value){workbook.filename=value;}};},
  body:{appendChild(){}}
 };
 const context={
  console:{log(){},warn(){},error(){}},
  document,
  URL:{createObjectURL(blob){workbook.blob=blob;return 'blob:statistics';},revokeObjectURL(){}},
  setTimeout:fn=>fn(),
  Date,Map,Set,Promise,Number,String,Array,Object,Math,JSON,RegExp,Blob,
  ExcelJS:ExcelJSOverride,
  S:{ano:year},
  currentUser:{id:'admin-1'},
  dbByIdx:async()=>students,
  getAllNotasAno:async()=>notes,
  _buildNotasMap:arr=>new Map(arr.map(n=>[n.id,n])),
  _sgeDiscsResultado:a=>a.classe==='EJA1'?['Português','Matemática']:['Português','Matemática','Biologia'],
  getN_map:(map,id,disc,yr)=>map.get(id+'__'+disc+'__'+String(yr||'').split('/').join('_'))||{},
  calcMT:(mac,npt)=>Math.round((Number(mac)+Number(npt))/2),
  _SB:{_clientWrite:{from(table){
   assert.equal(table,'estatisticas_escolares');
   return {upsert:async(row,opts)=>{persisted.rows.push(row);persisted.upsertOptions=opts;return {error:null};}};
  }}},
  toast(){}
 };
 context.window=context;
 vm.runInNewContext(source,context,{filename:'statistics-school-report.js'});
 return {api:context.SGEStatistics,persisted,workbook,students,notes,context};
}

test('calcula matrícula e aproveitamento por turma, trimestre e sexo',async()=>{
 const h=createHarness();
 const result=await h.api.computeAll();
 assert.equal(result.groups.length,4);
 const g7=result.groups.find(g=>g.classCode==='7'&&g.turma==='A');
 assert.ok(g7);
 assert.deepEqual(JSON.parse(JSON.stringify(g7.statistics[0].counts.approved)),{M:1,F:1});
 assert.deepEqual(JSON.parse(JSON.stringify(g7.statistics[0].counts.failed)),{M:0,F:0});
 assert.equal(g7.statistics[0].counts.dropout.F,1);
 assert.equal(g7.statistics[1].counts.dropout.F,1);
 assert.equal(g7.statistics[2].counts.dropout.F,1);
 const eja=result.groups.find(g=>g.classCode==='EJA1');
 assert.equal(eja.statistics[0].counts.approved.F,1);
 assert.equal(eja.statistics[0].counts.failed.F,0);
 const g9=result.groups.find(g=>g.classCode==='9');
 assert.equal(g9.statistics[0].counts.transferred.M,1);
 assert.equal(g9.statistics[0].enrolled.M,0,'Transferido à saída não deve continuar no total de matriculados.');
});

test('guarda somente agregados por ano lectivo no Supabase',async()=>{
 const h=createHarness();
 const saved=await h.api.save();
 assert.equal(saved.ok,true);
 assert.equal(h.persisted.rows.length,1);
 const row=h.persisted.rows[0];
 assert.equal(row.ano_lectivo,'2025/2026');
 assert.equal(row.gerado_por,'admin-1');
 assert.equal(row.dados.length,4);
 const groupA=row.dados.find(x=>x.classe==='7'&&x.turma==='A');
 assert.deepEqual(JSON.parse(JSON.stringify(groupA.matriculados)),{MF:3,F:2});
 assert.deepEqual(JSON.parse(JSON.stringify(groupA.trimestres[0].aprovados)),{MF:2,F:1});
 assert.ok(!JSON.stringify(row.dados).includes('s7m'));
 assert.equal(h.persisted.upsertOptions.onConflict,'ano_lectivo');
});

test('exporta todas as turmas num único XLSX real, com modelo e impressão por folha',async()=>{
 const require=(await import('node:module')).createRequire(import.meta.url);
 const ExcelJS=require('exceljs');
 const h=createHarness(ExcelJS);
 await h.api.exportExcel();
 assert.ok(h.workbook.blob,'O XLSX deve ser convertido num Blob para download.');
 assert.equal(h.workbook.clicked,true,'O download do Excel deve ser iniciado.');
 assert.equal(h.workbook.filename,'estatistica_matricula_aproveitamento_2025_2026.xlsx');
 const buffer=Buffer.from(await h.workbook.blob.arrayBuffer());
 const wb=new ExcelJS.Workbook();
 await wb.xlsx.load(buffer);
 assert.equal(wb.worksheets.length,3);
 const ws=wb.worksheets[0];
 assert.equal(ws.getCell('A1').value,'TURMA A');
 assert.equal(ws.getCell('A2').value,'MATRÍCULA E APROVEITAMENTO');
 assert.equal(ws.getCell('B3').value,'C/APROV.');
 assert.equal(ws.getCell('B4').value,'MF');
 assert.equal(ws.getCell('B5').value,2,'MF deve somar Masculino e Feminino.');
 assert.equal(ws.getCell('C5').value,1,'F deve contar apenas Feminino.');
 assert.equal(ws.getCell('P5').value,1);
 assert.equal(ws.getCell('P5').numFmt,'0%');
 assert.equal(ws.getCell('A2').fill.fgColor.argb,'FF8CCB4E');
 assert.equal(ws.pageSetup.orientation,'landscape');
 assert.equal(ws.pageSetup.paperSize,8);
 assert.equal(ws.pageSetup.fitToWidth,1);
 assert.equal(ws.pageSetup.fitToHeight,0);
 assert.equal(ws.pageSetup.printArea,'A1:W21');
 assert.equal(ws.getCell('A12').value,'TURMA B');
 assert.equal(ws.model.merges.length,52);
});

test('MF representa o total dos sexos e F mantém apenas o feminino no modelo complementar',()=>{
 const model=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
 assert.match(model,/const sexTotals=\{M:alunos\.length,F:alunos\.filter\(a=>sex\(a\)==='F'\)\.length\}/);
 assert.match(model,/totals\[st\]\.M\+\+/);
 assert.match(model,/if\(sex\(a\)==='F'\)totals\[st\]\.F\+\+/);
 assert.match(model,/Array\(11\)\.fill\('<th>MF<\/th><th>F<\/th>'\)/);
});
test('resumos comparativos não voltam a somar o feminino ao MF',()=>{
 const model=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
 assert.doesNotMatch(model,/rows\[i\]\.pos\.M\+rows\[i\]\.pos\.F/);
 assert.doesNotMatch(model,/arr\[i\]\.pos\.M\+arr\[i\]\.pos\.F/);
});
test('modelo complementar abrange 7.ª, 8.ª, 9.ª e os dois anos EJA',()=>{
 const model=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
 assert.match(model,/CL=new Set\(\['7','8','9','EJA1','EJA2'\]\)/);
 assert.match(model,/MODELO ESTATÍSTICO COMPLEMENTAR — TODAS AS CLASSES/);
});
test('exportação agrupa várias turmas da mesma classe numa única folha Excel',()=>{
 const report=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
 assert.match(report,/const byClass=new Map\(\)/);
 assert.match(report,/addExcelJsClassSheet\(wb,classCode,groups\)/);
 assert.match(report,/uma folha por classe/);
});
test('reset reporta explicitamente a eliminação dos snapshots estatísticos',()=>{
 const edge=fs.readFileSync(new URL('../supabase/functions/reset-system/index.ts',import.meta.url),'utf8');
 assert.match(edge,/estatisticas_escolares:statisticsDeleted/);
 assert.match(migration,/DELETE FROM public\.estatisticas_escolares/i);
});
test('estatísticas só calculam depois da selecção de classe e turma',()=>{
 const app=fs.readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
 const start=app.indexOf('async function loadEst(){'),end=app.indexOf('function toggleEstChart',start);
 const load=app.slice(start,end);
 assert.match(load,/if\(!c\|\|!t\)\{clearStats/);
 assert.match(load,/String\(a\.classe\|\|''\)===String\(c\)&&String\(a\.turma\|\|''\)===String\(t\)/);
 assert.match(load,/dbByIdx\('notas','aid',a\.id\)/);
 assert.match(load,/dbGet\('cfg',statsCacheKey\)/);
 const report=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
 assert.match(report,/async function computeSelected\(classCode,turma\)/);
 assert.match(report,/window\.dbPutRemote\('cfg',\{k:key,v:data\}\)/);
 assert.match(report,/Seleccione a classe e a turma para carregar as estatísticas/);
 assert.doesNotMatch(report.slice(report.indexOf('async function render(){'),report.indexOf('function borderSide')),/computeAll\(\)/);
});
test('mudar classe ou turma só carrega os dados da turma seleccionada',()=>{
 const app=fs.readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
 const start=app.indexOf('// Estatística: os filtros classe/turma');
 const end=app.indexOf('document.querySelectorAll(\'[data-honra]\')',start);
 const listeners=app.slice(start,end);
 assert.doesNotMatch(listeners,/popTurmas\('est-trm',true\)/);
 const report=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
 assert.match(report,/turmaFilter\?\.addEventListener\('change',async\(\)=>/);
 assert.match(report,/window\.dbGet\('cfg',key\)/);
});
test('a cache estatística IndexedDB é invalidada após alterações de alunos ou notas',()=>{
 const app=fs.readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
 assert.match(app,/async function _sgeInvalidateStatisticsCache\(\)/);
 assert.match(app,/startsWith\('sge_stats_turma_v1\|'\)/);
 assert.match(app,/if\(store==='alunos'\|\|store==='notas'\)_sgeInvalidateStatisticsCache\(\)/);
});
test('cálculo geral reutiliza as matrizes de alunos e notas já carregadas',()=>{
 const report=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
 assert.match(report,/current\.alunos/);
 assert.match(report,/current\.notas/);
 assert.match(report,/computedCache/);
});
test('modelo complementar bloqueia renderização concorrente e aplica texto preto forçado',()=>{
 const model=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
 assert.match(model,/if\(renderBusy\)\{renderAgain=true;return;\}/);
 assert.match(model,/color:#000!important;-webkit-text-fill-color:#000!important/);
});
test('modelo complementar exige classe/turma e os valores do quadro geral ficam legíveis',()=>{
 const model=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
 assert.match(model,/!selectedClass\|\|!selectedTurma/);
 const report=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
 assert.match(report,/color:#000!important/);
 assert.match(report,/-webkit-text-fill-color:#000!important/);
});
test('relatório complementar não apresenta tabela de alunos com deficiência e exige turma seleccionada',()=>{
 const model=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
 assert.doesNotMatch(model,/NÚMERO DE ALUNOS COM DEFICIÊNCIA|d\.disStats|ALUNOS COM DEFICIÊNCIA/);
 assert.match(model,/!selectedClass\|\|!selectedTurma/);
});
test('migração protege e limpa os snapshots estatísticos no reset escolar',()=>{
 assert.match(migration,/CREATE TABLE IF NOT EXISTS public\.estatisticas_escolares/i);
 assert.match(migration,/ENABLE ROW LEVEL SECURITY/i);
 assert.match(migration,/CREATE POLICY .*estatísticas escolares/i);
 assert.match(migration,/BEFORE UPDATE OF generation ON public\.sge_system_reset_state/i);
 assert.match(migration,/jsonb_build_object\('estatisticas_escolares', v_deleted\)/i);
});
