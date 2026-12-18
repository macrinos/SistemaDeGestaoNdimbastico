'use strict';
const fs=require('node:fs');
const {Client}=require('pg');
const assert=require('node:assert/strict');
const db=new Client({connectionString:process.env.DATABASE_URL});
const migration=fs.readFileSync('supabase/migrations/20261217100000_operational_year_import.sql','utf8');
const transitionMigration=fs.readFileSync('supabase/migrations/20261217140000_flag_failed_student_advanced_enrollment.sql','utf8');
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const admin='11111111-1111-4111-8111-111111111111';
function payload({batch='batch-1',fingerprint='fingerprint-1',studentId='student-1',noteId='note-1'}={}){
 const student={id:studentId,masterId:studentId,nome:'Ana Maria',processo:'P001',sexo:'F',dnasc:'2012-01-02',idadeFicheiro:14,classe:'7',turma:'A',periodo:'Tarde',anoLectivo:'2024/2025',lingua:'Inglês'};
 const note={id:noteId,alunoId:studentId,disciplina:'Matemática',discipline_code:'matematica',discipline_variant:'',anoLectivo:'2024/2025',mac1:10,npt1:12,mt1:11,mt2:12,mt3:13,_officialMfd:12,
  _importAudit:[{kind:'official_final_override',grade_type:'MT1',mini_original_value:10,official_value:11}],
  _sourceGrades:[
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT1',grade_value:11,source_sheet:'Matemática',source_cell:'J16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT2',grade_value:12,source_sheet:'Matemática',source_cell:'K16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MT3',grade_value:13,source_sheet:'Matemática',source_cell:'L16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MAC1',grade_value:10,source_sheet:'Matemática',source_cell:'H16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'NPT1',grade_value:12,source_sheet:'Matemática',source_cell:'I16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MAC2',grade_value:11,source_sheet:'Matemática',source_cell:'J16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'NPT2',grade_value:13,source_sheet:'Matemática',source_cell:'K16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MAC3',grade_value:12,source_sheet:'Matemática',source_cell:'L16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'NPT3',grade_value:14,source_sheet:'Matemática',source_cell:'M16',source_row:16},
   {discipline_code:'matematica',discipline_name:'Matemática',grade_type:'MFD',grade_value:11,source_sheet:'Matemática',source_cell:'N16',source_row:16}
  ]};
 return {id:batch,fingerprint,school_year:'2024/2025',is_first_operational_year:true,students:[{student,notes:[note],source:{file:'7a.xlsm',sheet:'Lista dos alunos',row:16,order_number:'1',final_status:'Transita',
  grade_audit:[{kind:'official_final_override',grade_type:'MT1',mini_original_value:10,official_value:11}]},matched_existing_id:null}]};
}
(async()=>{
 await db.connect();
 await db.query(fixture);
 await db.query(migration);
 await db.query(transitionMigration);
 await db.query("insert into auth.users(id) values($1)",[admin]);
 await db.query("insert into public.profiles(id,status,role) values($1,'active','admin')",[admin]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
 await db.query("insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code) values('regular-7-v1','7a','regular','7')");
 const p=payload();
 const committed=await db.query("select public.sge_commit_operational_year_import($1::jsonb) as result",[JSON.stringify(p)]);
 assert.equal(committed.rows[0].result.status,'committed');
 assert.equal((await db.query('select count(*)::int n from public.alunos')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.notas')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.academic_history_enrollments')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.academic_history_grades')).rows[0].n,10);
 assert.equal((await db.query("select count(distinct assessment_period)::int n from public.academic_history_grades where grade_type='OTHER'")).rows[0].n,6);
 assert.equal((await db.query("select grade_value::int from public.academic_history_grades where grade_type='MFD'")).rows[0].grade_value,12);
 const audit=(await db.query("select after_data->'grade_audit' as grades from public.academic_history_audit_log where entity_type='operational_year_import' and entity_id='batch-1'")).rows[0].grades;
 assert.equal(audit.length,1);
 assert.equal(audit[0].kind,'official_final_override');
 assert.equal(audit[0].mini_original_value,10);
 assert.equal(audit[0].official_value,11);
 const duplicate=await db.query("select public.sge_commit_operational_year_import($1::jsonb) as result",[JSON.stringify({...p,id:'batch-duplicate'})]);
 assert.equal(duplicate.rows[0].result.status,'already_imported');
 assert.equal((await db.query('select count(*)::int n from public.alunos')).rows[0].n,1);
 await db.query("update public.notas set data=data||' {\"changed\":true}'::jsonb where id='note-1'");
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_import('batch-1')"));
 assert.equal((await db.query('select count(*)::int n from public.alunos')).rows[0].n,1);
 await db.query("update public.notas set data=$1::jsonb where id='note-1'",[JSON.stringify(p.students[0].notes[0])]);
 await db.query("update public.academic_history_grades set grade_value=grade_value+1 where enrollment_id in (select id from public.academic_history_enrollments)");
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_import('batch-1')"));
 await db.query("update public.academic_history_grades set grade_value=grade_value-1 where enrollment_id in (select id from public.academic_history_enrollments)");
 const identityId=(await db.query("select id from public.academic_history_students limit 1")).rows[0].id;
 await db.query("update public.academic_history_students set full_name='Nome alterado' where id=$1",[identityId]);
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_import('batch-1')"));
 await db.query("update public.academic_history_students set full_name='Ana Maria' where id=$1",[identityId]);
 await db.query("update public.operational_academic_years set status='active' where school_year='2024/2025'");
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_import('batch-1')"));
 await db.query("update public.operational_academic_years set status='imported' where school_year='2024/2025'");
 const rolled=await db.query("select public.sge_rollback_operational_year_import('batch-1') as result");
 assert.equal(rolled.rows[0].result.status,'rolled_back');
 assert.equal((await db.query('select count(*)::int n from public.alunos')).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from public.notas')).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int n from public.academic_history_enrollments')).rows[0].n,0);
 // Apenas administradores activos podem importar; secretaria não pode chamar a RPC.
 await db.query("update public.profiles set role='chefe_secretaria' where id=$1",[admin]);
 const denied=payload({batch:'batch-denied',fingerprint:'fingerprint-denied',studentId:'student-denied',noteId:'note-denied'});
 await assert.rejects(()=>db.query("select public.sge_commit_operational_year_import($1::jsonb)",[JSON.stringify(denied)]));
 assert.equal((await db.query("select count(*)::int n from public.alunos where id='student-denied'")).rows[0].n,0);
 await db.query("update public.profiles set role='admin' where id=$1",[admin]);
 // Falha no segundo aluno deve reverter também o primeiro e o registo do lote.
 await db.query("insert into public.notas(id,data) values('taken', '{}'::jsonb)");
 const p2=payload({batch:'batch-atomic',fingerprint:'fingerprint-atomic',studentId:'student-atomic-1',noteId:'note-atomic-1'});
 const second=payload({batch:'batch-atomic',fingerprint:'fingerprint-atomic',studentId:'student-atomic-2',noteId:'taken'}).students[0];
 p2.students.push(second);
 await assert.rejects(()=>db.query("select public.sge_commit_operational_year_import($1::jsonb)",[JSON.stringify(p2)]));
 assert.equal((await db.query("select count(*)::int n from public.alunos where id like 'student-atomic-%'")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.operational_year_import_batches where batch_id='batch-atomic'")).rows[0].n,0);

 // Cenário 2024/25 -> 2025/26: um reprovado que surge na classe seguinte
 // mantém a identidade, não recebe notas antigas e fica marcado para verificação.
 await db.query("insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code) values('regular-8-v1','8a','regular','8')");
 const failedFirst=payload({batch:'batch-failed-1',fingerprint:'fingerprint-failed-1',studentId:'student-failed-1',noteId:'note-failed-1'});
 failedFirst.students[0].notes=[];
 failedFirst.students[0].source.final_status='Reprovado';
 await db.query("select public.sge_commit_operational_year_import($1::jsonb)",[JSON.stringify(failedFirst)]);
 const previousEnrollment=(await db.query("select id,academic_student_id from public.academic_history_enrollments where school_year='2024/2025' and class_code='7'")).rows[0];
 await db.query("insert into public.academic_history_grades(enrollment_id,discipline_code,discipline_name,grade_type,grade_value) values($1,'matematica','Matemática','MT1',8)",[previousEnrollment.id]);
 const advanced=payload({batch:'batch-failed-2',fingerprint:'fingerprint-failed-2',studentId:'student-failed-2',noteId:'note-failed-2'});
 advanced.school_year='2025/2026';
 advanced.is_first_operational_year=false;
 advanced.students[0].student.classe='8';
 advanced.students[0].student.anoLectivo='2025/2026';
 advanced.students[0].student.turma='B';
 advanced.students[0].student.academicRosterReview='VERIFICAR ALUNO';
 advanced.students[0].notes=[];
 advanced.students[0].source.final_status='Aprovado';
 advanced.students[0].matched_existing_id='student-failed-1';
 await db.query("select public.sge_commit_operational_year_import($1::jsonb)",[JSON.stringify(advanced)]);
 const advancedEnrollment=(await db.query("select id,academic_student_id,final_status,final_observation from public.academic_history_enrollments where school_year='2025/2026' and class_code='8'")).rows[0];
 assert.equal(advancedEnrollment.academic_student_id,previousEnrollment.academic_student_id);
 assert.equal(advancedEnrollment.final_status,'por_apurar');
 assert.match(advancedEnrollment.final_observation,/VERIFICAR ALUNO/);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades where enrollment_id=$1",[advancedEnrollment.id])).rows[0].n,0);
 assert.equal((await db.query("select data->>'academicRosterReview' as flag from public.alunos where id='student-failed-2'")).rows[0].flag,'VERIFICAR ALUNO');
 console.log('PASS: commit, idempotência, rollback integral, atomicidade, progressão de reprovado sinalizada e ausência de cópia de notas.');
 await db.end();
})().catch(async e=>{console.error(e);try{await db.end()}catch{};process.exit(1)});
