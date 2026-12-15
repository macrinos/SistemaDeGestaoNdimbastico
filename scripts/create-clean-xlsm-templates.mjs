// Geração reproduzível das cinco cópias limpas; os modelos-fonte nunca são alterados.
// Publicação condicionada à validação integral e sincronização do branch.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import XLSX from 'xlsx';
import { DOMParser } from '@xmldom/xmldom';

const specs = [
 ['Pautas_da_7ª Classe - A.xlsm','pauta-7.xlsm'],
 ['Pautas_da_8ª Classe - A - Cópia.xlsm','pauta-8.xlsm'],
 ['9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm','pauta-9.xlsm'],
 ['Pauta_do_1º_Ano_-_EJA (4).xlsm','pauta-eja1.xlsm'],
 ['2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm','pauta-eja2.xlsm']
];
const normalize = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const personalHeaders = [
 /^(nome|aluno|nomecompleto)$/,/nome.*aluno|aluno.*nome/,
 /processo|matricula|numeroprocesso/,/^bi$|bilheteidentidade/,
 /^pai$|^mae$|nomedopai|nomedamae/,/nascimento|datanasc|^dnasc$/,
 /telefone|telemovel|celular|email|contacto/,/morada|endereco|residencia/,
 /^professor$|^docente$|^director$|^diretor$|nomedoprofessor/
];
const cellRe = /<(?:[A-Za-z_][\w.-]*:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?c\s*>)/g;
const attr = (s,n) => (s.match(new RegExp('(?:^|\\s)'+n+'="([^"]*)"')) || [])[1] || '';
const decode = s => String(s).replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const escape = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function getPaths(wb,rels) {
 const ids = new Map([...rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)].map(m=>[attr(m[1],'Id'),attr(m[1],'Target')]));
 const out = {};
 for (const m of wb.matchAll(/<sheet\b([^>]*)\/?\s*>/g)) {
  const name=attr(m[1],'name'), rid=attr(m[1],'r:id'), target=ids.get(rid);
  if(target) out[name]=(target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\/+/, '')).replace(/^xl\/\.\//,'xl/');
 }
 return out;
}
function sharedValues(xml) {
 return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>[...m[1].matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(x=>decode(x[1])).join(''));
}
function readCellValue(cell, shared) {
 const type=attr(cell.attrs,'t');
 if(type==='s') return shared[Number(cell.value)] || '';
 if(type==='inlineStr') return [...cell.body.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(x=>decode(x[1])).join('');
 return cell.value;
}
function xmlCells(xml,shared) {
 const out=[]; let m; cellRe.lastIndex=0;
 while((m=cellRe.exec(xml))) {
  const attrs=m[1],body=m[2]||'', ref=attr(attrs,'r');
  const v=(body.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/)||[])[1]||'';
  const cell={attrs,body,ref,value:decode(v),formula:/<(?:\w+:)?f(?:\s|>)/.test(body)};
  cell.text=readCellValue(cell,shared); out.push(cell);
 }
 return out;
}
function clearCell(xml,ref) {
 const q=ref.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&');
 const re=new RegExp('<((?:[A-Za-z_][\\w.-]*:)?c)\\b([^>]*\\br="'+q+'"[^>]*)(?:\\s*/>|>([\\s\\S]*?)<\\/\\1\\s*>)');
 return xml.replace(re,(whole,tag,attrs,body)=>{
  if(body==null) return whole;
  if(/<(?:[A-Za-z_][\w.-]*:)?f(?:\s|>)/.test(body)) return whole;
  return '<'+tag+attrs.replace(/\s+t="[^"]*"/,'')+'></'+tag+'>';
 });
}
function clearFormulaCaches(xml) {
 return xml.replace(cellRe,(whole,attrs,body)=>{
  if(body==null || !/<(?:[A-Za-z_][\w.-]*:)?f(?:\s|>)/.test(body)) return whole;
  const next=body.replace(/<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?v\s*>|<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*\/>/g,'');
  return whole.replace(body,next).replace(/\s+t="(?:str|e|b|n)"/,'');
 });
}
function personalCellTargets(book, sharedBySheet) {
 const result={};
 for(const name of book.SheetNames) {
  const ws=book.Sheets[name], targets=new Set();
  if(!ws['!ref']) { result[name]=targets; continue; }
  const range=XLSX.utils.decode_range(ws['!ref']), cells=[];
  for(let r=range.s.r;r<=range.e.r;r++) for(let c=range.s.c;c<=range.e.c;c++) {
   const address=XLSX.utils.encode_cell({r,c}), cell=ws[address];
   if(cell) cells.push({r,c,address,value:String(cell.w??cell.v??'').trim(),formula:!!cell.f});
  }
  for(const h of cells) {
   const key=normalize(h.value);
   if(!personalHeaders.some(re=>re.test(key))) continue;
   for(const d of cells) if(d.c===h.c && d.r>h.r && d.r<=h.r+80 && d.value && !d.formula) targets.add(d.address);
  }
  for(const d of cells) {
   const v=d.value;
   if(v && (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(v) ||
     /(?:\+?244\s*)?9\d{8}/.test(v.replace(/[\s()-]/g,'')) ||
     /\b\d{9}[A-Z]{2}\d{3}\b/i.test(v.replace(/[\s-]/g,'')))) targets.add(d.address);
  }
  // Dados dos Alunos e áreas de identificação dos alunos são campos de entrada:
  // fórmulas mantêm-se, mas os seus resultados em cache são removidos abaixo.
  result[name]=targets;
 }
 return result;
}
for(const [source,dest] of specs) {
 const input=fs.readFileSync(source);
 const zip=await JSZip.loadAsync(input,{checkCRC32:true});
 const wbXml=await zip.file('xl/workbook.xml').async('text');
 const relXml=await zip.file('xl/_rels/workbook.xml.rels').async('text');
 const paths=getPaths(wbXml,relXml);
 const ssXml=zip.file('xl/sharedStrings.xml') ? await zip.file('xl/sharedStrings.xml').async('text') : '';
 const shared=sharedValues(ssXml);
 const book=XLSX.read(input,{type:'buffer',cellFormula:true,cellText:true,cellDates:false});
  const targets=personalCellTargets(book);
  const sharedIndexes=new Set(), report=[];
  for(const [sheet,p] of Object.entries(paths)) {
   let xml=await zip.file(p).async('text');
   const originalCells=xmlCells(xml,shared);
   const clear=targets[sheet]||new Set();
   if(normalize(sheet)==='inicio') for(let r=11;r<=23;r++) clear.add('E'+r);
   for(const c of originalCells) if(clear.has(c.ref) && attr(c.attrs,'t')==='s') sharedIndexes.add(Number(c.value));
   let clearedCount=0,cacheStats=0;
   xml=xml.replace(cellRe,(whole,attrs,body)=>{
    if(body==null)return whole;
    const ref=attr(attrs,'r'),isFormula=/<(?:[A-Za-z_][\w.-]*:)?f(?:\s|>)/.test(body);
    if(isFormula){
     cacheStats++;
     const nextBody=body.replace(/<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?v\s*>|<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*\/>/g,'');
     return whole.replace(body,nextBody).replace(/\s+t="(?:str|e|b|n)"/,'');
    }
    if(clear.has(ref)){
     clearedCount++;
     return whole.replace(body,'').replace(/\s+t="[^"]*"/,'');
    }
    return whole;
   });
   zip.file(p,xml);
   report.push({sheet,clearedLiteralCells:clearedCount,formulaCells:cacheStats});
  }
 if(ssXml && sharedIndexes.size) {
  let i=0;
  const cleaned=ssXml.replace(/<si\b[^>]*>[\s\S]*?<\/si>/g,si=>{
   const index=i++;
   return sharedIndexes.has(index) ? si.replace(/<(?:\w+:)?t(?:\s[^>]*)?>[\s\S]*?<\/(?:\w+:)?t>/g,'<t></t>') : si;
  });
  zip.file('xl/sharedStrings.xml',cleaned);
 }
 // Identificações explícitas de professores e director na folha de rosto.
 const vba=await zip.file('xl/vbaProject.bin')?.async('uint8array');
 if(!vba) throw new Error(source+': xl/vbaProject.bin ausente.');
 const output=await zip.generateAsync({type:'nodebuffer',compression:'STORE',streamFiles:false});
 const check=await JSZip.loadAsync(output,{checkCRC32:true});
 const afterVba=await check.file('xl/vbaProject.bin').async('uint8array');
 if(Buffer.compare(Buffer.from(vba),Buffer.from(afterVba))!==0) throw new Error(source+': VBA alterado.');
  for(const entry of Object.keys(check.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
   const xml=await check.file(entry).async('text');
   const doc=new DOMParser({errorHandler:{warning(){},error(msg){throw new Error(entry+': XML inválido: '+msg);},fatalError(msg){throw new Error(entry+': XML inválido: '+msg);}}}).parseFromString(xml,'application/xml');
   if(doc.getElementsByTagName('parsererror').length) throw new Error(entry+': XML inválido.');
  }
 const verify=XLSX.read(output,{type:'buffer',cellFormula:true,cellText:true});
 for(const name of verify.SheetNames) {
  const ws=verify.Sheets[name];
  if(!ws['!ref']) continue;
  for(const [address,cell] of Object.entries(ws)) {
   if(address[0]==='!') continue;
   if(cell.f && cell.v!==undefined) throw new Error(dest+': cache de fórmula ainda presente em '+name+'!'+address);
  }
 }
  for(const [sheet,refs] of Object.entries(targets)) for(const ref of refs) {
   const cell=verify.Sheets[sheet]?.[ref];
   if(cell && !cell.f && cell.v!==undefined && cell.v!=='') throw new Error(dest+': dado pessoal residual em '+sheet+'!'+ref);
  }
  const suspicious=/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?244\s*)?9\d{8}|\b\d{9}[A-Z]{2}\d{3}\b/i;
  for(const sheet of verify.SheetNames) for(const [address,cell] of Object.entries(verify.Sheets[sheet])) {
   if(address[0]==='!' || cell.f || typeof cell.v!=='string') continue;
   if(suspicious.test(cell.v)) throw new Error(dest+': padrão de contacto/identificação residual em '+sheet+'!'+address);
  }
 fs.mkdirSync('modelos',{recursive:true});
 fs.writeFileSync(path.join('modelos',dest),output);
 const sha=crypto.createHash('sha256').update(output).digest('hex');
 fs.writeFileSync(path.join('modelos',dest+'.audit.json'),JSON.stringify({source,dest,sizeBytes:output.length,sha256:sha,vbaBytes:vba.length,report},null,2));
 console.log(JSON.stringify({source,dest,sizeBytes:output.length,sha256:sha,vbaBytes:vba.length,report}));
}
