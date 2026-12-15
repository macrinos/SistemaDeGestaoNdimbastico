import fs from 'node:fs';
import JSZip from 'jszip';
import { JSDOM } from 'jsdom';

const files=[
  'Pautas_da_7ª Classe - A.xlsm',
  'Pautas_da_8ª Classe - A - Cópia.xlsm',
  '9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm',
  'Pauta_do_1º_Ano_-_EJA (4).xlsm',
  '2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm'
];
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const readXml=s=>new JSDOM(s,{contentType:'text/xml'}).window.document;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const decode=s=>String(s||'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'");
const attr=(source,name)=>{const m=source.match(new RegExp('(?:^|\\s)'+name+'="([^"]*)"'));return m?m[1]:'';};
function readShared(xml){
  if(!xml)return [];
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>
    [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t=>decode(t[1])).join('')
  );
}
for(const file of files){
  const zip=await JSZip.loadAsync(fs.readFileSync(file));
  const wb=readXml(await zip.file('xl/workbook.xml').async('text'));
  const rel=readXml(await zip.file('xl/_rels/workbook.xml.rels').async('text'));
  const relMap=new Map([...rel.getElementsByTagName('Relationship')].map(x=>[x.getAttribute('Id'),x.getAttribute('Target')]));
  const sheets=[...wb.getElementsByTagNameNS(NS,'sheet')].map(s=>({name:s.getAttribute('name'),target:relMap.get(s.getAttributeNS(REL,'id'))}));
  const term=sheets.find(s=>norm(s.name).includes('termo'));
  console.log('\n===== '+file+' =====');
  console.log('SHEETS: '+sheets.map(s=>s.name).join(' | '));
  if(!term){console.log('TERM_SHEET_NOT_FOUND');continue;}
  const target=term.target.startsWith('/')?term.target.slice(1):'xl/'+term.target.replace(/^\/+/, '');
  const path=target.replace(/^xl\/\.\//,'xl/');
  const xml=await zip.file(path).async('text');
  const shared=readShared(zip.file('xl/sharedStrings.xml')?await zip.file('xl/sharedStrings.xml').async('text'):'');
  const rowCount=(xml.match(/<row\b/g)||[]).length,cellCount=(xml.match(/<c\b/g)||[]).length;
  const termDoc=readXml(xml);
  const allRows=[...termDoc.getElementsByTagNameNS(NS,'row')];
  const dimension=termDoc.getElementsByTagNameNS(NS,'dimension')[0]?.getAttribute('ref')||'';
  const maxRow=Math.max(0,...allRows.map(r=>Number(r.getAttribute('r')||0)));
  const merged=termDoc.getElementsByTagNameNS(NS,'mergeCell').length;
  const breaks=termDoc.getElementsByTagNameNS(NS,'brk').length;
  console.log('ESTRUTURA: '+term.name+' ('+path+') | dimension='+dimension+' | rows='+allRows.length+' | maxRow='+maxRow+' | cells='+cellCount+' | merges='+merged+' | pageBreaks='+breaks+' | sharedStrings='+shared.length);
  const rowRe=/<row(?:\s[^>]*)?\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while((rowMatch=rowRe.exec(xml))!==null){
    const rowNumber=Number(rowMatch[1]);
    if(rowNumber>100)break;
    const cells=[];
    const cellRe=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;
    while((cellMatch=cellRe.exec(rowMatch[2]))!==null){
      const attrs=cellMatch[1],body=cellMatch[2]||'',ref=attr(attrs,'r'),type=attr(attrs,'t');
      if(!ref)continue;
      const valueMatch=body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
      const inlineMatch=body.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/);
      const formulaMatch=body.match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>|<f([^>]*)\/>/);
      let value=type==='inlineStr'?decode(inlineMatch?.[1]||''):decode(valueMatch?.[1]||'');
      if(type==='s')value=shared[Number(value)]??value;
      const formula=formulaMatch?(formulaMatch[1]||('[atributos '+(formulaMatch[2]||'')+']')):'';
      if(value!==''||formulaMatch)cells.push(ref+':'+value+(formulaMatch?' [F:'+formula.slice(0,70)+']':''));
    }
    if(cells.length)console.log(String(rowNumber).padStart(3,'0')+' | '+cells.join(' | '));
    if(cells.some(x=>/^E\\d+:Disciplina$/i.test(x))) {
      console.log('PAGE HEADER ROW '+rowNumber+' | '+cells.filter(x=>/^(?:F|I|K|N|Q|S|V|Y|AA)\\d+:/i.test(x)).join(' | '));
    }
  }
}
