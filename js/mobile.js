// ════════════════════════════════════════════════════════════════
// SGE ESCOLAR — MÓDULO EXTRA: Browser Notifications + PWA + Mobile
// ════════════════════════════════════════════════════════════════
(function() {
'use strict';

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
      // A confirmação de actualização é gerida pelo aviso explícito do index.html.
      // Não activar nem substituir o Service Worker automaticamente no mobile.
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
  const mobileInstallControl = document.getElementById('sge-mob-install-btn');
  if (_isMobile && mobileInstallControl) {
    mobileInstallControl.style.setProperty('display', 'inline-flex', 'important');
    mobileInstallControl.style.setProperty('visibility', 'visible', 'important');
    return;
  }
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
#sge-mob-network-indicator{display:block!important;width:8px!important;height:8px!important;flex:0 0 8px!important;border-radius:50%!important;background:#16a34a!important;box-shadow:0 0 0 3px rgba(22,163,74,.13)!important;}
#sge-mob-network-indicator[data-state="offline"]{background:#ef4444!important;box-shadow:0 0 0 3px rgba(239,68,68,.13)!important;}
#sge-mob-refresh-btn,#sge-mob-install-btn{background:transparent!important;border:none!important;color:var(--tx)!important;font-size:23px!important;cursor:pointer!important;padding:4px 6px!important;line-height:1!important;flex-shrink:0!important;min-width:38px!important;min-height:38px!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;visibility:visible!important;}
#sge-mobile-sync-btn{position:static!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:0 0 auto!important;min-width:48px!important;min-height:36px!important;padding:6px 9px!important;margin:0!important;font:700 12px system-ui,sans-serif!important;}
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
#mobile-bottom-nav{position:fixed!important;bottom:0!important;left:0!important;right:0!important;height:calc(var(--mob-bot) + env(safe-area-inset-bottom,0px))!important;padding:0 4px env(safe-area-inset-bottom,0px)!important;box-sizing:border-box!important;background:var(--bg1)!important;border-top:1px solid var(--br)!important;display:flex!important;align-items:center!important;justify-content:space-around!important;z-index:20000!important;pointer-events:auto!important;box-shadow:0 -4px 20px rgba(0,0,0,.25)!important;}
#mobile-bottom-nav .mob-nav-btn{display:flex!important;flex:1 1 0!important;min-width:0!important;height:100%!important;align-items:center!important;justify-content:center!important;flex-direction:column!important;gap:2px!important;border:0!important;background:transparent!important;color:var(--tx3)!important;font:600 10px 'Outfit',sans-serif!important;cursor:pointer!important;pointer-events:auto!important;touch-action:manipulation!important;}
#mobile-bottom-nav .mob-nav-btn.active{color:var(--ac)!important;}
#mobile-bottom-nav .mob-nav-btn .mob-icon{font-size:22px!important;line-height:1!important;}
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
#tab-termos #ter-lista .card{display:block!important;width:100%!important;overflow:visible!important;}
#tab-termos #ter-lista .card>.flex{display:flex!important;flex-wrap:wrap!important;align-items:stretch!important;gap:8px!important;width:100%!important;}
#tab-termos #ter-lista .btn-ter{display:inline-flex!important;align-items:center!important;justify-content:center!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;max-width:100%!important;min-height:40px!important;white-space:normal!important;overflow-wrap:anywhere!important;}
#notif-panel{width:calc(100vw - 20px)!important;right:-40px!important;}
*{-webkit-tap-highlight-color:transparent;}
button,a{touch-action:manipulation;}
::-webkit-scrollbar{width:3px;height:3px;}
`;
  document.head.appendChild(s);
}

// ── Mobile Nav Init ───────────────────────────────────────────────
let _sgeMobileRefreshInProgress = false;
async function _sgeMobileForceRefresh(button) {
  if (_sgeMobileRefreshInProgress) return;
  _sgeMobileRefreshInProgress = true;
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  const reloadFresh = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('_sge_refresh', String(Date.now()));
    window.location.replace(url.toString());
  };
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        let controllerChanged = false;
        const onControllerChange = () => { controllerChanged = true; reloadFresh(); };
        navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true });
        await registration.update();
        let worker = registration.waiting || registration.installing;
        if (worker && worker.state === 'installing') {
          await Promise.race([
            new Promise(resolve => worker.addEventListener('statechange', () => { if (worker.state !== 'installing') resolve(); })),
            new Promise(resolve => setTimeout(resolve, 10000))
          ]);
          worker = registration.waiting || registration.installing;
        }
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          setTimeout(() => { if (!controllerChanged) reloadFresh(); }, 2500);
          return;
        }
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    }
  } catch (error) {
    console.warn('[SGE-MOBILE] Não foi possível verificar a actualização do Service Worker; será feita uma recarga de rede:', error);
  }
  reloadFresh();
}

// Compara o que existe no servidor com o que ficou guardado neste telemóvel.
// O Sync nunca deve declarar sucesso apenas porque não houve erros: a cache
// local pode estar vazia ou ser de outro ano lectivo.
async function _sgeMobileSyncAudit() {
  const sb = window._SB;
  const client = sb && sb.db && sb.db._supabaseClient;
  if (!client || typeof client.from !== 'function' || typeof window.dbAll !== 'function') {
    return { available: false };
  }
  const localAno = String((window.S && window.S.ano) || '');
  const cfg = await client.from('cfg').select('id,data').eq('id', 'main').limit(1);
  if (cfg.error) throw new Error('não foi possível ler o ano lectivo remoto: ' + cfg.error.message);
  const remoteAno = String(cfg.data && cfg.data[0] && cfg.data[0].data && cfg.data[0].data.v && cfg.data[0].data.v.ano || '');
  const ano = remoteAno || localAno;
  const countRemote = async (table, byYear) => {
    if (table === 'notas') {
      let result;
      if (typeof client.rpc === 'function') {
        result = await client
          .rpc('sge_sync_visible_notes', { p_ano_lectivo: byYear ? (ano || null) : null })
          .select('id', { count: 'exact', head: true });
      } else {
        let request = client.from('notas').select('id', { count: 'exact', head: true });
        if (byYear && ano) request = request.filter('data->>anoLectivo', 'eq', ano);
        result = await request;
      }
      if (result.error && (
        result.error.code === 'PGRST202' ||
        /could not find the function.*sge_sync_visible_notes|sge_sync_visible_notes.*schema cache/i.test(String(result.error.message || ''))
      )) {
        let request = client.from('notas').select('id', { count: 'exact', head: true });
        if (byYear && ano) request = request.filter('data->>anoLectivo', 'eq', ano);
        result = await request;
      }
      if (result.error) throw new Error('não foi possível contar as notas autorizadas no servidor: ' + result.error.message);
      return Number(result.count || 0);
    }
    let request = client.from(table).select('id', { count: 'exact', head: true });
    if (byYear && ano) request = request.filter('data->>anoLectivo', 'eq', ano);
    const { count, error } = await request;
    if (error) throw new Error('não foi possível contar ' + table + ' no servidor: ' + error.message);
    return Number(count || 0);
  };
  const [remoteAlunos, remoteNotas, remoteAlunosTodos, remoteNotasTodas, localAlunosTodos, localNotasTodas] = await Promise.all([
    countRemote('alunos', true), countRemote('notas', true),
    countRemote('alunos', false), countRemote('notas', false),
    window.dbAll('alunos'), window.dbAll('notas')
  ]);
  const inYear = rows => (rows || []).filter(row => row && row.id && (!ano || String(row.anoLectivo || '') === ano)).length;
  const local = { alunos: inYear(localAlunosTodos), notas: inYear(localNotasTodas) };
  return {
    available: true, ano, remoteAno, localAno,
    remoteAlunos, remoteNotas, remoteAlunosTodos, remoteNotasTodas,
    localAlunos: local.alunos, localNotas: local.notas,
    localAlunosTodos: (localAlunosTodos || []).length, localNotasTodas: (localNotasTodas || []).length,
    complete: local.alunos >= remoteAlunos && local.notas >= remoteNotas
  };
}
window._sgeMobileSyncAudit = _sgeMobileSyncAudit;

function _sgeMobileSyncAuditText(a) {
  return 'Ano ' + a.ano + ' — servidor: ' + a.remoteAlunos + ' aluno(s) e ' + a.remoteNotas + ' nota(s); neste telemóvel: ' +
    a.localAlunos + ' aluno(s) e ' + a.localNotas + ' nota(s).';
}

function _initMobileNav() {
  // Recuperar inicializações parciais/duplicadas: nunca deixar a topbar
  // existir sem botão funcional ou sem os elementos da gaveta lateral.
  // A interface pode chegar parcialmente criada por uma versão anterior ou
  // por uma inicialização antes do login. Remover o conjunto antigo e
  // reconstruir sempre a barra, a gaveta e os controlos em conjunto.
  const existingTopbar = document.getElementById('sge-mob-topbar');
  const existingSidebar = document.getElementById('sge-mob-sidebar');
  const existingOverlay = document.getElementById('sge-mob-overlay');
  const existingSyncButton = document.getElementById('sge-mobile-sync-btn');
  if (existingTopbar) existingTopbar.remove();
  if (existingSidebar) existingSidebar.remove();
  if (existingOverlay) existingOverlay.remove();
  if (existingSyncButton) existingSyncButton.remove();

  // ── Top Bar ──
  const topbar = document.createElement('div');
  topbar.id = 'sge-mob-topbar';
  topbar.innerHTML = `
    <button id="sge-mob-menu-btn">☰</button>
    <div id="sge-mob-title">🏫 SGE Escolar</div>
    <span id="sge-mob-network-indicator" data-state="online" role="status" aria-label="Ligação disponível" title="Ligação disponível"></span>
    <button id="sge-mob-install-btn" type="button" aria-label="Instalar SGE como aplicação" title="Instalar SGE">📲</button>
    <button id="sge-mob-refresh-btn" type="button" aria-label="Actualizar aplicação" title="Actualizar aplicação">⟳</button>
  `;
  // A barra fica directamente no body para escapar a contentores com
  // overflow/transform que podem interceptar os toques em dispositivos móveis.
  document.body.appendChild(topbar);
  topbar.style.cssText = 'position:fixed!important;top:0!important;left:0!important;right:0!important;width:100%!important;min-height:56px!important;z-index:20010!important;pointer-events:auto!important;display:flex!important;box-sizing:border-box!important;';
  const legacyInstallButton = document.getElementById('sge-install-btn');
  if (legacyInstallButton) legacyInstallButton.remove();
  const installButton = topbar.querySelector('#sge-mob-install-btn');
  topbar.querySelectorAll('button').forEach(button => {
    button.disabled = false;
    button.removeAttribute('disabled');
    button.style.setProperty('pointer-events', 'auto', 'important');
    button.style.setProperty('position', 'relative', 'important');
    button.style.setProperty('z-index', '20013', 'important');
    button.style.setProperty('touch-action', 'manipulation', 'important');
  });
  const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  if (installButton) {
    if (isInstalled()) installButton.style.display = 'none';
    installButton.addEventListener('click', async () => {
      if (isInstalled()) { installButton.style.display = 'none'; return; }
      if (_pwaInstallEvent && typeof _pwaInstallEvent.prompt === 'function') {
        const promptEvent = _pwaInstallEvent;
        _pwaInstallEvent = null;
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice;
          if (choice && choice.outcome === 'accepted') installButton.style.display = 'none';
        } catch (error) {
          console.warn('[SGE PWA] Não foi possível abrir a instalação:', error);
        }
        return;
      }
      const instructions = 'Para instalar o SGE: abra o menu do navegador (⋮) e escolha “Instalar aplicação” ou “Adicionar à página inicial”.';
      if (typeof window.toast === 'function') window.toast(instructions, 'info', 7000);
      else window.alert(instructions);
    });
  }

  const networkIndicator = topbar.querySelector("#sge-mob-network-indicator");
  const updateNetworkIndicator = () => {
    if (!networkIndicator) return;
    const offline = navigator.onLine === false || !!window.__SGE_OFFLINE_MODE;
    networkIndicator.dataset.state = offline ? "offline" : "online";
    const label = offline ? "Sem ligação — dados guardados neste dispositivo" : "Ligação disponível — sincronização manual";
    networkIndicator.title = label;
    networkIndicator.setAttribute("aria-label", label);
  };
  updateNetworkIndicator();
  window.addEventListener("offline", updateNetworkIndicator);
  window.addEventListener("online", () => setTimeout(updateNetworkIndicator, 1200));

  // ── Overlay ──
  const overlay = document.createElement('div');
  overlay.id = 'sge-mob-overlay';
  overlay.style.cssText = 'position:fixed!important;inset:0!important;z-index:20011!important;pointer-events:none!important;display:none!important;';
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
  sidebar.style.setProperty('z-index', '20012', 'important');
  sidebar.style.setProperty('pointer-events', 'auto', 'important');
  document.body.appendChild(sidebar);

  // Sincronização manual acessível na interface mobile (bidireccional).
  // Usa o mesmo serviço e as mesmas restrições de permissões do desktop.
  if (!document.getElementById('sge-mobile-sync-btn')) {
    const syncBtn = document.createElement('button');
    syncBtn.id = 'sge-mobile-sync-btn';
    syncBtn.type = 'button';
    syncBtn.textContent = '☁️ Sync';
    syncBtn.setAttribute('aria-label', 'Sincronizar dados com a base de dados');
    syncBtn.title = 'Sincronizar dados locais e remotos';
    syncBtn.style.cssText = 'position:static;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;min-width:48px;min-height:36px;padding:6px 9px;margin:0;border:0;border-radius:9px;background:#1769d2;color:#fff;font:700 12px system-ui,sans-serif;box-shadow:0 2px 8px #0003;cursor:pointer;touch-action:manipulation';
    syncBtn.addEventListener('click', async () => {
      const service = window.SGESync;
      if (!service || typeof service.sincronizarTudo !== 'function') {
        if (typeof window.toast === 'function') window.toast('O serviço de sincronização ainda não está disponível.','warning',5000);
        return;
      }
      if (syncBtn.disabled) return;
      syncBtn.disabled = true;
      syncBtn.textContent = '⏳ Sync…';
      try {
        // Primeiro descarregar/reconciliar novidades remotas; depois confirmar envios locais pendentes.
        if (typeof service.sincronizarAgora === 'function') {
          let initial = await service.sincronizarAgora({ manual: true });
          // Uma alteração de permissões pode invalidar a cache durante a primeira
          // passagem. Nesse caso, sincronizacaoInicial sinaliza requiresBootstrap
          // sem concluir a carga; repetir agora sem cursor força a reconstrução.
          if (initial && initial.ok === true && initial.requiresBootstrap) {
            initial = await service.sincronizarAgora({ manual: true, force: true });
          }
          if (!initial || initial.ok !== true || initial.requiresBootstrap) {
            const reason = initial && initial.reason === 'throttled'
              ? 'A verificação remota foi limitada temporariamente. Tente novamente dentro de alguns minutos.'
              : initial && initial.reason === 'offline-or-unavailable'
                ? 'Sem ligação disponível ao Supabase. Os dados locais foram preservados.'
                : initial && initial.reason === 'sync-in-progress'
                  ? 'Já existe uma sincronização em curso.'
                  : initial && initial.reason === 'change-log-backlog'
                    ? 'A recepção foi parcial para proteger o dispositivo. As alterações restantes não foram perdidas; pressione Sync novamente para continuar.'
                    : initial && initial.requiresBootstrap
                    ? 'A reconstrução da cache não terminou. Os envios locais foram preservados; tente novamente.'
                    : 'A reconciliação inicial não foi concluída.';
            throw new Error(reason);
          }
        }
        const result = await service.sincronizarTudo({ silent: true, pendingOnly: true });
        const pending = typeof service.flushPendentes === 'function'
          ? await service.flushPendentes(false) : null;
        const failedFull = Number(result && result.falhas || 0);
        const failedQueue = Number(pending && pending.alteracoes && pending.alteracoes.falhas
          ? pending.alteracoes.falhas.length : 0);
        if (!result || result.offline || result.blocked || result.error || failedFull || failedQueue) {
          const failedCount = failedFull + failedQueue;
          throw new Error(failedCount
            ? failedCount + ' operação(ões) continuam pendentes. Verifique a ligação e as permissões.'
            : 'O envio das alterações locais não foi confirmado. Os dados locais foram preservados.');
        }
        // Auditoria: o servidor tem de coincidir com a cache local. Se faltar
        // algo, repete-se uma vez a reconstrução completa antes de falhar.
        let audit = null;
        try { audit = await _sgeMobileSyncAudit(); }
        catch (auditError) { console.warn('[SGE-MOBILE-SYNC] Auditoria não concluída:', auditError); }
        if (audit && audit.available && !audit.complete && typeof service.sincronizarAgora === 'function') {
          console.warn('[SGE-MOBILE-SYNC] Cache incompleta; a reconstruir.', audit);
          await service.sincronizarAgora({ manual: true, force: true });
          audit = await _sgeMobileSyncAudit();
        }
        if (audit && audit.available && !audit.complete) {
          throw new Error('Os dados não foram todos descarregados. ' + _sgeMobileSyncAuditText(audit));
        }
        // A cache do roster é independente das tabelas escolares e também tem
        // de ser actualizada através do Sync explícito no telemóvel.
        if (window.currentUser && window.currentUser.role === 'admin' && navigator.onLine !== false &&
            !window.__SGE_OFFLINE_MODE && typeof window.sgeCacheTeacherRosterOffline === 'function') {
          try { await window.sgeCacheTeacherRosterOffline(); }
          catch (rosterError) { console.warn('[SGE-MOBILE-SYNC] Roster de professores não actualizado na cache:', rosterError); }
        }
        // Como no computador: invalidar a cache em memória e redesenhar a vista activa.
        try {
          if (typeof window._invalidarCache === 'function') window._invalidarCache();
          const active = document.querySelector('.tab-pane.active');
          const tabId = active ? active.id.replace('tab-', '') : '';
          const reload = { dashboard: 'loadDash', alunos: 'loadAlunos', minipautas: 'loadMP', pautastrim: 'loadPT',
            pautageral: 'loadPG', estatistica: 'loadEst', boletim: 'loadBol', users: 'loadUsers' };
          if (reload[tabId] && typeof window[reload[tabId]] === 'function') await window[reload[tabId]]();
        } catch (reloadError) { console.warn('[SGE-MOBILE-SYNC] Vista não redesenhada:', reloadError); }
        if (typeof window.toast === 'function') {
          window.toast('✅ Sincronização concluída. ' + (audit && audit.available
            ? _sgeMobileSyncAuditText(audit)
            : 'Os dados locais e remotos foram reconciliados.'),'success',9000);
        }
      } catch (error) {
        console.error('[SGE-MOBILE-SYNC]', error);
        if (typeof window.toast === 'function') {
          window.toast('⚠️ Sincronização incompleta: ' + (error && error.message || error),'warning',5000);
        }
      } finally {
        syncBtn.disabled = false;
        syncBtn.textContent = '☁️ Sync';
      }
    });
    topbar.appendChild(syncBtn);
  }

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
      try { localStorage.removeItem(window._sgeProjectStorageKey('sge_adm_session_id')); } catch(e) {}
      try { localStorage.removeItem(window._sgeProjectStorageKey('sge_current_user')); } catch(e) {}
      try { sessionStorage.removeItem(window._sgeProjectStorageKey('sge_current_user')); } catch(e) {}
      var el;
      el = document.getElementById('login-email'); if(el) el.value = '';
      el = document.getElementById('login-password'); if(el) el.value = '';
      el = document.getElementById('login-error'); if(el) el.textContent = '';
      el = document.getElementById('login-screen'); if(el) el.style.display = 'flex';
      el = document.getElementById('main-system'); if(el) el.style.display = 'none';
    });
  }, 200);

  // ── Bottom Nav ──
  const botNav = document.getElementById('mobile-bottom-nav') || document.createElement('nav');
  botNav.id = 'mobile-bottom-nav';
  const botItems = [
    {tab:'dashboard',   icon:'🏠', lbl:'Início'},
    {tab:'alunos',      icon:'👥', lbl:'Alunos'},
    {tab:'minipautas',  icon:'📊', lbl:'Mini-Pautas'},
    {tab:'pautastrim',  icon:'📈', lbl:'Pautas Trimestrais'},
  ];
  botNav.innerHTML = botItems.map(t =>
    `<button class="mob-nav-btn${t.tab==='dashboard'?' active':''}" data-mob-tab="${t.tab}" type="button">
      <span class="mob-icon">${t.icon}</span><span>${t.lbl}</span>${t.badge?`<span class="mob-badge" id="${t.badge}"></span>`:''}
    </button>`).join('');
  if (!botNav.isConnected) document.body.appendChild(botNav);

  // ── Open / Close sidebar ──
  const openNav = () => {
    sidebar.classList.add('open');
    overlay.classList.add('open');
    overlay.style.setProperty('display', 'block', 'important');
    overlay.style.setProperty('pointer-events', 'auto', 'important');
    document.body.style.overflow = 'hidden';
  };
  const closeNav = () => {
    sidebar.classList.remove('open');
    overlay.classList.remove('open');
    overlay.style.setProperty('display', 'none', 'important');
    overlay.style.setProperty('pointer-events', 'none', 'important');
    document.body.style.overflow = '';
  };

  // ── Navegar para aba ──
  // CRÍTICO: chamar showTab por referência a window no momento do clique
  // (não no momento do init, para apanhar sempre a versão mais actual)
  const _goTab = (tab) => {
    closeNav();
    // No mobile, recalcular o âmbito DT imediatamente antes de abrir a aba.
    // Atribuições podem ter sido carregadas/actualizadas depois da criação do menu.
    try {
      if (window.currentUser && window.currentUser.role === 'teacher' &&
          typeof window._sgeRefreshDirectorFilters === 'function') {
        window._sgeRefreshDirectorFilters();
      }
    } catch (error) {
      console.warn('[SGE-MOBILE] Não foi possível actualizar os filtros DT:', error);
    }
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
    botNav.querySelectorAll('.mob-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.mobTab === tab));
  };

  // ── Event Listeners ──
  const menuButton = document.getElementById('sge-mob-menu-btn');
  const closeButton = document.getElementById('sge-mob-close');
  if (menuButton) menuButton.addEventListener('click', openNav);
  if (closeButton) closeButton.addEventListener('click', closeNav);
  overlay.addEventListener('click', closeNav);
  overlay.addEventListener('touchstart', closeNav, { passive: true });

  const refreshButton = document.getElementById('sge-mob-refresh-btn');
  if (refreshButton) refreshButton.addEventListener('click', () => _sgeMobileForceRefresh(refreshButton));

  sidebar.querySelectorAll('.msid-item[data-tab]').forEach(item => {
    item.addEventListener('click', () => _goTab(item.dataset.tab));
  });

  botNav.querySelectorAll('.mob-nav-btn[data-mob-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      _goTab(btn.dataset.mobTab);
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
    const ub = document.getElementById('users-pending-badge');
    // Badges e permissões da sidebar mobile: o menu é clonado antes do login,
    // por isso tem de acompanhar as permissões aplicadas posteriormente.
    document.querySelectorAll('#sidebar .nav-btn[data-tab]').forEach(btn => {
      const tab = btn.dataset.tab;
      const orig = btn.querySelector('span[id]');
      const mob  = sidebar.querySelector('.msid-item[data-tab="' + tab + '"]');
      const badge = document.getElementById('msbd-' + tab);
      if (orig && badge) { badge.textContent = orig.textContent; badge.classList.toggle('show', orig.style.display !== 'none' && orig.textContent !== '0'); }
      if (mob) {
        const hidden = btn.style.display === 'none' || getComputedStyle(btn).display === 'none';
        mob.style.display = hidden ? 'none' : '';
        mob.setAttribute('aria-hidden', hidden ? 'true' : 'false');
      }
    });
    document.querySelectorAll('#sidebar .nav-section').forEach(section => {
      const mobileSection = sidebar.querySelector('.msid-sec[data-section="' + section.dataset.section + '"]');
      if (mobileSection) {
        const hidden = section.style.display === 'none' || getComputedStyle(section).display === 'none';
        mobileSection.style.display = hidden ? 'none' : '';
      }
    });
    // Reaplicar filtros DT depois do login e quando as permissões/atribuições mudam.
    try {
      if (window.currentUser && window.currentUser.role === 'teacher' &&
          typeof window._sgeRefreshDirectorFilters === 'function') {
        window._sgeRefreshDirectorFilters();
      }
    } catch (error) {
      console.warn('[SGE-MOBILE] Não foi possível sincronizar os filtros DT:', error);
    }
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

  // Sincronização inicial da interface mobile; alterações seguintes são
  // propagadas pelo MutationObserver, sem ciclo permanente de CPU.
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
      document.getElementById('users-pending-badge'),
      document.getElementById('notif-badge'),
      document.getElementById('sidebar-avatar-img'),
      document.querySelector('#sidebar .nav-btn[data-tab]')?.closest('nav') ||
        document.querySelector('.sidebar-nav') ||
        document.querySelector('#sidebar')
    ].filter(Boolean);

    let _syncScheduled = false;
    const _mo = new MutationObserver(() => {
      if (_syncScheduled) return;
      _syncScheduled = true;
      requestAnimationFrame(() => {
        _syncScheduled = false;
        _sync();
      });
    });
    _moTargets.forEach(el => {
      _mo.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class','src','style'] });
    });
  } catch(e) {
    // MutationObserver não disponível — o setInterval acima serve de fallback
  }
}


// Recuperar também o controlo de actualização no computador. O atalho
// Ctrl+Shift+R é suportado como alternativa; a acção usa o mesmo fluxo seguro
// de actualização do Service Worker e recarga com URL de revalidação.
function _sgeEnsureDesktopRefreshButton() {
  if (_isMobile) return;
  const right = document.querySelector('#topbar .tb-right');
  if (!right || document.getElementById('sge-desktop-refresh-btn')) return;
  const button = document.createElement('button');
  button.id = 'sge-desktop-refresh-btn';
  button.type = 'button';
  button.textContent = '⟳ Actualizar';
  button.title = 'Actualizar aplicação (Ctrl+Shift+R)';
  button.setAttribute('aria-label', 'Actualizar aplicação (Ctrl+Shift+R)');
  button.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin:0 8px;padding:7px 10px;border:1px solid var(--br2);border-radius:8px;background:var(--bg2);color:var(--tx);font:600 12px inherit;cursor:pointer;white-space:nowrap';
  button.addEventListener('click', () => _sgeMobileForceRefresh(button));
  right.prepend(button);
}
function _sgeBindHardRefreshShortcut() {
  if (window.__sgeHardRefreshShortcutBound) return;
  window.__sgeHardRefreshShortcutBound = true;
  window.addEventListener('keydown', event => {
    if (event.ctrlKey && event.shiftKey && String(event.key).toLowerCase() === 'r') {
      event.preventDefault();
      _sgeMobileForceRefresh(document.getElementById(_isMobile ? 'sge-mob-refresh-btn' : 'sge-desktop-refresh-btn'));
    }
  });
}

// ── Activar ───────────────────────────────────────────────────────
_sgeBindHardRefreshShortcut();
if (!_isMobile) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _sgeEnsureDesktopRefreshButton, { once: true });
  else _sgeEnsureDesktopRefreshButton();
}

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
