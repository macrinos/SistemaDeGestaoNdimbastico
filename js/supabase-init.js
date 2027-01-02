// js/supabase-init.js
/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — SUPABASE INIT v7 (Escola única)
 *
 * CONFIGURAÇÃO v7:
 * 1. URL e chave pública do projecto Supabase único são fixas.
 * 2. Parâmetros de activação e configurações de outras escolas são ignorados.
 * 3. A sessão e as operações de dados usam exclusivamente Supabase Auth/RLS.
 * 4. Realtime usa a publicação supabase_realtime do projecto dedicado.
 * ══════════════════════════════════════════════════════════════════
 */

'use strict';

// ── Chave base de armazenamento ───────────────────────────────────
const _CFG_KEY         = 'sge_supabase_config';
const _SCHOOL_KEY      = 'sge_school_id';        // projectId da escola activa
const _CFG_PREFIX      = 'sge_cfg_school_';      // prefixo para configs por escola

// ══════════════════════════════════════════════════════════════════
// LEITURA / ESCRITA em múltiplas camadas de storage
// ══════════════════════════════════════════════════════════════════

function _readLayer(key) {
  try { const v = localStorage.getItem(key); if (v) return JSON.parse(v); } catch(e) {}
  try { const v = sessionStorage.getItem(key); if (v) return JSON.parse(v); } catch(e) {}
  try {
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m   = document.cookie.match(new RegExp('(?:^|;\\s*)' + esc + '=([^;]*)'));
    if (m) return JSON.parse(decodeURIComponent(m[1]));
  } catch(e) {}
  return null;
}

function _writeAllLayers(key, obj) {
  const s = JSON.stringify(obj);
  try { localStorage.setItem(key, s); } catch(e) {}
  try { sessionStorage.setItem(key, s); } catch(e) {}
  try {
    const encoded = encodeURIComponent(s);
    const exp     = new Date();
    exp.setFullYear(exp.getFullYear() + 1);
    document.cookie = key + '=' + encoded + '; expires=' + exp.toUTCString() + '; path=/; SameSite=Lax';
  } catch(e) {}
}

function _clearKey(key) {
  try { localStorage.removeItem(key); }    catch(e) {}
  try { sessionStorage.removeItem(key); } catch(e) {}
  try {
    document.cookie = key + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax';
  } catch(e) {}
}

// ── Ler cookie simples ────────────────────────────────────────────
function _getCookie(name) {
  try {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m   = document.cookie.match(new RegExp('(?:^|;\\s*)' + esc + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  } catch(e) { return ''; }
}

function _setCookie(name, value, days) {
  try {
    const exp = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toUTCString();
    document.cookie = name + '=' + encodeURIComponent(value) + '; expires=' + exp + '; path=/; SameSite=Lax';
  } catch(e) {}
}

// ══════════════════════════════════════════════════════════════════
// EXTRACÇÃO E VALIDAÇÃO DE CONFIG
// ══════════════════════════════════════════════════════════════════

/**
 * Tenta extrair uma configuração Supabase válida de um objecto decodificado.
 * Suporta formato compacto {u,k,s,l} e formato completo {supabaseUrl, supabaseAnonKey}.
 */
function _extrairCfgSupabase(dec) {
  if (!dec || typeof dec !== 'object') return null;

  let cfg = null;

  // Formato compacto: {u, k, s, l}
  if (dec.u && dec.k) {
    cfg = {
      supabaseUrl:            dec.u,
      supabaseAnonKey:        dec.k,
      supabaseServiceRoleKey: dec.s || '',
      label:                  dec.l || '',
      projectId:              dec.u.split('//')[1]?.split('.')[0] || ''
    };
  }
  // Formato completo: {supabaseUrl, supabaseAnonKey, ...}
  else if (dec.supabaseUrl && dec.supabaseAnonKey) {
    cfg = {
      supabaseUrl:            dec.supabaseUrl,
      supabaseAnonKey:        dec.supabaseAnonKey,
      supabaseServiceRoleKey: dec.supabaseServiceRoleKey || '',
      label:                  dec.label || '',
      projectId:              dec.supabaseUrl.split('//')[1]?.split('.')[0] || ''
    };
  }

  if (!cfg || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;
  if (!cfg.projectId) cfg.projectId = cfg.supabaseUrl.split('//')[1]?.split('.')[0] || 'escola';
  if (!cfg.label)     cfg.label     = cfg.projectId;

  return cfg;
}

function _cfgValida(cfg) {
  return cfg && cfg.supabaseUrl && cfg.supabaseAnonKey;
}

// ── Chave de armazenamento específica para esta escola ────────────
function _schoolStorageKey(projectId) {
  return _CFG_PREFIX + (projectId || 'default');
}

// ══════════════════════════════════════════════════════════════════
// MASTER BOOT — determina a config activa com prioridade correcta
// ══════════════════════════════════════════════════════════════════

// Registo multi-projecto: cada base mantém sessão, cache e IndexedDB isoladas.
const _PROJECTS_KEY = 'sge_database_projects_v1';
const _ACTIVE_PROJECT_KEY = 'sge_active_database_project_id';
const _GLOBAL_ACTIVE_CONFIG_CACHE_KEY = 'sge_global_active_database_config_v1';
const _MCN_PROJECT_ID = 'rqmkhnzuovpcgrsbbcdm';
const _MCN_DEFAULT_CFG = {
  supabaseUrl: 'https://rqmkhnzuovpcgrsbbcdm.supabase.co',
  supabaseAnonKey: 'sb_publishable_aXz9XD6Q-1yOeqgmMhKR4w_Q4jRiAGo',
  label: 'SGE Escolar',
  projectId: _MCN_PROJECT_ID,
  status: 'ready',
  validationLevel: 'authenticated',
  checkedAt: Date.now()
};

// O Control Plane do gestor foi transferido para a MILCA.
// A configuração legada MCN mantém-se apenas para preservar o armazenamento local antigo.
const _CONTROL_PLANE_PROJECT_ID = 'tdqjtzimvnusdopnmjrs';
const _CONTROL_PLANE_DEFAULT_CFG = {
  supabaseUrl: 'https://tdqjtzimvnusdopnmjrs.supabase.co',
  supabaseAnonKey: 'sb_publishable_HrA12avcv8_7cLN60U77fg_MKqpADaJ',
  label: 'MILCA — Control Plane',
  projectId: _CONTROL_PLANE_PROJECT_ID,
  status: 'ready',
  validationLevel: 'authenticated',
  checkedAt: Date.now()
};

function _normalizarProjectConfig(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Configuração de projecto inválida.');
  const supabaseUrl = String(raw.supabaseUrl || raw.url || '').trim().replace(/\/$/, '');
  const supabaseAnonKey = String(raw.supabaseAnonKey || raw.anonKey || raw.publishableKey || '').trim();
  const label = String(raw.label || raw.name || '').trim().slice(0, 80);
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('Indica o URL e a chave pública (publishable/anon) do projecto.');
  let parsed;
  try { parsed = new URL(supabaseUrl); } catch (_) { throw new Error('O URL Supabase não é válido.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('O URL do projecto deve ser HTTPS e não pode conter credenciais, caminho, parâmetros ou fragmentos.');
  }
  const hostParts = parsed.hostname.toLowerCase().split('.');
  if (hostParts.length < 3 || hostParts.slice(-2).join('.') !== 'supabase.co' || !/^[a-z0-9-]{8,}$/i.test(hostParts[0])) {
    throw new Error('Usa o URL padrão https://<project-ref>.supabase.co. Domínios personalizados ainda não são suportados.');
  }
  const projectId = String(raw.projectId || hostParts[0]).trim();
  if (projectId !== hostParts[0]) throw new Error('O identificador do projecto não corresponde ao URL indicado.');
  if (/^sb_secret_/i.test(supabaseAnonKey)) throw new Error('Não uses uma chave secret/service_role no navegador. Usa a chave publishable ou anon.');
  if (supabaseAnonKey.split('.').length === 3) {
    let claims;
    try {
      const payload = supabaseAnonKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      claims = JSON.parse(atob(payload + '='.repeat((4 - payload.length % 4) % 4)));
    } catch (_) {
      throw new Error('A chave JWT não é válida. Usa a chave publishable ou anon do projecto.');
    }
    const role = String(claims.role || '').toLowerCase();
    if (role === 'service_role') {
      throw new Error('A chave service_role nunca pode ser guardada no navegador. Usa a chave publishable ou anon.');
    }
    if (role !== 'anon') throw new Error('A chave JWT não é uma chave anon pública. Usa a chave publishable ou anon.');
  }
  return {
    projectId,
    supabaseUrl: parsed.origin,
    supabaseAnonKey,
    supabaseServiceRoleKey: '',
    label: label || projectId,
    status: raw.status === 'ready' ? 'ready' : 'unknown',
    validationLevel: raw.validationLevel === 'authenticated' ? 'authenticated' : 'rpc',
    checkedAt: Number.isFinite(Number(raw.checkedAt)) ? Number(raw.checkedAt) : 0
  };
}

function _readProjectRegistry() {
  try {
    const raw = JSON.parse(localStorage.getItem(_PROJECTS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw.map(item => {
      try { return _normalizarProjectConfig(item); } catch (_) { return null; }
    }).filter(item => {
      if (!item || seen.has(item.projectId)) return false;
      seen.add(item.projectId);
      return true;
    });
  } catch (_) { return []; }
}

function _writeProjectRegistry(items) {
  const safe = (items || []).map(item => ({
    projectId: item.projectId,
    supabaseUrl: item.supabaseUrl,
    supabaseAnonKey: item.supabaseAnonKey,
    label: item.label,
    status: item.status === 'ready' ? 'ready' : 'unknown',
    validationLevel: item.validationLevel === 'authenticated' ? 'authenticated' : 'rpc',
    checkedAt: Number(item.checkedAt) || 0
  }));
  localStorage.setItem(_PROJECTS_KEY, JSON.stringify(safe));
}

async function _fetchGlobalActiveConfig(tempoLimiteMs) {
  const endpoint = _CONTROL_PLANE_DEFAULT_CFG.supabaseUrl + '/functions/v1/sge-active-database';
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timeoutId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      if (controller) controller.abort();
      const error = new Error('Tempo limite ao confirmar a base de dados global.');
      error.name = 'TimeoutError';
      reject(error);
    }, tempoLimiteMs || 4500);
  });
  try {
    const response = await Promise.race([
      fetch(endpoint, {
        method: 'GET',
        headers: { apikey: _CONTROL_PLANE_DEFAULT_CFG.supabaseAnonKey },
        cache: 'no-store',
        credentials: 'omit',
        ...(controller ? { signal: controller.signal } : {})
      }),
      timeoutPromise
    ]);
    if (!response.ok) throw new Error('O servidor central não confirmou a base de dados activa (HTTP ' + response.status + ').');
    const payload = await Promise.race([response.json(), timeoutPromise]);
    const cfg = _normalizarProjectConfig({
      projectId: payload.projectId,
      supabaseUrl: payload.supabaseUrl,
      supabaseAnonKey: payload.supabaseAnonKey,
      label: payload.label,
      status: 'ready',
      validationLevel: 'rpc',
      checkedAt: Date.now()
    });
    const revision = Number(payload.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('A revisão da configuração global é inválida.');
    cfg.globalRevision = revision;
    return cfg;
  } finally {
    clearTimeout(timeoutId);
  }
}
// Nova tentativa pedida pelo botão Entrar quando o arranque não confirmou a base.
// Devolve true se pode continuar o login; se a base for outra, recarrega a página.
window._sgeReconfirmarBaseActiva = async function () {
  const active = await _fetchGlobalActiveConfig(15000);
  localStorage.setItem(_GLOBAL_ACTIVE_CONFIG_CACHE_KEY, JSON.stringify(active));
  if (window._SB && window._SB._schoolId === active.projectId) {
    window._SGE_GLOBAL_DB_UNVERIFIED = false;
    window._SGE_GLOBAL_DB_REVISION = active.globalRevision;
    return true;
  }
  window.location.reload();
  return false;
};

async function _singleSchoolBoot() {
  let active = null;
  try {
    try {
      active = await _fetchGlobalActiveConfig();
    } catch (primeiraFalha) {
      // Num dispositivo sem configuração guardada, dar uma segunda oportunidade
      // mais longa às redes móveis lentas antes de desistir.
      if (navigator.onLine === false || localStorage.getItem(_GLOBAL_ACTIVE_CONFIG_CACHE_KEY)) throw primeiraFalha;
      active = await _fetchGlobalActiveConfig(12000);
    }
    localStorage.setItem(_GLOBAL_ACTIVE_CONFIG_CACHE_KEY, JSON.stringify(active));
    window._SGE_GLOBAL_DB_UNVERIFIED = false;
    window._SGE_GLOBAL_DB_REVISION = active.globalRevision;
  } catch (error) {
    window._SGE_GLOBAL_DB_UNVERIFIED = true;
    const message = String(error && (error.message || error) || '');
    const transient = navigator.onLine === false ||
      (error && (error.name === 'AbortError' || error.name === 'TimeoutError' || error.name === 'TypeError')) ||
      /network|failed to fetch|fetch failed|timeout|timed out|tempo limite|temporar|connection|gateway|HTTP (408|425|429|500|502|503|504)/i.test(message);
    if (!transient) {
      window._SGE_GLOBAL_DB_ERROR = message || 'A configuração global foi rejeitada pelo servidor central.';
      window._SGE_ACTIVE_CFG = null;
      return null;
    }
    // Uma rede aparentemente activa pode não conseguir alcançar o servidor central.
    // Usar apenas uma configuração previamente guardada e manter TODAS as operações
    // remotas bloqueadas até a configuração global ser novamente confirmada.
    try {
      const cached = JSON.parse(localStorage.getItem(_GLOBAL_ACTIVE_CONFIG_CACHE_KEY) || 'null');
      if (cached) active = _normalizarProjectConfig(cached);
      if (active) {
        active.globalRevision = Number(cached.globalRevision) || 0;
        window._SGE_GLOBAL_DB_REVISION = active.globalRevision;
      }
    } catch (_) {}
    if (!active) {
      const legacy = _readProjectRegistry().find(item => item.projectId ===
        String(localStorage.getItem(_ACTIVE_PROJECT_KEY) || localStorage.getItem(_SCHOOL_KEY) || ''));
      if (legacy) active = legacy;
    }
    if (!active) {
      window._SGE_GLOBAL_DB_ERROR = 'Não existe uma configuração global previamente confirmada para utilização offline.';
      window._SGE_ACTIVE_CFG = null;
      return null;
    }
    window._SGE_GLOBAL_DB_ERROR = 'Servidor central indisponível; a configuração local será usada apenas para acesso Offline.';
  }

  const projects = _readProjectRegistry();
  const existing = projects.find(item => item.projectId === active.projectId);
  if (existing) Object.assign(existing, active);
  else projects.push(active);
  const mcnProject = projects.find(item => item.projectId === _MCN_PROJECT_ID);
  if (!mcnProject) projects.unshift(_normalizarProjectConfig(_MCN_DEFAULT_CFG));
  else {
    mcnProject.status = 'ready';
    if (!mcnProject.checkedAt) mcnProject.checkedAt = Date.now();
  }

  const controlPlaneProject = projects.find(item => item.projectId === _CONTROL_PLANE_PROJECT_ID);
  if (!controlPlaneProject) projects.unshift(_normalizarProjectConfig(_CONTROL_PLANE_DEFAULT_CFG));
  else {
    controlPlaneProject.status = 'ready';
    if (!controlPlaneProject.checkedAt) controlPlaneProject.checkedAt = Date.now();
  }

  active.status = 'ready';
  _writeProjectRegistry(projects);
  localStorage.setItem(_ACTIVE_PROJECT_KEY, active.projectId);
  localStorage.setItem(_SCHOOL_KEY, active.projectId);
  window._SGE_NOT_ACTIVATED = false;
  window._SGE_PROJECTS = projects;
  window._SGE_ACTIVE_CFG = active;
  _writeAllLayers(_CFG_KEY, active);
  return active;
}

function _activeProjectId() {
  return String((window._SGE_ACTIVE_CFG && window._SGE_ACTIVE_CFG.projectId) ||
    localStorage.getItem(_ACTIVE_PROJECT_KEY) || localStorage.getItem(_SCHOOL_KEY) || _MCN_PROJECT_ID);
}

const _MCN_LEGACY_STORAGE_KEYS = {
  sge_adm_lastSyncAt: 'sge_adm_lastSyncAt_rqmkhnzuovpcgrsbbcdm',
  rh_prof_v2: 'rh_prof_v2_rqmkhnzuovpcgrsbbcdm',
  sge_sync_secondary_check: 'sge_sync_secondary_check_rqmkhnzuovpcgrsbbcdm',
  sge_adm_permissoes_tabs_acesso: 'sge_adm_permissoes_tabs_acesso_rqmkhnzuovpcgrsbbcdm',
  sge_adm_permissoes_tabs_edicao: 'sge_adm_permissoes_tabs_edicao_rqmkhnzuovpcgrsbbcdm',
  sge_adm_permissoes_btns: 'sge_adm_permissoes_btns_rqmkhnzuovpcgrsbbcdm',
  sge_sync_cursor_notas: 'sge_sync_cursor_notas_rqmkhnzuovpcgrsbbcdm',
  rh_prof_v2_pending: 'rh_prof_v2_pending_rqmkhnzuovpcgrsbbcdm',
  rh_prof_v2_local_dirty: 'rh_prof_v2_local_dirty_rqmkhnzuovpcgrsbbcdm',
  sge_sync_change_cursor: 'sge_sync_change_cursor_rqmkhnzuovpcgrsbbcdm',
  sge_sync_reset_generation: 'sge_reset_generation_rqmkhnzuovpcgrsbbcdm',
  sge_sync_queue_backfill_v1: 'sge_sync_queue_backfill_v1_rqmkhnzuovpcgrsbbcdm',
  sge_sync_pending: 'sge_sync_pending_rqmkhnzuovpcgrsbbcdm'
};

window._sgeProjectStorageKeyForProject = function(baseKey, projectId) {
  const id = String(projectId || _activeProjectId());
  if (id === _MCN_PROJECT_ID) return _MCN_LEGACY_STORAGE_KEYS[baseKey] || String(baseKey);
  return String(baseKey) + '_' + id;
};

window._sgeProjectStorageKey = function(baseKey) {
  return window._sgeProjectStorageKeyForProject(baseKey, _activeProjectId());
};

window._sgeIndexedDbNameForProject = function(projectId) {
  const id = String(projectId || _activeProjectId());
  return id === _MCN_PROJECT_ID ? 'SGEv4_MCN_' + _MCN_PROJECT_ID : 'SGEv4_' + id;
};

window._sgeIndexedDbName = function() {
  return window._sgeIndexedDbNameForProject(_activeProjectId());
};

window._sgeIsCurrentProjectStorageKey = function(key) {
  const value = String(key || '');
  const projectId = String((window._SGE_ACTIVE_CFG && window._SGE_ACTIVE_CFG.projectId) || _MCN_PROJECT_ID);
  if (projectId !== _MCN_PROJECT_ID) return value.endsWith('_' + projectId) || value.includes('_' + projectId + '_');
  return value.endsWith('_' + _MCN_PROJECT_ID) || value.includes('_' + _MCN_PROJECT_ID + '_') || [
    'sge_offline_credential_v1','sge_offline_credentials_v1','sge_offline_profiles_v1',
    'sge_offline_profile','sge_adm_session_id','sge_sb_manual_paused','sge_reset_generation',
    'sge_dash_cache','sge_settings','sge_notif_lidas','sge_licence_revoked'
  ].includes(value);
};

// API pública para leitura/escrita de config (usada por módulos externos)
window._readStoredCfg = function() {
  if (window._SGE_ACTIVE_CFG && _cfgValida(window._SGE_ACTIVE_CFG)) return window._SGE_ACTIVE_CFG;
  const projects = _readProjectRegistry();
  const activeId = String(localStorage.getItem(_ACTIVE_PROJECT_KEY) || localStorage.getItem(_SCHOOL_KEY) || _MCN_PROJECT_ID);
  return projects.find(item => item.projectId === activeId) || _normalizarProjectConfig(_MCN_DEFAULT_CFG);
};

window._writeCfgAllLayers = function(cfgObj) {
  const safe = _normalizarProjectConfig(cfgObj);
  const projects = _readProjectRegistry().filter(item => item.projectId !== safe.projectId);
  projects.push(safe);
  _writeProjectRegistry(projects);
  localStorage.setItem(_ACTIVE_PROJECT_KEY, safe.projectId);
  localStorage.setItem(_SCHOOL_KEY, safe.projectId);
  _writeAllLayers(_CFG_KEY, safe);
  window._SGE_PROJECTS = projects;
  window._SGE_ACTIVE_CFG = safe;
};

window.SGEProjectRegistry = {
  getControlPlaneConfig: () => ({ ..._CONTROL_PLANE_DEFAULT_CFG }),
  list: () => _readProjectRegistry().map(item => ({ projectId: item.projectId, label: item.label, supabaseUrl: item.supabaseUrl, status: item.status, validationLevel: item.validationLevel, checkedAt: item.checkedAt })),
  getConfig: projectId => {
    const cfg = _readProjectRegistry().find(item => item.projectId === String(projectId));
    return cfg ? {
      projectId: cfg.projectId,
      label: cfg.label,
      supabaseUrl: cfg.supabaseUrl,
      supabaseAnonKey: cfg.supabaseAnonKey,
      status: cfg.status,
      validationLevel: cfg.validationLevel
    } : null;
  },
  getActive: () => {
    const cfg = window._readStoredCfg();
    return cfg ? { projectId: cfg.projectId, label: cfg.label, supabaseUrl: cfg.supabaseUrl, status: cfg.status, validationLevel: cfg.validationLevel, checkedAt: cfg.checkedAt, globalRevision: Number(window._SGE_GLOBAL_DB_REVISION || cfg.globalRevision || 0) } : null;
  },
  refreshGlobal: () => _refreshGlobalActiveDatabase(true),
  broadcastGlobalChange: () => _broadcastGlobalDatabaseChange(),
  setGlobalActive: async projectId => {
    const target = String(projectId || '');
    if (!/^[a-z0-9-]{8,}$/i.test(target)) throw new Error('Identificador da base de destino inválido.');
    const cfg = _CONTROL_PLANE_DEFAULT_CFG;
    const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'sb-' + _CONTROL_PLANE_PROJECT_ID + '-auth-token'
      }
    });
    try {
      const sessionResult = await client.auth.getSession();
      let session = sessionResult.data && sessionResult.data.session;
      if (sessionResult.error || !session) throw new Error('Inicia sessão como Administrador VIP na base central MILCA.');
      if (session.expires_at && Number(session.expires_at) * 1000 <= Date.now() + 60000) {
        const refreshed = await client.auth.refreshSession();
        if (refreshed.error || !refreshed.data || !refreshed.data.session) {
          throw new Error('A sessão VIP da MILCA expirou. Inicia sessão novamente na base central.');
        }
        session = refreshed.data.session;
      }
      const response = await fetch(cfg.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/sge-database-provisioner', {
        method: 'POST',
        headers: {
          apikey: cfg.supabaseAnonKey,
          Authorization: 'Bearer ' + session.access_token,
          'Content-Type': 'application/json',
          'x-client-info': 'sge-global-database-switch/1'
        },
        body: JSON.stringify({ action: 'set_active_database', project_ref: target })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data || data.active !== true || data.project_ref !== target) {
        throw new Error(data && data.error || 'O servidor central não confirmou a mudança global.');
      }
      try { await _broadcastGlobalDatabaseChange(); }
      catch (error) {
        console.warn('[SGE] A base global foi alterada, mas o aviso Realtime falhou:', error);
      }
      return data;
    } finally {
      try { client.auth.stopAutoRefresh(); } catch (_) {}
      try { client.removeAllChannels(); } catch (_) {}
    }
  },
  register: input => {
    const cfg = _normalizarProjectConfig(input);
    const projects = _readProjectRegistry();
    const existing = projects.find(item => item.projectId === cfg.projectId);
    if (existing && existing.supabaseUrl !== cfg.supabaseUrl) throw new Error('Já existe um projecto registado com este identificador e outro URL.');
    const next = projects.filter(item => item.projectId !== cfg.projectId);
    next.push(cfg);
    _writeProjectRegistry(next);
    window._SGE_PROJECTS = next;
    return { projectId: cfg.projectId, label: cfg.label, supabaseUrl: cfg.supabaseUrl, status: cfg.status, validationLevel: cfg.validationLevel, checkedAt: cfg.checkedAt };
  },
  validate: async (projectId, credentials) => {
    const projects = _readProjectRegistry();
    const cfg = projects.find(item => item.projectId === String(projectId));
    if (!cfg) throw new Error('O projecto seleccionado não está registado neste dispositivo.');
    if (!window.supabase || typeof window.supabase.createClient !== 'function') throw new Error('O SDK Supabase ainda não está disponível.');
    const probe = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'sb-' + cfg.projectId + '-auth-token'
      },
      global: { headers: { 'x-client-info': 'sge-database-manager/1' } }
    });
    try {
      if (credentials) {
        const email = String(credentials.email || '').trim().toLowerCase();
        const password = String(credentials.password || '');
        if (email !== 'macrinondimba@gmail.com' || password.length < 6 || password.length > 128) {
          throw new Error('As credenciais fornecidas não correspondem à configuração do Administrador VIP.');
        }
        const signIn = await probe.auth.signInWithPassword({ email, password });
        if (signIn.error || !signIn.data || !signIn.data.user ||
            String(signIn.data.user.email || '').trim().toLowerCase() !== 'macrinondimba@gmail.com') {
          throw new Error('Não foi possível iniciar sessão no projecto de destino com a nova palavra-passe do Administrador VIP.');
        }
      }

      const generation = await probe.rpc('sge_get_reset_generation');
      if (generation.error) throw new Error('RPC de geração SGE indisponível: ' + generation.error.message);
      const value = generation.data;
      if ((typeof value !== 'number' && typeof value !== 'string') || !/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
        throw new Error('O projecto não devolveu uma geração de segurança válida.');
      }

      const sessionResult = await probe.auth.getSession();
      if (sessionResult.error) throw new Error('Não foi possível ler a sessão deste projecto: ' + sessionResult.error.message);
      let session = sessionResult.data && sessionResult.data.session;
      if (credentials && credentials.password) {
        const signInResult = await probe.auth.signInWithPassword({
          email: 'macrinondimba@gmail.com',
          password: String(credentials.password)
        });
        if (signInResult.error || !signInResult.data || !signInResult.data.session) {
          throw new Error('Não foi possível iniciar sessão como Administrador VIP neste projecto. Confirma a palavra-passe e tenta novamente.');
        }
        session = signInResult.data.session;
      }
      let validationLevel = 'rpc';
      if (session) {
        const userResult = await probe.auth.getUser(session.access_token);
        const user = userResult.data && userResult.data.user;
        if (userResult.error || !user || String(user.email || '').trim().toLowerCase() !== 'macrinondimba@gmail.com') {
          throw new Error('A sessão guardada neste projecto não pertence ao Administrador VIP.');
        }
        const profileResult = await probe.from('profiles').select('id,email,role,status').eq('id', user.id).maybeSingle();
        const profile = profileResult.data;
        if (profileResult.error || !profile || profile.role !== 'admin' || profile.status !== 'active' ||
            String(profile.email || '').trim().toLowerCase() !== 'macrinondimba@gmail.com') {
          throw new Error('O perfil VIP deste projecto não está activo.');
        }
        _sgeTraceRead('project-validation-cfg-probe', 'cfg', { purpose: 'active-project-permission-check' }, 'network');
        const cfgProbe = await probe.from('cfg').select('id').limit(1);
        if (cfgProbe.error) {
          _sgeMarkCfgPermissionDenied(cfgProbe.error);
          throw new Error('A tabela cfg não está acessível com a sessão VIP: ' + cfgProbe.error.message);
        }
        validationLevel = 'authenticated';
      }

      cfg.status = 'ready';
      cfg.validationLevel = validationLevel;
      cfg.checkedAt = Date.now();
      _writeProjectRegistry(projects);
      window._SGE_PROJECTS = projects;
      return { projectId: cfg.projectId, label: cfg.label, status: cfg.status, validationLevel, generation: Number(value) };
    } catch (error) {
      cfg.status = 'unknown';
      cfg.validationLevel = 'rpc';
      cfg.checkedAt = Date.now();
      _writeProjectRegistry(projects);
      window._SGE_PROJECTS = projects;
      throw error;
    } finally {
      try { probe.auth.stopAutoRefresh(); } catch (_) {}
      try { probe.removeAllChannels(); } catch (_) {}
    }
  },
  activate: projectId => {
    const cfg = _readProjectRegistry().find(item => item.projectId === String(projectId));
    if (!cfg) throw new Error('O projecto seleccionado não está registado neste dispositivo.');
    if (cfg.status !== 'ready') throw new Error('Valida primeiro a RPC base do SGE deste projecto.');
    localStorage.setItem(_ACTIVE_PROJECT_KEY, cfg.projectId);
    localStorage.setItem(_SCHOOL_KEY, cfg.projectId);
    window._SGE_ACTIVE_CFG = cfg;
    window._SGE_PROJECTS = _readProjectRegistry();
    return { projectId: cfg.projectId, label: cfg.label };
  },
  remove: projectId => {
    const id = String(projectId);
    if (id === _MCN_PROJECT_ID || id === _CONTROL_PLANE_PROJECT_ID) throw new Error('A ligação principal ou o Control Plane do SGE não pode ser removido.');
    if (id === String(localStorage.getItem(_ACTIVE_PROJECT_KEY) || _MCN_PROJECT_ID)) throw new Error('Não podes remover o projecto que está activo.');
    const next = _readProjectRegistry().filter(item => item.projectId !== id);
    _writeProjectRegistry(next);
    window._SGE_PROJECTS = next;
    return true;
  }
};

async function _refreshGlobalActiveDatabase(reloadIfChanged = true) {
  if (navigator.onLine === false) return false;
  const next = await _fetchGlobalActiveConfig();
  const current = window._SGE_ACTIVE_CFG;
  const changed = !current || current.projectId !== next.projectId ||
    Number(current.globalRevision || window._SGE_GLOBAL_DB_REVISION || 0) !== next.globalRevision;
  localStorage.setItem(_GLOBAL_ACTIVE_CONFIG_CACHE_KEY, JSON.stringify(next));
  window._SGE_GLOBAL_DB_UNVERIFIED = false;
  window._SGE_GLOBAL_DB_REVISION = next.globalRevision;
  if (changed && reloadIfChanged) {
    window._SGE_GLOBAL_DB_SWITCHING = true;
    window.location.reload();
    return false;
  }
  return !changed;
}

async function _broadcastGlobalDatabaseChange() {
  const client = window.supabase.createClient(
    _CONTROL_PLANE_DEFAULT_CFG.supabaseUrl,
    _CONTROL_PLANE_DEFAULT_CFG.supabaseAnonKey,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sge-global-db-broadcast' } }
  );
  let channel = null;
  try {
    channel = client.channel('sge-global-active-database', { config: { broadcast: { self: false } } });
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Tempo limite ao abrir o canal de alternância global.')), 5000);
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') { clearTimeout(timeout); resolve(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timeout); reject(new Error('Não foi possível abrir o canal de alternância global.')); }
      });
    });
    await channel.send({
      type: 'broadcast',
      event: 'changed',
      payload: { revision: Number(window._SGE_GLOBAL_DB_REVISION || 0), projectId: _activeProjectId() }
    });
  } finally {
    try { if (channel) await client.removeChannel(channel); } catch (_) {}
    try { client.auth.stopAutoRefresh(); } catch (_) {}
  }
}

function _startGlobalDatabaseWatch() {
  if (window._SGE_GLOBAL_DB_WATCH_STARTED || !window.supabase) return;
  window._SGE_GLOBAL_DB_WATCH_STARTED = true;
  try {
    const client = window.supabase.createClient(
      _CONTROL_PLANE_DEFAULT_CFG.supabaseUrl,
      _CONTROL_PLANE_DEFAULT_CFG.supabaseAnonKey,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sge-global-db-watch' } }
    );
    const channel = client.channel('sge-global-active-database', { config: { broadcast: { self: false } } });
    channel.on('broadcast', { event: 'changed' }, () => {
      _refreshGlobalActiveDatabase(true).catch(error =>
        console.warn('[SGE] Não foi possível actualizar a base activa após aviso global:', error && (error.message || error)));
    }).subscribe();
    window._SGE_GLOBAL_DB_CHANNEL = channel;
    window.addEventListener('focus', () => {
      _refreshGlobalActiveDatabase(true).catch(error =>
        console.warn('[SGE] Não foi possível confirmar a base activa ao regressar à aplicação:', error && (error.message || error)));
    });
    window.addEventListener('online', () => {
      _refreshGlobalActiveDatabase(true).catch(error =>
        console.warn('[SGE] Não foi possível confirmar a base activa após recuperar a ligação:', error && (error.message || error)));
    });
  } catch (error) {
    console.warn('[SGE] Canal de alternância global indisponível; será feita nova validação ao recuperar foco/ligação.', error);
  }
}

window._sgeEnsureGlobalDatabaseCurrent = () => _refreshGlobalActiveDatabase(true);

// ══════════════════════════════════════════════════════════════════
// CLIENTE SUPABASE E ADAPTADOR TEMPORÁRIO DE COMPATIBILIDADE
// ══════════════════════════════════════════════════════════════════

let _supabaseClient  = null;
let _supabaseWrite   = null; // todas as operações usam a sessão autenticada do utilizador
let _channels        = {};   // canais legados
let _tableMux        = {};   // multiplexador de canais Realtime
let _muxSeq          = 0;

// ── Conversão entre formato Supabase e formato Supabase-like ─────

function _sbRowToDoc(row) {
  if (!row) return null;
  const { id, data, created_at, updated_at, ...rest } = row;
  return { id, ...(data || {}), ...rest, _sb_created_at: created_at, _sb_updated_at: updated_at };
}

function _docToSbRow(id, docData) {
  const { id: _ignore, _sb_created_at, _sb_updated_at, ...rest } = (docData || {});
  return { id, data: rest };
}

function _expandDotNotation(obj) {
  const result = {};
  for (const key of Object.keys(obj)) {
    if (key.includes('.')) {
      const parts  = key.split('.');
      let   cursor = result;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cursor[parts[i]] || typeof cursor[parts[i]] !== 'object') cursor[parts[i]] = {};
        cursor = cursor[parts[i]];
      }
      cursor[parts[parts.length - 1]] = obj[key];
    } else {
      result[key] = obj[key];
    }
  }
  return result;
}

function _deepMerge(target, source) {
  const out = { ...target };
  for (const k of Object.keys(source)) {
    if (source[k] && typeof source[k] === 'object' && !Array.isArray(source[k]) &&
        target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
      out[k] = _deepMerge(target[k], source[k]);
    } else {
      out[k] = source[k];
    }
  }
  return out;
}

// ── API compatível com Supabase ──────────────────────────────────

function doc(dbOrColRef, colOrId, id) {
  if (id !== undefined) return { _isDocRef: true, col: colOrId, id };
  return { _isDocRef: true, col: dbOrColRef.col || dbOrColRef, id: colOrId };
}

function collection(db, col) {
  return { _isCollection: true, col, filters: [], orderByField: null, orderDir: 'desc', limitN: null };
}

function query(colRef, ...constraints) {
  const obj = {
    _isQuery:     true,
    col:          colRef.col || colRef,
    filters:      [...(colRef.filters || [])],
    orderByField: colRef.orderByField || null,
    orderDir:     colRef.orderDir     || 'desc',
    limitN:       colRef.limitN       || null
  };
  for (const c of constraints) {
    if (!c) continue;
    if      (c._type === 'where')   obj.filters.push([c._field, c._op, c._val]);
    else if (c._type === 'orderBy') { obj.orderByField = c._field; obj.orderDir = c._dir || 'desc'; }
    else if (c._type === 'limit')   obj.limitN = c._n;
  }
  return obj;
}

function where(field, op, val)  { return { _type: 'where',   _field: field, _op: op, _val: val }; }
function orderBy(field, dir)    { return { _type: 'orderBy', _field: field, _dir: dir || 'desc' }; }
function limit(n)               { return { _type: 'limit',   _n: n }; }
function startAfter()           { return null; }

// Colunas que existem directamente na row (não dentro de data JSONB)
const _DIRECT_COLS = new Set(['id', 'created_at', 'updated_at']);

function _applyFilters(q, filters) {
  for (const [field, op, value] of (filters || [])) {
    const isDirect = _DIRECT_COLS.has(field);

    if (isDirect) {
      // Coluna directa na row
      const val = value;
      if      (op === '==')  q = q.eq(field, val);
      else if (op === '!=')  q = q.neq(field, val);
      else if (op === '>')   q = q.gt(field, val);
      else if (op === '>=')  q = q.gte(field, val);
      else if (op === '<')   q = q.lt(field, val);
      else if (op === '<=')  q = q.lte(field, val);
    } else {
      // Campo dentro do JSONB 'data' — usar .filter() com sintaxe correta do PostgREST
      // Converter valor para string (JSONB text cast)
      const val = String(value);
      if (op === '==') {
        // Sintaxe correta para filtrar dentro de JSONB: data->>field=eq.valor
        q = q.filter(`data->>'${field}'`, 'eq', val);
      } else if (op === '!=') {
        q = q.filter(`data->>'${field}'`, 'neq', val);
      } else if (op === '>') {
        q = q.filter(`data->>'${field}'`, 'gt', val);
      } else if (op === '>=') {
        q = q.filter(`data->>'${field}'`, 'gte', val);
      } else if (op === '<') {
        q = q.filter(`data->>'${field}'`, 'lt', val);
      } else if (op === '<=') {
        q = q.filter(`data->>'${field}'`, 'lte', val);
      } else if (op === 'array-contains') {
        q = q.contains('data', { [field]: [value] });
      }
    }
  }
  return q;
}

// Filtro em memória — fallback quando o filtro server-side falha (ex: RLS, tipo errado)
function _applyFiltersMemory(rows, filters) {
  if (!filters || filters.length === 0) return rows;
  return rows.filter(row => {
    const doc = _sbRowToDoc(row);
    return filters.every(([field, op, value]) => {
      const docVal = doc[field];
      const strDocVal = docVal !== undefined && docVal !== null ? String(docVal) : '';
      const strVal    = value  !== undefined && value  !== null ? String(value)  : '';
      if (op === '==')  return strDocVal === strVal;
      if (op === '!=')  return strDocVal !== strVal;
      if (op === '>')   return strDocVal >   strVal;
      if (op === '>=')  return strDocVal >=  strVal;
      if (op === '<')   return strDocVal <   strVal;
      if (op === '<=')  return strDocVal <=  strVal;
      if (op === 'array-contains') return Array.isArray(docVal) && docVal.includes(value);
      return true;
    });
  });
}

// ── Classificação de tabelas por tamanho esperado ────────────────
// Tabelas grandes: paginação em chunks de 500 com fetch paralelo
// Tabelas pequenas: fetch único de até 2000 rows
const _BIG_TABLES   = new Set(['alunos', 'notas', 'historico', 'comunicados_store',
                                'msgs_conversas', 'conversas_privadas', 'chat_comunicados']);
const _CHUNK_BIG    = 500;   // P2: chunk para tabelas grandes
const _CHUNK_SMALL  = 2000;  // chunk para tabelas pequenas (users, cfg, etc.)

async function _fetchAllPages(tableName, filters, orderByField, orderDir, limitN, clientOverride) {
  const readClient = clientOverride || _supabaseClient;
  // Separar filtros directos (colunas da row) de filtros JSONB (dentro de data)
  const directFilters = (filters || []).filter(([f]) => _DIRECT_COLS.has(f));
  const jsonbFilters  = (filters || []).filter(([f]) => !_DIRECT_COLS.has(f));
  const isBig         = _BIG_TABLES.has(tableName);
  const useMemFilter  = jsonbFilters.length > 0;

  // P2: tabelas grandes usam chunks menores para não travar o browser
  const pageSize = isBig ? _CHUNK_BIG : _CHUNK_SMALL;
  // Se há limit explícito e não há filtro em memória, respeitar logo
  const effectiveLimit = (limitN && !useMemFilter) ? limitN : null;

  let allRows = [];
  let from    = 0;

  while (true) {
    // P2: construir query com range preciso (limit/offset real no servidor)
    let q = readClient.from(tableName).select('*');

    // Filtros directos (colunas da row — server-side eficiente)
    q = _applyFilters(q, directFilters);

    // Filtros JSONB: só aplicar server-side se não usarmos fallback em memória
    if (!useMemFilter) {
      q = _applyFilters(q, jsonbFilters);
    }

    // Ordenação
    if (orderByField && _DIRECT_COLS.has(orderByField)) {
      q = q.order(orderByField, { ascending: orderDir !== 'desc' });
    } else {
      q = q.order('id', { ascending: true });
    }

    // P2: range preciso — só pedir o que precisa
    const chunkMax = effectiveLimit
      ? Math.min(pageSize, effectiveLimit - allRows.length)
      : pageSize;
    const to = from + chunkMax - 1;
    q = q.range(from, to);

    const { data, error } = await q;
    if (error) throw Object.assign(new Error(error.message), { code: error.code, status: error.status });

    const rows = data || [];
    allRows    = allRows.concat(rows);
    from      += chunkMax;

    // Parar quando: chunk incompleto (chegou ao fim) ou limit atingido
    if (rows.length < chunkMax) break;
    if (effectiveLimit && allRows.length >= effectiveLimit) {
      allRows = allRows.slice(0, effectiveLimit);
      break;
    }
    // Segurança: nunca carregar mais de 50 000 rows de uma vez
    if (allRows.length >= 50000) {
      console.warn('[SGE-v6] Limite de 50 000 rows atingido para tabela:', tableName);
      break;
    }
  }

  // Filtros JSONB aplicados em memória (100% fiável, independente de RLS)
  if (useMemFilter && jsonbFilters.length > 0) {
    allRows = _applyFiltersMemory(allRows, jsonbFilters);
  }

  // Limit final em memória (se filtros em memória reduziram a lista)
  if (limitN && allRows.length > limitN) {
    allRows = allRows.slice(0, limitN);
  }

  return allRows;
}

// ── Cache curto e diagnóstico das leituras de utilizadores/configuração ──
const _SGE_READ_CACHE_TABLES = new Set(['users','cfg']);
const _SGE_READ_CACHE_TTL_MS = 3000;
const _sgeReadCache = new Map();
const _sgeReadInflight = new Map();
let _sgeReadCacheGeneration = 0;
let _sgeCfgPermissionDenied = false;

function _sgeTraceRead(operation, table, detail, cacheState) {
  let development = window.__SGE_DEV_MODE === true;
  try {
    development = development || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  } catch (_) {}
  if (!development || !_SGE_READ_CACHE_TABLES.has(table)) return;
  let sessionUser = null;
  try { sessionUser = _supabaseClient && _supabaseClient.auth && _supabaseClient.auth.getSession
    ? 'session-check-async' : 'no-auth-client'; } catch (_) {}
  const safeDetail = detail && typeof detail === 'object'
    ? Object.fromEntries(Object.entries(detail).map(([key, value]) => {
        if (key === 'filters' && Array.isArray(value)) {
          return [key, value.map(filter => Array.isArray(filter) ? { field: filter[0], operator: filter[1] } : '[redacted]')];
        }
        if (key === 'id' || key === 'ids' || key === 'email' || key === 'userId') return [key, '[redacted]'];
        return [key, value];
      }))
    : null;
  console.debug('[SGE-READ-TRACE]', {
    operation, table, detail: safeDetail, cache: cacheState || 'network',
    activeTab: document.querySelector('.tab-pane.active')?.id || null,
    session: sessionUser,
    stack: new Error().stack
  });
}

function _sgeSetReadCache(key, value) {
  const now = Date.now();
  for (const [cacheKey, entry] of _sgeReadCache) {
    if (!entry || entry.expiresAt <= now) _sgeReadCache.delete(cacheKey);
  }
  if (!_sgeReadCache.has(key) && _sgeReadCache.size >= 256) {
    const oldestKey = _sgeReadCache.keys().next().value;
    if (oldestKey !== undefined) _sgeReadCache.delete(oldestKey);
  }
  _sgeReadCache.set(key, value);
}

function _sgeMarkCfgPermissionDenied(error) {
  const message = String(error && error.message || error || '');
  if (!/permission denied for table cfg/i.test(message)) return false;
  _sgeCfgPermissionDenied = true;
  for (const key of [..._sgeReadCache.keys()]) {
    if (key.startsWith('cfg|') || key.startsWith('doc|cfg|')) _sgeReadCache.delete(key);
  }
  for (const key of [..._sgeReadInflight.keys()]) {
    if (key.startsWith('cfg|') || key.startsWith('doc|cfg|')) _sgeReadInflight.delete(key);
  }
  return true;
}

function _sgeInvalidateSupabaseReadCache(table, reason) {
  _sgeReadCacheGeneration++;
  if (!table && /manual-sync|auth-(signed_in|signed_out|user_updated|password_recovery)|supabase-client-bootstrap/.test(String(reason || ''))) _sgeCfgPermissionDenied = false;
  const matches = key => !table || key.startsWith(String(table) + '|') || key.startsWith('doc|' + String(table) + '|');
  for (const key of [..._sgeReadCache.keys()]) if (matches(key)) _sgeReadCache.delete(key);
  for (const key of [..._sgeReadInflight.keys()]) if (matches(key)) _sgeReadInflight.delete(key);
  _sgeTraceRead('invalidate', table || 'users', reason || 'unspecified', 'invalidated');
}
window._sgeInvalidateSupabaseReadCache = _sgeInvalidateSupabaseReadCache;
window._sgeAssertAuthenticatedCfgRead = _assertAuthenticatedCfgRead;
window._sgeTraceSupabaseRead = _sgeTraceRead;
window._sgeReportCfgPermissionDenied = _sgeMarkCfgPermissionDenied;
window._sgeGetCachedSupabaseDoc = getDoc;

async function _assertAuthenticatedCfgRead(table) {
  if (table !== 'cfg') return;
  if (_sgeCfgPermissionDenied) {
    const denied = new Error('Leitura remota de cfg bloqueada nesta sessão: o servidor já confirmou ausência de privilégio SELECT. Uma nova tentativa exige mudança de sessão, projecto ou Sync manual.');
    denied.code = 'SGE_CFG_PERMISSION_DENIED';
    throw denied;
  }
  const result = await _supabaseClient.auth.getSession();
  const session = result && result.data && result.data.session;
  const expiresAt = Number(session && session.expires_at || 0);
  if (result && result.error || !session || !session.access_token ||
      (expiresAt > 0 && expiresAt * 1000 <= Date.now() + 5000)) {
    const error = new Error('Leitura remota de cfg bloqueada: é necessária uma sessão autenticada válida.');
    error.code = 'SGE_AUTH_REQUIRED';
    throw error;
  }
}

function _sgeCloneReadRow(row) {
  try { return structuredClone(row); }
  catch (_) { return JSON.parse(JSON.stringify(row)); }
}

function _sgeMakeSnapshot(rows) {
  const docs = rows.map(r => {
    const d = _sbRowToDoc(r);
    return { id: d.id, data: () => d, exists: () => true };
  });
  return {
    empty: docs.length === 0,
    size: docs.length,
    docs,
    forEach: fn => docs.forEach(fn),
    docChanges: () => docs.map(d => ({ type: 'added', doc: d }))
  };
}

// ── getDocs ───────────────────────────────────────────────────────
async function getDocs(queryOrColRef, options = {}) {
  if (!_supabaseClient) throw new Error('[SGE-v6] Supabase não inicializado');
  const col = queryOrColRef.col;
  const filters = queryOrColRef.filters || [];
  const orderByField = queryOrColRef.orderByField || null;
  const orderDir = queryOrColRef.orderDir || 'desc';
  const limitN = queryOrColRef.limitN || null;
  await _assertAuthenticatedCfgRead(col);
  const scopeSensitive = _SGE_READ_CACHE_TABLES.has(col);
  const scopeRetryCount = Number(options._sgeScopeRetryCount) || 0;
  const retryForScopeChange = () => {
    if (scopeRetryCount >= 1) {
      const error = new Error('O projecto ou a sessão mudou durante a leitura. Repete a consulta depois de a ligação estabilizar.');
      error.code = 'SGE_READ_SCOPE_CHANGED';
      throw error;
    }
    return getDocs(queryOrColRef, { ...options, _sgeScopeRetryCount: scopeRetryCount + 1 });
  };
  const cacheable = !options.forceServer && scopeSensitive;
  const key = col + '|' + JSON.stringify([filters, orderByField, orderDir, limitN]);
  const now = Date.now();
  if (cacheable) {
    const cached = _sgeReadCache.get(key);
    if (cached && cached.expiresAt > now) {
      _sgeTraceRead('getDocs', col, { filters, orderByField, limitN }, 'cache-hit');
      return _sgeMakeSnapshot(cached.rows.map(_sgeCloneReadRow));
    }
    if (cached) _sgeReadCache.delete(key);
    const pending = _sgeReadInflight.get(key);
    if (pending) {
      const pendingGeneration = _sgeReadCacheGeneration;
      const pendingClient = _supabaseClient;
      _sgeTraceRead('getDocs', col, { filters, orderByField, limitN }, 'in-flight-shared');
      let pendingRows;
      try {
        pendingRows = await pending;
      } catch (error) {
        if (pendingGeneration !== _sgeReadCacheGeneration || pendingClient !== _supabaseClient) {
          return retryForScopeChange();
        }
        throw error;
      }
      if (pendingGeneration !== _sgeReadCacheGeneration || pendingClient !== _supabaseClient) {
        return retryForScopeChange();
      }
      return _sgeMakeSnapshot(pendingRows.map(_sgeCloneReadRow));
    }
  }
  _sgeTraceRead('getDocs', col, { filters, orderByField, limitN }, 'network');
  const cacheGeneration = _sgeReadCacheGeneration;
  const clientAtStart = _supabaseClient;
  const request = _fetchAllPages(col, filters, orderByField, orderDir, limitN, clientAtStart);
  if (cacheable) _sgeReadInflight.set(key, request);
  let rows = null;
  let retryScope = false;
  try {
    rows = await request;
    retryScope = clientAtStart !== _supabaseClient ||
      (scopeSensitive && cacheGeneration !== _sgeReadCacheGeneration);
    if (cacheable && !retryScope) _sgeSetReadCache(key, { rows: rows.map(_sgeCloneReadRow), expiresAt: Date.now() + _SGE_READ_CACHE_TTL_MS });
  } catch (error) {
    retryScope = clientAtStart !== _supabaseClient ||
      (scopeSensitive && cacheGeneration !== _sgeReadCacheGeneration);
    if (!retryScope && col === 'cfg') _sgeMarkCfgPermissionDenied(error);
    if (!retryScope) throw error;
  } finally {
    if (cacheable && _sgeReadInflight.get(key) === request) _sgeReadInflight.delete(key);
  }
  if (retryScope) return retryForScopeChange();
  return _sgeMakeSnapshot(rows);
}

async function getDocsFromServer(queryOrColRef) { return getDocs(queryOrColRef, { forceServer: true }); }

// ── getDoc ────────────────────────────────────────────────────────
async function getDoc(docRef, options = {}) {
  if (!_supabaseClient) throw new Error('[SGE-v6] Supabase não inicializado');
  await _assertAuthenticatedCfgRead(docRef.col);
  const cacheable = _SGE_READ_CACHE_TABLES.has(docRef.col);
  const key = 'doc|' + docRef.col + '|' + String(docRef.id);
  const cached = cacheable && _sgeReadCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    _sgeTraceRead('getDoc', docRef.col, { id: docRef.id }, 'cache-hit');
    const d = cached.row ? _sbRowToDoc(_sgeCloneReadRow(cached.row)) : null;
    return { exists: () => !!d, data: () => d, id: docRef.id };
  }
  if (cacheable && cached) _sgeReadCache.delete(key);
  const scopeRetryCount = Number(options._sgeScopeRetryCount) || 0;
  const retryForScopeChange = () => {
    if (scopeRetryCount >= 1) {
      const error = new Error('O projecto ou a sessão mudou durante a leitura. Repete a consulta depois de a ligação estabilizar.');
      error.code = 'SGE_READ_SCOPE_CHANGED';
      throw error;
    }
    return getDoc(docRef, { _sgeScopeRetryCount: scopeRetryCount + 1 });
  };
  const pending = cacheable && _sgeReadInflight.get(key);
  if (pending) {
    const pendingGeneration = _sgeReadCacheGeneration;
    const pendingClient = _supabaseClient;
    _sgeTraceRead('getDoc', docRef.col, { id: docRef.id }, 'in-flight-shared');
    let pendingRow;
    try {
      pendingRow = await pending;
    } catch (error) {
      if (pendingGeneration !== _sgeReadCacheGeneration || pendingClient !== _supabaseClient) {
        return retryForScopeChange();
      }
      throw error;
    }
    if (pendingGeneration !== _sgeReadCacheGeneration || pendingClient !== _supabaseClient) {
      return retryForScopeChange();
    }
    const d = pendingRow ? _sbRowToDoc(_sgeCloneReadRow(pendingRow)) : null;
    return { exists: () => !!d, data: () => d, id: docRef.id };
  }
  _sgeTraceRead('getDoc', docRef.col, { id: docRef.id }, 'network');
  const cacheGeneration = _sgeReadCacheGeneration;
  const clientAtStart = _supabaseClient;
  const request = (async () => {
    const { data, error } = await clientAtStart.from(docRef.col).select('*').eq('id', docRef.id).maybeSingle();
    if (error && error.code !== 'PGRST116') throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
    return data || null;
  })();
  if (cacheable) _sgeReadInflight.set(key, request);
  let row = null;
  let retryScope = false;
  try {
    row = await request;
    retryScope = clientAtStart !== _supabaseClient ||
      (cacheable && cacheGeneration !== _sgeReadCacheGeneration);
    if (cacheable && !retryScope) _sgeSetReadCache(key, { row: row ? _sgeCloneReadRow(row) : null, expiresAt: Date.now() + _SGE_READ_CACHE_TTL_MS });
  } catch (error) {
    retryScope = clientAtStart !== _supabaseClient ||
      (cacheable && cacheGeneration !== _sgeReadCacheGeneration);
    if (!retryScope && docRef.col === 'cfg') _sgeMarkCfgPermissionDenied(error);
    if (!retryScope) throw error;
  } finally {
    if (cacheable && _sgeReadInflight.get(key) === request) _sgeReadInflight.delete(key);
  }
  if (retryScope) return retryForScopeChange();
  const d = row ? _sbRowToDoc(_sgeCloneReadRow(row)) : null;
  return { exists: () => !!d, data: () => d, id: docRef.id };
}

// ── setDoc ────────────────────────────────────────────────────────
// Histórico é append-only: consultar IDs existentes e inserir apenas os novos.
// ignoreDuplicates gera resolução ON CONFLICT DO NOTHING, sem exigir UPDATE.
async function _insertHistoricoRows(rows) {
  if (!_supabaseClient || !_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');

  const porId = new Map();
  for (const row of (rows || [])) {
    if (row && row.id !== undefined && row.id !== null && String(row.id) !== '') {
      const id = String(row.id);
      if (!porId.has(id)) porId.set(id, { ...row, id });
    }
  }
  if (!porId.size) return 0;

  const idsCandidatos = [...porId.keys()];
  const { data: encontrados, error: erroConsulta } = await _supabaseClient
    .from('historico')
    .select('id')
    .in('id', idsCandidatos);
  if (erroConsulta) {
    throw new Error('[historico] Falha ao consultar identificadores existentes: ' + erroConsulta.message);
  }

  const existentes = new Set((encontrados || [])
    .filter(row => row && row.id !== undefined && row.id !== null)
    .map(row => String(row.id)));
  const novos = [...porId.values()].filter(row => !existentes.has(String(row.id)));
  if (!novos.length) return 0;

  const { error } = await _supabaseWrite
    .from('historico')
    .upsert(novos, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error('[historico] Falha ao inserir novos registos: ' + error.message);
  return novos.length;
}

async function setDoc(docRef, data, options) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');
  if (docRef.col === 'cfg') await _assertAuthenticatedCfgRead('cfg');

  const row = _docToSbRow(docRef.id, data);

  // Nunca actualizar um registo histórico já existente.
  if (docRef.col === 'historico') {
    await _insertHistoricoRows([row]);
    return;
  }

  if (options && options.merge) {
    // Ler o documento actual e fazer merge
    const { data: existing, error: readError } = await _supabaseClient
      .from(docRef.col).select('*').eq('id', docRef.id).maybeSingle();
    if (readError && readError.code !== 'PGRST116') {
      if (docRef.col === 'cfg') _sgeMarkCfgPermissionDenied(readError);
      throw Object.assign(new Error(readError.message), { code: readError.code, status: readError.status });
    }

    if (existing) {
      const expanded   = _expandDotNotation(data);
      const mergedData = _deepMerge(existing.data || {}, expanded);
      row.data         = mergedData;
    }
  }

  const { error } = await _supabaseWrite
    .from(docRef.col)
    .upsert(row, { onConflict: 'id' });

  if (error) {
    if (docRef.col === 'cfg') _sgeMarkCfgPermissionDenied(error);
    throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
  }
  _sgeInvalidateSupabaseReadCache(docRef.col, 'local-setDoc');
}

// ── updateDoc ─────────────────────────────────────────────────────
async function updateDoc(docRef, partialData) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');
  if (docRef.col === 'cfg') await _assertAuthenticatedCfgRead('cfg');

  // Histórico é append-only: não ler nem actualizar um registo já existente.
  if (docRef.col === 'historico') {
    await _insertHistoricoRows([_docToSbRow(docRef.id, partialData)]);
    return;
  }

  // Ler documento actual
  const { data: existing, error: readErr } = await _supabaseClient
    .from(docRef.col).select('*').eq('id', docRef.id).maybeSingle();

  if (readErr && readErr.code !== 'PGRST116') {
    if (docRef.col === 'cfg') _sgeMarkCfgPermissionDenied(readErr);
    throw Object.assign(new Error(readErr.message), { code: readErr.code, status: readErr.status });
  }

  const expanded = _expandDotNotation(partialData);
  const merged   = _deepMerge((existing && existing.data) || {}, expanded);
  const row      = { id: docRef.id, data: merged };

  const { error } = await _supabaseWrite
    .from(docRef.col)
    .upsert(row, { onConflict: 'id' });

  if (error) {
    if (docRef.col === 'cfg') _sgeMarkCfgPermissionDenied(error);
    throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
  }
  _sgeInvalidateSupabaseReadCache(docRef.col, 'local-updateDoc');
}

// ── deleteDoc ─────────────────────────────────────────────────────
async function deleteDoc(docRef) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');
  if (docRef.col === 'cfg') await _assertAuthenticatedCfgRead('cfg');
  const { error } = await _supabaseWrite.from(docRef.col).delete().eq('id', docRef.id);
  if (error) {
    if (docRef.col === 'cfg') _sgeMarkCfgPermissionDenied(error);
    throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
  }
  _sgeInvalidateSupabaseReadCache(docRef.col, 'local-deleteDoc');
}

// ── writeBatch ────────────────────────────────────────────────────
// Agrupa operações por colecção e envia-as em paralelo via upsert(array).
// Para 40 docs na mesma colecção: 1 upsert([...40 rows]) em vez de 40 setDoc.
// Operações de delete são agrupadas por colecção e enviadas como .in('id', [...]).
function writeBatch() {
  const ops = [];
  const batch = {
    set:    (ref, data, opts) => { ops.push({ type: 'set',    ref, data, opts }); },
    update: (ref, data)       => { ops.push({ type: 'update', ref, data }); },
    delete: (ref)             => { ops.push({ type: 'delete', ref }); },
    commit: async () => {
      if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');
      if (ops.length === 0) return;

      // ── Agrupar por colecção ──────────────────────────────────────
      const upsertByCol = new Map(); // col → [{id, data}]
      const historicoRows = [];      // histórico é append-only
      const deleteByCol = new Map(); // col → [id]
      const mergeOps    = [];        // operações merge (setDoc com merge:true) — individuais

      for (const op of ops) {
        const col = op.ref.col;
        if (op.type === 'delete') {
          if (!deleteByCol.has(col)) deleteByCol.set(col, []);
          deleteByCol.get(col).push(op.ref.id);
        } else if (op.type === 'set' && op.opts && op.opts.merge) {
          mergeOps.push(op); // merge precisa de leitura prévia — não faz parte do batch
        } else if (op.type === 'set' || op.type === 'update') {
          const row = _docToSbRow(op.ref.id, op.data);
          if (col === 'historico') {
            historicoRows.push(row);
          } else {
            if (!upsertByCol.has(col)) upsertByCol.set(col, []);
            upsertByCol.get(col).push(row);
          }
        }
      }

      // Bloquear cfg antes de iniciar qualquer pedido de escrita.
      const touchesCfg = upsertByCol.has('cfg') || deleteByCol.has('cfg') || mergeOps.some(op => op.ref.col === 'cfg');
      if (touchesCfg) await _assertAuthenticatedCfgRead('cfg');

      // ── Executar tudo em paralelo ─────────────────────────────────
      const promises = [];

      // Histórico: consultar IDs e inserir só os ausentes; conflitos concorrentes
      // são ignorados no PostgreSQL sem qualquer tentativa de UPDATE.
      if (historicoRows.length) {
        promises.push(_insertHistoricoRows(historicoRows));
      }

      // upsert em array por colecção (1 request por colecção)
      for (const [col, rows] of upsertByCol) {
        promises.push(
          _supabaseWrite.from(col).upsert(rows, { onConflict: 'id' })
            .then(({ error }) => { if (error) throw Object.assign(new Error('[batch upsert] ' + col + ': ' + error.message), { code: error.code, status: error.status }); })
        );
      }

      // delete em array por colecção (1 request por colecção)
      for (const [col, ids] of deleteByCol) {
        promises.push(
          _supabaseWrite.from(col).delete().in('id', ids)
            .then(({ error }) => { if (error) throw Object.assign(new Error('[batch delete] ' + col + ': ' + error.message), { code: error.code, status: error.status }); })
        );
      }

      // merge ops — sem alternativa ao individual (precisam de leitura)
      for (const op of mergeOps) {
        promises.push(setDoc(op.ref, op.data, op.opts));
      }

      try {
        await Promise.all(promises);
      } catch (error) {
        if (touchesCfg) _sgeMarkCfgPermissionDenied(error);
        throw error;
      }
      for (const col of new Set([...upsertByCol.keys(), ...deleteByCol.keys()])) {
        _sgeInvalidateSupabaseReadCache(col, 'local-writeBatch');
      }
    }
  };
  return batch;
}

// ══════════════════════════════════════════════════════════════════
// REALTIME — onSnapshot com canal multiplexado por tabela
// ══════════════════════════════════════════════════════════════════

const _MUX_MAX_RETRIES  = 5;
const _MUX_RETRY_DELAYS = [1000, 2000, 4000, 8000, 15000];

function _muxGetOrCreate(col) {
  if (_tableMux[col]) return _tableMux[col];

  const entry = {
    col,
    channel:     null,
    listeners:   new Map(),
    retryCount:  0,
    retryTimer:  null,
    dead:        false
  };
  _tableMux[col] = entry;

  function _makeRealtimeSnapshot(rows, changes, ref) {
    // getDocs já devolve a ordem pedida pelo servidor. Só aplicar a ordem
    // por ID quando a query não definiu orderBy.
    const orderedRows = ref && ref.orderByField
      ? [...rows]
      : [...rows].sort((a, b) => {
          const left = String(a && a.id || '');
          const right = String(b && b.id || '');
          return left < right ? -1 : left > right ? 1 : 0;
        });
    const docs = orderedRows.map(row => {
      const data = _sbRowToDoc(row);
      return { id: data.id, data: () => data, exists: () => true };
    });
    return {
      empty: docs.length === 0,
      size: docs.length,
      docs,
      forEach: fn => docs.forEach(fn),
      docChanges: () => changes
    };
  }

  function _rowMatchesListener(row, ref) {
    if (!row) return false;
    return _applyFiltersMemory([row], ref.filters || []).length > 0;
  }

  async function _refreshRealtimeListener(listener, notify = true) {
    const snap = await getDocs(listener.ref);
    const rows = snap.docs.map(doc => _docToSbRow(doc.id, doc.data()));
    const previousRows = listener.rows;
    const nextRows = new Map(rows.map(row => [String(row.id), row]));
    const changes = [];

    for (const row of rows) {
      const id = String(row.id);
      const previous = previousRows.get(id);
      if (!previous) {
        const data = _sbRowToDoc(row);
        changes.push({ type: 'added', doc: { id: data.id, data: () => data, exists: () => true } });
      } else if (JSON.stringify(previous) !== JSON.stringify(row)) {
        const data = _sbRowToDoc(row);
        changes.push({ type: 'modified', doc: { id: data.id, data: () => data, exists: () => true } });
      }
    }
    for (const [id, previous] of previousRows) {
      if (!nextRows.has(id)) {
        const data = _sbRowToDoc(previous);
        changes.push({ type: 'removed', doc: { id: data.id, data: () => data, exists: () => true } });
      }
    }

    listener.rows = nextRows;
    listener.needsRefresh = false;
    if (notify && changes.length) listener.cb(_makeRealtimeSnapshot(rows, changes, listener.ref));
  }

  async function _applyRealtimeEvent(listener, eventType, newRow, oldRow, notify = true) {
    if (listener.needsRefresh) {
      await _refreshRealtimeListener(listener, notify);
      return;
    }
    // Queries ordenadas ou limitadas precisam de conhecer os restantes registos
    // para preservar exactamente a ordenação e a janela visível.
    if (listener.ref.limitN || listener.ref.orderByField) {
      await _refreshRealtimeListener(listener, notify);
      return;
    }

    const id = String((newRow && newRow.id) || (oldRow && oldRow.id) || '');
    if (!id) {
      await _refreshRealtimeListener(listener, notify);
      return;
    }

    const previous = listener.rows.get(id) || null;
    if (eventType !== 'DELETE' && (!newRow || !newRow.data || typeof newRow.data !== 'object' || Array.isArray(newRow.data))) {
      await _refreshRealtimeListener(listener, notify);
      return;
    }

    const matches = eventType !== 'DELETE' && _rowMatchesListener(newRow, listener.ref);
    let change = null;
    if (matches) {
      listener.rows.set(id, newRow);
      const data = _sbRowToDoc(newRow);
      change = {
        type: previous ? 'modified' : 'added',
        doc: { id: data.id, data: () => data, exists: () => true }
      };
    } else if (previous) {
      listener.rows.delete(id);
      const data = _sbRowToDoc(previous);
      change = {
        type: 'removed',
        doc: { id: data.id, data: () => data, exists: () => true }
      };
    }

    if (change) {
      const rows = [...listener.rows.values()];
      if (notify) listener.cb(_makeRealtimeSnapshot(rows, [change], listener.ref));
    }
  }

  async function _notifyAll(eventType, newRow, oldRow) {
    if (_SGE_READ_CACHE_TABLES.has(col)) _sgeInvalidateSupabaseReadCache(col, 'realtime-event');
    for (const [, listener] of entry.listeners) {
      try {
        if (!listener.ready) {
          listener.pendingEvents.push({ eventType, newRow, oldRow });
          continue;
        }
        if (listener.ref._isDocRef) {
          const newDoc = newRow ? _sbRowToDoc(newRow) : null;
          if (newDoc && newDoc.id === listener.ref.id) {
            listener.cb({ exists: () => true, data: () => newDoc, id: listener.ref.id });
          } else if (eventType === 'DELETE' && oldRow && String(oldRow.id) === String(listener.ref.id)) {
            listener.cb({ exists: () => false, data: () => null, id: listener.ref.id });
          }
          continue;
        }
        listener.eventQueue = listener.eventQueue
          .then(() => _applyRealtimeEvent(listener, eventType, newRow, oldRow))
          .catch(e => {
            console.warn('[SGE-v6] Erro ao notificar listener:', e);
          });
        await listener.eventQueue;
      } catch(e) {
        console.warn('[SGE-v6] Erro ao notificar listener:', e);
      }
    }
  }

  function _connect() {
    // Nunca abrir/reabrir canais Realtime sem conectividade confirmada.
    if (navigator.onLine === false || window.__SGE_OFFLINE_MODE === true) return;
    if (!_supabaseClient || entry.dead || entry.listeners.size === 0) return;
    if (entry.channel) {
      try { _supabaseClient.removeChannel(entry.channel); } catch(_) {}
      entry.channel = null;
    }

    const ch = _supabaseClient
      .channel('sge_mux_' + col + '_' + Date.now())
      .on('postgres_changes',
        { event: '*', schema: 'public', table: col },
        payload => {
          const { eventType, new: newRow, old: oldRow } = payload;
          _notifyAll(eventType, newRow, oldRow).catch(() => {});
        }
      )
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          entry.retryCount = 0;
          clearTimeout(entry.retryTimer);
          entry.retryTimer = null;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          try { _supabaseClient.removeChannel(ch); } catch(_) {}
          entry.channel = null;

          // O estado offline não consome tentativas nem agenda reconexões.
          if (navigator.onLine === false || window.__SGE_OFFLINE_MODE === true) return;
          if (entry.listeners.size === 0) return;
          entry.retryCount++;

          if (entry.retryCount > _MUX_MAX_RETRIES) {
            entry.dead = true;
            console.warn(`[SGE-v6] Realtime desactivado para "${col}" após ${_MUX_MAX_RETRIES} tentativas.`);
            entry.listeners.forEach(({ errCb }) => {
              try { if (errCb) errCb(new Error(`Realtime indisponível: "${col}"`)); } catch(_) {}
            });
            return;
          }

          const delay = _MUX_RETRY_DELAYS[Math.min(entry.retryCount - 1, _MUX_RETRY_DELAYS.length - 1)];
          console.warn(`[SGE-v6] Realtime retry ${entry.retryCount}/${_MUX_MAX_RETRIES} em ${delay}ms para "${col}"`);
          entry.retryTimer = setTimeout(_connect, delay);
        }
      });

    entry.channel = ch;
  }

  // A ligação só é iniciada depois de o primeiro listener estar registado.
  // Expor o método na entrada permite reutilizar o mesmo canal multiplexado.
  entry.connect = _connect;
  return entry;
}

function onSnapshot(queryOrDocRef, callback, errorCallback, sessionChecked = false) {
  if (!_supabaseClient) {
    if (errorCallback) errorCallback(new Error('[SGE-v6] Supabase não inicializado'));
    return () => {};
  }

  const col = queryOrDocRef.col;
  if (col === 'cfg' && !sessionChecked) {
    let cancelled = false;
    let innerUnsubscribe = null;
    _assertAuthenticatedCfgRead(col).then(() => {
      if (!cancelled) innerUnsubscribe = onSnapshot(queryOrDocRef, callback, errorCallback, true);
    }).catch(error => { if (!cancelled && errorCallback) errorCallback(error); });
    return () => {
      cancelled = true;
      if (typeof innerUnsubscribe === 'function') innerUnsubscribe();
    };
  }
  _sgeTraceRead('onSnapshot', col, { filters: queryOrDocRef.filters || [], limitN: queryOrDocRef.limitN || null }, 'subscribe');
  const listenId = ++_muxSeq;
  const entry = _muxGetOrCreate(col);
  const listener = {
    ref: queryOrDocRef,
    cb: callback,
    errCb: errorCallback,
    rows: new Map(),
    ready: false,
    pendingEvents: [],
    needsRefresh: false,
    // Serializar eventos por listener: refreshes de queries ordenadas/limitadas
    // não podem terminar fora de ordem e substituir uma cache mais recente.
    eventQueue: Promise.resolve()
  };

  // Registar antes da leitura inicial para não perder eventos recebidos durante o fetch.
  if (!entry.dead) {
    entry.listeners.set(listenId, listener);
    if (typeof entry.connect === 'function' && !entry.channel) entry.connect();
  }

  const initialFetch = queryOrDocRef._isDocRef
    ? getDoc(queryOrDocRef).then(snap => {
        listener.ready = true;
        callback(snap);
        const pending = listener.pendingEvents.splice(0);
        pending.forEach(event => {
          if (event.eventType === 'DELETE' && event.oldRow && String(event.oldRow.id) === String(queryOrDocRef.id)) {
            callback({ exists: () => false, data: () => null, id: queryOrDocRef.id });
          } else if (event.newRow && String(event.newRow.id) === String(queryOrDocRef.id)) {
            const data = _sbRowToDoc(event.newRow);
            callback({ exists: () => true, data: () => data, id: queryOrDocRef.id });
          }
        });
      })
    : getDocs(queryOrDocRef).then(snap => {
        const rows = snap.docs.map(doc => _docToSbRow(doc.id, doc.data()));
        listener.rows = new Map(rows.map(row => [String(row.id), row]));
        const pending = listener.pendingEvents.splice(0);
        return pending.reduce((promise, event) => promise.then(() =>
          _applyRealtimeEvent(listener, event.eventType, event.newRow, event.oldRow, false)), Promise.resolve())
          .then(() => {
            listener.ready = true;
            const currentRows = [...listener.rows.values()];
            const changes = currentRows.map(row => ({
              type: 'added',
              doc: { id: String(row.id), data: () => _sbRowToDoc(row), exists: () => true }
            }));
            callback(_makeRealtimeSnapshot(currentRows, changes, queryOrDocRef));
          });
      });

  initialFetch.catch(err => {
    listener.pendingEvents.splice(0);
    listener.ready = true;
    listener.needsRefresh = !queryOrDocRef._isDocRef;
    if (errorCallback) errorCallback(err);
  });

  return () => {
    const current = _tableMux[col];
    if (!current) return;
    current.listeners.delete(listenId);
    if (current.listeners.size === 0 && !current.dead) {
      clearTimeout(current.retryTimer);
      try { if (current.channel && _supabaseClient) _supabaseClient.removeChannel(current.channel); } catch(_) {}
      delete _tableMux[col];
    }
  };
}

// Suspender sockets Realtime quando a ligação cai; retomar apenas no evento online.
window.addEventListener('offline', () => {
  Object.values(_tableMux).forEach(entry => {
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    if (entry.channel) {
      try { if (_supabaseClient) _supabaseClient.removeChannel(entry.channel); } catch (_) {}
      entry.channel = null;
    }
  });
});
window.addEventListener('online', () => {
  if (window.__SGE_OFFLINE_MODE === true) return;
  Object.values(_tableMux).forEach(entry => {
    if (!entry.dead && entry.listeners.size && typeof entry.connect === 'function') {
      entry.connect();
    }
  });
});

async function enableNetwork()  { return true; }
async function disableNetwork() {
  Object.values(_tableMux).forEach(e => {
    e.dead = true;
    clearTimeout(e.retryTimer);
    try { if (e.channel && _supabaseClient) _supabaseClient.removeChannel(e.channel); } catch(_) {}
  });
  return true;
}
async function terminate() {
  await disableNetwork();
  Object.keys(_tableMux).forEach(k => delete _tableMux[k]);
  Object.values(_channels).forEach(ch => {
    try { if (_supabaseClient) _supabaseClient.removeChannel(ch); } catch(_) {}
  });
  _channels = {};
}

// ── Helper de limpeza para Supabase ─────────────────────────────
function cleanSupabaseData(obj) {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanSupabaseData);
  const clean = {};
  for (const k of Object.keys(obj)) {
    if (typeof obj[k] !== 'function' && obj[k] !== undefined) {
      clean[k] = cleanSupabaseData(obj[k]);
    }
  }
  return clean;
}
window.cleanSupabaseData = cleanSupabaseData;

// ══════════════════════════════════════════════════════════════════
// PONTO DE ENTRADA — inicialização principal
// ══════════════════════════════════════════════════════════════════

(async function _sgeSupabaseMain() {

  // Invalidar leituras de qualquer cliente/projecto anterior antes de validar o activo.
  _sgeInvalidateSupabaseReadCache(null, 'supabase-client-bootstrap');

  // 1. Determinar config activa
  await _singleSchoolBoot();

  // Mesmo sem confirmação central, o cliente local pode ser criado para restaurar
  // uma sessão Offline. O Sync verifica _SGE_GLOBAL_DB_UNVERIFIED e bloqueia o remoto.

  const supabaseConfig = window._SGE_ACTIVE_CFG || (navigator.onLine === false ? window._readStoredCfg() : null);

  if (!supabaseConfig || !_cfgValida(supabaseConfig)) {
    window._SB_CONFIG_MISSING = true;
    console.warn('[SGE-v6] Config não encontrada — aguardando activação da escola');
    window.dispatchEvent(new Event('supabase-ready'));
    return;
  }

  console.log('[SGE-v6] 🔌 A inicializar Supabase para escola:', supabaseConfig.projectId,
              '|', supabaseConfig.supabaseUrl);

  // 2. Criar cliente Supabase (leitura + realtime)
  try {
    _supabaseClient = window.supabase.createClient(
      supabaseConfig.supabaseUrl,
      supabaseConfig.supabaseAnonKey,
      {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'sb-' + supabaseConfig.projectId + '-auth-token' },
        realtime: {
          params: {
            eventsPerSecond:    40,
            heartbeatIntervalMs: 15000
          },
          reconnectAfterMs: tries => [500, 1000, 2000, 5000, 10000][Math.min(tries, 4)],
          timeout: 20000
        },
        db: { schema: 'public' }
      }
    );
    if (_supabaseClient.auth && typeof _supabaseClient.auth.onAuthStateChange === 'function') {
      _supabaseClient.auth.onAuthStateChange(event => {
        if (['SIGNED_IN','SIGNED_OUT','TOKEN_REFRESHED','USER_UPDATED','PASSWORD_RECOVERY'].includes(event)) {
          _sgeInvalidateSupabaseReadCache(null, 'auth-' + event.toLowerCase());
        }
      });
    }
  } catch(eClient) {
    console.error('[SGE-v6] Erro ao criar cliente Supabase:', eClient);
    window._SB_CONFIG_MISSING = true;
    window.dispatchEvent(new Event('supabase-ready'));
    return;
  }

  // 2.1. Negociar a geração do reset ANTES de publicar o cliente.
  // Sem este cabeçalho, o PostgreSQL rejeitará qualquer escrita após a activação
  // da barreira de geração, incluindo sessões antigas ainda abertas.
  try {
    let generationTimeout = null;
    const generationResult = await Promise.race([
      _supabaseClient.rpc('sge_get_reset_generation'),
      new Promise((_, reject) => {
        generationTimeout = setTimeout(() => {
          const error = new Error('Tempo limite ao validar a geração de segurança.');
          error.sgeTransient = true;
          reject(error);
        }, 5000);
      })
    ]).finally(() => clearTimeout(generationTimeout));
    const { data: resetGeneration, error: resetGenerationError } = generationResult;

    if (resetGenerationError) {
      throw new Error(resetGenerationError.message || 'Falha ao validar a geração de reset.');
    }

    if (
      (typeof resetGeneration !== 'number' && typeof resetGeneration !== 'string') ||
      (typeof resetGeneration === 'string' && !/^\d+$/.test(resetGeneration)) ||
      (typeof resetGeneration === 'number' && !Number.isSafeInteger(resetGeneration))
    ) {
      throw new Error('O servidor não devolveu uma geração de reset válida.');
    }

    const generation = Number(resetGeneration);
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new Error('Geração de reset inválida.');
    }
    if (!_supabaseClient.rest || !_supabaseClient.rest.headers) {
      throw new Error('O cliente Supabase não permite configurar o cabeçalho de segurança.');
    }
    const generationHeaders = { ..._supabaseClient.rest.headers };
    const clientInfoKey = Object.keys(generationHeaders).find(key => key.toLowerCase() === 'x-client-info') || 'X-Client-Info';
    const clientInfoBase = String(generationHeaders[clientInfoKey] || '').replace(/(^|\s)sge-generation=\d+/g, '').trim();
    generationHeaders[clientInfoKey] = (clientInfoBase + ' sge-generation=' + generation).trim();
    generationHeaders['x-sge-generation'] = String(generation);
    _supabaseClient.headers = generationHeaders;      _supabaseClient.rest.headers = generationHeaders;
      if (_supabaseClient.functions && _supabaseClient.functions.headers) {
        _supabaseClient.functions.headers = { ...generationHeaders };
      }
    window._SGE_RESET_GENERATION = generation;
    window._SGE_RESET_GENERATION_CHECKED_AT = Date.now();
    window._SGE_GENERATION_PENDING = false;
    console.log('[SGE-v6] Geração de segurança carregada:', generation);
  } catch (eGeneration) {
    const message = String(eGeneration && (eGeneration.message || eGeneration) || '').toLowerCase();
    const transient = !!(eGeneration && eGeneration.sgeTransient) ||
      navigator.onLine === false ||
      /failed to fetch|fetch failed|network|timeout|timed out|offline|connection|load failed|temporar|econn|enotfound|gateway|service unavailable/i.test(message);
    if (!transient) {
      console.error('[SGE-v6] Sincronização bloqueada: não foi possível validar a geração do reset.', eGeneration);
      window._SB_CONFIG_MISSING = true;
      window._SB_INIT_ERROR = 'Não foi possível validar a segurança da sincronização: ' + (eGeneration.message || eGeneration);
      window.dispatchEvent(new Event('supabase-ready'));
      return;
    }
    // A indisponibilidade de rede não pode impedir o acesso à sessão e aos dados
    // locais. A sincronização continua fechada até validar a geração no servidor.
    window._SGE_GENERATION_PENDING = true;
    console.warn('[SGE-v6] Geração de segurança pendente por indisponibilidade de rede; acesso local permitido, escrita remota protegida.');
  }

  // 3. Escritas usam o mesmo cliente autenticado; nunca existe service_role no browser.
  _supabaseWrite = _supabaseClient;

  // 4. Publicar o cliente ANTES de qualquer pedido de rede.
  // A verificação de conectividade pode ficar pendurada em certas redes/PWA;
  // ela nunca deve impedir o app.js de receber window._SB e iniciar o Sync.
  window._SB = {
    // Meta
    _isSupabase:       true,
    _schoolId:         supabaseConfig.projectId,
    _schoolUrl:        supabaseConfig.supabaseUrl,

    // Clientes
    db:                { _supabaseClient, _supabaseClientWrite: _supabaseWrite, _supabaseUrl: supabaseConfig.supabaseUrl },
    _client:           _supabaseClient,
    _clientWrite:      _supabaseWrite,

    // API compatível com Supabase
    doc, setDoc, updateDoc, getDoc,
    collection, getDocs, getDocsFromServer,
    deleteDoc, writeBatch,
    onSnapshot, query, where, orderBy, limit, startAfter,
    enableNetwork, disableNetwork, terminate
  };
  window._SB_CONFIG_MISSING = false;
  window._SB_INIT_ERROR = null;
  _startGlobalDatabaseWatch();

  console.log('[SGE-v6] ✅ Cliente Supabase criado e disponibilizado | Escola:', supabaseConfig.label);
  // Avisar imediatamente: o app.js já pode usar o cliente autenticado.
  window.dispatchEvent(new Event('supabase-ready'));

  // A RPC sge_get_reset_generation acima já confirmou a ligação ao servidor.
  // Evitar uma segunda leitura de cfg apenas para produzir uma mensagem de diagnóstico.

})().catch(err => {
  console.error('[SGE-v6] Erro crítico na inicialização:', err);
  window._SB_CONFIG_MISSING = true;
  window.dispatchEvent(new Event('supabase-ready'));
});
