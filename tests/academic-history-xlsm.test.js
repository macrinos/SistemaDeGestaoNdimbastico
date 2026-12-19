'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const xlsm=require('../js/academic-history-xlsm.js');
const encode=({r,c})=>{let n=c+1,s='';while(n){const x=(n-1)%26;s=String.fromCharCode(65+x)+s;n=Math.floor((n-1)/26);}return s+(r+1);};
function makeXLSX(sheet){
 return {read:(_b,opts)=>opts?.bookSheets?{SheetNames:['Pauta Final']}:{SheetNames:['Pauta Final'],Sheets:{'Pauta Final':sheet}},
  utils:{encode_cell:encode,decode_cell:address=>{const m=address.match(/^([A-Z]+)(\d+)$/);let c=0;for(const ch of m[1])c=c*26+ch.charCodeAt(0)-64;return {r:+m[2]-1,c:c-1};}}};
}
test('só aceita nomes humanos da coluna C a partir da linha 16',()=>{
 assert.equal(xlsm.likelyStudentName('Maria Joaquina Costa'),true,'nome humano Maria');
 const sheet={'!ref':'A1:H20',B15:{v:'Nº Ordem'},C15:{v:'Nome do Aluno'},
  D14:{v:'Matemática'},E14:{v:'Matemática'},F14:{v:'Matemática'},G14:{v:'Matemática'},
  D15:{v:'MT1'},E15:{v:'MT2'},F15:{v:'MT3'},G15:{v:'MFD'},
  B16:{v:1,w:'001'},C16:{v:'Ana Paula Silva'},D16:{v:12},E16:{v:13},F16:{v:14},G16:{v:13},
  B17:{v:2},C17:{v:'Não Transita'},D17:{v:10},E17:{v:9},F17:{v:8},G17:{v:9},
  B18:{v:3},C18:{v:'Maria Joaquina Costa'},D18:{v:14},E18:{v:15},F18:{v:16},G18:{v:15},
  B19:{v:4},C19:{v:'O Conselho de Notas'},D19:{v:10},E19:{v:10},F19:{v:10},G19:{v:10},
  B20:{v:5},C20:{v:'João Pedro Silva'},D20:{v:13},E20:{v:14},F20:{v:15},G20:{v:14},
  A16:{v:'Nome indevido noutra coluna'},H16:{v:'Não Transita'},H18:{v:'Transita'}};
 global.window={XLSX:makeXLSX(sheet)};
 try{
  const rows=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm').rows;
  assert.deepEqual(rows.map(x=>x.source_full_name),['Ana Paula Silva','Maria Joaquina Costa','João Pedro Silva']);
  assert.equal(rows[0].source_order_number,'001');
  assert.equal(rows[0].raw_student_data.source_name_cell,'C16');
  assert.equal(rows[0].raw_student_data.source_order_cell,'B16');
  assert.equal(rows[0].raw_student_data.grades.length,4);
  assert.equal(rows[0].raw_student_data.final_status,'reprovado','a situação Não Transita na linha do aluno deve ser preservada no histórico');
  assert.equal(rows[1].raw_student_data.final_status,'aprovado','a situação Transita na linha do aluno deve ser preservada no histórico');
  assert.equal(rows[2].raw_student_data.final_status,'','a ausência de situação não deve ser convertida em aprovação ou reprovação');
 }finally{delete global.window;}
});
test('rejeita expressões de situação escolar como nomes',()=>{
 for(const s of ['Não Transita','Transita','Não Aprovado','Aprovado','O Conselho de Notas','Director de Turma'])assert.equal(xlsm.likelyStudentName(s),false,s);
 assert.equal(xlsm.likelyStudentName('Ana Paula Silva'),true);
});


test('modelo 2025/2026 usa Lista dos alunos (D/C) como identidade e ignora lugares vazios',()=>{
 const roster={
  C15:{v:'N.º'},D15:{v:'Nome completo'},
  C16:{v:1,w:'001'},D16:{v:'Ana Paula Silva'},
  C17:{v:2},D17:{v:'0'},
  C18:{v:3},D18:{v:''}
 };
 const final={
  B13:{v:'N.º'},C13:{v:'N.º'},D13:{v:'Nome do aluno'},
  E14:{v:'Matemática'},F14:{v:'Matemática'},G14:{v:'Matemática'},H14:{v:'Matemática'},
  E15:{v:'MT1'},F15:{v:'MT2'},G15:{v:'MT3'},H15:{v:'MFD'},
  C16:{v:1},D16:{v:'Ana Paula Silva'},E16:{v:12},F16:{v:13},G16:{v:14},H16:{v:13}
 };
 const sheets={'Lista dos alunos':roster,'Pauta Final':final};
 const XLSX={
  read:(_b,opts)=>opts?.bookSheets?{SheetNames:Object.keys(sheets)}:{SheetNames:opts.sheets,Sheets:Object.fromEntries(opts.sheets.map(name=>[name,sheets[name]]))},
  utils:{encode_cell:encode,decode_cell:address=>{const m=address.match(/^([A-Z]+)(\d+)$/);let c=0;for(const ch of m[1])c=c*26+ch.charCodeAt(0)-64;return {r:+m[2]-1,c:c-1};}}
 };
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'8ª Classe A - Manhã 2025 a 2026.xlsm');
  assert.equal(parsed.rows.length,1);
  assert.equal(parsed.rows[0].source_full_name,'Ana Paula Silva');
  assert.equal(parsed.rows[0].source_order_number,'001');
  assert.equal(parsed.rows[0].raw_student_data.source_name_cell,'D16');
  assert.equal(parsed.rows[0].raw_student_data.source_order_cell,'C16');
  assert.equal(parsed.rows[0].raw_student_data.identity_source,'Lista dos alunos');
  assert.equal(parsed.rows[0].raw_student_data.grades.length,4);
  assert.equal(parsed.rows[0].raw_student_data.grades[3].grade_type,'MFD');
 }finally{delete global.window;}
});

test('modelo 2025/2026 mantém os cabeçalhos fixos para todos os alunos, incluindo linhas posteriores',()=>{
 const roster={C15:{v:'N.º'},D15:{v:'Nome completo'},C16:{v:1,w:'001'},D16:{v:'Ana Paula Silva'},C19:{v:4,w:'004'},D19:{v:'Adriano Nesta Ngoma Santana'}};
 const final={
  B13:{v:'N.º'},C13:{v:'N.º'},D13:{v:'Nome do aluno'},
  E12:{v:'Língua Portuguesa'},F12:{v:'Língua Portuguesa'},G12:{v:'Língua Portuguesa'},H12:{v:'Língua Portuguesa'},
  E13:{v:'MT1'},F13:{v:'MT2'},G13:{v:'MT3'},H13:{v:'MFD'},
  C16:{v:1},D16:{v:'Ana Paula Silva'},E16:{v:12},F16:{v:13},G16:{v:14},H16:{v:13},
  C19:{v:4},D19:{v:'Adriano Nesta Ngoma Santana'},E19:{v:10},F19:{v:11},G19:{v:12},H19:{v:11}
 };
 const sheets={'Lista dos alunos':roster,'Pauta Final':final};
 const XLSX={read:(_b,opts)=>opts?.bookSheets?{SheetNames:Object.keys(sheets)}:{SheetNames:opts.sheets,Sheets:Object.fromEntries(opts.sheets.map(name=>[name,sheets[name]]))},
  utils:{encode_cell:encode}};
 global.window={XLSX};
 try{
  const parsed=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'8ª Classe A - Manhã 2025 a 2026.xlsm');
  assert.equal(parsed.rows.length,2);
  assert.equal(parsed.rows[0].raw_student_data.grades.length,4);
  assert.equal(parsed.rows[1].source_full_name,'Adriano Nesta Ngoma Santana');
  assert.equal(parsed.rows[1].raw_student_data.grades.length,4,'as notas não podem desaparecer por o aluno estar abaixo da janela dos cabeçalhos');
  assert.equal(parsed.rows[1].raw_student_data.grades.find(g=>g.grade_type==='MFD').grade_value,11);
 }finally{delete global.window;}
});


test('ignora texto de rodapé e assinaturas em células que coincidem com colunas de classificação',()=>{
 const sheet={
  'B15':{v:'Nº Ordem'},'C15':{v:'Nome do Aluno'},
  'D14':{v:'Língua Portuguesa'},'E14':{v:'Língua Portuguesa'},'F14':{v:'Língua Portuguesa'},'G14':{v:'Língua Portuguesa'},
  'H14':{v:'Física'},'I14':{v:'Educação Moral e Cívica'},'J14':{v:'Química'},
  'D15':{v:'MT1'},'E15':{v:'MT2'},'F15':{v:'MT3'},'G15':{v:'MFD'},'H15':{v:'MT2'},'I15':{v:'MFD'},'J15':{v:'MT2'},
  'B16':{v:1,w:'001'},'C16':{v:'Francisco Manuel Domingas António'},
  'D16':{v:12},'E16':{v:13},'F16':{v:14},'G16':{v:13},
  'H16':{v:'________________________'},'I16':{v:'O DIRECTOR DO COLÉGIO'},'J16':{v:'O CONSELHO DE NOTAS'}
 };
 global.window={XLSX:makeXLSX(sheet)};
 try{
  const row=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm').rows[0];
  assert.equal(row.raw_student_data.grades.length,4);
  assert.deepEqual(row.raw_student_data.grades.map(g=>g.grade_value),[12,13,14,13]);
  assert.equal(row.raw_student_data.grades.some(g=>/DIRECTOR|CONSELHO|_/.test(g.raw_value)),false);
 }finally{delete global.window;}
});


test('reconhece as situações Apto/a e Não Apto/a sem as confundir com nomes de alunos',()=>{
 for(const value of ['Transita','Não Transita','Apto/a','Não Apto/a'])assert.equal(xlsm.likelyStudentName(value),false,value);
 assert.equal(xlsm.extractFinalStatus([{v:'Apto/a'}]),'aprovado');
 assert.equal(xlsm.extractFinalStatus([{v:'Não Apto/a'}]),'reprovado');
});
