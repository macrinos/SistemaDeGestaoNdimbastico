/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — PWA INIT v1.0
 * Inicialização do Service Worker e Push Notifications
 * ══════════════════════════════════════════════════════════════════
 */

(function() {
  'use strict';

  // ── REGISTAR SERVICE WORKER ──────────────────────────────────────────────
  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      console.log('[PWA] Service Worker não suportado neste browser.');
      return false;
    }

    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      console.log('[PWA] ✅ Service Worker registado com sucesso:', registration.scope);

      // Verificar actualizações
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        console.log('[PWA] Nova versão do Service Worker encontrada.');
        
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            console.log('[PWA] Nova versão disponível — a actualizar...');
            showUpdateToast();
          }
        });
      });

      return registration;
    } catch(e) {
      console.error('[PWA] ❌ Erro ao registar Service Worker:', e.message);
      return false;
    }
  }

  // ── NOTIFICAR UTILIZADOR DE ACTUALIZAÇÃO ────────────────────────────────
  function showUpdateToast() {
    const toast = document.createElement('div');
    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 20px;
      right: 20px;
      background: var(--bg2, #1e293b);
      border: 1px solid var(--ac, #4a8cff);
      border-radius: 12px;
      padding: 14px 18px;
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-family: 'Outfit', sans-serif;
      box-shadow: 0 8px 32px rgba(0,0,0,0.3);
      animation: slideUp 0.3s ease;
    `;
    toast.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px;">
        <span style="font-size: 20px;">🔄</span>
        <div>
          <div style="font-weight: 700; font-size: 13px;">Nova versão disponível!</div>
          <div style="font-size: 11px; color: var(--tx2, #94a3b8);">Clique em "Actualizar" para obter as últimas melhorias.</div>
        </div>
      </div>
      <button id="pwa-update-btn" style="
        background: var(--ac, #4a8cff);
        color: white;
        border: none;
        border-radius: 8px;
        padding: 8px 18px;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
      ">Actualizar</button>
    `;
    document.body.appendChild(toast);

    document.getElementById('pwa-update-btn').addEventListener('click', () => {
      toast.remove();
      window.location.reload();
    });

    setTimeout(() => {
      if (document.body.contains(toast)) toast.remove();
    }, 15000);
  }

  // ── INSTALAR PWA ────────────────────────────────────────────────────────
  let deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    showInstallButton();
  });

  function showInstallButton() {
    if (document.getElementById('pwa-install-btn')) return;
    
    const btn = document.createElement('button');
    btn.id = 'pwa-install-btn';
    btn.innerHTML = '📲 Instalar App';
    btn.style.cssText = `
      position: fixed;
      bottom: 80px;
      right: 16px;
      z-index: 9990;
      background: linear-gradient(135deg, var(--ac, #4a8cff), var(--accent2, #6a5aff));
      color: white;
      border: none;
      border-radius: 28px;
      padding: 10px 20px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(0,0,0,0.4);
      display: flex;
      align-items: center;
      gap: 8px;
      font-family: 'Outfit', sans-serif;
      transition: transform 0.2s;
    `;
    btn.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        console.log(`[PWA] Instalação: ${outcome}`);
        deferredPrompt = null;
        btn.remove();
      }
    });
    btn.addEventListener('mouseenter', () => { btn.style.transform = 'scale(1.05)'; });
    btn.addEventListener('mouseleave', () => { btn.style.transform = 'scale(1)'; });
    document.body.appendChild(btn);
  }

  // ── PUSH NOTIFICATIONS ──────────────────────────────────────────────────
  let _pushSubscription = null;

  async function initPushNotifications() {
    if (!('Notification' in window)) {
      console.log('[PWA] Notificações não suportadas');
      return false;
    }

    // Pedir permissão apenas quando o utilizador interagir com o sistema
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      console.log('[PWA] Permissão de notificações negada');
      return false;
    }

    // Subscrever via Service Worker
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'SUBSCRIBE_PUSH' });
    }

    // Aguardar resposta
    return new Promise((resolve) => {
      const handler = (event) => {
        if (event.data && event.data.type === 'PUSH_SUBSCRIPTION_RESULT') {
          navigator.serviceWorker.removeEventListener('message', handler);
          _pushSubscription = event.data.subscription;
          resolve(event.data.success);
        }
      };
      navigator.serviceWorker.addEventListener('message', handler);
      
      setTimeout(() => {
        navigator.serviceWorker.removeEventListener('message', handler);
        resolve(false);
      }, 5000);
    });
  }

  // ── ENVIAR NOTIFICAÇÃO PUSH (para backend) ───────────────────────────────
  async function sendPushNotification(registrationEndpoint, payload) {
    // Esta função deve ser chamada pelo backend
    // Exemplo de uso com fetch para o endpoint de push
    try {
      const response = await fetch('/api/send-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: registrationEndpoint,
          payload: payload
        })
      });
      return response.ok;
    } catch(e) {
      console.error('[PWA] Erro ao enviar notificação:', e);
      return false;
    }
  }

  // ── LISTENERS GLOBAIS ───────────────────────────────────────────────────
  function setupListeners() {
    // Ouvir mensagens do Service Worker
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (!event.data) return;
      
      switch (event.data.type) {
        case 'NOTIFICATION_CLICK':
          console.log('[PWA] Notificação clicada:', event.data.data);
          // Processar navegação baseada no tipo de notificação
          if (event.data.data.tipo === 'comunicado' && event.data.data.id) {
            // Abrir comunicado específico
            if (typeof window.abrirComunicado === 'function') {
              window.abrirComunicado(event.data.data.id);
            }
          } else if (event.data.data.tipo === 'conversa' && event.data.data.id) {
            if (typeof window.abrirConversa === 'function') {
              window.abrirConversa(event.data.data.id);
            }
          }
          break;
          
        case 'CACHE_CLEARED':
          console.log('[PWA] Cache limpo pelo Service Worker');
          break;
          
        case 'VERSION':
          console.log('[PWA] Versão do SW:', event.data.version);
          break;
      }
    });

    // Detectar quando o SW é actualizado
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  // ── INICIALIZAÇÃO ───────────────────────────────────────────────────────
  async function init() {
    // Aguardar DOM carregado
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', async () => {
        const reg = await registerServiceWorker();
        if (reg && 'Notification' in window && Notification.permission === 'default') {
          // Perguntar apenas após login, não no boot
          window.addEventListener('sge-login-ok', () => {
            setTimeout(() => initPushNotifications(), 3000);
          });
        }
        setupListeners();
      });
    } else {
      const reg = await registerServiceWorker();
      if (reg && 'Notification' in window && Notification.permission === 'default') {
        window.addEventListener('sge-login-ok', () => {
          setTimeout(() => initPushNotifications(), 3000);
        });
      }
      setupListeners();
    }
  }

  // Expor funções globalmente
  window.PWA = {
    init: init,
    registerSW: registerServiceWorker,
    initPush: initPushNotifications,
    sendPush: sendPushNotification
  };

  init();

})();