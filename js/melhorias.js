(function() {
'use strict';

// ═══════════════════════════════════════════════════════════════
// 1. EXPORTAÇÃO PDF DIRECTA
// Adiciona botões "📄 Exportar PDF" em pautas, boletim, termos e cartões
// ═══════════════════════════════════════════════════════════════
// PDF COM OPÇÕES DE LAYOUT, TAMANHO E PRÉ-VISUALIZAÇÃO AO VIVO
// ═══════════════════════════════════════════════════════════════
let _pdfPendingArea = null;
let _pdfPendingLabel = null;
let _pdfPreviewTimer = null;

function _abrirModalPdf(areaId, label) {
  _pdfPendingArea  = areaId;
  _pdfPendingLabel = label;
  // Reset opções para defaults
  const portrait = document.getElementById('pdf-opt-portrait');
  if (portrait) portrait.checked = true;
  const a4 = document.getElementById('pdf-opt-a4');
  if (a4) a4.checked = true;
  const fsRange = document.getElementById('pdf-prev-fs');
  if (fsRange) { fsRange.value = 100; document.getElementById('pdf-prev-fs-val').textContent = '100%'; }
  const forceP = document.getElementById('pdf-force-pages');
  if (forceP) forceP.value = 0;
  const mgTop = document.getElementById('pdf-mg-top');
  const mgBot = document.getElementById('pdf-mg-bot');
  const mgLeft = document.getElementById('pdf-mg-left');
  const mgRight = document.getElementById('pdf-mg-right');
  const Smg = (window.S && window.S.margens) ? window.S.margens : {};
  if (mgTop)   mgTop.value   = parseFloat(Smg.top)   || 10;
  if (mgBot)   mgBot.value   = parseFloat(Smg.bot)   || 10;
  if (mgLeft)  mgLeft.value  = parseFloat(Smg.left)  || 10;
  if (mgRight) mgRight.value = parseFloat(Smg.right) || 10;

  _setupPdfModalSelectors();
  const _openMo = window.openMo || (id => { const m = document.getElementById(id); if(m) m.classList.add('open'); });
  _openMo('mo-pdf-opcoes');
  // Gerar pré-visualização após abrir
  setTimeout(() => _atualizarPrevPdf(), 200);
}

function _setupPdfModalSelectors() {
  // Actualizar visual dos seletores ao clicar + regenerar prévia
  ['portrait','landscape'].forEach(val => {
    const radio = document.getElementById('pdf-opt-'+val);
    const lbl   = document.getElementById('pdf-opt-'+val+'-lbl');
    if (!radio || !lbl) return;
    lbl.classList.toggle('selected', radio.checked);
    // Remove listeners anteriores clonando
    const nRadio = radio.cloneNode(true);
    radio.parentNode.replaceChild(nRadio, radio);
    nRadio.addEventListener('change', () => {
      ['portrait','landscape'].forEach(v => {
        const l = document.getElementById('pdf-opt-'+v+'-lbl');
        if(l) l.classList.toggle('selected', document.getElementById('pdf-opt-'+v)?.checked);
      });
      _agendarPrevPdf();
    });
    lbl.addEventListener('click', () => setTimeout(_agendarPrevPdf, 50));
  });
  ['a4','a3'].forEach(val => {
    const radio = document.getElementById('pdf-opt-'+val);
    const lbl   = document.getElementById('pdf-opt-'+val+'-lbl');
    if (!radio || !lbl) return;
    lbl.classList.toggle('selected', radio.checked);
    const nRadio = radio.cloneNode(true);
    radio.parentNode.replaceChild(nRadio, radio);
    nRadio.addEventListener('change', () => {
      ['a4','a3'].forEach(v => {
        const l = document.getElementById('pdf-opt-'+v+'-lbl');
        if(l) l.classList.toggle('selected', document.getElementById('pdf-opt-'+v)?.checked);
      });
      _agendarPrevPdf();
    });
    lbl.addEventListener('click', () => setTimeout(_agendarPrevPdf, 50));
  });
  // Marcar defaults
  const p = document.getElementById('pdf-opt-portrait-lbl');  if(p) p.classList.add('selected');
  const a = document.getElementById('pdf-opt-a4-lbl');        if(a) a.classList.add('selected');

  // Slider de tamanho de letra
  const fsRange = document.getElementById('pdf-prev-fs');
  const fsVal   = document.getElementById('pdf-prev-fs-val');
  if (fsRange) {
    const nRange = fsRange.cloneNode(true);
    fsRange.parentNode.replaceChild(nRange, fsRange);
    nRange.addEventListener('input', () => {
      if (fsVal) fsVal.textContent = nRange.value + '%';
      _agendarPrevPdf();
    });
  }

  // Fonte
  const fontSel = document.getElementById('pdf-prev-font');
  if (fontSel) {
    const nSel = fontSel.cloneNode(true);
    fontSel.parentNode.replaceChild(nSel, fontSel);
    nSel.addEventListener('change', _agendarPrevPdf);
  }

  // Margens
  ['pdf-mg-top','pdf-mg-bot','pdf-mg-left','pdf-mg-right'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const nEl = el.cloneNode(true);
    el.parentNode.replaceChild(nEl, el);
    nEl.addEventListener('change', _agendarPrevPdf);
    nEl.addEventListener('input',  _agendarPrevPdf);
  });

  // Centralizar
  const chkCenter = document.getElementById('pdf-prev-center');
  if (chkCenter) {
    const nChk = chkCenter.cloneNode(true);
    chkCenter.parentNode.replaceChild(nChk, chkCenter);
    nChk.addEventListener('change', _agendarPrevPdf);
  }

  // Forçar páginas
  const forceP = document.getElementById('pdf-force-pages');
  if (forceP) {
    const nFP = forceP.cloneNode(true);
    forceP.parentNode.replaceChild(nFP, forceP);
    nFP.addEventListener('change', _agendarPrevPdf);
    nFP.addEventListener('input',  _agendarPrevPdf);
  }

  // Botão actualizar
  const btnAtualizar = document.getElementById('btn-pdf-atualizar-prev');
  if (btnAtualizar) {
    const nBtn = btnAtualizar.cloneNode(true);
    btnAtualizar.parentNode.replaceChild(nBtn, btnAtualizar);
    nBtn.addEventListener('click', _atualizarPrevPdf);
  }

  // Botão confirmar (gerar PDF)
  const btn = document.getElementById('btn-pdf-confirmar');
  if (btn) {
    const novoBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(novoBtn, btn);
    novoBtn.addEventListener('click', () => {
      const orient = document.querySelector('input[name="pdf-orient"]:checked')?.value || 'portrait';
      const size   = document.querySelector('input[name="pdf-size"]:checked')?.value   || 'a4';
      const fsScale = parseInt(document.getElementById('pdf-prev-fs')?.value || 100) / 100;
      const fontOverride = document.getElementById('pdf-prev-font')?.value || '';
      const centerContent = document.getElementById('pdf-prev-center')?.checked || false;
      const forcePages = parseInt(document.getElementById('pdf-force-pages')?.value || 0);
      const mg = {
        top:   parseInt(document.getElementById('pdf-mg-top')?.value   || 10),
        right: parseInt(document.getElementById('pdf-mg-right')?.value || 10),
        bot:   parseInt(document.getElementById('pdf-mg-bot')?.value   || 10),
        left:  parseInt(document.getElementById('pdf-mg-left')?.value  || 10),
      };
      closeMo('mo-pdf-opcoes');
      exportarPDF(_pdfPendingArea, _pdfPendingLabel, orient, size, { fsScale, fontOverride, centerContent, forcePages, mg });
    });
  }
}

function _agendarPrevPdf() {
  if (_pdfPreviewTimer) clearTimeout(_pdfPreviewTimer);
  _pdfPreviewTimer = setTimeout(_atualizarPrevPdf, 400);
}

function _atualizarPrevPdf() {
  if (!_pdfPendingArea) return;
  const el = document.getElementById(_pdfPendingArea);
  if (!el) return;

  const orient       = document.querySelector('input[name="pdf-orient"]:checked')?.value || 'portrait';
  const size         = document.querySelector('input[name="pdf-size"]:checked')?.value   || 'a4';
  const fontScale    = parseInt(document.getElementById('pdf-prev-fs')?.value || 100) / 100;
  const fontOverride = document.getElementById('pdf-prev-font')?.value || '';
  const centerContent= document.getElementById('pdf-prev-center')?.checked || false;
  const forcePages   = parseInt(document.getElementById('pdf-force-pages')?.value || 0);
  const mgTop    = parseInt(document.getElementById('pdf-mg-top')?.value   || 10);
  const mgBot    = parseInt(document.getElementById('pdf-mg-bot')?.value   || 10);
  const mgLeft   = parseInt(document.getElementById('pdf-mg-left')?.value  || 10);
  const mgRight  = parseInt(document.getElementById('pdf-mg-right')?.value || 10);

  // Dimensões reais da folha em mm
  let pageWmm = size === 'a3' ? 297 : 210;
  let pageHmm = size === 'a3' ? 420 : 297;
  if (orient === 'landscape') { [pageWmm, pageHmm] = [pageHmm, pageWmm]; }

  // 1) Clonar o conteúdo e aplicar as alterações de fonte/margem NO DOCUMENTO
  const clone = el.cloneNode(true);
  clone.style.background = 'white';
  clone.style.color = '#111';
  clone.querySelectorAll('.no-print, [class*="no-print"]').forEach(x => x.remove());

  // Calcular escala de fonte real — se forçar páginas, calculamos depois de renderizar
  // Para "Forçar nº páginas": ajustamos o font-size do documento, NÃO o tamanho da folha
  let docFontScale = fontScale;

  // Aplicar font-family e font-scale ao conteúdo do clone
  const _applyDocStyles = (rootEl, fScale) => {
    const walk = (e) => {
      if (!(e instanceof HTMLElement)) return;
      if (fontOverride) e.style.fontFamily = fontOverride;
      if (fScale !== 1) {
        // Escalar todos os tamanhos de letra inline
        const fs = e.style.fontSize;
        if (fs && fs.endsWith('px')) {
          e.style.fontSize = (parseFloat(fs) * fScale) + 'px';
        }
        // Também escalar tamanhos em atributos style em-linha com "px"
        if (e.style.cssText) {
          e.style.cssText = e.style.cssText.replace(/font-size:\s*([\d.]+)px/g, (m, v) => {
            return 'font-size:' + (parseFloat(v) * fScale) + 'px';
          });
        }
      }
      if (centerContent && e === rootEl) e.style.textAlign = 'center';
      Array.from(e.children).forEach(walk);
    };
    walk(rootEl);
  };

  _applyDocStyles(clone, docFontScale);

  // 2) Renderizar num iframe escondido para medir a altura real do conteúdo
  const PX_PER_MM = 96 / 25.4; // ~3.7795
  const pageWpx = pageWmm * PX_PER_MM;
  const contentWpx = pageWpx - (mgLeft + mgRight) * PX_PER_MM;

  const measureFrame = document.createElement('iframe');
  measureFrame.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:' + pageWpx + 'px;opacity:0;pointer-events:none;border:0;';
  document.body.appendChild(measureFrame);

  const measureDoc = measureFrame.contentDocument || measureFrame.contentWindow.document;
  measureDoc.open();
  measureDoc.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><style>*{box-sizing:border-box}body{margin:' +
    (mgTop*PX_PER_MM) + 'px ' + (mgRight*PX_PER_MM) + 'px ' + (mgBot*PX_PER_MM) + 'px ' + (mgLeft*PX_PER_MM) +
    'px;background:white;color:#111;}</style></head><body></body></html>');
  measureDoc.close();
  measureDoc.body.appendChild(clone.cloneNode(true));

  // Após renderizar, medir altura
  setTimeout(() => {
    try {
      const contentH = measureDoc.body.scrollHeight;
      const onePageH = (pageHmm - mgTop - mgBot) * PX_PER_MM;

      // Se forçar páginas → recalcular escala baseada na altura real
      if (forcePages > 0 && contentH > 0) {
        const targetH = forcePages * onePageH;
        docFontScale = fontScale * Math.min(2.0, Math.max(0.3, targetH / contentH));
        // Re-aplicar ao clone original com nova escala
        const clone2 = el.cloneNode(true);
        clone2.style.background = 'white';
        clone2.style.color = '#111';
        clone2.querySelectorAll('.no-print, [class*="no-print"]').forEach(x => x.remove());
        _applyDocStyles(clone2, docFontScale);
        _renderPreview(clone2, pageWmm, pageHmm, mgTop, mgRight, mgBot, mgLeft, orient, size, docFontScale);
      } else {
        const clone2 = el.cloneNode(true);
        clone2.style.background = 'white';
        clone2.style.color = '#111';
        clone2.querySelectorAll('.no-print, [class*="no-print"]').forEach(x => x.remove());
        _applyDocStyles(clone2, docFontScale);
        _renderPreview(clone2, pageWmm, pageHmm, mgTop, mgRight, mgBot, mgLeft, orient, size, docFontScale);
      }
    } catch(e) {
      console.warn('Preview measure error:', e);
    } finally {
      document.body.removeChild(measureFrame);
    }
  }, 80);
}

function _renderPreview(docClone, pageWmm, pageHmm, mgTop, mgRight, mgBot, mgLeft, orient, size, fsScale) {
  const pagesContainer = document.getElementById('pdf-preview-pages');
  if (!pagesContainer) return;

  const PX_PER_MM = 96 / 25.4;
  const pageWpx = pageWmm * PX_PER_MM;
  const pageHpx = pageHmm * PX_PER_MM;

  // Construir iframe de pré-visualização real — o documento move-se dentro
  const previewAreaW = pagesContainer.parentElement ? (pagesContainer.parentElement.clientWidth - 32) : 540;
  const scale = Math.min(1, (previewAreaW) / pageWpx);
  const previewW = pageWpx * scale;
  const previewH = pageHpx * scale;

  // Usar iframe para renderização fiel (o conteúdo HTML real, não um clone estático)
  const iframe = document.createElement('iframe');
  iframe.style.cssText = [
    'width:' + pageWpx + 'px',
    'height:' + pageHpx + 'px',
    'border:none',
    'transform:scale(' + scale + ')',
    'transform-origin:top left',
    'background:white',
    'display:block'
  ].join(';');
  iframe.setAttribute('scrolling', 'no');

  const wrapper = document.createElement('div');
  wrapper.style.cssText = [
    'width:' + previewW + 'px',
    'height:' + previewH + 'px',
    'overflow:hidden',
    'box-shadow:0 4px 20px rgba(0,0,0,.6)',
    'border-radius:2px',
    'background:white',
    'flex-shrink:0'
  ].join(';');
  wrapper.appendChild(iframe);

  pagesContainer.innerHTML = '';
  pagesContainer.appendChild(wrapper);

  // Escrever o conteúdo no iframe
  const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;
  const bodyStyle = 'margin:' + (mgTop*PX_PER_MM) + 'px ' + (mgRight*PX_PER_MM) + 'px ' +
                    (mgBot*PX_PER_MM) + 'px ' + (mgLeft*PX_PER_MM) + 'px;' +
                    'background:white;color:#111;overflow:hidden;';

  // Recolher todas as stylesheets da página principal
  let styles = '';
  try {
    Array.from(document.styleSheets).forEach(ss => {
      try { Array.from(ss.cssRules||[]).forEach(r => { styles += r.cssText + '\n'; }); } catch(e) {}
    });
  } catch(e) {}

  iframeDoc.open();
  iframeDoc.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><style>' + styles +
    'body{' + bodyStyle + '}*{box-sizing:border-box}input,select,button{display:none!important}' +
    '.no-print{display:none!important}</style></head><body></body></html>');
  iframeDoc.close();
  iframeDoc.body.appendChild(docClone);

  // Info footer
  const info = document.getElementById('pdf-prev-info');
  if (info) info.textContent = size.toUpperCase() + ' · ' + (orient==='portrait'?'Retrato':'Horizontal') +
    ' · Escala conteúdo: ' + Math.round(fsScale*100) + '%' +
    ' · Margem: ' + mgTop + '/' + mgRight + '/' + mgBot + '/' + mgLeft + 'mm';
}

// ── Overlay não-bloqueante durante geração de PDF (Acção #7) ─────────────────
// html2canvas não suporta Web Workers (precisa de DOM), mas podemos mostrar
// um overlay transparente que comunica ao utilizador que o PDF está a ser
// gerado sem que a UI pareça congelada.
function _mostrarOverlayPDF(mostrar) {
  let overlay = document.getElementById('sge-pdf-overlay');
  if (mostrar) {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.id = 'sge-pdf-overlay';
    overlay.style.cssText = [
      'position:fixed','inset:0','z-index:99998',
      'background:rgba(0,0,0,0.45)',
      'display:flex','align-items:center','justify-content:center',
      'flex-direction:column','gap:14px',
      'font-family:Outfit,system-ui,sans-serif',
      'backdrop-filter:blur(2px)',
      'animation:_sgeOverlayIn .2s ease'
    ].join(';');
    overlay.innerHTML = [
      '<div style="background:#1e293b;border:1px solid #4a8cff44;border-radius:16px;padding:28px 36px;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.5)">',
        '<div style="font-size:32px;margin-bottom:10px">📄</div>',
        '<div style="font-size:15px;font-weight:700;color:#f0f4ff;margin-bottom:6px">A gerar PDF...</div>',
        '<div style="font-size:12px;color:#94a3b8">Por favor aguarde. A UI volta em breve.</div>',
        '<div style="margin-top:14px;height:3px;width:180px;background:#334155;border-radius:4px;overflow:hidden">',
          '<div id="sge-pdf-bar" style="height:100%;width:0%;background:#4a8cff;border-radius:4px;transition:width 3s ease"></div>',
        '</div>',
      '</div>'
    ].join('');
    if (!document.getElementById('sge-pdf-overlay-kf')) {
      const kf = document.createElement('style');
      kf.id = 'sge-pdf-overlay-kf';
      kf.textContent = '@keyframes _sgeOverlayIn{from{opacity:0}to{opacity:1}}';
      document.head.appendChild(kf);
    }
    document.body.appendChild(overlay);
    // Animar barra de progresso indeterminada
    requestAnimationFrame(() => {
      const bar = document.getElementById('sge-pdf-bar');
      if (bar) bar.style.width = '85%';
    });
  } else {
    if (overlay) overlay.remove();
  }
}

// ── Lazy loading de html2pdf ──────────────────────────────────────
// A biblioteca (~200 KB) só é carregada quando o utilizador pede um PDF pela
// primeira vez. Em sessões normais (sem impressão) nunca chega a ser descarregada.
const _HTML2PDF_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
let _html2pdfLoading = false;
let _html2pdfReady   = typeof html2pdf !== 'undefined'; // pode já estar carregado

function _carregarHtml2pdf() {
  return new Promise((resolve, reject) => {
    if (typeof html2pdf !== 'undefined') { resolve(); return; }
    if (_html2pdfLoading) {
      // Aguardar carregamento já em curso
      const check = setInterval(() => {
        if (typeof html2pdf !== 'undefined') { clearInterval(check); resolve(); }
      }, 80);
      return;
    }
    _html2pdfLoading = true;
    const s = document.createElement('script');
    s.src = _HTML2PDF_CDN;
    s.onload  = () => { _html2pdfLoading = false; _html2pdfReady = true; resolve(); };
    s.onerror = () => { _html2pdfLoading = false; reject(new Error('Falha ao carregar html2pdf')); };
    document.head.appendChild(s);
  });
}

async function exportarPDF(areaId, nomeFile, orientation, format, opts) {
  const el = document.getElementById(areaId);
  if (!el) { if (window.toast) (window.toast||function(){})('Nenhum documento para exportar.', 'warning'); return; }

  // Carregar html2pdf sob-demanda se ainda não estiver disponível
  if (typeof html2pdf === 'undefined') {
    const btn = document.querySelector('[data-pdf-area="'+areaId+'"]');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ A preparar...'; }
    try {
      await _carregarHtml2pdf();
    } catch(e) {
      if (window.toast) (window.toast||function(){})('Erro ao carregar biblioteca PDF: ' + e.message, 'error');
      if (btn) { btn.disabled = false; btn.innerHTML = '📄 PDF'; }
      return;
    }
  }
  orientation = orientation || 'portrait';
  format      = format      || 'a4';
  opts        = opts        || {};
  const fsScale      = opts.fsScale      || 1;
  const fontOverride = opts.fontOverride || '';
  const centerContent= opts.centerContent|| false;
  const forcePages   = opts.forcePages   || 0;
  const mgOpt        = opts.mg           || {};

  const S = window.S || {};
  const mgDef = ((window.S||{}).margens) || { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
  const mg = [
    mgOpt.top   !== undefined ? mgOpt.top   : (parseFloat(mgDef.top)  || 10),
    mgOpt.right !== undefined ? mgOpt.right : (parseFloat(mgDef.right)|| 10),
    mgOpt.bot   !== undefined ? mgOpt.bot   : (parseFloat(mgDef.bot)  || 10),
    mgOpt.left  !== undefined ? mgOpt.left  : (parseFloat(mgDef.left) || 10),
  ];

  // Btn pode já estar definido no bloco de lazy loading acima; reutilizá-lo ou seleccioná-lo
  const btn = document.querySelector('[data-pdf-area="'+areaId+'"]');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ A gerar PDF...'; }

  const wrapper = document.createElement('div');
  wrapper.style.cssText = [
    'position:fixed',
    'top:0', 'left:0',
    'width:' + (format === 'a3' ? '420mm' : '297mm'),
    'z-index:-9999',
    'opacity:0',
    'pointer-events:none',
    'background:white',
    'overflow:visible'
  ].join(';');
  const clone = el.cloneNode(true);
  clone.style.background = 'white';
  clone.style.color = '#111';
  clone.querySelectorAll('.no-print, [class*="no-print"]').forEach(x => x.remove());

  // Calcular escala real para forçar nº de páginas
  let realFsScale = fsScale;
  if (forcePages > 0) {
    const contentH = el.scrollHeight || el.offsetHeight || 1000;
    const PX_PER_MM = 3.7795;
    let pageH = format === 'a3' ? 420 : 297;
    if (orientation === 'landscape') pageH = format === 'a3' ? 297 : 210;
    const onePageH = (pageH - mg[0] - mg[2]) * PX_PER_MM;
    realFsScale = Math.min(1.5, Math.max(0.4, (forcePages * onePageH) / contentH));
  }

  // Aplicar escala e fonte ao clone
  if (realFsScale !== 1 || fontOverride || centerContent) {
    const allEls = [clone, ...clone.querySelectorAll('*')];
    allEls.forEach(e => {
      if (!(e instanceof HTMLElement)) return;
      if (fontOverride) e.style.fontFamily = fontOverride;
      if (realFsScale !== 1) {
        const inlineFs = e.style.fontSize;
        if (inlineFs && inlineFs.includes('px')) {
          const orig = parseFloat(inlineFs);
          if (!isNaN(orig)) e.style.fontSize = (orig * realFsScale) + 'px';
        }
      }
      if (centerContent && (e === clone || e.tagName === 'DIV')) {
        if (e.style.textAlign === '' || e.style.textAlign === 'left') e.style.textAlign = 'center';
      }
    });
  }

  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);

  const opt = {
    margin: mg,
    filename: (nomeFile || areaId) + '_' + orientation + '_' + format.toUpperCase() + '.pdf',
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: {
      scale: 2,
      useCORS: true,
      logging: false,
      letterRendering: true,
      backgroundColor: '#ffffff',
      windowWidth: wrapper.scrollWidth,
      scrollX: 0, scrollY: 0
    },
    jsPDF: { unit: 'mm', format: format, orientation: orientation },
    pagebreak: { mode: ['css', 'legacy'] }
  };

  // Nota: html2canvas (usado internamente pelo html2pdf) requer acesso
  // ao DOM e não pode correr num Web Worker. A geração de PDF mantém-se
  // na thread principal, mas agora o utilizador vê um overlay não-bloqueante
  // durante o processo, o que elimina a percepção de congelamento da UI.
  _mostrarOverlayPDF(true);

  html2pdf().set(opt).from(clone).save()
    .then(() => {
      document.body.removeChild(wrapper);
      _mostrarOverlayPDF(false);
      if (btn) { btn.disabled = false; btn.innerHTML = '📄 PDF'; }
      if (window.toast) (window.toast||function(){})('PDF exportado! (' + format.toUpperCase() + ' ' + (orientation === 'portrait' ? 'Retrato' : 'Horizontal') + ')', 'success');
    })
    .catch(err => {
      document.body.removeChild(wrapper);
      _mostrarOverlayPDF(false);
      if (btn) { btn.disabled = false; btn.innerHTML = '📄 PDF'; }
      if (window.toast) (window.toast||function(){})('Erro ao gerar PDF: ' + (err.message || err), 'error');
    });
}

// Injectar botões PDF nas barras de acção de cada módulo
function _injectPdfButtons() {
  const defs = [
    { actionSel: '#btn-print-mp',   areaId: 'mp-print-area',      label: 'Mini-Pauta' },
    { actionSel: '#btn-print-pt',   areaId: 'pt-print-area',      label: 'Pauta_Trim' },
    { actionSel: '#btn-print-pg',   areaId: 'pg-print-area',      label: 'Pauta_Geral' },
    { actionSel: '#btn-print-conselho', areaId: 'cn-print-area', label: 'Conselho_Notas' },
    { actionSel: '#btn-print-bol',  areaId: 'bol-print-area',     label: 'Boletim' },
    { actionSel: '#btn-print-ter',  areaId: 'ter-print-area',     label: 'Termo_Frequencia' },
    { actionSel: '#btn-print-cert', areaId: 'cert-print-area',    label: 'Certificado' },
    { actionSel: '#btn-print-cart', areaId: 'cartao-print-area',  label: 'Cartoes' },
  ];
  defs.forEach(def => {
    const refBtn = document.querySelector(def.actionSel);
    if (!refBtn) return;
    if (refBtn.parentNode.querySelector('[data-pdf-area="'+def.areaId+'"]')) return;
    const btn = document.createElement('button');
    btn.className = 'btn btn-s btn-sm';
    btn.setAttribute('data-pdf-area', def.areaId);
    btn.innerHTML = '📄 PDF';
    btn.title = 'Exportar como PDF (escolher layout)';
    btn.style.cssText = 'background:linear-gradient(135deg,#7c3aed,#4f46e5);color:#fff;border:none';
    btn.addEventListener('click', () => _abrirModalPdf(def.areaId, def.label + '_' + new Date().toISOString().slice(0,10)));
    refBtn.parentNode.insertBefore(btn, refBtn);
  });
}

// Tentar injectar ao carregar e também ao mudar de tab (conteúdo gerado dinamicamente)
document.addEventListener('DOMContentLoaded', () => setTimeout(_injectPdfButtons, 800));
// Observar mudanças no DOM para reinjectar após conteúdo dinâmico
const _pdfObserver = new MutationObserver(() => _injectPdfButtons());
setTimeout(() => {
  const content = document.getElementById('content');
  if (content) _pdfObserver.observe(content, { childList: true, subtree: true });
}, 1000);


// ═══════════════════════════════════════════════════════════════
// 2. BANNER MODO OFFLINE + FILA DE OPERAÇÕES PENDENTES
// ═══════════════════════════════════════════════════════════════
const _offlineQueue = [];
let _offlineBannerEl = null;

function _criarBannerOffline() {
  if (_offlineBannerEl) return;
  _offlineBannerEl = document.createElement('div');
  _offlineBannerEl.id = 'sge-offline-banner';
  _offlineBannerEl.style.cssText = [
    'position:fixed;bottom:0;left:0;right:0;z-index:9998',
    'background:linear-gradient(135deg,#1e293b,#0f172a)',
    'border-top:2px solid #f59e0b',
    'padding:10px 20px',
    'display:none',
    'align-items:center',
    'justify-content:space-between',
    'gap:12px',
    'font-family:Outfit,sans-serif',
    'font-size:13px',
    'box-shadow:0 -4px 20px rgba(0,0,0,.4)',
    'transition:all .3s'
  ].join(';');
  _offlineBannerEl.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0">
      <span style="font-size:18px">📵</span>
      <div>
        <div style="font-weight:700;color:#fde68a">Modo Offline</div>
        <div style="font-size:11px;color:#94a3b8" id="offline-banner-msg">As alterações são guardadas localmente e sincronizadas quando a ligação for restabelecida.</div>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
      <div id="offline-queue-badge" style="display:none;background:#f59e0b;color:#1a1100;border-radius:20px;padding:3px 10px;font-size:11px;font-weight:700"></div>
      <button id="offline-banner-retry" style="padding:5px 14px;border-radius:6px;border:1px solid #f59e0b;background:transparent;color:#fde68a;font-size:12px;cursor:pointer;font-family:Outfit,sans-serif;font-weight:600" onclick="_offlineRetrySync()">🔄 Tentar Agora</button>
      <button onclick="document.getElementById('sge-offline-banner').style.display='none'" style="padding:5px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#94a3b8;font-size:14px;cursor:pointer">✕</button>
    </div>
  `;
  document.body.appendChild(_offlineBannerEl);
}

function _actualizarBannerOffline() {
  _criarBannerOffline();
  const online = navigator.onLine;
  _offlineBannerEl.style.display = online ? 'none' : 'flex';
  const qBadge = document.getElementById('offline-queue-badge');
  if (qBadge) {
    const syncQ = window._syncQueue;
    const n = syncQ ? syncQ.size : 0;
    if (n > 0) {
      qBadge.style.display = 'inline-block';
      qBadge.textContent = n + ' operaç' + (n === 1 ? 'ão' : 'ões') + ' pendente' + (n === 1 ? '' : 's');
    } else {
      qBadge.style.display = 'none';
    }
  }
  // Também actualizar o msg
  const msg = document.getElementById('offline-banner-msg');
  if (msg) {
    const syncQ = window._syncQueue;
    const n = syncQ ? syncQ.size : 0;
    if (!online && n > 0) {
      msg.textContent = n + ' operaç' + (n === 1 ? 'ão' : 'ões') + ' local' + (n !== 1 ? 'ais' : '') + ' aguarda' + (n === 1 ? '' : 'm') + ' sincronização.';
    } else if (!online) {
      msg.textContent = 'As alterações são guardadas localmente e sincronizadas quando a ligação for restabelecida.';
    }
  }
}

window._offlineRetrySync = function() {
  if (!navigator.onLine) {
    if (window.toast) (window.toast||function(){})('Ainda sem ligação à internet.', 'warning');
    return;
  }
  if (window.flushSyncQueue) {
    window.flushSyncQueue(true);
    if (window.toast) (window.toast||function(){})('A sincronizar...', 'info', 2000);
    setTimeout(_actualizarBannerOffline, 1500);
  }
};

// Hook nos eventos de rede
window.addEventListener('online', () => {
  _actualizarBannerOffline();
  if (window.toast) (window.toast||function(){})('✅ Ligação restabelecida! A sincronizar dados...', 'success', 4000);
  setTimeout(_actualizarBannerOffline, 2000);
});
window.addEventListener('offline', () => {
  _actualizarBannerOffline();
  if (window.toast) (window.toast||function(){})('📵 Sem ligação. A trabalhar offline — dados guardados localmente.', 'warning', 5000);
});

// Verificar estado periodicamente
setInterval(_actualizarBannerOffline, 5000);
setTimeout(_actualizarBannerOffline, 1500);


// ═══════════════════════════════════════════════════════════════
// 3. VALIDAÇÃO DE NOTAS EM TEMPO REAL (0–20)
// Intercepta inputs de notas em toda a aplicação
// ═══════════════════════════════════════════════════════════════
function _validarInputNota(inp) {
  const raw = inp.value.trim();
  if (raw === '' || raw === null) {
    inp.style.borderColor = '';
    inp.style.background = '';
    inp.title = '';
    return true;
  }
  const v = parseFloat(raw);
  if (isNaN(v) || v < 0 || v > 20) {
    inp.style.borderColor = '#ef4444';
    inp.style.background = 'rgba(239,68,68,.08)';
    inp.title = '⚠️ Nota inválida: deve estar entre 0 e 20';
    // Mostrar tooltip visual se não existir
    let tip = inp._sgeTip;
    if (!tip) {
      tip = document.createElement('div');
      tip.style.cssText = 'position:absolute;background:#ef4444;color:#fff;font-size:10px;font-weight:700;padding:3px 8px;border-radius:5px;z-index:9999;pointer-events:none;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.3)';
      tip.textContent = '⚠️ Nota deve ser 0–20';
      document.body.appendChild(tip);
      inp._sgeTip = tip;
    }
    const r = inp.getBoundingClientRect();
    tip.style.left = r.left + 'px';
    tip.style.top = (r.top - 28 + window.scrollY) + 'px';
    tip.style.display = 'block';
    setTimeout(() => { if (tip) tip.style.display = 'none'; }, 2500);
    return false;
  } else {
    // Nota válida: manter o aspecto normal do campo, sem realce verde.
    inp.style.borderColor = '';
    inp.style.background = '';
    inp.title = '';
    if (inp._sgeTip) inp._sgeTip.style.display = 'none';
    return true;
  }
}

function _sanitizarNota(inp) {
  const v = parseFloat(inp.value);
  if (!isNaN(v)) {
    if (v < 0) inp.value = '0';
    if (v > 20) inp.value = '20';
  }
}

// Delegação de eventos para todos os inputs de notas (type=number, max=20)
document.addEventListener('input', function(e) {
  const t = e.target;
  if (!t || t.tagName !== 'INPUT') return;
  const isNotaInput = (
    (t.type === 'number' && (t.max === '20' || t.getAttribute('max') === '20')) ||
    t.classList.contains('nota-inp') ||
    t.dataset.campo && ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3'].includes(t.dataset.campo)
  );
  if (!isNotaInput) return;
  _validarInputNota(t);
}, true);

document.addEventListener('blur', function(e) {
  const t = e.target;
  if (!t || t.tagName !== 'INPUT') return;
  const isNotaInput = (
    (t.type === 'number' && (t.max === '20' || t.getAttribute('max') === '20')) ||
    t.dataset.campo && ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3'].includes(t.dataset.campo)
  );
  if (!isNotaInput) return;
  _sanitizarNota(t);
  _validarInputNota(t);
}, true);

// Validação ao submeter notas (intercepta saveNota original)
const _origSaveNota = window.saveNota;
if (typeof _origSaveNota === 'function') {
  window.saveNota = async function(aid, disc, ano, campo, valor) {
    if (valor !== null && valor !== undefined) {
      const v = parseFloat(valor);
      if (!isNaN(v) && (v < 0 || v > 20)) {
        if (window.toast) (window.toast||function(){})('⚠️ Nota inválida: ' + v + ' — deve estar entre 0 e 20.', 'error');
        return;
      }
    }
    return _origSaveNota(aid, disc, ano, campo, valor);
  };
}


// ═══════════════════════════════════════════════════════════════
// 4. PESQUISA GLOBAL
// Barra de pesquisa rápida acessível de qualquer módulo
// ═══════════════════════════════════════════════════════════════
let _globalSearchOpen = false;
let _globalSearchOverlay = null;

function _criarPesquisaGlobal() {
  if (_globalSearchOverlay) return;
  const ov = document.createElement('div');
  ov.id = 'sge-global-search-overlay';
  ov.style.cssText = [
    'position:fixed;inset:0;z-index:99990',
    'background:rgba(0,0,0,.75)',
    'backdrop-filter:blur(6px)',
    'display:none;align-items:flex-start;justify-content:center',
    'padding:60px 16px 16px',
    'font-family:Outfit,sans-serif'
  ].join(';');
  ov.innerHTML = `
    <div style="background:var(--bg1,#1e293b);border:1px solid var(--br2,#475569);border-radius:16px;padding:20px;width:100%;max-width:640px;box-shadow:0 24px 80px rgba(0,0,0,.6);animation:fadeUp .2s ease">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">
        <span style="font-size:20px">🔍</span>
        <input id="gs-input" type="text" placeholder="Pesquisar alunos, notas, utilizadores..." autocomplete="off"
          style="flex:1;padding:10px 14px;background:var(--inp,#0f172a);border:1px solid var(--br,#334155);border-radius:8px;color:var(--tx,#f1f5f9);font-family:Outfit,sans-serif;font-size:15px;outline:none">
        <button id="gs-close" style="padding:6px 12px;border-radius:8px;border:1px solid var(--br2,#475569);background:transparent;color:var(--tx2,#94a3b8);cursor:pointer;font-size:13px">ESC</button>
      </div>
      <div id="gs-filters" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
        <button class="gs-filter active" data-filter="all" style="padding:4px 12px;border-radius:20px;border:1px solid var(--ac,#3b82f6);background:rgba(59,130,246,.15);color:var(--ac,#3b82f6);font-size:11px;font-weight:600;cursor:pointer;font-family:Outfit,sans-serif">Tudo</button>
        <button class="gs-filter" data-filter="alunos" style="padding:4px 12px;border-radius:20px;border:1px solid var(--br2,#475569);background:transparent;color:var(--tx2,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;font-family:Outfit,sans-serif">👥 Alunos</button>
        <button class="gs-filter" data-filter="users" style="padding:4px 12px;border-radius:20px;border:1px solid var(--br2,#475569);background:transparent;color:var(--tx2,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;font-family:Outfit,sans-serif">👤 Utilizadores</button>
        <button class="gs-filter" data-filter="notas" style="padding:4px 12px;border-radius:20px;border:1px solid var(--br2,#475569);background:transparent;color:var(--tx2,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;font-family:Outfit,sans-serif">📊 Notas</button>
      </div>
      <div id="gs-results" style="max-height:420px;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        <div style="text-align:center;color:var(--tx3,#64748b);font-size:13px;padding:24px">Digite para pesquisar...</div>
      </div>
      <div style="margin-top:12px;font-size:11px;color:var(--tx3,#64748b);display:flex;gap:16px">
        <span>↑↓ Navegar</span><span>Enter Abrir</span><span>ESC Fechar</span>
        <span style="margin-left:auto">Ctrl+K ou 🔍 para abrir</span>
      </div>
    </div>
  `;
  document.body.appendChild(ov);
  _globalSearchOverlay = ov;

  // Fechar ao clicar fora
  ov.addEventListener('click', e => { if (e.target === ov) fecharPesquisaGlobal(); });
  document.getElementById('gs-close').addEventListener('click', fecharPesquisaGlobal);

  // Filtros
  let _gsFilter = 'all';
  ov.querySelectorAll('.gs-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      ov.querySelectorAll('.gs-filter').forEach(b => {
        b.style.background = 'transparent';
        b.style.borderColor = 'var(--br2,#475569)';
        b.style.color = 'var(--tx2,#94a3b8)';
      });
      btn.style.background = 'rgba(59,130,246,.15)';
      btn.style.borderColor = 'var(--ac,#3b82f6)';
      btn.style.color = 'var(--ac,#3b82f6)';
      _gsFilter = btn.dataset.filter;
      _runGlobalSearch(document.getElementById('gs-input').value, _gsFilter);
    });
  });

  // Input
  let _gsDebounce = null;
  document.getElementById('gs-input').addEventListener('input', e => {
    clearTimeout(_gsDebounce);
    _gsDebounce = setTimeout(() => _runGlobalSearch(e.target.value, _gsFilter), 220);
  });

  // Teclado
  document.getElementById('gs-input').addEventListener('keydown', e => {
    if (e.key === 'Escape') fecharPesquisaGlobal();
    if (e.key === 'ArrowDown') { e.preventDefault(); _gsNavResults(1); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); _gsNavResults(-1); }
    if (e.key === 'Enter') { e.preventDefault(); _gsActivateSelected(); }
  });
}

let _gsSelectedIdx = -1;
function _gsNavResults(dir) {
  const items = document.querySelectorAll('.gs-result-item');
  if (!items.length) return;
  _gsSelectedIdx = Math.max(0, Math.min(items.length - 1, _gsSelectedIdx + dir));
  items.forEach((el, i) => {
    el.style.background = i === _gsSelectedIdx ? 'rgba(59,130,246,.15)' : '';
    el.style.borderColor = i === _gsSelectedIdx ? 'var(--ac,#3b82f6)' : 'var(--br,#334155)';
  });
  items[_gsSelectedIdx]?.scrollIntoView({ block: 'nearest' });
}

function _gsActivateSelected() {
  const items = document.querySelectorAll('.gs-result-item');
  if (_gsSelectedIdx >= 0 && items[_gsSelectedIdx]) items[_gsSelectedIdx].click();
}

async function _runGlobalSearch(q, filter) {
  const res = document.getElementById('gs-results');
  if (!res) return;
  q = (q || '').trim().toLowerCase();
  if (!q || q.length < 2) {
    res.innerHTML = '<div style="text-align:center;color:var(--tx3,#64748b);font-size:13px;padding:24px">Digite pelo menos 2 caracteres...</div>';
    return;
  }
  res.innerHTML = '<div style="text-align:center;color:var(--tx3,#64748b);font-size:13px;padding:24px">🔍 A pesquisar...</div>';
  _gsSelectedIdx = -1;

  const results = [];
  const dbAll = (window._sgeInternal ? window._sgeInternal.getDbAll() : null) || window.dbAll;
  if (!dbAll) { res.innerHTML = '<div style="color:#ef4444;padding:20px;text-align:center">Base de dados não disponível.</div>'; return; }

  // Pesquisar alunos
  if (filter === 'all' || filter === 'alunos') {
    try {
      const alunos = await (typeof getAllAlunosAno==='function' ? getAllAlunosAno() : dbAll('alunos')); // OPT-1
      const S = window.S || {};
      alunos.filter(a =>
        (a.nome && a.nome.toLowerCase().includes(q)) ||
        (a.processo && String(a.processo).includes(q)) ||
        (a.enc && a.enc.toLowerCase().includes(q))
      ).slice(0, 12).forEach(a => {
        const isActual = a.anoLectivo === (window.S||{}).ano;
        results.push({
          tipo: 'aluno', icon: '👥',
          titulo: a.nome,
          sub: (window.CLASSES_MAP && window.CLASSES_MAP[a.classe] ? window.CLASSES_MAP[a.classe] : a.classe) +
               (a.turma ? ' · T.' + a.turma : '') + ' · ' + a.anoLectivo +
               (a.processo ? ' · Proc. ' + a.processo : ''),
          badge: isActual ? 'Actual' : a.anoLectivo,
          badgeColor: isActual ? '#22c55e' : '#64748b',
          action: () => {
            fecharPesquisaGlobal();
            const _st1 = window._sgeInternal ? window._sgeInternal.getShowTab() : window.showTab; if (_st1) _st1('dados');
            setTimeout(() => {
              const s = document.getElementById('da-search');
              if (s) { s.value = a.nome; s.dispatchEvent(new Event('input')); }
            }, 400);
          }
        });
      });
    } catch(e) {}
  }

  // Pesquisar utilizadores
  if (filter === 'all' || filter === 'users') {
    try {
      const users = await dbAll('users');
      users.filter(u =>
        (u.nome && u.nome.toLowerCase().includes(q)) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        (u.cargo && u.cargo.toLowerCase().includes(q))
      ).slice(0, 6).forEach(u => {
        results.push({
          tipo: 'utilizador', icon: '👤',
          titulo: u.nome,
          sub: u.email + ' · ' + u.cargo,
          badge: u.status === 'approved' ? 'Aprovado' : 'Pendente',
          badgeColor: u.status === 'approved' ? '#22c55e' : '#f59e0b',
          action: () => {
            fecharPesquisaGlobal();
            const cu = window.currentUser;
            const _st2 = window._sgeInternal ? window._sgeInternal.getShowTab() : window.showTab; if (cu && cu.role === 'admin' && _st2) _st2('users');
          }
        });
      });
    } catch(e) {}
  }

  // Pesquisar notas (por nome do aluno + disciplina)
  if (filter === 'all' || filter === 'notas') {
    try {
      const alunos = await (typeof getAllAlunosAno==='function' ? getAllAlunosAno() : dbAll('alunos')); // OPT-1
      const notas = await getAllNotasAno(); // OPT-5
      const S = window.S || {};
      alunos.filter(a => a.anoLectivo === (window.S||{}).ano && a.nome && a.nome.toLowerCase().includes(q))
        .slice(0, 5).forEach(a => {
          const notasAluno = notas.filter(n => n.alunoId === a.id && n.anoLectivo === (window.S||{}).ano);
          const discsComNota = notasAluno.filter(n => n.mt1 || n.mt2 || n.mt3).length;
          if (discsComNota > 0) {
            const calcMFD = window.calcMFD;
            const getN = window.getN;
            const discs2 = window.discs;
            let mediaGeral = null;
            if (calcMFD && getN && discs2) {
              const dd = discs2(a);
              const mfds = dd.map(d => {
                const n = getN(notas, a.id, d, (window.S||{}).ano);
                return calcMFD(n.mt1, n.mt2, n.mt3);
              }).filter(v => v !== null);
              if (mfds.length) mediaGeral = (mfds.reduce((s,v) => s+v, 0) / mfds.length).toFixed(2);
            }
            results.push({
              tipo: 'nota', icon: '📊',
              titulo: a.nome + ' — Notas',
              sub: (window.CLASSES_MAP?.[a.classe] || a.classe) + (a.turma ? ' · T.'+a.turma : '') +
                   ' · ' + discsComNota + ' disciplina' + (discsComNota !== 1 ? 's' : '') + ' com notas' +
                   (mediaGeral ? ' · Média geral: ' + mediaGeral : ''),
              badge: mediaGeral ? (parseFloat(mediaGeral) >= 10 ? '✅' : '⚠️') + ' ' + mediaGeral : '',
              badgeColor: mediaGeral && parseFloat(mediaGeral) >= 10 ? '#22c55e' : '#f59e0b',
              action: () => {
                fecharPesquisaGlobal();
                const _st3 = window._sgeInternal ? window._sgeInternal.getShowTab() : window.showTab; if (_st3) _st3('boletim');
                setTimeout(() => {
                  const bc = document.getElementById('bol-cls');
                  const bt = document.getElementById('bol-trm');
                  if (bc) { bc.value = a.classe; bc.dispatchEvent(new Event('change')); }
                  setTimeout(() => { if (bt) { bt.value = a.turma; bt.dispatchEvent(new Event('change')); } }, 200);
                }, 400);
              }
            });
          }
        });
    } catch(e) {}
  }

  if (!results.length) {
    res.innerHTML = '<div style="text-align:center;color:var(--tx3,#64748b);font-size:13px;padding:24px">Nenhum resultado para "<strong>' + q + '"</strong></div>';
    return;
  }

  res.innerHTML = results.map((r, i) => `
    <div class="gs-result-item" style="display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:10px;border:1px solid var(--br,#334155);cursor:pointer;transition:.15s" data-idx="${i}">
      <span style="font-size:20px;flex-shrink:0">${r.icon}</span>
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:13px;color:var(--tx,#f1f5f9);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.titulo}</div>
        <div style="font-size:11px;color:var(--tx2,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${r.sub}</div>
      </div>
      ${r.badge ? `<span style="background:${r.badgeColor}22;color:${r.badgeColor};border:1px solid ${r.badgeColor}44;border-radius:12px;padding:2px 8px;font-size:10px;font-weight:700;flex-shrink:0">${r.badge}</span>` : ''}
    </div>
  `).join('');

  // Bind cliques
  res.querySelectorAll('.gs-result-item').forEach((el, i) => {
    el.addEventListener('click', () => results[i].action && results[i].action());
    el.addEventListener('mouseenter', () => {
      _gsSelectedIdx = i;
      res.querySelectorAll('.gs-result-item').forEach((x, j) => {
        x.style.background = j === i ? 'rgba(59,130,246,.1)' : '';
      });
    });
  });
}

function abrirPesquisaGlobal() {
  _criarPesquisaGlobal();
  _globalSearchOpen = true;
  _globalSearchOverlay.style.display = 'flex';
  setTimeout(() => document.getElementById('gs-input')?.focus(), 80);
}

function fecharPesquisaGlobal() {
  if (_globalSearchOverlay) _globalSearchOverlay.style.display = 'none';
  _globalSearchOpen = false;
}

// Atalho de teclado Ctrl+K
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); abrirPesquisaGlobal(); }
  if (e.key === 'Escape' && _globalSearchOpen) fecharPesquisaGlobal();
});

// Adicionar botão de pesquisa global na topbar
function _injectGlobalSearchBtn() {
  const topRight = document.querySelector('#topbar .tb-right');
  if (!topRight) return;
  if (document.getElementById('btn-global-search')) return;
  const btn = document.createElement('button');
  btn.id = 'btn-global-search';
  btn.title = 'Pesquisa Global (Ctrl+K)';
  btn.innerHTML = '🔍';
  btn.style.cssText = 'background:var(--bg2);border:1px solid var(--br);border-radius:8px;padding:6px 10px;cursor:pointer;color:var(--tx);font-size:15px;transition:.2s';
  btn.addEventListener('click', abrirPesquisaGlobal);
  topRight.insertBefore(btn, topRight.firstChild);
}
setTimeout(_injectGlobalSearchBtn, 500);




// ═══════════════════════════════════════════════════════════════
// 6. PAGINAÇÃO DA LISTA DE ALUNOS
// Limita a 50 alunos por página com navegação
// ═══════════════════════════════════════════════════════════════
const _AL_PER_PAGE = 50;
let _alPage = 1;
let _alTotal = 0;
let _alAllRendered = [];

// Interceptar o loadAlunos original para aplicar paginação
function _aplicarPaginacaoAlunos() {
  const origLoadAlunos = window.loadAlunos;
  if (!origLoadAlunos || origLoadAlunos._paginado) return;

  window.loadAlunos = async function() {
    // Executar o load original primeiro
    await origLoadAlunos();
    // Agora aplicar paginação ao tbody
    _paginarTabelaAlunos();
  };
  window.loadAlunos._paginado = true;
}

function _paginarTabelaAlunos() {
  const tbody = document.getElementById('al-tbody');
  if (!tbody) return;
  const rows = Array.from(tbody.querySelectorAll('tr'));
  _alTotal = rows.length;
  if (_alTotal <= _AL_PER_PAGE) {
    // Remover paginação se existir e não for necessária
    const pag = document.getElementById('al-pagination');
    if (pag) pag.remove();
    return;
  }
  // Guardar todas as linhas
  _alAllRendered = rows;
  // Mostrar apenas página actual
  _renderPaginaAlunos(_alPage);
  // Criar/actualizar controlo de paginação
  _criarPaginacaoAlunos();
}

function _renderPaginaAlunos(page) {
  _alPage = page;
  const tbody = document.getElementById('al-tbody');
  if (!tbody || !_alAllRendered.length) return;
  // Limpar tbody
  tbody.innerHTML = '';
  const start = (page - 1) * _AL_PER_PAGE;
  const end = Math.min(start + _AL_PER_PAGE, _alAllRendered.length);
  for (let i = start; i < end; i++) {
    tbody.appendChild(_alAllRendered[i]);
  }
  _actualizarPaginacaoAlunos();
}

function _criarPaginacaoAlunos() {
  const tab = document.getElementById('tab-alunos');
  if (!tab) return;
  let pag = document.getElementById('al-pagination');
  if (!pag) {
    pag = document.createElement('div');
    pag.id = 'al-pagination';
    pag.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;margin-top:14px;flex-wrap:wrap;padding:4px 0';
    // Inserir após a tabela (tentar depois do count label)
    const cnt = document.getElementById('al-count');
    if (cnt && cnt.parentNode) cnt.parentNode.appendChild(pag);
    else tab.appendChild(pag);
  }
  _actualizarPaginacaoAlunos();
}

function _actualizarPaginacaoAlunos() {
  const pag = document.getElementById('al-pagination');
  if (!pag) return;
  const totalPages = Math.ceil(_alTotal / _AL_PER_PAGE);
  if (totalPages <= 1) { pag.innerHTML = ''; return; }

  const start = (_alPage - 1) * _AL_PER_PAGE + 1;
  const end = Math.min(_alPage * _AL_PER_PAGE, _alTotal);

  let html = `<span style="font-size:11px;color:var(--tx3);margin-right:6px">${start}–${end} de ${_alTotal} alunos</span>`;
  // Botão anterior
  html += `<button onclick="_renderPaginaAlunos(${_alPage - 1})" ${_alPage === 1 ? 'disabled' : ''}
    style="padding:5px 12px;border-radius:6px;border:1px solid var(--br2);background:var(--bg2);color:var(--tx2);cursor:pointer;font-size:12px;${_alPage === 1 ? 'opacity:.4;cursor:not-allowed' : ''}">◀ Ant.</button>`;

  // Páginas
  const maxPags = 7;
  let startP = Math.max(1, _alPage - 3);
  let endP = Math.min(totalPages, startP + maxPags - 1);
  if (endP - startP < maxPags - 1) startP = Math.max(1, endP - maxPags + 1);

  for (let p = startP; p <= endP; p++) {
    const isActive = p === _alPage;
    html += `<button onclick="_renderPaginaAlunos(${p})"
      style="padding:5px 10px;border-radius:6px;border:1px solid ${isActive ? 'var(--ac)' : 'var(--br2)'};background:${isActive ? 'var(--ac)' : 'var(--bg2)'};color:${isActive ? '#fff' : 'var(--tx2)'};cursor:pointer;font-size:12px;font-weight:${isActive ? '700' : '500'}">${p}</button>`;
  }

  // Botão próximo
  html += `<button onclick="_renderPaginaAlunos(${_alPage + 1})" ${_alPage === totalPages ? 'disabled' : ''}
    style="padding:5px 12px;border-radius:6px;border:1px solid var(--br2);background:var(--bg2);color:var(--tx2);cursor:pointer;font-size:12px;${_alPage === totalPages ? 'opacity:.4;cursor:not-allowed' : ''}">Próx. ▶</button>`;

  pag.innerHTML = html;
}

// Expor função de navegação globalmente (necessário para onclick inline)
window._renderPaginaAlunos = _renderPaginaAlunos;

// Aplicar paginação após DB estar pronta
setTimeout(_aplicarPaginacaoAlunos, 1200);


// ═══════════════════════════════════════════════════════════════
// 7. ANÁLISE PREDITIVA — ALERTAS ACADÉMICOS
// Identifica alunos em risco de reprovação
// ═══════════════════════════════════════════════════════════════
const RISCO_THRESHOLD = 10;    // média mínima para aprovação
const RISCO_ALERTA_T = 12;     // abaixo disto = alerta amarelo (em risco)

async function analisarAlunosEmRisco() {
  const dbAll = (window._sgeInternal ? window._sgeInternal.getDbAll() : null) || window.dbAll;
  const S = window.S || {};
  const calcMFD = window.calcMFD;
  const getN = window.getN;
  const discs2 = window.discs;
  const CLASSES_MAP = window.CLASSES_MAP || {};

  if (!dbAll || !calcMFD || !getN || !discs2) return [];

  const alunos = await (typeof getAllAlunosAno==='function' ? getAllAlunosAno() : dbAll('alunos')); // OPT-1
  const notas = await getAllNotasAno(); // OPT-5
  const riscos = [];

  const anoAlunos = alunos.filter(a => a.turma); // getAllAlunosAno já filtra por ano activo

  for (const a of anoAlunos) {
    const dd = discs2(a);
    const mediasT = [];
    const discNegativas = { t1: [], t2: [], t3: [] };

    for (const d of dd) {
      const n = getN(notas, a.id, d, (window.S||{}).ano);
      const mt1 = n.mt1 !== null ? parseFloat(n.mt1) : null;
      const mt2 = n.mt2 !== null ? parseFloat(n.mt2) : null;
      const mt3 = n.mt3 !== null ? parseFloat(n.mt3) : null;

      if (mt1 !== null && mt1 < RISCO_THRESHOLD) discNegativas.t1.push({ disc: d, mt: mt1 });
      if (mt2 !== null && mt2 < RISCO_THRESHOLD) discNegativas.t2.push({ disc: d, mt: mt2 });
      if (mt3 !== null && mt3 < RISCO_THRESHOLD) discNegativas.t3.push({ disc: d, mt: mt3 });

      const mfd = calcMFD(mt1, mt2, mt3);
      if (mfd !== null) mediasT.push(mfd);
    }

    if (!mediasT.length) continue;

    const mediaGeral = mediasT.reduce((s, v) => s + v, 0) / mediasT.length;
    const negT12 = discNegativas.t1.length > 0 && discNegativas.t2.length > 0;
    const negT23 = discNegativas.t2.length > 0 && discNegativas.t3.length > 0;
    const negT13 = discNegativas.t1.length > 0 && discNegativas.t3.length > 0;
    const reprovacaoPravavel = negT12 || negT23 || negT13 || mediaGeral < RISCO_THRESHOLD;
    const emRisco = mediaGeral < RISCO_ALERTA_T && mediaGeral >= RISCO_THRESHOLD;

    if (reprovacaoPravavel || emRisco) {
      // Disciplinas mais críticas (negativas em 2+ trimestres)
      const criticas = dd.filter(d => {
        const neg1 = discNegativas.t1.some(x => x.disc === d);
        const neg2 = discNegativas.t2.some(x => x.disc === d);
        const neg3 = discNegativas.t3.some(x => x.disc === d);
        return (neg1 && neg2) || (neg2 && neg3) || (neg1 && neg3);
      });

      riscos.push({
        aluno: a,
        mediaGeral: parseFloat(mediaGeral.toFixed(2)),
        nivel: mediaGeral < RISCO_THRESHOLD ? 'reprovacao' : 'risco',
        discNeg: discNegativas,
        discCriticas: criticas,
        classe: CLASSES_MAP[a.classe] || a.classe,
        trimestresComNegativos: [
          discNegativas.t1.length > 0 ? 'T1' : null,
          discNegativas.t2.length > 0 ? 'T2' : null,
          discNegativas.t3.length > 0 ? 'T3' : null,
        ].filter(Boolean)
      });
    }
  }

  return riscos.sort((a, b) => a.mediaGeral - b.mediaGeral);
}

async function _mostrarPainelAlertas() {
  const mo = document.createElement('div');
  mo.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.8);z-index:99990;display:flex;align-items:center;justify-content:center;padding:16px;font-family:Outfit,sans-serif';
  mo.innerHTML = `<div style="background:var(--bg1);border:2px solid #f59e0b;border-radius:16px;width:100%;max-width:760px;max-height:92vh;overflow:hidden;display:flex;flex-direction:column">
    <div style="padding:18px 22px;border-bottom:1px solid var(--br);display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
      <div>
        <div style="font-size:16px;font-weight:800;color:#f59e0b">🎯 Análise Preditiva — Alunos em Risco</div>
        <div style="font-size:11px;color:var(--tx3);margin-top:3px">Baseado no desempenho actual — médias e disciplinas negativas</div>
      </div>
      <button id="alertas-close" style="background:transparent;border:none;color:var(--tx2);font-size:20px;cursor:pointer;padding:4px 8px">✕</button>
    </div>
    <div id="alertas-body" style="overflow-y:auto;padding:20px;flex:1">
      <div style="text-align:center;padding:32px;color:var(--tx3)">🔍 A analisar dados...</div>
    </div>
  </div>`;
  document.body.appendChild(mo);
  mo.querySelector('#alertas-close').addEventListener('click', () => mo.remove());
  mo.addEventListener('click', e => { if (e.target === mo) mo.remove(); });

  const body = mo.querySelector('#alertas-body');
  try {
    const riscos = await analisarAlunosEmRisco();
    if (!riscos.length) {
      body.innerHTML = `<div style="text-align:center;padding:48px">
        <div style="font-size:48px;margin-bottom:16px">✅</div>
        <div style="font-size:18px;font-weight:700;color:var(--tx)">Sem alunos em risco detectados!</div>
        <div style="font-size:13px;color:var(--tx3);margin-top:8px">Todos os alunos com notas registadas têm médias acima do limiar de alerta (${RISCO_ALERTA_T} valores).</div>
      </div>`;
      return;
    }

    const emRep = riscos.filter(r => r.nivel === 'reprovacao');
    const emRisc = riscos.filter(r => r.nivel === 'risco');

    let html = `
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:20px">
        <div style="background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.3);border-radius:10px;padding:14px;text-align:center">
          <div style="font-size:28px;font-weight:800;color:#ef4444">${emRep.length}</div>
          <div style="font-size:11px;color:#fca5a5;font-weight:600">⚠️ Em Risco de Reprovação</div>
          <div style="font-size:10px;color:var(--tx3);margin-top:3px">Média &lt; ${RISCO_THRESHOLD} ou neg. em 2+ trimestres</div>
        </div>
        <div style="background:rgba(245,158,11,.08);border:1px solid rgba(245,158,11,.3);border-radius:10px;padding:14px;text-align:center">
          <div style="font-size:28px;font-weight:800;color:#f59e0b">${emRisc.length}</div>
          <div style="font-size:11px;color:#fde68a;font-weight:600">🔶 Em Alerta (Atenção)</div>
          <div style="font-size:10px;color:var(--tx3);margin-top:3px">Média entre ${RISCO_THRESHOLD}–${RISCO_ALERTA_T}</div>
        </div>
        <div style="background:rgba(59,130,246,.08);border:1px solid rgba(59,130,246,.3);border-radius:10px;padding:14px;text-align:center">
          <div style="font-size:28px;font-weight:800;color:#3b82f6">${riscos.length}</div>
          <div style="font-size:11px;color:#93c5fd;font-weight:600">📊 Total Identificados</div>
          <div style="font-size:10px;color:var(--tx3);margin-top:3px">De ${(await ((window._sgeInternal ? window._sgeInternal.getDbAll() : null) || window.dbAll)('alunos')).filter(a=>a.anoLectivo===(window.S||{}).ano&&a.turma).length} alunos activos</div>
        </div>
      </div>
    `;

    if (emRep.length) {
      html += `<div style="font-size:12px;font-weight:700;color:#ef4444;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px">🚨 Em Risco de Reprovação (${emRep.length})</div>`;
      html += emRep.map(r => _renderAlertaCard(r, 'reprovacao')).join('');
    }
    if (emRisc.length) {
      html += `<div style="font-size:12px;font-weight:700;color:#f59e0b;text-transform:uppercase;letter-spacing:.5px;margin-bottom:10px;margin-top:${emRep.length?'20px':'0'}">🔶 Em Alerta — Atenção (${emRisc.length})</div>`;
      html += emRisc.map(r => _renderAlertaCard(r, 'risco')).join('');
    }

    body.innerHTML = html;
  } catch(err) {
    body.innerHTML = `<div style="color:#ef4444;padding:20px;text-align:center">Erro ao analisar dados: ${err.message || err}</div>`;
  }
}

function _renderAlertaCard(r, nivel) {
  const cor = nivel === 'reprovacao' ? '#ef4444' : '#f59e0b';
  const corBg = nivel === 'reprovacao' ? 'rgba(239,68,68,.06)' : 'rgba(245,158,11,.06)';
  const corBorder = nivel === 'reprovacao' ? 'rgba(239,68,68,.3)' : 'rgba(245,158,11,.3)';
  const icon = nivel === 'reprovacao' ? '🚨' : '⚠️';
  const tris = r.trimestresComNegativos.join(', ');
  const criticas = r.discCriticas.slice(0, 3).join(', ');
  return `
    <div style="background:${corBg};border:1px solid ${corBorder};border-radius:10px;padding:12px 16px;margin-bottom:8px;display:flex;align-items:flex-start;gap:14px">
      <span style="font-size:22px;flex-shrink:0;margin-top:2px">${icon}</span>
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
          <span style="font-weight:700;font-size:14px;color:var(--tx)">${r.aluno.nome}</span>
          <span style="font-size:10px;background:var(--bg2);border:1px solid var(--br);padding:1px 8px;border-radius:10px;color:var(--tx3)">${r.classe} · T.${r.aluno.turma}</span>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--tx2)">
          <span>📊 Média geral: <strong style="color:${cor}">${r.mediaGeral}</strong></span>
          ${tris ? `<span>📅 Negativos em: <strong>${tris}</strong></span>` : ''}
          ${criticas ? `<span>📚 Disciplinas críticas: <strong>${criticas}</strong></span>` : ''}
        </div>
        ${r.discNeg.t1.length || r.discNeg.t2.length || r.discNeg.t3.length ? `
        <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
          ${r.discNeg.t1.length ? `<span style="background:rgba(59,130,246,.1);border:1px solid rgba(59,130,246,.3);border-radius:6px;padding:2px 8px;font-size:10px;color:#93c5fd">T1: ${r.discNeg.t1.map(x=>x.disc.split(' ').slice(-1)[0]+' ('+x.mt+')').join(', ')}</span>` : ''}
          ${r.discNeg.t2.length ? `<span style="background:rgba(52,211,153,.1);border:1px solid rgba(52,211,153,.3);border-radius:6px;padding:2px 8px;font-size:10px;color:#6ee7b7">T2: ${r.discNeg.t2.map(x=>x.disc.split(' ').slice(-1)[0]+' ('+x.mt+')').join(', ')}</span>` : ''}
          ${r.discNeg.t3.length ? `<span style="background:rgba(244,114,182,.1);border:1px solid rgba(244,114,182,.3);border-radius:6px;padding:2px 8px;font-size:10px;color:#f9a8d4">T3: ${r.discNeg.t3.map(x=>x.disc.split(' ').slice(-1)[0]+' ('+x.mt+')').join(', ')}</span>` : ''}
        </div>` : ''}
      </div>
    </div>
  `;
}

// Injectar botão de alertas no Dashboard
function _injectAlertasBtn() {
  const shActions = document.querySelector('#tab-dashboard .sh-actions');
  if (!shActions) return;
  if (document.getElementById('btn-alertas-preditivos')) return;
  const btn = document.createElement('button');
  btn.id = 'btn-alertas-preditivos';
  btn.className = 'btn btn-sm';
  btn.innerHTML = '🎯 Análise Preditiva';
  btn.style.cssText = 'background:linear-gradient(135deg,#d97706,#f59e0b);color:#1a0a00;border:none;font-weight:700';
  btn.title = 'Analisar alunos em risco de reprovação';
  btn.addEventListener('click', _mostrarPainelAlertas);
  shActions.insertBefore(btn, shActions.firstChild);
}

// Adicionar badge de alertas no dashboard após carregar
const _origLoadDashForAlertas = window.loadDash;
if (typeof _origLoadDashForAlertas === 'function') {
  window.loadDash = async function() {
    await _origLoadDashForAlertas();
    _injectAlertasBtn();
    _injectarCardAlertas();
  };
} else {
  setTimeout(() => { _injectAlertasBtn(); _injectarCardAlertas(); }, 1500);
}

async function _injectarCardAlertas() {
  const dashComparacao = document.getElementById('dash-comparacao-turmas');
  if (!dashComparacao) return;
  if (document.getElementById('dash-alertas-card')) return;

  const riscos = await analisarAlunosEmRisco().catch(() => []);
  if (!riscos.length) return;

  const emRep = riscos.filter(r => r.nivel === 'reprovacao').length;
  const emRisc = riscos.filter(r => r.nivel === 'risco').length;

  const card = document.createElement('div');
  card.id = 'dash-alertas-card';
  card.className = 'card mt';
  card.style.cssText = 'margin-top:14px;border:1px solid rgba(245,158,11,.4);cursor:pointer;transition:.2s';
  card.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
      <div>
        <div class="card-title" style="margin-bottom:6px;color:#f59e0b">🎯 Análise Preditiva — Alunos Identificados</div>
        <div style="display:flex;gap:16px;flex-wrap:wrap">
          ${emRep ? `<span style="font-size:13px;color:#fca5a5">🚨 <strong>${emRep}</strong> em risco de reprovação</span>` : ''}
          ${emRisc ? `<span style="font-size:13px;color:#fde68a">🔶 <strong>${emRisc}</strong> em alerta</span>` : ''}
        </div>
      </div>
      <button class="btn btn-sm" style="background:rgba(245,158,11,.15);color:#f59e0b;border:1px solid rgba(245,158,11,.4)">Ver Detalhes →</button>
    </div>
  `;
  card.addEventListener('click', _mostrarPainelAlertas);
  dashComparacao.parentNode.insertBefore(card, dashComparacao);
}

// ═══════════════════════════════════════════════════════════════
// INICIALIZAÇÃO FINAL
// ═══════════════════════════════════════════════════════════════
setTimeout(() => {
  _injectPdfButtons();
  _injectGlobalSearchBtn();
  _actualizarBannerOffline();
  _aplicarPaginacaoAlunos();
  _injectAlertasBtn();
}, 1000);

console.log('[SGE v3.3] Módulo de melhorias carregado: PDF, Offline Banner, Validação Notas, Pesquisa Global, Firestore Rules, Paginação, Análise Preditiva.');

})();

