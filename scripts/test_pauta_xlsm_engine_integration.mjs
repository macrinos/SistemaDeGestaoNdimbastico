import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';

const root = process.cwd();
const specs = [
  ['7','7a-transicao.json','modelos/pauta-7.xlsm'],
  ['8','8a-transicao.json','modelos/pauta-8.xlsm'],
  ['9','9a-exame.json','modelos/pauta-9.xlsm'],
  ['EJA1','eja1-transicao.json','modelos/pauta-eja1.xlsm'],
  ['EJA2','eja2-exame.json','modelos/pauta-eja2.xlsm']
];
const disciplines = ['Língua Portuguesa','Língua Inglesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const norm = value => String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const readXml = text => new JSDOM(text,{contentType:'text/xml'}).window.document;
const cellIndexes = new WeakMap();
function cellIndex(doc) {
  let index=cellIndexes.get(doc);
  if(index)return index;
  index=new Map([...doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','c')]
    .map(cell=>[cell.getAttribute('r'),cell]));
  cellIndexes.set(doc,index);
  return index;
}
function cellValue(doc, ref) {
  const cell=cellIndex(doc).get(ref);
  if(!cell)return '';
  const inline=cell.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')[0];
  if(cell.getAttribute('t')==='inlineStr'&&inline)return inline.textContent;
  return cell.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','v')[0]?.textContent||'';
}
function hasFormula(doc, ref) {
  const cell=cellIndex(doc).get(ref);
  return !!cell?.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','f').length;
}
async function sheetXml(zip, sheetName) {
  const wb=readXml(await zip.file('xl/workbook.xml').async('text'));
  const rel=readXml(await zip.file('xl/_rels/workbook.xml.rels').async('text'));
  const ns='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relMap=new Map([...rel.getElementsByTagName('Relationship')].map(x=>[x.getAttribute('Id'),x.getAttribute('Target')]));
  const sheet=[...wb.getElementsByTagName('sheet')].find(x=>x.getAttribute('name')===sheetName);
  assert.ok(sheet,'Folha em falta: '+sheetName);
  const target=relMap.get(sheet.getAttributeNS(ns,'id'));
  const filePath=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\/+/, '');
  return zip.file(filePath.replace(/^xl\/\.\//,'xl/')).async('text');
}
async function sheetDoc(zip, sheetName) {
  return readXml(await sheetXml(zip, sheetName));
}
function decodeXmlText(value) {
  return String(value||'').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,entity)=>{
    if(entity[0]==='#'){
      const hex=entity[1]?.toLowerCase()==='x';
      const code=Number.parseInt(entity.slice(hex?2:1),hex?16:10);
      return Number.isFinite(code)?String.fromCodePoint(code):_;
    }
    return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[entity.toLowerCase()]??_;
  });
}

// Um único percurso pelo XML cria o índice das células, sem construir DOM
// para a folha «Termos de Frequência» (que contém milhares de células).
const parsedSheetXmlCache = new Map();
function cellRecords(xml) {
  let records=parsedSheetXmlCache.get(xml);
  if(records)return records;
  records=new Map();
  const pattern=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let match;
  while((match=pattern.exec(xml))){
    const attrs=match[1]||'', body=match[2]||'';
    const ref=(attrs.match(/\br="([^"]+)"/)||[])[1];
    if(!ref)continue;
    const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'';
    const value=(body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v\s*>/)||[])[1]||'';
    const inline=type==='inlineStr'
      ? Array.from(body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t\s*>/g),m=>decodeXmlText(m[1])).join('')
      : '';
    records.set(ref,{type,value:decodeXmlText(value),inline,formula:/<f(?:\s|>)/.test(body)});
  }
  parsedSheetXmlCache.set(xml,records);
  return records;
}
function cellValueXml(xml, ref) {
  const cell=cellRecords(xml).get(ref);
  if(!cell)return '';
  return cell.type==='inlineStr'?cell.inline:cell.value;
}
function cellDisplayText(sheetXml, ref, sharedStrings) {
  assert.match(ref,/^[A-Z]{1,3}\d+$/,'Referência de célula inválida');
  const indexed=cellRecords(sheetXml).get(ref);
  if(indexed && (indexed.value!=='' || indexed.inline!=='')){
    if(indexed.type==='s')return sharedStrings[Number(indexed.value)]||'';
    return indexed.type==='inlineStr'?indexed.inline:indexed.value;
  }
  // Fallback pontual para serializações não canónicas; evita criar DOM global.
  const match=sheetXml.match(new RegExp('<c\\b(?=[^>]*\\br="'+ref+'"[^>]*)[^>]*>([\\s\\S]*?)</c>'));
  if(!match)return indexed?.type==='s'?(sharedStrings[Number(indexed.value)]||''):(indexed?.inline||indexed?.value||'');
  const attrs=(match[0].match(/^<c\b([^>]*)>/)||[])[1]||'';
  const body=match[1]||'';
  const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'';
  const value=(body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v\s*>/)||[])[1]||'';
  if(type==='s')return sharedStrings[Number(value)]||'';
  if(type==='inlineStr')return Array.from(body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t\s*>/g),m=>decodeXmlText(m[1])).join('');
  return decodeXmlText(value);
}
function cellTextXml(xml, ref) {
  const match=xml.match(new RegExp('<c[^>]*r="' + ref + '"[^>]*>([\\s\\S]*?)</c>'));
  if(!match)return '';
  return Array.from(match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g),m=>m[1]).join('');
}
function hasFormulaXml(xml, ref) {
  return !!cellRecords(xml).get(ref)?.formula;
}
function fixture(classCode, group, tie=false) {
  return Array.from({length:58},(_,i)=>{
    const minority=tie ? i>=29 : i===57;
    return {
      id:classCode+'-'+i, nome:'Aluno Teste '+String(i+1).padStart(2,'0'), processo:'PROC-'+classCode+'-'+(i+1),
      classe:classCode,turma:group, lingua:minority?'Francês':'Inglês', periodo:'Manhã', dnasc:i===0?'2000-01-01':'2008-06-15',
      idadeFicheiro:i===0?21:null, pai:i===0?'':'Pai Teste',mae:i===0?'':'Mãe Teste',bi:i===0?'':'BI-'+i,nat:i===0?'':'Lobito',
      sexo:i%2?'F':'M',vez:i===1?'3ª':'',repetente:i===2,obs:i===1?'Observação teste':'',
      nat:i===0?'':(['7','8'].includes(classCode)?'Lobito':'da Lobito'),mun:i===0?'':(['7','8'].includes(classCode)?'Lobito':'do Lobito'),prov:i===0?'':(['7','8'].includes(classCode)?'Benguela':'de Benguela'),
      pai:i===0?'':'Pai Teste '+i,mae:i===0?'':'Mãe Teste '+i,
      bi:i===0?'':'BI-'+i,biDat:i===0?'':'01/02/2020',biLoc:i===0?'':(['7','8'].includes(classCode)?'Lobito':'de Lobito'),
      deficiencia:'',enc:i===0?'':'Encarregado Teste '+i,tel:i===0?'':'92300000'+i
    };
  });
}
function notesFor(students) {
  const byId={};
  for(const student of students){
    const lang=student.lingua==='Francês'?'Língua Francesa':'Língua Inglesa';
    const ownLanguageMark=student.lingua==='Francês'?18:12;
    byId[student.id]={};
    for(const disc of [...disciplines,lang]) byId[student.id][disc]={mac1:disc===lang?ownLanguageMark:12, npt1:13, mac2:14, npt2:15, mac3:16, npt3:17, ne:12, rec:null};
  }
  return byId;
}
async function generate(classCode,mapFile,template,options={}) {
  const started = Date.now();
  const mark = (stage, extra='') => console.log(`[XLSM ${classCode}] ${stage} +${Date.now()-started}ms ${extra}`);
  mark('INÍCIO');
  const group='H';
  const templateBytes=fs.readFileSync(path.join(root,template));
  const templateZip=await JSZip.loadAsync(templateBytes,{checkCRC32:true});
  const templateTermsXml=await sheetXml(templateZip,'Termos de Frequência');
  const templateTermRows=Array.from(templateTermsXml.matchAll(/<row\b[^>]*\br="(\d+)"/g),match=>Number(match[1]));
  const templateMaxTermRow=Math.max(0,...templateTermRows);
  assert.ok(templateMaxTermRow>0,classCode+': modelo original sem linhas na folha Termos de Frequência');
  const templateMerges=new Set(Array.from(templateTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]));
  console.log('[XLSM '+classCode+'] mesclagens no modelo original',templateMerges.size);
  const students=fixture(classCode,group,!!options.tie);
  const notes=notesFor(students);
  const html='<!doctype html><html><body><select id="pg-cls"><option value="'+classCode+'" selected>'+classCode+'</option></select><select id="pg-trm"><option value="H" selected>H</option></select><button id="btn-gerar-pauta-xlsm">Gerar</button></body></html>';
  const dom=new JSDOM(html,{url:'https://sge.test/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window;
  let outputBlob=null, audit=null;
  const progressEvents=[];
  w.JSZip=JSZip;
  // Usar o Blob nativo do Node no harness para testar a API binária standard.
  w.Blob=globalThis.Blob;
  w.console=console;
  w.alert=message=>{throw new Error('alert inesperado: '+message);};
  w.toast=()=>{};
  w.S={ano:'2025/2026',directores:[
    {classe:'7',turma:'G',nome:'Director Histórico 7'},
    {classe:'8',turma:'G',nome:'Director Histórico 8'},
    {classe:'EJA1',turma:'G',nome:'Director Histórico EJA1'}
  ]};
  w.currentUser={role:'admin'};
  const languageDecisions=[];
  let modalSnapshot='';
  if(options.realDialog){
    const observer=new w.MutationObserver(()=>{
      const dialog=w.document.querySelector('[role="dialog"]');
      if(!dialog)return;
      modalSnapshot=dialog.textContent||'';
      const language=dialog.querySelector('[aria-label="Língua estrangeira da turma"]');
      if(language && options.languageOverride) language.value=options.languageOverride;
      if(options.changeMetadata){
        for(const [field,value] of Object.entries({room:'Sala Confirmada',shift:'Tarde',director:'Director Confirmado'})){
          const input=dialog.querySelector('[data-field="'+field+'"]');
          if(input)input.value=value;
        }
        const firstTeacher=dialog.querySelector('select[aria-label^="Professor de "]');
        if(firstTeacher){
          const alternate=[...firstTeacher.options].find(option=>option.textContent.trim().startsWith('Professor 2'));
          console.log('[TEST modal] opções professor 1:',[...firstTeacher.options].map(option=>({text:option.textContent,value:option.value})));
          if(alternate)firstTeacher.value=alternate.value;
          console.log('[TEST modal] seleccionado:',firstTeacher.value,'esperado alternativo:',alternate&&alternate.value);
        }
      }
      const button=[...dialog.querySelectorAll('button')].find(item=>item.textContent.trim()===options.dialogChoice);
      observer.disconnect();
      if(button)button.click();
      else dialog.querySelector('button:last-child')?.click();
    });
    observer.observe(w.document.body,{childList:true,subtree:true});
  }else{
    w.__SGE_PautaLanguageDecision=async decision=>{
      languageDecisions.push(decision);
      return options.cancelLanguage ? null : (options.languageOverride || decision.defaultKind);
    };
  }
  w.AcademicHistory={
    getTermData:async student=>{
      const classes=classCode==='8'?['7']:classCode==='9'?['7','8']:classCode==='EJA2'?['EJA1']:[];
      const historicStudents=classes.map((cl,index)=>({
        id:'historic-'+student.id+'-'+cl,nome:student.nome,processo:student.processo,
        classe:cl,anoLectivo:'2024/2025',turma:'G',periodo:'Manhã',
        ordem:String(10+index),_historicoCentral:true,_historicoStatus:(classCode==='EJA2'||cl==='8')?'reprovado':'aprovado'
      }));
      const historicNotes=historicStudents.flatMap(historic=>disciplines.map(d=>({
        id:'note-'+historic.id+'-'+norm(d),alunoId:historic.id,disciplina:d,
        anoLectivo:historic.anoLectivo,mt1:10,mt2:11,mt3:12,
        _historicMFD:11,_academicHistory:true
      })));
      return {students:historicStudents,notes:historicNotes};
    }
  };
  w.cls=code=>code==='EJA1'?'1º Ano EJA':code==='EJA2'?'2º Ano EJA':code+'ª Classe';
  w.discs=student=>{const list=disciplines.slice();list[1]=student.lingua==='Francês'?'Língua Francesa':'Língua Inglesa';return list;};
  w.ensureDB=async()=>{};
  w.getAllAlunosAno=async()=>students;
  w.getAllNotasAno=async()=>[];
  const teacherDisciplines=disciplines.slice();
  teacherDisciplines[1]=options.languageOverride==='fr'?'Língua Francesa':'Língua Inglesa';
  w.dbAll=async table=>table==='users'?teacherDisciplines.map((d,i)=>({id:'t'+i,role:'teacher',status:'approved',nome:'Professor '+(i+1),classes:[classCode],turmas:[group],disciplinas:[d]})):[];
  w._buildNotasMap=()=>notes;
  w.getN_map=(map,id,disc)=>map[id]?.[disc]||{mac1:null,npt1:null,mac2:null,npt2:null,mac3:null,npt3:null,ne:null,rec:null};
  w.logAction=(...args)=>{audit=args[3];};
  w.URL.createObjectURL=blob=>{outputBlob=blob;return 'blob:sge-test';};
  w.URL.revokeObjectURL=()=>{};
  // O harness captura o Blob directamente; não precisa de navegar nem aguardar
  // o temporizador de revogação do URL, que só existe para o browser real.
  w.HTMLAnchorElement.prototype.click=function(){};
  const nativeWindowTimeout=w.setTimeout.bind(w);
  w.setTimeout=(callback,delay,...args)=>delay>=60000?0:nativeWindowTimeout(callback,delay,...args);
  w.fetch=async input=>{
    const url=String(input);
    if(url.startsWith('/docs/pauta-geral/maps/')) {
      const file=fs.readFileSync(path.join(root,url.slice(1)),'utf8');
      return {ok:true,json:async()=>JSON.parse(file),text:async()=>file};
    }
    const name=decodeURIComponent(url.replace(/^\//,''));
    const bytes=fs.readFileSync(path.join(root,name));
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  };
  w.__SGE_PautaProgress = (stage, extra='') => { progressEvents.push({stage,extra}); mark(stage, extra); };
  w.eval(fs.readFileSync(path.join(root,'js/pauta-xlsm-engine.js'),'utf8'));
  mark('motor carregado; iniciar geração');
  await w.SGEPautaXLSM.gerar();
  mark('geração concluída; inspeccionar ZIP');
  const loadEvent=progressEvents.find(event=>event.stage==='modelo carregado');
  assert.ok(loadEvent,classCode+': não foi reportada a leitura selectiva das folhas');
  const loadCounts=String(loadEvent.extra).match(/^(\d+)\/(\d+) folhas analisadas em DOM$/);
  assert.ok(loadCounts,classCode+': formato do diagnóstico de leitura selectiva inválido: '+loadEvent.extra);
  assert.ok(Number(loadCounts[1])<Number(loadCounts[2]),classCode+': o modelo foi totalmente convertido para DOM; leitura selectiva não foi aplicada');
  if(options.cancelLanguage){
    assert.equal(outputBlob,null,classCode+': cancelar a confirmação não deve gerar ficheiro');
    if(options.realDialog) assert.ok(modalSnapshot.includes('Confirmar língua da turma'),classCode+': a janela de confirmação deve ser apresentada');
    else assert.equal(languageDecisions.length,1,classCode+': a janela deve pedir decisão antes de gerar');
    dom.window.close();
    return;
  }
  assert.ok(outputBlob,'Motor não produziu ficheiro XLSM para '+classCode);
  // Guardar os cinco ficheiros efectivamente gerados para inspecção manual
  // no artefacto do workflow; os dados são exclusivamente de teste.
  if (!options.tie) {
    const artifactDir=path.join(root,'artifacts/pautas-xlsm');
    fs.mkdirSync(artifactDir,{recursive:true});
    fs.writeFileSync(path.join(artifactDir,'pauta-'+classCode+'.xlsm'),Buffer.from(await outputBlob.arrayBuffer()));
    mark('XLSM de teste guardado', 'artifacts/pautas-xlsm/pauta-'+classCode+'.xlsm');
  }
  // O motor já verificou CRC durante a geração. Reabrimos o Blob com CRC
  // independente e validamos caches por XML directo: criar DOMs JSDOM para
  // todas as folhas de todos os modelos é desnecessariamente caro e provocava
  // timeout depois de a geração já ter terminado.
  mark('a reabrir XLSM gerado e verificar CRC');
  const zip=await JSZip.loadAsync(await outputBlob.arrayBuffer(),{checkCRC32:true});
  const workbookXml = await zip.file('xl/workbook.xml').async('text');
  const termPrintAreas = Array.from(workbookXml.matchAll(/<definedName\b[^>]*name="_xlnm\.Print_Area"[^>]*>([\s\S]*?)<\/definedName>/g),m=>decodeXmlText(m[1]));
  const termPrintArea = termPrintAreas.find(value=>value.includes('Termos de Frequência')) || '';
  const expectedTermPrintAreaEnd = '$E$3:$AC$' + (48 * students.length);
  assert.ok(termPrintArea.endsWith(expectedTermPrintAreaEnd),classCode+': a área de impressão dos Termos deve abranger todos os '+students.length+' alunos');
  mark('ZIP reaberto; a validar área de impressão e caches XML');
  let formulaCellsChecked=0;
  for(const [entryName,entry] of Object.entries(zip.files)){
    if(entry.dir || !/^xl\/worksheets\/sheet\d+\.xml$/.test(entryName)) continue;
    const xml=await entry.async('text');
    const cellPattern=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let match;
    while((match=cellPattern.exec(xml))){
      const attrs=match[1]||'';
      const body=match[2]||'';
      if(!/<f(?:\s|>)/.test(body)) continue;
      formulaCellsChecked++;
      const ref=(attrs.match(/\br="([^"]+)"/)||[])[1]||'?';
      assert.ok(!/<v(?:\s[^>]*)?\s*(?:\/>|>)/.test(body),classCode+': cache <v> permaneceu numa célula com fórmula em '+entryName+'/'+ref);
      const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'';
      assert.ok(!['str','e','b','n'].includes(type),classCode+': atributo t de cache permaneceu numa fórmula em '+entryName+'/'+ref);
    }
    mark('caches XML verificados',entryName);
  }
  assert.ok(formulaCellsChecked>0,classCode+': não foram encontradas fórmulas para validar limpeza de cache');
  mark('validação de caches concluída',formulaCellsChecked+' fórmulas');
  mark('a iniciar auditoria estrutural das folhas');
  const map=JSON.parse(fs.readFileSync(path.join(root,'docs/pauta-geral/maps',mapFile),'utf8'));
  const inicio=await sheetDoc(zip,map.sheets.metadata); mark('folha de metadados inspeccionada');
  const lista=await sheetDoc(zip,map.sheets.students); mark('folha Lista inspeccionada');
  const mini=await sheetDoc(zip,map.sheets.miniGrades); mark('folha Mini-Pautas inspeccionada');
  const studentData=await sheetDoc(zip,map.sheets.studentData); mark('folha Dados dos Alunos inspeccionada');
  const termosXml=await sheetXml(zip,'Termos de Frequência'); mark('XML dos Termos carregado',termosXml.length+' caracteres');
  mark('XML dos Termos pronto para auditoria selectiva');
  const sharedStringsDoc=readXml(await zip.file('xl/sharedStrings.xml').async('text')); mark('sharedStrings analisadas');
  const sharedStrings=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')]
    .map(si=>[...si.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>t.textContent||'').join(''));
  mark('sharedStrings convertidas',sharedStrings.length+' entradas');
  const sharedStringNodes=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')];
  const sharedString226=sharedStringNodes[226];
  mark('diagnóstico sharedString[226]',JSON.stringify({
    value:sharedStrings[226]??null,
    nodeText:sharedString226?.textContent??null,
    nodeXml:sharedString226?.outerHTML??null,
    textNodes:sharedString226?[...sharedString226.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>({text:t.textContent,xml:t.outerHTML})):[],
    entries:sharedStringNodes.length
  }));
  const exemplarHeader={
    E5:'REPÚBLICA DE ANGOLA',
    E6:'GOVERNO PROVINCIAL DE BENGUELA',
    E7:'GABINETE PROVINCIAL DA EDUCAÇÃO',
    E8:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    E9:'COLÉGIO Nº 0016 BLA RAÚL DAVID - CATUMBELA',
    E11:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W12:'Processo Nº',
    E13:'Nome do aluno:',
    O13:'natural',
    T13:'município',
    Y13:'província',
    E14:'Nascido   aos',
    J14:'filho de',
    T14:'e de',
    E15:'Portador do BI/Passaporte/Cédula Nº',
    N15:'Emitido em',
    S15:'aos',
    E18:'Disciplina',
    M18:'Rúbrica do(a) Director(a)',
    U18:'Rúbrica do(a) Director(a)',
    AA18:'Nº 1',
    AC18:'Rúbrica do(a) Director(a)',
    F20:'MT1',G20:'MT2',H20:'MT3',I20:'MFD',J20:'NE',K20:'MFED',L20:'NER/NEO',
    N20:'MT1',O20:'MT2',P20:'MT3',Q20:'MFD',R20:'NE',S20:'MFED',T20:'NER/NEO',
    V20:'MT1',W20:'MT2',X20:'MT3',Y20:'MFD',Z20:'NE',AA20:'MFED',AB20:'NER/NEO',
    E34:'Resultado Final',
    E35:'O DIRECTOR DE TURMA',
    E36:'Data',
    F36:' ________ de ________ de_________',
    N36:' ________ de ________ de_________',
    V36:' ________ de ________ de_________',
    E38:'INFORMAÇÕES IMPORTANTES',
    E39:'Disciplina com maior aproveitamento',
    H39:'______________________________________________________________________________________________________________________________________________________',
    E40:'Tendências reveladas',
    F40:'___________________________________________________________________________________________________________________________________________________________________',
    E41:'Aproveitamento final do I Ciclo',
    G41:'_____________________________________________________________________________________________________________________________________________________________',
    E42:'Data de conclusão do I Ciclo',
    G42:'________________________________ / ______________________________________________________ / _______________________________________',
    E44:'O CONSELHO DE NOTAS',
    K44:'O SUBDIRECTOR PEDAGÓGICO',
    V44:'O DIRECTOR',
    E45:'__________________________________',
    E46:'__________________________________',
    K46:'_______________________________________________',
    V46:'____________________________________________',
    E47:'__________________________________',
    K47:'Lic. Raúl Sapalo José',
    V47:'Dr. Fernando César',
    L48:'_________/_________________/__________',
    W48:'_________/_________________/__________'
  };
  mark('a validar cabeçalho fixo',Object.keys(exemplarHeader).length+' células');
  const e5Debug=termosXml.match(/<c\b[^>]*\br="E5"[^>]*>([\s\S]*?)<\/c>/);
  mark('diagnóstico XML E5',JSON.stringify({snippet:e5Debug?.[0]?.slice(0,500)||null,indexed:cellRecords(termosXml).get('E5')||null,sharedStringsCount:sharedStrings.length}));
  for(const [ref,expected] of Object.entries(exemplarHeader)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': texto fixo divergente do exemplar na célula '+ref);
  }
  // Os títulos curriculares dependem do percurso: ensino regular ou EJA.
  const expectedTitles=String(classCode).startsWith('EJA')
    ? {F18:'1º Ano',N18:'2º Ano'}
    : {F18:'7ª Classe',N18:'8ª Classe'};
  for(const [ref,expected] of Object.entries(expectedTitles)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': título curricular incorrecto na célula '+ref);
  }
  mark('cabeçalho fixo e títulos curriculares validados');
  const exemplarMerges=[
    'E5:AB5','E6:AB6','E7:AB7','E8:AB8','E9:AB9','E11:AB11',
    'W12:X12','Y12:AB12','F13:N13','O13:P13','T13:U13',
    'F14:H14','J14:K14','T14:U14','I15:L15','T15:U15','AA15:AB15',
    'E16:O16','P16:R16','S16:AC16','E17:AC17','E18:E20','F18:G18','M18:M20','U18:U20','AC18:AC20','I19:L19'
  ];
  mark('a indexar mesclagens');
const actualMerges=new Set(Array.from(termosXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]));
  const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
  const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
  const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
  const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]);
  const exemplarMergeSet=new Set(exemplarMergeList);
  const expectedMerges=new Set(templateMerges);
  for(let i=0;i<students.length;i++){
    const row=16+i*48;
    expectedMerges.delete('E'+row+':AC'+row);
    expectedMerges.add('E'+row+':O'+row);
    expectedMerges.add('P'+row+':R'+row);
    expectedMerges.add('S'+row+':AC'+row);
  }
  const missingFromExpected=[...expectedMerges].filter(ref=>!actualMerges.has(ref));
  const extraAgainstExpected=[...actualMerges].filter(ref=>!expectedMerges.has(ref));
  mark('comparação integral de mesclagens com o modelo de origem',JSON.stringify({
    templateCount:templateMerges.size,expectedCount:expectedMerges.size,generatedCount:actualMerges.size,
    missing:missingFromExpected.slice(0,80),extra:extraAgainstExpected.slice(0,80),
    exemplarCount:exemplarMergeList.length,
    exemplarMissing:[...exemplarMergeSet].filter(ref=>!actualMerges.has(ref)).slice(0,80),
    exemplarExtra:[...actualMerges].filter(ref=>!exemplarMergeSet.has(ref)).slice(0,80)
  }));
  assert.deepEqual([...actualMerges].sort(),[...expectedMerges].sort(),classCode+': as mesclagens geradas não correspondem ao modelo com os campos de identificação separados');
  if(classCode==='9'){
    for(const ref of exemplarMerges) assert.ok(actualMerges.has(ref),classCode+': mesclagem do exemplar em falta '+ref);
  }
  mark('mesclagens validadas',actualMerges.size+' intervalos preservados');
  const drawingNames=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/')&&name.endsWith('.xml')&&!zip.files[name].dir);
  let exemplarTermDrawing=false;
  for(const drawingName of drawingNames){
    const drawingDoc=readXml(await zip.file(drawingName).async('text'));
    const pics=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','pic').length;
    const anchors=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','twoCellAnchor').length+
      drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','oneCellAnchor').length;
    if(pics===89&&anchors===89) exemplarTermDrawing=true;
    mark('desenho inspeccionado',drawingName+' · '+pics+' imagens');
  }
  if(classCode==='9'){
    assert.ok(exemplarTermDrawing,classCode+': não foi encontrado o desenho dos Termos com 89 insígnias/âncoras como no exemplar');
  }
  // Nos restantes modelos, o desenho pode ter uma composição diferente da 9.ª.
  // A preservação correcta é garantida pela comparação integral, byte a byte,
  // de xl/drawings e xl/media com o respectivo modelo original, abaixo.
  mark('desenhos validados por comparação com o modelo de origem');
  const termRows=Array.from(termosXml.matchAll(/<row\b[^>]*\br="(\d+)"/g),match=>Number(match[1]));
  const generatedMaxTermRow=Math.max(0,...termRows);
  mark('linhas dos Termos indexadas',termRows.length+' linhas; máximo '+generatedMaxTermRow+'; modelo '+templateMaxTermRow);
  assert.ok(generatedMaxTermRow>=templateMaxTermRow,classCode+': a folha Termos gerada termina na linha '+generatedMaxTermRow+' antes do modelo original ('+templateMaxTermRow+')');
  if(classCode==='9') assert.ok(termRows.includes(4272),classCode+': estrutura dos Termos não chega à linha 4272 do exemplar de referência');
  assert.equal(cellValueXml(termosXml,'F13'),'Aluno Teste 01',classCode+': nome do aluno no campo variável, sem repetir o rótulo fixo');
  assert.equal(cellValueXml(termosXml,'Y12'),'PROC-'+classCode+'-1',classCode+': número de processo no cabeçalho');
  const guardianLine = cellTextXml(termosXml,'E16');
  const workplaceLabel = cellTextXml(termosXml,'P16');
  const workplaceValue = cellTextXml(termosXml,'S16');
  const contactsLine = cellTextXml(termosXml,'E17');
  assert.ok(guardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço não separável entre rótulo e encarregado');
  assert.ok(guardianLine.includes('_____'),classCode+': sublinhados do campo do encarregado preservados');
  assert.equal(workplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho numa área independente');
  assert.ok(workplaceValue.includes('_____'),classCode+': linha independente do local de trabalho');
  assert.ok(contactsLine.startsWith('Contactos\u00A0'),classCode+': espaço não separável entre rótulo e contactos');
  assert.equal((contactsLine.split('/').length-1),2,classCode+': os três campos de contactos do exemplar exigem dois separadores');
  assert.ok(contactsLine.includes('_____'),classCode+': linhas de preenchimento dos contactos preservadas');
  for(const ref of ['E16:O16','P16:R16','S16:AC16','E17:AC17']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação em falta '+ref);
  }
  const secondTermOffset=48;
  // O cabeçalho fixo tem de ser repetido em todos os blocos de 48 linhas,
  // não apenas no primeiro termo da folha.
  const secondTermHeader = {
    E53:'REPÚBLICA DE ANGOLA',
    E59:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W60:'Processo Nº',
    E66:'Disciplina',
    F68:'MT1',
    E82:'Resultado Final',
    E92:'O CONSELHO DE NOTAS'
  };
  for (const [ref, expected] of Object.entries(secondTermHeader)) {
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': cabeçalho fixo em falta no segundo termo na célula '+ref);
  }
  assert.equal(cellValueXml(termosXml,'F'+(13+secondTermOffset)),'Aluno Teste 02',classCode+': nome do segundo aluno no campo variável');
  const secondGuardianLine = cellTextXml(termosXml,'E'+(16+secondTermOffset));
  const secondWorkplaceLabel = cellTextXml(termosXml,'P'+(16+secondTermOffset));
  const secondWorkplaceValue = cellTextXml(termosXml,'S'+(16+secondTermOffset));
  const secondContactsLine = cellTextXml(termosXml,'E'+(17+secondTermOffset));
  assert.ok(secondGuardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço entre rótulo e encarregado no segundo termo');
  assert.ok(secondGuardianLine.includes('Encarregado Teste 1'),classCode+': encarregado do segundo aluno');
  assert.equal(secondWorkplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho independente no segundo termo');
  assert.ok(secondWorkplaceValue.includes('_____'),classCode+': linha do local de trabalho no segundo termo');
  assert.ok(secondContactsLine.startsWith('Contactos\u00A0'),classCode+': espaço entre rótulo e contacto no segundo termo');
  assert.ok(secondContactsLine.includes('923000001'),classCode+': contacto do segundo aluno');
  assert.equal((secondContactsLine.split('/').length-1),2,classCode+': dois separadores no segundo termo');
  for(const ref of ['E64:O64','P64:R64','S64:AC64','E65:AC65']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação no segundo termo em falta '+ref);
  }
  assert.match(termosXml,new RegExp('<c[^>]*r="E'+(16+secondTermOffset)+'"[^>]*>[\s\S]*?<rPr>[\s\S]*?<b\s*\/>'),classCode+': valor do encarregado deve estar a negrito');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'Lobito',classCode+': naturalidade na posição própria');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'Lobito',classCode+': município na posição própria');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'Benguela',classCode+': província na posição própria');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15',classCode+': dia de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'G'+(14+secondTermOffset)),'Junho',classCode+': mês de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'H'+(14+secondTermOffset)),'2008',classCode+': ano de nascimento no termo');
  } else {
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'da Lobito',classCode+': naturalidade completa no termo');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'do Lobito',classCode+': município completo no termo');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'de Benguela',classCode+': província completa no termo');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15/06/2008',classCode+': data de nascimento no termo');
  }
  assert.equal(cellValueXml(termosXml,'L'+(14+secondTermOffset)),'Pai Teste 1',classCode+': pai no termo');
  assert.equal(cellValueXml(termosXml,'V'+(14+secondTermOffset)),'Mãe Teste 1',classCode+': mãe no termo');
  assert.equal(cellValueXml(termosXml,'I'+(15+secondTermOffset)),'BI-1',classCode+': BI no termo');
  assert.equal(cellValueXml(termosXml,'P'+(15+secondTermOffset)),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão completo no termo');
  assert.equal(cellValueXml(termosXml,'T'+(15+secondTermOffset)),'01/02/2020',classCode+': data de emissão do BI no termo');

  const vba=await zip.file('xl/vbaProject.bin').async('uint8array');
  const original=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)));
  const originalVba=await original.file('xl/vbaProject.bin').async('uint8array');
  assert.deepEqual([...vba],[...originalVba],classCode+': VBA alterado');
  const originalMedia=Object.keys(original.files).filter(name=>name.startsWith('xl/media/') && !original.files[name].dir).sort();
  const generatedMedia=Object.keys(zip.files).filter(name=>name.startsWith('xl/media/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedMedia,originalMedia,classCode+': ficheiros de imagem do modelo foram removidos ou renomeados');
  for(const mediaName of originalMedia){
    const before=await original.file(mediaName).async('uint8array');
    const after=await zip.file(mediaName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': imagem/insígnia alterada em '+mediaName);
  }
  const originalDrawings=Object.keys(original.files).filter(name=>name.startsWith('xl/drawings/') && !original.files[name].dir).sort();
  const generatedDrawings=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedDrawings,originalDrawings,classCode+': partes de desenho/posicionamento das insígnias foram removidas ou renomeadas');
  for(const drawingName of originalDrawings){
    const before=await original.file(drawingName).async('uint8array');
    const after=await zip.file(drawingName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': posição/relação de imagem alterada em '+drawingName);
  }
  assert.equal(cellValue(inicio,'C7'),'2025/2026',classCode+': ano lectivo');
  const expectedClassMetadata = ['7','8','9'].includes(classCode)
    ? classCode+'ª' : classCode==='EJA1' ? '1º Ano EJA' : '2º Ano EJA';
  assert.equal(cellValue(inicio,'F7'),expectedClassMetadata,classCode+': metadado da classe deve respeitar o formato exigido pelo modelo sem duplicar «Classe»');
  assert.equal(cellValue(inicio,'H7'),'H',classCode+': turma');
  assert.equal(cellValue(inicio,'J7'),options.changeMetadata?'Sala Confirmada':'',classCode+': sala não corresponde à confirmação');
  assert.equal(cellValue(inicio,'L7'),options.changeMetadata?'TARDE':'MANHÃ',classCode+': turno');
  assert.equal(cellValue(inicio,'E23'),options.changeMetadata?'Director Confirmado':'',classCode+': director confirmado/antigo não foi tratado correctamente');
  if(options.changeMetadata){
    assert.equal(cellValue(inicio,'J7'),'Sala Confirmada',classCode+': sala editada na confirmação');
    assert.equal(cellValue(inicio,'L7'),'TARDE',classCode+': turno editado na confirmação');
    assert.equal(cellValue(inicio,'E11'),'Professor 2',classCode+': professor escolhido manualmente');
  }
  const selectedLanguage=options.languageOverride==='fr'?'Francês':'Inglês';
  const selectedLanguageUpper=options.languageOverride==='fr'?'LÍNGUA FRANCESA':'LÍNGUA INGLESA';
  if(['7','8','9'].includes(classCode)) assert.equal(cellValue(inicio,'C12'),selectedLanguageUpper,classCode+': rótulo da língua');
  assert.equal(cellValue(lista,'F16'),selectedLanguage,classCode+': língua confirmada da turma na Lista');
  assert.equal(cellValue(lista,'F73'),selectedLanguage,classCode+': língua uniforme na Lista');
  if(options.realDialog){
    assert.ok(modalSnapshot.includes('Confirmar língua da turma'),classCode+': janela de confirmação apresentada');
    assert.ok(modalSnapshot.includes('Inglês: '+(options.tie?29:57)),classCode+': contagem de Inglês apresentada');
    assert.ok(modalSnapshot.includes('Francês: '+(options.tie?29:1)),classCode+': contagem de Francês apresentada');
    assert.equal(modalSnapshot.includes('Empate'),!!options.tie,classCode+': estado de empate apresentado');
  }else{
    assert.equal(languageDecisions.length,1,classCode+': a língua deve ser confirmada antes da geração');
    assert.equal(languageDecisions[0].tie,!!options.tie,classCode+': detecção de empate entre línguas');
    assert.equal(languageDecisions[0].counts.en,options.tie?29:57,classCode+': contagem de Inglês na confirmação');
    assert.equal(languageDecisions[0].counts.fr,options.tie?29:1,classCode+': contagem de Francês na confirmação');
  }
  assert.equal(cellValue(lista,'G17'),'3ª',classCode+': vez');
  assert.equal(cellValue(lista,'G18'),'2ª',classCode+': repetente');
  assert.equal(cellValue(lista,'G16'),'1ª',classCode+': vez predefinida');
  assert.equal(cellValue(lista,'H17'),'Observação teste',classCode+': observação');
  assert.equal(cellValue(lista,'D16'),'21',classCode+': idade de ficheiro');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento por extenso');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento');
    assert.equal(cellValue(studentData,'F6'),'Lobito',classCode+': naturalidade');
    assert.equal(cellValue(studentData,'G6'),'Lobito',classCode+': município');
    assert.equal(cellValue(studentData,'H6'),'Benguela',classCode+': província');
    assert.equal(cellValue(studentData,'I6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'J6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'K6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'L6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'M6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'N6'),'Lobito',classCode+': local de emissão');
    assert.equal(cellValue(studentData,'O6'),'F',classCode+': género');
  } else {
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: dia estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'F5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento auxiliar');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento auxiliar');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento auxiliar');
    assert.ok(hasFormula(studentData,'F6'),classCode+': fórmula de data completa');
    assert.ok(cellIndex(studentData).get('F6').getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','f')[0].textContent.includes('DATE(E6,MATCH(D6,'),classCode+': fórmula DATE/MATCH esperada');
    assert.equal(cellValue(studentData,'G6'),(['7','8'].includes(classCode)?'Lobito':'da Lobito'),classCode+': naturalidade');
    assert.equal(cellValue(studentData,'H6'),(['7','8'].includes(classCode)?'Lobito':'do Lobito'),classCode+': município');
    assert.equal(cellValue(studentData,'I6'),(['7','8'].includes(classCode)?'Benguela':'de Benguela'),classCode+': província');
    assert.equal(cellValue(studentData,'J6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'K6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'L6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'M6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'N6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'O6'),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão');
    assert.equal(cellValue(studentData,'P6'),'F',classCode+': género');
    assert.ok(hasFormula(studentData,'F5'),classCode+': fórmula de data de nascimento em F5');
    assert.ok(hasFormula(studentData,'F64'),classCode+': fórmula de data de nascimento em F64');
  }
  const langStart=map.miniGrades.subjectBlockRows[1];
  const langCol=map.miniGrades.quarter1.mac;
  assert.equal(cellValue(mini,langCol+(langStart+57)),'18',classCode+': notas da língua própria do aluno minoritário');
  // Professores são facultativos: a sua ausência ou atribuição parcial nunca bloqueia
  // a validação da geração. O foco obrigatório deste teste são os dados dos alunos.
  assert.equal(audit.alunosOutraLingua,options.tie?29:1,classCode+': contagem de alunos de outra língua');
  assert.equal(audit.identificacaoTermos,58,classCode+': alunos com identificação escrita nos termos');
  assert.equal(audit.encarregadosTermos,57,classCode+': encarregados escritos nos termos');
  assert.equal(audit.contactosTermos,57,classCode+': contactos escritos nos termos');
  const historicClassesByModel = { '7': [], '8': ['7'], '9': ['7','8'], EJA1: [], EJA2: ['EJA1'] };
  const expectedClasses = historicClassesByModel[classCode];
  const expectedHistory = expectedClasses.length * 58;
  const expectedHistoricGrades = expectedHistory * disciplines.length * 4;
  assert.equal(audit.historicoAlunos,expectedHistory,classCode+': contagem de matrículas históricas escritas');
  assert.equal(audit.historicoRegistos,expectedHistoricGrades,classCode+': contagem de notas históricas escritas');

  // Auditar todas as matrículas históricas e as 48 notas por matrícula.
  const historicalBlocks = {
    '7': {title:'7ª Classe',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'},
    '8': {title:'8ª Classe',startCol:'N',groupCol:'Q',orderCol:'S',periodCol:'N',yearCol:'Q',dataCols:['N','O','P','Q'],resultCol:'N',directorCol:'N'},
    EJA1: {title:'1º Ano',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'}
  };
  for(let studentIndex=0;studentIndex<58;studentIndex++){
    const offset=studentIndex*48;
    for(let classIndex=0;classIndex<expectedClasses.length;classIndex++){
      const historicalClass=expectedClasses[classIndex];
      const block=historicalBlocks[historicalClass];
      const headerRow=18+offset;
      const dataRow=21+offset;
      const expectedOrder=String(10+classIndex);
      assert.equal(cellValueXml(termosXml,block.startCol+headerRow),block.title,classCode+': classe histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.groupCol+headerRow),'Turma: G',classCode+': turma histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.orderCol+headerRow),'Nº '+expectedOrder,classCode+': ordem histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.periodCol+(19+offset)),'Período: Manhã',classCode+': período histórico '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.yearCol+(19+offset)),'Ano Lectivo 2024/2025',classCode+': ano histórico '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedStatus = historicalClass==='8' || classCode==='EJA2' ? 'NÃO TRANSITA' : 'TRANSITA';
      assert.equal(cellValueXml(termosXml,block.resultCol+(34+offset)),expectedStatus,classCode+': situação histórica '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedDirector = historicalClass==='EJA1' ? 'Director Histórico EJA1' : 'Director Histórico '+historicalClass;
      assert.equal(cellValueXml(termosXml,block.directorCol+(35+offset)),expectedDirector,classCode+': director histórico '+historicalClass+' do aluno '+(studentIndex+1));
      for(let disciplineIndex=0;disciplineIndex<disciplines.length;disciplineIndex++){
        const row=dataRow+disciplineIndex;
        const grades=block.dataCols.map(col=>cellValueXml(termosXml,col+row));
        assert.deepEqual(grades,['10','11','12','11'],classCode+': notas históricas '+historicalClass+'/'+disciplines[disciplineIndex]+' do aluno '+(studentIndex+1));
      }
    }
  }
  const currentTermFormulaCell = ({'7':'F21','8':'N21','9':'V21',EJA1:'F21',EJA2:'N21'})[classCode];
  assert.ok(hasFormulaXml(termosXml,currentTermFormulaCell),classCode+': fórmula do termo da classe actual foi preservada');
  console.log('PASS '+classCode+': 58 alunos; língua minoritária; histórico dos anos anteriores; metadados; lista; VBA byte a byte.');
  dom.window.close();
  mark('MODELO APROVADO');
}
// Diagnóstico de origem: comparar as mesclagens dos cinco modelos-base
// com o exemplar antes de iniciar a geração (não altera os XLSM).
const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]);
const exemplarMergeSet=new Set(exemplarMergeList);
console.log('[XLSM] exemplar de referência: '+exemplarMergeSet.size+' mesclagens');
for(const [code,,template] of specs){
  const sourceZip=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)),{checkCRC32:true});
  const sourceXml=await sheetXml(sourceZip,'Termos de Frequência');
  const sourceMerges=new Set(Array.from(sourceXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]));
  const missing=[...exemplarMergeSet].filter(ref=>!sourceMerges.has(ref));
  const extra=[...sourceMerges].filter(ref=>!exemplarMergeSet.has(ref));
  console.log('[XLSM '+code+'] auditoria modelo-base '+JSON.stringify({
    template,mergeCount:sourceMerges.size,missingCount:missing.length,extraCount:extra.length,missing,extra
  }));
}

for(const [code,map,template] of specs) {
  console.log(`\n========== MODELO ${code} / ${template} ==========`);
  await generate(code,map,template,code==='7'?{realDialog:true,dialogChoice:'Gerar e descarregar',changeMetadata:true}:{});
}
console.log('\n========== TESTE DE EMPATE ENTRE LÍNGUAS ==========');
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{tie:true,languageOverride:'fr',realDialog:true,dialogChoice:'Gerar e descarregar'});
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{cancelLanguage:true,realDialog:true,dialogChoice:'Cancelar'});
console.log('PASS Confirmação de língua: predominância confirmada, empate resolvido por escolha explícita e cancelamento sem gerar ficheiro.');
console.log('PASS Integração XLSM: 5 modelos executados + cenário de empate; 290 registos base; VBA preservado.');+(48*students.length)),classCode+': a área de impressão dos Termos deve abranger todos os '+students.length+' alunos');
  mark('ZIP reaberto; a validar área de impressão e caches XML');
  let formulaCellsChecked=0;
  for(const [entryName,entry] of Object.entries(zip.files)){
    if(entry.dir || !/^xl\/worksheets\/sheet\d+\.xml$/.test(entryName)) continue;
    const xml=await entry.async('text');
    const cellPattern=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let match;
    while((match=cellPattern.exec(xml))){
      const attrs=match[1]||'';
      const body=match[2]||'';
      if(!/<f(?:\s|>)/.test(body)) continue;
      formulaCellsChecked++;
      const ref=(attrs.match(/\br="([^"]+)"/)||[])[1]||'?';
      assert.ok(!/<v(?:\s[^>]*)?\s*(?:\/>|>)/.test(body),classCode+': cache <v> permaneceu numa célula com fórmula em '+entryName+'/'+ref);
      const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'';
      assert.ok(!['str','e','b','n'].includes(type),classCode+': atributo t de cache permaneceu numa fórmula em '+entryName+'/'+ref);
    }
    mark('caches XML verificados',entryName);
  }
  assert.ok(formulaCellsChecked>0,classCode+': não foram encontradas fórmulas para validar limpeza de cache');
  mark('validação de caches concluída',formulaCellsChecked+' fórmulas');
  mark('a iniciar auditoria estrutural das folhas');
  const map=JSON.parse(fs.readFileSync(path.join(root,'docs/pauta-geral/maps',mapFile),'utf8'));
  const inicio=await sheetDoc(zip,map.sheets.metadata); mark('folha de metadados inspeccionada');
  const lista=await sheetDoc(zip,map.sheets.students); mark('folha Lista inspeccionada');
  const mini=await sheetDoc(zip,map.sheets.miniGrades); mark('folha Mini-Pautas inspeccionada');
  const studentData=await sheetDoc(zip,map.sheets.studentData); mark('folha Dados dos Alunos inspeccionada');
  const termosXml=await sheetXml(zip,'Termos de Frequência'); mark('XML dos Termos carregado',termosXml.length+' caracteres');
  mark('XML dos Termos pronto para auditoria selectiva');
  const sharedStringsDoc=readXml(await zip.file('xl/sharedStrings.xml').async('text')); mark('sharedStrings analisadas');
  const sharedStrings=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')]
    .map(si=>[...si.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>t.textContent||'').join(''));
  mark('sharedStrings convertidas',sharedStrings.length+' entradas');
  const sharedStringNodes=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')];
  const sharedString226=sharedStringNodes[226];
  mark('diagnóstico sharedString[226]',JSON.stringify({
    value:sharedStrings[226]??null,
    nodeText:sharedString226?.textContent??null,
    nodeXml:sharedString226?.outerHTML??null,
    textNodes:sharedString226?[...sharedString226.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>({text:t.textContent,xml:t.outerHTML})):[],
    entries:sharedStringNodes.length
  }));
  const exemplarHeader={
    E5:'REPÚBLICA DE ANGOLA',
    E6:'GOVERNO PROVINCIAL DE BENGUELA',
    E7:'GABINETE PROVINCIAL DA EDUCAÇÃO',
    E8:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    E9:'COLÉGIO Nº 0016 BLA RAÚL DAVID - CATUMBELA',
    E11:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W12:'Processo Nº',
    E13:'Nome do aluno:',
    O13:'natural',
    T13:'município',
    Y13:'província',
    E14:'Nascido   aos',
    J14:'filho de',
    T14:'e de',
    E15:'Portador do BI/Passaporte/Cédula Nº',
    N15:'Emitido em',
    S15:'aos',
    E18:'Disciplina',
    M18:'Rúbrica do(a) Director(a)',
    U18:'Rúbrica do(a) Director(a)',
    AA18:'Nº 1',
    AC18:'Rúbrica do(a) Director(a)',
    F20:'MT1',G20:'MT2',H20:'MT3',I20:'MFD',J20:'NE',K20:'MFED',L20:'NER/NEO',
    N20:'MT1',O20:'MT2',P20:'MT3',Q20:'MFD',R20:'NE',S20:'MFED',T20:'NER/NEO',
    V20:'MT1',W20:'MT2',X20:'MT3',Y20:'MFD',Z20:'NE',AA20:'MFED',AB20:'NER/NEO',
    E34:'Resultado Final',
    E35:'O DIRECTOR DE TURMA',
    E36:'Data',
    F36:' ________ de ________ de_________',
    N36:' ________ de ________ de_________',
    V36:' ________ de ________ de_________',
    E38:'INFORMAÇÕES IMPORTANTES',
    E39:'Disciplina com maior aproveitamento',
    H39:'______________________________________________________________________________________________________________________________________________________',
    E40:'Tendências reveladas',
    F40:'___________________________________________________________________________________________________________________________________________________________________',
    E41:'Aproveitamento final do I Ciclo',
    G41:'_____________________________________________________________________________________________________________________________________________________________',
    E42:'Data de conclusão do I Ciclo',
    G42:'________________________________ / ______________________________________________________ / _______________________________________',
    E44:'O CONSELHO DE NOTAS',
    K44:'O SUBDIRECTOR PEDAGÓGICO',
    V44:'O DIRECTOR',
    E45:'__________________________________',
    E46:'__________________________________',
    K46:'_______________________________________________',
    V46:'____________________________________________',
    E47:'__________________________________',
    K47:'Lic. Raúl Sapalo José',
    V47:'Dr. Fernando César',
    L48:'_________/_________________/__________',
    W48:'_________/_________________/__________'
  };
  mark('a validar cabeçalho fixo',Object.keys(exemplarHeader).length+' células');
  const e5Debug=termosXml.match(/<c\b[^>]*\br="E5"[^>]*>([\s\S]*?)<\/c>/);
  mark('diagnóstico XML E5',JSON.stringify({snippet:e5Debug?.[0]?.slice(0,500)||null,indexed:cellRecords(termosXml).get('E5')||null,sharedStringsCount:sharedStrings.length}));
  for(const [ref,expected] of Object.entries(exemplarHeader)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': texto fixo divergente do exemplar na célula '+ref);
  }
  // Os títulos curriculares dependem do percurso: ensino regular ou EJA.
  const expectedTitles=String(classCode).startsWith('EJA')
    ? {F18:'1º Ano',N18:'2º Ano'}
    : {F18:'7ª Classe',N18:'8ª Classe'};
  for(const [ref,expected] of Object.entries(expectedTitles)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': título curricular incorrecto na célula '+ref);
  }
  mark('cabeçalho fixo e títulos curriculares validados');
  const exemplarMerges=[
    'E5:AB5','E6:AB6','E7:AB7','E8:AB8','E9:AB9','E11:AB11',
    'W12:X12','Y12:AB12','F13:N13','O13:P13','T13:U13',
    'F14:H14','J14:K14','T14:U14','I15:L15','T15:U15','AA15:AB15',
    'E16:O16','P16:R16','S16:AC16','E17:AC17','E18:E20','F18:G18','M18:M20','U18:U20','AC18:AC20','I19:L19'
  ];
  mark('a indexar mesclagens');
const actualMerges=new Set(Array.from(termosXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]));
  const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
  const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
  const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
  const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]);
  const exemplarMergeSet=new Set(exemplarMergeList);
  const expectedMerges=new Set(templateMerges);
  for(let i=0;i<students.length;i++){
    const row=16+i*48;
    expectedMerges.delete('E'+row+':AC'+row);
    expectedMerges.add('E'+row+':O'+row);
    expectedMerges.add('P'+row+':R'+row);
    expectedMerges.add('S'+row+':AC'+row);
  }
  const missingFromExpected=[...expectedMerges].filter(ref=>!actualMerges.has(ref));
  const extraAgainstExpected=[...actualMerges].filter(ref=>!expectedMerges.has(ref));
  mark('comparação integral de mesclagens com o modelo de origem',JSON.stringify({
    templateCount:templateMerges.size,expectedCount:expectedMerges.size,generatedCount:actualMerges.size,
    missing:missingFromExpected.slice(0,80),extra:extraAgainstExpected.slice(0,80),
    exemplarCount:exemplarMergeList.length,
    exemplarMissing:[...exemplarMergeSet].filter(ref=>!actualMerges.has(ref)).slice(0,80),
    exemplarExtra:[...actualMerges].filter(ref=>!exemplarMergeSet.has(ref)).slice(0,80)
  }));
  assert.deepEqual([...actualMerges].sort(),[...expectedMerges].sort(),classCode+': as mesclagens geradas não correspondem ao modelo com os campos de identificação separados');
  if(classCode==='9'){
    for(const ref of exemplarMerges) assert.ok(actualMerges.has(ref),classCode+': mesclagem do exemplar em falta '+ref);
  }
  mark('mesclagens validadas',actualMerges.size+' intervalos preservados');
  const drawingNames=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/')&&name.endsWith('.xml')&&!zip.files[name].dir);
  let exemplarTermDrawing=false;
  for(const drawingName of drawingNames){
    const drawingDoc=readXml(await zip.file(drawingName).async('text'));
    const pics=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','pic').length;
    const anchors=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','twoCellAnchor').length+
      drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','oneCellAnchor').length;
    if(pics===89&&anchors===89) exemplarTermDrawing=true;
    mark('desenho inspeccionado',drawingName+' · '+pics+' imagens');
  }
  if(classCode==='9'){
    assert.ok(exemplarTermDrawing,classCode+': não foi encontrado o desenho dos Termos com 89 insígnias/âncoras como no exemplar');
  }
  // Nos restantes modelos, o desenho pode ter uma composição diferente da 9.ª.
  // A preservação correcta é garantida pela comparação integral, byte a byte,
  // de xl/drawings e xl/media com o respectivo modelo original, abaixo.
  mark('desenhos validados por comparação com o modelo de origem');
  const termRows=Array.from(termosXml.matchAll(/<row\b[^>]*\br="(\d+)"/g),match=>Number(match[1]));
  const generatedMaxTermRow=Math.max(0,...termRows);
  mark('linhas dos Termos indexadas',termRows.length+' linhas; máximo '+generatedMaxTermRow+'; modelo '+templateMaxTermRow);
  assert.ok(generatedMaxTermRow>=templateMaxTermRow,classCode+': a folha Termos gerada termina na linha '+generatedMaxTermRow+' antes do modelo original ('+templateMaxTermRow+')');
  if(classCode==='9') assert.ok(termRows.includes(4272),classCode+': estrutura dos Termos não chega à linha 4272 do exemplar de referência');
  assert.equal(cellValueXml(termosXml,'F13'),'Aluno Teste 01',classCode+': nome do aluno no campo variável, sem repetir o rótulo fixo');
  assert.equal(cellValueXml(termosXml,'Y12'),'PROC-'+classCode+'-1',classCode+': número de processo no cabeçalho');
  const guardianLine = cellTextXml(termosXml,'E16');
  const workplaceLabel = cellTextXml(termosXml,'P16');
  const workplaceValue = cellTextXml(termosXml,'S16');
  const contactsLine = cellTextXml(termosXml,'E17');
  assert.ok(guardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço não separável entre rótulo e encarregado');
  assert.ok(guardianLine.includes('_____'),classCode+': sublinhados do campo do encarregado preservados');
  assert.equal(workplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho numa área independente');
  assert.ok(workplaceValue.includes('_____'),classCode+': linha independente do local de trabalho');
  assert.ok(contactsLine.startsWith('Contactos\u00A0'),classCode+': espaço não separável entre rótulo e contactos');
  assert.equal((contactsLine.split('/').length-1),2,classCode+': os três campos de contactos do exemplar exigem dois separadores');
  assert.ok(contactsLine.includes('_____'),classCode+': linhas de preenchimento dos contactos preservadas');
  for(const ref of ['E16:O16','P16:R16','S16:AC16','E17:AC17']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação em falta '+ref);
  }
  const secondTermOffset=48;
  // O cabeçalho fixo tem de ser repetido em todos os blocos de 48 linhas,
  // não apenas no primeiro termo da folha.
  const secondTermHeader = {
    E53:'REPÚBLICA DE ANGOLA',
    E59:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W60:'Processo Nº',
    E66:'Disciplina',
    F68:'MT1',
    E82:'Resultado Final',
    E92:'O CONSELHO DE NOTAS'
  };
  for (const [ref, expected] of Object.entries(secondTermHeader)) {
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': cabeçalho fixo em falta no segundo termo na célula '+ref);
  }
  assert.equal(cellValueXml(termosXml,'F'+(13+secondTermOffset)),'Aluno Teste 02',classCode+': nome do segundo aluno no campo variável');
  const secondGuardianLine = cellTextXml(termosXml,'E'+(16+secondTermOffset));
  const secondWorkplaceLabel = cellTextXml(termosXml,'P'+(16+secondTermOffset));
  const secondWorkplaceValue = cellTextXml(termosXml,'S'+(16+secondTermOffset));
  const secondContactsLine = cellTextXml(termosXml,'E'+(17+secondTermOffset));
  assert.ok(secondGuardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço entre rótulo e encarregado no segundo termo');
  assert.ok(secondGuardianLine.includes('Encarregado Teste 1'),classCode+': encarregado do segundo aluno');
  assert.equal(secondWorkplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho independente no segundo termo');
  assert.ok(secondWorkplaceValue.includes('_____'),classCode+': linha do local de trabalho no segundo termo');
  assert.ok(secondContactsLine.startsWith('Contactos\u00A0'),classCode+': espaço entre rótulo e contacto no segundo termo');
  assert.ok(secondContactsLine.includes('923000001'),classCode+': contacto do segundo aluno');
  assert.equal((secondContactsLine.split('/').length-1),2,classCode+': dois separadores no segundo termo');
  for(const ref of ['E64:O64','P64:R64','S64:AC64','E65:AC65']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação no segundo termo em falta '+ref);
  }
  assert.match(termosXml,new RegExp('<c[^>]*r="E'+(16+secondTermOffset)+'"[^>]*>[\\s\\S]*?<rPr>[\\s\\S]*?<b\\s*\\/>'),classCode+': valor do encarregado deve estar a negrito');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'Lobito',classCode+': naturalidade na posição própria');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'Lobito',classCode+': município na posição própria');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'Benguela',classCode+': província na posição própria');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15',classCode+': dia de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'G'+(14+secondTermOffset)),'Junho',classCode+': mês de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'H'+(14+secondTermOffset)),'2008',classCode+': ano de nascimento no termo');
  } else {
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'da Lobito',classCode+': naturalidade completa no termo');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'do Lobito',classCode+': município completo no termo');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'de Benguela',classCode+': província completa no termo');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15/06/2008',classCode+': data de nascimento no termo');
  }
  assert.equal(cellValueXml(termosXml,'L'+(14+secondTermOffset)),'Pai Teste 1',classCode+': pai no termo');
  assert.equal(cellValueXml(termosXml,'V'+(14+secondTermOffset)),'Mãe Teste 1',classCode+': mãe no termo');
  assert.equal(cellValueXml(termosXml,'I'+(15+secondTermOffset)),'BI-1',classCode+': BI no termo');
  assert.equal(cellValueXml(termosXml,'P'+(15+secondTermOffset)),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão completo no termo');
  assert.equal(cellValueXml(termosXml,'T'+(15+secondTermOffset)),'01/02/2020',classCode+': data de emissão do BI no termo');

  const vba=await zip.file('xl/vbaProject.bin').async('uint8array');
  const original=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)));
  const originalVba=await original.file('xl/vbaProject.bin').async('uint8array');
  assert.deepEqual([...vba],[...originalVba],classCode+': VBA alterado');
  const originalMedia=Object.keys(original.files).filter(name=>name.startsWith('xl/media/') && !original.files[name].dir).sort();
  const generatedMedia=Object.keys(zip.files).filter(name=>name.startsWith('xl/media/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedMedia,originalMedia,classCode+': ficheiros de imagem do modelo foram removidos ou renomeados');
  for(const mediaName of originalMedia){
    const before=await original.file(mediaName).async('uint8array');
    const after=await zip.file(mediaName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': imagem/insígnia alterada em '+mediaName);
  }
  const originalDrawings=Object.keys(original.files).filter(name=>name.startsWith('xl/drawings/') && !original.files[name].dir).sort();
  const generatedDrawings=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedDrawings,originalDrawings,classCode+': partes de desenho/posicionamento das insígnias foram removidas ou renomeadas');
  for(const drawingName of originalDrawings){
    const before=await original.file(drawingName).async('uint8array');
    const after=await zip.file(drawingName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': posição/relação de imagem alterada em '+drawingName);
  }
  assert.equal(cellValue(inicio,'C7'),'2025/2026',classCode+': ano lectivo');
  const expectedClassMetadata = ['7','8','9'].includes(classCode)
    ? classCode+'ª' : classCode==='EJA1' ? '1º Ano EJA' : '2º Ano EJA';
  assert.equal(cellValue(inicio,'F7'),expectedClassMetadata,classCode+': metadado da classe deve respeitar o formato exigido pelo modelo sem duplicar «Classe»');
  assert.equal(cellValue(inicio,'H7'),'H',classCode+': turma');
  assert.equal(cellValue(inicio,'J7'),options.changeMetadata?'Sala Confirmada':'',classCode+': sala não corresponde à confirmação');
  assert.equal(cellValue(inicio,'L7'),options.changeMetadata?'TARDE':'MANHÃ',classCode+': turno');
  assert.equal(cellValue(inicio,'E23'),options.changeMetadata?'Director Confirmado':'',classCode+': director confirmado/antigo não foi tratado correctamente');
  if(options.changeMetadata){
    assert.equal(cellValue(inicio,'J7'),'Sala Confirmada',classCode+': sala editada na confirmação');
    assert.equal(cellValue(inicio,'L7'),'TARDE',classCode+': turno editado na confirmação');
    assert.equal(cellValue(inicio,'E11'),'Professor 2',classCode+': professor escolhido manualmente');
  }
  const selectedLanguage=options.languageOverride==='fr'?'Francês':'Inglês';
  const selectedLanguageUpper=options.languageOverride==='fr'?'LÍNGUA FRANCESA':'LÍNGUA INGLESA';
  if(['7','8','9'].includes(classCode)) assert.equal(cellValue(inicio,'C12'),selectedLanguageUpper,classCode+': rótulo da língua');
  assert.equal(cellValue(lista,'F16'),selectedLanguage,classCode+': língua confirmada da turma na Lista');
  assert.equal(cellValue(lista,'F73'),selectedLanguage,classCode+': língua uniforme na Lista');
  if(options.realDialog){
    assert.ok(modalSnapshot.includes('Confirmar língua da turma'),classCode+': janela de confirmação apresentada');
    assert.ok(modalSnapshot.includes('Inglês: '+(options.tie?29:57)),classCode+': contagem de Inglês apresentada');
    assert.ok(modalSnapshot.includes('Francês: '+(options.tie?29:1)),classCode+': contagem de Francês apresentada');
    assert.equal(modalSnapshot.includes('Empate'),!!options.tie,classCode+': estado de empate apresentado');
  }else{
    assert.equal(languageDecisions.length,1,classCode+': a língua deve ser confirmada antes da geração');
    assert.equal(languageDecisions[0].tie,!!options.tie,classCode+': detecção de empate entre línguas');
    assert.equal(languageDecisions[0].counts.en,options.tie?29:57,classCode+': contagem de Inglês na confirmação');
    assert.equal(languageDecisions[0].counts.fr,options.tie?29:1,classCode+': contagem de Francês na confirmação');
  }
  assert.equal(cellValue(lista,'G17'),'3ª',classCode+': vez');
  assert.equal(cellValue(lista,'G18'),'2ª',classCode+': repetente');
  assert.equal(cellValue(lista,'G16'),'1ª',classCode+': vez predefinida');
  assert.equal(cellValue(lista,'H17'),'Observação teste',classCode+': observação');
  assert.equal(cellValue(lista,'D16'),'21',classCode+': idade de ficheiro');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento por extenso');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento');
    assert.equal(cellValue(studentData,'F6'),'Lobito',classCode+': naturalidade');
    assert.equal(cellValue(studentData,'G6'),'Lobito',classCode+': município');
    assert.equal(cellValue(studentData,'H6'),'Benguela',classCode+': província');
    assert.equal(cellValue(studentData,'I6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'J6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'K6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'L6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'M6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'N6'),'Lobito',classCode+': local de emissão');
    assert.equal(cellValue(studentData,'O6'),'F',classCode+': género');
  } else {
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: dia estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'F5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento auxiliar');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento auxiliar');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento auxiliar');
    assert.ok(hasFormula(studentData,'F6'),classCode+': fórmula de data completa');
    assert.ok(cellIndex(studentData).get('F6').getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','f')[0].textContent.includes('DATE(E6,MATCH(D6,'),classCode+': fórmula DATE/MATCH esperada');
    assert.equal(cellValue(studentData,'G6'),(['7','8'].includes(classCode)?'Lobito':'da Lobito'),classCode+': naturalidade');
    assert.equal(cellValue(studentData,'H6'),(['7','8'].includes(classCode)?'Lobito':'do Lobito'),classCode+': município');
    assert.equal(cellValue(studentData,'I6'),(['7','8'].includes(classCode)?'Benguela':'de Benguela'),classCode+': província');
    assert.equal(cellValue(studentData,'J6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'K6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'L6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'M6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'N6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'O6'),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão');
    assert.equal(cellValue(studentData,'P6'),'F',classCode+': género');
    assert.ok(hasFormula(studentData,'F5'),classCode+': fórmula de data de nascimento em F5');
    assert.ok(hasFormula(studentData,'F64'),classCode+': fórmula de data de nascimento em F64');
  }
  const langStart=map.miniGrades.subjectBlockRows[1];
  const langCol=map.miniGrades.quarter1.mac;
  assert.equal(cellValue(mini,langCol+(langStart+57)),'18',classCode+': notas da língua própria do aluno minoritário');
  // Professores são facultativos: a sua ausência ou atribuição parcial nunca bloqueia
  // a validação da geração. O foco obrigatório deste teste são os dados dos alunos.
  assert.equal(audit.alunosOutraLingua,options.tie?29:1,classCode+': contagem de alunos de outra língua');
  assert.equal(audit.identificacaoTermos,58,classCode+': alunos com identificação escrita nos termos');
  assert.equal(audit.encarregadosTermos,57,classCode+': encarregados escritos nos termos');
  assert.equal(audit.contactosTermos,57,classCode+': contactos escritos nos termos');
  const historicClassesByModel = { '7': [], '8': ['7'], '9': ['7','8'], EJA1: [], EJA2: ['EJA1'] };
  const expectedClasses = historicClassesByModel[classCode];
  const expectedHistory = expectedClasses.length * 58;
  const expectedHistoricGrades = expectedHistory * disciplines.length * 4;
  assert.equal(audit.historicoAlunos,expectedHistory,classCode+': contagem de matrículas históricas escritas');
  assert.equal(audit.historicoRegistos,expectedHistoricGrades,classCode+': contagem de notas históricas escritas');

  // Auditar todas as matrículas históricas e as 48 notas por matrícula.
  const historicalBlocks = {
    '7': {title:'7ª Classe',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'},
    '8': {title:'8ª Classe',startCol:'N',groupCol:'Q',orderCol:'S',periodCol:'N',yearCol:'Q',dataCols:['N','O','P','Q'],resultCol:'N',directorCol:'N'},
    EJA1: {title:'1º Ano',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'}
  };
  for(let studentIndex=0;studentIndex<58;studentIndex++){
    const offset=studentIndex*48;
    for(let classIndex=0;classIndex<expectedClasses.length;classIndex++){
      const historicalClass=expectedClasses[classIndex];
      const block=historicalBlocks[historicalClass];
      const headerRow=18+offset;
      const dataRow=21+offset;
      const expectedOrder=String(10+classIndex);
      assert.equal(cellValueXml(termosXml,block.startCol+headerRow),block.title,classCode+': classe histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.groupCol+headerRow),'Turma: G',classCode+': turma histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.orderCol+headerRow),'Nº '+expectedOrder,classCode+': ordem histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.periodCol+(19+offset)),'Período: Manhã',classCode+': período histórico '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.yearCol+(19+offset)),'Ano Lectivo 2024/2025',classCode+': ano histórico '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedStatus = historicalClass==='8' || classCode==='EJA2' ? 'NÃO TRANSITA' : 'TRANSITA';
      assert.equal(cellValueXml(termosXml,block.resultCol+(34+offset)),expectedStatus,classCode+': situação histórica '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedDirector = historicalClass==='EJA1' ? 'Director Histórico EJA1' : 'Director Histórico '+historicalClass;
      assert.equal(cellValueXml(termosXml,block.directorCol+(35+offset)),expectedDirector,classCode+': director histórico '+historicalClass+' do aluno '+(studentIndex+1));
      for(let disciplineIndex=0;disciplineIndex<disciplines.length;disciplineIndex++){
        const row=dataRow+disciplineIndex;
        const grades=block.dataCols.map(col=>cellValueXml(termosXml,col+row));
        assert.deepEqual(grades,['10','11','12','11'],classCode+': notas históricas '+historicalClass+'/'+disciplines[disciplineIndex]+' do aluno '+(studentIndex+1));
      }
    }
  }
  const currentTermFormulaCell = ({'7':'F21','8':'N21','9':'V21',EJA1:'F21',EJA2:'N21'})[classCode];
  assert.ok(hasFormulaXml(termosXml,currentTermFormulaCell),classCode+': fórmula do termo da classe actual foi preservada');
  console.log('PASS '+classCode+': 58 alunos; língua minoritária; histórico dos anos anteriores; metadados; lista; VBA byte a byte.');
  dom.window.close();
  mark('MODELO APROVADO');
}
// Diagnóstico de origem: comparar as mesclagens dos cinco modelos-base
// com o exemplar antes de iniciar a geração (não altera os XLSM).
const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]);
const exemplarMergeSet=new Set(exemplarMergeList);
console.log('[XLSM] exemplar de referência: '+exemplarMergeSet.size+' mesclagens');
for(const [code,,template] of specs){
  const sourceZip=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)),{checkCRC32:true});
  const sourceXml=await sheetXml(sourceZip,'Termos de Frequência');
  const sourceMerges=new Set(Array.from(sourceXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]));
  const missing=[...exemplarMergeSet].filter(ref=>!sourceMerges.has(ref));
  const extra=[...sourceMerges].filter(ref=>!exemplarMergeSet.has(ref));
  console.log('[XLSM '+code+'] auditoria modelo-base '+JSON.stringify({
    template,mergeCount:sourceMerges.size,missingCount:missing.length,extraCount:extra.length,missing,extra
  }));
}

for(const [code,map,template] of specs) {
  console.log(`\\n========== MODELO ${code} / ${template} ==========`);
  await generate(code,map,template,code==='7'?{realDialog:true,dialogChoice:'Gerar e descarregar',changeMetadata:true}:{});
}
console.log('\\n========== TESTE DE EMPATE ENTRE LÍNGUAS ==========');
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{tie:true,languageOverride:'fr',realDialog:true,dialogChoice:'Gerar e descarregar'});
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{cancelLanguage:true,realDialog:true,dialogChoice:'Cancelar'});
console.log('PASS Confirmação de língua: predominância confirmada, empate resolvido por escolha explícita e cancelamento sem gerar ficheiro.');
console.log('PASS Integração XLSM: 5 modelos executados + cenário de empate; 290 registos base; VBA preservado.');+(48*students.length)),classCode+': a área de impressão dos Termos deve abranger todos os '+students.length+' alunos');
  mark('ZIP reaberto; a validar área de impressão e caches XML');
  let formulaCellsChecked=0;
  for(const [entryName,entry] of Object.entries(zip.files)){
    if(entry.dir || !/^xl\/worksheets\/sheet\d+\.xml$/.test(entryName)) continue;
    const xml=await entry.async('text');
    const cellPattern=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let match;
    while((match=cellPattern.exec(xml))){
      const attrs=match[1]||'';
      const body=match[2]||'';
      if(!/<f(?:\s|>)/.test(body)) continue;
      formulaCellsChecked++;
      const ref=(attrs.match(/\br="([^"]+)"/)||[])[1]||'?';
      assert.ok(!/<v(?:\s[^>]*)?\s*(?:\/>|>)/.test(body),classCode+': cache <v> permaneceu numa célula com fórmula em '+entryName+'/'+ref);
      const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'';
      assert.ok(!['str','e','b','n'].includes(type),classCode+': atributo t de cache permaneceu numa fórmula em '+entryName+'/'+ref);
    }
    mark('caches XML verificados',entryName);
  }
  assert.ok(formulaCellsChecked>0,classCode+': não foram encontradas fórmulas para validar limpeza de cache');
  mark('validação de caches concluída',formulaCellsChecked+' fórmulas');
  mark('a iniciar auditoria estrutural das folhas');
  const map=JSON.parse(fs.readFileSync(path.join(root,'docs/pauta-geral/maps',mapFile),'utf8'));
  const inicio=await sheetDoc(zip,map.sheets.metadata); mark('folha de metadados inspeccionada');
  const lista=await sheetDoc(zip,map.sheets.students); mark('folha Lista inspeccionada');
  const mini=await sheetDoc(zip,map.sheets.miniGrades); mark('folha Mini-Pautas inspeccionada');
  const studentData=await sheetDoc(zip,map.sheets.studentData); mark('folha Dados dos Alunos inspeccionada');
  const termosXml=await sheetXml(zip,'Termos de Frequência'); mark('XML dos Termos carregado',termosXml.length+' caracteres');
  mark('XML dos Termos pronto para auditoria selectiva');
  const sharedStringsDoc=readXml(await zip.file('xl/sharedStrings.xml').async('text')); mark('sharedStrings analisadas');
  const sharedStrings=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')]
    .map(si=>[...si.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>t.textContent||'').join(''));
  mark('sharedStrings convertidas',sharedStrings.length+' entradas');
  const sharedStringNodes=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')];
  const sharedString226=sharedStringNodes[226];
  mark('diagnóstico sharedString[226]',JSON.stringify({
    value:sharedStrings[226]??null,
    nodeText:sharedString226?.textContent??null,
    nodeXml:sharedString226?.outerHTML??null,
    textNodes:sharedString226?[...sharedString226.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>({text:t.textContent,xml:t.outerHTML})):[],
    entries:sharedStringNodes.length
  }));
  const exemplarHeader={
    E5:'REPÚBLICA DE ANGOLA',
    E6:'GOVERNO PROVINCIAL DE BENGUELA',
    E7:'GABINETE PROVINCIAL DA EDUCAÇÃO',
    E8:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    E9:'COLÉGIO Nº 0016 BLA RAÚL DAVID - CATUMBELA',
    E11:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W12:'Processo Nº',
    E13:'Nome do aluno:',
    O13:'natural',
    T13:'município',
    Y13:'província',
    E14:'Nascido   aos',
    J14:'filho de',
    T14:'e de',
    E15:'Portador do BI/Passaporte/Cédula Nº',
    N15:'Emitido em',
    S15:'aos',
    E18:'Disciplina',
    M18:'Rúbrica do(a) Director(a)',
    U18:'Rúbrica do(a) Director(a)',
    AA18:'Nº 1',
    AC18:'Rúbrica do(a) Director(a)',
    F20:'MT1',G20:'MT2',H20:'MT3',I20:'MFD',J20:'NE',K20:'MFED',L20:'NER/NEO',
    N20:'MT1',O20:'MT2',P20:'MT3',Q20:'MFD',R20:'NE',S20:'MFED',T20:'NER/NEO',
    V20:'MT1',W20:'MT2',X20:'MT3',Y20:'MFD',Z20:'NE',AA20:'MFED',AB20:'NER/NEO',
    E34:'Resultado Final',
    E35:'O DIRECTOR DE TURMA',
    E36:'Data',
    F36:' ________ de ________ de_________',
    N36:' ________ de ________ de_________',
    V36:' ________ de ________ de_________',
    E38:'INFORMAÇÕES IMPORTANTES',
    E39:'Disciplina com maior aproveitamento',
    H39:'______________________________________________________________________________________________________________________________________________________',
    E40:'Tendências reveladas',
    F40:'___________________________________________________________________________________________________________________________________________________________________',
    E41:'Aproveitamento final do I Ciclo',
    G41:'_____________________________________________________________________________________________________________________________________________________________',
    E42:'Data de conclusão do I Ciclo',
    G42:'________________________________ / ______________________________________________________ / _______________________________________',
    E44:'O CONSELHO DE NOTAS',
    K44:'O SUBDIRECTOR PEDAGÓGICO',
    V44:'O DIRECTOR',
    E45:'__________________________________',
    E46:'__________________________________',
    K46:'_______________________________________________',
    V46:'____________________________________________',
    E47:'__________________________________',
    K47:'Lic. Raúl Sapalo José',
    V47:'Dr. Fernando César',
    L48:'_________/_________________/__________',
    W48:'_________/_________________/__________'
  };
  mark('a validar cabeçalho fixo',Object.keys(exemplarHeader).length+' células');
  const e5Debug=termosXml.match(/<c\b[^>]*\br="E5"[^>]*>([\s\S]*?)<\/c>/);
  mark('diagnóstico XML E5',JSON.stringify({snippet:e5Debug?.[0]?.slice(0,500)||null,indexed:cellRecords(termosXml).get('E5')||null,sharedStringsCount:sharedStrings.length}));
  for(const [ref,expected] of Object.entries(exemplarHeader)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': texto fixo divergente do exemplar na célula '+ref);
  }
  // Os títulos curriculares dependem do percurso: ensino regular ou EJA.
  const expectedTitles=String(classCode).startsWith('EJA')
    ? {F18:'1º Ano',N18:'2º Ano'}
    : {F18:'7ª Classe',N18:'8ª Classe'};
  for(const [ref,expected] of Object.entries(expectedTitles)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': título curricular incorrecto na célula '+ref);
  }
  mark('cabeçalho fixo e títulos curriculares validados');
  const exemplarMerges=[
    'E5:AB5','E6:AB6','E7:AB7','E8:AB8','E9:AB9','E11:AB11',
    'W12:X12','Y12:AB12','F13:N13','O13:P13','T13:U13',
    'F14:H14','J14:K14','T14:U14','I15:L15','T15:U15','AA15:AB15',
    'E16:O16','P16:R16','S16:AC16','E17:AC17','E18:E20','F18:G18','M18:M20','U18:U20','AC18:AC20','I19:L19'
  ];
  mark('a indexar mesclagens');
const actualMerges=new Set(Array.from(termosXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]));
  const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
  const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
  const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
  const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]);
  const exemplarMergeSet=new Set(exemplarMergeList);
  const expectedMerges=new Set(templateMerges);
  for(let i=0;i<students.length;i++){
    const row=16+i*48;
    expectedMerges.delete('E'+row+':AC'+row);
    expectedMerges.add('E'+row+':O'+row);
    expectedMerges.add('P'+row+':R'+row);
    expectedMerges.add('S'+row+':AC'+row);
  }
  const missingFromExpected=[...expectedMerges].filter(ref=>!actualMerges.has(ref));
  const extraAgainstExpected=[...actualMerges].filter(ref=>!expectedMerges.has(ref));
  mark('comparação integral de mesclagens com o modelo de origem',JSON.stringify({
    templateCount:templateMerges.size,expectedCount:expectedMerges.size,generatedCount:actualMerges.size,
    missing:missingFromExpected.slice(0,80),extra:extraAgainstExpected.slice(0,80),
    exemplarCount:exemplarMergeList.length,
    exemplarMissing:[...exemplarMergeSet].filter(ref=>!actualMerges.has(ref)).slice(0,80),
    exemplarExtra:[...actualMerges].filter(ref=>!exemplarMergeSet.has(ref)).slice(0,80)
  }));
  assert.deepEqual([...actualMerges].sort(),[...expectedMerges].sort(),classCode+': as mesclagens geradas não correspondem ao modelo com os campos de identificação separados');
  if(classCode==='9'){
    for(const ref of exemplarMerges) assert.ok(actualMerges.has(ref),classCode+': mesclagem do exemplar em falta '+ref);
  }
  mark('mesclagens validadas',actualMerges.size+' intervalos preservados');
  const drawingNames=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/')&&name.endsWith('.xml')&&!zip.files[name].dir);
  let exemplarTermDrawing=false;
  for(const drawingName of drawingNames){
    const drawingDoc=readXml(await zip.file(drawingName).async('text'));
    const pics=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','pic').length;
    const anchors=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','twoCellAnchor').length+
      drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','oneCellAnchor').length;
    if(pics===89&&anchors===89) exemplarTermDrawing=true;
    mark('desenho inspeccionado',drawingName+' · '+pics+' imagens');
  }
  if(classCode==='9'){
    assert.ok(exemplarTermDrawing,classCode+': não foi encontrado o desenho dos Termos com 89 insígnias/âncoras como no exemplar');
  }
  // Nos restantes modelos, o desenho pode ter uma composição diferente da 9.ª.
  // A preservação correcta é garantida pela comparação integral, byte a byte,
  // de xl/drawings e xl/media com o respectivo modelo original, abaixo.
  mark('desenhos validados por comparação com o modelo de origem');
  const termRows=Array.from(termosXml.matchAll(/<row\b[^>]*\br="(\d+)"/g),match=>Number(match[1]));
  const generatedMaxTermRow=Math.max(0,...termRows);
  mark('linhas dos Termos indexadas',termRows.length+' linhas; máximo '+generatedMaxTermRow+'; modelo '+templateMaxTermRow);
  assert.ok(generatedMaxTermRow>=templateMaxTermRow,classCode+': a folha Termos gerada termina na linha '+generatedMaxTermRow+' antes do modelo original ('+templateMaxTermRow+')');
  if(classCode==='9') assert.ok(termRows.includes(4272),classCode+': estrutura dos Termos não chega à linha 4272 do exemplar de referência');
  assert.equal(cellValueXml(termosXml,'F13'),'Aluno Teste 01',classCode+': nome do aluno no campo variável, sem repetir o rótulo fixo');
  assert.equal(cellValueXml(termosXml,'Y12'),'PROC-'+classCode+'-1',classCode+': número de processo no cabeçalho');
  const guardianLine = cellTextXml(termosXml,'E16');
  const workplaceLabel = cellTextXml(termosXml,'P16');
  const workplaceValue = cellTextXml(termosXml,'S16');
  const contactsLine = cellTextXml(termosXml,'E17');
  assert.ok(guardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço não separável entre rótulo e encarregado');
  assert.ok(guardianLine.includes('_____'),classCode+': sublinhados do campo do encarregado preservados');
  assert.equal(workplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho numa área independente');
  assert.ok(workplaceValue.includes('_____'),classCode+': linha independente do local de trabalho');
  assert.ok(contactsLine.startsWith('Contactos\u00A0'),classCode+': espaço não separável entre rótulo e contactos');
  assert.equal((contactsLine.split('/').length-1),2,classCode+': os três campos de contactos do exemplar exigem dois separadores');
  assert.ok(contactsLine.includes('_____'),classCode+': linhas de preenchimento dos contactos preservadas');
  for(const ref of ['E16:O16','P16:R16','S16:AC16','E17:AC17']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação em falta '+ref);
  }
  const secondTermOffset=48;
  // O cabeçalho fixo tem de ser repetido em todos os blocos de 48 linhas,
  // não apenas no primeiro termo da folha.
  const secondTermHeader = {
    E53:'REPÚBLICA DE ANGOLA',
    E59:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W60:'Processo Nº',
    E66:'Disciplina',
    F68:'MT1',
    E82:'Resultado Final',
    E92:'O CONSELHO DE NOTAS'
  };
  for (const [ref, expected] of Object.entries(secondTermHeader)) {
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': cabeçalho fixo em falta no segundo termo na célula '+ref);
  }
  assert.equal(cellValueXml(termosXml,'F'+(13+secondTermOffset)),'Aluno Teste 02',classCode+': nome do segundo aluno no campo variável');
  const secondGuardianLine = cellTextXml(termosXml,'E'+(16+secondTermOffset));
  const secondWorkplaceLabel = cellTextXml(termosXml,'P'+(16+secondTermOffset));
  const secondWorkplaceValue = cellTextXml(termosXml,'S'+(16+secondTermOffset));
  const secondContactsLine = cellTextXml(termosXml,'E'+(17+secondTermOffset));
  assert.ok(secondGuardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço entre rótulo e encarregado no segundo termo');
  assert.ok(secondGuardianLine.includes('Encarregado Teste 1'),classCode+': encarregado do segundo aluno');
  assert.equal(secondWorkplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho independente no segundo termo');
  assert.ok(secondWorkplaceValue.includes('_____'),classCode+': linha do local de trabalho no segundo termo');
  assert.ok(secondContactsLine.startsWith('Contactos\u00A0'),classCode+': espaço entre rótulo e contacto no segundo termo');
  assert.ok(secondContactsLine.includes('923000001'),classCode+': contacto do segundo aluno');
  assert.equal((secondContactsLine.split('/').length-1),2,classCode+': dois separadores no segundo termo');
  for(const ref of ['E64:O64','P64:R64','S64:AC64','E65:AC65']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação no segundo termo em falta '+ref);
  }
  assert.match(termosXml,new RegExp('<c[^>]*r="E'+(16+secondTermOffset)+'"[^>]*>[\\s\\S]*?<rPr>[\\s\\S]*?<b\\s*\\/>'),classCode+': valor do encarregado deve estar a negrito');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'Lobito',classCode+': naturalidade na posição própria');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'Lobito',classCode+': município na posição própria');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'Benguela',classCode+': província na posição própria');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15',classCode+': dia de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'G'+(14+secondTermOffset)),'Junho',classCode+': mês de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'H'+(14+secondTermOffset)),'2008',classCode+': ano de nascimento no termo');
  } else {
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'da Lobito',classCode+': naturalidade completa no termo');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'do Lobito',classCode+': município completo no termo');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'de Benguela',classCode+': província completa no termo');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15/06/2008',classCode+': data de nascimento no termo');
  }
  assert.equal(cellValueXml(termosXml,'L'+(14+secondTermOffset)),'Pai Teste 1',classCode+': pai no termo');
  assert.equal(cellValueXml(termosXml,'V'+(14+secondTermOffset)),'Mãe Teste 1',classCode+': mãe no termo');
  assert.equal(cellValueXml(termosXml,'I'+(15+secondTermOffset)),'BI-1',classCode+': BI no termo');
  assert.equal(cellValueXml(termosXml,'P'+(15+secondTermOffset)),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão completo no termo');
  assert.equal(cellValueXml(termosXml,'T'+(15+secondTermOffset)),'01/02/2020',classCode+': data de emissão do BI no termo');

  const vba=await zip.file('xl/vbaProject.bin').async('uint8array');
  const original=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)));
  const originalVba=await original.file('xl/vbaProject.bin').async('uint8array');
  assert.deepEqual([...vba],[...originalVba],classCode+': VBA alterado');
  const originalMedia=Object.keys(original.files).filter(name=>name.startsWith('xl/media/') && !original.files[name].dir).sort();
  const generatedMedia=Object.keys(zip.files).filter(name=>name.startsWith('xl/media/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedMedia,originalMedia,classCode+': ficheiros de imagem do modelo foram removidos ou renomeados');
  for(const mediaName of originalMedia){
    const before=await original.file(mediaName).async('uint8array');
    const after=await zip.file(mediaName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': imagem/insígnia alterada em '+mediaName);
  }
  const originalDrawings=Object.keys(original.files).filter(name=>name.startsWith('xl/drawings/') && !original.files[name].dir).sort();
  const generatedDrawings=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedDrawings,originalDrawings,classCode+': partes de desenho/posicionamento das insígnias foram removidas ou renomeadas');
  for(const drawingName of originalDrawings){
    const before=await original.file(drawingName).async('uint8array');
    const after=await zip.file(drawingName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': posição/relação de imagem alterada em '+drawingName);
  }
  assert.equal(cellValue(inicio,'C7'),'2025/2026',classCode+': ano lectivo');
  const expectedClassMetadata = ['7','8','9'].includes(classCode)
    ? classCode+'ª' : classCode==='EJA1' ? '1º Ano EJA' : '2º Ano EJA';
  assert.equal(cellValue(inicio,'F7'),expectedClassMetadata,classCode+': metadado da classe deve respeitar o formato exigido pelo modelo sem duplicar «Classe»');
  assert.equal(cellValue(inicio,'H7'),'H',classCode+': turma');
  assert.equal(cellValue(inicio,'J7'),options.changeMetadata?'Sala Confirmada':'',classCode+': sala não corresponde à confirmação');
  assert.equal(cellValue(inicio,'L7'),options.changeMetadata?'TARDE':'MANHÃ',classCode+': turno');
  assert.equal(cellValue(inicio,'E23'),options.changeMetadata?'Director Confirmado':'',classCode+': director confirmado/antigo não foi tratado correctamente');
  if(options.changeMetadata){
    assert.equal(cellValue(inicio,'J7'),'Sala Confirmada',classCode+': sala editada na confirmação');
    assert.equal(cellValue(inicio,'L7'),'TARDE',classCode+': turno editado na confirmação');
    assert.equal(cellValue(inicio,'E11'),'Professor 2',classCode+': professor escolhido manualmente');
  }
  const selectedLanguage=options.languageOverride==='fr'?'Francês':'Inglês';
  const selectedLanguageUpper=options.languageOverride==='fr'?'LÍNGUA FRANCESA':'LÍNGUA INGLESA';
  if(['7','8','9'].includes(classCode)) assert.equal(cellValue(inicio,'C12'),selectedLanguageUpper,classCode+': rótulo da língua');
  assert.equal(cellValue(lista,'F16'),selectedLanguage,classCode+': língua confirmada da turma na Lista');
  assert.equal(cellValue(lista,'F73'),selectedLanguage,classCode+': língua uniforme na Lista');
  if(options.realDialog){
    assert.ok(modalSnapshot.includes('Confirmar língua da turma'),classCode+': janela de confirmação apresentada');
    assert.ok(modalSnapshot.includes('Inglês: '+(options.tie?29:57)),classCode+': contagem de Inglês apresentada');
    assert.ok(modalSnapshot.includes('Francês: '+(options.tie?29:1)),classCode+': contagem de Francês apresentada');
    assert.equal(modalSnapshot.includes('Empate'),!!options.tie,classCode+': estado de empate apresentado');
  }else{
    assert.equal(languageDecisions.length,1,classCode+': a língua deve ser confirmada antes da geração');
    assert.equal(languageDecisions[0].tie,!!options.tie,classCode+': detecção de empate entre línguas');
    assert.equal(languageDecisions[0].counts.en,options.tie?29:57,classCode+': contagem de Inglês na confirmação');
    assert.equal(languageDecisions[0].counts.fr,options.tie?29:1,classCode+': contagem de Francês na confirmação');
  }
  assert.equal(cellValue(lista,'G17'),'3ª',classCode+': vez');
  assert.equal(cellValue(lista,'G18'),'2ª',classCode+': repetente');
  assert.equal(cellValue(lista,'G16'),'1ª',classCode+': vez predefinida');
  assert.equal(cellValue(lista,'H17'),'Observação teste',classCode+': observação');
  assert.equal(cellValue(lista,'D16'),'21',classCode+': idade de ficheiro');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento por extenso');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento');
    assert.equal(cellValue(studentData,'F6'),'Lobito',classCode+': naturalidade');
    assert.equal(cellValue(studentData,'G6'),'Lobito',classCode+': município');
    assert.equal(cellValue(studentData,'H6'),'Benguela',classCode+': província');
    assert.equal(cellValue(studentData,'I6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'J6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'K6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'L6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'M6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'N6'),'Lobito',classCode+': local de emissão');
    assert.equal(cellValue(studentData,'O6'),'F',classCode+': género');
  } else {
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: dia estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'F5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento auxiliar');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento auxiliar');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento auxiliar');
    assert.ok(hasFormula(studentData,'F6'),classCode+': fórmula de data completa');
    assert.ok(cellIndex(studentData).get('F6').getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','f')[0].textContent.includes('DATE(E6,MATCH(D6,'),classCode+': fórmula DATE/MATCH esperada');
    assert.equal(cellValue(studentData,'G6'),(['7','8'].includes(classCode)?'Lobito':'da Lobito'),classCode+': naturalidade');
    assert.equal(cellValue(studentData,'H6'),(['7','8'].includes(classCode)?'Lobito':'do Lobito'),classCode+': município');
    assert.equal(cellValue(studentData,'I6'),(['7','8'].includes(classCode)?'Benguela':'de Benguela'),classCode+': província');
    assert.equal(cellValue(studentData,'J6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'K6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'L6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'M6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'N6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'O6'),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão');
    assert.equal(cellValue(studentData,'P6'),'F',classCode+': género');
    assert.ok(hasFormula(studentData,'F5'),classCode+': fórmula de data de nascimento em F5');
    assert.ok(hasFormula(studentData,'F64'),classCode+': fórmula de data de nascimento em F64');
  }
  const langStart=map.miniGrades.subjectBlockRows[1];
  const langCol=map.miniGrades.quarter1.mac;
  assert.equal(cellValue(mini,langCol+(langStart+57)),'18',classCode+': notas da língua própria do aluno minoritário');
  // Professores são facultativos: a sua ausência ou atribuição parcial nunca bloqueia
  // a validação da geração. O foco obrigatório deste teste são os dados dos alunos.
  assert.equal(audit.alunosOutraLingua,options.tie?29:1,classCode+': contagem de alunos de outra língua');
  assert.equal(audit.identificacaoTermos,58,classCode+': alunos com identificação escrita nos termos');
  assert.equal(audit.encarregadosTermos,57,classCode+': encarregados escritos nos termos');
  assert.equal(audit.contactosTermos,57,classCode+': contactos escritos nos termos');
  const historicClassesByModel = { '7': [], '8': ['7'], '9': ['7','8'], EJA1: [], EJA2: ['EJA1'] };
  const expectedClasses = historicClassesByModel[classCode];
  const expectedHistory = expectedClasses.length * 58;
  const expectedHistoricGrades = expectedHistory * disciplines.length * 4;
  assert.equal(audit.historicoAlunos,expectedHistory,classCode+': contagem de matrículas históricas escritas');
  assert.equal(audit.historicoRegistos,expectedHistoricGrades,classCode+': contagem de notas históricas escritas');

  // Auditar todas as matrículas históricas e as 48 notas por matrícula.
  const historicalBlocks = {
    '7': {title:'7ª Classe',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'},
    '8': {title:'8ª Classe',startCol:'N',groupCol:'Q',orderCol:'S',periodCol:'N',yearCol:'Q',dataCols:['N','O','P','Q'],resultCol:'N',directorCol:'N'},
    EJA1: {title:'1º Ano',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'}
  };
  for(let studentIndex=0;studentIndex<58;studentIndex++){
    const offset=studentIndex*48;
    for(let classIndex=0;classIndex<expectedClasses.length;classIndex++){
      const historicalClass=expectedClasses[classIndex];
      const block=historicalBlocks[historicalClass];
      const headerRow=18+offset;
      const dataRow=21+offset;
      const expectedOrder=String(10+classIndex);
      assert.equal(cellValueXml(termosXml,block.startCol+headerRow),block.title,classCode+': classe histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.groupCol+headerRow),'Turma: G',classCode+': turma histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.orderCol+headerRow),'Nº '+expectedOrder,classCode+': ordem histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.periodCol+(19+offset)),'Período: Manhã',classCode+': período histórico '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.yearCol+(19+offset)),'Ano Lectivo 2024/2025',classCode+': ano histórico '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedStatus = historicalClass==='8' || classCode==='EJA2' ? 'NÃO TRANSITA' : 'TRANSITA';
      assert.equal(cellValueXml(termosXml,block.resultCol+(34+offset)),expectedStatus,classCode+': situação histórica '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedDirector = historicalClass==='EJA1' ? 'Director Histórico EJA1' : 'Director Histórico '+historicalClass;
      assert.equal(cellValueXml(termosXml,block.directorCol+(35+offset)),expectedDirector,classCode+': director histórico '+historicalClass+' do aluno '+(studentIndex+1));
      for(let disciplineIndex=0;disciplineIndex<disciplines.length;disciplineIndex++){
        const row=dataRow+disciplineIndex;
        const grades=block.dataCols.map(col=>cellValueXml(termosXml,col+row));
        assert.deepEqual(grades,['10','11','12','11'],classCode+': notas históricas '+historicalClass+'/'+disciplines[disciplineIndex]+' do aluno '+(studentIndex+1));
      }
    }
  }
  const currentTermFormulaCell = ({'7':'F21','8':'N21','9':'V21',EJA1:'F21',EJA2:'N21'})[classCode];
  assert.ok(hasFormulaXml(termosXml,currentTermFormulaCell),classCode+': fórmula do termo da classe actual foi preservada');
  console.log('PASS '+classCode+': 58 alunos; língua minoritária; histórico dos anos anteriores; metadados; lista; VBA byte a byte.');
  dom.window.close();
  mark('MODELO APROVADO');
}
// Diagnóstico de origem: comparar as mesclagens dos cinco modelos-base
// com o exemplar antes de iniciar a geração (não altera os XLSM).
const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]);
const exemplarMergeSet=new Set(exemplarMergeList);
console.log('[XLSM] exemplar de referência: '+exemplarMergeSet.size+' mesclagens');
for(const [code,,template] of specs){
  const sourceZip=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)),{checkCRC32:true});
  const sourceXml=await sheetXml(sourceZip,'Termos de Frequência');
  const sourceMerges=new Set(Array.from(sourceXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]));
  const missing=[...exemplarMergeSet].filter(ref=>!sourceMerges.has(ref));
  const extra=[...sourceMerges].filter(ref=>!exemplarMergeSet.has(ref));
  console.log('[XLSM '+code+'] auditoria modelo-base '+JSON.stringify({
    template,mergeCount:sourceMerges.size,missingCount:missing.length,extraCount:extra.length,missing,extra
  }));
}

for(const [code,map,template] of specs) {
  console.log(`\\n========== MODELO ${code} / ${template} ==========`);
  await generate(code,map,template,code==='7'?{realDialog:true,dialogChoice:'Gerar e descarregar',changeMetadata:true}:{});
}
console.log('\\n========== TESTE DE EMPATE ENTRE LÍNGUAS ==========');
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{tie:true,languageOverride:'fr',realDialog:true,dialogChoice:'Gerar e descarregar'});
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{cancelLanguage:true,realDialog:true,dialogChoice:'Cancelar'});
console.log('PASS Confirmação de língua: predominância confirmada, empate resolvido por escolha explícita e cancelamento sem gerar ficheiro.');
console.log('PASS Integração XLSM: 5 modelos executados + cenário de empate; 290 registos base; VBA preservado.');+(48*students.length)),classCode+': a área de impressão dos Termos deve abranger todos os '+students.length+' alunos');
  mark('ZIP reaberto; a validar área de impressão e caches XML');
  let formulaCellsChecked=0;
  for(const [entryName,entry] of Object.entries(zip.files)){
    if(entry.dir || !/^xl\/worksheets\/sheet\d+\.xml$/.test(entryName)) continue;
    const xml=await entry.async('text');
    const cellPattern=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let match;
    while((match=cellPattern.exec(xml))){
      const attrs=match[1]||'';
      const body=match[2]||'';
      if(!/<f(?:\s|>)/.test(body)) continue;
      formulaCellsChecked++;
      const ref=(attrs.match(/\br="([^"]+)"/)||[])[1]||'?';
      assert.ok(!/<v(?:\s[^>]*)?\s*(?:\/>|>)/.test(body),classCode+': cache <v> permaneceu numa célula com fórmula em '+entryName+'/'+ref);
      const type=(attrs.match(/\bt="([^"]+)"/)||[])[1]||'';
      assert.ok(!['str','e','b','n'].includes(type),classCode+': atributo t de cache permaneceu numa fórmula em '+entryName+'/'+ref);
    }
    mark('caches XML verificados',entryName);
  }
  assert.ok(formulaCellsChecked>0,classCode+': não foram encontradas fórmulas para validar limpeza de cache');
  mark('validação de caches concluída',formulaCellsChecked+' fórmulas');
  mark('a iniciar auditoria estrutural das folhas');
  const map=JSON.parse(fs.readFileSync(path.join(root,'docs/pauta-geral/maps',mapFile),'utf8'));
  const inicio=await sheetDoc(zip,map.sheets.metadata); mark('folha de metadados inspeccionada');
  const lista=await sheetDoc(zip,map.sheets.students); mark('folha Lista inspeccionada');
  const mini=await sheetDoc(zip,map.sheets.miniGrades); mark('folha Mini-Pautas inspeccionada');
  const studentData=await sheetDoc(zip,map.sheets.studentData); mark('folha Dados dos Alunos inspeccionada');
  const termosXml=await sheetXml(zip,'Termos de Frequência'); mark('XML dos Termos carregado',termosXml.length+' caracteres');
  mark('XML dos Termos pronto para auditoria selectiva');
  const sharedStringsDoc=readXml(await zip.file('xl/sharedStrings.xml').async('text')); mark('sharedStrings analisadas');
  const sharedStrings=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')]
    .map(si=>[...si.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>t.textContent||'').join(''));
  mark('sharedStrings convertidas',sharedStrings.length+' entradas');
  const sharedStringNodes=[...sharedStringsDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','si')];
  const sharedString226=sharedStringNodes[226];
  mark('diagnóstico sharedString[226]',JSON.stringify({
    value:sharedStrings[226]??null,
    nodeText:sharedString226?.textContent??null,
    nodeXml:sharedString226?.outerHTML??null,
    textNodes:sharedString226?[...sharedString226.getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','t')].map(t=>({text:t.textContent,xml:t.outerHTML})):[],
    entries:sharedStringNodes.length
  }));
  const exemplarHeader={
    E5:'REPÚBLICA DE ANGOLA',
    E6:'GOVERNO PROVINCIAL DE BENGUELA',
    E7:'GABINETE PROVINCIAL DA EDUCAÇÃO',
    E8:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    E9:'COLÉGIO Nº 0016 BLA RAÚL DAVID - CATUMBELA',
    E11:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W12:'Processo Nº',
    E13:'Nome do aluno:',
    O13:'natural',
    T13:'município',
    Y13:'província',
    E14:'Nascido   aos',
    J14:'filho de',
    T14:'e de',
    E15:'Portador do BI/Passaporte/Cédula Nº',
    N15:'Emitido em',
    S15:'aos',
    E18:'Disciplina',
    M18:'Rúbrica do(a) Director(a)',
    U18:'Rúbrica do(a) Director(a)',
    AA18:'Nº 1',
    AC18:'Rúbrica do(a) Director(a)',
    F20:'MT1',G20:'MT2',H20:'MT3',I20:'MFD',J20:'NE',K20:'MFED',L20:'NER/NEO',
    N20:'MT1',O20:'MT2',P20:'MT3',Q20:'MFD',R20:'NE',S20:'MFED',T20:'NER/NEO',
    V20:'MT1',W20:'MT2',X20:'MT3',Y20:'MFD',Z20:'NE',AA20:'MFED',AB20:'NER/NEO',
    E34:'Resultado Final',
    E35:'O DIRECTOR DE TURMA',
    E36:'Data',
    F36:' ________ de ________ de_________',
    N36:' ________ de ________ de_________',
    V36:' ________ de ________ de_________',
    E38:'INFORMAÇÕES IMPORTANTES',
    E39:'Disciplina com maior aproveitamento',
    H39:'______________________________________________________________________________________________________________________________________________________',
    E40:'Tendências reveladas',
    F40:'___________________________________________________________________________________________________________________________________________________________________',
    E41:'Aproveitamento final do I Ciclo',
    G41:'_____________________________________________________________________________________________________________________________________________________________',
    E42:'Data de conclusão do I Ciclo',
    G42:'________________________________ / ______________________________________________________ / _______________________________________',
    E44:'O CONSELHO DE NOTAS',
    K44:'O SUBDIRECTOR PEDAGÓGICO',
    V44:'O DIRECTOR',
    E45:'__________________________________',
    E46:'__________________________________',
    K46:'_______________________________________________',
    V46:'____________________________________________',
    E47:'__________________________________',
    K47:'Lic. Raúl Sapalo José',
    V47:'Dr. Fernando César',
    L48:'_________/_________________/__________',
    W48:'_________/_________________/__________'
  };
  mark('a validar cabeçalho fixo',Object.keys(exemplarHeader).length+' células');
  const e5Debug=termosXml.match(/<c\b[^>]*\br="E5"[^>]*>([\s\S]*?)<\/c>/);
  mark('diagnóstico XML E5',JSON.stringify({snippet:e5Debug?.[0]?.slice(0,500)||null,indexed:cellRecords(termosXml).get('E5')||null,sharedStringsCount:sharedStrings.length}));
  for(const [ref,expected] of Object.entries(exemplarHeader)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': texto fixo divergente do exemplar na célula '+ref);
  }
  // Os títulos curriculares dependem do percurso: ensino regular ou EJA.
  const expectedTitles=String(classCode).startsWith('EJA')
    ? {F18:'1º Ano',N18:'2º Ano'}
    : {F18:'7ª Classe',N18:'8ª Classe'};
  for(const [ref,expected] of Object.entries(expectedTitles)){
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': título curricular incorrecto na célula '+ref);
  }
  mark('cabeçalho fixo e títulos curriculares validados');
  const exemplarMerges=[
    'E5:AB5','E6:AB6','E7:AB7','E8:AB8','E9:AB9','E11:AB11',
    'W12:X12','Y12:AB12','F13:N13','O13:P13','T13:U13',
    'F14:H14','J14:K14','T14:U14','I15:L15','T15:U15','AA15:AB15',
    'E16:O16','P16:R16','S16:AC16','E17:AC17','E18:E20','F18:G18','M18:M20','U18:U20','AC18:AC20','I19:L19'
  ];
  mark('a indexar mesclagens');
const actualMerges=new Set(Array.from(termosXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]));
  const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
  const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
  const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
  const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),match=>match[1]);
  const exemplarMergeSet=new Set(exemplarMergeList);
  const expectedMerges=new Set(templateMerges);
  for(let i=0;i<students.length;i++){
    const row=16+i*48;
    expectedMerges.delete('E'+row+':AC'+row);
    expectedMerges.add('E'+row+':O'+row);
    expectedMerges.add('P'+row+':R'+row);
    expectedMerges.add('S'+row+':AC'+row);
  }
  const missingFromExpected=[...expectedMerges].filter(ref=>!actualMerges.has(ref));
  const extraAgainstExpected=[...actualMerges].filter(ref=>!expectedMerges.has(ref));
  mark('comparação integral de mesclagens com o modelo de origem',JSON.stringify({
    templateCount:templateMerges.size,expectedCount:expectedMerges.size,generatedCount:actualMerges.size,
    missing:missingFromExpected.slice(0,80),extra:extraAgainstExpected.slice(0,80),
    exemplarCount:exemplarMergeList.length,
    exemplarMissing:[...exemplarMergeSet].filter(ref=>!actualMerges.has(ref)).slice(0,80),
    exemplarExtra:[...actualMerges].filter(ref=>!exemplarMergeSet.has(ref)).slice(0,80)
  }));
  assert.deepEqual([...actualMerges].sort(),[...expectedMerges].sort(),classCode+': as mesclagens geradas não correspondem ao modelo com os campos de identificação separados');
  if(classCode==='9'){
    for(const ref of exemplarMerges) assert.ok(actualMerges.has(ref),classCode+': mesclagem do exemplar em falta '+ref);
  }
  mark('mesclagens validadas',actualMerges.size+' intervalos preservados');
  const drawingNames=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/')&&name.endsWith('.xml')&&!zip.files[name].dir);
  let exemplarTermDrawing=false;
  for(const drawingName of drawingNames){
    const drawingDoc=readXml(await zip.file(drawingName).async('text'));
    const pics=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','pic').length;
    const anchors=drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','twoCellAnchor').length+
      drawingDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing','oneCellAnchor').length;
    if(pics===89&&anchors===89) exemplarTermDrawing=true;
    mark('desenho inspeccionado',drawingName+' · '+pics+' imagens');
  }
  if(classCode==='9'){
    assert.ok(exemplarTermDrawing,classCode+': não foi encontrado o desenho dos Termos com 89 insígnias/âncoras como no exemplar');
  }
  // Nos restantes modelos, o desenho pode ter uma composição diferente da 9.ª.
  // A preservação correcta é garantida pela comparação integral, byte a byte,
  // de xl/drawings e xl/media com o respectivo modelo original, abaixo.
  mark('desenhos validados por comparação com o modelo de origem');
  const termRows=Array.from(termosXml.matchAll(/<row\b[^>]*\br="(\d+)"/g),match=>Number(match[1]));
  const generatedMaxTermRow=Math.max(0,...termRows);
  mark('linhas dos Termos indexadas',termRows.length+' linhas; máximo '+generatedMaxTermRow+'; modelo '+templateMaxTermRow);
  assert.ok(generatedMaxTermRow>=templateMaxTermRow,classCode+': a folha Termos gerada termina na linha '+generatedMaxTermRow+' antes do modelo original ('+templateMaxTermRow+')');
  if(classCode==='9') assert.ok(termRows.includes(4272),classCode+': estrutura dos Termos não chega à linha 4272 do exemplar de referência');
  assert.equal(cellValueXml(termosXml,'F13'),'Aluno Teste 01',classCode+': nome do aluno no campo variável, sem repetir o rótulo fixo');
  assert.equal(cellValueXml(termosXml,'Y12'),'PROC-'+classCode+'-1',classCode+': número de processo no cabeçalho');
  const guardianLine = cellTextXml(termosXml,'E16');
  const workplaceLabel = cellTextXml(termosXml,'P16');
  const workplaceValue = cellTextXml(termosXml,'S16');
  const contactsLine = cellTextXml(termosXml,'E17');
  assert.ok(guardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço não separável entre rótulo e encarregado');
  assert.ok(guardianLine.includes('_____'),classCode+': sublinhados do campo do encarregado preservados');
  assert.equal(workplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho numa área independente');
  assert.ok(workplaceValue.includes('_____'),classCode+': linha independente do local de trabalho');
  assert.ok(contactsLine.startsWith('Contactos\u00A0'),classCode+': espaço não separável entre rótulo e contactos');
  assert.equal((contactsLine.split('/').length-1),2,classCode+': os três campos de contactos do exemplar exigem dois separadores');
  assert.ok(contactsLine.includes('_____'),classCode+': linhas de preenchimento dos contactos preservadas');
  for(const ref of ['E16:O16','P16:R16','S16:AC16','E17:AC17']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação em falta '+ref);
  }
  const secondTermOffset=48;
  // O cabeçalho fixo tem de ser repetido em todos os blocos de 48 linhas,
  // não apenas no primeiro termo da folha.
  const secondTermHeader = {
    E53:'REPÚBLICA DE ANGOLA',
    E59:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
    W60:'Processo Nº',
    E66:'Disciplina',
    F68:'MT1',
    E82:'Resultado Final',
    E92:'O CONSELHO DE NOTAS'
  };
  for (const [ref, expected] of Object.entries(secondTermHeader)) {
    assert.equal(cellDisplayText(termosXml,ref,sharedStrings),expected,classCode+': cabeçalho fixo em falta no segundo termo na célula '+ref);
  }
  assert.equal(cellValueXml(termosXml,'F'+(13+secondTermOffset)),'Aluno Teste 02',classCode+': nome do segundo aluno no campo variável');
  const secondGuardianLine = cellTextXml(termosXml,'E'+(16+secondTermOffset));
  const secondWorkplaceLabel = cellTextXml(termosXml,'P'+(16+secondTermOffset));
  const secondWorkplaceValue = cellTextXml(termosXml,'S'+(16+secondTermOffset));
  const secondContactsLine = cellTextXml(termosXml,'E'+(17+secondTermOffset));
  assert.ok(secondGuardianLine.startsWith('Encarregado de educação\u00A0'),classCode+': espaço entre rótulo e encarregado no segundo termo');
  assert.ok(secondGuardianLine.includes('Encarregado Teste 1'),classCode+': encarregado do segundo aluno');
  assert.equal(secondWorkplaceLabel,'Local de trabalho',classCode+': rótulo do local de trabalho independente no segundo termo');
  assert.ok(secondWorkplaceValue.includes('_____'),classCode+': linha do local de trabalho no segundo termo');
  assert.ok(secondContactsLine.startsWith('Contactos\u00A0'),classCode+': espaço entre rótulo e contacto no segundo termo');
  assert.ok(secondContactsLine.includes('923000001'),classCode+': contacto do segundo aluno');
  assert.equal((secondContactsLine.split('/').length-1),2,classCode+': dois separadores no segundo termo');
  for(const ref of ['E64:O64','P64:R64','S64:AC64','E65:AC65']) {
    assert.ok(actualMerges.has(ref),classCode+': mesclagem da identificação no segundo termo em falta '+ref);
  }
  assert.match(termosXml,new RegExp('<c[^>]*r="E'+(16+secondTermOffset)+'"[^>]*>[\\s\\S]*?<rPr>[\\s\\S]*?<b\\s*\\/>'),classCode+': valor do encarregado deve estar a negrito');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'Lobito',classCode+': naturalidade na posição própria');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'Lobito',classCode+': município na posição própria');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'Benguela',classCode+': província na posição própria');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15',classCode+': dia de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'G'+(14+secondTermOffset)),'Junho',classCode+': mês de nascimento no termo');
    assert.equal(cellValueXml(termosXml,'H'+(14+secondTermOffset)),'2008',classCode+': ano de nascimento no termo');
  } else {
    assert.equal(cellValueXml(termosXml,'Q'+(13+secondTermOffset)),'da Lobito',classCode+': naturalidade completa no termo');
    assert.equal(cellValueXml(termosXml,'V'+(13+secondTermOffset)),'do Lobito',classCode+': município completo no termo');
    assert.equal(cellValueXml(termosXml,'AA'+(13+secondTermOffset)),'de Benguela',classCode+': província completa no termo');
    assert.equal(cellValueXml(termosXml,'F'+(14+secondTermOffset)),'15/06/2008',classCode+': data de nascimento no termo');
  }
  assert.equal(cellValueXml(termosXml,'L'+(14+secondTermOffset)),'Pai Teste 1',classCode+': pai no termo');
  assert.equal(cellValueXml(termosXml,'V'+(14+secondTermOffset)),'Mãe Teste 1',classCode+': mãe no termo');
  assert.equal(cellValueXml(termosXml,'I'+(15+secondTermOffset)),'BI-1',classCode+': BI no termo');
  assert.equal(cellValueXml(termosXml,'P'+(15+secondTermOffset)),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão completo no termo');
  assert.equal(cellValueXml(termosXml,'T'+(15+secondTermOffset)),'01/02/2020',classCode+': data de emissão do BI no termo');

  const vba=await zip.file('xl/vbaProject.bin').async('uint8array');
  const original=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)));
  const originalVba=await original.file('xl/vbaProject.bin').async('uint8array');
  assert.deepEqual([...vba],[...originalVba],classCode+': VBA alterado');
  const originalMedia=Object.keys(original.files).filter(name=>name.startsWith('xl/media/') && !original.files[name].dir).sort();
  const generatedMedia=Object.keys(zip.files).filter(name=>name.startsWith('xl/media/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedMedia,originalMedia,classCode+': ficheiros de imagem do modelo foram removidos ou renomeados');
  for(const mediaName of originalMedia){
    const before=await original.file(mediaName).async('uint8array');
    const after=await zip.file(mediaName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': imagem/insígnia alterada em '+mediaName);
  }
  const originalDrawings=Object.keys(original.files).filter(name=>name.startsWith('xl/drawings/') && !original.files[name].dir).sort();
  const generatedDrawings=Object.keys(zip.files).filter(name=>name.startsWith('xl/drawings/') && !zip.files[name].dir).sort();
  assert.deepEqual(generatedDrawings,originalDrawings,classCode+': partes de desenho/posicionamento das insígnias foram removidas ou renomeadas');
  for(const drawingName of originalDrawings){
    const before=await original.file(drawingName).async('uint8array');
    const after=await zip.file(drawingName).async('uint8array');
    assert.deepEqual([...after],[...before],classCode+': posição/relação de imagem alterada em '+drawingName);
  }
  assert.equal(cellValue(inicio,'C7'),'2025/2026',classCode+': ano lectivo');
  const expectedClassMetadata = ['7','8','9'].includes(classCode)
    ? classCode+'ª' : classCode==='EJA1' ? '1º Ano EJA' : '2º Ano EJA';
  assert.equal(cellValue(inicio,'F7'),expectedClassMetadata,classCode+': metadado da classe deve respeitar o formato exigido pelo modelo sem duplicar «Classe»');
  assert.equal(cellValue(inicio,'H7'),'H',classCode+': turma');
  assert.equal(cellValue(inicio,'J7'),options.changeMetadata?'Sala Confirmada':'',classCode+': sala não corresponde à confirmação');
  assert.equal(cellValue(inicio,'L7'),options.changeMetadata?'TARDE':'MANHÃ',classCode+': turno');
  assert.equal(cellValue(inicio,'E23'),options.changeMetadata?'Director Confirmado':'',classCode+': director confirmado/antigo não foi tratado correctamente');
  if(options.changeMetadata){
    assert.equal(cellValue(inicio,'J7'),'Sala Confirmada',classCode+': sala editada na confirmação');
    assert.equal(cellValue(inicio,'L7'),'TARDE',classCode+': turno editado na confirmação');
    assert.equal(cellValue(inicio,'E11'),'Professor 2',classCode+': professor escolhido manualmente');
  }
  const selectedLanguage=options.languageOverride==='fr'?'Francês':'Inglês';
  const selectedLanguageUpper=options.languageOverride==='fr'?'LÍNGUA FRANCESA':'LÍNGUA INGLESA';
  if(['7','8','9'].includes(classCode)) assert.equal(cellValue(inicio,'C12'),selectedLanguageUpper,classCode+': rótulo da língua');
  assert.equal(cellValue(lista,'F16'),selectedLanguage,classCode+': língua confirmada da turma na Lista');
  assert.equal(cellValue(lista,'F73'),selectedLanguage,classCode+': língua uniforme na Lista');
  if(options.realDialog){
    assert.ok(modalSnapshot.includes('Confirmar língua da turma'),classCode+': janela de confirmação apresentada');
    assert.ok(modalSnapshot.includes('Inglês: '+(options.tie?29:57)),classCode+': contagem de Inglês apresentada');
    assert.ok(modalSnapshot.includes('Francês: '+(options.tie?29:1)),classCode+': contagem de Francês apresentada');
    assert.equal(modalSnapshot.includes('Empate'),!!options.tie,classCode+': estado de empate apresentado');
  }else{
    assert.equal(languageDecisions.length,1,classCode+': a língua deve ser confirmada antes da geração');
    assert.equal(languageDecisions[0].tie,!!options.tie,classCode+': detecção de empate entre línguas');
    assert.equal(languageDecisions[0].counts.en,options.tie?29:57,classCode+': contagem de Inglês na confirmação');
    assert.equal(languageDecisions[0].counts.fr,options.tie?29:1,classCode+': contagem de Francês na confirmação');
  }
  assert.equal(cellValue(lista,'G17'),'3ª',classCode+': vez');
  assert.equal(cellValue(lista,'G18'),'2ª',classCode+': repetente');
  assert.equal(cellValue(lista,'G16'),'1ª',classCode+': vez predefinida');
  assert.equal(cellValue(lista,'H17'),'Observação teste',classCode+': observação');
  assert.equal(cellValue(lista,'D16'),'21',classCode+': idade de ficheiro');
  if(['7','8'].includes(classCode)){
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento por extenso');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento');
    assert.equal(cellValue(studentData,'F6'),'Lobito',classCode+': naturalidade');
    assert.equal(cellValue(studentData,'G6'),'Lobito',classCode+': município');
    assert.equal(cellValue(studentData,'H6'),'Benguela',classCode+': província');
    assert.equal(cellValue(studentData,'I6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'J6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'K6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'L6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'M6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'N6'),'Lobito',classCode+': local de emissão');
    assert.equal(cellValue(studentData,'O6'),'F',classCode+': género');
  } else {
    assert.equal(cellValue(studentData,'C5'),'','Dados dos Alunos: dia estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'D5'),'','Dados dos Alunos: mês estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'E5'),'','Dados dos Alunos: ano estimado deve ficar em branco');
    assert.equal(cellValue(studentData,'F5'),'','Dados dos Alunos: data estimada deve ficar em branco');
    assert.equal(cellValue(studentData,'C6'),'15',classCode+': dia de nascimento auxiliar');
    assert.equal(cellValue(studentData,'D6'),'Junho',classCode+': mês de nascimento auxiliar');
    assert.equal(cellValue(studentData,'E6'),'2008',classCode+': ano de nascimento auxiliar');
    assert.ok(hasFormula(studentData,'F6'),classCode+': fórmula de data completa');
    assert.ok(cellIndex(studentData).get('F6').getElementsByTagNameNS('http://schemas.openxmlformats.org/spreadsheetml/2006/main','f')[0].textContent.includes('DATE(E6,MATCH(D6,'),classCode+': fórmula DATE/MATCH esperada');
    assert.equal(cellValue(studentData,'G6'),(['7','8'].includes(classCode)?'Lobito':'da Lobito'),classCode+': naturalidade');
    assert.equal(cellValue(studentData,'H6'),(['7','8'].includes(classCode)?'Lobito':'do Lobito'),classCode+': município');
    assert.equal(cellValue(studentData,'I6'),(['7','8'].includes(classCode)?'Benguela':'de Benguela'),classCode+': província');
    assert.equal(cellValue(studentData,'J6'),'Pai Teste 1',classCode+': pai');
    assert.equal(cellValue(studentData,'K6'),'Mãe Teste 1',classCode+': mãe');
    assert.equal(cellValue(studentData,'L6'),'PROC-'+classCode+'-2',classCode+': processo');
    assert.equal(cellValue(studentData,'M6'),'BI-1',classCode+': BI');
    assert.equal(cellValue(studentData,'N6'),'01/02/2020',classCode+': data de emissão do BI');
    assert.equal(cellValue(studentData,'O6'),(['7','8'].includes(classCode)?'Lobito':'de Lobito'),classCode+': local de emissão');
    assert.equal(cellValue(studentData,'P6'),'F',classCode+': género');
    assert.ok(hasFormula(studentData,'F5'),classCode+': fórmula de data de nascimento em F5');
    assert.ok(hasFormula(studentData,'F64'),classCode+': fórmula de data de nascimento em F64');
  }
  const langStart=map.miniGrades.subjectBlockRows[1];
  const langCol=map.miniGrades.quarter1.mac;
  assert.equal(cellValue(mini,langCol+(langStart+57)),'18',classCode+': notas da língua própria do aluno minoritário');
  // Professores são facultativos: a sua ausência ou atribuição parcial nunca bloqueia
  // a validação da geração. O foco obrigatório deste teste são os dados dos alunos.
  assert.equal(audit.alunosOutraLingua,options.tie?29:1,classCode+': contagem de alunos de outra língua');
  assert.equal(audit.identificacaoTermos,58,classCode+': alunos com identificação escrita nos termos');
  assert.equal(audit.encarregadosTermos,57,classCode+': encarregados escritos nos termos');
  assert.equal(audit.contactosTermos,57,classCode+': contactos escritos nos termos');
  const historicClassesByModel = { '7': [], '8': ['7'], '9': ['7','8'], EJA1: [], EJA2: ['EJA1'] };
  const expectedClasses = historicClassesByModel[classCode];
  const expectedHistory = expectedClasses.length * 58;
  const expectedHistoricGrades = expectedHistory * disciplines.length * 4;
  assert.equal(audit.historicoAlunos,expectedHistory,classCode+': contagem de matrículas históricas escritas');
  assert.equal(audit.historicoRegistos,expectedHistoricGrades,classCode+': contagem de notas históricas escritas');

  // Auditar todas as matrículas históricas e as 48 notas por matrícula.
  const historicalBlocks = {
    '7': {title:'7ª Classe',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'},
    '8': {title:'8ª Classe',startCol:'N',groupCol:'Q',orderCol:'S',periodCol:'N',yearCol:'Q',dataCols:['N','O','P','Q'],resultCol:'N',directorCol:'N'},
    EJA1: {title:'1º Ano',startCol:'F',groupCol:'I',orderCol:'K',periodCol:'F',yearCol:'I',dataCols:['F','G','H','I'],resultCol:'F',directorCol:'F'}
  };
  for(let studentIndex=0;studentIndex<58;studentIndex++){
    const offset=studentIndex*48;
    for(let classIndex=0;classIndex<expectedClasses.length;classIndex++){
      const historicalClass=expectedClasses[classIndex];
      const block=historicalBlocks[historicalClass];
      const headerRow=18+offset;
      const dataRow=21+offset;
      const expectedOrder=String(10+classIndex);
      assert.equal(cellValueXml(termosXml,block.startCol+headerRow),block.title,classCode+': classe histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.groupCol+headerRow),'Turma: G',classCode+': turma histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.orderCol+headerRow),'Nº '+expectedOrder,classCode+': ordem histórica '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.periodCol+(19+offset)),'Período: Manhã',classCode+': período histórico '+historicalClass+' do aluno '+(studentIndex+1));
      assert.equal(cellValueXml(termosXml,block.yearCol+(19+offset)),'Ano Lectivo 2024/2025',classCode+': ano histórico '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedStatus = historicalClass==='8' || classCode==='EJA2' ? 'NÃO TRANSITA' : 'TRANSITA';
      assert.equal(cellValueXml(termosXml,block.resultCol+(34+offset)),expectedStatus,classCode+': situação histórica '+historicalClass+' do aluno '+(studentIndex+1));
      const expectedDirector = historicalClass==='EJA1' ? 'Director Histórico EJA1' : 'Director Histórico '+historicalClass;
      assert.equal(cellValueXml(termosXml,block.directorCol+(35+offset)),expectedDirector,classCode+': director histórico '+historicalClass+' do aluno '+(studentIndex+1));
      for(let disciplineIndex=0;disciplineIndex<disciplines.length;disciplineIndex++){
        const row=dataRow+disciplineIndex;
        const grades=block.dataCols.map(col=>cellValueXml(termosXml,col+row));
        assert.deepEqual(grades,['10','11','12','11'],classCode+': notas históricas '+historicalClass+'/'+disciplines[disciplineIndex]+' do aluno '+(studentIndex+1));
      }
    }
  }
  const currentTermFormulaCell = ({'7':'F21','8':'N21','9':'V21',EJA1:'F21',EJA2:'N21'})[classCode];
  assert.ok(hasFormulaXml(termosXml,currentTermFormulaCell),classCode+': fórmula do termo da classe actual foi preservada');
  console.log('PASS '+classCode+': 58 alunos; língua minoritária; histórico dos anos anteriores; metadados; lista; VBA byte a byte.');
  dom.window.close();
  mark('MODELO APROVADO');
}
// Diagnóstico de origem: comparar as mesclagens dos cinco modelos-base
// com o exemplar antes de iniciar a geração (não altera os XLSM).
const exemplarPath=path.join(root,'docs/modelos-exame/9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm');
const exemplarZip=await JSZip.loadAsync(fs.readFileSync(exemplarPath),{checkCRC32:true});
const exemplarTermsXml=await sheetXml(exemplarZip,'Termos de Frequência');
const exemplarMergeList=Array.from(exemplarTermsXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]);
const exemplarMergeSet=new Set(exemplarMergeList);
console.log('[XLSM] exemplar de referência: '+exemplarMergeSet.size+' mesclagens');
for(const [code,,template] of specs){
  const sourceZip=await JSZip.loadAsync(fs.readFileSync(path.join(root,template)),{checkCRC32:true});
  const sourceXml=await sheetXml(sourceZip,'Termos de Frequência');
  const sourceMerges=new Set(Array.from(sourceXml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g),m=>m[1]));
  const missing=[...exemplarMergeSet].filter(ref=>!sourceMerges.has(ref));
  const extra=[...sourceMerges].filter(ref=>!exemplarMergeSet.has(ref));
  console.log('[XLSM '+code+'] auditoria modelo-base '+JSON.stringify({
    template,mergeCount:sourceMerges.size,missingCount:missing.length,extraCount:extra.length,missing,extra
  }));
}

for(const [code,map,template] of specs) {
  console.log(`\\n========== MODELO ${code} / ${template} ==========`);
  await generate(code,map,template,code==='7'?{realDialog:true,dialogChoice:'Gerar e descarregar',changeMetadata:true}:{});
}
console.log('\\n========== TESTE DE EMPATE ENTRE LÍNGUAS ==========');
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{tie:true,languageOverride:'fr',realDialog:true,dialogChoice:'Gerar e descarregar'});
await generate('7','7a-transicao.json','modelos/pauta-7.xlsm',{cancelLanguage:true,realDialog:true,dialogChoice:'Cancelar'});
console.log('PASS Confirmação de língua: predominância confirmada, empate resolvido por escolha explícita e cancelamento sem gerar ficheiro.');
console.log('PASS Integração XLSM: 5 modelos executados + cenário de empate; 290 registos base; VBA preservado.');