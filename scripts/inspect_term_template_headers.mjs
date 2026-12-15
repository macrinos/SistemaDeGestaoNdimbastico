import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const specs = [
  ['7a-transicao.json','modelos/pauta-7.xlsm'],
  ['8a-transicao.json','modelos/pauta-8.xlsm'],
  ['9a-exame.json','modelos/pauta-9.xlsm'],
  ['eja1-transicao.json','modelos/pauta-eja1.xlsm'],
  ['eja2-exame.json','modelos/pauta-eja2.xlsm']
];
const decode = s => String(s||'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const textOf = s => [...String(s||'').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>decode(m[1])).join('');
const report = [];
for (const [mapFile, template] of specs) {
  const map=JSON.parse(fs.readFileSync(path.join('docs/pauta-geral/maps',mapFile),'utf8'));
  const zip=await JSZip.loadAsync(fs.readFileSync(template));
  const wb=await zip.file('xl/workbook.xml').async('string');
  const rel=await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const rels=new Map([...rel.matchAll(/<Relationship\b([^>]*)\/>/g)].map(m=>{const a=Object.fromEntries([...m[1].matchAll(/([\w:]+)="([^"]*)"/g)].map(x=>[x[1],decode(x[2])]));return [a.Id,a.Target]}));
  const sheets=[...wb.matchAll(/<sheet\b([^>]*)\/>/g)].map(m=>{const a=Object.fromEntries([...m[1].matchAll(/([\w:]+)="([^"]*)"/g)].map(x=>[x[1],decode(x[2])]));return {name:a.name,target:rels.get(a['r:id'])};});
  const term=sheets.find(s=>s.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'')==='termosdefrequencia');
  if(!term){console.log('MODEL',map.id,'TERM_SHEET_MISSING',sheets.map(s=>s.name).join('|'));continue;}
  const target=term.target.startsWith('/')?term.target.slice(1):path.posix.normalize(path.posix.join('xl',term.target));
  const xml=await zip.file(target).async('string');
  const sheetRelPath=path.posix.join(path.posix.dirname(target),'_rels',path.posix.basename(target)+'.rels');
  const sheetRelFile=zip.file(sheetRelPath);
  const sheetRel=sheetRelFile?await sheetRelFile.async('string'):'';
  const drawingTargets=[...sheetRel.matchAll(/<Relationship\b([^>]*)\/>/g)].map(m=>Object.fromEntries([...m[1].matchAll(/([\w:]+)=\"([^\"]*)\"/g)].map(x=>[x[1],decode(x[2])]))).filter(a=>a.Type&&a.Type.endsWith('/drawing')).map(a=>path.posix.normalize(path.posix.join(path.posix.dirname(target),a.Target)));
  const drawingTexts=[];
  for(const drawingPath of drawingTargets){const drawingXml=await zip.file(drawingPath).async('string');for(const m of drawingXml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))drawingTexts.push(decode(m[1]));}
  const ssFile=zip.file('xl/sharedStrings.xml');
  const ss=ssFile? [...(await ssFile.async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m=>textOf(m[1])):[];
  const cells=[];
  const rawFirstCells=[];
  for(const m of xml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){
    const a=Object.fromEntries([...m[1].matchAll(/([\w:]+)="([^"]*)"/g)].map(x=>[x[1],decode(x[2])]));const body=m[2];
    const v=body.match(/<v>([\s\S]*?)<\/v>/);let value='';
    if(a.t==='s'&&v)value=ss[Number(v[1])]??'';
    else if(a.t==='inlineStr')value=textOf(body);
    else if(v)value=decode(v[1]);
    if(value!=='')cells.push({ref:a.r,value:String(value).replace(/\s+/g,' ').trim()});
    if(Number(String(a.r||'').replace(/[A-Z]/g,''))<=20)rawFirstCells.push({ref:a.r,attrs:a,raw:body,decoded:value,sharedStringIndex:a.t==='s'&&v?Number(v[1]):null});
  }
  const keys=/nome do aluno|filho de|filha de|encarregado|natural de|municipio|município|provincia|província|nascido|portador|passaporte|c[eé]dula|contacto|telefone|local de trabalho|data de nascimento|termos de frequ[eê]ncia/i;
  const matched=cells.filter(c=>keys.test(c.value));
  const rows=new Set();
  for(const c of matched){const n=Number(c.ref.match(/\d+/)?.[0]);if(n)for(let r=Math.max(1,n-2);r<=n+2;r++)rows.add(r);}
  const selected=cells.filter(c=>rows.has(Number(c.ref.match(/\d+/)?.[0])));
  const merges=[...xml.matchAll(/<mergeCell\b[^>]*ref="([^"]+)"/g)].map(m=>m[1]);
  console.log('MODEL',map.id,'SHEET',term.name,'PATH',target);
  console.log('MATCHES',JSON.stringify(matched));
  console.log('NEARBY_CELLS',JSON.stringify(selected));
  const mergesNear=merges.filter(ref=>{const nums=[...ref.matchAll(/\d+/g)].map(x=>Number(x[0]));return nums.some(n=>rows.has(n));});
  const firstBlockCells=cells.filter(c=>Number(c.ref.match(/\d+/)?.[0])<=48);
  const firstBlockMerges=merges.filter(ref=>[...ref.matchAll(/\d+/g)].some(x=>Number(x[0])<=48));
  const textCells=cells.filter(c=>/[A-Za-zÀ-ÿ]/.test(c.value)).slice(0,180);
  report.push({model:map.id,sheet:term.name,path:target,matches:matched,nearbyCells:selected,mergesNear,drawingTargets,drawingTexts,textCells,firstBlockCells,firstBlockMerges,sharedStringsLength:ss.length,sharedStringsSample:ss.slice(220,280),rawFirstCells});
  console.log('MERGES_NEAR',JSON.stringify(mergesNear));
}

fs.writeFileSync('term-template-inspection-report.json', JSON.stringify(report, null, 2));
console.log('REPORT_WRITTEN term-template-inspection-report.json');
