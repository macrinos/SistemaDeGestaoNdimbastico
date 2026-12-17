/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — SERVICE WORKER v3.0 (Push Notifications)
 * Estratégia: Cache-first para assets estáticos,
 *             Network-first para dados dinâmicos.
 * Suporte a notificações push multi-escola.
 * ══════════════════════════════════════════════════════════════════
 */

const SW_VERSION = 'sge-v6.3-student-personal-data-angola-dpa-syncfix-20261213-redesign1-topbar2-eval5-history-import-ui-comunicados-batch-review-pautafinal-fastcopy-comunicados-badge-fix-history-resume-schoolname-auto-match-chat-read-history-commit-permission-20261214-mobile6-visualrollback1-layoutrestore2-prepr55-visualrestore-prepr55-visualrestore2-docx-cachefix1-clean-xlsm-models1-reset-generation-guard2-statistics-school-aproveitamento7-termos-unificados-20261216-2-termos-colunas28-linhas55-assinaturas-data-20261217-disciplinas-nomes-completos-20261217-termo-numero-ordem-meta-colunas-20261217-mfd-arredondado-20261217-offline-sync-recovery1-operational-xlsm-parser3-operational-mfd10-import-all-sticky1-filepicker2-retroactive-history-sessions1-roster-reconcile-20261217-10-roster-reconcile-20261217-3';
const CACHE_STATIC = SW_VERSION + '-static';
const CACHE_PAGES = SW_VERSION + '-pages';
const CACHE_API = SW_VERSION + '-api';

// Assets para pré-cachear no install
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/js/supabase-init.js',
  '/js/sge-sync.js',
  '/js/academic-history.js?v=20261217-roster-reconcile4',
  '/js/academic-history-xlsm.js',
  '/js/academic-operational-xlsm.js?v=20261217-parser5-roster3',
  '/js/academic-operational-import.js?v=20261217-import11-roster6',
  '/js/academic-operational-import-ui.js?v=20261217-ui9-roster6',
  '/js/academic-history-matching.js?v=20261217-operational-identity2',
  '/js/certificados.js?v=20261217-operational-mfd1',
  '/js/angola-locations.js',
  '/js/app.js?v=20261217-roster-reconcile4',
  '/js/certificados-docx.js?v=20261214-language-reviewfix2',
  '/js/pauta-xlsm-engine.js?v=20261217-operational-mfd1',
  '/docs/modelos-exame/MODELOS%20DE%20CERTIFICADOS%20-%209%C2%AA%20Classe%20-%20SEM%20EMPREEND..docx',
  '/docs/modelos-exame/MODELOS%20DE%20CERTIFICADOS%20-%20EJA%20-%20C%C3%B3pia.docx',
  '/js/documents-models.js',
  '/js/print-templates-78.js',
  '/js/statistics-school-report.js',
  '/js/statistics-model-78.js',
  '/js/sge-migration-patch.js',
  '/js/melhorias.js',
  '/js/sge-topbar.js',
  '/js/mobile.js',
  '/js/utils.js',
  '/js/sge-comunicados.js',
  '/js/sge-app-patch.js',
  '/js/sge-import-modelo.js?v=20261217-import-all-sticky1',
  '/js/sge-perf2.js',
  '/js/sge-auth.js',
  // Bibliotecas externas essenciais: ficam disponíveis no cache para arranque offline.
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js',
  '/manifest.json',
  '/favicon.svg',
  '/icons/icon-72.png',
  '/icons/icon-96.png',
  '/icons/icon-128.png',
  '/icons/icon-144.png',
  '/icons/icon-152.png',
  '/icons/icon-192.png',
  '/icons/icon-384.png',
  '/icons/icon-512.png'
];

// Domínios que NUNCA devem ser interceptados (sempre rede)
const BYPASS_DOMAINS = [
  'supabase.co',
  'supabase.in',
  'netlify.com',
  'netlify.app',
  'github.io'
];

// Rotas de API que devem ser network-first
const API_PATTERNS = [
  /\/rest\/v1\//,
  /\/functions\//,
  /\/api\//,
  /\/auth\//
];

function _shouldBypass(url) {
  try {
    const hostname = new URL(url).hostname;
    return BYPASS_DOMAINS.some(function(d) { return hostname.endsWith(d); });
  } catch(e) { return false; }
}

function _isApiRequest(url) {
  return API_PATTERNS.some(function(pattern) { return pattern.test(url); });
}

// ── INSTALL ───────────────────────────────────────────────────────────────
self.addEventListener('install', function(event) {
  console.log('[SGE-SW] Install — versão:', SW_VERSION);
  event.waitUntil(
    caches.open(CACHE_STATIC).then(function(cache) {
      console.log('[SGE-SW] A pré-cachear assets estáticos...');
      return Promise.allSettled(
        PRECACHE_ASSETS.map(function(url) {
          return cache.add(url).catch(function(e) {
            console.warn('[SGE-SW] Não foi possível pré-cachear:', url, e.message);
          });
        })
      );
    }).then(function() {
      console.log('[SGE-SW] Pre-cache concluído.');
      return self.skipWaiting();
    })
  );
});

// ── ACTIVATE ─────────────────────────────────────────────────────────────
self.addEventListener('activate', function(event) {
  console.log('[SGE-SW] Activate — versão:', SW_VERSION);
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.filter(function(key) {
          // Apagar caches de versões antigas
          return key.startsWith('sge-') && key !== CACHE_STATIC && key !== CACHE_PAGES && key !== CACHE_API;
        }).map(function(key) {
          console.log('[SGE-SW] A apagar cache antiga:', key);
          return caches.delete(key);
        })
      );
    }).then(function() {
      // Reivindicar clientes imediatamente
      return self.clients.claim();
    })
  );
});

// ── FETCH ─────────────────────────────────────────────────────────────────
self.addEventListener('fetch', function(event) {
  const req = event.request;
  const url = req.url;

  // Ignorar pedidos não-GET
  if (req.method !== 'GET') return;
  
  // Ignorar domínios de terceiros e extensões
  if (_shouldBypass(url)) return;
  if (url.startsWith('chrome-extension://')) return;
  if (url.startsWith('blob:')) return;
  if (url.startsWith('data:')) return;

  // Os modelos XLSM limpos são obtidos sempre da rede e nunca entram em cache.
  if (new URL(url).pathname.startsWith('/modelos/')) return;

  // Navegação (HTML) → Network-first com fallback para cache
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function(resp) {
        if (resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_PAGES).then(function(c) { c.put(req, clone); });
        }
        return resp;
      }).catch(function() {
        return caches.match('/index.html').then(function(cached) {
          return cached || caches.match('/');
        });
      })
    );
    return;
  }

  // Requisições de API → Network-first com cache curto
  if (_isApiRequest(url)) {
    event.respondWith(
      fetch(req).then(function(resp) {
        if (resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_API).then(function(c) { c.put(req, clone); });
        }
        return resp;
      }).catch(function() {
        return caches.match(req);
      })
    );
    return;
  }

  // Assets estáticos (JS, CSS, fontes, imagens) → Cache-first
  const isStatic = /\.(js|css|woff2?|ttf|otf|eot|png|jpg|jpeg|webp|gif|svg|ico|docx)(\?.*)?$/.test(url);
  if (isStatic) {
    event.respondWith(
      caches.match(req).then(function(cached) {
        if (cached) return cached;
        return fetch(req).then(function(resp) {
          if (resp.ok) {
            const clone = resp.clone();
            caches.open(CACHE_STATIC).then(function(c) { c.put(req, clone); });
          }
          return resp;
        }).catch(function() {
          // Offline e não cacheado — retornar 503 silencioso
          return new Response('', { status: 503, statusText: 'Offline' });
        });
      })
    );
    return;
  }

  // Resto → passa directo para a rede
});

// ════════════════════════════════════════════════════════════════════════
// PUSH NOTIFICATIONS
// ════════════════════════════════════════════════════════════════════════

let _currentSubscription = null;

// ── SUBSCRIÇÃO DO UTILIZADOR ─────────────────────────────────────────────
self.addEventListener('pushsubscriptionchange', function(event) {
  console.log('[SGE-SW] Subscription change detected');
  event.waitUntil(
    Promise.resolve().then(function() {
      // Notificar o cliente para re-subcrever
      return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    }).then(function(clients) {
      clients.forEach(function(client) {
        client.postMessage({
          type: 'PUSH_SUBSCRIPTION_CHANGE',
          timestamp: Date.now()
        });
      });
    })
  );
});

// ── RECEBER NOTIFICAÇÃO PUSH ─────────────────────────────────────────────
self.addEventListener('push', function(event) {
  console.log('[SGE-SW] Push received:', event);

  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch(e) {
      data = { title: 'SGE Escolar', body: event.data.text() };
    }
  }

  const title = data.title || 'SGE Escolar';
  const options = {
    body: data.body || 'Nova notificação do sistema escolar.',
    icon: data.icon || '/icons/icon-192.png',
    badge: data.badge || '/icons/icon-96.png',
    tag: data.tag || 'sge-notification',
    renotify: true,
    requireInteraction: data.requireInteraction || false,
    silent: data.silent || false,
    vibrate: data.vibrate || [200, 100, 200],
    data: {
      url: data.url || '/',
      id: data.id || Date.now(),
      timestamp: Date.now(),
      escolaId: data.escolaId || null,
      tipo: data.tipo || 'geral'
    },
    actions: data.actions || [
      { action: 'open', title: 'Abrir' },
      { action: 'dismiss', title: 'Ignorar' }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// ── CLIQUE NA NOTIFICAÇÃO ───────────────────────────────────────────────
self.addEventListener('notificationclick', function(event) {
  console.log('[SGE-SW] Notification click:', event);

  const notification = event.notification;
  const action = event.action;
  const data = notification.data || {};

  notification.close();

  if (action === 'dismiss') {
    return;
  }

  // Abrir ou focar a janela do SGE
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      const targetUrl = data.url || '/';
      
      // Tentar focar uma janela existente
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if (client.url === targetUrl && 'focus' in client) {
          return client.focus().then(function() {
            // Enviar mensagem para a janela focada
            client.postMessage({
              type: 'NOTIFICATION_CLICK',
              data: data,
              timestamp: Date.now()
            });
          });
        }
      }
      
      // Abrir nova janela se nenhuma existir
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl).then(function(client) {
          if (client) {
            client.postMessage({
              type: 'NOTIFICATION_CLICK',
              data: data,
              timestamp: Date.now()
            });
          }
        });
      }
    })
  );
});

// ── NOTIFICAÇÃO FECHADA ──────────────────────────────────────────────────
self.addEventListener('notificationclose', function(event) {
  console.log('[SGE-SW] Notification closed:', event.notification.tag);
  // Opcional: registar que o utilizador fechou a notificação
});

// ════════════════════════════════════════════════════════════════════════
// MENSAGENS DO CLIENTE
// ════════════════════════════════════════════════════════════════════════

self.addEventListener('message', function(event) {
  if (!event.data) return;

  const data = event.data;

  switch (data.type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    case 'CLEAR_CACHE':
      event.waitUntil(
        caches.keys().then(function(keys) {
          return Promise.all(keys.map(function(k) { return caches.delete(k); }));
        }).then(function() {
          if (event.source) {
            event.source.postMessage({ type: 'CACHE_CLEARED', version: SW_VERSION });
          }
        })
      );
      break;

    case 'GET_VERSION':
      if (event.source) {
        event.source.postMessage({ type: 'VERSION', version: SW_VERSION });
      }
      break;

    case 'SUBSCRIBE_PUSH':
      event.waitUntil(
        subscribeToPush().then(function(subscription) {
          if (event.source) {
            event.source.postMessage({
              type: 'PUSH_SUBSCRIPTION_RESULT',
              success: !!subscription,
              subscription: subscription ? subscription.endpoint : null
            });
          }
        })
      );
      break;

    case 'UNSUBSCRIBE_PUSH':
      event.waitUntil(
        unsubscribeFromPush().then(function(success) {
          if (event.source) {
            event.source.postMessage({
              type: 'PUSH_UNSUBSCRIBE_RESULT',
              success: success
            });
          }
        })
      );
      break;
  }
});

// ════════════════════════════════════════════════════════════════════════
// FUNÇÕES AUXILIARES DE PUSH
// ════════════════════════════════════════════════════════════════════════

async function subscribeToPush() {
  try {
    // Verificar se já existe subscrição
    let subscription = await self.registration.pushManager.getSubscription();
    
    if (!subscription) {
      // Chave pública VAPID configurada no servidor de notificações
      // IMPORTANTE: Substituir pela sua chave VAPID real
      const applicationServerKey = urlBase64ToUint8Array(
        'YOUR_VAPID_PUBLIC_KEY_HERE' // Será substituído pela chave real
      );
      
      subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey
      });
    }
    
    _currentSubscription = subscription;
    return subscription;
  } catch(e) {
    console.error('[SGE-SW] Erro ao subscrever push:', e);
    return null;
  }
}

async function unsubscribeFromPush() {
  try {
    const subscription = await self.registration.pushManager.getSubscription();
    if (subscription) {
      await subscription.unsubscribe();
      _currentSubscription = null;
      return true;
    }
    return false;
  } catch(e) {
    console.error('[SGE-SW] Erro ao cancelar subscrição push:', e);
    return false;
  }
}

// Utilitário: converter base64 para Uint8Array (requerido para VAPID)
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}