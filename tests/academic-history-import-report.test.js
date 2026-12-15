const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname,'../js/academic-history.js'),'utf8');
const migration = fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215154748_academic_history_import_report_aggregate.sql'),'utf8');
let rpcCalls = [];
let writtenWorkbook = null;
const fixtureImports = Array.from({length:56},(_,index)=>({
  id:'import-'+index,
  year:'2024/2025',
  classCode:'7',
  group:'Turma '+String(index+1).padStart(2,'0'),
  shift:'Manhã',
  total:50,
  copied:49,
  missing:index<10?[{name:'Aluno em falta '+index,classCode:'7',group:'Turma '+(index+1),year:'2024/2025'}]:[],
  statusCounts:index<10?{committed:49,rejected:1}:{committed:49,duplicate:1},
  exceptions:index<10?[{sourceRow:16,sourceSheet:'Pauta Final',processNumber:'',name:'Aluno em falta '+index,status:'rejected',reason:'Ignorado automaticamente: aluno não encontrado na lista actual do sistema.'}]:[{sourceRow:17,sourceSheet:'Pauta Final',processNumber:'',name:'Aluno duplicado '+index,status:'duplicate',reason:'Matrícula histórica desta classe/ano já existente.'}]
}));
const XLSX = {
  utils:{
    book_new(){return {SheetNames:[],Sheets:{}};},
    aoa_to_sheet(rows){return {rows};},
    book_append_sheet(book,sheet,name){book.SheetNames.push(name);book.Sheets[name]=sheet;}
  },
  writeFile(book,filename){writtenWorkbook={book,filename};}
};
const window = {
  XLSX,
  S:{ano:'2026/2027'},
  currentUser:{role:'admin'},
  _SB:{_client:{async rpc(name,args){
    rpcCalls.push({name,args});
    return {data:fixtureImports,error:null};
  }}},
  addEventListener(){},
  AcademicHistoryMatching:{}
};
const document = {
  addEventListener(){},
  getElementById(){return null;}
};
const context = {
  window,document,navigator:{onLine:true},console,XLSX,
  setTimeout(){return 0;},clearTimeout(){},
  Uint8Array,crypto:globalThis.crypto
};
vm.runInNewContext(source,context,{filename:'academic-history.js'});

test('gera o Excel das 56 importações com uma única RPC agregada',async()=>{
  const result=await window.AcademicHistory.generateImportReport({incompleteHistoryRows:[]});
  assert.equal(rpcCalls.length,1);
  assert.equal(rpcCalls[0].name,'get_academic_history_import_report');
  assert.equal(result.groups,56);
  assert.equal(result.total,2800);
  assert.equal(result.copied,2744);
  assert.equal(result.missing,10);
  assert.ok(writtenWorkbook);
  assert.match(writtenWorkbook.filename,/^Relatorio_Historico_Escolar_.*\.xlsx$/);
  assert.equal(writtenWorkbook.book.SheetNames.length,58);\n  assert.ok(writtenWorkbook.book.SheetNames.includes('Históricos Incompletos'));
  const summary=writtenWorkbook.book.Sheets.Resumo.rows;
  assert.equal(summary.at(-1)[0],'TOTAL GERAL');
  assert.equal(summary.at(-1)[4],56,'a coluna de importações deve contar ficheiros/importações');
  assert.equal(summary.at(-1)[5],2800,'a coluna de total deve reconciliar todas as linhas');
  assert.equal(summary.at(-1)[6],2744);
  assert.equal(summary.at(-1)[7],10);
  assert.equal(summary.at(-1)[8],46);
});

test('não mantém a estratégia antiga de descarregar cada importação em paralelo',()=>{
  assert.match(source,/rpc\('get_academic_history_import_report'\)/);
  assert.doesNotMatch(source,/Promise\.all\(\[\.\.\.new Set\(ids\)\]\.map\(id=>getImport\(id\)\)\)/);
});


test('RPC agregada mantém invoker, valida administrador e restringe EXECUTE',()=>{
  assert.match(migration,/security invoker/i);
  assert.match(migration,/auth\.uid\(\) is null or not private\.can_manage_academic_history\(\)/i);
  assert.match(migration,/revoke all on function public\.get_academic_history_import_report\(\) from public, anon/i);
  assert.match(migration,/grant execute on function public\.get_academic_history_import_report\(\) to authenticated/i);
  assert.match(migration,/jsonb_agg\(jsonb_build_object/i);
  assert.doesNotMatch(migration,/jsonb_agg\(to_jsonb\(r\)/i);
});
