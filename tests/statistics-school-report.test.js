import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import JSZip from 'jszip';

const source=fs.readFileSync(new URL('../js/statistics-school-report.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../supabase/migrations/20261216200538_estatisticas_escolares.sql',import.meta.url),'utf8');
const appSource=fs.readFileSync(new URL('../js/app.js',import.meta.url),'utf8');
const modelSource=fs.readFileSync(new URL('../js/statistics-model-78.js',import.meta.url),'utf8');
const year='2025/2026';
const disciplines=['Português','Matemática','Biologia'];

function makeStudents(){
 return [
  {id:'s7m',classe:'7',turma:'A',sexo:'M',periodo:'Manhã',tipoSala:'Sala normal',formacao:'Regular',curso:'Ciências'},
  {id:'s7f',classe:'7',turma:'A',sexo:'F',_desistidoTri:2},
  {id:'s7f2',classe:'7',turma:'A',sexo:'F'},
  {id:'s7b',classe:'7',turma:'B',sexo:'M',periodo:'Manhã'},
  {id:'s9m',classe:'9',turma:'B',sexo:'M',periodo:'Manhã',obs:'TRANSFERIDA'},
  {id:'eja1f',classe:'EJA1',turma:'C',sexo:'F',periodo:'Noite'}
 ];
}
function makeNotes(){
 const notes=[];
 function add(id,disc,tri,mark){
  let note=notes.find(n=>n.alunoId===id&&n.disciplina===disc);
  if(!note){note={id:id+'__'+disc+'__'+year.replace('/','_'),alunoId:id,disciplina:disc,anoLectivo:year};notes.push(note);}
  note['mt'+tri]=mark;
 }
 disciplines.forEach(d=>{
  add('s7m',d,1,12);add('s7m',d,2,13);add('s7m',d,3,14);
  add('s7f',d,1,d==='Matemática'?8:12);
  add('s7f2',d,1,12);
  add('s9m',d,1,null);
 });
 ['Português','Matemática'].forEach(d=>{add('eja1f',d,1,11);add('eja1f',d,2,12);add('eja1f',d,3,13);});
 const fallback=notes.find(n=>n.alunoId==='s7m'&&n.disciplina==='Biologia');
 fallback.mt1=null;fallback.mac1=10;fallback.npt1=14;
 add('eja1f','Ed. Física',1,0);
 return notes;
}
function createHarness(){
 const students=makeStudents(),notes=makeNotes();
 const templateBytes=fs.readFileSync(new URL('../modelo/Colégio Nº4016 BLA -Raúl David -  Matrícula e Aproveitamento - 2025-2026 .xlsm',import.meta.url));
 const persisted={rows:[],upsertOptions:null};
 const output={blob:null,filename:null,clicked:false,templateUrl:null};
 const document={readyState:'loading',addEventListener(){},getElementById(){return null},createElement(){return {style:{},click(){output.clicked=true;},remove(){},set download(v){output.filename=v;},set href(v){}}},body:{appendChild(){}},head:{appendChild(){}}};
 const context={console:{log(){},warn(){},error(){}},document,URL:{createObjectURL(blob){output.blob=blob;return 'blob:statistics';},revokeObjectURL(){}},setTimeout:fn=>fn(),Date,Map,Set,Promise,Number,String,Array,Object,Math,JSON,RegExp,Blob,JSZip,fetch:async url=>{output.templateUrl=url;return {ok:true,arrayBuffer:async()=>templateBytes.buffer.slice(templateBytes.byteOffset,templateBytes.byteOffset+templateBytes.byteLength)};},S:{ano:year},currentUser:{id:'admin-1'},dbByIdx:async(store,index,value)=>store==='alunos'?students:notes.filter(n=>n.alunoId===value),getAllAlunosAno:async()=>students,getAllNotasAno:async()=>notes,_buildNotasMap:arr=>new Map(arr.map(n=>[n.id,n])),_sgeDiscsPautaTrimestral:a=>a.classe==='EJA1'||a.classe==='EJA2'?disciplines.filter(d=>d!=='Ed. Física'):disciplines,_sgeDiscsResultado:a=>a.classe==='EJA1'?['Português','Matemática']:disciplines,getN_map:(map,id,disc,yr)=>map.get(id+'__'+disc+'__'+String(yr).replace('/','_'))||{},calcMT:(mac,npt)=>Math.round(((Number(mac)||0)+(Number(npt)||0))/2),calcMFD:(a,b,c)=>{const vals=[a,b,c].filter(v=>v!==null&&v!==undefined&&v!=='').map(Number);return vals.length?Math.round(vals.reduce((x,y)=>x+y,0)/3):null;},calcSit:(a,m,y)=>{const dd=a.classe==='EJA1'?['Português','Matemática']:disciplines;return dd.some(d=>{const n=context.getN_map(m,a.id,d,y),v=context.calcMFD(n.mt1,n.mt2,n.mt3);return v===null||v<10;})?'Não Transita':'Transita';},_SB:{_clientWrite:{from(table){assert.equal(table,'estatisticas_escolares');return {upsert:async(row,opts)=>{persisted.rows.push(row);persisted.upsertOptions=opts;return {error:null};}};}}},toast(){}};
 context._sgeClassificarAlunoPautaTrimestral=(a,map,tri,yr,dd)=>{
  if(a&&a._desistidoTri)return 'dropout';
  let negatives=0,portuguese=false,mathematics=false;
  (dd||context._sgeDiscsPautaTrimestral(a)).forEach(d=>{
   const n=context.getN_map(map,a.id,d,yr),raw=n['mt'+tri],value=raw===null||raw===undefined||raw===''?null:Number(raw);
   if(value!==null&&Number.isFinite(value)&&value>=10)return;
   negatives++;
   if(d==='Português'||d==='Língua Portuguesa')portuguese=true;
   if(d==='Matemática')mathematics=true;
  });
  return negatives>=3||(portuguese&&mathematics)?'failed':'approved';
 };
 context.window=context;vm.runInNewContext(source,context,{filename:'statistics-school-report.js'});
 return {api:context.SGEStatistics,context,persisted,output,students,notes,templateBytes};
}
function exportedCell(xml,address){
 const cells=[...xml.matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi)];
 return cells.find(match=>new RegExp('\\br=["\\x27]'+address+'["\\x27]').test(match[0]))?.[0]||'';
}
function formulaOf(xml,address){
 const cell=exportedCell(xml,address);
 return cell.match(/<f\b[^>]*>([\s\S]*?)<\/f>/i)?.[1]||'';
}

function resolveTestSheetPath(workbookXml,relationshipsXml,name){
 const attr=(tag,key)=>tag.match(new RegExp('(?:^|\\s)'+key+'=["\\x27]([^"\\x27]*)["\\x27]','i'))?.[1]||'';
 const sheet=[...workbookXml.matchAll(/<sheet\b[^>]*\/?>/gi)].map(m=>m[0]).find(x=>attr(x,'name')===name);
 assert.ok(sheet,'Folha '+name+' presente');
 const id=attr(sheet,'r:id');
 const rel=[...relationshipsXml.matchAll(/<Relationship\b[^>]*\/?>/gi)].map(m=>m[0]).find(x=>attr(x,'Id')===id);
 assert.ok(rel,'Relação da folha '+name+' presente');
 const target=attr(rel,'Target');
 return target.startsWith('/')?target.slice(1):'xl/'+target;
}

test('classifica dois negativos não nucleares, três negativos e Português+Matemática',()=>{
 const h=createHarness(),a={id:'case',classe:'7',turma:'A',sexo:'M'};
 const cases=[
  {marks:[12,8,8],expected:'approved'},
  {marks:[8,8,8],expected:'failed'},
  {marks:[8,8,12],expected:'failed'}
 ];
 for(const item of cases){
  const notes=disciplines.map((d,i)=>({id:'case__'+d+'__2025_2026',alunoId:'case',disciplina:d,anoLectivo:year,mt1:item.marks[i]}));
  const result=h.api.classifyStudent(a,1,notes,year);
  assert.equal(result,item.expected);
 }
});

test('a pauta da classe de exame também usa exclusivamente a MT do trimestre',()=>{
 const h=createHarness(),a={id:'exam-mac',classe:'9',turma:'A',sexo:'M'};
 const notes=disciplines.map(d=>({id:'exam-mac__'+d+'__2025_2026',alunoId:'exam-mac',disciplina:d,anoLectivo:year,mt1:null,mt2:null,mt3:null,mac1:12,npt1:12,mac2:12,npt2:12,mac3:12,npt3:12}));
 assert.equal(h.api.classifyStudent(a,3,notes,year),'failed');
});

test('a pauta trimestral ignora MAC/NPT quando MT está vazio',()=>{
 const h=createHarness(),a={id:'mac',classe:'7',turma:'A',sexo:'M'};
 h.context._sgeDiscsPautaTrimestral=()=>['Biologia','Física','Química'];
 const notes=['Biologia','Física','Química'].map(d=>({id:'mac__'+d+'__2025_2026',alunoId:'mac',disciplina:d,anoLectivo:year,mt1:null,mac1:12,npt1:12}));
 assert.equal(h.api.classifyStudent(a,1,notes,year),'failed');
});

test('a falta de notas não substitui a marcação oficial de desistência da pauta',()=>{
 const h=createHarness();
 const eja1={id:'eja1-empty',classe:'EJA1',turma:'A',sexo:'F'};
 const eja1OneMissing=[
  {id:'eja1-one__Português__2025_2026',alunoId:'eja1-one',disciplina:'Português',anoLectivo:year,mt1:12}
 ];
 assert.equal(h.api.classifyStudent(eja1,1,[],year),'failed');
 assert.equal(h.api.classifyStudent({id:'eja1-one',classe:'EJA1',turma:'A',sexo:'F'},1,eja1OneMissing,year),'approved');
 assert.equal(h.api.classifyStudent({id:'eja2-empty',classe:'EJA2',turma:'A',sexo:'F'},1,[],year),'failed');
 assert.match(appSource,/function _sgeClassificarAlunoPautaTrimestral/);
});

test('a estatística respeita exactamente a marcação de desistência da pauta trimestral',()=>{
 const h=createHarness(),a={id:'marked',classe:'7',turma:'A',sexo:'F',_desistidoTri:2};
 const notes=disciplines.map(d=>({id:'marked__'+d+'__2025_2026',alunoId:'marked',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12}));
 const map=h.context._buildNotasMap(notes);
 assert.equal(h.api.classifyStudent(a,1,map,year),'dropout');
 assert.equal(h.api.classifyStudent(a,2,map,year),'dropout');
 assert.equal(h.api.classifyStudent(a,3,map,year),'dropout');
});

test('transferência e falecimento só afectam o período final quando não há trimestre de saída',()=>{
 const h=createHarness(),notes=makeNotes(),map=h.context._buildNotasMap(notes);
 const transferred={id:'s7m',classe:'7',turma:'A',sexo:'M',obs:'Transferida'};
 const deceased={id:'s7m',classe:'7',turma:'A',sexo:'M',obs:'Falecido'};
 assert.equal(h.api.classifyStudent(transferred,1,map,year),'approved');
 assert.equal(h.api.classifyStudent(transferred,3,map,year),'transferred');
 assert.equal(h.api.classifyStudent(deceased,1,map,year),'approved');
 assert.equal(h.api.classifyStudent(deceased,3,map,year),'deceased');
});

test('a classificação da 9.ª Classe segue a pauta do trimestre e não a situação anual',()=>{
 const h=createHarness(),a={id:'exam',classe:'9',turma:'A',sexo:'M',official:'Recurso'};
 h.context.calcSit=()=>a.official;
 const notes=disciplines.map(d=>({id:'exam__'+d+'__2025_2026',alunoId:'exam',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12}));
 assert.equal(h.api.classifyStudent(a,3,notes,year),'approved');
});

test('agrega todas as classes mesmo quando _estDataAtual contém apenas uma turma',async()=>{
 const h=createHarness();
 h.context._estDataAtual={ano:year,classe:'7',turma:'A',alunos:[h.students[0]],notas:h.notes.slice(0,3)};
 const result=await h.api.computeAll();
 assert.equal(result.studentCount,6);
 assert.equal(result.groups.length,4);
 assert.ok(result.groups.some(g=>g.classCode==='9'&&g.turma==='B'));
 assert.ok(result.groups.some(g=>g.classCode==='EJA1'&&g.turma==='C'));
});

test('a situação anual de recurso não altera a classificação da pauta trimestral',async()=>{
 const h=createHarness();
 const resource={id:'s9r',classe:'9',turma:'C',sexo:'M',periodo:'Manhã'};
 h.students.push(resource);
 h.notes.push(...disciplines.map(d=>({id:'s9r__'+d+'__2025_2026',alunoId:'s9r',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12})));
 h.context.calcSit=a=>a.id==='s9r'?'Recurso':'Transita';
 const result=await h.api.computeAll();
 const group=result.groups.find(g=>g.classCode==='9'&&g.turma==='C');
 assert.equal(group.statistics[2].counts.review.M,0);
 assert.equal(group.statistics[2].counts.approved.M,1);
 assert.equal(group.statistics[2].failed?.M||0,0);
 assert.equal(group.statistics[2].evaluated.M,1);
 assert.equal(group.statistics[2].enrolled.M,1);
 await h.api.save();
 const savedGroup=h.persisted.rows[0].dados.find(g=>g.classe==='9'&&g.turma==='C');
 assert.equal(savedGroup.trimestres[2].em_recurso.MF,0);
 assert.equal(savedGroup.trimestres[2].aprovados.MF,1);
 await h.api.exportExcel();
 const zip=await JSZip.loadAsync(await h.output.blob.arrayBuffer());
 const workbook=await zip.file('xl/workbook.xml').async('string'),rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 const dataXml=await zip.file(resolveTestSheetPath(workbook,rels,'Dados')).async('string');
 assert.match(exportedCell(dataXml,'AN7'),/<v>1<\/v>/,'A pauta do trimestre envia o aprovado para C/APROV.');
 assert.match(exportedCell(dataXml,'AP7'),/<v>0<\/v>/,'A situação anual de recurso não é importada para S/APROV.');
});

test('contabiliza sexo desconhecido no MF sem o converter em Masculino',async()=>{
 const h=createHarness();
 const unknown={id:'unknown',classe:'7',turma:'C',sexo:'',discs:disciplines};
 h.students.push(unknown);
 h.notes.push(...disciplines.map(d=>({id:'unknown__'+d+'__2025_2026',alunoId:'unknown',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12})));
 const result=await h.api.computeAll(),group=result.groups.find(g=>g.classCode==='7'&&g.turma==='C');
 assert.equal(group.statistics[0].counts.approved.U,1);
 assert.equal(group.statistics[0].counts.approved.M,0);
});

test('recalcula e exporta os seis indicadores do I Trimestre para a 7.ª, 8.ª e 9.ª Classes após actualização local',async()=>{
 const h=createHarness();
 await h.api.computeAll();
 for(const cls of ['7','8','9']){
  const records=[
   {id:'fresh-'+cls+'-approved',sexo:'M'},
   {id:'fresh-'+cls+'-failed',sexo:'F'},
   {id:'fresh-'+cls+'-dropout',sexo:'M',_desistidoTri:1},
   {id:'fresh-'+cls+'-deceased',sexo:'F',_falecidoTri:1,obs:'Falecido'}
  ];
  records.forEach(a=>h.students.push({...a,classe:cls,turma:'Z',periodo:'Manhã'}));
  disciplines.forEach(d=>{
   h.notes.push({id:'fresh-'+cls+'-approved__'+d+'__2025_2026',alunoId:'fresh-'+cls+'-approved',disciplina:d,anoLectivo:year,mt1:12,mt2:13,mt3:14});
   h.notes.push({id:'fresh-'+cls+'-failed__'+d+'__2025_2026',alunoId:'fresh-'+cls+'-failed',disciplina:d,anoLectivo:year,mt1:8,mt2:8,mt3:8});
  });
 }
 const refreshed=await h.api.computeAll();
 for(const cls of ['7','8','9']){
  const group=refreshed.groups.find(g=>g.classCode===cls&&g.turma==='Z');
  assert.ok(group,'A turma de teste da '+cls+'.ª Classe deve ser incluída.');
  const first=group.statistics[0];
  assert.equal(first.enrolled.M+first.enrolled.F,4,'Matriculados da '+cls+'.ª Classe actualizados.');
  assert.equal(first.evaluated.M+first.evaluated.F,2,'Avaliados da '+cls+'.ª Classe actualizados.');
  assert.equal(first.counts.approved.M,1);
  assert.equal(first.counts.failed.F,1);
  assert.equal(first.counts.dropout.M,1);
  assert.equal(first.counts.deceased.F,1);
 }
 await h.api.exportExcel();
 const zip=await JSZip.loadAsync(await h.output.blob.arrayBuffer());
 const workbook=await zip.file('xl/workbook.xml').async('string'),rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 const dataXml=await zip.file(resolveTestSheetPath(workbook,rels,'Dados')).async('string');
 for(const row of [6,7,9]){
  assert.match(exportedCell(dataXml,'H'+row),/<v>1<\/v>/,'C/APROV. MF deve ser exportado.');
  assert.match(exportedCell(dataXml,'J'+row),/<v>1<\/v>/,'S/APROV. MF deve ser exportado.');
  assert.match(exportedCell(dataXml,'L'+row),/<v>1<\/v>/,'DESISTIDOS MF deve ser exportado.');
  assert.match(exportedCell(dataXml,'N'+row),/<v>1<\/v>/,'FALECIDOS MF deve ser exportado.');
 }
});


test('guarda somente agregados por ano lectivo no Supabase',async()=>{
 const h=createHarness();
 const sourceMap=h.context._buildNotasMap(h.notes);
 assert.equal(h.api.classifyStudent(h.students.find(a=>a.id==='s7m'),3,sourceMap,year),'approved');
 assert.equal(h.api.classifyStudent(h.students.find(a=>a.id==='s7f'),3,sourceMap,year),'dropout');
 assert.equal(h.api.classifyStudent(h.students.find(a=>a.id==='s7f2'),3,sourceMap,year),'failed');
 const beforeSave=await h.api.computeAll();
 const sourceGroup=beforeSave.groups.find(g=>g.classCode==='7'&&g.turma==='A');
 assert.equal(sourceGroup.students.length,3);
 assert.deepEqual(JSON.parse(JSON.stringify(sourceGroup.statistics[2].enrolled)),{M:1,F:2,U:0});
 const saved=await h.api.save();
 assert.equal(saved.ok,true);
 assert.equal(h.persisted.rows.length,1);
 const row=h.persisted.rows[0];
 assert.equal(row.ano_lectivo,year);
 assert.equal(row.gerado_por,'admin-1');
 assert.equal(row.dados.length,4);
 const groupA=row.dados.find(x=>x.classe==='7'&&x.turma==='A');
 assert.deepEqual(JSON.parse(JSON.stringify(groupA.matriculados)),{MF:3,F:2});
 assert.deepEqual(JSON.parse(JSON.stringify(groupA.trimestres[0].aprovados)),{MF:2,F:1});
 assert.ok(!JSON.stringify(row.dados).includes('s7m'));
 assert.equal(h.persisted.upsertOptions.onConflict,'ano_lectivo');
});

test('atribui salas conforme classe e letra da turma, sem depender do campo tipoSala',async()=>{
 const h=createHarness();
 h.students.push(
  {id:'room-7r',classe:'7',turma:'R',sexo:'M',periodo:'Manhã'},
  {id:'room-8j',classe:'8',turma:'J',sexo:'F',periodo:'Tarde'},
  {id:'room-9h',classe:'9',turma:'H',sexo:'M',periodo:'Tarde'},
  {id:'room-eja1f',classe:'EJA1',turma:'F',sexo:'F',periodo:'Noite'},
  {id:'room-eja2f',classe:'EJA2',turma:'F',sexo:'F',periodo:'Noite'}
 );
 await h.api.exportExcel();
 const zip=await JSZip.loadAsync(await h.output.blob.arrayBuffer());
 const workbook=await zip.file('xl/workbook.xml').async('string');
 const rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 const dataXml=await zip.file(resolveTestSheetPath(workbook,rels,'Dados')).async('string');
 const findRow=(cls,turma)=>{
  for(let row=4;row<=229;row++){
   const classCell=exportedCell(dataXml,'B'+row);
   const turmaCell=exportedCell(dataXml,'C'+row);
   if(classCell.includes('>'+cls+'<')&&turmaCell.includes('>'+turma+'<'))return row;
  }
  assert.fail('Turma '+cls+' '+turma+' não encontrada no XLSM exportado.');
 };
 const cases=[
  ['7ª Classe','A','Sala 1'],
  ['7ª Classe','R','Sala 18'],
  ['8ª Classe','J','Sala 10'],
  ['9ª Classe','H','Sala 18'],
  ['1º Ano','F','Sala 6'],
  ['2º Ano','F','Sala 12']
 ];
 for(const [cls,turma,room] of cases){
  const row=findRow(cls,turma);
  assert.match(exportedCell(dataXml,'E'+row),new RegExp('<t xml:space="preserve">'+room+'</t>'));
 }
});
test('preenche o pacote XLSM original sem reconstruir o livro e preserva VBA, fórmulas e folhas',async()=>{
 const h=createHarness();await h.api.exportExcel();
 assert.ok(h.output.blob);assert.equal(h.output.clicked,true);
 assert.equal(h.output.filename,'matricula_aproveitamento_2025_2026.xlsm');
 assert.match(h.output.templateUrl,/modelo\/Col%C3%A9gio/);
 const outputZip=await JSZip.loadAsync(await h.output.blob.arrayBuffer());
 const originalZip=await JSZip.loadAsync(h.templateBytes);
 const workbook=await outputZip.file('xl/workbook.xml').async('string');
 const rels=await outputZip.file('xl/_rels/workbook.xml.rels').async('string');
 const originalWorkbook=await originalZip.file('xl/workbook.xml').async('string');
 const originalRels=await originalZip.file('xl/_rels/workbook.xml.rels').async('string');
 const dataPath=resolveTestSheetPath(workbook,rels,'Dados'),sourcePath=resolveTestSheetPath(workbook,rels,'Fonte');
 const originalDataPath=resolveTestSheetPath(originalWorkbook,originalRels,'Dados');
 const dataXml=await outputZip.file(dataPath).async('string');
 const originalDataXml=await originalZip.file(originalDataPath).async('string');
 const sourceXml=await outputZip.file(sourcePath).async('string');
 assert.match(exportedCell(dataXml,'B4'),/<t xml:space="preserve">7ª Classe<\/t>/);
 assert.match(exportedCell(dataXml,'C4'),/<t xml:space="preserve">A<\/t>/);
 assert.match(exportedCell(dataXml,'D4'),/<t xml:space="preserve">Diurno<\/t>/);
 assert.match(exportedCell(dataXml,'E4'),/<t xml:space="preserve">Sala 1<\/t>/);
 assert.match(exportedCell(dataXml,'F4'),/<t xml:space="preserve">Regular<\/t>/);
 assert.match(exportedCell(dataXml,'G4'),/<t xml:space="preserve">Ciências<\/t>/);
 assert.match(exportedCell(dataXml,'A4'),/<f>IF\(B4="","",ROW\(A4\)-3\)<\/f>/,'A numeração automática da coluna A deve permanecer intacta.');
 assert.match(exportedCell(dataXml,'D7'),/<t xml:space="preserve">Nocturno<\/t>/);
 assert.match(exportedCell(dataXml,'H4'),/<v>2<\/v>/,'C/APROV. segue a classificação da pauta, sem usar MAC/NPT como substituto de MT.');
 assert.match(exportedCell(dataXml,'I4'),/<v>1<\/v>/);
 assert.match(exportedCell(dataXml,'X4'),/<v>1<\/v>/,'A célula em falta do II Trimestre deve ser criada.');
 assert.match(exportedCell(dataXml,'B7'),/<t xml:space="preserve">1º Ano<\/t>/,'A célula em falta numa linha existente deve ser criada.');
 assert.match(exportedCell(dataXml,'X4'),/s="161"/,'A célula inserida deve herdar o estilo da coluna do modelo.');
 assert.match(exportedCell(dataXml,'B7'),/s="167"/,'A célula inserida deve herdar o estilo da coluna do modelo.');
 assert.doesNotMatch(exportedCell(dataXml,'B8'),/<t>|<v>/);
 const formulaSignature=xml=>[...xml.matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi)].map(m=>{const formula=m[0].match(/<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>)/i);return formula?{ref:m[0].match(/\br=["\x27]([^"\x27]+)["\x27]/)?.[1],formula:formula[0]}:null;}).filter(Boolean);
 assert.deepEqual(formulaSignature(dataXml),formulaSignature(originalDataXml),'As fórmulas da folha Dados devem permanecer inalteradas.');
 assert.match(sourceXml,/<t xml:space="preserve">2025\/2026<\/t>/);
 assert.deepEqual(Array.from(await outputZip.file('xl/vbaProject.bin').async('uint8array')),Array.from(await originalZip.file('xl/vbaProject.bin').async('uint8array')));
 const calcPr=workbook.match(/<calcPr\b[^>]*(?:\/>|>[\s\S]*?<\/calcPr>)/i)?.[0]||'';
 assert.match(calcPr,/calcMode="auto"/i);
 assert.match(calcPr,/fullCalcOnLoad="1"/i);
 assert.match(calcPr,/forceFullCalc="1"/i,'O Excel deve recalcular as fórmulas ao abrir o ficheiro preenchido.');
 const withoutCalc=xml=>xml.replace(/<calcPr\b[^>]*(?:\/>|>[\s\S]*?<\/calcPr>)/gi,'');
 assert.equal(withoutCalc(workbook),withoutCalc(originalWorkbook),'O restante XML do livro deve permanecer igual ao modelo original.');
 assert.equal(rels,originalRels);
 const otherPath=resolveTestSheetPath(workbook,rels,'I Trimestre');
 const originalOtherPath=resolveTestSheetPath(originalWorkbook,originalRels,'I Trimestre');
 const outputFirst=await outputZip.file(otherPath).async('string');
 const originalFirst=await originalZip.file(originalOtherPath).async('string');
 assert.equal(formulaOf(outputFirst,'I30'),formulaOf(originalFirst,'I30'),'A fórmula original da 7.ª Classe diurna deve permanecer intacta.');
 assert.equal(formulaOf(outputFirst,'I34'),formulaOf(originalFirst,'I34'),'A fórmula original da 7.ª Classe nocturna deve permanecer intacta.');
 assert.equal(formulaOf(outputFirst,'Y30'),formulaOf(originalFirst,'Y30'),'A fórmula original da contagem de turmas deve permanecer intacta.');

 assert.equal(formulaOf(outputFirst,'I13'),formulaOf(originalFirst,'I13'),'As fórmulas gerais do modelo são preservadas.');
 const originalSecond=await originalZip.file(resolveTestSheetPath(originalWorkbook,originalRels,'II Trimestre')).async('string');
 const outputSecond=await outputZip.file(resolveTestSheetPath(workbook,rels,'II Trimestre')).async('string');
 assert.equal(formulaOf(outputSecond,'I30'),formulaOf(originalSecond,'I30'),'As fórmulas do II Trimestre devem permanecer intactas.');
 const originalThird=await originalZip.file(resolveTestSheetPath(originalWorkbook,originalRels,'III Trimestre')).async('string');
 const outputThird=await outputZip.file(resolveTestSheetPath(workbook,rels,'III Trimestre')).async('string');
 assert.equal(formulaOf(outputThird,'I30'),formulaOf(originalThird,'I30'),'As fórmulas do III Trimestre devem permanecer intactas.');
 assert.equal(formulaOf(outputThird,'I13'),formulaOf(originalThird,'I13'),'As fórmulas de outras classes mantêm-se intactas.');
 const sheetXmls=[];
 for(const name of ['I Trimestre','II Trimestre','III Trimestre','Copiar','Análise']){
  const xml=await outputZip.file(resolveTestSheetPath(workbook,rels,name)).async('string');
  const numericConstants=[...xml.matchAll(/<c\b[^>]*\br=["\x27]([^"\x27]+)["\x27][^>]*>([\s\S]*?)<\/c>/gi)]
   .filter(match=>!/<f\b/i.test(match[2])&&/<v>\s*-?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?\s*<\/v>/i.test(match[2]));
  assert.equal(numericConstants.length,0,name+' não pode conservar números fixos do modelo.');
  sheetXmls.push(xml);
 }
 for(const xml of [dataXml,...sheetXmls,sourceXml]){
  const staleFormulaValues=[...xml.matchAll(/<c\b[^>]*>([\s\S]*?)<\/c>/gi)]
   .filter(match=>/<f\b/i.test(match[1])&&/<v>\s*[^<\s][\s\S]*?<\/v>/i.test(match[1]));
  assert.equal(staleFormulaValues.length,0,'Nenhuma fórmula pode conservar resultados em cache do modelo.');
 }
 assert.equal(exportedCell(sheetXmls[0],'Q30').includes('<v>'),false,'Transferências de entrada sem origem oficial não podem conservar números antigos.');
 assert.equal(exportedCell(sheetXmls[0],'AB30').includes('<v>'),false,'Contagens de professores sem origem oficial não podem conservar números antigos.');
 assert.equal(exportedCell(sheetXmls[3],'TF7').includes('<v>'),false,'A folha Copiar não pode conservar zeros fixos do modelo.');
 assert.doesNotMatch(source,/XLSX\.write|XLSX\.read/);
});
test('recusa exportar uma turma com turnos incompatíveis',async()=>{
 const h=createHarness();
 h.students.find(a=>a.id==='s7f').periodo='Noite';
 let error=null;try{await h.api.exportExcel();}catch(e){error=e;}
 assert.ok(error);
 assert.match(error.message,/turnos Diurno e Nocturno/);
});

test('recusa classes que não existem no modelo oficial',async()=>{
 const h=createHarness();
 h.students.push({id:'unsupported',classe:'6',turma:'A',sexo:'M',periodo:'Manhã'});
 let error=null;try{await h.api.exportExcel();}catch(e){error=e;}
 assert.ok(error);
 assert.match(error.message,/não existe no modelo XLSM oficial/);
});

test('o relatório geral agrega todas as classes e não depende da turma seleccionada',()=>{
 assert.match(source,/const data=await computeAll()/);
 assert.match(source,/data\.groups\.flatMap\(g=>g\.students\)/);
 assert.match(source,/ESTATÍSTICA GERAL DA ESCOLA/i);
 assert.doesNotMatch(source.slice(source.indexOf('async function render(){'),source.indexOf('function excelCell')),/computeSelected\(/);
});

test('MF representa o total e F mantém apenas o feminino no modelo complementar',()=>{
 assert.match(modelSource,/const sexTotals=\{M:alunos\.length,F:alunos\.filter\(a=>sex\(a\)==='F'\)\.length\}/);
 assert.match(modelSource,/window\.SGEStatistics\.classifyStudent/);
 assert.match(modelSource,/function trimesterMark\(/);
});

test('o modelo complementar utiliza o currículo oficial, incluindo as exclusões EJA',()=>{
 assert.match(modelSource,/window\._sgeDiscsResultado\?window\._sgeDiscsResultado\(a\)/);
 assert.match(appSource,/const dd=alunos\.length>0\?_sgeDiscsResultado\(alunos\[0\]\)/);
});

test('o botão Todas as Turmas exporta o XLSM oficial e nunca reconstrói um XLSX',()=>{
 assert.match(modelSource,/async function exportExcel\(\)\{[\s\S]*?window\.SGEStatistics\.exportExcel\(\)/);
 assert.match(modelSource,/closest\('#btn-print-est'\)/);
 assert.doesNotMatch(modelSource,/X\.utils\.book_new\(\)|X\.writeFile\(wb/);
 const lazy=fs.readFileSync(new URL('../js/sge-lazy-loader.js',import.meta.url),'utf8');
 const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
 assert.match(lazy,/statistics-model-78\.js\?v=statistics-export-official-xlsm-v1-20261229/);
 assert.match(sw,/statistics-model-78\.js-v2-official-xlsm-export-20261229/);
});

test('a classificação principal utiliza o motor comum e separa transferidos/falecidos dos reprovados',()=>{
 assert.match(appSource,/window\.SGEStatistics/);
 assert.match(appSource,/count\.deceased\[sex\]\+\+|count\.transferred\[sex\]\+\+/);
 assert.match(appSource,/review:'Recurso'/);
 assert.match(appSource,/\['Em Recurso',reviewM,reviewF,reviewTot/);
 assert.match(appSource,/\['Falecidos',deadM,deadF,deadTot/);
 assert.match(appSource,/\['Transferidos',transferM,transferF,transferTot/);
});

test('a invalidação da cache estatística continua ligada a alterações de alunos e notas',()=>{
 assert.match(appSource,/async function _sgeInvalidateStatisticsCache\(\)/);
 assert.match(appSource,/startsWith\('sge_stats_turma_v2\|'/);
 assert.match(appSource,/if\(store==='alunos'\|\|store==='notas'\)\s*\{\s*if\s*\(!options\s*\|\|\s*options\.skipStatisticsCacheInvalidation\s*!==\s*true\)\s*_sgeInvalidateStatisticsCache\(\);\s*\}/);
});

test('a aba Estatística carrega SheetJS, JSZip e as versões actualizadas dos módulos',()=>{
 const lazy=fs.readFileSync(new URL('../js/sge-lazy-loader.js',import.meta.url),'utf8');
 assert.match(lazy,/estatistica: \[\.\.\.XLSX_LIB, \.\.\.JSZIP_LIB/);
 assert.match(lazy,/statistics-pauta-source-v2-20261229/);
 assert.match(lazy,/statistics-export-official-xlsm-v1-20261229/);
});

test('o service worker guarda o modelo XLSM para utilização offline',()=>{
 const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
 assert.match(sw,/docx\|xlsm/);
 assert.match(sw,/statistics-xlsm-template-v1-20261228/);
});

test('o modelo oficial mantém as folhas e o projecto VBA necessários',()=>{
 const file=new URL('../modelo/Colégio Nº4016 BLA -Raúl David -  Matrícula e Aproveitamento - 2025-2026 .xlsm',import.meta.url);
 const bytes=fs.readFileSync(file);
 for(const name of ['xl/vbaProject.bin','xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml'])assert.ok(bytes.includes(Buffer.from(name)));
});

test('reset continua a eliminar os snapshots estatísticos',()=>{
 const edge=fs.readFileSync(new URL('../supabase/functions/reset-system/index.ts',import.meta.url),'utf8');
 assert.match(edge,/estatisticas_escolares:statisticsDeleted/);
 assert.match(migration,/DELETE FROM public\.estatisticas_escolares/i);
});


