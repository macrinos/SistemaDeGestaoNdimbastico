const test = require('node:test');
const assert = require('node:assert/strict');
const xlsm = require('../js/academic-history-xlsm.js');

test('detecta classe, ano lectivo, turma e turno nos seis padrões de nome', () => {
  const examples = [
    ['1º Ano EJA A - Noite 2024 a 2025.xlsm','EJA1','2024/2025','A','Noite'],
    ['1º Ano EJA A - Noite 2025 a 2026.xlsm','EJA1','2025/2026','A','Noite'],
    ['7ª Classe A - Manhã 2024 a 2025.xlsm','7','2024/2025','A','Manhã'],
    ['7ª Classe A - Manhã 2025 a 2026.xlsm','7','2025/2026','A','Manhã'],
    ['8ª Classe A - Manhã 2025 a 2026.xlsm','8','2025/2026','A','Manhã'],
    ['8ª Classe A - Tarde 2024 a 2025.xlsm','8','2024/2025','A','Tarde']
  ];
  for (const [file, cls, year, group, shift] of examples) {
    const meta = xlsm.inferMetadata(file);
    assert.equal(meta.source_class_code, cls, file);
    assert.equal(meta.source_school_year, year, file);
    assert.equal(meta.source_group, group, file);
    assert.equal(meta.source_shift, shift, file);
  }
});

test('reconhece os tipos de classificação usados nos termos e certificados', () => {
  for (const [value, expected] of [
    ['MT1','MT1'],['MT2','MT2'],['MT3','MT3'],['MFD','MFD'],
    ['MFED','MFED'],['NE','NE'],['REC','REC'],['Nota de Exame','NE'],
    ['Média Final Disciplinar','MFD']
  ]) assert.equal(xlsm.classifyGradeType(value), expected, value);
});

test('normaliza as disciplinas e exclui Educação Física dos critérios EJA', () => {
  assert.equal(xlsm.classifyDiscipline('Língua Portuguesa','regular').code,'lingua_portuguesa');
  assert.equal(xlsm.classifyDiscipline('Língua Francesa','regular').variant,'frances');
  assert.equal(xlsm.classifyDiscipline('Língua Inglesa','regular').variant,'ingles');
  const ef = xlsm.classifyDiscipline('Ed. Física','eja');
  assert.equal(ef.code,'educacao_fisica');
  assert.equal(ef.applicable,false);
  assert.equal(xlsm.classifyDiscipline('Educação Laboral','regular').code,'educacao_laboral');
  assert.equal(xlsm.classifyDiscipline('Educação Laboral e Empreendedorismo','eja').code,'educacao_laboral_empreendedorismo');
});

test('identifica aluno e classificações por cabeçalhos de coluna', () => {
  const XLSX = {
    read: () => ({
      SheetNames: ['Pauta Final'],
      Sheets: {'Pauta Final': {
        '!ref':'A1:F3',
        A1:{v:'Nº Processo'},B1:{v:'Nome do Aluno'},
        C1:{v:'Língua Portuguesa'},D1:{v:'Língua Portuguesa'},E1:{v:'Língua Portuguesa'},F1:{v:'Língua Portuguesa'},
        C2:{v:'MT1'},D2:{v:'MT2'},E2:{v:'MT3'},F2:{v:'MFD'},
        A3:{v:'001'},B3:{v:'Ana Paula Silva'},
        C3:{v:12},D3:{v:13},E3:{v:14},F3:{v:13}
      }}
    }),
    utils: {
      decode_range: () => ({s:{r:0,c:0},e:{r:2,c:5}}),
      encode_cell: ({r,c}) => String.fromCharCode(65+c)+(r+1)
    }
  };
  global.window = {XLSX};
  try {
    const parsed = xlsm.parseWorkbookBuffer(new ArrayBuffer(0),'7ª Classe A - Manhã 2024 a 2025.xlsm');
    assert.equal(parsed.sheetName,'Pauta Final');
    assert.equal(parsed.rows.length,1);
    assert.equal(parsed.rows[0].source_process_number,'001');
    assert.equal(parsed.rows[0].source_full_name,'Ana Paula Silva');
    assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_type),['MT1','MT2','MT3','MFD']);
    assert.deepEqual(parsed.rows[0].raw_student_data.grades.map(g=>g.grade_value),[12,13,14,13]);
    assert.equal(parsed.rows[0].raw_student_data.grades[0].source_cell,'C3');
  } finally {
    delete global.window;
  }
});

test('extrai situação final sem confundir aprovado e reprovado', () => {
  assert.equal(xlsm.extractFinalStatus([{v:'Aprovado'}]),'aprovado');
  assert.equal(xlsm.extractFinalStatus([{v:'Não Aprovado'}]),'reprovado');
  assert.equal(xlsm.extractFinalStatus([{v:'Em Recurso'}]),'recurso');
  assert.equal(xlsm.extractFinalStatus([{v:'Transferido'}]),'transferido');
});
