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
  function start(){
    enhanceMiniPauta();
    const root=document.getElementById('mp-container');
    if(root&&!root.dataset.sgeMpObserver){
      root.dataset.sgeMpObserver='1';
      new MutationObserver(enhanceMiniPauta).observe(root,{childList:true,subtree:true});
    }
  }
  window.sgeMobileEvaluationRefresh=enhanceMiniPauta;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();