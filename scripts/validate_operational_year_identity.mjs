import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
const XLSX=require('xlsx');
const history=require('../js/academic-history-xlsm.js');
const matching=require('../js/academic-history-matching.js');
const parser=require('../js/academic-operational-xlsm.js');
globalThis.XLSX=XLSX;
global.window={XLSX,AcademicHistoryXLSM:history,AcademicHistoryMatching:matching};

const dir=path.join(process.cwd(),'modelos-historico-escolar');
const files=fs.readdirSync(dir).filter(name=>/\.xlsm$/i.test(name)).sort();
assert.equal(files.length,10,`Esperados 10 livros; encontrados ${files.length}.`);

const sourceRows=[];
const yearCounts=new Map();
for(const file of files){
  const parsed=parser.parseWorkbookBuffer(fs.readFileSync(path.join(dir,file)),file,{XLSX});
  const year=parsed.metadata.source_school_year;
  assert.ok(['2024/2025','2025/2026'].includes(year),`Ano inválido em ${file}.`);
  if(!yearCounts.has(year))yearCounts.set(year,0);
  yearCounts.set(year,yearCounts.get(year)+1);
  for(const student of parsed.students){
    sourceRows.push({
      file,year,
      source_row:student.source_row,
      source_identity_status:student.source_identity_status,
      source_full_name:student.source_full_name,
      source_process_number:student.source_process_number||'',
      source_birth_date:student.source_birth_date||'',
      source_sex:student.source_sex||''
    });
  }
}
assert.equal(yearCounts.get('2024/2025'),5,'2024/2025 deve conter cinco livros.');
assert.equal(yearCounts.get('2025/2026'),5,'2025/2026 deve conter cinco livros.');
assert.ok(sourceRows.length>0,'Os livros não produziram alunos para validar.');

const normalizeSex=value=>/^(f|fem|feminino)$/i.test(String(value||''))?'F':
  /^(m|masc|masculino)$/i.test(String(value||''))?'M':'';
const identityKey=row=>{
  const process=matching.normalizeProcessNumber(row.source_process_number);
  const rawBirth=String(row.source_birth_date||'').trim();
  const iso=rawBirth.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);
  const dmy=rawBirth.match(/^(\\d{1,2})[\\/. -](\\d{1,2})[\\/. -](\\d{4})$/);
  const birth=iso?iso[1]+'-'+iso[2]+'-'+iso[3]:dmy?dmy[3]+'-'+dmy[2].padStart(2,'0')+'-'+dmy[1].padStart(2,'0'):'';
  const sex=normalizeSex(row.source_sex);
  const name=matching.normalizeStudentName(row.source_full_name);
  if(process)return 'process:'+process+'|birth:'+birth+'|sex:'+sex;
  return 'name:'+name+'|birth:'+birth+'|sex:'+sex;
};

const grouped=new Map();
for(const row of sourceRows){
  const key=identityKey(row);
  if(!grouped.has(key))grouped.set(key,[]);
  grouped.get(key).push(row);
}

// Se a mesma identidade aparente surgir duas vezes no mesmo ano, não a fundimos:
// cada ocorrência fica isolada e exige revisão manual.
const identityByRow=new Map();
const identities=new Map();
let sameYearCollisions=0;
for(const [key,rows] of grouped){
  const years=new Map();
  for(const row of rows)years.set(row.year,(years.get(row.year)||0)+1);
  const collision=[...years.values()].some(count=>count>1);
  if(collision){
    sameYearCollisions++;
    for(const row of rows){
      const unique=key+'|collision:'+row.year+':'+row.file+':'+row.source_row;
      identityByRow.set(row,unique);
      identities.set(unique,{key:unique,rows:[row],manualReview:true});
    }
  }else{
    identityByRow.set(rows[0],key);
    identities.set(key,{key,rows,manualReview:false});
  }
}

const ordered=[...identities.values()].sort((a,b)=>a.key.localeCompare(b.key));
const names=[...new Set(sourceRows.map(row=>matching.normalizeStudentName(row.source_full_name)))].sort();
const fakeNameBySourceName=new Map(names.map((name,index)=>[name,'Aluno Teste Nome '+String(index+1).padStart(4,'0')]));
const syntheticRoster=ordered.map((identity,index)=>{
  const n=String(index+1).padStart(4,'0');
  const birth=new Date(Date.UTC(2000,0,1+index%365)).toISOString().slice(0,10);
  const sex=index%2?'M':'F';
  const representative=identity.rows[0];
  identity.synthetic={
    id:'matricula-teste-'+n,
    masterId:'identidade-teste-'+n,
    name:fakeNameBySourceName.get(matching.normalizeStudentName(representative.source_full_name)),
    process_number:'PROC-TESTE-'+n,
    birth_date:birth,
    sex
  };
  return identity.synthetic;
});

const identityIdByKey=new Map(ordered.map(identity=>[identity.key,identity.synthetic.masterId]));
const syntheticRows=sourceRows.map(row=>{
  const key=identityByRow.get(row);
  const identity=identities.get(key);
  const fake=identity.synthetic;
  return {
    ...row,
    source_full_name:fakeNameBySourceName.get(matching.normalizeStudentName(row.source_full_name)),
    source_process_number:fake.process_number,
    source_birth_date:fake.birth_date,
    source_sex:fake.sex,
    source_identity_status:identity.manualReview?'manual_review':row.source_identity_status
  };
});

const matched=parser.matchStudents(syntheticRows,syntheticRoster,[]);
const counts={auto_matched:0,manual_review:0,new_student:0};
for(let i=0;i<matched.length;i++){
  const result=matched[i];
  counts[result.match_status]=(counts[result.match_status]||0)+1;
  const key=identityByRow.get(sourceRows[i]);
  if(result.match_status==='auto_matched'){
    assert.equal(result.matched_identity_id,identityIdByKey.get(key),
      'A mesma identidade fictícia deve conservar o mesmo masterId entre anos.');
  }else if(result.match_status==='new_student'){
    // A divergência de nome pode impedir a associação; fica contabilizada como não resolvida.
    // Nunca se transforma numa associação automática só por coincidência de identificadores.
  }else{
    assert.equal(result.match_status,'manual_review');
  }
}

let repeatedAcrossYears=0;
for(const identity of ordered){
  const years=new Set(identity.rows.map(row=>row.year));
  if(years.size===2)repeatedAcrossYears++;
}

const byName=new Map(),byProcess=new Map();
for(const row of sourceRows){
  const name=matching.normalizeStudentName(row.source_full_name);
  if(!byName.has(name))byName.set(name,new Set());
  byName.get(name).add(row.year);
  const process=matching.normalizeProcessNumber(row.source_process_number);
  if(process){
    if(!byProcess.has(process))byProcess.set(process,new Set());
    byProcess.get(process).add(row.year);
  }
}
const namesAcrossYears=[...byName.values()].filter(years=>years.size===2).length;
const processNumbersAcrossYears=[...byProcess.values()].filter(years=>years.size===2).length;
const identifierCoverage={
  process_number:sourceRows.filter(row=>matching.normalizeProcessNumber(row.source_process_number)).length,
  birth_date:sourceRows.filter(row=>String(row.source_birth_date||'').trim()).length,
  sex:sourceRows.filter(row=>normalizeSex(row.source_sex)).length
};
const sourceManualReview=sourceRows.filter(row=>row.source_identity_status==='manual_review').length;
const manualCandidateReasons={};
for(const result of matched.filter(row=>row.match_status==='manual_review')){
  if(result.match_reason==='ambiguous_source_workbook_identity'){
    manualCandidateReasons.source_workbook_ambiguity=(manualCandidateReasons.source_workbook_ambiguity||0)+1;
    continue;
  }
  const reasons=[...new Set((result.match_candidates||[]).map(candidate=>candidate.reason||'unspecified'))];
  const key=reasons.join('+')||'no_candidate_detail';
  manualCandidateReasons[key]=(manualCandidateReasons[key]||0)+1;
}
assert.ok(counts.auto_matched>0,'Nenhuma associação automática foi validada.');

console.log(JSON.stringify({
  validation:'PASS',
  books:files.length,
  source_students:sourceRows.length,
  synthetic_identities:syntheticRoster.length,
  repeated_identities_across_years:repeatedAcrossYears,
  normalized_names_present_in_both_years:namesAcrossYears,
  process_numbers_present_in_both_years:processNumbersAcrossYears,
  identifier_coverage:identifierCoverage,
  source_rows_already_flagged_for_manual_review:sourceManualReview,
  manual_review_reasons:manualCandidateReasons,
  same_year_identity_collisions_manual_review:sameYearCollisions,
  auto_matched:counts.auto_matched,
  manual_review:counts.manual_review,
  unmatched:counts.new_student,
  unresolved_identity_keys:ordered.filter(identity=>identity.rows.some(row=>matching.normalizeStudentName(row.source_full_name)!==matching.normalizeStudentName(identity.rows[0].source_full_name))).length,
  pii_written_or_logged:false
}));
