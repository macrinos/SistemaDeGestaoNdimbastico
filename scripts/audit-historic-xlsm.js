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
    const diagnosticBook = XLSX.read(buffer, { type: 'buffer', cellFormula: false, cellText: true });
    const finalName = diagnosticBook.SheetNames.find(sheet => sheet.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z]/gi,'').toLowerCase() === 'pautafinal');
    const finalSheet = finalName ? diagnosticBook.Sheets[finalName] : null;
    const identifierHeaders = [];
    if (finalSheet && finalSheet['!ref']) {
      const range = XLSX.utils.decode_range(finalSheet['!ref']);
      for (let r = range.s.r; r <= Math.min(range.e.r, 100); r++) {
        for (let col = range.s.c; col <= range.e.c; col++) {
          const cell = finalSheet[XLSX.utils.encode_cell({ r, c: col })];
          const value = String(cell?.w ?? cell?.v ?? '').trim();
          if (value && /ordem|processo|nome|aluno|n[.º°o]?\\s*(?:de\\s*)?(?:ordem|processo)?|numero/i.test(value) && value.length <= 60) {
            identifierHeaders.push({ cell: XLSX.utils.encode_cell({ r, c: col }), header: value });
          }
        }
      }
    }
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
      identifierHeaders,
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
