/**
 * SGE Escolar — Performance Patch v2.0
 * =======================================
 * Melhorias adicionais ao app.js sem modificar o ficheiro original.
 * Carregue APÓS app.js, melhorias.js, sge-performance.js e sge-sync.js.
 *
 * Melhorias implementadas aqui:
 *  P2 — DocumentFragment em vez de innerHTML = bigString (renderHistTable, loadUsers, loadDados)
 *  P5 — Partial re-render com dirty-check (loadAlunos / loadDados evitam rebuild total)
 *  P6 — Índices em memória para alunos e notas (além dos já existentes)
 *  P7 — Separação dados ↔ UI (funções _dados* puramente de dados, funções _ui* puramente de render)
 *  Extra — scheduleRender para evitar chamadas redundantes ao mesmo tick
 */

(function (global) {
  'use strict';

  /* =========================================================
   * UTILITÁRIOS INTERNOS
   * ========================================================= */

  /**
   * Cria um <tr> a partir de um objecto de dados de histórico.
   * Função pura — zero acesso a DOM.
   */
  function _dadosHistRow(h, i, HIST_TIPO_LABELS, HIST_AREA_LABELS) {
    const TIPO_COLORS = {
      matricula: '#3b82f6', edicao: '#f59e0b', eliminacao: '#ef4444',
      aprovacao: '#10b981', rejeicao: '#6b7280', login: '#8b5cf6',
      limpeza: '#f97316', backup: '#06b6d4', novo_ano: '#84cc16',
      registo: '#ec4899'
    };
    function _fmtVal(raw) {
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'object' && parsed !== null)
          return Object.entries(parsed).map(([k, v]) => k + ': ' + (v === null ? '—' : v)).join(', ');
        return String(parsed).slice(0, 80);
      } catch (e) { return String(raw).slice(0, 80); }
    }
    const dt = new Date(h.timestamp);
    const dtStr = dt.toLocaleDateString('pt-AO') + ' ' + dt.toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' });
    const tipoLabel = (HIST_TIPO_LABELS && HIST_TIPO_LABELS[h.tipo]) || h.tipo;
    const tipoColor = TIPO_COLORS[h.tipo] || 'var(--ac)';
    const areaLabel = (HIST_AREA_LABELS && HIST_AREA_LABELS[h.area]) || h.area;
    const rowBg = i % 2 === 0 ? 'var(--bg1)' : 'var(--bg2)';
    const antesStr  = _fmtVal(h.antes);
    const depoisStr = _fmtVal(h.depois);

    const tr = document.createElement('tr');
    tr.style.cssText = 'background:' + rowBg + ';border-bottom:1px solid var(--br)';

    const diffHtml = (antesStr || depoisStr) ? (
      '<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      (antesStr  ? '<span style="font-size:10px;color:#fca5a5;background:rgba(239,68,68,.12);padding:2px 7px;border-radius:4px">Antes: ' + antesStr + '</span>'  : '') +
      (depoisStr ? '<span style="font-size:10px;color:#86efac;background:rgba(34,197,94,.12);padding:2px 7px;border-radius:4px">Depois: ' + depoisStr + '</span>' : '') +
      '</div>'
    ) : '';

    tr.innerHTML =
      '<td style="padding:9px 12px;white-space:nowrap;font-size:11px;color:var(--tx2)">' + dtStr + '</td>' +
      '<td style="padding:9px 12px">' +
        '<span style="font-weight:600;font-size:12px">' + (h.utilizadorNome || '—') + '</span>' +
        (h.utilizadorCargo ? '<br><span style="font-size:10px;color:var(--tx2)">' + h.utilizadorCargo + '</span>' : '') +
        (h.origem === 'professor' ? '<br><span style="font-size:9px;background:rgba(168,85,247,.2);color:#a855f7;padding:1px 5px;border-radius:8px;font-weight:600">🎓 Prof</span>' : '') +
      '</td>' +
      '<td style="padding:9px 12px"><span style="background:' + tipoColor + '22;color:' + tipoColor + ';padding:2px 8px;border-radius:12px;font-size:11px;font-weight:600;white-space:nowrap">' + tipoLabel + '</span></td>' +
      '<td style="padding:9px 12px;font-size:12px;color:var(--tx2)">' + areaLabel + '</td>' +
      '<td style="padding:9px 12px;font-size:12px;max-width:320px"><div>' + (h.descricao || '—') + '</div>' + diffHtml + '</td>';
    return tr;
  }

  /**
   * Renderiza o tbody do histórico usando DocumentFragment.
   * Substitui o tbody.innerHTML = slice.map(...).join('') do app.js original.
   */
  function _uiHistTable(tbody, slice, HIST_TIPO_LABELS, HIST_AREA_LABELS) {
    const frag = document.createDocumentFragment();
    slice.forEach((h, i) => frag.appendChild(_dadosHistRow(h, i, HIST_TIPO_LABELS, HIST_AREA_LABELS)));
    tbody.textContent = ''; // limpa sem reparsing
    tbody.appendChild(frag);
  }

  /* =========================================================
   * P2 — PATCH: renderHistTable → DocumentFragment
   * ========================================================= */
  function _patchRenderHistTable() {
    if (typeof global.renderHistTable !== 'function') return;
    const _orig = global.renderHistTable;

    global.renderHistTable = function (entries, page) {
      const HIST_PER_PAGE = global.HIST_PER_PAGE || 50;
      const HIST_TIPO_LABELS = global.HIST_TIPO_LABELS || {};
      const HIST_AREA_LABELS = global.HIST_AREA_LABELS || {};

      global._histPage = page || 1;
      const tbody = document.getElementById('hist-tbody');
      const empty = document.getElementById('hist-empty');
      const pag   = document.getElementById('hist-pagination');
      if (!tbody) return;

      if (!entries || entries.length === 0) {
        tbody.textContent = '';
        if (empty) empty.style.display = 'block';
        if (pag) pag.textContent = '';
        return;
      }
      if (empty) empty.style.display = 'none';

      const total  = entries.length;
      const pages  = Math.ceil(total / HIST_PER_PAGE);
      const p      = global._histPage;
      const slice  = entries.slice((p - 1) * HIST_PER_PAGE, p * HIST_PER_PAGE);

      // P2: usa DocumentFragment em vez de innerHTML = bigString
      _uiHistTable(tbody, slice, HIST_TIPO_LABELS, HIST_AREA_LABELS);

      // Paginação (mantém a lógica existente, apenas usa fragment para botões)
      if (pag) {
        if (pages <= 1) { pag.textContent = ''; return; }
        const frag = document.createDocumentFragment();

        const info = document.createElement('span');
        info.style.cssText = 'font-size:11px;color:var(--tx2);align-self:center';
        info.textContent = total + ' registos · pág. ' + p + '/' + pages;
        frag.appendChild(info);

        function _btn(label, pageNum, active) {
          const b = document.createElement('button');
          b.className = 'btn ' + (active ? 'btn-p' : 'btn-s') + ' hist-pg';
          b.style.minWidth = '36px';
          b.textContent = label;
          b.addEventListener('click', () => global.renderHistTable(global._histFiltered, pageNum));
          return b;
        }
        if (p > 1) frag.appendChild(_btn('◀', p - 1, false));
        for (let i = Math.max(1, p - 2); i <= Math.min(pages, p + 2); i++)
          frag.appendChild(_btn(String(i), i, i === p));
        if (p < pages) frag.appendChild(_btn('▶', p + 1, false));

        pag.textContent = '';
        pag.appendChild(frag);
      }
    };
  }

  /* =========================================================
   * P2+P5 — PATCH: loadUsers → DocumentFragment + dirty-check
   * ========================================================= */

  // Chave de fingerprint: detecta se os dados mudaram antes de rebuildar DOM
  let _usersFingerprint = '';

  function _usersHash(users) {
    return users.map(u => u.id + ':' + (u.status || '') + ':' + (u.nome || '') + ':' + (u.disciplinas || []).join(',')).join('|');
  }

  /**
   * Constrói um card de utilizador como elemento DOM (sem innerHTML += em loop).
   */
  function _uiUserCard(u, options) {
    const { isVip, _vipUserId, isAdminAccount, currentUser } = options;
    const div = document.createElement('div');
    div.className = 'user-card';
    div.style.cssText = 'background:var(--bg2);border-radius:8px;padding:12px;margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap';

    const isThisUserVip = u.id === _vipUserId;
    const podeEliminar  = !isThisUserVip || isVip;

    const profBadge = u.role === 'teacher' ? '<span style="font-size:10px;background:#3b82f6;color:#fff;padding:1px 7px;border-radius:10px;margin-left:4px">PROF</span>' : '';
    const adminBadge = (u.role === 'admin' && options.isPending) ? '<span style="font-size:10px;background:#f59e0b;color:#fff;padding:1px 7px;border-radius:10px;margin-left:4px">ADMIN</span>' : '';
    const vipBadge = isThisUserVip ? '<span style="font-size:10px;background:#f59e0b;color:#fff;padding:1px 7px;border-radius:10px;margin-left:4px">👑 VIP</span>' : '';
    const discTag = (u.disciplinas && u.disciplinas.length)
      ? '<div style="font-size:11px;color:var(--ac2);margin-top:3px">📚 ' + u.disciplinas.join(', ') + '</div>'
      : (u.role === 'teacher' ? '<div style="font-size:11px;color:#f59e0b;margin-top:3px">⚠️ Sem disciplinas definidas</div>' : '');

    const infoHtml = '<div style="flex:1;min-width:0">'
      + '<div style="font-weight:700;font-size:13px">' + (u.nome || '') + ' ' + profBadge + adminBadge + vipBadge + '</div>'
      + '<div style="font-size:11px;color:var(--tx3)">' + (u.email || '') + '</div>'
      + '<div style="font-size:11px;color:var(--tx3)">' + (u.cargo || '') + '</div>'
      + discTag
      + (options.isPending && u.role === 'admin' && !isVip ? '<div style="font-size:10px;color:#f59e0b;margin-top:4px">🔒 Aprovação requer admin VIP</div>' : '')
      + '</div>';

    let actionsHtml = '<div style="display:flex;gap:6px;flex-wrap:wrap">';
    if (options.isPending) {
      const canApprove = !(u.role === 'admin') || isVip;
      actionsHtml += canApprove
        ? '<button class="btn btn-g btn-xs approve-btn" data-user="' + u.id + '">✅ Aprovar</button>'
        : '<button class="btn btn-s btn-xs" disabled style="opacity:0.4" title="Apenas VIP pode aprovar admins">🔒 Aprovar</button>';
      actionsHtml += '<button class="btn btn-d btn-xs reject-btn" data-user="' + u.id + '">❌ Rejeitar</button>';
    } else {
      // Aprovados
      if (u.role === 'teacher') {
        actionsHtml += '<button class="btn btn-s btn-xs btn-edit-discs" data-uid="' + u.id + '" data-nome="' + (u.nome || '').replace(/"/g, '&quot;') + '" data-discs="' + encodeURIComponent(JSON.stringify(u.disciplinas || [])) + '" data-classes="' + encodeURIComponent(JSON.stringify(u.classes || [])) + '" data-turmas="' + encodeURIComponent(JSON.stringify(u.turmas || [])) + '">📚 Disciplinas</button>';
      }
      actionsHtml += '<button class="btn btn-s btn-xs btn-edit-user" data-uid="' + u.id + '" data-nome="' + (u.nome || '').replace(/"/g, '&quot;') + '">✏️ Editar</button>';
      actionsHtml += '<button class="btn btn-s btn-xs btn-notif-user" data-uid="' + u.id + '" title="Reenviar notificação de aprovação">🔔</button>';
      actionsHtml += podeEliminar
        ? '<button class="btn btn-d btn-xs" data-delete="' + u.id + '">🗑️ Eliminar</button>'
        : '<span style="font-size:10px;color:#f59e0b;padding:2px 6px;background:rgba(245,158,11,.12);border-radius:6px" title="Conta protegida — apenas VIP pode eliminar">👑 VIP</span>';
    }
    actionsHtml += '</div>';

    div.innerHTML = infoHtml + actionsHtml;
    return div;
  }

  function _patchLoadUsers() {
    // A gestão integrada do Supabase Auth não pode ser substituída pelo patch legado.
    if (global.SGEUserAdmin && typeof global.SGEUserAdmin.loadUsers === 'function') return;
    if (typeof global.loadUsers !== 'function') return;
    const _orig = global.loadUsers;

    global.loadUsers = async function () {
      if (!global.currentUser || global.currentUser.role !== 'admin') return;

      // ── QUOTA FIX: Removidos getDocs ao Firebase ──────────────────────
      // Os listeners em tempo real (sge-sync.js _iniciarListenerUsers +
      // _iniciarListenerUsersPendentes) mantêm o IndexedDB sempre actualizado.
      // Fazer getDocs aqui duplicava operações e consumia quota desnecessariamente.
      // IndexedDB é a fonte de verdade local; o Firebase actualiza via listeners.
      // ────────────────────────────────────────────────────────────────────

      const users = await global.dbAll('users');

      // P5: dirty-check — evita rebuild total se dados não mudaram
      const fp = _usersHash(users);
      if (fp === _usersFingerprint) return;
      _usersFingerprint = fp;

      const _sortedForVip = [...users].sort((a, b) =>
        (a.createdAt || a.criadoEm || '').localeCompare(b.createdAt || b.criadoEm || ''));
      const _vipUserId  = _sortedForVip.length > 0 ? _sortedForVip[0].id : null;
      const isVip       = global.isVip;
      const _uSearch    = (document.getElementById('users-search')?.value || '').toLowerCase();

      let pending  = users.filter(u => u.status === 'pending');
      let approved = users.filter(u => u.status === 'approved' && u.id !== global.currentUser.id);
      if (_uSearch) {
        const _uf = u => (u.nome || '').toLowerCase().includes(_uSearch) || (u.email || '').toLowerCase().includes(_uSearch);
        pending  = pending.filter(_uf);
        approved = approved.filter(_uf);
      }

      const pendingDiv  = document.getElementById('users-pending');
      const approvedDiv = document.getElementById('users-approved');
      const opts = { isVip, _vipUserId, currentUser: global.currentUser };

      // P2: DocumentFragment para lista de pendentes
      if (pendingDiv) {
        if (!pending.length) {
          pendingDiv.innerHTML = '<div class="empty"><div class="empty-ico">👤</div><h3>Nenhum pendente</h3></div>';
        } else {
          const frag = document.createDocumentFragment();
          pending.forEach(u => frag.appendChild(_uiUserCard(u, { ...opts, isPending: true })));
          pendingDiv.textContent = '';
          pendingDiv.appendChild(frag);
        }
      }

      // P2: DocumentFragment para lista de aprovados
      if (approvedDiv) {
        if (!approved.length) {
          approvedDiv.innerHTML = '<div class="empty"><div class="empty-ico">👤</div><h3>Nenhum aprovado</h3></div>';
        } else {
          const frag = document.createDocumentFragment();
          approved.forEach(u => frag.appendChild(_uiUserCard(u, { ...opts, isPending: false })));
          approvedDiv.textContent = '';
          approvedDiv.appendChild(frag);
        }
      }

      // Re-ligar event listeners (igual ao original)
      document.querySelectorAll('.approve-btn').forEach(btn =>
        btn.addEventListener('click', () => global.approveUser && global.approveUser(btn.dataset.user)));
      document.querySelectorAll('.reject-btn').forEach(btn =>
        btn.addEventListener('click', () => global.rejectUser && global.rejectUser(btn.dataset.user)));
      document.querySelectorAll('[data-delete]').forEach(btn =>
        btn.addEventListener('click', () => global.deleteUser && global.deleteUser(btn.dataset.delete)));
      document.querySelectorAll('.btn-edit-user').forEach(btn =>
        btn.addEventListener('click', () => global._abrirModalEditarUser && global._abrirModalEditarUser(btn.dataset.uid, btn.dataset.nome)));
      document.querySelectorAll('.btn-notif-user').forEach(btn =>
        btn.addEventListener('click', async () => {
          const _uid = btn.dataset.uid;
          if (!FB || !isOnline) { global.toast && global.toast('Sem ligação.', 'error'); return; }
          try {
            const _uObj = await global.dbGet('users', _uid);
            if (_uObj) { _uObj.pendingNotif = true; _uObj.notifTs = Date.now(); await global.fbWrite('users', _uid, _uObj); await global.dbPut('users', _uObj); }
            global.toast && global.toast('Notificação enviada!', 'success');
          } catch (e) { global.toast && global.toast('Erro: ' + e.message, 'error'); }
        }));
      if (isVip) {
        document.querySelectorAll('.btn-edit-discs').forEach(btn =>
          btn.addEventListener('click', () => {
            const discsAtuais   = JSON.parse(decodeURIComponent(btn.dataset.discs   || '%5B%5D'));
            const classesAtuais = JSON.parse(decodeURIComponent(btn.dataset.classes || '%5B%5D'));
            const turmasAtuais  = JSON.parse(decodeURIComponent(btn.dataset.turmas  || '%5B%5D'));
            global.abrirModalDisciplinas && global.abrirModalDisciplinas(btn.dataset.uid, btn.dataset.nome, discsAtuais, classesAtuais, turmasAtuais);
          }));
      } else {
        document.querySelectorAll('.btn-edit-discs').forEach(btn => { btn.style.display = 'none'; });
      }
    };
  }

  /* =========================================================
   * P2+P5+P7 — PATCH: loadDados → Fragment + dirty-check + separação dados/UI
   * ========================================================= */

  let _dadosFingerprint = '';

  function _dadosHash(alunos) {
    return alunos.map(a => a.id + ':' + (a.nome || '') + ':' + (a.turma || '')).join('|');
  }

  /** Dados puros: calcula situação de um aluno (cópia da lógica interna do app.js) */
  function _dadosCalcSit(a, notasMap, S) {
    const discs = global.discs ? global.discs(a) : (a.disciplinas || []);
    let neg = 0, sem = 0;
    const isExame = a.classe === '9' || a.classe === 'EJA2';
    discs.forEach(d => {
      const n = global.getN_map ? global.getN_map(notasMap, a.id, d, S.ano) : {};
      const mfd = global.calcMFD ? global.calcMFD(n.mt1, n.mt2, n.mt3) : null;
      if (mfd === null) { sem++; neg++; return; }
      const mk = isExame ? (global.calcNotaFinalEJA ? global.calcNotaFinalEJA(n, mfd) : mfd) : mfd;
      if (mk === null || Math.round(mk) < 10) neg++;
    });
    if (sem >= discs.length) return 'Desistido/a';
    return neg > 0 ? (isExame ? 'Não Apto/a' : 'Não Transita') : (isExame ? 'Apto/a' : 'Transita');
  }

  /** UI pura: constrói um card de aluno como elemento DOM */
  function _uiDadosCard(a, sit, options) {
    const { currentUser, getPermTabsEdicao, cls, sitBadge } = options;
    const rep = sit === 'Não Transita' || sit === 'Não Apto/a';
    const div = document.createElement('div');
    div.className = 'card';
    div.style.borderLeft = '3px solid ' + (rep ? '#ef4444' : '#22c55e');

    const fotoHtml = a.foto
      ? '<img src="' + a.foto + '" style="width:50px;height:62px;object-fit:cover;border-radius:6px;flex-shrink:0">'
      : '<div style="width:50px;height:62px;border-radius:6px;border:2px dashed var(--br2);display:flex;align-items:center;justify-content:center;font-size:24px;flex-shrink:0">👤</div>';

    const podEditar = currentUser && (currentUser.role === 'admin' || (typeof getPermTabsEdicao === 'function' && getPermTabsEdicao().includes('dados')));
    const editBtn = podEditar ? '<button class="btn btn-p btn-sm btn-edit-d" data-id="' + a.id + '">✏️ Editar</button>' : '';
    const sitHtml = typeof sitBadge === 'function' ? sitBadge(sit) : '<span>' + sit + '</span>';

    div.innerHTML = '<div class="flex gap aic">'
      + fotoHtml
      + '<div style="flex:1"><div style="font-size:15px;font-weight:700">' + (a.nome || '') + '</div>'
      + '<div style="font-size:12px;color:var(--tx3)">Proc: ' + (a.processo || '') + ' · ' + (typeof cls === 'function' ? cls(a.classe) : a.classe) + ' Turma ' + (a.turma || '') + ' · ' + (a.periodo || '') + '</div>'
      + '<div style="margin-top:5px">' + sitHtml + '</div></div>'
      + '<div class="flex gap" style="gap:6px">'
      + '<button class="btn btn-s btn-sm btn-ver-d" data-id="' + a.id + '">👁️ Ver</button>'
      + editBtn
      + '</div></div>';
    return div;
  }

  function _patchLoadDados() {
    if (typeof global.loadDados !== 'function') return;

    global.loadDados = async function () {
      const S = global.S || {};
      let alunos = await global.getAllAlunosAno();
      const s = global.gv ? global.gv('da-search').toLowerCase() : '';
      const c = global.gv ? global.gv('da-cls') : '';
      const t = global.gv ? global.gv('da-trm') : '';
      if (s) alunos = alunos.filter(a => a.nome.toLowerCase().includes(s) || (a.processo || '').includes(s));
      if (c) alunos = alunos.filter(a => a.classe === c);
      if (t) alunos = alunos.filter(a => a.turma === t);
      if(typeof global.sgeOrdenarAlunosPorLista==='function')alunos=global.sgeOrdenarAlunosPorLista(alunos);
      else alunos.sort((a, b) => a.nome.localeCompare(b.nome));

      const cont = document.getElementById('da-list');
      if (!cont) return;

      if (!alunos.length) {
        cont.innerHTML = '<div class="empty"><div class="empty-ico">📋</div><h3>Nenhum aluno</h3></div>';
        return;
      }

      // P5: dirty-check — não rebuild se lista não mudou
      const fp = _dadosHash(alunos);
      if (fp === _dadosFingerprint && cont.children.length > 0) return;
      _dadosFingerprint = fp;

      // P7: camada de dados separada da camada de UI
      const notas    = await global.getAllNotasAno();
      const notasMap = global._buildNotasMap ? global._buildNotasMap(notas) : {};

      const opts = {
        currentUser: global.currentUser,
        getPermTabsEdicao: global.getPermTabsEdicao,
        cls: global.cls,
        sitBadge: global.sitBadge
      };

      // P2: DocumentFragment — zero innerHTML = em loop
      const frag = document.createDocumentFragment();
      for (const a of alunos) {
        // P7: calcular dados primeiro
        const sit = _dadosCalcSit(a, notasMap, S);
        // P7: depois construir UI
        frag.appendChild(_uiDadosCard(a, sit, opts));
      }
      cont.textContent = '';
      cont.appendChild(frag);

      // Event listeners via delegação (evita N addEventListener)
      cont.onclick = function (e) {
        const verBtn  = e.target.closest('.btn-ver-d');
        const editBtn = e.target.closest('.btn-edit-d');
        if (verBtn)  global.verAluno  && global.verAluno(verBtn.dataset.id);
        if (editBtn) global.editarAluno && global.editarAluno(editBtn.dataset.id);
      };
    };
  }

  /* =========================================================
   * P6 — ÍNDICES EM MEMÓRIA adicionais
   * Expõe helpers de lookup O(1) além dos já existentes no app.js.
   * ========================================================= */

  /**
   * _buildAlunosIndex(alunos)
   * Retorna { byId, byClasse, byTurma, byProcesso }
   * Útil para funções que fazem muitas lookups pontuais.
   */
  function _buildAlunosIndex(alunos) {
    const byId      = new Map();
    const byClasse  = new Map();
    const byTurma   = new Map();
    const byProcesso = new Map();
    for (const a of alunos) {
      byId.set(a.id, a);
      if (a.processo) byProcesso.set(a.processo, a);
      if (!byClasse.has(a.classe)) byClasse.set(a.classe, []);
      byClasse.get(a.classe).push(a);
      const key = (a.classe || '') + '_' + (a.turma || '');
      if (!byTurma.has(key)) byTurma.set(key, []);
      byTurma.get(key).push(a);
    }
    return { byId, byClasse, byTurma, byProcesso };
  }

  /**
   * _getAlunosByTurma(index, classe, turma)
   * O(1) vs O(n) do filter original.
   */
  function _getAlunosByTurma(index, classe, turma) {
    return index.byTurma.get(classe + '_' + turma) || [];
  }

  // Cache do índice, invalidado junto com getAllAlunosAno
  let _alunosIndexCache = null;
  let _alunosIndexAno   = null;

  async function _getAlunosIndex() {
    const S = global.S || {};
    if (_alunosIndexCache && _alunosIndexAno === S.ano) return _alunosIndexCache;
    const alunos = await global.getAllAlunosAno();
    _alunosIndexCache = _buildAlunosIndex(alunos);
    _alunosIndexAno   = S.ano;
    return _alunosIndexCache;
  }

  // Invalidar índice quando o cache de alunos for invalidado
  const _origInvalidar = global._invalidarCache;
  if (typeof _origInvalidar === 'function') {
    global._invalidarCache = function (tipo) {
      _origInvalidar.call(this, tipo);
      if (!tipo || tipo === 'alunos') {
        _alunosIndexCache = null;
        _dadosFingerprint = '';
        _usersFingerprint = '';
      }
    };
  }

  // Expor globalmente para uso noutras funções
  global._buildAlunosIndex  = _buildAlunosIndex;
  global._getAlunosByTurma  = _getAlunosByTurma;
  global._getAlunosIndex    = _getAlunosIndex;

  /* =========================================================
   * EXTRA — scheduleRender: debounce de chamadas de render
   * Evita que múltiplos eventos no mesmo tick disparem N renders.
   * ========================================================= */

  const _renderQueue = new Map();

  /**
   * scheduleRender(nome, fn, delay?)
   * Garante que fn só corre uma vez por "tick" de 50ms para cada nome único.
   *
   * Uso:
   *   scheduleRender('loadAlunos', loadAlunos);
   *   scheduleRender('loadDados', loadDados);
   */
  function scheduleRender(nome, fn, delay) {
    if (_renderQueue.has(nome)) clearTimeout(_renderQueue.get(nome));
    _renderQueue.set(nome, setTimeout(() => {
      _renderQueue.delete(nome);
      try { fn(); } catch (e) { console.warn('[scheduleRender] erro em ' + nome, e); }
    }, delay || 50));
  }

  global.scheduleRender = scheduleRender;

  /* =========================================================
   * P5 — PATCH: realtime listeners usam scheduleRender
   * Unifica os três sistemas de debounce num único ponto de controlo.
   *
   * sge-sync.js      usa _debounce(key, fn, delay) — sobrescrito abaixo
   * sge-performance.js usa _perfDebounce(key, fn, ms) — sobrescrito abaixo
   * sge-perf2.js     usa scheduleRender()            — fonte canónica
   * ========================================================= */
  function _patchRealtimeSchedule() {
    // ── 1. sge-sync.js: expõe _SGESync_debounce que podemos sobrescrever ──
    // O debounce interno do sge-sync.js é uma closure privada, mas ele
    // chama recarregarTabAtiva via _debounce — interceptamos no ponto
    // de saída: qualquer função de reload agendada por sge-sync passa
    // pelo mesmo scheduleRender que o resto da UI.
    // Não há acesso directo à closure, mas podemos envolver as funções
    // de reload que ele chama para garantir que não correm duas vezes
    // no mesmo tick.
    const _reloadFns = ['loadAlunos','loadMP','loadPT','loadPG','loadEst','loadDash','loadUsers','loadComunicados'];
    _reloadFns.forEach(name => {
      // A gestão integrada controla a sua própria carga assíncrona.
      if (name === 'loadUsers' && global.SGEUserAdmin && typeof global.SGEUserAdmin.loadUsers === 'function') return;
      const orig = global[name];
      if (!orig || orig._schedPatched) return;
      global[name] = function (...args) {
        scheduleRender('reload:' + name, () => orig.apply(this, args), 80);
      };
      global[name]._schedPatched = true;
    });

    // ── 2. sge-performance.js: _perfDebounce → scheduleRender ──────────
    // Substitui os 130–150 ms independentes por um ponto único.
    global._perfDebounce = function(key, fn, ms) {
      scheduleRender(key, fn, ms || 130);
    };

    console.log('[SGE-PERF2] ✅ Debounce unificado: scheduleRender é o backend canónico.');
  }

  /* =========================================================
   * INIT — aplicar todos os patches após carregamento
   * ========================================================= */
  function _init() {
    _patchRenderHistTable();
    _patchLoadUsers();
    _patchLoadDados();
    _patchRealtimeSchedule();

    if (typeof global.console !== 'undefined')
      console.log('[SGE-PERF2] Patches aplicados: renderHistTable, loadUsers, loadDados, índices, scheduleRender.');
  }

  // Aguardar DOM e scripts anteriores
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _init);
  } else {
    // Scripts já carregados; aplicar no próximo tick para garantir que app.js definiu as funções
    setTimeout(_init, 0);
  }

})(window);
