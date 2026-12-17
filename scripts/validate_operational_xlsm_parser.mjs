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
    console.log(JSON.stringify(summary));
    if(!summary.students||!summary.finalRows||!summary.miniGradeCells)failed++;
  }catch(error){
    failed++;
    console.error(JSON.stringify({file,error:error.message,stack:error.stack}));
  }
}
console.log(JSON.stringify({books:files.length,failed}));
if(failed)process.exitCode=1;
