/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — DATA MANAGER v1.0
 * Ficheiro: js/data-manager.js
 *
 * CARREGAR: DEPOIS de sge-cache.js e ANTES de app.js
 * (ver ordem no index.html)
 *
 * OBJECTIVO — Fase 2 da análise técnica (Secção 6):
 *   Centralizar todo o acesso a dados (IndexedDB + Supabase Realtime)
 *   numa fonte única. A UI nunca acede à BD directamente — subscreve
 *   eventos e chama helpers de consulta.
 *
 * ARQUITECTURA:
 *
 *   ┌─────────────────────────────────────────────────────────────┐
 *   │  IndexedDB / Supabase  ←→  DataManager._store  ←→  UI      │
 *   │                              (Map em memória)               │
 *   │   sge-sync.js (Realtime)  →  onSupabaseChange()             │
 *   │   app.js (dbPut/dbDel)    →  invalidar() + recarregar       │
 *   └─────────────────────────────────────────────────────────────┘
 *
 * EVENTOS EMITIDOS (window.dispatchEvent):
 *   'data:ready'            — store carregado após login
 *   'data:alunos:changed'   — alunos actualizados no store
 *   'data:notas:changed'    — notas actualizadas no store
 *   'data:cfg:changed'      — configurações actualizadas
 *
 * API PÚBLICA (window.DataManager):
 *   .init()                          — carregar dados do IDB para o store
 *   .getAlunos(filtro?)              — Array de alunos (filtrado, ordenado)
 *   .getAlunoById(id)                — aluno ou null
 *   .getNotas(filtro?)               — Array de notas
 *   .getNotasByAluno(alunoId)        — Array de notas de um aluno
 *   .getNotasMap()                   — Map<notaKey, nota> para lookups O(1)
 *   .calcSituacao(aluno)             — string de situação (síncrono, usa store)
 *   .calcMediaGeral(aluno)           — número ou null
 *   .getEstatisticas(filtro?)        — objecto com KPIs calculados
 *   .onSupabaseChange(col, payload)  — chamado pelo sge-sync.js em tempo real
 *   .invalidar(tipo?)                — limpar store (alunos|notas|tudo)
 *   .estaCarregado()                 — boolean
 *
 * INTEGRAÇÃO COM MÓDULOS EXISTENTES:
 *   - app.js:            DataManager.init() é chamado após sge-login-ok.
 *                        _invalidarCache() é envolvido para propagar aqui.
 *   - sge-sync.js:       onSnapshot handlers chamam DataManager.onSupabaseChange()
 *                        para manter o store actualizado sem re-fetch ao IDB.
 *   - sge-perf2.js:      loadDados() e renderAlunos() são envoltos para usar
 *                        DataManager.getAlunos() em vez de getAllAlunosAno().
 *   - sge-performance.js: _buildAlunosIndex() usa o store em vez de re-fetchar.
 *
 * ══════════════════════════════════════════════════════════════════
 */

(function (global) {
  'use strict';

  // ================================================================
  // STORE INTERNO
  // ================================================================

  const _store = {
    alunos : new Map(),   // Map<id, aluno>
    notas  : new Map(),   // Map<notaKey, nota>
    _ano   : null,        // ano lectivo activo quando o store foi carregado
    _ready : false,       // true após init() completar com sucesso
    _loading: false       // true enquanto init() está em curso
  };

  // Cache do Map de notas (invalidado sempre que notas mudam)
  let _notasMapCache    = null;
  let _notasMapCacheDirty = true;

  // ================================================================
  // HELPERS INTERNOS
  // ================================================================

  function _anoActivo() {
    return (global.S && global.S.ano)
      ? global.S.ano
      : (_store._ano || '');
  }

  /** Delegar em funções do app.js quando disponíveis, com fallbacks seguros */
  function _discs(aluno) {
    return typeof global.discs === 'function'
      ? global.discs(aluno)
      : (aluno.disciplinas || []);
  }

  function _calcMFD(t1, t2, t3) {
    return typeof global.calcMFD === 'function'
      ? global.calcMFD(t1, t2, t3)
      : null;
  }

  function _calcNotaFinalEJA(nota, mfd) {
    return typeof global.calcNotaFinalEJA === 'function'
      ? global.calcNotaFinalEJA(nota, mfd)
      : mfd;
  }

  function _getN_map(notasMap, aid, disc, ano) {
    return typeof global.getN_map === 'function'
      ? global.getN_map(notasMap, aid, disc, ano)
      : { mt1: null, mt2: null, mt3: null, mac1: null, npt1: null,
          mac2: null, npt2: null, mac3: null, npt3: null, ne: null, rec: null };
  }

  function _emit(eventName, detail) {
    try {
      global.dispatchEvent(new CustomEvent(eventName, detail ? { detail } : undefined));
    } catch (e) {}
  }

  function _log(msg) {
    console.log('[DataManager] ' + msg);
  }

  // ================================================================
  // INIT — Carregar dados do IDB para o store em memória
  // ================================================================

  /**
   * Carrega alunos e notas do IndexedDB para o store.
   * Chamado automaticamente após 'sge-login-ok'.
   * Pode ser chamado novamente após mudança de ano lectivo.
   */
  async function init() {
    if (_store._loading) return;
    _store._loading = true;
    _store._ready   = false;

    const ano = _anoActivo();
    _store._ano = ano;

    try {
      const dbAll = (global._sgeInternal && global._sgeInternal.getDbAll())
        || global.dbAll;

      if (typeof dbAll !== 'function') {
        _log('⚠️ dbAll não disponível — a aguardar app.js');
        _store._loading = false;
        return;
      }

      _log('A carregar dados do IDB para o store (ano: ' + (ano || 'todos') + ')...');

      // Carregar em paralelo — mais rápido que sequencial
      const [rawAlunos, rawNotas] = await Promise.all([
        dbAll('alunos').catch(() => []),
        dbAll('notas').catch(() => [])
      ]);

      // Filtrar por ano activo e indexar por id
      _store.alunos.clear();
      (rawAlunos || []).forEach(a => {
        if (a && a.id && (!ano || a.anoLectivo === ano)) {
          _store.alunos.set(a.id, a);
        }
      });

      _store.notas.clear();
      (rawNotas || []).forEach(n => {
        if (n && n.id && (!ano || n.anoLectivo === ano)) {
          _store.notas.set(n.id, n);
        }
      });

      _notasMapCacheDirty = true;

      _store._ready   = true;
      _store._loading = false;

      _log('✅ Store pronto | alunos: ' + _store.alunos.size + ' | notas: ' + _store.notas.size);
      _emit('data:ready', { ano });

    } catch (e) {
      _log('❌ Erro ao carregar store: ' + e.message);
      _store._loading = false;
    }
  }

  // ================================================================
  // CONSULTAS — API pública de leitura
  // ================================================================

  /**
   * Devolve array de alunos, filtrado e ordenado A-Z por nome.
   *
   * filtro: {
   *   classe?  : string
   *   turma?   : string
   *   periodo? : string
   *   search?  : string   — pesquisa por nome ou número de processo
   *   semTurma?: boolean  — se true, só alunos sem turma
   * }
   */
  function ordenarLista(lista) {
    return typeof global.sgeOrdenarAlunosPorLista === 'function' ? global.sgeOrdenarAlunosPorLista(lista) : lista;
  }

  function getAlunos(filtro) {
    let lista = [..._store.alunos.values()];
    if (!filtro) return ordenarLista(lista);

    if (filtro.classe)  lista = lista.filter(a => a.classe  === filtro.classe);
    if (filtro.turma)   lista = lista.filter(a => a.turma   === filtro.turma);
    if (filtro.periodo) lista = lista.filter(a => a.periodo === filtro.periodo);
    if (filtro.semTurma) lista = lista.filter(a => !a.turma);

    if (filtro.search) {
      const q = filtro.search.toLowerCase();
      lista = lista.filter(a =>
        (a.nome     || '').toLowerCase().includes(q) ||
        (a.processo || '').toString().includes(q)
      );
    }

    return ordenarLista(lista);
  }

  /** Devolve um aluno por ID, ou null */
  function getAlunoById(id) {
    return _store.alunos.get(id) || null;
  }

  /**
   * Devolve array de notas, com filtro opcional.
   *
   * filtro: {
   *   alunoId?    : string
   *   disciplina? : string
   *   turma?      : string   — filtra pelos alunos desta turma
   *   classe?     : string
   * }
   */
  function getNotas(filtro) {
    let lista = [..._store.notas.values()];
    if (!filtro) return lista;

    if (filtro.alunoId)    lista = lista.filter(n => n.alunoId    === filtro.alunoId);
    if (filtro.disciplina) lista = lista.filter(n => n.disciplina === filtro.disciplina);

    if (filtro.turma || filtro.classe) {
      // Lookup de alunos para filtrar por turma/classe
      lista = lista.filter(n => {
        const aluno = _store.alunos.get(n.alunoId);
        if (!aluno) return false;
        if (filtro.classe && aluno.classe !== filtro.classe) return false;
        if (filtro.turma  && aluno.turma  !== filtro.turma)  return false;
        return true;
      });
    }

    return lista;
  }

  /** Devolve notas de um aluno específico */
  function getNotasByAluno(alunoId) {
    return getNotas({ alunoId });
  }

  /**
   * Devolve Map<notaKey, nota> para lookups O(1).
   * O Map é reconstruído apenas quando as notas mudam (_notasMapCacheDirty).
   * Compatível com getN_map() do app.js.
   */
  function getNotasMap() {
    if (!_notasMapCacheDirty && _notasMapCache) return _notasMapCache;
    _notasMapCache = new Map(_store.notas); // já é Map<notaKey, nota>
    _notasMapCacheDirty = false;
    return _notasMapCache;
  }

  // ================================================================
  // CÁLCULOS DE NEGÓCIO — síncronos, usam o store em memória
  // ================================================================

  /**
   * Calcula a situação de um aluno (Transita / Não Transita / Apto/a / etc.)
   * Versão síncrona que usa o store em vez de fazer queries à BD.
   */
  function calcSituacao(aluno) {
    if (!aluno) return '—';
    if (aluno._desistidoTri) return 'Desistido/a';

    const ano = _anoActivo();
    const dd  = _discs(aluno);
    const notasMap = getNotasMap();
    const isExame  = aluno.classe === '9' || aluno.classe === 'EJA2';

    // Heurística de desistido: >= 5 disciplinas sem nota em algum trimestre
    for (let t = 1; t <= 3; t++) {
      let sem = 0;
      dd.forEach(d => {
        const n = _getN_map(notasMap, aluno.id, d, ano);
        if (n['mt' + t] === null && n['mac' + t] === null) sem++;
      });
      if (sem >= 5) return 'Desistido/a';
    }

    let neg = 0, semNota = 0;
    dd.forEach(d => {
      const n   = _getN_map(notasMap, aluno.id, d, ano);
      const mfd = _calcMFD(n.mt1, n.mt2, n.mt3);
      if (mfd === null) { semNota++; neg++; return; }
      const mark = isExame ? _calcNotaFinalEJA(n, mfd) : mfd;
      if (mark === null || Math.round(mark) < 10) neg++;
    });

    if (semNota >= dd.length) return 'Desistido/a';
    if (neg > 0) return isExame ? 'Não Apto/a' : 'Não Transita';
    return isExame ? 'Apto/a' : 'Transita';
  }

  /**
   * Calcula a média geral de um aluno a partir do store.
   * Devolve número arredondado a 2 casas ou null se sem notas.
   */
  function calcMediaGeral(aluno) {
    if (!aluno) return null;

    const ano = _anoActivo();
    const dd  = _discs(aluno);
    const notasMap = getNotasMap();
    const isExame  = aluno.classe === '9' || aluno.classe === 'EJA2';

    let tot = 0, count = 0;
    dd.forEach(d => {
      const n   = _getN_map(notasMap, aluno.id, d, ano);
      const mfd = _calcMFD(n.mt1, n.mt2, n.mt3);
      if (mfd === null) return;
      const mark = isExame ? _calcNotaFinalEJA(n, mfd) : mfd;
      if (mark !== null) { tot += mark; count++; }
    });

    if (count === 0) return null;
    return Math.round(tot / count * 100) / 100;
  }

  /**
   * Calcula KPIs de estatística para um subconjunto de alunos.
   *
   * filtro: { classe?, turma?, trimestre? }
   * Retorna: { total, masc, fem, aprovados, reprovados, desistidos,
   *            taxaAprovacao, mediaGeral, discStats: Map<disc, {media, neg}> }
   */
  function getEstatisticas(filtro) {
    filtro = filtro || {};
    const alunos = getAlunos({
      classe: filtro.classe,
      turma:  filtro.turma
    }).filter(a => a.turma); // só alunos com turma

    const ano      = _anoActivo();
    const notasMap = getNotasMap();

    let total = 0, masc = 0, fem = 0;
    let aprovados = 0, reprovados = 0, desistidos = 0;
    let somaMedias = 0, countMedias = 0;
    const discTotais = new Map(); // disc → { soma, count, neg }

    for (const a of alunos) {
      total++;
      if (a.sexo === 'M') masc++; else fem++;

      const sit = calcSituacao(a);
      if (sit === 'Desistido/a')                          desistidos++;
      else if (sit === 'Transita' || sit === 'Apto/a')    aprovados++;
      else                                                 reprovados++;

      const media = calcMediaGeral(a);
      if (media !== null) { somaMedias += media; countMedias++; }

      // Estatísticas por disciplina
      if (filtro.trimestre) {
        // Só um trimestre específico
        const t = filtro.trimestre;
        _discs(a).forEach(d => {
          const n = _getN_map(notasMap, a.id, d, ano);
          const mt = n['mt' + t];
          if (!discTotais.has(d)) discTotais.set(d, { soma: 0, count: 0, neg: 0 });
          const ds = discTotais.get(d);
          if (mt !== null) {
            ds.soma += parseFloat(mt); ds.count++;
            if (Math.round(parseFloat(mt)) < 10) ds.neg++;
          }
        });
      } else {
        // MFD de todos os trimestres
        _discs(a).forEach(d => {
          const n   = _getN_map(notasMap, a.id, d, ano);
          const mfd = _calcMFD(n.mt1, n.mt2, n.mt3);
          if (!discTotais.has(d)) discTotais.set(d, { soma: 0, count: 0, neg: 0 });
          const ds = discTotais.get(d);
          if (mfd !== null) {
            ds.soma += mfd; ds.count++;
            if (Math.round(mfd) < 10) ds.neg++;
          }
        });
      }
    }

    // Médias por disciplina
    const discStats = new Map();
    discTotais.forEach((v, d) => {
      discStats.set(d, {
        media: v.count > 0 ? Math.round(v.soma / v.count * 100) / 100 : null,
        neg:   v.neg,
        count: v.count
      });
    });

    return {
      total, masc, fem,
      aprovados, reprovados, desistidos,
      taxaAprovacao: total > 0 ? Math.round(aprovados / total * 100) : 0,
      mediaGeral: countMedias > 0 ? Math.round(somaMedias / countMedias * 100) / 100 : null,
      discStats
    };
  }

  // ================================================================
  // ACTUALIZAÇÃO DO STORE — Realtime + IDB writes
  // ================================================================

  /**
   * Chamado pelo sge-sync.js quando o Supabase emite um evento.
   * Actualiza o store em memória SEM ir ao IDB (zero latência).
   *
   * col     : 'alunos' | 'notas'
   * payload : { type: 'added'|'modified'|'removed', new: {...}, old: {...} }
   */
  function onSupabaseChange(col, payload) {
    if (!payload) return;

    const ano = _anoActivo();

    if (col === 'alunos') {
      const data = payload.new || payload;
      const id   = data && data.id;
      if (!id) return;

      if (payload.type === 'removed') {
        _store.alunos.delete(id);
      } else {
        // Só guardar no store se for do ano activo (ou sem filtro de ano)
        if (!ano || data.anoLectivo === ano) {
          _store.alunos.set(id, data);
        }
      }
      _emit('data:alunos:changed', { type: payload.type, id });

    } else if (col === 'notas') {
      const data = payload.new || payload;
      const id   = data && data.id;
      if (!id) return;

      if (payload.type === 'removed') {
        _store.notas.delete(id);
      } else {
        if (!ano || data.anoLectivo === ano) {
          _store.notas.set(id, data);
        }
      }
      _notasMapCacheDirty = true;
      _emit('data:notas:changed', { type: payload.type, id });

    } else if (col === 'cfg') {
      _emit('data:cfg:changed', { payload });
    }
  }

  /**
   * Invalida e re-carrega o store.
   * tipo: 'alunos' | 'notas' | undefined (tudo)
   */
  function invalidar(tipo) {
    if (!tipo || tipo === 'alunos') _store.alunos.clear();
    if (!tipo || tipo === 'notas')  { _store.notas.clear(); _notasMapCacheDirty = true; }
    _store._ready = false;

    // Re-carregar apenas se já foi inicializado uma vez
    if (_store._ano !== null) {
      scheduleRender('DataManager:reload', init, 200);
    }
  }

  /** Devolve true se o store foi carregado com sucesso */
  function estaCarregado() { return _store._ready; }

  /** Diagnóstico via consola */
  function relatorio() {
    console.group('[DataManager] 📊 Estado do store');
    console.log('Pronto:', _store._ready, '| A carregar:', _store._loading);
    console.log('Ano:', _store._ano);
    console.log('Alunos no store:', _store.alunos.size);
    console.log('Notas no store:', _store.notas.size);
    console.log('NotasMap cache dirty:', _notasMapCacheDirty);
    console.groupEnd();
  }

  // ================================================================
  // INTEGRAÇÃO COM app.js — envolver _invalidarCache
  // ================================================================

  function _instalarHookInvalidarCache() {
    const orig = global._invalidarCache;
    if (typeof orig !== 'function') {
      setTimeout(_instalarHookInvalidarCache, 200);
      return;
    }
    if (orig._dmPatched) return;

    global._invalidarCache = function (tipo) {
      orig.call(this, tipo);
      // Propagar ao DataManager sem re-fetch imediato
      // (o re-fetch acontece via scheduleRender com delay de 200ms)
      if (!tipo || tipo === 'alunos') _store.alunos.clear();
      if (!tipo || tipo === 'notas')  { _store.notas.clear(); _notasMapCacheDirty = true; }
      if (_store._ready) {
        _store._ready = false;
        scheduleRender('DataManager:reload', init, 200);
      }
    };
    global._invalidarCache._dmPatched = true;
    global._invalidarCache._dcPatched = orig._dcPatched; // preservar flag do sge-cache.js
    _log('✅ Hook _invalidarCache instalado.');
  }

  // ================================================================
  // INTEGRAÇÃO COM sge-sync.js — interceptar onSnapshot handlers
  // ================================================================
  //
  // O sge-sync.js tem listeners próprios que já chamam _dbPut e
  // _invalidarCache. Em vez de duplicar listeners, envolvemos a
  // função _recarregarTabAtiva para que, além de chamar loadAlunos()
  // etc., o store seja actualizado primeiro.
  //
  // Para alunos e notas, o caminho mais limpo é envolver _dbPut:
  // cada vez que o sge-sync.js guarda um aluno/nota no IDB,
  // actualizamos também o store em memória (zero IDB round-trip).

  function _instalarHookDbPut() {
    const origDbPut = global.dbPut;
    if (typeof origDbPut !== 'function') {
      setTimeout(_instalarHookDbPut, 300);
      return;
    }
    if (origDbPut._dmPatched) return;

    global.dbPut = async function (store, obj) {
      const result = await origDbPut.call(this, store, obj);
      // Actualizar o store em memória imediatamente
      const ano = _anoActivo();
      if (store === 'alunos' && obj && obj.id) {
        if (!ano || obj.anoLectivo === ano) {
          _store.alunos.set(obj.id, obj);
          _emit('data:alunos:changed', { type: 'modified', id: obj.id });
        }
      } else if (store === 'notas' && obj && obj.id) {
        if (!ano || obj.anoLectivo === ano) {
          _store.notas.set(obj.id, obj);
          _notasMapCacheDirty = true;
          _emit('data:notas:changed', { type: 'modified', id: obj.id });
        }
      }
      return result;
    };
    global.dbPut._dmPatched = true;
    _log('✅ Hook dbPut instalado — store actualizado em tempo real.');
  }

  function _instalarHookDbDel() {
    const origDbDel = global.dbDel;
    if (typeof origDbDel !== 'function') {
      setTimeout(_instalarHookDbDel, 300);
      return;
    }
    if (origDbDel._dmPatched) return;

    global.dbDel = async function (store, id) {
      const result = await origDbDel.call(this, store, id);
      if (store === 'alunos') {
        _store.alunos.delete(id);
        _emit('data:alunos:changed', { type: 'removed', id });
      } else if (store === 'notas') {
        _store.notas.delete(id);
        _notasMapCacheDirty = true;
        _emit('data:notas:changed', { type: 'removed', id });
      }
      return result;
    };
    global.dbDel._dmPatched = true;
    _log('✅ Hook dbDel instalado — remoções reflectidas no store.');
  }

  // ================================================================
  // INTEGRAÇÃO COM UI — loadAlunos reactivo
  // ================================================================
  //
  // Quando os dados mudam (data:alunos:changed / data:notas:changed),
  // re-renderizar a aba activa via scheduleRender — exactamente como
  // descrito na Secção 6.2 da análise técnica.
  // Cada listener usa scheduleRender para que eventos em rajada
  // resultem num único render por ciclo.

  function _instalarListenersReactivos() {
    global.addEventListener('data:alunos:changed', () => {
      const tab = _tabActiva();
      if (tab === 'alunos' || tab === 'dashboard') {
        scheduleRender('ui:loadAlunos', () => {
          if (typeof global.loadAlunos === 'function') global.loadAlunos();
        }, 80);
      }
    });

    global.addEventListener('data:notas:changed', () => {
      const tab = _tabActiva();
      const tabsNotas = ['alunos','dados','minipautas','pautastrim','pautageral','conselho','estatistica','boletim','dashboard'];
      if (tabsNotas.includes(tab)) {
        scheduleRender('ui:reload-notas-' + tab, () => {
          const fnMap = {
            alunos:      'loadAlunos',
            dados:       'loadDados',
            minipautas:  'loadMP',
            pautastrim:  'loadPT',
            pautageral:  'loadPG',
            conselho:    'loadConselho',
            estatistica: 'loadEst',
            boletim:     'loadBol',
            dashboard:   'loadDash'
          };
          const fn = fnMap[tab];
          if (fn && typeof global[fn] === 'function') global[fn]();
        }, 120);
      }
    });

    global.addEventListener('data:cfg:changed', () => {
      scheduleRender('ui:applySettings', () => {
        if (typeof global.applySettings === 'function') global.applySettings();
      }, 50);
    });

    _log('✅ Listeners reactivos instalados (data:*:changed → scheduleRender).');
  }

  function _tabActiva() {
    const p = document.querySelector('.tab-pane.active');
    return p ? p.id.replace('tab-', '') : '';
  }

  // ================================================================
  // INTEGRAÇÃO COM sge-sync.js — expor onSupabaseChange
  // ================================================================
  //
  // O sge-sync.js chama _recarregarTabAtiva() após cada evento
  // de Realtime. Ao expor DataManager.onSupabaseChange(), permitimos
  // que o sge-sync.js actualize o store ANTES de chamar a UI.
  // O hook abaixo envolve os listeners internos do sge-sync.js
  // de forma não-intrusiva: interceptamos _dbPut (já feito acima),
  // pelo que o store fica actualizado automaticamente sem modificar
  // o sge-sync.js.

  // ================================================================
  // API PÚBLICA
  // ================================================================

  global.DataManager = {
    init,
    getAlunos,
    getAlunoById,
    getNotas,
    getNotasByAluno,
    getNotasMap,
    calcSituacao,
    calcMediaGeral,
    getEstatisticas,
    onSupabaseChange,
    invalidar,
    estaCarregado,
    relatorio,
    // Acesso directo ao store para módulos avançados (leitura apenas)
    _store: Object.freeze({
      getAlunos : () => _store.alunos,
      getNotas  : () => _store.notas,
      getAno    : () => _store._ano
    })
  };

  // ================================================================
  // INICIALIZAÇÃO
  // ================================================================

  function _arrancar() {
    // Instalar hooks assim que as funções base do app.js estiverem disponíveis
    _instalarHookInvalidarCache();
    _instalarHookDbPut();
    _instalarHookDbDel();
    _instalarListenersReactivos();
  }

  // Inicializar o store após login
  global.addEventListener('sge-login-ok', () => {
    // Pequeno delay para garantir que app.js terminou de configurar S e IDB
    setTimeout(async () => {
      await init();
    }, 500);
  });

  // Re-inicializar após mudança de ano lectivo
  global.addEventListener('sge-ano-changed', async () => {
    _store._ano = null;
    await init();
  });

  // Instalar hooks após DOM estar pronto
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _arrancar);
  } else {
    setTimeout(_arrancar, 0);
  }

  _log('Módulo carregado — aguarda sge-login-ok para carregar store.');

})(window);
