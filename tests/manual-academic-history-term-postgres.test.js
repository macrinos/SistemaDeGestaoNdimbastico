'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {Client}=require('pg');
const db=new Client({connectionString:process.env.DATABASE_URL});
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const baseMigration=fs.readFileSync('supabase/migrations/20261215195000_manual_academic_history_term_edits.sql','utf8');
const migration=fs.readFileSync('supabase/migrations/20261217110000_manual_academic_history_final_classes.sql','utf8');
const admin='11111111-1111-4111-8111-111111111111';

async function createCurriculum(classCode, path, key) {
  const result=await db.query(
    `insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code)
     values($1,$2,$3,$4) returning id`,
    [key,'Currículo de teste '+classCode,path,classCode]
  );
  await db.query(
    `insert into public.academic_history_curriculum_disciplines
      (curriculum_id,discipline_code,discipline_name,sort_order,required_for_enrollment)
     values($1,'matematica','Matemática',1,true)`,
    [result.rows[0].id]
  );
  return result.rows[0].id;
}

async function saveTerm(studentId, classCode, schoolYear, enrollmentId=null, marks=[10,12,13]) {
  const enrollment={
    ...(enrollmentId?{enrollment_id:enrollmentId}:{}),
    class_code:classCode,
    school_year:schoolYear,
    group_name:'A',
    order_number:'7',
    shift:'Tarde'
  };
  const grades=[{
    discipline_code:'matematica',
    discipline_name:'Matemática',
    mt1:String(marks[0]),
    mt2:String(marks[1]),
    mt3:String(marks[2])
  }];
  const result=await db.query(
    'select public.save_manual_academic_history_term($1,$2::jsonb,$3::jsonb,$4) as result',
    [studentId,JSON.stringify(enrollment),JSON.stringify(grades),'Teste automatizado de edição manual']
  );
  return result.rows[0].result;
}

(async()=>{
  await db.connect();
  await db.query(fixture);
  await db.query(baseMigration);
  await db.query(migration);
  await db.query('insert into auth.users(id) values($1)',[admin]);
  await db.query("insert into public.profiles(id,status,role) values($1,'active','admin')",[admin]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);

  await db.query(
    "insert into public.alunos(id,data) values('student-9',$1::jsonb),('student-eja2',$2::jsonb)",
    [JSON.stringify({id:'student-9',nome:'Aluno Teste 9',processo:'P009',anoLectivo:'2026/2027'}),
     JSON.stringify({id:'student-eja2',nome:'Aluno Teste EJA2',processo:'P002',anoLectivo:'2026/2027'})]
  );
  await createCurriculum('9','regular','regular-9-test');
  await createCurriculum('EJA2','eja','eja-2-test');

  for (const scenario of [
    {student:'student-9',classCode:'9',year:'2024/2025'},
    {student:'student-eja2',classCode:'EJA2',year:'2025/2026'}
  ]) {
    const first=await saveTerm(scenario.student,scenario.classCode,scenario.year);
    assert.equal(first.created,true,scenario.classCode+' deve criar matrícula histórica manual.');
    assert.equal(first.grades_updated,1);
    const enrollment=(await db.query(
      'select class_code,school_year,learning_path,record_source,attempt_number from public.academic_history_enrollments where id=$1',
      [first.enrollment_id]
    )).rows[0];
    assert.equal(enrollment.class_code,scenario.classCode);
    assert.equal(enrollment.school_year,scenario.year);
    assert.equal(enrollment.learning_path,scenario.classCode==='EJA2'?'eja':'regular');
    assert.equal(enrollment.record_source,'manual');
    assert.equal(enrollment.attempt_number,1);

    const grades=(await db.query(
      "select grade_type,grade_value,grade_source from public.academic_history_grades where enrollment_id=$1 order by grade_type",
      [first.enrollment_id]
    )).rows;
    assert.deepEqual(grades.map(row=>row.grade_type),['MFD','MT1','MT2','MT3']);
    assert.equal(Number(grades.find(row=>row.grade_type==='MFD').grade_value),12);
    assert.ok(grades.every(row=>row.grade_source==='manual'));

    const second=await saveTerm(scenario.student,scenario.classCode,scenario.year,first.enrollment_id,[14,15,16]);
    assert.equal(second.created,false,'A segunda gravação deve editar a mesma matrícula.');
    assert.equal(second.enrollment_id,first.enrollment_id);
    assert.equal((await db.query(
      "select grade_value::int from public.academic_history_grades where enrollment_id=$1 and grade_type='MFD'",
      [first.enrollment_id]
    )).rows[0].grade_value,15);
  }

  await assert.rejects(()=>saveTerm('student-9','6','2024/2025'));
  assert.equal((await db.query('select count(*)::int n from public.academic_history_enrollments')).rows[0].n,2);
  assert.equal((await db.query(
    "select count(*)::int n from public.academic_history_audit_log where entity_type='academic_history_enrollment' and action in ('created','corrected')"
  )).rows[0].n,4);
  console.log('PASS: edição manual de 9.ª Classe e EJA2, criação, actualização, MFD, proveniência, auditoria e rejeição de classe inválida.');
  await db.end();
})().catch(async error=>{
  console.error(error);
  try{await db.end();}catch{}
  process.exit(1);
});
