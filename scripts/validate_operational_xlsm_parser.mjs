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
for(const file of files){
  const buffer=fs.readFileSync(path.join(dir,file));
  try{
    if(/2024\s*a\s*2025/i.test(file)){
      const wb=XLSX.read(buffer,{type:'array',cellFormula:true,cellDates:true});
      for(const sheetName of wb.SheetNames){
        if(!parser.classifyDiscipline(sheetName,'regular')&&!parser.classifyDiscipline(sheetName,'eja'))continue;
        const ws=wb.Sheets[sheetName],labels=[],formulas=[];
        for(const address of Object.keys(ws||{})){
          if(address[0]==='!')continue;
          const m=address.match(/^([A-Z]+)(\d+)$/);if(!m)continue;
          const row=Number(m[2]);
          if(row<=14){
            const value=ws[address]?.w??ws[address]?.v;
            if(typeof value==='string'&&value.trim())labels.push(address+'='+value.trim().slice(0,35));
          }
          if(row>=16&&row<=18&&ws[address]?.f)formulas.push(address+'='+String(ws[address].f).slice(0,90));
        }
        console.log(JSON.stringify({headerAudit:{file,sheet:sheetName,labels:labels.slice(0,100),formulas:formulas.slice(0,30)}}));
      }
    }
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
        if(item.status.startsWith('review')&&!examples[item.status])examples[item.status]={discipline:item.discipline_code,type:item.grade_type,mini:item.mini_value,official:item.official_value,calculated:item.calculated_value,formula:item.formula,reason:item.formula_reason,solver:item.formula_debug,source_sheet:student.mini_grades.find(g=>g.discipline_code===item.discipline_code&&g.grade_type===item.grade_type)?.source_sheet,source_cell:student.mini_grades.find(g=>g.discipline_code===item.discipline_code&&g.grade_type===item.grade_type)?.source_cell};
      }
    }
    const sampleFormulaInputs=result.students[0]?.mini_grades.filter(g=>g.discipline_code==='lingua_portuguesa'&&['MAC1','NPP1','NPT1','MT1','MAC3','NPT3','MT3','MFD'].includes(g.grade_type)).map(g=>({type:g.grade_type,cell:g.source_cell,sheet:g.source_sheet,value:g.grade_value,formula:g.raw_formula,inferred:g.formula_inferred}));
    const formulaFailures=result.students.flatMap(student=>(student.reconciliation?.results||[]).filter(item=>item.status==='review_required_formula').slice(0,2).map(item=>{
      const mini=student.mini_grades.find(g=>g.discipline_code===item.discipline_code&&g.grade_type===item.grade_type);
      const refs=(String(mini?.raw_formula||'').match(/\$?[A-Z]{1,3}\$?\d+/g)||[]).map(ref=>ref.replace(/\$/g,''));
      const related=student.mini_grades.filter(g=>g.source_sheet===mini?.source_sheet&&(refs.includes(g.source_cell)||['MAC1','NPP1','NPT1','MT1','MAC2','NPP2','NPT2','MT2','MAC3','NPT3','NPP3','MT3','MFD'].includes(g.grade_type))).map(g=>({discipline:g.discipline_code,type:g.grade_type,cell:g.source_cell,value:g.grade_value,formula:g.raw_formula,sheet:g.source_sheet}));
      return {discipline:item.discipline_code,type:item.grade_type,mini:item.mini_value,official:item.official_value,calculated:item.calculated_value,formula:item.formula,related,officialGrades:student.final_grades.filter(g=>g.discipline_code===item.discipline_code).map(g=>({type:g.grade_type,value:g.grade_value,raw:g.source_grade_value}))};
    })).slice(0,3);
    console.log(JSON.stringify({...summary,reconciliationStatuses:statuses,missingSlots,miniTypes,finalTypes,miniDisciplines,miniSheets,reviewExamples:examples,sampleFormulaInputs,formulaFailures}));
    if(!summary.students||!summary.finalRows||!summary.miniGradeCells)failed++;
  }catch(error){
    failed++;
    console.error(JSON.stringify({file,error:error.message,stack:error.stack}));
  }
}
console.log(JSON.stringify({books:files.length,failed}));
if(failed)process.exitCode=1;
