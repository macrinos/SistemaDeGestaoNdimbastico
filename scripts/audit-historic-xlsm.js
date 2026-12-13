/* Auditoria estrutural dos seis XLSM históricos.
 * Não imprime nomes, números de processo, notas ou dados pessoais.
 */
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
global.window = { XLSX };
const parser = require('../js/academic-history-xlsm.js');

const dir = path.join(process.cwd(), 'modelos-historico-escolar');
const files = fs.readdirSync(dir).filter(name => /\.xlsm$/i.test(name)).sort();
if (files.length !== 6) {
  throw new Error('Esperados 6 ficheiros XLSM em modelos-historico-escolar; encontrados: ' + files.length);
}
let failed = 0;
for (const name of files) {
  try {
    const buffer = fs.readFileSync(path.join(dir, name));
    const parsed = parser.parseWorkbookBuffer(buffer, name);
    const types = {};
    const disciplines = {};
    let duplicates = 0;
    for (const row of parsed.rows) {
      if (row.parser_duplicate) duplicates++;
      for (const grade of row.raw_student_data.grades || []) {
        types[grade.grade_type] = (types[grade.grade_type] || 0) + 1;
        disciplines[grade.discipline_code] = (disciplines[grade.discipline_code] || 0) + 1;
      }
    }
    process.stdout.write(JSON.stringify({
      file: name,
      class: parsed.metadata.source_class_code,
      schoolYear: parsed.metadata.source_school_year,
      selectedSheet: parsed.sheetName,
      ignoredSheets: parsed.diagnostics.ignoredSheets.length,
      studentRows: parsed.rows.length,
      rowsWithProcessNumber: parsed.rows.filter(row => row.source_process_number).length,
      rowsWithOrderNumber: parsed.rows.filter(row => row.raw_student_data.order_number).length,
      orderNumberSources: parsed.rows.reduce((acc,row)=>{const key=row.raw_student_data.order_number_source||'unknown';acc[key]=(acc[key]||0)+1;return acc;},{}),
      gradeCells: parsed.diagnostics.gradeCells,
      gradeTypes: types,
      disciplineCodes: disciplines,
      duplicateRows: duplicates,
      metadataWarnings: parsed.diagnostics.metadataWarnings
    }) + '\n');
  } catch (error) {
    failed++;
    process.stderr.write(JSON.stringify({file:name,error:String(error.message||error)})+'\n');
  }
}
if (failed) process.exitCode = 1;
