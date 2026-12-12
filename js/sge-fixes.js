/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — FIXES v1.0
 * Ficheiro: js/sge-fixes.js
 *
 * CARREGAR: DEPOIS de app.js e sge-perf2.js (último ou penúltimo)
 *
 * Corrige três problemas:
 *
 *  FIX 1 — XLSX não definido na migração Excel
 *    processarMigracaoXlsm() usa XLSX directamente sem garantir que a
 *    biblioteca está carregada. Envolvemos a função para chamar
 *    _carregarXLSX() antes de executar.
 *
 *  FIX 2 — Dashboard e estatísticas bloqueiam a UI
 *    renderDashCharts() e o loop de calcSit() em loadEst() correm na
 *    thread principal e congelam o browser com turmas grandes.
 *    Solução: adiar renderização dos gráficos com requestIdleCallback
 *    e substituir o await calcSit() por loop em loadEst por uma versão
 *    síncrona que usa o DataManager store (sem round-trips ao IDB).
 *
 *  FIX 3 — Re-fetch à BD em cada troca de aba
 *    loadDash() e loadEst() chamam getAllAlunosAno() / dbByIdx() mesmo
 *    quando os dados não mudaram desde a última renderização.
 *    Solução: cache de resultado de render por aba, com fingerprint dos
 *    dados. Se o fingerprint não mudou, reutiliza o resultado anterior
 *    sem tocar na BD.
 *
 * ══════════════════════════════════════════════════════════════════
 */

(function (global) {
  'use strict';

  // ================================================================
  // FIX 1 — XLSX lazy loading na migração Excel
  // ================================================================
  // processarMigracaoXlsm() está definida em app.js e usa XLSX.*
  // directamente. Como XLSX só é carregado sob demanda (sge-cache.js),
  // a primeira chamada falha com "XLSX is not defined".

  function _patchMigracaoXlsm() {
    if (typeof global.processarMigracaoXlsm !== 'function') return false;
    if (global.processarMigracaoXlsm._xlsxPatched) return true;

    const _orig = global.processarMigracaoXlsm;

    global.processarMigracaoXlsm = async function (file) {
      // Garantir XLSX antes de tudo
      if (typeof global.XLSX === 'undefined') {
        const toast = global.toast || function () {};
        toast('⏳ A carregar módulo Excel...', 'info', 2000);
        try {
          if (typeof global._carregarXLSX === 'function') {
            await global._carregarXLSX();
          } else {
            // Fallback: injectar directamente se sge-cache.js não estiver disponível
            await _loadScriptFallback(
              'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
            );
          }
        } catch (e) {
          toast('❌ Erro ao carregar módulo Excel. Verifique a ligação.', 'error');
          console.error('[SGE-FIXES] Erro ao carregar XLSX:', e);
          return;
        }
      }
      return _orig.call(this, file);
    };

    global.processarMigracaoXlsm._xlsxPatched = true;
    console.log('[SGE-FIXES] ✅ FIX 1: processarMigracaoXlsm com lazy loading XLSX.');
    return true;
  }

  // Também corrigir outros pontos que usam XLSX directamente
  // (exportação de lista, auditoria, etc.) — envolver _carregarXLSX()
  // antes de qualquer função que dependa de window.XLSX
  function _patchExportacoesXLSX() {
    const fnsXLSX = ['exportarListaExcel', 'exportarExcelAlunos', 'exportarDadosExcel',
                     'exportarAuditoria', 'exportarHistorico'];
    fnsXLSX.forEach(nome => {
      const orig = global[nome];
      if (typeof orig !== 'function' || orig._xlsxPatched) return;
      global[nome] = async function (...args) {
        if (typeof global.XLSX === 'undefined' && typeof global._carregarXLSX === 'function') {
          await global._carregarXLSX().catch(() => {});
        }
        return orig.apply(this, args);
      };
      global[nome]._xlsxPatched = true;
    });
  }

  function _loadScriptFallback(url) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url; s.async = true;
      const t = setTimeout(() => reject(new Error('Timeout')), 20000);
      s.onload  = () => { clearTimeout(t); resolve(); };
      s.onerror = () => { clearTimeout(t); reject(new Error('Erro ao carregar ' + url)); };
      document.head.appendChild(s);
    });
  }

  // ================================================================
  // FIX 3 — Cache de render por aba (evita re-fetch em cada troca)
  // ================================================================
  // Lógica: cada aba tem um "fingerprint" baseado no timestamp do último
  // dbPut/dbDel que afectou os seus dados. Se o fingerprint não mudou
  // desde o último render, a aba não é re-carregada.
  //
  // O DataManager já emite 'data:alunos:changed' e 'data:notas:changed'
  // — usamos esses eventos para invalidar o fingerprint das abas afectadas.

  const _tabCache = {
    // tab → { fingerprint: number, ts: number }
    dashboard:   { fp: 0, ts: 0 },
    alunos:      { fp: 0, ts: 0 },
    estatistica: { fp: 0, ts: 0 },
    minipautas:  { fp: 0, ts: 0 },
    pautastrim:  { fp: 0, ts: 0 },
    pautageral:  { fp: 0, ts: 0 },
    boletim:     { fp: 0, ts: 0 },
    dados:       { fp: 0, ts: 0 },
  };

  // Tempo mínimo entre re-renders forçados (30s) — alinhado com o throttle
  // de sincronização já existente em onLoad()
  const _MIN_RENDER_INTERVAL = 30000;

  // Fingerprint actual dos dados (incrementado em cada dbPut/dbDel)
  let _dataFp = Date.now();

  function _invalidarTabsAfectadas(tipo) {
    _dataFp = Date.now();
    if (!tipo || tipo === 'alunos') {
      ['dashboard','alunos','estatistica','dados'].forEach(t => {
        if (_tabCache[t]) _tabCache[t].fp = 0;
      });
    }
    if (!tipo || tipo === 'notas') {
      ['dashboard','estatistica','minipautas','pautastrim','pautageral','boletim'].forEach(t => {
        if (_tabCache[t]) _tabCache[t].fp = 0;
      });
    }
  }

  // Ouvir eventos do DataManager para invalidar cache das abas
  global.addEventListener('data:alunos:changed', () => _invalidarTabsAfectadas('alunos'));
  global.addEventListener('data:notas:changed',  () => _invalidarTabsAfectadas('notas'));

  /**
   * Verifica se uma aba precisa de ser re-renderizada.
   * Retorna true se precisar, false se o cache ainda for válido.
   */
  function _tabPrecisaRender(tabName) {
    const entry = _tabCache[tabName];
    if (!entry) return true; // aba desconhecida — sempre renderizar

    const agora = Date.now();
    // Renderizar se: fingerprint mudou OU passou tempo suficiente
    if (entry.fp !== _dataFp) return true;
    if (agora - entry.ts > _MIN_RENDER_INTERVAL) return true;
    return false;
  }

  /**
   * Marca uma aba como renderizada com o fingerprint actual.
   */
  function _marcarTabRenderizada(tabName) {
    if (_tabCache[tabName]) {
      _tabCache[tabName].fp = _dataFp;
      _tabCache[tabName].ts = Date.now();
    }
  }

  // Expor para uso em outros módulos (ex: sge-sync.js forçar re-render)
  global._sgeInvalidarTabCache = _invalidarTabsAfectadas;
  global._sgeTabPrecisaRender  = _tabPrecisaRender;

  // ================================================================
  // FIX 2 + 3 — Patch de _carregarTab: cache de aba + render diferido
  // ================================================================

  function _patchCarregarTab() {
    const orig = global._carregarTab;
    if (typeof orig !== 'function' || orig._fixPatched) return false;

    global._carregarTab = function (n) {
      // Para abas com cache, verificar se precisam re-render
      if (_tabCache[n] && !_tabPrecisaRender(n)) {
        console.log('[SGE-FIXES] ⚡ Aba "' + n + '" servida do cache (dados não mudaram).');
        return; // não re-renderizar
      }

      // Marcar como renderizada antes de chamar (evita renders duplos
      // se o evento data:*:changed chegar durante o render)
      _marcarTabRenderizada(n);

      // Delegar no original
      orig.call(this, n);
    };

    global._carregarTab._fixPatched = true;
    console.log('[SGE-FIXES] ✅ FIX 3: _carregarTab com cache de aba activo.');
    return true;
  }

  // ================================================================
  // FIX 2 — renderDashCharts com requestIdleCallback
  // ================================================================
  // renderDashCharts() constrói 4 Chart.js charts síncronamente.
  // Com muitos alunos, isto bloqueia a thread durante 200-500ms.
  // Solução: adiar a renderização dos gráficos para quando o browser
  // estiver inactivo, usando requestIdleCallback (ou setTimeout fallback).

  function _patchRenderDashCharts() {
    const orig = global.renderDashCharts;
    if (typeof orig !== 'function' || orig._fixPatched) return false;

    global.renderDashCharts = function (alunos, notas) {
      // Mostrar loading nos canvas enquanto os gráficos não carregam
      ['ch-cls','ch-sex','ch-tri','ch-dis'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.parentElement) {
          const existingSpinner = el.parentElement.querySelector('.sge-chart-loading');
          if (!existingSpinner) {
            const spinner = document.createElement('div');
            spinner.className = 'sge-chart-loading';
            spinner.style.cssText =
              'position:absolute;inset:0;display:flex;align-items:center;' +
              'justify-content:center;font-size:11px;color:var(--tx3);pointer-events:none';
            spinner.textContent = '⏳';
            const parent = el.parentElement;
            if (getComputedStyle(parent).position === 'static') {
              parent.style.position = 'relative';
            }
            parent.appendChild(spinner);
          }
        }
      });

      // Adiar renderização para o próximo frame idle
      const _render = () => {
        // Remover spinners
        document.querySelectorAll('.sge-chart-loading').forEach(el => el.remove());
        orig.call(this, alunos, notas);
      };

      if (typeof global.requestIdleCallback === 'function') {
        global.requestIdleCallback(_render, { timeout: 1500 });
      } else {
        setTimeout(_render, 0);
      }
    };

    global.renderDashCharts._fixPatched = true;
    console.log('[SGE-FIXES] ✅ FIX 2a: renderDashCharts diferida para idle.');
    return true;
  }

  // ================================================================
  // FIX 2 — loadEst: substituir await calcSit() em loop
  // ================================================================
  // O problema central do congelamento nas estatísticas:
  //
  //   for (const a of alunos) {
  //     sit = await calcSit(a, notas, S.ano);  ← await por aluno!
  //   }
  //
  // Com 300 alunos, isto são 300 awaits sequenciais, cada um cedendo
  // a thread ao event loop. O browser fica sem responder.
  //
  // Solução: se o DataManager estiver carregado, usar calcSituacao()
  // síncrono. Caso contrário, fazer os calcSit em paralelo com
  // Promise.all (em vez de sequencialmente).

  function _patchLoadEst() {
    const orig = global.loadEst;
    if (typeof orig !== 'function' || orig._fixPatched) return false;

    global.loadEst = async function () {
      // Se DataManager estiver carregado, usar versão optimizada
      if (global.DataManager && global.DataManager.estaCarregado()) {
        return _loadEstOptimizado();
      }
      // Fallback para original
      return orig.call(this);
    };

    global.loadEst._fixPatched = true;
    console.log('[SGE-FIXES] ✅ FIX 2b: loadEst optimizado com DataManager.');
    return true;
  }

  /**
   * Versão optimizada de loadEst que usa o DataManager store.
   * Elimina o await calcSit() em loop — tudo síncrono.
   */
  async function _loadEstOptimizado() {
    const DM  = global.DataManager;
    const S   = global.S || {};
    const $   = id => document.getElementById(id);
    const _sv = (id, v) => { const el = $(id); if (el) el.textContent = v; };

    const c   = (document.getElementById('est-cls')?.value) || '';
    const t   = (document.getElementById('est-trm')?.value) || '';
    const tri = (document.getElementById('est-tri')?.value) || '';

    // Usar o DataManager — dados já em memória, sem IDB
    const alunos = DM.getAlunos({ classe: c || undefined, turma: t || undefined })
      .filter(a => a.turma); // só alunos com turma atribuída

    if (!alunos.length) {
      ['est-tbody','est-dis-tbody','est-ranking-turmas','est-progress-bars','honra-container']
        .forEach(id => {
          const el = $(id);
          if (el) el.innerHTML = '<div class="empty"><div class="empty-ico">📊</div><h3>Nenhum aluno encontrado</h3></div>';
        });
      ['kpi-total','kpi-taxa-ap','kpi-media','kpi-disc-crit'].forEach(id => _sv(id, '—'));
      return;
    }

    // Situações — síncrono usando DataManager.calcSituacao()
    const situacoes = {};
    let apM = 0, apF = 0, repM = 0, repF = 0, desM = 0, desF = 0;

    // Se há filtro de trimestre, calcular situação por trimestre
    const notasMap = DM.getNotasMap();
    const _calcMFD = global.calcMFD || function () { return null; };
    const _getN    = global.getN_map || function () { return {}; };

    for (const a of alunos) {
      let sit;
      if (tri) {
        // Situação para trimestre específico — síncrono
        sit = _calcSitTrimestre(a, parseInt(tri), notasMap, S.ano);
      } else {
        sit = DM.calcSituacao(a); // síncrono — usa store
      }
      situacoes[a.id] = sit;
      const f = a.sexo === 'F';
      if (sit === 'Transita' || sit === 'Apto/a')  { f ? apF++ : apM++; }
      else if (sit === 'Desistido/a')               { f ? desF++ : desM++; }
      else                                          { f ? repF++ : repM++; }
    }

    const matM = alunos.filter(a => a.sexo === 'M').length;
    const matF = alunos.filter(a => a.sexo === 'F').length;
    const total = alunos.length;
    const apTot = apM + apF, repTot = repM + repF, desTot = desM + desF;
    const avalM = matM - alunos.filter(a => a.sexo === 'M' && situacoes[a.id] === 'Desistido/a').length;
    const avalF = matF - alunos.filter(a => a.sexo === 'F' && situacoes[a.id] === 'Desistido/a').length;
    const avalTot = avalM + avalF;
    const taxaAp = avalTot > 0 ? Math.round(apTot / avalTot * 100) : 0;

    // KPI cards
    _sv('kpi-total', total);
    _sv('kpi-genero', 'M: ' + matM + ' · F: ' + matF);
    _sv('kpi-taxa-ap', taxaAp + '%');
    _sv('kpi-ap-n', apTot + ' aprovados de ' + avalTot + ' avaliados' + (tri ? ' (' + tri + 'º Trim.)' : ''));

    // Média geral — síncrono
    let somaMedias = 0, nComMedia = 0;
    alunos.forEach(a => {
      if (situacoes[a.id] === 'Desistido/a') return;
      const mg = DM.calcMediaGeral(a);
      if (mg !== null && mg > 0) { somaMedias += mg; nComMedia++; }
    });
    const mediaEscola = nComMedia > 0 ? (somaMedias / nComMedia).toFixed(1) : '--';
    _sv('kpi-media', mediaEscola);
    _sv('kpi-media-sub', nComMedia > 0
      ? (parseFloat(mediaEscola) >= 10 ? '✅ Acima da média' : '⚠️ Abaixo da média')
      : 'sem dados');

    // Tabela resumo
    const pct = (n, d) => d > 0 ? Math.round(n / d * 100) + '%' : '--';
    const tbody = $('est-tbody');
    if (tbody) tbody.innerHTML = [
      ['Matriculados', matM, matF, total,   '100%',               '#2563eb'],
      ['Avaliados',    avalM,avalF,avalTot, pct(avalTot, total),  '#7c3aed'],
      ['Aprovados',    apM,  apF, apTot,   pct(apTot, avalTot),  '#16a34a'],
      ['Reprovados',   repM, repF, repTot,  pct(repTot, avalTot), '#dc2626'],
      ['Desistidos',   desM, desF, desTot,  pct(desTot, total),   '#d97706'],
    ].map(([l, m, f, tot, p, cor]) => `<tr>
      <td><strong style="color:${cor}">${l}</strong></td>
      <td class="tc">${m}</td><td class="tc">${f}</td>
      <td class="tc fw7" style="color:${cor}">${tot}</td>
      <td class="tc"><span class="badge" style="background:${cor}22;color:${cor};font-weight:700">${p}</span></td>
    </tr>`).join('');

    // Barras de progresso
    const pbEl = $('est-progress-bars');
    if (pbEl) {
      const bar = (lbl, ap, tot2, cor) => {
        if (!tot2) return '';
        const p2 = Math.round(ap / tot2 * 100);
        return `<div style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--tx2);margin-bottom:3px">
            <span>${lbl}</span><span style="font-weight:700;color:${cor}">${p2}% aprovados</span>
          </div>
          <div style="height:8px;background:var(--bg2);border-radius:4px;overflow:hidden">
            <div style="height:100%;width:${p2}%;background:${cor};border-radius:4px;transition:width .5s"></div>
          </div>
        </div>`;
      };
      pbEl.innerHTML = bar('Masculino', apM, matM, '#3b82f6') +
                       bar('Feminino',  apF, matF, '#ec4899') +
                       bar('Geral',     apTot, total, '#22c55e');
    }

    // Delegar o resto (gráficos, tabela disciplinas, ranking, etc.)
    // para o original mas com os dados já calculados — passamos as
    // variáveis necessárias via window temporariamente
    global._estOptimizadoData = { alunos, situacoes, notasMap, S, tri };

    // Adiar os gráficos pesados para idle (FIX 2)
    const _renderGraficos = async () => {
      delete global._estOptimizadoData;

      // Estatísticas por disciplina (síncrono com getNotasMap)
      const discStats = DM.getEstatisticas({
        classe: c || undefined,
        turma:  t || undefined,
        trimestre: tri ? parseInt(tri) : undefined
      }).discStats;

      _renderDisciTable(discStats, $('est-dis-tbody'));
      _renderRankingTurmas(alunos, situacoes, $('est-ranking-turmas'));
      _renderHonraContainer(alunos, notasMap, S, tri, $('honra-container'));
      _renderEstCharts(alunos, situacoes, apM, apF, repM, repF, desM, desF, discStats, tri, S);
    };

    if (typeof global.requestIdleCallback === 'function') {
      global.requestIdleCallback(_renderGraficos, { timeout: 2000 });
    } else {
      setTimeout(_renderGraficos, 0);
    }
  }

  /** Calcula situação para um trimestre específico (síncrono) */
  function _calcSitTrimestre(a, triNum, notasMap, ano) {
    if (!global.getN_map || !global.discs) return '—';
    if (a._desistidoTri) return 'Desistido/a';
    const dd = global.discs(a);
    const isEx = a.classe === '9' || a.classe === 'EJA2';
    let neg = 0, semNota = 0;
    dd.forEach(d => {
      const n  = global.getN_map(notasMap, a.id, d, ano);
      const mt = n['mt' + triNum];
      const mac = n['mac' + triNum];
      if (mt === null && mac === null) { semNota++; neg++; return; }
      if (mt !== null && parseFloat(mt) < 10) neg++;
    });
    if (semNota >= 5) return 'Desistido/a';
    if (semNota >= dd.length) return 'Desistido/a';
    if (neg > 0) return isEx ? 'Não Apto/a' : 'Não Transita';
    return isEx ? 'Apto/a' : 'Transita';
  }

  /** Renderiza tabela de desempenho por disciplina */
  function _renderDisciTable(discStats, tbody) {
    if (!tbody) return;
    const rows = [];
    discStats.forEach((st, disc) => {
      rows.push(`<tr>
        <td style="font-size:12px">${disc}</td>
        <td class="tc" style="color:${st.media !== null && st.media >= 10 ? '#22c55e' : '#ef4444'};font-weight:700">
          ${st.media !== null ? st.media.toFixed(1) : '—'}
        </td>
        <td class="tc">${st.neg}</td>
        <td class="tc">${st.count}</td>
      </tr>`);
    });
    tbody.innerHTML = rows.join('') || '<tr><td colspan="4" style="text-align:center;color:var(--tx3)">Sem dados</td></tr>';
  }

  /** Renderiza ranking de turmas */
  function _renderRankingTurmas(alunos, situacoes, cont) {
    if (!cont || !global.DataManager) return;
    const DM = global.DataManager;

    // Agrupar por turma
    const turmas = {};
    alunos.forEach(a => {
      const key = (a.classe || '') + (a.turma || '');
      if (!turmas[key]) turmas[key] = { label: key, alunos: [], aprovados: 0 };
      turmas[key].alunos.push(a);
      if (situacoes[a.id] === 'Transita' || situacoes[a.id] === 'Apto/a') {
        turmas[key].aprovados++;
      }
    });

    const lista = Object.values(turmas)
      .map(t => ({
        ...t,
        taxa: t.alunos.length > 0 ? Math.round(t.aprovados / t.alunos.length * 100) : 0,
        media: (() => {
          const ms = t.alunos
            .filter(a => situacoes[a.id] !== 'Desistido/a')
            .map(a => DM.calcMediaGeral(a))
            .filter(m => m !== null);
          return ms.length ? (ms.reduce((s, v) => s + v, 0) / ms.length).toFixed(1) : '--';
        })()
      }))
      .sort((a, b) => b.taxa - a.taxa);

    cont.innerHTML = lista.map((t, i) => `
      <div style="display:flex;align-items:center;gap:12px;padding:8px 12px;background:var(--bg2);border-radius:8px;margin-bottom:6px">
        <span style="font-size:18px;font-weight:800;color:var(--tx3);min-width:24px">${i + 1}</span>
        <div style="flex:1">
          <div style="font-weight:700;font-size:13px">Turma ${t.label}</div>
          <div style="font-size:11px;color:var(--tx3)">${t.alunos.length} alunos · Média: ${t.media}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:16px;font-weight:800;color:${t.taxa >= 50 ? '#22c55e' : '#ef4444'}">${t.taxa}%</div>
          <div style="font-size:10px;color:var(--tx3)">aprovação</div>
        </div>
      </div>
    `).join('') || '<div style="color:var(--tx3);padding:12px">Sem dados</div>';
  }

  /** Renderiza quadro de honra */
  function _renderHonraContainer(alunos, notasMap, S, tri, cont) {
    if (!cont || !global.DataManager) return;
    const DM = global.DataManager;
    const MIN_HONRA = 15;

    const honrados = alunos
      .filter(a => {
        const m = DM.calcMediaGeral(a);
        return m !== null && m >= MIN_HONRA;
      })
      .map(a => ({ a, media: DM.calcMediaGeral(a) }))
      .sort((x, y) => y.media - x.media);

    if (!honrados.length) {
      cont.innerHTML = '<div style="color:var(--tx3);padding:16px;text-align:center">Nenhum aluno com média ≥ 15</div>';
      return;
    }

    cont.innerHTML = honrados.map(({ a, media }, i) => `
      <div style="background:var(--bg2);border-radius:10px;padding:10px 14px;border:1px solid ${i < 3 ? '#f59e0b44' : 'var(--br)'}">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:${i === 0 ? '20px' : '14px'}">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🎖️'}</span>
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${a.nome || ''}</div>
            <div style="font-size:11px;color:var(--tx3)">${a.classe || ''}ª · T.${a.turma || ''}</div>
          </div>
          <span style="font-size:16px;font-weight:800;color:#f59e0b">${media.toFixed(1)}</span>
        </div>
      </div>
    `).join('');
  }

  /** Renderiza gráficos das estatísticas com requestIdleCallback */
  function _renderEstCharts(alunos, situacoes, apM, apF, repM, repF, desM, desF, discStats, tri, S) {
    const destroyChart = global.destroyChart || function () {};
    const charts       = global.charts       || {};
    const $            = id => document.getElementById(id);

    if (typeof global.Chart === 'undefined') return;

    // Gráfico aprovação
    destroyChart('est-ch-ap');
    const ct1 = $('est-ch-ap');
    if (ct1) {
      const rawAp = [[apM, repM, desM], [apF, repF, desF]];
      global._estChApRaw = rawAp;
      const ch = new global.Chart(ct1, {
        type: 'bar',
        data: {
          labels: ['Aprovados', 'Reprovados', 'Desistidos'],
          datasets: [
            { label: 'Masc.', data: rawAp[0], backgroundColor: 'rgba(59,130,246,.75)', borderRadius: 5 },
            { label: 'Fem.',  data: rawAp[1], backgroundColor: 'rgba(236,72,153,.75)',  borderRadius: 5 }
          ]
        },
        options: { responsive: true, maintainAspectRatio: true,
          plugins: { legend: { position: 'bottom' } },
          scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
        }
      });
      charts['est-ch-ap'] = ch; global._estChAp = ch;
    }

    // Gráfico médias por disciplina
    destroyChart('est-ch-dis');
    const ct2 = $('est-ch-dis');
    if (ct2 && discStats.size > 0) {
      const labels = [], data = [], colors = [];
      discStats.forEach((st, disc) => {
        const short = disc.length > 12 ? disc.slice(0, 10) + '..' : disc;
        labels.push(short);
        data.push(st.media !== null ? st.media : 0);
        colors.push(st.media !== null && st.media >= 10 ? 'rgba(34,197,94,.7)' : 'rgba(239,68,68,.7)');
      });
      charts['est-ch-dis'] = new global.Chart(ct2, {
        type: 'bar',
        data: { labels, datasets: [{ data, backgroundColor: colors, borderRadius: 4 }] },
        options: { responsive: true, plugins: { legend: { display: false } },
          scales: { y: { min: 0, max: 20, grid: { color: 'rgba(255,255,255,.05)' } },
                    x: { ticks: { font: { size: 9 } } } }
        }
      });
    }
  }

  // ================================================================
  // INSTALAÇÃO DOS PATCHES
  // ================================================================

  function _instalarPatches() {
    _patchMigracaoXlsm();
    _patchExportacoesXLSX();
    _patchRenderDashCharts();
    _patchLoadEst();
    _patchCarregarTab();
  }

  // Tentar instalar imediatamente; se funções ainda não existirem, aguardar login
  function _tryInstall() {
    let pendentes = 0;
    if (!_patchMigracaoXlsm())   pendentes++;
    if (!_patchRenderDashCharts()) pendentes++;
    if (!_patchLoadEst())         pendentes++;
    if (!_patchCarregarTab())     pendentes++;

    if (pendentes > 0) {
      setTimeout(_tryInstall, 400);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(_tryInstall, 0));
  } else {
    setTimeout(_tryInstall, 0);
  }

  // Garantir após login (app.js pode definir funções tardiamente)
  global.addEventListener('sge-login-ok', () => setTimeout(_instalarPatches, 800));
  global.addEventListener('firebase-ready', () => setTimeout(_instalarPatches, 300));

  console.log('[SGE-FIXES] Módulo carregado — FIX 1 (XLSX), FIX 2 (render idle), FIX 3 (cache aba).');

})(window);
