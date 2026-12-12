/* SGE Escolar — Estatística segundo o modelo oficial da pauta Excel.
   Aplica-se apenas a 7.ª/8.ª Classes. Usa os dados actuais do IndexedDB/Supabase. */
(function(){
'use strict';
const $=id=>document.getElementById(id),S=()=>window.S||{},CL=new Set(['7','8']);
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sex=a=>String(a.sexo||a.genero||'').toUpperCase().startsWith('F')?'F':'M';
const disciplines=a=>(window.discs?window.discs(a):(window.DISC_BASE||[])).slice(0,12);
const note=(ns,a,d,tri)=>window.getN?window.getN(ns,a.id,d,S().ano):{};
const obs=a=>String(a.observacao||a['observação']||a.obs||a.situacao||a['situação']||'').toLowerCase();
const fmt=n=>n==null||!Number.isFinite(Number(n))?'':Number(n).toFixed(2);
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const median=a=>{const x=a.slice().sort((p,q)=>p-q);return !x.length?null:x.length%2?x[(x.length-1)/2]:(x[x.length/2-1]+x[x.length/2])/2;};
function age(a){if(window.idade){const n=Number(window.idade(a.dnasc));if(Number.isFinite(n)&&n>0)return n;}if(!a.dnasc)return null;const d=new Date(a.dnasc);if(Number.isNaN(d.getTime()))return null;const t=new Date();let n=t.getFullYear()-d.getFullYear();if(t.getMonth()<d.getMonth()||(t.getMonth()===d.getMonth()&&t.getDate()<d.getDate()))n--;return n;}
function disability(a){const keys=['deficiencia','deficiência','nee','necessidadeEducativaEspecial','necessidade_educativa_especial','tipoDeficiencia','tipo_deficiencia'];for(const k of keys){const v=a[k];if(v&&String(v).trim()&&String(v).toLowerCase()!=='não tem')return String(v).trim();}return '';}
function getMfd(n){return window.calcMFD?window.calcMFD(n.mt1,n.mt2,n.mt3):null;}
function normalizeStatus(v){const x=String(v||'').toUpperCase();if(x.includes('FALEC'))return 'FALECIDO';if(x.includes('TRANSFER'))return 'TRANSFERIDO';if(x.includes('DESIST'))return 'DESISTIDO';if(x.includes('NÃO TRANSITA')||x.includes('NAO TRANSITA'))return 'NÃO TRANSITA';if(x.includes('TRANSITA'))return 'TRANSITA';return 'NÃO TRANSITA';}
function status(a,vals,tri,dd,notas){
 const o=obs(a);if(o.includes('falec'))return 'FALECIDO';if(o.includes('transfer'))return 'TRANSFERIDO';if(o.includes('desist'))return 'DESISTIDO';
 if(a._desistidoTri&&Number(a._desistidoTri)<=tri)return 'DESISTIDO';
 for(let t=1;t<=tri;t++){let missing=0;dd.forEach(d=>{const n=note(notas,a,d,t);if(n['mt'+t]==null&&n['mac'+t]==null)missing++;});if(missing>=dd.length)return 'DESISTIDO';}
 if(vals.filter(v=>v==null).length>=5)return 'DESISTIDO';
 return vals.some(v=>v==null||v<10)?'NÃO TRANSITA':'TRANSITA';
}
function makeData(){
 const d=window._estDataAtual;if(!d||!Array.isArray(d.alunos)||!Array.isArray(d.notas))return null;
 const selectedClass=$('est-cls')?.value||'',selectedTurma=$('est-trm')?.value||'';
 if(selectedClass&&!CL.has(String(selectedClass)))return null;
 let alunos=d.alunos.filter(a=>CL.has(String(a.classe)));
 if(selectedClass)alunos=alunos.filter(a=>String(a.classe)===String(selectedClass));
 if(selectedTurma)alunos=alunos.filter(a=>String(a.turma)===String(selectedTurma));
 if(!alunos.length)return null;
 const notas=d.notas,dd=disciplines(alunos[0]);
 const classes=new Set(alunos.map(a=>String(a.classe)+'_'+String(a.turma)));
 const sexTotals={M:alunos.filter(a=>sex(a)==='M').length,F:alunos.filter(a=>sex(a)==='F').length};
 const ages=Array.from({length:19},(_,i)=>i+5),ageStats={};
 ages.forEach(n=>ageStats[n]={M:0,F:0});ageStats['24+']={M:0,F:0};
 alunos.forEach(a=>{const n=age(a);if(n==null)return;const k=n>=24?'24+':n>=5?String(n):null;if(k)ageStats[k][sex(a)]++;});
 const disabilityCats=['Auditiva','Visual','Motora','Transtorno de Espetro Autista','Altas Habilidades','Intelectuais'];
 const disStats=disabilityCats.map(label=>{let M=0,F=0;alunos.forEach(a=>{const v=disability(a).toLowerCase();if(v.includes(label.toLowerCase()))sex(a)==='F'?F++:M++;});return {label,M,F};});
 const hasDefField=a=>['deficiencia','deficiência','nee','necessidadeEducativaEspecial','necessidade_educativa_especial','tipoDeficiencia','tipo_deficiencia'].some(k=>a[k]!=null);
 const hasDisabilityField=alunos.some(hasDefField),missingDisabilityData=alunos.some(a=>!hasDefField(a));
 const neeCount=alunos.filter(a=>!!disability(a)).length;
 const triStats=[1,2,3].map(tri=>{
  const totals={TRANSITA:{M:0,F:0},'NÃO TRANSITA':{M:0,F:0},DESISTIDO:{M:0,F:0},FALECIDO:{M:0,F:0},TRANSFERIDO:{M:0,F:0}};
  alunos.forEach(a=>{const vals=dd.map(d=>{const n=note(notas,a,d,tri);return n['mt'+tri]==null?null:Number(n['mt'+tri]);});const ob=obs(a),st=tri===3?(ob.includes('falec')?'FALECIDO':ob.includes('transfer')?'TRANSFERIDO':ob.includes('desist')?'DESISTIDO':normalizeStatus(window.calcSit?window.calcSit(a,notas,S().ano):status(a,vals,tri,dd,notas))):status(a,vals,tri,dd,notas);if(totals[st])totals[st][sex(a)]++;});
  const evM=totals.TRANSITA.M+totals['NÃO TRANSITA'].M,evF=totals.TRANSITA.F+totals['NÃO TRANSITA'].F;
  const enrolledM=evM+totals.DESISTIDO.M+totals.FALECIDO.M,enrolledF=evF+totals.DESISTIDO.F+totals.FALECIDO.F;
  return {tri,totals,evaluated:{M:evM,F:evF},enrolled:{M:enrolledM,F:enrolledF},
   success:{M:evM?totals.TRANSITA.M/evM:0,F:evF?totals.TRANSITA.F/evF:0},
   failure:{M:evM?totals['NÃO TRANSITA'].M/evM:0,F:evF?totals['NÃO TRANSITA'].F/evF:0},
   yield:{M:enrolledM?totals.TRANSITA.M/enrolledM:0,F:enrolledF?totals.TRANSITA.F/enrolledF:0},
   abandonment:{M:enrolledM?totals.DESISTIDO.M/enrolledM:0,F:enrolledF?totals.DESISTIDO.F/enrolledF:0}};
 });
 const byTri=[1,2,3].map(tri=>dd.map(disc=>{
  const vals=[],pos={M:0,F:0},neg={M:0,F:0},evals={M:0,F:0};
  alunos.forEach(a=>{const n=note(notas,a,disc,tri),v=n['mt'+tri]==null?null:Number(n['mt'+tri]);if(v==null)return;vals.push(v);evals[sex(a)]++;if(v>=10)pos[sex(a)]++;else neg[sex(a)]++;});
  return {disc,pos,neg,evals,average:avg(vals),median:median(vals),achievement:{M:evals.M?pos.M/evals.M:0,F:evals.F?pos.F/evals.F:0}};
 }));
 return {alunos,notas,dd,classes,ages,ageStats,disStats,hasDisabilityField,missingDisabilityData,neeCount,sexTotals,triStats,byTri};
}
async function getTeacherMap(d){
 const c=$('est-cls')?.value||'',t=$('est-trm')?.value||'';
 if(!c||!t||!window._sgeGetMiniPautaTeachers)return {};
 const cache=window._sgeStatsTeacherCache||{},key=String(S().ano||'')+'_'+c+'_'+t;
 if(cache[key])return await cache[key];
 const pending=Promise.all(d.dd.map(async disc=>{
  try{const list=await window._sgeGetMiniPautaTeachers(c,t,disc);return [disc,(list||[]).map(x=>x.nome).filter(Boolean).join('; ')||'Não identificado no horário'];}
  catch(e){return [disc,'Não identificado no horário'];}
 })).then(pairs=>Object.fromEntries(pairs));
 cache[key]=pending;window._sgeStatsTeacherCache=cache;
 const resolved=await pending;cache[key]=resolved;return resolved;
}
function disciplineTotal(d,tri){
 const vals=[],pos={M:0,F:0},neg={M:0,F:0},evals={M:0,F:0};
 d.alunos.forEach(a=>d.dd.forEach(disc=>{const n=note(d.notas,a,disc,tri),v=n['mt'+tri]==null?null:Number(n['mt'+tri]);if(v==null)return;vals.push(v);evals[sex(a)]++;if(v>=10)pos[sex(a)]++;else neg[sex(a)]++;}));
 return {pos,neg,evals,average:avg(vals),median:median(vals),achievement:{M:evals.M?pos.M/evals.M:0,F:evals.F?pos.F/evals.F:0}};
}
const pct=n=>Math.round(n*100)+'%';
function buildHtml(d,teachers){
 const st=S(),cl=$('est-cls')?.value||'',tr=$('est-trm')?.value||'',turnos=[...new Set(d.alunos.map(a=>a.periodo).filter(Boolean))].join(', ')||'—';
 const ageHeads=d.ages.concat(['24+']).map(n=>'<th colspan="2">'+n+(n==='24+'?' anos ou mais':' anos')+'</th>').join('');
 const ageSub=d.ages.concat(['24+']).map(()=>'<th>M</th><th>F</th>').join('');
 const ageRow=d.ages.concat(['24+']).map(n=>'<td>'+d.ageStats[n].M+'</td><td>'+d.ageStats[n].F+'</td>').join('');
 const ageTable='<table><thead><tr><th rowspan="2">MATRÍCULA INICIAL</th><th rowspan="2">Nº TURMAS</th><th rowspan="2">ALUNOS COM NEE</th><th colspan="2">MATRÍCULAS</th>'+ageHeads+'</tr><tr><th>MF</th><th>F</th>'+ageSub+'</tr></thead><tbody><tr><td>Alunos matriculados</td><td>'+d.classes.size+'</td><td>'+d.neeCount+'</td><td>'+d.sexTotals.M+'</td><td>'+d.sexTotals.F+'</td>'+ageRow+'</tr></tbody></table>';
 const disTable='<table><thead><tr><th colspan="4">NÚMERO DE ALUNOS COM DEFICIÊNCIA</th></tr><tr><th>ALUNOS COM DEFICIÊNCIA</th><th>MASCULINO</th><th>FEMININO</th><th>TOTAL</th></tr></thead><tbody>'+d.disStats.map(x=>'<tr><td>'+esc(x.label)+'</td><td>'+x.M+'</td><td>'+x.F+'</td><td>'+(x.M+x.F)+'</td></tr>').join('')+'</tbody></table>'+
  (!d.hasDisabilityField?'<p class="note">O cadastro actual de alunos ainda não disponibiliza registos de deficiência/NEE. Os indicadores foram mantidos no modelo, mas não são inventados nem preenchidos com estimativas.</p>':(d.missingDisabilityData?'<p class="note">Existem alunos sem o campo de deficiência/NEE preenchido. Actualize os respectivos registos para completar estes indicadores.</p>':''));
 const rows=d.triStats.map(x=>{
  const t=x.totals;
  return '<tr><td>'+['','I','II','III'][x.tri]+' TRIMESTRE</td>'+
  ['TRANSITA','NÃO TRANSITA','DESISTIDO','FALECIDO','TRANSFERIDO'].map(k=>'<td>'+t[k].M+'</td><td>'+t[k].F+'</td>').join('')+
  '<td>'+x.evaluated.M+'</td><td>'+x.evaluated.F+'</td><td>'+x.enrolled.M+'</td><td>'+x.enrolled.F+'</td>'+
  '<td>'+pct(x.success.M)+'</td><td>'+pct(x.success.F)+'</td><td>'+pct(x.failure.M)+'</td><td>'+pct(x.failure.F)+'</td><td>'+pct(x.yield.M)+'</td><td>'+pct(x.yield.F)+'</td><td>'+pct(x.abandonment.M)+'</td><td>'+pct(x.abandonment.F)+'</td></tr>';
 }).join('');
 const perfTable='<table><thead><tr><th rowspan="2">TRIMESTRE</th><th colspan="2">C/APROV.</th><th colspan="2">S/APROV.</th><th colspan="2">DESISTIDOS</th><th colspan="2">FALECIDOS</th><th colspan="2">TRANSFERIDOS (SAÍDA)</th><th colspan="2">AVALIADOS</th><th colspan="2">MATRICULADOS</th><th colspan="2">% C/APROV.</th><th colspan="2">% S/APROV.</th><th colspan="2">% REND.</th><th colspan="2">% ABANDONO</th></tr><tr>'+Array(11).fill('<th>M</th><th>F</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>';
 const disciplineTables=d.byTri.map((rows,i)=>{const z=disciplineTotal(d,i+1);return '<div class="subhead">'+['I','II','III'][i]+' TRIMESTRE</div><table><thead><tr><th>DISCIPLINA</th><th>PROFESSOR(A)</th><th colspan="2">POSITIVAS</th><th colspan="2">NEGATIVAS</th><th colspan="2">AVALIADOS</th><th>MÉDIA</th><th>MEDIANA</th><th colspan="2">APROVEITAMENTO</th></tr><tr><th></th><th></th><th>MF</th><th>F</th><th>MF</th><th>F</th><th>MF</th><th>F</th><th></th><th></th><th>MF</th><th>F</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x.disc)+'</td><td>'+esc((teachers&&teachers[x.disc])||'—')+'</td><td>'+x.pos.M+'</td><td>'+x.pos.F+'</td><td>'+x.neg.M+'</td><td>'+x.neg.F+'</td><td>'+x.evals.M+'</td><td>'+x.evals.F+'</td><td>'+(x.average==null?'':x.average.toFixed(2))+'</td><td>'+(x.median==null?'':x.median.toFixed(2))+'</td><td>'+pct(x.achievement.M)+'</td><td>'+pct(x.achievement.F)+'</td></tr>').join('')+'<tr><th>TOTAL GERAL</th><th></th><th>'+z.pos.M+'</th><th>'+z.pos.F+'</th><th>'+z.neg.M+'</th><th>'+z.neg.F+'</th><th>'+z.evals.M+'</th><th>'+z.evals.F+'</th><th>'+(z.average==null?'':z.average.toFixed(2))+'</th><th>'+(z.median==null?'':z.median.toFixed(2))+'</th><th>'+pct(z.achievement.M)+'</th><th>'+pct(z.achievement.F)+'</th></tr></tbody></table>';}).join('');
 const summary='<table><thead><tr><th rowspan="2">DISCIPLINA</th><th colspan="2">I TRIMESTRE</th><th colspan="2">II TRIMESTRE</th><th colspan="2">III TRIMESTRE</th></tr><tr><th>POSITIVAS</th><th>NEGATIVAS</th><th>POSITIVAS</th><th>NEGATIVAS</th><th>POSITIVAS</th><th>NEGATIVAS</th></tr></thead><tbody>'+d.dd.map((disc,i)=>'<tr><td>'+esc(disc)+'</td>'+d.byTri.map(rows=>'<td>'+(rows[i].pos.M+rows[i].pos.F)+'</td><td>'+(rows[i].neg.M+rows[i].neg.F)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const logo=st.insignia?'<img src="'+esc(st.insignia)+'" style="height:17mm;position:absolute;left:2mm;top:1mm">':'';
 const header='<div class="report-head">'+logo+'<div>'+[st.cab1,st.cab2,st.cab3,st.cab4,st.cab5].filter(Boolean).map(x=>'<div>'+esc(x)+'</div>').join('')+'</div><h2>ESTATÍSTICA ESCOLAR</h2><p>ANO LECTIVO: '+esc(st.ano||'')+' · '+(cl?esc(cl)+'ª CLASSE':'7.ª E 8.ª CLASSES')+' · '+(tr?'TURMA '+esc(tr):'TODAS AS TURMAS')+' · TURNO: '+esc(turnos)+'</p></div>';
 return '<div id="est-modelo-78"><div class="report-title">MODELO ESTATÍSTICO OFICIAL — 7.ª E 8.ª CLASSES</div><div class="report-block">'+header+'<h3>MATRÍCULA INICIAL</h3>'+ageTable+'<h3>NÚMERO DE ALUNOS COM DEFICIÊNCIA</h3>'+disTable+'</div><div class="report-block">'+header+'<h3>MATRÍCULA E APROVEITAMENTO</h3>'+perfTable+'</div><div class="report-block">'+header+'<h3>ESTATÍSTICAS POR DISCIPLINA</h3>'+disciplineTables+'<h3>RESUMO COMPARATIVO POR DISCIPLINA</h3>'+summary+'</div></div>';
}
async function render(){
 const host=$('tab-estatistica');if(!host)return;
 const d=makeData(),old=$('est-modelo-78');
 if(!d){if(old)old.remove();return;}
 const teachers=await getTeacherMap(d),html=buildHtml(d,teachers);
 if(old){old.outerHTML=html;return;}
 const bar=host.querySelector('.fbar');if(bar)bar.insertAdjacentHTML('afterend',html);
 const style=document.createElement('style');style.id='est-modelo-78-css';
 style.textContent='#est-modelo-78{margin:12px 0;color:#111;background:#fff;padding:12px;border:1px solid #cbd5e1;border-radius:8px}#est-modelo-78 .report-title{text-align:center;font-weight:800;margin:0 0 10px}#est-modelo-78 .report-head{text-align:center;position:relative;border-bottom:1px solid #333;padding:0 20mm 3mm;margin-bottom:4mm;font-size:9px}#est-modelo-78 .report-head h2{font-size:14px;margin:4px 0}#est-modelo-78 .report-head p{font-weight:700}#est-modelo-78 h3{font-size:11px;text-align:center;margin:12px 0 5px;border-bottom:1px solid #333;padding-bottom:3px}#est-modelo-78 .subhead{font-size:10px;font-weight:800;margin:8px 0 3px}#est-modelo-78 table{width:100%;border-collapse:collapse;font-size:9px;margin-bottom:8px}#est-modelo-78 th,#est-modelo-78 td{border:1px solid #555;padding:3px;text-align:center}#est-modelo-78 th{background:#e5e7eb}#est-modelo-78 td:first-child{text-align:left}#est-modelo-78 .note{font-size:10px;color:#7c2d12;margin:4px 0}@media print{#est-modelo-78{border:0;padding:0;margin:0}#est-modelo-78 .report-block{page-break-after:always;break-after:page}#est-modelo-78 .report-block:last-child{page-break-after:auto}#est-modelo-78 table{font-size:6px}#est-modelo-78 th,#est-modelo-78 td{padding:1px}}';
 document.head.appendChild(style);
}
function aoaSheet(X,rows,widths){
 const ws=X.utils.aoa_to_sheet(rows);if(widths)ws['!cols']=widths.map(w=>({wch:w}));return ws;
}
async function exportExcel(){
 const d=makeData(),X=window.XLSX;if(!d||!X){if(!X)toast('Biblioteca XLSX não disponível.');return false;}
 const teachers=await getTeacherMap(d);
 const wb=X.utils.book_new(),st=S(),rows1=[];
 rows1.push(['ESTATÍSTICA ESCOLAR — MATRÍCULA INICIAL']);rows1.push([st.cab1||'',st.cab2||'',st.cab3||'',st.cab4||'',st.cab5||'']);rows1.push(['Ano Lectivo',st.ano||'','Nº de Turmas',d.classes.size,'Alunos',d.alunos.length]);rows1.push(['MATRÍCULA INICIAL','Nº TURMAS','ALUNOS COM NEE','MATRÍCULAS','','5 anos','','6 anos','','7 anos','','8 anos','','9 anos','','10 anos','','11 anos','','12 anos','','13 anos','','14 anos','','15 anos','','16 anos','','17 anos','','18 anos','','19 anos','','20 anos','','21 anos','','22 anos','','23 anos','','24+','']);
 rows1.push(['','','','MF','F',...Array.from({length:20},()=>['MF','F']).flat()]);
 rows1.push(['Alunos matriculados',d.classes.size,d.neeCount,d.sexTotals.M,d.sexTotals.F,...d.ages.concat(['24+']).flatMap(n=>[d.ageStats[n].M,d.ageStats[n].F])]);
 X.utils.book_append_sheet(wb,aoaSheet(X,rows1,[22,12,18,10,10,...Array(40).fill(8)]),'Matrícula Inicial');
 const rows2=[['NÚMERO DE ALUNOS COM DEFICIÊNCIA'],['Categoria','Masculino','Feminino','Total'],...d.disStats.map(x=>[x.label,x.M,x.F,x.M+x.F])];
 rows2.push([]);rows2.push([!d.hasDisabilityField?'Nota: não existem registos de deficiência/NEE no cadastro actual.':(d.missingDisabilityData?'Nota: alguns alunos ainda não têm o campo de deficiência/NEE preenchido.':'Registos de deficiência/NEE preenchidos.')]);
 X.utils.book_append_sheet(wb,aoaSheet(X,rows2,[38,16,16,12]),'Deficiência');
 const rows3=[['MATRÍCULA E APROVEITAMENTO'],['Trimestre','C/Aprov. M','C/Aprov. F','S/Aprov. M','S/Aprov. F','Desistidos M','Desistidos F','Falecidos M','Falecidos F','Transferidos M','Transferidos F','Avaliados M','Avaliados F','Matriculados M','Matriculados F','% c/aprov. M','% c/aprov. F','% s/aprov. M','% s/aprov. F','% rendimento M','% rendimento F','% abandono M','% abandono F']];
 d.triStats.forEach(x=>{const t=x.totals;rows3.push([x.tri+'º Trimestre',t.TRANSITA.M,t.TRANSITA.F,t['NÃO TRANSITA'].M,t['NÃO TRANSITA'].F,t.DESISTIDO.M,t.DESISTIDO.F,t.FALECIDO.M,t.FALECIDO.F,t.TRANSFERIDO.M,t.TRANSFERIDO.F,x.evaluated.M,x.evaluated.F,x.enrolled.M,x.enrolled.F,...[x.success.M,x.success.F,x.failure.M,x.failure.F,x.yield.M,x.yield.F,x.abandonment.M,x.abandonment.F].map(v=>Math.round(v*100)/100)]);});
 const ws3=aoaSheet(X,rows3,[18,...Array(22).fill(14)]);for(let r=2;r<rows3.length;r++)for(let c=15;c<=22;c++){const a=X.utils.encode_cell({r,c});if(ws3[a])ws3[a].z='0%';}X.utils.book_append_sheet(wb,ws3,'Matrícula e Aproveitamento');
 const rows4=[['ESTATÍSTICAS POR DISCIPLINA'],['Trimestre','Disciplina','Professor(a)','Positivas M','Positivas F','Negativas M','Negativas F','Avaliados M','Avaliados F','Média','Mediana','Aproveitamento M','Aproveitamento F']];
 d.byTri.forEach((arr,i)=>{arr.forEach(x=>rows4.push([(i+1)+'º Trimestre',x.disc,teachers[x.disc]||'',x.pos.M,x.pos.F,x.neg.M,x.neg.F,x.evals.M,x.evals.F,x.average,x.median,x.achievement.M,x.achievement.F]));const z=disciplineTotal(d,i+1);rows4.push([(i+1)+'º Trimestre','TOTAL GERAL','',z.pos.M,z.pos.F,z.neg.M,z.neg.F,z.evals.M,z.evals.F,z.average,z.median,z.achievement.M,z.achievement.F]);});
 const ws4=aoaSheet(X,rows4,[18,26,30,...Array(10).fill(14)]);for(let r=2;r<rows4.length;r++)for(let c=11;c<=12;c++){const a=X.utils.encode_cell({r,c});if(ws4[a])ws4[a].z='0%';}X.utils.book_append_sheet(wb,ws4,'Por Disciplina');
 const rows5=[['RESUMO COMPARATIVO POR DISCIPLINA'],['Disciplina','T1 Positivas','T1 Negativas','T2 Positivas','T2 Negativas','T3 Positivas','T3 Negativas']];
 d.dd.forEach((disc,i)=>rows5.push([disc,...d.byTri.flatMap(arr=>[arr[i].pos.M+arr[i].pos.F,arr[i].neg.M+arr[i].neg.F])]));
 X.utils.book_append_sheet(wb,aoaSheet(X,rows5,[28,15,15,15,15,15,15]),'Estat. Resumo');
 const rows6=[['DADOS PARA GRÁFICOS'],['Indicador','T1','T2','T3'],['C/Aprov.',...d.triStats.map(x=>x.totals.TRANSITA.M+x.totals.TRANSITA.F)],['S/Aprov.',...d.triStats.map(x=>x.totals['NÃO TRANSITA'].M+x.totals['NÃO TRANSITA'].F)],['Desistidos',...d.triStats.map(x=>x.totals.DESISTIDO.M+x.totals.DESISTIDO.F)],['Falecidos',...d.triStats.map(x=>x.totals.FALECIDO.M+x.totals.FALECIDO.F)],['Transferidos',...d.triStats.map(x=>x.totals.TRANSFERIDO.M+x.totals.TRANSFERIDO.F)],[],['MÉDIAS POR DISCIPLINA'],['Disciplina','T1','T2','T3']];
 d.dd.forEach((disc,i)=>rows6.push([disc,...d.byTri.map(arr=>arr[i].average)]));
 X.utils.book_append_sheet(wb,aoaSheet(X,rows6,[28,14,14,14]),'Dados Gráficos');
 X.writeFile(wb,'estatistica_7a_8a_'+String(st.ano||'sge').replace('/','_')+'.xlsx');
 toast('Estatística exportada com '+wb.SheetNames.length+' folhas.','success');return true;
}
async function printReport(){
 const w=window.open('','_blank','width=1280,height=900');if(!w){toast('Permita janelas pop-up para imprimir.');return true;}
 const d=makeData();if(!d){w.close();return false;}
 const teachers=await getTeacherMap(d),html=buildHtml(d,teachers);
 const css='@page{size:A4 landscape;margin:7mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#111;font-size:6pt;margin:0}#est-modelo-78{padding:0}#est-modelo-78 .report-title{display:none}#est-modelo-78 .report-head{text-align:center;position:relative;border-bottom:1px solid #333;padding:0 20mm 2mm;margin-bottom:2mm;font-size:7pt}#est-modelo-78 .report-head h2{font-size:11pt;margin:2px}#est-modelo-78 .report-head p{font-weight:700}#est-modelo-78 h3{text-align:center;font-size:8pt;margin:3mm 0 1mm;border-bottom:1px solid #333;padding-bottom:1mm}#est-modelo-78 .subhead{font-size:7pt;font-weight:800;margin:2mm 0 1mm}#est-modelo-78 table{width:100%;border-collapse:collapse;font-size:5.5pt;margin-bottom:2mm}#est-modelo-78 th,#est-modelo-78 td{border:.5px solid #555;padding:1px;text-align:center}#est-modelo-78 th{background:#e5e7eb}#est-modelo-78 td:first-child{text-align:left}#est-modelo-78 .report-block{page-break-after:always;break-after:page}#est-modelo-78 .report-block:last-child{page-break-after:auto}#est-modelo-78 .note{font-size:6pt;color:#7c2d12}';
 w.document.open();w.document.write('<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>Estatística Escolar</title><style>'+css+'</style></head><body>'+html+'</body></html>');w.document.close();let printed=false;const doPrint=()=>{if(printed)return;printed=true;w.focus();w.print();};w.onload=()=>setTimeout(doPrint,350);setTimeout(()=>{if(w.document.readyState==='complete')doPrint();},900);w.onafterprint=()=>setTimeout(()=>{if(!w.closed)w.close();},120);return true;
}
function modelApplicable(){const d=makeData();return !!d;}
function clickHandler(e){
 const btn=e.target&&e.target.closest?e.target.closest('#btn-exp-excel-est,#btn-print-est'):null;if(!btn||!modelApplicable())return;
 e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
 if(btn.id==='btn-exp-excel-est')exportExcel().catch(e=>{console.error(e);toast('Falha ao exportar estatísticas: '+(e.message||e));});else printReport().catch(e=>{console.error(e);toast('Falha ao preparar impressão: '+(e.message||e));});
}
function init(){
 const tbody=$('est-tbody');if(tbody&&window.MutationObserver){const mo=new MutationObserver(()=>{setTimeout(render,250);setTimeout(render,800);setTimeout(render,1500);});mo.observe(tbody,{childList:true,subtree:true,characterData:true});}
 document.addEventListener('click',clickHandler,true);
 document.querySelectorAll('#est-cls,#est-trm,#est-tri').forEach(el=>el.addEventListener('change',()=>setTimeout(render,300)));
 setTimeout(render,500);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.SGEStats78={render:render,exportExcel:exportExcel,print:printReport};
console.log('[SGE-STATS-78] Modelo estatístico oficial carregado.');
})();