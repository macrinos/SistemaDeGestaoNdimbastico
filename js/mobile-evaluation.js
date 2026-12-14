(function(){
  'use strict';
  function enhanceMiniPauta(){
    const root=document.getElementById('mp-container');
    if(!root)return;
    const table=root.querySelector('#mp-main-table');
    if(!table)return;
    root.classList.add('sge-mobile-mini-pauta');
    const wrap=table.closest('.tbl-wrap');
    if(wrap)wrap.classList.add('sge-mp-table-wrap');
    table.classList.add('sge-mp-table');
    let hint=root.querySelector('.sge-mp-save-hint');
    if(!hint){
      hint=document.createElement('div');
      hint.className='sge-mp-save-hint no-print';
      hint.setAttribute('role','note');
      hint.textContent='Introduza a nota e avance para o campo seguinte. A gravação automática ocorre ao sair de cada campo; a sincronização mantém o fluxo normal do sistema.';
      if(wrap)wrap.parentNode.insertBefore(hint,wrap);
    }
    const editable=Array.from(table.querySelectorAll('input.ni:not(.calc):not(:disabled)'));
    editable.forEach((input,index)=>{
      input.classList.add('sge-mp-grade-input');
      input.setAttribute('inputmode','decimal');
      input.setAttribute('enterkeyhint',index===editable.length-1?'done':'next');
      input.setAttribute('autocomplete','off');
      input.setAttribute('aria-label',input.getAttribute('aria-label')||gradeLabel(input));
      if(input.dataset.sgeMobileEnhanced==='1')return;
      input.dataset.sgeMobileEnhanced='1';
      input.addEventListener('keydown',event=>{
        if(event.key!=='Enter')return;
        event.preventDefault();
        const current=editable.indexOf(input);
        const next=editable[current+1];
        if(next){next.focus();if(typeof next.select==='function')next.select();}
        else input.blur();
      });
    });
    table.querySelectorAll('tbody tr').forEach(row=>{
      const nameCell=row.children[1];
      if(nameCell)nameCell.classList.add('sge-mp-student-name');
    });
  }
  function gradeLabel(input){
    const row=input.closest('tr');
    const name=row&&row.children[1]?row.children[1].textContent.trim():'Aluno';
    const field=(input.dataset.campo||'').toUpperCase();
    return name+' — '+field;
  }

  function headerLabels(table){
    const rows=Array.from(table.querySelectorAll('thead tr'));
    if(!rows.length)return [];
    const grid=[];
    rows.forEach((row,ri)=>{
      grid[ri]=grid[ri]||[];
      let col=0;
      Array.from(row.children).forEach(cell=>{
        while(grid[ri][col])col++;
        const rs=Math.max(1,cell.rowSpan||1),cs=Math.max(1,cell.colSpan||1);
        for(let r=ri;r<ri+rs;r++){
          grid[r]=grid[r]||[];
          for(let c=col;c<col+cs;c++)grid[r][c]=cell;
        }
        col+=cs;
      });
    });
    const width=Math.max(0,...grid.map(r=>r.length));
    return Array.from({length:width},(_,col)=>{
      const parts=[];
      grid.forEach(row=>{
        const cell=row[col];
        const raw=cell?cell.cloneNode(true):null;\n        if(raw)raw.querySelectorAll('br').forEach(br=>br.replaceWith(' '));\n        const value=raw?raw.textContent.replace(/\\s+/g,' ').trim():'';
        if(value&&!parts.includes(value))parts.push(value);
      });
      return parts.join(' · ');
    });
  }
  function enhanceEvaluationTables(){
    const containers=[
      ...document.querySelectorAll('#pt-container'),
      ...document.querySelectorAll('#pg-container'),
      ...document.querySelectorAll('#tab-estatistica')
    ];
    containers.forEach(container=>{
      container.querySelectorAll('table').forEach(table=>{
        if(!table.querySelector('thead th'))return;
        const labels=headerLabels(table);
        if(!labels.length)return;
        table.classList.add('sge-eval-mobile-table');
        Array.from(table.querySelectorAll('tbody tr')).forEach(row=>{
          if(row.querySelector('td[colspan]'))return;
          row.classList.add('sge-eval-mobile-row');
          Array.from(row.cells).forEach((cell,index)=>{
            if(cell.tagName!=='TD')return;
            if(!cell.dataset.label)cell.dataset.label=labels[index]||('Coluna '+(index+1));
            if(index===1 && (container.id==='pt-container'||container.id==='pg-container'))cell.classList.add('sge-eval-student-name');
          });
        });
        if(container.id!=='pt-container'&&container.id!=='pg-container'&&!container.closest('#tab-estatistica'))return;
        let toolbar=table.parentElement&&table.parentElement.querySelector(':scope > .sge-eval-view-toolbar');
        if(!toolbar){
          toolbar=document.createElement('div');
          toolbar.className='sge-eval-view-toolbar no-print';
          toolbar.innerHTML='<span>Apresentação</span><button type="button" class="btn btn-sm sge-eval-view-toggle">Ver tabela</button>';
          table.parentElement.insertBefore(toolbar,table);
          const button=toolbar.querySelector('button');
          button.addEventListener('click',()=>{
            const active=container.classList.toggle('sge-eval-table-mode');
            container.querySelectorAll('.sge-eval-view-toggle').forEach(toggle=>{toggle.textContent=active?'Ver cartões':'Ver tabela';toggle.setAttribute('aria-pressed',active?'true':'false');});
          });
        }
      });
    });
  }
  function start(){
    enhanceMiniPauta();
    enhanceEvaluationTables();
    if(document.body&&!document.body.dataset.sgeEvaluationObserver){
      document.body.dataset.sgeEvaluationObserver='1';
      new MutationObserver(()=>{
        enhanceMiniPauta();
        enhanceEvaluationTables();
      }).observe(document.body,{childList:true,subtree:true});
    }
  }
  window.sgeMobileEvaluationRefresh=enhanceMiniPauta;
  window.sgeMobileEvaluationTablesRefresh=enhanceEvaluationTables;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();