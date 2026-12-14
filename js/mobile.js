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
  || (window.innerWidth <= 768)
  || (window.innerWidth <= 1024 && window.matchMedia && window.matchMedia('(orientation: landscape) and (pointer: coarse)').matches);

// ── PWA já registado acima via _registerSW() ──────────────────────

// ── Mobile CSS ────────────────────────────────────────────────────
function _injectMobileCSS() {
  // O CSS móvel foi migrado para css/mobile.css; mantém-se o ID como contrato.
  if (document.getElementById('sge-mobile-css')) return;
  const link = document.createElement('link');
  link.id = 'sge-mobile-css';
  link.rel = 'stylesheet';
  link.href = 'css/mobile.css';
  link.media = '(max-width:768px), (max-width:1024px) and (orientation:landscape) and (pointer:coarse)';
  document.head.appendChild(link);
}


function _sgeMobileSetHeading(tab) {
 const title=document.getElementById('sge-mob-title'),subtitle=document.getElementById('sge-mob-subtitle');if(!title||!subtitle)return;
 const source=tab?document.querySelector('#sidebar .nav-btn[data-tab="'+String(tab).replace(/["\\]/g,'')+'"]'):null;let label='SGE Escolar';
 if(source){const clone=source.cloneNode(true);clone.querySelectorAll('.nav-icon,span[id]').forEach(x=>x.remove());label=clone.textContent.trim()||tab;}title.textContent=label;
 const year=document.getElementById('s-year')?.textContent.trim(),ids={alunos:['al-cls','al-trm'],minipautas:['mp-cls','mp-trm','mp-dis','mp-tri'],pautastrim:['pt-cls','pt-trm','pt-tri'],pautageral:['pg-cls','pg-trm'],conselho:['cn-cls','cn-trm'],termos:['ter-cls','ter-trm']};
 const selected=(ids[tab]||[]).map(id=>{const el=document.getElementById(id);if(!el)return '';const op=el.options&&el.selectedIndex>=0?el.options[el.selectedIndex]:null;return op?op.textContent.trim():String(el.value||'').trim();}).filter(x=>x&&!/^seleccion|^selecion/i.test(x));
 subtitle.textContent=[year?'Ano lectivo '+year:'',selected.join(' · ')].filter(Boolean).join('  •  ')||'Sistema de Gestão Escolar';
}
function _sgeMobileTabIsAllowed(tab) {
 const original=document.querySelector('#sidebar .nav-btn[data-tab="'+String(tab).replace(/["\\]/g,'')+'"]');if(!original||original.disabled||original.classList.contains('disabled'))return false;
 let node=original;while(node&&node.id!=='sidebar'){if(node.hidden||node.style.display==='none'||node.classList.contains('hidden')||node.classList.contains('d-none'))return false;node=node.parentElement;}
 return !(window.getComputedStyle&&window.getComputedStyle(original).display==='none');
}
window.sgeMobileRefreshPermissions=function(){
 const side=document.getElementById('sge-mob-sidebar'),bottom=document.getElementById('sge-mob-botnav');
 if(side){side.querySelectorAll('.msid-item[data-tab]').forEach(x=>{const ok=_sgeMobileTabIsAllowed(x.dataset.tab);x.hidden=!ok;x.style.display=ok?'':'none';});
 side.querySelectorAll('.msid-group').forEach(g=>{const ok=Array.from(g.querySelectorAll('.msid-item[data-tab]')).some(x=>!x.hidden);g.hidden=!ok;g.style.display=ok?'':'none';});}
 if(bottom)bottom.querySelectorAll('.mbot-btn[data-mbot]').forEach(x=>{const tab=x.dataset.mbot,ok=tab==='__menu__'||_sgeMobileTabIsAllowed(tab);x.hidden=!ok;x.style.display=ok?'':'none';});
};

// ── Mobile Nav Init ───────────────────────────────────────────────
function _initMobileNav() {
  if (document.getElementById('sge-mob-topbar')) return;

  // ── Top Bar ──
  const topbar = document.createElement('div');
  topbar.id = 'sge-mob-topbar';
  topbar.innerHTML = `
    <button id="sge-mob-menu-btn" type="button" aria-label="Abrir menu">☰</button>
    <div class="sge-mob-heading"><div id="sge-mob-title">SGE Escolar</div><div id="sge-mob-subtitle">A carregar o ano lectivo…</div></div>
    <div class="sge-mob-actions">
      <button id="sge-mob-search-btn" type="button" aria-label="Pesquisar">⌕</button>
      <button id="sge-mob-notif-btn" type="button" aria-label="Notificações">🔔<span id="sge-mob-notif-badge" style="display:none">0</span></button>
      <button id="sge-mob-more-btn" type="button" aria-label="Mais opções">⋮</button>
    </div>
  `;
  const mainSystem = document.getElementById('main-system');
  if (mainSystem) mainSystem.classList.add('mob-ready');
  const mainEl = document.getElementById('main') || mainSystem;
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
  navSections.forEach((sec, sectionIndex) => {
    const hd=sec.querySelector('.nav-section-hd > span'), items=[];
    sec.querySelectorAll('.nav-btn[data-tab]').forEach(btn=>{
      const icon=btn.querySelector('.nav-icon')?.textContent||'•',tab=btn.dataset.tab,clone=btn.cloneNode(true);
      clone.querySelectorAll('.nav-icon,span[id]').forEach(x=>x.remove());
      const label=clone.textContent.trim()||tab,hasBadge=!!btn.querySelector('span[id]');
      items.push(`<div class="msid-item" data-tab="${tab}"><span class="msid-icon">${icon}</span><span class="msid-label">${label}</span>${hasBadge?`<span class="msid-badge" id="msbd-${tab}"></span>`:''}</div>`);
    });
    if(hd)navHTML+=`<details class="msid-group" ${sectionIndex===0?'open':''}><summary class="msid-sec">${hd.textContent}</summary><div class="msid-group-items">${items.join('')}</div></details>`;
    else navHTML+=items.join('');
  });

  const uName = document.getElementById('user-name')?.textContent || 'Utilizador';
  const uRole = document.getElementById('user-role')?.textContent || '';

  sidebar.innerHTML = `
    <div class="msid-header">
      <div class="msid-avatar"><span id="msid-avi-emo">👤</span><img id="msid-avi-img" style="display:none;width:100%;height:100%;object-fit:cover" alt=""></div>
      <div><div class="msid-profile-copy"><div class="msid-name" id="msid-uname">${uName}</div><div class="msid-role" id="msid-urole">${uRole}</div><div class="msid-year" id="msid-year"></div></div></div>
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
    <div class="msid-fb" role="status" aria-live="polite"><div class="msid-fb-dot" id="msid-fb-dot"></div><span id="msid-fb-txt">A verificar ligação · Supabase</span></div>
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
    // O Menu Principal deve começar sempre no topo, independentemente do
    // scroll que o browser tenha restaurado antes/depois da troca de orientação.
    if (tab === 'dashboard') {
      const resetDashboardScroll = () => {
        const content = document.getElementById('content');
        const dashboard = document.getElementById('tab-dashboard');
        if (content) content.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        if (dashboard) dashboard.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
        window.scrollTo(0, 0);
      };
      resetDashboardScroll();
      requestAnimationFrame(() => requestAnimationFrame(resetDashboardScroll));
      [120, 350].forEach(ms => setTimeout(resetDashboardScroll, ms));
    }
    // Actualizar título e active states
    const item = sidebar.querySelector(`.msid-item[data-tab="${tab}"]`);
    const icon  = item?.querySelector('.msid-icon')?.textContent || '';
    const label = item?.querySelector('span:nth-child(2)')?.textContent?.trim() || tab;
    _sgeMobileSetHeading(tab);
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
  document.getElementById('sge-mob-search-btn').addEventListener('click', () => {
    const search = document.getElementById('btn-global-search');
    if (search) search.click(); else { const field=document.getElementById('sge-global-search'); if(field)field.focus(); }
  });
  document.getElementById('sge-mob-more-btn').addEventListener('click', openNav);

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
    // Estado real do Supabase.
    const status=document.getElementById('sb-status'),statusText=document.getElementById('sb-status-text'),dot=document.getElementById('msid-fb-dot'),statusLabel=document.getElementById('msid-fb-txt');
    if(status&&dot&&statusLabel){let state='offline';if(status.classList.contains('syncing'))state='syncing';else if(status.classList.contains('online'))state='online';
      dot.style.background=state==='online'?'var(--ok)':state==='syncing'?'var(--info)':'var(--danger)';
      statusLabel.textContent=state==='online'?'Online · Supabase':state==='syncing'?'A sincronizar · Supabase':'Offline · Supabase';
      if(statusText)statusLabel.title=statusText.textContent.trim();}
    const ys=document.getElementById('s-year'),yt=document.getElementById('msid-year');if(ys&&yt)yt.textContent='Ano lectivo '+ys.textContent.trim();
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
      _sgeMobileSetHeading(id);
    }
  };

  // .tab-pane.active não é observado no menu lateral; fallback leve de 5 s.
  window._sgeMobileSync=_sync;
  setInterval(_sync,5000);
  document.addEventListener('visibilitychange',_sync);
  window.addEventListener('online',_sync);
  window.addEventListener('offline',_sync);
  setTimeout(_sync,800);

  // ── MutationObserver: reagir imediatamente a mudanças de texto/atributos nos badges ──
  // Observa os nós-fonte (sidebar desktop, badges de notificação) e dispara _sync
  // sem polling, eliminando o lag de 1500ms e reduzindo consumo de CPU.
  try {
    const _moTargets = [
      document.getElementById('user-name'),
      document.getElementById('user-role'),
      document.getElementById('sb-status'),
      document.getElementById('sb-status-text'),
      document.getElementById('com-badge'),
      document.getElementById('users-pending-badge'),
      document.getElementById('notif-badge'),
      document.getElementById('sidebar-avatar-img'),
      document.querySelector('#sidebar .nav-btn[data-tab]')?.closest('nav') ||
        document.querySelector('.sidebar-nav') ||
        document.querySelector('#sidebar')
    ].filter(Boolean);

    const _mo = new MutationObserver(() => _sync());
    window._sgeMobileDisconnectObserver = () => _mo.disconnect();
    _moTargets.forEach(el => {
      _mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class','src','style'] });
    });
  } catch(e) {
    // MutationObserver não disponível — o setInterval acima serve de fallback
  }
  if(typeof window.sgeMobileRefreshPermissions==='function')window.sgeMobileRefreshPermissions();
  const initialPane=document.querySelector('.tab-pane.active');if(initialPane)_sgeMobileSetHeading(initialPane.id.replace('tab-',''));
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

// Recalcular o layout após rotação e alterações da área visível (barras do browser).
// O painel principal é o único cuja posição é reposta; nas restantes abas preserva-se o scroll.
let _sgeViewportFrame = 0;
function _sgeSyncMobileViewport() {
  if (_sgeViewportFrame) cancelAnimationFrame(_sgeViewportFrame);
  _sgeViewportFrame = requestAnimationFrame(() => {
    _sgeViewportFrame = 0;
    const mobileNow = window.innerWidth <= 768 ||
      (window.innerWidth <= 1024 && window.matchMedia &&
       window.matchMedia('(orientation: landscape) and (pointer: coarse)').matches);
    if (!mobileNow) return;
    if (!document.getElementById('sge-mobile-css')) _injectMobileCSS();
    const mainSystem = document.getElementById('main-system');
    if (mainSystem) mainSystem.classList.add('mob-ready');
    if (!document.getElementById('sge-mob-topbar')) _initMobileNav();

    // Esperar pela aplicação das novas dimensões antes de corrigir o scroll.
    requestAnimationFrame(() => {
      const content = document.getElementById('content');
      const dashboard = document.getElementById('tab-dashboard');
      if (dashboard && dashboard.classList.contains('active')) {
        if (content) content.scrollTop = 0;
        dashboard.scrollTop = 0;
        if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
        window.scrollTo(0, 0);
      }
    });
  });
}
window.addEventListener('resize', _sgeSyncMobileViewport, { passive: true });
window.addEventListener('orientationchange', _sgeSyncMobileViewport, { passive: true });
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', _sgeSyncMobileViewport, { passive: true });
}

})();
