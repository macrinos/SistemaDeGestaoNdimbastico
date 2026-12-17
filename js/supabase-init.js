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

/**
 * Ordem de prioridade:
 *   1. Parâmetro ?c= na URL (prioridade absoluta — define a escola)
 *   2. Cookie sge_c_param (última URL visitada com ?c=)
 *   3. Config guardada para a escola activa (sge_school_id → sge_cfg_school_{id})
 *   4. Config genérica sge_supabase_config (retrocompatibilidade)
 */
async function _singleSchoolBoot() {
  // Instalação dedicada a uma única escola: sem parâmetros de activação,
  // cookies de escolas, Supabase ou chaves privilegiadas no navegador.
  const cfg = {
    supabaseUrl: 'https://fffnlfuaivihjyychffy.supabase.co',
    supabaseAnonKey: 'sb_publishable_Lj-4lWArbWn4v-1yo4jWtQ_6xS8lvVl',
    supabaseServiceRoleKey: '',
    label: 'SGE Escolar',
    projectId: 'fffnlfuaivihjyychffy'
  };
  [
    'sge_active_fb_config','sge_firebase_config','sge_supabase_config','sge_lic_state',
    'sge_firebase_active_label','sge_firebase_saved_dbs','sge_supabase_active_label','sge_supabase_saved_dbs','sge_last_project_id',
    'sge_adm_session_id','sge_c_param','sge_lic_param'
  ].forEach(k => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch(e) {} });
  try { document.cookie = 'sge_c_param=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'; } catch(e) {}
  window._SGE_NOT_ACTIVATED = false;
  window._SGE_ACTIVE_CFG = cfg;
  _writeAllLayers(_CFG_KEY, cfg);
}
// API pública para leitura/escrita de config (usada por módulos externos)
window._readStoredCfg = function() {
  // Prioridade: config activa em memória → storage por escola → storage genérico
  if (window._SGE_ACTIVE_CFG && _cfgValida(window._SGE_ACTIVE_CFG)) {
    return window._SGE_ACTIVE_CFG;
  }
  try {
    const sid = localStorage.getItem(_SCHOOL_KEY);
    if (sid) {
      const cfg = _readLayer(_schoolStorageKey(sid));
      if (_cfgValida(cfg)) return cfg;
    }
  } catch(e) {}
  return _readLayer(_CFG_KEY) || null;
};

window._writeCfgAllLayers = function(cfgObj) {
  if (!cfgObj) return;
  _writeAllLayers(_CFG_KEY, cfgObj);
  if (cfgObj.projectId) {
    _writeAllLayers(_schoolStorageKey(cfgObj.projectId), cfgObj);
    try { localStorage.setItem(_SCHOOL_KEY, cfgObj.projectId); } catch(e) {}
  }
  window._SGE_ACTIVE_CFG = cfgObj;
};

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
      else if (op === 'in')  q = q.in(field, Array.isArray(value) ? value : []);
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
      if (op === 'in')  return Array.isArray(value) && value.some(v => String(v) === strDocVal);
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

async function _fetchAllPages(tableName, filters, orderByField, orderDir, limitN) {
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
    let q = _supabaseClient.from(tableName).select('*');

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
    if (error) throw new Error(error.message);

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

// ── Cache curto de leituras REST ───────────────────────────────────
// Realtime invalida o cache; o TTL é uma salvaguarda para leituras repetidas
// entre renders, mudanças de separador e rotinas concorrentes.
const _readQueryCache = new Map();
const _readQueryInflight = new Map();
const _readQueryEpoch = new Map();
const _READ_QUERY_CACHE_TTL = 12000;

function _invalidateReadQueryCache(tableName) {
  const table = String(tableName || '');
  _readQueryEpoch.set(table, (_readQueryEpoch.get(table) || 0) + 1);
  const prefix = table + '|';
  for (const key of _readQueryCache.keys()) {
    if (key.startsWith(prefix)) _readQueryCache.delete(key);
  }
  for (const key of _readQueryInflight.keys()) {
    if (key.startsWith(prefix)) _readQueryInflight.delete(key);
  }
}

function _snapshotFromRows(rows) {
  const docs = (rows || []).map(row => {
    const d = _sbRowToDoc(row);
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

function _queryCacheKey(queryOrColRef) {
  return String(queryOrColRef.col) + '|' + JSON.stringify({
    filters: queryOrColRef.filters || [],
    orderByField: queryOrColRef.orderByField || null,
    orderDir: queryOrColRef.orderDir || 'desc',
    limitN: queryOrColRef.limitN || null
  });
}

async function _getDocsSnapshot(queryOrColRef, forceNetwork) {
  if (!_supabaseClient) throw new Error('[SGE-v6] Supabase não inicializado');
  const key = _queryCacheKey(queryOrColRef);
  const tableEpoch = _readQueryEpoch.get(String(queryOrColRef.col)) || 0;
  const now = Date.now();
  if (!forceNetwork) {
    const cached = _readQueryCache.get(key);
    if (cached && cached.expiresAt > now) return cached.snapshot;
    if (_readQueryInflight.has(key)) return _readQueryInflight.get(key);
  }

  const request = _fetchAllPages(
    queryOrColRef.col,
    queryOrColRef.filters || [],
    queryOrColRef.orderByField || null,
    queryOrColRef.orderDir || 'desc',
    queryOrColRef.limitN || null
  ).then(rows => {
    const snapshot = _snapshotFromRows(rows);
    if (!forceNetwork && (_readQueryEpoch.get(String(queryOrColRef.col)) || 0) === tableEpoch) {
      _readQueryCache.set(key, { snapshot, expiresAt: Date.now() + _READ_QUERY_CACHE_TTL });
      // Limite defensivo para não reter consultas antigas indefinidamente.
      while (_readQueryCache.size > 150) _readQueryCache.delete(_readQueryCache.keys().next().value);
    }
    return snapshot;
  }).finally(() => {
    if (_readQueryInflight.get(key) === request) _readQueryInflight.delete(key);
  });

  if (!forceNetwork) _readQueryInflight.set(key, request);
  return request;
}

// ── getDocs ───────────────────────────────────────────────────────
async function getDocs(queryOrColRef) {
  return _getDocsSnapshot(queryOrColRef, false);
}

// getDocsFromServer mantém a semântica explícita de leitura fresca.
async function getDocsFromServer(queryOrColRef) {
  return _getDocsSnapshot(queryOrColRef, true);
}

// ── getDoc ────────────────────────────────────────────────────────
async function getDoc(docRef) {
  if (!_supabaseClient) throw new Error('[SGE-v6] Supabase não inicializado');

  const { data, error } = await _supabaseClient
    .from(docRef.col)
    .select('*')
    .eq('id', docRef.id)
    .maybeSingle();

  if (error && error.code !== 'PGRST116') throw new Error(error.message);

  const d = data ? _sbRowToDoc(data) : null;
  return { exists: () => !!d, data: () => d, id: docRef.id };
}

// ── setDoc ────────────────────────────────────────────────────────
async function setDoc(docRef, data, options) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');

  const row = _docToSbRow(docRef.id, data);

  if (options && options.merge) {
    // Ler o documento actual e fazer merge
    const { data: existing } = await _supabaseClient
      .from(docRef.col).select('*').eq('id', docRef.id).maybeSingle();

    if (existing) {
      const expanded   = _expandDotNotation(data);
      const mergedData = _deepMerge(existing.data || {}, expanded);
      row.data         = mergedData;
    }
  }

  const { error } = await _supabaseWrite
    .from(docRef.col)
    .upsert(row, { onConflict: 'id' });

  if (error) throw new Error(error.message);
  _invalidateReadQueryCache(docRef.col);
}

// ── updateDoc ─────────────────────────────────────────────────────
async function updateDoc(docRef, partialData) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');

  // Ler documento actual
  const { data: existing, error: readErr } = await _supabaseClient
    .from(docRef.col).select('*').eq('id', docRef.id).maybeSingle();

  if (readErr && readErr.code !== 'PGRST116') throw new Error(readErr.message);

  const expanded = _expandDotNotation(partialData);
  const merged   = _deepMerge((existing && existing.data) || {}, expanded);
  const row      = { id: docRef.id, data: merged };

  const { error } = await _supabaseWrite
    .from(docRef.col)
    .upsert(row, { onConflict: 'id' });

  if (error) throw new Error(error.message);
  _invalidateReadQueryCache(docRef.col);
}

// ── deleteDoc ─────────────────────────────────────────────────────
async function deleteDoc(docRef) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');
  const { error } = await _supabaseWrite.from(docRef.col).delete().eq('id', docRef.id);
  if (error) throw new Error(error.message);
  _invalidateReadQueryCache(docRef.col);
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
          if (!upsertByCol.has(col)) upsertByCol.set(col, []);
          upsertByCol.get(col).push(_docToSbRow(op.ref.id, op.data));
        }
      }

      // ── Executar tudo em paralelo ─────────────────────────────────
      const promises = [];

      // upsert em array por colecção (1 request por colecção)
      for (const [col, rows] of upsertByCol) {
        promises.push(
          _supabaseWrite.from(col).upsert(rows, { onConflict: 'id' })
            .then(({ error }) => { if (error) throw new Error('[batch upsert] ' + col + ': ' + error.message); })
        );
      }

      // delete em array por colecção (1 request por colecção)
      for (const [col, ids] of deleteByCol) {
        promises.push(
          _supabaseWrite.from(col).delete().in('id', ids)
            .then(({ error }) => { if (error) throw new Error('[batch delete] ' + col + ': ' + error.message); })
        );
      }

      // merge ops — sem alternativa ao individual (precisam de leitura)
      for (const op of mergeOps) {
        promises.push(setDoc(op.ref, op.data, op.opts));
      }

      await Promise.all(promises);
      for (const col of new Set(ops.map(op => op.ref.col))) _invalidateReadQueryCache(col);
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

  function _listenerMatches(docData, ref) {
    return (ref.filters || []).every(([field, op, value]) => {
      const actual = docData[field];
      const actualText = actual !== undefined && actual !== null ? String(actual) : '';
      const expectedText = value !== undefined && value !== null ? String(value) : '';
      if (op === '==') return actualText === expectedText;
      if (op === '!=') return actualText !== expectedText;
      if (op === 'in') return Array.isArray(value) && value.some(v => String(v) === actualText);
      if (op === '>') return actualText > expectedText;
      if (op === '>=') return actualText >= expectedText;
      if (op === '<') return actualText < expectedText;
      if (op === '<=') return actualText <= expectedText;
      if (op === 'array-contains') return Array.isArray(actual) && actual.includes(value);
      return true;
    });
  }

  function _listenerSnapshot(listener, changes) {
    let rows = [...listener.cache.values()];
    const ref = listener.ref;
    const hasDirectOrder = !!(ref.orderByField && _DIRECT_COLS.has(ref.orderByField));
    const orderField = hasDirectOrder ? ref.orderByField : 'id';
    const ascending = hasDirectOrder ? ref.orderDir !== 'desc' : true;
    rows.sort((a, b) => {
      const av = a[orderField] == null ? '' : a[orderField];
      const bv = b[orderField] == null ? '' : b[orderField];
      const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
      return ascending ? cmp : -cmp;
    });
    if (ref.limitN) rows = rows.slice(0, ref.limitN);
    const docs = rows.map(d => ({ id: d.id, data: () => d, exists: () => true }));
    return {
      empty: docs.length === 0,
      size: docs.length,
      docs,
      forEach: fn => docs.forEach(fn),
      docChanges: () => changes
    };
  }

  function _applyListenerEvent(listener, eventType, newDoc, oldDoc) {
    const ref = listener.ref;
    if (ref._isDocRef) {
      if (eventType === 'DELETE' && oldDoc && String(oldDoc.id) === String(ref.id)) {
        listener.cb({ exists: () => false, data: () => null, id: ref.id });
      } else if (newDoc && String(newDoc.id) === String(ref.id)) {
        listener.cb({ exists: () => true, data: () => newDoc, id: ref.id });
      }
      return;
    }

    // Queries limitadas precisam de voltar ao servidor para preencher a janela
    // quando um registo sai do conjunto ordenado. As colecções sem limite são
    // actualizadas incrementalmente, sem um GET completo por evento Realtime.
    if (ref.limitN) {
      getDocsFromServer(ref).then(snap => {
        listener.cache = new Map(snap.docs.map(d => {
          const data = d.data ? d.data() : d;
          return [String(data.id || d.id), data];
        }));
        const changes = snap.docs.map(d => ({ type: 'modified', doc: d }));
        listener.cb({ ...snap, docChanges: () => changes });
      }).catch(err => listener.errCb && listener.errCb(err));
      return;
    }

    const id = String((newDoc && newDoc.id) || (oldDoc && oldDoc.id) || '');
    if (!id) return;
    const existed = listener.cache.has(id);
    let change = null;

    if (eventType === 'DELETE') {
      if (existed) {
        const removed = listener.cache.get(id);
        listener.cache.delete(id);
        change = { type: 'removed', doc: { id, data: () => removed, exists: () => true } };
      }
    } else if (newDoc && _listenerMatches(newDoc, ref)) {
      listener.cache.set(id, newDoc);
      change = { type: existed ? 'modified' : 'added', doc: { id, data: () => newDoc, exists: () => true } };
    } else if (existed) {
      const removed = listener.cache.get(id);
      listener.cache.delete(id);
      change = { type: 'removed', doc: { id, data: () => removed, exists: () => true } };
    }

    if (change) listener.cb(_listenerSnapshot(listener, [change]));
  }

  function _notifyAll(eventType, newRow, oldRow) {
    _invalidateReadQueryCache(col);
    const newDoc = newRow ? _sbRowToDoc(newRow) : null;
    const oldDoc = oldRow ? _sbRowToDoc(oldRow) : null;

    for (const listener of entry.listeners.values()) {
      try {
        if (!listener.ready) {
          listener.pending.push({ eventType, newDoc, oldDoc });
          continue;
        }
        _applyListenerEvent(listener, eventType, newDoc, oldDoc);
      } catch(e) {
        console.warn('[SGE-v6] Erro ao notificar listener:', e);
      }
    }
  }

  function _connect() {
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
          _notifyAll(eventType, newRow, oldRow);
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

  // Expor a ligação para que onSnapshot a inicie depois de registar o primeiro listener.
  entry.connect = _connect;
  return entry;
}

function onSnapshot(queryOrDocRef, callback, errorCallback) {
  if (!_supabaseClient) {
    if (errorCallback) errorCallback(new Error('[SGE-v6] Supabase não inicializado'));
    return () => {};
  }

  const col = queryOrDocRef.col;
  const listenId = ++_muxSeq;
  const entry = _muxGetOrCreate(col);
  const listener = {
    ref: queryOrDocRef,
    cb: callback,
    errCb: errorCallback,
    cache: new Map(),
    ready: false,
    pending: []
  };
  if (!entry.dead) {
    entry.listeners.set(listenId, listener);
    // _muxGetOrCreate cria a estrutura sem ligar (ainda não havia listeners).
    // Só agora é seguro abrir o canal Realtime.
    if (typeof entry.connect === 'function') entry.connect();
  }

  // Registar primeiro o listener e só depois fazer o fetch inicial. Eventos
  // recebidos durante a leitura ficam em pending e são aplicados após o snapshot.
  const initialFetch = (queryOrDocRef._isDocRef
    ? getDoc(queryOrDocRef).then(snap => {
        listener.ready = true;
        callback(snap);
        const pending = listener.pending.splice(0);
        pending.forEach(ev => _applyListenerEvent(listener, ev.eventType, ev.newDoc, ev.oldDoc));
      })
    : getDocs(queryOrDocRef).then(snap => {
        listener.cache = new Map(snap.docs.map(d => {
          const data = d.data ? d.data() : d;
          return [String(data.id || d.id), data];
        }));
        listener.ready = true;
        callback(snap);
        const pending = listener.pending.splice(0);
        pending.forEach(ev => _applyListenerEvent(listener, ev.eventType, ev.newDoc, ev.oldDoc));
      })
  );

  initialFetch.catch(err => {
    if (errorCallback) errorCallback(err);
  });

  return () => {
    const e = _tableMux[col];
    if (!e) return;
    e.listeners.delete(listenId);
    if (e.listeners.size === 0 && !e.dead) {
      clearTimeout(e.retryTimer);
      try { if (e.channel && _supabaseClient) _supabaseClient.removeChannel(e.channel); } catch(_) {}
      delete _tableMux[col];
    }
  };
}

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

  // 1. Determinar config activa
  await _singleSchoolBoot();

  const supabaseConfig = window._SGE_ACTIVE_CFG || window._readStoredCfg();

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
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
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
    const { data: resetGeneration, error: resetGenerationError } =
      await _supabaseClient.rpc('sge_get_reset_generation');
    const generation = Number(resetGeneration);
    if (resetGenerationError || !Number.isSafeInteger(generation) || generation < 0) {
      throw new Error(resetGenerationError?.message || 'Geração de reset inválida.');
    }
    if (!_supabaseClient.rest || !_supabaseClient.rest.headers) {
      throw new Error('O cliente Supabase não permite configurar o cabeçalho de segurança.');
    }
    const generationHeaders = { ..._supabaseClient.rest.headers };
      const clientInfoKey = Object.keys(generationHeaders).find(key => key.toLowerCase() === 'x-client-info') || 'X-Client-Info';
      const clientInfoBase = String(generationHeaders[clientInfoKey] || '').replace(/\s+sge-generation=\d+/g, '').trim();
      generationHeaders[clientInfoKey] = (clientInfoBase + ' sge-generation=' + generation).trim();
      delete generationHeaders['x-sge-generation'];
      delete generationHeaders['X-SGE-GENERATION'];
      _supabaseClient.rest.headers = generationHeaders;
      if (_supabaseClient.functions && _supabaseClient.functions.headers) {
        _supabaseClient.functions.headers = { ...generationHeaders };
      }
    window._SGE_RESET_GENERATION = generation;
    console.log('[SGE-v6] Geração de segurança carregada:', generation);
  } catch (eGeneration) {
    console.error('[SGE-v6] Sincronização bloqueada: não foi possível validar a geração do reset.', eGeneration);
    window._SB_CONFIG_MISSING = true;
    window._SB_INIT_ERROR = 'Não foi possível validar a segurança da sincronização: ' + (eGeneration.message || eGeneration);
    window.dispatchEvent(new Event('supabase-ready'));
    return;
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

  console.log('[SGE-v6] ✅ Cliente Supabase criado e disponibilizado | Escola:', supabaseConfig.label);
  // Avisar imediatamente: o app.js já pode usar o cliente autenticado.
  window.dispatchEvent(new Event('supabase-ready'));

  // 5. Não efectuar uma leitura anónima à tabela cfg durante o arranque.
  // O primeiro acesso aos dados é iniciado pelo app após sge-login-ok,
  // quando Supabase Auth já restaurou a sessão autenticada.

})().catch(err => {
  console.error('[SGE-v6] Erro crítico na inicialização:', err);
  window._SB_CONFIG_MISSING = true;
  window.dispatchEvent(new Event('supabase-ready'));
});
