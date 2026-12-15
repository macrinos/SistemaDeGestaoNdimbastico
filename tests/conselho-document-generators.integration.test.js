'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const appSource=fs.readFileSync('js/app.js','utf8');
const certSource=fs.readFileSync('js/certificados.js','utf8');
const historySource=fs.readFileSync('js/academic-history.js','utf8');
const docModelsSource=fs.readFileSync('js/documents-models.js','utf8');
const certDocxSource=fs.readFileSync('js/certificados-docx.js','utf8');

function extractAsync(source,name){
 const start=source.indexOf('async function '+name+'(');
 assert.notEqual(start,-1,'Gerador '+name+' encontrado');
 const end=source.indexOf('\nasync function ',start+20);
 return source.slice(start,end<0?undefined:end);
}
function extractFunction(source,name){
 const start=source.indexOf('function '+name+'(');
 assert.notEqual(start,-1,'Função '+name+' encontrada');
 const nextAsync=source.indexOf('\nasync function ',start+20);
 const nextFunction=source.indexOf('\nfunction ',start+20);
 const ends=[nextAsync,nextFunction].filter(x=>x>=0);
 const end=ends.length?Math.min(...ends):source.length;
 return source.slice(start,end);
}
function formulaContext(){
 const start=appSource.indexOf('function calcNotaFinalEJA(');
 const end=appSource.indexOf('\n}',start)+2;
 const context={Math,Number};
 vm.createContext(context);
 vm.runInContext(appSource.slice(start,end)+'\nthis.calc=calcNotaFinalEJA;',context);
 return context.calc;
}
function grade(code,name,type,value,variant=''){
 return {discipline_code:code,discipline_name:name,discipline_variant:variant,grade_type:type,grade_value:value};
}
function enrollment(classCode,year,language='ingles'){
 return {id:'enr-'+classCode,class_code:classCode,school_year:year,attempt_number:1,final_status:'aprovado',
  group_name:'A',shift:classCode.startsWith('EJA')?'Noite':'Manhã',order_number:'12',foreign_language:language};
}
function makeCertificateContext(student,records){
 const handlers={},pv={innerHTML:'',querySelector:()=>null};
 const pane={dataset:{},innerHTML:''};
 const document={getElementById(id){return id==='tab-historicoescolar'?pane:id==='cert-preview'?pv:null;},
  addEventListener(name,fn){handlers['document:'+name]=fn;}};
 const years=[];
 const window={currentUser:{role:'admin'},AcademicHistoryMatching:{
  normalizeStudentName:x=>String(x||'').toLowerCase()
 },_sgeExigirDecisoesConselhoActualizadas:async year=>{years.push(year);},
 _sgeNotaFinalOficial:(a,d,n,y,mfd)=>mfd,
 calcSit:()=> 'Apto/a',
 _sgeHtmlCelulaNotaOficial:(v)=>'<td data-nota-oficial="'+(v??'')+'">'+(v??'--')+'</td>',
 calcularMediaFinalCertificado:(data)=>({mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]}),
 addEventListener(name,fn){handlers[name]=fn;}};
 const originalCalc=async a=>{
  const cycle=['EJA1','EJA2'].includes(a.classe)?['EJA1','EJA2']:['7','8','9'];
  const idx=cycle.indexOf(a.classe),npClasse={},disciplinasPorClasse={};
  cycle.forEach(cl=>{npClasse[cl]={};disciplinasPorClasse[cl]=[];});
  return {ciclo:cycle,idxAtual:idx,npClasse,disciplinasPorClasse,dd:[],mFinais:{},mGeral:null};
 };
 window.calcNotasCiclo=originalCalc;
 const context={window,document,console,Map,Set,Math,Number,String,Array,Object,Date,
  navigator:{onLine:true},setTimeout:()=>0,clearTimeout:()=>{},
  dbGet:async(store,id)=>store==='alunos'?student:null,
  S:()=>({ano:student.anoLectivo||'2026/2027',certTextos:{},docTipografias:{}}),
  getDocTypo:()=>({fontSizeTable:'10px'}),colTitulo:x=>x,numExt:x=>String(x),
  fmtDate:x=>x||'',gerarCab:()=>'',numExt:x=>String(x),
  getAllAlunosAno:async()=>[student],getAllNotasAno:async()=>[],
  discs:()=>['Língua Portuguesa','Matemática'],calcMFD:()=>null,
  calcNotaFinalEJA:formulaContext(),getN:()=>({mt1:null,mt2:null,mt3:null,ne:null,rec:null}),
  calcNotasCiclo:originalCalc,
  calcularMediaFinalCertificado:(data)=>({mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]}),
  };
 vm.createContext(context);
 vm.runInContext(historySource,context,{filename:'academic-history.js'});
 // The module installs the real history-backed certificate wrapper on login.
 handlers['sge-login-ok']();
 const mockCalcularMedia=(data)=>({mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]});
 context.window.calcularMediaFinalCertificado=mockCalcularMedia;
 context.calcularMediaFinalCertificado=mockCalcularMedia;
 const eligibility=extractAsync(certSource,'_sgeVerificarElegibilidadeCertificado');
 vm.runInContext(eligibility,context);
 const build=extractFunction(certSource,'buildTabela');
 const preview=extractAsync(certSource,'previewCertificado');
 const calculatorStub='function calcularMediaFinalCertificado(data,aluno){return {mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]};}';
 vm.runInContext(calculatorStub+'\n'+build+'\n'+preview+'\nthis.preview=previewCertificado;',context);
 context.getStudentHistory=async()=>records;
 context._setHistoryRecords=records;
 context.window.AcademicHistory={};
 // Replace the RPC result used by the real getStudentHistory closure.
 const rpcPos=historySource.indexOf('async function rpc(');
 // The existing client mock is installed before loading the history module in dedicated context below.
 return {context,pv,years,handlers};
}

test('a fórmula 60/40 calcula MFD-only, NE-only e ambos vazios sem fabricar nota',()=>{
 const calc=formulaContext();
 assert.equal(calc({ne:null,rec:null},10),6);
 assert.equal(calc({ne:12,rec:null},null),5);
 assert.equal(calc({ne:null,rec:null},null),null);
});

test('Pauta Geral executa o gerador Excel completo e preserva disciplinas não votadas',async()=>{
 const fn=extractAsync(appSource,'exportarExcelPG');
 const student={id:'S9',nome:'Aluno Teste',classe:'9',turma:'A',anoLectivo:'2026/2027'};
 const notes=[{alunoId:'S9',disciplina:'Matemática',anoLectivo:'2026/2027',mt1:5,mt2:6,mt3:7},
  {alunoId:'S9',disciplina:'Língua Portuguesa',anoLectivo:'2026/2027',mt1:12,mt2:13,mt3:14,ne:13}];
 const aoa=[],book={SheetNames:[],Sheets:{}},written={};
 const calc=formulaContext();
 const context={window:{toast:()=>{}},S:{ano:'2026/2027',directores:[],signatarios:[]},
  gv:k=>k==='pg-cls'?'9':'A',_sgeExigirDecisoesConselhoActualizadas:async()=>{},
  dbByIdx:async()=>[student],getAllNotasAno:async()=>notes,discs:()=>['Matemática','Língua Portuguesa'],
  _buildNotasMap:x=>x,getN_map:(all,id,d,year)=>all.find(n=>n.alunoId===id&&n.disciplina===d)||{},
  calcMFD:(a,b,c)=>a==null||b==null||c==null?null:Math.round((a+b+c)/3),
  calcNotaFinalEJA:calc,
  _sgeNotaFinalOficial:(a,d,n,y,mfd,isExam)=>d==='Matemática'?10:(isExam?calc(n,mfd):mfd),
  calcMediaGeral:()=>11,cls:x=>x,aoa,wb:book,
  XLSX:{utils:{aoa_to_sheet:rows=>({rows}),book_append_sheet:(w,ws,name)=>{w.Sheets[name]=ws;w.SheetNames.push(name);}},
   writeFile:(w,name)=>{written.name=name;written.rows=w.Sheets['Pauta Geral'].rows;}}};
 vm.createContext(context);vm.runInContext(fn+'\nthis.run=exportarExcelPG;',context);
 await context.run();
 const row=written.rows.find(r=>r[1]==='Aluno Teste');
 assert.ok(row,'O gerador completo produziu a linha do aluno.');
 assert.equal(row[5],'10.00','A disciplina aprovada apresenta a nota oficial 10.');
 assert.equal(row[9],'13.00','A disciplina não votada conserva a classificação original.');
 assert.equal(written.name,'pauta_geral_9_A_2026_2027.xlsx');
});

test('Termo individual executa o gerador HTML completo para 9.ª Classe, histórico central e NE isolada',async()=>{
 const fn=extractAsync(appSource,'previewTermo'),calc=formulaContext();
 const current={id:'S9',nome:'Aluno Teste',classe:'9',turma:'A',periodo:'Manhã',anoLectivo:'2026/2027'};
 const centralStudents=['7','8'].map((cl,i)=>({id:'academic-history:enr-'+cl,nome:current.nome,processo:'1',classe:cl,
  anoLectivo:i?'2025/2026':'2024/2025',turma:'A',ordem:'12',periodo:'Manhã',_historicoCentral:true,_historicoStatus:'aprovado'}));
 const centralNotes=centralStudents.map((a,i)=>({id:'ah:'+a.id,alunoId:a.id,disciplina:'Matemática',anoLectivo:a.anoLectivo,
  mt1:5,mt2:6,mt3:7,ne:null,rec:null,_historicMFD:i?16:14,_academicHistory:true}));
 const calls=[],host={innerHTML:''};
 const context={window:{AcademicHistory:{getTermData:async()=>({students:centralStudents,notes:centralNotes})},toast:()=>{}},
  S:{ano:'2026/2027',directores:[]},$:id=>id==='ter-preview'?host:null,
  dbGet:async()=>current,getAllAlunosAno:async()=>[current],getAllNotasAno:async()=>[
   {alunoId:'S9',disciplina:'Matemática',anoLectivo:'2026/2027',mt1:null,mt2:null,mt3:null,ne:12,rec:null}],
  _sgeExigirDecisoesConselhoActualizadas:async y=>calls.push(y),discs:()=>['Matemática'],
  getN:(all,id,d,y)=>all.find(n=>n.alunoId===id&&n.disciplina===d&&n.anoLectivo===y)||{mt1:null,mt2:null,mt3:null,ne:null,rec:null},
  calcMFD:(a,b,c)=>a==null||b==null||c==null?null:Math.round((a+b+c)/3),
  calcNotaFinalEJA:calc,_sgeNotaFinalOficial:(a,d,n,y,mfd,isExam)=>isExam?calc(n,mfd):mfd,
  _sgeHtmlCelulaNotaOficial:v=>'<td data-nota-oficial="'+(v??'')+'">'+(v??'--')+'</td>',
  calcSit:async()=> 'Aprovado/a',gerarCab:()=>'',fmtDate:x=>x||'',gerarSigs:()=>''};
 vm.createContext(context);vm.runInContext(fn+'\nthis.run=previewTermo;',context);
 await context.run('S9',false);
 assert.match(host.innerHTML,/2024\/2025/);
 assert.match(host.innerHTML,/2025\/2026/);
 assert.match(host.innerHTML,/data-nota-oficial="5">5<\/td>/,'NE isolada de 12 produz 5 valores (40%).');
 assert.ok(calls.includes('2026/2027'),'o ano activo continua a exigir validação remota do Conselho');
 assert.ok(!calls.includes('2024/2025')&&!calls.includes('2025/2026'),'os anos históricos centrais usam as classificações arquivadas');
});

test('Certificado completo usa histórico central de todas as classes anteriores no ciclo regular e EJA',async()=>{
 const calc=formulaContext();
 async function runCase(student,records,expectedClasses,expectedGrades){
  const handlers={},pane={dataset:{},innerHTML:''},pv={innerHTML:'',querySelector:()=>null};
  const document={getElementById:id=>id==='tab-historicoescolar'?pane:id==='cert-preview'?pv:null,
   addEventListener:(name,fn)=>{handlers['document:'+name]=fn;}};
  const years=[];
  const window={currentUser:{role:'admin'},AcademicHistoryMatching:{normalizeStudentName:x=>String(x||'').toLowerCase()},
   _sgeExigirDecisoesConselhoActualizadas:async y=>years.push(y),
   _sgeNotaFinalOficial:(a,d,n,y,mfd)=>mfd,
   calcSit:()=> 'Apto/a',
   _sgeHtmlCelulaNotaOficial:v=>'<td data-nota-oficial="'+(v??'')+'">'+(v??'--')+'</td>',
   calcularMediaFinalCertificado:(data)=>({mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]}),
   addEventListener:(name,fn)=>{handlers[name]=fn;}};
  const client={rpc:async(name)=>name==='get_student_academic_history'?{data:records,error:null}:{data:[],error:null}};
  window._SB={_client:client};
  const context={window,document,console,Map,Set,Math,Number,String,Array,Object,Date,navigator:{onLine:true},
   setTimeout:()=>0,clearTimeout:()=>{},dbGet:async()=>student,
   S:()=>({ano:'2026/2027',certTextos:{},docTipografias:{}}),
   getDocTypo:()=>({fontSizeTable:'10px'}),colTitulo:x=>x,numExt:x=>String(x),
   fmtDate:x=>x||'',gerarCab:()=>'',getAllAlunosAno:async()=>[student],getAllNotasAno:async()=>[],
   discs:()=>[],calcMFD:()=>null,getN:()=>({mt1:null,mt2:null,mt3:null,ne:null,rec:null}),
   calcNotaFinalEJA:calc,calcNotasCiclo:async a=>{
    const cycle=['EJA1','EJA2'].includes(a.classe)?['EJA1','EJA2']:['7','8','9'];
    const npClasse={},disciplinasPorClasse={};cycle.forEach(cl=>{npClasse[cl]={};disciplinasPorClasse[cl]=[];});
    return {ciclo:cycle,idxAtual:cycle.indexOf(a.classe),npClasse,disciplinasPorClasse,dd:[],mFinais:{},mGeral:null};
   }};
  window.calcNotasCiclo=context.calcNotasCiclo;
  vm.createContext(context);
  vm.runInContext(historySource,context,{filename:'academic-history.js'});
  handlers['sge-login-ok']();
  const eligibility=extractAsync(certSource,'_sgeVerificarElegibilidadeCertificado');
  vm.runInContext(eligibility,context);
  const build=extractFunction(certSource,'buildTabela'),preview=extractAsync(certSource,'previewCertificado');
  vm.runInContext(build+'\n'+preview+'\nthis.run=previewCertificado;',context);
  await context.run(student.id);
  expectedClasses.forEach(cl=>assert.ok(pv.innerHTML.includes(expectedGrades[cl]),'Certificado contém notas da classe '+cl));
  assert.ok(expectedClasses.every(cl=>years.includes(records.find(x=>x.enrollment.class_code===cl).enrollment.school_year)),
   'Cada ano histórico usado foi validado remotamente.');
 }
 const regular=[
  {enrollment:enrollment('7','2024/2025','frances'),grades:[grade('lingua_portuguesa','Língua Portuguesa','MFD',14),grade('lingua_estrangeira','Língua Estrangeira','MFD',15,'frances'),grade('matematica','Matemática','MFD',13)]},
  {enrollment:enrollment('8','2025/2026','ingles'),grades:[grade('lingua_portuguesa','Língua Portuguesa','MFD',16),grade('lingua_estrangeira','Língua Estrangeira','MFD',17,'ingles'),grade('matematica','Matemática','MFD',15)]}
 ];
 await runCase({id:'S9',nome:'Aluno Regular',classe:'9',anoLectivo:'2026/2027'},regular,['7','8'],{'7':'14','8':'16'});
 const eja=[{enrollment:enrollment('EJA1','2025/2026','frances'),grades:[
  grade('lingua_portuguesa','Língua Portuguesa','MFD',15),grade('lingua_estrangeira','Língua Estrangeira','MFD',16,'frances'),
  grade('matematica','Matemática','MFD',14),grade('educacao_fisica','Ed. Física','MFD',20)]}];
 await runCase({id:'E2',nome:'Aluno EJA',classe:'EJA2',periodo:'Noite',anoLectivo:'2026/2027'},eja,['EJA1'],{'EJA1':'15'});
});


test('os três geradores completos recusam emissão quando a validação remota está offline',async()=>{
 const pautaFn=extractAsync(appSource,'exportarExcelPG');
 const student={id:'S9',nome:'Aluno Teste',classe:'9',turma:'A',anoLectivo:'2026/2027'};
 const aoa=[],book={Sheets:{}},written={done:false};
 const pauta={window:{toast:()=>{}},S:{ano:'2026/2027',directores:[],signatarios:[]},
  gv:k=>k==='pg-cls'?'9':'A',_sgeExigirDecisoesConselhoActualizadas:async()=>{throw new Error('offline');},
  dbByIdx:async()=>[student],getAllNotasAno:async()=>[],discs:()=>['Matemática'],_buildNotasMap:x=>x,
  getN_map:()=>({}),calcMFD:()=>null,_sgeNotaFinalOficial:()=>null,calcMediaGeral:()=>0,cls:x=>x,aoa,wb:book,
  XLSX:{utils:{aoa_to_sheet:rows=>({rows}),book_append_sheet:(w,ws,n)=>w.Sheets[n]=ws},writeFile:()=>{written.done=true;}}};
 vm.createContext(pauta);vm.runInContext(pautaFn+'\nthis.run=exportarExcelPG;',pauta);
 await assert.rejects(pauta.run(),/offline/);
 assert.equal(written.done,false,'Pauta Geral não pode exportar sem validação remota.');

 const termoFn=extractAsync(appSource,'previewTermo'),host={innerHTML:''};
 const termo={window:{AcademicHistory:{getTermData:async()=>({students:[],notes:[]})}},
  S:{ano:'2026/2027'},$:()=>host,dbGet:async()=>student,getAllAlunosAno:async()=>[student],
  getAllNotasAno:async()=>[],_sgeExigirDecisoesConselhoActualizadas:async()=>{throw new Error('offline');},
  discs:()=>['Matemática']};
 vm.createContext(termo);vm.runInContext(termoFn+'\nthis.run=previewTermo;',termo);
 await assert.rejects(termo.run('S9',false),/offline/);
 assert.doesNotMatch(host.innerHTML,/ter-print-area/,'Termo não pode ser apresentado sem validação remota.');

 const records=[{enrollment:enrollment('7','2024/2025'),grades:[grade('matematica','Matemática','MFD',14)]}];
 const handlers={},pane={dataset:{},innerHTML:''},pv={innerHTML:'',querySelector:()=>null};
 const document={getElementById:id=>id==='tab-historicoescolar'?pane:id==='cert-preview'?pv:null,
  addEventListener:(n,f)=>{handlers['document:'+n]=f;}};
 const window={currentUser:{role:'admin'},AcademicHistoryMatching:{normalizeStudentName:x=>String(x||'').toLowerCase()},
  _sgeExigirDecisoesConselhoActualizadas:async()=>{throw new Error('offline');},
  _sgeHtmlCelulaNotaOficial:v=>'<td>'+v+'</td>',addEventListener:(n,f)=>{handlers[n]=f;}};
 window._SB={_client:{rpc:async()=>({data:records,error:null})}};
 const certificate={window,document,console,Map,Set,Math,Number,String,Array,Object,Date,navigator:{onLine:false},
  setTimeout:()=>0,clearTimeout:()=>{},dbGet:async()=>student,S:()=>({ano:'2026/2027'}),
  getDocTypo:()=>({fontSizeTable:'10px'}),colTitulo:x=>x,numExt:x=>String(x),fmtDate:x=>x||'',
  gerarCab:()=>'',getAllAlunosAno:async()=>[student],getAllNotasAno:async()=>[],discs:()=>[],
  calcMFD:()=>null,getN:()=>({mt1:null,mt2:null,mt3:null,ne:null,rec:null}),calcNotaFinalEJA:formulaContext(),
  calcNotasCiclo:async a=>({ciclo:['7','8','9'],idxAtual:2,npClasse:{'7':{},'8':{},'9':{}},
   disciplinasPorClasse:{'7':[],'8':[],'9':[]},dd:[],mFinais:{},mGeral:null})};
 window.calcNotasCiclo=certificate.calcNotasCiclo;
 vm.createContext(certificate);vm.runInContext(historySource,certificate,{filename:'academic-history.js'});
 handlers['sge-login-ok']();
 vm.runInContext(extractAsync(certSource,'_sgeVerificarElegibilidadeCertificado'),certificate);
 vm.runInContext(extractFunction(certSource,'buildTabela')+'\n'+extractAsync(certSource,'previewCertificado')+
  '\nthis.run=previewCertificado;',certificate);
 await assert.rejects(certificate.run('S9'),/offline/);
 assert.doesNotMatch(pv.innerHTML,/cert-print-area/,'Certificado não pode ser montado sem validação remota.');
});


test('Mini-Pauta, Pauta Trimestral e Boletim permanecem limitados ao ano operacional',()=>{
 const mini=extractAsync(appSource,'loadMP');
 assert.match(mini,/getAllAlunosAno\(\)/);
 assert.match(mini,/getAllNotasAno\(\)/);
 assert.doesNotMatch(mini,/AcademicHistory/,'a Mini-Pauta não deve misturar classificações arquivadas');
 const trimestral=extractAsync(appSource,'exportarExcelPT');
 assert.match(trimestral,/dbByIdx\('alunos','ano',S\.ano\)/);
 assert.match(trimestral,/getAllNotasAno\(\)/);
 assert.doesNotMatch(trimestral,/AcademicHistory/);
 const geral=extractAsync(appSource,'exportarExcelPG');
 assert.match(geral,/dbByIdx\('alunos','ano',S\.ano\)/);
 assert.match(geral,/getAllNotasAno\(\)/);
 const boletim=extractFunction(docModelsSource,'buildBoletimCard');
 assert.match(boletim,/getN\(notas, aluno\.id, d, Sv\.ano\)/);
});

test('Certificado DOCX usa o cálculo central com Histórico Escolar',()=>{
 const emit=extractAsync(certDocxSource,'emitDocx');
 assert.match(emit,/window\.calcNotasCiclo\(aluno\)/);
 assert.match(emit,/window\._sgeVerificarElegibilidadeCertificado\(aluno,data\)/);
 assert.match(emit,/window\.calcularMediaFinalCertificado\(data,aluno\)/);
});


test('Certificados só consideram elegível o aluno com aprovação oficial no ano final',async()=>{
 const student={id:'S9',nome:'Aluno Teste',classe:'9',anoLectivo:'2026/2027'};
 const {context,years}=makeCertificateContext(student,[]);
 const check=context.window._sgeVerificarElegibilidadeCertificado;
 assert.equal(typeof check,'function');
 const archivedRejected=await check(student,{_academicHistoryCurrentStatusPresent:true,_academicHistoryCurrentStatus:'reprovado'});
 assert.equal(archivedRejected.eligible,false);
 assert.equal(archivedRejected.status,'reprovado');
 const archivedApproved=await check(student,{_academicHistoryCurrentStatusPresent:true,_academicHistoryCurrentStatus:'aprovado'});
 assert.equal(archivedApproved.eligible,true);
 context.window.calcSit=()=> 'Recurso';
 const calculatedRejected=await check(student,{});
 assert.equal(calculatedRejected.eligible,false);
 assert.equal(calculatedRejected.status,'Recurso');
 assert.ok(years.includes('2026/2027'),'o estado ainda não materializado é validado no Conselho do ano activo');
});


test('Preview, Excel e DOCX bloqueiam certificados de alunos não aprovados',()=>{
 const preview=extractAsync(certSource,'previewCertificado');
 const excel=extractAsync(certSource,'exportarCertExcel');
 const emit=extractAsync(certDocxSource,'emitDocx');
 assert.match(preview,/_sgeVerificarElegibilidadeCertificado\(a,dadosCiclo\)/);
 assert.match(excel,/_sgeVerificarElegibilidadeCertificado\(aluno,dados,notasElegibilidade\)/);
 assert.match(excel,/bloqueados\.push/);
 assert.match(emit,/window\._sgeVerificarElegibilidadeCertificado\(aluno,data\)/);
 assert.match(certDocxSource,/error\.code = 'CERT_NOT_APPROVED'/);
});
