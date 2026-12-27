/* Gestão segura do ciclo anual — análise e consolidação persistente dos resultados. */
(function(){
'use strict';
const VERSION='0.8.0-local-zip';
let installed=false, lastAnalysis=null, lastClosureId=null, lastClosureSchoolYear=null, lastClosureNextYear=null, lastClosureVersion=null, lastClosureReopenReason=null, lastClosurePreviousStatus=null, lastClosureIsTest=false, reviewStarted=false, lastClosureStatus=null, lastArchiveBlob=null, lastArchiveMeta=null, lastTransitionSummary=null, lastPendingIdentityCount=null, lastPendingTransitionCount=null;
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function nextYear(year){
 const p=String(year||'').split('/');
 if(p.length===2&&/^\d+$/.test(p[0])&&/^\d+$/.test(p[1]))return (Number(p[0])+1)+'/'+(Number(p[1])+1);
 return String(Number(year)+1);
}
function rawClient(){
 const sb=window._SB;
 return sb&&(sb._clientWrite||sb._client||(sb.db&&(sb.db._supabaseClientWrite||sb.db._supabaseClient)));
}
function assertAdmin(){
 if(!window.currentUser||window.currentUser.role!=='admin')throw new Error('Apenas o administrador pode gerir o encerramento do Ano Lectivo.');
 if(window.__SGE_OFFLINE_MODE)throw new Error('A análise de encerramento exige ligação ao Supabase. Desactive o modo offline e tente novamente.');
 const client=rawClient();
 if(!client||typeof client.from!=='function'||typeof client.rpc!=='function')throw new Error('Cliente Supabase indisponível. A análise foi cancelada.');
}
function normalizeIdentityName(value){return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleUpperCase('pt-PT').replace(/[^A-Z0-9]+/g,' ').trim().replace(/\s+/g,' ');}
function normalizeIdentityProcess(value){return String(value??'').normalize('NFKC').trim().toLocaleUpperCase('pt-PT').replace(/\s+/g,'');}
function normalizeIdentityBirthDate(value){const raw=String(value??'').trim();if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw;const m=raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);if(!m)return null;const day=Number(m[1]),month=Number(m[2]),year=Number(m[3]);const date=new Date(Date.UTC(year,month-1,day));return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0'):null;}
function hasValue(value){return value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));}
function inspectGrades(student,notesMap,year){
 const disciplines=typeof window.discs==='function'?window.discs(student):[];
 let any=false,missing=[];
 const isExam=student.classe==='9'||student.classe==='EJA2';
 for(const discipline of disciplines){
  const n=window.getN_map(notesMap,student.id,discipline,year);
  const mt=[n.mt1,n.mt2,n.mt3];
  const hasAny=[...mt,n.mac1,n.mac2,n.mac3,n.ne,n.rec].some(hasValue);
  if(hasAny)any=true;
  if(isExam){
   const mfd=window.calcMFD(n.mt1,n.mt2,n.mt3);
   if(!hasValue(mfd)&&!hasValue(n.ne)&&!hasValue(n.rec))missing.push(discipline);
  }else if(!mt.every(hasValue)){
   missing.push(discipline);
  }
 }
 return {any,missing,disciplineCount:disciplines.length};
}
function stableSnapshotValue(value){
 if(Array.isArray(value))return value.map(stableSnapshotValue);
 if(value&&typeof value==='object'){
  const result={};
  Object.keys(value).sort().forEach(key=>{result[key]=stableSnapshotValue(value[key]);});
  return result;
 }
 return value;
}
function invalidateAcademicHistoryCache(){
 const api=window.AcademicHistory;
 if(api&&typeof api.invalidateStudentHistoryCache==='function'){
  api.invalidateStudentHistoryCache();
  return;
 }
 const userId=String(window.currentUser&&window.currentUser.id||'anonymous').replace(/[^a-zA-Z0-9_-]/g,'_');
 const key=window._sgeProjectStorageKey('sge_academic_history_sync_generation')+':'+userId;
 try{
  const current=Number(localStorage.getItem(key)||'0');
  localStorage.setItem(key,String(Number.isFinite(current)?current+1:Date.now()));
 }catch(_){}
}
function directorNameFor(student){
 const classCode=String(student?.classe??'');
 const groupName=String(student?.turma??'');
 if(!classCode.trim()||!groupName.trim())return null;
 const directors=Array.isArray(window.S?.directores)?window.S.directores:[];
 const matches=directors.filter(item=>String(item?.classe??'')===classCode&&String(item?.turma??'')===groupName);
 if(matches.length!==1)return null;
 return String(matches[0]?.nome??'').trim()||null;
}
function buildSourceSnapshot(students,notes,councilDecisions){
 const byId=rows=>(rows||[]).slice().sort((a,b)=>String(a?.id||'').localeCompare(String(b?.id||'')));
 return JSON.stringify(stableSnapshotValue({
  students:byId(students),
  notes:byId(notes),
  council_decisions:Array.isArray(councilDecisions)?councilDecisions:[],
  directors:Array.isArray(window.S?.directores)?window.S.directores:[]
 }));
}
function classify(student,notesMap,year){
 const gradeCheck=inspectGrades(student,notesMap,year);
 if(!gradeCheck.any&&!student._desistidoTri)return {key:'pending',label:'Sem classificações',gradeCheck};
 if(gradeCheck.missing.length&&!student._desistidoTri)return {key:'pending',label:'Classificações incompletas',gradeCheck};
 const status=window.calcSit(student,notesMap,year);
 const finalClass=student.classe==='9'||student.classe==='EJA2';
 if((finalClass&&status==='Apto/a')||(!finalClass&&status==='Transita')){
  return {key:finalClass?'finalist':'approved',label:finalClass?'Finalista aprovado':'Aprovado — transição proposta',status,gradeCheck};
 }
 if(status==='Não Transita'||status==='Não Apto/a'||status==='Recurso'||status==='Desistido/a'){
  return {key:'review',label:status+' — revisão administrativa',status,gradeCheck};
 }
 return {key:'pending',label:'Situação por regularizar',status,gradeCheck};
}
async function analyze(yearOverride=null){
 assertAdmin();
 const year=String(yearOverride||window.S&&window.S.ano||'').trim();
 if(!year)throw new Error('O ano lectivo activo não está definido.');
 const btn=$('ayl-analyze');
 if(btn){btn.disabled=true;btn.textContent='A analisar…';}
 try{
  const [students,notes]=await Promise.all([
   window.getAlunosAnoLectivo(year),
   window.getNotasAnoLectivo(year)
  ]);
  if(!students.length)throw new Error('Não foram encontrados alunos operacionais para '+year+'. O encerramento não pode avançar.');
  if(typeof window._sgeExigirDecisoesConselhoActualizadas!=='function')throw new Error('O validador remoto das decisões do Conselho não está disponível.');
  await window._sgeExigirDecisoesConselhoActualizadas(year);
  const councilResult=await rawClient().rpc('sge_conselho_decisoes_ano',{p_ano:year});
  if(councilResult.error)throw new Error('Não foi possível obter a fotografia das decisões oficiais do Conselho: '+(councilResult.error.message||String(councilResult.error)));
  if(!Array.isArray(councilResult.data))throw new Error('O Supabase não devolveu uma fotografia válida das decisões do Conselho.');
  const sourceSnapshot=buildSourceSnapshot(students,notes,councilResult.data);
  const notesMap=window._buildNotasMap(notes);
  const rows=students.map(student=>({student,result:classify(student,notesMap,year),directorName:directorNameFor(student)}));
  const counts={total:students.length,notes:notes.length,approved:0,finalist:0,review:0,pending:0};
  const byClass={};
  rows.forEach(({student,result})=>{
   counts[result.key]=(counts[result.key]||0)+1;
   const key=student.classe||'Sem classe';
   byClass[key] ||= {total:0,approved:0,finalist:0,review:0,pending:0};
   byClass[key].total++;
   byClass[key][result.key]=(byClass[key][result.key]||0)+1;
  });
  const blockers=[];
  if(counts.pending)blockers.push(counts.pending+' aluno(s) com classificações ausentes/incompletas ou situação por regularizar');
  lastAnalysis={year,nextYear:nextYear(year),students,notes,rows,counts,byClass,blockers,councilDecisions:councilResult.data,sourceSnapshot,createdAt:new Date().toISOString()};
  renderAnalysis(lastAnalysis);
  return lastAnalysis;
 }finally{
  if(btn){btn.disabled=false;btn.textContent='Actualizar análise';}
 }
}
async function persistResults(){
 assertAdmin();
 if(reviewStarted)throw new Error('A revisão administrativa já começou. A consolidação está bloqueada para preservar as decisões e a auditoria.');
 if(!lastAnalysis)throw new Error('Execute primeiro a análise do Ano Lectivo.');
 const client=rawClient();
 const btn=$('ayl-consolidate');
 if(btn){btn.disabled=true;btn.textContent='A guardar resultados…';}
 try{
  // A análise pode ter ficado aberta enquanto as notas ou decisões eram alteradas.
  // Limpa a cache e compara novamente a fonte remota antes de congelar os resultados.
  const analyzed=lastAnalysis;
  if(typeof window._invalidarCache==='function')window._invalidarCache();
  const [freshStudents,freshNotes]=await Promise.all([
   window.getAlunosAnoLectivo(analyzed.year),
   window.getNotasAnoLectivo(analyzed.year)
  ]);
  await window._sgeExigirDecisoesConselhoActualizadas(analyzed.year);
  const freshCouncil=await client.rpc('sge_conselho_decisoes_ano',{p_ano:analyzed.year});
  if(freshCouncil.error)throw new Error('Não foi possível revalidar as decisões do Conselho antes da consolidação: '+(freshCouncil.error.message||String(freshCouncil.error)));
  if(!Array.isArray(freshCouncil.data))throw new Error('A revalidação do Conselho não devolveu uma lista válida.');
  const freshSnapshot=buildSourceSnapshot(freshStudents,freshNotes,freshCouncil.data);
  if(freshSnapshot!==analyzed.sourceSnapshot){
   await analyze(analyzed.year);
   throw new Error('As notas, os alunos ou as decisões do Conselho foram alterados depois da análise. A análise foi actualizada; reveja os novos resultados e volte a guardar a consolidação.');
  }
  const requestedTestMode=!!$('ayl-test-mode')?.checked;
  const begin=await client.rpc(requestedTestMode?'begin_academic_year_test_closure':'begin_academic_year_closure',{
   p_school_year:lastAnalysis.year,
   p_next_school_year:lastAnalysis.nextYear
  });
  if(begin.error)throw begin.error;
  const closureId=begin.data;
  if(!closureId)throw new Error('O Supabase não devolveu o identificador do encerramento.');
  lastClosureId=closureId;
  lastClosureSchoolYear=lastAnalysis.year;
  lastClosureNextYear=lastAnalysis.nextYear;
  lastClosureStatus='draft';
  lastClosureIsTest=requestedTestMode;
  const testSnapshot=await client.rpc('get_academic_year_test_state',{p_closure_id:closureId});
  if(testSnapshot.error)throw testSnapshot.error;
  lastClosureIsTest=!!testSnapshot.data?.is_test;
  renderArchiveButton();
  const results=lastAnalysis.rows.map(({student,result,directorName})=>{
   const status=result.status||'';
   const finalStatus=result.key==='approved'||result.key==='finalist'?'aprovado':
    status==='Recurso'?'recurso':
    status==='Desistido/a'?'desistente':
    result.key==='review'?'reprovado':'por_apurar';
   const gradeRows=lastAnalysis.notes.filter(n=>String(n.alunoId)===String(student.id)).sort((a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0);
   return {
    current_student_id:String(student.id),
    academic_student_id:null,
    identity_status:'pending',
    process_number:student.processo||null,
    student_name:student.nome||'',
    class_code:String(student.classe||''),
    group_name:student.turma||null,
    shift:student.periodo||null,
    foreign_language:student.lingua||null,
    final_status:finalStatus,
    is_finalist:result.key==='finalist',
    result_data:{
     director_name:directorName||null,
     calculated_status:status||null,
     classification_key:result.key,
     missing_disciplines:result.gradeCheck.missing||[],
     discipline_count:result.gradeCheck.disciplineCount||0,
     grades:gradeRows,
     process_number_normalized:normalizeIdentityProcess(student.processo||''),
     full_name_normalized:normalizeIdentityName(student.nome||''),
     birth_date:normalizeIdentityBirthDate(student.dnasc||student.dataNascimento||student.data_nascimento||null),
     sex:student.sexo||student.sex||null,
     student_snapshot:Object.fromEntries(Object.entries(student).filter(([key])=>key!=='id'))
    }
   };
  });
  const councilDecisions=freshCouncil.data;
  const saved=await client.rpc('consolidate_academic_year_results',{
   p_closure_id:closureId,
   p_school_year:lastAnalysis.year,
   p_next_school_year:lastAnalysis.nextYear,
   p_results:results,
   p_council_decisions:councilDecisions,
   p_validation_report:{
    created_at:lastAnalysis.createdAt,
    counts:lastAnalysis.counts,
    by_class:lastAnalysis.byClass,
    blockers:lastAnalysis.blockers,
    source:'official_sge_calculation'
   }
  });
  if(saved.error)throw saved.error;
  lastClosureId=closureId;
  lastClosureSchoolYear=lastAnalysis.year;
  lastClosureNextYear=lastAnalysis.nextYear;
  lastClosureStatus=saved.data?.status||'results_consolidated';
  renderArchiveButton();
  const host=$('ayl-persist-result');
  if(host)host.innerHTML='<div class="alert a-in">Resultados guardados no Supabase. Processo: <code>'+esc(closureId)+'</code>. Estado: <strong>'+esc(saved.data?.status||'registado')+'</strong>. Nenhuma matrícula foi criada.</div>';
  if(window.toast)window.toast('Resultados do Ano Lectivo guardados no Supabase.','success',5000);
  return saved.data;
 }finally{
  if(btn){btn.disabled=false;btn.textContent='Guardar consolidação no Supabase';}
 }
}

async function loadIdentityReviews(){
 const client=rawClient();
 const rows=await client.rpc('get_academic_year_identity_reviews',{p_closure_id:lastClosureId});
 if(rows.error)throw rows.error;
 const list=Array.isArray(rows.data)?rows.data:[];
 lastPendingIdentityCount=list.filter(row=>row.review_status==='pending').length;
 renderIdentityReviews(list);
 return list;
}
async function prepareIdentityReviews(){
 assertAdmin();
 if(!lastAnalysis&&!lastClosureId)throw new Error('Execute a análise ou retome um processo de encerramento existente.');
 if(!lastClosureId||lastClosureStatus==='reopened')await persistResults();
 const client=rawClient();
 const btn=$('ayl-prepare-identities');
 if(btn){btn.disabled=true;btn.textContent='A preparar correspondências…';}
 try{
  const prepared=await client.rpc('prepare_academic_year_identity_reviews',{p_closure_id:lastClosureId});
  if(prepared.error)throw prepared.error;
  reviewStarted=true;
  lastClosureStatus='reviewing';
  await loadIdentityReviews();
  renderArchiveButton();
  if(window.toast)window.toast('Revisão preparada: '+Number(prepared.data?.pending_reviews||0)+' identidade(s) pendente(s).','success',5000);
  return prepared.data;
 }finally{
  if(btn){btn.disabled=false;btn.textContent='Preparar / actualizar revisão de identidades';}
 }
}

async function searchIdentityCandidates(queryId,selectId){
 assertAdmin();
 const query=$(queryId)?.value||'';
 const process=normalizeIdentityProcess(query);
 const name=normalizeIdentityName(query);
 if(!process&&!name)throw new Error('Introduza um nome ou número de processo para pesquisar.');
 const result=await rawClient().rpc('search_academic_history_candidates',{
  p_process_normalized:process||null,p_name_normalized:name||null
 });
 if(result.error)throw result.error;
 const rows=Array.isArray(result.data)?result.data:[];
 const select=$(selectId);
 if(select){
  select.innerHTML=rows.length?rows.map(candidate=>'<option value="'+esc(candidate.id)+'">'+esc(candidate.full_name)+' · Processo '+esc(candidate.process_number||'—')+'</option>').join(''):'<option value="">Nenhuma identidade encontrada</option>';
 }
 if(window.toast)window.toast(rows.length?rows.length+' identidade(s) encontrada(s).':'Não foram encontradas identidades com esses dados.',rows.length?'success':'warning',4000);
 return rows;
}

async function resolveIdentity(reviewId,type,selectId,noteId){
 assertAdmin();
 const select=$(selectId),note=$(noteId);
 const payload={
  p_review_id:reviewId,
  p_resolution_type:type,
  p_academic_student_id:type==='link_existing'?(select?.value||null):null,
  p_decision_note:note?.value||''
 };
 const result=await rawClient().rpc('resolve_academic_year_identity',payload);
 if(result.error)throw result.error;
 await loadIdentityReviews();
 if(lastClosureStatus==='reviewing')renderArchiveButton();
 if(window.toast)window.toast(type==='create_new'?'Nova identidade histórica criada e associada.':'Identidade histórica associada.','success',5000);
}
async function approveRepeat(transitionId,noteId){
 assertAdmin();
 const result=await rawClient().rpc('approve_academic_year_repeat',{
  p_transition_id:transitionId,p_decision_reason:$(noteId)?.value||''
 });
 if(result.error)throw result.error;
 await loadTransitionReviews();
 if(lastClosureStatus==='reviewing')renderArchiveButton();
 if(window.toast)window.toast('Repetência aprovada e auditada. Ainda não foi criada matrícula.','success',5000);
}

async function rejectRepeat(transitionId,noteId){
 assertAdmin();
 const result=await rawClient().rpc('reject_academic_year_repeat',{
  p_transition_id:transitionId,p_decision_reason:$(noteId)?.value||''
 });
 if(result.error)throw result.error;
 await loadTransitionReviews();
 if(lastClosureStatus==='reviewing')renderArchiveButton();
 if(window.toast)window.toast('Decisão de não autorizar repetência registada e auditada. Não será criada matrícula no ano seguinte.','success',6000);
}

async function resumeCurrentClosure(){
 assertAdmin();
 const year=String(window.S&&window.S.ano||'').trim();
 let result=await rawClient().from('academic_year_closures')
  .select('id,status,school_year,next_school_year,closure_version,previous_version_id,reopen_reason')
  .eq('school_year',year)
  .in('status',['draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened','reopened','rolled_back'])
  .order('closure_version',{ascending:false})
  .limit(1)
  .maybeSingle();
 if(result.error)throw result.error;
 if(!result.data){
  result=await rawClient().from('academic_year_closures')
   .select('id,status,school_year,next_school_year,closure_version,previous_version_id,reopen_reason')
   .eq('next_school_year',year).in('status',['draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened','reopened','rolled_back'])
   .order('closure_version',{ascending:false}).limit(1).maybeSingle();
  if(result.error)throw result.error;
 }
 if(!result.data){
  if(window.toast)window.toast('Não existe um processo de encerramento em curso, reaberto ou aberto para '+year+'.','warning',5000);
  return null;
 }
 lastClosureId=result.data.id;
 lastClosureSchoolYear=result.data.school_year;
 lastClosureNextYear=result.data.next_school_year;
 lastClosureVersion=result.data.closure_version;
 lastClosureReopenReason=result.data.reopen_reason||null;
 lastClosurePreviousStatus=null;
 if(result.data.previous_version_id){
  const previous=await rawClient().from('academic_year_closures').select('status').eq('id',result.data.previous_version_id).maybeSingle();
  if(previous.error)throw previous.error;
  lastClosurePreviousStatus=previous.data?.status||null;
 }
 reviewStarted=result.data.status==='reviewing'||result.data.status==='transition_ready';
 lastClosureStatus=result.data.status;
 const testSnapshot=await rawClient().rpc('get_academic_year_test_state',{p_closure_id:lastClosureId});
 if(testSnapshot.error)throw testSnapshot.error;
 lastClosureIsTest=!!testSnapshot.data?.is_test;
 lastArchiveMeta=null;lastArchiveBlob=null;lastTransitionSummary=null;lastPendingIdentityCount=null;lastPendingTransitionCount=null;
 if(result.data.status==='archived'||result.data.status==='transition_ready'||result.data.status==='opened'||result.data.status==='rolled_back'){
  const archive=await rawClient().from('academic_year_archives').select('*').eq('closure_id',lastClosureId).eq('archive_status','verified').maybeSingle();
  if(archive.error)throw archive.error;
  if(!archive.data&&result.data.status!=='rolled_back')throw new Error('O processo está arquivado, mas os metadados do arquivo não foram encontrados.');
  lastArchiveMeta=archive.data||null;lastArchiveBlob=null;
  if(result.data.status==='transition_ready'||result.data.status==='opened'){
   const materialized=await rawClient().rpc('execute_academic_year_transition',{p_closure_id:lastClosureId});
   if(materialized.error)throw materialized.error;
   lastTransitionSummary=materialized.data;
    invalidateAcademicHistoryCache();
  }
  renderArchiveButton();
 }
 if(result.data.status==='reviewing'||result.data.status==='transition_ready'){
  await loadIdentityReviews();
  await loadTransitionReviews();
  renderArchiveButton();
 }else if(lastClosureIsTest&&['draft','validating','blocked'].includes(result.data.status)){
  renderArchiveButton();
 }else if(result.data.status==='blocked'||result.data.status==='results_consolidated'){
  await prepareIdentityReviews();
  await loadTransitionReviews();
  renderArchiveButton();
 }else if(['draft','validating','reopened','rolled_back'].includes(result.data.status)){
  renderArchiveButton();
 }
 if(window.toast)window.toast('Processo '+result.data.closure_version+' de '+result.data.school_year+' retomado. Estado: '+result.data.status+'.','success',5000);
 return result.data;
}


async function fetchAllRows(client,table,filter,orderColumn){
 const pageSize=1000,rows=[];
 let expected=null;
 for(let offset=0;;offset+=pageSize){
  let query=client.from(table).select('*',{count:'exact'}).order(orderColumn||'id',{ascending:true});
  if(filter)query=filter(query);
  const result=await query.range(offset,offset+pageSize-1);
  if(result.error)throw new Error('Falha ao exportar '+table+': '+(result.error.message||String(result.error)));
  if(expected===null&&Number.isFinite(result.count))expected=result.count;
  const page=Array.isArray(result.data)?result.data:[];
  rows.push(...page);
  if(page.length<pageSize)break;
 }
 if(expected!==null&&rows.length!==expected)throw new Error('Exportação incompleta de '+table+': '+rows.length+' de '+expected+' registos.');
 return rows;
}
async function fetchRowsByIds(client,table,column,ids){
 const unique=Array.from(new Set((ids||[]).filter(value=>value!==null&&value!==undefined&&String(value)!=='' ).map(String)));
 const rows=[];
 for(let i=0;i<unique.length;i+=100){
  const chunk=unique.slice(i,i+100);
  rows.push(...await fetchAllRows(client,table,q=>q.in(column,chunk)));
 }
 return rows;
}
async function sha256Hex(value){
 if(!window.crypto||!window.crypto.subtle)throw new Error('O navegador não permite verificar SHA-256. Utilize HTTPS numa versão actualizada do Chrome/Edge.');
 const buffer=value instanceof Blob?await value.arrayBuffer():new TextEncoder().encode(String(value)).buffer;
 const digest=await window.crypto.subtle.digest('SHA-256',buffer);
 return Array.from(new Uint8Array(digest)).map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
function renderArchiveButton(){
 const host=$('ayl-archive-action');if(!host)return;
 if(lastClosureIsTest&&['draft','validating','blocked'].includes(lastClosureStatus)){
  host.innerHTML='<div class="alert a-w">Teste reversível activo, ainda sem conclusão. Pode cancelar e restaurar o estado anterior.</div><button class="btn btn-s" id="ayl-rollback-test">Cancelar e reverter teste</button><div id="ayl-rollback-status" class="muted" style="font-size:12px;margin-top:7px"></div>';
  $('ayl-rollback-test')?.addEventListener('click',()=>rollbackYearTest().catch(error=>{
   const status=$('ayl-rollback-status');if(status)status.textContent='Reversão não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  return;
 }
 if(lastClosureStatus==='reopened'&&lastClosureId){
  host.innerHTML='<div class="alert a-in">Encerramento reaberto · versão '+Number(lastClosureVersion||0)+' · Ano '+esc(lastClosureSchoolYear||'')+'. Motivo: '+esc(lastClosureReopenReason||'—')+'. A reanálise será feita sobre o ano de origem, sem alterar o ano activo do sistema.</div><button class="btn btn-p" id="ayl-reanalyze-reopened">Reanalisar '+esc(lastClosureSchoolYear||'Ano Lectivo')+'</button><div id="ayl-reopen-analysis-status" class="muted" style="font-size:12px;margin-top:7px"></div>';
  $('ayl-reanalyze-reopened')?.addEventListener('click',()=>analyze(lastClosureSchoolYear).catch(error=>{
   const status=$('ayl-reopen-analysis-status');if(status)status.textContent='Análise não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  return;
 }
 if(lastClosureStatus==='rolled_back'){
  host.innerHTML='<div class="alert a-in">A execução experimental foi revertida. Os dados operacionais e a configuração anterior foram restaurados; o ZIP do teste e a auditoria foram preservados.'+(lastArchiveMeta?' O arquivo está identificado como cópia experimental, não como arquivo final do ano.':'')+'</div>'+(lastArchiveMeta&&(lastArchiveMeta.storage_path||lastArchiveBlob)?'<button class="btn btn-s" id="ayl-download-archive">Descarregar ZIP experimental preservado</button>':'<div class="muted" style="font-size:12px">O ZIP experimental permanece no dispositivo onde foi descarregado.</div>');
  $('ayl-download-archive')?.addEventListener('click',()=>downloadArchiveCopy().catch(error=>window.toast?.(error.message||String(error),'error',7000)));
  return;
 }
 if(lastClosureStatus==='reviewing'&&reviewStarted){
  const pendingIdentities=lastPendingIdentityCount===null?'—':lastPendingIdentityCount;
  const pendingTransitions=lastPendingTransitionCount===null?'—':lastPendingTransitionCount;
  const ready=lastPendingIdentityCount===0&&lastPendingTransitionCount===0;
  host.innerHTML=(lastClosureIsTest?'<div class="alert a-w">Modo de teste reversível activo. Os registos de alunos, ligações, matrículas históricas, classificações históricas e cfg/main dos dois anos estão protegidos contra alterações paralelas. Conclua o teste e reverta-o antes de voltar a editar esses dados.</div>':'')+'<div class="alert a-in">Revisão persistida · Identidades pendentes: <strong>'+pendingIdentities+'</strong> · Decisões administrativas pendentes: <strong>'+pendingTransitions+'</strong>.</div><button class="btn btn-p" id="ayl-execute-transition" '+(ready?'':'disabled')+'>Materializar Histórico Escolar e matrículas de '+esc(nextYearFromArchive())+'</button><div id="ayl-transition-status" class="muted" style="font-size:12px;margin-top:7px">'+(ready?'Todas as revisões estão resolvidas. A operação grava as classificações oficiais e cria os registos operacionais autorizados; ainda não abre o novo ano.':'A materialização só fica disponível quando as duas contagens forem zero.')+'</div>'+(lastClosureIsTest?'<button class="btn btn-s" id="ayl-rollback-test" style="margin-top:8px">Cancelar e reverter teste</button><div id="ayl-rollback-status" class="muted" style="font-size:12px;margin-top:7px">Pode cancelar antes da materialização; as identidades e ligações criadas pelo teste serão removidas.</div>':'');
  $('ayl-execute-transition')?.addEventListener('click',()=>executeYearTransition().catch(error=>{
   const status=$('ayl-transition-status');if(status)status.textContent='Materialização não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  return;
 }
 if(lastClosureStatus==='transition_ready'&&lastTransitionSummary){
  const summary=lastTransitionSummary;
  host.innerHTML='<div class="alert a-ok">Histórico Escolar e matrículas materializados · Matrículas históricas: '+Number(summary.current_year_enrollments||0)+' · Novas matrículas: '+Number(summary.next_year_students||0)+' · Finalistas sem nova matrícula: '+Number(summary.finalists_without_next_enrollment||0)+'.</div><div style="margin-top:12px"><button class="btn btn-p" id="ayl-create-archive">📦 Criar e verificar arquivo integral final</button><div id="ayl-archive-status" class="muted" style="font-size:12px;margin-top:7px">O arquivo incluirá também as matrículas históricas e os novos registos operacionais já materializados.</div>'+(lastClosureIsTest?'':'<button class="btn btn-s" id="ayl-reopen-transition" style="margin-top:8px">Reabrir para corrigir</button><div id="ayl-reopen-transition-status" class="muted" style="font-size:12px;margin-top:7px">Cria uma nova versão auditada sem alterar a versão materializada.</div>')+(lastClosureIsTest?'<button class="btn btn-s" id="ayl-rollback-test" style="margin-top:8px">Reverter execução experimental</button><div id="ayl-rollback-status" class="muted" style="font-size:12px;margin-top:7px">Restaura os dados anteriores apenas se não existirem alterações posteriores.</div>':'')+'</div>'
  $('ayl-create-archive')?.addEventListener('click',()=>archiveCurrentClosure().catch(error=>{
   const status=$('ayl-archive-status');if(status)status.textContent='Arquivo não concluído: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  $('ayl-reopen-transition')?.addEventListener('click',()=>reopenCurrentClosure().catch(error=>{
   const status=$('ayl-reopen-transition-status');if(status)status.textContent='Reabertura não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  $('ayl-rollback-test')?.addEventListener('click',()=>rollbackYearTest().catch(error=>{
   const status=$('ayl-rollback-status');if(status)status.textContent='Reversão não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  return;
 }
 if((lastClosureStatus==='archived'||lastClosureStatus==='opened')&&lastArchiveMeta){
  const summary=lastTransitionSummary||{};
  const summaryText='Matrículas históricas: '+Number(summary.current_year_enrollments||0)+' · Novas matrículas: '+Number(summary.next_year_students||0)+' · Finalistas sem nova matrícula: '+Number(summary.finalists_without_next_enrollment||0)+'.';
  host.innerHTML='<div class="alert a-in">Arquivo integral final ZIP local · SHA-256: <code>'+esc(lastArchiveMeta.sha256)+'</code></div>'+
   (lastArchiveMeta.storage_path||lastArchiveBlob?'<button class="btn btn-s" id="ayl-download-archive">Descarregar cópia ZIP verificada</button>':'<div class="muted" style="font-size:12px;margin-top:7px">O ZIP permanece no dispositivo onde foi descarregado. Para o validar ou restaurar, seleccione-o na lista de arquivos anuais.</div>')+
   (lastClosureStatus==='archived'
    ? '<div class="alert a-ok" style="margin-top:12px">Transição e arquivo concluídos · '+summaryText+'</div><div style="margin-top:12px"><button class="btn btn-p" id="ayl-open-next-year">'+(lastClosurePreviousStatus==='opened'?'Concluir reconciliação de ':'Abrir Ano Lectivo ')+esc(nextYearFromArchive())+'</button><div id="ayl-open-year-status" class="muted" style="font-size:12px;margin-top:7px">'+(lastClosurePreviousStatus==='opened'?'A configuração do ano activo será preservada; apenas se concluirá a reconciliação auditada.':'A abertura altera apenas o ano activo nas definições, depois de validar as matrículas.')+'</div></div>'
    : '<div class="alert a-ok" style="margin-top:12px">Ano Lectivo '+esc(nextYearFromArchive())+' aberto · '+summaryText+'</div>')+
   '<div style="margin-top:12px">'+(lastClosureIsTest?'':'<button class="btn btn-s" id="ayl-reopen-closure">Reabrir encerramento com motivo</button><div id="ayl-reopen-status" class="muted" style="font-size:12px;margin-top:7px">Será criada uma nova versão; a versão arquivada não será alterada.</div>')+(lastClosureIsTest?'<button class="btn btn-s" id="ayl-rollback-test" style="margin-top:8px">Reverter execução experimental</button><div id="ayl-rollback-status" class="muted" style="font-size:12px;margin-top:7px">Restaura os dados anteriores apenas se não existirem alterações posteriores.</div>':'')+'</div>';
  $('ayl-download-archive')?.addEventListener('click',()=>downloadArchiveCopy().catch(error=>window.toast?.(error.message||String(error),'error',7000)));
  $('ayl-open-next-year')?.addEventListener('click',()=>openNextAcademicYear().catch(error=>{
   const status=$('ayl-open-year-status');if(status)status.textContent='Abertura não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  $('ayl-reopen-closure')?.addEventListener('click',()=>reopenCurrentClosure().catch(error=>{
   const status=$('ayl-reopen-status');if(status)status.textContent='Reabertura não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  $('ayl-rollback-test')?.addEventListener('click',()=>rollbackYearTest().catch(error=>{
   const status=$('ayl-rollback-status');if(status)status.textContent='Reversão não concluída: '+(error.message||String(error));
   window.toast?.(error.message||String(error),'error',8000);
  }));
  return;
 }
 host.innerHTML='';
}
function nextYearFromArchive(){
 return lastClosureNextYear||lastAnalysis?.nextYear||nextYear(window.S&&window.S.ano||'')||'o próximo Ano Lectivo';
}
async function rollbackYearTest(){
 assertAdmin();
 if(!lastClosureId||!lastClosureIsTest||!['draft','validating','blocked','results_consolidated','reviewing','transition_ready','archived','opened'].includes(lastClosureStatus)){
  throw new Error('A reversão só está disponível depois da materialização do Histórico Escolar.');
 }
 const reason=window.prompt('Justifique a reversão desta execução experimental (mínimo 10 caracteres).');
 if(reason===null)return null;
 if(String(reason).trim().length<10)throw new Error('A justificação deve ter pelo menos 10 caracteres.');
 const confirmText='ATENÇÃO: restaurar o estado anterior ao encerramento de '+lastClosureSchoolYear+'? A operação só avança se os dados actuais coincidirem com a fotografia final. O arquivo ZIP e a auditoria serão preservados.';
 if(!window.confirm(confirmText))return null;
 const button=$('ayl-rollback-test');
 const label=button?.textContent||'Reverter execução experimental';
 if(button){button.disabled=true;button.textContent='A validar e restaurar…';}
 try{
  const result=await rawClient().rpc('rollback_academic_year_test',{
   p_closure_id:lastClosureId,p_reason:String(reason).trim()
  });
  if(result.error)throw result.error;
  if(result.data?.status==='blocked'){
   throw new Error(result.data.message||'A reversão foi bloqueada por alterações posteriores. Nenhum dado foi eliminado.');
  }
  if(result.data?.status!=='rolled_back')throw new Error('O Supabase não confirmou a restauração integral.');
  lastClosureStatus='rolled_back';
  lastClosureIsTest=true;
  reviewStarted=false;
  lastArchiveBlob=null;
  // Recarrega a configuração central já restaurada e actualiza a cache deste dispositivo.
  const cfg=await rawClient().from('cfg').select('data').eq('id','main').maybeSingle();
  if(cfg.error)throw cfg.error;
  const cfgData=cfg.data?.data;
  if(cfgData?.v&&typeof cfgData.v==='object'&&window.S)Object.assign(window.S,cfgData.v);
  if(typeof window.dbPut==='function'&&window.S){
   const oldSuppress=window.__SGE_SUPPRESS_AUTO_SYNC;
   window.__SGE_SUPPRESS_AUTO_SYNC=true;
   try{await window.dbPut('cfg',{k:'main',v:window.S,_updatedAt:cfgData?._updatedAt||Date.now(),_syncPending:false});}
   finally{window.__SGE_SUPPRESS_AUTO_SYNC=oldSuppress||false;}
  }
  window._invalidarCache?.('alunos');
  window._invalidarCache?.('notas');
  window.applySettings?.();
  window._iniciarListenerNotasTempoReal?.();
  if(window.loadDash)await window.loadDash();
  renderArchiveButton();
  window.toast?.('Execução experimental revertida. Estado anterior restaurado; arquivo e auditoria preservados.','success',8000);
  return result.data;
 }finally{
  if(button){button.disabled=false;button.textContent=label;}
 }
}
async function reopenCurrentClosure(){
 assertAdmin();
 if(!lastClosureId||lastClosureIsTest||!['transition_ready','archived','opened'].includes(lastClosureStatus))throw new Error(lastClosureIsTest?'Reverta primeiro a execução experimental; não é permitido substituí-la por uma nova versão.':'Só é possível reabrir um encerramento arquivado ou aberto.');
 const reason=window.prompt('Indique o motivo da reabertura administrativa (mínimo 10 caracteres).');
 if(reason===null)return null;
 if(String(reason).trim().length<10)throw new Error('O motivo da reabertura deve ter pelo menos 10 caracteres.');
 if(!window.confirm('Criar uma nova versão do encerramento de '+lastClosureSchoolYear+'? A versão e todos os registos anteriores serão preservados.'))return null;
 const button=$('ayl-reopen-closure')||$('ayl-reopen-transition');
 const buttonLabel=button?.textContent||'Reabrir encerramento com motivo';
 if(button){button.disabled=true;button.textContent='A reabrir…';}
 try{
  const result=await rawClient().rpc('reopen_academic_year_closure',{p_closure_id:lastClosureId,p_reason:String(reason).trim()});
  if(result.error)throw result.error;
  lastClosureId=result.data.closure_id;
  lastClosureSchoolYear=result.data.school_year;
  lastClosureNextYear=result.data.next_school_year;
  lastClosureVersion=result.data.closure_version;
  lastClosureReopenReason=String(reason).trim();
  lastClosurePreviousStatus=result.data.previous_status;
  lastClosureIsTest=false;
  lastClosureStatus='reopened';
  reviewStarted=false;lastArchiveMeta=null;lastArchiveBlob=null;lastTransitionSummary=null;lastPendingIdentityCount=null;lastPendingTransitionCount=null;lastAnalysis=null;
  renderArchiveButton();
  if(window.toast)window.toast('Nova versão de encerramento criada. A reanalisar '+lastClosureSchoolYear+'.','success',6000);
  await analyze(lastClosureSchoolYear);
  return result.data;
 }finally{
  if(button){button.disabled=false;button.textContent=buttonLabel;}
 }
}
async function openNextAcademicYear(){
 assertAdmin();
 if(!lastClosureId||lastClosureStatus!=='archived'||!lastArchiveMeta)throw new Error('O arquivo final tem de estar verificado antes da abertura do novo ano.');
 const target=nextYearFromArchive();
 const reconciliation=lastClosurePreviousStatus==='opened';
 const confirmText=reconciliation?'Confirmar a reconciliação do encerramento de '+lastClosureSchoolYear+'? O Ano Lectivo '+target+' já está activo e não será alterado.':'Confirmar a abertura do Ano Lectivo '+target+'? O ano activo do sistema será alterado, sem eliminar os registos do ano anterior.';
 if(!window.confirm(confirmText))return null;
 const button=$('ayl-open-next-year'),status=$('ayl-open-year-status');
 if(button){button.disabled=true;button.textContent='A abrir Ano Lectivo…';}
 if(status)status.textContent='A validar as matrículas e a actualizar a configuração central…';
 try{
  const opened=await rawClient().rpc('open_academic_year',{p_closure_id:lastClosureId});
  if(opened.error)throw opened.error;
  lastClosureStatus='opened';
  lastTransitionSummary={...(lastTransitionSummary||{}),...(opened.data||{})};
  let localRefreshError=null;
  try{
   if(window.S&&typeof window.S==='object'){
    let cfgData=null;
    try{
     const cfg=await rawClient().from('cfg').select('data').eq('id','main').maybeSingle();
     if(cfg.error)throw cfg.error;
     cfgData=cfg.data?.data;
    }catch(error){
     console.warn('[Ano Lectivo] O ano foi aberto no Supabase, mas não foi possível reler cfg/main:',error);
     localRefreshError=error;
    }
    if(cfgData&&cfgData.v&&typeof cfgData.v==='object')Object.assign(window.S,cfgData.v);
    else window.S.ano=target;
    if(typeof window.dbPut==='function'){
     const oldSuppress=window.__SGE_SUPPRESS_AUTO_SYNC;
     window.__SGE_SUPPRESS_AUTO_SYNC=true;
     try{await window.dbPut('cfg',{k:'main',v:window.S,_updatedAt:cfgData?._updatedAt||Date.now(),_syncPending:false});}
     catch(cacheError){localRefreshError=cacheError;console.warn('[Ano Lectivo] A cache local não foi actualizada:',cacheError);}
     finally{window.__SGE_SUPPRESS_AUTO_SYNC=oldSuppress||false;}
    }
   }
   window._invalidarCache?.('alunos');
   window._invalidarCache?.('notas');
   window.applySettings?.();
   window._iniciarListenerNotasTempoReal?.();
   if(window.loadDash)await window.loadDash();
   const activeTab=document.querySelector('.tab-pane.active')?.id||'';
   if(activeTab==='tab-alunos'&&window.loadAlunos)await window.loadAlunos();
   if(activeTab==='tab-minipautas'&&window.loadMP)await window.loadMP();
   if(activeTab==='tab-pautastrim'&&window.loadPT)await window.loadPT();
   if(activeTab==='tab-pautageral'&&window.loadPG)await window.loadPG();
  }catch(refreshError){
   localRefreshError=refreshError;
   if(window.S&&typeof window.S==='object')window.S.ano=target;
   console.warn('[Ano Lectivo] O ano foi aberto no Supabase, mas a interface precisa de actualização:',refreshError);
  }
  renderArchiveButton();
  if(localRefreshError)window.toast?.('Encerramento reconciliado no Supabase. Recarregue a aplicação para concluir a actualização deste dispositivo.','warning',9000);
  else if(window.toast)window.toast(reconciliation?'Reabertura reconciliada e auditada. O Ano Lectivo activo foi preservado.':'Ano Lectivo '+target+' aberto e sincronizado com o Supabase.','success',7000);
  return opened.data;
 }finally{
  if(button){button.disabled=false;button.textContent='Abrir Ano Lectivo '+target;}
 }
}
async function executeYearTransition(){
 assertAdmin();
 if(!lastClosureId||lastClosureStatus!=='reviewing')throw new Error('A revisão administrativa tem de estar concluída antes de executar a transição.');
 const target=nextYearFromArchive();
 if(!window.confirm('Confirmar a criação do Histórico Escolar de '+(window.S?.ano||'')+' e das matrículas autorizadas para '+target+'? Esta operação preserva os registos do ano anterior e cria novos identificadores operacionais.'))return null;
 const button=$('ayl-execute-transition'),status=$('ayl-transition-status');
 if(button){button.disabled=true;button.textContent='A criar matrículas e Histórico Escolar…';}
 if(status)status.textContent='A validar identidades, resultados e currículos; a operação é transaccional…';
 try{
  const result=await rawClient().rpc('execute_academic_year_transition',{p_closure_id:lastClosureId});
  if(result.error)throw result.error;
  lastTransitionSummary=result.data||{};
  invalidateAcademicHistoryCache();
  lastClosureStatus='transition_ready';
  reviewStarted=true;
  renderArchiveButton();
  if(window.toast)window.toast('Histórico Escolar e matrículas do novo ano criados. Finalistas não receberam nova matrícula.','success',7000);
  return result.data;
 }finally{
  if(button){button.disabled=false;button.textContent='Criar Histórico Escolar e matrículas de '+target;}
 }
}
function downloadLocalZip(blob,fileName){
 if(!blob||!blob.size)throw new Error('O ZIP local está vazio.');
 const url=URL.createObjectURL(blob),anchor=document.createElement('a');
 anchor.href=url;anchor.download=fileName||'backup-sge.zip';anchor.style.display='none';
 document.body.appendChild(anchor);anchor.click();anchor.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function downloadArchiveCopy(){
 if(!lastArchiveMeta)throw new Error('Metadados do arquivo não estão disponíveis.');
 return downloadArchiveByMeta(lastArchiveMeta,true);
}
async function downloadArchiveByMeta(meta,cache=false,localBlob=null){
 if(localBlob){downloadLocalZip(localBlob,meta?.file_name);return;}
 if(!meta||!meta.storage_path||!meta.sha256)throw new Error('Este arquivo é local. Seleccione o respectivo ZIP no dispositivo.');
 let blob=cache?lastArchiveBlob:null;
 if(!blob){
  const result=await rawClient().storage.from('academic-year-archives').download(meta.storage_path);
  if(result.error)throw result.error;
  blob=result.data;
  if(await sha256Hex(blob)!==meta.sha256||blob.size!==Number(meta.file_size_bytes))throw new Error('A cópia descarregada não passou na verificação de integridade.');
  if(cache)lastArchiveBlob=blob;
 }
 downloadLocalZip(blob,meta.file_name);
}
async function inspectArchiveByMeta(meta,localBlob=null){
 assertAdmin();
 if(!window.JSZip)throw new Error('A biblioteca de leitura ZIP não está disponível.');
 if(!meta)throw new Error('Metadados do arquivo não estão disponíveis.');
 let blob=localBlob;
 if(!blob){
  if(!meta.storage_path)throw new Error('Seleccione o ZIP local deste arquivo.');
  const downloaded=await rawClient().storage.from('academic-year-archives').download(meta.storage_path);
  if(downloaded.error)throw downloaded.error;
  blob=downloaded.data;
 }
 if(meta.file_size_bytes&&blob.size!==Number(meta.file_size_bytes))throw new Error('O ZIP não corresponde ao tamanho registado.');
 const digest=await sha256Hex(blob);
 if(meta.sha256&&digest!==meta.sha256)throw new Error('O ZIP não passou na verificação SHA-256.');
 const zip=await window.JSZip.loadAsync(blob,{checkCRC32:true});
 const manifestFile=zip.file('manifest.json');
 if(!manifestFile)throw new Error('O ZIP não contém manifest.json.');
 const manifest=JSON.parse(await manifestFile.async('string'));
 if(manifest.schema_version!=='1.1.0'||(meta.closure_id&&manifest.closure_id!==meta.closure_id)||!manifest.school_year||!Array.isArray(manifest.files))throw new Error('Manifesto incompatível ou não correspondente ao registo do arquivo.');
 const verified=[];
 for(const entry of manifest.files){
  if(!entry||typeof entry.path!=='string'||!/^[0-9a-f]{64}$/.test(String(entry.sha256||'')))throw new Error('O manifesto contém uma entrada inválida.');
  const file=zip.file(entry.path);if(!file)throw new Error('Ficheiro em falta no ZIP: '+entry.path);
  const bytes=await file.async('uint8array');
  if(bytes.byteLength!==Number(entry.size_bytes)||await sha256Hex(new Blob([bytes]))!==entry.sha256)throw new Error('Falha de integridade no ficheiro: '+entry.path);
  if(entry.path.endsWith('.json')){
   const parsed=JSON.parse(new TextDecoder().decode(bytes));
   if(!Array.isArray(parsed)||!Number.isInteger(Number(entry.records))||parsed.length!==Number(entry.records))
    throw new Error('Estrutura ou contagem de registos inválida no ficheiro: '+entry.path);
  }
  verified.push({path:entry.path,records:Number(entry.records)||0});
 }
 const required=[
  'operacional/alunos.json','operacional/notas.json','operacional/medias-certificados.json',
  'operacional/estatisticas-escolares.json','operacional/ano-operacional.json','transicao/alunos-novo-ano.json',
  'escola/definicoes-escola.json','escola/configuracoes-ano.json','escola/configuracao-global.json',
  'docentes/quadro-docente.json','docentes/permissoes-docentes.json','comunicacao/comunicados.json',
  'comunicacao/chat-comunicados.json','historico/identidades.json','historico/ligacoes-ano-corrente.json',
  'historico/ligacoes-todos-os-anos.json','historico/matriculas-todas-as-classes-e-anos.json',
  'historico/classificacoes.json','historico/curriculos.json','historico/disciplinas-curriculares.json',
  'historico/importacoes.json','historico/linhas-importadas.json','historico/auditoria-importacoes.json',
  'historico/linhas-importadas-arquivadas.json','operacional/lotes-importacao-ano.json',
  'operacional/revisoes-importacao-ano.json','operacional/lotes-reconciliacao-turmas.json',
  'operacional/itens-reconciliacao-turmas.json','operacional/revisoes-reconciliacao-turmas.json',
  'encerramento/fotografia-teste.json','auditoria/historico-legado-relacionado.json',
  'encerramento/processo.json','encerramento/resultados.json','encerramento/decisoes-conselho.json',
  'encerramento/revisoes-identidade.json','encerramento/transicoes.json','encerramento/auditoria.json',
  'LEIA-ME.txt'
 ];
 const actualPaths=verified.map(item=>item.path),missing=required.filter(path=>!actualPaths.includes(path));
 const unexpected=actualPaths.filter(path=>!required.includes(path));
 if(missing.length||unexpected.length||actualPaths.length!==required.length||new Set(actualPaths).size!==actualPaths.length)
  throw new Error('Arquivo incompleto ou com ficheiros inesperados. Em falta: '+missing.join(', ')+'; inesperados/duplicados: '+unexpected.join(', '));
 return {manifest,verified,zip,blob,sha256:digest};
}

const RESTORE_SNAPSHOT_TABLES=[
 ['operacional/alunos.json','alunos','id'],['operacional/notas.json','notas','id'],['operacional/medias-certificados.json','certificado_medias_ciclo','aluno_id'],
 ['operacional/estatisticas-escolares.json','estatisticas_escolares','id'],['operacional/ano-operacional.json','operational_academic_years','school_year'],
 ['escola/definicoes-escola.json','school_settings','id'],['escola/configuracoes-ano.json','cfg','id'],['escola/configuracao-global.json','config','id'],
 ['docentes/quadro-docente.json','teachers','id'],['docentes/permissoes-docentes.json','teacher_permissions','id'],
 ['comunicacao/comunicados.json','comunicados_store','id'],['comunicacao/chat-comunicados.json','chat_comunicados','id'],
 ['historico/identidades.json','academic_history_students','id'],['historico/ligacoes-todos-os-anos.json','academic_history_student_links','id'],
 ['historico/matriculas-todas-as-classes-e-anos.json','academic_history_enrollments','id'],['historico/classificacoes.json','academic_history_grades','id'],
 ['historico/curriculos.json','academic_history_curricula','id'],['historico/disciplinas-curriculares.json','academic_history_curriculum_disciplines','id'],
 ['historico/importacoes.json','academic_history_imports','id'],['historico/linhas-importadas.json','academic_history_import_rows','id'],
 ['historico/auditoria-importacoes.json','academic_history_audit_log','id'],['historico/linhas-importadas-arquivadas.json','academic_history_import_row_archive','id'],
 ['operacional/lotes-importacao-ano.json','operational_year_import_batches','batch_id'],['operacional/revisoes-importacao-ano.json','operational_year_import_pending_reviews','review_id'],
 ['operacional/lotes-reconciliacao-turmas.json','operational_year_roster_reconcile_batches','batch_id'],['operacional/itens-reconciliacao-turmas.json','operational_year_roster_reconcile_items','id'],
 ['operacional/revisoes-reconciliacao-turmas.json','operational_year_roster_reconcile_pending_reviews','review_id'],
 ['encerramento/fotografia-teste.json','academic_year_test_snapshots','closure_id'],['auditoria/historico-legado-relacionado.json','historico','id'],
 ['encerramento/processo.json','academic_year_closures','id'],['encerramento/resultados.json','academic_year_results','id'],
 ['encerramento/revisoes-identidade.json','academic_year_identity_reviews','id'],['encerramento/transicoes.json','academic_year_transitions','id'],
 ['encerramento/auditoria.json','academic_year_audit_log','id']
];
async function createPreventiveRestoreBackup(meta,report){
 const client=rawClient(),zip=new JSZip(),files=[];
 report('A criar uma cópia preventiva integral do estado actual…');
 for(const [path,table,orderColumn] of RESTORE_SNAPSHOT_TABLES){
  const rows=await fetchAllRows(client,table,null,orderColumn),content=JSON.stringify(rows),bytes=new TextEncoder().encode(content);
  files.push({path,sha256:await sha256Hex(content),size_bytes:bytes.byteLength,records:rows.length});zip.file(path,content);
 }
 const manifest={schema_version:'1.1.0',kind:'pre_restore_snapshot',source_archive_id:meta.id,closure_id:meta.closure_id,
  school_year:meta.manifest?.school_year||'',generated_at:new Date().toISOString(),generator:'SGE Academic Year Lifecycle '+VERSION,
  files,security_exclusions:['auth.users','profiles','users','palavras-passe','tokens e sessões de autenticação']};
 zip.file('manifest.json',JSON.stringify(manifest,null,2));
 const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
 if(!blob.size||blob.size>104857600)throw new Error('A salvaguarda preventiva excede o limite de 100 MB. Nenhum dado foi alterado.');
 const digest=await sha256Hex(blob),file_name='salvaguarda-pre-restauro-'+String(meta.manifest?.school_year||'ano').replace(/[^A-Za-z0-9_-]+/g,'-')+'.zip';
 report('A verificar CRC, SHA-256 e os 34 conjuntos da salvaguarda…');
 await inspectPreventiveSnapshot({backup_manifest:manifest,backup_file_size_bytes:blob.size,backup_sha256:digest,closure_id:meta.closure_id},blob);
 downloadLocalZip(blob,file_name);
 report('Salvaguarda preventiva ZIP descarregada localmente e verificada por SHA-256.');
 return {blob,sha256:digest,size:blob.size,manifest,file_name};
}
async function restoreArchiveByMeta(meta,button,file=null){
 assertAdmin();
 if(window.currentUser?.isVip!==true)throw new Error('A restauração integral é exclusiva do Administrador VIP.');
 if(!meta||!meta.id||meta.is_test_archive)throw new Error('Só é permitida a restauração de arquivos anuais finais verificados; arquivos de teste estão excluídos.');
 if(!file&&meta.storage_path){const downloaded=await rawClient().storage.from('academic-year-archives').download(meta.storage_path);if(downloaded.error)throw downloaded.error;file=downloaded.data;}
 if(!file)throw new Error('Seleccione primeiro o ficheiro ZIP local do Ano Lectivo.');
 if(!window.confirm('Vai restaurar integralmente o Ano Lectivo '+(meta.manifest?.school_year||'seleccionado')+'. Antes da reposição será descarregada uma cópia preventiva ZIP local de todos os dados actuais. Continuar?'))return null;
 if(!window.confirm('CONFIRMAÇÃO FINAL: a restauração substituirá os dados operacionais do ano arquivado e os conjuntos globais incluídos no arquivo. As contas e perfis de autenticação não serão alterados. Continuar?'))return null;
 const oldLabel=button?.textContent;if(button){button.disabled=true;button.textContent='A validar…';}
 const host=$('ayl-archive-list'),report=message=>{if(host){let status=host.querySelector('[data-ayl-restore-status="'+meta.id+'"]');if(!status){status=document.createElement('div');status.dataset.aylRestoreStatus=meta.id;status.className='muted';status.style.cssText='font-size:11px;margin-top:8px';host.appendChild(status);}status.textContent=message;}};
 try{
  const inspected=await inspectArchiveByMeta(meta,file);meta.manifest=inspected.manifest;meta.sha256=inspected.sha256;meta.file_size_bytes=file.size;
  const backup=await createPreventiveRestoreBackup(meta,report);
  report('Salvaguarda preventiva local descarregada. A preparar restauração por blocos…');
  const begun=await rawClient().rpc('begin_academic_year_restore_local',{p_archive_id:meta.id,p_backup_sha256:backup.sha256,p_backup_file_size_bytes:backup.size,p_backup_manifest:backup.manifest});
  if(begun.error)throw begun.error;
  const restoreId=begun.data?.restore_id;if(!restoreId)throw new Error('O servidor não devolveu o identificador do processo de restauração.');
  for(const entry of inspected.manifest.files){
   if(!entry.path.endsWith('.json'))continue;
   const rows=JSON.parse(await inspected.zip.file(entry.path).async('string'));
   if(!Array.isArray(rows))throw new Error('O ficheiro de dados não contém uma lista: '+entry.path);
   const chunkSize=50,chunks=Math.max(1,Math.ceil(rows.length/chunkSize));
   for(let chunk=0;chunk<chunks;chunk++){
    const staged=await rawClient().rpc('stage_academic_year_restore_chunk',{p_restore_id:restoreId,p_file_path:entry.path,p_chunk_index:chunk,p_rows:rows.slice(chunk*chunkSize,(chunk+1)*chunkSize)});
    if(staged.error)throw new Error('Falha ao preparar '+entry.path+' (bloco '+(chunk+1)+'/'+chunks+'): '+(staged.error.message||String(staged.error)));
   }
   report('Preparado: '+entry.path+' · '+rows.length+' registo(s).');
  }
  report('Todos os ficheiros preparados. A aplicar a restauração numa única transacção…');
  const committed=await rawClient().rpc('commit_academic_year_restore_local',{p_restore_id:restoreId});
  if(committed.error)throw committed.error;
  window._invalidarCache?.();
  report('Restauração concluída. A salvaguarda preventiva ZIP ficou guardada no dispositivo.');
  window.toast?.('Ano Lectivo restaurado integralmente. Recarregue a aplicação e faça uma sincronização manual.','success',10000);
  return committed.data;
 }finally{if(button){button.disabled=false;button.textContent=oldLabel||'Restaurar Ano Lectivo';}}
}
async function inspectPreventiveSnapshot(run,file){
 assertAdmin();
 if(!window.JSZip||!run?.backup_manifest)throw new Error('Metadados da salvaguarda preventiva incompletos.');
 if(!file&&run.backup_storage_path){const downloaded=await rawClient().storage.from('academic-year-archives').download(run.backup_storage_path);if(downloaded.error)throw downloaded.error;file=downloaded.data;}
 if(!file)throw new Error('Seleccione o ZIP local da salvaguarda preventiva.');
 if(Number(run.backup_file_size_bytes)!==file.size)throw new Error('O ficheiro não corresponde ao tamanho registado.');
 const digest=await sha256Hex(file);if(digest!==run.backup_sha256)throw new Error('A salvaguarda preventiva não passou na verificação SHA-256.');
 const zip=await window.JSZip.loadAsync(file,{checkCRC32:true}),manifestFile=zip.file('manifest.json');
 if(!manifestFile)throw new Error('A salvaguarda não contém manifest.json.');
 const manifest=JSON.parse(await manifestFile.async('string'));
 if(manifest.kind!=='pre_restore_snapshot'||manifest.schema_version!=='1.1.0'||!Array.isArray(manifest.files)||manifest.closure_id!==run.closure_id)throw new Error('Manifesto da salvaguarda incompatível.');
 const expectedFiles=Array.isArray(run.backup_manifest.files)?run.backup_manifest.files:[];
 if(manifest.files.length!==expectedFiles.length||manifest.files.some((entry,index)=>{const expected=expectedFiles[index]||{};return entry.path!==expected.path||entry.sha256!==expected.sha256||Number(entry.size_bytes)!==Number(expected.size_bytes)||Number(entry.records)!==Number(expected.records);}))throw new Error('O manifesto do ZIP não corresponde aos metadados registados.');
 for(const entry of manifest.files){
  if(!entry||typeof entry.path!=='string'||!/^[0-9a-f]{64}$/.test(String(entry.sha256||'')))throw new Error('Entrada inválida no manifesto preventivo.');
  const f=zip.file(entry.path);if(!f)throw new Error('Ficheiro em falta: '+entry.path);
  const bytes=await f.async('uint8array');
  if(bytes.byteLength!==Number(entry.size_bytes)||await sha256Hex(new Blob([bytes]))!==entry.sha256)throw new Error('Falha de integridade no ficheiro '+entry.path+'.');
  if(entry.path.endsWith('.json')){const parsed=JSON.parse(new TextDecoder().decode(bytes));if(!Array.isArray(parsed)||parsed.length!==Number(entry.records))throw new Error('Contagem inválida no ficheiro '+entry.path+'.');}
 }
 return {manifest,zip,blob:file};
}
async function recoverPreventiveBackup(run,button,file=null){
 assertAdmin();
 if(window.currentUser?.isVip!==true)throw new Error('A recuperação preventiva é exclusiva do Administrador VIP.');
 if(!run?.id||run.restore_status!=='completed'||run.backup_manifest?.kind!=='pre_restore_snapshot')throw new Error('Salvaguarda preventiva não recuperável.');
 if(!file&&!run.backup_storage_path)throw new Error('Seleccione o ZIP preventivo guardado no dispositivo.');
 if(!window.confirm('Vai recuperar a fotografia integral guardada antes de uma restauração anterior. Antes disso será descarregada outra salvaguarda ZIP do estado actual. Continuar?'))return null;
 if(!window.confirm('CONFIRMAÇÃO FINAL: a recuperação substituirá os conjuntos de dados cobertos pela salvaguarda. A operação é transaccional. Continuar?'))return null;
 const oldLabel=button?.textContent;if(button){button.disabled=true;button.textContent='A validar salvaguarda…';}
 const host=$('ayl-archive-list'),report=message=>{if(host){let status=host.querySelector('[data-ayl-recovery-status="'+run.id+'"]');if(!status){status=document.createElement('div');status.dataset.aylRecoveryStatus=run.id;status.className='muted';status.style.cssText='font-size:11px;margin-top:8px';host.appendChild(status);}status.textContent=message;}};
 try{
  const inspected=await inspectPreventiveSnapshot(run,file);
  const meta={id:run.archive_id,closure_id:run.closure_id,manifest:{school_year:run.school_year}};
  const safety=await createPreventiveRestoreBackup(meta,report);
  const begun=await rawClient().rpc('begin_academic_year_preventive_recovery_local',{p_source_restore_id:run.id,p_safety_sha256:safety.sha256,p_safety_file_size_bytes:safety.size,p_safety_manifest:safety.manifest});
  if(begun.error)throw begun.error;
  const restoreId=begun.data?.restore_id;if(!restoreId)throw new Error('O servidor não devolveu o processo de recuperação.');
  for(const entry of inspected.manifest.files){
   const rows=JSON.parse(await inspected.zip.file(entry.path).async('string'));
   if(!Array.isArray(rows))throw new Error('O ficheiro preventivo não contém uma lista: '+entry.path);
   const chunkSize=50,chunks=Math.max(1,Math.ceil(rows.length/chunkSize));
   for(let chunk=0;chunk<chunks;chunk++){
    const staged=await rawClient().rpc('stage_academic_year_preventive_recovery_chunk',{p_restore_id:restoreId,p_file_path:entry.path,p_chunk_index:chunk,p_rows:rows.slice(chunk*chunkSize,(chunk+1)*chunkSize)});
    if(staged.error)throw new Error('Falha ao preparar '+entry.path+' (bloco '+(chunk+1)+'/'+chunks+'): '+(staged.error.message||String(staged.error)));
   }
   report('Preparado: '+entry.path+' · '+rows.length+' registo(s).');
  }
  const committed=await rawClient().rpc('commit_academic_year_preventive_recovery_local',{p_restore_id:restoreId});
  if(committed.error)throw committed.error;
  window._invalidarCache?.();
  report('Recuperação concluída. A salvaguarda de segurança ZIP ficou guardada no dispositivo.');
  window.toast?.('Salvaguarda preventiva recuperada. Recarregue a aplicação e faça uma sincronização manual.','success',10000);
  return committed.data;
 }finally{if(button){button.disabled=false;button.textContent=oldLabel||'Recuperar salvaguarda';}}
}
async function listArchives(){
 assertAdmin();
 const host=$('ayl-archive-list');
 if(!host)throw new Error('Área de consulta dos arquivos anuais não encontrada.');
 host.textContent='A consultar arquivos anuais…';
 const result=await rawClient().from('academic_year_archives')
  .select('id,closure_id,storage_path,file_name,sha256,file_size_bytes,manifest,archive_status,uploaded_at,verified_at,is_test_archive')
  .eq('archive_status','verified').order('uploaded_at',{ascending:false});
 if(result.error)throw result.error;
 const archives=Array.isArray(result.data)?result.data:[];
 if(!archives.length){host.innerHTML='<div class="muted">Ainda não existem arquivos anuais verificados.</div>';}
 const closureIds=Array.from(new Set(archives.map(row=>row.closure_id).filter(Boolean)));
 const closures=[];
 for(let i=0;i<closureIds.length;i+=100){
  const part=await rawClient().from('academic_year_closures')
   .select('id,school_year,next_school_year,closure_version,status')
   .in('id',closureIds.slice(i,i+100));
  if(part.error)throw part.error;
  closures.push(...(part.data||[]));
 }
 const byId=new Map(closures.map(row=>[row.id,row]));
 const fmtSize=value=>{const bytes=Number(value)||0;return bytes>=1048576?(bytes/1048576).toFixed(2)+' MB':(bytes/1024).toFixed(1)+' KB';};
 host.innerHTML=archives.map((archive,index)=>{
  const closure=byId.get(archive.closure_id)||{};
  const year=esc(closure.school_year||'Ano não identificado');
  const date=esc(archive.verified_at?new Date(archive.verified_at).toLocaleString('pt-PT'):'—');
  return '<div class="card" style="padding:12px;margin-top:8px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><strong>📁 '+year+'</strong> · versão '+Number(closure.closure_version||0)+(archive.is_test_archive?' · TESTE':'')+'<div class="muted" style="font-size:11px;margin-top:4px">'+date+' · '+fmtSize(archive.file_size_bytes)+'</div><div class="muted" style="font-size:10px;overflow-wrap:anywhere">SHA-256: '+esc(archive.sha256)+'</div><div class="muted" data-ayl-archive-validation="'+index+'" style="font-size:11px;margin-top:5px">Validação interna ainda não executada.</div></div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-start"><input type="file" accept=".zip,application/zip" data-ayl-archive-file="'+index+'" style="max-width:190px;font-size:11px"><button class="btn btn-s btn-sm" data-ayl-archive-validate="'+index+'">Validar ZIP</button><button class="btn btn-s btn-sm" data-ayl-archive-download="'+index+'" '+(archive.storage_path?'':'disabled title="Este arquivo foi guardado localmente no momento da criação"')+'>Descarregar ZIP antigo</button>'+(window.currentUser?.isVip===true?'<button class="btn btn-p btn-sm" data-ayl-archive-restore="'+index+'" '+(archive.is_test_archive?'disabled':'')+'>Restaurar Ano Lectivo</button>':'')+'</div></div></div>';
 }).join('');
 host.querySelectorAll('[data-ayl-archive-validate]').forEach(button=>{
  button.addEventListener('click',async()=>{
   const index=Number(button.dataset.aylArchiveValidate),archive=archives[index];
   const result=host.querySelector('[data-ayl-archive-validation="'+index+'"]');
   button.disabled=true;button.textContent='A validar…';
   if(result)result.textContent='A verificar manifesto, CRC, SHA-256 e ficheiros obrigatórios…';
   try{
    const localFile=host.querySelector('[data-ayl-archive-file=\"'+index+'\"]')?.files?.[0]||null;
    const inspected=await inspectArchiveByMeta(archive,localFile);
    const total=inspected.verified.reduce((sum,item)=>sum+item.records,0);
    if(result)result.textContent='Integridade confirmada · '+inspected.verified.length+' ficheiros · '+total+' registos declarados · Ano '+inspected.manifest.school_year+'.';
    window.toast?.('Arquivo anual validado integralmente.','success',5000);
   }catch(error){
    if(result)result.textContent='Validação falhou: '+(error.message||String(error));
    window.toast?.(error.message||String(error),'error',7000);
   }finally{button.disabled=false;button.textContent='Validar conteúdo';}
  });
 });
 host.querySelectorAll('[data-ayl-archive-download]').forEach(button=>{
  button.addEventListener('click',()=>{
   const archive=archives[Number(button.dataset.aylArchiveDownload)];
   button.disabled=true;button.textContent='A verificar…';
   downloadArchiveByMeta(archive,false).catch(error=>window.toast?.(error.message||String(error),'error',7000))
    .finally(()=>{button.disabled=false;button.textContent='Verificar e descarregar ZIP';});
  });
 });
 host.querySelectorAll('[data-ayl-archive-restore]').forEach(button=>{
  button.addEventListener('click',()=>{
   const archive=archives[Number(button.dataset.aylArchiveRestore)];
   const localFile=host.querySelector('[data-ayl-archive-file=\"'+Number(button.dataset.aylArchiveRestore)+'\"]')?.files?.[0]||null;
   restoreArchiveByMeta(archive,button,localFile).catch(error=>{console.error('[Ano Lectivo] Restauração:',error);window.toast?.(error.message||String(error),'error',10000);});
  });
 });
 if(window.currentUser?.isVip===true){
 const runsResult=await rawClient().from('academic_year_restore_runs')
  .select('id,archive_id,closure_id,school_year,backup_storage_path,backup_sha256,backup_file_size_bytes,backup_manifest,restore_status,started_at')
  .eq('restore_status','completed').not('backup_manifest','is',null).order('started_at',{ascending:false});
 if(runsResult.error)throw runsResult.error;
 const recoverable=(runsResult.data||[]).filter(run=>run.backup_manifest?.kind==='pre_restore_snapshot');
 if(recoverable.length){
  const section=document.createElement('section');section.style.marginTop='18px';
  section.innerHTML='<h4>Salvaguardas preventivas</h4><div class="muted" style="font-size:12px">Fotografias integrais criadas antes de restaurações anteriores. A recuperação cria primeiro uma nova salvaguarda de segurança.</div>'+   recoverable.map((run,index)=>'<div class="card" style="padding:12px;margin-top:8px"><strong>Salvaguarda · '+esc(run.school_year||'Ano não identificado')+'</strong><div class="muted" style="font-size:11px">'+esc(new Date(run.started_at).toLocaleString('pt-PT'))+' · '+esc(run.id)+'</div><input type="file" accept=".zip,application/zip" data-ayl-preventive-file="'+index+'" style="display:block;margin-top:7px;font-size:11px"><button class="btn btn-p btn-sm" data-ayl-preventive-recover="'+index+'" style="margin-top:7px">Validar e recuperar ZIP</button><div class="muted" data-ayl-preventive-status="'+index+'" style="font-size:11px;margin-top:5px"></div></div>').join('');
  host.appendChild(section);
  section.querySelectorAll('[data-ayl-preventive-recover]').forEach(button=>{
   const run=recoverable[Number(button.dataset.aylPreventiveRecover)];
   button.addEventListener('click',()=>{
    const file=section.querySelector('[data-ayl-preventive-file="'+Number(button.dataset.aylPreventiveRecover)+'"]')?.files?.[0]||null;
    recoverPreventiveBackup(run,button,file).catch(error=>window.toast?.(error.message||String(error),'error',10000));
   });
  });
 }
 }
 return archives;
}
async function archiveCurrentClosure(){
 assertAdmin();
 if(!lastClosureId||lastClosureStatus!=='transition_ready'||!lastTransitionSummary)throw new Error('A transição tem de estar materializada antes de criar o arquivo final.');
 const client=rawClient(),button=$('ayl-create-archive'),status=$('ayl-archive-status');
 const existing=await client.from('academic_year_archives').select('*').eq('closure_id',lastClosureId).eq('archive_status','verified').maybeSingle();
 if(existing.error)throw existing.error;
 if(existing.data){
  lastArchiveMeta=existing.data;lastArchiveBlob=null;lastClosureStatus='archived';reviewStarted=false;
  renderArchiveButton();
  return existing.data;
 }
 if(button){button.disabled=true;button.textContent='A preparar arquivo…';}
 const report=message=>{if(status)status.textContent=message;};
 try{
  report('A validar se todas as identidades e decisões estão resolvidas…');
  const [closureRows,results,identityReviews,transitions]=await Promise.all([
   fetchAllRows(client,'academic_year_closures',q=>q.eq('id',lastClosureId)),
   fetchAllRows(client,'academic_year_results',q=>q.eq('closure_id',lastClosureId)),
   fetchAllRows(client,'academic_year_identity_reviews',q=>q.eq('closure_id',lastClosureId)),
   fetchAllRows(client,'academic_year_transitions',q=>q.eq('closure_id',lastClosureId))
  ]);
  const closure=closureRows[0];
  if(!closure)throw new Error('Processo anual não encontrado.');
  const pendingIdentities=identityReviews.filter(row=>row.review_status==='pending').length;
  const unlinked=results.filter(row=>!['linked','created_new'].includes(row.identity_status)).length;
  const pendingTransitions=transitions.filter(row=>row.review_status==='pending').length;
  const unresolved=results.filter(row=>row.final_status==='por_apurar').length;
  if(closure.status!=='transition_ready'||pendingIdentities||unlinked||pendingTransitions||unresolved){
   throw new Error('Existem pendências impeditivas: identidades '+pendingIdentities+', resultados sem identidade '+unlinked+', revisões administrativas '+pendingTransitions+', resultados por apurar '+unresolved+'.');
  }

  report('A exportar dados operacionais e Histórico Escolar…');
  const year=closure.school_year;
  const councilDecisions=Array.isArray(closure.council_decisions_snapshot)?closure.council_decisions_snapshot:[];
  if(!Array.isArray(closure.council_decisions_snapshot))throw new Error('O processo não contém a fotografia validada das decisões oficiais do Conselho. Refaça a consolidação antes de arquivar.');
  const nextYearStudentIds=Array.from(new Set(transitions.map(row=>row.new_student_id).filter(Boolean).map(String)));
  const nextYearStudents=await fetchRowsByIds(client,'alunos','id',nextYearStudentIds);
  const [students,notes,certificateMeans,schoolSettings,yearConfig,teacherRoster,teacherPermissions,systemConfig,schoolStatistics,operationalYear,historyLinks,historyImportsByYear,historyImportArchiveRows,schoolAnnouncements,chatAnnouncements,yearTestSnapshot,operationalImportBatches,operationalImportReviews,rosterBatches,rosterPendingReviews]=await Promise.all([
   fetchAllRows(client,'alunos',q=>q.filter('data->>anoLectivo','eq',year)),
   fetchAllRows(client,'notas',q=>q.filter('data->>anoLectivo','eq',year)),
   fetchAllRows(client,'certificado_medias_ciclo',q=>q.eq('ano_lectivo',year),'aluno_id'),
   fetchAllRows(client,'school_settings'),
   fetchAllRows(client,'cfg',q=>q.eq('id','main')),
   fetchAllRows(client,'teachers'),
   fetchAllRows(client,'teacher_permissions'),
   fetchAllRows(client,'config'),
   fetchAllRows(client,'estatisticas_escolares',q=>q.eq('ano_lectivo',year),'id'),
   fetchAllRows(client,'operational_academic_years',q=>q.eq('school_year',year),'school_year'),
   fetchAllRows(client,'academic_history_student_links',q=>q.eq('current_school_year',year)),
   fetchAllRows(client,'academic_history_imports',q=>q.eq('source_school_year',year)),
   fetchAllRows(client,'academic_history_import_row_archive',q=>q.eq('source_school_year',year)),
   fetchAllRows(client,'comunicados_store'),
   fetchAllRows(client,'chat_comunicados'),
   fetchAllRows(client,'academic_year_test_snapshots',q=>q.eq('closure_id',lastClosureId),'closure_id'),
   fetchAllRows(client,'operational_year_import_batches',q=>q.eq('school_year',year),'batch_id'),
   fetchAllRows(client,'operational_year_import_pending_reviews',q=>q.eq('school_year',year),'review_id'),
   fetchAllRows(client,'operational_year_roster_reconcile_batches',q=>q.eq('school_year',year),'batch_id'),
   fetchAllRows(client,'operational_year_roster_reconcile_pending_reviews',q=>q.eq('school_year',year),'review_id')
  ]);
  const historyStudentIds=Array.from(new Set([   ...historyLinks.map(row=>row.academic_student_id),
   ...results.map(row=>row.academic_student_id)
  ].filter(Boolean).map(String)));
  const allHistoryLinks=await fetchRowsByIds(client,'academic_history_student_links','academic_student_id',historyStudentIds);
  const historyEnrollments=await fetchRowsByIds(client,'academic_history_enrollments','academic_student_id',historyStudentIds);
  const allHistoryStudentIds=Array.from(new Set([...historyStudentIds,...historyEnrollments.map(row=>row.academic_student_id)].filter(Boolean).map(String)));
  const historyStudents=await fetchRowsByIds(client,'academic_history_students','id',allHistoryStudentIds);
  const historyGrades=await fetchRowsByIds(client,'academic_history_grades','enrollment_id',historyEnrollments.map(row=>row.id));
  const curriculumIds=Array.from(new Set(historyEnrollments.map(row=>row.curriculum_id).filter(Boolean).map(String)));
  const curricula=await fetchRowsByIds(client,'academic_history_curricula','id',curriculumIds);
  const curriculumDisciplines=await fetchRowsByIds(client,'academic_history_curriculum_disciplines','curriculum_id',curriculumIds);
  const importIds=Array.from(new Set([
   ...historyImportsByYear.map(row=>row.id),
   ...historyEnrollments.map(row=>row.import_id)
  ].filter(Boolean).map(String)));
  const historyImports=await fetchRowsByIds(client,'academic_history_imports','id',importIds);
  const importRows=await fetchRowsByIds(client,'academic_history_import_rows','import_id',importIds);
  const historyAuditIds=Array.from(new Set([
   ...allHistoryStudentIds,...allHistoryLinks.map(row=>row.current_student_id),...historyEnrollments.map(row=>row.id),
   ...importIds,...importRows.map(row=>row.id),...allHistoryLinks.map(row=>row.id)
  ].filter(Boolean).map(String)));
  const rosterBatchIds=rosterBatches.map(row=>row.batch_id).filter(Boolean);
  const rosterItems=await fetchRowsByIds(client,'operational_year_roster_reconcile_items','batch_id',rosterBatchIds);
  const historyAudit=await fetchRowsByIds(client,'academic_history_audit_log','entity_id',historyAuditIds);
  const legacyAuditAll=await fetchAllRows(client,'historico');
  const relatedDocIds=new Set([
   ...students.map(row=>row.id),...notes.map(row=>row.id),
   ...allHistoryStudentIds,...allHistoryLinks.map(row=>row.current_student_id),...historyEnrollments.map(row=>row.id),
   ...importIds,...importRows.map(row=>row.id)
  ].map(String));
  const legacyAudit=legacyAuditAll.filter(row=>{
   const data=row.data||{};
   if(relatedDocIds.has(String(data.docId||'')))return true;
   const context=JSON.stringify([data.antes,data.depois,data.descricao,data.area]||[]);
   return context.includes(year);
  });
  const yearAudit=await fetchAllRows(client,'academic_year_audit_log',q=>q.eq('closure_id',lastClosureId));
  const payloads={
   'operacional/alunos.json':students,
   'operacional/notas.json':notes,
   'operacional/medias-certificados.json':certificateMeans,
   'operacional/estatisticas-escolares.json':schoolStatistics,
   'operacional/ano-operacional.json':operationalYear,
   'transicao/alunos-novo-ano.json':nextYearStudents,
   'escola/definicoes-escola.json':schoolSettings,
   'escola/configuracoes-ano.json':yearConfig,
   'escola/configuracao-global.json':systemConfig,
   'docentes/quadro-docente.json':teacherRoster,
   'docentes/permissoes-docentes.json':teacherPermissions,
   'comunicacao/comunicados.json':schoolAnnouncements,
   'comunicacao/chat-comunicados.json':chatAnnouncements,
   'historico/identidades.json':historyStudents,
   'historico/ligacoes-ano-corrente.json':historyLinks,
   'historico/ligacoes-todos-os-anos.json':allHistoryLinks,
   'historico/matriculas-todas-as-classes-e-anos.json':historyEnrollments,
   'historico/classificacoes.json':historyGrades,
   'historico/curriculos.json':curricula,
   'historico/disciplinas-curriculares.json':curriculumDisciplines,
   'historico/importacoes.json':historyImports,
   'historico/linhas-importadas.json':importRows,
   'historico/auditoria-importacoes.json':historyAudit,
   'historico/linhas-importadas-arquivadas.json':historyImportArchiveRows,
   'operacional/lotes-importacao-ano.json':operationalImportBatches,
   'operacional/revisoes-importacao-ano.json':operationalImportReviews,
   'operacional/lotes-reconciliacao-turmas.json':rosterBatches,
   'operacional/itens-reconciliacao-turmas.json':rosterItems,
   'operacional/revisoes-reconciliacao-turmas.json':rosterPendingReviews,
   'encerramento/fotografia-teste.json':yearTestSnapshot,
   'auditoria/historico-legado-relacionado.json':legacyAudit,
   'encerramento/processo.json':[closure],
   'encerramento/resultados.json':results,
   'encerramento/decisoes-conselho.json':councilDecisions,
   'encerramento/revisoes-identidade.json':identityReviews,
   'encerramento/transicoes.json':transitions,
   'encerramento/auditoria.json':yearAudit
  };
  const zip=new JSZip(),fileManifest=[],counts={};
  const readme='ARQUIVO INTEGRAL DO ANO LECTIVO '+year+'\n\nEste arquivo ZIP é descarregado localmente e não é enviado para o Supabase Storage.\n\nEste arquivo contém os dados operacionais do ano, notas, médias e estatísticas, definições e configurações escolares, quadro docente, permissões docentes e comunicados escolares, decisões oficiais do Conselho, identidades permanentes, histórico de matrículas e classificações materializadas, decisões de transição, novos registos operacionais do ano seguinte e auditoria.\n\nOs ficheiros Excel originais não são guardados actualmente no Storage do sistema (storage_path ausente nas importações consultadas); por isso são preservados os metadados, hashes e linhas interpretadas das importações, não os binários originais.\n\nPor segurança, o arquivo não inclui contas de autenticação, perfis de acesso, palavras-passe, tokens ou sessões. O quadro docente e as permissões docentes operacionais são preservados separadamente.\n\nA integridade de cada ficheiro é indicada no manifest.json. O SHA-256 e os metadados do ZIP são registados no Supabase; o ficheiro permanece no dispositivo do utilizador.\n';
  payloads['LEIA-ME.txt']=readme;
  for(const [path,value] of Object.entries(payloads)){
   const content=typeof value==='string'?value:JSON.stringify(value,null,2);
   const bytes=new TextEncoder().encode(content);
   const hash=await sha256Hex(content);
   const records=Array.isArray(value)?value.length:(value&&typeof value==='object'?1:0);
   fileManifest.push({path,sha256:hash,size_bytes:bytes.byteLength,records});
   counts[path]=records;
   zip.file(path,content);
  }
  const manifest={
   schema_version:'1.1.0',
   closure_id:lastClosureId,
   school_year:year,
   next_school_year:closure.next_school_year,
   closure_version:closure.closure_version,
   generated_at:new Date().toISOString(),
   generator:'SGE Academic Year Lifecycle '+VERSION,
   counts,
   files:fileManifest,
   next_year_students_count:nextYearStudents.length,
   original_excel_files_included:false,
   original_excel_limitation:'Os registos academic_history_imports consultados não possuem storage_path; foram incluídos hashes, metadados e linhas interpretadas.',
   security_exclusions:['auth.users','profiles','users','palavras-passe','tokens e sessões de autenticação']
  };
  zip.file('manifest.json',JSON.stringify(manifest,null,2));
  report('A comprimir e calcular SHA-256…');
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
  if(blob.size>104857600)throw new Error('O arquivo excede o limite de 100 MB permitido para ZIP local ('+blob.size+' bytes).');
  const archiveSha=await sha256Hex(blob);
  const fileName='arquivo-ano-lectivo-'+String(year).replace(/[^A-Za-z0-9_-]+/g,'-')+'-v'+closure.closure_version+'.zip';
  report('A verificar CRC, SHA-256 e os 38 ficheiros do ZIP…');
  await inspectArchiveByMeta({closure_id:lastClosureId,sha256:archiveSha,file_size_bytes:blob.size,manifest},blob);
  report('Integridade do ZIP local confirmada. A descarregar o arquivo…');
  downloadLocalZip(blob,fileName);
  report('A registar apenas os metadados do arquivo no Supabase…');
  const registered=await client.rpc('register_academic_year_archive_local',{
   p_closure_id:lastClosureId,p_file_name:fileName,p_sha256:archiveSha,
   p_file_size_bytes:blob.size,p_manifest:manifest
  });
  if(registered.error)throw registered.error;
  lastClosureStatus='archived';
  reviewStarted=false;
  lastArchiveBlob=blob;
  lastArchiveMeta={id:registered.data?.archive_id,archive_id:registered.data?.archive_id,closure_id:lastClosureId,storage_path:null,file_name:fileName,sha256:archiveSha,file_size_bytes:blob.size,manifest};
  renderArchiveButton();
  if(window.toast)window.toast('ZIP anual descarregado localmente; apenas os metadados foram registados no Supabase.','success',6000);
  return registered.data;
 }finally{
  if(button){button.disabled=false;button.textContent='📦 Criar e verificar arquivo integral';}
 }
}
async function loadTransitionReviews(){
 const result=await rawClient().rpc('get_academic_year_transition_reviews',{p_closure_id:lastClosureId});
 if(result.error)throw result.error;
 const rows=Array.isArray(result.data)?result.data:[];
 lastPendingTransitionCount=rows.filter(row=>row.review_status==='pending').length;
 renderTransitionReviews(rows);
 return rows;
}
function renderIdentityReviews(rows){
 const host=$('ayl-identity-reviews');if(!host)return;
 const pending=rows.filter(row=>row.review_status==='pending');
 host.innerHTML='<h4 style="margin:14px 0 8px">Revisão das identidades do Histórico Escolar</h4>'+
  '<div class="muted" style="font-size:12px;margin-bottom:8px">Nenhuma associação é automática. Confirme a identidade ou crie uma nova, sempre com justificação.</div>'+
  (rows.length?rows.map((row,index)=>{
   const sid='ayl-identity-select-'+index,nid='ayl-identity-note-'+index;
   const candidates=Array.isArray(row.candidates)?row.candidates:[];
   const options=candidates.map(candidate=>'<option value="'+esc(candidate.id)+'">'+esc(candidate.full_name)+' · Processo '+esc(candidate.process_number||'—')+(candidate.birth_date?' · '+esc(candidate.birth_date):'')+'</option>').join('');
   return '<div class="card" style="padding:10px;margin:8px 0"><div><strong>'+esc(row.student_name)+'</strong> · '+esc(row.class_code)+' · '+esc(row.group_name||'Sem turma')+'<div class="muted" style="font-size:11px">Processo actual: '+esc(row.process_number||'—')+' · Candidatos encontrados: '+candidates.length+' · Estado: '+esc(row.review_status)+'</div></div>'+
    (row.review_status==='pending'?'<div style="display:grid;gap:7px;margin-top:8px">'+
     '<input id="ayl-identity-search-'+index+'" class="form-control" placeholder="Pesquisar outra identidade por nome ou processo">'+
     '<button class="btn btn-s btn-sm" data-ayl-search="ayl-identity-search-'+index+'" data-select="'+sid+'">Pesquisar identidade existente</button>'+
     '<select id="'+sid+'" class="form-control">'+(candidates.length?options:'<option value="">Sem candidato automático — pode criar nova identidade</option>')+'</select>'+
     '<input id="'+nid+'" class="form-control" placeholder="Justificação obrigatória (mínimo 5 caracteres)">'+
     '<div style="display:flex;gap:7px;flex-wrap:wrap">'+
      '<button class="btn btn-p btn-sm" data-ayl-link="'+esc(row.review_id)+'" data-select="'+sid+'" data-note="'+nid+'">Associar identidade seleccionada</button>'+
      '<button class="btn btn-s btn-sm" data-ayl-create="'+esc(row.review_id)+'" data-note="'+nid+'">Criar nova identidade</button>'+
     '</div></div>':'<div class="muted" style="margin-top:6px">Resolvida: '+esc(row.resolution_type||'')+'</div>')+
    '</div>';
  }).join(''):'<div class="alert a-in">Não existem revisões de identidade para este processo.</div>')+
  '<div class="muted" style="font-size:11px">Pendentes: '+pending.length+' · Total: '+rows.length+'</div>';
 host.querySelectorAll('[data-ayl-search]').forEach(button=>button.addEventListener('click',()=>{
  searchIdentityCandidates(button.dataset.aylSearch,button.dataset.select)
   .catch(error=>window.toast?.(error.message||String(error),'error',7000));
 }));
 host.querySelectorAll('[data-ayl-link]').forEach(button=>button.addEventListener('click',()=>{
  resolveIdentity(button.dataset.aylLink,'link_existing',button.dataset.select,button.dataset.note)
   .catch(error=>window.toast?.(error.message||String(error),'error',7000));
 }));
 host.querySelectorAll('[data-ayl-create]').forEach(button=>button.addEventListener('click',()=>{
  resolveIdentity(button.dataset.aylCreate,'create_new',null,button.dataset.note)
   .catch(error=>window.toast?.(error.message||String(error),'error',7000));
 }));
}
function renderTransitionReviews(rows){
 const host=$('ayl-transition-reviews');if(!host)return;
 const pending=rows.filter(row=>row.review_status==='pending');
 host.innerHTML='<h4 style="margin:14px 0 8px">Revisão administrativa das reprovações</h4>'+
  '<div class="muted" style="font-size:12px;margin-bottom:8px">O administrador deve decidir expressamente entre autorizar a repetência na mesma classe ou não autorizar a continuidade. Ambas as decisões exigem fundamentação. Recursos e resultados por apurar permanecem bloqueados.</div>'+
  (rows.length?rows.map((row,index)=>{
   const nid='ayl-repeat-note-'+index;
   return '<div class="card" style="padding:10px;margin:8px 0"><strong>'+esc(row.student_name)+'</strong> · '+esc(row.class_code)+' · '+esc(row.final_status)+
    (row.review_status==='pending'&&row.final_status==='reprovado'?'<div style="display:grid;gap:7px;margin-top:8px"><input id="'+nid+'" class="form-control" placeholder="Fundamentação da decisão (mínimo 5 caracteres)"><div style="display:flex;gap:7px;flex-wrap:wrap"><button class="btn btn-p btn-sm" data-ayl-repeat="'+esc(row.transition_id)+'" data-note="'+nid+'">Autorizar repetência</button><button class="btn btn-s btn-sm" data-ayl-no-repeat="'+esc(row.transition_id)+'" data-note="'+nid+'">Não autorizar continuidade</button></div></div>':'<div class="muted" style="font-size:11px">Estado da revisão: '+esc(row.review_status)+'</div>')+
    '</div>';
  }).join(''):'<div class="alert a-in">Não existem transições pendentes.</div>')+
  '<div class="muted" style="font-size:11px">Pendentes: '+pending.length+' · Total: '+rows.length+'</div>';
 host.querySelectorAll('[data-ayl-repeat]').forEach(button=>button.addEventListener('click',()=>{
  approveRepeat(button.dataset.aylRepeat,button.dataset.note)
   .catch(error=>window.toast?.(error.message||String(error),'error',7000));
 }));
 host.querySelectorAll('[data-ayl-no-repeat]').forEach(button=>button.addEventListener('click',()=>{
  rejectRepeat(button.dataset.aylNoRepeat,button.dataset.note)
   .catch(error=>window.toast?.(error.message||String(error),'error',7000));
 }));
}

function renderAnalysis(data){
 const host=$('ayl-analysis-result');if(!host)return;
 const c=data.counts;
 const classes=Object.entries(data.byClass).sort((a,b)=>String(a[0]).localeCompare(String(b[0]),'pt-PT'));
 const pending=data.rows.filter(x=>x.result.key==='pending');
 const review=data.rows.filter(x=>x.result.key==='review');
 host.innerHTML=
  '<div class="alert a-in" style="margin:12px 0">Análise de leitura concluída para <strong>'+esc(data.year)+'</strong>. Nenhum dado foi alterado.</div>'+
  '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:12px 0">'+
   metric('Alunos',c.total)+metric('Registos de notas',c.notes)+metric('Aprovados',c.approved)+metric('Finalistas',c.finalist)+metric('Revisão administrativa',c.review)+metric('Pendências',c.pending)+
  '</div>'+
  '<h4 style="margin:16px 0 8px">Resumo por classe</h4>'+
  '<div class="tbl-wrap"><table><thead><tr><th>Classe</th><th>Alunos</th><th>Aprovados</th><th>Finalistas</th><th>Revisão</th><th>Pendências</th></tr></thead><tbody>'+
  classes.map(([name,v])=>'<tr><td>'+esc(name)+'</td><td>'+v.total+'</td><td>'+v.approved+'</td><td>'+v.finalist+'</td><td>'+v.review+'</td><td>'+v.pending+'</td></tr>').join('')+
  '</tbody></table></div>'+
  renderRows('Alunos para revisão administrativa',review)+
  renderRows('Alunos com pendências impeditivas',pending)+
  '<div class="alert '+(data.blockers.length?'a-w':'a-in')+'" style="margin-top:14px">'+
   (data.blockers.length?'⛔ Encerramento bloqueado: '+data.blockers.map(esc).join('; '):'A análise inicial não identificou pendências de classificação.')+
  '</div>'+
  '<div class="muted" style="font-size:11px;margin-top:8px">Ano seguinte previsto: '+esc(data.nextYear)+'. A gravação abaixo consolida os resultados calculados e os destinos preliminares; ainda não cria matrículas.</div>'+
  '<div class="card" style="padding:10px;margin-top:12px"><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="ayl-test-mode" style="margin-top:3px"><span><strong>Iniciar em modo de teste reversível</strong><span class="muted" style="display:block;font-size:12px">Cria uma fotografia anterior e bloqueia alterações aos dados dos dois anos até executar a reversão. Use esta opção para testar o fluxo sem consolidar definitivamente o Ano Lectivo.</span></span></label></div><div style="margin-top:12px"><button class="btn btn-p" id="ayl-consolidate">Guardar consolidação no Supabase</button><div id="ayl-persist-result"></div></div>'+
  '<div style="margin-top:12px"><button class="btn btn-s" id="ayl-prepare-identities">Preparar / actualizar revisão de identidades</button><div id="ayl-identity-reviews"></div><div id="ayl-transition-reviews"></div></div>';
 const save=$('ayl-consolidate');
 if(save)save.addEventListener('click',()=>persistResults().catch(error=>{
  console.error('[Ano Lectivo] Consolidação:',error);
  if(window.toast)window.toast(error.message||String(error),'error',7000);
 }));
 const prepare=$('ayl-prepare-identities');
 if(prepare)prepare.addEventListener('click',()=>prepareIdentityReviews().then(loadTransitionReviews).then(renderArchiveButton).catch(error=>{
  console.error('[Ano Lectivo] Revisão de identidades:',error);
  if(window.toast)window.toast(error.message||String(error),'error',7000);
 }));
}
function metric(label,value){return '<div class="card" style="padding:12px;margin:0"><div style="font-size:11px;color:var(--tx2)">'+esc(label)+'</div><div style="font-size:22px;font-weight:800">'+Number(value||0)+'</div></div>';}
function renderRows(title,rows){
 if(!rows.length)return '';
 return '<details style="margin-top:12px;border:1px solid var(--br);border-radius:8px;padding:10px"><summary><strong>'+esc(title)+'</strong> · '+rows.length+'</summary><div class="tbl-wrap" style="margin-top:8px"><table><thead><tr><th>Aluno</th><th>Processo</th><th>Classe</th><th>Turma</th><th>Situação</th><th>Disciplinas em falta</th></tr></thead><tbody>'+
 rows.map(({student,result})=>'<tr><td>'+esc(student.nome)+'</td><td>'+esc(student.processo||'—')+'</td><td>'+esc(student.classe)+'</td><td>'+esc(student.turma||'—')+'</td><td>'+esc(result.label)+'</td><td>'+esc((result.gradeCheck.missing||[]).join(', ')||'—')+'</td></tr>').join('')+
 '</tbody></table></div></details>';
}
function open(){
 try{
  assertAdmin();
  if(window.openMo)window.openMo('mo-novo-ano');
  const body=$('mo-novo-ano-body');
  if(body)body.innerHTML=
   '<div class="alert a-in">Este assistente prepara o encerramento de <strong>'+esc(window.S.ano)+'</strong> e a transição para <strong>'+esc(nextYear(window.S.ano))+'</strong>. Nesta primeira etapa só é feita leitura e validação; não são alterados alunos, notas ou definições.</div>'+
   '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0"><button class="btn btn-p" id="ayl-start-reversible" type="button">🛡️ Preparar teste reversível</button><button class="btn btn-s" id="ayl-analyze">🔎 Analisar ano lectivo</button><button class="btn btn-s" id="ayl-refresh" type="button">Actualizar análise</button><button class="btn btn-s" id="ayl-resume" type="button">Retomar processo existente</button></div>'+
   '<div id="ayl-test-entry-status" class="muted" style="font-size:12px;margin:6px 0 10px">O teste só começa quando guardar a consolidação. Até lá, esta acção limita-se a analisar os dados e seleccionar o modo reversível.</div>'+
   '<div id="ayl-analysis-result"></div><div id="ayl-archive-action"></div>';
  const run=()=>analyze().catch(error=>{console.error('[Ano Lectivo] Análise:',error);if(window.toast)window.toast(error.message||String(error),'error',7000);});
  $('ayl-analyze')?.addEventListener('click',run);
  $('ayl-refresh')?.addEventListener('click',run);
  $('ayl-start-reversible')?.addEventListener('click',async()=>{
   const button=$('ayl-start-reversible');
   const status=$('ayl-test-entry-status');
   if(button){button.disabled=true;button.textContent='A analisar para teste…';}
   try{
    await analyze();
    const testMode=$('ayl-test-mode');
    if(!testMode)throw new Error('A análise terminou, mas a opção de modo reversível não foi apresentada. Não guarde a consolidação.');
    testMode.checked=true;
    testMode.scrollIntoView?.({behavior:'smooth',block:'center'});
    if(status)status.textContent='Modo de teste reversível seleccionado. Confirme os resultados e use «Guardar consolidação no Supabase» para iniciar o teste e criar a fotografia anterior.';
    if(window.toast)window.toast('Análise concluída. Modo de teste reversível seleccionado; ainda não foram alterados dados.','success',6500);
   }catch(error){
    if(status)status.textContent='Não foi possível preparar o teste: '+(error.message||String(error));
    throw error;
   }finally{
    if(button){button.disabled=false;button.textContent='🛡️ Preparar teste reversível';}
   }
  });
  $('ayl-resume')?.addEventListener('click',()=>resumeCurrentClosure().catch(error=>{console.error('[Ano Lectivo] Retoma:',error);if(window.toast)window.toast(error.message||String(error),'error',7000);}));
  if(lastClosureId)renderArchiveButton();
  // Ocultar e neutralizar os controlos antigos: não podem alterar S.ano fora do novo fluxo.
  ['btn-exportar-antes-concluir','btn-exec-novo-ano'].forEach(id=>{const el=$(id);if(el){const clone=el.cloneNode(true);clone.style.display='none';clone.disabled=true;el.parentNode.replaceChild(clone,el);}});
  const status=$('mo-novo-ano-export-status');if(status)status.style.display='none';
 }catch(error){if(window.toast)window.toast(error.message||String(error),'error');}
}
function install(){
 // A instalação pode ocorrer antes ou depois do DOMContentLoaded e do login.
 // Não substituímos os botões: preservamos os listeners legítimos da aplicação.
 if(!$('mo-novo-ano')||!$('mo-novo-ano-body'))return false;
 if(window.currentUser?.role==='admin'){
  ['btn-concluir-ano','btn-concluir-ano-def'].forEach(id=>{
   const button=$(id);
   if(button){button.style.display='';button.disabled=false;button.style.pointerEvents='';}
  });
 }
 installed=true;
 return true;
}
function handleArchiveListClick(event){
 const button=event.target?.closest?.('#btn-consultar-arquivos-anuais');
 if(!button)return;
 event.preventDefault();
 event.stopImmediatePropagation();
 button.disabled=true;
 button.textContent='A consultar…';
 listArchives().catch(error=>window.toast?.(error.message||String(error),'error',7000))
  .finally(()=>{button.disabled=false;button.textContent='🗂️ Consultar Arquivos Anuais';});
}
function handleEntryClick(event){
 const button=event.target?.closest?.('#btn-concluir-ano, #btn-concluir-ano-def');
 if(!button)return;
 event.preventDefault();
 event.stopImmediatePropagation();
 open();
}
// Desactivar também as entradas globais do fluxo antigo, que alterava S.ano
// sem arquivo nem revisão administrativa.
window.mostrarConcluirAno=open;
window.executarNovoAno=function(){
 if(window.toast)window.toast('O encerramento antigo foi desactivado. Utilize o assistente de Gestão do Ano Lectivo.','warning',6000);
};
window.AcademicYearLifecycle={version:VERSION,analyze,open,persistResults,prepareIdentityReviews,resumeCurrentClosure,archiveCurrentClosure,listArchives,executeYearTransition,openNextAcademicYear,reopenCurrentClosure,rollbackYearTest,getLastAnalysis:()=>lastAnalysis,getLastClosureId:()=>lastClosureId};
// Listener delegado e em captura: continua funcional mesmo que outro módulo
// reconstrua os botões ou registe listeners antigos nos elementos originais.
document.addEventListener('click',handleEntryClick,true);
document.addEventListener('click',handleArchiveListClick,true);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});
else install();
window.addEventListener('sge-login-ok',()=>{installed=false;install();});
})();
