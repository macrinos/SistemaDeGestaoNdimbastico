(function(){
  'use strict';
  function refresh(){
    document.querySelectorAll('#tab-matricula .card,#tab-dados .card,#tab-definicoes .card,#tab-users .card').forEach(card=>{
      if(card.querySelector('.fg,form,textarea,input,select'))card.classList.add('sge-mob-form-card');
    });
    const feed=document.getElementById('notif-list');
    if(feed){
      feed.classList.add('sge-mob-feed');
      Array.from(feed.children).forEach(item=>item.classList.add('sge-mob-feed-item'));
    }
    document.querySelectorAll('.empty').forEach(state=>{
      state.classList.add('sge-mob-empty-state');
      const text=(state.textContent||'').toLocaleLowerCase('pt');
      const loading=/a carregar|a processar|a verificar|a sincronizar|aguarde/.test(text);
      state.classList.toggle('sge-mob-skeleton-state',loading);
      if(loading)state.setAttribute('aria-busy','true');else state.removeAttribute('aria-busy');
    });
    const toasts=document.getElementById('toasts');
    if(toasts){
      toasts.setAttribute('aria-live','polite');
      toasts.setAttribute('aria-relevant','additions text');
      Array.from(toasts.querySelectorAll('.toast')).forEach(toast=>{
        toast.setAttribute('role',toast.classList.contains('er')?'alert':'status');
        toast.setAttribute('aria-live',toast.classList.contains('er')?'assertive':'polite');
      });
    }
    document.querySelectorAll('.mo').forEach(modal=>modal.classList.add('sge-mob-sheet'));
  }
  function start(){
    refresh();
    if(document.body&&!document.body.dataset.sgeUxObserver){
      document.body.dataset.sgeUxObserver='1';
      new MutationObserver(refresh).observe(document.body,{childList:true,subtree:true});
    }
  }
  window.sgeMobileUxRefresh=refresh;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();