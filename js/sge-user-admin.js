/* SGE — Gestão de utilizadores via Supabase Auth e Edge Function.
   Não usa service_role no navegador. */
(function () {
  'use strict';
  const ROLES = {
    admin:'Administrador', director:'Director', subdirector_pedagogico:'Subdirector Pedagógico',
    subdirector_administrativo:'Subdirector Administrativo', chefe_secretaria:'Chefe de Secretaria',
    secretario_administrativo:'Secretário Administrativo', secretario_pedagogico:'Secretário Pedagógico',
    teacher:'Professor'
  };
  const DISC = ['Língua Portuguesa','Língua Inglesa','Língua Francesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
  const CLASSES = [['7','7ª Classe'],['8','8ª Classe'],['9','9ª Classe'],['EJA1','1º Ano EJA'],['EJA2','2º Ano EJA']];
  const TURMAS = 'ABCDEFGHIJKLMNOPQR'.split('');
  let cache = [], loading = false;
  const sb = () => window._SB && window._SB._client;
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = (m,t) => (window.toast || console.log)(m,t || 'info');
  const isAdmin = () => !!(window.currentUser && window.currentUser.profileRole === 'admin' && window.currentUser.status === 'approved');

  async function invoke(action, payload) {
    const client = sb();
    if (!client) throw new Error('Cliente Supabase indisponível.');
    const result = await client.functions.invoke('manage-users', {body:Object.assign({action:action},payload || {})});
    if (result.error) {
      let message = result.error.message || 'Erro na operação.';
      try { if (result.error.context && result.error.context.json) { const b = await result.error.context.json(); message = b.error || message; } } catch (_) {}
      throw new Error(message);
    }
    if (result.data && result.data.error) throw new Error(result.data.error);
    return result.data || {};
  }

  function ensureInviteButton() {
    const actions = document.querySelector('#tab-users .sh-actions');
    if (!actions || actions.querySelector('#btn-invite-user')) return;
    const button = document.createElement('button');
    button.id = 'btn-invite-user'; button.className = 'btn btn-p btn-sm';
    button.textContent = '＋ Convidar utilizador';
    button.addEventListener('click', function(){ editor(null); });
    actions.prepend(button);
  }

  function checks(id, items, selected, labelFn) {
    return items.map(function(item){
      const value = Array.isArray(item) ? item[0] : item;
      const label = Array.isArray(item) ? item[1] : item;
      return '<label style="font-size:12px;display:flex;gap:5px;align-items:center"><input type="checkbox" value="' +
        esc(value) + '" ' + (selected.indexOf(value) >= 0 ? 'checked' : '') + '>' +
        esc(labelFn ? labelFn(value,label) : label) + '</label>';
    }).join('');
  }
  function editor(user) {
    const editing = !!user, modal = document.createElement('div');
    if (document.getElementById('sge-user-editor')) document.getElementById('sge-user-editor').remove();
    modal.id = 'sge-user-editor'; modal.className = 'mo open'; modal.style.zIndex = '10050';
    const role = user ? (user.profileRole || user.role) : 'teacher';
    const roleOpts = Object.keys(ROLES).map(function(k){return '<option value="'+k+'" '+(role===k?'selected':'')+'>'+ROLES[k]+'</option>';}).join('');
    const status = user ? user.status : 'pending';
    const statusOpts = ['pending','active','blocked'].map(function(k){return '<option value="'+k+'" '+(status===k?'selected':'')+'>'+({pending:'Pendente',active:'Activo',blocked:'Bloqueado'}[k])+'</option>';}).join('');
    modal.innerHTML =
      '<div class="mo-box" style="max-width:700px;max-height:92vh;overflow:auto">' +
      '<div class="mo-hd"><div class="mo-title">'+(editing?'✏️ Editar utilizador':'✉️ Convidar utilizador')+'</div><button class="mo-close" type="button" data-close-user>✕</button></div>' +
      '<div class="g2">' +
      '<div class="fg"><label class="fl">Nome completo *</label><input class="fc" id="sge-user-name" maxlength="160" value="'+esc(user && user.nome)+'"></div>' +
      '<div class="fg"><label class="fl">E-mail *</label><input class="fc" id="sge-user-email" type="email" maxlength="254" '+(editing?'disabled':'')+' value="'+esc(user && user.email)+'"></div>' +
      '<div class="fg"><label class="fl">Cargo</label><select class="fc" id="sge-user-role">'+roleOpts+'</select></div>' +
      '<div class="fg"><label class="fl">Estado</label><select class="fc" id="sge-user-status">'+statusOpts+'</select></div></div>' +
      '<div class="card mt" style="padding:12px"><div class="card-title">Atribuições pedagógicas</div>' +
      '<div class="fg"><label class="fl">Disciplinas</label><div id="sge-user-discs" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:5px">'+checks('disc',DISC,user?user.disciplinas||[]:[])+'</div></div>' +
      '<div class="fg"><label class="fl">Classes</label><div id="sge-user-classes" style="display:flex;flex-wrap:wrap;gap:10px">'+checks('classes',CLASSES,user?user.classes||[]:[])+'</div></div>' +
      '<div class="fg"><label class="fl">Turmas</label><div id="sge-user-turmas" style="display:flex;flex-wrap:wrap;gap:8px">'+checks('turmas',TURMAS,user?user.turmas||[]:[])+'</div></div></div>' +
      '<div class="alert a-in" style="margin-top:10px">'+(editing?'As alterações serão aplicadas ao perfil e às permissões no servidor.':'Será enviado um convite por e-mail. O utilizador define a própria palavra-passe.')+'</div>' +
      '<div class="mo-ft"><button class="btn btn-s" type="button" data-close-user>Cancelar</button><button class="btn btn-p" type="button" id="sge-user-save">'+(editing?'Guardar alterações':'Enviar convite')+'</button></div></div>';
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-close-user]').forEach(function(b){b.addEventListener('click',function(){modal.remove();});});
    modal.querySelector('#sge-user-save').addEventListener('click',async function(){
      const button=this, name=modal.querySelector('#sge-user-name').value.trim();
      const email=modal.querySelector('#sge-user-email').value.trim().toLowerCase();
      const roleValue=modal.querySelector('#sge-user-role').value, statusValue=modal.querySelector('#sge-user-status').value;
      const selected=function(id){return Array.from(modal.querySelectorAll('#'+id+' input:checked')).map(function(x){return x.value;});};
      const disciplinas=selected('sge-user-discs'), classes=selected('sge-user-classes'), turmas=selected('sge-user-turmas');
      if(name.length<3 || (!editing && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))){toast('Indique um nome completo e um e-mail válido.','error');return;}
      button.disabled=true;button.textContent='A guardar…';
      try {
        if(editing) {
          await invoke('update',{id:user.id,full_name:name,role:roleValue,status:statusValue,disciplinas:disciplinas,classes:classes,turmas:turmas});
          toast('Utilizador actualizado.','success');
        } else {
          await invoke('invite',{full_name:name,email:email,role:roleValue,disciplinas:disciplinas,classes:classes,turmas:turmas});
          toast('Convite enviado para '+email+'.','success');
        }
        modal.remove();await loadUsers();
      } catch(e){toast(e.message,'error');button.disabled=false;button.textContent=editing?'Guardar alterações':'Enviar convite';}
    });
  }

  function card(user, pending) {
    const role=user.profileRole||user.role||'teacher', status=user.status||'pending';
    const last=user.lastSignInAt?new Date(user.lastSignInAt).toLocaleString('pt-AO'):'Ainda não iniciou sessão';
    const tags=(user.disciplinas||[]).map(function(d){return '<span style="font-size:10px;background:var(--bg0);padding:2px 6px;border-radius:8px">'+esc(d)+'</span>';}).join(' ');
    const statusLabel={active:'Activo',blocked:'Bloqueado',pending:'Pendente'}[status]||status;
    let buttons='';
    if(pending) {
      buttons+='<button class="btn btn-g btn-xs" data-user-approve="'+esc(user.id)+'">✓ Aprovar</button>';
      buttons+='<button class="btn btn-s btn-xs" data-user-edit="'+esc(user.id)+'">✏️ Editar</button>';
      buttons+='<button class="btn btn-d btn-xs" data-user-reject="'+esc(user.id)+'">Rejeitar</button>';
    } else {
      buttons+='<button class="btn btn-s btn-xs" data-user-edit="'+esc(user.id)+'">✏️ Editar</button>';
      if(status==='blocked') buttons+='<button class="btn btn-g btn-xs" data-user-unblock="'+esc(user.id)+'">Desbloquear</button>';
      else buttons+='<button class="btn btn-s btn-xs" data-user-block="'+esc(user.id)+'">Bloquear</button>';
      buttons+='<button class="btn btn-d btn-xs" data-user-delete="'+esc(user.id)+'">Eliminar</button>';
    }
    return '<div class="user-card" style="background:var(--bg2);border:1px solid var(--br);border-radius:8px;padding:12px;margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
      '<div style="flex:1;min-width:200px"><div style="font-weight:700;font-size:13px">'+esc(user.nome)+' '+(role==='admin'?'<span style="font-size:10px;background:#f59e0b;color:#fff;padding:1px 7px;border-radius:10px">ADMIN</span>':'')+'</div>' +
      '<div style="font-size:11px;color:var(--tx3)">'+esc(user.email)+'</div><div style="font-size:11px;color:var(--tx2);margin-top:3px">'+esc(ROLES[role]||role)+' · '+statusLabel+'</div>' +
      '<div style="font-size:10px;color:var(--tx3);margin-top:3px">Último acesso: '+esc(last)+'</div>' +
      (tags?'<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px">'+tags+'</div>':'')+'</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">'+buttons+'</div></div>';
  }

  async function loadUsers() {
    if(!isAdmin())return;
    const pendingDiv=document.getElementById('users-pending'), approvedDiv=document.getElementById('users-approved');
    if(!pendingDiv||!approvedDiv||loading)return;
    loading=true;pendingDiv.innerHTML='<div class="empty">A carregar utilizadores…</div>';
    try {
      const result=await invoke('list');cache=result.users||[];
      const term=(document.getElementById('users-search')?.value||'').trim().toLowerCase();
      const matches=function(u){return !term||[u.nome,u.email,ROLES[u.profileRole||u.role]].some(function(v){return String(v||'').toLowerCase().includes(term);});};
      const pending=cache.filter(function(u){return u.status==='pending';}).filter(matches);
      const others=cache.filter(function(u){return (u.status==='active'||u.status==='blocked')&&u.id!==window.currentUser.id;}).filter(matches);
      pendingDiv.innerHTML=pending.length?pending.map(function(u){return card(u,true);}).join(''):'<div class="empty"><div class="empty-ico">✉️</div><h3>Não existem utilizadores pendentes</h3></div>';
      approvedDiv.innerHTML=others.length?others.map(function(u){return card(u,false);}).join(''):'<div class="empty"><div class="empty-ico">👤</div><h3>Não existem outros utilizadores</h3></div>';
      ensureInviteButton();
      ['users-pending-badge','mob-users-badge'].forEach(function(id){const el=document.getElementById(id);if(el){el.textContent=pending.length?String(pending.length):'';el.style.display=pending.length?'':'none';}});
    } catch(e) {
      pendingDiv.innerHTML='<div class="alert a-wa">Erro ao carregar utilizadores: '+esc(e.message)+'</div>';
      toast('Erro na gestão de utilizadores: '+e.message,'error');
    } finally {loading=false;}
  }

  async function approveUser(id){await invoke('update',{id:id,status:'active'});toast('Utilizador aprovado e activado.','success');await loadUsers();}
  async function rejectUser(id){if(!confirm('Rejeitar o convite e eliminar a conta?'))return;await invoke('delete',{id:id});toast('Convite rejeitado e conta eliminada.','info');await loadUsers();}
  async function deleteUser(id){if(!confirm('Eliminar definitivamente esta conta e o respectivo acesso?'))return;await invoke('delete',{id:id});toast('Conta eliminada do Supabase Auth.','success');await loadUsers();}
  async function blockUser(id,blocked){await invoke('update',{id:id,status:blocked?'blocked':'active'});toast(blocked?'Conta bloqueada.':'Conta desbloqueada.','success');await loadUsers();}

  function bind() {
    if(window._sgeUserAdminBound)return;window._sgeUserAdminBound=true;
    document.addEventListener('click',async function(e){
      const b=e.target.closest('[data-user-approve],[data-user-edit],[data-user-block],[data-user-unblock],[data-user-delete],[data-user-reject]');
      if(!b)return;
      const id=b.dataset.userApprove||b.dataset.userEdit||b.dataset.userBlock||b.dataset.userUnblock||b.dataset.userDelete||b.dataset.userReject;
      b.disabled=true;
      try {
        if(b.dataset.userApprove)await approveUser(id);
        else if(b.dataset.userEdit){const u=cache.find(function(x){return x.id===id;});if(u)editor(u);}
        else if(b.dataset.userBlock){if(confirm('Bloquear o acesso deste utilizador?'))await blockUser(id,true);}
        else if(b.dataset.userUnblock)await blockUser(id,false);
        else if(b.dataset.userDelete)await deleteUser(id);
        else if(b.dataset.userReject)await rejectUser(id);
      } catch(err){toast(err.message,'error');b.disabled=false;}
    });
    // O botão actualizar já tem um handler legado que chama loadUsers;
    // a pesquisa usa o oninput existente e chama a função global substituída.
  }
  function renderCached(){
    const p=document.getElementById('users-pending'),a=document.getElementById('users-approved');if(!p||!a)return;
    const term=(document.getElementById('users-search')?.value||'').trim().toLowerCase();
    const matches=u=>!term||[u.nome,u.email,ROLES[u.profileRole||u.role]].some(v=>String(v||'').toLowerCase().includes(term));
    const pend=cache.filter(u=>u.status==='pending').filter(matches);
    const active=cache.filter(u=>(u.status==='active'||u.status==='blocked')&&u.id!==window.currentUser?.id).filter(matches);
    p.innerHTML=pend.length?pend.map(u=>card(u,true)).join(''):'<div class="empty"><h3>Não existem utilizadores pendentes</h3></div>';
    a.innerHTML=active.length?active.map(u=>card(u,false)).join(''):'<div class="empty"><h3>Não existem outros utilizadores</h3></div>';
  }
  const api={loadUsers:loadUsers,approveUser:approveUser,rejectUser:rejectUser,deleteUser:deleteUser,search:renderCached};
  window.SGEUserAdmin=api;
  if(typeof window._sgeInstallUserAdmin==='function')window._sgeInstallUserAdmin(api);
  bind();
  console.info('[SGE-USER-ADMIN] Gestão integrada com Supabase Auth.');
})();