/* SGE — Autenticação exclusiva pelo Supabase Auth.
   Sem registo público, passwords locais ou credenciais privilegiadas no cliente. */
(function () {
  'use strict';
  const clientReady = () => window._SB && window._SB._client && window._SB._client.auth;
  let client = null;
  let booted = false;
  let accessChannel = null;
  let accessWatchUserId = '';
  let accessFailureTimer = null;
  let accessFallbackTimer = null;
  let accessRevocationPromise = null;
  let sessionEntryGeneration = 0;

  function beginSessionEntry() {
    sessionEntryGeneration += 1;
    window.__SGE_AUTH_ENTRY_GENERATION = sessionEntryGeneration;
    return sessionEntryGeneration;
  }

  function isSessionEntryCurrent(generation) {
    return Number(generation) === sessionEntryGeneration;
  }

  function invalidateSessionEntry(generation) {
    if (!isSessionEntryCurrent(generation)) return;
    sessionEntryGeneration += 1;
    window.__SGE_AUTH_ENTRY_GENERATION = sessionEntryGeneration;
    stopAccessWatch();
    window.currentUser = null;
    if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(null);
    const main = document.getElementById('main-system');
    const login = document.getElementById('login-screen');
    if (main) main.style.display = 'none';
    if (login) login.style.display = 'flex';
    if (client && client.auth) {
      Promise.resolve(client.auth.signOut({ scope: 'local' })).catch(error =>
        console.warn('[SGE-AUTH] Não foi possível limpar a sessão após uma preparação interrompida:', error)
      );
    }
  }

  function stopAccessWatch() {
    if (accessFailureTimer) clearTimeout(accessFailureTimer);
    accessFailureTimer = null;
    if (accessFallbackTimer) clearTimeout(accessFallbackTimer);
    accessFallbackTimer = null;
    const channel = accessChannel;
    accessChannel = null;
    accessWatchUserId = '';
    if (channel && client && typeof client.removeChannel === 'function') {
      Promise.resolve(client.removeChannel(channel)).catch(() => {});
    }
  }

  function revokeCurrentAccess(message, quarantineOptions) {
    if (accessRevocationPromise) return accessRevocationPromise;
    accessRevocationPromise = (async function () {
      const user = window.currentUser;
      window.__SGE_ACCESS_REVOKED = true;
      window.__SGE_OFFLINE_MODE = true;
      if (user) {
        clearOfflineProfile(user.id);
        clearOfflineCredential(user.email);
        if (user.role === 'teacher' && window.SGESync &&
            typeof window.SGESync.quarentenarNotasSemAcesso === 'function') {
          try {
            const options = quarantineOptions || {};
            await window.SGESync.quarentenarNotasSemAcesso(
              user.id,
              Array.isArray(options.assignments) ? options.assignments : (user.teacherAssignments || []),
              { includeCouncil: options.includeCouncil !== false, reason: options.reason || message }
            );
          } catch (quarantineError) {
            console.error('[SGE-AUTH] A quarentena de notas não foi concluída; o acesso permanece bloqueado:', quarantineError);
            window.__SGE_ACCESS_QUARANTINE_FAILED = true;
          }
        }
      }
      stopAccessWatch();
      if (window.SGESync && typeof window.SGESync.parar === 'function') {
        window.SGESync.parar();
      }
      window.currentUser = null;
      const main = document.getElementById('main-system');
      const login = document.getElementById('login-screen');
      if (main) main.style.display = 'none';
      if (login) login.style.display = 'flex';
      const reason = message || 'As permissões desta conta foram alteradas. Inicie sessão novamente para validar o acesso.';
      if (typeof window._sgeShowBlockScreen === 'function') {
        window._sgeShowBlockScreen(reason, '#ef4444', '🚫');
      } else {
        showError(reason);
      }
      try {
        if (client && client.auth) {
          const result = await client.auth.signOut({ scope: 'local' });
          if (result && result.error) throw result.error;
        }
      } catch (error) {
        console.warn('[SGE-AUTH] A sessão foi bloqueada localmente, mas não foi possível concluir o signOut:', error);
      }
    })().finally(function () {
      accessRevocationPromise = null;
    });
    return accessRevocationPromise;
  }

  async function verifyAccessSnapshot(userId, user) {
    if (!client || !client.from || !user || String(user.id) !== String(userId)) return false;
    const profileResult = await withTimeout(
      client.from('profiles')
        .select('id,email,role,status,permissions')
        .eq('id', String(userId))
        .maybeSingle(),
      7000,
      'Tempo limite ao revalidar as permissões da conta.'
    );
    if (profileResult.error) throw profileResult.error;
    const profile = profileResult.data;
    if (!profile || profile.status !== 'active' || profile.role !== user.role ||
        String(profile.email || '').trim().toLowerCase() !== String(user.email || '').trim().toLowerCase() ||
        JSON.stringify(profile.permissions || {}) !== JSON.stringify(user.permissions || {})) {
      await revokeCurrentAccess(
        'O perfil, o estado ou as permissões da sua conta foram alterados. Inicie sessão novamente para validar o novo acesso.',
        { assignments: user.teacherAssignments || [], includeCouncil: true }
      );
      return false;
    }
    if (user.role === 'teacher') {
      const permissionResult = await withTimeout(
        client.from('teacher_permissions')
          .select('data')
          .eq('user_id', String(userId))
          .maybeSingle(),
        7000,
        'Tempo limite ao revalidar as atribuições pedagógicas.'
      );
      if (permissionResult.error) throw permissionResult.error;
      const permissionData = permissionResult.data && permissionResult.data.data &&
        typeof permissionResult.data.data === 'object' ? permissionResult.data.data : {};
      const assignments = Array.isArray(permissionData.assignments) ? permissionData.assignments : [];
      if (JSON.stringify(assignments) !== JSON.stringify(user.teacherAssignments || [])) {
        await revokeCurrentAccess(
          'As atribuições pedagógicas desta conta foram alteradas. Inicie sessão novamente para carregar as permissões actualizadas.',
          { assignments, includeCouncil: true }
        );
        return false;
      }
    }
    return true;
  }

  function startAccessFallbackWatch(userId, user, delay) {
    if (accessFallbackTimer) clearTimeout(accessFallbackTimer);
    accessFallbackTimer = setTimeout(async () => {
      accessFallbackTimer = null;
      if (!client || accessWatchUserId !== String(userId) ||
          !window.currentUser || String(window.currentUser.id) !== String(userId) ||
          window.__SGE_ACCESS_REVOKED === true) return;
      try {
        await verifyAccessSnapshot(userId, user);
      } catch (error) {
        // Falhas de transporte não equivalem a revogação. As operações continuam
        // protegidas por RLS e a validação volta a ser tentada automaticamente.
        console.warn('[SGE-AUTH] Revalidação alternativa de permissões adiada:', error && (error.message || error));
      } finally {
        if (accessWatchUserId === String(userId) && window.__SGE_ACCESS_REVOKED !== true) {
          startAccessFallbackWatch(userId, user, 60000);
        }
      }
    }, Number(delay) > 0 ? Number(delay) : 5000);
  }

  function startAccessWatch(userId, user) {
    const id = String(userId || '');
    if (!id) return Promise.reject(new Error('Não foi possível identificar a conta para vigiar as permissões.'));
    stopAccessWatch();
    accessWatchUserId = id;

    // Realtime acelera a propagação de alterações, mas nunca pode ser uma
    // dependência obrigatória para concluir o login. Em redes móveis, proxies
    // e browsers com WebSocket limitado, a verificação REST periódica mantém
    // a validação de permissões sem bloquear o acesso ao sistema.
    const fallback = () => {
      if (accessChannel && client && typeof client.removeChannel === 'function') {
        Promise.resolve(client.removeChannel(accessChannel)).catch(() => {});
      }
      accessChannel = null;
      if (accessFailureTimer) clearTimeout(accessFailureTimer);
      accessFailureTimer = null;
      startAccessFallbackWatch(id, user, 5000);
    };

    if (!client || typeof client.channel !== 'function') {
      startAccessFallbackWatch(id, user, 5000);
      return Promise.resolve(false);
    }

    try {
      const channel = client.channel('sge-access-control-' + id)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'profiles',
          filter: 'id=eq.' + id
        }, payload => {
          const profile = payload && payload.new;
          const changed = !profile ||
            payload.eventType === 'DELETE' ||
            profile.status !== 'active' ||
            profile.role !== user.role ||
            String(profile.email || '').trim().toLowerCase() !== String(user.email || '').trim().toLowerCase() ||
            JSON.stringify(profile.permissions || {}) !== JSON.stringify(user.permissions || {});
          if (changed) {
            const roleOrStatusChanged = !profile || payload.eventType === 'DELETE' ||
              profile.status !== 'active' || profile.role !== user.role;
            revokeCurrentAccess(
              'O perfil, o estado ou as permissões da sua conta foram alterados. Inicie sessão novamente para validar o novo acesso.',
              roleOrStatusChanged
                ? { assignments: [], includeCouncil: false }
                : { assignments: user.teacherAssignments || [], includeCouncil: true }
            );
          }
        })
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'teacher_permissions',
          filter: 'user_id=eq.' + id
        }, payload => {
          const permissionData = payload && payload.new && payload.new.data &&
            typeof payload.new.data === 'object' ? payload.new.data : { assignments: [] };
          revokeCurrentAccess(
            'As atribuições pedagógicas desta conta foram alteradas. Inicie sessão novamente para carregar as permissões actualizadas.',
            { assignments: Array.isArray(permissionData.assignments) ? permissionData.assignments : [], includeCouncil: true }
          );
        });

      accessChannel = channel;
      let subscribed = false;
      accessFailureTimer = setTimeout(() => {
        if (!subscribed && accessChannel === channel && accessWatchUserId === id) {
          console.warn('[SGE-AUTH] Realtime não confirmou a subscrição; activada revalidação REST alternativa.');
          fallback();
        }
      }, 5000);
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          if (accessFailureTimer) clearTimeout(accessFailureTimer);
          accessFailureTimer = null;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          if (accessChannel === channel && accessWatchUserId === id) {
            console.warn('[SGE-AUTH] Realtime indisponível (' + status + '); a sessão continuará com revalidação REST.');
            fallback();
          }
        }
      });

      // Mesmo quando o servidor declara SUBSCRIBED, manter uma verificação REST
      // de baixa frequência. Assim uma subscrição aparentemente activa mas sem
      // eventos (por exemplo, publicação/tabela mal configurada) não deixa as
      // permissões antigas indefinidamente no dispositivo.
      startAccessFallbackWatch(id, user, 60000);
    } catch (error) {
      console.warn('[SGE-AUTH] Não foi possível iniciar Realtime; a sessão continuará com revalidação REST:', error);
      startAccessFallbackWatch(id, user, 5000);
    }

    // Não esperar pelo handshake WebSocket: a identidade e o perfil já foram
    // validados por Auth + REST antes de chegar aqui.
    return Promise.resolve(true);
  }
  const OFFLINE_CREDENTIAL_KEY = () => window._sgeProjectStorageKey('sge_offline_credential_v1');
  const OFFLINE_CREDENTIALS_KEY = () => window._sgeProjectStorageKey('sge_offline_credentials_v1');
  const OFFLINE_PROFILES_KEY = () => window._sgeProjectStorageKey('sge_offline_profiles_v1');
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
    try { records = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY()) || '{}') || {}; } catch (_) {}
    records[record.email] = record;
    localStorage.setItem(OFFLINE_CREDENTIALS_KEY(), JSON.stringify(records));
    // Manter leitura retrocompatível com dispositivos que só tinham um registo.
    localStorage.setItem(OFFLINE_CREDENTIAL_KEY(), JSON.stringify(record));
  }

  function readOfflineCredential(email) {
    try {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      let records = {};
      try { records = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY()) || '{}') || {}; } catch (_) {}
      const record = records[normalizedEmail] ||
        JSON.parse(localStorage.getItem(OFFLINE_CREDENTIAL_KEY()) || 'null');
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
      let records = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIALS_KEY()) || '{}') || {};
      if (!normalizedEmail) {
        localStorage.removeItem(OFFLINE_CREDENTIALS_KEY());
        localStorage.removeItem(OFFLINE_CREDENTIAL_KEY());
        return;
      }
      delete records[normalizedEmail];
      localStorage.setItem(OFFLINE_CREDENTIALS_KEY(), JSON.stringify(records));
      const legacy = JSON.parse(localStorage.getItem(OFFLINE_CREDENTIAL_KEY()) || 'null');
      if (legacy && legacy.email === normalizedEmail) localStorage.removeItem(OFFLINE_CREDENTIAL_KEY());
    } catch (_) {
      try { localStorage.removeItem(OFFLINE_CREDENTIAL_KEY()); } catch (_) {}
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

  function installDatabaseReturnControl() {
    const login = document.getElementById('login-screen');
    const registry = window.SGEProjectRegistry;
    if (!login || !registry || login.querySelector('#sge-return-to-mcn')) return;
    const active = registry.getActive();
    if (!active || active.projectId === 'rqmkhnzuovpcgrsbbcdm') return;

    const button = document.createElement('button');
    button.id = 'sge-return-to-mcn';
    button.type = 'button';
    button.className = 'btn btn-s';
    button.textContent = '↩ Voltar à base principal (SGE Escolar)';
    button.style.cssText = 'position:fixed;z-index:10080;left:50%;bottom:max(16px,env(safe-area-inset-bottom,16px));transform:translateX(-50%);max-width:calc(100vw - 24px);white-space:normal;box-shadow:0 2px 12px #0003';
    button.addEventListener('click', async function () {
      if (!client || !navigator.onLine || window._SGE_GLOBAL_DB_UNVERIFIED) {
        showError('É necessária uma ligação segura ao servidor para validar a conta do Administrador VIP.');
        return;
      }
      if (document.getElementById('sge-return-vip-auth')) return;

      const modal = document.createElement('div');
      modal.id = 'sge-return-vip-auth';
      modal.className = 'mo open';
      modal.style.zIndex = '10090';
      modal.innerHTML = '<div class="mo-box sm">' +
        '<div class="mo-hd"><div class="mo-title">🔐 Confirmar Administrador VIP</div></div>' +
        '<p style="font-size:13px;color:var(--tx2);margin:8px 0 14px">Para regressar à base principal, confirme a identidade do Administrador VIP com as credenciais do Supabase.</p>' +
        '<div class="fg"><label class="fl" for="sge-return-vip-email">E-mail do Administrador VIP</label><input class="fc" id="sge-return-vip-email" type="email" autocomplete="username" required></div>' +
        '<div class="fg"><label class="fl" for="sge-return-vip-password">Palavra-passe</label><input class="fc" id="sge-return-vip-password" type="password" autocomplete="current-password" required></div>' +
        '<div id="sge-return-vip-error" style="font-size:12px;color:#ef4444;min-height:18px" role="alert"></div>' +
        '<div class="mo-ft"><button class="btn btn-s" id="sge-return-vip-cancel" type="button">Cancelar</button><button class="btn btn-p" id="sge-return-vip-confirm" type="button">Validar e regressar</button></div></div>';
      document.body.appendChild(modal);

      const emailInput = modal.querySelector('#sge-return-vip-email');
      const passwordInput = modal.querySelector('#sge-return-vip-password');
      const errorEl = modal.querySelector('#sge-return-vip-error');
      const cancelButton = modal.querySelector('#sge-return-vip-cancel');
      const confirmButton = modal.querySelector('#sge-return-vip-confirm');
      const closeModal = () => modal.remove();

      cancelButton.addEventListener('click', closeModal);
      modal.addEventListener('click', event => {
        if (event.target === modal && !confirmButton.disabled) closeModal();
      });
      emailInput.focus();

      confirmButton.addEventListener('click', async function () {
        const email = String(emailInput.value || '').trim().toLowerCase();
        const password = passwordInput.value || '';
        if (!email || !password) {
          errorEl.textContent = 'Introduza o e-mail e a palavra-passe do Administrador VIP.';
          return;
        }
        if (email !== 'macrinondimba@gmail.com') {
          errorEl.textContent = 'Apenas a conta do Administrador VIP pode autorizar esta operação.';
          return;
        }

        confirmButton.disabled = true;
        cancelButton.disabled = true;
        confirmButton.textContent = 'A validar…';
        errorEl.textContent = '';
        button.disabled = true;

        let authenticated = false;
        try {
          const authResult = await withTimeout(
            client.auth.signInWithPassword({ email, password }),
            10000,
            'Tempo limite ao validar as credenciais do Administrador VIP.'
          );
          if (authResult.error || !authResult.data || !authResult.data.user) {
            throw new Error('E-mail ou palavra-passe incorrectos.');
          }
          authenticated = true;

          const authUser = authResult.data.user;
          if (String(authUser.email || '').trim().toLowerCase() !== 'macrinondimba@gmail.com') {
            throw new Error('A identidade autenticada não corresponde ao Administrador VIP.');
          }

          const profileResult = await withTimeout(
            client.from('profiles')
              .select('id,email,role,status')
              .eq('id', authUser.id)
              .single(),
            8000,
            'Tempo limite ao confirmar o perfil do Administrador VIP.'
          );
          const profile = profileResult.data;
          if (profileResult.error || !profile ||
              profile.id !== authUser.id ||
              profile.role !== 'admin' ||
              profile.status !== 'active') {
            throw new Error('A conta autenticada não tem um perfil de Administrador activo.');
          }

          if (!window.confirm('Regressar GLOBALMENTE à base principal SGE Escolar (MCN) para todos os computadores e telemóveis? As sessões e os dados da outra base serão preservados.')) {
            const signOutResult = await client.auth.signOut({ scope: 'local' });
            if (signOutResult.error) throw signOutResult.error;
            closeModal();
            button.disabled = false;
            return;
          }

          await registry.setGlobalActive('rqmkhnzuovpcgrsbbcdm');
          closeModal();
          window.location.reload();
        } catch (error) {
          if (authenticated) {
            try { await client.auth.signOut({ scope: 'local' }); } catch (_) {}
          }
          errorEl.textContent = error && error.message
            ? error.message
            : 'Não foi possível validar a conta do Administrador VIP.';
          confirmButton.disabled = false;
          cancelButton.disabled = false;
          confirmButton.textContent = 'Validar e regressar';
          button.disabled = false;
        }
      });
    });
    login.appendChild(button);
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
      '<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0 8px"><input type="checkbox" id="sge-invite-show"> Mostrar palavra-passe</label>' +
      '<div id="sge-invite-pw-error" style="font-size:12px;color:#ef4444;min-height:18px"></div>' +
      '<div class="mo-ft"><button class="btn btn-s" id="sge-invite-cancel" type="button">Sair</button><button class="btn btn-p" id="sge-invite-save" type="button">Definir palavra-passe</button></div></div>';
    document.body.appendChild(modal);
    const error = modal.querySelector('#sge-invite-pw-error');
    modal.querySelector('#sge-invite-show').addEventListener('change', function () {
      modal.querySelectorAll('#sge-invite-pw,#sge-invite-pw2').forEach(campo => { campo.type = this.checked ? 'text' : 'password'; });
    });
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
        const { error: updateError } = await withTimeout(
          client.auth.updateUser({ password: p1, data: metadata }),
          12000,
          'Tempo limite ao guardar a nova palavra-passe.'
        );
        if (updateError) throw updateError;
        const { data: sessionResult, error: sessionError } = await withTimeout(
          client.auth.getSession(),
          7000,
          'Tempo limite ao recuperar a sessão depois de definir a palavra-passe.'
        );
        if (sessionError) throw sessionError;
        if (!sessionResult || !sessionResult.session) throw new Error('A palavra-passe foi alterada, mas não foi possível recuperar a sessão. Entre novamente com a nova palavra-passe.');
        modal.remove();
        const entryGeneration = beginSessionEntry();
        try {
          const entered = await withTimeout(
            enterWithSession(sessionResult.session, entryGeneration),
            45000,
            'A preparação da sessão demorou demasiado tempo depois de definir a palavra-passe.'
          ).catch(entryError => { invalidateSessionEntry(entryGeneration); throw entryError; });
          if (!entered && !document.getElementById('sge-invite-password-setup')) {
            const loginError = document.getElementById('login-error');
            if (!loginError || !loginError.textContent) {
              showError('A palavra-passe foi definida. Entre novamente com a nova palavra-passe para concluir o acesso.');
            }
          }
        } catch (entryError) {
          invalidateSessionEntry(entryGeneration);
          showError('A palavra-passe foi definida, mas a preparação do acesso demorou demasiado tempo. Entre novamente com a nova palavra-passe.');
          console.warn('[SGE-AUTH] O primeiro acesso não terminou após a actualização da palavra-passe:', entryError);
        }
      } catch (e) {
        const motivo = String(e && e.message || '');
        error.textContent = /different from the old/i.test(motivo)
          ? 'Escolha uma palavra-passe diferente da palavra-passe inicial.'
          : /weak|at least|should contain/i.test(motivo)
            ? 'Escolha uma palavra-passe mais forte: junte letras e números (pelo menos 8).'
            : motivo || 'Não foi possível definir a palavra-passe.';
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
      try { profiles = JSON.parse(localStorage.getItem(OFFLINE_PROFILES_KEY()) || '{}') || {}; } catch (_) {}
      const legacy = JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('sge_offline_profile')) || 'null');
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
    try { profiles = JSON.parse(localStorage.getItem(OFFLINE_PROFILES_KEY()) || '{}') || {}; } catch (_) {}
    profiles[String(userId)] = cached;
    localStorage.setItem(OFFLINE_PROFILES_KEY(), JSON.stringify(profiles));
    localStorage.setItem(window._sgeProjectStorageKey('sge_offline_profile'), JSON.stringify(cached));
  }

  function clearOfflineProfile(userId) {
    try {
      const profiles = JSON.parse(localStorage.getItem(OFFLINE_PROFILES_KEY()) || '{}') || {};
      delete profiles[String(userId)];
      localStorage.setItem(OFFLINE_PROFILES_KEY(), JSON.stringify(profiles));
      const legacy = JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('sge_offline_profile')) || 'null');
      if (!userId || (legacy && legacy.userId === userId)) localStorage.removeItem(window._sgeProjectStorageKey('sge_offline_profile'));
    } catch (_) {
      try { localStorage.removeItem(window._sgeProjectStorageKey('sge_offline_profile')); } catch (_) {}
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
      teacherId: data.teacher_id || data.teacherId || teacherExtra.teacherId || teacherExtra.teacher_id || null,
      teacher_id: data.teacher_id || data.teacherId || teacherExtra.teacherId || teacherExtra.teacher_id || null,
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

  async function enterOfflineSession(session, cached, entryGeneration) {
    entryGeneration = Number.isSafeInteger(entryGeneration) ? entryGeneration : beginSessionEntry();
    if (!isSessionEntryCurrent(entryGeneration) || window.__SGE_ACCESS_REVOKED === true) return false;
    if (!cached || !session || !session.user || cached.userId !== session.user.id) return false;
    // O estatuto VIP em cache nunca autoriza acesso administrativo offline.
    const offlineProfile = { ...cached.profile, isVip: false };
    const user = buildSessionUser(offlineProfile, cached.teacherExtra || {}, session);
    window.__SGE_OFFLINE_MODE = true;
    if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(user);
    window.currentUser = user;
    if (typeof window._sgeStartSession !== 'function') {
      showError('A interface principal não foi inicializada. Actualize a página quando tiver ligação.');
      return false;
    }
    try {
      await window._sgeStartSession(user, entryGeneration);
    } catch (startupError) {
      window.currentUser = null;
      if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(null);
      showError('Não foi possível preparar os dados locais para abrir a sessão. Tente novamente.');
      throw startupError;
    }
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

  async function enterWithSession(session, entryGeneration) {
    entryGeneration = Number.isSafeInteger(entryGeneration) ? entryGeneration : beginSessionEntry();
    if (!isSessionEntryCurrent(entryGeneration) || !session || !session.user) return false;
    if (window._SGE_GLOBAL_DB_UNVERIFIED) {
      const cached = readOfflineProfile(session.user.id);
      if (cached) return enterOfflineSession(session, cached, entryGeneration);
      showError('O servidor central não está acessível e não existe um perfil offline válido neste dispositivo. Ligue-se à Internet para validar a conta.');
      return false;
    }
    if (!navigator.onLine) {
      const cached = readOfflineProfile(session.user.id);
      if (cached) return enterOfflineSession(session, cached, entryGeneration);
    }
    if (window.__SGE_OFFLINE_MODE && navigator.onLine) window.__SGE_OFFLINE_MODE = false;
    if (navigator.onLine && typeof window._sgeEnsureResetGeneration === 'function') {
      const generationValid = await withTimeout(
        window._sgeEnsureResetGeneration(), 7000,
        'Tempo limite ao validar a geração de segurança.'
      ).catch(() => false);
      if (!isSessionEntryCurrent(entryGeneration)) return false;
      if (!generationValid) {
        if (!window.__SGE_RESET_GENERATION_BLOCKED) {
          const cached = readOfflineProfile(session.user.id);
          if (cached) return enterOfflineSession(session, cached, entryGeneration);
        }
        showError('Não foi possível validar a segurança do sistema. Verifique a ligação e tente novamente.');
        return false;
      }
    }
    // Confirmar em paralelo o token Auth e o perfil RLS. São duas leituras
    // independentes para o mesmo utilizador; executá-las em série acrescentava
    // até mais 7 segundos ao primeiro acesso em redes móveis.
    let authData = null, authError = null, data = null, profileError = null;
    try {
      const results = await Promise.allSettled([
        withTimeout(client.auth.getUser(), 7000, 'Tempo limite ao validar a sessão no servidor.'),
        withTimeout(client.from('profiles')
          .select('id,full_name,email,role,status,disciplinas,permissions,avatar_url,avatar_emoji,created_at,teacher_id')
          .eq('id', session.user.id).single(), 7000, 'Tempo limite ao carregar o perfil no servidor.')
      ]);
      if (results[0].status === 'fulfilled') {
        authData = results[0].value.data;
        authError = results[0].value.error;
      } else authError = results[0].reason;
      if (results[1].status === 'fulfilled') {
        data = results[1].value.data;
        profileError = results[1].value.error;
      } else profileError = results[1].reason;
    } catch (error) {
      authError = error;
    }
    if (!isSessionEntryCurrent(entryGeneration)) return false;
    if (authError || !authData || !authData.user) {
      const cached = isNetworkFailure(authError) ? readOfflineProfile(session.user.id) : null;
      if (cached) return enterOfflineSession(session, cached, entryGeneration);
      showError(isNetworkFailure(authError)
        ? 'Não existe uma sessão offline válida neste dispositivo. Inicie sessão uma vez com Internet para activar o acesso offline.'
        : 'Não foi possível validar a sessão actual. Verifique a ligação e tente novamente.');
      return false;
    }
    if (profileError || !data) {
      const error = profileError || new Error('Perfil não encontrado.');
      const cached = isNetworkFailure(error) ? readOfflineProfile(session.user.id) : null;
      if (cached) return enterOfflineSession(session, cached, entryGeneration);
      showError(isNetworkFailure(error)
        ? 'Não foi possível carregar o perfil offline. Ligue-se à Internet e entre novamente.'
        : 'Não foi possível carregar o perfil desta conta: ' + (error.message || error));
      return false;
    }
    if (String(authData.user.id) !== String(session.user.id)) {
      showError('A sessão autenticada não corresponde ao perfil solicitado. Inicie sessão novamente.');
      return false;
    }
    session = Object.assign({}, session, { user: authData.user });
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
        if (!isSessionEntryCurrent(entryGeneration)) return false;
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
    window.__SGE_ACCESS_REVOKED = false;
    if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(user);
    window.currentUser = user;
    try {
      await startAccessWatch(data.id, user);
      if (!isSessionEntryCurrent(entryGeneration)) { stopAccessWatch(); return false; }
    } catch (watchError) {
      await revokeCurrentAccess('Não foi possível confirmar o controlo de acesso em tempo real. Por segurança, a sessão foi bloqueada. Tente novamente quando a ligação estiver estável.');
      console.warn('[SGE-AUTH] Sessão bloqueada porque o canal de permissões não ficou activo:', watchError);
      return false;
    }
    if (window.__SGE_ACCESS_REVOKED === true) return false;
    if (user.role === 'teacher' && window.SGESync &&
        typeof window.SGESync.quarentenarNotasSemAcesso === 'function') {
      try {
        await withTimeout(
          window.SGESync.quarentenarNotasSemAcesso(
            user.id,
            user.teacherAssignments || [],
            { includeCouncil: true, reason: 'Validação da autorização pedagógica antes de abrir a sessão.' }
          ),
          15000,
          'Tempo limite ao proteger os dados locais do professor.'
        );
        window.__SGE_ACCESS_QUARANTINE_FAILED = false;
      } catch (quarantineError) {
        console.error('[SGE-AUTH] A protecção local não terminou; o acesso permanece bloqueado:', quarantineError);
        window.__SGE_ACCESS_REVOKED = true;
        stopAccessWatch();
        if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(null);
        window.currentUser = null;
        const protectedMain = document.getElementById('main-system');
        const protectedLogin = document.getElementById('login-screen');
        if (protectedMain) protectedMain.style.display = 'none';
        if (protectedLogin) protectedLogin.style.display = 'flex';
        if (client && client.auth) {
          Promise.resolve(client.auth.signOut({ scope: 'local' })).catch(() => {});
        }
        showError('Não foi possível concluir a protecção dos dados locais. O acesso não foi aberto. Verifique a ligação e tente novamente.');
        return false;
      }
    }
    if (!isSessionEntryCurrent(entryGeneration)) return false;
    if (typeof window._sgeStartSession !== 'function') {
      showError('A interface principal não foi inicializada. Actualize a página.');
      return false;
    }
    try {
      await window._sgeStartSession(user, entryGeneration);
    } catch (startupError) {
      window.__SGE_ACCESS_REVOKED = true;
      stopAccessWatch();
      window.currentUser = null;
      if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(null);
      if (client && client.auth) Promise.resolve(client.auth.signOut({ scope: 'local' })).catch(() => {});
      const failedMain = document.getElementById('main-system');
      const failedLogin = document.getElementById('login-screen');
      if (failedMain) failedMain.style.display = 'none';
      if (failedLogin) failedLogin.style.display = 'flex';
      showError('Não foi possível preparar os dados locais para abrir a sessão. O acesso não foi concedido; tente novamente.');
      console.error('[SGE-AUTH] Preparação local da sessão falhou:', startupError);
      return false;
    }
    window.dispatchEvent(new CustomEvent('sge-login-ok', { detail: { user } }));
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
      if (window._SGE_GLOBAL_DB_UNVERIFIED && navigator.onLine &&
          typeof window._sgeReconfirmarBaseActiva === 'function') {
        if (btn) btn.textContent = 'A ligar ao servidor…';
        try {
          if (!await window._sgeReconfirmarBaseActiva()) return;
          client = clientReady() ? window._SB._client : client;
        } catch (reconfirmError) {
          console.warn('[SGE-AUTH] O servidor central continua inacessível:', reconfirmError);
        }
        if (btn) btn.textContent = 'A autenticar…';
      }
      // Quando a configuração global não foi confirmada, não autenticar contra
      // um projecto local possivelmente desactualizado. Validar apenas as credenciais
      // PBKDF2 e o perfil previamente guardados neste dispositivo.
      if (window._SGE_GLOBAL_DB_UNVERIFIED || !navigator.onLine) {
        const enteredOffline = await enterWithOfflineCredentials(email, password);
        if (!enteredOffline) {
          showError(window._SGE_GLOBAL_DB_UNVERIFIED
            ? 'A base de dados activa ainda não foi confirmada porque a Internet está fraca. Espere um pouco e toque novamente em Entrar.'
            : 'Credenciais offline não reconhecidas neste dispositivo ou perfil expirado. Ligue-se à Internet e inicie sessão.');
        }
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
      const entryGeneration = beginSessionEntry();
      const entered = await withTimeout(
        enterWithSession(data.session, entryGeneration),
        45000,
        'A preparação da sessão demorou demasiado tempo. Tente novamente.'
      ).catch(error => { invalidateSessionEntry(entryGeneration); throw error; });
      if (entered && !window.__SGE_OFFLINE_MODE) {
        // A derivação PBKDF2 (600 000 iterações) é intencionalmente dispendiosa.
        // Num primeiro acesso, sobretudo em Android de entrada, não pode correr
        // dentro da cadeia do login nem atrasar a libertação do botão/interface.
        // O perfil remoto já foi validado; a credencial offline é apenas uma
        // facilidade adicional e pode ser preparada quando o dispositivo estiver ocioso.
        const saveOfflineWhenIdle = () => {
          if (document.visibilityState === 'hidden') {
            setTimeout(saveOfflineWhenIdle, 15000);
            return;
          }
          saveOfflineCredential(email, password, data.session.user.id).catch(cacheError => {
            console.warn('[SGE-AUTH] Não foi possível activar o acesso offline neste dispositivo:', cacheError);
          });
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(saveOfflineWhenIdle, { timeout: 30000 });
        } else {
          setTimeout(saveOfflineWhenIdle, 15000);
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
    if (!clientReady() && window._SB_INIT_ERROR && navigator.onLine !== false &&
        !window._SGE_GLOBAL_DB_UNVERIFIED) {
      revealLoginIfAuthUnavailable();
      return;
    }
    booted = true;
    client = clientReady() ? window._SB._client : null;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    installDatabaseReturnControl();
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
        if (client) client.auth.signOut().then(() => window.location.reload());
        else {
          window.currentUser = null;
          window.__SGE_OFFLINE_MODE = false;
          window.location.reload();
        }
      }
    }, true);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' &&
          (event.target.id === 'login-email' || event.target.id === 'login-password')) {
        event.preventDefault(); event.stopImmediatePropagation(); signIn();
      }
    }, true);

    let initialAuthResolved = false;
    let initialAuthWatchdog = null;
    function finishInitialAuth(showLogin) {
      if (initialAuthResolved) return;
      initialAuthResolved = true;
      if (initialAuthWatchdog) clearTimeout(initialAuthWatchdog);
      initialAuthWatchdog = null;
      if (showLogin) {
        if (login) login.style.display = 'flex';
        if (main) main.style.display = 'none';
      }
      document.documentElement.classList.remove('sge-auth-pending');
      const bootScreen = document.getElementById('sge-auth-boot-screen');
      if (bootScreen) bootScreen.remove();
    }

    initialAuthWatchdog = setTimeout(() => {
      if (initialAuthResolved) return;
      const generation = sessionEntryGeneration;
      invalidateSessionEntry(generation);
      finishInitialAuth(true);
      showError('A verificação da sessão está a demorar mais do que o esperado. Pode tentar entrar novamente sem fechar o navegador.');
    }, 50000);

    if (client) {
      withTimeout(client.auth.getSession(), 5000, 'Tempo limite ao restaurar a sessão local.').then(async ({ data, error }) => {
        if (error) console.warn('[SGE-AUTH] Não foi possível restaurar a sessão:', error.message);
        if (data && data.session) {
          const entryGeneration = beginSessionEntry();
          const entered = await withTimeout(
            enterWithSession(data.session, entryGeneration),
            45000,
            'A preparação da sessão excedeu o tempo limite.'
          ).catch(error => { invalidateSessionEntry(entryGeneration); throw error; });
          finishInitialAuth(!entered);
        } else {
          finishInitialAuth(true);
        }
      }).catch(error => {
        console.warn('[SGE-AUTH] Falha ao verificar a sessão inicial:', error);
        if (error && error.sgeTransient) {
          showError('A verificação demorou demasiado tempo. Tente entrar novamente; não precisa de fechar o navegador.');
        }
        finishInitialAuth(true);
      });
      client.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          stopAccessWatch();
          if (typeof finishInitialAuth === 'function') finishInitialAuth(true);
          // Fechar explicitamente os listeners e retries do módulo de sync no logout.
          if (window.SGESync && typeof window.SGESync.parar === 'function') {
            window.SGESync.parar();
          }
          window.__SGE_OFFLINE_MODE = false;
          window.currentUser = null;
          const status = document.getElementById('sge-connection-status');
          if (status) status.style.display = 'none';
          if (login) login.style.display = 'flex';
          if (main) main.style.display = 'none';
        }
      });
      window.addEventListener('sge-access-revoked', event => {
        const detail = event && event.detail ? event.detail : {};
        revokeCurrentAccess(detail.message || 'O acesso a esta conta foi revogado pelo administrador.');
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
          const entryGeneration = beginSessionEntry();
          await withTimeout(
            enterWithSession(data.session, entryGeneration),
            45000,
            'A revalidação da sessão excedeu o tempo limite.'
          ).catch(error => { invalidateSessionEntry(entryGeneration); throw error; });
        } else if (window.currentUser) {
          await revokeCurrentAccess('A ligação regressou, mas não existe uma sessão Auth válida para confirmar as permissões. Inicie sessão novamente.');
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
    installDatabaseReturnControl();
    if (login) login.style.display = 'flex';
    if (main) main.style.display = 'none';
    showError('Não foi possível inicializar a autenticação. Verifique a ligação e actualize a página.');
  }

  // Protecção contra o arranque ficar preso se supabase-init.js não concluir
  // (por exemplo, recurso ausente na cache ou pedido de configuração pendurado).
  const supabaseBootWatchdog = setTimeout(() => {
    if (booted || clientReady() || window._SB_CONFIG_MISSING) return;
    window._SB_CONFIG_MISSING = true;
    window._SGE_GLOBAL_DB_UNVERIFIED = true;
    window._SB_INIT_ERROR = 'O arranque remoto excedeu o tempo limite; a autenticação local será disponibilizada.';
    install();
  }, 30000);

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
