const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const matching = require('../js/academic-history-matching.js');

const historySource = fs.readFileSync(path.join(__dirname,'../js/academic-history.js'),'utf8');
const appSource = fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8');
const historyUiSource = historySource;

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
  assert.equal(result.students.length,1);
  assert.equal(result.students[0].anoLectivo,'2023/2024','deve escolher a tentativa aprovada, não a repetência posterior reprovada');
  assert.equal(result.students[0].ordem,'12');
  assert.equal(result.students[0].processo,'009/2025','o processo vem do aluno actual, não do Excel histórico');
  const lp=result.notes.find(n=>n.disciplina==='Língua Portuguesa');
  assert.equal(lp.mt1,5);
  assert.equal(lp.mt2,5);
  assert.equal(lp.mt3,5);
  assert.equal(lp._historicMFD,16,'MFD importada tem prioridade e não é recalculada a partir de MT1–MT3');
  assert.equal(lp._historicFinal,10,'FINAL oficial permanece separado da MFD original');
  const math=result.notes.find(n=>n.disciplina==='Matemática');
  assert.equal(math._historicMFD,null,'MFD em falta permanece vazia; não se calcula nem se converte em zero');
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

