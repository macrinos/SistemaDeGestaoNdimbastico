import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../supabase/migrations/20261216193000_estatisticas_escolares.sql',import.meta.url),'utf8');

function createHarness(ExcelJSOverride){
 const year='2025/2026';
 const students=[
  {id:'s7m',classe:'7',turma:'A',sexo:'M'},
  {id:'s7f',classe:'7',turma:'A',sexo:'F',_desistidoTri:2},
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
 assert.equal(result.groups.length,3);
 const g7=result.groups.find(g=>g.classCode==='7'&&g.turma==='A');
 assert.ok(g7);
 assert.deepEqual(JSON.parse(JSON.stringify(g7.statistics[0].counts.approved)),{M:1,F:0});
 assert.deepEqual(JSON.parse(JSON.stringify(g7.statistics[0].counts.failed)),{M:0,F:1});
 assert.equal(g7.statistics[1].counts.dropout.F,1);
 const eja=result.groups.find(g=>g.classCode==='EJA1');
 assert.equal(eja.statistics[0].counts.approved.F,1);
 assert.equal(eja.statistics[0].counts.failed.F,0);
 const g9=result.groups.find(g=>g.classCode==='9');
 assert.equal(g9.statistics[0].counts.transferred.M,1);
});

test('guarda somente agregados por ano lectivo no Supabase',async()=>{
 const h=createHarness();
 const saved=await h.api.save();
 assert.equal(saved.ok,true);
 assert.equal(h.persisted.rows.length,1);
 const row=h.persisted.rows[0];
 assert.equal(row.ano_lectivo,'2025/2026');
 assert.equal(row.gerado_por,'admin-1');
 assert.equal(row.dados.length,3);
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
 assert.equal(ws.getCell('A1').value,'MATRÍCULA E APROVEITAMENTO');
 assert.equal(ws.getCell('B2').value,'C/APROV.');
 assert.equal(ws.getCell('B3').value,'MF');
 assert.equal(ws.getCell('P4').value,1);
 assert.equal(ws.getCell('P4').numFmt,'0%');
 assert.equal(ws.getCell('A1').fill.fgColor.argb,'FF8CCB4E');
 assert.equal(ws.pageSetup.orientation,'landscape');
 assert.equal(ws.pageSetup.paperSize,8);
 assert.equal(ws.pageSetup.fitToWidth,1);
 assert.equal(ws.pageSetup.fitToHeight,1);
 assert.equal(ws.pageSetup.printArea,'A1:W9');
 assert.equal(ws.model.merges.length,25);
});

test('migração protege e limpa os snapshots estatísticos no reset escolar',()=>{
 assert.match(migration,/CREATE TABLE IF NOT EXISTS public\.estatisticas_escolares/i);
 assert.match(migration,/ENABLE ROW LEVEL SECURITY/i);
 assert.match(migration,/CREATE POLICY .*estatísticas escolares/i);
 assert.match(migration,/BEFORE UPDATE OF generation ON public\.sge_system_reset_state/i);
 assert.match(migration,/jsonb_build_object\('estatisticas_escolares', v_deleted\)/i);
});

test('gera um XLSX real com estilos, mesclagens e impressão horizontal',async()=>{
 const require=(await import('node:module')).createRequire(import.meta.url);
 const XLSX=require('xlsx-js-style'),JSZip=require('jszip');
 const h=createHarness(XLSX,JSZip);
 await h.api.exportExcel();
 assert.ok(h.workbook.blob,'O XLSX deve ser convertido num Blob para download.');
 assert.equal(h.workbook.clicked,true,'O download do Excel deve ser iniciado.');
 const bytes=new Uint8Array(await h.workbook.blob.arrayBuffer());
 const wb=XLSX.read(bytes,{type:'array',cellStyles:true});
 assert.equal(wb.SheetNames.length,3);
 const ws=wb.Sheets[wb.SheetNames[0]];
 assert.equal(ws['A1'].v,'MATRÍCULA E APROVEITAMENTO');
 assert.equal(ws['B2'].v,'C/APROV.');
 assert.equal(ws['B3'].v,'MF');
 assert.equal(ws['P4'].z,'0%');
 assert.equal(ws['!merges'].length,25);
 const zip=await JSZip.loadAsync(bytes);
 const stylesXml=await zip.file('xl/styles.xml').async('string');
 assert.match(stylesXml,/FF8CCB4E/i,'O cabeçalho principal deve conservar o verde do modelo.');
 const sheetXml=await zip.file('xl/worksheets/sheet1.xml').async('string');
 assert.match(sheetXml,/<pageSetUpPr fitToPage="1"\/>/i);
 assert.match(sheetXml,/<pageSetup[^>]*orientation="landscape"/i);
 assert.match(sheetXml,/<pageMargins[^>]*left=/i);
});

