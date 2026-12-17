import fs from 'node:fs';
import path from 'node:path';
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
let failed=0;
function safeHeaders(buffer){
  const wb=XLSX.read(buffer,{type:'array',bookSheets:false,cellFormula:true});
  const output=[];
  for(const name of wb.SheetNames){
    const ws=wb.Sheets[name],cells=[];
    for(const address of Object.keys(ws||{})){
      if(address[0]==='!')continue;
      const m=address.match(/^[A-Z]+(\d+)$/);if(!m||Number(m[1])>22)continue;
      const value=ws[address]?.w??ws[address]?.v;
      if(typeof value!=='string')continue;
      const n=value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      if(parser.classifyDiscipline(value,'regular')||parser.classifyDiscipline(value,'eja')||parser.classifyGradeType(value)||/nome|numero|n[.ºo]?|matricula|processo|idade|sexo|genero|turma|classe|ano lectivo|lista|pauta|mini|mac|npt|mfd|media|exame|nota|final|situacao|apt[oa]|transita/.test(n))cells.push(address+'='+value.slice(0,55));
    }
    if(cells.length)output.push({sheet:name,labels:cells.slice(0,100)});
  }
  return output;
}
for(const file of files){
  const buffer=fs.readFileSync(path.join(dir,file));
  try{
    const result=parser.parseWorkbookBuffer(buffer,file,{XLSX});
    const summary={
      file,
      year:result.metadata.source_school_year,
      class:result.metadata.source_class_code,
      students:result.students.length,
      miniGradeCells:result.diagnostics.mini_grade_cells,
      finalRows:result.diagnostics.final_rows,
      studentsWithoutMini:result.diagnostics.students_without_mini,
      studentsWithoutFinal:result.diagnostics.students_without_final,
      reconciliationReview:result.diagnostics.reconciliation_review,
      profile:result.formula_profile_key
    };
    const statuses={},missingSlots={},miniTypes={},finalTypes={},miniDisciplines={},miniSheets={},examples={};
    for(const student of result.students){
      for(const grade of (student.mini_grades||[])){
        miniTypes[grade.grade_type]=(miniTypes[grade.grade_type]||0)+1;
        miniDisciplines[grade.discipline_code]=(miniDisciplines[grade.discipline_code]||0)+1;
        miniSheets[grade.source_sheet]=(miniSheets[grade.source_sheet]||0)+1;
      }
      for(const grade of (student.final_grades||[]))finalTypes[grade.grade_type]=(finalTypes[grade.grade_type]||0)+1;
      for(const item of (student.reconciliation?.results||[])){
        statuses[item.status]=(statuses[item.status]||0)+1;
        if(item.status==='missing_mini_grade'){
          const key=(item.discipline_code||'?')+'|'+(item.grade_type||'?');
          missingSlots[key]=(missingSlots[key]||0)+1;
        }
        if(item.status.startsWith('review')&&!examples[item.status])examples[item.status]={discipline:item.discipline_code,type:item.grade_type,mini:item.mini_value,official:item.official_value,formula:item.formula,reason:item.formula_reason};
      }
    }
    console.log(JSON.stringify({...summary,reconciliationStatuses:statuses,missingSlots,miniTypes,finalTypes,miniDisciplines,miniSheets,reviewExamples:examples}));
    if(!summary.students||!summary.finalRows||!summary.miniGradeCells)failed++;
  }catch(error){
    failed++;
    console.error(JSON.stringify({file,error:error.message,stack:error.stack,headers:safeHeaders(buffer)}));
  }
}
console.log(JSON.stringify({books:files.length,failed}));
if(failed)process.exitCode=1;
