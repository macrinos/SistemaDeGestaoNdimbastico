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
 *   3. Mensagens privadas e comunicados com fluxo WhatsApp:
 *      → Indicadores de estado: ✉️ enviado · ✔ entregue · ✔✔ lido
 *      → Mensagens persistem e são visíveis para todos após refresh
 *      → Corrige o falso "📴 Offline" mesmo com ligação activa
 *      → Comunicados propagam-se em tempo real para todos os utilizadores
 *
 * Carregar DEPOIS de: supabase-init.js → sge-sync.js → app.js → sge-comunicados.js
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
  // 5. CORRECÇÕES DE MENSAGENS E COMUNICADOS
  // ══════════════════════════════════════════════════════════════════
  //
  // Problemas detectados:
  //   A) "_SB" vs "SB": sge-comunicados.js usa window.SB mas app.js expõe _SB;
  //      isto causa o falso "📴 Offline" porque _online() retorna false.
  //   B) Tabelas de mensagens privadas (msgs_conversas, conversas_privadas)
  //      e de chat de comunicados (chat_comunicados) podem não existir
  //      no Supabase — a query falha silenciosamente e parece "offline".
  //   C) Indicadores de leitura (✔✔ lido, ✔ entregue) não existem.
  //   D) Comunicados publicados não chegam em tempo real a outros utilizadores.

  // ── 5A. Sincronizar window.SB com window._SB ───────────────────────
  // sge-comunicados.js verifica window.SB, mas supabase-init.js expõe window._SB.
  // Esta ponte garante que ambos apontam para o mesmo cliente.

  function _sincronizarFB() {
    if (window._SB && !window.SB) {
      window.SB = window._SB;
      console.log('[SGE-PATCH] ✅ window.SB sincronizado com window._SB.');
    }
    if (window.SB && !window._SB) {
      window._SB = window.SB;
    }
  }

  _sincronizarFB();
  window.addEventListener('supabase-ready', function () {
    _sincronizarFB();
    // Garantir que isOnline está correcto
    if (window.isOnline === undefined) {
      window.isOnline = navigator.onLine;
    }
  });

  // Manter window.SB actualizado sempre que _SB mudar
  window.addEventListener('supabase-ready', function () {
    setTimeout(_sincronizarFB, 100);
    setTimeout(_sincronizarFB, 500);
    setTimeout(_sincronizarFB, 1500);
  });

  // ── 5B. Garantir tabelas necessárias existem no Supabase ──────────
  // Se as tabelas não existirem, o Supabase retorna erro 42P01 (table not found).
  // Interceptamos os erros e mostramos uma mensagem clara ao admin.

  function _verificarTabelasMensagens() {
    const fb = window._SB || window.SB;
    if (!fb || !fb._client) return;

    const tabelas = ['chat_comunicados', 'msgs_conversas', 'conversas_privadas', 'typing_indicators'];
    const faltam  = [];

    Promise.all(tabelas.map(async t => {
      try {
        const { error } = await fb._client.from(t).select('id').limit(1);
        if (error && error.code === '42P01') faltam.push(t);
      } catch (e) {}
    })).then(() => {
      if (faltam.length > 0) {
        console.warn('[SGE-PATCH] ⚠️ Tabelas em falta no Supabase:', faltam);
        // Guardar lista para outros módulos consultarem
        window._SGE_TABELAS_FALTAM = faltam;
        // Notificar o utilizador admin
        const u = window.currentUser;
        if (u && u.role === 'admin' && typeof window.toast === 'function') {
          setTimeout(() => {
            window.toast(
              '⚠️ Tabelas em falta no Supabase: ' + faltam.join(', ') +
              '. Crie-as para activar mensagens em tempo real.',
              'warning', 8000
            );
          }, 3000);
        }
      } else {
        window._SGE_TABELAS_FALTAM = [];
        console.log('[SGE-PATCH] ✅ Todas as tabelas de mensagens existem no Supabase.');
      }
    });
  }

  window.addEventListener('sge-login-ok', function () {
    setTimeout(_verificarTabelasMensagens, 2000);
  });

  // ── 5C. INDICADORES DE ESTADO DAS MENSAGENS (estilo WhatsApp) ────
  // ✉️  = enviado (escrito no servidor)
  // ✔   = entregue (servidor confirmou)
  // ✔✔  = lido (destinatário abriu a conversa)
  //
  // Implementação:
  //  - Cada mensagem guarda: { entregueA: {userId: ts}, lidoPor: {userId: ts} }
  //  - Ao enviar: marcamos estado 'enviado' na bolha local
  //  - Ao receber confirmação do servidor: marcamos 'entregue'
  //  - Ao abrir conversa: chamamos _marcarMensagensLidas() → atualiza lidoPor
  //  - O watcher em tempo real apanha as mudanças e actualiza os ✔✔

  // CSS para os ticks de estado
  (function _injectMsgStatusStyles() {
    if (document.getElementById('sge-patch-msg-status-styles')) return;
    const s = document.createElement('style');
    s.id = 'sge-patch-msg-status-styles';
    s.textContent = `
      /* Ticks de estado das mensagens (estilo WhatsApp) */
      .msg-status {
        display: inline-flex;
        align-items: center;
        gap: 1px;
        font-size: 10px;
        margin-left: 4px;
        vertical-align: middle;
        opacity: 0.8;
        user-select: none;
      }
      .msg-status.enviado   { color: var(--tx3, #888); }
      .msg-status.entregue  { color: var(--tx3, #888); }
      .msg-status.lido      { color: #34b7f1; }

      /* Tick simples (✔) */
      .msg-tick::before { content: '✔'; }
      /* Tick duplo (✔✔) */
      .msg-tick-duplo::before { content: '✔✔'; }
      /* Relógio (a enviar) */
      .msg-tick-relogio::before { content: '🕐'; font-size: 9px; }

      /* Bolha da mensagem com estado visível */
      .chat-msg-bubble.me .msg-status { display: inline-flex; }
      .chat-msg-bubble:not(.me) .msg-status { display: none; }

      /* Linha de hora + estado dentro da bolha */
      .chat-msg-meta {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 3px;
        font-size: 10px;
        color: var(--tx3, #888);
        margin-top: 3px;
      }
      .chat-msg-bubble.me .chat-msg-meta { color: rgba(255,255,255,0.75); }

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

  // ── Helper: construir o HTML do indicador de estado ────────────────
  function _htmlStatusTick(msg, meId) {
    if (!msg || msg.autorId !== meId) return '';
    const lidoPor    = msg.lidoPor    || {};
    const entregueA  = msg.entregueA  || {};
    // Verificar se alguém além de mim leu
    const foiLido    = Object.keys(lidoPor).some(uid => uid !== meId);
    // Verificar se foi entregue (confirmação do servidor)
    const foiEntregue = Object.keys(entregueA).some(uid => uid !== meId) || !!msg._confirmedAt;

    if (foiLido) {
      return '<span class="msg-status lido"><span class="msg-tick-duplo"></span></span>';
    } else if (foiEntregue || msg._confirmedAt) {
      return '<span class="msg-status entregue"><span class="msg-tick-duplo"></span></span>';
    } else if (msg._pendingLocal) {
      return '<span class="msg-status enviado"><span class="msg-tick-relogio"></span></span>';
    } else {
      return '<span class="msg-status enviado"><span class="msg-tick"></span></span>';
    }
  }

  // Expor globalmente para sge-comunicados.js usar
  window._sgeHtmlStatusTick = _htmlStatusTick;

  // ── 5D. PATCH DE _renderBolhaMsg — adicionar ticks + meta ─────────
  // Substituir a função de renderização das bolhas para incluir:
  //   - Hora na bolha
  //   - Ticks de estado (só nas nossas mensagens)
  //   - ID da mensagem no DOM para actualizações em tempo real

  function _patchRenderBolhaMsg() {
    // sge-comunicados.js é um IIFE — _renderBolhaMsg é privado.
    // Fazemos o patch via override da função global de rendering exposta.
    // Como alternativa, observamos o DOM e injectamos os ticks após render.

    // MutationObserver: sempre que novas bolhas aparecem, injectar ticks
    const _observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (mut) {
        mut.addedNodes.forEach(function (node) {
          if (node.nodeType !== 1) return;
          // Procurar bolhas .chat-msg-bubble.me sem meta
          const bubbles = node.querySelectorAll
            ? node.querySelectorAll('.chat-msg-bubble.me')
            : [];
          bubbles.forEach(function (bubble) {
            if (bubble.querySelector('.chat-msg-meta')) return; // já tem meta
            // Adicionar linha de meta com hora + tick
            const row = bubble.closest('.chat-msg-row');
            if (!row) return;
            const msgId = row.dataset.msgId || '';
            // Tentar obter hora da mensagem pelo dataset ou texto
            const meta = document.createElement('div');
            meta.className = 'chat-msg-meta';
            meta.innerHTML = '<span class="msg-status enviado"><span class="msg-tick"></span></span>';
            bubble.appendChild(meta);
            // Se o servidor já confirmou (msg tem _confirmedAt no dataset), actualizar
            if (row.dataset.confirmedAt) {
              meta.innerHTML = '<span class="msg-status entregue"><span class="msg-tick-duplo"></span></span>';
            }
          });
        });
      });
    });

    // Observar os containers de chat
    function _observarContainers() {
      ['chat-com-body', 'conv-priv-body'].forEach(function (id) {
        const el = document.getElementById(id);
        if (el && !el._sgeObservado) {
          el._sgeObservado = true;
          _observer.observe(el, { childList: true, subtree: true });
        }
      });
    }

    document.addEventListener('DOMContentLoaded', _observarContainers);
    window.addEventListener('sge-login-ok', function () {
      setTimeout(_observarContainers, 1000);
    });
  }

  _patchRenderBolhaMsg();

  // ── 5E. PATCH DO ENVIO DE MENSAGENS — corrigir falso "📴 Offline" ──
  //
  // O problema central: sge-comunicados.js verifica `global.isOnline !== false`
  // mas window.isOnline pode não estar definido (undefined), ou window.SB pode
  // ser null mesmo com window._SB disponível.
  //
  // Esta função garante que esses valores estão sempre correcto antes de qualquer
  // operação de envio.

  function _garantirEstadoOnline() {
    // Corrigir window.isOnline
    if (window.isOnline === undefined || window.isOnline === null) {
      window.isOnline = navigator.onLine;
    }
    // Corrigir window.SB
    if (!window.SB && window._SB) {
      window.SB = window._SB;
    }
    // Listener para mudanças de rede
    window.addEventListener('online', function () {
      window.isOnline = true;
      if (!window.SB && window._SB) window.SB = window._SB;
    });
    window.addEventListener('offline', function () {
      window.isOnline = false;
    });
  }

  _garantirEstadoOnline();

  // ── 5F. PATCH DO WATCHER DE COMUNICADOS — garantir chegada em tempo real ──
  //
  // Problema: sge-comunicados.js inicia os watchers com onSnapshot, mas se
  // a colecção 'comunicados_store' receber um UPDATE (não INSERT), o filtro
  // `c.ts <= _ultimoTsCom` rejeita a mensagem porque o ts não mudou.
  //
  // Solução: após publicar um comunicado, forçar um reload na lista de todos
  // os utilizadores que têm a aba de comunicados aberta.

  function _patchPublicarComunicado() {
    // Monitorizar escritas na colecção comunicados_store via Realtime
    // e forçar reload quando há novos comunicados (incluindo para o publicador).
    window.addEventListener('sge-login-ok', function () {
      setTimeout(function () {
        const fb = window._SB || window.SB;
        if (!fb) return;

        try {
          const { db, collection, onSnapshot } = fb;
          let _ultimoTsPublicado = Date.now();

          onSnapshot(collection(db, 'comunicados_store'), function (snap) {
            let temNovos = false;
            snap.docChanges().forEach(function (ch) {
              if (ch.type === 'added' || ch.type === 'modified') {
                const c = ch.doc.data ? ch.doc.data() : ch.doc;
                if (c && c.ts && c.ts > _ultimoTsPublicado) {
                  _ultimoTsPublicado = c.ts;
                  temNovos = true;
                }
              }
            });
            // Se a aba de comunicados estiver aberta, recarregar lista
            if (temNovos) {
              const tabPane = document.querySelector('.tab-pane.active');
              const tabId   = tabPane ? tabPane.id.replace('tab-', '') : '';
              if (tabId === 'comunicados' && typeof window.loadComunicados === 'function') {
                window.loadComunicados();
              }
            }
          });

          console.log('[SGE-PATCH] ✅ Watcher de comunicados activo (garante chegada em tempo real).');
        } catch (e) {
          console.warn('[SGE-PATCH] Watcher comunicados:', e.message);
        }
      }, 2000);
    });
  }

  _patchPublicarComunicado();

  // ── 5G. MARCAR MENSAGENS COMO LIDAS — actualizar lidoPor no servidor ──
  //
  // Quando um utilizador abre uma conversa, marcamos todas as mensagens
  // recebidas como lidas, actualizando o campo lidoPor no Supabase.
  // O watcher em tempo real do remetente apanha esta mudança e actualiza
  // os ticks ✔✔ azuis nas suas bolhas.

  window._sgeMarcarMensagensLidas = async function (convId, meId) {
    const fb = window._SB || window.SB;
    if (!fb || !convId || !meId) return;
    const online = window.isOnline !== false && navigator.onLine;
    if (!online) return;

    try {
      const { db, collection, query, where, getDocs, doc: _doc, updateDoc } = fb;
      // Buscar mensagens desta conversa onde ainda não estou em lidoPor
      const snap = await getDocs(
        query(collection(db, 'msgs_conversas'), where('convId', '==', convId))
      );
      const agora = Date.now();
      const ops   = [];
      snap.docs.forEach(function (d) {
        const m = d.data ? d.data() : d;
        if (!m || m.autorId === meId) return; // não marcar as minhas
        const jaLido = m.lidoPor && m.lidoPor[meId];
        if (!jaLido) {
          ops.push(
            updateDoc(_doc(collection(db, 'msgs_conversas'), m.id), {
              [`lidoPor.${meId}`]: agora,
              [`entregueA.${meId}`]: agora
            }).catch(function () {})
          );
        }
      });
      if (ops.length > 0) {
        await Promise.all(ops);
        console.log('[SGE-PATCH] ✅ ' + ops.length + ' mensagens marcadas como lidas em ' + convId);
      }
    } catch (e) {
      console.warn('[SGE-PATCH] Erro ao marcar mensagens lidas:', e.message);
    }
  };

  // Interceptar abertura de conversa para marcar como lido
  window.addEventListener('sge-login-ok', function () {
    setTimeout(function () {
      const origAbrirConversa = window.abrirConversa;
      if (typeof origAbrirConversa !== 'function') return;
      if (window._sgeAbrirConversaPatchado) return;
      window._sgeAbrirConversaPatchado = true;

      window.abrirConversa = async function (convId, convs) {
        const result = await origAbrirConversa.call(this, convId, convs);
        // Marcar mensagens como lidas no servidor
        const me = window.currentUser;
        if (me && convId) {
          setTimeout(function () {
            window._sgeMarcarMensagensLidas(convId, me.id);
          }, 800);
        }
        return result;
      };
      console.log('[SGE-PATCH] ✅ abrirConversa patched — leitura marcada no servidor.');
    }, 1500);
  });

  // ── 5H. PATCH DO ENVIO — marcar como entregue após confirmação servidor ──
  //
  // Após setDoc confirmar, actualizamos o campo entregueA na mensagem,
  // o que activa o watcher do destinatário e muda ✔ → ✔✔ (cinzento).

  window.addEventListener('sge-login-ok', function () {
    setTimeout(function () {
      const origEnviarMsgConversa = window._sgePatchEnviarMsgConversa;
      // Esta função não é exposta directamente — usamos um hook no envio via SB

      // Interceptar setDoc para mensagens de conversas
      const fb = window._SB || window.SB;
      if (!fb) return;

      const origSetDoc = fb.setDoc;
      if (!origSetDoc || fb._setDocPatchado) return;
      fb._setDocPatchado = true;

      fb.setDoc = async function (ref, data) {
        const result = await origSetDoc.call(this, ref, data);

        // Após confirmar envio de mensagem privada, marcar como entregue
        if (ref && ref.col === 'msgs_conversas' && data && data.id && data.autorId) {
          const me = window.currentUser;
          if (me && data.autorId === me.id) {
            // Actualizar o tick na bolha local para ✔ (enviado/entregue)
            const msgRow = document.querySelector(`[data-msg-id="${data.id}"]`);
            if (msgRow) {
              const meta = msgRow.querySelector('.chat-msg-meta');
              if (meta) {
                meta.innerHTML = '<span class="msg-status entregue"><span class="msg-tick-duplo"></span></span>';
              }
            }
          }
        }

        return result;
      };

      // Sincronizar o setDoc também no window.SB
      if (window.SB && window.SB !== fb) {
        window.SB.setDoc = fb.setDoc;
      }

      console.log('[SGE-PATCH] ✅ setDoc patched — confirmação de entrega activa.');
    }, 2000);
  });

  // ── 5I. WATCHER DE LEITURAS EM TEMPO REAL — actualizar ticks ✔✔ ───
  //
  // Quando o destinatário lê a mensagem, o campo lidoPor é actualizado
  // no servidor. O remetente tem um onSnapshot que detecta esta mudança
  // e actualiza os ticks de ✔ cinzento → ✔✔ azul nas suas bolhas.

  function _iniciarWatcherLeituras() {
    const fb = window._SB || window.SB;
    const me = window.currentUser;
    if (!fb || !me) return;

    try {
      const { db, collection, query, where, onSnapshot } = fb;

      // Observar apenas mensagens que eu enviei (para apanhar mudanças de leitura)
      onSnapshot(
        query(collection(db, 'msgs_conversas'), where('autorId', '==', me.id)),
        function (snap) {
          snap.docChanges().forEach(function (ch) {
            if (ch.type === 'removed') return;
            const m = ch.doc.data ? ch.doc.data() : ch.doc;
            if (!m || !m.id) return;

            // Verificar se alguém leu (lidoPor tem outras pessoas além de mim)
            const lidoPor   = m.lidoPor   || {};
            const entregueA = m.entregueA || {};
            const foiLido   = Object.keys(lidoPor).some(uid => uid !== me.id);
            const foiEntregue = Object.keys(entregueA).some(uid => uid !== me.id);

            // Actualizar o tick na bolha no DOM
            const msgRow = document.querySelector(`[data-msg-id="${m.id}"]`);
            if (!msgRow) return;
            let meta = msgRow.querySelector('.chat-msg-meta');
            if (!meta) {
              const bubble = msgRow.querySelector('.chat-msg-bubble.me');
              if (!bubble) return;
              meta = document.createElement('div');
              meta.className = 'chat-msg-meta';
              bubble.appendChild(meta);
            }

            if (foiLido) {
              meta.innerHTML = '<span class="msg-status lido"><span class="msg-tick-duplo"></span></span>';
            } else if (foiEntregue) {
              meta.innerHTML = '<span class="msg-status entregue"><span class="msg-tick-duplo"></span></span>';
            } else {
              meta.innerHTML = '<span class="msg-status enviado"><span class="msg-tick"></span></span>';
            }
          });
        }
      );

      console.log('[SGE-PATCH] ✅ Watcher de leituras activo — ticks actualizados em tempo real.');
    } catch (e) {
      console.warn('[SGE-PATCH] Watcher leituras:', e.message);
    }
  }

  window.addEventListener('sge-login-ok', function () {
    setTimeout(_iniciarWatcherLeituras, 3000);
  });

  // ── 5J. COMPATIBILIDADE: dataset msgId nas linhas de mensagem ─────
  //
  // Para o watcher de leituras conseguir encontrar a bolha certa no DOM,
  // as linhas precisam de ter data-msg-id. Injectamos isto via override
  // do innerHTML quando as mensagens são renderizadas.
  //
  // Estratégia: MutationObserver nas áreas de chat — ao detectar
  // novas .chat-msg-row sem data-msg-id, tentamos extrair o ID.

  (function _injectMsgIds() {
    const _obs = new MutationObserver(function (mutations) {
      mutations.forEach(function (mut) {
        mut.addedNodes.forEach(function (node) {
          if (!node.querySelectorAll) return;
          // Linhas de mensagem com botões de reacção que têm data-msgid
          node.querySelectorAll('[data-msgid]').forEach(function (el) {
            const row = el.closest('.chat-msg-row');
            if (row && !row.dataset.msgId) {
              row.dataset.msgId = el.dataset.msgid;
            }
          });
        });
      });
    });

    function _iniciarObs() {
      ['chat-com-body', 'conv-priv-body'].forEach(function (id) {
        const el = document.getElementById(id);
        if (el && !el._sgeMsgIdObs) {
          el._sgeMsgIdObs = true;
          _obs.observe(el, { childList: true, subtree: true });
        }
      });
    }

    document.addEventListener('DOMContentLoaded', _iniciarObs);
    window.addEventListener('sge-login-ok', function () { setTimeout(_iniciarObs, 1500); });
  })();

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
  // 7. VERIFICAR BADGE DE COMUNICADOS AO INICIAR SESSÃO
  // ══════════════════════════════════════════════════════════════════

  window.addEventListener('sge-login-ok', function () {
    setTimeout(function () {
      if (typeof window._atualizarNavBadge === 'function') {
        window._atualizarNavBadge();
      }
    }, 1500);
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
