import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';

const APP = fs.readFileSync(path.join(process.cwd(), 'js/app.js'), 'utf8');

function extractFunction(source, name) {
  const match = new RegExp('function\\s+' + name + '\\s*\\(').exec(source);
  if (!match) throw new Error('Função não encontrada: ' + name);
  const open = source.indexOf('{', match.index);
  let depth = 0, quote = null, escaped = false, lineComment = false, blockComment = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i], next = source[i + 1];
    if (lineComment) { if (ch === '\\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\\\') { escaped = true; continue; }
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
const source = names.map(name => extractFunction(APP, name)).join('\\n') +
  '\\nglobalThis.selectWorksheet = _impSelectWorksheet;';
const sandbox = { _detectarSexo: () => '', XLSX };
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { timeout: 5000 });

const header = ['Ordem', 'Matrícula', 'Nome', 'Idade', 'Género', 'Língua', 'Vez', 'Observações'];
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['Capa do livro'],
  ['Folha sem lista de alunos']
]), 'Início');
XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
  ['Lista de alunos — teste sintético'],
  [],
  header,
  [1, 'MAT-001', 'Aluno de Teste Um', 14, 'M', 'Inglês', '1', 'Observação A'],
  [2, 'MAT-002', 'Aluna de Teste Dois', 15, 'F', 'Francês', '2', ''],
  [],
  header,
  [1, 'MAT-003', 'Aluno de Teste Três', 18, 'M', 'Inglês', '1', 'Observação B']
]), 'Lista');

const selected = sandbox.selectWorksheet(workbook);
assert.ok(selected, 'Deve encontrar uma folha com listas de alunos.');
assert.equal(selected.sheetName, 'Lista', 'Não deve assumir a primeira folha do livro.');
assert.equal(selected.result.groups.length, 2, 'Deve separar os dois blocos.');
assert.equal(selected.result.students.length, 3, 'Deve contar os três alunos dos dois blocos.');

const [first, second, third] = selected.result.students;
assert.equal(first.enrollment, 'MAT-001', 'Deve preservar a matrícula na coluna B.');
assert.equal(first.name, 'Aluno de Teste Um', 'Deve ler o nome na coluna C.');
assert.equal(first.age, 14);
assert.equal(first.gender, 'M');
assert.equal(first.language, 'Inglês');
assert.equal(first.turn, '1');
assert.equal(first.notes, 'Observação A');
assert.equal(second.gender, 'F');
assert.equal(second.language, 'Francês');
assert.equal(third.enrollment, 'MAT-003');

console.log(JSON.stringify({
  resultado: 'PASSOU',
  teste: 'selecção de folha e parsing de blocos num XLSX sintético',
  folhaSeleccionada: selected.sheetName,
  blocos: selected.result.groups.length,
  alunos: selected.result.students.length,
  camposVerificados: ['matrícula', 'nome', 'idade', 'género', 'língua', 'vez', 'observações'],
  nota: 'Teste unitário sintético; não substitui a validação com os cinco ficheiros originais de entrada.'
}, null, 2));
