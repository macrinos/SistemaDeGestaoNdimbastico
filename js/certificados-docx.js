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

  function isAdminUser() {
    const user=window.currentUser;
    return !!user && [user.role,user.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
  }
  function isTeacherUser() {
    const user=window.currentUser||{},roles=[user.role,user.profileRole].map(role=>String(role||'').toLowerCase());
    return !roles.includes('admin')&&roles.includes('teacher');
  }
  function canAccessCertificates() {
    return isAdminUser() || (isTeacherUser() && typeof window._sgeTeacherCanAccessDirectorTab==='function' && window._sgeTeacherCanAccessDirectorTab('certificados'));
  }
  function teacherOwnsStudent(student) {
    return !isTeacherUser() || !!(student && typeof window._sgeTeacherIsDirectorOfClass==='function' && window._sgeTeacherIsDirectorOfClass(student.classe,student.turma));
  }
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
    const resolved = typeof replacement === 'function' ? replacement(match) : String(replacement == null ? '' : replacement);
    return replaceSpan(nodes, match.index, match[0].length, String(resolved));
  }
  function createTextRun(doc, sourceRun, value, bold) {
    const run = doc.createElementNS(W, 'w:r');
    const properties = sourceRun.getElementsByTagNameNS(W, 'rPr')[0];
    if (properties) run.appendChild(properties.cloneNode(true));
    if (bold) {
      let props = run.getElementsByTagNameNS(W, 'rPr')[0];
      if (!props) {
        props = doc.createElementNS(W, 'w:rPr');
        run.insertBefore(props, run.firstChild);
      }
      for (const tag of ['b', 'bCs']) {
        let mark = props.getElementsByTagNameNS(W, tag)[0];
        if (!mark) {
          mark = doc.createElementNS(W, 'w:' + tag);
          props.appendChild(mark);
        }
        mark.removeAttributeNS(W, 'val');
      }
    }
    const t = doc.createElementNS(W, 'w:t');
    t.textContent = value;
    if (/^\s|\s$/.test(value)) t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    run.appendChild(t);
    return run;
  }
  function boldExactText(paragraph, value) {
    if (!value) return false;
    const target = textNodes(paragraph).find(node => (node.textContent || '').includes(value));
    if (!target) return false;
    const sourceRun = target.parentNode;
    if (!sourceRun || sourceRun.localName !== 'r') return false;
    const runText = textNodes(sourceRun).map(node => node.textContent || '').join('');
    const start = runText.indexOf(value);
    if (start < 0) return false;
    const before = runText.slice(0, start);
    const after = runText.slice(start + value.length);
    const parent = sourceRun.parentNode;
    if (before) parent.insertBefore(createTextRun(paragraph.ownerDocument, sourceRun, before, false), sourceRun);
    parent.insertBefore(createTextRun(paragraph.ownerDocument, sourceRun, value, true), sourceRun);
    if (after) parent.insertBefore(createTextRun(paragraph.ownerDocument, sourceRun, after, false), sourceRun);
    parent.removeChild(sourceRun);
    return true;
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
    // Reutiliza o formatador oficial do módulo Certificados: "14 (catorze valores)".
    if (typeof window.numExt === 'function') return window.numExt(Number(value));
    if (typeof window.numExtensoCompleto === 'function') {
      const escrito = window.numExtensoCompleto(Number(value));
      return /^\d+\s*\(/.test(String(escrito)) ? String(escrito) : Math.round(Number(value)) + ' (' + escrito + ' valores)';
    }
    return String(Math.round(Number(value)));
  }
  function getStudentValue(a, keys, fallback) {
    for (const key of keys) {
      const v = a && a[key];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
    return fallback || '____________________';
  }
  function normalizarLocalidade(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-PT').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function artigoLocalidade(value) {
    const nome = normalizarLocalidade(value);
    const de = new Set(['benguela','luanda','namibe','zaire','cunene','moxico','malanje','cuando','cubango','cuando cubango']);
    const comDo = new Set(['lobito','balombo','bie','huambo','cuito','cubal','sumbe','porto amboim','soyo','mbanza kongo','ondjiva','menongue','luena','caxito','ndalatando','uige']);
    const da = new Set(['catumbela','ganda','huila','caconda','cacula','chibia','humpata','matala','cahama','bibala','baia farta','lunda norte','lunda sul']);
    if (de.has(nome)) return 'de';
    if (comDo.has(nome)) return 'do';
    if (da.has(nome)) return 'da';
    return /a$/.test(nome) ? 'da' : 'de';
  }
  function localidadeComPreposicao(value) {
    const nome = String(value || '').trim().replace(/^(?:do|da|de)\s+/i, '');
    if (!nome || nome === '____________________') return nome || '____________________';
    return artigoLocalidade(nome) + ' ' + nome;
  }
  function slotCertificado(disciplina) {
    const nome = normalizarLocalidade(disciplina);
    if (nome === 'lingua inglesa' || nome === 'lingua francesa' || nome === 'lingua estrangeira') return 'Língua Estrangeira';
    if (nome === 'ed fisica' || nome.includes('educacao fisica')) return 'Ed. Física';
    if (nome.includes('moral') || nome === 'emc' || nome === 'e m c') return 'E.M.C';
    if (nome.includes('visual') || nome === 'evp' || nome === 'e v p') return 'E.V.P';
    if (nome.includes('laboral') || nome.includes('empreendedorismo')) return 'Ed. Laboral';
    return String(disciplina || '').trim();
  }
  function calcularMediaFinalCiclo(data, isEJA) {
    const slotsOficiais = isEJA
      ? ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral']
      : ['Língua Portuguesa','Língua Estrangeira','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
    const acumulados = Object.create(null);
    const ciclo = data.ciclo || [];
    const limite = Number.isInteger(data.idxAtual) ? data.idxAtual : ciclo.length - 1;
    for (let ci = 0; ci <= limite; ci++) {
      const classe = ciclo[ci];
      const disciplinas = (data.disciplinasPorClasse && data.disciplinasPorClasse[classe]) || [];
      disciplinas.forEach(disc => {
        const slot = slotCertificado(disc);
        if (!slotsOficiais.includes(slot)) return;
        const valor = data.npClasse && data.npClasse[classe] && data.npClasse[classe][disc];
        if (valor === null || valor === undefined || valor === '' || !Number.isFinite(Number(valor))) return;
        (acumulados[slot] ||= []).push(Number(valor));
      });
    }
    const faltam = slotsOficiais.filter(slot => !(acumulados[slot] || []).length);
    if (faltam.length) {
      throw new Error('Não é possível calcular a Média Final do Ciclo: faltam classificações finais em ' + faltam.join(', ') + '. Verifique o Histórico Escolar antes de emitir o certificado.');
    }
    const somaMediasFinais = slotsOficiais.reduce((total, slot) => {
      const valores = acumulados[slot];
      const mediaDisciplina = Math.round(valores.reduce((a,b) => a+b, 0) / valores.length);
      return total + mediaDisciplina;
    }, 0);
    return Math.round(somaMediasFinais / slotsOficiais.length);
  }
  function limparPontuacaoProvincia(paragraph) {
    // Corrige os artefactos específicos dos dois modelos oficiais.
    replaceRegex(paragraph, /(Província\s+(?:(?:do|da|de)\s+)?[^,]*?),\s*enguela\b,?/i, match => match[1] + ',');
    replaceRegex(paragraph, /(Província\s+(?:(?:do|da|de)\s+)?[^,]*?),\s*,+/i, match => match[1] + ',');
  }
  function updateBody(doc, aluno, data) {
    const paragraphs = Array.from(doc.getElementsByTagNameNS(W, 'p'));
    const nome = getStudentValue(aluno, ['nome']);
    const pai = getStudentValue(aluno, ['pai']);
    const mae = getStudentValue(aluno, ['mae']);
    const natural = getStudentValue(aluno, ['nat', 'natural', 'naturalidade'], getStudentValue(aluno, ['mun', 'municipio']));
    const municipio = getStudentValue(aluno, ['mun', 'municipio']);
    const provincia = getStudentValue(aluno, ['prov', 'provincia']);
    const bi = getStudentValue(aluno, ['bi', 'numBI']);
    const arquivo = getStudentValue(aluno, ['biLoc', 'biArquivo', 'arquivoBI']);
    const nascimento = formatDate(aluno.dnasc);
    const biData = formatDate(aluno.biDat);
    const numeroProcesso = getStudentValue(aluno, ['processo'], '');
    const anoConclusao = String(state().ano || aluno.anoLectivo || '________________').trim();
    const mediaFinal = data && data.mGeral !== null && data.mGeral !== undefined
      ? extenso(data.mGeral) : '________';

    paragraphs.forEach(p => {
      let value = textOf(p);
      if (!value) return;
      limparPontuacaoProvincia(p);

      // Processo individual: preserva o número do processo do aluno.
      if (numeroProcesso) {
        const nodes = textNodes(p);
        const full = nodes.map(n => n.textContent || '').join('');
        const lower = full.toLocaleLowerCase();
        const marker = lower.indexOf('processo individual');
        const bookMarker = marker >= 0 ? lower.indexOf('e do livro', marker) : -1;
        if (marker >= 0 && bookMarker > marker) {
          const trecho = lower.slice(marker, bookMarker);
          const tokens = ['n.º', 'nº', 'n°', 'n.°'];
          let token = '', tokenIndex = -1;
          for (const candidate of tokens) {
            const at = trecho.indexOf(candidate);
            if (at >= 0 && (tokenIndex < 0 || at < tokenIndex)) {
              token = candidate;
              tokenIndex = at;
            }
          }
          if (tokenIndex >= 0) {
            let numberStart = marker + tokenIndex + token.length;
            while (numberStart < bookMarker && /\s/.test(full[numberStart])) numberStart++;
            let numberEnd = bookMarker;
            while (numberEnd > numberStart && /\s/.test(full[numberEnd - 1])) numberEnd--;
            if (numberEnd >= numberStart) replaceSpan(nodes, numberStart, numberEnd - numberStart, numeroProcesso);
          }
        }
      }

      // Ano lectivo de conclusão acompanha o ano lectivo activo no sistema.
      value = textOf(p);
      if (/concluiu\s+no\s+ano\s+lectivo/i.test(value)) {
        replaceRegex(p, /concluiu\s+no\s+ano\s+lectivo\s+\d{4}\s*\/\s*\d{4}/i,
          'concluiu no ano lectivo ' + anoConclusao);
      }

      // O número do registo é sempre deixado para preenchimento manual.
      value = textOf(p);
      if (/registo\s+n[.º°o]*\s*\d+/i.test(value)) {
        replaceRegex(p, /registo\s+n[.º°o]*\s*\d+/i, 'registo nº ________');
      }

      // Média Final do Ciclo no texto deve coincidir com a média da tabela.
      value = textOf(p);
      if (/média\s+final(?:\s+do\s+ciclo)?/i.test(value)) {
        replaceRegex(p, /média\s+final(?:\s+do\s+ciclo)?\s+(?:de\s*)?:?\s*\d+(?:[,.]\d+)?(?:\s*\([^)]*\))?\s+valores?/i,
          'Média Final de ' + mediaFinal);
      }

      if (!/certifica\s+que/i.test(textOf(p))) return;

      replaceRegex(p, /certifica que\s+[\s\S]*?,?\s+filho\(a\)/i,
        'certifica que ' + nome + ' filho(a)');
      boldExactText(p, nome);
      replaceRegex(p, /filho\(a\) de[\s\S]*?nascido\(a\)/i,
        'filho(a) de ' + pai + ' e de ' + mae + ', nascido(a)');
      replaceRegex(p, /nascido\(a\) aos\s+\d{2}\/\d{2}\/\d{4}/i,
        'nascido(a) aos ' + nascimento);

      // Naturalidade, município e província recebem artigos correctos em português.
      const naturalTexto = localidadeComPreposicao(natural);
      const municipioTexto = localidadeComPreposicao(municipio);
      const provinciaTexto = localidadeComPreposicao(provincia);
      replaceRegex(p,
        /natural\s+(?:(?:do|da|de)\s+)?([^,]+?)\s*,?\s+Município\s+(?:(?:do|da|de)\s+)?([^,]+?)\s*,?\s+Província\s+(?:(?:do|da|de)\s+)?([^,]+?)\s*,?/i,
        'natural ' + naturalTexto + ', Município ' + municipioTexto + ', Província ' + provinciaTexto + ',');
      // Remove o fragmento residual "enguela" que alguns modelos Word deixam
      // imediatamente depois da província de Benguela.
      if (normalizarLocalidade(provincia) === 'benguela') {
        const duplicado = /(Província\s+(?:(?:do|da|de)\s+)?Benguela\s*,)\s*enguela\b/i.exec(textOf(p));
        if (duplicado) replaceText(p, duplicado[0], duplicado[1]);
      }

      replaceRegex(p, /portador\(a\) do B\.I\.\/Passaporte nº.*?,\s*passado pelo arquivo de Identificação .*? aos .*?,/i,
        'portador(a) do B.I./Passaporte nº ' + bi + ', passado pelo arquivo de Identificação ' + arquivo + ' aos ' + biData + ',');
      limparPontuacaoProvincia(p);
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
    return value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) === 0
      ? '' : String(Math.round(Number(value)));
  }
  function finalText(mFinais, key) {
    const value = findValue(mFinais, key);
    return value === null || value === undefined || value === '' || Number(value) === 0 ? '' : extenso(value);
  }
  function markLanguage(npClasse, classCode, selectedLanguage) {
    const otherLanguage = selectedLanguage === 'Língua Francesa' ? 'Língua Inglesa' : 'Língua Francesa';
    const selectedValue = findValue(npClasse && npClasse[classCode], selectedLanguage);
    return selectedValue !== undefined && selectedValue !== null && selectedValue !== ''
      ? mark(npClasse, classCode, selectedLanguage)
      : mark(npClasse, classCode, otherLanguage);
  }
  function finalLanguageText(mFinais, selectedLanguage) {
    const slotValue = findValue(mFinais, 'Língua Estrangeira');
    if (slotValue !== undefined && slotValue !== null && slotValue !== '') {
      return finalText(mFinais, 'Língua Estrangeira');
    }
    const selectedValue = findValue(mFinais, selectedLanguage);
    if (selectedValue !== undefined && selectedValue !== null && selectedValue !== '') {
      return finalText(mFinais, selectedLanguage);
    }
    const otherLanguage = selectedLanguage === 'Língua Francesa' ? 'Língua Inglesa' : 'Língua Francesa';
    return finalText(mFinais, otherLanguage);
  }
  function linguaOpcaoDaTurma(aluno) {
    const s = state();
    const director = (s.directores || []).find(item =>
      String(item.classe) === String(aluno && aluno.classe) &&
      String(item.turma).toUpperCase() === String(aluno && aluno.turma).toUpperCase()
    );
    const raw = (director && director.lingua) || (aluno && aluno.lingua) || 'Inglês';
    return /fran[cç]/i.test(String(raw)) ? 'Língua Francesa' : 'Língua Inglesa';
  }
  function fillTable9(doc, data, linguaActiva) {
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
      const row = i + 1, originalKey = item[1];
      const isForeignLanguage = originalKey === 'Língua Inglesa' || originalKey === 'Língua Francesa';
      const inactiveLanguage = isForeignLanguage && originalKey !== linguaActiva;
      const key = isForeignLanguage ? linguaActiva : originalKey;
      setCellText(cellAt(rows,row,1), inactiveLanguage ? '--' : (isForeignLanguage ? markLanguage(data.npClasse,'7',linguaActiva) : (key ? mark(data.npClasse,'7',key) : '--')));
      setCellText(cellAt(rows,row,2), inactiveLanguage ? '--' : (isForeignLanguage ? markLanguage(data.npClasse,'8',linguaActiva) : (key ? mark(data.npClasse,'8',key) : '--')));
      setCellText(cellAt(rows,row,3), inactiveLanguage ? '--' : (isForeignLanguage ? markLanguage(data.npClasse,'9',linguaActiva) : (key ? mark(data.npClasse,'9',key) : '--')));
      setCellText(cellAt(rows,row,4), inactiveLanguage ? '--' : (isForeignLanguage ? finalLanguageText(data.mFinais,linguaActiva) : (key ? finalText(data.mFinais,key) : '--')));
    });
    const mediaCells = cellsOf(rows[15]);
    if (!mediaCells.length) throw new Error('A linha da média geral da 9.ª Classe está vazia.');
    setCellText(mediaCells[mediaCells.length - 1], extenso(data.mGeral));
  }
  function fillTableEJA(doc, data, linguaActiva) {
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
      const row = i + 1, originalKey = item[1];
      const isForeignLanguage = originalKey === 'Língua Inglesa' || originalKey === 'Língua Francesa';
      const inactiveLanguage = isForeignLanguage && originalKey !== linguaActiva;
      const key = isForeignLanguage ? linguaActiva : originalKey;
      setCellText(cellAt(rows,row,1), inactiveLanguage ? '--' : (isForeignLanguage ? markLanguage(data.npClasse,'EJA1',linguaActiva) : mark(data.npClasse,'EJA1',key)));
      setCellText(cellAt(rows,row,2), inactiveLanguage ? '--' : (isForeignLanguage ? markLanguage(data.npClasse,'EJA2',linguaActiva) : mark(data.npClasse,'EJA2',key)));
      // A coluna 4 é estrutural e permanece vazia no modelo original.
      setCellText(cellAt(rows,row,3), '');
      setCellText(cellAt(rows,row,4), inactiveLanguage ? '--' : (isForeignLanguage ? finalLanguageText(data.mFinais,linguaActiva) : finalText(data.mFinais,key)));
    });
    const mediaCells = cellsOf(rows[13]);
    if (!mediaCells.length) throw new Error('A linha da média geral EJA está vazia.');
    setCellText(mediaCells[mediaCells.length - 1], extenso(data.mGeral));
  }


  async function emitDocx(alunoId, options) {
    options = options || {};
    if (!canAccessCertificates()) throw new Error('A emissão de certificados está reservada aos Directores das respectivas turmas.');
    if (!window.JSZip) throw new Error('A biblioteca JSZip não está disponível. Actualize a página e tente novamente.');
    if (typeof window.dbGet !== 'function' || typeof window.calcNotasCiclo !== 'function') {
      throw new Error('O módulo académico ainda não está pronto. Aguarde alguns segundos e tente novamente.');
    }
    const aluno = await window.dbGet('alunos', alunoId);
    if (!aluno) throw new Error('Aluno não encontrado na base de dados local: ' + alunoId);
    if (!teacherOwnsStudent(aluno)) throw new Error('Apenas pode emitir certificados de alunos das turmas em que é Director de Turma.');
    const isEJA = aluno.classe === 'EJA2';
    if (aluno.classe !== '9' && !isEJA) throw new Error('Os modelos oficiais disponíveis são para a 9.ª Classe e o 2.º Ano EJA.');
    const data = await window.calcNotasCiclo(aluno);
    // A emissão do certificado é uma operação administrativa de consulta/visualização.
    // A situação de aprovação não bloqueia a geração do documento; as classificações
    // e médias oficiais continuam a ser calculadas e apresentadas no certificado.
    if (typeof window.calcularMediaFinalCertificado !== 'function') {
      throw new Error('O cálculo central das médias finais do certificado não está disponível. Actualize a página e tente novamente.');
    }
    const calculoMedia = window.calcularMediaFinalCertificado(data,aluno);
    // Classificações em falta contam como zero na média do ciclo.
    // Os zeros ficam ocultos nas células do certificado e não bloqueiam a emissão.
    const mediasVisiveis = Object.fromEntries(Object.entries(calculoMedia.mFinais)
      .map(([disciplina,valor])=>[disciplina,Number(valor)===0?null:valor]));
    const dataCertificado = { ...data, mFinais:mediasVisiveis, mGeral:calculoMedia.mGeral };
    const linguaActiva = linguaOpcaoDaTurma(aluno);
    const templateUrl = TEMPLATES[aluno.classe];
    const response = await fetch(templateUrl, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Não foi possível carregar o modelo DOCX original (' + response.status + ').');
    const zip = await window.JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
    const docFile = zip.file('word/document.xml');
    if (!docFile) throw new Error('O DOCX original não contém word/document.xml.');
    const doc = parseXml(await docFile.async('text'));
    updateBody(doc, aluno, dataCertificado);
    if (isEJA) fillTableEJA(doc, dataCertificado, linguaActiva);
    else fillTable9(doc, dataCertificado, linguaActiva);
    zip.file('word/document.xml', new XMLSerializer().serializeToString(doc));
    const blob = await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
    const safeName = String(aluno.nome || 'Aluno').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9_-]+/g,'_').replace(/^_+|_+$/g,'');
    const fileName = 'Certificado_' + (isEJA ? 'EJA2_' : '9Classe_') + safeName + '.docx';
    if (options.download === false) return { blob, fileName };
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

  async function exportarCertificadosLote(alunoIds) {
    if (!canAccessCertificates()) throw new Error('A emissão de certificados está reservada aos Directores das respectivas turmas.');
    if (!window.JSZip) throw new Error('A biblioteca JSZip não está disponível.');
    const ids = Array.from(new Set((alunoIds || []).map(String).filter(Boolean)));
    if (!ids.length) throw new Error('Seleccione pelo menos um aluno.');
    const pacote = new window.JSZip();
    const usados = new Set();
    for (let i = 0; i < ids.length; i++) {
      let item;
      try {
        item = await emitDocx(ids[i], { download: false });
      } catch (error) {
        throw error;
      }
      let name = item.fileName, n = 2;
      while (usados.has(name.toLowerCase())) {
        const dot = name.lastIndexOf('.');
        name = name.slice(0, dot) + '_' + n++ + name.slice(dot);
      }
      usados.add(name.toLowerCase());
      pacote.file(name, item.blob);
      if (typeof window.toast === 'function') window.toast('Certificados: ' + (i + 1) + '/' + ids.length + ' preparados.', 'info');
    }
    if (!usados.size) throw new Error('Não foi possível gerar certificados para os alunos seleccionados.');
    const blob = await pacote.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Certificados_' + new Date().toISOString().slice(0,10) + '.zip';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (typeof window.toast === 'function') {
      window.toast(usados.size+' Certificado(s) exportado(s).','success',8000);
    }
    return {count:usados.size, skipped:0, fileName:link.download};
  }
  window.sgeExportarCertificadosLote = exportarCertificadosLote;

  async function handleBatchZipClick() {
    const btn = document.getElementById('btn-certificados-zip');
    if (!btn || btn.disabled) return;
    const classe = document.getElementById('cert-cls')?.value || '';
    const turma = document.getElementById('cert-trm')?.value || '';
    if (!classe || !turma) {
      if (window.toast) window.toast('Seleccione primeiro uma classe e uma turma.','warning');
      else window.alert('Seleccione primeiro uma classe e uma turma.');
      return;
    }
    if (isTeacherUser() && !(typeof window._sgeTeacherIsDirectorOfClass==='function' && window._sgeTeacherIsDirectorOfClass(classe,turma))) {
      if (window.toast) window.toast('Só pode exportar certificados da turma em que é Director de Turma.','error');
      return;
    }
    const ids = Array.from(document.querySelectorAll('#cert-lista .cert-aluno-check:checked'))
      .map(el => el.dataset.id).filter(Boolean);
    if (!ids.length) {
      if (window.toast) window.toast('Marque os alunos cujos certificados pretende exportar.','warning');
      return;
    }
    btn.disabled = true;
    const original = btn.textContent;
    btn.textContent = '⏳ A gerar ZIP…';
    try {
      const result = await exportarCertificadosLote(ids);
      if (window.toast) window.toast(result.count + ' certificados incluídos em ' + result.fileName + '.','success');
    } catch (error) {
      console.error('[SGE DOCX lote]', error);
      if (window.toast) window.toast(error.message || 'Falha ao gerar o ZIP.','error');
      else window.alert(error.message || 'Falha ao gerar o ZIP.');
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  }
  function bindBatchButton() {
    const btn = document.getElementById('btn-certificados-zip');
    if (btn && !btn.dataset.sgeBound) {
      btn.dataset.sgeBound = '1';
      btn.addEventListener('click', handleBatchZipClick);
    }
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
    bindBatchButton();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();

  window.exportarCertificadoDOCX = emitDocx;
  console.info('[SGE DOCX] Emissão baseada nos modelos originais preparada.');
})();