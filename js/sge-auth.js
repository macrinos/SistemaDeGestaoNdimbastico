/* SGE — Autenticação exclusiva pelo Supabase Auth.
   Sem registo público, passwords locais ou credenciais privilegiadas no cliente. */
(function () {
  'use strict';
  const clientReady = () => window._SB && window._SB._client && window._SB._client.auth;
  let client = null;
  let booted = false;

  function showError(message) {
    const el = document.getElementById('login-error');
    if (el) el.textContent = message;
  }

  function cargoLabel(role) {
    const map = {
      admin: 'Administrador',
      director: 'Director',
      subdirector_pedagogico: 'Subdirector Pedagógico',
      subdirector_administrativo: 'Subdirector Administrativo',
      chefe_secretaria: 'Chefe de Secretaria',
      secretario_administrativo: 'Secretário Administrativo',
      secretario_pedagogico: 'Secretário Pedagógico',
      teacher: 'Professor'
    };
    return map[role] || 'Utilizador';
  }

  function showInvitePasswordSetup(session) {
    if (document.getElementById('sge-invite-password-setup')) return;
    const modal = document.createElement('div');
    modal.id = 'sge-invite-password-setup';
    modal.className = 'mo open';
    modal.style.zIndex = '10060';
    modal.innerHTML = '<div class="mo-box sm"><div class="mo-hd"><div class="mo-title">🔐 Definir palavra-passe</div></div>' +
      '<p style="font-size:13px;color:var(--tx2);margin:8px 0 14px">Esta conta tem uma palavra-passe inicial. Por segurança, crie agora uma palavra-passe pessoal antes de entrar no sistema.</p>' +
      '<div class="fg"><label class="fl">Nova palavra-passe</label><input class="fc" id="sge-invite-pw" type="password" minlength="8" autocomplete="new-password"></div>' +
      '<div class="fg"><label class="fl">Confirmar palavra-passe</label><input class="fc" id="sge-invite-pw2" type="password" minlength="8" autocomplete="new-password"></div>' +
      '<div id="sge-invite-pw-error" style="font-size:12px;color:#ef4444;min-height:18px"></div>' +
      '<div class="mo-ft"><button class="btn btn-s" id="sge-invite-cancel" type="button">Sair</button><button class="btn btn-p" id="sge-invite-save" type="button">Definir palavra-passe</button></div></div>';
    document.body.appendChild(modal);
    const error = modal.querySelector('#sge-invite-pw-error');
    modal.querySelector('#sge-invite-cancel').addEventListener('click', async function () {
      modal.remove();
      await client.auth.signOut();
      showError('Convite não concluído. Pode abrir novamente o link recebido por e-mail.');
    });
    modal.querySelector('#sge-invite-save').addEventListener('click', async function () {
      const p1 = modal.querySelector('#sge-invite-pw').value;
      const p2 = modal.querySelector('#sge-invite-pw2').value;
      if (p1.length < 8) { error.textContent = 'A palavra-passe deve ter pelo menos 8 caracteres.'; return; }
      if (p1 !== p2) { error.textContent = 'As palavras-passe não coincidem.'; return; }
      const button = this; button.disabled = true; button.textContent = 'A guardar…';
      try {
        const metadata = Object.assign({}, session.user.user_metadata || {}, { sge_password_setup_required: false });
        const { error: updateError } = await client.auth.updateUser({ password: p1, data: metadata });
        if (updateError) throw updateError;
        modal.remove();
        await client.auth.signOut();
        showError('Palavra-passe actualizada. Inicie sessão com a nova palavra-passe.');
      } catch (e) {
        error.textContent = e.message || 'Não foi possível definir a palavra-passe.';
        button.disabled = false; button.textContent = 'Definir palavra-passe';
      }
    });
  }

  function isNetworkFailure(error) {
    const message = String(error && (error.message || error) || '');
    return !navigator.onLine || /fetch|network|timeout|offline|connection|load failed|failed to fetch|temporar/i.test(message);
  }

  function readOfflineProfile(userId) {
    try {
      const cached = JSON.parse(localStorage.getItem('sge_offline_profile') || 'null');
      if (!cached || cached.userId !== userId || !cached.profile || !cached.cachedAt) return null;
      // Limitar o acesso offline a sete dias desde a última validação online.
      if (Date.now() - cached.cachedAt > 7 * 24 * 60 * 60 * 1000) return null;
      if (cached.profile.status !== 'active') return null;
      return cached;
    } catch (_) { return null; }
  }

  function buildSessionUser(data, teacherExtra, session) {
    return {
      id: data.id,
      nome: data.full_name || session.user.email,
      email: data.email || session.user.email,
      cargo: cargoLabel(data.role),
      role: data.role || 'teacher',
      profileRole: data.role,
      isVip: data.role === 'admin' && data.isVip === true,
      status: 'approved',
      disciplinas: Array.isArray(teacherExtra.disciplinas) && teacherExtra.disciplinas.length ? teacherExtra.disciplinas : (Array.isArray(data.disciplinas) ? data.disciplinas : []),
      classes: Array.isArray(teacherExtra.classes) ? teacherExtra.classes : [],
      turmas: Array.isArray(teacherExtra.turmas) ? teacherExtra.turmas : [],
      teacherAssignments: Array.isArray(teacherExtra.assignments) ? teacherExtra.assignments : [],
      permissions: data.permissions || {},
      avatar_url: data.avatar_url || null,
      emojiPerfil: data.avatar_emoji || '👤'
    };
  }

  async function enterOfflineSession(session, cached) {
    if (!cached || !session || !session.user || cached.userId !== session.user.id) return false;
    // O estatuto VIP em cache nunca autoriza acesso administrativo offline.
    const offlineProfile = { ...cached.profile, isVip: false };
    const user = buildSessionUser(offlineProfile, cached.teacherExtra || {}, session);
    window.__SGE_OFFLINE_MODE = true;
    if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(user);
    window.currentUser = user;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    if (login) login.style.display = 'none';
    if (main) main.style.display = 'flex';
    if (typeof window._sgeStartSession !== 'function') {
      showError('A interface principal não foi inicializada. Actualize a página quando tiver ligação.');
      return false;
    }
    await window._sgeStartSession(user);
    window.dispatchEvent(new CustomEvent('sge-login-ok', { detail: { user, offline: true } }));
    showConnectionStatus();
    console.warn('[SGE-AUTH] Sessão offline iniciada com o último perfil validado. A revogação de acesso só pode ser confirmada após reconexão.');
    return true;
  }

  function showConnectionStatus() {
    let el = document.getElementById('sge-connection-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sge-connection-status';
      el.style.cssText = 'position:fixed;z-index:10070;top:8px;left:50%;transform:translateX(-50%);padding:7px 13px;border-radius:20px;font:600 12px system-ui;box-shadow:0 2px 12px #0003;pointer-events:none;white-space:nowrap';
      document.body.appendChild(el);
    }
    const offline = !navigator.onLine || !!window.__SGE_OFFLINE_MODE;
    el.textContent = offline ? '● MODO OFFLINE — alterações guardadas neste dispositivo' : '● LIGAÇÃO RESTABELECIDA — a sincronizar';
    el.style.background = offline ? '#92400e' : '#166534';
    el.style.color = '#fff';
    el.style.display = 'block';
    if (!offline) setTimeout(() => { if (el && el.isConnected) el.style.display = 'none'; }, 6000);
  }

  async function enterWithSession(session) {
    if (!session || !session.user) return false;
    // Se o dispositivo já sabe que está sem rede, evitar esperar pelo timeout
    // do Auth e retomar directamente o último perfil validado neste dispositivo.
    if (!navigator.onLine) {
      const cached = readOfflineProfile(session.user.id);
      if (cached) return enterOfflineSession(session, cached);
    }
    // Ler os metadados actuais no servidor: o JWT guardado no browser pode conter
    // metadados antigos depois de o Administrador restaurar o primeiro acesso.
    let authData = null, authError = null;
    try {
      const result = await client.auth.getUser();
      authData = result.data;
      authError = result.error;
    } catch (error) { authError = error; }
    if (authError || !authData || !authData.user) {
      const cached = isNetworkFailure(authError) ? readOfflineProfile(session.user.id) : null;
      if (cached) return enterOfflineSession(session, cached);
      showError(isNetworkFailure(authError)
        ? 'Não existe uma sessão offline válida neste dispositivo. Inicie sessão uma vez com Internet para activar o acesso offline.'
        : 'Não foi possível validar a sessão actual. Verifique a ligação e tente novamente.');
      return false;
    }
    session = Object.assign({}, session, { user: authData.user });
    let data = null;
    try {
      const result = await client.from('profiles')
        .select('id,full_name,email,role,status,disciplinas,permissions,avatar_url,avatar_emoji,created_at')
        .eq('id', session.user.id).single();
      if (result.error) throw result.error;
      data = result.data;
      if (!data) throw new Error('Perfil não encontrado.');
    } catch (error) {
      const cached = isNetworkFailure(error) ? readOfflineProfile(session.user.id) : null;
      if (cached) return enterOfflineSession(session, cached);
      showError(isNetworkFailure(error)
        ? 'Não foi possível carregar o perfil offline. Ligue-se à Internet e entre novamente.'
        : 'Não foi possível carregar o perfil desta conta: ' + (error.message || error));
      return false;
    }
    if (session.user.user_metadata && session.user.user_metadata.sge_password_setup_required) {
      showInvitePasswordSetup(session);
      return false;
    }
    if (data.status !== 'active' || data.role === 'pending') {
      if (data.status === 'pending' && session.user.user_metadata && session.user.user_metadata.sge_password_setup_required) {
        showInvitePasswordSetup(session);
        return false;
      }
      try { localStorage.removeItem('sge_offline_profile'); } catch (_) {}
      await client.auth.signOut();
      showError(data.status === 'blocked'
        ? 'Esta conta está bloqueada. Contacte o Administrador.'
        : 'A conta ainda não foi activada pelo Administrador.');
      return false;
    }
    // O VIP é validado no servidor pela data original de criação do perfil.
    // O espelho legado preserva createdAt; nunca o substitui pela data do último login.
    data.isVip = false;
    if (data.role === 'admin') {
      let existingMirror = null;
      const mirrorRead = await client.from('users').select('data').eq('id', data.id).maybeSingle();
      if (mirrorRead.error) console.warn('[SGE-AUTH] Não foi possível ler o espelho de utilizador:', mirrorRead.error.message);
      else existingMirror = mirrorRead.data;
      const legacyUser = {
        id: data.id, nome: data.full_name || session.user.email, email: data.email || session.user.email,
        cargo: cargoLabel(data.role), role: 'admin', status: 'approved', disciplinas: data.disciplinas || [],
        createdAt: data.created_at || (existingMirror && existingMirror.data && existingMirror.data.createdAt) || new Date().toISOString()
      };
      const mirrorWrite = await client.from('users').upsert({ id: data.id, data: legacyUser }, { onConflict: 'id' });
      if (mirrorWrite.error) console.warn('[SGE-AUTH] Não foi possível actualizar o espelho do perfil:', mirrorWrite.error.message);
      const vipCheck = await client.functions.invoke('manage-users', { body: { action: 'check_admin_vip' } });
      if (vipCheck.error) console.warn('[SGE-AUTH] Não foi possível validar o estatuto VIP; as áreas administrativas ficam bloqueadas:', vipCheck.error.message);
      data.isVip = !vipCheck.error && !!(vipCheck.data && vipCheck.data.isVip === true);
    }

    let teacherExtra = {};
    if (data.role === 'teacher') {
      try {
        const { data: permissionRow, error: permissionError } = await client.from('teacher_permissions')
          .select('data').eq('user_id', data.id).maybeSingle();
        if (permissionError) throw permissionError;
        teacherExtra = permissionRow && permissionRow.data ? permissionRow.data : {};
      } catch (error) {
        const cached = isNetworkFailure(error) ? readOfflineProfile(session.user.id) : null;
        if (cached) teacherExtra = cached.teacherExtra || {};
        else console.warn('[SGE-AUTH] Não foi possível carregar as atribuições do professor:', error.message);
      }
    }
    try {
      localStorage.setItem('sge_offline_profile', JSON.stringify({
        userId: data.id, profile: data, teacherExtra, cachedAt: Date.now()
      }));
    } catch (error) { console.warn('[SGE-AUTH] Não foi possível guardar perfil offline:', error); }
    window.__SGE_OFFLINE_MODE = false;
    showConnectionStatus();
    const user = buildSessionUser(data, teacherExtra, session);
    if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(user);
    window.currentUser = user;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    if (login) login.style.display = 'none';
    if (main) main.style.display = 'flex';
    if (typeof window._sgeStartSession === 'function') {
      await window._sgeStartSession(user);
      window.dispatchEvent(new CustomEvent('sge-login-ok', { detail: { user } }));
    } else {
      showError('A interface principal não foi inicializada. Actualize a página.');
      if (login) login.style.display = '';
      if (main) main.style.display = 'none';
      return false;
    }
    return true;
  }

  async function signIn() {
    if (!client) { showError('A ligação ao Supabase ainda não está pronta. Recarregue a página.'); return; }
    const email = (document.getElementById('login-email')?.value || '').trim().toLowerCase();
    const password = document.getElementById('login-password')?.value || '';
    if (!email || !password) { showError('Introduza o e-mail e a palavra-passe.'); return; }
    const btn = document.getElementById('btn-login');
    if (btn) { btn.disabled = true; btn.textContent = 'A autenticar…'; }
    showError('');
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await enterWithSession(data.session);
    } catch (error) {
      showError(error.message === 'Invalid login credentials'
        ? 'E-mail ou palavra-passe incorrectos.'
        : 'Não foi possível iniciar sessão: ' + error.message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Entrar'; }
    }
  }

  async function forgotPassword() {
    if (!client) { showError('A ligação ao Supabase ainda não está pronta.'); return; }
    const email = (document.getElementById('login-email')?.value || '').trim();
    if (!email) { showError('Introduza primeiro o seu e-mail no campo de login.'); return; }
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    showError(error ? error.message : 'Se o endereço estiver registado, receberá uma mensagem para redefinir a palavra-passe.');
  }

  function install() {
    if (booted || !clientReady()) return;
    booted = true;
    client = window._SB._client;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    // O estado visual inicial é controlado pelo bloqueio de arranque no HTML.
    // Não mostrar o login antes de terminar a restauração da sessão Supabase.
    document.querySelectorAll('.login-tabs, #register-form').forEach(el => el.remove());
    document.querySelectorAll('#login-screen [data-login="register"]').forEach(el => el.remove());

    document.addEventListener('click', function (event) {
      if (event.target.closest('#btn-login')) {
        event.preventDefault(); event.stopImmediatePropagation(); signIn();
      } else if (event.target.closest('#btn-register')) {
        event.preventDefault(); event.stopImmediatePropagation();
      } else if (event.target.closest('#btn-forgot-pw')) {
        event.preventDefault(); event.stopImmediatePropagation(); forgotPassword();
      } else if (event.target.closest('#logout-btn')) {
        event.preventDefault(); event.stopImmediatePropagation();
        client.auth.signOut().then(() => window.location.reload());
      }
    }, true);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' &&
          (event.target.id === 'login-email' || event.target.id === 'login-password')) {
        event.preventDefault(); event.stopImmediatePropagation(); signIn();
      }
    }, true);

    let initialAuthResolved = false;
    function finishInitialAuth(showLogin) {
      if (initialAuthResolved) return;
      initialAuthResolved = true;
      if (showLogin) {
        if (login) login.style.display = 'flex';
        if (main) main.style.display = 'none';
      }
      document.documentElement.classList.remove('sge-auth-pending');
      const bootScreen = document.getElementById('sge-auth-boot-screen');
      if (bootScreen) bootScreen.remove();
    }

    // Esperar pela restauração da sessão persistida antes de revelar qualquer
    // ecrã. Isto elimina o salto visual login -> aplicação em cada actualização.
    client.auth.getSession().then(async ({ data, error }) => {
      if (error) console.warn('[SGE-AUTH] Não foi possível restaurar a sessão:', error.message);
      if (data && data.session) {
        const entered = await enterWithSession(data.session);
        finishInitialAuth(!entered);
      } else {
        finishInitialAuth(true);
      }
    }).catch(error => {
      console.warn('[SGE-AUTH] Falha ao verificar a sessão inicial:', error);
      finishInitialAuth(true);
    });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (typeof finishInitialAuth === 'function') finishInitialAuth(true);
        window.__SGE_OFFLINE_MODE = false;
        window.currentUser = null;
        try { localStorage.removeItem('sge_offline_profile'); } catch (_) {}
        const status = document.getElementById('sge-connection-status');
        if (status) status.style.display = 'none';
        if (login) login.style.display = 'flex';
        if (main) main.style.display = 'none';
      }
    });
    window.addEventListener('offline', showConnectionStatus);
    window.addEventListener('online', async () => {
      showConnectionStatus();
      // Revalidar no servidor assim que a rede regressar; contas bloqueadas
      // ou removidas deixam de poder continuar a sessão.
      try {
        const { data } = await client.auth.getSession();
        if (data && data.session) await enterWithSession(data.session);
      } catch (error) {
        console.warn('[SGE-AUTH] Revalidação após reconexão adiada:', error.message);
      }
    });
    showConnectionStatus();
    console.info('[SGE-AUTH] Supabase Auth ligado; registo público desactivado; cache de sessão offline activo.');
  }

  function revealLoginIfAuthUnavailable() {
    document.documentElement.classList.remove('sge-auth-pending');
    const bootScreen = document.getElementById('sge-auth-boot-screen');
    if (bootScreen) bootScreen.remove();
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    if (login) login.style.display = 'flex';
    if (main) main.style.display = 'none';
    showError('Não foi possível inicializar a autenticação. Verifique a ligação e actualize a página.');
  }

  if (clientReady()) install();
  else if (window._SB_CONFIG_MISSING) revealLoginIfAuthUnavailable();
  else window.addEventListener('supabase-ready', () => {
    if (clientReady()) install();
    else revealLoginIfAuthUnavailable();
  }, { once: true });
  // O ecrã inicial é libertado apenas por finishInitialAuth(), após validar a sessão.
})();
