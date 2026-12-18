'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {Client}=require('pg');
const requireFromHere=createRequire(__filename);
const XLSX=requireFromHere('xlsx');
const history=require('../js/academic-history-xlsm.js');
const matching=require('../js/academic-history-matching.js');
const parser=require('../js/academic-operational-xlsm.js');
const Import=require('../js/academic-operational-import.js');

globalThis.XLSX=XLSX;
global.window={XLSX,AcademicHistoryXLSM:history,AcademicHistoryMatching:matching};

const db=new Client({connectionString:process.env.DATABASE_URL});
const migration=fs.readFileSync('supabase/migrations/20261217100000_operational_year_import.sql','utf8');
const fixture=fs.readFileSync('tests/fixtures/operational-import-postgres.sql','utf8');
const admin='11111111-1111-4111-8111-111111111111';
const dir=path.join(process.cwd(),'modelos-historico-escolar');

function normalizeDate(value){
  const raw=String(value||'').trim();
  const iso=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dmy=raw.match(/^(\d{1,2})[\/. -](\d{1,2})[\/. -](\d{4})$/);
  return iso?iso[1]+'-'+iso[2]+'-'+iso[3]:
    dmy?dmy[3]+'-'+dmy[2].padStart(2,'0')+'-'+dmy[1].padStart(2,'0'):'';
}
const normalizeSex=value=>/^(f|fem|feminino)$/i.test(String(value||''))?'F':
  /^(m|masc|masculino)$/i.test(String(value||''))?'M':'';

function buildAnonymizers(parsedBooks){
  const rows=parsedBooks.flatMap(book=>book.parsed.students);
  const names=[...new Set(rows.map(row=>matching.normalizeStudentName(row.source_full_name)))].sort();
  const tokens=[...new Set(names.flatMap(name=>name.split(' ').filter(Boolean)))].sort();
  const tokenIds=new Map();
  const tokenCounters=new Map();
  for(const token of tokens){
    if(token.length===1){tokenIds.set(token,token);continue;}
    const initial=token[0],next=(tokenCounters.get(initial)||0)+1;
    tokenCounters.set(initial,next);
    tokenIds.set(token,initial+String(next).padStart(4,'0'));
  }
  const processes=[...new Set(rows.map(row=>matching.normalizeProcessNumber(row.source_process_number)).filter(Boolean))].sort();
  const births=[...new Set(rows.map(row=>normalizeDate(row.source_birth_date)).filter(Boolean))].sort();
  return {
    name:value=>matching.normalizeStudentName(value).split(' ').filter(Boolean).map(token=>tokenIds.get(token)||'X9999').join(' '),
    process:value=>value?'PROC-TESTE-'+String(processes.indexOf(matching.normalizeProcessNumber(value))+1).padStart(4,'0'):'',
    birth:value=>value?'2000-'+String(Math.floor(births.indexOf(normalizeDate(value))/28)+1).padStart(2,'0')+'-'+String((births.indexOf(normalizeDate(value))%28)+1).padStart(2,'0'):'',
    sex:value=>normalizeSex(value)
  };
}
function anonymizeAndMatch(parsedBooks,year,currentStudents,anon){
  return parsedBooks.filter(book=>book.parsed.metadata.source_school_year===year).map(book=>{
    const rows=book.parsed.students.map(row=>({
      ...row,
      source_full_name:anon.name(row.source_full_name),
      source_process_number:row.source_process_number?anon.process(row.source_process_number):'',
      source_birth_date:row.source_birth_date?anon.birth(row.source_birth_date):'',
      source_sex:row.source_sex?anon.sex(row.source_sex):''
    }));
    return {...book,parsed:{...book.parsed,students:parser.matchStudents(rows,[],currentStudents)}};
  });
}
function countRows(sql){return db.query(sql).then(result=>Number(result.rows[0].n));}

(async()=>{
  const files=fs.readdirSync(dir).filter(name=>/\.xlsm$/i.test(name)).sort();
  assert.equal(files.length,10,'A simulação integral exige os dez livros XLSM.');
  const parsedBooks=files.map(file=>{
    const parsed=parser.parseWorkbookBuffer(fs.readFileSync(path.join(dir,file)),file,{XLSX});
    return {fileName:file,parsed};
  });
  const anon=buildAnonymizers(parsedBooks);
  const sourceIdentityDiagnostics=parsedBooks.map(book=>({
    file:book.fileName,
    total:book.parsed.students.length,
    sourceManual:book.parsed.students.filter(row=>row.source_identity_status==='manual_review').length,
    sourceUnique:book.parsed.students.filter(row=>row.source_identity_status==='unique_name').length,
    sourceOrderMissing:book.parsed.students.filter(row=>!String(row.source_order_number||'').trim()).length,
    finalMissing:book.parsed.students.filter(row=>!row.diagnostics?.has_final).length,
    missingFinalRows:book.parsed.students.filter(row=>!row.diagnostics?.has_final).map(row=>({
      class_code:book.parsed.metadata.source_class_code,source_sheet:row.source_sheet||'',
      source_row:row.source_row||null,order_number:row.source_order_number||'',
      final_status:row.final_status||'',source_status:row.diagnostics?.source_status||'',has_mini:!!row.diagnostics?.has_mini,
      mini_grade_count:(row.mini_grades||[]).length,
      final_order_match_count:row.diagnostics?.final_order_match_count||0,
      final_order_candidate_rows:row.diagnostics?.final_order_candidate_rows||[],
      identity_status:row.source_identity_status||''
    })),
    miniMissing:book.parsed.students.filter(row=>!row.diagnostics?.has_mini).length,
    identityAmbiguous:book.parsed.students.filter(row=>row.diagnostics?.identity_ambiguous).length
  }));
  console.log('SOURCE_IDENTITY_DIAGNOSTICS',JSON.stringify(sourceIdentityDiagnostics));
  assert.equal(sourceIdentityDiagnostics.reduce((sum,item)=>sum+item.sourceManual,0),0,
    'Os dez livros não devem conter ambiguidades internas na lista nominal.');


  const firstBooks=anonymizeAndMatch(parsedBooks,'2024/2025',[],anon);
  const firstPreview=Import.buildPreview({
    workbooks:firstBooks,existingStudents:[],schoolYear:'2024/2025',
    existingYear:false,isFirstOperationalYear:true
  });
  assert.equal(firstPreview.can_commit,true,'2024/2025 deve passar sem bloqueios.');
  assert.equal(firstPreview.summary.students,242);
  assert.equal(firstPreview.summary.notes,3122);

  await db.connect();
  await db.query(fixture);
  await db.query(migration);
  await db.query("insert into auth.users(id) values($1)",[admin]);
  await db.query("insert into public.profiles(id,status,role) values($1,'active','admin')",[admin]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
  const security=await db.query(`
    select
      (select relrowsecurity from pg_class where oid='public.operational_year_import_pending_reviews'::regclass) as rls_enabled,
      has_table_privilege('authenticated','public.operational_year_import_pending_reviews','SELECT') as authenticated_can_read,
      has_function_privilege('authenticated','public.sge_resolve_operational_year_import_review(text,text,text,boolean,boolean)','EXECUTE') as authenticated_can_resolve,
      has_function_privilege('anon','public.sge_resolve_operational_year_import_review(text,text,text,boolean,boolean)','EXECUTE') as anon_can_resolve
  `);
  assert.equal(security.rows[0].rls_enabled,true,'A fila de revisão tem de ter RLS activo.');
  assert.equal(security.rows[0].authenticated_can_read,true,'O cliente autenticado deve conseguir consultar a fila, sujeito à política administrativa.');
  assert.equal(security.rows[0].authenticated_can_resolve,true,'A função de resolução deve estar concedida ao utilizador autenticado.');
  assert.equal(security.rows[0].anon_can_resolve,false,'Utilizadores anónimos não podem resolver pendências.');
  for(const [classCode,learningPath] of [['7','regular'],['8','regular'],['9','regular'],['EJA1','eja'],['EJA2','eja']]){
    await db.query(
      "insert into public.academic_history_curricula(curriculum_key,curriculum_name,learning_path,class_code) values($1,$2,$3,$4)",
      ['test-'+classCode,'Currículo de teste '+classCode,learningPath,classCode]
    );
  }

  const committed=await db.query(
    "select public.sge_commit_operational_year_import($1::jsonb) as result",
    [JSON.stringify(firstPreview.payload)]
  );
  assert.equal(committed.rows[0].result.status,'committed');
  assert.equal(Number(committed.rows[0].result.students_imported),242);
  assert.equal(await countRows('select count(*)::int n from public.alunos'),242);
  assert.equal(await countRows('select count(*)::int n from public.academic_history_enrollments'),242);
  assert.equal(await countRows('select count(*)::int n from public.notas'),3122);
  assert.ok(await countRows("select count(*)::int n from public.academic_history_grades where grade_type='OTHER' and assessment_period='MF'" )>0,
    'As classificações MF pós-exame devem ser preservadas como OTHER/MF, sem se confundirem com MFD.');

  const firstYearStudents=firstPreview.payload.students.map(item=>({
    ...item.student,school_year:'2024/2025',class_code:item.student.classe||'',
    final_status:item.source?.final_status||''
  }));
  const secondBooks=anonymizeAndMatch(parsedBooks,'2025/2026',firstYearStudents,anon);
  console.log('SECOND_YEAR_MATCH_BY_FILE',JSON.stringify(secondBooks.map(book=>({
    file:book.fileName,
    total:book.parsed.students.length,
    auto:book.parsed.students.filter(row=>row.match_status==='auto_matched').length,
    new:book.parsed.students.filter(row=>row.match_status==='new_student').length,
    manual:book.parsed.students.filter(row=>row.match_status==='manual_review').length,
    manualCandidateClasses:book.parsed.students.filter(row=>row.match_status==='manual_review').reduce((acc,row)=>{
      for(const item of row.match_candidates||[]){
        const candidate=firstYearStudents.find(student=>String(student.id)===String(item.id));
        const key=String(candidate?.classe||'unknown');
        acc[key]=(acc[key]||0)+1;
      }
      return acc;
    },{}),
    manualEvidence:book.parsed.students.filter(row=>row.match_status==='manual_review').reduce((acc,row)=>{
      const sourceBirth=normalizeDate(row.source_birth_date),sourceSex=normalizeSex(row.source_sex);
      for(const item of row.match_candidates||[]){
        const candidate=firstYearStudents.find(student=>String(student.id)===String(item.id));
        const candidateBirth=normalizeDate(candidate?.dnasc),candidateSex=normalizeSex(candidate?.sexo);
        acc.candidates++;
        if(sourceBirth&&candidateBirth&&sourceBirth===candidateBirth)acc.birthDateMatches++;
        if(sourceSex&&candidateSex&&sourceSex===candidateSex)acc.sexMatches++;
        if(sourceBirth&&candidateBirth&&sourceBirth!==candidateBirth)acc.birthDateConflicts++;
        if(sourceSex&&candidateSex&&sourceSex!==candidateSex)acc.sexConflicts++;
        if(sourceBirth&&candidateBirth&&sourceBirth===candidateBirth&&sourceSex&&candidateSex&&sourceSex===candidateSex)acc.birthAndSexMatches++;
      }
      return acc;
    },{candidates:0,birthDateMatches:0,sexMatches:0,birthDateConflicts:0,sexConflicts:0,birthAndSexMatches:0}),
    reasons:[...new Set(book.parsed.students.filter(row=>row.match_status==='manual_review').flatMap(row=>(row.match_candidates||[]).map(candidate=>candidate.reason)))]
  }))));
  const secondPreview=Import.buildPreview({
    workbooks:secondBooks,existingStudents:firstYearStudents,schoolYear:'2025/2026',
    existingYear:false,isFirstOperationalYear:false
  });
  console.log('SECOND_YEAR_MATCH_DIAGNOSTICS',JSON.stringify({summary:secondPreview.summary,statuses:secondPreview.students.reduce((acc,item)=>{acc[item.match_status]=(acc[item.match_status]||0)+1;return acc;},{})}));
  assert.equal(secondPreview.summary.students,264);
  assert.equal(secondPreview.summary.matched_students,83,
    'Os 83 nomes únicos comuns entre anos devem preservar a identidade mestre.');
  const identityReviews=secondPreview.students.filter(item=>item.match_status==='manual_review').length;
  const newStudents=secondPreview.students.filter(item=>item.match_status==='new_student').length;
  assert.equal(secondPreview.summary.new_students,169,
    'A filtragem por progressão deve evitar candidatos de classes incompatíveis.');
  assert.equal(identityReviews,12,
    'Apenas os doze casos com coincidências parciais em classes compatíveis devem exigir revisão.');
  assert.equal(secondPreview.students.filter(item=>item.match_status==='auto_matched').length+
    identityReviews+newStudents,264,'Cada aluno deve ter exactamente um estado de correspondência.');
  assert.equal(secondPreview.warnings.filter(warning=>warning.code==='missing_final_row_included').length,9,
    'Os nove alunos EJA sem linha na Pauta Final devem ser incluídos e assinalados como lacuna documental.');
  const studentsWithoutFinal=secondPreview.students.filter(item=>item.source.diagnostics?.has_final===false);
  assert.equal(studentsWithoutFinal.length,9,'Os nove alunos devem permanecer no conjunto de alunos do ano.');
  assert.ok(studentsWithoutFinal.every(item=>item.notes.length>0),
    'As classificações disponíveis nas Mini-Pautas devem ser preservadas para os nove alunos.');
  assert.equal(secondPreview.errors.filter(error=>error.code==='missing_final_row').length,0,
    'A ausência da linha na Pauta Final não deve excluir nem bloquear estes alunos.');
  assert.equal(secondPreview.errors.filter(error=>error.code==='identity_review').length,0,
    'As ambiguidades são pendências administrativas, não erros que bloqueiam o lote.');
  assert.equal(secondPreview.errors.length,0,
    'Não devem surgir bloqueios de turma por situações individuais que podem ficar pendentes.');
  assert.equal(secondPreview.payload.students.length,252,
    'Os 252 alunos com identidade e classificações seguras devem ser importáveis.');
  assert.equal(secondPreview.payload.pending_review_students.length,identityReviews,
    'Os doze casos ambíguos devem ser guardados separadamente para revisão posterior.');
  assert.equal(secondPreview.summary.pending_review,identityReviews);
  assert.equal(secondPreview.can_commit,true,
    'A importação parcial deve poder ser confirmada mesmo com casos administrativos pendentes.');

  const secondCommitted=await db.query(
    "select public.sge_commit_operational_year_import($1::jsonb) as result",
    [JSON.stringify(secondPreview.payload)]
  );
  assert.equal(secondCommitted.rows[0].result.status,'committed');
  assert.equal(Number(secondCommitted.rows[0].result.students_imported),252);
  assert.equal(Number(secondCommitted.rows[0].result.pending_review_count),identityReviews);
  assert.equal(await countRows("select count(*)::int n from public.alunos where data->>'anoLectivo'='2025/2026'"),252);
  assert.equal(await countRows("select count(*)::int n from public.operational_year_import_pending_reviews where batch_id='"+secondPreview.payload.id+"' and status='pending'"),identityReviews);
  assert.equal(await countRows("select count(*)::int n from public.operational_academic_years where school_year='2025/2026'"),1);

  const pending=secondPreview.payload.pending_review_students.find(item=>item.candidates?.length)||secondPreview.payload.pending_review_students[0];
  assert.ok(pending,'Deve existir pelo menos uma pendência administrativa.');
  const candidateId=pending.candidates?.[0]?.id||null;
  const confirmNew=!candidateId;
  const resolved=await db.query(
    "select public.sge_resolve_operational_year_import_review($1,$2,$3,$4) as result",
    [secondPreview.payload.id,pending.review_id,candidateId,confirmNew]
  );
  assert.equal(resolved.rows[0].result.status,'resolved');
  const resolutionAudit=await db.query(
    "select action,reason,after_data from public.academic_history_audit_log where entity_type='operational_year_import_review' and entity_id=$1 limit 1",
    [pending.review_id]
  );
  assert.equal(resolutionAudit.rows[0]?.action,'updated',
    'A resolução administrativa deve usar uma acção permitida pela auditoria.');
  assert.match(resolutionAudit.rows[0]?.reason||'',/Resolução administrativa/,
    'A auditoria deve identificar explicitamente a resolução da pendência.');
  assert.equal(resolutionAudit.rows[0]?.after_data?.batch_id,secondPreview.payload.id);

  assert.equal(await countRows("select count(*)::int n from public.operational_year_import_pending_reviews where batch_id='"+secondPreview.payload.id+"' and status='pending'"),identityReviews-1);
  assert.equal(await countRows("select count(*)::int n from public.alunos where id='"+pending.item.student.id+"'"),1);
  const resolvedAgain=await db.query(
    "select public.sge_resolve_operational_year_import_review($1,$2,$3,$4) as result",
    [secondPreview.payload.id,pending.review_id,candidateId,confirmNew]
  );
  assert.equal(resolvedAgain.rows[0].result.status,'already_resolved',
    'A resolução repetida deve ser idempotente e não duplicar o aluno.');
  assert.equal(await countRows("select count(*)::int n from public.alunos where id='"+pending.item.student.id+"'"),1);

  const secondRollback=await db.query(
    "select public.sge_rollback_operational_year_import($1) as result",
    [secondPreview.payload.id]
  );
  assert.equal(secondRollback.rows[0].result.status,'rolled_back');
  assert.equal(await countRows("select count(*)::int n from public.alunos where data->>'anoLectivo'='2025/2026'"),0);
  assert.equal(await countRows("select count(*)::int n from public.operational_year_import_pending_reviews where batch_id='"+secondPreview.payload.id+"' and status='pending'"),0);
  assert.equal(await countRows("select count(*)::int n from public.operational_year_import_pending_reviews where batch_id='"+secondPreview.payload.id+"' and status='cancelled'"),identityReviews-1,
    'A reversão deve cancelar as pendências que ainda não tinham sido resolvidas.');
  assert.equal(await countRows("select count(*)::int n from public.operational_year_import_pending_reviews where batch_id='"+secondPreview.payload.id+"' and status='rolled_back'"),1,
    'A pendência já resolvida deve ficar explicitamente marcada como revertida.');
  assert.equal(await countRows("select count(*)::int n from public.operational_academic_years where school_year='2025/2026'"),0,
    'A reversão integral deve remover o registo operacional do ano criado pelo lote.');

  const rollback=await db.query(
    "select public.sge_rollback_operational_year_import($1) as result",
    [firstPreview.payload.id]
  );
  assert.equal(rollback.rows[0].result.status,'rolled_back');
  for(const table of ['alunos','notas','academic_history_enrollments','academic_history_grades','academic_history_student_links','academic_history_students']){
    assert.equal(await countRows('select count(*)::int n from public.'+table),0,
      'A reversão deve repor a tabela '+table+' no estado inicial.');
  }
  assert.equal(await countRows("select count(*)::int n from public.operational_year_import_batches where batch_id='"+firstPreview.payload.id+"' and status='rolled_back'"),1);
  assert.equal(await countRows("select count(*)::int n from public.operational_academic_years where school_year='2024/2025'"),0);

  console.log(JSON.stringify({
    simulation:'PASS',
    books:files.length,
    year_2024_2025:{students:firstPreview.summary.students,notes:firstPreview.summary.notes,committed:true,rolled_back:true},
    year_2025_2026:{students:secondPreview.summary.students,imported:secondPreview.payload.students.length,matched:secondPreview.summary.matched_students,new_students:secondPreview.summary.new_students,identity_reviews:identityReviews,included_missing_final_rows:9,partial_commit:true,resolution_tested:true,rolled_back:true},
    final_database_state:'baseline_restored',
    production_access:false,
    pii_written_or_logged:false
  }));
  await db.end();
})().catch(async error=>{
  console.error(error);
  try{await db.end()}catch{}
  process.exit(1);
});
