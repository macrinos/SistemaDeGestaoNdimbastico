/* SGE — Autenticação exclusiva pelo Supabase Auth.
   Sem registo público, passwords locais ou credenciais privilegiadas no cliente. */
(function () {
  'use strict';
  const clientReady = () => window._FB && window._FB._client && window._FB._client.auth;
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

  async function enterWithSession(session) {
    if (!session || !session.user) return false;
    const { data, error } = await client.from('profiles')
      .select('id,full_name,email,role,status,disciplinas,permissions,avatar_url')
      .eq('id', session.user.id).single();
    if (error || !data) {
      await client.auth.signOut();
      showError('Não foi possível carregar o perfil desta conta.');
      return false;
    }
    if (data.status !== 'active' || data.role === 'pending') {
      await client.auth.signOut();
      showError(data.status === 'blocked'
        ? 'Esta conta está bloqueada. Contacte o Administrador.'
        : 'A conta ainda não foi activada pelo Administrador.');
      return false;
    }
    const user = {
      id: data.id,
      nome: data.full_name || session.user.email,
      email: data.email || session.user.email,
      cargo: cargoLabel(data.role),
      role: data.role === 'teacher' ? 'teacher' : 'admin',
      profileRole: data.role,
      status: 'approved',
      disciplinas: Array.isArray(data.disciplinas) ? data.disciplinas : [],
      permissions: data.permissions || {},
      avatar_url: data.avatar_url || null
    };
    if (typeof window._sgeSetAuthUser === 'function') window._sgeSetAuthUser(user);
    window.currentUser = user;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    if (login) login.style.display = 'none';
    if (main) main.style.display = 'flex';
    if (typeof window._sgeStartSession === 'function') {
      // Espelho temporário do perfil do administrador para compatibilidade
      // com os ecrãs legados de gestão de utilizadores.
      if (data.role === 'admin') {
        const legacyUser = {
          id: data.id, nome: user.nome, email: user.email, cargo: user.cargo,
          role: 'admin', status: 'approved', disciplinas: user.disciplinas,
          createdAt: new Date().toISOString()
        };
        const { error: mirrorError } = await client.from('users')
          .upsert({ id: data.id, data: legacyUser }, { onConflict: 'id' });
        if (mirrorError) console.warn('[SGE-AUTH] Não foi possível actualizar o espelho do perfil:', mirrorError.message);
      }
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
    client = window._FB._client;
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    if (login) login.style.display = 'flex';
    if (main) main.style.display = 'none';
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

    client.auth.getSession().then(({ data }) => {
      if (data && data.session) enterWithSession(data.session);
    });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (login) login.style.display = 'flex';
        if (main) main.style.display = 'none';
      }
    });
    console.info('[SGE-AUTH] Supabase Auth ligado; registo público desactivado.');
  }

  if (clientReady()) install();
  else window.addEventListener('firebase-ready', install, { once: true });
  document.addEventListener('DOMContentLoaded', () => {
    const login = document.getElementById('login-screen');
    const main = document.getElementById('main-system');
    if (login && !(window.currentUser)) login.style.display = 'flex';
    if (main && !(window.currentUser)) main.style.display = 'none';
  });
})();
