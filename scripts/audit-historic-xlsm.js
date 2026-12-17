/* Auditoria estrutural dos seis modelos de transição do Histórico Escolar.
 * Não imprime nomes, números de processo, notas ou dados pessoais.
 */
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx');
global.window = { XLSX };
const parser = require('../js/academic-history-xlsm.js');

const dir = path.join(process.cwd(), 'modelos-historico-escolar');
const allFiles = fs.readdirSync(dir).filter(name => /\.xlsm$/i.test(name)).sort();
const transitionClasses = new Set(['7', '8', 'EJA1']);
const transitionYears = new Set(['2024/2025', '2025/2026']);
const files = allFiles.filter(name => {
  const metadata = parser.inferMetadata(name);
  return transitionClasses.has(metadata.source_class_code) && transitionYears.has(metadata.source_school_year);
});
const outOfScope = allFiles.filter(name => !files.includes(name));
if (files.length !== 6) {
  throw new Error('Esperados 6 modelos de transição (7.ª, 8.ª e 1.º EJA, 2024/2025 e 2025/2026); encontrados: ' + files.length);
}
const unexpectedOutOfScope = outOfScope.filter(name => {
  const metadata = parser.inferMetadata(name);
  return !['9', 'EJA2'].includes(metadata.source_class_code);
});
if (unexpectedOutOfScope.length) {
  throw new Error('Ficheiros XLSM fora do âmbito não reconhecidos como modelos de exame (9.ª/2.º EJA): ' + unexpectedOutOfScope.join(', '));
}
process.stdout.write(JSON.stringify({
  scope: 'transition-import',
  expectedModels: 6,
  detectedModels: files.length,
  excludedExamModels: outOfScope.length,
  excludedClasses: ['9', 'EJA2']
}) + '\\n');
let failed = 0;
for (const name of files) {
  try {
    const buffer = fs.readFileSync(path.join(dir, name));
    const diagnosticBook = XLSX.read(buffer, { type: 'buffer', cellFormula: true, cellText: true });
    const finalName = diagnosticBook.SheetNames.find(sheet => sheet.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z]/gi,'').toLowerCase() === 'pautafinal');
    const finalSheet = finalName ? diagnosticBook.Sheets[finalName] : null;
    const parsed = parser.parseWorkbookBuffer(buffer, name);
    const identitySheetName = parsed.diagnostics.identitySource || parsed.sheetName;
    const identitySheet = diagnosticBook.Sheets[identitySheetName];
    if (!identitySheet) throw new Error('A folha de origem da identidade não existe no XLSM: ' + identitySheetName);
    const identityRange = identitySheet['!ref'] ? XLSX.utils.decode_range(identitySheet['!ref']) : null;
    const identityOrderColumn = identitySheetName === parsed.sheetName ? 'B' : 'C';
    const identifierHeaders = [];
    const range = finalSheet && finalSheet['!ref'] ? XLSX.utils.decode_range(finalSheet['!ref']) : null;
    if (identityRange) {
      for (let r = identityRange.s.r; r <= identityRange.e.r; r++) {
        for (let col = identityRange.s.c; col <= identityRange.e.c; col++) {
          const cell = identitySheet[XLSX.utils.encode_cell({ r, c: col })];
          const value = String(cell?.w ?? cell?.v ?? '').trim();
          if (value && (/ordem|processo|nome|aluno|numero|nº|n.º|n°/i.test(value) || value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/gi,'').toLowerCase()==='n') && value.length <= 60) {
            identifierHeaders.push({ cell: XLSX.utils.encode_cell({ r, c: col }), header: value });
          }
        }
      }
    }
    const learningPath = ['EJA1','EJA2'].includes(parser.inferMetadata(name).source_class_code) ? 'eja' : 'regular';
    const recognizedHeaderRows = [];
    if (range) {
      for (let r = range.s.r; r <= range.e.r; r++) {
        const cells = [];
        for (let col = range.s.c; col <= range.e.c; col++) {
          const value = String(finalSheet[XLSX.utils.encode_cell({r,c:col})]?.w ?? finalSheet[XLSX.utils.encode_cell({r,c:col})]?.v ?? '').trim();
          const discipline = parser.classifyDiscipline(value, learningPath);
          const gradeType = parser.classifyGradeType(value);
          if (discipline || gradeType) cells.push({column:XLSX.utils.encode_col(col),discipline:discipline?.code||'',gradeType:gradeType||''});
        }
        if (cells.length) recognizedHeaderRows.push({row:r+1,cells});
      }
    }
    const normalizeCell = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toUpperCase();
    const orderColumnStats = {};
    const candidateRows = parsed.rows.map(row => {
      const decodedName = row.raw_student_data.source_name_cell ? XLSX.utils.decode_cell(row.raw_student_data.source_name_cell) : null;
      const sourceRow = decodedName ? decodedName.r : row.source_row - 1;
      const rowCells = identityRange ? Array.from({ length: identityRange.e.c - identityRange.s.c + 1 }, (_, i) => identitySheet[XLSX.utils.encode_cell({ r: sourceRow, c: identityRange.s.c + i })] || null) : [];
      const nameIndex = decodedName ? decodedName.c - (identityRange?.s.c || 0) : -1;
      const actualName = decodedName && identitySheet[XLSX.utils.encode_cell(decodedName)];
      const nameCellMatches = normalizeCell(actualName?.w ?? actualName?.v) === normalizeCell(row.source_full_name);
      return { sourceRow, rowCells, nameIndex, nameCellMatches };
    });
    for (let offset = 0; identityRange && offset < (identityRange.e.c - identityRange.s.c + 1); offset++) {
      const relevantRows = candidateRows.filter(item => item.nameIndex > offset);
      if (!relevantRows.length) continue;
      const values = relevantRows.map(item => {
        const cell = item.rowCells[offset];
        return cell ? String(cell.w ?? cell.v ?? '').trim() : '';
      });
      const present = values.filter(Boolean);
      if (!present.length) continue;
      const numbers = present.map(value => /^\d+$/.test(value) ? Number(value) : NaN);
      const integerCount = numbers.filter(Number.isInteger).length;
      const uniqueCount = new Set(present).size;
      const monotonic = numbers.length > 1 && numbers.every(Number.isInteger) && numbers.every((value, i) => i === 0 || value > numbers[i - 1]);
      const exactSequence = numbers.length === parsed.rows.length && numbers.every((value, i) => value === i + 1);
      if (integerCount > 0) {
        const col = XLSX.utils.encode_col(identityRange.s.c + offset);
        orderColumnStats[col] = { present: present.length, integerCount, uniqueCount, monotonic, exactSequence, rowsWithNameToRight: relevantRows.length };
      }
    }
    const nameCellMatches = candidateRows.filter(item => item.nameCellMatches).length;
    if (nameCellMatches !== parsed.rows.length) {
      throw new Error('Nome extraído não corresponde à célula física original da Pauta Final.');
    }
    let gradeSourceMismatches = 0;
    const gradeSourceMismatchSamples = [];
    for (const row of parsed.rows) {
      for (const grade of row.raw_student_data.grades || []) {
        const cell = grade.source_cell ? finalSheet[grade.source_cell] : null;
        const expectedRaw = cell?.v == null ? (cell?.f ? '='+String(cell.f) : '') : String(cell.v);
        const rawMatches = !!cell && String(grade.raw_value ?? '') === expectedRaw;
        const formulaMatches = String(grade.raw_formula || '') === String(cell?.f || '');
        const parsedNumber = expectedRaw === '' ? NaN : Number(expectedRaw.replace(',','.'));
        const valueMatches = grade.grade_value == null || !Number.isFinite(parsedNumber) || Number(grade.grade_value) === parsedNumber;
        if (!rawMatches || !formulaMatches || !valueMatches) {
          gradeSourceMismatches++;
          if (gradeSourceMismatchSamples.length < 10) gradeSourceMismatchSamples.push({
            sourceRow:row.source_row,cell:grade.source_cell,cellExists:!!cell,
            rawMatches,formulaMatches,valueMatches,
            sourceHasFormula:!!grade.raw_formula,originalHasFormula:!!cell?.f
          });
        }
      }
    }
    if (gradeSourceMismatches) throw new Error('Divergência estrutural de classificações: '+JSON.stringify(gradeSourceMismatchSamples));
    const types = {};
    const disciplines = {};
    let duplicates = 0;
    let duplicateGradeKeys = 0;
    let conflictingGradeKeys = 0;
    let duplicateGradeSlots = 0;
    let conflictingGradeSlots = 0;
    const gradePeriodDistribution = {};
    const gradeColumnMap = new Map();
    for (const row of parsed.rows) {
      const seenDbKeys = new Map();
      const seenSlots = new Map();
      for (const grade of row.raw_student_data.grades || []) {
        const dbKey = [grade.discipline_code,grade.discipline_variant||'',grade.grade_type,grade.assessment_period||''].join('|');
        const slotKey = [grade.discipline_code,grade.discipline_variant||'',grade.grade_type].join('|');
        const firstDb = seenDbKeys.get(dbKey);
        const firstSlot = seenSlots.get(slotKey);
        const valueOf = item => item.grade_value == null ? String(item.raw_value ?? '') : String(item.grade_value);
        if (firstDb) {
          duplicateGradeKeys++;
          if (valueOf(firstDb) !== valueOf(grade)) conflictingGradeKeys++;
        } else seenDbKeys.set(dbKey,grade);
        if (firstSlot) {
          duplicateGradeSlots++;
          if (valueOf(firstSlot) !== valueOf(grade)) conflictingGradeSlots++;
        } else seenSlots.set(slotKey,grade);
        const periodKey = [grade.grade_type,grade.assessment_period||'(vazio)'].join('|');
        gradePeriodDistribution[periodKey]=(gradePeriodDistribution[periodKey]||0)+1;
        const gradeColumn = XLSX.utils.decode_cell(grade.source_cell).c;
        const columnKey = [XLSX.utils.encode_col(gradeColumn),grade.discipline_code,grade.discipline_variant||'',grade.grade_type,grade.assessment_period||''].join('|');
        gradeColumnMap.set(columnKey,{column:XLSX.utils.encode_col(gradeColumn),discipline:grade.discipline_code,variant:grade.discipline_variant||'',type:grade.grade_type,period:grade.assessment_period||''});
      }
    }
    // Detectar duplicações a partir dos cabeçalhos físicos, não das notas
    // já deduplicadas pelo parser. Resolver células mescladas só para cabeçalhos.
    const headerCellValue = (row, col) => {
      const address = XLSX.utils.encode_cell({r:row,c:col});
      const direct = finalSheet[address];
      if (direct && (direct.v != null || direct.f || direct.w != null)) return direct;
      const merge = (finalSheet['!merges'] || []).find(m => row >= m.s.r && row <= m.e.r && col >= m.s.c && col <= m.e.c);
      return merge ? finalSheet[XLSX.utils.encode_cell({r:merge.s.r,c:merge.s.c})] || null : null;
    };
    const disciplineHeaderRow = recognizedHeaderRows.reduce((best,item) =>
      !best || item.cells.filter(cell=>cell.discipline).length > best.cells.filter(cell=>cell.discipline).length ? item : best, null);
    const gradeTypeHeaderRow = recognizedHeaderRows.reduce((best,item) =>
      !best || item.cells.filter(cell=>cell.gradeType).length > best.cells.filter(cell=>cell.gradeType).length ? item : best, null);
    const headerSlotColumns = new Map();
    if (range && disciplineHeaderRow && gradeTypeHeaderRow) {
      for (let col=range.s.c; col<=range.e.c; col++) {
        const disciplineCell=headerCellValue(disciplineHeaderRow.row-1,col);
        const gradeCell=headerCellValue(gradeTypeHeaderRow.row-1,col);
        const discipline=parser.classifyDiscipline(disciplineCell?.v ?? disciplineCell?.w,learningPath);
        const gradeType=parser.classifyGradeType(gradeCell?.v ?? gradeCell?.w);
        if (!discipline || !gradeType) continue;
        const key=[discipline.code,discipline.variant||'',gradeType].join('|');
        const columns=headerSlotColumns.get(key)||new Set();
        columns.add(XLSX.utils.encode_col(col));
        headerSlotColumns.set(key,columns);
      }
    }
    const duplicateHeaderSlots = [];
    for (const [key,columns] of headerSlotColumns) {
      if (columns.size > 1) {
        const [discipline,variant,type] = key.split('|');
        duplicateHeaderSlots.push({
          discipline,variant,type,
          columns:Array.from(columns).map(column=>{
            const index=XLSX.utils.decode_col(column);
            const meta=finalSheet['!cols']?.[index]||{};
            return {column,hidden:!!meta.hidden,width:meta.wch??meta.width??null};
          })
        });
      }
    }
    const syntheticOrderNumbers = parsed.rows.filter(row => row.raw_student_data.order_number_source === 'row_sequence').length;
    if (syntheticOrderNumbers) throw new Error('O parser não pode fabricar números de ordem pela sequência das linhas.');
    const gradeConflictSamples = parsed.rows.flatMap(row =>
      (row.raw_student_data.grade_conflicts || []).map(conflict => ({
        sourceRow: row.source_row,
        discipline: conflict.discipline_name,
        gradeType: conflict.grade_type,
        firstCell: conflict.first_source_cell || null,
        secondCell: conflict.source_cell || null,
        firstPeriod: conflict.first_period || '',
        secondPeriod: conflict.other_period || ''
      }))
    ).slice(0, 20);
    const missingOrderDetails = parsed.rows.filter(row => !row.source_order_number).map(row => {
      const cellAddress = row.raw_student_data.source_order_cell || '';
      const cell = cellAddress ? identitySheet[cellAddress] : null;
      const raw = String(cell?.w ?? cell?.v ?? '').trim();
      return { sourceRow: row.source_row, cell: cellAddress || null, reason: cellAddress ? (raw ? 'non_numeric' : 'blank') : 'order_column_not_identified' };
    });
    const missingOrderRowDiagnostics = parsed.rows.filter(row => !row.source_order_number).map(row => {
      const nameCell = row.raw_student_data.source_name_cell ? identitySheet[row.raw_student_data.source_name_cell] : null;
      const nameText = String(nameCell?.w ?? nameCell?.v ?? '').trim();
      const grades = row.raw_student_data.grades || [];
      return {
        sourceRow: row.source_row,
        sourceNameCell: row.raw_student_data.source_name_cell || null,
        gradeCellCount: grades.length,
        numericGradeCount: grades.filter(grade => grade.grade_value !== null && grade.grade_value !== undefined).length,
        nameTokenCount: nameText ? nameText.split(/\\s+/).filter(Boolean).length : 0
      };
    });
    const orderCellAudit = parsed.rows.map(row => {
      const expectedAddress = row.source_row >= 16 ? identityOrderColumn + row.source_row : row.raw_student_data.source_order_cell;
      const actualAddress = row.raw_student_data.source_order_cell || '';
      if (row.source_row >= 16 && actualAddress !== expectedAddress) {
        throw new Error('Número de ordem não foi lido da coluna ' + identityOrderColumn + ' na folha de identidade, linha original ' + row.source_row + '.');
      }
      const cell = actualAddress ? identitySheet[actualAddress] : null;
      const actual = String(cell?.w ?? cell?.v ?? '').trim();
      const numericOrderValue = Number(actual.replace(',','.'));
      const isValidOrder = actual!=='' && Number.isFinite(numericOrderValue) && Number.isInteger(numericOrderValue) && numericOrderValue>=0;
      return { isValidOrder, matches: isValidOrder ? String(row.source_order_number || '') === actual : !row.source_order_number };
    });
    const orderCellMatches = orderCellAudit.filter(item => item.matches).length;
    const numericOrderCells = orderCellAudit.filter(item => item.isValidOrder).length;
    if (orderCellMatches !== parsed.rows.length || numericOrderCells !== parsed.rows.filter(row => row.source_order_number).length) {
      throw new Error('Divergência entre números de ordem extraídos e células originais.');
    }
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
      rowsWithOrderNumber: parsed.rows.filter(row => row.raw_student_data.order_number).length,
      rowsWithoutOrderNumber: parsed.rows.filter(row => !row.raw_student_data.order_number).length,
      missingOrderDetails,
      syntheticOrderNumbers,
      identitySourceSheet:identitySheetName,
      officialOrderColumn:identityOrderColumn,
      firstStudentRow:16,
      orderCellMatches,
      numericOrderCells,
      orderNumberSources: parsed.rows.reduce((acc,row)=>{const key=row.raw_student_data.order_number_source||'unknown';acc[key]=(acc[key]||0)+1;return acc;},{}),
      identifierHeaders,
      nameMatchedRows: candidateRows.filter(item => item.nameIndex >= 0).length,
      nameCellMatches,
      orderColumnStats,
      gradeCells: parsed.diagnostics.gradeCells,
      gradeSourceMismatches,
      gradeSourceMismatchSamples,
      collapsedDuplicateGradeCells: parsed.diagnostics.duplicateGradeCells,
      gradeConflicts: parsed.diagnostics.gradeConflicts,
      rowsWithGradeConflicts: parsed.rows.filter(row => (row.raw_student_data.grade_conflicts||[]).length>0).length,
      gradeConflictSamples,
      recognizedHeaderRows,
      gradeTypes: types,
      disciplineCodes: disciplines,
      duplicateRows: duplicates,
      duplicateGradeKeys,
      conflictingGradeKeys,
      duplicateGradeSlots,
      conflictingGradeSlots,
      gradePeriodDistribution,
      gradeColumnMap:Array.from(gradeColumnMap.values()),
      duplicateHeaderSlots,
      metadataWarnings: parsed.diagnostics.metadataWarnings
    }) + '\n');
  } catch (error) {
    failed++;
    const stack=String(error.stack||'').split('\n').slice(0,4).map(line=>line.replace(process.cwd(),'').replace(/\s+/g,' ').trim());
    process.stderr.write(JSON.stringify({file:name,error:String(error.message||error),stack})+'\n');
  }
}
if (failed) process.exitCode = 1;
