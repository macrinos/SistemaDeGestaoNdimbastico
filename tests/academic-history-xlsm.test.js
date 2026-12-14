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
  A16:{v:'Nome indevido noutra coluna'},H16:{v:'Não Transita'}};
 global.window={XLSX:makeXLSX(sheet)};
 try{
  const rows=xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm').rows;
  assert.deepEqual(rows.map(x=>x.source_full_name),['Ana Paula Silva','Maria Joaquina Costa','João Pedro Silva']);
  assert.equal(rows[0].source_order_number,'001');
  assert.equal(rows[0].raw_student_data.source_name_cell,'C16');
  assert.equal(rows[0].raw_student_data.source_order_cell,'B16');
  assert.equal(rows[0].raw_student_data.grades.length,4);
 }finally{delete global.window;}
});
test('rejeita expressões de situação escolar como nomes',()=>{
 for(const s of ['Não Transita','Transita','Não Aprovado','Aprovado','O Conselho de Notas','Director de Turma'])assert.equal(xlsm.likelyStudentName(s),false,s);
 assert.equal(xlsm.likelyStudentName('Ana Paula Silva'),true);
});
