(function () {
  'use strict';

  const STORE_KEY = 'mapa_financeiro_';
  const $ = id => document.getElementById(id);
  let currentRecord = null;
  let currentStudents = [];
  let busy = false;

  function yearKey() {
    const year = String(window.S && window.S.ano || '').trim();
    if (!year) throw new Error('O ano lectivo activo não está definido.');
    return year;
  }
  function recordId(year) {
    return STORE_KEY + String(year).replace(/[^a-zA-Z0-9_-]/g, '_');
  }
  function normalizeName(value) {
    return String(value == null ? '' : value).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  }
  function normalizeProcess(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function paidStatus(value) {
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    if (['✓', '✔', '☑'].includes(raw)) return true;
    const status = normalizeName(raw);
    return ['paga', 'pago', 'sim', '1', 'true'].includes(status);
  }
  function validDateParts(year, month, day) {
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return date.getUTCFullYear() === Number(year) &&
      date.getUTCMonth() === Number(month) - 1 &&
      date.getUTCDate() === Number(day);
  }
  function formatDateParts(year, month, day) {
    if (!validDateParts(year, month, day)) return null;
    return String(year) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  }
  function parseDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return formatDateParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }
    if (typeof value === 'number' && window.XLSX && window.XLSX.SSF && typeof window.XLSX.SSF.parse_date_code === 'function') {
      const parts = window.XLSX.SSF.parse_date_code(value);
      if (parts && parts.y && parts.m && parts.d) return formatDateParts(parts.y, parts.m, parts.d);
    }
    const raw = String(value == null ? '' : value).trim();
    if (!raw) return null;
    let match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
    if (match) return formatDateParts(match[3], match[2], match[1]);
    match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw);
    if (match) return formatDateParts(match[1], match[2], match[3]);
    return null;
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }
  function detectClassCode(value) {
    const raw = String(value == null ? '' : value);
    if (/(?:eja\s*1|1\s*[ºo]?\s*(?:ano\s*)?eja)/i.test(raw)) return 'EJA1';
    if (/(?:eja\s*2|2\s*[ºo]?\s*(?:ano\s*)?eja)/i.test(raw)) return 'EJA2';
    // O ordinal do trimestre não pode ser confundido com o ordinal da classe.
    const withoutQuarter = raw.replace(/\b\d{1,2}\s*[ºo]\s*(?:trimestre|tri|t)\b/gi, ' ');
    const match = /(?:^|[^\d])(\d{1,2})\s*[ªº]/i.exec(withoutQuarter);
    return match ? String(Number(match[1])) : null;
  }
  function isHeader(row, previous) {
    return normalizeName(previous && previous[2]) === 'nome' &&
      normalizeName(row && row[1]) === 'matricula' &&
      normalizeName(row && row[3]) === 'situacao' &&
      normalizeName(row && row[4]) === 'data' &&
      normalizeName(row && row[5]) === 'situacao' &&
      normalizeName(row && row[6]) === 'data' &&
      normalizeName(row && row[7]) === 'situacao' &&
      normalizeName(row && row[8]) === 'data';
  }
  function extractPaymentRows(workbook, trimestre) {
    const rows = [];
    const offset = 3 + (Number(trimestre) - 1) * 2;
    for (const sheetName of workbook.SheetNames || []) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null });
      let inRoster = false;
      for (let index = 0; index < matrix.length; index++) {
        const row = matrix[index] || [];
        if (isHeader(row, matrix[index - 1])) { inRoster = true; continue; }
        if (!inRoster) continue;
        const name = String(row[2] == null ? '' : row[2]).trim();
        if (!name) {
          if (row.slice(0, 9).every(value => value == null || String(value).trim() === '')) inRoster = false;
          continue;
        }
        rows.push({
          sheet: sheetName,
          row: index + 1,
          process: String(row[1] == null ? '' : row[1]).trim(),
          name,
          status: row[offset],
          date: row[offset + 1]
        });
      }
    }
    return rows;
  }
  function tokenHasSingleTypo(left, right) {
    if (left === right) return false;
    if (Math.abs(left.length - right.length) > 1 || Math.min(left.length, right.length) < 4) return false;
    let i = 0, j = 0, edits = 0;
    while (i < left.length && j < right.length) {
      if (left[i] === right[j]) { i++; j++; continue; }
      edits++;
      if (edits > 1) return false;
      if (left.length > right.length) i++;
      else if (right.length > left.length) j++;
      else { i++; j++; }
    }
    if (i < left.length || j < right.length) edits++;
    return edits === 1;
  }
  function compareStudentNames(sourceName, studentName) {
    const source = normalizeName(sourceName).split(' ').filter(Boolean);
    const target = normalizeName(studentName).split(' ').filter(Boolean);
    if (!source.length || source.length !== target.length) return null;
    if (source.every((token, index) => token === target[index])) return 'exact';
    let typoCount = 0;
    for (let i = 0; i < source.length; i++) {
      if (source[i] === target[i]) continue;
      if (!tokenHasSingleTypo(source[i], target[i])) return null;
      typoCount++;
      if (typoCount > 1) return null;
    }
    return typoCount === 1 ? 'fuzzy' : null;
  }
  function matchStudent(source, students) {
    const list = Array.isArray(students) ? students : [];
    const nameMatches = list.map(student => ({
      student,
      quality: compareStudentNames(source && source.name, student && student.nome)
    })).filter(item => item.quality);
    const exact = nameMatches.filter(item => item.quality === 'exact');
    const candidates = exact.length ? exact : nameMatches;
    const sourceProcess = normalizeProcess(source && source.process);
    if (sourceProcess) {
      const processMatches = list.filter(student => normalizeProcess(student && student.processo) === sourceProcess);
      if (processMatches.length > 1) return { student: null, reason: 'O número de matrícula/processo corresponde a mais de um aluno' };
      if (processMatches.length === 1) {
        const confirmed = processMatches[0];
        const quality = compareStudentNames(source && source.name, confirmed && confirmed.nome);
        if (!quality) return { student: null, reason: 'O processo corresponde, mas o nome é demasiado diferente do nome oficial' };
        return { student: confirmed, reason: quality === 'fuzzy' ? 'Nome associado com tolerância a um erro ortográfico e processo confirmado' : '' };
      }
      if (!candidates.length) return { student: null, reason: 'Nome não encontrado na lista oficial e matrícula/processo sem correspondência' };
      return { student: null, reason: 'O nome corresponde, mas o número de matrícula/processo é diferente' };
    }
    if (candidates.length === 1) {
      return {
        student: candidates[0].student,
        reason: candidates[0].quality === 'fuzzy'
          ? 'Nome associado com tolerância a um erro ortográfico; ficheiro sem matrícula para confirmação'
          : 'Nome único; ficheiro sem matrícula para confirmação'
      };
    }
    if (candidates.length > 1) return { student: null, reason: 'Nome repetido ou correspondência aproximada ambígua; matrícula necessária' };
    return { student: null, reason: 'Nome não encontrado na lista oficial' };
  }
  async function readRecord(force) {
    const year = yearKey();
    const id = recordId(year);
    if (!force && currentRecord && currentRecord.id === id) return currentRecord;
    const record = typeof window.dbGet === 'function' ? await window.dbGet('cfg', id) : null;
    currentRecord = record && typeof record === 'object'
      ? record
      : { id, k: id, anoLectivo: year, pagamentos: {} };
    if (!currentRecord.pagamentos || typeof currentRecord.pagamentos !== 'object') currentRecord.pagamentos = {};
    return currentRecord;
  }
  function getPayment(studentId, trimestre, record) {
    const data = record || currentRecord;
    const student = data && data.pagamentos && data.pagamentos[String(studentId)];
    return student && student[String(Number(trimestre))] || { pago: false, data: null };
  }
  async function filterPaidStudents(students, trimestre) {
    const tri = Number(trimestre);
    if (![1, 2, 3].includes(tri)) throw new Error('O trimestre seleccionado não é válido.');
    yearKey();
    let record;
    try {
      record = await readRecord(true);
    } catch (error) {
      console.warn('[SGE Mapa Financeiro] Não foi possível ler os pagamentos; a pauta será exportada com as classificações ocultas:', error);
      return [];
    }
    if (!record.lastImport || !record.updatedAt) {
      console.warn('[SGE Mapa Financeiro] Ainda não existe mapa financeiro importado; a pauta será exportada com as classificações ocultas.');
      return [];
    }
    return (Array.isArray(students) ? students : []).filter(student => getPayment(student.id, tri, record).pago === true);
  }
  function canExport(kind) {
    const user = window.currentUser || null;
    if (user && user.role === 'admin') return true;
    if (!user || user.role !== 'teacher') return false;
    const key = kind === 'vetada' ? 'sge_adm_pautas_vetadas' : 'sge_adm_pautas_normais';
    try {
      const raw = localStorage.getItem(window._sgeProjectStorageKey(key));
      return raw == null ? kind !== 'vetada' : raw === 'true';
    } catch (_) { return kind !== 'vetada'; }
  }
  function refreshTurmas() {
    const cls = $('mf-cls'), turma = $('mf-trm');
    if (!cls || !turma) return;
    const selected = turma.value;
    const turmas = [...new Set(currentStudents.filter(a => !cls.value || String(a.classe) === cls.value)
      .map(a => String(a.turma || '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }));
    turma.innerHTML = '<option value="">Todas as turmas</option>' + turmas.map(value =>
      '<option value="' + escapeHtml(value) + '">' + escapeHtml(value) + '</option>').join('');
    if (turmas.includes(selected)) turma.value = selected;
  }
  async function render() {
    if (!currentStudents.length && typeof window.getAllAlunosAno === 'function') currentStudents = await window.getAllAlunosAno();
    const cls = $('mf-cls')?.value || '';
    const turma = $('mf-trm')?.value || '';
    const tri = Number($('mf-tri')?.value || 1);
    const record = await readRecord(true);
    const students = currentStudents.filter(student =>
      (!cls || String(student.classe) === cls) && (!turma || String(student.turma) === turma));
    const orderedStudents = typeof window.sgeOrdenarAlunosPorLista === 'function'
      ? window.sgeOrdenarAlunosPorLista(students) : students;
    const paid = orderedStudents.filter(student => getPayment(student.id, tri, record).pago).length;
    const summary = $('mf-summary');
    if (summary) summary.textContent = students.length + ' aluno(s) · ' + paid + ' pagamento(s) confirmado(s) no ' + tri + 'º trimestre.';
    const target = $('mf-table');
    if (!target) return;
    target.innerHTML = '<div class="tbl-wrap"><table><thead><tr><th>N.º Processo</th><th>Nome do aluno</th><th>Turma</th>' +
      [1, 2, 3].map(number => '<th' + (number === tri ? ' style="background:#dbeafe;color:#1e40af"' : '') + '>' + number + '.º Trimestre</th>').join('') +
      '</tr></thead><tbody>' +
      orderedStudents.map(student => {
        const cells = [1, 2, 3].map(number => {
          const payment = getPayment(student.id, number, record);
          return '<td style="text-align:center;font-weight:600;color:' + (payment.pago ? '#15803d' : '#b91c1c') + ';' + (number === tri ? 'background:#eff6ff;outline:1px solid #93c5fd' : '') + '">' +
            (payment.pago ? '✓ Pago' : '✕ Por pagar') +
            (payment.pago && payment.data ? '<small style="display:block;font-weight:400">' + escapeHtml(payment.data) + '</small>' : '') +
            '</td>';
        }).join('');
        return '<tr><td>' + escapeHtml(student.processo || '—') + '</td><td>' + escapeHtml(student.nome || '') +
          '</td><td>' + escapeHtml(student.turma || '') + '</td>' + cells + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  async function importFile(file) {
    if (busy) return;
    if (!file) throw new Error('Seleccione um ficheiro Excel.');
    const cls = $('mf-cls')?.value || '';
    const tri = Number($('mf-tri')?.value || 0);
    if (!cls) throw new Error('Seleccione a classe do ficheiro.');
    if (![1, 2, 3].includes(tri)) throw new Error('Seleccione um trimestre válido.');
    if (!window.currentUser || window.currentUser.role !== 'admin' || window.currentUser.isVip !== true || !document.getElementById('tab-mapafinanceiro')?.classList.contains('active')) {
      throw new Error('A importação do Mapa Financeiro está reservada ao Administrador VIP.');
    }
    if (!window.XLSX) {
      if (!window.SGELazy || typeof window.SGELazy.loadFeature !== 'function') {
        throw new Error('Não foi possível inicializar o carregador da biblioteca Excel. Actualize a aplicação e tente novamente.');
      }
      await window.SGELazy.loadFeature('financial-map-xlsx', ['https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js']);
    }
    if (!window.XLSX || !window.XLSX.read || !window.XLSX.utils || typeof window.XLSX.utils.sheet_to_json !== 'function') {
      throw new Error('A biblioteca Excel não ficou disponível. Verifique a ligação à internet e tente novamente.');
    }
    busy = true;
    const button = $('mf-import');
    if (button) { button.disabled = true; button.textContent = '⏳ A importar…'; }
    try {
      const all = await window.getAllAlunosAno();
      const students = all.filter(student => String(student.classe) === cls);
      if (!students.length) throw new Error('Não existem alunos oficiais da classe seleccionada no SGE.');
      const workbook = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
      const detectedClass = detectClassCode(file.name + ' ' + (workbook.SheetNames || []).join(' '));
      if (detectedClass && detectedClass !== cls) {
        throw new Error('O ficheiro parece pertencer à classe ' + detectedClass + ', mas foi seleccionada a classe ' + cls + '.');
      }
      const sourceRows = extractPaymentRows(workbook, tri);
      if (!sourceRows.length) throw new Error('Não foram encontradas listas nominais com os cabeçalhos de matrícula, nome, situação e data.');
      const record = await readRecord(true);
      const seen = new Set(), unmatched = [], notes = [];
      let updated = 0, paidCount = 0, unpaidCount = 0;
      const importedAt = new Date().toISOString();
      for (const source of sourceRows) {
        const match = matchStudent(source, students);
        if (!match.student) {
          unmatched.push({ name: source.name, process: source.process, reason: match.reason, sheet: source.sheet, row: source.row });
          continue;
        }
        const id = String(match.student.id);
        if (seen.has(id)) {
          unmatched.push({ name: source.name, process: source.process, reason: 'Aluno repetido no ficheiro; segunda ocorrência ignorada', sheet: source.sheet, row: source.row });
          continue;
        }
        seen.add(id);
        const paid = paidStatus(source.status);
        const date = paid ? parseDate(source.date) : null;
        const previous = record.pagamentos[id] && typeof record.pagamentos[id] === 'object' ? record.pagamentos[id] : {};
        previous[String(tri)] = { pago: paid, data: date, importedAt, sourceFile: file.name, sourceSheet: source.sheet };
        record.pagamentos[id] = previous;
        if (paid) paidCount++; else unpaidCount++;
        updated++;
        if (match.reason) notes.push(source.name + ': ' + match.reason);
      }
      if (!updated) throw new Error('Nenhum aluno foi associado à lista oficial. Verifique os nomes e os números de matrícula.');
      record.id = recordId(yearKey());
      record.k = record.id;
      record.anoLectivo = yearKey();
      record.updatedAt = importedAt;
      record.updatedBy = String(window.currentUser.id || '');
      record.lastImport = { fileName: file.name, classe: cls, trimestre: tri, importedAt, updated, paid: paidCount, unpaid: unpaidCount };
      if (typeof window.dbPut !== 'function') throw new Error('A gravação local do SGE não está disponível.');
      await window.dbPut('cfg', record);
      currentRecord = record;
      await render();
      const detail = unmatched.length ? ' · ' + unmatched.length + ' linha(s) por resolver; consulte a consola.' : '';
      if (typeof window.toast === 'function') window.toast(updated + ' aluno(s) actualizados: ' + paidCount + ' pago(s), ' + unpaidCount + ' por pagar.' + detail + ' Use ☁️ Sync para transmitir os dados.', unmatched.length ? 'warning' : 'success', 8000);
      const report = $('mf-import-report');
      if (report) report.innerHTML = unmatched.length
        ? '<details open><summary>' + unmatched.length + ' linha(s) não associada(s)</summary><ul>' +
          unmatched.map(item => '<li><strong>' + escapeHtml(item.name) + '</strong> · Proc. ' + escapeHtml(item.process || '—') +
            ' · ' + escapeHtml(item.reason) + ' <small>(' + escapeHtml(item.sheet) + ', linha ' + item.row + ')</small></li>').join('') +
          '</ul></details>'
        : '<span style="color:#15803d">Todas as linhas foram associadas à lista oficial.</span>';
      if (unmatched.length) console.warn('[SGE Mapa Financeiro] Linhas não associadas:', unmatched);
      if (notes.length) console.info('[SGE Mapa Financeiro] Correspondências sem matrícula no ficheiro:', notes);
      if (typeof window.logAction === 'function') window.logAction('importacao', 'mapafinanceiro', 'Importou mapa financeiro · ' + tri + 'º trimestre · ' + cls, { file: file.name, updated, paid: paidCount, unpaid: unpaidCount, unmatched: unmatched.length });
      return { updated, paid: paidCount, unpaid: unpaidCount, unmatched };
    } finally {
      busy = false;
      if (button) { button.disabled = false; button.textContent = '📥 Importar / Actualizar Pagamentos'; }
    }
  }
  async function load() {
    if (!window.currentUser || window.currentUser.role !== 'admin' || window.currentUser.isVip !== true) {
      if (typeof window.toast === 'function') window.toast('Mapa Financeiro reservado ao Administrador VIP.', 'error');
      return;
    }
    currentStudents = await window.getAllAlunosAno();
    const cls = $('mf-cls');
    if (cls) {
      const previous = cls.value;
      const classes = [...new Set(currentStudents.map(a => String(a.classe || '')).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }));
      cls.innerHTML = '<option value="">Seleccione a classe</option>' + classes.map(value =>
        '<option value="' + escapeHtml(value) + '">' + escapeHtml(typeof window.cls === 'function' ? window.cls(value) : value) + '</option>').join('');
      if (classes.includes(previous)) cls.value = previous;
    }
    refreshTurmas();
    await render();
  }
  function bind() {
    $('mf-cls')?.addEventListener('change', () => { refreshTurmas(); render().catch(console.error); });
    $('mf-trm')?.addEventListener('change', () => render().catch(console.error));
    $('mf-tri')?.addEventListener('change', () => render().catch(console.error));
    $('mf-import')?.addEventListener('click', () => {
      const input = $('mf-file');
      if (!input) {
        if (typeof window.toast === 'function') window.toast('O selector de ficheiros do Mapa Financeiro não está disponível.', 'error');
        return;
      }
      // Abrir o selector dentro do gesto do utilizador; a importação só começa
      // depois de o browser comunicar a escolha do ficheiro.
      input.click();
    });
    $('mf-file')?.addEventListener('change', async event => {
      const input = event.currentTarget;
      const file = input && input.files && input.files[0];
      if (!file) return;
      try {
        await importFile(file);
      } catch (error) {
        if (typeof window.toast === 'function') window.toast(error.message || 'Falha na importação.', 'error');
      } finally {
        // Permite seleccionar novamente o mesmo ficheiro numa importação posterior.
        input.value = '';
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
  else bind();

  window.SGEFinancialMap = {
    load, render, importFile, extractPaymentRows, matchStudent, normalizeName, normalizeProcess, detectClassCode,
    getPayment, filterPaidStudents, canExport, parseDate, paidStatus,
    isPaid(studentId, trimestre) { return getPayment(studentId, trimestre).pago === true; }
  };
})();
