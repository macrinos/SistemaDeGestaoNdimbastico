/* SGE — Emissão dos certificados oficiais DOCX.
 * Preenche os DOCX originais no browser, alterando apenas word/document.xml.
 * O restante do pacote (insígnia, estilos, secções, margens e relações) é preservado.
 */
(function () {
  'use strict';

  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const BASE = '/docs/modelos-exame/';
  const TEMPLATES = {
    '9': BASE + 'MODELOS%20DE%20CERTIFICADOS%20-%209%C2%AA%20Classe%20-%20SEM%20EMPREEND..docx',
    'EJA2': BASE + 'MODELOS%20DE%20CERTIFICADOS%20-%20EJA%20-%20C%C3%B3pia.docx'
  };

  function state() {
    const s = window.S;
    return typeof s === 'function' ? (s() || {}) : (s || {});
  }
  function textOf(el) {
    return Array.from(el.getElementsByTagNameNS(W, 't')).map(n => n.textContent || '').join('');
  }
  function textNodes(el) {
    return Array.from(el.getElementsByTagNameNS(W, 't'));
  }
  function replaceSpan(nodes, start, length, replacement) {
    let pos = 0, first = -1, last = -1, firstOffset = 0, lastEnd = 0;
    for (let i = 0; i < nodes.length; i++) {
      const value = nodes[i].textContent || '';
      const end = pos + value.length;
      if (first < 0 && start >= pos && start < end) {
        first = i;
        firstOffset = start - pos;
      }
      if (first >= 0 && start + length <= end) {
        last = i;
        lastEnd = start + length - pos;
        break;
      }
      pos = end;
    }
    if (first < 0) return false;
    if (last < 0) {
      last = nodes.length - 1;
      lastEnd = (nodes[last].textContent || '').length;
    }
    const firstText = nodes[first].textContent || '';
    if (first === last) {
      nodes[first].textContent = firstText.slice(0, firstOffset) + replacement + firstText.slice(lastEnd);
      return true;
    }
    nodes[first].textContent = firstText.slice(0, firstOffset) + replacement;
    for (let i = first + 1; i < last; i++) nodes[i].textContent = '';
    nodes[last].textContent = (nodes[last].textContent || '').slice(lastEnd);
    return true;
  }
  function replaceText(el, oldText, newText) {
    if (!oldText) return false;
    const nodes = textNodes(el);
    const full = nodes.map(n => n.textContent || '').join('');
    const at = full.indexOf(oldText);
    return at < 0 ? false : replaceSpan(nodes, at, oldText.length, String(newText == null ? '' : newText));
  }
  function replaceRegex(el, regex, replacement) {
    const nodes = textNodes(el);
    const full = nodes.map(n => n.textContent || '').join('');
    const match = full.match(regex);
    if (!match || match.index === undefined) return false;
    return replaceSpan(nodes, match.index, match[0].length, String(replacement == null ? '' : replacement));
  }
  function parseXml(source) {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('O XML interno do certificado está inválido.');
    return doc;
  }
  function formatDate(value) {
    if (!value) return '__/__/____';
    const s = String(value);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : s;
  }
  function extenso(value) {
    if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return '--';
    if (typeof window.numExtensoCompleto === 'function') return window.numExtensoCompleto(Number(value));
    return String(Math.round(Number(value)));
  }
  function getStudentValue(a, keys, fallback) {
    for (const key of keys) {
      const v = a && a[key];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
    return fallback || '____________________';
  }
  function updateBody(doc, aluno, dados, mediaGeral, isEJA) {
    const paragraphs = Array.from(doc.getElementsByTagNameNS(W, 'p'));
    const nome = getStudentValue(aluno, ['nome']);
    const pai = getStudentValue(aluno, ['pai']);
    const mae = getStudentValue(aluno, ['mae']);
    const natural = getStudentValue(aluno, ['nat', 'natural']);
    const municipio = getStudentValue(aluno, ['mun', 'municipio']);
    const provincia = getStudentValue(aluno, ['prov', 'provincia']);
    const bi = getStudentValue(aluno, ['bi', 'numBI']);
    const arquivo = getStudentValue(aluno, ['biLoc', 'biArquivo', 'arquivoBI']);
    const nascimento = formatDate(aluno.dnasc);
    const biData = formatDate(aluno.biDat);
    const media = extenso(mediaGeral);

    paragraphs.forEach((p, index) => {
      let value = textOf(p);
      if (!value) return;

      if (value.includes('Nome do(a) Director(a).') || value.includes('Indicar a Instituição Privada onde concluiu o Ciclo.')) {
        p.parentNode && p.parentNode.removeChild(p); // instruções do modelo, não integram o certificado emitido
        return;
      }

      if (value.includes('certifica que')) {
        replaceRegex(p, /Director\s*\(a\)\s*do\s+(Colégio\/\s*Complexo Escolar)\s+.*?,\s*criado sob/i,
          'Director (a) do Colégio/ Complexo Escolar ' + dados.colegio + ', criado sob');
        replaceRegex(p, /criado sob o Decreto Executivo nº.*?,\s*certifica que/i,
          'criado sob o Decreto Executivo nº ' + dados.decreto + ', certifica que');
        replaceRegex(p, /certifica que\s+[\s\S]*?,?\s+filho\(a\)/i, 'certifica que ' + nome + ' filho(a)');
        replaceRegex(p, /filho\(a\) de[\s\S]*?nascido\(a\)/i,
          'filho(a) de ' + pai + ' e de ' + mae + ', nascido(a)');
        replaceRegex(p, /nascido\(a\) aos\s+\d{2}\/\d{2}\/\d{4}/i, 'nascido(a) aos ' + nascimento);
        replaceRegex(p, /natural\s+(?:do|da|de)\s+.+?\s+Município\s+(?:do|da|de)\s+.+?,\s*Província\s+(?:do|da|de)\s+.+?,/i,
          'natural ' + natural + ' Município ' + municipio + ', Província ' + provincia + ',');
        replaceRegex(p, /portador\(a\) do B\.I\.\/Passaporte nº.*?,\s*passado pelo arquivo de Identificação .*? aos .*?,/i,
          'portador(a) do B.I./Passaporte nº ' + bi + ', passado pelo arquivo de Identificação ' + arquivo + ' aos ' + biData + ',');
        replaceRegex(p, /no ano lectivo\s+\d{4}\/\d{4}/i, 'no ano lectivo ' + dados.anoLectivo);
        replaceRegex(p, /Média Final de\s+.*?\s+valores/i, 'Média Final de ' + media);
        replaceText(p, 'Dr. Fernando César', dados.director);
      }

      if (value.includes('processo individual') || value.includes('livro de registo')) {
        replaceRegex(p, /processo individual n\.º\s*[\s\S]*?(?=\s+e do livro de registo)/i, 'processo individual n.º ' + dados.processo);
        replaceRegex(p, /livro de registo n\.º\s*[^,.;]+/i, 'livro de registo n.º ' + dados.livro);
      }

      value = textOf(p);
      if (/^Nº\s*/i.test(value.trim())) {
        replaceRegex(p, /Nº\s*.*$/i, 'Nº ' + dados.numero);
      } else if (/,\s*aos\s+\d{1,2}\s+de\s+/i.test(value) && !/nascido/i.test(value)) {
        const dataEmissao = dados.dia + ' de ' + dados.mes + ' de ' + dados.anoEmissao;
        replaceRegex(p, /^.*,\s*aos\s+.*$/i, dados.local + ', aos ' + dataEmissao + '.');
      } else {
        replaceText(p, 'Dr. Fernando César', dados.director);
      }
    });
  }

  function setCellText(cell, value) {
    const nodes = textNodes(cell);
    if (nodes.length) {
      nodes[0].textContent = String(value == null ? '' : value);
      for (let i = 1; i < nodes.length; i++) nodes[i].textContent = '';
      return;
    }
    const p = cell.getElementsByTagNameNS(W, 'p')[0];
    if (!p) return;
    const r = docCreateRun(p.ownerDocument);
    const t = p.ownerDocument.createElementNS(W, 'w:t');
    t.textContent = String(value == null ? '' : value);
    r.appendChild(t);
    p.appendChild(r);
  }
  function docCreateRun(doc) { return doc.createElementNS(W, 'w:r'); }
  function rowsOf(doc) {
    const table = doc.getElementsByTagNameNS(W, 'tbl')[0];
    if (!table) throw new Error('O modelo DOCX não contém a tabela de classificações.');
    return Array.from(table.getElementsByTagNameNS(W, 'tr'));
  }
  function cellsOf(row) { return Array.from(row.getElementsByTagNameNS(W, 'tc')); }
  function cellAt(rows, rowIndex, colIndex) {
    const cells = cellsOf(rows[rowIndex]);
    if (!cells[colIndex]) throw new Error('Estrutura inesperada na tabela do certificado (linha ' + rowIndex + ', coluna ' + colIndex + ').');
    return cells[colIndex];
  }
  function aliases(key) {
    const map = {
      'Ed. Física':['Ed. Física','Educação Física','Ed. Fisica'],
      'E.M.C':['E.M.C','E.M.C.','EMC','Educação Moral e Cívica'],
      'E.V.P':['E.V.P','E.V.P.','EVP','Educação Visual e Plástica'],
      'Ed. Laboral':['Ed. Laboral','Educação Laboral','Ed. Laboral e Empreendedorismo','Educação Laboral e Empreendedorismo','Empreendedorismo']
    };
    return map[key] || [key];
  }
  function findValue(object, key) {
    if (!object) return undefined;
    for (const candidate of aliases(key)) {
      if (object[candidate] !== undefined && object[candidate] !== null && object[candidate] !== '') return object[candidate];
    }
    return undefined;
  }
  function mark(npClasse, classCode, key) {
    const value = findValue(npClasse[classCode], key);
    return value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
      ? '--' : String(Math.round(Number(value)));
  }
  function finalText(mFinais, key) {
    const value = findValue(mFinais, key);
    return value === null || value === undefined || value === '' ? '--' : extenso(value);
  }
  function fillTable9(doc, data) {
    const rows = rowsOf(doc);
    if (rows.length !== 16) throw new Error('O modelo da 9.ª Classe não tem as 16 linhas esperadas; emissão interrompida.');
    const map = [
      ['Língua Portuguesa','Língua Portuguesa'],
      ['Língua Francesa','Língua Francesa'],
      ['Língua Inglesa','Língua Inglesa'],
      ['Matemática','Matemática'],
      ['Biologia','Biologia'],
      ['Física','Física'],
      ['Química','Química'],
      ['Geografia','Geografia'],
      ['História','História'],
      ['Educação Física','Ed. Física'],
      ['Educação Moral e Cívica','E.M.C'],
      ['Educação Visual e Plástica','E.V.P'],
      ['Educação Laboral','Ed. Laboral'],
      ['Empreendedorismo',null]
    ];
    map.forEach((item, i) => {
      const row = i + 1, key = item[1];
      setCellText(cellAt(rows,row,1), key ? mark(data.npClasse,'7',key) : '--');
      setCellText(cellAt(rows,row,2), key ? mark(data.npClasse,'8',key) : '--');
      setCellText(cellAt(rows,row,3), key ? mark(data.npClasse,'9',key) : '--');
      setCellText(cellAt(rows,row,4), key ? finalText(data.mFinais,key) : '--');
    });
    const mediaCells = cellsOf(rows[15]);
    if (!mediaCells.length) throw new Error('A linha da média geral da 9.ª Classe está vazia.');
    setCellText(mediaCells[mediaCells.length - 1], extenso(data.mGeral));
  }
  function fillTableEJA(doc, data) {
    const rows = rowsOf(doc);
    if (rows.length !== 14) throw new Error('O modelo EJA não tem as 14 linhas esperadas; emissão interrompida.');
    const map = [
      ['Língua Portuguesa','Língua Portuguesa'],
      ['Língua Francesa','Língua Francesa'],
      ['Língua Inglesa','Língua Inglesa'],
      ['Matemática','Matemática'],
      ['Biologia','Biologia'],
      ['Física','Física'],
      ['Química','Química'],
      ['Geografia','Geografia'],
      ['História','História'],
      ['Educação Moral e Cívica','E.M.C'],
      ['Educação Visual e Plástica','E.V.P'],
      ['Educação Laboral e Empreendedorismo','Ed. Laboral']
    ];
    map.forEach((item, i) => {
      const row = i + 1, key = item[1];
      setCellText(cellAt(rows,row,1), mark(data.npClasse,'EJA1',key));
      setCellText(cellAt(rows,row,2), mark(data.npClasse,'EJA2',key));
      // A coluna 4 é estrutural e permanece vazia no modelo original.
      setCellText(cellAt(rows,row,3), '');
      setCellText(cellAt(rows,row,4), finalText(data.mFinais,key));
    });
    const mediaCells = cellsOf(rows[13]);
    if (!mediaCells.length) throw new Error('A linha da média geral EJA está vazia.');
    setCellText(mediaCells[mediaCells.length - 1], extenso(data.mGeral));
  }


  function xmlEl(doc, name) { return doc.createElementNS(W, 'w:' + name); }
  function xmlTextRun(doc, value, options = {}) {
    const r = xmlEl(doc, 'r');
    if (options.italic || options.bold) {
      const rp = xmlEl(doc, 'rPr');
      if (options.italic) rp.appendChild(xmlEl(doc, 'i'));
      if (options.bold) rp.appendChild(xmlEl(doc, 'b'));
      r.appendChild(rp);
    }
    const t = xmlEl(doc, 't');
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    t.textContent = String(value == null ? '' : value);
    r.appendChild(t);
    return r;
  }
  function signatureParagraph(doc, value, opts = {}) {
    const p = xmlEl(doc, 'p');
    const pPr = xmlEl(doc, 'pPr');
    const jc = xmlEl(doc, 'jc'); jc.setAttributeNS(W, 'w:val', 'center'); pPr.appendChild(jc);
    if (opts.spacing) {
      const sp = xmlEl(doc, 'spacing');
      sp.setAttributeNS(W, 'w:before', '0');
      sp.setAttributeNS(W, 'w:after', '0');
      sp.setAttributeNS(W, 'w:line', String(opts.spacing));
      sp.setAttributeNS(W, 'w:lineRule', 'exact');
      pPr.appendChild(sp);
    }
    if (opts.bottomBorder) {
      const pBdr = xmlEl(doc, 'pBdr');
      const bottom = xmlEl(doc, 'bottom');
      bottom.setAttributeNS(W, 'w:val', 'single');
      bottom.setAttributeNS(W, 'w:sz', '6');
      bottom.setAttributeNS(W, 'w:space', '1');
      bottom.setAttributeNS(W, 'w:color', '333333');
      pBdr.appendChild(bottom); pPr.appendChild(pBdr);
    }
    p.appendChild(pPr);
    if (value) p.appendChild(xmlTextRun(doc, value, { italic: !!opts.italic, bold: !!opts.bold }));
    return p;
  }
  function appendSignatureBlock(doc, dados) {
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    if (!body) throw new Error('O modelo DOCX não contém o corpo do documento.');
    const tbl = xmlEl(doc, 'tbl');
    const tblPr = xmlEl(doc, 'tblPr');
    const width = xmlEl(doc, 'tblW'); width.setAttributeNS(W, 'w:w', '5000'); width.setAttributeNS(W, 'w:type', 'pct'); tblPr.appendChild(width);
    const layout = xmlEl(doc, 'tblLayout'); layout.setAttributeNS(W, 'w:type', 'fixed'); tblPr.appendChild(layout);
    const borders = xmlEl(doc, 'tblBorders');
    ['top','left','bottom','right','insideH','insideV'].forEach(side => {
      const edge = xmlEl(doc, side); edge.setAttributeNS(W, 'w:val', 'nil'); borders.appendChild(edge);
    });
    tblPr.appendChild(borders); tbl.appendChild(tblPr);
    const grid = xmlEl(doc, 'tblGrid');
    [4500,4500].forEach(w => { const col=xmlEl(doc,'gridCol'); col.setAttributeNS(W,'w:w',String(w)); grid.appendChild(col); });
    tbl.appendChild(grid);
    const labels = [dados.conferidoLabel || 'Conferido por', dados.directorLabel || 'O/A Director(a)'];
    const names = [dados.conferido || '____________________', dados.director || '____________________'];
    const tr = xmlEl(doc, 'tr');
    for (let i=0;i<2;i++) {
      const tc=xmlEl(doc,'tc'), tcPr=xmlEl(doc,'tcPr'), tcW=xmlEl(doc,'tcW');
      tcW.setAttributeNS(W,'w:w','4500'); tcW.setAttributeNS(W,'w:type','dxa'); tcPr.appendChild(tcW); tc.appendChild(tcPr);
      tc.appendChild(signatureParagraph(doc, labels[i], {italic:true}));
      tc.appendChild(signatureParagraph(doc, '', {spacing:900}));
      tc.appendChild(signatureParagraph(doc, '', {bottomBorder:true}));
      tc.appendChild(signatureParagraph(doc, names[i], {bold:true}));
      tr.appendChild(tc);
    }
    tbl.appendChild(tr);
    const sectPr = Array.from(body.childNodes).find(n => n.nodeType===1 && n.localName==='sectPr');
    body.insertBefore(tbl, sectPr || null);
  }
  async function stripSqlAndExternalLinks(zip, doc) {
    // Elimina campos Word de mala directa/consulta que podem provocar pedidos de ligação SQL.
    const paragraphs = Array.from(doc.getElementsByTagNameNS(W, 'p'));
    const sqlField = /\b(DATABASE|SQL|DDE|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|LINK|RD|QUERY)\b/i;
    paragraphs.forEach(p => {
      const children = Array.from(p.childNodes);
      for (let i=0;i<children.length;i++) {
        const node=children[i];
        if (node.nodeType!==1) continue;
        const instrs=Array.from(node.getElementsByTagNameNS(W,'instrText'));
        const simple=Array.from(node.getElementsByTagNameNS(W,'fldSimple'));
        const hasSql=instrs.some(x=>sqlField.test(x.textContent||'')) ||
          (node.localName==='fldSimple' && sqlField.test(node.getAttributeNS(W,'instr')||''));
        if (!hasSql) continue;
        let start=i;
        while(start>=0) {
          const fc=children[start].nodeType===1 ? children[start].getElementsByTagNameNS(W,'fldChar') : [];
          if (Array.from(fc).some(x=>x.getAttributeNS(W,'fldCharType')==='begin')) break;
          start--;
        }
        let end=i;
        while(end<children.length) {
          const fc=children[end].nodeType===1 ? children[end].getElementsByTagNameNS(W,'fldChar') : [];
          if (end>i && Array.from(fc).some(x=>x.getAttributeNS(W,'fldCharType')==='end')) break;
          end++;
        }
        if (start>=0 && end<children.length) {
          for(let j=end;j>=start;j--) if(children[j].parentNode===p) p.removeChild(children[j]);
          i=start-1;
        } else if(node.parentNode===p) p.removeChild(node);
      }
    });
    // Remove relações com destinos externos (incluindo fontes de dados e ficheiros vinculados).
    for (const name of Object.keys(zip.files).filter(n=>n.endsWith('.rels'))) {
      const file=zip.file(name); if(!file) continue;
      const xml=parseXml(await file.async('text'));
      Array.from(xml.getElementsByTagName('*')).filter(el=>
        el.getAttribute('TargetMode')==='External' ||
        /connections|queryTables|queries/i.test(el.getAttribute('Target')||'')
      ).forEach(el=>el.parentNode.removeChild(el));
      zip.file(name,new XMLSerializer().serializeToString(xml));
    }
    // Eliminar componentes explícitos de ligação a bases de dados/consultas, se existirem.
    Object.keys(zip.files).filter(n => {
      const parts = n.split('/');
      return parts.some(part =>
        part.toLowerCase() === 'connections.xml' ||
        part.toLowerCase() === 'querytables' ||
        part.toLowerCase() === 'queries'
      );
    }).forEach(n => zip.remove(n));
    // Remover referências a componentes eliminados no [Content_Types].xml.
    const types=zip.file('[Content_Types].xml');
    if(types) {
      const xml=parseXml(await types.async('text'));
      Array.from(xml.getElementsByTagName('*')).filter(el=>
        /connections|queryTables|queries/i.test(el.getAttribute('PartName')||'')
      ).forEach(el=>el.parentNode.removeChild(el));
      zip.file('[Content_Types].xml',new XMLSerializer().serializeToString(xml));
    }
  }

  async function emitDocx(alunoId) {
    if (!window.JSZip) throw new Error('A biblioteca JSZip não está disponível. Actualize a página e tente novamente.');
    if (typeof window.dbGet !== 'function' || typeof window.calcNotasCiclo !== 'function') {
      throw new Error('O módulo académico ainda não está pronto. Aguarde alguns segundos e tente novamente.');
    }
    const aluno = await window.dbGet('alunos', alunoId);
    if (!aluno) throw new Error('Aluno não encontrado na base de dados local.');
    const isEJA = aluno.classe === 'EJA2';
    if (aluno.classe !== '9' && !isEJA) throw new Error('Os modelos oficiais disponíveis são para a 9.ª Classe e o 2.º Ano EJA.');
    const data = await window.calcNotasCiclo(aluno);
    const templateUrl = TEMPLATES[aluno.classe];
    const response = await fetch(templateUrl, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Não foi possível carregar o modelo DOCX original (' + response.status + ').');
    const zip = await window.JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
    const docFile = zip.file('word/document.xml');
    if (!docFile) throw new Error('O DOCX original não contém word/document.xml.');
    const doc = parseXml(await docFile.async('text'));
    const Sv = state();
    const dados = {
      director: getStudentValue(Sv, ['dir'], '____________________'),
      conferido: getStudentValue(Sv, ['certConferido'], '____________________'),
      conferidoLabel: getStudentValue(Sv.certTextos || {}, ['labelConferido'], 'Conferido por'),
      directorLabel: getStudentValue(Sv.certTextos || {}, ['labelDir'], 'O/A Director(a)'),
      colegio: getStudentValue(Sv, ['certColegio','cab5','escola'], '____________________'),
      decreto: getStudentValue(Sv, ['certDecretoNum'], '____'),
      processo: getStudentValue(Sv, ['certProcessoNum'], getStudentValue(aluno,['processo'],'__________')),
      livro: getStudentValue(Sv, ['certLivroNum'], '__________'),
      numero: getStudentValue(Sv, ['certNum'], '____/____'),
      anoLectivo: getStudentValue(Sv, ['ano'], getStudentValue(aluno,['anoLectivo'],'____/____')),
      local: getStudentValue(Sv, ['certMunicipioEscola','pautaLocal'], '____________________'),
      dia: getStudentValue(Sv, ['pautaDia'], '__'),
      mes: getStudentValue(Sv, ['pautaMes'], '__________'),
      anoEmissao: getStudentValue(Sv, ['pautaAno'], '____')
    };
    updateBody(doc, aluno, dados, data.mGeral, isEJA);
    if (isEJA) fillTableEJA(doc, data);
    else fillTable9(doc, data);
    // Preservar integralmente a área de assinaturas do modelo DOCX oficial.
    await stripSqlAndExternalLinks(zip, doc);
    zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
    const blob = await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
    const safeName = String(aluno.nome || 'Aluno').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9_-]+/g,'_').replace(/^_+|_+$/g,'');
    const fileName = 'Certificado_' + (isEJA ? 'EJA2_' : '9Classe_') + safeName + '.docx';
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return fileName;
  }

  function injectButton() {
    const area = document.querySelector('#cert-print-area .no-print');
    if (!area || area.querySelector('#btn-exportar-certificado-docx')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-exportar-certificado-docx';
    btn.className = 'btn btn-g btn-sm';
    btn.textContent = '📄 Exportar DOCX oficial';
    area.insertBefore(btn, area.firstChild);
  }
  // Handler global chamado directamente pelo botão. Evita que listeners globais
  // de outros módulos interrompam a propagação do clique antes da delegação.
  async function handleDocxExportClick(event) {
    const btn = event && event.currentTarget
      ? event.currentTarget
      : document.getElementById('btn-exportar-certificado-docx');
    if (!btn || btn.disabled) return;
    const active = document.querySelector('#cert-lista .btn-cert.active');
    const alunoId = active && active.dataset.id;
    if (!alunoId) {
      if (window.toast) window.toast('Seleccione um aluno antes de exportar o certificado.','warning');
      return;
    }
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = '⏳ A preparar DOCX…';
    try {
      const fileName = await emitDocx(alunoId);
      if (window.toast) window.toast('Certificado DOCX gerado: ' + fileName,'success');
    } catch (error) {
      console.error('[SGE DOCX]', error);
      if (window.toast) window.toast(error.message || 'Não foi possível gerar o certificado DOCX.','error');
      else window.alert(error.message || 'Não foi possível gerar o certificado DOCX.');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }
  window.sgeExportarCertificadoDOCX = handleDocxExportClick;

  const observer = new MutationObserver(injectButton);
  function startObserver() {
    const target = document.getElementById('cert-preview');
    if (target) observer.observe(target, { childList: true, subtree: true });
    injectButton();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();

  window.exportarCertificadoDOCX = emitDocx;
  console.info('[SGE DOCX] Emissão baseada nos modelos originais preparada.');
})();