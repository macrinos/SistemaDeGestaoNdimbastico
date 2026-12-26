(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const norm = v => String(v || '').trim().toLowerCase();
  const esc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  function classRank(value){
    const v=String(value||'').toUpperCase();
    if(v==='EJA1') return 1001;
    if(v==='EJA2') return 1002;
    const n=parseInt(v,10);
    return Number.isFinite(n)?n:2000;
  }
  function compareGroups(a,b){
    return classRank(a.classe)-classRank(b.classe) ||
      String(a.turma).localeCompare(String(b.turma),'pt',{numeric:true,sensitivity:'base'});
  }
  function periodOf(group){
    const dt=(window.S?.directores||[]).find(x=>String(x.classe)===String(group.classe)&&String(x.turma)===String(group.turma));
    const students=group.alunos||[];
    return String(dt?.periodo || students.find(x=>x.periodo)?.periodo || 'Sem período').trim();
  }
  function modelOf(c){
    if(String(c)==='9') return '9.ª CLASSE — PAUTA FINAL — CLASSE DE EXAME';
    if(String(c)==='EJA1') return '1.º ANO EJA — PAUTA DAS CLASSES DE TRANSIÇÃO';
    if(String(c)==='EJA2') return '2.º ANO EJA — PAUTA FINAL — CLASSE DE EXAME';
    return 'PAUTA FINAL — ENSINO SECUNDÁRIO GERAL';
  }
  function safeName(v){
    return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
      .replace(/[^a-zA-Z0-9._-]+/g,'_').replace(/^_+|_+$/g,'') || 'Pauta';
  }
  let html2pdfLoadPromise=null;
  let jsZipLoadPromise=null;
  async function loadPdfLibraries(withZip){
    if(typeof window.html2pdf!=='function'){
      if(!html2pdfLoadPromise){
        html2pdfLoadPromise=new Promise((resolve,reject)=>{
          const existing=document.querySelector('script[data-sge-html2pdf]');
          const script=existing||document.createElement('script');
          const finish=()=>{
            if(typeof window.html2pdf==='function') resolve();
            else reject(new Error('A biblioteca html2pdf foi carregada, mas não disponibilizou a função esperada.'));
          };
          script.addEventListener('load',finish,{once:true});
          script.addEventListener('error',()=>reject(new Error('Não foi possível carregar html2pdf. Verifique a ligação à Internet ou o bloqueio do CDN.')),{once:true});
          if(!existing){
            script.src='https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
            script.async=true;
            script.dataset.sgeHtml2pdf='true';
            document.head.appendChild(script);
          }
        }).catch(error=>{html2pdfLoadPromise=null;throw error;});
      }
      await html2pdfLoadPromise;
    }
    if(typeof window.html2pdf!=='function') throw new Error('html2pdf não ficou disponível após o carregamento.');
    if(withZip && typeof window.JSZip==='undefined'){
      if(!jsZipLoadPromise){
        jsZipLoadPromise=new Promise((resolve,reject)=>{
          const existing=document.querySelector('script[data-sge-jszip]');
          const script=existing||document.createElement('script');
          const finish=()=>{
            if(typeof window.JSZip==='function') resolve();
            else reject(new Error('A biblioteca ZIP foi carregada, mas não disponibilizou JSZip.'));
          };
          script.addEventListener('load',finish,{once:true});
          script.addEventListener('error',()=>reject(new Error('Não foi possível carregar a biblioteca ZIP. Verifique a ligação à Internet ou o bloqueio do CDN.')),{once:true});
          if(!existing){
            script.src='https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
            script.async=true;
            script.dataset.sgeJszip='true';
            document.head.appendChild(script);
          }
        }).catch(error=>{jsZipLoadPromise=null;throw error;});
      }
      await jsZipLoadPromise;
    }
    if(withZip && typeof window.JSZip!=='function') throw new Error('JSZip não ficou disponível após o carregamento.');
  }
  function makePrintClone(group,sequence,year){
    const source=$('pg-print-area');
    if(!source) throw new Error('A pauta não foi carregada.');
    const clone=source.cloneNode(true);
    clone.removeAttribute('id');
    // O número sequencial substitui apenas o número configurado no cabeçalho
    // oficial; o ano lectivo continua a ser fornecido por gerarCab().
    const pautaHeading=Array.from(clone.children)
      .map(el=>el.firstElementChild)
      .find(el=>el && String(el.textContent||'').includes('NÚMERO'));
    if(!pautaHeading) throw new Error('O cabeçalho oficial da pauta não foi encontrado.');
    const configuredNumber=String(window.S?.pautaNumero||'_____');
    if(!pautaHeading.innerHTML.includes(configuredNumber)){
      throw new Error('Não foi possível actualizar o número sequencial no cabeçalho oficial.');
    }
    pautaHeading.innerHTML=pautaHeading.innerHTML.replace(configuredNumber,String(sequence));
    clone.querySelectorAll('.no-print,button,details').forEach(el=>el.remove());
    clone.querySelectorAll('[style]').forEach(el=>{
      el.style.maxWidth='none';
      if(el.tagName==='DIV')el.style.overflow='visible';
      if(el.tagName==='TABLE'){el.style.width='100%';el.style.tableLayout='auto';}
    });
    const table=clone.querySelector('table');
    if(table){
      const headRows=table.querySelectorAll('thead tr');
      const top=headRows[0],sub=headRows[1],body=table.querySelector('tbody');
      const subjects=top?Array.from(top.cells).filter(th=>Number(th.colSpan||1)>1):[];
      if((group.classe==='9'||group.classe==='EJA2') && sub && body){
        subjects.forEach(th=>th.colSpan=5);
        const currentLabels=Array.from(sub.cells);
        for(let d=subjects.length-1;d>=0;d--){
          const anchor=currentLabels[d*4+3];
          if(!anchor)continue;
          const noteHead=document.createElement('th');
          noteHead.textContent='NOTA';
          noteHead.style.cssText=anchor.style.cssText;
          anchor.after(noteHead);
        }
        Array.from(sub.cells).forEach((cell,i)=>{cell.textContent=['MFD','NE/MEC','MFED','RECURSO','NOTA'][i%5];});
        Array.from(body.rows).forEach(row=>{
          const cells=Array.from(row.cells),subjectCount=subjects.length;
          for(let d=subjectCount-1;d>=0;d--){
            const rec=cells[2+d*4+3],mfed=cells[2+d*4+2];
            if(!rec||!mfed)continue;
            const value=String(rec.textContent||'').trim();
            const official=String(mfed.getAttribute('data-final-oficial')||'').trim();
            const finalValue=official&&official!=='-'?official:(value&&value!=='-'?value:mfed.textContent);
            const td=document.createElement('td');
            td.textContent=finalValue;
            td.style.cssText=mfed.style.cssText;
            td.style.fontWeight='bold';
            rec.after(td);
          }
        });
      }
      const firstHeader=top?.cells?.[0];
      if(firstHeader && (group.classe==='9'||group.classe==='EJA2')){
        if(group.classe==='9'){
          const procHead=document.createElement('th');
          procHead.rowSpan=2;procHead.textContent='N.º DE PROC';
          procHead.style.cssText=firstHeader.style.cssText+';min-width:48px';
          firstHeader.after(procHead);
          const ordered=typeof window.sgeOrdenarAlunosPorLista==='function'
            ?window.sgeOrdenarAlunosPorLista(group.alunos.slice()):group.alunos.slice();
          Array.from(body?.rows||[]).forEach((row,i)=>{
            const td=document.createElement('td');
            td.textContent=ordered[i]?.processo||'';
            td.style.cssText='border:1px solid #999;text-align:center;font-size:7pt;padding:2px';
            row.cells[0]?.after(td);
          });
        }
        const obsHead=Array.from(top.cells).find(th=>String(th.textContent||'').includes('SITUAÇÃO'));
        const mediaHead=Array.from(top.cells).find(th=>String(th.textContent||'').includes('MED.'));
        if(obsHead){obsHead.textContent='OBSERVAÇÃO';if(mediaHead)mediaHead.before(obsHead);}
        if(mediaHead)mediaHead.textContent='MÉDIA';
        Array.from(body?.rows||[]).forEach(row=>{
          const mediaCell=row.cells[row.cells.length-2],obsCell=row.cells[row.cells.length-1];
          if(mediaCell&&obsCell)mediaCell.before(obsCell);
        });
        const obsCells=Array.from(body?.rows||[]).map(row=>row.cells[row.cells.length-2]);
        obsCells.forEach(cell=>{if(cell)cell.textContent=String(cell.textContent||'').replace('Apto/a','APROVADO').replace('Não Apto/a','REPROVADO');});
        const honour=document.createElement('th');
        honour.rowSpan=2;honour.textContent='QUADRO DE HONRA';
        honour.style.cssText=firstHeader.style.cssText;
        top.appendChild(honour);
        Array.from(body?.rows||[]).forEach(row=>{
          const td=document.createElement('td');td.style.cssText='border:1px solid #999';row.appendChild(td);
        });
      }
    }
    // O cabeçalho institucional e a identificação da pauta são produzidos
    // por gerarCab() como os dois primeiros elementos. A tabela e as assinaturas
    // pertencem ao contentor seguinte; localizá-lo pela tabela evita depender
    // de uma posição fixa em clone.children.
    const tableWrap=table?.parentElement;
    const content=tableWrap?.parentElement;
    if(!tableWrap || !content) throw new Error('Não foi possível localizar a área da tabela da Pauta Geral.');
    content.style.padding='0';
    content.style.border='0';
    content.style.borderRadius='0';
    content.style.margin='0';
    const oldSignatures=tableWrap.nextElementSibling;
    if(oldSignatures) oldSignatures.remove();

    const cfg=window.S||{};
    const local=String(cfg.pautaLocal||'').trim();
    const dia=String(cfg.pautaDia||'').trim();
    const mes=String(cfg.pautaMes||'').trim();
    const data=local&&dia&&mes&&cfg.pautaAno
      ? local+', aos '+dia+' de '+mes+' de '+String(cfg.pautaAno)
      : '___________________________, aos _____ de _______________________ de _________';
    const signatures=document.createElement('div');
    signatures.style.cssText='display:grid;grid-template-columns:1fr 1.2fr 1fr;align-items:end;gap:18px;width:100%;margin:12px 0 0;padding:0;color:#111;font-family:"Times New Roman",serif;font-size:10pt;break-inside:avoid;page-break-inside:avoid;';
    const council=document.createElement('div');
    council.style.cssText='text-align:left;min-width:0;';
    council.innerHTML='<div style="text-align:center;margin-bottom:5px">O CONSELHO DE NOTAS</div>'+
      '<div>1. __________________________________</div><div>2. __________________________________</div><div>3. __________________________________</div>';
    const pedagogical=document.createElement('div');
    pedagogical.style.cssText='text-align:center;min-width:0;';
    pedagogical.innerHTML='<div style="margin-bottom:18px;white-space:nowrap">'+esc(data)+'</div>'+
      '<div style="margin-bottom:18px">O SUB-DIRECTOR PEDAGÓGICO</div>'+
      '<div style="border-top:1px solid #333;padding-top:3px">'+esc(cfg.sped||'________________________________')+'</div>';
    const director=document.createElement('div');
    director.style.cssText='text-align:center;min-width:0;';
    director.innerHTML='<div style="margin-bottom:18px">O DIRECTOR DO COLÉGIO</div>'+
      '<div style="border-top:1px solid #333;padding-top:3px">'+esc(cfg.dir||'________________________________')+'</div>';
    signatures.append(council,pedagogical,director);
    content.appendChild(signatures);
    clone.style.cssText='width:420mm;max-width:none;min-width:420mm;margin:0;padding:0;background:#fff;color:#111;box-sizing:border-box;font-family:Arial,sans-serif;';
    clone.querySelectorAll('table').forEach(t=>{t.style.borderCollapse='collapse';t.style.width='100%';});
    return clone;
  }
  async function pdfBlob(group,sequence,year){
    const clone=makePrintClone(group,sequence,year);
    const host=document.createElement('div');
    host.style.cssText='position:fixed;left:-20000px;top:0;width:420mm;margin:0;padding:0;background:#fff;z-index:-1;';
    host.appendChild(clone);document.body.appendChild(host);
    try{
      return await window.html2pdf().set({
        margin:0,
        image:{type:'jpeg',quality:0.98},
        html2canvas:{scale:2,useCORS:true,logging:false,backgroundColor:'#ffffff',windowWidth:Math.ceil(420*96/25.4)},
        jsPDF:{unit:'mm',format:'a3',orientation:'landscape'},
        pagebreak:{mode:['css','legacy']}
      }).from(clone).outputPdf('blob');
    } finally {host.remove();}
  }
  function allGroups(alunos){
    const map=new Map();
    alunos.forEach(a=>{
      if(!a || a.classe==null || a.turma==null || !String(a.classe).trim() || !String(a.turma).trim()) return;
      const key=String(a.classe)+'\u0000'+String(a.turma);
      if(!map.has(key)) map.set(key,{classe:String(a.classe),turma:String(a.turma),alunos:[]});
      map.get(key).alunos.push(a);
    });
    return [...map.values()].sort(compareGroups);
  }
  function sequenceGroups(groups){
    const counters=new Map(),result=new Map();
    groups.forEach(g=>{
      const period=(g.classe==='EJA1'||g.classe==='EJA2')?'noite':norm(periodOf(g));
      const next=(counters.get(period)||0)+1;counters.set(period,next);
      result.set(String(g.classe)+'\u0000'+String(g.turma),next);
    });
    return result;
  }
  async function renderGroup(group){
    const c=$('pg-cls'),t=$('pg-trm');
    if(!c||!t) throw new Error('Filtros da Pauta Geral não encontrados.');
    c.value=group.classe;
    c.dispatchEvent(new Event('change',{bubbles:true}));
    const deadline=Date.now()+5000;
    while(!Array.from(t.options||[]).some(o=>String(o.value)===String(group.turma)) && Date.now()<deadline){
      await wait(50);
    }
    if(!Array.from(t.options||[]).some(o=>String(o.value)===String(group.turma))){
      throw new Error('A turma '+group.turma+' não ficou disponível para a classe '+group.classe+'.');
    }
    t.value=group.turma;
    if(typeof window.loadPG==='function') await window.loadPG();
    else throw new Error('A função de carregamento da Pauta Geral não está disponível.');
    const area=$('pg-print-area');
    if(!area || !area.querySelector('tbody tr')) throw new Error('A pauta de '+group.classe+' / '+group.turma+' não carregou alunos.');
  }
  async function currentGroup(){
    const alunos=await window.getAllAlunosAno();
    const c=$('pg-cls')?.value,t=$('pg-trm')?.value;
    const group=allGroups(alunos).find(g=>g.classe===String(c)&&g.turma===String(t));
    if(!group) throw new Error('Não existem alunos para a classe/turma seleccionada.');
    return group;
  }
  async function exportSelected(){
    const btn=$('btn-pg-pdf');if(btn)btn.disabled=true;
    try{
      await loadPdfLibraries(false);
      const alunos=await window.getAllAlunosAno(),groups=allGroups(alunos),seq=sequenceGroups(groups);
      const group=await currentGroup();
      const key=group.classe+'\u0000'+group.turma,number=seq.get(key);
      const year=window.S?.ano||new Date().getFullYear();
      const blob=await pdfBlob(group,number,year);
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='Pauta_'+safeName(group.classe)+'_'+safeName(group.turma)+'_'+safeName(year)+'.pdf';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      window.toast?.('Pauta PDF gerada.','success');
    }catch(e){window.toast?.('Erro ao gerar PDF: '+(e.message||e),'error');}
    finally{if(btn)btn.disabled=false;}
  }
  async function exportAll(){
    const btn=$('btn-pg-pdf-all'),c=$('pg-cls'),t=$('pg-trm');
    if(btn)btn.disabled=true;
    const oldC=c?.value||'',oldT=t?.value||'';
    try{
      await loadPdfLibraries(true);
      const alunos=await window.getAllAlunosAno(),groups=allGroups(alunos),seq=sequenceGroups(groups);
      if(!groups.length) throw new Error('Não existem alunos para gerar pautas.');
      const year=window.S?.ano||new Date().getFullYear(),zip=new window.JSZip();
      for(let i=0;i<groups.length;i++){
        const group=groups[i],key=group.classe+'\u0000'+group.turma;
        await renderGroup(group);
        const blob=await pdfBlob(group,seq.get(key),year);
        const folder=(group.classe==='EJA1'?'1º Ano EJA':group.classe==='EJA2'?'2º Ano EJA':group.classe+'ª Classe');
        zip.folder(safeName(folder)).file('Pauta_'+safeName(group.turma)+'_'+safeName(year)+'.pdf',blob);
      }
      const content=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
      const url=URL.createObjectURL(content),a=document.createElement('a');
      a.href=url;a.download='Todas_Pautas_'+safeName(year)+'.zip';document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      window.toast?.(groups.length+' pautas incluídas no ZIP.','success');
    }catch(e){window.toast?.('Erro ao gerar pautas: '+(e.message||e),'error');}
    finally{
      try{
        if(c&&t&&oldC){
          c.value=oldC;
          c.dispatchEvent(new Event('change',{bubbles:true}));
          const deadline=Date.now()+5000;
          while(oldT&&!Array.from(t.options||[]).some(o=>String(o.value)===String(oldT))&&Date.now()<deadline) await wait(50);
          if(oldT&&Array.from(t.options||[]).some(o=>String(o.value)===String(oldT))) t.value=oldT;
          if(typeof window.loadPG==='function') await window.loadPG();
        }
      }catch(restoreError){window.toast?.('Não foi possível restaurar a pauta seleccionada: '+(restoreError.message||restoreError),'error');}
      if(btn)btn.disabled=false;
    }
  }
  function init(){
    const actions=document.querySelector('#tab-pautageral .eval-actions');
    if(!actions||$('btn-pg-pdf')) return;
    const single=document.createElement('button');
    single.type='button';single.id='btn-pg-pdf';single.className='btn btn-p btn-sm';single.textContent='📄 PDF';
    single.addEventListener('click',exportSelected);
    const all=document.createElement('button');
    all.type='button';all.id='btn-pg-pdf-all';all.className='btn btn-s btn-sm';all.textContent='📦 Todas Pautas em PDF';
    all.addEventListener('click',exportAll);
    const print=$('btn-print-pg');
    if(print){print.before(single,all);}else actions.append(single,all);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  window.SGEPautaGeralPDF={exportSelected,exportAll,allGroups,sequenceGroups,modelOf};
})();