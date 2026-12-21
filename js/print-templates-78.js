/* SGE Escolar — modelos de impressão oficiais para 7.ª e 8.ª Classes.
   Base: Pautas_da_7ª Classe - A.xlsm. Não altera ecrãs nem dados. */
(function(){
'use strict';
const CL=new Set(['7','8']), $=id=>document.getElementById(id), S=()=>window.S||{};
let exportingExcel=false;
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val=v=>v==null||v===''?'':String(v), num=v=>v==null||v===''||!Number.isFinite(Number(v))?'':String(Math.round(Number(v)));
const dec=v=>v==null||v===''||!Number.isFinite(Number(v))?'':Number(v).toFixed(2);
const cls=c=>window.cls?window.cls(c):(c==='7'?'7.ª Classe':'8.ª Classe');
const disc=a=>(window.discs?window.discs(a):(window.DISC_BASE||[])).slice(0,12);
const note=(ns,a,d,y)=>window.getN?window.getN(ns,a.id,d,y||S().ano):{};
const mfd=n=>{const v=[n.mt1,n.mt2,n.mt3];return v.some(x=>x!=null&&x!=='')?Math.round(v.reduce((a,b)=>a+(b==null||b===''?0:Number(b)),0)/3):null;};
const avg=a=>{const x=a.filter(v=>v!=null&&Number.isFinite(Number(v))).map(Number);return x.length?x.reduce((p,q)=>p+q,0)/x.length:null;};
const gender=a=>String(a.sexo||a.genero||'').toUpperCase().startsWith('F')?'F':'M';
const obs=a=>a.observacao||a['observação']||a.obs||a.situacao||a['situação']||'';
const toast=(m,t)=>window.toast?window.toast(m,t||'warning'):alert(m);
function abortPrint(win,msg){if(win&&!win.closed)win.close();toast(msg);}
const special=c=>CL.has(String(c));
const baseFont=id=>(S().docTipografias&&S().docTipografias[id]&&S().docTipografias[id].fontFamily)||'Arial,sans-serif';
const tableFont=id=>(S().docTipografias&&S().docTipografias[id]&&S().docTipografias[id].fontSizeTable)||'6pt';
function dtInfo(c,t){return (S().directores||[]).find(x=>String(x.classe)===String(c)&&String(x.turma)===String(t))||{};}
function termOrderNumber(student,allStudents){
 if(!student)return '';
 const stored=[student.ordem,student.numeroOrdem,student.nOrdem,student._historicoEnrollment?.order_number].find(v=>v!==undefined&&v!==null&&String(v).trim()!=='');
 if(stored!==undefined)return String(stored);
 if(student._historicoCentral)return '';
 const turma=String(student.turma||'').trim(),classe=String(student.classe||'').toUpperCase();
 const filtrados=allStudents.filter(x=>String(x.classe||'').toUpperCase()===classe&&String(x.turma||'').trim()===turma);
 const roster=typeof window!=='undefined'&&typeof window.sgeOrdenarAlunosPorLista==='function'?window.sgeOrdenarAlunosPorLista(filtrados):filtrados;
 const index=roster.findIndex(x=>String(x.id)===String(student.id));
 return index>=0?String(index+1):'';
}
function header(title,meta,compact){
 const st=S();
 const lines=[st.cab1||'REPÚBLICA DE ANGOLA',st.cab2||'GOVERNO PROVINCIAL DE BENGUELA',st.cab3||'GABINETE PROVINCIAL DA EDUCAÇÃO',st.cab4||'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',st.cab5||st.escola||''];
 const insignia=st.insignia?'<div class="official-insignia"><img src="'+esc(st.insignia)+'" alt="Insígnia da República de Angola"></div>':'';
 return '<header class="official '+(compact?'compact':'')+'">'+insignia+'<div class="school-lines">'+lines.map((x,i)=>'<div class="sl s'+i+'">'+esc(x)+'</div>').join('')+'</div><div class="doc-title">'+esc(title)+'</div>'+(meta?'<div class="doc-meta">'+meta+'</div>':'')+'</header>';
}
function signatures(kind){
 const st=S(), entries=kind==='term'?[['O CONSELHO DE NOTAS','',3],['O SUBDIRECTOR PEDAGÓGICO',st.sped||'',1],['O DIRECTOR',st.dir||'',1]]:[['O/A DIRECTOR(A) DO COLÉGIO',st.dir||'',1],['O/A SUBDIRECTOR(A) PEDAGÓGICO(A)',st.sped||'',1]];
 return '<div class="sigs">'+entries.map(x=>'<div class="sig"><b>'+esc(x[0])+'</b><div class="sig-lines">'+Array.from({length:x[2]},()=>'<div class="sig-line"></div>').join('')+'</div>'+(x[1]?'<span>'+esc(x[1])+'</span>':'')+'</div>').join('')+'</div>';
}
function openPrint(title,paper,orientation,body,extra,existingWindow){
 const w=existingWindow||(exportingExcel?window:window.open('','_blank','width=1280,height=900'));if(!w){toast('Permita janelas pop-up para imprimir.');return false;}
 const st=S(),mg=st.margens||{},tf=st.docTipografias||{},docId=/Mini-Pauta/i.test(title)?'minipauta':/Trimestre/i.test(title)?'pautatrim':/Pauta Final/i.test(title)?'pautageral':'termo',docTf=tf[docId]||{},ff=docTf.fontFamily||'Arial,sans-serif',fs=docTf.fontSize||'8pt',fst=docTf.fontSizeTable||'6pt',fsh=docTf.fontSizeTitle||'10pt';
 let css='@page{size:'+paper+' '+orientation+';margin:0;}';
 css+='*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111;font-family:'+ff+';-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-size:'+fs+'}.page{width:100%;padding:'+(mg.top||'7mm')+' '+(mg.right||'7mm')+' '+(mg.bot||'7mm')+' '+(mg.left||'7mm')+';page-break-after:always;break-after:page;background:#fff}.page:last-child{page-break-after:auto;break-after:auto}';
 css+='.official{text-align:center;position:relative;margin:0 0 4mm;padding:0 0 2mm;border-bottom:1.2px solid #222}.official-insignia{display:flex;justify-content:center;align-items:center;margin:0 auto 1.5mm;height:15mm}.official-insignia img{display:block;max-height:15mm;max-width:22mm;object-fit:contain}.school-lines{padding:0;min-height:20mm}.sl{font-size:'+fs+';line-height:1.25;font-weight:600}.s0{font-weight:800}.s4{font-weight:800;font-size:'+fs+';margin-top:1mm}.doc-title{font-size:'+fsh+';font-weight:800;text-align:center;margin:2mm 0 1.5mm;text-transform:uppercase}.doc-meta{font-size:'+fst+';font-weight:600;display:block}.meta-row{display:flex;justify-content:space-between;align-items:baseline;gap:3mm;margin-top:1mm}.meta-row span{white-space:nowrap}.mini-meta{display:flex;justify-content:space-between;align-items:baseline;gap:5mm;flex-wrap:nowrap}.mini-meta span{white-space:nowrap;flex:0 0 auto}';
 css+='table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:.5px solid #333;padding:1mm .7mm;vertical-align:middle;overflow-wrap:anywhere}th{font-weight:700;text-align:center;background:#e8e8e8}.sigs{display:flex;justify-content:space-around;gap:8mm;margin-top:7mm;break-inside:avoid}.sig{flex:1;text-align:center;font-size:'+fst+'}.sig b{display:block;min-height:8mm}.sig-line{height:12mm}.sig span{display:block;border-top:.7px solid #222;padding-top:1mm;font-weight:600}.center{text-align:center}.small{font-size:'+fst+'}.red{color:#b91c1c;font-weight:700}.section-title{font-size:'+fsh+';font-weight:800;margin:3mm 0 1.5mm;border-bottom:1px solid #333;padding-bottom:1mm}';
 css+=(extra||'')+'.page{font-family:'+ff+';font-size:'+fs+'}.page table,.page th,.page td{font-family:'+ff+';font-size:'+fst+'}.doc-title{font-family:'+ff+';font-size:'+fsh+'}@media screen{body{padding:8mm;background:#e5e7eb}.page{max-width:420mm;margin:0 auto 8mm;box-shadow:0 1px 8px #888}}@media print{body{padding:0}.page{margin:0;box-shadow:none}}';
 const html='<!doctype html><html lang="pt"><head><meta charset="utf-8"><title></title><style>'+css+'</style></head><body>'+body+'</body></html>';
 if(exportingExcel){const blob=new Blob(['\ufeff',html],{type:'application/vnd.ms-excel;charset=utf-8'}),url=URL.createObjectURL(blob),a=w.document.createElement('a');a.href=url;a.download=title.replace(/[^a-z0-9_-]+/gi,'_')+'.xls';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);return true;}
 w.document.open();w.document.write(html);w.document.close();
 let printed=false;const p=()=>{if(printed)return;printed=true;try{w.focus();w.print();}catch(e){console.error('[SGE print]',e);}};
 w.onload=()=>setTimeout(p,350);setTimeout(()=>{if(w.document.readyState==='complete')p();},900);w.onafterprint=()=>setTimeout(()=>{if(!w.closed)w.close();},120);return true;
}
async function getClassData(c,t){
 const z=await Promise.all([window.getAllAlunosAno(),window.getAllNotasAno()]);
 const filtrados=z[0].filter(a=>String(a.classe)===String(c)&&String(a.turma)===String(t));
 const alunos=typeof window.sgeOrdenarAlunosPorLista==='function'?window.sgeOrdenarAlunosPorLista(filtrados):filtrados;
 return {allA:z[0],notes:z[1],alunos,dd:alunos.length?disc(alunos[0]):(S().discsPorClasse&&S().discsPorClasse[c]||window.DISC_BASE||[]).slice(0,12),dt:dtInfo(c,t)};
}
function miniPage(c,t,d,students,notes,dt,offset){
 const title='MINI-PAUTA - CLASSE DE TRANSIÇÃO - I CICLO DO ENSINO SECUNDÁRIO';
 const meta='<div class="mini-meta"><span>ANO LECTIVO: <b>'+esc(S().ano||'')+'</b></span><span>CLASSE: <b>'+esc(cls(c))+'</b></span><span>TURMA: <b>'+esc(t)+'</b></span><span>TURNO: <b>'+esc(dt.periodo||'')+'</b></span><span>DISCIPLINA: <b>'+esc(d)+'</b></span></div>';
 const th='<thead><tr><th rowspan="2" style="width:7mm">N.º<br>Ord.</th><th rowspan="2" style="width:48mm">NOME COMPLETO</th><th colspan="3">I TRIMESTRE</th><th colspan="3">II TRIMESTRE</th><th colspan="3">III TRIMESTRE</th><th rowspan="2">MFD</th><th rowspan="2">OBS</th></tr><tr><th>MAC</th><th>NPT</th><th>MT1</th><th>MAC</th><th>NPT</th><th>MT2</th><th>MAC</th><th>NPT</th><th>MT3</th></tr></thead>';
 const rows=students.map((a,i)=>{
  const n=note(notes,a,d,S().ano),cells=[];
  [1,2,3].forEach(k=>cells.push(n['mac'+k],n['npt'+k],n['mt'+k]));
  const final=mfd(n);
  return '<tr><td class="center">'+(offset+i+1)+'</td><td>'+esc(a.nome)+'</td>'+cells.map((v,j)=>'<td class="center">'+(v==null?'':(j%3===2?num(v):dec(v)))+'</td>').join('')+'<td class="center">'+(final==null?'':num(final))+'</td><td></td></tr>';
 }).join('');
 return '<section class="page">'+header(title,meta,true)+'<table class="mini-table">'+th+'<tbody>'+rows+'</tbody></table>'+(dt.nome?'<div class="small" style="margin-top:2mm">Director(a) de Turma: '+esc(dt.nome)+'</div>':'')+'</section>';
}
async function printMini(win){
 const c=window.gv('mp-cls'),t=window.gv('mp-trm'),d=window.gv('mp-dis');if(!special(c))return false;
 if(!c||!t||!d){abortPrint(win,'Seleccione classe, turma e disciplina antes de imprimir.');return true;}
 const x=await getClassData(c,t);if(!x.alunos.length){abortPrint(win,'Não existem alunos nesta turma.');return true;}
 const pages=[];for(let i=0;i<x.alunos.length;i+=50)pages.push(miniPage(c,t,d,x.alunos.slice(i,i+50),x.notes,x.dt,i));
 openPrint('Mini-Pauta · '+cls(c)+' · Turma '+t,'A4','portrait',pages.join(),'.mini-table{font-family:'+baseFont('minipauta')+';font-size:'+tableFont('minipauta')+'}.mini-table th{font-size:'+tableFont('minipauta')+';padding:.8mm .35mm}.mini-table td{font-size:'+tableFont('minipauta')+';height:5mm;padding:.4mm}.mini-table th:nth-child(2),.mini-table td:nth-child(2){text-align:left}.mini-table th:last-child,.mini-table td:last-child{font-size:'+tableFont('minipauta')+'}',win);
 return true;
}
const termDisciplineLabel=d=>String(d).replace(/^Língua Portuguesa$/i,'Língua Portuguesa').replace(/^Língua Inglesa$/i,'Língua Inglesa').replace(/^Língua Francesa$/i,'Língua Francesa').replace(/^Matemática$/i,'Matemática').replace(/^Biologia$/i,'Biologia').replace(/^Física$/i,'Física').replace(/^Química$/i,'Química').replace(/^Geografia$/i,'Geografia').replace(/^História$/i,'História').replace(/^Ed\. Física$/i,'Educação Física').replace(/^E\.M\.C.*$/i,'Educação Moral e Cívica').replace(/^E\.V\.P.*$/i,'Educação Visual e Plástica').replace(/^Ed\. Laboral$/i,'Educação Laboral');
const abbr=d=>String(d).replace(/^Língua Portuguesa$/i,'L. PORT.').replace(/^Língua Inglesa$/i,'L. ING.').replace(/^Língua Francesa$/i,'L. FRAN.').replace(/^Matemática$/i,'MAT.').replace(/^Biologia$/i,'BIO.').replace(/^Física$/i,'FÍS.').replace(/^Química$/i,'QUÍM.').replace(/^Geografia$/i,'GEO.').replace(/^História$/i,'HIST.').replace(/^Ed. Física$/i,'ED. FÍS.').replace(/^E.M.C.*$/i,'E.M.C.').replace(/^E.V.P.*$/i,'E.V.P.').replace(/^Ed. Laboral$/i,'ED. LAB.');
function status(a,marks,tri){
 const o=String(obs(a)).toLowerCase();if(o.includes('falec'))return 'FALECIDO';if(o.includes('transfer'))return 'TRANSFERIDO';if(o.includes('desist'))return 'DESISTIDO';
 if(a._desistidoTri&&Number(a._desistidoTri)<=tri)return 'DESISTIDO';if(marks.filter(v=>v==null).length>=5)return 'DESISTIDO';
 return marks.some(v=>v==null||v<10)?'NÃO TRANSITA':'TRANSITA';
}
function quarterStatus(a,marks,tri,notes,dd){
 const o=String(obs(a)).toLowerCase();if(o.includes('falec'))return 'FALECIDO';if(o.includes('transfer'))return 'TRANSFERIDO';if(o.includes('desist'))return 'DESISTIDO';
 if(a._desistidoTri)return 'DESISTIDO';
 for(let t=1;t<=3;t++){let missing=0;dd.forEach(d=>{const n=note(notes,a,d,S().ano);if(n['mt'+t]===null&&n['mac'+t]===null)missing++;});if(missing>=dd.length)return 'DESISTIDO';}
 if(marks.filter(v=>v==null).length>=5)return 'DESISTIDO';
 return marks.some(v=>v==null||v<10)?'NÃO TRANSITA':'TRANSITA';
}

function pautaTrimPage(c,t,tri,students,notes,dd,dt,offset){
 const roman=['I','II','III'][tri-1],title='PAUTA DO '+roman+' TRIMESTRE - I CICLO DO ENSINO SECUNDÁRIO - FORMAÇÃO GERAL';
 const meta='<div class="meta-row"><span>PAUTA Nº _____________ / '+esc(S().ano||'')+'</span><span>MUNICÍPIO DA '+esc(S().municipio||'________________')+'</span></div><div class="meta-row"><span>ANO LECTIVO: '+esc(S().ano||'')+'</span><span>'+esc(cls(c))+'</span><span>TURMA: '+esc(t)+'</span><span>PERÍODO: '+esc(String(dt.periodo||'').toUpperCase())+'</span><span>SALA Nº '+esc(dt.sala||'')+'</span></div>';
 const h=header(title,meta,false)+'<div class="visto"><b>VISTO</b><span>O/A Director/a do Colégio</span><div>'+esc(S().dir||'')+'</div></div>';
 const nuc=dd.filter(d=>/portuguesa|matemática/i.test(d)),non=dd.filter(d=>!nuc.includes(d)),ordered=dd;
 const groups=[];dd.forEach(d=>{const label=/portuguesa|matemática/i.test(d)?'NUCLEAR':'NÃO NUCLEAR';const last=groups[groups.length-1];if(last&&last.label===label)last.count++;else groups.push({label,count:1});});
 const groupHeads=groups.map(g=>'<th colspan="'+g.count+'">'+g.label+'</th>').join('');
 const th='<thead><tr><th rowspan="2">Nº<br>Ord.</th><th rowspan="2">Nº DE<br>PROC.</th><th rowspan="2">NOME</th>'+groupHeads+'<th rowspan="2">RESULTADO</th></tr><tr>'+ordered.map(d=>'<th>'+esc(abbr(d))+'</th>').join('')+'</tr></thead>';
 const rows=students.map((a,i)=>{
  const vals=dd.map(d=>{const n=note(notes,a,d,S().ano);return n['mt'+tri]==null?null:Number(n['mt'+tri]);});
  const map=new Map(dd.map((d,j)=>[d,vals[j]])),orderedVals=ordered.map(d=>map.get(d)),neg7=vals.filter(v=>v==null||v<7).length;
  const negN=nuc.filter(d=>map.get(d)==null||map.get(d)<10).length,negNN=non.filter(d=>map.get(d)==null||map.get(d)<10).length,neg=negN+negNN;
  const av=Math.round(vals.reduce((sum,v)=>sum+(v==null?0:v),0)/Math.max(1,dd.length)),st=quarterStatus(a,vals,tri,notes,dd),hon=av>=Number(S().mediaMinimaQuadro||S().quadroHonraMin||15)?'QUADRO DE HONRA':'';
  return '<tr><td class="center">'+(offset+i+1)+'</td><td>'+esc(a.processo||'')+'</td><td>'+esc(a.nome)+'</td>'+orderedVals.map(v=>'<td class="center">'+(v==null?'':num(v))+'</td>').join('')+'<td class="center">'+st+'</td></tr>';
 }).join('');
 return '<section class="page">'+h+'<table class="pt-table">'+th+'<tbody>'+rows+'</tbody></table>'+signatures('pauta')+'</section>';
}
async function printPT(win){
 const c=window.gv('pt-cls'),t=window.gv('pt-trm'),tri=Number(window.gv('pt-tri')||1);if(!special(c))return false;
 if(!c||!t){abortPrint(win,'Seleccione classe e turma antes de imprimir.');return true;}
 const x=await getClassData(c,t);if(!x.alunos.length){abortPrint(win,'Não existem alunos nesta turma.');return true;}
 const pages=[];for(let i=0;i<x.alunos.length;i+=60)pages.push(pautaTrimPage(c,t,tri,x.alunos.slice(i,i+60),x.notes,x.dd,x.dt,i));
 openPrint('Pauta do '+tri+'º Trimestre · '+cls(c),'A3','portrait',pages.join(),'.visto{position:absolute;left:0;top:0;width:30mm;text-align:center;font-size:6pt}.visto b{display:block;letter-spacing:2px;margin-bottom:2mm}.visto span{display:block;margin-bottom:9mm}.official{padding-left:30mm}.pt-table{font-family:'+baseFont('pautatrim')+';font-size:'+tableFont('pautatrim')+'}.pt-table th{font-size:'+tableFont('pautatrim')+';padding:.7mm .25mm}.pt-table td{font-size:'+tableFont('pautatrim')+';padding:.6mm .25mm;height:4.5mm}.pt-table th:nth-child(3),.pt-table td:nth-child(3){width:42mm;text-align:left}.pt-table th:first-child{width:6mm}.pt-table th:nth-child(2){width:10mm}.pt-table th:nth-last-child(-n+8),.pt-table td:nth-last-child(-n+8){font-size:'+tableFont('pautatrim')+'}.sigs{margin-top:4mm}.sig-line{height:7mm}',win);
 return true;
}
async function finalPage(c,t,students,notes,dd,dt,offset){
 const title='PAUTA FINAL - CLASSE DE TRANSIÇÃO - I CICLO DO ENSINO SECUNDÁRIO - FORMAÇÃO GERAL';
 const meta='<div class="meta-row"><span>PAUTA Nº _____________ / '+esc(S().ano||'')+'</span><span>MUNICÍPIO DA '+esc(S().municipio||'________________')+'</span></div><div class="meta-row"><span>ANO LECTIVO: '+esc(S().ano||'')+'</span><span>'+esc(cls(c))+'</span><span>TURMA: '+esc(t)+'</span><span>PERÍODO: '+esc(String(dt.periodo||'').toUpperCase())+'</span><span>SALA Nº '+esc(dt.sala||'')+'</span></div>';
 const h=header(title,meta,false);
 const extras='<th rowspan="4" class="observation-col">OBSERVAÇÃO</th>';
 const th1='<tr><th rowspan="4">Nº<br>Ord.</th><th rowspan="4">Nº DE<br>PROC.</th><th rowspan="4">NOME</th><th colspan="4">NUCLEAR</th><th colspan="4">NÃO NUCLEAR</th><th colspan="4">NUCLEAR</th><th colspan="'+((dd.length-3)*4)+'">NÃO NUCLEAR</th>'+extras+'</tr>';
 const th2='<tr>'+dd.map(d=>'<th colspan="4">'+esc(abbr(d))+'</th>').join('')+'</tr>';
 const th3='<tr>'+dd.map(d=>'<th colspan="4">'+esc(d)+'</th>').join('')+'</tr>';
 const th4='<tr>'+dd.map(()=>'<th>MT1</th><th>MT2</th><th>MT3</th><th>MFD</th>').join('')+'</tr>';
 const rows=await Promise.all(students.map(async (a,i)=>{
  const ns=dd.map(d=>note(notes,a,d,S().ano)),finals=ns.map(n=>{const v=mfd(n);return v==null?null:Math.round(v);});
  const av=Math.round(finals.reduce((sum,v)=>sum+(v==null?0:v),0)/Math.max(1,dd.length));
  let calculated=status(a,finals,3);
  if(!obs(a)&&window.calcSit){try{calculated=await window.calcSit(a,notes,S().ano);}catch(e){console.error('[Pauta Geral] Falha ao calcular situação',a.id,e);}}
  const st=obs(a)?status(a,finals,3):String(calculated||status(a,finals,3)).toUpperCase();
  const cells=ns.flatMap(n=>[n.mt1,n.mt2,n.mt3,mfd(n)]).map(v=>'<td class="center">'+(v==null?'':num(v))+'</td>').join('');
  return '<tr><td class="center">'+(offset+i+1)+'</td><td>'+esc(a.processo||'')+'</td><td>'+esc(a.nome)+'</td>'+cells+'<td class="center observation-cell">'+esc(st)+'</td></tr>';
 }));
 return '<section class="page">'+h+'<table class="final-table"><thead>'+th1+th2+th3+th4+'</thead><tbody>'+rows.join('')+'</tbody></table>'+signatures('final')+'</section>';
}
async function printFinal(win){
 const c=window.gv('pg-cls'),t=window.gv('pg-trm');if(!special(c))return false;
 if(!c||!t){abortPrint(win,'Seleccione classe e turma antes de imprimir.');return true;}
 const x=await getClassData(c,t);if(!x.alunos.length){abortPrint(win,'Não existem alunos nesta turma.');return true;}
 const pages=[];for(let i=0;i<x.alunos.length;i+=60)pages.push(await finalPage(c,t,x.alunos.slice(i,i+60),x.notes,x.dd,x.dt,i));
 openPrint('Pauta Final · '+cls(c)+' · Turma '+t,'A3','landscape',pages.join(),'.official{margin-bottom:2mm;padding-bottom:1mm}.school-lines{min-height:12mm}.sl{font-size:6.5pt;line-height:1.1}.s4{font-size:7.5pt}.doc-title{font-size:8pt;margin:1mm 0}.doc-meta{font-size:5.4pt}.final-table{font-family:'+baseFont('pautageral')+';font-size:'+tableFont('pautageral')+';table-layout:fixed}.final-table th{font-size:'+tableFont('pautageral')+';padding:.5mm .2mm;line-height:1.05}.final-table td{font-size:'+tableFont('pautageral')+';padding:.4mm .18mm;height:4mm}.final-table th:nth-child(1),.final-table td:nth-child(1){width:5mm}.final-table th:nth-child(2),.final-table td:nth-child(2){width:9mm}.final-table th:nth-child(3),.final-table td:nth-child(3){width:30mm;text-align:left}.final-table th.observation-col,.final-table td.observation-cell{width:24mm;min-width:24mm;white-space:normal;overflow-wrap:break-word;font-size:'+tableFont('pautageral')+'}.final-table th:nth-last-child(-n+4),.final-table td:nth-last-child(-n+4){font-size:'+tableFont('pautageral')+'}.sigs{margin-top:2mm}.sig b{min-height:5mm}.sig-line{height:5mm}',win);
 return true;
}

const isEjaClass=c=>['EJA1','EJA2'].includes(String(c).toUpperCase());
const termClassAllowed=c=>['7','8','9'].includes(String(c==null?'':c).trim())||isEjaClass(c);
const normTerm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');

function findTermHistory(allA,a,cl){
 const candidates=allA.filter(x=>String(x.classe).toUpperCase()===cl&&x.id!==a.id);
 const central=candidates.filter(x=>x._historicoCentral);
 if(central.length===1)return central[0];
 if(a.masterId){const exact=candidates.filter(x=>!x._historicoCentral&&x.masterId===a.masterId);if(exact.length===1)return exact[0];}
 if(a.processo){const exact=candidates.filter(x=>!x._historicoCentral&&String(x.processo)===String(a.processo)&&normTerm(x.nome)===normTerm(a.nome));if(exact.length===1)return exact[0];}
 return null;
}
async function printTerm(win){
 const active=$('ter-lista')&&$('ter-lista').querySelector('.btn-ter.active'),aid=active&&active.dataset.id;if(!aid){abortPrint(win,'Seleccione um aluno para imprimir o termo.');return true;}
 const [baseA,baseN]=await Promise.all([window.dbAll('alunos'),window.dbAll('notas')]);
 let history={students:[],notes:[]};
 if(window.AcademicHistory&&typeof window.AcademicHistory.getTermData==='function'){
  try{history=await window.AcademicHistory.getTermData(baseA.find(x=>String(x.id)===String(aid))||{})||history;}catch(e){console.warn('[Termo] Histórico central indisponível; a imprimir apenas dados locais.',e);}
 }
 const allA=[...baseA,...(history.students||[])],allN=[...baseN,...(history.notes||[])];
 const a=allA.find(x=>String(x.id)===String(aid));if(!a||!termClassAllowed(a.classe)){abortPrint(win,'O modelo de termo não está disponível para esta classe.');return true;}
 const termIsEja=isEjaClass(a.classe);
 const order=termIsEja?['EJA1','EJA2','']:['7','8','9'],hist={};
 order.forEach(cl=>{
  if(!cl){hist[cl]=null;return;}
  let h=String(cl).toUpperCase()===String(a.classe).toUpperCase()?a:null;
  if(!h&&a.masterId)h=allA.find(x=>x.masterId===a.masterId&&String(x.classe).toUpperCase()===cl&&x.id!==a.id);
  if(!h&&a.processo)h=allA.find(x=>x.processo===a.processo&&String(x.classe).toUpperCase()===cl&&x.id!==a.id);
  if(!h)h=allA.find(x=>String(x.nome||'').trim().toLowerCase()===String(a.nome||'').trim().toLowerCase()&&String(x.classe).toUpperCase()===cl&&x.id!==a.id);
  if(!h&&termIsEja)h=findTermHistory(allA,a,cl);
  hist[cl]=h||null;
 });
 const panels=order.map(cl=>{
  const h=hist[cl],hy=h?(h.anoLectivo||h.ano||S().ano):'',dd=h?disc(h):disc(a);
  const rows=dd.map(d=>{const n=h?note(allN,h,d,hy):{};const f=mfd(n);return '<tr><td>'+esc(termDisciplineLabel(d))+'</td><td>'+dec(n.mt1)+'</td><td>'+dec(n.mt2)+'</td><td>'+dec(n.mt3)+'</td><td class="mfd">'+num(f)+'</td><td>'+dec(n.ne)+'</td><td>'+dec(n.mfed)+'</td><td>'+dec(n.rec)+'</td></tr>';}).join('');
  const dt=dtInfo(cl,h?h.turma:'');
  const label=cl===''?'':cl==='EJA1'?'1.º Ano EJA':cl==='EJA2'?'2.º Ano EJA':cl+'ª Classe';
  const period=h?.periodo||h?.turno||dt.periodo||'--';
  const orderNumber=termOrderNumber(h,allA);
  return '<div class="term-panel '+(!h?'future':'')+'"><div class="term-panel-meta"><div class="term-panel-meta-top"><b>'+label+'</b><span>Turma: '+esc(h?h.turma:'--')+'</span><span>Nº '+esc(orderNumber||'--')+'</span></div><div class="term-panel-meta-bottom"><span>Período: '+esc(period)+'</span><span>Ano Lectivo '+esc(hy||'---')+'</span></div></div><table><thead><tr><th rowspan="2">Disciplina</th><th colspan="4">CLASSIFICAÇÃO</th><th colspan="3">EXAME / RECURSO</th></tr><tr><th>MT1</th><th>MT2</th><th>MT3</th><th>MFD</th><th>NE</th><th>MFED</th><th>NER/NEO</th></tr></thead><tbody>'+rows+'</tbody></table><div class="director-sign"><b>Rúbrica do(a) Director(a) de Turma</b><div></div>'+esc(dt.nome||'')+'</div><div class="term-date">Data: ____ / ____ / ________</div></div>';
 }).join('');
 const title='TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO';
 const meta='';
 const personal='<div class="personal-grid"><div class="processo"><b>Processo Nº</b><span>'+esc(a.processo||'________________')+'</span></div><div class="p-row"><b>Nome do aluno:</b><span class="nome">'+esc(a.nome)+'</span><b>natural de</b><span>'+esc(a.nat||a.mun||'____________')+'</span><b>província de</b><span>'+esc(a.prov||'____________')+'</span></div><div class="p-row"><b>Nascido aos</b><span>'+esc(a.dnasc||'____________')+'</span><b>filho de</b><span>'+esc(a.pai||'________________')+'</span><b>e de</b><span>'+esc(a.mae||'________________')+'</span></div><div class="p-row"><b>Portador do BI/Passaporte/Cédula Nº</b><span>'+esc(a.bi||'________________')+'</span><b>Emitido em</b><span>'+esc(a.biDat||'________')+'</span><b>aos</b><span>'+esc(a.biLoc||'____________')+'</span></div><div class="p-row p-guardian"><b>Encarregado de educação</b><span class="wide">'+esc(a.enc||'________________________________')+'</span><b>Local de trabalho</b><span>'+esc(a.localTrabalho||'________________')+'</span></div><div class="p-row p-contact"><b>Contactos</b><span class="wide">'+esc(a.tel||'________________')+'</span></div></div>';
 const body='<section class="page">'+header(title,meta,false)+personal+'<div class="term-panels">'+panels+'</div>'+signatures('term')+'</section>';
 openPrint('Termo de Frequência · '+a.nome,'A4','landscape',body,'.official{margin-bottom:1mm;font-family:"Times New Roman",serif}.school-lines{min-height:24mm}.sl{font-family:"Times New Roman",serif;font-size:13pt;line-height:1.05}.s4{font-size:13pt}.doc-title{font-family:"Times New Roman",serif;font-size:13pt}.personal-grid{position:relative;margin:0 0 1.5mm;padding:0 1mm;font-family:"Times New Roman",serif;font-size:11pt;line-height:1.15}.processo{display:flex;justify-content:flex-end;gap:2mm;height:5mm}.p-row{display:grid;grid-template-columns:auto minmax(15mm,1fr) auto minmax(15mm,1fr) auto minmax(15mm,1fr);align-items:end;gap:1mm 1.5mm;min-height:5.5mm;border-bottom:.25px solid #bbb}.p-row b{font-weight:600;white-space:nowrap}.p-row span{min-height:4mm;border-bottom:.35px solid #777;padding:0 1mm}.p-row .nome{grid-column:auto}.p-row.p-guardian{grid-template-columns:auto minmax(0,2fr) auto minmax(0,1fr)}.p-row.p-guardian .wide{grid-column:auto}.p-row.p-contact{grid-template-columns:auto minmax(0,1fr)}.term-panels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2mm;align-items:stretch;height:105mm;min-height:105mm}.term-panel{height:105mm;min-height:105mm;max-height:105mm;display:flex;flex-direction:column;border:1px solid #333;padding:1mm;min-width:0;overflow:hidden;font-family:"Times New Roman",serif}.term-panel.future{opacity:1}.term-panel-meta{height:14mm;min-height:14mm;max-height:14mm;flex:0 0 14mm;border-bottom:1px solid #333;font-family:"Times New Roman",serif;font-size:8pt}.term-panel-meta-top,.term-panel-meta-bottom{display:flex;align-items:center;justify-content:space-between;gap:1mm;white-space:nowrap;height:6.5mm}.term-panel-meta-top{font-weight:600}.term-panel-meta-top b{text-transform:none}.term-panel-meta-bottom{border-top:.3px solid #aaa}.term-panel table{height:70mm;min-height:70mm;max-height:70mm;flex:0 0 70mm;font-family:"Times New Roman",serif;font-size:12pt;table-layout:fixed;border-collapse:collapse}.term-panel thead{height:9mm}.term-panel tbody tr{height:5mm;max-height:5mm}.term-panel th,.term-panel td{height:5mm;max-height:5mm;padding:.15mm .12mm;text-align:center;overflow:hidden;line-height:1;font-family:"Times New Roman",serif;font-size:12pt}.term-panel th:first-child,.term-panel td:first-child{text-align:left;width:36mm;white-space:nowrap}.term-panel .director-sign{height:8mm;min-height:8mm;max-height:8mm;flex:0 0 8mm}.term-panel .director-sign div{height:3mm}.term-panel .term-date{height:6mm;min-height:6mm;max-height:6mm;flex:0 0 6mm;margin-top:1mm}.term-panel .mfd{font-weight:800}.director-sign{text-align:center;font-size:11pt;margin-top:1mm;font-family:"Times New Roman",serif}.director-sign div{height:3mm;border-bottom:.5px solid #222;margin:0 4mm}.term-date{text-align:center;font-size:11pt;margin-top:0;font-family:"Times New Roman",serif}.sigs{display:flex;justify-content:space-around;gap:8mm;margin-top:2mm;break-inside:avoid;font-family:"Times New Roman",serif;font-size:11pt}.sig{flex:1;text-align:center;font-size:11pt}.sig b{display:block;min-height:5mm;white-space:nowrap;font-size:11pt}.sig-lines{display:flex;flex-direction:column;gap:1mm}.sig-line{height:5mm;border-bottom:.6px solid #222}.sig span{display:block;padding-top:1mm;font-weight:600;font-size:11pt}.page{width:297mm;height:210mm;padding:0!important;margin:0!important;overflow:hidden;font-family:"Times New Roman",serif}.page .sl,.page .s4{font-family:"Times New Roman",serif!important;font-size:10pt!important}.page .sl{font-weight:400!important}.page .s0{font-weight:400!important}.page .s4{font-weight:700!important;text-transform:uppercase!important}.page .doc-title{font-family:"Times New Roman",serif!important;font-size:10pt!important;font-weight:700!important}.page .term-panel table,.page .term-panel th,.page .term-panel td{font-family:"Times New Roman",serif!important;font-size:8pt!important}.page .term-panel-meta,.page .term-panel-meta-top,.page .term-panel-meta-bottom{font-family:"Times New Roman",serif!important;font-size:8pt!important}.page .personal-grid,.page .sigs,.page .sig,.page .sig b,.page .sig span,.page .director-sign,.page .term-date{font-family:"Times New Roman",serif!important;font-size:8pt!important}',win);
 return true;
}
function handles(id){
 if(id==='mp-print-area')return special(window.gv('mp-cls'));
 if(id==='pt-print-area')return special(window.gv('pt-cls'));
 if(id==='pg-print-area')return special(window.gv('pg-cls'));
 if(id==='ter-print-area'){const b=$('ter-lista')&&$('ter-lista').querySelector('.btn-ter.active');return !!b&&termClassAllowed(b.dataset.classe);}
 return false;
}
function exportHTMLExcel(id){
 const el=$(id);if(!el||!el.innerHTML.trim()){toast('Não há documento carregado para exportar.','warning');return false;}
 const clone=el.cloneNode(true);
 const originals=[el,...el.querySelectorAll('*')],copies=[clone,...clone.querySelectorAll('*')];
 originals.forEach((node,i)=>{const target=copies[i];if(!target)return;try{const cs=getComputedStyle(node);let css='';for(let k=0;k<cs.length;k++){const prop=cs[k];if(/^(display|position|box-sizing|width|min-width|max-width|height|min-height|max-height|margin|padding|border|border-collapse|border-spacing|font|font-family|font-size|font-weight|font-style|line-height|text-align|vertical-align|white-space|word-break|overflow-wrap|background|background-color|color|page-break|break-|flex|grid|transform|writing-mode)/.test(prop))css+=prop+':'+cs.getPropertyValue(prop)+';';}target.setAttribute('style',(target.getAttribute('style')||'')+';'+css);}catch(e){}});
 clone.querySelectorAll('.no-print,.btn,button').forEach(x=>x.remove());
 const title=(id==='pt-print-area'?'Pauta_Trimestral':id==='pg-print-area'?'Pauta_Geral':id==='ter-print-area'?'Termo_Frequencia':'Documento')+'_'+String(S().ano||'').replace('/','_');
 const mg=S().margens||{},orientation=id==='pt-print-area'?'landscape':'portrait';const html='<!doctype html><html><head><meta charset="utf-8"><title></title><style>@page{size:A4 '+orientation+';margin:0}html,body{margin:0;padding:0;background:#fff;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{padding:'+(mg.top||'10mm')+' '+(mg.right||'10mm')+' '+(mg.bot||'10mm')+' '+(mg.left||'10mm')+'}.print-zone{width:100%}table{border-collapse:collapse;max-width:100%}img{max-width:100%;object-fit:contain}</style></head><body>'+clone.outerHTML+'</body></html>';
 const blob=new Blob(['\ufeff',html],{type:'application/vnd.ms-excel;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=title+'.xls';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);return true;
}
function exportExcel(id){
 if(handles(id)){
  exportingExcel=true;
  const run=id==='mp-print-area'?printMini(null):id==='pt-print-area'?printPT(null):id==='pg-print-area'?printFinal(null):printTerm(null);
  Promise.resolve(run).catch(e=>{console.error(e);toast('Falha ao exportar: '+(e.message||e));}).finally(()=>{exportingExcel=false;});return true;
 }
 return exportHTMLExcel(id);
}
function print(id){
 const w=window.open('','_blank','width=1280,height=900');
 if(!w){toast('Permita janelas pop-up para imprimir.');return true;}
 if(id==='mp-print-area'){printMini(w).catch(e=>{console.error(e);abortPrint(w,'Falha ao preparar a Mini-Pauta: '+(e.message||e));});return true;}
 if(id==='pt-print-area'){printPT(w).catch(e=>{console.error(e);abortPrint(w,'Falha ao preparar a Pauta Trimestral: '+(e.message||e));});return true;}
 if(id==='pg-print-area'){printFinal(w).catch(e=>{console.error(e);abortPrint(w,'Falha ao preparar a Pauta Final: '+(e.message||e));});return true;}
 if(id==='ter-print-area'){printTerm(w).catch(e=>{console.error(e);abortPrint(w,'Falha ao preparar o Termo de Frequência: '+(e.message||e));});return true;}
 w.close();return false;
}
window.SGEPrint78={handles:handles,print:print,exportExcel:exportExcel};
console.log('[SGE-PRINT-78] Modelos oficiais de Termos 7.ª/8.ª/9.ª e EJA carregados.');
})();