import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';

const root = process.cwd();
const specs = [
  ['7','7a-transicao.json','Pautas_da_7ª Classe - A.xlsm'],
  ['8','8a-transicao.json','Pautas_da_8ª Classe - A - Cópia.xlsm'],
  ['9','9a-exame.json','9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm'],
  ['EJA1','eja1-transicao.json','Pauta_do_1º_Ano_-_EJA (4).xlsm'],
  ['EJA2','eja2-exame.json','2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm']
];
const disciplines = ['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const norm = value => String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const readXml = text => new JSDOM(text,{contentType:'text/xml'}).window.document;
function cellValue(doc, ref) {
  const cell = [...doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','c')].find(c=>c.getAttribute('r')===ref);
  if(!cell)return '';
  const inline=cell.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')[0];
  if(cell.getAttribute('t')==='inlineStr'&&inline)return inline.textContent;
  return cell.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','v')[0]?.textContent||'';
}
async function sheetDoc(zip, sheetName) {
  const wb=readXml(await zip.file('xl/workbook.xml').async('text'));
  const rel=readXml(await zip.file('xl/_rels/workbook.xml.rels').async('text'));
  const ns='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relMap=new Map([...rel.getElementsByTagName('Relationship')].map(x=>[x.getAttribute('Id'),x.getAttribute('Target')]));
  const sheet=[...wb.getElementsByTagName('sheet')].find(x=>x.getAttribute('name')===sheetName);
  assert.ok(sheet,'Folha em falta: '+sheetName);
  const target=relMap.get(sheet.getAttributeNS(ns,'id'));
  const filePath=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\/+/, '');
  return readXml(await zip.file(filePath.replace(/^xl\/\.\//,'xl/')).async('text'));
}
function fixture(classCode, group) {
  return Array.from({length:58},(_,i)=>{
    const minority=i===57;
    return {
      id:classCode+'-'+i, nome:'Aluno Teste '+String(i+1).padStart(2,'0'), processo:'PROC-'+classCode+'-'+(i+1),
      classe:classCode,turma:group, lingua:minority?'Francês':'Inglês', periodo:'Manhã', dnasc:i===0?'2005-01-01':'2008-06-15',
      idadeFicheiro:i===0?21:null, pai:i===0?'':'Pai Teste',mae:i===0?'':'Mãe Teste',bi:'BI-'+i,nat:'Lobito',
      sexo:i%2?'F':'M',vez:i===1?'3ª':'',repetente:i===2,obs:i===1?'Observação teste':'',
      deficiencia:'',enc:'',tel:''
    };
  });
}
function notesFor(students) {
  const byId={};
  for(const student of students){
    const lang=student.lingua==='Francês'?'Língua Francesa':'Língua Inglesa';
    byId[student.id]={};
    for(const disc of [...disciplines,lang]) byId[student.id][disc]={mac1:12, npt1:13, mac2:14, npt2:15, mac3:16, npt3:17, ne:12, rec:null};
  }
  return byId;
}
async function generate(classCode,mapFile,template) {
  const started = Date.now();
  const mark = (stage, extra='') => console.log(`[XLSM ${classCode}] ${stage} +${Date.now()-started}ms ${extra}`);
  mark('INÍCIO');
  const group='H';
  const students=fixture(classCode,group);
  const notes=notesFor(students);
  const html='<!doctype html><html><body><select id="pg-cls"><option value="'+classCode+'" selected>'+classCode+'</option></select><select id="pg-trm"><option value="H" selected>H</option></select><button id="btn-gerar-pauta-xlsm">Gerar</button></body></html>';
  const dom=new JSDOM(html,{url:'https://sge.test/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  let outputBlob=null, audit=null;
  w.JSZip=JSZip;
  // Usar o Blob nativo do Node no harness para testar a API binária standard.
  w.Blob=globalThis.Blob;
  w.console=console;
  w.alert=message=>{throw new Error('alert inesperado: '+message);};
  w.toast=()=>{};
  w.S={ano:'2025/2026',directores:[]};
  w.cls=code=>code==='EJA1'?'1º Ano EJA':code==='EJA2'?'2º Ano EJA':code+'ª Classe';
  w.discs=student=>{const list=disciplines.slice();list[1]=student.lingua==='Francês'?'Língua Francesa':'Língua Inglesa';return list;};
  w.ensureDB=async()=>{};
  w.getAllAlunosAno=async()=>students;
  w.getAllNotasAno=async()=>[];
  w.dbAll=async table=>table==='users'?disciplines.map((d,i)=>({id:'t'+i,role:'teacher',status:'approved',nome:'Professor '+(i+1),classes:[classCode],turmas:[group],disciplinas:[d]})):[];
  w._buildNotasMap=()=>notes;
  w.getN_map=(map,id,disc)=>map[id]?.[disc]||{mac1:null,npt1:null,mac2:null,npt2:null,mac3:null,npt3:null,ne:null,rec:null};
  w.logAction=(...args)=>{audit=args[3];};
  w.URL.createObjectURL=blob=>{outputBlob=blob;return 'blob:sge-test';};
  w.URL.revokeObjectURL=()=>{};
  w.fetch=async input=>{
    const url=String(input);
    if(url.startsWith('/docs/pauta-geral/maps/')) {
      const file=fs.readFileSync(path.join(root,url.slice(1)),'utf8');
      return {ok:true,json:async()=>JSON.parse(file),text:async()=>file};
    }
    const name=decodeURIComponent(url.replace(/^\//,''));
    const bytes=fs.readFileSync(path.join(root,name));
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  };
  w.__SGE_PautaProgress = (stage, extra='') => mark(stage, extra);
  w.eval(fs.readFileSync(path.join(root,'js/pauta-xlsm-engine.js'),'utf8'));
  mark('motor carregado; iniciar geração');
  await w.SGEPautaXLSM.gerar();
  mark('geração concluída; inspeccionar ZIP');
  assert.ok(outputBlob,'Motor não produziu ficheiro XLSM para '+classCode);
  // Converter o Blob capturado para ArrayBuffer antes de o entregar ao JSZip.
  const zip=await JSZip.loadAsync(await outputBlob.arrayBuffer(),{checkCRC32:true});
  const map=JSON.parse(fs.readFileSync(path.join(root,'docs/pauta-geral/maps',mapFile),'utf8'));
  const inicio=await sheetDoc(zip,map.sheets.metadata);
  const lista=await sheetDoc(zip,map.sheets.students);
  const mini=await sheetDoc(zip,map.sheets.miniGrades);
  const vba=await zip.file('xl/vbaProject.bin').async('uint8array');
  const original=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)));
  const originalVba=await original.file('xl/vbaProject.bin').async('uint8array');
  assert.deepEqual([...vba],[...originalVba],classCode+': VBA alterado');
  assert.equal(cellValue(inicio,'C7'),'2025/2026',classCode+': ano lectivo');
  assert.equal(cellValue(inicio,'H7'),'H',classCode+': turma');
  assert.equal(cellValue(inicio,'J7'),'',classCode+': sala antiga não foi limpa');
  assert.equal(cellValue(inicio,'L7'),'MANHÃ',classCode+': turno');
  assert.equal(cellValue(inicio,'E23'),'',classCode+': director antigo não foi limpo');
  if(['7','8','9'].includes(classCode)) assert.equal(cellValue(inicio,'C12'),'LÍNGUA INGLESA',classCode+': rótulo da língua');
  assert.equal(cellValue(lista,'F16'),'Inglês',classCode+': língua da turma na Lista');
  assert.equal(cellValue(lista,'F73'),'Inglês',classCode+': língua uniforme para aluno minoritário');
  assert.equal(cellValue(lista,'G17'),'3ª',classCode+': vez');
  assert.equal(cellValue(lista,'G18'),'2ª',classCode+': repetente');
  assert.equal(cellValue(lista,'G16'),'1ª',classCode+': vez predefinida');
  assert.equal(cellValue(lista,'H17'),'Observação teste',classCode+': observação');
  assert.equal(cellValue(lista,'D16'),'21',classCode+': idade de ficheiro');
  const langStart=map.miniGrades.subjectBlockRows[1];
  const langCol=map.miniGrades.quarter1.mac;
  assert.equal(cellValue(mini,langCol+(langStart+57)),'12',classCode+': notas do aluno com língua minoritária');
  const teacherCount=Array.from({length:12},(_,i)=>cellValue(inicio,'E'+(11+i))).filter(Boolean).length;
  if(classCode!=='EJA1') assert.equal(teacherCount,12,classCode+': professores não foram escritos');
  assert.equal(audit.professores,12,classCode+': contagem de professores na auditoria');
  assert.equal(audit.alunosOutraLingua,1,classCode+': contagem de alunos de outra língua');
  console.log('PASS '+classCode+': 58 alunos; língua minoritária com notas; metadados; lista; professores; VBA byte a byte.');
  dom.window.close();
  mark('MODELO APROVADO');
}
for(const [code,map,template] of specs) {
  console.log(`\\n========== MODELO ${code} / ${template} ==========`);
  await generate(code,map,template);
}
console.log('PASS Integração XLSM: 5 modelos executados e inspeccionados; 290 registos de alunos; VBA preservado.');
