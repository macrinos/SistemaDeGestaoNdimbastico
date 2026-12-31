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
    EJA1:{kind:'transition',subjectColumns:4,labels:['MT1','MT2','MT3','MFD']},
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
  let templateBufferPromise=null,excelJsLoadPromise=null;
  async function loadTemplateEngine(){
    if(typeof window.ExcelJS!=='undefined'&&window.ExcelJS.Workbook)return;
    if(!excelJsLoadPromise){
      excelJsLoadPromise=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
        script.async=true;
        script.onload=()=>window.ExcelJS?.Workbook?resolve():reject(new Error('ExcelJS não disponibilizou a API Workbook.'));
        script.onerror=()=>reject(new Error('Não foi possível carregar o motor do modelo Excel oficial.'));
        document.head.appendChild(script);
      }).catch(error=>{excelJsLoadPromise=null;throw error;});
    }
    await excelJsLoadPromise;
  }
  async function loadOfficialTemplate(){
    await loadTemplateEngine();
    if(!templateBufferPromise){
      templateBufferPromise=fetch('https://raw.githubusercontent.com/macrinos/SistemaDeGestaoNdimbastico/main/modelo/Modelo%20de%20Pauta%20para%20PDF.xlsx',{cache:'no-cache'})
        .then(response=>{if(!response.ok)throw new Error('Não foi possível obter o modelo oficial do Git ('+response.status+').');return response.arrayBuffer();})
        .catch(error=>{templateBufferPromise=null;throw error;});
    }
    const buffer=await templateBufferPromise;
    const workbook=new window.ExcelJS.Workbook();
    await workbook.xlsx.load(buffer.slice(0));
    return workbook;
  }
  function templateSheetName(classe){
    return classe==='EJA1'?'1º Ano EJA':classe==='EJA2'?'2º Ano do EJA':classe==='9'?'9ª Classe':'7ª e 8ª Classe';
  }
  function cellValue(cell,value){cell.value=value==null?'':value;}
  function colourHex(colour){
    if(!colour)return '';
    const raw=String(colour.argb||colour.rgb||'').replace(/^FF/i,'');
    return /^[0-9a-f]{6}$/i.test(raw)?'#'+raw:'';
  }
  function excelBorder(side){
    if(!side||!side.style)return '';
    const style={hair:'0.35px',thin:'0.7px',medium:'1.2px',thick:'1.8px',double:'2px',dotted:'1px dashed',dashed:'1px dashed'}[side.style]||'0.7px';
    const color=colourHex(side.color)||'#333';
    return style+' solid '+color;
  }
  function excelCellCss(cell){
    const s=cell.style||{},f=s.font||{},a=s.alignment||{},fill=s.fill||{},b=s.border||{};
    const css=[];
    if(f.name)css.push('font-family:'+String(f.name).replace(/[";]/g,'')+',Arial,sans-serif');
    if(f.size)css.push('font-size:'+Number(f.size)+'pt');
    if(f.bold)css.push('font-weight:bold');
    if(f.italic)css.push('font-style:italic');
    if(f.color&&colourHex(f.color))css.push('color:'+colourHex(f.color));
    if(fill.type==='pattern'&&fill.pattern==='solid'&&colourHex(fill.fgColor))css.push('background-color:'+colourHex(fill.fgColor));
    if(a.horizontal)css.push('text-align:'+({center:'center',left:'left',right:'right',fill:'justify',justify:'justify',centerContinuous:'center'}[a.horizontal]||'center'));
    if(a.vertical)css.push('vertical-align:'+({middle:'middle',center:'middle',top:'top',bottom:'bottom'}[a.vertical]||'middle'));
    if(a.wrapText)css.push('white-space:normal;overflow-wrap:anywhere');
    else css.push('white-space:pre-wrap');
    if(a.textRotation&&Number(a.textRotation)>0)css.push('writing-mode:vertical-rl;transform:rotate(180deg)');
    ['top','right','bottom','left'].forEach(side=>{const v=excelBorder(b[side]);if(v)css.push('border-'+side+':'+v);});
    if(s.numFmt&&typeof cell.value==='number')css.push('font-variant-numeric:tabular-nums');
    css.push('box-sizing:border-box;padding:1px 2px');
    return css.join(';');
  }
  function colWidthMm(width){
    const w=Number(width);
    return (Number.isFinite(w)&&w>0?w:8.43)*1.86;
  }
  function rowHeightPt(height){return Number.isFinite(Number(height))&&Number(height)>0?Number(height):13.2;}
  function parseRange(range){
    const m=String(range||'').match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
    if(!m)return null;
    const col=n=>{let v=0;for(const ch of n.toUpperCase())v=v*26+ch.charCodeAt(0)-64;return v;};
    return {c1:col(m[1]),r1:Number(m[2]),c2:col(m[3]),r2:Number(m[4])};
  }
  function excelColumnName(n){
    let out='';while(n){const r=(n-1)%26;out=String.fromCharCode(65+r)+out;n=Math.floor((n-1)/26);}return out;
  }
  function htmlCellText(value){
    if(value==null)return '';
    if(typeof value==='object'){
      if(value.richText)return value.richText.map(x=>x.text||'').join('');
      if(value.text)return String(value.text);
      if(value.result!==undefined)return String(value.result??'');
      return '';
    }
    return String(value);
  }
  function renderWorksheetHtml(ws){
    const maxCol=ws.columnCount||ws.actualColumnCount||ws.columns.length;
    const maxRow=ws.rowCount;
    const visibleCols=[];
    for(let c=1;c<=maxCol;c++)if(!ws.getColumn(c).hidden)visibleCols.push(c);
    const mergeRanges=(ws.model?.merges||[]).map(parseRange).filter(Boolean);
    const rowIndexes=Array.from({length:maxRow},(_,i)=>i+1);
    const mergeByStart=new Map(),covered=new Set();
    mergeRanges.forEach(m=>{
      const cols=visibleCols.filter(c=>c>=m.c1&&c<=m.c2);
      if(!cols.length)return;
      const rows=rowIndexes.filter(r=>r>=m.r1&&r<=m.r2);
      if(!rows.length)return;
      const startKey=rows[0]+':'+cols[0];
      mergeByStart.set(startKey,{rowspan:rows.length,colspan:cols.length});
      rows.forEach((r,ri)=>cols.forEach((c,ci)=>{if(ri||ci)covered.add(r+':'+c);}));
    });
    const colgroup='<colgroup>'+visibleCols.map(c=>'<col style="width:'+colWidthMm(ws.getColumn(c).width).toFixed(2)+'mm">').join('')+'</colgroup>';
    const rowsHtml=rowIndexes.map(r=>{
      const row=ws.getRow(r),height=row.height||ws.properties.defaultRowHeight||13.2;
      let cells='';
      visibleCols.forEach(c=>{
        if(covered.has(r+':'+c))return;
        const cell=row.getCell(c),merge=mergeByStart.get(r+':'+c)||{rowspan:1,colspan:1};
        let value=htmlCellText(cell.value);
        if(value)value=esc(value).replace(/\n/g,'<br>');
        const css=excelCellCss(cell);
        cells+='<td rowspan="'+merge.rowspan+'" colspan="'+merge.colspan+'" style="'+css+'">'+value+'</td>';
      });
      return '<tr style="height:'+rowHeightPt(height)+'pt">'+cells+'</tr>';
    }).join('');
    return '<table class="sge-xlsx-template" style="width:420mm;table-layout:fixed;border-collapse:collapse;border-spacing:0;background:#fff;color:#111;font-family:Arial,sans-serif">'+colgroup+'<tbody>'+rowsHtml+'</tbody></table>';
  }
  function findTemplateFooterStart(ws){
    for(let r=16;r<=ws.rowCount;r++){
      for(let c=1;c<=ws.columnCount;c++){
        const value=norm(htmlCellText(ws.getCell(r,c).value));
        if(value.includes('rubrica do(a) professor')||value.includes('conselho de notas')||(value.includes('aos')&&(value.includes('catumbela')||value.includes('____'))))return r;
      }
    }
    throw new Error('O modelo Excel não contém a zona de assinaturas esperada.');
  }
  function templateSubjectKey(value,disciplines){
    const v=norm(value);
    if(v.includes('port'))return disciplines.find(d=>norm(d).includes('portugues'))||'';
    if(v.includes('estr'))return disciplines.find(d=>norm(d).includes('ingles')||norm(d).includes('frances'))||'';
    if(v.includes('mat'))return disciplines.find(d=>norm(d)==='matematica')||'';
    if(v.includes('bio'))return disciplines.find(d=>norm(d)==='biologia')||'';
    if(v.includes('ed. fis')||v.includes('ed fis'))return disciplines.find(d=>norm(d).includes('ed')&&norm(d).includes('fisica'))||'';
    if(v.includes('fis'))return disciplines.find(d=>norm(d)==='fisica')||'';
    if(v.includes('qui'))return disciplines.find(d=>norm(d)==='quimica')||'';
    if(v.includes('geo'))return disciplines.find(d=>norm(d)==='geografia')||'';
    if(v.includes('hist'))return disciplines.find(d=>norm(d)==='historia')||'';
    if(v.includes('emc'))return disciplines.find(d=>norm(d)==='emc')||'';
    if(v.includes('evp'))return disciplines.find(d=>norm(d)==='evp')||'';
    if(v.includes('lab'))return disciplines.find(d=>norm(d).includes('laboral'))||'';
    return '';
  }
  function templateDataCapacity(ws,footer){
    let count=0;
    for(let r=16;r<footer;r++){
      const populated=[1,2,3].some(c=>{
        const value=ws.getCell(r,c).value;
        return (typeof value==='string'&&value.trim().startsWith('='))||(value!==null&&value!==undefined&&String(value).trim()!=='');
      });
      if(!populated)break;
      count++;
    }
    return count;
  }
  function setFooterValues(ws,classe,turma,sequence,year,period){
    const cfg=window.S||{},signatureFormulaCells=[],footer=findTemplateFooterStart(ws);
    for(let r=footer;r<=ws.rowCount;r++)for(let c=1;c<=ws.columnCount;c++){
      const cell=ws.getCell(r,c),v=cell.value;
      if(v&&typeof v==='object'&&v.formula)signatureFormulaCells.push({row:r,col:c,formula:String(v.formula)});
      else if(typeof v==='string'&&v.trim().startsWith('='))signatureFormulaCells.push({row:r,col:c,formula:v.slice(1)});
    }
    const dateParts=[cfg.pautaLocal,cfg.pautaDia,cfg.pautaMes,cfg.pautaAno].map(x=>String(x||'').trim());
    const dateText=dateParts.every(Boolean)?dateParts[0]+', AOS '+dateParts[1]+' DE '+dateParts[2]+' DE '+dateParts[3]:'__________________________, AOS _________ DE _________________________________ DE 20_______';
    const classeLabel=classe==='EJA1'?'1.º ANO EJA':classe==='EJA2'?'2.º ANO EJA':classe+'.ª CLASSE';
    for(let r=1;r<=ws.rowCount;r++)for(let c=1;c<=ws.columnCount;c++){
      const cell=ws.getCell(r,c);
      if(cell.value&&typeof cell.value==='object'&&cell.value.formula)cell.value=null;
      else if(typeof cell.value==='string'&&cell.value.trim().startsWith('='))cell.value=null;
    }
    cellValue(ws.getCell('A4'),cfg.cab1||'');
    cellValue(ws.getCell('A5'),cfg.escola||'');
    cellValue(ws.getCell('A7'),'PAUTA Nº '+sequence+' / '+year);
    cellValue(ws.getCell('A8'),'ANO LECTIVO: '+year+'                         '+classeLabel+'                         TURMA: '+turma+'                         PERÍODO: '+String(period||'').toUpperCase());
    for(let r=1;r<=ws.rowCount;r++)for(let c=1;c<=ws.columnCount;c++){
      const cell=ws.getCell(r,c);
      if(typeof cell.value==='string'&&norm(cell.value).includes('aos')&&(norm(cell.value).includes('catumbela')||cell.value.includes('____')))cellValue(cell,dateText);
    }
    signatureFormulaCells.forEach(item=>{
      if(item.formula.includes('J$5')||item.formula.includes('J5'))cellValue(ws.getCell(item.row,item.col),String(cfg.sped||'').trim());
      else if(item.formula.includes('C$5')||item.formula.includes('C5'))cellValue(ws.getCell(item.row,item.col),String(cfg.dir||'').trim());
    });
    return {footer,dateText};
  }
  function imageBufferBase64(buffer){
    if(!buffer)return '';
    if(typeof buffer==='string')return buffer;
    const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
    let binary='';
    for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
    return btoa(binary);
  }
  function addTemplateImages(ws,workbook,host){
    if(typeof ws.getImages!=='function')return;
    const images=ws.getImages()||[];
    if(!images.length)return;
    const visibleCols=[];
    for(let c=1;c<=ws.columnCount;c++)if(!ws.getColumn(c).hidden)visibleCols.push(c);
    const widths=visibleCols.map(c=>colWidthMm(ws.getColumn(c).width));
    const totalWidth=widths.reduce((a,b)=>a+b,0)||1,scale=420/totalWidth;
    const xAt=col=>{
      const whole=Math.max(0,Math.floor(col)),fraction=col-whole;
      let x=0;
      for(let i=0;i<visibleCols.length;i++){
        if(visibleCols[i]-1<whole)x+=widths[i];
        else if(visibleCols[i]-1===whole){x+=widths[i]*fraction;break;}
      }
      return x*scale;
    };
    const yAt=row=>{
      let y=0;
      for(let r=1;r<=Math.floor(row);r++)y+=rowHeightPt(ws.getRow(r).height||13.2)*25.4/72;
      const fraction=row-Math.floor(row);
      y+=rowHeightPt(ws.getRow(Math.floor(row)+1).height||13.2)*25.4/72*fraction;
      return y*scale;
    };
    images.forEach(item=>{
      try{
        const media=workbook.getImage(item.imageId),range=item.range||{};
        if(!media||!media.buffer||!range.tl||!range.br)return;
        const x=xAt(range.tl.col),y=yAt(range.tl.row);
        const width=Math.max(1,xAt(range.br.col)-x),height=Math.max(1,yAt(range.br.row)-y);
        const ext=String(media.extension||'png').toLowerCase();
        const mime=ext==='jpg'||ext==='jpeg'?'image/jpeg':ext==='gif'?'image/gif':'image/png';
        const img=document.createElement('img');
        img.alt='';img.src='data:'+mime+';base64,'+imageBufferBase64(media.buffer);
        img.style.cssText='position:absolute;left:'+x.toFixed(2)+'mm;top:'+y.toFixed(2)+'mm;width:'+width.toFixed(2)+'mm;height:'+height.toFixed(2)+'mm;object-fit:contain;pointer-events:none;';
        host.appendChild(img);
      }catch(error){console.warn('[SGE-PAUTA] Não foi possível reproduzir uma imagem do modelo Excel:',error);}
    });
  }
  async function makePrintClone(group,sequence,year,notas){
    const model=MODEL_LAYOUTS[group.classe];
    if(!model)throw new Error('Não existe modelo oficial de pauta para a classe '+group.classe+'.');
    if(!Array.isArray(group.alunos)||!group.alunos.length)throw new Error('A turma não tem alunos activos.');
    const workbook=await loadOfficialTemplate();
    const ws=workbook.getWorksheet(templateSheetName(group.classe));
    if(!ws)throw new Error('A folha do modelo oficial não foi encontrada: '+templateSheetName(group.classe)+'.');
    const footer=findTemplateFooterStart(ws),firstDataRow=16,capacity=templateDataCapacity(ws,footer);
    ws.getColumn(2).hidden=false;
    if(group.alunos.length>capacity){
      const extra=group.alunos.length-capacity;
      ws.insertRows(footer,Array.from({length:extra},()=>[]),'i');
    }
    const period=periodOf(group);
    const info=setFooterValues(ws,group.classe,group.turma,sequence,year,period);
    const notesMap=window._buildNotasMap(notas);
    const disciplines=window.discs(group.alunos[0]);
    const subjectColumns=model.subjectColumns;
    const subjects=[];
    const templateSubjectCount=12;
    for(let index=0;index<templateSubjectCount;index++){
      const col=4+(index*subjectColumns);
      const raw=htmlCellText(ws.getCell(14,col).value||ws.getCell(13,col).value);
      if(!raw)throw new Error('O modelo Excel oficial não contém o cabeçalho da disciplina '+(index+1)+' na posição esperada.');
      const disc=templateSubjectKey(raw,disciplines);
      subjects.push({col,disc});
    }
    const expected=group.classe==='EJA1'?11:12;
    if(disciplines.length!==expected)throw new Error('O SGE disponibilizou '+disciplines.length+' disciplinas para '+group.classe+'; eram esperadas '+expected+'.');
    if(subjects.length!==12)throw new Error('O modelo Excel oficial deve conter 12 grupos disciplinares; foram encontrados '+subjects.length+'.');
    const averageDisciplines=new Set((group.classe==='EJA1'||group.classe==='EJA2')
      ?disciplines.filter(d=>norm(d)!=='ed fisica'):disciplines);
    group.alunos.forEach((student,index)=>{
      let neg=0,sem=0,averageTotal=0;
      const row=firstDataRow+index;
      cellValue(ws.getCell(row,1),index+1);
      cellValue(ws.getCell(row,2),student.processo||'');
      cellValue(ws.getCell(row,3),student.nome||'');
      subjects.forEach(({col,disc})=>{
        if(!disc)return;
        const n=window.getN_map(notesMap,student.id,disc,year);
        const mfd=window.calcMFD(n.mt1,n.mt2,n.mt3);
        let official=null;
        if(model.kind==='transition'){
          official=window._sgeNotaFinalOficial(student,disc,n,year,mfd,false);
          const vals=[n.mt1,n.mt2,n.mt3,official];
          vals.forEach((v,i)=>cellValue(ws.getCell(row,col+i),v==null?'':v));
        }else{
          const mfed=window.calcNotaFinalEJA({...n,rec:null},mfd);
          official=window._sgeNotaFinalOficial(student,disc,n,year,mfd,true);
          const vals=[mfd,n.ne,mfed,n.rec,official];
          vals.forEach((v,i)=>cellValue(ws.getCell(row,col+i),v==null?'':v));
        }
        if(official==null)sem++;else if(Number(official)<10)neg++;
        if(averageDisciplines.has(disc))averageTotal+=official==null?0:Number(official);
      });
      const isExam=model.kind==='exam';
      const situation=sem>=5?'Desistido/a':(neg>0?(isExam?'Não Apto/a':'Não Transita'):(isExam?'Apto/a':'Transita'));
      const divisor=group.classe==='EJA1'||group.classe==='EJA2'?11:disciplines.length;
      const rawAverage=divisor?averageTotal/divisor:0;
      const average=isExam?Math.round(rawAverage):Math.round(rawAverage*100)/100;
      const avgHeaderCol=(()=>{for(let c=1;c<=ws.columnCount;c++)if(norm(htmlCellText(ws.getCell(15,c).value))==='media')return c;return null;})();
      const honourCol=(()=>{for(let c=1;c<=ws.columnCount;c++)if(norm(htmlCellText(ws.getCell(15,c).value)).includes('quadro de honra'))return c;return null;})();
      const obsCol=(()=>{for(let c=1;c<=ws.columnCount;c++)if(norm(htmlCellText(ws.getCell(15,c).value))==='observacao')return c;return null;})();
      if(avgHeaderCol)cellValue(ws.getCell(row,avgHeaderCol),average);
      if(obsCol)cellValue(ws.getCell(row,obsCol),situation);
      if(honourCol)cellValue(ws.getCell(row,honourCol),'');
    });

    // Remove do PDF todas as linhas de alunos vazias; mantém integralmente o rodapé original.
    const keepRows=[];
    for(let r=1;r<firstDataRow+group.alunos.length;r++)keepRows.push(r);
    for(let r=footer+(group.alunos.length>capacity?group.alunos.length-capacity:0);r<=ws.rowCount;r++)keepRows.push(r);
    const keep=new Set(keepRows);
    const html=renderWorksheetHtmlFiltered(ws,keep);
    const host=document.createElement('div');
    host.className='sge-pauta-modelo-excel';
    host.style.cssText='position:relative;width:420mm;max-width:none;margin:0;padding:0;background:#fff;color:#111;font-family:Arial,sans-serif;box-sizing:border-box;';
    host.innerHTML=html;
    addTemplateImages(ws,workbook,host);
    return host;
  }
  function renderWorksheetHtmlFiltered(ws,keepRows){
    const maxCol=ws.columnCount,visibleCols=[];
    for(let c=1;c<=maxCol;c++)if(!ws.getColumn(c).hidden)visibleCols.push(c);
    const rowIndexes=[...keepRows].sort((a,b)=>a-b),merges=(ws.model?.merges||[]).map(parseRange).filter(Boolean);
    const mergeByStart=new Map(),covered=new Set();
    merges.forEach(m=>{
      const cols=visibleCols.filter(c=>c>=m.c1&&c<=m.c2),rows=rowIndexes.filter(r=>r>=m.r1&&r<=m.r2);
      if(!cols.length||!rows.length)return;
      mergeByStart.set(rows[0]+':'+cols[0],{rowspan:rows.length,colspan:cols.length,masterRow:m.r1,masterCol:m.c1});
      rows.forEach((r,ri)=>cols.forEach((c,ci)=>{if(ri||ci)covered.add(r+':'+c);}));
    });
    const totalWidth=visibleCols.reduce((sum,c)=>sum+colWidthMm(ws.getColumn(c).width),0)||1;
    const colgroup='<colgroup>'+visibleCols.map(c=>'<col style="width:'+((colWidthMm(ws.getColumn(c).width)/totalWidth)*100).toFixed(4)+'%">').join('')+'</colgroup>';
    const body=rowIndexes.map(r=>{
      const row=ws.getRow(r),height=row.height||13.2;
      let cells='';
      visibleCols.forEach(c=>{
        if(covered.has(r+':'+c))return;
        const merge=mergeByStart.get(r+':'+c)||{rowspan:1,colspan:1};
        const cell=merge.masterRow?ws.getCell(merge.masterRow,merge.masterCol):row.getCell(c);
        const value=htmlCellText(cell.value);
        cells+='<td rowspan="'+merge.rowspan+'" colspan="'+merge.colspan+'" style="'+excelCellCss(cell)+'">'+(value?esc(value).replace(/\n/g,'<br>'):'')+'</td>';
      });
      return '<tr style="height:'+rowHeightPt(height)+'pt">'+cells+'</tr>';
    }).join('');
    return '<table style="width:420mm;table-layout:fixed;border-collapse:collapse;border-spacing:0;background:#fff;color:#111;font-family:Arial,sans-serif">'+colgroup+'<tbody>'+body+'</tbody></table>';
  }
  async function pdfBlob(group,sequence,year,notas){
    const clone=await makePrintClone(group,sequence,year,notas);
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
    const user=window.currentUser||null;
    if(!user||(user.role!=='admin'&&!(user.role==='teacher'&&window.SGEFinancialMap&&window.SGEFinancialMap.canExport('normal')))){
      window.toast?.('A exportação da Pauta Geral normal não está autorizada pelo Administrador VIP.','error');return;
    }
    if(user.role==='teacher'&&!(window._sgeTeacherCanAccessDirectorTab&&window._sgeTeacherCanAccessDirectorTab('pautageral'))){window.toast?.('A Pauta Geral não foi autorizada pelo administrador.','error');return;}
    const btn=$('btn-pg-pdf'),oldNumber=window.S?.pautaNumero;
    if(btn)btn.disabled=true;
    try{
      await loadPdfLibraries(false);
      const group=await currentGroup(),groups=allGroups(await window.getAllAlunosAno());
      if(user.role==='teacher'&&!(window._sgeTeacherIsDirectorOfClass&&window._sgeTeacherIsDirectorOfClass(group.classe,group.turma)))throw new Error('Só pode exportar a Pauta Geral da turma em que é Director de Turma.');
      const sequence=sequenceGroups(groups).get(group.classe+'\u0000'+group.turma);
      if(!sequence)throw new Error('Não foi possível determinar o número sequencial desta pauta.');
      const year=String(window.S?.ano||'').trim();
      if(!year)throw new Error('O ano lectivo activo não está definido.');
      await window._sgeExigirDecisoesConselhoActualizadas?.(year);
      const notas=await window.getAllNotasAno();
      const blob=await pdfBlob(group,sequence,year,notas);
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='Pauta_'+safeName(group.classe)+'_'+safeName(group.turma)+'_'+safeName(year)+'.pdf';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      window.toast?.('Pauta PDF gerada: '+group.alunos.length+' alunos.','success');
    }catch(error){window.toast?.('Erro ao gerar PDF: '+(error.message||error),'error');}
    finally{if(window.S)window.S.pautaNumero=oldNumber||'';try{if(typeof window.loadPG==='function')await window.loadPG();}catch(restoreError){window.toast?.('Não foi possível restaurar o cabeçalho da pauta: '+(restoreError.message||restoreError),'error');}if(btn)btn.disabled=false;}
  }
  async function exportAll(){
    const user=window.currentUser||null;
    if(!user||(user.role!=='admin'&&!(user.role==='teacher'&&window.SGEFinancialMap&&window.SGEFinancialMap.canExport('normal')))){
      window.toast?.('A exportação das Pautas Gerais normais não está autorizada pelo Administrador VIP.','error');return;
    }
    if(user.role==='teacher'&&!(window._sgeTeacherCanAccessDirectorTab&&window._sgeTeacherCanAccessDirectorTab('pautageral'))){window.toast?.('A Pauta Geral não foi autorizada pelo administrador.','error');return;}
    const btn=$('btn-pg-pdf-all'),c=$('pg-cls'),t=$('pg-trm');
    const oldC=c?.value||'',oldT=t?.value||'',oldNumber=window.S?.pautaNumero;
    if(btn)btn.disabled=true;
    try{
      await loadPdfLibraries(true);
      let groups=allGroups(await window.getAllAlunosAno());
      if(user.role==='teacher')groups=groups.filter(group=>window._sgeTeacherIsDirectorOfClass&&window._sgeTeacherIsDirectorOfClass(group.classe,group.turma));
      if(!groups.length)throw new Error('Não existem turmas de Direcção autorizadas para gerar pautas.');
      const sequences=sequenceGroups(groups),year=String(window.S?.ano||'').trim();
      if(!year)throw new Error('O ano lectivo activo não está definido.');
      await window._sgeExigirDecisoesConselhoActualizadas?.(year);
      const notas=await window.getAllNotasAno();
      const zip=new window.JSZip();
      for(let i=0;i<groups.length;i++){
        const group=groups[i],sequence=sequences.get(group.classe+'\u0000'+group.turma);
        const blob=await pdfBlob(group,sequence,year,notas);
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
