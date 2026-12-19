// ════════════════════════════════════════════════════════════════
// SGE ESCOLAR — MÓDULO EXTRA: Browser Notifications + PWA + Mobile
// ════════════════════════════════════════════════════════════════
(function() {
'use strict';

// ── 1. BROWSER / DEVICE NOTIFICATIONS ──────────────────────────
// Pede permissão e envia notificação nativa ao browser/dispositivo

function _pedir_permissao_notif() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    Notification.requestPermission().then(p => {
      if (p === 'granted') console.log('[SGE] Notificações do browser activadas.');
    }).catch(() => {});
  }
}

function _enviar_notif_browser(titulo, corpo, icone) {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const n = new Notification(titulo || 'SGE Escolar', {
      body: corpo || '',
      icon: icone || 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text y="52" font-size="52">🏫</text></svg>',
      badge: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text y="52" font-size="52">📢</text></svg>',
      tag: 'sge-notif',
      renotify: true,
      requireInteraction: false
    });
    n.onclick = () => { window.focus(); n.close(); };
    // Auto-fechar após 6s
    setTimeout(() => { try { n.close(); } catch(e) {} }, 6000);
  } catch(e) {}
}
window._enviar_notif_browser = _enviar_notif_browser;

// Pedir permissão após login (não logo ao abrir)
document.addEventListener('click', function _askOnce() {
  _pedir_permissao_notif();
  document.removeEventListener('click', _askOnce);
}, { once: true });

// ── 2. HOOKAR NOS PONTOS DE ENTRADA DE NOVAS MENSAGENS ─────────
// Intercalar com o sistema existente de badges e notifs internas

// Guardar referência dos IDs já notificados nesta sessão
const _jaNotificadosBrowser = new Set(
  (() => { try { return JSON.parse(sessionStorage.getItem('sge_notif_browser_ids') || '[]'); } catch(e) { return []; } })()
);
function _salvarNotifIds() {
  try { sessionStorage.setItem('sge_notif_browser_ids', JSON.stringify([..._jaNotificadosBrowser])); } catch(e) {}
}

function _notifBrowserSeCabeca(id, titulo, corpo) {
  if (_jaNotificadosBrowser.has(id)) return;
  _jaNotificadosBrowser.add(id);
  _salvarNotifIds();
  // Notificar sempre — mesmo com aba em foco (notificação do SO aparece mesmo minimizado)
  _enviar_notif_browser(titulo, corpo);
  // Animar sino de notificações
  const bell = document.getElementById('btn-notif-bell');
  if (bell) {
    bell.style.animation = 'none';
    bell.offsetHeight; // reflow
    bell.style.animation = 'ringBell 0.6s ease 3';
  }
}
window._notifBrowserSeCabeca = _notifBrowserSeCabeca;

// Interceptar loadComunicados para disparar notif quando chegam novos
const _origLoadComunicados = window.loadComunicados;
if (typeof _origLoadComunicados === 'function') {
  window.loadComunicados = async function() {
    await _origLoadComunicados.apply(this, arguments);
    // Verificar se há novos não lidos e disparar notif
    setTimeout(_verificarNovosENotificar, 300);
  };
}

async function _verificarNovosENotificar() {
  try {
    if (!window.currentUser || !window.dbAll) return;
    const coms = await window.dbAll('comunicados_store').catch(() => []);
    if (!coms || !coms.length) return;
    const agora = Date.now();
    const cutoff = agora - 30 * 60 * 1000; // últimos 30 min
    const novos = coms.filter(c => {
      if ((c.ts || 0) < cutoff) return false;
      if (_jaNotificadosBrowser.has(c.id)) return false;
      if (c.visualizacoes && c.visualizacoes[window.currentUser.id]) return false;
      // Verificar se é para este utilizador
      if (c.publico === 'todos') return true;
      if (c.publico === 'professores' && window.currentUser.role === 'teacher') return true;
      if (c.publico === 'turma') {
        const minhasTurmas = window.currentUser.classes || [];
        return minhasTurmas.includes(c.turma);
      }
      if (window.currentUser.role === 'admin') return true;
      return false;
    });
    if (novos.length === 0) return;
    const primeiro = novos[0];
    const titulo = `📢 ${primeiro.titulo || 'Novo Comunicado'} — SGE Escolar`;
    const corpo = novos.length > 1
      ? `${novos.length} novos comunicados. Último: ${(primeiro.corpo || '').slice(0, 80)}`
      : (primeiro.corpo || '').slice(0, 120);
    novos.forEach(c => _jaNotificadosBrowser.add(c.id));
    _salvarNotifIds();
    _notifBrowserSeCabeca('com_batch_' + primeiro.id, titulo, corpo);
  } catch(e) {}
}

// Hookar também no listener de chat (novas msgs de outros)
const _origRenderMensagensChat = window._renderMensagensChat;
// Intercept new chat messages via onSnapshot in a wrapper
const _origAbrirChat = window.abrirChatComunicado;
// Hookar na lógica de onSnapshot do chat para notificar novas msgs
// O chat já usa onSnapshot, por isso precisamos de hookar _checkNewMsgsBanner
const _origCheckNewMsgs = window._checkNewMsgsBanner;
if (typeof _origCheckNewMsgs === 'function') {
  window._checkNewMsgsBanner = function(bodyId, bannerId, countId, prevCount, newCount) {
    if (newCount > prevCount && window.currentUser) {
      // Houve novas msgs — verificar se são de outros utilizadores
      setTimeout(() => {
        try {
          const msgs = window._chatComAllMsgs || [];
          const novas = msgs.slice(prevCount).filter(m => m && m.autorId !== window.currentUser.id);
          if (novas.length > 0) {
            const m = novas[0];
            _notifBrowserSeCabeca('chat_' + m.id,
              `💬 ${m.autorNome || 'Alguém'} — SGE Escolar`,
              (m.texto || '').slice(0, 120)
            );
          }
        } catch(e) {}
      }, 200);
    }
    return typeof _origCheckNewMsgs === 'function' ? _origCheckNewMsgs.apply(this, arguments) : newCount;
  };
}

// ── 3. UNREAD / LIDO POR UTILIZADOR — PERSISTIR NO FIREBASE ────
// Quando um comunicado é marcado como lido, persistir no Firebase
// para que o estado "lido" seja sincronizado entre dispositivos
const _origMarcarLido = window.marcarComunicadoLido;
if (typeof _origMarcarLido === 'function') {
  window.marcarComunicadoLido = async function(comId) {
    await _origMarcarLido.apply(this, arguments);
    // A função original já guarda visualizacoes no Firebase
    // Garantir badge atualizado
    if (typeof window._atualizarNavBadge === 'function') window._atualizarNavBadge();
  };
}

// ── 4. PER-USER THEME ────────────────────────────────────────────
// Cada utilizador tem o seu próprio tema — não afecta outros
const _THEME_KEY_PREFIX = 'sge_tema_user_';

function _getThemeKey() {
  try {
    const u = window.currentUser;
    return u && u.id ? _THEME_KEY_PREFIX + u.id : 'sge_tema_global';
  } catch(e) { return 'sge_tema_global'; }
}

function _saveUserTheme(tema) {
  try { localStorage.setItem(_getThemeKey(), tema); } catch(e) {}
}
function _loadUserTheme() {
  try { return localStorage.getItem(_getThemeKey()) || null; } catch(e) { return null; }
}
window._saveUserTheme = _saveUserTheme;
window._loadUserTheme = _loadUserTheme;

// Interceptar setTheme para guardar por utilizador
const _origSetTheme = window.setTheme;
if (typeof _origSetTheme === 'function') {
  window.setTheme = function(t) {
    _origSetTheme(t);
    _saveUserTheme(t); // guardar por utilizador
  };
}

// Ao iniciar sessão, aplicar tema do utilizador
function _aplicarTemaDoUtilizador() {
  const tema = _loadUserTheme();
  if (tema && typeof window.setTheme === 'function') {
    window.setTheme(tema);
  }
}
window._aplicarTemaDoUtilizador = _aplicarTemaDoUtilizador;

// Hook no login
const _origAfterLogin = window._onLoginSuccess;
// Será chamado em applySettings após login — aplicar tema com pequeno delay
setTimeout(() => {
  if (window.currentUser && typeof _loadUserTheme === 'function') {
    const t = _loadUserTheme();
    if (t && typeof window.setTheme === 'function') window.setTheme(t);
  }
}, 800);

// ── 5. PWA — SERVICE WORKER + MANIFEST ──────────────────────────

// Garantir que o <link rel="manifest"> aponta para /manifest.json (ficheiro real)
// O index.html já tem a tag; este bloco apenas assegura em caso de ausência.
(function _ensureManifest() {
  const existing = document.querySelector('link[rel="manifest"]');
  if (existing) {
    // Substituir blob: URL pelo ficheiro real se necessário
    if (existing.href && existing.href.startsWith('blob:')) {
      existing.href = '/manifest.json';
    }
    return;
  }
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = '/manifest.json';
  document.head.appendChild(link);
})();

// Registar Service Worker usando sw.js (ficheiro real — blob: URLs não são suportados)
function _registerSW() {
  if (!('serviceWorker' in navigator)) return;

  // Usar o sw.js real em vez de blob: URL (que falha em Netlify/HTTPS)
  navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .then(reg => {
      console.log('[SGE PWA] ✅ Service Worker registado:', reg.scope);
      // Notificar SW de nova versão disponível
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            console.log('[SGE PWA] Nova versão disponível — a actualizar...');
            nw.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });
    })
    .catch(e => console.warn('[SGE PWA] SW não registado:', e.message));
}
_registerSW();

// Mostrar botão "Instalar" quando disponível
let _pwaInstallEvent = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  _pwaInstallEvent = e;
  _mostrarBotaoInstalar();
});
window.addEventListener('appinstalled', () => {
  const btn = document.getElementById('sge-install-btn');
  if (btn) btn.remove();
});

function _mostrarBotaoInstalar() {
  if (document.getElementById('sge-install-btn')) return;
  const btn = document.createElement('button');
  btn.id = 'sge-install-btn';
  btn.textContent = '📲 Instalar SGE';
  btn.style.cssText = 'position:fixed;bottom:80px;right:16px;z-index:9990;background:var(--ac,#4A8CFF);color:#fff;border:none;border-radius:24px;padding:10px 18px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,.4);display:flex;align-items:center;gap:6px';
  btn.addEventListener('click', () => {
    if (_pwaInstallEvent) {
      _pwaInstallEvent.prompt();
      _pwaInstallEvent.userChoice.then(() => { _pwaInstallEvent = null; btn.remove(); });
    }
  });
  document.body.appendChild(btn);
}



// ── 6. MOBILE PWA ────────────────────────────────────────────────

const _isMobile = /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
  || (window.innerWidth <= 768);

// ── PWA já registado acima via _registerSW() ──────────────────────

// ── Mobile CSS ────────────────────────────────────────────────────
function _injectMobileCSS() {
  if (document.getElementById('sge-mobile-css')) return;
  const s = document.createElement('style');
  s.id = 'sge-mobile-css';
  s.textContent = `
:root{--mob-top:56px;--mob-bot:62px;}
#sidebar,#topbar{display:none!important;}
body{overflow:hidden!important;}
#main-system.mob-ready{display:flex!important;flex-direction:column!important;height:100dvh!important;}
#main{display:flex!important;flex-direction:column!important;flex:1!important;overflow:hidden!important;height:calc(100dvh - var(--mob-top))!important;}
#content{flex:1!important;overflow-y:auto!important;overflow-x:hidden!important;-webkit-overflow-scrolling:touch!important;padding-bottom:var(--mob-bot)!important;}
/* top bar */
#sge-mob-topbar{display:flex!important;position:sticky!important;top:0!important;z-index:600!important;height:var(--mob-top)!important;background:var(--bg1)!important;border-bottom:1px solid var(--br)!important;align-items:center!important;padding:0 14px!important;gap:10px!important;flex-shrink:0!important;box-shadow:0 2px 12px rgba(0,0,0,.3)!important;}
#sge-mob-menu-btn{background:transparent!important;border:none!important;color:var(--tx)!important;font-size:26px!important;cursor:pointer!important;padding:4px 8px!important;line-height:1!important;flex-shrink:0!important;}
#sge-mob-title{font-size:16px!important;font-weight:700!important;color:var(--tx)!important;flex:1!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;}
#sge-mob-notif-btn{background:transparent!important;border:none!important;color:var(--tx)!important;font-size:22px!important;cursor:pointer!important;padding:4px!important;position:relative!important;line-height:1!important;}
#sge-mob-notif-badge{position:absolute!important;top:-2px!important;right:-2px!important;background:#ef4444!important;color:#fff!important;border-radius:50%!important;min-width:16px!important;height:16px!important;font-size:9px!important;font-weight:700!important;display:flex!important;align-items:center!important;justify-content:center!important;}
/* overlay */
#sge-mob-overlay{position:fixed!important;inset:0!important;background:rgba(0,0,0,.6)!important;z-index:998!important;display:none!important;backdrop-filter:blur(2px)!important;}
#sge-mob-overlay.open{display:block!important;}
/* sidebar */
#sge-mob-sidebar{position:fixed!important;top:0!important;left:0!important;width:290px!important;height:100dvh!important;background:var(--bg1)!important;border-right:1px solid var(--br)!important;z-index:999!important;transform:translateX(-100%)!important;transition:transform .28s cubic-bezier(.4,0,.2,1)!important;overflow-y:auto!important;display:flex!important;flex-direction:column!important;box-shadow:8px 0 40px rgba(0,0,0,.5)!important;}
#sge-mob-sidebar.open{transform:translateX(0)!important;}
.msid-header{padding:44px 16px 16px;background:linear-gradient(160deg,var(--bg2),var(--bg1));border-bottom:1px solid var(--br);display:flex;align-items:center;gap:12px;position:relative;}
.msid-avatar{width:50px;height:50px;border-radius:50%;background:var(--bg0);border:2px solid var(--ac);display:flex;align-items:center;justify-content:center;font-size:24px;overflow:hidden;flex-shrink:0;}
.msid-avatar img{width:100%;height:100%;object-fit:cover;}
.msid-name{font-size:15px;font-weight:700;color:var(--tx);}
.msid-role{font-size:12px;color:var(--tx3);margin-top:2px;}
.msid-close{position:absolute;top:10px;right:10px;background:var(--bg2);border:none;color:var(--tx2);border-radius:50%;width:30px;height:30px;font-size:16px;cursor:pointer;display:flex;align-items:center;justify-content:center;}
.msid-sec{padding:12px 16px 4px;font-size:10px;font-weight:800;color:var(--tx3);text-transform:uppercase;letter-spacing:.8px;}
.msid-item{display:flex;align-items:center;gap:12px;padding:13px 16px;color:var(--tx2);cursor:pointer;transition:.12s;position:relative;font-size:14px;font-weight:500;-webkit-tap-highlight-color:transparent;user-select:none;}
.msid-item:active{background:var(--bg2);}
.msid-item.active{color:var(--ac);background:rgba(59,130,246,.08);font-weight:700;}
.msid-item.active::before{content:'';position:absolute;left:0;top:8px;bottom:8px;width:3px;background:var(--ac);border-radius:0 3px 3px 0;}
.msid-icon{font-size:20px;width:28px;text-align:center;flex-shrink:0;}
.msid-badge{margin-left:auto;background:#ef4444;color:#fff;border-radius:10px;padding:2px 6px;font-size:10px;font-weight:700;display:none;}
.msid-badge.show{display:block;}
.msid-themes{display:flex;gap:10px;padding:12px 16px;align-items:center;border-top:1px solid var(--br);}
.msid-tdot{width:26px;height:26px;border-radius:50%;cursor:pointer;border:2px solid transparent;transition:.15s;flex-shrink:0;}
.msid-tdot.active,.msid-tdot:active{border-color:white;transform:scale(1.15);}
.msid-fb{padding:8px 16px;font-size:11px;color:var(--tx3);display:flex;align-items:center;gap:6px;border-top:1px solid var(--br);}
.msid-fb-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;flex-shrink:0;}
/* bottom nav */
#sge-mob-botnav{position:fixed!important;bottom:0!important;left:0!important;right:0!important;height:var(--mob-bot)!important;background:var(--bg1)!important;border-top:1px solid var(--br)!important;display:flex!important;align-items:center!important;justify-content:space-around!important;z-index:500!important;padding:0 4px!important;box-shadow:0 -4px 20px rgba(0,0,0,.25)!important;}
.mbot-btn{display:flex;flex-direction:column;align-items:center;gap:2px;flex:1;border:none;background:transparent;color:var(--tx3);font-family:'Outfit',sans-serif;font-size:10px;font-weight:600;cursor:pointer;padding:8px 4px;border-radius:10px;transition:.15s;position:relative;-webkit-tap-highlight-color:transparent;touch-action:manipulation;}
.mbot-icon{font-size:22px;line-height:1;transition:.15s;}
.mbot-btn.active{color:var(--ac);}
.mbot-btn.active .mbot-icon{transform:translateY(-2px);}
.mbot-badge{position:absolute;top:4px;right:8px;background:#ef4444;color:#fff;border-radius:10px;padding:1px 5px;font-size:9px;font-weight:700;display:none;}
.mbot-badge.show{display:block;}
/* layout cards */
.g4,.g3{grid-template-columns:1fr 1fr!important;gap:10px!important;}
.g2{grid-template-columns:1fr!important;gap:10px!important;}
.sc{padding:14px!important;border-radius:14px!important;}
.sc-icon{font-size:22px!important;width:40px!important;height:40px!important;}
.sc-val{font-size:22px!important;}.sc-lbl{font-size:11px!important;}
.sh{flex-direction:column!important;align-items:flex-start!important;gap:10px!important;padding:14px!important;}
.sh-title{font-size:17px!important;}
.sh-actions{display:flex;flex-wrap:wrap;gap:8px;width:100%;}
.sh-actions .btn{flex:1;min-width:120px;font-size:13px!important;padding:9px 10px!important;}
.btn{font-size:14px!important;padding:10px 14px!important;border-radius:10px!important;touch-action:manipulation;}
.btn-xs{font-size:12px!important;padding:6px 10px!important;}
input:not(.ni):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not(.ter-edit-inp),select,textarea{font-size:16px!important;-webkit-appearance:none;}
.ter-edit-inp{font-size:8px!important;padding:1px!important;width:36px!important;border-radius:3px!important;}
input[type="checkbox"],input[type="radio"]{-webkit-appearance:auto!important;appearance:auto!important;width:18px!important;height:18px!important;min-width:18px!important;font-size:initial!important;padding:initial!important;flex-shrink:0;accent-color:var(--ac);cursor:pointer;}
/* .ni — inputs de notas: tamanho mínimo, mesmo tamanho que nomes dos alunos ou menor */
.ni,input.ni,input[type="number"].ni,input[type="text"].ni{width:38px!important;font-size:10px!important;padding:2px 1px!important;min-width:0!important;text-align:center!important;border-radius:4px!important;-webkit-appearance:none!important;}
.cw,.card{border-radius:14px!important;padding:14px!important;}
.mo{align-items:flex-end!important;padding:0!important;}
.mo-box{width:100%!important;max-width:100%!important;max-height:92dvh!important;border-radius:20px 20px 0 0!important;overflow-y:auto!important;}
.mo-box::before{content:'';display:block;width:36px;height:4px;background:var(--br2);border-radius:4px;margin:8px auto 4px;}
.mo-box.sm,.mo-box.lg{width:100%!important;border-radius:20px 20px 0 0!important;}
.itabs{overflow-x:auto!important;flex-wrap:nowrap!important;-webkit-overflow-scrolling:touch!important;}
.itab{white-space:nowrap!important;font-size:13px!important;padding:8px 12px!important;flex-shrink:0!important;}
.com-card{border-radius:14px!important;padding:14px!important;margin-bottom:10px!important;}
.login-box{border-radius:20px!important;padding:24px 20px!important;max-width:calc(100vw - 32px)!important;}
#tab-minipautas table,#tab-pautastrim table,#tab-pautageral table,#tab-conselho table,#tab-termos table{display:block!important;overflow-x:auto!important;-webkit-overflow-scrolling:touch!important;min-width:max-content!important;}
#notif-panel{width:calc(100vw - 20px)!important;right:-40px!important;}
*{-webkit-tap-highlight-color:transparent;}
button,a{touch-action:manipulation;}
::-webkit-scrollbar{width:3px;height:3px;}
`;
  document.head.appendChild(s);
}

// ── Mobile Nav Init ───────────────────────────────────────────────
function _initMobileNav() {
  if (document.getElementById('sge-mob-topbar')) return;

  // ── Top Bar ──
  const topbar = document.createElement('div');
  topbar.id = 'sge-mob-topbar';
  topbar.innerHTML = `
    <button id="sge-mob-menu-btn">☰</button>
    <div id="sge-mob-title">🏫 SGE Escolar</div>
    <button id="sge-mob-notif-btn">🔔<span id="sge-mob-notif-badge" style="display:none">0</span></button>
  `;
  const mainEl = document.getElementById('main') || document.getElementById('main-system');
  if (mainEl) mainEl.prepend(topbar);
  else document.body.prepend(topbar);

  // ── Overlay ──
  const overlay = document.createElement('div');
  overlay.id = 'sge-mob-overlay';
  document.body.appendChild(overlay);

  // ── Sidebar ──
  const sidebar = document.createElement('div');
  sidebar.id = 'sge-mob-sidebar';

  // Recolher abas do nav desktop existente
  const rootBtns = Array.from(document.querySelectorAll('#sidebar .s-nav > .nav-btn[data-tab]'));
  const navSections = Array.from(document.querySelectorAll('#sidebar .nav-section'));

  let navHTML = '';
  rootBtns.forEach(btn => {
    const icon = btn.querySelector('.nav-icon')?.textContent || '•';
    const tab = btn.dataset.tab;
    // Texto limpo: remover ícone e badges
    const clone = btn.cloneNode(true);
    clone.querySelectorAll('.nav-icon, span[id]').forEach(e => e.remove());
    const label = clone.textContent.trim() || tab;
    const hasBadge = !!btn.querySelector('span[id]');
    navHTML += `<div class="msid-item" data-tab="${tab}"><span class="msid-icon">${icon}</span><span style="flex:1">${label}</span>${hasBadge?`<span class="msid-badge" id="msbd-${tab}"></span>`:''}</div>`;
  });
  navSections.forEach(sec => {
    const hd = sec.querySelector('.nav-section-hd > span');
    if (hd) navHTML += `<div class="msid-sec" data-section="${sec.dataset.section}">${hd.textContent}</div>`;
    sec.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
      const icon = btn.querySelector('.nav-icon')?.textContent || '•';
      const tab = btn.dataset.tab;
      const clone = btn.cloneNode(true);
      clone.querySelectorAll('.nav-icon, span[id]').forEach(e => e.remove());
      const label = clone.textContent.trim() || tab;
      const hasBadge = !!btn.querySelector('span[id]');
      navHTML += `<div class="msid-item" data-tab="${tab}"><span class="msid-icon">${icon}</span><span style="flex:1">${label}</span>${hasBadge?`<span class="msid-badge" id="msbd-${tab}"></span>`:''}</div>`;
    });
  });

  const uName = document.getElementById('user-name')?.textContent || 'Utilizador';
  const uRole = document.getElementById('user-role')?.textContent || '';

  sidebar.innerHTML = `
    <div class="msid-header">
      <div class="msid-avatar"><span id="msid-avi-emo">👤</span><img id="msid-avi-img" style="display:none;width:100%;height:100%;object-fit:cover" alt=""></div>
      <div><div class="msid-name" id="msid-uname">${uName}</div><div class="msid-role" id="msid-urole">${uRole}</div></div>
      <button class="msid-close" id="sge-mob-close">✕</button>
    </div>
    <div style="flex:1;overflow-y:auto">${navHTML}</div>
    <div class="msid-themes">
      <span style="font-size:10px;color:var(--tx3);font-weight:800;letter-spacing:.5px;flex-shrink:0">TEMA</span>
      <div class="msid-tdot" data-theme="t-blue"   style="background:#3b82f6"></div>
      <div class="msid-tdot" data-theme="t-green"  style="background:#22c55e"></div>
      <div class="msid-tdot" data-theme="t-purple" style="background:#a855f7"></div>
      <div class="msid-tdot" data-theme="t-orange" style="background:#f97316"></div>
      <div class="msid-tdot" data-theme="t-light"  style="background:linear-gradient(135deg,#e2e8f0,#f8fafc);border-color:#cbd5e1!important"></div>
    </div>
    <div class="msid-fb"><div class="msid-fb-dot" id="msid-fb-dot"></div><span id="msid-fb-txt">Firebase</span></div>
    <div style="padding:10px 16px 16px">
      <button id="sge-mob-logout-btn" style="width:100%;padding:11px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);border-radius:10px;color:#ef4444;font-family:'Outfit',sans-serif;font-size:14px;font-weight:600;cursor:pointer;touch-action:manipulation">🚪 Sair</button>
    </div>
  `;
  document.body.appendChild(sidebar);

  // ── Botão Sair — lógica real de logout ──────────────────────────
  setTimeout(function() {
    var mobLogoutBtn = document.getElementById('sge-mob-logout-btn');
    if (!mobLogoutBtn) return;
    mobLogoutBtn.addEventListener('click', function() {
      // 1. Parar sincronização em tempo real
      if (window.SGESync && typeof window.SGESync.parar === 'function') window.SGESync.parar();
      // 2. Tentar função de logout global
      if (typeof window.logout === 'function') { window.logout(); return; }
      // 3. Fallback: simular clique no botão de logout do desktop
      var desktopLogout = document.getElementById('logout-btn');
      if (desktopLogout) { desktopLogout.click(); return; }
      // 4. Fallback final: logout manual
      try { window.currentUser = null; } catch(e) {}
      try { window.isVip = false; } catch(e) {}
      try { localStorage.removeItem('sge_adm_session_id'); } catch(e) {}
      try { localStorage.removeItem('sge_current_user'); } catch(e) {}
      try { sessionStorage.removeItem('sge_current_user'); } catch(e) {}
      var el;
      el = document.getElementById('login-email'); if(el) el.value = '';
      el = document.getElementById('login-password'); if(el) el.value = '';
      el = document.getElementById('login-error'); if(el) el.textContent = '';
      el = document.getElementById('login-screen'); if(el) el.style.display = 'flex';
      el = document.getElementById('main-system'); if(el) el.style.display = 'none';
    });
  }, 200);

  // ── Bottom Nav ──
  const botNav = document.createElement('nav');
  botNav.id = 'sge-mob-botnav';
  const botItems = [
    {tab:'dashboard',   icon:'🏠', lbl:'Início'},
    {tab:'alunos',      icon:'👥', lbl:'Alunos'},
    {tab:'minipautas',  icon:'📊', lbl:'Pautas'},
    {tab:'comunicados', icon:'📢', lbl:'Avisos',  badge:'mbot-com'},
    {tab:'__menu__',    icon:'⋯',  lbl:'Mais',    badge:'mbot-more'},
  ];
  botNav.innerHTML = botItems.map(t =>
    `<button class="mbot-btn${t.tab==='dashboard'?' active':''}" data-mbot="${t.tab}" type="button">
      <span class="mbot-icon">${t.icon}</span><span>${t.lbl}</span>
      ${t.badge?`<span class="mbot-badge" id="${t.badge}"></span>`:''}
    </button>`).join('');
  document.body.appendChild(botNav);

  // ── Open / Close sidebar ──
  const openNav = () => {
    sidebar.classList.add('open');
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
  };
  const closeNav = () => {
    sidebar.classList.remove('open');
    overlay.classList.remove('open');
    document.body.style.overflow = '';
  };

  // ── Navegar para aba ──
  // CRÍTICO: chamar showTab por referência a window no momento do clique
  // (não no momento do init, para apanhar sempre a versão mais actual)
  const _goTab = (tab) => {
    closeNav();
    // Chamar sempre window.showTab no momento do clique
    const fn = window.showTab || window._sgeInternal?.getShowTab?.();
    if (typeof fn === 'function') {
      fn(tab);
    } else {
      // Fallback directo: mostrar/esconder tab-panes
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      const pane = document.getElementById('tab-' + tab);
      if (pane) pane.classList.add('active');
    }
    // Actualizar título e active states
    const item = sidebar.querySelector(`.msid-item[data-tab="${tab}"]`);
    const icon  = item?.querySelector('.msid-icon')?.textContent || '';
    const label = item?.querySelector('span:nth-child(2)')?.textContent?.trim() || tab;
    const te = document.getElementById('sge-mob-title');
    if (te) te.textContent = (icon + ' ' + label).trim();
    sidebar.querySelectorAll('.msid-item').forEach(i => i.classList.toggle('active', i.dataset.tab === tab));
    botNav.querySelectorAll('.mbot-btn').forEach(b => b.classList.toggle('active', b.dataset.mbot === tab));
  };

  // ── Event Listeners ──
  document.getElementById('sge-mob-menu-btn').addEventListener('click', openNav);
  document.getElementById('sge-mob-close').addEventListener('click', closeNav);
  overlay.addEventListener('click', closeNav);

  document.getElementById('sge-mob-notif-btn').addEventListener('click', () => {
    const bell = document.getElementById('btn-notif-bell');
    if (bell) bell.click();
    else _goTab('comunicados');
  });

  sidebar.querySelectorAll('.msid-item[data-tab]').forEach(item => {
    item.addEventListener('click', () => _goTab(item.dataset.tab));
  });

  botNav.querySelectorAll('.mbot-btn[data-mbot]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.mbot;
      if (tab === '__menu__') openNav();
      else _goTab(tab);
    });
  });

  sidebar.querySelectorAll('.msid-tdot[data-theme]').forEach(d => {
    d.addEventListener('click', () => {
      if (typeof window.setTheme === 'function') window.setTheme(d.dataset.theme);
      sidebar.querySelectorAll('.msid-tdot').forEach(x => x.classList.remove('active'));
      d.classList.add('active');
    });
  });

  // ── Sync estado periódico ──
  const _sync = () => {
    // Utilizador
    const n = document.getElementById('user-name');  const mn = document.getElementById('msid-uname'); if(n&&mn) mn.textContent = n.textContent;
    const r = document.getElementById('user-role');   const mr = document.getElementById('msid-urole'); if(r&&mr) mr.textContent = r.textContent;
    // Avatar
    const aImg = document.getElementById('sidebar-avatar-img');
    const mImg = document.getElementById('msid-avi-img');
    const aEmo = document.getElementById('sidebar-avatar-emoji');
    const mEmo = document.getElementById('msid-avi-emo');
    if (aImg && mImg) { mImg.src = aImg.src; mImg.style.display = aImg.style.display; }
    if (aEmo && mEmo) mEmo.style.display = aEmo.style.display;
    // FB status
    const fbt = document.getElementById('fb-status-text'); const mft = document.getElementById('msid-fb-txt');
    if (fbt && mft) mft.textContent = fbt.textContent;
    const fbd = document.getElementById('msid-fb-dot');    const fbe = document.getElementById('fb-status');
    if (fbd && fbe) fbd.style.background = fbe.classList.contains('offline') ? '#ef4444' : '#22c55e';
    // Badges bottom nav
    const cb = document.getElementById('com-badge');          const mbc = document.getElementById('mbot-com');
    if (cb && mbc) { const v=cb.textContent; const show=cb.style.display!=='none'&&v&&v!=='0'; mbc.textContent=v; mbc.classList.toggle('show',!!show); }
    const ub = document.getElementById('users-pending-badge'); const mbm = document.getElementById('mbot-more');
    if (ub && mbm) { const v=ub.textContent; const show=ub.style.display!=='none'&&v&&v!=='0'; mbm.textContent=v; mbm.classList.toggle('show',!!show); }
    // Badge notif
    const nb = document.getElementById('notif-badge');         const mnb = document.getElementById('sge-mob-notif-badge');
    if (nb && mnb) { mnb.textContent=nb.textContent; mnb.style.display=nb.style.display!=='none'&&nb.textContent!=='0'?'flex':'none'; }
    // Badges sidebar (sincronizar dos nav-btns originais)
    document.querySelectorAll('#sidebar .nav-btn[data-tab]').forEach(btn => {
      const tab = btn.dataset.tab;
      const orig = btn.querySelector('span[id]');
      const mob  = document.getElementById('msbd-' + tab);
      if (orig && mob) { mob.textContent = orig.textContent; mob.classList.toggle('show', orig.style.display !== 'none' && orig.textContent !== '0'); }
    });
    // Tema activo
    const t = document.body.className.match(/t-\w+/)?.[0];
    if (t) sidebar.querySelectorAll('.msid-tdot').forEach(d => d.classList.toggle('active', d.dataset.theme === t));
    // Aba activa
    const ap = document.querySelector('.tab-pane.active');
    if (ap) {
      const id = ap.id.replace('tab-','');
      sidebar.querySelectorAll('.msid-item').forEach(i => i.classList.toggle('active', i.dataset.tab === id));
      botNav.querySelectorAll('.mbot-btn').forEach(b => b.classList.toggle('active', b.dataset.mbot === id));
      const item = sidebar.querySelector(`.msid-item[data-tab="${id}"]`);
      if (item) {
        const icon  = item.querySelector('.msid-icon')?.textContent || '';
        const label = item.querySelector('span:nth-child(2)')?.textContent?.trim() || id;
        const te = document.getElementById('sge-mob-title');
        if (te && te.textContent === '🏫 SGE Escolar') te.textContent = (icon+' '+label).trim();
      }
    }
  };

  setInterval(_sync, 1500); // fallback para alterações que o MutationObserver não capture
  setTimeout(_sync, 800);

  // ── MutationObserver: reagir imediatamente a mudanças de texto/atributos nos badges ──
  // Observa os nós-fonte (sidebar desktop, badges de notificação) e dispara _sync
  // sem polling, eliminando o lag de 1500ms e reduzindo consumo de CPU.
  try {
    const _moTargets = [
      document.getElementById('user-name'),
      document.getElementById('user-role'),
      document.getElementById('fb-status'),
      document.getElementById('fb-status-text'),
      document.getElementById('com-badge'),
      document.getElementById('users-pending-badge'),
      document.getElementById('notif-badge'),
      document.getElementById('sidebar-avatar-img'),
      document.querySelector('#sidebar .nav-btn[data-tab]')?.closest('nav') ||
        document.querySelector('.sidebar-nav') ||
        document.querySelector('#sidebar')
    ].filter(Boolean);

    const _mo = new MutationObserver(() => _sync());
    _moTargets.forEach(el => {
      _mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class','src','style'] });
    });
  } catch(e) {
    // MutationObserver não disponível — o setInterval acima serve de fallback
  }
}

// ── Activar ───────────────────────────────────────────────────────
if (_isMobile) {
  _injectMobileCSS();
  // Aguardar que o sistema esteja pronto (showTab e currentUser disponíveis)
  const _tryInit = () => {
    if (document.getElementById('main-system') || document.getElementById('main')) {
      setTimeout(_initMobileNav, 500);
    } else {
      setTimeout(_tryInit, 200);
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _tryInit);
  } else {
    _tryInit();
  }
}

window.addEventListener('resize', () => {
  if (window.innerWidth <= 768 && !document.getElementById('sge-mobile-css')) {
    _injectMobileCSS();
    setTimeout(_initMobileNav, 500);
  }
});

})();
