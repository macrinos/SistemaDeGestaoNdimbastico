import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

const paths = {
  '9': 'docs/modelos-exame/MODELOS DE CERTIFICADOS - 9ª Classe - SEM EMPREEND..docx',
  'EJA2': 'docs/modelos-exame/MODELOS DE CERTIFICADOS - EJA - Cópia.docx'
};
let capturedBlob = null;
const settings = {
  dir:'Directora Teste',
  certConferido:'Conferente Teste',
  certColegio:'Complexo Escolar Teste',
  certDecretoNum:'999/99',
  certProcessoNum:'PROC-2026-001',
  certLivroNum:'LIVRO-2026-001',
  certNum:'42/2026',
  ano:'2025/2026',
  certMunicipioEscola:'Lobito',
  pautaDia:'13',
  pautaMes:'Dezembro',
  pautaAno:'2026'
};
const aluno9 = {
  id:'aluno-9',classe:'9',nome:'NOME DE TESTE 9A',
  pai:'PAI DE TESTE',mae:'MAE DE TESTE',
  natural:'do Lobito',mun:'do Lobito',prov:'de Benguela',
  dnasc:'2009-01-02',bi:'123456789BA001',biLoc:'de Benguela',biDat:'2024-05-06',
  anoLectivo:'2025/2026'
};
const alunoEJA = {
  id:'aluno-eja',classe:'EJA2',nome:'NOME DE TESTE EJA',
  pai:'PAI EJA',mae:'MAE EJA',
  natural:'da Catumbela',mun:'do Lobito',prov:'de Benguela',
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
  JSZip,
  S:()=>settings,
  dbGet:async (table,id)=>id==='aluno-9'?aluno9:alunoEJA,
  calcNotasCiclo:async aluno=>aluno.classe==='9'?data9:dataEJA,
  numExtensoCompleto:n=>String(Math.round(n))+' (doze valores)'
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
  for (const partName of names.filter(n=>n.endsWith('.xml'))) {
    const partText=await zip.file(partName).async('text');
    if (partText.includes('Conferido') || partText.includes('conferido')) console.log('DEBUG_XML_PART',partName,partText.slice(Math.max(0,partText.toLowerCase().indexOf('conferido')-180),partText.toLowerCase().indexOf('conferido')+350));
  }
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const rows=doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','tr');
  const bodyText=Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(n=>n.textContent).join(' ');
  assert(!bodyText.includes('Lucas Geraldo') && !bodyText.includes('Angelina Chicanda'),'o nome de exemplo do modelo deve ser substituído');
  assert(bodyText.includes(classe==='9'?aluno9.nome:alunoEJA.nome),'o nome do aluno deve ser inserido');
  if (!bodyText.includes('Conferente Teste')) {
    const paras=Array.from(doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','p')).map(p=>Array.from(p.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main','t')).map(n=>n.textContent).join(''));
    console.log('DEBUG_CONFERIDO',paras.filter(x=>/confer|____|Director/i.test(x)).slice(-20));
    console.log('DEBUG_TAIL',paras.slice(-20));
  }
  assert(bodyText.includes('Conferente Teste'),'o campo Conferido por deve ser preenchido');
  assert(bodyText.includes('Directora Teste'),'o nome do director deve ser substituído');
  assert(bodyText.includes('PROC-2026-001') && bodyText.includes('LIVRO-2026-001'),'os números administrativos devem ser preenchidos');
  assert(!bodyText.includes('Indicar a Instituição Privada') && !bodyText.includes('Nome do(a) Director(a).'),'as instruções do modelo não devem aparecer no certificado emitido');
  if(classe==='9') {
    assert.equal(rows.length,16,'a tabela da 9.ª Classe deve manter 16 linhas');
    assert(bodyText.includes('13') && bodyText.includes('14'),'as classificações históricas devem ser inseridas');
  } else {
    assert.equal(rows.length,14,'a tabela EJA deve manter 14 linhas');
    assert(!bodyText.includes('Educação Física'),'Educação Física não pode surgir no certificado EJA');
    assert(bodyText.includes('Língua Inglesa'),'a língua estrangeira seleccionada deve manter a linha própria');
  }
}
await generatedDoc('9','aluno-9');
await generatedDoc('EJA2','aluno-eja');
console.log('2 certificados DOCX gerados e reabertos; estrutura, campos, imagens e tabelas validados.');
