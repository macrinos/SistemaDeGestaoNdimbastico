const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const importador=require('../js/sge-import-modelo.js');
const app=fs.readFileSync(path.join(__dirname,'../js/app.js'),'utf8').replace(/\r\n/g,'\n');
const ctx={window:{}};
vm.runInNewContext(app.slice(app.indexOf('function _sgeRosterExplicitOrderValue'),app.indexOf('async function _sgeMoverAlunoNaLista')),ctx);
const al=(id,ordem,processo)=>({id,_ordemLista:ordem,processo,classe:'7',turma:'A',anoLectivo:'2025/2026'});

test('a ordem da lista prevalece sobre o nº de processo',()=>{
  const r=ctx.window.sgeOrdenarAlunosPorLista([al('b',2,'1'),al('c',3,''),al('a',1,'900')]);
  assert.deepStrictEqual(Array.from(r,a=>a.id),['a','b','c']);
});
test('o importador segue a coluna Nº e, se repetida, a ordem das linhas',()=>{
  const ids=l=>importador.ordenarComoNoExcel(l).map(a=>a.id);
  assert.deepStrictEqual(ids([{id:'b',ord:2},{id:'a',ord:1}]),['a','b']);
  assert.deepStrictEqual(ids([{id:'x',ord:1},{id:'y',ord:2},{id:'z',ord:1}]),['x','y','z']);
});
test('numerarTurma põe os alunos do ficheiro em 1..n e os restantes no fim',()=>{
  const turma=[{id:'extra'},{id:'b'},{id:'a'}];
  importador.numerarTurma(turma,['a','b']);
  assert.deepStrictEqual(turma.map(a=>a._ordemLista),[3,2,1]);
});
