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
const rosterHeaders=new Set();
for(const file of files){
  const buffer=fs.readFileSync(path.join(dir,file));
  const parsed=parser.parseWorkbookBuffer(buffer,file,{XLSX});
  const workbook=XLSX.read(buffer,{type:'array',cellFormula:true,cellDates:true});
  const headerAliases=new Set(['nome','nome do aluno','nome completo','matricula','n processo','numero de processo','processo','data de nascimento','nascimento','genero','sexo','n','ord','ordem']);
  for(const sheetName of parsed.diagnostics.roster_sheets||[]){
    const rows=XLSX.utils.sheet_to_json(workbook.Sheets[sheetName],{header:1,blankrows:false});
    for(const row of rows.slice(0,45))for(const cell of row||[]){
      const label=String(cell??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
      if(headerAliases.has(label))rosterHeaders.add(label);
    }
  }
  const year=parsed.metadata.source_school_year;
  assert.ok(['2024/2025','2025/2026'].includes(year),`Ano inválido em ${file}.`);
  yearCounts.set(year,(yearCounts.get(year)||0)+1);
  for(const student of parsed.students){
    sourceRows.push({
      file,year,
      class_code:parsed.metadata.source_class_code,
      source_row:student.source_row,
      source_identity_status:student.source_identity_status,
      source_full_name:student.source_full_name,
      source_process_number:student.source_process_number||'',
      source_birth_date:student.source_birth_date||'',
      source_sex:student.source_sex||'',
      source_status:student.source_status||'',
      source_order_number:student.source_order_number||'',
      has_final:!!student.diagnostics?.has_final,
      has_mini:!!student.diagnostics?.has_mini,
      final_grade_count:student.diagnostics?.final_grade_count||0,
      mini_grade_count:student.diagnostics?.mini_grade_count||0,
      final_status:student.final_status||''
    });
  }
}
assert.equal(yearCounts.get('2024/2025'),5,'2024/2025 deve conter cinco livros.');
assert.equal(yearCounts.get('2025/2026'),5,'2025/2026 deve conter cinco livros.');
assert.ok(sourceRows.length>0,'Os livros não produziram alunos para validar.');

const normalizeSex=value=>/^(f|fem|feminino)$/i.test(String(value||''))?'F':
  /^(m|masc|masculino)$/i.test(String(value||''))?'M':'';
const normalizeDate=value=>{
  const raw=String(value||'').trim();
  const iso=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const dmy=raw.match(/^(\d{1,2})[\/. -](\d{1,2})[\/. -](\d{4})$/);
  return iso?iso[1]+'-'+iso[2]+'-'+iso[3]:
    dmy?dmy[3]+'-'+dmy[2].padStart(2,'0')+'-'+dmy[1].padStart(2,'0'):'';
};
const nameGroups=new Map();
for(const row of sourceRows){
  const name=matching.normalizeStudentName(row.source_full_name);
  if(!nameGroups.has(name))nameGroups.set(name,[]);
  nameGroups.get(name).push(row);
}

const identities=[];
const identityByRow=new Map();
let conflictingNameGroups=0;
let sameYearDuplicateGroups=0;
for(const [name,rows] of nameGroups){
  const years=new Map();
  for(const row of rows)years.set(row.year,(years.get(row.year)||0)+1);
  const sameYearDuplicate=[...years.values()].some(count=>count>1);
  const processes=new Set(rows.map(row=>matching.normalizeProcessNumber(row.source_process_number)).filter(Boolean));
  const births=new Set(rows.map(row=>normalizeDate(row.source_birth_date)).filter(Boolean));
  const sexes=new Set(rows.map(row=>normalizeSex(row.source_sex)).filter(Boolean));
  const conflict=processes.size>1||births.size>1||sexes.size>1;
  if(sameYearDuplicate||conflict){
    if(sameYearDuplicate)sameYearDuplicateGroups++;
    if(conflict)conflictingNameGroups++;
    for(const row of rows){
      const identity={key:name+'|review:'+row.year+':'+row.file+':'+row.source_row,rows:[row],manualReview:true};
      identities.push(identity);
      identityByRow.set(row,identity);
    }
  }else{
    const identity={key:name,rows,manualReview:false};
    identities.push(identity);
    for(const row of rows)identityByRow.set(row,identity);
  }
}

const ordered=identities.sort((a,b)=>a.key.localeCompare(b.key));
const normalizedNames=[...nameGroups.keys()];
const fakeNameBySourceName=new Map(normalizedNames.sort().map((name,index)=>
  [name,'Aluno'+String(index+1).padStart(4,'0')+' Pessoa'+String(index+1).padStart(4,'0')]));
const syntheticRoster=ordered.flatMap((identity,index)=>{
  const n=String(index+1).padStart(4,'0');
  const birth=new Date(Date.UTC(2000,0,1+index%365)).toISOString().slice(0,10);
  const sex=index%2?'M':'F';
  identity.synthetic={
    id:'matricula-teste-'+n,
    masterId:'identidade-teste-'+n,
    name:fakeNameBySourceName.get(matching.normalizeStudentName(identity.rows[0].source_full_name)),
    process_number:identity.rows.some(row=>matching.normalizeProcessNumber(row.source_process_number))?'PROC-TESTE-'+n:'',
    birth_date:identity.rows.some(row=>normalizeDate(row.source_birth_date))?birth:'',
    sex:identity.rows.some(row=>normalizeSex(row.source_sex))?sex:''
  };
  const prior=identity.rows.find(row=>row.year==='2024/2025');
  if(!prior)return [];
  return [{...identity.synthetic,school_year:prior.year,class_code:prior.class_code,final_status:prior.final_status||''}];
});

const identityIdByIdentity=new Map(ordered.map(identity=>[identity,identity.synthetic.masterId]));
const syntheticRows=sourceRows.map(row=>{
  const identity=identityByRow.get(row);
  const fake=identity.synthetic;
  return {
    ...row,
    source_full_name:fakeNameBySourceName.get(matching.normalizeStudentName(row.source_full_name)),
    source_process_number:row.source_process_number?fake.process_number:'',
    source_birth_date:row.source_birth_date?fake.birth_date:'',
    source_sex:row.source_sex?fake.sex:'',
    source_school_year:row.year,
    source_identity_status:identity.manualReview?'manual_review':row.source_identity_status
  };
});

const secondYearSources=sourceRows.filter(row=>row.year==='2025/2026');
const secondYearSyntheticRows=syntheticRows.filter(row=>row.year==='2025/2026');
const matched=parser.matchStudents(secondYearSyntheticRows,[],syntheticRoster);
const sampleIndex=secondYearSources.findIndex(row=>identityByRow.get(row)?.rows.some(item=>item.year==='2024/2025'));
if(sampleIndex>=0){
  const sampleIdentity=identityByRow.get(secondYearSources[sampleIndex]);
  const sampleSource=secondYearSyntheticRows[sampleIndex];
  const sampleCandidate=syntheticRoster.find(candidate=>candidate.masterId===sampleIdentity.synthetic.masterId);
  const sampleResult=parser.matchStudents([sampleSource],[],sampleCandidate?[sampleCandidate]:[])[0];
  console.log('OPERATIONAL_IDENTITY_SAMPLE',JSON.stringify({
    source:{name:sampleSource.source_full_name,year:sampleSource.source_school_year,class:sampleSource.class_code},
    candidate:sampleCandidate?{name:sampleCandidate.name,year:sampleCandidate.school_year,class:sampleCandidate.class_code,status:sampleCandidate.final_status}:null,
    result:{status:sampleResult.match_status,reason:sampleResult.match_reason}
  }));
}
const counts={auto_matched:0,manual_review:0,new_student:0};
for(let i=0;i<matched.length;i++){
  const result=matched[i];
  counts[result.match_status]=(counts[result.match_status]||0)+1;
  const identity=identityByRow.get(secondYearSources[i]);
  if(result.match_status==='auto_matched'){
    assert.equal(result.matched_identity_id,identityIdByIdentity.get(identity),
      'A identidade fictícia deve conservar o mesmo masterId entre anos.');
    const previous=identity.rows.find(row=>row.year==='2024/2025');
    const current=identity.rows.find(row=>row.year==='2025/2026');
    if(previous&&current&&previous.class_code!==current.class_code)
      assert.match(String(previous.final_status||'').normalize('NFD').replace(/\\p{M}/gu,'').toLowerCase(),/^(aprovado|apto|transita)$/,'Não pode haver progressão automática de reprovados.');
  }else if(result.match_status!=='manual_review'&&result.match_status!=='new_student'){
    assert.fail('Estado de correspondência inesperado.');
  }
}

const repeatedAcrossYears=ordered.filter(identity=>
  new Set(identity.rows.map(row=>row.year)).size===2).length;
const transitionCounts={};
for(const identity of ordered){
  const previous=identity.rows.find(row=>row.year==='2024/2025');
  const current=identity.rows.find(row=>row.year==='2025/2026');
  if(previous&&current){
    const transition=String(previous.class_code||'?')+'->'+String(current.class_code||'?');
    transitionCounts[transition]=(transitionCounts[transition]||0)+1;
  }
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
  birth_date:sourceRows.filter(row=>normalizeDate(row.source_birth_date)).length,
  sex:sourceRows.filter(row=>normalizeSex(row.source_sex)).length
};
const sourceManualReview=sourceRows.filter(row=>row.source_identity_status==='manual_review').length;
assert.ok(counts.auto_matched>0,'Nenhuma associação automática foi validada.');
assert.equal(counts.manual_review,0,'Nomes fictícios únicos não podem criar falsos candidatos parciais.');

console.log(JSON.stringify({
  validation:'PASS',
  books:files.length,
  source_students:sourceRows.length,
  synthetic_current_students:syntheticRoster.length,
  repeated_identities_across_years:repeatedAcrossYears,
  normalized_names_present_in_both_years:namesAcrossYears,
  process_numbers_present_in_both_years:processNumbersAcrossYears,
  roster_headers_detected:[...rosterHeaders].sort(),
  identifier_coverage:identifierCoverage,
  class_transitions:transitionCounts,
  conflicting_name_groups_manual_review:conflictingNameGroups,
  duplicate_name_groups_within_year_manual_review:sameYearDuplicateGroups,
  source_rows_already_flagged_for_manual_review:sourceManualReview,
  missing_final_rows:sourceRows.filter(row=>!row.has_final).map(row=>({
    year:row.year,class_code:row.class_code,source_row:row.source_row,
    order_number:row.source_order_number,source_status:row.source_status||'',
    has_mini:row.has_mini,mini_grade_count:row.mini_grade_count,
    final_grade_count:row.final_grade_count,
    classification:/desist/i.test(row.source_status||'')?'desistente':
      (row.mini_grade_count===0&&row.final_grade_count===0?'sem_classificacoes':'bloqueio_revisao')
  })),
  auto_matched:counts.auto_matched,
  manual_review:counts.manual_review,
  unmatched:counts.new_student,
  pii_written_or_logged:false
}));
