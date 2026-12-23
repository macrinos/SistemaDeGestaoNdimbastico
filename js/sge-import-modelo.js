/* ============================================================================
 * sge-import-modelo.js
 * Importação de listas nominais ("RELAÇÃO NOMINAL DOS ALUNOS") com várias turmas.
 *
 * Lê um ficheiro .xlsx em que cada turma é um bloco com o cabeçalho
 *   Número (Ord. | Matrícula) | Nome | Idade | Gén. | Opção de língua | Vez | Obs.
 * e cuja Classe / Turma / Turno estão numa caixa de texto ("Classe: 7ª  Turma: A  Turno: Manhã").
 * Cada bloco passa a ser uma turma no sistema, com os respectivos alunos.
 *
 * Campos extraídos: Turma, Classe, Turno (período), Nome, Idade, Género,
 * Nº de processo (Matrícula), Opção de língua, Vez (1ª/2ª/3ª) e Obs.
 * ========================================================================== */
(function (root) {
  'use strict';

  /* ───────────────────────── 1. PARSER (puro, testável em Node) ───────────────────────── */

  var norm = function (s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  };
  var txt = function (v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); };

  function decodeXml(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function attr(tag, name) {
    var m = new RegExp('\\b' + name.replace(':', '\\:') + '="([^"]*)"').exec(tag);
    return m ? decodeXml(m[1]) : '';
  }

  function mapClasse(s) {
    var n = norm(s);
    if (!n) return '';
    if (/eja/.test(n)) return /2/.test(n) ? 'EJA2' : 'EJA1';
    var m = n.match(/(\d+)/);
    return m && ['7', '8', '9'].indexOf(m[1]) >= 0 ? m[1] : '';
  }
  function mapTurno(s) {
    var n = norm(s);
    if (/manha/.test(n)) return 'Manhã';
    if (/tarde/.test(n)) return 'Tarde';
    if (/noite|nocturno|noturno/.test(n)) return 'Noite';
    return '';
  }
  function mapLingua(s) {
    var n = norm(s);
    if (/ingl/.test(n)) return 'Inglês';
    if (/franc/.test(n)) return 'Francês';
    return '';
  }
  function mapVez(s) {
    var m = String(s == null ? '' : s).match(/(\d)/);
    return m ? m[1] + 'ª' : '';
  }
  function mapGenero(s) {
    var n = norm(s);
    if (!n) return '';
    if (n.charAt(0) === 'f') return 'F';
    if (n.charAt(0) === 'm') return 'M';
    return '';
  }

  /**
   * Procura as caixas "Classe: … Turma: … Turno: …" e a linha (1-based) onde estão ancoradas.
   * No Excel cada rótulo e cada valor é uma forma separada dentro do mesmo grupo/âncora,
   * por isso juntamos todo o texto da âncora.
   */
  function extrairCaixas(xml) {
    var out = [], seen = {}, pos = 0, FIM = ['</xdr:twoCellAnchor>', '</xdr:oneCellAnchor>', '</xdr:absoluteAnchor>'];
    for (;;) {
      var i = xml.indexOf('>Classe:', pos);
      if (i < 0) break;
      var fromIdx = xml.lastIndexOf('<xdr:from>', i);
      var fins = FIM.map(function (t) { return xml.indexOf(t, i); }).filter(function (x) { return x >= 0; });
      var end = fins.length ? Math.min.apply(null, fins) : i + 8000;
      pos = end > i ? end : i + 8;
      if (fromIdx < 0) continue;
      var rowM = /<xdr:row>(\d+)<\/xdr:row>/.exec(xml.slice(fromIdx, fromIdx + 400));
      if (!rowM) continue;
      var partes = xml.slice(fromIdx, end).match(/<a:t>[^<]*<\/a:t>/g) || [];
      var texto = decodeXml(partes.map(function (t) { return t.replace(/<\/?a:t>/g, ''); }).join(''));
      var m = /^\s*Classe:\s*(.*?)\s*Turma:\s*(.*?)\s*Turno:\s*(.*?)\s*$/i.exec(texto);
      if (!m) continue;
      if (!m[1] && !m[2] && !m[3]) continue;           // caixa-modelo vazia
      var row = parseInt(rowM[1], 10) + 1;
      var key = row + '|' + texto;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ row: row, classe: txt(m[1]), turma: txt(m[2]).toUpperCase(), turno: txt(m[3]) });
    }
    return out;
  }

  /** Para cada folha, devolve o XML do desenho associado (onde ficam as caixas de texto). */
  async function desenhosPorFolha(zip) {
    var res = {};
    var wbF = zip.file('xl/workbook.xml'), relF = zip.file('xl/_rels/workbook.xml.rels');
    if (!wbF || !relF) return res;
    var wbXml = await wbF.async('string'), relXml = await relF.async('string');
    var rels = {};
    (relXml.match(/<Relationship\b[^>]*>/g) || []).forEach(function (t) { rels[attr(t, 'Id')] = attr(t, 'Target'); });
    var sheets = wbXml.match(/<sheet\b[^>]*>/g) || [];
    for (var k = 0; k < sheets.length; k++) {
      var nome = attr(sheets[k], 'name'), target = rels[attr(sheets[k], 'r:id')];
      if (!target) continue;
      var sheetPath = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      var base = sheetPath.split('/').pop();
      var rf = zip.file('xl/worksheets/_rels/' + base + '.rels');
      if (!rf) continue;
      var sRels = await rf.async('string');
      var drawTag = (sRels.match(/<Relationship\b[^>]*>/g) || []).filter(function (t) { return /drawing/i.test(attr(t, 'Type')) && !/vml/i.test(attr(t, 'Target')); })[0];
      if (!drawTag) continue;
      var dt = attr(drawTag, 'Target');
      var dPath = dt.charAt(0) === '/' ? dt.slice(1) : 'xl/' + dt.replace(/^\.\.\//, '');
      var df = zip.file(dPath);
      if (df) res[nome] = await df.async('string');
    }
    return res;
  }

  /**
   * Lê o ficheiro e devolve { anoLectivo, blocos[], avisos[] }.
   * deps = { XLSX, JSZip }
   */
  async function lerModelo(buf, deps) {
    var XLSX = deps.XLSX, JSZip = deps.JSZip;
    var wb = XLSX.read(buf, { type: 'array' });
    var caixasPorFolha = {};
    try {
      var zip = await JSZip.loadAsync(buf);
      var desenhos = await desenhosPorFolha(zip);
      Object.keys(desenhos).forEach(function (n) { caixasPorFolha[n] = extrairCaixas(desenhos[n]); });
    } catch (e) { console.warn('[ImportModelo] Não foi possível ler as caixas de texto:', e); }

    var blocos = [], avisos = [], anoLectivo = '';

    wb.SheetNames.forEach(function (nomeFolha) {
      var ws = wb.Sheets[nomeFolha];
      if (!ws || !ws['!ref']) return;
      var rg = XLSX.utils.decode_range(ws['!ref']);
      var rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      var R = function (i) { return rg.s.r + i + 1; };           // índice do array → nº da linha Excel

      // ano lectivo e classe "de folha"
      var classeFolha = mapClasse(nomeFolha);
      for (var a = 0; a < Math.min(rows.length, 30); a++) {
        for (var c = 0; c < rows[a].length; c++) {
          var s = String(rows[a][c]);
          var ma = /ANO\s+LECTIVO\s*[:\-]?\s*(\d{4})\s*[\/\-]\s*(\d{2,4})/i.exec(s);
          if (ma && !anoLectivo) anoLectivo = ma[1] + '/' + (ma[2].length === 2 ? ma[1].slice(0, 2) + ma[2] : ma[2]);
          var mt = /TOTAL\s+(\S+)\s+CLASSE/i.exec(s);
          if (mt && !classeFolha) classeFolha = mapClasse(mt[1]);
        }
      }

      // cabeçalhos de bloco (uma linha com "Nome" e "Idade")
      var cabs = [];
      rows.forEach(function (row, i) {
        var cols = {};
        row.forEach(function (v, c) {
          var n = norm(v);
          if (!n) return;
          if (n === 'nome') cols.nome = c;
          else if (n.indexOf('idade') === 0) cols.idade = c;
          else if (n.indexOf('gen') === 0) cols.gen = c;
          else if (n.indexOf('lingua') >= 0) cols.lingua = c;
          else if (n === 'vez') cols.vez = c;
          else if (n.indexOf('obs') === 0) cols.obs = c;
          else if (n.indexOf('numero') === 0 || n.indexOf('ord') === 0) { if (cols.ord == null) cols.ord = c; }
        });
        if (cols.nome != null && cols.idade != null) {
          if (cols.ord == null) cols.ord = 0;
          cols.mat = cols.ord + 1;
          var prox = rows[i + 1] || [];
          prox.forEach(function (v, c) { var n = norm(v); if (n.indexOf('matricula') === 0 || n.indexOf('processo') === 0) cols.mat = c; });
          cabs.push({ i: i, row: R(i), cols: cols });
        }
      });
      if (!cabs.length) return;

      var caixas = caixasPorFolha[nomeFolha] || [];
      cabs.forEach(function (cab, k) {
        var fim = k + 1 < cabs.length ? cabs[k + 1].i : rows.length;
        var prevRow = k > 0 ? cabs[k - 1].row : 0;
        var caixa = null;
        caixas.forEach(function (cx) {
          if (cx.row <= cab.row && cx.row > prevRow && (!caixa || cx.row > caixa.row)) caixa = cx;
        });
        var cl = cab.cols, alunos = [];
        for (var r = cab.i + 1; r < fim; r++) {
          var row = rows[r];
          var ord = row[cl.ord], nome = txt(row[cl.nome]);
          if (!nome || !/^\d+(\.0+)?$/.test(String(ord).trim())) continue;
          var mat = row[cl.mat];
          alunos.push({
            ord: parseInt(ord, 10),
            processo: mat === '' || mat == null ? '' : txt(typeof mat === 'number' ? String(mat) : mat),
            nome: nome,
            idade: parseInt(row[cl.idade], 10) || 0,
            genero: mapGenero(row[cl.gen]),
            lingua: mapLingua(row[cl.lingua]),
            vez: mapVez(row[cl.vez]),
            obs: cl.obs != null ? txt(row[cl.obs]) : '',
            linha: R(r)
          });
        }
        alunos = ordenarComoNoExcel(alunos);
        blocos.push({
          folha: nomeFolha,
          linhaCab: cab.row,
          turma: caixa ? caixa.turma : '',
          classe: caixa ? (mapClasse(caixa.classe) || classeFolha) : classeFolha,
          turno: caixa ? (mapTurno(caixa.turno) || 'Manhã') : 'Manhã',
          caixaLida: !!caixa,
          alunos: alunos
        });
      });
    });

    // Sem caixas de texto no ficheiro → turmas atribuídas pela ordem (A, B, C…), editáveis na pré-visualização
    if (blocos.length && !blocos.some(function (b) { return b.caixaLida; })) {
      var letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      blocos.forEach(function (b, i) { b.turma = letras.charAt(i) || ''; b.assumida = true; });
      avisos.push('O ficheiro não tem a indicação "Turma:" em caixas de texto; as turmas foram atribuídas pela ordem (A, B, C…). Confirme-as na pré-visualização.');
    }
    return { anoLectivo: anoLectivo, blocos: blocos, avisos: avisos };
  }

  /**
   * A coluna "Nº/Ord." é a referência da lista. Se estiver incompleta ou com números
   * repetidos (ex.: numeração reiniciada a meio), mantém-se a ordem física das linhas.
   */
  function ordenarComoNoExcel(alunos) {
    var vistos = {};
    var unicos = alunos.every(function (a) { if (vistos[a.ord]) return false; vistos[a.ord] = 1; return true; });
    return unicos ? alunos.slice().sort(function (a, b) { return a.ord - b.ord; }) : alunos;
  }

  /**
   * Numera uma turma: primeiro os alunos do ficheiro (1..n, pela ordem do Excel), depois os
   * restantes pela ordem que já tinham. Altera os registos e devolve só os que mudaram.
   */
  function numerarTurma(turmaOrdenada, idsFicheiro) {
    var porId = {}, noFicheiro = {};
    turmaOrdenada.forEach(function (a) { porId[a.id] = a; });
    var lista = [];
    idsFicheiro.forEach(function (id) { if (porId[id] && !noFicheiro[id]) { noFicheiro[id] = 1; lista.push(porId[id]); } });
    turmaOrdenada.forEach(function (a) { if (!noFicheiro[a.id]) lista.push(a); });
    return lista.filter(function (a, i) {
      if (Number(a._ordemLista) === i + 1) return false;
      a._ordemLista = i + 1;
      return true;
    });
  }

  function normalizarProcesso(v) {
    return txt(v).toLowerCase().replace(/\s+/g, '');
  }

  // O servidor é a fonte de verdade; manter também alterações locais ainda pendentes.
  function combinarRegistosAlunos(remotos, locais) {
    var porId = new Map();
    (locais || []).forEach(function (a) {
      if (a && a.id) porId.set(String(a.id), a);
    });
    (remotos || []).forEach(function (a) {
      if (!a || !a.id) return;
      var id = String(a.id), local = porId.get(id);
      if (!local || !local._syncPending) porId.set(id, a);
    });
    return Array.from(porId.values());
  }

  // Correspondência determinística: processo exacto primeiro, depois turma/classe.
  // Uma linha repetida da mesma pessoa reutiliza o mesmo ID, em vez de criar outro aluno.
  function encontrarAlunoExistente(mesmos, f, bloco, usados) {
    var processo = normalizarProcesso(f.processo);
    if (processo) {
      var porProcesso = mesmos.filter(function (a) {
        return normalizarProcesso(a.processo) === processo;
      })[0];
      if (porProcesso) return porProcesso;

      // Não confundir um homónimo com processo diferente com o aluno importado.
      var semProcesso = mesmos.filter(function (a) { return !normalizarProcesso(a.processo); });
      var livresSemProcesso = semProcesso.filter(function (a) { return !usados[a.id]; });
      var daquiSemProcesso = livresSemProcesso.filter(function (a) {
        return a.classe === bloco.classe && a.turma === bloco.turma;
      })[0];
      if (daquiSemProcesso) return daquiSemProcesso;
      if (livresSemProcesso.length) return livresSemProcesso[0];
      if (mesmos.length) return null;
    }

    var livres = mesmos.filter(function (a) { return !usados[a.id]; });
    var daqui = livres.filter(function (a) {
      return a.classe === bloco.classe && a.turma === bloco.turma;
    })[0];
    if (daqui) return daqui;
    if (livres.length) return livres[0];
    return mesmos.length ? mesmos[0] : null;
  }

  async function carregarAlunosRemotos(anoLectivo) {
    var cloud = W._SB || {};
    var cliente = cloud._clientWrite || cloud._client ||
      (cloud.db && (cloud.db._supabaseClientWrite || cloud.db._supabaseClient));
    if (!cliente || typeof cliente.from !== 'function') {
      throw new Error('Não foi possível confirmar os alunos existentes no servidor. Verifique a ligação ao Supabase e tente novamente.');
    }
    if (W.navigator && W.navigator.onLine === false || W.__SGE_OFFLINE_MODE) {
      throw new Error('A importação exige ligação ao servidor para impedir duplicações. Ligue a Internet e tente novamente.');
    }

    var rows = [], ids = new Set(), from = 0, pageSize = 1000, maxRows = 50000;
    while (true) {
      var resposta = await cliente.from('alunos').select('id,data')
        .filter('data->>anoLectivo', 'eq', String(anoLectivo))
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);
      if (resposta.error) {
        throw new Error('Não foi possível confirmar os alunos existentes no servidor: ' + (resposta.error.message || resposta.error));
      }
      var pagina = Array.isArray(resposta.data) ? resposta.data : [];
      pagina.forEach(function (row) {
        if (!row || !row.id || !row.data || ids.has(String(row.id))) return;
        ids.add(String(row.id));
        rows.push(Object.assign({}, row.data, { id: String(row.id) }));
      });
      if (pagina.length < pageSize) break;
      from += pagina.length;
      if (rows.length >= maxRows) {
        throw new Error('A lista de alunos excede o limite de segurança da importação. Não foram feitas alterações.');
      }
    }
    return rows;
  }

  /** Estatísticas e avisos por bloco. */
  function resumirBloco(b) {
    var r = { total: b.alunos.length, M: 0, F: 0, vez: {}, lingua: {}, semProcesso: 0, semVez: 0, semGenero: 0, semLingua: 0 };
    b.alunos.forEach(function (a) {
      if (a.genero === 'M') r.M++; else if (a.genero === 'F') r.F++; else r.semGenero++;
      var v = a.vez || '1ª'; if (!a.vez) r.semVez++;
      r.vez[v] = (r.vez[v] || 0) + 1;
      var l = a.lingua || '—'; if (!a.lingua) r.semLingua++;
      r.lingua[l] = (r.lingua[l] || 0) + 1;
      if (!a.processo) r.semProcesso++;
    });
    return r;
  }

  /** Processos que aparecem mais de uma vez no ficheiro. */
  function processosRepetidos(blocos) {
    var mapa = {};
    blocos.forEach(function (b) {
      b.alunos.forEach(function (a) {
        if (!a.processo) return;
        (mapa[a.processo] = mapa[a.processo] || []).push({ turma: b.turma, nome: a.nome, ord: a.ord });
      });
    });
    return Object.keys(mapa).filter(function (k) { return mapa[k].length > 1; })
      .map(function (k) { return { processo: k, ocorrencias: mapa[k] }; });
  }

  var API = {
    norm: norm, mapClasse: mapClasse, mapTurno: mapTurno, mapLingua: mapLingua, mapVez: mapVez,
    extrairCaixas: extrairCaixas, ordenarComoNoExcel: ordenarComoNoExcel, numerarTurma: numerarTurma, lerModelo: lerModelo, resumirBloco: resumirBloco, processosRepetidos: processosRepetidos,
    normalizarProcesso: normalizarProcesso, combinarRegistosAlunos: combinarRegistosAlunos, encontrarAlunoExistente: encontrarAlunoExistente
  };

  if (typeof module === 'object' && module.exports) { module.exports = API; }
  if (!root || !root.document) return;

  /* ───────────────────────── 2. INTERFACE (só no browser) ───────────────────────── */

  var W = root, D = root.document;
  var estado = null;            // { ficheiro, anoFicheiro, blocos, avisos, existentes... }
  var A_IMPORTAR = false;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function $(id) { return D.getElementById(id); }
  function toast(m, t, d) { try { (W.toast || function () {})(m, t || 'info', d); } catch (e) { /* noop */ } }
  function anoBase(s) { var m = String(s || '').match(/(\d{4})/); return m ? m[1] : ''; }
  function nomeClasse(c) { return typeof W.cls === 'function' ? W.cls(c) : c; }

  function garantirModal() {
    if ($('mo-imp-modelo')) return;
    var m = D.createElement('div');
    m.className = 'mo';
    m.id = 'mo-imp-modelo';
    m.innerHTML =
      '<div class="mo-box" style="max-width:980px;width:96%">' +
      '<div class="mo-hd"><div class="mo-title">📑 Importar Lista de Alunos (modelo com várias turmas)</div>' +
      '<button class="mo-close" id="im-x" type="button">✕</button></div>' +
      '<div id="im-corpo"></div>' +
      '</div>';
    D.body.appendChild(m);
    var inp = D.createElement('input');
    inp.type = 'file'; inp.id = 'im-input'; inp.accept = '.xlsx,.xlsm,.xls'; inp.style.display = 'none';
    D.body.appendChild(inp);
    $('im-x').addEventListener('click', fechar);
    inp.addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) lerFicheiro(f);
    });
  }
  function fechar() { if (A_IMPORTAR) return; var m = $('mo-imp-modelo'); if (m) m.classList.remove('open'); }

  function ecraInicial() {
    estado = null;
    $('im-corpo').innerHTML =
      '<div class="alert a-in" style="margin-bottom:10px">ℹ️ Seleccione o ficheiro da <strong>Relação Nominal dos Alunos</strong> (.xlsx). ' +
      'Cada lista do ficheiro torna-se uma <strong>turma</strong> no sistema, com a Classe, o Turno, e para cada aluno: nome, nº de processo, idade, género, opção de língua e se está na 1ª, 2ª ou 3ª vez.</div>' +
      '<div class="mo-ft" style="justify-content:flex-start"><button class="btn btn-p" id="im-sel" type="button">📁 Seleccionar ficheiro</button>' +
      '<button class="btn btn-s" id="im-cancel" type="button">Cancelar</button></div>';
    $('im-sel').addEventListener('click', function () { $('im-input').click(); });
    $('im-cancel').addEventListener('click', fechar);
  }

  function abrir() {
    if (W.currentUser && W.currentUser.role === 'teacher') { toast('Apenas administradores podem importar listas.', 'error'); return; }
    garantirModal();
    ecraInicial();
    $('mo-imp-modelo').classList.add('open');
  }

  async function lerFicheiro(file) {
    if (!W.XLSX || !W.JSZip) { toast('As bibliotecas Excel ainda estão a carregar. Tente de novo dentro de instantes.', 'error'); return; }
    $('im-corpo').innerHTML = '<div style="padding:24px;text-align:center">⏳ A ler "' + esc(file.name) + '"…</div>';
    try {
      var buf = await file.arrayBuffer();
      await processarBuffer(buf, file.name);
    } catch (e) {
      console.error('[ImportModelo]', e);
      $('im-corpo').innerHTML = '<div class="alert a-wa">❌ Não foi possível ler o ficheiro: ' + esc(e.message) + '</div>' +
        '<div class="mo-ft"><button class="btn btn-s" id="im-voltar" type="button">Voltar</button></div>';
      $('im-voltar').addEventListener('click', ecraInicial);
    }
  }

  async function processarBuffer(buf, nome) {
    var r = await lerModelo(buf, { XLSX: W.XLSX, JSZip: W.JSZip });
    if (!r.blocos.length) throw new Error('Não encontrei nenhuma lista de alunos (cabeçalho com "Nome" e "Idade").');
    estado = { ficheiro: nome || '', anoFicheiro: r.anoLectivo, blocos: r.blocos, avisos: r.avisos };
    estado.blocos.forEach(function (b) { b.usar = true; });
    renderPrevia();
  }

  function selectHtml(id, opcoes, valor) {
    return '<select class="fc" data-k="' + id + '" style="padding:3px 6px;min-width:64px">' +
      opcoes.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(valor) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
  }

  function problemasBlocos() {
    var TUR = W.TURMAS || [], CL = W.CLASSES_LIST || [];
    var usadas = {}, erros = [];
    estado.blocos.forEach(function (b, i) {
      b.erro = '';
      if (!b.usar) return;
      if (!b.turma || TUR.indexOf(b.turma) < 0) b.erro = 'Turma "' + (b.turma || '?') + '" não existe no sistema';
      else if (!b.classe || CL.indexOf(b.classe) < 0) b.erro = 'Classe não reconhecida';
      else {
        var k = b.classe + '|' + b.turma;
        if (usadas[k] != null) b.erro = 'Repetida: mesma classe e turma do bloco ' + (usadas[k] + 1);
        else usadas[k] = i;
      }
      if (b.erro) erros.push(b.erro);
    });
    return erros;
  }

  function renderPrevia() {
    var S = W.S || {}, TUR = W.TURMAS || [], CL = W.CLASSES_LIST || [];
    var blocos = estado.blocos;
    var totalAlunos = blocos.reduce(function (n, b) { return n + (b.usar ? b.alunos.length : 0); }, 0);
    var nTurmas = blocos.filter(function (b) { return b.usar; }).length;
    var repet = processosRepetidos(blocos);
    var semProc = blocos.reduce(function (n, b) { return n + resumirBloco(b).semProcesso; }, 0);
    var anoDif = estado.anoFicheiro && anoBase(estado.anoFicheiro) !== anoBase(S.ano);
    var erros = problemasBlocos();

    var h = '';
    h += '<div style="font-size:12px;margin-bottom:8px">📄 <strong>' + esc(estado.ficheiro) + '</strong> · ' + blocos.length + ' lista(s) · ' +
      '<strong>' + totalAlunos + '</strong> alunos a importar · Ano lectivo do ficheiro: <strong>' + esc(estado.anoFicheiro || '—') + '</strong> · Ano activo no sistema: <strong>' + esc(S.ano || '—') + '</strong></div>';

    if (anoDif) {
      h += '<div class="alert a-wa" style="margin-bottom:8px">⚠️ O ano lectivo do ficheiro (<strong>' + esc(estado.anoFicheiro) + '</strong>) é diferente do ano activo (<strong>' + esc(S.ano) + '</strong>). ' +
        'Os alunos serão guardados no ano activo. Se quer importar para ' + esc(estado.anoFicheiro) + ', altere primeiro o <em>Ano Lectivo Activo</em> em Definições da Escola.<br>' +
        '<label style="cursor:pointer"><input type="checkbox" id="im-ano-ok"> Entendo, importar para o ano activo (' + esc(S.ano) + ')</label></div>';
    }
    (estado.avisos || []).forEach(function (a) { h += '<div class="alert a-wa" style="margin-bottom:8px">⚠️ ' + esc(a) + '</div>'; });
    if (semProc) {
      h += '<div class="alert a-in" style="margin-bottom:8px">ℹ️ <strong>' + semProc + '</strong> aluno(s) não têm nº de processo (Matrícula) no ficheiro. ' +
        '<label style="cursor:pointer"><input type="checkbox" id="im-gerar"> Gerar nº de processo automático para eles</label> ' +
        '<span style="opacity:.8">(se não marcar, ficam sem nº de processo)</span></div>';
    }
    if (repet.length) {
      h += '<div class="alert a-wa" style="margin-bottom:8px">⚠️ <strong>' + repet.length + '</strong> nº(s) de processo aparecem em mais de um aluno no ficheiro: ' +
        repet.slice(0, 12).map(function (r) { return esc(r.processo) + ' (' + r.ocorrencias.map(function (o) { return 'Turma ' + esc(o.turma || '?'); }).join(' e ') + ')'; }).join('; ') +
        (repet.length > 12 ? '…' : '') + '. Serão importados como estão; convém verificar.</div>';
    }

    h += '<div class="fg" style="max-width:360px;margin-bottom:8px"><label class="fl">Se o aluno já existir no sistema (mesmo nome)</label>' +
      '<select class="fc" id="im-exist"><option value="ignorar">Ignorar (não alterar)</option><option value="actualizar">Actualizar turma, classe, língua, vez e processo</option></select></div>';

    h += '<div style="overflow-x:auto;max-height:46vh;overflow-y:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">' +
      '<thead><tr style="text-align:left;position:sticky;top:0;background:var(--bg2,#1e2433)">' +
      '<th style="padding:4px"></th><th>Turma</th><th>Classe</th><th>Turno</th><th>Alunos</th><th>M / F</th><th>1ª / 2ª / 3ª vez</th><th>Língua</th><th>Estado</th></tr></thead><tbody>';
    blocos.forEach(function (b, i) {
      var r = resumirBloco(b);
      var lg = Object.keys(r.lingua).map(function (k) { return k + ' ' + r.lingua[k]; }).join(' · ');
      h += '<tr data-i="' + i + '" style="border-top:1px solid rgba(128,128,128,.25)">' +
        '<td style="padding:4px"><input type="checkbox" data-k="usar"' + (b.usar ? ' checked' : '') + '></td>' +
        '<td>' + selectHtml('turma', [['', '—']].concat(TUR.map(function (t) { return [t, 'Turma ' + t]; })), b.turma) + '</td>' +
        '<td>' + selectHtml('classe', [['', '—']].concat(CL.map(function (c) { return [c, nomeClasse(c)]; })), b.classe) + '</td>' +
        '<td>' + selectHtml('turno', [['Manhã', 'Manhã'], ['Tarde', 'Tarde'], ['Noite', 'Noite']], b.turno) + '</td>' +
        '<td><strong>' + r.total + '</strong></td><td>' + r.M + ' / ' + r.F + '</td>' +
        '<td>' + (r.vez['1ª'] || 0) + ' / ' + (r.vez['2ª'] || 0) + ' / ' + (r.vez['3ª'] || 0) + '</td>' +
        '<td>' + esc(lg) + '</td>' +
        '<td data-estado="' + i + '">' + (b.erro ? '<span style="color:#ef4444">' + esc(b.erro) + '</span>' : (b.usar ? '✅' : '—')) + '</td></tr>' +
        '<tr><td></td><td colspan="8" style="padding:0 0 6px 0"><details data-d="' + i + '"><summary style="cursor:pointer;font-size:11px;opacity:.85">ver alunos da lista ' + (i + 1) + '</summary><div data-lista="' + i + '"></div></details></td></tr>';
    });
    h += '</tbody></table></div>';

    h += '<div id="im-prog" style="display:none;margin:8px 0"><progress id="im-bar" max="100" value="0" style="width:100%"></progress><div id="im-prog-t" style="font-size:11px"></div></div>';
    var totalTodas = blocos.reduce(function (n, b) { return n + b.alunos.length; }, 0);
    h += '<div class="mo-ft" style="flex-wrap:wrap"><button class="btn btn-s" id="im-outro" type="button">📁 Outro ficheiro</button>' +
      '<button class="btn btn-s" id="im-cancel" type="button">Cancelar</button>' +
      '<button class="btn btn-p" id="im-go" type="button">✅ Importar listas seleccionadas</button>' +
      '<button class="btn btn-p" id="im-go-all" type="button">📚 Importar todas as listas (' + blocos.length + ' · ' + totalTodas + ' alunos)</button></div>';
    $('im-corpo').innerHTML = h;

    $('im-outro').addEventListener('click', function () { $('im-input').click(); });
    $('im-cancel').addEventListener('click', fechar);
    $('im-go').addEventListener('click', executar);
    $('im-go-all').addEventListener('click', function () {
      estado.blocos.forEach(function (b) { b.usar = true; });
      if (problemasBlocos().length) {
        renderPrevia();
        toast('Não é possível importar todas as listas: existem classes/turmas inválidas ou repetidas. Corrija os blocos assinalados.', 'warning', 7000);
        return;
      }
      executar();
    });
    var tb = $('im-corpo').querySelector('tbody');
    tb.addEventListener('change', onAlterar);
    tb.addEventListener('toggle', onToggle, true);
    actualizarBotao();
  }

  function onAlterar(e) {
    var tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    var b = estado.blocos[parseInt(tr.getAttribute('data-i'), 10)];
    var k = e.target.getAttribute('data-k');
    if (k === 'usar') b.usar = e.target.checked;
    else if (k) b[k] = e.target.value;
    problemasBlocos();
    estado.blocos.forEach(function (bb, i) {
      var td = $('im-corpo').querySelector('[data-estado="' + i + '"]');
      if (td) td.innerHTML = bb.erro ? '<span style="color:#ef4444">' + esc(bb.erro) + '</span>' : (bb.usar ? '✅' : '—');
    });
    actualizarBotao();
  }

  function onToggle(e) {
    var d = e.target;
    if (!d || !d.matches || !d.matches('details[data-d]') || !d.open) return;
    var i = parseInt(d.getAttribute('data-d'), 10), box = d.querySelector('[data-lista]');
    if (box.getAttribute('data-ok')) return;
    box.setAttribute('data-ok', '1');
    var b = estado.blocos[i];
    box.innerHTML = '<table style="width:100%;font-size:11px;border-collapse:collapse"><thead><tr style="text-align:left"><th>Nº</th><th>Processo</th><th>Nome</th><th>Idade</th><th>Gén.</th><th>Língua</th><th>Vez</th><th>Obs.</th></tr></thead><tbody>' +
      b.alunos.map(function (a) {
        return '<tr style="border-top:1px solid rgba(128,128,128,.15)"><td>' + a.ord + '</td><td>' + (a.processo ? esc(a.processo) : '<em style="opacity:.6">—</em>') + '</td><td>' + esc(a.nome) + '</td><td>' + (a.idade || '') + '</td><td>' + esc(a.genero) + '</td><td>' + esc(a.lingua) + '</td><td>' + esc(a.vez || '1ª') + '</td><td>' + esc(a.obs) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function actualizarBotao() {
    var go = $('im-go'); if (!go) return;
    var ativos = estado.blocos.filter(function (b) { return b.usar; });
    var temErro = ativos.some(function (b) { return b.erro; });
    var anoOk = $('im-ano-ok'); var precisaAno = !!anoOk && !anoOk.checked;
    var n = ativos.reduce(function (s, b) { return s + b.alunos.length; }, 0);
    go.textContent = '✅ Importar listas seleccionadas (' + n + ' alunos / ' + ativos.length + ' turmas)';
    go.disabled = !ativos.length || temErro || precisaAno;

    var goAll = $('im-go-all');
    if (goAll) {
      var seleccaoAnterior = estado.blocos.map(function (b) { return b.usar; });
      estado.blocos.forEach(function (b) { b.usar = true; });
      var todosValidos = problemasBlocos().length === 0;
      estado.blocos.forEach(function (b, i) { b.usar = seleccaoAnterior[i]; });
      problemasBlocos();
      var totalTodas = estado.blocos.reduce(function (s, b) { return s + b.alunos.length; }, 0);
      goAll.textContent = '📚 Importar todas as listas (' + estado.blocos.length + ' · ' + totalTodas + ' alunos)';
      goAll.disabled = !estado.blocos.length || !todosValidos || precisaAno;
    }
    if (anoOk && !anoOk._ligado) { anoOk._ligado = true; anoOk.addEventListener('change', actualizarBotao); }
  }

  function aguardar() { return new Promise(function (r) { setTimeout(r, 0); }); }

  async function executar() {
    if (A_IMPORTAR) return;
    var ativos = estado.blocos.filter(function (b) { return b.usar; });
    if (!ativos.length || problemasBlocos().length) return;
    A_IMPORTAR = true;
    var go = $('im-go'); go.disabled = true;
    ['im-outro', 'im-cancel'].forEach(function (id) { var e = $(id); if (e) e.disabled = true; });
    $('im-prog').style.display = 'block';

    var S = W.S, modo = $('im-exist').value, gerar = !!($('im-gerar') && $('im-gerar').checked);
    var total = ativos.reduce(function (n, b) { return n + b.alunos.length; }, 0), feito = 0;
    var rel = { criados: 0, actualizados: 0, ignorados: 0, sincronizados: 0, reordenados: 0, noutraTurma: 0, procGerados: 0, semProc: 0, porTurma: [] };
    var registosParaSupabase = [];
    try {
      if (typeof W.ensureDB !== 'function') throw new Error('A inicialização da base de dados não está disponível. Actualize a página.');
      await W.ensureDB();
      if (W._invalidarCache) W._invalidarCache('alunos');
      // Não confiar apenas na IndexedDB: pode estar desactualizada ou incompleta.
      // Consultar primeiro a lista remota e conciliá-la com alterações locais pendentes.
      var remotos = await carregarAlunosRemotos(S.ano);
      var locais = await W.getAllAlunosAno();
      var existentes = combinarRegistosAlunos(remotos, locais);
      var porNome = {};
      existentes.forEach(function (a) { (porNome[norm(a.nome)] = porNome[norm(a.nome)] || []).push(a); });
      var usados = {}, ordemTurmas = [];
      var masterPorNome = {};
      existentes.forEach(function (a) { if (a.masterId) masterPorNome[norm(a.nome)] = a.masterId; });
      var agora = Date.now(), ano = new Date().getFullYear();

      for (var bi = 0; bi < ativos.length; bi++) {
        var b = ativos[bi], t = { classe: b.classe, turma: b.turma, criados: 0, actualizados: 0, ignorados: 0 };
        var ot0 = { classe: b.classe, turma: b.turma, ids: [] };
        ordemTurmas.push(ot0);
        for (var ai = 0; ai < b.alunos.length; ai++) {
          var f = b.alunos[ai], nk = norm(f.nome);
          // O mesmo aluno pode já existir no servidor mesmo que ainda não esteja na cache local.
          var mesmos = porNome[nk] || [];
          var ex = encontrarAlunoExistente(mesmos, f, b, usados);
          var homonimo = !ex && mesmos.length > 0;
          var vez = f.vez || '1ª', repetente = vez !== '1ª';
          var processo = f.processo;
          if (ex) {
            if (modo === 'actualizar') {
              ex.classe = b.classe; ex.turma = b.turma; ex.periodo = b.turno;
              if (f.lingua) ex.lingua = f.lingua;
              ex.vez = vez; ex.repetente = repetente;
              if (processo) ex.processo = processo;
              if (f.obs) ex.obs = f.obs;
              ex._updatedAt = Date.now();
              await W.dbPut('alunos', ex); registosParaSupabase.push(ex);
              t.actualizados++; rel.actualizados++;
            } else {
              // Garantir que um registo encontrado apenas no servidor também fica disponível localmente.
              if (!ex._syncPending && typeof W.dbPutRemote === 'function') {
                await W.dbPutRemote('alunos', ex);
              }
              t.ignorados++; rel.ignorados++;
            }
            usados[ex.id] = 1;
            if (ex.classe === b.classe && ex.turma === b.turma) ot0.ids.push(ex.id);
            else rel.noutraTurma++;
          } else {
            if (!processo) {
              if (gerar) { processo = await W.gerarProc(); rel.procGerados++; } else rel.semProc++;
            }
            var obj = {
              id: W.uid(), processo: processo || '', nome: f.nome, sexo: f.genero || (W._detectarSexo ? (W._detectarSexo(f.nome) || 'M') : 'M'),
              dnasc: f.idade ? String(ano - f.idade) + '-01-01' : '', idadeFicheiro: f.idade || 0,
              pai: '', mae: '', enc: '', tel: '', email: '', nat: '', mun: '', prov: '', bi: '', biLoc: '', biDat: '',
              classe: b.classe, turma: b.turma, periodo: b.turno, lingua: f.lingua || '', vez: vez, repetente: repetente, obs: f.obs || '',
              foto: '', anoLectivo: S.ano, masterId: (!homonimo && masterPorNome[nk]) || W.uid(),
              ordemOriginal: f.ord, _ordemLista: ot0.ids.length + 1,
              criadoEm: new Date().toISOString(), _updatedAt: agora
            };
            await W.dbPut('alunos', obj); registosParaSupabase.push(obj);
            (porNome[nk] = porNome[nk] || []).push(obj);
            existentes.push(obj);
            usados[obj.id] = 1; ot0.ids.push(obj.id);
            t.criados++; rel.criados++;
          }
          feito++;
          if (feito % 25 === 0 || feito === total) {
            $('im-bar').value = Math.round(feito * 100 / total);
            $('im-prog-t').textContent = feito + ' / ' + total + ' alunos…';
            await aguardar();
          }
        }
        rel.porTurma.push(t);
      }
      // Gravar a ordem do Excel: é esta numeração que todas as listas e mapas seguem.
      if (W._invalidarCache) W._invalidarCache('alunos');
      // A ordenação usa a lista completa confirmada no servidor, mais os novos/pêndentes locais.
      var actuais = existentes;
      for (var oi = 0; oi < ordemTurmas.length; oi++) {
        var ot = ordemTurmas[oi];
        var daTurma = actuais.filter(function (a) { return a.classe === ot.classe && a.turma === ot.turma && a.anoLectivo === S.ano; });
        var mudados = numerarTurma(W.sgeOrdenarAlunosPorLista(daTurma), ot.ids);
        for (var mi = 0; mi < mudados.length; mi++) {
          mudados[mi]._updatedAt = Date.now();
          await W.dbPut('alunos', mudados[mi]); registosParaSupabase.push(mudados[mi]);
          rel.reordenados++;
        }
      }

      // A IndexedDB é apenas a cópia local. Confirmar também o upsert na tabela
      // central public.alunos antes de declarar a importação concluída.
      if (registosParaSupabase.length) {
        // Deduplicar por ID: um aluno repetido no ficheiro só pode surgir uma vez no mesmo upsert.
        var mapaSupabase = new Map();
        registosParaSupabase.forEach(function (aluno) { mapaSupabase.set(aluno.id, aluno); });
        registosParaSupabase = Array.from(mapaSupabase.values());
        var cloud = W._SB;
        if (!cloud || !cloud.writeBatch || !cloud.doc || !cloud.collection) {
          throw new Error('Supabase indisponível. Os alunos ficaram guardados localmente; volte a sincronizar quando a ligação estiver activa.');
        }
        try {
          for (var si = 0; si < registosParaSupabase.length; si += 100) {
            var lote = registosParaSupabase.slice(si, si + 100);
            var batch = cloud.writeBatch();
            lote.forEach(function (aluno) {
              batch.set(cloud.doc(cloud.collection(cloud.db, 'alunos'), aluno.id), aluno);
            });
            await batch.commit();
          }
          rel.sincronizados = registosParaSupabase.length;
        } catch (cloudError) {
          // Preservar a fila de recuperação: nenhum registo local é descartado.
          for (var pi = 0; pi < registosParaSupabase.length; pi++) {
            var pendente = Object.assign({}, registosParaSupabase[pi], { _syncPending: true });
            await W.dbPut('alunos', pendente);
          }
          throw new Error('Falha ao gravar os alunos no Supabase: ' + (cloudError.message || cloudError) + '. Os registos foram preservados localmente para nova sincronização.');
        }
      }
      if (W._invalidarCache) W._invalidarCache('alunos');
      if (W.scheduleAutoSync) W.scheduleAutoSync();
      if (W.logAction) W.logAction('matricula', 'alunos', 'Importação de lista (modelo): ' + rel.criados + ' alunos criados, ' + rel.actualizados + ' actualizados, ' + rel.ignorados + ' ignorados em ' + ativos.length + ' turma(s) — ' + estado.ficheiro);
      if (W.loadAlunos) await W.loadAlunos();
      if (W.loadDash) await W.loadDash();
      if (W.document && W.document.querySelector('#tab-minipautas.active') && W.loadMP) await W.loadMP();
      A_IMPORTAR = false;
      mostrarRelatorio(rel);
      toast('✅ ' + rel.criados + ' novos alunos; ' + (rel.sincronizados || 0) + ' registos confirmados no Supabase.', 'success', 7000);
    } catch (e) {
      A_IMPORTAR = false;
      console.error('[ImportModelo]', e);
      toast('Erro na importação: ' + e.message, 'error', 8000);
      ['im-outro', 'im-cancel'].forEach(function (id) { var el = $(id); if (el) el.disabled = false; });
      go.disabled = false;
    }
  }

  function mostrarRelatorio(rel) {
    var h = '<div class="alert a-in" style="margin-bottom:8px">✅ Importação concluída: <strong>' + rel.criados + '</strong> criados · ' + rel.actualizados + ' actualizados · ' + rel.ignorados + ' já existentes' + ' · ' + (rel.sincronizados || 0) + ' enviados/confirmados no Supabase' +
      (rel.reordenados ? ' · ordem do Excel aplicada' : '') +
      (rel.noutraTurma ? ' · <strong>' + rel.noutraTurma + '</strong> já existem noutra turma (para os mover, importe com "Actualizar")' : '') +
      (rel.procGerados ? ' · ' + rel.procGerados + ' processos gerados' : '') + (rel.semProc ? ' · ' + rel.semProc + ' sem nº de processo' : '') + '.</div>' +
      '<table style="width:100%;font-size:12px;border-collapse:collapse"><thead><tr style="text-align:left"><th>Classe</th><th>Turma</th><th>Criados</th><th>Actualizados</th><th>Ignorados</th></tr></thead><tbody>' +
      rel.porTurma.map(function (t) { return '<tr style="border-top:1px solid rgba(128,128,128,.25)"><td>' + esc(nomeClasse(t.classe)) + '</td><td>Turma ' + esc(t.turma) + '</td><td>' + t.criados + '</td><td>' + t.actualizados + '</td><td>' + t.ignorados + '</td></tr>'; }).join('') +
      '</tbody></table><div class="mo-ft"><button class="btn btn-p" id="im-fim" type="button">Fechar</button></div>';
    $('im-corpo').innerHTML = h;
    $('im-fim').addEventListener('click', fechar);
  }

  function ligarBotao() {
    var b = $('btn-imp-modelo');
    if (b && !b._ligado) { b._ligado = true; b.addEventListener('click', abrir); }
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', ligarBotao); else ligarBotao();
  W.addEventListener('load', ligarBotao);

  W.SGEImportModelo = Object.assign({ abrir: abrir, _processarBuffer: processarBuffer, _estado: function () { return estado; }, _executar: executar }, API);
})(typeof window !== 'undefined' ? window : null);
