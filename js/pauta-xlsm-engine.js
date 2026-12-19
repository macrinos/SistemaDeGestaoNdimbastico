/* ═══════════════════════════════════════════════════════════════════════
 * SGE — Motor de integração Pauta Geral → modelos XLSM
 *
 * Estratégia: editar apenas XML de folhas dentro do pacote ZIP original.
 * Não usa SheetJS/openpyxl para regravar o livro. Os binários VBA e os
 * restantes componentes do pacote são transportados sem alteração.
 * ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const ROOT = '/';
  const MAP_DIR = '/docs/pauta-geral/maps/';
  const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const DOC_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const XML_NS = 'http://www.w3.org/XML/1998/namespace';
  const MAPS = {
    'EJA2': { file: 'eja2-exame.json', template: 'modelos/pauta-eja2.xlsm' },
    '9':    { file: '9a-exame.json', template: 'modelos/pauta-9.xlsm' },
    'EJA1': { file: 'eja1-transicao.json', template: 'modelos/pauta-eja1.xlsm' },
    '7':    { file: '7a-transicao.json', template: 'modelos/pauta-7.xlsm' },
    '8':    { file: '8a-transicao.json', template: 'modelos/pauta-8.xlsm' }
  };
  const INPUT_LIST_COLS = ['A','B','C','D','E','F','G','H','I','L','M'];
  let busy = false;

  function toast(message, type) {
    if (typeof window.toast === 'function') window.toast(message, type || 'info');
    else window.alert(message);
  }
  function xmlDoc(text) {
    const d = new DOMParser().parseFromString(text, 'application/xml');
    const err = d.getElementsByTagName('parsererror')[0];
    if (err) throw new Error('XML inválido no modelo XLSM: ' + err.textContent);
    return d;
  }
  function serialize(d) { return new XMLSerializer().serializeToString(d); }
  function childrenByName(node, localName) {
    return Array.from(node.getElementsByTagNameNS(MAIN_NS, localName));
  }
  function firstByName(node, localName) {
    return node.getElementsByTagNameNS(MAIN_NS, localName)[0] || null;
  }
  function colNumber(col) {
    let n = 0;
    for (const ch of col) n = n * 26 + ch.charCodeAt(0) - 64;
    return n;
  }
  function splitCellRef(ref) {
    const m = /^(\$?[A-Z]{1,3})(\$?)(\d+)$/.exec(ref || '');
    if (!m) return null;
    return { col: m[1], absRow: m[2], row: Number(m[3]) };
  }
  function replaceRefRows(value, at, count) {
    if (!value || !/[A-Z]\$?\d/.test(value)) return value;
    return value.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)/g, (all, col, abs, rowText) => {
      const row = Number(rowText);
      return row >= at ? col + abs + String(row + count) : all;
    });
  }
  function protectFormulaStrings(formula, transform) {
    const pieces = [];
    let out = '';
    let last = 0;
    const re = /"(?:""|[^"])*"/g;
    let m;
    while ((m = re.exec(formula)) !== null) {
      out += transform(formula.slice(last, m.index));
      out += m[0];
      last = m.index + m[0].length;
    }
    out += transform(formula.slice(last));
    return out;
  }
  function shiftFormulaForSheet(formula, targetSheet, currentSheet, at, count) {
    if (!formula) return formula;
    return protectFormulaStrings(formula, segment => segment.replace(
      /(?:(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_. -]*))!)?(\$?[A-Z]{1,3})(\$?)(\d+)/g,
      (all, quotedName, plainName, col, absRow, rowText) => {
        const hasSheet = quotedName !== undefined || plainName !== undefined;
        const sheetName = quotedName !== undefined ? quotedName.replace(/''/g, "'") : plainName;
        const applies = hasSheet ? sheetName === targetSheet : currentSheet === targetSheet;
        if (!applies) return all;
        const row = Number(rowText);
        return row >= at ? col + absRow + String(row + count) : all;
      }
    ));
  }
  function translateCopiedFormula(formula, rowDelta) {
    if (!formula || !rowDelta) return formula;
    return protectFormulaStrings(formula, segment => segment.replace(
      /(\$?[A-Z]{1,3})(\$?)(\d+)/g,
      (all, col, absRow, rowText) => absRow ? all : col + absRow + String(Number(rowText) + rowDelta)
    ));
  }
  function getRows(sheetData) {
    return Array.from(sheetData.children).filter(n => n.localName === 'row');
  }
  function findRow(sheetData, rowNum) {
    return getRows(sheetData).find(r => Number(r.getAttribute('r')) === rowNum) || null;
  }
  function findCell(row, ref) {
    if (!row) return null;
    return Array.from(row.children).find(c => c.localName === 'c' && c.getAttribute('r') === ref) || null;
  }
  function getCell(doc, ref) {
    const p = splitCellRef(ref);
    if (!p) return null;
    const data = firstByName(doc, 'sheetData');
    const row = findRow(data, p.row);
    return findCell(row, ref);
  }
  function nodeText(cell) {
    if (!cell) return '';
    const inline = firstByName(cell, 't');
    if (cell.getAttribute('t') === 'inlineStr' && inline) return inline.textContent || '';
    const v = firstByName(cell, 'v');
    return v ? (v.textContent || '') : '';
  }
  function cellFormula(cell) { return !!(cell && firstByName(cell, 'f')); }
  function setCellValue(doc, ref, value, kind) {
    const p = splitCellRef(ref);
    if (!p) throw new Error('Referência de célula inválida: ' + ref);
    const data = firstByName(doc, 'sheetData');
    let row = findRow(data, p.row);
    if (!row) {
      row = doc.createElementNS(MAIN_NS, 'row');
      row.setAttribute('r', String(p.row));
      const next = getRows(data).find(r => Number(r.getAttribute('r')) > p.row);
      data.insertBefore(row, next || null);
    }
    let cell = findCell(row, ref);
    if (!cell) {
      cell = doc.createElementNS(MAIN_NS, 'c');
      cell.setAttribute('r', ref);
      const next = Array.from(row.children).find(c => c.localName === 'c' && colNumber(splitCellRef(c.getAttribute('r')).col.replace('$','')) > colNumber(p.col.replace('$','')));
      row.insertBefore(cell, next || null);
    }
    if (cellFormula(cell)) return false;
    for (const child of Array.from(cell.children)) {
      if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
    }
    cell.removeAttribute('t');
    if (value === null || value === undefined || value === '') return true;
    if (kind === 'number' && Number.isFinite(Number(value))) {
      const v = doc.createElementNS(MAIN_NS, 'v');
      v.textContent = String(Number(value));
      cell.appendChild(v);
    } else {
      cell.setAttribute('t', 'inlineStr');
      const is = doc.createElementNS(MAIN_NS, 'is');
      const t = doc.createElementNS(MAIN_NS, 't');
      t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
      t.textContent = String(value);
      is.appendChild(t);
      cell.appendChild(is);
    }
    return true;
  }
  function clearCellValue(doc, ref) {
    const p = splitCellRef(ref);
    const data = firstByName(doc, 'sheetData');
    const row = findRow(data, p.row);
    const cell = findCell(row, ref);
    if (!cell || cellFormula(cell)) return;
    for (const child of Array.from(cell.children)) {
      if (child.localName === 'v' || child.localName === 'is') cell.removeChild(child);
    }
    cell.removeAttribute('t');
  }
  function clearCellInput(doc, ref) {
    const p = splitCellRef(ref);
    const data = firstByName(doc, 'sheetData');
    const row = findRow(data, p.row);
    const cell = findCell(row, ref);
    if (!cell) return;
    // Colunas declaradas como entrada no mapa não devem conservar fórmulas
    // antigas do modelo, que podem devolver #N/A para dados estimados/vazios.
    for (const child of Array.from(cell.children)) {
      if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
    }
    cell.removeAttribute('t');
  }
  function setCellFormula(doc, ref, formula) {
    let cell = getCell(doc, ref);
    if (!cell) {
      setCellValue(doc, ref, '', 'text');
      cell = getCell(doc, ref);
    }
    if (!cell) throw new Error('Não foi possível preparar a fórmula em ' + ref + '.');
    const current = firstByName(cell, 'f');
    if (current && current.textContent === formula) return false;
    for (const child of Array.from(cell.children)) {
      if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
    }
    cell.removeAttribute('t');
    const f = doc.createElementNS(MAIN_NS, 'f');
    f.textContent = formula;
    cell.appendChild(f);
    return true;
  }
  function cellText(doc, ref, sharedStrings) {
    const cell = getCell(doc, ref);
    if (!cell) return '';
    const type = cell.getAttribute('t');
    if (type === 's') {
      const index = Number(nodeText(cell));
      return sharedStrings[index] || '';
    }
    if (type === 'inlineStr') return nodeText(cell);
    return nodeText(cell);
  }
    async function loadSharedStrings(zip) {
    const f = zip.file('xl/sharedStrings.xml');
    if (!f) return [];
    const d = xmlDoc(await f.async('text'));
    return childrenByName(d, 'si').map(si => childrenByName(si, 't').map(t => t.textContent || '').join(''));
  }
  function getSheetPaths(zip) {
    const wb = xmlDoc(zip.file('xl/workbook.xml').__sgeText);
    const rels = xmlDoc(zip.file('xl/_rels/workbook.xml.rels').__sgeText);
    const relMap = new Map();
    for (const rel of Array.from(rels.getElementsByTagNameNS(PKG_REL_NS, 'Relationship'))) {
      relMap.set(rel.getAttribute('Id'), rel.getAttribute('Target'));
    }
    const result = {};
    for (const sheet of childrenByName(wb, 'sheet')) {
      const name = sheet.getAttribute('name');
      const rid = sheet.getAttributeNS(DOC_REL_NS, 'id') || sheet.getAttribute('r:id');
      const target = relMap.get(rid);
      if (!target) continue;
      const path = target.startsWith('/') ? target.slice(1) : ('xl/' + target.replace(/^\/+/, ''));
      result[name] = path.replace(/^xl\/\.\//, 'xl/');
    }
    return result;
  }
  function trackSheetDocument(pkg, name, doc) {
    pkg.docs[name] = doc;
    if (pkg.sheetObservers) {
      const observer = new window.MutationObserver(() => pkg.dirtySheets.add(name));
      observer.observe(doc, { subtree: true, childList: true, attributes: true, characterData: true });
      pkg.sheetObservers.push({ name, observer });
    }
    return doc;
  }
  function ensureAllSheetsParsed(pkg) {
    for (const [name, text] of Object.entries(pkg.sheetXmlTexts)) {
      if (!pkg.docs[name]) trackSheetDocument(pkg, name, xmlDoc(text));
    }
  }
  function clearFormulaCachedValuesInXml(xmlText) {
    const stats = { formulaCells: 0, cachedValuesRemoved: 0, typeAttributesRemoved: 0 };
    const cellPattern = /<(?:[A-Za-z_][\w.-]*:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?c\s*>)/g;
    const output = String(xmlText).replace(cellPattern, (whole, attributes, body) => {
      if (body == null || !/<(?:[A-Za-z_][\w.-]*:)?f(?:\s|>)/.test(body)) return whole;
      stats.formulaCells++;
      let nextBody = body.replace(/<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?v\s*>|<(?:[A-Za-z_][\w.-]*:)?v\b[^>]*\/>/g, () => {
        stats.cachedValuesRemoved++;
        return '';
      });
      let nextAttributes = attributes;
      const typePattern = /\s+t=(["'])(?:str|e|b|n)\1/;
      if (typePattern.test(nextAttributes)) {
        nextAttributes = nextAttributes.replace(typePattern, '');
        stats.typeAttributesRemoved++;
      }
      return whole.replace(attributes, nextAttributes).replace(body, nextBody);
    });
    return { xmlText: output, stats };
  }
  async function loadWorkbookPackage(templateUrl, map) {
    if (!window.JSZip) throw new Error('A biblioteca JSZip não está carregada. Actualize a página e tente novamente.');
    const response = await fetch(templateUrl, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Não foi possível obter o modelo XLSM (' + response.status + '). Confirme se o ficheiro está publicado na raiz do site.');
    const source = await response.arrayBuffer();
    const zip = await JSZip.loadAsync(source, { checkCRC32: true });
    const vbaFile = zip.file('xl/vbaProject.bin');
    if (!vbaFile) throw new Error('O modelo não contém xl/vbaProject.bin; geração cancelada para não produzir um ficheiro sem macros.');
    const vbaBefore = await vbaFile.async('uint8array');
    const workbookFile = zip.file('xl/workbook.xml');
    const relFile = zip.file('xl/_rels/workbook.xml.rels');
    if (!workbookFile || !relFile) throw new Error('Pacote XLSM incompleto: faltam workbook.xml ou workbook.xml.rels.');
    workbookFile.__sgeText = await workbookFile.async('text');
    relFile.__sgeText = await relFile.async('text');
    const contentTypesFile = zip.file('[Content_Types].xml');
    if (!contentTypesFile) throw new Error('Pacote XLSM incompleto: falta [Content_Types].xml.');
    const contentTypesDoc = xmlDoc(await contentTypesFile.async('text'));
    const packageRelsDoc = xmlDoc(relFile.__sgeText);
    const paths = getSheetPaths(zip);
    const docs = {};
    const sheetXmlTexts = {};
    for (const [name, path] of Object.entries(paths)) {
      const f = zip.file(path);
      if (!f) throw new Error('A folha "' + name + '" não existe fisicamente no pacote.');
      sheetXmlTexts[name] = await f.async('text');
    }
    const sharedStrings = await loadSharedStrings(zip);
    const dirtySheets = new Set();
    const sheetObservers = typeof window.MutationObserver === 'function' ? [] : null;
    const pkg = { zip, docs, paths, sheetXmlTexts, sharedStrings, vbaBefore, workbookDoc: xmlDoc(workbookFile.__sgeText), packageRelsDoc, contentTypesDoc, dirtySheets, sheetObservers, rawDirtySheets: new Set() };
    const required = new Set(Object.values(map && map.sheets || {}).filter(Boolean));
    for (const name of (map && map.quarterSummarySheets && map.quarterSummarySheets.names) || []) required.add(name);
    for (const name of Object.keys(paths)) { const normalizedName = norm(name); if (normalizedName.includes('termo') && normalizedName.includes('frequencia')) required.add(name); }
    for (const name of required) {
      if (!Object.prototype.hasOwnProperty.call(sheetXmlTexts, name)) throw new Error('A folha obrigatória "' + name + '" não existe no modelo.');
      trackSheetDocument(pkg, name, xmlDoc(sheetXmlTexts[name]));
    }
    pkg.parsedSheetCount = Object.keys(pkg.docs).length;
    pkg.totalSheetCount = Object.keys(pkg.paths).length;
    return pkg;
  }
  function getCellRaw(doc, ref) {
    const c = getCell(doc, ref);
    return { cell: c, formula: cellFormula(c), value: nodeText(c) };
  }
  function getColumnCell(doc, col, row, sharedStrings) {
    return cellText(doc, col + row, sharedStrings);
  }
  function rowFormulaCapacity(doc, col, firstRow, hardLimit) {
    let count = 0;
    for (let r = firstRow; r < firstRow + hardLimit; r++) {
      const c = getCell(doc, col + r);
      if (!cellFormula(c)) break;
      count++;
    }
    return count;
  }
  function indexSharedFormulaMasters(doc) {
    const masters = new Map();
    const data = firstByName(doc, 'sheetData');
    for (const row of getRows(data)) {
      const rowNum = Number(row.getAttribute('r'));
      for (const cell of Array.from(row.children).filter(n => n.localName === 'c')) {
        const formula = firstByName(cell, 'f');
        if (!formula || formula.getAttribute('t') !== 'shared' || !formula.textContent) continue;
        const si = formula.getAttribute('si');
        if (si === null || si === '') {
          throw new Error('Fórmula partilhada sem identificador na célula ' + cell.getAttribute('r') + '.');
        }
        if (masters.has(si)) {
          throw new Error('Identificador de fórmula partilhada duplicado (' + si + ').');
        }
        masters.set(si, {
          formula: formula.textContent,
          row: rowNum,
          ref: cell.getAttribute('r')
        });
      }
    }
    return masters;
  }
  function cloneRowForInsertion(doc, sheetData, sourceRow, targetRow, sharedMasters, insertionAt, insertionCount, sheetName) {
    const source = findRow(sheetData, sourceRow);
    if (!source) throw new Error('Não foi possível clonar a linha modelo ' + sourceRow + '.');
    const clone = source.cloneNode(true);
    clone.setAttribute('r', String(targetRow));
    for (const cell of Array.from(clone.children).filter(n => n.localName === 'c')) {
      const p = splitCellRef(cell.getAttribute('r'));
      if (!p) continue;
      const newRef = p.col + targetRow;
      cell.setAttribute('r', newRef);
      const f = firstByName(cell, 'f');
      if (f) {
        if (f.getAttribute('t') === 'array') {
          throw new Error('Foi encontrada uma fórmula matricial na linha ' + sourceRow + '. A expansão automática desta folha foi interrompida para não corromper a matriz.');
        }
        let formulaText = f.textContent || '';
        let formulaBaseRow = sourceRow;
        if (f.getAttribute('t') === 'shared') {
          if (!formulaText) {
            const si = f.getAttribute('si');
            const master = si === null ? null : sharedMasters.get(si);
            if (!master) {
              throw new Error('Não foi encontrada a fórmula principal do grupo partilhado da célula ' + cell.getAttribute('r') + ' (si=' + si + '). A expansão foi interrompida para preservar a integridade.');
            }
            formulaText = master.formula;
            formulaBaseRow = master.row;
            // Se a linha-mestre também for deslocada por esta inserção,
            // ajustar primeiro a fórmula e a posição de origem.
            if (formulaBaseRow >= insertionAt) {
              formulaText = shiftFormulaForSheet(formulaText, sheetName, sheetName, insertionAt, insertionCount);
              formulaBaseRow += insertionCount;
            }
          }
          // A cópia recebe fórmula normal independente; não pode reutilizar o
          // identificador/ref da fórmula partilhada da linha original.
          f.removeAttribute('t');
          f.removeAttribute('si');
          f.removeAttribute('ref');
        }
        f.textContent = translateCopiedFormula(formulaText, targetRow - formulaBaseRow);
      }
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is') cell.removeChild(child);
      }
      if (!f) cell.removeAttribute('t');
    }
    return clone;
  }
  function insertRowsInSheet(doc, insertions, sheetName) {
    if (!insertions.length) return;
    const data = firstByName(doc, 'sheetData');
    if (!data) throw new Error('Folha sem sheetData; não é seguro expandi-la.');
    const ops = [...insertions].sort((a,b) => b.at - a.at);
    const cloneOwners = new Map();
    const reportTiming = (stage, detail, elapsed) => {
      if (typeof window.__SGE_PautaProgress === 'function') {
        window.__SGE_PautaProgress('diagnóstico expansão: ' + stage,
          sheetName + ' | ' + detail + ' | ' + elapsed + 'ms');
      }
    };
    let phaseStart = Date.now();
    for (const op of ops) {
      const opStart = Date.now();
      const sourceRow = op.copyFrom || (op.at - 1);
      let t = Date.now();
      const sharedMasters = indexSharedFormulaMasters(doc);
      reportTiming('índice fórmulas partilhadas', 'linha ' + op.at, Date.now() - t);
      t = Date.now();
      const clones = [];
      for (let i = 0; i < op.count; i++) {
        const clone = cloneRowForInsertion(
          doc, data, sourceRow, op.at + i, sharedMasters, op.at, op.count, sheetName
        );
        clones.push(clone);
        cloneOwners.set(clone, op.at);
      }
      reportTiming('clonagem de linhas', 'linha ' + op.at + ' (' + op.count + ' cópias)', Date.now() - t);
      t = Date.now();
      const rows = getRows(data).sort((a,b) => Number(a.getAttribute('r')) - Number(b.getAttribute('r')));
      for (const row of rows) {
        const oldRow = Number(row.getAttribute('r'));
        if (oldRow >= op.at) {
          const newRow = oldRow + op.count;
          row.setAttribute('r', String(newRow));
          for (const cell of Array.from(row.children).filter(n => n.localName === 'c')) {
            const p = splitCellRef(cell.getAttribute('r'));
            if (p && p.row >= op.at) {
              cell.setAttribute('r', p.col + (p.absRow || '') + String(p.row + op.count));
            }
          }
        }
      }
      reportTiming('deslocamento de linhas existentes', 'linha ' + op.at + ' (' + rows.length + ' linhas)', Date.now() - t);
      t = Date.now();
      for (const clone of clones) {
        const next = getRows(data).find(r => Number(r.getAttribute('r')) > Number(clone.getAttribute('r')));
        data.insertBefore(clone, next || null);
      }
      reportTiming('inserção das cópias no XML', 'linha ' + op.at, Date.now() - t);
      reportTiming('operação completa', 'linha ' + op.at, Date.now() - opStart);
    }
    reportTiming('preparação de todas as inserções', ops.length + ' blocos', Date.now() - phaseStart);
    // Ajustar referências estruturais da própria folha.
    phaseStart = Date.now();
    const opsAsc = [...ops].sort((a,b) => b.at - a.at);
    let attributeCount = 0;
    let formulaCount = 0;
    for (const el of Array.from(doc.getElementsByTagName('*'))) {
      for (const attr of Array.from(el.attributes || [])) {
        if (attr.name === 'r' && el.localName === 'row') continue;
        if (attr.name === 'r' && el.localName === 'c') continue;
        if (/[A-Z]\$?\d/.test(attr.value)) {
          let value = attr.value;
          for (const op of opsAsc) value = replaceRefRows(value, op.at, op.count);
          el.setAttribute(attr.name, value);
          attributeCount++;
        }
      }
      if (el.localName === 'f' && el.textContent) {
        let formula = el.textContent;
        let rowNode = el.parentNode;
        while (rowNode && rowNode.localName !== 'row') rowNode = rowNode.parentNode;
        const ownInsertion = rowNode ? cloneOwners.get(rowNode) : undefined;
        for (const op of opsAsc) {
          // As fórmulas das linhas clonadas já foram transladadas para a sua
          // nova linha; não podem receber novamente o deslocamento da inserção
          // que criou essa mesma cópia.
          if (ownInsertion === op.at) continue;
          formula = shiftFormulaForSheet(formula, sheetName, sheetName, op.at, op.count);
        }
        el.textContent = formula;
        formulaCount++;
      }
    }
    reportTiming('reescrita de referências e fórmulas', attributeCount + ' atributos; ' + formulaCount + ' fórmulas', Date.now() - phaseStart);
  }
  function shiftFormulaInWorkbook(doc, targetSheet, currentSheet, at, count, sourceXml) {
    const sameSheet = currentSheet === targetSheet;
    const quotedName = "'" + String(targetSheet).replace(/'/g, "''") + "'";
    const plainName = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(String(targetSheet)) ? String(targetSheet) : '';
    const quotedMarker = (quotedName + '!').toLowerCase();
    const plainMarker = (plainName ? plainName + '!' : '').toLowerCase();
    if (!sameSheet && typeof sourceXml === 'string') {
      // O XML original é preservado no carregamento: pesquisá-lo evita serializar
      // ou percorrer milhares de nós DOM quando a folha não referencia o alvo.
      const xmlText = sourceXml.toLowerCase();
      if (!xmlText.includes(quotedMarker) && !(plainMarker && xmlText.includes(plainMarker))) {
        return { inspected: 0, changed: 0, skippedDocument: true };
      }
    }
    const escapeRegex = value => value.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
    const quotedPattern = new RegExp(escapeRegex(quotedName) + '!(\\$?[A-Z]{1,3})(\\$?)(\d+)', 'g');
    const plainPattern = plainName
      ? new RegExp('\\b' + escapeRegex(plainName) + '!(\\$?[A-Z]{1,3})(\\$?)(\d+)', 'g')
      : null;
    let inspected = 0;
    let changed = 0;
    const shiftReferences = segment => {
      let shifted = segment.replace(quotedPattern, (all, col, absRow, rowText) => {
        const row = Number(rowText);
        return row >= at ? all.slice(0, all.indexOf('!') + 1) + col + absRow + String(row + count) : all;
      });
      if (plainPattern) {
        shifted = shifted.replace(plainPattern, (all, col, absRow, rowText) => {
          const row = Number(rowText);
          return row >= at ? all.slice(0, all.indexOf('!') + 1) + col + absRow + String(row + count) : all;
        });
      }
      return shifted;
    };
    for (const f of childrenByName(doc, 'f')) {
      const formula = f.textContent;
      if (formula) {
        let shifted = formula;
        if (sameSheet) {
          shifted = shiftFormulaForSheet(formula, targetSheet, currentSheet, at, count);
        } else {
          const formulaLower = formula.toLowerCase();
          if (formulaLower.includes(quotedMarker) || (plainMarker && formulaLower.includes(plainMarker))) {
            inspected++;
            shifted = formula.includes('"')
              ? protectFormulaStrings(formula, shiftReferences)
              : shiftReferences(formula);
          }
        }
        // DOM textContent setters são dispendiosos; só alterar nós cujo texto mudou.
        if (shifted !== formula) {
          f.textContent = shifted;
          changed++;
        }
      }
      const ref = f.getAttribute('ref');
      if (ref && sameSheet) {
        const shiftedRef = replaceRefRows(ref, at, count);
        if (shiftedRef !== ref) f.setAttribute('ref', shiftedRef);
      }
    }
    return { inspected, changed };
  }
  function shiftDefinedNames(workbookDoc, targetSheet, at, count) {
    const names = childrenByName(workbookDoc, 'definedName');
    for (const n of names) {
      if (n.textContent) n.textContent = shiftFormulaForSheet(n.textContent, targetSheet, '', at, count);
    }
  }

  function setTermPrintArea(pkg, studentCount) {
    const sheetName = 'Termos de Frequência';
    const sheets = childrenByName(pkg.workbookDoc, 'sheet');
    const sheetIndex = sheets.findIndex(sheet => sheet.getAttribute('name') === sheetName);
    if (sheetIndex < 0) throw new Error('Não foi possível localizar a folha dos Termos no livro XLSM.');
    const definedNames = firstByName(pkg.workbookDoc, 'definedNames');
    if (!definedNames) throw new Error('O modelo XLSM não contém nomes definidos para configurar a área de impressão dos Termos.');
    const printArea = Array.from(definedNames.children).find(node =>
      node.localName === 'definedName' &&
      node.getAttribute('name') === '_xlnm.Print_Area' &&
      Number(node.getAttribute('localSheetId')) === sheetIndex
    );
    if (!printArea) throw new Error('O modelo XLSM não contém uma área de impressão definida para os Termos de Frequência.');
    // Cada aluno ocupa exactamente 48 linhas, começando na linha 3.
    // Logo, N blocos terminam na linha 2 + 48*N (não em 48*N).
    // A quebra manual após cada bloco impede que o cabeçalho do termo
    // seguinte seja impresso no fundo da página anterior. Os modelos EJA
    // não traziam rowBreaks, ao contrário dos modelos 7.ª/8.ª/9.ª.
    const count = Math.max(1, Number(studentCount) || 1);
    const lastRow = 2 + 48 * count;
    printArea.textContent = "'Termos de Frequência'!$E$3:$AC$" + lastRow;

    const termsDoc = pkg.docs[sheetName];
    if (!termsDoc || !termsDoc.documentElement) {
      throw new Error('Não foi possível configurar as quebras de página dos Termos de Frequência.');
    }
    let rowBreaks = firstByName(termsDoc, 'rowBreaks');
    if (!rowBreaks) {
      rowBreaks = termsDoc.createElementNS(MAIN_NS, 'rowBreaks');
      const pageSetup = firstByName(termsDoc, 'pageSetup');
      const headerFooter = firstByName(termsDoc, 'headerFooter');
      const anchor = pageSetup || headerFooter;
      if (anchor && anchor.parentNode === termsDoc.documentElement) {
        termsDoc.documentElement.insertBefore(rowBreaks, anchor.nextSibling);
      } else {
        const drawing = firstByName(termsDoc, 'drawing');
        termsDoc.documentElement.insertBefore(rowBreaks, drawing || null);
      }
    }

    const existingBreak = firstByName(rowBreaks, 'brk');
    const min = existingBreak ? existingBreak.getAttribute('min') || '4' : '4';
    const max = existingBreak ? existingBreak.getAttribute('max') || '28' : '28';
    const man = existingBreak ? existingBreak.getAttribute('man') || '1' : '1';
    for (const child of Array.from(rowBreaks.children)) {
      if (child.localName === 'brk') rowBreaks.removeChild(child);
    }
    for (let student = 1; student < count; student++) {
      const brk = termsDoc.createElementNS(MAIN_NS, 'brk');
      brk.setAttribute('id', String(2 + 48 * student));
      brk.setAttribute('min', min);
      brk.setAttribute('max', max);
      brk.setAttribute('man', man);
      rowBreaks.appendChild(brk);
    }
    rowBreaks.setAttribute('count', String(count - 1));
    rowBreaks.setAttribute('manualBreakCount', String(count - 1));
    return { sheetIndex, lastRow, rowBreakCount: count - 1 };
  }
  function expandSheet(pkg, sheetName, firstRow, capacity, rosterCount) {
    const extra = rosterCount - capacity;
    if (extra <= 0) return 0;
    ensureAllSheetsParsed(pkg);
    const targetDoc = pkg.docs[sheetName];
    if (!targetDoc) throw new Error('A folha necessária "' + sheetName + '" não existe no modelo.');
    const at = firstRow + capacity;
    const ops = [{ at, count: extra, copyFrom: at - 1 }];
    insertRowsInSheet(targetDoc, ops, sheetName);
    const dimension = firstByName(targetDoc, 'dimension');
    const dimensionRef = dimension && dimension.getAttribute('ref');
    const dimensionMatch = /^([^:]+):([^:]+)$/.exec(dimensionRef || '');
    if (dimensionMatch) {
      const endMatch = /^(\$?[A-Z]{1,3}\$?)(\d+)$/.exec(dimensionMatch[2]);
      if (endMatch) {
        const requiredLastRow = at + extra - 1;
        dimension.setAttribute('ref', dimensionMatch[1] + ':' + endMatch[1] +
          String(Math.max(Number(endMatch[2]), requiredLastRow)));
      }
    }
    // Corrigir referências explícitas ao nome da folha em todas as restantes folhas.
    for (const [name, doc] of Object.entries(pkg.docs)) {
      if (name !== sheetName) {
        const started = Date.now();
        const stats = shiftFormulaInWorkbook(doc, sheetName, name, at, extra, pkg.sheetXmlTexts && pkg.sheetXmlTexts[name]);
        if (typeof window.__SGE_PautaProgress === 'function') {
          window.__SGE_PautaProgress('diagnóstico expansão: referências entre folhas',
            sheetName + ' -> ' + name + ' | ' +
            (stats.skippedDocument ? 'XML sem referências; ' : stats.inspected + ' analisadas; ') +
            stats.changed + ' fórmulas alteradas | ' + (Date.now() - started) + 'ms');
        }
      }
    }
    const namesStarted = Date.now();
    shiftDefinedNames(pkg.workbookDoc, sheetName, at, extra);
    if (typeof window.__SGE_PautaProgress === 'function') {
      window.__SGE_PautaProgress('diagnóstico expansão: nomes definidos',
        sheetName + ' | ' + (Date.now() - namesStarted) + 'ms');
    }
    return extra;
  }
  function expandMiniPauta(pkg, map, rosterCount) {
    const capacity = map.students.lastPreparedRow - map.students.firstRow + 1;
    const sheetName = map.sheets.miniGrades;
    const doc = pkg.docs[sheetName];
    if (!doc) throw new Error('A folha Mini-Pautas não existe.');
    const extra = rosterCount - capacity;
    if (extra <= 0) return 0;
    ensureAllSheetsParsed(pkg);
    const starts = [...map.miniGrades.subjectBlockRows].sort((a,b) => b-a);
    const ops = starts.map(at => ({ at: at + capacity, count: extra, copyFrom: at + capacity - 1 }));
    insertRowsInSheet(doc, ops, sheetName);
    // Referências à Mini-Pautas noutras folhas e nomes definidos.
    for (const [name, otherDoc] of Object.entries(pkg.docs)) {
      if (name !== sheetName) {
        for (const op of ops) shiftFormulaInWorkbook(otherDoc, sheetName, name, op.at, op.count, pkg.sheetXmlTexts && pkg.sheetXmlTexts[name]);
      }
    }
    for (const op of ops) shiftDefinedNames(pkg.workbookDoc, sheetName, op.at, op.count);
    return extra;
  }
  function extendListRanges(pkg, map, lastStudentRow) {
    const listName = map.sheets.students;
    const listDoc = pkg.docs[listName];
    if (!listDoc) return;
    for (const f of childrenByName(listDoc, 'f')) {
      if (!f.textContent) continue;
      f.textContent = f.textContent.replace(/(:\$?[A-Z]{1,3}\$?)\d+/g, (all, prefix) => prefix + String(lastStudentRow));
    }
    // Fórmula de contagem da ficha Início: mantém a fórmula, alarga apenas a origem.
    const inicio = pkg.docs[map.sheets.metadata];
    const countRef = String(map.metadata.studentCountCell || '').split('!').pop();
    const countCell = getCell(inicio, countRef);
    const countFormula = countCell && firstByName(countCell, 'f');
    if (countFormula && countFormula.textContent) {
      countFormula.textContent = countFormula.textContent.replace(
        /((?:'Lista'|Lista)!\$?[A-Z]{1,3}\$?16:\$?[A-Z]{1,3}\$?)\d+/g,
        (all, prefix) => prefix + String(lastStudentRow)
      );
    }
  }
  function getFormulaValue(doc, ref, sharedStrings) {
    const c = getCell(doc, ref);
    if (!c) return '';
    const type = c.getAttribute('t');
    if (type === 's') return sharedStrings[Number(nodeText(c))] || '';
    if (type === 'inlineStr') return nodeText(c);
    return nodeText(c);
  }
  function norm(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function normDiscipline(value) {
    let s = norm(value);
    s = s.replace(/^lingua/, '').replace(/^l/, '');
    const aliases = {
      'portuguesa':'portuguesa','linguaportuguesa':'portuguesa','lportuguesa':'portuguesa',
      'inglesa':'inglesa','linguainglesa':'inglesa','linglesa':'inglesa',
      'francesa':'francesa','linguafrancesa':'francesa','lfrancesa':'francesa',
      'matematica':'matematica','biologia':'biologia','fisica':'fisica','quimica':'quimica',
      'geografia':'geografia','historia':'historia','edfisica':'edfisica','educacaofisica':'edfisica',
      'emc':'emc','educacaomoralecivica':'emc','evp':'evp','educacaovisualplastica':'evp',
      'edlaboral':'edlaboral','educacaolaboral':'edlaboral'
    };
    return aliases[s] || s;
  }
  function classAliases(classCode) {
    if (classCode === 'EJA1') return ['eja1','1anoeja','1ano','1e2anoeja'];
    if (classCode === 'EJA2') return ['eja2','2anoeja','2ano'];
    const n = String(classCode);
    return [n, n + 'a', n + 'classe'];
  }
  function classMatches(value, classCode) {
    const v = norm(value);
    return classAliases(classCode).some(a => v === a || v.includes(a));
  }
  function groupMatches(value, group) {
    const raw = String(value || '').trim();
    if (!raw) return true;
    const g = norm(group);
    const tokens = raw.split(/[,;/]+|\s+e\s+|\s+ou\s+/i)
      .map(x => norm(x).replace(/^turma/, '')).filter(Boolean);
    return tokens.includes(g) || norm(raw).replace(/^turma/, '') === g;
  }
  function planCandidates(pkg, map, classCode, group, discipline) {
    const planName = map.sheets.teacherPlan;
    const doc = planName && pkg.docs[planName];
    if (!doc) return [];
    const cfg = map.teacherResolution || {};
    const cols = cfg.columns || {
      teacher: cfg.teacherPlanColumns && cfg.teacherPlanColumns.teacher || 'B',
      discipline: cfg.teacherPlanColumns && cfg.teacherPlanColumns.discipline || 'C',
      class: cfg.teacherPlanColumns && cfg.teacherPlanColumns.class || 'D',
      groups: cfg.teacherPlanColumns && cfg.teacherPlanColumns.groups || 'E'
    };
    const first = cfg.teacherPlanFirstDataRow || 2;
    const last = cfg.teacherPlanLastDataRow || (planName === 'Planificação Docente' ? 200 : 100);
    const result = [];
    for (let r = first; r <= last; r++) {
      const teacher = getFormulaValue(doc, cols.teacher + r, pkg.sharedStrings).trim();
      const disc = getFormulaValue(doc, cols.discipline + r, pkg.sharedStrings);
      const cls = getFormulaValue(doc, cols.class + r, pkg.sharedStrings);
      const groups = cols.groups ? getFormulaValue(doc, cols.groups + r, pkg.sharedStrings) : '';
      if (!teacher || !disc || !classMatches(cls, classCode)) continue;
      if (normDiscipline(disc) !== normDiscipline(discipline)) continue;
      if (groups && !groupMatches(groups, group)) continue;
      if (!result.includes(teacher)) result.push(teacher);
    }
    return result;
  }
  function teacherMatchesAssignment(user, classCode, group, discipline) {
    if (!user || user.role !== 'teacher' || user.status !== 'approved') return false;
    const classes = Array.isArray(user.classes) ? user.classes : [];
    const groups = Array.isArray(user.turmas) ? user.turmas : [];
    const subjects = Array.isArray(user.disciplinas) ? user.disciplinas : [];
    return classes.some(value => classMatches(value, classCode)) &&
      groups.some(value => groupMatches(value, group)) &&
      subjects.some(value => normDiscipline(value) === normDiscipline(discipline));
  }
  function configuredTeacherFor(users, classCode, group, discipline) {
    const matches = [];
    for (const user of users) {
      if (!teacherMatchesAssignment(user, classCode, group, discipline)) continue;
      const name = String(user.nome || user.name || '').trim();
      if (name) matches.push({ id: user.id, name });
    }
    // Contar contas, não nomes: dois professores homónimos continuam ambíguos.
    return matches.length === 1 ? matches[0].name : '';
  }
  async function loadConfiguredTeachers() {
    if (typeof window.dbAll !== 'function') {
      console.warn('[Pauta XLSM] dbAll indisponível; os campos de professor ficarão em branco.');
      return [];
    }
    try {
      const users = await window.dbAll('users');
      return Array.isArray(users) ? users : [];
    } catch (err) {
      console.warn('[Pauta XLSM] Não foi possível consultar os professores configurados:', err);
      return [];
    }
  }
  function writeTeacherPlanFromSettings(pkg, map, classCode, group, disciplines, users, selectedTeachers) {
    const planName = map.sheets.teacherPlan;
    const doc = planName && pkg.docs[planName];
    const cfg = map.teacherResolution || {};
    const cols = cfg.columns;
    if (!doc || !cols || !cols.groups || !cfg.preserveArrayFormulasInMetadataTeacherCells) return;
    const first = cfg.teacherPlanFirstDataRow || 2;
    const last = cfg.teacherPlanLastDataRow || 200;
    for (let row = first; row <= last; row++) {
      for (const col of [cols.teacher, cols.discipline, cols.class, cols.groups]) clearCellValue(doc, col + row);
    }
    disciplines.forEach((discipline, index) => {
      const row = first + index;
      const teacher = String(selectedTeachers && selectedTeachers[index] !== undefined
        ? selectedTeachers[index] : configuredTeacherFor(users, classCode, group, discipline));
      setCellValue(doc, cols.teacher + row, teacher, 'text');
      setCellValue(doc, cols.discipline + row, discipline, 'text');
      const classLabel = typeof window.cls === 'function' ? window.cls(classCode) : classCode;
      setCellValue(doc, cols.class + row, classLabel, 'text');
      setCellValue(doc, cols.groups + row, group, 'text');
    });
  }
  function clearFormulaCachedValue(doc, ref) {
    const cell = getCell(doc, ref);
    if (!cell || !cellFormula(cell)) return;
    for (const child of Array.from(cell.children)) {
      if (child.localName === 'v' || child.localName === 'is') cell.removeChild(child);
    }
  }
  async function resolveTeachers(pkg, map, classCode, group, disciplines, users, selectedTeachers) {
    const inicio = pkg.docs[map.sheets.metadata];
    const cols = map.metadata.teacherNames.split(':');
    const col = /^([A-Z]+)(\d+)$/.exec(cols[0].split('!').pop());
    const startRow = Number(col[2]);
    const teacherCol = col[1];
    writeTeacherPlanFromSettings(pkg, map, classCode, group, disciplines, users, selectedTeachers);
    const resolved = [];
    for (let i = 0; i < disciplines.length; i++) {
      const ref = teacherCol + (startRow + i);
      const teacher = String(selectedTeachers && selectedTeachers[i] || '');
      const raw = getCellRaw(inicio, ref);
      if (raw.formula && classCode === 'EJA1') {
        // O EJA1 tem fórmulas matriciais de associação; a escolha é gravada
        // na Planificação Docente e a fórmula original permanece intacta.
        clearFormulaCachedValue(inicio, ref);
      } else {
        // Nos restantes modelos, a confirmação administrativa prevalece
        // sobre fórmulas/cache antigas do modelo, incluindo a opção sem professor.
        if (raw.formula) clearCellInput(inicio, ref);
        setCellValue(inicio, ref, teacher, 'text');
      }
      resolved.push({ discipline: disciplines[i], teacher, sourceCell: ref });
    }
    return resolved;
  }
  function ageYears(dateValue) {
    if (!dateValue) return '';
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    let age = now.getFullYear() - d.getFullYear();
    if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age--;
    return age >= 0 && age < 120 ? age : '';
  }
  function isEstimatedBirthDate(student) {
    const date = String(student && student.dnasc || '').trim();
    return /-01-01$/.test(date) &&
      !student.pai && !student.mae && !student.bi && !student.nat;
  }
  function languageKind(student) {
    const raw = String(student && student.lingua || (window.discs(student)[1] || '')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    if (/frances|franc/.test(raw)) return 'fr';
    if (/ingles|english|ingl/.test(raw)) return 'en';
    return '';
  }
  function languageDisc(kind) { return kind === 'fr' ? 'Língua Francesa' : 'Língua Inglesa'; }
  function languageLabel(kind) { return kind === 'fr' ? 'Francês' : 'Inglês'; }
  function chooseClassLanguage(students) {
    const counts = new Map();
    for (const student of students) {
      const kind = languageKind(student);
      if (kind) counts.set(kind, (counts.get(kind) || 0) + 1);
    }
    const ordered = [...counts.entries()].sort((a,b) => b[1]-a[1]);
    if (!ordered.length) return { kind:'en', counts, tie:false };
    return { kind:ordered[0][0], counts, tie:ordered.length>1 && ordered[0][1]===ordered[1][1], tied:ordered.filter(x=>x[1]===ordered[0][1]).map(x=>x[0]) };
  }
  async function confirmClassLanguage(choice) {
    const counts = {
      en: Number(choice.counts && choice.counts.get('en') || 0),
      fr: Number(choice.counts && choice.counts.get('fr') || 0)
    };
    const details = {
      counts,
      defaultKind: choice.kind,
      tie: !!choice.tie,
      tied: Array.isArray(choice.tied) ? choice.tied.slice() : []
    };
    // Ponto de injecção exclusivo dos testes de integração; em produção a
    // decisão é sempre apresentada ao utilizador numa janela acessível.
    if (typeof window.__SGE_PautaLanguageDecision === 'function') {
      const selected = await window.__SGE_PautaLanguageDecision(details);
      return selected === 'en' || selected === 'fr' ? selected : null;
    }
    return new Promise(resolve => {
      const doc = window.document;
      const overlay = doc.createElement('div');
      overlay.setAttribute('role', 'presentation');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.58);';
      const dialog = doc.createElement('section');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'sge-pauta-language-title');
      dialog.style.cssText = 'width:min(520px,100%);box-sizing:border-box;padding:24px;border-radius:14px;background:var(--card-bg,#fff);color:var(--text-color,#20242b);box-shadow:0 18px 60px rgba(0,0,0,.28);font:inherit;';
      const title = doc.createElement('h2');
      title.id = 'sge-pauta-language-title';
      title.textContent = 'Confirmar língua da turma';
      title.style.cssText = 'margin:0 0 10px;font-size:1.2rem;';
      const message = doc.createElement('p');
      message.style.cssText = 'margin:0 0 14px;line-height:1.5;';
      if (choice.tie) {
        message.textContent = 'Foi detectado um empate entre as línguas. Escolha explicitamente a língua que será usada na Lista, nas disciplinas e na pauta XLSM.';
      } else if (!counts.en && !counts.fr) {
        message.textContent = 'Não foi possível identificar a língua dos alunos. Escolha a língua que será usada na Lista, nas disciplinas e na pauta XLSM.';
      } else {
        message.textContent = 'Confirme a língua predominante ou escolha a outra opção. A decisão será aplicada de forma uniforme à turma.';
      }
      const summary = doc.createElement('p');
      summary.style.cssText = 'margin:0 0 20px;padding:12px;border-radius:8px;background:rgba(127,127,127,.10);line-height:1.6;';
      summary.textContent = 'Inglês: ' + counts.en + ' aluno(s) · Francês: ' + counts.fr + ' aluno(s)' +
        (choice.tie ? ' · Empate' : (counts.en || counts.fr ? ' · Predominante: ' + languageLabel(choice.kind) : ''));
      const actions = doc.createElement('div');
      actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end;';
      const makeButton = (label, kind, primary) => {
        const button = doc.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.style.cssText = 'border:1px solid ' + (primary ? '#2459a6' : 'rgba(127,127,127,.45)') +
          ';border-radius:8px;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer;background:' +
          (primary ? '#2459a6;color:#fff;' : 'transparent;color:inherit;');
        button.addEventListener('click', () => finish(kind));
        return button;
      };
      let settled = false;
      const onKeyDown = event => {
        if (event.key === 'Escape') finish(null);
      };
      const finish = value => {
        if (settled) return;
        settled = true;
        doc.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        resolve(value);
      };
      const english = makeButton(choice.tie ? 'Escolher Inglês' : (choice.kind === 'en' ? 'Confirmar Inglês' : 'Usar Inglês'), 'en', choice.kind === 'en');
      const french = makeButton(choice.tie ? 'Escolher Francês' : (choice.kind === 'fr' ? 'Confirmar Francês' : 'Usar Francês'), 'fr', choice.kind === 'fr');
      const cancel = doc.createElement('button');
      cancel.type = 'button';
      cancel.textContent = 'Cancelar';
      cancel.style.cssText = 'border:0;border-radius:8px;padding:10px 14px;font:inherit;cursor:pointer;background:transparent;color:inherit;';
      cancel.addEventListener('click', () => finish(null));
      actions.append(english, french, cancel);
      dialog.append(title, message, summary, actions);
      overlay.appendChild(dialog);
      overlay.addEventListener('click', event => { if (event.target === overlay) finish(null); });
      doc.addEventListener('keydown', onKeyDown);
      doc.body.appendChild(overlay);
      (choice.kind === 'fr' ? french : english).focus();
    });
  }
  function approvedTeacherUsers(users) {
    return (Array.isArray(users) ? users : []).filter(user =>
      user && user.role === 'teacher' && user.status === 'approved' &&
      String(user.nome || user.name || '').trim()
    );
  }
  function teacherCandidates(users, classCode, group, discipline) {
    return approvedTeacherUsers(users).filter(user =>
      teacherMatchesAssignment(user, classCode, group, discipline)
    );
  }
  async function confirmPautaConfiguration(choice, context) {
    const counts = {
      en: Number(choice.counts && choice.counts.get('en') || 0),
      fr: Number(choice.counts && choice.counts.get('fr') || 0)
    };
    const defaultKind = choice.kind || 'en';
    const details = { counts, defaultKind, tie: !!choice.tie,
      tied: Array.isArray(choice.tied) ? choice.tied.slice() : [] };
    const users = approvedTeacherUsers(context.users);
    const getDefaultTeacher = discipline => {
      const matches=teacherCandidates(users,context.classCode,context.group,discipline);
      return matches.length===1 ? String(matches[0].nome||matches[0].name||'') : '';
    };
    if (typeof window.__SGE_PautaLanguageDecision === 'function') {
      const selected = await window.__SGE_PautaLanguageDecision(details);
      if (selected !== 'en' && selected !== 'fr') return null;
      return {
        languageKind:selected,
        metadata:{...context.metadata},
        teachers:context.getDisciplines(selected).map(getDefaultTeacher)
      };
    }
    return new Promise(resolve => {
      const doc=window.document;
      const overlay=doc.createElement('div');
      overlay.setAttribute('role','presentation');
      overlay.style.cssText='position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(0,0,0,.62);overflow:auto;';
      const dialog=doc.createElement('section');
      dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','sge-pauta-config-title');
      dialog.style.cssText='width:min(900px,100%);max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;padding:22px;border-radius:14px;background:var(--card-bg,#fff);color:var(--text-color,#20242b);box-shadow:0 18px 60px rgba(0,0,0,.3);font:inherit;';
      const title=doc.createElement('h2');title.id='sge-pauta-config-title';title.textContent='Confirmar língua da turma e dados da pauta';title.style.cssText='margin:0 0 8px;font-size:1.2rem;';
      const intro=doc.createElement('p');intro.textContent='Confirme os dados gerais e os professores antes de gerar o ficheiro XLSM.';intro.style.cssText='margin:0 0 14px;line-height:1.45;';
      const summary=doc.createElement('div');summary.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;';
      const info=(label,value)=>{const item=doc.createElement('span');item.style.cssText='padding:7px 10px;border-radius:7px;background:rgba(127,127,127,.12);font-size:.9rem;';item.textContent=label+': '+value;summary.appendChild(item);};
      info('Classe',context.classLabel);info('Turma',context.group);info('Ano lectivo',context.year);info('Alunos',context.students.length);
      dialog.append(title,intro,summary);
      const section=label=>{const h=doc.createElement('h3');h.textContent=label;h.style.cssText='font-size:1rem;margin:16px 0 8px;';dialog.appendChild(h);};
      section('Dados gerais');
      const fields=doc.createElement('div');fields.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;';
      const controls={};
      const addField=(key,label,value)=>{const wrap=doc.createElement('label');wrap.style.cssText='display:flex;flex-direction:column;gap:5px;font-size:.9rem;font-weight:600;';const span=doc.createElement('span');span.textContent=label;const input=doc.createElement('input');input.type='text';input.value=value||'';input.dataset.field=key;input.style.cssText='width:100%;box-sizing:border-box;padding:9px;border:1px solid #9aa4b2;border-radius:7px;background:transparent;color:inherit;font:inherit;font-weight:400;';wrap.append(span,input);fields.appendChild(wrap);controls[key]=input;};
      addField('shift','Turno',context.metadata.shift);addField('room','Sala',context.metadata.room);addField('director','Director de Turma',context.metadata.director);
      dialog.appendChild(fields);
      section('Língua estrangeira');
      const langSummary=doc.createElement('p');langSummary.style.cssText='margin:0 0 8px;padding:10px;border-radius:7px;background:rgba(127,127,127,.10);';
      const updateLangSummary=kind=>{langSummary.textContent='Inglês: '+counts.en+' aluno(s) · Francês: '+counts.fr+' aluno(s)'+(choice.tie?' · Empate detectado':' · Predominante: '+languageLabel(choice.kind))+' · Seleccionada: '+languageLabel(kind);};
      updateLangSummary(defaultKind);dialog.appendChild(langSummary);
      const langSelect=doc.createElement('select');langSelect.setAttribute('aria-label','Língua estrangeira da turma');langSelect.style.cssText='padding:9px;border:1px solid #9aa4b2;border-radius:7px;background:transparent;color:inherit;font:inherit;';
      [['en','Inglês'],['fr','Francês']].forEach(([value,label])=>{const o=doc.createElement('option');o.value=value;o.textContent=label;langSelect.appendChild(o);});
      langSelect.value=defaultKind;dialog.appendChild(langSelect);
      const warnings=doc.createElement('ul');warnings.style.cssText='margin:10px 0;padding-left:20px;font-size:.9rem;';
      const missingProcess=context.students.filter(a=>!String(a.processo||'').trim()).length;
      const estimated=context.students.filter(isEstimatedBirthDate).length;
      const other=context.students.filter(a=>languageKind(a)&&languageKind(a)!==defaultKind).length;
      const warn=(condition,message)=>{if(condition){const li=doc.createElement('li');li.textContent=message;warnings.appendChild(li);}};
      warn(missingProcess,'Alunos sem número de processo: '+missingProcess+'.');
      warn(estimated,'Datas de nascimento estimadas: '+estimated+'.');
      const otherWarning=doc.createElement('li');
      const updateOtherWarning=kind=>{
        const count=context.students.filter(a=>languageKind(a)&&languageKind(a)!==kind).length;
        otherWarning.textContent='Alunos com língua diferente da turma: '+count+'. As notas serão procuradas primeiro na língua do próprio aluno.';
        otherWarning.hidden=count===0;
      };
      updateOtherWarning(defaultKind);
      warnings.appendChild(otherWarning);
      warn(context.students.length>60,'A turma excede os 60 registos previstos na folha Dados dos Alunos; a geração avisará se algum registo não couber.');
      if(warnings.childNodes.length)dialog.appendChild(warnings);
      section('Disciplinas, professores e notas');
      const table=doc.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;font-size:.88rem;';
      const thead=doc.createElement('thead');const hr=doc.createElement('tr');
      ['Disciplina','Professor','Alunos com notas'].forEach(label=>{const th=doc.createElement('th');th.textContent=label;th.style.cssText='text-align:left;padding:8px;border-bottom:1px solid #9aa4b2;';hr.appendChild(th);});
      thead.appendChild(hr);table.appendChild(thead);const tbody=doc.createElement('tbody');table.appendChild(tbody);
      const selects=[];
      const noteCount=(index,discipline,kind)=>context.students.filter(student=>{
        let n=window.getN_map(context.notesMap,student.id,discipline,context.year);
        if(index===1){const own=window.getN_map(context.notesMap,student.id,languageDisc(languageKind(student)||kind),context.year);n=noteHasValues(own)?own:window.getN_map(context.notesMap,student.id,languageDisc(kind),context.year);}
        return noteHasValues(n);
      }).length;
      const fillTeacherOptions=(select,discipline)=>{
        const candidates=teacherCandidates(users,context.classCode,context.group,discipline);
        select.replaceChildren();
        const none=doc.createElement('option');none.value='';none.textContent='— Sem professor —';select.appendChild(none);
        candidates.forEach(user=>{const o=doc.createElement('option');o.value=String(user.id);o.textContent=String(user.nome||user.name)+' · atribuído';select.appendChild(o);});
        const candidateIds=new Set(candidates.map(u=>String(u.id)));
        const others=users.filter(u=>!candidateIds.has(String(u.id)));
        if(others.length){const groupOpt=doc.createElement('optgroup');groupOpt.label='Outros professores aprovados';others.forEach(user=>{const o=doc.createElement('option');o.value=String(user.id);o.textContent=String(user.nome||user.name);groupOpt.appendChild(o);});select.appendChild(groupOpt);}
        if(candidates.length===1)select.value=String(candidates[0].id);
      };
      const buildRows=kind=>{
        tbody.replaceChildren();selects.length=0;
        context.getDisciplines(kind).forEach((discipline,index)=>{
          const tr=doc.createElement('tr');const td1=doc.createElement('td');td1.textContent=discipline;td1.style.cssText='padding:7px;border-bottom:1px solid rgba(127,127,127,.25);';
          const td2=doc.createElement('td');const select=doc.createElement('select');select.setAttribute('aria-label','Professor de '+discipline);select.style.cssText='width:100%;min-width:180px;padding:7px;border:1px solid #9aa4b2;border-radius:6px;background:transparent;color:inherit;font:inherit;';fillTeacherOptions(select,discipline);td2.appendChild(select);
          const td3=doc.createElement('td');td3.textContent=noteCount(index,discipline,kind)+'/'+context.students.length;td3.style.cssText='padding:7px;white-space:nowrap;border-bottom:1px solid rgba(127,127,127,.25);';
          tr.append(td1,td2,td3);tbody.appendChild(tr);selects.push(select);
        });
      };
      buildRows(defaultKind);
      dialog.appendChild(table);
      langSelect.addEventListener('change',()=>{updateLangSummary(langSelect.value);updateOtherWarning(langSelect.value);buildRows(langSelect.value);});
      const actions=doc.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:9px;justify-content:flex-end;margin-top:18px;';
      let settled=false;
      const onKeyDown=event=>{if(event.key==='Escape')finish(null);};
      const finish=value=>{
        if(settled)return;settled=true;doc.removeEventListener('keydown',onKeyDown);overlay.remove();
        if(value===null){resolve(null);return;}
        const kind=langSelect.value;
        const selected=selects.map(select=>{const user=users.find(u=>String(u.id)===select.value);return user?String(user.nome||user.name||''):'';});
        resolve({languageKind:kind,metadata:{shift:controls.shift.value.trim(),room:controls.room.value.trim(),director:controls.director.value.trim()},teachers:selected});
      };
      const generateButton=doc.createElement('button');generateButton.type='button';generateButton.textContent='Gerar e descarregar';generateButton.style.cssText='border:1px solid #2459a6;border-radius:7px;padding:10px 14px;background:#2459a6;color:#fff;font:inherit;font-weight:600;cursor:pointer;';generateButton.addEventListener('click',()=>finish(langSelect.value));actions.appendChild(generateButton);
      const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancelar';cancel.style.cssText='border:0;border-radius:7px;padding:10px 14px;background:transparent;color:inherit;font:inherit;cursor:pointer;';cancel.addEventListener('click',()=>finish(null));actions.appendChild(cancel);
      dialog.appendChild(actions);overlay.appendChild(dialog);overlay.addEventListener('click',event=>{if(event.target===overlay)finish(null);});
      doc.addEventListener('keydown',onKeyDown);doc.body.appendChild(overlay);
    });
  }
  function classDisciplines(students, classCode, languageKindValue) {
    const reference = students[0] ? { ...students[0], lingua: languageDisc(languageKindValue) } : { classe: classCode, lingua: languageDisc(languageKindValue) };
    const source = window.discs(reference);
    if (!Array.isArray(source)) return source;
    let result = source.slice();
    // Todos os modelos com opção de língua estrangeira (incluindo EJA)
    // usam a disciplina efectiva da turma: Inglês ou Francês. O rótulo
    // genérico "Língua Estrangeira" pertence apenas à estrutura do modelo.
    result[1] = languageDisc(languageKindValue);
    // Os dois modelos EJA têm 11 disciplinas efectivas. O XLSM reserva 12
    // posições; manter o slot 9 (Educação Física) vazio, sem deslocar EMC,
    // EVP e Educação Laboral para linhas/colunas de outra disciplina.
    if (String(classCode || '').startsWith('EJA')) {
      const withoutPhysicalEducation = result.filter(d => !['edfisica','educacaofisica'].includes(norm(d)));
      if (withoutPhysicalEducation.length === 11) {
        result = withoutPhysicalEducation.slice();
        result.splice(8, 0, '');
      }
    }
    return result;
  }
  function noteHasValues(note) {
    return !!note && ['mac1','npt1','mac2','npt2','mac3','npt3','ne','rec','mt1','mt2','mt3'].some(k => note[k] !== null && note[k] !== undefined && note[k] !== '');
  }
  function validMark(value, label) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 20) throw new Error('Nota inválida (' + label + '): ' + value + '. As notas têm de estar entre 0 e 20.');
    return n;
  }
  function writeList(pkg, map, students, classLanguage) {
    const doc = pkg.docs[map.sheets.students];
    const first = map.students.firstRow;
    const capacity = map.students.lastPreparedRow - first + 1;
    const last = first + capacity - 1;
    // Limpar apenas células de entrada; fórmulas auxiliares e estilos ficam intactos.
    for (let r = first; r <= last; r++) {
      for (const c of INPUT_LIST_COLS) clearCellValue(doc, c + r);
    }
    students.forEach((a, i) => {
      const r = first + i;
      const values = {
        A: {v: i + 1, k: 'number'},
        B: {v: a.processo || '', k: 'text'},
        C: {v: a.nome || '', k: 'text'},
        D: {v: isEstimatedBirthDate(a) && a.idadeFicheiro ? Number(a.idadeFicheiro) : ageYears(a.dnasc), k: 'number'},
        E: {v: a.sexo || '', k: 'text'},
        F: {v: classLanguage, k: 'text'},
        G: {v: a.vez || ([true,1,'1','true','sim','yes'].includes(typeof a.repetente==='string'?a.repetente.trim().toLowerCase():a.repetente) ? '2ª' : '1ª'), k: 'text'},
        H: {v: a.obs || '', k: 'text'},
        I: {v: a.deficiencia || '', k: 'text'},
        L: {v: a.enc || '', k: 'text'},
        M: {v: a.tel || '', k: 'text'}
      };
      for (const [col, item] of Object.entries(values)) {
        if (item.v !== '' && item.v !== null && item.v !== undefined) {
          if (setCellValue(doc, col + r, item.v, item.k) === false) throw new Error('O mapa tenta escrever numa célula calculada: Lista!' + col + r + '.');
        }
      }
    });
  }
  const PORTUGUESE_MONTHS = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  function parseCalendarDate(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    let year, month, day, match;
    if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw))) {
      year=Number(match[1]); month=Number(match[2]); day=Number(match[3]);
    } else if ((match = /^(\d{1,2})[\\/. -](\d{1,2})[\\/. -](\d{4})$/.exec(raw))) {
      day=Number(match[1]); month=Number(match[2]); year=Number(match[3]);
    } else return null;
    const date = new Date(Date.UTC(year, month-1, day));
    if (date.getUTCFullYear()!==year || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day) return null;
    return {year,month,day};
  }
  function formatPortugueseDate(value) {
    const parts = parseCalendarDate(value);
    return parts ? String(parts.day).padStart(2,'0')+'/'+String(parts.month).padStart(2,'0')+'/'+parts.year : '';
  }
  function writeStudentData(pkg, map, students) {
    const config = map.studentData;
    const doc = pkg.docs[map.sheets.studentData];
    if (!config || !doc) throw new Error('O mapa ou a folha Dados dos Alunos não está configurado para ' + map.id + '.');
    const first = Number(config.firstRow || 5);
    const configuredLast = Number(config.lastRow || (first + 59));
    // A capacidade efectiva acompanha as linhas inseridas por expandForRoster.
    // Mantém-se, no mínimo, a área original do modelo para turmas menores.
    const last = Math.max(configuredLast, first + students.length - 1);
    const capacity = last-first+1;
    const columns = config.columns || {};
    const formulaColumn = config.birthDateFormula || '';
    const ordinalColumn = config.ordinalColumn || 'A';
    const nameColumn = config.nameColumn || 'B';
    const sourceNameColumn = map.students && map.students.columns && map.students.columns.fullName;
    const sourceNameSheet = map.sheets.students;
    if (!sourceNameColumn || !sourceNameSheet) {
      throw new Error('O mapa não identifica a coluna de nomes na folha Lista para ' + map.id + '.');
    }
    const sourceNameSheetRef = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(sourceNameSheet)
      ? sourceNameSheet
      : "'" + String(sourceNameSheet).replace(/'/g, "''") + "'";
    // Capturar a fórmula original antes de qualquer escrita. Cada modelo conserva
    // a sua própria regra de conversão da data (incluindo o IFERROR do EJA).
    let birthFormulaTemplate = null;
    if (formulaColumn) {
      for (let row=first; row<=configuredLast; row++) {
        const cell = getCell(doc, formulaColumn + row);
        const formula = firstByName(cell, 'f');
        if (formula && formula.textContent) {
          birthFormulaTemplate = { row, formula: formula.textContent };
          break;
        }
      }
      if (!birthFormulaTemplate) {
        throw new Error('Não foi encontrada uma fórmula original de data de nascimento em ' + map.id + '.');
      }
    }
    const inputColumns = [...new Set(Object.values(columns).filter(Boolean))].filter(col=>col!==formulaColumn);
    for (let row=first; row<=last; row++) {
      for (const col of inputColumns) clearCellInput(doc,col+row);
    }
    const fieldValues = (student) => ({
      naturalidade: student.nat || '',
      municipio: student.mun || '',
      provincia: student.prov || '',
      pai: student.pai || '',
      mae: student.mae || '',
      processo: student.processo || '',
      bi: student.bi || '',
      biDat: formatPortugueseDate(student.biDat),
      biLoc: student.biLoc || '',
      sexo: student.sexo || ''
    });
    const written = Math.min(students.length,capacity);
    for (let i=0;i<written;i++) {
      const student=students[i], row=first+i;
      const estimated=isEstimatedBirthDate(student);
      const birth=estimated?null:parseCalendarDate(student.dnasc);
      if (['split-date-parts','date-parts-with-formula'].includes(config.layout) && birth) {
        setCellValue(doc,columns.birthDay+row,birth.day,'number');
        setCellValue(doc,columns.birthMonth+row,PORTUGUESE_MONTHS[birth.month-1],'text');
        setCellValue(doc,columns.birthYear+row,birth.year,'number');
      } else if (config.layout==='full-date' && birth && columns.birthDate) {
        setCellValue(doc,columns.birthDate+row,formatPortugueseDate(student.dnasc),'text');
      }
      const values=fieldValues(student);
      for (const [field,value] of Object.entries(values)) {
        const col=columns[field];
        if (col && value!=='' && value!==null && value!==undefined) setCellValue(doc,col+row,String(value),'text');
      }
    }
    // Reconstruir a numeração e a identificação em todas as posições preparadas,
    // incluindo as linhas que estavam incompletas nos modelos originais.
    for (let row=first; row<=last; row++) {
      const position = row - first + 1;
      setCellValue(doc, ordinalColumn + row, 'Nº ' + position, 'text');
      const sourceRow = Number(map.students.firstRow) + position - 1;
      setCellFormula(doc, nameColumn + row, sourceNameSheetRef + '!' + sourceNameColumn + sourceRow);
    }
    if (formulaColumn) {
      const templateRow = birthFormulaTemplate.row;
      const templateFormula = birthFormulaTemplate.formula;
      for (let row=first;row<=last;row++) {
        // Transladar apenas referências relativas à linha-base da fórmula original.
        const translatedFormula = templateFormula.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)/g,
          (match, column, absoluteRow, rowText) =>
            Number(rowText) === templateRow && absoluteRow !== '$'
              ? column + absoluteRow + row
              : match);
        const guardedFormula = 'IF(OR(C'+row+'="",D'+row+'="",E'+row+'=""),"",'+translatedFormula+')';
        setCellFormula(doc,formulaColumn+row,guardedFormula);
      }
    }
    // Não declarar a ficha completa se faltar numeração, nome ligado à Lista
    // ou fórmula de data em qualquer aluno efectivo.
    for (let i=0; i<students.length; i++) {
      const row = first + i;
      const ordinalCell = getCell(doc, ordinalColumn + row);
      const nameCell = getCell(doc, nameColumn + row);
      if (nodeText(ordinalCell) !== 'Nº ' + (i + 1)) {
        throw new Error('Numeração incompleta em Dados dos Alunos!' + ordinalColumn + row + '.');
      }
      if (!cellFormula(nameCell)) {
        throw new Error('Identificação do aluno sem fórmula em Dados dos Alunos!' + nameColumn + row + '.');
      }
      if (formulaColumn && !cellFormula(getCell(doc, formulaColumn + row))) {
        throw new Error('Data de nascimento sem fórmula em Dados dos Alunos!' + formulaColumn + row + '.');
      }
    }
    return {written,omitted:Math.max(0,students.length-capacity),capacity};
  }
  function repairBrokenTermReferences(pkg) {
    const started = Date.now();
    const termName = Object.keys(pkg.docs).find(name =>
      norm(name).replace(/[^a-z0-9]/g, '') === 'termosdefrequencia');
    if (!termName) throw new Error('Não foi possível reparar referências: folha dos Termos ausente.');
    const doc = pkg.docs[termName];
    const data = firstByName(doc, 'sheetData');
    if (!data) throw new Error('Não foi possível reparar referências: folha dos Termos sem sheetData.');
    let found = 0;
    let repaired = 0;
    let clearedOrphaned = 0;

    // Indexar uma única vez. getCell/findRow percorrem milhares de linhas;
    // chamá-los repetidamente para cada #REF! tornava a reparação quadrática
    // e bloqueava a geração do modelo da 9.ª Classe.
    const cellByRef = new Map();
    for (const row of getRows(data)) {
      for (const cell of Array.from(row.children)) {
        if (cell.localName === 'c') cellByRef.set(cell.getAttribute('r'), cell);
      }
    }
    const mergeByStart = new Map();
    for (const node of Array.from(firstByName(doc, 'mergeCells')?.children || [])) {
      if (node.localName !== 'mergeCell') continue;
      const value = node.getAttribute('ref');
      if (value) mergeByStart.set(value.split(':')[0], value);
    }

    for (const row of getRows(data)) {
      const rowNum = Number(row.getAttribute('r'));
      for (const cell of Array.from(row.children).filter(node => node.localName === 'c')) {
        const formulaNode = firstByName(cell, 'f');
        const formula = formulaNode && formulaNode.textContent || '';
        if (!formula.includes('#REF!') || !/Pauta Final/i.test(formula)) continue;
        found++;
        const ref = cell.getAttribute('r');
        const parsed = splitCellRef(ref);
        if (!parsed) throw new Error('Referência de célula inválida durante a reparação: ' + ref);
        let anchorRow = rowNum - 48;
        let replacement = '';
        while (anchorRow >= 1) {
          const anchorCell = cellByRef.get(parsed.col + anchorRow);
          const anchorFormulaNode = anchorCell && firstByName(anchorCell, 'f');
          const anchorFormula = anchorFormulaNode && anchorFormulaNode.textContent || '';
          if (anchorFormula && !anchorFormula.includes('#REF!') && /Pauta Final/i.test(anchorFormula)) {
            const blockDelta = (rowNum - anchorRow) / 48;
            if (!Number.isInteger(blockDelta) || blockDelta < 1) {
              throw new Error('Deslocamento inválido ao reparar ' + ref + '.');
            }
            replacement = anchorFormula.replace(/(('Pauta Final'|Pauta Final)!\$?[A-Z]{1,3}\$?)(\d+)/gi,
              (match, prefix, sheet, sourceRow) => prefix + String(Number(sourceRow) + blockDelta));
            break;
          }
          anchorRow -= 48;
        }
        if (replacement && !replacement.includes('#REF!') && replacement !== formula) {
          formulaNode.textContent = replacement;
          repaired++;
          continue;
        }

        // Só remover uma referência órfã quando a âncora e os oito blocos
        // anteriores provam que aquela célula mesclada deve permanecer vazia.
        const exactBrokenReference = /^\s*'?Pauta Final'?!#REF!\s*$/i.test(formula);
        const mergeRef = mergeByStart.get(ref);
        const mergeMatch = mergeRef && /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/.exec(mergeRef);
        let isConfirmedOrphan = exactBrokenReference && !!mergeMatch;
        if (isConfirmedOrphan) {
          const [, startCol, startRowText, endCol, endRowText] = mergeMatch;
          isConfirmedOrphan = startCol === parsed.col && Number(startRowText) === rowNum &&
            Number(endRowText) === rowNum && colNumber(endCol) >= colNumber(startCol);
          for (let offset = 1; isConfirmedOrphan && offset <= 8; offset++) {
            const peerRow = rowNum - (48 * offset);
            const peerRef = parsed.col + peerRow;
            const peerMerge = mergeByStart.get(peerRef);
            const peerCell = cellByRef.get(peerRef);
            const peerFormula = peerCell && firstByName(peerCell, 'f');
            const expectedPeerMerge = startCol + peerRow + ':' + endCol + peerRow;
            if (peerMerge !== expectedPeerMerge || peerFormula) isConfirmedOrphan = false;
          }
        }
        if (isConfirmedOrphan) {
          cell.removeChild(formulaNode);
          clearedOrphaned++;
          continue;
        }
        throw new Error('Não foi possível reconstruir com segurança a fórmula de ' + ref + '.');
      }
    }
    if (repaired + clearedOrphaned !== found) {
      throw new Error('Reparação incompleta das referências dos Termos: ' +
        (repaired + clearedOrphaned) + '/' + found + '.');
    }
    return { found, repaired, clearedOrphaned, elapsedMs: Date.now() - started };
  }
  function writeTermStudentIdentity(pkg, map, students, disciplines) {
    const termName = Object.keys(pkg.docs).find(name =>
      norm(name).replace(/[^a-z0-9]/g, '') === 'termosdefrequencia');
    if (!termName) throw new Error('O modelo XLSM não contém a folha «Termos de Frequência».');
    const doc = pkg.docs[termName];
    const writer = createSheetCellWriter(doc);
    const layout = map.studentData && map.studentData.layout;
    const isSplitDate = layout === 'split-date-parts';
    const isLegacyTransition = ['7a-transicao', '8a-transicao'].includes(map.id);
    const write = (ref, value, kind = 'text') => {
      if (writer.set(ref, value, kind, true) === false) {
        throw new Error('Não foi possível preencher a identificação do aluno em ' + termName + '!' + ref + '.');
      }
    };
    const stats = { students: 0, guardians: 0, contacts: 0, birthDates: 0 };
    // O exemplar contém as designações curriculares na coluna «Disciplina».
    // Os cinco modelos-base do Git têm essas células vazias; repô-las em cada
    // bloco de 48 linhas sem alterar as posições nem as fórmulas das notas.
    // EJA mantém 11 disciplinas: a posição de Educação Física fica vazia.
    const isEja = String(map.id || '').startsWith('eja');
    const termSubjectLabels = [
      'L. Portuguesa',
      'L. Estrangeira',
      'Matemática',
      'Biologia',
      'Física',
      'Química',
      'Geografia',
      'História',
      isEja ? '' : 'Ed. Física',
      'E. M. Cívica',
      'Ed. Visual e Plástica',
      'Ed. Laboral'
    ];
    if (!Array.isArray(disciplines) || disciplines.length !== 12) {
      throw new Error('Não foi possível identificar as 12 posições curriculares para os Termos de Frequência.');
    }
    // Os modelos XLSM têm as células e a formatação do termo, mas alguns
    // guardam os dizeres institucionais como strings vazias. Repor aqui o
    // texto fixo do exemplar em cada bloco de 48 linhas, sem alterar estilos,
    // mesclagens, imagens ou os campos variáveis do aluno.
    const fixedHeader = {
      E5:'REPÚBLICA DE ANGOLA',
      E6:'GOVERNO PROVINCIAL DE BENGUELA',
      E7:'GABINETE PROVINCIAL DA EDUCAÇÃO',
      E8:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
      E9:'COLÉGIO Nº 0016 BLA RAÚL DAVID - CATUMBELA',
      E11:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
      W12:'Processo Nº',
      E13:'Nome do aluno:',
      O13:'natural',
      T13:'município',
      Y13:'província',
      E14:'Nascido   aos',
      J14:'filho de',
      T14:'e de',
      E15:'Portador do BI/Passaporte/Cédula Nº',
      N15:'Emitido em',
      S15:'aos',
      E18:'Disciplina',
      F18: String(map.id || '').startsWith('eja') ? '1º Ano' : '7ª Classe',
      I18:'Turma ___',
      K18:'Nº ___',
      M18:'Rúbrica do(a) Director(a)',
      N18: String(map.id || '').startsWith('eja') ? '2º Ano' : '8ª Classe',
      Q18:'Turma ___',
      S18:'Nº ___',
      U18:'Rúbrica do(a) Director(a)',

      AC18:'Rúbrica do(a) Director(a)',
      F19:'Período: _________',
      I19:'Ano Lectivo ______________',
      N19:'Período: _________',
      Q19:'Ano Lectivo ______________',
      F20:'MT1',G20:'MT2',H20:'MT3',I20:'MFD',J20:'NE',K20:'MFED',L20:'NER/NEO',
      N20:'MT1',O20:'MT2',P20:'MT3',Q20:'MFD',R20:'NE',S20:'MFED',T20:'NER/NEO',
      V20:'MT1',W20:'MT2',X20:'MT3',Y20:'MFD',Z20:'NE',AA20:'MFED',AB20:'NER/NEO',
      E33: isEja ? '' : 'Empreendedorismo',
      E34:'Resultado Final',
      E35:'O DIRECTOR DE TURMA',
      E36:'Data',
      F36:' ________ de ________ de_________',
      N36:' ________ de ________ de_________',
      V36:' ________ de ________ de_________',
      E38:'INFORMAÇÕES IMPORTANTES',
      E39:'Disciplina com maior aproveitamento',
      H39:'______________________________________________________________________________________________________________________________________________________',
      E40:'Tendências reveladas',
      F40:'___________________________________________________________________________________________________________________________________________________________________',
      E41:'Aproveitamento final do I Ciclo',
      G41:'_____________________________________________________________________________________________________________________________________________________________',
      E42:'Data de conclusão do I Ciclo',
      G42:'________________________________ / ______________________________________________________ / _______________________________________',
      E44:'O CONSELHO DE NOTAS',
      K44:'O SUBDIRECTOR PEDAGÓGICO',
      V44:'O DIRECTOR',
      E45:'__________________________________',
      E46:'__________________________________',
      K46:'_______________________________________________',
      V46:'____________________________________________',
      E47:'__________________________________',
      K47:'Lic. Raúl Sapalo José',
      V47:'Dr. Fernando César',
      L48:'_________/_________________/__________',
      W48:'_________/_________________/__________'
    };
    for (let i = 0; i < students.length; i++) {
      const student = students[i] || {};
      const offset = i * 48;
      // O número de ordem é escrito no bloco da matrícula actual ou do histórico;
      // nunca deve ficar fixo na coluna AA (bloco da 9.ª Classe).
      for (let subjectIndex = 0; subjectIndex < termSubjectLabels.length; subjectIndex++) {
        write('E' + (21 + subjectIndex + offset), termSubjectLabels[subjectIndex]);
      }
      for (const [ref, value] of Object.entries(fixedHeader)) {
        if (writer.set(ref.replace(/(\d+)$/, (_, row) => String(Number(row) + offset)), value, 'text', true) === false) {
          throw new Error('Não foi possível repor o cabeçalho fixo do Termo de Frequência em ' + termName + '!' + ref + '.');
        }
      }
      const name = String(student.nome || '').trim();
      const naturalidade = String(student.nat || '').trim();
      const municipio = String(student.mun || '').trim();
      const provincia = String(student.prov || '').trim();
      const father = String(student.pai || '').trim();
      const mother = String(student.mae || '').trim();
      const guardian = String(student.enc || '').trim();
      const guardianContact = String(student.tel || '').trim();

      const setRich = (ref, runs) => {
        if (writer.setRichText(ref, runs, true) === false) {
          throw new Error('Não foi possível preencher a identificação do aluno em ' + termName + '!' + ref + '.');
        }
      };
      const underlineField = (value, width) => {
        const text = String(value || '').trim();
        return [
          { text, bold: true, color: 'FF000000' },
          { text: '_'.repeat(Math.max(0, width - text.length)), bold: false, color: 'FF000000' }
        ];
      };

      // Os rótulos e preposições pertencem ao modelo; apenas os dados são
      // variáveis. O número do processo ocupa a célula mesclada Y:AB.
      const blackBold = value => [{ text: String(value || ''), bold: true, color: 'FF000000' }];
      write('Y' + (12 + offset), student.processo || '');
      setRich('F' + (13 + offset), blackBold(name));
      // Os três valores têm posições próprias no cabeçalho do termo.
      // Os campos variáveis seguem o exemplar: negrito preto; os rótulos e
      // preposições fixas permanecem com o estilo original do modelo.
      setRich('Q' + (13 + offset), blackBold(naturalidade));
      setRich('V' + (13 + offset), blackBold(municipio));
      setRich('AA' + (13 + offset), blackBold(provincia));

      const birth = isEstimatedBirthDate(student) ? null : parseCalendarDate(student.dnasc);
      const birthCell = 'F' + (14 + offset);
      if (isSplitDate) {
        write('G' + (14 + offset), '');
        write('H' + (14 + offset), '');
      }
      // Não criar nem alterar mesclagens: cada modelo mantém exactamente
      // a estrutura que já traz na origem, inclusive nos blocos adicionais.
      setRich(birthCell, blackBold(birth ? formatPortugueseDate(student.dnasc) : ''));
      // A coluna I é o espaçador entre a data de nascimento e «filho de».
      // Alguns modelos antigos contêm um zero residual nesta posição; limpá-lo
      // em todos os termos evita que apareça como dado do aluno no PDF.
      write('I' + (14 + offset), '');
      if (birth) stats.birthDates++;

      setRich('L' + (14 + offset), blackBold(father));
      setRich('V' + (14 + offset), blackBold(mother));
      setRich('I' + (15 + offset), blackBold(student.bi || ''));
      setRich('P' + (15 + offset), blackBold(student.biLoc || ''));
      setRich('T' + (15 + offset), blackBold(formatPortugueseDate(student.biDat)));

      // Preservar a mesclagem original E:AC do exemplar. Os rótulos fixos
      // e os dados variáveis ficam na mesma célula, com os valores a negrito.
      const guardianRow = 16 + offset;
      const contactsRow = 17 + offset;
      const workplace = String(student.localTrabalho || student.local_trabalho || student.trabalhoEnc || '').trim();
      // Repor exactamente os comprimentos de sublinhado do exemplar:
      // 52 caracteres para o Encarregado e 44 para o Local de trabalho.
      setRich('E' + guardianRow, [
        { text: 'Encarregado de educação', bold: false },
        ...underlineField(guardian, 52),
        { text: 'Local de trabalho', bold: false },
        ...underlineField(workplace, 44)
      ]);

      // Reproduzir os três campos e os dois separadores do exemplar, sem
      // introduzir espaços que não existem no texto original da célula.
      const contactParts = guardianContact.split(/[\\/;,]+/).map(value => value.trim()).filter(Boolean).slice(0, 3);
      setRich('E' + contactsRow, [
        { text: 'Contactos', bold: false },
        ...underlineField(contactParts[0] || '', 27),
        { text: '/', bold: false },
        ...underlineField(contactParts[1] || '', 44),
        { text: '/', bold: false },
        ...underlineField(contactParts[2] || '', 38)
      ]);
      if (guardian) stats.guardians++;
      if (guardianContact) stats.contacts++;
      stats.students++;
    }
    return stats;
  }

  function createSheetCellWriter(doc) {
    const data = firstByName(doc, 'sheetData');
    if (!data) throw new Error('Folha sem sheetData.');
    const rows = new Map();
    const cells = new Map();
    for (const row of Array.from(data.children).filter(node => node.localName === 'row')) {
      const rowNum = Number(row.getAttribute('r'));
      rows.set(rowNum, row);
      for (const cell of Array.from(row.children).filter(node => node.localName === 'c')) {
        cells.set(cell.getAttribute('r'), cell);
      }
    }
    function getOrCreateCell(ref) {
      const p = splitCellRef(ref);
      if (!p) throw new Error('Referência de célula inválida: ' + ref);
      let row = rows.get(p.row);
      if (!row) {
        row = doc.createElementNS(MAIN_NS, 'row');
        row.setAttribute('r', String(p.row));
        const next = Array.from(data.children).find(node => node.localName === 'row' && Number(node.getAttribute('r')) > p.row);
        data.insertBefore(row, next || null);
        rows.set(p.row, row);
      }
      let cell = cells.get(ref);
      if (!cell) {
        cell = doc.createElementNS(MAIN_NS, 'c');
        cell.setAttribute('r', ref);
        const targetCol = colNumber(p.col.replace('$', ''));
        const next = Array.from(row.children).find(node => {
          if (node.localName !== 'c') return false;
          const parsed = splitCellRef(node.getAttribute('r'));
          return parsed && colNumber(parsed.col.replace('$', '')) > targetCol;
        });
        row.insertBefore(cell, next || null);
        cells.set(ref, cell);
      }
      return cell;
    }
    function clear(ref) {
      const cell = cells.get(ref);
      if (!cell || firstByName(cell, 'f')) return;
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is') cell.removeChild(child);
      }
      cell.removeAttribute('t');
    }
    function set(ref, value, kind, replaceFormula = false) {
      const cell = getOrCreateCell(ref);
      if (firstByName(cell, 'f') && !replaceFormula) return false;
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
      }
      cell.removeAttribute('t');
      if (value === null || value === undefined || value === '') return true;
      if (kind === 'number' && Number.isFinite(Number(value))) {
        const v = doc.createElementNS(MAIN_NS, 'v');
        v.textContent = String(Number(value));
        cell.appendChild(v);
      } else {
        cell.setAttribute('t', 'inlineStr');
        const is = doc.createElementNS(MAIN_NS, 'is');
        const t = doc.createElementNS(MAIN_NS, 't');
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        t.textContent = String(value);
        is.appendChild(t);
        cell.appendChild(is);
      }
      return true;
    }
    function setRichText(ref, runs, replaceFormula = false) {
      const cell = getOrCreateCell(ref);
      if (firstByName(cell, 'f') && !replaceFormula) return false;
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
      }
      cell.removeAttribute('t');
      cell.setAttribute('t', 'inlineStr');
      const is = doc.createElementNS(MAIN_NS, 'is');
      for (const run of runs || []) {
        if (run.text === null || run.text === undefined || run.text === '') continue;
        const r = doc.createElementNS(MAIN_NS, 'r');
        const rPr = doc.createElementNS(MAIN_NS, 'rPr');
        const bold = doc.createElementNS(MAIN_NS, 'b');
        if (!run.bold) bold.setAttribute('val', '0');
        rPr.appendChild(bold);
        if (run.color) {
          const color = doc.createElementNS(MAIN_NS, 'color');
          color.setAttribute('rgb', String(run.color));
          rPr.appendChild(color);
        }
        r.appendChild(rPr);
        const t = doc.createElementNS(MAIN_NS, 't');
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        t.textContent = String(run.text);
        r.appendChild(t);
        is.appendChild(r);
      }
      cell.appendChild(is);
      return true;
    }
    return { clear, set, setRichText };
  }
  function writeMiniGrades(pkg, map, students, disciplines, notasMap, year, extraPerBlock, classLanguageKind) {
    const doc = pkg.docs[map.sheets.miniGrades];
    const mg = map.miniGrades;
    extraPerBlock = extraPerBlock || 0;
    const starts = mg.subjectBlockRows;
    const capacity = map.students.lastPreparedRow - map.students.firstRow + 1;
    const writer = createSheetCellWriter(doc);
    const inputCols = mg.writeOnlyInputColumns || [];
    for (let d = 0; d < disciplines.length; d++) {
      const start = starts[d] + d * extraPerBlock;
      const disc = disciplines[d];
      for (let j = 0; j < capacity; j++) {
        const row = start + j;
        for (const col of inputCols) writer.clear(col + row);
      }
      for (let i = 0; i < students.length; i++) {
        const a = students[i];
        const row = start + i;
        let n = window.getN_map(notasMap, a.id, disc, year);
        if (d === 1) {
          const ownLanguage = languageDisc(languageKind(a) || classLanguageKind);
          const ownNotes = window.getN_map(notasMap, a.id, ownLanguage, year);
          if (noteHasValues(ownNotes)) n = ownNotes;
          else n = window.getN_map(notasMap, a.id, languageDisc(classLanguageKind), year);
        }
        const writes = [
          [mg.quarter1.mac, n.mac1, 'MAC1'],
          [mg.quarter1.npt, n.npt1, 'NPT1'],
          [mg.quarter2.mac, n.mac2, 'MAC2'],
          [mg.quarter2.npt, n.npt2, 'NPT2'],
          [mg.quarter3.mac, n.mac3, 'MAC3']
        ];
        if (mg.quarter3.npt) writes.push([mg.quarter3.npt, n.npt3, 'NPT3']);
        if (mg.annual.exam) writes.push([mg.annual.exam, n.ne, 'NE']);
        if (mg.annual.recovery) writes.push([mg.annual.recovery, n.rec, 'RECURSO']);
        for (const [col, value, label] of writes) {
          if (!col) continue;
          const v = validMark(value, a.nome + ' · ' + disc + ' · ' + label);
          if (writer.set(col + row, v, 'number') === false) {
            throw new Error('O mapa tenta escrever numa célula calculada: Mini-Pautas!' + col + row + '.');
          }
        }
      }
    }
  }
  async function resolveTermHistory(students, classCode) {
    const historicalClasses = classCode === '8' ? ['7'] :
      classCode === '9' ? ['7','8'] :
      classCode === 'EJA2' ? ['EJA1'] : [];
    if (!historicalClasses.length) return new Map();
    const api = window.AcademicHistory;
    if (!api || typeof api.getTermData !== 'function') {
      throw new Error('O Histórico Escolar central não está disponível. Não é possível gerar os Termos de Frequência com o histórico anterior.');
    }
    const user = window.currentUser || {};
    const roles = [user.profileRole, user.role].map(role => String(role || '').toLowerCase());
    const canRead = roles.some(role => role === 'admin' ||
      ['chefe_secretaria','secretario_administrativo','secretario_pedagogico'].includes(role));
    if (!canRead) {
      throw new Error('A conta actual não tem permissão para consultar o Histórico Escolar necessário aos Termos de Frequência.');
    }
    const result = new Map();
    let cursor = 0;
    const concurrency = Math.min(6, students.length);
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (cursor < students.length) {
        const index = cursor++;
        const student = students[index];
        const data = await api.getTermData(student);
        result.set(String(student.id), {
          students: Array.isArray(data && data.students) ? data.students : [],
          notes: Array.isArray(data && data.notes) ? data.notes : []
        });
      }
    }));
    return result;
  }

  function writeTermHistory(pkg, students, disciplines, historyByStudent, notesMap, currentYear, currentClass, currentGroup) {
    const termName = Object.keys(pkg.docs).find(name =>
      norm(name).replace(/[^a-z0-9]/g, '') === 'termosdefrequencia');
    if (!termName) throw new Error('O modelo XLSM não contém a folha «Termos de Frequência».');
    const doc = pkg.docs[termName];
    // Indexar as células uma única vez: o termo contém milhares de linhas e
    // a escrita de cada nota histórica não deve voltar a percorrer toda a folha.
    const writer = createSheetCellWriter(doc);
    const historyStarted = Date.now();
    reportProgress('histórico XLSM: índice da folha criado', '');
    const blockByClass = {
      '7':  { title:'7ª Classe', startCol:'F', groupCol:'I', orderCol:'K', periodCol:'F', yearCol:'I', dataCols:['F','G','H','I'], resultCol:'F', directorCol:'F' },
      '8':  { title:'8ª Classe', startCol:'N', groupCol:'Q', orderCol:'S', periodCol:'N', yearCol:'Q', dataCols:['N','O','P','Q'], resultCol:'N', directorCol:'N' },
      '9':  { title:'9ª Classe', startCol:'V', groupCol:'Y', orderCol:'AA', periodCol:'V', yearCol:'Y', dataCols:['V','W','X','Y'], resultCol:'V', directorCol:'V' },
      EJA1: { title:'1º Ano', startCol:'F', groupCol:'I', orderCol:'K', periodCol:'F', yearCol:'I', dataCols:['F','G','H','I'], resultCol:'F', directorCol:'F' },
      EJA2: { title:'2º Ano', startCol:'N', groupCol:'Q', orderCol:'S', periodCol:'N', yearCol:'Q', dataCols:['N','O','P','Q'], resultCol:'N', directorCol:'N' }
    };
    const statusLabelsByClass = {
      '7': { aprovado:'TRANSITA', reprovado:'NÃO TRANSITA' },
      '8': { aprovado:'TRANSITA', reprovado:'NÃO TRANSITA' },
      EJA1: { aprovado:'TRANSITA', reprovado:'NÃO TRANSITA' },
      '9': { aprovado:'APTO/A', reprovado:'NÃO APTO/A' },
      EJA2: { aprovado:'APTO/A', reprovado:'NÃO APTO/A' }
    };
    const sharedStatusLabels = {
      recurso:'EM RECURSO', transferido:'TRANSFERIDO/A', desistente:'DESISTENTE',
      anulado:'ANULADO', por_apurar:'POR APURAR'
    };
    const statusLabelFor = (classCode, status) => {
      const key = String(status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const labels = statusLabelsByClass[String(classCode || '')] || {};
      if (['aprovado','apto','apto/a','transita'].includes(key)) return labels.aprovado || '';
      if (['reprovado','nao aprovado','nao apto','nao apto/a','nao transita'].includes(key)) return labels.reprovado || '';
      return sharedStatusLabels[key] || '';
    };
    const normDisciplineKey = value => String(value || '').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const isLanguageSlot = value => /^lingua(?:estrangeira|francesa|inglesa)$/.test(normDisciplineKey(value));
    const put = (ref, value, kind) => {
      if (value === null || value === undefined || value === '') return;
      if (writer.set(ref, value, kind) === false) {
        throw new Error('Não foi possível preencher o histórico: a célula ' + termName + '!' + ref + ' contém uma fórmula que deve ser preservada.');
      }
    };
    const directors = window.S && Array.isArray(window.S.directores) ? window.S.directores : [];
    const counts = { students:0, enrollments:0, grades:0 };
    for (let i = 0; i < students.length; i++) {
      const current = students[i];
      const offset = i * 48;
      const data = historyByStudent.get(String(current.id)) || { students:[], notes:[] };
      for (const historic of data.students) {
        const block = blockByClass[String(historic.classe || '')];
        if (!block) continue;
        const headerRow = 18 + offset;
        const dataRow = 21 + offset;
        const year = String(historic.anoLectivo || '').trim();
        if (!year) throw new Error('O histórico de ' + current.nome + ' não identifica o ano lectivo; o Termo de Frequência foi cancelado.');
        const group = String(historic.turma || '--');
        const period = String(historic.periodo || '--');
        const order = String(historic.ordem || '--');
        put(block.startCol + headerRow, block.title, 'text');
        put(block.groupCol + headerRow, 'Turma: ' + group, 'text');
        put(block.orderCol + headerRow, 'Nº ' + order, 'text');
        put(block.periodCol + (19 + offset), 'Período: ' + period, 'text');
        put(block.yearCol + (19 + offset), 'Ano Lectivo ' + year, 'text');

        const director = directors.find(item => item.classe === historic.classe && item.turma === historic.turma);
        if (director && director.nome) put(block.directorCol + (35 + offset), director.nome, 'text');
        const status = statusLabelFor(historic.classe, historic._historicoStatus);
        if (status) put(block.resultCol + (34 + offset), status, 'text');

        const notesByDiscipline = new Map();
        for (const note of data.notes) {
          if (!note || note.alunoId !== historic.id || String(note.anoLectivo || '') !== year) continue;
          const key = isLanguageSlot(note.disciplina) ? '__language__' : normDisciplineKey(note.disciplina);
          notesByDiscipline.set(key, note);
        }
        for (let d = 0; d < disciplines.length; d++) {
          const discipline = disciplines[d];
          const note = notesByDiscipline.get(isLanguageSlot(discipline) ? '__language__' : normDisciplineKey(discipline));
          if (!note) continue;
          const cols = block.dataCols;
          const values = [note.mt1, note.mt2, note.mt3];
          for (let j = 0; j < 3; j++) {
            const value = values[j];
            if (value !== null && value !== undefined && value !== '') {
              put(cols[j] + (dataRow + d), value, 'number');
              counts.grades++;
            }
          }
          let mfd = note._historicMFD ?? null;
          if (historic.classe !== '9' && historic.classe !== 'EJA2' &&
              typeof window._sgeNotaFinalOficial === 'function') {
            mfd = window._sgeNotaFinalOficial(historic, discipline, note, year, mfd, false);
          }
          if (mfd !== null && mfd !== undefined && mfd !== '') {
            put(cols[3] + (dataRow + d), Math.round(Number(mfd)), 'number');
            counts.grades++;
          }
        }
        counts.students++;
        counts.enrollments++;
      }
      // Preencher explicitamente o bloco da matrícula actual. MT1/MT2/MT3 são
      // calculadas de MAC/NPT quando não existem pré-calculadas; a MFD usa essas MT.
      // As fórmulas herdadas
      // dos modelos não são fiáveis em todos os cinco XLSM; o Termo exportado é
      // um retrato do ano lectivo activo, por isso estes campos são valores directos.
      const currentBlock = blockByClass[String(currentClass || '')];
      if (currentBlock) {
        const group = String(currentGroup || current.turma || '--');
        const directorsForCurrent = window.S && window.S.directores;
        const directorForCurrent = Array.isArray(directorsForCurrent)
          ? directorsForCurrent.find(item => String(item.classe) === String(currentClass) && String(item.turma) === group)
          : (directorsForCurrent && (directorsForCurrent[String(currentClass) + group] || directorsForCurrent[String(currentClass) + ':' + group])) || {};
        const period = String(current.periodo || directorForCurrent.periodo || '--');
        const currentHeaderRow = 18 + offset;
        const currentDataRow = 21 + offset;
        const setCurrent = (ref, value, kind) => {
          if (writer.set(ref, value, kind, true) === false) {
            throw new Error('Não foi possível preencher a matrícula actual em ' + termName + '!' + ref + '.');
          }
        };
        setCurrent(currentBlock.startCol + currentHeaderRow, currentBlock.title, 'text');
        setCurrent(currentBlock.groupCol + currentHeaderRow, 'Turma: ' + group, 'text');
        setCurrent(currentBlock.orderCol + currentHeaderRow, 'Nº ' + (i + 1), 'text');
        setCurrent(currentBlock.periodCol + (19 + offset), 'Período: ' + period, 'text');
        setCurrent(currentBlock.yearCol + (19 + offset), 'Ano Lectivo ' + String(currentYear || ''), 'text');

        for (let d = 0; d < disciplines.length; d++) {
          const discipline = disciplines[d];
          let note = window.getN_map(notesMap, current.id, discipline, currentYear);
          if (d === 1) {
            const ownLanguage = languageDisc(languageKind(current) || (languageKind({ lingua: disciplines[1] }) || ''));
            const ownNotes = window.getN_map(notesMap, current.id, ownLanguage, currentYear);
            if (noteHasValues(ownNotes)) note = ownNotes;
            else note = window.getN_map(notesMap, current.id, disciplines[1], currentYear);
          }
          const mt1 = note.mt1 !== null && note.mt1 !== undefined && note.mt1 !== ''
            ? note.mt1 : (typeof window.calcMT === 'function' ? window.calcMT(note.mac1, note.npt1) : null);
          const mt2 = note.mt2 !== null && note.mt2 !== undefined && note.mt2 !== ''
            ? note.mt2 : (typeof window.calcMT === 'function' ? window.calcMT(note.mac2, note.npt2) : null);
          const mt3 = note.mt3 !== null && note.mt3 !== undefined && note.mt3 !== ''
            ? note.mt3 : (typeof window.calcMT === 'function' ? window.calcMT(note.mac3, note.npt3) : null);
          const skipEjaPhysicalEducation = String(currentClass).startsWith('EJA') && d === 8;
          const mfd = typeof window.calcMFD === 'function' && !skipEjaPhysicalEducation
            ? window.calcMFD(mt1, mt2, mt3)
            : null;
          const values = skipEjaPhysicalEducation ? [null, null, null, null] : [mt1, mt2, mt3, mfd];
          for (let colIndex = 0; colIndex < currentBlock.dataCols.length; colIndex++) {
            const value = validMark(values[colIndex], current.nome + ' · ' + discipline + ' · Termo actual');
            setCurrent(currentBlock.dataCols[colIndex] + (currentDataRow + d), value, 'number');
            if (value !== null) counts.currentGrades = (counts.currentGrades || 0) + 1;
          }
        }
        counts.currentEnrollments = (counts.currentEnrollments || 0) + 1;
      }
      if ((i + 1) % 10 === 0 || i === students.length - 1) {
        reportProgress('histórico XLSM: alunos processados',
          (i + 1) + '/' + students.length + ' | ' + counts.enrollments + ' matrículas | ' +
          counts.grades + ' notas | ' + (Date.now() - historyStarted) + 'ms');
      }
    }
    return counts;
  }

  function getMetadataDefaults(students, classCode, group) {
    const directors = window.S && window.S.directores;
    const dt = Array.isArray(directors)
      ? directors.find(x => x.classe === classCode && x.turma === group) || {}
      : (directors && (directors[classCode + group] || directors[classCode + ':' + group])) || {};
    const shiftCounts = new Map();
    students.forEach(a => {
      const value=String(a.periodo||'').trim();
      if(value)shiftCounts.set(value,(shiftCounts.get(value)||0)+1);
    });
    const frequentShift = [...shiftCounts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] || '';
    return {
      director: String(dt.nome || ''),
      room: String(dt.sala || dt.salaNumero || dt.numeroSala || ''),
      shift: String(dt.periodo || frequentShift || '')
    };
  }
  function setMeta(pkg, map, classCode, group, students, disciplines, classLanguageKind, overrides) {
    const doc = pkg.docs[map.sheets.metadata];
    const meta = map.metadata;
    const classLabel = typeof window.cls === 'function' ? window.cls(classCode) : classCode;
    // Os modelos de 7.ª, 8.ª e 9.ª guardam apenas o ordinal em Início!F7:
    // as fórmulas do próprio modelo acrescentam « Classe» nos Termos.
    // Escrever «9ª Classe» aqui duplicava o sufixo no cabeçalho exportado.
    const classText = ['7','8','9'].includes(String(classCode))
      ? String(classLabel).replace(/\s+Classe$/i, '').trim()
      : classLabel;
    const addr = value => String(value || '').split('!').pop();
    const values = { ...getMetadataDefaults(students, classCode, group), ...(overrides || {}) };
    setCellValue(doc, addr(meta.schoolYear), window.S && window.S.ano || '', 'text');
    setCellValue(doc, addr(meta.class), classText, 'text');
    setCellValue(doc, addr(meta.group), group, 'text');
    setCellValue(doc, addr(meta.room), values.room || '', 'text');
    setCellValue(doc, addr(meta.shift), values.shift ? String(values.shift).toUpperCase() : '', 'text');
    if (meta.director) setCellValue(doc, addr(meta.director), values.director || '', 'text');
    disciplines.forEach((d, i) => {
      const subjectCell = 'C' + (11 + i);
      const label = i === 1 && ['7','8','9'].includes(classCode)
        ? languageDisc(classLanguageKind).toUpperCase() : d.toUpperCase();
      setCellValue(doc, subjectCell, label, 'text');
    });
  }
  function sanitizeFilePart(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Turma';
  }
  function clearFormulaCachedValues(pkg) {
    const stats = { formulaCells: 0, cachedValuesRemoved: 0, typeAttributesRemoved: 0, sheetsChanged: 0 };
    const entries = Object.entries(pkg.sheetXmlTexts);
    // Limpar o XML original de todas as folhas sem serializar DOM. As folhas
    // alteradas serão serializadas uma única vez mais abaixo e limpas nessa
    // mesma passagem, evitando percorrer/serializar DOMs enormes duas vezes.
    for (let index = 0; index < entries.length; index++) {
      const [name, xmlText] = entries[index];
      const cleaned = clearFormulaCachedValuesInXml(xmlText);
      stats.formulaCells += cleaned.stats.formulaCells;
      stats.cachedValuesRemoved += cleaned.stats.cachedValuesRemoved;
      stats.typeAttributesRemoved += cleaned.stats.typeAttributesRemoved;
      if (cleaned.xmlText !== xmlText) {
        pkg.sheetXmlTexts[name] = cleaned.xmlText;
        pkg.rawDirtySheets.add(name);
        if (cleaned.stats.cachedValuesRemoved || cleaned.stats.typeAttributesRemoved) stats.sheetsChanged++;
      }
      reportProgress('limpeza de caches por folha', (index + 1) + '/' + entries.length + ' · ' + name);
    }
    return stats;
  }
  function applyCalculationSettings(pkg) {
    // A cadeia de cálculo fica obsoleta depois de inserir linhas e traduzir fórmulas.
    // Removê-la permite ao Excel reconstruí-la a partir das fórmulas originais.
    pkg.zip.remove('xl/calcChain.xml');
    for (const rel of Array.from(pkg.packageRelsDoc.getElementsByTagNameNS(PKG_REL_NS, 'Relationship'))) {
      if ((rel.getAttribute('Type') || '').endsWith('/calcChain')) rel.parentNode.removeChild(rel);
    }
    for (const override of Array.from(pkg.contentTypesDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/package/2006/content-types', 'Override'))) {
      if (override.getAttribute('PartName') === '/xl/calcChain.xml') override.parentNode.removeChild(override);
    }
    const calcPr = firstByName(pkg.workbookDoc, 'calcPr');
    const node = calcPr || pkg.workbookDoc.createElementNS(MAIN_NS, 'calcPr');
    node.setAttribute('calcMode', 'auto');
    node.setAttribute('fullCalcOnLoad', '1');
    node.setAttribute('forceFullCalc', '1');
    if (!calcPr) {
      const wb = firstByName(pkg.workbookDoc, 'workbook');
      wb.appendChild(node);
    }
  }
  function expandForRoster(pkg, map, rosterCount) {
    const listCapacity = map.students.lastPreparedRow - map.students.firstRow + 1;
    if (rosterCount > listCapacity) {
      expandSheet(pkg, map.sheets.students, map.students.firstRow, listCapacity, rosterCount);
    }
    // Actualizar contagens e intervalos estatísticos para o número real de alunos,
    // inclusive nos modelos de 7.ª/8.ª que têm fórmulas com limite original de 60.
    extendListRanges(pkg, map, map.students.firstRow + rosterCount - 1);

    // A ficha Dados dos Alunos também tem uma capacidade própria no modelo.
    // Expandir antes da escrita para que todos os campos administrativos e
    // as fórmulas de data de nascimento tenham uma linha correspondente.
    const studentDataConfig = map.studentData;
    const studentDataSheet = map.sheets.studentData;
    if (!studentDataConfig || !studentDataSheet || !pkg.docs[studentDataSheet]) {
      throw new Error('O mapa ou a folha Dados dos Alunos não está configurado para ' + map.id + '.');
    }
    const studentDataFirst = Number(studentDataConfig.firstRow || 5);
    const studentDataLast = Number(studentDataConfig.lastRow || (studentDataFirst + 59));
    const studentDataCapacity = studentDataLast - studentDataFirst + 1;
    const studentDataExtra = expandSheet(
      pkg, studentDataSheet, studentDataFirst, studentDataCapacity, rosterCount
    );

    const miniExtra = expandMiniPauta(pkg, map, rosterCount);

    // Expandir primeiro as folhas trimestrais. As fórmulas que forem copiadas
    // depois para novas linhas da Pauta Final passam a apontar para as linhas
    // recém-criadas de MT1/MT2/MT3, e não para o rodapé deslocado.
    const summary = map.quarterSummarySheets;
    let summaryExtra = 0;
    if (summary && Array.isArray(summary.names)) {
      for (const name of summary.names) {
        const doc = pkg.docs[name];
        const cap = rowFormulaCapacity(doc, 'A', summary.firstStudentRow, 300);
        if (cap) summaryExtra = Math.max(summaryExtra, expandSheet(pkg, name, summary.firstStudentRow, cap, rosterCount));
      }
    }

    // A Pauta Final é expandida por último, depois das folhas auxiliares.
    const finalDoc = pkg.docs[map.sheets.finalGrade];
    const finalCap = rowFormulaCapacity(finalDoc, 'A', map.finalGrade.firstStudentRow, 300);
    if (!finalCap) throw new Error('Não foi possível determinar a capacidade de alunos da Pauta Final através das fórmulas originais.');
    const finalExtra = expandSheet(pkg, map.sheets.finalGrade, map.finalGrade.firstStudentRow, finalCap, rosterCount);
    return {
      listCapacity,
      studentDataCapacity: studentDataCapacity + studentDataExtra,
      studentDataExtra,
      miniExtra,
      finalExtra,
      summaryExtra
    };
  }
  async function verifyAndGenerate(pkg, filename) {
    const formulaCacheStats = clearFormulaCachedValues(pkg);
    reportProgress('caches de fórmulas removidas', JSON.stringify(formulaCacheStats));
    applyCalculationSettings(pkg);
    let changedSheets;
    if (Array.isArray(pkg.sheetObservers)) {
      for (const entry of pkg.sheetObservers) {
        if (entry.observer.takeRecords().length) pkg.dirtySheets.add(entry.name);
        entry.observer.disconnect();
      }
      changedSheets = pkg.dirtySheets;
    } else {
      // Compatibilidade com ambientes sem MutationObserver: manter a serialização integral.
      changedSheets = new Set(Object.keys(pkg.docs));
    }
    for (const name of changedSheets) {
      const path = pkg.paths[name];
      if (!path || !pkg.docs[name]) continue;
      const serialized = serialize(pkg.docs[name]);
      const cleaned = clearFormulaCachedValuesInXml(serialized);
      pkg.zip.file(path, cleaned.xmlText);
      formulaCacheStats.formulaCells += cleaned.stats.formulaCells;
      formulaCacheStats.cachedValuesRemoved += cleaned.stats.cachedValuesRemoved;
      formulaCacheStats.typeAttributesRemoved += cleaned.stats.typeAttributesRemoved;
      if (cleaned.stats.cachedValuesRemoved || cleaned.stats.typeAttributesRemoved) {
        formulaCacheStats.sheetsChanged++;
      }
    }
    for (const name of pkg.rawDirtySheets) {
      const path = pkg.paths[name];
      // A folha alterada já foi serializada a partir do DOM acima; não
      // substituir essa versão pela cópia XML anterior ao preenchimento.
      if (path && !changedSheets.has(name)) pkg.zip.file(path, pkg.sheetXmlTexts[name]);
    }
    reportProgress('folhas XLSM serializadas', (changedSheets.size + pkg.rawDirtySheets.size) + '/' + pkg.totalSheetCount + ' | DOM ' + pkg.parsedSheetCount + '/' + pkg.totalSheetCount);
    pkg.zip.file('xl/workbook.xml', serialize(pkg.workbookDoc));
    pkg.zip.file('xl/_rels/workbook.xml.rels', serialize(pkg.packageRelsDoc));
    pkg.zip.file('[Content_Types].xml', serialize(pkg.contentTypesDoc));
    // XLSM é um ZIP de componentes que já incluem conteúdos comprimidos
    // (imagens, VBA e outros binários). STORE evita recomprimir esses dados e
    // elimina o principal custo de CPU sem alterar a compatibilidade XLSM.
    reportProgress('a construir pacote ZIP sem recompressão', '');
    const output = await pkg.zip.generateAsync({
      type: 'uint8array',
      compression: 'STORE',
      streamFiles: false
    });
    reportProgress('pacote ZIP construído', output.byteLength + ' bytes');
    // Reabrir o pacote gerado com verificação CRC e comparar o binário VBA.
    reportProgress('a verificar integridade ZIP (CRC)', '');
    const checkZip = await JSZip.loadAsync(output, { checkCRC32: true });
    reportProgress('integridade ZIP confirmada', '');

    const vbaAfterFile = checkZip.file('xl/vbaProject.bin');
    if (!vbaAfterFile) throw new Error('Validação falhou: xl/vbaProject.bin desapareceu durante a geração.');
    const vbaAfter = await vbaAfterFile.async('uint8array');
    if (vbaAfter.length !== pkg.vbaBefore.length) throw new Error('Validação falhou: o tamanho do projecto VBA foi alterado.');
    for (let i = 0; i < vbaAfter.length; i++) {
      if (vbaAfter[i] !== pkg.vbaBefore[i]) throw new Error('Validação falhou: o conteúdo do projecto VBA foi alterado.');
    }
    const blob = new Blob([output], {
      type: 'application/vnd.ms-excel.sheet.macroEnabled.12'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return { bytes: blob.size, vbaBytes: vbaAfter.length };
  }
  async function generateSelectedPauta() {
    if (busy) return;
    busy = true;
    const button = document.getElementById('btn-gerar-pauta-xlsm');
    const oldText = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '⏳ A gerar XLSM…'; }
    try {
      const classCode = document.getElementById('pg-cls')?.value || '';
      const group = document.getElementById('pg-trm')?.value || '';
      if (!classCode || !group) throw new Error('Seleccione primeiro a classe e a turma na Pauta Geral.');
      const cfg = MAPS[classCode];
      if (!cfg) throw new Error('Não existe modelo XLSM associado à classe ' + classCode + '.');
      if (!window.S || !window.S.ano) throw new Error('O ano lectivo activo não está definido.');
      if (typeof window.ensureDB === 'function') await window.ensureDB();
      const [allStudents, allNotes] = await Promise.all([window.getAllAlunosAno(), window.getAllNotasAno()]);
      const students = allStudents.filter(a => a.classe === classCode && a.turma === group)
        .sort((a,b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-AO'));
      if (!students.length) throw new Error('Não existem alunos activos nesta classe/turma no ano lectivo ' + window.S.ano + '.');
      const languageChoice = chooseClassLanguage(students);
      let classLanguageKind = languageChoice.kind;
      let disciplines = classDisciplines(students, classCode, classLanguageKind);
      if (!Array.isArray(disciplines) || disciplines.length !== 12) {
        throw new Error('A turma tem ' + (disciplines ? disciplines.length : 0) + ' disciplinas; o modelo XLSM exige exactamente 12 posições. Corrija a configuração de disciplinas antes de gerar.');
      }
      const mapResponse = await fetch(MAP_DIR + cfg.file, { cache: 'no-store' });
      if (!mapResponse.ok) throw new Error('Não foi possível carregar o mapa de integração ' + cfg.file + '.');
      const map = await mapResponse.json();
      if (!map.subjectSlots || map.subjectSlots.length !== 12 || !map.miniGrades || !map.finalGrade) {
        throw new Error('O mapa de integração está incompleto ou não contém os 12 slots de disciplina.');
      }
      const templateUrl = ROOT + cfg.template.split('/').map(encodeURIComponent).join('/');
      reportProgress('a carregar modelo', cfg.template);
      const pkg = await loadWorkbookPackage(templateUrl, map);
      reportProgress('modelo carregado', pkg.parsedSheetCount + '/' + pkg.totalSheetCount + ' folhas analisadas em DOM');
      for (const sheetName of Object.values(map.sheets)) {
        if (sheetName && !pkg.docs[sheetName]) throw new Error('O modelo "' + cfg.template + '" não contém a folha obrigatória "' + sheetName + '".');
      }
      reportProgress('a preparar confirmação dos dados');
      const users = await loadConfiguredTeachers();
      const notesMap = window._buildNotasMap(allNotes);
      const configuration = await confirmPautaConfiguration(languageChoice, {
        classCode, group, year: window.S.ano,
        classLabel: typeof window.cls === 'function' ? window.cls(classCode) : classCode,
        students, users, notesMap, metadata: getMetadataDefaults(students, classCode, group),
        disciplines, getDisciplines: kind => classDisciplines(students, classCode, kind)
      });
      if (!configuration) {
        toast('Geração da Pauta XLSM cancelada. Nenhum ficheiro foi produzido.', 'info');
        return;
      }
      classLanguageKind = configuration.languageKind;
      disciplines = classDisciplines(students, classCode, classLanguageKind);
      const classLanguage = languageLabel(classLanguageKind);
      const otherLanguageCount = students.filter(a => languageKind(a) && languageKind(a) !== classLanguageKind).length;
      reportProgress('a resolver professores');
      const teachers = await resolveTeachers(pkg, map, classCode, group, disciplines, users, configuration.teachers);
      reportProgress('professores resolvidos');
      setMeta(pkg, map, classCode, group, students, disciplines, classLanguageKind, configuration.metadata);
      reportProgress('metadados escritos');
      const growth = expandForRoster(pkg, map, students.length);
      reportProgress('estrutura expandida', JSON.stringify(growth));
      const termReferenceStats = repairBrokenTermReferences(pkg);
      reportProgress('referências inválidas dos Termos reparadas', JSON.stringify(termReferenceStats));
      writeList(pkg, map, students, classLanguage);
      reportProgress('lista de alunos escrita');
      const studentDataStats = writeStudentData(pkg, map, students);
      if (studentDataStats.written !== students.length || studentDataStats.omitted !== 0) {
        throw new Error('A folha Dados dos Alunos não acomodou todos os registos (' +
          studentDataStats.written + '/' + students.length + '). A geração foi cancelada para evitar uma pauta incompleta.');
      }
      reportProgress('Dados dos Alunos escritos', JSON.stringify(studentDataStats));
      const termIdentityStats = writeTermStudentIdentity(pkg, map, students, disciplines);
      const termPrintArea = setTermPrintArea(pkg, students.length);
      reportProgress('identificação dos alunos escrita nos termos', JSON.stringify(termIdentityStats));
      reportProgress('área de impressão dos Termos ajustada', JSON.stringify(termPrintArea));
      writeMiniGrades(pkg, map, students, disciplines, notesMap, window.S.ano, growth.miniExtra, classLanguageKind);
      reportProgress('mini-pautas escritas');
      const termHistory = await resolveTermHistory(students, classCode);
      reportProgress('histórico anterior carregado');
      const historyStats = writeTermHistory(pkg, students, disciplines, termHistory, notesMap, window.S.ano, classCode, group);
      reportProgress('histórico preenchido', JSON.stringify(historyStats));
      const filename = 'Pauta_Geral_' + sanitizeFilePart(classCode) + '_Turma_' +
        sanitizeFilePart(group) + '_' + sanitizeFilePart(window.S.ano) + '.xlsm';
      reportProgress('a serializar e validar VBA');
      const result = await verifyAndGenerate(pkg, filename);
      reportProgress('XLSM gerado', result.bytes + ' bytes');
      if (typeof window.logAction === 'function') {
        window.logAction('exportacao', 'pautageral', 'Gerou pauta XLSM: ' + filename, {
          classe: classCode, turma: group, anoLectivo: window.S.ano,
          alunos: students.length, professores: teachers.filter(x => !!x.teacher).length, alunosOutraLingua: otherLanguageCount, dadosAlunosEscritos: studentDataStats.written, dadosAlunosOmitidos: studentDataStats.omitted, identificacaoTermos: termIdentityStats.students, encarregadosTermos: termIdentityStats.guardians, contactosTermos: termIdentityStats.contacts, historicoAlunos: historyStats.students, historicoRegistos: historyStats.grades, vbaBytes: result.vbaBytes
        });
      }
      toast('Pauta XLSM gerada. ' + students.length + ' alunos; Dados dos Alunos: ' + studentDataStats.written + '/' + students.length + (studentDataStats.omitted ? ' (ATENÇÃO: ' + studentDataStats.omitted + ' sem espaço na folha Dados dos Alunos)' : '') + '; Identificação nos Termos: ' + termIdentityStats.students + '/' + students.length + '; encarregados: ' + termIdentityStats.guardians + '; contactos: ' + termIdentityStats.contacts + '; projecto VBA preservado (' + result.vbaBytes.toLocaleString('pt-PT') + ' bytes). ' + otherLanguageCount + ' aluno(s) com outra língua foram integrados na língua da turma.', studentDataStats.omitted ? 'warning' : 'success');
    } catch (err) {
      console.error('[Pauta XLSM] Falha na geração:', err);
      toast(err && err.message ? err.message : 'Erro inesperado ao gerar a pauta XLSM.', 'error');
    } finally {
      busy = false;
      if (button) { button.disabled = false; button.textContent = oldText || '📥 Gerar Pauta XLSM'; }
    }
  }
  function reportProgress(stage, extra) {
    try { if (typeof window.__SGE_PautaProgress === 'function') window.__SGE_PautaProgress(stage, extra || ''); } catch (_) {}
  }
  function init() {
    const button = document.getElementById('btn-gerar-pauta-xlsm');
    if (!button || button.dataset.sgeBound === '1') return;
    button.dataset.sgeBound = '1';
    button.addEventListener('click', generateSelectedPauta);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  window.SGEPautaXLSM = { gerar: generateSelectedPauta };
})();
              ? column + absoluteRow + row
              : match);
        const guardedFormula = 'IF(OR(C'+row+'="",D'+row+'="",E'+row+'=""),"",'+translatedFormula+')';
        setCellFormula(doc,formulaColumn+row,guardedFormula);
      }
    }
    // Não declarar a ficha completa se faltar numeração, nome ligado à Lista
    // ou fórmula de data em qualquer aluno efectivo.
    for (let i=0; i<students.length; i++) {
      const row = first + i;
      const ordinalCell = getCell(doc, ordinalColumn + row);
      const nameCell = getCell(doc, nameColumn + row);
      if (nodeText(ordinalCell) !== 'Nº ' + (i + 1)) {
        throw new Error('Numeração incompleta em Dados dos Alunos!' + ordinalColumn + row + '.');
      }
      if (!cellFormula(nameCell)) {
        throw new Error('Identificação do aluno sem fórmula em Dados dos Alunos!' + nameColumn + row + '.');
      }
      if (formulaColumn && !cellFormula(getCell(doc, formulaColumn + row))) {
        throw new Error('Data de nascimento sem fórmula em Dados dos Alunos!' + formulaColumn + row + '.');
      }
    }
    return {written,omitted:Math.max(0,students.length-capacity),capacity};
  }
  function repairBrokenTermReferences(pkg) {
    const started = Date.now();
    const termName = Object.keys(pkg.docs).find(name =>
      norm(name).replace(/[^a-z0-9]/g, '') === 'termosdefrequencia');
    if (!termName) throw new Error('Não foi possível reparar referências: folha dos Termos ausente.');
    const doc = pkg.docs[termName];
    const data = firstByName(doc, 'sheetData');
    if (!data) throw new Error('Não foi possível reparar referências: folha dos Termos sem sheetData.');
    let found = 0;
    let repaired = 0;
    let clearedOrphaned = 0;

    // Indexar uma única vez. getCell/findRow percorrem milhares de linhas;
    // chamá-los repetidamente para cada #REF! tornava a reparação quadrática
    // e bloqueava a geração do modelo da 9.ª Classe.
    const cellByRef = new Map();
    for (const row of getRows(data)) {
      for (const cell of Array.from(row.children)) {
        if (cell.localName === 'c') cellByRef.set(cell.getAttribute('r'), cell);
      }
    }
    const mergeByStart = new Map();
    for (const node of Array.from(firstByName(doc, 'mergeCells')?.children || [])) {
      if (node.localName !== 'mergeCell') continue;
      const value = node.getAttribute('ref');
      if (value) mergeByStart.set(value.split(':')[0], value);
    }

    for (const row of getRows(data)) {
      const rowNum = Number(row.getAttribute('r'));
      for (const cell of Array.from(row.children).filter(node => node.localName === 'c')) {
        const formulaNode = firstByName(cell, 'f');
        const formula = formulaNode && formulaNode.textContent || '';
        if (!formula.includes('#REF!') || !/Pauta Final/i.test(formula)) continue;
        found++;
        const ref = cell.getAttribute('r');
        const parsed = splitCellRef(ref);
        if (!parsed) throw new Error('Referência de célula inválida durante a reparação: ' + ref);
        let anchorRow = rowNum - 48;
        let replacement = '';
        while (anchorRow >= 1) {
          const anchorCell = cellByRef.get(parsed.col + anchorRow);
          const anchorFormulaNode = anchorCell && firstByName(anchorCell, 'f');
          const anchorFormula = anchorFormulaNode && anchorFormulaNode.textContent || '';
          if (anchorFormula && !anchorFormula.includes('#REF!') && /Pauta Final/i.test(anchorFormula)) {
            const blockDelta = (rowNum - anchorRow) / 48;
            if (!Number.isInteger(blockDelta) || blockDelta < 1) {
              throw new Error('Deslocamento inválido ao reparar ' + ref + '.');
            }
            replacement = anchorFormula.replace(/(('Pauta Final'|Pauta Final)!\$?[A-Z]{1,3}\$?)(\d+)/gi,
              (match, prefix, sheet, sourceRow) => prefix + String(Number(sourceRow) + blockDelta));
            break;
          }
          anchorRow -= 48;
        }
        if (replacement && !replacement.includes('#REF!') && replacement !== formula) {
          formulaNode.textContent = replacement;
          repaired++;
          continue;
        }

        // Só remover uma referência órfã quando a âncora e os oito blocos
        // anteriores provam que aquela célula mesclada deve permanecer vazia.
        const exactBrokenReference = /^\s*'?Pauta Final'?!#REF!\s*$/i.test(formula);
        const mergeRef = mergeByStart.get(ref);
        const mergeMatch = mergeRef && /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/.exec(mergeRef);
        let isConfirmedOrphan = exactBrokenReference && !!mergeMatch;
        if (isConfirmedOrphan) {
          const [, startCol, startRowText, endCol, endRowText] = mergeMatch;
          isConfirmedOrphan = startCol === parsed.col && Number(startRowText) === rowNum &&
            Number(endRowText) === rowNum && colNumber(endCol) >= colNumber(startCol);
          for (let offset = 1; isConfirmedOrphan && offset <= 8; offset++) {
            const peerRow = rowNum - (48 * offset);
            const peerRef = parsed.col + peerRow;
            const peerMerge = mergeByStart.get(peerRef);
            const peerCell = cellByRef.get(peerRef);
            const peerFormula = peerCell && firstByName(peerCell, 'f');
            const expectedPeerMerge = startCol + peerRow + ':' + endCol + peerRow;
            if (peerMerge !== expectedPeerMerge || peerFormula) isConfirmedOrphan = false;
          }
        }
        if (isConfirmedOrphan) {
          cell.removeChild(formulaNode);
          clearedOrphaned++;
          continue;
        }
        throw new Error('Não foi possível reconstruir com segurança a fórmula de ' + ref + '.');
      }
    }
    if (repaired + clearedOrphaned !== found) {
      throw new Error('Reparação incompleta das referências dos Termos: ' +
        (repaired + clearedOrphaned) + '/' + found + '.');
    }
    return { found, repaired, clearedOrphaned, elapsedMs: Date.now() - started };
  }
  function writeTermStudentIdentity(pkg, map, students, disciplines) {
    const termName = Object.keys(pkg.docs).find(name =>
      norm(name).replace(/[^a-z0-9]/g, '') === 'termosdefrequencia');
    if (!termName) throw new Error('O modelo XLSM não contém a folha «Termos de Frequência».');
    const doc = pkg.docs[termName];
    const writer = createSheetCellWriter(doc);
    const layout = map.studentData && map.studentData.layout;
    const isSplitDate = layout === 'split-date-parts';
    const isLegacyTransition = ['7a-transicao', '8a-transicao'].includes(map.id);
    const write = (ref, value, kind = 'text') => {
      if (writer.set(ref, value, kind, true) === false) {
        throw new Error('Não foi possível preencher a identificação do aluno em ' + termName + '!' + ref + '.');
      }
    };
    const stats = { students: 0, guardians: 0, contacts: 0, birthDates: 0 };
    // O exemplar contém as designações curriculares na coluna «Disciplina».
    // Os cinco modelos-base do Git têm essas células vazias; repô-las em cada
    // bloco de 48 linhas sem alterar as posições nem as fórmulas das notas.
    // EJA mantém 11 disciplinas: a posição de Educação Física fica vazia.
    const isEja = String(map.id || '').startsWith('eja');
    const termSubjectLabels = [
      'L. Portuguesa',
      'L. Estrangeira',
      'Matemática',
      'Biologia',
      'Física',
      'Química',
      'Geografia',
      'História',
      isEja ? '' : 'Ed. Física',
      'E. M. Cívica',
      'Ed. Visual e Plástica',
      'Ed. Laboral'
    ];
    if (!Array.isArray(disciplines) || disciplines.length !== 12) {
      throw new Error('Não foi possível identificar as 12 posições curriculares para os Termos de Frequência.');
    }
    // Os modelos XLSM têm as células e a formatação do termo, mas alguns
    // guardam os dizeres institucionais como strings vazias. Repor aqui o
    // texto fixo do exemplar em cada bloco de 48 linhas, sem alterar estilos,
    // mesclagens, imagens ou os campos variáveis do aluno.
    const fixedHeader = {
      E5:'REPÚBLICA DE ANGOLA',
      E6:'GOVERNO PROVINCIAL DE BENGUELA',
      E7:'GABINETE PROVINCIAL DA EDUCAÇÃO',
      E8:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
      E9:'COLÉGIO Nº 0016 BLA RAÚL DAVID - CATUMBELA',
      E11:'TERMO DE FREQUÊNCIA E EXAME DO I CICLO DO ENSINO SECUNDÁRIO',
      W12:'Processo Nº',
      E13:'Nome do aluno:',
      O13:'natural',
      T13:'município',
      Y13:'província',
      E14:'Nascido   aos',
      J14:'filho de',
      T14:'e de',
      E15:'Portador do BI/Passaporte/Cédula Nº',
      N15:'Emitido em',
      S15:'aos',
      E18:'Disciplina',
      F18: String(map.id || '').startsWith('eja') ? '1º Ano' : '7ª Classe',
      I18:'Turma ___',
      K18:'Nº ___',
      M18:'Rúbrica do(a) Director(a)',
      N18: String(map.id || '').startsWith('eja') ? '2º Ano' : '8ª Classe',
      Q18:'Turma ___',
      S18:'Nº ___',
      U18:'Rúbrica do(a) Director(a)',

      AC18:'Rúbrica do(a) Director(a)',
      F19:'Período: _________',
      I19:'Ano Lectivo ______________',
      N19:'Período: _________',
      Q19:'Ano Lectivo ______________',
      F20:'MT1',G20:'MT2',H20:'MT3',I20:'MFD',J20:'NE',K20:'MFED',L20:'NER/NEO',
      N20:'MT1',O20:'MT2',P20:'MT3',Q20:'MFD',R20:'NE',S20:'MFED',T20:'NER/NEO',
      V20:'MT1',W20:'MT2',X20:'MT3',Y20:'MFD',Z20:'NE',AA20:'MFED',AB20:'NER/NEO',
      E33: isEja ? '' : 'Empreendedorismo',
      E34:'Resultado Final',
      E35:'O DIRECTOR DE TURMA',
      E36:'Data',
      F36:' ________ de ________ de_________',
      N36:' ________ de ________ de_________',
      V36:' ________ de ________ de_________',
      E38:'INFORMAÇÕES IMPORTANTES',
      E39:'Disciplina com maior aproveitamento',
      H39:'______________________________________________________________________________________________________________________________________________________',
      E40:'Tendências reveladas',
      F40:'___________________________________________________________________________________________________________________________________________________________________',
      E41:'Aproveitamento final do I Ciclo',
      G41:'_____________________________________________________________________________________________________________________________________________________________',
      E42:'Data de conclusão do I Ciclo',
      G42:'________________________________ / ______________________________________________________ / _______________________________________',
      E44:'O CONSELHO DE NOTAS',
      K44:'O SUBDIRECTOR PEDAGÓGICO',
      V44:'O DIRECTOR',
      E45:'__________________________________',
      E46:'__________________________________',
      K46:'_______________________________________________',
      V46:'____________________________________________',
      E47:'__________________________________',
      K47:'Lic. Raúl Sapalo José',
      V47:'Dr. Fernando César',
      L48:'_________/_________________/__________',
      W48:'_________/_________________/__________'
    };
    for (let i = 0; i < students.length; i++) {
      const student = students[i] || {};
      const offset = i * 48;
      // O número de ordem é escrito no bloco da matrícula actual ou do histórico;
      // nunca deve ficar fixo na coluna AA (bloco da 9.ª Classe).
      for (let subjectIndex = 0; subjectIndex < termSubjectLabels.length; subjectIndex++) {
        write('E' + (21 + subjectIndex + offset), termSubjectLabels[subjectIndex]);
      }
      for (const [ref, value] of Object.entries(fixedHeader)) {
        if (writer.set(ref.replace(/(\d+)$/, (_, row) => String(Number(row) + offset)), value, 'text', true) === false) {
          throw new Error('Não foi possível repor o cabeçalho fixo do Termo de Frequência em ' + termName + '!' + ref + '.');
        }
      }
      const name = String(student.nome || '').trim();
      const naturalidade = String(student.nat || '').trim();
      const municipio = String(student.mun || '').trim();
      const provincia = String(student.prov || '').trim();
      const father = String(student.pai || '').trim();
      const mother = String(student.mae || '').trim();
      const guardian = String(student.enc || '').trim();
      const guardianContact = String(student.tel || '').trim();

      const setRich = (ref, runs) => {
        if (writer.setRichText(ref, runs, true) === false) {
          throw new Error('Não foi possível preencher a identificação do aluno em ' + termName + '!' + ref + '.');
        }
      };
      const underlineField = (value, width) => {
        const text = String(value || '').trim();
        return [
          { text, bold: true, color: 'FF000000' },
          { text: '_'.repeat(Math.max(0, width - text.length)), bold: false, color: 'FF000000' }
        ];
      };

      // Os rótulos e preposições pertencem ao modelo; apenas os dados são
      // variáveis. O número do processo ocupa a célula mesclada Y:AB.
      const blackBold = value => [{ text: String(value || ''), bold: true, color: 'FF000000' }];
      write('Y' + (12 + offset), student.processo || '');
      setRich('F' + (13 + offset), blackBold(name));
      // Os três valores têm posições próprias no cabeçalho do termo.
      // Os campos variáveis seguem o exemplar: negrito preto; os rótulos e
      // preposições fixas permanecem com o estilo original do modelo.
      setRich('Q' + (13 + offset), blackBold(naturalidade));
      setRich('V' + (13 + offset), blackBold(municipio));
      setRich('AA' + (13 + offset), blackBold(provincia));

      const birth = isEstimatedBirthDate(student) ? null : parseCalendarDate(student.dnasc);
      const birthCell = 'F' + (14 + offset);
      if (isSplitDate) {
        write('G' + (14 + offset), '');
        write('H' + (14 + offset), '');
      }
      // Não criar nem alterar mesclagens: cada modelo mantém exactamente
      // a estrutura que já traz na origem, inclusive nos blocos adicionais.
      setRich(birthCell, blackBold(birth ? formatPortugueseDate(student.dnasc) : ''));
      // A coluna I é o espaçador entre a data de nascimento e «filho de».
      // Alguns modelos antigos contêm um zero residual nesta posição; limpá-lo
      // em todos os termos evita que apareça como dado do aluno no PDF.
      write('I' + (14 + offset), '');
      if (birth) stats.birthDates++;

      setRich('L' + (14 + offset), blackBold(father));
      setRich('V' + (14 + offset), blackBold(mother));
      setRich('I' + (15 + offset), blackBold(student.bi || ''));
      setRich('P' + (15 + offset), blackBold(student.biLoc || ''));
      setRich('T' + (15 + offset), blackBold(formatPortugueseDate(student.biDat)));

      // Preservar a mesclagem original E:AC do exemplar. Os rótulos fixos
      // e os dados variáveis ficam na mesma célula, com os valores a negrito.
      const guardianRow = 16 + offset;
      const contactsRow = 17 + offset;
      const workplace = String(student.localTrabalho || student.local_trabalho || student.trabalhoEnc || '').trim();
      // Repor exactamente os comprimentos de sublinhado do exemplar:
      // 52 caracteres para o Encarregado e 44 para o Local de trabalho.
      setRich('E' + guardianRow, [
        { text: 'Encarregado de educação', bold: false },
        ...underlineField(guardian, 52),
        { text: 'Local de trabalho', bold: false },
        ...underlineField(workplace, 44)
      ]);

      // Reproduzir os três campos e os dois separadores do exemplar, sem
      // introduzir espaços que não existem no texto original da célula.
      const contactParts = guardianContact.split(/[\\/;,]+/).map(value => value.trim()).filter(Boolean).slice(0, 3);
      setRich('E' + contactsRow, [
        { text: 'Contactos', bold: false },
        ...underlineField(contactParts[0] || '', 27),
        { text: '/', bold: false },
        ...underlineField(contactParts[1] || '', 44),
        { text: '/', bold: false },
        ...underlineField(contactParts[2] || '', 38)
      ]);
      if (guardian) stats.guardians++;
      if (guardianContact) stats.contacts++;
      stats.students++;
    }
    return stats;
  }

  function createSheetCellWriter(doc) {
    const data = firstByName(doc, 'sheetData');
    if (!data) throw new Error('Folha sem sheetData.');
    const rows = new Map();
    const cells = new Map();
    for (const row of Array.from(data.children).filter(node => node.localName === 'row')) {
      const rowNum = Number(row.getAttribute('r'));
      rows.set(rowNum, row);
      for (const cell of Array.from(row.children).filter(node => node.localName === 'c')) {
        cells.set(cell.getAttribute('r'), cell);
      }
    }
    function getOrCreateCell(ref) {
      const p = splitCellRef(ref);
      if (!p) throw new Error('Referência de célula inválida: ' + ref);
      let row = rows.get(p.row);
      if (!row) {
        row = doc.createElementNS(MAIN_NS, 'row');
        row.setAttribute('r', String(p.row));
        const next = Array.from(data.children).find(node => node.localName === 'row' && Number(node.getAttribute('r')) > p.row);
        data.insertBefore(row, next || null);
        rows.set(p.row, row);
      }
      let cell = cells.get(ref);
      if (!cell) {
        cell = doc.createElementNS(MAIN_NS, 'c');
        cell.setAttribute('r', ref);
        const targetCol = colNumber(p.col.replace('$', ''));
        const next = Array.from(row.children).find(node => {
          if (node.localName !== 'c') return false;
          const parsed = splitCellRef(node.getAttribute('r'));
          return parsed && colNumber(parsed.col.replace('$', '')) > targetCol;
        });
        row.insertBefore(cell, next || null);
        cells.set(ref, cell);
      }
      return cell;
    }
    function clear(ref) {
      const cell = cells.get(ref);
      if (!cell || firstByName(cell, 'f')) return;
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is') cell.removeChild(child);
      }
      cell.removeAttribute('t');
    }
    function set(ref, value, kind, replaceFormula = false) {
      const cell = getOrCreateCell(ref);
      if (firstByName(cell, 'f') && !replaceFormula) return false;
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
      }
      cell.removeAttribute('t');
      if (value === null || value === undefined || value === '') return true;
      if (kind === 'number' && Number.isFinite(Number(value))) {
        const v = doc.createElementNS(MAIN_NS, 'v');
        v.textContent = String(Number(value));
        cell.appendChild(v);
      } else {
        cell.setAttribute('t', 'inlineStr');
        const is = doc.createElementNS(MAIN_NS, 'is');
        const t = doc.createElementNS(MAIN_NS, 't');
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        t.textContent = String(value);
        is.appendChild(t);
        cell.appendChild(is);
      }
      return true;
    }
    function setRichText(ref, runs, replaceFormula = false) {
      const cell = getOrCreateCell(ref);
      if (firstByName(cell, 'f') && !replaceFormula) return false;
      for (const child of Array.from(cell.children)) {
        if (child.localName === 'v' || child.localName === 'is' || child.localName === 'f') cell.removeChild(child);
      }
      cell.removeAttribute('t');
      cell.setAttribute('t', 'inlineStr');
      const is = doc.createElementNS(MAIN_NS, 'is');
      for (const run of runs || []) {
        if (run.text === null || run.text === undefined || run.text === '') continue;
        const r = doc.createElementNS(MAIN_NS, 'r');
        const rPr = doc.createElementNS(MAIN_NS, 'rPr');
        const bold = doc.createElementNS(MAIN_NS, 'b');
        if (!run.bold) bold.setAttribute('val', '0');
        rPr.appendChild(bold);
        if (run.color) {
          const color = doc.createElementNS(MAIN_NS, 'color');
          color.setAttribute('rgb', String(run.color));
          rPr.appendChild(color);
        }
        r.appendChild(rPr);
        const t = doc.createElementNS(MAIN_NS, 't');
        t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        t.textContent = String(run.text);
        r.appendChild(t);
        is.appendChild(r);
      }
      cell.appendChild(is);
      return true;
    }
    return { clear, set, setRichText };
  }
  function writeMiniGrades(pkg, map, students, disciplines, notasMap, year, extraPerBlock, classLanguageKind) {
    const doc = pkg.docs[map.sheets.miniGrades];
    const mg = map.miniGrades;
    extraPerBlock = extraPerBlock || 0;
    const starts = mg.subjectBlockRows;
    const capacity = map.students.lastPreparedRow - map.students.firstRow + 1;
    const writer = createSheetCellWriter(doc);
    const inputCols = mg.writeOnlyInputColumns || [];
    for (let d = 0; d < disciplines.length; d++) {
      const start = starts[d] + d * extraPerBlock;
      const disc = disciplines[d];
      for (let j = 0; j < capacity; j++) {
        const row = start + j;
        for (const col of inputCols) writer.clear(col + row);
      }
      for (let i = 0; i < students.length; i++) {
        const a = students[i];
        const row = start + i;
        let n = window.getN_map(notasMap, a.id, disc, year);
        if (d === 1) {
          const ownLanguage = languageDisc(languageKind(a) || classLanguageKind);
          const ownNotes = window.getN_map(notasMap, a.id, ownLanguage, year);
          if (noteHasValues(ownNotes)) n = ownNotes;
          else n = window.getN_map(notasMap, a.id, languageDisc(classLanguageKind), year);
        }
        const writes = [
          [mg.quarter1.mac, n.mac1, 'MAC1'],
          [mg.quarter1.npt, n.npt1, 'NPT1'],
          [mg.quarter2.mac, n.mac2, 'MAC2'],
          [mg.quarter2.npt, n.npt2, 'NPT2'],
          [mg.quarter3.mac, n.mac3, 'MAC3']
        ];
        if (mg.quarter3.npt) writes.push([mg.quarter3.npt, n.npt3, 'NPT3']);
        if (mg.annual.exam) writes.push([mg.annual.exam, n.ne, 'NE']);
        if (mg.annual.recovery) writes.push([mg.annual.recovery, n.rec, 'RECURSO']);
        for (const [col, value, label] of writes) {
          if (!col) continue;
          const v = validMark(value, a.nome + ' · ' + disc + ' · ' + label);
          if (writer.set(col + row, v, 'number') === false) {
            throw new Error('O mapa tenta escrever numa célula calculada: Mini-Pautas!' + col + row + '.');
          }
        }
      }
    }
  }
  async function resolveTermHistory(students, classCode) {
    const historicalClasses = classCode === '8' ? ['7'] :
      classCode === '9' ? ['7','8'] :
      classCode === 'EJA2' ? ['EJA1'] : [];
    if (!historicalClasses.length) return new Map();
    const api = window.AcademicHistory;
    if (!api || typeof api.getTermData !== 'function') {
      throw new Error('O Histórico Escolar central não está disponível. Não é possível gerar os Termos de Frequência com o histórico anterior.');
    }
    const user = window.currentUser || {};
    const roles = [user.profileRole, user.role].map(role => String(role || '').toLowerCase());
    const canRead = roles.some(role => role === 'admin' ||
      ['chefe_secretaria','secretario_administrativo','secretario_pedagogico'].includes(role));
    if (!canRead) {
      throw new Error('A conta actual não tem permissão para consultar o Histórico Escolar necessário aos Termos de Frequência.');
    }
    const result = new Map();
    let cursor = 0;
    const concurrency = Math.min(6, students.length);
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (cursor < students.length) {
        const index = cursor++;
        const student = students[index];
        const data = await api.getTermData(student);
        result.set(String(student.id), {
          students: Array.isArray(data && data.students) ? data.students : [],
          notes: Array.isArray(data && data.notes) ? data.notes : []
        });
      }
    }));
    return result;
  }

  function writeTermHistory(pkg, students, disciplines, historyByStudent, notesMap, currentYear, currentClass, currentGroup) {
    const termName = Object.keys(pkg.docs).find(name =>
      norm(name).replace(/[^a-z0-9]/g, '') === 'termosdefrequencia');
    if (!termName) throw new Error('O modelo XLSM não contém a folha «Termos de Frequência».');
    const doc = pkg.docs[termName];
    // Indexar as células uma única vez: o termo contém milhares de linhas e
    // a escrita de cada nota histórica não deve voltar a percorrer toda a folha.
    const writer = createSheetCellWriter(doc);
    const historyStarted = Date.now();
    reportProgress('histórico XLSM: índice da folha criado', '');
    const blockByClass = {
      '7':  { title:'7ª Classe', startCol:'F', groupCol:'I', orderCol:'K', periodCol:'F', yearCol:'I', dataCols:['F','G','H','I'], resultCol:'F', directorCol:'F' },
      '8':  { title:'8ª Classe', startCol:'N', groupCol:'Q', orderCol:'S', periodCol:'N', yearCol:'Q', dataCols:['N','O','P','Q'], resultCol:'N', directorCol:'N' },
      '9':  { title:'9ª Classe', startCol:'V', groupCol:'Y', orderCol:'AA', periodCol:'V', yearCol:'Y', dataCols:['V','W','X','Y'], resultCol:'V', directorCol:'V' },
      EJA1: { title:'1º Ano', startCol:'F', groupCol:'I', orderCol:'K', periodCol:'F', yearCol:'I', dataCols:['F','G','H','I'], resultCol:'F', directorCol:'F' },
      EJA2: { title:'2º Ano', startCol:'N', groupCol:'Q', orderCol:'S', periodCol:'N', yearCol:'Q', dataCols:['N','O','P','Q'], resultCol:'N', directorCol:'N' }
    };
    const statusLabelsByClass = {
      '7': { aprovado:'TRANSITA', reprovado:'NÃO TRANSITA' },
      '8': { aprovado:'TRANSITA', reprovado:'NÃO TRANSITA' },
      EJA1: { aprovado:'TRANSITA', reprovado:'NÃO TRANSITA' },
      '9': { aprovado:'APTO/A', reprovado:'NÃO APTO/A' },
      EJA2: { aprovado:'APTO/A', reprovado:'NÃO APTO/A' }
    };
    const sharedStatusLabels = {
      recurso:'EM RECURSO', transferido:'TRANSFERIDO/A', desistente:'DESISTENTE',
      anulado:'ANULADO', por_apurar:'POR APURAR'
    };
    const statusLabelFor = (classCode, status) => {
      const key = String(status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const labels = statusLabelsByClass[String(classCode || '')] || {};
      if (['aprovado','apto','apto/a','transita'].includes(key)) return labels.aprovado || '';
      if (['reprovado','nao aprovado','nao apto','nao apto/a','nao transita'].includes(key)) return labels.reprovado || '';
      return sharedStatusLabels[key] || '';
    };
    const normDisciplineKey = value => String(value || '').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const isLanguageSlot = value => /^lingua(?:estrangeira|francesa|inglesa)$/.test(normDisciplineKey(value));
    const put = (ref, value, kind) => {
      if (value === null || value === undefined || value === '') return;
      if (writer.set(ref, value, kind) === false) {
        throw new Error('Não foi possível preencher o histórico: a célula ' + termName + '!' + ref + ' contém uma fórmula que deve ser preservada.');
      }
    };
    const directors = window.S && Array.isArray(window.S.directores) ? window.S.directores : [];
    const counts = { students:0, enrollments:0, grades:0 };
    for (let i = 0; i < students.length; i++) {
      const current = students[i];
      const offset = i * 48;
      const data = historyByStudent.get(String(current.id)) || { students:[], notes:[] };
      for (const historic of data.students) {
        const block = blockByClass[String(historic.classe || '')];
        if (!block) continue;
        const headerRow = 18 + offset;
        const dataRow = 21 + offset;
        const year = String(historic.anoLectivo || '').trim();
        if (!year) throw new Error('O histórico de ' + current.nome + ' não identifica o ano lectivo; o Termo de Frequência foi cancelado.');
        const group = String(historic.turma || '--');
        const period = String(historic.periodo || '--');
        const order = String(historic.ordem || '--');
        put(block.startCol + headerRow, block.title, 'text');
        put(block.groupCol + headerRow, 'Turma: ' + group, 'text');
        put(block.orderCol + headerRow, 'Nº ' + order, 'text');
        put(block.periodCol + (19 + offset), 'Período: ' + period, 'text');
        put(block.yearCol + (19 + offset), 'Ano Lectivo ' + year, 'text');

        const director = directors.find(item => item.classe === historic.classe && item.turma === historic.turma);
        if (director && director.nome) put(block.directorCol + (35 + offset), director.nome, 'text');
        const status = statusLabelFor(historic.classe, historic._historicoStatus);
        if (status) put(block.resultCol + (34 + offset), status, 'text');

        const notesByDiscipline = new Map();
        for (const note of data.notes) {
          if (!note || note.alunoId !== historic.id || String(note.anoLectivo || '') !== year) continue;
          const key = isLanguageSlot(note.disciplina) ? '__language__' : normDisciplineKey(note.disciplina);
          notesByDiscipline.set(key, note);
        }
        for (let d = 0; d < disciplines.length; d++) {
          const discipline = disciplines[d];
          const note = notesByDiscipline.get(isLanguageSlot(discipline) ? '__language__' : normDisciplineKey(discipline));
          if (!note) continue;
          const cols = block.dataCols;
          const values = [note.mt1, note.mt2, note.mt3];
          for (let j = 0; j < 3; j++) {
            const value = values[j];
            if (value !== null && value !== undefined && value !== '') {
              put(cols[j] + (dataRow + d), value, 'number');
              counts.grades++;
            }
          }
          let mfd = note._historicMFD ?? null;
          if (historic.classe !== '9' && historic.classe !== 'EJA2' &&
              typeof window._sgeNotaFinalOficial === 'function') {
            mfd = window._sgeNotaFinalOficial(historic, discipline, note, year, mfd, false);
          }
          if (mfd !== null && mfd !== undefined && mfd !== '') {
            put(cols[3] + (dataRow + d), Math.round(Number(mfd)), 'number');
            counts.grades++;
          }
        }
        counts.students++;
        counts.enrollments++;
      }
      // Preencher explicitamente o bloco da matrícula actual. MT1/MT2/MT3 são
      // calculadas de MAC/NPT quando não existem pré-calculadas; a MFD usa essas MT.
      // As fórmulas herdadas
      // dos modelos não são fiáveis em todos os cinco XLSM; o Termo exportado é
      // um retrato do ano lectivo activo, por isso estes campos são valores directos.
      const currentBlock = blockByClass[String(currentClass || '')];
      if (currentBlock) {
        const group = String(currentGroup || current.turma || '--');
        const directorsForCurrent = window.S && window.S.directores;
        const directorForCurrent = Array.isArray(directorsForCurrent)
          ? directorsForCurrent.find(item => String(item.classe) === String(currentClass) && String(item.turma) === group)
          : (directorsForCurrent && (directorsForCurrent[String(currentClass) + group] || directorsForCurrent[String(currentClass) + ':' + group])) || {};
        const period = String(current.periodo || directorForCurrent.periodo || '--');
        const currentHeaderRow = 18 + offset;
        const currentDataRow = 21 + offset;
        const setCurrent = (ref, value, kind) => {
          if (writer.set(ref, value, kind, true) === false) {
            throw new Error('Não foi possível preencher a matrícula actual em ' + termName + '!' + ref + '.');
          }
        };
        setCurrent(currentBlock.startCol + currentHeaderRow, currentBlock.title, 'text');
        setCurrent(currentBlock.groupCol + currentHeaderRow, 'Turma: ' + group, 'text');
        setCurrent(currentBlock.orderCol + currentHeaderRow, 'Nº ' + (i + 1), 'text');
        setCurrent(currentBlock.periodCol + (19 + offset), 'Período: ' + period, 'text');
        setCurrent(currentBlock.yearCol + (19 + offset), 'Ano Lectivo ' + String(currentYear || ''), 'text');

        for (let d = 0; d < disciplines.length; d++) {
          const discipline = disciplines[d];
          let note = window.getN_map(notesMap, current.id, discipline, currentYear);
          if (d === 1) {
            const ownLanguage = languageDisc(languageKind(current) || (languageKind({ lingua: disciplines[1] }) || ''));
            const ownNotes = window.getN_map(notesMap, current.id, ownLanguage, currentYear);
            if (noteHasValues(ownNotes)) note = ownNotes;
            else note = window.getN_map(notesMap, current.id, disciplines[1], currentYear);
          }
          const mt1 = note.mt1 !== null && note.mt1 !== undefined && note.mt1 !== ''
            ? note.mt1 : (typeof window.calcMT === 'function' ? window.calcMT(note.mac1, note.npt1) : null);
          const mt2 = note.mt2 !== null && note.mt2 !== undefined && note.mt2 !== ''
            ? note.mt2 : (typeof window.calcMT === 'function' ? window.calcMT(note.mac2, note.npt2) : null);
          const mt3 = note.mt3 !== null && note.mt3 !== undefined && note.mt3 !== ''
            ? note.mt3 : (typeof window.calcMT === 'function' ? window.calcMT(note.mac3, note.npt3) : null);
          const skipEjaPhysicalEducation = String(currentClass).startsWith('EJA') && d === 8;
          const mfd = typeof window.calcMFD === 'function' && !skipEjaPhysicalEducation
            ? window.calcMFD(mt1, mt2, mt3)
            : null;
          const values = skipEjaPhysicalEducation ? [null, null, null, null] : [mt1, mt2, mt3, mfd];
          for (let colIndex = 0; colIndex < currentBlock.dataCols.length; colIndex++) {
            const value = validMark(values[colIndex], current.nome + ' · ' + discipline + ' · Termo actual');
            setCurrent(currentBlock.dataCols[colIndex] + (currentDataRow + d), value, 'number');
            if (value !== null) counts.currentGrades = (counts.currentGrades || 0) + 1;
          }
        }
        counts.currentEnrollments = (counts.currentEnrollments || 0) + 1;
      }
      if ((i + 1) % 10 === 0 || i === students.length - 1) {
        reportProgress('histórico XLSM: alunos processados',
          (i + 1) + '/' + students.length + ' | ' + counts.enrollments + ' matrículas | ' +
          counts.grades + ' notas | ' + (Date.now() - historyStarted) + 'ms');
      }
    }
    return counts;
  }

  function getMetadataDefaults(students, classCode, group) {
    const directors = window.S && window.S.directores;
    const dt = Array.isArray(directors)
      ? directors.find(x => x.classe === classCode && x.turma === group) || {}
      : (directors && (directors[classCode + group] || directors[classCode + ':' + group])) || {};
    const shiftCounts = new Map();
    students.forEach(a => {
      const value=String(a.periodo||'').trim();
      if(value)shiftCounts.set(value,(shiftCounts.get(value)||0)+1);
    });
    const frequentShift = [...shiftCounts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] || '';
    return {
      director: String(dt.nome || ''),
      room: String(dt.sala || dt.salaNumero || dt.numeroSala || ''),
      shift: String(dt.periodo || frequentShift || '')
    };
  }
  function setMeta(pkg, map, classCode, group, students, disciplines, classLanguageKind, overrides) {
    const doc = pkg.docs[map.sheets.metadata];
    const meta = map.metadata;
    const classLabel = typeof window.cls === 'function' ? window.cls(classCode) : classCode;
    // Os modelos de 7.ª, 8.ª e 9.ª guardam apenas o ordinal em Início!F7:
    // as fórmulas do próprio modelo acrescentam « Classe» nos Termos.
    // Escrever «9ª Classe» aqui duplicava o sufixo no cabeçalho exportado.
    const classText = ['7','8','9'].includes(String(classCode))
      ? String(classLabel).replace(/\s+Classe$/i, '').trim()
      : classLabel;
    const addr = value => String(value || '').split('!').pop();
    const values = { ...getMetadataDefaults(students, classCode, group), ...(overrides || {}) };
    setCellValue(doc, addr(meta.schoolYear), window.S && window.S.ano || '', 'text');
    setCellValue(doc, addr(meta.class), classText, 'text');
    setCellValue(doc, addr(meta.group), group, 'text');
    setCellValue(doc, addr(meta.room), values.room || '', 'text');
    setCellValue(doc, addr(meta.shift), values.shift ? String(values.shift).toUpperCase() : '', 'text');
    if (meta.director) setCellValue(doc, addr(meta.director), values.director || '', 'text');
    disciplines.forEach((d, i) => {
      const subjectCell = 'C' + (11 + i);
      const label = i === 1 && ['7','8','9'].includes(classCode)
        ? languageDisc(classLanguageKind).toUpperCase() : d.toUpperCase();
      setCellValue(doc, subjectCell, label, 'text');
    });
  }
  function sanitizeFilePart(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Turma';
  }
  function clearFormulaCachedValues(pkg) {
    const stats = { formulaCells: 0, cachedValuesRemoved: 0, typeAttributesRemoved: 0, sheetsChanged: 0 };
    const entries = Object.entries(pkg.sheetXmlTexts);
    // Limpar o XML original de todas as folhas sem serializar DOM. As folhas
    // alteradas serão serializadas uma única vez mais abaixo e limpas nessa
    // mesma passagem, evitando percorrer/serializar DOMs enormes duas vezes.
    for (let index = 0; index < entries.length; index++) {
      const [name, xmlText] = entries[index];
      const cleaned = clearFormulaCachedValuesInXml(xmlText);
      stats.formulaCells += cleaned.stats.formulaCells;
      stats.cachedValuesRemoved += cleaned.stats.cachedValuesRemoved;
      stats.typeAttributesRemoved += cleaned.stats.typeAttributesRemoved;
      if (cleaned.xmlText !== xmlText) {
        pkg.sheetXmlTexts[name] = cleaned.xmlText;
        pkg.rawDirtySheets.add(name);
        if (cleaned.stats.cachedValuesRemoved || cleaned.stats.typeAttributesRemoved) stats.sheetsChanged++;
      }
      reportProgress('limpeza de caches por folha', (index + 1) + '/' + entries.length + ' · ' + name);
    }
    return stats;
  }
  function applyCalculationSettings(pkg) {
    // A cadeia de cálculo fica obsoleta depois de inserir linhas e traduzir fórmulas.
    // Removê-la permite ao Excel reconstruí-la a partir das fórmulas originais.
    pkg.zip.remove('xl/calcChain.xml');
    for (const rel of Array.from(pkg.packageRelsDoc.getElementsByTagNameNS(PKG_REL_NS, 'Relationship'))) {
      if ((rel.getAttribute('Type') || '').endsWith('/calcChain')) rel.parentNode.removeChild(rel);
    }
    for (const override of Array.from(pkg.contentTypesDoc.getElementsByTagNameNS('http://schemas.openxmlformats.org/package/2006/content-types', 'Override'))) {
      if (override.getAttribute('PartName') === '/xl/calcChain.xml') override.parentNode.removeChild(override);
    }
    const calcPr = firstByName(pkg.workbookDoc, 'calcPr');
    const node = calcPr || pkg.workbookDoc.createElementNS(MAIN_NS, 'calcPr');
    node.setAttribute('calcMode', 'auto');
    node.setAttribute('fullCalcOnLoad', '1');
    node.setAttribute('forceFullCalc', '1');
    if (!calcPr) {
      const wb = firstByName(pkg.workbookDoc, 'workbook');
      wb.appendChild(node);
    }
  }
  function expandForRoster(pkg, map, rosterCount) {
    const listCapacity = map.students.lastPreparedRow - map.students.firstRow + 1;
    if (rosterCount > listCapacity) {
      expandSheet(pkg, map.sheets.students, map.students.firstRow, listCapacity, rosterCount);
    }
    // Actualizar contagens e intervalos estatísticos para o número real de alunos,
    // inclusive nos modelos de 7.ª/8.ª que têm fórmulas com limite original de 60.
    extendListRanges(pkg, map, map.students.firstRow + rosterCount - 1);

    // A ficha Dados dos Alunos também tem uma capacidade própria no modelo.
    // Expandir antes da escrita para que todos os campos administrativos e
    // as fórmulas de data de nascimento tenham uma linha correspondente.
    const studentDataConfig = map.studentData;
    const studentDataSheet = map.sheets.studentData;
    if (!studentDataConfig || !studentDataSheet || !pkg.docs[studentDataSheet]) {
      throw new Error('O mapa ou a folha Dados dos Alunos não está configurado para ' + map.id + '.');
    }
    const studentDataFirst = Number(studentDataConfig.firstRow || 5);
    const studentDataLast = Number(studentDataConfig.lastRow || (studentDataFirst + 59));
    const studentDataCapacity = studentDataLast - studentDataFirst + 1;
    const studentDataExtra = expandSheet(
      pkg, studentDataSheet, studentDataFirst, studentDataCapacity, rosterCount
    );

    const miniExtra = expandMiniPauta(pkg, map, rosterCount);

    // Expandir primeiro as folhas trimestrais. As fórmulas que forem copiadas
    // depois para novas linhas da Pauta Final passam a apontar para as linhas
    // recém-criadas de MT1/MT2/MT3, e não para o rodapé deslocado.
    const summary = map.quarterSummarySheets;
    let summaryExtra = 0;
    if (summary && Array.isArray(summary.names)) {
      for (const name of summary.names) {
        const doc = pkg.docs[name];
        const cap = rowFormulaCapacity(doc, 'A', summary.firstStudentRow, 300);
        if (cap) summaryExtra = Math.max(summaryExtra, expandSheet(pkg, name, summary.firstStudentRow, cap, rosterCount));
      }
    }

    // A Pauta Final é expandida por último, depois das folhas auxiliares.
    const finalDoc = pkg.docs[map.sheets.finalGrade];
    const finalCap = rowFormulaCapacity(finalDoc, 'A', map.finalGrade.firstStudentRow, 300);
    if (!finalCap) throw new Error('Não foi possível determinar a capacidade de alunos da Pauta Final através das fórmulas originais.');
    const finalExtra = expandSheet(pkg, map.sheets.finalGrade, map.finalGrade.firstStudentRow, finalCap, rosterCount);
    return {
      listCapacity,
      studentDataCapacity: studentDataCapacity + studentDataExtra,
      studentDataExtra,
      miniExtra,
      finalExtra,
      summaryExtra
    };
  }
  async function verifyAndGenerate(pkg, filename) {
    const formulaCacheStats = clearFormulaCachedValues(pkg);
    reportProgress('caches de fórmulas removidas', JSON.stringify(formulaCacheStats));
    applyCalculationSettings(pkg);
    let changedSheets;
    if (Array.isArray(pkg.sheetObservers)) {
      for (const entry of pkg.sheetObservers) {
        if (entry.observer.takeRecords().length) pkg.dirtySheets.add(entry.name);
        entry.observer.disconnect();
      }
      changedSheets = pkg.dirtySheets;
    } else {
      // Compatibilidade com ambientes sem MutationObserver: manter a serialização integral.
      changedSheets = new Set(Object.keys(pkg.docs));
    }
    for (const name of changedSheets) {
      const path = pkg.paths[name];
      if (!path || !pkg.docs[name]) continue;
      const serialized = serialize(pkg.docs[name]);
      const cleaned = clearFormulaCachedValuesInXml(serialized);
      pkg.zip.file(path, cleaned.xmlText);
      formulaCacheStats.formulaCells += cleaned.stats.formulaCells;
      formulaCacheStats.cachedValuesRemoved += cleaned.stats.cachedValuesRemoved;
      formulaCacheStats.typeAttributesRemoved += cleaned.stats.typeAttributesRemoved;
      if (cleaned.stats.cachedValuesRemoved || cleaned.stats.typeAttributesRemoved) {
        formulaCacheStats.sheetsChanged++;
      }
    }
    for (const name of pkg.rawDirtySheets) {
      const path = pkg.paths[name];
      // A folha alterada já foi serializada a partir do DOM acima; não
      // substituir essa versão pela cópia XML anterior ao preenchimento.
      if (path && !changedSheets.has(name)) pkg.zip.file(path, pkg.sheetXmlTexts[name]);
    }
    reportProgress('folhas XLSM serializadas', (changedSheets.size + pkg.rawDirtySheets.size) + '/' + pkg.totalSheetCount + ' | DOM ' + pkg.parsedSheetCount + '/' + pkg.totalSheetCount);
    pkg.zip.file('xl/workbook.xml', serialize(pkg.workbookDoc));
    pkg.zip.file('xl/_rels/workbook.xml.rels', serialize(pkg.packageRelsDoc));
    pkg.zip.file('[Content_Types].xml', serialize(pkg.contentTypesDoc));
    // XLSM é um ZIP de componentes que já incluem conteúdos comprimidos
    // (imagens, VBA e outros binários). STORE evita recomprimir esses dados e
    // elimina o principal custo de CPU sem alterar a compatibilidade XLSM.
    reportProgress('a construir pacote ZIP sem recompressão', '');
    const output = await pkg.zip.generateAsync({
      type: 'uint8array',
      compression: 'STORE',
      streamFiles: false
    });
    reportProgress('pacote ZIP construído', output.byteLength + ' bytes');
    // Reabrir o pacote gerado com verificação CRC e comparar o binário VBA.
    reportProgress('a verificar integridade ZIP (CRC)', '');
    const checkZip = await JSZip.loadAsync(output, { checkCRC32: true });
    reportProgress('integridade ZIP confirmada', '');

    const vbaAfterFile = checkZip.file('xl/vbaProject.bin');
    if (!vbaAfterFile) throw new Error('Validação falhou: xl/vbaProject.bin desapareceu durante a geração.');
    const vbaAfter = await vbaAfterFile.async('uint8array');
    if (vbaAfter.length !== pkg.vbaBefore.length) throw new Error('Validação falhou: o tamanho do projecto VBA foi alterado.');
    for (let i = 0; i < vbaAfter.length; i++) {
      if (vbaAfter[i] !== pkg.vbaBefore[i]) throw new Error('Validação falhou: o conteúdo do projecto VBA foi alterado.');
    }
    const blob = new Blob([output], {
      type: 'application/vnd.ms-excel.sheet.macroEnabled.12'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return { bytes: blob.size, vbaBytes: vbaAfter.length };
  }
  async function generateSelectedPauta() {
    if (busy) return;
    busy = true;
    const button = document.getElementById('btn-gerar-pauta-xlsm');
    const oldText = button ? button.textContent : '';
    if (button) { button.disabled = true; button.textContent = '⏳ A gerar XLSM…'; }
    try {
      const classCode = document.getElementById('pg-cls')?.value || '';
      const group = document.getElementById('pg-trm')?.value || '';
      if (!classCode || !group) throw new Error('Seleccione primeiro a classe e a turma na Pauta Geral.');
      const cfg = MAPS[classCode];
      if (!cfg) throw new Error('Não existe modelo XLSM associado à classe ' + classCode + '.');
      if (!window.S || !window.S.ano) throw new Error('O ano lectivo activo não está definido.');
      if (typeof window.ensureDB === 'function') await window.ensureDB();
      const [allStudents, allNotes] = await Promise.all([window.getAllAlunosAno(), window.getAllNotasAno()]);
      const students = allStudents.filter(a => a.classe === classCode && a.turma === group)
        .sort((a,b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-AO'));
      if (!students.length) throw new Error('Não existem alunos activos nesta classe/turma no ano lectivo ' + window.S.ano + '.');
      const languageChoice = chooseClassLanguage(students);
      let classLanguageKind = languageChoice.kind;
      let disciplines = classDisciplines(students, classCode, classLanguageKind);
      if (!Array.isArray(disciplines) || disciplines.length !== 12) {
        throw new Error('A turma tem ' + (disciplines ? disciplines.length : 0) + ' disciplinas; o modelo XLSM exige exactamente 12 posições. Corrija a configuração de disciplinas antes de gerar.');
      }
      const mapResponse = await fetch(MAP_DIR + cfg.file, { cache: 'no-store' });
      if (!mapResponse.ok) throw new Error('Não foi possível carregar o mapa de integração ' + cfg.file + '.');
      const map = await mapResponse.json();
      if (!map.subjectSlots || map.subjectSlots.length !== 12 || !map.miniGrades || !map.finalGrade) {
        throw new Error('O mapa de integração está incompleto ou não contém os 12 slots de disciplina.');
      }
      const templateUrl = ROOT + cfg.template.split('/').map(encodeURIComponent).join('/');
      reportProgress('a carregar modelo', cfg.template);
      const pkg = await loadWorkbookPackage(templateUrl, map);
      reportProgress('modelo carregado', pkg.parsedSheetCount + '/' + pkg.totalSheetCount + ' folhas analisadas em DOM');
      for (const sheetName of Object.values(map.sheets)) {
        if (sheetName && !pkg.docs[sheetName]) throw new Error('O modelo "' + cfg.template + '" não contém a folha obrigatória "' + sheetName + '".');
      }
      reportProgress('a preparar confirmação dos dados');
      const users = await loadConfiguredTeachers();
      const notesMap = window._buildNotasMap(allNotes);
      const configuration = await confirmPautaConfiguration(languageChoice, {
        classCode, group, year: window.S.ano,
        classLabel: typeof window.cls === 'function' ? window.cls(classCode) : classCode,
        students, users, notesMap, metadata: getMetadataDefaults(students, classCode, group),
        disciplines, getDisciplines: kind => classDisciplines(students, classCode, kind)
      });
      if (!configuration) {
        toast('Geração da Pauta XLSM cancelada. Nenhum ficheiro foi produzido.', 'info');
        return;
      }
      classLanguageKind = configuration.languageKind;
      disciplines = classDisciplines(students, classCode, classLanguageKind);
      const classLanguage = languageLabel(classLanguageKind);
      const otherLanguageCount = students.filter(a => languageKind(a) && languageKind(a) !== classLanguageKind).length;
      reportProgress('a resolver professores');
      const teachers = await resolveTeachers(pkg, map, classCode, group, disciplines, users, configuration.teachers);
      reportProgress('professores resolvidos');
      setMeta(pkg, map, classCode, group, students, disciplines, classLanguageKind, configuration.metadata);
      reportProgress('metadados escritos');
      const growth = expandForRoster(pkg, map, students.length);
      reportProgress('estrutura expandida', JSON.stringify(growth));
      const termReferenceStats = repairBrokenTermReferences(pkg);
      reportProgress('referências inválidas dos Termos reparadas', JSON.stringify(termReferenceStats));
      writeList(pkg, map, students, classLanguage);
      reportProgress('lista de alunos escrita');
      const studentDataStats = writeStudentData(pkg, map, students);
      if (studentDataStats.written !== students.length || studentDataStats.omitted !== 0) {
        throw new Error('A folha Dados dos Alunos não acomodou todos os registos (' +
          studentDataStats.written + '/' + students.length + '). A geração foi cancelada para evitar uma pauta incompleta.');
      }
      reportProgress('Dados dos Alunos escritos', JSON.stringify(studentDataStats));
      const termIdentityStats = writeTermStudentIdentity(pkg, map, students, disciplines);
      const termPrintArea = setTermPrintArea(pkg, students.length);
      reportProgress('identificação dos alunos escrita nos termos', JSON.stringify(termIdentityStats));
      reportProgress('área de impressão dos Termos ajustada', JSON.stringify(termPrintArea));
      writeMiniGrades(pkg, map, students, disciplines, notesMap, window.S.ano, growth.miniExtra, classLanguageKind);
      reportProgress('mini-pautas escritas');
      const termHistory = await resolveTermHistory(students, classCode);
      reportProgress('histórico anterior carregado');
      const historyStats = writeTermHistory(pkg, students, disciplines, termHistory, notesMap, window.S.ano, classCode, group);
      reportProgress('histórico preenchido', JSON.stringify(historyStats));
      const filename = 'Pauta_Geral_' + sanitizeFilePart(classCode) + '_Turma_' +
        sanitizeFilePart(group) + '_' + sanitizeFilePart(window.S.ano) + '.xlsm';
      reportProgress('a serializar e validar VBA');
      const result = await verifyAndGenerate(pkg, filename);
      reportProgress('XLSM gerado', result.bytes + ' bytes');
      if (typeof window.logAction === 'function') {
        window.logAction('exportacao', 'pautageral', 'Gerou pauta XLSM: ' + filename, {
          classe: classCode, turma: group, anoLectivo: window.S.ano,
          alunos: students.length, professores: teachers.filter(x => !!x.teacher).length, alunosOutraLingua: otherLanguageCount, dadosAlunosEscritos: studentDataStats.written, dadosAlunosOmitidos: studentDataStats.omitted, identificacaoTermos: termIdentityStats.students, encarregadosTermos: termIdentityStats.guardians, contactosTermos: termIdentityStats.contacts, historicoAlunos: historyStats.students, historicoRegistos: historyStats.grades, vbaBytes: result.vbaBytes
        });
      }
      toast('Pauta XLSM gerada. ' + students.length + ' alunos; Dados dos Alunos: ' + studentDataStats.written + '/' + students.length + (studentDataStats.omitted ? ' (ATENÇÃO: ' + studentDataStats.omitted + ' sem espaço na folha Dados dos Alunos)' : '') + '; Identificação nos Termos: ' + termIdentityStats.students + '/' + students.length + '; encarregados: ' + termIdentityStats.guardians + '; contactos: ' + termIdentityStats.contacts + '; projecto VBA preservado (' + result.vbaBytes.toLocaleString('pt-PT') + ' bytes). ' + otherLanguageCount + ' aluno(s) com outra língua foram integrados na língua da turma.', studentDataStats.omitted ? 'warning' : 'success');
    } catch (err) {
      console.error('[Pauta XLSM] Falha na geração:', err);
      toast(err && err.message ? err.message : 'Erro inesperado ao gerar a pauta XLSM.', 'error');
    } finally {
      busy = false;
      if (button) { button.disabled = false; button.textContent = oldText || '📥 Gerar Pauta XLSM'; }
    }
  }
  function reportProgress(stage, extra) {
    try { if (typeof window.__SGE_PautaProgress === 'function') window.__SGE_PautaProgress(stage, extra || ''); } catch (_) {}
  }
  function init() {
    const button = document.getElementById('btn-gerar-pauta-xlsm');
    if (!button || button.dataset.sgeBound === '1') return;
    button.dataset.sgeBound = '1';
    button.addEventListener('click', generateSelectedPauta);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  window.SGEPautaXLSM = { gerar: generateSelectedPauta };
})();