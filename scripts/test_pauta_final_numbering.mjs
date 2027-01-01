import fs from 'node:fs';
import assert from 'node:assert/strict';

const source = fs.readFileSync('js/pauta-xlsm-engine.js', 'utf8');
const start = source.indexOf('  function pautaShiftKey');
const end = source.indexOf('  function writeFinalPautaHeader', start);
assert.ok(start >= 0 && end > start, 'Funções de numeração não encontradas no motor.');
const norm = value => String(value || '').normalize('NFD')
  .split('').filter(char => char.charCodeAt(0) < 768 || char.charCodeAt(0) > 879)
  .join('').toLowerCase().replace(/[^a-z0-9]/g, '');
const calculatePautaNumber = new Function('norm', source.slice(start, end) + '; return calculatePautaNumber;')(norm);

const students = [];
for (const [classe, groups, periodo] of [
  ['7', 'ABCDEFGHIJKLMNOPQR', 'Manhã'],
  ['8', 'ABCDEFGHIJ', 'Tarde'],
  ['9', 'ABCDEFGH', 'Tarde'],
  ['EJA1', 'ABC', 'Noite'],
  ['EJA2', 'ABCD', 'Noite']
]) {
  for (const turma of groups) students.push({ classe, turma, periodo });
}

const cases = [
  ['7', 'A', 'Manhã', 1],
  ['7', 'R', 'Manhã', 18],
  ['8', 'A', 'Tarde', 1],
  ['8', 'J', 'Tarde', 10],
  ['9', 'A', 'Tarde', 11],
  ['9', 'H', 'Tarde', 18],
  ['EJA1', 'A', 'Noite', 1],
  ['EJA2', 'A', 'Noite', 4],
  ['EJA2', 'D', 'Noite', 7]
];
for (const [classe, turma, periodo, expected] of cases) {
  assert.equal(calculatePautaNumber(students, classe, turma, periodo), expected,
    classe + ' turma ' + turma + ': numeração sequencial incorrecta');
}

const separateShifts = [
  { classe: '7', turma: 'A', periodo: 'Manhã' },
  { classe: '7', turma: 'B', periodo: 'Tarde' },
  { classe: '8', turma: 'A', periodo: 'Tarde' }
];
assert.equal(calculatePautaNumber(separateShifts, '7', 'B', 'Tarde'), 1);
assert.equal(calculatePautaNumber(separateShifts, '8', 'A', 'Tarde'), 2);

assert.ok(source.includes('MUNICÍPIO DA CATUMBELA'));
assert.ok(source.includes('writeFinalPautaHeader(pkg, map, pautaNumber, window.S.ano)'));
console.log('PASS: ' + cases.length + ' sequências de turno/turma, separação de turnos e cabeçalho municipal.');
