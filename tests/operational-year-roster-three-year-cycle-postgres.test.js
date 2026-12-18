'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {Client}=require('pg');
const db=new Client({connectionString:process.env.DATABASE_URL});
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const migrations=[
 'supabase/migrations/20261217100000_operational_year_import.sql',
 'supabase/migrations/20261217140000_flag_failed_student_advanced_enrollment.sql',
 'supabase/migrations/20261217150000_operational_year_roster_reconcile.sql',
 'supabase/migrations/20261217160000_operational_year_roster_partial_review.sql'
].map(path=>fs.readFileSync(path,'utf8'));
const admin='11111111-1111-4111-8111-111111111111';
function student(id,year,classCode,process,name='Ana Maria Silva'){
 return {id,masterId:'master-'+process,nome:name,processo:process,sexo:'F',dnasc:'2012-01-02',idadeFicheiro:14,
  classe:classCode,turma:'A',periodo:'Manhã',lingua:'Inglês',anoLectivo:year,matricula:'MAT-'+process.slice(-3),vez:'1ª'};
}
function payload(batch,year,items){
 const prior=String(Number(year.slice(0,4))-1)+'/'+year.slice(0,4);
 return {mode:'roster_reconcile',batch_id:batch,school_year:year,previous_school_year:prior,
  fingerprint:'fingerprint-'+batch,students:items.map((s,i)=>({student:s,
   source:{file:'lista-'+year+'.xlsx',sheet:'Lista dos alunos',row:16+i,order_number:String(i+1)},
   matched_previous_student_id:s.previousId||null,existing_current_student_id:null,
   match_status:s.previousId?'auto_matched':'new_student',requires_transition_review:!!s.requiresTransitionReview,
   transition_review_approved:!!s.requiresTransitionReview})),ignored_students:[]};
}
async function reconcile(batch,year,items){
 const result=await db.query('select public.sge_reconcile_operational_year_roster($1::jsonb) result',[JSON.stringify(payload(batch,year,items))]);
 return result.rows[0].result;
}
(async()=>{
 await db.connect();
 await db.query(fixture);
 for(const sql of migrations)await db.query(sql);
 await db.query('insert into auth.users(id) values($1)',[admin]);
 await db.query("insert into public.profiles(id,status,role) values($1,'active','admin')",[admin]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
 await db.query("insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code) values"+
  "('cycle-7','7a','regular','7'),('cycle-8','8a','regular','8'),('cycle-9','9a','regular','9')");

 const ana24=student('cycle-ana-2024','2024/2025','7','P-101');
 const r24=await reconcile('cycle-2024','2024/2025',[ana24]);
 assert.equal(r24.status,'committed');
 const link24=(await db.query("select academic_student_id from public.academic_history_student_links where current_student_id='cycle-ana-2024'")).rows[0];
 const enrollment24=(await db.query("select id from public.academic_history_enrollments where school_year='2024/2025' and class_code='7'")).rows[0];
 await db.query("update public.academic_history_enrollments set final_status='reprovado' where id=$1",[enrollment24.id]);

 const ana25=student('cycle-ana-2025','2025/2026','8','P-101');ana25.previousId='cycle-ana-2024';ana25.masterId=ana24.masterId;ana25.requiresTransitionReview=true;
 const r25=await reconcile('cycle-2025','2025/2026',[ana25]);
 assert.equal(r25.status,'committed');
 const link25=(await db.query("select academic_student_id from public.academic_history_student_links where current_student_id='cycle-ana-2025'")).rows[0];
 assert.equal(link25.academic_student_id,link24.academic_student_id);
 const enrollment25=(await db.query("select id,final_status,final_observation from public.academic_history_enrollments where school_year='2025/2026' and class_code='8'")).rows[0];
 assert.equal(enrollment25.final_status,'por_apurar','A progressão irregular deve ficar pendente de verificação.');
 assert.match(enrollment25.final_observation,/VERIFICAR ALUNO/,'A observação histórica deve assinalar a progressão irregular.');
 assert.equal((await db.query("select data->>'academicRosterReview' review from public.alunos where id='cycle-ana-2025'")).rows[0].review,'VERIFICAR ALUNO');
 await db.query("insert into public.academic_history_grades(enrollment_id,discipline_code,discipline_name,grade_type,grade_value) values($1,'matematica','Matemática','MT1',16)",[enrollment24.id]);

 const ana26=student('cycle-ana-2026','2026/2027','9','P-101');ana26.previousId='cycle-ana-2025';ana26.masterId=ana24.masterId;
 const new26=student('cycle-new-2026','2026/2027','7','P-202','Carla Nova');
 const r26=await reconcile('cycle-2026','2026/2027',[ana26,new26]);
 assert.equal(r26.status,'committed');
 assert.equal(r26.students_created,2);
 const link26=(await db.query("select academic_student_id from public.academic_history_student_links where current_student_id='cycle-ana-2026'")).rows[0];
 assert.equal(link26.academic_student_id,link24.academic_student_id,'A identidade histórica deve manter-se nos três anos lectivos.');
 const newLink=(await db.query("select academic_student_id from public.academic_history_student_links where current_student_id='cycle-new-2026'")).rows[0];
 assert.notEqual(newLink.academic_student_id,link24.academic_student_id,'Aluno sem histórico deve receber identidade nova.');
 assert.equal((await db.query("select count(*)::int n from public.academic_history_student_links where academic_student_id=$1",[newLink.academic_student_id])).rows[0].n,1);
 const enrollment26=(await db.query("select id from public.academic_history_enrollments where school_year='2026/2027' and class_code='9'")).rows[0];
 const newEnrollment26=(await db.query("select id from public.academic_history_enrollments where school_year='2026/2027' and class_code='7'")).rows[0];
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades where enrollment_id=$1",[enrollment26.id])).rows[0].n,0,'As notas históricas não podem ser copiadas para 2026/2027.');
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades where enrollment_id=$1",[newEnrollment26.id])).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades where enrollment_id=$1",[enrollment24.id])).rows[0].n,1,'O histórico original de 2024/2025 deve permanecer intacto.');
 await assert.rejects(()=>db.query("select public.sge_rollback_operational_year_roster_reconcile('cycle-2025')"),
  /anos posteriores|dependências em anos posteriores/);

 const rollback26=await db.query("select public.sge_rollback_operational_year_roster_reconcile('cycle-2026') result");
 assert.equal(rollback26.rows[0].result.status,'rolled_back');
 assert.equal((await db.query("select count(*)::int n from public.alunos where id in ('cycle-ana-2026','cycle-new-2026')")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_enrollments where school_year='2026/2027'")).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int n from public.academic_history_grades where enrollment_id=$1",[enrollment24.id])).rows[0].n,1);
 console.log('PASS: ciclo 2024/2025 → 2025/2026 → 2026/2027, identidade contínua, aluno novo sem histórico, notas históricas preservadas sem cópia e rollback bloqueado por dependências futuras.');
 await db.end();
})().catch(async error=>{console.error(error);try{await db.end()}catch{};process.exit(1)});
