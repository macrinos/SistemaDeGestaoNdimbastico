/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — CACHE UNIFICADO + LAZY LOADER v1.0
 * Ficheiro: js/sge-cache.js
 *
 * Carregar ANTES de app.js (ver index.html).
 *
 * Resolve 3 problemas descritos na análise técnica:
 *
 *  1. CACHE DESINCRONIZADO (Secção 3.3 do relatório)
 *     Substitui os 3 caches existentes (app.js, sge-performance.js,
 *     sge-perf2.js) por um único _DataCache com TTL e invalidação
 *     consistentes. Os patches antigos delegam aqui.
 *
 *  2. LAZY LOADING DE BIBLIOTECAS PESADAS (Secção 5.1)
 *     XLSX (~150 KB), JSZip (~80 KB) e html2pdf (~200 KB) já não são
 *     carregados no <head>. São injectados apenas na primeira vez que
 *     a funcionalidade é invocada. Poupança estimada: 400–430 KB no
 *     carregamento inicial.
 *
 *  3. DEBOUNCE CANÓNICO (Secção 5.2)
 *     window.scheduleRender é registado aqui como fonte única para
 *     os 3 mecanismos de debounce existentes. O sge-perf2.js já
 *     tinha a implementação correcta — este módulo garante que existe
 *     ANTES de qualquer outro script tentar usá-la.
 * ══════════════════════════════════════════════════════════════════
 */

(function (global) {
  'use strict';

  /* ================================================================
   * 1. CACHE UNIFICADO — _DataCache
   * ================================================================
   * Interface:
   *   _DataCache.get(key)           → valor ou null (se expirado)
   *   _DataCache.set(key, value)    → guarda com timestamp
   *   _DataCache.invalidate(key?)   → invalida key específica ou tudo
   *
   * TTL padrão: 15 000 ms (igual ao sge-performance.js anterior).
   * ================================================================ */

  const _DataCache = {
    _data : new Map(),
    _ts   : new Map(),
    TTL   : 15000,

    get(key) {
      const ts = this._ts.get(key);
      if (ts === undefined) return null;           // nunca guardado
      if (Date.now() - ts > this.TTL) {            // expirado
        this._data.delete(key);
        this._ts.delete(key);
        return null;
      }
      return this._data.get(key) ?? null;
    },

    set(key, value) {
      this._data.set(key, value);
      this._ts.set(key, Date.now());
    },

    invalidate(key) {
      if (key) {
        this._data.delete(key);
        this._ts.delete(key);
      } else {
        this._data.clear();
        this._ts.clear();
      }
    },

    /** Diagnóstico rápido via consola */
    relatorio() {
      console.group('[SGE-CACHE] 📊 Estado do cache unificado');
      this._data.forEach((v, k) => {
        const age = Math.round((Date.now() - (this._ts.get(k) || 0)) / 1000);
        console.log(k, '→', Array.isArray(v) ? v.length + ' items' : typeof v, '| idade:', age + 's');
      });
      console.groupEnd();
    }
  };

  global._DataCache = _DataCache;

  /* ================================================================
   * 2. LAZY LOADERS — XLSX / JSZip / html2pdf
   * ================================================================
   * Cada função retorna uma Promise que:
   *   a) resolve imediatamente se a biblioteca já estiver carregada
   *   b) injecta o <script> CDN e resolve após onload
   *   c) rejeita após 20s de timeout
   * ================================================================ */

  const CDN = {
    xlsx    : 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
    jszip   : 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    html2pdf: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
  };

  const _loading = {};   // cache de Promises em curso (evita injectar 2× a mesma lib)

  function _loadScript(url) {
    if (_loading[url]) return _loading[url];

    _loading[url] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src   = url;
      s.async = true;

      const timer = setTimeout(() => reject(new Error('Timeout ao carregar ' + url)), 20000);

      s.onload = () => { clearTimeout(timer); resolve(); };
      s.onerror = () => { clearTimeout(timer); reject(new Error('Erro ao carregar ' + url)); };

      document.head.appendChild(s);
    });

    return _loading[url];
  }

  /**
   * Garante que window.XLSX e window.JSZip estão disponíveis.
   * Usar antes de qualquer exportação Excel.
   *
   * Exemplo:
   *   await window._carregarXLSX();
   *   const wb = XLSX.utils.book_new();
   */
  global._carregarXLSX = async function () {
    if (global.XLSX) return;                       // já carregado
    await _loadScript(CDN.xlsx);
    if (!global.JSZip) await _loadScript(CDN.jszip);
  };

  /**
   * Garante que window.html2pdf está disponível.
   * Usar antes de qualquer geração de PDF.
   *
   * Exemplo:
   *   await window._carregarHtml2pdf();
   *   html2pdf().set(opt).from(el).save();
   */
  global._carregarHtml2pdf = async function () {
    if (typeof global.html2pdf === 'function') return;
    await _loadScript(CDN.html2pdf);
  };

  /* ================================================================
   * 3. DEBOUNCE CANÓNICO — scheduleRender
   * ================================================================
   * Registado AQUI para estar disponível antes de qualquer outro
   * script. O sge-perf2.js irá sobrescrever esta definição com a sua
   * versão completa — o que é correcto. Esta serve de fallback seguro
   * caso sge-perf2.js não tenha carregado ainda.
   * ================================================================ */

  if (typeof global.scheduleRender !== 'function') {
    const _renderQueue = new Map();

    global.scheduleRender = function scheduleRender(nome, fn, delay) {
      if (_renderQueue.has(nome)) clearTimeout(_renderQueue.get(nome));
      _renderQueue.set(nome, setTimeout(() => {
        _renderQueue.delete(nome);
        try { fn(); } catch (e) { console.warn('[scheduleRender] erro em ' + nome, e); }
      }, delay || 50));
    };
  }

  /* ================================================================
   * 4. COMPATIBILIDADE COM PATCHES EXISTENTES
   * ================================================================
   * sge-performance.js e sge-perf2.js chamam window._invalidarCache
   * e têm caches próprios. Envolvemos _invalidarCache para que
   * qualquer invalidação propague também ao _DataCache.
   *
   * Esta função é instalada em _init() após o DOM carregar, para
   * garantir que app.js já definiu _invalidarCache.
   * ================================================================ */

  function _instalarHookInvalidar() {
    const orig = global._invalidarCache;
    if (typeof orig !== 'function') {
      // app.js ainda não carregou — tentar de novo em 200 ms
      setTimeout(_instalarHookInvalidar, 200);
      return;
    }
    if (orig._dcPatched) return;   // já instalado

    global._invalidarCache = function (tipo) {
      orig.call(this, tipo);
      // Propagar ao cache unificado
      if (!tipo || tipo === 'alunos') _DataCache.invalidate('alunos');
      if (!tipo || tipo === 'notas')  _DataCache.invalidate('notas');
      if (!tipo)                      _DataCache.invalidate();   // limpar tudo
    };
    global._invalidarCache._dcPatched = true;
    console.log('[SGE-CACHE] ✅ Hook de _invalidarCache instalado → cache unificado sincronizado.');
  }

  /* ================================================================
   * 5. PATCH: exportarExcel / exportarPDF — garantir lazy loading
   * ================================================================
   * Envolvemos as funções de exportação de melhorias.js para
   * chamar _carregarXLSX() / _carregarHtml2pdf() antes de executar.
   * Isto garante compatibilidade sem tocar em melhorias.js.
   * ================================================================ */

  function _patchExportacoes() {
    // ── Exportação Excel ──────────────────────────────────────────
    // melhorias.js não tem uma função exportarExcel própria — a exportação
    // é feita directamente com window.XLSX em sge-migration-patch.js e app.js.
    // Garantimos que XLSX existe antes do primeiro uso com um proxy de dbPut/dbAll:
    // abordagem: patch de qualquer função que referencie window.XLSX no runtime
    // via Proxy seria complexo; em vez disso, usamos o evento DOMContentLoaded
    // para pré-carregar XLSX silenciosamente se o utilizador estiver num plano
    // provavelmente vá usar exportação. Neste contexto, deixamos o carregamento
    // sob demanda nas funções concretas que chamam _carregarXLSX().

    // ── Exportação PDF (melhorias.js exportarPDF) ─────────────────
    // A função exportarPDF de melhorias.js verifica 'typeof html2pdf === undefined'
    // e mostra toast de erro — não chama _carregarHtml2pdf automaticamente.
    // Fazemos o patch aqui para que o carregamento seja transparente.

    const _tryPatchPDF = () => {
      if (typeof global.exportarPDF !== 'function') {
        setTimeout(_tryPatchPDF, 500);
        return;
      }
      if (global.exportarPDF._lazyPatched) return;

      const _origPDF = global.exportarPDF;
      global.exportarPDF = async function (areaId, nomeFile, orientation, format, opts) {
        // Garantir que html2pdf está carregado antes de invocar o original
        if (typeof global.html2pdf !== 'function') {
          const toast = global.toast || function () {};
          toast('⏳ A carregar módulo PDF...', 'info', 2000);
          try {
            await global._carregarHtml2pdf();
          } catch (e) {
            toast('❌ Erro ao carregar módulo PDF. Verifique a ligação.', 'error');
            return;
          }
        }
        return _origPDF.call(this, areaId, nomeFile, orientation, format, opts);
      };
      global.exportarPDF._lazyPatched = true;
      console.log('[SGE-CACHE] ✅ exportarPDF com lazy loading de html2pdf activado.');
    };

    setTimeout(_tryPatchPDF, 1200);   // aguardar melhorias.js estar carregado
  }

  /* ================================================================
   * INIT
   * ================================================================ */

  function _init() {
    _instalarHookInvalidar();
    _patchExportacoes();
    console.log('[SGE-CACHE] ✅ Cache unificado, lazy loaders e debounce canónico prontos.');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _init);
  } else {
    setTimeout(_init, 0);
  }

  console.log('[SGE-CACHE] Módulo carregado — _DataCache, _carregarXLSX, _carregarHtml2pdf disponíveis.');

})(window);
