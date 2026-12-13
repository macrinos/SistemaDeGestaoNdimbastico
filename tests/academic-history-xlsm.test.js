const test = require('node:test');
const assert = require('node:assert/strict');
const xlsm = require('../js/academic-history-xlsm.js');

test('detecta classe, ano lectivo, turma e turno nos seis padrões de nome', () => {
  const examples = [
    ['1º Ano EJA A - Noite 2024 a 2025.xlsm','EJA1','2024/2025','A','Noite'],
    ['1º Ano EJA A - Noite 2025 a 2026.xlsm','EJA1','2025/2026','A','Noite'],
    ['7ª Classe A - Manhã 2024 a 2025.xlsm','7','2024/2025','A','Manhã'],
    ['7ª Classe A - Manhã 2025 a 2026.xlsm','7','2025/2026','A','Manhã'],
    ['8ª Classe A - Manhã 2025 a 2026.xlsm','8','2025/2026','A','Manhã'],
    ['8ª Classe A - Tarde 2024 a 2025.xlsm','8','2024/2025','A','Tarde']
  ];
  for (const [file, cls, year, group, shift] of examples) {
    const meta = xlsm.inferMetadata(file);
    assert.equal(meta.source_class_code, cls, file);
    assert.equal(meta.source_school_year, year, file);
    assert.equal(meta.source_group, group, file);
    assert.equal(meta.source_shift, shift, file);
  }
});

test('reconhece os tipos de classificação usados nos termos e certificados', () => {
  for (const [value, expected] of [
    ['MT1','MT1'],['MT2','MT2'],['MT3','MT3'],['MFD','MFD'],
    ['MFED','MFED'],['NE','NE'],['REC','REC'],['Nota de Exame','NE'],
    ['Média Final Disciplinar','MFD'],['1º Trimestre','MT1'],['2º Trimestre','MT2'],['3º Trimestre','MT3'],['Média do 1º Trimestre','MT1']
  ]) assert.equal(xlsm.classifyGradeType(value), expected, value);
});

test('normaliza as disciplinas e exclui Educação Física dos critérios EJA', () => {
  assert.equal(xlsm.classifyDiscipline('Língua Portuguesa','regular').code,'lingua_portuguesa');
  assert.equal(xlsm.classifyDiscipline('Língua Francesa','regular').variant,'frances');
  assert.equal(xlsm.classifyDiscipline('Língua Inglesa','regular').variant,'ingles');
  const ef = xlsm.classifyDiscipline('Ed. Física','eja');
  assert.equal(ef.code,'educacao_fisica');
  assert.equal(ef.applicable,false);
  assert.equal(xlsm.classifyDiscipline('Educação Laboral','regular').code,'educacao_laboral');
  assert.equal(xlsm.classifyDiscipline('Educação Laboral e Empreendedorismo','eja').code,'educacao_laboral_empreendedorismo');
});

test('não confunde cabeçalhos e indicadores estatísticos com nomes de alunos',()=>{
 for(const value of ['Nome completo','Nº de Negativas','Número de Negativas','Alunos Matriculados','Alunos Avaliados','Alunos desistidos']){
  assert.equal(xlsm.likelyStudentName(value),false,value);
 }
 assert.equal(xlsm.likelyStudentName('Ana Paula Silva'),true);
});

test('identifica aluno e classificações por cabeçalhos de coluna', () => {
  const XLSX = {
    read: () => ({
      SheetNames: ['Pauta Final'],
      Sheets: {'Pauta Final': {
        '!ref':'A1:F3',
        A1:{v:'Nº'},B1:{v:'Nome do Aluno'},
        C1:{v:'Língua Portuguesa'},D1:{v:'Língua Portuguesa'},E1:{v:'Língua Portuguesa'},F1:{v:'Língua Portuguesa'},
        C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},
        A3:{v:1,w:'001'},B3:{v:'Ana Paula Silva'},
        C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13}
      }}
    }),
    utils: {
      decode_range: () => ({s:{r:0,c:0},e:{r:2,c:5}}),
      encode_cell: ({r,c}) => String.fromCharCode(65+c)+(r+1)
    }
  };
  global.window = {XLSX};
  try {
    const parsed = xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
    assert.equal(parsed.sheetName,'Pauta Final');
    assert.equal(parsed.rows.length,1);
      assert.equal(parsed.rows[0].source_order_number,'001');
    assert.equal(parsed.rows[0].raw_student_data.order_number_source,'column_header');
    assert.equal(parsed.rows[0].source_full_name,'Ana Paula Silva');
    assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_type),['MT1','MT2','MT3','MFD']);
    assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_value),[12,13,14,13]);
    assert.equal(parsed.rows[0].raw_student_data.grades[0].source_cell,'C3');
  } finally {
    delete global.window;
  }
});

test('extrai o número de ordem original da coluna identificada',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A1:F3',A1:{v:'Nº'},B1:{v:'Nome do Aluno'},
  C1:{v:'Matemática'},D1:{v:'Matemática'},E1:{v:'Matemática'},F1:{v:'Matemática'},
  C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},
  A3:{v:7},B3:{v:'Ana Paula Silva'},C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13}
 }}}),utils:{decode_range:()=>({s:{r:0,c:0},e:{r:2,c:5}}),encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1)}};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_order_number,'7');
  assert.equal(parsed.rows[0].raw_student_data.order_number_source,'column_header');
  assert.equal(parsed.rows[0].source_process_number,undefined);
 }finally{delete global.window;}
});

test('reconhece número de ordem quando o cabeçalho real é apenas Nº',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A1:G4',A1:{v:'Nº'},B1:{v:'Nº Processo'},C1:{v:'Nome do Aluno'},
  D1:{v:'Matemática'},E1:{v:'Matemática'},F1:{v:'Matemática'},G1:{v:'Matemática'},
  D2:{v:'MT1'},E2:{v:'MT2'},F2:{v:'MT3'},G2:{v:'MFD'},
  A3:{v:7},B3:{v:'001'},C3:{v:'Ana Paula Silva'},D3:{v:12},E3:{v:13},F3:{v:14},G3:{v:13},
  A4:{v:8},B4:{v:'002'},C4:{v:'Maria Paula Silva'},D4:{v:14},E4:{v:15},F4:{v:16},G4:{v:15}
 }}}),utils:{decode_range:()=>({s:{r:0,c:0},e:{r:3,c:6}}),encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1)}};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,2);
  assert.equal(parsed.rows[0].source_order_number,'7');
  assert.equal(parsed.rows[1].source_order_number,'8');
  assert.equal(parsed.rows[0].raw_student_data.order_number_source,'column_header');
  assert.equal(parsed.rows[0].source_process_number,undefined);
  assert.equal(parsed.rows[0].source_process_normalized,undefined);
 }finally{delete global.window;}
});


test('não inventa número de ordem quando a coluna não está identificada',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A1:E3',A1:{v:'Nome do Aluno'},B1:{v:'Matemática'},C1:{v:'Matemática'},D1:{v:'Matemática'},E1:{v:'Matemática'},
  B2:{v:'MT1'},C2:{v:'MT2'},D2:{v:'MT3'},E2:{v:'MFD'},
  A3:{v:'Ana Paula Silva'},B3:{v:12},C3:{v:13},D3:{v:14},E3:{v:13}
 }}}),utils:{decode_range:()=>({s:{r:0,c:0},e:{r:2,c:4}}),encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1)}};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_order_number,'');
  assert.equal(parsed.rows[0].raw_student_data.order_number_source,'');
 }finally{delete global.window;}
});


test('ignora texto de cabeçalho propagado como se fosse número de ordem',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A1:F3',A1:{v:'Nº'},B1:{v:'Nome do Aluno'},
  C1:{v:'Matemática'},D1:{v:'Matemática'},E1:{v:'Matemática'},F1:{v:'Matemática'},
  C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},
  A3:{v:'Nº'},B3:{v:'Ana Paula Silva'},C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13}
 }}}),utils:{decode_range:()=>({s:{r:0,c:0},e:{r:2,c:5}}),encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1)}};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_order_number,'');
  assert.equal(parsed.rows[0].raw_student_data.order_number_source,'');
 }finally{delete global.window;}
});

test('colapsa classificações repetidas idênticas sem criar conflito',()=>{
 const grade={discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',assessment_period:'T1',grade_value:12,raw_value:'12',source_cell:'C3'};
 const repeated={...grade,assessment_period:'T2',source_cell:'G3'};
 const result=xlsm.reconcileGrades([grade,repeated]);
 assert.equal(result.grades.length,1);
 assert.equal(result.duplicateCount,1);
 assert.equal(result.conflicts.length,0);
});

test('assinala valores divergentes na mesma disciplina e tipo de classificação',()=>{
 const first={discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',assessment_period:'T1',grade_value:12,raw_value:'12',source_sheet:'Pauta Final',source_cell:'C3'};
 const second={...first,assessment_period:'T2',grade_value:10,raw_value:'10',source_cell:'G3'};
 const result=xlsm.reconcileGrades([first,second]);
 assert.equal(result.grades.length,1);
 assert.equal(result.grades[0].grade_value,12);
 assert.equal(result.duplicateCount,1);
 assert.equal(result.conflicts.length,1);
 assert.equal(result.conflicts[0].first_value,12);
 assert.equal(result.conflicts[0].other_value,10);
 assert.equal(result.conflicts[0].first_source_cell,'C3');
 assert.equal(result.conflicts[0].source_cell,'G3');
});

test('sinaliza duas variantes de língua e mantém apenas a primeira para revisão',()=>{
 const english={discipline_code:'lingua_estrangeira',discipline_name:'Língua Inglesa',discipline_variant:'ingles',grade_type:'MT1',grade_value:14,raw_value:'14',source_sheet:'Pauta Final',source_cell:'H3'};
 const french={...english,discipline_name:'Língua Francesa',discipline_variant:'frances',grade_value:16,raw_value:'16',source_cell:'L3'};
 const result=xlsm.reconcileGrades([english,french]);
 assert.equal(result.grades.length,1);
 assert.equal(result.grades[0].discipline_variant,'ingles');
 assert.equal(result.conflicts.length,1);
 assert.equal(result.conflicts[0].grade_type,'VARIANTE');
 assert.equal(result.conflicts[0].first_value,'ingles');
 assert.equal(result.conflicts[0].other_value,'frances');
});

test('não duplica aluno quando o nome está mesclado verticalmente',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A1:F4', '!merges':[{s:{r:2,c:1},e:{r:3,c:1}}],
  A1:{v:'Nº'},B1:{v:'Nome do Aluno'},
  C1:{v:'Matemática'},D1:{v:'Matemática'},E1:{v:'Matemática'},F1:{v:'Matemática'},
  C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},
  A3:{v:1},B3:{v:'Ana Paula Silva'},C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13},
  C4:{v:12},D4:{v:13},E4:{v:14},F4:{v:13}
 }}}),utils:{
  decode_range:()=>({s:{r:0,c:0},e:{r:3,c:5}}),
  encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1)
 }};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].raw_student_data.source_name_cell,'B3');
  assert.equal(parsed.rows[0].source_full_name,'Ana Paula Silva');
 }finally{delete global.window;}
});

test('assinala colisão de número de ordem sem eliminar as linhas',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A1:F4',A1:{v:'Nº'},B1:{v:'Nome do Aluno'},
  C1:{v:'Matemática'},D1:{v:'Matemática'},E1:{v:'Matemática'},F1:{v:'Matemática'},
  C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},
  A3:{v:1},B3:{v:'Ana Paula Silva'},C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13},
  A4:{v:1},B4:{v:'Maria Paula Silva'},C4:{v:14},D4:{v:15},E4:{v:16},F4:{v:15}
 }}}),utils:{
  decode_range:()=>({s:{r:0,c:0},e:{r:3,c:5}}),
  encode_cell:({r,c})=>String.fromCharCode(65+c)+(r+1)
 }};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,2);
  assert.equal(parsed.rows[0].parser_duplicate,true);
  assert.equal(parsed.rows[1].parser_duplicate,true);
 }finally{delete global.window;}
});

test('extrai situação final sem confundir aprovado e reprovado', () => {
  assert.equal(xlsm.extractFinalStatus([{v:'Aprovado'}]),'aprovado');
  assert.equal(xlsm.extractFinalStatus([{v:'Não Aprovado'}]),'reprovado');
  assert.equal(xlsm.extractFinalStatus([{v:'Em Recurso'}]),'recurso');
  assert.equal(xlsm.extractFinalStatus([{v:'Transferido'}]),'transferido');
});

test('importa classificações exclusivamente da folha Pauta Final', () => {
  const encode = ({r,c}) => {let n=c+1,letters='';while(n){const rem=(n-1)%26;letters=String.fromCharCode(65+rem)+letters;n=Math.floor((n-1)/26);}return letters+(r+1);};
  const decodeCell = address => {const m=address.match(/^([A-Z]+)(\d+)$/);let col=0;for(const ch of m[1])col=col*26+ch.charCodeAt(0)-64;return {r:Number(m[2])-1,c:col-1};};
  const XLSX = {read:()=>({SheetNames:['Mini-Pauta','Pauta Final','Termos de Frequência'],Sheets:{
   'Mini-Pauta':{'!ref':'A1:C3',A1:{v:'Processo'},B1:{v:'Nome do Aluno'},C1:{v:'Matemática'},C2:{v:'MT1'},A3:{v:'001'},B3:{v:'Ana Paula Silva'},C3:{v:5}},
   'Pauta Final':{'!ref':'A1:F3',A1:{v:'Nº'},B1:{v:'Nome do Aluno'},C1:{v:'Matemática'},D1:{v:'Matemática'},E1:{v:'Matemática'},F1:{v:'Matemática'},C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},A3:{v:'001'},B3:{v:'Ana Paula Silva'},C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13}},
   'Termos de Frequência':{'!ref':'A1:B2',A1:{v:'Matemática'},B1:{v:'MFD'},A2:{v:'Ana Paula Silva'},B2:{v:20}}
  }}),utils:{decode_range:ref=>({s:decodeCell(ref.split(':')[0]),e:decodeCell(ref.split(':')[1])}),encode_cell:encode}};
  global.window={XLSX};
  try{
   const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
   assert.equal(parsed.sheetName,'Pauta Final');
   assert.equal(parsed.rows.length,1);
   assert.equal(parsed.rows[0].source_sheet,'Pauta Final');
   assert.equal(parsed.rows[0].source_process_number,undefined);
   assert.equal(parsed.rows[0].source_order_number,'001');
   assert.equal(parsed.rows[0].raw_student_data.order_number_source,'column_header');
   assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_type),['MT1','MT2','MT3','MFD']);
   assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_value),[12,13,14,13]);
   assert.equal(parsed.rows[0].raw_student_data.grades.every(g=>g.source_sheet==='Pauta Final'),true);
  }finally{delete global.window;}
});
test('não reutiliza cabeçalhos antigos em colunas auxiliares da Pauta Final',()=>{
  const encode=({r,c})=>{let n=c+1,letters='';while(n){const rem=(n-1)%26;letters=String.fromCharCode(65+rem)+letters;n=Math.floor((n-1)/26);}return letters+(r+1);};
  const decodeCell=address=>{const m=address.match(/^([A-Z]+)(\d+)$/);let col=0;for(const ch of m[1])col=col*26+ch.charCodeAt(0)-64;return {r:Number(m[2])-1,c:col-1};};
  const sheet={'!ref':'A1:G29','!merges':[{s:{r:23,c:2},e:{r:23,c:5}},{s:{r:27,c:2},e:{r:28,c:2}}],G1:{v:'Matemática'},G2:{v:'MT1'},A24:{v:'Nº'},B24:{v:'Nome do Aluno'},C24:{v:'Matemática'},C25:{v:'MT1'},D25:{v:'MT2'},E25:{v:'MT3'},F25:{v:'MFD'},G26:{v:'Matemática'},G27:{v:'MFD'},A28:{v:'1'},B28:{v:'Ana Paula Silva'},C28:{v:12},D28:{v:13},E28:{v:14},F28:{v:13},G28:{v:19},A29:{v:'2'},B29:{v:'Beatriz Gomes'},D29:{v:15},E29:{v:16},F29:{v:15}};
  const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':sheet}}),utils:{decode_range:ref=>({s:decodeCell(ref.split(':')[0]),e:decodeCell(ref.split(':')[1])}),encode_cell:encode}};
  global.window={XLSX};
  try{
   const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
   assert.equal(parsed.rows.length,2);
   assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.source_cell),['C28','D28','E28','F28']);
   assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_value),[12,13,14,13]);
   assert.deepEqual(parsed.rows[1].raw_student_data.grades.map(g=>g.source_cell),['D29','E29','F29']);
   assert.deepEqual(parsed.rows[1].raw_student_data.grades.map(g=>g.grade_value),[15,16,15]);
  }finally{delete global.window;}
});

test('não importa se não existir uma única folha Pauta Final',()=>{
 const XLSX={read:()=>({SheetNames:['Mini-Pauta'],Sheets:{'Mini-Pauta':{'!ref':'A1:A1',A1:{v:'x'}}}}),utils:{decode_range:()=>({s:{r:0,c:0},e:{r:0,c:0}}),encode_cell:()=> 'A1'}};
 global.window={XLSX};
 try{assert.throws(()=>xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A.xlsm'),/Pauta Final/);}
 finally{delete global.window;}
});
test('distingue Física de Educação Física e não as consolida como duplicados',()=>{
 const physics={discipline_code:xlsm.classifyDiscipline('Física','regular').code,discipline_name:'Física',grade_type:'MT1',grade_value:12,raw_value:'12',source_cell:'T16'};
 const physicalEducation={discipline_code:xlsm.classifyDiscipline('Educação Física','regular').code,discipline_name:'Educação Física',grade_type:'MT1',grade_value:15,raw_value:'15',source_cell:'AV16'};
 assert.equal(physics.discipline_code,'fisica');
 assert.equal(physicalEducation.discipline_code,'educacao_fisica');
 const result=xlsm.reconcileGrades([physics,physicalEducation]);
 assert.equal(result.grades.length,2);
 assert.equal(result.duplicateCount,0);
 assert.equal(result.conflicts.length,0);
});

test('lê o número de ordem directamente da coluna B a partir da linha 16',()=>{
 const cells={
  '!ref':'B15:G16',
  B15:{v:'Nº Ordem'},C15:{v:'Nome do Aluno'},
  D14:{v:'Matemática'},E14:{v:'Matemática'},F14:{v:'Matemática'},G14:{v:'Matemática'},
  D15:{v:'MT1'},E15:{v:'MT2'},F15:{v:'MT3'},G15:{v:'MFD'},
  B16:{v:27,w:'027'},C16:{v:'Ana Paula Silva'},
  D16:{v:12},E16:{v:13},F16:{v:14},G16:{v:13}
 };
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':cells}}),utils:{
  decode_range:()=>({s:{r:13,c:1},e:{r:15,c:6}}),
  encode_cell:({r,c})=>{let n=c+1,s='';while(n){const x=(n-1)%26;s=String.fromCharCode(65+x)+s;n=Math.floor((n-1)/26);}return s+(r+1);}
 }};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_row,16);
  assert.equal(parsed.rows[0].source_order_number,'027');
  assert.equal(parsed.rows[0].raw_student_data.source_order_cell,'B16');
  assert.equal(parsed.rows[0].raw_student_data.order_number_source,'fixed_column_B');
 }finally{delete global.window;}
});


test('não confunde variantes do cabeçalho de número de processo com nomes de alunos',()=>{
 for(const value of [
  'N.º Processo','Nº Processo','N° Processo','Nº de Processo',
  'Número de Processo','Número do Processo','N. Processo'
 ]){
  assert.equal(xlsm.likelyStudentName(value),false,value);
 }
 assert.equal(xlsm.likelyStudentName('Ana Paula do Processo'),true);
});




test('ignora a coluna de número de processo dos ficheiros históricos',()=>{
 const XLSX={read:()=>({SheetNames:['Pauta Final'],Sheets:{'Pauta Final':{
  '!ref':'A14:G16',
  A14:{v:'N.º Processo'},B14:{v:'Nº Ordem'},C14:{v:'Nome do Aluno'},
  D14:{v:'Matemática'},E14:{v:'Matemática'},F14:{v:'Matemática'},G14:{v:'Matemática'},
  D15:{v:'MT1'},E15:{v:'MT2'},F15:{v:'MT3'},G15:{v:'MFD'},
  A16:{v:'001/2024'},B16:{v:27,w:'027'},C16:{v:'Ana Paula Silva'},
  D16:{v:12},E16:{v:13},F16:{v:14},G16:{v:13}
 }}}),utils:{
  decode_range:()=>({s:{r:13,c:0},e:{r:15,c:6}}),
  encode_cell:({r,c})=>{let n=c+1,s='';while(n){const x=(n-1)%26;s=String.fromCharCode(65+x)+s;n=Math.floor((n-1)/26);}return s+(r+1);}
 }};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_order_number,'027');
  assert.equal(parsed.rows[0].source_process_number,undefined);
  assert.equal(parsed.rows[0].raw_student_data.process_number,undefined);
  assert.equal(parsed.rows[0].raw_student_data.source_process_cell,undefined);
 }finally{delete global.window;}
});

test('não confunde Nº de Ordem com o nome de um aluno',()=>{
 for(const value of ['Nº de Ordem','N.º de Ordem','Número de Ordem','Nº de Processo','Nome do Aluno']){
  assert.equal(xlsm.likelyStudentName(value),false,value);
 }
});

test('lê exclusivamente Pauta Final e ignora um !ref Excel gigantesco',()=>{
 const sheet={'!ref':'A1:XFD1048576'};
 const put=(address,value)=>{sheet[address]={v:value};};
 put('B14','Nº de Ordem');put('C14','Nome');
 for(const col of ['D','E','F','G'])put(col+'14','Língua Portuguesa');
 for(const [col,type] of [['D','MT1'],['E','MT2'],['F','MT3'],['G','MFD']])put(col+'15',type);
 put('B16',1);put('C16','Ana Paula Silva');put('D16',14);put('E16',15);put('F16',16);put('G16',15);
 const calls=[];
 const XLSX={
  read:(buffer,options)=>{
   calls.push(options);
   return options.bookSheets
    ? {SheetNames:['Lista','Pauta Final','Mini-Pauta']}
    : {SheetNames:['Pauta Final'],Sheets:{'Pauta Final':sheet}};
  },
  utils:{
   decode_cell:address=>{
    const match=address.match(/^([A-Z]+)(\\d+)$/);
    let col=0;for(const ch of match[1])col=col*26+ch.charCodeAt(0)-64;
    return {r:Number(match[2])-1,c:col-1};
   },
   encode_cell:({r,c})=>{
    let n=c+1,out='';
    while(n){const rem=(n-1)%26;out=String.fromCharCode(65+rem)+out;n=Math.floor((n-1)/26);}
    return out+(r+1);
   }
  }
 };
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].sheets,['Pauta Final']);
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_full_name,'Ana Paula Silva');
  assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_type),['MT1','MT2','MT3','MFD']);
 }finally{delete global.window;}
});
