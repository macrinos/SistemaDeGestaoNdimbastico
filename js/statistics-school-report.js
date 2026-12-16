/* SGE Escolar — Matrícula e Aproveitamento por turma.
   Agrega dados de todas as classes, persiste apenas totais no Supabase
   e exporta um livro Excel com uma folha por turma. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const ORDER=['7','8','9','EJA1','EJA2'];
let renderBusy=false,lastPersistKey='',lastRenderedKey='';
const GROUPS_TOP=['C/APROV.','S/APROV.','DESISTIDOS','FALECIDOS','TRANSFERIDOS (SAÍDA)','AVALIADOS','MATRICULADOS','% C/APROV.','% S/APROV.','% REND.','% ABANDONO'];
const GROUPS_BOTTOM=['APROVADOS','REPROVADOS','DESISTIDOS','FALECIDOS','TRANSFERIDOS (SAÍDA)','AVALIADOS','MATRICULADOS','% APROV.','% REPROV.','% REND.','% ABANDONO'];
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state=()=>window.S||{};
function classLabel(code){
 const map={'7':'7.ª Classe','8':'8.ª Classe','9':'9.ª Classe',EJA1:'1.º Ano EJA',EJA2:'2.º Ano EJA'};
 return map[String(code)]||String(code||'Classe');
}
function classSort(a,b){
 const ia=ORDER.indexOf(String(a)),ib=ORDER.indexOf(String(b));
 if(ia>=0||ib>=0)return (ia<0?99:ia)-(ib<0?99:ib);
 return String(a).localeCompare(String(b),'pt',{numeric:true});
}
function gender(a){return String(a.sexo||a.genero||'').trim().toUpperCase().startsWith('F')?'F':'M';}
function getNotesMap(notes){
 if(typeof window._buildNotasMap==='function')return window._buildNotasMap(notes);
 const map=new Map();
 (notes||[]).forEach(n=>{map.set(n.id||String(n.alunoId||'')+'__'+String(n.disciplina||'')+'__'+String(n.anoLectivo||'').split('/').join('_'),n);});
 return map;
}
function disciplines(a){
 if(typeof window._sgeDiscsResultado==='function')return window._sgeDiscsResultado(a)||[];
 if(typeof window.discs==='function')return window.discs(a)||[];
 return Array.isArray(window.DISC_BASE)?window.DISC_BASE.slice():[];
}
function getNote(map,a,disc,year){
 if(typeof window.getN_map==='function')return window.getN_map(map,a.id,disc,year)||{};
 return map.get(String(a.id)+'__'+String(disc)+'__'+String(year||'').split('/').join('_'))||{};
}
function trimesterMark(note,tri){
 let value=note['mt'+tri];
 if(value===null||value===undefined||value===''){
  const mac=note['mac'+tri],npt=note['npt'+tri];
  if(mac!==null&&mac!==undefined&&mac!==''&&npt!==null&&npt!==undefined&&npt!==''&&typeof window.calcMT==='function'){
   value=window.calcMT(mac,npt);
  }
 }
 if(value===null||value===undefined||value==='')return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
}
function explicitExit(a){
 const fields=[a.obs,a.observacao,a['observação'],a.situacao,a['situação'],a.estado,a.status,a.motivoSaida,a.motivo_saida];
 const text=fields.filter(Boolean).join(' ').toLowerCase();
 if(/falec|óbito|obito/.test(text))return 'deceased';
 if(/transfer/.test(text))return 'transferred';
 if(/desist|abandono/.test(text))return 'dropout';
 return '';
}
function dropoutAt(a,tri){
 const raw=a._desistidoTri;
 if(!raw)return false;
 const n=Number(raw);
 return Number.isFinite(n)&&n>0?tri>=n:true;
}
function statusFor(a,tri,marks,exit){
 if(exit)return exit;
 if(dropoutAt(a,tri))return 'dropout';
 const exam=String(a.classe)==='9'||String(a.classe)==='EJA2';
 const missing=marks.filter(v=>v===null).length;
 // Para 7.ª/8.ª/EJA1, ausência de pelo menos cinco disciplinas no trimestre
 // mantém a mesma regra de desistência usada no quadro estatístico actual.
 if(!exam&&missing>=5)return 'dropout';
 return marks.length&&marks.every(v=>v!==null&&v>=10)?'approved':'failed';
}
function blankCounts(){return {approved:{M:0,F:0},failed:{M:0,F:0},dropout:{M:0,F:0},deceased:{M:0,F:0},transferred:{M:0,F:0}};}
function buildGroupStats(students,notesMap,year){
 const stats=[1,2,3].map(tri=>({tri,counts:blankCounts(),evaluated:{M:0,F:0},enrolled:{M:0,F:0},rates:{approved:{M:0,F:0},failed:{M:0,F:0},yield:{M:0,F:0},abandonment:{M:0,F:0}}}));
 students.forEach(a=>{
  const sexCode=gender(a),exit=explicitExit(a),dd=disciplines(a);
  stats.forEach(row=>{
   const marks=dd.map(d=>trimesterMark(getNote(notesMap,a,d,year),row.tri));
   const status=statusFor(a,row.tri,marks,exit);
   row.counts[status][sexCode]++;
   row.enrolled[sexCode]++;
  });
 });
 stats.forEach(row=>{
  ['M','F'].forEach(g=>{
   const c=row.counts,ev=c.approved[g]+c.failed[g],en=row.enrolled[g];
   row.evaluated[g]=ev;
   row.rates.approved[g]=ev?c.approved[g]/ev:0;
   row.rates.failed[g]=ev?c.failed[g]/ev:0;
   row.rates.yield[g]=en?c.approved[g]/en:0;
   row.rates.abandonment[g]=en?c.dropout[g]/en:0;
  });
 });
 return stats;
}
async function computeAll(){
 const s=state(),year=String(s.ano||'').trim();
 if(!year)throw new Error('Não foi identificado o ano lectivo activo.');
 if(typeof window.dbByIdx!=='function'||typeof window.getAllNotasAno!=='function')throw new Error('A base de dados local ainda não está pronta.');
 const [students,notes]=await Promise.all([window.dbByIdx('alunos','ano',s.ano),window.getAllNotasAno()]);
 const notesMap=getNotesMap(notes);
 const groups=new Map();
 (students||[]).forEach(a=>{
  const code=String(a.classe||'').trim(),turma=String(a.turma||'').trim()||'—';
  if(!code)return;
  const key=code+'|'+turma;
  if(!groups.has(key))groups.set(key,{classCode:code,classLabel:classLabel(code),turma,periods:new Set(),students:[]});
  const g=groups.get(key);g.students.push(a);
  if(a.periodo)g.periods.add(String(a.periodo));
 });
 const result=[...groups.values()].sort((a,b)=>classSort(a.classCode,b.classCode)||a.turma.localeCompare(b.turma,'pt',{numeric:true}));
 result.forEach(g=>{g.periodo=[...g.periods].sort().join(' / ');g.statistics=buildGroupStats(g.students,notesMap,year);});
 return {year,groups:result,studentCount:(students||[]).length};
}
function countCell(c,key,g){return c[key][g]||0;}
function fmtPct(v){return Math.round((Number(v)||0)*100)+'%';}
function valuesForRow(row,bottom){
 const c=row.counts,groups=bottom?GROUPS_BOTTOM:GROUPS_TOP;
 const out=[];
 groups.forEach((label,index)=>{
  let key='';
  if(label==='C/APROV.'||label==='APROVADOS')key='approved';
  else if(label==='S/APROV.'||label==='REPROVADOS')key='failed';
  else if(label==='DESISTIDOS')key='dropout';
  else if(label==='FALECIDOS')key='deceased';
  else if(label.startsWith('TRANSFERIDOS'))key='transferred';
  else if(label==='AVALIADOS')key='evaluated';
  else if(label==='MATRICULADOS')key='enrolled';
  if(key==='evaluated'||key==='enrolled'){out.push(row[key].M,row[key].F);return;}
  if(key){out.push(countCell(c,key,'M'),countCell(c,key,'F'));return;}
  if(label==='% C/APROV.'||label==='% APROV.')out.push(fmtPct(row.rates.approved.M),fmtPct(row.rates.approved.F));
  else if(label==='% S/APROV.'||label==='% REPROV.')out.push(fmtPct(row.rates.failed.M),fmtPct(row.rates.failed.F));
  else if(label==='% REND.')out.push(fmtPct(row.rates.yield.M),fmtPct(row.rates.yield.F));
  else if(label==='% ABANDONO')out.push(fmtPct(row.rates.abandonment.M),fmtPct(row.rates.abandonment.F));
 });
 return out;
}
function excelValuesForRow(row,bottom){
 const values=valuesForRow(row,bottom);
 for(let i=14;i<values.length;i++)values[i]=Number(String(values[i]).replace('%',''))/100;
 return values;
}
function tableHtml(rows,bottom){
 const groups=bottom?GROUPS_BOTTOM:GROUPS_TOP;
 const top='<tr><th rowspan="2" class="first-col">TRIMESTRE</th>'+groups.map(g=>'<th colspan="2">'+esc(g)+'</th>').join('')+'</tr>';
 const sub='<tr>'+groups.map(()=>'<th>MF</th><th>F</th>').join('')+'</tr>';
 const body=rows.map(row=>'<tr><th class="first-col">'+['','I','II','III'][row.tri]+' TRIMESTRE</th>'+valuesForRow(row,bottom).map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('');
 return '<div class="sge-stat-table-wrap"><table class="sge-stat-table"><thead>'+top+sub+'</thead><tbody>'+body+'</tbody></table></div>';
}
function renderGroups(data){
 const host=$('est-matricula-aproveitamento-list');if(!host)return;
 const selectedClass=$('est-cls')?.value||'',selectedTurma=$('est-trm')?.value||'';
 const groups=data.groups.filter(g=>(!selectedClass||g.classCode===selectedClass)&&(!selectedTurma||g.turma===selectedTurma));
 if(!groups.length){host.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>Não existem turmas com os filtros seleccionados.</h3></div>';return;}
 host.innerHTML=groups.map(g=>{
  const first=g.statistics.filter(x=>x.tri===1||x.tri===2),third=g.statistics.filter(x=>x.tri===3);
  return '<section class="sge-stat-turma"><div class="sge-stat-turma-title">'+esc(g.classLabel)+' · Turma '+esc(g.turma)+(g.periodo?' · '+esc(g.periodo):'')+'</div>'+
   '<div class="sge-stat-block"><div class="sge-stat-subtitle">I e II Trimestres</div>'+tableHtml(first,false)+'</div>'+
   '<div class="sge-stat-block"><div class="sge-stat-subtitle">III Trimestre</div>'+tableHtml(third,true)+'</div></section>';
 }).join('');
}
function snapshotPayload(data){
 return data.groups.map(g=>({
  classe:g.classCode,turma:g.turma,periodo:g.periodo,
  matriculados:{M:g.students.filter(a=>gender(a)==='M').length,F:g.students.filter(a=>gender(a)==='F').length},
  trimestres:g.statistics.map(r=>({
   trimestre:r.tri,aprovados:r.counts.approved,reprovados:r.counts.failed,
   desistidos:r.counts.dropout,falecidos:r.counts.deceased,transferidos:r.counts.transferred,
   avaliados:r.evaluated,matriculados:r.enrolled,taxas:r.rates
  }))
 }));
}
function getSupabaseClient(){
 const c=window._SB;
 return c&&(c._clientWrite||c._client||(c.db&&(c.db._supabaseClientWrite||c.db._supabaseClient)))||null;
}
async function persist(data){
 const sb=getSupabaseClient();
 if(!sb||typeof sb.from!=='function')return {ok:false,message:'Sem ligação autenticada ao Supabase.'};
 const payload=snapshotPayload(data),key=data.year+'|'+JSON.stringify(payload);
 if(key===lastPersistKey)return {ok:true,skipped:true};
 const user=window.currentUser||{};
 const row={ano_lectivo:data.year,dados:payload,gerado_por:user.id||null,gerado_em:new Date().toISOString(),atualizado_em:new Date().toISOString()};
 const result=await sb.from('estatisticas_escolares').upsert(row,{onConflict:'ano_lectivo'});
 if(result.error)throw result.error;
 lastPersistKey=key;
 return {ok:true};
}
function ensureStyles(){
 if($('sge-statistics-report-css'))return;
 const style=document.createElement('style');style.id='sge-statistics-report-css';
 style.textContent=
  '#est-matricula-aproveitamento .sge-stat-persist{font-size:11px;color:var(--tx3);font-weight:600}'+
  '#est-matricula-aproveitamento .sge-stat-persist.is-ok{color:#15803d}'+
  '#est-matricula-aproveitamento .sge-stat-persist.is-warn{color:#b45309}'+
  '#est-matricula-aproveitamento .sge-stat-turma{margin:0 0 18px;padding:12px;border:1px solid var(--br);border-radius:8px;background:var(--bg)}'+
  '#est-matricula-aproveitamento .sge-stat-turma:last-child{margin-bottom:0}'+
  '#est-matricula-aproveitamento .sge-stat-turma-title{font-size:13px;font-weight:800;margin:0 0 9px;color:var(--tx)}'+
  '#est-matricula-aproveitamento .sge-stat-subtitle{font-size:11px;font-weight:800;text-align:center;margin:8px 0 5px;color:var(--tx2)}'+
  '#est-matricula-aproveitamento .sge-stat-table-wrap{width:100%;overflow-x:auto;margin-bottom:8px}'+
  '#est-matricula-aproveitamento .sge-stat-table{width:100%;min-width:1120px;border-collapse:collapse;table-layout:fixed;background:#fff;color:#111;font-family:Georgia,"Times New Roman",serif;font-size:10px}'+
  '#est-matricula-aproveitamento .sge-stat-table th,#est-matricula-aproveitamento .sge-stat-table td{border:1px solid #111;padding:5px 3px;text-align:center;vertical-align:middle;white-space:normal}'+
  '#est-matricula-aproveitamento .sge-stat-table thead th{background:#e5e1ef;font-weight:800}'+
  '#est-matricula-aproveitamento .sge-stat-table .first-col{background:#e5e1ef;font-weight:800;width:112px}'+
  '#est-matricula-aproveitamento .sge-stat-table tbody th{font-size:10px}'+
  '#est-matricula-aproveitamento .sge-stat-table tbody td{font-weight:600}'+
  '@media(max-width:760px){#est-matricula-aproveitamento{padding:10px}#est-matricula-aproveitamento .sge-stat-turma{padding:8px}#est-matricula-aproveitamento .sge-stat-table{font-size:9px;min-width:1060px}}';
 document.head.appendChild(style);
}
function setPersistStatus(message,ok){
 const el=$('est-stats-persist-status');if(!el)return;
 el.textContent=message;
 el.className='sge-stat-persist '+(ok?'is-ok':'is-warn');
}
async function render(){
 if(renderBusy)return;
 renderBusy=true;
 try{
  ensureStyles();
  const data=await computeAll();
  const filterKey=String($('est-cls')?.value||'')+'|'+String($('est-trm')?.value||'');
  const renderKey=data.year+'|'+filterKey+'|'+JSON.stringify(snapshotPayload(data));
  if(renderKey!==lastRenderedKey){renderGroups(data);lastRenderedKey=renderKey;}
  try{
   const saved=await persist(data);
   setPersistStatus(saved.skipped?'☁️ Estatísticas já sincronizadas com a base de dados.':'☁️ Estatísticas agregadas guardadas na base de dados.',true);
  }catch(e){
   console.error('[SGE Estatística] Falha ao guardar estatísticas:',e);
   setPersistStatus('⚠️ Não foi possível guardar na base de dados: '+(e.message||e),false);
  }
 }catch(e){
  console.error('[SGE Estatística] Falha ao calcular:',e);
  setPersistStatus('⚠️ '+(e.message||e),false);
 }
 finally{renderBusy=false;}
}
function cellStyle(fill,bold,align,fontSize){
 const fillArgb=String(fill||'FFFFFF').length===6?'FF'+fill:fill;
 const black='FF000000';
 return {fill:{patternType:'solid',fgColor:{rgb:fillArgb}},font:{name:'Times New Roman',sz:fontSize||10,bold:!!bold,color:{rgb:black}},alignment:{horizontal:align||'center',vertical:'center',wrapText:true},border:{top:{style:'thin',color:{rgb:black}},bottom:{style:'thin',color:{rgb:black}},left:{style:'thin',color:{rgb:black}},right:{style:'thin',color:{rgb:black}}}};
}
function addStyledSheet(X,group){
 const rows=[
  ['MATRÍCULA E APROVEITAMENTO',...Array(22).fill('')],
  ['TRIMESTRE',...GROUPS_TOP.flatMap(g=>[g,''])],
  ['',...GROUPS_TOP.flatMap(()=>['MF','F'])],
  ['I TRIMESTRE',...excelValuesForRow(group.statistics[0],false)],
  ['II TRIMESTRE',...excelValuesForRow(group.statistics[1],false)],
  Array(23).fill(''),
  ['TRIMESTRE',...GROUPS_BOTTOM.flatMap(g=>[g,''])],
  ['',...GROUPS_BOTTOM.flatMap(()=>['MF','F'])],
  ['III TRIMESTRE',...excelValuesForRow(group.statistics[2],true)]
 ];
 const ws=X.utils.aoa_to_sheet(rows);
 const merges=[{s:{r:0,c:0},e:{r:0,c:22}},{s:{r:1,c:0},e:{r:2,c:0}},{s:{r:6,c:0},e:{r:7,c:0}}];
 for(let i=0;i<11;i++){
  merges.push({s:{r:1,c:1+i*2},e:{r:1,c:2+i*2}});
  merges.push({s:{r:6,c:1+i*2},e:{r:6,c:2+i*2}});
 }
 ws['!merges']=merges;
 ws['!cols']=[{wch:18},...Array(22).fill({wch:8.4})];
 ws['!rows']=[{hpt:25},{hpt:34},{hpt:20},{hpt:22},{hpt:22},{hpt:9},{hpt:36},{hpt:20},{hpt:22}];
 ws['!pageSetup']={orientation:'landscape',paperSize:8,fitToWidth:1,fitToHeight:1};
 ws['!margins']={left:0.18,right:0.18,top:0.25,bottom:0.25,header:0.1,footer:0.1};
 ws['!sheetViews']=[{showGridLines:false}];
 for(let r=0;r<rows.length;r++){
  for(let c=0;c<23;c++){
   const addr=X.utils.encode_cell({r,c});
   if(!ws[addr])ws[addr]={t:'s',v:''};
   let style;
   if(r===0)style=cellStyle('8CCB4E',true,'center',14);
   else if(r===1||r===2||r===6||r===7)style=cellStyle('E5E1EF',true,'center',10);
   else if(r===5)style=cellStyle('FFFFFF',false,'center',9);
   else style=cellStyle(c===0?'E5E1EF':'FFFFFF',c===0,'center',10);
   if(r===5)style.border={};
   else{
    const thin={style:'thin',color:{rgb:'FF000000'}},medium={style:'medium',color:{rgb:'FF000000'}};
    style.border={top:(r===0||r===1||r===6)?medium:thin,bottom:(r===0||r===2||r===4||r===7||r===8)?medium:thin,left:c===0?medium:thin,right:(c===22||(c>=2&&c%2===0))?medium:thin};
   }
   ws[addr].s=style;
   if((r===3||r===4||r===8)&&c>=15)ws[addr].z='0%';
  }
 }
 const base=group.classCode==='EJA1'?'1º EJA':group.classCode==='EJA2'?'2º EJA':group.classCode+'ª';
 let name=(base+' '+group.turma).replace(/[\\/?*[\]:]/g,' ').trim().slice(0,31);
 if(!name)name='Turma';
 return {name,ws};
}
async function downloadWorkbook(X,wb,file){
 const Zip=window.JSZip;
 if(Zip&&typeof X.write==='function'){
  const bytes=X.write(wb,{bookType:'xlsx',type:'array',cellStyles:true});
  const zip=await Zip.loadAsync(bytes);
  const setup='<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="1"/>';
  const margins='<pageMargins left="0.18" right="0.18" top="0.25" bottom="0.25" header="0.1" footer="0.1"/>';
  for(let i=0;i<wb.SheetNames.length;i++){
   const path='xl/worksheets/sheet'+(i+1)+'.xml',entry=zip.file(path);
   if(!entry)continue;
   let xml=await entry.async('string');
   if(!xml.includes('<sheetPr'))xml=xml.replace(/(<worksheet[^>]*>)/,'$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
   else if(!xml.includes('<pageSetUpPr'))xml=xml.replace('</sheetPr>','<pageSetUpPr fitToPage="1"/></sheetPr>');
   if(!xml.includes('<pageSetup')){
    const marginStart=xml.indexOf('<pageMargins');
    if(marginStart>=0){
     const marginEnd=xml.indexOf('/>',marginStart)+2;
     xml=xml.slice(0,marginEnd)+setup+xml.slice(marginEnd);
    }else{
     const pos=xml.indexOf('<ignoredErrors');
     if(pos>=0)xml=xml.slice(0,pos)+margins+setup+xml.slice(pos);
     else xml=xml.replace('</worksheet>',margins+setup+'</worksheet>');
    }
   }
   zip.file(path,xml);
  }
  const blob=await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const url=window.URL.createObjectURL(blob),anchor=document.createElement('a');
  anchor.href=url;anchor.download=file;anchor.style.display='none';
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  setTimeout(()=>window.URL.revokeObjectURL(url),1000);
 }else{
  if(typeof X.writeFile!=='function')throw new Error('Biblioteca de exportação Excel não está disponível.');
  X.writeFile(wb,file,{bookType:'xlsx',cellStyles:true});
 }
}
async function exportExcel(data){
 const X=window.XLSX;if(!X||!X.utils||!X.writeFile)throw new Error('Biblioteca Excel não está disponível.');
 if(!data.groups.length)throw new Error('Não existem turmas para exportar no ano lectivo activo.');
 const wb=X.utils.book_new(),seen=new Set();
 data.groups.forEach(g=>{
  const item=addStyledSheet(X,g);let name=item.name,n=2;
  while(seen.has(name)){const suffix=' ('+n+')';n++;name=item.name.slice(0,31-suffix.length)+suffix;}
  seen.add(name);X.utils.book_append_sheet(wb,item.ws,name);
 });
 wb.Props={Title:'Matrícula e Aproveitamento — '+data.year,Subject:'Estatística escolar por turma',Author:'SGE Escolar',CreatedDate:new Date()};
 const file='estatistica_matricula_aproveitamento_'+String(data.year).split('/').join('_').split(' ').join('_')+'.xlsx';
 await downloadWorkbook(X,wb,file);
 if(typeof window.toast==='function')window.toast('Excel criado com '+data.groups.length+' turma(s), uma folha por turma.','success');
}
async function handleExport(e){
 const btn=e.target&&e.target.closest?e.target.closest('#btn-exp-excel-est'):null;
 if(!btn)return;
 e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
 btn.disabled=true;const old=btn.textContent;btn.textContent='⏳ A preparar Excel...';
 try{
  const data=await computeAll();
  try{const saved=await persist(data);if(!saved.ok)setPersistStatus(saved.message,false);else setPersistStatus('☁️ Estatísticas guardadas na base de dados.',true);}
  catch(err){setPersistStatus('⚠️ Exportação possível, mas a gravação na base de dados falhou: '+(err.message||err),false);}
  await exportExcel(data);
 }catch(err){
  console.error('[SGE Estatística] Exportação falhou:',err);
  if(typeof window.toast==='function')window.toast('Não foi possível exportar: '+(err.message||err),'error');
 }finally{btn.disabled=false;btn.textContent=old;}
}
function init(){
 const tbody=$('est-tbody');
 if(tbody&&window.MutationObserver){
  const mo=new MutationObserver(()=>{if($('tab-estatistica')?.classList.contains('active'))setTimeout(render,250);});
  mo.observe(tbody,{childList:true,subtree:true,characterData:true});
 }
 document.addEventListener('click',handleExport,true);
 document.addEventListener('click',e=>{
  if(e.target&&e.target.closest&&e.target.closest('[data-tab="estatistica"]'))setTimeout(render,500);
 },true);
 ['est-cls','est-trm','est-tri'].forEach(id=>$(id)?.addEventListener('change',()=>setTimeout(render,250)));
 if($('tab-estatistica')?.classList.contains('active'))setTimeout(render,300);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.SGEStatistics={render,computeAll,save:async()=>persist(await computeAll()),exportExcel:async()=>exportExcel(await computeAll())};
console.log('[SGE-STATS] Matrícula e aproveitamento por turma carregado.');
})();