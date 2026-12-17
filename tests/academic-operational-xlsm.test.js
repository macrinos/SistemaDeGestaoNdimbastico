const test=require('node:test');
const assert=require('node:assert/strict');
const parser=require('../js/academic-operational-xlsm.js');
const matching=require('../js/academic-history-matching.js');

const encode=({r,c})=>{
 let n=c+1,s='';while(n){const x=(n-1)%26;s=String.fromCharCode(65+x)+s;n=Math.floor((n-1)/26);}return s+(r+1);
};
function makeWorkbook(sheets){
 return {
  SheetNames:Object.keys(sheets),
  Sheets:sheets
 };
}
test('detecta ano, classe, turma e turno a partir do nome do livro',()=>{
 const m=parser.inferMetadata('9ª Classe A - Tarde 2025 a 2026.xlsm');
 assert.deepEqual(m,{source_class_code:'9',source_school_year:'2025/2026',source_group:'A',source_shift:'Tarde'});
 assert.equal(parser.FORMULA_PROFILES['2024/2025']['7'],'AY2425_REG7');
});
test('extrai lista nominal com idade, género, processo e data de nascimento',()=>{
 const sheet={
  C15:{v:'N.º'},D15:{v:'Nome completo'},E15:{v:'Nº Processo'},F15:{v:'Idade'},G15:{v:'Sexo'},H15:{v:'Data de nascimento'},
  C16:{v:1},D16:{v:'Ana Paula Silva'},E16:{v:'001/2025'},F16:{v:15},G16:{v:'Feminino'},H16:{v:38500}
 };
 const rows=parser.extractRosterSheet('Dados Pessoais',sheet,{source_class_code:'8'});
 assert.equal(rows.length,1);
 assert.equal(rows[0].source_full_name,'Ana Paula Silva');
 assert.equal(rows[0].source_order_number,'1');
 assert.equal(rows[0].source_process_number,'001/2025');
 assert.equal(rows[0].source_age,15);
 assert.equal(rows[0].source_sex,'F');
 assert.match(rows[0].source_birth_date,/^2005-/);
});
test('extrai componentes e fórmula de uma Mini-Pauta central',()=>{
 const sheet={
  D2:{v:'Nome do aluno'},E2:{v:'Matemática'},F2:{v:'Matemática'},G2:{v:'Matemática'},
  E3:{v:'MAC1'},F3:{v:'NPT1'},G3:{v:'MT1'},
  D5:{v:'Ana Paula Silva'},E5:{v:6},F5:{v:8},G5:{v:7,f:'AVERAGE(E5,F5)'}
 };
 const rows=parser.extractGradeRows('Mini-Pautas',sheet,{source_class_code:'7'},'central');
 assert.equal(rows.length,1);
 assert.deepEqual(rows[0].grades.map(g=>g.grade_type),['MAC1','NPT1','MT1']);
 assert.equal(rows[0].grades[2].raw_formula,'AVERAGE(E5,F5)');
});
test('propõe reconciliação apenas quando a fórmula suporta o valor oficial',()=>{
 const mini=[
  {discipline_code:'matematica',discipline_variant:'',grade_type:'MAC1',grade_value:6,source_cell:'E5'},
  {discipline_code:'matematica',discipline_variant:'',grade_type:'NPT1',grade_value:8,source_cell:'F5'},
  {discipline_code:'matematica',discipline_variant:'',grade_type:'MT1',grade_value:7,raw_formula:'AVERAGE(E5,F5)',source_cell:'G5'}
 ];
 const official={grades:[{discipline_code:'matematica',discipline_variant:'',grade_type:'MT1',grade_value:10}]};
 const result=parser.reconcileStudentGrades(mini,official,'AY2425_REG7');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.deepEqual(result.results[0].corrections.map(x=>x.proposed_value),[10,10]);
 assert.equal(result.summary.proposals,1);
});
test('não inventa correcções quando a fórmula não é suportada',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MAC1',grade_value:6,source_cell:'E5'},
  {discipline_code:'matematica',grade_type:'NPT1',grade_value:8,source_cell:'F5'},
  {discipline_code:'matematica',grade_type:'MT1',grade_value:7,raw_formula:'IF(E5>F5,E5,F5)',source_cell:'G5'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'matematica',grade_type:'MT1',grade_value:10}]},'AY2425_REG7');
 assert.equal(result.results[0].status,'review_required_formula');
 assert.equal(result.results[0].corrections.length,0);
});
test('associa apenas nomes exactos únicos; semelhantes ficam para revisão e ausentes são novos',()=>{
 global.window={AcademicHistoryMatching:matching};
 try{
  const rows=[
   {source_full_name:'Ana Paula Silva'},
   {source_full_name:'Ana Paula Silveira'},
   {source_full_name:'João Pedro Costa'}
  ];
  const result=parser.matchStudents(rows,[
   {id:'a1',name:'Ana Paula Silva'},
   {id:'a2',name:'Ana Paula Silva'}
  ],[]);
  assert.equal(result[0].match_status,'manual_review','homónimos exactos exigem decisão humana');
  assert.equal(result[1].match_status,'manual_review','semelhança não pode gerar associação automática');
  assert.equal(result[2].match_status,'new_student');
 }finally{delete global.window;}
});
test('parseWorkbookBuffer é somente leitura e devolve reconciliação e diagnóstico',()=>{
 const roster={
  C15:{v:'N.º'},D15:{v:'Nome completo'},E15:{v:'Nº Processo'},F15:{v:'Idade'},G15:{v:'Sexo'},
  C16:{v:1},D16:{v:'Ana Paula Silva'},E16:{v:'001/2025'},F16:{v:15},G16:{v:'F'}
 };
 const mini={
  D2:{v:'Nome do aluno'},E2:{v:'Matemática'},F2:{v:'Matemática'},G2:{v:'Matemática'},
  E3:{v:'MAC1'},F3:{v:'NPT1'},G3:{v:'MT1'},
  D5:{v:'Ana Paula Silva'},E5:{v:6},F5:{v:8},G5:{v:7,f:'AVERAGE(E5,F5)'}
 };
 const workbook=makeWorkbook({'Lista dos alunos':roster,'Mini-Pautas':mini,'Pauta Final':{}});
 const XLSX={read:()=>workbook};
 global.window={
  XLSX,AcademicHistoryMatching:matching,
  AcademicHistoryXLSM:{parseWorkbookBuffer:()=>({rows:[{
   source_full_name:'Ana Paula Silva',source_name_normalized:'ANA PAULA SILVA',source_order_number:'001',
   source_sheet:'Pauta Final',source_row:16,raw_student_data:{final_status:'aprovado',foreign_language:'',grades:[
    {discipline_code:'matematica',discipline_name:'Matemática',discipline_variant:'',grade_type:'MT1',grade_value:10,raw_formula:'',source_cell:'E16'}
   ]}
  }]})}
 };
 try{
  const result=parser.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm',{
   XLSX,matchStudents:true,currentStudents:[{id:'stu-1',name:'Ana Paula Silva'}]
  });
  assert.equal(result.read_only,true);
  assert.equal(result.ready_for_operational_write,false);
  assert.equal(result.students.length,1);
  assert.equal(result.students[0].match_status,'auto_matched');
  assert.equal(result.students[0].reconciliation.results[0].status,'reconciled_proposal');
  assert.equal(result.students[0].reconciliation.results[0].official_value,10);
  assert.equal(result.diagnostics.mini_grade_cells,3);
 }finally{delete global.window;}
});
