const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const XLSX = require('xlsx');

const source = fs.readFileSync(path.join(__dirname,'../js/academic-history.js'),'utf8');
const window = {
  S:{ano:'2026/2027'},
  currentUser:{role:'admin'},
  addEventListener(){},
  AcademicHistoryMatching:{
    normalizeStudentName:value=>String(value||'').toLowerCase(),
    unwrapCurrentStudentRecord:record=>record
  }
};
const document = {
  addEventListener(){},
  getElementById(){return null;}
};
const context = {
  window,document,navigator:{onLine:false},console,
  setTimeout(){return 0;},clearTimeout(){},
  Uint8Array,crypto:globalThis.crypto
};
vm.runInNewContext(source,context,{filename:'academic-history.js'});
const {buildIncompleteHistoryRows,chooseLatestIncompleteEnrollment}=window.AcademicHistory;

const students = [
  {id:'s-complete',nome:'Aluno Completo',classe:'8',foreign_language:'frances'},
  {id:'s-no-link',nome:'Sem Associação',classe:'8'},
  {id:'s-no-enrollment',nome:'Sem Matrícula',classe:'8'},
  {id:'s-no-grades',nome:'Sem Classificações',classe:'8'},
  {id:'s-partial',nome:'Histórico Parcial',classe:'8',foreign_language:'frances'},
  {id:'s-repeat',nome:'Aluno Repetente',classe:'8',foreign_language:'frances'},
  {id:'s-variant',nome:'Variante Divergente',classe:'8',foreign_language:'frances'}
];
const links = [
  {current_student_id:'s-complete',academic_student_id:'h-complete'},
  {current_student_id:'s-no-enrollment',academic_student_id:'h-no-enrollment'},
  {current_student_id:'s-no-grades',academic_student_id:'h-no-grades'},
  {current_student_id:'s-partial',academic_student_id:'h-partial'},
  {current_student_id:'s-repeat',academic_student_id:'h-repeat'},
  {current_student_id:'s-variant',academic_student_id:'h-variant'}
];
const enrollments = [
  {id:'e-complete',academic_student_id:'h-complete',curriculum_id:'c7',class_code:'7',school_year:'2024/2025',attempt_number:1,foreign_language:'frances'},
  {id:'e-no-grades',academic_student_id:'h-no-grades',curriculum_id:'c7',class_code:'7',school_year:'2024/2025',attempt_number:1,foreign_language:'frances'},
  {id:'e-partial',academic_student_id:'h-partial',curriculum_id:'c7',class_code:'7',school_year:'2024/2025',attempt_number:1,foreign_language:'frances'},
  {id:'e-repeat-old',academic_student_id:'h-repeat',curriculum_id:'c7',class_code:'7',school_year:'2023/2024',attempt_number:1,foreign_language:'frances'},
  {id:'e-repeat-new',academic_student_id:'h-repeat',curriculum_id:'c7',class_code:'7',school_year:'2024/2025',attempt_number:2,foreign_language:'frances'},
  {id:'e-variant',academic_student_id:'h-variant',curriculum_id:'c7',class_code:'7',school_year:'2024/2025',attempt_number:1,foreign_language:'frances'}
];
const curricula = [{
  id:'c7',curriculum_key:'regular-7-v1',curriculum_name:'7.ª Classe',
  class_code:'7',learning_path:'regular',is_active:true
}];
const curriculumDisciplines = [
  {curriculum_id:'c7',discipline_code:'lingua_portuguesa',discipline_name:'Língua Portuguesa',required_for_enrollment:true,is_foreign_language_slot:false},
  {curriculum_id:'c7',discipline_code:'lingua_estrangeira',discipline_name:'Língua Estrangeira',required_for_enrollment:true,is_foreign_language_slot:true},
  {curriculum_id:'c7',discipline_code:'matematica',discipline_name:'Matemática',required_for_enrollment:true,is_foreign_language_slot:false}
];
function grades(enrollmentId,language='frances',omit=[]){
  return [
    {enrollment_id:enrollmentId,discipline_code:'lingua_portuguesa',discipline_variant:'',grade_type:'MFD',grade_value:12,is_applicable:true},
    {enrollment_id:enrollmentId,discipline_code:'lingua_estrangeira',discipline_variant:language,grade_type:'MFD',grade_value:13,is_applicable:true},
    {enrollment_id:enrollmentId,discipline_code:'matematica',discipline_variant:'',grade_type:'MFD',grade_value:14,is_applicable:true}
  ].filter(row=>!omit.includes(row.discipline_code));
}
const gradeRows = [
  ...grades('e-complete'),
  ...grades('e-partial','frances',['matematica']),
  ...grades('e-repeat-old'),
  ...grades('e-repeat-new','frances',['matematica']),
  ...grades('e-variant','ingles')
];
function build(overrides={}){
  return buildIncompleteHistoryRows({
    students,links,enrollments,curricula,curriculumDisciplines,grades:gradeRows,
    ...overrides
  });
}

test('classifica aluno com todas as disciplinas e variante linguística correctas como completo',()=>{
  const rows=build();
  assert.equal(rows.some(row=>row.name==='Aluno Completo'),false);
});
test('detecta aluno sem associação à identidade histórica',()=>{
  const row=build().find(item=>item.name==='Sem Associação');
  assert.ok(row);
  assert.match(row.details,/Sem associação a identidade histórica/);
  assert.match(row.missingDisciplines,/Matemática/);
});
test('detecta aluno associado mas sem matrícula histórica',()=>{
  const row=build().find(item=>item.name==='Sem Matrícula');
  assert.ok(row);
  assert.match(row.details,/Sem matrícula histórica registada/);
});
test('detecta matrícula sem qualquer classificação',()=>{
  const row=build().find(item=>item.name==='Sem Classificações');
  assert.ok(row);
  assert.match(row.details,/Matrícula existente sem classificações registadas/);
});
test('detecta classificação parcial por disciplina',()=>{
  const row=build().find(item=>item.name==='Histórico Parcial');
  assert.ok(row);
  assert.match(row.missingDisciplines,/Matemática/);
  assert.doesNotMatch(row.missingDisciplines,/Língua Portuguesa/);
});
test('a variante francesa não é satisfeita por classificações de Inglês',()=>{
  const row=build().find(item=>item.name==='Variante Divergente');
  assert.ok(row);
  assert.match(row.missingDisciplines,/Língua Estrangeira \(Francês\)/);
});
test('selecciona a matrícula mais recente, não uma tentativa antiga completa',()=>{
  const selected=chooseLatestIncompleteEnrollment(enrollments.filter(item=>item.academic_student_id==='h-repeat'));
  assert.equal(selected.id,'e-repeat-new');
  const row=build().find(item=>item.name==='Aluno Repetente');
  assert.match(row.missingDisciplines,/Matemática/);
});
test('ignora disciplinas curriculares não obrigatórias',()=>{
  const rows=build({curriculumDisciplines:[
    ...curriculumDisciplines,
    {curriculum_id:'c7',discipline_code:'optativa',discipline_name:'Optativa',required_for_enrollment:false,is_foreign_language_slot:false}
  ]});
  assert.equal(rows.some(row=>row.name==='Aluno Completo'),false);
});


test('gera XLSX real e inspecciona directamente a folha Históricos Incompletos',()=>{
  const rows=build();
  const worksheet=window.AcademicHistory.buildIncompleteHistoryWorksheet(rows,'2026/2027',XLSX);
  const workbook=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,worksheet,'Históricos Incompletos');
  const bytes=XLSX.write(workbook,{type:'buffer',bookType:'xlsx',compression:true});
  const reopened=XLSX.read(bytes,{type:'buffer'});
  assert.deepEqual(reopened.SheetNames,['Históricos Incompletos']);
  const sheet=reopened.Sheets['Históricos Incompletos'];
  const data=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''});
  assert.deepEqual(data[3],[
    'N.º de processo','Nome do aluno','Classe actual','Turma actual',
    'Classes históricas esperadas','Classes com lacunas','Disciplinas em falta','Detalhe das lacunas'
  ]);
  assert.equal(data.length,10);
  assert.ok(data.some(row=>row[1]==='Histórico Parcial'&&String(row[6]).includes('Matemática')));
  assert.ok(data.some(row=>row[1]==='Variante Divergente'&&String(row[6]).includes('Francês')));
  assert.equal(sheet['!autofilter'].ref,'A4:H10');
  assert.equal(sheet['!merges'][0].e.c,7);
});


test('resolve o ano curricular histórico esperado para cada progressão',()=>{
  assert.equal(window.AcademicHistory.expectedHistoricalSchoolYear('8','7','2026/2027'),'2025/2026');
  assert.equal(window.AcademicHistory.expectedHistoricalSchoolYear('9','7','2026/2027'),'2024/2025');
  assert.equal(window.AcademicHistory.expectedHistoricalSchoolYear('9','8','2026/2027'),'2025/2026');
  assert.equal(window.AcademicHistory.expectedHistoricalSchoolYear('EJA2','EJA1','2026/2027'),'2025/2026');
});
test('selecciona a versão curricular válida no ano histórico esperado, não a actual',()=>{
  const result=build({
    students:[{id:'s-no-link',nome:'Sem Associação',classe:'8'}],
    links:[],enrollments:[],
    curricula:[
      {id:'c7-old',class_code:'7',learning_path:'regular',is_active:false,valid_from_school_year:'2023/2024',valid_to_school_year:'2024/2025'},
      {id:'c7-target',class_code:'7',learning_path:'regular',is_active:false,valid_from_school_year:'2025/2026',valid_to_school_year:'2025/2026'}
    ],
    curriculumDisciplines:[
      {curriculum_id:'c7-target',discipline_code:'matematica',discipline_name:'Matemática',required_for_enrollment:true,is_foreign_language_slot:false}
    ],
    grades:[]
  });
  assert.match(result[0].missingDisciplines,/Matemática/);
});


test('agrega os resultados do relatório por ano, classe, turma e turno sem perder totais',()=>{
  const groups=window.AcademicHistory.buildImportReportGroups([
    {id:'i1',year:'2024/2025',classCode:'7',group:'A',shift:'Manhã',total:20,copied:18,
     missing:[{name:'Aluno X'}],blocked:[{name:'Aluno Y'}],indeterminate:[]},
    {id:'i2',year:'2024/2025',classCode:'7',group:'A',shift:'Manhã',total:10,copied:9,
     missing:[{name:'Aluno Z'}],blocked:[],indeterminate:[{name:'Aluno W'}]},
    {id:'i3',year:'2024/2025',classCode:'7',group:'B',shift:'Manhã',total:12,copied:12,
     missing:[],blocked:[],indeterminate:[]}
  ]);
  assert.equal(groups.size,2);
  const group=groups.get('2024/2025|7|A|Manhã');
  assert.equal(group.total,30);
  assert.equal(group.copied,27);
  assert.deepEqual(Array.from(group.missing,item=>item.name),['Aluno X','Aluno Z']);
  assert.equal(group.blocked.length,1);
  assert.equal(group.indeterminate.length,1);
});

test('relatório de importação usa uma única RPC agregada e não descarrega linhas em paralelo',()=>{
  assert.match(source,/rpc\('get_academic_history_import_report'\)/);
  assert.doesNotMatch(source,/Promise\.all\(\[\.\.\.new Set\(ids\)\]\.map\(id=>getImport\(id\)\)\)/);
  assert.match(source,/function buildImportReportGroups\(imports\)/);
});
