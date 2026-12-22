/* SGE — Autenticação exclusiva pelo Supabase Auth.
   Sem registo público, passwords locais ou credenciais privilegiadas no cliente. */
(function () {
  'use strict';
  const clientReady = () => window._SB && window._SB._client && window._SB._client.auth;
  let client = null;
  let booted = false;
  const OFFLINE_CREDENTIAL_KEY = 'sge_offline_credential_v1';
  const OFFLINE_CREDENTIALS_KEY = 'sge_offline_credentials_v1';
  const OFFLINE_PROFILES_KEY = 'sge_offline_profiles_v1';
  const CACHE_OWNER_KEY = 'sge_operational_cache_owner_v1_rqmkhnzuovpcgrsbbcdm';
  const OFFLINE_PROFILE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
  const PBKDF2_ITERATIONS = 600000;

  function withTimeout(promise, ms, message) {
    let timer;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(message || 'A operação excedeu o tempo limite.');
          error.sgeTransient = true;
          reject(error);
        }, ms);
      })
    ]).finally(() => clearTimeout(timer));
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function deriveOfflineVerifier(password, salt, iterations) {
    if (!window.crypto || !window.crypto.subtle || typeof TextEncoder === 'undefined') {
      throw new Error('Este navegador não suporta a validação criptográfica offline.');
    }
    const material = await window.crypto.subtle.importKey(
      'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
    );
    return new Uint8Array(await window.crypto.subtle.deriveBits({
      name: 'PBKDF2', salt, iterations, hash: 'SHA-256'
    }, material, 256));
  }

  async function saveOfflineCredential(email, password, userId) {
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const verifier = await deriveOfflineVerifier(password, salt, PBKDF2_ITERATIONS);
    const record = {
      version: 1,
      email: String(email || '').trim().toLowerCase(),
      userId: String(userId || ''),
      salt: bytesToBase64(salt),
      verifier: bytesToBase64(verifier),
      iterations: PBKDF2_ITERATIONS,
      cachedAt: Date.now()
    };
    let records = {};
    try { records = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY) || '{}') || {}; } catch (_) {}
    records[record.email] = record;
    localStorage.setItem(OFFLINE_CREDENTIALS_KEY, JSON.stringify(records));
    // Manter leitura retrocompatível com dispositivos que só tinham um registo.
    localStorage.setItem(OFFLINE_CREDENTIAL_KEY, JSON.stringify(record));
  }

  function readOfflineCredential(email) {
    try {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      let records = {};
      try { records = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY) || '{}') || {}; } catch (_) {}
      const record = records[normalizedEmail] ||
        JSON.parse(localStorage.getItem(OFFLINE_CREDENTIAL_KEY) || 'null');
      if (!record || record.version !== 1 || record.email !== normalizedEmail ||
          !record.userId || !record.salt || !record.verifier ||
          !Number.isSafeInteger(record.iterations) || record.iterations < 100000 ||
          !record.cachedAt || Date.now() - record.cachedAt > OFFLINE_PROFILE_MAX_AGE) return null;
      return record;
    } catch (_) { return null; }
  }

  function clearOfflineCredential(email) {
    try {
      const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
      let records = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY) || '{}') || {};
      if (!normalizedEmail) {
        localStorage.removeItem(OFFLINE_CREDENTIALS_KEY);
        localStorage.removeItem(OFFLINE_CREDENTIAL_KEY);
        return;
      }
      delete records[normalizedEmail];
      localStorage.setItem(OFFLINE_CREDENTIALS_KEY, JSON.stringify(records));
      const legacy = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIAL_KEY) || 'null');
      if (legacy && legacy.email === normalizedEmail) localStorage.removeItem(OFFLINE_CREDENTIAL_KEY);
    } catch (_) {
      try { localStorage.removeItem(OFFLINE_CREDENTIAL_KEY); } catch (_) {}
    }
  }

  async function verifyOfflineCredential(email, password) {
    const record = readOfflineCredential(email);
    if (!record) return null;
    try {
      const candidate = await deriveOfflineVerifier(password, base64ToBytes(record.salt), record.iterations);
      const expected = base64ToBytes(record.verifier);
      if (candidate.length !== expected.length) return null;
      let difference = 0;
      for (let i = 0; i < candidate.length; i++) difference |= candidate[i] ^ expected[i];
      return difference === 0 ? record : null;
    } catch (error) {
      console.warn('[SGE-AUTH] Não foi possível validar a credencial offline:', error);
      return null;
    }
  }

  async function enterWithOfflineCredentials(email, password) {
    const credential = await verifyOfflineCredential(email, password);
    if (!credential) return false;
    const cached = readOfflineProfile(credential.userId);
    if (!cached || String(cached.profile.email || '').trim().toLowerCase() !==
        String(email || '').trim().toLowerCase()) return false;
    return enterOfflineSession({
      user: { id: credential.userId, email: credential.email }
    }, cached);
  }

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
      let profiles = {};
      try { profiles = JSON.parse(localStorage.getItem(OFFLINE_PROFILES_KEY) || '{}') || {}; } catch (_) {}
      const legacy = JSON.parse(localStorage.getItem('sge_offline_profile') || 'null');
      const cached = profiles[String(userId)] ||
        (legacy && legacy.userId === userId ? legacy : null);
      if (!cached || cached.userId !== userId || !cached.profile || !cached.cachedAt) return null;
      if (Date.now() - cached.cachedAt > OFFLINE_PROFILE_MAX_AGE) return null;
      if (cached.profile.status !== 'active') return null;
      return cached;
    } catch (_) { return null; }
  }

  function saveOfflineProfile(userId, profile, teacherExtra) {
    const cached = { userId, profile, teacherExtra, cachedAt: Date.now() };
    let profiles = {};
    try { profiles = JSON.parse(localStorage.getItem(OFFLINE_PROFILES_KEY) || '{}') || {}; } catch (_) {}
    profiles[String(userId)] = cached;
    localStorage.setItem(OFFLINE_PROFILES_KEY, JSON.stringify(profiles));
    localStorage.setItem('sge_offline_profile', JSON.stringify(cached));
  }

  function clearOfflineProfile(userId) {
    try {
      const profiles = JSON.parse(localStorage.getItem(OFFLINE_PROFILES_KEY) || '{}') || {};
      delete profiles[String(userId)];
      localStorage.setItem(OFFLINE_PROFILES_KEY, JSON.stringify(profiles));
      const legacy = JSON.parse(localStorage.getItem('sge_offline_profile') || 'null');
      if (!userId || (legacy && legacy.userId === userId)) localStorage.removeItem('sge_offline_profile');
    } catch (_) {
      try { localStorage.removeItem('sge_offline_profile'); } catch (_) {}
    }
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
    let cacheOwner = null;
    try { cacheOwner = localStorage.getItem(CACHE_OWNER_KEY); } catch (_) {}
    const expectedCacheOwner = String(session.user.id) + ':' + String((cached.profile && cached.profile.role) || 'teacher');
    if (!cacheOwner || cacheOwner !== expectedCacheOwner) {
      showError('Este dispositivo contém dados de outra sessão ou não tem a identidade da cache validada. Ligue-se à Internet e inicie sessão para actualizar os dados.');
      return false;
    }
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

  let connectionStatusTimer = null;
  function showConnectionStatus() {
    let el = document.getElementById('sge-connection-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sge-connection-status';
      el.style.cssText = 'position:fixed;z-index:10070;top:calc(8px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100vw - 24px);padding:7px 10px 7px 13px;border-radius:20px;font:600 12px system-ui;box-shadow:0 2px 12px #0003;white-space:nowrap;pointer-events:auto';
      const label = document.createElement('span');
      label.id = 'sge-connection-status-label';
      const close = document.createElement('button');
      close.type = 'button';
      close.id = 'sge-connection-status-close';
      close.textContent = '×';
      close.setAttribute('aria-label', 'Fechar aviso de ligação');
      close.style.cssText = 'border:0;background:transparent;color:inherit;font:700 18px/1 system-ui;padding:0 2px;cursor:pointer;touch-action:manipulation';
      close.addEventListener('click', () => {
        if (connectionStatusTimer) clearTimeout(connectionStatusTimer);
        el.style.display = 'none';
      });
      el.append(label, close);
      document.body.appendChild(el);
    }
    const offline = !navigator.onLine || !!window.__SGE_OFFLINE_MODE;
    const label = el.querySelector('#sge-connection-status-label');
    if (label) label.textContent = offline ? '● MODO OFFLINE — dados guardados neste dispositivo' : '● LIGAÇÃO RESTABELECIDA — Sync manual disponível';
    el.style.background = offline ? '#92400e' : '#166534';
    el.style.color = '#fff';
    el.style.display = 'flex';
    if (connectionStatusTimer) clearTimeout(connectionStatusTimer);
    connectionStatusTimer = setTimeout(() => { if (el && el.isConnected) el.style.display = 'none'; }, 5200);
  }

  async function enterWithSession(session) {
    if (!session || !session.user) return false;
    if (!navigator.onLine) {
      const cached = readOfflineProfile(session.user.id);
      if (cached) return enterOfflineSession(session, cached);
    }
    if (window.__SGE_OFFLINE_MODE && navigator.onLine) window.__SGE_OFFLINE_MODE = false;
    if (navigator.onLine && typeof window._sgeEnsureResetGeneration === 'function') {
      const generationValid = await withTimeout(
        window._sgeEnsureResetGeneration(), 7000,
        'Tempo limite ao validar a geração de segurança.'
      ).catch(() => false);
      if (!generationValid) {
        if (!window.__SGE_RESET_GENERATION_BLOCKED) {
          const cached = readOfflineProfile(session.user.id);
          if (cached) return enterOfflineSession(session, cached);
        }
        showError('Não foi possível validar a segurança do sistema. Verifique a ligação e tente novamente.');
        return false;
      }
    }
    // Ler os metadados actuais no servidor: o JWT guardado no browser pode conter
    // metadados antigos depois de o Administrador restaurar o primeiro acesso.
    let authData = null, authError = null;
    try {
      const result = await withTimeout(client.auth.getUser(), 7000, 'Tempo limite ao validar a sessão no servidor.');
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
      const result = await withTimeout(client.from('profiles')
        .select('id,full_name,email,role,status,disciplinas,permissions,avatar_url,avatar_emoji,created_at')
        .eq('id', session.user.id).single(), 7000, 'Tempo limite ao carregar o perfil no servidor.');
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
      clearOfflineProfile(data.id);
      clearOfflineCredential(data.email || session.user.email);
      await client.auth.signOut();
      showError(data.status === 'blocked'
        ? 'Esta conta está bloqueada. Contacte o Administrador.'
        : 'A conta ainda não foi activada pelo Administrador.');
      return false;
    }
    // O VIP é validado no servidor pela data original de criação do perfil.
    // O espelho legado preserva createdAt; nunca o substitui pela data do último login.
    // A identidade VIP da interface é determinada pelo e-mail autenticado no Supabase Auth.
    // As operações privilegiadas continuam autorizadas exclusivamente pela Edge Function.
    data.isVip = data.role === 'admin' &&
      String(session.user.email || '').trim().toLowerCase() === 'macrinondimba@gmail.com';
    const mobileAccountIsolation = window.__SGE_MOBILE_APP === true;
    let accountChanged = false;
    let previousCacheOwner = null;
    const currentCacheOwner = String(data.id) + ':' + String(data.role || '');
    if (mobileAccountIsolation) {
      try { previousCacheOwner = localStorage.getItem(CACHE_OWNER_KEY); } catch (_) {}
      accountChanged = previousCacheOwner !== currentCacheOwner;
      if (accountChanged) {
        const syncApi = window.SGESync;
        if (!syncApi || typeof syncApi.prepararNovaConta !== 'function') {
          showError('Não foi possível isolar os dados da sessão anterior. Actualize a aplicação e tente novamente.');
          await client.auth.signOut().catch(() => {});
          return false;
        }
        let isolation = null;
        try {
          isolation = await withTimeout(syncApi.prepararNovaConta({
            quarantinePending: true,
            quarantineOwner: previousCacheOwner || 'legacy-unidentified'
          }), 20000, 'Tempo limite ao preservar e isolar a cache da conta anterior.');
        } catch (error) { isolation = { ok: false, error }; }
        if (!isolation || !isolation.ok) {
          await client.auth.signOut().catch(() => {});
          showError(isolation && isolation.reason === 'quarantine-failed'
            ? 'Não foi possível preservar com segurança as alterações antigas. Nenhum dado foi apagado. Tente novamente ou contacte o Administrador.'
            : 'Não foi possível preparar uma cache isolada para esta conta. Nenhum dado anterior foi apagado. ' +
              (isolation && isolation.error ? isolation.error.message : 'Tente novamente.'));
          return false;
        }
      }
    }
    if (data.role === 'admin') {
      const legacyUser = {
        id: data.id, nome: data.full_name || session.user.email, email: data.email || session.user.email,
        cargo: cargoLabel(data.role), role: 'admin', status: 'approved', disciplinas: data.disciplinas || [],
        createdAt: data.created_at || new Date().toISOString()
      };
      const mirrorWrite = await withTimeout(
        client.from('users').upsert({ id: data.id, data: legacyUser }, { onConflict: 'id' }),
        5000, 'Tempo limite ao actualizar o espelho do perfil.'
      ).catch(error => ({ error }));
      if (mirrorWrite.error) console.warn('[SGE-AUTH] Não foi possível actualizar o espelho do perfil:', mirrorWrite.error.message);
    }

    let teacherExtra = {};
    if (data.role === 'teacher') {
      try {
        const { data: permissionRow, error: permissionError } = await withTimeout(
          client.from('teacher_permissions').select('data').eq('user_id', data.id).maybeSingle(),
          5000, 'Tempo limite ao carregar as permissões do professor.'
        );
        if (permissionError) throw permissionError;
        teacherExtra = permissionRow && permissionRow.data ? permissionRow.data : {};
      } catch (error) {
        const cached = isNetworkFailure(error) ? readOfflineProfile(session.user.id) : null;
        if (cached) teacherExtra = cached.teacherExtra || {};
        else console.warn('[SGE-AUTH] Não foi possível carregar as atribuições do professor:', error.message);
      }
    }
    try {
      saveOfflineProfile(data.id, { ...data, email: data.email || session.user.email }, teacherExtra);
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
      if (accountChanged) {
        try {
          if (!window.SGESync || typeof window.SGESync.sincronizarAgora !== 'function') {
            throw new Error('Motor de sincronização indisponível.');
          }
          const syncResult = await withTimeout(
            window.SGESync.sincronizarAgora({ force: true, manual: true, deferReload: true }),
            45000,
            'Tempo limite ao carregar os dados actualizados desta conta.'
          );
          if (!syncResult || syncResult.ok !== true) {
            throw new Error(syncResult && syncResult.blocked
              ? 'A validação de segurança do servidor não foi concluída.'
              : 'O servidor não confirmou a actualização dos dados.');
          }
          try { localStorage.setItem(CACHE_OWNER_KEY, currentCacheOwner); }
          catch (error) { throw new Error('Não foi possível identificar a cache desta conta: ' + error.message); }
          if (user.role === 'teacher' && typeof window._sgeRestrictTeacherLocalCache === 'function') {
            await window._sgeRestrictTeacherLocalCache();
          }
          if (typeof window.loadDash === 'function') await window.loadDash();
          if (user.role === 'admin' && user.isVip === true && typeof window.loadUsers === 'function') await window.loadUsers();
        } catch (error) {
          if (window.SGESync && typeof window.SGESync.parar === 'function') window.SGESync.parar();
          if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(null);
          window.currentUser = null;
          if (login) login.style.display = 'flex';
          if (main) main.style.display = 'none';
          await client.auth.signOut().catch(() => {});
          showError('A conta foi autenticada, mas os dados não puderam ser actualizados. A sessão não será aberta com cache incompleta. ' + (error.message || error));
          return false;
        }
      } else if (mobileAccountIsolation) {
        try { localStorage.setItem(CACHE_OWNER_KEY, currentCacheOwner); } catch (_) {}
      }
    } else {
      showError('A interface principal não foi inicializada. Actualize a página.');
      if (login) login.style.display = '';
      if (main) main.style.display = 'none';
      return false;
    }
    return true;
  }

  async function signIn() {
    const email = (document.getElementById('login-email')?.value || '').trim().toLowerCase();
    const password = document.getElementById('login-password')?.value || '';
    if (!email || !password) { showError('Introduza o e-mail e a palavra-passe.'); return; }
    const btn = document.getElementById('btn-login');
    if (btn) { btn.disabled = true; btn.textContent = 'A autenticar…'; }
    showError('');
    try {
      if (!navigator.onLine) {
        const enteredOffline = await enterWithOfflineCredentials(email, password);
        if (!enteredOffline) showError('Credenciais offline não reconhecidas neste dispositivo ou perfil expirado. Ligue-se à Internet e inicie sessão.');
        return;
      }
      if (!client) {
        const enteredOffline = await enterWithOfflineCredentials(email, password);
        if (!enteredOffline) showError('O serviço de autenticação não está carregado. Actualize a página quando tiver ligação à Internet.');
        return;
      }
      const { data, error } = await withTimeout(
        client.auth.signInWithPassword({ email, password }),
        9000,
        'Tempo limite ao contactar o servidor de autenticação.'
      );
      if (error) {
        if (error.message === 'Invalid login credentials') clearOfflineCredential(email);
        throw error;
      }
      const entered = await enterWithSession(data.session);
      if (entered && !window.__SGE_OFFLINE_MODE) {
        try { await saveOfflineCredential(email, password, data.session.user.id); }
        catch (cacheError) {
          console.warn('[SGE-AUTH] Não foi possível activar o acesso offline neste dispositivo:', cacheError);
        }
      }
    } catch (error) {
      if (isNetworkFailure(error)) {
        const enteredOffline = await enterWithOfflineCredentials(email, password).catch(() => false);
        if (enteredOffline) return;
        showError('Sem ligação e sem credenciais offline válidas neste dispositivo. Inicie sessão uma vez com Internet.');
      } else {
        showError(error.message === 'Invalid login credentials'
          ? 'E-mail ou palavra-passe incorrectos.'
          : 'Não foi possível iniciar sessão: ' + error.message);
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Entrar'; }
    }
  }

  async function logout() {
    if (window.__SGE_MOBILE_APP !== true) {
      if (client) {
        const { error } = await client.auth.signOut();
        if (error) { showError('Não foi possível terminar sessão: ' + error.message); return; }
      }
      window.currentUser = null;
      window.__SGE_OFFLINE_MODE = false;
      window.location.reload();
      return;
    }
    const btn = document.getElementById('logout-btn');
    const originalText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'A verificar alterações…'; }
    try {
      const syncApi = window.SGESync;
      if (!syncApi || typeof syncApi.prepararSaidaSessao !== 'function') {
        throw new Error('Não foi possível verificar a fila de sincronização. Actualize a aplicação e tente novamente.');
      }
      const result = await withTimeout(
        syncApi.prepararSaidaSessao(), 45000,
        'A sincronização das alterações pendentes demorou demasiado tempo. A sessão foi mantida.'
      );
      if (!result || !result.ok) {
        throw new Error(result && result.reason === 'offline'
          ? 'Existem alterações por sincronizar. Ligue-se à Internet antes de terminar sessão.'
          : result && result.reason === 'pending'
            ? 'Ainda existem alterações por sincronizar. A sessão foi mantida para proteger os seus dados. Verifique a ligação, as permissões ou a quota e tente novamente.'
            : 'Não foi possível confirmar que os dados estão seguros. A sessão foi mantida.');
      }
      if (syncApi && typeof syncApi.parar === 'function') syncApi.parar();
      if (client) {
        const { error } = await client.auth.signOut();
        if (error) throw error;
      }
      window.currentUser = null;
      window.__SGE_OFFLINE_MODE = false;
      window.location.reload();
    } catch (error) {
      const message = 'Não foi possível terminar sessão: ' + (error.message || error);
      if (typeof window.toast === 'function') window.toast(message, 'error', 7000);
      else showError(message);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = originalText || 'Terminar sessão'; }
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
    if (booted || (!clientReady() && !window._SB_CONFIG_MISSING)) return;
    if (!clientReady() && window._SB_INIT_ERROR && navigator.onLine !== false) {
      revealLoginIfAuthUnavailable();
      return;
    }
    booted = true;
    client = clientReady() ? window._SB._client : null;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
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
        event.preventDefault(); event.stopImmediatePropagation(); logout();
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

    if (client) {
      withTimeout(client.auth.getSession(), 5000, 'Tempo limite ao restaurar a sessão local.').then(async ({ data, error }) => {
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
      client.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          if (typeof finishInitialAuth === 'function') finishInitialAuth(true);
          window.__SGE_OFFLINE_MODE = false;
          window.currentUser = null;
          const status = document.getElementById('sge-connection-status');
          if (status) status.style.display = 'none';
          if (login) login.style.display = 'flex';
          if (main) main.style.display = 'none';
        }
      });
    } else {
      // Sem a biblioteca Supabase em cache, continuar a permitir o login local.
      finishInitialAuth(true);
      showError('Sem ligação ao serviço de autenticação. Pode entrar com uma conta já validada neste dispositivo.');
    }

    window.addEventListener('offline', showConnectionStatus);
    window.addEventListener('online', async () => {
      showConnectionStatus();
      if (!client) {
        showError('A ligação regressou. Actualize a página para carregar o serviço de autenticação e sincronizar.');
        return;
      }
      try {
        const { data } = await withTimeout(client.auth.getSession(), 7000, 'Tempo limite ao restaurar a sessão após reconexão.');
        if (data && data.session) {
          window.__SGE_OFFLINE_MODE = false;
          await enterWithSession(data.session);
        } else if (window.currentUser) {
          window.__SGE_OFFLINE_MODE = true;
          showConnectionStatus();
        }
      } catch (error) {
        console.warn('[SGE-AUTH] Revalidação após reconexão adiada:', error.message);
      }
    });
    showConnectionStatus();
    console.info('[SGE-AUTH] Autenticação inicializada; cliente Supabase:', client ? 'disponível' : 'indisponível; modo local activo');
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
  else if (window._SB_CONFIG_MISSING) {
    if (!window._SB_INIT_ERROR || navigator.onLine === false) install();
    else revealLoginIfAuthUnavailable();
  } else window.addEventListener('supabase-ready', () => {
    if (clientReady()) install();
    else if (!window._SB_INIT_ERROR || navigator.onLine === false) install();
    else revealLoginIfAuthUnavailable();
  }, { once: true });
  // O ecrã inicial é libertado apenas por finishInitialAuth(), após validar a sessão.
})();
