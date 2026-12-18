const test = require('node:test');
const assert = require('node:assert/strict');
const matching = require('../js/academic-history-matching.js');
const operationalXlsm = require('../js/academic-operational-xlsm.js');
global.window = { AcademicHistoryMatching: matching };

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
test('abreviatura por inicial exige pelo menos dois componentes coincidentes',()=>{
 const r=matching.evaluateMatch({name:'Joao M Costa'},[{id:'1',name:'Joao Manuel Costa'}]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.candidates[0].comparison.abbreviatedTokens.length,1);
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
test('matrícula exacta associa aluno mesmo com pequena variação no nome',()=>{
 const r=matching.evaluateMatch({name:'Ana Paula Silva',enrollment_number:'MAT-2025-001'},[
  {id:'1',name:'Ana P. Silva',matricula:'MAT-2025-001',processo:'P-001'}
 ]);
 assert.equal(r.decision,'auto_link');
 assert.equal(r.reason,'exact_enrollment_number');
 assert.equal(r.student.id,'1');
});
test('matrícula divergente impede associação automática por nome exacto',()=>{
 const r=matching.evaluateMatch({name:'Ana Paula Silva',enrollment_number:'MAT-NEW'},[
  {id:'1',name:'Ana Paula Silva',matricula:'MAT-OLD'}
 ]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.reason,'enrollment_number_conflict');
});
test('matrícula duplicada exige revisão manual',()=>{
 const r=matching.evaluateMatch({name:'Ana Paula Silva',enrollment_number:'MAT-001'},[
  {id:'1',name:'Ana Paula Silva',matricula:'MAT-001'},
  {id:'2',name:'Ana Paula Silva',matricula:'MAT-001'}
 ]);
 assert.equal(r.decision,'manual_review');
 assert.equal(r.reason,'duplicate_enrollment_numbers');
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


test('nome exacto com número de processo divergente exige revisão', () => {
 const r=matching.evaluateMatch(
  {name:'Ana Maria Silva',process_number:'PROC-001'},
  [{id:'1',name:'Silva Ana Maria',process_number:'PROC-002'}]
 );
 assert.equal(r.decision,'manual_review');
 assert.equal(r.reason,'process_number_conflict');
});

test('nome exacto com data de nascimento divergente exige revisão', () => {
 const r=matching.evaluateMatch(
  {name:'Ana Maria Silva',birth_date:'2009-03-12'},
  [{id:'1',name:'Ana Maria Silva',birth_date:'2010-03-12'}]
 );
 assert.equal(r.decision,'manual_review');
 assert.equal(r.reason,'birth_date_conflict');
});

test('nome exacto com sexo divergente exige revisão', () => {
 const r=matching.evaluateMatch(
  {name:'Ana Maria Silva',sex:'F'},
  [{id:'1',name:'Ana Maria Silva',sex:'M'}]
 );
 assert.equal(r.decision,'manual_review');
 assert.equal(r.reason,'sex_conflict');
});

test('número de processo e data compatíveis permitem associação exacta', () => {
 const r=matching.evaluateMatch(
  {name:'Ana Maria Silva',process_number:'PROC-001',birth_date:'12/03/2009',sex:'F'},
  [{id:'1',name:'Silva Ana Maria',process_number:'PROC-001',birth_date:'2009-03-12',sex:'F'}]
 );
 assert.equal(r.decision,'auto_link');
 assert.equal(r.student.id,'1');
});


test('normaliza valores textuais de sexo sem criar falso conflito', () => {
 const r=matching.evaluateMatch(
  {name:'Ana Maria Silva',sex:'F'},
  [{id:'1',name:'Ana Maria Silva',sexo:'Feminino'}]
 );
 assert.equal(r.decision,'auto_link');
});


test('fixture operacional fictícia respeita o contrato local e o envelope Supabase',()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/operational-student-roster.json'),'utf8'));
 assert.equal(fixture.local_records[0].id,'mat-2024-001');
 assert.equal(fixture.local_records[0].anoLectivo,'2024/2025');
 assert.equal(fixture.supabase_rows[0].data.nome,'Ana Maria Silva');
 const unwrapped=matching.unwrapCurrentStudentRecord(fixture.supabase_rows[0]);
 assert.equal(unwrapped.id,'mat-2024-001');
 assert.equal(unwrapped.nome,'Ana Maria Silva');
});

test('casos de identidade da fixture fictícia produzem a decisão esperada',()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/operational-student-roster.json'),'utf8'));
 const roster2024=fixture.local_records.filter(student=>student.anoLectivo==='2024/2025').map(student=>({...student,name:student.nome,process_number:student.processo,birth_date:student.dnasc,sex:student.sexo}));
 for(const item of fixture.source_identity_cases){
  const result=matching.evaluateMatch(item,roster2024);
  assert.equal(result.decision,item.expected,item.name+' / '+item.process_number);
 }
});

test('mudança de classe e turma mantém a mesma identidade mestre entre anos',()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/operational-student-roster.json'),'utf8'));
 const first=fixture.local_records.find(x=>x.id==='mat-2024-001');
 const next=fixture.local_records.find(x=>x.id==='mat-2025-001');
 assert.notEqual(first.id,next.id);
 assert.notEqual(first.classe,next.classe);
 assert.notEqual(first.turma,next.turma);
 assert.equal(first.masterId,next.masterId);
});


test('não considera candidato de classe incompatível na transição do ano anterior',()=>{
 const result=operationalXlsm.matchStudents([
  {source_full_name:'João Manuel Silva',source_class_code:'7',source_school_year:'2025/2026'}
 ],[
  {id:'old-8',nome:'João Manuel Costa',classe:'8.ª Classe',anoLectivo:'2024/2025'}
 ],[]);
 assert.equal(result[0].match_status,'new_student');
 assert.equal(result[0].match_candidates,undefined);
});

test('mantém em revisão candidato parcial da classe anterior compatível',()=>{
 const result=operationalXlsm.matchStudents([
  {source_full_name:'João Manuel Silva',source_class_code:'8',source_school_year:'2025/2026'}
 ],[
  {id:'old-7',nome:'João Manuel Costa',classe:'7.ª Classe',anoLectivo:'2024/2025',final_status:'aprovado'}
 ],[]);
 assert.equal(result[0].match_status,'manual_review');
 assert.equal(result[0].match_candidates[0].id,'old-7');
});

test('não cruza classes diferentes dentro do mesmo ano lectivo',()=>{
 const result=operationalXlsm.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'7',source_school_year:'2025/2026'}
 ],[
  {id:'same-year-8',nome:'Ana Maria Silva',classe:'8.ª Classe',anoLectivo:'2025/2026'}
 ],[]);
 assert.equal(result[0].match_status,'new_student');
});

test('permite transição do 1.º EJA para o 2.º EJA',()=>{
 const result=operationalXlsm.matchStudents([
  {source_full_name:'Ana Maria Silva',source_class_code:'EJA2',source_school_year:'2025/2026'}
 ],[
  {id:'eja1',nome:'Ana Maria Costa',classe:'1.º Ano EJA',anoLectivo:'2024/2025',final_status:'aprovado'}
 ],[]);
 assert.equal(result[0].match_status,'manual_review');
 assert.equal(result[0].match_candidates[0].id,'eja1');
});
