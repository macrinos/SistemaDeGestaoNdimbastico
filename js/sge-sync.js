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

  // ── Colecções ────────────────────────────────────────────────────
  const COLECCOES = ['alunos','notas','users','cfg','config','historico','comunicados_store','chat_comunicados'];

  // ── Estado interno ───────────────────────────────────────────────
  const _unsubscribes    = {};
  let   _inicializado    = false;
  let   _syncEmCurso     = false;
  let   _restauroEmCurso = false;
  let   _restauroRecarregarStores = false;
  let   _tentativaReconexao = null;
  let   _prevCountPendentes = -1;
  const _RECONEXAO_DELAY = 8000;
  const _debounceRT      = {};

  function _debounce(key, fn, delay) {
    clearTimeout(_debounceRT[key]);
    _debounceRT[key] = setTimeout(fn, delay || 120);
  }

  // ── Helpers de acesso ao ambiente SGE ───────────────────────────
  function _SB()           { return window._SB; }
  function _dbGet(s, id)   { return typeof window.dbGet === 'function'  ? window.dbGet(s, id)  : Promise.resolve(null); }
  function _dbPut(s, obj) {
    if (typeof window.dbPut !== 'function') return Promise.resolve();
    const anterior = window.__SGE_SUPPRESS_AUTO_SYNC;
    window.__SGE_SUPPRESS_AUTO_SYNC = true;
    return Promise.resolve(window.dbPut(s, obj)).finally(() => { window.__SGE_SUPPRESS_AUTO_SYNC = anterior || false; });
  }
  function _dbDel(s, id) {
    if (typeof window.dbDel !== 'function') return Promise.resolve();
    const anterior = window.__SGE_SUPPRESS_REMOTE_APPLY;
    window.__SGE_SUPPRESS_REMOTE_APPLY = true;
    return Promise.resolve(window.dbDel(s, id)).finally(() => { window.__SGE_SUPPRESS_REMOTE_APPLY = anterior || false; });
  }
  function _dbAll(s)       { return typeof window.dbAll === 'function'  ? window.dbAll(s)       : Promise.resolve([]); }
  function _toast(m, t, d) { if (typeof window.toast === 'function') window.toast(m, t, d); }
  function _currentUser()  { return window.currentUser || null; }
  function _isAdmin()      { const u = _currentUser(); return u && u.role === 'admin'; }
  function _isTeacher()    { const u = _currentUser(); return u && u.role === 'teacher'; }
  function _isOnline()     { return window.isOnline !== false; }
  function _isSyncPaused() { return !!(window._isSupabaseManualPaused && window._isSupabaseManualPaused()); }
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
      comunicados: ['loadComunicados'],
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

  async function sincronizacaoInicial() {
    if (_restauroEmCurso) return { enviados: 0, falhas: 0, paused: true };
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: 1, blocked: true };
    const recarregarStoresRestauro = _restauroRecarregarStores;
    _restauroRecarregarStores = false;
    // Throttle: ignorar se a última sync foi há menos de 5 minutos
    const agora = Date.now();
    if (agora - _ultimaSyncCompleta < _SYNC_MIN_INTERVAL && _ultimaSyncCompleta > 0) {
      console.log(`[SGE-SYNC] ⏭️ Sync ignorada (última há ${Math.round((agora - _ultimaSyncCompleta)/1000)}s — mínimo: ${_SYNC_MIN_INTERVAL/1000}s)`);
      return;
    }
    const fb = _SB();
    if (!fb || !_isOnline()) return;
    if (_syncEmCurso) return;
    _syncEmCurso = true;

    try {
      // ────────────────────────────────────────────────────────────
      // ETAPA 1 — Conectar
      // ────────────────────────────────────────────────────────────
      _syncLog('🔌', 'Conectando à base de dados...', 'info');

      const {
        db, collection,
        getDocs: _fbGetDocs, getDocsFromServer: _fbGetDocsFromServer, getDoc, setDoc, doc, query, where
      } = fb;
      const _getDocs  = _fbGetDocs || fb.getDocs;

      // QUOTA FIX: usar getDocs em vez de getDocsFromServer.
      // getDocsFromServer forçava leituras de rede em CADA chamada, ignorando
      // completamente o cache local do Supabase SDK.
      // getDocs serve do cache quando os dados ainda são recentes e só vai
      // à rede quando necessário — redução significativa de operações de leitura.
      const _fetch = async (col, q = null) => {
        try {
          const getter = recarregarStoresRestauro && _fbGetDocsFromServer ? _fbGetDocsFromServer : _getDocs;
          return await getter(q || collection(db, col));
        }
        catch(e) { console.warn('[SGE-SYNC] Erro ao buscar', col, e.message); return { docs: [] }; }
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
      const ano = (window.S && window.S.ano) ? window.S.ano : null;

      // Carregar IDs locais em BATCH (um _dbAll → Set → lookup O(1))
      // MUITO mais rápido que um _dbGet por documento
      const [setAlunos, setNotas, setUsers, setCom, setConv, setMsgs, setHist, setChat] = await Promise.all([
        _dbAll('alunos').then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('notas' ).then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('users' ).then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('comunicados_store').then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('conversas_store'  ).then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('conv_msgs_store'  ).then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('historico').then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
        _dbAll('chat_store').then(a => new Set((a||[]).map(x => x && x.id).filter(Boolean))),
      ]);

      // Buscar servidor em paralelo (todas as colecções de uma vez)
      const [
        alunosSnap, notasSnap, usersSnap, cfgSnap,
        configSnap, comSnap, convSnap, msgsSnap, histSnap, chatSnap
      ] = await Promise.all([
        _fetch('alunos', ano ? query(collection(db,'alunos'), where('anoLectivo','==',ano)) : null),
        _fetch('notas',  ano ? query(collection(db,'notas'),  where('anoLectivo','==',ano)) : null),
        _fetch('users'),
        _fetch('cfg'),
        _fetch('config'),
        _fetch('comunicados_store'),
        _fetch('conversas_privadas'),
        _fetch('msgs_conversas'),
        recarregarStoresRestauro ? _fetch('historico') : Promise.resolve({ docs: [] }),
        recarregarStoresRestauro ? _fetch('chat_comunicados') : Promise.resolve({ docs: [] }),
      ]);

      // Contagem total do servidor
      const totalSrv =
        (alunosSnap.docs||[]).length + (notasSnap.docs||[]).length +
        (usersSnap.docs||[]).length  + (comSnap.docs||[]).length +
        (histSnap.docs||[]).length + (chatSnap.docs||[]).length;

      if (totalSrv === 0) {
        _syncLog('ℹ️', 'Servidor verificado — nenhum dado novo encontrado.', 'info');
      } else {
        _syncLog('📥', `Encontrados ${totalSrv} registos. A carregar...`, 'info');
      }

      // ────────────────────────────────────────────────────────────
      // ETAPA 4 — Guardar localmente com dedup via Set (sem dbGet)
      // ────────────────────────────────────────────────────────────
      const _salvarBatch = async (store, snap, idSet) => {
        let novos = 0;
        const ops = [];
        for (const d of (snap.docs || [])) {
          const data = d.data ? d.data() : d;
          const id   = (data && data.id) ? data.id : d.id;
          if (!id) continue;
          if (store === 'users' && typeof window._sgeUpsertRemoteUser === 'function') {
            if (!idSet.has(id)) novos++;
            // Os perfis remotos podem conter contas legadas com e-mail repetido.
            // Reconciliar por e-mail antes de gravar no IndexedDB, mesmo se o ID já existir.
            ops.push(window._sgeUpsertRemoteUser({ ...data, id }).catch(() => false));
            continue;
          }
          if (!idSet.has(id)) {
            novos++;
            ops.push(_dbPut(store, { ...data, id }).catch(() => {}));
          }
        }
        await Promise.all(ops);
        return novos;
      };

      const [nAlunos, nNotas, nUsers, nCom, nConv, nMsgs, nHist, nChat] = await Promise.all([
        _salvarBatch('alunos',            alunosSnap, setAlunos),
        _salvarBatch('notas',             notasSnap,  setNotas),
        _salvarBatch('users',             usersSnap,  setUsers),
        _salvarBatch('comunicados_store', comSnap,    setCom),
        _salvarBatch('conversas_store',   convSnap,   setConv),
        _salvarBatch('conv_msgs_store',   msgsSnap,   setMsgs),
        _salvarBatch('historico',         histSnap,   setHist),
        _salvarBatch('chat_store',        chatSnap,   setChat),
      ]);

      // ── Aplicar configurações (cfg) ──────────────────────────────
      for (const d of (cfgSnap.docs || [])) {
        const data = d.data ? d.data() : d;
        const id   = (data && data.k) ? data.k : d.id;
        if (!id) continue;
        await _dbPut('cfg', { ...data, k: id, id }).catch(() => {});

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
        await _dbPut('cfg', { ...data, k: cfgKey, id: cfgKey }).catch(() => {});
      }

      _invalidarCache();
      _setLastSyncAt(Date.now());
      _ultimaSyncCompleta = Date.now();
      _ultimaVerificacaoComparativa = Date.now();
      _recarregarTabAtiva([_activeTabId()]);

      // ── Resultado final ──────────────────────────────────────────
      const novosTotal = nAlunos + nNotas + nUsers + nCom + nConv + nMsgs + nHist + nChat;
      const hora = new Date().toLocaleTimeString('pt-AO', { hour:'2-digit', minute:'2-digit' });

      if (novosTotal > 0) {
        _syncLog('✅', `Actualizado — ${novosTotal} registo(s) novo(s) recebido(s) às ${hora}`, 'success');
        _toast(`✅ ${novosTotal} registo(s) novo(s) recebido(s)!`, 'success', 3000);
      } else {
        _syncLog('✅', `Tudo actualizado às ${hora}`, 'success');
      }

      console.log(
        `[SGE-SYNC] ✅ Verificação inicial concluída | alunos:${nAlunos} ` +
        `notas:${nNotas} users:${nUsers} com:${nCom} conv:${nConv} msgs:${nMsgs} historico:${nHist} chat:${nChat}`
      );

    } catch(e) {
      console.error('[SGE-SYNC] Erro na sincronização:', e);
      _syncLog('⚠️', 'Erro: ' + (e.message || String(e)), 'error');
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
      if (data.tabsAcesso) localStorage.setItem('sge_adm_permissoes_tabs_acesso', JSON.stringify(data.tabsAcesso));
      if (data.tabsEdicao) localStorage.setItem('sge_adm_permissoes_tabs_edicao', JSON.stringify(data.tabsEdicao));
      if (data.btns)       localStorage.setItem('sge_adm_permissoes_btns',         JSON.stringify(data.btns));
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
      _invalidarCache('alunos');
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
      _invalidarCache('notas');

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
        if (!id) continue;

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

  // ── Listener: COMUNICADOS ────────────────────────────────────────
  function _iniciarListenerComunicados() {
    const fb = _SB();
    if (!fb) return;
    _pararListener('comunicados_store');
    const { db, collection, onSnapshot } = fb;

    _unsubscribes['comunicados_store'] = onSnapshot(collection(db,'comunicados_store'), async (snap) => {
      for (const ch of snap.docChanges()) {
        const data = ch.doc.data ? ch.doc.data() : ch.doc;
        const id   = (data && data.id) ? data.id : ch.doc.id;
        if (!id) continue;
        if (ch.type === 'removed') await _dbDel('comunicados_store', id).catch(() => {});
        else                       await _dbPut('comunicados_store', { ...data, id }).catch(() => {});
      }
      if (_activeTabId() === 'comunicados' && typeof window.loadComunicados === 'function') {
        window.loadComunicados();
      }
    }, err => console.warn('[SGE-SYNC] Listener comunicados:', err.message));
  }

  // ── Listeners de conversas/mensagens ─────────────────────────────
  let _convGlobalListener = null;
  let _msgsGlobalListener = null;

  function _iniciarListenerConversasPrivadas() {
    const fb = _SB();
    if (!fb) return;
    if (_convGlobalListener) try { _convGlobalListener(); } catch(e) {}
    try {
      const { db, collection, onSnapshot, query, where } = fb;
      const me = _currentUser();
      if (!me) return;
      _convGlobalListener = onSnapshot(
        query(collection(db,'conversas_privadas'), where('membros','array-contains', me.id)),
        (snap) => {
          let mudou = false;
          snap.docChanges().forEach(ch => {
            const data = { id: ch.doc.id, ...(ch.doc.data ? ch.doc.data() : ch.doc) };
            if (ch.type !== 'removed') { _dbPut('conversas_store', data).catch(() => {}); mudou = true; }
          });
          if (mudou && _activeTabId() === 'comunicados') {
            if (typeof window.loadConversas === 'function') window.loadConversas();
          }
        },
        err => console.warn('[SGE-SYNC] Listener conversas:', err.message)
      );
    } catch(e) {}
  }

  function _iniciarListenerMensagensGlobais() {
    const fb = _SB();
    if (!fb) return;
    if (_msgsGlobalListener) try { _msgsGlobalListener(); } catch(e) {}
    try {
      const { db, collection, onSnapshot } = fb;
      _msgsGlobalListener = onSnapshot(collection(db,'msgs_conversas'), (snap) => {
        const me = _currentUser();
        if (!me) return;
        snap.docChanges().forEach(ch => {
          if (ch.type === 'removed') return;
          const m = ch.doc.data ? ch.doc.data() : ch.doc;
          if (!m || !m.id) return;
          // Este listener serve apenas para manter o cache local actualizado.
          // Não incrementar badges a partir de docChanges: o snapshot inicial
          // também entrega registos antigos como "added" e criava notificações
          // fantasma. O módulo de Comunicados calcula o total real a partir de
          // mensagens não lidas e conversas a que o utilizador pertence.
          _dbPut('conv_msgs_store', m).catch(() => {});
        });
      });
    } catch(e) {}
  }

  // ════════════════════════════════════════════════════════════════
  // INICIAR TODOS OS LISTENERS
  // ════════════════════════════════════════════════════════════════

  function _iniciarTodosListeners() {
    if (_restauroEmCurso) return;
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
    _iniciarListenerComunicados();
    _iniciarListenerConversasPrivadas();
    _iniciarListenerMensagensGlobais();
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
    try { localStorage.removeItem('sge_current_user'); } catch(e) {}
    try { localStorage.removeItem('sge_user_session'); } catch(e) {}
    try { sessionStorage.removeItem('sge_current_user'); } catch(e) {}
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
      if (typeof window.applySettings === 'function') {
        try { window.applySettings(); } catch(e) {}
      }
      if (window.S && window.S.insignia) _aplicarInsignia(window.S.insignia);
      _debounce('visibility-reload', () => _recarregarTabAtiva([_activeTabId()]), 200);
      const intervalo = _getAutoSyncIntervalMs();
      const ultimaSync = Math.max(window._lastSyncAt || 0, _ultimaVerificacaoComparativa);
      if (intervalo > 0 && Date.now() - ultimaSync >= intervalo) {
        console.log('[SGE-SYNC] Aplicação retomada — a comparar dados locais e remotos...');
        await sincronizarTudo({ silent: true });
        await sincronizacaoInicial();
      }
    });
  }

  // ════════════════════════════════════════════════════════════════
  // ARRANQUE
  // ════════════════════════════════════════════════════════════════

  async function _arrancar() {
    if (_restauroEmCurso || _inicializado) return;
    if (!_SB())           { window.addEventListener('supabase-ready', _arrancar, { once: true }); return; }
    if (!_currentUser())  { window.addEventListener('sge-login-ok',   _arrancar, { once: true }); return; }
    if (!(await _ensureResetGeneration())) return;
    _inicializado = true;
    console.log('[SGE-SYNC] A inicializar sincronização em tempo real…');
    const autoSyncActiva = _getAutoSyncIntervalMs() > 0;
    await sincronizacaoInicial();
    _iniciarTodosListeners();
    if (autoSyncActiva) setTimeout(() => sincronizarTudo({ silent: true }), 2500);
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
    comunicados_store: 'comunicados_store',
    conversas_store: 'conversas_privadas',
    conv_msgs_store: 'msgs_conversas',
    chat_store: 'chat_comunicados'
  };
  const _AUTO_SYNC_INTERVALS = [300000, 1800000, 3600000, 86400000, 0];
  function _getAutoSyncIntervalMs() {
    try {
      const stored = localStorage.getItem('sge_autosync_interval');
      if (stored !== null && stored !== '') {
        const value = Number(stored);
        if (_AUTO_SYNC_INTERVALS.includes(value)) return value;
      }
    } catch (_) {}
    return 300000;
  }
  const _localWriteQueue = new Map();
  let _localWriteTimer = null;
  let _localWriteFlush = null;
  let _fullSyncPromise = null;
  const _RESET_GENERATION_KEY = 'sge_reset_generation';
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
    if (_resetGenerationRetryTimer || _resetGenerationBlocked ||
        navigator.onLine === false || window.__SGE_OFFLINE_MODE ||
        !_currentUser()) return;
    _resetGenerationRetryTimer = setTimeout(async () => {
      _resetGenerationRetryTimer = null;
      if (navigator.onLine === false || window.__SGE_OFFLINE_MODE || !_currentUser()) return;
      const valid = await _ensureResetGeneration();
      if (!valid) return; // Uma nova falha transitória agenda a próxima tentativa.
      if (!_inicializado) {
        await _arrancar();
        return;
      }
      if (_getAutoSyncIntervalMs() > 0) {
        await _flushPendingDeletes();
        await sincronizarTudo({ silent: true });
      }
    }, _RESET_GENERATION_RETRY_MS);
  }

  // Revalidar periodicamente a geração no servidor. A barreira PostgreSQL
  // continua a rejeitar escritas mesmo no intervalo entre verificações.
  async function _ensureResetGeneration(skipWait) {
    if (_resetGenerationBlocked) return false;
    if (_resetGenerationPromise) return _resetGenerationPromise;
    if (navigator.onLine === false || window.__SGE_OFFLINE_MODE) return false;
    if (Date.now() - _resetGenerationCheckedAt < _RESET_GENERATION_RECHECK_MS) return true;
    if (!skipWait) {
      if (_fullSyncPromise) await _fullSyncPromise.catch(() => {});
      if (_localWriteFlush) await _localWriteFlush.catch(() => {});
    }

    _resetGenerationPromise = (async () => {
      const fb = _SB();
      const client = fb && fb.db && fb.db._supabaseClient;
      if (!client || typeof client.rpc !== 'function') {
        const error = new Error('Cliente Supabase indisponível para validar a geração.');
        error.sgeTransient = true;
        throw error;
      }
      const { data: serverGeneration, error: generationError } =
        await client.rpc('sge_get_reset_generation');
      if (generationError) throw generationError;
      if (serverGeneration === null || serverGeneration === undefined || serverGeneration === '') {
        throw new Error('O servidor não devolveu a geração de segurança.');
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
      const clientInfoBase = String(generationHeaders[clientInfoKey] || '').replace(/\s+sge-generation=\d+/g, '').trim();
      generationHeaders[clientInfoKey] = (clientInfoBase + ' sge-generation=' + generation).trim();
      generationHeaders['x-sge-generation'] = String(generation);
      client.rest.headers = generationHeaders;
      if (client.functions && client.functions.headers) {
        client.functions.headers = { ...generationHeaders };
      }
      window._SGE_RESET_GENERATION = generation;

      let stored = null;
      try {
        const raw = localStorage.getItem(_RESET_GENERATION_KEY);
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
        _restauroRecarregarStores = true;
        _inicializado = false;
        _pararTodosListeners();
        _syncLog('🛡️', 'A invalidar dados locais de uma geração anterior…', 'warning');
        clearTimeout(_localWriteTimer);
        clearTimeout(_deleteFlushTimer);
        _localWriteQueue.clear();

        const stores = [
          'alunos','notas','users','cfg','historico','comunicados_store',
          'conversas_store','conv_msgs_store','chat_store','sync_deletions',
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
        } finally {
          window.__SGE_SUPPRESS_REMOTE_APPLY = anterior || false;
        }

        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && key.startsWith('sge_sync_pending_')) localStorage.removeItem(key);
          }
        } catch (error) {
          throw new Error('Não foi possível limpar as filas locais pendentes: ' + (error.message || error));
        }
        _ultimaSyncCompleta = 0;
        _prevCountPendentes = -1;
        _setLastSyncAt(0);
      }

      localStorage.setItem(_RESET_GENERATION_KEY, String(generation));
      _resetGenerationCheckedAt = Date.now();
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
      console.error('[SGE-SYNC] Segurança da geração não validada; sincronização bloqueada:', error);
      _syncLog('⛔', 'Sincronização bloqueada por falha na validação de segurança.', 'error');
      _toast('Sincronização bloqueada: ' + (error.message || error), 'error', 9000);
      return false;
    }).finally(() => {
      _resetGenerationPromise = null;
    });
    return _resetGenerationPromise;
  }

  function _storeRecordId(store, obj) {
    if (!obj || typeof obj !== 'object') return null;
    return store === 'cfg' ? (obj.k || obj.id || null) : (obj.id || null);
  }

  function _syncCleanRecord(obj) {
    const clean = { ...obj };
    delete clean._syncPending;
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
    const ignored = new Set(['_syncPending', '_updatedAt', 'updatedAt', 'updated_at']);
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

  function _canSyncStore(store, obj) {
    if (!_STORE_TO_TABLE[store]) return false;
    // A tabela users só permite escrita a administradores; admitir apenas
    // a criação inicial do primeiro Administrador antes do primeiro login.
    if (store === 'users' && !_isAdmin()) {
      const bootstrapAdmin = !_currentUser() && obj && obj.role === 'admin' && obj.status === 'approved';
      if (!bootstrapAdmin) return false;
    }
    return true;
  }

  function _queueLocalRecord(store, obj) {
    if (_restauroEmCurso || !_canSyncStore(store, obj)) return;
    const id = _storeRecordId(store, obj);
    if (!id) return;
    const table = _STORE_TO_TABLE[store];
    _localWriteQueue.set(table + '/' + id, { store, table, id, data: obj });
    // A fila fica persistida localmente e será reconciliada no intervalo configurado
    // ou através da sincronização manual.
  }

  const _customConfigStorageKey = (table, id) => 'sge_sync_pending_' + table + '_' + id;

  function registarConfigPendente(table, id, data) {
    if (_restauroEmCurso || !_isAdmin() || !table || !id || !data) return false;
    const key = _customConfigStorageKey(table, id);
    try { localStorage.setItem(key, JSON.stringify(data)); }
    catch (error) { console.error('[SGE-SYNC] Não foi possível persistir configuração pendente:', error); return false; }
    const item = { store: '__custom_config__', table, id: String(id), data: { ...data } };
    _localWriteQueue.set(table + '/' + id, item);
    return true;
  }

  async function _clearLocalPending(item) {
    if (item && item.store === '__custom_config__') {
      try {
        const key = _customConfigStorageKey(item.table, item.id);
        const raw = localStorage.getItem(key);
        if (raw && JSON.stringify(JSON.parse(raw)) === JSON.stringify(item.data)) localStorage.removeItem(key);
      } catch(e) {}
      return;
    }
    if (!item || !item.data || !item.data._syncPending) return;
    const current = await _dbGet(item.store, item.id).catch(() => null);
    if (!current || current._updatedAt !== item.data._updatedAt) return;
    const clean = _syncCleanRecord(current);
    await _dbPut(item.store, clean).catch(() => {});
  }

  async function _sendLocalRecords(items) {
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: [{ error: new Error('Geração de segurança não validada.') }] };
    const fb = _SB();
    if (!fb || !_isOnline()) throw new Error('Supabase indisponível ou sem ligação.');
    const grouped = new Map();
    let enviados = 0;
    const falhas = [];

    // Antes de enviar uma edição offline, comparar a versão do servidor.
    // Se outro utilizador já gravou uma versão mais recente, preservar essa
    // versão e actualizar o cache local em vez de a sobrescrever.
    for (const item of items) {
      if (item.store === '__custom_config__' ? !_isAdmin() : !_canSyncStore(item.store, item.data)) continue;
      if (item.store !== '__custom_config__' && item.data && item.data._syncPending) {
        try {
          const remoteSnap = await fb.getDoc(fb.doc(fb.collection(fb.db, item.table), item.id));
          const remote = remoteSnap && remoteSnap.exists && remoteSnap.exists()
            ? remoteSnap.data() : null;
          const ts = value => typeof value === 'number' ? value : (Date.parse(value || '') || 0);
          const localTs = ts(item.data._updatedAt || item.data.updatedAt || item.data.updated_at);
          const remoteTs = remote ? ts(remote._updatedAt || remote.updatedAt || remote.updated_at) : 0;
          if (remote && remoteTs > localTs) {
            const localRecord = { ...remote, id: item.id };
            if (item.store === 'cfg') localRecord.k = item.id;
            await _dbPut(item.store, localRecord).catch(() => {});
            const queued = _localWriteQueue.get(item.table + '/' + item.id);
            if (queued && JSON.stringify(queued.data) === JSON.stringify(item.data)) {
              _localWriteQueue.delete(item.table + '/' + item.id);
            }
            _invalidarCache(item.store);
            console.warn('[SGE-SYNC] Conflito resolvido: prevaleceu a versão mais recente do servidor em ' + item.table + '/' + item.id);
            continue;
          }
        } catch (error) {
          falhas.push({ table: item.table, count: 1, error });
          continue; // sem confirmação remota, não arriscar sobrescrever dados
        }
      }
      const key = item.table + '/' + item.id;
      if (!grouped.has(item.table)) grouped.set(item.table, new Map());
      grouped.get(item.table).set(key, item);
    }
    for (const [table, map] of grouped) {
      const batchItems = [...map.values()];
      for (let offset = 0; offset < batchItems.length; offset += 80) {
        if (_isSyncPaused() || _isQuotaBlocked()) {
          falhas.push({ table, count: batchItems.length - offset, error: new Error(_isSyncPaused() ? 'Sincronização pausada pelo utilizador.' : 'Limite de quota atingido.') });
          break;
        }
        const lote = batchItems.slice(offset, offset + 80);
        try {
          if (typeof fb.writeBatch === 'function') {
            const batch = fb.writeBatch();
            lote.forEach(item => batch.set(
              { col: table, id: item.id, _isDocRef: true },
              _syncCleanRecord(item.data)
            ));
            await batch.commit();
          } else {
            for (const item of lote) {
              await fb.setDoc(fb.doc(fb.collection(fb.db, table), item.id), _syncCleanRecord(item.data));
            }
          }
          enviados += lote.length;
          if (typeof window._quotaAddOps === 'function') window._quotaAddOps(lote.length);
          for (const item of lote) {
            const key = table + '/' + item.id;
            const queued = _localWriteQueue.get(key);
            // Não remover uma alteração mais recente que tenha entrado na fila durante o envio.
            if (queued && JSON.stringify(queued.data) === JSON.stringify(item.data)) _localWriteQueue.delete(key);
            await _clearLocalPending(item);
          }
        } catch (error) {
          falhas.push({ table, count: lote.length, error });
          console.error('[SGE-SYNC] Falha no lote ' + table + ':', error.message || error);
        }
        // Libertar o ciclo de eventos entre lotes para não bloquear a interface.
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    return { enviados, falhas };
  }

  async function _flushLocalWriteQueue(silent) {
    if (_restauroEmCurso) return { enviados: 0, falhas: [], paused: true };
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: [{ error: new Error('Geração de segurança não validada.') }] };
    if (!_inicializado) { await _arrancar(); return { enviados: 0, falhas: [], resetInvalidated: true }; }
    if (_localWriteFlush) return _localWriteFlush;
    if (_fullSyncPromise) {
      clearTimeout(_localWriteTimer);
      _localWriteTimer = setTimeout(() => {
        if (_getAutoSyncIntervalMs() > 0) _flushLocalWriteQueue(true);
      }, 1800);
      return { enviados: 0, falhas: [] };
    }
    if (!_SB() || !_isOnline() || !_currentUser() || _isSyncPaused() || _isQuotaBlocked() || _localWriteQueue.size === 0) return { enviados: 0, falhas: [] };
    _localWriteFlush = (async () => {
      const items = [..._localWriteQueue.values()];
      const result = await _sendLocalRecords(items);
      if (result.falhas.length) {
        const transitiva = result.falhas.some(item => /fetch|network|timeout|offline|unavailable|temporar|502|503|429|resource/i.test((item.error && item.error.message) || ''));
        console.warn('[SGE-SYNC] Algumas alterações continuam pendentes.' + (transitiva ? ' Nova tentativa em 20 segundos.' : ' Verificar permissões/dados antes de tentar novamente.'));
        if (transitiva && _getAutoSyncIntervalMs() > 0) {
          clearTimeout(_localWriteTimer);
          _localWriteTimer = setTimeout(() => {
            if (_getAutoSyncIntervalMs() > 0) _flushLocalWriteQueue(true);
          }, _getAutoSyncIntervalMs());
        }
      }
      if (result.enviados && !silent) _toast('☁️ ' + result.enviados + ' alteração(ões) guardada(s) no Supabase.', 'success', 3500);
      return result;
    })().finally(() => { _localWriteFlush = null; });
    return _localWriteFlush;
  }

  function _prepareLocalWrite(store, obj) {
    if (_restauroEmCurso) return obj;
    if (window.__SGE_SUPPRESS_AUTO_SYNC || !obj || typeof obj !== 'object' || !_canSyncStore(store, obj)) return obj;
    const id = _storeRecordId(store, obj);
    if (!id) return obj;
    return { ...obj, _syncPending: true, _updatedAt: Date.now() };
  }

  function _registerLocalWrite(store, obj) {
    if (_restauroEmCurso || window.__SGE_SUPPRESS_AUTO_SYNC || !_canSyncStore(store, obj)) return;
    _queueLocalRecord(store, obj);
  }

  // Eliminações offline: tombstones persistentes para não perder deletes
  // quando a página fecha antes de recuperar a ligação.
  let _deleteFlushTimer = null;
  async function _flushPendingDeletes(skipGenerationWait) {
    if (_restauroEmCurso) return { enviados: 0, falhas: 0, paused: true };
    if (!(await _ensureResetGeneration(!!skipGenerationWait))) return { enviados: 0, falhas: 1, blocked: true };
    if (!_inicializado) { await _arrancar(); return { enviados: 0, falhas: 0, resetInvalidated: true }; }
    const fb = _SB();
    if (!fb || !_isOnline() || !_currentUser() || _isSyncPaused() || _isQuotaBlocked()) {
      return { enviados: 0, falhas: 0 };
    }
    const pendentes = await _dbAll('sync_deletions').catch(() => []);
    let enviados = 0, falhas = 0;
    for (const item of pendentes || []) {
      if (!item || !item.id || !item.table || !item.recordId) continue;
      if (!_canSyncStore(item.store, { id: item.recordId })) continue;
      try {
        const ref = fb.doc(fb.collection(fb.db, item.table), String(item.recordId));
        const remoteSnap = await fb.getDoc(ref);
        const remote = remoteSnap && remoteSnap.exists && remoteSnap.exists() ? remoteSnap.data() : null;
        const remoteTsRaw = remote && (remote._updatedAt || remote.updatedAt || remote.updated_at);
        const remoteTs = typeof remoteTsRaw === 'number' ? remoteTsRaw : (Date.parse(remoteTsRaw || '') || 0);
        if (remote && remoteTs > (item.deletedAt || 0)) {
          const restored = { ...remote, id: String(item.recordId) };
          if (item.store === 'cfg') restored.k = String(item.recordId);
          await _dbPut(item.store, restored);
          await _dbDel('sync_deletions', item.id);
          console.warn('[SGE-SYNC] Eliminação cancelada: o servidor tem uma versão mais recente de ' + item.table + '/' + item.recordId);
          continue;
        }
        await fb.deleteDoc(ref);
        await _dbDel('sync_deletions', item.id);
        enviados++;
      } catch (error) {
        falhas++;
        console.warn('[SGE-SYNC] Eliminação pendente não enviada:', item.table + '/' + item.recordId, error.message || error);
      }
    }
    if (enviados) console.log('[SGE-SYNC] Eliminações offline sincronizadas:', enviados);
    if (falhas && _isOnline()) {
      clearTimeout(_deleteFlushTimer);
      _deleteFlushTimer = setTimeout(() => _flushPendingDeletes(), 20000);
    }
    return { enviados, falhas };
  }

  function registarEliminacao(store, id) {
    if (_restauroEmCurso || window.__SGE_SUPPRESS_REMOTE_APPLY || !store || id === undefined || id === null) return false;
    const table = _STORE_TO_TABLE[store];
    if (!table || !_canSyncStore(store, { id: String(id) })) return false;
    const item = {
      id: table + '/' + String(id),
      store, table, recordId: String(id),
      deletedAt: Date.now(),
      deletedBy: (_currentUser() && _currentUser().id) || null
    };
    _dbPut('sync_deletions', item).then(() => {
      clearTimeout(_deleteFlushTimer);
      _deleteFlushTimer = setTimeout(() => _flushPendingDeletes(), 1200);
    }).catch(error => console.error('[SGE-SYNC] Não foi possível guardar eliminação offline:', error));
    return true;
  }

  // ── Reconciliação completa: registos locais em falta + alterações pendentes ──
  // Não sobrescreve dados já existentes no servidor se não houver alteração local marcada.
  async function sincronizarTudo(options) {
    if (_restauroEmCurso) return { enviados: 0, falhas: 0, paused: true };
    if (!(await _ensureResetGeneration())) return { enviados: 0, falhas: 1, blocked: true };
    if (!_inicializado) {
      await _arrancar();
      return { enviados: 0, falhas: 0, resetInvalidated: true };
    }
    if (_fullSyncPromise) return _fullSyncPromise;
    const opts = options || {};
    const fb = _SB();
    if (!fb || !_isOnline() || !_currentUser() || _isSyncPaused() || _isQuotaBlocked()) {
      if (!opts.silent) _toast('Sem ligação ou sessão autenticada. A sincronização ficou pendente.', 'warning');
      return { enviados: 0, falhas: 0, offline: true };
    }
    if (_isAdmin() === false && !_currentUser()) return { enviados: 0, falhas: 0 };
    _fullSyncPromise = (async () => {
      await _flushPendingDeletes(true);
      if (_localWriteFlush) await _localWriteFlush.catch(() => {});
      const ss = document.getElementById('sync-status');
      const stores = Object.keys(_STORE_TO_TABLE).filter(store => _canSyncStore(store));
      const aEnviar = [];
      let totalLocal = 0;

      if (ss) ss.textContent = '☁️ A verificar dados locais e turmas...';
      for (const store of stores) {
        const table = _STORE_TO_TABLE[store];
        const local = (await _dbAll(store).catch(() => [])) || [];
        totalLocal += local.length;
        if (ss) ss.textContent = '☁️ A verificar ' + store + ' (' + local.length + ' registo(s))...';
        if (!local.length) continue;

        const localParaComparar = opts.pendingOnly
          ? local.filter(obj => {
              const id = _storeRecordId(store, obj);
              return !!id && (!!obj._syncPending || _localWriteQueue.has(table + '/' + id));
            })
          : local;
        if (!localParaComparar.length) continue;

        let remotoPorId;
        if (opts.pendingOnly) {
          const entradas = await Promise.all(localParaComparar.map(async obj => {
            const id = _storeRecordId(store, obj);
            const snap = await fb.getDoc(fb.doc(fb.collection(fb.db, table), String(id)));
            const remoto = snap && snap.exists && snap.exists() ? snap.data() : null;
            return [String(id), remoto];
          }));
          remotoPorId = new Map(entradas.filter(entry => entry[0] && entry[1]));
        } else {
          // A reconciliação após reconexão compara a colecção completa.
          const snap = await (fb.getDocsFromServer || fb.getDocs)(fb.collection(fb.db, table));
          remotoPorId = new Map((snap.docs || []).map(d => {
            const data = d.data ? d.data() : d;
            return [String(d.id || (data && data.id) || (data && data.k) || ''), data];
          }).filter(entry => entry[0]));
        }

        for (const obj of localParaComparar) {
          const id = _storeRecordId(store, obj);
          if (!id) continue;
          const remoto = remotoPorId.get(String(id));
          const pendente = !!obj._syncPending || _localWriteQueue.has(table + '/' + id);
          const localTsRaw = obj._updatedAt || obj.updatedAt || obj.updated_at || 0;
          const remoteTsRaw = remoto && (remoto._updatedAt || remoto.updatedAt || remoto.updated_at || 0);
          const localTs = typeof localTsRaw === 'number' ? localTsRaw : (Date.parse(localTsRaw) || 0);
          const remoteTs = typeof remoteTsRaw === 'number' ? remoteTsRaw : (Date.parse(remoteTsRaw) || 0);
          const localMaisRecente = !!remoto && localTs > remoteTs;
          if (remoto && _syncRecordsEqual(obj, remoto)) {
            _localWriteQueue.delete(table + '/' + id);
            if (pendente) await _clearLocalPending({ store, id: String(id), data: obj });
            continue;
          }
          if (remoto && !pendente && remoteTs >= localTs && !_syncRecordsEqual(obj, remoto)) {
            const servidorMaisRecente = { ...remoto, id: String(id) };
            if (store === 'cfg') servidorMaisRecente.k = String(id);
            await _dbPut(store, servidorMaisRecente);
            _invalidarCache(store);
            continue;
          }
          if (pendente || !remoto || localMaisRecente) {
            aEnviar.push({ store, table, id: String(id), data: obj });
          }
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }

      if (_isAdmin()) {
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
      const falhas = result.falhas.length;

      if (ss) ss.textContent = falhas
        ? '⚠️ ' + enviados + ' enviados; ' + falhas + ' lote(s) pendentes de nova tentativa.'
        : '✅ Sincronização concluída: ' + enviados + ' registo(s) enviados/verificados.';
      if (!opts.silent) {
        _toast(falhas
          ? '⚠️ ' + enviados + ' registos enviados. ' + falhas + ' lote(s) ficaram pendentes.'
          : '☁️ Sincronização concluída. ' + enviados + ' registo(s) enviados; ' + totalLocal + ' locais verificados.',
          falhas ? 'warning' : 'success', 6000);
      }
      _ultimaVerificacaoComparativa = Date.now();
      return { enviados, falhas, totalLocal, pendentes: aEnviar.length };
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
    if (_localWriteQueue.size) return true;
    const eliminacoes = await _dbAll('sync_deletions').catch(() => []);
    if ((eliminacoes || []).length) return true;
    for (const store of Object.keys(_STORE_TO_TABLE)) {
      const rows = await _dbAll(store);
      if ((rows || []).some(obj => obj && obj._syncPending && _canSyncStore(store, obj))) return true;
    }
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
    console.log('[SGE-SYNC] Rede restaurada — a validar segurança e retomar sincronização…');
    _resetGenerationCheckedAt = 0;
    clearTimeout(_tentativaReconexao);
    _tentativaReconexao = setTimeout(async () => {
      const generationReady = await _ensureResetGeneration();
      if (!generationReady) return;
      if (!_inicializado) {
        await _arrancar();
        return;
      }
      _iniciarTodosListeners();
      if (_getAutoSyncIntervalMs() <= 0) {
        console.log('[SGE-SYNC] Sincronização automática desligada; alterações locais mantidas pendentes.');
        return;
      }
      _ultimaSyncCompleta = 0;
      await _flushPendingDeletes();
      await sincronizarTudo({ silent: true });
      await sincronizacaoInicial();
      await _flushPendingDeletes();
    }, _RECONEXAO_DELAY);
  });

  // Re-sincronizar após login (throttle resetado — login é sempre uma sessão nova)
  window.addEventListener('sge-login-ok', () => {
    _inicializado = false; _prevCountPendentes = -1;
    _ultimaSyncCompleta = 0;
    setTimeout(async () => {
      const autoSyncActiva = _getAutoSyncIntervalMs() > 0;
      await sincronizacaoInicial();
      _iniciarTodosListeners();
      if (autoSyncActiva) await sincronizarTudo({ silent: true });
    }, 1500);
  });

  async function prepararRestauro() {
    if (_restauroEmCurso) throw new Error('Já existe um restauro em preparação neste dispositivo.');
    if (!_isOnline() || !_currentUser()) throw new Error('O restauro exige ligação à Internet e sessão autenticada.');
    const syncResult = await sincronizarTudo({ silent: true });
    if (syncResult?.offline || syncResult?.blocked || Number(syncResult?.falhas || 0) > 0) {
      throw new Error('Não foi possível concluir a sincronização prévia. Resolva as pendências locais antes de restaurar.');
    }
    const deletions = await _flushPendingDeletes();
    const writes = await _flushLocalWriteQueue(true);
    if (Number(deletions?.falhas || 0) > 0 || (writes?.falhas || []).length) {
      throw new Error('Existem alterações locais que não puderam ser enviadas ao Supabase.');
    }
    if (await temAlteracoesPendentes()) {
      throw new Error('Ainda existem alterações locais pendentes. O restauro foi interrompido para não perder dados.');
    }
    const deadline = Date.now() + 30000;
    while ((_syncEmCurso || _fullSyncPromise || _localWriteFlush) && Date.now() < deadline) {
      if (_fullSyncPromise) await _fullSyncPromise.catch(() => {});
      if (_localWriteFlush) await _localWriteFlush.catch(() => {});
      if (_syncEmCurso) await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (_syncEmCurso || _fullSyncPromise || _localWriteFlush) {
      throw new Error('A sincronização ainda está activa. Tente novamente quando terminar.');
    }
    _restauroEmCurso = true;
    clearTimeout(_localWriteTimer);
    clearTimeout(_deleteFlushTimer);
    _pararTodosListeners();
    return true;
  }

  async function cancelarRestauro() {
    if (!_restauroEmCurso) return false;
    _restauroEmCurso = false;
    _inicializado = false;
    _prevCountPendentes = -1;
    _pararTodosListeners();
    await _arrancar();
    return true;
  }

  async function finalizarRestauro(anoLectivo) {
    clearTimeout(_localWriteTimer);
    clearTimeout(_deleteFlushTimer);
    _pararTodosListeners();
    const db = typeof window.ensureDB === 'function' ? await window.ensureDB() : null;
    if (!db) throw new Error('Não foi possível abrir a base local para actualizar a cache após o restauro.');
    const stores = Object.keys(_STORE_TO_TABLE).concat(['sync_deletions'])
      .filter(name => db.objectStoreNames.contains(name));
    if (stores.length) {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        stores.forEach(name => tx.objectStore(name).clear());
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Falha ao limpar a cache local.'));
        tx.onabort = () => reject(tx.error || new Error('A limpeza da cache local foi interrompida.'));
      });
    }
    _localWriteQueue.clear();
    try {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (key && key.startsWith('sge_sync_pending_')) localStorage.removeItem(key);
      }
      ['sge_adm_permissoes_tabs_acesso','sge_adm_permissoes_tabs_edicao','sge_adm_permissoes_btns']
        .forEach(key => localStorage.removeItem(key));
    } catch (error) {
      console.warn('[SGE-SYNC] Não foi possível limpar todas as preferências locais após o restauro:', error);
    }
    if (window.S && anoLectivo) window.S.ano = String(anoLectivo);
    _ultimaSyncCompleta = 0;
    _ultimaVerificacaoComparativa = 0;
    _resetGenerationCheckedAt = 0;
    _prevCountPendentes = -1;
    _restauroRecarregarStores = true;
    _inicializado = false;
    _restauroEmCurso = false;
    await _arrancar();
    return true;
  }

  // ── API Pública ───────────────────────────────────────────────────
  window.SGESync = {
    iniciar: async function () {
      if (_restauroEmCurso) return false;
      _inicializado = false; _prevCountPendentes = -1;
      _pararTodosListeners();
      await _arrancar();
    },
    parar: function () {
      _inicializado = false; _prevCountPendentes = -1;
      _pararTodosListeners();
      console.log('[SGE-SYNC] Listeners parados (logout).');
    },
    sincronizarAgora: sincronizacaoInicial,
    sincronizarTudo,
    temAlteracoesPendentes,
    prepararGravacaoLocal: _prepareLocalWrite,
    registarAlteracao: _registerLocalWrite,
    registarConfigPendente,
    registarEliminacao,
    flushPendentes: async function (silent) {
      const eliminacoes = await _flushPendingDeletes();
      const alteracoes = await _flushLocalWriteQueue(silent);
      return { eliminacoes, alteracoes };
    },
    flushEliminacoes: _flushPendingDeletes,
    reiniciarListeners: function () { if (_restauroEmCurso) return; _pararTodosListeners(); _iniciarTodosListeners(); },
    estaActivo: () => _inicializado,
    aplicarInsignia: _aplicarInsignia,
    prepararRestauro,
    cancelarRestauro,
    finalizarRestauro,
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
