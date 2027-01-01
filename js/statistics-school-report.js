/* SGE Escolar — Matrícula e Aproveitamento por turma.
   MF = Masculino + Feminino; F = apenas Feminino.
   Agrega dados de todas as classes, persiste apenas totais no Supabase
   e exporta um livro Excel com uma folha por classe. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const ORDER=['7','8','9','EJA1','EJA2'];
let renderBusy=false,lastPersistKey='',lastRenderedKey='',computedCache=null,computedPromise=null,rosterCache=null,rosterCacheYear='';
const GROUPS_TOP=['C/APROV.','S/APROV.','DESISTIDOS','FALECIDOS','TRANSFERIDOS (SAÍDA)','AVALIADOS','MATRICULADOS','% C/APROV.','% S/APROV.','% REND.','% ABANDONO'];
const GROUPS_BOTTOM=['APROVADOS','EM RECURSO','REPROVADOS','DESISTIDOS','FALECIDOS','TRANSFERIDOS (SAÍDA)','AVALIADOS','MATRICULADOS','% APROV.','% REPROV.','% REND.','% ABANDONO'];
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state=()=>window.S||{};
const isTeacherUser=()=>{const u=window.currentUser||{},roles=[u.role,u.profileRole].map(x=>String(x||'').toLowerCase());return !roles.includes('admin')&&roles.includes('teacher');};
const teacherOwns=(classe,turma)=>!isTeacherUser()||!!(window._sgeTeacherIsDirectorOfClass&&window._sgeTeacherIsDirectorOfClass(classe,turma));
const teacherCanAccess=()=>!isTeacherUser()||!!(window._sgeTeacherCanAccessDirectorTab&&window._sgeTeacherCanAccessDirectorTab('estatistica'));
const teacherAssignments=()=>isTeacherUser()&&window._sgeGetTeacherDirectorAssignments?window._sgeGetTeacherDirectorAssignments():[];
function classLabel(code){
 const map={'7':'7.ª Classe','8':'8.ª Classe','9':'9.ª Classe',EJA1:'1.º Ano EJA',EJA2:'2.º Ano EJA'};
 return map[String(code)]||String(code||'Classe');
}
function classSort(a,b){
 const ia=ORDER.indexOf(String(a)),ib=ORDER.indexOf(String(b));
 if(ia>=0||ib>=0)return (ia<0?99:ia)-(ib<0?99:ib);
 return String(a).localeCompare(String(b),'pt',{numeric:true});
}
function gender(a){
 const value=String(a&& (a.sexo||a.genero)||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
 if(value==='F'||value.startsWith('FEM'))return 'F';
 if(value==='M'||value.startsWith('MASC'))return 'M';
 return 'U';
}
function getNotesMap(notes){
 if(typeof window._buildNotasMap==='function')return window._buildNotasMap(notes);
 const map=new Map();
 (notes||[]).forEach(n=>{map.set(n.id||String(n.alunoId||'')+'__'+String(n.disciplina||'')+'__'+String(n.anoLectivo||'').split('/').join('_'),n);});
 return map;
}
function disciplines(a){
 if(typeof window._sgeDiscsPautaTrimestral==='function')return window._sgeDiscsPautaTrimestral(a)||[];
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
  if((mac!==null&&mac!==undefined&&mac!=='')||(npt!==null&&npt!==undefined&&npt!=='')){
   if(typeof window.calcMT==='function')value=window.calcMT(mac,npt);
   else value=Math.round(((Number(mac)||0)+(Number(npt)||0))/2);
  }
 }
 if(value===null||value===undefined||value==='')return null;
 const n=Number(value);return Number.isFinite(n)?n:null;
}
function explicitExit(a,tri){
 const eventTri=Number(a._falecidoTri||a.falecidoTri||a._transferidoTri||a.transferidoTri||a.trimestreSaida||a.trimestre_saida);
 const fields=[a.obs,a.observacao,a['observação'],a.situacao,a['situação'],a.estado,a.status,a.motivoSaida,a.motivo_saida];
 const value=fields.filter(Boolean).join(' ').toLowerCase();
 if(!value)return '';
 if(Number.isInteger(eventTri)&&eventTri>=1&&eventTri<=3&&tri<eventTri)return '';
 if(tri!==3&&!(Number.isInteger(eventTri)&&eventTri>=1&&eventTri<=3))return '';
 if(/falec|óbito|obito/.test(value))return 'deceased';
 if(/transfer/.test(value))return 'transferred';
 return '';
}
function dropoutStatus(a,notesMap,year,dd,tri){
 const marked=a._desistidoTri;
 if(marked===true||String(marked).toLowerCase()==='true')return true;
 const markedTri=Number(marked);
 if(Number.isInteger(markedTri)&&markedTri>=1&&markedTri<=3&&tri>=markedTri)return true;
 if(String(a.classe)==='9'||String(a.classe)==='EJA2')return false;
 let missing=0;
 dd.forEach(d=>{if(trimesterMark(getNote(notesMap,a,d,year),tri)===null)missing++;});
 return dd.length>0&&missing>=Math.min(5,dd.length);
}
function officialNotesMap(a,notesMap,year){
 const enriched=new Map(notesMap);
 const suffix=String(year||'').replace(/\//g,'_');
 disciplines(a).forEach(d=>{
  const note={...getNote(notesMap,a,d,year)};
  for(let tri=1;tri<=3;tri++){
   const field='mt'+tri,mac=note['mac'+tri],npt=note['npt'+tri];
   if((note[field]===null||note[field]===undefined||note[field]==='')&&
      ((mac!==null&&mac!==undefined&&mac!=='')||(npt!==null&&npt!==undefined&&npt!==''))){
    note[field]=typeof window.calcMT==='function'?window.calcMT(mac,npt):Math.round(((Number(mac)||0)+(Number(npt)||0))/2);
   }
  }
  const key=String(a.id)+'__'+String(d)+'__'+suffix;
  if(note.id)enriched.set(String(note.id),note);
  enriched.set(key,note);
 });
 return enriched;
}
function statusFor(a,tri,marks,exit,isDropout,notesMap,year){
 if(exit)return exit;
 if(isDropout)return 'dropout';
 if(tri===3&&typeof window.calcSit==='function'){
  const hasAny=disciplines(a).some(d=>{
   const n=getNote(notesMap,a,d,year);
   return [1,2,3].some(t=>trimesterMark(n,t)!==null)||n.ne!==null&&n.ne!==undefined&&n.ne!==''||n.rec!==null&&n.rec!==undefined&&n.rec!=='';
  });
  if(!hasAny)return 'failed';
  const official=String(window.calcSit(a,officialNotesMap(a,notesMap,year),year)||'');
  if(official==='Transita'||official==='Apto/a')return 'approved';
  if(official==='Desistido/a')return 'dropout';
  if(official==='Recurso')return 'review';
  return 'failed';
 }
 const dd=disciplines(a);
 const negative=marks.map((v,i)=>({v,d:dd[i]})).filter(x=>x.v===null||x.v<10);
 const norm=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const portuguese=negative.some(x=>/^(lingua portuguesa|portugues|l\. port)$/.test(norm(x.d)));
 const mathematics=negative.some(x=>/^matematica$/.test(norm(x.d)));
 return negative.length>=3||(portuguese&&mathematics)?'failed':'approved';
}
function blankCounts(){return {approved:{M:0,F:0,U:0},review:{M:0,F:0,U:0},failed:{M:0,F:0,U:0},dropout:{M:0,F:0,U:0},deceased:{M:0,F:0,U:0},transferred:{M:0,F:0,U:0}};}
function classifyStudent(a,tri,notesMap,year){
 if(!(notesMap instanceof Map))notesMap=getNotesMap(notesMap||[]);
 const dd=disciplines(a),exit=explicitExit(a,tri);
 if(typeof window._sgeClassificarAlunoPautaTrimestral!=='function'){
  throw new Error('O classificador oficial da Pauta Trimestral não está disponível. A exportação foi cancelada para evitar dados divergentes.');
 }
 const status=window._sgeClassificarAlunoPautaTrimestral(a,notesMap,tri,year,dd);
 return exit||status;
}
function buildGroupStats(students,notesMap,year){
 const sexes=['M','F','U'];
 const stats=[1,2,3].map(tri=>({tri,counts:blankCounts(),evaluated:{M:0,F:0,U:0},enrolled:{M:0,F:0,U:0},rates:{approved:{M:0,F:0,U:0},failed:{M:0,F:0,U:0},yield:{M:0,F:0,U:0},abandonment:{M:0,F:0,U:0}}}));
 students.forEach(a=>{
  const sexCode=gender(a);
  stats.forEach(row=>{
   const status=classifyStudent(a,row.tri,notesMap,year);
   row.counts[status][sexCode]++;
   if(status!=='transferred')row.enrolled[sexCode]++;
  });
 });
 stats.forEach(row=>{
  row.hasNotes=students.some(a=>disciplines(a).some(d=>trimesterMark(getNote(notesMap,a,d,year),row.tri)!==null));
  sexes.forEach(g=>{
   const c=row.counts,ev=c.approved[g]+c.failed[g]+c.review[g],en=row.enrolled[g];
   row.evaluated[g]=ev;
   row.rates.approved[g]=ev?c.approved[g]/ev:0;
   row.rates.failed[g]=ev?c.failed[g]/ev:0;
   row.rates.yield[g]=en?c.approved[g]/en:0;
   row.rates.abandonment[g]=en?c.dropout[g]/en:0;
  });
 });
 return stats;
}
async function ensureFilterOptions(){
 const year=String(state().ano||'').trim();
 if(!year||typeof window.dbByIdx!=='function')return [];
 if(!rosterCache||rosterCacheYear!==year){
  rosterCache=await window.dbByIdx('alunos','ano',year);
  rosterCacheYear=year;
 }
 const classFilter=$('est-cls'),turmaFilter=$('est-trm');
 if(!classFilter||!turmaFilter)return rosterCache;
 const selectedClass=String(classFilter.value||'');
 const isTeacher=isTeacherUser();
 const scopedRoster=isTeacher?(rosterCache||[]).filter(a=>teacherOwns(a.classe,a.turma)):(rosterCache||[]);
 const classes=[...new Set(scopedRoster.map(a=>String(a.classe||'').trim()).filter(Boolean))].sort(classSort);
 const existingClasses=[...classFilter.options].map(o=>String(o.value||'')).filter(Boolean);
 if(existingClasses.length!==classes.length||!classes.every(code=>existingClasses.includes(code))){
  classFilter.innerHTML='<option value="">Seleccione a classe</option>'+classes.map(code=>'<option value="'+esc(code)+'">'+esc(classLabel(code))+'</option>').join('');
 }
 if(selectedClass&&classes.includes(selectedClass))classFilter.value=selectedClass;
 else classFilter.value=isTeacher&&classes.length?classes[0]:'';
 const selectedTurma=String(turmaFilter.value||'');
 const populateTurmas=()=>{
  const code=String(classFilter.value||'');
  const turmas=[...new Set(scopedRoster.filter(a=>String(a.classe||'').trim()===code).map(a=>String(a.turma||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt',{numeric:true}));
  turmaFilter.innerHTML='<option value="">Seleccione a turma</option>'+turmas.map(t=>'<option value="'+esc(t)+'">'+esc(t)+'</option>').join('');
  if(selectedTurma&&turmas.includes(selectedTurma))turmaFilter.value=selectedTurma;
  else turmaFilter.value=isTeacher&&turmas.length?turmas[0]:'';
  turmaFilter.disabled=isTeacher&&!turmas.length;
 };
 populateTurmas();
 classFilter.disabled=isTeacher&&!classes.length;
 return rosterCache;
}
async function computeSelected(classCode,turma){
 const s=state(),year=String(s.ano||'').trim();
 const cls=String(classCode||'').trim(),trm=String(turma||'').trim();
 if(!year||!cls||!trm)return null;
 if(!teacherCanAccess())throw new Error('A aba Estatística não foi autorizada pelo administrador.');
 if(!teacherOwns(cls,trm))throw new Error('Apenas pode consultar a Estatística das turmas em que é Director de Turma.');
 const key='sge_stats_turma_v2|'+year+'|'+cls+'|'+trm;
 if(typeof window.dbGet==='function'){
  const cached=await window.dbGet('cfg',key);
  if(cached&&cached.v&&cached.v.year===year&&Array.isArray(cached.v.groups)){
   if(cached.v.source&&Array.isArray(cached.v.source.students)&&Array.isArray(cached.v.source.notes))window._estDataAtual={ano:year,classe:cls,turma:trm,alunos:cached.v.source.students,notas:cached.v.source.notes};
   return cached.v;
  }
 }
 if(typeof window.dbByIdx!=='function')throw new Error('A base de dados local ainda não está pronta.');
 const current=window._estDataAtual;
 let students=[],notes=[];
 if(current&&Array.isArray(current.alunos)&&Array.isArray(current.notas)&&String(current.ano||'')===year&&String(current.classe||'')===cls&&String(current.turma||'')===trm){
  students=current.alunos;notes=current.notas;
 }else{
  const source=Array.isArray(rosterCache)&&rosterCacheYear===year?rosterCache:await window.dbByIdx('alunos','ano',year);
  students=(source||[]).filter(a=>String(a.classe||'').trim()===cls&&String(a.turma||'').trim()===trm);
  if(students.length)notes=(await Promise.all(students.map(a=>window.dbByIdx('notas','aid',a.id)))).flat();
 }
 if(!students.length)return {year,groups:[],studentCount:0};
 const notesMap=getNotesMap(notes),periods=new Set();
 students.forEach(a=>{if(a.periodo)periods.add(String(a.periodo));});
 const statistics=buildGroupStats(students,notesMap,year);
 const group={classCode:cls,classLabel:classLabel(cls),turma:trm,periodo:[...periods].sort().join(' / '),
  students:students.map(a=>({id:a.id,sexo:a.sexo||a.genero||''})),statistics};
 const data={year,groups:[group],studentCount:students.length,source:{students,notes}};
 if(typeof window.dbPutRemote==='function'){
  await window.dbPutRemote('cfg',{k:key,v:data}).catch(error=>console.warn('[SGE Estatística] Cache IndexedDB não guardada:',error));
 }
 return data;
}
async function computeAll(){
 const s=state(),year=String(s.ano||'').trim();
 if(!year)throw new Error('Não foi identificado o ano lectivo activo.');
 if(!teacherCanAccess())throw new Error('A aba Estatística não foi autorizada pelo administrador.');
 if(typeof window.getAllAlunosAno!=='function'||typeof window.getAllNotasAno!=='function')throw new Error('Os leitores oficiais das Pautas Trimestrais ainda não estão disponíveis.');
 if(typeof window._sgeClassificarAlunoPautaTrimestral!=='function'||typeof window._sgeDiscsPautaTrimestral!=='function')throw new Error('O motor oficial das Pautas Trimestrais ainda não está disponível.');
 const scopeKey=isTeacherUser()?String((window.currentUser||{}).id||'')+'|'+teacherAssignments().map(x=>String(x.classe)+'|'+String(x.turma)).sort().join(','):'all';
 const cacheKey=year+'|official-trimester-pauta|'+scopeKey;
 if(computedPromise&&computedPromise.key===cacheKey)return computedPromise.promise;
 const promise=(async()=>{
  const [allStudents,allNotes]=await Promise.all([window.getAllAlunosAno(),window.getAllNotasAno()]);
  const all=Array.isArray(allStudents)?allStudents:[];
  const students=isTeacherUser()?all.filter(a=>teacherOwns(a.classe,a.turma)):all;
  if(isTeacherUser()&&!students.length)throw new Error('Não existem turmas de Direcção atribuídas a esta conta.');
  const notes=(Array.isArray(allNotes)?allNotes:[]).filter(note=>String(note&&note.anoLectivo||'')===year);
  const notesMap=getNotesMap(notes),groups=new Map();
  students.forEach(a=>{
   const code=String(a.classe||'').trim(),turma=String(a.turma||'').trim()||'—';
   if(!code)return;
   const key=code+'|'+turma;
   if(!groups.has(key))groups.set(key,{classCode:code,classLabel:classLabel(code),turma,periods:new Set(),students:[]});
   const g=groups.get(key);g.students.push(a);
   if(a.periodo)g.periods.add(String(a.periodo));
  });
  const result=[...groups.values()].sort((a,b)=>classSort(a.classCode,b.classCode)||a.turma.localeCompare(b.turma,'pt',{numeric:true}));
  result.forEach(g=>{g.periodo=[...g.periods].sort().join(' / ');g.statistics=buildGroupStats(g.students,notesMap,year);});
  return {year,groups:result,studentCount:students.length};
 })();
 computedPromise={key:cacheKey,promise};
 try{return await promise;}finally{if(computedPromise&&computedPromise.promise===promise)computedPromise=null;}
}
function countCell(c,key,g){return c[key][g]||0;}
function fmtPct(v){return Math.round((Number(v)||0)*100)+'%';}
function both(o){return Number(o&&o.M||0)+Number(o&&o.F||0)+Number(o&&o.U||0);}
function rateBoth(row,key,denominator){
 const n=both(row.counts[key]),d=both(row[denominator]);
 return d?n/d:0;
}
function valuesForRow(row,bottom){
 const c=row.counts,groups=bottom?GROUPS_BOTTOM:GROUPS_TOP;
 const out=[];
 groups.forEach(label=>{
  let key='';
  if(label==='C/APROV.'||label==='APROVADOS')key='approved';
  else if(label==='S/APROV.'||label==='REPROVADOS')key='failed';
  else if(label==='EM RECURSO')key='review';
  else if(label==='DESISTIDOS')key='dropout';
  else if(label==='FALECIDOS')key='deceased';
  else if(label.startsWith('TRANSFERIDOS'))key='transferred';
  else if(label==='AVALIADOS')key='evaluated';
  else if(label==='MATRICULADOS')key='enrolled';
  if(key==='evaluated'||key==='enrolled'){out.push(both(row[key]),row[key].F);return;}
  if(key){out.push(both(c[key]),countCell(c,key,'F'));return;}
  if(label==='% C/APROV.'||label==='% APROV.')out.push(fmtPct(rateBoth(row,'approved','evaluated')),fmtPct(row.rates.approved.F));
  else if(label==='% S/APROV.'||label==='% REPROV.')out.push(fmtPct(rateBoth(row,'failed','evaluated')),fmtPct(row.rates.failed.F));
  else if(label==='% REND.')out.push(fmtPct(rateBoth(row,'approved','enrolled')),fmtPct(row.rates.yield.F));
  else if(label==='% ABANDONO')out.push(fmtPct(rateBoth(row,'dropout','enrolled')),fmtPct(row.rates.abandonment.F));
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
 const title=bottom?'':'<tr><th colspan="'+(1+groups.length*2)+'" class="sge-stat-main-title">MATRÍCULA E APROVEITAMENTO</th></tr>';
 const top='<tr><th rowspan="2" class="first-col">TRIMESTRE</th>'+groups.map(g=>'<th colspan="2">'+esc(g)+'</th>').join('')+'</tr>';
 const sub='<tr>'+groups.map(()=>'<th>MF</th><th>F</th>').join('')+'</tr>';
 const body=rows.map(row=>'<tr><th class="first-col">'+['','I','II','III'][row.tri]+' TRIMESTRE</th>'+valuesForRow(row,bottom).map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('');
 return '<div class="sge-stat-table-wrap"><table class="sge-stat-table"><thead>'+title+top+sub+'</thead><tbody>'+body+'</tbody></table></div>';
}
function renderGroups(data){
 const host=$('est-matricula-aproveitamento-list');if(!host)return;
 if(!data.groups.length){host.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>Não existem dados estatísticos no ano lectivo activo.</h3></div>';return;}
 // Este quadro é geral: agrega todas as classes/turmas. O filtro não o deve ocultar.
 const allStudents=data.groups.flatMap(g=>g.students);
 const statistics=[1,2,3].map(tri=>{
  const parts=data.groups.map(g=>g.statistics.find(x=>x.tri===tri)).filter(Boolean);
  const counts=blankCounts(),evaluated={M:0,F:0,U:0},enrolled={M:0,F:0,U:0};
  parts.forEach(p=>{
   Object.keys(counts).forEach(k=>['M','F','U'].forEach(sex=>counts[k][sex]+=p.counts[k][sex]));
   ['M','F','U'].forEach(sex=>{evaluated[sex]+=p.evaluated[sex];enrolled[sex]+=p.enrolled[sex];});
  });
  const rates={approved:{},failed:{},yield:{},abandonment:{}};
  ['M','F','U'].forEach(sex=>{
   const ev=evaluated[sex],en=enrolled[sex];
   rates.approved[sex]=ev?counts.approved[sex]/ev:0;
   rates.failed[sex]=ev?counts.failed[sex]/ev:0;
   rates.yield[sex]=en?counts.approved[sex]/en:0;
   rates.abandonment[sex]=en?counts.dropout[sex]/en:0;
  });
  return {tri,counts,evaluated,enrolled,rates};
 });
 const group={statistics};
 const first=statistics.filter(x=>x.tri===1||x.tri===2),third=statistics.filter(x=>x.tri===3);
 const classes=new Set(data.groups.map(g=>g.classCode));
 host.innerHTML='<section class="sge-stat-turma"><div class="sge-stat-turma-title">ESTATÍSTICA · '+classes.size+' classe(s) · '+data.groups.length+' turma(s) · '+allStudents.length+' alunos</div>'+
  '<div class="sge-stat-block"><div class="sge-stat-subtitle">I e II Trimestres</div>'+tableHtml(first,false)+'</div>'+
  '<div class="sge-stat-block"><div class="sge-stat-subtitle">III Trimestre</div>'+tableHtml(third,true)+'</div></section>';
}
function snapshotPayload(data){
 const mf=o=>({MF:both(o),F:Number(o&&o.F||0)});
 return data.groups.map(g=>({
  classe:g.classCode,turma:g.turma,periodo:g.periodo,
  matriculados:mf(g.statistics[2].enrolled),
  trimestres:g.statistics.map(r=>({
   trimestre:r.tri,aprovados:mf(r.counts.approved),em_recurso:mf(r.counts.review),reprovados:mf(r.counts.failed),
   desistidos:mf(r.counts.dropout),falecidos:mf(r.counts.deceased),transferidos:mf(r.counts.transferred),
   avaliados:mf(r.evaluated),matriculados:mf(r.enrolled),
   taxas:{
    approved:{MF:rateBoth(r,'approved','evaluated'),F:r.rates.approved.F},
    failed:{MF:rateBoth(r,'failed','evaluated'),F:r.rates.failed.F},
    yield:{MF:rateBoth(r,'approved','enrolled'),F:r.rates.yield.F},
    abandonment:{MF:rateBoth(r,'dropout','enrolled'),F:r.rates.abandonment.F}
   }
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
  '#est-matricula-aproveitamento{background:#fff!important;color:#000!important}'+
  '#est-matricula-aproveitamento .sge-stat-turma{margin:0 0 18px;padding:12px;border:1px solid #111;border-radius:8px;background:#fff!important;color:#000!important}'+
  '#est-matricula-aproveitamento .sge-stat-turma:last-child{margin-bottom:0}'+
  '#est-matricula-aproveitamento .sge-stat-turma-title{font-size:13px;font-weight:800;margin:0 0 9px;color:var(--tx)}'+
  '#est-matricula-aproveitamento .sge-stat-subtitle{font-size:11px;font-weight:800;text-align:center;margin:8px 0 5px;color:var(--tx2)}'+
  '#est-matricula-aproveitamento .sge-stat-table-wrap{width:100%;overflow-x:auto;margin-bottom:8px}'+
  '#est-matricula-aproveitamento .sge-stat-table{width:100%;min-width:1120px;border-collapse:collapse;table-layout:fixed;background:#fff;color:#111;font-family:Georgia,"Times New Roman",serif;font-size:10px}'+
  '#est-matricula-aproveitamento .sge-stat-table th,#est-matricula-aproveitamento .sge-stat-table td{border:1px solid #111;padding:5px 3px;text-align:center;vertical-align:middle;white-space:normal}'+
  '#est-matricula-aproveitamento .sge-stat-table thead th{background:#e5e1ef;font-weight:800}'+
  '#est-matricula-aproveitamento .sge-stat-table .sge-stat-main-title{background:#8ccb4e;font-size:13px;font-weight:800;border:2px solid #111;padding:6px}'+
  '#est-matricula-aproveitamento .sge-stat-table .first-col{background:#e5e1ef;font-weight:800;width:112px}'+
  '#est-matricula-aproveitamento .sge-stat-table tbody th{font-size:10px}'+
  '#est-matricula-aproveitamento .sge-stat-table tbody td{font-weight:800!important;color:#000!important;-webkit-text-fill-color:#000!important;opacity:1!important;text-shadow:none!important}'+
  '#est-matricula-aproveitamento .sge-stat-table th{color:#000!important;-webkit-text-fill-color:#000!important;opacity:1!important}'+
  '#est-matricula-aproveitamento .sge-stat-table td{background:#fff!important}'+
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
 ensureStyles();
 try{await ensureFilterOptions();}catch(error){console.warn('[SGE Estatística] Não foi possível preparar os filtros:',error);}
 renderBusy=true;
 try{
  const classCode=String($('est-cls')?.value||'').trim();
  const turma=String($('est-trm')?.value||'').trim();
  if(!classCode||!turma){
   const host=$('est-matricula-aproveitamento-list');
   if(host)host.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>Seleccione a classe e a turma para carregar esta estatística.</h3></div>';
   setPersistStatus('A aguardar selecção de classe e turma.',false);
   return;
  }
  const data=await computeSelected(classCode,turma);
  if(!data)return;
  const renderKey=data.year+'|'+classCode+'|'+turma+'|'+JSON.stringify(snapshotPayload(data));
  if(renderKey!==lastRenderedKey){renderGroups(data);lastRenderedKey=renderKey;}
  setPersistStatus('📦 Estatísticas gerais disponíveis na cache local IndexedDB.',true);
 }catch(e){
  console.error('[SGE Estatística] Falha ao calcular:',e);
  setPersistStatus('⚠️ '+(e.message||e),false);
 }finally{renderBusy=false;}
}
function excelColumn(index){
 let value=index+1,out='';
 while(value){const rem=(value-1)%26;out=String.fromCharCode(65+rem)+out;value=Math.floor((value-1)/26);}
 return out;
}
function templateClassLabel(code){
 return ({'7':'7ª Classe','8':'8ª Classe','9':'9ª Classe',EJA1:'1º Ano',EJA2:'2º Ano'})[String(code)]||String(code||'');
}
function templateTurn(classCode){
 return String(classCode).startsWith('EJA')?'Nocturno':'Diurno';
}
function firstGroupValue(students,keys){
 const values=[...new Set((students||[]).map(a=>{
  for(const key of keys){const value=a&&a[key];if(value!==null&&value!==undefined&&String(value).trim()!=='')return String(value).trim();}
  return '';
 }).filter(Boolean))];
 return values.length===1?values[0]:'';
}
function templateRoomNumber(classCode,turma){
 const code=String(classCode||'').trim().toUpperCase();
 const letter=String(turma||'').trim().toUpperCase();
 if(!/^[A-R]$/.test(letter))return '';
 const index=letter.charCodeAt(0)-65+1;
 const ranges={
  '7':[1,18],
  '8':[1,10],
  '9':[11,18],
  'EJA1':[1,6],
  'EJA2':[7,12]
 };
 const range=ranges[code];
 if(!range||index>range[1]-range[0]+1)return '';
 return range[0]+index-1;
}
function templatePeriodValues(row){
 const marked=value=>row.hasNotes===false?'':value;
 const counts=row.counts;
 const total=key=>both(counts[key]);
 const female=key=>Number(counts[key]&&counts[key].F||0);
 return [
  marked(total('approved')),marked(female('approved')),marked(total('failed')+total('review')),marked(female('failed')+female('review')),
  marked(total('dropout')),marked(female('dropout')),total('deceased'),female('deceased'),
  total('transferred'),female('transferred')
 ];
}
function xmlEscape(value){
 return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}
function xmlAttribute(tag,name){
 const match=tag.match(new RegExp('(?:^|\\s)'+name+'=["\\x27]([^"\\x27]*)["\\x27]','i'));
 return match?match[1]:'';
}
function setXmlAttribute(tag,name,value){
 const pattern=new RegExp('\\s+'+name+'=(["\\x27])[^"\\x27]*\\1','i');
 if(pattern.test(tag))return tag.replace(pattern,' '+name+'="'+value+'"');
 return tag.replace(/\/?>$/,' '+name+'="'+value+'"$&');
}
function enableTemplateRecalculation(workbookXml){
 const match=workbookXml.match(/<calcPr\b[^>]*(?:\/>|>[\s\S]*?<\/calcPr>)/i);
 if(match){
  const openEnd=match[0].indexOf('>')+1,open=match[0].slice(0,openEnd);
  const updatedOpen=['calcMode','fullCalcOnLoad','forceFullCalc'].reduce((tag,name)=>setXmlAttribute(tag,name,name==='calcMode'?'auto':'1'),open);
  return workbookXml.slice(0,match.index)+updatedOpen+match[0].slice(openEnd)+workbookXml.slice(match.index+match[0].length);
 }
 const calcPr='<calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/>';
 const extIndex=workbookXml.search(/<extLst\b/i),closeIndex=workbookXml.search(/<\/workbook>/i);
 const index=extIndex>=0?extIndex:closeIndex;
 if(index<0)throw new Error('O XML principal do modelo XLSM está incompleto.');
 return workbookXml.slice(0,index)+calcPr+workbookXml.slice(index);
}
function resolveWorksheetPath(workbookXml,relationshipsXml,sheetName){
 const sheets=[...workbookXml.matchAll(/<sheet\b[^>]*\/?>/gi)];
 const sheet=sheets.map(match=>match[0]).find(tag=>xmlAttribute(tag,'name')===sheetName);
 if(!sheet)throw new Error('O modelo XLSM não contém a folha '+sheetName+'.');
 const relationshipId=xmlAttribute(sheet,'r:id');
 const relationship=[...relationshipsXml.matchAll(/<Relationship\b[^>]*\/?>/gi)].map(match=>match[0]).find(tag=>xmlAttribute(tag,'Id')===relationshipId);
 if(!relationship)throw new Error('Não foi possível localizar a relação da folha '+sheetName+'.');
 let target=xmlAttribute(relationship,'Target');
 if(!target)throw new Error('A relação da folha '+sheetName+' não tem destino.');
 if(target.startsWith('/'))target=target.slice(1);
 else target='xl/'+target;
 const parts=[];
 target.split('/').forEach(part=>{if(!part||part==='.')return;if(part==='..')parts.pop();else parts.push(part);});
 return parts.join('/');
}
function columnNumberFromCell(address){
 const letters=String(address||'').match(/^[A-Z]+/i);
 if(!letters)return 0;
 return letters[0].toUpperCase().split('').reduce((n,char)=>n*26+char.charCodeAt(0)-64,0);
}
function templateCellStyle(xml,address){
 const column=columnNumberFromCell(address),row=Number(String(address).match(/\d+$/)?.[0]||0);
 let selected='',distance=Infinity;
 const cells=[...xml.matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi)];
 cells.forEach(match=>{
  const open=match[0].slice(0,match[0].indexOf('>')+1),ref=xmlAttribute(open,'r');
  if(columnNumberFromCell(ref)!==column)return;
  const style=xmlAttribute(open,'s');
  if(!style)return;
  const cellRow=Number(String(ref).match(/\d+$/)?.[0]||0),delta=Math.abs(cellRow-row);
  if(delta<distance){selected=style;distance=delta;}
 });
 if(selected)return selected;
 const columns=[...xml.matchAll(/<col\b[^>]*\/?>/gi)].map(match=>match[0]);
 const columnTag=columns.find(tag=>{
  const min=Number(xmlAttribute(tag,'min')),max=Number(xmlAttribute(tag,'max'));
  return column>=min&&column<=max;
 });
 return columnTag?xmlAttribute(columnTag,'style'):'';
}
function makeTemplateCell(address,value,style){
 let attrs=' r="'+address+'"'+(style?' s="'+style+'"':'');
 if(typeof value==='number'&&Number.isFinite(value))return '<c'+attrs+'><v>'+String(value)+'</v></c>';
 attrs+=' t="inlineStr"';
 return '<c'+attrs+'><is><t xml:space="preserve">'+xmlEscape(value)+'</t></is></c>';
}
function insertTemplateCellIntoRow(rowXml,cellXml,address){
 if(rowXml.endsWith('/>'))return rowXml.slice(0,-2)+'>'+cellXml+'</row>';
 const openEnd=rowXml.indexOf('>')+1,bodyEnd=rowXml.lastIndexOf('</row>');
 if(bodyEnd<openEnd)throw new Error('A linha do modelo não está em formato editável.');
 const body=rowXml.slice(openEnd,bodyEnd),targetColumn=columnNumberFromCell(address);
 const cells=[...body.matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi)];
 const next=cells.find(match=>{
  const open=match[0].slice(0,match[0].indexOf('>')+1);
  return columnNumberFromCell(xmlAttribute(open,'r'))>targetColumn;
 });
 const index=next?next.index:body.length;
 return rowXml.slice(0,openEnd)+body.slice(0,index)+cellXml+body.slice(index)+rowXml.slice(bodyEnd);
}
function updateTemplateCells(xml,updates){
 const pending=new Map(Object.entries(updates).filter(([,value])=>value!==null&&value!==undefined&&value!==''));
 let updated=xml.replace(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi,full=>{
  const openEnd=full.indexOf('>')+1,openTag=full.slice(0,openEnd),address=xmlAttribute(openTag,'r');
  if(!Object.prototype.hasOwnProperty.call(updates,address))return full;
  const body=full.endsWith('/>')?'':full.slice(openEnd,full.lastIndexOf('</c>'));
  const value=updates[address];
  if(/<f(?:\s|>)/i.test(body)){
   if(value===null||value===undefined||value==='')return full;
   throw new Error('A célula '+address+' contém uma fórmula original e não pode ser substituída.');
  }
  pending.delete(address);
  let nextOpen=openTag.replace(/\/>$/,'>').replace(/\s+t=(?:"[^"]*"|'[^']*')/i,'');
  let inner='';
  if(value!==null&&value!==undefined&&value!==''){
   if(typeof value==='number'&&Number.isFinite(value))inner='<v>'+String(value)+'</v>';
   else{
    nextOpen=nextOpen.replace(/>$/,' t="inlineStr">');
    inner='<is><t xml:space="preserve">'+xmlEscape(value)+'</t></is>';
   }
  }
  return '<c'+nextOpen.slice(2,-1)+'>'+inner+'</c>';
 });
 if(!pending.size)return updated;
 const byRow=new Map();
 for(const [address,value] of pending){
  const row=Number(String(address).match(/\d+$/)?.[0]||0);
  if(!row)throw new Error('Referência de célula inválida: '+address+'.');
  if(!byRow.has(row))byRow.set(row,[]);
  byRow.get(row).push({address,value,style:templateCellStyle(xml,address)});
 }
 const rowTags=[...updated.matchAll(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/gi)];
 const existingRows=new Map();
 rowTags.forEach(match=>{
  const open=match[0].slice(0,match[0].indexOf('>')+1),row=Number(xmlAttribute(open,'r'));
  if(row)existingRows.set(row,match[0]);
 });
 const missingRows=[];
 for(const [row,items] of byRow){
  items.sort((a,b)=>columnNumberFromCell(a.address)-columnNumberFromCell(b.address));
  let rowXml=existingRows.get(row);
  if(rowXml){
   for(const item of items)rowXml=insertTemplateCellIntoRow(rowXml,makeTemplateCell(item.address,item.value,item.style),item.address);
   updated=updated.replace(existingRows.get(row),rowXml);
  }else missingRows.push({row,items});
 }
 if(missingRows.length){
  if(!rowTags.length)throw new Error('O modelo original não contém linhas para inserir os dados.');
  const newRows=missingRows.sort((a,b)=>a.row-b.row).map(({row,items})=>{
   const sample=rowTags.reduce((best,match)=>{
    const open=match[0].slice(0,match[0].indexOf('>')+1),sampleRow=Number(xmlAttribute(open,'r'));
    return !best||Math.abs(sampleRow-row)<best.distance?{tag:match[0],distance:Math.abs(sampleRow-row)}:best;
   },null)?.tag;
   if(!sample)throw new Error('Não foi possível encontrar uma linha de referência para inserir a linha '+row+'.');
   const sampleOpen=sample.slice(0,sample.indexOf('>')+1).replace(/\/>$/,'>');
   const rowAttributes=sampleOpen.slice(4,-1).replace(/\s+r=(["'])[^"']*\1/i,'');
   const cells=items.map(item=>makeTemplateCell(item.address,item.value,item.style)).join('');
   return '<row r="'+row+'"'+rowAttributes+'>'+cells+'</row>';
  });
  updated=updated.replace(/<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/i,(whole,body)=>{
   let result=body;
   newRows.forEach(rowXml=>{
    const rowNumber=Number(xmlAttribute(rowXml.slice(0,rowXml.indexOf('>')+1),'r'));
    const rows=[...result.matchAll(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/gi)];
    const next=rows.find(match=>Number(xmlAttribute(match[0].slice(0,match[0].indexOf('>')+1),'r'))>rowNumber);
    const index=next?next.index:result.length;
    result=result.slice(0,index)+rowXml+result.slice(index);
   });
   return whole.replace(body,result);
  });
 }
 return updated;
}
// Apenas retira o valor em cache das fórmulas (o Excel recalcula ao abrir).
// Constantes e fórmulas do modelo nunca são alteradas.
function clearFormulaCachedValues(xml){
 return xml.replace(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g,cell=>/<f[\s>\/]/.test(cell)?cell.replace(/<v>[\s\S]*?<\/v>|<v\/>/,''):cell);
}
// Professores (MF/F) por classe e turno, a partir de Gestão dos Professores.
async function teacherCounts(groups){
 const out={};
 let roster=null;
 try{if(typeof window._sgeGetTeacherRoster==='function')roster=await window._sgeGetTeacherRoster(true)||await window._sgeGetTeacherRoster(false);}
 catch(error){console.warn('[SGE Estatística] Professores indisponíveis:',error);}
 if(!roster||typeof window._sgeTeacherAssignments!=='function'||typeof window._sgeActiveTeacherRoster!=='function')return out;
 const turns=new Map(groups.map(g=>[g.classCode+'|'+String(g.turma).toUpperCase(),templateTurn(g.classCode)]));
 window._sgeActiveTeacherRoster(roster).forEach(p=>{
  window._sgeTeacherAssignments(p).forEach(x=>{
   const turn=turns.get(x.classe+'|'+String(x.turma).toUpperCase());
   if(!turn)return;
   const key=x.classe.startsWith('EJA')?x.classe:x.classe+'|'+turn;
   if(!out[key])out[key]=new Map();
   out[key].set(String(p.id),String(p.sexo||p.genero||'').trim().toUpperCase().charAt(0));
  });
 });
 return out;
}
const TEACHER_ROWS={'7|Diurno':30,'8|Diurno':31,'9|Diurno':32,'7|Nocturno':34,'8|Nocturno':35,'9|Nocturno':36,EJA1:39,EJA2:40};
function manualCells(sheetName,teachers,today){
 const u={};
 // Entradas por transferência e ensino técnico: o SGE não tem estes dados.
 [30,31,32,34,35,36,39,40,43,44,45,47,48,49].forEach(row=>{
  u['Q'+row]='';u['R'+row]='';
  if(sheetName!=='III Trimestre'){u['AB'+row]='';u['AC'+row]='';}
 });
 if(sheetName!=='III Trimestre')Object.entries(TEACHER_ROWS).forEach(([key,row])=>{
  const list=teachers[key]?[...teachers[key].values()]:[];
  if(!list.length)return;
  u['AB'+row]=list.length;
  if(list.every(x=>x==='M'||x==='F'))u['AC'+row]=list.filter(x=>x==='F').length;
 });
 const month=['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'][today.getMonth()];
 u.A81='CATUMBELA, AOS '+today.getDate()+' DE '+month+' DE '+today.getFullYear();
 return u;
}
async function updateYearControls(zip,year){
 const utf16=text=>Array.from(text).flatMap(ch=>[ch.charCodeAt(0),0]);
 const ascii=text=>Array.from(text).map(ch=>ch.charCodeAt(0));
 if(String(year).length!==9)return;
 for(const name of Object.keys(zip.files).filter(n=>/^xl\/activeX\/.*\.bin$/.test(n))){
  const bytes=await zip.file(name).async('uint8array');
  let changed=false;
  for(const encode of [utf16,ascii]){
   const from=encode('2025/2026'),to=encode(String(year));
   for(let i=0;i+from.length<=bytes.length;i++)if(from.every((b,k)=>bytes[i+k]===b)){bytes.set(to,i);changed=true;}
  }
  if(changed)zip.file(name,bytes);
 }
}
// Valor continua "Sala" (exigido pelas fórmulas); o formato mostra "Sala N".
async function showRoomNumbers(zip,sheetXml,rooms){
 if(!rooms.size)return sheetXml;
 let styles=await zip.file('xl/styles.xml').async('string');
 const block=styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
 const xfs=block[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g);
 let nextFmt=Math.max(163,...[...styles.matchAll(/numFmtId="(\d+)"/g)].map(m=>Number(m[1])))+1;
 const made=new Map(),formats=[],added=[];
 sheetXml=sheetXml.replace(/<c r="(E\d+)"( s="(\d+)")?/g,(tag,ref,_,style)=>{
  if(!rooms.has(ref))return tag;
  const room=rooms.get(ref),key=room+'|'+(style||0);
  if(!made.has(key)){
   const id=nextFmt++;
   formats.push('<numFmt numFmtId="'+id+'" formatCode="@&quot; '+room+'&quot;"/>');
   let xf=xfs[Number(style||0)].replace(/ (numFmtId|applyNumberFormat)="[^"]*"/g,'');
   added.push(xf.replace('<xf','<xf numFmtId="'+id+'" applyNumberFormat="1"'));
   made.set(key,xfs.length+added.length-1);
  }
  return '<c r="'+ref+'" s="'+made.get(key)+'"';
 });
 styles=styles.replace(block[0],'<cellXfs count="'+(xfs.length+added.length)+'">'+block[1]+added.join('')+'</cellXfs>');
 if(/<numFmts\b/.test(styles))styles=styles.replace(/<numFmts\b[^>]*>([\s\S]*?)<\/numFmts>/,(all,body)=>{
  const list=body+formats.join('');
  return '<numFmts count="'+(list.match(/<numFmt\b/g)||[]).length+'">'+list+'</numFmts>';
 });
 else styles=styles.replace(/<fonts\b/,'<numFmts count="'+formats.length+'">'+formats.join('')+'</numFmts><fonts');
 zip.file('xl/styles.xml',styles);
 return sheetXml;
}
async function prepareTemplateArchive(zip,data){
 const workbookFile=zip.file('xl/workbook.xml'),relationshipsFile=zip.file('xl/_rels/workbook.xml.rels');
 if(!workbookFile||!relationshipsFile)throw new Error('O pacote XLSM original está incompleto.');
 const [workbookXml,relationshipsXml]=await Promise.all([workbookFile.async('string'),relationshipsFile.async('string')]);
 const dataPath=resolveWorksheetPath(workbookXml,relationshipsXml,'Dados');
 const sourcePath=resolveWorksheetPath(workbookXml,relationshipsXml,'Fonte');
 const dataFile=zip.file(dataPath),sourceFile=zip.file(sourcePath);
 if(!dataFile||!sourceFile)throw new Error('Não foi possível abrir as folhas Dados e Fonte do modelo original.');
 const teachers=await teacherCounts(data.groups);
 const workbookSheets=['Dados','I Trimestre','II Trimestre','III Trimestre','Análise','Fonte','Copiar'];
 for(const sheetName of workbookSheets){
  const sheetPath=resolveWorksheetPath(workbookXml,relationshipsXml,sheetName);
  const sheetFile=zip.file(sheetPath);
  if(!sheetFile)throw new Error('A folha '+sheetName+' não existe no modelo XLSM oficial.');
  let sheetXml=await sheetFile.async('string');
  sheetXml=clearFormulaCachedValues(sheetXml);
  if(['I Trimestre','II Trimestre','III Trimestre'].includes(sheetName))sheetXml=updateTemplateCells(sheetXml,manualCells(sheetName,teachers,new Date()));
  zip.file(sheetPath,sheetXml);
 }
 let dataXml=await zip.file(dataPath).async('string');
 let sourceXml=await zip.file(sourcePath).async('string');
 const groups=data.groups.slice().sort((a,b)=>classSort(a.classCode,b.classCode)||String(a.turma).localeCompare(String(b.turma),'pt',{numeric:true}));
 const firstRow=4,lastRow=229,capacity=lastRow-firstRow+1;
 if(groups.length>capacity)throw new Error('O modelo suporta '+capacity+' turmas, mas foram encontradas '+groups.length+'. A exportação foi cancelada para não perder dados.');
 const inputColumns=[2,3,4,5,6,7,...Array.from({length:10},(_,i)=>8+i),...Array.from({length:10},(_,i)=>24+i),...Array.from({length:10},(_,i)=>40+i)];
 const updates=Object.create(null),rooms=new Map();
 for(let row=firstRow;row<=lastRow;row++)inputColumns.forEach(col=>{updates[excelColumn(col-1)+row]='';});
 groups.forEach((group,index)=>{
  const row=firstRow+index,students=group.students||[];
  if(!ORDER.includes(String(group.classCode)))throw new Error('A classe '+String(group.classCode)+' não existe no modelo XLSM oficial.');
  const turn=templateTurn(group.classCode);
  // O modelo pede o TIPO de sala; as fórmulas de Nº de turmas só contam "Sala".
  const roomValue='Sala';
  const roomNumber=templateRoomNumber(group.classCode,group.turma);
  if(roomNumber)rooms.set('E'+row,roomNumber);
  const formation=firstGroupValue(students,['formacao','formação','formacaoCurso','formacao_curso']);
  const formationValue=/^\s*t[eé]c/i.test(formation)?'Téc. Profissional':'Formação Geral';
  const course=firstGroupValue(students,['curso','especialidade','cursoEspecialidade','curso_especialidade']);
  [templateClassLabel(group.classCode),group.turma,turn,roomValue,formationValue,course].forEach((value,i)=>{updates[excelColumn(i+1)+row]=value;});
  const cols=[8,24,40];
  [0,1,2].forEach(triIndex=>{
   const values=templatePeriodValues(group.statistics[triIndex]);
   values.forEach((value,i)=>{updates[excelColumn(cols[triIndex]-1+i)+row]=value;});
  });
 });
 dataXml=updateTemplateCells(dataXml,updates);
 dataXml=await showRoomNumbers(zip,dataXml,rooms);
 sourceXml=updateTemplateCells(sourceXml,{I1:data.year});
 zip.file(dataPath,dataXml);
 zip.file(sourcePath,sourceXml);
 await updateYearControls(zip,data.year);
 zip.file('xl/workbook.xml',enableTemplateRecalculation(workbookXml));
 return {groups:groups.length,capacity,dataPath,sourcePath};
}
async function exportExcel(data){
 if(!window.JSZip||typeof window.JSZip.loadAsync!=='function')throw new Error('Biblioteca ZIP necessária para preservar o modelo XLSM não está disponível.');
 if(!data.groups.length)throw new Error('Não existem turmas para exportar no ano lectivo activo.');
 const templateUrl='/modelo/Col%C3%A9gio%20N%C2%BA4016%20BLA%20-Ra%C3%BAl%20David%20-%20%20Matr%C3%ADcula%20e%20Aproveitamento%20-%202025-2026%20.xlsm';
 const response=await fetch(templateUrl,{cache:'no-store'});
 if(!response.ok)throw new Error('Não foi possível carregar o modelo oficial XLSM ('+response.status+').');
 const templateBuffer=await response.arrayBuffer();
 const zip=await window.JSZip.loadAsync(templateBuffer);
 const originalVbaFile=zip.file('xl/vbaProject.bin');
 if(!originalVbaFile)throw new Error('O modelo XLSM original não contém o projecto VBA. A exportação foi cancelada.');
 const originalVba=await originalVbaFile.async('uint8array');
 const prepared=await prepareTemplateArchive(zip,data);
 const output=await zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level:6}});
 const verifiedZip=await window.JSZip.loadAsync(output);
 const exportedVbaFile=verifiedZip.file('xl/vbaProject.bin');
 if(!exportedVbaFile)throw new Error('O ficheiro exportado não preservou o projecto VBA original.');
 const exportedVba=await exportedVbaFile.async('uint8array');
 if(originalVba.length!==exportedVba.length||originalVba.some((byte,index)=>byte!==exportedVba[index]))throw new Error('O projecto VBA foi alterado durante a exportação. O download foi cancelado.');
 const blob=new Blob([output],{type:'application/vnd.ms-excel.sheet.macroEnabled.12'});
 const file='matricula_aproveitamento_'+String(data.year).replace(/[^0-9A-Za-z_-]+/g,'_')+'.xlsm';
 const url=window.URL.createObjectURL(blob),anchor=document.createElement('a');
 anchor.href=url;anchor.download=file;anchor.style.display='none';
 document.body.appendChild(anchor);anchor.click();anchor.remove();
 setTimeout(()=>window.URL.revokeObjectURL(url),1000);
 if(typeof window.toast==='function')window.toast('Modelo original XLSM preenchido com '+prepared.groups+' turma(s), sem reconstruir o livro e preservando as macros.','success');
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
 window.addEventListener('sge-statistics-cache-invalidated',()=>{rosterCache=null;rosterCacheYear='';lastRenderedKey='';});
 const tbody=$('est-tbody');
 if(tbody&&window.MutationObserver){
  const mo=new MutationObserver(()=>{if($('tab-estatistica')?.classList.contains('active'))setTimeout(render,250);});
  mo.observe(tbody,{childList:true,subtree:true,characterData:true});
 }
 document.addEventListener('click',handleExport,true);
 const classFilter=$('est-cls'),turmaFilter=$('est-trm');
 if(classFilter&&classFilter.options.length)classFilter.options[0].textContent='Seleccione a classe';
 classFilter?.addEventListener('focus',()=>{
  ensureFilterOptions().catch(error=>setPersistStatus('⚠️ '+(error.message||error),false));
 },{once:true});
 if(turmaFilter&&turmaFilter.options.length)turmaFilter.options[0].textContent='Seleccione a turma';
 classFilter?.addEventListener('change',()=>{
   if(turmaFilter){turmaFilter.value='';}
   lastRenderedKey='';
   ensureFilterOptions().then(async()=>{
    if(classFilter?.value&&turmaFilter?.value&&typeof window.loadEst==='function')await window.loadEst();
    await render();
   }).catch(error=>setPersistStatus('⚠️ '+(error.message||error),false));
  });
  turmaFilter?.addEventListener('change',async()=>{
  lastRenderedKey='';
  const key='sge_stats_turma_v2|'+String(state().ano||'')+'|'+String(classFilter?.value||'')+'|'+String(turmaFilter?.value||'');
  if(typeof window.loadEst==='function')await window.loadEst();
  await render();
 });
 $('est-tri')?.addEventListener('change',()=>setTimeout(render,250));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.SGEStatistics={render,computeAll,classifyStudent,save:async()=>persist(await computeAll()),exportExcel:async()=>exportExcel(await computeAll())};
console.log('[SGE-STATS] Matrícula e aproveitamento por turma carregado.');
})();