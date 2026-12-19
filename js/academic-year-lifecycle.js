/* Gestão segura do ciclo anual — análise e consolidação persistente dos resultados. */
(function(){
'use strict';
const VERSION='0.7.0';
let installed=false, pendingValidatedArchive=null, pendingValidatedArchiveId=null, lastAnalysis=null, lastClosureId=null, lastClosureSchoolYear=null, lastClosureNextYear=null, lastClosureVersion=null, lastClosureReopenReason=null, lastClosurePreviousStatus=null, lastClosureIsTest=false, reviewStarted=false, lastClosureStatus=null, lastArchiveBlob=null, lastArchiveMeta=null, lastTransitionSummary=null, lastPendingIdentityCount=null, lastPendingTransitionCount=null;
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
function buildSourceSnapshot(students,notes,councilDecisions){
 const byId=rows=>(rows||[]).slice().sort((a,b)=>String(a?.id||'').localeCompare(String(b?.id||'')));
 return JSON.stringify(stableSnapshotValue({
  students:byId(students),
  notes:byId(notes),
  council_decisions:Array.isArray(councilDecisions)?councilDecisions:[]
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
  const rows=students.map(student=>({student,result:classify(student,notesMap,year)}));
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
  const results=lastAnalysis.rows.map(({student,result})=>{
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
  host.innerHTML='<div class="alert a-in">A execução experimental foi revertida. Os dados operacionais e a configuração anterior foram restaurados; o ZIP do teste e a auditoria foram preservados.'+(lastArchiveMeta?' O arquivo está identificado como cópia experimental, não como arquivo final do ano.':'')+'</div>'+(lastArchiveMeta?'<button class="btn btn-s" id="ayl-download-archive">Descarregar ZIP experimental preservado</button>':'');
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
  host.innerHTML='<div class="alert a-in">Arquivo integral final verificado no Supabase · SHA-256: <code>'+esc(lastArchiveMeta.sha256)+'</code></div>'+
   '<button class="btn btn-s" id="ayl-download-archive">Descarregar cópia ZIP verificada</button>'+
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
  lastClosureStatus='transition_ready';
  reviewStarted=true;
  renderArchiveButton();
  if(window.toast)window.toast('Histórico Escolar e matrículas do novo ano criados. Finalistas não receberam nova matrícula.','success',7000);
  return result.data;
 }finally{
  if(button){button.disabled=false;button.textContent='Criar Histórico Escolar e matrículas de '+target;}
 }
}
async function downloadArchiveCopy(){
 if(!lastArchiveMeta)throw new Error('Metadados do arquivo não estão disponíveis.');
 let blob=lastArchiveBlob;
 if(!blob){
  const result=await rawClient().storage.from('academic-year-archives').download(lastArchiveMeta.storage_path);
  if(result.error)throw result.error;
  blob=result.data;
  const digest=await sha256Hex(blob);
  if(digest!==lastArchiveMeta.sha256||blob.size!==Number(lastArchiveMeta.file_size_bytes))throw new Error('A cópia descarregada não passou na verificação de integridade.');
  lastArchiveBlob=blob;
 }
 const url=URL.createObjectURL(blob),anchor=document.createElement('a');
 anchor.href=url;anchor.download=lastArchiveMeta.file_name;anchor.style.display='none';
 document.body.appendChild(anchor);anchor.click();anchor.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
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
  const [students,notes,certificateMeans,schoolSettings,yearConfig,historyLinks,historyImportsByYear]=await Promise.all([
   fetchAllRows(client,'alunos',q=>q.filter('data->>anoLectivo','eq',year)),
   fetchAllRows(client,'notas',q=>q.filter('data->>anoLectivo','eq',year)),
   fetchAllRows(client,'certificado_medias_ciclo',q=>q.eq('ano_lectivo',year),'aluno_id'),
   fetchAllRows(client,'school_settings'),
   fetchAllRows(client,'cfg',q=>q.eq('id','main')),
   fetchAllRows(client,'academic_history_student_links',q=>q.eq('current_school_year',year)),
   fetchAllRows(client,'academic_history_imports',q=>q.eq('source_school_year',year))
  ]);
  const historyStudentIds=Array.from(new Set([
   ...historyLinks.map(row=>row.academic_student_id),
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
  // O ZIP representa o estado arquivado, não o estado transitório anterior ao RPC de registo.
  const archivedClosure={...closure,status:'archived',archived_at:closure.archived_at||new Date().toISOString()};
  // Fotografia complementar: estrutura escolar, contas/perfis e comunicação institucional.
  // Nunca são exportadas credenciais, tokens ou sessões de auth.users.
  const [
   users,profiles,teacherPermissions,teachers,allCfg,configRows,
   schoolSettingsAll,announcements,chatAnnouncements,privateConversations,conversationMessages,
   operationalYear,operationalImports,operationalImportReviews,rosterBatches,rosterReviews,
   archivedImportRows,yearStatistics,testSnapshot
  ]=await Promise.all([
   fetchAllRows(client,'users'),
   fetchAllRows(client,'profiles'),
   fetchAllRows(client,'teacher_permissions'),
   fetchAllRows(client,'teachers'),
   fetchAllRows(client,'cfg'),
   fetchAllRows(client,'config'),
   fetchAllRows(client,'school_settings'),
   fetchAllRows(client,'comunicados_store'),
   fetchAllRows(client,'chat_comunicados'),
   fetchAllRows(client,'conversas_privadas'),
   fetchAllRows(client,'msgs_conversas'),
   fetchAllRows(client,'operational_academic_years',q=>q.eq('school_year',year),'school_year'),
   fetchAllRows(client,'operational_year_import_batches',q=>q.eq('school_year',year),'batch_id'),
   fetchAllRows(client,'operational_year_import_pending_reviews',q=>q.eq('school_year',year),'review_id'),
   fetchAllRows(client,'operational_year_roster_reconcile_batches',q=>q.eq('school_year',year),'batch_id'),
   fetchAllRows(client,'operational_year_roster_reconcile_pending_reviews',q=>q.eq('school_year',year),'review_id'),
   fetchAllRows(client,'academic_history_import_row_archive',q=>q.eq('source_school_year',year)),
   fetchAllRows(client,'estatisticas_escolares',q=>q.eq('ano_lectivo',year)),
   fetchAllRows(client,'academic_year_test_snapshots',q=>q.eq('closure_id',lastClosureId),'closure_id')
  ]);
  const rosterBatchIds=rosterBatches.map(row=>row.batch_id).filter(Boolean);
  const rosterItemsForYear=rosterBatchIds.length
   ? await fetchRowsByIds(client,'operational_year_roster_reconcile_items','batch_id',rosterBatchIds)
   : [];
  const restoreStudents=Array.from(new Map([...students,...nextYearStudents].map(row=>[String(row.id),row])).values());
  const payloads={
   'operacional/alunos.json':restoreStudents,
   'operacional/notas.json':notes,
   'operacional/medias-certificados.json':certificateMeans,
   'operacional/anos-operacionais.json':operationalYear,
   'operacional/lotes-importacao.json':operationalImports,
   'operacional/revisoes-importacao-pendentes.json':operationalImportReviews,
   'operacional/lotes-reconciliacao-turmas.json':rosterBatches,
   'operacional/itens-reconciliacao-turmas.json':rosterItemsForYear,
   'operacional/revisoes-reconciliacao-pendentes.json':rosterReviews,
   'operacional/arquivo-linhas-importacao-historica.json':archivedImportRows,
   'operacional/estatisticas-escolares.json':yearStatistics,
   'transicao/alunos-novo-ano.json':nextYearStudents,
   'escola/definicoes-escola.json':schoolSettings,
   'escola/configuracoes-ano.json':yearConfig,
   'escola/todas-configuracoes-escola.json':schoolSettingsAll,
   'escola/configuracoes-gerais.json':configRows,
   'escola/configuracoes-completas.json':allCfg,
   'utilizadores/registos-operacionais.json':users,
   'utilizadores/perfis-sem-credenciais.json':profiles,
   'utilizadores/permissoes-professores.json':teacherPermissions,
   'professores/registos-e-atribuicoes.json':teachers,
   'comunicacao/comunicados.json':announcements,
   'comunicacao/comunicados-chat.json':chatAnnouncements,
   'comunicacao/conversas-privadas.json':privateConversations,
   'comunicacao/mensagens-conversas.json':conversationMessages,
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
   'auditoria/historico-legado-relacionado.json':legacyAudit,
   'encerramento/processo.json':[archivedClosure],
   'encerramento/resultados.json':results,
   'encerramento/decisoes-conselho.json':councilDecisions,
   'encerramento/revisoes-identidade.json':identityReviews,
   'encerramento/transicoes.json':transitions,
   'encerramento/auditoria.json':yearAudit,
   'encerramento/fotografia-teste-reversivel.json':testSnapshot
  };
  const zip=new JSZip(),fileManifest=[],counts={};
  const readme='ARQUIVO INTEGRAL DO ANO LECTIVO '+year+'\n\nInclui dados operacionais, notas, decisões oficiais do Conselho, Histórico Escolar, matrículas, transições, professores, perfis e permissões, configurações, comunicação institucional e auditoria.\n\nOs perfis e permissões são exportados sem palavras-passe, tokens ou sessões; as contas de autenticação continuam geridas pelo Supabase Auth.\n\nOs ficheiros Excel originais não são guardados actualmente no Storage do sistema (storage_path ausente nas importações consultadas); são preservados os metadados, hashes e linhas interpretadas.\n\nA integridade de cada ficheiro é indicada no manifest.json. O SHA-256 do ZIP completo é registado no Supabase após upload e download de verificação.\n';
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
   is_test_archive:!!lastClosureIsTest,
   generated_at:new Date().toISOString(),
   generator:'SGE Academic Year Lifecycle '+VERSION,
   counts,
   files:fileManifest,
   next_year_students_count:nextYearStudents.length,
   included_domains:['alunos','notas','conselho','historico_escolar','transicao','professores','perfis_e_permissoes','configuracoes','comunicacao','auditoria'],
   credentials_included:false,
   auth_users_included:false,
   original_excel_files_included:false,
   original_excel_limitation:'Os registos academic_history_imports consultados não possuem storage_path; foram incluídos hashes, metadados e linhas interpretadas.'
  };
  zip.file('manifest.json',JSON.stringify(manifest,null,2));
  report('A comprimir e calcular SHA-256…');
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
  if(blob.size>104857600)throw new Error('O arquivo excede o limite de 100 MB do bucket privado ('+blob.size+' bytes).');
  const archiveSha=await sha256Hex(blob);
  const fileName='arquivo-ano-lectivo-'+String(year).replace(/[^A-Za-z0-9_-]+/g,'-')+'-v'+closure.closure_version+'.zip';
  const storagePath='closures/'+lastClosureId+'/'+archiveSha+'.zip';
  report('A enviar arquivo para o Storage privado…');
  const upload=await client.storage.from('academic-year-archives').upload(storagePath,blob,{
   contentType:'application/zip',cacheControl:'0',upsert:false
  });
  if(upload.error){
   const existing=await client.storage.from('academic-year-archives').download(storagePath);
   if(existing.error)throw upload.error;
   if(await sha256Hex(existing.data)!==archiveSha)throw new Error('Já existe um ficheiro com o mesmo caminho mas conteúdo diferente.');
  }
  report('A descarregar novamente para verificar integridade…');
  const verification=await client.storage.from('academic-year-archives').download(storagePath);
  if(verification.error)throw verification.error;
  const verifiedSha=await sha256Hex(verification.data);
  if(verifiedSha!==archiveSha||verification.data.size!==blob.size)throw new Error('O arquivo descarregado do Supabase não corresponde ao ZIP original.');
  report('Integridade confirmada. A registar o arquivo e a fechar esta versão…');
  const registered=await client.rpc('register_academic_year_archive',{
   p_closure_id:lastClosureId,
   p_storage_path:storagePath,
   p_file_name:fileName,
   p_sha256:archiveSha,
   p_file_size_bytes:blob.size,
   p_manifest:manifest
  });
  if(registered.error)throw registered.error;
  lastClosureStatus='archived';
  reviewStarted=false;
  lastArchiveBlob=blob;
  lastArchiveMeta={archive_id:registered.data?.archive_id,storage_path:storagePath,file_name:fileName,sha256:archiveSha,file_size_bytes:blob.size};
  renderArchiveButton();
  if(window.toast)window.toast('Arquivo anual criado, verificado e registado no Supabase.','success',6000);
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
const RESTORE_POINT_TABLES=[
 ['alunos','id'],['notas','id'],['users','id'],['profiles','id'],['teacher_permissions','id'],['teachers','id'],
 ['cfg','id'],['config','id'],['school_settings','id'],['historico','id'],['comunicados_store','id'],
 ['chat_comunicados','id'],['conversas_privadas','id'],['msgs_conversas','id'],
 ['academic_history_curricula','id'],['academic_history_curriculum_disciplines','id'],
 ['academic_history_students','id'],['academic_history_imports','id'],['academic_history_import_rows','id'],
 ['academic_history_student_links','id'],['academic_history_enrollments','id'],['academic_history_grades','id'],
 ['academic_history_audit_log','id'],['academic_year_closures','id'],['academic_year_results','id'],
 ['academic_year_identity_reviews','id'],['academic_year_transitions','id'],['academic_year_test_snapshots','closure_id'],
 ['academic_year_audit_log','id'],['academic_history_import_row_archive','id'],
 ['operational_academic_years','school_year'],['operational_year_import_batches','batch_id'],
 ['operational_year_import_pending_reviews','review_id'],['operational_year_roster_reconcile_batches','batch_id'],
 ['operational_year_roster_reconcile_items','id'],['operational_year_roster_reconcile_pending_reviews','review_id'],
 ['certificado_medias_ciclo','aluno_id'],['estatisticas_escolares','id']
];
const RESTORE_ARCHIVE_MAP=[
 ['alunos','operacional/alunos.json'],['notas','operacional/notas.json'],
 ['certificado_medias_ciclo','operacional/medias-certificados.json'],
 ['operational_academic_years','operacional/anos-operacionais.json'],
 ['operational_year_import_batches','operacional/lotes-importacao.json'],
 ['operational_year_import_pending_reviews','operacional/revisoes-importacao-pendentes.json'],
 ['operational_year_roster_reconcile_batches','operacional/lotes-reconciliacao-turmas.json'],
 ['operational_year_roster_reconcile_items','operacional/itens-reconciliacao-turmas.json'],
 ['operational_year_roster_reconcile_pending_reviews','operacional/revisoes-reconciliacao-pendentes.json'],
 ['academic_history_import_row_archive','operacional/arquivo-linhas-importacao-historica.json'],
 ['estatisticas_escolares','operacional/estatisticas-escolares.json'],
 ['school_settings','escola/todas-configuracoes-escola.json'],['config','escola/configuracoes-gerais.json'],
 ['cfg','escola/configuracoes-completas.json'],
 ['users','utilizadores/registos-operacionais.json'],['profiles','utilizadores/perfis-sem-credenciais.json'],
 ['teacher_permissions','utilizadores/permissoes-professores.json'],
 ['teachers','professores/registos-e-atribuicoes.json'],
 ['comunicados_store','comunicacao/comunicados.json'],['chat_comunicados','comunicacao/comunicados-chat.json'],
 ['conversas_privadas','comunicacao/conversas-privadas.json'],['msgs_conversas','comunicacao/mensagens-conversas.json'],
 ['academic_history_students','historico/identidades.json'],
 ['academic_history_student_links','historico/ligacoes-todos-os-anos.json'],
 ['academic_history_enrollments','historico/matriculas-todas-as-classes-e-anos.json'],
 ['academic_history_grades','historico/classificacoes.json'],
 ['academic_history_curricula','historico/curriculos.json'],
 ['academic_history_curriculum_disciplines','historico/disciplinas-curriculares.json'],
 ['academic_history_imports','historico/importacoes.json'],
 ['academic_history_import_rows','historico/linhas-importadas.json'],
 ['academic_history_audit_log','historico/auditoria-importacoes.json'],
 ['academic_year_closures','encerramento/processo.json'],
 ['academic_year_results','encerramento/resultados.json'],
 ['academic_year_identity_reviews','encerramento/revisoes-identidade.json'],
 ['academic_year_transitions','encerramento/transicoes.json'],
 ['academic_year_test_snapshots','encerramento/fotografia-teste-reversivel.json'],
 ['academic_year_audit_log','encerramento/auditoria.json'],
 ['historico','auditoria/historico-legado-relacionado.json']
];
async function buildRestorePointZip(client,schoolYear,restoreId,statusHost){
 const zip=new JSZip(),files=[];
 for(let i=0;i<RESTORE_POINT_TABLES.length;i++){
  const [table,order]=RESTORE_POINT_TABLES[i];
  if(statusHost)statusHost.textContent='A criar cópia prévia: '+table+' ('+(i+1)+'/'+RESTORE_POINT_TABLES.length+')…';
  const rows=await fetchAllRows(client,table,null,order);
  const path='tables/'+table+'.json',content=JSON.stringify(rows);
  const hash=await sha256Hex(content),bytes=new TextEncoder().encode(content);
  files.push({path,sha256:hash,size_bytes:bytes.byteLength,records:rows.length});
  zip.file(path,content);
 }
 const manifest={schema_version:'restore-point-1.0.0',restore_id:restoreId,created_at:new Date().toISOString(),active_school_year:String(window.S?.ano||''),restoring_school_year:schoolYear,credentials_included:false,auth_users_included:false,files};
 zip.file('manifest.json',JSON.stringify(manifest,null,2));
 const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
 if(blob.size>104857600)throw new Error('A cópia pré-restauro excede o limite de 100 MB do Storage ('+blob.size+' bytes). O restauro foi cancelado sem alterar dados.');
 return {blob,manifest};
}
async function stageArchiveForRestore(client,restoreId,checked,statusHost){
 const zip=checked.zip,manifest=checked.manifest;
 for(const [table,path] of RESTORE_ARCHIVE_MAP){
  const verifiedFile=checked.files.find(entry=>entry.path===path);
  if(!verifiedFile)throw new Error('O manifesto não valida o conteúdo obrigatório '+path+'.');
  const file=zip.file(path);
  if(!file)throw new Error('O arquivo não contém '+path+'.');
  const rows=JSON.parse(await file.async('string'));
  if(!Array.isArray(rows))throw new Error('O conteúdo de '+path+' não é uma lista de registos.');
  if(Number(verifiedFile.records)!==rows.length||Number(manifest.counts?.[path])!==rows.length){
   throw new Error('A quantidade de registos de '+path+' não corresponde ao manifesto.');
  }
  const chunks=Math.max(1,Math.ceil(rows.length/100));
  for(let index=0;index<chunks;index++){
   if(statusHost)statusHost.textContent='A preparar '+table+': bloco '+(index+1)+'/'+chunks+'…';
   const batch=rows.slice(index*100,(index+1)*100);
   const staged=await client.rpc('stage_academic_year_restore_chunk',{
    p_restore_id:restoreId,p_table_name:table,p_chunk_index:index,p_rows:batch
   });
   if(staged.error)throw new Error('Falha ao preparar '+table+': '+staged.error.message);
  }
 }
}
async function performArchiveRestore(checked,sourceArchiveId,label){
 assertAdmin();
 const manifest=checked?.manifest,blob=checked?.blob,zip=checked?.zip;
 if(!manifest||!zip||!(blob instanceof Blob))throw new Error('Arquivo validado incompleto.');
 if(manifest.schema_version!=='1.1.0')throw new Error('Este arquivo não contém o formato integral 1.1.0. Só é possível restaurar arquivos novos; os antigos podem ser exportados e consultados.');
 if(manifest.is_test_archive)throw new Error('Arquivos de teste reversível não podem ser usados como restauro oficial.');
 if(!manifest.closure_id||!manifest.school_year)throw new Error('O arquivo não identifica o Ano Lectivo e o processo de encerramento.');
 const accepted=window.confirm('RESTAURAR O ANO LECTIVO '+manifest.school_year+'?\n\nOs registos operacionais, matrículas, classificações e decisões desse ano serão substituídos pelos dados do arquivo. Os outros anos não serão eliminados. Será criada primeiro uma cópia prévia das tabelas e configurações actuais, sem credenciais Auth. Os perfis só serão repostos para contas Auth que ainda existam; contas eliminadas terão de ser recriadas separadamente. Durante a preparação, as gravações ficam temporariamente bloqueadas para todos os utilizadores. Antes de confirmar, garanta que todos os dispositivos estão online e sincronizados: a reposição invalida as caches e filas locais antigas, pelo que alterações offline ainda não enviadas podem perder-se. Esta operação é administrativa e ficará auditada.');
 if(!accepted)return null;
 const reason=window.prompt('Justificação obrigatória para o restauro (mínimo 10 caracteres):');
 if(reason===null)return null;
 if(String(reason).trim().length<10)throw new Error('A justificação deve ter pelo menos 10 caracteres.');
 const host=$('ayl-import-validation');
 const report=message=>{if(host)host.insertAdjacentHTML('beforeend','<div class="muted" style="font-size:12px;margin-top:8px">'+esc(message)+'</div>');};
 const client=rawClient(),sourceSha=await sha256Hex(blob);
 const syncApi=window.SGESync;
 if(!syncApi||typeof syncApi.prepararRestauro!=='function'||typeof syncApi.finalizarRestauro!=='function')throw new Error('O módulo de sincronização ainda não suporta restauro. Actualize a aplicação e tente novamente.');
 let restoreId=null,restorePointPath=null,restorePointSha=null,syncPaused=false,restoreApplied=false;
 try{
  report('A sincronizar as alterações locais e a pausar a sincronização…');
  await syncApi.prepararRestauro();
  syncPaused=true;
  report('A registar o processo de restauro…');
  const begun=await client.rpc('begin_academic_year_restore',{
   p_source_archive_id:sourceArchiveId||null,p_school_year:String(manifest.school_year),
   p_closure_id:manifest.closure_id,p_source_sha256:sourceSha,p_manifest:manifest,p_reason:String(reason).trim()
  });
  if(begun.error)throw begun.error;
  restoreId=begun.data;
  if(!restoreId)throw new Error('O Supabase não devolveu o identificador do restauro.');

  const point=await buildRestorePointZip(client,manifest.school_year,restoreId,host);
  restorePointSha=await sha256Hex(point.blob);
  restorePointPath='restore-points/'+restoreId+'/'+restorePointSha+'.zip';
  report('A guardar a cópia pré-restauro no Storage privado…');
  const upload=await client.storage.from('academic-year-archives').upload(restorePointPath,point.blob,{
   contentType:'application/zip',cacheControl:'0',upsert:false
  });
  if(upload.error)throw upload.error;
  const verification=await client.storage.from('academic-year-archives').download(restorePointPath);
  if(verification.error)throw verification.error;
  if(await sha256Hex(verification.data)!==restorePointSha||verification.data.size!==point.blob.size)throw new Error('A cópia pré-restauro não passou na verificação SHA-256.');
  const attached=await client.rpc('attach_academic_year_restore_point',{
   p_restore_id:restoreId,p_storage_path:restorePointPath,p_sha256:restorePointSha,
   p_file_size_bytes:point.blob.size,p_manifest:point.manifest
  });
  if(attached.error)throw attached.error;

  await stageArchiveForRestore(client,restoreId,checked,host);
  report('Dados preparados. A executar a reposição transaccional do Ano Lectivo…');
  const applied=await client.rpc('apply_academic_year_restore',{p_restore_id:restoreId});
  if(applied.error)throw applied.error;
  restoreApplied=true;
  report('Dados restaurados no Supabase. A limpar e reidratar a cache local…');
  await syncApi.finalizarRestauro(manifest.school_year);
  syncPaused=false;
  report('Restauro concluído. Cópia prévia: '+restorePointPath+' · SHA-256: '+restorePointSha);
  if(window.toast)window.toast('Ano Lectivo '+manifest.school_year+' restaurado. A aplicação será actualizada.','success',8000);
  window.setTimeout(()=>window.location.reload(),1800);
  return applied.data;
 }catch(error){
  let restoreCancelled=!restoreId,cancelError=null;
  if(restoreId&&!restoreApplied){
   const cancelled=await client.rpc('cancel_academic_year_restore',{
    p_restore_id:restoreId,p_reason:'Restauro interrompido: '+(error.message||String(error))
   });
   if(cancelled.error)cancelError=cancelled.error;
   else if(cancelled.data==='applied')restoreApplied=true;
   else restoreCancelled=true;
  }
  if(syncPaused&&restoreApplied){
   try{await syncApi.finalizarRestauro(manifest.school_year);syncPaused=false;}
   catch(syncError){report('O Supabase já recebeu o restauro, mas a cache local não terminou de actualizar: '+(syncError.message||String(syncError))+'. A sincronização permanece em pausa.');}
  }else if(syncPaused&&restoreCancelled){
   try{await syncApi.cancelarRestauro();syncPaused=false;}
   catch(syncError){report('A sincronização local não conseguiu retomar automaticamente: '+(syncError.message||String(syncError)));}
  }else if(syncPaused&&cancelError){
   report('Não foi possível confirmar se o restauro foi aplicado ou cancelado. A sincronização deste dispositivo permanece em pausa para evitar sobrescrever dados. Verifique o histórico de restauros.');
  }
  const stateLabel=restoreApplied?'Restauro aplicado no Supabase. ':cancelError?'Estado do restauro por confirmar. ':'Restauro não aplicado.';
  report(stateLabel+'Processo: '+(restoreId||'não iniciado')+'. '+(restorePointPath?'Cópia prévia guardada: '+restorePointPath+' · SHA-256: '+restorePointSha+'. ':'A cópia prévia ainda não foi criada. ')+(error.message||String(error)));
  throw error;
 }
}
async function restoreArchiveRecord(archiveId){
 assertAdmin();
 const client=rawClient();
 const result=await client.from('academic_year_archives').select('*').eq('id',archiveId).maybeSingle();
 if(result.error)throw result.error;
 if(!result.data||result.data.archive_status!=='verified')throw new Error('Arquivo não encontrado ou ainda não verificado.');
 const downloaded=await client.storage.from(result.data.storage_bucket||'academic-year-archives').download(result.data.storage_path);
 if(downloaded.error)throw downloaded.error;
 const checked=await validateArchiveBlob(downloaded.data,result.data.sha256);
 if(downloaded.data.size!==Number(result.data.file_size_bytes))throw new Error('O tamanho do ZIP não corresponde aos metadados registados.');
 renderArchiveValidation(checked,result.data.file_name,archiveId);
 return performArchiveRestore(checked,archiveId,result.data.file_name);
}
async function validateArchiveBlob(blob,expectedSha){
 if(!(blob instanceof Blob)||!blob.size)throw new Error('Ficheiro de arquivo vazio ou inválido.');
 const archiveSha256=await sha256Hex(blob);
 if(expectedSha&&archiveSha256!==String(expectedSha).toLowerCase())throw new Error('SHA-256 do ZIP não corresponde ao registo do Supabase.');
 if(!window.JSZip)throw new Error('Biblioteca JSZip indisponível. Não é possível validar o arquivo.');
 const zip=await window.JSZip.loadAsync(blob);
 const manifestFile=zip.file('manifest.json');
 if(!manifestFile)throw new Error('Arquivo inválido: manifest.json em falta.');
 const manifest=JSON.parse(await manifestFile.async('string'));
 if(!manifest||!manifest.schema_version||!Array.isArray(manifest.files)||!manifest.school_year)throw new Error('Manifesto incompleto ou incompatível.');
 const verified=[];
 for(const entry of manifest.files){
  if(!entry||typeof entry.path!=='string'||!/^[0-9a-f]{64}$/i.test(String(entry.sha256||'')))throw new Error('Manifesto contém uma referência de ficheiro inválida.');
  const file=zip.file(entry.path);
  if(!file)throw new Error('Ficheiro em falta no ZIP: '+entry.path);
  const content=await file.async('string');
  const digest=await sha256Hex(content);
  if(digest!==entry.sha256.toLowerCase())throw new Error('Integridade falhou em '+entry.path+'.');
  verified.push({path:entry.path,records:Number(entry.records||0),size:Number(entry.size_bytes||0),size_bytes:Number(entry.size_bytes||0),sha256:digest});
 }
 return {manifest,files:verified,zip,blob,archiveSha256};
}
function renderArchiveValidation(result,label,sourceArchiveId=null){
 const host=$('ayl-import-validation');if(!host)return;
 const m=result.manifest;
 pendingValidatedArchive=result;
 pendingValidatedArchiveId=sourceArchiveId;
 host.innerHTML='<div class="alert a-ok"><strong>Arquivo validado</strong> · '+esc(label||'Ficheiro local')+'<br>Ano Lectivo: '+esc(m.school_year)+' · Versão: '+esc(m.schema_version)+' · Processo: '+esc(m.closure_version||'—')+' · Ficheiros verificados: '+result.files.length+'<br><span style="font-size:11px;word-break:break-all">SHA-256: '+esc(result.archiveSha256||'')+'</span></div>'+
  '<div class="tbl-wrap"><table><thead><tr><th>Conteúdo</th><th>Registos</th></tr></thead><tbody>'+
  result.files.map(f=>'<tr><td>'+esc(f.path)+'</td><td>'+Number(f.records||0)+'</td></tr>').join('')+
  '</tbody></table></div>'+
  '<details style="margin-top:8px"><summary>Ver hashes SHA-256 dos ficheiros</summary><div class="tbl-wrap"><table><thead><tr><th>Ficheiro</th><th>Bytes</th><th>SHA-256</th></tr></thead><tbody>'+
  result.files.map(f=>'<tr><td>'+esc(f.path)+'</td><td>'+Number(f.size_bytes||0)+'</td><td style="font-size:10px;word-break:break-all">'+esc(f.sha256||'')+'</td></tr>').join('')+
  '</tbody></table></div></details>'+
  (m.schema_version==='1.1.0'&&!m.is_test_archive?'<div style="margin-top:10px"><button class="btn btn-p btn-sm" type="button" id="ayl-restore-validated">↻ Restaurar este Ano Lectivo</button><div id="ayl-restore-progress" class="muted" style="font-size:12px;margin-top:7px">Antes da reposição será criada e verificada uma cópia das tabelas e configurações actuais, sem credenciais Auth.</div></div>':'<div class="alert a-w" style="margin-top:10px">'+(m.is_test_archive?'Arquivo de teste reversível: pode ser consultado e exportado, mas não usado como restauro oficial.':'Este formato pode ser consultado e exportado, mas não contém todos os dados necessários ao restauro integral.')+'</div>');
 $('ayl-restore-validated')?.addEventListener('click',async event=>{
  const button=event.currentTarget,status=$('ayl-restore-progress');
  button.disabled=true;button.textContent='A preparar restauro…';
  try{await performArchiveRestore(pendingValidatedArchive,pendingValidatedArchiveId,label);}
  catch(error){if(status)status.textContent='Restauro não concluído: '+(error.message||String(error));window.toast?.(error.message||String(error),'error',9000);}
  finally{button.disabled=false;button.textContent='↻ Restaurar este Ano Lectivo';}
 });
}
async function downloadArchiveRecord(archiveId){
 assertAdmin();
 const client=rawClient();
 const result=await client.from('academic_year_archives').select('*').eq('id',archiveId).maybeSingle();
 if(result.error)throw result.error;
 if(!result.data||result.data.archive_status!=='verified')throw new Error('Arquivo não encontrado ou ainda não verificado.');
 const downloaded=await client.storage.from(result.data.storage_bucket||'academic-year-archives').download(result.data.storage_path);
 if(downloaded.error)throw downloaded.error;
 const checked=await validateArchiveBlob(downloaded.data,result.data.sha256);
 if(downloaded.data.size!==Number(result.data.file_size_bytes))throw new Error('O tamanho do ZIP não corresponde aos metadados registados.');
 const url=URL.createObjectURL(downloaded.data),a=document.createElement('a');
 a.href=url;a.download=result.data.file_name||'arquivo-ano-lectivo.zip';a.style.display='none';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 renderArchiveValidation(checked,result.data.file_name,archiveId);
}
async function downloadArchiveJsonRecord(archiveId){
 assertAdmin();
 const client=rawClient();
 const result=await client.from('academic_year_archives').select('*').eq('id',archiveId).maybeSingle();
 if(result.error)throw result.error;
 if(!result.data||result.data.archive_status!=='verified')throw new Error('Arquivo não encontrado ou ainda não verificado.');
 const downloaded=await client.storage.from(result.data.storage_bucket||'academic-year-archives').download(result.data.storage_path);
 if(downloaded.error)throw downloaded.error;
 const checked=await validateArchiveBlob(downloaded.data,result.data.sha256);
 if(downloaded.data.size!==Number(result.data.file_size_bytes))throw new Error('O tamanho do ZIP não corresponde aos metadados registados.');
 const files={};
 for(const entry of checked.manifest.files||[]){
  const file=checked.zip.file(entry.path);if(!file)throw new Error('Ficheiro em falta: '+entry.path);
  files[entry.path]=await file.async('string');
 }
 const jsonBlob=new Blob([JSON.stringify({format:'SGE_ARCHIVE_JSON_1.1',manifest:checked.manifest,files})],{type:'application/json;charset=utf-8'});
 if(jsonBlob.size>104857600)throw new Error('O JSON completo excede 100 MB. Utilize a exportação ZIP, que é mais compacta.');
 const url=URL.createObjectURL(jsonBlob),a=document.createElement('a');
 a.href=url;a.download=String(result.data.file_name||'arquivo-ano-lectivo.zip').replace(/\.zip$/i,'.json');
 a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 renderArchiveValidation(checked,result.data.file_name,archiveId);
}
async function downloadRestorePointRecord(restoreId){
 assertAdmin();
 const client=rawClient();
 const result=await client.from('academic_year_restore_jobs').select('*').eq('id',restoreId).maybeSingle();
 if(result.error)throw result.error;
 const job=result.data;
 if(!job?.restore_point_storage_path||!job.restore_point_sha256)throw new Error('A cópia pré-restauro ainda não está disponível.');
 const downloaded=await client.storage.from('academic-year-archives').download(job.restore_point_storage_path);
 if(downloaded.error)throw downloaded.error;
 if(await sha256Hex(downloaded.data)!==job.restore_point_sha256||downloaded.data.size!==Number(job.restore_point_size_bytes))throw new Error('A cópia pré-restauro não passou na verificação de integridade.');
 const zip=await window.JSZip.loadAsync(downloaded.data),mf=zip.file('manifest.json');
 if(!mf)throw new Error('Manifesto da cópia pré-restauro em falta.');
 const manifest=JSON.parse(await mf.async('string'));
 for(const entry of manifest.files||[]){
  const file=zip.file(entry.path);if(!file)throw new Error('Ficheiro em falta: '+entry.path);
  if(await sha256Hex(await file.async('string'))!==entry.sha256)throw new Error('Hash inválido em '+entry.path+'.');
 }
 const url=URL.createObjectURL(downloaded.data),a=document.createElement('a');
 a.href=url;a.download='copia-pre-restauro-'+String(job.school_year).replace(/[^A-Za-z0-9_-]+/g,'-')+'-'+restoreId+'.zip';
 a.style.display='none';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function cancelRestoreRecord(restoreId){
 assertAdmin();
 const reason=window.prompt('Justificação para cancelar o processo de restauro (mínimo 10 caracteres):');
 if(reason===null)return null;
 if(String(reason).trim().length<10)throw new Error('A justificação deve ter pelo menos 10 caracteres.');
 const result=await rawClient().rpc('cancel_academic_year_restore',{
  p_restore_id:restoreId,p_reason:String(reason).trim()
 });
 if(result.error)throw result.error;
 if(result.data==='applied'){
  const job=await rawClient().from('academic_year_restore_jobs').select('school_year').eq('id',restoreId).maybeSingle();
  if(!job.error&&job.data)await window.SGESync?.finalizarRestauro?.(job.data.school_year);
  window.toast?.('Este restauro já foi aplicado; a cache local foi actualizada.','warning',7000);
  window.setTimeout(()=>window.location.reload(),1200);
 }else{
  await window.SGESync?.cancelarRestauro?.();
  window.toast?.('Processo de restauro cancelado. As gravações foram desbloqueadas.','success',6000);
 }
 await loadRestoreHistory();
 return result.data;
}
async function loadRestoreHistory(){
 const host=$('ayl-restore-history');if(!host)return;
 try{
  const jobs=await fetchAllRows(rawClient(),'academic_year_restore_jobs',null,'created_at');
  jobs.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  host.innerHTML='<h5 style="margin:14px 0 7px">Cópias criadas antes dos restauros</h5>'+
   (jobs.length?'<div class="tbl-wrap"><table><thead><tr><th>Ano</th><th>Estado</th><th>Data</th><th>Cópia anterior</th></tr></thead><tbody>'+
   jobs.map(job=>'<tr><td>'+esc(job.school_year)+'</td><td>'+esc(job.status)+'</td><td>'+esc(job.created_at||'—')+'</td><td>'+(job.restore_point_storage_path?'<button class="btn btn-s btn-sm" type="button" data-ayl-restore-point="'+esc(job.id)+'">Descarregar e verificar</button>':'Ainda não criada')+(job.status==='staging'?' <button class="btn btn-s btn-sm" type="button" data-ayl-restore-cancel="'+esc(job.id)+'">Cancelar</button>':'')+'</td></tr>').join('')+
   '</tbody></table></div>':'<div class="muted">Ainda não foram executados restauros.</div>');
  host.querySelectorAll('[data-ayl-restore-point]').forEach(button=>button.addEventListener('click',()=>{
   button.disabled=true;button.textContent='A verificar…';
   downloadRestorePointRecord(button.dataset.aylRestorePoint).catch(error=>window.toast?.(error.message||String(error),'error',8000)).finally(()=>{button.disabled=false;button.textContent='Descarregar e verificar';});
  }));
  host.querySelectorAll('[data-ayl-restore-cancel]').forEach(button=>button.addEventListener('click',()=>{
   button.disabled=true;button.textContent='A cancelar…';
   cancelRestoreRecord(button.dataset.aylRestoreCancel).catch(error=>window.toast?.(error.message||String(error),'error',8000)).finally(()=>{button.disabled=false;button.textContent='Cancelar';});
  }));
 }catch(error){
  host.innerHTML='<div class="muted" style="font-size:12px">Histórico de cópias pré-restauro disponível depois de aplicar a migração do módulo.</div>';
 }
}
async function loadArchiveManager(){
 const host=$('ayl-archive-list');if(!host)return;
 host.innerHTML='<div class="muted">A consultar arquivos no Supabase…</div>';
 try{
  const client=rawClient();
  const [archives,closures]=await Promise.all([
   fetchAllRows(client,'academic_year_archives',q=>q.eq('archive_status','verified')),
   fetchAllRows(client,'academic_year_closures')
  ]);
  const years=new Map(closures.map(c=>[String(c.id),c]));
  archives.sort((a,b)=>String(b.uploaded_at||'').localeCompare(String(a.uploaded_at||'')));
  host.innerHTML=archives.length?'<div class="tbl-wrap"><table><thead><tr><th>Ano Lectivo</th><th>Versão</th><th>Tipo</th><th>Ficheiro</th><th>Data</th><th>Acção</th></tr></thead><tbody>'+
   archives.map(a=>{const c=years.get(String(a.closure_id))||{};return '<tr><td>'+esc(c.school_year||'—')+'</td><td>'+Number(c.closure_version||0)+'</td><td>'+(a.is_test_archive?'Teste reversível':'Final')+'</td><td>'+esc(a.file_name||'ZIP')+'</td><td>'+esc(a.verified_at||a.uploaded_at||'—')+'</td><td><button class="btn btn-s btn-sm" type="button" data-ayl-archive-download="'+esc(a.id)+'">Verificar / Exportar ZIP</button><button class="btn btn-s btn-sm" type="button" data-ayl-archive-json="'+esc(a.id)+'">Exportar JSON</button>'+(a.is_test_archive?'<button class="btn btn-p btn-sm" type="button" disabled>Teste · sem restauro</button>':'<button class="btn btn-p btn-sm" type="button" data-ayl-archive-restore="'+esc(a.id)+'">Restaurar</button>')+'</td></tr>';}).join('')+
   '</tbody></table></div>':'<div class="muted">Ainda não existem arquivos anuais verificados no Supabase.</div>';
  host.querySelectorAll('[data-ayl-archive-download]').forEach(button=>button.addEventListener('click',()=>{
   button.disabled=true;button.textContent='A verificar…';
   downloadArchiveRecord(button.dataset.aylArchiveDownload).catch(error=>window.toast?.(error.message||String(error),'error',8000)).finally(()=>{button.disabled=false;button.textContent='Verificar / Exportar ZIP';});
  }));
  host.querySelectorAll('[data-ayl-archive-json]').forEach(button=>button.addEventListener('click',()=>{
   button.disabled=true;button.textContent='A preparar JSON…';
   downloadArchiveJsonRecord(button.dataset.aylArchiveJson).catch(error=>window.toast?.(error.message||String(error),'error',8000)).finally(()=>{button.disabled=false;button.textContent='Exportar JSON';});
  }));
  host.querySelectorAll('[data-ayl-archive-restore]').forEach(button=>button.addEventListener('click',()=>{
   button.disabled=true;button.textContent='A preparar…';
   restoreArchiveRecord(button.dataset.aylArchiveRestore).catch(error=>window.toast?.(error.message||String(error),'error',9000)).finally(()=>{button.disabled=false;button.textContent='Restaurar';});
  }));
 }catch(error){host.innerHTML='<div class="alert a-w">Não foi possível consultar os arquivos: '+esc(error.message||String(error))+'</div>';}
}
function renderLegacyBackupPreview(data,label){
 const host=$('ayl-import-validation');if(!host)return;
 const counts={alunos:Array.isArray(data.alunos)?data.alunos.length:0,notas:Array.isArray(data.notas)?data.notas.length:0,users:Array.isArray(data.users)?data.users.length:0,settings:data.settings&&typeof data.settings==='object'?Object.keys(data.settings).length:0};
 host.innerHTML='<div class="alert a-w"><strong>Backup JSON legado detectado</strong> · '+esc(label)+'<br>Versão: '+esc(data.v??'desconhecida')+' · Ano Lectivo: '+esc(data.anoLectivo||data.ano||'não identificado')+'</div>'+
  '<div class="tbl-wrap"><table><thead><tr><th>Conteúdo</th><th>Registos/chaves</th></tr></thead><tbody>'+
  Object.entries(counts).map(([key,value])=>'<tr><td>'+esc(key)+'</td><td>'+value+'</td></tr>').join('')+
  '</tbody></table></div><div class="muted" style="font-size:12px;margin-top:8px">Este formato antigo não contém Histórico Escolar, decisões do Conselho, atribuições completas, auditoria nem todos os dados do Supabase. Pode ser consultado, mas não será aceite para um restauro integral. Utilize um arquivo ZIP anual 1.1.0.</div>';
 pendingValidatedArchive=null;pendingValidatedArchiveId=null;
}
function bindArchiveManager(){
 $('ayl-refresh-archives')?.addEventListener('click',()=>loadArchiveManager());
 $('ayl-import-archive-file')?.addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  const host=$('ayl-import-validation');if(host)host.textContent='A validar ZIP e hashes internos…';
  pendingValidatedArchive=null;pendingValidatedArchiveId=null;
  try{
   if(file.name.toLowerCase().endsWith('.json')||file.type==='application/json'){
    const parsed=JSON.parse(await file.text());
    if(parsed?.format==='SGE_ARCHIVE_JSON_1.1'&&parsed.manifest&&parsed.files&&typeof parsed.files==='object'){
     if(!window.JSZip)throw new Error('A biblioteca ZIP não está disponível nesta versão da aplicação.');
     const zip=new window.JSZip();
     for(const entry of parsed.manifest.files||[]){
      const content=parsed.files[entry.path];
      if(typeof content!=='string')throw new Error('Conteúdo em falta no JSON: '+entry.path);
      zip.file(entry.path,content);
     }
     zip.file('manifest.json',JSON.stringify(parsed.manifest,null,2));
     const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
     const checked=await validateArchiveBlob(blob);
     renderArchiveValidation(checked,file.name);
    }else if(parsed&&Number(parsed.v)===4&&Array.isArray(parsed.alunos)&&Array.isArray(parsed.notas)){
     renderLegacyBackupPreview(parsed,file.name);
    }else throw new Error('JSON não reconhecido como arquivo SGE completo ou backup legado.');
   }else{
    const checked=await validateArchiveBlob(file);renderArchiveValidation(checked,file.name);
   }
  }catch(error){if(host)host.innerHTML='<div class="alert a-w">Arquivo rejeitado: '+esc(error.message||String(error))+'</div>';}
  finally{event.target.value='';}
 });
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
   '<section class="card" style="padding:12px;margin:12px 0"><h4 style="margin:0 0 8px">📦 Arquivos e cópias de segurança</h4><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn btn-s btn-sm" id="ayl-refresh-archives" type="button">Actualizar lista</button><label class="btn btn-s btn-sm" for="ayl-import-archive-file">Importar ZIP/JSON</label><input id="ayl-import-archive-file" type="file" accept=".zip,.json,application/zip,application/json" style="display:none"></div><div id="ayl-archive-list" style="margin-top:10px"></div><div id="ayl-restore-history" style="margin-top:10px"></div><div id="ayl-import-validation" style="margin-top:10px"></div></section>'+
   '<div id="ayl-analysis-result"></div><div id="ayl-archive-action"></div>';
  bindArchiveManager();
  loadArchiveManager();
  loadRestoreHistory();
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
window.AcademicYearLifecycle={version:VERSION,analyze,open,persistResults,prepareIdentityReviews,resumeCurrentClosure,archiveCurrentClosure,executeYearTransition,openNextAcademicYear,reopenCurrentClosure,rollbackYearTest,getLastAnalysis:()=>lastAnalysis,getLastClosureId:()=>lastClosureId};
// Listener delegado e em captura: continua funcional mesmo que outro módulo
// reconstrua os botões ou registe listeners antigos nos elementos originais.
document.addEventListener('click',handleEntryClick,true);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});
else install();
window.addEventListener('sge-login-ok',()=>{installed=false;install();});
})();
