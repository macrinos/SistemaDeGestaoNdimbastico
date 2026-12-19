/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — APP PATCH v3.0
 * ══════════════════════════════════════════════════════════════════
 *
 * CORRECÇÕES v3.0:
 *   1. Login verifica SEMPRE o status na base de dados online PRIMEIRO
 *      → Professor aprovado entra imediatamente sem precisar de refresh
 *   2. Badge de "utilizadores pendentes" na aba 👤 desaparece IMEDIATAMENTE
 *      após o admin aprovar ou rejeitar (sem esperar por ciclo de sincronização)
 *
 * Carregar DEPOIS de: supabase-init.js → sge-sync.js → app.js
 *
 * ══════════════════════════════════════════════════════════════════
 */
(function () {
  'use strict';

  // ══════════════════════════════════════════════════════════════════
  // 1. LOGOUT GLOBAL
  // ══════════════════════════════════════════════════════════════════

  window.logout = function () {
    if (window.SGESync && typeof window.SGESync.parar === 'function') {
      window.SGESync.parar();
    }
    try { window.currentUser = null; } catch (e) {}
    try { window.isVip = false; } catch (e) {}
    try { localStorage.removeItem('sge_adm_session_id'); } catch (e) {}
    try { localStorage.removeItem('sge_current_user'); } catch (e) {}
    try { sessionStorage.removeItem('sge_current_user'); } catch (e) {}
    ['login-email', 'login-password'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const loginErr = document.getElementById('login-error');
    if (loginErr) loginErr.textContent = '';
    const loginScreen = document.getElementById('login-screen');
    if (loginScreen) loginScreen.style.display = 'flex';
    const mainSystem = document.getElementById('main-system');
    if (mainSystem) mainSystem.style.display = 'none';
    window.dispatchEvent(new Event('sge-logout'));
    console.log('[SGE] Sessão terminada.');
  };

  document.addEventListener('DOMContentLoaded', function () {
    const btn = document.getElementById('logout-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        if (window.SGESync && typeof window.SGESync.parar === 'function') {
          window.SGESync.parar();
        }
        try { localStorage.removeItem('sge_current_user'); } catch (e) {}
        try { sessionStorage.removeItem('sge_current_user'); } catch (e) {}
        window.dispatchEvent(new Event('sge-logout'));
      });
    }
  });

  // ══════════════════════════════════════════════════════════════════
  // 2. PATCH DO LOGIN — VERIFICAR STATUS NA BD ONLINE SEMPRE PRIMEIRO
  // ══════════════════════════════════════════════════════════════════
  //
  // Problema: quando o professor tenta fazer login, o app.js verifica
  // o Supabase mas pode estar a ler dados em cache do IndexedDB local,
  // ignorando que o admin já aprovou a conta remotamente.
  //
  // Solução: Interceptar a função login() e garantir que, antes de
  // verificar o status, fazemos um getDoc directo ao servidor para
  // obter o estado real e actualizado do utilizador.

  function _patchLogin() {
    const origLogin = window.login;
    if (typeof origLogin !== 'function') return false;
    if (window._sgeLoginPatchado) return true;
    window._sgeLoginPatchado = true;

    window.login = async function () {
      const emailRaw = document.getElementById('login-email')?.value?.trim() || '';
      const email    = emailRaw.toLowerCase();
      const errorEl  = document.getElementById('login-error');

      // Verificar se está online e _SB está pronto antes de tentar
      const fb = window._SB || window.SB;
      const online = window.isOnline !== false && navigator.onLine;

      if (fb && online && email) {
        // Forçar re-leitura do servidor para apanhar aprovações recentes
        try {
          const { db, collection, query, where, getDocs } = fb;
          const snap = await getDocs(query(collection(db, 'users'), where('email', '==', email)));
          if (!snap.empty) {
            const serverUser = snap.docs[0].data ? snap.docs[0].data() : snap.docs[0];
            if (serverUser && typeof window.dbPut === 'function') {
              // Actualizar cache local com o dado fresco do servidor
              await window.dbPut('users', serverUser).catch(() => {});
              console.log('[SGE-PATCH] ✅ Status do utilizador refresco do servidor:', serverUser.status);
            }
          }
        } catch (e) {
          console.warn('[SGE-PATCH] Aviso: não foi possível refrescar estado do servidor antes do login:', e.message);
          // Não bloquear — continuar com o fluxo normal do login
        }
      }

      // Chamar o login original (agora vai encontrar o dado actualizado no IDB)
      return origLogin.call(this);
    };

    console.log('[SGE-PATCH] ✅ login() patched — verificação de status online activa.');
    return true;
  }

  // Tentar aplicar o patch imediatamente; se login() ainda não existir, aguardar
  if (!_patchLogin()) {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(function () {
        if (!_patchLogin()) {
          window.addEventListener('supabase-ready', function () {
            setTimeout(_patchLogin, 300);
          }, { once: true });
        }
      }, 200);
    });
  }

  // ══════════════════════════════════════════════════════════════════
  // 3. PATCH iniciarSessaoUI → disparar sge-login-ok → arrancar SGESync
  // ══════════════════════════════════════════════════════════════════

  function _patchIniciarSessaoUI() {
    const orig = window.iniciarSessaoUI;
    if (typeof orig !== 'function') return false;
    if (window._sgeIniciarSessaoPatchado) return true;
    window._sgeIniciarSessaoPatchado = true;

    window.iniciarSessaoUI = async function (user) {
      const result = await orig.call(this, user);
      try {
        window.dispatchEvent(new CustomEvent('sge-login-ok', { detail: { user } }));
        if (window.SGESync && typeof window.SGESync.iniciar === 'function') {
          window.SGESync.iniciar();
        }
      } catch (e) {}
      return result;
    };
    console.log('[SGE-PATCH] ✅ iniciarSessaoUI patched — sge-login-ok activo.');
    return true;
  }

  if (!_patchIniciarSessaoUI()) {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(function () {
        if (!_patchIniciarSessaoUI()) {
          window.addEventListener('supabase-ready', function () {
            setTimeout(_patchIniciarSessaoUI, 200);
          }, { once: true });
        }
      }, 100);
    });
  }

  // ══════════════════════════════════════════════════════════════════
  // 4. BADGE DE UTILIZADORES PENDENTES — DESAPARECER IMEDIATAMENTE
  // ══════════════════════════════════════════════════════════════════
  //
  // Problema: após o admin clicar em Aprovar/Rejeitar, o badge na aba
  // 👤 só desaparece após o próximo ciclo de onSnapshot (pode demorar).
  //
  // Solução: interceptar approveUser() e rejectUser() para actualizar
  // o badge IMEDIATAMENTE no clique, sem aguardar por eventos externos.

  function _patchApproveRejectUser() {
    const origApprove = window.approveUser;
    const origReject  = window.rejectUser;

    if (typeof origApprove !== 'function' || typeof origReject !== 'function') return false;
    if (window._sgeBadgePatchado) return true;
    window._sgeBadgePatchado = true;

    function _decrementarBadgePendentes() {
      // Badge numérico na aba
      const badge = document.getElementById('users-pending-badge');
      if (badge) {
        const atual = parseInt(badge.textContent) || 0;
        const novo  = Math.max(0, atual - 1);
        badge.textContent = novo;
        badge.style.display  = novo > 0 ? '' : 'none';
        badge.style.animation = novo > 0 ? 'sge-badge-pulse 1.6s ease-in-out infinite' : 'none';
      }

      // Destaque visual na aba do nav
      const navBtn = document.querySelector('[data-tab="users"]');
      if (navBtn) {
        // Verificar se ainda há pendentes antes de remover o destaque
        const badgeAtual = parseInt(document.getElementById('users-pending-badge')?.textContent) || 0;
        if (badgeAtual <= 0) {
          navBtn.style.borderLeft = '';
          navBtn.style.background = '';
        }
      }
    }

    window.approveUser = async function (id) {
      // Decrementar badge IMEDIATAMENTE (antes de qualquer operação async)
      _decrementarBadgePendentes();
      return origApprove.call(this, id);
    };

    window.rejectUser = async function (id) {
      // Decrementar badge IMEDIATAMENTE
      _decrementarBadgePendentes();
      return origReject.call(this, id);
    };

    console.log('[SGE-PATCH] ✅ approveUser/rejectUser patched — badge actualiza imediatamente.');
    return true;
  }

  // approveUser e rejectUser são definidos em app.js — aguardar DOM
  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () {
      if (!_patchApproveRejectUser()) {
        // Tentar novamente após app.js ter tempo de carregar
        let tentativas = 0;
        const iv = setInterval(function () {
          if (_patchApproveRejectUser() || ++tentativas > 20) clearInterval(iv);
        }, 300);
      }
    }, 500);
  });

  // ══════════════════════════════════════════════════════════════════
  // 6. MONITORIZAR APROVAÇÃO DA PRÓPRIA CONTA EM TEMPO REAL
  // ══════════════════════════════════════════════════════════════════

  window.addEventListener('supabase-ready', function () {
    setTimeout(_monitorarAprovacaoPropriaContaBoot, 2000);
  }, { once: true });

  function _monitorarAprovacaoPropriaContaBoot() {
    const loginScreen = document.getElementById('login-screen');
    if (!loginScreen || loginScreen.style.display === 'none') return;
    const fb = window._SB;
    if (!fb) return;
    const _pendingEmail = sessionStorage.getItem('sge_pending_email');
    if (!_pendingEmail) return;

    console.log('[SGE-PATCH] A monitorar aprovação para:', _pendingEmail);
    const { db, collection, query, where, onSnapshot } = fb;
    const q = query(collection(db, 'users'), where('email', '==', _pendingEmail));

    const unsub = onSnapshot(q, (snap) => {
      snap.docs.forEach(d => {
        const u = d.data ? d.data() : d;
        if (u && u.status === 'approved') {
          console.log('[SGE-PATCH] Conta aprovada em tempo real:', u.email);
          try { sessionStorage.removeItem('sge_pending_email'); } catch (e) {}
          unsub();
          const errEl = document.getElementById('login-error');
          if (errEl) {
            errEl.style.color = '#22c55e';
            errEl.textContent = '✅ A sua conta foi aprovada! Pode fazer login agora.';
          }
          if (typeof window.toast === 'function') {
            window.toast('✅ A sua conta foi aprovada! Faça login para entrar.', 'success');
          }
        }
      });
    }, () => {});
  }

  // Guardar email do utilizador pendente ao tentar login
  document.addEventListener('DOMContentLoaded', function () {
    const btnLogin = document.getElementById('login-btn') || document.querySelector('button[type="submit"]');
    if (btnLogin) {
      btnLogin.addEventListener('click', function () {
        const emailEl = document.getElementById('login-email');
        if (emailEl && emailEl.value) {
          sessionStorage.setItem('sge_pending_email', emailEl.value.trim().toLowerCase());
        }
      }, true);
    }
  });

  // ══════════════════════════════════════════════════════════════════
  // KEYFRAMES DE ANIMAÇÃO (badge pulse)
  // ══════════════════════════════════════════════════════════════════

  (function () {
    if (document.getElementById('sge-patch-styles')) return;
    const s = document.createElement('style');
    s.id = 'sge-patch-styles';
    s.textContent = `
      @keyframes sge-badge-pulse {
        0%,100% { transform: scale(1);   opacity: 1;  }
        50%      { transform: scale(1.2); opacity: .8; }
      }
      @keyframes pulseBadge {
        0%,100% { opacity: 1; transform: scale(1); }
        50%      { opacity: .6; transform: scale(1.15); }
      }
    `;
    document.head.appendChild(s);
  })();

  console.log('[SGE-PATCH] ✅ App patch v3.0 carregado (login-online, badge-imediato, msgs-whatsapp).');
})();
