(function(){
'use strict';
const $=id=>document.getElementById(id);
const state={books:[],preview:null,existing:[],currentYearStudents:[],priorYearStudents:[],existingLoaded:false,yearExists:false,hasOperationalYears:false,previewOnly:false,hasPreviousOperationalYear:false,mode:'grade_import'};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const client=()=>window._SB?.db?._supabaseClientWrite||window._SB?.db?._supabaseClient||null;
const setStatus=(msg,error=false)=>{const el=$('sge-oper-import-status');if(el){el.textContent=msg;el.style.color=error?'#b42318':'var(--tx2)';}};
function applyPreviewOnlyLock(){
 if(!state.previewOnly||!state.preview)return;
 state.preview.errors.push({code:'migration_required',message:'Migração SQL da importação operacional ainda não aplicada. Esta pré-visualização é apenas de leitura; a confirmação permanece bloqueada.'});
 state.preview.can_commit=false;
 state.preview.summary.errors=state.preview.errors.length;
}
function isMissingOperationalTable(error){
 const code=String(error?.code||'');
 const message=String(error?.message||'');
 return (code==='PGRST205'||code==='PGRST204'||code==='42P01'||code==='42703')&&/operational_academic_years|operational_year_import_batches|operational_year_import_pending_reviews|operational_year_roster_reconcile_batches|operational_year_roster_reconcile_pending_reviews|partial_parent|partial_child_of|academic_history_student_links|academic_history_enrollments/i.test(message);
}
function invalidatePreview(){
 state.preview=null;state.books=[];state.existing=[];state.existingLoaded=false;state.previewOnly=false;
 const confirmButton=$('sge-oper-import-confirm');if(confirmButton)confirmButton.disabled=true;
 const wrap=$('sge-oper-import-students-wrap');if(wrap)wrap.style.display='none';
 const summary=$('sge-oper-import-summary');if(summary)summary.textContent='';
 const errors=$('sge-oper-import-errors');if(errors)errors.textContent='';
 setStatus('A selecção do ano ou dos livros foi alterada. Volte a analisar antes de confirmar.');
}
function renderPreview(){
 const p=state.preview;if(!p)return;
 const summary=$('sge-oper-import-summary');
 const isRoster=state.mode==='roster_reconcile';
 summary.innerHTML=isRoster
  ?'<b>'+p.summary.students+'</b> alunos · <b>'+p.summary.new_students+'</b> novos · <b>'+p.summary.previous_matches+'</b> associados ao ano anterior · <b>'+p.summary.current_updates+'</b> IDs actuais preservados · <b>'+(p.summary.pending_review||0)+'</b> <span style="color:#b54708">pendentes de revisão</span> · <b>'+(p.summary.needs_transition_review||0)+'</b> <span style="color:#b42318">Verificar Aluno</span> · <b>'+(p.summary.ignored_students||0)+'</b> desistentes excluídos · <b>'+p.summary.errors+'</b> bloqueios'
  :'<b>'+p.summary.students+'</b> alunos · <b>'+p.summary.importable_students+'</b> importáveis · <b>'+p.summary.new_students+'</b> novos · <b>'+p.summary.matched_students+'</b> associados · <b>'+p.summary.notes+'</b> mini-pautas · <b>'+(p.summary.pending_review||0)+'</b> <span style="color:#b54708">pendentes de revisão</span> · <b>'+(p.summary.needs_transition_review||0)+'</b> <span style="color:#b42318">Verificar Aluno</span> · <b>'+(p.summary.ignored_students||0)+'</b> ignorados · <b>'+p.summary.errors+'</b> bloqueios';
 const errors=$('sge-oper-import-errors');
 const warningHtml=(p.warnings||[]).map(w=>{
  const context=[w.student,w.file].filter(Boolean).join(' · ')||'Classificação oficial aplicada';
  const label=w.code==='identity_pending_review'?'Pendente de revisão administrativa':w.code==='failed_student_appears_promoted'?'⚠ Verificar Aluno':w.code==='desistente_ignored'?'Desistente ignorado':w.code==='student_without_grades_ignored'?'Sem classificações — ignorado':w.code==='official_final_only'?'Pauta Final usada sem Mini-Pauta':w.code==='missing_final_row_included'?'Sem linha na Pauta Final — aluno incluído com Mini-Pautas':'Pauta Final prevalece';
  const details=(w.details||[]).map(d=>{
   const parts=[d.discipline_name||d.discipline_code,d.grade_type,
    d.mini_value!==undefined?'Mini-Pauta: '+d.mini_value:null,
    d.official_value!==undefined?'Pauta Final: '+d.official_value:null,
    d.official_source_sheet||null,d.official_source_cell||null].filter(Boolean);
   return parts.join(' · ');
  }).filter(Boolean).join(' | ');
  return '<div style="padding:7px 8px;border-bottom:1px solid var(--bd)"><b>'+esc(label)+'</b> — '+esc(context)+
   '<div style="font-size:12px;color:var(--tx2)">'+esc(w.message||(w.count||0)+' classificação(ões) reconciliada(s) pela fonte oficial')+(details?' · '+esc(details):'')+'</div></div>';
 }).join('');
 const errorHtml=(p.errors||[]).map(e=>{
  const context=[e.student,e.file,e.message].filter(Boolean).join(' · ')||'Requer revisão';
  const count=e.count?'<div style="font-size:12px;color:var(--tx2)">'+esc(e.count)+' classificação(ões)/ocorrência(s) a rever</div>':'';
  const details=(e.details||[]).map(d=>{
   const parts=[d.discipline_name||d.discipline_code,d.grade_type,d.status,d.formula_reason].filter(Boolean);
   return parts.join(' · ');
  }).filter(Boolean).join(' | ');
  return '<div style="padding:6px 8px;border-bottom:1px solid var(--bd)"><b>'+esc(e.code)+'</b> — '+esc(context)+count+(details?'<div style="font-size:12px;color:var(--tx2);margin-top:3px">'+esc(details)+'</div>':'')+'</div>';
 }).join('');
 const ignoredHtml=(p.ignored_students||[]).map(item=>'<div style="padding:6px 8px;border-bottom:1px solid var(--bd)"><b>'+esc(item.reason==='desistente'?'Desistente ignorado':'Sem classificações')+'</b> — '+esc(item.student)+' · '+esc(item.file)+' · linha '+esc(item.source_row||'—')+' · ordem '+esc(item.order_number||'—')+'</div>').join('');
 errors.innerHTML=(warningHtml?'<div class="alert a-warn"><b>Avisos e classificações oficiais</b></div>'+warningHtml:'')+
  (ignoredHtml?'<div class="alert a-warn"><b>Registos excluídos da importação</b></div>'+ignoredHtml:'')+
  (errorHtml||'<div class="alert a-ok">Sem bloqueios detectados.</div>');
 const list=$('sge-oper-import-students');
 list.innerHTML=p.students.map((x,i)=>{
  const targetYear=String($('sge-oper-import-year').value||''),priorYear=previousSchoolYear(targetYear);
  const targetClass=String(x.student.classe||'').toUpperCase().replace(/\s+/g,'');
  const allowedPrevious={'7':['7'],'8':['7','8'],'9':['8','9'],'EJA1':['EJA1'],'EJA2':['EJA1','EJA2']}[targetClass]||[];
  const candidates=(x.source.match_candidates&&x.source.match_candidates.length)?x.source.match_candidates:
   state.existing.filter(v=>{
    const candidateYear=String(v.anoLectivo||v.school_year||''),candidateClass=String(v.classe||v.class_code||'').toUpperCase().replace(/\s+/g,'');
    if(candidateYear===targetYear)return candidateClass===targetClass;
    if(candidateYear!==priorYear||!allowedPrevious.includes(candidateClass))return false;
    if(candidateClass!==targetClass){
     const status=String(v.final_status||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
     return /^(aprovado|apto|transita)$/.test(status)||/reprov|nao apto|nao transita/.test(status);
    }
    return true;
   }).map(v=>({id:v.id,name:v.nome||v.name||v.full_name,class_code:v.classe||v.class_code||'',turma:v.turma||'',
    process_number:v.processo||v.process_number||'',enrollment_number:v.matricula||v.enrollment_number||'',
    birth_date:v.dnasc||v.birth_date||'',sex:v.sexo||v.sex||'',match_scope:String(v.anoLectivo||v.school_year)===targetYear?'current_year':'previous_year',
    requires_transition_review:/reprov|nao apto|nao transita/.test(String(v.final_status||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())&&String(v.classe||v.class_code||'').toUpperCase().replace(/\s+/g,'')!==targetClass,
    reason:'aluno existente'}));
  const needs=x.match_status==='manual_review';
  const allowNew=String(x.admin_review_reason||'').startsWith('IDENTITY_REVIEW_REQUIRED:');
  const newOption=allowNew?'<option value="__new__">Registar como aluno novo</option>':'';
  const select=needs?'<select class="fc sge-oper-match" data-index="'+i+'" style="min-width:280px"><option value="">Seleccionar aluno existente…</option>'+newOption+candidates.map(c=>{
   const details=[c.class_code?('Classe '+c.class_code):null,c.turma?('Turma '+c.turma):null,c.process_number?('Proc. '+c.process_number):null,c.enrollment_number?('Matrícula '+c.enrollment_number):null,c.birth_date?('Nasc. '+c.birth_date):null,c.sex?('Sexo '+c.sex):null,Number.isFinite(Number(c.score))?('Semelhança nominal '+Math.round(Number(c.score)*100)+'%'):null].filter(Boolean).join(' · ');
   const reason=c.requires_transition_review?'Reprovado no ano anterior — VERIFICAR ALUNO':c.reason==='sex_conflict'?'Sexo divergente — confirmar':c.reason==='birth_date_conflict'?'Data de nascimento divergente — confirmar':c.reason==='process_number_conflict'?'Número de processo divergente — confirmar':c.reason==='enrollment_number_conflict'?'Matrícula divergente — confirmar':c.reason==='duplicate_enrollment_numbers'?'Matrícula duplicada — confirmar':c.reason==='duplicate_exact_names'?'Nome duplicado — confirmar':'Nome parcialmente coincidente — confirmar';
   return '<option value="'+esc(c.id)+'">'+esc(c.name)+' · '+esc(details||reason)+'</option>';
  }).join('')+'</select>':'';
  const identity=[x.source.source_process_number?('Processo: '+x.source.source_process_number):'Processo: —',x.source.source_enrollment_number?('Matrícula: '+x.source.source_enrollment_number):'Matrícula: —',x.source.source_birth_date?('Nascimento: '+x.source.source_birth_date):'Nascimento: —',x.source.source_sex?('Sexo: '+x.source.source_sex):'Sexo: —'].join(' · ');
  const status=(x.requires_transition_review||x.source.requires_transition_review)?'<span style="color:#b42318;font-weight:800">⚠ VERIFICAR ALUNO</span>':esc(x.match_status);
  return '<tr><td>'+esc(x.source.source_full_name)+'</td><td>'+esc(x.student.classe)+' '+esc(x.student.turma)+'</td><td style="min-width:220px;font-size:11px">'+esc(identity)+'</td><td>'+status+'</td><td>'+select+'</td><td>'+(isRoster?'—':(x.notes||[]).length)+'</td></tr>';
 }).join('');
 $('sge-oper-import-confirm').disabled=!p.can_commit||!state.existingLoaded||state.previewOnly;
 $('sge-oper-import-confirm').textContent=state.previewOnly?'Pré-visualização apenas — migração pendente':
  p.can_commit?(isRoster?'Confirmar reconciliação nominal':'Confirmar importação transaccional'):'Resolver bloqueios para confirmar';
 $('sge-oper-import-students-wrap').style.display='block';
}
function rebuild(){
 const year=$('sge-oper-import-year').value;
 for(const select of document.querySelectorAll('.sge-oper-match')){
  const index=Number(select.dataset.index),id=select.value;
  if(!id)continue;
  const x=state.preview.students[index]?.source;
  if(id==='__new__'){if(x){x.match_status='new_student';x.requires_transition_review=false;x.matched_scope='';delete x.matched_student_id;delete x.matched_identity_id;x.match_reason='manual_admin_new_student';}continue;}
  const candidate=state.existing.find(s=>String(s.id)===String(id));
  const candidateMeta=(x?.match_candidates||[]).find(item=>String(item.id)===String(id));
  if(x&&candidate){
    const candidateYear=String(candidate.anoLectivo||candidate.school_year||'');
    const candidateClass=String(candidate.classe||candidate.class_code||'').toUpperCase().replace(/\s+/g,'');
    const targetClass=String(state.preview.students[index]?.student?.classe||'').toUpperCase().replace(/\s+/g,'');
    const candidateStatus=String(candidate.final_status||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    x.matched_scope=candidateMeta?.match_scope||(candidateYear===String(year)?'current_year':'previous_year');
    x.requires_transition_review=candidateMeta
      ?!!candidateMeta.requires_transition_review
      :(candidateYear===previousSchoolYear(year)&&candidateClass!==targetClass&&/reprov|nao apto|nao transita/.test(candidateStatus));
    x.match_status=x.requires_transition_review?'reviewed_candidate':'auto_matched';
    x.matched_student_id=candidate.id;x.matched_identity_id=candidate.masterId||candidate.academic_student_id||candidate.id;
    x.match_reason=x.requires_transition_review?'manual_admin_selection_verificar_aluno':'manual_admin_selection';
  }
 }
 state.preview=state.mode==='roster_reconcile'
  ?window.AcademicOperationalImport.buildRosterPreview({workbooks:state.books,existingStudents:state.existing,schoolYear:year,isFirstOperationalYear:!state.hasPreviousOperationalYear})
  :window.AcademicOperationalImport.buildPreview({workbooks:state.books,existingStudents:state.existing,schoolYear:year,
    existingYear:state.yearExists,isFirstOperationalYear:!state.hasOperationalYears});
 applyPreviewOnlyLock();
 renderPreview();
}
function previousSchoolYear(year){
 const match=String(year||'').match(/^(\d{4})\/(\d{4})$/);
 return match?String(Number(match[1])-1)+'/'+String(Number(match[2])-1):'';
}
async function loadRosterRecords(c,year){
 const {data:rows,error}=await c.from('alunos').select('id,data').filter('data->>anoLectivo','eq',year);
 if(error)throw error;
 const records=(rows||[]).map(row=>({...((row.data&&typeof row.data==='object')?row.data:{}),id:row.id,
  school_year:year,anoLectivo:year,class_code:row.data?.classe||row.data?.class_code||''}));
 const ids=records.map(row=>String(row.id));
 if(!ids.length)return records;
 const {data:links,error:linkError}=await c.from('academic_history_student_links')
  .select('current_student_id,academic_student_id').eq('current_school_year',year).in('current_student_id',ids);
 if(linkError){
  if(isMissingOperationalTable(linkError)){state.previewOnly=true;return records;}
  throw linkError;
 }
 const linkMap=new Map((links||[]).map(link=>[String(link.current_student_id),link.academic_student_id]));
 const academicIds=[...new Set((links||[]).map(link=>String(link.academic_student_id)))];
 let enrollments=[];
 if(academicIds.length){
  const {data:enrollmentRows,error:enrollmentError}=await c.from('academic_history_enrollments')
   .select('academic_student_id,class_code,final_status,attempt_number,school_year')
   .eq('school_year',year).in('academic_student_id',academicIds);
  if(enrollmentError){
   if(isMissingOperationalTable(enrollmentError)){state.previewOnly=true;}
   else throw enrollmentError;
  }else enrollments=enrollmentRows||[];
 }
 const enrollmentMap=new Map();
 for(const enrollment of enrollments)enrollmentMap.set(String(enrollment.academic_student_id),enrollment);
 return records.map(record=>{
  const academicId=linkMap.get(String(record.id));
  const enrollment=academicId?enrollmentMap.get(String(academicId)):null;
  return {...record,academic_student_id:academicId||null,
   final_status:enrollment?.final_status||'',attempt_number:enrollment?.attempt_number||1};
 });
}
async function loadBooks(){
 state.preview=null;state.books=[];state.existing=[];state.existingLoaded=false;state.previewOnly=false;
 const confirmButton=$('sge-oper-import-confirm');if(confirmButton)confirmButton.disabled=true;
 const wrap=$('sge-oper-import-students-wrap');if(wrap)wrap.style.display='none';
 const summary=$('sge-oper-import-summary');if(summary)summary.textContent='';
 const errors=$('sge-oper-import-errors');if(errors)errors.textContent='';
 const files=[...($('sge-oper-import-files').files||[])];if(!files.length)throw new Error('Seleccione os livros XLSM/XLSX.');
 const year=$('sge-oper-import-year').value;if(!year)throw new Error('Indique o ano lectivo.');
 const parser=window.AcademicOperationalXLSM;if(!parser?.parseWorkbookBuffer)throw new Error('Parser XLSM não carregado.');
 const c=client();if(!c)throw new Error('Ligação Supabase não disponível.');
 state.existingLoaded=false;state.existing=[];state.currentYearStudents=[];state.priorYearStudents=[];state.previewOnly=false;
 const {data:years,error:yearsError}=await c.from('operational_academic_years').select('school_year,status');
 let operationalYears=[];
 if(yearsError){
  if(isMissingOperationalTable(yearsError))state.previewOnly=true;else throw yearsError;
 }else operationalYears=(years||[]).filter(item=>item.status!=='rolled_back');
 state.yearExists=operationalYears.some(item=>item.school_year===year);
 state.hasOperationalYears=operationalYears.length>0;

 if(state.mode==='roster_reconcile'){
  const priorYear=previousSchoolYear(year);
  const priorExists=operationalYears.some(item=>item.school_year===priorYear);
  const initialYear=year==='2024/2025'&&!operationalYears.some(item=>item.school_year!=='2024/2025');
  if(!initialYear&&!priorExists)
   throw new Error('O ano operacional imediatamente anterior ('+priorYear+') não está importado. Não serão usados candidatos de outros anos.');
  state.hasPreviousOperationalYear=priorExists;
  state.currentYearStudents=await loadRosterRecords(c,year);
  state.priorYearStudents=priorExists?await loadRosterRecords(c,priorYear):[];
  if(priorExists&&!state.priorYearStudents.length)
   throw new Error('O ano anterior existe, mas não foram encontrados alunos operacionais para reconciliar.');
  const priorByIdentity=new Map(),priorByMaster=new Map();
  for(const prior of state.priorYearStudents){
   const academicKey=String(prior.academic_student_id||'');
   const masterKey=String(prior.masterId||'');
   if(academicKey){
    if(priorByIdentity.has(academicKey))priorByIdentity.set(academicKey,null);
    else priorByIdentity.set(academicKey,prior);
   }
   if(masterKey){
    if(priorByMaster.has(masterKey))priorByMaster.set(masterKey,null);
    else priorByMaster.set(masterKey,prior);
   }
  }
  state.currentYearStudents=state.currentYearStudents.map(current=>{
   const academicKey=String(current.academic_student_id||''),masterKey=String(current.masterId||'');
   const prior=academicKey&&priorByIdentity.has(academicKey)
    ?priorByIdentity.get(academicKey):(masterKey?priorByMaster.get(masterKey):null);
   return prior?{...current,previous_student_id:prior.id,previous_final_status:prior.final_status,
    previous_class_code:prior.class_code,previous_attempt_number:prior.attempt_number}:current;
  });
  state.existing=[...state.currentYearStudents,...state.priorYearStudents];
  state.books=[];
  for(const file of files){
   const parsed=await parser.parseWorkbookBuffer(await file.arrayBuffer(),file.name,{
    matchStudents:true,currentStudents:state.currentYearStudents,priorYearStudents:state.priorYearStudents
   });
   state.books.push({fileName:file.name,parsed});
  }
  state.existingLoaded=true;
  state.preview=window.AcademicOperationalImport.buildRosterPreview({
   workbooks:state.books,existingStudents:state.existing,schoolYear:year,isFirstOperationalYear:!state.hasOperationalYears
  });
  const {error:rosterBatchError}=await c.from('operational_year_roster_reconcile_batches').select('batch_id').limit(1);
  const {error:rosterReviewError}=await c.from('operational_year_roster_reconcile_pending_reviews').select('review_id').limit(1);
  if((rosterBatchError&&isMissingOperationalTable(rosterBatchError))||
     (rosterReviewError&&isMissingOperationalTable(rosterReviewError)))state.previewOnly=true;
  else if(rosterBatchError)throw rosterBatchError;
  else if(rosterReviewError)throw rosterReviewError;
  applyPreviewOnlyLock();renderPreview();
  setStatus(state.previewOnly?'Pré-visualização de roster apenas: migração SQL pendente. Nenhum dado foi gravado.':
   'Reconciliação nominal preparada. IDs actuais serão preservados; classificações anteriores não serão copiadas.');
  return;
 }

 if(!state.previewOnly){
  const {error:batchTableError}=await c.from('operational_year_import_batches').select('id').limit(1);
  if(batchTableError){
   if(isMissingOperationalTable(batchTableError)&&year==='2024/2025')state.previewOnly=true;
   else throw batchTableError;
  }
 }
 if(state.previewOnly&&year!=='2024/2025')
  throw new Error('A migração SQL ainda não está aplicada. Para testar apenas a pré-visualização, seleccione o ano inicial 2024/2025.');
 if(state.yearExists)throw new Error('Este ano lectivo já foi importado. Utilize a reversão do lote antes de o substituir.');
 let priorYearStudents=[];
 if(!state.hasOperationalYears){
  if(year!=='2024/2025')throw new Error('O primeiro ano operacional deve ser 2024/2025. Importe primeiro os cinco livros desse ano.');
 }else{
  const priorYear=previousSchoolYear(year);
  if(!priorYear)throw new Error('O ano lectivo seleccionado não tem um formato válido.');
  const {data:priorBatch,error:priorError}=await c.from('operational_year_import_batches')
   .select('payload').eq('school_year',priorYear).eq('status','committed')
   .order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(priorError)throw priorError;
  const priorItems=priorBatch?.payload?.students;
  if(!Array.isArray(priorItems)||!priorItems.length)
   throw new Error('Não existe uma importação operacional confirmada para o ano anterior ('+priorYear+'). Importe primeiro esse ano.');
  priorYearStudents=priorItems.map(item=>{
   const student=item?.student||{},id=String(student.id||''),masterId=String(student.masterId||id);
   return {...student,id,masterId,academic_student_id:masterId,school_year:priorYear,class_code:student.class_code||student.classe||'',final_status:item?.source?.final_status||''};
  }).filter(student=>student.id);
  if(!priorYearStudents.length)throw new Error('O lote do ano anterior não contém um roster operacional válido.');
 }
 state.existing=priorYearStudents;state.existingLoaded=true;state.books=[];
 for(const file of files){
  const parsed=await parser.parseWorkbookBuffer(await file.arrayBuffer(),file.name,{matchStudents:true,currentStudents:[],priorYearStudents});
  state.books.push({fileName:file.name,parsed});
 }
 state.preview=window.AcademicOperationalImport.buildPreview({workbooks:state.books,existingStudents:priorYearStudents,
  schoolYear:year,existingYear:state.yearExists,isFirstOperationalYear:!state.hasOperationalYears});
 applyPreviewOnlyLock();renderPreview();
 setStatus(state.previewOnly?'Pré-visualização apenas: migração SQL pendente. Nenhum dado pode ser confirmado.':'Pré-visualização concluída com roster operacional '+(state.hasOperationalYears?'de '+previousSchoolYear(year):'vazio')+'. Nenhuma alteração foi gravada.');
}
async function commit(){
 if(!state.existingLoaded)throw new Error('O roster operacional necessário não foi validado. Volte a analisar os livros antes de importar.');
 if(!state.preview?.can_commit||state.previewOnly)throw new Error('A pré-visualização ainda contém bloqueios ou está em modo apenas de leitura.');
 if(String($('sge-oper-import-year').value)!==String(state.preview.payload.school_year))throw new Error('O ano seleccionado mudou depois da pré-visualização. Analise novamente.');
 const pendingCount=state.mode==='grade_import'?(state.preview.summary.pending_review||0):0;
 const confirmMessage=state.mode==='roster_reconcile'
  ?'Confirmar a reconciliação nominal do ano '+$('sge-oper-import-year').value+'? Os IDs existentes serão preservados e nenhuma classificação será copiada.'+(state.preview.summary.pending_review?'\n\nExistem '+state.preview.summary.pending_review+' identidade(s) ambígua(s) que ficarão pendentes de revisão administrativa.':'')+(state.preview.summary.needs_transition_review?'\n\nATENÇÃO: existem '+state.preview.summary.needs_transition_review+' aluno(s) com progressão irregular. Ao confirmar, o administrador declara que analisou estes casos e autoriza a sua inclusão, mantendo-os assinalados como VERIFICAR ALUNO.':'')
  :'Confirmar a importação do ano '+$('sge-oper-import-year').value+'?'+(pendingCount?' Existem '+pendingCount+' registo(s) que ficarão pendentes de revisão administrativa; os restantes serão importados normalmente.':'')+' A operação será transaccional e poderá ser revertida se não houver edições posteriores.';
 if(!confirm(confirmMessage))return;
 $('sge-oper-import-confirm').disabled=true;
 if(state.mode==='roster_reconcile'){
  const result=await window.AcademicOperationalImport.commitRosterPreview(client(),state.preview);
  setStatus('Reconciliação nominal concluída: '+result.students_created+' novos, '+result.students_updated+' IDs preservados, '+result.identities_linked+' vínculos criados, '+(result.pending_review_count||0)+' pendentes de revisão e '+result.verificar_aluno+' casos «Verificar Aluno». Lote: '+result.batch_id+'. Cache local: '+(result.local_cache_synced===false?'aguarda sincronização':'actualizada'));
 }else{
  const result=await window.AcademicOperationalImport.commitPreview(client(),state.preview);
  setStatus('Importação concluída: '+result.students_imported+' alunos e '+result.notes_imported+' pautas. Pendentes de revisão administrativa: '+(result.pending_review_count||0)+'. Lote: '+result.batch_id+'. Cache local: '+(result.local_cache_synced===false?'aguarda sincronização':'actualizada'));
 }
 state.preview=null;await loadBatches();
}
async function loadBatches(){
 const c=client();if(!c)return;
 const [gradeResult,rosterResult,rosterParentResult,pendingResult,rosterPendingResult]=await Promise.all([
  c.from('operational_year_import_batches').select('batch_id,school_year,status,created_at').order('created_at',{ascending:false}).limit(20),
  c.from('operational_year_roster_reconcile_batches').select('batch_id,school_year,status,created_at,partial_parent,partial_child_of').eq('partial_parent',false).order('created_at',{ascending:false}).limit(100),
  c.from('operational_year_roster_reconcile_batches').select('batch_id,school_year,status,created_at,partial_parent').eq('partial_parent',true).order('created_at',{ascending:false}).limit(20),
  c.from('operational_year_import_pending_reviews').select('review_id,batch_id,school_year,student_name,class_code,group_name,file_name,reasons,candidates,item,created_at').eq('status','pending').order('created_at',{ascending:true}).limit(200),
  c.from('operational_year_roster_reconcile_pending_reviews').select('review_id,batch_id,school_year,student_name,class_code,group_name,file_name,reasons,candidates,item,error_code,error_message,created_at').eq('status','pending').order('created_at',{ascending:true}).limit(200)
 ]);
 const gradeRows=gradeResult.error?(isMissingOperationalTable(gradeResult.error)?[]:(()=>{throw gradeResult.error;})()):(gradeResult.data||[]);
 const rosterRows=rosterResult.error?(isMissingOperationalTable(rosterResult.error)?[]:(()=>{throw rosterResult.error;})()):(rosterResult.data||[]);
 const rosterParentRows=rosterParentResult.error?(isMissingOperationalTable(rosterParentResult.error)?[]:(()=>{throw rosterParentResult.error;})()):(rosterParentResult.data||[]);
 const rosterPendingRows=rosterPendingResult.error?(isMissingOperationalTable(rosterPendingResult.error)?[]:(()=>{throw rosterPendingResult.error;})()):(rosterPendingResult.data||[]);
 const pendingRows=pendingResult.error?(isMissingOperationalTable(pendingResult.error)?[]:(()=>{throw pendingResult.error;})()):(pendingResult.data||[]);
 const rows=[...gradeRows.map(b=>({...b,kind:'grades'})),
  ...rosterRows.filter(b=>!b.partial_child_of).map(b=>({...b,kind:'roster'})),
  ...rosterParentRows.map(b=>({...b,kind:'roster'}))]
  .sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,30);
 const batchesHtml=rows.map(b=>'<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--bd)"><span><b>'+esc(b.school_year)+'</b> · '+(b.kind==='roster'?'Listas nominais':'Pautas')+' · '+esc(b.status)+' · '+esc(b.batch_id)+'</span>'+(b.status==='committed'?'<button class="btn btn-d btn-sm sge-oper-rollback" data-kind="'+b.kind+'" data-batch="'+esc(b.batch_id)+'">Reverter</button>':'')+'</div>').join('');
 const pendingHtml=pendingRows.map(r=>{
  const options=(r.candidates||[]).map(candidate=>'<option value="'+esc(candidate.id)+'">'+esc(candidate.name||candidate.nome||candidate.full_name||candidate.id)+' · '+esc(candidate.class_code||candidate.classe||'')+' '+esc(candidate.turma||'')+'</option>').join('');
  const transitionPending=(r.reasons||[]).some(reason=>reason.code==='failed_student_appears_promoted');
  const existingMatch=r.item?.matched_existing_id?'<option value="__existing__">'+(transitionPending?'Confirmar identidade e progressão sinalizada':'Confirmar associação existente e valores disponíveis')+'</option>':'';
  const reasons=(r.reasons||[]).map(reason=>reason.message||reason.code||'Revisão administrativa').join('; ');
  return '<div style="padding:9px;border-bottom:1px solid var(--bd)"><b>'+esc(r.student_name)+'</b> · '+esc(r.class_code)+' '+esc(r.group_name)+' · '+esc(r.school_year)+
   '<div style="font-size:12px;color:var(--tx2)">'+esc(reasons)+' · '+esc(r.file_name)+'</div>'+
   '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><select class="fc sge-oper-review-choice" data-review="'+esc(r.review_id)+'" data-batch="'+esc(r.batch_id)+'" style="min-width:240px"><option value="">Escolher resolução…</option>'+existingMatch+options+'<option value="__new__">Confirmar como aluno novo</option></select>'+
   '<button class="btn btn-p btn-sm sge-oper-review-resolve" data-review="'+esc(r.review_id)+'" data-batch="'+esc(r.batch_id)+'">Resolver pendência</button></div></div>';
 }).join('');
 const rosterPendingHtml=rosterPendingRows.map(r=>{
  const options=(r.candidates||[]).map(candidate=>{
   const scope=candidate.match_scope||candidate.scope||(String(candidate.anoLectivo||candidate.school_year)===String(r.school_year)?'current_year':'previous_year');
   return '<option value="'+esc(candidate.id)+'|'+esc(scope)+'">'+esc(candidate.name||candidate.nome||candidate.full_name||candidate.id)+' · '+esc(candidate.class_code||candidate.classe||'')+' '+esc(candidate.turma||'')+' · '+(scope==='previous_year'?'ano anterior':'ano de destino')+'</option>';
  }).join('');
  const identityOnly=String(r.error_message||'').startsWith('IDENTITY_REVIEW_REQUIRED:');
  const transition=!!r.item?.requires_transition_review||/progressão|reprovado/i.test(String(r.error_message||''));
  return '<div style="padding:9px;border-bottom:1px solid var(--bd)"><b>'+esc(r.student_name)+'</b> · '+esc(r.class_code)+' '+esc(r.group_name)+' · '+esc(r.school_year)+
   '<div style="font-size:12px;color:var(--tx2)">'+esc(r.error_message||'Requer revisão administrativa')+' · '+esc(r.file_name)+'</div>'+
   '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><select class="fc sge-roster-review-choice" data-review="'+esc(r.review_id)+'" data-batch="'+esc(r.batch_id)+'" style="min-width:240px"><option value="">Seleccionar resolução…</option>'+options+(identityOnly?'<option value="__new__">Confirmar explicitamente como aluno novo</option>':'')+'</select>'+
   (transition?'<label style="display:flex;gap:5px;align-items:center;font-size:12px"><input type="checkbox" class="sge-roster-transition-approval" data-review="'+esc(r.review_id)+'"> Confirmo a progressão irregular</label>':'')+
   '<button class="btn btn-p btn-sm sge-roster-review-resolve" data-review="'+esc(r.review_id)+'" data-batch="'+esc(r.batch_id)+'">Resolver pendência</button></div></div>';
 }).join('');
 $('sge-oper-import-batches').innerHTML=(pendingRows.length?'<div class="alert a-warn"><b>'+pendingRows.length+' registo(s) pendente(s) da importação de pautas</b></div>'+pendingHtml:'')+
  (rosterPendingRows.length?'<div class="alert a-warn"><b>'+rosterPendingRows.length+' registo(s) pendente(s) da reconciliação nominal</b></div>'+rosterPendingHtml:'')+
  (batchesHtml||'Sem importações ou reconciliações registadas.');
}
async function resolveRosterPendingReview(batchId,reviewId,choice,transitionApproved){
 const resolution={action:choice==='__new__'?'confirm_new':'approve_existing',transition_approved:!!transitionApproved};
 if(choice&&choice!=='__new__'){
  const [candidateId,scope]=choice.split('|');
  resolution.candidate_id=candidateId;resolution.scope=scope;
 }
 const result=await window.AcademicOperationalImport.resolveRosterReview(client(),batchId,reviewId,resolution);
 setStatus(result.status==='already_resolved'?'Esta pendência nominal já tinha sido resolvida.':
  'Pendência nominal resolvida. Cache local: '+(result.local_cache_synced===false?'aguarda sincronização':'actualizada'));
 await loadBatches();
}
async function resolvePendingReview(batchId,reviewId,choice){
 if(!choice)throw new Error('Seleccione um aluno existente ou confirme explicitamente um aluno novo.');
 const {data,error}=await client().rpc('sge_resolve_operational_year_import_review',{
  p_batch_id:batchId,p_review_id:reviewId,
  p_matched_student_id:choice==='__new__'||choice==='__existing__'?null:choice,
  p_confirm_new:choice==='__new__',
  p_approve_existing_match:choice==='__existing__'
 });
 if(error)throw error;
 let localCacheSynced=null;
 if(data?.status==='resolved'&&typeof window.dbPut==='function'){
  const previous=window.__SGE_SUPPRESS_AUTO_SYNC;window.__SGE_SUPPRESS_AUTO_SYNC=true;
  try{
   if(data.student)await window.dbPut('alunos',data.student);
   for(const note of data.notes||[])await window.dbPut('notas',note);
   localCacheSynced=true;
  }catch(cacheError){localCacheSynced=false;console.warn('[Revisão administrativa] Servidor confirmou; cache local aguarda sincronização.',cacheError);}
  finally{window.__SGE_SUPPRESS_AUTO_SYNC=previous||false;}
 }
 setStatus(data?.status==='already_resolved'?'Esta pendência já tinha sido resolvida.':'Revisão administrativa concluída. O aluno e as classificações pendentes foram importados. Cache local: '+(localCacheSynced===false?'aguarda sincronização':'actualizada'));
 await loadBatches();
}
async function rollback(batch,kind='grades'){
 if(!confirm('Reverter integralmente o lote '+batch+'? Se algum aluno, matrícula ou nota tiver sido alterado depois da operação, o servidor bloqueará a reversão.'))return;
 const result=kind==='roster'
  ?await window.AcademicOperationalImport.rollbackRosterReconcile(client(),batch)
  :await window.AcademicOperationalImport.rollbackImport(client(),batch);
 if(kind==='roster')setStatus('Reconciliação revertida. Alunos novos removidos: '+(result.deleted_student_ids||[]).length+'. Dados dos alunos existentes restaurados: '+(result.restored_students||[]).length+'. Cache local: '+(result.local_cache_synced===false?'aguarda sincronização':'actualizada'));
 else setStatus('Reversão concluída. Alunos removidos: '+result.students_deleted+'. Notas removidas: '+result.notes_deleted+'. Cache local: '+(result.local_cache_synced===false?'aguarda sincronização':'actualizada'));
 await loadBatches();
}
function init(){
 if(!$('sge-oper-import-preview'))return;
 $('sge-oper-import-year').addEventListener('change',invalidatePreview);
 const modeSelect=$('sge-oper-import-mode');
 if(modeSelect){
  state.mode=modeSelect.value||'grade_import';
  modeSelect.addEventListener('change',()=>{state.mode=modeSelect.value;invalidatePreview();});
 }
 $('sge-oper-import-files').addEventListener('change',()=>{
  const files=[...($('sge-oper-import-files').files||[])];
  const selected=$('sge-oper-import-files-selected');
  if(selected)selected.textContent=files.length
   ?files.length+' ficheiro(s) seleccionado(s): '+files.map(file=>file.name).join(' · ')
   :'Nenhum ficheiro seleccionado. Podes seleccionar vários livros de uma só vez.';
  invalidatePreview();
 });
 $('sge-oper-import-preview').addEventListener('click',()=>loadBooks().catch(e=>setStatus(e.message||String(e),true)));
 $('sge-oper-import-confirm').addEventListener('click',()=>commit().catch(e=>{setStatus(e.message||String(e),true);$('sge-oper-import-confirm').disabled=!(state.preview?.can_commit&&state.existingLoaded&&!state.previewOnly);}));
 $('sge-oper-import-students').addEventListener('change',e=>{if(e.target.matches('.sge-oper-match'))rebuild();});
 $('sge-oper-import-batches').addEventListener('click',e=>{
  const rosterResolve=e.target.closest('.sge-roster-review-resolve');
  if(rosterResolve){
   const wrap=$('sge-oper-import-batches');
   const choice=wrap.querySelector('.sge-roster-review-choice[data-review="'+rosterResolve.dataset.review+'"]')?.value||'';
   const transition=!!wrap.querySelector('.sge-roster-transition-approval[data-review="'+rosterResolve.dataset.review+'"]')?.checked;
   resolveRosterPendingReview(rosterResolve.dataset.batch,rosterResolve.dataset.review,choice,transition)
    .catch(err=>setStatus(err.message||String(err),true));
   return;
  }
  const resolve=e.target.closest('.sge-oper-review-resolve');
  if(resolve){
   const choice=$('sge-oper-import-batches').querySelector('.sge-oper-review-choice[data-review="'+resolve.dataset.review+'"]')?.value||'';
   resolvePendingReview(resolve.dataset.batch,resolve.dataset.review,choice).catch(err=>setStatus(err.message||String(err),true));
   return;
  }
  const b=e.target.closest('.sge-oper-rollback');if(b)rollback(b.dataset.batch,b.dataset.kind||'grades').catch(err=>setStatus(err.message||String(err),true));
 });
 loadBatches().catch(()=>{});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();