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
  const doc=readXml(await zip.file(path).async('text'));
  const sharedFile=zip.file('xl/sharedStrings.xml');
  const shared=sharedFile?[...readXml(await sharedFile.async('text')).getElementsByTagNameNS(NS,'si')].map(si=>[...si.getElementsByTagNameNS(NS,'t')].map(t=>t.textContent).join('')):[];
  const rows=new Map();
  for(const cell of doc.getElementsByTagNameNS(NS,'c')){
    const ref=cell.getAttribute('r')||'',m=ref.match(/^(\$?[A-Z]+)(\$?)(\d+)$/);
    if(!m||Number(m[3])>100)continue;
    const inline=cell.getElementsByTagNameNS(NS,'t')[0];
    let value=cell.getAttribute('t')==='inlineStr'?(inline?.textContent||''):(cell.getElementsByTagNameNS(NS,'v')[0]?.textContent||'');
    if(cell.getAttribute('t')==='s')value=shared[Number(value)]??value;
    if(value!==''){
      const row=Number(m[3]),list=rows.get(row)||[];
      list.push(m[1]+':'+String(value).replace(/\s+/g,' ').slice(0,90));
      rows.set(row,list);
    }
  }
  console.log('TERM SHEET: '+term.name+' ('+path+')');
  for(const [row,cells] of rows){if(row<=100)console.log(String(row).padStart(3,'0')+' | '+cells.join(' | '));}
}
