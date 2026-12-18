'use strict';
const fs=require('node:fs');
const {Client}=require('pg');
const assert=require('node:assert/strict');
const db=new Client({connectionString:process.env.DATABASE_URL});
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const migrations=[
 'supabase/migrations/20261217100000_operational_year_import.sql',
 'supabase/migrations/20261217140000_flag_failed_student_advanced_enrollment.sql',
 'supabase/migrations/20261217150000_operational_year_roster_reconcile.sql'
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
 await db.query("insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code) values('regular-7-roster','7a','regular','7'),('regular-8-roster','8a','regular','8')");

 // Ano inicial: cria identidade, link, matrícula e aluno, sem qualquer nota.
 const bentoFirst=student({id:'roster-stu-2024-bento',year:'2024/2025',classCode:'7',name:'Bento Silva'});
 bentoFirst.masterId='master-bento';bentoFirst.processo='P-002';bentoFirst.matricula='MAT-002';
 const first=payload({batch:'roster-2024',year:'2024/2025',items:[item(student({id:'roster-stu-2024',year:'2024/2025',classCode:'7'})),item(bentoFirst,{row:17})]});
 const firstResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(first)]);
 assert.equal(firstResult.rows[0].result.status,'committed');
 assert.equal(firstResult.rows[0].result.students_created,2);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_student_links where current_school_year='2024/2025'")).rows[0].n,2);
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
 await assert.rejects(()=>db.query("select public.sge_reconcile_operational_year_roster($1::jsonb)",[JSON.stringify(invalidClass)]),/classe .* compatível/i);
 // Um aluno reprovado que surge na classe seguinte só pode avançar após confirmação explícita.
 const unconfirmed=payload({batch:'roster-unconfirmed-promotion',year:'2025/2026',
  items:[item(student({id:'roster-unconfirmed-student',year:'2025/2026',classCode:'8'}),{previous:'roster-stu-2024'})]});
 await assert.rejects(()=>db.query("select public.sge_reconcile_operational_year_roster($1::jsonb)",[JSON.stringify(unconfirmed)]),/confirmação administrativa explícita/i);
 repeaterStudent.masterId=bentoFirst.masterId;repeaterStudent.processo='P-002';repeaterStudent.matricula='MAT-002';
 const second=payload({batch:'roster-2025',year:'2025/2026',items:[
  item(secondStudent,{previous:'roster-stu-2024',flag:true}),
  item(repeaterStudent,{previous:'roster-stu-2024-bento',row:17})
 ]});
 const secondResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(second)]);
 assert.equal(secondResult.rows[0].result.status,'committed');
 assert.equal(secondResult.rows[0].result.students_created,2);
 assert.equal(secondResult.rows[0].result.verificar_aluno,1);
 const nextEnrollment=(await db.query("select id,academic_student_id,attempt_number,final_status,final_observation from public.academic_history_enrollments where school_year='2025/2026' and class_code='8'")).rows[0];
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
 await assert.rejects(()=>db.query("select public.sge_reconcile_operational_year_roster($1::jsonb)",[JSON.stringify(conflictBatch)]),/masterId do payload diverge/i);
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-master-conflict'")).rows[0].n,0);

 // A mesma lista/fingerprint é idempotente.
 const duplicate=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(second)]);
 assert.equal(duplicate.rows[0].result.status,'already_reconciled');

 // Reconciliar novamente o mesmo ID do ano actual actualiza a turma sem criar duplicados.
 const updateStudent=student({id:'roster-stu-2025',year:'2025/2026',classCode:'8',group:'C'});
 const updateBatch=payload({batch:'roster-2025-update',year:'2025/2026',items:[item(updateStudent,{previous:'roster-stu-2024',current:'roster-stu-2025'})]});
 const updateResult=await db.query("select public.sge_reconcile_operational_year_roster($1::jsonb) as result",[JSON.stringify(updateBatch)]);
 assert.equal(updateResult.rows[0].result.students_updated,1);
 assert.equal((await db.query("select count(*)::int n from public.alunos where data->>'anoLectivo'='2025/2026'")).rows[0].n,2);
 assert.equal((await db.query("select group_name from public.academic_history_enrollments where id=$1",[nextEnrollment.id])).rows[0].group_name,'C');
 assert.equal((await db.query("select data->>'academicRosterReview' flag from public.alunos where id='roster-stu-2025'")).rows[0].flag,'VERIFICAR ALUNO',
  'A actualização da turma deve preservar a revisão administrativa já confirmada.');
 assert.match((await db.query("select final_observation from public.academic_history_enrollments where id=$1",[nextEnrollment.id])).rows[0].final_observation,/VERIFICAR ALUNO/,
  'A matrícula deve continuar sinalizada após a actualização.');

 // Não se pode associar um candidato de um ano que não seja o imediatamente anterior.
 const wrong=payload({batch:'roster-wrong-year',year:'2025/2026',items:[item(student({id:'roster-wrong',year:'2025/2026',classCode:'8'}),{previous:'nonexistent-2023'})]});
 await assert.rejects(()=>db.query("select public.sge_reconcile_operational_year_roster($1::jsonb)",[JSON.stringify(wrong)]));
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-wrong'")).rows[0].n,0);

 // Restaurar o snapshot da matrícula anterior para isolar os bloqueios de rollback.
 const firstSnapshots=(await db.query("select enrollment_id,after_enrollment from public.operational_year_roster_reconcile_items where batch_id='roster-2024'")).rows;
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

 const firstRollback=await db.query("select public.sge_rollback_operational_year_roster_reconcile('roster-2024') as result");
 assert.equal(firstRollback.rows[0].result.status,'rolled_back');
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='roster-stu-2024'")).rows[0].n,0);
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
