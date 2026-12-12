/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — MÓDULO DE MODELOS DE DOCUMENTOS v1.0
 * ══════════════════════════════════════════════════════════════════
 *
 * Contém TODOS os modelos, layouts, estruturas e tipografias
 * de cada documento do sistema:
 *   • Mini-Pauta (minipauta)
 *   • Pauta Trimestral (pautatrim)
 *   • Pauta Geral (pautageral)
 *   • Boletim Individual (boletim)
 *   • Termo de Frequência (termo)
 *   • Certificado (certificado)
 *   • Cartão Escolar (cartao)
 *   • Lista de Alunos (lista)
 *
 * COMO CARREGAR (no index.html, DEPOIS de app.js):
 *   <script src="js/documents-models.js"></script>
 *
 * ══════════════════════════════════════════════════════════════════
 */

(function _sgeDocModels() {
  'use strict';

  // ── Helper: acesso lazy ao estado do sistema ─────────────────────
  function _S()  { return (typeof window.S === 'object' && window.S) ? window.S : {}; }
  function _cls(c) { return typeof window.cls === 'function' ? window.cls(c) : (window.CLASSES_MAP?.[c] || c); }

  // ════════════════════════════════════════════════════════════════
  // 1. REGISTO DE TIPOS DE DOCUMENTOS
  // ════════════════════════════════════════════════════════════════

  const DOC_TIPOS = [
    { id: 'minipauta',  label: 'Mini-Pauta',              icon: '📋', desc: 'Pauta compacta por trimestre, por disciplina.' },
    { id: 'pautatrim',  label: 'Pauta Trimestral',        icon: '📊', desc: 'Pauta completa por trimestre (MAC + NPT + MT).' },
    { id: 'pautageral', label: 'Pauta Geral',             icon: '📑', desc: 'Pauta com médias anuais e situação do aluno.' },
    { id: 'boletim',    label: 'Boletim Individual',      icon: '📄', desc: 'Boletim individual por aluno, 9 por página A4.' },
    { id: 'termo',      label: 'Termo de Frequência',     icon: '📜', desc: 'Termo de frequência e assiduidade por turma.' },
    { id: 'certificado',label: 'Certificado de Ciclo',    icon: '🎓', desc: 'Certificado de conclusão de ciclo de estudos.' },
    { id: 'cartao',     label: 'Cartão Escolar',          icon: '🪪', desc: 'Cartão de identificação do aluno.' },
    { id: 'lista',      label: 'Lista de Alunos',         icon: '📃', desc: 'Lista simples de alunos por turma ou classe.' },
  ];

  // ════════════════════════════════════════════════════════════════
  // 2. SISTEMA DE TIPOGRAFIA — valores padrão por documento
  // ════════════════════════════════════════════════════════════════

  const TYPO_DEFAULTS = {
    certificado: {
      fontFamily:    "'Times New Roman', Times, serif",
      fontSize:      '11.5px',
      fontSizeTable: '10px',
      fontSizeTitle: '14px',
      fontSizeNotas: '12px',
    },
    pautageral: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '10px',
      fontSizeTable: '9px',
      fontSizeTitle: '12px',
      fontSizeNotas: '10px',
    },
    pautatrim: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '10px',
      fontSizeTable: '9px',
      fontSizeTitle: '12px',
      fontSizeNotas: '10px',
    },
    minipauta: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '10px',
      fontSizeTable: '9px',
      fontSizeTitle: '11px',
      fontSizeNotas: '10px',
    },
    boletim: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '11px',
      fontSizeTable: '10px',
      fontSizeTitle: '13px',
      fontSizeNotas: '12px',
    },
    termo: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '11px',
      fontSizeTable: '10px',
      fontSizeTitle: '13px',
      fontSizeNotas: '11px',
    },
    cartao: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '9px',
      fontSizeTable: '8px',
      fontSizeTitle: '11px',
      fontSizeNotas: '9px',
    },
    lista: {
      fontFamily:    'Arial, sans-serif',
      fontSize:      '10px',
      fontSizeTable: '9px',
      fontSizeTitle: '12px',
      fontSizeNotas: '10px',
    },
  };

  /**
   * Obtém a tipografia activa de um documento.
   * Mescla os valores guardados em S.docTipografias com os padrões.
   */
  function getDocTypo(docId) {
    const saved = (_S().docTipografias || {})[docId] || {};
    const def   = TYPO_DEFAULTS[docId] || TYPO_DEFAULTS.pautageral;
    return {
      fontFamily:    saved.fontFamily    || def.fontFamily,
      fontSize:      saved.fontSize      || def.fontSize,
      fontSizeTable: saved.fontSizeTable || def.fontSizeTable,
      fontSizeTitle: saved.fontSizeTitle || def.fontSizeTitle,
      fontSizeNotas: saved.fontSizeNotas || def.fontSizeNotas,
    };
  }

  /**
   * Aplica as variáveis CSS de tipografia ao documento HTML
   * para que os documentos actualizem a fonte em tempo real.
   */
  function _applyDocFont() {
    const Sv = _S();
    const tipografias = Sv.docTipografias || {};
    const root = document.documentElement;

    // Variáveis CSS globais (compatibilidade)
    const certTf = tipografias['certificado'] || {};
    root.style.setProperty('--doc-font-family',     certTf.fontFamily    || TYPO_DEFAULTS.certificado.fontFamily);
    root.style.setProperty('--doc-font-size-base',  certTf.fontSize      || TYPO_DEFAULTS.certificado.fontSize);
    root.style.setProperty('--doc-font-size-table', certTf.fontSizeTable || TYPO_DEFAULTS.certificado.fontSizeTable);
    root.style.setProperty('--doc-font-size-title', certTf.fontSizeTitle || TYPO_DEFAULTS.certificado.fontSizeTitle);

    // Variáveis CSS por documento
    Object.keys(TYPO_DEFAULTS).forEach(function(docId) {
      const tf = tipografias[docId] || TYPO_DEFAULTS[docId] || {};
      root.style.setProperty('--doc-ff-'  + docId, tf.fontFamily    || 'Arial, sans-serif');
      root.style.setProperty('--doc-fs-'  + docId, tf.fontSize      || '11px');
      root.style.setProperty('--doc-fst-' + docId, tf.fontSizeTable || '10px');
      root.style.setProperty('--doc-fsh-' + docId, tf.fontSizeTitle || '13px');
      root.style.setProperty('--doc-fsn-' + docId, tf.fontSizeNotas || '10px');
    });
  }

  // ════════════════════════════════════════════════════════════════
  // 3. CSS DE IMPRESSÃO — estilos comuns a todos os documentos
  // ════════════════════════════════════════════════════════════════

  function _injectPrintCSS() {
    if (document.getElementById('sge-doc-models-style')) return;
    const s = document.createElement('style');
    s.id = 'sge-doc-models-style';
    s.textContent = `
      /* ── Área de impressão ─────────────────────────────────────── */
      .print-zone { background: white; color: #111; }

      /* ── Ocultar elementos fora da impressão ──────────────────── */
      @media print {
        body > *:not(.print-root) { display: none !important; }
        .no-print  { display: none !important; }
        .print-zone { display: block !important; }

        /* Quebra de página explícita */
        .page-break  { page-break-after: always; break-after: page; }
        .no-break    { page-break-inside: avoid; break-inside: avoid; }

        /* Margens de impressão — lidas de S.margens via --pm-* vars */
        @page {
          margin-top:    var(--pm-top,   10mm);
          margin-bottom: var(--pm-bot,   10mm);
          margin-left:   var(--pm-left,  10mm);
          margin-right:  var(--pm-right, 10mm);
        }
      }

      /* ── Tabela padrão de pautas ──────────────────────────────── */
      .sge-table {
        width: 100%;
        border-collapse: collapse;
        font-family: var(--doc-ff-pautageral, Arial, sans-serif);
        font-size: var(--doc-fst-pautageral, 9px);
        color: #111;
      }
      .sge-table th, .sge-table td {
        border: 1px solid #888;
        padding: 3px 5px;
      }
      .sge-table th { background: #f0f4f8; font-weight: 700; text-align: center; }
      .sge-table td { text-align: center; }
      .sge-table td.left { text-align: left; }
      .sge-table .neg { color: #dc2626; font-weight: bold; }
      .sge-table .pos { color: #1d4ed8; }
      .sge-table tr:nth-child(even) { background: #f9fafb; }

      /* ── Cabeçalho institucional ──────────────────────────────── */
      .sge-header {
        text-align: center;
        border-bottom: 2px solid #333;
        padding-bottom: 8px;
        margin-bottom: 8px;
        background: white;
        color: #111;
      }
      .sge-header .esc-logo { margin-bottom: 4px; }
      .sge-header .esc-logo img { height: 50px; display: inline-block; }
      .sge-header .esc-nome {
        font-weight: bold;
        letter-spacing: .5px;
        border-bottom: 1px solid #ccc;
        padding-bottom: 2px;
      }

      /* ── Assinaturas ──────────────────────────────────────────── */
      .sge-sigs {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        margin-top: 16px;
        flex-wrap: wrap;
        gap: 10px;
      }
      .sge-sig-bloco {
        text-align: center;
        min-width: 120px;
        font-family: Arial, sans-serif;
        font-size: 9px;
        color: #111;
      }
      .sge-sig-bloco .sig-cargo { margin-bottom: 24px; font-size: 8px; color: #333; }
      .sge-sig-bloco .sig-linha {
        border-top: 1px solid #333;
        padding-top: 3px;
        font-weight: 600;
      }

      /* ── Boletim individual (9 por A4) ────────────────────────── */
      .sge-boletim-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        grid-template-rows: repeat(3, 1fr);
        gap: 3mm;
        background: white;
        padding: 4mm;
        width: 202mm;
        height: 285mm;
        box-sizing: border-box;
      }
      .sge-boletim-card {
        border: 1.5px solid #333;
        border-radius: 2mm;
        padding: 2mm;
        background: white;
        color: #111;
        box-sizing: border-box;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      .sge-boletim-card .b-header {
        text-align: center;
        border-bottom: 1px solid #bbb;
        padding-bottom: 1mm;
        margin-bottom: 1mm;
        flex-shrink: 0;
      }
      .sge-boletim-card .b-aluno {
        font-size: 7px;
        border-bottom: 1px solid #ddd;
        padding-bottom: 1mm;
        margin-bottom: 1mm;
        flex-shrink: 0;
        line-height: 1.4;
      }
      .sge-boletim-card .b-notas { flex: 1; overflow: hidden; }
      .sge-boletim-card .b-dir {
        font-size: 6px; color: #777;
        border-top: 1px dashed #ddd;
        padding-top: 1mm; margin-top: 1mm;
        flex-shrink: 0;
      }

      /* ── Certificado ──────────────────────────────────────────── */
      .sge-certificado {
        background: white;
        color: #111;
        padding: 24px 28px;
        border-radius: 8px;
        font-family: var(--doc-ff-certificado, 'Times New Roman', Times, serif);
        max-width: 820px;
        margin: 0 auto;
      }
      .sge-certificado .cert-titulo {
        text-align: center;
        margin: 16px 0 6px;
        font-size: 17px;
        font-weight: bold;
        letter-spacing: 3px;
        font-family: Arial, sans-serif;
      }
      .sge-certificado .cert-numero {
        display: flex;
        justify-content: flex-end;
        margin-bottom: 10px;
      }
      .sge-certificado .cert-numero span {
        border: 1.5px solid #333;
        padding: 4px 14px;
        font-size: 11px;
        font-weight: bold;
        font-family: Arial, sans-serif;
      }
      .sge-certificado .cert-texto {
        font-size: var(--doc-fs-certificado, 11.5px);
        line-height: 2.2;
        color: #111;
        margin-bottom: 10px;
        text-align: justify;
      }
      .sge-certificado .cert-rodape {
        margin-top: 20px;
        font-size: 9px;
        color: #666;
        border-top: 1px dashed #bbb;
        padding-top: 6px;
        font-family: Arial, sans-serif;
      }

      /* ── Termo de frequência ──────────────────────────────────── */
      .sge-termo {
        background: white;
        color: #111;
        padding: 20px 24px;
        font-family: var(--doc-ff-termo, Arial, sans-serif);
        font-size: var(--doc-fs-termo, 11px);
        max-width: 820px;
        margin: 0 auto 24px;
        border: 1px solid #ccc;
      }
      .sge-termo .termo-titulo {
        text-align: center;
        font-weight: bold;
        font-size: var(--doc-fsh-termo, 13px);
        margin: 12px 0 8px;
        letter-spacing: 2px;
      }
      .sge-termo .termo-corpo {
        line-height: 2.1;
        text-align: justify;
        margin: 10px 0;
      }

      /* ── Cartão escolar ───────────────────────────────────────── */
      .sge-cartao {
        display: inline-block;
        border: 2px solid #333;
        border-radius: 8px;
        padding: 8px;
        width: 85mm;
        min-height: 54mm;
        background: white;
        color: #111;
        font-family: var(--doc-ff-cartao, Arial, sans-serif);
        font-size: var(--doc-fs-cartao, 9px);
        box-sizing: border-box;
        position: relative;
        overflow: hidden;
      }

      /* ── Lista de alunos ──────────────────────────────────────── */
      .sge-lista-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--doc-fst-lista, 9px);
        font-family: var(--doc-ff-lista, Arial, sans-serif);
        color: #111;
      }
      .sge-lista-table th {
        background: #1e40af;
        color: white;
        padding: 4px 6px;
        text-align: left;
        font-size: 9px;
      }
      .sge-lista-table td {
        padding: 3px 6px;
        border-bottom: 1px solid #ddd;
      }
      .sge-lista-table tr:nth-child(even) td { background: #f0f4f8; }
    `;
    document.head.appendChild(s);
  }

  // ════════════════════════════════════════════════════════════════
  // 4. CABEÇALHO INSTITUCIONAL — gerarCab()
  // ════════════════════════════════════════════════════════════════

  /**
   * Gera o HTML do cabeçalho institucional de um documento.
   * @param {boolean} compact   – true para cabeçalho compacto (mini-pautas)
   * @param {string}  docId     – ID do documento (ex: 'pautageral', 'certificado')
   * @param {object}  infoObj   – info adicional: { classe, turma, periodo, sala, dirTurma, _pautaGeral, _isExame }
   */
  function gerarCab(compact, docId, infoObj) {
    const _docId = docId || 'pautageral';
    const tf  = getDocTypo(_docId);
    const _ff = tf.fontFamily    || 'Arial,sans-serif';
    const _fst = tf.fontSizeTitle || (compact ? '11px' : '13px');
    const _fs  = tf.fontSize      || (compact ? '8px'  : '9px');
    const Sv   = _S();

    const hSig = compact ? '36px' : '50px';
    const sig = Sv.insignia
      ? '<div style="text-align:center;margin-bottom:' + (compact ? '3px' : '5px') + '"><img src="' + Sv.insignia + '" style="height:' + hSig + ';display:inline-block"></div>'
      : '<div style="text-align:center;font-size:' + (compact ? '28px' : '36px') + ';margin-bottom:4px">🏫</div>';

    let html = '<div style="text-align:center;font-family:' + _ff + ';border-bottom:2px solid #333;padding-bottom:' + (compact ? '6px' : '10px') + ';margin-bottom:' + (compact ? '6px' : '10px') + ';background:white;color:#111">'
      + sig
      + '<div style="font-size:' + _fs + ';line-height:1.6;font-weight:bold;color:#111">'     + (Sv.cab1 || '') + '</div>'
      + '<div style="font-size:' + _fs + ';line-height:1.6;font-weight:600;color:#333">'    + (Sv.cab2 || '') + '</div>'
      + '<div style="font-size:' + _fs + ';line-height:1.6;font-weight:600;color:#333">'    + (Sv.cab3 || '') + '</div>'
      + '<div style="font-size:' + _fs + ';line-height:1.6;font-weight:600;color:#333">'    + (Sv.cab4 || '') + '</div>'
      + '<div style="font-size:' + _fst + ';font-weight:bold;margin-top:3px;letter-spacing:.5px;color:#111;border-bottom:1px solid #ccc;padding-bottom:3px">' + (Sv.cab5 || '') + '</div>'
      + '</div>';

    // ── Cabeçalho especial Pauta Geral ──────────────────────────
    if (infoObj && infoObj._pautaGeral) {
      const isExame  = infoObj._isExame;
      const tipoPauta = isExame
        ? 'PAUTA DAS CLASSES DE EXAME DO ENSINO SECUNDÁRIO GERAL'
        : 'PAUTA DAS CLASSES DE TRANSIÇÃO DO ENSINO SECUNDÁRIO GERAL';
      const numPauta  = (Sv.pautaNumero || '_____');
      const anoLect   = (Sv.ano || '____/____').toUpperCase();
      const periodo   = (infoObj.periodo || '').toUpperCase();
      const classeStr = _cls(infoObj.classe).toUpperCase();
      const turmaStr  = ('TURMA ' + infoObj.turma).toUpperCase();
      const salaStr   = infoObj.sala ? ('SALA ' + infoObj.sala).toUpperCase() : '';
      const _fsInfo   = tf.fontSize || '10px';

      html += '<div style="background:white;color:#111;padding:0 0 6px 0;font-family:' + _ff + '">'
        + '<div style="text-align:center;font-weight:800;font-size:12px;letter-spacing:.6px;color:#111;margin-bottom:2px;text-transform:uppercase">'
          + tipoPauta + ' NÚMERO &nbsp; ' + numPauta + ' &nbsp;/ &nbsp;' + anoLect
        + '</div>'
        + '<div style="text-align:center;font-weight:700;font-size:11px;letter-spacing:.4px;color:#111;margin-bottom:4px;border-bottom:1px solid #ccc;padding-bottom:4px;text-transform:uppercase">'
          + (Sv.cab5 || '').toUpperCase()
        + '</div>'
        + '<div style="display:flex;justify-content:space-between;align-items:center;font-size:' + _fsInfo + ';font-weight:600;color:#111;padding:3px 0;flex-wrap:nowrap;gap:4px;text-transform:uppercase">'
          + '<span>ANO LECTIVO: <strong>' + anoLect + '</strong></span>'
          + (periodo ? '<span>PERÍODO: <strong>' + periodo + '</strong></span>' : '')
          + '<span><strong>' + classeStr + '</strong></span>'
          + '<span><strong>' + turmaStr  + '</strong></span>'
          + (salaStr  ? '<span><strong>' + salaStr  + '</strong></span>' : '')
        + '</div>'
      + '</div>';
      return html;
    }

    // ── Linha de info da turma ───────────────────────────────────
    if (infoObj && _docId !== 'termo') {
      const _fsInfo = tf.fontSize || '10px';
      const itens   = [];
      if (infoObj.classe)   itens.push('<span><strong>' + _cls(infoObj.classe) + '</strong></span>');
      if (infoObj.turma)    itens.push('<span>Turma <strong>' + infoObj.turma   + '</strong></span>');
      if (Sv.ano)           itens.push('<span>Ano Lectivo: <strong>' + Sv.ano   + '</strong></span>');
      if (infoObj.periodo)  itens.push('<span>' + infoObj.periodo + '</span>');
      if (infoObj.sala)     itens.push('<span>Sala <strong>' + infoObj.sala     + '</strong></span>');
      if (infoObj.dirTurma) itens.push('<span>Dir. Turma: <strong>' + infoObj.dirTurma + '</strong></span>');
      if (itens.length) {
        html += '<div style="display:flex;justify-content:space-between;align-items:center;'
          + 'font-family:' + _ff + ';font-size:' + _fsInfo + ';color:#333;background:#f8fafc;'
          + 'padding:5px 10px;border-bottom:1px solid #ddd;margin-bottom:6px;flex-wrap:nowrap;gap:4px">'
          + itens.join('')
          + '</div>';
      }
    }
    return html;
  }

  // ── Cabeçalho Pauta Trimestral com VISTO ────────────────────────
  function _gerarCabPautaTrimComVisto(htmlCab) {
    const nomeDir = _S().dir || '_________________________________';
    const vistoHtml =
      '<div style="position:absolute;left:0;top:0;display:flex;flex-direction:column;align-items:center;width:160px;font-family:Arial,sans-serif;color:#111">'
      + '<div style="font-size:8px;font-weight:700;letter-spacing:2px;margin-bottom:5px;text-align:center">VISTO</div>'
      + '<div style="font-size:7.5px;margin-bottom:22px;text-align:center">O/A Director/a do Colégio</div>'
      + '<div style="width:155px;border-top:1px solid #333;padding-top:2px;text-align:center;font-size:7px;font-weight:600">' + nomeDir + '</div>'
      + '</div>';
    return '<div style="position:relative;background:white">' + vistoHtml + htmlCab + '</div>';
  }

  // ════════════════════════════════════════════════════════════════
  // 5. ASSINATURAS — gerarSigs()
  // ════════════════════════════════════════════════════════════════

  function _gerarSigsPautaGeral(sigs) {
    const Sv = _S();
    const local = Sv.pautaLocal || '';
    const dia   = Sv.pautaDia   || '';
    const mes   = Sv.pautaMes   || '';
    const ano   = Sv.pautaAno   || '';
    const dataStr = (local && dia && mes && ano)
      ? local + ', aos ' + dia + ' de ' + mes + ' de ' + ano
      : '___________________________, aos _____ de _________________________ de _________';

    const sigHtml = s =>
      '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;min-width:130px;color:#111">'
      + '<div style="margin-bottom:28px;font-size:8.5px;color:#333;font-style:italic">' + s.cargo + '</div>'
      + '<div style="border-top:1.5px solid #333;padding-top:4px;font-weight:700;font-size:9px">' + s.nome + '</div>'
      + '</div>';

    return '<div style="margin-top:12px;font-family:Arial,sans-serif;color:#111">'
      + '<div style="text-align:center;font-size:9px;color:#333;margin-bottom:8px">' + dataStr + '</div>'
      + '<div style="display:flex;justify-content:space-around;flex-wrap:wrap;gap:12px;align-items:flex-end">'
      + sigs.map(sigHtml).join('')
      + '</div></div>';
  }

  function _gerarSigsPautaTrim(sigs) {
    const Sv = _S();
    const local = Sv.pautaLocal || '';
    const dia   = Sv.pautaDia   || '';
    const mes   = Sv.pautaMes   || '';
    const ano   = Sv.pautaAno   || '';
    const dataStr = (local && dia && mes && ano)
      ? local + ', aos ' + dia + ' de ' + mes + ' de ' + ano
      : '___________________________, aos _____ de _________________________ de _________';

    const sigHtml = (s, isFirst) =>
      '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;min-width:120px;color:#111">'
      + (isFirst ? '<div style="font-size:9px;color:#333;margin-bottom:6px">' + dataStr + '</div>' : '')
      + '<div style="margin-bottom:22px;font-size:8px;color:#333">' + s.cargo + '</div>'
      + '<div style="border-top:1px solid #333;padding-top:3px;font-weight:600">' + s.nome + '</div>'
      + '</div>';

    if (sigs.length === 1) {
      return '<div style="display:flex;justify-content:center;margin-top:8px">' + sigHtml(sigs[0], true) + '</div>';
    }
    if (sigs.length === 2) {
      return '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;width:100%">'
        + sigHtml(sigs[0], true) + sigHtml(sigs[1], false) + '</div>';
    }
    return '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;width:100%;flex-wrap:wrap;gap:8px">'
      + sigs.map((s, i) => sigHtml(s, i === 0)).join('')
      + '</div>';
  }

  /**
   * Gera o HTML das assinaturas para um documento.
   * @param {string} docId – ID do documento
   */
  function gerarSigs(docId) {
    const Sv  = _S();
    const cfg = (Sv.docSigs || {})[docId] || { dir: true };
    const nm  = { dir: Sv.dir, sped: Sv.sped, sadm: Sv.sadm, csec: Sv.csec };
    const cargo = {
      dir:  'O/A Director(a)',
      sped: 'O/A Subdir. Pedagógico/a',
      sadm: 'O/A Subdir. Administrativo/a',
      csec: 'O/A Chefe Secretaria',
    };
    const sigs = [];
    Object.keys(cfg).forEach(k => { if (cfg[k] && nm[k]) sigs.push({ cargo: cargo[k], nome: nm[k], key: k }); });
    if (!sigs.length) return '';

    if (docId === 'pautageral') return _gerarSigsPautaGeral(sigs);
    if (docId === 'pautatrim')  return _gerarSigsPautaTrim(sigs);

    // Formato genérico (com data acima do director)
    const local = Sv.pautaLocal || '';
    const dia   = Sv.pautaDia   || '';
    const mes   = Sv.pautaMes   || '';
    const ano   = Sv.pautaAno   || '';
    let linhaData = '';
    if (local || dia || mes || ano) {
      linhaData = (local && dia && mes && ano)
        ? local + ', aos ' + dia + ' de ' + mes + ' de ' + ano
        : '___________________________, aos _____ de _______________________ de _________';
    }

    const sigHtmlComData = s =>
      '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;min-width:120px;color:#111">'
      + (linhaData ? '<div style="font-size:9px;color:#333;margin-bottom:6px">' + linhaData + '</div>' : '')
      + '<div style="margin-bottom:22px;font-size:8px;color:#333">' + s.cargo + '</div>'
      + '<div style="border-top:1px solid #333;padding-top:3px;font-weight:600">' + s.nome + '</div>'
      + '</div>';

    const sigHtml = s =>
      '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;min-width:120px;color:#111">'
      + '<div style="margin-bottom:22px;font-size:8px;color:#333">' + s.cargo + '</div>'
      + '<div style="border-top:1px solid #333;padding-top:3px;font-weight:600">' + s.nome + '</div>'
      + '</div>';

    if (sigs.length === 1) {
      return '<div style="display:flex;justify-content:center;margin-top:8px">' + sigHtmlComData(sigs[0]) + '</div>';
    }
    if (sigs.length === 2) {
      return '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;width:100%">'
        + sigHtmlComData(sigs[0]) + sigHtml(sigs[1]) + '</div>';
    }
    return '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;width:100%;flex-wrap:wrap;gap:8px">'
      + sigs.map((s, i) => (i === 0 ? sigHtmlComData(s) : sigHtml(s))).join('')
      + '</div>';
  }

  // ════════════════════════════════════════════════════════════════
  // 6. MODELOS DE CADA DOCUMENTO — builders de estrutura HTML
  // ════════════════════════════════════════════════════════════════

  /**
   * Cria a estrutura exterior de um documento imprimível.
   * @param {string} docId      – tipo do documento
   * @param {string} innerHtml  – conteúdo interno
   * @param {string} printId    – id da div de impressão
   */
  function buildDocWrapper(docId, innerHtml, printId) {
    const tf  = getDocTypo(docId);
    const mg  = (_S().margens || {});
    const pid = printId || (docId + '-print-area');
    return '<div id="' + pid + '" class="print-zone sge-doc-' + docId + '" '
      + 'style="background:white;color:#111;font-family:' + tf.fontFamily + ';font-size:' + tf.fontSize + ';'
      + '--pm-top:' + (mg.top || '10mm') + ';--pm-bot:' + (mg.bot || '10mm') + ';'
      + '--pm-left:' + (mg.left || '10mm') + ';--pm-right:' + (mg.right || '10mm') + '">'
      + innerHtml
      + '</div>';
  }

  /**
   * Estrutura do Boletim Individual.
   * @param {object} aluno   – dados do aluno
   * @param {Array}  notas   – array de notas
   * @param {string} tri     – trimestre ('1'|'2'|'3')
   * @param {string} dirNome – nome do director de turma
   * @param {number} seqNum  – número sequencial na turma
   */
  function buildBoletimCard(aluno, notas, tri, dirNome, seqNum) {
    const tf  = getDocTypo('boletim');
    const _ff = tf.fontFamily    || 'Arial, sans-serif';
    const _fs = tf.fontSizeTable || '7px';
    const Sv  = _S();
    const dd  = typeof window.discs === 'function' ? window.discs(aluno) : [];
    const getN = typeof window.getN === 'function' ? window.getN : () => ({ mt1: null, mt2: null, mt3: null });

    let lns = '';
    dd.forEach(d => {
      const n = getN(notas, aluno.id, d, Sv.ano);
      const mac = n['mac' + tri], npt = n['npt' + tri], mt = n['mt' + tri];
      const neg = mt !== null && mt < 10;
      lns += '<tr style="border-bottom:1px solid #eee">'
        + '<td style="padding:0.8px 2px;font-size:' + _fs + ';color:#111;white-space:nowrap;overflow:hidden;max-width:60px">' + d.slice(0, 14) + '</td>'
        + '<td style="text-align:center;font-size:' + _fs + ';color:#555">' + (mac != null ? parseFloat(mac).toFixed(2) : '--') + '</td>'
        + '<td style="text-align:center;font-size:' + _fs + ';color:#555">' + (npt != null ? parseFloat(npt).toFixed(2) : '--') + '</td>'
        + '<td style="text-align:center;font-weight:bold;font-size:' + _fs + ';color:' + (neg ? '#dc2626' : '#1d4ed8') + '">' + (mt != null ? parseFloat(mt).toFixed(2) : '--') + '</td>'
        + '</tr>';
    });

    return '<div style="border:1.5px solid #333;border-radius:2mm;padding:2mm;background:white;color:#111;box-sizing:border-box;overflow:hidden;font-family:' + _ff + ';display:flex;flex-direction:column;">'
      + '<div style="text-align:center;border-bottom:1px solid #bbb;padding-bottom:1mm;margin-bottom:1mm;flex-shrink:0;">'
      + '<div style="font-weight:bold;font-size:7px;color:#111;line-height:1.2">' + (Sv.cab5 || Sv.cab1 || 'SGE') + '</div>'
      + '<div style="font-size:6.5px;font-weight:bold;color:#1e40af;letter-spacing:.3px">BOLETIM — ' + tri + 'º TRIMESTRE</div>'
      + '</div>'
      + '<div style="font-size:7px;border-bottom:1px solid #ddd;padding-bottom:1mm;margin-bottom:1mm;flex-shrink:0;line-height:1.4">'
      + '<strong>' + seqNum + '.</strong> <strong>' + aluno.nome + '</strong><br>'
      + _cls(aluno.classe) + ' T.' + aluno.turma + ' · ' + Sv.ano + ' · Nº ' + aluno.processo
      + '</div>'
      + '<div style="flex:1;overflow:hidden;">'
      + '<table style="width:100%;border-collapse:collapse;">'
      + '<thead><tr style="background:#dbeafe"><th style="text-align:left;padding:1px 2px;font-size:6.5px">Disciplina</th><th style="text-align:center;font-size:6.5px">MAC</th><th style="text-align:center;font-size:6.5px">NPT</th><th style="text-align:center;font-size:6.5px">MT</th></tr></thead>'
      + '<tbody>' + lns + '</tbody>'
      + '</table>'
      + '</div>'
      + (dirNome ? '<div style="font-size:6px;color:#777;border-top:1px dashed #ddd;padding-top:1mm;margin-top:1mm;flex-shrink:0">Dir: ' + dirNome + '</div>' : '')
      + '</div>';
  }

  /**
   * Estrutura da célula de nota para uma pauta.
   * @param {number|null} val – valor da nota
   * @param {string} style    – estilo extra (opcional)
   */
  function buildNotaCell(val, style) {
    const rounded = val !== null && val !== undefined ? Math.round(val) : null;
    const neg   = rounded !== null && rounded < 10;
    const extra = style || '';
    return '<td style="text-align:center;padding:2px 4px;border:1px solid #888;'
      + (neg ? 'color:#dc2626;font-weight:bold;' : '')
      + extra + '">'
      + (rounded !== null ? rounded : '')
      + '</td>';
  }

  /**
   * Estrutura da linha de cabeçalho da Mini-Pauta.
   * @param {Array} disciplinas – lista de nomes das disciplinas
   */
  function buildMiniPautaHeader(disciplinas) {
    let h = '<thead><tr style="background:#f0f4f8"><th style="text-align:left;padding:3px 5px;border:1px solid #888;white-space:nowrap">Nº</th>'
      + '<th style="text-align:left;padding:3px 5px;border:1px solid #888;min-width:140px">Nome</th>';
    disciplinas.forEach(d => {
      h += '<th style="text-align:center;padding:3px 4px;border:1px solid #888;font-size:8px;writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;max-width:22px" title="' + d + '">'
        + d.slice(0, 16) + '</th>';
    });
    h += '<th style="text-align:center;padding:3px 5px;border:1px solid #888">Média</th>'
      + '<th style="text-align:center;padding:3px 5px;border:1px solid #888">Sit.</th>'
      + '</tr></thead>';
    return h;
  }

  /**
   * Linha de aluno para pauta geral (resumida).
   * @param {number}  idx   – índice (1-based)
   * @param {object}  aluno – dados do aluno
   * @param {number|null} media – média geral
   * @param {string}  sit   – situação ('Transita'|'Não Transita'|...)
   */
  function buildPautaGeralRow(idx, aluno, media, sit) {
    const neg   = media !== null && Math.round(media) < 10;
    const sitClr = sit && sit.toLowerCase().includes('não') ? '#dc2626' : '#15803d';
    return '<tr>'
      + '<td style="text-align:center;padding:2px 4px;border:1px solid #888">' + idx + '</td>'
      + '<td style="padding:2px 4px;border:1px solid #888">' + aluno.processo + '</td>'
      + '<td style="padding:2px 4px;border:1px solid #888">' + aluno.nome + '</td>'
      + '<td style="text-align:center;padding:2px 4px;border:1px solid #888;' + (neg ? 'color:#dc2626;font-weight:bold' : '') + '">'
        + (media !== null ? Math.round(media) : '--')
      + '</td>'
      + '<td style="text-align:center;padding:2px 4px;border:1px solid #888;color:' + sitClr + ';font-weight:700;font-size:9px">'
        + (sit || '--')
      + '</td>'
      + '</tr>';
  }

  // ════════════════════════════════════════════════════════════════
  // 7. CSS DE IMPRESSÃO POR DOCUMENTO
  // ════════════════════════════════════════════════════════════════

  const DOC_PRINT_CSS = {
    minipauta: `
      .sge-minipauta-wrap { page-break-after: always; }
      .sge-minipauta-wrap:last-child { page-break-after: avoid; }
    `,
    pautatrim: `
      .sge-pautatrim-wrap { page-break-after: always; }
      .sge-pautatrim-wrap:last-child { page-break-after: avoid; }
      .sge-pautatrim-wrap table { font-size: var(--doc-fst-pautatrim, 9px); }
    `,
    pautageral: `
      .sge-pautageral-wrap { page-break-after: always; }
      .sge-pautageral-wrap:last-child { page-break-after: avoid; }
    `,
    boletim: `
      .sge-boletim-wrap { page-break-after: always; }
      .sge-boletim-wrap:last-child { page-break-after: avoid; }
    `,
    termo: `
      .sge-termo-item { page-break-after: always; }
      .sge-termo-item:last-child { page-break-after: avoid; }
    `,
    certificado: `
      .sge-cert-item { page-break-after: always; }
      .sge-cert-item:last-child { page-break-after: avoid; }
    `,
    cartao: `
      .sge-cartao-grid { display: flex; flex-wrap: wrap; gap: 4mm; padding: 4mm; }
      .sge-cartao { break-inside: avoid; }
    `,
    lista: `
      .sge-lista-wrap { page-break-after: always; }
      .sge-lista-wrap:last-child { page-break-after: avoid; }
    `,
  };

  function _injectDocPrintCSS() {
    if (document.getElementById('sge-doc-print-css')) return;
    const s = document.createElement('style');
    s.id = 'sge-doc-print-css';
    s.textContent = Object.values(DOC_PRINT_CSS).join('\n');
    document.head.appendChild(s);
  }

  // ════════════════════════════════════════════════════════════════
  // 8. EXPOSIÇÃO GLOBAL
  // ════════════════════════════════════════════════════════════════

  // Substituir funções já registadas pelo app.js (esta versão é canónica)
  window.getDocTypo               = getDocTypo;
  window._applyDocFont            = _applyDocFont;
  window.gerarCab                 = gerarCab;
  window._gerarCabPautaTrimComVisto = _gerarCabPautaTrimComVisto;
  window.gerarSigs                = gerarSigs;

  // Builders de componentes de documentos
  window.buildDocWrapper          = buildDocWrapper;
  window.buildBoletimCard         = buildBoletimCard;
  window.buildNotaCell            = buildNotaCell;
  window.buildMiniPautaHeader     = buildMiniPautaHeader;
  window.buildPautaGeralRow       = buildPautaGeralRow;

  // Metadados
  window.DOC_TIPOS                = DOC_TIPOS;
  window.TYPO_DEFAULTS            = TYPO_DEFAULTS;
  window.DOC_PRINT_CSS            = DOC_PRINT_CSS;

  // Injectar CSS base
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      _injectPrintCSS();
      _injectDocPrintCSS();
      _applyDocFont();
    });
  } else {
    _injectPrintCSS();
    _injectDocPrintCSS();
    _applyDocFont();
  }

  // Re-aplicar tipografia quando as definições mudam
  window.addEventListener('sge-settings-applied', _applyDocFont);

  console.log('[SGE-DOC-MODELS] ✅ Módulo de modelos de documentos carregado.');

})();
