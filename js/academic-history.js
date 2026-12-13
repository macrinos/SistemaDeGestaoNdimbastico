/* SGE — Histórico Escolar Central: importação, revisão, gravação e consulta.
 * Usa Supabase Auth/RLS através do cliente autenticado já inicializado pelo SGE.
 */
(function(){
'use strict';
const VERSION='academic-history-ui/1.0.0';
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
async function rpc(name,args){
 const client=sb();
 if(!client) throw new Error('A ligação autenticada ao Supabase ainda não está pronta.');
 const {data,error}=await client.rpc(name,args||{});
 if(error) throw new Error(error.message||('Falha em '+name));
 return data;
}
function currentYear(){return (window.S&&window.S.ano)||'';}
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
 const prepared=[];
 for(const file of files){
  if(!/\.xlsm$|\.xlsx$|\.xls$/i.test(file.name)) throw new Error('Formato não suportado: '+file.name+'. Seleccione XLSM, XLSX ou XLS.');
  const buffer=await file.arrayBuffer();
  const meta=metadataFromFile(file,defaults);
  if(!meta.source_class_code||!meta.source_school_year) throw new Error('Não foi possível identificar classe e ano lectivo no nome de "'+file.name+'". Preencha os valores por defeito e repita a importação.');
  const parsed=window.AcademicHistoryXLSM.parseWorkbookBuffer(buffer,file.name,meta);
  if(!parsed.rows.length) throw new Error('Nenhum aluno encontrado em '+file.name+'.');
  prepared.push({file,buffer,meta,parsed});
 }
 const warnings=prepared.flatMap(item=>(item.parsed.diagnostics.metadataWarnings||[]).map(w=>item.file.name+': '+w));
 if(warnings.length&&!window.confirm('Alguns metadados foram inferidos do nome dos ficheiros e não puderam ser confirmados dentro das folhas Excel:\\n\\n• '+warnings.join('\\n• ')+'\\n\\nContinuar com estes valores para revisão?')) throw new Error('Importação cancelada: confirme os metadados antes de preparar os ficheiros.');
 const summary=[];
 for(const item of prepared){
  const {file,buffer,meta,parsed}=item;
  const hash=await sha256(buffer);
  const importId=await rpc('create_academic_history_import',{p_metadata:{
   file_name:file.name,file_sha256:hash,file_size_bytes:file.size,
   source_school_year:meta.source_school_year,source_class_code:meta.source_class_code,
   source_group:meta.source_group,source_shift:meta.source_shift,parser_version:VERSION
  }});
  const payload=parsed.rows.map(row=>({...row,raw_student_data:{
   ...row.raw_student_data,learning_path:['EJA1','EJA2'].includes(meta.source_class_code)?'eja':'regular',
   parser_duplicate:!!row.parser_duplicate,source_file:file.name
  }}));
  // O staging de cada ficheiro é atómico. Se falhar, liberta o hash para nova tentativa.
  try{
   await rpc('stage_academic_history_rows',{p_import_id:importId,p_rows:payload});
  }catch(stageError){
   try{await rpc('fail_academic_history_import',{p_import_id:importId,p_reason:String(stageError.message||stageError)});}
   catch(markError){console.warn('[Histórico Escolar] Não foi possível marcar importação falhada:',markError);}
   throw stageError;
  }
  let automatic={autoReviewed:0,pendingRows:payload.length,commit:null,commitError:null,error:null};
  try{
   automatic=await autoReviewImport(importId,parsed.rows);
  }catch(autoError){
   automatic.error=String(autoError.message||autoError);
   console.warn('[Histórico Escolar] Revisão automática indisponível; manter linhas para revisão manual.',autoError);
  }
  summary.push({id:importId,file:file.name,rows:payload.length,sheet:parsed.sheetName,grades:parsed.diagnostics.gradeCells,meta,warnings:parsed.diagnostics.metadataWarnings||[],...automatic});
 }
 return summary;
}
async function getImport(id){return rpc('get_academic_history_import',{p_import_id:id});}
async function mapLimit(items,limit,worker){
 const output=new Array(items.length);let next=0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
  while(true){const i=next++;if(i>=items.length)break;output[i]=await worker(items[i],i);}
 }));
 return output;
}
function buildCurrentIndex(roster){
 const m=matching(),byName=new Map(),byToken=new Map(),all=[];
 (roster||[]).forEach(source=>{
  const name=m.normalizeStudentName(source.nome||source.full_name||'');
  if(!name)return;
  const item={id:String(source.id||''),name:source.nome||source.full_name||'',normalized:name,process_number:source.processo||source.process_number||'',source};
  all.push(item);
  if(!byName.has(name))byName.set(name,[]);
  byName.get(name).push(item);
  const tokens=[...new Set(name.split(' ').filter(token=>token.length>=3))];
  tokens.forEach(token=>{if(!byToken.has(token))byToken.set(token,[]);byToken.get(token).push(item);});
 });
 return {byName,byToken,all};
}
function matchCurrentFast(sourceName,index){
 const m=matching(),name=m.normalizeStudentName(sourceName||'');
 if(!name)return {decision:'manual_review',reason:'missing_source_name',candidates:[]};
 const exact=index.byName.get(name)||[];
 if(exact.length===1)return {decision:'auto_link',reason:'exact_unique_name',student:exact[0],candidates:exact};
 if(exact.length>1)return {decision:'manual_review',reason:'duplicate_exact_names',candidates:exact};
 // Só comparar nomes que partilham pelo menos um token significativo. Evita
 // recalcular Levenshtein contra toda a lista de alunos para cada linha Excel.
 const shortlist=new Map();
 const tokens=[...new Set(name.split(' ').filter(token=>token.length>=3))];
 tokens.forEach(token=>(index.byToken.get(token)||[]).forEach(item=>shortlist.set(item.id,item)));
 const similar=[];
 shortlist.forEach(item=>{
  const score=m.similarity(name,item.normalized);
  if(score>=0.82)similar.push({student:item,score,reason:'similar_name_requires_review'});
 });
 similar.sort((a,b)=>b.score-a.score);
 return similar.length
  ? {decision:'manual_review',reason:'candidate_requires_human_confirmation',candidates:similar}
  : {decision:'no_candidate',reason:'no_safe_match_found',candidates:[]};
}
async function autoReviewImport(importId,parsedRows){
 const m=matching();
 const context=await rpc('get_academic_history_import_review_context',{p_import_id:importId});
 const contextRows=Array.isArray(context?.rows)?context.rows:[];
 if(contextRows.length!==parsedRows.length)throw new Error('A quantidade de linhas preparadas não coincide com o contexto de revisão.');
 const roster=(await window.dbAll('alunos')).filter(a=>!currentYear()||a.ano===currentYear()||a.anoLectivo===currentYear());
 const currentIndex=buildCurrentIndex(roster);
 const nameCounts=new Map();
 parsedRows.forEach(row=>{
  const key=m.normalizeStudentName(row.source_full_name||'');
  if(key)nameCounts.set(key,(nameCounts.get(key)||0)+1);
 });
 const decisions=[];
 parsedRows.forEach((row,index)=>{
  const ctx=contextRows[index]||{};
  const name=m.normalizeStudentName(row.source_full_name||'');
  const conflicts=row.raw_student_data?.grade_conflicts||[];
  if(!name||row.parser_duplicate||conflicts.length||nameCounts.get(name)>1||(ctx.duplicates||[]).length)return;
  const historyCandidates=(ctx.candidates||[]).map(x=>({id:x.id,name:x.full_name,process_number:x.process_number||''}));
  const historyMatch=m.evaluateMatch({name:row.source_full_name},historyCandidates);
  const currentMatch=matchCurrentFast(row.source_full_name,currentIndex);
  if(historyMatch.decision==='manual_review'||currentMatch.decision==='manual_review')return;
  if(historyMatch.decision==='auto_link'){
   const current=currentMatch.decision==='auto_link'?normalizeStudent(currentMatch.student.source):null;
   decisions.push({row_id:ctx.row_id,action:'confirmed_existing',student_id:historyMatch.student.id,current_student:current,new_student:null,
    note:'Correspondência automática por nome exacto e único.'});
   return;
  }
  if(currentMatch.decision==='auto_link'){
   decisions.push({row_id:ctx.row_id,action:'confirmed_existing',student_id:null,current_student:normalizeStudent(currentMatch.student.source),new_student:null,
    note:'Correspondência automática por nome exacto e único na lista actual.'});
   return;
  }
  if(historyMatch.decision==='no_candidate'&&currentMatch.decision==='no_candidate'){
   decisions.push({row_id:ctx.row_id,action:'create_new',student_id:null,current_student:null,
    new_student:normalizeStudent({nome:row.source_full_name}),note:'Nova identidade histórica criada automaticamente.'});
  }
 });
 if(decisions.length)await rpc('review_academic_history_rows_bulk',{p_import_id:importId,p_decisions:decisions});
 const pendingRows=contextRows.length-decisions.length;
 let commit=null,commitError=null;
 if(!pendingRows){
  try{commit=await rpc('commit_academic_history_import',{p_import_id:importId});}
  catch(error){commitError=String(error.message||error);}
 }
 return {autoReviewed:decisions.length,pendingRows,commit,commitError};
}
async function searchCandidates(row,meta,roster){
 const m=matching();
 const data=await rpc('search_academic_history_candidates',{
  p_process_normalized:m.normalizeProcessNumber(row.source_process_number||''),
  p_name_normalized:m.normalizeStudentName(row.source_full_name||'')
 });
 const all=Array.isArray(data)?data:[];
 const sourceIdentity={name:row.source_full_name,process_number:row.source_process_number||''};
 const match=m.evaluateMatch(sourceIdentity,[
  ...all.map(x=>({id:x.id,name:x.full_name,process_number:x.process_number||'',kind:'history'})),
  ...roster.map(x=>({id:x.id,name:x.nome,process_number:x.processo||x.process_number||'',kind:'current',source:x}))
 ]);
 const options=[];
 all.forEach(x=>{
  const evalOne=m.evaluateMatch(sourceIdentity,[{id:x.id,name:x.full_name,process_number:x.process_number||''}]);
  if(evalOne.decision!=='no_candidate')
   options.push({value:'history:'+x.id,label:'Histórico: '+x.full_name,kind:'history',item:x,exact:evalOne.decision==='auto_link'});
 });
 roster.forEach(x=>{
  const evalOne=m.evaluateMatch(sourceIdentity,[{id:x.id,name:x.nome,process_number:x.processo||x.process_number||''}]);
  if(evalOne.decision==='auto_link'||evalOne.decision==='manual_review')
   options.push({value:'current:'+x.id,label:'Aluno actual: '+x.nome,kind:'current',item:x,exact:evalOne.decision==='auto_link'});
 });
 const unique=Array.from(new Map(options.map(x=>[x.value,x])).values());
 const duplicates=meta?await rpc('check_academic_history_duplicate',{
  p_process_normalized:m.normalizeProcessNumber(row.source_process_number||''),
  p_name_normalized:m.normalizeStudentName(row.source_full_name||''),
  p_class_code:meta.source_class_code,p_school_year:meta.source_school_year
 }):[];
 return {options:unique,match,duplicates:Array.isArray(duplicates)?duplicates:[]};
}
function rowStatusLabel(row){
 return ({candidate:'Por rever',pending:'Por rever',confirmed_existing:'Identidade confirmada',create_new:'Nova identidade confirmada',rejected:'Rejeitada',duplicate:'Duplicado assinalado'})[row.match_status]||row.match_status;
}
async function renderImport(id){
 const host=$('ah-review');
 if(!host) return;
 host.innerHTML='<div class="card">A carregar linhas de revisão…</div>';
 const [result,context]=await Promise.all([
  getImport(id),rpc('get_academic_history_import_review_context',{p_import_id:id})
 ]);
 if(!result?.import) throw new Error('Importação não encontrada.');
 const allRows=result.rows||[];
 const rows=allRows.filter(r=>['candidate','pending'].includes(r.match_status));
 const resolvedCount=allRows.length-rows.length;
 const currentRoster=(await window.dbAll('alunos')).filter(a=>!currentYear()||a.ano===currentYear()||a.anoLectivo===currentYear());
 const currentIndex=buildCurrentIndex(currentRoster);
 const contextById=new Map((context?.rows||[]).map(x=>[x.row_id,x]));
 const candidateSets=rows.map(row=>{
  const ctx=contextById.get(row.id)||{},sourceName=row.source_full_name||'';
  const history=(ctx.candidates||[]).map(x=>({value:'history:'+x.id,label:'Histórico: '+x.full_name,kind:'history',item:x,
   exact:matching().normalizeStudentName(x.full_name)===matching().normalizeStudentName(sourceName)}));
  const currentMatch=matchCurrentFast(sourceName,currentIndex);
  const current=(currentMatch.candidates||[]).map(x=>{
   const item=x.student||x;
   return {value:'current:'+item.id,label:'Aluno actual: '+item.name,kind:'current',item:item.source||item,exact:currentMatch.decision==='auto_link'};
  });
  const options=Array.from(new Map([...history,...current].map(x=>[x.value,x])).values());
  return {options,duplicates:ctx.duplicates||[]};
 });
 host.innerHTML=
  '<div class="card mb"><div class="flex wrap aic gap"><div style="flex:1"><strong>'+esc(result.import.file_name)+'</strong><div class="muted">'+esc(result.import.source_school_year)+' · '+esc(classNames[result.import.source_class_code]||result.import.source_class_code)+' · '+esc(result.import.source_shift||'Turno não indicado')+'</div></div><span class="badge">'+allRows.length+' linhas</span></div><p class="muted mt">'+resolvedCount+' linha(s) já validadas automaticamente; '+rows.length+' linha(s) apresentam inconsistências ou correspondências ambíguas e exigem revisão.</p></div>'+
  '<div class="card"><div class="flex wrap gap"><strong>Linhas que exigem revisão</strong><span class="muted">'+resolvedCount+' / '+allRows.length+' validadas automaticamente</span></div>'+
  rows.map((r,i)=>{
   const choices=candidateSets[i].options;
   const pre=choices.length===1&&choices[0].exact?choices[0].value:'';
   const grades=(r.raw_student_data?.grades||[]);
   const gradeSummary=grades.slice(0,8).map(g=>esc(g.discipline_name)+' '+esc(g.grade_type)+': '+esc(g.raw_value)).join(' · ');
   const status=rowStatusLabel(r);
   return '<article class="ah-review-row" data-row="'+esc(r.id)+'" style="border-top:1px solid var(--br);padding:12px 0">'+
    '<div class="flex wrap gap aic"><div style="flex:1;min-width:220px"><strong>'+esc(r.source_full_name||'Nome em falta')+'</strong><div class="muted">N.º de ordem: '+esc(r.source_order_number||'não identificado')+' · '+esc(r.source_sheet)+' · Linha '+esc(r.source_row)+'</div><div class="muted">'+grades.length+' classificações extraídas</div></div><span class="badge">'+esc(status)+'</span></div>'+
    '<div class="muted" style="margin:6px 0">'+(gradeSummary||'Sem classificações reconhecidas nesta linha')+(grades.length>8?' · …':'')+'</div>'+
    '<div class="flex wrap gap aic"><select class="fc ah-choice" style="flex:2;min-width:260px"><option value="">— Seleccionar identidade existente —</option>'+choices.map(c=>'<option value="'+esc(c.value)+'" '+(c.value===pre?'selected':'')+'>'+esc(c.label)+'</option>').join('')+'</select>'+
    '<button type="button" class="btn btn-p btn-sm ah-confirm">Confirmar associação</button><button type="button" class="btn btn-g btn-sm ah-new">Criar identidade</button><button type="button" class="btn btn-s btn-sm ah-reject">Rejeitar</button><button type="button" class="btn btn-s btn-sm ah-duplicate">Duplicado</button></div>'+
    '<div class="flex wrap gap mt"><input class="fc ah-current-search" style="flex:1;min-width:220px" placeholder="Pesquisar aluno actual por nome"><button type="button" class="btn btn-s btn-sm ah-search-current">Procurar aluno actual</button></div>'+
    (r.raw_student_data?.grade_conflicts?.length?'<div class="alert a-w mt"><strong>Conflitos de classificações detectados:</strong> '+r.raw_student_data.grade_conflicts.map(g=>esc(g.discipline_name)+' / '+esc(g.grade_type)+': '+esc(g.first_value)+' ('+esc(g.first_source_sheet||g.source_sheet)+'!'+esc(g.first_source_cell||'—')+') versus '+esc(g.other_value)+' ('+esc(g.source_sheet)+'!'+esc(g.source_cell)+')').join('; ')+'</div><label class="flex gap aic mt"><input type="checkbox" class="ah-accept-conflicts"> Aceito manter a primeira ocorrência de cada classificação em conflito.</label>':r.raw_student_data?.parser_duplicate?'<div class="alert a-w mt">Possível repetição do mesmo aluno ou número de ordem nesta folha. Verifique antes de confirmar.</div>':'')+
    (candidateSets[i].duplicates.length?'<div class="alert a-w mt">Já existe uma matrícula histórica com este nome nesta classe e ano lectivo ('+candidateSets[i].duplicates.map(d=>esc(d.source_file_name||'ficheiro anterior')+' · '+esc(d.source_sheet||'')+' · linha '+esc(d.source_row||'—')).join('; ')+'). Verifique se é a mesma ocorrência.</div>':'')+
    '</article>';
  }).join('')+
  '</div><div class="card mt"><div class="flex wrap aic gap"><div style="flex:1"><strong>Gravação definitiva</strong><div class="muted">'+(rows.length?'Resolva apenas as inconsistências acima; as restantes linhas já foram validadas automaticamente.':'Todas as linhas estão validadas. Pode concluir a gravação transaccional.')+'</div></div><button class="btn btn-p" id="ah-commit" '+(rows.length?'disabled':'')+'>'+(rows.length?'A rever '+rows.length+' inconsistência(s)':'Confirmar e gravar transaccionalmente')+'</button></div></div>';

 host.querySelectorAll('.ah-review-row').forEach(card=>{
  const row=rows.find(x=>x.id===card.dataset.row);
  card.querySelector('.ah-search-current')?.addEventListener('click',async()=>{
   try{
    const term=card.querySelector('.ah-current-search')?.value||'';
    const mn=matching().normalizeStudentName(term);
    if(mn.length<2)throw new Error('Introduza pelo menos dois caracteres do nome para pesquisar.');
    const roster=(await window.dbAll('alunos')).filter(a=>!currentYear()||a.ano===currentYear()||a.anoLectivo===currentYear());
    const found=roster.filter(a=>matching().normalizeStudentName(a.nome).includes(mn)).slice(0,50);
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
    if(conflicts.length&&['confirmed_existing','create_new'].includes(action)&&!card.querySelector('.ah-accept-conflicts')?.checked)
     throw new Error('Esta linha tem classificações em conflito. Compare os valores e assinale a aceitação da primeira ocorrência, ou marque a linha como duplicada.');
    let studentId=null,currentStudent=null,newStudent=null;
    if(action==='confirmed_existing'){
     if(!selected) throw new Error('Seleccione a identidade que pretende associar.');
     const [kind,id]=selected.split(':');
     if(kind==='history') studentId=id;
     else{
      const roster=(await window.dbAll('alunos')).find(x=>String(x.id)===id);
      if(!roster) throw new Error('O aluno actual seleccionado já não existe na lista.');
      currentStudent=normalizeStudent(roster);
     }
    }
    if(action==='create_new') newStudent=normalizeStudent({nome:row.source_full_name});
    await rpc('review_academic_history_row',{
     p_row_id:row.id,p_action:action,p_student_id:studentId,
     p_current_student:currentStudent,p_new_student:newStudent,
     p_note:action==='duplicate'?'Duplicado identificado durante a revisão manual.':(conflicts.length&&['confirmed_existing','create_new'].includes(action)?'Aceite explícito da primeira ocorrência nas classificações em conflito.':null)
    });
    toast('Decisão guardada: '+rowStatusLabel({match_status:action}), 'success');
    await renderImport(idImportAtual);
   }catch(e){toast(e.message,'error');}
  };
  card.querySelector('.ah-confirm')?.addEventListener('click',()=>save('confirmed_existing'));
  card.querySelector('.ah-new')?.addEventListener('click',()=>save('create_new'));
  card.querySelector('.ah-reject')?.addEventListener('click',()=>save('rejected'));
  card.querySelector('.ah-duplicate')?.addEventListener('click',()=>save('duplicate'));
 });
 host.querySelector('#ah-commit')?.addEventListener('click',async()=>{
  const btn=host.querySelector('#ah-commit');btn.disabled=true;btn.textContent='A validar e gravar…';
  try{
   const outcome=await rpc('commit_academic_history_import',{p_import_id:id});
   toast('Importação concluída: '+outcome.enrollments_created+' matrículas e '+outcome.grades_created+' classificações gravadas.','success');
   await renderImportList();
  }catch(e){btn.disabled=false;btn.textContent='Confirmar e gravar transaccionalmente';toast(e.message,'error');}
 });
}
let idImportAtual=null;
async function openImport(id){idImportAtual=id;await renderImport(id);}
async function renderImportList(){
 const host=$('ah-review');if(!host)return;
 const client=sb();
 if(!client){host.innerHTML='<div class="alert a-w">Supabase não está disponível.</div>';return;}
 let data;
 try{data=await rpc('list_academic_history_imports',{});}
 catch(error){host.innerHTML='<div class="alert a-w">Não foi possível listar importações. '+esc(error.message)+'</div>';return;}
 host.innerHTML='<div class="card"><strong>Importações recentes</strong><div class="muted">Seleccione uma importação para rever correspondências e duplicados.</div>'+
  (data||[]).map(x=>'<div class="flex wrap aic gap" style="border-top:1px solid var(--br);padding:10px 0"><div style="flex:1"><strong>'+esc(x.file_name)+'</strong><div class="muted">'+esc(x.source_school_year)+' · '+esc(classNames[x.source_class_code]||x.source_class_code)+' · '+esc(x.total_rows)+' linhas · '+esc(x.import_status)+'</div></div><button class="btn btn-s btn-sm" data-open-import="'+esc(x.id)+'">Abrir revisão</button></div>').join('')+
  '</div>';
 host.querySelectorAll('[data-open-import]').forEach(b=>b.addEventListener('click',()=>openImport(b.dataset.openImport)));
}
async function onImportClick(){
 try{
  const input=$('ah-files'),files=Array.from(input?.files||[]);
  const btn=$('ah-import-btn');if(!files.length)throw new Error('Seleccione os ficheiros Excel.');
  btn.disabled=true;btn.textContent='A ler e extrair…';
  const result=await importFiles(files);
  const warnings=result.flatMap(x=>x.warnings.map(w=>x.file+': '+w));
  const committed=result.filter(x=>x.commit);
  const pending=result.find(x=>x.pendingRows>0||x.error||x.commitError);
  const committedRows=committed.reduce((n,x)=>n+Number(x.commit?.enrollments_created||0),0);
  const committedGrades=committed.reduce((n,x)=>n+Number(x.commit?.grades_created||0),0);
  const message=committed.length
   ? result.length+' ficheiro(s) preparados; '+committedRows+' matrícula(s) e '+committedGrades+' classificação(ões) gravadas automaticamente.'
   : result.length+' ficheiro(s) preparados; a validação automática terminou.';
  const pendingDetail=pending?.error
   ? ' A validação automática não pôde concluir: '+pending.error
   : pending?.commitError
    ? ' Os dados foram validados, mas a gravação automática falhou: '+pending.commitError
    : pending
     ? ' '+pending.file+': '+(pending.pendingRows||0)+' linha(s) precisam de revisão.'
     : '';
  toast(message+pendingDetail+(warnings.length?' Atenção: '+warnings.join(' | '):''),pending?'warning':'success',9000);
  if(input)input.value='';
  await renderImportList();
  if(pending)await openImport(pending.id);
 }catch(e){console.error('[Histórico Escolar] Importação:',e);toast(e.message||'Falha na importação.','error');}
 finally{const b=$('ah-import-btn');if(b){b.disabled=false;b.textContent='Ler ficheiros e preparar revisão';}}
}
function renderTab(){
 const pane=$('tab-historicoescolar');
 if(!pane)return;
 if(pane.dataset.ahReady==='1'){
  if(sb())renderImportList().catch(e=>console.warn('[Histórico Escolar] Lista:',e));
  return;
 }
 pane.dataset.ahReady='1';
 pane.innerHTML='<div class="sh"><div class="sh-title">📚 Histórico Escolar</div></div>'+
  '<div class="card mb"><div class="card-title">Importar modelos Excel</div><p class="muted">Seleccione vários ficheiros Excel, incluindo os modelos descarregados da pasta «modelos-historico-escolar» do repositório. As classificações são importadas exclusivamente da folha «Pauta Final»; as restantes folhas servem apenas para validar metadados. As macros VBA nunca são executadas.</p>'+
  '<div class="g2"><div class="fg"><label class="fl">Classe por defeito (se o nome do ficheiro não identificar)</label><select class="fc" id="ah-default-class"><option value="">— Detectar pelo nome —</option><option value="7">7.ª Classe</option><option value="8">8.ª Classe</option><option value="9">9.ª Classe</option><option value="EJA1">1.º Ano EJA</option><option value="EJA2">2.º Ano EJA</option></select></div>'+
  '<div class="fg"><label class="fl">Ano lectivo por defeito</label><input class="fc" id="ah-default-year" placeholder="2024/2025"></div>'+
  '<div class="fg"><label class="fl">Turma por defeito</label><input class="fc" id="ah-default-group" placeholder="A"></div>'+
  '<div class="fg"><label class="fl">Turno por defeito</label><select class="fc" id="ah-default-shift"><option value="">— Detectar pelo nome —</option><option>Manhã</option><option>Tarde</option><option>Noite</option></select></div></div>'+
  '<div class="fg mt"><label class="fl">Ficheiros Excel (XLSM/XLSX/XLS)</label>'+
  '<input id="ah-files" type="file" accept=".xlsm,.xlsx,.xls" multiple style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0" aria-label="Seleccionar ficheiros Excel do computador">'+
  '<div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">'+
  '<button type="button" class="btn btn-p" id="ah-choose-files">📂 Escolher ficheiros do computador</button>'+
  '<span class="muted" id="ah-files-label" aria-live="polite">Nenhum ficheiro seleccionado.</span></div>'+
  '<small class="muted">Pode seleccionar um ou vários ficheiros XLSM, XLSX ou XLS.</small></div>'+
  '<button type="button" class="btn btn-p mt" id="ah-import-btn">Ler ficheiros e preparar revisão</button></div>'+
  '<div id="ah-review"></div>';
 $('ah-choose-files')?.addEventListener('click',()=>$('ah-files')?.click());
 $('ah-files')?.addEventListener('change',()=>{
  const files=Array.from($('ah-files')?.files||[]);
  const label=$('ah-files-label');
  if(label)label.textContent=files.length?files.length+' ficheiro(s): '+files.map(f=>f.name).join(', '):'Nenhum ficheiro seleccionado.';
 });
 $('ah-import-btn')?.addEventListener('click',onImportClick);
 renderImportList().catch(e=>console.warn('[Histórico Escolar] Lista:',e));
}
async function getStudentHistory(currentStudentId){
 const data=await rpc('get_student_academic_history',{p_current_student_id:String(currentStudentId)});
 return Array.isArray(data)?data:[];
}
function chooseEnrollment(items,classCode){
 return items.filter(x=>x.enrollment.class_code===classCode)
  .sort((a,b)=>{
   const approved=x=>x.enrollment.final_status==='aprovado'?1:0;
   return approved(b)-approved(a)||String(b.enrollment.school_year).localeCompare(String(a.enrollment.school_year))||
    Number(b.enrollment.attempt_number||0)-Number(a.enrollment.attempt_number||0);
  })[0]||null;
}
function historicalLanguageFor(enrollment,gradeVariant){
 const variant=String(enrollment?.foreign_language||gradeVariant||'').toLowerCase();
 if(variant==='frances')return 'Língua Francesa';
 if(variant==='ingles')return 'Língua Inglesa';
 return '';
}
function mapGrades(enrollment){
 const by={};
 for(const g of enrollment.grades||[]){
  const key=g.discipline_code+(g.discipline_variant?'|'+g.discipline_variant:'');
  by[key] ||= {mt1:null,mt2:null,mt3:null,mfd:null,ne:null,rec:null,discipline:g.discipline_name,variant:g.discipline_variant||'',_academicHistory:true};
  const type=String(g.grade_type||'').toUpperCase();
  if(['MT1','MT2','MT3'].includes(type))by[key][type.toLowerCase()]=g.grade_value;
  else if(type==='MFD')by[key].mfd=g.grade_value;
  else if(type==='NE'||type==='REC')by[key][type.toLowerCase()]=g.grade_value;
 }
 return by;
}
async function getTermData(student){
 if(!canManageHistory()) return {students:[],notes:[]};
 let history=[];
 try{history=await getStudentHistory(student.id);}catch(error){console.warn('[Histórico Escolar] Migração ainda indisponível; manter dados actuais.',error);return {students:[],notes:[]};}
 const classes=student.classe==='EJA2'?['EJA1']:student.classe==='9'?['7','8']:student.classe==='8'?['7']:[];
 const selected=classes.map(cl=>chooseEnrollment(history,cl)).filter(Boolean);
 const students=[],notes=[];
 for(const item of selected){
  const e=item.enrollment, synthetic='academic-history:'+e.id;
  const record={
   id:synthetic,nome:student.nome,processo:student.processo,ordem:e.order_number||'',ordemOrigem:e.order_number_source||'',classe:e.class_code,
   anoLectivo:e.school_year,turma:e.group_name||'',periodo:e.shift||student.periodo,
   lingua:e.foreign_language==='frances'?'Francês':e.foreign_language==='ingles'?'Inglês':'',
   _historicoCentral:true,_historicoStatus:e.final_status,_historicoEnrollment:e,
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
    mt1:g.mt1,mt2:g.mt2,mt3:g.mt3,ne:g.ne,rec:g.rec,_historicMFD:g.mfd,_academicHistory:true
   });
  });
 }
 return {students,notes};
}
async function renderStudentHistory(studentId,target){
 const host=target||$('academic-history-student-panel');
 if(!host)return;
 host.innerHTML='<div class="card">A consultar o histórico escolar…</div>';
 try{
  const records=await getStudentHistory(studentId);
  if(!records.length){host.innerHTML='<div class="card"><strong>Histórico Escolar</strong><p class="muted">Ainda não existe um histórico associado a este aluno. Reveja uma importação e associe a identidade ao aluno actual.</p></div>';return;}
  host.innerHTML='<div class="card"><div class="card-title">📚 Consultar Histórico Escolar</div>'+
   records.map(item=>{
    const e=item.enrollment,c=item.curriculum||{};
    const grades=item.grades||[];
    const by={};
    grades.forEach(g=>{(by[g.discipline_name] ||= {})[g.grade_type]=g.grade_value;});
    const rows=Object.entries(by).map(([name,g])=>'<tr><td>'+esc(name)+'</td><td class="tc">'+esc(g.MT1??'—')+'</td><td class="tc">'+esc(g.MT2??'—')+'</td><td class="tc">'+esc(g.MT3??'—')+'</td><td class="tc">'+esc(g.MFD??g.MFED??g.FINAL??'—')+'</td><td class="tc">'+esc(g.NE??'—')+'</td><td class="tc">'+esc(g.REC??'—')+'</td></tr>').join('');
    return '<details open style="border:1px solid var(--br);border-radius:8px;padding:10px;margin:8px 0"><summary><strong>'+esc(classNames[e.class_code]||e.class_code)+'</strong> · '+esc(e.school_year)+' · Nº ordem '+esc(e.order_number||'—')+(e.order_number_source==='column_header'?'':'')+' · Turma '+esc(e.group_name||'—')+' · Tentativa '+esc(e.attempt_number)+' · '+esc(e.final_status||'Por apurar')+'</summary>'+
     '<div class="muted" style="margin:8px 0">Currículo: '+esc(c.name||'')+' · Turno: '+esc(e.shift||'—')+' · Ficheiro: '+esc(e.source_file_name||'')+' · Folha: '+esc(e.source_sheet||'')+' · Linha: '+esc(e.source_row||'—')+'</div>'+
     '<div class="tbl-wrap"><table><thead><tr><th>Disciplina</th><th>MT1</th><th>MT2</th><th>MT3</th><th>MFD</th><th>NE</th><th>REC</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>';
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
 window.calcNotasCiclo=async function(student){
  const result=await original(student);
  let history=[];
  try{history=await getStudentHistory(student.id);}catch(error){console.warn('[Histórico Escolar] Histórico central indisponível; certificado mantém cálculo anterior.',error);return result;}
  const cycle=result.ciclo||(['EJA1','EJA2'].includes(student.classe)?['EJA1','EJA2']:['7','8','9']);
  const idx=cycle.indexOf(student.classe);
  if(idx<=0)return result;
  for(let i=0;i<idx;i++){
   const cl=cycle[i],item=chooseEnrollment(history,cl);
   if(!item)continue;
   const e=item.enrollment,grades=mapGrades(item),disciplines=[];
   // Se existe matrícula histórica central, esta substitui integralmente
   // qualquer valor legado calculado pela rotina anterior. MFD ausente fica ausente.
   result.npClasse[cl] = {};
   Object.entries(grades).forEach(([key,g])=>{
    const [code,variant]=key.split('|');
    if(cl.startsWith('EJA')&&code==='educacao_fisica')return;
    let disc=disciplineNames[code]||g.discipline;
    if(code==='lingua_estrangeira'){
     disc=historicalLanguageFor(e,variant);
     if(!disc)return;
    }
    if(cl==='9'&&/empreendedorismo/i.test(disc))return;
    const mfd=g.mfd!=null?Number(g.mfd):null;
    if(mfd==null||!Number.isFinite(Number(mfd)))return;
    result.npClasse[cl][disc]=Math.round(Number(mfd));
    disciplines.push(disc);
   });
   result.disciplinasPorClasse[cl]=Array.from(new Set(disciplines));
  }
  const all=new Set();
  Object.values(result.disciplinasPorClasse||{}).forEach(ds=>(ds||[]).forEach(d=>all.add(d)));
  // Preservar a ordem oficial das linhas do certificado; a RPC devolve
  // classificações ordenadas por código técnico, não pela sequência curricular.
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
  // Ausência de MFD não é zero: só entram na média as disciplinas com
  // classificação histórica oficial efectivamente registada.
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
  patchGetN();patchCertificateCalc();attachHistoryButton();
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
window.AcademicHistory={
 version:VERSION,
 getStudentHistory,
 getTermData,
 renderStudentHistory,
 openImport,
 renderImportList
};
document.addEventListener('DOMContentLoaded',install);
window.addEventListener('sge-login-ok',install);
window.addEventListener('supabase-ready',install);
setTimeout(install,0);
})();
