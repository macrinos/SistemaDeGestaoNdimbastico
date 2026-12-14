(function(){
  'use strict';
  function enhanceMiniPauta(){
    const root=document.getElementById('mp-container');
    if(!root)return;
    root.querySelectorAll('#mp-main-table input.ni:not(.calc):not(:disabled)').forEach(input=>{
      input.setAttribute('inputmode','decimal');
      input.setAttribute('autocomplete','off');
      const row=input.closest('tr');
      const name=row&&row.children[1]?row.children[1].textContent.trim():'Aluno';
      const field=(input.dataset.campo||'').toUpperCase();
      if(!input.hasAttribute('aria-label'))input.setAttribute('aria-label',name+' — '+field);
      if(input.dataset.sgeEnterBound==='1')return;
      input.dataset.sgeEnterBound='1';
      input.addEventListener('keydown',event=>{
        if(event.key!=='Enter')return;
        event.preventDefault();
        const editable=Array.from(root.querySelectorAll('#mp-main-table input.ni:not(.calc):not(:disabled)'));
        const next=editable[editable.indexOf(input)+1];
        if(next){next.focus();if(typeof next.select==='function')next.select();}
        else input.blur();
      });
    });
  }
  function start(){
    enhanceMiniPauta();
    const root=document.getElementById('mp-container');
    if(root&&!root.dataset.sgeMiniPautaObserver){
      root.dataset.sgeMiniPautaObserver='1';
      new MutationObserver(enhanceMiniPauta).observe(root,{childList:true,subtree:true});
    }
  }
  window.sgeMobileEvaluationRefresh=enhanceMiniPauta;
  window.sgeMobileEvaluationTablesRefresh=function(){};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();