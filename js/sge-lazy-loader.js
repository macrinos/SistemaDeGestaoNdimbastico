/* SGE — carregamento modular sob-demanda.
 * Os módulos são carregados uma única vez, em ordem, apenas quando a funcionalidade
 * correspondente é aberta ou utilizada. Os scripts clássicos mantêm a API global existente.
 */
(function () {
  'use strict';

  const scriptPromises = new Map();
  const featurePromises = new Map();
  const loadedFeatures = new Set();

  function loadScript(src) {
    if (scriptPromises.has(src)) return scriptPromises.get(src);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = false;
      script.dataset.sgeLazySrc = src;
      script.onload = () => resolve(src);
      script.onerror = () => {
        script.remove();
        scriptPromises.delete(src);
        reject(new Error('Não foi possível carregar ' + src));
      };
      document.head.appendChild(script);
    });
    scriptPromises.set(src, promise);
    return promise;
  }

  function loadMany(sources) {
    return sources.reduce((chain, src) => chain.then(() => loadScript(src)), Promise.resolve());
  }

  function loadFeature(name, sources) {
    if (loadedFeatures.has(name)) return Promise.resolve(true);
    if (featurePromises.has(name)) return featurePromises.get(name);
    const pending = loadMany(sources).then(() => {
      loadedFeatures.add(name);
      featurePromises.delete(name);
      return true;
    }).catch(error => {
      featurePromises.delete(name);
      throw error;
    });
    featurePromises.set(name, pending);
    return pending;
  }

  const XLSX_LIB = ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'];
  const JSZIP_LIB = ['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'];
  const HISTORY = [
    ...XLSX_LIB,
    'js/academic-history-matching.js?v=20261222-primeiro-nome-exacto',
    'js/academic-history-xlsm.js',
    'js/academic-history.js?v=director-terms-mobile-v4-20261231'
  ];
  const DOCS = ['js/documents-models.js'];
  const YEAR_LIFECYCLE = [...JSZIP_LIB, 'js/academic-year-lifecycle.js?v=local-zip-20261223-v2'];
  const CHARTS = ['https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js'];
  const MIGRATION_PATCH = ['js/sge-migration-patch.js?v=lazy-migration-patch-v1-20261222'];
  const PRINT = ['js/print-templates-78.js?v=ordem-lista-20261221'];
  const CERTIFICATE_MODULES = [
    'js/certificados-docx.js?v=20261214-language-reviewfix2',
    'js/certificados.js?v=cert-export-model-fix-v1-20261228'
  ];
  const CERTIFICATES = [...XLSX_LIB, ...JSZIP_LIB, ...CERTIFICATE_MODULES];

  const TAB_MODULES = {
    matricula: [...XLSX_LIB, ...JSZIP_LIB],
    alunos: [...XLSX_LIB],
    dados: [...XLSX_LIB],
    minipautas: [...XLSX_LIB, ...DOCS, ...PRINT],
    pautastrim: [...XLSX_LIB, ...JSZIP_LIB, ...DOCS, ...PRINT, 'js/pauta-trimestral-template-print.js?v=eja-quarterly-no-physical-education-v2-20261228', 'js/financial-map.js?v=finance-map-v6-fuzzy-match-20261229'],
    pautageral: [...XLSX_LIB, ...JSZIP_LIB, ...DOCS, ...PRINT, 'js/pauta-xlsm-engine.js?v=pauta-header-formula-number-v2-20270101', 'js/financial-map.js?v=finance-map-v6-fuzzy-match-20261229'],
    mapafinanceiro: [...XLSX_LIB, 'js/financial-map.js?v=finance-map-v6-fuzzy-match-20261229'],
    boletim: [...DOCS, ...PRINT],
    termos: [...XLSX_LIB, ...DOCS, ...PRINT, ...HISTORY],
    cartao: [...DOCS, ...PRINT],
    historico: [...XLSX_LIB],
    historicoescolar: [...HISTORY],
    certificados: [...DOCS, ...CERTIFICATES, ...HISTORY],
    estatistica: [...XLSX_LIB, ...JSZIP_LIB, 'js/statistics-school-report.js?v=director-statistics-filter-v6-20261231', 'js/statistics-model-78.js?v=statistics-export-official-xlsm-v1-20261229'],
    definicoes: [...DOCS, ...CERTIFICATE_MODULES],
    users: [...JSZIP_LIB, 'js/utils.js', 'js/sge-user-admin.js?v=credentials-docx-session-recovery-v2-20261228']
  };

  function loadTab(name) {
    const sources = TAB_MODULES[name];
    if (!sources || !sources.length) return null;

    // Os módulos locais são essenciais para abrir a secção. As bibliotecas CDN são
    // opcionais: tentar carregá-las em paralelo, mas nunca bloquear o modo Local-First
    // se o dispositivo estiver offline ou o CDN estiver lento.
    const isExternal = src => src.startsWith('https://') || src.startsWith('http://');
    const external = sources.filter(isExternal);
    const modules = sources.filter(src => !isExternal(src));
    const modulePromise = loadMany(modules);
    if (!external.length) return modulePromise;

    const libraryPromise = Promise.all(external.map(src => loadScript(src).catch(error => {
      console.warn('[SGE-LAZY] Biblioteca opcional indisponível:', src, error && error.message || error);
      return null;
    })));
    return modulePromise.then(() => Promise.race([
      libraryPromise,
      new Promise(resolve => setTimeout(resolve, 1200))
    ]));
  }

  function showLoadError(error) {
    console.error('[SGE-LAZY] Falha ao carregar funcionalidade:', error);
    if (typeof window.toast === 'function') {
      window.toast('Não foi possível carregar esta funcionalidade. Verifique a ligação e tente novamente.', 'error', 7000);
    }
  }

  // Gestão do Ano Lectivo: só carregar quando o utilizador abre o assistente.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-concluir-ano, #btn-concluir-ano-def, #btn-consultar-arquivos-anuais');
    if (!button || loadedFeatures.has('year-lifecycle')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadFeature('year-lifecycle', YEAR_LIFECYCLE)
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // Os patches de migração só são necessários nos fluxos de importação por ficheiro ou colagem.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-migrar-xlsm, #btn-mig-sel-file, #btn-imp-notas-escolher, #btn-paste-lista, #btn-paste-lista-st, #btn-paste-notas, #btn-pl-import, #btn-pn-import');
    if (!button) return;
    const needsXlsx = button.id === 'btn-mig-sel-file' || button.id === 'btn-imp-notas-escolher';
    const feature = needsXlsx ? 'migration-file-import' : 'migration-patch';
    if (loadedFeatures.has(feature)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const sources = needsXlsx ? [...XLSX_LIB, ...MIGRATION_PATCH] : MIGRATION_PATCH;
    loadFeature(feature, sources)
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // Os Termos usam o modelo XLSM oficial; carregar dependências apenas quando o utilizador exporta.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-exp-excel-ter, #btn-exp-excel-ter-all');
    if (!button || loadedFeatures.has('termos-xlsm')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const historyModules = HISTORY.filter(src => !src.startsWith('http://') && !src.startsWith('https://'));
    loadFeature('termos-xlsm', [...historyModules, ...JSZIP_LIB, 'js/termos-xlsm-engine.js?v=20261224-template-v2'])
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // Operações Excel aguardam a biblioteca mesmo que o carregamento opcional da secção ainda esteja em curso.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-imp-excel, #btn-exp-excel, #btn-relatorio-anomalias, #btn-exp-dados-excel, #btn-exp-excel-pt, #btn-exp-excel-pg, #btn-exp-excel-cert, #btn-exp-excel-est, #btn-export-hist, #btn-exp-conf-docx, #ah-import-btn, #ah-generate-report');
    if (!button) return;
    const withZip = button.id === 'btn-exp-conf-docx';
    const feature = withZip ? 'spreadsheet-docx-action' : 'spreadsheet-action';
    if (loadedFeatures.has(feature)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const libraries = withZip ? [...XLSX_LIB, ...JSZIP_LIB] : XLSX_LIB;
    loadFeature(feature, libraries)
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // Exportações DOCX/ZIP também aguardam a biblioteca, mesmo quando o CDN ainda está em curso.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-print-pt, #btn-print-all-pt, #btn-certificados-zip, #btn-exportar-certificado-docx, #btn-mapa-credenciais-professores');
    if (!button || loadedFeatures.has('zip-action')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadFeature('zip-action', JSZIP_LIB)
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // Importador da Relação Nominal: só é necessário quando o utilizador pede este fluxo.
  // A captura suspende o primeiro clique e repete-o depois de o módulo instalar o seu listener.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-imp-modelo');
    if (!button || loadedFeatures.has('import-modelo')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadFeature('import-modelo', [...XLSX_LIB, ...JSZIP_LIB, 'js/sge-import-modelo.js?v=import-idempotent-20261223'])
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // O motor XLSM e o Histórico Escolar só são necessários ao gerar este ficheiro.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('#btn-gerar-pauta-xlsm');
    if (!button || loadedFeatures.has('pauta-xlsm')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadFeature('pauta-xlsm', [...HISTORY, ...JSZIP_LIB, 'js/pauta-xlsm-engine.js?v=pauta-header-formula-number-v2-20270101'])
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  // Consulta do histórico individual: não obriga a carregar o módulo ao abrir a Lista dos Alunos.
  document.addEventListener('click', event => {
    const target = event.target && event.target.closest ? event.target : null;
    const button = target && target.closest('.al-history-btn, .btn-consultar-historico');
    if (!button || window.AcademicHistory) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    loadFeature('academic-history', HISTORY)
      .then(() => { if (button.isConnected) button.click(); })
      .catch(showLoadError);
  }, true);

  window.SGELazy = {
    loadTab,
    loadAcademicHistory: () => loadFeature('academic-history', HISTORY),
    loadCharts: () => loadFeature('charts', CHARTS),
    loadFeature
  };
})();
