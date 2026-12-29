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
  {id:'s7m',classe:'7',turma:'A',sexo:'M',periodo:'Manhã'},
  {id:'s7f',classe:'7',turma:'A',sexo:'F',_desistidoTri:2},
  {id:'s7f2',classe:'7',turma:'A',sexo:'F'},
  {id:'s7b',classe:'7',turma:'B',sexo:'M'},
  {id:'s9m',classe:'9',turma:'B',sexo:'M',obs:'TRANSFERIDA'},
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
function templateWorkbook(){
 const cols=[2,3,4,5,6,7,...Array.from({length:10},(_,i)=>8+i),...Array.from({length:10},(_,i)=>24+i),...Array.from({length:10},(_,i)=>40+i)];
 const col=i=>{let n=i,o='';while(n){const r=(n-1)%26;o=String.fromCharCode(65+r)+o;n=Math.floor((n-1)/26);}return o;};
 const rows=[];
 for(let r=4;r<=229;r++){const cells=cols.map(c=>'<c r="'+col(c)+r+'" s="1"/>');if(r===4)cells.push('<c r="R4" s="2"><f>H4+J4</f><v>0</v></c>');rows.push('<row r="'+r+'">'+cells.join('')+'</row>');}
 return {files:{
 'xl/vbaProject.bin':Uint8Array.from([1,2,3,4]),
 'xl/workbook.xml':'<workbook xmlns:r="x"><sheets><sheet name="Dados" sheetId="1" r:id="rId1"/><sheet name="Fonte" sheetId="2" r:id="rId2"/><sheet name="I Trimestre" sheetId="3" r:id="rId3"/><sheet name="II Trimestre" sheetId="4" r:id="rId4"/><sheet name="III Trimestre" sheetId="5" r:id="rId5"/><sheet name="Análise" sheetId="6" r:id="rId6"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Target="worksheets/sheet4.xml"/><Relationship Id="rId5" Target="worksheets/sheet5.xml"/><Relationship Id="rId6" Target="worksheets/sheet6.xml"/></Relationships>',
 'xl/worksheets/sheet1.xml':'<worksheet><sheetData>'+rows.join('')+'</sheetData></worksheet>',
 'xl/worksheets/sheet2.xml':'<worksheet><sheetData><row r="1"><c r="I1" s="3"/></row></sheetData></worksheet>',
 'xl/worksheets/sheet3.xml':'<worksheet><sheetData><row r="1"><c r="A1"><v>123</v></c></row></sheetData></worksheet>',
 'xl/worksheets/sheet4.xml':'<worksheet/>','xl/worksheets/sheet5.xml':'<worksheet/>','xl/worksheets/sheet6.xml':'<worksheet/>'
 }};
}
function createHarness(){
 const students=makeStudents(),notes=makeNotes(),template=templateWorkbook(),persisted={rows:[],upsertOptions:null};
 const output={blob:null,filename:null,clicked:false,templateUrl:null,files:null};
 const archive=files=>({
  file(name,content){if(arguments.length>1){files[name]=content;return this;}if(!Object.prototype.hasOwnProperty.call(files,name))return null;return {async:async type=>type==='uint8array'?Uint8Array.from(files[name]):String(files[name])};},
  generateAsync:async()=>{output.files={...files};return Uint8Array.from([9,8,7]);}
 });
 const JSZip={loadAsync:async input=>archive(input instanceof Uint8Array?output.files:template.files)};
 const document={readyState:'loading',addEventListener(){},getElementById(){return null},createElement(){return {style:{},click(){output.clicked=true;},remove(){},set download(v){output.filename=v;},set href(v){}}},body:{appendChild(){}},head:{appendChild(){}}};
 const context={console:{log(){},warn(){},error(){}},document,URL:{createObjectURL(blob){output.blob=blob;return 'blob:statistics';},revokeObjectURL(){}},setTimeout:fn=>fn(),Date,Map,Set,Promise,Number,String,Array,Object,Math,JSON,RegExp,Blob,JSZip,fetch:async url=>{output.templateUrl=url;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};},S:{ano:year},currentUser:{id:'admin-1'},dbByIdx:async(store,index,value)=>store==='alunos'?students:notes.filter(n=>n.alunoId===value),getAllNotasAno:async()=>notes,_buildNotasMap:arr=>new Map(arr.map(n=>[n.id,n])),_sgeDiscsResultado:a=>a.classe==='EJA1'?['Português','Matemática']:disciplines,getN_map:(map,id,disc,yr)=>map.get(id+'__'+disc+'__'+String(yr).replace('/','_'))||{},calcMT:(mac,npt)=>Math.round(((Number(mac)||0)+(Number(npt)||0))/2),calcMFD:(a,b,c)=>{const vals=[a,b,c].filter(v=>v!==null&&v!==undefined&&v!=='').map(Number);return vals.length?Math.round(vals.reduce((x,y)=>x+y,0)/3):null;},calcSit:(a,m,y)=>{const dd=a.classe==='EJA1'?['Português','Matemática']:disciplines;return dd.some(d=>{const n=context.getN_map(m,a.id,d,y),v=context.calcMFD(n.mt1,n.mt2,n.mt3);return v===null||v<10;})?'Não Transita':'Transita';},_SB:{_clientWrite:{from(table){assert.equal(table,'estatisticas_escolares');return {upsert:async(row,opts)=>{persisted.rows.push(row);persisted.upsertOptions=opts;return {error:null};}};}}},toast(){}};
 context.window=context;vm.runInNewContext(source,context,{filename:'statistics-school-report.js'});
 return {api:context.SGEStatistics,context,persisted,output,students,notes,template};
}
function exportedCell(files,path,address){
 const cells=[...files[path].matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi)];
 return cells.find(m=>new RegExp('\\br=["\\x27]'+address+'["\\x27]').test(m[0]))?.[0]||'';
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

test('aplica MAC/NPT também ao resultado final da classe de exame',()=>{
 const h=createHarness(),a={id:'exam-mac',classe:'9',turma:'A',sexo:'M'};
 const notes=disciplines.map(d=>({id:'exam-mac__'+d+'__2025_2026',alunoId:'exam-mac',disciplina:d,anoLectivo:year,mt1:null,mt2:null,mt3:null,mac1:12,npt1:12,mac2:12,npt2:12,mac3:12,npt3:12}));
 assert.equal(h.api.classifyStudent(a,3,notes,year),'approved');
});

test('usa MAC/NPT quando MT está vazio',()=>{
 const h=createHarness(),a={id:'mac',classe:'7',turma:'A',sexo:'M'};
 const notes=disciplines.map((d,i)=>({id:'mac__'+d+'__2025_2026',alunoId:'mac',disciplina:d,anoLectivo:year,mt1:null,mac1:i<2?8:12,npt1:i<2?8:12}));
 assert.equal(h.api.classifyStudent(a,1,notes,year),'failed');
});

test('considera desistente quem não tem notas em todas as disciplinas quando o currículo tem menos de cinco',()=>{
 const h=createHarness();
 const eja1={id:'eja1-empty',classe:'EJA1',turma:'A',sexo:'F'};
 const eja1OneMissing=[
  {id:'eja1-one__Português__2025_2026',alunoId:'eja1-one',disciplina:'Português',anoLectivo:year,mt1:12}
 ];
 assert.equal(h.api.classifyStudent(eja1,1,[],year),'dropout');
 assert.equal(h.api.classifyStudent({id:'eja1-one',classe:'EJA1',turma:'A',sexo:'F'},1,eja1OneMissing,year),'approved');
 assert.equal(h.api.classifyStudent({id:'eja2-empty',classe:'EJA2',turma:'A',sexo:'F'},1,[],year),'failed');
 assert.match(appSource,/dd2\.length>0&&semNota>=Math\.min\(5,dd2\.length\)/);
 assert.match(modelSource,/dd\.length>0&&missing>=Math\.min\(5,dd\.length\)/);
});

test('aplica desistência a partir do trimestre marcado e não retroactivamente',()=>{
 const h=createHarness(),a={id:'marked',classe:'7',turma:'A',sexo:'F',_desistidoTri:2};
 const notes=disciplines.map(d=>({id:'marked__'+d+'__2025_2026',alunoId:'marked',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12}));
 const map=h.context._buildNotasMap(notes);
 assert.equal(h.api.classifyStudent(a,1,map,year),'approved');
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

test('classificação final da 9.ª Classe usa o resultado oficial de exame/recurso',()=>{
 const h=createHarness(),a={id:'exam',classe:'9',turma:'A',sexo:'M',official:'Recurso'};
 h.context.calcSit=()=>a.official;
 const notes=disciplines.map(d=>({id:'exam__'+d+'__2025_2026',alunoId:'exam',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12}));
 assert.equal(h.api.classifyStudent(a,3,notes,year),'review');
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

test('mantém alunos em recurso separados dos reprovados e exporta-os como sem aprovação',async()=>{
 const h=createHarness();
 const resource={id:'s9r',classe:'9',turma:'C',sexo:'M'};
 h.students.push(resource);
 h.notes.push(...disciplines.map(d=>({id:'s9r__'+d+'__2025_2026',alunoId:'s9r',disciplina:d,anoLectivo:year,mt1:12,mt2:12,mt3:12})));
 h.context.calcSit=a=>a.id==='s9r'?'Recurso':'Transita';
 const result=await h.api.computeAll();
 const group=result.groups.find(g=>g.classCode==='9'&&g.turma==='C');
 assert.equal(group.statistics[2].counts.review.M,1);
 assert.equal(group.statistics[2].counts.failed.M,0);
 assert.equal(group.statistics[2].evaluated.M,1);
 assert.equal(group.statistics[2].enrolled.M,1);
 await h.api.save();
 const savedGroup=h.persisted.rows[0].dados.find(g=>g.classe==='9'&&g.turma==='C');
 assert.equal(savedGroup.trimestres[2].em_recurso.MF,1);
 assert.equal(savedGroup.trimestres[2].reprovados.MF,0);
 await h.api.exportExcel();
 assert.match(exportedCell(h.output.files,'xl/worksheets/sheet1.xml','AP7'),/<v>1<\/v>/,'O modelo oficial recebe Recurso em S/APROV/REPROVADOS, sem o classificar como aprovado.');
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

test('guarda somente agregados por ano lectivo no Supabase',async()=>{
 const h=createHarness(),saved=await h.api.save();
 assert.equal(saved.ok,true);
 assert.equal(h.persisted.rows.length,1);
 const row=h.persisted.rows[0];
 assert.equal(row.ano_lectivo,year);
 assert.equal(row.gerado_por,'admin-1');
 assert.equal(row.dados.length,4);
 const groupA=row.dados.find(x=>x.classe==='7'&&x.turma==='A');
 assert.deepEqual(JSON.parse(JSON.stringify(groupA.matriculados)),{MF:3,F:2});
 assert.deepEqual(JSON.parse(JSON.stringify(groupA.trimestres[0].aprovados)),{MF:3,F:2});
 assert.ok(!JSON.stringify(row.dados).includes('s7m'));
 assert.equal(h.persisted.upsertOptions.onConflict,'ano_lectivo');
});

test('preenche o pacote XLSM original sem reconstruir o livro e preserva VBA, fórmulas e folhas',async()=>{
 const h=createHarness();await h.api.exportExcel();
 assert.ok(h.output.blob);assert.equal(h.output.clicked,true);
 assert.equal(h.output.filename,'matricula_aproveitamento_2025_2026.xlsm');
 assert.match(h.output.templateUrl,/modelo\/Col%C3%A9gio/);
 const files=h.output.files,original=h.template.files;
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','B4'),/<t xml:space="preserve">7ª Classe<\/t>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','C4'),/<t xml:space="preserve">A<\/t>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','D4'),/<t xml:space="preserve">Diurno<\/t>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','D7'),/<t xml:space="preserve">Nocturno<\/t>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','H4'),/<v>3<\/v>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','I4'),/<v>2<\/v>/);
 assert.doesNotMatch(exportedCell(files,'xl/worksheets/sheet1.xml','B8'),/<t>|<v>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet1.xml','R4'),/<f>H4\+J4<\/f>/);
 assert.match(exportedCell(files,'xl/worksheets/sheet2.xml','I1'),/<t xml:space="preserve">2025\/2026<\/t>/);
 assert.deepEqual(Array.from(files['xl/vbaProject.bin']),Array.from(original['xl/vbaProject.bin']));
 assert.equal(files['xl/workbook.xml'],original['xl/workbook.xml']);
 assert.equal(files['xl/_rels/workbook.xml.rels'],original['xl/_rels/workbook.xml.rels']);
 assert.equal(files['xl/worksheets/sheet3.xml'],original['xl/worksheets/sheet3.xml']);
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
 h.students.push({id:'unsupported',classe:'6',turma:'A',sexo:'M'});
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
 assert.match(appSource,/if\(store==='alunos'\|\|store==='notas'\)_sgeInvalidateStatisticsCache\(\)/);
});

test('a aba Estatística carrega SheetJS, JSZip e as versões actualizadas dos módulos',()=>{
 const lazy=fs.readFileSync(new URL('../js/sge-lazy-loader.js',import.meta.url),'utf8');
 assert.match(lazy,/estatistica: \[\.\.\.XLSX_LIB, \.\.\.JSZIP_LIB/);
 assert.match(lazy,/statistics-xlsm-original-package-v1-20261229/);
 assert.match(lazy,/unified-statistics-status-v2-20261228/);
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

test('o XLSM real contém as folhas, o VBA e as células de entrada do modelo',async()=>{
 const file=new URL('../modelo/Colégio Nº4016 BLA -Raúl David -  Matrícula e Aproveitamento - 2025-2026 .xlsm',import.meta.url);
 const zip=await JSZip.loadAsync(fs.readFileSync(file));
 assert.ok(zip.file('xl/vbaProject.bin'));
 const workbook=await zip.file('xl/workbook.xml').async('string');
 const rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
 const attr=(tag,name)=>tag.match(new RegExp('(?:^|\\s)'+name+'=["\\x27]([^"\\x27]*)["\\x27]','i'))?.[1]||'';
 const sheetPath=name=>{
  const sheet=[...workbook.matchAll(/<sheet\b[^>]*\/?>/gi)].map(m=>m[0]).find(x=>attr(x,'name')===name);
  assert.ok(sheet,'Folha '+name+' presente');
  const id=attr(sheet,'r:id');
  const rel=[...rels.matchAll(/<Relationship\b[^>]*\/?>/gi)].map(m=>m[0]).find(x=>attr(x,'Id')===id);
  assert.ok(rel,'Relação da folha '+name+' presente');
  const target=attr(rel,'Target');
  return target.startsWith('/')?target.slice(1):'xl/'+target;
 };
 const dataXml=await zip.file(sheetPath('Dados')).async('string');
 const sourceXml=await zip.file(sheetPath('Fonte')).async('string');
 const refs=new Set([...dataXml.matchAll(/<c\b[^>]*?\br=["\\x27]([^"\\x27]+)["\\x27]/gi)].map(m=>m[1]));
 const col=i=>{let n=i,out='';while(n){const r=(n-1)%26;out=String.fromCharCode(65+r)+out;n=Math.floor((n-1)/26);}return out;};
 const columns=[2,3,4,5,6,7,...Array.from({length:10},(_,i)=>8+i),...Array.from({length:10},(_,i)=>24+i),...Array.from({length:10},(_,i)=>40+i)];
 const missing=[];
 for(let row=4;row<=229;row++)for(const column of columns){const ref=col(column)+row;if(!refs.has(ref))missing.push(ref);}
 assert.deepEqual(missing,[],'O modelo deve conter as células de entrada preformatadas; faltam: '+missing.slice(0,20).join(', '));
 assert.match(sourceXml,/<c\b[^>]*\br=["\\x27]I1["\\x27]/i,'Fonte!I1 deve existir para identificar o ano lectivo.');
});
