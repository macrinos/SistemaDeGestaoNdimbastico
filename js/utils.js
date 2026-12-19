function _abrirModalEditarUser(uid, nomeAtual) {
  const ex = document.getElementById('mo-edit-user-tmp'); if(ex) ex.remove();
  const mo = document.createElement('div');
  mo.id = 'mo-edit-user-tmp'; mo.className = 'mo';
  mo.innerHTML = `<div class="mo-box sm">
    <div class="mo-hd"><div class="mo-title">✏️ Editar Utilizador</div>
      <button class="mo-close" onclick="document.getElementById('mo-edit-user-tmp').remove()">✕</button></div>
    <div class="fg"><label class="fl">Nome completo</label>
      <input type="text" class="fc" id="eu-nome" value="${(nomeAtual||'').replace(/"/g,'&quot;')}"></div>
    <div class="fg"><label class="fl">Cargo / Função</label>
      <input type="text" class="fc" id="eu-cargo" placeholder="ex: Professor de Matemática"></div>
    <div class="mo-ft">
      <button class="btn btn-s" onclick="document.getElementById('mo-edit-user-tmp').remove()">Cancelar</button>
      <button class="btn btn-p" id="btn-eu-save">💾 Guardar</button>
    </div>
  </div>`;
  document.body.appendChild(mo); mo.style.display='flex';
  if(typeof dbGet==='function') dbGet('users', uid).then(u => {
    if(u && u.cargo) { const cel=document.getElementById('eu-cargo'); if(cel) cel.value=u.cargo; }
  });
  document.getElementById('btn-eu-save').addEventListener('click', async () => {
    const nome=(document.getElementById('eu-nome')?.value||'').trim();
    const cargo=(document.getElementById('eu-cargo')?.value||'').trim();
    if (!nome) { if(typeof toast==='function') toast('Nome obrigatório.','error'); return; }
    const u = await dbGet('users', uid); if (!u) return;
    u.nome=nome; if(cargo) u.cargo=cargo; u._updatedAt=Date.now();
    if(typeof fbWrite==='function') fbWrite('users', uid, u);
    if(typeof dbPut==='function') await dbPut('users', u);
    if(typeof toast==='function') toast('Dados actualizados!','success');
    mo.remove(); if(typeof loadUsers==='function') loadUsers();
  });
}
