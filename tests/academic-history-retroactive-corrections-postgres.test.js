'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {Client}=require('pg');
const db=new Client({connectionString:process.env.DATABASE_URL});
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const manualMigration=fs.readFileSync('supabase/migrations/20261215195000_manual_academic_history_term_edits.sql','utf8');
const migration=fs.readFileSync('supabase/migrations/20261217120000_academic_history_retroactive_corrections.sql','utf8');
const sessionsMigration=fs.readFileSync('supabase/migrations/20261217130000_academic_history_correction_sessions.sql','utf8');
const propagationMigration=fs.readFileSync('supabase/migrations/20261217160000_academic_history_identity_propagation.sql','utf8');
const finalStatusMigration=fs.readFileSync('supabase/migrations/20261218120224_academic_history_final_status_council_review.sql','utf8');
const admin='11111111-1111-4111-8111-111111111111';
const academicStudent='22222222-2222-4222-8222-222222222222';

async function preview(enrollmentId,patch,key){
  const result=await db.query(
    'select public.preview_academic_history_correction($1,$2::jsonb,$3,$4) as result',
    [enrollmentId,JSON.stringify(patch),'Correcção histórica confirmada em arquivo escolar',key]
  );
  return result.rows[0].result;
}
async function apply(changeId,version=1){
  const result=await db.query(
    'select public.apply_academic_history_correction($1,$2) as result',[changeId,version]
  );
  return result.rows[0].result;
}

(async()=>{
  await db.connect();
  await db.query(fixture);
  await db.query(`create table public.academic_history_curriculum_disciplines(
    id uuid primary key default gen_random_uuid(),
    curriculum_id uuid not null references public.academic_history_curricula(id),
    discipline_code text not null,discipline_name text not null,aliases text[] not null default '{}',
    sort_order integer not null,required_for_enrollment boolean not null default true,
    counts_in_average boolean not null default true,counts_in_final_result boolean not null default true,
    appears_on_certificate boolean not null default true,is_foreign_language_slot boolean not null default false,
    created_at timestamptz not null default now(),
    unique(curriculum_id,discipline_code)
  )`);
  await db.query(manualMigration);
  await db.query(`create or replace function private.is_admin() returns boolean
    language sql stable security invoker set search_path='' as $$
      select exists(select 1 from public.profiles p where p.id=auth.uid() and p.status='active' and lower(p.role)='admin')
    $$`);
  await db.query('create table public.academic_year_closures(id uuid primary key default gen_random_uuid(),school_year text not null,status text not null,previous_version_id uuid)');
  await db.query('create table public.academic_year_archives(id uuid primary key default gen_random_uuid(),closure_id uuid not null references public.academic_year_closures(id),archive_status text not null)');
  await db.query(migration);
  await db.query(sessionsMigration);
  await db.query(propagationMigration);
  await db.query(finalStatusMigration);

  await db.query('insert into auth.users(id) values($1)',[admin]);
  await db.query("insert into public.profiles(id,status,role) values($1,'active','admin')",[admin]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);

  await db.query(`insert into public.academic_history_students(id,full_name,full_name_normalized)
    values($1,'Aluno Histórico','ALUNO HISTORICO')`,[academicStudent]);
  const curr7=await db.query(`insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code)
    values('regular-7-test','7.ª Classe teste','regular','7') returning id`);
  const curr8=await db.query(`insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code)
    values('regular-8-test','8.ª Classe teste','regular','8') returning id`);
  const curr9=await db.query(`insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code)
    values('regular-9-test','9.ª Classe teste','regular','9') returning id`);
  const sourceEnrollment=await db.query(`insert into public.academic_history_enrollments
    (academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,learning_path,attempt_number,final_status)
    values($1,$2,'2024/2025','7','A','1','Tarde','regular',1,'aprovado') returning id`,[academicStudent,curr7.rows[0].id]);
  const laterEnrollment=await db.query(`insert into public.academic_history_enrollments
    (academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,learning_path,attempt_number,final_status)
    values($1,$2,'2025/2026','8','X','8','Manhã','regular',1,'aprovado') returning id`,[academicStudent,curr8.rows[0].id]);
  const thirdEnrollment=await db.query(`insert into public.academic_history_enrollments
    (academic_student_id,curriculum_id,school_year,class_code,group_name,order_number,shift,learning_path,attempt_number,final_status)
    values($1,$2,'2026/2027','9','C','3','Tarde','regular',1,'aprovado') returning id`,[academicStudent,curr9.rows[0].id]);
  const sourceGrade=await db.query(`insert into public.academic_history_grades
    (enrollment_id,discipline_code,discipline_name,grade_type,grade_value,raw_value)
    values($1,'matematica','Matemática','MT1',10,'10') returning id`,[sourceEnrollment.rows[0].id]);
  const laterGrade=await db.query(`insert into public.academic_history_grades
    (enrollment_id,discipline_code,discipline_name,grade_type,grade_value,raw_value)
    values($1,'matematica','Matemática','MT1',16,'16') returning id`,[laterEnrollment.rows[0].id]);
  await db.query("update public.academic_history_grades set grade_source='manual' where id=$1",[laterGrade.rows[0].id]);
  const thirdGrade=await db.query(`insert into public.academic_history_grades
    (enrollment_id,discipline_code,discipline_name,grade_type,grade_value,raw_value)
    values($1,'matematica','Matemática','MT1',18,'18') returning id`,[thirdEnrollment.rows[0].id]);
  await db.query("insert into public.academic_history_student_links(academic_student_id,current_student_id,current_school_year,linked_by,link_method) values($1,'history-student-2025','2025/2026',$2,'manual'),($1,'history-student-2026','2026/2027',$2,'manual')",[academicStudent,admin]);
  await db.query("insert into public.alunos(id,data) values"+
    "('history-student-2025',jsonb_build_object('anoLectivo','2025/2026','classe','8','processo',null,'dnasc',null,'sexo',null)),"+
    "('history-student-2026',jsonb_build_object('anoLectivo','2026/2027','classe','9','nome',null,'processo',null,'dnasc',null,'sexo',null))");
  const closure=await db.query("insert into public.academic_year_closures(school_year,status) values('2024/2025','archived') returning id");
  const closureLater=await db.query("insert into public.academic_year_closures(school_year,status) values('2025/2026','archived') returning id");
  const closureThird=await db.query("insert into public.academic_year_closures(school_year,status) values('2026/2027','archived') returning id");
  const closureUnverified=await db.query("insert into public.academic_year_closures(school_year,status) values('2023/2024','archived') returning id");
  for(const row of [closure.rows[0],closureLater.rows[0],closureThird.rows[0]]){
    await db.query("insert into public.academic_year_archives(closure_id,archive_status) values($1,'verified')",[row.id]);
  }

  const patch={student:{full_name:'Aluno Corrigido',process_number:'P-009'},enrollment:{group_name:'B',order_number:'12'},grades:[{grade_id:sourceGrade.rows[0].id,grade_value:14}]};
  await assert.rejects(()=>preview(sourceEnrollment.rows[0].id,patch,'without-session'));
  const session=await db.query("select public.open_historical_academic_correction_session($1,$2) as result",[closure.rows[0].id,'Revisão administrativa do arquivo escolar 2024/2025']);
  assert.equal(session.rows[0].result.status,'open');
  await assert.rejects(()=>db.query("select public.open_historical_academic_correction_session($1,$2)",[closureUnverified.rows[0].id,'Revisão do arquivo sem verificação']));
  const sameSession=await db.query("select public.open_historical_academic_correction_session($1,$2) as result",[closure.rows[0].id,'Revisão administrativa do arquivo escolar 2024/2025']);
  assert.equal(sameSession.rows[0].result.session_id,session.rows[0].result.session_id);
  const prepared=await preview(sourceEnrollment.rows[0].id,patch,'correction-1');
  assert.equal(prepared.status,'previewed');
  const operationalSnapshotCount=(await db.query("select count(*)::int n from public.academic_history_change_operational_snapshots where change_set_id=$1",[prepared.change_set_id])).rows[0].n;
  assert.equal(operationalSnapshotCount,2,'Os dois registos posteriores devem ter snapshots de propagação selectiva.');
  const operationalConflictCount=(await db.query("select count(*)::int n from public.academic_history_change_dependencies where change_set_id=$1 and dependency_type='manual_override' and dependency_status='manual_conflict' and details ? 'operational_field'",[prepared.change_set_id])).rows[0].n;
  assert.equal(operationalConflictCount,1,'O campo manual divergente do ano posterior deve gerar conflito.');
  assert.equal(prepared.impact.later_enrollments_affected,2);
  assert.equal(prepared.impact.manual_override_conflicts,2);
  assert.equal(prepared.impact.operational_identity_records_to_update,2);
  assert.equal(prepared.impact.requires_council_review,true);
  const same=await preview(sourceEnrollment.rows[0].id,patch,'correction-1');
  assert.equal(same.change_set_id,prepared.change_set_id);
  assert.equal(same.idempotent,true);

  const applied=await apply(prepared.change_set_id);
  assert.equal(applied.status,'applied');
  const sourceAfter=(await db.query('select group_name,order_number,order_number_source from public.academic_history_enrollments where id=$1',[sourceEnrollment.rows[0].id])).rows[0];
  assert.equal(sourceAfter.group_name,'B');
  assert.equal(sourceAfter.order_number,'12');
  assert.equal(sourceAfter.order_number_source,'manual');
  assert.equal((await db.query('select grade_value::int from public.academic_history_grades where id=$1',[sourceGrade.rows[0].id])).rows[0].grade_value,14);
  const identityAfter=(await db.query('select full_name,process_number,process_number_normalized from public.academic_history_students where id=$1',[academicStudent])).rows[0];
  assert.equal(identityAfter.full_name,'Aluno Corrigido');
  assert.equal(identityAfter.process_number,'P-009');
  assert.equal(identityAfter.process_number_normalized,'p009');
  assert.equal((await db.query('select count(*)::int n from public.academic_history_enrollments where academic_student_id=$1',[academicStudent])).rows[0].n,3);
  assert.equal((await db.query('select group_name from public.academic_history_enrollments where id=$1',[laterEnrollment.rows[0].id])).rows[0].group_name,'X');
  assert.equal((await db.query('select grade_value::int from public.academic_history_grades where id=$1',[laterGrade.rows[0].id])).rows[0].grade_value,16);
  assert.equal((await db.query('select group_name from public.academic_history_enrollments where id=$1',[thirdEnrollment.rows[0].id])).rows[0].group_name,'C');
  assert.equal((await db.query('select grade_value::int from public.academic_history_grades where id=$1',[thirdGrade.rows[0].id])).rows[0].grade_value,18);
  const laterOperational=(await db.query("select id,data->>'nome' nome,data->>'processo' processo from public.alunos where id='history-student-2025'")).rows[0];
  assert.equal(laterOperational.nome,'Aluno Corrigido');
  assert.equal(laterOperational.nome,'Aluno Corrigido','Campos ausentes em registos posteriores devem receber a correcção histórica.');
  assert.equal(laterOperational.processo,'P-009');
  const conflictingOperational=(await db.query("select data->>'nome' nome,data->>'processo' processo from public.alunos where id='history-student-2026'")).rows[0];
  assert.equal(conflictingOperational.nome,null,'Um campo limpo manualmente no ano posterior não pode ser preenchido pela propagação.');
  assert.equal(conflictingOperational.processo,'P-009','Os outros campos sem conflito devem propagar-se.');
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='opened' where id=$1",[closure.rows[0].id]));
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='opened' where id=$1",[closureLater.rows[0].id]));
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='opened' where id=$1",[closureThird.rows[0].id]));
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='transition_ready' where id=$1",[closureLater.rows[0].id]));
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='transition_ready' where id=$1",[closureThird.rows[0].id]));

  const rolled=await db.query(
    'select public.rollback_academic_history_correction($1,2,$2) as result',
    [prepared.change_set_id,'Reversão do teste de correcção histórica']
  );
  assert.equal(rolled.rows[0].result.status,'rolled_back');
  assert.equal((await db.query('select group_name,order_number from public.academic_history_enrollments where id=$1',[sourceEnrollment.rows[0].id])).rows[0].group_name,'A');
  assert.equal((await db.query('select grade_value::int from public.academic_history_grades where id=$1',[sourceGrade.rows[0].id])).rows[0].grade_value,10);
  const identityRolled=(await db.query('select full_name,process_number from public.academic_history_students where id=$1',[academicStudent])).rows[0];
  assert.equal(identityRolled.full_name,'Aluno Histórico');
  assert.equal(identityRolled.process_number,null);
  const laterRolled=(await db.query("select data->>'nome' nome,data->>'processo' processo from public.alunos where id='history-student-2025'")).rows[0];
  assert.equal(laterRolled.nome,null,'O rollback deve restaurar a ausência original do campo nome no registo operacional.');
  assert.equal(laterRolled.processo,null);
  const conflictRolled=(await db.query("select data->>'nome' nome,data->>'processo' processo from public.alunos where id='history-student-2026'")).rows[0];
  assert.equal(conflictRolled.nome,null);
  assert.equal(conflictRolled.processo,null);
  await db.query("update public.academic_year_closures set status='opened' where id=$1",[closure.rows[0].id]);
  await db.query("update public.academic_year_closures set status='opened' where id=$1",[closureLater.rows[0].id]);
  await db.query("update public.academic_year_closures set status='opened' where id=$1",[closureThird.rows[0].id]);

  const second=await preview(sourceEnrollment.rows[0].id,{grades:[{grade_id:sourceGrade.rows[0].id,grade_value:15}]},'correction-2');
  await apply(second.change_set_id);
  await db.query("select public.ratify_academic_history_correction($1,$2)",[second.change_set_id,'Conselho ratificou a correcção da classificação']);
  await db.query("update public.academic_year_closures set status='archived' where id=$1",[closure.rows[0].id]);
  await db.query("update public.academic_year_closures set status='opened' where id=$1",[closure.rows[0].id]);
  await db.query("update public.academic_year_closures set status='archived' where id=$1",[closureLater.rows[0].id]);
  await db.query("update public.academic_year_closures set status='transition_ready' where id=$1",[closureLater.rows[0].id]);
  await db.query("update public.academic_year_closures set status='opened' where id=$1",[closureLater.rows[0].id]);
  await db.query("update public.academic_year_closures set status='archived' where id=$1",[closureThird.rows[0].id]);
  await db.query("update public.academic_year_closures set status='transition_ready' where id=$1",[closureThird.rows[0].id]);
  await db.query("update public.academic_year_closures set status='opened' where id=$1",[closureThird.rows[0].id]);
  await assert.rejects(()=>db.query(
    'select public.rollback_academic_history_correction($1,2,$2)',
    [second.change_set_id,'Reversão depois de ratificação do Conselho']
  ));

  const third=await preview(sourceEnrollment.rows[0].id,{enrollment:{shift:'Noite'}},'correction-3');
  await apply(third.change_set_id);
  await db.query("update public.academic_history_enrollments set group_name='C' where id=$1",[sourceEnrollment.rows[0].id]);
  await assert.rejects(()=>db.query(
    'select public.rollback_academic_history_correction($1,2,$2)',
    [third.change_set_id,'Reversão após edição concorrente detectada']
  ));

  const duplicateStudent='33333333-3333-4333-8333-333333333333';
  await db.query("insert into public.academic_history_students(id,process_number,process_number_normalized,full_name,full_name_normalized) values($1,'P-999','p999','Outro Aluno','OUTRO ALUNO')",[duplicateStudent]);
  await assert.rejects(()=>preview(sourceEnrollment.rows[0].id,{student:{process_number:'P-999'}},'duplicate-process'));
  await assert.rejects(()=>preview(sourceEnrollment.rows[0].id,{student:{full_name:''}},'empty-name'));
  const racePreview=await preview(sourceEnrollment.rows[0].id,{student:{process_number:'P-010'}},'duplicate-race');
  await db.query("insert into public.academic_history_students(process_number,process_number_normalized,full_name,full_name_normalized) values('P-010','p010','Aluno Concorrente','ALUNO CONCORRENTE')");
  await assert.rejects(()=>apply(racePreview.change_set_id));


  const finalStatusPreview=await db.query(
    'select public.preview_academic_history_final_status_correction($1,$2,$3,$4) as result',
    [sourceEnrollment.rows[0].id,'reprovado','Correcção formal da situação final após revisão documental','final-status-rollback']
  );
  assert.equal(finalStatusPreview.rows[0].result.status,'previewed');
  assert.equal(finalStatusPreview.rows[0].result.impact.requires_council_review,true);
  assert.equal(finalStatusPreview.rows[0].result.impact.later_enrollments_affected,2);
  const finalStatusApplied=await db.query(
    'select public.apply_academic_history_final_status_correction($1,$2) as result',
    [finalStatusPreview.rows[0].result.change_set_id,1]
  );
  assert.equal(finalStatusApplied.rows[0].result.council_review_status,'pending');
  assert.equal((await db.query('select final_status from public.academic_history_enrollments where id=$1',[sourceEnrollment.rows[0].id])).rows[0].final_status,'aprovado');
  assert.equal((await db.query("select data ? 'academicRosterReview' flagged from public.alunos where id='history-student-2025'")).rows[0].flagged,false,'A reversão antes da ratificação não deve criar alerta de progressão.');
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='transition_ready' where id=$1",[closure.rows[0].id]));
  await assert.rejects(()=>db.query("update public.academic_year_closures set status='transition_ready' where id=$1",[closureLater.rows[0].id]));
  const finalStatusRolled=await db.query(
    'select public.rollback_academic_history_final_status_correction($1,$2,$3) as result',
    [finalStatusPreview.rows[0].result.change_set_id,2,'Reversão da proposta de situação final para teste']
  );
  assert.equal(finalStatusRolled.rows[0].result.status,'rolled_back');
  assert.equal((await db.query('select final_status from public.academic_history_enrollments where id=$1',[sourceEnrollment.rows[0].id])).rows[0].final_status,'aprovado');
  const finalStatusRatifyPreview=await db.query(
    'select public.preview_academic_history_final_status_correction($1,$2,$3,$4) as result',
    [sourceEnrollment.rows[0].id,'reprovado','Correcção formal para ratificação pelo Conselho','final-status-ratify']
  );
  const finalStatusRatifyApplied=await db.query(
    'select public.apply_academic_history_final_status_correction($1,$2) as result',
    [finalStatusRatifyPreview.rows[0].result.change_set_id,1]
  );
  assert.equal(finalStatusRatifyApplied.rows[0].result.status,'applied');
  const finalStatusRatified=await db.query(
    'select public.ratify_academic_history_correction($1,$2) as result',
    [finalStatusRatifyPreview.rows[0].result.change_set_id,'Conselho ratificou formalmente a situação final']
  );
  assert.equal(finalStatusRatified.rows[0].result.council_review_status,'ratified');
  assert.equal((await db.query('select final_status from public.academic_history_enrollments where id=$1',[sourceEnrollment.rows[0].id])).rows[0].final_status,'reprovado');
  const laterAfterRatification=await db.query('select final_status,final_observation from public.academic_history_enrollments where id=$1',[laterEnrollment.rows[0].id]);
  assert.equal(laterAfterRatification.rows[0].final_status,'por_apurar','A matrícula na classe imediatamente superior deve ficar por apurar após ratificação da reprovação anterior.');
  assert.match(laterAfterRatification.rows[0].final_observation||'','/VERIFICAR ALUNO/','A matrícula seguinte deve conservar a observação administrativa.');
  assert.equal((await db.query("select data->>'academicRosterReview' review from public.alunos where id='history-student-2025'")).rows[0].review,'VERIFICAR ALUNO','A ratificação de reprovação deve actualizar o alerta da matrícula imediatamente posterior.');
  await assert.rejects(()=>db.query(
    'select public.rollback_academic_history_final_status_correction($1,$2,$3)',
    [finalStatusRatifyPreview.rows[0].result.change_set_id,2,'Reversão proibida após ratificação']
  ));
  const closedSession=await db.query("select public.close_historical_academic_correction_session($1) as result",[session.rows[0].result.session_id]);
  assert.equal(closedSession.rows[0].result.status,'closed');
  assert.equal((await db.query("select count(*)::int n from public.academic_history_audit_log where entity_type='academic_history_correction_session' and entity_id=$1",[session.rows[0].result.session_id])).rows[0].n,2);
  await assert.rejects(()=>preview(sourceEnrollment.rows[0].id,{enrollment:{group_name:'E'}},'closed-session'));
  const expiring=await db.query("select public.open_historical_academic_correction_session($1,$2) as result",[closure.rows[0].id,'Revisão complementar do arquivo escolar']);
  await db.query("update public.academic_history_correction_sessions set expires_at=now()-interval '1 minute' where id=$1",[expiring.rows[0].result.session_id]);
  await assert.rejects(()=>preview(sourceEnrollment.rows[0].id,{enrollment:{group_name:'F'}},'expired-session'));
  const reopened=await db.query("select public.open_historical_academic_correction_session($1,$2) as result",[closure.rows[0].id,'Nova sessão após expiração']);
  assert.equal(reopened.rows[0].result.reused,false);
  assert.notEqual(reopened.rows[0].result.session_id,expiring.rows[0].result.session_id);
  await db.query("select public.close_historical_academic_correction_session($1)",[reopened.rows[0].result.session_id]);
  await assert.rejects(()=>db.query("select public.open_historical_academic_correction_session($1,$2)",[closure.rows[0].id,'curto']));
  await db.query("update public.profiles set role='chefe_secretaria' where id=$1",[admin]);
  await assert.rejects(()=>db.query(
    "select public.preview_academic_history_final_status_correction($1,$2,$3,$4)",
    [sourceEnrollment.rows[0].id,'aprovado','Tentativa sem perfil administrativo','final-status-denied']
  ));
  await assert.rejects(()=>preview(sourceEnrollment.rows[0].id,{enrollment:{group_name:'D'}},'correction-denied'));
  assert.equal((await db.query("select count(*)::int n from public.academic_history_change_sets where idempotency_key='correction-denied'")).rows[0].n,0);

  console.log('PASS: sessão histórica auditada, arquivo verificado obrigatório, reutilização da sessão aberta, bloqueio sem sessão/expirada/fechada, renovação após expiração, idempotência, identidade propagada aos três anos, unicidade do processo, impacto posterior, conflitos, aplicação, Conselho, ratificação, rollback e concorrência.');
  await db.end();
})().catch(async error=>{
  console.error(error);
  try{await db.end();}catch{}
  process.exit(1);
});
