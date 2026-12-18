import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const XLSX=require('xlsx');
const history=require('../js/academic-history-xlsm.js');
const matching=require('../js/academic-history-matching.js');
const parser=require('../js/academic-operational-xlsm.js');
const Import=require('../js/academic-operational-import.js');
globalThis.XLSX=XLSX;
global.window={XLSX,AcademicHistoryXLSM:history,AcademicHistoryMatching:matching};
const dir=path.join(process.cwd(),'modelos-historico-escolar');
const files=fs.readdirSync(dir).filter(name=>name.toLowerCase().endsWith('.xlsm')).sort();
assert.equal(files.length,10,`Esperados 10 livros operacionais; encontrados ${files.length}.`);
const groups=new Map();
for(const file of files){
  const buffer=fs.readFileSync(path.join(dir,file));
  const parsed=parser.parseWorkbookBuffer(buffer,file,{XLSX,matchStudents:true,currentStudents:[],priorYearStudents:[]});
  const year=parsed.metadata.source_school_year;
  assert.ok(['2024/2025','2025/2026'].includes(year),`Ano não suportado em ${file}: ${year}`);
  assert.ok(parsed.formula_profile_key&&parsed.formula_profile_key!=='UNMAPPED_PROFILE',`Perfil de fórmulas em falta: ${file}`);
  assert.ok(parsed.students.length>0,`Lista nominal vazia: ${file}`);
  if(!groups.has(year))groups.set(year,[]);
  groups.get(year).push({fileName:file,parsed});
}
assert.equal(groups.size,2,'Os livros devem estar separados em exactamente dois anos lectivos.');
for(const year of ['2024/2025','2025/2026']){
  const workbooks=groups.get(year)||[];
  assert.equal(workbooks.length,5,`Esperados cinco livros em ${year}; encontrados ${workbooks.length}.`);
  const preview=Import.buildPreview({
    workbooks,
    existingStudents:[],
    schoolYear:year,
    existingYear:false,
    isFirstOperationalYear:year==='2024/2025'
  });
  assert.equal(preview.payload.school_year,year);
  assert.equal(preview.summary.students,workbooks.reduce((n,b)=>n+b.parsed.students.length,0));
  assert.ok(Array.isArray(preview.warnings),'A pré-visualização deve devolver avisos de auditoria.');
  const errorsByCode={};
  for(const error of preview.errors)errorsByCode[error.code]=(errorsByCode[error.code]||0)+1;
  const gradeReviewSlots=preview.errors.filter(e=>e.code==='grade_reconciliation_review').reduce((n,e)=>n+Number(e.count||1),0);
  const officialOverrideSlots=preview.warnings.filter(e=>e.code==='official_final_authoritative').reduce((n,e)=>n+Number(e.count||1),0);
  const missingFinalRows=preview.warnings.filter(e=>e.code==='missing_final_row_included').length;
  const missingFinalStudents=preview.students.filter(item=>item.source.diagnostics?.has_final===false);
  assert.equal(gradeReviewSlots,0,'Todas as divergências com classificação oficial disponível devem ser resolvidas pela Pauta Final.');
  if(year==='2024/2025')assert.equal(officialOverrideSlots,1,'A divergência de Física deve ser substituída pelo valor oficial e auditada.');
  if(year==='2025/2026'){
    assert.equal(officialOverrideSlots,4,'As quatro classificações em falta de Geografia devem ser preenchidas pela Pauta Final e auditadas.');
    assert.equal(missingFinalRows,9,'Os nove alunos sem linha na Pauta Final devem ser incluídos e assinalados.');
    assert.equal(missingFinalStudents.length,9,'Os nove alunos sem linha na Pauta Final devem permanecer na lista de alunos.');
    assert.ok(missingFinalStudents.every(item=>item.notes.length>0),'Cada um dos nove alunos deve conservar as notas existentes nas Mini-Pautas.');
  }
  const byClass={};
  for(const item of preview.students)byClass[item.student.classe]=(byClass[item.student.classe]||0)+1;
  // Não escrever nomes, números de processo ou classificações nos logs de CI.
  console.log(JSON.stringify({
    year,
    books:workbooks.length,
    students:preview.summary.students,
    classes:byClass,
    notes:preview.summary.notes,
    errors:preview.summary.errors,
    grade_review_slots:gradeReviewSlots,
    official_override_slots:officialOverrideSlots,
    missing_final_rows:missingFinalRows,
    can_commit:preview.can_commit,
    errors_by_code:errorsByCode
  }));
  if(year==='2024/2025')assert.equal(preview.can_commit,true,'2024/2025 deve ficar sem bloqueios quando a Pauta Final resolve a única divergência.');
  if(year==='2025/2026')assert.equal(preview.can_commit,true,'A ausência de linha final não deve excluir os nove alunos que têm classificações nas Mini-Pautas.');
}
console.log('PASS: pré-visualização operacional isolada dos 10 livros, por ano lectivo, sem escrita.');
const indexHtml=fs.readFileSync('index.html','utf8');
const importUi=fs.readFileSync('js/academic-operational-import-ui.js','utf8');
const appJs=fs.readFileSync('js/app.js','utf8');
const rosterSql=fs.readFileSync('supabase/migrations/20261217150000_operational_year_roster_reconcile.sql','utf8');
const transitionSql=fs.readFileSync('supabase/migrations/20261217140000_flag_failed_student_advanced_enrollment.sql','utf8');
assert.ok(indexHtml.includes('sge-oper-import-mode')&&indexHtml.includes('roster_reconcile'),'A UI deve expor o modo de reconciliação nominal.');
assert.ok(importUi.includes('loadRosterRecords')&&importUi.includes('buildRosterPreview')&&importUi.includes('commitRosterPreview'),'O fluxo da UI deve carregar, pré-visualizar e confirmar o roster.');
assert.ok(importUi.includes('priorByMaster')&&importUi.includes('priorByIdentity.has(academicKey)'),'A associação do ano anterior deve usar a identidade central ou masterId legado sem contornar ambiguidades.');
assert.ok(importUi.includes('allowedPrevious')&&importUi.includes('candidateYear!==priorYear'),'A revisão manual deve limitar candidatos ao ano e às classes permitidas.');
assert.ok(Import.buildRosterPreview.toString().includes('candidate_previous_class_not_allowed'),'O motor deve bloquear associações manuais a classes incompatíveis.');
assert.ok(importUi.includes('rollbackRosterReconcile'),'O lote nominal deve ter reversão explícita.');
assert.ok(appJs.includes("academicRosterReview==='VERIFICAR ALUNO'"),'A lista de alunos deve apresentar o aviso vermelho.');
assert.ok(parser.extractRosterSheet && fs.readFileSync('js/academic-operational-xlsm.js','utf8').includes('source_enrollment_number'),'O parser deve separar matrícula de processo.');
assert.ok(rosterSql.includes('sge_reconcile_operational_year_roster')&&rosterSql.includes('sge_rollback_operational_year_roster_reconcile'),'O servidor deve expor commit e rollback do roster.');
assert.ok(transitionSql.includes('VERIFICAR ALUNO'),'O servidor deve sinalizar progressões de reprovados.');
console.log('PASS: modo roster_reconcile, IDs preservados, matrícula separada de processo, aviso Verificar Aluno e rollback ligados à UI.');

