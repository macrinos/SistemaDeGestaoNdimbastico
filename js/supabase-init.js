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
    supabaseUrl: 'https://rqmkhnzuovpcgrsbbcdm.supabase.co',
    supabaseAnonKey: 'sb_publishable_aXz9XD6Q-1yOeqgmMhKR4w_Q4jRiAGo',
    supabaseServiceRoleKey: '',
    label: 'SGE Escolar',
    projectId: 'rqmkhnzuovpcgrsbbcdm'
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

  const row = _docToSbRow(docRef.id, data);

  // Nunca actualizar um registo histórico já existente.
  if (docRef.col === 'historico') {
    await _insertHistoricoRows([row]);
    return;
  }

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

  // Histórico é append-only: não ler nem actualizar um registo já existente.
  if (docRef.col === 'historico') {
    await _insertHistoricoRows([_docToSbRow(docRef.id, partialData)]);
    return;
  }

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
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'sb-rqmkhnzuovpcgrsbbcdm-auth-token' },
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

  console.log('[SGE-v6] ✅ Cliente Supabase criado e disponibilizado | Escola:', supabaseConfig.label);
  // Avisar imediatamente: o app.js já pode usar o cliente autenticado.
  window.dispatchEvent(new Event('supabase-ready'));

  // 5. Verificar a BD em segundo plano. Não bloquear a inicialização do cliente.
  (async function _testarLigacaoSupabase() {
    try {
      const { data: authState, error: authError } = await _supabaseClient.auth.getSession();
      if (authError || !authState || !authState.session) {
        console.info('[SGE-v6] Teste remoto de ligação adiado até existir uma sessão autenticada.');
        return;
      }
      const { error } = await _supabaseClient.from('cfg').select('id').limit(1);
      if (error) {
        if (error.code === '42P01') {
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
    }
  })();

})().catch(err => {
  console.error('[SGE-v6] Erro crítico na inicialização:', err);
  window._SB_CONFIG_MISSING = true;
  window.dispatchEvent(new Event('supabase-ready'));
});
