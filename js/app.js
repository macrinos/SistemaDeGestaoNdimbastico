(function() {
'use strict';

// Estado inicializado antes de qualquer arranque de sessão ou evento.
var _notificacoes = [];
var _notifLidas = new Set();
var _notifCheckTimer = null;
var _pendingNotasImportConfig = null;
var _prazoCheckTimer = null;

// ========== VARIABLES GLOBAIS ==========
const TURMAS = ['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R'];
const CLASSES_MAP = {'7':'7ª Classe','8':'8ª Classe','9':'9ª Classe','EJA1':'1º Ano EJA','EJA2':'2º Ano EJA'};
const CLASSES_LIST = Object.keys(CLASSES_MAP);
const DISC_BASE = ['Língua Portuguesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
const TOTAL_DISC = 12;

// Permissões declaradas antes de qualquer inicialização/evento da interface.
const DEFAULT_TEACHER_TABS_ACESSO = ['dashboard', 'minipautas', 'boletim'];
const DEFAULT_TEACHER_TABS_EDICAO = ['minipautas']; // Por padrão, só podem editar mini-pautas
const ALL_TABS = ['dashboard','matricula','alunos','dados','minipautas','pautastrim','pautageral','conselho','boletim','termos','certificados','historicoescolar','cartao','estatistica','users','definicoes'];
const ALL_BTNS = [
  {id:'btn-imp-excel',      label:'Importar Alunos (Excel)'},
  {id:'btn-paste-lista',    label:'Colar Lista de Alunos'},
  {id:'btn-exp-excel',      label:'Exportar Excel (Lista Alunos)'},
  {id:'btn-exp-excel-ter',  label:'Exportar Excel (Termo de Frequência)'},
  {id:'btn-exp-excel-pg',   label:'Exportar Excel (Pauta Geral)'},
  {id:'btn-gerar-pauta-xlsm',label:'Gerar Pauta XLSM (modelo oficial)'},
  {id:'btn-exp-excel-pt',   label:'Exportar Excel (Pauta Trimestral)'},
  {id:'btn-limpar-lista',   label:'Limpar Lista'},
  {id:'btn-apagar-todas-listas', label:'Apagar Todas as Listas'},
  {id:'btn-print-lista',    label:'Imprimir Lista'},
  {id:'btn-edit-aluno',     label:'Editar Dados do Aluno'},
  {id:'btn-paste-notas',    label:'Colar Notas'},
  {id:'btn-imp-notas',      label:'Importar Notas (Excel)'},
  {id:'btn-print-mp',       label:'Imprimir Mini-Pauta'},
  {id:'btn-print-pt',       label:'Imprimir Pauta Trimestral'},
  {id:'btn-print-pg',       label:'Imprimir Pauta Geral'},
  {id:'btn-print-conselho', label:'Imprimir Conselho de Notas'},
  {id:'btn-print-bol',      label:'Imprimir Boletim'},
  {id:'btn-print-ter',      label:'Imprimir Termos'},
  {id:'btn-print-cart',     label:'Imprimir Cartão'},
  {id:'btn-matricular',     label:'Matricular Aluno'},
  {id:'btn-limpar-mat',     label:'Limpar Formulário Matrícula'},
  {id:'btn-concluir-ano',   label:'Concluir Ano Lectivo'},
  {id:'btn-gerir-professores', label:'Gerir Professores'},
  {id:'btn-anos-ant',       label:'Consultar Anos Anteriores'},
  {id:'btn-backup',         label:'Fazer Backup'},
  {id:'btn-sync-cloud',     label:'Sincronizar com Supabase'},
  {id:'btn-lancar-ne',      label:'Lançar Nota do Exame (NE) — 9ª/EJA2'},
  {id:'btn-print-cert',     label:'Imprimir Certificados'},
  {id:'btn-exp-excel-cert', label:'Exportar Excel (Certificados)'},
  {id:'btn-print-cart',     label:'Imprimir Cartões de Estudante'},
  {id:'btn-print-honra',    label:'Imprimir Quadro de Honra'},
  {id:'btn-print-conselho', label:'Imprimir Conselho de Notas'},
  {id:'btn-exp-dados-excel',label:'Exportar Excel (Dados Alunos)'},
  {id:'btn-print-dados',    label:'Imprimir Dados Alunos'},
  {id:'btn-exp-excel-est',  label:'Exportar Excel (Estatística)'},
  {id:'btn-print-est',      label:'Imprimir Relatório Estatística'},
];

const DOCS = [
  {id:'boletim',nome:'Boletim do Aluno'},
  {id:'minipauta',nome:'Mini-Pauta'},
  {id:'pautatrim',nome:'Pauta Trimestral'},
  {id:'pautageral',nome:'Pauta Geral'},
  {id:'termo',nome:'Termo de Frequência'},
  {id:'cartao',nome:'Cartão de Estudante'}
];
const SIGS_MAP = {dir:'Director(a)',sped:'Subdir. Pedagógico/a',sadm:'Subdir. Administrativo/a',csec:'Chefe Secretaria'};
const TAB_TITLES = {
  dashboard:'Menu Principal',matricula:'Nova Matrícula',alunos:'Lista dos Alunos',
  dados:'Dados dos Alunos',minipautas:'Mini-Pautas',pautastrim:'Pautas Trimestrais',
  pautageral:'Pauta Geral',boletim:'Boletim do Aluno',termos:'Termos de Frequência',
  certificados:'Certificados', historicoescolar:'📚 Histórico Escolar',
  cartao:'Cartão do Aluno',estatistica:'Estatística',users:'Gestão de Utilizadores',definicoes:'Definições',controlo:'Controlo de Acessos',historico:'📋 Histórico de Alterações',
};

let DB = null;
let _dbInitPromise = null;
let SB = null;
let _terAidAtivo = null; // Guarda o aid do aluno activo no Termo de Frequência
// No mobile/PWA standalone navigator.onLine pode ser falso mesmo com internet.
// Começar sempre com true e corrigir após verificação real em _onBDReady.
let isOnline = true;
let syncPending = false;
let _lastNotasSyncAt = 0;
const NOTAS_SYNC_INTERVAL = 10000; // 10 s entre sincronizacoes manuais de notas (onSnapshot faz o tempo real)

function getLastSyncAt() { return parseInt(localStorage.getItem('sge_adm_lastSyncAt')||'0'); }
function setLastSyncAt(ts) { localStorage.setItem('sge_adm_lastSyncAt', String(ts)); }
let autoSyncTimer = null;
let autoSyncInterval = null;
let _quotaBackoffUntil = 0;     // timestamp até quando evitar sync por quota-exceeded
let _quotaExcedida = false;     // flag permanente: quota excedida nesta sessão
let _quotaExcedidaAt = 0;       // quando foi excedida (para mostrar ao utilizador)
let editId = null;
let confirmAlunoData = null;
let confirmarTipo = 'aprovados';
window._confirmarTipo = confirmarTipo;
let honraTri = '1';
let charts = {};
let currentUser = null;
let isVip = false;
// Cache do roster declarado no topo para evitar Temporal Dead Zone durante o arranque.
let _sgeTeacherRosterCache = null, _sgeTeacherRosterCacheAt = 0;
// Ponte segura para o módulo de autenticação Supabase, fora deste IIFE.
window._sgeSetAuthUser = function(user) { currentUser = user || null; isVip = !!(user && user.role === 'admin'); window.currentUser = currentUser; const resetBtn = document.getElementById('btn-resetar-sistema'); if (resetBtn) resetBtn.style.display = (user && user.role === 'admin') ? '' : 'none'; };
// FIX3: Estado de bloqueio manual de notas dos desistidos (persistido na BD e sincronizado em tempo real)
window._mpDesistidosBloqueados = false;
// Disponibilizar os handlers da palavra-passe desde o arranque do módulo.
initChangePw();

// Determinar se um utilizador é VIP (o primeiro utilizador criado no sistema)
async function calcIsVip(user) {
  if (!user) return false;
  const allUsers = await dbAll('users');
  // Se só existe um utilizador, é VIP
  if (allUsers.length <= 1) return true;
  // Ordenar por data de criação para encontrar o primeiro
  const sorted = [...allUsers].sort((a, b) => {
    const ca = a.createdAt || a.criadoEm || '';
    const cb = b.createdAt || b.criadoEm || '';
    return ca.localeCompare(cb);
  });
  return sorted[0] && sorted[0].id === user.id;
}
let S = {
  emoji:'🏫', sname:'SGE Escolar', escola:'Colégio BG0016 Raúl David',
  ano:'2025/2026', insignia:null,
  cab1:'REPÚBLICA DE ANGOLA', cab2:'GOVERNO PROVINCIAL DE BENGUELA',
  cab3:'ADMINISTRAÇÃO MUNICIPAL DA CATUMBELA', cab4:'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
  cab5:'COLÉGIO BG0016 RAÚL DAVID',
  dir:'', sped:'', sadm:'', csec:'',
  docSigs:{}, directores:[], tema:'t-blue', bkpDate:null,
  margens:{top:'10mm',bot:'10mm',left:'10mm',right:'10mm'},
  bloquearAdminReg: false,
  discsPorClasse: {},  // { '7': ['Disc1',...], '8': [...], ... } – vazio = usar padrão
  disciplinasDivisor: {},   // { '7': 12, '8': 12, '9': 12, 'EJA1': 11, 'EJA2': 11 }
  classeNomes: {},          // { '7': '7ª Classe', ... } – nomes customizados de classes
  certNum: '', certDecretoNum: '', certProcessoNum: '', certLivroNum: '', certConferido: '',
  certColegio: '', certMunicipioEscola: '', certBBranco: false
};

// Expor uma ponte para o módulo de sincronização actualizar o mesmo estado
// usado por toda a aplicação (a variável S é lexical e não é window.S).
window.S = S;
window._sgeApplyRemoteSettings = function (remoteSettings) {
  if (!remoteSettings || typeof remoteSettings !== 'object') return;
  S = { ...S, ...remoteSettings };
  window.S = S;
  if (!S.margens) S.margens = { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
  if (S.classeNomes && window.CLASSES_MAP) Object.assign(window.CLASSES_MAP, S.classeNomes);
  if (typeof _applyDocFont === 'function') _applyDocFont();
  if (typeof applySettings === 'function') applySettings();
  if (typeof aplicarBloqueioAdminReg === 'function') aplicarBloqueioAdminReg();
  if (S.insignia && typeof updateSig === 'function') updateSig();
};

// Adicione esta função após a função calcIsVip (por volta da linha 3000)
function mostrarSecoesSupabase() {
  const secSupabaseBd = document.getElementById('section-supabase-bd');
  if (secSupabaseBd) {
    secSupabaseBd.style.display = isVip ? 'block' : 'none';
  }
  
  // Também mostrar/esconder outras secções VIP
  // secção de limpeza central removida
    const btnSistema = document.querySelector('[data-defsub="sistema"]');
  if (btnSistema) btnSistema.style.display = (currentUser && currentUser.role === 'admin' && isVip) ? '' : 'none';
}

function cleanSupabaseData(obj) {
  if (obj === null || obj === undefined) return null;
  if (typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanSupabaseData);
  const clean = {};
  for (const k of Object.keys(obj)) {
    if (typeof obj[k] !== 'function' && obj[k] !== undefined) {
      clean[k] = cleanSupabaseData(obj[k]);
    }
  }
  return clean;
}

// ─── Sync queue global — disponível imediatamente (antes da BD) ────────
const _syncQueue = new Map(); // col/id → {col, id, data}

function _queueDoc(col, id, data) {
  _syncQueue.set(col + '/' + id, { col, id, data });
}

function fbWrite(col, id, data) {
  // Protecção: nunca enviar um array para o nível raiz de um documento BD
  if (Array.isArray(data)) {
    console.warn('[fbWrite] Ignorado: data é array para ' + col + '/' + id);
    return;
  }
  const clean = cleanSupabaseData(data);
  if (Array.isArray(clean) || !clean || typeof clean !== 'object') {
    console.warn('[fbWrite] Ignorado após clean:', col + '/' + id);
    return;
  }
  // Estas colecções são persistidas através de dbPut, que agora mantém uma
  // fila durável e envia lotes confirmados ao Supabase. Evitar uma segunda
  // escrita fire-and-forget para o mesmo registo.
  if (['alunos','notas','users','cfg','historico'].includes(col)) {
    console.log('[fbWrite] ' + col + '/' + id + ' delegado à fila durável de dbPut.');
    return;
  }
  _queueDoc(col, id, clean);
  if (!SB) return;
  if (_isQuotaExcedida()) return;
  if (col === 'historico') return; // histórico: só sync manual
  // CORRECÇÃO BUG5: fbWrite apenas enfileira o doc localmente.
  // A quota só é contada durante flushSyncQueue (sincronização agendada).
  // Isto garante que a quota só é consumida no intervalo configurado.
  _fbWriteLocal(col, id, clean);
  _syncQueue.delete(col + '/' + id);
  // NÃO contar quota aqui — é contada em flushSyncQueue
}
// ─────────────────────────────────────────────────────────────────────────────

// ========== INDEXEDDB ==========
function _applyUpgrades(db, e) {
  if (!db.objectStoreNames.contains('alunos')) {
    const s = db.createObjectStore('alunos', {keyPath:'id'});
    s.createIndex('ano','anoLectivo');
    s.createIndex('proc','processo');
    s.createIndex('masterId','masterId');
  }
  if (!db.objectStoreNames.contains('notas')) {
    const n = db.createObjectStore('notas', {keyPath:'id'});
    n.createIndex('aid','alunoId');
    n.createIndex('ano','anoLectivo');
  }
  if (!db.objectStoreNames.contains('cfg')) db.createObjectStore('cfg', {keyPath:'k'});
  if (!db.objectStoreNames.contains('users')) {
    const u = db.createObjectStore('users', {keyPath:'id'});
    u.createIndex('email','email', {unique:true});
    u.createIndex('status','status');
  }
  if (e && e.oldVersion < 4 && db.objectStoreNames.contains('alunos')) {
    try {
      const s = e.target.transaction.objectStore('alunos');
      if (!s.indexNames.contains('masterId')) s.createIndex('masterId','masterId');
    } catch(ex) {}
  }
  if (!db.objectStoreNames.contains('historico')) {
    const h = db.createObjectStore('historico', {keyPath:'id'});
    h.createIndex('tipo','tipo');
    h.createIndex('utilizadorId','utilizadorId');
    h.createIndex('timestamp','timestamp');
    h.createIndex('area','area');
  }
  // Eliminar os stores locais da funcionalidade removida.
  ['comunicados_store','conversas_store','chat_store','conv_msgs_store'].forEach(name => {
    if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
  });
  if (!db.objectStoreNames.contains('sync_deletions')) db.createObjectStore('sync_deletions', {keyPath:'id'});
}


function _openDB(version) {
  return new Promise((res, rej) => {
    const r = indexedDB.open('SGEv4', version);
    r.onupgradeneeded = e => _applyUpgrades(e.target.result, e);
    r.onsuccess = e => res(e.target.result);
    r.onerror = () => rej(r.error);
  });
}

const _SGE_REQUIRED_STORES = [
  'alunos','notas','cfg','users','historico','sync_deletions'
];

function _dbHasRequiredStores(db) {
  return !!db && _SGE_REQUIRED_STORES.every(name => db.objectStoreNames.contains(name));
}

function _openDB(version) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('SGEv4', version);
    req.onupgradeneeded = event => _applyUpgrades(event.target.result, event);
    req.onsuccess = event => resolve(event.target.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('A base de dados está bloqueada por outro separador. Feche as outras janelas do SGE.'));
  });
}

async function initDB() {
  if (_dbHasRequiredStores(DB)) return DB;
  if (_dbInitPromise) return _dbInitPromise;

  _dbInitPromise = (async () => {
    // A sonda identifica a versão e os stores sem fechar a ligação principal.
    const info = await new Promise((resolve, reject) => {
      const probe = indexedDB.open('SGEv4');
      probe.onupgradeneeded = event => _applyUpgrades(event.target.result, event);
      probe.onsuccess = event => {
        const db = event.target.result;
        const result = {
          version: db.version,
          missing: _SGE_REQUIRED_STORES.filter(name => !db.objectStoreNames.contains(name))
        };
        db.close();
        resolve(result);
      };
      probe.onerror = () => reject(probe.error || new Error('Não foi possível verificar a base de dados local.'));
      probe.onblocked = () => reject(new Error('A base de dados está bloqueada por outro separador.'));
    });

    // Se faltar algum store, força upgrade antes de permitir leituras/escritas.
    const targetVersion = Math.max(10, info.version + (info.version < 10 || info.missing.length ? 1 : 0));
    const db = await _openDB(targetVersion);
    const missing = _SGE_REQUIRED_STORES.filter(name => !db.objectStoreNames.contains(name));
    if (missing.length) {
      db.close();
      throw new Error('Não foi possível criar os stores locais: ' + missing.join(', '));
    }
    db.onversionchange = () => {
      try { db.close(); } catch (_) {}
      if (DB === db) DB = null;
    };
    DB = db;
    return DB;
  })().catch(error => {
    DB = null;
    throw error;
  }).finally(() => { _dbInitPromise = null; });

  return _dbInitPromise;
}

async function ensureDB() {
  if (!_dbHasRequiredStores(DB)) await initDB();
  if (!_dbHasRequiredStores(DB)) throw new Error('A base de dados local não ficou totalmente inicializada.');
  return DB;
}

function tx(store, mode, fn) {
  // Cada operação espera pela ligação e pelo esquema completo.
  return ensureDB().then(() => new Promise((resolve, reject) => {
    try {
      const activeDB = DB;
      if (!activeDB || !activeDB.objectStoreNames.contains(store)) {
        if (store === 'historico') { reject(new Error('Store historico não existe')); return; }
        resolve(mode === 'readonly' ? (fn.length === 0 ? [] : null) : undefined);
        return;
      }
      const transaction = activeDB.transaction(store, mode);
      const request = fn(transaction.objectStore(store));
      request.onsuccess = () => resolve(request.result ?? (mode === 'readonly' ? [] : undefined));
      request.onerror = () => reject(request.error);
      transaction.onerror = () => reject(transaction.error);
    } catch(error) { reject(error); }
  }));
}

// dbGet: devolve null se a chave não existir.
const dbGet = async (store, key) => {
  try {
    await ensureDB();
    if (!DB.objectStoreNames.contains(store)) return null;
    const request = DB.transaction(store, 'readonly').objectStore(store).get(key);
    return await new Promise(resolve => {
      request.onsuccess = () => resolve(request.result !== undefined ? request.result : null);
      request.onerror = () => resolve(null);
    });
  } catch(error) { return null; }
};
const dbPut = async (store, obj) => {
  const syncApi = window.SGESync;
  const remoto = !!window.__SGE_SUPPRESS_AUTO_SYNC;
  const preparado = (!remoto && syncApi && typeof syncApi.prepararGravacaoLocal === 'function')
    ? syncApi.prepararGravacaoLocal(store, obj) : obj;
  const result = await tx(store, 'readwrite', objectStore => objectStore.put(preparado));
  if (!remoto && preparado !== obj && syncApi && typeof syncApi.registarAlteracao === 'function') {
    syncApi.registarAlteracao(store, preparado);
  }
  return result;
};
const dbDel = async (store, key) => {
  const result = await tx(store, 'readwrite', objectStore => objectStore.delete(key));
  const syncApi = window.SGESync;
  if (!window.__SGE_SUPPRESS_REMOTE_APPLY && syncApi && typeof syncApi.registarEliminacao === 'function') {
    syncApi.registarEliminacao(store, key);
  }
  return result;
};
const dbAll = store => tx(store, 'readonly', objectStore => objectStore.getAll())
  .then(result => Array.isArray(result) ? result : []).catch(() => []);
window.dbAll = dbAll;
// Leitura estrita para operações de segurança: ao contrário de dbAll, não oculta falhas IndexedDB.
window.dbAllStrict = store => tx(store, 'readonly', objectStore => objectStore.getAll())
  .then(result => Array.isArray(result) ? result : []);

async function dbByIdx(store, index, value) {
  await ensureDB();
  const request = DB.transaction(store, 'readonly').objectStore(store).index(index).getAll(value);
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

  } catch(e) { console.warn('[notificações]', e); }

  _notificacoes = novas;
  renderNotifPanel();
  atualizarBadgeNotif();
}

function iniciarVerificacaoNotificacoes() {
  verificarNotificacoes();
  if (_notifCheckTimer) clearInterval(_notifCheckTimer);
  // Intervalo reduzido para 30s — garante actualização quasi-instantânea
  _notifCheckTimer = setInterval(verificarNotificacoes, 5000);
  // Iniciar notificações do browser em tempo real
}

async function detectarIP() {
  try {
    const resp = await fetch('https://api.ipify.org?format=json', {signal: AbortSignal.timeout(4000)});
    const data = await resp.json();
    window._clientIP = data.ip || null;
  } catch(e) {
    try {
      const r2 = await fetch('https://api.my-ip.io/ip.json', {signal: AbortSignal.timeout(3000)});
      const d2 = await r2.json();
      window._clientIP = d2.ip || null;
    } catch(e2) { window._clientIP = null; }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// INÍCIO DA SECÇÃO INIT
// ═══════════════════════════════════════════════════════════════════════════
async function init(){
  try{
    // ── BLOQUEIO IMEDIATO se licença foi revogada na sessão anterior ──────────
    try {
      if (localStorage.getItem('sge_licence_revoked') === '1') {
        // Verificar se continua revogado no servidor antes de bloquear permanentemente
        // Por segurança, bloquear imediatamente e deixar o listener de licença desbloquear se necessário
        document.getElementById('main-system') && (document.getElementById('main-system').style.display = 'none');
        document.getElementById('sidebar') && (document.getElementById('sidebar').style.display = 'none');
        document.getElementById('login-screen') && (document.getElementById('login-screen').style.display = 'none');
        if (typeof _sgeShowBlockScreen === 'function') {
          _sgeShowBlockScreen(
            'A licença desta escola foi revogada pelo administrador.\nContacte o suporte SGE para renovação.',
            '#ef4444', '🔒'
          );
        }
        // A flag local será limpa após a próxima autenticação válida.
      }
    } catch(_) {}
    // Detectar IP para auditoria (assíncrono, não bloqueia)
    detectarIP();
    // Restaurar estados das secções da navegação
    restoreNavSectionStates();
    // Ensure toast container exists
    if (!document.getElementById('toasts')) {
      const toastContainer = document.createElement('div');
      toastContainer.id = 'toasts';
      document.body.appendChild(toastContainer);
    }
    
    // ── RESET DO INDEXEDDB QUANDO MUDA A ESCOLA ─────────────────────────────
    // O IndexedDB 'SGEv4' é partilhado por todo o domínio. Se a escola activa
    // mudou (projectId diferente do último registado), apagar o IDB inteiro antes
    // de abrir, para que a nova escola comece com dados limpos da sua BD.
    await (async function _resetIDBIfSchoolChanged() {
      try {
        // v6: usar sge_school_id como fonte de verdade (isolamento por escola)
        // Fallback para sge_active_fb_config por retrocompatibilidade
        let currentProjectId = localStorage.getItem('sge_school_id');
        if (!currentProjectId) {
          const activeCfgRaw = localStorage.getItem('sge_active_fb_config');
          if (activeCfgRaw) {
            try {
              const activeCfg = JSON.parse(activeCfgRaw);
              currentProjectId = activeCfg && activeCfg.projectId;
            } catch(_e) {}
          }
        }
        // Tentar obter via _SGE_ACTIVE_CFG (definido pelo supabase-init v6)
        if (!currentProjectId && window._SGE_ACTIVE_CFG) {
          currentProjectId = window._SGE_ACTIVE_CFG.projectId;
        }
        if (!currentProjectId) return;

        const lastProjectId = localStorage.getItem('sge_last_project_id');

        if (lastProjectId && lastProjectId !== currentProjectId) {
          // Escola mudou — apagar IndexedDB desta escola anterior
          console.log('[SGE] Escola mudou (' + lastProjectId + ' → ' + currentProjectId + ') — a limpar IndexedDB...');
          await new Promise((resolve) => {
            const req = indexedDB.deleteDatabase('SGEv4');
            req.onsuccess = () => { console.log('[SGE] IndexedDB limpo para nova escola.'); resolve(); };
            req.onerror   = () => { console.warn('[SGE] Erro ao limpar IDB:', req.error); resolve(); };
            req.onblocked = () => { console.warn('[SGE] IDB bloqueado — feche outros separadores.'); resolve(); };
          });
          // Limpar sessão anterior (utilizadores da outra escola)
          localStorage.removeItem('sge_adm_session_id');
        }

        // Registar o projectId activo
        localStorage.setItem('sge_last_project_id', currentProjectId);
      } catch(e) {
        console.warn('[SGE] _resetIDBIfSchoolChanged erro:', e);
      }
    })();
    // ────────────────────────────────────────────────────────────────────────

    await initDB();
    await _flushLogQueue(); // Processar histórico pendente
    await loadCfg();
    initSupabase();
    setupPermissoesListener(); // única chamada — duplicata removida (causava 2 listeners na BD)
    bindEvents();
    bindClearButtons();
    bindAnosAnteriores();
    bindControlTab();
    startClock();
    await carregarPermissoesDoSupabase();

    // INICIAR SINCRONIZAÇÃO AUTOMÁTICA A CADA 2 MINUTOS
    if (typeof iniciarAutoSyncPeriodico === 'function') {
      iniciarAutoSyncPeriodico();
    }

    // ── Restaurar sessão ao recarregar a página ──────────────────────────
    // Validação SEMPRE feita no Supabase (nunca só IDB). sge_adm_session_id é
    // apenas uma pista de qual user buscar; a validação final vem da BD.
    const savedSessionId = localStorage.getItem('sge_adm_session_id');
    if (savedSessionId) {
      try {
        let user = null;
        if (SB && isOnline) {
          // Verificar SEMPRE no Supabase primeiro
          try {
            const { db, doc: _docRef, getDoc: _getDoc } = SB;
            const snap = await _getDoc(_docRef(db, 'users', savedSessionId));
            const fbUser = (snap && snap.exists && snap.exists()) ? (snap.data ? snap.data() : snap) : null;
            if (fbUser && fbUser.id) {
              await dbPut('users', fbUser).catch(() => {});
              user = fbUser;
            }
          } catch(eFB) {
            // Supabase inacessivel: fallback IDB apenas para manter sessão activa
            console.warn('[sessao] Supabase indisponivel na restauracao de sessao:', eFB);
            user = await dbGet('users', savedSessionId).catch(() => null);
          }
        } else {
          // Offline: permitir IDB para nao bloquear uso sem internet
          user = await dbGet('users', savedSessionId).catch(() => null);
        }

        if (user && user.status === 'approved') {
          currentUser = user;
          isVip = await calcIsVip(user);
          await iniciarSessaoUI(user);
          await _flushLogQueue();
          // Aplicar permissoes dinamicas se professor
          if (currentUser.role === 'teacher') {
            await carregarPermissoesDoSupabase();
            aplicarPermissoesParaProfessor();
          }
          return; // Sessao restaurada, nao mostrar ecra de login
        } else {
          localStorage.removeItem('sge_adm_session_id');
        }
      } catch(e) {
        console.warn('Erro ao restaurar sessao:', e);
        localStorage.removeItem('sge_adm_session_id');
      }
    }
    // Sem sessao valida — garantir que ecra de login esta visivel
    document.getElementById('login-screen').style.display = 'flex';
    // ────────────────────────────────────────────────────────────────────

    // Controlo de acesso: sistema só acessível após activação via Janela de Licença
    if (window._SGE_NOT_ACTIVATED || window._SB_CONFIG_MISSING) {
      // v6: o supabase-init já tentou todas as fontes (URL, cookie, localStorage).
      // Se chegou aqui, não há config válida — mostrar ecrã de activação.
      // Verificar uma última vez via cookie sge_c_param (pode ter sido escrito
      // pelo supabase-init mas ainda não relido neste ciclo).
      const _gcCk = (n) => { try { const m = document.cookie.match('(?:^|;)\s*'+n+'=([^;]*)'); return m ? decodeURIComponent(m[1]) : ''; } catch(e){ return ''; } };
      const _savedC = _gcCk('sge_c_param');
      if (_savedC) {
        // Há um cookie válido — a config devia ter sido carregada. Recarregar.
        console.warn('[SGE] Config em cookie mas não carregada — a recarregar...');
        setTimeout(() => location.reload(), 500);
        return;
      }

      document.getElementById('login-screen').style.display = 'none';
      if (typeof _mostrarEcraConfiguracaoBD === 'function') {
        _mostrarEcraConfiguracaoBD();
      }
      return;
    }

    // Check if first user
    // Sem sessão guardada → mostrar ecrã de login
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('main-system').style.display = 'none';

    const isFirst = await checkFirstUser();
    if (isFirst) {
      (window.toast||function(){})('Bem-vindo! Crie o primeiro utilizador (será VIP).', 'info', 5000);
    }
    
  }catch(e){
    console.error(e);
    alert('Erro ao iniciar: '+e.message);
  }
}

// Após initSupabase, adicionar:
// Restaurar estado de pausa manual se o utilizador a tinha activa
try {
  if (localStorage.getItem('sge_sb_manual_paused') === '1') {
    _sbManualPaused = true;
    console.log('[SGE] BD estava pausada manualmente — mantendo pausada.');
  }
} catch(_) {}
iniciarAutoSyncPeriodico();
// Actualizar botão de pausa quando o DOM estiver pronto
setTimeout(_atualizarBotaoPausa, 1200);

// Ensure DOM is loaded before init
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// ========== FUNÇÃO PARA GUARDAR DEFINIÇÕES ==========
async function saveSettings() {
  console.log('🔵 Função saveSettings chamada');
  
  try {
    const anoAnterior = S.ano;
    // Recolher valores dos campos
    S.emoji = document.getElementById('d-emoji')?.value || '🏫';
    S.sname = document.getElementById('d-sname')?.value || 'SGE Escolar';
    S.escola = document.getElementById('d-escola')?.value || '';
    S.ano = document.getElementById('d-ano')?.value || S.ano;
    S.cab1 = document.getElementById('d-cab1')?.value || '';
    S.cab2 = document.getElementById('d-cab2')?.value || '';
    S.cab3 = document.getElementById('d-cab3')?.value || '';
    S.cab4 = document.getElementById('d-cab4')?.value || '';
    S.cab5 = document.getElementById('d-cab5')?.value || '';
    S.dir = document.getElementById('d-dir')?.value || '';
    S.sped = document.getElementById('d-sped')?.value || '';
    S.sadm = document.getElementById('d-sadm')?.value || '';
    S.csec = document.getElementById('d-csec')?.value || '';
    // Data e local da pauta geral
    S.pautaLocal = document.getElementById('d-pauta-local')?.value || '';
    S.pautaDia   = document.getElementById('d-pauta-dia')?.value   || '';
    S.pautaMes   = document.getElementById('d-pauta-mes')?.value   || '';
    S.pautaAno   = document.getElementById('d-pauta-ano')?.value   || '';
    S.pautaNumero= document.getElementById('d-pauta-numero')?.value|| '';
    // Data do Conselho de Notas
    S.conselhoLocal = document.getElementById('d-conselho-local')?.value || '';
    S.conselhoDia   = document.getElementById('d-conselho-dia')?.value   || '';
    S.conselhoMes   = document.getElementById('d-conselho-mes')?.value   || '';
    S.conselhoAno   = document.getElementById('d-conselho-ano')?.value   || '';
    // Configurações de Certificados
    S.certNum               = document.getElementById('d-cert-num')?.value || '';
    S.certDecretoNum        = document.getElementById('d-cert-decreto')?.value || '';
    S.certProcessoNum       = document.getElementById('d-cert-processo')?.value || '';
    S.certLivroNum          = document.getElementById('d-cert-livro')?.value || '';
    S.certConferido         = document.getElementById('d-cert-conferido')?.value || '';
    S.certColegio           = document.getElementById('d-cert-colegio')?.value || '';
    S.certMunicipioEscola   = document.getElementById('d-cert-municipio-escola')?.value || '';
    S.certConferido         = document.getElementById('d-cert-conferido')?.value || '';
    S.certBBranco           = document.getElementById('d-cert-b-branco')?.checked || false;

    // Tipografia por documento
    if (typeof _saveDocTypoFromUI === 'function') _saveDocTypoFromUI();
    else if (typeof window._saveDocTypoFromUI === 'function') window._saveDocTypoFromUI();
    if (typeof _applyDocFont === 'function') _applyDocFont();
    else if (typeof window._applyDocFont === 'function') window._applyDocFont();

    // Dizeres do certificado — textarea única
    S.certTextos = {
      textoCompleto:   document.getElementById('d-cert-texto-completo')?.value || '',
      cicloBasico:     document.getElementById('d-cert-ciclo-basico')?.value || '',
      cicloEJA:        document.getElementById('d-cert-ciclo-eja')?.value || '',
      labelConferido:  document.getElementById('d-cert-label-conferido')?.value || '',
      labelDir:        document.getElementById('d-cert-label-dir')?.value || '',
      rodapeA:         document.getElementById('d-cert-rodape-a')?.value || '',
      rodapeB:         document.getElementById('d-cert-rodape-b')?.value || '',
    };

    // Margens
    S.margens = {
      top: document.getElementById('d-mg-top')?.value || '10mm',
      bot: document.getElementById('d-mg-bot')?.value || '10mm',
      left: document.getElementById('d-mg-left')?.value || '10mm',
      right: document.getElementById('d-mg-right')?.value || '10mm'
    };
    
    // Validar ano lectivo
    if (!S.ano) {
      (window.toast||function(){})('O ano lectivo é obrigatório.', 'error');
      return;
    }
    
    // Aplicar as configurações na interface
    applySettings();
    
    // Guardar no IndexedDB
    let definicoesSincronizadas = false;
    if (typeof saveCfg === 'function') {
      definicoesSincronizadas = await saveCfg();
      console.log(definicoesSincronizadas ? '✅ Definições confirmadas no Supabase' : '✅ Configurações guardadas localmente; sincronização pendente');
      if (anoAnterior !== S.ano) {
        _invalidarCache('alunos');
        _invalidarCache('notas');
      }
    } else {
      console.warn('⚠️ Função saveCfg não encontrada');
      // Fallback: guardar no localStorage
      try {
        localStorage.setItem('sge_settings', JSON.stringify(S));
      } catch(e) {
        console.error('Erro ao guardar no localStorage:', e);
      }
    }
    
    // Actualizar imediatamente os ecrãs dependentes do ano lectivo activo.
    if (anoAnterior !== S.ano) {
      if (typeof loadDash === 'function') await loadDash();
      const activeTab = document.querySelector('.tab-pane.active')?.id || '';
      if (activeTab === 'tab-alunos' && typeof loadAlunos === 'function') await loadAlunos();
      if (activeTab === 'tab-minipautas' && typeof loadMP === 'function') await loadMP();
      if (activeTab === 'tab-pautastrim' && typeof loadPT === 'function') await loadPT();
      if (activeTab === 'tab-pautageral' && typeof loadPG === 'function') await loadPG();
    }
    // Mostrar mensagem de sucesso
    logAction('edicao','sistema','Definições do sistema guardadas.');
    const msg = definicoesSincronizadas
      ? 'Definições guardadas e sincronizadas! ☁️'
      : 'Definições guardadas neste dispositivo. Serão sincronizadas quando a ligação ao Supabase estiver disponível.';
    (window.toast||function(){})(msg, 'success');
    
    // Registrar no histórico se disponível
    if (typeof logAction === 'function') {
      logAction('edicao', 'sistema', 'Definições actualizadas por ' + (window.currentUser ? window.currentUser.nome : 'sistema'));
    }
    
  } catch (error) {
    console.error('❌ Erro ao guardar definições:', error);
    (window.toast||function(){})('Erro ao guardar definições: ' + error.message, 'error');
  }
}

// Garantir que o botão tem o evento correto
setTimeout(function() {
  const btn = document.getElementById('btn-salvar-def');
  if (btn) {
    // Remover eventos antigos (se houver)
    const novoBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(novoBtn, btn);
    
    // Adicionar evento novo
    novoBtn.addEventListener('click', saveSettings);
    console.log('✅ Evento do botão Guardar Definições recarregado');
  } else {
    console.error('❌ Botão btn-salvar-def não encontrado no DOM');
  }
}, 1000);

// ── Expor funções necessárias para o escopo global (chamadas via onclick em HTML) ──
window.toggleNavSection = toggleNavSection;

// ═══════════════════════════════════════════════════════════════════════════
// MÓDULO: RECUPERAÇÃO / ALTERAÇÃO DE SENHA
// ═══════════════════════════════════════════════════════════════════════════

function initForgotPassword() {
  const btnForgot = document.getElementById('btn-forgot-pw');
  const overlay = document.getElementById('forgot-pw-overlay');
  const btnClose = document.getElementById('btn-close-forgot');
  const btnSend = document.getElementById('btn-send-forgot');
  const msgEl = document.getElementById('forgot-msg');

  // Usar flag para evitar duplicação de listeners se chamado mais que uma vez
  if (overlay && overlay._forgotInited) return;
  if (overlay) overlay._forgotInited = true;

  if (btnForgot) btnForgot.addEventListener('click', () => {
    overlay.style.display = 'flex';
    const inp = document.getElementById('forgot-email');
    // Pré-preencher com o email do campo de login, se existir
    const loginEmail = document.getElementById('login-email');
    if (inp && loginEmail && loginEmail.value.trim()) inp.value = loginEmail.value.trim();
    else if (inp) inp.value = '';
    if (msgEl) { msgEl.textContent = ''; msgEl.style.color = ''; }
  });

  if (btnClose) btnClose.addEventListener('click', () => {
    overlay.style.display = 'none';
  });

  if (overlay) overlay.addEventListener('click', e => {
    if (e.target === overlay) overlay.style.display = 'none';
  });

  if (btnSend) btnSend.addEventListener('click', async () => {
    const emailInput = document.getElementById('forgot-email');
    const email = (emailInput ? emailInput.value.trim() : '').toLowerCase();

    if (!email || !email.includes('@')) {
      if (msgEl) { msgEl.style.color = '#ef4444'; msgEl.textContent = 'Introduza um email válido.'; }
      return;
    }

    if (btnSend) { btnSend.disabled = true; btnSend.textContent = 'A enviar...'; }

    // Procurar utilizador (case-insensitive)
    let user = null;
    try {
      const localUsers = await dbAll('users');
      user = localUsers.find(u => u.email && u.email.toLowerCase() === email) || null;

      if (!user && SB && isOnline) {
        const { db, collection, getDocs } = SB;
        const snap = await getDocs(collection(db, 'users'));
        const fbUser = snap.docs.map(d => d.data()).find(u => u.email && u.email.toLowerCase() === email);
        if (fbUser) {
          await dbPutSafe('users', fbUser);
          user = fbUser;
        }
      }
    } catch(e) {
      console.warn('[forgotPw] erro ao procurar utilizador:', e);
    }

    if (btnSend) { btnSend.disabled = false; btnSend.textContent = 'Enviar Pedido'; }

    if (!user) {
      // Por segurança, não revelar se o email existe ou não
      if (msgEl) { msgEl.style.color = '#22c55e'; msgEl.textContent = '✅ Se o email existir no sistema, o administrador será notificado.'; }
      setTimeout(() => { overlay.style.display = 'none'; }, 3000);
      return;
    }

    // Marcar como solicitando reset
    user.resetSolicitado = true;
    user.resetAprovado = false;
    user.resetSolicitadoEm = new Date().toISOString();
    user._updatedAt = Date.now();
    try {
      fbWrite('users', user.id, user); // BD primeiro
      await dbPut('users', user);
      if (msgEl) { msgEl.style.color = '#22c55e'; msgEl.textContent = '✅ Pedido enviado! Aguarde aprovação do administrador.'; }
    } catch(e) {
      if (msgEl) { msgEl.style.color = '#ef4444'; msgEl.textContent = 'Erro ao enviar pedido. Tente novamente.'; }
    }
    setTimeout(() => { overlay.style.display = 'none'; }, 3000);
  });
}

// Alteração da palavra-passe pelo Supabase Auth.
function initChangePw() {
  window.sgeOpenChangePw = function() {
    const modal = document.getElementById('mo-change-pw');
    if (!modal) {
      console.error('[SGE-AUTH] Modal mo-change-pw não existe no HTML.');
      toast('Não foi possível abrir a janela de alteração da palavra-passe.', 'error');
      return;
    }
    modal.classList.add('open');
    const error = document.getElementById('cp-error');
    if (error) error.textContent = '';
  };

  window.sgeSaveChangePw = async function() {
    const oldEl = document.getElementById('cp-old');
    const newEl = document.getElementById('cp-new');
    const confEl = document.getElementById('cp-conf');
    const errEl = document.getElementById('cp-error');
    const saveBtn = document.getElementById('btn-change-pw-save');
    if (!oldEl || !newEl || !confEl || !errEl || !saveBtn) return;

    const oldPw = oldEl.value, newPw = newEl.value, conf = confEl.value;
    errEl.textContent = '';
    if (!newPw || !conf) { errEl.textContent = 'Preencha a nova palavra-passe e a confirmação.'; return; }
    if (newPw.length < 8) { errEl.textContent = 'A palavra-passe deve ter no mínimo 8 caracteres.'; return; }
    if (newPw !== conf) { errEl.textContent = 'As palavras-passe não coincidem.'; return; }

    const client = window._SB && window._SB._client;
    if (!client || !client.auth) {
      errEl.textContent = 'A ligação ao Supabase Auth não está disponível. Actualize a página e tente novamente.';
      return;
    }

    const originalText = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = 'A guardar…';
    try {
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError) throw authError;
      const authUser = authData && authData.user;
      if (!authUser) throw new Error('A sessão expirou. Inicie sessão novamente.');
      if (currentUser && currentUser.id && String(currentUser.id) !== String(authUser.id)) {
        throw new Error('A sessão autenticada não corresponde ao utilizador activo. Volte a iniciar sessão.');
      }

      const updatePayload = { password: newPw };
      // Se a conta já tinha palavra-passe, validar a actual. Em contas convidadas
      // sem palavra-passe definida, a sessão autenticada permite definir a primeira.
      if (oldPw) updatePayload.currentPassword = oldPw;
      const { error: updateError } = await client.auth.updateUser(updatePayload);
      if (updateError) throw updateError;

      ['cp-old','cp-new','cp-conf'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      closeMo('mo-change-pw');
      toast('Palavra-passe alterada com sucesso.', 'success');
    } catch(error) {
      console.error('[SGE-AUTH] Erro ao alterar palavra-passe:', error);
      errEl.textContent = error.message || 'Não foi possível alterar a palavra-passe.';
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = originalText;
    }
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// MÓDULO: FOTO DE PERFIL
// ═══════════════════════════════════════════════════════════════════════════

function initProfilePhoto() {
  const input = document.getElementById('sidebar-foto-input');
  const avatarEmoji = document.getElementById('sidebar-avatar-emoji');
  const avatarImg = document.getElementById('sidebar-avatar-img');

  if (input) input.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      // Comprimir para 100x100
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 100; canvas.height = 100;
        canvas.getContext('2d').drawImage(img, 0, 0, 100, 100);
        const data = canvas.toDataURL('image/jpeg', 0.7);
        // Save to user record
        const user = await dbGet('users', currentUser.id);
        if (user) {
          user.fotoPerfil = data;
          user._updatedAt = Date.now();
          fbWrite('users', user.id, user); // BD primeiro
          await dbPut('users', user);
          currentUser = user;
          _applySidebarAvatar(data);
          (window.toast||function(){})('📷 Foto actualizada!', 'success');
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  });
}

const SGE_PROFILE_EMOJIS = ['👤','😀','😎','🤓','🧑‍🏫','👨‍🏫','👩‍🏫','🎓','📚','✏️','🖊️','🧠','🌟','⭐','🔥','💡','🏆','⚽','🎨','🎵','🌍','🦁','🐘','🦅','🌻','🌈','🚀','💻','❤️','🙏'];
async function initProfilePersonalization() {
  if (!currentUser) return;
  // Recuperar a personalização persistida do próprio utilizador antes de desenhar o perfil.
  // O objecto de sessão Auth pode não incluir campos personalizados da tabela users.
  try {
    const perfilGuardado = await dbGet('users', currentUser.id);
    if (perfilGuardado) {
      currentUser = { ...perfilGuardado, ...currentUser,
        emojiPerfil: currentUser.emojiPerfil || perfilGuardado.emojiPerfil || '👤',
        fotoPerfil: perfilGuardado.fotoPerfil || currentUser.fotoPerfil || ''
      };
      window.currentUser = currentUser;
    }
  } catch(error) { console.warn('[SGE] Não foi possível recuperar a personalização do perfil:', error); }
  const host = document.querySelector('#sidebar .user-info');
  if (!host) return;
  let panel = document.getElementById('sge-personal-profile-controls');
  if (!panel) { panel = document.createElement('div'); panel.id = 'sge-personal-profile-controls'; panel.style.cssText = 'display:grid;gap:7px;margin-top:8px'; host.appendChild(panel); }
  const activeTheme = (() => { try { return localStorage.getItem('sge_device_theme_' + currentUser.id) || S.tema || 't-blue'; } catch(e) { return S.tema || 't-blue'; } })();
  const safeTheme = ['system','t-blue','t-green','t-purple','t-orange','t-light'].includes(activeTheme) ? activeTheme : 't-blue';
  _sgeApplyDeviceTheme(safeTheme);
  panel.innerHTML = '<div style="display:flex;gap:5px;align-items:center"><button type="button" id="sge-profile-emoji-btn" style="flex:1;padding:5px 6px;background:var(--bg0);border:1px solid var(--br2);border-radius:5px;color:var(--tx2);font-size:10px;cursor:pointer">' + (currentUser.emojiPerfil || '😀') + ' Emoji do perfil</button><select id="sge-device-theme" aria-label="Tema deste dispositivo" title="Tema apenas neste dispositivo" style="flex:1;min-width:0;padding:5px;background:var(--bg0);border:1px solid var(--br2);border-radius:5px;color:var(--tx2);font-size:10px"><option value="system">📱 Igual ao dispositivo</option><option value="t-blue">🔵 Azul escuro</option><option value="t-green">🟢 Verde</option><option value="t-purple">🟣 Roxo</option><option value="t-orange">🟠 Laranja</option><option value="t-light">⚪ Claro</option></select></div><div style="font-size:9px;color:var(--tx3)">Preferência individual, guardada neste dispositivo. A opção automática acompanha o modo claro/escuro do sistema.</div><div id="sge-profile-emoji-picker" style="display:none;grid-template-columns:repeat(6,1fr);gap:4px;padding:7px;background:var(--bg0);border:1px solid var(--br2);border-radius:7px"></div>';
  const theme = document.getElementById('sge-device-theme');
  if (theme) { theme.value = safeTheme; theme.onchange = () => setTheme(theme.value); }
  const picker = document.getElementById('sge-profile-emoji-picker');
  if (picker) {
    picker.style.display = 'none';
    picker.innerHTML = SGE_PROFILE_EMOJIS.map(em => '<button type="button" data-profile-emoji="' + em + '" style="padding:5px 2px;border:1px solid var(--br);border-radius:6px;background:var(--bg1);font-size:20px;cursor:pointer">' + em + '</button>').join('');
    picker.querySelectorAll('[data-profile-emoji]').forEach(btn => btn.addEventListener('click', () => guardarEmojiPerfil(btn.dataset.profileEmoji)));
  }
  const trigger = document.getElementById('sge-profile-emoji-btn');
  if (trigger) trigger.onclick = () => { if (picker) picker.style.display = picker.style.display === 'grid' ? 'none' : 'grid'; };
  _applySidebarProfileAvatar(currentUser.fotoPerfil || '', currentUser.emojiPerfil || '👤');
  const emojiTrigger = document.getElementById('sge-profile-emoji-btn');
  if (emojiTrigger) emojiTrigger.textContent = (currentUser.emojiPerfil || '😀') + ' Emoji do perfil';
  if (!window._sgePendingEmojiListener) {
    window._sgePendingEmojiListener = true;
    window.addEventListener('online', () => setTimeout(sincronizarEmojiPerfilPendente, 1200));
  }
  sincronizarEmojiPerfilPendente();
}
async function guardarEmojiPerfil(emoji) {
  if (!currentUser || !currentUser.id || !SGE_PROFILE_EMOJIS.includes(emoji)) return;
  const uid = String(currentUser.id);
  const emojiAnterior = currentUser.emojiPerfil || '👤';
  const online = navigator.onLine !== false && !window.__SGE_OFFLINE_MODE;
  try {
    currentUser = { ...currentUser, emojiPerfil: emoji };
    window.currentUser = currentUser;
    try {
      const cached = JSON.parse(localStorage.getItem('sge_offline_profile') || 'null');
      if (cached && cached.userId === uid && cached.profile) {
        cached.profile.avatar_emoji = emoji;
        localStorage.setItem('sge_offline_profile', JSON.stringify(cached));
      }
      if (!online) localStorage.setItem('sge_pending_profile_emoji_' + uid, emoji);
    } catch(cacheError) {
      console.warn('[SGE] Não foi possível actualizar a cópia offline do perfil:', cacheError);
    }
    _applySidebarProfileAvatar(currentUser.fotoPerfil || '', emoji);
    const trigger = document.getElementById('sge-profile-emoji-btn');
    if (trigger) trigger.textContent = emoji + ' Emoji do perfil';
    const picker = document.getElementById('sge-profile-emoji-picker');
    if (picker) picker.style.display = 'none';

    if (online) {
      const client = window._SB && window._SB._client;
      if (!client) throw new Error('Ligação ao Supabase indisponível. Tente novamente.');
      const { data: savedProfile, error } = await client.from('profiles')
        .update({ avatar_emoji: emoji }).eq('id', uid).select('id,avatar_emoji').maybeSingle();
      if (error) throw error;
      if (!savedProfile || savedProfile.id !== uid || savedProfile.avatar_emoji !== emoji) {
        throw new Error('O Supabase não confirmou a actualização do emoji neste perfil.');
      }
      try { localStorage.removeItem('sge_pending_profile_emoji_' + uid); } catch(e) {}
      (window.toast || function(){})('Emoji do perfil guardado na conta.', 'success');
    } else {
      (window.toast || function(){})('Emoji guardado neste dispositivo. Será sincronizado quando a ligação voltar.', 'success');
    }
  } catch(error) {
    console.error('[SGE] Erro ao guardar emoji do perfil:', error);
    const mensagem = String(error && (error.message || error) || '');
    const falhaRede = navigator.onLine === false || /fetch|network|timeout|offline|connection|load failed|failed to fetch/i.test(mensagem);
    if (falhaRede) {
      try { localStorage.setItem('sge_pending_profile_emoji_' + uid, emoji); } catch(e) {}
      (window.toast || function(){})('Ligação interrompida. O emoji ficou guardado localmente e será sincronizado quando a ligação voltar.', 'warning', 7000);
    } else {
      currentUser = { ...currentUser, emojiPerfil: emojiAnterior };
      window.currentUser = currentUser;
      _applySidebarProfileAvatar(currentUser.fotoPerfil || '', emojiAnterior);
      const trigger = document.getElementById('sge-profile-emoji-btn');
      if (trigger) trigger.textContent = emojiAnterior + ' Emoji do perfil';
      try {
        const cached = JSON.parse(localStorage.getItem('sge_offline_profile') || 'null');
        if (cached && cached.userId === uid && cached.profile) {
          cached.profile.avatar_emoji = emojiAnterior;
          localStorage.setItem('sge_offline_profile', JSON.stringify(cached));
        }
        localStorage.removeItem('sge_pending_profile_emoji_' + uid);
      } catch(e) {}
      (window.toast || function(){})('Não foi possível guardar o emoji: ' + mensagem, 'error', 7000);
    }
  }
}
async function sincronizarEmojiPerfilPendente() {
  if (!currentUser || !currentUser.id || navigator.onLine === false || window.__SGE_OFFLINE_MODE) return false;
  const key = 'sge_pending_profile_emoji_' + String(currentUser.id);
  let emoji = null;
  try { emoji = localStorage.getItem(key); } catch(e) {}
  if (!emoji || !SGE_PROFILE_EMOJIS.includes(emoji)) return false;
  const client = window._SB && window._SB._client;
  if (!client) return false;
  try {
    const uid = String(currentUser.id);
    const { data: savedProfile, error } = await client.from('profiles')
      .update({ avatar_emoji: emoji }).eq('id', uid).select('id,avatar_emoji').maybeSingle();
    if (error) throw error;
    if (!savedProfile || savedProfile.id !== uid || savedProfile.avatar_emoji !== emoji) {
      throw new Error('O Supabase não confirmou a sincronização do emoji.');
    }
    localStorage.removeItem(key);
    currentUser = { ...currentUser, emojiPerfil: emoji };
    window.currentUser = currentUser;
    _applySidebarProfileAvatar(currentUser.fotoPerfil || '', emoji);
    return true;
  } catch(error) {
    console.warn('[SGE] Emoji pendente ainda não sincronizado:', error.message || error);
    return false;
  }
}
function _applySidebarProfileAvatar(foto, emoji) {
  const avatar = document.getElementById('sidebar-avatar');
  const avatarEmoji = document.getElementById('sidebar-avatar-emoji');
  const avatarImg = document.getElementById('sidebar-avatar-img');
  if (avatar) avatar.style.position = 'relative';
  if (foto && avatarImg) {
    avatarImg.src = foto; avatarImg.style.display = 'block';
    if (avatarEmoji && emoji && emoji !== '👤') {
      avatarEmoji.textContent = emoji; avatarEmoji.style.display = 'block';
      avatarEmoji.style.cssText = 'position:absolute;right:0;bottom:0;z-index:2;font-size:12px;line-height:1;background:var(--bg0);border-radius:10px;padding:1px;box-shadow:0 0 0 1px var(--ac)';
    } else if (avatarEmoji) avatarEmoji.style.display = 'none';
  } else {
    if (avatarImg) { avatarImg.removeAttribute('src'); avatarImg.style.display = 'none'; }
    if (avatarEmoji) { avatarEmoji.textContent = emoji || '👤'; avatarEmoji.style.cssText = 'display:block;font-size:16px;'; }
  }
}

function _applySidebarAvatar(foto) {
  const avatarEmoji = document.getElementById('sidebar-avatar-emoji');
  const avatarImg = document.getElementById('sidebar-avatar-img');
  if (!avatarImg) return;
  if (foto) {
    _applySidebarProfileAvatar(foto, currentUser && currentUser.emojiPerfil);
    return;
  } else {
    avatarImg.style.display = 'none';
    if (avatarEmoji) { avatarEmoji.textContent = (currentUser && currentUser.emojiPerfil) || '👤'; avatarEmoji.style.display = 'block'; }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════

// MÓDULO: GESTÃO DE RESET DE SENHA NA ABA DE UTILIZADORES
// ═══════════════════════════════════════════════════════════════════════════

function _renderResetSenhaUsers(users) {
  // Utilizadores com pedido pendente (ainda não aprovado)
  const pendingReset = users.filter(u => u.resetSolicitado && !u.resetAprovado && u.status === 'approved');
  // Utilizadores com reset já aprovado (aguardam novo login para definir senha)
  const approvedReset = users.filter(u => u.resetAprovado === true && u.status === 'approved');

  if (!pendingReset.length && !approvedReset.length) return '';

  let html = '';

  if (pendingReset.length) {
    html += `<div class="card" style="border:1px solid rgba(245,158,11,.4);margin-bottom:14px" id="reset-pendentes-card">
      <div class="card-title" style="color:#f59e0b;margin-bottom:10px">🔑 Solicitações de Nova Senha (${pendingReset.length})</div>
      ${pendingReset.map(u => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px;background:var(--bg2);border-radius:8px;margin-bottom:6px;flex-wrap:wrap;gap:8px" data-reset-row="${u.id}">
          <div>
            <div style="font-weight:600;font-size:13px">${u.nome}</div>
            <div style="font-size:11px;color:var(--tx3)">${u.email} · ${u.cargo}</div>
            <div style="font-size:11px;color:#f59e0b;margin-top:2px">🔑 Pedido em: ${u.resetSolicitadoEm ? new Date(u.resetSolicitadoEm).toLocaleString('pt-AO') : 'data desconhecida'}</div>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-g btn-xs btn-aprovar-reset" data-uid="${u.id}" data-nome="${u.nome}">✅ Aprovar</button>
            <button class="btn btn-d btn-xs btn-rejeitar-reset" data-uid="${u.id}" data-nome="${u.nome}">❌ Recusar</button>
          </div>
        </div>
      `).join('')}
    </div>`;
  }

  if (approvedReset.length) {
    html += `<div class="card" style="border:1px solid rgba(34,197,94,.3);margin-bottom:14px" id="reset-aprovados-card">
      <div class="card-title" style="color:#22c55e;margin-bottom:10px">✅ Resets Aprovados — Aguardam Novo Login (${approvedReset.length})</div>
      ${approvedReset.map(u => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px;background:var(--bg2);border-radius:8px;margin-bottom:6px;flex-wrap:wrap;gap:8px">
          <div>
            <div style="font-weight:600;font-size:13px">${u.nome}</div>
            <div style="font-size:11px;color:var(--tx3)">${u.email} · ${u.cargo}</div>
            <div style="font-size:11px;color:#22c55e;margin-top:2px">✅ Reset aprovado — no próximo login a senha será redefinida</div>
          </div>
          <button class="btn btn-d btn-xs btn-cancelar-reset" data-uid="${u.id}" data-nome="${u.nome}" title="Cancelar aprovação">🚫 Cancelar</button>
        </div>
      `).join('')}
    </div>`;
  }

  return html;
}

// Patch into loadUsers — inject reset requests section
const _origLoadUsers = typeof loadUsers === 'function' ? loadUsers : null;

// ═══════════════════════════════════════════════════════════════════════════
// MÓDULO: DASHBOARD — COMPARAÇÃO ENTRE TURMAS
// ═══════════════════════════════════════════════════════════════════════════

async function loadDashboardComparacaoTurmas() {
  const container = document.getElementById('dash-comparacao-turmas');
  if (!container) return;
  const alunos = await dbByIdx('alunos', 'ano', S.ano);
  const notas = await getAllNotasAno(); // OPT-5
  if (!alunos.length) { container.innerHTML = ''; return; }

  // Agrupar por classe+turma
  const grupos = {};
  alunos.forEach(a => {
    if (!a.turma) return;
    const key = (a.classe || '?') + '_' + a.turma;
    if (!grupos[key]) grupos[key] = { classe: a.classe, turma: a.turma, alunos: [] };
    grupos[key].alunos.push(a);
  });

  const stats = Object.values(grupos).map(g => {
    const medias = g.alunos.map(a => {
      const dd = discs(a);
      const mfds = dd.map(d => {
        const n = getN(notas, a.id, d, S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        return _sgeNotaFinalOficial(a,d,n,S.ano,mfd,a.classe==='9'||a.classe==='EJA2');
      }).filter(v => v !== null);
      return mfds.length ? mfds.reduce((s, v) => s + v, 0) / mfds.length : null;
    }).filter(v => v !== null);
    const media = medias.length ? medias.reduce((s, v) => s + v, 0) / medias.length : 0;
    return { label: `${CLASSES_MAP[g.classe] || g.classe} – T.${g.turma}`, media: parseFloat(media.toFixed(2)), total: g.alunos.length };
  }).filter(s => s.media > 0).sort((a, b) => b.media - a.media).slice(0, 10);

  if (!stats.length) { container.innerHTML = ''; return; }

  const max = Math.max(...stats.map(s => s.media), 20);
  container.innerHTML = `
    <div class="card mt" style="margin-top:14px">
      <div class="card-title" style="margin-bottom:12px">📊 Comparação de Desempenho por Turma</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${stats.map((s, i) => {
          const pct = (s.media / max * 100).toFixed(1);
          const color = s.media >= 14 ? '#22c55e' : s.media >= 10 ? '#3b82f6' : '#ef4444';
          const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i+1)+'º';
          return `<div style="display:flex;align-items:center;gap:10px">
            <div style="width:28px;text-align:center;font-size:13px;flex-shrink:0">${medal}</div>
            <div style="flex:1;min-width:0">
              <div style="display:flex;justify-content:space-between;margin-bottom:3px">
                <span style="font-size:12px;font-weight:600">${s.label}</span>
                <span style="font-size:12px;font-weight:700;color:${color}">${s.media.toFixed(2)} val. · ${s.total} alunos</span>
              </div>
              <div style="background:var(--bg2);border-radius:4px;height:8px;overflow:hidden">
                <div style="height:100%;background:${color};border-radius:4px;width:${pct}%;transition:.4s"></div>
              </div>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>`;
}

// ═══════════════════════════════════════════════════════════════════════════
// INIT NOVOS MÓDULOS
// ═══════════════════════════════════════════════════════════════════════════

// Inicializar módulos logo que o sistema estiver pronto
// Re-expor após sessão iniciada
const _origIniciarSessaoUI = iniciarSessaoUI;
iniciarSessaoUI = async function(user) {
  await _origIniciarSessaoUI(user);
  // Re-expor globals após login
  if (typeof _exposeGlobals === 'function') _exposeGlobals();
  window.currentUser = currentUser;
  // Inicializar novos módulos
  initForgotPassword();
  initChangePw();
  initProfilePhoto();
  initProfilePersonalization();
  // Mostrar avatar
  if (user.fotoPerfil) _applySidebarAvatar(user.fotoPerfil);
  // Carregar comparação de turmas no dashboard
  setTimeout(loadDashboardComparacaoTurmas, 600);
};

// Patch loadDash para incluir comparação
const _origLoadDash = typeof loadDash === 'function' ? loadDash : null;
if (_origLoadDash) {
  const _patchedLoadDash = async function() {
    await _origLoadDash();
    await loadDashboardComparacaoTurmas();
  };
  // Override via prototype trick isn't possible in IIFE scope, so we hook via tab load
}

// Hook tab change para actualizar o dashboard
const _origShowTab = typeof showTab === 'function' ? showTab : null;
if (_origShowTab) {
  showTab = function(tab) {
    _origShowTab(tab);
    if (tab === 'dashboard') {
      setTimeout(loadDashboardComparacaoTurmas, 300);
    }
  };
}

// Também inicializar forgot password na tela de login
initForgotPassword();

// Patch loadUsers to show reset password requests
const _origLoadUsersForPatch = typeof loadUsers === 'function' ? loadUsers : null;
if (_origLoadUsersForPatch) {
  loadUsers = async function() {
    await _origLoadUsersForPatch();
    await _injectResetSenhaSection();
  };
}

async function _injectResetSenhaSection() {
  const pane = document.getElementById('tab-users');
  if (!pane || !currentUser || currentUser.role !== 'admin') return;

  const users = await dbAll('users');
  const html = _renderResetSenhaUsers(users);

  // Criar ou actualizar a secção
  let sec = pane.querySelector('#reset-senha-section');
  if (!sec) {
    sec = document.createElement('div');
    sec.id = 'reset-senha-section';
    pane.insertBefore(sec, pane.firstChild);
  }

  if (html) {
    sec.innerHTML = html;
    sec.style.display = '';
  } else {
    sec.innerHTML = '';
    sec.style.display = 'none';
    return;
  }

  // Handler: Aprovar reset
  sec.querySelectorAll('.btn-aprovar-reset').forEach(btn => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.uid;
      const nome = btn.dataset.nome || '';
      btn.disabled = true;
      btn.textContent = '⏳';
      try {
        const u = await dbGet('users', uid);
        if (!u) { (window.toast||function(){})('Utilizador não encontrado.', 'error'); return; }
        u.resetAprovado = true;
        u.resetSolicitado = false;
        u._updatedAt = Date.now();
        fbWrite('users', u.id, u); // BD primeiro
        await dbPut('users', u);
        (window.toast||function(){})(`✅ Reset aprovado para ${nome}. O utilizador pode redefinir a senha no próximo login.`, 'success');
        // Actualizar a secção sem recarregar tudo
        await _injectResetSenhaSection();
      } catch(e) {
        btn.disabled = false;
        btn.textContent = '✅ Aprovar';
        (window.toast||function(){})('Erro ao aprovar reset.', 'error');
      }
    });
  });

  // Handler: Recusar reset
  sec.querySelectorAll('.btn-rejeitar-reset').forEach(btn => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.uid;
      const nome = btn.dataset.nome || '';
      btn.disabled = true;
      try {
        const u = await dbGet('users', uid);
        if (!u) return;
        u.resetSolicitado = false;
        u.resetAprovado = false;
        u._updatedAt = Date.now();
        fbWrite('users', u.id, u); // BD primeiro
        await dbPut('users', u);
        (window.toast||function(){})(`Pedido de reset recusado para ${nome}.`, 'info');
        await _injectResetSenhaSection();
      } catch(e) {
        btn.disabled = false;
        (window.toast||function(){})('Erro ao recusar reset.', 'error');
      }
    });
  });

  // Handler: Cancelar aprovação já dada
  sec.querySelectorAll('.btn-cancelar-reset').forEach(btn => {
    btn.addEventListener('click', async () => {
      const uid = btn.dataset.uid;
      const nome = btn.dataset.nome || '';
      btn.disabled = true;
      try {
        const u = await dbGet('users', uid);
        if (!u) return;
        u.resetAprovado = false;
        u.resetSolicitado = false;
        u._updatedAt = Date.now();
        fbWrite('users', u.id, u); // BD primeiro
        await dbPut('users', u);
        (window.toast||function(){})(`Aprovação de reset cancelada para ${nome}.`, 'info');
        await _injectResetSenhaSection();
      } catch(e) {
        btn.disabled = false;
        (window.toast||function(){})('Erro ao cancelar aprovação.', 'error');
      }
    });
  });
}


})();
