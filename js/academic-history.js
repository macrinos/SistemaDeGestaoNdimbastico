/* SGE — Histórico Escolar Central: importação, revisão, gravação e consulta.
 * Usa Supabase Auth/RLS através do cliente autenticado já inicializado pelo SGE.
 */
(function(){
'use strict';
const VERSION='academic-history-ui/1.8.2-grade-values-only';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sb=()=>window._SB&&window._SB._client;
const api=()=>window.AcademicHistory;
const toast=(m,t)=>window.toast?window.toast(m,t):window.alert(m);
const matching=()=>window.AcademicHistoryMatching;
const classNames={'7':'7.ª Classe','8':'8.ª Classe','9':'9.ª Classe','EJA1':'1.º Ano EJA','EJA2':'2.º Ano EJA'};
const disciplineNames={
 lingua_portuguesa:'Língua Portuguesa',lingua_estrangeira:'Língua Estrangeira',
 matematica:'Matemática',biologia:'Biologia',fisica:'Física',quimica:'Química',
 geografia:'Geografia',historia:'História',educacao_fisica:'Educação Física',
 educacao_moral_civica:'E.M.C',educacao_visual_plastica:'E.V.P',
 educacao_fisica:'Ed. Física',educacao_laboral:'Ed. Laboral',educacao_laboral_empreendedorismo:'Ed. Laboral'
};
function canManageHistory(){
 const u=window.currentUser||{},roles=[u.profileRole,u.role].map(role=>String(role||'').toLowerCase());
 return roles.some(role=>role==='admin'||['chefe_secretaria','secretario_administrativo','secretario_pedagogico'].includes(role));
}
function canReadTermHistory(student){
 if(canManageHistory())return true;
 const u=window.currentUser||{},roles=[u.role,u.profileRole].map(role=>String(role||'').toLowerCase());
 return !roles.includes('admin')&&roles.includes('teacher')&&!!student
  &&typeof window._sgeTeacherCanAccessDirectorTab==='function'
  &&window._sgeTeacherCanAccessDirectorTab('termos')
  &&typeof window._sgeTeacherIsDirectorOfClass==='function'
  &&window._sgeTeacherIsDirectorOfClass(normalizeTermClassCode(student.classe),student.turma);
}
function invalidateStudentHistoryCacheForCurrentUser(){
 const userId=String(window.currentUser&&window.currentUser.id||'anonymous').replace(/[^a-zA-Z0-9_-]/g,'_');
 try{
  const key=window._sgeProjectStorageKey('sge_academic_history_sync_generation')+':'+userId;
  const current=Number(localStorage.getItem(key)||'0');
  localStorage.setItem(key,String(Number.isFinite(current)?current+1:Date.now()));
 }catch(_){}
 studentHistoryMemoryCache.clear();
}
const WRITE_RPCS = new Set([
 'create_academic_history_import',
 'stage_academic_history_rows',
 'replace_academic_history_import_with_rows',
 'review_academic_history_row',
 'review_academic_history_rows_bulk',
 'commit_academic_history_import_ready_rows',
 'delete_academic_history_import_pending',
 'save_manual_academic_history_term'
]);
async function rpc(name,args){
 const client=sb();
 if(!client) throw new Error('A ligação autenticada ao Supabase ainda não está pronta.');
 if(WRITE_RPCS.has(name)){
  const {error:permissionError}=await client.rpc('sge_check_log_operation',{p_operation:'academic_history_write'});
  if(permissionError) throw new Error(permissionError.message||'A gestão do Histórico Escolar foi bloqueada pelo Administrador VIP.');
 }
 const {data,error}=await client.rpc(name,args||{});
 if(error) throw new Error(error.message||('Falha em '+name));
 if(name==='commit_academic_history_import_ready_rows'||name==='save_manual_academic_history_term')invalidateStudentHistoryCacheForCurrentUser();
 return data;
}
function currentYear(){return (window.S&&window.S.ano)||'';}

/**
 * Obtém a lista actual directamente da tabela Supabase (fonte de verdade).
 * A tabela guarda os campos em public.alunos.data (JSONB) e o REST limita
 * cada resposta; por isso a leitura é paginada até esgotar os resultados.
 * Offline, usa a cache local mas marca-a como incompleta para nunca rejeitar
 * automaticamente alunos apenas porque ainda não foram sincronizados.
 */
let currentRosterCache=null;
let currentRosterLoad=null;
async function loadCurrentRosterForMatching(){
 const year=currentYear();
 if(currentRosterCache&&currentRosterCache.year===year)return currentRosterCache.result;
 if(currentRosterLoad&&currentRosterLoad.year===year)return currentRosterLoad.promise;
 const promise=loadCurrentRosterForMatchingUncached().then(result=>{
  if(result.source==='supabase')currentRosterCache={year,result};
  return result;
 }).finally(()=>{
  if(currentRosterLoad&&currentRosterLoad.promise===promise)currentRosterLoad=null;
 });
 currentRosterLoad={year,promise};
 return promise;
}
async function loadCurrentRosterForMatchingUncached(){
 const year=currentYear();
 const readLocal=async()=>{
  const local=await window.dbAll('alunos');
  return (Array.isArray(local)?local:[])
   .map(record=>matching().unwrapCurrentStudentRecord(record))
   .filter(student=>student&&(!year||String(student.anoLectivo||student.ano||'')===String(year)));
 };
 const client=window._SB&&window._SB._client;
 const online=navigator.onLine!==false&&!window.__SGE_OFFLINE_MODE;
 if(online&&client&&typeof client.from==='function'){
  try{
   const pageSize=1000,remote=[];
   let expectedCount=null;
   for(let from=0;;from+=pageSize){
    let query=client.from('alunos').select('id,data',{count:'exact'}).order('id',{ascending:true});
    if(year)query=query.filter('data->>anoLectivo','eq',year);
    const {data,error,count}=await query.range(from,from+pageSize-1);
    if(error)throw error;
    if(expectedCount===null&&Number.isFinite(count))expectedCount=count;
    const page=Array.isArray(data)?data:[];
    page.forEach(record=>{
     const student=matching().unwrapCurrentStudentRecord(record);
     if(student&&(!year||String(student.anoLectivo||'')===String(year)))remote.push(student);
    });
    if(page.length<pageSize)break;
   }
   // Verificar se a paginação trouxe todos os registos visíveis por RLS.
   if(expectedCount!==null&&remote.length!==expectedCount)throw new Error('A consulta devolveu '+remote.length+' de '+expectedCount+' alunos visíveis; lista incompleta.');
   // Uma resposta vazia não prova que a escola não tem alunos: pode resultar
   // de RLS ou de um filtro/ano incorrecto. Nunca rejeitar por essa ausência.
   if(remote.length===0)return {roster:await readLocal(),complete:false,source:'local-cache-after-empty-supabase'};
   return {roster:remote,complete:true,source:'supabase'};
  }catch(error){
   console.error('[Histórico Escolar] Consulta remota da lista actual falhou; a cache será usada apenas para revisão, nunca para rejeição automática.',error);
   return {roster:await readLocal(),complete:false,source:'local-cache-after-supabase-error',error:String(error.message||error)};
  }
 }
 return {roster:await readLocal(),complete:false,source:'local-cache'};
}
function normalizeStudent(a){
 const m=matching();
 return {
  id:String(a.id||''),process_number:String(a.processo||a.process_number||''),
  process_number_normalized:m.normalizeProcessNumber(a.processo||a.process_number||''),
  full_name:String(a.nome||a.full_name||''),
  full_name_normalized:m.normalizeStudentName(a.nome||a.full_name||''),
  birth_date:a.dnasc||a.birth_date||null,sex:a.sexo||a.sex||null
 };
}
function metadataFromFile(file,defaults){
 const inferred=window.AcademicHistoryXLSM.inferMetadata(file.name);
 return {
  ...inferred,
  source_class_code:inferred.source_class_code||defaults.classCode,
  source_school_year:inferred.source_school_year||defaults.schoolYear,
  source_group:inferred.source_group||defaults.group||'',
  source_shift:inferred.source_shift||defaults.shift||''
 };
}
async function sha256(buffer){
 if(!crypto||!crypto.subtle) throw new Error('Este navegador não permite calcular SHA-256. Use uma versão actualizada do Chrome/Edge em HTTPS.');
 const digest=await crypto.subtle.digest('SHA-256',buffer);
 return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function importFiles(files){
 if(!canManageHistory()) throw new Error('Apenas a Administração ou a Secretaria podem importar históricos.');
 if(!window.XLSX||!window.AcademicHistoryXLSM) throw new Error('O leitor XLSM ainda não carregou. Actualize a página.');
 const defaults={
  classCode:$('ah-default-class')?.value||'',
  schoolYear:$('ah-default-year')?.value.trim()||'',
  group:$('ah-default-group')?.value.trim()||'',
  shift:$('ah-default-shift')?.value||''
 };
 if(!files.length) throw new Error('Seleccione pelo menos um ficheiro Excel.');
 const prepared=[],summary=[];
 for(const file of files){
  try{
   if(!/\.xlsm$|\.xlsx$|\.xls$/i.test(file.name)) throw new Error('Formato não suportado. Seleccione XLSM, XLSX ou XLS.');
   const buffer=await file.arrayBuffer();
   const meta=metadataFromFile(file,defaults);
   if(!meta.source_class_code||!meta.source_school_year) throw new Error('Não foi possível identificar classe e ano lectivo. Renomeie o ficheiro com a classe e o ano lectivo (ex.: 7ª Classe A - Manhã 2024 a 2025.xlsm).');
   const parsed=window.AcademicHistoryXLSM.parseWorkbookBuffer(buffer,file.name,meta);
   if(!parsed.rows.length) throw new Error('Nenhum aluno encontrado nas folhas de identificação do modelo («Pauta Final» ou «Lista dos alunos»).');
   prepared.push({file,buffer,meta,parsed});
  }catch(error){
   summary.push({file:file.name,rows:0,pendingRows:0,error:String(error.message||error)});
  }
 }
 // A lista de alunos actuais é carregada e indexada uma única vez para todos os ficheiros.
 let currentIndex=null;
 try{
  const loaded=await loadCurrentRosterForMatching();
  currentIndex=buildCurrentIndex(loaded.roster,loaded.complete);
  console.info('[Histórico Escolar] Lista de correspondência:',loaded.source,loaded.roster.length,'alunos; completa:',loaded.complete);
 }catch(error){
  console.error('[Histórico Escolar] Lista actual indisponível; as linhas não serão rejeitadas por ausência de correspondência.',error);
  currentIndex=buildCurrentIndex([],false);
 }
 // Cada ficheiro é independente: um modelo inválido não impede os restantes.
 for(const item of prepared){
  const {file,buffer,meta,parsed}=item;
  try{
   const hash=await sha256(buffer);
   // Cada novo carregamento substitui transaccionalmente os dados da
   // mesma classe/ano/turma/turno, em vez de apenas reparar notas antigas.
   const payload=parsed.rows.map(row=>({...row,raw_student_data:{
    ...row.raw_student_data,learning_path:['EJA1','EJA2'].includes(meta.source_class_code)?'eja':'regular',
    parser_duplicate:!!row.parser_duplicate,source_file:file.name
   }}));
   const importId=await rpc('replace_academic_history_import_with_rows',{p_metadata:{
    file_name:file.name,file_sha256:hash,file_size_bytes:file.size,
    source_school_year:meta.source_school_year,source_class_code:meta.source_class_code,
    source_group:meta.source_group,source_shift:meta.source_shift,parser_version:VERSION
   },p_rows:payload});
   let automatic={autoReviewed:0,pendingRows:payload.length,commit:null,commitError:null,error:null};
   try{
    automatic=await autoReviewImport(importId,parsed.rows,currentIndex);
   }catch(autoError){
    automatic.error=String(autoError.message||autoError);
    console.warn('[Histórico Escolar] Revisão automática indisponível; manter linhas para revisão manual.',autoError);
   }
   summary.push({id:importId,file:file.name,rows:payload.length,sheet:parsed.sheetName,grades:parsed.diagnostics.gradeCells,meta,...automatic});
  }catch(error){
   summary.push({file:file.name,rows:0,pendingRows:0,error:String(error.message||error)});
  }
 }
 return summary;
}
async function getImport(id){return rpc('get_academic_history_import',{p_import_id:id});}
function buildCurrentIndex(roster,complete=true){
 const m=matching(),byName=new Map(),byToken=new Map(),byFirst=new Map(),byKey=new Map(),all=[];
 (roster||[]).forEach(source=>{
  const name=m.normalizeStudentName(source.nome||source.full_name||'');
  if(!name)return;
  const item={id:String(source.id||''),name:source.nome||source.full_name||'',normalized:name,process_number:source.processo||source.process_number||'',source};
  all.push(item);
  if(!byName.has(name))byName.set(name,[]);
  byName.get(name).push(item);
  for(const token of new Set(name.split(' ').filter(Boolean))){
   if(!byToken.has(token))byToken.set(token,[]);
   byToken.get(token).push(item);
  }
  // Índice por primeiro nome: a revisão só considera candidatos cujo
  // primeiro nome coincide (ou é muito parecido) com o do Excel.
  const tokens=m.significantTokens(name),first=tokens[0];
  item.tokens=tokens;
  if(first){
   if(!byFirst.has(first))byFirst.set(first,[]);
   byFirst.get(first).push(item);
   // Mesmos componentes em ordem diferente (correspondência integral).
   const key=[...tokens].sort().join(' ');
   if(!byKey.has(key))byKey.set(key,[]);
   byKey.get(key).push(item);
  }
 });
 return {byName,byToken,byFirst,byKey,all,complete:complete===true};
}
function matchCurrentFast(sourceName,index){
 const m=matching(),name=m.normalizeStudentName(sourceName||'');
 if(!name)return {decision:'manual_review',reason:'missing_source_name',candidates:[]};
 // Só se comparam nomes com o mesmo primeiro nome e os que têm
 // exactamente os mesmos componentes em ordem diferente. Sem este filtro,
 // apelidos comuns obrigariam a comparar toda a escola em cada linha.
 const pool=new Map();
 const sourceTokens=m.significantTokens(name),sourceFirst=sourceTokens[0];
 (index.byName.get(name)||[]).forEach(student=>pool.set(student.id,student));
 (index.byKey.get([...sourceTokens].sort().join(' '))||[]).forEach(student=>pool.set(student.id,student));
 if(sourceFirst)(index.byFirst.get(sourceFirst)||[]).forEach(student=>pool.set(student.id,student));
 const result=m.evaluateAgainstPool(name,[...pool.values()].map(student=>({student,name:student.normalized,tokens:student.tokens})));
 if(index.complete)return result;
 // Lista local/incompleta: nunca confirmar nem rejeitar automaticamente.
 if(result.decision==='auto_link')return {decision:'manual_review',reason:'incomplete_current_roster',
  candidates:[{student:result.student,score:1,reason:'name_found_in_local_cache'}]};
 if(result.decision==='no_candidate')return {decision:'unavailable',reason:'current_roster_not_fully_loaded',candidates:[]};
 return result;
}
async function autoReviewImport(importId,parsedRows,currentIndex){
 const m=matching();
 const storedImport=await getImport(importId);
 const storedRows=storedImport?.rows||[];
 const activeRowIds=new Set(storedRows
  .filter(row=>['candidate','pending'].includes(row.match_status)).map(row=>String(row.id)));
 const context=activeRowIds.size
  ? await rpc('get_academic_history_import_review_context',{p_import_id:importId})
  : {rows:[]};
 const contextRows=Array.isArray(context?.rows)?context.rows:[];
 // O RPC só devolve row_id; ligar primeiro à linha guardada e depois ao contexto.
 const mappedContext=m.mapImportReviewContext(parsedRows,storedRows,contextRows);
 if(!currentIndex){
  const loaded=await loadCurrentRosterForMatching();
  currentIndex=buildCurrentIndex(loaded.roster,loaded.complete);
 }
 const nameCounts=new Map();
 parsedRows.forEach(row=>{
  const key=m.normalizeStudentName(row.source_full_name||'');
  if(key)nameCounts.set(key,(nameCounts.get(key)||0)+1);
 });
 const decisions=[];
 mappedContext.forEach(({source:row,context:ctx})=>{
  if(!ctx?.row_id||!activeRowIds.has(String(ctx.row_id)))return;
  const name=m.normalizeStudentName(row.source_full_name||'');
  const conflicts=row.raw_student_data?.grade_conflicts||[];
  const conflictNote=conflicts.length
   ? ' Conflito de classificação registado para auditoria; mantida automaticamente a primeira ocorrência da Pauta Final.'
   : '';
  if(!name)return;
  const currentMatch=matchCurrentFast(row.source_full_name,currentIndex);
  if(currentMatch.decision==='no_candidate'){
   decisions.push({row_id:ctx.row_id,action:'rejected',
    note:'Ignorado automaticamente: aluno não encontrado na lista actual do sistema.'});
   return;
  }
  if(row.parser_duplicate||nameCounts.get(name)>1)return;
  const existingEnrollments=ctx.duplicates||[];
  // Se já existir exactamente uma matrícula para a mesma identidade, classe e ano,
  // a importação seguinte actualiza-a em vez de criar uma matrícula duplicada.
  // A correspondência actual tem de ser inequívoca; múltiplas matrículas exigem revisão.
  const canReplaceExisting=existingEnrollments.length===1
   &&currentMatch.decision==='auto_link';
  if(existingEnrollments.length&&!canReplaceExisting){
   decisions.push({row_id:ctx.row_id,action:'duplicate',
    note:existingEnrollments.length>1
     ? 'Existem várias matrículas históricas para esta identidade, classe e ano; é necessária revisão manual.'
     : 'Matrícula histórica existente, mas a identidade actual não foi confirmada de forma inequívoca. É necessária revisão manual.'});
   return;
  }
  const historyCandidates=(ctx.candidates||[]).map(x=>({id:x.id,name:x.full_name,process_number:x.process_number||''}));
  const historyCompared=historyCandidates.map(student=>({student,comparison:m.compareNames(name,student.name)}));
  const exactHistory=historyCompared.filter(x=>['exact','equivalent'].includes(x.comparison.kind)).map(x=>x.student);
  const historySimilar=historyCompared.filter(x=>x.comparison.kind==='review')
   .map(x=>({student:x.student,score:x.comparison.coverage,reason:'at_least_two_name_tokens_match',comparison:x.comparison}));
  const historyMatch=exactHistory.length===1
   ? {decision:'auto_link',reason:'exact_unique_name',student:exactHistory[0],candidates:exactHistory}
   : exactHistory.length>1
    ? {decision:'manual_review',reason:'duplicate_exact_names',candidates:exactHistory}
    : historySimilar.length
     ? {decision:'manual_review',reason:'at_least_two_name_tokens_match',candidates:historySimilar}
     : {decision:'no_candidate',reason:'fewer_than_two_name_tokens_match',candidates:[]};
  const identityDecision=m.resolveIdentityDecision(historyMatch,currentMatch);
  if(identityDecision.action==='review')return;
  if(identityDecision.action==='ignore'){
   decisions.push({row_id:ctx.row_id,action:'rejected',
    note:'Ignorado automaticamente: aluno não encontrado na lista actual do sistema.'});
   return;
  }
  if(identityDecision.action==='auto_link_current'){
   decisions.push({row_id:ctx.row_id,action:'confirmed_existing',student_id:null,current_student:normalizeStudent(identityDecision.student.source),new_student:null,
    note:(currentMatch.reason==='equivalent_unique_name'
     ? 'Correspondência automática: mesmo primeiro nome e restantes nomes compatíveis (uma única abreviatura ou erro de escrita), único na lista actual. Dados históricos associados sem revisão.'
     : 'Correspondência automática por igualdade integral e única do nome na lista actual. Dados históricos associados sem revisão.')+conflictNote});
   return;
  }
 });
 if(decisions.length)await rpc('review_academic_history_rows_bulk',{p_import_id:importId,p_decisions:decisions});
 const pendingRows=Math.max(0,activeRowIds.size-decisions.length);
 let commit=null,commitError=null;
 // Gravar já as linhas consistentes. Só ficam pendentes os nomes/dados ambíguos.
 try{commit=await rpc('commit_academic_history_import_ready_rows',{p_import_id:importId});}
 catch(error){commitError=String(error.message||error);}
 return {autoReviewed:decisions.length,pendingRows,commit,commitError,contextRows};
}
function formatCommitOutcome(outcome){
 const created=Number(outcome?.enrollments_created||0);
 const updated=Number(outcome?.enrollments_updated||0);
 const grades=Number(outcome?.grades_created||0);
 const parts=[];
 if(created)parts.push(created+' aluno(s) copiados');
 if(updated)parts.push(updated+' matrícula(s) actualizadas');
 if(!created&&!updated)parts.push('Nenhuma matrícula gravada');
 parts.push(grades+' classificações copiadas');
 return parts.join('; ')+'.';
}
function rowStatusLabel(row){
 return ({candidate:'Por rever',pending:'Por rever',confirmed_existing:'Identidade confirmada',create_new:'Nova identidade confirmada',rejected:'Rejeitada',duplicate:'Duplicado assinalado'})[row.match_status]||row.match_status;
}
let renderImportSequence=0;
async function renderImport(id){
 const renderToken=++renderImportSequence;
 const isCurrent=()=>renderToken===renderImportSequence&&String(idImportAtual)===String(id);
 const draftKey=window._sgeProjectStorageKey('sge_academic_history_review_draft')+':'+id;
 let reviewDraft={};
 try{reviewDraft=JSON.parse(localStorage.getItem(draftKey)||'{}')||{};}catch(_){reviewDraft={};}
 const host=$('ah-review');
 if(!host) return;
 host.innerHTML='<div class="card">A carregar linhas de revisão…</div>';
 let result=await getImport(id),context={rows:[]},loadedRoster=null;
 if(!isCurrent())return;
 if(!result?.import) throw new Error('Importação não encontrada.');
 const allRows=result.rows||[];
 const pendingForContext=allRows.some(r=>['candidate','pending'].includes(r.match_status));
 if(pendingForContext){
  // Buscar o contexto e a lista actual em paralelo. A revisão automática já
  // foi executada durante a importação; reexecutá-la a cada abertura duplicava
  // chamadas RPC e provocava reconstruções visuais intermitentes.
  const [ctx,roster]=await Promise.all([
   rpc('get_academic_history_import_review_context',{p_import_id:id}),
   loadCurrentRosterForMatching()
  ]);
  if(!isCurrent())return;
  context={rows:Array.isArray(ctx?.rows)?ctx.rows:[]};
  loadedRoster=roster;
 }
 const rows=allRows.filter(r=>['candidate','pending'].includes(r.match_status));
 const committedCount=allRows.filter(r=>r.match_status==='committed').length;
 const confirmedWaiting=allRows.filter(r=>['confirmed_existing','create_new'].includes(r.match_status)).length;
 const rejectedCount=allRows.filter(r=>['rejected','duplicate'].includes(r.match_status)).length;
 let currentIndex=buildCurrentIndex([],false);
 if(rows.length){
  loadedRoster=loadedRoster||await loadCurrentRosterForMatching();
  if(!isCurrent())return;
  currentIndex=buildCurrentIndex(loadedRoster.roster,loadedRoster.complete);
 }
 const contextById=new Map((context?.rows||[]).map(x=>[x.row_id,x]));
 // Não mostrar nem deixar pendentes registos sem correspondência na lista
 // actual completa. A associação só é possível a um aluno actual existente.
 if(rows.length&&currentIndex.complete){
  const orphanRows=rows.filter(row=>{
   return matchCurrentFast(row.source_full_name||'',currentIndex).decision==='no_candidate';
  });
  if(orphanRows.length){
   await rpc('review_academic_history_rows_bulk',{
    p_import_id:id,
    p_decisions:orphanRows.map(row=>({
     row_id:row.id,action:'rejected',
     note:'Ignorado automaticamente: não existe correspondência no Histórico Escolar nem na lista actual de alunos.'
    }))
   });
   if(!isCurrent())return;
   await renderImport(id);
   return;
  }
 }
 const candidateSets=rows.map(row=>{
  const ctx=contextById.get(row.id)||{},sourceName=row.source_full_name||'';
  const currentMatch=matchCurrentFast(sourceName,currentIndex);
  const current=(currentMatch.candidates||[]).filter(x=>x.student).map(x=>{
   const item=x.student;
   return {value:'current:'+item.id,label:'Aluno actual: '+item.name,kind:'current',item:item.source||item,exact:currentMatch.decision==='auto_link'};
  });
  const options=Array.from(new Map(current.map(x=>[x.value,x])).values());
  return {options,duplicates:ctx.duplicates||[]};
 });
 host.innerHTML=
  '<div class="card mb"><div class="flex wrap aic gap"><div style="flex:1"><strong>'+esc(result.import.file_name)+'</strong><div class="muted">'+esc(result.import.source_school_year)+' · '+esc(classNames[result.import.source_class_code]||result.import.source_class_code)+' · '+esc(result.import.source_shift||'Turno não indicado')+'</div></div><span class="badge">'+allRows.length+' linhas</span></div><p class="muted mt">'+committedCount+' linha(s) já gravadas; '+confirmedWaiting+' identidade(s) confirmadas por gravar; '+rejectedCount+' rejeitada(s)/duplicada(s); '+rows.length+' linha(s) ainda exigem revisão.</p></div>'+
  '<div class="card"><div class="flex wrap gap aic"><strong style="flex:1">Linhas que exigem revisão</strong><span class="muted">'+committedCount+' / '+allRows.length+' gravadas</span>'+(rows.length?'<button type="button" class="btn btn-s btn-sm" id="ah-reject-all">Rejeitar todos ('+rows.length+')</button>':'')+'</div>'+
  (rows.length?'<div class="flex wrap gap aic mt" id="ah-batch-bar"><label class="flex gap aic"><input type="checkbox" id="ah-select-all"> Seleccionar todos</label><span class="muted" id="ah-selected-count">0 seleccionada(s)</span><button type="button" class="btn btn-p btn-sm" id="ah-confirm-selected" disabled>Confirmar seleccionadas</button><button type="button" class="btn btn-s btn-sm" id="ah-reject-selected" disabled>Rejeitar seleccionadas</button></div><p class="muted">A confirmação em lote usa a identidade escolhida em cada linha (já pré-seleccionada quando só existe um candidato compatível). Linhas sem identidade escolhida ou com conflitos por aceitar ficam por rever.</p>':'')+
  rows.map((r,i)=>{
   const choices=candidateSets[i].options;
   const savedChoice=reviewDraft[r.id]?.choice||'';
   const pre=savedChoice&&choices.some(choice=>choice.value===savedChoice)?savedChoice:(choices.length===1&&choices[0].exact?choices[0].value:'');
   const grades=(r.raw_student_data?.grades||[]);
   const gradeSummary=grades.slice(0,8).map(g=>esc(g.discipline_name)+' '+esc(g.grade_type)+': '+esc(g.raw_value)).join(' · ');
   const status=rowStatusLabel(r);
   return '<article class="ah-review-row" data-row="'+esc(r.id)+'" style="border-top:1px solid var(--br);padding:12px 0">'+
    '<div class="flex wrap gap aic"><label style="display:flex;align-items:center"><input type="checkbox" class="ah-select" aria-label="Seleccionar linha"></label><div style="flex:1;min-width:220px"><strong>'+esc(r.source_full_name||'Nome em falta')+'</strong><div class="muted">N.º de ordem: '+esc(r.source_order_number||'não identificado')+' · '+esc(r.source_sheet)+' · Linha '+esc(r.source_row)+'</div><div class="muted">'+grades.length+' classificações extraídas</div></div><span class="badge">'+esc(status)+'</span></div>'+
    '<div class="muted" style="margin:6px 0">'+(gradeSummary||'Sem classificações reconhecidas nesta linha')+(grades.length>8?' · …':'')+'</div>'+
    '<div class="flex wrap gap aic"><select class="fc ah-choice" style="flex:2;min-width:260px"><option value="">— Seleccionar identidade existente —</option>'+choices.map(c=>'<option value="'+esc(c.value)+'" '+(c.value===pre?'selected':'')+'>'+esc(c.label)+'</option>').join('')+'</select>'+
    '<button type="button" class="btn btn-p btn-sm ah-confirm">Confirmar associação</button><button type="button" class="btn btn-s btn-sm ah-reject">Rejeitar</button><button type="button" class="btn btn-s btn-sm ah-duplicate">Duplicado</button></div>'+
    '<div class="flex wrap gap mt"><input class="fc ah-current-search" style="flex:1;min-width:220px" placeholder="Pesquisar aluno actual por nome"><button type="button" class="btn btn-s btn-sm ah-search-current">Procurar aluno actual</button></div>'+
    (r.raw_student_data?.grade_conflicts?.length?'<div class="alert a-w mt"><strong>Conflitos de classificações detectados:</strong> '+r.raw_student_data.grade_conflicts.map(g=>esc(g.discipline_name)+' / '+esc(g.grade_type)+': '+esc(g.first_value)+' ('+esc(g.first_source_sheet||g.source_sheet)+'!'+esc(g.first_source_cell||'—')+') versus '+esc(g.other_value)+' ('+esc(g.source_sheet)+'!'+esc(g.source_cell)+')').join('; ')+'</div><label class="flex gap aic mt"><input type="checkbox" class="ah-accept-conflicts"> Aceito manter a primeira ocorrência de cada classificação em conflito.</label>':r.raw_student_data?.parser_duplicate?'<div class="alert a-w mt">Possível repetição do mesmo aluno ou número de ordem nesta folha. Verifique antes de confirmar.</div>':'')+
    (candidateSets[i].duplicates.length?'<div class="alert a-w mt">Já existe uma matrícula histórica com este nome nesta classe e ano lectivo ('+candidateSets[i].duplicates.map(d=>esc(d.source_file_name||'ficheiro anterior')+' · '+esc(d.source_sheet||'')+' · linha '+esc(d.source_row||'—')).join('; ')+'). Verifique se é a mesma ocorrência.</div>':'')+
    '</article>';
  }).join('')+
  '</div><div class="card mt"><strong>'+(rows.length?'A aguardar apenas a sua confirmação dos nomes assinalados.':'A cópia está pronta para ser concluída.')+'</strong><p class="muted">As restantes linhas consistentes já foram copiadas automaticamente para o Histórico Escolar.</p>'+(rows.length?'':'<button type="button" class="btn btn-p mt" id="ah-retry-commit">Tentar copiar novamente</button>')+'</div>';

 host.querySelector('#ah-reject-all')?.addEventListener('click',async()=>{
  if(!rows.length)return;
  const count=rows.length;
  if(!confirm('Rejeitar definitivamente as '+count+' linha(s) que ainda estão por rever nesta importação? Esta acção não associa nem cria alunos e não pode ser desfeita em lote.'))return;
  const btn=host.querySelector('#ah-reject-all');
  if(btn){btn.disabled=true;btn.textContent='A rejeitar…';}
  try{
   const result=await rpc('review_academic_history_rows_bulk',{
    p_import_id:id,
    p_decisions:rows.map(row=>({row_id:row.id,action:'rejected',note:'Rejeitado em lote pelo responsável durante a revisão.'}))
   });
   try{
    localStorage.removeItem(draftKey);
   }catch(_){}
   const latest=await getImport(id);
   const remaining=(latest?.rows||[]).filter(row=>['candidate','pending'].includes(row.match_status)).length;
   let commit=null;
   if(!remaining){
    commit=await rpc('commit_academic_history_import_ready_rows',{p_import_id:id});
    await restorePendingImports({open:false});
   }
   const rejected=Number(result?.reviewed_rows||count);
   toast(rejected+' linha(s) rejeitada(s) com sucesso.'+(commit?' Os restantes dados consistentes foram concluídos.':''),'success',9000);
   if(!remaining&&pendingImportQueue.length){
    await openImport(pendingImportQueue.shift());
   }else{
    await renderImport(id);
   }
  }catch(error){
   if(btn){btn.disabled=false;btn.textContent='Rejeitar todos ('+count+')';}
   toast(error.message||'Não foi possível rejeitar as linhas em lote.','error',9000);
  }
 });
 const selectedRows=()=>rows.filter(r=>host.querySelector('.ah-review-row[data-row="'+String(r.id).replace(/"/g,'')+'"] .ah-select')?.checked);
 const refreshSelection=()=>{
  const n=selectedRows().length;
  const label=host.querySelector('#ah-selected-count');if(label)label.textContent=n+' seleccionada(s)';
  ['#ah-confirm-selected','#ah-reject-selected'].forEach(sel=>{const b=host.querySelector(sel);if(b)b.disabled=n===0;});
  const all=host.querySelector('#ah-select-all');if(all)all.checked=n>0&&n===rows.length;
 };
 host.querySelector('#ah-select-all')?.addEventListener('change',event=>{
  host.querySelectorAll('.ah-select').forEach(box=>{box.checked=event.target.checked;});
  refreshSelection();
 });
 host.querySelectorAll('.ah-select').forEach(box=>box.addEventListener('change',refreshSelection));
 // Aplica várias decisões numa única chamada e conclui a importação se já
 // não restarem linhas por rever (mesmo fluxo da rejeição em lote).
 const runSelectedBulk=async(decisions,button,idleLabel,successLabel,skippedNote)=>{
  if(button){button.disabled=true;button.textContent='A processar…';}
  try{
   const result=await rpc('review_academic_history_rows_bulk',{p_import_id:id,p_decisions:decisions});
   try{localStorage.removeItem(draftKey);}catch(_){}
   const latest=await getImport(id);
   const remaining=(latest?.rows||[]).filter(row=>['candidate','pending'].includes(row.match_status)).length;
   let commit=null;
   if(!remaining){
    commit=await rpc('commit_academic_history_import_ready_rows',{p_import_id:id});
    await restorePendingImports({open:false});
   }
   toast(Number(result?.reviewed_rows||decisions.length)+' linha(s) '+successLabel+'.'+(skippedNote||'')+(commit?' Os restantes dados consistentes foram concluídos.':''),'success',9000);
   if(!remaining&&pendingImportQueue.length)await openImport(pendingImportQueue.shift());
   else await renderImport(id);
  }catch(error){
   if(button){button.disabled=false;button.textContent=idleLabel;}
   toast(error.message||'Não foi possível processar as linhas seleccionadas.','error',9000);
  }
 };
 host.querySelector('#ah-reject-selected')?.addEventListener('click',async()=>{
  const chosen=selectedRows();
  if(!chosen.length)return;
  if(!confirm('Rejeitar definitivamente as '+chosen.length+' linha(s) seleccionadas? Esta acção não associa nem cria alunos.'))return;
  await runSelectedBulk(chosen.map(row=>({row_id:row.id,action:'rejected',note:'Rejeitado em lote pelo responsável durante a revisão.'})),
   host.querySelector('#ah-reject-selected'),'Rejeitar seleccionadas','rejeitada(s)');
 });
 host.querySelector('#ah-confirm-selected')?.addEventListener('click',async()=>{
  const chosen=selectedRows();
  if(!chosen.length)return;
  const button=host.querySelector('#ah-confirm-selected');
  const decisions=[],skipped=[];
  try{
   const loaded=await loadCurrentRosterForMatching();
   for(const row of chosen){
    const card=host.querySelector('.ah-review-row[data-row="'+String(row.id).replace(/"/g,'')+'"]');
    const selected=card?.querySelector('.ah-choice')?.value||'';
    const conflicts=row.raw_student_data?.grade_conflicts||[];
    if(!selected){skipped.push(row);continue;}
    if(conflicts.length&&!card.querySelector('.ah-accept-conflicts')?.checked){skipped.push(row);continue;}
    const separator=selected.indexOf(':');
    const kind=selected.slice(0,separator),studentId=selected.slice(separator+1);
    if(kind==='current'){
     const student=loaded.roster.find(x=>String(x.id)===studentId);
     if(!student){skipped.push(row);continue;}
     decisions.push({row_id:row.id,action:'confirmed_existing',student_id:null,current_student:normalizeStudent(student),new_student:null,
      note:'Associação confirmada em lote pelo responsável.'+(conflicts.length?' Aceite explícito da primeira ocorrência nas classificações em conflito.':'')});
    }else skipped.push(row);
   }
  }catch(error){toast(error.message||'Não foi possível preparar a confirmação em lote.','error',9000);return;}
  if(!decisions.length){toast('Nenhuma das linhas seleccionadas tem identidade escolhida. Escolha a identidade em cada linha ou use a pesquisa.','warning',9000);return;}
  if(!confirm('Confirmar a associação de '+decisions.length+' linha(s) à identidade escolhida em cada uma?'+(skipped.length?' '+skipped.length+' linha(s) sem identidade escolhida (ou com conflitos por aceitar) ficam por rever.':'')))return;
  await runSelectedBulk(decisions,button,'Confirmar seleccionadas','confirmada(s)',skipped.length?' '+skipped.length+' ficaram por rever.':'');
 });
 host.querySelector('#ah-retry-commit')?.addEventListener('click',async()=>{
  const btn=host.querySelector('#ah-retry-commit');btn.disabled=true;btn.textContent='A copiar…';
  try{
   const outcome=await rpc('commit_academic_history_import_ready_rows',{p_import_id:id});
   if(Number(outcome.pending_rows||0)>0)throw new Error('Ainda existem '+outcome.pending_rows+' linha(s) por rever.');
   const msg=formatCommitOutcome(outcome);
   host.innerHTML='<div class="card"><strong>✓ Histórico escolar copiado</strong><p>'+esc(msg)+'</p></div>';
   toast(msg,'success',9000);
  }catch(error){btn.disabled=false;btn.textContent='Tentar copiar novamente';toast(error.message||'Falha ao copiar.','error');}
 });
 host.querySelectorAll('.ah-review-row').forEach(card=>{
  const row=rows.find(x=>x.id===card.dataset.row);
  const choice=card.querySelector('.ah-choice');
  choice?.addEventListener('change',()=>{
   try{
    reviewDraft[row.id]={...(reviewDraft[row.id]||{}),choice:choice.value};
    localStorage.setItem(draftKey,JSON.stringify(reviewDraft));
   }catch(_){}
  });
  if(reviewDraft[row.id]?.choice) card.scrollIntoView({block:'center',behavior:'auto'});
  card.querySelector('.ah-search-current')?.addEventListener('click',async()=>{
   try{
    const term=card.querySelector('.ah-current-search')?.value||'';
    const mn=matching().normalizeStudentName(term);
    if(mn.length<2)throw new Error('Introduza pelo menos dois caracteres do nome para pesquisar.');
    const loaded=await loadCurrentRosterForMatching();
    const found=loaded.roster.filter(a=>matching().normalizeStudentName(a.nome).includes(mn)).slice(0,50);
    const select=card.querySelector('.ah-choice');
    found.forEach(a=>{
     const value='current:'+a.id;
     if(!Array.from(select.options).some(o=>o.value===value)){
      const option=document.createElement('option');option.value=value;
      option.textContent='Aluno actual (pesquisa manual): '+a.nome;
      select.appendChild(option);
     }
    });
    if(!found.length)toast('Nenhum aluno actual encontrado com esse critério.','info');
    else toast(found.length+' aluno(s) encontrado(s). Seleccione a identidade correcta.','success');
   }catch(e){toast(e.message,'warning');}
  });
  const save=async(action)=>{
   try{
    const selected=card.querySelector('.ah-choice').value;
    const conflicts=row.raw_student_data?.grade_conflicts||[];
    if(conflicts.length&&action==='confirmed_existing'&&!card.querySelector('.ah-accept-conflicts')?.checked)
     throw new Error('Esta linha tem classificações em conflito. Compare os valores e assinale a aceitação da primeira ocorrência, ou marque a linha como duplicada.');
    let currentStudent=null;
    if(action==='confirmed_existing'){
     if(!selected) throw new Error('Seleccione o aluno actual que pretende associar.');
     const separator=selected.indexOf(':');
     const kind=selected.slice(0,separator),id=selected.slice(separator+1);
     if(kind!=='current') throw new Error('Só é possível associar a um aluno actual existente.');
     const loaded=await loadCurrentRosterForMatching();
     if(!loaded.complete) throw new Error('A lista operacional não está completa; a confirmação foi bloqueada.');
     const roster=loaded.roster.find(x=>String(x.id)===id);
     if(!roster) throw new Error('O aluno seleccionado já não está acessível na lista actual do Supabase/cache.');
     currentStudent=normalizeStudent(roster);
    }
    await rpc('review_academic_history_row',{
     p_row_id:row.id,p_action:action,p_student_id:null,
     p_current_student:currentStudent,p_new_student:null,
     p_note:action==='duplicate'?'Duplicado identificado durante a revisão manual.':(conflicts.length&&action==='confirmed_existing'?'Aceite explícito da primeira ocorrência nas classificações em conflito.':null)
    });
    delete reviewDraft[row.id];
    try{localStorage.setItem(draftKey,JSON.stringify(reviewDraft));}catch(_){}
    const latest=await getImport(id);
    const remaining=(latest?.rows||[]).filter(x=>['candidate','pending'].includes(x.match_status)).length;
    if(!remaining){
     const outcome=await rpc('commit_academic_history_import_ready_rows',{p_import_id:id});
     // Actualizar imediatamente a lista: uma importação sem linhas por rever
     // deixa de ser uma tarefa pendente, mesmo que continue a existir histórico gravado.
     await restorePendingImports({open:false});
     const host=$('ah-review');
     const msg=formatCommitOutcome(outcome);
     if(pendingImportQueue.length){
      toast('Ficheiro concluído. '+msg,'success',9000);
      await openImport(pendingImportQueue.shift());
     }else{
      if(host)host.innerHTML='<div class="card"><strong>✓ Histórico escolar copiado</strong><p>'+esc(msg)+'</p><p class="muted">Os dados já estão disponíveis para os termos de frequência e certificados dos alunos associados.</p></div>';
      toast('Revisão concluída. '+msg,'success',9000);
     }
    }else{
     toast('Inconsistência resolvida. Restam '+remaining+' linha(s) para rever.','success');
     await renderImport(id);
    }
   }catch(e){toast(e.message,'error');}
  };
  card.querySelector('.ah-confirm')?.addEventListener('click',()=>save('confirmed_existing'));
  card.querySelector('.ah-reject')?.addEventListener('click',()=>save('rejected'));
  card.querySelector('.ah-duplicate')?.addEventListener('click',()=>save('duplicate'));
 });

}
let idImportAtual=null;
let pendingImportQueue=[];
let pendingRestoreSequence=0;
let lastReportImportIds=[];
function setReportImportIds(ids){
 lastReportImportIds=[...new Set((ids||[]).map(String).filter(Boolean))];
 try{localStorage.setItem(window._sgeProjectStorageKey('sge_academic_history_report_import_ids'),JSON.stringify(lastReportImportIds));}catch(_){}
 const box=$('ah-report-actions');
 // O relatório deve permanecer acessível mesmo depois de recarregar a página.
 if(box)box.style.display='';
}
function restoreReportImportIds(){
 try{
  const ids=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('sge_academic_history_report_import_ids'))||'[]');
  if(Array.isArray(ids))setReportImportIds(ids);
 }catch(_){}
}
function safeSheetName(value,used){
 // Excel proíbe : \ / ? * [ ] e limita nomes de folhas a 31 caracteres.
 let base=String(value||'Turma')
  .replace(/[\u003A\u005C\u002F\u003F\u002A\u005B\u005D]/g,' ')
  .replace(/\s+/g,' ').trim().replace(/^'+|'+$/g,'').slice(0,31)||'Turma';
 let name=base,n=2;
 while(used.has(name.toLocaleLowerCase('pt-PT'))){
  const suffix=' '+n++;
  name=base.slice(0,31-suffix.length).trimEnd()+suffix;
 }
 used.add(name.toLocaleLowerCase('pt-PT'));
 return name;
}
function chooseLatestIncompleteEnrollment(items){
 return [...items].sort((a,b)=>
  compareSchoolYearsDesc(a.school_year,b.school_year)||
  Number(b.attempt_number||0)-Number(a.attempt_number||0)||
  String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||''))
 )[0]||null;
}
function shiftSchoolYearBack(year,years){
 const parts=String(year||'').match(/(\d{4})\s*\/\s*(\d{4})/);
 if(!parts)return String(year||'');
 const offset=Number(years||0);
 return (Number(parts[1])-offset)+'/'+(Number(parts[2])-offset);
}
function expectedHistoricalSchoolYear(currentClass,expectedClass,year){
 const offset=currentClass==='9'&&expectedClass==='7'?2:1;
 return shiftSchoolYearBack(year,offset);
}
function chooseCurriculumForMissingEnrollment(curricula,classCode,learningPath,schoolYear){
 const candidates=curricula.filter(item=>{
  if(String(item.class_code)!==String(classCode)||String(item.learning_path)!==String(learningPath))return false;
  const hasValidity=!!(item.valid_from_school_year||item.valid_to_school_year);
  // Currículos inactivos continuam válidos para o ano histórico indicado no seu intervalo.
  // Sem intervalo histórico explícito, só se considera o currículo actualmente activo.
  if(!hasValidity&&item.is_active===false)return false;
  return (!item.valid_from_school_year||compareSchoolYearsDesc(schoolYear,item.valid_from_school_year)<=0)&&
   (!item.valid_to_school_year||compareSchoolYearsDesc(item.valid_to_school_year,schoolYear)<=0);
 });
 candidates.sort((a,b)=>compareSchoolYearsDesc(a.valid_from_school_year,b.valid_from_school_year));
 if(!candidates.length)throw new Error('Não existe currículo activo para a '+(classNames[classCode]||classCode)+' ('+learningPath+'). O relatório foi interrompido para evitar uma avaliação incompleta.');
 if(candidates.length>1&&String(candidates[0].valid_from_school_year||'')===String(candidates[1].valid_from_school_year||'')){
  throw new Error('Existem currículos activos ambíguos para a '+(classNames[classCode]||classCode)+'. É necessária uma definição curricular inequívoca.');
 }
 return candidates[0];
}
function buildIncompleteHistoryRows(data){
 const students=data.students||[],links=data.links||[],enrollments=data.enrollments||[];
 const curricula=data.curricula||[],subjects=data.curriculumDisciplines||[],grades=data.grades||[];
 const expectedByClass={'8':['7'],'9':['7','8'],'EJA2':['EJA1']};
 const linksByCurrent=new Map();
 for(const link of links){
  const key=String(link.current_student_id);
  if(!linksByCurrent.has(key))linksByCurrent.set(key,[]);
  linksByCurrent.get(key).push(String(link.academic_student_id));
 }
 const enrollmentsByStudent=new Map();
 for(const enrollment of enrollments){
  const key=String(enrollment.academic_student_id);
  if(!enrollmentsByStudent.has(key))enrollmentsByStudent.set(key,[]);
  enrollmentsByStudent.get(key).push(enrollment);
 }
 const subjectsByCurriculum=new Map();
 for(const subject of subjects){
  if(subject.required_for_enrollment===false)continue;
  const key=String(subject.curriculum_id);
  if(!subjectsByCurriculum.has(key))subjectsByCurriculum.set(key,[]);
  subjectsByCurriculum.get(key).push(subject);
 }
 const curriculaById=new Map(curricula.map(item=>[String(item.id),item]));
 const gradesByEnrollment=new Map();
 for(const grade of grades){
  const key=String(grade.enrollment_id);
  if(!gradesByEnrollment.has(key))gradesByEnrollment.set(key,[]);
  gradesByEnrollment.get(key).push(grade);
 }
 const result=[];
 for(const source of students){
  const student={
   id:String(source.id||'').trim(),name:String(source.nome||source.full_name||'').trim(),
   process:String(source.processo||source.process_number||'').trim(),
   classCode:String(source.classe||source.class_code||'').trim(),
   group:String(source.turma||source.group_name||'').trim(),
   learningPath:String(source.learning_path||source.learningPath||(['EJA1','EJA2'].includes(String(source.classe||source.class_code||''))?'eja':'regular')),
   foreignLanguage:String(source.foreign_language||source.lingua||source.idioma||'').toLowerCase()
  };
  const expected=expectedByClass[student.classCode]||[];
  if(!student.id||!expected.length)continue;
  const identityIds=linksByCurrent.get(student.id)||[];
  const studentEnrollments=identityIds.flatMap(id=>enrollmentsByStudent.get(id)||[]);
  const gaps=[];
  for(const classCode of expected){
   const candidates=studentEnrollments.filter(item=>String(item.class_code)===classCode);
   const enrollment=chooseLatestIncompleteEnrollment(candidates);
   const path=classCode.startsWith('EJA')?'eja':'regular';
   const curriculum=enrollment
    ? curriculaById.get(String(enrollment.curriculum_id))
    : chooseCurriculumForMissingEnrollment(curricula,classCode,path,expectedHistoricalSchoolYear(student.classCode,classCode,currentYear()));
   if(!curriculum)throw new Error('A matrícula histórica da '+(classNames[classCode]||classCode)+' não referencia um currículo válido. Aluno: '+(student.process||student.name||student.id)+'.');
   const required=subjectsByCurriculum.get(String(curriculum.id))||[];
   if(!required.length)throw new Error('O currículo «'+(curriculum.curriculum_name||curriculum.curriculum_key||curriculum.id)+'» não tem disciplinas obrigatórias configuradas.');
   let reason='';
   let missingSubjects=[];
   if(!identityIds.length)reason='Sem associação a identidade histórica';
   else if(!enrollment)reason='Sem matrícula histórica registada';
   else{
    const enrollmentGrades=gradesByEnrollment.get(String(enrollment.id))||[];
    for(const subject of required){
     let variant='';
     if(subject.is_foreign_language_slot){
      const observed=[...new Set(enrollmentGrades.filter(g=>String(g.discipline_code)===String(subject.discipline_code)&&g.discipline_variant).map(g=>String(g.discipline_variant)))];
      variant=enrollment.foreign_language||student.foreignLanguage||(observed.length===1?observed[0]:'');
     }
     const found=enrollmentGrades.some(grade=>
      String(grade.discipline_code)===String(subject.discipline_code)&&
      String(grade.discipline_variant||'')===String(variant||'')&&
      grade.is_applicable!==false&&
      String(grade.grade_type||'').toUpperCase()!=='OTHER'&&
      grade.grade_value!==null&&grade.grade_value!==undefined&&grade.grade_value!==''&&
      Number.isFinite(Number(grade.grade_value))
     );
     if(!found)missingSubjects.push({
      code:subject.discipline_code,name:subject.discipline_name,
      variant:variant,variantUnknown:!!subject.is_foreign_language_slot&&!variant
     });
    }
    if(missingSubjects.length===required.length)reason='Matrícula existente sem classificações registadas';
    else if(missingSubjects.length)reason='Classificações parciais: em falta em '+missingSubjects.length+' de '+required.length+' disciplinas obrigatórias';
   }
   if(reason){
    if(!enrollment)missingSubjects=required.map(subject=>({
     code:subject.discipline_code,name:subject.discipline_name,
     variant:subject.is_foreign_language_slot?(student.foreignLanguage||''):'',
     variantUnknown:!!subject.is_foreign_language_slot&&!student.foreignLanguage
    }));
    gaps.push({
     classCode,reason,enrollmentId:enrollment?.id||null,
     schoolYear:enrollment?.school_year||null,attemptNumber:enrollment?.attempt_number||null,
     missingSubjects
    });
   }
  }
  if(gaps.length){
   const missingSubjectLabels=gaps.flatMap(g=>g.missingSubjects.map(subject=>
    (classNames[g.classCode]||g.classCode)+' — '+subject.name+
    (subject.variant?(' ('+(subject.variant==='frances'?'Francês':'Inglês')+')'):(subject.variantUnknown?' (variante não identificada)':''))
   ));
   result.push({
    process:student.process,name:student.name,
    currentClass:classNames[student.classCode]||student.classCode,
    group:student.group||'—',
    expected:expected.map(code=>classNames[code]||code).join('; '),
    missing:gaps.map(item=>classNames[item.classCode]||item.classCode).join('; '),
    missingDisciplines:missingSubjectLabels.join('; '),
    details:gaps.map(item=>(classNames[item.classCode]||item.classCode)+': '+item.reason+
     (item.missingSubjects.length?' — '+item.missingSubjects.map(subject=>subject.name+(subject.variant?' ('+(subject.variant==='frances'?'Francês':'Inglês')+')':(subject.variantUnknown?' (variante não identificada)':''))).join(', '):'')
    ).join(' | ')
   });
  }
 }
 result.sort((a,b)=>a.currentClass.localeCompare(b.currentClass,'pt-PT')||
  a.group.localeCompare(b.group,'pt-PT')||a.name.localeCompare(b.name,'pt-PT',{sensitivity:'base'}));
 return result;
}
async function buildIncompleteHistoryReportRows(client){
 const year=String(currentYear()||'').trim();
 if(!year)throw new Error('O ano lectivo actual não está definido; não é possível avaliar a cobertura do Histórico Escolar.');
 const loaded=await loadCurrentRosterForMatching();
 if(loaded.complete!==true||loaded.source!=='supabase'){
  throw new Error('Não foi possível confirmar a lista completa de alunos no Supabase. O relatório não será gerado com uma lista parcial ou cache local.');
 }
 const expectedByClass={'8':['7'],'9':['7','8'],'EJA2':['EJA1']};
 const students=(loaded.roster||[]).map(student=>({
  id:String(student.id||'').trim(),nome:student.nome||student.full_name||'',
  processo:student.processo||student.process_number||'',
  classe:String(student.classe||student.class_code||'').trim(),
  turma:student.turma||student.group_name||'',
  learning_path:student.learning_path||(['EJA1','EJA2'].includes(String(student.classe||student.class_code||''))?'eja':'regular'),
  foreign_language:student.foreign_language||student.lingua||student.idioma||''
 })).filter(student=>student.id&&expectedByClass[student.classe]);
 if(!students.length)return [];
 const ids=students.map(student=>student.id);
 const links=await fetchHistoryRowsByIds(client,'academic_history_student_links',
  'id,academic_student_id,current_student_id,current_school_year','current_student_id',ids);
 const academicIds=[...new Set(links.map(link=>String(link.academic_student_id||'')).filter(Boolean))];
 const enrollments=academicIds.length?await fetchHistoryRowsByIds(client,'academic_history_enrollments',
  'id,academic_student_id,curriculum_id,school_year,class_code,attempt_number,group_name,foreign_language,updated_at,created_at',
  'academic_student_id',academicIds):[];
 const targetClasses=[...new Set(Object.values(expectedByClass).flat())];
 const curricula=await fetchHistoryRows(client,'academic_history_curricula',
  'id,curriculum_key,curriculum_name,learning_path,class_code,is_active,valid_from_school_year,valid_to_school_year',
  q=>q.in('class_code',targetClasses));
 const linkedCurriculumIds=[...new Set(enrollments.map(x=>String(x.curriculum_id||'')).filter(Boolean))];
 const missingCurriculumIds=linkedCurriculumIds.filter(id=>!curricula.some(item=>String(item.id)===id));
 const linkedCurricula=missingCurriculumIds.length?await fetchHistoryRowsByIds(client,'academic_history_curricula',
  'id,curriculum_key,curriculum_name,learning_path,class_code,is_active,valid_from_school_year,valid_to_school_year','id',missingCurriculumIds):[];
 curricula.push(...linkedCurricula);
 const curriculumIds=[...new Set(curricula.map(x=>String(x.id)))];
 const curriculumDisciplines=curriculumIds.length?await fetchHistoryRowsByIds(client,
  'academic_history_curriculum_disciplines','id,curriculum_id,discipline_code,discipline_name,required_for_enrollment,is_foreign_language_slot',
  'curriculum_id',curriculumIds):[];
 const enrollmentIds=enrollments.map(item=>String(item.id));
 const grades=enrollmentIds.length?await fetchHistoryRowsByIds(client,'academic_history_grades',
  'id,enrollment_id,discipline_code,discipline_variant,grade_type,grade_value,is_applicable',
  'enrollment_id',enrollmentIds):[];
 return buildIncompleteHistoryRows({students,links,enrollments,curricula,curriculumDisciplines,grades});
}
function buildIncompleteHistoryWorksheet(incompleteHistory,year,xlsx){
 const XLSXLib=xlsx||window.XLSX;
 if(!XLSXLib||!XLSXLib.utils)throw new Error('A biblioteca Excel ainda não carregou.');
 const rows=[
  ['ALUNOS COM HISTÓRICO INCOMPLETO'],
  ['Ano lectivo actual',year||currentYear()],
  ['Total de alunos com lacunas',(incompleteHistory||[]).length],
  ['N.º de processo','Nome do aluno','Classe actual','Turma actual','Classes históricas esperadas','Classes com lacunas','Disciplinas em falta','Detalhe das lacunas']
 ];
 if(incompleteHistory?.length){
  incompleteHistory.forEach(item=>rows.push([
   item.process||'—',item.name||'Nome não registado',item.currentClass,item.group,
   item.expected,item.missing,item.missingDisciplines,item.details
  ]));
 }else rows.push(['','Nenhum aluno com lacunas históricas detectadas.','','','','','','']);
 const worksheet=XLSXLib.utils.aoa_to_sheet(rows);
 worksheet['!cols']=[{wch:18},{wch:42},{wch:18},{wch:18},{wch:30},{wch:30},{wch:58},{wch:68}];
 worksheet['!autofilter']={ref:'A4:H'+rows.length};
 worksheet['!merges']=[{s:{r:0,c:0},e:{r:0,c:7}}];
 return worksheet;
}
function buildImportReportGroups(imports){
 const groups=new Map();
 for(const item of Array.isArray(imports)?imports:[]){
  const key=[item.year,item.classCode,item.group||'',item.shift||''].join('|');
  if(!groups.has(key))groups.set(key,{
   year:item.year||'',classCode:item.classCode||'',group:item.group||'',shift:item.shift||'',
   total:0,copied:0,missing:[],exceptions:[],blocked:[],indeterminate:[],files:new Set(),importIds:new Set(),statusCounts:{}
  });
  const group=groups.get(key);
  group.total+=Number(item.total||0);
  group.copied+=Number(item.copied||0);
  if(Array.isArray(item.missing))group.missing.push(...item.missing);
  if(item.fileName)group.files.add(item.fileName);
  if(item.id)group.importIds.add(item.id);
  Object.entries(item.statusCounts||{}).forEach(([status,count])=>{
   group.statusCounts[status]=(group.statusCounts[status]||0)+Number(count||0);
  });
  if(Array.isArray(item.exceptions)){
   item.exceptions.forEach(row=>group.exceptions.push({...row,fileName:row.fileName||item.fileName||'',importId:row.importId||item.sourceImportId||item.id||''}));
  }
  if(Array.isArray(item.blocked))group.blocked.push(...item.blocked);
  if(Array.isArray(item.indeterminate))group.indeterminate.push(...item.indeterminate);
 }
 return groups;
}
function reportStatusCount(group,status){
 return Number(group.statusCounts?.[status]||0);
}
function reportOtherRejected(group){
 return Math.max(0,reportStatusCount(group,'rejected')-group.missing.length);
}
function reportPending(group){
 return ['candidate','pending','create_new'].reduce((n,status)=>n+reportStatusCount(group,status),0);
}
function reportOtherStatus(group){
 return Math.max(0,group.total-group.copied-group.missing.length-reportStatusCount(group,'duplicate')-reportOtherRejected(group)-reportStatusCount(group,'confirmed_existing')-reportPending(group));
}
async function generateImportReport(options={}){
 if(!window.XLSX)throw new Error('A biblioteca Excel ainda não carregou. Actualize a página.');
 const reportImports=await rpc('get_academic_history_import_report');
 if(!Array.isArray(reportImports))throw new Error('O Supabase devolveu um formato inválido para o relatório agregado.');
 const groups=buildImportReportGroups(reportImports);
 if(!groups.size)throw new Error('Ainda não existem importações no Histórico Escolar para incluir no relatório.');
 let incompleteHistory;
 if(Array.isArray(options.incompleteHistoryRows))incompleteHistory=options.incompleteHistoryRows;
 else{
  const client=sb();
  if(!client||typeof client.from!=='function')throw new Error('Ligação ao Supabase indisponível para verificar históricos incompletos.');
  incompleteHistory=await buildIncompleteHistoryReportRows(client);
 }
 const sorted=[...groups.values()].sort((a,b)=>a.year.localeCompare(b.year,'pt-PT')||
  a.classCode.localeCompare(b.classCode,'pt-PT')||a.group.localeCompare(b.group,'pt-PT')||a.shift.localeCompare(b.shift,'pt-PT'));
 const totals={total:0,copied:0,missing:0,duplicates:0,rejectedOther:0,confirmed:0,pending:0,otherStatus:0,blocked:0,indeterminate:0};
 const wb=XLSX.utils.book_new();
 const headers=['Classe','Turma','Turno','Ano lectivo','Ficheiros/importações','Total de linhas','Copiados','Aluno não encontrado','Duplicados','Rejeitados (outros motivos)','Identidade confirmada','Por rever / criar identidade','Outros estados','Bloqueados por Não Transita','Situação indeterminada'];
 const summary=[['RELATÓRIO DE IMPORTAÇÃO — HISTÓRICO ESCOLAR'],['Gerado em',new Date().toLocaleString('pt-PT')],[],
  headers];
 for(const g of sorted){
  const row=[g.classCode,g.group||'—',g.shift||'—',g.year,g.importIds.size,g.total,g.copied,g.missing.length,
   reportStatusCount(g,'duplicate'),reportOtherRejected(g),reportStatusCount(g,'confirmed_existing'),reportPending(g),reportOtherStatus(g),g.blocked.length,g.indeterminate.length];
  summary.push(row);
  totals.total+=g.total;totals.copied+=g.copied;totals.missing+=g.missing.length;
  totals.duplicates+=reportStatusCount(g,'duplicate');totals.rejectedOther+=reportOtherRejected(g);
  totals.confirmed+=reportStatusCount(g,'confirmed_existing');totals.pending+=reportPending(g);totals.otherStatus+=reportOtherStatus(g);
  totals.blocked+=g.blocked.length;totals.indeterminate+=g.indeterminate.length;
 }
 summary.push(['TOTAL GERAL','','','',sorted.reduce((n,g)=>n+g.importIds.size,0),
  totals.total,totals.copied,totals.missing,totals.duplicates,totals.rejectedOther,totals.confirmed,totals.pending,totals.otherStatus,totals.blocked,totals.indeterminate]);
 const wsSummary=XLSX.utils.aoa_to_sheet(summary);
 wsSummary['!cols']=[{wch:15},{wch:12},{wch:14},{wch:14},{wch:20},{wch:16},{wch:13},{wch:21},{wch:13},{wch:25},{wch:20},{wch:24},{wch:15},{wch:25},{wch:22}];
 wsSummary['!autofilter']={ref:'A4:O'+(summary.length-1)};
 wsSummary['!merges']=[{s:{r:0,c:0},e:{r:0,c:14}}];
 XLSX.utils.book_append_sheet(wb,wsSummary,'Resumo');
 const wsIncomplete=buildIncompleteHistoryWorksheet(incompleteHistory,currentYear(),XLSX);
 XLSX.utils.book_append_sheet(wb,wsIncomplete,'Históricos Incompletos');
 const used=new Set(['resumo','históricos incompletos']);
 for(const g of sorted){
  g.missing.sort((a,b)=>a.name.localeCompare(b.name,'pt-PT',{sensitivity:'base'}));
  g.exceptions.sort((a,b)=>String(a.fileName).localeCompare(String(b.fileName),'pt-PT')||
   Number(a.sourceRow||0)-Number(b.sourceRow||0));
  const title=[g.classCode,g.group].filter(Boolean).join(' — ')||g.classCode;
  const rows=[['RELATÓRIO DE HISTÓRICO ESCOLAR — '+title],
   ['Ano lectivo',g.year],['Turno',g.shift||'—'],['Número de importações',g.importIds.size],
   ['Total de linhas Excel',g.total],['Dados copiados',g.copied],
   ['Aluno não encontrado',g.missing.length],['Duplicados',reportStatusCount(g,'duplicate')],
   ['Rejeitados por outros motivos',reportOtherRejected(g)],
   ['Identidade confirmada',reportStatusCount(g,'confirmed_existing')],
   ['Por rever / criar identidade',reportPending(g)],['Outros estados',reportOtherStatus(g)],
   ['Bloqueados por Não Transita',g.blocked.length],['Situação indeterminada',g.indeterminate.length],[],
   ['Ficheiro','ID da importação','Folha','Linha Excel','N.º de processo','Nome do aluno','Estado real','Motivo registado']];
  const hasDetails=g.exceptions.length||g.blocked.length||g.indeterminate.length;
  if(g.exceptions.length)g.exceptions.forEach(x=>rows.push([
   x.fileName||'—',x.importId||'—',x.sourceSheet||'—',x.sourceRow??'—',
   x.processNumber||'—',x.name||'Nome não registado',x.status||'Estado não registado',x.reason||'Sem motivo registado'
  ]));
  g.blocked.forEach(x=>rows.push(['—','—','Histórico Escolar','—','—',x.name||'Nome não registado','Não Transita','Transferência automática bloqueada']));
  g.indeterminate.forEach(x=>rows.push(['—','—','Histórico Escolar','—','—',x.name||'Nome não registado','Situação indeterminada',x.status||'Situação não registada']));
  if(!hasDetails)rows.push(['—','—','—','—','—','Nenhuma linha fora do estado copiado.','','']);
  const ws=XLSX.utils.aoa_to_sheet(rows);
  ws['!cols']=[{wch:38},{wch:38},{wch:18},{wch:13},{wch:20},{wch:40},{wch:22},{wch:65}];
  ws['!autofilter']={ref:'A16:H'+rows.length};
  ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:7}}];
  const sheetName=safeSheetName([g.classCode,g.group,g.year].filter(Boolean).join(' '),used);
  XLSX.utils.book_append_sheet(wb,ws,sheetName);
 }
 const now=new Date(),stamp=now.getFullYear()+String(now.getMonth()+1).padStart(2,'0')+String(now.getDate()).padStart(2,'0')+'_'+String(now.getHours()).padStart(2,'0')+String(now.getMinutes()).padStart(2,'0');
 XLSX.writeFile(wb,'Relatorio_Historico_Escolar_'+stamp+'.xlsx',{compression:true});
 return {groups:sorted.length,...totals,imports:sorted.reduce((n,g)=>n+g.importIds.size,0),incompleteHistory:incompleteHistory.length};
}
async function onGenerateImportReport(){
 const btn=$('ah-generate-report');if(btn){btn.disabled=true;btn.textContent='A preparar relatório…';}
 try{
  const result=await generateImportReport();
  toast('Relatório gerado: '+result.groups+' turma(s), '+result.imports+' importação(ões), '+result.copied+'/'+result.total+' linhas copiadas, '+result.missing+' não encontradas, '+result.duplicates+' duplicadas, '+result.rejectedOther+' rejeitadas por outros motivos, '+result.blocked+' bloqueadas por Não Transita, '+result.indeterminate+' com situação indeterminada, '+result.otherStatus+' noutros estados e '+result.incompleteHistory+' aluno(s) com histórico incompleto.','success',12000);
 }catch(error){console.error('[Histórico Escolar] Relatório:',error);toast(error.message||'Não foi possível gerar o relatório.','error',9000);}
 finally{if(btn){btn.disabled=false;btn.textContent='📊 Gerar relatório Excel';}}
}
async function openImport(id){
 // Uma abertura explícita do utilizador tem prioridade sobre uma restauração
 // automática que ainda esteja a consultar importações pendentes.
 pendingRestoreSequence++;
 idImportAtual=id;
 try{localStorage.setItem(window._sgeProjectStorageKey('sge_academic_history_last_import'),String(id));}catch(_){}
 await renderImport(id);
}
async function onImportClick(){
 try{
  const input=$('ah-files'),files=Array.from(input?.files||[]);
  const btn=$('ah-import-btn');
  if(!files.length){toast('Seleccione pelo menos um ficheiro Excel antes de iniciar a importação.','warning');return;}
  btn.disabled=true;btn.textContent='A ler a Pauta Final e a copiar dados…';
  pendingImportQueue=[];
  const result=await importFiles(files);
  setReportImportIds(result.filter(x=>x.id).map(x=>x.id));
  const committed=result.filter(x=>x.commit);
  const pendingImports=result.filter(x=>x.id&&(x.pendingRows>0||x.error||x.commitError));
  const fileErrors=result.filter(x=>!x.id&&x.error);
  const alreadyImported=result.filter(x=>x.alreadyImported);
  const resumedImports=result.filter(x=>x.resumed);
  const committedRows=committed.reduce((n,x)=>n+Number(x.commit?.enrollments_created||0),0);
  const updatedRows=committed.reduce((n,x)=>n+Number(x.commit?.enrollments_updated||0),0);
  const committedGrades=committed.reduce((n,x)=>n+Number(x.commit?.grades_created||0),0);
  const repairedRows=resumedImports.reduce((n,x)=>n+Number(x.repairedRows||0),0);
  const repairedGrades=resumedImports.reduce((n,x)=>n+Number(x.repairedGrades||0),0);
  const message=(committedRows?committedRows+' aluno(s) copiados. ':'')+(updatedRows?updatedRows+' matrícula(s) actualizadas. ':'')+committedGrades+' classificações copiadas para o Histórico Escolar.'+
   (repairedGrades?' '+repairedGrades+' classificações recuperadas em '+repairedRows+' matrícula(s) histórica(s), sem duplicar alunos.':'')+
   (alreadyImported.length?' '+alreadyImported.length+' ficheiro(s) já estavam integralmente importados.':'')+
   (resumedImports.length?' '+resumedImports.length+' importação(ões) anterior(es) foram reprocessadas.':'');
  const errorSummary=fileErrors.map(x=>x.file+': '+x.error).join(' | ');
  if(input)input.value='';
  if(pendingImports.length){
   pendingImportQueue=pendingImports.map(x=>x.id);
   const totalPending=pendingImports.reduce((n,x)=>n+Number(x.pendingRows||0),0);
   const technicalFailure=pendingImports.some(x=>x.error||x.commitError);
   toast(message+(totalPending?' Apenas '+totalPending+' linha(s), distribuídas por '+pendingImports.length+' ficheiro(s), precisam da sua intervenção.':technicalFailure?' A gravação automática encontrou uma falha técnica; tente novamente.':'')+(errorSummary?' Ficheiros não processados: '+errorSummary:''),'warning',9000);
   await openImport(pendingImportQueue.shift());
  }else{
   const host=$('ah-review');
   const statusTitle=(committedRows||repairedGrades)?'✓ Dados copiados/recuperados com sucesso':'Nenhum dado foi copiado';
   const errorsHtml=errorSummary?'<div class="alert a-w mt">Ficheiros não processados: '+esc(errorSummary)+'</div>':'';
   if(host)host.innerHTML='<div class="card"><strong>'+statusTitle+'</strong><p>'+esc(message)+'</p><p class="muted">Os alunos foram identificados segundo o modelo do ficheiro e as classificações foram extraídas da «Pauta Final». As classificações recuperadas já estão disponíveis para os termos de frequência e certificados dos alunos associados.</p>'+errorsHtml+'</div>';
   toast(message+(errorSummary?' Alguns ficheiros não foram processados: '+errorSummary:''),errorSummary?'warning':'success',9000);
  }
 }catch(e){console.error('[Histórico Escolar] Importação:',e);toast(e.message||'Falha na importação.','error');}
 finally{const b=$('ah-import-btn');if(b){b.disabled=false;b.textContent='Ler e copiar dados';}}
}
function renderTab(){
 const pane=$('tab-historicoescolar');
 if(!pane)return;
 if(pane.dataset.ahReady==='1'){restorePendingImports();return;}
 pane.dataset.ahReady='1';
 pane.innerHTML='<div class="sh"><div class="sh-title">📚 Histórico Escolar</div></div>'+
  '<div class="card mb"><div class="card-title">Importar histórico escolar</div><p class="muted">Seleccione os ficheiros Excel. O sistema reconhece os modelos 2024/2025 e 2025/2026: no primeiro, lê alunos e classificações da «Pauta Final»; no segundo, identifica os alunos em «Lista dos alunos» e obtém as classificações da «Pauta Final». Só pedirá intervenção quando encontrar nomes ambíguos, duplicados ou dados inconsistentes.</p>'+
  '<div class="fg mt"><label class="fl">Ficheiros Excel (XLSM/XLSX/XLS)</label>'+
  '<input id="ah-files" type="file" accept=".xlsm,.xlsx,.xls" multiple style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0" aria-label="Seleccionar ficheiros Excel do computador">'+
  '<div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">'+
  '<button type="button" class="btn btn-p" id="ah-choose-files">📂 Escolher ficheiros do computador</button>'+
  '<span class="muted" id="ah-files-label" aria-live="polite">Nenhum ficheiro seleccionado.</span></div>'+
  '</div><button type="button" class="btn btn-p mt" id="ah-import-btn">Ler e copiar dados</button></div>'+
  '<div id="ah-pending-imports" class="card mb">A verificar importações por rever…</div>'+
  '<div id="ah-report-actions" class="card mb"><div class="flex wrap aic gap"><div style="flex:1"><strong>Relatório da importação</strong><p class="muted">Resumo por turma, dados copiados e lista alfabética dos alunos não encontrados.</p></div><button type="button" class="btn btn-p" id="ah-generate-report">📊 Gerar relatório Excel</button></div></div>'+
  '<div id="ah-review"></div>';
 $('ah-choose-files')?.addEventListener('click',()=>$('ah-files')?.click());
 $('ah-files')?.addEventListener('change',()=>{
  const files=Array.from($('ah-files')?.files||[]);
  const label=$('ah-files-label');
  if(label)label.textContent=files.length?files.length+' ficheiro(s): '+files.map(f=>f.name).join(', '):'Nenhum ficheiro seleccionado.';
 });
 $('ah-import-btn')?.addEventListener('click',onImportClick);
 $('ah-generate-report')?.addEventListener('click',onGenerateImportReport);
 restoreReportImportIds();
 restorePendingImports();
}
async function restorePendingImports(options={}){
 const restoreToken=++pendingRestoreSequence;
 const host=$('ah-pending-imports');if(!host)return;
 try{
  const imports=await rpc('list_academic_history_imports');
  if(restoreToken!==pendingRestoreSequence)return;
  const pending=(Array.isArray(imports)?imports:[]).filter(x=>x.import_status==='review');
  const details=await Promise.all(pending.map(async item=>{
   const data=await getImport(item.id),rows=data?.rows||[];
   return {...item,pending:rows.filter(r=>['candidate','pending'].includes(r.match_status)).length,
    reviewed:rows.filter(r=>['confirmed_existing','create_new','rejected','duplicate'].includes(r.match_status)).length};
  }));
  if(restoreToken!==pendingRestoreSequence)return;
  // A lista representa exclusivamente trabalho de revisão. Importações sem
  // linhas candidate/pending saem daqui automaticamente, sem botão de conclusão.
  const actionable=details.filter(item=>item.pending>0);
  if(!actionable.length){
   host.innerHTML='<strong>Importações por concluir</strong><p class="muted">Não existem revisões por concluir.</p>';
   return;
  }
  host.innerHTML='<strong>Importações por concluir</strong><p class="muted">Só aparecem importações com linhas que ainda exigem uma decisão. As decisões confirmadas ficam guardadas no servidor.</p>'+
   actionable.map(item=>'<div class="flex wrap aic gap" style="border-top:1px solid var(--br);padding:9px 0"><div style="flex:1;min-width:220px"><strong>'+esc(item.file_name)+'</strong><div class="muted">'+esc(item.source_school_year)+' · '+esc(classNames[item.source_class_code]||item.source_class_code)+' · '+item.pending+' por rever · '+item.reviewed+' resolvidas</div></div><button type="button" class="btn btn-s btn-sm" data-resume-import="'+esc(item.id)+'">Retomar revisão</button><button type="button" class="btn btn-s btn-sm" data-delete-import="'+esc(item.id)+'">Eliminar pendente</button></div>').join('');
  host.querySelectorAll('[data-resume-import]').forEach(btn=>btn.addEventListener('click',()=>openImport(btn.dataset.resumeImport)));
  host.querySelectorAll('[data-delete-import]').forEach(btn=>btn.addEventListener('click',async()=>{
   const id=btn.dataset.deleteImport;
   const item=actionable.find(x=>String(x.id)===String(id));
   if(!item||!confirm('Eliminar as linhas ainda não gravadas da importação «'+item.file_name+'»? As matrículas e classificações já gravadas serão preservadas. Poderá importar novamente o mesmo ficheiro.'))return;
   btn.disabled=true;
   try{
    const deletion=await rpc('delete_academic_history_import_pending',{p_import_id:id});
    try{localStorage.removeItem(window._sgeProjectStorageKey('sge_academic_history_review_draft')+':'+id);if(localStorage.getItem(window._sgeProjectStorageKey('sge_academic_history_last_import'))===String(id))localStorage.removeItem(window._sgeProjectStorageKey('sge_academic_history_last_import'));}catch(_){}
    const review=$('ah-review');
    if(idImportAtual===id&&review)review.innerHTML='<div class="card"><strong>Importação eliminada.</strong><p class="muted">Pode seleccionar novamente o ficheiro Excel para uma nova importação.</p></div>';
    toast('Pendentes eliminados ('+Number(deletion.deleted_rows||0)+' linha(s)); '+Number(deletion.preserved_enrollments||0)+' matrícula(s) histórica(s) preservada(s). Pode importar novamente o ficheiro.','success',9000);
    await restorePendingImports({open:false});
   }catch(error){btn.disabled=false;toast(error.message||'Não foi possível eliminar a importação.','error');}
  }));
  if(options.open===false)return;
  const remembered=(()=>{try{return localStorage.getItem(window._sgeProjectStorageKey('sge_academic_history_last_import'))||'';}catch(_){return '';}})();
  const target=actionable.find(item=>String(item.id)===remembered)||actionable[0];
  if(target&&restoreToken===pendingRestoreSequence) await openImport(target.id);
 }catch(error){if(restoreToken!==pendingRestoreSequence)return;host.innerHTML='<strong>Importações por concluir</strong><p class="muted">Não foi possível recuperar a lista: '+esc(error.message)+'</p>';}
}
const studentHistoryMemoryCache=new Map();
function studentHistoryCacheContext(studentId){
 const userId=String(window.currentUser&&window.currentUser.id||'anonymous').replace(/[^a-zA-Z0-9_-]/g,'_');
 const studentKey=String(studentId||'').replace(/[^a-zA-Z0-9_-]/g,'_');
 let generation='0';
 try{generation=localStorage.getItem(window._sgeProjectStorageKey('sge_academic_history_sync_generation')+':'+userId)||'0';}catch(_){}
 return {key:'__ah_student_history_'+userId+'_'+studentKey,generation};
}
function invalidateStudentHistoryCache(){
 studentHistoryMemoryCache.clear();
 const userId=String(window.currentUser&&window.currentUser.id||'anonymous').replace(/[^a-zA-Z0-9_-]/g,'_');
 const key=window._sgeProjectStorageKey('sge_academic_history_sync_generation')+':'+userId;
 try{
  const current=Number(localStorage.getItem(key)||'0');
  localStorage.setItem(key,String(Number.isFinite(current)?current+1:Date.now()));
 }catch(_){}
}
async function getStudentHistory(currentStudentId,options){
 const force=!!(options&&options.force),fallbackToCache=force&&!!(options&&options.fallbackToCache),context=studentHistoryCacheContext(currentStudentId);
 let fallbackRecords=null;
 if(!force||fallbackToCache){
  const memory=studentHistoryMemoryCache.get(context.key);
  if(memory){
   if(memory.generation===context.generation&&!force)return memory.records;
   if(force&&fallbackToCache&&memory.generation===context.generation)fallbackRecords=memory.records;
  }
  try{
   const local=window.dbGet?await window.dbGet('cfg',context.key):null;
   if(local&&Array.isArray(local.records)){
    const generationMatches=String(local.syncGeneration||'0')===context.generation;
    // Uma geração invalidada significa que a cache pode conter um turno antigo.
     // Mesmo offline, nunca reutilizar esse snapshot: a próxima leitura deve
     // obter a versão confirmada no servidor em vez de ressuscitar dados obsoletos.
     if(!force&&generationMatches){
     studentHistoryMemoryCache.set(context.key,{generation:String(local.syncGeneration||'0'),records:local.records});
     return local.records;
    }
    if(force&&fallbackToCache&&generationMatches)fallbackRecords=local.records;
   }
  }catch(error){console.warn('[Histórico Escolar] Não foi possível ler a cache local do aluno:',error);}
 }
 let data;
 try{data=await rpc('get_student_academic_history',{p_current_student_id:String(currentStudentId)});}
 catch(error){if(fallbackRecords)return fallbackRecords;throw error;}
 const records=Array.isArray(data)?data:[];
 studentHistoryMemoryCache.set(context.key,{generation:context.generation,records});
 if(window.dbPutRemote){
  try{await window.dbPutRemote('cfg',{k:context.key,id:context.key,records,syncGeneration:context.generation,cachedAt:Date.now()});}
  catch(error){console.warn('[Histórico Escolar] Não foi possível persistir a cache do aluno:',error);}
 }
 return records;
}
async function saveManualTermData(payload){
 if(!canManageHistory())throw new Error('Apenas a Administração ou a Secretaria podem editar o Histórico Escolar.');
 if(!payload||!payload.currentStudentId||!payload.enrollment||!Array.isArray(payload.grades))throw new Error('Dados incompletos para guardar o Termo de Frequência.');
 return rpc('save_manual_academic_history_term',{
  p_current_student_id:String(payload.currentStudentId),
  p_enrollment:payload.enrollment,
  p_grades:payload.grades,
  p_reason:payload.reason||'Edição manual no Termo de Frequência'
 });
}
function compareSchoolYearsDesc(a,b){
 const parts=value=>String(value||'').match(/\d+/g)?.map(Number)||[];
 const aa=parts(a),bb=parts(b);
 for(let i=0;i<Math.max(aa.length,bb.length);i++){
  const diff=(bb[i]||0)-(aa[i]||0);
  if(diff)return diff;
 }
 return String(b||'').localeCompare(String(a||''),'pt-PT');
}
function chooseEnrollment(items,classCode){
 // A matrícula cronologicamente mais recente é a que determina a situação
 // final da classe. Não promover uma tentativa antiga aprovada acima de uma
 // tentativa posterior reprovada.
 return items.filter(x=>x.enrollment.class_code===classCode)
  .sort((a,b)=>compareSchoolYearsDesc(a.enrollment.school_year,b.enrollment.school_year)||
   Number(b.enrollment.attempt_number||0)-Number(a.enrollment.attempt_number||0)||
   String(b.enrollment.updated_at||b.enrollment.created_at||'').localeCompare(String(a.enrollment.updated_at||a.enrollment.created_at||'')))[0]||null;
}
function isNonTransitaEnrollment(enrollment){
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
 const status=normalize(enrollment?.final_status);
 const observation=normalize(enrollment?.final_observation);
 return status==='reprovado'||status==='nao transita'||observation==='nao transita'||observation==='reprovado';
}
function historicalLanguageFor(enrollment,gradeVariant){
 const variant=String(enrollment?.foreign_language||gradeVariant||'').toLowerCase();
 if(variant==='frances')return 'Língua Francesa';
 if(variant==='ingles')return 'Língua Inglesa';
 return '';
}
function mapGrades(item){
 const by={};
 const enrollment=item.enrollment||item;
 const allGrades=item.grades||enrollment.grades||[];
 for(const g of allGrades){
  let variant=g.discipline_variant||'';
  if(g.discipline_code==='lingua_estrangeira'&&enrollment.foreign_language){
   if(variant&&variant!==enrollment.foreign_language)continue;
   if(!variant){
    const hasSelectedVariant=allGrades.some(other=>other.discipline_code===g.discipline_code&&other.grade_type===g.grade_type&&other.discipline_variant===enrollment.foreign_language);
    if(hasSelectedVariant)continue;
    variant=enrollment.foreign_language;
   }
  }
  const key=g.discipline_code+(variant?'|'+variant:'');
  by[key] ||= {mt1:null,mt2:null,mt3:null,mfd:null,final:null,ne:null,rec:null,discipline:g.discipline_name,variant,_academicHistory:true,_manualOverride:false};
  const type=String(g.grade_type||'').toUpperCase();
  if(['MT1','MT2','MT3','MFD'].includes(type)&&g.grade_source==='manual')by[key]._manualOverride=true;
  if(['MT1','MT2','MT3'].includes(type))by[key][type.toLowerCase()]=g.grade_value;
  else if(type==='MFD')by[key].mfd=g.grade_value;
  else if(type==='FINAL')by[key].final=g.grade_value;
  else if(type==='NE'||type==='REC')by[key][type.toLowerCase()]=g.grade_value;
 }
 return by;
}
function normalizeTermClassCode(value){
 const raw=String(value||'').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const match=raw.match(/^(?:([789])(?:A|ª)?(?:\s*CLASSE)?|EJA\s*([12])|([12])º?\s*ANO\s*EJA)$/);
 return match?(match[1]||('EJA'+(match[2]||match[3]))):raw;
}
async function getTermData(student){
 if(!canReadTermHistory(student)){
  const message='A conta não tem uma atribuição de Director de Turma reconhecida para esta classe e turma.';
  console.warn('[Histórico Escolar] Consulta histórica recusada:',{studentId:student&&student.id,classe:student&&student.classe,turma:student&&student.turma});
  toast(message,'error');
  return {students:[],notes:[],blockedTransfers:[],historyLoadError:message};
 }
 let history=[];
 try{
  // Consultar sempre a fonte central. navigator.onLine pode estar incorrecto
  // em PWA/mobile e uma cache vazia não pode impedir a leitura após o sync.
  // A cache só é usada como fallback se a consulta remota falhar.
  history=await getStudentHistory(student.id,{force:true,fallbackToCache:true});
 }catch(error){
  console.error('[Histórico Escolar] Falha ao consultar o histórico necessário para os Termos de Frequência:',error);
  toast('Não foi possível carregar o histórico das classes anteriores. Verifique a ligação e as permissões da conta. Detalhe: '+String(error&&error.message||error),'error');
  return {students:[],notes:[],blockedTransfers:[],historyLoadError:String(error&&error.message||error)};
 }
 const currentClass=normalizeTermClassCode(student.classe);
 const classes=currentClass==='EJA2'?['EJA1']:currentClass==='9'?['7','8']:currentClass==='8'?['7']:[];
 const selected=classes.map(cl=>chooseEnrollment(history,cl)).filter(Boolean);
 const students=[],notes=[],blockedTransfers=[];
 for(const item of selected){
  const e=item.enrollment;
  if(isNonTransitaEnrollment(e)){
   blockedTransfers.push({
    studentId:String(student.id),studentName:String(student.nome||student.full_name||''),
    sourceClass:e.class_code,sourceClassName:classNames[e.class_code]||e.class_code,
    schoolYear:e.school_year,status:e.final_observation||e.final_status||'Não Transita',
    reason:'Transferência automática bloqueada: situação histórica Não Transita.'
   });
  }
  const synthetic='academic-history:'+e.id;
  const record={
   id:synthetic,nome:student.nome,processo:student.processo,ordem:e.order_number||'',ordemOrigem:e.order_number_source||'',classe:e.class_code,
   anoLectivo:e.school_year,turma:e.group_name||'',periodo:e.shift||student.periodo,
   lingua:e.foreign_language==='frances'?'Francês':e.foreign_language==='ingles'?'Inglês':'',
   _historicoCentral:true,_historicoStatus:e.final_status,_historicoEnrollment:e,_historicoBloqueadoTransicao:isNonTransitaEnrollment(e),
   _historicoSourceRow:e.source_row||null
  };
  students.push(record);
  const by=mapGrades(item);
  Object.entries(by).forEach(([key,g])=>{
   const [code,variant]=key.split('|');
   let disc=disciplineNames[code]||g.discipline;
   if(code==='lingua_estrangeira'){
    disc=historicalLanguageFor(e,variant);
    if(!disc)return;
   }
   const norm=(window.AcademicHistoryMatching?.normalizeStudentName||((x)=>x))(disc);
   notes.push({
    id:'ah:'+e.id+':'+key,alunoId:synthetic,disciplina:disc,anoLectivo:e.school_year,
    mt1:g.mt1,mt2:g.mt2,mt3:g.mt3,ne:g.ne,rec:g.rec,final:g.final,_historicMFD:g.mfd,_historicFinal:g.final??null,_manualOverride:!!g._manualOverride,_academicHistory:true
   });
  });
 }
 return {students,notes,blockedTransfers};
}
async function fetchHistoryRows(client,table,columns,filter){
 const rows=[],pageSize=500;
 for(let from=0;;from+=pageSize){
  let query=client.from(table).select(columns).order('id',{ascending:true});
  if(filter)query=filter(query);
  const {data,error}=await query.range(from,from+pageSize-1);
  if(error)throw new Error('Não foi possível consultar '+table+': '+(error.message||error));
  const page=Array.isArray(data)?data:[];
  rows.push(...page);
  if(page.length<pageSize)break;
 }
 return rows;
}
async function fetchHistoryRowsByIds(client,table,columns,column,ids){
 const rows=[];
 for(let i=0;i<ids.length;i+=100){
  const batch=ids.slice(i,i+100);
  const part=await fetchHistoryRows(client,table,columns,q=>q.in(column,batch));
  rows.push(...part);
 }
 return rows;
}
async function materializeHistoryEnrollments(enrollments){
 const client=sb();
 if(!client||typeof client.from!=='function')throw new Error('Ligação ao Supabase indisponível para consultar o Histórico Escolar.');
 if(!canManageHistory())throw new Error('Apenas a Administração ou a Secretaria podem consultar históricos escolares.');
 if(!enrollments.length)return {students:[],notes:[],source:'academic_history'};
 const studentIds=[...new Set(enrollments.map(e=>e.academic_student_id).filter(Boolean))];
 const curriculumIds=[...new Set(enrollments.map(e=>e.curriculum_id).filter(Boolean))];
 const enrollmentIds=enrollments.map(e=>e.id);
 const [studentRows,curriculumRows,gradeRows]=await Promise.all([
  fetchHistoryRowsByIds(client,'academic_history_students','id,process_number,full_name,birth_date,sex','id',studentIds),
  fetchHistoryRowsByIds(client,'academic_history_curricula','id,curriculum_key,curriculum_name,learning_path,class_code','id',curriculumIds),
  fetchHistoryRowsByIds(client,'academic_history_grades','id,enrollment_id,discipline_code,discipline_name,grade_type,grade_value,discipline_variant,assessment_period,raw_formula,raw_value,grade_source','enrollment_id',enrollmentIds)
 ]);
 const studentsById=new Map(studentRows.map(x=>[String(x.id),x]));
 const curriculaById=new Map(curriculumRows.map(x=>[String(x.id),x]));
 const gradesByEnrollment=new Map();
 gradeRows.forEach(g=>{const key=String(g.enrollment_id);if(!gradesByEnrollment.has(key))gradesByEnrollment.set(key,[]);gradesByEnrollment.get(key).push(g);});
 const students=[],notes=[];
 for(const e of enrollments){
  const source=studentsById.get(String(e.academic_student_id))||{};
  const curriculum=curriculaById.get(String(e.curriculum_id))||{};
  const synthetic='academic-history:'+e.id;
  const record={
   id:synthetic,nome:source.full_name||'',processo:source.process_number||'',
   dnasc:source.birth_date||null,sexo:source.sex||null,ordem:e.order_number||'',
   ordemOrigem:e.order_number_source||'',classe:e.class_code,anoLectivo:e.school_year,
   turma:e.group_name||'',periodo:e.shift||'',lingua:e.foreign_language==='frances'?'Francês':e.foreign_language==='ingles'?'Inglês':'',
   _academicStudentId:e.academic_student_id,_historyEnrollmentId:e.id,
   _historicoCentral:true,_historicoStatus:e.final_status,_historicoEnrollment:e,
   _historicoCurriculum:curriculum,_historicoSource:e.record_source||'import',_historicoSourceRow:e.source_row||null
  };
  students.push(record);
  const by=mapGrades({enrollment:e,grades:gradesByEnrollment.get(String(e.id))||[]});
  Object.entries(by).forEach(([key,g])=>{
   const [code,variant]=key.split('|');
   let discipline=disciplineNames[code]||g.discipline;
   if(code==='lingua_estrangeira'){
    discipline=historicalLanguageFor(e,variant);
    if(!discipline)return;
   }
   notes.push({
    id:'ah:'+e.id+':'+key,alunoId:synthetic,disciplina:discipline,
    disciplina_code:code,disciplina_variant:variant||'',anoLectivo:e.school_year,
    mt1:g.mt1,mt2:g.mt2,mt3:g.mt3,mfd:g.mfd,ne:g.ne,rec:g.rec,final:g.final,
    _historicMFD:g.mfd,_historicFinal:g.final??null,_academicHistory:true
   });
  });
 }
 return {students,notes,source:'academic_history'};
}
async function listSchoolYears(){
 if(!canManageHistory())throw new Error('Apenas a Administração ou a Secretaria podem consultar anos históricos.');
 const client=sb();
 if(!client||typeof client.from!=='function')throw new Error('Ligação ao Supabase indisponível.');
 const rows=await fetchHistoryRows(client,'academic_history_enrollments','id,school_year,academic_student_id');
 const studentsByYear=new Map();
 rows.forEach(row=>{
  const year=String(row.school_year||'').trim(),studentId=String(row.academic_student_id||'');
  if(!year)return;
  if(!studentsByYear.has(year))studentsByYear.set(year,new Set());
  if(studentId)studentsByYear.get(year).add(studentId);
 });
 return [...studentsByYear.entries()].map(([year,students])=>({year,count:students.size}))
  .sort((a,b)=>b.year.localeCompare(a.year,'pt-PT'));
}
async function getYearData(year){
 const key=String(year||'').trim();
 if(!key)throw new Error('Indique o ano lectivo que pretende consultar.');
 if(!canManageHistory())throw new Error('Apenas a Administração ou a Secretaria podem consultar anos históricos.');
 const client=sb();
 if(!client||typeof client.from!=='function')throw new Error('Ligação ao Supabase indisponível.');
 const enrollments=await fetchHistoryRows(client,'academic_history_enrollments',
  'id,academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,order_number_source,shift,learning_path,foreign_language,attempt_number,final_status,final_observation,source_file_name,source_sheet,source_row,record_source',
  q=>q.eq('school_year',key));
 return materializeHistoryEnrollments(enrollments);
}
async function getStudentHistoryByAcademicId(academicStudentId){
 const key=String(academicStudentId||'').trim();
 if(!key)throw new Error('Identidade histórica não indicada.');
 if(!canManageHistory())throw new Error('Apenas a Administração ou a Secretaria podem consultar históricos.');
 const client=sb();
 if(!client||typeof client.from!=='function')throw new Error('Ligação ao Supabase indisponível.');
 const enrollments=await fetchHistoryRows(client,'academic_history_enrollments',
  'id,academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,order_number_source,shift,learning_path,foreign_language,attempt_number,final_status,final_observation,source_file_name,source_sheet,source_row,record_source',
  q=>q.eq('academic_student_id',key));
 return materializeHistoryEnrollments(enrollments);
}
async function renderStudentHistory(studentId,target){
 const host=target||$('academic-history-student-panel');
 if(!host)return;
 host.innerHTML='<div class="card">A consultar o histórico escolar…</div>';
 try{
  const records=await getStudentHistory(studentId,{force:true});
  if(!records.length){host.innerHTML='<div class="card"><strong>Histórico Escolar</strong><p class="muted">Ainda não existe um histórico associado a este aluno. Reveja uma importação e associe a identidade ao aluno actual.</p></div>';return;}
  host.innerHTML='<div class="card"><div class="card-title">📚 Consultar Histórico Escolar</div>'+
   records.map(item=>{
    const e=item.enrollment,c=item.curriculum||{};
    const grades=item.grades||[];
    const visibleGrades=grades.filter(g=>{
      if(g.discipline_code!=='lingua_estrangeira'||!e.foreign_language)return true;
      if(g.discipline_variant&&g.discipline_variant!==e.foreign_language)return false;
      if(!g.discipline_variant&&grades.some(other=>other.discipline_code===g.discipline_code&&other.grade_type===g.grade_type&&other.discipline_variant===e.foreign_language))return false;
      return true;
    });
    const hasManualGrade=visibleGrades.some(g=>g.grade_source==='manual');
    const sourceLabel=e.record_source==='manual'?'Registo manual':(e.source_file_name||'Importação');
    const manualLabel=hasManualGrade?' · Contém classificações corrigidas manualmente':'';
    const by={};
    visibleGrades.forEach(g=>{
      const name=g.discipline_code==='lingua_estrangeira'?historicalLanguageFor(e,g.discipline_variant||e.foreign_language):g.discipline_name;
      if(!name)return;
      (by[name] ||= {})[g.grade_type]=g.grade_value;
    });
    const rows=Object.entries(by).map(([name,g])=>'<tr><td>'+esc(name)+'</td><td class="tc">'+esc(g.MT1??'—')+'</td><td class="tc">'+esc(g.MT2??'—')+'</td><td class="tc">'+esc(g.MT3??'—')+'</td><td class="tc">'+esc(g.MFD??g.MFED??'—')+'</td><td class="tc">'+esc(g.FINAL??'—')+'</td><td class="tc">'+esc(g.NE??'—')+'</td><td class="tc">'+esc(g.REC??'—')+'</td></tr>').join('');
    return '<details open style="border:1px solid var(--br);border-radius:8px;padding:10px;margin:8px 0"><summary><strong>'+esc(classNames[e.class_code]||e.class_code)+'</strong> · '+esc(e.school_year)+' · Nº ordem '+esc(e.order_number||'—')+(e.order_number_source==='column_header'?'':'')+' · Turma '+esc(e.group_name||'—')+' · Tentativa '+esc(e.attempt_number)+' · '+esc(e.final_status||'Por apurar')+'</summary>'+
     '<div class="muted" style="margin:8px 0">Currículo: '+esc(c.name||'')+' · Turno: '+esc(e.shift||'—')+' · Origem: '+esc(sourceLabel)+esc(manualLabel)+' · Folha: '+esc(e.source_sheet||'—')+' · Linha: '+esc(e.source_row||'—')+'</div>'+
     '<div class="tbl-wrap"><table><thead><tr><th>Disciplina</th><th>MT1</th><th>MT2</th><th>MT3</th><th>MFD</th><th>Final oficial</th><th>NE</th><th>REC</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>';
   }).join('')+'</div>';
 }catch(e){host.innerHTML='<div class="alert a-w">Não foi possível consultar o histórico: '+esc(e.message)+'</div>';}
}
function attachHistoryButton(){
 if(window._ahHistoryButtonBound)return;
 window._ahHistoryButtonBound=true;
 document.addEventListener('click',e=>{
  const btn=e.target.closest('.btn-consultar-historico');
  if(!btn)return;
  const id=btn.dataset.alunoId;
  const host=$('academic-history-student-panel');
  if(host){host.style.display='block';renderStudentHistory(id,host);}
 });
}
function patchGetN(){
 if(window._ahGetNPatched||typeof window.getN!=='function')return;
 const original=window.getN;
 window.getN=function(notas,aid,disc,ano){
  const central=(notas||[]).find(n=>n&&n._academicHistory&&n.alunoId===aid&&n.anoLectivo===ano&&
   String(n.disciplina||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()===
   String(disc||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
  return central||original(notas,aid,disc,ano);
 };
 window._ahGetNPatched=true;
}
function patchCertificateCalc(){
 if(window._ahCertPatched||typeof window.calcNotasCiclo!=='function')return;
 const original=window.calcNotasCiclo;
 window.calcNotasCiclo=async function(student,dadosPartilhados){
  const result=await original(student,dadosPartilhados);
  const cycle=result.ciclo||(['EJA1','EJA2'].includes(student.classe)?['EJA1','EJA2']:['7','8','9']);
  const idx=cycle.indexOf(student.classe);
  if(idx<=0)return result;

  // A consulta central é obrigatória quando o Certificado depende de classes
  // anteriores. Não emitir um documento aparentemente completo com cache vazia.
  const history=await getStudentHistory(student.id,{force:true});
  const currentYear=String(student.anoLectivo||'');
  const currentEnrollment=history.find(item=>
   String(item.enrollment?.school_year||'')===currentYear &&
   String(item.enrollment?.class_code||'')===String(student.classe||'')
  );
  if(currentEnrollment){
   result._academicHistoryCurrentStatusPresent=true;
   result._academicHistoryCurrentStatus=String(currentEnrollment.enrollment.final_status||'por_apurar');
  }
  for(let i=0;i<idx;i++){
   const cl=cycle[i],item=chooseEnrollment(history,cl);
   if(!item)continue;
   const e=item.enrollment,grades=mapGrades(item),disciplines=[];
   if(!e.school_year)throw new Error('Certificado cancelado: o histórico central da '+cl+' não identifica o ano lectivo.');
   const requiresDecisionFallback=Object.values(grades).some(g=>
    !g._manualOverride&&(g.final===null||g.final===undefined||g.final==='')&&g.mfd!==null&&g.mfd!==undefined&&g.mfd!==''
   );
   if(requiresDecisionFallback){
    if(typeof window._sgeExigirDecisoesConselhoActualizadas!=='function'){
     throw new Error('Certificado cancelado: o resolvedor remoto das decisões do Conselho não está disponível.');
    }
    await window._sgeExigirDecisoesConselhoActualizadas(e.school_year);
   }
   // Uma matrícula central confirmada substitui a coluna legada inteira.
   result.npClasse[cl]={};
   const alunoHistorico={...student,id:student.id,classe:cl};
   Object.entries(grades).forEach(([key,g])=>{
    const [code,variant]=key.split('|');
    if(cl.startsWith('EJA')&&code==='educacao_fisica')return;
    let disc=disciplineNames[code]||g.discipline;
    if(code==='lingua_estrangeira'){
     disc=historicalLanguageFor(e,variant);
     if(!disc)return;
    }
    if(cl==='9'&&/empreendedorismo/i.test(disc))return;
    const mfd=g.mfd==null||g.mfd===''?null:Number(g.mfd);
    const nota={mt1:g.mt1,mt2:g.mt2,mt3:g.mt3,ne:g.ne,rec:g.rec};
    // A classificação FINAL foi consolidada na transição anual e já incorpora
    // a decisão oficial do Conselho. Nunca a recalcular com o ID operacional actual.
    const finalArquivada=g.final==null||g.final===''?null:Number(g.final);
    const oficial=g._manualOverride
      ? (mfd!==null&&Number.isFinite(mfd)?mfd:null)
      : (Number.isFinite(finalArquivada)
        ? finalArquivada
        : (mfd!==null&&Number.isFinite(mfd)
          ? (typeof window._sgeNotaFinalOficial==='function'
            ? window._sgeNotaFinalOficial(alunoHistorico,disc,nota,e.school_year,mfd,false)
            : mfd)
          : null));
    if(oficial===null||oficial===undefined||!Number.isFinite(Number(oficial)))return;
    result.npClasse[cl][disc]=Math.round(Number(oficial));
    disciplines.push(disc);
   });
   result.disciplinasPorClasse[cl]=Array.from(new Set(disciplines));
  }

  const all=new Set();
  Object.values(result.disciplinasPorClasse||{}).forEach(ds=>(ds||[]).forEach(d=>all.add(d)));
  const certificateOrder=['Língua Portuguesa','Língua Inglesa','Língua Francesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral','Educação Laboral e Empreendedorismo','Empreendedorismo'];
  const rank=d=>{const i=certificateOrder.indexOf(d);return i<0?999:i;};
  result.dd=Array.from(all).sort((a,b)=>rank(a)-rank(b)||String(a).localeCompare(String(b),'pt-PT'));
  result.mFinais={};
  result.dd.forEach(d=>{
   const values=cycle.slice(0,idx+1).filter(cl=>(result.disciplinasPorClasse[cl]||[]).includes(d))
    .map(cl=>result.npClasse[cl]?.[d]).filter(v=>v!=null&&Number.isFinite(Number(v))).map(Number);
   result.mFinais[d]=values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length):null;
  });
  const isEJA=student.classe==='EJA2';
  const slots=isEJA?['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral']:
   ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
  const valuesBySlot={};
  cycle.slice(0,idx+1).forEach(cl=>(result.disciplinasPorClasse[cl]||[]).forEach(d=>{
   const slot=d==='Língua Inglesa'||d==='Língua Francesa'?'Língua Estrangeira':
    /Educação Laboral e Empreendedorismo|Empreendedorismo/i.test(d)?'Ed. Laboral':
    /Educação Moral|E\.M\.C/i.test(d)?'E.M.C':/Educação Visual|E\.V\.P/i.test(d)?'E.V.P':
    /Educação Física|Ed\. Física/i.test(d)?'Ed. Física':d;
   const v=result.npClasse[cl]?.[d];if(v==null)return;(valuesBySlot[slot] ||= []).push(Number(v));
  }));
  const averages=slots.map(slot=>{
   const v=valuesBySlot[slot]||[];
   return v.length?Math.round(v.reduce((a,b)=>a+b,0)/v.length):null;
  }).filter(value=>value!==null);
  result.mGeral=averages.length?Math.round(averages.reduce((a,b)=>a+b,0)/averages.length):null;
  return result;
 };
 window._ahCertPatched=true;
}
function install(){
 // Instalar os motores de consulta usados pelos documentos mesmo quando a
 // aba de gestão do Histórico Escolar não está montada no DOM.
 if(canManageHistory()){patchGetN();patchCertificateCalc();}
 if(!document.getElementById('tab-historicoescolar'))return;
 // A sessão Supabase pode ser restaurada depois do DOMContentLoaded. Não
 // abandonar a instalação por ainda não existir currentUser nesse instante.
 if(canManageHistory()){
  const nav=document.getElementById('nav-body-secretaria');
  if(nav&&!nav.querySelector('[data-tab="historicoescolar"]')){
   const b=document.createElement('button');b.className='nav-btn';b.dataset.tab='historicoescolar';
   b.innerHTML='<span class="nav-icon">📚</span>Importar Histórico Escolar';
   b.style.display='';nav.appendChild(b);
  }
  renderTab();
  attachHistoryButton();
 }
}
// Revalidar quando o utilizador abre a aba: cobre sessões restauradas sem
// depender exclusivamente de eventos emitidos durante o login.
if(!window._academicHistoryTabClickBound){
 window._academicHistoryTabClickBound=true;
 document.addEventListener('click',event=>{
  const trigger=event.target&&event.target.closest&&event.target.closest('[data-tab="historicoescolar"]');
  if(!trigger)return;
  setTimeout(()=>{
   if(canManageHistory()){
    install();
    renderTab();
   }
  },0);
 });
}
window.AcademicHistory={buildImportReportGroups,generateImportReport,
 version:VERSION,
 getStudentHistory,
 invalidateStudentHistoryCache,
 saveManualTermData,
 getTermData,
 listSchoolYears,
 getYearData,
 getStudentHistoryByAcademicId,
 renderStudentHistory,
 openImport,
 buildIncompleteHistoryRows,
 buildIncompleteHistoryWorksheet,
 chooseLatestIncompleteEnrollment,
 expectedHistoricalSchoolYear,
 buildCurrentIndex,
 matchCurrentFast
};
document.addEventListener('DOMContentLoaded',install);
window.addEventListener('sge-login-ok',install);
window.addEventListener('supabase-ready',install);
// Se Certificados for carregado depois, instalar também a integração de notas históricas.
window.addEventListener('sge-certificados-ready',()=>{if(canManageHistory())patchCertificateCalc();});
setTimeout(install,0);
})();
