const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const matching = require('../js/academic-history-matching.js');

const historySource = fs.readFileSync(path.join(__dirname,'../js/academic-history.js'),'utf8');
const appSource = fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8');
const historyUiSource = historySource;
const manualTermMigration = fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215195000_manual_academic_history_term_edits.sql'),'utf8');

function makeHistoryContext(records, options={}) {
  const handlers = {};
  const pane = {dataset:{},innerHTML:''};
  const calls = [];
  const document = {
    getElementById(id) { return id==='tab-historicoescolar' ? pane : null; },
    addEventListener(name,fn) { handlers['document:'+name]=fn; }
  };
  const window = {
    currentUser:{role:'admin'},
    _sgeExigirDecisoesConselhoActualizadas:async()=>{},
    AcademicHistoryMatching:matching,
    _SB:{_client:{rpc:async(name,args)=>{
      calls.push({name,args});
      if(name==='get_student_academic_history') return {data:records,error:null};
      return {data:[],error:null};
    }}},
    addEventListener(name,fn) { handlers[name]=fn; },
    ...options
  };
  const context = {window,document,console,setTimeout:()=>0,clearTimeout:()=>{},Uint8Array,crypto:globalThis.crypto};
  vm.runInNewContext(historySource,context,{filename:'academic-history.js'});
  return {window,document,handlers,calls,pane};
}

function enrollment(classCode, overrides={}) {
  return {
    id:'enr-'+classCode, class_code:classCode, school_year:'2023/2024',
    attempt_number:1, final_status:'aprovado', group_name:'A', shift:'Manhã',
    order_number:'12', order_number_source:'fixed_column_B',
    foreign_language:'frances', source_file_name:'modelo.xlsm',
    source_sheet:'Pauta Final', source_row:16, ...overrides
  };
}

function grade(code,name,type,value,variant='') {
  return {discipline_code:code,discipline_name:name,discipline_variant:variant,grade_type:type,grade_value:value};
}

test('Termos recebe MFD histórica original, número de ordem da Pauta Final e processo do aluno actual',async()=>{
  const records=[
    {enrollment:enrollment('7',{id:'enr7-failed',school_year:'2024/2025',attempt_number:2,final_status:'reprovado',order_number:'18'}),grades:[grade('lingua_portuguesa','Língua Portuguesa','MFD',12)]},
    {enrollment:enrollment('7',{id:'enr7-approved',school_year:'2023/2024',attempt_number:1,final_status:'aprovado'}),grades:[
      grade('lingua_portuguesa','Língua Portuguesa','MT1',5),
      grade('lingua_portuguesa','Língua Portuguesa','MT2',5),
      grade('lingua_portuguesa','Língua Portuguesa','MT3',5),
      grade('lingua_portuguesa','Língua Portuguesa','MFD',16),
      grade('lingua_portuguesa','Língua Portuguesa','FINAL',10),
      grade('matematica','Matemática','MT1',15),
      grade('matematica','Matemática','MT2',16),
      grade('matematica','Matemática','MT3',17)
    ]}
  ];
  const {window}=makeHistoryContext(records);
  const result=await window.AcademicHistory.getTermData({id:'aluno-actual',nome:'Ana Paula Silva',processo:'009/2025',classe:'8',periodo:'Manhã'});
  assert.equal(result.students.length,1,'a matrícula mais recente reprovada continua visível e editável no Termo');
  assert.equal(result.students[0]._historicoBloqueadoTransicao,true);
  assert.equal(result.notes.length,1,'as classificações da matrícula reprovada devem continuar visíveis para correcção manual');
  assert.equal(result.notes[0]._historicMFD,12);
  assert.equal(result.blockedTransfers.length,1);
  assert.equal(result.blockedTransfers[0].sourceClass,'7');
  assert.equal(result.blockedTransfers[0].schoolYear,'2024/2025');
  assert.match(result.blockedTransfers[0].reason,/Não Transita/);
});

test('Não Transita bloqueia as três transferências automáticas e deixa a origem registada no relatório',async()=>{
  const cases=[
    {source:'7',destination:'8'},
    {source:'8',destination:'9'},
    {source:'EJA1',destination:'EJA2'}
  ];
  for(const item of cases){
    const records=[{enrollment:enrollment(item.source,{final_status:'reprovado',final_observation:'Não Transita'}),grades:[grade('lingua_portuguesa','Língua Portuguesa','MFD',12)]}];
    const {window}=makeHistoryContext(records);
    const result=await window.AcademicHistory.getTermData({
      id:'aluno-'+item.destination,nome:'Aluno Teste',processo:'001/2025',classe:item.destination
    });
    assert.equal(result.students.length,1,item.source+' → '+item.destination+': a matrícula reprovada deve continuar visível no Termo');
    assert.equal(result.students[0]._historicoBloqueadoTransicao,true);
    assert.equal(result.notes.length,1,item.source+' → '+item.destination+': as classificações devem continuar disponíveis para edição');
    assert.equal(result.blockedTransfers.length,1);
    assert.equal(result.blockedTransfers[0].sourceClass,item.source);
  }
  assert.match(historyUiSource,/Bloqueados por Não Transita/,'o relatório deve apresentar uma coluna própria para exclusões de transferência');
  assert.match(historyUiSource,/Transferência automática bloqueada/,'o relatório deve explicar a exclusão');
});
test('Situação histórica ausente ou por apurar não é convertida em reprovação',async()=>{
  for(const status of [null,'por_apurar','recurso']){
    const records=[{enrollment:enrollment('7',{final_status:status,final_observation:''}),grades:[grade('lingua_portuguesa','Língua Portuguesa','MFD',12)]}];
    const {window}=makeHistoryContext(records);
    const result=await window.AcademicHistory.getTermData({id:'aluno-8',nome:'Aluno Teste',processo:'001/2025',classe:'8'});
    assert.equal(result.students.length,1,'situação '+status+' não pode ser presumida como Não Transita');
    assert.equal(result.notes.length,1);
    assert.equal(result.blockedTransfers.length,0);
  }
  assert.match(historyUiSource,/Situação indeterminada/,'o relatório deve separar estados incompletos de reprovação');
});

test('Termos só consulta classes anteriores e não mistura notas da matrícula actual',async()=>{
  const records=[{enrollment:enrollment('7'),grades:[grade('lingua_portuguesa','Língua Portuguesa','MFD',16)]}];
  const {window}=makeHistoryContext(records);
  const result=await window.AcademicHistory.getTermData({id:'aluno-actual',nome:'Ana Paula Silva',processo:'009/2025',classe:'7',periodo:'Manhã'});
  assert.deepEqual(Array.from(result.students),[]);
  assert.deepEqual(Array.from(result.notes),[]);
});

test('Certificados prefere FINAL oficial, usa MFD como fallback e respeita língua e currículo EJA',async()=>{
  const disciplines=[
    ['lingua_portuguesa','Língua Portuguesa',16],
    ['lingua_estrangeira','Língua Estrangeira',15,'frances'],
    ['matematica','Matemática',14],
    ['biologia','Biologia',13],
    ['fisica','Física',12],
    ['quimica','Química',11],
    ['geografia','Geografia',10],
    ['historia','História',14],
    ['educacao_moral_civica','E.M.C',15],
    ['educacao_visual_plastica','E.V.P',16],
    ['educacao_laboral_empreendedorismo','Ed. Laboral',17],
    ['educacao_fisica','Ed. Física',20]
  ];
  const grades=[];
  for(const [code,name,mfd,variant=''] of disciplines){
    grades.push(grade(code,name,'MT1',5,variant),grade(code,name,'MT2',6,variant),grade(code,name,'MT3',7,variant),grade(code,name,'MFD',mfd,variant));
  }
  // A nota oficial do Conselho substitui a MFD no certificado, sem a apagar do histórico.
  grades.push(grade('lingua_portuguesa','Língua Portuguesa','FINAL',11));
  // Uma disciplina sem MFD nem FINAL não pode receber nota fabricada a partir das MT.
  grades.push(grade('disciplina_sem_mfd','Disciplina sem MFD','MT1',5),grade('disciplina_sem_mfd','Disciplina sem MFD','MT2',5),grade('disciplina_sem_mfd','Disciplina sem MFD','MT3',5));
  const records=[{enrollment:enrollment('EJA1',{foreign_language:'frances'}),grades}];
  const original=async()=>({
    ciclo:['EJA1','EJA2'],idxAtual:1,npClasse:{EJA1:{},EJA2:{'Língua Portuguesa':18}},
    mFinais:{},mGeral:0,disciplinasPorClasse:{EJA1:[],EJA2:['Língua Portuguesa']},dd:['Língua Portuguesa']
  });
  const {window,handlers}=makeHistoryContext(records,{calcNotasCiclo:original});
  handlers['sge-login-ok']();
  const result=await window.calcNotasCiclo({id:'aluno-actual',nome:'Ana Paula Silva',processo:'009/2025',classe:'EJA2'});
  assert.equal(result.npClasse.EJA1['Língua Portuguesa'],11,'deve usar FINAL oficial arquivada, sem a recalcular a partir da MFD');
  assert.equal(result.npClasse.EJA1['Matemática'],14,'quando FINAL não existe, usa a MFD histórica original');
  assert.equal(result.npClasse.EJA1['Língua Francesa'],15,'a língua é determinada pela matrícula histórica');
  assert.equal(result.npClasse.EJA1['Língua Inglesa'],undefined);
  assert.equal(result.npClasse.EJA1['Disciplina sem MFD'],undefined,'sem MFD não se calcula uma nota histórica');
  assert.equal(result.npClasse.EJA1['Ed. Física'],undefined,'Educação Física não entra no certificado EJA');
  assert.equal(result.disciplinasPorClasse.EJA1.includes('Ed. Física'),false);
  assert.equal(result.dd.includes('Ed. Física'),false);
  assert.equal(result.dd.includes('Língua Francesa'),true);
  assert.equal(result.dd.includes('Língua Inglesa'),false);
});

test('integração de Termos consulta o histórico central e apresenta a MFD original',()=>{
  assert.match(appSource,/window\.AcademicHistory\.getTermData\(a\)/);
  assert.match(appSource,/n\._historicMFD\s*\?\?\s*null/);
  assert.match(appSource,/todosAlunos\s*=\s*\[\.\.\.\(await getAllAlunosAno\(\)\),\s*\.\.\.\(historicoCentral\.students\s*\|\|\s*\[\]\)\]/);
});


test('importação nunca copia o número de processo do ficheiro histórico',()=>{
  assert.doesNotMatch(historyUiSource,/processo:\s*row\.source_process_number/);
});


test('Certificado da 9.ª Classe preserva a língua realmente frequentada em cada ano',async()=>{
  const records=[
    {enrollment:enrollment('7',{id:'enr7',school_year:'2023/2024',foreign_language:'frances'}),grades:[
      grade('lingua_portuguesa','Língua Portuguesa','MT1',5),
      grade('lingua_portuguesa','Língua Portuguesa','MT2',6),
      grade('lingua_portuguesa','Língua Portuguesa','MT3',7),
      grade('lingua_portuguesa','Língua Portuguesa','MFD',15),
      grade('lingua_estrangeira','Língua Estrangeira','MFD',16,'frances'),
      grade('educacao_fisica','Ed. Física','MFD',14)
    ]},
    {enrollment:enrollment('8',{id:'enr8',school_year:'2024/2025',foreign_language:'ingles'}),grades:[
      grade('lingua_portuguesa','Língua Portuguesa','MFD',17),
      grade('lingua_estrangeira','Língua Estrangeira','MFD',18,'ingles'),
      grade('educacao_fisica','Ed. Física','MFD',16)
    ]}
  ];
  const original=async()=>({
    ciclo:['7','8','9'],idxAtual:2,npClasse:{'7':{},'8':{},'9':{'Língua Portuguesa':18}},
    mFinais:{},mGeral:0,disciplinasPorClasse:{'7':[],'8':[],'9':['Língua Portuguesa']},dd:['Língua Portuguesa']
  });
  const {window,handlers}=makeHistoryContext(records,{calcNotasCiclo:original});
  handlers['sge-login-ok']();
  const result=await window.calcNotasCiclo({id:'aluno-actual',nome:'Ana Paula Silva',processo:'009/2025',classe:'9'});
  assert.equal(result.npClasse['7']['Língua Portuguesa'],15,'usa a MFD histórica do 7.º ano, não recalcula MT1–MT3');
  assert.equal(result.npClasse['7']['Língua Francesa'],16);
  assert.equal(result.npClasse['7']['Língua Inglesa'],undefined);
  assert.equal(result.npClasse['8']['Língua Inglesa'],18);
  assert.equal(result.npClasse['8']['Língua Francesa'],undefined);
  assert.equal(result.npClasse['7']['Ed. Física'],14,'Educação Física continua aplicável no ciclo regular');
  assert.equal(result.npClasse['8']['Ed. Física'],16);
  assert.equal(result.dd.includes('Língua Francesa'),true);
  assert.equal(result.dd.includes('Língua Inglesa'),true);
  assert.equal(result.dd.includes('Ed. Física'),true);
});


// Rejeição em lote: a UI só oferece a acção quando há linhas pendentes,
// e envia todas numa única RPC transaccional protegida no servidor.
assert.match(historyUiSource, /id="ah-reject-all"/, 'A revisão deve apresentar Rejeitar todos.');
assert.match(historyUiSource, /review_academic_history_rows_bulk/, 'A rejeição em lote deve usar a RPC bulk.');
assert.match(historyUiSource, /action:'rejected'/, 'Cada decisão em lote deve marcar a linha como rejeitada.');
assert.match(historyUiSource, /Rejeitar definitivamente as /, 'A acção em lote deve pedir confirmação explícita.');
assert.match(historyUiSource,/replace_academic_history_import_with_rows/,'Reimportar a mesma origem deve substituir os dados anteriores.');
assert.match(historyUiSource,/ah-generate-report/,'A interface deve disponibilizar o botão de relatório Excel.');
assert.match(historyUiSource,/Gerar relatório Excel/,'O relatório deve ser gerado a pedido após a importação.');
assert.match(historyUiSource,/match_status==='committed'/,'O relatório só deve contar como copiados os registos efectivamente gravados.');
assert.match(historyUiSource,/Ignorado automaticamente: aluno não encontrado na lista actual do sistema/,'Os alunos ausentes devem ficar identificados para o relatório.');
assert.match(historyUiSource,/localeCompare\(b\.name,'pt-PT'/,'A lista de alunos não encontrados deve ser ordenada alfabeticamente.');
assert.match(historyUiSource,/byToken=new Map/,'A revisão deve usar índice invertido de nomes para acelerar a pesquisa.');
const replaceMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261214190000_academic_history_replace_import.sql'),'utf8');
assert.match(replaceMigration,/delete from public\.academic_history_grades/i,'A reimportação deve remover as classificações da origem antiga.');
assert.match(replaceMigration,/delete from public\.academic_history_enrollments/i,'A reimportação deve substituir as matrículas da origem antiga.');
assert.match(replaceMigration,/pg_advisory_xact_lock/,'A substituição concorrente da mesma turma deve ser serializada.');



test('consulta anual usa matrículas centrais, preserva MFD e FINAL e não depende das tabelas operacionais',async()=>{
  const tables={
    academic_history_enrollments:[
      {id:'E1',academic_student_id:'A1',curriculum_id:'C1',school_year:'2024/2025',class_code:'7',group_name:'A',order_number:'12',order_number_source:'fixed_column_B',shift:'Manhã',learning_path:'regular',foreign_language:'frances',attempt_number:1,final_status:'aprovado'},
      {id:'E2',academic_student_id:'A1',curriculum_id:'C1',school_year:'2025/2026',class_code:'8',group_name:'A',order_number:'8',shift:'Manhã',learning_path:'regular',foreign_language:'ingles',attempt_number:1,final_status:'aprovado'}
    ],
    academic_history_students:[{id:'A1',process_number:'009/2025',full_name:'Ana Paula Silva',birth_date:'2010-05-10',sex:'F'}],
    academic_history_curricula:[{id:'C1',curriculum_key:'regular-7-v1',curriculum_name:'Ensino Geral',learning_path:'regular',class_code:'7'}],
    academic_history_grades:[
      {id:'G1',enrollment_id:'E1',discipline_code:'lingua_portuguesa',discipline_name:'Língua Portuguesa',grade_type:'MFD',grade_value:16,discipline_variant:''},
      {id:'G2',enrollment_id:'E1',discipline_code:'lingua_portuguesa',discipline_name:'Língua Portuguesa',grade_type:'FINAL',grade_value:10,discipline_variant:''},
      {id:'G3',enrollment_id:'E2',discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MFD',grade_value:15,discipline_variant:''}
    ]
  };
  const client={from(table){
    let filters=[],orderBy='id';
    const query={
      select(){return query;},
      order(column){orderBy=column;return query;},
      eq(column,value){filters.push(row=>String(row[column])===String(value));return query;},
      in(column,values){filters.push(row=>values.map(String).includes(String(row[column])));return query;},
      range(from,to){
        let rows=(tables[table]||[]).filter(row=>filters.every(fn=>fn(row)));
        rows=rows.slice().sort((a,b)=>String(a[orderBy]||'').localeCompare(String(b[orderBy]||'')));
        return Promise.resolve({data:rows.slice(from,to+1),error:null});
      }
    };
    return query;
  }};
  const handlers={},pane={dataset:{},innerHTML:''};
  const window={currentUser:{role:'admin'},AcademicHistoryMatching:matching,_SB:{_client:client},
    addEventListener:(name,fn)=>{handlers[name]=fn;}};
  const document={getElementById:id=>id==='tab-historicoescolar'?pane:null,
    addEventListener:(name,fn)=>{handlers['document:'+name]=fn;}};
  const context={window,document,console,setTimeout:()=>0,clearTimeout:()=>{},Uint8Array,crypto:globalThis.crypto};
  vm.runInNewContext(historySource,context,{filename:'academic-history.js'});
  const years=await window.AcademicHistory.listSchoolYears();
  assert.equal(JSON.stringify(years),JSON.stringify([
    {year:'2025/2026',count:1},{year:'2024/2025',count:1}
  ]));
  const year=await window.AcademicHistory.getYearData('2024/2025');
  assert.equal(year.students.length,1);
  assert.equal(year.students[0].id,'academic-history:E1');
  assert.equal(year.students[0].nome,'Ana Paula Silva');
  assert.equal(year.students[0]._academicStudentId,'A1');
  const note=year.notes.find(n=>n.disciplina==='Língua Portuguesa');
  assert.equal(note._historicMFD,16);
  assert.equal(note._historicFinal,10);
  const all=await window.AcademicHistory.getStudentHistoryByAcademicId('A1');
  assert.equal(all.students.length,2,'o Termo de um ano anterior consegue recuperar o percurso completo da identidade');
  assert.equal(all.notes.length,2);
});


test('Certificado usa FINAL arquivada sem consultar novamente o Conselho do ano histórico',async()=>{
  const records=[{enrollment:enrollment('7',{school_year:'2024/2025'}),grades:[
    grade('lingua_portuguesa','Língua Portuguesa','MFD',16),
    grade('lingua_portuguesa','Língua Portuguesa','FINAL',10)
  ]}];
  const calls=[];
  const original=async()=>({
    ciclo:['7','8','9'],idxAtual:2,
    npClasse:{'7':{},'8':{},'9':{}},
    disciplinasPorClasse:{'7':[],'8':[],'9':[]},
    dd:[],mFinais:{},mGeral:null
  });
  const {window,handlers}=makeHistoryContext(records,{
    calcNotasCiclo:original,
    _sgeExigirDecisoesConselhoActualizadas:async year=>calls.push(year)
  });
  handlers['sge-login-ok']();
  const result=await window.calcNotasCiclo({id:'aluno-actual',nome:'Ana Paula Silva',classe:'9'});
  assert.equal(result.npClasse['7']['Língua Portuguesa'],10);
  assert.deepEqual(calls,[],'a FINAL arquivada já contém a decisão oficial do Conselho');
});

test('consulta de anos anteriores usa exclusivamente o Histórico Escolar central',()=>{
  const start=appSource.indexOf('async function abrirConsultaAnos(');
  const end=appSource.indexOf('\nasync function abrirAnoDetalhe(',start);
  assert.notEqual(start,-1);
  assert.notEqual(end,-1);
  const listSource=appSource.slice(start,end);
  assert.match(listSource,/AcademicHistory\.listSchoolYears/);
  assert.doesNotMatch(listSource,/getAllAlunosAno|dbAll\(['"]alunos/);
  const detailStart=appSource.indexOf('async function abrirAnoDetalhe(');
  const detailEnd=appSource.indexOf('\nasync function imprimirTermoUnicoAnoAnt(',detailStart);
  const detailSource=appSource.slice(detailStart,detailEnd);
  assert.match(detailSource,/AcademicHistory\.getYearData/);
  assert.doesNotMatch(detailSource,/getAllAlunosAno|getAllNotasAno/);
  const termStart=appSource.indexOf('async function imprimirTermoUnicoAnoAnt(');
  const termEnd=appSource.indexOf('\nasync function imprimirTermoAnoAnt(',termStart);
  const termSource=appSource.slice(termStart,termEnd);
  assert.match(termSource,/getStudentHistoryByAcademicId/);
});


test('cálculo do Certificado recebe o estado final consolidado do próprio ano',async()=>{
  const records=[
    {enrollment:enrollment('7',{id:'E7',school_year:'2023/2024'}),grades:[
      grade('lingua_portuguesa','Língua Portuguesa','MFD',12),
      grade('lingua_portuguesa','Língua Portuguesa','FINAL',12)
    ]},
    {enrollment:enrollment('9',{id:'E9',school_year:'2026/2027',final_status:'reprovado'}),grades:[]}
  ];
  const original=async()=>({
    ciclo:['7','8','9'],idxAtual:2,
    npClasse:{'7':{},'8':{},'9':{}},
    disciplinasPorClasse:{'7':[],'8':[],'9':[]},
    dd:[],mFinais:{},mGeral:null
  });
  const {window,handlers}=makeHistoryContext(records,{calcNotasCiclo:original});
  handlers['sge-login-ok']();
  const result=await window.calcNotasCiclo({id:'aluno-actual',nome:'Aluno Teste',classe:'9',anoLectivo:'2026/2027'});
  assert.equal(result._academicHistoryCurrentStatusPresent,true);
  assert.equal(result._academicHistoryCurrentStatus,'reprovado');
});

test('relatório Excel identifica alunos com classes históricas em falta',()=>{
  assert.match(historyUiSource,/buildIncompleteHistoryReportRows/);
  assert.match(historyUiSource,/loaded\.complete!==true/,'não deve classificar lacunas com base numa lista local ou parcial');
  assert.match(historyUiSource,/academic_history_student_links/,'deve usar as associações oficiais entre aluno actual e identidade histórica');
  assert.match(historyUiSource,/academic_history_enrollments/,'deve verificar a existência da matrícula de cada classe esperada');
  assert.match(historyUiSource,/academic_history_grades/,'deve distinguir matrícula sem classificações');
  assert.match(historyUiSource,/expectedByClass=\{\s*'8':\['7'\],'9':\['7','8'\],'EJA2':\['EJA1'\]\}/);
  assert.match(historyUiSource,/Históricos Incompletos/,'o XLSX deve conter uma aba exclusiva para os alunos com lacunas');
  assert.match(historyUiSource,/Classes com lacunas/);
  assert.match(historyUiSource,/Sem associação a identidade histórica/);
  assert.match(historyUiSource,/Matrícula existente sem classificações registadas/);
});


test('reimportação substitui todas as importações da chave exacta e preserva identidades centrais',()=>{
  const replaceAllMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215162000_academic_history_replace_all_imports_and_report_statuses.sql'),'utf8');
  assert.match(replaceAllMigration,/pg_advisory_xact_lock/);
  assert.match(replaceAllMigration,/coalesce\(i\.source_group,''\)=coalesce\(v_group,''\)/);
  assert.match(replaceAllMigration,/coalesce\(i\.source_shift,''\)=coalesce\(v_shift,''\)/);
  assert.match(replaceAllMigration,/delete from public\.academic_history_grades/i);
  assert.match(replaceAllMigration,/delete from public\.academic_history_enrollments/i);
  assert.match(replaceAllMigration,/delete from public\.academic_history_import_rows/i);
  assert.match(replaceAllMigration,/delete from public\.academic_history_imports/i);
  assert.match(replaceAllMigration,/replaced_import_ids/);
  assert.doesNotMatch(replaceAllMigration,/delete from public\.academic_history_students/i);
  assert.doesNotMatch(replaceAllMigration,/delete from public\.academic_history_student_links/i);
  assert.match(replaceAllMigration,/grant execute on function public\.replace_academic_history_import_with_rows/);
});


test('auditoria aceita a acção explícita de substituição integral',()=>{
  const auditMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215163000_academic_history_audit_replaced_action.sql'),'utf8');
  assert.match(auditMigration,/drop constraint if exists academic_history_audit_log_action_check/i);
  assert.match(auditMigration,/'replaced'/i);
  assert.match(auditMigration,/add constraint academic_history_audit_log_action_check/i);
});


test('rejeitados e duplicados saem das tabelas operacionais, ficam arquivados e continuam no relatório',()=>{
  const archiveMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215174500_academic_history_archive_rejected_duplicates.sql'),'utf8');
  assert.match(archiveMigration,/create table if not exists public\.academic_history_import_row_archive/i);
  assert.match(archiveMigration,/enable row level security/i);
  assert.match(archiveMigration,/private\.archive_academic_history_import_exceptions/i);
  assert.match(archiveMigration,/on conflict \(source_import_row_id\) do nothing/i);
  assert.match(archiveMigration,/delete from public\.academic_history_import_rows/i);
  assert.match(archiveMigration,/match_status in \('rejected','duplicate'\)/i);
  assert.match(archiveMigration,/perform private\.archive_academic_history_import_exceptions\(p_import_id\)/i);
  assert.match(archiveMigration,/create trigger academic_history_rotate_archive_batch/i);
  assert.match(archiveMigration,/create or replace function public\.get_academic_history_import_report/i);
  assert.match(archiveMigration,/from public\.academic_history_import_row_archive/i);
  assert.match(archiveMigration,/'fileName',r\.file_name/i);
  assert.match(archiveMigration,/'importId',r\.source_import_id/i);
  assert.match(historyUiSource,/importId:row\.importId\|\|item\.sourceImportId\|\|item\.id/);
});

test('relatório de importações combina arquivo permanente e situações de transição sem propagar estados antigos',()=>{
  const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215180000_academic_history_archive_report_transition_statuses.sql'),'utf8');
  assert.match(migration,/with versions as/i);
  assert.match(migration,/all_rows as/i);
  assert.match(migration,/row_stats as/i);
  assert.match(migration,/status_stats as/i);
  assert.match(migration,/enrollment_stats as/i);
  assert.match(migration,/'blocked'/);
  assert.match(migration,/'indeterminate'/);
  assert.match(migration,/v\.is_current/);
  assert.match(migration,/security invoker/i);
  assert.match(migration,/set search_path = public, private, pg_temp/i);
  assert.match(migration,/revoke all on function public\.get_academic_history_import_report\(\)/i);
  assert.match(migration,/grant execute on function public\.get_academic_history_import_report\(\) to authenticated/i);
  const archive=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215174500_academic_history_archive_rejected_duplicates.sql'),'utf8');
  assert.ok(archive.includes('academic_history_import_row_archive'));
});

test('relatório Excel reconcilia todos os estados e identifica cada linha não copiada',()=>{
  assert.match(historyUiSource,/statusCounts/);
  assert.match(historyUiSource,/exceptions/);
  assert.match(historyUiSource,/blocked/);
  assert.match(historyUiSource,/indeterminate/)
  assert.match(historyUiSource,/sourceRow/);
  assert.match(historyUiSource,/reportOtherStatus/);
  assert.match(historyUiSource,/Outros estados/);
  assert.match(historyUiSource,/A16:H/,'a tabela de ocorrências deve começar na linha correcta');
  const reportMigration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215162000_academic_history_replace_all_imports_and_report_statuses.sql'),'utf8');
  assert.match(reportMigration,/'statusCounts'/);
  assert.match(reportMigration,/'exceptions'/);
  assert.match(reportMigration,/source_row/);
  assert.match(reportMigration,/match_status is distinct from 'committed'/);
});

test('Termos encaminha também os registos históricos legados para o Histórico Escolar central',()=>{
  assert.match(appSource,/historyHeaderEdit=modoEdicao&&ci<idxClsAtual&&!!aHist/);
  assert.match(appSource,/const centralEdit=ci<idxClsAtual/);
  assert.match(appSource,/const editClass=centralEdit\?'ter-history-edit-inp':'ter-edit-inp'/);
});

test('Termos expõe a edição manual auditada de MTs e dos metadados da matrícula histórica',async()=>{
  const {window,calls}=makeHistoryContext([]);
  const payload={
    currentStudentId:'aluno-actual',
    enrollment:{class_code:'7',school_year:'2024/2025',group_name:'A',order_number:'2',shift:'Manhã',foreign_language:'frances'},
    grades:[{discipline_code:'lingua_estrangeira',discipline_name:'Língua Estrangeira',discipline_variant:'frances',mt1:12,mt2:14,mt3:16}],
    reason:'Correcção manual'
  };
  await window.AcademicHistory.saveManualTermData(payload);
  assert.equal(calls[0].name,'save_manual_academic_history_term');
  assert.equal(calls[0].args.p_current_student_id,'aluno-actual');
  assert.equal(calls[0].args.p_enrollment.school_year,'2024/2025');
  assert.equal(calls[0].args.p_grades[0].mt3,16);
  assert.match(appSource,/ter-history-meta/);
  assert.match(appSource,/ter-history-edit-inp/);
  assert.match(appSource,/saveManualTermData/);
});

test('RPC SQL grava MT1/MT2/MT3, recalcula MFD e mantém auditoria e proveniência manual',()=>{
  assert.match(manualTermMigration,/create or replace function private\.save_manual_academic_history_term_internal/i);
  assert.match(manualTermMigration,/create or replace function public\.save_manual_academic_history_term/i);
  assert.match(manualTermMigration,/security definer/i);
  assert.match(manualTermMigration,/security invoker/i);
  assert.match(manualTermMigration,/required_for_enrollment=true/i);
  assert.match(manualTermMigration,/round\(\(coalesce\(v_mt1,0\)\+coalesce\(v_mt2,0\)\+coalesce\(v_mt3,0\)\)\/3,0\)/i);
  assert.match(manualTermMigration,/academic_history_audit_log/i);
  assert.match(manualTermMigration,/grade_source=case when/i);
  assert.match(manualTermMigration,/record_source='manual'/i);
});

test('Notas MT editadas manualmente passam a prevalecer sobre FINAL antigo no certificado',async()=>{
  const grades=[
    {...grade('lingua_portuguesa','Língua Portuguesa','MT1',12),grade_source:'manual'},
    {...grade('lingua_portuguesa','Língua Portuguesa','MT2',15),grade_source:'manual'},
    {...grade('lingua_portuguesa','Língua Portuguesa','MT3',18),grade_source:'manual'},
    {...grade('lingua_portuguesa','Língua Portuguesa','MFD',15),grade_source:'manual'},
    grade('lingua_portuguesa','Língua Portuguesa','FINAL',8)
  ];
  const original=async()=>({
    ciclo:['EJA1','EJA2'],idxAtual:1,npClasse:{EJA1:{},EJA2:{}},
    mFinais:{},mGeral:0,disciplinasPorClasse:{EJA1:[],EJA2:[]},dd:[]
  });
  const {window,handlers}=makeHistoryContext([{enrollment:enrollment('EJA1'),grades}],{calcNotasCiclo:original,_sgeExigirDecisoesConselhoActualizadas:async()=>{throw new Error('Conselho indisponível');}});
  handlers['sge-login-ok']();
  const result=await window.calcNotasCiclo({id:'aluno-actual',nome:'Ana Paula Silva',processo:'009/2025',classe:'EJA2'});
  assert.equal(result.npClasse.EJA1['Língua Portuguesa'],15,'a MFD recalculada a partir das MT manuais prevalece sobre a FINAL anterior');
});

test('A consulta do histórico mostra apenas a variante linguística seleccionada',()=>{
  assert.match(historyUiSource,/const visibleGrades=grades\.filter/);
  assert.match(historyUiSource,/visibleGrades\.forEach\(g=>/);
  assert.doesNotMatch(historyUiSource,/const by=\{\};\s*grades\.forEach\(g=>/);
});

test('A variante linguística histórica evita duplicar notas importadas sem variante',async()=>{
  const records=[{
    enrollment:enrollment('7',{foreign_language:'frances'}),
    grades:[
      grade('lingua_estrangeira','Língua Estrangeira','MT1',4,''),
      grade('lingua_estrangeira','Língua Estrangeira','MT1',16,'frances'),
      grade('lingua_estrangeira','Língua Estrangeira','MFD',16,'frances')
    ]
  }];
  const {window}=makeHistoryContext(records);
  const result=await window.AcademicHistory.getTermData({id:'aluno-actual',nome:'Ana Paula Silva',classe:'8'});
  assert.equal(result.notes.length,1);
  assert.equal(result.notes[0].disciplina,'Língua Francesa');
  assert.equal(result.notes[0].mt1,16);
});


test('situação histórica usa Transita/Não Transita até ao 8.º e Apto/a/Não Apto/a na 9.ª e 2.º EJA',()=>{
  assert.match(appSource,/function _sgeHistoricStatusLabel\(status,classCode\)/);
  assert.match(appSource,/aprovado:'Apto\/a',reprovado:'Não Apto\/a'/);
  assert.match(appSource,/aprovado:'Transita',reprovado:'Não Transita'/);
  assert.doesNotMatch(appSource,/Aprovado\/a|Não Aprovado\/a/);
});


test('reimportação reutiliza a matrícula existente e substitui integralmente as classificações',()=>{
  const source=historyUiSource;
  const migration=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261230100000_academic_history_reimport_replace_existing_enrollment.sql'),'utf8');
  assert.match(source,/const canReplaceExisting=existingEnrollments\.length===1/);
  assert.match(source,/currentMatch\.decision==='auto_link'/);
  assert.match(migration,/v_existing_enrollment_count = 1/i);
  assert.match(migration,/v_enrollment_id := v_existing_enrollment\.id/i);
  assert.match(migration,/update public\.academic_history_enrollments/i);
  assert.match(migration,/delete from public\.academic_history_grades\s+where enrollment_id = v_enrollment_id/i);
  assert.match(migration,/for v_grade in/i,'as notas novas devem ser gravadas também quando a matrícula é reutilizada');
  assert.doesNotMatch(migration,/if not v_shift_update then\s+for v_grade in/i,'a inserção das novas notas não pode ser bloqueada para matrículas existentes');
  assert.match(migration,/v_existing_enrollment_count > 1/i,'múltiplas matrículas anteriores exigem revisão, não uma escolha arbitrária');
});
