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
test('não confunde matrícula da coluna B com número de processo na lista nominal',()=>{
 const sheet={
  A15:{v:'N.º'},B15:{v:'Matrícula'},C15:{v:'Nome do Aluno'},D15:{v:'Idade'},E15:{v:'Sexo'},
  A16:{v:1},B16:{v:'MAT-2025-001'},C16:{v:'Ana Paula Silva'},D16:{v:15},E16:{v:'F'}
 };
 const rows=parser.extractRosterSheet('Lista dos alunos',sheet,{source_class_code:'8'});
 assert.equal(rows.length,1);
 assert.equal(rows[0].source_order_number,'1');
 assert.equal(rows[0].source_enrollment_number,'MAT-2025-001');
 assert.equal(rows[0].source_process_number,'');
});
test('extrai componentes e fórmula de uma Mini-Pauta central',()=>{
 const sheet={
  D2:{v:'Nome do aluno'},E2:{v:'Matemática'},F2:{v:'Matemática'},G2:{v:'Matemática'},
  E3:{v:'MAC1'},F3:{v:'NPT1'},G3:{v:'MT1'},
  C5:{v:1},D5:{v:'Ana Paula Silva'},E5:{v:6},F5:{v:8},G5:{v:7,f:'AVERAGE(E5,F5)'}
 };
 const rows=parser.extractGradeRows('Mini-Pautas',sheet,{source_class_code:'7'},'central');
 assert.equal(rows.length,1);
 assert.equal(rows[0].source_order_number,'1');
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
   {source_full_name:'Ana Paula Silva',source_class_code:'7',source_school_year:'2025/2026'},
   {source_full_name:'Ana Paula Silveira',source_class_code:'7',source_school_year:'2025/2026'},
   {source_full_name:'João Pedro Costa',source_class_code:'7',source_school_year:'2025/2026'}
  ];
  const result=parser.matchStudents(rows,[
   {id:'a1',name:'Ana Paula Silva',class_code:'7',school_year:'2024/2025'},
   {id:'a2',name:'Ana Paula Silva',class_code:'7',school_year:'2024/2025'}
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
   XLSX,matchStudents:true,currentStudents:[{id:'stu-1',name:'Ana Paula Silva',class_code:'7',school_year:'2024/2025'}]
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

test('reconhece componentes com subscritos Unicode e MF de Mini-Pauta como MFD',()=>{
 assert.equal(parser.classifyGradeType('MAC₁'),'MAC1');
 assert.equal(parser.classifyGradeType('NPT₂'),'NPT2');
 assert.equal(parser.classifyGradeType('MT₃'),'MT3');
 const rows=parser.extractGradeRows('Língua Portuguesa',{
  D13:{v:'Nome do aluno'},E12:{v:'Língua Portuguesa'},E14:{v:'MAC₁'},F14:{v:'NPT₁'},G14:{v:'MT₁'},O13:{v:'MF'},
  D15:{v:'Ana Paula Silva'},E15:{v:8},F15:{v:10},G15:{v:9,f:'AVERAGE(E15,F15)'},O15:{v:9}
 },{source_class_code:'9'},'subject');
 assert.equal(rows[0].grades.find(g=>g.grade_type==='MAC1').grade_value,8);
 assert.equal(rows[0].grades.find(g=>g.grade_type==='MFD').grade_value,9);
});
test('9.ª e EJA2 usam o formato próprio da Pauta Final com MFD, NE, MF e REC',()=>{
 const roster={C15:{v:'N.º'},D15:{v:'Nome completo'},E15:{v:'Idade'},F15:{v:'Sexo'},H15:{v:'Nº do processo'},C16:{v:1},D16:{v:'Ana Paula Silva'},E16:{v:15},F16:{v:'F'},H16:{v:'001/2025'}};
 const final={C14:{v:'Nome completo'},D14:{v:'Língua Portuguesa'},D15:{v:'MFD'},E15:{v:'NE'},F15:{v:'MF'},G15:{v:'REC'},C16:{v:'Ana Paula Silva'},D16:{v:12},E16:{v:10},F16:{v:11},G16:{v:0},'!merges':[{s:{r:13,c:3},e:{r:13,c:6}}]};
 const mini={D13:{v:'Nome do aluno'},E12:{v:'Língua Portuguesa'},E14:{v:'MAC₁'},F14:{v:'NPT₁'},G14:{v:'MT₁'},H14:{v:'MAC₂'},I14:{v:'NPT₂'},J14:{v:'MT₂'},K14:{v:'MAC₃'},L14:{v:'MT₃'},O13:{v:'MF'},D15:{v:'Ana Paula Silva'},E15:{v:8},F15:{v:10},G15:{v:9,f:'AVERAGE(E15,F15)'},H15:{v:10},I15:{v:12},J15:{v:11,f:'AVERAGE(H15,I15)'},K15:{v:12},L15:{v:12},O15:{v:11}};
 const sheets={'Lista dos alunos':roster,'Pauta Final':final,'Língua Portuguesa':mini};
 const XLSX={read:()=>({SheetNames:Object.keys(sheets),Sheets:sheets})};
 global.window={XLSX,AcademicHistoryMatching:matching,AcademicHistoryXLSM:require('../js/academic-history-xlsm.js')};
 try{
  const result=parser.parseWorkbookBuffer(new ArrayBuffer(0),'9ª Classe A - Tarde 2025 a 2026.xlsm',{XLSX});
  assert.equal(result.final_rows.length,1);
  assert.equal(result.final_rows[0].grades.find(g=>g.grade_type==='MFD').grade_value,12);
  assert.equal(result.final_rows[0].grades.find(g=>g.grade_type==='NE').grade_value,10);
  assert.equal(result.students[0].mini_grades.some(g=>g.grade_type==='MT3'),true);
 }finally{delete global.window;}
});

test('usa os cabeçalhos de trimestre para distinguir MAC/NPT/MT repetidos',()=>{
 const sheet={
  D13:{v:'Nome do aluno'},E12:{v:'Língua Portuguesa'},E13:{v:'1º TRIMESTRE'},H13:{v:'2º TRIMESTRE'},K13:{v:'3º TRIMESTRE'},
  E14:{v:'MAC₁'},F14:{v:'NPT₁'},G14:{v:'MT₁'},H14:{v:'MAC₁'},I14:{v:'NPT₁'},J14:{v:'MT₁'},K14:{v:'MAC₁'},L14:{v:'NPT₁'},M14:{v:'MT₁'},
  D15:{v:'Ana Paula Silva'},E15:{v:6},F15:{v:8},G15:{v:7,f:'AVERAGE(E15,F15)'},H15:{v:8},I15:{v:10},J15:{v:9,f:'AVERAGE(H15,I15)'},K15:{v:10},L15:{v:12},M15:{v:11,f:'AVERAGE(K15,L15)'},
  '!merges':[{s:{r:12,c:4},e:{r:12,c:6}},{s:{r:12,c:7},e:{r:12,c:9}},{s:{r:12,c:10},e:{r:12,c:12}}]
 };
 const rows=parser.extractGradeRows('Língua Portuguesa',sheet,{source_class_code:'7'},'subject');
 assert.deepEqual(rows[0].grades.map(g=>g.grade_type),['MAC1','NPT1','MT1','MAC2','NPT2','MT2','MAC3','NPT3','MT3']);
});
test('normaliza Educação Laboral para o currículo EJA sem misturar currículo regular',()=>{
 assert.equal(parser.classifyDiscipline('Educação Laboral','eja').code,'educacao_laboral_empreendedorismo');
 assert.equal(parser.classifyDiscipline('Educação Laboral','regular').code,'educacao_laboral');
});

test('reconcilia MFD alterando apenas as componentes do MT3 e preservando MT1/MT2',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MAC1',grade_value:8,source_cell:'E5'},
  {discipline_code:'matematica',grade_type:'NPT1',grade_value:12,source_cell:'F5'},
  {discipline_code:'matematica',grade_type:'MT1',grade_value:10,source_cell:'G5',raw_formula:'AVERAGE(E5,F5)'},
  {discipline_code:'matematica',grade_type:'MAC2',grade_value:10,source_cell:'H5'},
  {discipline_code:'matematica',grade_type:'NPT2',grade_value:10,source_cell:'I5'},
  {discipline_code:'matematica',grade_type:'MT2',grade_value:10,source_cell:'J5',raw_formula:'AVERAGE(H5,I5)'},
  {discipline_code:'matematica',grade_type:'MAC3',grade_value:10,source_cell:'K5'},
  {discipline_code:'matematica',grade_type:'MT3',grade_value:10,source_cell:'M5',raw_formula:'K5'},
  {discipline_code:'matematica',grade_type:'MFD',grade_value:10,source_cell:'N5',raw_formula:'AVERAGE(G5,J5,M5)'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'matematica',grade_type:'MFD',grade_value:12}]},'AY2526_REG9');
 assert.equal(result.results[0].status,'review_required_formula');
 assert.equal(result.results[0].formula_reason,'no_independent_mfd_components');
});
test('resolve fórmulas históricas com três componentes sem forçar todos os valores para a nota final',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MAC1',grade_value:6,source_cell:'E5'},
  {discipline_code:'matematica',grade_type:'NPP1',grade_value:8,source_cell:'F5'},
  {discipline_code:'matematica',grade_type:'NPT1',grade_value:9,source_cell:'G5'},
  {discipline_code:'matematica',grade_type:'MT1',grade_value:12,source_cell:'H5',raw_formula:'(E5+F5+G5)/2'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'matematica',grade_type:'MT1',grade_value:10}]},'AY2425_REG7');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.equal(result.results[0].corrections.length,3);
 const proposed=result.results[0].corrections.reduce((sum,x)=>sum+x.proposed_value,0);
 assert.equal(parser.roundSystemGrade(proposed/2),10);
});

test('infere fórmula repetida apenas na primeira linha histórica preenchida manualmente',()=>{
 const sheet={
  D13:{v:'Nome do aluno'},E14:{v:'MAC₁'},F14:{v:'NPP₁'},G14:{v:'NPT₁'},H14:{v:'MT₁'},
  D15:{v:'Ana Paula Silva'},E15:{v:6},F15:{v:8},G15:{v:10},H15:{v:8},
  D16:{v:'Bruno Paulo Costa'},E16:{v:7},F16:{v:9},G16:{v:11},H16:{v:9,f:'(E16+F16+G16)/3'},
  D17:{v:'Carla Maria Santos'},E17:{v:8},F17:{v:10},G17:{v:12},H17:{v:10,f:'(E17+F17+G17)/3'}
 };
 const rows=parser.extractGradeRows('Língua Portuguesa',sheet,{source_class_code:'7'},'subject');
 const first=rows.find(r=>r.source_row===15).grades.find(g=>g.grade_type==='MT1');
 const second=rows.find(r=>r.source_row===16).grades.find(g=>g.grade_type==='MT1');
 assert.equal(first.formula_inferred,true);
 assert.equal(first.raw_formula,'(E15+F15+G15)/3');
 assert.equal(second.formula_inferred,undefined);
});
test('reconcilia MFD do perfil antigo ajustando MAC3/NPT3 e preservando MT3',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MAC3',grade_value:8,source_cell:'M5'},
  {discipline_code:'matematica',grade_type:'NPT3',grade_value:8,source_cell:'N5'},
  {discipline_code:'matematica',grade_type:'MT3',grade_value:8,source_cell:'O5'},
  {discipline_code:'matematica',grade_type:'MFD',grade_value:12,source_cell:'P5',raw_formula:'(M5+N5+O5)/2'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'matematica',grade_type:'MFD',grade_value:10}]},'AY2425_REG9');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.deepEqual(result.results[0].corrections.map(x=>x.source_cell),['M5','N5']);
 assert.equal(result.results[0].corrections.every(x=>x.proposed_value===6),true);
});

test('não confunde MF pós-exame com MFD quando ambos existem na Mini-Pauta',()=>{
 const sheet={
  D13:{v:'Nome do aluno'},E13:{v:'1º TRIMESTRE'},E14:{v:'MAC₁'},F14:{v:'NPP₁'},G14:{v:'NPT₁'},H14:{v:'MT₁'},P14:{v:'MFD'},R13:{v:'MF'},
  D15:{v:'Ana Paula Silva'},E15:{v:8},F15:{v:9},G15:{v:10},H15:{v:9},P15:{v:10},R15:{v:12}
 };
 const rows=parser.extractGradeRows('Língua Portuguesa',sheet,{source_class_code:'7'},'subject');
 const types=rows[0].grades.map(g=>g.grade_type);
 assert.equal(types.filter(x=>x==='MFD').length,1);
 assert.equal(types.includes('MF'),true);
});

test('captura componentes em branco e propõe preenchê-las segundo a Pauta Final',()=>{
 const sheet={
  D13:{v:'Nome do aluno'},E14:{v:'MAC1'},F14:{v:'NPT1'},G14:{v:'MT1'},
  D15:{v:'Ana Paula Silva'},G15:{v:0,f:'AVERAGE(E15,F15)'}
 };
 const rows=parser.extractGradeRows('Matemática',sheet,{source_class_code:'7'},'subject');
 const blankInputs=rows[0].grades.filter(g=>['MAC1','NPT1'].includes(g.grade_type));
 assert.equal(blankInputs.length,2);
 assert.equal(blankInputs.every(g=>g.is_blank&&g.grade_value===null),true);
 const result=parser.reconcileStudentGrades(rows[0].grades,{grades:[{discipline_code:'matematica',grade_type:'MT1',grade_value:10}]},'AY2526_REG7');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.deepEqual(result.results[0].corrections.map(x=>[x.source_cell,x.proposed_value,x.original_blank]),[['E15',10,true],['F15',10,true]]);
});

test('propõe componentes válidos quando a Mini-Pauta tem componentes vazias e fórmula conhecida',()=>{
 const rows=[
  {discipline_code:'educacao_fisica',grade_type:'MAC1',grade_value:null,source_cell:'E62',source_sheet:'Educação Física'},
  {discipline_code:'educacao_fisica',grade_type:'NPP1',grade_value:null,source_cell:'F62',source_sheet:'Educação Física'},
  {discipline_code:'educacao_fisica',grade_type:'NPT1',grade_value:null,source_cell:'G62',source_sheet:'Educação Física'},
  {discipline_code:'educacao_fisica',grade_type:'MT1',grade_value:0,source_cell:'H62',source_sheet:'Educação Física',raw_formula:'(E62+F62+G62)/3'}
 ];
 const result=parser.proposeFormulaCorrection(rows,rows[3],10,{period:'1'});
 assert.equal(result.supported,true);
 assert.equal(result.corrections.length,3);
 assert.equal(result.corrections.every(x=>x.value===10),true);
});
test('reconcilia MFD antigo sem alterar MT3 quando a fórmula permite',()=>{
 const rows=[
  {discipline_code:'matematica',grade_type:'MAC3',grade_value:10,source_cell:'M17',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'NPT3',grade_value:10,source_cell:'N17',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT3',grade_value:5,source_cell:'O17',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MFD',grade_value:8,source_cell:'P17',source_sheet:'Matemática',raw_formula:'(M17+N17+O17)/3'}
 ];
 const result=parser.proposeFormulaCorrection(rows,rows[3],9,{period:'3'});
 assert.equal(result.supported,true);
 assert.deepEqual(result.corrections.map(x=>x.grade.grade_type),['MAC3','NPT3']);
});

test('reconcilia MT1/MT2/MT3 primeiro e recalcula MFD dependente sem alterar os trimestres oficiais',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MAC1',grade_value:0,source_cell:'E5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'NPT1',grade_value:0,source_cell:'F5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT1',grade_value:0,source_cell:'G5',source_sheet:'Matemática',raw_formula:'(E5+F5)/2'},
  {discipline_code:'matematica',grade_type:'MAC2',grade_value:0,source_cell:'H5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'NPT2',grade_value:0,source_cell:'I5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT2',grade_value:0,source_cell:'J5',source_sheet:'Matemática',raw_formula:'(H5+I5)/2'},
  {discipline_code:'matematica',grade_type:'MAC3',grade_value:0,source_cell:'K5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'NPT3',grade_value:0,source_cell:'L5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT3',grade_value:0,source_cell:'M5',source_sheet:'Matemática',raw_formula:'(K5+L5)/2'},
  {discipline_code:'matematica',grade_type:'MFD',grade_value:0,source_cell:'O5',source_sheet:'Matemática',raw_formula:'(G5+J5+M5)/3'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[
  {discipline_code:'matematica',grade_type:'MT1',grade_value:10},
  {discipline_code:'matematica',grade_type:'MT2',grade_value:10},
  {discipline_code:'matematica',grade_type:'MT3',grade_value:10},
  {discipline_code:'matematica',grade_type:'MFD',grade_value:10}
 ]},'AY2526_REG7');
 assert.deepEqual(result.results.map(x=>x.status),['reconciled_proposal','reconciled_proposal','reconciled_proposal','reconciled_by_trimester_adjustments']);
});
test('assinala MFD para revisão quando a fórmula depende de trimestres oficiais incompatíveis',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MT1',grade_value:10,source_cell:'G5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT2',grade_value:10,source_cell:'J5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT3',grade_value:10,source_cell:'M5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MFD',grade_value:10,source_cell:'O5',source_sheet:'Matemática',raw_formula:'(G5+J5+M5)/3'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'matematica',grade_type:'MFD',grade_value:12}]},'AY2526_REG7');
 assert.equal(result.results[0].status,'review_required_formula');
 assert.equal(result.results[0].formula_reason,'no_independent_mfd_components');
});

test('corrige directamente uma MT3 antiga sem fórmula nem componentes editáveis',()=>{
 const mini=[{discipline_code:'lingua_portuguesa',grade_type:'MT3',grade_value:8,source_grade_value:8,source_cell:'O15',source_sheet:'Língua Portuguesa',is_blank:false}];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'lingua_portuguesa',grade_type:'MT3',grade_value:10}]},'AY2425_REG7');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.equal(result.results[0].reconciliation_method,'direct_grade_cell');
 assert.equal(result.results[0].corrections[0].source_cell,'O15');
 assert.equal(result.results[0].corrections[0].original_value,8);
 assert.equal(result.results[0].corrections[0].proposed_value,10);
});

test('resolve fórmula histórica de três componentes para a classificação oficial',()=>{
 const rows=[
  {discipline_code:'educacao_fisica',grade_type:'MAC1',grade_value:10,source_cell:'E28',source_sheet:'Educação Física'},
  {discipline_code:'educacao_fisica',grade_type:'NPP1',grade_value:11,source_cell:'F28',source_sheet:'Educação Física'},
  {discipline_code:'educacao_fisica',grade_type:'NPT1',grade_value:7,source_cell:'G28',source_sheet:'Educação Física'},
  {discipline_code:'educacao_fisica',grade_type:'MT1',grade_value:9,source_cell:'H28',source_sheet:'Educação Física',raw_formula:'(E28+F28+G28)/3'}
 ];
 const result=parser.proposeFormulaCorrection(rows,rows[3],10,{period:'1'});
 assert.equal(result.supported,true);
 assert.equal(parser.evaluateFormulaAtTarget('(E28+F28+G28)/3',10).value,10);
});

test('não associa automaticamente uma identidade ambígua detectada no livro de origem',()=>{
 const previous=global.window;
 global.window={AcademicHistoryMatching:matching};
 try{
  const result=parser.matchStudents([{source_full_name:'Ana Paula Silva',source_identity_status:'manual_review',source_class_code:'7',source_school_year:'2025/2026'}],
   [{id:'student-1',name:'Ana Paula Silva',class_code:'7',school_year:'2024/2025'}],[]);
  assert.equal(result[0].match_status,'manual_review');
  assert.equal(result[0].match_reason,'ambiguous_source_workbook_identity');
  assert.equal(result[0].match_candidates.length,1);
 }finally{
  if(previous===undefined)delete global.window;else global.window=previous;
 }
});

test('preserva a disciplina do nome da folha quando o cabeçalho apresenta apenas Física',()=>{
 const sheet={
  D2:{v:'Nome do aluno'},E2:{v:'Física'},
  E3:{v:'MAC1'},F3:{v:'NPP1'},G3:{v:'NPT1'},H3:{v:'MT1'},
  C5:{v:1},D5:{v:'Ana Paula Silva'},E5:{v:10},F5:{v:11},G5:{v:7},H5:{v:9,f:'(E5+F5+G5)/3'}
 };
 const rows=parser.extractGradeRows('Educação Física',sheet,{source_class_code:'7'},'subject');
 assert.equal(rows[0].grades.every(g=>g.discipline_code==='educacao_fisica'),true);
 assert.equal(rows[0].source_order_number,'1');
});

test('reconcilia pela classificação oficial arredondada e preserva o valor decimal de origem',()=>{
 const mini=[{discipline_code:'lingua_portuguesa',grade_type:'MT3',grade_value:9,source_grade_value:9.4,
  source_cell:'O15',source_sheet:'Língua Portuguesa',is_blank:false}];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'lingua_portuguesa',
  grade_type:'MT3',grade_value:10,source_grade_value:10.4}]},'AY2425_REG7');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.equal(result.results[0].corrections[0].original_value,9.4);
 assert.equal(result.results[0].corrections[0].proposed_value,10.4);
 assert.equal(mini[0].source_grade_value,9.4);
 const corrected=result.corrected_mini_grades.find(g=>g.source_cell==='O15');
 assert.equal(corrected.grade_value,10);
 assert.equal(corrected.operational_value,10.4);
 assert.equal(corrected.original_grade_value,9.4);
 assert.equal(corrected.is_reconciled,true);
});
test('reconcilia a precisão interna mesmo quando os valores arredondam para a mesma classificação',()=>{
 const mini=[
  {discipline_code:'matematica',grade_type:'MAC1',grade_value:10,source_grade_value:9.6,source_cell:'E5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'NPT1',grade_value:10,source_grade_value:10.2,source_cell:'F5',source_sheet:'Matemática'},
  {discipline_code:'matematica',grade_type:'MT1',grade_value:10,source_grade_value:9.9,source_cell:'G5',source_sheet:'Matemática',raw_formula:'AVERAGE(E5,F5)'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[{discipline_code:'matematica',
  grade_type:'MT1',grade_value:10,source_grade_value:10.4}]},'AY2526_REG7');
 assert.equal(result.results[0].status,'reconciled_proposal');
 assert.ok(result.results[0].corrections.length>0);
 assert.equal(result.results[0].official_value,10);
});

test('recalcula MFD de 2025/2026 usando os MT oficiais já reconciliados',()=>{
 const mini=[
  {discipline_code:'lingua_portuguesa',grade_type:'MAC1',grade_value:16,source_grade_value:16,source_cell:'E15',source_sheet:'Língua Portuguesa'},
  {discipline_code:'lingua_portuguesa',grade_type:'NPT1',grade_value:8,source_grade_value:8,source_cell:'F15',source_sheet:'Língua Portuguesa'},
  {discipline_code:'lingua_portuguesa',grade_type:'MT1',grade_value:12,source_grade_value:12,source_cell:'G15',source_sheet:'Língua Portuguesa',raw_formula:'(E15+F15)/2'},
  {discipline_code:'lingua_portuguesa',grade_type:'MAC2',grade_value:0,source_grade_value:0,source_cell:'H15',source_sheet:'Língua Portuguesa'},
  {discipline_code:'lingua_portuguesa',grade_type:'NPT2',grade_value:11,source_grade_value:11,source_cell:'I15',source_sheet:'Língua Portuguesa'},
  {discipline_code:'lingua_portuguesa',grade_type:'MT2',grade_value:5,source_grade_value:5.25,source_cell:'J15',source_sheet:'Língua Portuguesa',raw_formula:'(H15+I15)/2'},
  {discipline_code:'lingua_portuguesa',grade_type:'MAC3',grade_value:14,source_grade_value:14,source_cell:'K15',source_sheet:'Língua Portuguesa'},
  {discipline_code:'lingua_portuguesa',grade_type:'NPT3',grade_value:10,source_grade_value:10,source_cell:'L15',source_sheet:'Língua Portuguesa'},
  {discipline_code:'lingua_portuguesa',grade_type:'MT3',grade_value:12,source_grade_value:12,source_cell:'M15',source_sheet:'Língua Portuguesa',raw_formula:'(K15+L15)/2'},
  {discipline_code:'lingua_portuguesa',grade_type:'MFD',grade_value:10,source_grade_value:9.75,source_cell:'O15',source_sheet:'Língua Portuguesa',raw_formula:'(G15+J15+M15)/3'}
 ];
 const result=parser.reconcileStudentGrades(mini,{grades:[
  {discipline_code:'lingua_portuguesa',grade_type:'MT1',grade_value:12,source_grade_value:12},
  {discipline_code:'lingua_portuguesa',grade_type:'MT2',grade_value:5,source_grade_value:5.25},
  {discipline_code:'lingua_portuguesa',grade_type:'MT3',grade_value:12,source_grade_value:12},
  {discipline_code:'lingua_portuguesa',grade_type:'MFD',grade_value:10,source_grade_value:9.75}
 ]},'AY2526_EJA1');
 assert.equal(result.results.at(-1).status,'reconciled_by_trimester_adjustments');
 assert.equal(result.results.at(-1).calculated_value,10);
});

test('isola referências de fórmulas entre folhas com as mesmas coordenadas Excel',()=>{
 const mini=[];
 const add=(discipline,sheet,values)=>{
  const cells=['E15','F15','G15','H15','I15','J15','K15','L15','M15','O15'];
  const types=['MAC1','NPT1','MT1','MAC2','NPT2','MT2','MAC3','NPT3','MT3','MFD'];
  const formulas=['','','(E15+F15)/2','','','(H15+I15)/2','','','(K15+L15)/2','(G15+J15+M15)/3'];
  types.forEach((type,i)=>mini.push({discipline_code:discipline,grade_type:type,grade_value:values[i],
   source_grade_value:values[i],source_cell:cells[i],source_sheet:sheet,raw_formula:formulas[i]}));
 };
 add('lingua_portuguesa','Língua Portuguesa',[10,10,10,10,10,10,10,10,10,10]);
 add('matematica','Matemática',[4,4,4,4,4,4,4,4,4,4]);
 const grades=[];
 for(const discipline of ['lingua_portuguesa','matematica']){
  for(const [type,value] of [['MT1',discipline==='lingua_portuguesa'?10:4],['MT2',discipline==='lingua_portuguesa'?10:4],
   ['MT3',discipline==='lingua_portuguesa'?10:4],['MFD',discipline==='lingua_portuguesa'?10:4]])
   grades.push({discipline_code:discipline,grade_type:type,grade_value:value});
 }
 const result=parser.reconcileStudentGrades(mini,{grades},'AY2526_REG7');
 const mfd=result.results.filter(x=>x.grade_type==='MFD');
 assert.deepEqual(mfd.map(x=>x.status),['matched','matched']);
 assert.deepEqual(mfd.map(x=>x.calculated_value),[10,4]);
});


test('exclui candidatos sem ano/classe e candidatos de anos não autorizados',()=>{
 const previous=global.window;global.window={AcademicHistoryMatching:matching};
 try{
 const result=parser.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'8',source_school_year:'2025/2026'}
 ],[
  {id:'unknown',nome:'Ana Maria Silva'},
  {id:'future',nome:'Ana Maria Silva',classe:'7.ª Classe',anoLectivo:'2026/2027'},
  {id:'wrong-year',nome:'Ana Maria Silva',classe:'7.ª Classe',anoLectivo:'2023/2024'}
 ],[]);
 assert.equal(result[0].match_status,'new_student');
}finally{if(previous===undefined)delete global.window;else global.window=previous;}
});

test('reprovado que aparece na classe seguinte exige revisão e alerta Verificar Aluno',()=>{
 const previous=global.window;global.window={AcademicHistoryMatching:matching};
 try{
 const result=parser.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'8',source_school_year:'2025/2026'}
 ],[
  {id:'failed-7',nome:'Ana Maria Silva',classe:'7.ª Classe',anoLectivo:'2024/2025',final_status:'reprovado'}
 ],[]);
 assert.equal(result[0].match_status,'manual_review');
 assert.equal(result[0].requires_transition_review,true);
 assert.equal(result[0].match_reason,'failed_student_appears_promoted');
 assert.equal(result[0].match_candidates[0].requires_transition_review,true);
}finally{if(previous===undefined)delete global.window;else global.window=previous;}
});
test('ID já existente no ano destino mantém alerta se o ano anterior foi reprovado',()=>{
 const previous=global.window;global.window={AcademicHistoryMatching:matching};
 try{
 const result=parser.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'8',source_school_year:'2025/2026'}
 ],[
  {id:'current-8',masterId:'master-1',nome:'Ana Maria Silva',classe:'8',anoLectivo:'2025/2026',
   previous_student_id:'prior-7',previous_class_code:'7',previous_final_status:'reprovado'}
 ],[]);
 assert.equal(result[0].match_status,'manual_review');
 assert.equal(result[0].requires_transition_review,true);
 assert.equal(result[0].matched_scope,'current_year');
 assert.equal(result[0].match_candidates[0].previous_student_id,'prior-7');
}finally{if(previous===undefined)delete global.window;else global.window=previous;}
});
test('aluno aprovado na classe anterior pode ser associado à classe seguinte',()=>{
 const previous=global.window;global.window={AcademicHistoryMatching:matching};
 try{
 const result=parser.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'8',source_school_year:'2025/2026'}
 ],[
  {id:'passed-7',nome:'Ana Maria Silva',classe:'7.ª Classe',anoLectivo:'2024/2025',final_status:'aprovado'}
 ],[]);
 assert.equal(result[0].match_status,'auto_matched');
 assert.equal(result[0].requires_transition_review,false);
}finally{if(previous===undefined)delete global.window;else global.window=previous;}
});

test('permite reconhecer um repetente na mesma classe no ano seguinte',()=>{
 const previous=global.window;global.window={AcademicHistoryMatching:matching};
 try{
 const result=parser.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'7',source_school_year:'2025/2026'}
 ],[
  {id:'repeat-7',nome:'Ana Maria Silva',classe:'7.ª Classe',anoLectivo:'2024/2025',final_status:'reprovado'}
 ],[]);
 assert.equal(result[0].match_status,'auto_matched');
}finally{if(previous===undefined)delete global.window;else global.window=previous;}
});
