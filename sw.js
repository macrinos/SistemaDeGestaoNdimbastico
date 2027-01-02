/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — SERVICE WORKER v3.0 (Push Notifications)
 * Estratégia: Cache-first para assets estáticos,
 *             Network-first para dados dinâmicos.
 * Suporte a notificações push multi-escola.
 * ══════════════════════════════════════════════════════════════════
 */

const SW_VERSION = 'sge-vip-log-control-auto-20261225-log-ingest-20261224-multi-project-db-manager-v1-integral-backup-restore-20261225-v8-log-ingest-reduction-20261226-v1-resume-pending-restore-20261226-v1-brand-icon-20261227-v1-png-icons-20261227-v1-desktop-ico-v1-global-db-switch-20261227-v1-notes-rpc-v1-20261227-access-watch-20261227-v1-access-quarantine-20261227-v1-teacher-note-cache-rebootstrap-v3-20261227-offline-cache-migration-v1-20261228-offline-boot-fallback-v1-20261228-offline-login-unverified-global-v1-20261228-indexeddb-name-api-v1-20261228-minipauta-assignment-refresh-v1-20261228-minipauta-shell-cache-refresh-v2-20261228-multibug-admin-stats-milca-v1-20261228-financial-map-export-safety-v1-20261228-eja-quarterly-no-physical-education-v2-statistics-xlsm-template-v1-20261228-control-plane-milca-20261228-v1-vip-target-session-refresh-v1-20261229-teacher-schedule-module-refresh-v1-financial-map-fuzzy-cache-v1-20261229-financial-map-local-only-v1-20261229-statistics-xlsm-original-package-v1-20261229-statistics-model-78.js-v2-official-xlsm-export-20261229-statistics-pauta-source-v1-20261229-estfix5-director-identity-teacher-id-v2-20261231-pauta-xlsm-refresh-20270101-first-login-recovery-v2-20270102-teacher-first-access-recovery-v2-20270102-teacher-freeze-fix-20270102-mobile-controls-recovery-v2-mobile-controls-recovery-v3-20270102-mobile-controls-touch-layer-v4-20270102-teacher-tab-access-mobile-nav-v1-20270102-terms-student-picker-v1-20270102';
const CACHE_STATIC = SW_VERSION + '-static';
const CACHE_PAGES = SW_VERSION + '-pages';
const CACHE_API = SW_VERSION + '-api';

// Assets para pré-cachear no install
const PRECACHE_ASSETS = [
  // Shell mínimo: instalar/actualizar o SW não deve descarregar módulos pesados,
  // bibliotecas de exportação nem modelos documentais para o telemóvel.
  // Os restantes recursos entram em CACHE_STATIC quando a aplicação os solicita.
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/icons/sge-icon.ico?v=sge-desktop-icon-20261227-v1',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-192x192-maskable.png',
  '/icons/icon-512x512-maskable.png'
];

// Domínios que NUNCA devem ser interceptados (sempre rede)
const BYPASS_DOMAINS = [
  'supabase.co',
  'supabase.in',
  'netlify.com',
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
    // Comparação por limite de domínio: evita falsos positivos como
    // "evil-supabase.co". O domínio netlify.app não é excluído:
    // é a origem da aplicação e tem de passar pelo cache offline.
    return BYPASS_DOMAINS.some(function(d) {
      return hostname === d || hostname.endsWith('.' + d);
    });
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
      // Na primeira instalação assumir o controlo; actualizações ficam em espera
      // até o utilizador confirmar explicitamente no aviso da aplicação.
      // Correcção urgente do bloqueio dos professores: um separador bloqueado não
      // consegue confirmar o aviso de actualização, por isso activar de imediato.
      // Repor a activação por confirmação numa versão futura.
      return self.skipWaiting();
    })
  );
});

// Activar uma actualização apenas após confirmação explícita do utilizador.
self.addEventListener('message', function(event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Copiar os recursos Offline antes de remover caches de versões anteriores.
// Uma actualização do SW não pode apagar módulos que o dispositivo já descarregou.
async function _migrateOfflineCache(sourceName, targetName) {
  const source = await caches.open(sourceName);
  const target = await caches.open(targetName);
  const requests = await source.keys();
  await Promise.all(requests.map(async function(request) {
    if (await target.match(request)) return;
    const response = await source.match(request);
    if (response) {
      await target.put(request, typeof response.clone === 'function' ? response.clone() : response);
    }
  }));
}

// ── ACTIVATE ─────────────────────────────────────────────────────────────
self.addEventListener('activate', function(event) {
  console.log('[SGE-SW] Activate — versão:', SW_VERSION);
  event.waitUntil(
    caches.keys().then(function(keys) {
      const previousStatic = keys.filter(function(key) {
        return key.startsWith('sge-') && key.endsWith('-static') && key !== CACHE_STATIC;
      });
      const previousPages = keys.filter(function(key) {
        return key.startsWith('sge-') && key.endsWith('-pages') && key !== CACHE_PAGES;
      });

      // Migrar sequencialmente da cache mais recente para a mais antiga.
      // Se o mesmo URL existir em várias versões, prevalece o recurso mais recente.
      const migrateNewestFirst = async function(names, targetName) {
        for (let i = names.length - 1; i >= 0; i--) {
          await _migrateOfflineCache(names[i], targetName);
        }
      };

      // Só apagar caches antigas depois de copiar com sucesso os recursos estáticos
      // e as páginas. Se a migração falhar, as caches anteriores ficam intactas.
      return Promise.all([
        migrateNewestFirst(previousStatic, CACHE_STATIC),
        migrateNewestFirst(previousPages, CACHE_PAGES)
      ]).then(async function() {
        // O HTML antigo migrado para CACHE_PAGES não pode sobrepor o shell
        // pré-cacheado pela instalação desta versão. Remover apenas as entradas
        // de navegação raiz; os restantes recursos offline permanecem intactos.
        const currentPages = await caches.open(CACHE_PAGES);
        const cachedRequests = await currentPages.keys();
        await Promise.all(cachedRequests.filter(function(request) {
          const path = new URL(request.url).pathname;
          return path === '/' || path === '/index.html';
        }).map(function(request) {
          return currentPages.delete(request);
        }));
        return Promise.all(
          keys.filter(function(key) {
            return key.startsWith('sge-') &&
              key !== CACHE_STATIC && key !== CACHE_PAGES && key !== CACHE_API;
          }).map(function(key) {
            console.log('[SGE-SW] A apagar cache antiga após migração:', key);
            return caches.delete(key);
          })
        );
      });
    }).then(function() {
      // Reivindicar clientes imediatamente
      return self.clients.claim();
    })
  );
});

// Preferir a página guardada da versão anterior: o HTML e os scripts
// têm de permanecer alinhados para que a aplicação continue Offline após update.
async function _matchOfflinePage(request) {
  const pages = await caches.open(CACHE_PAGES);
  const cachedPage = await pages.match(request, { ignoreSearch: true });
  if (cachedPage) return cachedPage;
  const staticCache = await caches.open(CACHE_STATIC);
  return staticCache.match(request, { ignoreSearch: true });
}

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

  // Navegação (HTML): cache-first no uso normal; o módulo de Gestão de Professores
  // e os pedidos com _sge_refresh são sempre revalidados na rede.
  if (req.mode === 'navigate') {
    const navigationUrl = new URL(url);
    const isTeacherScheduleModule = navigationUrl.pathname === '/Sistema_Gestao_Professores%20(11).html' || navigationUrl.pathname === '/Sistema_Gestao_Professores%20%2811%29.html' || navigationUrl.pathname === '/Sistema_Gestao_Professores (11).html';
    const forceNetwork = isTeacherScheduleModule || navigationUrl.searchParams.has('_sge_refresh');
    const fetchAndCache = function() {
      return fetch(req, forceNetwork ? { cache: 'reload' } : undefined).then(function(resp) {
        if (resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_PAGES).then(function(c) { c.put(req, clone); });
        }
        return resp;
      });
    };
    const offlineFallback = function() {
      return _matchOfflinePage(new Request(new URL('/index.html', self.location.origin))).then(function(cached) {
        if (cached) return cached;
        return _matchOfflinePage(new Request(new URL('/', self.location.origin))).then(function(root) {
          return root || new Response('Aplicação ainda não disponível offline. Abra-a uma vez com ligação à internet.', {
            status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        });
      });
    };
    event.respondWith(
      (forceNetwork ? fetchAndCache().catch(function() { return _matchOfflinePage(req); })
        : _matchOfflinePage(req).then(function(cachedPage) { return cachedPage || fetchAndCache(); }))
        .then(function(response) { return response || offlineFallback(); })
        .catch(offlineFallback)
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
  const isStatic = /\.(js|css|woff2?|ttf|otf|eot|png|jpg|jpeg|webp|gif|svg|ico|docx|xlsm)(\?.*)?$/.test(url);
  if (isStatic) {
    // Respeitar query strings de versão para não servir JavaScript antigo.
    const cacheLookup = new URL(url).search
      ? caches.match(req)
      : caches.match(req, { ignoreSearch: true });
    event.respondWith(
      cacheLookup.then(function(cached) {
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
    icon: data.icon || '/icons/icon-512x512.png',
    badge: data.badge || '/icons/icon-512x512.png',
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
