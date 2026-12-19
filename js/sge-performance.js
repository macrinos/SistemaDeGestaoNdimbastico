/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — MÓDULO DE PERFORMANCE v3.0
 * Ficheiro: js/sge-performance.js
 *
 * Carregar DEPOIS de app.js.
 *
 * P1 — Scroll infinito (Intersection Observer) em vez de virtual scroll puro
 *       → renderiza 50 linhas de início, carrega +50 ao chegar ao fim
 * P2 — Paginação inteligente já no supabase-init.js (chunk 500/2000)
 * P3 — DocumentFragment em vez de innerHTML += em novos renders
 * P4 — Debounce nos listeners realtime (já no sge-sync.js)
 * P5 — Store central em memória (TTL 15s, separado da UI)
 * P6 — Widget de status de sincronização com etapas visuais (NOVO v3.0)
 * ══════════════════════════════════════════════════════════════════
 */

(function _sgePerf() {
  'use strict';

  // ══════════════════════════════════════════════════════════════════
  // P5 — STORE CENTRAL EM MEMÓRIA
  // ══════════════════════════════════════════════════════════════════

  const _store = {
    alunos:    [],
    notas:     [],
    _tsAlunos: 0,
    _tsNotas:  0,
    TTL: 15000
  };

  function _invalidarStore(tipo) {
    if (!tipo || tipo === 'alunos') { _store.alunos = []; _store._tsAlunos = 0; }
    if (!tipo || tipo === 'notas')  { _store.notas  = []; _store._tsNotas  = 0; }
  }
  window._perfInvalidarStore = _invalidarStore;

  const _origInvalidar = window._invalidarCache;
  if (_origInvalidar && !_origInvalidar._perfPatched) {
    window._invalidarCache = function (tipo) {
      _origInvalidar(tipo);
      _invalidarStore(tipo);
    };
    window._invalidarCache._perfPatched = true;
  }

  window._perfRelatorio = function () {
    console.group('[SGE-PERF] 📊 Performance Report');
    console.log('Alunos em store:', _store.alunos.length,
                '| idade cache:', Math.round((Date.now() - _store._tsAlunos) / 1000) + 's');
    console.log('Notas em store:', _store.notas.length);
    console.log('Lista filtrada:', (window._alListaFiltrada || []).length);
    console.log('Infinite scroll activo:', !!_isState);
    console.groupEnd();
  };

  // ══════════════════════════════════════════════════════════════════
  // P4 — DEBOUNCE NAS FUNÇÕES DE RENDER
  // ══════════════════════════════════════════════════════════════════

  const _dMap = {};
  function _debounce(key, fn, ms) {
    clearTimeout(_dMap[key]);
    _dMap[key] = setTimeout(fn, ms || 130);
  }
  window._perfDebounce = _debounce;

  function _patchDebounce() {
    ['loadAlunos','loadMP','loadPT','loadPG','loadEst','loadDash'].forEach((name, idx) => {
      const orig = window[name];
      if (!orig || orig._dPerfPatched) return;
      const delay = 130 + idx * 20;
      window[name] = function (...args) {
        // Usar scheduleRender (sge-perf2) se disponível; caso contrário _debounce local
        if (typeof window.scheduleRender === 'function') {
          window.scheduleRender('perf:' + name, () => orig.apply(this, args), delay);
        } else {
          _debounce('fn-' + name, () => orig.apply(this, args), delay);
        }
      };
      window[name]._dPerfPatched = true;
    });
  }

  // ══════════════════════════════════════════════════════════════════
  // P6 — WIDGET DE STATUS DE SINCRONIZAÇÃO (NOVO v3.0)
  // Mostra o progresso da sincronização em tempo real numa barra
  // discreta com etapas animadas.
  // ══════════════════════════════════════════════════════════════════

  /**
   * Cria o widget de status de sincronização e injeta-o no DOM.
   * O elemento tem id="sync-status" (referenciado pelo sge-sync.js).
   * Aparece durante o processo e some após conclusão.
   */
  function _criarSyncStatusWidget() {
    // Evitar duplicados
    if (document.getElementById('sync-status-wrap')) return;

    const wrap = document.createElement('div');
    wrap.id = 'sync-status-wrap';
    wrap.style.cssText = [
      'position:fixed',
      'bottom:14px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:9999',
      'background:rgba(15,23,42,.92)',
      'border:1px solid rgba(74,140,255,.25)',
      'border-radius:10px',
      'padding:7px 16px',
      'display:flex',
      'align-items:center',
      'gap:10px',
      'font-family:Outfit,system-ui,sans-serif',
      'font-size:12px',
      'min-width:260px',
      'max-width:90vw',
      'backdrop-filter:blur(8px)',
      'box-shadow:0 4px 20px rgba(0,0,0,.4)',
      'transition:opacity .4s,transform .4s',
      'pointer-events:none',
    ].join(';');

    // Animação de entrada
    wrap.style.opacity  = '0';
    wrap.style.transform = 'translateX(-50%) translateY(8px)';

    // Ícone de spinner animado
    const spinner = document.createElement('div');
    spinner.id = 'sync-spinner';
    spinner.style.cssText = [
      'width:14px','height:14px',
      'border:2px solid rgba(74,140,255,.3)',
      'border-top-color:#4a8cff',
      'border-radius:50%',
      'flex-shrink:0',
      'animation:sge-spin .7s linear infinite',
    ].join(';');

    // Texto de status (conteúdo gerado pelo sge-sync.js via _syncLog)
    const statusEl = document.createElement('div');
    statusEl.id = 'sync-status';
    statusEl.style.cssText = 'flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#94a3b8';
    statusEl.textContent = '⏳ A preparar sincronização...';

    wrap.appendChild(spinner);
    wrap.appendChild(statusEl);
    document.body.appendChild(wrap);

    // Injectar keyframe de spin
    if (!document.getElementById('sge-perf-kf')) {
      const kf = document.createElement('style');
      kf.id = 'sge-perf-kf';
      kf.textContent = `
        @keyframes sge-spin {
          to { transform: rotate(360deg); }
        }
        @keyframes sge-badge-pulse {
          0%,100% { transform: scale(1);   opacity: 1; }
          50%      { transform: scale(1.2); opacity: .8; }
        }
      `;
      document.head.appendChild(kf);
    }

    // Mostrar com animação
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        wrap.style.opacity   = '1';
        wrap.style.transform = 'translateX(-50%) translateY(0)';
      });
    });

    // Observer: quando o texto muda para "✅" ou "⚠️" → mudar estado visual
    _observarMudancaStatus(wrap, spinner, statusEl);
  }

  /**
   * Monitoriza o conteúdo de #sync-status para actualizar o spinner
   * e esconder o widget após conclusão/erro.
   */
  function _observarMudancaStatus(wrap, spinner, statusEl) {
    let _timerOcultar = null;

    const _verificar = () => {
      const txt = statusEl.textContent || '';
      const concluido = txt.startsWith('✅') || txt.startsWith('ℹ️');
      const erro      = txt.startsWith('⚠️');

      if (concluido || erro) {
        // Parar spinner, mostrar ícone de resultado
        spinner.style.animation = 'none';
        spinner.style.border    = 'none';
        spinner.textContent     = concluido ? '✅' : '⚠️';
        spinner.style.fontSize  = '14px';
        spinner.style.color     = concluido ? '#34d399' : '#fbbf24';

        // Ocultar automaticamente após 4s (sucesso) ou 6s (erro)
        clearTimeout(_timerOcultar);
        _timerOcultar = setTimeout(() => {
          wrap.style.opacity   = '0';
          wrap.style.transform = 'translateX(-50%) translateY(8px)';
        }, concluido ? 4000 : 6000);
      } else {
        // Em progresso — spinner animado
        clearTimeout(_timerOcultar);
        spinner.style.animation = 'sge-spin .7s linear infinite';
        spinner.style.border    = '2px solid rgba(74,140,255,.3)';
        spinner.style.borderTopColor = '#4a8cff';
        spinner.textContent     = '';
        spinner.style.fontSize  = '';
        spinner.style.color     = '';
        wrap.style.opacity   = '1';
        wrap.style.transform = 'translateX(-50%) translateY(0)';
      }
    };

    // MutationObserver para detectar mudanças no texto de status
    const obs = new MutationObserver(_verificar);
    obs.observe(statusEl, { childList: true, subtree: true, characterData: true });
  }

  // ══════════════════════════════════════════════════════════════════
  // P1 + P3 — SCROLL INFINITO COM INTERSECTION OBSERVER
  // ══════════════════════════════════════════════════════════════════

  const BATCH_SIZE = 50;
  const MIN_IS     = 80;
  let _isState     = null;

  function _destroyIS() {
    if (!_isState) return;
    try { _isState.observer.disconnect(); } catch(e) {}
    try { if (_isState.sentinel && _isState.sentinel.parentNode) _isState.sentinel.remove(); } catch(e) {}
    _isState = null;
  }

  function _buildFragment(items, startIdx, buildRow) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < items.length; i++) {
      try {
        const tr = buildRow(items[i], startIdx + i);
        if (tr) frag.appendChild(tr);
      } catch(e) {}
    }
    return frag;
  }

  function _criarScrollInfinito(tbody, lista, buildRow) {
    _destroyIS();

    if (lista.length <= MIN_IS) {
      const frag = _buildFragment(lista, 0, buildRow);
      tbody.textContent = '';
      tbody.appendChild(frag);
      return;
    }

    _isState = { lista, rendered: 0, tbody, buildRow, sentinel: null, observer: null, done: false };
    tbody.textContent = '';
    _renderNextBatch();
  }

  function _renderNextBatch() {
    if (!_isState || _isState.done) return;
    const { lista, rendered, tbody, buildRow } = _isState;
    const end   = Math.min(rendered + BATCH_SIZE, lista.length);
    const slice = lista.slice(rendered, end);
    const frag  = _buildFragment(slice, rendered, buildRow);
    tbody.appendChild(frag);
    _isState.rendered = end;
    if (end >= lista.length) { _isState.done = true; _removeSentinel(); return; }
    _colocarSentinela();
  }

  function _colocarSentinela() {
    if (!_isState) return;
    if (!_isState.sentinel) {
      const s = document.createElement('div');
      s.style.cssText = 'height:1px;width:100%;pointer-events:none;visibility:hidden';
      s.setAttribute('aria-hidden', 'true');
      s.id = 'sge-is-sentinel';
      _isState.sentinel = s;
    }
    const table = _isState.tbody.closest('table');
    const wrap  = (table && table.parentElement) || _isState.tbody.parentElement;
    if (wrap && !wrap.contains(_isState.sentinel)) wrap.appendChild(_isState.sentinel);
    if (!_isState.observer) {
      _isState.observer = new IntersectionObserver((entries) => {
        if (entries[0] && entries[0].isIntersecting) _renderNextBatch();
      }, { rootMargin: '200px' });
    }
    _isState.observer.observe(_isState.sentinel);
  }

  function _removeSentinel() {
    if (!_isState) return;
    if (_isState.observer) { _isState.observer.disconnect(); _isState.observer = null; }
    if (_isState.sentinel && _isState.sentinel.parentNode) _isState.sentinel.remove();
  }

  window._perfCriarScrollInfinito = _criarScrollInfinito;

  // ── Construtor de linha de aluno ──────────────────────────────────
  function _buildRowAluno(a, i) {
    const escH = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    let sit = a.situacao || 'Activo';

    if (typeof window._alGerarRow === 'function') {
      try {
        const html = window._alGerarRow(a, i);
        const tmp  = document.createElement('tbody');
        tmp.innerHTML = html;
        const tr = tmp.firstElementChild;
        if (tr) return tr;
      } catch(e) {}
    }

    const sitC = sit === 'Desistido' || sit === 'Desistida' ? 'color:#ef4444'
               : sit === 'Aprovado'  || sit === 'Aprovada'  ? 'color:#22c55e' : '';

    const tr = document.createElement('tr');
    tr.style.borderBottom = '1px solid var(--br)';
    tr.dataset.id = a.id;

    const cols = [
      { v: String(i + 1),                                              s: 'padding:6px 8px;text-align:center' },
      { v: escH(a.processo || ''),                                     s: 'padding:6px 8px' },
      { v: escH(a.nome || ''),                                         s: 'padding:6px 8px;font-weight:600' },
      { v: escH(a.sexo || ''),                                         s: 'padding:6px 8px' },
      { v: typeof window.idade === 'function' ? window.idade(a.dnasc) : (a.dnasc || '—'), s: 'padding:6px 8px' },
      { v: escH(typeof window.cls === 'function' ? window.cls(a.classe) : a.classe || ''), s: 'padding:6px 8px' },
      { v: escH(a.turma || ''),                                        s: 'padding:6px 8px' },
      { v: escH(a.periodo || ''),                                      s: 'padding:6px 8px' },
      { v: escH(sit),                                                  s: 'padding:6px 8px;' + sitC }
    ];

    cols.forEach(({ v, s }) => {
      const td = document.createElement('td');
      td.style.cssText = s;
      td.textContent = v;
      tr.appendChild(td);
    });

    const tdAct  = document.createElement('td');
    tdAct.style.padding = '6px 8px';

    const btnVer = document.createElement('button');
    btnVer.className   = 'btn btn-s btn-xs al-ver-btn';
    btnVer.textContent = '👁️';
    btnVer.style.marginRight = '3px';
    btnVer.onclick = () => { if (typeof window.verAluno === 'function') window.verAluno(a.id); };
    tdAct.appendChild(btnVer);

    if (window.currentUser && window.currentUser.role === 'admin') {
      const btnDel = document.createElement('button');
      btnDel.className   = 'btn btn-d btn-xs al-del-btn';
      btnDel.textContent = '🗑️';
      btnDel.onclick = () => { if (typeof window.apagarAluno === 'function') window.apagarAluno(a.id, a.nome); };
      tdAct.appendChild(btnDel);
    }

    tr.appendChild(tdAct);
    return tr;
  }

  // ── Patch do loadAlunos ───────────────────────────────────────────
  function _patchLoadAlunos() {
    const orig = window.loadAlunos;
    if (!orig || orig._isPerfPatched) return;

    window.loadAlunos = async function (...args) {
      await orig.apply(this, args);
      const lista = window._alListaFiltrada || [];
      if (lista.length <= MIN_IS) return;
      const tbody = document.getElementById('al-tbody');
      if (!tbody) return;
      _criarScrollInfinito(tbody, lista, _buildRowAluno);
    };

    window.loadAlunos._isPerfPatched = true;
    console.log('[SGE-PERF] ✅ loadAlunos com scroll infinito activado');
  }

  // ── Correcção do btn-salvar-def ───────────────────────────────────
  function _fixBtnSalvarDef() {
    window.addEventListener('sge-login-ok', () => {
      setTimeout(() => {
        const btn = document.getElementById('btn-salvar-def');
        if (!btn) return;
        const novo = btn.cloneNode(true);
        btn.parentNode.replaceChild(novo, btn);
        novo.addEventListener('click', () => {
          if (typeof window.saveSettings === 'function') window.saveSettings();
        });
      }, 800);
    });
  }

  // ══════════════════════════════════════════════════════════════════
  // INICIALIZAÇÃO
  // ══════════════════════════════════════════════════════════════════

  function _init() {
    _fixBtnSalvarDef();

    // Criar widget de sync logo que o DOM estiver pronto
    // (antes de qualquer sync, para estar disponível quando o sge-sync.js precisar)
    if (document.body) {
      _criarSyncStatusWidget();
    } else {
      document.addEventListener('DOMContentLoaded', _criarSyncStatusWidget, { once: true });
    }

    function _tryPatch() {
      if (typeof window.loadAlunos === 'function') {
        _patchDebounce();
        _patchLoadAlunos();
      } else {
        setTimeout(_tryPatch, 300);
      }
    }
    _tryPatch();

    window.addEventListener('sge-login-ok', () => {
      setTimeout(() => {
        _patchDebounce();
        _patchLoadAlunos();
        // Recriar widget se tiver sido removido
        if (!document.getElementById('sync-status-wrap')) _criarSyncStatusWidget();
      }, 500);
    });

    window.addEventListener('firebase-ready', () => {
      setTimeout(() => {
        _patchDebounce();
        _patchLoadAlunos();
      }, 800);
    }, { once: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _init, { once: true });
  } else {
    _init();
  }

  console.log('[SGE-PERF] Módulo de performance v3.0 carregado');

})();
