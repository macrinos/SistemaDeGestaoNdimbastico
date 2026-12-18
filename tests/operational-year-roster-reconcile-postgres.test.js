'use strict';
const fs=require('node:fs');
const {Client}=require('pg');
const assert=require('node:assert/strict');
const db=new Client({connectionString:process.env.DATABASE_URL});
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const migrations=[
 'supabase/migrations/20261217100000_operational_year_import.sql',
 'supabase/migrations/20261217140000_flag_failed_student_advanced_enrollment.sql',
 'supabase/migrations/20261217150000_operational_year_roster_reconcile.sql',
 'supabase/migrations/20261217160000_operational_year_roster_partial_review.sql'
].map(path=>fs.readFileSync(path,'utf8'));
const admin='11111111-1111-4111-8111-111111111111';
function student({id,year,classCode,group='A',masterId='master-ana',name='Ana Maria Silva',flag=false}){
 return {id,masterId,nome:name,processo:'P-001',sexo:'F',dnasc:'2012-01-02',idadeFicheiro:14,
  classe:classCode,turma:group,periodo:'Manhã',lingua:'Inglês',anoLectivo:year,matricula:'MAT-001',vez:'1ª',
  ...(flag?{academicRosterReview:'VERIFICAR ALUNO'}:{})};
}
function payload({batch,year,items,fingerprint=batch}){
 const prior=String(Number(year.slice(0,4))-1)+'/'+year.slice(0,4);
 return {mode:'roster_reconcile',batch_id:batch,school_year:year,previous_school_year:prior,fingerprint,
  students:items,ignored_students:[]};
}
function item(s,{previous=null,current=null,flag=false,row=16}={}){
 return {student:s,source:{file:s.classe+'-'+s.turma+'.xlsx',sheet:'Lista dos alunos',row,order_number:'1'},
  matched_previous_student_id:previous,existing_current_student_id:current,
  match_status:previous?'auto_matched':current?'auto_matched':'new_student',requires_transition_review:flag,transition_review_approved:flag};
}
(async()=>{
 await db.connect();
 await db.query(fixture);
 for(const sql of migrations)await db.query(sql);
 await db.query("insert into auth.users(id) values($1)",[admin]);
 await db.query("insert into public.profiles(id,status,role) values($1,'active','admin')",[admin]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
 const reviewSecurity=await db.query(`
  select
   (select relrowsecurity from pg_class where oid='public.operational_year_roster_reconcile_pending_reviews'::regclass) as rls_enabled,
   has_table_privilege('authenticated','public.operational_year_roster_reconcile_pending_reviews','SELECT') as authenticated_can_read,
   has_table_privilege('anon','public.operational_year_roster_reconcile_pending_reviews','SELECT') as anon_can_read,
   has_function_privilege('authenticated','public.sge_resolve_operational_year_roster_review(text,uuid,jsonb)','EXECUTE') as authenticated_can_resolve,
   has_function_privilege('anon','public.sge_resolve_operational_year_roster_review(text,uuid,jsonb)','EXECUTE') as anon_can_resolve
 `);
 assert.equal(reviewSecurity.rows[0].rls_enabled,true);
 assert.equal(reviewSecurity.rows[0].authenticated_can_read,true);
 assert.equal(reviewSecurity.rows[0].anon_can_read,false);
 assert.equal(reviewSecurity.rows[0].authenticated_can_resolve,true);
 assert.equal(reviewSecurity.rows[0].anon_can_resolve,false);
 await db.query("insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code) values('regular-7-roster','7a','regular','7'),('regular-8-roster','8a','regular','8')");

 // Ano inicial: cria identidade, link, matrícula e aluno, sem qualquer nota.
 const bentoFirst=student({id:'roster-stu-2024-bento',year:'2024/2025',classCode:'7',name:'Bento Silva'});
 bentoFirst.masterId='master-bento';bentoFirst.processo='P-002';bentoFirst.matricula='MAT-002';
 const charlieFirst=student({id:'roster-stu-2024-charlie',year:'2024/2025',classCode:'7',name:'Carlos Manuel'});
 charlieFirst.masterId='master-charlie';charlieFirst.processo='P-003';charlieFirst.matricula='MAT-003';
 const first=payload({batch:'roster-2024',year:'2024/2025',items:[
  item(student({id:'roster-stu-2024',year:'2024/2025',classCode:'7'})),
  item(bentoFirst,{row:17}),item(charlieFirst,{row:18})
 ]});
 const firstResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(first)]);
 assert.equal(firstResult.rows[0].result.status,'committed');
 assert.equal(firstResult.rows[0].result.students_created,3);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_student_links where current_school_year='2024/2025'")).rows[0].n,3);
 assert.ok((await db.query("select 1 from public.academic_history_student_links where current_student_id='roster-stu-2024-bento' and current_school_year='2024/2025'")).rowCount===1);
 assert.equal((await db.query("select count(*)::int n from public.notas")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades")).rows[0].n,0);
 const firstEnrollment=(await db.query("select id,academic_student_id from public.academic_history_enrollments where school_year='2024/2025' and academic_student_id=(select academic_student_id from public.academic_history_student_links where current_student_id='roster-stu-2024')")).rows[0];
 const repeaterPrevious=(await db.query("select id,academic_student_id from public.academic_history_enrollments where school_year='2024/2025' and academic_student_id=(select academic_student_id from public.academic_history_student_links where current_student_id='roster-stu-2024-bento')")).rows[0];
 await db.query("update public.academic_history_enrollments set final_status='reprovado' where id=any($1::uuid[])",[[firstEnrollment.id,repeaterPrevious.id]]);
 await db.query("insert into public.academic_history_grades(enrollment_id,discipline_code,discipline_name,grade_type,grade_value) values($1,'matematica','Matemática','MT1',8)",[firstEnrollment.id]);

 // Reparar um link central em falta num aluno já existente no ano de destino.
 const originalLink=(await db.query("select id from public.academic_history_student_links where current_student_id='roster-stu-2024'")).rows[0];
 await db.query("delete from public.academic_history_student_links where id=$1",[originalLink.id]);
 const repair=payload({batch:'roster-2024-link-repair',year:'2024/2025',
  items:[item(student({id:'roster-stu-2024',year:'2024/2025',classCode:'7'}),{current:'roster-stu-2024'})]});
 const repaired=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(repair)]);
 assert.equal(repaired.rows[0].result.status,'committed');
 const repairedLink=(await db.query("select academic_student_id from public.academic_history_student_links where current_student_id='roster-stu-2024'")).rows[0];
 assert.equal(repairedLink.academic_student_id,firstEnrollment.academic_student_id,'A identidade central existente deve ser reutilizada.');
 const repairRollback=await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2024-link-repair') result");
 assert.equal(repairRollback.rows[0].result.status,'rolled_back');
 assert.equal((await db.query("select count(*)::int n from public.academic_history_student_links where current_student_id='roster-stu-2024'")).rows[0].n,0);
 await db.query("insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method) values($1,'roster-stu-2024','2024/2025',$2,'manual')",
  [firstEnrollment.academic_student_id,admin]);

 // Ano seguinte: o reprovado aparece na classe 8. A identidade é mantida,
 // mas a progressão fica pendente de verificação e nenhuma nota antiga é copiada.
 const secondStudent=student({id:'roster-stu-2025',year:'2025/2026',classCode:'8',group:'B'});
 const repeaterStudent=student({id:'roster-bento-2025',year:'2025/2026',classCode:'7',group:'B',name:'Bento Silva'});
 // A RPC também bloqueia classes incompatíveis, mesmo se a pré-validação do browser for contornada.
 const invalidClass=payload({batch:'roster-invalid-class',year:'2025/2026',
  items:[item(student({id:'roster-invalid-class-student',year:'2025/2026',classCode:'9'}),{previous:'roster-stu-2024'})]});
 const invalidClassResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(invalidClass)]);
 assert.equal(invalidClassResult.rows[0].result.pending_review_count,1,
  'Uma incompatibilidade individual deve ficar pendente sem bloquear o lote.');
 await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-invalid-class')");
 // Um aluno reprovado que surge na classe seguinte só pode avançar após confirmação explícita.
 const unconfirmed=payload({batch:'roster-unconfirmed-promotion',year:'2025/2026',
  items:[item(student({id:'roster-unconfirmed-student',year:'2025/2026',classCode:'8'}),{previous:'roster-stu-2024'})]});
 const unconfirmedResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(unconfirmed)]);
 assert.equal(unconfirmedResult.rows[0].result.pending_review_count,1,
  'A progressão irregular sem confirmação deve ficar pendente.');
 const unconfirmedPending=(await db.query("select review_id from public.operational_year_roster_reconcile_pending_reviews where batch_id='roster-unconfirmed-promotion'")).rows[0];
 await assert.rejects(()=>db.query(
  "select public.sge_resolve_operational_year_roster_review($1,$2::uuid,$3::jsonb)",
  ['roster-unconfirmed-promotion',unconfirmedPending.review_id,JSON.stringify({action:'approve_existing',transition_approved:false})]
 ),/progressão de aluno reprovado exige confirmação administrativa explícita/i);
 const transitionResolved=await db.query(
  "select public.sge_resolve_operational_year_roster_review($1,$2::uuid,$3::jsonb) result",
  ['roster-unconfirmed-promotion',unconfirmedPending.review_id,JSON.stringify({action:'approve_existing',transition_approved:true})]
 );
 assert.equal(transitionResolved.rows[0].result.status,'resolved');
 assert.equal(transitionResolved.rows[0].result.students[0].academicRosterReview,'VERIFICAR ALUNO');
 await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-unconfirmed-promotion')");
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-unconfirmed-student'")).rows[0].n,0);
 repeaterStudent.masterId=bentoFirst.masterId;repeaterStudent.processo='P-002';repeaterStudent.matricula='MAT-002';
 const ambiguousStudent=student({id:'roster-manual-review-2025',year:'2025/2026',classCode:'8',group:'B',name:'Carlos Manuel'});
 ambiguousStudent.masterId='master-charlie';ambiguousStudent.processo='P-003';ambiguousStudent.matricula='MAT-003';
 const ambiguousItem=item(ambiguousStudent,{row:18});
 ambiguousItem.match_status='manual_review';
 ambiguousItem.admin_review_reason='IDENTITY_REVIEW_REQUIRED: correspondência ambígua.';
 ambiguousItem.source.match_candidates=[{id:'roster-stu-2024-charlie',name:'Carlos Manuel',class_code:'7',match_scope:'previous_year',masterId:'master-charlie'}];
 const explicitNewStudent=student({id:'roster-manual-new-2025',year:'2025/2026',classCode:'8',group:'B',name:'Aluno Novo Confirmado'});
 explicitNewStudent.masterId='master-explicit-new';explicitNewStudent.processo='P-NEW';explicitNewStudent.matricula='MAT-NEW';
 const explicitNew=item(explicitNewStudent,{row:19});
 explicitNew.match_status='manual_review';
 explicitNew.admin_review_reason='IDENTITY_REVIEW_REQUIRED: sem candidato inequívoco.';
 explicitNew.source.match_candidates=[];
 const invalidReference=item(student({id:'roster-missing-prior-2025',year:'2025/2026',classCode:'8',name:'Aluno Referência Inválida'}),{previous:'prior-id-inexistente',row:20});
 const second=payload({batch:'roster-2025',year:'2025/2026',items:[
  item(secondStudent,{previous:'roster-stu-2024',flag:true}),
  item(repeaterStudent,{previous:'roster-stu-2024-bento',row:17}),
  ambiguousItem,explicitNew,invalidReference
 ]});
 const secondResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(second)]);
 assert.equal(secondResult.rows[0].result.status,'committed');
 assert.equal(secondResult.rows[0].result.students_created,2);
 assert.equal(secondResult.rows[0].result.pending_review_count,3,
  'Os casos de identidade ambígua e referência inválida devem ficar numa fila própria.');
 assert.equal(secondResult.rows[0].result.verificar_aluno,1);
 const childBatch=(await db.query("select batch_id from public.operational_year_roster_reconcile_batches where partial_child_of='roster-2025' limit 1")).rows[0].batch_id;
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_roster_reconcile($1)",[childBatch]),
  /sublote pertence a uma reconciliação parcial/i);
 const pendingRows=(await db.query("select review_id,error_message,candidates from public.operational_year_roster_reconcile_pending_reviews where batch_id='roster-2025' and status='pending' order by created_at")).rows;
 assert.equal(pendingRows.length,3);
 const identityPending=pendingRows.find(row=>String(row.error_message).startsWith('IDENTITY_REVIEW_REQUIRED:')&&row.candidates.length);
 const newStudentPending=pendingRows.find(row=>String(row.error_message).startsWith('IDENTITY_REVIEW_REQUIRED:')&&!row.candidates.length);
 assert.ok(identityPending,'A identidade ambígua com candidato deve ficar pendente.');
 assert.ok(newStudentPending,'A identidade ambígua sem candidato deve permitir confirmação explícita de novo aluno.');
 const laterStudent=student({id:'roster-later-2025',year:'2025/2026',classCode:'7',name:'Aluno Posterior'});
 laterStudent.masterId='master-later';laterStudent.processo='P-LATER';laterStudent.matricula='MAT-LATER';
 const laterBatch=payload({batch:'roster-2025-later',year:'2025/2026',items:[item(laterStudent)]});
 const laterResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(laterBatch)]);
 assert.equal(laterResult.rows[0].result.status,'committed');
 await assert.rejects(()=>db.query(
  "select public.sge_resolve_operational_year_roster_review($1,$2::uuid,$3::jsonb)",
  ['roster-2025',identityPending.review_id,JSON.stringify({action:'approve_existing',candidate_id:'roster-stu-2024-charlie',scope:'previous_year',transition_approved:false})]
 ),/lote de reconciliação posterior/i);
 await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2025-later')");
 const rosterResolved=await db.query(
  "select public.sge_resolve_operational_year_roster_review($1,$2::uuid,$3::jsonb) result",
  ['roster-2025',identityPending.review_id,JSON.stringify({action:'approve_existing',candidate_id:'roster-stu-2024-charlie',scope:'previous_year',transition_approved:false})]
 );
 assert.equal(rosterResolved.rows[0].result.status,'resolved');
 assert.equal(rosterResolved.rows[0].result.students.length,1);
 const resolvedStudentId=rosterResolved.rows[0].result.students[0].id;
 assert.equal(resolvedStudentId,'roster-manual-review-2025');
 assert.equal((await db.query("select count(*)::int n from public.alunos where id=$1",[resolvedStudentId])).rows[0].n,1);
 const newResolved=await db.query(
  "select public.sge_resolve_operational_year_roster_review($1,$2::uuid,$3::jsonb) result",
  ['roster-2025',newStudentPending.review_id,JSON.stringify({action:'confirm_new',transition_approved:false})]
 );
 assert.equal(newResolved.rows[0].result.status,'resolved');
 assert.equal(newResolved.rows[0].result.students[0].id,'roster-manual-new-2025');
 assert.equal((await db.query("select count(*)::int n from public.operational_year_roster_reconcile_pending_reviews where batch_id='roster-2025' and status='pending'")).rows[0].n,1);
 const resolveAgain=await db.query(
  "select public.sge_resolve_operational_year_roster_review($1,$2::uuid,$3::jsonb) result",
  ['roster-2025',identityPending.review_id,JSON.stringify({action:'approve_existing',candidate_id:'roster-stu-2024-charlie',scope:'previous_year',transition_approved:false})]
 );
 assert.equal(resolveAgain.rows[0].result.status,'already_resolved');
 const nextEnrollment=(await db.query("select id,academic_student_id,attempt_number,final_status,final_observation from public.academic_history_enrollments where school_year='2025/2026' and class_code='8' and academic_student_id=$1",[firstEnrollment.academic_student_id])).rows[0];
 assert.equal(nextEnrollment.academic_student_id,firstEnrollment.academic_student_id);
 assert.equal(nextEnrollment.final_status,'por_apurar');
 assert.match(nextEnrollment.final_observation,/VERIFICAR ALUNO/);
 assert.equal((await db.query("select data->>'academicRosterReview' flag from public.alunos where id='roster-stu-2025'")).rows[0].flag,'VERIFICAR ALUNO');
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades where enrollment_id=$1",[nextEnrollment.id])).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.notas where data->>'alunoId'='roster-stu-2025'")).rows[0].n,0);
 const repeaterEnrollment=(await db.query("select attempt_number,final_status,final_observation from public.academic_history_enrollments where school_year='2025/2026' and class_code='7'")).rows[0];
 assert.equal(repeaterEnrollment.attempt_number,2);
 assert.equal(repeaterEnrollment.final_status,'por_apurar');
 assert.equal(repeaterEnrollment.final_observation,null);

 // Um ano activo ou concluído só pode ser alterado pelo fluxo administrativo de reabertura.
 await db.query("update public.operational_academic_years set status='closed' where school_year='2025/2026'");
 const closedStudent=student({id:'roster-stu-2025',year:'2025/2026',classCode:'8',group:'D'});
 const closedBatch=payload({batch:'roster-closed-year',year:'2025/2026',items:[item(closedStudent,{previous:'roster-stu-2024',current:'roster-stu-2025'})]});
 await assert.rejects(()=>db.query("select public.sge_reconcile_operational_year_roster($1::jsonb)",[JSON.stringify(closedBatch)]),/ano lectivo .* activo ou concluído/i);
 await db.query("update public.operational_academic_years set status='imported' where school_year='2025/2026'");
 const conflictingMaster=student({id:'roster-master-conflict',year:'2025/2026',classCode:'8'});
 conflictingMaster.masterId='master-inventado';
 const conflictBatch=payload({batch:'roster-master-conflict',year:'2025/2026',items:[item(conflictingMaster,{previous:'roster-stu-2024'})]});
 const conflictResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(conflictBatch)]);
 assert.equal(conflictResult.rows[0].result.pending_review_count,1,
  'Um conflito de identidade deve ser isolado como pendência administrativa.');
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-master-conflict'")).rows[0].n,0);
 await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-master-conflict')");

 // A mesma lista/fingerprint é idempotente.
 const duplicate=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(second)]);
 assert.equal(duplicate.rows[0].result.status,'already_reconciled');
 const retryWithNewBatch={...second,batch_id:'roster-2025-retry'};
 const duplicateFingerprint=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(retryWithNewBatch)]);
 assert.equal(duplicateFingerprint.rows[0].result.status,'already_reconciled');
 assert.equal(duplicateFingerprint.rows[0].result.batch_id,'roster-2025',
  'O fingerprint idêntico deve devolver o lote anterior mesmo que o browser tenha gerado outro ID.');

 // Reconciliar novamente o mesmo ID do ano actual actualiza a turma sem criar duplicados.
 const updateStudent=student({id:'roster-stu-2025',year:'2025/2026',classCode:'8',group:'C'});
 const updateBatch=payload({batch:'roster-2025-update',year:'2025/2026',items:[item(updateStudent,{previous:'roster-stu-2024',current:'roster-stu-2025'})]});
 const updateResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(updateBatch)]);
 assert.equal(updateResult.rows[0].result.students_updated,1);
 assert.equal((await db.query("select count(*)::int n from public.alunos where data->>'anoLectivo'='2025/2026'")).rows[0].n,4);
 assert.equal((await db.query("select group_name from public.academic_history_enrollments where id=$1",[nextEnrollment.id])).rows[0].group_name,'C');
 assert.equal((await db.query("select data->>'academicRosterReview' flag from public.alunos where id='roster-stu-2025'")).rows[0].flag,'VERIFICAR ALUNO',
  'A actualização da turma deve preservar a revisão administrativa já confirmada.');
 assert.match((await db.query("select final_observation from public.academic_history_enrollments where id=$1",[nextEnrollment.id])).rows[0].final_observation,/VERIFICAR ALUNO/,
  'A matrícula deve continuar sinalizada após a actualização.');

 // Não se pode associar um candidato de um ano que não seja o imediatamente anterior.
 const wrong=payload({batch:'roster-wrong-year',year:'2025/2026',items:[item(student({id:'roster-wrong',year:'2025/2026',classCode:'8'}),{previous:'nonexistent-2023'})]});
 const wrongResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(wrong)]);
 assert.equal(wrongResult.rows[0].result.pending_review_count,1);
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-wrong'")).rows[0].n,0);
 await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-wrong-year')");

 // Restaurar o snapshot da matrícula anterior para isolar os bloqueios de rollback.
 const firstSnapshots=(await db.query("select enrollment_id,after_enrollment from public.operational_year_roster_reconcile_items where batch_id like 'roster-2024__item_%'")).rows;
 for(const snap of firstSnapshots){
  await db.query("update public.academic_history_enrollments set final_status=$2,final_observation=$3,attempt_number=$4,updated_at=$5::timestamptz where id=$1",
   [snap.enrollment_id,snap.after_enrollment.final_status,snap.after_enrollment.final_observation,snap.after_enrollment.attempt_number,snap.after_enrollment.updated_at]);
 }
 // A reversão do primeiro ano é bloqueada enquanto existem notas e dependências posteriores.
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2024')"));
 await db.query("delete from public.academic_history_grades where enrollment_id=$1",[firstEnrollment.id]);
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2024')"));

 // Reverter primeiro a actualização da turma do ano de destino.
 const updateRollback=await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2025-update') as result");
 assert.equal(updateRollback.rows[0].result.status,'rolled_back');
 assert.equal((await db.query("select data->>'turma' turma from public.alunos where id='roster-stu-2025'")).rows[0].turma,'B');
 assert.equal((await db.query("select group_name from public.academic_history_enrollments where id=$1",[nextEnrollment.id])).rows[0].group_name,'B');
 assert.equal((await db.query("select data->>'academicRosterReview' flag from public.alunos where id='roster-stu-2025'")).rows[0].flag,'VERIFICAR ALUNO',
  'A reversão da actualização deve restaurar a sinalização administrativa.');
 assert.match((await db.query("select final_observation from public.academic_history_enrollments where id=$1",[nextEnrollment.id])).rows[0].final_observation,/VERIFICAR ALUNO/);

 // A reversão não pode apagar um aluno que já recebeu notas.
 await db.query("insert into public.notas(id,data) values('roster-note-later',jsonb_build_object('alunoId','roster-stu-2025'))");
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2025')"));
 await db.query("delete from public.notas where id='roster-note-later'");
 const secondRollback=await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2025') as result");
 assert.equal(secondRollback.rows[0].result.status,'rolled_back');
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-stu-2025'")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_enrollments where school_year='2025/2026'")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.alunos where data->>'anoLectivo'='2025/2026'")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.operational_year_roster_reconcile_pending_reviews where batch_id='roster-2025' and status='cancelled'")).rows[0].n,1);
 assert.equal((await db.query("select count(*)::int n from public.operational_year_roster_reconcile_pending_reviews where batch_id='roster-2025' and status='rolled_back'")).rows[0].n,2);
 assert.equal((await db.query("select status from public.operational_year_roster_reconcile_batches where batch_id='roster-2025'")).rows[0].status,'rolled_back');

 const firstRollback=await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2024') as result");
 assert.equal(firstRollback.rows[0].result.status,'rolled_back');
 assert.equal((await db.query("select count(*)::int n from public.alunos where id in ('roster-stu-2024','roster-stu-2024-bento','roster-stu-2024-charlie')")).rows[0].n,0);
 assert.equal((await db.query("select status from public.operational_academic_years where school_year='2024/2025'")).rows[0].status,'rolled_back');

 // Regressão: não remover um vínculo de ano intermédio que já sustenta um ano posterior
 // quando o aluno e a matrícula de destino já existiam antes da reconciliação.
 const guard24=student({id:'rollback-link-2024-student',year:'2024/2025',classCode:'7',name:'Rui Continuidade'});
 guard24.masterId='rollback-link-master';guard24.processo='P-ROLL';guard24.matricula='MAT-ROLL';
 const guard24Result=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",
  [JSON.stringify(payload({batch:'rollback-link-2024',year:'2024/2025',items:[item(guard24)]}))]);
 assert.equal(guard24Result.rows[0].result.status,'committed');
 const guardIdentity=(await db.query("select academic_student_id from public.academic_history_student_links where current_student_id=$1 and current_school_year='2024/2025'",[guard24.id])).rows[0].academic_student_id;
 const guard25=student({id:'rollback-link-2025-student',year:'2025/2026',classCode:'8',name:'Rui Continuidade'});
 guard25.masterId='rollback-link-master';guard25.processo='P-ROLL';guard25.matricula='MAT-ROLL';
 await db.query("insert into public.alunos(id,data) values($1,$2::jsonb)",[guard25.id,JSON.stringify(guard25)]);
 const curriculum8=(await db.query("select id from public.academic_history_curricula where curriculum_key='regular-8-roster'")).rows[0].id;
 await db.query("insert into public.academic_history_enrollments(academic_student_id,curriculum_id,school_year,class_code,group_name,learning_path,final_status,created_by) values($1,$2,'2025/2026','8','C','regular','por_apurar',$3)",
  [guardIdentity,curriculum8,admin]);
 const guard25Payload=payload({batch:'rollback-link-2025',year:'2025/2026',
  items:[item(guard25,{previous:guard24.id,current:guard25.id})]});
 const guard25Result=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) result",[JSON.stringify(guard25Payload)]);
 assert.equal(guard25Result.rows[0].result.students_updated,1);
 assert.equal(guard25Result.rows[0].result.identities_linked,1);
 await db.query("insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method) values($1,'rollback-link-2026-student','2026/2027',$2,'manual')",
  [guardIdentity,admin]);
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_roster_reconcile('rollback-link-2025')"),
  /identidade .* associada a um ano posterior|anos posteriores/i);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_student_links where current_student_id=$1 and current_school_year='2025/2026'",[guard25.id])).rows[0].n,1,
  'A reversão deve preservar o vínculo do ano intermédio quando existe continuidade posterior.');
 assert.equal((await db.query("select status from public.operational_year_roster_reconcile_batches where batch_id='rollback-link-2025'")).rows[0].status,'committed');

 console.log('PASS: roster_reconcile preserva IDs, liga ao ano imediatamente anterior, marca reprovação, incrementa tentativa do repetente e não copia notas, é idempotente e reversível.');
 await db.end();
})().catch(async error=>{console.error(error);try{await db.end()}catch{};process.exit(1)});
