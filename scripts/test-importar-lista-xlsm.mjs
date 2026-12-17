import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import XLSX from 'xlsx';

const ROOT = process.cwd();
const APP = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');

function extractFunction(source, name) {
  const match = new RegExp('function\\s+' + name + '\\s*\\(').exec(source);
  if (!match) throw new Error('Função não encontrada: ' + name);
  const open = source.indexOf('{', match.index);
  let depth = 0, quote = null, escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i], next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return source.slice(match.index, i + 1);
  }
  throw new Error('Bloco incompleto na função: ' + name);
}

const names = ['_impNormHeader', '_impFindHeaderIndex', '_impParseNumber', '_impParseWorkbookRows', '_impSelectWorksheet'];
const source = names.map(name => extractFunction(APP, name)).join('\n') +
  '\nglobalThis.parseWorkbookRows = _impParseWorkbookRows;\nglobalThis.selectWorksheet = _impSelectWorksheet;';
const sandbox = { _detectarSexo: () => '', XLSX };
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { timeout: 5000 });

const cases = [
  { file: 'Pautas_da_7ª Classe - A.xlsm', label: '7.ª', blocks: 18, students: 1046 },
  { file: 'Pautas_da_8ª Classe - A - Cópia.xlsm', label: '8.ª', blocks: 10, students: 573 },
  { file: '9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm', label: '9.ª', blocks: 8, students: 521 },
  { file: 'Pauta_do_1º_Ano_-_EJA (4).xlsm', label: '1.º EJA', blocks: 6, students: 194 },
  { file: '2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm', label: '2.º EJA', blocks: 6, students: 175 }
];

let failed = false;
const report = [];
for (const item of cases) {
  const full = path.join(ROOT, item.file);
  if (!fs.existsSync(full)) throw new Error('Ficheiro de teste em falta: ' + item.file);
  const workbook = XLSX.read(fs.readFileSync(full), { type: 'buffer', cellDates: false });
  if (!workbook.SheetNames[0]) throw new Error('Sem folhas: ' + item.file);
  const selected = sandbox.selectWorksheet(workbook);
  if (!selected) {
    const diagnostics = workbook.SheetNames.map(sheetName => {
      const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false });
      const parsedSheet = sandbox.parseWorkbookRows(sheetRows);
      const candidates = [];
      sheetRows.forEach((row, index) => {
        const headers = row.map((value, column) => {
          const normalized = String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[ºª°]/g, '').replace(/[^a-z0-9]/g, '');
          return /^(n|numero|ord|ordem|nome|nomedoaluno|aluno|idade|sexo|genero|matricula|vez|observacoes?)$/.test(normalized)
            ? { coluna: column + 1, cabecalho: normalized } : null;
        }).filter(Boolean);
        if (headers.some(h => h.cabecalho === 'nome') && headers.some(h => h.cabecalho === 'idade')) {
          candidates.push({ linha: index + 1, cabecalhos: headers, seguintes: sheetRows.slice(index + 1, index + 4).map(nextRow => nextRow.slice(0, 8).map((value, col) => ({ coluna: col + 1, preenchida: String(value ?? '').trim() !== '', numerica: /^\\d+$/.test(String(value ?? '').trim()) }))) });
        }
      });
      const columnStats = Array.from({ length: 8 }, (_, column) => ({
        coluna: column + 1,
        preenchidas: sheetRows.filter(row => String(row[column] ?? '').trim() !== '').length,
        numericas: sheetRows.filter(row => /^\\d+$/.test(String(row[column] ?? '').trim())).length
      }));
      const sampleRows = sheetRows.map((row, index) => ({ linha: index + 1, cells: row.slice(0, 8).map((value, column) => String(value ?? '').trim() !== '' ? { coluna: column + 1, tipo: typeof value, numerica: /^\\d+$/.test(String(value).trim()), tamanho: String(value).length } : null).filter(Boolean) })).filter(x => x.cells.length).slice(0, 24);
      return { folha: sheetName, grupos: parsedSheet.groups.length, alunos: parsedSheet.students.length, candidatos: candidates, columnStats, sampleRows };
    });
    console.log(JSON.stringify({ ficheiro: item.file, diagnostico: diagnostics.filter(x => x.candidatos.length || x.grupos) }, null, 2));
    throw new Error('Nenhuma folha com listas de alunos reconhecíveis: ' + item.file);
  }
  const { sheetName: firstSheet, rows, result: parsed } = selected;
  const sheetDiagnostics = workbook.SheetNames.map(sheetName => {
    const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false });
    const candidates = [];
    sheetRows.forEach((row, index) => {
      const headers = row.map((value, column) => {
        const normalized = String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[ºª°]/g, '').replace(/[^a-z0-9]/g, '');
        return /^(nome|nomedoaluno|aluno|idade|sexo|genero|matricula|numero|ordem|vez|observacoes?)$/.test(normalized)
          ? { coluna: column + 1, cabecalho: normalized } : null;
      }).filter(Boolean);
      if (headers.length >= 2) candidates.push({ linha: index + 1, cabecalhos: headers });
    });
    return { folha: sheetName, linhas: sheetRows.length, cabecalhosPossiveis: candidates.slice(0, 12) };
  });
  const actual = { blocks: parsed.groups.length, students: parsed.students.length };
  const ok = actual.blocks === item.blocks && actual.students === item.students;
  if (!ok) failed = true;
  report.push({ lista: item.label, folha: firstSheet, folhas: sheetDiagnostics, linhas: rows.length, blocos: actual.blocks, alunos: actual.students, esperado: { blocos: item.blocks, alunos: item.students }, resultado: ok ? 'PASSOU' : 'DIVERGIU', avisos: parsed.issues });
}
console.log(JSON.stringify(report, null, 2));
if (failed) process.exit(1);
console.log('PASSOU: parser real executado directamente nos cinco ficheiros XLSM; nenhuma rotina de gravação foi chamada.');
