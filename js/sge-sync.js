/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — MÓDULO DE SINCRONIZAÇÃO v3.0
 * ══════════════════════════════════════════════════════════════════
 *
 * NOVIDADES v3.0:
 *  ✦ Progresso detalhado por etapa (conectando → conectado →
 *    a guardar → buscando → encontrado/não encontrado → actualizado)
 *  ✦ Dedup em BATCH (um _dbAll por store → Set de IDs → O(1))
 *    em vez de um _dbGet por documento → muito mais rápido
 *  ✦ Insignia sincronizada em documento separado (cfg/main_insignia)
 *    — resolve o problema de insignia nunca ser transmitida
 *  ✦ visibilitychange: ao mudar de aba e voltar, definições são
 *    re-aplicadas imediatamente sem refresh manual
 *  ✦ Broadcast imediato de assinaturas, directores, datas, etc.
 *    via cfg/main em tempo real para todos os dispositivos
 *  ✦ _atualizarNavBadge com fallback seguro
 *
 * CARREGAR: DEPOIS de supabase-init.js e ANTES de app.js
 * ══════════════════════════════════════════════════════════════════
 */

(function () {
  'use strict';

  // Falhar fechado desde a execução do módulo: app.js pode agendar rotinas
  // automáticas antes de a RPC de controlo global terminar no primeiro login.
  if (window.__SGE_AUTO_LOGS_ENABLED === undefined) {
    window.__SGE_AUTO_LOGS_ENABLED = false;
  }

  // ── Colecções ────────────────────────────────────────────────────
  const COLECCOES = ['alunos','notas','users','cfg','config','historico'];

  // ── Estado interno ───────────────────────────────────────────────
  const _unsubscribes    = {};
  let   _inicializado    = false;
  let   _syncEmCurso     = false;
  let   _tentativaReconexao = null;
  let   _prevCountPendentes = -1;
  const _RECONEXAO_DELAY = 8000;
  const _debounceRT      = {};
  // Evita consultar repetidamente o mesmo controlo global em mudanças rápidas
  // de foco/visibilidade. As alterações VIP propagam-se aos outros dispositivos
  // no máximo após este intervalo, sem polling contínuo.
  let _automaticLogsControlCheckedAt = 0;
  let _automaticLogsControlClient = null;
  let _automaticLogsControlUserId = '';
  let _automaticLogsControlScopeVersion = 0;
  const _AUTOMATIC_LOGS_CONTROL_REFRESH_MS = 60000;

  function _debounce(key, fn, delay) {
    clearTimeout(_debounceRT[key]);
    _debounceRT[key] = setTimeout(fn, delay || 120);
  }

  // ── Helpers de acesso ao ambiente SGE ───────────────────────────
  function _SB()           { return window._SB; }
  function _dbGet(s, id)   { return typeof window.dbGet === 'function'  ? window.dbGet(s, id)  : Promise.resolve(null); }
  function _dbPut(s, obj, options) {
    const putRemote = window.dbPutRemote;
    if (typeof putRemote === 'function') return Promise.resolve(putRemote(s, obj, options));
    if (typeof window.dbPut !== 'function') return Promise.resolve();
    throw new Error('A escrita remota segura na IndexedDB não está disponível nesta versão do app.js.');
  }
  function _dbDel(s, id, options) {
    if (typeof window.dbDel !== 'function') return Promise.resolve();
    const anterior = window.__SGE_SUPPRESS_REMOTE_APPLY;
    window.__SGE_SUPPRESS_REMOTE_APPLY = true;
    return Promise.resolve(window.dbDel(s, id, options)).finally(() => { window.__SGE_SUPPRESS_REMOTE_APPLY = anterior || false; });
  }
  function _dbAll(s)       { return typeof window.dbAll === 'function'  ? window.dbAll(s)       : Promise.resolve([]); }
  function _toast(m, t, d) { if (typeof window.toast === 'function') window.toast(m, t, d); }
  function _currentUser()  { return window.currentUser || null; }
  function _isAdmin()      { const u = _currentUser(); return u && u.role === 'admin'; }
  function _isTeacher()    { const u = _currentUser(); return u && u.role === 'teacher'; }
  function _isOnline()     {
    // Fail-safe: undefined window.isOnline nunca deve ser interpretado como online.
    return window.__SGE_ACCESS_REVOKED !== true &&
      navigator.onLine !== false && window.__SGE_OFFLINE_MODE !== true && window.isOnline !== false;
  }
  function _isSyncPaused() { return !!(window._isSupabaseManualPaused && window._isSupabaseManualPaused()); }
  function _automaticLogsEnabled() { return window.__SGE_AUTO_LOGS_ENABLED !== false; }
  function _setAutomaticLogsEnabled(enabled) {
    const previous = window.__SGE_AUTO_LOGS_ENABLED;
    window.__SGE_AUTO_LOGS_ENABLED = enabled === true;
    if (previous !== window.__SGE_AUTO_LOGS_ENABLED) {
      window.dispatchEvent(new CustomEvent('sge-automatic-logs-changed', {
        detail: { enabled: window.__SGE_AUTO_LOGS_ENABLED }
      }));
    }
  }
  async function _loadAutomaticLogsControl(options) {
    if (window.__SGE_AUTO_LOGS_ENABLED === undefined) _setAutomaticLogsEnabled(false);
    const force = options === true || !!(options && options.force === true);
    const fb = _SB();
    const client = fb && fb.db && fb.db._supabaseClient;
    const user = _currentUser();
    if (!client || typeof client.rpc !== 'function' || !user) {
      _automaticLogsControlCheckedAt = 0;
      _automaticLogsControlClient = null;
      _automaticLogsControlUserId = '';
      _automaticLogsControlScopeVersion++;
      _setAutomaticLogsEnabled(false);
      return false;
    }
    const userId = String(user.id || user.uid || user.email || '');
    // O estado remoto é específico da instância Supabase e da sessão.
    // Nunca reutilizar o throttle/estado de outro projecto ou utilizador.
    if (_automaticLogsControlClient !== client || _automaticLogsControlUserId !== userId) {
      _automaticLogsControlClient = client;
      _automaticLogsControlUserId = userId;
      _automaticLogsControlCheckedAt = 0;
      _automaticLogsControlScopeVersion++;
      _setAutomaticLogsEnabled(false);
    }
    const now = Date.now();
    if (!force && _automaticLogsControlCheckedAt &&
        now - _automaticLogsControlCheckedAt < _AUTOMATIC_LOGS_CONTROL_REFRESH_MS) {
      return _automaticLogsEnabled();
    }
    // Marcar a tentativa antes do pedido: uma falha de rede não deve originar
    // uma chamada RPC em cada evento visibilitychange.
    _automaticLogsControlCheckedAt = now;
    const requestScopeVersion = _automaticLogsControlScopeVersion;
    const { data, error } = await client.rpc('sge_get_automatic_log_control');
    // Uma resposta atrasada de outro projecto/sessão nunca pode substituir
    // o estado já validado para o âmbito actual.
    if (requestScopeVersion !== _automaticLogsControlScopeVersion ||
        _automaticLogsControlClient !== client ||
        _automaticLogsControlUserId !== userId) {
      return _automaticLogsEnabled();
    }
    if (error) {
      _setAutomaticLogsEnabled(false);
      throw error;
    }
    const enabled = data === true;
    _setAutomaticLogsEnabled(enabled);
    return enabled;
  }
  function _isQuotaBlocked() { return !!(window._isQuotaExcedida && window._isQuotaExcedida()); }
  function _invalidarCache(c) { if (typeof window._invalidarCache === 'function') window._invalidarCache(c); }
  function _setLastSyncAt(ts) {
    window._lastSyncAt = ts;
    if (typeof window.setLastSyncAt === 'function') window.setLastSyncAt(ts);
  }
  function _atualizarNavBadge() {
    if (typeof window.atualizarNavBadge === 'function') try { window.atualizarNavBadge(); } catch(e) {}
  }

  function _activeTabId() {
    const p = document.querySelector('.tab-pane.active');
    return p ? p.id.replace('tab-', '') : '';
  }

  function _recarregarTabAtiva(tabIds) {
    const tab  = _activeTabId();
    const mapa = {
      dashboard:   ['loadDash'],
      alunos:      ['loadAlunos'],
      alunos:      ['loadAlunos'],
      dados:       ['loadDados'],
      minipautas:  ['loadMP'],
      pautastrim:  ['loadPT'],
      pautageral:  ['loadPG'],
      conselho:    ['loadConselho'],
      estatistica: ['loadEst'],
      boletim:     ['loadBol'],
      users:       ['loadUsers'],
    };
    const tabs = tabIds || [tab];
    tabs.forEach(t => {
      (mapa[t] || []).forEach(fn => {
        if (typeof window[fn] === 'function') try { window[fn](); } catch(e) {}
      });
    });
  }

  // ════════════════════════════════════════════════════════════════
  // SYNC STATUS UI
  // Mostra o progresso passo a passo no elemento #sync-status
  // ════════════════════════════════════════════════════════════════

  const _COR = { info:'#60a5fa', success:'#34d399', warning:'#fbbf24', error:'#f87171' };

  /**
   * Actualiza o elemento #sync-status com ícone + mensagem colorida.
   * tipo: 'info' | 'success' | 'warning' | 'error'
   */
  function _syncLog(icone, msg, tipo) {
    const ss = document.getElementById('sync-status');
    if (ss) {
      const cor = _COR[tipo || 'info'] || _COR.info;
      ss.innerHTML =
        `<span style="color:${cor};font-weight:700;margin-right:4px">${icone}</span>` +
        `<span style="color:var(--tx2,#94a3b8)">${msg}</span>`;
    }
    console.log(`[SGE-SYNC] ${icone} ${msg}`);
  }

  // ════════════════════════════════════════════════════════════════
  // INSIGNIA — APLICAÇÃO EM TODA A UI
  // ════════════════════════════════════════════════════════════════

  /**
   * Aplica a insignia (base64 ou URL) a todos os pontos de exibição.
   * Chamada pelo listener em tempo real e na sync inicial.
   */
  function _aplicarInsignia(src) {
    if (!src) return;
    try {
      // 1. Logo no ecrã de login
      const loginLogo = document.getElementById('login-logo');
      if (loginLogo) {
        loginLogo.innerHTML =
          `<img src="${src}" style="max-height:70px;max-width:200px;object-fit:contain;border-radius:6px">`;
      }
      // 2. Logo no cabeçalho do sistema principal
      const schoolLogo = document.getElementById('school-logo-img');
      if (schoolLogo) { schoolLogo.src = src; schoolLogo.style.display = ''; }
      // 3. Todos os elementos genéricos com esta classe (documentos, certificados, etc.)
      document.querySelectorAll('.sge-insignia-img').forEach(el => {
        el.src = src;
        el.style.display = '';
      });
      console.log('[SGE-SYNC] 🖼️ Insignia aplicada em toda a UI.');
    } catch(e) {
      console.warn('[SGE-SYNC] Erro ao aplicar insignia:', e.message);
    }
  }

  // ════════════════════════════════════════════════════════════════
  // SINCRONIZAÇÃO INICIAL v3.0
  // Etapas com feedback visual claro:
  //   🔌 Conectando → ✅ Conectado
  //   📤 A guardar dados locais (se houver pendentes)
  //   🔍 Buscando dados novos → 📥 Encontrados / ℹ️ Nenhum
  //   ⬇️  A carregar...
  //   ✅ Actualizado às HH:MM
  // ════════════════════════════════════════════════════════════════

  // ════════════════════════════════════════════════════════════════
  // THROTTLE DE SINCRONIZAÇÃO (QUOTA FIX)
  // sincronizacaoInicial pode ser disparada por múltiplos eventos
  // em cascata (login + online + visibilitychange). Este throttle
  // garante que não corre mais de uma vez a cada 5 minutos.
  // ════════════════════════════════════════════════════════════════
  const _SYNC_MIN_INTERVAL = 5 * 60 * 1000;
  let _ultimaSyncCompleta = 0;
  let _ultimaVerificacaoComparativa = 0;

  // Confirma se a cache operacional ainda contém os registos que o servidor
  // disponibiliza para o ano activo. O cursor, por si só, não prova que a
  // IndexedDB esteja completa (por exemplo, depois de limpeza/reinstalação).
  function _syncCacheVerificationKey(cursorKey, ano) {
    const year = String(ano || 'all').replace(/[^a-zA-Z0-9_-]/g, '_');
    return cursorKey + '_cache_verified_' + year + '_teacher_note_class_v3';
  }

  function _isMissingNotesSyncRpc(error) {
    return !!error && (
      error.code === 'PGRST202' ||
      /could not find the function.*sge_sync_visible_notes|sge_sync_visible_notes.*schema cache/i.test(String(error.message || ''))
    );
  }

  async function _syncCacheNeedsBootstrap(client, ano) {
    for (const item of [{ table: 'alunos', store: 'alunos' }, { table: 'notas', store: 'notas' }]) {
      const local = await _dbAll(item.store);
      const localIds = new Set((local || [])
        .filter(row => row && row.id && (!ano || String(row.anoLectivo || '') === String(ano)))
        .map(row => String(row.id)));
      const remoteIds = new Set();
      let from = 0;
      let useScopedRpc = item.table === 'notas' && typeof client.rpc === 'function';
      while (true) {
        let request;
        if (useScopedRpc) {
          request = client.rpc('sge_sync_visible_notes', { p_ano_lectivo: ano || null })
            .select('id')
            .order('id', { ascending: true });
        } else {
          request = client.from(item.table)
            .select('id')
            .order('id', { ascending: true });
          if (ano) request = request.filter('data->>anoLectivo', 'eq', String(ano));
        }
        let { data, error } = await request.range(from, from + 499);
        if (useScopedRpc && _isMissingNotesSyncRpc(error)) {
          useScopedRpc = false;
          request = client.from('notas').select('id').order('id', { ascending: true });
          if (ano) request = request.filter('data->>anoLectivo', 'eq', String(ano));
          ({ data, error } = await request.range(from, from + 499));
        }
        if (error) {
          throw new Error('Não foi possível verificar a integridade da cache de ' + item.store + ': ' + error.message);
        }
        const page = data || [];
        for (const row of page) {
          if (!row || !row.id) continue;
          const id = String(row.id);
          remoteIds.add(id);
          if (!localIds.has(id)) return true;
        }
        if (page.length < 500) break;
        from += page.length;
      }
      // A cache local também pode conter dados de outra conta/perfil
      // (por exemplo, um dispositivo anteriormente utilizado por um admin).
      // Obrigar reconstrução quando existirem registos locais fora do âmbito RLS.
      for (const id of localIds) {
        if (!remoteIds.has(id)) return true;
      }
    }
    return false;
  }

  async function sincronizacaoInicial(options = {}) {
    if (options && (options.manual || options.force) && typeof window._sgeInvalidateSupabaseReadCache === 'function') {
      window._sgeInvalidateSupabaseReadCache(null, 'manual-sync-start');
    }
    if (!(await _ensureResetGeneration())) return { ok: false, enviados: 0, falhas: 1, blocked: true };
    // Throttle: ignorar se a última sync foi há menos de 5 minutos
    const agora = Date.now();
    if (!(options && (options.manual || options.force)) && agora - _ultimaSyncCompleta < _SYNC_MIN_INTERVAL && _ultimaSyncCompleta > 0) {
      console.log(`[SGE-SYNC] ⏭️ Sync ignorada (última há ${Math.round((agora - _ultimaSyncCompleta)/1000)}s — mínimo: ${_SYNC_MIN_INTERVAL/1000}s)`);
      return { ok: false, skipped: true, reason: 'throttled' };
    }
    const fb = _SB();
    if (!fb || !_isOnline()) return { ok: false, skipped: true, reason: 'offline-or-unavailable' };
    if (_syncEmCurso) return { ok: false, skipped: true, reason: 'sync-in-progress' };
    _syncEmCurso = true;

    try {
      const client = fb.db && fb.db._supabaseClient;
      if (!client || typeof client.from !== 'function') {
        throw new Error('Cliente Supabase indisponível para sincronização incremental.');
      }
      if (typeof window._sgeGetCachedSupabaseDoc !== 'function') {
        throw new Error('O leitor autenticado e cacheado de cfg ainda não está disponível.');
      }
      const remoteYear = await _syncRefreshOfficialSchoolYear();
      const cursorKey = _syncChangeCursorKey();
      const cursorRaw = localStorage.getItem(cursorKey);
      const anoActivo = String(remoteYear || (window.S && window.S.ano) || '');
      const cacheVerificationKey = _syncCacheVerificationKey(cursorKey, anoActivo);
      let cacheNeedsBootstrap = false;
      if (cursorRaw !== null && /^\d+$/.test(String(cursorRaw))) {
        // Em contas de professor, verificar sempre o âmbito da cache:
        // a IndexedDB é partilhada entre sessões e pode conter dados de um admin
        // ou de outro professor que tenha usado anteriormente o mesmo dispositivo.
        if (localStorage.getItem(cacheVerificationKey) !== '1' || _isTeacher()) {
          cacheNeedsBootstrap = await _syncCacheNeedsBootstrap(client, anoActivo);
          if (!cacheNeedsBootstrap) {
            try { localStorage.setItem(cacheVerificationKey, '1'); } catch (_) {}
          }
        }
        if (!cacheNeedsBootstrap) {
          const delta = await _applySyncChangeLog(client, Number(cursorRaw), anoActivo);
          if (!delta.requiresBootstrap) {
            _ultimaVerificacaoComparativa = Date.now();
            _setLastSyncAt(Date.now());
            if (delta.hasMore) {
              _syncLog('⚠️', 'Sincronização parcial: foram processadas 50.000 alterações. Execute ☁️ Sync novamente para continuar sem perder eventos.', 'warning');
              return { ...delta, ok: false, partial: true, reason: 'change-log-backlog', incremental: true };
            }
            _ultimaSyncCompleta = Date.now();
            if (delta.aplicados) {
              _syncLog('✅', 'Sincronização incremental concluída — ' + delta.aplicados + ' alteração(ões) recebida(s).', 'success');
            } else {
              _syncLog('✅', 'Tudo actualizado. Não existem alterações remotas novas.', 'success');
            }
            return { ...delta, ok: true, incremental: true };
          }
          cacheNeedsBootstrap = true;
        }
        if (cacheNeedsBootstrap) {
          try {
            localStorage.removeItem(cursorKey);
            localStorage.removeItem(cacheVerificationKey);
          } catch (_) {}
          _ultimaSyncCompleta = 0;
          _syncLog('🔄', 'Cache incompleta. A reconstruir os dados a partir da base de dados...', 'info');
        }
      }
      const bootstrapWatermark = await _readSyncChangeWatermark(client);

      const _fetchNotasVisiveis = async ano => {
        const rows = [];
        let from = 0;
        let useScopedRpc = typeof client.rpc === 'function';
        while (true) {
          let request;
          if (useScopedRpc) {
            request = client.rpc('sge_sync_visible_notes', { p_ano_lectivo: ano || null })
              .select('id,data')
              .order('id', { ascending: true });
          } else {
            request = client.from('notas').select('id,data').order('id', { ascending: true });
            if (ano) request = request.filter('data->>anoLectivo', 'eq', String(ano));
          }
          let { data, error } = await request.range(from, from + 499);
          if (useScopedRpc && _isMissingNotesSyncRpc(error)) {
            useScopedRpc = false;
            request = client.from('notas').select('id,data').order('id', { ascending: true });
            if (ano) request = request.filter('data->>anoLectivo', 'eq', String(ano));
            ({ data, error } = await request.range(from, from + 499));
          }
          if (error) throw new Error('Falha ao carregar notas autorizadas: ' + error.message);
          const page = data || [];
          rows.push(...page);
          if (page.length < 500 || rows.length >= 50000) break;
          from += page.length;
        }
        return { docs: rows.map(row => ({
          id: String(row.id),
          data: () => ({ ...(row.data && typeof row.data === 'object' ? row.data : {}), id: String(row.id) })
        })) };
      };

      // ────────────────────────────────────────────────────────────
      // ETAPA 1 — Conectar
      // ────────────────────────────────────────────────────────────
      _syncLog('🔌', 'Conectando à base de dados...', 'info');

      const {
        db, collection,
        getDocs: _fbGetDocs, getDoc, setDoc, doc, query, where
      } = fb;
      const _getDocs  = _fbGetDocs || fb.getDocs;

      // QUOTA FIX: usar getDocs em vez de getDocsFromServer.
      // getDocsFromServer forçava leituras de rede em CADA chamada, ignorando
      // completamente o cache local do Supabase SDK.
      // getDocs serve do cache quando os dados ainda são recentes e só vai
      // à rede quando necessário — redução significativa de operações de leitura.
      const _fetch = async (col, q = null) => {
        try {
          const client = fb.db && fb.db._supabaseClient;
          if (client && typeof client.from === 'function') {
            const filters = (q && q.filters) || [];
            const rows = [];
            let from = 0;
            while (true) {
              let request = client.from(col).select('id,data').order('id', { ascending: true });
              for (const [field, op, value] of filters) {
                const operator = ({'==':'eq','!=':'neq','>':'gt','>=':'gte','<':'lt','<=':'lte'})[op];
                if (!operator) continue;
                if (field === 'id' || field === 'created_at' || field === 'updated_at') request = request[operator](field, value);
                else request = request.filter('data->>' + field, operator, String(value));
              }
              const { data, error } = await request.range(from, from + 499);
              if (error) throw new Error(error.message || ('Falha ao consultar ' + col + '.'));
              const page = data || [];
              rows.push(...page);
              if (page.length < 500 || rows.length >= 50000) break;
              from += page.length;
            }
            return { docs: rows.map(row => ({
              id: String(row.id),
              data: () => ({ ...(row.data && typeof row.data === 'object' ? row.data : {}), id: String(row.id) })
            })) };
          }
          const snap = await _getDocs(q || collection(db, col));
          if (!snap || !Array.isArray(snap.docs)) throw new Error('Resposta inválida ao consultar ' + col + '.');
          return snap;
        } catch(e) {
          console.error('[SGE-SYNC] Falha ao buscar ' + col + ':', e);
          throw new Error('Não foi possível carregar "' + col + '" do Supabase: ' + (e && e.message || e));
        }
      };

      // Breve verificação de ligação
      await _fetch('cfg', query(collection(db,'cfg'), where('k','==','_ping'))).catch(() => {});
      _syncLog('✅', 'Conectado. A verificar dados locais...', 'success');

      // ETAPA 2 — Os envios ficam a cargo de sincronizarTudo(), que compara
      // o conteúdo local com o remoto antes de efectuar qualquer escrita.
      // ────────────────────────────────────────────────────────────
      // ETAPA 3 — Buscar dados novos do servidor
      // ────────────────────────────────────────────────────────────
      _syncLog('🔍', 'Buscando dados novos no servidor...', 'info');
      // Carregar registos locais uma vez por store. Além de evitar N leituras
      // individuais, permite reconciliar dados remotos mais recentes sem
      // substituir alterações locais ainda pendentes.
      const [localAlunos, localNotas, localUsers] = await Promise.all([
        _dbAll('alunos'), _dbAll('notas'), _dbAll('users')
      ]);
      const porId = rows => new Map((rows || []).filter(x => x && x.id).map(x => [String(x.id), x]));
      const [mapAlunos, mapNotas, mapUsers] = [
        porId(localAlunos), porId(localNotas), porId(localUsers)
      ];

      // Ler primeiro as configurações remotas: o ano lectivo oficial pode
      // ser diferente do valor antigo guardado neste dispositivo.
      const [cfgSnap, configSnap] = await Promise.all([
        _fetch('cfg'),
        _fetch('config'),
      ]);
      const ano = String(remoteYear || (window.S && window.S.ano) || '') || null;

      // Só depois de conhecer o ano remoto consultar os dados operacionais.
      const [alunosSnap, notasSnap, usersSnap] = await Promise.all([
        _fetch('alunos', ano ? query(collection(db,'alunos'), where('anoLectivo','==',ano)) : null),
        _fetchNotasVisiveis(ano),
        _fetch('users'),
      ]);

      // A IndexedDB é partilhada pelo dispositivo. Ao iniciar sessão como
      // professor, remover do ano activo os alunos/notas que o RLS não devolveu,
      // evitando que dados anteriormente descarregados por outro perfil fiquem
      // visíveis nesta conta. As filas locais desses registos também são limpas.
      if (_isTeacher() && ano) {
        const remoteAlunoIds = new Set((alunosSnap.docs || []).map(row => String(row.id)));
        const remoteNotaIds = new Set((notasSnap.docs || []).map(row => String(row.id)));
        const staleAlunoIds = new Set((localAlunos || [])
          .filter(row => row && row.id && String(row.anoLectivo || '') === String(ano) &&
            !remoteAlunoIds.has(String(row.id)))
          .map(row => String(row.id)));
        const staleNotaIds = new Set((localNotas || [])
          .filter(row => row && row.id && String(row.anoLectivo || '') === String(ano) &&
            !remoteNotaIds.has(String(row.id)))
          .map(row => String(row.id)));
        for (const item of await _dbAll('sync_queue').catch(() => [])) {
          if (!item || !item.id || !item.recordId) continue;
          const stale = item.store === 'alunos' ? staleAlunoIds : item.store === 'notas' ? staleNotaIds : null;
          if (!stale || !stale.has(String(item.recordId))) continue;
          _localWriteQueue.delete(item.table + '/' + item.recordId);
          await _dbDel('sync_queue', item.id).catch(() => {});
        }
        for (const item of await _dbAll('sync_deletions').catch(() => [])) {
          if (!item || !item.id || !item.recordId) continue;
          const stale = item.store === 'alunos' ? staleAlunoIds : item.store === 'notas' ? staleNotaIds : null;
          if (stale && stale.has(String(item.recordId))) {
            await _dbDel('sync_deletions', item.id).catch(() => {});
          }
        }
        for (const id of staleAlunoIds) {
          _localWriteQueue.delete('alunos/' + id);
          await _dbDel('alunos', id, { skipStatisticsCacheInvalidation: true }).catch(() => {});
        }
        for (const id of staleNotaIds) {
          _localWriteQueue.delete('notas/' + id);
          await _dbDel('notas', id, { skipStatisticsCacheInvalidation: true }).catch(() => {});
        }
        if ((staleAlunoIds.size || staleNotaIds.size) && typeof window._sgeInvalidateStatisticsCache === 'function') {
          await window._sgeInvalidateStatisticsCache();
        }
      }

      // Contagem total do servidor
      const totalSrv =
        (alunosSnap.docs||[]).length + (notasSnap.docs||[]).length +
        (usersSnap.docs||[]).length;

      if (totalSrv === 0) {
        _syncLog('ℹ️', 'Servidor verificado — nenhum dado novo encontrado.', 'info');
      } else {
        _syncLog('📥', `Encontrados ${totalSrv} registos. A carregar...`, 'info');
      }

      // ────────────────────────────────────────────────────────────
      // ETAPA 4 — Guardar localmente com dedup via Set (sem dbGet)
      // ────────────────────────────────────────────────────────────
      const _timestamp = value => {
        if (typeof value === 'number') return value;
        const parsed = Date.parse(value || '');
        return Number.isFinite(parsed) ? parsed : 0;
      };
      const _salvarBatch = async (store, snap, localById) => {
        let alterados = 0;
        let ops = [];
        const _flush = async () => {
          if (!ops.length) return;
          const batch = ops;
          ops = [];
          await Promise.all(batch);
        };
        for (const d of (snap.docs || [])) {
          const data = d.data ? d.data() : d;
          const id = String((data && data.id) || d.id || '');
          if (!id) continue;
          const local = localById.get(id);
          if (store === 'users' && typeof window._sgeUpsertRemoteUser === 'function') {
            if (!local) alterados++;
            // Os perfis remotos podem conter contas legadas com e-mail repetido.
            ops.push(window._sgeUpsertRemoteUser({ ...data, id }).catch(error => {
              console.warn('[SGE-SYNC] Perfil remoto não aplicado:', id, error);
              return false;
            }));
          } else if (!local) {
            alterados++;
            ops.push(_dbPut(store, { ...data, id }, { skipStatisticsCacheInvalidation: true }));
          } else {
            // Nunca substituir uma alteração offline/local ainda não enviada.
            if (local._syncPending) continue;
            const remoteTs = _timestamp(data._updatedAt || data.updatedAt || data.updated_at);
            const localTs = _timestamp(local._updatedAt || local.updatedAt || local.updated_at);
            if (remoteTs > localTs || (remoteTs === localTs && !_syncRecordsEqual(local, data))) {
              alterados++;
              ops.push(_dbPut(store, { ...data, id }, { skipStatisticsCacheInvalidation: true }));
            }
          }
          // Limitar a concorrência de transacções IndexedDB; milhares de
          // puts simultâneos podem saturar o browser e deixar a importação parcial.
          if (ops.length >= 50) await _flush();
        }
        await _flush();
        return alterados;
      };

      const [nAlunos, nNotas, nUsers] = await Promise.all([
        _salvarBatch('alunos', alunosSnap, mapAlunos),
        _salvarBatch('notas', notasSnap, mapNotas),
        _salvarBatch('users', usersSnap, mapUsers),
      ]);
      // A invalidação da cache derivada é feita uma única vez após o lote,
      // e não uma vez por cada aluno/nota recebido.
      if ((nAlunos || nNotas) && typeof window._sgeInvalidateStatisticsCache === 'function') {
        await window._sgeInvalidateStatisticsCache();
      }
      const cursorNotas = (notasSnap.docs || []).reduce((max, docSnap) => {
        const data = docSnap.data ? docSnap.data() : docSnap;
        const value = data && (data._updatedAt || data.updatedAt || data.updated_at);
        const parsed = typeof value === 'number' ? value : (Date.parse(value || '') || Number(value) || 0);
        return Math.max(max, parsed);
      }, 0);
      if (cursorNotas) {
        try { localStorage.setItem(window._sgeProjectStorageKey('sge_sync_cursor_notas'), String(cursorNotas)); } catch(_) {}
      }

      // ── Aplicar configurações (cfg) ──────────────────────────────
      for (const d of (cfgSnap.docs || [])) {
        const data = d.data ? d.data() : d;
        const id   = (data && data.k) ? data.k : d.id;
        if (!id || /^mapa_financeiro_/.test(String(id))) continue;
        await _dbPut('cfg', { ...data, k: id, id });

        // Definições principais
        if (id === 'main' && data.v) {
          if (typeof window._sgeApplyRemoteSettings === 'function') {
            window._sgeApplyRemoteSettings(data.v);
          } else {
            window.S = { ...(window.S || {}), ...data.v };
            if (!window.S.margens) window.S.margens = { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
            if (window.S.insignia) _aplicarInsignia(window.S.insignia);
            if (typeof window.applySettings === 'function') try { window.applySettings(); } catch(e) {}
          }
        }
        // Insignia em documento separado
        if (id === 'main_insignia' && data.insignia) {
          window.S = window.S || {};
          window.S.insignia = data.insignia;
          _aplicarInsignia(data.insignia);
        }
        if (id === 'desistidos_bloqueio') {
          window._mpDesistidosBloqueados = !!(data.bloqueado);
        }
      }

      // ── Aplicar permissões (config) ──────────────────────────────
      for (const d of (configSnap.docs || [])) {
        const data = d.data ? d.data() : d;
        const id   = (data && data.id) ? data.id : d.id;
        if (!id) continue;
        if (id === 'permissoes_professores') _aplicarPermissoesLocalmente(data);
        const cfgKey = 'config_' + id;
        await _dbPut('cfg', { ...data, k: cfgKey, id: cfgKey });
      }

      const deltaInicial = await _applySyncChangeLog(client, bootstrapWatermark, ano || '');
      if (deltaInicial.requiresBootstrap) {
        try { localStorage.removeItem(cursorKey); } catch(_) {}
        return { ...deltaInicial, ok: true, requiresBootstrap: true };
      }
      if (deltaInicial.hasMore) {
        _setLastSyncAt(Date.now());
        _syncLog('⚠️', 'Reconstrução parcial: foram processadas 50.000 alterações. Execute ☁️ Sync novamente para continuar sem perder eventos.', 'warning');
        return { ...deltaInicial, ok: false, partial: true, reason: 'change-log-backlog' };
      }
      try {
        localStorage.setItem(cursorKey, String(deltaInicial.cursor));
        localStorage.setItem(cacheVerificationKey, '1');
      } catch(_) {}
      _setLastSyncAt(Date.now());
      _ultimaSyncCompleta = Date.now();
      _ultimaVerificacaoComparativa = Date.now();
      _recarregarTabAtiva([_activeTabId()]);

      // ── Resultado final ──────────────────────────────────────────
      // Esta rotina só descarrega alunos, notas e utilizadores. Comunicação,
      // conversas e mensagens não são sincronizadas neste fluxo; não contar
      // variáveis inexistentes nem interromper uma sincronização já concluída.
      const nCom = 0, nConv = 0, nMsgs = 0;
      const novosTotal = nAlunos + nNotas + nUsers + nCom + nConv + nMsgs;
      const hora = new Date().toLocaleTimeString('pt-AO', { hour:'2-digit', minute:'2-digit' });

      if (novosTotal > 0) {
        _syncLog('✅', `Actualizado — ${novosTotal} registo(s) novo(s) recebido(s) às ${hora}`, 'success');
        _toast(`✅ ${novosTotal} registo(s) novo(s) recebido(s)!`, 'success', 3000);
      } else {
        _syncLog('✅', `Tudo actualizado às ${hora}`, 'success');
      }

      console.log(
        `[SGE-SYNC] ✅ Verificação inicial concluída | alunos:${nAlunos} ` +
        `notas:${nNotas} users:${nUsers} com:${nCom} conv:${nConv} msgs:${nMsgs}`
      );
      return { ok: true, recebidos: novosTotal };

    } catch(e) {
      console.error('[SGE-SYNC] Erro na sincronização:', e);
      _syncLog('⚠️', 'Erro: ' + (e.message || String(e)), 'error');
      throw e;
    } finally {
      _syncEmCurso = false;
    }
  }

  // ════════════════════════════════════════════════════════════════
  // HELPERS DE PERMISSÕES
  // ════════════════════════════════════════════════════════════════

  function _aplicarPermissoesLocalmente(data) {
    if (!data) return;
    try {
      if (data.tabsAcesso) localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_acesso'), JSON.stringify(data.tabsAcesso));
      if (data.tabsEdicao) localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_edicao'), JSON.stringify(data.tabsEdicao));
      if (data.btns)       localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_btns'),         JSON.stringify(data.btns));
      if (typeof data.pautasNormaisAtivas === 'boolean') localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_normais'), String(data.pautasNormaisAtivas));
      if (typeof data.pautasVetadasAtivas === 'boolean') localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_vetadas'), String(data.pautasVetadasAtivas));
      if (typeof data.vetacaoFinanceiraAtiva === 'boolean') {
        localStorage.setItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira'), String(data.vetacaoFinanceiraAtiva));
        ['btn-toggle-vetacao-financeira','btn-toggle-vetacao-financeira-def'].forEach(id => {
          const button = document.getElementById(id);
          if (!button) return;
          button.dataset.active = String(data.vetacaoFinanceiraAtiva);
          button.setAttribute('aria-pressed', String(data.vetacaoFinanceiraAtiva));
          button.textContent = data.vetacaoFinanceiraAtiva ? '🔒 Vetar: Activado' : '🔓 Vetar: Desactivado';
          button.style.background = data.vetacaoFinanceiraAtiva ? '#b45309' : '#64748b';
        });
        const status = document.getElementById('vetacao-financeira-status');
        if (status) { status.textContent = data.vetacaoFinanceiraAtiva ? 'Vetação activa' : 'Vetação desactivada'; status.style.background = data.vetacaoFinanceiraAtiva ? '#dcfce7' : '#f1f5f9'; status.style.color = data.vetacaoFinanceiraAtiva ? '#166534' : '#475569'; }
      }
    } catch(e) {}
  }

  function _propagarPermissoes(data) {
    _aplicarPermissoesLocalmente(data);
    const u = _currentUser();
    if (!u) return;
    if (u.role === 'teacher') {
      if (typeof window.aplicarPermissoesParaProfessor === 'function') {
        window.aplicarPermissoesParaProfessor();
      }
      _toast('🔄 As suas permissões foram actualizadas pelo administrador.', 'info', 4000);
    }
    if (u.role === 'admin' && _activeTabId() === 'controlo') {
      if (typeof window.loadControlTab === 'function') window.loadControlTab();
    }
  }

  // ════════════════════════════════════════════════════════════════
  // LISTENERS EM TEMPO REAL
  // ════════════════════════════════════════════════════════════════

  function _pararListener(col) {
    if (_unsubscribes[col]) {
      try { _unsubscribes[col](); } catch(e) {}
      _unsubscribes[col] = null;
    }
  }

  function _pararTodosListeners() {
    Object.keys(_unsubscribes).forEach(_pararListener);
  }

  // ── Listener: ALUNOS ─────────────────────────────────────────────
  function _iniciarListenerAlunos() {
    const fb = _SB();
    if (!fb) return;
    _pararListener('alunos');
    const { db, collection, query, where, onSnapshot } = fb;
    const ano = window.S && window.S.ano;
    const col = ano ? query(collection(db,'alunos'), where('anoLectivo','==',ano)) : collection(db,'alunos');

    _unsubscribes['alunos'] = onSnapshot(col, async (snap) => {
      let mudou = false;
      for (const ch of snap.docChanges()) {
        const data = ch.doc.data ? ch.doc.data() : ch.doc;
        const id   = (data && data.id) ? data.id : ch.doc.id;
        if (!id) continue;
        if (ch.type === 'removed') {
          await _dbDel('alunos', id); mudou = true;
        } else {
          const local  = await _dbGet('alunos', id).catch(() => null);
          const srvTs  = data._updatedAt || 0;
          const locTs  = local ? (local._updatedAt || 0) : -1;
          if (!local || srvTs >= locTs) { await _dbPut('alunos', { ...data, id }); mudou = true; }
        }
      }
      if (!mudou) return;
      const t = _activeTabId();
      _debounce('reload-alunos', () => {
        if (t === 'alunos' || t === 'dashboard') _recarregarTabAtiva([t]);
      }, 150);
    }, err => console.warn('[SGE-SYNC] Listener alunos:', err.message));
  }

  // ── Listener: NOTAS ──────────────────────────────────────────────
  function _iniciarListenerNotas() {
    const fb = _SB();
    if (!fb) return;
    _pararListener('notas');
    const { db, collection, query, where, onSnapshot } = fb;
    const ano = window.S && window.S.ano;
    const col = ano ? query(collection(db,'notas'), where('anoLectivo','==',ano)) : collection(db,'notas');

    _unsubscribes['notas'] = onSnapshot(col, async (snap) => {
      let mudou = false;
      const professoresQueAlteraram = new Set();
      const camposNota = [
        'alunoId','disciplina','anoLectivo',
        'mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3',
        'ne','rec','_updatedAt','_updatedBy','_updatedByName','_updatedByRole'
      ];

      for (const ch of snap.docChanges()) {
        const data = ch.doc.data ? ch.doc.data() : ch.doc;
        const id = (data && data.id) ? String(data.id) : String(ch.doc.id || '');
        if (!id) continue;

        if (ch.type === 'removed') {
          await _dbDel('notas', id);
          if (window.DataManager && typeof window.DataManager.onSupabaseChange === 'function') {
            window.DataManager.onSupabaseChange('notas', { type: 'removed', new: { id } });
          }
          mudou = true;
          continue;
        }

        const notaServidor = { ...data, id };
        const local = await _dbGet('notas', id).catch(() => null);
        const srvTs = Number(notaServidor._updatedAt) || 0;
        const locTs = local ? (Number(local._updatedAt) || 0) : -1;
        const conteudoDiferente = !local || camposNota.some(campo => {
          const remoto = notaServidor[campo] === undefined ? null : notaServidor[campo];
          const guardado = local[campo] === undefined ? null : local[campo];
          return String(remoto) !== String(guardado);
        });
        const precisaActualizar = !local ||
          srvTs > locTs ||
          (srvTs === locTs && conteudoDiferente) ||
          !!(local && local._syncPending && srvTs >= locTs);

        if (precisaActualizar) {
          await _dbPut('notas', { ...notaServidor, _syncPending: false });
          if (typeof window._sgeNotificarNotaActualizada === 'function') {
            window._sgeNotificarNotaActualizada(notaServidor, 'realtime');
          } else if (window.DataManager && typeof window.DataManager.onSupabaseChange === 'function') {
            window.DataManager.onSupabaseChange('notas', { type: 'modified', new: notaServidor });
          }
          if (local && conteudoDiferente && _isAdmin() &&
              notaServidor._updatedByRole === 'teacher' && notaServidor._updatedByName) {
            professoresQueAlteraram.add(String(notaServidor._updatedByName));
          }
          mudou = true;
        }
      }

      if (!mudou) return;

      if (professoresQueAlteraram.size) {
        const nomes = [...professoresQueAlteraram].slice(0, 3).join(', ');
        const extra = professoresQueAlteraram.size > 3 ? ' e mais ' + (professoresQueAlteraram.size - 3) : '';
        _toast('📚 Notas actualizadas por ' + nomes + extra + '.', 'info', 4000);
      }

      const t = _activeTabId();
      _debounce('reload-notas', () => {
        if (['minipautas','pautastrim','pautageral','estatistica','boletim','dashboard'].includes(t)) {
          _recarregarTabAtiva([t]);
        }
      }, 120);
    }, err => console.warn('[SGE-SYNC] Listener notas:', err.message));
  }

  // ── Listener: USERS ──────────────────────────────────────────────
  function _iniciarListenerUsers() {
    const fb = _SB();
    if (!fb) return;
    _pararListener('users');
    _pararListener('users_pendentes'); // garantir que não há listener duplicado activo
    const { db, collection, onSnapshot } = fb;

    _unsubscribes['users'] = onSnapshot(collection(db,'users'), async (snap) => {
      let houveAlteracao = false;

      for (const ch of snap.docChanges()) {
        const data = ch.doc.data ? ch.doc.data() : ch.doc;
        const id   = (data && data.id) ? data.id : ch.doc.id;
        if (!id) continue;

        if (ch.type === 'removed') {
          const u = _currentUser();
          if (u && u.id === id) {
            _bloquearUtilizadorAtual('A sua conta foi eliminada pelo administrador.\nContacte o administrador da escola.');
            return;
          }
          await _dbDel('users', id).catch(() => {});
        } else {
          if (!data || !data.id) continue;
          if (typeof window._sgeUpsertRemoteUser === 'function') {
            await window._sgeUpsertRemoteUser(data).catch(() => false);
          } else {
            const local = await _dbGet('users', data.id).catch(() => null);
            const srvTs = data._updatedAt || 0;
            const locTs = local ? (local._updatedAt || 0) : -1;
            if (!local || srvTs >= locTs) await _dbPut('users', data).catch(() => {});
          }

          const u = _currentUser();
          if (u && u.id === data.id && ['rejected','deleted','blocked'].includes(data.status)) {
            _bloquearUtilizadorAtual('O seu acesso ao sistema foi revogado pelo administrador.');
            return;
          }
          if (u && u.id === data.id && data.status === 'active' && local && local.status === 'pending') {
            if (typeof window.dispatchEvent === 'function') {
              window.dispatchEvent(new CustomEvent('sge-user-approved', { detail: data }));
            }
          }
        }
        houveAlteracao = true;
      }

      // ── Badge de pendentes (QUOTA FIX: integrado aqui, elimina listener duplicado) ──
      // Em vez de um onSnapshot separado só para contar pendentes,
      // calculamos a partir do IndexedDB após cada alteração.
      if (_isAdmin() && houveAlteracao) {
        _actualizarBadgePendentes();

        // Notificação de novos pendentes
        const allUsers = await _dbAll('users').catch(() => []);
        const count = (allUsers || []).filter(u => u && u.status === 'pending').length;
        if (_prevCountPendentes >= 0 && count > _prevCountPendentes) {
          const novos = count - _prevCountPendentes;
          _toast(`👤 ${novos} novo(s) utilizador(es) aguarda(m) aprovação!`, 'warning', 5000);
          _soarNotificacao();
        }
        _prevCountPendentes = count;

        // Highlight no botão de navegação
        const badge = document.getElementById('users-pending-badge');
        if (badge) {
          badge.textContent = count;
          badge.style.display = count > 0 ? '' : 'none';
          badge.style.animation = count > 0 ? 'sge-badge-pulse 1.6s ease-in-out infinite' : 'none';
        }
        const navBtn = document.querySelector('[data-tab="users"]');
        if (navBtn) {
          navBtn.style.borderLeft = count > 0 ? '3px solid #ef4444' : '';
          navBtn.style.background = count > 0 ? 'rgba(239,68,68,.07)' : '';
        }
      }

      if (_isAdmin()) {
        if (_activeTabId() === 'users' && typeof window.loadUsers === 'function') window.loadUsers();
      }
    }, err => console.warn('[SGE-SYNC] Listener users:', err.message));

    console.log('[SGE-SYNC] ✅ Listener users unificado activo (badge + users num único onSnapshot).');
  }

  // _iniciarListenerUsersPendentes REMOVIDA — QUOTA FIX
  // Era um segundo onSnapshot na colecção users apenas para o badge de pendentes.
  // Isso duplicava todas as operações de leitura da colecção users.
  // O badge agora é calculado dentro de _iniciarListenerUsers via IndexedDB.
  function _iniciarListenerUsersPendentes() {
    // Mantida como stub vazio para não quebrar chamadas existentes
    console.log('[SGE-SYNC] ℹ️ _iniciarListenerUsersPendentes: substituída pelo listener unificado (economia de quota).');
  }

  // ── Listener: CFG (definições do sistema em tempo real) ──────────
  // Qualquer alteração (título, insignia, assinaturas, directores,
  // datas, etc.) propaga-se IMEDIATAMENTE a TODOS os dispositivos.
  function _iniciarListenerCfg() {
    const fb = _SB();
    if (!fb) return;
    _pararListener('cfg');
    const { db, collection, onSnapshot } = fb;

    _unsubscribes['cfg'] = onSnapshot(collection(db,'cfg'), async (snap) => {
      let settingsActualizadas = false;

      for (const ch of snap.docChanges()) {
        const data = ch.doc.data ? ch.doc.data() : ch.doc;
        const id   = (data && data.k) ? data.k : ch.doc.id;
        // Não importar, actualizar nem apagar a cópia local dos pagamentos.
        if (!id || /^mapa_financeiro_/.test(String(id))) continue;

        if (ch.type === 'removed') {
          await _dbDel('cfg', id).catch(() => {});
        } else {
          await _dbPut('cfg', { ...data, k: id, id }).catch(() => {});

          // ── cfg/main: todas as definições excepto insignia ────────
          if (id === 'main') {
            const novoS = data.v || data;
            if (typeof window._sgeApplyRemoteSettings === 'function') {
              window._sgeApplyRemoteSettings(novoS);
            } else {
              window.S = { ...(window.S || {}), ...novoS };
              if (!window.S.margens) window.S.margens = { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
              if (window.S.insignia) _aplicarInsignia(window.S.insignia);
            }
            settingsActualizadas = true;
          }

          // ── cfg/main_insignia: insignia em documento separado ─────
          // (permite imagens grandes sem afectar o documento principal)
          if (id === 'main_insignia' && data.insignia) {
            if (typeof window._sgeApplyRemoteSettings === 'function') {
              window._sgeApplyRemoteSettings({ insignia: data.insignia });
            } else {
              window.S = window.S || {};
              window.S.insignia = data.insignia;
              _aplicarInsignia(data.insignia);
            }
            // Actualizar IDB local com a nova insignia
            await _dbPut('cfg', { k:'main', id:'main', v: window.S, _updatedAt: Date.now() }).catch(() => {});
            console.log('[SGE-SYNC] 🖼️ Insignia recebida em tempo real e aplicada.');
          }

          if (id === 'desistidos_bloqueio') {
            const novoValor = !!(data && data.bloqueado);
            window._mpDesistidosBloqueados = novoValor;
            const btn = document.getElementById('btn-editar-desistidos');
            if (btn) {
              btn.textContent  = novoValor ? '🔓 Desbloquear edição dos Desistidos' : '🔒 Bloquear edição dos Desistidos';
              btn.style.background = novoValor ? '#dc2626' : '#f59e0b';
              btn.style.color  = '#fff';
            }
            if (_activeTabId() === 'minipautas' && typeof window.loadMP === 'function') window.loadMP();
          }
        }
      }

      // Aplicar definições actualizadas a toda a UI imediatamente
      if (settingsActualizadas) {
        if (typeof window.applySettings === 'function') {
          try { window.applySettings(); } catch(e) {}
        }
        // Guardar S no IDB
        await _dbPut('cfg', { k:'main', id:'main', v: window.S, _updatedAt: Date.now() }).catch(() => {});
        console.log('[SGE-SYNC] ⚙️ Definições actualizadas em tempo real (título, assinaturas, datas, etc.)');
      }

      if (_activeTabId() === 'dashboard' && typeof window.loadDash === 'function') window.loadDash();
    }, err => console.warn('[SGE-SYNC] Listener cfg:', err.message));
  }

  // ── Listener: CONFIG/PERMISSÕES ───────────────────────────────────
  function _iniciarListenerPermissoes() {
    const fb = _SB();
    if (!fb) return;
    _pararListener('config_permissoes');
    const { db, doc, collection, onSnapshot } = fb;

    try {
      const permRef = doc(collection(db,'config'), 'permissoes_professores');
      _unsubscribes['config_permissoes'] = onSnapshot(permRef, (snapshot) => {
        const data = (snapshot.exists && snapshot.exists())
          ? (snapshot.data ? snapshot.data() : snapshot)
          : null;
        if (!data) return;
        console.log('[SGE-SYNC] 🔐 Permissões actualizadas em tempo real.');
        _propagarPermissoes(data);
      }, err => console.warn('[SGE-SYNC] Listener permissões:', err.message));
      console.log('[SGE-SYNC] ✅ Listener de permissões activo.');
    } catch(e) {
      console.warn('[SGE-SYNC] Erro ao iniciar listener de permissões:', e.message);
    }
  }

  // ── Quarentena local de notas cuja autorização foi retirada ─────────
  function _normalizeTeacherDiscipline(value) {
    const normalized = String(value || '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
    if (normalized.includes('port')) return 'linguaportuguesa';
    if (normalized.includes('ingl')) return 'linguainglesa';
    if (normalized.includes('franc')) return 'linguafrancesa';
    if (normalized.includes('mat')) return 'matematica';
    if (normalized.includes('biolog')) return 'biologia';
    if (normalized.includes('quim')) return 'quimica';
    if (normalized.includes('edfis') || normalized.includes('educacaofis')) return 'edf';
    if (normalized.includes('fis')) return 'fisica';
    if (normalized.includes('geo')) return 'geografia';
    if (normalized.includes('hist')) return 'historia';
    if (normalized.includes('laboral')) return 'edlaboral';
    if (normalized.includes('evp') || normalized.includes('visual')) return 'evp';
    if (normalized.includes('emc') || normalized.includes('moral') || normalized.includes('cidadania')) return 'emc';
    return normalized;
  }

  function _teacherNoteStillAllowed(note, studentsById, assignments, council) {
    if (!note || !note.alunoId) return false;
    const student = studentsById.get(String(note.alunoId));
    if (!student) return false;
    const classe = String(student.classe || '');
    const turma = String(student.turma || '').toUpperCase();
    // A cache de leitura contém todas as disciplinas das turmas atribuídas.
    // A disciplina é validada separadamente quando existe uma escrita pendente.
    const teaching = assignments.some(item =>
      item && String(item.classe || '') === classe &&
      String(item.turma || '').toUpperCase() === turma
    );
    if (teaching) return true;
    return !!(council && council.classe === classe && council.turmas.has(String(student.turma || '')));
  }

  function _teacherNoteWriteStillAllowed(note, studentsById, assignments) {
    if (!note || !note.alunoId) return false;
    const student = studentsById.get(String(note.alunoId));
    if (!student) return false;
    const classe = String(student.classe || '');
    const turma = String(student.turma || '').toUpperCase();
    const disciplina = _normalizeTeacherDiscipline(note.disciplina);
    return assignments.some(item =>
      item && String(item.classe || '') === classe &&
      String(item.turma || '').toUpperCase() === turma &&
      _normalizeTeacherDiscipline(item.disciplina) === disciplina
    );
  }

  async function _quarentenarNotasSemAcesso(userId, permissionData, options = {}) {
    const idUser = String(userId || '');
    if (!idUser) throw new Error('Não foi possível identificar o professor para a quarentena local.');
    if (typeof window.dbAllStrict !== 'function' || typeof window.dbPut !== 'function' ||
        typeof window.dbGet !== 'function' || typeof window.dbDelLocalOnly !== 'function') {
      throw new Error('As operações IndexedDB necessárias para a quarentena não estão disponíveis.');
    }

    // A quarentena precisa apenas da fila de notas. Não executar aqui o
    // backfill geral de todas as stores: no primeiro acesso móvel isso fazia
    // uma leitura sequencial de alunos, users, cfg e histórico sem necessidade.
    const [queued, deletions] = await Promise.all([
      window.dbAllStrict('sync_queue'),
      window.dbAllStrict('sync_deletions')
    ]);
    const queueById = new Map((queued || []).filter(item =>
      item && item.table === 'notas' && item.store === 'notas'
    ).map(item => [String(item.recordId || item.id || '').replace(/^notas\//, ''), item]));
    // Compatibilidade com dispositivos antigos: antes da conclusão do
    // backfill, procurar apenas notas marcadas como pendentes, nunca todas as
    // restantes stores. Assim nenhuma alteração docente legada fica por proteger.
    let queueBackfillDone = false;
    try { queueBackfillDone = localStorage.getItem(_syncQueueBackfillKey()) === '1'; } catch (_) {}
    if (!queueBackfillDone) {
      const legacyNotes = await window.dbAllStrict('notas');
      for (const note of legacyNotes || []) {
        if (!note || !note._syncPending || note.id === undefined || note.id === null) continue;
        const noteId = String(note.id);
        if (!queueById.has(noteId)) {
          queueById.set(noteId, {
            store: 'notas', table: 'notas', id: noteId, recordId: noteId, data: note
          });
        }
      }
    }
    // A fila em memória pode conter uma mutação mais recente cuja persistência
    // IndexedDB falhou; preservá-la também, sem a voltar a colocar na fila activa.
    for (const item of _localWriteQueue.values()) {
      if (item && item.table === 'notas' && item.store === 'notas') {
        queueById.set(String(item.id || item.recordId || ''), item);
      }
    }
    const pendingDeletes = (deletions || []).filter(item =>
      item && item.store === 'notas' && String(item.deletedBy || '') === idUser
    );
    // Num dispositivo novo (ou sem alterações pendentes), não é necessário
    // descarregar todos os alunos/utilizadores apenas para confirmar que nada
    // precisa de quarentena. Isto reduz drasticamente o trabalho do primeiro login.
    if (!queueById.size && !pendingDeletes.length) {
      return { quarantinedNotes: 0, quarantinedDeletions: 0 };
    }
    const [students, users] = await Promise.all([
      window.dbAllStrict('alunos'),
      window.dbAllStrict('users')
    ]);
    const data = permissionData && typeof permissionData === 'object' ? permissionData : {};
    const assignments = Array.isArray(data) ? data : (Array.isArray(data.assignments) ? data.assignments : []);
    const studentMap = new Map((students || []).filter(x => x && x.id !== undefined).map(x => [String(x.id), x]));
    const userRecord = (users || []).find(x => x && String(x.id) === idUser) || null;
    const userData = userRecord && userRecord.data && typeof userRecord.data === 'object' ? userRecord.data : userRecord;
    const council = options.includeCouncil === false ? null : {
      classe: String((userData && userData.conselhoClasse) || ''),
      turmas: new Set(Array.isArray(userData && userData.conselhoTurmas) ? userData.conselhoTurmas.map(String) : [])
    };
    const toQuarantine = [];
    for (const [noteId, queueItem] of queueById) {
      const queuedData = queueItem && queueItem.data && typeof queueItem.data === 'object'
        ? queueItem.data : null;
      const note = queuedData || await window.dbGet('notas', noteId);
      if (!note) continue;
      const noteAllowed = _teacherNoteStillAllowed(note, studentMap, assignments, council);
      const queuedVersionAllowed = !queuedData ||
        _teacherNoteWriteStillAllowed(queuedData, studentMap, assignments);
      if (noteAllowed && queuedVersionAllowed) continue;
      const quarantineId = idUser + '/notas/' + noteId;
      const existing = await window.dbGet('access_quarantine', quarantineId);
      const record = {
        ...(existing || {}),
        id: quarantineId,
        userId: idUser,
        kind: noteAllowed ? 'note-pending-write' : 'note',
        recordId: noteId,
        note: note,
        pendingQueueItem: queueItem || (existing && existing.pendingQueueItem) || null,
        reason: String(options.reason || (noteAllowed
          ? 'A alteração pendente deixou de estar autorizada para a disciplina.'
          : 'A atribuição pedagógica deixou de autorizar esta nota.')),
        quarantinedAt: (existing && existing.quarantinedAt) || Date.now(),
        updatedAt: Date.now()
      };
      await window.dbPut('access_quarantine', record);
      const verified = await window.dbGet('access_quarantine', quarantineId);
      if (!verified || verified.userId !== idUser || !verified.note ||
          String(verified.note.id) !== noteId) {
        throw new Error('Não foi possível confirmar a preservação da nota ' + noteId + ' na quarentena.');
      }
      toQuarantine.push({ noteId, note, queueItem, quarantineId, removeNote: !noteAllowed });
      if (toQuarantine.length % 25 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }

    for (const item of pendingDeletes) {
      const quarantineId = idUser + '/eliminacoes/' + String(item.recordId || item.id || '');
      const record = {
        id: quarantineId,
        userId: idUser,
        kind: 'note-deletion',
        recordId: String(item.recordId || item.id || ''),
        pendingDeletion: item,
        reason: String(options.reason || 'Eliminação pendente isolada após alteração de permissões.'),
        quarantinedAt: Date.now()
      };
      await window.dbPut('access_quarantine', record);
      const verified = await window.dbGet('access_quarantine', quarantineId);
      if (!verified || verified.userId !== idUser || !verified.pendingDeletion) {
        throw new Error('Não foi possível preservar uma eliminação pendente na quarentena.');
      }
    }

    // Só remover os registos activos depois de confirmar que todas as cópias
    // foram persistidas no store privado de quarentena.
    for (const item of toQuarantine) {
      if (item.removeNote) await window.dbDelLocalOnly('notas', item.note.id);
      await window.dbDelLocalOnly('sync_queue', 'notas/' + item.noteId);
      _localWriteQueue.delete('notas/' + item.noteId);
    }
    for (const item of pendingDeletes) {
      await window.dbDelLocalOnly('sync_deletions', item.id);
      const remainingDelete = await window.dbGet('sync_deletions', item.id);
      if (remainingDelete) throw new Error('Uma eliminação pendente permaneceu activa após a quarentena.');
    }
    for (const item of toQuarantine) {
      const remainsActive = await window.dbGet('notas', item.noteId);
      if (item.removeNote && remainsActive) {
        throw new Error('A nota ' + item.noteId + ' permaneceu na cache activa após a quarentena.');
      }
      if (!item.removeNote && !remainsActive) {
        throw new Error('A nota ' + item.noteId + ' foi removida da cache apesar de continuar autorizada para leitura.');
      }
      if (await window.dbGet('sync_queue', 'notas/' + item.noteId)) {
        throw new Error('A alteração pendente da nota ' + item.noteId + ' permaneceu na fila após a quarentena.');
      }
    }
    return {
      quarantinedNotes: toQuarantine.length,
      quarantinedDeletions: pendingDeletes.length
    };
  }

  // ════════════════════════════════════════════════════════════════
  // INICIAR TODOS OS LISTENERS
  // ════════════════════════════════════════════════════════════════

  function _iniciarTodosListeners() {
    if (!_SB()) {
      console.warn('[SGE-SYNC] Supabase não disponível — listeners não iniciados.');
      return;
    }
    console.log('[SGE-SYNC] 🚀 A iniciar listeners em tempo real...');
    _iniciarListenerAlunos();
    _iniciarListenerNotas();
    _iniciarListenerUsers();
    _iniciarListenerUsersPendentes();
    _iniciarListenerCfg();
    _iniciarListenerPermissoes();
    console.log('[SGE-SYNC] ✅ Todos os listeners activos.');
  }

  // ════════════════════════════════════════════════════════════════
  // HELPERS INTERNOS
  // ════════════════════════════════════════════════════════════════

  function _actualizarBadgePendentes() {
    _dbAll('users').then(users => {
      const count = (users || []).filter(u => u && u.status === 'pending').length;
      const badge = document.getElementById('users-pending-badge');
      if (badge) { badge.textContent = count; badge.style.display = count > 0 ? '' : 'none'; }
    }).catch(() => {});
  }

  function _bloquearUtilizadorAtual(msg) {
    window.__SGE_ACCESS_REVOKED = true;
    window.__SGE_OFFLINE_MODE = true;
    window.dispatchEvent(new CustomEvent('sge-access-revoked', { detail: { message: msg } }));
    try { localStorage.removeItem(window._sgeProjectStorageKey('sge_current_user')); } catch(e) {}
    try { localStorage.removeItem(window._sgeProjectStorageKey('sge_user_session')); } catch(e) {}
    try { sessionStorage.removeItem(window._sgeProjectStorageKey('sge_current_user')); } catch(e) {}
    _pararTodosListeners();
    if (typeof window.autoSyncTimer    !== 'undefined') clearTimeout(window.autoSyncTimer);
    if (typeof window.autoSyncInterval !== 'undefined' && window.autoSyncInterval) {
      clearInterval(window.autoSyncInterval); window.autoSyncInterval = null;
    }
    const ms = document.getElementById('main-system');
    if (ms) ms.style.display = 'none';
    if (typeof window._sgeShowBlockScreen === 'function') window._sgeShowBlockScreen(msg,'#ef4444','🚫');
    else alert(msg);
  }

  function _soarNotificacao() {
    try {
      const ac   = new (window.AudioContext || window.webkitAudioContext)();
      const osc  = ac.createOscillator();
      const gain = ac.createGain();
      osc.connect(gain); gain.connect(ac.destination);
      osc.frequency.setValueAtTime(880, ac.currentTime);
      osc.frequency.setValueAtTime(660, ac.currentTime + 0.12);
      gain.gain.setValueAtTime(0.18, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35);
      osc.start(ac.currentTime); osc.stop(ac.currentTime + 0.35);
    } catch(e) {}
  }

  // ════════════════════════════════════════════════════════════════
  // HOOK: salvarControlo
  // Ao guardar permissões, re-lê do servidor e propaga a todos.
  // ════════════════════════════════════════════════════════════════

  function _hookSalvarControlo() {
    if (typeof window.salvarControlo !== 'function') {
      setTimeout(_hookSalvarControlo, 300);
      return;
    }
    if (window._salvarControloPatchado) return;
    window._salvarControloPatchado = true;

    const _origSalvar = window.salvarControlo;
    window.salvarControlo = async function () {
      // Não anunciar/propagar uma gravação que ainda não terminou ou falhou.
      const sucesso = await _origSalvar();
      if (sucesso !== true) return sucesso;
      const fb = _SB();
      if (!fb || !_isOnline()) return sucesso;
      try {
        const { db, doc, collection, getDoc } = fb;
        const snap = await getDoc(doc(collection(db,'config'), 'permissoes_professores'));
        if (snap.exists && snap.exists()) {
          const data = snap.data ? snap.data() : snap;
          _propagarPermissoes(data);
        } else {
          throw new Error('O Supabase não devolveu o registo de permissões após a gravação.');
        }
      } catch(e) {
        console.warn('[SGE-SYNC] Gravação concluída, mas não foi possível confirmar o broadcast:', e.message || e);
      }
      return sucesso;
    };
    console.log('[SGE-SYNC] ✅ salvarControlo patched — broadcast de permissões activo.');
  }

  // ════════════════════════════════════════════════════════════════
  // VISIBILITYCHANGE — Ao mudar de aba e voltar, re-aplicar definições
  // Garante que qualquer mudança feita noutro dispositivo se reflecte
  // imediatamente quando o utilizador regressa a esta aba.
  // ════════════════════════════════════════════════════════════════

  function _iniciarVisibilityHandler() {
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden) return;
      if (_currentUser() && _isOnline()) {
        _loadAutomaticLogsControl().catch(error =>
          console.warn('[SGE-SYNC] Não foi possível actualizar o estado global da automação ao regressar à aplicação:', error && (error.message || error))
        );
      }
      if (typeof window.applySettings === 'function') {
        try { window.applySettings(); } catch(e) {}
      }
      if (window.S && window.S.insignia) _aplicarInsignia(window.S.insignia);
      // Regressar à janela reaplica apenas a UI local. Os dados só são re-renderizados
      // quando uma alteração pontual chega por Realtime ou quando o utilizador executa Sync.
    });
  }

  // Recepção leve de notas: subscreve apenas eventos da tabela, sem
  // descarregar a colecção inteira no arranque. O payload actualiza uma
  // única nota na IndexedDB e a vista activa é refrescada em seguida.
  function _iniciarListenerNotasImportadas() {
    const fb = _SB();
    const client = fb && fb.db && fb.db._supabaseClient;
    if (!client || typeof client.channel !== 'function') return;
    _pararListener('notas-importadas');

    const channel = client.channel('sge-notas-live-' + String(_currentUser() && _currentUser().id || 'sessao'));
    channel.on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'notas'
    }, payload => {
      Promise.resolve().then(async () => {
        const eventType = payload && payload.eventType;
        const row = eventType === 'DELETE' ? payload.old : payload.new;
        const id = row && row.id ? String(row.id) : '';
        if (!id) return;

        if (eventType === 'DELETE') {
          const local = await _dbGet('notas', id).catch(() => null);
          const ano = window.S && window.S.ano ? String(window.S.ano) : '';
          if (local && (!ano || String(local.anoLectivo || '') === ano)) {
            if (local._syncPending) return;
            await _dbDel('notas', id).catch(() => {});
            _debounce('reload-notas-live', () => _recarregarTabAtiva(['minipautas','pautastrim','pautageral','estatistica','boletim','dashboard']), 120);
          }
          return;
        }

        let data = row.data && typeof row.data === 'object' ? { ...row.data, id } : null;
        if (!data) return;
        const ano = window.S && window.S.ano ? String(window.S.ano) : '';
        if (ano && String(data.anoLectivo || '') !== ano) return;

        const local = await _dbGet('notas', id).catch(() => null);
        // Fundir por campo: aplicar alterações remotas não pendentes e preservar
        // exclusivamente os campos que este dispositivo ainda tem por enviar.
        if (local && local._syncPending && !Array.isArray(local._syncChangedFields)) {
          // Uma fila antiga sem mapa de campos é preservada integralmente.
          return;
        }
        if (local && local._syncPending) {
          const pendingFields = new Set(local._syncChangedFields);
          const remoteConflicts = local._syncRemoteConflicts && typeof local._syncRemoteConflicts === 'object'
            ? { ...local._syncRemoteConflicts } : {};
          const merged = { ...local, ...data, id };
          pendingFields.forEach(field => {
            const localValue = local[field] === undefined ? null : local[field];
            const remoteValue = data[field] === undefined ? null : data[field];
            if (!Object.is(localValue, remoteValue)) remoteConflicts[field] = remoteValue;
            merged[field] = localValue;
          });
          ['_syncPending','_syncChangedFields','_syncExpectedFields','_syncMutationId','_sgeImportedNote']
            .forEach(key => {
              if (Object.prototype.hasOwnProperty.call(local, key)) merged[key] = local[key];
              else delete merged[key];
            });
          if (Object.keys(remoteConflicts).length) merged._syncRemoteConflicts = remoteConflicts;
          else delete merged._syncRemoteConflicts;
          data = merged;
          const pendingItem = { store: 'notas', table: 'notas', id, data: merged };
          _localWriteQueue.set('notas/' + id, pendingItem);
          await _persistQueueItem(pendingItem);
        }
        if (local && !local._syncPending && _syncRecordsEqual(local, data)) return;

        await _dbPut('notas', { ...data, _syncPending: !!(local && local._syncPending) }).catch(error => {
          console.warn('[SGE-SYNC] Não foi possível aplicar nota recebida em tempo real:', id, error);
        });
        if (typeof window._sgeNotificarNotaActualizada === 'function') {
          window._sgeNotificarNotaActualizada(data, 'realtime');
        } else if (window.DataManager && typeof window.DataManager.onSupabaseChange === 'function') {
          window.DataManager.onSupabaseChange('notas', { type: 'modified', new: data });
        }
        _debounce('reload-notas-live', () => {
          const tab = _activeTabId();
          if (['minipautas','pautastrim','pautageral','estatistica','boletim','dashboard'].includes(tab)) {
            _recarregarTabAtiva([tab]);
          }
        }, 120);
      }).catch(error => console.warn('[SGE-SYNC] Erro ao receber nota em tempo real:', error));
    }).subscribe(status => {
      if (status === 'SUBSCRIBED') {
        console.log('[SGE-SYNC] Canal de notas em tempo real activo.');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        console.warn('[SGE-SYNC] Canal de notas em tempo real indisponível:', status);
      }
    });

    _unsubscribes['notas-importadas'] = () => {
      try { client.removeChannel(channel); } catch (_) {}
    };
  }

  // ════════════════════════════════════════════════════════════════
  // ARRANQUE
  // ════════════════════════════════════════════════════════════════

  async function _arrancar() {
    if (_inicializado) return;
    if (!_SB()) { window.addEventListener('supabase-ready', _arrancar, { once: true }); return; }
    if (!_currentUser()) { window.addEventListener('sge-login-ok', _arrancar, { once: true }); return; }
    // Arranque Local-First: manter os dados operacionais em IndexedDB.
    // Só activar a recepção Realtime das notas; não descarregar colecções
    // nem iniciar a sincronização geral durante o arranque.
    try {
      await _loadAutomaticLogsControl();
    } catch (error) {
      _setAutomaticLogsEnabled(false);
      console.warn('[SGE-SYNC] Não foi possível validar o controlo global da automação; as rotinas automáticas ficam suspensas até nova leitura. Sync manual continua disponível:', error && (error.message || error));
    }
    _inicializado = true;
    // Hidratar a fila em segundo plano uma única vez. A sincronização manual
    // aguarda esta promessa, sem atrasar o arranque nem repetir a leitura.
    _ensurePendingQueueLoaded().catch(error =>
      console.warn('[SGE-SYNC] Não foi possível hidratar a fila local no arranque:', error)
    );
    if (_automaticLogsEnabled()) {
      _iniciarListenerNotasImportadas();
      console.log('[SGE-SYNC] Automação activa: recepção Realtime limitada às notas; sincronização geral aguarda a acção configurada.');
      setTimeout(() => {
        if (!_automaticLogsEnabled()) return;
        sincronizarNotasImportadas({ startup: true }).catch(error =>
          console.warn('[SGE-SYNC] Retoma do envio prioritário de notas importadas falhou:', error)
        );
      }, 0);
    } else {
      console.log('[SGE-SYNC] Automação global suspensa pelo Admin VIP; filas locais preservadas e Sync manual disponível.');
    }
  }

  // ════════════════════════════════════════════════════════════════
  // FILA OFFLINE PERSISTIDA NO INDEXEDDB (Acção #6)
  // Quando o utilizador guarda dados sem ligação, o registo recebe
  // a flag _syncPending = true no IndexedDB. Ao voltar online,
  // sincronizacaoInicial() detecta esses registos e envia-os.
  //
  // Envolvemos dbPut global: qualquer escrita feita enquanto offline
  // é automaticamente marcada como pendente.
  // ════════════════════════════════════════════════════════════════

  // ── Persistência universal de alterações locais ─────────────────────
  // O mapeamento corresponde aos stores IndexedDB e às tabelas públicas.
  const _STORE_TO_TABLE = {
    alunos: 'alunos',
    notas: 'notas',
    users: 'users',
    cfg: 'cfg',
    historico: 'historico',
  };
  const _AUTO_SYNC_INTERVALS = [300000, 1800000, 3600000, 86400000, 0];
  function _getAutoSyncIntervalMs() {
    return typeof window._getAutoSyncInterval === 'function' ? window._getAutoSyncInterval() : 0;
  }
  const _localWriteQueue = new Map();
  let _pendingQueueReady = null;
  let _localWriteTimer = null;
  let _localWriteFlush = null;
  let _fullSyncPromise = null;
  let _priorityNotesFlush = null;
  let _priorityNotesRetryTimer = null;
  let _priorityNotesRetryDelay = 5000;
  let _miniPautaFlush = null;
  function _resetGenerationKey() { return window._sgeProjectStorageKey('sge_sync_reset_generation'); }
  const _RESET_GENERATION_RECHECK_MS = 15000;
  let _resetGenerationPromise = null;
  let _resetGenerationCheckedAt = 0;
  let _resetGenerationBlocked = false;
  let _resetGenerationRetryTimer = null;
  const _RESET_GENERATION_RETRY_MS = 10000;

  // Falhas de transporte são transitórias: não podem bloquear a sincronização
  // para sempre. Erros de autorização, RPC inválida ou marcador local incoerente
  // continuam a ser tratados como falhas de segurança (fail-closed).
  function _isTransientGenerationError(error) {
    if (error && error.sgeTransient === true) return true;
    const message = String(error && (error.message || error) || '').toLowerCase();
    const code = String(error && error.code || '').toLowerCase();
    const statusValue = error && (error.status ?? (error.context && error.context.status) ?? (error.cause && error.cause.status));
    const hasStatus = statusValue !== undefined && statusValue !== null && statusValue !== '';
    const status = hasStatus ? Number(statusValue) : NaN;
    return navigator.onLine === false ||
      /failed to fetch|fetch failed|network|timeout|timed out|offline|connection|load failed|aborted|aborterror|temporar|econn|enotfound|err_network|gateway|service unavailable/i.test(message) ||
      ['network_error','timeout','aborterror','econnreset','enotfound','etimedout'].includes(code) ||
      (hasStatus && [0,408,425,429,500,502,503,504].includes(status));
  }

  function _scheduleResetGenerationRetry() {
    if (_resetGenerationRetryTimer) return;
    _resetGenerationRetryTimer = setTimeout(() => {
      _resetGenerationRetryTimer = null;
      _ensureResetGeneration().then(validated => {
        if (validated && _automaticLogsEnabled()) {
          return sincronizarNotasImportadas({ generationRetry: true }).catch(error =>
            console.warn('[SGE-SYNC] Retoma das notas após validar geração falhou:', error)
          );
        }
      }).catch(error => {
        console.warn('[SGE-SYNC] Nova tentativa de validação da geração falhou:', error);
      });
    }, _RESET_GENERATION_RETRY_MS);
  }

  // Revalidar periodicamente a geração no servidor. A barreira PostgreSQL
  // continua a rejeitar escritas mesmo no intervalo entre verificações.
  async function _ensureResetGeneration() {
    if (_resetGenerationBlocked) return false;
    if (_resetGenerationPromise) return _resetGenerationPromise;
    if (navigator.onLine === false || window.__SGE_OFFLINE_MODE) return false;
    if (Date.now() - _resetGenerationCheckedAt < _RESET_GENERATION_RECHECK_MS) return true;

    _resetGenerationPromise = (async () => {
      const fb = _SB();
      const client = fb && fb.db && fb.db._supabaseClient;
      if (!client || typeof client.rpc !== 'function') {
        const error = new Error('Cliente Supabase indisponível para validar a geração.');
        error.sgeTransient = true;
        throw error;
      }
      let generationTimeout = null;
      const initializedGeneration = Number(window._SGE_RESET_GENERATION);
      const initializedAt = Number(window._SGE_RESET_GENERATION_CHECKED_AT || 0);
      const hasFreshInitializationCheck =
        window._SGE_GENERATION_PENDING === false &&
        Number.isSafeInteger(initializedGeneration) &&
        initializedGeneration >= 0 &&
        Number.isFinite(initializedAt) &&
        initializedAt > 0 &&
        Date.now() >= initializedAt &&
        Date.now() - initializedAt < _RESET_GENERATION_RECHECK_MS;
      const generationResult = hasFreshInitializationCheck
        ? { data: initializedGeneration, error: null }
        : await Promise.race([
            client.rpc('sge_get_reset_generation'),
            new Promise((_, reject) => {
              generationTimeout = setTimeout(() => {
                const error = new Error('Tempo limite ao validar a geração de segurança.');
                error.sgeTransient = true;
                reject(error);
              }, 5000);
            })
          ]).finally(() => clearTimeout(generationTimeout));
      const { data: serverGeneration, error: generationError } = generationResult;
      if (generationError) throw generationError;
      if (
        (typeof serverGeneration !== 'number' && typeof serverGeneration !== 'string') ||
        (typeof serverGeneration === 'string' && !/^\d+$/.test(serverGeneration)) ||
        (typeof serverGeneration === 'number' && !Number.isSafeInteger(serverGeneration))
      ) {
        throw new Error('O servidor não devolveu uma geração de segurança válida.');
      }
      const generation = Number(serverGeneration);
      if (!Number.isSafeInteger(generation) || generation < 0) {
        throw new Error('Geração de segurança do servidor inválida.');
      }
      if (!client.rest || !client.rest.headers) {
        const error = new Error('Cliente Supabase ainda não disponibilizou os cabeçalhos de segurança.');
        error.sgeTransient = true;
        throw error;
      }
      const generationHeaders = { ...client.rest.headers };
      const clientInfoKey = Object.keys(generationHeaders).find(key => key.toLowerCase() === 'x-client-info') || 'X-Client-Info';
      const clientInfoBase = String(generationHeaders[clientInfoKey] || '').replace(/(^|\s)sge-generation=\d+/g, '').trim();
      generationHeaders[clientInfoKey] = (clientInfoBase + ' sge-generation=' + generation).trim();
      generationHeaders['x-sge-generation'] = String(generation);
      client.headers = generationHeaders;      client.rest.headers = generationHeaders;
      if (client.functions && client.functions.headers) {
        client.functions.headers = { ...generationHeaders };
      }
      window._SGE_RESET_GENERATION = generation;

      let stored = null;
      try {
        const raw = localStorage.getItem(_resetGenerationKey());
        if (raw !== null) {
          stored = Number(raw);
          if (!Number.isSafeInteger(stored) || stored < 0) {
            throw new Error('Marcador local de geração inválido.');
          }
        }
      } catch (error) {
        if (error && error.message) throw error;
      }

      // Na geração zero ainda não ocorreu nenhum reset: preservar dados offline
      // pendentes. Se o marcador faltar após um reset (geração > 0), invalidar.
      // Qualquer divergência entre marcador e servidor também invalida o cache.
      const mustInvalidate = stored === null ? generation > 0 : stored !== generation;
      if (mustInvalidate) {
        _syncLog('🛡️', 'A invalidar dados locais de uma geração anterior…', 'warning');
        clearTimeout(_localWriteTimer);
        clearTimeout(_deleteFlushTimer);
        _localWriteQueue.clear();

        const stores = [
          'alunos','notas','users','cfg','historico','sync_deletions','sync_queue','access_quarantine',
          'teachers','teacher_permissions','academic_history_students',
          'academic_history_grades','academic_history_enrollments',
          'academic_history_imports','academic_history_import_rows',
          'academic_history_import_row_archive','academic_history_student_links',
          'academic_year_archives','academic_year_results','academic_year_transitions',
          'academic_year_closures','academic_year_test_snapshots',
          'academic_year_identity_reviews','certificado_medias_ciclo'
        ];
        if (typeof window.dbAllStrict !== 'function' || typeof window.dbDel !== 'function') {
          throw new Error('Operações IndexedDB estritas indisponíveis; não é seguro adoptar a geração.');
        }
        const anterior = window.__SGE_SUPPRESS_REMOTE_APPLY;
        window.__SGE_SUPPRESS_REMOTE_APPLY = true;
        try {
          // Em dispositivos novos, a geração do servidor pode ser > 0 mas a
          // IndexedDB ainda não contém dados. Confirmar todos os stores em
          // paralelo evita dezenas de leituras e verificações sequenciais no
          // primeiro acesso mobile. Só executar a limpeza completa se existir
          // efectivamente algum registo local.
          const initialRows = await Promise.all(stores.map(store => window.dbAllStrict(store)));
          const hasLocalData = initialRows.some(rows => Array.isArray(rows) && rows.length > 0);
          if (hasLocalData) {
            for (const store of stores) {
              const rows = await window.dbAllStrict(store);
              for (const row of rows || []) {
                const id = store === 'cfg' ? (row && (row.k || row.id)) : (row && row.id);
                if (id === undefined || id === null || id === '') {
                  throw new Error('Não foi possível identificar uma chave local em ' + store + '.');
                }
                await _dbDel(store, id);
              }
              const remaining = await window.dbAllStrict(store);
              if (remaining.length) {
                throw new Error('A invalidação do cache não ficou completa em ' + store + '.');
              }
            }
          }
        } finally {
          window.__SGE_SUPPRESS_REMOTE_APPLY = anterior || false;
        }

        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && (key.startsWith('sge_sync_pending_') ||
                        key.startsWith(_syncCursorPrefix()) ||
                        key === _syncQueueBackfillKey())) localStorage.removeItem(key);
          }
        } catch (error) {
          throw new Error('Não foi possível limpar as filas locais pendentes: ' + (error.message || error));
        }
        _ultimaSyncCompleta = 0;
        _prevCountPendentes = -1;
        _setLastSyncAt(0);
      }

      localStorage.setItem(_resetGenerationKey(), String(generation));
      _resetGenerationCheckedAt = Date.now();
      window.__SGE_RESET_GENERATION_BLOCKED = false;
      if (_resetGenerationRetryTimer) clearTimeout(_resetGenerationRetryTimer);
      _resetGenerationRetryTimer = null;
      _syncLog('🛡️', 'Geração de segurança validada (' + generation + ').', 'success');
      return true;
    })().catch(error => {
      _resetGenerationCheckedAt = 0;
      if (_isTransientGenerationError(error)) {
        console.warn('[SGE-SYNC] Validação da geração adiada por indisponibilidade temporária:', error.message || error);
        _syncLog('⚠️', 'Sem ligação ao servidor de segurança. As alterações continuam guardadas localmente; a validação será repetida automaticamente.', 'warning');
        _scheduleResetGenerationRetry();
        return false;
      }
      _resetGenerationBlocked = true;
      window.__SGE_RESET_GENERATION_BLOCKED = true;
      console.error('[SGE-SYNC] Segurança da geração não validada; sincronização bloqueada:', error);
      _syncLog('⛔', 'Sincronização bloqueada por falha na validação de segurança.', 'error');
      _toast('Sincronização bloqueada: ' + (error.message || error), 'error', 9000);
      return false;
    }).finally(() => {
      _resetGenerationPromise = null;
    });
    return _resetGenerationPromise;
  }

  // Disponibilizar a mesma validação ao fluxo de autenticação, antes de operações remotas.
  window._sgeEnsureResetGeneration = _ensureResetGeneration;

  function _storeRecordId(store, obj) {
    if (!obj || typeof obj !== 'object') return null;
    return store === 'cfg' ? (obj.k || obj.id || null) : (obj.id || null);
  }

  function _syncCleanRecord(obj) {
    const clean = { ...obj };
    delete clean._syncPending;
    delete clean._sgeImportedNote;
    delete clean._syncChangedFields;
    delete clean._syncExpectedFields;
    delete clean._syncMutationId;
    delete clean._syncRemoteConflicts;
    delete clean._syncCreatePending;
    delete clean._syncLegacyUnresolved;
    delete clean._syncLegacyNeedsReconcile;
    delete clean._syncLegacyEditedFields;
    delete clean._syncLegacyPreviousFields;
    if (clean.k === 'main' && clean.v && typeof clean.v === 'object' &&
        typeof clean.v.insignia === 'string' && clean.v.insignia.length > 700000) {
      clean.v = { ...clean.v };
      delete clean.v.insignia;
    }
    return clean;
  }

  function _syncComparableValue(value) {
    if (Array.isArray(value)) return value.map(_syncComparableValue);
    if (!value || typeof value !== 'object') return value;
    const ignored = new Set(['_syncPending', '_sgeImportedNote', '_syncChangedFields', '_syncExpectedFields', '_syncMutationId', '_syncRemoteConflicts', '_syncCreatePending', '_syncLegacyUnresolved', '_syncLegacyNeedsReconcile', '_syncLegacyEditedFields', '_syncLegacyPreviousFields', '_updatedAt', 'updatedAt', 'updated_at']);
    const result = {};
    Object.keys(value).filter(key => !ignored.has(key)).sort().forEach(key => {
      result[key] = _syncComparableValue(value[key]);
    });
    return result;
  }

  function _syncRecordsEqual(local, remote) {
    try {
      return JSON.stringify(_syncComparableValue(local)) === JSON.stringify(_syncComparableValue(remote));
    } catch (_) { return false; }
  }

  function _syncCursorPrefix() { return window._sgeProjectStorageKey('sge_sync_change_cursor') + '_'; }
  function _syncQueueBackfillKey() { return window._sgeProjectStorageKey('sge_sync_queue_backfill_v1'); }

  function _syncChangeCursorKey() {
    const user = _currentUser();
    const uid = String(user && user.id || 'anonymous').replace(/[^a-zA-Z0-9_-]/g, '_');
    const year = String((window.S && window.S.ano) || 'all').replace(/[^a-zA-Z0-9_-]/g, '_');
    return _syncCursorPrefix() + uid + '_' + year;
  }

  // O ano lectivo é uma definição oficial da escola, não uma preferência local
  // do professor. Actualizá-lo antes de escolher o cursor ou filtrar dados.
  async function _syncRefreshOfficialSchoolYear() {
    if (typeof window._sgeGetCachedSupabaseDoc !== 'function' ||
        typeof window._sgeInvalidateSupabaseReadCache !== 'function') {
      throw new Error('Não foi possível validar no servidor a configuração oficial do ano lectivo.');
    }
    // A sincronização deve validar o ano actual no servidor, nunca aceitar
    // uma entrada cfg/main ainda dentro do TTL da cache do navegador.
    window._sgeInvalidateSupabaseReadCache('cfg', 'official-school-year-sync');
    let remoteMainData=null;
    try{
      const remoteMainDoc = await window._sgeGetCachedSupabaseDoc({ col: 'cfg', id: 'main' });
      remoteMainData = remoteMainDoc && remoteMainDoc.exists() ? remoteMainDoc.data() : null;
    }catch(cacheError){
      console.warn('[SGE-SYNC] Leitura cacheada de cfg/main falhou; a confirmar directamente no Supabase:',cacheError);
    }
    // Em dispositivos móveis, após alternar a conta, o wrapper de leitura pode
    // ainda devolver um snapshot vazio da sessão anterior. Confirmar cfg/main
    // directamente com o cliente autenticado antes de interromper a sincronização.
    if(!remoteMainData||!remoteMainData.v||typeof remoteMainData.v!=='object'){
      const supabase=_SB();
      const client=supabase&&supabase.db&&supabase.db._supabaseClient;
      if(client&&typeof client.from==='function'){
        const result=await client.from('cfg').select('id,data').eq('id','main').limit(1);
        if(result.error)throw new Error('Não foi possível validar cfg/main no Supabase: '+result.error.message);
        const row=Array.isArray(result.data)?result.data[0]:null;
        remoteMainData=row&&row.data?{k:'main',id:'main',...row.data}:null;
      }
    }
    const remoteSettings = remoteMainData && remoteMainData.v;
    if (!remoteSettings || typeof remoteSettings !== 'object') {
      throw new Error('A configuração oficial da escola não foi encontrada no servidor; a sincronização foi interrompida para evitar usar um ano lectivo desactualizado.');
    }

    const remoteYear = String(remoteSettings.ano || '').trim();
    if (!remoteYear) {
      throw new Error('O servidor não devolveu um ano lectivo oficial válido; a sincronização foi interrompida.');
    }
    const localYear = String((window.S && window.S.ano) || '').trim();
    if (remoteYear && remoteYear !== localYear) {
      if (typeof window._sgeApplyRemoteSettings === 'function') {
        window._sgeApplyRemoteSettings(remoteSettings);
      } else {
        window.S = { ...(window.S || {}), ...remoteSettings };
        if (typeof window.applySettings === 'function') {
          try { window.applySettings(); } catch (_) {}
        }
      }
      const cfgRecord = { ...remoteMainData, k: 'main', id: 'main' };
      await _dbPut('cfg', cfgRecord);
      console.log('[SGE-SYNC] Ano lectivo oficial actualizado:', localYear || 'não definido', '→', remoteYear);
    }
    return remoteYear || localYear;
  }

  async function _readSyncChangeWatermark(client) {
    const { data, error } = await client.rpc('sge_sync_change_watermark');
    if (error) {
      throw new Error('A sincronização incremental ainda não está preparada no servidor. Aplique primeiro a migração sge_incremental_sync_change_log. Detalhe: ' + error.message);
    }
    return Math.max(0, Number(data) || 0);
  }

  function _applyRemoteCfgRecord(id, data) {
    if (!data) return;
    if (id === 'main' && data.v) {
      if (typeof window._sgeApplyRemoteSettings === 'function') {
        window._sgeApplyRemoteSettings(data.v);
      } else {
        window.S = { ...(window.S || {}), ...data.v };
        if (!window.S.margens) window.S.margens = { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
        if (window.S.insignia) _aplicarInsignia(window.S.insignia);
        if (typeof window.applySettings === 'function') try { window.applySettings(); } catch(e) {}
      }
    }
    if (id === 'main_insignia' && data.insignia) {
      window.S = window.S || {};
      window.S.insignia = data.insignia;
      _aplicarInsignia(data.insignia);
    }
    if (id === 'desistidos_bloqueio') {
      window._mpDesistidosBloqueados = !!data.bloqueado;
    }
  }

  async function _applySyncChangeLog(client, cursor, ano) {
    const cursorInicial = Math.max(0, Number(cursor) || 0);
    const watermark = await _readSyncChangeWatermark(client);
    let cursorMax = cursorInicial;
    let offset = 0;
    let total = 0;
    let fullyDrained = watermark <= cursorInicial;
    const latest = new Map();

    while (watermark > cursorInicial) {
      const { data, error } = await client.from('sge_sync_changes')
        .select('seq,table_name,record_id,operation,old_ano_lectivo,new_ano_lectivo,scope_user_id,created_at')
        .gt('seq', String(cursorInicial))
        .lte('seq', String(watermark))
        .order('seq', { ascending: true })
        .range(offset, offset + 499);
      if (error) throw new Error('Não foi possível consultar as alterações incrementais: ' + error.message);
      const page = data || [];
      total += page.length;

      for (const event of page) {
        if (!event) continue;
        const seq = Number(event.seq) || 0;
        if (seq > cursorMax) cursorMax = seq;
        if (!event.record_id || !event.table_name) continue;
        if ((event.table_name === 'alunos' || event.table_name === 'notas') && ano &&
            String(event.old_ano_lectivo || '') !== String(ano) &&
            String(event.new_ano_lectivo || '') !== String(ano)) continue;
        latest.set(event.table_name + '/' + String(event.record_id), event);
      }

      if (page.length < 500) {
        fullyDrained = true;
        break;
      }
      if (total >= 50000) break;
      offset += page.length;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    // Só saltar directamente para o watermark quando todas as páginas visíveis
    // foram lidas. Ao atingir o limite de segurança, conservar o último seq
    // efectivamente processado para continuar no próximo Sync sem perder eventos.
    if (fullyDrained) cursorMax = Math.max(cursorMax, watermark);
    const hasMore = !fullyDrained;

    const currentUser = _currentUser();
    const scopeEvents = [...latest.values()].filter(event => event.table_name === 'scope');
    const scopeChanged = !_isAdmin() && currentUser && scopeEvents.some(event =>
      event.scope_user_id && String(event.scope_user_id) === String(currentUser.id)
    );

    if (scopeChanged) {
      try {
        const prefix = _syncChangeCursorKey() + '_cache_verified_';
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && key.startsWith(prefix)) localStorage.removeItem(key);
        }
      } catch (_) {}
      for (const store of ['alunos','notas']) {
        const rows = await _dbAll(store).catch(() => []);
        for (const row of rows || []) {
          if (row && row.id) await _dbDel(store, row.id, { skipStatisticsCacheInvalidation: true }).catch(() => {});
        }
      }
      for (const store of ['alunos','notas']) {
        for (const item of await _dbAll('sync_queue').catch(() => [])) {
          if (item && item.store === store && item.id) {
            _localWriteQueue.delete(item.table + '/' + item.recordId);
            await _dbDel('sync_queue', item.id).catch(() => {});
          }
        }
        for (const item of await _dbAll('sync_deletions').catch(() => [])) {
          if (item && item.store === store && item.id) await _dbDel('sync_deletions', item.id).catch(() => {});
        }
      }
      for (const [key, item] of _localWriteQueue) {
        if (item && (item.store === 'alunos' || item.store === 'notas')) _localWriteQueue.delete(key);
      }
      const uid = String(currentUser.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      const prefix = _syncCursorPrefix() + uid + '_';
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && key.startsWith(prefix)) localStorage.removeItem(key);
        }
      } catch(_) {}
      if (typeof window._sgeInvalidateStatisticsCache === 'function') {
        await window._sgeInvalidateStatisticsCache();
      }
      return { ok: true, recebidos: total, aplicados: 0, cursor: cursorMax, requiresBootstrap: true };
    }

    // Alterações de turma/classe de um aluno invalidam apenas esse aluno e
    // as respectivas notas; os restantes registos locais e pendentes mantêm-se.
    if (!_isAdmin()) for (const event of scopeEvents) {
      if (event.scope_user_id || !event.record_id || event.record_id === '*') continue;
      const alunoId = String(event.record_id);
      _localWriteQueue.delete('alunos/' + alunoId);
      await _dbDel('sync_queue', 'alunos/' + alunoId).catch(() => {});
      await _dbDel('alunos', alunoId, { skipStatisticsCacheInvalidation: true }).catch(() => {});
      const notasLocais = await _dbAll('notas').catch(() => []);
      const notasAfetadas = new Set();
      for (const nota of notasLocais || []) {
        if (!nota || String(nota.alunoId || '') !== alunoId) continue;
        const notaId = String(nota.id || '');
        if (notaId) {
          notasAfetadas.add(notaId);
          _localWriteQueue.delete('notas/' + notaId);
          await _dbDel('sync_queue', 'notas/' + notaId).catch(() => {});
          await _dbDel('notas', notaId, { skipStatisticsCacheInvalidation: true }).catch(() => {});
        }
      }
      const eliminacoes = await _dbAll('sync_deletions').catch(() => []);
      for (const item of eliminacoes || []) {
        if (!item || !item.id) continue;
        if ((item.store === 'notas' && notasAfetadas.has(String(item.recordId))) ||
            (item.store === 'alunos' && String(item.recordId) === alunoId)) {
          await _dbDel('sync_deletions', item.id).catch(() => {});
        }
      }
    }

    if (!_isAdmin() && scopeEvents.some(event => !event.scope_user_id && event.record_id && event.record_id !== '*') &&
        typeof window._sgeInvalidateStatisticsCache === 'function') {
      await window._sgeInvalidateStatisticsCache();
    }

    const grouped = new Map();
    for (const event of latest.values()) {
      if (!['alunos','notas','users','historico','cfg','config'].includes(event.table_name)) continue;
      if (!grouped.has(event.table_name)) grouped.set(event.table_name, []);
      grouped.get(event.table_name).push(event);
    }

    let aplicados = 0;
    const alteradas = new Set();
    for (const [table, events] of grouped) {
      const remoteById = new Map();
      const ids = events.filter(event => event.operation !== 'DELETE')
        .map(event => String(event.record_id));
      for (let i = 0; i < ids.length; i += 100) {
        const batchIds = [...new Set(ids.slice(i, i + 100))];
        if (!batchIds.length) continue;
        const { data, error } = await client.from(table).select('id,data').in('id', batchIds);
        if (error) throw new Error('Não foi possível obter alterações de ' + table + ': ' + error.message);
        (data || []).forEach(row => {
          if (row && row.id) remoteById.set(String(row.id), {
            ...(row.data && typeof row.data === 'object' ? row.data : {}),
            id: String(row.id)
          });
        });
      }

      for (const event of events) {
        const id = String(event.record_id);
        const remote = remoteById.get(id) || null;
        let store = table;
        let localId = id;

        if (table === 'config') {
          store = 'cfg';
          localId = 'config_' + id;
        }
        if (table === 'cfg') store = 'cfg';

        if (event.operation === 'DELETE' || !remote) {
          const pendingLocal = await _dbGet(store, localId).catch(() => null);
          const localTsRaw = pendingLocal && (pendingLocal._updatedAt || pendingLocal.updatedAt || pendingLocal.updated_at);
          const localTs = typeof localTsRaw === 'number' ? localTsRaw : (Date.parse(localTsRaw || '') || 0);
          const eventTs = Date.parse(event.created_at || '') || 0;
          if (pendingLocal && pendingLocal._syncPending && localTs > eventTs) continue;
          if (table === 'users' && _currentUser() && String(_currentUser().id) === id) {
            _bloquearUtilizadorAtual('A sua conta foi eliminada pelo administrador.\nContacte o administrador da escola.');
            continue;
          }
          if (table === 'config' && _isAdmin()) {
            try { localStorage.removeItem(_customConfigStorageKey('config', id)); } catch(_) {}
            _localWriteQueue.delete('config/' + id);
          }
          if (table === 'alunos') {
            const notasLocais = await _dbAll('notas').catch(() => []);
            for (const nota of notasLocais || []) {
              if (!nota || String(nota.alunoId || '') !== id || !nota.id) continue;
              const notaId = String(nota.id);
              _localWriteQueue.delete('notas/' + notaId);
              await _dbDel('sync_queue', 'notas/' + notaId).catch(() => {});
              await _dbDel('notas', notaId, { skipStatisticsCacheInvalidation: true }).catch(() => {});
            }
            alteradas.add('notas');
          }
          if (['alunos','notas','users','historico','cfg','config'].includes(table)) {
            _localWriteQueue.delete(table + '/' + id);
            await _dbDel('sync_queue', table + '/' + id).catch(() => {});
            await _dbDel(store, localId, { skipStatisticsCacheInvalidation: true }).catch(() => {});
            alteradas.add(store);
            aplicados++;
          }
          continue;
        }

        const local = await _dbGet(store, localId).catch(() => null);
        if (local && local._syncPending) continue;
        if (table === 'config' && _isAdmin()) {
          const customKey = _customConfigStorageKey('config', id);
          if (localStorage.getItem(customKey)) continue;
        }

        if (table === 'users') {
          if (typeof window._sgeUpsertRemoteUser === 'function') {
            await window._sgeUpsertRemoteUser(remote).catch(error => {
              console.warn('[SGE-SYNC] Perfil remoto não aplicado:', id, error);
              throw error;
            });
          } else {
            await _dbPut('users', { ...remote, id, _syncPending: false });
          }
          const user = _currentUser();
          if (user && String(user.id) === id && ['rejected','deleted','blocked'].includes(remote.status)) {
            _bloquearUtilizadorAtual('O seu acesso ao sistema foi revogado pelo administrador.');
          }
          alteradas.add('users');
        } else if (table === 'cfg') {
          await _dbPut('cfg', { ...remote, k: id, id, _syncPending: false });
          _applyRemoteCfgRecord(id, remote);
          alteradas.add('cfg');
        } else if (table === 'config') {
          await _dbPut('cfg', { ...remote, k: localId, id: localId, _syncPending: false });
          if (id === 'permissoes_professores') _aplicarPermissoesLocalmente(remote);
          alteradas.add('cfg');
        } else {
          await _dbPut(store, { ...remote, id, _syncPending: false }, { skipStatisticsCacheInvalidation: true });
          alteradas.add(store);
        }
        aplicados++;
      }
    }

    if (cursorMax > Number(cursor || 0)) {
      try { localStorage.setItem(_syncChangeCursorKey(), String(cursorMax)); } catch(_) {}
    }
    if ((alteradas.has('alunos') || alteradas.has('notas')) &&
        typeof window._sgeInvalidateStatisticsCache === 'function') {
      await window._sgeInvalidateStatisticsCache();
    }
    if (alteradas.has('historico') && typeof window._sgeInvalidateAdminHistoryWindow === 'function') {
      window._sgeInvalidateAdminHistoryWindow();
    }
    if (alteradas.size) _recarregarTabAtiva([_activeTabId()]);
    return { ok: true, recebidos: total, aplicados, cursor: cursorMax, hasMore };
  }

  async function _persistQueueItem(item) {
    if (!item || !item.table || !item.id) return;
    const key = item.table + '/' + item.id;
    await _dbPut('sync_queue', { ...item, recordId: String(item.id), id: key });
  }

  async function _loadPersistedWriteQueue(options = {}) {
    const persisted = await _dbAll('sync_queue').catch(() => []);
    for (const item of persisted || []) {
      if (!item || !item.table || !item.store || !item.data || !item.id) continue;
      const prefix = item.table + '/';
      const recordId = item.recordId
        ? String(item.recordId)
        : String(item.id).startsWith(prefix)
          ? String(item.id).slice(prefix.length)
          : String(item.id);
      if (!recordId) continue;
      if (item.store === 'cfg' && /^mapa_financeiro_/.test(recordId)) {
        _localWriteQueue.delete(item.table + '/' + recordId);
        await _dbDel('sync_queue', item.id).catch(() => {});
        continue;
      }
      const restored = {
        store: item.store, table: item.table,
        id: recordId, recordId, data: item.data
      };
      _localWriteQueue.set(item.table + '/' + recordId, restored);
      if (!item.recordId || String(item.id) !== prefix + recordId) {
        await _persistQueueItem(restored).catch(error =>
          console.warn('[SGE-SYNC] Não foi possível actualizar o formato da fila pendente:', error)
        );
      }
    }

    let backfillDone = false;
    try { backfillDone = localStorage.getItem(_syncQueueBackfillKey()) === '1'; } catch(_) {}
    if (!backfillDone && !options.skipBackfill) {
      for (const store of Object.keys(_STORE_TO_TABLE)) {
        const rows = await _dbAll(store).catch(() => []);
        for (const obj of rows || []) {
          if (!obj || !obj._syncPending || !_canSyncStore(store, obj)) continue;
          const id = _storeRecordId(store, obj);
          if (!id) continue;
          const table = _STORE_TO_TABLE[store];
          const key = table + '/' + id;
          const item = { store, table, id: String(id), data: obj };
          _localWriteQueue.set(key, item);
          await _persistQueueItem(item);
        }
      }
      try { localStorage.setItem(_syncQueueBackfillKey(), '1'); } catch(_) {}
    }
    return _localWriteQueue.size;
  }

  function _ensurePendingQueueLoaded() {
    if (!_pendingQueueReady) {
      // Só fazer o backfill legado se ainda não tiver sido concluído neste
      // dispositivo; nas sessões seguintes lê apenas a fila persistida.
      let backfillDone = false;
      try { backfillDone = localStorage.getItem(_syncQueueBackfillKey()) === '1'; } catch (_) {}
      _pendingQueueReady = _loadPersistedWriteQueue({ skipBackfill: backfillDone }).catch(error => {
        _pendingQueueReady = null;
        throw error;
      });
    }
    return _pendingQueueReady;
  }

  function _canSyncStore(store, obj) {
    if (window.__SGE_ACCESS_REVOKED === true) return false;
    if (!_STORE_TO_TABLE[store]) return false;
    // Pagamentos do Mapa Financeiro pertencem exclusivamente ao IndexedDB.
    const recordId = obj ? _storeRecordId(store, obj) : null;
    if (store === 'cfg' && /^mapa_financeiro_/.test(String(recordId || ''))) return false;
    // A tabela users só permite escrita a administradores; admitir apenas
    // a criação inicial do primeiro Administrador antes do primeiro login.
    if (store === 'users' && !_isAdmin()) {
      const bootstrapAdmin = !_currentUser() && obj && obj.role === 'admin' && obj.status === 'approved';
      if (!bootstrapAdmin) return false;
    }
    return true;
  }

  function _queueLocalRecord(store, obj) {
    if (!_canSyncStore(store, obj)) return Promise.resolve();
    const id = _storeRecordId(store, obj);
    if (!id) return Promise.resolve();
    const table = _STORE_TO_TABLE[store];
    const item = { store, table, id: String(id), data: obj };
    _localWriteQueue.set(table + '/' + id, item);
    return _persistQueueItem(item).catch(error => {
      console.error('[SGE-SYNC] Não foi possível persistir a fila local:', error);
      try { localStorage.removeItem(_syncQueueBackfillKey()); } catch(_) {}
    });
  }

  const _customConfigStorageKey = (table, id) => window._sgeProjectStorageKey('sge_sync_pending') + '_' + table + '_' + id;

  function registarConfigPendente(table, id, data) {
    if (!_isAdmin() || !table || !id || !data) return false;
    const key = _customConfigStorageKey(table, id);
    try { localStorage.setItem(key, JSON.stringify(data)); }
    catch (error) { console.error('[SGE-SYNC] Não foi possível persistir configuração pendente:', error); return false; }
    const item = { store: '__custom_config__', table, id: String(id), data: { ...data } };
    _localWriteQueue.set(table + '/' + id, item);
    _persistQueueItem(item).catch(error => console.warn('[SGE-SYNC] Fila de configuração não persistida:', error));
    return true;
  }

  async function _clearLocalPending(item) {
    if (item && item.store === '__custom_config__') {
      try {
        const key = _customConfigStorageKey(item.table, item.id);
        const raw = localStorage.getItem(key);
        if (raw && JSON.stringify(JSON.parse(raw)) === JSON.stringify(item.data)) localStorage.removeItem(key);
      } catch(e) {}
      await _dbDel('sync_queue', item.table + '/' + item.id).catch(() => {});
      return true;
    }
    if (!item || !item.data || !item.data._syncPending) return false;

    const queueKey = item.table + '/' + item.id;
    const current = await _dbGet(item.store, item.id).catch(() => null);
    if (!current) {
      console.warn('[SGE-SYNC] Confirmação local adiada: registo não encontrado em ' + item.store + '/' + item.id + '. A fila foi preservada.');
      _localWriteQueue.set(queueKey, item);
      return false;
    }

    if (current._updatedAt !== item.data._updatedAt) {
      if (current._syncPending) {
        const latest = { ...item, data: current };
        _localWriteQueue.set(queueKey, latest);
        await _persistQueueItem(latest);
      } else {
        _localWriteQueue.delete(queueKey);
        await _dbDel('sync_queue', queueKey);
      }
      console.warn('[SGE-SYNC] Confirmação local não aplicada: a versão local mudou durante o envio de ' + queueKey + '.');
      return false;
    }

    const clean = _syncCleanRecord(current);
    await _dbPut(item.store, clean);
    const confirmed = await _dbGet(item.store, item.id);
    if (!confirmed || confirmed._syncPending) {
      throw new Error('O Supabase confirmou ' + queueKey + ', mas não foi possível limpar a pendência local.');
    }

    await _dbDel('sync_queue', queueKey);
    const remaining = await _dbGet('sync_queue', queueKey);
    if (remaining) {
      throw new Error('O Supabase confirmou ' + queueKey + ', mas a entrada persistente da fila não foi removida.');
    }
    _localWriteQueue.delete(queueKey);
    return true;
  }

  async function sincronizarNotasIncremental(options = {}) {
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (!(await _ensureResetGeneration())) return { ok: false, recebidos: 0, falhas: 1, blocked: true };
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    const fb = _SB();
    const client = fb && fb.db && fb.db._supabaseClient;
    if (!client || typeof client.from !== 'function' || !_isOnline()) {
      return { ok: false, recebidos: 0, skipped: true, reason: 'offline-or-unavailable' };
    }
    await _syncRefreshOfficialSchoolYear();
    const cursorKey = _syncChangeCursorKey();
    const cursorRaw = localStorage.getItem(cursorKey);
    if (cursorRaw === null) return sincronizacaoInicial({ ...options, manual: true });
    const result = await _applySyncChangeLog(
      client,
      Math.max(0, Number(cursorRaw) || 0),
      window.S && window.S.ano ? String(window.S.ano) : ''
    );
    return result.hasMore
      ? { ...result, ok: false, partial: true, reason: 'change-log-backlog', incremental: true }
      : { ...result, ok: true, incremental: true };
  }

  async function _sendLocalRecords(items, options) {
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: [{ error: new Error('Geração de segurança não validada.') }] };
    const fb = _SB();
    if (!fb || !_isOnline()) throw new Error('Supabase indisponível ou sem ligação.');
    const grouped = new Map();
    let enviados = 0;
    const falhas = [];
    const client = fb.db && fb.db._supabaseClient;
    const timestamp = value => typeof value === 'number' ? value : (Date.parse(value || '') || Number(value) || 0);

    for (const item of items) {
      if (item.store === '__custom_config__' ? !_isAdmin() : !_canSyncStore(item.store, item.data)) continue;
      const key = item.table + '/' + item.id;
      if (!grouped.has(item.table)) grouped.set(item.table, new Map());
      grouped.get(item.table).set(key, item);
    }

    const tabelas = [...grouped.keys()].sort((a,b) => {
      const ordem = ['notas','alunos','users','cfg','historico','config'];
      return (ordem.indexOf(a) < 0 ? 99 : ordem.indexOf(a)) - (ordem.indexOf(b) < 0 ? 99 : ordem.indexOf(b));
    });

    // Validar no servidor antes das leituras de reconciliação de qualquer
    // lote que não seja de notas. Se estiver bloqueado, a fila local mantém-se
    // intacta e não se fazem GETs remotos desnecessários.
    const dataWriteTables = tabelas.filter(table => table !== 'notas' && table !== 'historico');
    const auditWriteTables = tabelas.filter(table => table === 'historico');
    const blockedTables = new Set();
    const checkWritePermission = async (operation, tables) => {
      if (!tables.length) return;
      const pendingCount = tables.reduce((total, table) => total + grouped.get(table).size, 0);
      let permissionError = null;
      if (!client || typeof client.rpc !== 'function') {
        permissionError = new Error('Verificação de permissões de sincronização indisponível.');
      } else {
        try {
          const result = await client.rpc('sge_check_log_operation', { p_operation: operation });
          permissionError = result && result.error;
        } catch (error) {
          permissionError = error;
        }
      }
      if (permissionError) {
        tables.forEach(table => blockedTables.add(table));
        falhas.push({ table: operation, count: pendingCount, error: permissionError });
      }
    };
    await checkWritePermission('manual_notes_sync', tabelas.includes('notas') ? ['notas'] : []);
    await checkWritePermission('data_sync_write', dataWriteTables);
    await checkWritePermission('audit_log_write', auditWriteTables);

    for (const table of tabelas) {
      if (blockedTables.has(table)) continue;
      const batchItems = [...grouped.get(table).values()];
      for (let offset = 0; offset < batchItems.length; offset += 200) {
        const prioridadeNotas = !!(options && options.priorityNotes && table === 'notas');
        if (!prioridadeNotas && (_isSyncPaused() || _isQuotaBlocked())) {
          falhas.push({ table, count: batchItems.length - offset, error: new Error(_isSyncPaused() ? 'Sincronização pausada pelo utilizador.' : 'Limite de quota atingido.') });
          break;
        }
        const lote = batchItems.slice(offset, offset + 200);
        if (table === 'notas') {
          const validItems = [];
          for (const item of lote) {
            let noteData = item.data;
            if (noteData && noteData._syncLegacyNeedsReconcile) {
              try {
                const { data: remoteRows, error: remoteError } = await client.from('notas')
                  .select('id,data').eq('id', String(item.id)).limit(1);
                if (remoteError) throw remoteError;
                const remoteRow = Array.isArray(remoteRows) ? remoteRows[0] : null;
                if (remoteRow && (!remoteRow.data || typeof remoteRow.data !== 'object' || Array.isArray(remoteRow.data))) {
                  throw new Error('O registo remoto da nota antiga tem dados inválidos; os dados locais foram preservados.');
                }
                if (remoteRow && remoteRow.data &&
                    (String(remoteRow.data.alunoId || '') !== String(noteData.alunoId || '') ||
                     String(remoteRow.data.disciplina || '') !== String(noteData.disciplina || '') ||
                     String(remoteRow.data.anoLectivo || '') !== String(noteData.anoLectivo || ''))) {
                  throw new Error('A identidade da nota antiga não corresponde à nota do servidor; os dados locais foram preservados.');
                }
                const latestLocal = await _dbGet('notas', item.id).catch(() => null);
                if (latestLocal && latestLocal._syncPending) noteData = latestLocal;
                const expected = {};
                const remoteConflicts = {};
                const changedFields = [];
                const legacyEdited = new Set(Array.isArray(noteData._syncLegacyEditedFields) ? noteData._syncLegacyEditedFields : []);
                const legacyPrevious = noteData._syncLegacyPreviousFields && typeof noteData._syncLegacyPreviousFields === 'object'
                  ? noteData._syncLegacyPreviousFields : {};
                if (remoteRow) {
                  // Só é seguro atribuir uma diferença à edição local quando a
                  // versão remota ainda coincide com o valor local anterior guardado.
                  _NOTE_SYNC_FIELDS.forEach(field => {
                    const localValue = noteData[field] === undefined ? null : noteData[field];
                    const remoteValue = remoteRow.data[field] === undefined ? null : remoteRow.data[field];
                    const previousValue = legacyPrevious[field] === undefined ? null : legacyPrevious[field];
                    expected[field] = remoteValue;
                    if (Object.is(localValue, remoteValue)) return;
                    if (legacyEdited.has(field) && Object.is(previousValue, remoteValue)) {
                      changedFields.push(field);
                    } else {
                      remoteConflicts[field] = remoteValue;
                    }
                  });
                } else {
                  // Sem linha remota, a criação é segura: não substitui dados existentes.
                  _NOTE_SYNC_FIELDS.forEach(field => {
                    if (noteData[field] !== undefined && noteData[field] !== null) changedFields.push(field);
                  });
                }
                noteData = {
                  ...noteData,
                  _syncChangedFields: changedFields,
                  _syncExpectedFields: expected,
                  _syncRemoteConflicts: remoteConflicts,
                  _syncLegacyUnresolved: Object.keys(remoteConflicts).length > 0,
                  _syncLegacyNeedsReconcile: false,
                  _syncLegacyEditedFields: [],
                  _syncLegacyPreviousFields: {},
                  _syncCreatePending: !remoteRow,
                  _syncMutationId: noteData._syncMutationId || _newNoteMutationId(),
                  _updatedAt: Date.now()
                };
                await _dbPut('notas', noteData);
                const reconciledItem = { ...item, data: noteData };
                _localWriteQueue.set('notas/' + item.id, reconciledItem);
                await _persistQueueItem(reconciledItem);
              } catch (reconcileError) {
                falhas.push({ table, count: 1, error: reconcileError });
                continue;
              }
            }
            if (!Array.isArray(noteData && noteData._syncChangedFields)) {
              falhas.push({
                table,
                count: 1,
                error: new Error('A nota pendente não tem mapa de campos válido; foi preservada para reconciliação.')
              });
              continue;
            }
            const fields = {};
            noteData._syncChangedFields.forEach(field => {
              if (_NOTE_SYNC_FIELDS.includes(field)) fields[field] = noteData[field] === undefined ? null : noteData[field];
            });
            if (!Object.keys(fields).length && !noteData._syncCreatePending) {
              if (noteData._syncLegacyUnresolved ||
                  (noteData._syncRemoteConflicts && Object.keys(noteData._syncRemoteConflicts).length)) {
                falhas.push({
                  table,
                  count: 1,
                  error: new Error('A nota antiga tem diferenças locais e remotas sem origem identificável. Os dois valores foram preservados; é necessária uma edição local explícita para resolver cada campo.')
                });
                continue;
              }
              await _clearLocalPending({ ...item, data: noteData });
              continue;
            }
            validItems.push({
              item: { ...item, data: noteData },
              payload: {
                id: String(item.id),
                alunoId: String(noteData.alunoId || ''),
                disciplina: String(noteData.disciplina || ''),
                anoLectivo: String(noteData.anoLectivo || ''),
                createOnly: !!noteData._syncCreatePending,
                fields,
                expected: Object.fromEntries(
                  Object.keys(fields).filter(field =>
                    noteData._syncExpectedFields &&
                    Object.prototype.hasOwnProperty.call(noteData._syncExpectedFields, field)
                  ).map(field => [field, noteData._syncExpectedFields[field] === undefined ? null : noteData._syncExpectedFields[field]])
                ),
                mutationId: String(noteData._syncMutationId || ''),
                updatedByName: String(noteData._updatedByName || (_currentUser() && (_currentUser().nome || _currentUser().email)) || '')
              }
            });
          }
          if (!validItems.length) continue;
          try {
            if (!client || typeof client.rpc !== 'function') throw new Error('RPC segura de sincronização de notas indisponível.');
            const { data, error } = await client.rpc('sge_sync_note_fields', {
              p_notes: validItems.map(entry => entry.payload)
            });
            if (error) throw error;
            if (!Array.isArray(data)) throw new Error('O servidor devolveu uma confirmação inválida para as notas.');
            const byId = new Map(data.map(result => [String(result && result.id || ''), result]));
            for (const entry of validItems) {
              const result = byId.get(String(entry.item.id));
              if (!result || !['updated','inserted'].includes(result.status) || !result.data || typeof result.data !== 'object') {
                if (result && result.status === 'conflict' && result.data && typeof result.data === 'object') {
                  const currentConflict = await _dbGet('notas', entry.item.id).catch(() => null);
                  if (currentConflict && currentConflict._syncPending && Array.isArray(currentConflict._syncChangedFields)) {
                    const mergedConflict = _mergeRemoteNotePreservingPending(currentConflict, result.data, entry.item.id);
                    await _dbPut('notas', mergedConflict);
                    const conflictItem = { store: 'notas', table: 'notas', id: String(entry.item.id), data: mergedConflict };
                    _localWriteQueue.set('notas/' + entry.item.id, conflictItem);
                    await _persistQueueItem(conflictItem);
                  }
                }
                falhas.push({
                  table,
                  count: 1,
                  error: new Error((result && result.error) || 'O servidor não confirmou a gravação da nota ' + entry.item.id + '.')
                });
                continue;
              }
              enviados++;
              const current = await _dbGet('notas', entry.item.id).catch(() => null);
              const sentFields = Object.keys(entry.payload.fields);
              if (!sentFields.length && result.status === 'inserted' && current && current._syncPending) {
                const sentSnapshot = entry.item.data;
                const sameIdentity = String(current.alunoId || '') === String(sentSnapshot.alunoId || '') &&
                  String(current.disciplina || '') === String(sentSnapshot.disciplina || '') &&
                  String(current.anoLectivo || '') === String(sentSnapshot.anoLectivo || '');
                const unchangedSinceInsert = sameIdentity &&
                  _syncRecordsEqual(current, sentSnapshot);
                if (unchangedSinceInsert) {
                  const acknowledged = typeof window.dbPutIfMutationMatches === 'function'
                    ? await window.dbPutIfMutationMatches(
                      'notas', entry.item.id, sentSnapshot._syncMutationId, sentSnapshot._updatedAt,
                      { ...result.data, id: String(entry.item.id) }
                    ) : false;
                  if (acknowledged) {
                    _localWriteQueue.delete('notas/' + entry.item.id);
                    await _dbDel('sync_queue', 'notas/' + entry.item.id).catch(() => {});
                  } else {
                    const latest = await _dbGet('notas', entry.item.id).catch(() => null);
                    if (latest && latest._syncPending) {
                      const latestItem = { store: 'notas', table: 'notas', id: String(entry.item.id), data: latest };
                      _localWriteQueue.set('notas/' + entry.item.id, latestItem);
                      await _persistQueueItem(latestItem);
                    }
                    falhas.push({
                      table,
                      count: 1,
                      error: new Error('A nota mudou durante a confirmação da criação; a versão local foi preservada para nova sincronização.')
                    });
                  }
                } else if (sameIdentity) {
                  // A nota foi editada enquanto o INSERT estava em curso.
                  // Usar a resposta do servidor como baseline, mas manter localmente
                  // todos os valores mais recentes que ainda não foram inseridos.
                  const changedAfterInsert = _NOTE_SYNC_FIELDS.filter(field =>
                    !Object.is(
                      current[field] === undefined ? null : current[field],
                      result.data[field] === undefined ? null : result.data[field]
                    )
                  );
                  const latestData = {
                    ...result.data,
                    ...current,
                    id: String(entry.item.id),
                    _syncPending: true,
                    _syncCreatePending: false,
                    _syncChangedFields: changedAfterInsert,
                    _syncExpectedFields: Object.fromEntries(changedAfterInsert.map(field => [
                      field, result.data[field] === undefined ? null : result.data[field]
                    ])),
                    _syncMutationId: _newNoteMutationId(),
                    _updatedAt: Date.now()
                  };
                  // Mesmo quando não há novas classificações, preservar todos os
                  // campos locais alterados durante o INSERT. Só os campos de
                  // classificação entram novamente na fila de sincronização.
                  const acknowledgedData = changedAfterInsert.length
                    ? latestData
                    : {
                      ..._syncCleanRecord(result.data),
                      ..._syncCleanRecord(current),
                      id: String(entry.item.id)
                    };
                  const acknowledged = typeof window.dbPutIfMutationMatches === 'function'
                    ? await window.dbPutIfMutationMatches(
                      'notas', entry.item.id, current._syncMutationId, current._updatedAt,
                      acknowledgedData
                    ) : false;
                  if (acknowledged && changedAfterInsert.length) {
                    const latestItem = { store: 'notas', table: 'notas', id: String(entry.item.id), data: latestData };
                    _localWriteQueue.set('notas/' + entry.item.id, latestItem);
                    await _persistQueueItem(latestItem);
                  } else if (acknowledged) {
                    _localWriteQueue.delete('notas/' + entry.item.id);
                    await _dbDel('sync_queue', 'notas/' + entry.item.id).catch(() => {});
                  } else {
                    const newest = await _dbGet('notas', entry.item.id).catch(() => null);
                    if (newest && newest._syncPending) {
                      const latestItem = { store: 'notas', table: 'notas', id: String(entry.item.id), data: newest };
                      _localWriteQueue.set('notas/' + entry.item.id, latestItem);
                      await _persistQueueItem(latestItem);
                    }
                    falhas.push({
                      table,
                      count: 1,
                      error: new Error('A nota recebeu outra alteração durante a confirmação; a versão local foi preservada para nova sincronização.')
                    });
                  }
                } else {
                  // A identidade local mudou durante o INSERT: não substituir nem limpar.
                  const latestItem = { store: 'notas', table: 'notas', id: String(entry.item.id), data: current };
                  _localWriteQueue.set('notas/' + entry.item.id, latestItem);
                  await _persistQueueItem(latestItem);
                  falhas.push({
                    table,
                    count: 1,
                    error: new Error('A identidade da nota mudou durante a criação no servidor; os dados locais foram preservados.')
                  });
                }
                continue;
              }
              const remoteConflicts = current && current._syncRemoteConflicts && typeof current._syncRemoteConflicts === 'object'
                ? current._syncRemoteConflicts : {};
              const confirmedFields = current ? sentFields.filter(field =>
                Object.is(current[field] === undefined ? null : current[field],
                  entry.payload.fields[field] === undefined ? null : entry.payload.fields[field]) &&
                (!Object.prototype.hasOwnProperty.call(remoteConflicts, field) ||
                 Object.is(remoteConflicts[field] === undefined ? null : remoteConflicts[field],
                   entry.payload.fields[field] === undefined ? null : entry.payload.fields[field]))
              ) : [];
              if (current && confirmedFields.length) {
                const remaining = (Array.isArray(current._syncChangedFields) ? current._syncChangedFields : [])
                  .filter(field => !confirmedFields.includes(field));
                const unresolvedRemote = { ...remoteConflicts };
                const clean = { ...result.data, id: String(entry.item.id) };
                [...new Set([...remaining, ...Object.keys(unresolvedRemote)])].forEach(field => {
                  clean[field] = current[field] === undefined ? null : current[field];
                });
                const hasUnresolvedConflicts = Object.keys(unresolvedRemote).length > 0;
                if (remaining.length || hasUnresolvedConflicts) {
                  clean._syncPending = true;
                  clean._syncChangedFields = remaining;
                  clean._syncExpectedFields = Object.fromEntries(remaining
                    .filter(field => current._syncExpectedFields &&
                      Object.prototype.hasOwnProperty.call(current._syncExpectedFields, field))
                    .map(field => [field, current._syncExpectedFields[field] === undefined ? null : current._syncExpectedFields[field]]));
                  clean._syncMutationId = current._syncMutationId || entry.item.data._syncMutationId;
                  if (hasUnresolvedConflicts) clean._syncRemoteConflicts = unresolvedRemote;
                  else delete clean._syncRemoteConflicts;
                  clean._syncLegacyUnresolved = hasUnresolvedConflicts;
                  clean._updatedAt = current._updatedAt;
                  if (current._sgeImportedNote) clean._sgeImportedNote = true;
                } else {
                  delete clean._syncPending;
                  delete clean._syncChangedFields;
                  delete clean._syncExpectedFields;
                  delete clean._syncMutationId;
                  delete clean._syncRemoteConflicts;
                  delete clean._syncLegacyUnresolved;
                  delete clean._sgeImportedNote;
                }
                await _dbPut('notas', clean);
                if (remaining.length || hasUnresolvedConflicts) {
                  const latest = { store: 'notas', table: 'notas', id: String(entry.item.id), data: clean };
                  _localWriteQueue.set('notas/' + entry.item.id, latest);
                  await _persistQueueItem(latest);
                } else {
                  _localWriteQueue.delete('notas/' + entry.item.id);
                  await _dbDel('sync_queue', 'notas/' + entry.item.id).catch(() => {});
                }
              } else if (current && current._syncPending) {
                const latest = { store: 'notas', table: 'notas', id: String(entry.item.id), data: current };
                _localWriteQueue.set('notas/' + entry.item.id, latest);
                await _persistQueueItem(latest);
              }
            }
            if (validItems.length && typeof window._quotaAddOps === 'function') window._quotaAddOps(validItems.length);
          } catch (error) {
            falhas.push({ table, count: validItems.length, error });
            console.error('[SGE-SYNC] Falha na sincronização por campos das notas:', error.message || error);
          }
          continue;
        }
        try {
          const remotoPorId = new Map();
          if (table !== 'historico') {
            const ids = [...new Set(lote.map(item => String(item.id)))];
            if (client && typeof client.from === 'function') {
              const { data, error } = await client.from(table).select('id,data').in('id', ids);
              if (error) throw new Error('[sync batch read] ' + table + ': ' + error.message);
              for (const row of data || []) remotoPorId.set(String(row.id), {
                ...(row.data && typeof row.data === 'object' ? row.data : {}), id: String(row.id)
              });
            } else if (typeof fb.getDoc === 'function') {
              const remotos = await Promise.all(ids.map(async id => {
                const snap = await fb.getDoc(fb.doc(fb.collection(fb.db, table), id));
                return [id, snap && snap.exists && snap.exists() ? snap.data() : null];
              }));
              remotos.forEach(([id, remote]) => { if (remote) remotoPorId.set(id, remote); });
            }
          }

          const paraEnviar = [];
          const paraLimpar = [];
          for (const item of lote) {
            const remote = remotoPorId.get(String(item.id));
            if (remote && item.store !== '__custom_config__') {
              if (_syncRecordsEqual(item.data, remote)) {
                _localWriteQueue.delete(table + '/' + item.id);
                paraLimpar.push(item);
                continue;
              }
              const localTs = timestamp(item.data && (item.data._updatedAt || item.data.updatedAt || item.data.updated_at));
              const remoteTs = timestamp(remote._updatedAt || remote.updatedAt || remote.updated_at);
              if (remoteTs > localTs) {
                const restored = { ...remote, id: String(item.id) };
                if (item.store === 'cfg') restored.k = String(item.id);
                await _dbPut(item.store, restored);
                _localWriteQueue.delete(table + '/' + item.id);
                await _dbDel('sync_queue', table + '/' + item.id).catch(() => {});
                console.warn('[SGE-SYNC] Conflito resolvido: prevaleceu a versão mais recente do servidor em ' + table + '/' + item.id);
                continue;
              }
            }
            paraEnviar.push(item);
          }
          if (paraLimpar.length) await Promise.all(paraLimpar.map(_clearLocalPending));
          if (!paraEnviar.length) continue;

          if (typeof fb.writeBatch === 'function') {
            const batch = fb.writeBatch();
            paraEnviar.forEach(item => batch.set({ col: table, id: item.id, _isDocRef: true }, _syncCleanRecord(item.data)));
            await batch.commit();
          } else {
            for (const item of paraEnviar) {
              await fb.setDoc(fb.doc(fb.collection(fb.db, table), item.id), _syncCleanRecord(item.data));
            }
          }

          enviados += paraEnviar.length;
          if (typeof window._quotaAddOps === 'function') window._quotaAddOps(paraEnviar.length);
          const limparEnviados = [];
          for (const item of paraEnviar) {
            const key = table + '/' + item.id;
            limparEnviados.push(_clearLocalPending(item));
          }
          await Promise.all(limparEnviados);
        } catch (error) {
          falhas.push({ table, count: lote.length, error });
          console.error('[SGE-SYNC] Falha no lote ' + table + ':', error.message || error);
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    return { enviados, falhas };
  }

  function _agendarNovaTentativaNotasImportadas(delay) {
    if (!_automaticLogsEnabled()) {
      if (_priorityNotesRetryTimer) clearTimeout(_priorityNotesRetryTimer);
      _priorityNotesRetryTimer = null;
      return;
    }
    if (_priorityNotesRetryTimer) clearTimeout(_priorityNotesRetryTimer);
    _priorityNotesRetryTimer = setTimeout(() => {
      _priorityNotesRetryTimer = null;
      sincronizarNotasImportadas({ retry: true }).catch(error =>
        console.warn('[SGE-SYNC] Nova tentativa prioritária das notas importadas falhou:', error)
      );
    }, Math.max(1000, Number(delay) || 5000));
  }

  let _notesWriteFlush = null;

  async function flushNotasPendentes(options = {}) {
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (_priorityNotesFlush) await _priorityNotesFlush.catch(() => {});
    if (_notesWriteFlush) {
      const running = _notesWriteFlush;
      await running.catch(() => {});
      return Array.isArray(options.noteIds) ? flushNotasPendentes(options) : running;
    }
    if (_localWriteFlush) {
      await _localWriteFlush.catch(() => {});
      return flushNotasPendentes(options);
    }
    if (_fullSyncPromise) {
      await _fullSyncPromise.catch(() => {});
      return flushNotasPendentes(options);
    }
    if (_syncEmCurso || _miniPautaFlush || _priorityNotesFlush) {
      return { enviados: 0, falhas: [], pendentes: 0, busy: true };
    }
    _notesWriteFlush = (async () => {
      await _loadPersistedWriteQueue();
      const noteIds = Array.isArray(options.noteIds)
        ? new Set(options.noteIds.map(value => String(value || '').trim()).filter(Boolean))
        : null;
      const items = [..._localWriteQueue.values()].filter(item =>
        item && item.store === 'notas' && item.data && item.data._syncPending === true &&
        (!noteIds || noteIds.has(String(item.id)))
      );
      if (!items.length) return { enviados: 0, falhas: [], pendentes: 0 };
      if (!_currentUser() || !_SB() || !_isOnline()) {
        return { enviados: 0, falhas: [], pendentes: items.length, offline: !_isOnline() };
      }
      const result = await _sendLocalRecords(items, { priorityNotes: true });
      const pendentes = [..._localWriteQueue.values()].filter(item =>
        item && item.store === 'notas' && item.data && item.data._syncPending === true
      ).length;
      return { ...result, pendentes };
    })().finally(() => { _notesWriteFlush = null; });
    return _notesWriteFlush;
  }

  async function sincronizarNotasImportadas(options = {}) {
    if (!_automaticLogsEnabled()) {
      return { enviados: 0, falhas: [], pendentes: 0, skipped: true, reason: 'automatic-logs-disabled' };
    }
    if (_notesWriteFlush) await _notesWriteFlush.catch(() => {});
    if (_miniPautaFlush) {
      _agendarNovaTentativaNotasImportadas(1500);
      return { enviados: 0, falhas: [], pendentes: 0, skipped: true, reason: 'mini-pauta-sync-in-progress' };
    }
    if (_priorityNotesFlush) return _priorityNotesFlush;
    _priorityNotesFlush = (async () => {
      await _loadPersistedWriteQueue();
      const items = [..._localWriteQueue.values()].filter(item =>
        item && item.store === 'notas' && item.data && item.data._sgeImportedNote === true
      );
      if (!items.length) {
        _priorityNotesRetryDelay = 5000;
        if (_priorityNotesRetryTimer) clearTimeout(_priorityNotesRetryTimer);
        _priorityNotesRetryTimer = null;
        return { enviados: 0, falhas: [], pendentes: 0 };
      }
      if (!_currentUser()) {
        return { enviados: 0, falhas: [], pendentes: items.length, skipped: true, reason: 'no-session' };
      }
      if (!_SB() || !_isOnline()) {
        _agendarNovaTentativaNotasImportadas(_priorityNotesRetryDelay);
        _priorityNotesRetryDelay = Math.min(_priorityNotesRetryDelay * 2, 60000);
        return { enviados: 0, falhas: [{ table: 'notas', count: items.length, error: new Error('Sem ligação ou cliente Supabase disponível.') }], pendentes: items.length, offline: true };
      }
      let result;
      try {
        result = await _sendLocalRecords(items, { priorityNotes: true });
      } catch (error) {
        if (_isTransientGenerationError(error) ||
            /network|fetch|timeout|offline|unavailable|temporar|502|503|504|429|resource/i.test(String(error && error.message || error))) {
          _agendarNovaTentativaNotasImportadas(_priorityNotesRetryDelay);
          _priorityNotesRetryDelay = Math.min(_priorityNotesRetryDelay * 2, 60000);
        }
        throw error;
      }
      if (result.falhas.length) {
        const messages = result.falhas.map(item => String(item.error && item.error.message || '')).join(' ');
        const transient = /network|fetch|timeout|offline|unavailable|temporar|502|503|504|429|resource|geração de segurança|cliente supabase/i.test(messages);
        if (transient) {
          _agendarNovaTentativaNotasImportadas(_priorityNotesRetryDelay);
          _priorityNotesRetryDelay = Math.min(_priorityNotesRetryDelay * 2, 60000);
        } else {
          console.error('[SGE-SYNC] Notas importadas permanecem pendentes; erro não transitório requer verificação:', messages);
        }
      }
      const restantes = [..._localWriteQueue.values()].filter(item =>
        item && item.store === 'notas' && item.data && item.data._sgeImportedNote === true
      ).length;
      if (!result.falhas.length && restantes === 0) {
        _priorityNotesRetryDelay = 5000;
        if (_priorityNotesRetryTimer) clearTimeout(_priorityNotesRetryTimer);
        _priorityNotesRetryTimer = null;
      } else if (!result.falhas.length && restantes > 0) {
        // Uma edição concorrente pode ter substituído a versão enviada enquanto
        // o lote estava em trânsito; voltar a ler a fila e enviar a versão actual.
        _agendarNovaTentativaNotasImportadas(1000);
      }
      return { ...result, pendentes: restantes };
    })().finally(() => { _priorityNotesFlush = null; });
    return _priorityNotesFlush;
  }


  function _miniPautaNoteEquivalent(local, remote) {
    if (!local || !remote) return false;
    const left = _syncComparableValue(local);
    const right = _syncComparableValue(remote);
    ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'].forEach(key => {
      if (left[key] === undefined || left[key] === null) left[key] = null;
      if (right[key] === undefined || right[key] === null) right[key] = null;
    });
    try { return JSON.stringify(left) === JSON.stringify(right); }
    catch (_) { return false; }
  }

  async function _miniPautaClearIfUnchanged(snapshot) {
    if (!snapshot || !snapshot.id) return false;
    const id = String(snapshot.id);
    const key = 'notas/' + id;
    const current = await _dbGet('notas', id).catch(() => null);
    if (!current || !current._syncPending || current._updatedAt !== snapshot._updatedAt) return false;

    await _clearLocalPending({ store: 'notas', table: 'notas', id, data: current });
    const after = await _dbGet('notas', id).catch(() => null);
    if (!after) return false;
    if (after._syncPending) {
      const latest = { store: 'notas', table: 'notas', id, data: after };
      _localWriteQueue.set(key, latest);
      await _persistQueueItem(latest);
      return false;
    }

    _localWriteQueue.delete(key);
    await _dbDel('sync_queue', key).catch(() => {});
    return true;
  }

  async function flushNotasMiniPauta(options = {}) {
    if (_notesWriteFlush) await _notesWriteFlush.catch(() => {});
    if (_miniPautaFlush) {
      return { enviados: 0, ignorados: 0, falhas: [{ error: new Error('Já existe uma sincronização de Mini-Pauta em curso.') }], pendentes: 0, busy: true };
    }
    if (_localWriteFlush || _fullSyncPromise || _syncEmCurso || _priorityNotesFlush) {
      return {
        enviados: 0, ignorados: 0,
        falhas: [{ error: new Error('Já existe outra sincronização em curso. Aguarde e tente novamente.') }],
        pendentes: 0, busy: true
      };
    }

    _miniPautaFlush = (async () => {
      if (!(await _ensureResetGeneration())) {
        throw new Error('A geração de segurança não foi validada. As notas permanecem guardadas localmente.');
      }

      const fb = _SB();
      const client = fb && fb.db && fb.db._supabaseClient;
      if (!client || typeof client.rpc !== 'function' || !_isOnline()) {
        throw new Error('Supabase indisponível ou sem ligação à Internet.');
      }
      if (!_currentUser()) throw new Error('Não existe uma sessão autenticada.');

      const alunoIds = [...new Set((Array.isArray(options.alunoIds) ? options.alunoIds : [])
        .map(value => String(value || '').trim()).filter(Boolean))];
      const disciplina = String(options.disciplina || '').trim();
      const anoLectivo = String(options.anoLectivo || '').trim();
      const trimestre = Number(options.trimestre);
      if (!alunoIds.length || alunoIds.length > 1000 || !disciplina || !anoLectivo || ![1,2,3].includes(trimestre)) {
        throw new Error('O contexto da Mini-Pauta é inválido ou está incompleto.');
      }

      // A fila já é alimentada quando a nota é gravada localmente e é hidratada
      // uma vez no arranque. Não consultar toda a IndexedDB nem reler notas remotas.
      await _ensurePendingQueueLoaded();
      const alunoSet = new Set(alunoIds);
      const campos = ['mac' + trimestre, 'npt' + trimestre, 'mt' + trimestre];
      const pendentes = [..._localWriteQueue.values()]
        .filter(item => {
          const nota = item && item.store === 'notas' ? item.data : null;
          return nota && nota._syncPending === true && nota.id &&
            alunoSet.has(String(nota.alunoId || '')) &&
            String(nota.disciplina || '').trim() === disciplina &&
            String(nota.anoLectivo || '').trim() === anoLectivo;
        })
        .map(item => item.data);

      if (!pendentes.length) {
        return { enviados: 0, ignorados: 0, falhas: [], pendentes: 0 };
      }

      const itens = [];
      const falhas = [];
      let ignorados = 0;
      for (const nota of pendentes) {
        if (!Array.isArray(nota._syncChangedFields)) {
          falhas.push({
            id: String(nota.id),
            error: new Error('Esta nota tem alterações pendentes antigas sem identificação dos campos. Volte a guardar as classificações antes de sincronizar.')
          });
          continue;
        }
        const fields = {};
        campos.forEach(campo => {
          if (nota._syncChangedFields.includes(campo)) {
            fields[campo] = nota[campo] === undefined ? null : nota[campo];
          }
        });
        if (!Object.keys(fields).length) {
          ignorados++;
          continue;
        }
        itens.push({
          id: String(nota.id),
          alunoId: String(nota.alunoId),
          disciplina,
          anoLectivo,
          trimestre,
          createOnly: nota._syncCreatePending === true,
          expected: Object.fromEntries(
            Object.keys(fields).filter(campo =>
              nota._syncExpectedFields &&
              Object.prototype.hasOwnProperty.call(nota._syncExpectedFields, campo)
            ).map(campo => [campo, nota._syncExpectedFields[campo] === undefined ? null : nota._syncExpectedFields[campo]])
          ),
          fields,
          mutationId: String(nota._syncMutationId || ''),
          lockVersion: Number(nota._mpEditLockVersion || 0)
        });
      }

      let enviados = 0;
      let limpos = 0;
      for (let offset = 0; offset < itens.length; offset += 100) {
        const lote = itens.slice(offset, offset + 100);
        let resultados;
        try {
          const { data, error } = await client.rpc('sge_sync_minipauta_notes', { p_notes: lote });
          if (error) throw error;
          if (!Array.isArray(data)) throw new Error('O servidor devolveu uma confirmação inválida para a Mini-Pauta.');
          resultados = data;
        } catch (error) {
          lote.forEach(item => falhas.push({ id: item.id, error }));
          continue;
        }

        const porId = new Map(resultados.map(item => [String(item && item.id || ''), item]));
        for (const item of lote) {
          const resultado = porId.get(item.id);
          if (!resultado || !['updated','inserted'].includes(resultado.status) ||
              !resultado.data || typeof resultado.data !== 'object') {
            if (resultado && resultado.status === 'conflict' && resultado.data && typeof resultado.data === 'object') {
              const currentConflict = await _dbGet('notas', item.id).catch(() => null);
              if (currentConflict && currentConflict._syncPending && Array.isArray(currentConflict._syncChangedFields)) {
                const mergedConflict = _mergeRemoteNotePreservingPending(currentConflict, resultado.data, item.id);
                await _dbPut('notas', mergedConflict);
                const conflictItem = { store: 'notas', table: 'notas', id: String(item.id), data: mergedConflict };
                _localWriteQueue.set('notas/' + item.id, conflictItem);
                await _persistQueueItem(conflictItem);
              }
            }
            falhas.push({
              id: item.id,
              error: new Error((resultado && resultado.error) || 'O servidor não confirmou a gravação desta nota.')
            });
            continue;
          }

          enviados++;
          const atual = await _dbGet('notas', item.id).catch(() => null);
          const enviadosFields = Object.keys(item.fields || {});
          const conflitosRemotos = atual && atual._syncRemoteConflicts && typeof atual._syncRemoteConflicts === 'object'
            ? atual._syncRemoteConflicts : {};
          const camposConfirmados = atual ? enviadosFields.filter(campo =>
            Object.is(
              atual[campo] === undefined ? null : atual[campo],
              item.fields[campo] === undefined ? null : item.fields[campo]
            ) &&
            (!Object.prototype.hasOwnProperty.call(conflitosRemotos, campo) ||
             Object.is(conflitosRemotos[campo] === undefined ? null : conflitosRemotos[campo],
               item.fields[campo] === undefined ? null : item.fields[campo]))
          ) : [];
          if (atual && camposConfirmados.length) {
            const restantes = (Array.isArray(atual._syncChangedFields) ? atual._syncChangedFields : [])
              .filter(campo => !camposConfirmados.includes(campo));
            const notaServidor = { ...resultado.data, id: item.id };
            restantes.forEach(campo => {
              notaServidor[campo] = atual[campo] === undefined ? null : atual[campo];
            });
            if (restantes.length) {
              notaServidor._syncPending = true;
              notaServidor._syncChangedFields = restantes;
              notaServidor._syncExpectedFields = Object.fromEntries(restantes
                .filter(campo => atual._syncExpectedFields &&
                  Object.prototype.hasOwnProperty.call(atual._syncExpectedFields, campo))
                .map(campo => [campo, atual._syncExpectedFields[campo] === undefined ? null : atual._syncExpectedFields[campo]]));
              notaServidor._syncMutationId = atual._syncMutationId || item.mutationId;
              const conflitosRestantes = Object.fromEntries(restantes
                .filter(campo => Object.prototype.hasOwnProperty.call(conflitosRemotos, campo))
                .map(campo => [campo, conflitosRemotos[campo]]));
              if (Object.keys(conflitosRestantes).length) notaServidor._syncRemoteConflicts = conflitosRestantes;
              else delete notaServidor._syncRemoteConflicts;
              notaServidor._updatedAt = atual._updatedAt;
              notaServidor._updatedBy = atual._updatedBy;
              notaServidor._updatedByName = atual._updatedByName;
              notaServidor._updatedByRole = atual._updatedByRole;
              if (atual._sgeImportedNote) notaServidor._sgeImportedNote = true;
            } else {
              delete notaServidor._syncPending;
              delete notaServidor._syncChangedFields;
              delete notaServidor._syncExpectedFields;
              delete notaServidor._syncMutationId;
              delete notaServidor._syncRemoteConflicts;
              delete notaServidor._sgeImportedNote;
              limpos++;
            }
            await _dbPut('notas', notaServidor);
            const key = 'notas/' + item.id;
            if (restantes.length) {
              const fila = { store: 'notas', table: 'notas', id: item.id, data: notaServidor };
              _localWriteQueue.set(key, fila);
              await _persistQueueItem(fila);
            } else {
              _localWriteQueue.delete(key);
              await _dbDel('sync_queue', key).catch(() => {});
            }
          } else if (atual && atual._syncPending) {
            const fila = { store: 'notas', table: 'notas', id: item.id, data: atual };
            _localWriteQueue.set('notas/' + item.id, fila);
            await _persistQueueItem(fila);
          }
        }
      }

      if (enviados || limpos) {
        if (window.DataManager && typeof window.DataManager.invalidar === 'function') {
          window.DataManager.invalidar('notas');
        }
        if (enviados && typeof window._quotaAddOps === 'function') window._quotaAddOps(enviados);
      }

      return {
        enviados,
        ignorados,
        falhas,
        pendentes: Math.max(0, pendentes.length - limpos)
      };
    })().finally(() => { _miniPautaFlush = null; });

    return _miniPautaFlush;
  }

  async function _flushLocalWriteQueue(silent) {
    if (_notesWriteFlush) await _notesWriteFlush.catch(() => {});
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: [{ error: new Error('Geração de segurança não validada.') }] };
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (_localWriteFlush) return _localWriteFlush;
    if (_fullSyncPromise || _syncEmCurso) {
      clearTimeout(_localWriteTimer);
      _localWriteTimer = setTimeout(() => {
        if (_automaticLogsEnabled() && _getAutoSyncIntervalMs() > 0) _flushLocalWriteQueue(true);
      }, 1800);
      return { enviados: 0, falhas: [] };
    }
    await _loadPersistedWriteQueue();
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (!_SB() || !_isOnline() || !_currentUser() || _isSyncPaused() || _isQuotaBlocked() || _localWriteQueue.size === 0) return { enviados: 0, falhas: [] };
    _localWriteFlush = (async () => {
      const items = [..._localWriteQueue.values()];
      const result = await _sendLocalRecords(items).catch(error => ({
        enviados: 0,
        falhas: [{ error }]
      }));
      if (result.falhas.length) {
        const transitiva = result.falhas.some(item =>
          _isTransientGenerationError(item.error) ||
          /fetch|network|timeout|offline|unavailable|temporar|502|503|504|429|resource/i.test((item.error && item.error.message) || '')
        );
        console.warn('[SGE-SYNC] Algumas alterações continuam pendentes.' + (transitiva ? ' Nova tentativa em 20 segundos.' : ' Verificar permissões/dados antes de tentar novamente.'));
        if (transitiva && _automaticLogsEnabled() && _getAutoSyncIntervalMs() > 0) {
          clearTimeout(_localWriteTimer);
          _localWriteTimer = setTimeout(() => {
            if (_automaticLogsEnabled() && _getAutoSyncIntervalMs() > 0) _flushLocalWriteQueue(true);
          }, _getAutoSyncIntervalMs());
        }
      }
      if (result.enviados && !silent) _toast('☁️ ' + result.enviados + ' alteração(ões) guardada(s) no Supabase.', 'success', 3500);
      return result;
    })().finally(() => { _localWriteFlush = null; });
    return _localWriteFlush;
  }

  const _NOTE_SYNC_FIELDS = ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'];
  function _mergeRemoteNotePreservingPending(local, remote, id) {
    if (!local || !local._syncPending) return { ...remote, id: String(id) };
    if (!Array.isArray(local._syncChangedFields)) return local;
    const pendingFields = new Set(local._syncChangedFields);
    const remoteConflicts = local._syncRemoteConflicts && typeof local._syncRemoteConflicts === 'object'
      ? { ...local._syncRemoteConflicts } : {};
    const merged = { ...local, ...remote, id: String(id) };
    pendingFields.forEach(field => {
      const localValue = local[field] === undefined ? null : local[field];
      const remoteValue = remote[field] === undefined ? null : remote[field];
      if (!Object.is(localValue, remoteValue)) remoteConflicts[field] = remoteValue;
      merged[field] = localValue;
    });
    ['_syncPending','_syncChangedFields','_syncExpectedFields','_syncMutationId','_sgeImportedNote']
      .forEach(key => {
        if (Object.prototype.hasOwnProperty.call(local, key)) merged[key] = local[key];
        else delete merged[key];
      });
    if (Object.keys(remoteConflicts).length) merged._syncRemoteConflicts = remoteConflicts;
    else delete merged._syncRemoteConflicts;
    return merged;
  }

  let _noteMutationCounter = 0;
  function _newNoteMutationId() {
    _noteMutationCounter = (_noteMutationCounter + 1) % 1000000000;
    return String(Date.now()) + '-' + String(_noteMutationCounter) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function _prepareLocalWrite(store, obj, previous) {
    if ((window.__SGE_SUPPRESS_AUTO_SYNC && store !== 'notas') || !obj || typeof obj !== 'object' || !_canSyncStore(store, obj)) return obj;
    const id = _storeRecordId(store, obj);
    if (!id) return obj;
    const prepared = { ...obj, _syncPending: true, _updatedAt: Date.now() };
    if (store === 'notas') {
      if (!previous) prepared._syncCreatePending = true;
      if (previous && previous._syncPending && !Array.isArray(previous._syncChangedFields)) {
        // Registar apenas os campos alterados nesta gravação explícita. A versão
        // anterior local permite provar a intenção apenas se o servidor ainda
        // tiver exactamente esse valor; os restantes campos serão reconciliados
        // como iguais ou conflitos, sem sobrescrita automática.
        const editedFields = [];
        const previousFields = {};
        _NOTE_SYNC_FIELDS.forEach(field => {
          const before = previous[field] === undefined ? null : previous[field];
          const after = obj[field] === undefined ? null : obj[field];
          previousFields[field] = before;
          if (!Object.is(before, after)) editedFields.push(field);
        });
        prepared._syncChangedFields = [];
        prepared._syncExpectedFields = {};
        prepared._syncLegacyEditedFields = editedFields;
        prepared._syncLegacyPreviousFields = previousFields;
        prepared._syncLegacyUnresolved = true;
        prepared._syncLegacyNeedsReconcile = true;
        prepared._syncCreatePending = false;
        prepared._syncMutationId = _newNoteMutationId();
        return prepared;
      }
      const previousChanged = Array.isArray(previous && previous._syncChangedFields) ? previous._syncChangedFields : [];
      const expected = previous && previous._syncExpectedFields && typeof previous._syncExpectedFields === 'object'
        ? { ...previous._syncExpectedFields } : {};
      const remoteConflicts = previous && previous._syncRemoteConflicts && typeof previous._syncRemoteConflicts === 'object'
        ? { ...previous._syncRemoteConflicts } : {};
      const changed = new Set([
        ...(Array.isArray(obj._syncChangedFields) ? obj._syncChangedFields : []),
        ...previousChanged
      ]);
      _NOTE_SYNC_FIELDS.forEach(field => {
        const before = previous ? (previous[field] === undefined ? null : previous[field]) : null;
        const after = obj[field] === undefined ? null : obj[field];
        const didChange = previous ? !Object.is(before, after) : after !== null;
        if (didChange) changed.add(field);
        // An explicit local edit resolves the shadowed remote value as the new baseline.
        if (didChange && Object.prototype.hasOwnProperty.call(remoteConflicts, field)) {
          expected[field] = remoteConflicts[field] === undefined ? null : remoteConflicts[field];
          delete remoteConflicts[field];
        } else if (didChange && previous && !previousChanged.includes(field) &&
            !Object.prototype.hasOwnProperty.call(expected, field)) {
          expected[field] = before;
        }
      });
      prepared._syncChangedFields = _NOTE_SYNC_FIELDS.filter(field => changed.has(field));
      prepared._syncExpectedFields = expected;
      if (Object.keys(remoteConflicts).length) prepared._syncRemoteConflicts = remoteConflicts;
      else delete prepared._syncRemoteConflicts;
      prepared._syncLegacyUnresolved = Object.keys(remoteConflicts).length > 0;
      prepared._syncMutationId = _newNoteMutationId();
    }
    return prepared;
  }

  function _registerLocalWrite(store, obj) {
    if ((window.__SGE_SUPPRESS_AUTO_SYNC && store !== 'notas') || !_canSyncStore(store, obj)) return Promise.resolve();
    return _queueLocalRecord(store, obj);
  }

  // Registo explícito de notas importadas: não depende do hook geral de dbPut,
  // que pode estar temporariamente suspenso durante operações locais controladas.
  async function _registerImportedNote(note, options) {
    if (!note || typeof note !== 'object' || !note.id || !note.alunoId ||
        !note.disciplina || !note.anoLectivo || !_canSyncStore('notas', note)) {
      throw new Error('Não foi possível registar a nota importada na fila de sincronização.');
    }
    // No fallback de um ZIP sem commit remoto confirmado, criar apenas se a
    // nota ainda não existir no destino. Nunca actualizar uma nota remota por
    // inferência a partir da fotografia importada.
    const forceCreate = !!(options && options.createOnly);
    const previous = forceCreate ? null : await _dbGet('notas', note.id).catch(() => null);
    if (previous && previous._syncPending && !Array.isArray(previous._syncChangedFields)) {
      const unresolved = {
        ...note,
        _syncPending: true,
        _sgeImportedNote: true,
        _syncLegacyUnresolved: true,
        _syncLegacyNeedsReconcile: true,
        // Comparar a importação com a última versão local permite identificar
        // apenas alterações explícitas; a reconciliação valida-as contra o servidor.
        _syncChangedFields: [],
        _syncExpectedFields: {},
        _syncLegacyEditedFields: _NOTE_SYNC_FIELDS.filter(field =>
          !Object.is(previous[field] === undefined ? null : previous[field], note[field] === undefined ? null : note[field])
        ),
        _syncLegacyPreviousFields: Object.fromEntries(_NOTE_SYNC_FIELDS.map(field => [
          field, previous[field] === undefined ? null : previous[field]
        ])),
        _syncCreatePending: false,
        _syncMutationId: _newNoteMutationId(),
        _updatedAt: Number(note._updatedAt) > 0 ? Number(note._updatedAt) : Date.now()
      };
      await _dbPut('notas', unresolved);
      await _queueLocalRecord('notas', unresolved);
      return unresolved;
    }
    const changed = new Set([
      ...(Array.isArray(note._syncChangedFields) ? note._syncChangedFields : []),
      ...(previous && Array.isArray(previous._syncChangedFields) ? previous._syncChangedFields : [])
    ]);
    _NOTE_SYNC_FIELDS.forEach(field => {
      const before = previous ? (previous[field] === undefined ? null : previous[field]) : null;
      const after = note[field] === undefined ? null : note[field];
      if (previous ? !Object.is(before, after) : after !== null) changed.add(field);
    });
    const previousChanged = Array.isArray(previous && previous._syncChangedFields) ? previous._syncChangedFields : [];
    const expected = previous && previous._syncExpectedFields && typeof previous._syncExpectedFields === 'object'
      ? { ...previous._syncExpectedFields } : {};
    const remoteConflicts = previous && previous._syncRemoteConflicts && typeof previous._syncRemoteConflicts === 'object'
      ? { ...previous._syncRemoteConflicts } : {};
    _NOTE_SYNC_FIELDS.forEach(field => {
      const before = previous ? (previous[field] === undefined ? null : previous[field]) : null;
      const after = note[field] === undefined ? null : note[field];
      if (previous && !Object.is(before, after) && Object.prototype.hasOwnProperty.call(remoteConflicts, field)) {
        expected[field] = remoteConflicts[field] === undefined ? null : remoteConflicts[field];
        delete remoteConflicts[field];
      } else if (previous && !Object.is(before, after) && !previousChanged.includes(field) &&
          !Object.prototype.hasOwnProperty.call(expected, field)) {
        expected[field] = before;
      }
    });
    const pending = {
      ...note,
      _syncPending: true,
      _sgeImportedNote: true,
      _syncChangedFields: _NOTE_SYNC_FIELDS.filter(field => changed.has(field)),
      _syncExpectedFields: expected,
      _syncCreatePending: forceCreate || !previous,
      ...(Object.keys(remoteConflicts).length ? { _syncRemoteConflicts: remoteConflicts } : {}),
      _syncLegacyUnresolved: Object.keys(remoteConflicts).length > 0,
      _syncMutationId: _newNoteMutationId(),
      _updatedAt: Number(note._updatedAt) > 0 ? Number(note._updatedAt) : Date.now()
    };
    await _dbPut('notas', pending);
    await _queueLocalRecord('notas', pending);
    if (forceCreate) {
      const queued = await _dbGet('sync_queue', 'notas/' + String(note.id)).catch(() => null);
      const queuedData = queued && queued.data && typeof queued.data === 'object' ? queued.data : null;
      if (!queuedData || queuedData._syncMutationId !== pending._syncMutationId ||
          queuedData._syncPending !== true || queuedData._syncCreatePending !== true ||
          !_NOTE_SYNC_FIELDS.every(field => Object.is(
            queuedData[field] === undefined ? null : queuedData[field],
            pending[field] === undefined ? null : pending[field]
          ))) {
        throw new Error('A nota foi reposta localmente, mas não foi possível confirmar a persistência da versão importada na fila de sincronização.');
      }
    }
    return pending;
  }

  // Eliminações offline: tombstones persistentes para não perder deletes
  // quando a página fecha antes de recuperar a ligação.
  let _deleteFlushTimer = null;
  let _legacyDeleteWarningShown = false;
  async function _flushPendingDeletes() {
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: 1, blocked: true };
    const fb = _SB();
    if (!fb || !_isOnline() || !_currentUser() || _isSyncPaused() || _isQuotaBlocked()) {
      return { enviados: 0, falhas: 0 };
    }
    const pendentes = await _dbAll('sync_deletions').catch(() => []);
    const porTabela = new Map();
    let enviados = 0, falhas = 0, conflitos = 0, bloqueadas = 0;
    for (const item of pendentes || []) {
      if (!item || !item.id || !item.table || !item.recordId) continue;
      if (!_canSyncStore(item.store, { id: item.recordId })) continue;
      // Tombstones antigos não registavam o papel de quem os criou. Não os
      // executar automaticamente: podem ter sido gerados pela antiga limpeza
      // local da cache de professores e causar eliminações reais no servidor.
      if ((item.store === 'alunos' || item.store === 'notas') &&
          (!item.deletedByRole || (item.store === 'alunos' && item.deletedByRole !== 'admin'))) {
        bloqueadas++;
        continue;
      }
      if (!porTabela.has(item.table)) porTabela.set(item.table, []);
      porTabela.get(item.table).push(item);
    }

    // Autorizar antes da leitura de reconciliação. Os tombstones bloqueados
    // permanecem na IndexedDB e não geram tentativas periódicas enquanto
    // o Admin VIP mantiver a operação desactivada.
    const blockedTables = new Set();
    const client = fb.db && fb.db._supabaseClient;
    const checkDeletePermission = async (operation, tables) => {
      if (!tables.length) return;
      const pendingCount = tables.reduce((total, table) => total + porTabela.get(table).length, 0);
      let permissionError = null;
      if (!client || typeof client.rpc !== 'function') {
        permissionError = new Error('Verificação de permissões de eliminações indisponível.');
      } else {
        try {
          const result = await client.rpc('sge_check_log_operation', { p_operation: operation });
          permissionError = result && result.error;
        } catch (error) {
          permissionError = error;
        }
      }
      if (permissionError) {
        tables.forEach(table => blockedTables.add(table));
        falhas += pendingCount;
        console.warn('[SGE-SYNC] Eliminações mantidas localmente; operação bloqueada ou sem autorização:', operation);
      }
    };
    await checkDeletePermission('notes_write', porTabela.has('notas') ? ['notas'] : []);
    await checkDeletePermission('audit_log_write', porTabela.has('historico') ? ['historico'] : []);
    await checkDeletePermission('data_sync_write', [...porTabela.keys()].filter(table => table !== 'notas' && table !== 'historico'));

    // Uma leitura por lote e uma eliminação em batch por tabela, em vez de
    // getDoc + DELETE individuais para cada tombstone offline.
    for (const [table, items] of porTabela) {
      if (blockedTables.has(table)) continue;
      for (let offset = 0; offset < items.length; offset += 100) {
        const lote = items.slice(offset, offset + 100);
        try {
          const client = fb.db && fb.db._supabaseClient;
          if (!client || typeof client.from !== 'function' || typeof fb.writeBatch !== 'function') {
            throw new Error('O adaptador Supabase não suporta reconciliação de eliminações em batch.');
          }
          const ids = [...new Set(lote.map(item => String(item.recordId)))];
          const { data: rows, error } = await client.from(table).select('id,data').in('id', ids);
          if (error) throw new Error(error.message || 'Falha ao consultar registos remotos.');
          const remotoPorId = new Map((rows || []).map(row => [
            String(row.id),
            { ...(row.data && typeof row.data === 'object' ? row.data : {}), id: String(row.id) }
          ]));

          const paraApagar = [];
          const jaResolvidos = [];
          for (const item of lote) {
            const id = String(item.recordId);
            const remote = remotoPorId.get(id) || null;
            const remoteTsRaw = remote && (remote._updatedAt || remote.updatedAt || remote.updated_at);
            const remoteTs = typeof remoteTsRaw === 'number' ? remoteTsRaw : (Date.parse(remoteTsRaw || '') || 0);
            if (remote && remoteTs > (item.deletedAt || 0)) {
              const restored = { ...remote, id };
              if (item.store === 'cfg') restored.k = id;
              await _dbPut(item.store, restored);
              await _dbDel('sync_deletions', item.id);
              conflitos++;
              jaResolvidos.push(item);
            } else if (remote) {
              paraApagar.push(item);
            } else {
              // O registo já não existe no servidor: a eliminação está satisfeita.
              jaResolvidos.push(item);
            }
          }

          if (paraApagar.length) {
            const batch = fb.writeBatch();
            const collectionRef = fb.collection(fb.db, table);
            for (const item of paraApagar) {
              batch.delete(fb.doc(collectionRef, String(item.recordId)));
            }
            await batch.commit();
          }

          for (const item of [...paraApagar, ...jaResolvidos]) {
            await _dbDel('sync_deletions', item.id);
          }
          enviados += paraApagar.length + jaResolvidos.length;
        } catch (error) {
          falhas += lote.length;
          console.warn('[SGE-SYNC] Lote de eliminações offline não enviado:', table, lote.length, error.message || error);
        }
      }
    }

    if (bloqueadas && !_legacyDeleteWarningShown) {
      _legacyDeleteWarningShown = true;
      console.warn('[SGE-SYNC] Existem eliminações antigas sem papel de origem; ficaram bloqueadas para revisão e não foram aplicadas ao servidor:', bloqueadas);
    }
    if (conflitos) console.warn('[SGE-SYNC] Eliminações canceladas para preservar versões remotas mais recentes:', conflitos);
    if (enviados) console.log('[SGE-SYNC] Eliminações offline reconciliadas:', enviados);
    if (falhas && !blockedTables.size && _isOnline() && _automaticLogsEnabled()) {
      clearTimeout(_deleteFlushTimer);
      _deleteFlushTimer = setTimeout(() => _flushPendingDeletes(), 20000);
    }
    return { enviados, falhas, bloqueadas };
  }

  function registarEliminacao(store, id) {
    if (window.__SGE_SUPPRESS_REMOTE_APPLY || !store || id === undefined || id === null) return false;
    const table = _STORE_TO_TABLE[store];
    if (!table || !_canSyncStore(store, { id: String(id) })) return false;
    const user = _currentUser();
    if (store === 'alunos' && (!user || user.role !== 'admin')) return false;
    _localWriteQueue.delete(table + '/' + String(id));
    _dbDel('sync_queue', table + '/' + String(id)).catch(() => {});
    const item = {
      id: table + '/' + String(id),
      store, table, recordId: String(id),
      deletedAt: Date.now(),
      deletedBy: (user && user.id) || null,
      deletedByRole: (user && user.role) || null
    };
    _dbPut('sync_deletions', item).then(() => {
      clearTimeout(_deleteFlushTimer);
      if (_automaticLogsEnabled()) _deleteFlushTimer = setTimeout(() => _flushPendingDeletes(), 1200);
    }).catch(error => console.error('[SGE-SYNC] Não foi possível guardar eliminação offline:', error));
    return true;
  }

  async function _limparPagamentosFinanceirosRemotos(fb) {
    const user = _currentUser();
    if (!user || user.role !== 'admin' || user.isVip !== true ||
        !fb || typeof fb.getDocs !== 'function' || typeof fb.deleteDoc !== 'function') {
      return { removidos: 0, falhas: 0 };
    }
    const snapshot = await (fb.getDocsFromServer || fb.getDocs)(fb.collection(fb.db, 'cfg'));
    let removidos = 0, falhas = 0;
    for (const doc of snapshot.docs || []) {
      const data = doc.data ? doc.data() : doc;
      // O ID real da linha Supabase é a referência de eliminação mais segura;
      // k/id do payload servem apenas como fallback para snapshots compatíveis.
      const id = String(doc.id || (data && (data.k || data.id)) || '');
      const recordKey = String((data && (data.k || data.id)) || id);
      if (!/^mapa_financeiro_/.test(id) && !/^mapa_financeiro_/.test(recordKey)) continue;
      try {
        await fb.deleteDoc(fb.doc(fb.collection(fb.db, 'cfg'), id));
        removidos++;
      } catch (error) {
        falhas++;
        console.warn('[SGE-SYNC] Não foi possível remover o antigo mapa financeiro remoto:', id, error);
      }
    }
    if (removidos) console.info('[SGE-SYNC] Registos antigos do Mapa Financeiro removidos do Supabase:', removidos);
    return { removidos, falhas };
  }

  // ── Reconciliação completa: registos locais em falta + alterações pendentes ──
  // Não sobrescreve dados já existentes no servidor se não houver alteração local marcada.
  async function sincronizarTudo(options) {
    if (_notesWriteFlush) await _notesWriteFlush.catch(() => {});
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: 1, blocked: true };
    if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
    if (_fullSyncPromise) return _fullSyncPromise;
    if (typeof window._sgeInvalidateSupabaseReadCache === 'function') {
      window._sgeInvalidateSupabaseReadCache(null, 'manual-full-sync-start');
    }
    const opts = options || {};
    const fb = _SB();
    if (!fb || !_isOnline() || !_currentUser() || _isSyncPaused() || _isQuotaBlocked()) {
      if (!opts.silent) _toast('Sem ligação ou sessão autenticada. A sincronização ficou pendente.', 'warning');
      return { enviados: 0, falhas: 0, offline: true };
    }
    if (_isAdmin() === false && !_currentUser()) return { enviados: 0, falhas: 0 };
    _fullSyncPromise = (async () => {
      if (_localWriteFlush) await _localWriteFlush.catch(() => {});
      const ss = document.getElementById('sync-status');
      // Remover cópias antigas do Mapa Financeiro do servidor. A cópia IndexedDB
      // é preservada e excluída de qualquer envio/reconciliação.
      const limpezaFinanceira = await _limparPagamentosFinanceirosRemotos(fb).catch(error => {
        console.warn('[SGE-SYNC] Limpeza dos antigos pagamentos remotos adiada:', error);
        return { removidos: 0, falhas: 1 };
      });
      const allStores = ['notas','alunos','users','cfg','historico'];
      // Permitir reconciliação dirigida de registos locais legados sem alterar
      // o comportamento normal da sincronização completa.
      const requestedStores = Array.isArray(opts.stores)
        ? opts.stores.filter(store => allStores.includes(store))
        : allStores;
      const stores = requestedStores.filter(store => _canSyncStore(store));
      const aEnviar = [];
      let totalLocal = 0;

      if (opts.pendingOnly) {
        await _loadPersistedWriteQueue();
        for (const item of _localWriteQueue.values()) {
          if (item && (item.store === '__custom_config__' ? _isAdmin() : _canSyncStore(item.store, item.data))) {
            aEnviar.push(item);
          }
        }
        totalLocal = aEnviar.length;
      }

      if (opts.pendingOnly && _isAdmin()) {
        const customKey = _customConfigStorageKey('config', 'permissoes_professores');
        try {
          const raw = localStorage.getItem(customKey);
          if (raw && !_localWriteQueue.has('config/permissoes_professores')) {
            const localConfig = JSON.parse(raw);
            aEnviar.push({ store: '__custom_config__', table: 'config', id: 'permissoes_professores', data: localConfig });
          }
        } catch(_) {}
      }

      if (ss) ss.textContent = '☁️ A verificar dados locais e turmas...';
      for (const store of (opts.pendingOnly ? [] : stores)) {
        const table = _STORE_TO_TABLE[store];
        const local = (await _dbAll(store).catch(() => [])) || [];
        totalLocal += local.length;
        if (ss) ss.textContent = '☁️ A verificar ' + store + ' (' + local.length + ' registo(s))...';
        if (!local.length) continue;

        const localParaComparar = local;
        if (!localParaComparar.length) continue;

        const snap = await (fb.getDocsFromServer || fb.getDocs)(fb.collection(fb.db, table));
        const remotoPorId = new Map((snap.docs || []).map(d => {
          const data = d.data ? d.data() : d;
          return [String(d.id || (data && data.id) || (data && data.k) || ''), data];
        }).filter(entry => entry[0]));

        for (const obj of localParaComparar) {
          const id = _storeRecordId(store, obj);
          if (!id || !_canSyncStore(store, obj)) continue;
          const remoto = remotoPorId.get(String(id));
          const pendente = !!obj._syncPending || _localWriteQueue.has(table + '/' + id);
          const localTsRaw = obj._updatedAt || obj.updatedAt || obj.updated_at || 0;
          const remoteTsRaw = remoto && (remoto._updatedAt || remoto.updatedAt || remoto.updated_at || 0);
          const localTs = typeof localTsRaw === 'number' ? localTsRaw : (Date.parse(localTsRaw) || 0);
          const remoteTs = typeof remoteTsRaw === 'number' ? remoteTsRaw : (Date.parse(remoteTsRaw) || 0);
          const localMaisRecente = !!remoto && localTs > remoteTs;
          if (remoto && _syncRecordsEqual(obj, remoto)) {
            if (pendente) await _clearLocalPending({ store, id: String(id), data: obj });
            else _localWriteQueue.delete(table + '/' + id);
            continue;
          }
          if (remoto && !pendente && remoteTs >= localTs && !_syncRecordsEqual(obj, remoto)) {
            const servidorMaisRecente = { ...remoto, id: String(id) };
            if (store === 'cfg') servidorMaisRecente.k = String(id);
            await _dbPut(store, servidorMaisRecente);
            continue;
          }
          if (pendente || !remoto || localMaisRecente) aEnviar.push({ store, table, id: String(id), data: obj });
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }

      if (_isAdmin() && !opts.pendingOnly) {
        const customKey = _customConfigStorageKey('config', 'permissoes_professores');
        try {
          const raw = localStorage.getItem(customKey);
          if (raw) {
            const localConfig = JSON.parse(raw);
            const remoteSnap = await fb.getDoc(fb.doc(fb.collection(fb.db, 'config'), 'permissoes_professores'));
            const remoteConfig = remoteSnap && remoteSnap.exists && remoteSnap.exists() ? remoteSnap.data() : null;
            if (remoteConfig && _syncRecordsEqual(localConfig, remoteConfig)) {
              localStorage.removeItem(customKey);
              _localWriteQueue.delete('config/permissoes_professores');
            } else {
              aEnviar.push({ store: '__custom_config__', table: 'config', id: 'permissoes_professores', data: localConfig });
            }
          }
        } catch(e) {
          console.warn('[SGE-SYNC] Configuração local pendente não comparada; será preservada:', e);
        }
      }
      if (ss) ss.textContent = '☁️ A enviar ' + aEnviar.length + ' registo(s) local(is)...';
      const result = await _sendLocalRecords(aEnviar);
      const enviados = result.enviados;
      const falhas = result.falhas.length + (limpezaFinanceira.falhas || 0);
      const eliminacoes = await _flushPendingDeletes();
      if (eliminacoes && eliminacoes.falhas) console.warn('[SGE-SYNC] Algumas eliminações continuam pendentes:', eliminacoes.falhas);

      // O Histórico Escolar é gravado directamente pelos RPCs autenticados.
      // Invalidar após a tentativa de Sync, mesmo que outro lote falhe: uma falha
      // em notas/configuração não pode manter um turno histórico antigo em cache.
      if (window.AcademicHistory && typeof window.AcademicHistory.invalidateStudentHistoryCache === 'function') {
        window.AcademicHistory.invalidateStudentHistoryCache();
      } else {
        // O Histórico Escolar é carregado sob pedido. Mesmo que o módulo ainda
        // não esteja aberto neste dispositivo, invalidar a geração persistida
        // para impedir que a próxima abertura reutilize um turno antigo.
        const userId = String((_currentUser() && _currentUser().id) || 'anonymous').replace(/[^a-zA-Z0-9_-]/g, '_');
        const cacheKey = window._sgeProjectStorageKey('sge_academic_history_sync_generation') + ':' + userId;
        try {
          const current = Number(localStorage.getItem(cacheKey) || '0');
          localStorage.setItem(cacheKey, String(Number.isFinite(current) ? current + 1 : Date.now()));
        } catch (_) {}
      }

      if (ss) ss.textContent = falhas
        ? '⚠️ ' + enviados + ' enviados; ' + falhas + ' lote(s) pendentes de nova tentativa.'
        : '✅ Sincronização concluída: ' + enviados + ' registo(s) enviados/verificados.';
      if (!opts.silent) {
        _toast(falhas
          ? '⚠️ ' + enviados + ' registos enviados. ' + falhas + ' lote(s) ficaram pendentes.'
          : '☁️ Sincronização concluída. ' + enviados + ' registo(s) enviados; ' + totalLocal + (opts.pendingOnly ? ' alteração(ões) pendente(s) verificadas.' : ' registo(s) locais verificados.'),
          falhas ? 'warning' : 'success', 6000);
      }
      _ultimaVerificacaoComparativa = Date.now();
      return { enviados, falhas, falhasDetalhe: result.falhas, totalLocal, pendentes: aEnviar.length, pagamentosRemotosRemovidos: limpezaFinanceira.removidos };
    })().catch(error => {
      console.error('[SGE-SYNC] Sincronização completa falhou:', error);
      const ss = document.getElementById('sync-status');
      if (ss) ss.textContent = '❌ Sincronização interrompida: ' + (error.message || error);
      if (!opts.silent) _toast('Erro na sincronização: ' + (error.message || error), 'error', 6000);
      return { enviados: 0, falhas: 1, error };
    }).finally(() => { _fullSyncPromise = null; });
    return _fullSyncPromise;
  }

  async function temAlteracoesPendentes() {
    await _loadPersistedWriteQueue();
    if (_localWriteQueue.size) return true;
    const eliminacoes = await _dbAll('sync_deletions').catch(() => []);
    if ((eliminacoes || []).length) return true;
    if (_isAdmin()) {
      const key = _customConfigStorageKey('config', 'permissoes_professores');
      try { if (localStorage.getItem(key)) return true; } catch (_) {}
    }
    return false;
  }

  function _hookDbPutOffline() {
    // O dbPut lexical do app.js já chama prepararGravacaoLocal/registarAlteracao.
    // Não o envolver novamente: isso duplicaria timestamps e itens na fila.
    if (typeof window.dbPut !== 'function') {
      setTimeout(_hookDbPutOffline, 300);
      return;
    }
    console.log('[SGE-SYNC] ✅ dbPut integrado com a fila universal do Supabase.');
  }

  // Reconexão automática: validar primeiro a geração e só depois retomar
  // listeners/envios. Se o servidor ainda estiver indisponível, a validação
  // agenda novas tentativas sem eliminar nem descartar as filas locais.
  window.addEventListener('online', () => {
    console.log('[SGE-SYNC] Ligação restaurada. Os dados locais permanecem intactos; use ☁️ Sync para sincronizar.');
    if (_automaticLogsEnabled()) _agendarNovaTentativaNotasImportadas(1000);
  });

  window.addEventListener('sge-automatic-logs-changed', event => {
    const enabled = !(event && event.detail && event.detail.enabled === false);
    window.__SGE_AUTO_LOGS_ENABLED = enabled;
    if (!enabled) {
      if (_priorityNotesRetryTimer) clearTimeout(_priorityNotesRetryTimer);
      _priorityNotesRetryTimer = null;
      if (_localWriteTimer) clearTimeout(_localWriteTimer);
      _localWriteTimer = null;
      if (_deleteFlushTimer) clearTimeout(_deleteFlushTimer);
      _deleteFlushTimer = null;
      _pararListener('notas-importadas');
      console.log('[SGE-SYNC] Automação suspensa; canal Realtime e retries automáticos parados.');
      return;
    }
    if (_currentUser() && _SB()) {
      _iniciarListenerNotasImportadas();
      _agendarNovaTentativaNotasImportadas(1000);
      _flushLocalWriteQueue(true).catch(error => console.warn('[SGE-SYNC] Retoma da fila local após reactivar automação falhou:', error));
      _flushPendingDeletes().catch(error => console.warn('[SGE-SYNC] Retoma das eliminações locais após reactivar automação falhou:', error));
    }
  });

  // Re-sincronizar após login (throttle resetado — login é sempre uma sessão nova)
  window.addEventListener('sge-login-ok', () => {
    _inicializado = false; _prevCountPendentes = -1; _ultimaSyncCompleta = 0;
    // O login apenas activa a camada local. A sincronização é manual.
    setTimeout(_arrancar, 0);
  });

  // ── API Pública ───────────────────────────────────────────────────
  async function _confirmGlobalDatabaseBeforeSync() {
    if (typeof window._sgeEnsureGlobalDatabaseCurrent === 'function') {
      const current = await window._sgeEnsureGlobalDatabaseCurrent();
      if (current === false) {
        throw new Error('A base de dados activa mudou ou ainda não foi confirmada. A aplicação está a actualizar-se; repita a sincronização depois do recarregamento.');
      }
    }
    if (window._SGE_GLOBAL_DB_UNVERIFIED) {
      throw new Error('A base de dados activa ainda não foi confirmada pelo servidor central. A sincronização permanece bloqueada.');
    }
  }

  window.SGESync = {
    iniciar: async function () {
      _inicializado = false; _prevCountPendentes = -1;
      _pararTodosListeners();
      await _arrancar();
    },
    parar: function () {
      _inicializado = false; _prevCountPendentes = -1;
      // Logout também fecha a autorização local da automação e cancela retries pendentes.
      _setAutomaticLogsEnabled(false);
      _automaticLogsControlCheckedAt = 0;
      _automaticLogsControlClient = null;
      _automaticLogsControlUserId = '';
      _automaticLogsControlScopeVersion++;
      if (_priorityNotesRetryTimer) clearTimeout(_priorityNotesRetryTimer);
      _priorityNotesRetryTimer = null;
      if (_localWriteTimer) clearTimeout(_localWriteTimer);
      _localWriteTimer = null;
      if (_deleteFlushTimer) clearTimeout(_deleteFlushTimer);
      _deleteFlushTimer = null;
      _pararTodosListeners();
      console.log('[SGE-SYNC] Listeners e automação parados (logout).');
    },
    sincronizarAgora: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return sincronizacaoInicial(...args); },
    sincronizarTudo: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return sincronizarTudo(...args); },
    sincronizarNotasIncremental: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return sincronizarNotasIncremental(...args); },
    sincronizarNotasImportadas: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return sincronizarNotasImportadas(...args); },
    flushNotasMiniPauta: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return flushNotasMiniPauta(...args); },
    flushNotasPendentes: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return flushNotasPendentes(...args); },
    temAlteracoesPendentes,
    prepararGravacaoLocal: _prepareLocalWrite,
    registarAlteracao: _registerLocalWrite,
    registarNotaImportada: _registerImportedNote,
    carregarPendentes: _loadPersistedWriteQueue,
    registarConfigPendente,
    registarEliminacao,
    quarentenarNotasSemAcesso: _quarentenarNotasSemAcesso,
    flushPendentes: async function (silent) {
      await _confirmGlobalDatabaseBeforeSync();
      if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
      await _loadPersistedWriteQueue();
      if (_miniPautaFlush) await _miniPautaFlush.catch(() => {});
      const eliminacoes = await _flushPendingDeletes();
      const alteracoes = await _flushLocalWriteQueue(silent);
      return { eliminacoes, alteracoes };
    },
    flushEliminacoes: async (...args) => { await _confirmGlobalDatabaseBeforeSync(); return _flushPendingDeletes(...args); },
    reiniciarListeners: function () { _pararTodosListeners(); _iniciarTodosListeners(); },
    estaActivo: () => _inicializado,
    aplicarInsignia: _aplicarInsignia,
  };

  // ── Estilos do badge de pulse ─────────────────────────────────────
  (function _injectStyles() {
    if (document.getElementById('sge-sync-styles')) return;
    const s = document.createElement('style');
    s.id = 'sge-sync-styles';
    s.textContent = `
      @keyframes sge-badge-pulse {
        0%,100% { transform: scale(1);   opacity: 1; }
        50%      { transform: scale(1.2); opacity: .8; }
      }
    `;
    document.head.appendChild(s);
  })();

  // ── Controlo de modo online/offline ──────────────────────────────
  let _modoOnlineApenas = true;

  window.SGESync.setModoOnlineApenas = function (valor) {
    _modoOnlineApenas = valor;
    console.log('[SGE-SYNC] Modo online apenas:', _modoOnlineApenas ? 'ACTIVO' : 'OFF');
  };

  // ── Iniciar após DOM + Supabase + Login ──────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _arrancar);
  } else {
    _arrancar();
  }

  // Hooks aguardam app.js estar completamente carregado
  const _iniciarHooksSync = () => { setTimeout(() => {
      _hookSalvarControlo();
      _hookDbPutOffline();
      _iniciarVisibilityHandler();
    }, 800); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _iniciarHooksSync, { once: true });
  else _iniciarHooksSync();

})();
