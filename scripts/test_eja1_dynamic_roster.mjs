import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';

const root = process.cwd();
const map = JSON.parse(fs.readFileSync(path.join(root, 'docs/pauta-geral/maps/eja1-transicao.json'), 'utf8'));
const engine = fs.readFileSync(path.join(root, 'js/pauta-xlsm-engine.js'), 'utf8');
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const readXml = value => new JSDOM(value, { contentType: 'text/xml' }).window.document;

async function sheetXml(zip, sheetName) {
  const workbook = readXml(await zip.file('xl/workbook.xml').async('text'));
  const rels = readXml(await zip.file('xl/_rels/workbook.xml.rels').async('text'));
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relMap = new Map([...rels.getElementsByTagName('Relationship')].map(rel => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const sheet = [...workbook.getElementsByTagName('sheet')].find(item => item.getAttribute('name') === sheetName);
  assert.ok(sheet, 'Folha em falta: ' + sheetName);
  const target = relMap.get(sheet.getAttributeNS(ns, 'id'));
  const filePath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\/+/, '');
  return zip.file(filePath.replace(/^xl\/\.\//, 'xl/')).async('text');
}
function cellsByRef(xml) {
  const result = new Map();
  for (const match of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = (match[1].match(/\br="([^"]+)"/) || [])[1];
    if (!ref) continue;
    const body = match[2] || '';
    result.set(ref, {
      formula: (body.match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/) || [])[1] || '',
      value: (body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/) || [])[1] || ''
    });
  }
  return result;
}
function makeStudents(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: 'EJA1-' + index,
    nome: 'Aluno de Teste ' + (index + 1),
    processo: 'EJA1-' + String(index + 1).padStart(4, '0'),
    classe: 'EJA1',
    turma: 'A',
    lingua: 'Inglês',
    periodo: 'Manhã',
    dnasc: index === 0 ? '2000-01-01' : '2008-06-15',
    idadeFicheiro: index === 0 ? 25 : null,
    sexo: index % 2 ? 'F' : 'M',
    pai: index === 0 ? '' : 'Pai de Teste',
    mae: index === 0 ? '' : 'Mãe de Teste',
    bi: index === 0 ? '' : 'BI-' + index,
    nat: index === 0 ? '' : 'Lobito',
    mun: index === 0 ? '' : 'Lobito',
    prov: index === 0 ? '' : 'Benguela',
    biDat: '',
    biLoc: '',
    enc: '',
    tel: '',
    obs: '',
    deficiencia: '',
    vez: '',
    repetente: false
  }));
}
async function generate(count) {
  const students = makeStudents(count);
  const html = '<!doctype html><html><body><select id="pg-cls"><option value="EJA1" selected>EJA1</option></select><select id="pg-trm"><option value="A" selected>A</option></select><button id="btn-gerar-pauta-xlsm">Gerar</button></body></html>';
  const dom = new JSDOM(html, { url: 'https://sge.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  let outputBlob = null;
  let generationError = '';
  w.JSZip = JSZip;
  w.Blob = globalThis.Blob;
  w.toast = (message, type) => { if (type === 'error') generationError = String(message); };
  w.alert = message => { throw new Error('alert inesperado: ' + message); };
  w.console = console;
  w.S = { ano: '2025/2026', escola: 'Escola de Teste', directores: [] };
  w.currentUser = { role: 'admin' };
  w.cls = code => code === 'EJA1' ? '1.º Ano EJA' : code;
  w.discs = () => [
    'Língua Portuguesa', 'Língua Inglesa', 'Matemática', 'Biologia',
    'Física', 'Química', 'Geografia', 'História', 'Ed. Física',
    'E.M.C', 'E.V.P', 'Ed. Laboral'
  ];
  w.ensureDB = async () => {};
  w.getAllAlunosAno = async () => students;
  w.getAllNotasAno = async () => [];
  w._buildNotasMap = () => new Map();
  w.getN_map = () => ({ mac1: null, npt1: null, mac2: null, npt2: null, mac3: null, npt3: null, mt1: null, mt2: null, mt3: null, ne: null, rec: null });
  w.calcMT = (mac, npt) => [mac, npt].every(value => value === null || value === undefined || value === '') ? null : Math.round(((Number(mac) || 0) + (Number(npt) || 0)) / 2);
  w.calcMFD = (first, second, third) => [first, second, third].every(value => value === null || value === undefined || value === '') ? null : Math.round(((Number(first) || 0) + (Number(second) || 0) + (Number(third) || 0)) / 3);
  w.dbAll = async () => [];
  w.logAction = () => {};
  w.__SGE_PautaLanguageDecision = async () => 'en';
  w.URL.createObjectURL = blob => { outputBlob = blob; return 'blob:sge-eja1-test'; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {};
  const nativeTimeout = w.setTimeout.bind(w);
  w.setTimeout = (callback, delay, ...args) => delay >= 60000 ? 0 : nativeTimeout(callback, delay, ...args);
  w.fetch = async input => {
    const url = String(input);
    if (url.startsWith('/docs/pauta-geral/maps/')) {
      const text = fs.readFileSync(path.join(root, url.slice(1)), 'utf8');
      return { ok: true, json: async () => JSON.parse(text), text: async () => text };
    }
    const file = fs.readFileSync(path.join(root, decodeURIComponent(url.replace(/^\/+/, ''))));
    return { ok: true, arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) };
  };
  w.eval(engine);
  await w.SGEPautaXLSM.gerar();
  assert.equal(generationError, '', count + ' alunos: ' + generationError);
  assert.ok(outputBlob, count + ' alunos: o XLSM não foi gerado.');
  const zip = await JSZip.loadAsync(await outputBlob.arrayBuffer(), { checkCRC32: true });
  const finalXml = await sheetXml(zip, map.sheets.finalGrade);
  const finalCells = cellsByRef(finalXml);
  const formulaRows = [...finalCells.entries()]
    .filter(([ref, cell]) => /^A\d+$/.test(ref) && Number(ref.slice(1)) >= map.finalGrade.firstStudentRow && !!cell.formula)
    .map(([ref]) => Number(ref.slice(1)))
    .sort((a, b) => a - b);
  const expectedRows = Array.from({ length: count }, (_, index) => map.finalGrade.firstStudentRow + index);
  assert.deepEqual(formulaRows, expectedRows, count + ' alunos: Pauta Final deve conter exactamente uma linha por aluno, sem linhas de aluno vazias.');
  const nextStudentRef = 'A' + (map.finalGrade.firstStudentRow + count);
  assert.equal(!!finalCells.get(nextStudentRef)?.formula, false, count + ' alunos: não pode existir uma linha de aluno excedente.');
  const dimensionEnd = Number((finalXml.match(/<dimension\b[^>]*ref="[^"]+:(?:\$?[A-Z]{1,3}\$?)(\d+)"/) || [])[1]);
  assert.equal(dimensionEnd, 23 + count, count + ' alunos: rodapé/dimensão da Pauta Final devem acompanhar a remoção ou expansão.');
  let externalFinalReferences = 0;
  for (const [entryName, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/^xl\/worksheets\/sheet\d+\.xml$/.test(entryName)) continue;
    const xml = await entry.async('text');
    for (const formula of xml.matchAll(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/g)) {
      for (const reference of formula[1].matchAll(/'Pauta Final'!\$?[A-Z]{1,3}\$?(\d+)/g)) {
        externalFinalReferences++;
        assert.ok(Number(reference[1]) <= 15 + count,
          count + ' alunos: fórmula externa ainda aponta para linha removida da Pauta Final (' + entryName + ').');
      }
    }
  }
  assert.ok(externalFinalReferences > 0, count + ' alunos: o teste deve validar referências entre folhas.');
  const studentDataXml = await sheetXml(zip, map.sheets.studentData);
  const studentDataCells = cellsByRef(studentDataXml);
  assert.ok(studentDataCells.get('F5')?.formula, count + ' alunos: fórmula alternativa de data deve existir em F5.');
  assert.ok(studentDataCells.get('F64')?.formula, count + ' alunos: fórmula de data deve cobrir a capacidade original em F64.');
  assert.ok(studentDataCells.get('F' + (4 + count))?.formula, count + ' alunos: fórmula de data deve cobrir o último aluno.');
  assert.match(studentDataCells.get('F6').formula, /DATE\(E6,IFERROR\(MATCH\(D6,/);
  assert.equal(studentDataCells.get('C6').value, '15');
  assert.equal(studentDataCells.get('D6').value, 'Junho');
  assert.equal(studentDataCells.get('E6').value, '2008');
  dom.window.close();
  console.log('PASS EJA1 com ' + count + ' aluno(s): fórmula de nascimento e Pauta Final dinâmica.');
}

for (const count of [1, 58, 100, 103]) await generate(count);
console.log('PASS EJA1: redução, capacidade original e expansão acima de 100 alunos.');
