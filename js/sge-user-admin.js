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
  let cache = [], loading = false, credentialMap = [], credentialMapScope = '';
  function credentialMapStorageKey(){
    const projectId=String(window._SGE_ACTIVE_CFG&&window._SGE_ACTIVE_CFG.projectId||window._SB&&window._SB._schoolId||'').trim();
    const userId=String(window.currentUser&&window.currentUser.id||'').trim();
    return projectId&&userId?'sge_teacher_credentials_docx_v1:'+encodeURIComponent(projectId)+':'+encodeURIComponent(userId):'';
  }
  function persistCredentialMap(){
    const key=credentialMapStorageKey();
    if(!key)return false;
    credentialMapScope=key;
    try{
      if(!credentialMap.length){sessionStorage.removeItem(key);return true;}
      sessionStorage.setItem(key,JSON.stringify({savedAt:Date.now(),credentials:credentialMap}));
      return true;
    }catch(_){return false;}
  }
  function restoreCredentialMap(){
    const key=credentialMapStorageKey();
    if(!key){credentialMap=[];credentialMapScope='';return false;}
    if(credentialMapScope===key&&credentialMap.length)return true;
    try{
      const raw=sessionStorage.getItem(key);
      if(!raw){credentialMap=[];credentialMapScope=key;return false;}
      const saved=JSON.parse(raw);
      if(!saved||!Array.isArray(saved.credentials)){credentialMap=[];credentialMapScope=key;return false;}
      credentialMap=saved.credentials.filter(function(item){
        return item&&typeof item.name==='string'&&typeof item.email==='string'&&typeof item.password==='string';
      });
      credentialMapScope=key;
      return credentialMap.length>0;
    }catch(_){
      if(credentialMapScope!==key){credentialMap=[];credentialMapScope=key;return false;}
      return credentialMap.length>0;
    }
  }
  function applyTeacherRosterNames(){
    try{
      const roster=JSON.parse(localStorage.getItem('rh_prof_v2_rqmkhnzuovpcgrsbbcdm')||'null');
      const teachers=Array.isArray(roster&&roster.profs)?roster.profs:[];
      const byAuthId=new Map();
      teachers.forEach(function(teacher){
        const id=String(teacher&&teacher.authUserId||'').trim();
        if(!id)return;
        if(byAuthId.has(id)){byAuthId.set(id,null);return;}
        byAuthId.set(id,teacher);
      });
      cache=cache.map(function(user){
        if(!user||(user.profileRole||user.role)!=='teacher')return user;
        const teacher=byAuthId.get(String(user.id));
        return teacher?Object.assign({},user,{nome:teacher.nome}):user;
      });
    }catch(_){}
  }
  const sb = () => window._SB && window._SB._client;
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = (m,t) => (window.toast || console.log)(m,t || 'info');
  const isAdmin = () => !!(window.currentUser && window.currentUser.profileRole === 'admin' && window.currentUser.status === 'approved');
  const isVip = () => isAdmin() && window.currentUser.isVip === true;

  async function invoke(action, payload) {
    const client = sb();
    if (!client) throw new Error('Cliente Supabase indisponível.');
    const rawGeneration = window._SGE_RESET_GENERATION;
    if (rawGeneration === null || rawGeneration === undefined || rawGeneration === '') {
      throw new Error('Geração de segurança indisponível. Recarregue a aplicação antes de efectuar alterações.');
    }
    const generation = Number(rawGeneration);
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new Error('Geração de segurança inválida. Recarregue a aplicação antes de efectuar alterações.');
    }
    const headers = { ...(client.functions && client.functions.headers ? client.functions.headers : {}) };
    const clientInfoKey = Object.keys(headers).find(key => key.toLowerCase() === 'x-client-info') || 'x-client-info';
    const clientInfoBase = String(headers[clientInfoKey] || '').replace(/\s+sge-generation=\d+/g, '').trim();
    headers[clientInfoKey] = (clientInfoBase + ' sge-generation=' + generation).trim();
    const result = await client.functions.invoke('manage-users', {
      body: Object.assign({action:action},payload || {}),
      headers
    });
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
    if (!actions) return;
    let button = actions.querySelector('#btn-invite-user');
    if (!button) {
      button = document.createElement('button');
      button.id = 'btn-invite-user';
      button.className = 'btn btn-p btn-sm';
      button.type = 'button';
      button.textContent = '＋ Criar utilizador';
      actions.prepend(button);
    }
    if (!actions.querySelector('#btn-reconcile-generated-users')) {
      const reconcile = document.createElement('button');
      reconcile.id = 'btn-reconcile-generated-users';
      reconcile.className = 'btn btn-s btn-sm';
      reconcile.type = 'button';
      reconcile.textContent = '↻ Corrigir contas incompletas';
      actions.appendChild(reconcile);
    }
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
  function showTemporaryCredentials(modal, result, name, email) {
    const password = String(result.temporaryPassword || '');
    modal.innerHTML =
      '<div class="mo-box" style="max-width:560px">' +
      '<div class="mo-hd"><div class="mo-title">✓ Conta criada</div><button class="mo-close" type="button" data-close-created>✕</button></div>' +
      '<div class="alert a-in">A conta foi criada sem enviar qualquer e-mail. Entregue estas credenciais ao utilizador em privado.</div>' +
      '<div class="fg"><label class="fl">Nome</label><div class="fc">' + esc(name) + '</div></div>' +
      '<div class="fg"><label class="fl">E-mail de acesso</label><div class="fc">' + esc(email) + '</div></div>' +
      '<div class="fg"><label class="fl">Palavra-passe temporária</label><div style="display:flex;gap:6px"><input class="fc" id="sge-created-password" readonly value="' + esc(password) + '" style="font-family:monospace;font-weight:700"><button class="btn btn-s" type="button" id="sge-copy-created-password">Copiar</button></div></div>' +
      '<div class="alert a-wa">No primeiro acesso, o utilizador terá obrigatoriamente de definir uma palavra-passe pessoal.</div>' +
      '<div class="mo-ft"><button class="btn btn-p" type="button" data-close-created>Fechar</button></div></div>';
    modal.querySelectorAll('[data-close-created]').forEach(function(button){button.addEventListener('click',function(){modal.remove();});});
    const copyButton=modal.querySelector('#sge-copy-created-password');
    copyButton.addEventListener('click',async function(){
      const field=modal.querySelector('#sge-created-password');
      try {
        if(navigator.clipboard&&navigator.clipboard.writeText) await navigator.clipboard.writeText(password);
        else {field.select();document.execCommand('copy');}
        copyButton.textContent='Copiado';
      } catch(_) {field.focus();field.select();copyButton.textContent='Seleccionar e copiar';}
    });
  }

  function editor(user) {
    const editing = !!user, modal = document.createElement('div');
    if (document.getElementById('sge-user-editor')) document.getElementById('sge-user-editor').remove();
    modal.id = 'sge-user-editor'; modal.className = 'mo open'; modal.style.zIndex = '10050';
    const role = user ? (user.profileRole || user.role) : 'director';
    const roleOpts = Object.keys(ROLES).map(function(k){return '<option value="'+k+'" '+(role===k?'selected':'')+'>'+ROLES[k]+'</option>';}).join('');
    const status = user ? user.status : 'active';
    const statusOpts = ['pending','active','blocked'].map(function(k){return '<option value="'+k+'" '+(status===k?'selected':'')+'>'+({pending:'Pendente',active:'Activo',blocked:'Bloqueado'}[k])+'</option>';}).join('');
    modal.innerHTML =
      '<div class="mo-box" style="max-width:700px;max-height:92vh;overflow:auto">' +
      '<div class="mo-hd"><div class="mo-title">'+(editing?'✏️ Editar utilizador':'＋ Criar utilizador')+'</div><button class="mo-close" type="button" data-close-user>✕</button></div>' +
      '<div class="g2">' +
      '<div class="fg"><label class="fl">Nome completo *</label><input class="fc" id="sge-user-name" maxlength="160" value="'+esc(user && user.nome)+'"></div>' +
      '<div class="fg"><label class="fl">E-mail *</label><input class="fc" id="sge-user-email" type="email" maxlength="254" '+(editing?'disabled':'')+' value="'+esc(user && user.email)+'"></div>' +
      '<div class="fg"><label class="fl">Cargo</label><select class="fc" id="sge-user-role">'+roleOpts+'</select></div>' +
      '<div class="fg"><label class="fl">Estado</label><select class="fc" id="sge-user-status">'+statusOpts+'</select></div></div>' +
      '<div class="card mt" id="sge-user-pedagogical" style="padding:12px;'+(role==='teacher'?'':'display:none;')+'"><div class="card-title">Atribuições pedagógicas (apenas para professores)</div>' +
      '<div class="fg"><label class="fl">Disciplinas</label><div id="sge-user-discs" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:5px">'+checks('disc',DISC,user?user.disciplinas||[]:[])+'</div></div>' +
      '<div class="fg"><label class="fl">Classes</label><div id="sge-user-classes" style="display:flex;flex-wrap:wrap;gap:10px">'+checks('classes',CLASSES,user?user.classes||[]:[])+'</div></div>' +
      '<div class="fg"><label class="fl">Turmas</label><div id="sge-user-turmas" style="display:flex;flex-wrap:wrap;gap:8px">'+checks('turmas',TURMAS,user?user.turmas||[]:[])+'</div></div></div>' +
      '<div class="alert a-in" style="margin-top:10px">'+(editing?'As alterações serão aplicadas ao perfil e às permissões no servidor.':'Será criada uma conta directamente, sem envio de e-mail. A palavra-passe temporária será apresentada no final. Para membros da direcção e outros funcionários sem horário, deixe as atribuições pedagógicas vazias.')+'</div>' +
      '<div class="mo-ft"><button class="btn btn-s" type="button" data-close-user>Cancelar</button><button class="btn btn-p" type="button" id="sge-user-save">'+(editing?'Guardar alterações':'Criar utilizador')+'</button></div></div>';
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-close-user]').forEach(function(b){b.addEventListener('click',function(){modal.remove();});});
    const roleSelect=modal.querySelector('#sge-user-role');
    if(roleSelect)roleSelect.addEventListener('change',function(){
      const pedagogical=modal.querySelector('#sge-user-pedagogical');
      if(pedagogical)pedagogical.style.display=this.value==='teacher'?'':'none';
    });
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
          modal.remove();
          await loadUsers();
        } else {
          const result=await invoke('create_user',{full_name:name,email:email,role:roleValue,status:statusValue,disciplinas:disciplinas,classes:classes,turmas:turmas});
          showTemporaryCredentials(modal,result,name,email);
          loadUsers();
        }
      } catch(e){toast(e.message,'error');button.disabled=false;button.textContent=editing?'Guardar alterações':'Criar utilizador';}
    });
  }

  function card(user, pending) {
    const role=user.profileRole||user.role||'teacher', status=user.status||'pending';
    const last=user.lastSignInAt?new Date(user.lastSignInAt).toLocaleString('pt-AO'):'Ainda não iniciou sessão';
    const tags=(user.disciplinas||[]).map(function(d){return '<span style="font-size:10px;background:var(--bg0);padding:2px 6px;border-radius:8px">'+esc(d)+'</span>';}).join(' ');
    const statusLabel={active:'Activo',blocked:'Bloqueado',pending:'Pendente'}[status]||status;
    let buttons='';
    if(!isVip()) {
      buttons='<span style="font-size:11px;color:var(--tx3)">Consulta apenas</span>';
    } else if(pending) {
      buttons+='<button class="btn btn-g btn-xs" data-user-approve="'+esc(user.id)+'">✓ Aprovar</button>';
      buttons+='<button class="btn btn-s btn-xs" data-user-edit="'+esc(user.id)+'">✏️ Editar</button>';
      buttons+='<button class="btn btn-d btn-xs" data-user-reject="'+esc(user.id)+'">Rejeitar</button>';
    } else {
      buttons+='<button class="btn btn-s btn-xs" data-user-edit="'+esc(user.id)+'">✏️ Editar</button>';
      if(role==='teacher' && status==='active') buttons+='<button class="btn btn-yl btn-xs" data-user-restore="'+esc(user.id)+'">↺ Restaurar 1.º acesso</button>';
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
    ensureInviteButton();
    if(!isAdmin())return;
    if(!document.getElementById('tab-users')?.classList.contains('active'))return;
    const pendingDiv=document.getElementById('users-pending'), approvedDiv=document.getElementById('users-approved');
    if(!pendingDiv||!approvedDiv||loading)return;
    loading=true;pendingDiv.innerHTML='<div class="empty">A carregar utilizadores…</div>';
    try {
      const result=await invoke('list');cache=result.users||[];applyTeacherRosterNames();
      const term=(document.getElementById('users-search')?.value||'').trim().toLowerCase();
      const matches=function(u){return !term||[u.nome,u.email,ROLES[u.profileRole||u.role]].some(function(v){return String(v||'').toLowerCase().includes(term);});};
      const pending=cache.filter(function(u){return u.status==='pending';}).filter(matches);
      const others=cache.filter(function(u){return (u.status==='active'||u.status==='blocked')&&u.id!==window.currentUser.id;}).filter(matches);
      pendingDiv.innerHTML=pending.length?pending.map(function(u){return card(u,true);}).join(''):'<div class="empty"><div class="empty-ico">✉️</div><h3>Não existem utilizadores pendentes</h3></div>';
      approvedDiv.innerHTML=others.length?others.map(function(u){return card(u,false);}).join(''):'<div class="empty"><div class="empty-ico">👤</div><h3>Não existem outros utilizadores</h3></div>';
      ['users-pending-badge','mob-users-badge'].forEach(function(id){const el=document.getElementById(id);if(el){el.textContent=pending.length?String(pending.length):'';el.style.display=pending.length?'':'none';}});
    } catch(e) {
      pendingDiv.innerHTML='<div class="alert a-wa">Erro ao carregar utilizadores: '+esc(e.message)+'</div>';
      toast('Erro na gestão de utilizadores: '+e.message,'error');
    } finally {loading=false;}
  }

  async function restoreTeacherSession(id){
    if(!isVip())throw new Error('Apenas o Administrador VIP pode restaurar o primeiro acesso.');
    const user=cache.find(function(x){return x.id===id;});
    if(!user||((user.profileRole||user.role)!=='teacher'))throw new Error('A restauração está disponível apenas para contas de professores.');
    if(!confirm('Restaurar o primeiro acesso de '+user.nome+'? A palavra-passe pessoal será substituída pela palavra-passe inicial da conta e o professor terá de a alterar novamente.'))return;
    const result=await invoke('restore_first_access',{id:id});
    toast('Primeiro acesso restaurado para '+user.nome+'. Palavra-passe inicial: '+result.temporaryPassword+'. Entregue-a ao professor em privado.','success',9000);
    await loadUsers();
  }
  async function approveUser(id){await invoke('update',{id:id,status:'active'});toast('Utilizador aprovado e activado.','success');await loadUsers();}
  async function rejectUser(id){if(!confirm('Rejeitar o convite e eliminar a conta?'))return;await invoke('delete',{id:id});toast('Convite rejeitado e conta eliminada.','info');await loadUsers();}
  async function deleteUser(id){if(!confirm('Eliminar definitivamente esta conta e o respectivo acesso?'))return;await invoke('delete',{id:id});toast('Conta eliminada do Supabase Auth.','success');await loadUsers();}
  async function blockUser(id,blocked){await invoke('update',{id:id,status:blocked?'blocked':'active'});toast(blocked?'Conta bloqueada.':'Conta desbloqueada.','success');await loadUsers();}


  async function generateTeacherAccounts(){
    if(!isVip())throw new Error('Apenas o Administrador VIP pode gerar contas da Força de Trabalho.');
    if(!confirm('ATENÇÃO: os endereços @gmail.com são gerados automaticamente e não são verificados como caixas de correio reais. Podem coincidir com endereços existentes e não devem ser usados para recuperação por e-mail. As palavras-passe iniciais são previsíveis e terão de ser alteradas no primeiro acesso.\n\nContinuar com a criação das contas de professores, Direcção e pessoal administrativo?'))return null;
    const button=document.getElementById('btn-gerar-contas-professores');
    const status=document.getElementById('teacher-accounts-status');
    if(button){button.disabled=true;button.textContent='⏳ A gerar contas…';}
    if(status)status.innerHTML='<div class="alert a-in">A verificar a lista partilhada e a criar as contas no Supabase Auth…</div>';
    try{
      const result=await invoke('generate_teacher_accounts');
      credentialMap=Array.isArray(result.credentials)?result.credentials:[];
      persistCredentialMap();
      if(status){
        const errors=(result.conflicts||[]).map(x=>'<li>'+esc(x.name||'Professor')+': '+esc(x.reason||x.error||'Não foi possível criar a conta.')+'</li>').join('');
        status.innerHTML='<div class="alert a-in"><b>Processamento concluído.</b> Contas criadas: '+Number(result.created||0)+' (professores: '+Number(result.createdTeachers||0)+'; Direcção/administrativos: '+Number(result.createdStaff||0)+'). Já existentes: '+Number(result.alreadyExisted||0)+'. Problemas: '+Number(result.failed||0)+'.'+(credentialMap.length?'<p>As credenciais iniciais estão disponíveis para exportação em DOCX. Faça a exportação antes de sair desta sessão.</p>':'<p>Não foram geradas novas palavras-passe. As contas já existentes não foram alteradas.</p>')+(errors?'<details style="margin-top:8px"><summary>Ver ocorrências</summary><ul>'+errors+'</ul></details>':'')+'</div>';
      }
      const exportButton=document.getElementById('btn-mapa-credenciais-professores');
      if(exportButton)exportButton.disabled=!credentialMap.length;
      toast('Contas criadas: '+Number(result.created||0)+'. Já existentes: '+Number(result.alreadyExisted||0)+'.','success');
      await loadUsers();
      return result;
    }catch(e){
      if(status)status.innerHTML='<div class="alert a-wa">Erro ao gerar contas: '+esc(e.message)+'</div>';
      toast(e.message,'error');throw e;
    }finally{
      if(button){button.disabled=false;button.textContent='🔐 Gerar contas/credenciais dos professores';}
    }
  }
  async function deleteGeneratedAccounts(){
    if(!isVip())throw new Error('Apenas o Administrador VIP pode eliminar as contas geradas.');
    const button=document.getElementById('btn-eliminar-todas-contas-professores');
    const status=document.getElementById('teacher-accounts-status');
    if(!confirm('ATENÇÃO: serão eliminadas definitivamente as contas Auth e os perfis ligados aos professores, à Direcção e ao pessoal administrativo da Força de Trabalho. A conta Admin VIP, os alunos, as notas, as turmas, as disciplinas e as restantes definições escolares serão preservados. Esta operação não pode ser anulada.\n\nContinuar?'))return null;
    if(!confirm('Confirma a eliminação de TODAS as contas de professores e funcionários identificadas na Força de Trabalho?'))return null;
    if(button){button.disabled=true;button.textContent='⏳ A eliminar contas…';}
    if(status)status.innerHTML='<div class="alert a-in">A validar os vínculos e a eliminar as contas seleccionadas…</div>';
    try{
      const result=await invoke('delete_generated_accounts');
      credentialMap=[];
      const storageKey=credentialMapStorageKey();
      credentialMapScope=storageKey;
      try{if(storageKey)sessionStorage.removeItem(storageKey);}catch(_){}
      const failed=Array.isArray(result.failed)?result.failed:[];
      const skipped=Array.isArray(result.skipped)?result.skipped:[];
      if(status){
        const details=failed.map(x=>'<li>'+esc(x.name||x.email||x.id||'Conta')+': '+esc(x.reason||x.error||'Não foi possível eliminar.')+'</li>').join('');
        status.innerHTML='<div class="alert '+(failed.length?'a-wa':'a-in')+'"><b>Operação concluída.</b> Contas eliminadas: '+Number(result.deleted||0)+' (professores: '+Number(result.deletedTeachers||0)+'; Direcção/administrativos: '+Number(result.deletedStaff||0)+'). Contas preservadas ou não verificadas: '+Number(result.skipped||0)+'. Falhas: '+failed.length+'.'+(details?'<details style="margin-top:8px" open><summary>Ver contas não eliminadas</summary><ul>'+details+'</ul></details>':'')+'</div>';
      }
      toast('Contas eliminadas: '+Number(result.deleted||0)+'. Falhas: '+failed.length+'.',failed.length?'warning':'success');
      await loadUsers();
      return result;
    }catch(error){
      if(status)status.innerHTML='<div class="alert a-wa">Erro ao eliminar contas: '+esc(error.message)+'</div>';
      toast(error.message,'error');
      throw error;
    }finally{
      if(button){button.disabled=false;button.textContent='🗑️ Eliminar Todos';}
    }
  }
  async function exportCredentialsDocx(){
    restoreCredentialMap();
    if(!credentialMap.length)throw new Error('Não existem credenciais recém-geradas nesta base de dados e sessão. Gere as contas primeiro. As palavras-passe de contas já existentes não podem ser recuperadas por exportação.');
    if(!window.JSZip){
      await new Promise((resolve,reject)=>{
        const existing=document.querySelector('script[data-sge-jszip-fallback="1"]');
        if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',()=>reject(new Error('Não foi possível carregar a biblioteca DOCX.')),{once:true});return;}
        const script=document.createElement('script');
        script.src='https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
        script.async=true;script.dataset.sgeJszipFallback='1';
        script.onload=resolve;script.onerror=()=>{script.remove();reject(new Error('Não foi possível carregar a biblioteca DOCX. Verifique a ligação e tente novamente.'));};
        document.head.appendChild(script);
      });
    }
    if(!window.JSZip)throw new Error('A biblioteca DOCX não ficou disponível. Actualize a página e tente novamente.');
    const xml=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
    const para=(value,bold)=>'<w:p><w:r>'+(bold?'<w:rPr><w:b/></w:rPr>':'')+'<w:t xml:space="preserve">'+xml(value)+'</w:t></w:r></w:p>';
    const cell=value=>'<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>'+para(value,false)+'</w:tc>';
    const rows=[['N.º','Nome','Cargo / Perfil','E-mail de acesso','Palavra-passe inicial'],...credentialMap.map((x,i)=>[String(i+1),x.name,x.cargo||ROLES[x.role]||'Professor',x.email,x.password])];
    const tr=rows.map((r,i)=>'<w:tr>'+(i===0?'<w:trPr><w:tblHeader/></w:trPr>':'')+r.map((v,j)=>'<w:tc><w:tcPr><w:tcW w:w="'+([600,3000,3000,3900,2600][j])+'" w:type="dxa"/>'+(i===0?'<w:shd w:fill="DCE6F1"/>':'')+'</w:tcPr>'+para(v,i===0)+'</w:tc>').join('')+'</w:tr>').join('');
    const borders='<w:tblBorders><w:top w:val="single" w:sz="6" w:color="777777"/><w:left w:val="single" w:sz="6" w:color="777777"/><w:bottom w:val="single" w:sz="6" w:color="777777"/><w:right w:val="single" w:sz="6" w:color="777777"/><w:insideH w:val="single" w:sz="4" w:color="AAAAAA"/><w:insideV w:val="single" w:sz="4" w:color="AAAAAA"/></w:tblBorders>';
    const documentXml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+para('MAPA DE CREDENCIAIS — FORÇA DE TRABALHO',true)+para('Sistema de Gestão Escolar — Credenciais iniciais geradas em '+new Date().toLocaleDateString('pt-AO'),false)+para('Por segurança, cada utilizador deverá alterar a palavra-passe no primeiro acesso. Guarde este documento em local reservado.',false)+'<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>'+borders+'</w:tblPr><w:tblGrid><w:gridCol w:w="600"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/><w:gridCol w:w="3900"/><w:gridCol w:w="2600"/></w:tblGrid>'+tr+'</w:tbl><w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>';
    const zip=new JSZip();
    zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/document.xml',documentXml);
    zip.file('word/_rels/document.xml.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>');
    const blob=await zip.generateAsync({type:'blob'});
    const url=URL.createObjectURL(new Blob([blob],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
    const a=document.createElement('a');a.href=url;a.download='Mapa_Credenciais_Professores.docx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
    toast('Mapa DOCX gerado. Guarde-o em local seguro.','success');
  }

  function bind() {
    if(window._sgeUserAdminBound)return;window._sgeUserAdminBound=true;
    ensureInviteButton();
    restoreCredentialMap();
    const credentialExportButton=document.getElementById('btn-mapa-credenciais-professores');
    if(credentialExportButton)credentialExportButton.disabled=false;
    document.addEventListener('click',async function(e){
      const button=e.target.closest('#btn-invite-user');
      if(button){
        e.preventDefault();
        if(!isVip()){toast('Apenas o Administrador VIP pode criar utilizadores.','error');return;}
        editor(null);
        return;
      }
      const reconcile=e.target.closest('#btn-reconcile-generated-users');
      if(!reconcile)return;
      e.preventDefault();
      if(!isVip()){toast('Apenas o Administrador VIP pode reconciliar contas.','error');return;}
      if(!confirm('O sistema vai associar as contas Auth incompletas aos registos da Força de Trabalho, apenas quando nome, identificador e e-mail coincidirem. As palavras-passe não serão alteradas. Continuar?'))return;
      reconcile.disabled=true;
      const oldLabel=reconcile.textContent;
      reconcile.textContent='A corrigir…';
      try{
        const result=await invoke('reconcile_generated_accounts');
        const total=Number(result.reconciled||0);
        const failed=Array.isArray(result.failed)?result.failed:[];
        toast('Contas reconciliadas: '+total+' (professores: '+Number(result.reconciledTeachers||0)+'; Direcção/administrativos: '+Number(result.reconciledStaff||0)+'). Problemas: '+failed.length+'.','success',9000);
        await loadUsers();
        if(failed.length){
          const target=document.getElementById('users-pending');
          if(target)target.insertAdjacentHTML('afterbegin','<div class="alert a-wa"><b>Contas que precisam de revisão:</b><ul>'+failed.map(x=>'<li>'+esc(x.name||x.email)+': '+esc(x.reason)+'</li>').join('')+'</ul></div>');
        }
      }catch(error){toast(error.message,'error');}
      finally{reconcile.disabled=false;reconcile.textContent=oldLabel;}
    });
    document.addEventListener('click',async function(e){
      const b=e.target.closest('[data-user-approve],[data-user-edit],[data-user-block],[data-user-unblock],[data-user-delete],[data-user-reject],[data-user-restore]');
      if(!b)return;
      const id=b.dataset.userApprove||b.dataset.userEdit||b.dataset.userBlock||b.dataset.userUnblock||b.dataset.userDelete||b.dataset.userReject||b.dataset.userRestore;
      b.disabled=true;
      try {
        if(b.dataset.userApprove)await approveUser(id);
        else if(b.dataset.userEdit){const u=cache.find(function(x){return x.id===id;});if(u)editor(u);}
        else if(b.dataset.userBlock){if(confirm('Bloquear o acesso deste utilizador?'))await blockUser(id,true);}
        else if(b.dataset.userUnblock)await blockUser(id,false);
        else if(b.dataset.userDelete)await deleteUser(id);
        else if(b.dataset.userReject)await rejectUser(id);
        else if(b.dataset.userRestore)await restoreTeacherSession(id);
      } catch(err){toast(err.message,'error');b.disabled=false;}
    });

    document.addEventListener('click',async function(e){

      const gen=e.target.closest('#btn-gerar-contas-professores');
      if(gen){e.preventDefault();try{await generateTeacherAccounts();}catch(_){}return;}
      const deleteAll=e.target.closest('#btn-eliminar-todas-contas-professores');
      if(deleteAll){e.preventDefault();try{await deleteGeneratedAccounts();}catch(_){}return;}
      const docx=e.target.closest('#btn-mapa-credenciais-professores');
      if(docx){e.preventDefault();try{await exportCredentialsDocx();}catch(err){toast(err.message,'error');}return;}
    });

    // O botão actualizar já tem um handler legado que chama loadUsers;
    // a pesquisa usa o oninput existente e chama a função global substituída.
  }
  function renderCached(){
    applyTeacherRosterNames();
    const p=document.getElementById('users-pending'),a=document.getElementById('users-approved');if(!p||!a)return;
    const term=(document.getElementById('users-search')?.value||'').trim().toLowerCase();
    const matches=u=>!term||[u.nome,u.email,ROLES[u.profileRole||u.role]].some(v=>String(v||'').toLowerCase().includes(term));
    const pend=cache.filter(u=>u.status==='pending').filter(matches);
    const active=cache.filter(u=>(u.status==='active'||u.status==='blocked')&&u.id!==window.currentUser?.id).filter(matches);
    p.innerHTML=pend.length?pend.map(u=>card(u,true)).join(''):'<div class="empty"><h3>Não existem utilizadores pendentes</h3></div>';
    a.innerHTML=active.length?active.map(u=>card(u,false)).join(''):'<div class="empty"><h3>Não existem outros utilizadores</h3></div>';
  }
  window.loadUsers=loadUsers;
  const api={loadUsers:loadUsers,refreshLocalRoster:function(){applyTeacherRosterNames();renderCached();},approveUser:approveUser,rejectUser:rejectUser,deleteUser:deleteUser,restoreTeacherSession:restoreTeacherSession,search:renderCached,generateTeacherAccounts:generateTeacherAccounts,exportCredentialsDocx:exportCredentialsDocx};
  window.SGEUserAdmin=api;
  if(typeof window._sgeInstallUserAdmin==='function')window._sgeInstallUserAdmin(api);
  bind();
  console.info('[SGE-USER-ADMIN] Gestão integrada com Supabase Auth.');
})();