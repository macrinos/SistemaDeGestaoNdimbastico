'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Import=require('../js/academic-operational-import.js');
const row=(overrides={})=>({
 source_full_name:'Ana Maria',source_name_normalized:'ANA MARIA',source_order_number:'1',
 source_process_number:'P001',source_age:14,source_sex:'F',source_birth_date:'2012-01-02',
 source_identity_status:'unique_name',match_status:'new_student',foreign_language:'Inglês',
 mini_grades:[
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MAC1',grade_value:10,source_grade_value:10,source_sheet:'Matemática',source_cell:'H16'},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'NPT1',grade_value:12,source_grade_value:12,source_sheet:'Matemática',source_cell:'I16'},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',grade_value:11,source_grade_value:11,source_sheet:'Matemática',source_cell:'J16'},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT2',grade_value:12,source_grade_value:12,source_sheet:'Matemática',source_cell:'K16'},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT3',grade_value:13,source_grade_value:13,source_sheet:'Matemática',source_cell:'L16'}
 ],
 final_grades:[
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',grade_value:11},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT2',grade_value:12},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT3',grade_value:13},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MFD',grade_value:12}
 ],
 reconciliation:{summary:{review:0},corrected_mini_grades:[]},
 diagnostics:{has_final:true,has_mini:true},
 ...overrides
});
const workbook=(students=[row()],meta={})=>({fileName:'7.ª Classe A - Tarde 2024 a 2025.xlsm',parsed:{
 read_only:true,metadata:{source_school_year:'2024/2025',source_class_code:'7',source_group:'A',source_shift:'Tarde',...meta},students
}});
test('roster_reconcile preserva ID actual, liga ao ano anterior e não prepara classificações',()=>{
 const current={id:'current-8',masterId:'master-1',nome:'Ana Maria',classe:'8',turma:'B',anoLectivo:'2025/2026',academic_student_id:'academic-1',previous_student_id:'prior-7'};
 const prior={id:'prior-7',masterId:'master-1',nome:'Ana Maria',classe:'7',turma:'A',anoLectivo:'2024/2025',academic_student_id:'academic-1'};
 const workbooks=[{fileName:'8B_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'8',source_group:'B',source_shift:'Manhã'},
  students:[{source_full_name:'Ana Maria',source_order_number:'3',source_enrollment_number:'MAT-001',source_process_number:'P-001',
   source_birth_date:'2012-01-02',source_sex:'F',foreign_language:'ingles',match_status:'auto_matched',matched_student_id:'current-8',
   matched_scope:'current_year',source_row:16,source_sheet:'Lista dos alunos'}]}}];
 const p=Import.buildRosterPreview({workbooks,existingStudents:[current,prior],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.current_updates,1);
 assert.equal(p.students[0].student.id,'current-8');
 assert.equal(p.payload.students[0].existing_current_student_id,'current-8');
 assert.equal(p.payload.students[0].matched_previous_student_id,'prior-7');
 assert.equal(Object.hasOwn(p.payload.students[0],'notes'),false);
 assert.equal(p.students[0].student.academicRosterReview,undefined);
});
test('UUID do vínculo académico não é enviado como masterId legado',()=>{
 const current={id:'current-legacy',academic_student_id:'00000000-0000-4000-8000-000000000001',
  nome:'Ana Maria Silva',classe:'8',class_code:'8',turma:'A',anoLectivo:'2025/2026',school_year:'2025/2026'};
 const book={fileName:'8A_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'8',source_group:'A',source_shift:'Manhã'},
  students:[{source_full_name:'Ana Maria Silva',source_order_number:'1',match_status:'auto_matched',
   matched_student_id:'current-legacy',matched_scope:'current_year',source_row:16,source_sheet:'Lista dos alunos'}]}};
 const p=Import.buildRosterPreview({workbooks:[book],existingStudents:[current],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.students[0].student.id,'current-legacy');
 assert.equal(p.students[0].student.masterId,'');
});
test('IDs e fingerprint do roster mantêm-se estáveis entre pré-visualizações',()=>{
 const workbook={fileName:'7A_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'7',source_group:'A',source_shift:'Manhã'},
  students:[{source_full_name:'Carla Nova',source_order_number:'4',source_enrollment_number:'MAT-004',source_process_number:'P-004',
   source_birth_date:'2012-04-03',source_sex:'F',match_status:'new_student',source_row:19,source_sheet:'Lista dos alunos'}]}};
 const first=Import.buildRosterPreview({workbooks:[workbook],existingStudents:[],schoolYear:'2025/2026',isFirstOperationalYear:false});
 const second=Import.buildRosterPreview({workbooks:[workbook],existingStudents:[],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(first.students[0].student.id,second.students[0].student.id);
 assert.equal(first.payload.fingerprint,second.payload.fingerprint);
 assert.notEqual(first.payload.batch_id,second.payload.batch_id);
});
test('roster_reconcile marca repetente e incrementa a tentativa sem copiar notas',()=>{
 const previous={id:'prior-repeat',masterId:'master-repeat',nome:'Bento Silva',classe:'7',turma:'A',anoLectivo:'2024/2025',
  class_code:'7',final_status:'reprovado',attempt_number:1,matricula:'MAT-002',processo:'P-002'};
 const workbooks=[{fileName:'7B_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'7',source_group:'B',source_shift:'Tarde'},
  students:[{source_full_name:'Bento Silva',source_order_number:'2',source_enrollment_number:'MAT-002',source_process_number:'P-002',
   match_status:'auto_matched',matched_student_id:'prior-repeat',matched_scope:'previous_year',source_row:17,source_sheet:'Lista dos alunos'}]}}];
 const p=Import.buildRosterPreview({workbooks,existingStudents:[previous],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.students[0].student.repetente,true);
 assert.equal(p.students[0].student.vez,'2ª');
 assert.equal(p.payload.students[0].matched_previous_student_id,'prior-repeat');
 assert.equal(Object.hasOwn(p.payload.students[0],'notes'),false);
});
test('linhas em revisão manual permanecem visíveis e podem ser confirmadas com aviso de progressão',()=>{
 const previous={id:'failed-previous',masterId:'master-failed',nome:'Bento Silva',classe:'7',class_code:'7',turma:'A',
  anoLectivo:'2024/2025',school_year:'2024/2025',final_status:'reprovado',attempt_number:1,matricula:'MAT-002',processo:'P-002'};
 const row={source_full_name:'Bento Silva',source_order_number:'2',source_enrollment_number:'MAT-002',
  source_process_number:'P-002',match_status:'manual_review',matched_scope:'previous_year',
  match_candidates:[{id:'failed-previous',name:'Bento Silva',class_code:'7',match_scope:'previous_year',requires_transition_review:true}],
  match_reason:'failed_student_appears_promoted',requires_transition_review:true,source_row:17,source_sheet:'Lista dos alunos'};
 const book={fileName:'8B_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'8',source_group:'B',source_shift:'Tarde'},students:[row]}};
 const first=Import.buildRosterPreview({workbooks:[book],existingStudents:[previous],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(first.students.length,1,'A linha em revisão deve continuar visível na grelha.');
 assert.equal(first.students[0].match_status,'manual_review');
 assert.equal(first.can_commit,true,'A ambiguidade individual deve ficar pendente sem bloquear os restantes alunos.');
 assert.equal(first.summary.pending_review,1);
 assert.ok(first.payload.students[0].source.match_candidates.length===1);
 assert.match(first.payload.students[0].admin_review_reason,/IDENTITY_REVIEW_REQUIRED/);
 row.match_status='reviewed_candidate';row.matched_student_id='failed-previous';row.matched_scope='previous_year';
 const confirmed=Import.buildRosterPreview({workbooks:[book],existingStudents:[previous],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(confirmed.can_commit,true,'A escolha administrativa explícita pode prosseguir com aviso.');
 assert.equal(confirmed.students[0].requires_transition_review,true);
 assert.ok(confirmed.warnings.some(w=>w.code==='failed_student_appears_promoted'));
});
test('roster_reconcile envia associação a classe não permitida para revisão administrativa',()=>{
 const previous={id:'wrong-class',masterId:'master-wrong',nome:'Ana Maria Silva',classe:'6',class_code:'6',turma:'A',
  anoLectivo:'2024/2025',school_year:'2024/2025',final_status:'aprovado',attempt_number:1,matricula:'MAT-006',processo:'P-006'};
 const workbooks=[{fileName:'8B_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'8',source_group:'B',source_shift:'Tarde'},
  students:[{source_full_name:'Ana Maria Silva',source_order_number:'2',source_enrollment_number:'MAT-006',source_process_number:'P-006',
   match_status:'reviewed_candidate',matched_student_id:'wrong-class',matched_scope:'previous_year',source_row:17,source_sheet:'Lista dos alunos'}]}}];
 const p=Import.buildRosterPreview({workbooks,existingStudents:[previous],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.pending_review,1);
 assert.equal(p.students[0].match_status,'manual_review');
 assert.ok(p.warnings.some(w=>w.code==='identity_pending_review'));
});
test('roster_reconcile envia candidatos fora do ano imediatamente anterior para revisão',()=>{
 const candidate={id:'old-7',masterId:'old-master',nome:'João Silva',classe:'7',anoLectivo:'2023/2024',school_year:'2023/2024'};
 const workbooks=[{fileName:'8A_2025-2026.xlsx',parsed:{read_only:true,metadata:{source_school_year:'2025/2026',source_class_code:'8',source_group:'A',source_shift:'Manhã'},
  students:[{source_full_name:'João Silva',source_order_number:'1',match_status:'auto_matched',matched_student_id:'old-7',
   matched_scope:'previous_year',source_row:16,source_sheet:'Lista dos alunos'}]}}];
 const p=Import.buildRosterPreview({workbooks,existingStudents:[candidate],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.pending_review,1);
 assert.equal(p.students[0].match_status,'manual_review');
 assert.ok(p.warnings.some(w=>w.code==='identity_pending_review'));
});
test('preserva associação confirmada e alerta Verificar Aluno para reprovado na classe seguinte',()=>{
 const source=row({match_status:'reviewed_candidate',matched_student_id:'prior-7',matched_identity_id:'master-7',requires_transition_review:true});
 const p=Import.buildPreview({workbooks:[workbook([source],{source_school_year:'2025/2026',source_class_code:'8',source_group:'B'})],
  schoolYear:'2025/2026',existingStudents:[{id:'prior-7',masterId:'master-7',nome:'Ana Maria',classe:'7',anoLectivo:'2024/2025'}]});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.needs_transition_review,1);
 assert.equal(p.summary.matched_students,1,'A associação confirmada conta mesmo quando a progressão aguarda revisão.');
 assert.equal(p.summary.importable_students,0);
 assert.equal(p.summary.pending_review,1);
 assert.equal(p.payload.students.length,0);
 assert.equal(p.payload.pending_review_students.length,1);
 assert.equal(p.payload.pending_review_students[0].item.student.masterId,'master-7');
 assert.equal(p.payload.pending_review_students[0].item.requires_transition_review,true);
 assert.equal(p.warnings.some(w=>w.code==='failed_student_appears_promoted'),true);
 assert.equal(p.students[0].student.masterId,'master-7');
 assert.equal(p.students[0].student.academicRosterReview,'VERIFICAR ALUNO');
 assert.equal(p.payload.pending_review_students[0].item.requires_transition_review,true);
});
test('pré-visualiza e prepara aluno, matrícula e notas sem gravar',()=>{
 const p=Import.buildPreview({workbooks:[workbook()],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);assert.equal(p.summary.students,1);assert.equal(p.summary.notes,1);
 const s=p.students[0].student,n=p.students[0].notes[0];
 assert.equal(s.classe,'7');assert.equal(s.turma,'A');assert.equal(s.anoLectivo,'2024/2025');
 assert.equal(s.sexo,'F');assert.equal(s.idadeFicheiro,14);
 assert.equal(n.mac1,10);assert.equal(n.npt1,12);assert.equal(n.mt1,11);
 assert.equal(n.id,Import.noteId(s.id,'Matemática','2024/2025'));
});
test('associação existente cria nova matrícula mantendo masterId',()=>{
 const existing={id:'old-1',masterId:'master-1',nome:'Ana Maria',sexo:'F'};
 const source=row({match_status:'auto_matched',matched_student_id:'old-1',matched_identity_id:'master-1'});
 const p=Import.buildPreview({workbooks:[workbook([source])],existingStudents:[existing],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);assert.equal(p.students[0].student.masterId,'master-1');
 assert.notEqual(p.students[0].student.id,'old-1');
});
test('correspondência ambígua fica pendente sem bloquear a importação parcial',()=>{
 const p=Import.buildPreview({workbooks:[workbook([row({match_status:'manual_review',match_candidates:[{id:'x'}]})])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.importable_students,0);
 assert.equal(p.summary.pending_review,1);
 assert.equal(p.payload.pending_review_students.length,1);
 assert.ok(p.warnings.some(w=>w.code==='identity_pending_review'));
});
test('mantém correspondência ambígua visível na fila de revisão administrativa',()=>{
 const source=row({match_status:'manual_review',match_candidates:[{id:'existing-1',name:'Ana Maria'}]});
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.students.length,1);
 assert.equal(p.students[0].match_status,'manual_review');
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.pending_review,1);
 assert.equal(p.payload.pending_review_students[0].candidates[0].id,'existing-1');
 assert.equal(p.payload.students.length,0);
});
test('reconciliação sem classificação oficial correspondente fica pendente',()=>{
 const r=row({reconciliation:{summary:{review:1},results:[{discipline_code:'matematica',discipline_variant:'',grade_type:'MT1',status:'review_required_formula'}]},
  final_grades:row().final_grades.filter(g=>g.grade_type!=='MT1')});
 const p=Import.buildPreview({workbooks:[workbook([r])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.importable_students,0);
 assert.equal(p.summary.pending_review,1);
 assert.ok(p.payload.pending_review_students[0].reasons.some(reason=>reason.code==='grade_reconciliation_review'));
});
test('MFD oficial da Pauta Final prevalece sem arredondar MT intermédios',()=>{
 const r=row({final_grades:[{discipline_name:'Matemática',grade_type:'MT1',grade_value:11},{discipline_name:'Matemática',grade_type:'MT2',grade_value:12},{discipline_name:'Matemática',grade_type:'MT3',grade_value:13},{discipline_name:'Matemática',grade_type:'MFD',grade_value:15}]});
 const p=Import.buildPreview({workbooks:[workbook([r])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);assert.equal(p.students[0].notes[0]._officialMfd,15);
});

test('Pauta Final substitui divergência impossível e preserva Mini-Pauta na auditoria',()=>{
 const source=row({
  reconciliation:{summary:{review:1},results:[{discipline_code:'matematica',discipline_variant:'',grade_type:'MT1',status:'review_required_formula'}]},
  final_grades:[{discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',grade_value:14,source_grade_value:14,source_sheet:'Pauta Final',source_cell:'H16'},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT2',grade_value:12,source_grade_value:12},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT3',grade_value:13,source_grade_value:13},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MFD',grade_value:13,source_grade_value:13}]
 });
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 const note=p.students[0].notes[0];
 assert.equal(note.mt1,14);
 const official=note._sourceGrades.find(g=>g.grade_type==='MT1');
 assert.equal(official.grade_value,14);
 assert.equal(official.original_mini_value,11);
 assert.equal(official.authority,'final_pauta');
 assert.ok(note._importAudit.some(a=>a.kind==='official_final_override'&&a.grade_type==='MT1'&&a.mini_original_value===11&&a.official_value===14));
 assert.ok(p.warnings.some(w=>w.code==='official_final_authoritative'));
 assert.ok(p.payload.students[0].source.grade_audit.some(a=>a.grade_type==='MT1'));
});
test('classificação existente apenas na Pauta Final preenche lacuna Mini-Pauta e mantém auditoria',()=>{
 const source=row({
  mini_grades:row().mini_grades.filter(g=>g.grade_type!=='MT2'),
  reconciliation:{summary:{review:1},results:[{discipline_code:'matematica',discipline_variant:'',grade_type:'MT2',status:'missing_mini_grade'}]}
 });
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 const note=p.students[0].notes[0];
 assert.equal(note.mt2,12);
 const official=note._sourceGrades.find(g=>g.grade_type==='MT2');
 assert.equal(official.grade_value,12);
 assert.equal(official.original_mini_value,null);
 assert.ok(note._importAudit.some(a=>a.kind==='official_final_fills_missing_mini'&&a.grade_type==='MT2'));
});
test('Pauta Final permite preparar classificações quando a Mini-Pauta inteira está ausente',()=>{
 const source=row({mini_grades:[],reconciliation:{summary:{review:0},results:[]},diagnostics:{has_final:true,has_mini:false}});
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.ok(p.students[0].notes.length>0);
 assert.equal(p.students[0].notes[0].mt1,11);
 assert.ok(p.warnings.some(w=>w.code==='official_final_only'));
});
test('divergência sem classificação correspondente na Pauta Final fica em revisão individual',()=>{
 const source=row({reconciliation:{summary:{review:1},results:[{discipline_code:'matematica',discipline_variant:'',grade_type:'MT1',status:'review_required_formula'}]},
  final_grades:row().final_grades.filter(g=>g.grade_type!=='MT1')});
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.summary.pending_review,1);
 assert.ok(p.payload.pending_review_students[0].reasons.some(reason=>reason.code==='grade_reconciliation_review'));
});
test('aluno com Mini-Pautas sem linha na Pauta Final é incluído e fica assinalado',()=>{
 const r=row({final_grades:[],diagnostics:{has_final:false,has_mini:true}});
 const p=Import.buildPreview({workbooks:[workbook([r])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);assert.equal(p.students.length,1);
 assert.equal(p.students[0].notes[0].mt1,11);
 assert.ok(p.warnings.some(e=>e.code==='missing_final_row_included'));
 assert.ok(!p.errors.some(e=>e.code==='missing_final_row'));
 assert.equal(p.payload.students[0].source.final_row_present,false);
});
test('impede segunda importação do mesmo ano sem reversão prévia',()=>{
 const p=Import.buildPreview({workbooks:[workbook()],schoolYear:'2024/2025',existingYear:true});
 assert.equal(p.can_commit,false);assert.ok(p.errors.some(e=>e.code==='year_already_imported'));
});
test('ano divergente bloqueia confirmação',()=>{
 const p=Import.buildPreview({workbooks:[workbook()],schoolYear:'2025/2026'});
 assert.equal(p.can_commit,false);assert.ok(p.errors.some(e=>e.code==='year_mismatch'));
});
test('confirmação chama apenas RPC transaccional e não escreve directamente',async()=>{
 let call;const client={rpc:async(name,args)=>{call={name,args};return {data:{batch_id:'b1'},error:null};}};
 const p=Import.buildPreview({workbooks:[workbook()],schoolYear:'2024/2025'});
 const result=await Import.commitPreview(client,p);
 assert.equal(call.name,'sge_commit_operational_year_import');assert.equal(result.batch_id,'b1');
});
test('bloqueia chamada RPC quando preview tem erro estrutural',async()=>{
 let called=false;const client={rpc:async()=>{called=true;return {data:null,error:null};}};
 const p=Import.buildPreview({workbooks:[workbook()],schoolYear:'2025/2026'});
 assert.equal(p.can_commit,false);
 assert.ok(p.errors.some(error=>error.code==='year_mismatch'));
 await assert.rejects(()=>Import.commitPreview(client,p));
 assert.equal(called,false);
});
test('reversão chama RPC específica e não apaga registos no cliente',async()=>{
 let call;const client={rpc:async(name,args)=>{call={name,args};return {data:{rolled_back:true},error:null};}};
 const result=await Import.rollbackImport(client,'batch-1');
 assert.equal(call.name,'sge_rollback_operational_year_import');assert.equal(call.args.p_batch_id,'batch-1');
 assert.equal(result.rolled_back,true);
});


test('aluno repetente no ano seguinte mantém a mesma identidade e cria nova matrícula', () => {
 const previous={id:'student-2024',masterId:'academic-person-1',nome:'Ana Maria',processo:'P001'};
 const source=row({match_status:'auto_matched',matched_student_id:'student-2024',matched_identity_id:'academic-person-1'});
 const nextBook=workbook([source],{source_school_year:'2025/2026',source_class_code:'8',source_group:'B'});
 const p=Import.buildPreview({workbooks:[nextBook],existingStudents:[previous],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.students[0].student.masterId,'academic-person-1');
 assert.notEqual(p.students[0].student.id,'student-2024');
 assert.equal(p.students[0].student.classe,'8');
 assert.equal(p.students[0].student.turma,'B');
 assert.equal(p.students[0].student._operationalImport.matched_existing,true);
});

test('aluno repetente continua com identidade única mesmo que mude de turma', () => {
 const previous={id:'student-2024',masterId:'academic-person-1',nome:'Ana Maria',turma:'A',classe:'7'};
 const source=row({match_status:'auto_matched',matched_student_id:'student-2024',matched_identity_id:'academic-person-1'});
 const nextBook=workbook([source],{source_school_year:'2025/2026',source_class_code:'7',source_group:'B'});
 const p=Import.buildPreview({workbooks:[nextBook],existingStudents:[previous],schoolYear:'2025/2026',isFirstOperationalYear:false});
 assert.equal(p.can_commit,true);
 assert.equal(p.students[0].student.masterId,'academic-person-1');
 assert.equal(p.students[0].student.turma,'B');
});


test('mantém MFD, MF e REC como classificações distintas da Pauta Final',()=>{
 const source=row({final_grades:[
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',grade_value:11},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT2',grade_value:12},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT3',grade_value:13},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MFD',grade_value:12},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'NE',grade_value:14},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MF',grade_value:13},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'REC',grade_value:15}
 ]});
 const p=Import.buildPreview({workbooks:[workbook([source],{source_class_code:'9'})],schoolYear:'2024/2025'});
 const note=p.students[0].notes[0];
 assert.equal(note._officialMfd,12);
 assert.equal(note.mf,13);
 assert.equal(note.rec,15);
 assert.equal(note.ne,14);
});


test('desistente sem Pauta Final é ignorado e fica no relatório de auditoria',()=>{
 const source=row({source_status:'desistente',final_grades:[],diagnostics:{has_final:false,has_mini:true}});
 const p=Import.buildPreview({workbooks:[workbook([source,row({source_full_name:'Beatriz Manuel',source_name_normalized:'BEATRIZ MANUEL',source_order_number:'2',source_process_number:'P002'})])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.students.length,1);
 assert.equal(p.ignored_students.length,1);
 assert.equal(p.ignored_students[0].reason,'desistente');
 assert.ok(p.warnings.some(w=>w.code==='desistente_ignored'));
 assert.equal(p.payload.ignored_students.length,1);
});

test('aluno sem classificações numéricas é ignorado e reportado',()=>{
 const source=row({mini_grades:[],final_grades:[],diagnostics:{has_final:false,has_mini:false}});
 const p=Import.buildPreview({workbooks:[workbook([source,row({source_full_name:'Beatriz Manuel',source_name_normalized:'BEATRIZ MANUEL',source_order_number:'2',source_process_number:'P002'})])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.students.length,1);
 assert.equal(p.ignored_students[0].reason,'sem_classificacoes');
 assert.ok(p.warnings.some(w=>w.code==='student_without_grades_ignored'));
});

test('aluno com Mini-Pautas sem linha na Pauta Final mantém notas e pode integrar o ano',()=>{
 const source=row({final_grades:[],diagnostics:{has_final:false,has_mini:true}});
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.students.length,1);
 assert.equal(p.students[0].notes[0].mt1,11);
 assert.ok(p.warnings.some(e=>e.code==='missing_final_row_included'));
});
test('Pauta Final prevalece sobre uma indicação contraditória de desistente na lista',()=>{
 const source=row({source_status:'desistente',final_status:'aprovado',diagnostics:{has_final:true,has_mini:true}});
 const p=Import.buildPreview({workbooks:[workbook([source])],schoolYear:'2024/2025'});
 assert.equal(p.can_commit,true);
 assert.equal(p.students.length,1);
 assert.equal(p.ignored_students.length,0);
});


test('fingerprint inclui MFD e MF oficiais para distinguir alterações da Pauta Final',()=>{
 const make=value=>row({final_grades:[
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MFD',grade_value:value},
  {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MF',grade_value:value+1}
 ]});
 const first=Import.buildPreview({workbooks:[workbook([make(10)])],schoolYear:'2024/2025'});
 const second=Import.buildPreview({workbooks:[workbook([make(11)])],schoolYear:'2024/2025'});
 assert.notEqual(first.payload.fingerprint,second.payload.fingerprint);
});


test('fingerprint distingue associações manuais a identidades diferentes',()=>{
 const source=row({match_status:'auto_matched',matched_student_id:'old-a',matched_identity_id:'master-a'});
 const a=Import.buildPreview({workbooks:[workbook([source])],existingStudents:[{id:'old-a',masterId:'master-a',nome:source.source_full_name}],schoolYear:'2024/2025'});
 const other=row({match_status:'auto_matched',matched_student_id:'old-b',matched_identity_id:'master-b'});
 const b=Import.buildPreview({workbooks:[workbook([other])],existingStudents:[{id:'old-b',masterId:'master-b',nome:other.source_full_name}],schoolYear:'2024/2025'});
 assert.notEqual(a.payload.fingerprint,b.payload.fingerprint);
});
