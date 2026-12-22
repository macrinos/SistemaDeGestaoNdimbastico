const test = require('node:test');
const assert = require('node:assert/strict');
const matching = require('../js/academic-history-matching.js');

test('normaliza acentos, caixa e espaços no nome', () => {
 assert.equal(matching.normalizeStudentName(' João   da Conceição '),'JOAO DA CONCEICAO');
});
test('todos os nomes iguais avançam automaticamente, mesmo com ordem diferente',()=>{
 const r=matching.evaluateMatch({name:'Maria Joaquina Costa'},[{id:'1',name:'Costa Maria Joaquina'}]);
 assert.equal(r.decision,'auto_link');
 assert.equal(r.student.id,'1');
});
test('dois nomes iguais em nomes de comprimentos diferentes exigem revisão',()=>{
 const r=matching.evaluateMatch({name:'Maria Joaquina Costa'},[{id:'1',name:'Maria Costa'}]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.candidates.length,1);
});
test('três nomes coincidentes com um nome adicional exigem revisão',()=>{
 const r=matching.evaluateMatch({name:'Ana Paula Maria Silva'},[{id:'1',name:'Ana Paula Silva'}]);
 assert.equal(r.decision,'manual_review');
});
test('correspondência integral prevalece sobre candidato parcial com três de quatro nomes',()=>{
 const r=matching.evaluateMatch({name:'Ana Paula Maria Silva'},[
  {id:'parcial',name:'Ana Paula Maria Sousa'},
  {id:'exacto',name:'Silva Ana Maria Paula'}
 ]);
 assert.equal(r.decision,'auto_link');
 assert.equal(r.student.id,'exacto');
 assert.equal(r.reason,'exact_unique_name');
});
test('abreviatura por inicial compatível é a mesma pessoa e não vai para revisão',()=>{
 const r=matching.evaluateMatch({name:'Macrino Gregório N. Salvador'},[{id:'1',name:'Macrino Gregório Ndimba Salvador'}]);
 assert.equal(r.decision,'auto_link');
 assert.equal(r.reason,'equivalent_unique_name');
 assert.equal(r.student.id,'1');
});
test('um único erro de escrita é a mesma pessoa; partículas são ignoradas',()=>{
 const r=matching.evaluateMatch({name:'Ana maria di Carvalo'},[{id:'1',name:'Ana Maria de Carvalho'}]);
 assert.equal(r.decision,'auto_link');
 const p=matching.evaluateMatch({name:'João Manuel da Silva'},[{id:'2',name:'João Manuel Silva'}]);
 assert.equal(p.decision,'auto_link');
});
test('erros de escrita em dois ou mais nomes exigem revisão',()=>{
 const r=matching.evaluateMatch({name:'Ana Mria Carvalo'},[{id:'1',name:'Ana Maria Carvalho'}]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.candidates.length,1);
});
test('abreviatura mais erro de escrita no mesmo nome exige revisão',()=>{
 const r=matching.evaluateMatch({name:'Ana M. Carvalo'},[{id:'1',name:'Ana Maria Carvalho'}]);
 assert.equal(r.decision,'manual_review');
});
test('irmãos com apelidos iguais e primeiros nomes diferentes nunca são candidatos',()=>{
 const roster=[{id:'1',name:'Fabião Ernesto Ndimba Salvador'}];
 assert.equal(matching.evaluateMatch({name:'Macrino Gregório Ndimba Salvador'},roster).decision,'no_candidate');
 assert.equal(matching.evaluateMatch({name:'Estevão Manuel Silva'},[{id:'2',name:'Lara Manuel Silva'}]).decision,'no_candidate');
});
test('casos complexos com o mesmo primeiro nome vão para revisão',()=>{
 const r=matching.evaluateMatch({name:'Jairo Jessé'},[{id:'1',name:'Jairo Bernardo Jessé'}]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.candidates[0].student.id,'1');
});
test('primeiros nomes parecidos mas diferentes nunca são a mesma pessoa nem candidatos (Marta/Maria)',()=>{
 const r=matching.evaluateMatch({name:'Marta Silva Costa'},[{id:'1',name:'Maria Silva Costa'}]);
 assert.equal(r.decision,'no_candidate');
 assert.equal(r.candidates.length,0);
 assert.equal(matching.compareNames('Marta Silva Costa','Maria Silva Costa').kind,'different');
});
test('várias pessoas equivalentes exigem revisão e a exacta tem prioridade',()=>{
 const two=matching.evaluateMatch({name:'Ana Maria Carvalho'},[{id:'1',name:'Ana Maria Carvalo'},{id:'2',name:'Ana Maria Carvalhu'}]);
 assert.equal(two.decision,'manual_review');
 assert.equal(two.reason,'ambiguous_equivalent_names');
 const exact=matching.evaluateMatch({name:'Ana Maria Carvalho'},[{id:'1',name:'Ana Maria Carvalo'},{id:'3',name:'Ana Maria Carvalho'}]);
 assert.equal(exact.decision,'auto_link');
 assert.equal(exact.student.id,'3');
});
test('menos de dois nomes coincidentes não apresenta candidato',()=>{
 for(const candidate of ['Ana Teresa Nunes','Maria Costa','Paulo Silva']){
  const r=matching.evaluateMatch({name:'Ana Paula Silva'},[{id:'1',name:candidate}]);
  assert.equal(r.decision,'no_candidate',candidate);
  assert.equal(r.candidates.length,0);
 }
});
test('homónimos integrais exigem revisão',()=>{
 const r=matching.evaluateMatch({name:'Carlos Alberto'},[{id:'1',name:'Carlos Alberto'},{id:'2',name:'Alberto Carlos'}]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.reason,'duplicate_exact_names');
});
test('um único nome coincidente não basta, mesmo quando é igual',()=>{
 const r=matching.evaluateMatch({name:'Salvador'},[{id:'1',name:'Salvador'}]);
 assert.equal(r.decision,'no_candidate');
});
test('nome em falta bloqueia associação',()=>{
 const r=matching.evaluateMatch({name:''},[]);
 assert.equal(r.decision,'manual_review');
});


test('aluno ausente da lista actual é ignorado mesmo que exista identidade histórica antiga',()=>{
 const history={decision:'auto_link',student:{id:'hist-1'}};
 const current={decision:'no_candidate',candidates:[]};
 assert.deepEqual(matching.resolveIdentityDecision(history,current),{
  action:'ignore',reason:'no_match_in_current_roster'
 });
});
test('aluno ausente em ambas as fontes é ignorado sem revisão',()=>{
 const none={decision:'no_candidate',candidates:[]};
 assert.deepEqual(matching.resolveIdentityDecision(none,none),{
  action:'ignore',reason:'no_match_in_current_roster'
 });
});
test('candidato parcial histórico é ignorado se o aluno não consta da lista actual',()=>{
 const none={decision:'no_candidate',candidates:[]};
 const partial={decision:'manual_review',candidates:[{student:{id:'1'}}]};
 assert.equal(matching.resolveIdentityDecision(partial,none).action,'ignore');
});
test('correspondência parcial na lista actual continua a exigir revisão',()=>{
 const none={decision:'no_candidate',candidates:[]};
 const partial={decision:'manual_review',candidates:[{student:{id:'1'}}]};
 assert.equal(matching.resolveIdentityDecision(none,partial).action,'review');
});


test('nome exacto e único na lista actual prevalece sobre candidato histórico parcial',()=>{
 const history={decision:'manual_review',candidates:[{student:{id:'h1'}}]};
 const current={decision:'auto_link',student:{id:'c1'}};
 const r=matching.resolveIdentityDecision(history,current);
 assert.equal(r.action,'auto_link_current');
 assert.equal(r.student.id,'c1');
});
test('identidade só histórica nunca gera associação automática',()=>{
 const history={decision:'auto_link',student:{id:'h1'}};
 assert.notEqual(matching.resolveIdentityDecision(history,undefined).action,'auto_link_history');
 assert.equal(matching.resolveIdentityDecision(history,undefined).action,'review');
});
test('identidade histórica sem aluno correspondente no sistema actual nunca é importada',()=>{
 const history={decision:'auto_link',student:{id:'h1'}};
 const current={decision:'no_candidate',candidates:[]};
 assert.equal(matching.resolveIdentityDecision(history,current).action,'ignore');
});
test('homónimos exactos na lista actual continuam em revisão',()=>{
 const history={decision:'no_candidate',candidates:[]};
 const current={decision:'manual_review',reason:'duplicate_exact_names',candidates:[{student:{id:'1'}},{student:{id:'2'}}]};
 assert.equal(matching.resolveIdentityDecision(history,current).action,'review');
});

test('desembrulha aluno guardado na coluna JSONB data do Supabase',()=>{
 const r=matching.unwrapCurrentStudentRecord({id:'sup-1',data:{nome:'Ana Maria Silva',anoLectivo:'2026/2027',classe:'8'}});
 assert.deepEqual(r,{id:'sup-1',nome:'Ana Maria Silva',anoLectivo:'2026/2027',classe:'8'});
});
test('aceita registo local já achatado e ignora linha remota inválida',()=>{
 assert.deepEqual(matching.unwrapCurrentStudentRecord({id:'loc-1',nome:'João Costa'}),{id:'loc-1',nome:'João Costa'});
 assert.equal(matching.unwrapCurrentStudentRecord({data:{nome:'Sem ID'}}),null);
});

test('lista actual incompleta nunca transforma ausência local em rejeição automática',()=>{
 const none={decision:'no_candidate',candidates:[]};
 const unavailable={decision:'unavailable',reason:'current_roster_not_fully_loaded',candidates:[]};
 assert.equal(matching.resolveIdentityDecision(none,unavailable).action,'review');
});

test('associa o contexto RPC às linhas guardadas através de row_id',()=>{
 const parsed=[
  {source_sheet:'Pauta Final',source_row:17,source_full_name:'Abel Fernando Vissapa Severino'},
  {source_sheet:'Pauta Final',source_row:18,source_full_name:'Adelino Jorge Bernabé Pena'}
 ];
 const stored=[
  {id:'row-abel',source_sheet:'Pauta Final',source_row:17,match_status:'candidate'},
  {id:'row-adelino',source_sheet:'Pauta Final',source_row:18,match_status:'candidate'}
 ];
 // A resposta real do RPC não contém source_sheet nem source_row.
 const rpcRows=[
  {row_id:'row-abel',candidates:[],duplicates:[]},
  {row_id:'row-adelino',candidates:[],duplicates:[]}
 ];
 const mapped=matching.mapImportReviewContext(parsed,stored,rpcRows);
 assert.equal(mapped[0].context.row_id,'row-abel');
 assert.equal(mapped[1].context.row_id,'row-adelino');
 assert.equal(mapped[0].source.source_full_name,'Abel Fernando Vissapa Severino');
});
test('não associa contexto de uma linha a outra quando falta correspondência de origem',()=>{
 const mapped=matching.mapImportReviewContext(
  [{source_sheet:'Pauta Final',source_row:17}],
  [{id:'row-1',source_sheet:'Pauta Final',source_row:18}],
  [{row_id:'row-1',candidates:[],duplicates:[]}]
 );
 assert.equal(mapped[0].context,null);
});
