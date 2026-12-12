// js/supabase-init.js
/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — SUPABASE INIT v6 (Isolamento por Escola)
 *
 * CORRECÇÕES v6:
 * 1. O parâmetro ?c= tem PRIORIDADE ABSOLUTA sobre localStorage/cookies
 * 2. A configuração é sempre isolada por escola (chave inclui projectId)
 * 3. Ao aceder com ?c= de uma escola diferente, a config anterior é
 *    substituída — nunca mistura bases de dados
 * 4. Login SEMPRE consulta a BD da escola activa (nunca fallback de outra)
 * 5. Diagnóstico detalhado em consola para facilitar depuração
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
async function _masterBoot() {
  try {
    const params = new URLSearchParams(window.location.search);
    const cParam  = (params.get('c')   || '').trim();
    const licParam = (params.get('lic') || '').trim();

    // ────────────────────────────────────────────────────────────────
    // PRIORIDADE 1: ?c= na URL
    // ────────────────────────────────────────────────────────────────
    if (cParam) {
      console.log('[SGE-v6] 🔑 Config via URL (?c=) — processando...');
      try {
        const decoded = JSON.parse(atob(decodeURIComponent(cParam)));
        const cfg     = _extrairCfgSupabase(decoded);

        if (cfg) {
          // Guardar ?c= e ?lic= em cookies para visitas futuras (mesmo domínio)
          _setCookie('sge_c_param',   cParam,   365);
          _setCookie('sge_lic_param', licParam, 365);

          // Guardar config por escola (chave com projectId)
          const schoolKey = _schoolStorageKey(cfg.projectId);
          _writeAllLayers(schoolKey, cfg);
          _writeAllLayers(_CFG_KEY, cfg);

          // Registar escola activa
          try { localStorage.setItem(_SCHOOL_KEY, cfg.projectId); } catch(e) {}

          console.log('[SGE-v6] ✅ Config da escola carregada via URL:', cfg.supabaseUrl);
          window._SGE_NOT_ACTIVATED = false;
          window._SGE_ACTIVE_CFG    = cfg;
          return;
        } else {
          console.warn('[SGE-v6] ⚠️ ?c= presente mas config inválida — ignorado');
        }
      } catch(eDec) {
        console.warn('[SGE-v6] ⚠️ Erro ao decodificar ?c=:', eDec.message);
      }
    }

    // ────────────────────────────────────────────────────────────────
    // PRIORIDADE 2: Cookie sge_c_param (última URL válida visitada)
    // ────────────────────────────────────────────────────────────────
    const savedCParam = _getCookie('sge_c_param');
    if (savedCParam && savedCParam !== cParam) {
      console.log('[SGE-v6] 🍪 Config via cookie sge_c_param — processando...');
      try {
        const decoded = JSON.parse(atob(decodeURIComponent(savedCParam)));
        const cfg     = _extrairCfgSupabase(decoded);

        if (cfg) {
          const schoolKey = _schoolStorageKey(cfg.projectId);
          _writeAllLayers(schoolKey, cfg);
          _writeAllLayers(_CFG_KEY, cfg);
          try { localStorage.setItem(_SCHOOL_KEY, cfg.projectId); } catch(e) {}

          console.log('[SGE-v6] ✅ Config restaurada via cookie:', cfg.supabaseUrl);
          window._SGE_NOT_ACTIVATED = false;
          window._SGE_ACTIVE_CFG    = cfg;
          return;
        }
      } catch(e) {
        console.warn('[SGE-v6] ⚠️ Cookie sge_c_param inválido:', e.message);
        _clearKey('sge_c_param');
      }
    }

    // ────────────────────────────────────────────────────────────────
    // PRIORIDADE 3: Config da escola activa (via sge_school_id)
    // ────────────────────────────────────────────────────────────────
    try {
      const activeSchoolId = localStorage.getItem(_SCHOOL_KEY);
      if (activeSchoolId) {
        const schoolCfg = _readLayer(_schoolStorageKey(activeSchoolId));
        if (_cfgValida(schoolCfg)) {
          console.log('[SGE-v6] 🏫 Config da escola guardada localmente:', schoolCfg.supabaseUrl);
          _writeAllLayers(_CFG_KEY, schoolCfg);
          window._SGE_NOT_ACTIVATED = false;
          window._SGE_ACTIVE_CFG    = schoolCfg;
          return;
        }
      }
    } catch(e) {}

    // ────────────────────────────────────────────────────────────────
    // PRIORIDADE 4: Config genérica (retrocompatibilidade)
    // ────────────────────────────────────────────────────────────────
    const genericCfg = _readLayer(_CFG_KEY) || _readLayer('sge_active_fb_config');
    if (_cfgValida(genericCfg)) {
      console.log('[SGE-v6] 📦 Config genérica encontrada (retrocompat):', genericCfg.supabaseUrl);
      // Migrar para formato por escola
      if (genericCfg.projectId) {
        const schoolKey = _schoolStorageKey(genericCfg.projectId);
        _writeAllLayers(schoolKey, genericCfg);
        try { localStorage.setItem(_SCHOOL_KEY, genericCfg.projectId); } catch(e) {}
      }
      window._SGE_NOT_ACTIVATED = false;
      window._SGE_ACTIVE_CFG    = genericCfg;
      return;
    }

    // ────────────────────────────────────────────────────────────────
    // Sem config encontrada — sistema não activado
    // ────────────────────────────────────────────────────────────────
    console.warn('[SGE-v6] ⚠️ Nenhuma config Supabase encontrada — sistema não activado');
    window._SGE_NOT_ACTIVATED = true;
    window._SGE_TRY_RESTORE   = false; // v6: não tentar Firebase REST (legado)

  } catch(eGlobal) {
    console.error('[SGE-v6] Erro crítico no master boot:', eGlobal);
    window._SGE_NOT_ACTIVATED = true;
  }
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
// SUPABASE CLIENT E API COMPATÍVEL COM FIRESTORE
// ══════════════════════════════════════════════════════════════════

let _supabaseClient  = null;
let _supabaseWrite   = null; // cliente com service_role para escritas
let _channels        = {};   // canais legados
let _tableMux        = {};   // multiplexador de canais Realtime
let _muxSeq          = 0;

// ── Conversão entre formato Supabase e formato Firestore-like ─────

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

// ── API compatível com Firestore ──────────────────────────────────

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

// ── getDocs ───────────────────────────────────────────────────────
async function getDocs(queryOrColRef) {
  if (!_supabaseClient) throw new Error('[SGE-v6] Supabase não inicializado');

  const col          = queryOrColRef.col;
  const filters      = queryOrColRef.filters      || [];
  const orderByField = queryOrColRef.orderByField || null;
  const orderDir     = queryOrColRef.orderDir     || 'desc';
  const limitN       = queryOrColRef.limitN       || null;

  const rows = await _fetchAllPages(col, filters, orderByField, orderDir, limitN);
  const docs = rows.map(r => {
    const d = _sbRowToDoc(r);
    return { id: d.id, data: () => d, exists: () => true };
  });

  return {
    empty:      docs.length === 0,
    size:       docs.length,
    docs,
    forEach:    fn => docs.forEach(fn),
    docChanges: () => docs.map(d => ({ type: 'added', doc: d }))
  };
}

async function getDocsFromServer(queryOrColRef) { return getDocs(queryOrColRef); }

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
}

// ── deleteDoc ─────────────────────────────────────────────────────
async function deleteDoc(docRef) {
  if (!_supabaseWrite) throw new Error('[SGE-v6] Supabase não inicializado');
  const { error } = await _supabaseWrite.from(docRef.col).delete().eq('id', docRef.id);
  if (error) throw new Error(error.message);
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

  async function _notifyAll(eventType, newRow, oldRow) {
    const newDoc = newRow ? _sbRowToDoc(newRow) : null;
    const oldDoc = oldRow ? _sbRowToDoc(oldRow) : null;

    for (const [, { ref, cb }] of entry.listeners) {
      try {
        if (ref._isDocRef) {
          // Listener num documento específico
          if (newDoc && newDoc.id === ref.id) {
            cb({ exists: () => !!newDoc, data: () => newDoc, id: ref.id });
          }
          continue;
        }
        // Listener numa query/colecção — re-fetch completo para garantir filtros correctos
        const snap = await getDocs(ref).catch(() => null);
        if (snap) {
          const changes = snap.docs.map(d => ({ type: eventType, doc: d }));
          cb({ ...snap, docChanges: () => changes });
        }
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

  _connect();
  return entry;
}

function onSnapshot(queryOrDocRef, callback, errorCallback) {
  if (!_supabaseClient) {
    if (errorCallback) errorCallback(new Error('[SGE-v6] Supabase não inicializado'));
    return () => {};
  }

  const col     = queryOrDocRef.col;
  const listenId = ++_muxSeq;

  // Fetch inicial imediato
  const initialFetch = queryOrDocRef._isDocRef
    ? getDoc(queryOrDocRef).then(snap => callback(snap))
    : getDocs(queryOrDocRef).then(snap => {
        const changes = snap.docs.map(d => ({ type: 'added', doc: d }));
        callback({ ...snap, docChanges: () => changes });
      });

  initialFetch.catch(err => { if (errorCallback) errorCallback(err); });

  // Registar no canal multiplexado
  const entry = _muxGetOrCreate(col);
  if (!entry.dead) {
    entry.listeners.set(listenId, { ref: queryOrDocRef, cb: callback, errCb: errorCallback });
  }

  // Retornar função de unsubscribe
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

// ── Helper de limpeza para Firestore ─────────────────────────────
function cleanForFirestore(obj) {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanForFirestore);
  const clean = {};
  for (const k of Object.keys(obj)) {
    if (typeof obj[k] !== 'function' && obj[k] !== undefined) {
      clean[k] = cleanForFirestore(obj[k]);
    }
  }
  return clean;
}
window.cleanForFirestore = cleanForFirestore;

// ══════════════════════════════════════════════════════════════════
// PONTO DE ENTRADA — inicialização principal
// ══════════════════════════════════════════════════════════════════

(async function _sgeSupabaseMain() {

  // 1. Determinar config activa
  await _masterBoot();

  const supabaseConfig = window._SGE_ACTIVE_CFG || window._readStoredCfg();

  if (!supabaseConfig || !_cfgValida(supabaseConfig)) {
    window._FB_CONFIG_MISSING = true;
    console.warn('[SGE-v6] Config não encontrada — aguardando activação da escola');
    window.dispatchEvent(new Event('firebase-ready'));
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
        auth: { persistSession: false },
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
    window._FB_CONFIG_MISSING = true;
    window.dispatchEvent(new Event('firebase-ready'));
    return;
  }

  // 3. Criar cliente de escrita (com service_role se disponível)
  if (supabaseConfig.supabaseServiceRoleKey) {
    try {
      _supabaseWrite = window.supabase.createClient(
        supabaseConfig.supabaseUrl,
        supabaseConfig.supabaseServiceRoleKey,
        { auth: { persistSession: false } }
      );
      console.log('[SGE-v6] ✅ Cliente de escrita com service_role criado');
    } catch(e) {
      console.warn('[SGE-v6] service_role inválido — a usar anon key para escritas:', e.message);
      _supabaseWrite = _supabaseClient;
    }
  } else {
    _supabaseWrite = _supabaseClient;
  }

  // 4. Testar ligação à BD da escola
  try {
    const { error } = await _supabaseClient.from('cfg').select('id').limit(1);
    if (error) {
      if (error.code === '42P01') {
        // Tabela não existe ainda — normal em projecto novo
        console.info('[SGE-v6] Tabela "cfg" não existe ainda (projecto novo) — OK');
      } else {
        console.warn('[SGE-v6] Erro ao testar ligação:', error.message,
                     '| Código:', error.code);
      }
    } else {
      console.log('[SGE-v6] ✅ Ligação à BD da escola confirmada');
    }
  } catch(eTest) {
    console.warn('[SGE-v6] Aviso: não foi possível testar ligação:', eTest.message);
    // Continuar mesmo assim — pode ser problema temporário de rede
  }

  // 5. Expor API global (compatível com Firestore)
  window._FB = {
    // Meta
    _isSupabase:       true,
    _schoolId:         supabaseConfig.projectId,
    _schoolUrl:        supabaseConfig.supabaseUrl,

    // Clientes
    db:                { _supabaseClient, _supabaseClientWrite: _supabaseWrite, _supabaseUrl: supabaseConfig.supabaseUrl },
    _client:           _supabaseClient,
    _clientWrite:      _supabaseWrite,

    // API compatível com Firestore
    doc, setDoc, updateDoc, getDoc,
    collection, getDocs, getDocsFromServer,
    deleteDoc, writeBatch,
    onSnapshot, query, where, orderBy, limit, startAfter,
    enableNetwork, disableNetwork, terminate
  };

  console.log('[SGE-v6] ✅ Supabase inicializado | Escola:', supabaseConfig.label,
              '| URL:', supabaseConfig.supabaseUrl);

  window.dispatchEvent(new Event('firebase-ready'));

})().catch(err => {
  console.error('[SGE-v6] Erro crítico na inicialização:', err);
  window._FB_CONFIG_MISSING = true;
  window.dispatchEvent(new Event('firebase-ready'));
});
