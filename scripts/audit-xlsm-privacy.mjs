import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import XLSX from 'xlsx';

const root=process.cwd(), dirs=['.','modelos','modelos-historico-escolar','docs/modelos-exame','private-fixtures/docs/modelos-exame'];
const files=[];
for(const dir of dirs){const absolute=path.join(root,dir);if(!fs.existsSync(absolute))continue;for(const name of fs.readdirSync(absolute)){if(!/\.(?:xlsm|xlsx|csv)$/i.test(name))continue;const full=path.join(absolute,name);if(fs.statSync(full).isFile())files.push(full);}}
const seen=new Set(),results=[];
const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const kinds=[
 ['student_names',v=>/^nome$|^aluno$|nome.*aluno|aluno.*nome|^nomecompleto$/.test(v)],
 ['process_numbers',v=>/processo|matricula|numeroprocesso/.test(v)],
 ['identity_numbers',v=>/^bi$|bilheteidentidade|documentoidentidade/.test(v)],
 ['parent_names',v=>/^pai$|^mae$|nomedopai|nomedamae/.test(v)],
 ['birth_dates',v=>/nascimento|datanasc|^dnasc$/.test(v)],
 ['contacts',v=>/telefone|telemovel|celular|email|contacto/.test(v)],
 ['addresses',v=>/morada|endereco|residencia/.test(v)]
];
for(const full of files.sort()){
 const buffer=fs.readFileSync(full),sha=crypto.createHash('sha256').update(buffer).digest('hex');
 if(seen.has(sha))continue;seen.add(sha);
 const wb=XLSX.read(buffer,{type:'buffer',codepage:1252,cellDates:false,cellFormula:true,cellText:true});
 const item={file:path.relative(root,full),format:path.extname(full).slice(1).toLowerCase(),sizeBytes:buffer.length,sha256:sha,sheets:[]};
 const totals={},patterns={emails:0,angolanMobileLike:0,identityLike:0};
 for(const sheetName of wb.SheetNames){
  const ws=wb.Sheets[sheetName];if(!ws['!ref'])continue;
  const range=XLSX.utils.decode_range(ws['!ref']),sheet={name:sheetName,dimension:ws['!ref'],nonEmptyCells:0,fields:{}};
  const addressesByKind={};
  for(let r=range.s.r;r<=range.e.r;r++)for(let c=range.s.c;c<=range.e.c;c++){
   const address=XLSX.utils.encode_cell({r,c}),cell=ws[address];if(!cell)continue;
   const value=String(cell.w??cell.v??'').trim();if(!value)continue;
   sheet.nonEmptyCells++;
   if(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value))patterns.emails++;
   if(/(?:\+?244\s*)?9\d{8}/.test(value.replace(/[\s()-]/g,'')))patterns.angolanMobileLike++;
   if(/\b\d{9}[A-Z]{2}\d{3}\b/i.test(value.replace(/[\s-]/g,'')))patterns.identityLike++;
   const h=normalize(value);
   for(const [kind,test] of kinds){
    if(!test(h))continue;
    const set=addressesByKind[kind]||(addressesByKind[kind]=new Set());
    for(let rr=r+1;rr<=Math.min(range.e.r,r+80);rr++){
     const dataAddress=XLSX.utils.encode_cell({r:rr,c}),dataCell=ws[dataAddress];
     if(dataCell&&String(dataCell.w??dataCell.v??'').trim())set.add(dataAddress);
    }
   }
  }
  for(const [kind,set] of Object.entries(addressesByKind)){
   let formulaCells=0,literalCells=0;
   for(const address of set){if(ws[address]?.f)formulaCells++;else literalCells++;}
   sheet.fields[kind]={uniquePopulatedCells:set.size,literalCells,formulaCells};
   totals[kind]=(totals[kind]||0)+set.size;
  }
  item.sheets.push(sheet);
 }
 item.headerFieldTotals=totals;item.rawPatternCounts=patterns;
 item.hasLikelyPersonalData=Object.values(totals).some(n=>n>0)||Object.values(patterns).some(n=>n>0);
 results.push(item);
}
const summary={inspectedUniqueWorkbooks:results.length,likelyContainsPersonalData:results.filter(x=>x.hasLikelyPersonalData).length,noDetectedPersonalData:results.filter(x=>!x.hasLikelyPersonalData).length,files:results};
const out=path.join(root,'reports/privacy-audit');fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'xlsm-privacy-audit.json'),JSON.stringify(summary,null,2));
const md=['# Auditoria automatizada de privacidade — modelos XLSM','','Análise em modo de leitura. Nenhum valor pessoal é incluído neste relatório.','',`- Livros únicos inspeccionados: ${summary.inspectedUniqueWorkbooks}`,`- Livros com indicadores prováveis de dados pessoais: ${summary.likelyContainsPersonalData}`,`- Livros sem indicadores detectados: ${summary.noDetectedPersonalData}`,''];
for(const x of results){md.push(`## ${x.file}`,'',`- Tamanho: ${x.sizeBytes} bytes`,`- SHA-256: ${x.sha256}`,`- Indicadores: ${x.hasLikelyPersonalData?'DETECTADOS':'não detectados'}`);for(const s of x.sheets){md.push(`### ${s.name} (${s.dimension})`);for(const [k,v] of Object.entries(s.fields))md.push(`- ${k}: ${v.uniquePopulatedCells} células únicas (${v.literalCells} valores directos; ${v.formulaCells} fórmulas)`);}for(const [k,v] of Object.entries(x.rawPatternCounts))if(v)md.push(`- Padrões ${k}: ${v}`);md.push('');}
fs.writeFileSync(path.join(out,'README.md'),md.join('\n'));
console.log(JSON.stringify({inspectedUniqueWorkbooks:summary.inspectedUniqueWorkbooks,likelyContainsPersonalData:summary.likelyContainsPersonalData,noDetectedPersonalData:summary.noDetectedPersonalData}));
