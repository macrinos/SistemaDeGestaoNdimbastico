import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import XLSX from 'xlsx';

const root=process.cwd();
const dirs=['.','modelos-historico-escolar','docs/modelos-exame'];
const files=[];
for(const dir of dirs){
  const absolute=path.join(root,dir);
  if(!fs.existsSync(absolute)) continue;
  for(const name of fs.readdirSync(absolute)){
    if(!/\.xlsm$/i.test(name)) continue;
    const full=path.join(absolute,name);
    if(fs.statSync(full).isFile()) files.push(full);
  }
}
const seen=new Set(), results=[];
const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const headerKinds=[
  ['student_names',v=>/^(nome|nomealuno|aluno|nomecompleto)$/.test(v)],
  ['process_numbers',v=>/processo|matricula|numeroprocesso/.test(v)],
  ['identity_numbers',v=>/^(bi|bilheteidentidade|documentoidentidade)$/.test(v)],
  ['parent_names',v=>/^(pai|mae|nomedopai|nomedamae)$/.test(v)],
  ['birth_dates',v=>/^(nascimento|datanascimento|datanasc|dnasc)$/.test(v)],
  ['contacts',v=>/telefone|telemovel|celular|email|contacto/.test(v)],
  ['addresses',v=>/morada|endereco|residencia/.test(v)]
];
for(const full of files.sort()){
  const buffer=fs.readFileSync(full);
  const sha=crypto.createHash('sha256').update(buffer).digest('hex');
  if(seen.has(sha)) continue;
  seen.add(sha);
  const item={file:path.relative(root,full),sizeBytes:buffer.length,sha256:sha,sheets:0,headers:{},matchedStudentRows:0,rawPatternCounts:{emails:0,angolanMobileLike:0,identityLike:0}};
  const wb=XLSX.read(buffer,{type:'buffer',cellDates:false,cellFormula:true,cellText:true});
  item.sheets=wb.SheetNames.length;
  const patternCounts={emails:0,angolanMobileLike:0,identityLike:0};
  for(const sheetName of wb.SheetNames){
    const ws=wb.Sheets[sheetName];
    if(!ws['!ref']) continue;
    const range=XLSX.utils.decode_range(ws['!ref']);
    const grid=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:'',blankrows:false});
    for(let r=0;r<grid.length;r++){
      const row=grid[r]||[];
      const found=[];
      for(let c=0;c<row.length;c++){
        const h=normalize(row[c]);
        for(const [kind,test] of headerKinds) if(test(h)) found.push({kind,col:c});
      }
      if(!found.length) continue;
      const counts={};
      for(const f of found){
        let n=0;
        for(let rr=r+1;rr<Math.min(grid.length,r+81);rr++){
          const value=String(grid[rr]?.[f.col]??'').trim();
          if(value) n++;
        }
        counts[f.kind]=(counts[f.kind]||0)+n;
      }
      for(const [kind,n] of Object.entries(counts)) item.headers[kind]=(item.headers[kind]||0)+n;
      if((counts.student_names||0)>0) item.matchedStudentRows+=counts.student_names;
    }
    for(const row of grid) for(const cell of row){
      const v=String(cell??'').trim();
      if(!v) continue;
      if(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(v)) patternCounts.emails++;
      if(/(?:\+?244\s*)?9\d{8}/.test(v.replace(/[\s()-]/g,''))) patternCounts.angolanMobileLike++;
      if(/\b\d{9}[A-Z]{2}\d{3}\b/i.test(v.replace(/[\s-]/g,''))) patternCounts.identityLike++;
    }
  }
  item.rawPatternCounts=patternCounts;
  item.hasLikelyPersonalData=Object.values(item.headers).some(n=>n>0)||Object.values(patternCounts).some(n=>n>0);
  results.push(item);
}
const summary={
  inspectedUniqueWorkbooks:results.length,
  likelyContainsPersonalData:results.filter(x=>x.hasLikelyPersonalData).length,
  noDetectedPersonalData:results.filter(x=>!x.hasLikelyPersonalData).length,
  files:results
};
fs.mkdirSync(path.join(root,'reports/privacy-audit'),{recursive:true});
fs.writeFileSync(path.join(root,'reports/privacy-audit/xlsm-privacy-audit.json'),JSON.stringify(summary,null,2));
const md=[
'# Auditoria automatizada de privacidade — modelos XLSM','',
'Análise em modo de leitura. Nenhum conteúdo pessoal (nomes, números, contactos ou classificações) é incluído neste relatório.','',
`- Livros únicos inspeccionados: ${summary.inspectedUniqueWorkbooks}`,
`- Livros com indicadores prováveis de dados pessoais: ${summary.likelyContainsPersonalData}`,
`- Livros sem indicadores detectados: ${summary.noDetectedPersonalData}`,''
];
for(const x of results){
 md.push(`## ${x.file}`,'',`- Tamanho: ${x.sizeBytes} bytes`,`- Folhas: ${x.sheets}`,`- SHA-256: ${x.sha256}`,`- Indicadores de dados pessoais: ${x.hasLikelyPersonalData?'DETECTADOS':'não detectados'}`);
 for(const [k,v] of Object.entries(x.headers)) md.push(`- ${k}: ${v} células preenchidas sob cabeçalhos identificados`);
 for(const [k,v] of Object.entries(x.rawPatternCounts)) if(v) md.push(`- Padrões ${k}: ${v}`);
 md.push('');
}
fs.writeFileSync(path.join(root,'reports/privacy-audit/README.md'),md.join('\n'));
console.log(JSON.stringify({inspectedUniqueWorkbooks:summary.inspectedUniqueWorkbooks,likelyContainsPersonalData:summary.likelyContainsPersonalData,noDetectedPersonalData:summary.noDetectedPersonalData,report:'reports/privacy-audit/README.md'}));
