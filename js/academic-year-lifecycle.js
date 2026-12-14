/* Gestão segura do ciclo anual — análise e consolidação persistente dos resultados. */
(function(){
'use strict';
const VERSION='0.2.0';
let installed=false, lastAnalysis=null, lastClosureId=null;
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
async function analyze(){
 assertAdmin();
 const year=String(window.S&&window.S.ano||'').trim();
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
  lastAnalysis={year,nextYear:nextYear(year),students,notes,rows,counts,byClass,blockers,createdAt:new Date().toISOString()};
  renderAnalysis(lastAnalysis);
  return lastAnalysis;
 }finally{
  if(btn){btn.disabled=false;btn.textContent='Actualizar análise';}
 }
}
async function persistResults(){
 assertAdmin();
 if(!lastAnalysis)throw new Error('Execute primeiro a análise do Ano Lectivo.');
 const client=rawClient();
 const btn=$('ayl-consolidate');
 if(btn){btn.disabled=true;btn.textContent='A guardar resultados…';}
 try{
  const begin=await client.rpc('begin_academic_year_closure',{
   p_school_year:lastAnalysis.year,
   p_next_school_year:lastAnalysis.nextYear
  });
  if(begin.error)throw begin.error;
  const closureId=begin.data;
  if(!closureId)throw new Error('O Supabase não devolveu o identificador do encerramento.');
  const results=lastAnalysis.rows.map(({student,result})=>{
   const status=result.status||'';
   const finalStatus=result.key==='approved'||result.key==='finalist'?'aprovado':
    status==='Recurso'?'recurso':
    status==='Desistido/a'?'desistente':
    result.key==='review'?'reprovado':'por_apurar';
   const gradeRows=lastAnalysis.notes.filter(n=>String(n.alunoId)===String(student.id));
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
     grades:gradeRows
    }
   };
  });
  const saved=await client.rpc('consolidate_academic_year_results',{
   p_closure_id:closureId,
   p_school_year:lastAnalysis.year,
   p_next_school_year:lastAnalysis.nextYear,
   p_results:results,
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
  const host=$('ayl-persist-result');
  if(host)host.innerHTML='<div class="alert a-in">Resultados guardados no Supabase. Processo: <code>'+esc(closureId)+'</code>. Estado: <strong>'+esc(saved.data?.status||'registado')+'</strong>. Nenhuma matrícula foi criada.</div>';
  if(window.toast)window.toast('Resultados do Ano Lectivo guardados no Supabase.','success',5000);
  return saved.data;
 }finally{
  if(btn){btn.disabled=false;btn.textContent='Guardar consolidação no Supabase';}
 }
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
  '<div style="margin-top:12px"><button class="btn btn-p" id="ayl-consolidate">Guardar consolidação no Supabase</button><div id="ayl-persist-result"></div></div>';
 const save=$('ayl-consolidate');
 if(save)save.addEventListener('click',()=>persistResults().catch(error=>{
  console.error('[Ano Lectivo] Consolidação:',error);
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
   '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0"><button class="btn btn-p" id="ayl-analyze">🔎 Analisar ano lectivo</button><button class="btn btn-s" id="ayl-refresh" type="button">Actualizar análise</button></div>'+
   '<div id="ayl-analysis-result"></div>';
  const run=()=>analyze().catch(error=>{console.error('[Ano Lectivo] Análise:',error);if(window.toast)window.toast(error.message||String(error),'error',7000);});
  $('ayl-analyze')?.addEventListener('click',run);
  $('ayl-refresh')?.addEventListener('click',run);
  // Ocultar e neutralizar os controlos antigos: não podem alterar S.ano fora do novo fluxo.
  ['btn-exportar-antes-concluir','btn-exec-novo-ano'].forEach(id=>{const el=$(id);if(el){const clone=el.cloneNode(true);clone.style.display='none';clone.disabled=true;el.parentNode.replaceChild(clone,el);}});
  const status=$('mo-novo-ano-export-status');if(status)status.style.display='none';
 }catch(error){if(window.toast)window.toast(error.message||String(error),'error');}
}
function replaceOpenButton(id){
 const old=$(id);if(!old||old.dataset.aylBound)return;
 const clone=old.cloneNode(true);clone.dataset.aylBound='1';
 old.parentNode.replaceChild(clone,old);
 clone.addEventListener('click',event=>{event.preventDefault();open();});
}
function install(){
 if(installed)return;
 if(!$('mo-novo-ano')||!$('mo-novo-ano-body'))return;
 replaceOpenButton('btn-concluir-ano');
 replaceOpenButton('btn-concluir-ano-def');
 installed=true;
}
// Desactivar também as entradas globais do fluxo antigo, que alterava S.ano
// sem arquivo nem revisão administrativa.
window.mostrarConcluirAno=open;
window.executarNovoAno=function(){
 if(window.toast)window.toast('O encerramento antigo foi desactivado. Utilize o assistente de Gestão do Ano Lectivo.','warning',6000);
};
window.AcademicYearLifecycle={version:VERSION,analyze,open,persistResults,getLastAnalysis:()=>lastAnalysis,getLastClosureId:()=>lastClosureId};
document.addEventListener('DOMContentLoaded',install);
window.addEventListener('sge-login-ok',install);
})();
