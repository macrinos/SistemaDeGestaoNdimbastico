(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=v=>String(v==null?'':v).replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const MODEL_LAYOUTS={
    '7':{kind:'transition',subjectColumns:4,labels:['MT1','MT2','MT3','MFD']},
    '8':{kind:'transition',subjectColumns:4,labels:['MT1','MT2','MT3','MFD']},
    '9':{kind:'exam',subjectColumns:5,labels:['MFD','NE / MEC','MFED','RECURSO','NOTA']},
    EJA1:{kind:'transition',subjectColumns:3,labels:['MT1','MT2','MFD']},
    EJA2:{kind:'exam',subjectColumns:5,labels:['MFD','NE / MEC','MFED','RECURSO','NOTA']}
  };
  function classRank(value){
    const v=String(value||'').toUpperCase();
    if(v==='EJA1')return 1001;
    if(v==='EJA2')return 1002;
    const n=parseInt(v,10);
    return Number.isFinite(n)?n:2000;
  }
  function compareGroups(a,b){
    return classRank(a.classe)-classRank(b.classe)||
      String(a.turma).localeCompare(String(b.turma),'pt',{numeric:true,sensitivity:'base'});
  }
  function periodOf(group){
    const dirs=Array.isArray(window.S?.directores)?window.S.directores:[];
    const dt=dirs.find(x=>String(x.classe)===String(group.classe)&&String(x.turma)===String(group.turma));
    const students=group.alunos||[];
    return String(dt?.periodo||dt?.turno||students.find(x=>x.periodo||x.turno)?.periodo||students.find(x=>x.turno)?.turno||'').trim();
  }
  function shiftKey(group){
    if(group.classe==='EJA1'||group.classe==='EJA2')return 'noite';
    const p=norm(periodOf(group));
    if(p.includes('manha'))return 'manha';
    if(p.includes('tarde'))return 'tarde';
    if(p.includes('noite'))return 'noite';
    return p||'sem-periodo';
  }
  function safeName(v){
    return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .replace(/[^a-zA-Z0-9._-]+/g,'_').replace(/^_+|_+$/g,'')||'Pauta';
  }
  let html2pdfLoadPromise=null,jsZipLoadPromise=null;
  async function loadPdfLibraries(withZip){
    if(typeof window.html2pdf!=='function'){
      if(!html2pdfLoadPromise){
        html2pdfLoadPromise=new Promise((resolve,reject)=>{
          let script=document.querySelector('script[data-sge-html2pdf]');
          if(script&&typeof window.html2pdf==='function'){resolve();return;}
          if(script){script.remove();script=null;}
          if(!script){script=document.createElement('script');script.src='https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';script.async=true;script.dataset.sgeHtml2pdf='true';}
          script.addEventListener('load',()=>typeof window.html2pdf==='function'?resolve():reject(new Error('html2pdf carregado sem disponibilizar a função.')),{once:true});
          script.addEventListener('error',()=>reject(new Error('Não foi possível carregar html2pdf. Verifique a ligação à Internet.')),{once:true});
          if(!script.isConnected)document.head.appendChild(script);
        }).catch(error=>{html2pdfLoadPromise=null;throw error;});
      }
      await html2pdfLoadPromise;
    }
    if(typeof window.html2pdf!=='function')throw new Error('A biblioteca html2pdf não está disponível.');
    if(withZip&&typeof window.JSZip!=='function'){
      if(!jsZipLoadPromise){
        jsZipLoadPromise=new Promise((resolve,reject)=>{
          let script=document.querySelector('script[data-sge-jszip]');
          if(script&&typeof window.JSZip==='function'){resolve();return;}
          if(script){script.remove();script=null;}
          if(!script){script=document.createElement('script');script.src='https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';script.async=true;script.dataset.sgeJszip='true';}
          script.addEventListener('load',()=>typeof window.JSZip==='function'?resolve():reject(new Error('JSZip carregado sem disponibilizar a função.')),{once:true});
          script.addEventListener('error',()=>reject(new Error('Não foi possível carregar JSZip. Verifique a ligação à Internet.')),{once:true});
          if(!script.isConnected)document.head.appendChild(script);
        }).catch(error=>{jsZipLoadPromise=null;throw error;});
      }
      await jsZipLoadPromise;
    }
    if(withZip&&typeof window.JSZip!=='function')throw new Error('A biblioteca JSZip não está disponível.');
  }
  function allGroups(alunos){
    const map=new Map();
    (Array.isArray(alunos)?alunos:[]).forEach(a=>{
      if(!a||a.classe==null||a.turma==null||!String(a.classe).trim()||!String(a.turma).trim())return;
      const key=String(a.classe)+'\u0000'+String(a.turma);
      if(!map.has(key))map.set(key,{classe:String(a.classe),turma:String(a.turma),alunos:[]});
      map.get(key).alunos.push(a);
    });
    return [...map.values()].map(g=>{
      g.alunos=typeof window.sgeOrdenarAlunosPorLista==='function'
        ?window.sgeOrdenarAlunosPorLista(g.alunos.slice()):g.alunos.slice();
      return g;
    }).sort(compareGroups);
  }
  function sequenceGroups(groups){
    const counters=new Map(),result=new Map();
    groups.slice().sort(compareGroups).forEach(g=>{
      const shift=shiftKey(g),next=(counters.get(shift)||0)+1;
      counters.set(shift,next);
      result.set(g.classe+'\u0000'+g.turma,next);
    });
    return result;
  }
  async function renderGroup(group,sequence){
    const c=$('pg-cls'),t=$('pg-trm');
    if(!c||!t)throw new Error('Filtros da Pauta Geral não encontrados.');
    if(!window.S)throw new Error('As definições do SGE ainda não estão carregadas.');
    window.S.pautaNumero=String(sequence);
    c.value=group.classe;
    c.dispatchEvent(new Event('change',{bubbles:true}));
    const deadline=Date.now()+7000;
    while(!Array.from(t.options||[]).some(o=>String(o.value)===group.turma)&&Date.now()<deadline)await wait(50);
    if(!Array.from(t.options||[]).some(o=>String(o.value)===group.turma))
      throw new Error('A turma '+group.turma+' não ficou disponível na classe '+group.classe+'.');
    t.value=group.turma;
    if(typeof window.loadPG!=='function')throw new Error('O carregamento da Pauta Geral não está disponível.');
    await window.loadPG();
    const area=$('pg-print-area');
    const rows=area?.querySelectorAll('tbody tr')||[];
    if(!area||rows.length!==group.alunos.length)
      throw new Error('A pauta carregou '+rows.length+' linhas para '+group.alunos.length+' alunos. Exportação cancelada para evitar omissões.');
  }
  function setText(el,text){if(el)el.textContent=text;}
  function addProcessColumn(table,students){
    const head=table.tHead,body=table.tBodies[0];
    if(!head||!body)throw new Error('O modelo da pauta não contém cabeçalho e lista de alunos.');
    const firstHead=head.rows[0]?.cells[0];
    if(!firstHead)throw new Error('Não foi encontrada a coluna de numeração dos alunos.');
    const procHead=document.createElement('th');
    procHead.rowSpan=Math.max(1,head.rows.length);
    procHead.textContent='N.º DE PROC';
    procHead.style.cssText=firstHead.style.cssText+';min-width:18mm;width:18mm';
    firstHead.after(procHead);
    Array.from(body.rows).forEach((row,i)=>{
      const cell=document.createElement('td');
      cell.textContent=String(students[i]?.processo||'');
      cell.style.cssText='border:1px solid #777;text-align:center;padding:1px 2px;font-family:Arial,sans-serif;font-size:14pt;white-space:nowrap;';
      row.cells[0]?.after(cell);
    });
  }
  function applyExamColumns(table,discCount){
    const head=table.tHead,body=table.tBodies[0];
    const top=head?.rows[0],sub=head?.rows[1];
    if(!top||!sub||!body)throw new Error('Estrutura de cabeçalho de exame incompatível com o modelo oficial.');
    const subjectHeads=Array.from(top.cells).filter(cell=>Number(cell.colSpan||1)>1);
    if(subjectHeads.length!==discCount)throw new Error('O modelo de exame exige '+discCount+' disciplinas; foram encontradas '+subjectHeads.length+'.');
    subjectHeads.forEach(cell=>cell.colSpan=5);
    const subCells=Array.from(sub.cells);
    for(let d=subjectHeads.length-1;d>=0;d--){
      const anchor=subCells[d*4+3];
      if(!anchor)throw new Error('Não foi possível mapear as colunas de exame da disciplina '+(d+1)+'.');
      const noteHead=document.createElement('th');
      noteHead.textContent='NOTA';
      noteHead.style.cssText=anchor.style.cssText;
      anchor.after(noteHead);
    }
    Array.from(sub.cells).forEach((cell,i)=>{cell.textContent=['MFD','NE / MEC','MFED','RECURSO','NOTA'][i%5];});
    Array.from(body.rows).forEach(row=>{
      const cells=Array.from(row.cells);
      for(let d=subjectHeads.length-1;d>=0;d--){
        const mfed=cells[3+d*4+2],resource=cells[3+d*4+3];
        if(!mfed||!resource)throw new Error('Uma linha de aluno não contém as quatro classificações da disciplina '+(d+1)+'.');
        const official=String(mfed.getAttribute('data-final-oficial')||'').trim();
        const note=document.createElement('td');
        note.textContent=official&&official!=='-'?official:(mfed.textContent||'-');
        note.style.cssText=mfed.style.cssText+';font-weight:bold';
        resource.after(note);
      }
    });
  }
  function buildSignatures(){
    const cfg=window.S||{};
    const local=String(cfg.pautaLocal||'').trim(),day=String(cfg.pautaDia||'').trim();
    const month=String(cfg.pautaMes||'').trim(),year=String(cfg.pautaAno||'').trim();
    const date=local&&day&&month&&year
      ?local+', aos '+day+' de '+month+' de '+year
      :'___________________________, aos _____ de _______________________ de _________';
    const wrap=document.createElement('div');
    wrap.style.cssText='display:grid;grid-template-columns:1fr 1.2fr 1fr;gap:12mm;align-items:end;width:100%;margin:8mm 0 0;padding:0;font-family:Arial,sans-serif;color:#111;break-inside:avoid;page-break-inside:avoid;';
    const council=document.createElement('div');
    council.style.cssText='font-family:Arial,sans-serif;font-size:10pt;text-align:left;min-width:0;';
    council.innerHTML='<div style="text-align:center;margin-bottom:3mm;font-weight:bold">O CONSELHO DE NOTAS</div>'+
      '<div>1. __________________________________</div><div>2. __________________________________</div><div>3. __________________________________</div>';
    const pedagogical=document.createElement('div');
    pedagogical.style.cssText='font-size:10pt;text-align:center;min-width:0;';
    pedagogical.innerHTML='<div style="margin-bottom:5mm;white-space:nowrap">'+esc(date)+'</div>'+
      '<div style="margin-bottom:6mm">O SUB-DIRECTOR PEDAGÓGICO</div>'+
      '<div style="border-top:1px solid #333;padding-top:2mm">'+esc(cfg.sped||'________________________________')+'</div>';
    const director=document.createElement('div');
    director.style.cssText='font-size:10pt;text-align:center;min-width:0;';
    director.innerHTML='<div style="margin-bottom:11mm">O DIRECTOR DO COLÉGIO</div>'+
      '<div style="border-top:1px solid #333;padding-top:2mm">'+esc(cfg.dir||'________________________________')+'</div>';
    wrap.append(council,pedagogical,director);
    return wrap;
  }
  function makePrintClone(group,sequence,year){
    const source=$('pg-print-area');
    if(!source)throw new Error('A Pauta Geral não foi carregada.');
    const clone=source.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('.no-print,button,details').forEach(el=>el.remove());
    const table=clone.querySelector('table');
    if(!table)throw new Error('A tabela de classificações da Pauta Geral não foi encontrada.');
    const body=table.tBodies[0];
    const subjectHeaders=Array.from(table.tHead?.rows?.[0]?.cells||[]).filter(cell=>Number(cell.colSpan||1)>1);
    const expectedDiscCount=(group.classe==='EJA1'||group.classe==='EJA2')?11:12;
    if(subjectHeaders.length!==expectedDiscCount)
      throw new Error('O modelo da pauta exige '+expectedDiscCount+' disciplinas; foram encontradas '+subjectHeaders.length+'.');
    const rows=Array.from(body?.rows||[]);
    if(rows.length!==group.alunos.length)
      throw new Error('A lista impressa não coincide com a lista activa de alunos. Esperado: '+group.alunos.length+'; encontrado: '+rows.length+'.');
    rows.slice(group.alunos.length).forEach(row=>row.remove());
    addProcessColumn(table,group.alunos);
    const model=MODEL_LAYOUTS[group.classe];
    if(!model)throw new Error('Não existe modelo oficial de pauta para a classe '+group.classe+'.');
    if(model.kind==='exam')applyExamColumns(table,expectedDiscCount);
    if(group.classe==='EJA1'){
      const sub=table.tHead.rows[1];
      const subCells=Array.from(sub.cells);
      for(let d=expectedDiscCount-1;d>=0;d--){
        const mt3=subCells[d*4+2];
        if(!mt3)throw new Error('Não foi possível localizar MT3 da disciplina '+(d+1)+' no modelo EJA.');
        mt3.remove();
        Array.from(body.rows).forEach(row=>{
          const studentMt3=row.cells[3+d*4+2];
          if(!studentMt3)throw new Error('Não foi possível localizar a classificação MT3 do aluno na disciplina '+(d+1)+'.');
          studentMt3.remove();
        });
        const subject=Array.from(table.tHead.rows[0].cells).filter(cell=>Number(cell.colSpan||1)>1)[d];
        if(subject)subject.colSpan=3;
      }
    }
    const topHead=table.tHead.rows[0];
    const summaryHeads=Array.from(topHead.cells).slice(-2);
    if(summaryHeads[0])summaryHeads[0].textContent='MÉDIA';
    if(summaryHeads[1])summaryHeads[1].textContent='OBSERVAÇÃO';
    const honourHead=document.createElement('th');
    honourHead.rowSpan=table.tHead.rows.length;
    honourHead.textContent='QUADRO DE HONRA';
    honourHead.style.cssText=(summaryHeads[1]?.style.cssText||'')+';font-weight:bold;text-align:center';
    topHead.appendChild(honourHead);
    Array.from(body.rows).forEach(row=>{
      const honourCell=document.createElement('td');
      honourCell.textContent='';
      honourCell.style.cssText='border:1px solid #555;text-align:center;font-family:Arial,sans-serif;font-size:14pt;';
      row.appendChild(honourCell);
    });

    const tableWrap=table.parentElement;
    const content=tableWrap?.parentElement;
    if(!tableWrap||!content)throw new Error('Não foi possível localizar a área de impressão da tabela.');
    tableWrap.style.cssText='width:100%;max-width:none;overflow:visible;margin:0;padding:0;';
    content.style.cssText='width:100%;max-width:none;margin:0;padding:0;border:0;border-radius:0;background:#fff;color:#111;';
    const oldSignatures=tableWrap.nextElementSibling;
    if(oldSignatures)oldSignatures.remove();
    content.appendChild(buildSignatures());

    // Cabeçalho institucional original do SGE: não acrescentar um segundo título.
    const heading=Array.from(clone.querySelectorAll('div')).find(el=>
      el.children.length===0&&String(el.textContent||'').includes('NÚMERO'));
    if(!heading)throw new Error('O cabeçalho oficial da Pauta Geral não foi encontrado.');
    heading.style.fontFamily='Arial,sans-serif';
    heading.style.fontSize='14pt';
    heading.style.fontWeight='bold';
    if(!String(heading.textContent||'').includes(String(sequence)))
      throw new Error('O cabeçalho oficial não recebeu o número sequencial '+sequence+'.');

    clone.style.cssText='width:420mm;max-width:none;margin:0;padding:0;background:#fff;color:#111;box-sizing:border-box;font-family:Arial,sans-serif;';
    clone.querySelectorAll('table').forEach(t=>{
      t.style.cssText='width:420mm;max-width:none;table-layout:fixed;border-collapse:collapse;border-spacing:0;margin:0;font-family:Arial,sans-serif;';
    });
    const head=table.tHead;
    Array.from(head?.rows||[]).forEach(row=>Array.from(row.cells).forEach(cell=>{
      cell.style.fontFamily='Arial,sans-serif';
      cell.style.fontSize='14pt';
      cell.style.fontWeight='bold';
      cell.style.padding='1px';
      cell.style.lineHeight='1.05';
      cell.style.whiteSpace='normal';
      cell.style.overflowWrap='anywhere';
      cell.style.border='1px solid #333';
    }));
    Array.from(body.rows).forEach(row=>{
      Array.from(row.cells).forEach((cell,index)=>{
        cell.style.fontFamily='Arial,sans-serif';
        cell.style.fontSize=index===2?'16pt':'14pt';
        cell.style.padding='1px 2px';
        cell.style.lineHeight='1.05';
        cell.style.border='1px solid #555';
        cell.style.color='#111';
        if(index===2){cell.style.fontWeight='normal';cell.style.whiteSpace='normal';}
        else cell.style.textAlign='center';
      });
    });
    // Larguras derivadas das 12 disciplinas e das 4/5 colunas definidas nos modelos XLSM.
    const subjectCount=expectedDiscCount,subjectCols=subjectCount*model.subjectColumns;
    const fixed=[12,18,88],summary=50;
    const subjectWidth=(420-fixed.reduce((a,b)=>a+b,0)-summary)/subjectCols;
    Array.from(body.rows).forEach(row=>{
      Array.from(row.cells).forEach((cell,index)=>{
        if(index===0)cell.style.width='12mm';
        else if(index===1)cell.style.width='18mm';
        else if(index===2)cell.style.width='88mm';
        else if(index<3+subjectCols)cell.style.width=subjectWidth.toFixed(3)+'mm';
        else cell.style.width=index===3+subjectCols?'14mm':index===4+subjectCols?'21mm':'15mm';
      });
    });
    const firstHeaderRow=head.rows[0];
    if(firstHeaderRow){
      Array.from(firstHeaderRow.cells).forEach((cell,index)=>{
        if(index===0)cell.style.width='12mm';
        else if(index===1)cell.style.width='18mm';
        else if(index===2)cell.style.width='88mm';
        else if(index<3+subjectCount)cell.style.width=(subjectWidth*model.subjectColumns).toFixed(3)+'mm';
        else cell.style.width=index===3+subjectCount?'14mm':index===4+subjectCount?'21mm':'15mm';
      });
    }
    if(head.rows[1])Array.from(head.rows[1].cells).forEach(cell=>cell.style.width=subjectWidth.toFixed(3)+'mm');
    // O cabeçalho institucional e o título da pauta mantêm Arial e 14 pt.
    clone.querySelectorAll(':scope > div').forEach(el=>{
      el.style.maxWidth='none';
      el.style.fontFamily='Arial,sans-serif';
    });
    clone.querySelectorAll('img').forEach(img=>{img.style.maxWidth='none';img.style.objectFit='contain';});
    return clone;
  }
  async function pdfBlob(group,sequence,year){
    const clone=makePrintClone(group,sequence,year);
    const host=document.createElement('div');
    host.style.cssText='position:fixed;left:-30000px;top:0;width:420mm;margin:0;padding:0;background:#fff;z-index:-1;';
    host.appendChild(clone);document.body.appendChild(host);
    try{
      return await window.html2pdf().set({
        margin:0,
        filename:'Pauta_'+safeName(group.classe)+'_'+safeName(group.turma)+'_'+safeName(year)+'.pdf',
        image:{type:'jpeg',quality:0.98},
        html2canvas:{scale:2,useCORS:true,logging:false,backgroundColor:'#ffffff',windowWidth:Math.ceil(420*96/25.4),scrollX:0,scrollY:0},
        jsPDF:{unit:'mm',format:'a3',orientation:'landscape'},
        pagebreak:{mode:['css','legacy'],avoid:['tr','thead']}
      }).from(clone).outputPdf('blob');
    }finally{host.remove();}
  }
  async function currentGroup(){
    const all=allGroups(await window.getAllAlunosAno());
    const c=$('pg-cls')?.value,t=$('pg-trm')?.value;
    const group=all.find(g=>g.classe===String(c)&&g.turma===String(t));
    if(!group)throw new Error('Não existem alunos activos para a classe/turma seleccionada.');
    return group;
  }
  async function exportSelected(){
    const btn=$('btn-pg-pdf'),oldNumber=window.S?.pautaNumero;
    if(btn)btn.disabled=true;
    try{
      await loadPdfLibraries(false);
      const group=await currentGroup(),groups=allGroups(await window.getAllAlunosAno());
      const sequence=sequenceGroups(groups).get(group.classe+'\u0000'+group.turma);
      if(!sequence)throw new Error('Não foi possível determinar o número sequencial desta pauta.');
      const year=String(window.S?.ano||'').trim();
      if(!year)throw new Error('O ano lectivo activo não está definido.');
      await renderGroup(group,sequence);
      const blob=await pdfBlob(group,sequence,year);
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='Pauta_'+safeName(group.classe)+'_'+safeName(group.turma)+'_'+safeName(year)+'.pdf';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      window.toast?.('Pauta PDF gerada: '+group.alunos.length+' alunos.','success');
    }catch(error){window.toast?.('Erro ao gerar PDF: '+(error.message||error),'error');}
    finally{if(window.S)window.S.pautaNumero=oldNumber||'';try{if(typeof window.loadPG==='function')await window.loadPG();}catch(restoreError){window.toast?.('Não foi possível restaurar o cabeçalho da pauta: '+(restoreError.message||restoreError),'error');}if(btn)btn.disabled=false;}
  }
  async function exportAll(){
    const btn=$('btn-pg-pdf-all'),c=$('pg-cls'),t=$('pg-trm');
    const oldC=c?.value||'',oldT=t?.value||'',oldNumber=window.S?.pautaNumero;
    if(btn)btn.disabled=true;
    try{
      await loadPdfLibraries(true);
      const groups=allGroups(await window.getAllAlunosAno());
      if(!groups.length)throw new Error('Não existem alunos activos para gerar pautas.');
      const sequences=sequenceGroups(groups),year=String(window.S?.ano||'').trim();
      if(!year)throw new Error('O ano lectivo activo não está definido.');
      const zip=new window.JSZip();
      for(let i=0;i<groups.length;i++){
        const group=groups[i],sequence=sequences.get(group.classe+'\u0000'+group.turma);
        await renderGroup(group,sequence);
        const blob=await pdfBlob(group,sequence,year);
        const folder=group.classe==='EJA1'?'1º Ano EJA':group.classe==='EJA2'?'2º Ano EJA':group.classe+'ª Classe';
        zip.folder(safeName(folder)).file('Pauta_'+safeName(group.turma)+'_'+safeName(year)+'.pdf',blob);
      }
      const content=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
      const url=URL.createObjectURL(content),a=document.createElement('a');
      a.href=url;a.download='Todas_Pautas_'+safeName(year)+'.zip';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      window.toast?.(groups.length+' pautas exportadas para ZIP.','success');
    }catch(error){window.toast?.('Erro ao gerar pautas: '+(error.message||error),'error');}
    finally{
      if(window.S)window.S.pautaNumero=oldNumber||'';
      try{
        if(c&&t&&oldC){
          c.value=oldC;c.dispatchEvent(new Event('change',{bubbles:true}));
          const deadline=Date.now()+7000;
          while(oldT&&!Array.from(t.options||[]).some(o=>String(o.value)===oldT)&&Date.now()<deadline)await wait(50);
          if(oldT&&Array.from(t.options||[]).some(o=>String(o.value)===oldT))t.value=oldT;
          if(typeof window.loadPG==='function')await window.loadPG();
        }
      }catch(restoreError){window.toast?.('Não foi possível restaurar a pauta seleccionada: '+(restoreError.message||restoreError),'error');}
      if(btn)btn.disabled=false;
    }
  }
  function init(){
    const actions=document.querySelector('#tab-pautageral .eval-actions');
    if(!actions||$('btn-pg-pdf'))return;
    const single=document.createElement('button');
    single.type='button';single.id='btn-pg-pdf';single.className='btn btn-p btn-sm';single.textContent='📄 PDF';
    single.addEventListener('click',exportSelected);
    const all=document.createElement('button');
    all.type='button';all.id='btn-pg-pdf-all';all.className='btn btn-s btn-sm';all.textContent='📦 Todas Pautas em PDF';
    all.addEventListener('click',exportAll);
    const print=$('btn-print-pg');
    if(print)print.before(single,all);else actions.append(single,all);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  window.SGEPautaGeralPDF={exportSelected,exportAll,allGroups,sequenceGroups,modelLayouts:MODEL_LAYOUTS};
})();