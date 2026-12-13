/**
 * ══════════════════════════════════════════════════════════════════
 * SGE ESCOLAR — MÓDULO DE COMUNICADOS, AVISOS E CONVERSAS v4.0
 * ══════════════════════════════════════════════════════════════════
 *
 * Responsabilidades:
 *   1. Comunicados oficiais (publicar, ler, reagir, remover)
 *   2. Chat de comunicados (mensagens em tempo real por comunicado)
 *   3. Conversas privadas entre utilizadores
 *   4. Notificações de mensagens não lidas (badges que desaparecem ao abrir)
 *   5. Sincronização em tempo real com Supabase/Supabase
 *   6. Fila offline — mensagens guardadas e enviadas ao retomar ligação
 *
 * COMO CARREGAR:
 *   <script src="sge-comunicados.js"></script>
 *   Carregar DEPOIS de supabase-init.js, sge-sync.js e app.js.
 *
 * DEPENDÊNCIAS GLOBAIS (fornecidas pelo app.js / sge-sync.js):
 *   window.currentUser, window.SB, window.isOnline, window.DB
 *   window.dbGet, window.dbPut, window.dbDel, window.dbAll
 *   window.openMo, window.closeMo, window.toast, window.logAction
 *   window.query, window.collection, window.where (via SB ou globais)
 *
 * ══════════════════════════════════════════════════════════════════
 */

(function (global) {
  'use strict';

  // ── Atalhos para o ambiente SGE ─────────────────────────────────
  // CORRECÇÃO: usar _SB primeiro (supabase-init.js), depois SB (legado)
  function _SB()          { return global._SB || global.SB || null; }
  function _db()          { return _SB() && _SB().db; }
  function _user()        { return global.currentUser || null; }
  // CORRECÇÃO: verificar também navigator.onLine para evitar falso "offline"
  function _online()      { return global.isOnline !== false && (navigator.onLine !== false); }
  function _toast(m, t)   { if (typeof global.toast === 'function') global.toast(m, t); }
  function _log(t, a, d)  { if (typeof global.logAction === 'function') global.logAction(t, a, d); }
  function _dbGet(s, id)  { return typeof global.dbGet === 'function' ? global.dbGet(s, id)  : Promise.resolve(null); }
  function _dbPut(s, o)   { return typeof global.dbPut === 'function' ? global.dbPut(s, o)   : Promise.resolve(); }
  function _dbDel(s, id)  { return typeof global.dbDel === 'function' ? global.dbDel(s, id)  : Promise.resolve(); }
  function _dbAll(s)      { return typeof global.dbAll === 'function' ? global.dbAll(s)       : Promise.resolve([]); }
  function _openMo(id)    { if (typeof global.openMo  === 'function') global.openMo(id); }
  function _closeMo(id)   { if (typeof global.closeMo === 'function') global.closeMo(id); }

  // ── Estado interno ────────────────────────────────────────────────
  let _comunicadosInited = false;
  let _currentChatComId  = null;
  let _currentConvId     = null;
  let _chatListener      = null;
  let _convListener      = null;
  let _chatComOffset     = 0;
  let _chatComAllMsgs    = [];
  let _chatComMsgCount   = 0;
  let _convOffset        = 0;
  let _convAllMsgs       = [];
  let _convPrivMsgCount2 = 0;
  let _convSelectedUsers = [];

  const _CHAT_PAGE_SIZE = 30;
  const _CONV_PAGE_SIZE = 30;
  const _REACOES        = ['👍','✅','❤️','😮','🙏'];

  // ── Fila offline ──────────────────────────────────────────────────
  const _offlineQueue = { chat: [], conv: [] };
  // Contadores derivados dos snapshots completos, nunca de incrementos/decrementos isolados.
  let _officialUnreadCount = 0;
  let _chatUnreadCount = 0;
  let _convUnreadCount = 0;

  // ── Typing indicator ──────────────────────────────────────────────
  let _typingTimerChat    = null;
  let _typingTimerConv    = null;
  let _typingDebounceChat = null;
  let _typingDebounceConv = null;
  let _typingListenerChat = null;
  let _typingListenerConv = null;

  // ─────────────────────────────────────────────────────────────────
  // UTILITÁRIOS
  // ─────────────────────────────────────────────────────────────────

  function _esc(str) {
    return String(str || '')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }

  // ─────────────────────────────────────────────────────────────────
  // FILA OFFLINE
  // ─────────────────────────────────────────────────────────────────

  function _renderOfflineNotice(type) {
    const noticeId = type === 'chat' ? 'chat-com-offline-notice' : 'conv-priv-offline-notice';
    const countId  = type === 'chat' ? 'chat-com-queue-count'    : 'conv-priv-queue-count';
    const q   = _offlineQueue[type];
    const el  = document.getElementById(noticeId);
    const cnt = document.getElementById(countId);
    if (el)  el.style.display = q.length ? '' : 'none';
    if (cnt) cnt.textContent  = q.length;
  }

  async function _flushOfflineQueue() {
    if (!_SB() || !_online()) return;
    const { db, doc: _doc, collection: _col, setDoc, updateDoc } = _SB();
    // Chat de comunicados
    while (_offlineQueue.chat.length) {
      const msg = _offlineQueue.chat[0];
      try {
        await setDoc(_doc(_col(db, 'chat_comunicados'), msg.id), msg);
        _offlineQueue.chat.shift();
      } catch(e) { break; }
    }
    // Conversas privadas
    while (_offlineQueue.conv.length) {
      const item = _offlineQueue.conv[0];
      try {
        await setDoc(_doc(_col(db, 'msgs_conversas'), item.msg.id), item.msg);
        await updateDoc(_doc(_col(db, 'conversas_privadas'), item.convId), item.meta);
        _offlineQueue.conv.shift();
      } catch(e) { break; }
    }
    _renderOfflineNotice('chat');
    _renderOfflineNotice('conv');
  }

  global.addEventListener('online', () => setTimeout(_flushOfflineQueue, 1500));

  // ─────────────────────────────────────────────────────────────────
  // TYPING INDICATOR
  // ─────────────────────────────────────────────────────────────────

  function _setTyping(type, convOrComId) {
    if (type === 'chat') {
      clearTimeout(_typingDebounceChat);
      _typingDebounceChat = setTimeout(() => _doSetTyping(type, convOrComId), 300);
    } else {
      clearTimeout(_typingDebounceConv);
      _typingDebounceConv = setTimeout(() => _doSetTyping(type, convOrComId), 300);
    }
  }

  function _doSetTyping(type, convOrComId) {
    if (!_SB() || !_online() || !_user()) return;
    try {
      const { db, doc: _doc, collection: _col, setDoc, deleteDoc } = _SB();
      const typingId = `typing_${type}_${convOrComId}_${_user().id}`;
      setDoc(_doc(_col(db, 'typing_indicators'), typingId), {
        userId: _user().id, nome: _user().nome,
        context: convOrComId, type, ts: Date.now()
      }).catch(() => {});
      clearTimeout(type === 'chat' ? _typingTimerChat : _typingTimerConv);
      const t = setTimeout(() => {
        deleteDoc(_doc(_col(db, 'typing_indicators'), typingId)).catch(() => {});
      }, 4000);
      if (type === 'chat') _typingTimerChat = t; else _typingTimerConv = t;
    } catch(e) {}
  }

  function _listenTyping(type, contextId, indicatorEl) {
    if (!_SB() || !_online() || !indicatorEl) return;
    try {
      const { db, collection, onSnapshot, query, where } = _SB();
      const unsub = onSnapshot(
        query(collection(db, 'typing_indicators'), where('context', '==', contextId), where('type', '==', type)),
        snap => {
          const others = snap.docs.map(d => d.data())
            .filter(d => d.userId !== _user().id && (Date.now() - d.ts) < 6000);
          if (others.length) {
            const nomes = others.map(d => d.nome.split(' ')[0]).join(', ');
            indicatorEl.style.display = '';
            indicatorEl.innerHTML = `<div class="chat-typing-dots"><span></span><span></span><span></span></div><span>${_esc(nomes)} está a escrever...</span>`;
          } else {
            indicatorEl.style.display = 'none';
            indicatorEl.innerHTML = '';
          }
        }
      );
      if (type === 'chat') { if (_typingListenerChat) try { _typingListenerChat(); } catch(e) {} _typingListenerChat = unsub; }
      else { if (_typingListenerConv) try { _typingListenerConv(); } catch(e) {} _typingListenerConv = unsub; }
    } catch(e) {}
  }

  // ─────────────────────────────────────────────────────────────────
  // CONTADOR DE CARACTERES
  // ─────────────────────────────────────────────────────────────────

  function _setupCharCounter(inputId, counterId) {
    const inp = document.getElementById(inputId);
    const cnt = document.getElementById(counterId);
    if (!inp || !cnt) return;
    inp.addEventListener('input', () => {
      const len = inp.value.length;
      cnt.textContent = len + '/1000';
      cnt.style.color = len > 900 ? '#ef4444' : len > 700 ? '#f59e0b' : 'var(--tx3)';
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // BANNER DE NOVAS MENSAGENS
  // ─────────────────────────────────────────────────────────────────

  function _checkNewMsgsBanner(bodyId, bannerId, countId, prevCount, newCount) {
    const body = document.getElementById(bodyId);
    if (!body) return newCount;
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
    if (atBottom) {
      body.scrollTop = body.scrollHeight;
      const banner = document.getElementById(bannerId);
      if (banner) banner.style.display = 'none';
    } else if (newCount > prevCount) {
      const diff = newCount - prevCount;
      const banner = document.getElementById(bannerId);
      const cnt    = document.getElementById(countId);
      if (banner) banner.style.display = '';
      if (cnt)    cnt.textContent = diff;
    }
    return newCount;
  }

  // ─────────────────────────────────────────────────────────────────
  // BADGE GLOBAL NO NAV (comunicados não lidos)
  // ─────────────────────────────────────────────────────────────────

  function _setBadgeCount(id, count) {
    const badge = document.getElementById(id);
    if (!badge) return;
    const value = Math.max(0, Number(count) || 0);
    badge.textContent = String(value);
    badge.style.display = value > 0 ? '' : 'none';
  }

  function _refreshUnreadBadges() {
    // O badge principal agrega comunicados oficiais e mensagens dos chats.
    // As conversas privadas ficam no contador próprio para evitar dupla contagem.
    const comCount = _officialUnreadCount + _chatUnreadCount;
    _setBadgeCount('com-badge', comCount);
    _setBadgeCount('com-badge-sub', comCount);
    _setBadgeCount('conv-badge', _convUnreadCount);
    _atualizarNavBadge();
  }

  function _atualizarNavBadge() {
    const navBtn = document.querySelector('.nav-btn[data-tab="comunicados"]');
    if (!navBtn) return;
    let badge = navBtn.querySelector('.nav-chat-badge');
    const total = Math.max(0,_officialUnreadCount) + Math.max(0,_chatUnreadCount) + Math.max(0,_convUnreadCount);
    if (total > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nav-chat-badge';
        badge.style.cssText = 'position:absolute;top:-4px;right:-4px;background:#ef4444;color:#fff;border-radius:50%;width:16px;height:16px;font-size:9px;display:flex;align-items:center;justify-content:center;font-weight:700;animation:sge-badge-pulse 1.6s ease-in-out infinite';
        navBtn.style.position = 'relative';
        navBtn.appendChild(badge);
      }
      badge.textContent = total > 99 ? '99+' : String(total);
      badge.style.display = '';
    } else if (badge) {
      badge.remove();
    }
  }

  /** Compatibilidade com chamadas externas antigas; o próximo snapshot reconcilia o total real. */
  function _incrementarBadgeComunicados() {
    _chatUnreadCount += 1;
    _refreshUnreadBadges();
  }

  /** Recalcular a partir dos dados persistidos, sem subtracções aproximadas. */
  function _limparBadgeComunicado() {
    if (typeof global.loadComunicados === 'function') {
      Promise.resolve(global.loadComunicados()).catch(() => {});
    } else {
      _officialUnreadCount = 0;
      _refreshUnreadBadges();
    }
  }

  /** O watcher das mensagens privadas recalcula o contador após a marcação como lida. */
  function _limparBadgeConversa() {
    if (_user()) _recountPrivateUnread(_user());
    else _refreshUnreadBadges();
  }

  // ─────────────────────────────────────────────────────────────────
  // REAÇÕES EM COMUNICADOS
  // ─────────────────────────────────────────────────────────────────

  async function _toggleReacao(comId, emoji) {
    await _atualizarComunicado(comId, com => {
      if (!com.reacoes) com.reacoes = {};
      if (!com.reacoes[emoji]) com.reacoes[emoji] = [];
      const idx = com.reacoes[emoji].indexOf(_user().id);
      if (idx >= 0) com.reacoes[emoji].splice(idx, 1);
      else com.reacoes[emoji].push(_user().id);
      return com;
    });
    loadComunicados();
  }

  function _renderReacoes(com) {
    const reacoes = com.reacoes || {};
    const pills = _REACOES.map(emoji => {
      const users = reacoes[emoji] || [];
      const mine  = users.includes(_user().id);
      return `<button class="com-reaction-pill${mine ? ' active' : ''}" data-cid="${_esc(com.id)}" data-emoji="${emoji}" title="${users.length} pessoa(s)">
        ${emoji} <span class="rpcount">${users.length || ''}</span>
      </button>`;
    }).join('');
    return `<div class="com-reactions">${pills}</div>`;
  }

  // ─────────────────────────────────────────────────────────────────
  // WATCHER EM TEMPO REAL — COMUNICADOS, CHAT, CONVERSAS
  // Arranca um único conjunto de listeners após login.
  // Actualiza badges IMEDIATAMENTE ao chegar nova mensagem.
  // ─────────────────────────────────────────────────────────────────

  let _watchersAtivos = false;
  let _unsubWatcherCom  = null;
  let _unsubWatcherChat = null;
  let _unsubWatcherConv = null;
  let _unsubWatcherMembership = null;
  let _userConvIds = new Set();
  let _privateMessagesSnapshot = [];
  let _chatMessagesSnapshot = [];
  let _visibleComIds = new Set();
  let _browserNotifPermission = false;
  // O primeiro snapshot contém o histórico existente; não é uma chegada nova.
  let _primeiraCargaCom = true;
  let _primeiraCargaChat = true;
  let _primeiraCargaConv = true;

  async function _pedirPermissaoNotifBrowser() {
    if (!('Notification' in global)) return false;
    if (Notification.permission === 'granted') { _browserNotifPermission = true; return true; }
    if (Notification.permission === 'denied')  return false;
    try {
      const perm = await Notification.requestPermission();
      _browserNotifPermission = perm === 'granted';
      return _browserNotifPermission;
    } catch(e) { return false; }
  }

  function _dispararNotifBrowser(titulo, corpo) {
    if (!_browserNotifPermission || !('Notification' in global) || Notification.permission !== 'granted') return;
    try { new Notification(titulo, { body: corpo, icon: '/favicon.ico' }); } catch(e) {}
  }

  function _sgeFlashTitle(msg) {
    if (!msg) return;
    let orig = document.title;
    let count = 0;
    const iv = setInterval(() => {
      document.title = count % 2 === 0 ? msg : orig;
      if (++count >= 10) { clearInterval(iv); document.title = orig; }
    }, 900);
  }

  // ════════════════════════════════════════════════════════════════
// SUBSTITUIR FUNÇÃO _iniciarWatchersComunicados COMPLETA
// ════════════════════════════════════════════════════════════════

function _iniciarWatchersComunicados() {
    if (_watchersAtivos) return;
    if (!_SB() || !_user()) return;
    _watchersAtivos = true;
    _primeiraCargaCom = true;
    _primeiraCargaChat = true;
    _primeiraCargaConv = true;
    _officialUnreadCount = 0;
    _chatUnreadCount = 0;
    _convUnreadCount = 0;
    _refreshUnreadBadges();
    
    _pedirPermissaoNotifBrowser();
    
    const { db, collection, onSnapshot, query, where } = _SB();
    const me = _user();
    
    // ── Watcher: novos comunicados oficiais ───────────────────────
    if (_unsubWatcherCom) try { _unsubWatcherCom(); } catch(e) {}
    try {
        _unsubWatcherCom = onSnapshot(collection(db, 'comunicados_store'), (snap) => {
            const notificarNovos = !_primeiraCargaCom;
            _primeiraCargaCom = false;
            const all = snap.docs.map(d => d.data ? d.data() : d).filter(Boolean);
            const visible = all.filter(item => _comVisivelPara(item, me) && _hasComunicadoContent(item));
            _visibleComIds = new Set(visible.map(item => String(item.id || item.comId || '')).filter(Boolean));
            _officialUnreadCount = visible.filter(item => !(item.visualizacoes && item.visualizacoes[me.id])).length;
            _refreshUnreadBadges();

            snap.docChanges().forEach(ch => {
                if (ch.type !== 'added') return;
                const item = ch.doc.data ? ch.doc.data() : ch.doc;
                if (!item || !item.ts) return;
                if (notificarNovos && item.autorId !== me.id && _comVisivelPara(item, me)) {
                    const jaVisto = item.visualizacoes && item.visualizacoes[me.id];
                    if (!jaVisto) {
                        _dispararNotifBrowser('📢 ' + (item.titulo || 'Novo Comunicado'),
                            item.corpo ? item.corpo.slice(0, 80) : '');
                        _sgeFlashTitle('📢 Novo comunicado!');
                    }
                }
                if (_activeTab() === 'comunicados' && typeof global.loadComunicados === 'function') {
                    global.loadComunicados();
                }
            });
        });
    } catch(e) { console.warn('[SGE-COM] Watcher comunicados:', e.message); }
    
    // ── Watcher: novas mensagens de chat de comunicados ───────────
    if (_unsubWatcherChat) try { _unsubWatcherChat(); } catch(e) {}
    try {
        _unsubWatcherChat = onSnapshot(collection(db, 'chat_comunicados'), (snap) => {
            const notificarNovos = !_primeiraCargaChat;
            _primeiraCargaChat = false;
            const messages = snap.docs.map(d => ({id:d.id,...(d.data ? d.data() : d)}));
            _chatMessagesSnapshot = messages;
            _chatUnreadCount = messages.filter(m =>
                _visibleComIds.has(String(m.comId || '')) &&
                m.autorId !== me.id &&
                m.comId !== _currentChatComId &&
                !!m.ts &&
                (String(m.texto || '').trim() || (m.anexo && m.anexo.nome)) &&
                !(m.lidoPor && m.lidoPor[me.id])
            ).length;
            _refreshUnreadBadges();

            snap.docChanges().forEach(ch => {
                if (ch.type !== 'added') return;
                const m = ch.doc.data ? ch.doc.data() : ch.doc;
                if (!m || !m.ts || !(String(m.texto || '').trim() || (m.anexo && m.anexo.nome))) return;
                const unread = !(m.lidoPor && m.lidoPor[me.id]);
                if (notificarNovos && unread && m.autorId !== me.id && _currentChatComId !== m.comId) {
                    _dispararNotifBrowser('💬 ' + (m.autorNome || '?'),
                        m.texto ? m.texto.slice(0, 80) : '');
                    _sgeFlashTitle('💬 Nova mensagem!');
                }
                if (_currentChatComId === m.comId && !_chatComAllMsgs.find(x => x.id === m.id)) {
                    _chatComAllMsgs.push(m);
                    _renderMensagensChat(_chatComAllMsgs.length - 1);
                }
            });
        });
    } catch(e) { console.warn('[SGE-COM] Watcher chat:', e.message); }
    
    // ── Watcher: conversas a que este utilizador pertence ─────────
    // O contador privado só pode considerar mensagens destas conversas.
    _userConvIds = new Set();
    _privateMessagesSnapshot = [];
    if (_unsubWatcherMembership) try { _unsubWatcherMembership(); } catch(e) {}
    try {
        _unsubWatcherMembership = onSnapshot(
            query(collection(db, 'conversas_privadas'), where('membros', 'array-contains', me.id)),
            snap => {
                _userConvIds = new Set(snap.docs.map(d => String((d.data ? d.data() : d).id || d.id)));
                _recountPrivateUnread(me);
            },
            err => console.warn('[SGE-COM] Watcher de pertença às conversas:', err.message)
        );
    } catch(e) { console.warn('[SGE-COM] Watcher de pertença às conversas:', e.message); }

    // ── Watcher: conversas privadas (novas mensagens) ─────────────
    if (_unsubWatcherConv) try { _unsubWatcherConv(); } catch(e) {}
    try {
        _unsubWatcherConv = onSnapshot(collection(db, 'msgs_conversas'), (snap) => {
            const notificarNovos = !_primeiraCargaConv;
            _primeiraCargaConv = false;
            _privateMessagesSnapshot = snap.docs.map(d => ({id:d.id,...(d.data ? d.data() : d)}));
            _recountPrivateUnread(me);

            snap.docChanges().forEach(ch => {
                if (ch.type !== 'added') return;
                const m = ch.doc.data ? ch.doc.data() : ch.doc;
                if (!m || !m.ts || !String(m.texto || '').trim()) return;
                const unread = !(m.lidoPor && m.lidoPor[me.id]);
                if (notificarNovos && unread && m.autorId !== me.id && _currentConvId !== m.convId) {
                    _dispararNotifBrowser('💬 Mensagem privada de ' + (m.autorNome || '?'),
                        m.texto ? m.texto.slice(0, 80) : '');
                    _sgeFlashTitle('💬 Nova mensagem privada!');
                }
                if (_currentConvId === m.convId) {
                    if (!_convAllMsgs.find(x => x.id === m.id)) {
                        _convAllMsgs.push(m);
                        _renderMensagensConversa(_convAllMsgs.length - 1);
                    }
                    if (m.autorId !== me.id && SB && _online()) {
                        SB.updateDoc(SB.doc(SB.db, 'msgs_conversas', m.id), {
                            [`lidoPor.${me.id}`]: Date.now()
                        }).catch(() => {});
                    }
                }
            });
        });
    } catch(e) { console.warn('[SGE-COM] Watcher msgs:', e.message); }
    
    console.log('[SGE-COM] ✅ Watchers de comunicados/chat/conversas activos.');
}

  function _pararWatchersComunicados() {
    _watchersAtivos = false;
    _primeiraCargaCom = _primeiraCargaChat = _primeiraCargaConv = true;
    _userConvIds = new Set();
    _privateMessagesSnapshot = [];
    _chatMessagesSnapshot = [];
    _visibleComIds = new Set();
    _officialUnreadCount = _chatUnreadCount = _convUnreadCount = 0;
    _refreshUnreadBadges();
    [_unsubWatcherCom, _unsubWatcherChat, _unsubWatcherConv, _unsubWatcherMembership].forEach(u => {
      if (u) try { u(); } catch(e) {}
    });
    _unsubWatcherCom = _unsubWatcherChat = _unsubWatcherConv = _unsubWatcherMembership = null;
  }

  function _activeTab() {
    const p = document.querySelector('.tab-pane.active');
    return p ? p.id.replace('tab-', '') : '';
  }

  // ─────────────────────────────────────────────────────────────────
  // VERIFICAR VISIBILIDADE DO COMUNICADO
  // ─────────────────────────────────────────────────────────────────

  function _hasComunicadoContent(com) {
    return !!(String(com && com.titulo || '').trim() ||
      String(com && com.corpo || '').trim() ||
      (com && com.anexo && String(com.anexo.nome || '').trim()));
  }

  function _recountPrivateUnread(me) {
    _convUnreadCount = _privateMessagesSnapshot.filter(m =>
      _userConvIds.has(String(m.convId || '')) &&
      m.autorId !== me.id &&
      m.convId !== _currentConvId &&
      !!m.ts &&
      String(m.texto || '').trim() &&
      !(m.lidoPor && m.lidoPor[me.id])
    ).length;
    _refreshUnreadBadges();
  }

  function _comVisivelPara(com, user) {
    if (!com || !user) return false;
    if (com.removidoDe && com.removidoDe[user.id]) return false;
    if (com.publico === 'todos') return true;
    if (com.publico === 'professores' && (user.role === 'teacher' || user.role === 'admin')) return true;
    if (com.publico === 'turma') {
      if (user.role === 'admin') return true;
      const classes = user.classes || [];
      return classes.some(c => com.turma && com.turma.toUpperCase().includes(c.toUpperCase()));
    }
    if (user.role === 'admin') return true;
    return false;
  }

  // ─────────────────────────────────────────────────────────────────
  // INIT — configura toda a aba de Comunicados
  // ─────────────────────────────────────────────────────────────────

  function initComunicados() {
    if (_comunicadosInited) { loadComunicados(); return; }
    _comunicadosInited = true;

    // ── Injectar CSS dos ticks de estado ────────────────────────────
    if (!document.getElementById('sge-com-msg-styles')) {
      const s = document.createElement('style');
      s.id = 'sge-com-msg-styles';
      s.textContent = `
        .msg-status { display:inline-flex;align-items:center;gap:1px;font-size:10px;margin-left:2px;vertical-align:middle;user-select:none; }
        .msg-status.enviado   { color:rgba(255,255,255,0.55); }
        .msg-status.entregue  { color:rgba(255,255,255,0.75); }
        .msg-status.lido      { color:#a8d8f0; }
        .msg-tick::before       { content:'✔'; }
        .msg-tick-duplo::before { content:'✔✔'; }
        .msg-tick-relogio::before { content:'🕐'; font-size:9px; }
        .chat-msg-meta {
          display:flex;align-items:center;justify-content:flex-end;
          gap:2px;font-size:10px;margin-top:3px;
          color:rgba(255,255,255,0.65);
        }
        .chat-msg-bubble:not(.me) .chat-msg-meta { color:var(--tx3,#888); }
        .chat-msg-bubble:not(.me) .msg-status { display:none !important; }
        .chat-msg-row { margin-bottom:4px; }
      `;
      document.head.appendChild(s);
    }

    const isAdmin = _user() && _user().role === 'admin';

    // Mostrar acções de admin
    const adminActions = document.getElementById('com-admin-actions');
    if (adminActions && isAdmin) adminActions.style.display = '';

    // Botão Nova Conversa
    const btnNovaConv = document.getElementById('btn-nova-conversa');
    if (btnNovaConv) { btnNovaConv.style.display = ''; btnNovaConv.addEventListener('click', abrirModalNovaConversa); }

    // Sub-abas: Comunicados / Conversas
    document.querySelectorAll('[data-comsub]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-comsub]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const sub = btn.dataset.comsub;
        const pCom  = document.getElementById('com-painel-comunicados');
        const pConv = document.getElementById('com-painel-conversas');
        if (pCom)  pCom.style.display  = sub === 'comunicados' ? '' : 'none';
        if (pConv) pConv.style.display = sub === 'conversas'   ? '' : 'none';
        if (adminActions) adminActions.style.display = (sub === 'comunicados' && isAdmin) ? '' : 'none';
        if (btnNovaConv) btnNovaConv.style.display = sub === 'conversas' ? '' : 'none';
        if (sub === 'conversas') loadConversas();
      });
    });

    // Botão novo comunicado
    const btnNovo = document.getElementById('btn-novo-comunicado');
    if (btnNovo) btnNovo.addEventListener('click', () => {
      ['nc-titulo','nc-corpo'].forEach(id => { const el = document.getElementById(id); if(el) el.value = ''; });
      const fi = document.getElementById('nc-anexo-file'); if(fi) fi.value = '';
      const prev = document.getElementById('nc-anexo-preview'); if(prev) prev.textContent = '';
      const rmBtn = document.getElementById('btn-nc-anexo-rm'); if(rmBtn) rmBtn.style.display = 'none';
      _openMo('mo-novo-comunicado');
    });

    // Público-alvo
    const ncPublico = document.getElementById('nc-publico');
    if (ncPublico) ncPublico.addEventListener('change', () => {
      const grp = document.getElementById('nc-turma-group');
      if (grp) grp.style.display = ncPublico.value === 'turma' ? '' : 'none';
    });

    // Preview do anexo
    const anexoFile = document.getElementById('nc-anexo-file');
    const anexoRm   = document.getElementById('btn-nc-anexo-rm');
    const anexoPrev = document.getElementById('nc-anexo-preview');
    if (anexoFile) {
      anexoFile.addEventListener('change', () => {
        const f = anexoFile.files[0];
        if (f) {
          if (f.size > 5 * 1024 * 1024) { _toast('Ficheiro demasiado grande (máx. 5 MB).', 'error'); anexoFile.value = ''; return; }
          if (anexoPrev) anexoPrev.innerHTML = '📎 <strong>'+_esc(f.name)+'</strong> ('+Math.round(f.size/1024)+' KB)';
          if (anexoRm)   anexoRm.style.display = '';
        } else {
          if (anexoPrev) anexoPrev.textContent = '';
          if (anexoRm)   anexoRm.style.display = 'none';
        }
      });
    }
    if (anexoRm) {
      anexoRm.addEventListener('click', () => {
        if (anexoFile) anexoFile.value = '';
        if (anexoPrev) anexoPrev.textContent = '';
        anexoRm.style.display = 'none';
      });
    }

    // Publicar comunicado
    const btnPublicar = document.getElementById('btn-nc-publicar');
    if (btnPublicar) btnPublicar.addEventListener('click', _publicarComunicado);

    // Chat de comunicado — setup
    const btnSendChat = document.getElementById('btn-chat-com-send');
    if (btnSendChat) btnSendChat.addEventListener('click', () => _enviarMsgChat());
    const chatInput = document.getElementById('chat-com-input');
    if (chatInput) {
      chatInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); _enviarMsgChat(); } });
      chatInput.addEventListener('input', () => { if (_currentChatComId) _setTyping('chat', _currentChatComId); });
    }
    _setupCharCounter('chat-com-input', 'chat-com-charcount');

    // Chat de conversa privada — setup
    const btnSendConv = document.getElementById('btn-conv-priv-send');
    if (btnSendConv) btnSendConv.addEventListener('click', () => _enviarMsgConversa());
    const convInput = document.getElementById('conv-priv-input');
    if (convInput) {
      convInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); _enviarMsgConversa(); } });
      convInput.addEventListener('input', () => { if (_currentConvId) _setTyping('conv', _currentConvId); });
    }
    _setupCharCounter('conv-priv-input', 'conv-priv-charcount');

    // Edição do nome da conversa
    const convNameInput = document.getElementById('conv-priv-title-input');
    if (convNameInput) {
      convNameInput.addEventListener('change', async () => {
        if (!_currentConvId) return;
        const novoNome = convNameInput.value.trim();
        if (!novoNome) return;
        if (_SB() && _online()) {
          try {
            const { db, doc: _doc, collection: _col, updateDoc } = _SB();
            await updateDoc(_doc(_col(db, 'conversas_privadas'), _currentConvId), { nomeCustom: novoNome });
          } catch(e) {}
        }
        try {
          const c = await _dbGet('conversas_store', _currentConvId);
          if (c) { c.nomeCustom = novoNome; await _dbPut('conversas_store', c).catch(() => {}); }
        } catch(e) {}
        _toast('Nome da conversa actualizado.', 'success');
      });
    }

    // Modal nova conversa: pesquisa
    const searchInput = document.getElementById('conv-search-user');
    if (searchInput) searchInput.addEventListener('input', _renderUserPickerList);

    const btnIniciar = document.getElementById('btn-iniciar-conversa');
    if (btnIniciar) btnIniciar.addEventListener('click', iniciarConversa);

    if (btnNovaConv) btnNovaConv.style.display = 'none';

    // Activar botão de notificações do browser se existir
    const btnNotifBrowser = document.getElementById('btn-ativar-notif-browser');
    if (btnNotifBrowser) {
      const granted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
      btnNotifBrowser.textContent = granted ? '🔔 Notificações Activas' : '🔕 Activar Notificações';
      btnNotifBrowser.addEventListener('click', async () => {
        const ok = await _pedirPermissaoNotifBrowser();
        if (ok) { btnNotifBrowser.textContent = '🔔 Notificações Activas'; _toast('✅ Notificações do browser activadas.', 'success'); }
        else _toast('Permissão negada.', 'warning');
      });
    }

    loadComunicados();
  }

  // ─────────────────────────────────────────────────────────────────
  // PUBLICAR COMUNICADO
  // ─────────────────────────────────────────────────────────────────

  async function _publicarComunicado() {
    const btnPublicar = document.getElementById('btn-nc-publicar');
    const titulo  = (document.getElementById('nc-titulo')?.value || '').trim();
    const corpo   = (document.getElementById('nc-corpo')?.value  || '').trim();
    if (!titulo || !corpo) { _toast('Preencha título e mensagem.', 'warning'); return; }
    const publico         = document.getElementById('nc-publico')?.value || 'todos';
    const turma           = document.getElementById('nc-turma')?.value?.trim()  || '';
    const tipo            = document.getElementById('nc-tipo')?.value   || 'info';
    const permitirResposta= document.getElementById('nc-permitir-resposta')?.checked || false;

    // Processar anexo
    let anexo = null;
    const fileInput = document.getElementById('nc-anexo-file');
    const file = fileInput?.files?.[0];
    if (file) {
      if (btnPublicar) { btnPublicar.disabled = true; btnPublicar.textContent = '⏳ A processar ficheiro...'; }
      try {
        const base64 = await new Promise((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(r.result); r.onerror = () => rej(new Error('Erro ao ler ficheiro'));
          r.readAsDataURL(file);
        });
        anexo = { nome: file.name, tipo: file.type, tamanho: file.size, data: base64 };
      } catch(e) {
        _toast('Erro ao processar ficheiro: '+e.message, 'error');
        if (btnPublicar) { btnPublicar.disabled = false; btnPublicar.textContent = '📢 Publicar'; }
        return;
      }
      if (btnPublicar) { btnPublicar.disabled = false; btnPublicar.textContent = '📢 Publicar'; }
    }

    const comId = 'com_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
    const com = {
      id: comId, titulo, corpo, tipo, publico,
      turma: publico === 'turma' ? turma : '',
      permitirResposta, anexo,
      autorId: _user().id, autorNome: _user().nome,
      criadoEm: new Date().toISOString(), ts: Date.now(),
      visualizacoes: {}, reacoes: {}, removidoDe: {},
      _updatedAt: Date.now()
    };

    // Guardar localmente primeiro (instantâneo)
    await _dbPut('comunicados_store', com).catch(() => {});

    // Enviar ao Supabase
    if (_SB() && _online()) {
      try {
        const comFB = {...com};
        if (comFB.anexo?.data && comFB.anexo.data.length > 500000) {
          _toast('⚠️ Ficheiro demasiado grande para sincronizar na nuvem. Outros utilizadores verão um aviso.', 'warning', 7000);
          comFB.anexo = { nome: com.anexo.nome, tipo: com.anexo.tipo, tamanho: com.anexo.tamanho, data: null, aviso: '⚠️ Ficheiro demasiado grande — disponível apenas no dispositivo de origem.' };
        }
        const { db, doc: _doc, collection: _col, setDoc } = _SB();
        await setDoc(_doc(_col(db, 'comunicados_store'), comId), comFB);
      } catch(e) {
        const isPerm = e.code === 'permission-denied' || (e.message||'').includes('permission');
        if (isPerm) _toast('⚠️ Comunicado guardado localmente. Actualize as Regras Supabase.', 'warning');
      }
    }

    _closeMo('mo-novo-comunicado');
    _toast('📢 Comunicado publicado!', 'success');
    loadComunicados();
  }

  // ─────────────────────────────────────────────────────────────────
  // CARREGAR COMUNICADOS
  // ─────────────────────────────────────────────────────────────────

  async function loadComunicados() {
    if (!_user()) return;
    const container = document.getElementById('comunicados-container');
    if (!container) return;
    container.innerHTML = '<div style="color:var(--tx3);font-size:13px;padding:20px;text-align:center">A carregar comunicados...</div>';

    let coms = [];
    const fbClient = _SB();
    const onlineAgora = _online() && navigator.onLine !== false;

    if (fbClient && onlineAgora) {
      try {
        const { db, collection, getDocs } = fbClient;
        const snap = await getDocs(collection(db, 'comunicados_store'));
        coms = snap.docs.map(d => d.data ? d.data() : d).filter(Boolean);
        for (const c of coms) await _dbPut('comunicados_store', c).catch(() => {});
      } catch(e) { coms = await _getLocalComunicados(); }
    } else { coms = await _getLocalComunicados(); }

    coms.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    const visibleAll = coms.filter(c => _comVisivelPara(c, _user()) && _hasComunicadoContent(c));
    _officialUnreadCount = visibleAll.filter(c => !(c.visualizacoes && c.visualizacoes[_user().id])).length;
    _refreshUnreadBadges();
    let visible = visibleAll;
    const _comQ = (document.getElementById('com-search')?.value||'').toLowerCase().trim();
    if (_comQ) visible = visible.filter(c => (c.titulo||'').toLowerCase().includes(_comQ)||(c.corpo||'').toLowerCase().includes(_comQ));

    if (!visible.length) {
      container.innerHTML = '<div class="empty"><div class="empty-ico">📭</div><h3>Sem comunicados</h3><p>Nenhum comunicado disponível para si.</p></div>';
      return;
    }

    const unreadChatByCom = new Map();
    _chatMessagesSnapshot.forEach(m=>{
      if(!visibleAll.some(c=>String(c.id||c.comId||'')===String(m.comId||''))||
         m.autorId===_user().id||!m.ts||
         !(String(m.texto||'').trim()||(m.anexo&&m.anexo.nome))||
         (m.lidoPor&&m.lidoPor[_user().id]))return;
      const key=String(m.comId||'');
      unreadChatByCom.set(key,(unreadChatByCom.get(key)||0)+1);
    });
    const tipoIcons  = { info:'ℹ️', aviso:'⚠️', urgente:'🚨' };
    const tipoBg     = { info:'rgba(59,130,246,.08)', aviso:'rgba(245,158,11,.08)', urgente:'rgba(239,68,68,.08)' };
    const tipoBorder = { info:'rgba(59,130,246,.3)',  aviso:'rgba(245,158,11,.3)',  urgente:'rgba(239,68,68,.4)' };
    const isAdm = _user().role === 'admin';

    container.innerHTML = visible.map(com => {
      const lido    = com.visualizacoes && com.visualizacoes[_user().id];
      const icon    = tipoIcons[com.tipo]  || 'ℹ️';
      const bg      = tipoBg[com.tipo]     || tipoBg.info;
      const border  = tipoBorder[com.tipo] || tipoBorder.info;
      const dt      = com.criadoEm ? new Date(com.criadoEm).toLocaleString('pt-AO', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '';
      const vizCount = com.visualizacoes ? Object.keys(com.visualizacoes).length : 0;
      const publico_label = com.publico === 'todos' ? '👥 Todos' : com.publico === 'professores' ? '🎓 Professores' : `🏫 Turma ${_esc(com.turma)}`;
      const anexoHtml = com.anexo?.nome
        ? (com.anexo.data
          ? `<a href="${com.anexo.data}" download="${_esc(com.anexo.nome)}" class="com-attachment">📎 ${_esc(com.anexo.nome)} <span style="font-size:10px;color:var(--tx3)">(${Math.round((com.anexo.tamanho||0)/1024)} KB)</span></a>`
          : `<div class="com-attachment" style="opacity:.6">📎 ${_esc(com.anexo.nome)} <span style="font-size:10px">${com.anexo.aviso||'Ficheiro não disponível neste dispositivo'}</span></div>`)
        : '';
      return `<div class="card" style="border:1px solid ${border};background:${bg};position:relative${!lido ? ';box-shadow:0 0 0 2px '+border : ''}">
        ${!lido ? '<div style="position:absolute;top:10px;right:10px;width:10px;height:10px;border-radius:50%;background:#ef4444;animation:pulseBadge 1.5s infinite"></div>' : ''}
        <div style="display:flex;align-items:flex-start;gap:12px">
          <div style="font-size:26px;flex-shrink:0">${icon}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:15px;font-weight:700;color:var(--tx);margin-bottom:4px">${_esc(com.titulo)}</div>
            <div style="font-size:12px;color:var(--tx3);margin-bottom:8px">por ${_esc(com.autorNome)} · ${dt} · ${publico_label}</div>
            <div style="font-size:13px;color:var(--tx2);line-height:1.6;white-space:pre-wrap">${_esc(com.corpo)}</div>
            ${anexoHtml}
            ${_renderReacoes(com)}
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
              ${!lido ? `<button class="btn btn-s btn-xs btn-com-marcar-lido" data-cid="${_esc(com.id)}">✅ Marcar como lido</button>` : '<span style="font-size:11px;color:var(--tx3)">✅ Lido</span>'}
              ${com.permitirResposta ? `<button class="btn btn-p btn-xs btn-com-chat" data-cid="${_esc(com.id)}" data-titulo="${_esc(com.titulo)}">💬 Chat${(unreadChatByCom.get(String(com.id))||0)>0?' · '+unreadChatByCom.get(String(com.id))+' por ler':''}</button>` : ''}
              ${isAdm ? `<button class="btn btn-s btn-xs btn-com-viz" data-cid="${_esc(com.id)}">👁️ ${vizCount} visualizações</button>
                <button class="btn btn-d btn-xs btn-com-del" data-cid="${_esc(com.id)}">🗑️ Remover</button>` : ''}
            </div>
          </div>
        </div>
      </div>`;
    }).join('');

    container.querySelectorAll('.btn-com-marcar-lido').forEach(btn => btn.addEventListener('click', () => marcarComunicadoLido(btn.dataset.cid)));
    container.querySelectorAll('.btn-com-chat').forEach(btn => btn.addEventListener('click', () => abrirChatComunicado(btn.dataset.cid, btn.dataset.titulo)));
    container.querySelectorAll('.btn-com-viz').forEach(btn => btn.addEventListener('click', () => verVisualizacoesComunicado(btn.dataset.cid)));
    container.querySelectorAll('.btn-com-del').forEach(btn => btn.addEventListener('click', () => removerComunicado(btn.dataset.cid)));
    container.querySelectorAll('.com-reaction-pill').forEach(btn => btn.addEventListener('click', () => _toggleReacao(btn.dataset.cid, btn.dataset.emoji)));
  }

  async function _getLocalComunicados() {
    try { return await _dbAll('comunicados_store'); } catch(e) { return []; }
  }

  async function marcarComunicadoLido(comId) {
    await _atualizarComunicado(comId, com => {
      if (!com.visualizacoes) com.visualizacoes = {};
      com.visualizacoes[_user().id] = Date.now();
      return com;
    });
    _limparBadgeComunicado(comId);
    // Actualizar DOM imediatamente
    try {
      document.querySelectorAll('#comunicados-container .card').forEach(card => {
        const btn = card.querySelector(`.btn-com-marcar-lido[data-cid="${comId}"]`);
        if (!btn) return;
        const dot = card.querySelector('[style*="border-radius:50%"][style*="#ef4444"]');
        if (dot) dot.remove();
        card.style.boxShadow = '';
        btn.outerHTML = '<span style="font-size:11px;color:var(--tx3)">✅ Lido</span>';
      });
    } catch(e) {}
    setTimeout(loadComunicados, 800);
  }

  async function removerComunicado(comId) {
    if (!confirm('Remover este comunicado de todos os utilizadores?')) return;
    if (_SB() && _online()) {
      try {
        const { db, doc: _doc, collection: _col, deleteDoc } = _SB();
        await deleteDoc(_doc(_col(db, 'comunicados_store'), comId));
      } catch(e) {}
    }
    await _dbDel('comunicados_store', comId).catch(() => {});
    _toast('Comunicado removido.', 'success');
    loadComunicados();
  }

  async function verVisualizacoesComunicado(comId) {
    const users = await _dbAll('users');
    const com   = await _getComunicado(comId);
    if (!com) return;
    const vizIds = com.visualizacoes ? Object.keys(com.visualizacoes) : [];
    const list   = document.getElementById('com-viz-list');
    if (list) {
      if (!vizIds.length) {
        list.innerHTML = '<div style="color:var(--tx3);font-size:13px;padding:20px;text-align:center">Nenhuma visualização ainda.</div>';
      } else {
        list.innerHTML = vizIds.map(uid => {
          const u  = users.find(x => x.id === uid);
          const ts = new Date(com.visualizacoes[uid]).toLocaleString('pt-AO');
          return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid var(--br)">
            <div><div style="font-size:13px;font-weight:600">${_esc(u ? u.nome : uid)}</div><div style="font-size:11px;color:var(--tx3)">${ts}</div></div>
            <button class="btn btn-d btn-xs btn-remove-viz" data-uid="${_esc(uid)}" data-cid="${_esc(comId)}">🗑️ Remover</button>
          </div>`;
        }).join('');
        list.querySelectorAll('.btn-remove-viz').forEach(btn => {
          btn.addEventListener('click', async () => {
            await _atualizarComunicado(btn.dataset.cid, c => { if (!c.removidoDe) c.removidoDe = {}; c.removidoDe[btn.dataset.uid] = true; return c; });
            btn.closest('div[style]').remove();
            loadComunicados();
          });
        });
      }
    }
    _openMo('mo-com-visualizacoes');
  }

  async function _getComunicado(comId) {
    if (_SB() && _online()) {
      try {
        const { db, doc: _doc, collection: _col, getDoc } = _SB();
        const snap = await getDoc(_doc(_col(db, 'comunicados_store'), comId));
        if (snap.exists()) return snap.data ? snap.data() : snap;
      } catch(e) {}
    }
    try { return await _dbGet('comunicados_store', comId); } catch(e) { return null; }
  }

  async function _atualizarComunicado(comId, updateFn) {
    let com = await _getComunicado(comId);
    if (!com) return;
    com = updateFn(com);
    com._updatedAt = Date.now();
    await _dbPut('comunicados_store', com).catch(() => {});
    if (_SB() && _online()) {
      try {
        const { db, doc: _doc, collection: _col, setDoc } = _SB();
        await setDoc(_doc(_col(db, 'comunicados_store'), comId), com);
      } catch(e) {}
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // CHAT DE COMUNICADO
  // ─────────────────────────────────────────────────────────────────

  async function _marcarMensagensChatLidas(comId,messages){
    const me=_user(),client=_SB();
    if(!me)return;
    const pendentes=(messages||[]).filter(m=>String(m.comId||'')===String(comId)&&m.autorId!==me.id&&m.ts&&
      (String(m.texto||'').trim()||(m.anexo&&m.anexo.nome))&&!(m.lidoPor&&m.lidoPor[me.id]));
    if(!pendentes.length)return;
    const agora=Date.now();
    await Promise.all(pendentes.map(async m=>{
      const updated={...m,lidoPor:{...(m.lidoPor||{}),[me.id]:agora}};
      if(client&&_online()){
        try{
          const {db,doc:_doc,collection:_col,updateDoc}=client;
          await updateDoc(_doc(_col(db,'chat_comunicados'),m.id),{[`lidoPor.${me.id}`]:agora});
        }catch(e){console.warn('[SGE-COM] Falha ao marcar mensagem como lida:',e.message);return;}
      }
      await _dbPut('chat_store',updated).catch(()=>{});
    }));
    _chatMessagesSnapshot=_chatMessagesSnapshot.map(m=>{
      const found=pendentes.find(x=>x.id===m.id);
      return found?{...m,lidoPor:{...(m.lidoPor||{}),[me.id]:agora}}:m;
    });
    _chatUnreadCount=_chatMessagesSnapshot.filter(m=>_visibleComIds.has(String(m.comId||''))&&m.autorId!==me.id&&
      m.comId!==_currentChatComId&&m.ts&&(String(m.texto||'').trim()||(m.anexo&&m.anexo.nome))&&
      !(m.lidoPor&&m.lidoPor[me.id])).length;
    _refreshUnreadBadges();
    if(_activeTab()==='comunicados'&&typeof global.loadComunicados==='function'){
      Promise.resolve(global.loadComunicados()).catch(()=>{});
    }
  }

  function abrirChatComunicado(comId, titulo) {
    _currentChatComId = comId;
    _chatComOffset    = 0;
    _chatComAllMsgs   = [];
    _chatComMsgCount  = 0;
    const titleEl = document.getElementById('chat-com-title');
    if (titleEl) titleEl.textContent = '💬 ' + titulo;

    _openMo('mo-chat-comunicado');
    marcarComunicadoLido(comId);
    _limparBadgeComunicado(comId);

    // Mostrar mensagens locais instantaneamente
    _dbAll('chat_store').then(local => {
      const locais = (local || []).filter(m => m.comId === comId).sort((a,b) => (a.ts||0)-(b.ts||0));
      if (locais.length) { _chatComAllMsgs = locais; _renderMensagensChat(0); }
    }).catch(() => {});

    if (_chatListener) { try { _chatListener(); } catch(e) {} _chatListener = null; }

    if (_SB() && _online()) {
      try {
        const { db, collection, onSnapshot, query, where } = _SB();
        _chatListener = onSnapshot(
          query(collection(db, 'chat_comunicados'), where('comId', '==', comId)),
          snap => {
            const msgs = snap.docs.map(d => ({id:d.id,...(d.data ? d.data() : d)})).sort((a,b) => (a.ts||0)-(b.ts||0));
            msgs.forEach(m => _dbPut('chat_store', m).catch(() => {}));
            const prevCount = _chatComAllMsgs.length;
            _chatComAllMsgs = msgs;
            _renderMensagensChat(prevCount);
            _marcarMensagensChatLidas(comId,msgs).catch(()=>{});
          },
          err => { console.warn('Chat snapshot error:', err); _carregarMensagensChat(comId); }
        );
      } catch(e) { _carregarMensagensChat(comId); }
    } else { _carregarMensagensChat(comId); }

    const typingEl = document.getElementById('chat-com-typing');
    _listenTyping('chat', comId, typingEl);
    _renderOfflineNotice('chat');
  }

  async function _carregarMensagensChat(comId) {
    if (_SB() && _online()) {
      try {
        const { db, collection, getDocs, query, where } = _SB();
        const snap = await getDocs(query(collection(db, 'chat_comunicados'), where('comId', '==', comId)));
        _chatComAllMsgs = snap.docs.map(d => d.data ? d.data() : d).sort((a,b) => (a.ts||0)-(b.ts||0));
      } catch(e) {}
    }
    _renderMensagensChat(0);
  }

  function _renderMensagensChat(prevCount) {
    const body = document.getElementById('chat-com-body');
    if (!body) return;
    const msgs = _chatComAllMsgs;
    if (!msgs.length) {
      body.innerHTML = '<div style="color:var(--tx3);font-size:12px;text-align:center;padding:20px">Sem mensagens ainda.</div>';
      _chatComMsgCount = 0; return;
    }
    const showFrom = Math.max(0, msgs.length - _CHAT_PAGE_SIZE - _chatComOffset);
    const visible  = msgs.slice(showFrom);
    const hasMore  = showFrom > 0;
    body.innerHTML =
      (hasMore ? `<div class="chat-load-more"><button id="btn-chat-com-load-more">⬆️ Ver mensagens anteriores</button></div>` : '') +
      visible.map(m => _renderBolhaMsg(m, false)).join('');
    if (hasMore) {
      document.getElementById('btn-chat-com-load-more')?.addEventListener('click', () => {
        _chatComOffset += _CHAT_PAGE_SIZE; _renderMensagensChat(prevCount);
      });
    }
    _chatComMsgCount = _checkNewMsgsBanner('chat-com-body', 'chat-com-new-banner', 'chat-com-new-count', prevCount, msgs.length);
    _atualizarNavBadge();
  }

  function _renderBolhaMsg(m, isConv) {
    const isMe = m.autorId === (_user() ? _user().id : '');
    const dt   = m.ts ? new Date(m.ts).toLocaleTimeString('pt-AO', { hour:'2-digit', minute:'2-digit' }) : '';
    const adminIcon = m.autorRole === 'admin' ? ' 👑' : '';
    const reacoesMsg = m.reacoes || {};
    const reacoesMsgHtml = Object.keys(reacoesMsg).length
      ? `<div class="chat-reactions">${Object.entries(reacoesMsg).map(([e,uids]) => `<span class="chat-reaction-btn${(uids||[]).includes(_user() ? _user().id : '') ? ' mine' : ''}" data-msgid="${_esc(m.id)}" data-emoji="${e}" data-isconv="${isConv}" title="${(uids||[]).length}">${e}<span class="rcount">${(uids||[]).length||''}</span></span>`).join('')}</div>` : '';

    // ── Ticks de estado estilo WhatsApp (só nas minhas mensagens) ──────
    let tickHtml = '';
    if (isMe) {
      const meId      = _user() ? _user().id : '';
      const lidoPor   = m.lidoPor   || {};
      const entregueA = m.entregueA || {};
      const foiLido     = Object.keys(lidoPor).some(uid => uid !== meId);
      const foiEntregue = Object.keys(entregueA).some(uid => uid !== meId) || !!m._confirmedAt;
      if (foiLido) {
        tickHtml = '<span class="msg-status lido" title="Lido"><span class="msg-tick-duplo"></span></span>';
      } else if (foiEntregue) {
        tickHtml = '<span class="msg-status entregue" title="Entregue"><span class="msg-tick-duplo"></span></span>';
      } else if (m._pendingLocal) {
        tickHtml = '<span class="msg-status enviado" title="A enviar..."><span class="msg-tick-relogio"></span></span>';
      } else {
        tickHtml = '<span class="msg-status enviado" title="Enviado"><span class="msg-tick"></span></span>';
      }
    }

    return `<div class="chat-msg-row" data-msg-id="${_esc(m.id)}" style="display:flex;flex-direction:column;align-items:${isMe ? 'flex-end' : 'flex-start'};gap:2px">
      ${!isMe ? `<div style="font-size:10px;color:var(--tx3)">${_esc(m.autorNome)}${adminIcon}</div>` : ''}
      <div class="chat-msg-bubble ${isMe ? 'me' : 'other'}">
        ${_esc(m.texto)}
        <div class="chat-msg-meta">
          <span style="font-size:10px;opacity:0.7">${dt}</span>
          ${tickHtml}
        </div>
      </div>
      ${reacoesMsgHtml}
    </div>`;
  }

  async function _enviarMsgChat() {
    const input = document.getElementById('chat-com-input');
    const texto = (input?.value || '').trim();
    if (!texto || !_currentChatComId) return;
    if (input) { input.value = ''; const cc = document.getElementById('chat-com-charcount'); if(cc) cc.textContent = '0/1000'; }

    const meId  = _user() ? _user().id : 'unknown';
    const msgId = 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2,5);
    const agora = Date.now();
    const msg   = {
      id: msgId,
      comId: _currentChatComId,
      texto,
      autorId: meId,
      autorNome: _user() ? _user().nome : '',
      autorRole: _user() ? _user().role : '',
      ts: agora,
      criadoEm: new Date().toISOString(),
      reacoes: {},
      entregueA: { [meId]: agora },
      lidoPor:   { [meId]: agora }
    };

    // Mostrar imediatamente na UI (optimistic)
    msg._pendingLocal = true;
    if (!_chatComAllMsgs.find(m => m.id === msgId)) {
      _chatComAllMsgs.push(msg);
      _renderMensagensChat(_chatComAllMsgs.length - 1);
    }
    msg._pendingLocal = false;

    const fbClient = _SB();
    const onlineAgora = _online() && navigator.onLine !== false;

    if (fbClient && onlineAgora) {
      try {
        const { db, doc: _doc, collection: _col, setDoc } = fbClient;
        const msgParaServidor = { ...msg };
        delete msgParaServidor._pendingLocal;
        await setDoc(_doc(_col(db, 'chat_comunicados'), msgId), msgParaServidor);
        _log('edicao','sistema','Mensagem no chat do comunicado: "'+texto.slice(0,50)+'"');

        // Actualizar tick na bolha local
        const msgRow = document.querySelector(`[data-msg-id="${msgId}"]`);
        if (msgRow) {
          const metaEl = msgRow.querySelector('.chat-msg-meta');
          if (metaEl) {
            metaEl.innerHTML = `<span style="font-size:10px;opacity:0.7">${new Date(agora).toLocaleTimeString('pt-AO',{hour:'2-digit',minute:'2-digit'})}</span><span class="msg-status entregue" title="Enviado"><span class="msg-tick-duplo"></span></span>`;
          }
        }
      } catch(e) {
        if ((e.code === 'permission-denied' || (e.message||'').toLowerCase().includes('permission'))) {
          _toast('❌ Sem permissão para enviar mensagem. Actualize as Regras do Supabase/Supabase.', 'error');
        } else {
          _offlineQueue.chat.push(msg);
          _renderOfflineNotice('chat');
          _toast('📴 Sem ligação — mensagem guardada em fila.', 'warning');
        }
      }
    } else {
      _offlineQueue.chat.push(msg);
      _renderOfflineNotice('chat');
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // CONVERSAS PRIVADAS
  // ─────────────────────────────────────────────────────────────────

  async function loadConversas() {
    const lista = document.getElementById('conversas-lista');
    if (!lista || !_user()) return;
    lista.innerHTML = '<div style="color:var(--tx3);font-size:13px;padding:20px;text-align:center">A carregar conversas...</div>';

    let convs = [];
    const fbClient2 = _SB();
    const online2   = _online() && navigator.onLine !== false;
    if (fbClient2 && online2) {
      try {
        const { db, collection, getDocs, query, where } = fbClient2;
        const snap = await getDocs(query(collection(db, 'conversas_privadas'), where('membros', 'array-contains', _user().id)));
        convs = snap.docs.map(d => d.data ? d.data() : d);
        for (const c of convs) await _dbPut('conversas_store', c).catch(() => {});
      } catch(e) {
        try { convs = (await _dbAll('conversas_store')).filter(c => c.membros && c.membros.includes(_user().id)); } catch(e2) {}
      }
    } else {
      try { convs = (await _dbAll('conversas_store')).filter(c => c.membros && c.membros.includes(_user().id)); } catch(e) {}
    }
    convs.sort((a, b) => (b.ultimaMsg || 0) - (a.ultimaMsg || 0));

    const naoLidas  = convs.filter(c => c.ultimaMsgAutor !== _user().id && !(c.lidoPor && c.lidoPor[_user().id])).length;
    const convBadge = document.getElementById('conv-badge');
    if (convBadge) { convBadge.textContent = naoLidas; convBadge.style.display = naoLidas > 0 ? '' : 'none'; }
    _atualizarNavBadge();

    if (!convs.length) {
      lista.innerHTML = `<div class="empty" style="padding:40px;text-align:center;color:var(--tx3)">
        <div style="font-size:40px;margin-bottom:10px">💬</div>
        <div style="font-weight:600;margin-bottom:6px">Nenhuma conversa ainda</div>
        <div style="font-size:12px">Clique em <strong>💬 Nova Conversa</strong> para iniciar.</div>
      </div>`;
      return;
    }

    const allUsers = await _dbAll('users');
    lista.innerHTML = convs.map(c => {
      const outrosMembros = (c.membros || []).filter(id => id !== _user().id);
      const nomeAuto   = outrosMembros.map(id => { const u = allUsers.find(x => x.id === id); return u ? u.nome : id; }).join(', ');
      const nomeExibido = c.nomeCustom || nomeAuto;
      const lida        = c.lidoPor && c.lidoPor[_user().id];
      const naoLida     = !lida && c.ultimaMsgAutor !== _user().id;
      const ultimaEsc   = c.ultimaMsgTexto ? _esc(c.ultimaMsgTexto) : '';
      const ultima      = ultimaEsc ? `<div style="font-size:11px;color:var(--tx3);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px">${ultimaEsc}</div>` : '';
      const dt          = c.ultimaMsg ? new Date(c.ultimaMsg).toLocaleString('pt-AO', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
      return `<div class="card" style="cursor:pointer;border:1px solid ${naoLida ? 'var(--ac)' : 'var(--br)'};transition:.2s${naoLida ? ';background:rgba(59,130,246,.04)' : ''}" data-conv-id="${_esc(c.id)}">
        <div style="display:flex;align-items:center;gap:12px">
          <div style="font-size:28px;flex-shrink:0;position:relative">💬${naoLida ? '<span style="position:absolute;top:-2px;right:-2px;width:9px;height:9px;border-radius:50%;background:#ef4444;border:2px solid var(--bg1)"></span>' : ''}</div>
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13px${naoLida ? ';color:var(--ac)' : ''}">${_esc(nomeExibido)}</div>${ultima}
          </div>
          <div style="text-align:right;flex-shrink:0">
            <div style="font-size:10px;color:var(--tx3)">${dt}</div>
            ${naoLida ? '<div style="width:8px;height:8px;border-radius:50%;background:var(--ac);margin:4px 0 0 auto"></div>' : ''}
          </div>
        </div>
      </div>`;
    }).join('');

    lista.querySelectorAll('[data-conv-id]').forEach(el => {
      el.addEventListener('click', () => abrirConversa(el.dataset.convId, convs));
    });
  }

// ════════════════════════════════════════════════════════════════
// FUNÇÃO abrirConversa CORRIGIDA
// ════════════════════════════════════════════════════════════════

async function abrirConversa(convId, convs) {
    console.log('[SGE-COM] Abrindo conversa:', convId);
    
    if (!convs) { 
        try { 
            convs = await _dbAll('conversas_store'); 
        } catch(e) { 
            convs = []; 
        }
    }
    
    const conv = convs.find(c => c.id === convId);
    if (!conv) {
        console.error('[SGE-COM] Conversa não encontrada:', convId);
        _toast('Erro: Conversa não encontrada.', 'error');
        return;
    }
    
    _currentConvId = convId;
    _convOffset = 0;
    _convAllMsgs = [];

    // Preparar UI
    const allUsers = await _dbAll('users');
    const outrosMembros = (conv.membros || []).filter(id => id !== _user().id);
    const nomesAuto = outrosMembros.map(id => { 
        const u = allUsers.find(x => x.id === id); 
        return u ? u.nome : id; 
    }).join(', ');
    const nomeExibido = conv.nomeCustom || nomesAuto;

    const nameInput = document.getElementById('conv-priv-title-input');
    const membrosEl = document.getElementById('conv-priv-members');
    if (nameInput) nameInput.value = nomeExibido;
    if (membrosEl) membrosEl.textContent = (conv.membros || []).length + ' participante(s)';

    _openMo('mo-conv-privada');
    _limparBadgeConversa(convId);

    // ══ CARREGAR MENSAGENS DO SUPABASE ══
    const bodyEl = document.getElementById('conv-priv-body');
    if (bodyEl) bodyEl.innerHTML = '<div style="color:var(--tx3);font-size:12px;text-align:center;padding:28px">⏳ A carregar mensagens...</div>';
    
    if (SB && _online()) {
        try {
            const { db, collection, getDocs, query, where } = SB;
            const q = query(collection(db, 'msgs_conversas'), where('convId', '==', convId));
            const snap = await getDocs(q);
            
            _convAllMsgs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (a.ts || 0) - (b.ts || 0));
            
            console.log('[SGE-COM] Mensagens carregadas do Supabase:', _convAllMsgs.length);
            
            // Guardar em cache local
            for (const m of _convAllMsgs) {
                await _dbPut('conv_msgs_store', m).catch(() => {});
            }
        } catch(e) {
            console.error('[SGE-COM] Erro carregar mensagens:', e);
            // Fallback para cache local
            const localMsgs = await _dbAll('conv_msgs_store');
            _convAllMsgs = (localMsgs || []).filter(m => m.convId === convId).sort((a,b) => (a.ts||0)-(b.ts||0));
        }
    } else {
        // Fallback para cache local
        const localMsgs = await _dbAll('conv_msgs_store');
        _convAllMsgs = (localMsgs || []).filter(m => m.convId === convId).sort((a,b) => (a.ts||0)-(b.ts||0));
    }
    
    _renderMensagensConversa(0);

    // Marcar como lida
    if (SB && _online() && _convAllMsgs.length > 0) {
        try {
            const { db, doc: _doc, collection: _col, updateDoc } = SB;
            await updateDoc(_doc(_col(db, 'conversas_privadas'), convId), { [`lidoPor.${_user().id}`]: Date.now() });
        } catch(e) {}
    }

    // Iniciar listener em tempo real
    if (_convListener) { try { _convListener(); } catch(e) {} }
    
    if (SB && _online()) {
        try {
            const { db, collection, onSnapshot, query, where } = SB;
            _convListener = onSnapshot(
                query(collection(db, 'msgs_conversas'), where('convId', '==', convId)),
                (snap) => {
                    let mudou = false;
                    snap.docChanges().forEach(ch => {
                        const data = { id: ch.doc.id, ...ch.doc.data() };
                        if (ch.type === 'removed') {
                            const idx = _convAllMsgs.findIndex(m => m.id === data.id);
                            if (idx >= 0) { _convAllMsgs.splice(idx, 1); mudou = true; }
                        } else {
                            const existing = _convAllMsgs.find(m => m.id === data.id);
                            if (!existing) {
                                _convAllMsgs.push(data);
                                mudou = true;
                            } else if (existing._updatedAt !== data._updatedAt) {
                                Object.assign(existing, data);
                                mudou = true;
                            }
                        }
                    });
                    if (mudou) {
                        _convAllMsgs.sort((a,b) => (a.ts||0) - (b.ts||0));
                        _renderMensagensConversa(_convAllMsgs.length - 1);
                    }
                },
                (err) => console.warn('[SGE-COM] Listener erro:', err)
            );
        } catch(e) {}
    }
}

// ════════════════════════════════════════════════════════════════
// FUNÇÃO _renderMensagensConversa (adicionar se não existir)
// ════════════════════════════════════════════════════════════════

function _renderMensagensConversa(prevCount) {
    const body = document.getElementById('conv-priv-body');
    if (!body) return;
    
    const msgs = _convAllMsgs;
    
    if (!msgs.length) {
        body.innerHTML = '<div style="color:var(--tx3);font-size:12px;text-align:center;padding:28px">Sem mensagens ainda. Seja o primeiro a escrever!</div>';
        return;
    }
    
    // Ordenar por timestamp
    const sortedMsgs = [...msgs].sort((a, b) => (a.ts || 0) - (b.ts || 0));
    
    // Paginação
    const showFrom = Math.max(0, sortedMsgs.length - _CONV_PAGE_SIZE - _convOffset);
    const visible = sortedMsgs.slice(showFrom);
    const hasMore = showFrom > 0;
    
    body.innerHTML = (hasMore 
        ? `<div class="chat-load-more"><button id="btn-conv-load-more" class="btn btn-s btn-xs">⬆️ Ver mensagens anteriores</button></div>` 
        : '') +
        visible.map(m => _renderBolhaMsg(m, true)).join('');
    
    if (hasMore) {
        const btn = document.getElementById('btn-conv-load-more');
        if (btn) {
            btn.addEventListener('click', () => {
                _convOffset += _CONV_PAGE_SIZE;
                _renderMensagensConversa(prevCount);
            });
        }
    }
    
    // Rolar para o fim
    setTimeout(() => {
        body.scrollTop = body.scrollHeight;
    }, 100);
    
    // Actualizar contador de novas mensagens
    if (typeof _checkNewMsgsBanner === 'function') {
        _convPrivMsgCount2 = _checkNewMsgsBanner('conv-priv-body', 'conv-priv-new-banner', 'conv-priv-new-count', prevCount, msgs.length);
    }
    
    _atualizarNavBadge();
}

// ════════════════════════════════════════════════════════════════
// FUNÇÃO _carregarMensagensConversa (adicionar se não existir)
// ════════════════════════════════════════════════════════════════

async function _carregarMensagensConversa(convId) {
    if (!SB || !_online()) {
        // Fallback para IDB
        const localMsgs = await _dbAll('conv_msgs_store');
        _convAllMsgs = (localMsgs || []).filter(m => m.convId === convId).sort((a, b) => (a.ts || 0) - (b.ts || 0));
        _renderMensagensConversa(0);
        return;
    }
    
    try {
        const { db, collection, getDocs, query, where } = SB;
        const q = query(collection(db, 'msgs_conversas'), where('convId', '==', convId));
        const snap = await getDocs(q);
        
        _convAllMsgs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (a.ts || 0) - (b.ts || 0));
        
        // Guardar em cache
        await Promise.all(_convAllMsgs.map(m => _dbPut('conv_msgs_store', m).catch(() => {})));
        
        _renderMensagensConversa(0);
    } catch(e) {
        console.error('[SGE-COM] Erro carregar mensagens:', e.message);
        // Fallback para IDB
        const localMsgs = await _dbAll('conv_msgs_store');
        _convAllMsgs = (localMsgs || []).filter(m => m.convId === convId).sort((a, b) => (a.ts || 0) - (b.ts || 0));
        _renderMensagensConversa(0);
    }
}

// ════════════════════════════════════════════════════════════════
// NOVA FUNÇÃO: carregar mensagens DIRECTAMENTE do Supabase
// ════════════════════════════════════════════════════════════════

async function _carregarMensagensConversaDireto(convId) {
    if (!SB || !_online()) {
        // Fallback para IDB se offline
        const localMsgs = await _dbAll('conv_msgs_store');
        _convAllMsgs = (localMsgs || []).filter(m => m.convId === convId).sort((a,b) => (a.ts||0)-(b.ts||0));
        _renderMensagensConversa(0);
        return;
    }
    
    try {
        const { db, collection, query, where, getDocs } = SB;
        const q = query(collection(db, 'msgs_conversas'), where('convId', '==', convId));
        const snap = await getDocs(q);
        
        _convAllMsgs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((a,b) => (a.ts||0) - (b.ts||0));
        
        // Actualizar cache IDB em background (não bloqueante)
        Promise.all(_convAllMsgs.map(m => _dbPut('conv_msgs_store', m).catch(() => {})));
        
        _renderMensagensConversa(0);
    } catch(e) {
        console.warn('[SGE-COM] Erro carregar mensagens:', e.message);
        // Fallback para IDB
        const localMsgs = await _dbAll('conv_msgs_store');
        _convAllMsgs = (localMsgs || []).filter(m => m.convId === convId).sort((a,b) => (a.ts||0)-(b.ts||0));
        _renderMensagensConversa(0);
    }
}

// ════════════════════════════════════════════════════════════════
// NOVA FUNÇÃO: listener em tempo real para mensagens
// ════════════════════════════════════════════════════════════════

let _msgListenerUnsub = null;

function _iniciarListenerMensagensConversa(convId) {
    if (_msgListenerUnsub) { try { _msgListenerUnsub(); } catch(e) {} _msgListenerUnsub = null; }
    
    if (!SB || !_online()) return;
    
    try {
        const { db, collection, query, where, onSnapshot } = SB;
        const q = query(collection(db, 'msgs_conversas'), where('convId', '==', convId));
        
        _msgListenerUnsub = onSnapshot(q, (snap) => {
            let mudou = false;
            snap.docChanges().forEach(ch => {
                const data = { id: ch.doc.id, ...ch.doc.data() };
                if (ch.type === 'removed') {
                    const idx = _convAllMsgs.findIndex(m => m.id === data.id);
                    if (idx >= 0) { _convAllMsgs.splice(idx, 1); mudou = true; }
                } else {
                    const existing = _convAllMsgs.find(m => m.id === data.id);
                    if (!existing) {
                        _convAllMsgs.push(data);
                        mudou = true;
                    } else if (existing._updatedAt !== data._updatedAt) {
                        Object.assign(existing, data);
                        mudou = true;
                    }
                }
            });
            if (mudou) {
                _convAllMsgs.sort((a,b) => (a.ts||0) - (b.ts||0));
                _renderMensagensConversa(_convAllMsgs.length - 1);
            }
        });
    } catch(e) {
        console.warn('[SGE-COM] Listener mensagens erro:', e.message);
    }
}

// ════════════════════════════════════════════════════════════════
// SUBSTITUIR FUNÇÃO loadConversas COMPLETA
// ════════════════════════════════════════════════════════════════

async function loadConversas() {
    const lista = document.getElementById('conversas-lista');
    if (!lista || !_user()) return;
    lista.innerHTML = '<div style="color:var(--tx3);font-size:13px;padding:20px;text-align:center">A carregar conversas...</div>';
    
    let convs = [];
    
    // ══ CARREGAR DIRECTO DO SUPABASE ══
    if (SB && _online()) {
        try {
            const { db, collection, getDocs, query, where } = SB;
            const snap = await getDocs(query(collection(db, 'conversas_privadas'), where('membros', 'array-contains', _user().id)));
            convs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            
            // Actualizar cache em background
            Promise.all(convs.map(c => _dbPut('conversas_store', c).catch(() => {})));
        } catch(e) {
            console.warn('[SGE-COM] Erro loadConversas:', e.message);
            try { convs = await _dbAll('conversas_store'); convs = convs.filter(c => c.membros && c.membros.includes(_user().id)); } catch(e2) {}
        }
    } else {
        try { convs = await _dbAll('conversas_store'); convs = convs.filter(c => c.membros && c.membros.includes(_user().id)); } catch(e) {}
    }
    
    convs.sort((a, b) => (b.ultimaMsg || 0) - (a.ultimaMsg || 0));
    
    const naoLidas = convs.filter(c => c.ultimaMsgAutor !== _user().id && !(c.lidoPor && c.lidoPor[_user().id])).length;
    const convBadge = document.getElementById('conv-badge');
    if (convBadge) { convBadge.textContent = naoLidas; convBadge.style.display = naoLidas > 0 ? '' : 'none'; }
    _atualizarNavBadge();
    
    if (!convs.length) {
        lista.innerHTML = `<div class="empty" style="padding:40px;text-align:center;color:var(--tx3)">
            <div style="font-size:40px;margin-bottom:10px">💬</div>
            <div style="font-weight:600;margin-bottom:6px">Nenhuma conversa ainda</div>
            <div style="font-size:12px">Clique em <strong>💬 Nova Conversa</strong> para iniciar.</div>
        </div>`;
        return;
    }
    
    const allUsers = await _dbAll('users');
    lista.innerHTML = convs.map(c => {
        const outrosMembros = (c.membros || []).filter(id => id !== _user().id);
        const nomeAuto = outrosMembros.map(id => { const u = allUsers.find(x => x.id === id); return u ? u.nome : id; }).join(', ');
        const nomeExibido = c.nomeCustom || nomeAuto;
        const lida = c.lidoPor && c.lidoPor[_user().id];
        const naoLida = !lida && c.ultimaMsgAutor !== _user().id;
        const ultimaEsc = c.ultimaMsgTexto ? _esc(c.ultimaMsgTexto) : '';
        const dt = c.ultimaMsg ? new Date(c.ultimaMsg).toLocaleString('pt-AO', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
        return `<div class="card" style="cursor:pointer;border:1px solid ${naoLida ? 'var(--ac)' : 'var(--br)'};transition:.2s${naoLida ? ';background:rgba(59,130,246,.04)' : ''}" data-conv-id="${_esc(c.id)}">
            <div style="display:flex;align-items:center;gap:12px">
                <div style="font-size:28px;flex-shrink:0;position:relative">💬${naoLida ? '<span style="position:absolute;top:-2px;right:-2px;width:9px;height:9px;border-radius:50%;background:#ef4444;border:2px solid var(--bg1)"></span>' : ''}</div>
                <div style="flex:1;min-width:0">
                    <div style="font-weight:700;font-size:13px${naoLida ? ';color:var(--ac)' : ''}">${_esc(nomeExibido)}</div>
                    <div style="font-size:11px;color:var(--tx3);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px">${ultimaEsc}</div>
                </div>
                <div style="text-align:right;flex-shrink:0">
                    <div style="font-size:10px;color:var(--tx3)">${dt}</div>
                    ${naoLida ? '<div style="width:8px;height:8px;border-radius:50%;background:var(--ac);margin:4px 0 0 auto"></div>' : ''}
                </div>
            </div>
        </div>`;
    }).join('');
    
    lista.querySelectorAll('[data-conv-id]').forEach(el => {
        el.addEventListener('click', () => abrirConversa(el.dataset.convId, convs));
    });
}

// ════════════════════════════════════════════════════════════════
// FUNÇÃO _enviarMsgConversa CORRIGIDA (com persistência garantida)
// ════════════════════════════════════════════════════════════════

async function _enviarMsgConversa() {
    const input = document.getElementById('conv-priv-input');
    const texto = (input?.value || '').trim();
    
    console.log('[SGE-COM] Enviando mensagem:', { texto, convId: _currentConvId });
    
    if (!texto || !_currentConvId) {
        console.warn('[SGE-COM] Mensagem vazia ou sem conversa');
        return;
    }
    
    if (input) { 
        input.value = ''; 
        const cc = document.getElementById('conv-priv-charcount'); 
        if(cc) cc.textContent = '0/1000'; 
    }

    const meId = _user() ? _user().id : 'unknown';
    const msgId = 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const agora = Date.now();
    
    // Estrutura da mensagem - TODOS os campos dentro do objeto principal
    const msg = {
        id: msgId,
        convId: _currentConvId,
        texto: texto,
        autorId: meId,
        autorNome: _user() ? _user().nome : 'Desconhecido',
        autorRole: _user() ? _user().role : 'user',
        ts: agora,
        entregueA: {},
        lidoPor: {},
        _updatedAt: agora
    };
    
    // Marcar como entregue para mim
    msg.entregueA[meId] = agora;
    msg.lidoPor[meId] = agora;
    
    const meta = {
        ultimaMsg: agora,
        ultimaMsgTexto: texto.slice(0, 80),
        ultimaMsgAutor: meId
    };
    meta[`lidoPor.${meId}`] = agora;

    // Mostrar imediatamente na UI (optimistic update)
    const tempMsg = { ...msg, _pendingLocal: true };
    if (!_convAllMsgs.find(m => m.id === msgId)) {
        _convAllMsgs.push(tempMsg);
        _renderMensagensConversa(_convAllMsgs.length - 1);
    }

    const fbClient = _SB();
    
    if (fbClient && _online()) {
        try {
            const { db, doc: _doc, collection: _col, setDoc, updateDoc } = fbClient;
            
            // 1. Guardar mensagem no Supabase
            console.log('[SGE-COM] Guardando mensagem no Supabase:', msgId);
            await setDoc(_doc(_col(db, 'msgs_conversas'), msgId), msg);
            console.log('[SGE-COM] ✅ Mensagem guardada no Supabase');
            
            // 2. Actualizar conversa
            console.log('[SGE-COM] Actualizando conversa:', _currentConvId);
            await updateDoc(_doc(_col(db, 'conversas_privadas'), _currentConvId), meta);
            console.log('[SGE-COM] ✅ Conversa actualizada');
            
            // 3. Remover flag local e actualizar UI
            const idx = _convAllMsgs.findIndex(m => m.id === msgId);
            if (idx !== -1) {
                delete _convAllMsgs[idx]._pendingLocal;
                _convAllMsgs[idx]._confirmedAt = agora;
                _renderMensagensConversa(idx);
            }
            
            _toast('Mensagem enviada!', 'success', 1500);
            
        } catch(e) {
            console.error('[SGE-COM] ❌ Erro ao enviar mensagem:', e);
            _toast('Erro ao enviar: ' + e.message, 'error');
            
            // Guardar na fila offline
            _offlineQueue.conv.push({ msg, convId: _currentConvId, meta });
            _renderOfflineNotice('conv');
        }
    } else {
        console.warn('[SGE-COM] Offline - mensagem em fila');
        _offlineQueue.conv.push({ msg, convId: _currentConvId, meta });
        _renderOfflineNotice('conv');
        _toast('📴 Sem ligação - mensagem guardada', 'warning');
    }
}

  // ─────────────────────────────────────────────────────────────────
  // MODAL: NOVA CONVERSA
  // ─────────────────────────────────────────────────────────────────

  async function abrirModalNovaConversa() {
    _convSelectedUsers = [];
    const searchEl = document.getElementById('conv-search-user');
    if (searchEl) searchEl.value = '';
    await _renderUserPickerList();
    _updateSelectedPreview();
    _openMo('mo-nova-conversa');
  }

  async function _renderUserPickerList() {
    const lista  = document.getElementById('conv-user-list');
    if (!lista) return;
    const search   = (document.getElementById('conv-search-user')?.value || '').toLowerCase();
    const allUsers = await _dbAll('users');
    const eligible = allUsers.filter(u => u.status === 'approved' && u.id !== _user().id && (!search || u.nome.toLowerCase().includes(search)));
    if (!eligible.length) { lista.innerHTML = '<div style="color:var(--tx3);font-size:12px;padding:10px;text-align:center">Nenhum utilizador encontrado.</div>'; return; }
    lista.innerHTML = eligible.map(u => {
      const sel    = _convSelectedUsers.includes(u.id);
      const isAdmU = u.role === 'admin';
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;cursor:pointer;background:${sel ? 'rgba(59,130,246,.12)' : 'var(--bg2)'};border:1px solid ${sel ? 'var(--ac)' : 'transparent'};transition:.15s" data-pick-uid="${_esc(u.id)}">
        <div style="font-size:20px">${isAdmU ? '👑' : '👤'}</div>
        <div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">${_esc(u.nome)}</div><div style="font-size:11px;color:var(--tx3)">${_esc(u.cargo||'')}${isAdmU ? ' · Admin' : ''}</div></div>
        ${sel ? '<div style="color:var(--ac);font-size:16px">✓</div>' : ''}
      </div>`;
    }).join('');
    lista.querySelectorAll('[data-pick-uid]').forEach(el => {
      el.addEventListener('click', () => {
        const uid = el.dataset.pickUid;
        const idx = _convSelectedUsers.indexOf(uid);
        if (idx >= 0) _convSelectedUsers.splice(idx, 1); else _convSelectedUsers.push(uid);
        _renderUserPickerList(); _updateSelectedPreview();
      });
    });
  }

  async function _updateSelectedPreview() {
    const prev = document.getElementById('conv-selected-preview');
    if (!prev) return;
    if (!_convSelectedUsers.length) { prev.textContent = 'Nenhum utilizador seleccionado.'; return; }
    const allUsers = await _dbAll('users');
    const nomes    = _convSelectedUsers.map(id => { const u = allUsers.find(x => x.id === id); return u ? u.nome : id; });
    prev.textContent = `Seleccionado(s): ${nomes.join(', ')}`;
  }

  async function iniciarConversa() {
    if (!_convSelectedUsers.length) { _toast('Seleccione pelo menos um utilizador.', 'warning'); return; }
    const membros = [_user().id, ..._convSelectedUsers];
    membros.sort();
    let convExistente = null;
    if (_SB() && _online()) {
      try {
        const { db, collection, getDocs } = _SB();
        const snap = await getDocs(collection(db, 'conversas_privadas'));
        convExistente = snap.docs.map(d => d.data ? d.data() : d).find(c => {
          const cm = [...(c.membros || [])].sort();
          return cm.length === membros.length && cm.every((id, i) => id === membros[i]);
        }) || null;
      } catch(e) {}
    }
    if (convExistente) {
      _closeMo('mo-nova-conversa');
      _switchToConversas();
      await loadConversas();
      const allConvs = [];
      if (_SB() && _online()) {
        try { const { db, collection, getDocs } = _SB(); const snap = await getDocs(collection(db, 'conversas_privadas')); allConvs.push(...snap.docs.map(d => d.data ? d.data() : d)); } catch(e) {}
      }
      abrirConversa(convExistente.id, allConvs);
      return;
    }
    const convId   = 'conv_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
    const allUsers = await _dbAll('users');
    const nomesMembros = membros.map(id => { const u = allUsers.find(x => x.id === id); return u ? u.nome : id; });
    const conv = { id: convId, membros, nomesMembros, nomeCustom: '', criadoPor: _user().id, criadoEm: new Date().toISOString(), ultimaMsg: Date.now(), ultimaMsgTexto: '', ultimaMsgAutor: '', lidoPor: { [_user().id]: Date.now() } };
    if (_SB() && _online()) {
      try {
        const { db, doc: _doc, collection: _col, setDoc } = _SB();
        await setDoc(_doc(_col(db, 'conversas_privadas'), convId), conv);
      } catch(e) {
        if ((e.code === 'permission-denied' || (e.message||'').includes('permission'))) {
          _toast('⚠️ Conversa guardada localmente. Actualize as Regras Supabase.', 'warning');
        }
      }
    }
    await _dbPut('conversas_store', conv).catch(() => {});
    _closeMo('mo-nova-conversa');
    _toast('✅ Conversa criada!', 'success');
    _switchToConversas();
    await loadConversas();
    abrirConversa(convId, [conv]);
  }

  function _switchToConversas() {
    document.querySelectorAll('[data-comsub]').forEach(b => b.classList.remove('active'));
    const subBtn = document.querySelector('[data-comsub="conversas"]');
    if (subBtn) subBtn.classList.add('active');
    const pCom  = document.getElementById('com-painel-comunicados');
    const pConv = document.getElementById('com-painel-conversas');
    if (pCom)  pCom.style.display  = 'none';
    if (pConv) pConv.style.display = '';
    const btnNovaConv = document.getElementById('btn-nova-conversa');
    if (btnNovaConv) btnNovaConv.style.display = '';
  }

  // ─────────────────────────────────────────────────────────────────
  // ENSURE STORES NO IDB
  // ─────────────────────────────────────────────────────────────────

  function _ensureComunicadosStore() {
    if (!global.DB) return;
    ['comunicados_store','conversas_store','chat_store','conv_msgs_store'].forEach(s => {
      if (!global.DB.objectStoreNames.contains(s)) {
        console.info('[sge-comunicados] Store "' + s + '" não existe no IDB — usando Supabase como primário.');
      }
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // HOOK: INTEGRAÇÃO COM showTab E INÍCIO APÓS LOGIN
  // ─────────────────────────────────────────────────────────────────

  function _hookShowTab() {
    const orig = typeof global.showTab === 'function' ? global.showTab : null;
    if (!orig) { setTimeout(_hookShowTab, 200); return; }
    if (global._comShowTabHooked) return;
    global._comShowTabHooked = true;
    global.showTab = function(tab) {
      orig(tab);
      if (tab === 'comunicados') initComunicados();
    };
  }

  // Arrancar watchers após login
  global.addEventListener('sge-login-ok', () => {
    setTimeout(() => {
      _ensureComunicadosStore();
      _iniciarWatchersComunicados();
    }, 500);
  });

  // Parar watchers ao fazer logout
  global.addEventListener('sge-logout', () => {
    _pararWatchersComunicados();
    _comunicadosInited = false;
    _watchersAtivos    = false;
  });

  // Hook no showTab assim que a função existir
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _hookShowTab);
  } else {
    setTimeout(_hookShowTab, 100);
  }

  // ─────────────────────────────────────────────────────────────────
  // API PÚBLICA
  // ─────────────────────────────────────────────────────────────────

  global.initComunicados        = initComunicados;
  global.loadComunicados        = loadComunicados;
  global.loadConversas          = loadConversas;
  global.abrirChatComunicado    = abrirChatComunicado;
  global.abrirConversa          = abrirConversa;
  global.abrirModalNovaConversa = abrirModalNovaConversa;
  global.iniciarConversa        = iniciarConversa;
  global.marcarComunicadoLido   = marcarComunicadoLido;
  global.removerComunicado      = removerComunicado;
  global.verVisualizacoesComunicado = verVisualizacoesComunicado;
  global._limparBadgeComunicado = _limparBadgeComunicado;
  global._limparBadgeConversa   = _limparBadgeConversa;
  global._incrementarBadgeComunicados = _incrementarBadgeComunicados;
  global._atualizarNavBadge     = _atualizarNavBadge;
  global._comVisivelPara        = _comVisivelPara;
  global._ensureComunicadosStore = _ensureComunicadosStore;
  global._renderMensagensConversa = _renderMensagensConversa;
  global._carregarMensagensConversa = _carregarMensagensConversa;
  global._convAllMsgs = _convAllMsgs;
  global._renderMensagensConversa = _renderMensagensConversa;
  global._carregarMensagensConversa = _carregarMensagensConversa;
  global._enviarMsgConversa = _enviarMsgConversa;
  console.log('[SGE-COM] ✅ Módulo de Comunicados carregado.');

})(window);
