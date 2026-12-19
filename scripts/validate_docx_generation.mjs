import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

const certSource = fs.readFileSync('js/certificados.js','utf8');
const mediaStart = certSource.indexOf('const CERT_SLOTS_9');
const mediaEnd = certSource.indexOf('\nlet _certMediasBusy',mediaStart);
assert(mediaStart>=0&&mediaEnd>mediaStart,'o cálculo oficial das médias deve existir no módulo de certificados');
const mediaContext = vm.createContext({
  colTitulo: classe => ({'7':'7.ª Classe','8':'8.ª Classe','9':'9.ª Classe',EJA1:'1.º Ano EJA',EJA2:'2.º Ano EJA'}[classe]||classe)
});
vm.runInContext(certSource.slice(mediaStart,mediaEnd)+'\nthis.calcularMediaFinalCertificado=calcularMediaFinalCertificado;',mediaContext);
const disciplinas9=['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const dadosMedia9={disciplinasPorClasse:{'7':disciplinas9,'8':disciplinas9,'9':disciplinas9},npClasse:{}};
for(const classe of ['7','8','9']){
  dadosMedia9.npClasse[classe]={};
  for(const disciplina of disciplinas9)dadosMedia9.npClasse[classe][disciplina]=classe==='7'?14:classe==='8'?16:18;
}
delete dadosMedia9.npClasse['9']['Física'];
const calculo9=mediaContext.calcularMediaFinalCertificado(dadosMedia9,{classe:'9'});
assert.equal(calculo9.mFinais['Física'],10,'a classificação em falta deve entrar como zero: (14 + 16 + 0) / 3');
assert.equal(calculo9.mGeral,16,'a média geral deve ser a média das 12 médias finais das disciplinas');
assert(calculo9.faltas.some(x=>x.includes('9.ª Classe')&&x.includes('Física')),'a falta deve ficar identificada no cálculo');

const disciplinasEJA=['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral'];
const dadosMediaEJA={disciplinasPorClasse:{EJA1:disciplinasEJA,EJA2:disciplinasEJA},npClasse:{EJA1:{},EJA2:{}}};
for(const classe of ['EJA1','EJA2'])for(const disciplina of disciplinasEJA)dadosMediaEJA.npClasse[classe][disciplina]=classe==='EJA1'?14:16;
const calculoEJA=mediaContext.calcularMediaFinalCertificado(dadosMediaEJA,{classe:'EJA2'});
assert.equal(calculoEJA.mFinais['Física'],15,'a média por disciplina no EJA deve dividir pelas duas classes');
assert.equal(calculoEJA.mGeral,15,'a média geral EJA deve dividir pelas 11 disciplinas');

const paths = {
  '9': 'docs/modelos-exame/MODELOS DE CERTIFICADOS - 9ª Classe - SEM EMPREEND..docx',
  'EJA2': 'docs/modelos-exame/MODELOS DE CERTIFICADOS - EJA - Cópia.docx'
};
let capturedBlob = null;
const settings = {
  dir:'Directora Teste',
  certConferido:'Conferente Teste',
  certColegio:'Nº 0016 Unidade Escolar de Teste',
  certDecretoNum:'999/99',
  certProcessoNum:'PROC-2026-001',
  certLivroNum:'LIVRO-2026-001',
  certNum:'42/2026',
  ano:'2025/2026',
  directores:[
    {classe:'9',turma:'A',lingua:'Francês'},
    {classe:'EJA2',turma:'B',lingua:'Inglês'}
  ],
  certMunicipioEscola:'Lobito',
  pautaDia:'13',
  pautaMes:'Dezembro',
  pautaAno:'2026'
};
const aluno9 = {
  id:'aluno-9',classe:'9',turma:'A',nome:'NOME DE TESTE 9A',
  pai:'PAI DE TESTE',mae:'MAE DE TESTE',
  nat:'Lobito',mun:'Lobito',prov:'Benguela',
  dnasc:'2009-01-02',bi:'123456789BA001',biLoc:'de Benguela',biDat:'2024-05-06',
  anoLectivo:'2025/2026', processo:'PROC-ALUNO-9A-001'
};
const alunoEJA = {
  id:'aluno-eja',classe:'EJA2',turma:'B',nome:'NOME DE TESTE EJA',
  pai:'PAI EJA',mae:'MAE EJA',
  nat:'Catumbela',mun:'Lobito',prov:'Benguela',
  dnasc:'2008-03-04',bi:'987654321BA001',biLoc:'de Benguela',biDat:'2024-06-07',
  anoLectivo:'2025/2026'
};
const data9 = {
  ciclo:['7','8','9'],idxAtual:2,
  npClasse:{
    '7':{'Língua Portuguesa':12,'Língua Francesa':13,'Matemática':11,'Ed. Física':12,'E.M.C':13,'E.V.P':12,'Ed. Laboral':11},
    '8':{'Língua Portuguesa':13,'Língua Francesa':14,'Matemática':12,'Ed. Física':13,'E.M.C':12,'E.V.P':13,'Ed. Laboral':12},
    '9':{'Língua Portuguesa':14,'Língua Francesa':15,'Matemática':13,'Ed. Física':14,'E.M.C':13,'E.V.P':14,'Ed. Laboral':13}
  },
  mFinais:{'Língua Portuguesa':13,'Língua Francesa':14,'Matemática':12,'Ed. Física':13,'E.M.C':13,'E.V.P':13,'Ed. Laboral':12},
  mGeral:13
};
const dataEJA = {
  ciclo:['EJA1','EJA2'],idxAtual:1,
  npClasse:{
    EJA1:{'Língua Portuguesa':11,'Língua Inglesa':12,'Matemática':10,'Biologia':11,'Física':12,'Química':11,'Geografia':10,'História':12,'E.M.C':11,'E.V.P':12,'Ed. Laboral':13,'Ed. Física':0},
    EJA2:{'Língua Portuguesa':12,'Língua Inglesa':13,'Matemática':11,'Biologia':12,'Física':13,'Química':12,'Geografia':11,'História':13,'E.M.C':12,'E.V.P':13,'Ed. Laboral':14,'Ed. Física':0}
  },
  mFinais:{'Língua Portuguesa':12,'Língua Inglesa':13,'Matemática':11,'Biologia':12,'Física':13,'Química':12,'Geografia':11,'História':13,'E.M.C':12,'E.V.P':13,'Ed. Laboral':14},
  mGeral:12
};
const fakeDocument = {
  readyState:'complete',
  body:{appendChild(){}},
  addEventListener(){},
  querySelector(){return null;},
  getElementById(){return null;},
  createElement(tag){
    if(tag==='a') return {href:'',download:'',click(){},remove(){}};
    return {appendChild(){},remove(){}};
  }
};
const windowObject = {
  currentUser:{role:'admin'},
  JSZip,
  S:()=>settings,
  dbGet:async (table,id)=>id==='aluno-9'?aluno9:alunoEJA,
  calcNotasCiclo:async aluno=>aluno.classe==='9'?data9:dataEJA,
  calcularMediaFinalCertificado:(data)=>({mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]}),
  numExt:n=>String(Math.round(n))+' ('+(Math.round(n)===13?'treze':'doze')+' valores)'
};
const context = {
  window:windowObject,
  document:fakeDocument,
  DOMParser,
  XMLSerializer,
  MutationObserver:class{constructor(fn){} observe(){}},
  Blob,
  URL:{createObjectURL(blob){capturedBlob=blob;return 'blob:certificate-test';},revokeObjectURL(){}},
  setTimeout(){},
  console,
  fetch:async url=>{
    const key = String(url).includes('9%C2%AA')?'9':'EJA2';
    const bytes = fs.readFileSync(paths[key]);
    const ab = bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
    return {ok:true,status:200,arrayBuffer:async()=>ab};
  }
};
vm.createContext(context);
vm.runInContext(fs.readFileSync('js/certificados-docx.js','utf8'),context);
async function generatedDoc(classe,id) {
  capturedBlob=null;
  await windowObject.exportarCertificadoDOCX(id);
  assert(capturedBlob,'o gerador deve produzir um Blob DOCX');
  const zip=await JSZip.loadAsync(capturedBlob,{checkCRC32:true});
  const names=Object.keys(zip.files);
  assert(names.includes('word/document.xml'),'o pacote deve conter word/document.xml');
  assert(names.includes('word/styles.xml'),'os estilos originais devem ser preservados');
  assert(names.some(n=>n.startsWith('word/media/')),'a insígnia/imagens originais devem ser preservadas');
  const xml=await zip.file('word/document.xml').async('text');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const rows=doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','tr');
  const bodyText=Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(n=>n.textContent).join(' ');
  assert(!bodyText.includes('Lucas Geraldo') && !bodyText.includes('Angelina Chicanda'),'o nome de exemplo do modelo deve ser substituído');
  assert(bodyText.includes(classe==='9'?aluno9.nome:alunoEJA.nome),'o nome do aluno deve ser inserido');
  const nomeAluno = classe==='9'?aluno9.nome:alunoEJA.nome;
  const nomeRun = Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','r'))
    .find(run => Array.from(run.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(node=>node.textContent).join('').includes(nomeAluno));
  assert(nomeRun,'o nome do aluno deve estar num segmento próprio do DOCX');
  assert(nomeRun.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','b').length>0,
    'o nome do aluno deve estar formatado a negrito');
  assert(!bodyText.includes('Directora Teste'),'o conteúdo institucional do modelo deve permanecer inalterado');
  const paiEsperado = classe==='9'?'PAI DE TESTE':'PAI EJA';
  const maeEsperada = classe==='9'?'MAE DE TESTE':'MAE EJA';
  assert(bodyText.includes(paiEsperado) && bodyText.includes(maeEsperada),'os nomes dos pais devem ser substituídos');
  assert(bodyText.includes(classe==='9'?'Lobito':'Catumbela'),'a naturalidade deve ser lida do campo nat da ficha do aluno');
  assert(bodyText.includes('Província de Benguela,'), 'a província de nascimento deve aparecer por extenso nos dois modelos DOCX');
  assert(!bodyText.includes('$1'), 'o marcador de captura regex não pode aparecer no certificado');
  assert(!/Província\s+(?:de\s+)?Benguela\s*,\s*enguela\b/i.test(bodyText.replace(/\s+/g,' ')),
    'o fragmento residual enguela não pode duplicar Benguela no certificado');
  assert(!/Província[^,]*,\s*enguela\b/i.test(bodyText.replace(/\s+/g,' ')),
    'o fragmento enguela também deve desaparecer quando o modelo EJA tem campos de município/província em branco');
  assert(!/Província[^,]*,\s*,+/i.test(bodyText.replace(/\s+/g,' ')),
    'a província não pode ficar seguida de vírgulas duplicadas');
  const mediaEsperada=classe==='9'?'13 (treze valores)':'12 (doze valores)';
  assert(bodyText.includes('Média Final de '+mediaEsperada),'a média do texto corrido deve coincidir com a média calculada');
  assert(!bodyText.includes('PROC-2026-001') && !bodyText.includes('LIVRO-2026-001'),'os números administrativos institucionais não devem ser injectados');
  if(classe==='9') assert(bodyText.includes(aluno9.processo),'o número do processo individual do aluno deve ser preenchido quando existe');

  const celulasMedia=rows[rows.length-1].getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','tc');
  const textoMediaTabela=Array.from(celulasMedia[celulasMedia.length-1].getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(n=>n.textContent).join('');
  assert.equal(textoMediaTabela,mediaEsperada,'a Média Geral na tabela deve ser igual à média no texto corrido');
  const textCells = row => Array.from(row.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','tc'))
    .map(cell=>Array.from(cell.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(node=>node.textContent).join(''));
  if(classe==='9') {
    assert.equal(rows.length,16,'a tabela da 9.ª Classe deve manter 16 linhas');
    assert(bodyText.includes('13') && bodyText.includes('14'),'as classificações históricas devem ser inseridas');
    const french=textCells(rows[2]),english=textCells(rows[3]);
    assert.deepEqual(french.slice(1,4),['13','14','15'],'as notas históricas devem ir para a linha da língua Francesa definida na turma');
    assert.notEqual(french[4],'--','a média final da língua de opção deve aparecer na linha Francesa');
    assert.deepEqual(english.slice(1,5),['--','--','--','--'],'a língua não escolhida deve conter -- em todas as colunas');
  } else {
    assert.equal(rows.length,14,'a tabela EJA deve manter 14 linhas');
    assert(!bodyText.includes('Educação Física'),'Educação Física não pode surgir no certificado EJA');
    assert(bodyText.includes('Língua Inglesa'),'a língua estrangeira seleccionada deve manter a linha própria');
    const french=textCells(rows[2]),english=textCells(rows[3]);
    assert.deepEqual(french.slice(1,3),['--','--'],'a linha Francesa deve ficar inactiva quando a turma escolhe Inglês');
    assert.equal(french[4],'--','a média final da língua não escolhida deve ser --');
    assert.deepEqual(english.slice(1,3),['12','13'],'as notas da língua de opção Inglesa devem aparecer na linha Inglesa');
    assert.notEqual(english[4],'--','a média final da língua de opção deve aparecer na linha Inglesa');
  }
}
await generatedDoc('9','aluno-9');
await generatedDoc('EJA2','aluno-eja');

// Uma classificação histórica em falta deve contar como zero sem bloquear a emissão.
windowObject.calcularMediaFinalCertificado = data => ({
  mFinais:{...data.mFinais,Física:0},
  mGeral:10,
  faltas:['7.ª Classe — Física']
});
capturedBlob = null;
await windowObject.exportarCertificadoDOCX('aluno-9');
assert(capturedBlob,'o certificado deve ser emitido mesmo quando uma classificação é contada como zero');
const incompleteZip = await JSZip.loadAsync(capturedBlob,{checkCRC32:true});
assert(incompleteZip.file('word/document.xml'),'o certificado com classificação em falta deve continuar a ser um DOCX válido');
const incompleteXml=await incompleteZip.file('word/document.xml').async('text');
const incompleteDoc=new DOMParser().parseFromString(incompleteXml,'application/xml');
const incompleteRows=incompleteDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','tr');
const physicsCells=incompleteRows[6].getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','tc');
const physicsFinal=Array.from(physicsCells[3].getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(n=>n.textContent).join('');
assert.equal(physicsFinal,'','a classificação final zero deve ficar visualmente vazia no certificado');
windowObject.calcularMediaFinalCertificado = data => ({mFinais:data.mFinais,mGeral:data.mGeral,faltas:[]});
capturedBlob = null;
const batchResult = await windowObject.sgeExportarCertificadosLote(['aluno-9','aluno-eja']);
assert.equal(batchResult.count,2,'o ZIP deve incluir todos os alunos seleccionados');
assert(capturedBlob,'a exportação em lote deve produzir um Blob ZIP');
const batchZip = await JSZip.loadAsync(capturedBlob,{checkCRC32:true});
const docxEntries = Object.keys(batchZip.files).filter(name=>name.toLowerCase().endsWith('.docx'));
assert.equal(docxEntries.length,2,'o ZIP deve conter um DOCX individual por aluno');
for (const name of docxEntries) {
  const docxBlob = await batchZip.file(name).async('nodebuffer');
  const docxZip = await JSZip.loadAsync(docxBlob,{checkCRC32:true});
  assert(docxZip.file('word/document.xml'),'cada entrada do ZIP deve ser um DOCX válido');
  assert(docxZip.file('word/styles.xml'),'cada DOCX do ZIP deve preservar os estilos originais');
}
console.log('2 certificados DOCX gerados e reabertos; ZIP com 2 documentos individuais validado.');
