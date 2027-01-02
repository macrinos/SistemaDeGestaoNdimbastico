(function() {
'use strict';

// Estado inicializado antes de qualquer arranque de sessão ou evento.
var _notificacoes = [];
var _notifLidas = new Set();
var _notifCheckTimer = null;
var _sgeAdminHistoryWindowPromise = null;
var _sgeAdminHistoryWindowUserId = null;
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
const DIRECTOR_ONLY_TABS = ['termos','boletim','dados','certificados','pautageral','estatistica'];
const ALL_BTNS = [
  {id:'btn-print-pt-vetado', label:'Exportar Modelo Excel Vetado (Pauta Trimestral)'},
  {id:'btn-gerar-pauta-xlsm-vetada', label:'Gerar Pauta XLSM Vetada (Pauta Geral)'},
  {id:'btn-imp-excel',      label:'Importar Alunos (Excel)'},
  {id:'btn-paste-lista',    label:'Colar Lista de Alunos'},
  {id:'btn-exp-excel',      label:'Exportar Excel (Lista Alunos)'},
  {id:'btn-exp-excel-ter',  label:'Exportar Termo'},
  {id:'btn-exp-excel-ter-all', label:'Exportar todos os termos'},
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
  {id:'btn-print-pt',       label:'Exportar Modelo Excel (Pauta Trimestral)'},
  {id:'btn-print-all-pt',   label:'Exportar Todas as Pautas Trimestrais'},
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
  {id:'btn-backup',         label:'Fazer Backup ZIP'},
  {id:'btn-sync-cloud',     label:'Sincronizar com Supabase'},
  {id:'btn-lancar-ne',      label:'Lançar Nota do Exame (NE) — 9ª/EJA2'},
  {id:'btn-print-cert',     label:'Imprimir Certificados'},
  {id:'btn-exp-excel-cert', label:'Exportar Excel (Certificados)'},
  {id:'btn-print-cart',     label:'Imprimir Cartões de Estudante'},
  {id:'btn-print-honra',    label:'Imprimir Quadro de Honra'},
  {id:'btn-exp-docx-honra', label:'Exportar Quadro de Honra (DOCX)'},
  {id:'btn-print-conselho', label:'Imprimir Conselho de Notas'},
  {id:'btn-exp-dados-excel',label:'Exportar Excel (Dados Alunos)'},
  {id:'btn-print-dados',    label:'Imprimir Dados Alunos'},
  {id:'btn-exp-excel-est',  label:'Exportar Excel (Estatística)'},
  {id:'btn-print-est',      label:'Imprimir Relatório Estatística'},
  // Acções adicionais existentes na interface que também devem ser configuráveis.
  {id:'btn-conf-todos',       label:'Confirmar Todos os Alunos'},
  {id:'btn-exp-conf-docx',    label:'Exportar Confirmações (DOCX)'},
  {id:'btn-relatorio-anomalias', label:'Relatório de Anomalias'},
  {id:'btn-imp-modelo',       label:'Importar Lista (Modelo)'},
  {id:'btn-migrar-xlsm',      label:'Migrar do SGE Excel (XLSM)'},
  {id:'btn-paste-lista-st',   label:'Colar Lista (Alunos sem Turma)'},
  {id:'btn-sel-alunos-st',    label:'Seleccionar Alunos sem Turma'},
  {id:'btn-add-turmas-st',    label:'Adicionar Alunos sem Turma às Turmas'},
  {id:'btn-dist-aleatoria-st',label:'Distribuir Alunos Aleatoriamente'},
  {id:'btn-add-sel-st',       label:'Adicionar Alunos Seleccionados'},
  {id:'btn-edit-rec-pg',      label:'Editar Pauta Geral'},
  {id:'btn-concluir-conselho',label:'Concluir Conselho de Notas'},
  {id:'btn-exportar-actas',   label:'Exportar Actas do Conselho'},
  {id:'btn-edit-ter',         label:'Editar Termo de Frequência'},
  {id:'btn-certificados-zip',label:'Exportar Certificados Seleccionados (ZIP)'},
  {id:'btn-calcular-medias-cert',label:'Calcular Médias dos Certificados'},
  {id:'btn-salvar-medias-cert',label:'Guardar Médias dos Certificados'},
  {id:'btn-export-hist',     label:'Exportar Histórico Escolar'},
  {id:'btn-limpar-hist',     label:'Limpar Histórico Escolar'},
  {id:'btn-hist-filtrar',    label:'Filtrar Histórico Escolar'},
  {id:'btn-novo-comunicado', label:'Criar Comunicado'},
  {id:'btn-nova-conversa',   label:'Iniciar Nova Conversa'},
  {id:'btn-editar-desistidos',label:'Bloquear Edição dos Desistidos'},
  {id:'btn-toggle-desistidos-pt',label:'Mostrar/Ocultar Notas dos Desistidos (Pauta Trimestral)'},
  {id:'btn-toggle-desistidos-pg',label:'Mostrar/Ocultar Notas dos Desistidos (Pauta Geral)'},
  {id:'btn-pn-import',         label:'Importar Notas Coladas'},
  {id:'btn-nc-publicar',       label:'Publicar Comunicado'},
  {id:'btn-iniciar-conversa',  label:'Iniciar Conversa'},
  {id:'btn-exp-ano-completo',  label:'Exportar Ano Completo (PDF)'},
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
  pautageral:'Pauta Geral',mapafinanceiro:'Mapa Financeiro',boletim:'Boletim do Aluno',termos:'Termos de Frequência',
  certificados:'Certificados', historicoescolar:'📚 Histórico Escolar',
  cartao:'Cartão do Aluno',professores:'Professores',estatistica:'Estatística',users:'Gestão de Utilizadores',definicoes:'Definições',controlo:'Controlo de Acessos',historico:'📋 Histórico de Alterações','log-consumption':'Controlo de Consumo de Logs',
};

let DB = null;
let _dbInitPromise = null;
let SB = null;
let _terAidAtivo = null; // Guarda o aid do aluno activo no Termo de Frequência
// No mobile/PWA standalone navigator.onLine pode ser falso mesmo com internet.
// Começar sempre com true e corrigir após verificação real em _onBDReady.
let isOnline = navigator.onLine !== false;
// Estado de conectividade partilhado entre app.js e sge-sync.js.
window.isOnline = isOnline;
window.__SGE_OFFLINE_MODE = !isOnline;
let syncPending = false;
let _lastNotasSyncAt = 0;
const NOTAS_SYNC_INTERVAL = 10000; // 10 s entre sincronizacoes manuais de notas (onSnapshot faz o tempo real)

function getLastSyncAt() { return parseInt(localStorage.getItem(window._sgeProjectStorageKey('sge_adm_lastSyncAt'))||'0'); }
function setLastSyncAt(ts) { localStorage.setItem(window._sgeProjectStorageKey('sge_adm_lastSyncAt'), String(ts)); }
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
let _sgeTeacherDashboardStatsDirty = true;
let _sgeTeacherDashboardStatsSourceRaw = null;
// Ponte segura para o módulo de autenticação Supabase, fora deste IIFE.
window._sgeSetAuthUser = function(user) { currentUser = user || null; isVip = !!(user && user.role === 'admin' && user.isVip === true); window.currentUser = currentUser; const resetBtn = document.getElementById('btn-resetar-sistema'); if (resetBtn) resetBtn.style.display = (user && user.role === 'admin' && isVip) ? '' : 'none'; };
// FIX3: Estado de bloqueio manual de notas dos desistidos (persistido na BD e sincronizado em tempo real)
window._mpDesistidosBloqueados = false;
// Bloqueio global da edição de notas nas Mini-Pautas, controlado pelo Admin VIP.
window._mpEdicaoGlobalBloqueada = false;
window._mpEdicaoGlobalVersao = 0;
// Disponibilizar os handlers da palavra-passe desde o arranque do módulo.
initChangePw();

// A identidade VIP é fixa e não depende da ordem de criação dos registos.
async function calcIsVip(user) {
  if (!user) return false;
  return String(user.email || '').trim().toLowerCase() === 'macrinondimba@gmail.com';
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
  if (!SB || _sbManualPaused || _isQuotaExcedida()) return;
  if (col === 'historico') return; // histórico: só sync manual
  // A escrita fica na fila até ao intervalo configurado ou sync manual.
  scheduleAutoSync();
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
  } else {
    // Bases antigas já podem ter o store sem o índice usado pela leitura recente.
    const h = e.target.transaction.objectStore('historico');
    if (!h.indexNames.contains('timestamp')) h.createIndex('timestamp','timestamp');
  }
  // Remover os stores locais legados da funcionalidade descontinuada.
  ['comunicados_store','conversas_store','chat_store','conv_msgs_store'].forEach(name => {
    if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
  });
  if (!db.objectStoreNames.contains('sync_deletions')) db.createObjectStore('sync_deletions', {keyPath:'id'});
  if (!db.objectStoreNames.contains('sync_queue')) db.createObjectStore('sync_queue', {keyPath:'id'});
  if (!db.objectStoreNames.contains('access_quarantine')) db.createObjectStore('access_quarantine', {keyPath:'id'});
}


function _openDB(version) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(window._sgeIndexedDbName(), version);
    r.onupgradeneeded = e => _applyUpgrades(e.target.result, e);
    r.onsuccess = e => res(e.target.result);
    r.onerror = () => rej(r.error);
  });
}

const _SGE_REQUIRED_STORES = [
  'alunos','notas','cfg','users','historico',
  'sync_deletions','sync_queue','access_quarantine'
];

function _dbHasRequiredStores(db) {
  if (!db || !_SGE_REQUIRED_STORES.every(name => db.objectStoreNames.contains(name))) return false;
  try {
    return db.transaction('historico', 'readonly').objectStore('historico').indexNames.contains('timestamp');
  } catch (_) {
    return false;
  }
}

function _openDB(version) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(window._sgeIndexedDbName(), version);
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
      const probe = indexedDB.open(window._sgeIndexedDbName());
      probe.onupgradeneeded = event => _applyUpgrades(event.target.result, event);
      probe.onsuccess = event => {
        const db = event.target.result;
        const legacyCommunicationStores = ['comunicados_store','conversas_store','chat_store','conv_msgs_store'];
        const result = {
          version: db.version,
          missing: _SGE_REQUIRED_STORES.filter(name => !db.objectStoreNames.contains(name)),
          hasTimestampIndex: db.objectStoreNames.contains('historico')
            && db.transaction('historico', 'readonly').objectStore('historico').indexNames.contains('timestamp'),
          hasLegacyCommunicationStores: legacyCommunicationStores.some(name => db.objectStoreNames.contains(name))
        };
        db.close();
        resolve(result);
      };
      probe.onerror = () => reject(probe.error || new Error('Não foi possível verificar a base de dados local.'));
      probe.onblocked = () => reject(new Error('A base de dados está bloqueada por outro separador.'));
    });

    // Forçar upgrade se faltar algum store/índice ou se ainda existirem stores legados.
    const needsUpgrade = info.missing.length > 0 || !info.hasTimestampIndex || info.hasLegacyCommunicationStores;
    const targetVersion = Math.max(12, info.version + (needsUpgrade ? 1 : 0));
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
  // Cada operação espera pela ligação, pelo esquema completo e pelo commit
  // efectivo da transacção IndexedDB antes de confirmar sucesso ao chamador.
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
      let result;
      request.onsuccess = () => {
        result = request.result ?? (mode === 'readonly' ? [] : undefined);
      };
      request.onerror = () => reject(request.error || transaction.error || new Error('Falha numa operação IndexedDB.'));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || request.error || new Error('Falha na transacção IndexedDB.'));
      transaction.onabort = () => reject(transaction.error || request.error || new Error('Transacção IndexedDB cancelada.'));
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
const dbPutInternal = async (store, obj, remote = false, options = {}) => {
  const syncApi = window.SGESync;
  // O Mapa Financeiro é informação operacional local: nunca entra na fila
  // universal nem recebe marcadores de sincronização.
  const localOnlyFinancialMap = store === 'cfg' &&
    /^mapa_financeiro_/.test(String(obj && (obj.k || obj.id) || ''));
  // A supressão legada continua válida para outras stores, mas nunca pode
  // classificar uma gravação local de nota como remota.
  const remoto = !!remote || (!!window.__SGE_SUPPRESS_AUTO_SYNC && store !== 'notas');
  let anterior = null;
  if (!remoto && store === 'notas' && obj && obj.id) {
    await ensureDB();
    if (!DB.objectStoreNames.contains('notas')) throw new Error('Store notas não existe na IndexedDB.');
    anterior = await new Promise((resolve, reject) => {
      try {
        const request = DB.transaction('notas', 'readonly').objectStore('notas').get(obj.id);
        request.onsuccess = () => resolve(request.result !== undefined ? request.result : null);
        request.onerror = () => reject(request.error || new Error('Não foi possível ler a nota anterior da IndexedDB.'));
      } catch (error) { reject(error); }
    });
  }
  const preparado = (!remoto && !localOnlyFinancialMap && syncApi && typeof syncApi.prepararGravacaoLocal === 'function')
    ? syncApi.prepararGravacaoLocal(store, obj, anterior) : obj;
  const result = await tx(store, 'readwrite', objectStore => objectStore.put(preparado));
  if (!remoto && !localOnlyFinancialMap && preparado !== obj && syncApi && typeof syncApi.registarAlteracao === 'function') {
    await Promise.resolve(syncApi.registarAlteracao(store, preparado)).catch(error => {
      console.warn('[SGE] Não foi possível persistir a fila de sincronização:', error);
    });
  }
  if (store === 'alunos' || store === 'notas') {
    if (typeof window._sgeActualizarCacheRegisto === 'function') window._sgeActualizarCacheRegisto(store, preparado);
    else if (typeof window._invalidarCache === 'function') window._invalidarCache(store);
  }
  if (typeof window._sgeInvalidarPautasPorRegisto === 'function') {
    window._sgeInvalidarPautasPorRegisto(store, preparado);
  }
  if(store==='alunos'||store==='notas') {
    if (!options || options.skipStatisticsCacheInvalidation !== true) _sgeInvalidateStatisticsCache();
  }
  return result;
};
const dbPutRemote = (store, obj, options) => dbPutInternal(store, obj, true, options);
// As estatísticas por turma são uma cache derivada: qualquer alteração local ou
// remota em alunos/notas invalida os snapshots para que a próxima consulta recalcule.
async function _sgeInvalidateStatisticsCache(){
  try{
    await ensureDB();
    if(!DB||!DB.objectStoreNames.contains('cfg'))return;
    await new Promise((resolve,reject)=>{
      const transaction=DB.transaction('cfg','readwrite');
      const store=transaction.objectStore('cfg');
      const request=store.openCursor();
      request.onsuccess=()=>{
        const cursor=request.result;
        if(!cursor)return;
        if(String(cursor.key||'').startsWith('sge_stats_turma_v2|')||String(cursor.key||'').startsWith('sge_honra_v1|'))cursor.delete();
        cursor.continue();
      };
      request.onerror=()=>reject(request.error||new Error('Falha ao percorrer a cache estatística.'));
      transaction.oncomplete=resolve;
      transaction.onerror=()=>reject(transaction.error||new Error('Falha ao invalidar a cache estatística.'));
      transaction.onabort=()=>reject(transaction.error||new Error('Invalidação da cache estatística cancelada.'));
    });
    window.dispatchEvent(new CustomEvent('sge-statistics-cache-invalidated'));
  }catch(error){console.warn('[SGE Estatística] Não foi possível invalidar a cache IndexedDB:',error);}
}
window._sgeInvalidateStatisticsCache=_sgeInvalidateStatisticsCache;
// Compare-and-set atómica para confirmações de sincronização: só substitui
// a nota se nenhuma gravação local tiver mudado o identificador de mutação.
const dbPutIfMutationMatches = async (store, key, expectedMutationId, expectedUpdatedAt, obj) => {
  await ensureDB();
  if (!DB.objectStoreNames.contains(store)) throw new Error('Store ' + store + ' não existe na IndexedDB.');
  const matched = await new Promise((resolve, reject) => {
    let matched = false;
    let transaction;
    try {
      transaction = DB.transaction(store, 'readwrite');
      const objectStore = transaction.objectStore(store);
      const request = objectStore.get(key);
      request.onsuccess = () => {
        const current = request.result;
        if (!current || !expectedMutationId ||
            String(current._syncMutationId || '') !== String(expectedMutationId) ||
            current._updatedAt !== expectedUpdatedAt) return;
        matched = true;
        objectStore.put(obj);
      };
      request.onerror = () => {
        try { transaction.abort(); } catch (_) {}
        reject(request.error || new Error('Não foi possível validar a versão local da nota.'));
      };
      transaction.oncomplete = () => resolve(matched);
      transaction.onerror = () => reject(transaction.error || new Error('Falha ao confirmar a versão local da nota.'));
      transaction.onabort = () => reject(transaction.error || new Error('A confirmação local da nota foi cancelada.'));
    } catch (error) { reject(error); }
  });
  if (matched && (store === 'alunos' || store === 'notas') && typeof window._sgeActualizarCacheRegisto === 'function') {
    window._sgeActualizarCacheRegisto(store, obj);
  }
  return matched;
};
window.dbPutIfMutationMatches = dbPutIfMutationMatches;
const dbPut = (store, obj) => dbPutInternal(store, obj, false);
const dbDel = async (store, key, options = {}) => {
  const anterior = (store === 'alunos' || store === 'notas') ? await dbGet(store, key) : null;
  const result = await tx(store, 'readwrite', objectStore => objectStore.delete(key));
  if (store === 'alunos' || store === 'notas') {
    if (typeof window._sgeRemoverCacheRegisto === 'function') window._sgeRemoverCacheRegisto(store, anterior || { id: key });
    else if (typeof window._invalidarCache === 'function') window._invalidarCache(store);
  }
  if (typeof window._sgeInvalidarPautasPorRegisto === 'function') {
    window._sgeInvalidarPautasPorRegisto(store, anterior || { id: key });
  }
  if(store==='alunos'||store==='notas') {
    if (!options || options.skipStatisticsCacheInvalidation !== true) _sgeInvalidateStatisticsCache();
  }
  const syncApi = window.SGESync;
  if (!window.__SGE_SUPPRESS_REMOTE_APPLY && syncApi && typeof syncApi.registarEliminacao === 'function') {
    syncApi.registarEliminacao(store, key);
  }
  return result;
};
// Elimina apenas do IndexedDB/cache local. Não cria uma eliminação remota.
// Usar quando o servidor já confirmou a operação ou quando se restringe a cache
// local de uma sessão, sem alterar os dados partilhados no Supabase.
const dbDelLocalOnly = async (store, key) => {
  const anterior = window.__SGE_SUPPRESS_REMOTE_APPLY;
  window.__SGE_SUPPRESS_REMOTE_APPLY = true;
  try {
    return await dbDel(store, key);
  } finally {
    window.__SGE_SUPPRESS_REMOTE_APPLY = anterior || false;
  }
};
window.dbDelLocalOnly = dbDelLocalOnly;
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


// ═══════════════════════════════════════════════════════════════════════════
// OPT-1/2/3/4/5 — Cache em memória + helpers indexados (10 000 alunos)
// Autor: optimização de desempenho v10.1
// ═══════════════════════════════════════════════════════════════════════════

// ── Cache em memória persistente durante a sessão ─────────────────────────
const _memCache = {
  alunos: null,  _tsAlunos: 0, _anoAlunos: null,
  notas:  null,  _tsNotas:  0, _anoNotas: null
};
const _sgeDadosRevision = { alunos: 0, notas: 0 };
// A cache só é reconstruída quando uma escrita/remoção concreta a altera.

// Consulta explícita por ano lectivo. Não reutilizar os caches do ano activo
// quando o fluxo precisa de comparar o ano anterior com o ano corrente.
const _sgeAnoLectivoCache = new Map();
async function _sgeGetRegistosAnoLectivo(store, anoLectivo) {
  const ano = String(anoLectivo || '').trim();
  if (!ano) throw new Error('Ano lectivo obrigatório para consultar dados históricos.');
  const cacheKey = store + '|' + ano;
  const cached = _sgeAnoLectivoCache.get(cacheKey);
  if (cached) return cached.rows;

  const cliente = window._SB && (
    window._SB._clientWrite || window._SB._client ||
    (window._SB.db && (window._SB.db._supabaseClientWrite || window._SB.db._supabaseClient))
  );
  if (cliente && typeof cliente.from === 'function' && navigator.onLine !== false && isOnline && !window.__SGE_OFFLINE_MODE) {
    const rows = [];
    const ids = new Set();
    const pageSize = 1000;
    let from = 0;
    while (true) {
      let consulta = cliente.from(store).select('id,data')
        .filter('data->>anoLectivo', 'eq', ano)
        .order('id', { ascending: true })
        .range(from, from + pageSize - 1);
      const { data, error } = await consulta;
      if (error) throw new Error('Não foi possível consultar ' + store + ' de ' + ano + ': ' + (error.message || error));
      const pagina = Array.isArray(data) ? data : [];
      for (const row of pagina) {
        if (!row || !row.id || !row.data || String(row.data.anoLectivo || '') !== ano) continue;
        const id = String(row.id);
        if (ids.has(id)) continue;
        ids.add(id);
        rows.push({ id, ...row.data });
      }
      if (pagina.length < pageSize) break;
      from += pageSize;
    }
    _sgeAnoLectivoCache.set(cacheKey, { ts: Date.now(), rows });
    return rows;
  }

  // Offline: usar o índice local por ano; em bases antigas sem índice, filtrar
  // a store completa. Nunca misturar os resultados de anos diferentes.
  let locais;
  try { locais = await dbByIdx(store, 'ano', ano); }
  catch (_) { locais = await dbAll(store); }
  const rows = (Array.isArray(locais) ? locais : [])
    .filter(row => String(row && row.anoLectivo || '') === ano);
  _sgeAnoLectivoCache.set(cacheKey, { ts: Date.now(), rows });
  return rows;
}
async function getAlunosAnoLectivo(ano) {
  return _sgeGetRegistosAnoLectivo('alunos', ano);
}
async function getNotasAnoLectivo(ano) {
  const rows = await _sgeGetRegistosAnoLectivo('notas', ano);
  if (ano) await _sgeCarregarDecisoesConselho(ano);
  return rows;
}
window.getAlunosAnoLectivo = getAlunosAnoLectivo;
window.getNotasAnoLectivo = getNotasAnoLectivo;

// OPT-1+2: carregar alunos do ano activo via índice IDB (não dbAll)
async function getAllAlunosAno() {
  // A cache é específica do ano lectivo; mudar o ano exige hidratar a respectiva lista.
  const _anoActivo = String((typeof S === 'object' && S && S.ano)
    ? S.ano : (window.S && window.S.ano) ? window.S.ano : '');
  if (_memCache.alunos && _memCache._anoAlunos === _anoActivo) return _memCache.alunos;
  let res;
  try {
    if (_anoActivo) {
      res = await dbByIdx('alunos', 'ano', _anoActivo);
    } else {
      res = await dbAll('alunos');
    }
  } catch(e) {
    res = await dbAll('alunos');
    if (_anoActivo) res = res.filter(a => a.anoLectivo === _anoActivo);
  }
  _memCache.alunos = Array.isArray(res) ? res : [];
  _memCache._anoAlunos = _anoActivo;
  _memCache._tsAlunos = Date.now();
  return _memCache.alunos;
}

// OPT-1+2: carregar notas do ano activo via indice IDB
async function getAllNotasAno() {
  const _anoActivo = (typeof S === 'object' && S && S.ano) ? S.ano
    : (window.S && window.S.ano) ? window.S.ano : '';
  // As pautas consomem exclusivamente a cache local. A recepção remota
  // é responsabilidade do motor incremental, evitando descarregar milhares
  // de notas sempre que se abre uma mini-pauta ou pauta.
  if (_memCache.notas && _memCache._anoNotas === String(_anoActivo || '')) {
    if (_anoActivo) await _sgeCarregarDecisoesConselho(_anoActivo);
    return _memCache.notas;
  }

  // IndexedDB: usar o índice do ano lectivo e manter fallback para bases antigas.
  let locais = [];
  try {
    locais = _anoActivo
      ? await dbByIdx('notas', 'ano', _anoActivo)
      : await dbAll('notas');
  } catch (e) {
    locais = await dbAll('notas');
  }
  if (_anoActivo) {
    locais = locais.filter(n => String(n && n.anoLectivo || '') === String(_anoActivo));
  }
  _memCache.notas = Array.isArray(locais) ? locais : [];
  _memCache._anoNotas = String(_anoActivo || '');
  _memCache._tsNotas = Date.now();
  if (_anoActivo) await _sgeCarregarDecisoesConselho(_anoActivo);
  return _memCache.notas;
}

// Invalidar cache quando dados mudam
function _invalidarCache(store) {
  if (!store || store === 'alunos') { _memCache.alunos = null; _memCache._anoAlunos = null; _memCache._tsAlunos = 0; _sgeDadosRevision.alunos++; }
  if (!store || store === 'notas')  { _memCache.notas  = null; _memCache._anoNotas = null; _memCache._tsNotas  = 0; _sgeDadosRevision.notas++; }
  if (!store || store === 'alunos' || store === 'notas') _sgeAnoLectivoCache.clear();
}

function _sgeActualizarCacheRegisto(store, record) {
  if ((store !== 'alunos' && store !== 'notas') || !record || !record.id) return;
  const memKey = store === 'alunos' ? 'alunos' : 'notas';
  const yearProp = store === 'alunos' ? '_anoAlunos' : '_anoNotas';
  const ano = String(record.anoLectivo || '');
  _sgeDadosRevision[store]++;
  const actualizarArray = (rows, incluir) => {
    if (!Array.isArray(rows)) return;
    const idx = rows.findIndex(x => x && String(x.id) === String(record.id));
    if (incluir) {
      if (idx >= 0) rows[idx] = record;
      else rows.push(record);
    } else if (idx >= 0) {
      rows.splice(idx, 1);
    }
  };
  // Actualizar a cache pelo ano que ela própria representa, mesmo que
  // o utilizador já tenha mudado de ano e ainda não tenha aberto essa vista.
  if (Array.isArray(_memCache[memKey]) && _memCache[yearProp] !== null) {
    const cachedYear = String(_memCache[yearProp] || '');
    actualizarArray(_memCache[memKey], !cachedYear || ano === cachedYear);
  }
  // Um registo pode mudar de ano: removê-lo de qualquer cache antiga e
  // inseri-lo exclusivamente na cache correspondente ao novo ano.
  for (const [cacheKey, cache] of _sgeAnoLectivoCache) {
    if (!cacheKey.startsWith(store + '|') || !cache || !Array.isArray(cache.rows)) continue;
    const cacheYear = cacheKey.slice(store.length + 1);
    actualizarArray(cache.rows, cacheYear === ano);
  }
  if (!ano) _invalidarCache(store);
}
function _sgeRemoverCacheRegisto(store, record) {
  if ((store !== 'alunos' && store !== 'notas') || !record || !record.id) return;
  const memKey = store === 'alunos' ? 'alunos' : 'notas';
  _sgeDadosRevision[store]++;
  const remover = rows => {
    if (!Array.isArray(rows)) return;
    const idx = rows.findIndex(x => x && String(x.id) === String(record.id));
    if (idx >= 0) rows.splice(idx, 1);
  };
  if (Array.isArray(_memCache[memKey])) remover(_memCache[memKey]);
  for (const cache of _sgeAnoLectivoCache.values()) if (cache && Array.isArray(cache.rows)) remover(cache.rows);
  if (!record.anoLectivo) _invalidarCache(store);
}
window._sgeActualizarCacheRegisto = _sgeActualizarCacheRegisto;
window._sgeRemoverCacheRegisto = _sgeRemoverCacheRegisto;


// Propaga uma nota confirmada/local para todos os consumidores da aplicação.
// "realtime" é tratado pelo SGESync, que também recarrega a aba activa.
function _sgeNotificarNotaActualizada(nota, origem) {
  if (!nota || !nota.id) return;
  try {
    if (window.DataManager && typeof window.DataManager.onSupabaseChange === 'function') {
      window.DataManager.onSupabaseChange('notas', {
        type: 'modified',
        new: nota
      });
    }
    window.dispatchEvent(new CustomEvent('sge:notas-actualizadas', {
      detail: { id: String(nota.id), origem: origem || 'local' }
    }));
  } catch (error) {
    console.warn('[SGE] Não foi possível propagar a alteração da nota:', error);
  }
}
window._sgeNotificarNotaActualizada = _sgeNotificarNotaActualizada;

// OPT-2: wrappers dbPut/dbDel com invalidação automática
const _dbPutOrig = dbPut;
const _dbDelOrig = dbDel;
window.dbPutSafe = async function(st, o) {
  const r = await _dbPutOrig(st, o);
  _invalidarCache(st);
  return r;
};
// sobrepor dbPut globalmente para capturar todas as escritas
// (mantém alias _dbPutOrig para uso interno que NÃO deve invalidar, ex: sync em bulk)
const dbPutCached = async (st, o) => { const r = await _dbPutOrig(st, o); _invalidarCache(st); return r; };

// OPT-3: Paginação da lista de alunos
const _AL_PAGE_SIZE = 100;
let _alPage = 0;
let _alListaFiltrada = []; // cache da lista filtrada actual

function _renderPaginaAlunos() {
  const tbody = document.getElementById('al-tbody');
  const cnt   = document.getElementById('al-count');
  if (!tbody) return;
  const start = _alPage * _AL_PAGE_SIZE;
  const slice = _alListaFiltrada.slice(start, start + _AL_PAGE_SIZE);
  if (!slice.length && _alListaFiltrada.length === 0) {
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--tx3)">Nenhum aluno encontrado.</td></tr>';
    if (cnt) cnt.textContent = '0 alunos';
    _renderNavAlunos();
    return;
  }
  tbody.innerHTML = slice.map((a, i) => {
    const num = start + i + 1;
    const dn = idade(a.dnasc);
    const sit = a.situacao || 'Activo';
    const sitC = sit === 'Desistido' || sit === 'Desistida' ? 'color:#ef4444' : sit === 'Aprovado' || sit === 'Aprovada' ? 'color:#22c55e' : '';
    return '<tr style="border-bottom:1px solid var(--br)">'
      + '<td style="padding:6px 8px;text-align:center">'+num+'</td>'
      + '<td style="padding:6px 8px">'+escHTML(a.processo||'')+'</td>'
      + '<td style="padding:6px 8px;font-weight:600">'+escHTML(a.nome||'')+'</td>'
      + '<td style="padding:6px 8px">'+escHTML(a.sexo||'')+'</td>'
      + '<td style="padding:6px 8px">'+dn+'</td>'
      + '<td style="padding:6px 8px">'+escHTML(cls(a.classe)||a.classe||'')+'</td>'
      + '<td style="padding:6px 8px">'+escHTML(a.turma||'')+'</td>'
      + '<td style="padding:6px 8px">'+escHTML(a.periodo||'')+'</td>'
      + '<td style="padding:6px 8px;'+sitC+'">'+escHTML(sit)+'</td>'
      + '<td style="padding:6px 8px">'
        + '<button class="btn btn-s btn-xs al-ver-btn" data-id="'+a.id+'" style="margin-right:3px">👁️</button>'
        + ((window.currentUser && [window.currentUser.role,window.currentUser.profileRole].some(role=>['admin','chefe_secretaria','secretario_administrativo','secretario_pedagogico'].includes(String(role||'').toLowerCase()))) ? '<button class="btn btn-s btn-xs al-history-btn" data-id="'+a.id+'" title="Consultar Histórico Escolar" style="margin-right:3px">📚</button>' : '')
        + ((window.currentUser && window.currentUser.role === 'admin') ? '<button class="btn btn-d btn-xs al-del-btn" data-id="'+a.id+'" data-nome="'+escAttr(a.nome||'')+'">🗑️</button>' : '')
      + '</td>'
      + '</tr>';
  }).join('');
  if (cnt) cnt.textContent = 'Mostrando '+(start+1)+'–'+Math.min(start+_AL_PAGE_SIZE, _alListaFiltrada.length)+' de '+_alListaFiltrada.length+' alunos';
  _renderNavAlunos();
  // Re-ligar eventos dos botões de acção
  tbody.querySelectorAll('.al-ver-btn').forEach(b => b.addEventListener('click', () => verAluno && verAluno(b.dataset.id)));
  tbody.querySelectorAll('.al-history-btn').forEach(b => b.addEventListener('click', async () => {
    if (typeof verAluno === 'function') await verAluno(b.dataset.id);
    const panel = document.getElementById('academic-history-student-panel');
    if (panel && window.AcademicHistory) {
      panel.style.display = 'block';
      await window.AcademicHistory.renderStudentHistory(b.dataset.id, panel);
    }
  }));
  tbody.querySelectorAll('.al-del-btn').forEach(b => b.addEventListener('click', () => apagarAluno && apagarAluno(b.dataset.id, b.dataset.nome)));
}

function _renderNavAlunos() {
  // Criar/actualizar barra de navegação de páginas
  let nav = document.getElementById('al-pag-nav');
  const wrap = document.getElementById('al-sub-comturma');
  if (!wrap) return;
  if (!nav) {
    nav = document.createElement('div');
    nav.id = 'al-pag-nav';
    nav.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 0;flex-wrap:wrap';
    // inserir antes do al-count (que já está num .flex.aic.jb.mt)
    const cntWrap = wrap.querySelector('.flex.aic.jb.mt');
    if (cntWrap) cntWrap.insertAdjacentElement('afterbegin', nav);
    else wrap.appendChild(nav);
  }
  const total = _alListaFiltrada.length;
  const totalPages = Math.ceil(total / _AL_PAGE_SIZE);
  if (totalPages <= 1) { nav.style.display = 'none'; return; }
  nav.style.display = 'flex';
  const prevDis = _alPage === 0 ? 'disabled style="opacity:.4"' : '';
  const nextDis = _alPage >= totalPages-1 ? 'disabled style="opacity:.4"' : '';
  nav.innerHTML = '<button class="btn btn-s btn-xs" id="al-prev-btn" '+prevDis+'>◀ Anterior</button>'
    + '<span style="font-size:12px;color:var(--tx2)">Página '+(_alPage+1)+' / '+totalPages+'</span>'
    + '<button class="btn btn-s btn-xs" id="al-next-btn" '+nextDis+'>Próxima ▶</button>';
  document.getElementById('al-prev-btn').addEventListener('click', () => { if (_alPage > 0) { _alPage--; _renderPaginaAlunos(); } });
  document.getElementById('al-next-btn').addEventListener('click', () => { if (_alPage < totalPages-1) { _alPage++; _renderPaginaAlunos(); } });
}

// Helper HTML-safe (se não existir)
function escHTML(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

// OPT-4: gerarProc optimizado — lê contador de cfg, sem dbAll
async function gerarProcOpt() {
  try {
    const cfg = await dbGet('cfg', 'main');
    const ultimo = (cfg && cfg._ultimoProc && !isNaN(parseInt(cfg._ultimoProc)))
      ? parseInt(cfg._ultimoProc)
      : null;
    if (ultimo !== null) {
      const novo = ultimo + 1;
      if (cfg) { cfg._ultimoProc = novo; fbWrite('cfg', 'main', cfg); _dbPutOrig('cfg', cfg); }
      return String(novo);
    }
  } catch(e) {}
  // Fallback: calcular a partir da lista (só na 1ª vez ou se contador não existir)
  const todos = await getAllAlunosAno(); // OPT-1
  const max = todos.reduce((m, a) => { const n = parseInt(a.processo); return isNaN(n) ? m : Math.max(m, n); }, 1000);
  const novo = max + 1;
  // Guardar contador para próximas chamadas
  try {
    const cfg2 = await dbGet('cfg', 'main');
    if (cfg2 && typeof cfg2 === 'object') { cfg2._ultimoProc = novo; fbWrite('cfg', 'main', cfg2); _dbPutOrig('cfg', cfg2); }
  } catch(e) {}
  return String(novo);
}

// ── Carregar lista de professores na aba Definições ──
window.addEventListener('focus',()=>{
  _sgeHandleLocalTeacherRosterChange();
});
function _sgeMergeAuthoritativeTeacherRemovals(localRoster,remoteRoster){
  const local=localRoster&&typeof localRoster==='object'?JSON.parse(JSON.stringify(localRoster)):null;
  if(!local||!Array.isArray(local.profs))return remoteRoster;
  const removedTeacherIds=new Set(
    (Array.isArray(remoteRoster.removedTeacherIds)?remoteRoster.removedTeacherIds:[])
      .filter(id=>id!==null&&id!==undefined&&String(id).trim()!=='').map(String)
  );
  const removedAccountIds=new Set(
    (Array.isArray(remoteRoster.removedTeacherAccountIds)?remoteRoster.removedTeacherAccountIds:[])
      .filter(id=>id!==null&&id!==undefined&&String(id).trim()!=='').map(String)
  );
  local.removedTeacherIds=[...removedTeacherIds];
  local.removedTeacherAccountIds=[...removedAccountIds];
  local.profs=local.profs.filter(p=>p&&!removedTeacherIds.has(String(p.id))&&!removedAccountIds.has(String(p.authUserId||'')));
  if(Array.isArray(local.forcaTrabalho))local.forcaTrabalho=local.forcaTrabalho.filter(r=>!removedTeacherIds.has(String(r&&r.operacionalProfessorId||'')));
  if(local.dtm&&typeof local.dtm==='object'&&!Array.isArray(local.dtm)){
    for(const key of Object.keys(local.dtm))if(removedTeacherIds.has(String(local.dtm[key])))local.dtm[key]=null;
  }
  if(Array.isArray(local.planificacaoDocente)){
    local.planificacaoDocente=local.planificacaoDocente.map(row=>{
      if(!row||!removedTeacherIds.has(String(row.professorId)))return row;
      return {...row,professorId:null,professorNome:'Sem professor',nomeExcel:'Sem professor'};
    });
  }
  const orphanSchedules=(Array.isArray(remoteRoster.hs)?remoteRoster.hs:[]).filter(h=>h&&removedTeacherIds.has(String(h.removedTeacherId||'')));
  if(orphanSchedules.length){
    if(!Array.isArray(local.hs))local.hs=[];
    const key=h=>JSON.stringify([h&&h.removedTeacherId||'',h&&h.disc||'',h&&h.ds||[],h&&h.hor||[],h&&h.hrs||[]]);
    const seen=new Set(local.hs.map(key));
    orphanSchedules.forEach(h=>{const k=key(h);if(!seen.has(k)){seen.add(k);local.hs.push(h);}});
  }
  return local;
}
async function _sgeGetTeacherRoster(force) {
  if (!force && _sgeTeacherRosterCache && Date.now()-_sgeTeacherRosterCacheAt < 30000) return _sgeTeacherRosterCache;
  // A leitura forçada ignora ambas as caches para obter a versão central actual.
  let localRoster=null;
  if(!force){
    try {
      const local=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2'))||'null');
      if(local&&Array.isArray(local.profs)&&local.dtm&&typeof local.dtm==='object'&&!Array.isArray(local.dtm))localRoster=local;
    } catch(_) {}
    if(localRoster){
      const rosterRaw=JSON.stringify(localRoster);
      if(rosterRaw!==_sgeTeacherDashboardStatsSourceRaw)_sgeTeacherDashboardStatsDirty=true;
      _sgeTeacherRosterCache=localRoster;_sgeTeacherRosterCacheAt=Date.now();return localRoster;
    }
  }
  if(!force)return null;
  const client = window._SB && window._SB._client;
  if (!client || !client.functions) return null;
  const {data,error} = await client.functions.invoke('manage-users',{body:{action:'get_teacher_roster'}});
  if (error) throw new Error(error.message || 'Não foi possível obter a lista central de professores.');
  if (data && data.error) throw new Error(data.error);
  const remoteRoster = data && data.roster && Array.isArray(data.roster.profs) ? data.roster : null;
  window._sgeTeacherRosterUpdatedAt = data && data.updated_at ? data.updated_at : null;
  let roster=remoteRoster;
  if (remoteRoster) {
    let pending=false,localDirty=false,localRoster=null;
    try {
      pending=localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2_pending'))==='1';
      localDirty=localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2_local_dirty'))==='1';
      localRoster=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2'))||'null');
    } catch(_) {}
    if(pending||localDirty)roster=_sgeMergeAuthoritativeTeacherRemovals(localRoster,remoteRoster);
    const rosterRaw = JSON.stringify(roster);
    if (rosterRaw !== _sgeTeacherDashboardStatsSourceRaw) _sgeTeacherDashboardStatsDirty = true;
    _sgeTeacherRosterCache=roster; _sgeTeacherRosterCacheAt=Date.now();
    // Preserva alterações locais pendentes e aplica apenas remoções confirmadas pelo servidor.
    try { localStorage.setItem(window._sgeProjectStorageKey('rh_prof_v2'), JSON.stringify(roster)); }
    catch(error) { console.warn('[SGE] Não foi possível guardar o roster local:', error); }
  }
  return roster;
}
window.sgeCacheTeacherRosterOffline = function() { return _sgeGetTeacherRoster(true); };
function _sgeActiveTeacherRoster(roster){
 const removedTeacherIds=new Set((Array.isArray(roster&&roster.removedTeacherIds)?roster.removedTeacherIds:[]).map(String));
 const removedAccountIds=new Set((Array.isArray(roster&&roster.removedTeacherAccountIds)?roster.removedTeacherAccountIds:[]).map(String));
 return (Array.isArray(roster&&roster.profs)?roster.profs:[]).filter(p=>
  p&&(!p.func||/professor/i.test(p.func))&&
  !removedTeacherIds.has(String(p.id))&&
  !removedAccountIds.has(String(p.authUserId||""))
 );
}
function _sgeNormTeacherName(v) {
  return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
function _sgeTeacherAssignments(p) {
  const out=[],seen=new Set(),add=(classe,turma,disc)=>{
    classe=String(classe||'').trim();turma=String(turma||'').trim();disc=String(disc||'').trim();
    if(!classe||!turma)return;
    const ck=classe.toLowerCase().includes('1º ano')?'EJA1':classe.toLowerCase().includes('2º ano')?'EJA2':(classe.match(/7|8|9/)||[])[0]||classe;
    const key=[ck,turma,disc].join('|').toLowerCase();if(seen.has(key))return;seen.add(key);
    out.push({classe:ck,classeLabel:CLASSES_MAP[ck]||classe,turma,disciplina:disc});
  };
  (p.hor||[]).forEach(row=>(row||[]).forEach(cell=>{
    if(!cell||typeof cell!=='string')return;
    const parts=cell.split('\n'),m=(parts[0]||'').match(/^(.+?)\s*-\s*([A-Za-z])\s*$/);
    if(m)add(m[1],m[2],parts.slice(1).join(' ').trim());
  }));
  if(!out.length&&p.man){
    const cl=String(p.man.classe||'').trim();
    const cls=cl.includes('1º')?'EJA1':cl.includes('2º')?'EJA2':(cl.match(/7|8|9/)||[])[0]||cl;
    const rawTurmas=String(p.man.turma||'');
    const grupos=[...rawTurmas.matchAll(/\(([A-R,\s]+)\)/g)].map(m=>m[1]);
    const fonte=grupos.length?grupos.join(','):rawTurmas;
    const tr=[...new Set(fonte.match(/[A-R]/g)||[])];
    tr.forEach(t=>(p.ds||[]).forEach(d=>add(cls,t,d)));
  }
  return out;
}
function _sgeTeacherHasClassOrSchedule(p, assignments) {
  const assigned=Array.isArray(assignments)?assignments:_sgeTeacherAssignments(p);
  const hasTurma=assigned.some(x=>String(x&&x.turma||'').trim())||
    (Array.isArray(p&&p.turmas)&&p.turmas.some(x=>String(x||'').trim()))||
    (typeof (p&&p.turmas)==='string'&&p.turmas.trim()!=='')||
    !!(p&&p.man&&/(?:^|[(),\s])([A-R])(?:$|[(),\s])/i.test(String(p.man.turma||'')));
  const hasSchedule=Array.isArray(p&&p.hor)&&p.hor.some(row=>Array.isArray(row)&&row.some(cell=>{
    if(typeof cell!=='string')return false;
    return cell.split(/\r?\n/).some(line=>{
      const value=line.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      return !!value&&!/^sem horario\b/.test(value)&&!/^sem professor\b/.test(value)&&!['-','—','–','null','undefined'].includes(value);
    });
  }));
  return hasTurma||hasSchedule;
}
function _sgeTeacherFilterAndSort(list,prefix) {
  const get=id=>document.getElementById(prefix+'-'+id);
  const q=(get('filter')?.value||'').trim().toLowerCase();
  const cls=get('class')?.value||'',tur=get('classroom')?.value||'',sex=get('gender')?.value||'';
  const sort=get('sort')?.value||'alpha';
  let a=list.filter(p=>{
    const as=p._assignments||[];
    return (!q||[p.nome,...(p.disciplinas||p.ds||[]),...as.map(x=>x.classeLabel+' '+x.turma)].join(' ').toLowerCase().includes(q))
      &&(!cls||as.some(x=>x.classe===cls)||(p.classes||[]).includes(cls))
      &&(!tur||as.some(x=>x.turma===tur)||(p.turmas||[]).includes(tur))
      &&(!sex||String(p.sexo||'').toUpperCase()===sex);
  });
  const cmp=(x,y)=>String(x||'').localeCompare(String(y||''),'pt',{numeric:true,sensitivity:'base'});
  a.sort((x,y)=>{
    if(sort==='class')return cmp((x._assignments||[]).map(z=>z.classeLabel).sort(cmp)[0]||(x.classes||[]).map(z=>CLASSES_MAP[z]||z).sort(cmp)[0]||'',(y._assignments||[]).map(z=>z.classeLabel).sort(cmp)[0]||(y.classes||[]).map(z=>CLASSES_MAP[z]||z).sort(cmp)[0]||'')||cmp(x.nome,y.nome);
    if(sort==='turma')return cmp((x._assignments||[]).map(z=>z.turma).sort(cmp)[0]||(x.turmas||[]).sort(cmp)[0]||'',(y._assignments||[]).map(z=>z.turma).sort(cmp)[0]||(y.turmas||[]).sort(cmp)[0]||'')||cmp(x.nome,y.nome);
    if(sort==='gender')return cmp(x.sexo||'',y.sexo||'')||cmp(x.nome,y.nome);
    return cmp(x.nome,y.nome);
  });
  return a;
}
function _sgeTeacherGradeValue(value) {
  if (value === null || value === undefined || typeof value === 'object') return false;
  const s = String(value).trim();
  return !!s && !['-','—','–','null','undefined','n/a'].includes(s.toLowerCase());
}
function _sgeTeacherQuarter(note, quarter) {
  const aliases = {
    1:['MT1','MT_1','MT-1','T1','TRI1','TRIMESTRE1','1TRIM','1TRIMESTRE','MEDIA1','NOTA1'],
    2:['MT2','MT_2','MT-2','T2','TRI2','TRIMESTRE2','2TRIM','2TRIMESTRE','MEDIA2','NOTA2'],
    3:['MT3','MT_3','MT-3','T3','TRI3','TRIMESTRE3','3TRIM','3TRIMESTRE','MEDIA3','NOTA3']
  };
  const wanted = new Set(aliases[quarter]);
  const norm = key => String(key||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const visit = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 4) return false;
    for (const [key,value] of Object.entries(obj)) {
      if (wanted.has(norm(key)) && _sgeTeacherGradeValue(value)) return true;
      if (value && typeof value === 'object' && visit(value,depth+1)) return true;
    }
    return false;
  };
  return visit(note,0);
}
function _sgeTeacherRecordIds(record) {
  return [record.id,record.aid,record.alunoId,record.idAluno,record.masterId,record.studentId]
    .filter(v=>v!==null&&v!==undefined&&String(v).trim()!=='')
    .map(v=>String(v).trim());
}
function _sgeTeacherNoteStudentIds(note) {
  return [note.alunoId,note.aid,note.idAluno,note.masterId,note.studentId]
    .filter(v=>v!==null&&v!==undefined&&String(v).trim()!=='')
    .map(v=>String(v).trim());
}
async function _sgeTeacherLocalData() {
  const year = String(S.ano || '');
  const students = await getAllAlunosAno();
  let notes = [];
  try {
    notes = year ? await dbByIdx('notas', 'ano', year) : await dbAll('notas');
  } catch (_) {
    notes = await dbAll('notas');
  }
  notes = (Array.isArray(notes) ? notes : [])
    .filter(n => !year || !n.anoLectivo || String(n.anoLectivo) === year);
  return { students, notes };
}

function _sgeTeacherLaunchStatus(p, dadosLocais) {
  const assignments = _sgeTeacherAssignments(p);
  if (!assignments.length) return Promise.resolve([]);

  return Promise.resolve(dadosLocais || _sgeTeacherLocalData()).then(({students, notes}) => {
    const year = String(S.ano || '');
    const normDisc = value => {
      const raw = String(value || '');
      const canonical = typeof _sgeCanonicalDisc === 'function' ? _sgeCanonicalDisc(raw) : raw;
      const normalized = typeof _normDisc === 'function' ? _normDisc(canonical) : canonical;
      return String(normalized || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    };

    return assignments.map(as => {
      const turmaStudents = (students || []).filter(a => {
        const c = String(a.classe || a.classeId || '');
        const ck = c.toLowerCase().includes('eja')
          ? (c.toLowerCase().includes('2') ? 'EJA2' : 'EJA1')
          : (c.match(/7|8|9/) || [])[0] || c;
        return ck === as.classe &&
          String(a.turma || '').trim().toUpperCase() === String(as.turma || '').trim().toUpperCase() &&
          (!a.anoLectivo || String(a.anoLectivo) === year);
      });

      const studentIds = new Set(turmaStudents.flatMap(_sgeTeacherRecordIds));
      const matching = (notes || []).filter(n => {
        const noteIds = _sgeTeacherNoteStudentIds(n);
        return noteIds.some(id => studentIds.has(id)) &&
          normDisc(n.disciplina || n.disc || n.disciplinaNome) === normDisc(as.disciplina) &&
          (!n.anoLectivo || String(n.anoLectivo) === year);
      });

      const quarterCounts = {1: new Set(), 2: new Set(), 3: new Set()};
      matching.forEach(n => {
        const ids = _sgeTeacherRecordIds(n).filter(id => studentIds.has(id));
        [1, 2, 3].forEach(q => {
          if (_sgeTeacherQuarter(n, q)) ids.forEach(id => quarterCounts[q].add(id));
        });
      });

      const quarters = [1, 2, 3].filter(q => quarterCounts[q].size > 0);
      const marked = new Set(quarters.flatMap(q => Array.from(quarterCounts[q])));

      return {
        ...as,
        total: turmaStudents.length,
        comNotas: marked.size,
        concluida: turmaStudents.length > 0 && marked.size === turmaStudents.length,
        trimestres: quarters,
        contagemTrimestres: {
          1: quarterCounts[1].size,
          2: quarterCounts[2].size,
          3: quarterCounts[3].size
        },
        lancamentoIdentificado: quarters.length > 0
      };
    });
  });
}
function _sgeOpenTeacherDetail(p) {
  const as=_sgeTeacherAssignments(p);
  const rows=as.map(x=>'<tr><td>'+escHTML(x.classeLabel)+'</td><td>'+escHTML(x.turma)+'</td><td>'+escHTML(x.disciplina||'—')+'</td></tr>').join('');
  const _turmasUnicas=[...new Set(as.map(x=>x.classeLabel+' · '+x.turma))];
  const _inicio=p.inicio?new Date(p.inicio+'T00:00:00'):null;
  let _tempoServico='—';
  if(_inicio&&!isNaN(_inicio.getTime())){const _hoje=new Date();let _anos=_hoje.getFullYear()-_inicio.getFullYear(),_meses=_hoje.getMonth()-_inicio.getMonth();if(_hoje.getDate()<_inicio.getDate())_meses--;if(_meses<0){_anos--;_meses+=12;}_tempoServico=Math.max(0,_anos)+' ano(s) e '+Math.max(0,_meses)+' mês(es)';}
  const fields=[
    ['N.º de agente',p.ag],['N.º Segurança Social',p.ss],['Sexo',p.sexo],['Categoria / Grau',p.cat],
    ['Habilitações',p.hab],['Instituição de formação',p.inst],['Especialidade',p.esp],
    ['Formação média',Array.isArray(p.fm)?p.fm.filter(Boolean).join(' · '):''],
    ['Formação superior',Array.isArray(p.fs)?p.fs.filter(Boolean).join(' · '):''],
    ['Formação adicional',Array.isArray(p.ms)?p.ms.filter(Boolean).join(' · '):''],
    ['Especialidade média',p.espMed],['Especialidade superior',p.espFac],['Formação específica',Array.isArray(p.fmed)?p.fmed.filter(Boolean).join(' · '):p.fmed],
    ['Contacto',p.cont1],['Contacto alternativo',p.cont2],['Início de funções',p.inicio],['Tempo de serviço',_tempoServico],
    ['Turno',p.turno],['Função / Cargo',p.func||p.coord],['Tempos lectivos',p.chc||p.man?.tl],['Tempos de cargo',p.cargo],
    ['Carga horária total',(+p.chc||0)+(+p.cargo||0)],['Número de turmas',_turmasUnicas.length],
    ['Classe indicada na ficha',p.man?.classe],['Turmas indicadas na ficha',p.man?.turma],['Tempos na ficha',p.man?.tl],
    ['Disciplina(s)',(p.ds||[]).join(', ')],['Disciplina adicional',p.adic],['Observações',p.obs],['Número de ordem',p.n]
  ].filter(x=>x[1]!==undefined&&x[1]!==null&&String(x[1]).trim()!=='');
  const mo=document.createElement('div');mo.className='mo';mo.style.display='flex';mo.id='mo-teacher-detail';
  mo.innerHTML='<div class="mo-box" style="max-width:850px;max-height:90vh;overflow:auto"><div class="mo-hd"><div class="mo-title">👨‍🏫 '+escHTML(p.nome||'Professor')+'</div><button class="mo-close" data-close-teacher>✕</button></div><div style="padding:12px 0"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">'+fields.map(x=>'<div style="padding:8px;background:var(--bg2);border-radius:6px"><small style="color:var(--tx3)">'+escHTML(x[0])+'</small><div>'+escHTML(x[1])+'</div></div>').join('')+'</div><h3 style="margin:16px 0 8px">Classes, turmas e disciplinas</h3><table class="tbl"><thead><tr><th>Classe</th><th>Turma</th><th>Disciplina</th></tr></thead><tbody>'+rows+'</tbody></table><h3 style="margin:16px 0 8px">Estado das mini-pautas</h3><div style="font-size:10px;color:var(--tx3);margin-bottom:7px">Uma turma é considerada completa quando todos os seus alunos têm pelo menos uma classificação registada (MT1, MT2, MT3, NE ou REC) no ano lectivo actual.</div><div id="teacher-launch-status" style="font-size:12px;color:var(--tx2)">A verificar os lançamentos de notas…</div></div><div class="mo-ft"><button class="btn btn-p" data-close-teacher>Fechar</button></div></div>';
  document.body.appendChild(mo);
  mo.querySelectorAll('[data-close-teacher]').forEach(b=>b.addEventListener('click',()=>mo.remove()));
  _sgeTeacherLaunchStatus(p).then(status=>{
    const box=mo.querySelector('#teacher-launch-status');if(!box)return;
    box.innerHTML=status.length?'<table class="tbl"><thead><tr><th>Classe / Turma</th><th>Disciplina</th><th>Estado</th><th>Trimestres com notas</th><th>Alunos com notas</th></tr></thead><tbody>'+status.map(x=>'<tr><td>'+escHTML(x.classeLabel+' · '+x.turma)+'</td><td>'+escHTML(x.disciplina)+'</td><td>'+(x.lancamentoIdentificado?'<span style="color:#16a34a;font-weight:700">✓ Lançamento identificado</span>':'<span style="color:#d97706">Sem lançamento</span>')+'</td><td>'+(x.trimestres.length?x.trimestres.map(q=>q+'º trimestre ('+x.contagemTrimestres[q]+'/'+x.total+')').join(' · '):'—')+'</td><td>'+x.comNotas+'/'+x.total+'</td></tr>').join('')+'</tbody></table>':'Não foi possível identificar as turmas deste professor.';
  }).catch(e=>{const box=mo.querySelector('#teacher-launch-status');if(box)box.textContent='Não foi possível verificar as mini-pautas: '+e.message;});
}
async function _sgeReconcileDeletedTeacherReferences(teacherId){
  if(!currentUser||currentUser.isVip!==true)throw new Error('Apenas o Administrador VIP pode regularizar referências de professores eliminados.');
  const pending=localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2_pending'))==='1';
  const localDirty=localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2_local_dirty'))==='1';
  if(pending||localDirty)throw new Error('Existem alterações locais por sincronizar. Sincronize-as antes de regularizar referências antigas.');
  const roster=await _sgeGetTeacherRoster(true);
  const expectedUpdatedAt=window._sgeTeacherRosterUpdatedAt;
  if(!roster||!expectedUpdatedAt)throw new Error('Não foi possível validar a versão central do roster.');
  const generation=Number(window._SGE_RESET_GENERATION);
  if(!Number.isSafeInteger(generation)||generation<0)throw new Error('Geração de segurança indisponível. Recarregue a aplicação.');
  const client=window._SB&&window._SB._client;
  if(!client||!client.functions)throw new Error('Cliente Supabase indisponível.');
  const headers={...(client.functions.headers||{}),'x-client-info':'sge-main/1 sge-generation='+generation,'x-sge-generation':String(generation)};
  const result=await client.functions.invoke('manage-users',{body:{action:'reconcile_deleted_teacher',teacherId:String(teacherId),expectedUpdatedAt},headers});
  if(result.error)throw new Error(result.error.message||'Não foi possível regularizar a referência.');
  if(result.data&&result.data.error)throw new Error(result.data.error);
  const updated=result.data&&result.data.roster;
  if(!updated||!Array.isArray(updated.profs))throw new Error('O servidor não devolveu um roster válido.');
  window._sgeTeacherRosterUpdatedAt=result.data.updated_at||null;
  _sgeTeacherRosterCache=updated;_sgeTeacherRosterCacheAt=Date.now();
  localStorage.setItem(window._sgeProjectStorageKey('rh_prof_v2'),JSON.stringify(updated));
  _sgeApplyLocalTeacherRosterDirectors();
  toast('Referências antigas regularizadas. Os horários foram preservados como «Sem professor».','success');
  await loadDefProfDiscs(true);
  return result.data;
}
async function loadDefProfDiscs(forceServer=true) {
  const el=document.getElementById('def-profs-list');if(!el)return;
  const users=await dbAll('users');
  const refreshButton=document.getElementById('btn-refresh-profs-discs');
  if(refreshButton&&currentUser&&currentUser.isVip===true&&!document.getElementById('btn-reconcile-deleted-teacher')){
    const repairButton=document.createElement('button');
    repairButton.id='btn-reconcile-deleted-teacher';repairButton.type='button';repairButton.className='btn btn-s btn-sm';
    repairButton.textContent='🧹 Regularizar referência eliminada';
    repairButton.style.marginLeft='6px';
    refreshButton.insertAdjacentElement('afterend',repairButton);
    repairButton.addEventListener('click',async()=>{
      const id=window.prompt('Indique o identificador operacional exacto do professor já eliminado (ex.: 59):');
      if(id===null)return;
      const teacherId=String(id).trim();
      if(!teacherId){toast('Indique um identificador operacional.','error');return;}
      if(!window.confirm('Regularizar o identificador '+teacherId+'? As referências históricas serão convertidas para «Sem professor» e os horários preservados.'))return;
      repairButton.disabled=true;const label=repairButton.textContent;repairButton.textContent='⏳ A regularizar…';
      try{await _sgeReconcileDeletedTeacherReferences(teacherId);}
      catch(error){toast('Não foi possível regularizar: '+error.message,'error');}
      finally{repairButton.disabled=false;repairButton.textContent=label;}
    });
  }
  let roster=null;try{roster=await _sgeGetTeacherRoster(!!forceServer);}catch(e){console.warn('[SGE] Lista central de professores:',e.message);}
  // Se a consulta central falhar, mantém a leitura local para utilização offline.
  if(!roster&&forceServer){try{roster=await _sgeGetTeacherRoster(false);}catch(_){}}
  if(!roster){
    el.innerHTML='<div class="empty">A lista central de professores não está disponível. Actualize a lista na Gestão de Professores.</div>';
    return;
  }
  const removedAccountIds=new Set((Array.isArray(roster.removedTeacherAccountIds)?roster.removedTeacherAccountIds:[]).map(String));
  const accountUsers=users.filter(u=>u.role==='teacher'&&u.status==='approved'&&!removedAccountIds.has(String(u.id)));
  // A listagem principal deve incluir também professores referenciados na planificação,
  // mesmo quando ainda não têm horário/turma preenchidos no cadastro operacional.
  const activeRosterTeachers=_sgeActiveTeacherRoster(roster);
  const removedTeacherIds=new Set((Array.isArray(roster.removedTeacherIds)?roster.removedTeacherIds:[]).map(String));
  const planificationTeachers=Array.isArray(roster.planificacaoDocente)?roster.planificacaoDocente:[];
  const teacherCandidates=activeRosterTeachers.slice();
  const knownTeacherIds=new Set(teacherCandidates.map(p=>String(p.id||'' )).filter(Boolean));
  const knownTeacherNames=new Set(teacherCandidates.map(p=>_sgeNormTeacherName(p.nome)).filter(Boolean));
  planificationTeachers.forEach(row=>{
    if(!row||typeof row!=='object')return;
    const id=String(row.professorId||row.operacionalProfessorId||'').trim();
    const name=String(row.professorNome||row.nomeExcel||row.nome||'').trim();
    if(!name||(id&&removedTeacherIds.has(id)))return;
    // A planificação pode guardar a turma em campos diferentes, conforme a origem/importação.
    const rowClasse=String(row.classe||row.classeNome||row.nomeClasse||row.ano||'').trim();
    const rowTurma=String(row.turma||row.turmas||row.nomeTurma||row.grupoTurma||'').trim();
    const same=teacherCandidates.find(p=>(id&&String(p.id||'')===id)||_sgeNormTeacherName(p.nome)===_sgeNormTeacherName(name));
    if(same){
      if(rowTurma){
        if(!Array.isArray(same.turmas))same.turmas=[];
        rowTurma.split(/[;,]+/).map(x=>x.trim()).filter(Boolean).forEach(t=>{if(!same.turmas.includes(t))same.turmas.push(t);});
      }
      if(rowClasse||rowTurma)same.man={...(same.man||{}),classe:rowClasse||same.man?.classe||'',turma:rowTurma||same.man?.turma||''};
      return;
    }
    if(!rowTurma)return;
    const turmas=rowTurma.split(/[;,]+/).map(x=>x.trim()).filter(Boolean);
    teacherCandidates.push({id:id||('planificacao:'+_sgeNormTeacherName(name)),nome:name,ds:[],hor:[],turmas,man:rowClasse||rowTurma?{classe:rowClasse,turma:rowTurma}:null,_fromPlanificacao:true});
    if(id)knownTeacherIds.add(id);
    knownTeacherNames.add(_sgeNormTeacherName(name));
  });
  let profs=teacherCandidates.map(p=>{
    const assignments=_sgeTeacherAssignments(p),disciplines=[...new Set(assignments.map(x=>x.disciplina).filter(Boolean))];
    const classes=[...new Set(assignments.map(x=>x.classe))],turmas=[...new Set(assignments.map(x=>x.turma))];
    const match=accountUsers.find(u=>String(u.id)===String(p.authUserId||''))||accountUsers.find(u=>_sgeNormTeacherName(u.nome)===_sgeNormTeacherName(p.nome))||accountUsers.find(u=>String(u.ag||u.agente||u.numeroAgente||u.nAgente||'').trim()&&String(u.ag||u.agente||u.numeroAgente||u.nAgente).trim()===String(p.ag||'').trim());
    return {...p,_assignments:assignments,_uid:match&&match.id,_account:match,disciplinas:disciplines.length?disciplines:(p.ds||[]),classes:classes.length?classes:(match?.classes||[]),turmas:turmas.length?turmas:(match?.turmas||[])};
  });
  // Só entram na aba os professores com pelo menos uma turma atribuída.
  profs=profs.filter(p=>(p._assignments||[]).some(x=>String(x.turma||'').trim())||
    (Array.isArray(p.turmas)&&p.turmas.some(x=>String(x||'').trim()))||
    (typeof p.turmas==='string'&&p.turmas.trim()!=='')||
    !!(p.man&&/(?:^|[(),\\s])([A-R])(?:$|[(),\\s])/i.test(String(p.man.turma||''))));
  const cmp=(x,y)=>String(x||'').localeCompare(String(y||''),'pt',{numeric:true,sensitivity:'base'});
  const select=(id,label,opts)=>'<select class="fc" id="discprof-'+id+'" style="max-width:170px;padding:6px;font-size:11px"><option value="">'+label+'</option>'+opts.map(o=>'<option value="'+escAttr(o.v)+'">'+escHTML(o.t)+'</option>').join('')+'</select>';
  const classes=[...new Set(profs.flatMap(p=>(p._assignments||[]).map(x=>x.classe)))].sort(cmp);
  const turmas=[...new Set(profs.flatMap(p=>(p._assignments||[]).map(x=>x.turma)))].sort(cmp);
  let controls=document.getElementById('discprof-controls');
  if(!controls){controls=document.createElement('div');controls.id='discprof-controls';controls.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin:8px 0';el.parentNode.insertBefore(controls,el);}
  controls.innerHTML='<input class="fc" id="discprof-filter" placeholder="Pesquisar professor..." style="max-width:190px;padding:6px;font-size:11px">'+select('sort','Ordenar: A–Z',[{v:'alpha',t:'Alfabética'},{v:'class',t:'Classe'},{v:'turma',t:'Turma'},{v:'gender',t:'Género'}])+select('class','Todas as classes',classes.map(x=>({v:x,t:CLASSES_MAP[x]||x})))+select('classroom','Todas as turmas',turmas.map(x=>({v:x,t:x})))+select('gender','Todos os géneros',[{v:'M',t:'Masculino'},{v:'F',t:'Feminino'}])+select('launch','Todos os estados de lançamento',[{v:'lancou',t:'Já lançaram'},{v:'nao-lancou',t:'Ainda não lançaram'}]);
  const filterState=window._sgeDiscProfFilters=window._sgeDiscProfFilters||{};
  const renderVisible=async()=>{
    const visible=_sgeTeacherFilterAndSort(profs,'discprof');
    el.innerHTML=visible.map(p=>{
      const discs=(p.disciplinas||[]).join(', ')||'—',classes=(p.classes||[]).map(c=>CLASSES_MAP[c]||c).join(', ')||'—',turmas=(p.turmas||[]).join(', ')||'—';
      const edit=p._uid?'<button class="btn btn-s btn-xs btn-def-edit-discs" data-uid="'+escAttr(p._uid)+'" data-nome="'+escAttr(p.nome)+'" data-discs="'+encodeURIComponent(JSON.stringify(p._account?.disciplinas||p.disciplinas||[]))+'" data-classes="'+encodeURIComponent(JSON.stringify(p._account?.classes||p.classes||[]))+'" data-turmas="'+encodeURIComponent(JSON.stringify(p._account?.turmas||p.turmas||[]))+'">✏️ Editar</button>':'<span style="font-size:10px;color:var(--tx3)">Dados do cadastro central</span>';
      return '<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:var(--bg2);border-radius:6px;margin-bottom:6px;gap:10px;flex-wrap:wrap"><div style="flex:1;min-width:0"><button type="button" class="btn-link btn-open-teacher" data-teacher="'+escAttr(String(p.id||p.nome))+'" style="border:0;background:none;color:var(--tx);font-weight:700;cursor:pointer;padding:0">'+escHTML(p.nome)+'</button><div style="font-size:11px;color:var(--ac2);margin-top:2px">📚 '+escHTML(discs)+'</div><div style="font-size:11px;color:var(--tx3);margin-top:1px">🏫 '+escHTML(classes)+'</div><div style="font-size:11px;color:var(--tx3);margin-top:1px">🚪 Turmas: '+escHTML(turmas)+'</div></div>'+edit+'</div>';
    }).join('')||'<div style="color:var(--tx3);font-size:13px">Nenhum professor corresponde aos filtros.</div>';
    el.querySelectorAll('.btn-def-edit-discs').forEach(btn=>btn.addEventListener('click',()=>abrirModalDisciplinas(btn.dataset.uid,btn.dataset.nome,JSON.parse(decodeURIComponent(btn.dataset.discs)),JSON.parse(decodeURIComponent(btn.dataset.classes)),JSON.parse(decodeURIComponent(btn.dataset.turmas)))));
    el.querySelectorAll('.btn-open-teacher').forEach(btn=>btn.addEventListener('click',()=>{const p=profs.find(x=>String(x.id||x.nome)===btn.dataset.teacher);if(p)_sgeOpenTeacherDetail(p);}));
    if(window.sgeProfessores) await window.sgeProfessores.decorar(el,profs);
  };
  ['filter','sort','class','classroom','gender','launch'].forEach(k=>{
    const c=document.getElementById('discprof-'+k);
    if(!c)return;
    if(filterState[k]!==undefined)c.value=filterState[k];
    const update=()=>{filterState[k]=c.value;renderVisible().catch(error=>console.warn('[SGE] Filtro de professores:',error));};
    if(k==='filter')c.oninput=update;
    else c.onchange=update;
  });
  await renderVisible();
}

/**
 * Exporta o estado dos lançamentos por professor e atribuição,
 * usando o trimestre actualmente seleccionado na aba Professores.
 * A leitura é exclusivamente local (IndexedDB/cache do SGE).
 */
async function exportarEstadoLancamentosProfessores() {
  const btn = document.getElementById('btn-exportar-lancamentos-profs');
  const tri = Number(document.getElementById('prof-status-tri')?.value || 0);
  const triLabel = tri ? tri + 'º Trimestre' : 'Qualquer trimestre';
  const cmp = (a, b) => String(a || '').localeCompare(String(b || ''), 'pt', { numeric: true, sensitivity: 'base' });

  if (!currentUser || ![currentUser.role, currentUser.profileRole].some(role => String(role || '').toLowerCase() === 'admin')) {
    toast('Apenas o Administrador pode exportar esta lista.', 'error');
    return;
  }
  if (typeof XLSX === 'undefined' || !XLSX.utils || typeof XLSX.writeFile !== 'function') {
    toast('A biblioteca Excel ainda não está disponível. Aguarde e tente novamente.', 'error');
    return;
  }

  const textoOriginal = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ A preparar Excel...'; }

  try {
    const users = await dbAll('users');
    let roster = null;
    try { roster = await _sgeGetTeacherRoster(false); }
    catch (error) { console.warn('[SGE] Não foi possível ler o cadastro central de professores:', error); }

    if (!roster) throw new Error('A lista central de professores não está disponível. A exportação foi bloqueada para evitar incluir contas antigas.');
    const removedAccountIds=new Set((Array.isArray(roster.removedTeacherAccountIds)?roster.removedTeacherAccountIds:[]).map(String));
    const accountUsers = (Array.isArray(users) ? users : [])
      .filter(user => user && user.role === 'teacher' && user.status === 'approved' && !removedAccountIds.has(String(user.id)));
    let professores = _sgeActiveTeacherRoster(roster)
      .map(prof => {
        const assignments = _sgeTeacherAssignments(prof);
        const match = accountUsers.find(user =>
          _sgeNormTeacherName(user.nome) === _sgeNormTeacherName(prof.nome)
        ) || accountUsers.find(user =>
          String(user.ag || user.agente || user.numeroAgente || user.nAgente || '').trim() &&
          String(user.ag || user.agente || user.numeroAgente || user.nAgente).trim() === String(prof.ag || '').trim()
        );
        return { ...prof, _assignments: assignments, _uid: match && match.id };
      });

    professores.sort((a, b) => cmp(a.nome, b.nome));
    if (!professores.length) {
      toast('Não foram encontrados professores para exportar.', 'warning');
      return;
    }

    const dadosLocais = await _sgeTeacherLocalData();
    const jaLancaram = [];
    const aindaNaoLancaram = [];

    const valoresUnicos = valores => [...new Set(valores.map(v => String(v || '').trim()).filter(v => v && v !== '—'))]
      .sort(cmp);
    const juntar = valores => valoresUnicos(valores).join('; ') || '—';

    for (const professor of professores) {
      const assignments = Array.isArray(professor._assignments) ? professor._assignments : [];
      const estados = await _sgeTeacherLaunchStatus(professor, dadosLocais);
      const resumo = {
        classes: [],
        turmas: [],
        disciplinas: [],
        atribuicoes: assignments.length,
        comNotas: 0,
        total: 0,
        lancamentos: 0,
        semLancamentos: 0,
        semAlunos: 0
      };

      assignments.forEach((assignment, index) => {
        const estado = estados[index] || {};
        const total = Number(estado.total || 0);
        const comNotas = tri
          ? Number((estado.contagemTrimestres || {})[tri] || 0)
          : Number(estado.comNotas || 0);
        resumo.classes.push(assignment.classeLabel || CLASSES_MAP[assignment.classe] || assignment.classe || '—');
        resumo.turmas.push(assignment.turma || '—');
        resumo.disciplinas.push(assignment.disciplina || '—');
        resumo.comNotas += comNotas;
        resumo.total += total;
        if (total > 0 && comNotas > 0) resumo.lancamentos++;
        else if (total > 0) resumo.semLancamentos++;
        else resumo.semAlunos++;
      });

      const cobertura = resumo.total > 0
        ? Math.min(100, Math.round((resumo.comNotas / resumo.total) * 100)) + '%'
        : '—';
      const estadoGeral = !assignments.length
        ? 'Sem atribuições identificadas'
        : resumo.lancamentos > 0
          ? (resumo.semLancamentos > 0 ? 'Já lançou (existem atribuições por lançar)' : 'Já lançou')
          : resumo.semAlunos === assignments.length
            ? 'Sem alunos nas turmas'
            : 'Ainda não lançou';

      const linha = [
        professor.nome || 'Professor sem nome',
        juntar(resumo.classes),
        juntar(resumo.turmas),
        juntar(resumo.disciplinas),
        resumo.atribuicoes,
        resumo.comNotas,
        resumo.total,
        cobertura,
        estadoGeral
      ];

      (resumo.lancamentos > 0 ? jaLancaram : aindaNaoLancaram).push(linha);
    }

    const wb = XLSX.utils.book_new();
    const cabecalho = ['Professor', 'Classes', 'Turmas', 'Disciplinas', 'N.º de atribuições', 'Alunos com notas', 'Total de alunos', 'Cobertura', 'Estado'];
    const nomeEscola = (S && (S.nomeEscola || S.escola || S.nome)) || 'SGE Escolar';
    const dataHora = new Date().toLocaleString('pt-AO');

    function criarFolha(titulo, linhas) {
      const aoa = [
        [nomeEscola],
        [titulo],
        ['Ano lectivo: ' + (S.ano || '—') + '    |    Período analisado: ' + triLabel],
        ['Gerado em: ' + dataHora],
        ['Total de professores: ' + linhas.length],
        [],
        cabecalho,
        ...linhas
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = [
        { wch: 34 }, { wch: 22 }, { wch: 18 }, { wch: 30 }, { wch: 17 },
        { wch: 17 }, { wch: 15 }, { wch: 12 }, { wch: 43 }
      ];
      ws['!merges'] = [0, 1, 2, 3, 4].map(row => ({
        s: { r: row, c: 0 }, e: { r: row, c: cabecalho.length - 1 }
      }));
      ws['!autofilter'] = {
        ref: 'A7:I' + Math.max(7, linhas.length + 7)
      };
      return ws;
    }

    XLSX.utils.book_append_sheet(wb, criarFolha('PROFESSORES QUE JÁ LANÇARAM NOTAS', jaLancaram), 'Já Lançaram');
    XLSX.utils.book_append_sheet(wb, criarFolha('PROFESSORES QUE AINDA NÃO LANÇARAM', aindaNaoLancaram), 'Ainda Não Lançaram');

    const triSufixo = tri ? 'T' + tri : 'Todos_Trimestres';
    const anoSufixo = String(S.ano || 'ano').replace(/[^0-9A-Za-z_-]+/g, '_');
    XLSX.writeFile(wb, 'estado_lancamentos_professores_' + triSufixo + '_' + anoSufixo + '.xlsx');
    toast('Lista de lançamentos dos professores exportada com sucesso.', 'success');
  } catch (error) {
    console.error('[SGE] Erro ao exportar lançamentos dos professores:', error);
    toast('Não foi possível exportar a lista: ' + (error.message || error), 'error', 6000);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = textoOriginal || '📊 Exportar Lançamentos (Excel)'; }
  }
}
// ── Disciplinas por Classe (VIP) ──
function renderDiscsPorClasse() {
  const el = document.getElementById('def-discs-classe-list');
  if (!el) return;
  // Disciplinas base sem língua estrangeira
  const discsBase = [...DISC_BASE]; // 11 disciplinas (sem língua estrangeira)
  // Língua Inglesa e Francesa são a mesma "slot" — seleccionar uma ou as duas conta como 1 disciplina

  // Calcular contagem efectiva: nº de disciplinas base + 1 se houver qualquer língua estrangeira
  function contarEfetivo(lista) {
    if (!lista || lista.length === 0) return 0;
    const temLingua = lista.includes('Língua Inglesa') || lista.includes('Língua Francesa');
    const semLingua = lista.filter(d => d !== 'Língua Inglesa' && d !== 'Língua Francesa').length;
    return semLingua + (temLingua ? 1 : 0);
  }

  el.innerHTML = CLASSES_LIST.map(clsKey => {
    const cfg = (S.discsPorClasse && S.discsPorClasse[clsKey]) || [];
    const efetivo = cfg.length > 0 ? contarEfetivo(cfg) : 12;

    const checks = discsBase.map(d => {
      const checked = (cfg.length > 0 ? cfg.includes(d) : true) ? 'checked' : '';
      return '<label style="display:inline-flex;align-items:center;gap:5px;margin:3px 6px 3px 0;font-size:12px;cursor:pointer">'
        + '<input type="checkbox" class="dpc-chk" data-classe="'+clsKey+'" value="'+d+'" '+checked+' style="width:13px;height:13px"> '+d+'</label>';
    }).join('');

    // Língua estrangeira: grupo especial — Inglesa e/ou Francesa (conta como 1 disciplina)
    const ingChecked = (cfg.length > 0 ? cfg.includes('Língua Inglesa') : true) ? 'checked' : '';
    const fraChecked = (cfg.length > 0 ? cfg.includes('Língua Francesa') : false) ? 'checked' : '';
    const lngGroup = '<div style="display:inline-flex;align-items:center;gap:6px;margin:3px 6px 3px 0;padding:4px 8px;background:rgba(59,130,246,.1);border:1px solid rgba(59,130,246,.3);border-radius:6px;font-size:12px">'
      + '<span style="font-size:11px;color:var(--tx3);white-space:nowrap">🌐 Língua Estrangeira <em style="font-size:10px">(conta como 1)</em>:</span>'
      + '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">'
      + '<input type="checkbox" class="dpc-chk dpc-lng" data-classe="'+clsKey+'" value="Língua Inglesa" '+ingChecked+' style="width:13px;height:13px"> Inglesa</label>'
      + '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">'
      + '<input type="checkbox" class="dpc-chk dpc-lng" data-classe="'+clsKey+'" value="Língua Francesa" '+fraChecked+' style="width:13px;height:13px"> Francesa</label>'
      + '</div>';

    return '<div style="background:var(--bg2);border-radius:8px;padding:10px 12px;margin-bottom:8px">'
      + '<div style="font-weight:700;font-size:13px;color:var(--ac2);margin-bottom:6px">'+CLASSES_MAP[clsKey]+'</div>'
      + '<div style="flex-wrap:wrap;display:flex;align-items:center">'+checks+lngGroup+'</div>'
      + '<div style="font-size:11px;color:var(--tx3);margin-top:6px" id="dpc-count-'+clsKey+'">'
      + '📊 Disciplinas efectivas: <strong>'+efetivo+'</strong> (Língua Inglesa + Francesa = 1 slot)</div>'
      + '</div>';
  }).join('');

  // Actualizar contador ao clicar — língua conta como 1
  el.querySelectorAll('.dpc-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      const c = chk.dataset.classe;
      const checked = [...el.querySelectorAll('.dpc-chk[data-classe="'+c+'"]:checked')];
      const temLingua = checked.some(x => x.value === 'Língua Inglesa' || x.value === 'Língua Francesa');
      const semLingua = checked.filter(x => x.value !== 'Língua Inglesa' && x.value !== 'Língua Francesa').length;
      const total = semLingua + (temLingua ? 1 : 0);
      const cnt = document.getElementById('dpc-count-'+c);
      if (cnt) cnt.innerHTML = '📊 Disciplinas efectivas: <strong>'+total+'</strong> (Língua Inglesa + Francesa = 1 slot)';
    });
  });
}

async function saveDiscsPorClasse() {
  if (!S.discsPorClasse) S.discsPorClasse = {};
  const el = document.getElementById('def-discs-classe-list');
  if (!el) return;
  CLASSES_LIST.forEach(cls => {
    const selecionadas = [...el.querySelectorAll('.dpc-chk[data-classe="'+cls+'"]:checked')].map(c => c.value);
    S.discsPorClasse[cls] = selecionadas;
  });
  await saveCfg();
  toast('Disciplinas por classe guardadas!', 'success');
  (window.renderDiscsPorClasse || renderDiscsPorClasse)();
}

async function loadCfg() {
  try {
    const r = await dbGet('cfg','main');
    if (r && r.v) S = {...S, ...r.v};
    window.S = S;
    if (!S.margens) S.margens = {top:'10mm',bot:'10mm',left:'10mm',right:'10mm'};
    // Restaurar nomes personalizados das classes no CLASSES_MAP global
    if (S.classeNomes && window.CLASSES_MAP) {
      Object.assign(window.CLASSES_MAP, S.classeNomes);
    }
    if (typeof _applyDocFont === 'function') _applyDocFont();
    if (S.bloquearAdminReg === undefined) {
      // [SGE-MASTER] Ler bloquearAdminReg do Master config se disponível
      try {
        // v6: usar _SGE_ACTIVE_CFG ou _readStoredCfg como fonte
        const _activeCfg = (window._SGE_ACTIVE_CFG) ||
          (window._readStoredCfg && window._readStoredCfg()) ||
          (() => { try { return JSON.parse(localStorage.getItem('sge_active_fb_config') || 'null'); } catch(_e) { return null; } })();
        S.bloquearAdminReg = _activeCfg ? (_activeCfg.bloquearAdminReg || false) : false;
      } catch(_e) { S.bloquearAdminReg = false; }
    }
    if (!S.discsPorClasse) S.discsPorClasse = {};
  } catch(e) {}
  applySettings();
  // Aplicar bloqueio ao formulário de registo logo no início
  aplicarBloqueioAdminReg();
}

async function _sgeUploadSchoolInsigniaIfNeeded(){
 const value=S&&S.insignia;
 if(!value||typeof value!=='string'||/^https?:\/\//i.test(value))return value||null;
 const client=window._SB&&window._SB._client;
 if(!client||!client.storage)return null;
 try{
  let blob,mime='image/png',ext='png';
  if(value.startsWith('data:')){
   const match=value.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
   if(!match)throw new Error('Formato da insígnia inválido.');
   mime=match[1]||'image/png';ext=({ 'image/jpeg':'jpg','image/svg+xml':'svg','image/png':'png','image/webp':'webp','image/gif':'gif' })[mime]||'png';
   if(match[2]){
    const binary=atob(match[3]),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    blob=new Blob([bytes],{type:mime});
   }else blob=new Blob([decodeURIComponent(match[3])],{type:mime});
  }else{
   const binary=atob(value.replace(/^data:image\/[^;]+;base64,/,''));
   const bytes=new Uint8Array(binary.length);
   for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
   blob=new Blob([bytes],{type:mime});
  }
  const path='school/insignia.'+ext;
  const {error}=await client.storage.from('school-assets').upload(path,blob,{contentType:mime,upsert:true,cacheControl:'3600'});
  if(error)throw error;
  const {data}=client.storage.from('school-assets').getPublicUrl(path);
  if(!data||!data.publicUrl)throw new Error('O Supabase não devolveu o endereço público da insígnia.');
  S.insignia=data.publicUrl+'?v='+Date.now();
  if(typeof updateSig==='function')updateSig();
  return S.insignia;
 }catch(error){
  console.error('[SGE] Falha ao enviar insígnia para o Supabase:',error);
  if(typeof toast==='function')toast('⚠️ Não foi possível publicar a insígnia no Supabase: '+(error.message||error),'error',9000);
  return null;
 }
}

async function saveCfg() {
  // A insígnia só é considerada guardada quando o upload para o Storage termina.
  if (S.insignia && typeof S.insignia === 'string' && !/^https?:\/\//i.test(S.insignia)) {
    const uploaded = await _sgeUploadSchoolInsigniaIfNeeded();
    if (!uploaded) throw new Error('Não foi possível publicar a insígnia no Supabase Storage. Verifique o bucket school-assets, as permissões de Storage e o formato/tamanho do ficheiro (máx. 5 MB).');
  }

  const SforFB = Object.assign({}, S);
  if (SforFB.insignia && !/^https?:\/\//i.test(SforFB.insignia)) delete SforFB.insignia;
  if (!SforFB.insignia) delete SforFB.insignia;
  if (SforFB.docTipografias) {
    const safeTypo = {};
    Object.keys(SforFB.docTipografias).forEach(k => {
      const typo = SforFB.docTipografias[k];
      if (typo && typeof typo === 'object') safeTypo[k] = {
        fontFamily: typo.fontFamily || 'Arial, sans-serif',
        fontSize: typo.fontSize || '10px',
        fontSizeTable: typo.fontSizeTable || '9px',
        fontSizeTitle: typo.fontSizeTitle || '12px',
        fontSizeNotas: typo.fontSizeNotas || '10px'
      };
    });
    SforFB.docTipografias = safeTypo;
  }
  if (SforFB.certTextos && typeof SforFB.certTextos === 'object') {
    const safeTextos = {};
    Object.keys(SforFB.certTextos).forEach(key => {
      safeTextos[key] = (SforFB.certTextos[key] || '').toString().substring(0, 2000);
    });
    SforFB.certTextos = safeTextos;
  }

  const timestamp = Date.now();
  const cfgLocal = { k:'main', v:S, _updatedAt:timestamp, _syncPending:true };
  const cfgCloud = { k:'main', v:SforFB, _updatedAt:timestamp };
  const cliente = (typeof SB !== 'undefined' && SB) || window._SB || null;
  const supabaseClient = cliente && (cliente._client || cliente.db && cliente.db._supabaseClient);

  // Guardar primeiro localmente como pendente. Só marcar sincronizado depois
  // de o Supabase confirmar a escrita real na tabela cfg.
  const anterior = window.__SGE_SUPPRESS_AUTO_SYNC;
  window.__SGE_SUPPRESS_AUTO_SYNC = true;
  try {
    await dbPut('cfg', cfgLocal);
  } finally {
    window.__SGE_SUPPRESS_AUTO_SYNC = anterior || false;
  }

  if (!supabaseClient || typeof supabaseClient.from !== 'function') {
    return false;
  }

  try {
    if (typeof window._sgeAssertAuthenticatedCfgRead !== 'function') {
      const guardError = new Error('A validação de sessão para gravar cfg ainda não está disponível.');
      guardError.code = 'SGE_AUTH_REQUIRED';
      throw guardError;
    }
    await window._sgeAssertAuthenticatedCfgRead('cfg');
    if (typeof window._sgeTraceSupabaseRead === 'function') {
      window._sgeTraceSupabaseRead('direct-upsert', 'cfg', { id: 'main', purpose: 'save-school-settings' }, 'network');
    }
    const { error } = await supabaseClient
      .from('cfg')
      .upsert({ id:'main', data:cfgCloud }, { onConflict:'id' });
    if (error) throw error;

    if (typeof window._sgeInvalidateSupabaseReadCache === 'function') window._sgeInvalidateSupabaseReadCache('cfg', 'direct-write');
    await dbPut('cfg', { ...cfgLocal, _syncPending:false });
    console.log('[SGE] Definições confirmadas no Supabase.');
    return true;
  } catch (error) {
    await dbPut('cfg', { ...cfgLocal, _syncPending:true }).catch(() => {});
    if (typeof window._sgeReportCfgPermissionDenied === 'function') window._sgeReportCfgPermissionDenied(error);
    const code = String(error && error.code || '');
    const message = String(error && error.message || error || '');
    const denied = code === 'SGE_AUTH_REQUIRED' || code === 'SGE_CFG_PERMISSION_DENIED' ||
      /permission denied for table cfg/i.test(message);
    if (!denied) scheduleAutoSync();
    throw new Error('As definições ficaram guardadas localmente, mas o Supabase não confirmou a gravação em cfg/main: ' + message);
  }
}
 
// ========== SUPABASE ==========
function _onSupabaseReady() {
  SB = window._SB;

  // Respeitar imediatamente o estado de rede do navegador; não presumir Online
  // durante o arranque offline (incluindo PWA instalada).
  isOnline = navigator.onLine !== false;
  window.isOnline = isOnline;
  window.__SGE_OFFLINE_MODE = !isOnline;
  updateSBStatus(isOnline ? 'online' : 'offline');

  // FIX3: Carregar estado persistido de bloqueio de desistidos do IDB ao arrancar
  dbGet('cfg', 'desistidos_bloqueio').then(cfg => {
    window._mpDesistidosBloqueados = !!(cfg && cfg.bloqueado);
  }).catch(() => { window._mpDesistidosBloqueados = false; });

  // Local-First: iniciar imediatamente a interface e os listeners locais.
  // Não aguardar uma leitura remota de cfg/main, que podia atrasar o arranque
  // vários segundos quando a rede estava indisponível.
  _iniciarListeners();
}

function _iniciarListeners() {
  // Compatibilidade com chamadas antigas: não criar listeners/polling remotos.
  // A recepção de dados é feita exclusivamente pelo botão ☁️ Sync.
  if (_sbManualPaused) _atualizarBotaoPausa();
  console.log('[SGE] Listeners remotos suspensos — sincronização manual activa.');
}

// ── Listener em tempo real para alunos ──────────────────────────────────────
let _alunosListenerUnsubscribe = null;
// Delegado ao sge-sync.js — evitar duplicação de listeners
function _iniciarListenerAlunosTempoReal() {
  // sge-sync.js gere este listener. Esta função é mantida por compatibilidade.
  if (window.SGESync && window.SGESync.estaActivo()) return;
}
// Qualquer alteração feita directamente no Supabase reflecte-se imediatamente no sistema.
let _cfgListenerUnsubscribe = null;
// Delegado ao sge-sync.js — evitar duplicação de listeners
function _iniciarListenerCfgTempoReal() {
  // sge-sync.js gere este listener. Esta função é mantida por compatibilidade.
  if (window.SGESync && window.SGESync.estaActivo()) return;
}
// ── Listener em tempo real para users (todos os dispositivos) ────────────────
let _usersListenerUnsubscribe = null;
// Delegado ao sge-sync.js — evitar duplicação de listeners
function _iniciarListenerUsersTempoReal() {
  // sge-sync.js gere este listener. Esta função é mantida por compatibilidade.
  if (window.SGESync && window.SGESync.estaActivo()) return;
}
// ── Listener em tempo real para utilizadores pendentes ──────────────────────
// Detecta novos registos, actualiza badge, dispara toast e animação de alerta.
let _usersPendentesUnsubscribe = null;
let _usersPendentesPrevCount = -1; // -1 = primeira carga (não disparar toast no boot)

// Delegado ao sge-sync.js — evitar duplicação de listeners
function _iniciarListenerUsersPendentes() {
  // sge-sync.js gere este listener. Esta função é mantida por compatibilidade.
  if (window.SGESync && window.SGESync.estaActivo()) return;
}
// Injectar keyframes da animação do badge (uma só vez)
(function _injectBadgePulseKeyframes() {
  if (document.getElementById('sge-badge-pulse-style')) return;
  const style = document.createElement('style');
  style.id = 'sge-badge-pulse-style';
  style.textContent = `
    @keyframes sge-badge-pulse {
      0%,100% { transform:scale(1); box-shadow:0 0 0 0 rgba(239,68,68,.7); }
      40%      { transform:scale(1.18); box-shadow:0 0 0 5px rgba(239,68,68,0); }
    }
  `;
  document.head.appendChild(style);
})();

// [v10] Carregar dados do Supabase (primário) para IndexedDB (cache)
async function _sincronizarDoSupabase() {
  if (!SB || !isOnline) return;
  const ss = document.getElementById('sync-status');
  try {
    const { db, collection: _col, getDocs, getDocsFromServer } = SB;
    if (ss) ss.textContent = '🔄 A carregar dados do servidor...';

    // Sempre forçar leitura do servidor (nunca usar cache local do SDK)
    const _fetchServidor = async (col) => {
      try {
        // getDocsFromServer força bypass de cache — mais fiável num dispositivo novo
        return await (getDocsFromServer || getDocs)(_col(db, col));
      } catch(e) {
        // Fallback: getDocs com cache se servidor inacessível
        console.warn('[sync] Fallback cache para', col, ':', e.message || e);
        return await getDocs(_col(db, col));
      }
    };

    // Download de todas as colecções do servidor
    const [alunosSnap, notasSnap, usersSnap, cfgSnap] = await Promise.all([
      _fetchServidor('alunos'),
      _fetchServidor('notas'),
      _fetchServidor('users'),
      _fetchServidor('cfg'),
    ]);

    let novosAlunos = 0, novasNotas = 0, novosUsers = 0;

    // ── Alunos: servidor sempre ganha (dispositivo novo não tem dados locais) ──
    for (const d of alunosSnap.docs) {
      const serverData = d.data ? d.data() : d;
      const docId = (serverData && serverData.id) ? serverData.id : d.id;
      if (!docId) continue;
      const local = await dbGet('alunos', docId).catch(() => null);
      // Servidor ganha se: não existe localmente, OU servidor é mais recente, OU local não tem _updatedAt
      const serverTs = serverData._updatedAt || 0;
      const localTs  = local ? (local._updatedAt || 0) : -1;
      if (!local || serverTs >= localTs) {
        await dbPut('alunos', { ...serverData, id: docId }).catch(() => {});
        novosAlunos++;
      }
    }

    // ── Notas: servidor sempre ganha ──
    for (const d of notasSnap.docs) {
      const serverData = d.data ? d.data() : d;
      const docId = (serverData && serverData.id) ? serverData.id : d.id;
      if (!docId) continue;
      const local = await dbGet('notas', docId).catch(() => null);
      const serverTs = serverData._updatedAt || 0;
      const localTs  = local ? (local._updatedAt || 0) : -1;
      if (!local || serverTs >= localTs) {
        await dbPutRemote('notas', { ...serverData, id: docId }).catch(() => {});
        novasNotas++;
      }
    }

    // ── Utilizadores: reconciliar pelo e-mail para respeitar o índice único ──
    for (const d of usersSnap.docs) {
      const serverData = d.data ? d.data() : d;
      const docId = (serverData && serverData.id) ? serverData.id : d.id;
      if (!docId) continue;
      const aplicado = await _sgeUpsertRemoteUser({ ...serverData, id: docId });
      if (aplicado) novosUsers++;
    }

    // ── Configuração (inclui desistidos_bloqueio e outros docs cfg) ──
    for (const d of cfgSnap.docs) {
      const serverData = d.data ? d.data() : d;
      const docId = (serverData && serverData.k) ? serverData.k : d.id;
      if (!docId) continue;
      const cfgToStore = { ...serverData, k: docId };
      const local = await dbGet('cfg', docId).catch(() => null);
      const serverTs = serverData._updatedAt || 0;
      const localTs  = local ? (local._updatedAt || 0) : -1;
      if (!local || serverTs >= localTs) {
        await dbPut('cfg', cfgToStore).catch(() => {});
        if (docId === 'main' && serverData.v) {
          S = { ...S, ...serverData.v };
          applySettings();
        }
        if (docId === 'desistidos_bloqueio') {
          window._mpDesistidosBloqueados = !!(serverData.bloqueado);
        }
      }
    }

    // Invalidar caches em memória para forçar releitura do IDB actualizado
    _invalidarCache();
    setLastSyncAt(Date.now());

    const msg = `✅ Sincronizado — ${novosAlunos} alunos, ${novasNotas} notas, ${novosUsers} utilizadores`;
    if (ss) ss.textContent = msg + ' — ' + new Date().toLocaleTimeString('pt-AO');
    console.log('[sync]', msg);

    // Actualizar UI após sincronização completa
    const activeTab = document.querySelector('.tab-pane.active');
    const tabId = activeTab ? activeTab.id.replace('tab-', '') : '';
    if (tabId === 'dashboard')   { loadDash   && loadDash();   }
    if (tabId === 'alunos')      { loadAlunos && loadAlunos(); }
    if (tabId === 'minipautas')  { loadMP     && loadMP();     }
    if (tabId === 'pautastrim')  { loadPT     && loadPT();     }
    if (tabId === 'pautageral')  { loadPG     && loadPG();     }
    if (tabId === 'estatistica') { loadHonra && loadHonra(); }
    if (tabId === 'boletim')     { loadBol    && loadBol();    }

  } catch(e) {
    if (e && (e.code === 'resource-exhausted' || (e.message && e.message.includes('Quota')))) {
      _marcarQuotaExcedida('_sincronizarDoBD');
    } else {
      console.warn('[sync] _sincronizarDoBD erro:', e.message || e);
      if (ss) ss.textContent = '⚠️ Erro ao sincronizar: ' + (e.message || e);
    }
  }
}

function initSupabase() {
  if (window._SB) {
    _onSupabaseReady();
  } else {
    window.addEventListener('supabase-ready', _onSupabaseReady, { once: true });
  }
  window.addEventListener('online', () => {
    isOnline = true;
    window.isOnline = true;
    window.__SGE_OFFLINE_MODE = false;
    updateSBStatus('online');
    if (SB && window.__SGE_AUTO_LOGS_ENABLED !== false && _getAutoSyncInterval() > 0) {
      setTimeout(async () => {
        if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
        await _marcarDocsPendentes();
        if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
        // O módulo SGESync faz a comparação integral nesta reconexão.
        // Aqui só se recupera a fila legada de comunicados/conversas.
        if ([..._syncQueue.values()].some(item => item.col !== 'historico')) {
          await flushSyncQueue(true);
        }
      }, 8000);
    }
  });
  window.addEventListener('offline', () => {
    // Bloquear imediatamente pedidos remotos; não aguardar debounce quando a rede cai.
    isOnline = false;
    window.isOnline = false;
    window.__SGE_OFFLINE_MODE = true;
    updateSBStatus('offline');
  });
}

// Listener em tempo real: recebe imediatamente registos dos professores no histórico
// ── Gestão centralizada de quota da BD ────────────────────────────────
function _isQuotaExcedida() {
  return _quotaExcedida || Date.now() < _quotaBackoffUntil;
}

function _marcarQuotaExcedida(origem) {
  if (_quotaExcedida) return; // já marcada
  _quotaExcedida = true;
  _quotaExcedidaAt = Date.now();
  _quotaBackoffUntil = Date.now() + 30 * 60 * 1000; // 30 min de backoff base
  console.warn('[quota] Quota/limite da BD excedida em:', origem, '— todos os listeners e sync pausados.');

  // Parar TODOS os timers e listeners activos imediatamente
  if (_histListenerUnsubscribe) { _histListenerUnsubscribe(); _histListenerUnsubscribe = null; }
  if (_notasListenerUnsubscribe) { _notasListenerUnsubscribe(); _notasListenerUnsubscribe = null; }
  if (_alunosListenerUnsubscribe) { _alunosListenerUnsubscribe(); _alunosListenerUnsubscribe = null; }
  if (_usersListenerUnsubscribe) { _usersListenerUnsubscribe(); _usersListenerUnsubscribe = null; }
  if (_usersPendentesUnsubscribe) { _usersPendentesUnsubscribe(); _usersPendentesUnsubscribe = null; }
  if (typeof _cfgListenerUnsubscribe !== 'undefined' && _cfgListenerUnsubscribe) { try { _cfgListenerUnsubscribe(); } catch(_){} _cfgListenerUnsubscribe = null; }
  if (_histPollingTimer) { clearInterval(_histPollingTimer); _histPollingTimer = null; }
  if (_notasPollingTimer) { clearInterval(_notasPollingTimer); _notasPollingTimer = null; }
  if (_notifCheckTimer) { clearInterval(_notifCheckTimer); _notifCheckTimer = null; }
  clearTimeout(autoSyncTimer);

  // Desligar a rede — impede reconexões automáticas do WebSocket
  if (SB && SB.db && SB.disableNetwork) {
    SB.disableNetwork(SB.db).catch(() => {});
  }

  // A quota não é revalidada automaticamente. O utilizador pode tentar
  // novamente através do controlo explícito de ligação/Sync.

  // Mostrar aviso persistente na UI
  updateSBStatus('offline');
  // Não deixar avisos fixos de indisponibilidade na interface.
  // A luz de estado permanece como único indicador contínuo; a mensagem é temporária.
  const ss = document.getElementById('sync-status');
  if (ss) ss.textContent = '';

  toast('⚠️ Limite da BD excedido. Os dados locais estão preservados. Use ☁️ Sync para voltar a tentar.', 'warning', 5000);
}

// ─── Forçar reconexão Supabase (útil quando o cliente fica em estado inconsistente) ─
async function _reconectarSupabase() {
  if (!SB || !SB.enableNetwork || !SB.disableNetwork) return;
  try {
    await SB.disableNetwork(SB.db);
    await new Promise(r => setTimeout(r, 300));
    await SB.enableNetwork(SB.db);
    console.log('[SGE-BD] Reconectado');
    _fbReallyOnline = null; // reset probe cache
  } catch(e) {
    console.warn('[SGE-BD] Erro ao reconectar:', e.message || e);
  }
}

async function _tentarReactivarListeners() {
  if (!SB || !isOnline) { toast('Sem ligação à internet.', 'warning'); return; }
  const ss = document.getElementById('sync-status');
  if (ss) ss.textContent = '🔄 A tentar reconectar...';
  try {
    // 1. Reactivar a rede do SDK antes de qualquer pedido
    if (SB.enableNetwork) await SB.enableNetwork(SB.db);

    // 2. Teste rápido: ler cfg do servidor
    const { db, collection, getDocsFromServer } = SB;
    await getDocsFromServer(collection(db, 'cfg'));

    // 3. Sucesso — limpar flags e reactivar
    _quotaExcedida = false;
    _quotaBackoffUntil = 0;
    updateSBStatus('online');
    if (ss) ss.textContent = '✅ Reconectado! A reactivar sincronização...';
    _iniciarListenerHistoricoProfessores();
    _iniciarListenerNotasTempoReal();
    _iniciarListenerAlunosTempoReal();
    _iniciarListenerUsersTempoReal();
    _iniciarListenerCfgTempoReal(); // FIX4: reactivar cfg listener
    iniciarVerificacaoNotificacoes(); // recriar watchers de notificação cancelados pela quota
    toast('✅ BD reconectada! Sync automático reactivado.', 'success');
  } catch(e) {
    if (e && (e.code === 'resource-exhausted' || (e.message && e.message.includes('Quota')))) {
      // Quota ainda excedida — voltar a desligar rede
      if (SB.disableNetwork) SB.disableNetwork(SB.db).catch(() => {});
      _quotaExcedida = true;
      _quotaBackoffUntil = Date.now() + 30 * 60 * 1000;
      if (ss) ss.innerHTML = '⚠️ <strong>Quota ainda excedida.</strong> Aguarde alguns minutos. '
        + '<button onclick="_tentarReactivarListeners()" style="margin-left:8px;padding:2px 10px;border-radius:6px;border:1px solid var(--ac);background:transparent;color:var(--ac);cursor:pointer;font-size:11px">🔄 Tentar novamente</button>';
      toast('⚠️ Quota ainda excedida. Tente novamente mais tarde.', 'warning');
    } else {
      if (ss) ss.textContent = '❌ Erro: ' + e.message;
      toast('Erro ao reconectar: ' + e.message, 'error');
    }
  }
}
// ─────────────────────────────────────────────────────────────────────────────

// ══════════════════════════════════════════════════════════════════════════════
// CONTROLO MANUAL DE PAUSA/RETOMA DO SUPABASE (poupança de quota)
// ══════════════════════════════════════════════════════════════════════════════
let _sbManualPaused = false; // true = utilizador pausou manualmente

function _pausarSupabaseManual() {
  _sbManualPaused = true;
  try { localStorage.setItem(window._sgeProjectStorageKey('sge_sb_manual_paused'), '1'); } catch(_) {}

  // 1. Parar todos os listeners onSnapshot
  if (_histListenerUnsubscribe)   { try { _histListenerUnsubscribe();   } catch(_) {} _histListenerUnsubscribe   = null; }
  if (_notasListenerUnsubscribe)  { try { _notasListenerUnsubscribe();  } catch(_) {} _notasListenerUnsubscribe  = null; }
  if (_alunosListenerUnsubscribe) { try { _alunosListenerUnsubscribe(); } catch(_) {} _alunosListenerUnsubscribe = null; }
  if (_usersListenerUnsubscribe)  { try { _usersListenerUnsubscribe();  } catch(_) {} _usersListenerUnsubscribe  = null; }
  if (_usersPendentesUnsubscribe) { try { _usersPendentesUnsubscribe(); } catch(_) {} _usersPendentesUnsubscribe = null; }
  if (typeof _cfgListenerUnsubscribe !== 'undefined' && _cfgListenerUnsubscribe) { try { _cfgListenerUnsubscribe(); } catch(_){} _cfgListenerUnsubscribe = null; }
  // A instalação não utiliza listeners de licenciamento externo.

  // 2. Parar timers de polling
  if (_histPollingTimer)  { clearInterval(_histPollingTimer);  _histPollingTimer  = null; }
  if (_notasPollingTimer) { clearInterval(_notasPollingTimer); _notasPollingTimer = null; }

  // 2b. Parar o timer das notificações administrativas.
  if (_notifCheckTimer) { clearInterval(_notifCheckTimer); _notifCheckTimer = null; }

  // 3. Parar sync automático
  clearTimeout(autoSyncTimer);
  if (autoSyncInterval) { clearInterval(autoSyncInterval); autoSyncInterval = null; }

  // 4. Desligar rede do Supabase — fecha o WebSocket → zero leituras passivas
  if (SB && SB.db && SB.disableNetwork) {
    SB.disableNetwork(SB.db).catch(() => {});
  }

  console.log('[SGE] BD PAUSADA manualmente pelo utilizador — quota preservada.');
  _atualizarBotaoPausa();
  toast('⏸️ BD pausada. O sistema funciona offline. Nenhuma quota será consumida.', 'warning', 5000);

  const ss = document.getElementById('sync-status');
  if (ss) ss.innerHTML = '⏸️ <strong>BD pausada manualmente.</strong> Os dados estão seguros localmente. '
    + '<button onclick="_retomarSupabaseManual()" style="margin-left:8px;padding:2px 10px;border-radius:6px;border:1px solid var(--ac);background:transparent;color:var(--ac);cursor:pointer;font-size:11px">▶️ Retomar</button>';
}

async function _retomarSupabaseManual() {
  if (!SB || !isOnline) { toast('Sem ligação à internet. Verifique a sua rede.', 'warning'); return; }
  _sbManualPaused = false;
  try { localStorage.removeItem(window._sgeProjectStorageKey('sge_sb_manual_paused')); } catch(_) {}

  const ss = document.getElementById('sync-status');
  if (ss) ss.textContent = '🔄 A reconectar à BD...';

  try {
    // 1. Reactivar rede do SDK
    if (SB.enableNetwork) await SB.enableNetwork(SB.db);

    // 2. Limpar flags de quota excedida (utilizador pediu retoma explícita)
    _quotaExcedida = false;
    _quotaBackoffUntil = 0;

    // 3. Reactivar listeners e sync
    _iniciarListeners();
    iniciarAutoSyncPeriodico();

    // 3b. Reactivar watchers de notificação e polling
    iniciarVerificacaoNotificacoes();

    updateSBStatus('online');
    console.log('[SGE] BD RETOMADA manualmente pelo utilizador.');
    _atualizarBotaoPausa();
    toast('▶️ BD retomada. Sincronização automática reactivada.', 'success');
    if (ss) ss.textContent = '✅ BD activa.';
  } catch(e) {
    if (ss) ss.textContent = '❌ Erro ao retomar: ' + (e.message || e);
    toast('Erro ao retomar BD: ' + (e.message || e), 'error');
  }
}

function _atualizarBotaoPausa() {
  const btnPause  = document.getElementById('btn-fb-pause');
  const btnResume = document.getElementById('btn-fb-resume');
  const label     = document.getElementById('fb-pause-status-label');
  const pauseBar  = document.getElementById('quota-pause-bar-wrap');
  const pauseBarLbl = document.getElementById('quota-pause-bar-label');
  const paused = _sbManualPaused || _quotaExcedida;
  if (btnPause)  btnPause.style.display  = paused ? 'none' : '';
  if (btnResume) btnResume.style.display = paused ? ''     : 'none';
  if (label) {
    if (_sbManualPaused) {
      label.innerHTML = '⏸️ <strong style="color:#f59e0b">Pausado manualmente</strong> — sem consumo de quota.';
    } else if (_quotaExcedida) {
      label.innerHTML = '🔴 <strong style="color:#ef4444">Pausado (quota excedida)</strong> — aguarde ou retome manualmente.';
    } else {
      label.innerHTML = '✅ <strong style="color:#22c55e">Activo</strong> — sincronização em tempo real.';
    }
  }
  // Barra de pausa animada
  if (pauseBar) pauseBar.style.display = paused ? '' : 'none';
  if (pauseBarLbl) {
    if (_sbManualPaused) pauseBarLbl.textContent = '⏸ BD pausada — quota protegida a 100%';
    else if (_quotaExcedida) pauseBarLbl.textContent = '🔴 Quota excedida — BD bloqueada automaticamente';
  }
  // Actualizar contador de operações na fila
  _actualizarContadoresPausa();
}
// ══════════════════════════════════════════════════════════════════════════════

// ── Contadores de quota em tempo real no painel ────────────────────────────
// "Ops. enviadas" = operações reais gastas na BD hoje
// "Na fila"       = docs pendentes na _syncQueue (quota zero, aguardam retoma)
// "Quota poupada" = ops bloqueadas nesta sessão (não enviadas por pausa/quota excedida)
let _quotaOpsBlockedTotal = 0; // contador acumulado de sessão

function _actualizarContadoresPausa() {
  const elEnviadas = document.getElementById('quota-real-ops');
  const elFila     = document.getElementById('quota-blocked-ops');
  const elPoupada  = document.getElementById('quota-saved-ops');
  if (!elEnviadas) return;
  const opsEnviadas = typeof _quotaOpsToday === 'function' ? _quotaOpsToday() : 0;
  const emFila      = typeof _syncQueue !== 'undefined' ? _syncQueue.size : 0;
  elEnviadas.textContent = opsEnviadas.toLocaleString('pt-AO');
  elFila.textContent     = emFila.toLocaleString('pt-AO');
  elPoupada.textContent  = _quotaOpsBlockedTotal.toLocaleString('pt-AO');
  const pct = opsEnviadas / (_QUOTA_DAILY_MAX || 50000) * 100;
  elEnviadas.style.color = pct < 50 ? 'var(--ac2)' : pct < 80 ? '#f59e0b' : '#ef4444';
  elFila.style.color     = emFila > 0 ? '#f59e0b' : 'var(--tx3)';
  elPoupada.style.color  = _quotaOpsBlockedTotal > 0 ? '#22c55e' : 'var(--tx3)';
}

let _contadoresTimer = null;
function _iniciarTimerContadores() {
  if (_contadoresTimer) clearInterval(_contadoresTimer);
  _contadoresTimer = null;
  _actualizarContadoresPausa();
}
_iniciarTimerContadores();
// ──────────────────────────────────────────────────────────────────────────────

let _histListenerUnsubscribe = null;
let _histPollingTimer = null;
let _histPollingInterval = 5 * 60 * 1000; // verificar histórico de professores a cada 5 minutos

function _iniciarListenerHistoricoProfessores() {
  // O histórico é carregado do IndexedDB. Actualizações remotas só entram
  // através de ☁️ Sync, evitando consultas periódicas em segundo plano.
  if (_histPollingTimer) { clearInterval(_histPollingTimer); _histPollingTimer = null; }
  return;
}

async function _pollHistoricoProfessores() {
  if (!SB || !isOnline || _isQuotaExcedida()) return;
  try {
    const { db, collection, getDocs, query, where } = SB;
    // Usar getDocs com cache — só vai ao servidor se o cache estiver desactualizado
    const q = query(collection(db, 'historico'), where('origem', '==', 'professor'));
    const snap = await getDocs(q); // usa cache — NÃO consome quota de leitura de servidor
    let novos = 0;
    for (const d of snap.docs) {
      const data = d.data();
      const docId = data && data.id ? data.id : d.id;
      if (docId) {
        const existe = await dbGet('historico', docId);
        if (!existe) { await dbPut('historico', {...data, id: docId}); novos++; }
      }
    }
    if (novos > 0) {
      const tabHist = document.getElementById('tab-historico');
      if (tabHist && tabHist.classList.contains('active')) loadHistorico && loadHistorico();
    }
  } catch(e) {
    if (e && (e.code === 'resource-exhausted' || (e.message && e.message.includes('Quota')))) {
      _marcarQuotaExcedida('poll-historico');
    }
  }
}

// Listener em tempo real para NOTAS
let _notasListenerUnsubscribe = null;
let _notasPollingTimer = null;
let _notasPollingInterval = 5 * 60 * 1000; // fallback polling a cada 5 minutos

// FIX4: Listener de notas em TEMPO REAL via onSnapshot (Supabase Realtime)
// Reflecte imediatamente qualquer alteração feita directamente na BD ou por outros utilizadores.
// Delegado ao sge-sync.js — evitar duplicação de listeners
function _iniciarListenerNotasTempoReal() {
  // sge-sync.js gere este listener. Esta função é mantida por compatibilidade.
  if (window.SGESync && window.SGESync.estaActivo()) return;
}
async function _pollNotasTempoReal() {
  if (!SB || !isOnline || _isQuotaExcedida()) return;
  if (!S.ano) return;
  try {
    const { db, collection, getDocs, query, where } = SB;
    const q = query(collection(db, 'notas'), where('anoLectivo', '==', S.ano));
    const snap = await getDocs(q);
    let atualizadas = 0;
    for (const d of snap.docs) {
      const data = d.data();
      const docId = data && data.id ? data.id : d.id;
      if (!docId) continue;
      const local = await dbGet('notas', docId).catch(() => null);
      if (!local || (data._updatedAt || 0) > (local._updatedAt || 0)) {
        await dbPutRemote('notas', {...data, id: docId});
        atualizadas++;
      }
    }
    if (atualizadas > 0) {
      const tabsComNotas = ['minipautas', 'pautastrim', 'pautageral', 'conselho', 'boletim', 'estatistica', 'termos', 'certificados'];
      const activeTab = document.querySelector('.tab-pane.active');
      if (activeTab) {
        const tabId = activeTab.id.replace('tab-', '');
        if (tabsComNotas.includes(tabId)) {
          setTimeout(() => {
            if (tabId === 'minipautas') loadMP && loadMP();
            else if (tabId === 'pautastrim') loadPT && loadPT();
            else if (tabId === 'pautageral') loadPG && loadPG();
            else if (tabId === 'conselho') typeof loadConselho === 'function' && loadConselho();
            else if (tabId === 'boletim') loadBol && loadBol();
            else if (tabId === 'estatistica') loadHonra && loadHonra();
            else if (tabId === 'termos') loadTermos && loadTermos();
          }, 500);
        }
      }
    }
  } catch(e) {
    if (e && (e.code === 'resource-exhausted' || (e.message && e.message.includes('Quota')))) {
      _marcarQuotaExcedida('poll-notas');
    }
  }
}


function updateOnlineStatus() {
  // Não fazer fetch externo — dá CORS no mobile PWA.
  // Usar navigator.onLine mas conservadoramente (nunca marcar offline se houver dúvida).
  const wasOnline = isOnline;
  isOnline = navigator.onLine !== false; // só false se navigator explicitamente diz offline
  if (isOnline !== wasOnline) updateSBStatus(isOnline ? 'online' : 'offline');
  if (isOnline && !wasOnline && SB && window.__SGE_AUTO_LOGS_ENABLED !== false && _getAutoSyncInterval() > 0) {
    setTimeout(() => _executarVerificacaoAutoSync(true), 8000);
  }
}

function updateSBStatus(status) {
  const el = document.getElementById('sb-status');
  const txt = document.getElementById('sb-status-text');
  const dot = el ? el.querySelector('.sb-dot') : null;
  if (!el) return;
  el.className = 'offline';
  if (status === 'online') {
    el.className = 'online';
    if (txt) txt.textContent = 'Online · Supabase';
    if (dot) dot.classList.remove('pulse');
  } else if (status === 'syncing') {
    el.className = 'syncing';
    if (txt) txt.textContent = 'A sincronizar...';
    if (dot) dot.classList.add('pulse');
  } else {
    el.className = 'offline';
    // Estado offline contínuo apenas pela luz vermelha, sem texto fixo.
    if (txt) txt.textContent = '';
    if (dot) dot.classList.remove('pulse');
    const syncNotice = document.getElementById('sync-status');
    if (syncNotice) syncNotice.textContent = '';
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SISTEMA DE SYNC ROBUSTO — escrita imediata + queue persistente + retry
// ═══════════════════════════════════════════════════════════════════════════


// ══════════════════════════════════════════════════════════════════════════════
// MOTOR DE SYNC — arquitectura fire-and-forget + reconciliação periódica
//
// PORQUÊ fire-and-forget:
//   O Supabase escreve no IndexedDB local de forma
//   SÍNCRONA e só resolve o Promise quando o SERVIDOR confirmar. Se o servidor
//   estiver lento/instável (mas navigator.onLine=true), o await fica pendurado
//   permanente. Os dados estão seguros no cache local do Supabase; o SDK
//   faz retry automático quando a ligação estabilizar.
//   → Chamamos setDoc() SEM await. Guardamos o resultado numa Promise à parte
//     que resolvemos nós mesmos após o write local (não esperamos pelo servidor).
// ══════════════════════════════════════════════════════════════════════════════

// ─── Verificação real de conectividade BD (probe com timeout 5s) ────────
let _fbReallyOnline = null;   // null=desconhecido, true=ok, false=sem server
let _fbProbeTimer   = null;

async function _probeFbConnectivity() {
  if (!SB) return false;
  clearTimeout(_fbProbeTimer);
  try {
    const { db, doc: _doc, collection: _col, getDocsFromServer } = SB;
    const probe = getDocsFromServer(_col(db, 'cfg'));
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('probe-timeout')), 5000));
    await Promise.race([probe, timeout]);
    _fbReallyOnline = true;
  } catch(e) {
    _fbReallyOnline = (e.message !== 'probe-timeout') && !(e.message || '').includes('unavailable');
  }
  return _fbReallyOnline;
}

// ─── Escrita fire-and-forget: não espera confirmação do servidor ──────────────
// Devolve imediatamente após write local. Erros de servidor são
// capturados em background e logados, mas não bloqueiam a UI.
// CONTROLO DE QUOTA: se pausado ou quota excedida, NÃO envia ao servidor.
// ─── Semáforo de concorrência para escritas no Supabase ──────────────────────
// Limita o nº de pedidos HTTP simultâneos para evitar ERR_INSUFFICIENT_RESOURCES
const _SB_MAX_CONCURRENT = 4; // máximo de setDoc em paralelo
let _fbConcurrentCount = 0;
const _fbWriteQueue = []; // fila de espera: [{col,id,data}]

function _fbDrainWriteQueue() {
  while (_fbWriteQueue.length > 0 && _fbConcurrentCount < _SB_MAX_CONCURRENT) {
    const next = _fbWriteQueue.shift();
    _fbDoWrite(next.col, next.id, next.data);
  }
}

function _fbDoWrite(col, id, data) {
  const { db, doc: _doc, collection: _col, setDoc } = SB;
  _fbConcurrentCount++;
  setDoc(_doc(_col(db, col), id), data).catch(err => {
    if (err && (err.code === 'resource-exhausted' || (err.message || '').includes('Quota'))) {
      _marcarQuotaExcedida('_fbWriteLocal:' + col);
    } else if (!(err.message || '').includes('offline') && !(err.message || '').includes('unavailable') && !(err.message || '').includes('fetch')) {
      console.warn('[fbWrite] Erro server ' + col + '/' + id + ':', err.message || err);
    } else if (String(err && err.code || '') === '42501' &&
               /Administrador VIP/i.test(String(err && err.message || ''))) {
      // Uma alteração do controlo VIP entre o preflight e o write não pode
      // perder o registo pendente: repor a marca na IndexedDB e re-enfileirar.
      _syncQueue.set(col + '/' + id, { col, id, data });
      dbGet(col, id).then(local => {
        if (!local || typeof local !== 'object') return;
        local._syncPending = true;
        return dbPutSafe(col, local);
      }).catch(() => {});
    } else if ((err.message || '').includes('fetch') || (err.message || '').includes('ERR_INSUFFICIENT')) {
      // Re-enfileirar para tentar mais tarde
      _syncQueue.set(col + '/' + id, { col, id, data });
    }
  }).finally(() => {
    _fbConcurrentCount--;
    _fbDrainWriteQueue();
  });
}

function _fbWriteLocal(col, id, data) {
  if (!SB) return;
  // ── BLOQUEIO DE QUOTA: nunca gastar quota se pausado ou quota excedida ──
  if (_sbManualPaused || _isQuotaExcedida()) {
    _syncQueue.set(col + '/' + id, { col, id, data });
    if (typeof _quotaOpsBlockedTotal !== 'undefined') _quotaOpsBlockedTotal++;
    console.log('[fbWrite] BLOQUEADO (pausa/quota) — enfileirado localmente:', col + '/' + id);
    return;
  }
  const clean = cleanSupabaseData(data);
  if (Array.isArray(clean) || !clean || typeof clean !== 'object') {
    console.warn('[fbWrite] Dado inválido ignorado:', col + '/' + id);
    return;
  }
  // Usar fila de concorrência limitada para evitar ERR_INSUFFICIENT_RESOURCES
  if (_fbConcurrentCount < _SB_MAX_CONCURRENT) {
    _fbDoWrite(col, id, clean);
  } else {
    _fbWriteQueue.push({ col, id, data: clean });
  }
}

// Comparação determinística para as filas legadas (comunicados e conversas).
function _autoSyncComparableValue(value) {
  if (Array.isArray(value)) return value.map(_autoSyncComparableValue);
  if (!value || typeof value !== 'object') return value;
  const ignored = new Set(['_syncPending', '_updatedAt', 'updatedAt', 'updated_at']);
  const result = {};
  Object.keys(value).filter(key => !ignored.has(key)).sort().forEach(key => {
    result[key] = _autoSyncComparableValue(value[key]);
  });
  return result;
}
function _autoSyncRecordsEqual(local, remote) {
  try {
    return JSON.stringify(_autoSyncComparableValue(local)) === JSON.stringify(_autoSyncComparableValue(remote));
  } catch (_) { return false; }
}

// ─── flushSyncQueue ────────────────────────────────────────────────────────────
let _flushInProgress = false;
async function flushSyncQueue(silent, incluirHistorico) {
  if (!SB) return;
  if (_isQuotaExcedida()) return;
  if (_flushInProgress) return;
  if (_syncQueue.size === 0) {
    if (!silent) await _syncAllUnsyncedDocs(false, false);
    return;
  }

  _flushInProgress = true;
  const ss = document.getElementById('sync-status');
  const items = [..._syncQueue.values()];
  let paraEnviar = incluirHistorico ? items : items.filter(x => x.col !== 'historico');

  if (paraEnviar.length === 0) {
    _flushInProgress = false;
    if (ss) ss.textContent = '✅ Tudo actualizado – ' + new Date().toLocaleTimeString('pt-AO');
    updateSBStatus(isOnline ? 'online' : 'offline');
    return;
  }

  try {
    // Validar no servidor antes de consultar documentos da fila. Em caso de
    // bloqueio, a fila em memória permanece intacta e não há GETs remotos.
    const client = SB.db && SB.db._supabaseClient;
    if (!client || typeof client.rpc !== 'function') {
      if (ss) ss.textContent = '⚠️ Não foi possível validar a permissão de sincronização. A fila foi preservada.';
      return;
    }
    const blockedCollections = new Set();
    const preflight = async (operation, collection) => {
      const pending = paraEnviar.filter(item => item.col === collection);
      if (!pending.length) return;
      let permissionError = null;
      try {
        const result = await client.rpc('sge_check_log_operation', { p_operation: operation });
        permissionError = result && result.error;
      } catch (error) {
        permissionError = error;
      }
      if (permissionError) blockedCollections.add(collection);
    };
    await preflight('notes_write', 'notas');
    await preflight('audit_log_write', 'historico');
    const dataCollections = [...new Set(paraEnviar.filter(item => item.col !== 'notas' && item.col !== 'historico').map(item => item.col))];
    if (dataCollections.length) {
      let permissionError = null;
      try {
        const result = await client.rpc('sge_check_log_operation', { p_operation: 'data_sync_write' });
        permissionError = result && result.error;
      } catch (error) {
        permissionError = error;
      }
      if (permissionError) dataCollections.forEach(collection => blockedCollections.add(collection));
    }
    const blockedCount = paraEnviar.filter(item => blockedCollections.has(item.col)).length;
    paraEnviar = paraEnviar.filter(item => !blockedCollections.has(item.col));
    if (!paraEnviar.length) {
      if (ss) ss.textContent = '⛔ Envio bloqueado pelo Admin VIP. As alterações continuam guardadas localmente.';
      return;
    }

    // Consultar apenas os documentos que estão efectivamente na fila.
    // Se a leitura falhar, não arriscar uma escrita cega nem limpar a fila.
    const diferentes = [];
    for (const item of paraEnviar) {
      const ref = SB.doc(SB.collection(SB.db, item.col), String(item.id));
      const snap = await SB.getDoc(ref);
      const remoto = snap && snap.exists && snap.exists() ? snap.data() : null;
      const key = item.col + '/' + item.id;
      if (remoto && _autoSyncRecordsEqual(item.data, remoto)) {
        if (_syncQueue.get(key) === item) _syncQueue.delete(key);
        continue;
      }
      diferentes.push(item);
    }
    paraEnviar = diferentes;
    if (paraEnviar.length === 0) {
      if (ss) ss.textContent = '✅ Comparação concluída — não existem diferenças para enviar.';
      updateSBStatus(isOnline ? 'online' : 'offline');
      return;
    }

    // ── writeBatch: 1 upsert por colecção em vez de 1 setDoc por doc ─────────
    const useBatch = typeof SB.writeBatch === 'function';

    if (useBatch) {
      const batch = SB.writeBatch();
      const batchItems = [];
      for (const item of paraEnviar) {
        if (_isQuotaExcedida()) break;
        const clean = cleanSupabaseData(item.data);
        if (!clean || typeof clean !== 'object' || Array.isArray(clean)) continue;
        batch.set({ col: item.col, id: item.id, _isDocRef: true }, clean);
        batchItems.push(item);
      }
      if (batchItems.length) await batch.commit();
      for (const item of batchItems) {
        const key = item.col + '/' + item.id;
        if (_syncQueue.get(key) === item) _syncQueue.delete(key);
      }
      if (batchItems.length) _quotaAddOps(batchItems.length);
    } else {
      // Fallback: comportamento anterior (paralelo por colecção via Promise.all)
      const porColeccao = new Map();
      for (const item of paraEnviar) {
        if (!porColeccao.has(item.col)) porColeccao.set(item.col, []);
        porColeccao.get(item.col).push(item);
      }
      const promises = [];
      for (const [, colItems] of porColeccao) {
        if (_isQuotaExcedida()) break;
        const p = (async () => {
          for (const item of colItems) {
            if (_isQuotaExcedida()) break;
            try {
              _fbWriteLocal(item.col, item.id, item.data);
              const key = item.col + '/' + item.id;
              if (_syncQueue.get(key) === item) _syncQueue.delete(key);
              _quotaAddOps(1);
            } catch(e) {
              console.warn('[sync] Erro ao enfileirar', item.col + '/' + item.id, e.message || e);
            }
          }
        })();
        promises.push(p);
      }
      await Promise.all(promises);
    }

    const enviados = paraEnviar.filter(item => !_syncQueue.has(item.col + '/' + item.id)).length;
    const colsEnviadas = new Set(paraEnviar.map(i => i.col)).size;
    const hora = new Date().toLocaleTimeString('pt-AO');
    setLastSyncAt(Date.now());
    const blockedLabel = blockedCount ? ', ' + blockedCount + ' pendente(s) bloqueado(s) pelo Admin VIP' : '';
    if (ss) ss.textContent = '✅ Guardado (' + enviados + ' docs, ' + colsEnviadas + ' colecção' + (colsEnviadas !== 1 ? 'ões' : '') + blockedLabel + ') – ' + hora;
    if (!silent) toast('✅ ' + enviados + ' documento(s) guardados' + blockedLabel + '!', 'success');
    console.log('[sync] flushSyncQueue: ' + enviados + ' docs em ' + colsEnviadas + ' colecções' + (useBatch ? ' (writeBatch)' : ' (fallback paralelo)') + '.');
  } catch(e) {
    console.error('[sync] flushSyncQueue erro:', e);
    if (!silent) toast('Erro interno no sync: ' + (e.message || e), 'error');
  } finally {
    _flushInProgress = false;
    updateSBStatus(isOnline ? 'online' : 'offline');
  }
}

// ─── _syncAllUnsyncedDocs ──────────────────────────────────────────────────────
// Reconciliação completa: percorre TODA a base local procurando _syncPending:true.
// Chamado pelo botão manual ☁️ e startup.
// NÃO chamado pelo autoSync para evitar varrer centenas de docs desnecessariamente.
async function _syncAllUnsyncedDocs(silent, incluirHistorico) {
  if (!SB || !isOnline) return;
  if (_isQuotaExcedida()) return;
  const ss = document.getElementById('sync-status');
  try {
    const now = Date.now();
    const changed = [];

    // OPT-1/5: varrer via índice de ano (evita carregar todos os anos)
    // allAlunos: todos os anos são necessários para o sync completo, mas notas só do ano activo
    const allAlunos = (await dbAll('alunos')).filter(a => a && !Array.isArray(a) && a.id);
    const allNotas  = (await dbAll('notas')).filter(n => n && !Array.isArray(n) && typeof n === 'object' && typeof n.id === 'string');
    const allUsers  = (await dbAll('users')).filter(u => u && (u.status === 'approved' || u.status === 'pending'));
    const cfg       = await dbGet('cfg', 'main');

    allAlunos.forEach(a => { if (a._syncPending) changed.push({col:'alunos',id:a.id,data:a}); });
    allNotas.forEach(n  => { if (n._syncPending) changed.push({col:'notas', id:n.id,data:n}); });
    allUsers.forEach(u  => { if (u._syncPending) changed.push({col:'users', id:u.id,data:u}); });
    if (cfg && !Array.isArray(cfg) && typeof cfg === 'object' && cfg._syncPending) changed.push({col:'cfg',id:'main',data:cfg});

    if (incluirHistorico) {
      const allHist = await dbAll('historico');
      allHist.forEach(h => { if (h && h._syncPending) changed.push({col:'historico',id:h.id,data:h}); });
    }

    // Adicionar também o que está na _syncQueue em memória (não tem flag IDB ainda)
    _syncQueue.forEach((item) => {
      const key = item.col + '/' + item.id;
      const jaConta = changed.find(c => c.col === item.col && c.id === item.id);
      if (!jaConta) changed.push(item);
    });

    if (changed.length === 0) {
      if (ss) ss.textContent = '✅ Tudo actualizado – ' + new Date().toLocaleTimeString('pt-AO');
      updateSBStatus('online');
      if (!silent) toast('Tudo sincronizado — sem alterações pendentes.', 'success');
      return;
    }

    // Autorizar cada grupo antes de qualquer GET remoto. Os registos
    // bloqueados continuam na IndexedDB/_syncQueue para retoma posterior.
    const blockedCollections = new Set();
    const preflight = async (operation, collections) => {
      if (!collections.length) return;
      const client = SB.db && SB.db._supabaseClient;
      let permissionError = null;
      if (!client || typeof client.rpc !== 'function') {
        permissionError = new Error('Verificação de permissões de sincronização indisponível.');
      } else {
        try {
          const result = await client.rpc('sge_check_log_operation', { p_operation: operation });
          permissionError = result && result.error;
        } catch (error) {
          permissionError = error;
        }
      }
      if (permissionError) collections.forEach(collection => blockedCollections.add(collection));
    };
    await preflight('notes_write', changed.some(item => item.col === 'notas') ? ['notas'] : []);
    await preflight('audit_log_write', changed.some(item => item.col === 'historico') ? ['historico'] : []);
    await preflight('data_sync_write', [...new Set(changed.filter(item => item.col !== 'notas' && item.col !== 'historico').map(item => item.col))]);
    const changedAllowed = changed.filter(item => !blockedCollections.has(item.col));
    const blockedCount = changed.length - changedAllowed.length;
    if (!changedAllowed.length) {
      if (ss) ss.textContent = '⛔ Sincronização bloqueada pelo Admin VIP. Os registos continuam guardados localmente.';
      updateSBStatus('online');
      return;
    }

    if (ss) ss.textContent = '🔄 A sincronizar ' + changedAllowed.length + ' doc(s)...';
    updateSBStatus('syncing');

    let total = 0;
    for (let i = 0; i < changedAllowed.length; i++) {
      if (_isQuotaExcedida()) break;
      const item = changedAllowed[i];
      try {
        if (ss && i % 20 === 0) ss.textContent = '🔄 A reconciliar ' + (i+1) + '/' + changedAllowed.length + '...';
        // Verificar se já existe no servidor antes de enviar (dedup silencioso)
        let jaExisteNoBD = false;
        try {
          if (SB.getDoc && SB.doc && SB.collection && SB.db) {
            const snap = await SB.getDoc(SB.doc(SB.collection(SB.db, item.col), item.id));
            jaExisteNoBD = snap && (typeof snap.exists === 'function' ? snap.exists() : !!snap.exists);
          }
        } catch(_e) { jaExisteNoBD = false; }

        _syncQueue.delete(item.col + '/' + item.id);
        if (!jaExisteNoBD) {
          _fbWriteLocal(item.col, item.id, item.data); // fire-and-forget
          _quotaAddOps(1);
          total++;
        }
        // Pausa a cada 20 docs para não sobrecarregar o Supabase
        if (i > 0 && i % 20 === 0) await new Promise(r => setTimeout(r, 300));
        // Limpar _syncPending no IDB em background
        if (item.data && item.data._syncPending) {
          dbGet(item.col, item.id).then(fresh => {
            if (fresh && fresh._syncPending) { delete fresh._syncPending; dbPut(item.col, fresh); }
          }).catch(() => {});
        }
      } catch(e) {
        console.warn('[sync] Erro reconciliação', item.col+'/'+item.id+':', e.message || e);
      }
    }
    const falhas = 0;
    setLastSyncAt(now);
    const bloqueadosLabel = blockedCount ? ', ' + blockedCount + ' pendente(s) bloqueado(s) pelo Admin VIP' : '';
    if (ss) ss.textContent = '✅ Sincronizado (' + total + ' docs' + (falhas ? ', ' + falhas + ' falhas' : '') + bloqueadosLabel + ') – ' + new Date().toLocaleTimeString('pt-AO');
    if (!silent) toast('✅ ' + total + ' documento(s) sincronizados' + (falhas ? ' (' + falhas + ' falharam)' : '') + bloqueadosLabel + '!', 'success');
  } catch(e) {
    if (e && (e.code === 'resource-exhausted' || (e.message && e.message.includes('Quota')))) {
      _marcarQuotaExcedida('_syncAllUnsyncedDocs');
      if (!silent) toast('⚠️ Quota esgotada durante sincronização.', 'warning');
    } else {
      console.error('[_syncAllUnsyncedDocs] Erro:', e);
      if (ss) ss.textContent = '❌ Erro: ' + (e.message || e);
      if (!silent) toast('Erro na sincronização: ' + (e.message || e), 'error');
    }
  } finally {
    updateSBStatus(isOnline ? 'online' : 'offline');
  }
}

// A sincronização automática verifica diferenças; não envia dados intactos.
let _autoSyncRunPromise = null;
let _lastAutoSyncRunAt = 0;

function scheduleAutoSync() {
  if (window.__SGE_AUTO_LOGS_ENABLED === false || _getAutoSyncInterval() <= 0) return;
  window.__SGE_AUTO_SYNC_DIRTY = true;
}

let _manualSyncInProgress = false;

async function _executarVerificacaoAutoSync(forcar) {
  const interval = _getAutoSyncInterval();
  if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
  if (!interval || !SB || !currentUser || !isOnline || _isQuotaExcedida() || _sbManualPaused) return;
  if (_manualSyncInProgress) return;
  if (_autoSyncRunPromise) return _autoSyncRunPromise;
  if (!forcar && _lastAutoSyncRunAt && Date.now() - _lastAutoSyncRunAt < interval) return;

  _autoSyncRunPromise = (async () => {
    try {
      const service = window.SGESync;
      if (!service || typeof service.sincronizarTudo !== 'function') return;
      const envio = await service.sincronizarTudo({ silent: true, pendingOnly: true });
      if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
      if (envio && (envio.falhas || envio.offline || envio.blocked)) {
        console.warn('[SGE-AUTO-SYNC] Alterações locais não confirmadas; serão preservadas para nova tentativa.');
        return;
      }
      const temFilaAutomatica = [..._syncQueue.values()].some(item => item.col !== 'historico');
      if (temFilaAutomatica) await flushSyncQueue(true);
      if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
      if ([..._syncQueue.values()].some(item => item.col !== 'historico')) return;

      if (typeof service.sincronizarAgora !== 'function') return;
      let recebido = await service.sincronizarAgora({ auto: true, force: true });
      if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
      if (recebido && recebido.requiresBootstrap) {
        if (window.__SGE_AUTO_LOGS_ENABLED === false) return;
        recebido = await service.sincronizarAgora({ auto: true, force: true });
      }
      if (!recebido || recebido.ok !== true) return;
      _lastAutoSyncRunAt = Date.now();
      window.__SGE_AUTO_SYNC_DIRTY = false;
    } catch (error) {
      console.warn('[SGE-AUTO-SYNC] Verificação automática adiada:', error && (error.message || error));
    } finally {
      _autoSyncRunPromise = null;
    }
  })();
  return _autoSyncRunPromise;
}

function iniciarAutoSyncPeriodico() {
  if (autoSyncInterval) clearInterval(autoSyncInterval);
  autoSyncInterval = null;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = null;

  const interval = _getAutoSyncInterval();
  if (window.__SGE_AUTO_LOGS_ENABLED === false) {
    console.log('⏸️ Automação Supabase suspensa pelo Admin VIP; Sync manual continua disponível.');
    _atualizarStatusAutoSync();
    return;
  }
  if (interval === 0) {
    console.log('🚫 Sincronização automática desligada; a sincronização manual continua disponível.');
    _atualizarStatusAutoSync();
    return;
  }
  autoSyncInterval = setInterval(() => _executarVerificacaoAutoSync(false), interval);
  console.log('🔄 Verificação comparativa automática: a cada ' + (interval/60000) + ' minuto(s).');
  _atualizarStatusAutoSync();
}

function _getAutoSyncInterval() {
  const allowed = [300000, 1800000, 3600000, 86400000, 0];
  let value = 0;
  try { value = Number(localStorage.getItem('sge_autosync_interval') || 0); } catch(_) {}
  return allowed.includes(value) ? value : 0;
}

function _setAutoSyncInterval(ms) {
  const allowed = [300000, 1800000, 3600000, 86400000, 0];
  const value = Number(ms);
  try { localStorage.setItem('sge_autosync_interval', String(allowed.includes(value) ? value : 0)); } catch(_) {}
}

function _atualizarStatusAutoSync() {
  const el = document.getElementById('autosync-status');
  if (!el) return;
  const v = _getAutoSyncInterval();
  const qHoje = (typeof _quotaOpsToday === 'function') ? _quotaOpsToday() : 0;
  if (window.__SGE_AUTO_LOGS_ENABLED === false) {
    el.innerHTML = '⏸️ <strong>Suspensa pelo Admin VIP</strong> — as operações automáticas de rede estão paradas. A sincronização manual continua disponível.';
    const sel = document.getElementById('d-autosync-interval');
    if (sel) sel.value = String(v);
    return;
  }
  if (v === 0) {
    el.innerHTML = '🚫 <strong>Desligada</strong> — sem verificações periódicas nem envios automáticos. '
      + 'Os dados remotos são actualizados apenas através de ☁️ Sync.';
  } else {
    const labels = {300000:'5 minutos',1800000:'30 minutos',3600000:'1 hora',86400000:'24 horas'};
    const label = labels[v] || Math.round(v/60000)+' min';
    el.innerHTML = '✅ <strong>Activa</strong> — compara os dados a cada <strong>'+label+'</strong> '
      + 'e só envia diferenças. <span style="color:var(--tx3);font-size:10px">Quota hoje: <strong>'+qHoje+'</strong> operações.</span>';
  }
  const sel = document.getElementById('d-autosync-interval');
  if (sel) sel.value = String(v);
}

window.addEventListener('sge-automatic-logs-changed', () => {
  iniciarAutoSyncPeriodico();
  _atualizarStatusAutoSync();
});

// Função auxiliar para marcar docs pendentes
async function _marcarDocsPendentes() {
  if (!DB) return;
  try {
    const service = window.SGESync;
    if (service && typeof service.carregarPendentes === 'function') {
      await service.carregarPendentes();
    }
  } catch(e) {
    console.warn('Erro ao marcar docs pendentes:', e);
  }
}

// syncToSupabase — botão manual ☁️ Sync: envia dados novos E recebe dados novos (bidirecional com dedup)
async function _syncToSupabaseManual(silent) {
  // Sync manual único para desktop e mobile: primeiro receber dados remotos,
  // depois enviar/reconciliar alterações locais pendentes.
  if (!SB) {
    if (!silent) toast('Supabase ainda não está inicializado. Recarregue o sistema e tente novamente.', 'warning', 5000);
    return;
  }
  if (_isQuotaExcedida()) {
    if (!silent) toast('⚠️ Quota excedida. Verifique o painel de sincronização.', 'warning', 5000);
    return;
  }
  if (window._isSupabaseManualPaused && window._isSupabaseManualPaused()) {
    if (!silent) toast('⏸️ A sincronização está pausada nas definições do Supabase.', 'warning', 5000);
    return;
  }

  const ss = document.getElementById('sync-status');
  updateSBStatus('syncing');
  if (ss) ss.textContent = '🔄 A receber e sincronizar dados...';

  try {
    // 1. Persistir localmente a auditoria pendente. O envio ocorre apenas
    // nesta acção explícita.
    await _flushLogQueue();

    // 2. Preparar os dois sentidos da sincronização manual.
    const service = window.SGESync;
    if (!service || typeof service.sincronizarAgora !== 'function' ||
        typeof service.sincronizarTudo !== 'function') {
      throw new Error('O serviço de sincronização manual não está disponível.');
    }
    const isTeacherSync = !!(currentUser && currentUser.role === 'teacher');
    const receberDadosRemotos = async () => {
      let recebido = null;
      const maxLotes = 8;
      const espera = ms => new Promise(resolve => setTimeout(resolve, ms));
      const isTransient = error => {
        const message = String(error && (error.message || error) || '').toLowerCase();
        const code = String(error && error.code || '').toLowerCase();
        const statusValue = error && (error.status ?? (error.context && error.context.status));
        const status = statusValue === undefined || statusValue === null ? NaN : Number(statusValue);
        if (code === '42501' || status === 401 || status === 403) return false;
        return navigator.onLine === false ||
          /failed to fetch|fetch failed|network|timeout|timed out|temporar|connection|load failed|gateway|service unavailable|aborterror/i.test(message) ||
          ['network_error','timeout','aborterror','econnreset','enotfound','etimedout'].includes(code) ||
          [0,408,425,429,500,502,503,504].includes(status);
      };

      // Repetir apenas falhas de transporte; 401/403/42501 e restantes erros
      // de autorização nunca são contornados nem repetidos como se fossem rede.
      const sincronizarRemotoComRetry = async force => {
        for (let tentativa = 0; tentativa < 5; tentativa++) {
          try {
            const resultado = await service.sincronizarAgora({ manual: true, force: force === true || tentativa > 0 });
            if (resultado && resultado.reason === 'sync-in-progress' && tentativa < 4) {
              if (ss) ss.textContent = '☁️ Outra sincronização está a terminar. A aguardar…';
              await espera(500 + tentativa * 500);
              continue;
            }
            return resultado;
          } catch (error) {
            if (!isTransient(error) || tentativa >= 2) throw error;
            if (ss) ss.textContent = '☁️ Ligação instável. A tentar novamente (' + (tentativa + 2) + '/3)…';
            await espera(700 * Math.pow(2, tentativa));
          }
        }
        throw new Error('Não foi possível concluir a recepção remota.');
      };

      recebido = await sincronizarRemotoComRetry(false);
      if (recebido && recebido.requiresBootstrap) {
        recebido = await sincronizarRemotoComRetry(true);
      }

      // O histórico incremental pode exceder o limite seguro por lote. Drenar
      // automaticamente os lotes seguintes nesta mesma acção, sem exigir vários
      // cliques no botão Sync. O cursor é confirmado pelo motor após cada lote.
      let lote = 0;
      while (recebido && recebido.partial && recebido.reason === 'change-log-backlog' && lote < maxLotes) {
        lote++;
        if (ss) ss.textContent = '☁️ A receber alterações restantes (' + lote + '/' + maxLotes + ')…';
        recebido = await sincronizarRemotoComRetry(true);
      }

      if (!recebido || recebido.ok !== true) {
        const reason = recebido && recebido.reason === 'offline-or-unavailable'
          ? 'Não foi possível estabelecer ligação ao Supabase. Os dados já enviados foram preservados.'
          : recebido && recebido.reason === 'sync-in-progress'
            ? 'Já existe uma sincronização em curso.'
            : recebido && recebido.blocked
              ? 'A validação de segurança não foi concluída. A sincronização ficou pendente e será repetida quando o servidor responder.'
              : recebido && recebido.reason === 'change-log-backlog'
                ? 'Ainda existem alterações remotas por receber. Os dados já processados foram guardados; volte a sincronizar quando terminar a recepção actual.'
                : 'A recepção dos dados remotos não foi concluída.';
        throw new Error(reason);
      }
      return recebido;
    };

    // Professores recebem primeiro o âmbito actualizado do servidor. Isto permite
    // aplicar alterações de classe/turma e remover filas de escrita que deixaram
    // de estar autorizadas antes de tentar reenviá-las.
    if (isTeacherSync) await receberDadosRemotos();

    // O Admin VIP pode ter alunos antigos no IndexedDB que nunca entraram
    // na sync_queue (por exemplo, dados locais anteriores à migração Supabase).
    // Reconciliar todos os alunos locais por ID antes do envio incremental:
    // os já existentes e iguais não são reenviados; os ausentes são criados;
    // versões remotas mais recentes continuam a prevalecer.
    const isVipAdminSync = !!(currentUser && currentUser.role === 'admin' && isVip === true);
    if (isVipAdminSync) {
      const alunosLocais = await service.sincronizarTudo({ silent: true, stores: ['alunos'] });
      if (alunosLocais && (alunosLocais.falhas || alunosLocais.offline || alunosLocais.blocked)) {
        throw new Error('Não foi possível reconciliar os alunos existentes no IndexedDB com a base Supabase. Os dados locais foram preservados.');
      }
    }

    // 3. Enviar alterações locais pendentes; notas têm prioridade.
    const resultado = await service.sincronizarTudo({ silent: true, pendingOnly: true });
    const falhasEnvio = resultado && Array.isArray(resultado.falhasDetalhe) ? resultado.falhasDetalhe : [];
    const numeroFalhasEnvio = Number(resultado && resultado.falhas || 0);
    if (resultado && (numeroFalhasEnvio > 0 || resultado.offline || resultado.blocked)) {
      const erros = falhasEnvio.map(item => item && item.error).filter(Boolean);
      const semPermissao = erros.some(error => {
        const code = String(error && error.code || '');
        const status = Number(error && (error.status ?? (error.context && error.context.status)));
        const message = String(error && (error.message || error) || '');
        return code === '42501' || status === 401 || status === 403 ||
          /permission denied|not authorised|not authorized|não autorizado|não activa|não activa|perfil não autorizado|operação temporariamente indisponível/i.test(message);
      });
      const detalhe = falhasEnvio.slice(0, 3).map(item => {
        const tabela = String(item && item.table || 'operação');
        const mensagem = String(item && item.error && (item.error.message || item.error) || 'não confirmada');
        return tabela + ': ' + mensagem;
      }).join(' · ');
      if (semPermissao) {
        throw new Error('A conta não tem permissão para enviar uma ou mais alterações (' + detalhe + '). Os dados continuam guardados neste dispositivo; o Administrador deve rever as permissões desta operação.');
      }
      if (falhasEnvio.length) {
        throw new Error('Algumas alterações continuam pendentes (' + detalhe + '). Foram preservadas e poderão ser reenviadas.');
      }
      throw new Error('A sincronização não pôde concluir a validação de segurança ou da ligação. Os dados locais foram preservados.');
    }

    // 4. Preservar o envio da fila legada (comunicados/conversas, etc.).
    if (_syncQueue.size) {
      await flushSyncQueue(true, true);
      if (_syncQueue.size) throw new Error('Há registos na fila que não puderam ser confirmados no Supabase.');
    }

    // Administradores mantêm a ordem anterior; professores já receberam primeiro
    // para que a cache e as permissões estejam actualizadas antes do envio.
    if (!isTeacherSync) await receberDadosRemotos();
    try {
      localStorage.setItem(window._sgeProjectStorageKey('sge_sync_secondary_check'), String(Date.now()));
      const historyUserId = String(currentUser && currentUser.id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
      if (historyUserId) localStorage.setItem(window._sgeProjectStorageKey('sge_academic_history_sync_generation') + ':' + historyUserId, String(Date.now()));
    } catch(_) {}
    const pendentes = typeof service.flushPendentes === 'function'
      ? await service.flushPendentes(true) : null;
    const falhasPendentes = Number(pendentes && pendentes.alteracoes &&
      pendentes.alteracoes.falhas ? pendentes.alteracoes.falhas.length : 0);
    if (falhasPendentes) {
      throw new Error(falhasPendentes + ' operação(ões) continuam pendentes de envio.');
    }

    if (ss) ss.textContent = '✅ Sincronização completa — ' +
      new Date().toLocaleTimeString('pt-AO');
    if (!silent) toast('✅ Sincronização concluída. Os dados locais e remotos foram reconciliados.', 'success', 5000);

    // Actualizar imediatamente a vista activa com os dados acabados de receber.
    const active = document.querySelector('.tab-pane.active');
    const tabId = active ? active.id.replace('tab-', '') : '';
    const reload = {
      dashboard: 'loadDash', alunos: 'loadAlunos', minipautas: 'loadMP',
      pautastrim: 'loadPT', pautageral: 'loadPG', estatistica: 'loadEst',
      boletim: 'loadBol', users: 'loadUsers'
    };
    if (reload[tabId] && typeof window[reload[tabId]] === 'function') {
      await window[reload[tabId]]();
    }
  } catch(e) {
    console.error('[syncToSupabase] Erro:', e);
    if (ss) ss.textContent = '⚠️ Sincronização incompleta: ' + (e.message || e);
    if (!silent) toast('⚠️ Sincronização incompleta: ' + (e.message || e), 'warning', 5000);
  } finally {
    updateSBStatus(isOnline ? 'online' : 'offline');
  }
}

async function syncToSupabase(silent) {
  // Um clique explícito em ☁️ Sync deve consultar o servidor imediatamente,
  // independentemente do intervalo ou do estado da sincronização automática.
  if (_manualSyncInProgress) return;
  _manualSyncInProgress = true;
  try {
    return await _syncToSupabaseManual(silent);
  } finally {
    _manualSyncInProgress = false;
  }
}

async function dbPutSafe(store, obj) {
  return new Promise((res) => {
    try {
      const t = DB.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      const r = s.put(obj);
      r.onsuccess = () => res(true);
      r.onerror = () => {
        console.warn('dbPutSafe: escrita local rejeitada em', store, obj.id, r.error?.name || '', r.error?.message || '');
        res(false);
      };
    } catch(e) {
      console.warn('dbPutSafe: falha ao abrir transacção',store,e.message||e);
      res(false);
    }
  });
}

// Perfis remotos: elimina apenas a cópia local antiga do mesmo e-mail.
// A conta com createdAt mais recente é a identidade canónica do Supabase Auth.
async function _sgeUpsertRemoteUser(obj) {
  if(!obj||!obj.id)return false;
  const email=String(obj.email||'').trim().toLowerCase();
  if(!email)return dbPutSafe('users',obj);
  return new Promise(resolve=>{
    try{
      const tx=DB.transaction('users','readwrite'),store=tx.objectStore('users'),req=store.getAll();
      let applied=false;
      req.onsuccess=()=>{
        const local=(req.result||[]).filter(u=>String(u.email||'').trim().toLowerCase()===email);
        const created=x=>Date.parse(x.createdAt||x.criadoEm||'')||0;
        const updated=x=>Date.parse(x.updatedAt||'')||Number(x._updatedAt)||created(x);
        const same=local.find(u=>String(u.id)===String(obj.id));
        if(same&&updated(obj)<updated(same))return;
        if(!same&&local.length){
          const winner=[...local,obj].sort((a,b)=>created(b)-created(a)||updated(b)-updated(a))[0];
          if(winner!==obj)return;
        }
        local.forEach(u=>{if(String(u.id)!==String(obj.id))store.delete(u.id);});
        store.put(obj);applied=true;
      };
      tx.oncomplete=()=>resolve(applied);
      tx.onerror=()=>resolve(false);
      tx.onabort=()=>resolve(false);
    }catch(e){resolve(false);}
  });
}
window._sgeUpsertRemoteUser=_sgeUpsertRemoteUser;

// ── Download da BD — com dedup (não importa o que já existe localmente) ──
async function syncFromSupabase(silent, options) {
  const legacyHistoryOnly = !!(options && options.legacyHistoryOnly);
  const _syncSuppressAnterior = window.__SGE_SUPPRESS_AUTO_SYNC;
  window.__SGE_SUPPRESS_AUTO_SYNC = true;
  // Não bloquear a leitura manual por navigator.onLine/isOnline: essa indicação
  // pode ser falsa em PWA. A consulta ao Supabase confirma a ligação efectiva.
  if (!SB) {
    window.__SGE_SUPPRESS_AUTO_SYNC = _syncSuppressAnterior || false;
    if (!silent) toast('Supabase ainda não está inicializado. Recarregue o sistema e tente novamente.', 'warning');
    return;
  }
  if (_isQuotaExcedida()) {
    window.__SGE_SUPPRESS_AUTO_SYNC = _syncSuppressAnterior || false;
    if (!silent) toast('⏳ Quota da BD excedida. Clique em "Tentar novamente".', 'warning');
    return;
  }
  if (!silent) updateSBStatus('syncing');
  const ss = document.getElementById('sync-status');
  if (ss) ss.textContent = '🔄 A receber dados da base de dados...';
  try {
    const { db, collection, getDocs, getDocsFromServer } = SB;
    const _fetch = async (col) => {
      try {
        return await (getDocsFromServer || getDocs)(collection(db, col));
      } catch(e) {
        if (e && (e.code === 'unavailable' || e.message?.includes('offline') || e.message?.includes('backend'))) {
          if (ss) ss.textContent = '📦 Servidor indisponível, a usar cache local...';
          return await getDocs(collection(db, col));
        }
        throw e;
      }
    };

    // O SGESync já sincroniza alunos, notas, cfg e users no arranque.
    // Nesta chamada de sessão, descarregar apenas o histórico legado evita
    // repetir quatro leituras REST sem retirar a opção de sincronização manual.
    const vazio = { docs: [] };
    const [aSnap, nSnap, cSnap, uSnap, hSnap] = await Promise.all([
      legacyHistoryOnly ? Promise.resolve(vazio) : _fetch('alunos'),
      legacyHistoryOnly ? Promise.resolve(vazio) : _fetch('notas'),
      legacyHistoryOnly ? Promise.resolve(vazio) : _fetch('cfg'),
      legacyHistoryOnly ? Promise.resolve(vazio) : _fetch('users'),
      _fetch('historico')
    ]);

    // Só importa se NÃO existir localmente (dedup silencioso)
    const _importarSeNovo = async (store, id, data) => {
      if (!id) return false;
      try {
        const existe = await dbGet(store, id);
        if (existe) return false;
        if (store === 'notas') await dbPutRemote(store, data);
        else await dbPut(store, data);
        return true;
      } catch(e) { return false; }
    };

    const ops = [
      ...aSnap.docs.map(d => { const x=d.data?d.data():d; const id=x&&(x.id||d.id); return _importarSeNovo('alunos', id, {...x,id}); }),
      ...nSnap.docs.map(d => { const x=d.data?d.data():d; const id=x&&(x.id||d.id); return _importarSeNovo('notas', id, {...x,id}); }),
      ...uSnap.docs.map(d => { const x=d.data?d.data():d; return (x&&x.id)?_sgeUpsertRemoteUser(x):Promise.resolve(false); }),
      ...cSnap.docs.map(d => { const x=d.data?d.data():d; return (x&&x.k&&!/^mapa_financeiro_/.test(String(x.k)))?_importarSeNovo('cfg',x.k,x):Promise.resolve(false); }),
      ...hSnap.docs.map(d => { const x=d.data?d.data():d; const id=x&&(x.id||d.id); return _importarSeNovo('historico', id, {...x,id}); }),
    ];
    const resultados = await Promise.all(ops);
    const importados = resultados.filter(Boolean).length;

    const totalLidos = aSnap.docs.length + nSnap.docs.length + cSnap.docs.length + uSnap.docs.length + hSnap.docs.length;
    if (totalLidos > 0) _quotaAddOps(totalLidos);
    setLastSyncAt(Date.now());
    await loadCfg();

    if (!silent) {
      updateSBStatus('online');
      if (ss) ss.textContent = '✅ Dados recebidos (' + importados + ' novos) – ' + new Date().toLocaleTimeString('pt-AO');
      toast('✅ Dados recebidos da BD! (' + importados + ' registos novos)', 'success');
      loadDash();
      if (currentUser && currentUser.role === 'admin' && isVip && document.querySelector('#tab-users.active')) {
        if (window.SGEUserAdmin && typeof window.SGEUserAdmin.loadUsers === 'function') window.SGEUserAdmin.loadUsers();
        else loadUsers();
      }
    } else {
      if (importados > 0 && ss) ss.textContent = '✅ ' + importados + ' registo(s) novo(s) recebido(s) – ' + new Date().toLocaleTimeString('pt-AO');
    }
    // Aviso cookie truncado (admin)
    if (currentUser && currentUser.role === 'admin') {
      try {
        const _truncKeys = Object.keys(sessionStorage).filter(k => k.startsWith('sge_cookie_truncated_'));
        if (_truncKeys.length > 0) {
          setTimeout(() => { toast('⚠️ Configuração demasiado grande para cookie — apenas localStorage.', 'warning', 7000); _truncKeys.forEach(k => sessionStorage.removeItem(k)); }, 3000);
        }
      } catch(e) {}
    }
    // Notificação aprovação professor
    if (currentUser && currentUser.role === 'teacher' && currentUser.pendingNotif) {
      setTimeout(() => {
        if (typeof toast === 'function') toast('✅ O administrador aprovou o seu acesso ao sistema SGE!', 'success', 6000);
        currentUser.pendingNotif = false;
        if (typeof fbWrite === 'function') fbWrite('users', currentUser.id, { ...currentUser, pendingNotif: false, notifTs: null });
        if (typeof dbPut === 'function') dbPut('users', { ...currentUser, pendingNotif: false });
      }, 2000);
    }
  } catch(e) {
    console.error('BD download error:', e);
    if (e && (e.code === 'resource-exhausted' || e.message?.includes('Quota'))) {
      _marcarQuotaExcedida('syncFromSupabase');
    } else {
      if (!silent) updateSBStatus(isOnline ? 'online' : 'offline');
      if (ss) ss.textContent = '❌ Erro: ' + e.message;
      if (!silent) toast('Erro ao receber dados: ' + e.message, 'error');
    }
  } finally {
    window.__SGE_SUPPRESS_AUTO_SYNC = _syncSuppressAnterior || false;
  }
}

// dbPutSync: wrapper que salva local + envia à BD imediatamente
async function dbPutSync(store, obj) {
  await dbPut(store, obj);
  if (store === 'alunos' || store === 'notas' || store === 'users' || store === 'cfg' || store === 'historico') {
    const id = obj.id || obj.k;
    if (id) fbWrite(store, id, obj);
    scheduleAutoSync();
  }
}

// ========== SECURITY: SHA-256 PASSWORD HASHING ==========
async function hashPassword(password) {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + 'SGE_SALT_2025');
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Verificar se uma senha (em texto) bate com o hash guardado
// Suporta: hash SHA-256, btoa (legado), texto puro (muito antigo)
async function verificarSenha(senhaTexto, senhaGuardada) {
  if (!senhaTexto || !senhaGuardada) return false;
  // 1. Tentar SHA-256 (novo)
  const hash = await hashPassword(senhaTexto);
  if (senhaGuardada === hash) return true;
  // 2. Tentar btoa (legado)
  try { if (senhaGuardada === btoa(senhaTexto)) return true; } catch(e) {}
  // 3. Texto puro (muito antigo - não recomendado)
  if (senhaGuardada === senhaTexto) return true;
  return false;
}

// ========== RATE LIMITING ==========
// Por email — apenas em memória, não persiste entre sessões (correcto: não punir sessões antigas)
const _loginAttempts = {}; // email -> {count, lockedUntil}
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutos

function _checkRateLimit(email) {
  const key = email.toLowerCase().trim();
  const info = _loginAttempts[key];
  if (!info) return { blocked: false, remaining: MAX_LOGIN_ATTEMPTS };
  // Se o tempo de bloqueio já passou, limpar
  if (info.lockedUntil && Date.now() >= info.lockedUntil) {
    delete _loginAttempts[key];
    return { blocked: false, remaining: MAX_LOGIN_ATTEMPTS };
  }
  if (info.lockedUntil && Date.now() < info.lockedUntil) {
    const secs = Math.ceil((info.lockedUntil - Date.now()) / 1000);
    return { blocked: true, secs };
  }
  const remaining = MAX_LOGIN_ATTEMPTS - (info.count || 0);
  return { blocked: false, remaining: Math.max(0, remaining) };
}

function _recordLoginFailure(email) {
  const key = email.toLowerCase().trim();
  if (!_loginAttempts[key]) _loginAttempts[key] = { count: 0, lockedUntil: 0 };
  const info = _loginAttempts[key];
  // Se já estava bloqueado e o tempo passou, reiniciar
  if (info.lockedUntil && Date.now() >= info.lockedUntil) {
    info.count = 0;
    info.lockedUntil = 0;
  }
  info.count++;
  if (info.count >= MAX_LOGIN_ATTEMPTS) {
    info.lockedUntil = Date.now() + LOCKOUT_MS;
    info.count = 0; // Reinicia contador para o próximo ciclo
  }
}

function _clearRateLimit(email) {
  const key = email.toLowerCase().trim();
  delete _loginAttempts[key];
}

// ========== AUTH SYSTEM ==========
async function checkFirstUser() {
  // BD é a fonte primária — usar query limitada (1 doc) para não gastar quota
  if (SB && isOnline) {
    try {
      const { db, collection, query, limit, getDocs } = SB;
      const snap = await getDocs(query(collection(db, 'users'), limit(1)));
      if (!snap.empty) {
        // Sincronizar esse utilizador localmente
        const x = snap.docs[0].data();
        if (x && x.id) await _sgeUpsertRemoteUser(x);
        return false;
      }
      return true; // BD confirmou: nenhum utilizador existe
    } catch(e) {
      console.warn('[checkFirstUser] Erro BD:', e);
    }
  }
  // Offline: usar IndexedDB
  const users = await dbAll('users');
  return users.length === 0;
}

async function registerUser() {
  const nome = document.getElementById('reg-nome').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const senha = document.getElementById('reg-password').value;
  const cargo = document.getElementById('reg-cargo').value;
  const errorEl = document.getElementById('register-error');

  if (!nome || !email || !senha || !cargo) { errorEl.textContent = 'Preencha todos os campos.'; return; }
  if (senha.length < 4) { errorEl.textContent = 'A senha deve ter no mínimo 4 caracteres.'; return; }
  if (!email.includes('@')) { errorEl.textContent = 'Email inválido.'; return; }

  const btnReg = document.getElementById('btn-register');
  if (btnReg) { btnReg.disabled = true; btnReg.textContent = 'A verificar...'; }

  try {
    // 1. Verificar se é o primeiro utilizador
    const isFirst = await checkFirstUser();

    // 2. Verificar duplicado no Supabase PRIMEIRO (fonte de verdade)
    let emailExists = false;
    let nomeExists = false;

    if (SB && SB._isSupabase && SB._client) {
      try {
        // Buscar todos os utilizadores e filtrar em memória (mais fiável que filtro JSONB)
        const { db, collection: _col, getDocs } = SB;
        const snapAll = await getDocs(_col(db, 'users'));
        if (!snapAll.empty) {
          const allUsers = snapAll.docs.map(d => d.data ? d.data() : d);
          emailExists = allUsers.some(u => u && u.email && u.email.toString().toLowerCase() === email.toLowerCase());
          nomeExists  = allUsers.some(u => u && u.nome  && u.nome.toString().toLowerCase()  === nome.toLowerCase());
        }
      } catch(e) {
        console.warn('[registerUser] Erro ao verificar no Supabase:', e);
        // Fallback para IndexedDB
      }
    }

    // 3. Se não encontrou no Supabase, verificar no IndexedDB (fallback)
    if (!emailExists && !nomeExists) {
      const localUsers = await dbAll('users');
      emailExists = localUsers.some(u => u.email && u.email.toLowerCase() === email.toLowerCase());
      nomeExists = localUsers.some(u => u.nome && u.nome.toLowerCase() === nome.toLowerCase());
    }

    if (emailExists) { errorEl.textContent = 'Este email já está registado.'; return; }
    if (nomeExists) { errorEl.textContent = 'Este nome já está registado.'; return; }

    if (!isFirst && S.bloquearAdminReg && cargo !== 'Professor') {
      errorEl.textContent = 'Apenas o cargo de Professor está disponível para registo.'; return;
    }

    let disciplinas = [];
    if (cargo === 'Professor') {
      const checks = document.querySelectorAll('#professor-disciplinas input:checked');
      checks.forEach(c => disciplinas.push(c.value));
      if (disciplinas.length === 0) { errorEl.textContent = 'Selecione pelo menos uma disciplina.'; return; }
      if (disciplinas.length > 2) { errorEl.textContent = 'Selecione no máximo 2 disciplinas.'; return; }
    }

    const id = uid();
    const senhaHash = await hashPassword(senha);
    const user = {
      id, nome, email, senha: senhaHash, cargo, disciplinas,
      status: isFirst ? 'approved' : 'pending',
      role: isFirst ? 'admin' : (cargo === 'Professor' ? 'teacher' : 'admin'),
      createdAt: new Date().toISOString(),
      createdBy: currentUser ? currentUser.id : null,
      _updatedAt: Date.now()
    };

    // 4. Guardar no Supabase PRIMEIRO
    let savedToSupabase = false;
    if (SB && SB._isSupabase && SB._client) {
      try {
        const row = { id: user.id, data: user };
        const { error } = await SB._client.from('users').upsert(row, { onConflict: 'id' });
        if (!error) {
          savedToSupabase = true;
          if (typeof window._sgeInvalidateSupabaseReadCache === 'function') window._sgeInvalidateSupabaseReadCache('users', 'direct-write');
          console.log('[registerUser] Utilizador guardado no Supabase');
        } else {
          console.warn('[registerUser] Erro Supabase:', error.message);
        }
      } catch(e) {
        console.warn('[registerUser] Erro ao guardar no Supabase:', e);
      }
    }

    // 5. Guardar no IndexedDB (cache local)
    await dbPut('users', user);
    
    // 6. Se não guardou no Supabase, marcar para sincronizar depois
    if (!savedToSupabase) {
      fbWrite('users', user.id, user);
      scheduleAutoSync();
    }

    logAction('registo', 'utilizadores', 'Novo registo: ' + (user.nome || user.email) + ' (' + user.cargo + ')');

    if (isFirst) {
      toast('Primeiro utilizador criado! Faça login.', 'success');
      showLoginTab('login');
    } else {
      toast('Registo enviado! Aguarde aprovação do administrador.', 'success');
      document.getElementById('reg-nome').value = '';
      document.getElementById('reg-email').value = '';
      document.getElementById('reg-password').value = '';
      document.getElementById('reg-cargo').value = '';
      showLoginTab('login');
    }
  } finally {
    if (btnReg) { btnReg.disabled = false; btnReg.textContent = 'Registar'; }
  }
}

async function login() {
  const emailRaw = document.getElementById('login-email').value.trim();
  const senha = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error');
  const email = emailRaw.toLowerCase();

  if (!email || !senha) { errorEl.textContent = 'Preencha email e senha.'; return; }

  // ── 0. Verificar se a BD da escola está inicializada ──
  if (!SB || !window._SB) {
    // Tentar recarregar a config da escola a partir do cookie
    const _gc = (n) => { try { const m = document.cookie.match('(?:^|;)\s*' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : ''; } catch(e) { return ''; } };
    const savedC = _gc('sge_c_param');
    if (savedC) {
      errorEl.innerHTML = '⚠️ A ligar à base de dados da escola...<br><small>Se demorar, recarregue a página.</small>';
      // Aguardar até 5s por supabase-ready
      await new Promise(resolve => {
        const t = setTimeout(resolve, 5000);
        window.addEventListener('supabase-ready', () => { clearTimeout(t); resolve(); }, { once: true });
      });
      if (!SB || !window._SB) {
        errorEl.textContent = '⚠️ Não foi possível ligar à base de dados. Recarregue a página e tente novamente.';
        return;
      }
    } else {
      errorEl.innerHTML = '⚠️ Sistema não ligado a nenhuma escola.<br><small>Aceda pelo link enviado pela sua escola.</small>';
      return;
    }
  }

  // ── 1. Rate limiting ──
  const rl = _checkRateLimit(email);
  if (rl.blocked) {
    const mins = Math.floor(rl.secs / 60);
    const s = rl.secs % 60;
    errorEl.textContent = `Conta bloqueada. Tente em ${mins > 0 ? mins + 'm ' : ''}${s}s.`;
    return;
  }

  errorEl.textContent = 'A verificar...';

  // ── 2. Hash da senha ──
  const senhaHash = await hashPassword(senha);
  let btoaSenha = '';
  try { btoaSenha = btoa(senha); } catch(e) {}

  // ── 3. SUPABASE é a única fonte de verdade — NUNCA usar IndexedDB/localStorage para autenticar ──
  // O login SEMPRE consulta o servidor. Se o servidor estiver inacessível, o login é recusado.
  let user = null;
  let bdInacessivel = false;

  if (SB && isOnline) {
    try {
      const { db, collection: _col, query: _q, where: _w, getDocs } = SB;

      // Tentativa 1: query filtrada por email
      const snap = await getDocs(_q(_col(db, 'users'), _w('email', '==', email)));

      if (!snap.empty) {
        const fbUser = snap.docs[0].data ? snap.docs[0].data() : snap.docs[0];
        await dbPut('users', fbUser).catch(() => {});
        user = fbUser;
      } else {
        // Tentativa 2: fallback — buscar TODOS os utilizadores e filtrar em memória
        // (resolve problemas de cast JSONB, RLS parcial, ou dados em formato diferente)
        console.warn('[login] Query filtrada vazia — a tentar scan completo da tabela users...');
        const snapAll = await getDocs(_col(db, 'users'));
        if (!snapAll.empty) {
          const allUsers = snapAll.docs.map(d => d.data ? d.data() : d);
          const found = allUsers.find(u =>
            u && u.email && u.email.toString().toLowerCase() === email
          );
          if (found) {
            await dbPut('users', found).catch(() => {});
            user = found;
            console.log('[login] ✅ Utilizador encontrado via scan completo:', found.email);
          }
        }
      }
    } catch(e) {
      console.warn('[login] BD inacessível:', e);
      bdInacessivel = true;
    }
  } else {
    // Sem ligação ao Supabase — não autenticar por segurança
    bdInacessivel = true;
  }

  errorEl.textContent = '';

  // ── 4. BD inacessível — não permitir login sem servidor ──
  if (bdInacessivel) {
    const cfg = window._SGE_ACTIVE_CFG || (window._readStoredCfg && window._readStoredCfg()) || {};
    const escolaNome = cfg.label || cfg.projectId || 'da escola';
    errorEl.innerHTML = `Sem ligação à base de dados <strong>${escolaNome}</strong>.<br><small>Verifique a sua ligação à internet e tente novamente.</small>`;
    return;
  }

  // ── 5. Utilizador não existe na BD da escola (nem como pendente) ──
  if (!user) {
    _recordLoginFailure(email);
    const r = _checkRateLimit(email);
    const cfg2 = window._SGE_ACTIVE_CFG || (window._readStoredCfg && window._readStoredCfg()) || {};
    const escolaNome2 = cfg2.label || cfg2.projectId || 'desta escola';
    errorEl.innerHTML = r.blocked
      ? 'Muitas tentativas. Conta bloqueada por 5 minutos.'
      : `Utilizador não encontrado na base de dados <strong>${escolaNome2}</strong>.<br><small>(${r.remaining} tentativa${r.remaining !== 1 ? 's' : ''} restante${r.remaining !== 1 ? 's' : ''})</small>`;
    return;
  }

  // ── 6. Conta aprovada? (inclui pendentes — não autenticar) ──
  if (user.status !== 'approved') {
    errorEl.textContent = 'A sua conta ainda não foi aprovada pelo administrador.';
    return;
  }

  // ── 7. Reset de senha aprovado pelo admin → qualquer senha aceite ──
  if (user.resetAprovado === true) {
    user.senha = senhaHash;
    user.resetAprovado = false;
    user.resetSolicitado = false;
    user._updatedAt = Date.now();
    fbWrite('users', user.id, user); // BD primeiro
    await dbPut('users', user).catch(() => {});
    _clearRateLimit(email);
    currentUser = user;
    isVip = await calcIsVip(user); user.isVip = isVip;
    try { localStorage.setItem(window._sgeProjectStorageKey('sge_adm_session_id'), user.id); } catch(e) {}
    logAction('login', 'sistema', user.nome + ' entrou (nova senha após reset)');
    toast('✅ Nova senha definida com sucesso!', 'success');
    await iniciarSessaoUI(user);
    return;
  }

  // ── 8. Verificar senha: SHA-256, btoa (legado) ou texto puro (muito antigo) ──
  const senhaOk = user.senha === senhaHash
    || (btoaSenha && user.senha === btoaSenha)
    || user.senha === senha; // fallback texto puro

  if (!senhaOk) {
    _recordLoginFailure(email);
    const r = _checkRateLimit(email);
    errorEl.textContent = r.blocked
      ? 'Muitas tentativas. Conta bloqueada por 5 minutos.'
      : `Email ou senha inválidos. (${r.remaining} tentativa${r.remaining !== 1 ? 's' : ''} restante${r.remaining !== 1 ? 's' : ''})`;
    return;
  }

  // ── 9. Migrar senha legada para SHA-256 automaticamente ──
  if (user.senha !== senhaHash) {
    user.senha = senhaHash;
    user._updatedAt = Date.now();
    fbWrite('users', user.id, user); // BD primeiro
    await dbPut('users', user).catch(() => {});
    console.info('[login] Senha migrada para SHA-256:', user.email);
  }

  // ── 10. Login bem-sucedido ──
  _clearRateLimit(email);
  currentUser = user;
  isVip = await calcIsVip(user); user.isVip = isVip;
  // Guardar ID da sessão para restauração automática ao recarregar (não é usado para autenticação)
  try { localStorage.setItem(window._sgeProjectStorageKey('sge_adm_session_id'), user.id); } catch(e) {}
  logAction('login', 'sistema', user.nome + ' entrou no sistema (' + user.cargo + ')');
  await iniciarSessaoUI(user);
}

async function _sgeRestrictTeacherLocalCache(){
 if(!currentUser||currentUser.role!=='teacher')return;
 await ensureDB();
 const assignments=Array.isArray(currentUser.teacherAssignments)?currentUser.teacherAssignments:[];
  const directorAssignments=_sgeGetTeacherDirectorAssignments(currentUser);
  const directorPairs=new Set(directorAssignments.map(x=>String(_sgeNormalizeClass(x.classe))+'_'+String(x.turma||'').toUpperCase()));
 // Se o âmbito de docência mudou, a marca de cache completa deixa de ser válida:
 // a próxima sincronização verifica os novos alunos/notas visíveis por RLS.
 try{
  const uid=String(currentUser.id||'anonymous').replace(/[^a-zA-Z0-9_-]/g,'_');
  const scopeKey='sge_teacher_cache_scope_v1_'+uid;
  const scopeCompleteKey=scopeKey+'_complete';
  const scopeSignature=assignments.map(x=>[
   String(x.classe||''),
   String(x.turma||'').toUpperCase(),
   _sgeCanonicalDisc(x.disciplina)
  ].join('_')).concat([...directorPairs].map(pair=>'DT_'+pair)).sort().join('|');
  const previousScope=localStorage.getItem(scopeKey);
  if(previousScope!==scopeSignature){
   const cursorPrefix=window._sgeProjectStorageKey('sge_sync_change_cursor') + '_'+uid+'_';
   for(let i=localStorage.length-1;i>=0;i--){
    const key=localStorage.key(i);
    if(key&&key.startsWith(cursorPrefix)&&key.includes('_cache_verified_'))localStorage.removeItem(key);
   }
   localStorage.setItem(scopeKey,scopeSignature);
   localStorage.removeItem(scopeCompleteKey);
  }
  // A limpeza integral pode envolver milhares de registos. Depois de concluída
  // para este âmbito, não repetir a varredura em todos os logins do telemóvel.
  // Se o âmbito mudar, a limpeza volta a ser obrigatória.
  if(localStorage.getItem(scopeCompleteKey)===scopeSignature)return;
 }catch(error){
  console.warn('[SGE] Não foi possível validar a assinatura da cache do professor:',error);
 }
 const allowedPairs=new Set();
 const allowedDisciplinesByPair=new Map();
 assignments.forEach(x=>{
  const pair=String(x.classe)+'_'+String(x.turma||'').toUpperCase();
  allowedPairs.add(pair);
  if(!allowedDisciplinesByPair.has(pair))allowedDisciplinesByPair.set(pair,new Set());
  allowedDisciplinesByPair.get(pair).add(_sgeCanonicalDisc(x.disciplina));
 });
 directorPairs.forEach(pair=>allowedPairs.add(pair));
  const removerLote=async(store,ids)=>{
  if(!ids.length)return;
  // Lotes pequenos evitam transacções gigantes e pausas longas no Android.
  for(let offset=0;offset<ids.length;offset+=250){
   const lote=ids.slice(offset,offset+250);
   await new Promise((resolve,reject)=>{
    let transaction;
    try{
     transaction=DB.transaction(store,'readwrite');
     const objectStore=transaction.objectStore(store);
     lote.forEach(id=>objectStore.delete(id));
     transaction.oncomplete=resolve;
     transaction.onerror=()=>reject(transaction.error||new Error('Falha ao limpar cache local de '+store+'.'));
     transaction.onabort=()=>reject(transaction.error||new Error('Limpeza do cache local cancelada em '+store+'.'));
    }catch(error){reject(error);}
   });
   if(offset+250<ids.length)await new Promise(resolve=>setTimeout(resolve,0));
  }
 };
 const students=await dbAll('alunos');
 const studentById=new Map();
 const alunosRemover=[];
 for(let i=0;i<students.length;i++){
  const a=students[i];
  const pair=String(_sgeNormalizeClass(a.classe))+'_'+String(a.turma||'').toUpperCase();
  if(allowedPairs.has(pair))studentById.set(String(a.id),a);
  else if(a&&a.id!==undefined)alunosRemover.push(a.id);
  if(i>0&&i%500===0)await new Promise(resolve=>setTimeout(resolve,0));
 }
 await removerLote('alunos',alunosRemover);
 const notes=await dbAll('notas');
 const notasRemover=[];
 for(let i=0;i<notes.length;i++){
  const n=notes[i];
  const student=studentById.get(String(n.alunoId||''));
  if(!student){if(n&&n.id!==undefined)notasRemover.push(n.id);}
  else{
   const pair=String(_sgeNormalizeClass(student.classe))+'_'+String(student.turma||'').toUpperCase();
   const allowedDisciplines=allowedDisciplinesByPair.get(pair);
   const allowed=directorPairs.has(pair)||!!(allowedDisciplines&&allowedDisciplines.has(_sgeCanonicalDisc(n.disciplina)));
   if(!allowed&&n&&n.id!==undefined)notasRemover.push(n.id);
  }
  if(i>0&&i%500===0)await new Promise(resolve=>setTimeout(resolve,0));
 }
 await removerLote('notas',notasRemover);
 _invalidarCache();
 try{localStorage.setItem(scopeCompleteKey,scopeSignature);}catch(error){
  console.warn('[SGE] Não foi possível guardar a validação concluída da cache docente:',error);
 }
}

async function iniciarSessaoUI(user, authGeneration) {
  const authEntryIsCurrent = () => authGeneration === undefined ||
    Number(authGeneration) === Number(window.__SGE_AUTH_ENTRY_GENERATION);
  // Não existe validação/licenciamento externo nesta instalação dedicada.
  // Leituras auxiliares não podem manter o ecrã de autenticação bloqueado em redes móveis.
  const aguardarTarefaAuxiliar = async (tarefa, limiteMs, descricao) => {
    let temporizador;
    try {
      return await Promise.race([
        Promise.resolve().then(tarefa),
        new Promise((_, rejeitar) => {
          temporizador = setTimeout(() => rejeitar(new Error('Tempo limite: ' + descricao)), limiteMs);
        })
      ]);
    } finally {
      clearTimeout(temporizador);
    }
  };

  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const _dashPane = document.getElementById('tab-dashboard');
  if (_dashPane) _dashPane.classList.add('active');
  const _dashBtn = document.querySelector('.nav-btn[data-tab="dashboard"]');
  if (_dashBtn) _dashBtn.classList.add('active');
  // ──────────────────────────────────────────────────────────────────────────

  // Update login badge based on role
  const badge = document.getElementById('login-version-badge');

  // Carregar primeiro as permissões remotas para que uma sessão/dispositivo novo
  // não fique limitado às permissões padrão ou a uma cópia local desactualizada.
  if (_sgeIsTeacherUser(user)) {
    try {
      await aguardarTarefaAuxiliar(
        () => carregarPermissoesDoSupabase(),
        6000,
        'carregamento das permissões do professor'
      );
    } catch (error) {
      // A última configuração local continua disponível; RLS mantém a autorização remota.
      console.warn('[SGE] A leitura auxiliar das permissões demorou; a sessão continuará com a configuração local:', error);
    }
  }

  // Aplicar a mesma configuração depois da leitura remota.
  applyPermissions();

  if (_sgeIsTeacherUser(user)) {
    await aguardarTarefaAuxiliar(
      () => _sgeRestrictTeacherLocalCache(),
      15000,
      'protecção da cache local do professor'
    );
    aplicarPermissoesParaProfessor();
    // Re-popular selector de disciplinas com filtro do professor
    popDiscs('mp-dis');
    try {
      await aguardarTarefaAuxiliar(
        () => _sgePopulateMiniPautaTeacherFilters(),
        6000,
        'preparação dos filtros da Mini-Pauta'
      );
    } catch (error) {
      console.warn('[SGE] Os filtros da Mini-Pauta serão preparados quando a consulta estiver disponível:', error);
    }
  }

  if (!authEntryIsCurrent()) throw new Error('A preparação desta sessão foi cancelada; inicie sessão novamente.');
  document.getElementById('login-screen').style.display = 'none';
  const _ms = document.getElementById('main-system');
  _ms.style.display = 'flex';
  _ms.classList.add('mob-ready');
  document.getElementById('user-name').textContent = user.nome;
  document.getElementById('user-role').textContent = user.cargo;
  const statusEl = document.getElementById('user-status');
  const statusText = document.getElementById('user-status-text');
  statusEl.querySelector('.status-dot').className = 'status-dot approved';
  statusText.textContent = 'Aprovado';
  if (isVip) statusText.textContent += ' (VIP)';

  // Não descarregar dados automaticamente ao iniciar sessão.
  // O cache local mantém a aplicação operacional; ☁️ Sync recebe alterações remotas.
  // Tab já foi definida para dashboard antes de mostrar o sistema (sem piscadela)
  // Apenas actualizar o título e carregar os dados do dashboard
  const _pt = document.getElementById('page-title');
  if (_pt) _pt.textContent = TAB_TITLES['dashboard'] || 'Dashboard';
  if (window.sgeAtualizarMigalhas) window.sgeAtualizarMigalhas('dashboard');
  setTimeout(() => {
    try { onLoad('dashboard'); }
    catch (error) { console.error('[SGE] Não foi possível carregar o painel inicial:', error); }
  }, 0);
  // Iniciar sistema de notificações e prazo
  _setupNotifBellListener();
  setTimeout(() => {
    iniciarVerificacaoNotificacoes();
    _iniciarCheckerPrazo();
  }, 800);
}
window._sgeStartSession = async function(user, authGeneration) {
  if (!user) throw new Error('Utilizador autenticado não fornecido.');
  currentUser = user;
  isVip = user.role === 'admin' && user.isVip === true;
  window.currentUser = user;
  // Garantir que os eventos da interface são instalados mesmo se uma etapa
  // secundária do arranque (por exemplo, IndexedDB) tiver falhado.
  bindEvents();

  await iniciarSessaoUI(user, authGeneration);
  // O painel de controlo e a gestão de utilizadores são exclusivos do Admin VIP.
  if (user.role === 'admin' && isVip && typeof bindControlTab === 'function') {
    bindControlTab();
    console.info('[SGE] Controlos de permissões ligados à sessão do Administrador VIP.');
  }
};


// ═══════════════════════════════════════════════════════════
// HISTÓRICO DE ALTERAÇÕES
// ═══════════════════════════════════════════════════════════

const HIST_TIPO_LABELS = {
  matricula:'📋 Matrícula', edicao:'✏️ Edição', eliminacao:'🗑️ Eliminação',
  aprovacao:'✅ Aprovação', rejeicao:'❌ Rejeição', login:'🔑 Login',
  limpeza:'🧹 Limpeza', backup:'💾 Backup', novo_ano:'🏁 Novo Ano',
  registo:'📝 Registo'
};
const HIST_AREA_LABELS = {
  alunos:'👨‍🎓 Alunos', utilizadores:'👤 Utilizadores',
  supabase:'☁️ Supabase', sistema:'⚙️ Sistema'
};

let _histPage = 1;
const HIST_PER_PAGE = 50;
let _histFiltered = [];

const _logQueue = [];
let _logFlushing = false;

async function _flushLogQueue() {
  if (_logFlushing || !_logQueue.length) return;
  _logFlushing = true;
  let persisted = false;
  while (_logQueue.length > 0) {
    const entry = _logQueue[0];
    try {
      if (DB && DB.objectStoreNames.contains('historico')) {
        // Persistir primeiro no IndexedDB; o envio remoto fica reservado ao Sync.
        await dbPut('historico', entry);
        _logQueue.shift();
        persisted = true;
      } else {
        break; // DB ainda não está pronta; preservar a entrada em memória.
      }
    } catch(e) {
      console.warn('[historico] Erro ao guardar entrada:', e);
      // Se o store não existe ainda, parar e tentar mais tarde
      if (e.message && e.message.includes('historico')) break;
      _logQueue.shift(); // discard outros erros para evitar loop infinito
    }
  }
  _logFlushing = false;
  // Invalidar depois da persistência: logAction pode ter invalidado antes
  // de a nova entrada estar disponível para o cursor descendente.
  if (persisted && typeof window._sgeInvalidateAdminHistoryWindow === 'function') {
    window._sgeInvalidateAdminHistoryWindow();
  }
  // Não repetir automaticamente: as entradas ficam pendentes para o próximo Sync.
  if (_logQueue.length > 0) console.warn('[historico] Entradas aguardam persistência local/Sync explícito.');
}

function logAction(tipo, area, descricao, opcoes) {
  // opcoes: { antes, depois, coleccao, docId }
  const opcOpt = opcoes || {};
  const id = 'h_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
  const isTeacher = currentUser && currentUser.role === 'teacher';
  const entry = {
    id, tipo, area, descricao,
    timestamp: Date.now(),
    dataHora: new Date().toISOString(),
    utilizadorId:    currentUser ? currentUser.id    : 'sistema',
    utilizadorNome:  currentUser ? currentUser.nome  : 'Sistema',
    utilizadorCargo: currentUser ? currentUser.cargo : '',
    uid: currentUser ? currentUser.id : null,
    ip: window._clientIP || null,
    origem: isTeacher ? 'professor' : 'admin',
    // Dados antes/depois para auditoria completa
    antes:    opcOpt.antes  !== undefined ? JSON.stringify(opcOpt.antes)  : null,
    depois:   opcOpt.depois !== undefined ? JSON.stringify(opcOpt.depois) : null,
    coleccao: opcOpt.coleccao || area,
    docId:    opcOpt.docId   || null,
  };
  _logQueue.push(entry);
  if (typeof window._sgeInvalidateAdminHistoryWindow === 'function') window._sgeInvalidateAdminHistoryWindow();
  console.log('[historico]', tipo, '|', area, '|', descricao);
  _flushLogQueue();
}

async function loadHistorico() {
  const all = await dbAll('historico');
  // Sort newest first
  all.sort((a,b) => (b.timestamp||0) - (a.timestamp||0));
  _histFiltered = all;
  renderHistStats(all);
  populateHistUserFilter(all);
  renderHistTable(_histFiltered, 1);
}

function applyHistFilters() {
  const fUser   = document.getElementById('hist-fil-user')?.value || '';
  const fArea   = document.getElementById('hist-fil-area')?.value || '';
  const fTipo   = document.getElementById('hist-fil-tipo')?.value || '';
  const fOrigem = document.getElementById('hist-fil-origem')?.value || '';
  const fDe     = document.getElementById('hist-fil-de')?.value;
  const fAte    = document.getElementById('hist-fil-ate')?.value;
  const deTs    = fDe  ? new Date(fDe + 'T00:00:00').getTime()  : 0;
  const ateTs   = fAte ? new Date(fAte + 'T23:59:59').getTime() : Infinity;

  dbAll('historico').then(all => {
    all.sort((a,b) => (b.timestamp||0) - (a.timestamp||0));
    _histFiltered = all.filter(h => {
      if (fUser   && h.utilizadorId !== fUser)             return false;
      if (fArea   && h.area !== fArea)                     return false;
      if (fTipo   && h.tipo !== fTipo)                     return false;
      if (fOrigem === 'professor' && h.origem !== 'professor') return false;
      if (fOrigem === 'admin'     && h.origem === 'professor') return false;
      if (h.timestamp < deTs || h.timestamp > ateTs)       return false;
      return true;
    });
    renderHistTable(_histFiltered, 1);
  });
}

function populateHistUserFilter(entries) {
  const sel = document.getElementById('hist-fil-user');
  if (!sel) return;
  const cur = sel.value;
  const map = {};
  entries.forEach(e => { if (e.utilizadorId) map[e.utilizadorId] = e.utilizadorNome || e.utilizadorId; });
  const opts = Object.entries(map).map(([id,nome]) => `<option value="${id}">${nome}</option>`).join('');
  sel.innerHTML = '<option value="">Todos</option>' + opts;
  sel.value = cur;
}

function renderHistStats(entries) {
  const el = document.getElementById('hist-stats');
  if (!el) return;
  const total = entries.length;
  const today = entries.filter(e => new Date(e.timestamp).toDateString() === new Date().toDateString()).length;
  const areas = {};
  entries.forEach(e => { areas[e.area] = (areas[e.area]||0) + 1; });
  const topArea = Object.entries(areas).sort((a,b)=>b[1]-a[1])[0];
  el.innerHTML = `
    <div style="background:var(--bg2);border:1px solid var(--br);border-radius:8px;padding:10px 16px;display:flex;gap:6px;flex-direction:column">
      <span style="font-size:11px;color:var(--tx2)">Total de registos</span>
      <span style="font-size:20px;font-weight:700;color:var(--ac)">${total}</span>
    </div>
    <div style="background:var(--bg2);border:1px solid var(--br);border-radius:8px;padding:10px 16px;display:flex;gap:6px;flex-direction:column">
      <span style="font-size:11px;color:var(--tx2)">Hoje</span>
      <span style="font-size:20px;font-weight:700;color:var(--gr)">${today}</span>
    </div>
    ${topArea ? `<div style="background:var(--bg2);border:1px solid var(--br);border-radius:8px;padding:10px 16px;display:flex;gap:6px;flex-direction:column">
      <span style="font-size:11px;color:var(--tx2)">Área mais activa</span>
      <span style="font-size:14px;font-weight:600">${HIST_AREA_LABELS[topArea[0]]||topArea[0]} <span style="color:var(--tx2);font-weight:400">(${topArea[1]})</span></span>
    </div>` : ''}
  `;
}

function renderHistTable(entries, page) {
  _histPage = page || 1;
  const tbody = document.getElementById('hist-tbody');
  const empty = document.getElementById('hist-empty');
  const pag   = document.getElementById('hist-pagination');
  if (!tbody) return;
  if (entries.length === 0) {
    tbody.innerHTML = '';
    if (empty) empty.style.display = 'block';
    if (pag) pag.innerHTML = '';
    return;
  }
  if (empty) empty.style.display = 'none';
  const total = entries.length;
  const pages = Math.ceil(total / HIST_PER_PAGE);
  const slice = entries.slice((_histPage-1)*HIST_PER_PAGE, _histPage*HIST_PER_PAGE);
  const TIPO_COLORS = {
    matricula:'#3b82f6',edicao:'#f59e0b',eliminacao:'#ef4444',
    aprovacao:'#10b981',rejeicao:'#6b7280',login:'#8b5cf6',
    limpeza:'#f97316',backup:'#06b6d4',novo_ano:'#84cc16',
    registo:'#ec4899'
  };

  // Formatar antes/depois de forma legível
  function _fmtVal(raw) {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) {
        // Mostrar só pares chave:valor simples
        return Object.entries(parsed).map(([k,v]) => k + ': ' + (v === null ? '—' : v)).join(', ');
      }
      return String(parsed).slice(0, 80);
    } catch(e) { return String(raw).slice(0, 80); }
  }

  tbody.innerHTML = slice.map((h,i) => {
    const dt = new Date(h.timestamp);
    const dtStr = dt.toLocaleDateString('pt-AO') + ' ' + dt.toLocaleTimeString('pt-AO',{hour:'2-digit',minute:'2-digit'});
    const tipoLabel = HIST_TIPO_LABELS[h.tipo] || h.tipo;
    const tipoColor = TIPO_COLORS[h.tipo] || 'var(--ac)';
    const areaLabel = HIST_AREA_LABELS[h.area] || h.area;
    const rowBg = i%2===0 ? 'var(--bg1)' : 'var(--bg2)';
    const antesStr  = _fmtVal(h.antes);
    const depoisStr = _fmtVal(h.depois);
    const diffHtml = (antesStr || depoisStr) ? `
      <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        ${antesStr  ? `<span style="font-size:10px;color:#fca5a5;background:rgba(239,68,68,.12);padding:2px 7px;border-radius:4px">Antes: ${antesStr}</span>`  : ''}
        ${depoisStr ? `<span style="font-size:10px;color:#86efac;background:rgba(34,197,94,.12);padding:2px 7px;border-radius:4px">Depois: ${depoisStr}</span>` : ''}
      </div>` : '';
    return `<tr style="background:${rowBg};border-bottom:1px solid var(--br)">
      <td style="padding:9px 12px;white-space:nowrap;font-size:11px;color:var(--tx2)">${dtStr}</td>
      <td style="padding:9px 12px">
        <span style="font-weight:600;font-size:12px">${h.utilizadorNome||'—'}</span>
        ${h.utilizadorCargo ? `<br><span style="font-size:10px;color:var(--tx2)">${h.utilizadorCargo}</span>` : ''}
        ${h.origem === 'professor' ? `<br><span style="font-size:9px;background:rgba(168,85,247,.2);color:#a855f7;padding:1px 5px;border-radius:8px;font-weight:600">🎓 Prof</span>` : ''}
      </td>
      <td style="padding:9px 12px"><span style="background:${tipoColor}22;color:${tipoColor};padding:2px 8px;border-radius:12px;font-size:11px;font-weight:600;white-space:nowrap">${tipoLabel}</span></td>
      <td style="padding:9px 12px;font-size:12px;color:var(--tx2)">${areaLabel}</td>
      <td style="padding:9px 12px;font-size:12px;max-width:320px">
        <div>${h.descricao||'—'}</div>
        ${diffHtml}
      </td>
    </tr>`;
  }).join('');
  // Pagination
  if (pag) {
    if (pages <= 1) { pag.innerHTML = ''; return; }
    let html = '';
    const p = _histPage;
    if (p > 1) html += `<button class="btn btn-s hist-pg" data-p="${p-1}" style="min-width:36px">◀</button>`;
    for (let i=Math.max(1,p-2); i<=Math.min(pages,p+2); i++) {
      html += `<button class="btn ${i===p?'btn-p':'btn-s'} hist-pg" data-p="${i}" style="min-width:36px">${i}</button>`;
    }
    if (p < pages) html += `<button class="btn btn-s hist-pg" data-p="${p+1}" style="min-width:36px">▶</button>`;
    pag.innerHTML = `<span style="font-size:11px;color:var(--tx2);align-self:center">${total} registos · pág. ${p}/${pages}</span>` + html;
    pag.querySelectorAll('.hist-pg').forEach(btn => btn.addEventListener('click', () => renderHistTable(_histFiltered, parseInt(btn.dataset.p))));
  }
}

async function limparHistorico() {
  if (!confirm('Apagar TODO o histórico? Esta acção não pode ser desfeita.')) return;
  const all = await dbAll('historico');
  await Promise.all(all.map(h => dbDel('historico', h.id)));
  if (SB && isOnline) {
    try {
      const { db, collection, getDocs, deleteDoc, doc } = SB;
      const snap = await getDocs(collection(db, 'historico'));
      await Promise.all(snap.docs.map(d => deleteDoc(doc(collection(db,'historico'), d.id))));
    } catch(e) { console.warn('Erro ao limpar histórico BD:', e); }
  }
  localStorage.removeItem(window._sgeProjectStorageKey('sge_adm_lastSyncAt'));
  toast('Histórico apagado.', 'success');
  loadHistorico();
}

function exportHistorico() {
  if (!_histFiltered.length) { toast('Sem dados para exportar.', 'warning'); return; }
  if (typeof XLSX !== 'undefined') {
    // Exportar como Excel (.xlsx) — preferido
    const rows = _histFiltered.map(h => ({
      'Data/Hora':   h.timestamp ? new Date(h.timestamp).toLocaleString('pt-AO') : '—',
      'Utilizador':  h.utilizadorNome  || '—',
      'Cargo':       h.utilizadorCargo || '—',
      'Tipo':        h.tipo            || '—',
      'Área':        h.area            || '—',
      'Descrição':   h.descricao       || '—',
      'Origem':      h.origem          || 'admin',
      'Antes':       h.antes           || '',
      'Depois':      h.depois          || '',
      'Doc ID':      h.docId           || ''
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{wch:18},{wch:22},{wch:18},{wch:14},{wch:14},{wch:60},{wch:10},{wch:30},{wch:30},{wch:20}];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Auditoria');
    XLSX.writeFile(wb, 'auditoria_' + new Date().toISOString().slice(0,10) + '.xlsx');
    toast('Histórico exportado em Excel!', 'success');
  } else {
    // Fallback CSV se XLSX não disponível
    const header = ['Data/Hora','Utilizador','Cargo','Tipo','Área','Descrição','Origem'];
    const rows = _histFiltered.map(h => {
      const dt = new Date(h.timestamp).toLocaleString('pt-AO');
      return [dt, h.utilizadorNome||'', h.utilizadorCargo||'', h.tipo, h.area, h.descricao||'', h.origem||'admin']
        .map(v => '"'+String(v).replace(/"/g,'""')+'"').join(',');
    });
    const csv = [header.join(','), ...rows].join('\n');
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
    a.download = 'auditoria_' + new Date().toISOString().slice(0,10) + '.csv';
    a.click();
  }
}

function applyPermissions() {
  _sgeApplyLocalTeacherRosterDirectors();
  const isAdmin = [currentUser.role,currentUser.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
  const isAdminVip = isAdmin && isVip;
  const tabUsersPane = document.getElementById('tab-users');
  if (!isAdminVip && tabUsersPane && tabUsersPane.classList.contains('active')) {
    showTab('dashboard');
  }
  const effectiveProfileRoles = [currentUser.profileRole,currentUser.role].map(role=>String(role||'').toLowerCase());
  const isAcademicSecretary = effectiveProfileRoles.some(role=>['chefe_secretaria','secretario_administrativo','secretario_pedagogico'].includes(role));
  const isTeacher = _sgeIsTeacherUser(currentUser);
  const btnGerirProfessores = document.getElementById('btn-gerir-professores');
  if (btnGerirProfessores) btnGerirProfessores.style.display = isAdmin ? '' : 'none';

  // ── Reset total do estado de UI antes de aplicar novas permissões ──
  // Garantir que elementos que foram ocultados para um professor
  // ficam visíveis para um admin que entra a seguir
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.style.display = '';
    btn.classList.remove('disabled');
  });
  // Limpar estados visuais deixados pela sessão anterior (professor/admin).
  document.querySelectorAll('.nav-section').forEach(section => { section.style.display = ''; });
  document.querySelectorAll('#mobile-bottom-nav .mob-nav-btn').forEach(btn => {
    btn.style.display = '';
    btn.disabled = false;
  });
  ALL_BTNS.forEach(b => {
    const el = document.getElementById(b.id);
    if (!el) return;
    el.style.display = '';
    el.disabled = false;
    el.title = '';
    el.style.opacity = '';
    el.style.cursor = '';
    el.style.pointerEvents = '';
  });
  // Repor botões de topbar
  ['btn-backup','btn-sync-cloud'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.disabled = false; el.style.opacity = ''; el.style.pointerEvents = ''; }
  });
  // Repor botões de impressão
  document.querySelectorAll('[id^="btn-print"]').forEach(btn => {
    btn.disabled = false; btn.style.opacity = ''; btn.style.pointerEvents = '';
  });
  // Repor botões do dashboard
  ['btn-concluir-ano','btn-anos-ant','btn-goto-def'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.disabled = false; el.style.opacity = ''; el.style.pointerEvents = ''; }
  });
  // Repor sub-aba Sistema nas Definições (para admins)
  const defSubSisBtn = document.querySelector('[data-defsub="sistema"]');
  if (defSubSisBtn) defSubSisBtn.style.display = '';

  // A secção Administração fica disponível a todos os administradores;
  // apenas Definições da Escola continua reservada ao Admin VIP.
  document.querySelectorAll('.admin-only').forEach(el => el.style.display = isAdmin ? '' : 'none');
  const secaoAdministracao = document.querySelector('.nav-section[data-section="administracao"]');
  if (secaoAdministracao) secaoAdministracao.style.display = isAdmin ? '' : 'none';
  
  document.querySelectorAll('.nav-btn').forEach(btn => {
    const tab = btn.dataset.tab;

    if (tab === 'users' && !isAdminVip) {
      btn.style.display = 'none';
      btn.classList.add('disabled');
      return;
    }

    if (tab === 'mapafinanceiro' && !isAdminVip) {
      btn.style.display = 'none';
      btn.classList.add('disabled');
      return;
    }

    // Só Definições da Escola permanece reservada ao Admin VIP.
    if (isAdmin && !isVip && tab === 'definicoes') {
      btn.style.display = 'none';
      btn.classList.add('disabled');
      return;
    }

    if (tab === 'professores' && !isAdmin) {
      btn.style.display = 'none';
      btn.classList.add('disabled');
      return;
    }

    // Os perfis de Secretaria podem abrir o Histórico Escolar mesmo mantendo
    // o perfil-base "teacher" usado pelo restante do sistema.
    if (tab === 'certificados' && !isAdmin && !(isTeacher && _sgeTeacherCanAccessDirectorTab(tab))) {
      btn.style.display = 'none';
      btn.classList.add('disabled');
      return;
    }

    if (isAcademicSecretary && ['matricula','alunos','historicoescolar'].includes(tab)) {
      btn.classList.remove('disabled');
      btn.style.display = '';
      return;
    }

    // Admin access all tabs
    if (isAdmin) {
      btn.classList.remove('disabled');
      return;
    }

    // Teacher restrictions - use dynamic permissions from BD
    if (isTeacher) {
      if (tab === 'controlo' || tab === 'historico') {
        btn.style.display = 'none';
        return;
      }
      if (_sgeTeacherCanAccessDirectorTab(tab)) {
        btn.classList.remove('disabled');
        btn.style.display = '';
      } else {
        btn.style.display = 'none'; // Hide tabs not allowed
        btn.classList.add('disabled');
      }
    }
  });

  // Ocultar também o título quando um perfil não tem qualquer aba visível no grupo.
  atualizarVisibilidadeSecoesNav();

  // Bloquear botões específicos no dashboard e outras áreas
  if (isTeacher) {
    // Bloquear botão "Concluir Ano Lectivo"
    const btnConcluirAno = document.getElementById('btn-concluir-ano');
    if (btnConcluirAno) {
      btnConcluirAno.disabled = true;
      btnConcluirAno.style.opacity = '0.5';
      btnConcluirAno.style.pointerEvents = 'none';
    }
    
    // Bloquear botão "Anos Anteriores"
    const btnAnosAnt = document.getElementById('btn-anos-ant');
    if (btnAnosAnt) {
      btnAnosAnt.disabled = true;
      btnAnosAnt.style.opacity = '0.5';
      btnAnosAnt.style.pointerEvents = 'none';
    }
    
    // Bloquear botão "Definições" no dashboard
    const btnGotoDef = document.getElementById('btn-goto-def');
    if (btnGotoDef) {
      btnGotoDef.disabled = true;
      btnGotoDef.style.opacity = '0.5';
      btnGotoDef.style.pointerEvents = 'none';
    }
  }

  // O backup continua reservado aos administradores; a sincronização manual
  // de dados é necessária também nos dispositivos dos professores.
  if (isTeacher) {
    const btnBackup = document.getElementById('btn-backup');
    if (btnBackup) { btnBackup.disabled = true; btnBackup.style.opacity = '0.5'; btnBackup.style.pointerEvents = 'none'; }
    document.querySelectorAll('[id^="btn-print"]').forEach(btn => {
      // As pautas trimestrais seguem as autorizações específicas do Admin VIP.
      // Não aplicar o bloqueio genérico de impressão a uma pauta autorizada.
      const pautaKind = ({
        'btn-print-pt': 'normal',
        'btn-print-all-pt': 'normal',
        'btn-print-pt-vetado': 'vetada'
      })[btn.id];
      if (pautaKind) {
        const permissionKey = pautaKind === 'vetada'
          ? 'sge_adm_pautas_vetadas'
          : 'sge_adm_pautas_normais';
        let allowed = pautaKind === 'normal';
        try {
          const stored = localStorage.getItem(window._sgeProjectStorageKey(permissionKey));
          allowed = stored == null ? pautaKind === 'normal' : stored === 'true';
        } catch (_) {}
        if (allowed) return;
      }
      btn.disabled = true;
      btn.style.opacity = '0.5';
      btn.style.pointerEvents = 'none';
    });
  }
  // secção de limpeza central removida

  const secSupabaseBd = document.getElementById('section-supabase-bd');
  if (secSupabaseBd) secSupabaseBd.style.display = isAdminVip ? '' : 'none';

  // def-sub-sistema: o CSS garante que só é visível dentro de #tab-definicoes.active
  // Limpar a classe 'visible' ao mudar de role para garantir estado correto
  const sistemaDiv = document.getElementById('def-sub-sistema');
  if (sistemaDiv && !isAdminVip) sistemaDiv.classList.remove('visible');
  
  // Garantir que os botões de backup e gestão de ano só aparecem nas definições
  const botoesFora = ['btn-bkp-now', 'btn-restore', 'btn-concluir-ano-def', 'btn-consultar-anos'];
  botoesFora.forEach(id => {
    const btn = document.getElementById(id);
    if (btn) {
      // Se o botão estiver fora da div def-sub-sistema, mover para dentro
      const parent = btn.closest('#def-sub-sistema');
      if (!parent) {
        console.warn('Botão', id, 'está fora da sub-aba sistema');
      }
    }
  });
}

function showLoginTab(tab) {
  document.querySelectorAll('.login-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.login-form').forEach(f => f.classList.remove('active'));
  document.querySelector(`.login-tab[data-login="${tab}"]`).classList.add('active');
  document.getElementById(`${tab}-form`).classList.add('active');
}

// ========== LIMPAR LISTA ==========
// A conectividade é validada através de uma operação real no Supabase,
// pois o estado do navegador pode estar desactualizado em dispositivos móveis.
function _clienteSupabaseParaEliminacao() {
  if (!SB && window._SB) SB = window._SB;
  if (!SB || !SB.getDocs || !SB.deleteDoc) {
    throw new Error('O cliente Supabase ainda não foi inicializado. Actualize a página e tente novamente.');
  }
  return SB;
}
async function _obterRegistosNuvem(col) {
  const cliente = _clienteSupabaseParaEliminacao();
  const snap = await cliente.getDocs(cliente.collection(cliente.db, col));
  return (snap.docs || []).map(d => {
    const data = typeof d.data === 'function' ? d.data() : d;
    return { ...data, id: data.id || d.id };
  }).filter(x => x.id);
}

async function _apagarRegistosNuvem(col, ids) {
  if (!ids.length) return;
  const cliente = _clienteSupabaseParaEliminacao();
  const ref = cliente.collection(cliente.db, col);
  for (let i = 0; i < ids.length; i += 100) {
    const lote = ids.slice(i, i + 100);
    if (typeof cliente.writeBatch === 'function') {
      const batch = cliente.writeBatch();
      lote.forEach(id => batch.delete(cliente.doc(ref, id)));
      await batch.commit();
    } else {
      for (const id of lote) await cliente.deleteDoc(cliente.doc(ref, id));
    }
  }
}

async function _eliminarListasAlunos(alunos, descricao, remoteAlunoIds) {
  if (!currentUser || currentUser.role !== 'admin') {
    throw new Error('Apenas o Administrador pode eliminar alunos e notas.');
  }

  const idsAlunos = [...new Set((alunos || [])
    .filter(a => a && a.id !== undefined && a.id !== null)
    .map(a => String(a.id).trim())
    .filter(Boolean))];

  if (!idsAlunos.length) {
    toast('Não existem alunos válidos para eliminar.', 'info');
    return;
  }

  const notasLocais = await dbAll('notas');
  const idSet = new Set(idsAlunos);
  const notasAEliminar = (notasLocais || []).filter(
    n => n && n.id && idSet.has(String(n.alunoId))
  );

  const raw = _sgeConselhoRawClient();
  if (!raw || typeof raw.rpc !== 'function' || !raw.auth ||
      typeof raw.auth.getSession !== 'function' || window.__SGE_OFFLINE_MODE) {
    throw new Error('Supabase indisponível. Nenhum dado local foi eliminado.');
  }

  const sessao = await raw.auth.getSession();
  if (sessao.error || !sessao.data || !sessao.data.session) {
    throw new Error('Sessão Supabase inválida. Entre novamente.');
  }

  // Uma única transacção no servidor: notas e alunos são eliminados em conjunto.
  const resposta = await raw.rpc('sge_delete_students_with_grades', {
    p_student_ids: idsAlunos
  });

  if (resposta.error) {
    throw new Error(resposta.error.message || 'O Supabase recusou a eliminação.');
  }

  const resultado = resposta.data || {};
  const totalAlunos = Number(resultado.deleted_students) || 0;
  const totalNotas = Number(resultado.deleted_grades) || 0;

  // Só limpar IndexedDB depois da confirmação da transacção remota.
  for (const nota of notasAEliminar) {
    await dbDelLocalOnly('notas', nota.id);
  }
  for (const id of idsAlunos) {
    await dbDelLocalOnly('alunos', id);
  }

  _invalidarCache('alunos');
  _invalidarCache('notas');

  logAction(
    'eliminacao',
    'alunos',
    descricao + ': ' + totalAlunos + ' alunos e ' + totalNotas + ' registos de notas removidos.'
  );

  toast(
    totalAlunos + ' alunos e ' + totalNotas + ' registos de notas removidos do sistema e do Supabase.',
    'success'
  );

  loadAlunos();
  loadDash();
}
async function limparLista() {
  if (!currentUser || currentUser.role !== 'admin') {
    toast('Apenas o Administrador pode apagar a lista completa de uma turma.', 'error');
    return;
  }
  const classe = document.getElementById('al-cls').value;
  const turma = document.getElementById('al-trm').value;
  if (!classe || !turma) {
    toast('Seleccione uma classe e uma turma específicas antes de limpar a lista.', 'warning');
    return;
  }
  try {
    const [locais, remotos] = await Promise.all([dbAll('alunos'), _obterRegistosNuvem('alunos')]);
    const todos = new Map();
    (locais || []).concat(remotos || []).forEach(a => {
      if (a && a.id && a.classe === classe && a.turma === turma && a.anoLectivo === S.ano) todos.set(String(a.id), a);
    });
    const toDelete = [...todos.values()];
    if (!toDelete.length) {
      toast('Nenhum aluno encontrado nesta turma no ano lectivo actual.', 'info');
      return;
    }
    if (!confirm('⚠️ Apagar definitivamente ' + toDelete.length + ' aluno(s) da ' + (CLASSES_MAP[classe] || classe) + ' — Turma ' + turma + ' (' + S.ano + '), incluindo as respectivas notas?\n\nA operação será aplicada no sistema e no Supabase e não pode ser desfeita.')) return;
    await _eliminarListasAlunos(toDelete, 'Limpeza da ' + cls(classe) + ' Turma ' + turma, new Set(remotos.map(a => String(a.id))));
  } catch (e) {
    console.error('[SGE] Erro ao limpar lista:', e);
    toast('A lista não foi apagada por completo: ' + (e.message || e), 'error');
  }
}

async function apagarTodasListas() {
  if (!currentUser || currentUser.role !== 'admin') {
    toast('Apenas o Administrador pode apagar todas as listas.', 'error');
    return;
  }
  try {
    const [locais, remotos] = await Promise.all([dbAll('alunos'), _obterRegistosNuvem('alunos')]);
    const todos = new Map();
    (locais || []).concat(remotos || []).forEach(a => { if (a && a.id) todos.set(String(a.id), a); });
    const toDelete = [...todos.values()];
    if (!toDelete.length) {
      toast('Não existem listas de alunos para apagar.', 'info');
      return;
    }
    const confirmacao = prompt('OPERAÇÃO IRREVERSÍVEL: serão apagados TODOS os ' + toDelete.length + ' registos de alunos de TODOS os anos lectivos, bem como as notas associadas, no sistema e no Supabase.\n\nPara confirmar, escreva APAGAR TODAS AS LISTAS:');
    if (confirmacao !== 'APAGAR TODAS AS LISTAS') {
      toast('Operação cancelada. Nenhum registo foi apagado.', 'info');
      return;
    }
    await _eliminarListasAlunos(toDelete, 'Apagar todas as listas de alunos', new Set(remotos.map(a => String(a.id))));
  } catch (e) {
    console.error('[SGE] Erro ao apagar todas as listas:', e);
    toast('Não foi possível concluir a eliminação: ' + (e.message || e), 'error');
  }
}

// ========== CARTÕES VERTICAIS OTIMIZADOS ==========
async function loadCart(){
  // Ler config do cartão
  const _cartCor    = S.cartaoCor    || '#1e3a5f';
  const _cartCorTxt = S.cartaoCorTxt || '#ffffff';
  const _cartBi     = S.cartaoBi     || false;
  const _cartQr     = S.cartaoQr !== false; // true por defeito
  function _cartQrImg(proc) {
    if (!_cartQr || !proc) return '';
    const url = 'https://api.qrserver.com/v1/create-qr-code/?size=52x52&data='+encodeURIComponent(proc);
    return '<img src="'+url+'" style="width:52px;height:52px;border-radius:4px;background:#fff;padding:2px" alt="QR">';
  }
  function _cartBiRow(bi) {
    if (!_cartBi || !bi) return '';
    return '<div style="font-size:9px;margin-top:3px;opacity:.8">BI: '+bi+'</div>';
  }
  // O Cartão do Aluno segue a permissão geral da aba; não é exclusivo de DT.
  if (_sgeIsTeacherUser(currentUser) && !_sgeTeacherCanAccessDirectorTab('cartao')) {
    toast('Acesso negado. O administrador ainda não autorizou o Cartão do Aluno.', 'error');
    const cont = $('cart-container');
    cont.innerHTML = '<div class="empty"><div class="empty-ico">🔒</div><h3>Acesso Restrito</h3><p>Esta área não foi autorizada para a sua conta.</p></div>';
    return;
  }
  
  const alunosAno = await getAllAlunosAno();
  let alunos = alunosAno;
  const s = gv('cart-search').toLowerCase(), c = gv('cart-cls'), t = gv('cart-trm');
  if(s) alunos = alunos.filter(a => a.nome.toLowerCase().includes(s) || (a.processo||'').includes(s));
  if(c) alunos = alunos.filter(a => a.classe === c);
  if(t) alunos = alunos.filter(a => a.turma === t);
  
  // Ordenar por nome para definir número de ordem
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  // O nº do cartão é a posição na lista completa da turma (não muda com a pesquisa)
  const _cartNumero = new Map(), _cartContagem = new Map();
  window.sgeOrdenarAlunosPorLista(alunosAno).forEach(a => {
    const k = String(a.classe||'') + '|' + String(a.turma||'');
    _cartContagem.set(k, (_cartContagem.get(k)||0) + 1);
    _cartNumero.set(String(a.id), _cartContagem.get(k));
  });
  
  const cont = $('cart-container');
  if(!alunos.length){ cont.innerHTML = '<div class="empty"><div class="empty-ico">🪪</div><h3>Nenhum aluno</h3></div>'; return; }

  const sigHtml = S.insignia
    ? '<img class="sig-img" src="'+S.insignia+'" alt="Insígnia">'
    : '<span style="font-size:12px; display:block;">🏫</span>';

  // Grid de 3 colunas, quantas linhas forem necessárias
  const porPagina = 9; // 3x3 = 9 cartões por página
  const grupos = [];
  for(let i=0;i<alunos.length;i+=porPagina) {
    grupos.push(alunos.slice(i,i+porPagina));
  }

  let html = '<div id="cart-print-area">';

  grupos.forEach((grupo, pgIdx)=>{
    html += '<div class="cartao-grid-page" style="'+(pgIdx<grupos.length-1?'page-break-after:always':'')+'">';

    for(let i=0;i<grupo.length;i++){
      const a = grupo[i];
      // Número de ordem (i + 1 dentro do grupo + offset da página)
      const numeroOrdem = _cartNumero.get(String(a.id)) || ((pgIdx * porPagina) + i + 1);

      // Data de nascimento: formatar DD/MM/AAAA se existir, senão mostrar linha para preencher à mão
      let dnascHtml;
      if (a.dnasc) {
        const p = a.dnasc.split('-');
        const dnFmt = p.length === 3 ? p[2] + ' / ' + p[1] + ' / ' + p[0] : a.dnasc;
        dnascHtml = `<strong>${dnFmt}</strong>`;
      } else {
        dnascHtml = `<span style="display:inline-flex;gap:1px;align-items:baseline;letter-spacing:0">` +
          `<span style="border-bottom:1px solid #444;display:inline-block;width:20px">&nbsp;</span>` +
          `<span style="margin:0 1px">/</span>` +
          `<span style="border-bottom:1px solid #444;display:inline-block;width:20px">&nbsp;</span>` +
          `<span style="margin:0 1px">/</span>` +
          `<span style="border-bottom:1px solid #444;display:inline-block;width:32px">&nbsp;</span>` +
          `</span>`;
      }

      const nomeDisplay = a.nome;
      const classeInfo = `${cls(a.classe)} · Turma ${a.turma} · Nº ${numeroOrdem}`;
      const anoPeriodo = `${S.ano} · ${a.periodo || ''}`;
      
      html += `<div class="cartao-item">
        <div class="cartao-top">
          ${sigHtml}
          <div class="cab-line">${S.cab1}</div>
          <div class="cab-line">${S.cab2}</div>
          <div class="cab-line">${S.cab3}</div>
          <div class="cab-line">${S.cab4}</div>
          <div class="escola-line">${S.escola||''}</div>
          <div class="tipo-line">CARTÃO DE ESTUDANTE</div>
        </div>
        <div class="cartao-body">
          <div class="cartao-info">
            <div class="nome">${nomeDisplay}</div>
            <div class="classe-info">${classeInfo}</div>
            <div class="detalhe" style="font-size:9px">Data de nascimento:</div>
            <div class="detalhe" style="font-size:9px;margin-top:0">${dnascHtml}</div>
            <div class="detalhe">${anoPeriodo}</div>
          </div>
          ${a.foto
            ? '<img class="cartao-foto" src="'+a.foto+'" alt="foto">'
            : '<div class="cartao-foto-ph">📷</div>'
          }
        </div>
        <div class="cartao-footer">
          <div class="assin-label">O/A Director(a)</div>
          <div class="assin-linha"></div>
        </div>
      </div>`;
    }

    // Preencher slots vazios se necessário (para manter o grid alinhado)
    for(let i=grupo.length; i<porPagina; i++){
      html += '<div class="cartao-item empty-slot"></div>';
    }

    html += '</div>';
  });

  html += '</div>';
  html += '<div class="alert a-in mt no-print">ℹ️ '+alunos.length+' cartões gerados em '+grupos.length+' página(s) A4.</div>';
  cont.innerHTML = html;
}

// ========== USERS MANAGEMENT ==========
async function loadUsers(options={}) {
  if (!currentUser || currentUser.role !== 'admin' || !isVip) return;

  // O listener _iniciarListenerUsersPendentes já mantém o IndexedDB sincronizado.
  // Ao abrir a aba manualmente, fazer apenas uma leitura pontual da BD
  // se os dados locais puderem estar desactualizados (ex: primeiro carregamento da aba).
  if (options.refreshFromServer !== false && SB && isOnline) {
    try {
      const { db, collection, query, where, getDocs } = SB;
      // Buscar apenas pendentes e aprovados em duas queries separadas — evitar getDocs completo
      const [snapPend, snapAprov] = await Promise.all([
        getDocs(query(collection(db, 'users'), where('status', '==', 'pending'))),
        getDocs(query(collection(db, 'users'), where('status', '==', 'approved')))
      ]);
      const remotos=[...snapPend.docs,...snapAprov.docs].map(d=>d.data()).filter(u=>u&&u.id);
      // O Supabase ainda contém perfis legados duplicados por e-mail. O store
      // local tem índice único; escolhe a conta criada mais recentemente.
      const porEmail=new Map();
      remotos.forEach(u=>{
        const email=String(u.email||'').trim().toLowerCase();
        const anterior=porEmail.get(email);
        const rank=x=>Date.parse(x.createdAt||x.criadoEm||'')||Number(x._updatedAt)||0;
        if(!anterior||rank(u)>rank(anterior))porEmail.set(email,u);
      });
      await Promise.all([...porEmail.values()].map(u=>_sgeUpsertRemoteUser(u)));
    } catch(e) {
      console.warn('Erro ao buscar users BD:', e);
    }
  }

  const users = await dbAll('users');
  // Pré-calcular VIP fora do .map() (await não é válido dentro de .map() síncrono)
  const _sortedForVip = [...users].sort((a, b) => {
    const ca = a.createdAt || a.criadoEm || '';
    const cb = b.createdAt || b.criadoEm || '';
    return ca.localeCompare(cb);
  });
  const _vipUserId = (currentUser && isVip) ? currentUser.id : (_sortedForVip.length > 0 ? _sortedForVip[0].id : null);
  const _uSearch = (document.getElementById('users-search')?.value||'').toLowerCase();
  let pending = users.filter(u => u.status === 'pending');
  let approved = users.filter(u => u.status === 'approved' && u.id !== currentUser.id);
  const _uf = u => (u.nome||'').toLowerCase().includes(_uSearch)||(u.email||'').toLowerCase().includes(_uSearch);
  if (_uSearch) pending = pending.filter(_uf);
  let _rosterForUsers=null;
  try{_rosterForUsers=await _sgeGetTeacherRoster(false);}catch(e){console.warn('[SGE] Pesquisa de professores indisponível:',e.message);}
  const _rosterTeachersForUsers=_rosterForUsers?_sgeActiveTeacherRoster(_rosterForUsers):[];
  const _resolveRosterTeacherForUser=u=>{
    const linked=_rosterTeachersForUsers.filter(p=>String(p.authUserId||'')===String(u.id));
    if(linked.length)return linked.length===1?linked[0]:null;
    const matches=_rosterTeachersForUsers.filter(p=>_sgeNormTeacherName(p.nome)===_sgeNormTeacherName(u.nome));
    return matches.length===1&&(!matches[0].authUserId||String(matches[0].authUserId)===String(u.id))?matches[0]:null;
  };
  if(_rosterForUsers){
    const removedIds=new Set((Array.isArray(_rosterForUsers.removedTeacherAccountIds)?_rosterForUsers.removedTeacherAccountIds:[]).map(String));
    pending=pending.filter(u=>u.role!=='teacher'||!removedIds.has(String(u.id)));
    approved=approved.filter(u=>u.role!=='teacher'||(!removedIds.has(String(u.id))&&!!_resolveRosterTeacherForUser(u)));
  }else{
    pending=pending.filter(u=>u.role!=='teacher');
    approved=approved.filter(u=>u.role!=='teacher');
  }
  approved=approved.map(u=>{
    const p=u.role==='teacher'?_resolveRosterTeacherForUser(u):null;
    const assignments=p?_sgeTeacherAssignments(p):[];
    return {...u,nome:p?.nome||u.nome,_teacherRoster:p||null,_assignments:assignments,sexo:u.sexo||(p&&p.sexo)||''};
  });
  if (_uSearch) approved = approved.filter(_uf);
  const _usSort=document.getElementById('users-sort'),_usClass=document.getElementById('users-filter-class'),_usTurma=document.getElementById('users-filter-turma'),_usGender=document.getElementById('users-filter-gender');
  const _sortVal=_usSort?.value||'alpha',_classVal=_usClass?.value||'',_turmaVal=_usTurma?.value||'',_genderVal=_usGender?.value||'';
  const _cmpUser=(a,b)=>String(a||'').localeCompare(String(b||''),'pt',{numeric:true,sensitivity:'base'});
  const _classes=[...new Set(approved.flatMap(u=>(u._assignments||[]).map(x=>x.classe)))].sort(_cmpUser);
  const _turmas=[...new Set(approved.flatMap(u=>(u._assignments||[]).map(x=>x.turma)))].sort(_cmpUser);
  if(_usClass)_usClass.innerHTML='<option value="">Todas as classes</option>'+_classes.map(c=>'<option value="'+c+'">'+escHTML(CLASSES_MAP[c]||c)+'</option>').join('');
  if(_usTurma)_usTurma.innerHTML='<option value="">Todas as turmas</option>'+_turmas.map(t=>'<option value="'+t+'">Turma '+t+'</option>').join('');
  if(_usClass)_usClass.value=_classVal;
  if(_usTurma)_usTurma.value=_turmaVal;
  if(_usSort)_usSort.value=_sortVal;
  if(_usGender)_usGender.value=_genderVal;
  approved=approved.filter(u=>
    (!_classVal||(u._assignments||[]).some(x=>x.classe===_classVal)||(u.classes||[]).includes(_classVal))&&
    (!_turmaVal||(u._assignments||[]).some(x=>x.turma===_turmaVal)||(u.turmas||[]).includes(_turmaVal))&&
    (!_genderVal||String(u.sexo||'').toUpperCase()===_genderVal)
  );
  approved.sort((a,b)=>{
    if(_sortVal==='class')return _cmpUser((a._assignments||[]).map(x=>x.classeLabel).sort(_cmpUser)[0]||(a.classes||[]).map(x=>CLASSES_MAP[x]||x).sort(_cmpUser)[0]||'',(b._assignments||[]).map(x=>x.classeLabel).sort(_cmpUser)[0]||(b.classes||[]).map(x=>CLASSES_MAP[x]||x).sort(_cmpUser)[0]||'')||_cmpUser(a.nome,b.nome);
    if(_sortVal==='turma')return _cmpUser((a._assignments||[]).map(x=>x.turma).sort(_cmpUser)[0]||(a.turmas||[]).sort(_cmpUser)[0]||'',(b._assignments||[]).map(x=>x.turma).sort(_cmpUser)[0]||(b.turmas||[]).sort(_cmpUser)[0]||'')||_cmpUser(a.nome,b.nome);
    if(_sortVal==='gender')return _cmpUser(a.sexo||'',b.sexo||'')||_cmpUser(a.nome,b.nome);
    return _cmpUser(a.nome,b.nome);
  });
  [_usSort,_usClass,_usTurma,_usGender].forEach(el=>{if(el&&el.dataset.bound!=='1'){el.dataset.bound='1';el.addEventListener('change',loadUsers);}});
  
  const pendingDiv = document.getElementById('users-pending');
  const approvedDiv = document.getElementById('users-approved');
  
  pendingDiv.innerHTML = pending.length ? pending.map(u => {
    const isAdminAccount = u.role === 'admin';
    const canApprove = !isAdminAccount || isVip;
    return `
    <div class="user-card" style="background:var(--bg2);border-radius:8px;padding:12px;margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div>
        <div style="font-weight:700;font-size:13px">${u.nome} ${isAdminAccount ? '<span style="font-size:10px;background:#f59e0b;color:#fff;padding:1px 7px;border-radius:10px;margin-left:4px">ADMIN</span>' : ''}</div>
        <div style="font-size:11px;color:var(--tx3)">${u.email}</div>
        <div style="font-size:11px;color:var(--tx3)">${u.cargo}</div>
        ${u.disciplinas && u.disciplinas.length ? '<div style="font-size:11px;color:var(--ac2)">'+u.disciplinas.join(', ')+'</div>' : ''}
        ${isAdminAccount && !isVip ? '<div style="font-size:10px;color:#f59e0b;margin-top:4px">🔒 Aprovação requer admin VIP</div>' : ''}
      </div>
      <div style="display:flex;gap:6px">
        ${canApprove ? `<button class="btn btn-g btn-xs approve-btn" data-user="${u.id}">✅ Aprovar</button>` : `<button class="btn btn-s btn-xs" disabled style="opacity:0.4" title="Apenas VIP pode aprovar admins">🔒 Aprovar</button>`}
        <button class="btn btn-d btn-xs reject-btn" data-user="${u.id}">❌ Rejeitar</button>
      </div>
    </div>
  `}).join('') : '<div class="empty"><div class="empty-ico">👤</div><h3>Nenhum pendente</h3></div>';
  
  approvedDiv.innerHTML = approved.length ? approved.map(u => {
    const discTag = u.disciplinas && u.disciplinas.length
      ? '<div style="font-size:11px;color:var(--ac2);margin-top:3px">📚 '+u.disciplinas.join(', ')+'</div>'
      : (u.role === 'teacher' ? '<div style="font-size:11px;color:#f59e0b;margin-top:3px">⚠️ Sem disciplinas definidas</div>' : '');
    const profBadge = u.role === 'teacher' ? '<span style="font-size:10px;background:#3b82f6;color:#fff;padding:1px 7px;border-radius:10px;margin-left:4px">PROF</span>' : '';
    const discBtn = u.role === 'teacher'
      ? '<button class="btn btn-s btn-xs btn-edit-discs" data-uid="'+u.id+'" data-nome="'+u.nome.replace(/"/g,'&quot;')+'" data-discs="'+encodeURIComponent(JSON.stringify(u.disciplinas||[]))+'" data-classes="'+encodeURIComponent(JSON.stringify(u.classes||[]))+'" data-turmas="'+encodeURIComponent(JSON.stringify(u.turmas||[]))+'">📚 Disciplinas</button>'
      : '';
    // ── FIX2: Verificar se este utilizador é o VIP (primeiro admin criado) ──
    // O botão eliminar NÃO é mostrado para o utilizador VIP, excepto ao próprio VIP
    const isThisUserVip = u.id === _vipUserId;
    // Só mostrar botão eliminar se: o utilizador alvo NÃO é VIP, OU quem está a ver É o próprio VIP
    const podeEliminar = !isThisUserVip || isVip;
    const btnEliminar = podeEliminar
      ? '<button class="btn btn-d btn-xs" data-delete="'+u.id+'">🗑️ Eliminar</button>'
      : '<span style="font-size:10px;color:#f59e0b;padding:2px 6px;background:rgba(245,158,11,.12);border-radius:6px" title="Conta protegida — apenas VIP pode eliminar">👑 VIP</span>';
    return '<div class="user-card" style="background:var(--bg2);border-radius:8px;padding:12px;margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">'
      + '<div style="flex:1;min-width:0">'
      + '<div style="font-weight:700;font-size:13px">'+(u.role==='teacher'&&u._teacherRoster?'<button type="button" class="btn-link btn-approved-teacher" data-teacher="'+escAttr(_sgeNormTeacherName(u.nome))+'" style="border:0;background:none;color:var(--tx);font-weight:700;cursor:pointer;padding:0">'+escHTML(u.nome)+'</button>':escHTML(u.nome))+' '+profBadge+(isThisUserVip ? ' <span style="font-size:10px;background:#f59e0b;color:#fff;padding:1px 7px;border-radius:10px;margin-left:4px">👑 VIP</span>' : '')+'</div>'
      + '<div style="font-size:11px;color:var(--tx3)">'+u.email+'</div>'
      + '<div style="font-size:11px;color:var(--tx3)">'+u.cargo+'</div>'
      + discTag
      + '</div>'
      + '<div style="display:flex;gap:6px;flex-wrap:wrap">'
      + discBtn
      + '<button class="btn btn-s btn-xs btn-edit-user" data-uid="'+u.id+'" data-nome="'+escAttr(u.nome||'')+'">✏️ Editar</button>'
      + '<button class="btn btn-s btn-xs btn-notif-user" data-uid="'+u.id+'" title="Reenviar notificação de aprovação">🔔</button>'
      + btnEliminar
      + '</div>'
      + '</div>';
  }).join('') : '<div class="empty"><div class="empty-ico">👤</div><h3>Nenhum aprovado</h3></div>';
  
  document.querySelectorAll('.btn-approved-teacher').forEach(btn=>btn.addEventListener('click',()=>{
    const p=(_rosterForUsers?.profs||[]).find(x=>_sgeNormTeacherName(x.nome)===btn.dataset.teacher);
    if(p)_sgeOpenTeacherDetail(p);
  }));
  document.querySelectorAll('.approve-btn').forEach(btn => {
    btn.addEventListener('click', () => approveUser(btn.dataset.user));
  });
  document.querySelectorAll('.reject-btn').forEach(btn => {
    btn.addEventListener('click', () => rejectUser(btn.dataset.user));
  });
  document.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', () => deleteUser(btn.dataset.delete));
  });
  // Botões editar nome/cargo
  document.querySelectorAll('.btn-edit-user').forEach(btn => {
    btn.addEventListener('click', () => _abrirModalEditarUser(btn.dataset.uid, btn.dataset.nome));
  });
  // Botões notificar aprovação
  document.querySelectorAll('.btn-notif-user').forEach(btn => {
    btn.addEventListener('click', async () => {
      const _uid = btn.dataset.uid;
      if (!SB || !isOnline) { toast('Sem ligação. Não é possível notificar.','error'); return; }
      try {
        const _uObj = await dbGet('users', _uid);
        if (_uObj) { _uObj.pendingNotif=true; _uObj.notifTs=Date.now(); await fbWrite('users',_uid,_uObj); await dbPut('users',_uObj); }
        toast('Notificação enviada!','success');
      } catch(e) { toast('Erro ao notificar: '+e.message,'error'); }
    });
  });
  // Botão editar disciplinas (apenas VIP)
  if (isVip) {
    document.querySelectorAll('.btn-edit-discs').forEach(btn => {
      btn.addEventListener('click', () => {
        const discsAtuais   = JSON.parse(decodeURIComponent(btn.dataset.discs   || '%5B%5D'));
        const classesAtuais = JSON.parse(decodeURIComponent(btn.dataset.classes || '%5B%5D'));
        const turmasAtuais  = JSON.parse(decodeURIComponent(btn.dataset.turmas  || '%5B%5D'));
        abrirModalDisciplinas(btn.dataset.uid, btn.dataset.nome, discsAtuais, classesAtuais, turmasAtuais);
      });
    });
  } else {
    document.querySelectorAll('.btn-edit-discs').forEach(btn => { btn.style.display = 'none'; });
  }
}

// ── Gestão de disciplinas de professores (VIP only) ──
function abrirModalDisciplinas(uid, nome, discsAtuais, classesAtuais, turmasAtuais) {
  const allDiscs = ['Língua Portuguesa','Língua Inglesa','Língua Francesa',...DISC_BASE.slice(1)];
  const checks = allDiscs.map(d => {
    const checked = discsAtuais.includes(d) ? 'checked' : '';
    return '<label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer;font-size:13px">'
      + '<input type="checkbox" class="disc-chk" value="'+d+'" '+checked+' style="width:15px;height:15px"> '+d+'</label>';
  }).join('');
  const classesArr = classesAtuais || [];
  const clsChecks = CLASSES_LIST.map(c => {
    const checked = classesArr.includes(c) ? 'checked' : '';
    return '<label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer;font-size:13px">'
      + '<input type="checkbox" class="cls-chk" value="'+c+'" '+checked+' style="width:15px;height:15px"> '+CLASSES_MAP[c]+'</label>';
  }).join('');
  const turmasArr = turmasAtuais || [];
  const trmChecks = TURMAS.map(t => {
    const checked = turmasArr.includes(t) ? 'checked' : '';
    return '<label style="display:inline-flex;align-items:center;gap:6px;padding:4px 8px;cursor:pointer;font-size:13px">'
      + '<input type="checkbox" class="trm-chk" value="'+t+'" '+checked+' style="width:15px;height:15px"> '+t+'</label>';
  }).join('');
  const mo = document.createElement('div');
  mo.className = 'mo';
  mo.id = 'mo-discs-tmp';
  const removeCmd = "document.getElementById('mo-discs-tmp').remove()";
  mo.innerHTML = '<div class="mo-box sm"><div class="mo-hd"><div class="mo-title">📚 Disciplinas, Classes e Turmas de '+nome+'</div><button class="mo-close" onclick="'+removeCmd+'">✕</button></div>'
    + '<div style="max-height:420px;overflow-y:auto;padding:8px 0">'
    + '<div style="font-size:11px;font-weight:700;color:var(--ac2);margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px">Disciplinas</div>'
    + checks
    + '<div style="font-size:11px;font-weight:700;color:var(--ac2);margin:12px 0 6px;text-transform:uppercase;letter-spacing:.5px">Classes que lecciona</div>'
    + clsChecks
    + '<div style="font-size:11px;font-weight:700;color:var(--ac2);margin:12px 0 6px;text-transform:uppercase;letter-spacing:.5px">Turmas que lecciona</div>'
    + '<div style="display:flex;flex-wrap:wrap;gap:2px">'+trmChecks+'</div>'
    + '</div>'
    + '<div style="font-size:11px;color:var(--tx3);padding:6px 0">Seleccione as disciplinas, classes e turmas que este professor lecciona.</div>'
    + '<div class="mo-ft"><button class="btn btn-s" onclick="'+removeCmd+'">Cancelar</button>'
    + '<button class="btn btn-p" id="btn-salvar-discs-tmp">💾 Guardar</button></div></div>';
  document.body.appendChild(mo);
  mo.style.display = 'flex';
  mo.querySelector('#btn-salvar-discs-tmp').addEventListener('click', async () => {
    const selecionadas = [...mo.querySelectorAll('.disc-chk:checked')].map(c => c.value);
    const classesSel  = [...mo.querySelectorAll('.cls-chk:checked')].map(c => c.value);
    const turmasSel   = [...mo.querySelectorAll('.trm-chk:checked')].map(c => c.value);
    await salvarDisciplinasProfessor(uid, selecionadas, classesSel, turmasSel);
    mo.remove();
    loadUsers();
    loadDefProfDiscs();
    (window.renderDiscsPorClasse || renderDiscsPorClasse)();
  });
}

async function salvarDisciplinasProfessor(uid, disciplinas, classes, turmas) {
  const user = await dbGet('users', uid);
  if (!user) return;
  user.disciplinas = disciplinas;
  if (classes !== undefined) user.classes = classes;
  if (turmas !== undefined) user.turmas = turmas;
  user._updatedAt = Date.now();
  fbWrite('users', user.id, user); // BD primeiro
  await dbPut('users', user);
  scheduleAutoSync();
  logAction('edicao','utilizadores','Disciplinas actualizadas para: '+user.nome+' → '+(disciplinas.join(', ')||'(nenhuma)'));
  toast('Disciplinas guardadas para '+user.nome+'!','success');
}

async function approveUser(id) {
  // Buscar da BD para ter a versão mais actual
  let user = null;
  if (SB && isOnline) {
    try {
      const { db, doc, getDoc, collection } = SB;
      const snap = await getDoc(doc(collection(db, 'users'), id));
      if (snap.exists()) user = snap.data();
    } catch(e) {}
  }
  if (!user) user = await dbGet('users', id);
  if (!user) return;

  // Só admin VIP pode aprovar outros administradores
  if (user.role === 'admin' && !isVip) {
    toast('🔒 Apenas o administrador VIP pode aprovar outras contas de administrador.', 'error');
    return;
  }

  user.status = 'approved';
  user._updatedAt = Date.now();

  // Guardar na BD PRIMEIRO (fonte primária) — utilizador pode fazer login imediatamente
  let savedFB = false;
  if (SB && isOnline) {
    try {
      const { db, doc, setDoc, collection } = SB;
      await setDoc(doc(collection(db, 'users'), user.id), user);
      savedFB = true;
    } catch(e) { console.warn('approveUser BD:', e); }
  }
  await dbPut('users', user);
  if (!savedFB) { fbWrite('users', user.id, user); scheduleAutoSync(); }

  logAction('aprovacao','utilizadores','Aprovado: '+user.nome+' ('+user.cargo+')');
  toast('Utilizador aprovado' + (savedFB ? ' e guardado na nuvem!' : ' localmente. A sincronizar...'), 'success');
  loadUsers();
}

async function rejectUser(id) {
  await dbDel('users', id);
  if (SB && isOnline) {
    try {
      const { db, doc, collection, deleteDoc } = SB;
      await deleteDoc(doc(collection(db, 'users'), id));
    } catch(e) { console.warn('Erro BD rejectUser:', e); }
  } else {
    scheduleAutoSync();
  }
  logAction('rejeicao','utilizadores','Registo rejeitado/removido');
  toast('Utilizador rejeitado.', 'info');
  loadUsers();
}

async function deleteUser(id) {
  if (!confirm('Tem certeza que deseja eliminar este utilizador?')) return;
  
  // 1. Apagar da BD PRIMEIRO (fonte de verdade)
  if (SB && isOnline) {
    try {
      const { db, doc, collection, deleteDoc } = SB;
      await deleteDoc(doc(collection(db, 'users'), id));
    } catch(e) {
      toast('Erro ao apagar da nuvem: ' + e.message, 'error');
      return; // Não apagar local se falhou na BD
    }
  }
  
  // 2. Só depois apagar local
  await dbDel('users', id);
  
  logAction('eliminacao','utilizadores','Eliminado utilizador ID:'+id);
  toast('Utilizador eliminado definitivamente.', 'info');
  loadUsers();
}

// ========== UTILS ==========
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2,8); }
function gv(id) { const e=document.getElementById(id); return e ? e.value.trim() : ''; }
function sv(id,v) { const e=document.getElementById(id); if(e) e.value=v||''; }
function $(id) { return document.getElementById(id); }

function idade(dnasc) {
  if (!dnasc) return '--';
  const n = new Date(dnasc+'T00:00:00'), h = new Date();
  let a = h.getFullYear()-n.getFullYear();
  if(h.getMonth()<n.getMonth()||(h.getMonth()===n.getMonth()&&h.getDate()<n.getDate())) a--;
  return a;
}

function fmtDate(d) {
  if(!d) return '--';
  return new Date(d+'T00:00:00').toLocaleDateString('pt-AO');
}

function cls(c) {
  // Respeita nomes personalizados definidos em Disciplinas por Classe (VIP)
  if (S && S.classeNomes && S.classeNomes[c]) return S.classeNomes[c];
  return CLASSES_MAP[c]||c;
}

function discs(aluno) {
  const DISC_EJA_BASE = ['Língua Portuguesa','Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral'];
  // Ordem oficial das disciplinas
  const DISC_ORDER = ['Língua Portuguesa','Língua Inglesa','Língua Francesa','Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];

  // A língua é determinada pela matrícula da turma; na ausência desta,
  // usa-se a opção registada no aluno. Normalizar rótulos evita tratar
  // "Língua Francesa" como Inglês por não ser exactamente "Francês".
  const dtTurma = (S.directores||[]).find(d => d.classe === (aluno&&aluno.classe) && d.turma === (aluno&&aluno.turma));
  const linguaRaw = (aluno && aluno._historicalLanguageOverride) || (dtTurma && dtTurma.lingua) || (aluno && aluno.lingua) || '';
  const lng = /fran[cç]/i.test(String(linguaRaw)) ? 'Língua Francesa' : 'Língua Inglesa';

  let lista;
  if (aluno && S.discsPorClasse && S.discsPorClasse[aluno.classe] && S.discsPorClasse[aluno.classe].length > 0) {
    lista = [...S.discsPorClasse[aluno.classe]];
    // Substituir a língua estrangeira na lista pela definida na turma
    const temIng = lista.includes('Língua Inglesa');
    const temFra = lista.includes('Língua Francesa');
    if (temIng || temFra) {
      lista = lista.filter(d => d !== 'Língua Inglesa' && d !== 'Língua Francesa');
      lista.push(lng); // adicionar apenas a língua correcta
    } else if (aluno && ['7','8','9','EJA1','EJA2'].includes(aluno.classe)) {
      // Os modelos oficiais destes ciclos exigem uma língua estrangeira activa.
      lista.push(lng);
    }
  } else {
    lista = [...(aluno&&aluno.classe==='EJA1'?DISC_EJA_BASE:DISC_BASE)];
    lista.splice(1, 0, lng); // insere língua estrangeira na posição 1
  }
  if(aluno&&aluno.classe==='EJA1'){
    lista=lista.filter(d=>!_sgeIsEducacaoFisica(d)).map(d=>/laboral/i.test(String(d))?'Ed. Laboral':d);
    if(!lista.some(d=>/laboral/i.test(String(d))))lista.push('Ed. Laboral');
  }

  // O modelo oficial da 9.ª Classe analisado é a variante "Sem Empreend.".
  // Não deixar uma disciplina configurada localmente alterar esse currículo.
  if (aluno && aluno.classe === '9') {
    lista = lista.filter(d => !/empreendedorismo/i.test(String(d||'')));
  }

  // Reordenar pela ordem oficial
  return lista.sort((a, b) => {
    const ia = DISC_ORDER.indexOf(a), ib = DISC_ORDER.indexOf(b);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    if (a === 'Língua Inglesa' && b === 'Língua Francesa') return lng === 'Língua Inglesa' ? -1 : 1;
    if (a === 'Língua Francesa' && b === 'Língua Inglesa') return lng === 'Língua Francesa' ? -1 : 1;
    return ia - ib;
  });
}

function pNota(v) {
  if(v===''||v===null||v===undefined) return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : Math.min(20, Math.max(0, n));
}

function calcMT(mac, npt) {
  const m = pNota(mac), n = pNota(npt);
  if(m===null && n===null) return null;
  // Os modelos oficiais arredondam cada MT a inteiro.
  return Math.round(((m||0)+(n||0))/2);
}

function calcMFD(t1,t2,t3) {
  const v1=pNota(t1),v2=pNota(t2),v3=pNota(t3);
  if(v1===null&&v2===null&&v3===null) return null;
  // A MFD é a média das três MT, arredondada a inteiro.
  return Math.round(((v1||0)+(v2||0)+(v3||0))/3);
}

function _sgeIsEducacaoFisica(disc) {
  return /^(?:ed\.?\s*f[ií]sica|educ\.?\s*f[ií]sica|educa[cç][aã]o\s*f[ií]sica)$/i.test(String(disc||'').trim());
}

// A pauta trimestral do EJA não inclui Educação Física, em nenhum dos dois anos.
function _sgeDiscsPautaTrimestral(aluno) {
  const lista = discs(aluno);
  if (!aluno || !['EJA1','EJA2'].includes(String(aluno.classe || ''))) return lista;
  return lista.filter(d => !_sgeIsEducacaoFisica(d));
}
window._sgeDiscsPautaTrimestral = _sgeDiscsPautaTrimestral;

// Currículos fixos dos dois modelos oficiais de exame.
// A língua é a opção já resolvida por discs(); PE não entra no EJA.
function _sgeDiscsResultado(aluno) {
  const lista = discs(aluno);
  const lingua = lista.find(d => d === 'Língua Inglesa' || d === 'Língua Francesa') || 'Língua Inglesa';
  if (aluno && aluno.classe === '9') {
    return ['Língua Portuguesa',lingua,'Matemática','Biologia','Física','Química','Geografia','História','Ed. Física','E.M.C','E.V.P','Ed. Laboral'];
  }
  if (aluno && (aluno.classe === 'EJA1' || aluno.classe === 'EJA2')) {
    return ['Língua Portuguesa',lingua,'Matemática','Biologia','Física','Química','Geografia','História','E.M.C','E.V.P','Ed. Laboral'];
  }
  return lista;
}

function calcMediaGeral(aluno, notas, ano) {
  const isEJA = aluno.classe === 'EJA1' || aluno.classe === 'EJA2';
  const dd = _sgeDiscsResultado(aluno);
  let tot = 0;
  const isExame = aluno.classe==='9' || aluno.classe==='EJA2';
  const _isMap = notas instanceof Map;
  dd.forEach(d => {
    const n = _isMap ? getN_map(notas, aluno.id, d, ano) : getN(notas, aluno.id, d, ano);
    const mfd = calcMFD(n.mt1, n.mt2, n.mt3);
    const mark = _sgeNotaFinalOficial(aluno,d,n,ano,mfd,isExame);
    tot += (mark !== null ? mark : 0);
  });
  // Francês e Inglês são alternativas: apenas a língua matriculada ocupa um lugar.
  const temLingua = dd.includes('Língua Inglesa') || dd.includes('Língua Francesa');
  const semLingua = dd.filter(d => d !== 'Língua Inglesa' && d !== 'Língua Francesa').length;
  // Os modelos de exame têm divisores fixos: 12 disciplinas na 9.ª e 11 no EJA.
  const numDisc = isEJA ? 11 : (aluno.classe === '9' ? 12 : (semLingua + (temLingua ? 1 : 0) || 12));
  const media = tot / numDisc;
  // Nos modelos de exame, a média geral oficial é arredondada a inteiro.
  return isExame ? Math.round(media) : Math.round(media * 100) / 100;
}

function notaKey(aid,disc,ano) { return aid+'__'+disc+'__'+(ano||'').replace(/\//g,'_'); }

// Mapa de nomes equivalentes para disciplinas (normalização)
const _DISC_ALIAS = {
  'Educação Física': 'Ed. Física', 'Ed. Fisica': 'Ed. Física', 'Educ. Física': 'Ed. Física',
  'E.M.C.': 'E.M.C', 'EMC': 'E.M.C', 'Educação Moral e Cívica': 'E.M.C',
  'E.V.P.': 'E.V.P', 'EVP': 'E.V.P', 'Educação Visual e Plástica': 'E.V.P',
  'Ed. Laboral': 'Ed. Laboral', 'Educação Laboral': 'Ed. Laboral',
  'Língua Inglesa': 'Língua Inglesa', 'Inglês': 'Língua Inglesa',
  'Língua Francesa': 'Língua Francesa', 'Francês': 'Língua Francesa',
};
function _normDisc(d) { return _DISC_ALIAS[d] || d; }

function getN(notas, aid, disc, ano) {
  const discNorm = _normDisc(disc);
  const fallback = {id:notaKey(aid,discNorm,ano),alunoId:aid,disciplina:discNorm,anoLectivo:ano,
     mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null,ne:null,rec:null};
  // Procurar com nome normalizado primeiro, depois nome original
  let found = notas.find(n=>n&&!Array.isArray(n)&&n.id===notaKey(aid,discNorm,ano));
  if (!found && discNorm !== disc) {
    found = notas.find(n=>n&&!Array.isArray(n)&&n.id===notaKey(aid,disc,ano));
  }
  // Procurar também pelo alias inverso (ex: guardou com 'Educação Física', procura 'Ed. Física')
  if (!found) {
    const altKey = Object.entries(_DISC_ALIAS).find(([k,v])=>v===discNorm && k!==discNorm);
    if (altKey) found = notas.find(n=>n&&!Array.isArray(n)&&n.id===notaKey(aid,altKey[0],ano));
  }
  if (!found) return fallback;
  // Garantir que todos os campos MT/MAC/NPT são números ou null (nunca undefined)
  ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'].forEach(c => { if (found[c] === undefined) found[c] = null; });
  return found;
}

// ── Performance: Mapa de notas por chave (O(1) lookup) ──────────────────────
function _buildNotasMap(notas) {
  const m = new Map();
  notas.forEach(n => { if(n && !Array.isArray(n) && n.id) m.set(n.id, n); });
  return m;
}
function getN_map(notasMap, aid, disc, ano) {
  const discNorm = _normDisc(disc);
  const fallback = {id:notaKey(aid,discNorm,ano),alunoId:aid,disciplina:discNorm,anoLectivo:ano,
     mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null,ne:null,rec:null};
  let found = notasMap.get(notaKey(aid,discNorm,ano));
  if (!found && discNorm !== disc) found = notasMap.get(notaKey(aid,disc,ano));
  if (!found) {
    const altKey = Object.entries(_DISC_ALIAS).find(([k,v])=>v===discNorm && k!==discNorm);
    if (altKey) found = notasMap.get(notaKey(aid,altKey[0],ano));
  }
  if (!found) return fallback;
  ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'].forEach(c => { if(found[c]===undefined) found[c]=null; });
  return found;
}

// ── EJA/9ª: nota final efectiva (REC > MT_exame > MFD) ──────────────────────
// NE null é tratado como 0 quando MFD existe (espaço sem nota = 0 na pauta)
function calcNotaFinalEJA(nota, mfd) {
  if(nota.rec !== null && nota.rec !== undefined && nota.rec !== '') return Math.round(Number(nota.rec));
  // Fórmula Excel: se MFD e NE estão ambas vazias, MFED fica vazia;
  // se apenas uma existe, a parcela em falta vale zero na ponderação 60/40.
  const temMFD = mfd !== null && mfd !== undefined && mfd !== '';
  const temNE = nota.ne !== null && nota.ne !== undefined && nota.ne !== '';
  if (!temMFD && !temNE) return null;
  const mf = temMFD ? Number(mfd) : 0;
  const ne = temNE ? Number(nota.ne) : 0;
  return Math.round(Math.round(mf)*0.6 + ne*0.4);
}

// ── Exposição global para módulos externos (melhorias v3.3) ──────────────
function _exposeGlobals() {
  window.S              = S;
  window.calcMFD        = calcMFD;
  window.calcNotaFinalEJA = calcNotaFinalEJA;
  window._buildNotasMap   = _buildNotasMap;
  window.getN_map         = getN_map;
  window.calcMT         = calcMT;
  window.discs          = discs;
  window.getN           = getN;
  window.currentUser    = currentUser;
  window.CLASSES_MAP    = CLASSES_MAP;
  window.CLASSES_LIST   = CLASSES_LIST;
  window.DISC_BASE      = DISC_BASE;
  window.dbAll          = dbAll;
  window.dbGet          = dbGet;
  window.ensureDB       = ensureDB;
  window.initDB         = initDB;
  window.toast          = toast;
  window.fmtDate        = fmtDate;
  window.gerarCab       = gerarCab;
  window.getAllAlunosAno = getAllAlunosAno;
  window.getAllNotasAno  = getAllNotasAno;
  window.calcSit        = calcSit;
  window.cls            = cls;
  window.idade          = idade;
  window.dbByIdx        = dbByIdx;
  window.dbPut          = dbPut;
  window.dbPutRemote    = dbPutRemote;
  window.dbDel          = dbDel;
  window.backup         = backup;
  window.saveCfg        = saveCfg;
  window.applySettings  = applySettings;
  window.logAction      = logAction;
  window.openMo         = openMo;
  window.closeMo        = closeMo;
  window.loadDash       = loadDash;
  window.loadAlunos     = loadAlunos;
  window.loadMP         = loadMP;
  window.loadPT         = loadPT;
  window.loadPG         = loadPG;
  window.loadEst        = loadEst;
  window.gv             = gv;
  window.toast          = toast;
  window.fbWrite        = fbWrite;
  window.uid            = uid;
  window.gerarProc      = gerarProc;
  window.findMasterIdByNome = findMasterIdByNome;
  window.saveNota       = saveNota;
  window.scheduleAutoSync = scheduleAutoSync;
  window.popClasses     = popClasses;
  window._detectarSexo  = _detectarSexo;
  window._iniciarListenerNotasTempoReal = typeof _iniciarListenerNotasTempoReal !== 'undefined' ? _iniciarListenerNotasTempoReal : null;
  window.printArea      = printArea;
  window.saveCfg        = saveCfg;
  window.salvarControlo = salvarControlo;
  window.TURMAS         = TURMAS;
  // showTab, loadDash, flushSyncQueue definidos mais adiante — expor via proxy lazy
  window._sgeInternal   = window._sgeInternal || {};
  window._sgeInternal.getShowTab        = () => typeof showTab === 'function' ? showTab : null;
  window._sgeInternal.getLoadDash       = () => typeof loadDash === 'function' ? loadDash : null;
  window._sgeInternal.getFlushSyncQueue = () => typeof flushSyncQueue === 'function' ? flushSyncQueue : null;
  window._sgeInternal.getDbAll          = () => dbAll;

  // ── Controlo de quota BD — expor globalmente (necessário para onclick no HTML) ──
  window._pausarSupabaseManual    = _pausarSupabaseManual;
  window._retomarSupabaseManual   = _retomarSupabaseManual;
  window._atualizarBotaoPausa     = _atualizarBotaoPausa;
  window._tentarReactivarListeners = _tentarReactivarListeners;
  window._actualizarBarraQuota    = _actualizarBarraQuota;
  window._actualizarContadoresPausa = _actualizarContadoresPausa;
  window._isQuotaExcedida         = _isQuotaExcedida;
  window._isSupabaseManualPaused = () => _sbManualPaused;
  window._quotaOpsToday           = _quotaOpsToday;
  window._quotaAddOps             = _quotaAddOps;
}
// Chamar imediatamente e também após login (currentUser muda)
_exposeGlobals();

// ── Aplicar tipografia dos documentos ────────────────────────
function _applyDocFont() {
  const Sv = (typeof S === 'function') ? S() : S;
  const tipografias = Sv.docTipografias || {};
  const certTf = tipografias['certificado'] || {};
  const ff  = certTf.fontFamily    || "'Times New Roman', Times, serif";
  const fs  = certTf.fontSize      || '11.5px';
  const fst = certTf.fontSizeTable || '10px';
  const fsh = certTf.fontSizeTitle || '14px';
  const root = document.documentElement;
  root.style.setProperty('--doc-font-family',     ff);
  root.style.setProperty('--doc-font-size-base',  fs);
  root.style.setProperty('--doc-font-size-table', fst);
  root.style.setProperty('--doc-font-size-title', fsh);
  const _TYPO_IDS = ['certificado','pautageral','pautatrim','minipauta','boletim','termo','cartao','lista'];
  const _TYPO_DEF = {
    certificado:{ fontFamily:"'Times New Roman', Times, serif", fontSize:'11.5px', fontSizeTable:'10px', fontSizeTitle:'14px' },
    pautageral: { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px', fontSizeTitle:'12px' },
    pautatrim:  { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px', fontSizeTitle:'12px' },
    minipauta:  { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px', fontSizeTitle:'11px' },
    boletim:    { fontFamily:'Arial, sans-serif', fontSize:'11px', fontSizeTable:'10px', fontSizeTitle:'13px' },
    termo:      { fontFamily:'Arial, sans-serif', fontSize:'11px', fontSizeTable:'10px', fontSizeTitle:'13px' },
    cartao:     { fontFamily:'Arial, sans-serif', fontSize:'9px', fontSizeTable:'8px', fontSizeTitle:'11px' },
    lista:      { fontFamily:'Arial, sans-serif', fontSize:'10px', fontSizeTable:'9px', fontSizeTitle:'12px' },
  };
  _TYPO_IDS.forEach(function(docId) {
    var tf = tipografias[docId] || _TYPO_DEF[docId] || {};
    root.style.setProperty('--doc-ff-'  + docId, tf.fontFamily    || 'Arial, sans-serif');
    root.style.setProperty('--doc-fs-'  + docId, tf.fontSize      || '11px');
    root.style.setProperty('--doc-fst-' + docId, tf.fontSizeTable || '10px');
    root.style.setProperty('--doc-fsh-' + docId, tf.fontSizeTitle || '13px');
  });
}
window._applyDocFont = _applyDocFont;

function _updateFontPreview() {
  const ff  = document.getElementById('d-doc-font-family')?.value || 'Arial, sans-serif';
  const fs  = document.getElementById('d-doc-font-size')?.value   || '11px';
  const fst = document.getElementById('d-doc-font-size-table')?.value || '10px';
  const el  = document.getElementById('d-font-preview-text');
  if (el) {
    el.style.fontFamily = ff;
    el.style.fontSize   = fs;
    el.textContent = 'O texto dos documentos aparecerá com esta tipografia (' + ff.split(',')[0].replace(/'/g,'') + ', ' + fs + '). Tabelas e pautas: ' + fst + '.';
  }
}
window._updateFontPreview = _updateFontPreview;

// Bind live preview for font selects
document.addEventListener('change', function(e) {
  if (e.target && ['d-doc-font-family','d-doc-font-size','d-doc-font-size-table','d-doc-font-size-title'].includes(e.target.id)) {
    _updateFontPreview();
  }
});

// Verifica se o administrador marcou explicitamente o aluno como desistente.
// A falta de notas num trimestre aberto ou futuro nunca é usada para bloquear lançamentos.
async function _checkAlunoDesistido(aid, ano) {
  try {
    const aluno = await dbGet('alunos', aid).catch(()=>null);
    if (!aluno) return null;
    // PRIORIDADE ABSOLUTA: campo marcado explicitamente pelo admin
    if (aluno._desistidoTri) return parseInt(aluno._desistidoTri);
    // A ausência de notas num trimestre (sobretudo futuro) não prova desistência.
    // Só a marcação explícita do administrador pode bloquear novos lançamentos.
    return null;
  } catch(e) { return null; }
}

// Grava primeiro na IndexedDB e confirma a escrita através da fila de notas.
// Todos os caminhos online/offline usam a RPC por campos; nunca fazem upsert
// integral do JSONB da nota a partir do navegador.
async function _guardarNotaNoServidor(nota) {
  const pendente = { ...nota, _syncPending: true };
  try {
    await dbPut('notas', pendente);
    if (window.DataManager && typeof window.DataManager.invalidar === 'function') {
      window.DataManager.invalidar('notas');
    }
    _sgeNotificarNotaActualizada(pendente, 'local-pendente');

    const syncApi = window.SGESync;
    if (!syncApi || typeof syncApi.flushNotasPendentes !== 'function') {
      scheduleAutoSync();
      return { nota: pendente, synced: false, offline: !navigator.onLine };
    }

    const resultado = await syncApi.flushNotasPendentes({ noteIds: [String(nota.id)] });
    const actual = await dbGet('notas', String(nota.id)).catch(() => null);
    if (actual && actual._syncPending !== true) {
      _sgeNotificarNotaActualizada(actual, 'local-confirmada');
      return { nota: actual, synced: true, offline: false };
    }

    const falha = resultado && Array.isArray(resultado.falhas) && resultado.falhas[0];
    const error = falha && falha.error
      ? falha.error
      : (resultado && resultado.busy ? new Error('A sincronização de notas já está em curso; a nota permanece na fila local.') : null);
    scheduleAutoSync();
    return { nota: actual || pendente, synced: false, offline: !navigator.onLine, error };
  } catch (error) {
    console.error('[SGE] Falha ao guardar/sincronizar nota:', error);
    const actual = await dbGet('notas', String(nota.id)).catch(() => null);
    const preserved = actual || pendente;
    _sgeNotificarNotaActualizada(preserved, 'local-pendente');
    scheduleAutoSync();
    return { nota: preserved, synced: false, offline: !navigator.onLine, error };
  }
}

async function saveNota(aid, disc, ano, campo, val, options) {
  if (window.sgeProfessores && await window.sgeProfessores.recusarSeBloqueado()) return null;
  if (window._mpEdicaoGlobalBloqueada && !isVip) {
    toast('🔒 A edição das Mini-Pautas foi bloqueada pelo Admin VIP. As notas estão disponíveis apenas para consulta.', 'error', 6000);
    return null;
  }
  const _localFirst=!!(options&&options.localFirst);
  if(_localFirst&&typeof _getPrazoInfo==='function'&&currentUser&&currentUser.role!=='admin'){
    const _prazoLocal=_getPrazoInfo();
    if(_prazoLocal&&_prazoLocal.expirado){toast('O prazo de lançamento de notas terminou. Contacte o administrador.','error');return null;}
  }
  // Validar parâmetros obrigatórios antes de qualquer operação
  if (!aid || !disc || !ano || !campo) {
    console.warn('[saveNota] Parâmetros inválidos:', {aid, disc, ano, campo});
    return null;
  }

  // ══ VERIFICAR SE ALUNO ESTÁ DESISTIDO E O BLOQUEIO ESTÁ ACTIVO ══
  // Bloquear lançamento apenas se: aluno está desistido E o admin activou o bloqueio manual
  if (campo !== 'ne' && campo !== 'rec') {
    const triAtual = parseInt(campo.slice(-1));
    if (!isNaN(triAtual)) {
      // Só bloquear se o admin activou manualmente o bloqueio
      if (window._mpDesistidosBloqueados) {
        const triDesistido = await _checkAlunoDesistido(aid, ano);
        if (triDesistido !== null && triAtual >= triDesistido) {
          toast('❌ Aluno marcado como Desistido/a. O admin bloqueou a edição de notas dos desistidos.', 'error', 5000);
          return null;
        }
      }
    }
  }

  // ══ SEGURANÇA: Validar permissões do utilizador actual ══
  if (currentUser && currentUser.role === 'teacher') {
    // 1. Verificar se o professor tem disciplinas atribuídas
    const discsProfessor = currentUser.disciplinas || [];
    const classesProfessor = currentUser.classes || [];
    if (discsProfessor.length === 0) {
      toast('❌ Sem disciplinas atribuídas. Contacte o administrador.', 'error');
      console.warn('[SEGURANÇA] Professor sem disciplinas atribuídas tentou lançar nota:', currentUser.id);
      logAction('edicao', 'alunos', 'BLOQUEADO: tentativa de lançar nota sem disciplinas atribuídas', { docId: aid });
      return null;
    }
    // 2. Verificar se a disciplina pertence ao professor
    if (!discsProfessor.includes(disc)) {
      toast('❌ Não tem permissão para editar notas de: ' + disc, 'error');
      console.warn('[SEGURANÇA] Professor tentou lançar nota em disciplina não atribuída:', disc, '| uid:', currentUser.id);
      logAction('edicao', 'alunos', 'BLOQUEADO: tentativa de lançar nota em disciplina não autorizada: ' + disc, { docId: aid });
      return null;
    }
    // 3. Verificar se o aluno é de uma classe do professor
    if (classesProfessor.length > 0) {
      const aluno = await dbGet('alunos', aid).catch(() => null);
      if (aluno && !classesProfessor.includes(aluno.classe)) {
        toast('❌ Não tem permissão para editar notas desta classe: ' + (aluno.classe || '?'), 'error');
        console.warn('[SEGURANÇA] Professor tentou lançar nota em classe não autorizada:', aluno.classe, '| uid:', currentUser.id);
        logAction('edicao', 'alunos', 'BLOQUEADO: tentativa de lançar nota em classe não autorizada: ' + aluno.classe, { docId: aid });
        return null;
      }
      // 4. Verificar se o aluno é de uma turma do professor (se tiver turmas definidas)
      const turmasProfessor = currentUser.turmas || [];
      if (turmasProfessor.length > 0 && aluno && !turmasProfessor.includes(aluno.turma)) {
        toast('❌ Não tem permissão para editar notas desta turma: ' + (aluno.turma || '?'), 'error');
        console.warn('[SEGURANÇA] Professor tentou lançar nota em turma não autorizada:', aluno.turma, '| uid:', currentUser.id);
        logAction('edicao', 'alunos', 'BLOQUEADO: tentativa de lançar nota em turma não autorizada: ' + aluno.turma, { docId: aid });
        return null;
      }
    }
  }

  // ══ SEGURANÇA: Verificar se cargo não-editorial tenta escrever notas ══
  const CARGOS_READONLY_NOTAS = ['Secretário Administrativo','Chefe de Secretaria','Subdirector Administrativo'];
  if (currentUser && CARGOS_READONLY_NOTAS.includes(currentUser.cargo)) {
    toast('❌ O seu cargo não tem permissão para editar notas de alunos.', 'error');
    console.warn('[SEGURANÇA] Cargo sem permissão tentou editar notas:', currentUser.cargo, '| uid:', currentUser.id);
    logAction('edicao', 'alunos', 'BLOQUEADO: cargo sem permissão de editar notas (' + currentUser.cargo + ')', { docId: aid });
    return null;
  }

  const id = notaKey(aid, disc, ano);
  if (!id || id.includes('undefined') || id.includes('null')) {
    console.warn('[saveNota] Chave inválida gerada:', id);
    return null;
  }
  let n = await dbGet('notas', id).catch(() => null);
  // Guardar valor anterior para auditoria
  const notaAntes = n ? { [campo]: n[campo] } : null;

  // Garantir objecto válido com id definido (pode estar em falta em dados vindos da BD ou ser array corrompido)
  if (!n || Array.isArray(n) || typeof n !== 'object' || !n.id) {
    n = {id,alunoId:aid,disciplina:disc,anoLectivo:ano,mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null,ne:null,rec:null};
  }
  // Normalizar campos undefined para null
  ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'].forEach(c => { if (n[c] === undefined) n[c] = null; });
  // Certificar que id nunca é perdido
  n.id = id;
  n[campo] = val;
  // Recalcular MT trimestral apenas para campos mac/npt
  if (campo !== 'ne' && campo !== 'rec') {
    const t = campo.slice(-1);
    n['mt'+t] = calcMT(n['mac'+t], n['npt'+t]);
  }
  const t = (campo !== 'ne' && campo !== 'rec') ? campo.slice(-1) : '0';
  // Limpar flag de edição manual do termo — a Mini-Pauta agora tem precedência
  if (campo.startsWith('mac') || campo.startsWith('npt')) {
    n._editadoNoTermo = false;
  }
  // Identificar o autor da última alteração para auditoria e aviso em tempo real ao admin.
  n._updatedBy = currentUser ? String(currentUser.id || '') : 'sistema';
  n._updatedByName = currentUser ? (currentUser.nome || currentUser.email || 'Utilizador') : 'Sistema';
  n._updatedByRole = currentUser ? (currentUser.role || '') : 'system';
  // Limpar 'rec' se 'ne' mudou (REC é override manual que o professor aplica depois)
  n._updatedAt = Date.now();
  n._mpEditLockVersion = Number(window._mpEdicaoGlobalVersao || 0);
  let _resultadoGravacao;
  if(_localFirst){
    await dbPut('notas',n);
    if(options&&options.imported&&window.SGESync&&typeof window.SGESync.registarNotaImportada==='function'){
      n=await window.SGESync.registarNotaImportada(n);
    }else{
      const _notaLocal=await dbGet('notas',id).catch(()=>null);
      n=_notaLocal||{...n,_syncPending:true};
    }
    _sgeNotificarNotaActualizada(n,'local-pendente');
    _resultadoGravacao={nota:n,synced:false,offline:!navigator.onLine};
  }else{
    _resultadoGravacao=await _guardarNotaNoServidor(n);
    n=_resultadoGravacao.nota;
  }
  if (!_localFirst && !_resultadoGravacao.synced && !_resultadoGravacao.offline) {
    toast('⚠️ A nota ficou guardada neste dispositivo, mas o Supabase não confirmou a gravação. Verifique as permissões e tente sincronizar novamente.', 'warning', 7000);
  }
  // Auditoria rica: registar nome do aluno, nota anterior, nova nota, editor, hora e data
  const _alunoLog = await dbGet('alunos', aid).catch(() => null);
  const _nomeAluno = _alunoLog ? (_alunoLog.nome || aid) : aid;
  const _notaAntesVal = notaAntes ? (notaAntes[campo] !== undefined ? notaAntes[campo] : null) : null;
  const _notaDepoisVal = val !== null && val !== undefined ? val : '--';
  const _notaAntesStr = _notaAntesVal !== null && _notaAntesVal !== undefined ? _notaAntesVal : '--';
  const _campoLabel = campo === 'ne' ? 'Exame' : campo === 'rec' ? 'Recurso' : campo.startsWith('mac') ? 'MAC T'+campo.slice(-1) : campo.startsWith('npt') ? 'NPT T'+campo.slice(-1) : campo.startsWith('mt') ? 'MT T'+campo.slice(-1) : campo;
  const _editadoPor = currentUser ? (currentUser.nome || currentUser.id) : 'Sistema';
  const _agora = new Date();
  const _dataHoraLog = _agora.toLocaleDateString('pt-AO') + ' ' + _agora.toLocaleTimeString('pt-AO', {hour:'2-digit', minute:'2-digit'});
  logAction('edicao','notas',
    'Aluno: ' + _nomeAluno + ' | ' + disc + ' · ' + _campoLabel + ' | Antes: ' + _notaAntesStr + ' → Depois: ' + _notaDepoisVal + ' | Por: ' + _editadoPor + ' em ' + _dataHoraLog,
    {
      antes: notaAntes,
      depois: { [campo]: val },
      coleccao: 'notas',
      docId: id
    }
  );
  return n;
}

function _sgeSincronizarNotasEmSegundoPlano(){
  const sync=window.SGESync;
  if(!sync||typeof sync.sincronizarNotasImportadas!=='function')return;
  setTimeout(async()=>{
    try{
      const resultado=await sync.sincronizarNotasImportadas();
      const falhas=resultado&&Array.isArray(resultado.falhas)?resultado.falhas.length:0;
      if(falhas)toast('As notas já estão disponíveis neste dispositivo, mas '+falhas+' lote(s) continuam pendentes de envio prioritário.','warning',7000);
    }catch(error){console.warn('[Importar Notas] Envio prioritário em segundo plano pendente:',error);}
  },0);
}

// Função auxiliar da Mini-Pauta: guardar imediatamente no IndexedDB e
// deixar o envio ao Supabase para o botão de sincronização por lote.
async function salvarNotaLocal(aid, disc, ano, campo, val) {
  if (window.sgeProfessores && await window.sgeProfessores.recusarSeBloqueado()) return null;
  if (window._mpEdicaoGlobalBloqueada && !isVip) {
    toast('🔒 A edição das Mini-Pautas foi bloqueada pelo Admin VIP. As notas estão disponíveis apenas para consulta.', 'error', 6000);
    return null;
  }
  if (!aid || !disc || !ano || !campo) return null;
  // Bloquear se prazo de lançamento expirou (apenas professores)
  if (typeof _getPrazoInfo === 'function' && currentUser && currentUser.role !== 'admin') {
    const _pz = _getPrazoInfo();
    if (_pz && _pz.expirado) {
      if (typeof toast === 'function') toast('O prazo de lançamento de notas terminou. Contacte o administrador.', 'error');
      return null;
    }
  }
  // FIX3: Bloquear se aluno está desistido E o admin activou o bloqueio manual
  if (campo !== 'ne' && campo !== 'rec') {
    const triAtual = parseInt(campo.slice(-1));
    if (!isNaN(triAtual) && window._mpDesistidosBloqueados) {
      const triDesistido = await _checkAlunoDesistido(aid, ano);
      if (triDesistido !== null && triAtual >= triDesistido) {
        if (typeof toast === 'function') toast('❌ Aluno marcado como Desistido/a. O admin bloqueou a edição de notas dos desistidos.', 'error', 5000);
        return null;
      }
    }
  }
  const id = notaKey(aid, disc, ano);
  let n = await dbGet('notas', id).catch(() => null);
  const notaAntes = n ? { [campo]: n[campo] !== undefined ? n[campo] : null } : null;
  if (!n || Array.isArray(n) || typeof n !== 'object' || !n.id) {
    n = {id, alunoId:aid, disciplina:disc, anoLectivo:ano, mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null,ne:null,rec:null};
  }
  ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'].forEach(c => { if (n[c] === undefined) n[c] = null; });
  n.id = id;
  n[campo] = val;
  if (campo !== 'ne' && campo !== 'rec') {
    const t = campo.slice(-1);
    n['mt'+t] = calcMT(n['mac'+t], n['npt'+t]);
  }
  n._updatedBy = currentUser ? String(currentUser.id || '') : 'sistema';
  n._updatedByName = currentUser ? (currentUser.nome || currentUser.email || 'Utilizador') : 'Sistema';
  n._updatedByRole = currentUser ? (currentUser.role || '') : 'system';
  n._updatedAt = Date.now();
  n._mpEditLockVersion = Number(window._mpEdicaoGlobalVersao || 0);
  // dbPut aplica _syncPending e persiste a entrada na fila durável.
  // Não fazer getSession/upsert por cada campo: o botão envia as notas em lote.
  await dbPut('notas', n);
  n = await dbGet('notas', id);
  if (!n || n._syncPending !== true) {
    throw new Error('A nota foi guardada, mas não ficou registada na fila de sincronização. Tente novamente.');
  }
  _sgeNotificarNotaActualizada(n, 'local-pendente');
  // Flash visual na célula activa
  if (typeof _flashCell === 'function') {
    const _el = document.activeElement;
    if (_el && (_el.tagName === 'INPUT' || _el.classList?.contains('nota-inp'))) _flashCell(_el);
  }
  // Registar no histórico (professores e admins)
  const _tipoLog2 = (campo === 'rec' || campo === 'ne') ? 'conselho' : 'edicao';
  const _alunoLog2 = await dbGet('alunos', aid).catch(() => null);
  const _nomeAluno2 = _alunoLog2 ? (_alunoLog2.nome || aid) : aid;
  const _notaAntesVal2 = notaAntes ? (notaAntes[campo] !== undefined ? notaAntes[campo] : null) : null;
  const _notaDepoisVal2 = val !== null && val !== undefined ? val : '--';
  const _notaAntesStr2 = _notaAntesVal2 !== null && _notaAntesVal2 !== undefined ? _notaAntesVal2 : '--';
  const _campoLabel2 = campo === 'ne' ? 'Exame' : campo === 'rec' ? 'Recurso' : campo.startsWith('mac') ? 'MAC T'+campo.slice(-1) : campo.startsWith('npt') ? 'NPT T'+campo.slice(-1) : campo.startsWith('mt') ? 'MT T'+campo.slice(-1) : campo;
  const _editadoPor2 = currentUser ? (currentUser.nome || currentUser.id) : 'Sistema';
  const _agora2 = new Date();
  const _dataHoraLog2 = _agora2.toLocaleDateString('pt-AO') + ' ' + _agora2.toLocaleTimeString('pt-AO', {hour:'2-digit', minute:'2-digit'});
  logAction(_tipoLog2, 'notas',
    'Aluno: ' + _nomeAluno2 + ' | ' + disc + ' · ' + _campoLabel2 + ' | Antes: ' + _notaAntesStr2 + ' → Depois: ' + _notaDepoisVal2 + ' | Por: ' + _editadoPor2 + ' em ' + _dataHoraLog2,
    {
      antes: notaAntes,
      depois: { [campo]: val },
      coleccao: 'notas',
      docId: id
    }
  );
  return n;
}

function calcSit(aluno, notas, ano) {
  if (aluno._desistidoTri) return 'Desistido/a';
  const isEJA = aluno.classe === 'EJA1' || aluno.classe === 'EJA2';
  const isExame = aluno.classe === '9' || aluno.classe === 'EJA2';
  const dd = _sgeDiscsResultado(aluno);
  const _isMap = notas instanceof Map;
  // Não inferir desistência pela falta de notas num trimestre ainda em lançamento.
  // A situação "Desistido/a" depende da marcação explícita do administrador.
  if (isExame) {
    let negativas=0, directas=0, nucleares=0, temRecurso=false;
    dd.forEach(d => {
      const n = _isMap ? getN_map(notas, aluno.id, d, ano) : getN(notas, aluno.id, d, ano);
      const mfd = calcMFD(n.mt1,n.mt2,n.mt3);
      if (n.rec !== null && n.rec !== undefined && n.rec !== '') temRecurso=true;
      const notaFinal = _sgeNotaFinalOficial(aluno,d,n,ano,mfd,true);
      const emFalta = notaFinal === null || notaFinal === undefined;
      const negativa = emFalta || Number(notaFinal) < 9.5;
      if (negativa) negativas++;
      if (emFalta || Number(notaFinal) < 6) directas++;
      if ((d === 'Língua Portuguesa' || d === 'Matemática') && negativa) nucleares++;
    });
    // Depois de recurso, a aprovação exige zero negativas remanescentes.
    if (temRecurso) return negativas === 0 ? 'Apto/a' : 'Não Apto/a';
    if (negativas === 0) return 'Apto/a';
    if (directas > 0 || nucleares > 1 || negativas > 3) return 'Não Apto/a';
    return 'Recurso';
  }

  let neg=0, sem=0;
  dd.forEach(d => {
    const n = _isMap ? getN_map(notas, aluno.id, d, ano) : getN(notas, aluno.id, d, ano);
    const mfd = calcMFD(n.mt1,n.mt2,n.mt3);
    const notaOficial = _sgeNotaFinalOficial(aluno,d,n,ano,mfd,false);
    if(notaOficial===null || notaOficial===undefined) { sem++; neg++; return; }
    if(Number(notaOficial)<10) neg++;
  });
  if(sem>=dd.length) return 'Desistido/a';
  return neg>0 ? 'Não Transita' : 'Transita';
}

function _sgeHistoricStatusLabel(status,classCode) {
  const isExamClass = String(classCode || '') === '9' || String(classCode || '') === 'EJA2';
  const labels = isExamClass
    ? {aprovado:'Apto/a',reprovado:'Não Apto/a',recurso:'Em Recurso',transferido:'Transferido/a',desistente:'Desistente',anulado:'Anulado',por_apurar:'Por Apurar'}
    : {aprovado:'Transita',reprovado:'Não Transita',recurso:'Em Recurso',transferido:'Transferido/a',desistente:'Desistente',anulado:'Anulado',por_apurar:'Por Apurar'};
  return labels[String(status || '').toLowerCase()] || 'Por Apurar';
}
window._sgeHistoricStatusLabel = _sgeHistoricStatusLabel;

function sitBadge(s) {
  if(!s) return '';
  if(s==='Transita'||s==='Apto/a') return '<span class="badge b-ok">'+s+'</span>';
  if(s==='Não Transita'||s==='Não Apto/a') return '<span class="badge b-er">'+s+'</span>';
  if(s==='Desistido/a'||s==='Recurso') return '<span class="badge b-wa">'+s+'</span>';
  return '<span class="badge b-mu">'+s+'</span>';
}

function toast(msg, type, dur) {
  type=type||'info'; dur=dur||3500;
  const ic={ok:'✅',er:'❌',wa:'⚠️',info:'ℹ️'};
  const c = document.getElementById('toasts');
  if (!c) {
    console.log('Toast (criando container):', msg);
    const newContainer = document.createElement('div');
    newContainer.id = 'toasts';
    document.body.appendChild(newContainer);
    setTimeout(() => toast(msg, type, dur), 100);
    return;
  }
  const el = document.createElement('div');
  el.className='toast '+(type==='success'?'ok':type==='error'?'er':type==='warning'?'wa':'');
  const label = document.createElement('span');
  label.className = 'toast-message';
  label.textContent = (ic[type==='success'?'ok':type==='error'?'er':type==='warning'?'wa':'info']||'ℹ️')+' '+String(msg == null ? '' : msg);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Fechar aviso');
  close.style.cssText = 'margin-left:auto;flex:0 0 auto;border:0;background:transparent;color:inherit;font-size:20px;line-height:1;padding:0 2px;cursor:pointer;touch-action:manipulation';
  let removalTimer = null;
  const removeToast = () => {
    if (removalTimer) clearTimeout(removalTimer);
    el.style.opacity='0';
    el.style.transition='opacity .2s';
    setTimeout(()=>el.remove(),220);
  };
  close.addEventListener('click', removeToast);
  el.append(label, close);
  c.appendChild(el);
  removalTimer = setTimeout(removeToast, dur);
}

function openMo(id){const m=$(id);if(m)m.classList.add('open');}
function closeMo(id){const m=$(id);if(m)m.classList.remove('open');}
window.openMo = openMo;
window.closeMo = closeMo;

function _sgeResolveDeviceTheme(preference) {
  if (preference === 'system') {
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 't-light' : 't-blue';
    } catch(e) { return 't-blue'; }
  }
  return ['t-blue','t-green','t-purple','t-orange','t-light'].includes(preference) ? preference : 't-blue';
}
function _sgeApplyDeviceTheme(preference) {
  const resolved = _sgeResolveDeviceTheme(preference);
  document.body.className = resolved;
  document.querySelectorAll('.tdot').forEach(d=>d.classList.toggle('active',d.dataset.theme===resolved));
  const selector = document.getElementById('sge-device-theme');
  if (selector && selector.value !== preference) selector.value = preference;
  return resolved;
}
function setTheme(t){
  const temasPermitidos = ['system','t-blue','t-green','t-purple','t-orange','t-light'];
  if (!temasPermitidos.includes(t)) return;
  const deviceKey = currentUser && currentUser.id ? 'sge_device_theme_' + currentUser.id : null;
  if (deviceKey) {
    try { localStorage.setItem(deviceKey, t); }
    catch(e) { console.warn('[SGE] Não foi possível guardar o tema neste dispositivo:', e); }
  }
  _sgeApplyDeviceTheme(t);
  // A preferência fica apenas neste dispositivo/conta; nunca altera S.tema.
}
if (!window._sgeSystemThemeListener && window.matchMedia) {
  window._sgeSystemThemeListener = true;
  const _sgeSystemThemeQuery = window.matchMedia('(prefers-color-scheme: light)');
  const _sgeOnSystemThemeChange = () => {
    const uid = currentUser && currentUser.id;
    let preference = null;
    try { preference = uid ? localStorage.getItem('sge_device_theme_' + uid) : null; } catch(e) {}
    if (preference === 'system') _sgeApplyDeviceTheme('system');
  };
  if (_sgeSystemThemeQuery.addEventListener) _sgeSystemThemeQuery.addEventListener('change', _sgeOnSystemThemeChange);
  else if (_sgeSystemThemeQuery.addListener) _sgeSystemThemeQuery.addListener(_sgeOnSystemThemeChange);
}

function startClock(){setInterval(()=>{const e=$('clock');if(e)e.textContent=new Date().toLocaleTimeString('pt-AO');},1000);}

function popClasses(selId,withAll){
  const el=$(selId);if(!el)return;
  const v=el.value;
  el.innerHTML=withAll?'<option value="">Todas</option>':'<option value="">-- Seleccionar --</option>';
  const isTeacher = _sgeIsTeacherUser(currentUser);
  const directorScoped = ['da-cls','pg-cls','bol-cls','ter-cls','cert-cls','est-cls'].includes(selId);
  let classesFiltradas;
  if (isTeacher && directorScoped) {
    const assigned = _sgeGetTeacherDirectorAssignments().map(x=>x.classe);
    classesFiltradas = CLASSES_LIST.filter(c=>assigned.includes(_sgeNormalizeDirectorClass(c)));
  } else if (isTeacher && selId === 'cn-cls' && currentUser.conselhoClasse) {
    classesFiltradas = [currentUser.conselhoClasse];
  } else if (isTeacher && currentUser.classes && currentUser.classes.length > 0) {
    classesFiltradas = CLASSES_LIST.filter(c => currentUser.classes.includes(c));
  } else {
    classesFiltradas = CLASSES_LIST;
  }
  classesFiltradas.forEach(c=>{el.innerHTML+='<option value="'+c+'">'+cls(c)+'</option>';});
  if(v && classesFiltradas.includes(v)) el.value=v;
}

function popTurmas(selId,withAll){
  const el=$(selId);if(!el)return;
  const v=el.value;
  el.innerHTML=withAll?'<option value="">Todas</option>':'<option value="">-- Seleccionar --</option>';
  const isTeacher = _sgeIsTeacherUser(currentUser);
  const directorScoped = ['da-trm','pg-trm','bol-trm','ter-trm','cert-trm','est-trm'].includes(selId);
  let turmasFiltradas;
  if (isTeacher && directorScoped) {
    const classBySelector = { 'da-trm':'da-cls','pg-trm':'pg-cls','bol-trm':'bol-cls','ter-trm':'ter-cls','cert-trm':'cert-cls','est-trm':'est-cls' };
    const selectedClass = $(classBySelector[selId])?.value || '';
    const assignments = _sgeGetTeacherDirectorAssignments().filter(x=>!selectedClass || x.classe===_sgeNormalizeDirectorClass(selectedClass));
    turmasFiltradas = [...new Set(assignments.map(x=>x.turma))].sort();
  } else if (isTeacher && selId === 'cn-trm' && currentUser.conselhoTurmas && currentUser.conselhoTurmas.length > 0) {
    turmasFiltradas = TURMAS.filter(t => currentUser.conselhoTurmas.includes(t));
  } else if (isTeacher && currentUser.turmas && currentUser.turmas.length > 0) {
    turmasFiltradas = TURMAS.filter(t => currentUser.turmas.includes(t));
  } else {
    turmasFiltradas = TURMAS;
  }
  turmasFiltradas.forEach(t=>{el.innerHTML+='<option value="'+t+'">Turma '+t+'</option>';});
  if(v && turmasFiltradas.includes(v)) el.value=v;
  else if (isTeacher && directorScoped && turmasFiltradas.length) el.value=turmasFiltradas[0];
}

function _sgeRefreshDirectorFilters(){
  if (!_sgeIsTeacherUser(currentUser)) return;
  const pairs = [
    ['da-cls','da-trm'], ['bol-cls','bol-trm'], ['ter-cls','ter-trm'],
    ['cert-cls','cert-trm'], ['pg-cls','pg-trm'], ['est-cls','est-trm']
  ];
  pairs.forEach(([classId,turmaId]) => {
    const classSelect=$(classId), turmaSelect=$(turmaId);
    if (!classSelect || !turmaSelect) return;
    popClasses(classId,false);
    const availableClasses=[...classSelect.options].map(option=>option.value).filter(Boolean);
    if (availableClasses.length) {
      if (!availableClasses.includes(classSelect.value)) classSelect.value=availableClasses[0];
    } else {
      classSelect.value='';
    }
    popTurmas(turmaId,false);
    const availableTurmas=[...turmaSelect.options].map(option=>option.value).filter(Boolean);
    if (availableTurmas.length) {
      if (!availableTurmas.includes(turmaSelect.value)) turmaSelect.value=availableTurmas[0];
    } else {
      turmaSelect.value='';
    }
    classSelect.disabled=!availableClasses.length;
    turmaSelect.disabled=!availableTurmas.length;
  });
}
window._sgeRefreshDirectorFilters = _sgeRefreshDirectorFilters;

function popDiscs(selId, classeId){
  const el=$(selId);if(!el)return;
  const v=el.value;
  // Ordem oficial: L.Port | L.Ing/Fra | Mat | Bio | Fís | Quím | Geog | Hist | Ed.Fís | EMC | EVP | E.Lab
  const allDiscs=['Língua Portuguesa','Língua Inglesa','Língua Francesa',...DISC_BASE.slice(1)];
  // 1. Filtrar por classe configurada (se definida)
  const classeAtual = classeId || gv('mp-cls') || gv('pt-cls') || null;
  let discsPorClasse = allDiscs;
  if (classeAtual && S.discsPorClasse && S.discsPorClasse[classeAtual] && S.discsPorClasse[classeAtual].length > 0) {
    discsPorClasse = S.discsPorClasse[classeAtual];
  }
  // 2. Se for professor e tiver disciplinas definidas, filtrar também pelas suas
  const isTeacher = currentUser && currentUser.role === 'teacher';
  const discsFiltradas = (isTeacher && currentUser.disciplinas && currentUser.disciplinas.length > 0)
    ? discsPorClasse.filter(d => currentUser.disciplinas.includes(d))
    : discsPorClasse;
  el.innerHTML='<option value="">-- Disciplina --</option>';
  discsFiltradas.forEach(d=>{el.innerHTML+='<option value="'+d+'">'+d+'</option>';});
  if(v && discsFiltradas.includes(v)) el.value=v;
}

// ========== NAVIGATION ==========
function showTab(name){
  if (!currentUser) return;
  _sgeApplyLocalTeacherRosterDirectors();
  
  const isAdmin = [currentUser.role,currentUser.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
  const isTeacher = _sgeIsTeacherUser(currentUser);
  if (name === 'mapafinanceiro' && (!isAdmin || !isVip)) { toast('Mapa Financeiro reservado ao Administrador VIP.','warning'); return; }
  if (name === 'users' && (!isAdmin || !isVip)) {
    toast('A Gestão de Utilizadores está reservada ao Administrador VIP.','warning');
    return;
  }

  // O Controlo de Consumo de Logs e as Definições da Escola continuam VIP-only.
  if (name === 'log-consumption' && !isAdmin) {
    toast('Acesso reservado ao Administrador VIP.','warning');
    return;
  }
  if (isAdmin && !isVip && name === 'definicoes') {
    toast('Acesso reservado ao Administrador VIP.','warning');
    return;
  }

  if (name === 'professores' && !isAdmin) {
    toast('A aba Professores está disponível apenas para o administrador.','warning');
    return;
  }

  // Tabs permitidas para professores — usar permissões dinâmicas da BD
  if (isTeacher && !isAdmin) {
    if (name === 'controlo' || name === 'historico') {
      toast('Acesso negado.','error'); return;
    }
    if (!_sgeTeacherCanAccessDirectorTab(name)) {
      toast('Sem permissão para aceder a esta secção.', 'warning');
      name = 'dashboard';
    }
  }
  
  document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));
  const pane=$('tab-'+name); if(pane) pane.classList.add('active');
  const btn=document.querySelector('.nav-btn[data-tab="'+name+'"]'); if(btn) btn.classList.add('active');
  const pt=$('page-title'); if(pt) pt.textContent=TAB_TITLES[name]||name;
  if (window.sgeAtualizarMigalhas) window.sgeAtualizarMigalhas(name);
  // Expandir secção da sidebar correspondente
  abrirSeccaoDoTab(name);
  onLoad(name);
}

let _sgeLazyTabRequest = 0;
function onLoad(n) {
  if (!currentUser) return;
  if (n === 'log-consumption' && window.SGELogControls && typeof window.SGELogControls.load === 'function') {
    window.SGELogControls.load();
  }
  const isAdmin = [currentUser.role,currentUser.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
  const isAdminVip = isAdmin && isVip;
  if (n === 'users' && !isAdminVip) return;
  if (n === 'log-consumption' && !isAdmin) return;
  if (n === 'mapafinanceiro' && (!isAdmin || !isVip)) return;
  if (isAdmin && !isVip && n === 'definicoes') return;
  if (n === 'certificados' && !isAdmin) return;
  if (n === 'professores' && !isAdmin) return;

  // Local-First: carregar primeiro apenas o módulo necessário para a secção pedida.
  // O conteúdo da secção só é inicializado depois de os seus módulos estarem prontos.
  const request = ++_sgeLazyTabRequest;
  const lazy = window.SGELazy;
  const pending = lazy && typeof lazy.loadTab === 'function' ? lazy.loadTab(n) : null;
  if (pending && typeof pending.then === 'function') {
    pending.then(() => {
      if (request !== _sgeLazyTabRequest || !currentUser) return;
      const pane = document.getElementById('tab-' + n);
      if (pane && !pane.classList.contains('active')) return;
      _carregarTab(n);
    }).catch(error => {
      if (request !== _sgeLazyTabRequest || !currentUser) return;
      console.error('[SGE] Falha ao carregar módulo da secção ' + n + ':', error);
      toast('Não foi possível carregar esta secção. Verifique a ligação e tente novamente.', 'error', 7000);
    });
    return;
  }

  // Secções sem dependências diferidas continuam a abrir sem espera adicional.
  _carregarTab(n);
}

async function sincronizarNotasDoSupabase() {
  // Throttle: não sincronizar mais do que 1x a cada NOTAS_SYNC_INTERVAL ms
  const now = Date.now();
  if (now - _lastNotasSyncAt < NOTAS_SYNC_INTERVAL) return;
  _lastNotasSyncAt = now;
  try {
    const { db, collection, query, where, getDocs } = SB;
    // Apenas notas do ano lectivo activo
    let snap;
    try {
      snap = await getDocs(query(collection(db, 'notas'), where('anoLectivo', '==', S.ano)));
    } catch(_) {
      snap = await getDocs(collection(db, 'notas'));
    }
    await Promise.all(snap.docs.map(d => {
      const x = d.data();
      // Rejeitar documentos corrompidos (arrays ou sem id)
      if (!x || Array.isArray(x) || typeof x !== 'object' || !x.id) return null;
      // Normalizar campos undefined para null
      ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3'].forEach(c => { if (x[c] === undefined) x[c] = null; });
      return dbPutRemote('notas', x);
    }).filter(Boolean));
  } catch(e) {
    console.warn('Erro ao sincronizar notas:', e);
  }
}

function _sgeApplyTeacherRosterDirectors(roster){
 const previous=Array.isArray(S.directores)?S.directores:[];
 if(!roster||!roster.dtm||typeof roster.dtm!=='object'||Array.isArray(roster.dtm)){return false;}
 const manuales=previous.filter(x=>x&&x.origem!=='gestao-professores');
 const anteriores=new Map(previous.map(x=>[String(x.classe)+'|'+String(x.turma),x]));
 const teachers=_sgeActiveTeacherRoster(roster);
 const automaticos=[];
 Object.entries(roster.dtm).forEach(([label,profId])=>{
  const key=String(label||'').trim();
  let m=key.match(/^([789])ª?\s*(?:Classe\s*)?([A-R])$/i);
  let classe=m?m[1]:null,turma=m?m[2].toUpperCase():null;
  if(!m){
   m=key.match(/^([12])º?\s*Ano\s*EJA\s*-?\s*([A-R])$/i);
   if(m){classe='EJA'+m[1];turma=m[2].toUpperCase();}
  }
  if(!classe||!turma)return;
  const prof=teachers.find(p=>String(p.id)===String(profId));
  const anterior=anteriores.get(classe+'|'+turma)||{};
  automaticos.push({...anterior,classe,turma,nome:prof?prof.nome:'Sem professor',professorId:prof?prof.id:null,origem:'gestao-professores'});
 });
 const combined=[...manuales,...automaticos];
 const changed=JSON.stringify(previous)!==JSON.stringify(combined);
 if(changed)S.directores=combined;
 return changed;
}
function _sgeApplyLocalTeacherRosterDirectors(){
 try{
  const roster=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2'))||'null');
  return _sgeApplyTeacherRosterDirectors(roster);
 }catch(_){return false;}
}
function _sgeHandleLocalTeacherRosterChange(){
 _sgeTeacherRosterCache=null;_sgeTeacherRosterCacheAt=0;
 _sgeTeacherDashboardStatsDirty=true;
 _sgeApplyLocalTeacherRosterDirectors();
 if(_sgeIsTeacherUser(currentUser))_sgeRefreshDirectorFilters();
 if(document.getElementById('def-profs-list')&&typeof loadDefProfDiscs==='function'){
  Promise.resolve(loadDefProfDiscs(false)).catch(error=>console.warn('[SGE] Não foi possível actualizar a lista de professores:',error));
 }
 if(document.getElementById('d-dt-list')&&typeof renderDT==='function'){
  Promise.resolve(renderDT()).catch(error=>console.warn('[SGE] Não foi possível actualizar o mapa de Directores de Turma:',error));
 }
 if(document.getElementById('controlo-juris-lista')&&typeof loadJurisConselho==='function'){
  Promise.resolve(loadJurisConselho()).catch(error=>console.warn('[SGE] Não foi possível actualizar a lista de júris:',error));
 }
 if(currentUser&&currentUser.role==='admin'&&isVip&&document.getElementById('users-approved')){
  if(window.SGEUserAdmin&&typeof window.SGEUserAdmin.refreshLocalRoster==='function')window.SGEUserAdmin.refreshLocalRoster();
  else if(typeof loadUsers==='function')Promise.resolve(loadUsers({refreshFromServer:false})).catch(error=>console.warn('[SGE] Não foi possível actualizar a lista de contas:',error));
 }
 if(currentUser&&currentUser.role==='admin'&&document.getElementById('tab-dashboard')?.classList.contains('active')&&typeof _sgeLoadTeacherDashboardStats==='function'){
  Promise.resolve(_sgeLoadTeacherDashboardStats()).catch(error=>console.warn('[SGE] Não foi possível actualizar as estatísticas de professores:',error));
 }
}
window.addEventListener('storage',event=>{
 if(!event||event.key!==window._sgeProjectStorageKey('rh_prof_v2'))return;
 _sgeHandleLocalTeacherRosterChange();
});
function _carregarTab(n) {
  const isAdmin = [currentUser.role,currentUser.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
  const isAdminVip = isAdmin && isVip;
  if (n === 'users' && !isAdminVip) return;
  if (n === 'log-consumption' && !isAdmin) return;
  if (n === 'mapafinanceiro' && (!isAdmin || !isVip)) return;
  if (isAdmin && !isVip && n === 'definicoes') return;
  // Actualizar os nomes dos Directores de Turma antes de validar o âmbito das abas.
  _sgeApplyLocalTeacherRosterDirectors();
  _sgeRefreshDirectorFilters();
  const isTeacher = _sgeIsTeacherUser(currentUser);
  if (isTeacher) {
    if (n === 'controlo' || n === 'historico' || n === 'users' || n === 'log-consumption') return;
    if (n !== 'dashboard' && !_sgeTeacherCanAccessDirectorTab(n)) return;
  }

  if(n==='dashboard') {
    // Se offline, restaurar snapshot do cache local antes de tentar carregar
    if (!isOnline) {
      try {
        const _c = JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('sge_dash_cache')) || 'null');
        if (_c) {
          sv_inner('ds-tot', _c.tot);
          sv_inner('ds-mf', 'M:'+_c.masc+' F:'+_c.fem);
          sv_inner('ds-cls', _c.cls);
          sv_inner('ds-trm', _c.trm);
          const _age = Math.round((Date.now()-_c.ts)/60000);
          sv_inner('ds-bkp', '⚠️ Offline — dados de há '+_age+'min');
        }
      } catch(e) {}
    }
    loadDash(); atualizarBannerPrazo();
  }
  else if(n==='controlo') loadControlTab();
  else if(n==='professores') { if(isAdmin) { loadDefProfDiscs(); renderDT(); } }
  else if(n==='alunos') loadAlunos();
  else if(n==='dados') loadDados();
  else if(n==='minipautas') loadMP();
  else if(n==='pautastrim') loadPT();
  else if(n==='pautageral') loadPG();
  else if(n==='mapafinanceiro') { if(window.SGEFinancialMap) window.SGEFinancialMap.load(); }
  else if(n==='conselho') loadConselho();
  else if(n==='boletim') loadBol();
  else if(n==='termos') loadTermos();
  else if(n==='certificados') {
    // Executar loadCertificados com retry robusto — nunca mostrar "Erro ao carregar"
    // apenas por o módulo estar a inicializar.
    const _certLista = document.getElementById('cert-lista');
    const _certPv    = document.getElementById('cert-preview');

    const _runLoadCert = () => {
      try {
        if (typeof window.loadCertificados === 'function') {
          window.loadCertificados();
        } else {
          // Modulo ainda nao disponivel — nao mostrar erro, continuar a tentar
          if (_certLista) _certLista.innerHTML = '<div class="empty"><div class="empty-ico">⏳</div><h3>A inicializar módulo de certificados...</h3></div>';
        }
      } catch(eCert) {
        console.error('[cert] Erro em loadCertificados:', eCert);
        if (_certLista) _certLista.innerHTML = '<div class="empty"><div class="empty-ico">⚠️</div><h3>Erro ao carregar certificados</h3><p style="color:var(--tx3);font-size:12px">Detalhe: ' + (eCert.message||eCert) + '</p></div>';
      }
    };

    if (typeof window.loadCertificados === 'function') {
      _runLoadCert();
    } else {
      // Módulo ainda não disponível: mostrar loading e aguardar com retry indefinido
      if (_certLista) _certLista.innerHTML = '<div class="empty"><div class="empty-ico">⏳</div><h3>A carregar certificados...</h3></div>';
      let _cdDone = false;
      const _doOnce = () => { if (_cdDone) return; _cdDone = true; clearInterval(_cdTimer); _runLoadCert(); };
      window.addEventListener('sge-certificados-ready', _doOnce, { once: true });
      // Polling sem limite fixo — tenta até ter sucesso ou utilizador sair do tab
      const _cdTimer = setInterval(() => {
        if (typeof window.loadCertificados === 'function') _doOnce();
      }, 200);
      // Limpar após 30s se ainda não resolveu (sinal de problema real)
      setTimeout(() => {
        if (!_cdDone) {
          clearInterval(_cdTimer);
          window.removeEventListener('sge-certificados-ready', _doOnce);
          _runLoadCert(); // tentará de qualquer forma; mostrará o erro real se houver
        }
      }, 30000);
    }
  }
  else if(n==='cartao') loadCart();
  else if(n==='estatistica') loadHonra();
  else if(n==='matricula') loadConf();
  else if(n==='definicoes') {
    if(isVip) { setTimeout(()=>{(window.renderDiscsPorClasse||renderDiscsPorClasse)();}, 150); }
    setTimeout(_actualizarBarraQuota, 100);
    setTimeout(_actualizarLabelBDActiva, 100);
    setTimeout(bindPrazoButtons, 200);
    setTimeout(atualizarPreviewPrazo, 250);
    // Renderizar conteúdo das definições ao entrar no tab
    renderDocSigs();
    // Preencher card de licença nas definições

    // Sem sub-abas: os cartões do sistema continuam reservados ao Admin VIP
    const sisDiv = document.getElementById('def-sub-sistema');
    if (sisDiv) sisDiv.classList.toggle('visible', !!(currentUser && currentUser.role === 'admin' && isVip));
  }
  else if(n==='users' && currentUser.role === 'admin') {
    if (isVip && window.SGEUserAdmin && typeof window.SGEUserAdmin.loadUsers === 'function') {
      window.SGEUserAdmin.loadUsers();
    } else {
      loadUsers();
    }
  }
  else if(n==='historico' && currentUser.role === 'admin') loadHistorico();
}

function applySettings(){
  let temaAplicado = S.tema || 't-blue';
  try {
    const pessoal = currentUser && currentUser.id ? localStorage.getItem('sge_device_theme_' + currentUser.id) : null;
    if (pessoal && ['system','t-blue','t-green','t-purple','t-orange','t-light'].includes(pessoal)) temaAplicado = _sgeResolveDeviceTheme(pessoal);
  } catch(e) {}
  document.body.className=temaAplicado;
  document.querySelectorAll('.tdot').forEach(d=>d.classList.toggle('active',d.dataset.theme===temaAplicado));
  document.title=(S.emoji||'🏫')+' '+(S.sname||'SGE Escolar');
  const sn=$('s-name'); if(sn) sn.textContent=(S.emoji||'🏫')+' '+(S.sname||'SGE Escolar');
  const sy=$('s-year'); if(sy) sy.textContent=S.ano||'2025/2026';
  const ds=$('ds-ano'); if(ds) ds.textContent=S.ano||'--';
  updateSig();
  sv('d-emoji',S.emoji); sv('d-sname',S.sname); sv('d-escola',S.escola);
  sv('d-ano',S.ano); sv('d-cab1',S.cab1); sv('d-cab2',S.cab2);
  sv('d-cab3',S.cab3); sv('d-cab4',S.cab4); sv('d-cab5',S.cab5);
  sv('d-dir',S.dir); sv('d-sped',S.sped); sv('d-sadm',S.sadm); sv('d-csec',S.csec);
  sv('d-pauta-local',S.pautaLocal||''); sv('d-pauta-dia',S.pautaDia||''); sv('d-pauta-mes',S.pautaMes||''); sv('d-pauta-ano',S.pautaAno||'');
  sv('d-conselho-local',S.conselhoLocal||''); sv('d-conselho-dia',S.conselhoDia||''); sv('d-conselho-mes',S.conselhoMes||''); sv('d-conselho-ano',S.conselhoAno||'');
  // Preview data conselho
  (function(){ const p=document.getElementById('d-conselho-data-preview'); if(!p) return;
    const l=S.conselhoLocal||'',d=S.conselhoDia||'',m=S.conselhoMes||'',a=S.conselhoAno||'';
    p.textContent=(l&&d&&m&&a)?(l+', aos '+d+' de '+m+' de '+a+'.'):'(Preencha os campos acima para pré-visualizar)'; })();
  sv('d-pauta-numero', S.pautaNumero||'');
  sv('d-cert-num',S.certNum||''); sv('d-cert-decreto',S.certDecretoNum||''); sv('d-cert-processo',S.certProcessoNum||'');
  sv('d-cert-livro',S.certLivroNum||''); sv('d-cert-conferido',S.certConferido||'');
  sv('d-cert-colegio',S.certColegio||''); sv('d-cert-municipio-escola',S.certMunicipioEscola||'');
  const _cbBranco = document.getElementById('d-cert-b-branco');
  if (_cbBranco) _cbBranco.checked = !!S.certBBranco;
  // Conferido
  sv('d-cert-conferido', S.certConferido||'');
  // Tipografia por documento
  if (typeof _loadDocTypoUI === 'function') _loadDocTypoUI();
  else if (typeof window._loadDocTypoUI === 'function') window._loadDocTypoUI();
  if (typeof _applyDocFont === 'function') _applyDocFont();
  else if (typeof window._applyDocFont === 'function') window._applyDocFont();
  // Dizeres do certificado — textarea única (só sobreescreve se tiver valor guardado)
  const ct = S.certTextos||{};
  if (ct.textoCompleto) sv('d-cert-texto-completo', ct.textoCompleto);
  if (ct.cicloBasico)   sv('d-cert-ciclo-basico',   ct.cicloBasico);
  if (ct.cicloEJA)      sv('d-cert-ciclo-eja',      ct.cicloEJA);
  if (ct.labelConferido) sv('d-cert-label-conferido', ct.labelConferido);
  if (ct.labelDir)      sv('d-cert-label-dir',      ct.labelDir);
  if (ct.rodapeA)       sv('d-cert-rodape-a',       ct.rodapeA);
  if (ct.rodapeB)       sv('d-cert-rodape-b',       ct.rodapeB);
  const mg=S.margens||{};
  sv('d-mg-top',mg.top||'10mm'); sv('d-mg-bot',mg.bot||'10mm');
  sv('d-mg-left',mg.left||'10mm'); sv('d-mg-right',mg.right||'10mm');
  // Só renderizar elementos visuais das definições quando o tab de definições está activo
  const _defPane = document.getElementById('tab-definicoes');
  if (_defPane && _defPane.classList.contains('active')) {
    renderDocSigs();
  }
  if (document.getElementById('tab-professores')?.classList.contains('active')) renderDT();
  // Prazo de lançamento
  const inpPrazo = document.getElementById('d-prazo-data');
  if (inpPrazo) inpPrazo.value = S.prazoLancamento || '';
  atualizarPreviewPrazo();
  atualizarBannerPrazo();
  // Aplicar configuração de bloqueio de admin no formulário de registo
  const chkBloquear = document.getElementById('d-bloquear-admin-reg');
  if (chkBloquear) chkBloquear.checked = !!S.bloquearAdminReg;
  aplicarBloqueioAdminReg();
}

// Aplicar bloqueio de registo de admin ao formulário de registo
function aplicarBloqueioAdminReg() {
  const sel = document.getElementById('reg-cargo');
  if (!sel) return;
  const bloqueado = !!S.bloquearAdminReg;
  // Guardar valor actual
  const valorActual = sel.value;
  // Limpar opções
  sel.innerHTML = '<option value="">-- Selecione --</option>';
  if (!bloqueado) {
    // Mostrar todos os cargos
    sel.innerHTML += '<option value="Director">Director</option>';
    sel.innerHTML += '<option value="Subdirector Pedagógico">Subdirector Pedagógico</option>';
    sel.innerHTML += '<option value="Subdirector Administrativo">Subdirector Administrativo</option>';
    sel.innerHTML += '<option value="Chefe de Secretaria">Chefe de Secretaria</option>';
    sel.innerHTML += '<option value="Secretário Administrativo">Secretário Administrativo</option>';
    sel.innerHTML += '<option value="Secretário Pedagógico">Secretário Pedagógico</option>';
  }
  // Professor sempre disponível
  sel.innerHTML += '<option value="Professor">Professor(a)</option>';
  // Restaurar valor se ainda válido
  if (valorActual) {
    try { sel.value = valorActual; } catch(e) {}
  }
}

function updateSig(){
  const ph=$('sig-ph'), img=$('sig-img'), area=$('sig-area');
  if(S.insignia){
    if(ph) ph.style.display='none';
    if(img){ img.src=S.insignia; img.style.display='block'; }
    if(area) area.innerHTML='<img src="'+S.insignia+'" style="width:100%;height:100%;object-fit:contain;border-radius:50%">';
  } else {
    if(ph) ph.style.display='flex';
    if(img) img.style.display='none';
    if(area) area.innerHTML='<span style="font-size:22px">🏫</span>';
  }
}

function renderDocSigs(){
  const cont=$('d-doc-sigs'); if(!cont) return;
  if(!S.docSigs) S.docSigs={};
  let h='';
  DOCS.forEach(doc=>{
    if(!S.docSigs[doc.id]) S.docSigs[doc.id]={dir:true,sped:false,sadm:false,csec:false};
    const cfg=S.docSigs[doc.id];
    h+='<div style="margin-bottom:10px"><div style="font-size:11px;font-weight:700;color:var(--tx2);margin-bottom:4px">'+doc.nome+'</div><div class="flex wrap gap" style="gap:8px">';
    Object.keys(SIGS_MAP).forEach(k=>{
      h+='<label style="display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer"><input type="checkbox" data-doc="'+doc.id+'" data-sig="'+k+'" '+(cfg[k]?'checked':'')+'>'+SIGS_MAP[k]+'</label>';
    });
    h+='</div></div>';
  });
  cont.innerHTML=h;
  cont.querySelectorAll('input[type=checkbox]').forEach(cb=>{
    cb.addEventListener('change',()=>{
      const d=cb.dataset.doc, sg=cb.dataset.sig;
      if(!S.docSigs[d]) S.docSigs[d]={};
      S.docSigs[d][sg]=cb.checked;
      // Guardar imediatamente na BD/IDB
      if(typeof saveCfg==='function') saveCfg().catch(()=>{});
    });
  });
}

async function renderDT(){
  const cont=$('d-dt-list'); if(!cont) return;
  if(!Array.isArray(S.directores)) S.directores=[];
  let roster=null;
  try { roster=await _sgeGetTeacherRoster(false); }
  catch(error){ console.warn('[SGE] Não foi possível actualizar Directores de Turma a partir do módulo de professores:',error.message); }
  const rosterTeachers=_sgeActiveTeacherRoster(roster);
  const professores=roster?rosterTeachers.map(p=>({id:p.id,nome:p.nome,role:'teacher',status:'approved'})):[];
  // O mapa DB.dtm do módulo Gestão de Professores é a fonte de verdade.
  // As chaves têm o formato "9ª G", "7ª A" ou "1º Ano EJA A" e os valores são IDs de professores.
  if(roster&&roster.dtm&&typeof roster.dtm==='object'&&!Array.isArray(roster.dtm)){
    const anteriores=new Map(S.directores.map(x=>[String(x.classe)+'|'+String(x.turma),x]));
    const automaticos=[];
    Object.entries(roster.dtm).forEach(([label,profId])=>{
      const key=String(label||'').trim();
      let m=key.match(/^([789])ª?\s*(?:Classe\s*)?([A-R])$/i);
      let classe=m?m[1]:null,turma=m?m[2].toUpperCase():null;
      if(!m){
        m=key.match(/^([12])º?\s*Ano\s*EJA\s*-?\s*([A-R])$/i);
        if(m){classe='EJA'+m[1];turma=m[2].toUpperCase();}
      }
      if(!classe||!turma)return;
      const prof=rosterTeachers.find(p=>String(p.id)===String(profId));
      const anterior=anteriores.get(classe+'|'+turma)||{};
      automaticos.push({...anterior,classe,turma,nome:prof?prof.nome:'Sem professor',professorId:prof?prof.id:null,origem:'gestao-professores'});
    });
    const antes=JSON.stringify(S.directores);
    S.directores=automaticos;
    if(JSON.stringify(S.directores)!==antes){
      try{await saveCfg();}catch(error){console.warn('[SGE] Não foi possível guardar a distribuição automática de Directores de Turma:',error);}
    }
  }
  const distribuicaoAutomatica=!!(roster&&roster.dtm&&typeof roster.dtm==='object'&&!Array.isArray(roster.dtm));
  const botaoAdicionar=document.getElementById('btn-add-dt');
  if(botaoAdicionar)botaoAdicionar.style.display=distribuicaoAutomatica?'none':'';
  if(!S.directores.length){
    cont.innerHTML='<div style="font-size:12px;color:var(--tx3)">Nenhum Director de Turma definido no módulo Gestão de Professores.</div>';
    return;
  }
  let h='';
  S.directores.forEach((dt,i)=>{
    const profOpts='<option value="Sem professor" '+(dt.nome==='Sem professor'?'selected':'')+'>Sem professor</option>'+professores.map(p=>'<option value="'+escAttr(p.nome)+'" '+(dt.nome===p.nome?'selected':'')+'>'+escHTML(p.nome)+'</option>').join('');
    h+='<div class="flex gap aic mb wrap" style="gap:6px;background:var(--bg2);padding:8px;border-radius:8px">'
      +'<select class="fc" style="max-width:110px" '+(dt.origem==='gestao-professores'?'disabled':'')+' data-dti="'+i+'" data-dtf="classe">'
      +CLASSES_LIST.map(c=>'<option value="'+c+'" '+(dt.classe===c?'selected':'')+'>'+cls(c)+'</option>').join('')
      +'</select>'
      +'<select class="fc" style="max-width:90px" '+(dt.origem==='gestao-professores'?'disabled':'')+' data-dti="'+i+'" data-dtf="turma">'
      +TURMAS.map(t=>'<option value="'+t+'" '+(dt.turma===t?'selected':'')+'>'+t+'</option>').join('')
      +'</select>'
      +'<select class="fc" style="max-width:115px" data-dti="'+i+'" data-dtf="lingua" title="Língua estrangeira desta turma">'
      +'<option value="Inglês" '+((!dt.lingua||dt.lingua==='Inglês')?'selected':'')+'>🇬🇧 Inglesa</option>'
      +'<option value="Francês" '+(dt.lingua==='Francês'?'selected':'')+'>🇫🇷 Francesa</option>'
      +'</select>'
      +'<select class="fc" '+(dt.origem==='gestao-professores'?'disabled':'')+' data-dti="'+i+'" data-dtf="nome" style="flex:1">'
      +'<option value="">-- Seleccionar Professor --</option>'+profOpts+'</select>'
      +'<input type="number" class="fc" placeholder="Sala Nº" min="1" max="999" data-dti="'+i+'" data-dtf="sala" value="'+escAttr(dt.sala||'')+'" style="max-width:80px;padding:6px 8px" title="Número da Sala">'
      +'<input type="text" class="fc" placeholder="Período" data-dti="'+i+'" data-dtf="periodo" value="'+escAttr(dt.periodo||'')+'" style="max-width:80px;padding:6px 8px" title="Período da Turma (Manhã/Tarde/Noite)">'
      +'<span style="font-size:10px;color:var(--tx3)">Automático</span>'
      +'</div>';
  });
  cont.innerHTML=(distribuicaoAutomatica?'<div class="alert a-in" style="margin-bottom:8px;font-size:11px">ℹ️ Directores de Turma sincronizados automaticamente com a aba «Directores de Turma» do módulo Gestão de Professores. Para alterar a distribuição, faça-o nesse módulo.</div>':'')+h;
  cont.querySelectorAll('[data-dti]').forEach(el=>{
    el.addEventListener('change',async()=>{
      const i=+el.dataset.dti,f=el.dataset.dtf;
      S.directores[i][f]=el.value;
      if(f==='nome'){
        const prof=professores.find(p=>p.nome===el.value);
        S.directores[i].professorId=prof?prof.id:null;
      }
      await saveCfg();
      await sincronizarDirectorAoSupabase(S.directores[i]);
    });
  });
}
async function sincronizarDirectorAoSupabase(dt) {
  if (!SB || !isOnline || !dt.professorId) return;
  try {
    const { db, doc, collection, setDoc } = SB;
    // Guardar as definições completas na BD
    // (o professor vai ler isto quando fizer login)
    await setDoc(doc(collection(db, 'cfg'), 'main'), cleanSupabaseData({k:'main', v:S}));
  } catch(e) {
    console.warn('Erro ao sincronizar director:', e);
  }
}

// ========== DASHBOARD ==========
let _sgeDashboardRenderToken = 0;
function _sgeScheduleIdle(task, timeout = 1800) {
  const run = () => Promise.resolve().then(task).catch(error => {
    console.warn('[SGE] Tarefa secundária do dashboard:', error && error.message || error);
  });
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout });
  } else {
    setTimeout(run, 0);
  }
}

async function loadDash(){
  // Primeiro apresentar os indicadores essenciais, usando apenas dados locais.
  const token = ++_sgeDashboardRenderToken;
  const alunos = await getAllAlunosAno();
  const masc = alunos.filter(a=>a.sexo==='M').length;
  const fem = alunos.filter(a=>a.sexo==='F').length;
  const clSet = new Set(alunos.map(a=>a.classe));
  const trSet = new Set(alunos.map(a=>a.classe+'_'+a.turma));
  sv_inner('ds-tot',alunos.length);
  sv_inner('ds-mf','M:'+masc+' F:'+fem);
  sv_inner('ds-cls',clSet.size);
  sv_inner('ds-trm',trSet.size);
  sv_inner('ds-bkp',S.bkpDate?'Backup: '+new Date(S.bkpDate).toLocaleDateString('pt-AO'):'Backup: --');

  const _dashSnap = { tot:alunos.length, masc, fem, cls:clSet.size, trm:trSet.size, ts:Date.now() };
  try { localStorage.setItem(window._sgeProjectStorageKey('sge_dash_cache'), JSON.stringify(_dashSnap)); } catch(e) {}

  // O painel do professor só precisa dos indicadores essenciais acima.
  // Evitar descarregar todas as notas e inicializar gráficos no Android:
  // esses dados não são necessários para o trabalho diário do docente.
  if (currentUser && currentUser.role === 'teacher') return;

  // Gráficos, estatísticas de professores e histórico são complementares.
  // Executá-los quando o navegador tiver oportunidade, sem bloquear a navegação.
  _sgeScheduleIdle(async () => {
    if (token !== _sgeDashboardRenderToken ||
        !document.getElementById('tab-dashboard')?.classList.contains('active')) return;

    const notas = await getAllNotasAno();
    const loadCharts = window.SGELazy && window.SGELazy.loadCharts;
    if (typeof Chart !== 'function' && typeof loadCharts === 'function') {
      try { await loadCharts(); }
      catch (error) { console.warn('[SGE] Gráficos do Painel indisponíveis:', error && error.message || error); }
    }
    if (token !== _sgeDashboardRenderToken ||
        !document.getElementById('tab-dashboard')?.classList.contains('active')) return;
    renderDashCharts(alunos, notas);

    const _teacherStatsBox=document.getElementById('dash-professor-stats');
    const _teacherBreakdown=document.getElementById('dash-professor-breakdown');
    const _showTeacherStats=!!(currentUser&&currentUser.role==='admin');
    if(_teacherStatsBox)_teacherStatsBox.style.display=_showTeacherStats?'':'none';
    if(_teacherBreakdown)_teacherBreakdown.style.display=_showTeacherStats?'':'none';
    if(_showTeacherStats){
      try{await _sgeLoadTeacherDashboardStats();}
      catch(e){sv_inner('ds-prof-total','—');sv_inner('ds-prof-turmas','—');const box=document.getElementById('ds-prof-list');if(box)box.innerHTML='<div class="alert a-wa">Não foi possível carregar as estatísticas dos professores: '+escHTML(e.message||String(e))+'</div>';}
    }
    if (token !== _sgeDashboardRenderToken ||
        !document.getElementById('tab-dashboard')?.classList.contains('active')) return;

    const _yearBanner = document.getElementById('year-banner-area');
    if (_yearBanner) {
      const _pz = _getPrazoInfo ? _getPrazoInfo() : null;
      const _pzOld = _yearBanner.querySelector('.sge-prazo-alert');
      if (_pzOld) _pzOld.remove();
      if (_pz && _pz.diasRestantes <= 7) {
        const _cor = _pz.expirado ? '#ef4444' : (_pz.diasRestantes <= 2 ? '#ef4444' : '#f59e0b');
        const _msg = _pz.expirado
          ? '⚠️ O prazo de lançamento de notas terminou!'
          : `⏰ Faltam ${_pz.diasRestantes} dia(s) para o prazo de notas (${new Date(_pz.dataTs).toLocaleDateString('pt-AO')})`;
        const _b = document.createElement('div');
        _b.className = 'sge-prazo-alert';
        _b.style.cssText = `background:${_cor}15;border:1px solid ${_cor}40;border-radius:10px;padding:12px 16px;margin-bottom:14px;font-size:13px;color:${_cor};font-weight:600`;
        _b.textContent = _msg;
        _yearBanner.appendChild(_b);
      }
    }
    if (currentUser && currentUser.role === 'admin') renderDashNotifications();
  }, 1800);
}

function sv_inner(id,v){const e=$(id); if(e) e.textContent=v;}

async function _sgeGetAdminHistoryWindow() {
  const userId = String(currentUser && currentUser.id || '');
  if (!userId) return [];
  if (_sgeAdminHistoryWindowPromise && _sgeAdminHistoryWindowUserId === userId) return _sgeAdminHistoryWindowPromise;
  _sgeAdminHistoryWindowUserId = userId;
  _sgeAdminHistoryWindowPromise = (async () => {
    await ensureDB();
    const store = DB.transaction('historico', 'readonly').objectStore('historico');
    if (!store.indexNames.contains('timestamp')) {
      const all = await dbAll('historico');
      return all.sort((a,b) => (b.timestamp||0) - (a.timestamp||0));
    }
    return new Promise((resolve, reject) => {
      const rows = [];
      let ownLogins = 0;
      const request = store.index('timestamp').openCursor(null, 'prev');
      request.onsuccess = () => {
        const cursor = request.result;
        // Limite superior protege contas com poucos logins contra uma varredura ilimitada.
        if (!cursor || (ownLogins >= 2 && rows.length >= 30) || rows.length >= 2000) { resolve(rows); return; }
        const item = cursor.value;
        if (item) {
          rows.push(item);
          if (String(item.utilizadorId || '') === userId && item.tipo === 'login') ownLogins++;
        }
        cursor.continue();
      };
      request.onerror = () => reject(request.error || new Error('Não foi possível ler o histórico recente.'));
    });
  })().catch(error => {
    _sgeAdminHistoryWindowPromise = null;
    throw error;
  });
  return _sgeAdminHistoryWindowPromise;
}
window._sgeInvalidateAdminHistoryWindow = function() {
  _sgeAdminHistoryWindowPromise = null;
  _sgeAdminHistoryWindowUserId = null;
};

async function renderDashNotifications() {
  const cont = $('notif-list');
  if (!cont) return;
  try {
    const hist = await _sgeGetAdminHistoryWindow();
    const recent = hist.slice(0, 30);
    if (!recent.length) {
      cont.innerHTML = '<div style="color:var(--tx3);padding:8px">Sem actividade recente.</div>';
      return;
    }
    const TIPO_ICONS = {login:'🔑',edicao:'✏️',matricula:'📋',eliminacao:'🗑️',aprovacao:'✅',rejeicao:'❌',backup:'💾',registo:'📝',limpeza:'🧹',novo_ano:'🏁'};
    cont.innerHTML = recent.map(h => {
      const dt = new Date(h.timestamp);
      const dtStr = dt.toLocaleDateString('pt-AO') + ' ' + dt.toLocaleTimeString('pt-AO',{hour:'2-digit',minute:'2-digit'});
      const icon = TIPO_ICONS[h.tipo] || '📌';
      const profBadge = h.origem === 'professor' ? ' <span style="font-size:9px;background:rgba(168,85,247,.2);color:#a855f7;padding:1px 5px;border-radius:8px">🎓 Prof</span>' : '';
      return `<div style="padding:7px 10px;border-bottom:1px solid var(--br);display:flex;gap:8px;align-items:flex-start">
        <span style="font-size:14px;flex-shrink:0">${icon}</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;color:var(--tx)">${h.utilizadorNome||'Sistema'}${profBadge}</div>
          <div style="color:var(--tx2);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h.descricao||''}</div>
        </div>
        <div style="font-size:10px;color:var(--tx3);flex-shrink:0;white-space:nowrap">${dtStr}</div>
      </div>`;
    }).join('');
  } catch(e) {
    if (cont) cont.innerHTML = '<div style="color:var(--tx3);padding:8px">Erro ao carregar notificações.</div>';
  }
}

function destroyChart(id){if(charts[id]){charts[id].destroy(); delete charts[id];}}

// ── calcMediaGeralBulk ────────────────────────────────────────────────────────
// Para turmas grandes, constrói o mapa de notas UMA VEZ e reutiliza-o para
// calcular médias de todos os alunos — O(n) em vez de O(n²).
// Uso: const notasMap = _buildNotasMap(notas);
//      alunos.forEach(a => calcMediaGeral(a, notasMap, ano));
// calcMediaGeral aceita tanto Array como Map (retrocompatível).
function calcMediaGeralBulk(alunos, notas, ano) {
  const notasMap = _buildNotasMap(notas);
  return alunos.map(a => ({ aluno: a, media: calcMediaGeral(a, notasMap, ano) }));
}
window.calcMediaGeralBulk = calcMediaGeralBulk;

function renderDashCharts(alunos,notas){
  // Os gráficos são complementares: a ausência da biblioteca externa (por exemplo,
  // em arranque offline sem Chart.js em cache) nunca pode interromper o Painel.
  if (typeof Chart !== 'function') {
    ['ch-cls','ch-sex','ch-tri','ch-dis'].forEach(id => destroyChart(id));
    return;
  }
  destroyChart('ch-cls'); destroyChart('ch-sex'); destroyChart('ch-tri'); destroyChart('ch-dis');
  const cc={}; alunos.forEach(a=>{ cc[cls(a.classe)] = (cc[cls(a.classe)]||0)+1; });
  const ctx1=$('ch-cls');
  if(ctx1) charts['ch-cls'] = new Chart(ctx1,{
    type:'bar', data:{ labels:Object.keys(cc), datasets:[{ label:'Alunos', data:Object.values(cc), backgroundColor:'rgba(59,130,246,.7)', borderRadius:6 }] },
    options:{ responsive:true, plugins:{ legend:{display:false} }, scales:{ x:{grid:{display:false}}, y:{grid:{color:'rgba(255,255,255,.05)'}} } }
  });
  const ctx2=$('ch-sex');
  if(ctx2) charts['ch-sex'] = new Chart(ctx2,{
    type:'doughnut', data:{ labels:['Masculino','Feminino'], datasets:[{ data:[alunos.filter(a=>a.sexo==='M').length, alunos.filter(a=>a.sexo==='F').length], backgroundColor:['rgba(59,130,246,.8)','rgba(236,72,153,.8)'], borderWidth:0 }] },
    options:{ responsive:true, cutout:'65%', plugins:{ legend:{position:'bottom'} } }
  });
  const triM=[1,2,3].map(t=>{ const ns=notas.filter(n=>n.anoLectivo===S.ano && n['mt'+t]!=null && typeof n['mt'+t]==='number').map(n=>n['mt'+t]); return ns.length ? (ns.reduce((a,b)=>a+b,0)/ns.length).toFixed(1) : 0; });
  const ctx3=$('ch-tri');
  if(ctx3) charts['ch-tri'] = new Chart(ctx3,{
    type:'line', data:{ labels:['T1','T2','T3'], datasets:[{ label:'Média', data:triM, borderColor:'#22c55e', backgroundColor:'rgba(34,197,94,.1)', tension:.4, fill:true, pointBackgroundColor:'#22c55e', pointRadius:5 }] },
    options:{ responsive:true, plugins:{ legend:{display:false} }, scales:{ y:{ min:0, max:20, grid:{color:'rgba(255,255,255,.05)'} } } }
  });
  if(alunos.length>0){
    const dd=discs(alunos[0]);
    const alunosPorId=new Map(alunos.map(a=>[String(a.id),a]));
    const notasPorDisciplina=new Map();
    notas.forEach(n=>{
      if(n.anoLectivo!==S.ano)return;
      if(!notasPorDisciplina.has(n.disciplina))notasPorDisciplina.set(n.disciplina,[]);
      notasPorDisciplina.get(n.disciplina).push(n);
    });
    const m=dd.map(d=>{
      const vs=notasPorDisciplina.get(d)||[];
      let total=0,quantidade=0;
      vs.forEach(n=>{
        const a=alunosPorId.get(String(n.alunoId));
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const valor=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,a&&(a.classe==='9'||a.classe==='EJA2'));
        if(valor!==null){total+=valor;quantidade++;}
      });
      return quantidade?(total/quantidade).toFixed(1):0;
    });
    const ctx4=$('ch-dis');
    if(ctx4) charts['ch-dis'] = new Chart(ctx4,{
      type:'bar', data:{ labels:dd.map(d=>d.length>12?d.slice(0,10)+'..':d), datasets:[{ data:m, backgroundColor:m.map(v=>+v>=10?'rgba(34,197,94,.7)':'rgba(239,68,68,.7)'), borderRadius:4 }] },
      options:{ responsive:true, plugins:{ legend:{display:false} }, scales:{ y:{ min:0, max:20, grid:{color:'rgba(255,255,255,.05)'} }, x:{ ticks:{ font:{size:9} } } } }
    });
  }
}

// ========== ALUNOS SEM TURMA ==========
let _modoSelST = false;
let _selST = new Set();   // ids dos alunos seleccionados
let _add1AlunoId = null;  // id do aluno que está a ser adicionado individualmente

// Alternar sub-abas de Alunos
function initAlSubtabs() {
  document.querySelectorAll('[data-alsub]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-alsub]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const sub = btn.dataset.alsub;
      const comT = document.getElementById('al-sub-comturma');
      const semT = document.getElementById('al-sub-semturma');
      const actComT = document.getElementById('al-actions-com-turma');
      const actSemT = document.getElementById('al-actions-sem-turma');
      if (sub === 'comturma') {
        comT.style.display = ''; semT.style.display = 'none';
        if (actComT) actComT.style.display = '';
        if (actSemT) actSemT.style.display = 'none';
        _modoSelST = false; _selST.clear();
        document.getElementById('btn-add-sel-st').style.display = 'none';
        const stca = document.getElementById('st-check-all');
        if (stca) stca.style.display = 'none';
      } else {
        comT.style.display = 'none'; semT.style.display = '';
        if (actComT) actComT.style.display = 'none';
        if (actSemT) actSemT.style.display = '';
        loadSemTurma();
      }
    });
  });
}

async function loadSemTurma() {
  const todos = await getAllAlunosAno(); // OPT-1/2: índice + cache
  const sSrch = (document.getElementById('st-search')?.value || '').toLowerCase();
  const sCls  = document.getElementById('st-cls')?.value || '';
  const sPer  = document.getElementById('st-per')?.value || '';
  let lista = todos.filter(a => !a.turma || a.turma === '');
  if (sSrch) lista = lista.filter(a => a.nome.toLowerCase().includes(sSrch));
  if (sCls)  lista = lista.filter(a => a.classe === sCls);
  if (sPer)  lista = lista.filter(a => a.periodo === sPer);
  lista.sort((a, b) => a.nome.localeCompare(b.nome));

  // Badge count
  const total = todos.filter(a => !a.turma || a.turma === '').length;
  const badge = document.getElementById('st-badge');
  if (badge) { badge.textContent = total; badge.style.display = total > 0 ? '' : 'none'; }

  const tbody = document.getElementById('st-tbody');
  const cnt   = document.getElementById('st-count');
  if (!tbody) return;

  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:20px;color:var(--tx3)">✅ Nenhum aluno sem turma</td></tr>';
    if (cnt) cnt.textContent = '0 alunos';
    return;
  }

  tbody.innerHTML = lista.map((a, i) => {
    const dn = idade(a.dnasc);
    const genero = a.sexo === 'F' ? 'Feminino' : 'Masculino';
    const checked = _selST.has(a.id) ? 'checked' : '';
    return `<tr style="border-bottom:1px solid var(--br)${_selST.has(a.id) ? ';background:rgba(59,130,246,.08)' : ''}">
      <td style="padding:6px 8px;text-align:center">
        <input type="checkbox" class="st-chk" data-id="${a.id}" ${checked} style="display:${_modoSelST?'':'none'};cursor:pointer">
      </td>
      <td style="padding:6px 8px">${i+1}</td>
      <td style="padding:6px 8px;font-weight:600">${a.nome}</td>
      <td style="padding:6px 8px">${dn}</td>
      <td style="padding:6px 8px">${genero}</td>
      <td style="padding:6px 8px">${cls(a.classe)||a.classe||'--'}</td>
      <td style="padding:6px 8px">${a.periodo||'--'}</td>
      <td style="padding:6px 8px">
        <button class="btn btn-p btn-xs btn-add1-st" data-id="${a.id}">➕ Adicionar em Turma</button>
      </td>
    </tr>`;
  }).join('');

  if (cnt) cnt.textContent = lista.length + ' aluno' + (lista.length !== 1 ? 's' : '');

  // listeners botões individuais
  tbody.querySelectorAll('.btn-add1-st').forEach(btn => {
    btn.addEventListener('click', () => abrirAdd1Turma(btn.dataset.id));
  });
  // listeners checkboxes
  tbody.querySelectorAll('.st-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      if (chk.checked) _selST.add(chk.dataset.id);
      else _selST.delete(chk.dataset.id);
      actualizarBtnAddSel();
    });
  });
  // checkbox "seleccionar todos"
  const stca = document.getElementById('st-check-all');
  if (stca) {
    stca.checked = _selST.size === lista.length && lista.length > 0;
    stca.style.display = _modoSelST ? '' : 'none';
    stca.onchange = () => {
      if (stca.checked) lista.forEach(a => _selST.add(a.id));
      else _selST.clear();
      loadSemTurma();
      actualizarBtnAddSel();
    };
  }
}

function actualizarBtnAddSel() {
  const btn = document.getElementById('btn-add-sel-st');
  if (btn) {
    if (_selST.size > 0) {
      btn.style.display = '';
      btn.textContent = '✅ Adicionar ' + _selST.size + ' Seleccionado' + (_selST.size !== 1 ? 's' : '');
    } else {
      btn.style.display = 'none';
    }
  }
}

// Populatar select de turmas para uma classe
function popTurmasSelect(selectId, classe) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const turmasPoss = classe ? TURMAS : [];
  sel.innerHTML = '<option value="">-- Selec --</option>' + turmasPoss.map(t => `<option value="${t}">${t}</option>`).join('');
}

async function abrirAdd1Turma(alunoId) {
  _add1AlunoId = alunoId;
  const todos = await getAllAlunosAno(); // OPT-1
  const aluno = todos.find(a => a.id === alunoId);
  if (!aluno) return;
  const lbl = document.getElementById('add1-nome-label');
  if (lbl) lbl.textContent = 'Aluno: ' + aluno.nome + ' (' + cls(aluno.classe) + ')';
  popTurmasSelect('add1-trm', aluno.classe);
  openMo('mo-add-turma-1');
}

async function confirmarAdd1Turma() {
  const trm = document.getElementById('add1-trm')?.value;
  if (!trm) { toast('Seleccione a turma.', 'error'); return; }
  const todos = await getAllAlunosAno(); // OPT-1
  const aluno = todos.find(a => a.id === _add1AlunoId);
  if (!aluno) return;
  aluno.turma = trm;
  aluno._ordemLista = _sgeNextRosterOrder(todos,aluno.classe,trm,aluno.anoLectivo||S.ano);
  aluno._updatedAt = Date.now();
  fbWrite('alunos', aluno.id, aluno); // BD primeiro
  await dbPut('alunos', aluno);
  _invalidarCache('alunos'); // OPT-2
  scheduleAutoSync();
  logAction('edicao', 'alunos', aluno.nome + ' adicionado na ' + cls(aluno.classe) + ' T' + trm);
  toast(aluno.nome + ' adicionado na Turma ' + trm + '!', 'success');
  closeMo('mo-add-turma-1');
  loadSemTurma();
  loadAlunos();
}

async function abrirAddSelTurma() {
  if (_selST.size === 0) { toast('Seleccione pelo menos um aluno.', 'warning'); return; }
  const todos = await getAllAlunosAno(); // OPT-1
  const primeiro = todos.find(a => _selST.has(a.id));
  const lbl = document.getElementById('addsel-info-label');
  if (lbl) lbl.textContent = _selST.size + ' aluno' + (_selST.size !== 1 ? 's' : '') + ' seleccionado' + (_selST.size !== 1 ? 's' : '');
  popTurmasSelect('addsel-trm', primeiro ? primeiro.classe : '');
  openMo('mo-add-turma-sel');
}

async function confirmarAddSelTurma() {
  const trm = document.getElementById('addsel-trm')?.value;
  if (!trm) { toast('Seleccione a turma.', 'error'); return; }
  const todos = await getAllAlunosAno(); // OPT-1
  let n = 0;
  let classeUsada = '';
  const proximasOrdens=new Map();
  for (const id of _selST) {
    const aluno = todos.find(a => a.id === id);
    if (!aluno) continue;
    const chaveLista=String(aluno.classe||'')+'|'+String(trm)+'|'+String(aluno.anoLectivo||S.ano);
    if(!proximasOrdens.has(chaveLista))proximasOrdens.set(chaveLista,_sgeNextRosterOrder(todos,aluno.classe,trm,aluno.anoLectivo||S.ano));
    aluno.turma = trm;
    aluno._ordemLista=proximasOrdens.get(chaveLista);
    proximasOrdens.set(chaveLista,aluno._ordemLista+1);
    aluno._updatedAt = Date.now();
    fbWrite('alunos', aluno.id, aluno); // BD primeiro
    await dbPut('alunos', aluno);
    classeUsada = aluno.classe;
    n++;
  }
  _invalidarCache('alunos'); // OPT-2
  scheduleAutoSync();
  logAction('edicao', 'alunos', n + ' alunos adicionados na Turma ' + trm);
  toast(n + ' aluno' + (n !== 1 ? 's' : '') + ' adicionado' + (n !== 1 ? 's' : '') + ' na Turma ' + trm + '!', 'success');
  closeMo('mo-add-turma-sel');
  _selST.clear();
  actualizarBtnAddSel();
  loadSemTurma();
  loadAlunos();
}

// Compatibilidade com chamadas antigas: a ordenação alfabética foi desactivada.
async function ordenarTurmaAZ(){ return; }

async function abrirDistTurmas() {
  const todos = await getAllAlunosAno(); // OPT-1
  const semTurma = todos.filter(a => a.anoLectivo === S.ano && (!a.turma || a.turma === ''));
  if (!semTurma.length) { toast('Não há alunos sem turma.', 'info'); return; }
  // Preencher classes disponíveis
  const classesST = [...new Set(semTurma.map(a => a.classe))].sort();
  const distCls = document.getElementById('dist-cls');
  if (distCls) {
    distCls.innerHTML = '<option value="">-- Todas as classes --</option>' + classesST.map(c => `<option value="${c}">${cls(c)}</option>`).join('');
  }
  actualizarDistPreview();
  openMo('mo-dist-turmas');
}

async function actualizarDistPreview() {
  const todos = await getAllAlunosAno(); // OPT-1
  const clsFil = document.getElementById('dist-cls')?.value || '';
  const npt = parseInt(document.getElementById('dist-npt')?.value) || 35;
  let semTurma = todos.filter(a => a.anoLectivo === S.ano && (!a.turma || a.turma === ''));
  if (clsFil) semTurma = semTurma.filter(a => a.classe === clsFil);
  const prev = document.getElementById('dist-preview');
  if (!prev) return;
  if (!semTurma.length) { prev.innerHTML = '<span style="color:var(--tx3)">Sem alunos correspondentes.</span>'; return; }
  // Calcular turmas necessárias
  const nTurmas = Math.ceil(semTurma.length / npt);
  const nomesTurmas = TURMAS.slice(0, nTurmas);
  prev.innerHTML = `<strong>${semTurma.length}</strong> alunos → <strong>${nTurmas}</strong> turma${nTurmas!==1?'s':''}: <strong>${nomesTurmas.join(', ')}</strong><br>
    <span style="color:var(--tx3);font-size:11px">Aprox. ${Math.floor(semTurma.length/nTurmas)}–${Math.ceil(semTurma.length/nTurmas)} alunos por turma · distribuição por idade (mais novos nas primeiras turmas)</span>`;
}

async function confirmarDistTurmas() {
  const todos = await getAllAlunosAno(); // OPT-1
  const clsFil = document.getElementById('dist-cls')?.value || '';
  const npt = parseInt(document.getElementById('dist-npt')?.value) || 35;
  if (!npt || npt < 1) { toast('Defina o número de alunos por turma.', 'error'); return; }

  let semTurma = todos.filter(a => a.anoLectivo === S.ano && (!a.turma || a.turma === ''));
  if (clsFil) semTurma = semTurma.filter(a => a.classe === clsFil);
  if (!semTurma.length) { toast('Sem alunos para distribuir.', 'info'); closeMo('mo-dist-turmas'); return; }

  // Ordenar por idade crescente (mais novos = dnasc mais recente = valor maior)
  semTurma.sort((a, b) => {
    const da = a.dnasc || '2000-01-01', db2 = b.dnasc || '2000-01-01';
    return da < db2 ? 1 : da > db2 ? -1 : 0; // mais novos primeiro
  });

  const nTurmas = Math.ceil(semTurma.length / npt);
  const nomesTurmas = TURMAS.slice(0, nTurmas);

  // Distribuir: alunos mais novos nas primeiras turmas, aleatório dentro de cada grupo
  const grupos = [];
  for (let i = 0; i < nTurmas; i++) grupos.push([]);
  // Dividir em nTurmas grupos por ordem de idade, depois baralhar dentro de cada grupo
  const tamBase = Math.floor(semTurma.length / nTurmas);
  let extra = semTurma.length % nTurmas;
  let idx = 0;
  for (let i = 0; i < nTurmas; i++) {
    const tam = tamBase + (extra > 0 ? 1 : 0);
    if (extra > 0) extra--;
    // Pegar alunos consecutivos (já ordenados por idade), baralhar aleatoriamente dentro do grupo
    const grupo = semTurma.slice(idx, idx + tam);
    // Fisher-Yates shuffle
    for (let j = grupo.length - 1; j > 0; j--) {
      const k = Math.floor(Math.random() * (j + 1));
      [grupo[j], grupo[k]] = [grupo[k], grupo[j]];
    }
    grupos[i] = grupo;
    idx += tam;
  }

  // Guardar com turma atribuída, preservando a sequência original dos grupos.
  let total = 0;
  for (let i = 0; i < nTurmas; i++) {
    const turma = nomesTurmas[i];
    const grupo = grupos[i];
    let ordemLista=_sgeNextRosterOrder(todos,clsFil||grupo[0]?.classe,turma,S.ano);
    for (const aluno of grupo) {
      aluno.turma = turma;
      aluno._ordemLista=ordemLista++;
      aluno._updatedAt = Date.now();
      fbWrite('alunos', aluno.id, aluno); // BD primeiro
      await dbPut('alunos', aluno);
      total++;
    }
  }
  scheduleAutoSync();
  _invalidarCache('alunos'); // OPT-2
  logAction('edicao', 'alunos', 'Distribuição automática: ' + total + ' alunos → ' + nTurmas + ' turmas (' + nomesTurmas.join(',') + ')');
  toast(total + ' alunos distribuídos em ' + nTurmas + ' turma' + (nTurmas !== 1 ? 's' : '') + '!', 'success');
  closeMo('mo-dist-turmas');
  loadSemTurma();
  loadAlunos();
  loadDash();
}

// Importar lista para alunos sem turma (igual à importarPasteLista mas sem turma)
async function importarPasteSTLista() {
  const c = document.getElementById('pst-cls')?.value || '';
  if (!c) { toast('Seleccione a classe.', 'error'); return; }
  const p = document.getElementById('pst-per')?.value || 'Manhã';
  const l = document.getElementById('pst-lng')?.value || 'Inglês';
  const txt = (document.getElementById('pst-textarea')?.value || '').trim();
  if (!txt) { toast('Cole os dados primeiro.', 'error'); return; }
  const linhas = txt.split('\n').filter(ln => ln.trim());
  let cnt = 0, skip = 0;
  for (const ln of linhas) {
    const cols = ln.split('\t');
    if (cols.length < 1) continue;
    const col0 = String(cols[0] || '').trim().toLowerCase();
    if (col0 === 'nº' || col0 === 'no' || col0 === '#' || col0 === 'nome' || col0 === 'número') { skip++; continue; }
    let nome, idadeV, sexoV;
    const priColIsNum = !isNaN(parseInt(cols[0]));
    if (priColIsNum) { nome = String(cols[1] || '').trim(); idadeV = parseInt(cols[2]) || 0; sexoV = String(cols[3] || 'M').toUpperCase(); }
    else { nome = String(cols[0] || '').trim(); idadeV = parseInt(cols[1]) || 0; sexoV = String(cols[2] || 'M').toUpperCase(); }
    if (!nome) continue;
    const sx = sexoV.includes('F') ? 'F' : sexoV.includes('M') ? 'M' : (_detectarSexo(nome)||'M');
    const proc = await gerarProc();
    const dnasc = idadeV ? String(new Date().getFullYear() - idadeV) + '-01-01' : '';
    let masterId = uid();
    const _aST = {
      id: uid(), processo: proc, nome, sexo: sx, dnasc,
      pai: '', mae: '', enc: '', tel: '', email: '', nat: '', mun: '', prov: '', deficiencia:'Não tem',
      bi: '', biLoc: '', biDat: '', classe: c, turma: '', periodo: p, lingua: l,
      foto: '', anoLectivo: S.ano, masterId, criadoEm: new Date().toISOString(), _updatedAt: Date.now()
    };
    fbWrite('alunos', _aST.id, _aST); // BD primeiro
    await dbPut('alunos', _aST);
    cnt++;
  }
  _invalidarCache('alunos'); // OPT-2: invalidar após importação em bloco
  scheduleAutoSync();
  logAction('matricula', 'alunos', 'Importação sem turma: ' + cnt + ' alunos · Classe ' + c);
  toast(cnt + ' alunos importados' + (skip ? ' (' + skip + ' linhas ignoradas)' : '') + '!', 'success');
  closeMo('mo-paste-st');
  loadSemTurma();
  loadDash();
}

// ========== MATRÍCULA ==========
function autoEnc(){
  const pai=gv('m-pai'), mae=gv('m-mae'), enc=$('m-enc');
  if(enc && !enc._manual){ if(pai) enc.value=pai; else if(mae) enc.value=mae; else enc.value=''; }
}

function limparMat(){
  ['m-nome','m-proc','m-pai','m-mae','m-enc','m-tel','m-email','m-nat','m-mun','m-prov','m-bi','m-biloc'].forEach(id=>sv(id,''));
  sv('m-deficiencia','Não tem');
  sv('m-sexo',''); sv('m-cls',''); sv('m-dnasc',''); sv('m-bidat','');
  sv('m-per','Manhã'); sv('m-lng','Inglês'); sv('m-foto-data','');
  const a=$('m-foto-area'); if(a) a.innerHTML='<span style="font-size:28px">📷</span><span style="font-size:10px;color:var(--tx3);margin-top:3px">Clique</span>';
  const e=$('m-enc'); if(e) e._manual=false;
}

// OPT-4: gerarProc delega para gerarProcOpt (sem dbAll — usa contador em cfg)
async function gerarProc(){ return gerarProcOpt(); }


// ── Verificação de nome duplicado (98-100% similares) ───────────────────
function _normalizarNomeComparacao(nome) {
  return (nome||'')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9 ]/g,'')
    .replace(/\s+/g,' ')
    .trim();
}

function _similitudadeNomes(a, b) {
  const na = _normalizarNomeComparacao(a);
  const nb = _normalizarNomeComparacao(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;  // 100% igual

  // Comparar palavras na mesma ordem (sequência)
  const wa = na.split(' ');
  const wb = nb.split(' ');

  // Verificar se são as mesmas palavras EXACTAS na mesma ordem
  if (wa.join(' ') === wb.join(' ')) return 1.0;

  // Comparar conjuntos de palavras (ordem diferente = palavras iguais mas reorganizadas = ACEITA)
  const setA = new Set(wa);
  const setB = new Set(wb);
  const intersect = [...setA].filter(w => setB.has(w)).length;
  const union = new Set([...wa, ...wb]).size;

  // Jaccard similarity sobre conjuntos de palavras
  const jaccard = intersect / union;

  // Levenshtein sobre strings normalizadas
  const lenA = na.length, lenB = nb.length;
  const dp = Array.from({length:lenA+1},(_,i) => Array.from({length:lenB+1},(_,j) => j===0?i:i===0?j:0));
  for(let i=1;i<=lenA;i++) for(let j=1;j<=lenB;j++)
    dp[i][j] = na[i-1]===nb[j-1] ? dp[i-1][j-1] : 1+Math.min(dp[i-1][j],dp[i][j-1],dp[i-1][j-1]);
  const editSim = 1 - dp[lenA][lenB] / Math.max(lenA, lenB);

  // Combinação: 60% edit-sim + 40% jaccard
  return editSim * 0.6 + jaccard * 0.4;
}

// Verificar duplicado antes de matricular
// Retorna Promise<boolean> — true = pode prosseguir, false = cancelado pelo utilizador
function _avaliarIdentidadeMatricula(nomeNovo, biNovo, dnascNovo, alunos, candidatos) {
  const normalizarBI = valor =>
    String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  const nomeNorm = _normalizarNomeComparacao(nomeNovo);
  const biNorm = normalizarBI(biNovo);
  const dataNorm = String(dnascNovo || '').trim();

  const porNomeData = alunos.filter(a =>
    _normalizarNomeComparacao(a.nome) === nomeNorm &&
    String(a.dnasc || '').trim() === dataNorm
  );

  const idsCandidatos = [...new Set(
    candidatos.map(a => String(a.masterId || '').trim()).filter(Boolean)
  )];

  const todosCandidatosIdentificados =
    candidatos.length > 0 &&
    candidatos.every(a => String(a.masterId || '').trim()) &&
    idsCandidatos.length === 1;

  const biCandidatos = candidatos
    .map(a => normalizarBI(a.bi))
    .filter(Boolean);

  const biNomeData = porNomeData
    .map(a => normalizarBI(a.bi))
    .filter(Boolean);

  let podeSerMesmaPessoa = false;
  let masterId = null;
  let motivo = 'Não existem dados suficientes para confirmar a identidade.';

  if (biNorm) {
    const haBIContraditorio =
      biCandidatos.some(bi => bi !== biNorm) ||
      biNomeData.some(bi => bi !== biNorm);

    const registosBI = alunos.filter(
      a => normalizarBI(a.bi) === biNorm
    );

    const idsBI = [...new Set(
      registosBI.map(a => String(a.masterId || '').trim()).filter(Boolean)
    )];

    const todosRegistosBIIdentificados =
      registosBI.length > 0 &&
      registosBI.every(a => String(a.masterId || '').trim()) &&
      idsBI.length === 1;

    if (haBIContraditorio) {
      motivo = 'Existem números de BI diferentes associados a registos com identidade semelhante.';
    } else if (!todosCandidatosIdentificados) {
      motivo = 'Os registos semelhantes não têm uma identidade única e comprovada.';
    } else if (!todosRegistosBIIdentificados) {
      motivo = 'O BI indicado não permite identificar um único registo principal.';
    } else if (idsCandidatos[0] !== idsBI[0]) {
      motivo = 'Os registos semelhantes e o BI apontam para identidades diferentes.';
    } else {
      podeSerMesmaPessoa = true;
      masterId = idsBI[0];
      motivo = 'BI coincidente e identidade principal inequívoca.';
    }
  } else {
    const idsNomeData = [...new Set(
      porNomeData.map(a => String(a.masterId || '').trim()).filter(Boolean)
    )];

    const todosNomeDataIdentificados =
      porNomeData.length > 0 &&
      porNomeData.every(a => String(a.masterId || '').trim()) &&
      idsNomeData.length === 1;

    const biSemContradicao = biNomeData.length <= 1;

    if (!dataNorm || porNomeData.length === 0) {
      motivo = 'Sem BI, é necessário nome e data de nascimento exactamente coincidentes.';
    } else if (!biSemContradicao) {
      motivo = 'Existem números de BI contraditórios associados ao mesmo nome e data de nascimento.';
    } else if (!todosCandidatosIdentificados || !todosNomeDataIdentificados) {
      motivo = 'Os registos encontrados não permitem confirmar uma identidade única.';
    } else if (idsCandidatos[0] !== idsNomeData[0]) {
      motivo = 'Os registos semelhantes apontam para identidades diferentes.';
    } else {
      podeSerMesmaPessoa = true;
      masterId = idsNomeData[0];
      motivo = 'Nome e data de nascimento coincidentes, sem conflito de identidade.';
    }
  }

  return {
    canSame: podeSerMesmaPessoa,
    masterId,
    reason: motivo
  };
}

async function _verificarNomeDuplicado(nomeNovo, alunosExistentes, biNovo, dnascNovo) {
  const THRESHOLD = 0.98;
  const normalizarBI = valor =>
    String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  const biNovoNorm = normalizarBI(biNovo);

  const candidatos = alunosExistentes
    .map(a => {
      const biCoincidente = !!biNovoNorm &&
        normalizarBI(a.bi) === biNovoNorm;

      return {
        aluno: a,
        similaridade: _similitudadeNomes(nomeNovo, a.nome),
        porBI: biCoincidente
      };
    })
    .filter(item =>
      item.similaridade >= THRESHOLD || item.porBI
    )
    .sort((a, b) => {
      if (a.porBI !== b.porBI) return a.porBI ? -1 : 1;
      return b.similaridade - a.similaridade;
    });

  if (!candidatos.length) {
    return { decision: 'new' };
  }

  const alunosCandidatos = candidatos.map(item => item.aluno);

  const identidade = _avaliarIdentidadeMatricula(
    nomeNovo,
    biNovo,
    dnascNovo,
    alunosExistentes,
    alunosCandidatos
  );

  return new Promise(resolve => {
    _abrirModalDuplicado(
      nomeNovo,
      biNovo,
      dnascNovo,
      candidatos,
      identidade,
      resolve
    );
  });
}

// Modal de confirmação de identidade na matrícula.
function _abrirModalDuplicado(nomeNovo, biNovo, dnascNovo, candidatos, identidade, callback) {
  let mo = document.getElementById('mo-dup-aluno');

  if (!mo) {
    mo = document.createElement('div');
    mo.id = 'mo-dup-aluno';
    mo.className = 'mo';
    document.body.appendChild(mo);
  }

  mo.innerHTML = `
    <div class="mo-box" style="max-width:560px;border:2px solid #f59e0b">
      <div class="mo-hd" style="background:rgba(245,158,11,.12)">
        <div class="mo-title" style="color:#f59e0b;display:flex;gap:8px;align-items:center">
          <span style="font-size:22px">⚠️</span>
          <span>Verificação de possível aluno duplicado</span>
        </div>
      </div>

      <div style="padding:14px 0">
        <div style="background:var(--bg2);border-radius:8px;padding:12px;margin-bottom:12px">
          <div style="font-size:12px;color:var(--tx3);margin-bottom:4px">Novo registo:</div>
          <div style="font-size:14px;font-weight:700;color:var(--ac2)" id="mo-dup-novo"></div>
          <div id="mo-dup-novo-info" style="font-size:12px;color:var(--tx2);margin-top:5px"></div>
        </div>

        <div style="font-size:12px;font-weight:700;margin:12px 0 7px">
          Registos semelhantes encontrados:
        </div>
        <div id="mo-dup-candidatos" style="max-height:220px;overflow-y:auto"></div>

        <div id="mo-dup-motivo"
          style="font-size:12px;padding:10px;border-radius:8px;background:var(--bg2);margin-top:12px">
        </div>

        <div style="font-size:12px;color:var(--tx2);margin-top:10px">
          Confirme os documentos e a data de nascimento antes de decidir.
        </div>
      </div>

      <div class="mo-ft" style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-d" id="btn-dup-cancelar" style="flex:1">
          Cancelar matrícula
        </button>
        <button class="btn btn-yl" id="btn-dup-diferentes" style="flex:1">
          Pessoas diferentes
        </button>
        <button class="btn btn-p" id="btn-dup-mesma" style="flex:1">
          Mesma pessoa
        </button>
      </div>
    </div>`;

  document.getElementById('mo-dup-novo').textContent = nomeNovo;

  document.getElementById('mo-dup-novo-info').textContent =
    `BI: ${String(biNovo || '').trim() || 'Não indicado'} · ` +
    `Nascimento: ${String(dnascNovo || '').trim() || 'Não indicado'}`;

  const lista = document.getElementById('mo-dup-candidatos');

  candidatos.forEach(item => {
    const aluno = item.aluno;
    const card = document.createElement('div');

    card.style.cssText =
      'background:var(--bg2);border-radius:8px;padding:10px;margin-bottom:7px';

    const nome = document.createElement('div');
    nome.style.cssText = 'font-size:13px;font-weight:700;color:#f59e0b';
    nome.textContent = aluno.nome || 'Nome não indicado';

    const dados = document.createElement('div');
    dados.style.cssText = 'font-size:11px;color:var(--tx3);margin-top:4px';
    dados.textContent =
      `BI: ${String(aluno.bi || '').trim() || 'Não indicado'} · ` +
      `Nascimento: ${String(aluno.dnasc || '').trim() || 'Não indicado'}`;

    const contexto = document.createElement('div');
    contexto.style.cssText = 'font-size:11px;color:var(--tx3);margin-top:3px';
    contexto.textContent =
      `Turma: ${aluno.turma || '?'} · Classe: ${aluno.classe || '?'}ª · ` +
      `Ano lectivo: ${aluno.anoLectivo || '?'}`;

    const similaridade = document.createElement('div');
    similaridade.style.cssText = 'font-size:11px;margin-top:4px';
    similaridade.textContent = item.porBI
      ? 'Correspondência de BI normalizado'
      : `Similaridade do nome: ${Math.round(item.similaridade * 100)}%`;

    card.append(nome, dados, contexto, similaridade);
    lista.appendChild(card);
  });

  const motivo = document.getElementById('mo-dup-motivo');
  motivo.textContent = identidade.reason;
  motivo.style.color = identidade.canSame ? '#16a34a' : '#d97706';

  const btnCancelar = document.getElementById('btn-dup-cancelar');
  const btnDiferentes = document.getElementById('btn-dup-diferentes');
  const btnMesma = document.getElementById('btn-dup-mesma');

  const existeCorrespondenciaBI = candidatos.some(item => item.porBI);

  btnDiferentes.disabled = existeCorrespondenciaBI;
  btnDiferentes.title = existeCorrespondenciaBI
    ? 'Existe correspondência de BI. Não é permitido criar outra identidade.'
    : 'Confirmar que são pessoas diferentes';

  btnMesma.disabled = !identidade.canSame;
  btnMesma.title = identidade.canSame
    ? 'Confirmar que é a mesma pessoa'
    : identidade.reason;

  let concluido = false;

  const terminar = decisao => {
    if (concluido) return;

    if (decisao?.decision === 'different' && existeCorrespondenciaBI) return;

    if (
      decisao?.decision === 'same' &&
      (
        !identidade?.canSame ||
        !identidade?.masterId ||
        decisao.masterId !== identidade.masterId
      )
    ) return;

    concluido = true;
    mo.classList.remove('open');
    callback(decisao);
  };

  btnCancelar.addEventListener('click', () =>
    terminar({ decision: 'cancel' })
  );

  btnDiferentes.addEventListener('click', () =>
    terminar({ decision: 'different' })
  );

  btnMesma.addEventListener('click', () => {
    if (!identidade.canSame || !identidade.masterId) return;

    terminar({
      decision: 'same',
      masterId: identidade.masterId
    });
  });

  mo.classList.add('open');
}

async function matricular(){
  // A autenticação Supabase pode apresentar a interface antes de o arranque local
  // terminar. Garantir a ligação IndexedDB antes de consultar ou gravar alunos.
  try {
    await ensureDB();
  } catch (error) {
    console.error('[SGE] IndexedDB indisponível antes da matrícula:', error);
    toast('A base de dados local ainda não está pronta. Actualize a página e tente novamente.','error');
    return;
  }

  const nome=gv('m-nome'), sexo=gv('m-sexo'), dnasc=gv('m-dnasc'), classe=gv('m-cls');
  if(!nome||!sexo||!dnasc||!classe){ toast('Preencha os campos obrigatórios (*)','error'); return; }
  let proc=gv('m-proc');
  const todos = await getAllAlunosAno();

  if (proc) {
    const procNorm = String(parseInt(proc) || proc).trim();

    if (todos.find(a =>
      String(parseInt(a.processo) || a.processo).trim() === procNorm &&
      a.anoLectivo === S.ano
    )) {
      toast('Número de processo já existe.', 'error');
      return;
    }
  } else {
    proc = await gerarProc();
  }

  // Validar BI duplicado independentemente do processo
  const biVal = (document.getElementById('m-bi')?.value || '').trim();
  const biKey = biVal.toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (biKey) {
    const biDup = todos.find(a =>
      String(a.bi || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === biKey &&
      a.anoLectivo === S.ano
    );

    if (biDup) {
      toast(`BI ${biVal} já pertence a ${biDup.nome}. Verifique os dados.`, 'error');
      return;
    }
  }
  // ── Verificar nome duplicado antes de matricular ──────────────────────
  const _todosParaDup = await dbAll('alunos');
  const _biMatricula = (document.getElementById('m-bi')?.value || '').trim();

  const _decisaoIdentidade = await _verificarNomeDuplicado(
    nome,
    _todosParaDup,
    _biMatricula,
    dnasc
  );

  if (!_decisaoIdentidade || _decisaoIdentidade.decision === 'cancel') {
    return;
  }

  const masterId =
    _decisaoIdentidade.decision === 'same'
      ? _decisaoIdentidade.masterId
      : uid();

  if (!masterId) {
    toast('Não foi possível determinar a identidade do aluno. Matrícula cancelada.', 'error');
    return;
  }

  const a = {
    id:uid(), processo:proc, nome, sexo, dnasc, masterId,
    pai:gv('m-pai'), mae:gv('m-mae'), enc:gv('m-enc'), tel:gv('m-tel'), email:gv('m-email'),
    nat:gv('m-nat'), mun:gv('m-mun'), prov:gv('m-prov'), deficiencia:gv('m-deficiencia')||'Não tem',
    bi:gv('m-bi'), biLoc:gv('m-biloc'), biDat:gv('m-bidat'),
    classe, turma:'', periodo:gv('m-per')||'Manhã', lingua:gv('m-lng')||'Inglês',
    foto:gv('m-foto-data'), anoLectivo:S.ano, criadoEm:new Date().toISOString(),
    _updatedAt: Date.now()
  };
  fbWrite('alunos', a.id, a); // BD primeiro
  await dbPut('alunos', a);
  _invalidarCache('alunos'); // OPT-2
  scheduleAutoSync();
  logAction('matricula','alunos','Matriculado (sem turma): '+nome+' · '+cls(classe)+' · Proc.'+proc);
  toast('Aluno "'+nome+'" matriculado! Vai para "Alunos sem Turma".','success');
  limparMat(); loadDash();
  // Navegar para aba Alunos > sub-aba sem turma
  showTab('alunos');
  setTimeout(()=>{ const b=document.querySelector('[data-alsub="semturma"]'); if(b) b.click(); },200);
}

async function findMasterIdByNome(nome, bi, dnasc) {
  const todos = await dbAll('alunos');
  const nomeKey = _normalizarNomeComparacao(String(nome || ''));
  const biKey = String(bi || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const dataKey = String(dnasc || '').trim().slice(0, 10);
  const comMaster = (todos || []).filter(a => a && a.masterId);

  const idsUnicos = rows => [...new Set(rows.map(a => String(a.masterId)))];

  // O BI é o identificador mais forte: só ligar se apontar para um único masterId.
  if (biKey) {
    const porBI = comMaster.filter(a =>
      String(a.bi || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === biKey
    );
    const idsBI = idsUnicos(porBI);
    if (idsBI.length === 1) return idsBI[0];
    if (idsBI.length > 1) return null; // conflito: nunca escolher o primeiro registo
  }

  // Sem correspondência inequívoca de BI, exigir nome normalizado + data exacta.
  if (!nomeKey || !dataKey) return null;
  const porNomeData = comMaster.filter(a =>
    _normalizarNomeComparacao(String(a.nome || '')) === nomeKey &&
    String(a.dnasc || '').trim().slice(0, 10) === dataKey
  );
  const idsNomeData = idsUnicos(porNomeData);
  return idsNomeData.length === 1 ? idsNomeData[0] : null;
}

async function findMasterIdByProcesso(processo) {
  if (!processo) return null;
  const todos = await getAllAlunosAno(); // OPT-1
  const match = todos.find(a => a.processo === processo && a.masterId);
  return match ? match.masterId : null;
}

function loadFoto(inputId,areaId,dataId){
  const input=$(inputId); if(!input||!input.files[0]) return;
  const reader=new FileReader();
  reader.onload=e=>{
    const img=new Image();
    img.onload=()=>{
      const c=document.createElement('canvas'); c.width=300; c.height=300;
      c.getContext('2d').drawImage(img,0,0,300,300);
      const data=c.toDataURL('image/jpeg',.8);
      const area=$(areaId); if(area) area.innerHTML='<img src="'+data+'" style="width:100%;height:100%;object-fit:cover">';
      const di=$(dataId); if(di) di.value=data;
    };
    img.src=e.target.result;
  };
  reader.readAsDataURL(input.files[0]);
  input.value='';
}

function loadSig(input){
  if(!input||!input.files||!input.files[0]) return;
  const file=input.files[0];
  const tiposPermitidos=['image/png','image/jpeg','image/webp','image/gif','image/svg+xml'];
  if(!tiposPermitidos.includes(file.type)){
    toast('Formato não suportado. Utilize PNG, JPG, WEBP, GIF ou SVG.','error');
    input.value='';
    return;
  }
  if(file.size>5*1024*1024){
    toast('A insígnia excede o limite de 5 MB. Reduza o tamanho da imagem.','error');
    input.value='';
    return;
  }
  const r=new FileReader();
  r.onload=e=>{
    S.insignia=e.target.result;
    updateSig();
    toast('Pré-visualização carregada. Pressione «Guardar Definições» para publicar a insígnia para todos os utilizadores.','info',6000);
  };
  r.onerror=()=>toast('Não foi possível ler o ficheiro da insígnia.','error');
  r.readAsDataURL(file);
  input.value='';
}
async function verificarRepetente(processo, classeAtual) {
  if(!processo) return false;
  const todos = await getAllAlunosAno(); // OPT-1
  const anoAnterior = anoAnt(S.ano);
  const regAnterior = todos.find(a => a.processo === processo && a.anoLectivo === anoAnterior);
  if (!regAnterior) return false;
  // Se a classe anterior é diferente da actual → aluno foi aprovado (transitou) → é "Antigo"
  // Se a classe anterior é igual à actual → aluno ficou na mesma classe → é "Repetente"
  if (regAnterior.classe !== classeAtual) return 'antigo';
  return 'repetente';
}

// ========== ALUNOS SEM TURMA ==========
function _sgeAnalisarAnomaliasAlunos(alunos) {
  const lista = (alunos || []).filter(a => a && a.id);
  const porId = new Map();
  const porProcesso = new Map();
  const porLista = new Map();
  const identidadeTokens = new Map();
  const parentNorm = v => _normalizarNomeComparacao(String(v || ''));
  const processoKey = v => {
    // Ignora apenas espaços no início/fim; preserva todos os restantes
    // caracteres, sinais, zeros e diferenças entre maiúsculas/minúsculas.
    const raw = String(v == null ? '' : v).trim();
    return raw;
  };
  const listaKey = a => String(a.classe || '') + '|' + String(a.turma || '').trim().toUpperCase();
  const listaLabel = a => (a.classe ? cls(a.classe) : 'Classe não definida') + ' — ' + (String(a.turma || '').trim() ? 'Turma ' + String(a.turma).trim() : 'Sem turma');
  const tokensIdentidade = a => {
    const bi = String(a.bi || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const nome = parentNorm(a.nome);
    const nascimento = String(a.dnasc || '').trim();
    const pai = parentNorm(a.pai);
    const mae = parentNorm(a.mae);
    // Um único identificador por registo evita ligações transitivas entre
    // critérios diferentes. BI tem prioridade; sem BI exige nome, nascimento,
    // pai e mãe. Nome, sexo, processo ou masterId isolados nunca identificam.
    if (bi) return ['bi:' + bi];
    if (nome && nascimento && pai && mae) {
      return ['comp-pais:' + [nome, nascimento, pai, mae].join('|')];
    }
    return [];
  };

  // Número de ordem real da lista: ordenação alfabética dentro de classe/turma.
  lista.forEach(a => {
    const key = listaKey(a);
    if (!porLista.has(key)) porLista.set(key, []);
    porLista.get(key).push(a);
  });
  const ordemPorId = new Map();
  porLista.forEach(grupo => {
    grupo.sort((a,b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt'));
    grupo.forEach((a,i) => ordemPorId.set(String(a.id), i + 1));
  });

  lista.forEach(a => {
    const id = String(a.id);
    const proc = processoKey(a.processo);
    if (proc) {
      if (!porProcesso.has(proc)) porProcesso.set(proc, []);
      porProcesso.get(proc).push(a);
    }
    identidadeTokens.set(id, tokensIdentidade(a));
    porId.set(id, { aluno:a, ordem:ordemPorId.get(id) || 0, processo:false, semProcesso:!proc, multiLista:false, situacoes:{} });
  });

  const repetidos = [];
  porProcesso.forEach((grupo, proc) => {
    const unicos = [...new Map(grupo.map(a => [String(a.id), a])).values()];
    if (unicos.length < 2) return;
    unicos.forEach(a => {
      const outros = unicos.filter(x => String(x.id) !== String(a.id));
      const locais = outros.map(x => String(x.nome || 'Aluno') + ' (' + listaLabel(x) + ')');
      const situacao = 'Nº de processo ' + proc + ' também atribuído a: ' + locais.join('; ');
      const item = porId.get(String(a.id));
      item.processo = true;
      item.situacoes.processo = situacao;
      repetidos.push({ aluno:a, ordem:item.ordem, situacao });
    });
  });

  const semProcesso = [];
  lista.forEach(a => {
    const item = porId.get(String(a.id));
    if (!item.semProcesso) return;
    const situacao = 'Número de processo não preenchido.';
    item.situacoes.semProcesso = situacao;
    semProcesso.push({ aluno:a, ordem:item.ordem, situacao });
  });

  // Union-find: combina registos que partilham um identificador fiável.
  const parent = new Map(lista.map(a => [String(a.id), String(a.id)]));
  const find = id => {
    let p = parent.get(id);
    while (p !== parent.get(p)) p = parent.get(p);
    let cur = id;
    while (parent.get(cur) !== p) { const next = parent.get(cur); parent.set(cur, p); cur = next; }
    return p;
  };
  const union = (a,b) => { const ra=find(a), rb=find(b); if(ra!==rb) parent.set(rb,ra); };
  const primeiroToken = new Map();
  identidadeTokens.forEach((tokens,id) => tokens.forEach(token => {
    if (primeiroToken.has(token)) union(id, primeiroToken.get(token));
    else primeiroToken.set(token,id);
  }));
  const gruposIdentidade = new Map();
  lista.forEach(a => {
    const id = String(a.id), root = find(id);
    if (!gruposIdentidade.has(root)) gruposIdentidade.set(root, []);
    gruposIdentidade.get(root).push(a);
  });

  const multiLista = [];
  gruposIdentidade.forEach(grupo => {
    if (grupo.length < 2) return;
    const listas = [...new Set(grupo.map(listaKey))];
    if (listas.length < 2) return;
    const descricoes = [...new Set(grupo.map(listaLabel))].sort((a,b)=>a.localeCompare(b,'pt'));
    const temBI = grupo.every(a => String(a.bi || '').trim());
    const fundamento = temBI ? 'BI' : 'nome, nascimento, pai e mãe';
    grupo.forEach(a => {
      const item = porId.get(String(a.id));
      const situacao = 'Mesmo aluno identificado em ' + listas.length + ' listas: ' + descricoes.join('; ') + ' (correspondência por ' + fundamento + ').';
      item.multiLista = true;
      item.situacoes.multiLista = situacao;
      multiLista.push({ aluno:a, ordem:item.ordem, situacao });
    });
  });

  const ordem = (a,b) => String(a.aluno.nome || '').localeCompare(String(b.aluno.nome || ''), 'pt') ||
    String(a.aluno.classe || '').localeCompare(String(b.aluno.classe || '')) ||
    String(a.aluno.turma || '').localeCompare(String(b.aluno.turma || ''));
  repetidos.sort(ordem);
  semProcesso.sort(ordem);
  multiLista.sort(ordem);
  return { porId, repetidos, semProcesso, multiLista };
}

async function exportarRelatorioAnomaliasAlunos() {
  try {
    if (typeof XLSX === 'undefined' || !XLSX.utils) {
      (window.toast||function(){})('A biblioteca Excel não está disponível.','error');
      return;
    }
    const alunos = await getAllAlunosAno();
    const analise = _sgeAnalisarAnomaliasAlunos(alunos);
    const wb = XLSX.utils.book_new();

    // Uma linha por par de alunos com o mesmo número de processo.
    // Em grupos de 3 ou mais, são listadas todas as combinações únicas.
    const gruposProcesso = new Map();
    analise.repetidos.forEach(r => {
      const processo = String(r.aluno.processo == null ? '' : r.aluno.processo).trim();
      if (!processo) return;
      if (!gruposProcesso.has(processo)) gruposProcesso.set(processo, []);
      gruposProcesso.get(processo).push(r);
    });
    const linhasProcesso = [];
    gruposProcesso.forEach((grupo, processo) => {
      const unicos = [...new Map(grupo.map(r => [String(r.aluno.id), r])).values()];
      for (let i = 0; i < unicos.length; i++) {
        for (let j = i + 1; j < unicos.length; j++) {
          const primeiro = unicos[i];
          const segundo = unicos[j];
          linhasProcesso.push([
            primeiro.ordem, primeiro.aluno.nome || '',
            primeiro.aluno.classe ? cls(primeiro.aluno.classe) : '',
            primeiro.aluno.turma ? 'Turma ' + primeiro.aluno.turma : 'Sem turma',
            processo,
            segundo.ordem, segundo.aluno.nome || '',
            segundo.aluno.classe ? cls(segundo.aluno.classe) : '',
            segundo.aluno.turma ? 'Turma ' + segundo.aluno.turma : 'Sem turma',
            processo
          ]);
        }
      }
    });
    const cabecalhoProcesso = [
      'Nº de ordem do 1º aluno','Nome do 1º aluno','Classe','Turma','Nº de processo',
      'Nº de ordem do 2º aluno','Nome do 2º aluno','Classe','Turma','Nº de processo coincidente'
    ];
    const wsProcesso = XLSX.utils.aoa_to_sheet([cabecalhoProcesso, ...linhasProcesso]);
    wsProcesso['!cols'] = [
      {wch:17},{wch:32},{wch:15},{wch:13},{wch:18},
      {wch:17},{wch:32},{wch:15},{wch:13},{wch:24}
    ];
    XLSX.utils.book_append_sheet(wb, wsProcesso, 'Nº Processo Repetido');

    // As restantes folhas também deixam de incluir a coluna Situação.
    const cabecalho = ['Nº de ordem','Nome do aluno','Classe','Turma','Nº de processo'];
    const criarFolha = (registos, nome) => {
      const linhas = registos.map(r => [
        r.ordem,
        r.aluno.nome || '',
        r.aluno.classe ? cls(r.aluno.classe) : '',
        r.aluno.turma ? 'Turma ' + r.aluno.turma : 'Sem turma',
        r.aluno.processo || ''
      ]);
      const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...linhas]);
      ws['!cols'] = [{wch:13},{wch:34},{wch:18},{wch:16},{wch:22}];
      XLSX.utils.book_append_sheet(wb, ws, nome);
    };
    criarFolha(analise.semProcesso, 'Sem Nº Processo');
    criarFolha(analise.multiLista, 'Em Várias Listas');
    XLSX.writeFile(wb, 'relatorio_anomalias_alunos_' + String(S.ano || '').replace(/[\\/]/g,'_') + '.xlsx');
    const total = linhasProcesso.length + analise.semProcesso.length + analise.multiLista.length;
    (window.toast||function(){})('Relatório Excel exportado: ' + total + ' ocorrência(s) nas três categorias.','success');
  } catch (e) {
    console.error('[Relatório de anomalias dos alunos]', e);
    (window.toast||function(){})('Não foi possível exportar o relatório: ' + (e.message || e),'error');
  }
}


// Ordem persistente da lista por classe/turma/ano lectivo.
function _sgeRosterExplicitOrderValue(aluno){
  const ordem=Number(aluno&&aluno._ordemLista);
  return Number.isFinite(ordem)&&ordem>0?ordem:0;
}
function _sgeRosterProcessValue(aluno){
  const processo=String(aluno&&aluno.processo!=null?aluno.processo:'').trim();
  const valor=/^\d+$/.test(processo)?Number(processo):0;
  return Number.isFinite(valor)&&valor>0?valor:0;
}
function _sgeRosterSourceOrderValue(aluno){
  const candidatos=[aluno&&aluno.ordemOriginal,aluno&&aluno.numeroOrdem,aluno&&aluno.nOrdem,aluno&&aluno.ordem];
  for(const candidato of candidatos){
    const valor=Number(candidato);
    if(Number.isFinite(valor)&&valor>0)return valor;
  }
  return 0;
}
function _sgeRosterOrderMap(alunos){
  const grupos=new Map(),resultado=new Map();
  (alunos||[]).forEach((aluno,index)=>{
    if(!aluno||!aluno.id)return;
    const chave=JSON.stringify([String(aluno.classe||''),String(aluno.turma||''),String(aluno.anoLectivo||'')]);
    if(!grupos.has(chave))grupos.set(chave,[]);
    grupos.get(chave).push({aluno,index});
  });
  grupos.forEach(itens=>{
    const antigos=itens.filter(x=>!_sgeRosterExplicitOrderValue(x.aluno));
    const comOrdem=itens.filter(x=>_sgeRosterExplicitOrderValue(x.aluno)>0);
    // Para registos antigos, respeitar primeiro o nº de ordem original do Excel.
    // O nº de processo é apenas um último fallback quando não existe essa referência.
    antigos.sort((a,b)=>{
      const oa=_sgeRosterSourceOrderValue(a.aluno),ob=_sgeRosterSourceOrderValue(b.aluno);
      if(oa&&ob&&oa!==ob)return oa-ob;
      if(oa&&!ob)return -1;
      if(ob&&!oa)return 1;
      const pa=_sgeRosterProcessValue(a.aluno),pb=_sgeRosterProcessValue(b.aluno);
      if(pa&&pb&&pa!==pb)return pa-pb;
      if(pa&&!pb)return -1;
      if(pb&&!pa)return 1;
      return a.index-b.index;
    });
    antigos.forEach((item,index)=>resultado.set(String(item.aluno.id),index+1));
    const base=antigos.length;
    comOrdem.forEach(item=>resultado.set(String(item.aluno.id),base+_sgeRosterExplicitOrderValue(item.aluno)));
  });
  return resultado;
}
// API única de ordenação para todos os documentos e listas do sistema.
window.sgeOrdenarAlunosPorLista=function(alunos){
  const lista=Array.isArray(alunos)?alunos.slice():[];
  const ordem=_sgeRosterOrderMap(lista);
  const posicao=new Map(lista.map((aluno,index)=>[String(aluno&&aluno.id),index]));
  return lista.sort((a,b)=>(ordem.get(String(a&&a.id))||0)-(ordem.get(String(b&&b.id))||0)||
    (posicao.get(String(a&&a.id))||0)-(posicao.get(String(b&&b.id))||0));
};
function _sgeNextRosterOrder(alunos,classe,turma,ano){
  const grupo=(alunos||[]).filter(a=>
    String(a.classe||'')===String(classe||'')&&
    String(a.turma||'')===String(turma||'')&&
    String(a.anoLectivo||'')===String(ano||'')
  );
  const ordens=_sgeRosterOrderMap(grupo);
  let max=0;
  ordens.forEach(valor=>{max=Math.max(max,valor);});
  return max+1;
}
async function _sgeMoverAlunoNaLista(alunoId,direccao){
  if(!currentUser||currentUser.role!=='admin'){
    toast('Apenas o administrador pode reordenar os alunos.','error');
    return;
  }
  const todos=await getAllAlunosAno();
  const aluno=todos.find(a=>String(a.id)===String(alunoId));
  if(!aluno)return;
  const grupo=todos.filter(a=>
    String(a.classe||'')===String(aluno.classe||'')&&
    String(a.turma||'')===String(aluno.turma||'')&&
    String(a.anoLectivo||'')===String(aluno.anoLectivo||'')
  );
  const ordem=_sgeRosterOrderMap(grupo);
  grupo.sort((a,b)=>(ordem.get(String(a.id))||0)-(ordem.get(String(b.id))||0));
  const actual=grupo.findIndex(a=>String(a.id)===String(alunoId));
  const destino=actual+(direccao<0?-1:1);
  if(actual<0||destino<0||destino>=grupo.length)return;
  const [movido]=grupo.splice(actual,1);
  grupo.splice(destino,0,movido);
  // Só regrava o grupo afectado e apenas quando o administrador pede uma mudança.
  for(let i=0;i<grupo.length;i++){
    const registo=grupo[i];
    const novaOrdem=i+1;
    if(Number(registo._ordemLista)!==novaOrdem){
      registo._ordemLista=novaOrdem;
      registo._updatedAt=Date.now();
      fbWrite('alunos',registo.id,registo);
      await dbPut('alunos',registo);
    }
  }
  _invalidarCache('alunos');
  scheduleAutoSync();
  logAction('ordenacao','alunos','Ordem alterada manualmente: '+aluno.nome+' · '+cls(aluno.classe)+' Turma '+aluno.turma);
  await loadAlunos();
}

async function loadAlunos(){
  // OPT-1/2: índice + cache em memória
  let todos = await getAllAlunosAno();
  const _ordemListaPorAluno=_sgeRosterOrderMap(todos);
  const _anomaliasAlunos = _sgeAnalisarAnomaliasAlunos(todos);
  const _filtroAnomalia = gv('al-anomalia');
  // Conta alunos afectados sem duplicar quem apresenta mais de uma anomalia.
  const _alunosComTurmaAnomalia = todos.filter(a => a && a.turma && String(a.turma).trim() !== '');
  const _totalCasosAnomalia = _alunosComTurmaAnomalia.filter(a => {
    const item = _anomaliasAlunos.porId.get(String(a.id));
    if (!item) return false;
    if (_filtroAnomalia === 'processo') return item.processo;
    if (_filtroAnomalia === 'sem-processo') return item.semProcesso;
    if (_filtroAnomalia === 'multi-lista') return item.multiLista;
    return item.processo || item.semProcesso || item.multiLista;
  }).length;
  const _anomaliaCountEl = document.getElementById('al-anomalia-count');
  if (_anomaliaCountEl) _anomaliaCountEl.textContent = _totalCasosAnomalia + (_totalCasosAnomalia === 1 ? ' caso' : ' casos');
  // Actualizar badge sem-turma
  const semTurmaCount = todos.filter(a=>!a.turma||a.turma.trim()==='').length;
  const badge = document.getElementById('st-badge');
  if(badge){ badge.textContent=semTurmaCount; badge.style.display=semTurmaCount>0?'':'none'; }
  // Apenas alunos COM turma nesta sub-aba
  let alunos = todos.filter(a=>a.turma&&a.turma.trim()!=='');
  if (_filtroAnomalia) alunos = alunos.filter(a => {
    const item = _anomaliasAlunos.porId.get(String(a.id));
    return item && (_filtroAnomalia === 'processo' ? item.processo : _filtroAnomalia === 'sem-processo' ? item.semProcesso : _filtroAnomalia === 'multi-lista' ? item.multiLista : true);
  });
  const search=gv('al-search').toLowerCase();
  const classe=gv('al-cls'), turma=gv('al-trm'), periodo=gv('al-per');
  if(search) alunos = alunos.filter(a=>a.nome.toLowerCase().includes(search)||(a.processo||'').includes(search));
  if(classe) alunos = alunos.filter(a=>a.classe===classe);
  if(turma) alunos = alunos.filter(a=>a.turma===turma);
  if(periodo) alunos = alunos.filter(a=>a.periodo===periodo);
  if (_filtroAnomalia === 'processo') {
    const chaveProcesso = a => String(a && a.processo != null ? a.processo : '').trim();
    alunos.sort((a,b) => {
      const pa=chaveProcesso(a), pb=chaveProcesso(b);
      const cmp=pa < pb ? -1 : pa > pb ? 1 : 0;
      if (cmp) return cmp;
      return String(a.classe||'').localeCompare(String(b.classe||''),'pt') ||
        String(a.turma||'').localeCompare(String(b.turma||''),'pt') ||
        String(a.nome||'').localeCompare(String(b.nome||''),'pt');
    });
  } else {
    const posicaoOriginal=new Map(alunos.map((a,i)=>[String(a.id),i]));
    alunos.sort((a,b)=>String(a.classe||'').localeCompare(String(b.classe||''),'pt',{numeric:true}) || String(a.turma||'').localeCompare(String(b.turma||''),'pt',{numeric:true}) || (_ordemListaPorAluno.get(String(a.id))||0)-(_ordemListaPorAluno.get(String(b.id))||0) || posicaoOriginal.get(String(a.id))-posicaoOriginal.get(String(b.id)));
  }
  const notas = await getAllNotasAno(); // OPT-2: cache em memória
  // Performance: mapas para lookup O(1)
  const notasMap = _buildNotasMap(notas);
  const anoAnt_v = anoAnt(S.ano);
  const dti=$('dt-info');
  if(classe&&turma){
    const dt=(S.directores||[]).find(d=>d.classe===classe && d.turma===turma);
    if(dt && dt.nome){ const dn=$('dt-name'); if(dn) dn.textContent=dt.nome; if(dti) dti.style.display='flex'; }
    else if(dti) dti.style.display='none';
  } else if(dti) dti.style.display='none';

  const tbody=$('al-tbody');
  if(!alunos.length){ tbody.innerHTML='<tr><td colspan="10"><div class="empty"><div class="empty-ico">👥</div><h3>Nenhum aluno</h3><p>Adicione via "Nova Matrícula"</p></div></td></tr>'; sv_inner('al-count','0 alunos'); _renderNavAlunos(); return; }

  // OPT-1: cache de repetentes do ano anterior via índice (não dbAll total)
  let _todosParaRep = null;
  try {
    _todosParaRep = await dbByIdx('alunos', 'ano', anoAnt_v);
  } catch(e) {
    const _t = await dbAll('alunos');
    _todosParaRep = _t.filter(a => a.anoLectivo === anoAnt_v);
  }
  function _repStatus(proc, classeAtual) {
    if (!proc || !_todosParaRep) return false;
    const reg = _todosParaRep.find(a => a.processo === proc && a.anoLectivo === anoAnt_v);
    if (!reg) return false;
    return reg.classe !== classeAtual ? 'antigo' : 'repetente';
  }

  // Calcular situação usando mapa (performance)
  function _calcSitRapido(a) {
    return calcSit(a, notasMap, S.ano);
  }

  // OPT-3: guardar lista filtrada globalmente; renderizar apenas a página actual
  _alListaFiltrada = alunos;
  _alPage = 0;

  // Gerador de row reutilizado pelo paginador
  window._alGerarRow = function(a, i) {
    const sit = _calcSitRapido(a);
    const _vezRaw = String(a.vez || '').trim().toLowerCase();
    const _vezNum = _vezRaw.match(/[2-4]/);
    const _vezImp = (_vezNum && /^(?:[2-4])\s*(?:ª|a|º)?/.test(_vezRaw)) || /repetente|repetição/.test(_vezRaw) ? (_vezRaw || 'repetente') : '';
    const _primeiraVez = /^(?:1\s*(?:ª|a|º)?\s*(?:vez)?|primeira(?:\s+vez)?)$/.test(_vezRaw);
    // "1.ª Vez" nunca é repetência; só considerar explicitamente 2.ª/3.ª/4.ª
    // ou um registo da classe anterior que confirme a permanência na mesma classe.
    const rep = _vezImp ? 'repetente' : (_primeiraVez ? false : _repStatus(a.processo, a.classe));
    return '<tr class="'+(rep==='repetente'?'rep':'')+'" data-id="'+a.id+'">'
      +'<td>'+(i+1)+'</td>'
      +'<td><span style="color:var(--ac2);font-weight:700">'+(a.processo||'--')+'</span></td>'
      +'<td>'+a.nome+'</td>'
      +'<td>'+(a.sexo==='M'?'👨 M':'👩 F')+'</td>'
      +'<td title="'+(a.dnasc||'—')+'">'+idade(a.dnasc)+'</td>'
      +'<td>'+cls(a.classe)+'</td>'
      +'<td>Turma '+a.turma+'</td>'
      +'<td>'+(a.periodo||'--')+'</td>'
      +'<td>'+(rep==='repetente'?'<span class="badge b-er">🔄 Repetente'+(_vezImp?' ('+_vezImp+' vez)':'')+'</span>':rep==='antigo'?'<span class="badge b-mu">📋 Antigo</span>':'<span class="badge b-ok">🆕 Novo</span>')+'</td>'
      +'<td><button class="btn btn-s btn-xs btn-ver" data-id="'+a.id+'">👁️</button> '
        +((!currentUser||currentUser.role!=='teacher'||getPermTabsEdicao().includes('alunos'))?'<button class="btn btn-p btn-xs btn-edit" data-id="'+a.id+'">✏️</button> ':'')
        +(currentUser&&currentUser.role==='admin'?'<button class="btn btn-s btn-xs btn-order-up" data-id="'+a.id+'" title="Mover para cima">↑</button> <button class="btn btn-s btn-xs btn-order-down" data-id="'+a.id+'" title="Mover para baixo">↓</button> <button class="btn btn-d btn-xs btn-del" data-id="'+a.id+'" data-nome="'+escAttr(a.nome)+'">🗑️</button>':'')
      +'</td>'
      +'</tr>';
  };

  // Render da página corrente
  const _renderPaginaAlunosLocal = () => {
    if (!tbody) return;
    const start = _alPage * _AL_PAGE_SIZE;
    const slice = _alListaFiltrada.slice(start, start + _AL_PAGE_SIZE);
    if (!slice.length) {
      tbody.innerHTML='<tr><td colspan="10"><div class="empty"><div class="empty-ico">👥</div><h3>Nenhum aluno</h3><p>Adicione via "Nova Matrícula"</p></div></td></tr>';
      sv_inner('al-count','0 alunos');
      _renderNavAlunos();
      return;
    }
    let rows = '';
    for (let i=0; i<slice.length; i++) rows += window._alGerarRow(slice[i], start + i);
    tbody.innerHTML = rows;
    sv_inner('al-count',
      _alListaFiltrada.length <= _AL_PAGE_SIZE
        ? _alListaFiltrada.length+' aluno(s)'
        : 'Mostrando '+(start+1)+'–'+Math.min(start+_AL_PAGE_SIZE,_alListaFiltrada.length)+' de '+_alListaFiltrada.length+' alunos'
    );
    _renderNavAlunos();
    tbody.onclick = function(e) {
      const btnVer  = e.target.closest('.btn-ver');
      const btnEdit = e.target.closest('.btn-edit');
      const btnDel  = e.target.closest('.btn-del');
      const btnUp=e.target.closest('.btn-order-up');
      const btnDown=e.target.closest('.btn-order-down');
      if (btnVer)  verAluno(btnVer.dataset.id);
      else if (btnEdit) editarAluno(btnEdit.dataset.id);
      else if (btnUp&&currentUser&&currentUser.role==='admin') _sgeMoverAlunoNaLista(btnUp.dataset.id,-1).catch(err=>toast('Falha ao alterar a ordem: '+err.message,'error'));
      else if (btnDown&&currentUser&&currentUser.role==='admin') _sgeMoverAlunoNaLista(btnDown.dataset.id,1).catch(err=>toast('Falha ao alterar a ordem: '+err.message,'error'));
      else if (btnDel && currentUser && currentUser.role==='admin') apagarAluno(btnDel.dataset.id, btnDel.dataset.nome);
    };
  };

  _renderPaginaAlunosLocal();
} // fim loadAlunos

function escAttr(s){return(s||'').replace(/"/g,'&quot;');}

async function apagarAluno(id,nome){
  if (!currentUser || currentUser.role !== 'admin') {
    toast('Apenas o Administrador pode apagar alunos.', 'error');
    return;
  }
  if (!confirm('Apagar o aluno "'+nome+'" e todas as respectivas notas?')) return;
  try {
    const [alunoLocal, alunosRemotos] = await Promise.all([
      dbGet('alunos', id),
      _obterRegistosNuvem('alunos')
    ]);
    const alunoRemoto = (alunosRemotos || []).find(a => String(a.id) === String(id));
    const aluno = alunoLocal || alunoRemoto;
    if (!aluno) {
      toast('O aluno já não existe no sistema.', 'warning');
      return;
    }
    await _eliminarListasAlunos(
      [aluno],
      'Eliminação do aluno ' + (nome || aluno.nome || id),
      new Set((alunosRemotos || []).map(a => String(a.id)))
    );
  } catch (e) {
    console.error('[SGE] Erro ao apagar aluno:', e);
    toast('O aluno e as notas não foram apagados localmente porque o Supabase não confirmou a operação: ' + (e.message || e), 'error');
  }
}

async function verAluno(id){
  const a = await dbGet('alunos',id); if(!a) return;
  const notas = await getAllNotasAno(); // OPT-2: cache
  const dd = discs(a);
  const sit = await calcSit(a,notas,S.ano);
  let ntbl='';
  dd.forEach(d=>{
    const n=getN(notas,a.id,d,S.ano);
    const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
    const notaOficial=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,a.classe==='9'||a.classe==='EJA2');
    ntbl+='<tr><td>'+d+'</td>'
      +'<td class="tc">'+(n.mt1!==null?n.mt1:'--')+'</td>'
      +'<td class="tc">'+(n.mt2!==null?n.mt2:'--')+'</td>'
      +'<td class="tc">'+(n.mt3!==null?n.mt3:'--')+'</td>'
      +'<td class="tc '+(notaOficial!==null&&notaOficial<10?'neg-txt':'')+'">'+(notaOficial!==null?notaOficial:'--')+'</td></tr>';
  });
  $('mo-ver-body').innerHTML=
    '<div class="flex gap aic mb">'
    +(a.foto?'<img src="'+a.foto+'" style="width:70px;height:88px;object-fit:cover;border-radius:8px;border:2px solid var(--br2);flex-shrink:0">':'<div style="width:70px;height:88px;border-radius:8px;border:2px dashed var(--br2);display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0">👤</div>')
    +'<div style="flex:1"><div style="font-size:18px;font-weight:800">'+a.nome+'</div>'
    +'<div style="font-size:12px;color:var(--tx3)">Processo: <span style="color:var(--ac2)">'+a.processo+'</span></div>'
    +'<div style="font-size:12px;color:var(--tx3)">'+cls(a.classe)+' · Turma '+a.turma+' · '+(a.periodo||'--')+'</div>'
    +'<div style="margin-top:6px">'+sitBadge(sit)+'</div></div></div>'
    +'<div class="g2 mb" style="font-size:12px;gap:6px">'
    +'<div><span style="color:var(--tx3)">Pai:</span> '+(a.pai||'--')+'</div>'
    +'<div><span style="color:var(--tx3)">Mãe:</span> '+(a.mae||'--')+'</div>'
    +'<div><span style="color:var(--tx3)">Encarregado:</span> '+(a.enc||'--')+'</div>'
    +'<div><span style="color:var(--tx3)">Tel:</span> '+(a.tel||'--')+'</div>'
    +'<div><span style="color:var(--tx3)">BI:</span> '+(a.bi||'--')+'</div>'
    +'<div><span style="color:var(--tx3)">Município:</span> '+(a.mun||'--')+'</div>'
    +'</div>'
    +'<div class="tbl-wrap"><table><thead><tr><th>Disciplina</th><th>MT1</th><th>MT2</th><th>MT3</th><th>MFD</th></tr></thead><tbody>'+ntbl+'</tbody></table></div>'
    +(window.currentUser&&[window.currentUser.role,window.currentUser.profileRole].some(role=>['admin','chefe_secretaria','secretario_administrativo','secretario_pedagogico'].includes(String(role||'').toLowerCase())) ? '<div class="flex gap mt"><button type="button" class="btn btn-s btn-sm btn-consultar-historico" data-aluno-id="'+escAttr(a.id)+'">📚 Consultar Histórico Escolar</button></div><div id="academic-history-student-panel" style="display:none;margin-top:12px"></div>' : '');
  openMo('mo-ver');
}

const _SGE_DPA = window.SGE_ANGOLA_DPA || {};

function _sgeOptionText(value) {
  return String(value == null ? '' : value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function _sgeProvinceOptions(selected) {
  const names = Object.keys(_SGE_DPA);
  let html = '<option value="">-- Seleccionar província --</option>';
  if (selected && !names.includes(selected)) {
    html += '<option value="'+_sgeOptionText(selected)+'" selected disabled>Registo anterior — '+_sgeOptionText(selected)+'</option>';
  }
  html += names.map(p => '<option value="'+_sgeOptionText(p)+'" '+(p===selected?'selected':'')+'>'+_sgeOptionText(p)+'</option>').join('');
  return html;
}
function _sgeMunicipalityOptions(province, selected) {
  const names = Array.isArray(_SGE_DPA[province]) ? _SGE_DPA[province] : [];
  let html = '<option value="">-- Seleccionar município --</option>';
  if (selected && !names.includes(selected)) {
    html += '<option value="'+_sgeOptionText(selected)+'" selected disabled>Registo anterior — '+_sgeOptionText(selected)+'</option>';
  }
  html += names.map(m => '<option value="'+_sgeOptionText(m)+'" '+(m===selected?'selected':'')+'>'+_sgeOptionText(m)+'</option>').join('');
  return html;
}
function _sgeBiIssueOptions(selected) {
  let html = '<option value="">-- Seleccionar local de emissão --</option>';
  let found = false;
  Object.entries(_SGE_DPA).forEach(([province, municipalities]) => {
    const options = municipalities.map(m => {
      const isSelected = !found && m === selected;
      if (isSelected) found = true;
      return '<option value="'+_sgeOptionText(m)+'" '+(isSelected?'selected':'')+'>'+_sgeOptionText(m)+'</option>';
    }).join('');
    html += '<optgroup label="'+_sgeOptionText(province)+'">'+options+'</optgroup>';
  });
  if (selected && !found) {
    html = html.replace('<option value="">-- Seleccionar local de emissão --</option>',
      '<option value="'+_sgeOptionText(selected)+'" selected disabled>Registo anterior — '+_sgeOptionText(selected)+'</option>');
  }
  return html;
}
function _sgeBindEditPersonalFields() {
  const prov = $('ed-prov'), mun = $('ed-mun'), nat = $('ed-nat');
  const pai = $('ed-pai'), mae = $('ed-mae'), enc = $('ed-enc');
  if (prov && mun) {
    prov.addEventListener('change', () => {
      mun.innerHTML = _sgeMunicipalityOptions(prov.value, '');
      if (nat) nat.value = '';
    });
    mun.addEventListener('change', () => {
      if (nat) nat.value = mun.value;
    });
    if (nat) nat.value = mun.value || nat.value || '';
  }
  const syncEncarregado = () => {
    if (enc) enc.value = (pai && pai.value.trim()) || (mae && mae.value.trim()) || '';
  };
  if (pai) pai.addEventListener('input', syncEncarregado);
  if (mae) mae.addEventListener('input', syncEncarregado);
  syncEncarregado();
}

async function editarAluno(id){
  const a = await dbGet('alunos',id); if(!a) return;
  editId=id;
  const tOpts = TURMAS.map(t=>'<option value="'+t+'" '+(a.turma===t?'selected':'')+'>'+t+'</option>').join('');
  const cOpts = CLASSES_LIST.map(c=>'<option value="'+c+'" '+(a.classe===c?'selected':'')+'>'+cls(c)+'</option>').join('');
  const defVals=['Não tem','Auditiva','Visual','Motora','Transtorno de Espetro Autista','Altas Habilidades','Intelectuais'];
  const defOpts=defVals.map(v=>'<option value="'+v+'" '+((a.deficiencia||'Não tem')===v?'selected':'')+'>'+v+'</option>').join('');
  $('mo-edit-body').innerHTML=
    '<div class="g2">'
    +'<div class="fg"><label class="fl">Nome *</label><input type="text" class="fc" id="ed-nome" value="'+escAttr(a.nome)+'"></div>'
    +'<div class="fg"><label class="fl">Processo</label><input type="text" class="fc" id="ed-proc" value="'+(a.processo||'')+'"></div>'
    +'<div class="fg"><label class="fl">Sexo</label><select class="fc" id="ed-sexo"><option value="M" '+(a.sexo==='M'?'selected':'')+'>Masculino</option><option value="F" '+(a.sexo==='F'?'selected':'')+'>Feminino</option></select></div>'
    +'<div class="fg"><label class="fl">Nascimento</label><input type="date" class="fc" id="ed-dnasc" value="'+(a.dnasc||'')+'"></div>'
    +'<div class="fg"><label class="fl">Pai</label><input type="text" class="fc" id="ed-pai" value="'+escAttr(a.pai||'')+'"></div>'
    +'<div class="fg"><label class="fl">Mãe</label><input type="text" class="fc" id="ed-mae" value="'+escAttr(a.mae||'')+'"></div>'
    +'<div class="fg"><label class="fl">Encarregado (automático)</label><input type="text" class="fc" id="ed-enc" value="'+escAttr(a.pai||a.mae||'')+'" readonly></div>'
    +'<div class="fg"><label class="fl">Tel.</label><input type="text" class="fc" id="ed-tel" value="'+(a.tel||'')+'"></div>'
    +'<div class="fg"><label class="fl">Email</label><input type="email" class="fc" id="ed-email" value="'+(a.email||'')+'"></div>'
    +'<div class="fg"><label class="fl">Província</label><select class="fc" id="ed-prov">'+_sgeProvinceOptions(a.prov||'')+'</select></div>'
    +'<div class="fg"><label class="fl">Município</label><select class="fc" id="ed-mun">'+_sgeMunicipalityOptions(a.prov||'',a.mun||a.nat||'')+'</select></div>'
    +'<div class="fg"><label class="fl">Naturalidade (automática)</label><input type="text" class="fc" id="ed-nat" value="'+escAttr(a.mun||a.nat||'')+'" readonly></div>'
    +'<div class="fg"><label class="fl">Necessidades Educativas Especiais / Deficiência</label><select class="fc" id="ed-deficiencia">'+defOpts+'</select></div>'
    +'<div class="fg"><label class="fl">BI</label><input type="text" class="fc" id="ed-bi" value="'+(a.bi||'')+'"></div>'
    +'<div class="fg"><label class="fl">Local Emissão BI (município)</label><select class="fc" id="ed-biloc">'+_sgeBiIssueOptions(a.biLoc||'')+'</select></div>'
    +'<div class="fg"><label class="fl">Data Emissão BI</label><input type="date" class="fc" id="ed-bidat" value="'+(a.biDat||'')+'"></div>'
    +'<div class="fg"><label class="fl">Classe</label><select class="fc" id="ed-cls">'+cOpts+'</select></div>'
    +'<div class="fg"><label class="fl">Turma</label><select class="fc" id="ed-trm">'+tOpts+'</select></div>'
    +'<div class="fg"><label class="fl">Período</label><select class="fc" id="ed-per"><option value="Manhã" '+(a.periodo==='Manhã'?'selected':'')+'>Manhã</option><option value="Tarde" '+(a.periodo==='Tarde'?'selected':'')+'>Tarde</option><option value="Noite" '+(a.periodo==='Noite'?'selected':'')+'>Noite</option></select></div>'
    +'<div class="fg"><label class="fl">Língua</label><select class="fc" id="ed-lng"><option value="Inglês" '+(a.lingua==='Inglês'?'selected':'')+'>Inglesa</option><option value="Francês" '+(a.lingua==='Francês'?'selected':'')+'>Francesa</option></select></div>'
    +'</div>'
    +'<div class="fg mt"><label class="fl">Fotografia</label>'
    +'<div class="flex gap aic"><div class="photo-area" id="ed-foto-area">'
    +(a.foto?'<img src="'+a.foto+'" style="width:100%;height:100%;object-fit:cover">':'<span style="font-size:24px">📷</span>')
    +'</div><input type="file" id="ed-foto-input" accept="image/*"><input type="hidden" id="ed-foto-data" value="'+(a.foto||'')+'">'
    +'<button class="btn btn-s btn-sm" id="ed-foto-btn">📁 Foto</button></div></div>';
  _sgeBindEditPersonalFields();
  const fBtn=$('ed-foto-btn'); if(fBtn) fBtn.addEventListener('click',()=>$('ed-foto-input').click());
  const fInp=$('ed-foto-input'); if(fInp) fInp.addEventListener('change',()=>loadFoto('ed-foto-input','ed-foto-area','ed-foto-data'));
  openMo('mo-edit');
}

async function salvarEdit(){
  if(!editId) return;
  const a = await dbGet('alunos',editId); if(!a) return;
  a.nome=gv('ed-nome'); a.processo=gv('ed-proc'); a.sexo=gv('ed-sexo'); a.dnasc=gv('ed-dnasc');
  a.pai=gv('ed-pai').trim(); a.mae=gv('ed-mae').trim();
  a.enc=a.pai || a.mae || ''; // Pai tem prioridade; sem pai, usar a mãe.
  a.tel=gv('ed-tel'); a.email=gv('ed-email');
  a.prov=gv('ed-prov'); a.mun=gv('ed-mun'); a.nat=a.mun || ''; // Naturalidade acompanha sempre o município seleccionado. a.deficiencia=gv('ed-deficiencia')||'Não tem'; a.bi=gv('ed-bi'); a.biLoc=gv('ed-biloc'); a.biDat=gv('ed-bidat');
  const classeAnterior=a.classe,turmaAnterior=a.turma;
  const novaClasse=gv('ed-cls'),novaTurma=gv('ed-trm');
  if(novaClasse!==classeAnterior||novaTurma!==turmaAnterior){
    const todosOrdem=await getAllAlunosAno();
    a._ordemLista=_sgeNextRosterOrder(todosOrdem,novaClasse,novaTurma,a.anoLectivo||S.ano);
  }
  a.classe=novaClasse; a.turma=novaTurma; a.periodo=gv('ed-per'); a.lingua=gv('ed-lng');
  const nf=gv('ed-foto-data'); if(nf) a.foto=nf;
  a._updatedAt = Date.now();
  fbWrite('alunos', a.id, a); // BD primeiro
  await dbPut('alunos',a);
  _invalidarCache('alunos'); // OPT-2: invalidar cache após escrita
  scheduleAutoSync();
  logAction('edicao','alunos','Editado: '+a.nome+' · '+cls(a.classe)+' T'+a.turma);
  closeMo('mo-edit'); toast('Dados pessoais do aluno actualizados em todo o sistema!','success');
  loadAlunos(); loadDados();
  // Termos e certificados consultam o mesmo registo do aluno; recarregar prévias abertas/listas.
  if (typeof loadTermos === 'function') loadTermos();
  if (typeof loadCertificados === 'function') loadCertificados();
}
window.salvarEdit = salvarEdit;

// ========== DADOS ==========
async function loadDados(){
  if (_sgeIsTeacherUser(currentUser) && !_sgeTeacherCanAccessDirectorTab('dados')) {
    const denied=$('da-list'); if(denied)denied.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Acesso negado</h3></div>';
    return;
  }
  let alunos = await getAllAlunosAno(); // OPT-1/2
  if (_sgeIsTeacherUser(currentUser)) alunos = _sgeFilterStudentsForDirector(alunos);
  const s=gv('da-search').toLowerCase(), c=gv('da-cls'), t=gv('da-trm');
  if(s) alunos = alunos.filter(a=>a.nome.toLowerCase().includes(s)||(a.processo||'').includes(s));
  if(c) alunos = alunos.filter(a=>a.classe===c);
  if(t) alunos = alunos.filter(a=>a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  const notas = await getAllNotasAno(); // OPT-2
  const cont=$('da-list');
  if(!alunos.length){ cont.innerHTML='<div class="empty"><div class="empty-ico">📋</div><h3>Nenhum aluno</h3></div>'; return; }
  const _notasMapDA = _buildNotasMap(notas);
  function _calcSitDA(a){
    return calcSit(a, _notasMapDA, S.ano);
  }
  let h='';
  for(const a of alunos){
    const sit = _calcSitDA(a);
    const rep = sit==='Não Transita'||sit==='Não Apto/a';
    h+='<div class="card" style="border-left:3px solid '+(rep?'#ef4444':'#22c55e')+'">'
      +'<div class="flex gap aic">'
      +(a.foto?'<img src="'+a.foto+'" style="width:50px;height:62px;object-fit:cover;border-radius:6px;flex-shrink:0">':'<div style="width:50px;height:62px;border-radius:6px;border:2px dashed var(--br2);display:flex;align-items:center;justify-content:center;font-size:24px;flex-shrink:0">👤</div>')
      +'<div style="flex:1"><div style="font-size:15px;font-weight:700">'+a.nome+'</div>'
      +'<div style="font-size:12px;color:var(--tx3)">Proc: '+a.processo+' · '+cls(a.classe)+' Turma '+a.turma+' · '+(a.periodo||'')+'</div>'
      +'<div style="margin-top:5px">'+sitBadge(sit)+'</div></div>'
      +'<div class="flex gap" style="gap:6px">'
      +'<button class="btn btn-s btn-sm btn-ver-d" data-id="'+a.id+'">👁️ Ver</button>'
      +(currentUser && (currentUser.role==='admin'||getPermTabsEdicao().includes('dados'))?'<button class="btn btn-p btn-sm btn-edit-d" data-id="'+a.id+'">✏️ Editar</button>':'')
      +'</div></div></div>';
  }
  cont.innerHTML=h;
  cont.querySelectorAll('.btn-ver-d').forEach(b=>b.addEventListener('click',()=>verAluno(b.dataset.id)));
  if (currentUser && currentUser.role==='admin') {
    cont.querySelectorAll('.btn-edit-d').forEach(b=>b.addEventListener('click',()=>editarAluno(b.dataset.id)));
  }
}

// ========== MINI-PAUTAS ==========

// ── Flash visual ao guardar nota com sucesso ───────────────────────────────
function _flashCell(inputEl) {
  if (!inputEl) return;
  const orig = inputEl.style.background || '';
  inputEl.style.transition = 'background .5s';
  inputEl.style.background = 'rgba(34,197,94,.28)';
  setTimeout(() => { inputEl.style.background = orig; }, 900);
}

// ── Bloqueio de nota após prazo ────────────────────────────────────────────
function _checkPrazoNota(inputEl) {
  if (!inputEl) return false;
  const pz = (typeof _getPrazoInfo==='function') ? _getPrazoInfo() : null;
  if (pz && pz.expirado && currentUser && currentUser.role !== 'admin') {
    if (typeof toast === 'function') toast('O prazo de lançamento de notas terminou. Contacte o administrador.', 'error');
    inputEl.value = inputEl.dataset.anterior || '';
    return true; // bloqueado
  }
  return false;
}

// ── Modal de erro para validação de notas (MAC/NPT) ───────────────────
function _mostrarErroNota(inputEl, titulo, mensagemHtml) {
  // Marcar campo como inválido visualmente
  if (inputEl) {
    inputEl.style.borderColor = '#ef4444';
    inputEl.style.background  = 'rgba(239,68,68,.08)';
    setTimeout(() => {
      inputEl.style.borderColor = '';
      inputEl.style.background  = '';
    }, 4000);
  }

  // Criar ou reutilizar o modal de erro de nota
  let mo = document.getElementById('mo-nota-erro');
  if (!mo) {
    mo = document.createElement('div');
    mo.id = 'mo-nota-erro';
    mo.className = 'mo';
    mo.innerHTML = `
      <div class="mo-box sm" style="max-width:400px;border:2px solid #ef4444">
        <div class="mo-hd" style="background:rgba(239,68,68,.12)">
          <div class="mo-title" id="mo-nota-erro-titulo" style="color:#ef4444;display:flex;align-items:center;gap:8px">
            <span style="font-size:20px">⚠️</span> <span id="mo-nota-erro-titulo-txt"></span>
          </div>
          <button class="mo-close" onclick="document.getElementById('mo-nota-erro').classList.remove('open')">✕</button>
        </div>
        <div id="mo-nota-erro-corpo" style="padding:16px 4px 8px;font-size:13px;line-height:1.7;color:var(--tx)"></div>
        <div style="text-align:center;padding:8px 0 4px">
          <button class="btn btn-d" onclick="document.getElementById('mo-nota-erro').classList.remove('open')" style="background:linear-gradient(135deg,#ef4444,#b91c1c);color:#fff;border:none;min-width:120px">
            ✅ Entendido
          </button>
        </div>
      </div>`;
    document.body.appendChild(mo);
  }

  const tituloEl = document.getElementById('mo-nota-erro-titulo-txt');
  const corpoEl  = document.getElementById('mo-nota-erro-corpo');
  if (tituloEl) tituloEl.textContent = titulo || 'Erro de Validação';
  if (corpoEl)  corpoEl.innerHTML    = mensagemHtml || '';
  mo.classList.add('open');

  // Auto-fechar após 8 segundos se não interagido
  clearTimeout(mo._autoClose);
  mo._autoClose = setTimeout(() => {
    if (mo.classList.contains('open')) mo.classList.remove('open');
  }, 8000);
}


function _sgeNormalizeClass(value){
 const n=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 if(n.includes('eja')&&n.startsWith('1'))return 'EJA1';
 if(n.includes('eja')&&n.startsWith('2'))return 'EJA2';
 const m=n.match(/[789]/);return m?m[0]:'';
}
function _sgeCanonicalDisc(value){
 const n=String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'');
 if(n.includes('port'))return 'Língua Portuguesa';
 if(n.includes('ingl'))return 'Língua Inglesa';
 if(n.includes('franc'))return 'Língua Francesa';
 if(n.includes('mat'))return 'Matemática';
 if(n.includes('biolog'))return 'Biologia';
 if(n.includes('quim'))return 'Química';
 if(n.startsWith('edf')||n==='educacaofisica'||n.includes('fismot'))return 'Ed. Física';
 if(n.includes('fis'))return 'Física';
 if(n.includes('geo'))return 'Geografia';
 if(n.includes('hist'))return 'História';
 if(n.includes('laboral'))return 'Ed. Laboral';
 if(n.includes('evp')||n.includes('visual'))return 'E.V.P';
 if(n.includes('emc')||n.includes('moral')||n.includes('cidadania'))return 'E.M.C';
 return String(value||'').trim();
}
function _sgeAssignmentsForTeacher(t){
 const out=[],grid=Array.isArray(t&&t.hor)?t.hor:[];
 let hasScheduleCell=false;
 const add=(classeRaw,turmaRaw,discRaw)=>{
  const classe=_sgeNormalizeClass(classeRaw),turma=String(turmaRaw||'').trim().toUpperCase(),disciplina=_sgeCanonicalDisc(discRaw);
  if(!classe||!turma||!/^[A-R]$/.test(turma)||!disciplina)return;
  if(!out.some(x=>x.classe===classe&&x.turma===turma&&_sgeCanonicalDisc(x.disciplina)===disciplina))out.push({classe,turma,disciplina});
 };
 grid.forEach(row=>{
  if(!Array.isArray(row))return;
  row.forEach(cell=>{
   if(typeof cell!=='string'||!cell.trim())return;
   const parts=cell.split(/\r?\n/).map(x=>String(x||'').trim()).filter(Boolean);
   // Formato dos horários oficiais: "7ª - C" na primeira linha e disciplina na seguinte.
   let m=String(parts[0]||'').match(/^(.+?)\s*-\s*([A-R])(?:\s|$)/i);
   if(!m){
    // Compatibilidade com horários importados cujo texto esteja invertido ou com "Classe".
    m=String(parts.join(' ')||'').match(/(1º?\s*Ano\s*EJA|2º?\s*Ano\s*EJA|[789]ª?\s*(?:Classe)?)\s*-\s*([A-R])\b/i);
   }
   if(!m)return;
   hasScheduleCell=true;
   const classeRaw=m[1],turma=m[2];
   let disciplinaRaw=parts.slice(1).join(' ').trim();
   if(!disciplinaRaw){
    const all=Array.isArray(t&&t.ds)?t.ds.filter(Boolean):String(t&&t.disc||'').split(/[;,]/).map(x=>x.trim()).filter(Boolean);
    // Sem disciplina explícita, só é seguro inferir quando o professor tem uma única disciplina.
    if(all.length===1)disciplinaRaw=all[0];
   }
   add(classeRaw,turma,disciplinaRaw);
  });
 });
 // O mapa de planificação docente complementa o horário quando este não contém
 // a disciplina no texto da célula; só se aplica às classes/turmas declaradas no mapa.
 if(!out.length&&!hasScheduleCell){
  const man=t&&t.man||{},classe=_sgeNormalizeClass(man.classe);
  String(man.turma||'').split(/[,;\s]+/).map(x=>x.trim().toUpperCase()).filter(x=>/^[A-R]$/.test(x)).forEach(turma=>{
   (Array.isArray(t.ds)?t.ds:[]).forEach(raw=>add(classe,turma,raw));
  });
 }
 return out;
}
async function _sgeLoadTeacherRoster(force, localOnly){
 if(localOnly){
  if(_sgeTeacherRosterCache&&Date.now()-_sgeTeacherRosterCacheAt<30000)return _sgeTeacherRosterCache;
  try{
   const local=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2'))||'null');
   if(local&&Array.isArray(local.profs)&&local.dtm&&typeof local.dtm==='object'&&!Array.isArray(local.dtm)){
    _sgeTeacherRosterCache=local;_sgeTeacherRosterCacheAt=Date.now();return local;
   }
  }catch(_){}
  return null;
 }
 const client=window._SB&&window._SB._client;
 if(!client)return null;
 if(!force&&_sgeTeacherRosterCache&&Date.now()-_sgeTeacherRosterCacheAt<15000)return _sgeTeacherRosterCache;
 const result=await client.functions.invoke('manage-users',{body:{action:'get_teacher_roster'}});
 if(result.error)throw new Error(result.error.message||'Não foi possível consultar a lista central de professores.');
 if(result.data&&result.data.error)throw new Error(result.data.error);
 _sgeTeacherRosterCache=result.data&&result.data.roster&&Array.isArray(result.data.roster.profs)?result.data.roster:null;
 _sgeTeacherRosterCacheAt=Date.now();
 return _sgeTeacherRosterCache;
}
async function _sgeGetOwnMiniPautaAssignments(force){
 const user=currentUser;
 if(!user||user.role!=='teacher')return [];
 const cacheKey=window._sgeProjectStorageKey('sge_teacher_assignments')+'_'+String(user.id||'');
 const client=window._SB&&window._SB._client;
 const online=navigator.onLine!==false&&isOnline!==false&&!window.__SGE_OFFLINE_MODE;
 let assignments=[];

 // Online: a fonte de verdade é sempre a linha do próprio professor no Supabase.
 // Uma resposta válida sem linha/atribuições significa acesso a zero mini-pautas;
 // nunca reutilizar uma lista antiga que possa conceder acesso indevido.
 if(online&&client){
  const {data,error}=await client.from('teacher_permissions').select('data').eq('user_id',user.id).maybeSingle();
  if(error)throw new Error('Não foi possível confirmar as turmas atribuídas no Supabase: '+error.message);
  const payload=data&&data.data?data.data:{};
  assignments=Array.isArray(payload.assignments)?payload.assignments:[];
  user.teacherAssignments=assignments;
  user.classes=Array.isArray(payload.classes)?payload.classes:[];
  user.turmas=Array.isArray(payload.turmas)?payload.turmas:[];
  if(Array.isArray(payload.disciplinas))user.disciplinas=payload.disciplinas;
  try{localStorage.setItem(cacheKey,JSON.stringify(assignments));}catch(e){}
 }else{
  // Offline: usar apenas a última lista confirmada/cacheada para esta conta.
  let cacheConfirmado=false;
  try{
   const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');
   if(Array.isArray(cached)){assignments=cached;cacheConfirmado=true;}
  }catch(e){}
  // Uma lista vazia também é um resultado válido: não a substituir por dados antigos.
  if(!cacheConfirmado&&Array.isArray(user.teacherAssignments))assignments=user.teacherAssignments;
  if(!cacheConfirmado&&!assignments.length&&Array.isArray(user.hor))assignments=_sgeAssignmentsForTeacher(user);
  if(!client&&online)throw new Error('Cliente Supabase indisponível; não é possível validar as suas atribuições.');
 }

 return assignments.filter(x=>x&&_sgeNormalizeClass(x.classe)&&String(x.turma||'').trim()&&_sgeCanonicalDisc(x.disciplina));
}
async function _sgePopulateMiniPautaTeacherFilters(){
 if(!currentUser||currentUser.role!=='teacher')return;
 const clsEl=document.getElementById('mp-cls'),trmEl=document.getElementById('mp-trm'),discEl=document.getElementById('mp-dis');
 if(!clsEl||!trmEl||!discEl)return;
 try{
  const assignments=await _sgeGetOwnMiniPautaAssignments();
  const classes=[...new Set(assignments.map(x=>_sgeNormalizeClass(x.classe)))];
  const classOrder=CLASSES_LIST.filter(x=>classes.includes(_sgeNormalizeClass(x)));
  let oldClass=clsEl.value,oldTurma=trmEl.value,oldDisc=discEl.value;
  clsEl.innerHTML='<option value="">-- Classe atribuída --</option>'+classOrder.map(x=>'<option value="'+x+'">'+(CLASSES_MAP[x]||cls(x))+'</option>').join('');
  clsEl.value=classOrder.includes(oldClass)?oldClass:(classOrder[0]||'');
  const refreshTurmas=()=>{
   const selectedClass=_sgeNormalizeClass(clsEl.value);
   const ts=[...new Set(assignments.filter(x=>_sgeNormalizeClass(x.classe)===selectedClass).map(x=>String(x.turma).trim().toUpperCase()))].sort();
   trmEl.innerHTML='<option value="">-- Turma atribuída --</option>'+ts.map(x=>'<option value="'+x+'">Turma '+x+'</option>').join('');
   trmEl.value=ts.includes(String(oldTurma).toUpperCase())?String(oldTurma).toUpperCase():(ts[0]||'');
   refreshDiscs();
  };
  const refreshDiscs=()=>{
   const selectedClass=_sgeNormalizeClass(clsEl.value),selectedTurma=String(trmEl.value||'').trim().toUpperCase();
   const ds=[...new Set(assignments.filter(x=>_sgeNormalizeClass(x.classe)===selectedClass&&String(x.turma).trim().toUpperCase()===selectedTurma).map(x=>_sgeCanonicalDisc(x.disciplina)))];
   discEl.innerHTML='<option value="">-- Disciplina atribuída --</option>'+ds.map(x=>'<option value="'+x+'">'+x+'</option>').join('');
   discEl.value=ds.includes(_sgeCanonicalDisc(oldDisc))?ds.find(x=>_sgeCanonicalDisc(x)===_sgeCanonicalDisc(oldDisc)):(ds[0]||'');
  };
  if(!clsEl.dataset.sgeAssignmentFilter){
   clsEl.addEventListener('change',()=>{oldTurma='';oldDisc='';refreshTurmas();loadMP();});
   trmEl.addEventListener('change',()=>{oldDisc='';refreshDiscs();loadMP();});
   discEl.addEventListener('change',()=>loadMP());
   clsEl.dataset.sgeAssignmentFilter='1';
  }
  refreshTurmas();
  if(!assignments.length){
   clsEl.innerHTML='<option value="">Sem atribuições no horário</option>';
   trmEl.innerHTML='<option value="">—</option>';
   discEl.innerHTML='<option value="">—</option>';
   const box=document.getElementById('mp-container');
   if(box)box.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Sem turmas atribuídas</h3><p>Não existem atribuições de classe, turma e disciplina associadas ao seu horário.</p></div>';
  }
 }catch(error){
  console.error('[SGE] Não foi possível carregar as atribuições da Mini-Pauta:',error);
  const box=document.getElementById('mp-container');
  if(box)box.innerHTML='<div class="empty"><div class="empty-ico">⚠️</div><h3>Não foi possível validar as suas turmas</h3><p>'+escHTML(error.message||String(error))+'</p></div>';
 }
}
async function _sgeGetMiniPautaTeachers(classe,turma,disciplina){
 const isTeacher=!!(currentUser&&currentUser.role==='teacher');
 if(isTeacher){
  const assignments=await _sgeGetOwnMiniPautaAssignments();
  return assignments.filter(x=>_sgeNormalizeClass(x.classe)===_sgeNormalizeClass(classe)&&String(x.turma).trim().toUpperCase()===String(turma).trim().toUpperCase()&&_sgeCanonicalDisc(x.disciplina)===_sgeCanonicalDisc(disciplina)).map(x=>({nome:currentUser.nome||'Professor',classe:x.classe,turma:x.turma,disciplina:x.disciplina}));
 }
 const roster=await _sgeLoadTeacherRoster(false);
 if(!roster)return [];
 const matches=x=>_sgeNormalizeClass(x.classe)===_sgeNormalizeClass(classe)&&String(x.turma).trim().toUpperCase()===String(turma).trim().toUpperCase()&&_sgeCanonicalDisc(x.disciplina)===_sgeCanonicalDisc(disciplina);
 const found=[];
 _sgeActiveTeacherRoster(roster).forEach(p=>{
  _sgeAssignmentsForTeacher(p).filter(matches).forEach(x=>found.push({nome:p.nome||'Sem professor',classe:x.classe,turma:x.turma,disciplina:x.disciplina}));
 });
 const assigned=new Set(found.map(x=>[_sgeNormalizeClass(x.classe),String(x.turma).trim().toUpperCase(),_sgeCanonicalDisc(x.disciplina)].join('|')));
 const orphanKeys=new Set();
 (Array.isArray(roster.hs)?roster.hs:[]).forEach(schedule=>{
  _sgeAssignmentsForTeacher(schedule).filter(matches).forEach(x=>{
   const key=[_sgeNormalizeClass(x.classe),String(x.turma).trim().toUpperCase(),_sgeCanonicalDisc(x.disciplina)].join('|');
   if(!assigned.has(key)&&!orphanKeys.has(key)){
    orphanKeys.add(key);
    found.push({nome:'Sem professor',classe:x.classe,turma:x.turma,disciplina:x.disciplina});
   }
  });
 });
 return found;
}
window._sgeGetMiniPautaTeachers = _sgeGetMiniPautaTeachers;
async function _sgeLoadTeacherDashboardStats(force){
 if (!force && !_sgeTeacherDashboardStatsDirty) return;
 // O Menu Principal usa apenas a cópia local; nunca consulta manage-users ao abrir ou regressar ao painel.
 const roster=await _sgeLoadTeacherRoster(false, true);
 const profs=_sgeActiveTeacherRoster(roster);
 const rows=profs.map(p=>{
  const assignments=_sgeAssignmentsForTeacher(p),groups=[];
  assignments.forEach(x=>{const key=x.classe+'_'+x.turma;if(!groups.some(g=>g.key===key))groups.push({key,label:(CLASSES_MAP[x.classe]||x.classe)+' · '+x.turma});});
  return {nome:p.nome||'Sem professor',groups};
 }).sort((a,b)=>a.nome.localeCompare(b.nome,'pt'));
 const assignedScheduleKeys=new Set(profs.flatMap(p=>_sgeAssignmentsForTeacher(p).map(x=>[
  _sgeNormalizeClass(x.classe),String(x.turma).trim().toUpperCase(),_sgeCanonicalDisc(x.disciplina)
 ].join('|'))));
 const orphanGroups=[];
 (Array.isArray(roster&&roster.hs)?roster.hs:[]).forEach(schedule=>{
  _sgeAssignmentsForTeacher(schedule).forEach(x=>{
   const assignmentKey=[_sgeNormalizeClass(x.classe),String(x.turma).trim().toUpperCase(),_sgeCanonicalDisc(x.disciplina)].join('|');
   const key=x.classe+'_'+x.turma;
   if(!assignedScheduleKeys.has(assignmentKey)&&!orphanGroups.some(g=>g.key===key))orphanGroups.push({key,label:(CLASSES_MAP[x.classe]||x.classe)+' · '+x.turma});
  });
 });
 const displayRows=rows.slice();
 if(orphanGroups.length)displayRows.push({nome:'Sem professor',groups:orphanGroups});
 const total=rows.reduce((n,x)=>n+x.groups.length,0)+orphanGroups.length;
 sv_inner('ds-prof-total',rows.length);
 sv_inner('ds-prof-turmas',total);
 const box=document.getElementById('ds-prof-list');
 if(box)box.innerHTML=displayRows.length?displayRows.map(x=>'<div style="display:flex;justify-content:space-between;gap:12px;padding:8px 4px;border-bottom:1px solid var(--br)"><b>'+escHTML(x.nome)+'</b><span style="text-align:right;color:var(--tx2)">'+x.groups.length+' turma(s)'+(x.groups.length?' · '+x.groups.map(g=>escHTML(g.label)).join(', '):' · Sem turma no horário')+'</span></div>').join(''):'<div class="empty">Ainda não existe uma lista de professores sincronizada.</div>';
 _sgeTeacherDashboardStatsSourceRaw = localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2')) || null;
 _sgeTeacherDashboardStatsDirty = false;
}

window.addEventListener('focus',function(){
 const rosterRaw = localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2')) || null;
 if (rosterRaw !== _sgeTeacherDashboardStatsSourceRaw) {
  _sgeTeacherDashboardStatsDirty = true;
  _sgeTeacherRosterCache = null; _sgeTeacherRosterCacheAt = 0;
  _sgeApplyLocalTeacherRosterDirectors();
 }
 if(!currentUser)return;
 if(currentUser.role==='admin'&&document.getElementById('tab-dashboard')?.classList.contains('active')&&_sgeTeacherDashboardStatsDirty){
  _sgeLoadTeacherDashboardStats().catch(e=>console.warn('[SGE] Estatísticas de professores:',e.message));
 }
 if(currentUser.role==='teacher'&&document.getElementById('tab-minipautas')?.classList.contains('active')){
  window.__SGE_PAUTA_FORCE_PERMISSION_CHECK=true;
  loadMP().catch(e=>console.warn('[SGE] Validação da mini-pauta:',e.message));
 }
});
async function loadMP(){
  await ensureDB();
  const _tMP=(typeof getDocTypo==='function')?getDocTypo('minipauta'):{fontFamily:'Arial,sans-serif',fontSize:'10px',fontSizeTable:'9px',fontSizeTitle:'11px'};
  const cont=$('mp-container');
  // Re-popular selector de disciplinas filtrando pelas disciplinas do professor
  popDiscs('mp-dis');
  const c=gv('mp-cls'), t=gv('mp-trm'), d=gv('mp-dis'), tri=gv('mp-tri')||'1';
  
  if(!c||!t||!d){ cont.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>Seleccione Classe, Turma e Disciplina</h3></div>'; return; }
  // Check teacher permissions
  const isTeacher = currentUser && currentUser.role === 'teacher';
  let podeEditar = !isTeacher;
  let professoresDaMiniPauta=[];
  if (isTeacher) {
    try{professoresDaMiniPauta=await _sgeGetMiniPautaTeachers(c,t,d);}catch(e){
      cont.innerHTML='<div class="empty"><div class="empty-ico">⚠️</div><h3>Não foi possível validar as suas atribuições</h3><p>'+escHTML(e.message||String(e))+'</p></div>';return;
    }
    if(!professoresDaMiniPauta.length){
      cont.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Acesso negado</h3><p>Não existe uma atribuição no horário para '+cls(c)+' · Turma '+t+' · '+escHTML(d)+'.</p></div>';return;
    }
    const tabsEdicao=getPermTabsEdicao();
    podeEditar=tabsEdicao.includes('minipautas');
    if(window.sgeProfessores && await window.sgeProfessores.bloqueadoParaMim()) podeEditar=false;
  }else{
    try{professoresDaMiniPauta=await _sgeGetMiniPautaTeachers(c,t,d);}catch(e){console.warn('[SGE] Não foi possível obter o professor da mini-pauta:',e.message);}
  }
  // O bloqueio global prevalece sobre as permissões normais; o Admin VIP mantém edição.
  if (window._mpEdicaoGlobalBloqueada && !isVip) podeEditar = false;
  
  cont.innerHTML='<div class="empty"><div class="empty-ico">⏳</div><h3>A carregar...</h3></div>';
  // Carregar dados em paralelo para mais velocidade
  const [alunosTodoMP, notas] = await Promise.all([getAllAlunosAno(), getAllNotasAno()]);
  const notasMap = _buildNotasMap(notas);
  let alunos = alunosTodoMP.filter(a =>
    String(a.classe || '').trim() === String(c || '').trim() &&
    String(a.turma || '').trim() === String(t || '').trim()
  );
  const _mpPosicaoOriginal=new Map(alunos.map((a,i)=>[String(a.id),i]));
  const _mpOrdemListaPorAluno=_sgeRosterOrderMap(alunosTodoMP);
  alunos.sort((a,b)=>(_mpOrdemListaPorAluno.get(String(a.id))||0)-(_mpOrdemListaPorAluno.get(String(b.id))||0) || _mpPosicaoOriginal.get(String(a.id))-_mpPosicaoOriginal.get(String(b.id)));
  if(!alunos.length){
    const semTurma = alunosTodoMP.filter(a =>
      String(a.classe || '').trim() === String(c || '').trim() &&
      !String(a.turma || '').trim()
    );
    cont.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>Nenhum aluno nesta turma</h3>' +
      (semTurma.length ? '<p>Existem '+semTurma.length+' aluno(s) matriculado(s) nesta classe, mas ainda sem turma atribuída. Atribua-lhes uma turma na área Alunos para aparecerem na Mini-Pauta correcta.</p>' : '') +
      '</div>';
    return;
  }
  let rows='';
  const disabledAttr = podeEditar ? '' : 'disabled title="Apenas visualização"';
  const niClass = podeEditar ? 'ni' : 'ni calc';
  // Pre-calcular desistidos para o trimestre actual
  const _triNum = parseInt(tri);
  function _isDesistidoAntesTri(a, triAtual) {
    // A falta de notas de outras disciplinas não significa desistência.
    // Só respeitar a marcação explícita feita pelo administrador.
    return !!(a._desistidoTri && parseInt(a._desistidoTri) <= triAtual);
  }
  alunos.forEach((a,i)=>{
    const n = getN_map(notasMap,a.id,d,S.ano);
    const mac = n['mac'+tri], npt = n['npt'+tri], mt = n['mt'+tri];
    const isDesistido = _isDesistidoAntesTri(a, _triNum);
    // FIX3: usar _mpDesistidosBloqueados (bloqueio manual persistido na BD)
    if(isDesistido && window._mpDesistidosBloqueados) {
      rows+='<tr style="background:rgba(239,68,68,.06)"><td style="text-align:center;padding:4px 2px">'+(i+1)+'</td>'
        +'<td style="padding:4px 4px;color:#ef4444;font-weight:600">'+a.nome+'</td>'
        +'<td colspan="3" style="text-align:center;padding:4px;font-size:11px;color:#ef4444;font-weight:600">🚫 Desistido — notas bloqueadas</td>'
        +'</tr>';
      return;
    }
    const rowStyle = isDesistido ? 'background:rgba(245,158,11,.08)' : '';
    const labelDes = isDesistido ? '<span style="font-size:9px;color:#f59e0b;margin-left:4px">[Desistido — edição desbloqueada pelo admin]</span>' : '';
    rows+='<tr style="'+rowStyle+'"><td style="text-align:center;padding:4px 2px">'+(i+1)+'</td>'
      +'<td style="padding:4px 4px">'+a.nome+labelDes+'</td>'
      +'<td style="text-align:center;padding:4px 2px"><input type="number" class="'+niClass+'" min="0" max="20" step="0.1" value="'+(mac!==null?mac:'')+'" placeholder="--" data-aid="'+a.id+'" data-campo="mac'+tri+'" '+(Number(mac)===4&&npt!==null&&npt!==undefined&&npt!==''?'data-mac4-auto="true" ':'')+disabledAttr+'></td>'
      +'<td style="text-align:center;padding:4px 2px"><input type="number" class="'+niClass+'" min="0" max="20" step="0.1" value="'+(npt!==null?npt:'')+'" placeholder="--" data-aid="'+a.id+'" data-campo="npt'+tri+'" '+disabledAttr+'></td>'
      +'<td style="text-align:center;padding:4px 2px"><input type="text" class="ni calc" value="'+(mt!=null?parseFloat(mt).toFixed(2):'--')+'" readonly id="mt-'+a.id+'-'+tri+'"></td>'
      +'</tr>';
  });
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';
  const professorNomes=[...new Set((professoresDaMiniPauta||[]).map(x=>x.nome).filter(Boolean))];
  const professorLabel=professorNomes.length?' · Professor: '+professorNomes.map(escHTML).join(', '):' · Professor: Sem professor';
  
  // Botão "Salvar Notas" (apenas para quem pode editar)
  const botaoSalvar = podeEditar
    ? '<button class="btn btn-p btn-sm" id="btn-salvar-notas-mp" style="margin-left:10px">☁️ Sincronizar notas pendentes</button>'
    : '';
  
  // Botão "Lançar Nota do Exame" (só para 9ª Classe e 2º Ano EJA)
  const isExameClasse = c==='9' || c==='EJA2';
  const permBtnsAtual = (typeof getPermBtns === 'function') ? getPermBtns() : [];
  const podeNE = podeEditar && isExameClasse && (!isTeacher || permBtnsAtual.includes('btn-lancar-ne'));
  const botaoNE = podeNE
    ? '<button class="btn btn-sm" id="btn-lancar-ne-mp" style="margin-left:6px;background:#f59e0b;color:#fff">📝 Lançar Nota do Exame</button>'
    : '';
  
  cont.innerHTML='<div id="mp-print-area" class="print-zone">'
    +gerarCab(true,'minipauta', { classe:c, turma:t, periodo: (S.directores||[]).find(x=>x.classe===c&&x.turma===t)&&(S.directores||[]).find(x=>x.classe===c&&x.turma===t).periodo||'', sala: (S.directores||[]).find(x=>x.classe===c&&x.turma===t)&&(S.directores||[]).find(x=>x.classe===c&&x.turma===t).sala||'', dirTurma:dtN })
    +'<div style="background:white;color:#111;border:1px solid #ddd;border-radius:10px;padding:14px;margin-bottom:8px">'
    +'<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:8px">'
    +'<div><div style="text-align:center;font-weight:bold;font-size:'+(_tMP.fontSizeTitle||'13px')+';color:#111">MINI-PAUTA · '+tri+'º Trimestre</div>'
    +'<div style="font-size:'+(_tMP.fontSize||'11px')+';color:#555;margin-top:2px">'+cls(c)+' · Turma '+t+' · '+d+professorLabel+(dtN?' · Dir. Turma: '+dtN:'')+'</div></div>'
    +botaoSalvar
    +botaoNE
    +'</div>'
    +(window._mpEdicaoGlobalBloqueada && !isVip ? '<div style="padding:8px 10px;background:#fee2e2;border:1px solid #fca5a5;border-radius:6px;font-size:12px;color:#991b1b;margin-bottom:8px">🔒 Edição global das Mini-Pautas bloqueada pelo Admin VIP. Pode consultar as classificações, mas não pode alterá-las.</div>' : (isTeacher && !podeEditar ? '<div style="padding:7px 10px;background:#fef3c7;border:1px solid #fbbf24;border-radius:6px;font-size:12px;color:#92400e;margin-bottom:8px">👁️ Modo de visualização apenas (sem permissão de edição)</div>' : ''))
    +(podeNE ? '<div id="ne-panel-mp" style="display:none"></div>' : '')
    +'<div class="tbl-wrap"><table id="mp-main-table" style="font-size:'+(_tMP.fontSizeTable||'9px')+'"><thead><tr><th style="text-align:center">#</th><th>Nome do Aluno</th><th style="text-align:center">MAC</th><th style="text-align:center">NPT</th><th style="text-align:center">MT</th>'+(podeNE?'<th id="th-ne-col" style="text-align:center;display:none">NE</th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table></div>'
    +'</div></div>';
  
  if (podeEditar) {
    // Aguardar gravações locais iniciadas pelo evento change antes de sincronizar.
    const _mpPendingSavePromises = new Set();
    const _mpSaveFailures = new Set();

    cont.querySelectorAll('.ni:not(.calc)').forEach(inp=>{
      // Actualizar MT em tempo real enquanto digita (input event)
      inp.addEventListener('input', () => {
        const isMac2 = inp.dataset.campo.startsWith('mac');
        const isNpt2 = inp.dataset.campo.startsWith('npt');
        const tri2 = inp.dataset.campo.slice(-1);
        const vNow = inp.value === '' ? null : parseFloat(inp.value);

        // Validação em tempo real para o MAC (apenas marca vermelho se fora de range)
        const mac4Importado2 = vNow === 4 && inp.dataset.mac4Auto === 'true';
        if (isMac2 && vNow !== null && vNow < 7 && vNow > 0 && !mac4Importado2) {
          inp.style.borderColor = '#ef4444';
        } else if (isMac2) {
          inp.style.borderColor = '';
        }

        // Só calcula MT se a nota for válida (não faz cálculo durante erro)
        const macInp = cont.querySelector('[data-aid="'+inp.dataset.aid+'"][data-campo="mac'+tri2+'"]');
        const nptInp = cont.querySelector('[data-aid="'+inp.dataset.aid+'"][data-campo="npt'+tri2+'"]');
        const macVal = macInp && macInp.value !== '' ? parseFloat(macInp.value) : null;
        const nptVal = nptInp && nptInp.value !== '' ? parseFloat(nptInp.value) : null;

        // Verificar se há erro de validação antes de calcular MT
        const mac4Importado = !!(macInp && macInp.dataset.mac4Auto === 'true' && macVal === 4);
        const macError = macVal !== null && ((macVal < 7 && !mac4Importado) || macVal > 20);
        const nptWithoutMac = nptVal !== null && nptVal > 0
          && (macVal === null || macVal === 0 || (macVal < 7 && !mac4Importado));
        
        const mtEl = $('mt-'+inp.dataset.aid+'-'+tri2);
        if (!macError && !nptWithoutMac) {
          const mt = calcMT(macVal, nptVal);
          if (mtEl) mtEl.value = mt !== null && mt !== undefined ? parseFloat(mt).toFixed(2) : '--';
        } else {
          if (mtEl) mtEl.value = '--'; // não calcula MT enquanto houver erro
        }
        
      });
      
      // Guardar no IndexedDB local apenas (sem sync) ao sair do campo
      inp.addEventListener('change', async () => {
        let concluirGravacao;
        const gravacaoPendente = new Promise(resolve => { concluirGravacao = resolve; });
        _mpPendingSavePromises.add(gravacaoPendente);
        try {
        const v = inp.value === '' ? null : parseFloat(inp.value);
        const isMac = inp.dataset.campo.startsWith('mac');
        const isNpt = inp.dataset.campo.startsWith('npt');
        const tri2  = inp.dataset.campo.slice(-1);

        if (isMac) {
          // MAC: aceita vazio (se NPT tbm vazio) ou 7–20. Recusa 0 ou 1-6.
          if (v !== null) {
            const mac4Importado = v === 4 && inp.dataset.mac4Auto === 'true';
            if ((v < 7 && !mac4Importado) || v > 20) {
              _mostrarErroNota(inp,
                'MAC Inválido',
                v === 0
                  ? 'O MAC não pode ser <strong>0</strong>.<br>Valores permitidos: vazio ou entre <strong>7 e 20</strong>.<br><small>Deixe em branco se o aluno não tem MAC.</small>'
                  : 'O MAC deve ser entre <strong>7 e 20</strong> valores.<br>Valor introduzido: <strong style="color:#ef4444">'+v+'</strong><br><small>Mínimo: 7 &nbsp;|&nbsp; Máximo: 20</small>');
              inp.value = '';
              const mtEl2 = $('mt-'+inp.dataset.aid+'-'+tri2);
              if (mtEl2) mtEl2.value = '--';
              return;
            }
          }
          if (v === null) {
            // MAC vazio: só ok se NPT também estiver vazio
            const nptInpC = cont.querySelector('[data-aid="'+inp.dataset.aid+'"][data-campo="npt'+tri2+'"]');
            const nptValC = nptInpC && nptInpC.value !== '' ? parseFloat(nptInpC.value) : null;
            if (nptValC !== null && nptValC > 0) {
              _mostrarErroNota(inp,
                'MAC Obrigatório',
                'O aluno tem NPT lançado (<strong>'+nptValC+'</strong>).<br>O MAC não pode ficar vazio.<br><br><em style="color:#f97316">Aluno com NPT deve ter no mínimo MAC = 7.</em>');
              inp.value = '';
              const mtEl2 = $('mt-'+inp.dataset.aid+'-'+tri2);
              if (mtEl2) mtEl2.value = '--';
              return;
            }
          }
        }

        if (isNpt) {
          if (v !== null && v > 0) {
            const macInpC = cont.querySelector('[data-aid="'+inp.dataset.aid+'"][data-campo="mac'+tri2+'"]');
            const macValC = macInpC && macInpC.value !== '' ? parseFloat(macInpC.value) : null;
            if (macValC === null) {
              _mostrarErroNota(inp,
                'MAC em Falta',
                'Não é possível lançar NPT sem MAC.<br><br><em style="color:#f97316">Aluno com NPT deve ter no mínimo MAC = 7.</em><br><br>Lance o MAC primeiro (entre <strong>7 e 20</strong>).');
              inp.value = '';
              if (macInpC) { macInpC.style.borderColor='#f97316'; macInpC.focus(); setTimeout(()=>{macInpC.style.borderColor='';},3000); }
              const mtEl2 = $('mt-'+inp.dataset.aid+'-'+tri2);
              if (mtEl2) mtEl2.value = '--';
              return;
            }
            const mac4Importado = macValC === 4 && macInpC.dataset.mac4Auto === 'true';
            if (macValC < 7 && !mac4Importado) {
              _mostrarErroNota(inp,
                'MAC Inválido para NPT',
                'O MAC do aluno é <strong style="color:#ef4444">'+macValC+'</strong>, abaixo do mínimo de 7.<br><br><em style="color:#f97316">Aluno com NPT deve ter no mínimo MAC = 7.</em><br><br>Corrija o MAC antes de lançar o NPT.');
              inp.value = '';
              if (macInpC) { macInpC.style.borderColor='#ef4444'; macInpC.focus(); setTimeout(()=>{macInpC.style.borderColor='';},3000); }
              const mtEl2 = $('mt-'+inp.dataset.aid+'-'+tri2);
              if (mtEl2) mtEl2.value = '--';
              return;
            }
          }
          if (v !== null && v < 0) { _mostrarErroNota(inp,'NPT Inválido','O NPT não pode ser negativo.'); inp.value=''; return; }
          if (v !== null && v > 20) { _mostrarErroNota(inp,'NPT Inválido','O NPT deve ser entre <strong>0 e 20</strong> valores.'); inp.value=''; return; }
        }

        // Guardar a nota (Supabase imediato; IndexedDB como cache/fila offline).
        if(!inp.dataset.aid || !d || !S.ano || !inp.dataset.campo){
          toast('Erro: dados do campo inválidos.','error'); return;
        }
        
        if (typeof salvarNotaLocal === 'function') {
          const nota = await salvarNotaLocal(inp.dataset.aid, d, S.ano, inp.dataset.campo, v);
          if(!nota){ toast('Erro ao guardar nota.','error'); return; }
          _mpSaveFailures.delete(String(inp.dataset.aid) + '|' + String(inp.dataset.campo));

          const t2 = inp.dataset.campo.slice(-1);
          const mtEl = $('mt-'+inp.dataset.aid+'-'+t2);
          if(mtEl) mtEl.value = nota['mt'+t2] != null ? parseFloat(nota['mt'+t2]).toFixed(2) : '--';
          // sem destaque visual — cor do campo mantém-se neutra
        } else {
          toast('Erro: função salvarNotaLocal não disponível', 'error');
        }
        } catch(error) {
          _mpSaveFailures.add(String(inp.dataset.aid) + '|' + String(inp.dataset.campo));
          console.error('[Mini-Pauta] Não foi possível guardar a nota localmente:', error);
          toast('Não foi possível guardar esta nota neste dispositivo: ' + (error.message || error), 'error', 7000);
        } finally {
          concluirGravacao();
          _mpPendingSavePromises.delete(gravacaoPendente);
        }
      });
    });
    
    // Sincronizar exclusivamente as notas pendentes desta Mini-Pauta e trimestre.
    const btnSalvar = document.getElementById('btn-salvar-notas-mp');
    if (btnSalvar) {
      btnSalvar.addEventListener('click', async () => {
        btnSalvar.disabled = true;
        btnSalvar.textContent = '⏳ A sincronizar...';
        const camposEditaveis = Array.from(cont.querySelectorAll('.ni:not(.calc)'));
        const estadoDisabled = camposEditaveis.map(inp => inp.disabled);
        camposEditaveis.forEach(inp => { inp.disabled = true; });

        try {
          if (!window.SGESync || typeof window.SGESync.flushNotasMiniPauta !== 'function') {
            throw new Error('O serviço de sincronização específica da Mini-Pauta ainda não está disponível.');
          }
          const savesEmCurso = Array.from(_mpPendingSavePromises);
          if (savesEmCurso.length) await Promise.all(savesEmCurso);
          if (_mpSaveFailures.size) {
            throw new Error(_mpSaveFailures.size + ' campo(s) não foram guardados localmente. Corrija-os antes de sincronizar.');
          }
          const resultado = await window.SGESync.flushNotasMiniPauta({
            alunoIds: alunos.map(a => String(a.id)),
            disciplina: String(d),
            anoLectivo: String(S.ano),
            trimestre: parseInt(tri, 10)
          });
          const falhasLista = Array.isArray(resultado && resultado.falhas) ? resultado.falhas : [];
          const falhas = falhasLista.length;
          if (falhas) {
            const primeiraFalha = falhasLista[0];
            const detalhe = primeiraFalha && primeiraFalha.error && primeiraFalha.error.message;
            throw new Error(falhas + ' nota(s) não foram confirmadas. Verifique a ligação, as permissões ou se houve alterações noutro dispositivo.' +
              (detalhe ? ' Detalhe do servidor: ' + detalhe : ''));
          }
          const enviados = Number(resultado && resultado.enviados) || 0;
          const pendentes = Number(resultado && resultado.pendentes) || 0;
          if (enviados) {
            toast('✅ ' + enviados + ' nota(s) do ' + tri + 'º trimestre desta Mini-Pauta sincronizadas.' +
              (pendentes ? ' ' + pendentes + ' registo(s) continuam pendentes por conterem outras alterações.' : ''),
              'success', 6000);
          } else {
            toast('Não existem valores pendentes do trimestre seleccionado nesta Mini-Pauta.' + (pendentes ? ' Há ' + pendentes + ' registo(s) com outras alterações ainda pendentes.' : ''), 'info');
          }
        } catch(e) {
          console.error('[btnSalvar Mini-Pauta]', e);
          toast('Não foi possível sincronizar as notas desta Mini-Pauta: ' + (e.message || e), 'error', 7000);
        } finally {
          camposEditaveis.forEach((inp, i) => { inp.disabled = estadoDisabled[i]; });
          btnSalvar.disabled = false;
          btnSalvar.textContent = '☁️ Sincronizar notas pendentes';
        }
      });
    }
  }

  // ── Botão "Lançar Nota do Exame" — abre coluna NE inline na tabela MAC|NPT|MT|NE ──
  if (podeNE) {
    const btnNE = document.getElementById('btn-lancar-ne-mp');
    if (btnNE) {
      // Mapa de debounce por input (para save em tempo real sem spam)
      const _neDebounce = new Map();

      function _abrirColunaNE() {
        // Mostrar cabeçalho NE
        const thNE = document.getElementById('th-ne-col');
        if (thNE) thNE.style.display = '';

        // Para cada linha da tabela, adicionar célula NE se ainda não existe
        const tbody = document.querySelector('#mp-main-table tbody');
        if (!tbody) return;
        const rows2 = tbody.querySelectorAll('tr');
        rows2.forEach((tr, i) => {
          if (tr.querySelector('.ne-inline-cell')) return; // já tem
          const a = alunos[i];
          if (!a) { tr.insertAdjacentHTML('beforeend','<td></td>'); return; }
          // Aluno desistido: bloquear
          if (tr.textContent.includes('Desistido')) { tr.insertAdjacentHTML('beforeend','<td style="text-align:center;color:#ef4444;font-size:10px">🚫</td>'); return; }
          const nCur = getN_map(notasMap, a.id, d, S.ano);
          const ne_v = nCur.ne;
          const td = document.createElement('td');
          td.className = 'ne-inline-cell';
          // EXACTAMENTE o mesmo padding/estilo das colunas MAC, NPT, MT
          td.style.cssText = 'text-align:center;padding:4px 2px';
          // Input com classe .ni igual aos outros campos — sem override de cor ou fundo
          td.innerHTML = '<input type="number" class="ni ne-rt-inp" min="0" max="20" step="0.25" value="'+(ne_v!==null?ne_v:'')+'" placeholder="--" data-aid="'+a.id+'" data-disc="'+d+'" title="NE — só afecta a Pauta Geral, não altera o MT desta mini-pauta">';
          tr.appendChild(td);
        });

        // Ligar eventos de save em tempo real — NE NÃO modifica nenhum valor da mini-pauta
        cont.querySelectorAll('.ne-rt-inp').forEach(inp => {
          if (inp._neEventBound) return;
          inp._neEventBound = true;
          inp.addEventListener('change', async () => {
            const v = inp.value !== '' ? parseFloat(inp.value) : null;
            if (v !== null && (v < 0 || v > 20)) { toast('NE deve ser entre 0 e 20', 'error'); inp.classList.add('neg'); return; }
            inp.classList.remove('neg');
            const key = inp.dataset.aid + '_' + inp.dataset.disc;
            clearTimeout(_neDebounce.get(key));
            _neDebounce.set(key, setTimeout(async () => {
              await saveNota(inp.dataset.aid, inp.dataset.disc, S.ano, 'ne', v);
            }, 600));
          });
        });

        btnNE.textContent = '🔼 Fechar Coluna NE';
        btnNE.style.background = '#92400e';
      }

      function _fecharColunaNE() {
        const thNE = document.getElementById('th-ne-col');
        if (thNE) thNE.style.display = 'none';
        cont.querySelectorAll('.ne-inline-cell').forEach(td => td.remove());
        btnNE.textContent = '📝 Lançar Nota do Exame';
        btnNE.style.background = '#f59e0b';
      }

      btnNE.addEventListener('click', () => {
        const thNE = document.getElementById('th-ne-col');
        const neAberto = thNE && thNE.style.display !== 'none';
        if (neAberto) _fecharColunaNE(); else _abrirColunaNE();
      });
    }
  }
}

// ── Editar Pauta — edita coluna REC inline na pauta geral com save em tempo real ──
async function _abrirEditRec(c, t, alunos, notas) {
  const btnEditRec = document.getElementById('btn-edit-rec-pg');
  const pgCont = document.getElementById('pg-container');
  const modoAberto = pgCont && pgCont.dataset.recEditMode === '1';

  if (modoAberto) {
    // Fechar: restaurar células usando atributo data-orig-html
    const tbl = pgCont ? pgCont.querySelector('table') : null;
    if (tbl) {
      tbl.querySelectorAll('tbody td').forEach(td => {
        if (td.hasAttribute('data-orig-html')) {
          td.innerHTML = td.getAttribute('data-orig-html');
          td.style.cssText = td.getAttribute('data-orig-style') || '';
          td.removeAttribute('data-orig-html');
          td.removeAttribute('data-orig-style');
        }
      });
      const sh = tbl.querySelectorAll('thead tr')[1];
      if (sh) sh.querySelectorAll('th').forEach(th => {
        if (th.textContent.trim() === 'REC') { th.style.background=''; th.style.cursor=''; th.title=''; }
      });
    }
    const b2 = document.getElementById('rec-edit-barra-pg');
    if (b2) b2.remove();
    if (pgCont) delete pgCont.dataset.recEditMode;
    if (btnEditRec) { btnEditRec.textContent='✏️ Editar Pauta'; btnEditRec.style.background='#9333ea'; }
    loadPG();
    return;
  }

  if (btnEditRec) { btnEditRec.textContent='🔒 Fechar Edição'; btnEditRec.style.background='#dc2626'; }
  if (pgCont) pgCont.dataset.recEditMode = '1';

  const notasMap = _buildNotasMap(notas);
  const dd = discs(alunos[0]);
  const _recDebounce = new Map();

  // Barra informativa topo
  const barraExist = document.getElementById('rec-edit-barra-pg');
  if (barraExist) barraExist.remove();
  const barra = document.createElement('div');
  barra.id = 'rec-edit-barra-pg';
  barra.className = 'no-print';
  barra.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 12px;background:linear-gradient(135deg,#fdf4ff,#ede9fe);border:1.5px solid #9333ea;border-radius:8px;margin-bottom:10px;font-size:12px;color:#6b21a8;font-weight:600';
  barra.innerHTML = '✏️ <span>Modo Edição Pauta — Edite directamente as células REC na tabela. Guarda automaticamente na BD.</span>'
    + '<span style="margin-left:auto;font-size:10px;color:#9333ea" id="rec-save-status">—</span>';
  if (pgCont) pgCont.insertAdjacentElement('beforebegin', barra);

  // Capturar referência da tabela AGORA (antes de qualquer closure)
  const pgTable = pgCont ? pgCont.querySelector('table') : null;
  if (!pgTable) { toast('Pauta não encontrada. Seleccione classe e turma primeiro.','warning'); return; }

  const subHeader = pgTable.querySelectorAll('thead tr')[1];
  if (subHeader) {
    subHeader.querySelectorAll('th').forEach(th => {
      if (th.textContent.trim() === 'REC') {
        th.style.background = '#c4b5fd'; th.style.cursor = 'pointer'; th.title = 'Coluna REC editável';
      }
    });
  }

  // Tornar células REC editáveis (ignorar linhas desistidas com colspan)
  const tBodyRows = pgTable.querySelectorAll('tbody tr');
  tBodyRows.forEach((tr, rowIdx) => {
    const a = alunos[rowIdx];
    if (!a) return;
    if (tr.querySelector('td[colspan]')) return; // linha de desistido — ignorar
    const tds = tr.querySelectorAll('td');
    dd.forEach((disc, dIdx) => {
      const recTdIdx = 2 + dIdx * 4 + 3;
      const td = tds[recTdIdx];
      if (!td) return;
      const n = getN_map(notasMap, a.id, disc, S.ano);
      const rec = n.rec;
      td.setAttribute('data-orig-html', td.innerHTML);
      td.setAttribute('data-orig-style', td.style.cssText);
      td.innerHTML = '<input type="number" class="rec-pg-inp" min="0" max="20" step="0.25" value="'+(rec!==null?rec:'')+'" placeholder="-" data-aid="'+a.id+'" data-disc="'+disc+'" style="width:46px;text-align:center;background:#fdf4ff;border:1px solid #9333ea;border-radius:4px;font-size:8px;padding:1px 2px;font-family:JetBrains Mono,monospace">';
      td.style.padding = '1px';
      const inp = td.querySelector('.rec-pg-inp');
      inp.addEventListener('change', () => {
        const v = inp.value !== '' ? parseFloat(inp.value) : null;
        if (v !== null && (v < 0 || v > 20)) { toast('REC deve ser entre 0 e 20','error'); inp.style.borderColor='#ef4444'; return; }
        inp.style.background = '#fef9c3';
        const statusEl = document.getElementById('rec-save-status');
        if (statusEl) statusEl.textContent = '⏳ A guardar...';
        const key = a.id + '_' + disc;
        clearTimeout(_recDebounce.get(key));
        _recDebounce.set(key, setTimeout(async () => {
          try {
            await saveNota(a.id, disc, S.ano, 'rec', v);
            inp.style.background = '#d1fae5'; inp.style.borderColor = '#22c55e';
            if (statusEl) statusEl.textContent = '✅ Guardado em ' + new Date().toLocaleTimeString('pt-PT');
            setTimeout(()=>{ inp.style.background='#fdf4ff'; inp.style.borderColor='#9333ea'; }, 1500);
          } catch(e) {
            inp.style.borderColor = '#ef4444';
            if (statusEl) statusEl.textContent = '❌ Erro ao guardar!';
          }
        }, 500));
      });
    });
  });
}

// ── Resolvedor central da classificação oficial pós-Conselho ───────────────
const _sgeConselhoDecisoesPorAno = new Map();
const _sgeConselhoDecisoesTs = new Map();
function _sgeChaveDecisaoConselho(ano, alunoId, disciplina) {
  return String(ano||'')+'|'+String(alunoId||'')+'|'+String(_normDisc(disciplina)||'');
}
async function _sgeCarregarDecisoesConselho(ano, forcar) {
  const anoKey=String(ano||'');
  if(!anoKey)return new Map();

  // Offline: nunca tentar RPC nem repetir leituras locais em cada mudança de aba.
  // A cache em memória pode alimentar consultas; a emissão oficial continua
  // bloqueada por _sgeExigirDecisoesConselhoActualizadas enquanto não houver
  // confirmação remota recente.
  if (window.__SGE_OFFLINE_MODE) {
    window._sgeConselhoDecisoesErro=anoKey;
    if (_sgeConselhoDecisoesPorAno.has(anoKey)) return _sgeConselhoDecisoesPorAno.get(anoKey);
    let local=null;
    try { local=await dbGet('cfg','__cn_decisoes_'+anoKey); } catch (_) {}
    const mapaLocal=new Map();
    const listaLocal=local&&Array.isArray(local.decisoes)?local.decisoes:[];
    listaLocal.forEach(d=>{if(d&&d.alunoId&&d.disciplina)mapaLocal.set(_sgeChaveDecisaoConselho(anoKey,d.alunoId,d.disciplina),d);});
    _sgeConselhoDecisoesPorAno.set(anoKey,mapaLocal);
    _sgeConselhoDecisoesTs.set(anoKey,Date.now());
    return mapaLocal;
  }

  const anterior=_sgeConselhoDecisoesTs.get(anoKey)||0;
  // A leitura usada pela interface pode reutilizar a cache por 60 s; operações oficiais continuam a passar forcar=true.
  if(!forcar&&_sgeConselhoDecisoesPorAno.has(anoKey)&&Date.now()-anterior<60000)return _sgeConselhoDecisoesPorAno.get(anoKey);

  // A validação remota e a persistência da cache são operações distintas:
  // apenas uma falha da RPC pode invalidar a confirmação remota.
  let listaRemota;
  try {
    const raw=_sgeConselhoRawClient();
    if(!raw||typeof raw.rpc!=='function'||navigator.onLine===false||!isOnline||window.__SGE_OFFLINE_MODE)throw new Error('Supabase indisponível para decisões oficiais.');
    const resposta=await raw.rpc('sge_conselho_decisoes_ano',{p_ano:anoKey});
    if(resposta.error)throw resposta.error;
    listaRemota=Array.isArray(resposta.data)?resposta.data:[];
  } catch(remoteError) {
    window._sgeConselhoDecisoesErro=anoKey;
    console.warn('[Conselho] Não foi possível validar decisões oficiais no servidor:',remoteError);
    let local=null;
    try { local=await dbGet('cfg','__cn_decisoes_'+anoKey); }
    catch(cacheReadError) {
      console.warn('[Conselho] Também não foi possível ler a cache local:',cacheReadError);
    }
    const listaLocal=local&&Array.isArray(local.decisoes)?local.decisoes:null;
    if(listaLocal){
      const mapaLocal=new Map();
      listaLocal.forEach(d=>{if(d&&d.alunoId&&d.disciplina)mapaLocal.set(_sgeChaveDecisaoConselho(anoKey,d.alunoId,d.disciplina),d);});
      _sgeConselhoDecisoesPorAno.set(anoKey,mapaLocal);
      _sgeConselhoDecisoesTs.set(anoKey,Date.now()-45000);
      return mapaLocal;
    }
    if(!_sgeConselhoDecisoesPorAno.has(anoKey))_sgeConselhoDecisoesPorAno.set(anoKey,new Map());
    _sgeConselhoDecisoesTs.set(anoKey,Date.now()-45000);
    if(!window._sgeConselhoAvisoOffline&&typeof toast==='function'){
      window._sgeConselhoAvisoOffline=true;
      toast('Aviso: não foi possível actualizar decisões do Conselho; será usada a última cópia local disponível.','warning',7000);
    }
    return _sgeConselhoDecisoesPorAno.get(anoKey);
  }

  const mapa=new Map();
  listaRemota.forEach(d=>{if(d&&d.alunoId&&d.disciplina)mapa.set(_sgeChaveDecisaoConselho(anoKey,d.alunoId,d.disciplina),d);});
  _sgeConselhoDecisoesPorAno.set(anoKey,mapa);
  _sgeConselhoDecisoesTs.set(anoKey,Date.now());
  // RPC bem-sucedida = validação remota concluída. A cache é best-effort.
  window._sgeConselhoDecisoesErro=null;
  const prev=window.__SGE_SUPPRESS_AUTO_SYNC;
  window.__SGE_SUPPRESS_AUTO_SYNC=true;
  try {
    await dbPut('cfg',{k:'__cn_decisoes_'+anoKey,ano:anoKey,decisoes:listaRemota,actualizadoEm:Date.now()});
  } catch(cacheWriteError) {
    console.warn('[Conselho] Decisões validadas no Supabase; falhou apenas a gravação da cache local:',cacheWriteError);
  } finally {
    window.__SGE_SUPPRESS_AUTO_SYNC=prev||false;
  }
  return mapa;
}

async function _sgeExigirDecisoesConselhoActualizadas(ano) {
  const anoKey=String(ano||'');
  if(!anoKey) throw new Error('Ano lectivo não indicado; não é possível validar as decisões do Conselho.');
  await _sgeCarregarDecisoesConselho(anoKey, true);
  if(window._sgeConselhoDecisoesErro===anoKey) {
    throw new Error('Emissão cancelada: não foi possível confirmar no Supabase as decisões mais recentes do Conselho de Notas. Ligue-se à Internet e tente novamente.');
  }
  return _sgeConselhoDecisoesPorAno.get(anoKey)||new Map();
}
function _sgeHtmlCelulaNotaOficial(valor, casas, estilo) {
  const n = (valor === null || valor === undefined || valor === '') ? null : Number(valor);
  const valido = n !== null && Number.isFinite(n);
  const texto = valido ? (casas === 0 ? String(Math.round(n)) : n.toFixed(Number.isInteger(casas) ? casas : 2)) : '--';
  const atributo = valido ? String(n) : '';
  return '<td data-nota-oficial="' + atributo + '"' + (estilo ? ' style="' + estilo + '"' : '') + '>' + texto + '</td>';
}
window._sgeHtmlCelulaNotaOficial = _sgeHtmlCelulaNotaOficial;

function _sgeNotaFinalOficial(aluno,disciplina,nota,ano,mfd,isExame){
  const original=isExame?calcNotaFinalEJA(nota,mfd):mfd;
  if(!aluno||!aluno.id)return original;
  const mapa=_sgeConselhoDecisoesPorAno.get(String(ano||''));
  if(!mapa)return original;
  const decisao=mapa.get(_sgeChaveDecisaoConselho(ano,aluno.id,disciplina));
  if(!decisao)return original;
  const oficial=Number(decisao.notaOficial??decisao.nota_oficial);
  return Number.isFinite(oficial)?oficial:10;
}

async function _sgeIntegrarDecisoesActaLocal(ano, decisoes) {
  const anoKey=String(ano||'');
  if(!anoKey||!Array.isArray(decisoes)||!decisoes.length)return;
  const mapa=_sgeConselhoDecisoesPorAno.get(anoKey)||new Map();
  decisoes.forEach(d=>{
    if(d&&d.alunoId&&d.disciplina)mapa.set(_sgeChaveDecisaoConselho(anoKey,d.alunoId,d.disciplina),d);
  });
  _sgeConselhoDecisoesPorAno.set(anoKey,mapa);
  _sgeConselhoDecisoesTs.set(anoKey,Date.now());
  const id='__cn_decisoes_'+anoKey;
  try {
    const anterior=await dbGet('cfg',id);
    const merged=new Map();
    (anterior&&Array.isArray(anterior.decisoes)?anterior.decisoes:[]).forEach(d=>{
      if(d&&d.alunoId&&d.disciplina)merged.set(_sgeChaveDecisaoConselho(anoKey,d.alunoId,d.disciplina),d);
    });
    decisoes.forEach(d=>{
      if(d&&d.alunoId&&d.disciplina)merged.set(_sgeChaveDecisaoConselho(anoKey,d.alunoId,d.disciplina),d);
    });
    const prev=window.__SGE_SUPPRESS_AUTO_SYNC;
    window.__SGE_SUPPRESS_AUTO_SYNC=true;
    try{await dbPut('cfg',{id,ano:anoKey,decisoes:[...merged.values()],actualizadoEm:Date.now()});}
    finally{window.__SGE_SUPPRESS_AUTO_SYNC=prev||false;}
  } catch(error) {
    // A transacção remota já foi confirmada. Falha na cache local não a desfaz.
    console.warn('[Conselho] Decisões oficiais confirmadas no Supabase; cache local não actualizada:',error);
  }
}

// Disponibilizar o resolvedor às extensões de documentos (ex.: Certificados).
window._sgeNotaFinalOficial = _sgeNotaFinalOficial;
window._sgeCarregarDecisoesConselho = _sgeCarregarDecisoesConselho;
window._sgeExigirDecisoesConselhoActualizadas = _sgeExigirDecisoesConselhoActualizadas;

// ── Persistência transaccional do Conselho de Notas (Supabase) ─────────────
function _sgeConselhoRawClient() {
  const base = window._SB || (typeof SB !== 'undefined' ? SB : null);
  return base && (
    base._clientWrite ||
    base._client ||
    (base.db && (base.db._supabaseClientWrite || base.db._supabaseClient))
  );
}

async function _sgeConselhoRpc(nome, args) {
  const raw = _sgeConselhoRawClient();
  if (!raw || typeof raw.rpc !== 'function' || !raw.auth || typeof raw.auth.getSession !== 'function') {
    throw new Error('Cliente Supabase indisponível. Não é possível confirmar a gravação do Conselho.');
  }
  const { data: authData, error: authError } = await raw.auth.getSession();
  if (authError) throw authError;
  if (!authData || !authData.session) {
    throw new Error('Sessão Supabase expirada. Entre novamente antes de registar ou concluir votos.');
  }
  const { data, error } = await raw.rpc(nome, args);
  if (error) throw error;
  if (data === null || data === undefined) {
    throw new Error('O Supabase não devolveu confirmação da operação do Conselho.');
  }
  return data;
}

async function _sgeCarregarEstadoConselho(ano, classe, turma, exigirRemoto) {
  const draftId = '__cn_votos_' + ano + '_' + classe + '_' + turma;
  const actaId = '__acta_acta_' + ano + '_' + classe + '_' + turma;
  const raw = _sgeConselhoRawClient();
  if ((!raw || typeof raw.from !== 'function' || window.__SGE_OFFLINE_MODE) && exigirRemoto) {
    throw new Error('A conclusão exige uma leitura directa do Supabase. Verifique a ligação e tente novamente.');
  }
  if (raw && typeof raw.from === 'function' && !window.__SGE_OFFLINE_MODE) {
    try {
      if (typeof window._sgeAssertAuthenticatedCfgRead !== 'function') {
        const guardError = new Error('A validação de sessão para ler cfg ainda não está disponível.');
        guardError.code = 'SGE_AUTH_REQUIRED';
        throw guardError;
      }
      await window._sgeAssertAuthenticatedCfgRead('cfg');
      if (typeof window._sgeTraceSupabaseRead === 'function') {
        window._sgeTraceSupabaseRead('direct-select', 'cfg', { ids: [draftId, actaId], purpose: 'council-state' }, 'network');
      }
      const { data, error } = await raw.from('cfg').select('id,data').in('id', [draftId, actaId]);
      if (error) {
        if (typeof window._sgeReportCfgPermissionDenied === 'function') window._sgeReportCfgPermissionDenied(error);
        throw error;
      }
      const rows = Array.isArray(data) ? data : [];
      const draft = rows.find(x => x.id === draftId)?.data || null;
      const acta = rows.find(x => x.id === actaId)?.data || null;
      if (exigirRemoto && !draft && !acta) return { draft: null, acta: null };
      if (draft || acta) {
        const anterior = window.__SGE_SUPPRESS_AUTO_SYNC;
        window.__SGE_SUPPRESS_AUTO_SYNC = true;
        try {
          for (const row of rows) {
            if (row && row.id && row.data) await dbPut('cfg', { ...row.data, id: row.id });
          }
        } finally {
          window.__SGE_SUPPRESS_AUTO_SYNC = anterior || false;
        }
        return { draft, acta };
      }
    } catch (error) {
      if (exigirRemoto) {
        throw new Error('Não foi possível confirmar os votos no Supabase: ' + (error.message || error));
      }
      console.warn('[Conselho] Falha ao ler estado remoto; será verificada a cópia local:', error);
    }
  }
  if (exigirRemoto) {
    throw new Error('Não foi possível confirmar os votos no Supabase. A conclusão foi cancelada.');
  }
  const [draftLocal, actaLocal] = await Promise.all([
    dbGet('cfg', draftId),
    dbGet('cfg', actaId)
  ]);
  return { draft: draftLocal || null, acta: actaLocal || null };
}

async function _sgeGuardarVotoConselho(ano, classe, turma, alunoId, voto) {
  const data = await _sgeConselhoRpc('sge_conselho_guardar_voto', {
    p_ano: String(ano),
    p_classe: String(classe),
    p_turma: String(turma),
    p_aluno_id: String(alunoId),
    p_voto: voto === null ? null : voto
  });
  if (!data || typeof data !== 'object' || !data.id || !data.votos) {
    throw new Error('A resposta do Supabase não contém o rascunho de votação confirmado.');
  }
  const anterior = window.__SGE_SUPPRESS_AUTO_SYNC;
  window.__SGE_SUPPRESS_AUTO_SYNC = true;
  try {
    try { await dbPut('cfg', data); }
    catch (cacheError) {
      // A RPC já confirmou o voto no Supabase; não apresentar falso erro de gravação.
      console.warn('[Conselho] Voto confirmado no Supabase; cache local não actualizada:',cacheError);
    }
  } finally { window.__SGE_SUPPRESS_AUTO_SYNC = anterior || false; }
  try {
    localStorage.setItem(window._sgeProjectStorageKey('cn_acta') + '_' + ano + '_' + classe + '_' + turma, JSON.stringify(data));
  } catch (e) {}
  return data;
}

// ========== CONSELHO DE NOTAS ==========
async function loadConselho(){
  const c=gv('cn-cls'), t=gv('cn-trm');
  const filtNeg  = gv('cn-neg');  // '1','2','3' ou ''
  const filtDisc = gv('cn-disc'); // nome da disc ou ''
  const cont=$('cn-container');

  // ── Verificar permissões de Júri para professores ──
  if (currentUser && currentUser.role === 'teacher') {
    const permClasse = currentUser.conselhoClasse || '';
    const permTurmas = currentUser.conselhoTurmas || [];
    if (!permClasse) {
      cont.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Sem acesso ao Conselho</h3><p style="font-size:12px;color:var(--tx3);margin-top:6px">O administrador ainda não atribuiu permissões de Júri à sua conta.</p></div>';
      return;
    }
    if (c && c !== permClasse) {
      cont.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Classe não autorizada</h3><p style="font-size:12px;color:var(--tx3);margin-top:6px">Apenas tem acesso ao Conselho da classe '+cls(permClasse)+'.</p></div>';
      return;
    }
    if (t && !permTurmas.includes(t)) {
      cont.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Turma não autorizada</h3><p style="font-size:12px;color:var(--tx3);margin-top:6px">Apenas tem acesso ao Conselho das turmas: '+(permTurmas.join(', ')||'(nenhuma)')+'.</p></div>';
      return;
    }
  }

  if(!c||!t){ cont.innerHTML='<div class="empty"><div class="empty-ico">⚖️</div><h3>Seleccione Classe e Turma</h3></div>'; return; }
  cont.innerHTML='<div class="empty"><div class="empty-ico">⏳</div><h3>A carregar...</h3></div>';
  const [alunosTodoCN, notasCN] = await Promise.all([getAllAlunosAno(), getAllNotasAno()]);
  let alunos = alunosTodoCN.filter(a=>a.classe===c && a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  if(!alunos.length){ cont.innerHTML='<div class="empty"><div class="empty-ico">⚖️</div><h3>Nenhum aluno nesta turma</h3></div>'; return; }
  const notas = notasCN;
  const notasMap = _buildNotasMap(notas);
  const isEJAClass = c==='EJA1' || c==='EJA2';
  const dd = _sgeDiscsResultado(alunos[0]);
  const isExame = c==='9'||c==='EJA2';
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';
  const _tPG=(typeof getDocTypo==='function')?getDocTypo('pautageral'):{fontFamily:'Arial,sans-serif',fontSize:'10px',fontSizeTable:'9px',fontSizeTitle:'12px'};
  const _pgFs=_tPG.fontSizeTable||'9px', _pgFsS=_tPG.fontSize||'10px';

  // No 9.º ano e EJA2, só entram no Conselho os alunos formalmente elegíveis para Recurso.
  // A elegibilidade é calculada pelo mesmo motor usado nas pautas e nas confirmações.
  const candidatos = [];
  alunos.forEach(a => {
    const ddAluno = _sgeDiscsResultado(a);
    const discsNeg = [];
    if (a.classe==='9' || a.classe==='EJA2') {
      if (calcSit(a,notasMap,S.ano) !== 'Recurso') return;
      ddAluno.forEach(d => {
        const n=getN_map(notasMap,a.id,d,S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const mark=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,true);
        if(mark===null || mark===undefined || Number(mark)<9.5) discsNeg.push(d);
      });
    } else {
      let neg=0, sem=0;
      ddAluno.forEach(d => {
        const n=getN_map(notasMap,a.id,d,S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const notaOficial=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,false);
        if(notaOficial===null){sem++;neg++;discsNeg.push(d);return;}
        if(Number(notaOficial)<10){neg++;discsNeg.push(d);}
      });
      if(sem>=ddAluno.length || neg===0 || neg>3) return;
    }
    if (!discsNeg.length) return;
    candidatos.push({a,neg:discsNeg.length,discsNeg});
  });

  // Popular dropdown de disciplinas filtrado pelo nº de negativas seleccionado
  const discSel = document.getElementById('cn-disc');
  if (discSel) {
    // Usar só candidatos com o nº de negativas seleccionado para popular as disciplinas
    const baseParaDiscs = filtNeg ? candidatos.filter(({neg}) => neg === parseInt(filtNeg)) : candidatos;
    const discsComNeg = new Set();
    baseParaDiscs.forEach(({discsNeg}) => discsNeg.forEach(d => discsComNeg.add(d)));
    const prevVal = discSel.value;
    discSel.innerHTML = '<option value="">Todas</option>';
    dd.filter(d => discsComNeg.has(d)).forEach(d => {
      const o = document.createElement('option');
      o.value = d; o.textContent = d;
      if (d === prevVal) o.selected = true;
      discSel.appendChild(o);
    });
    if (prevVal && !discsComNeg.has(prevVal)) discSel.value = '';
  }

  // Ler sempre o estado persistido antes de qualquer saída antecipada.
  // Depois da aprovação oficial, os alunos votados deixam de ser candidatos;
  // a acta tem, ainda assim, de continuar acessível para consulta/impressão.
  const _estadoCN = await _sgeCarregarEstadoConselho(S.ano, c, t);
  const _actaKey = window._sgeProjectStorageKey('cn_acta')+'_'+S.ano+'_'+c+'_'+t;
  let _actaSalva = _estadoCN.acta || _estadoCN.draft || {};
  if (!Object.keys(_actaSalva).length) {
    try { const _raw=localStorage.getItem(_actaKey); if(_raw) _actaSalva=JSON.parse(_raw); } catch(e){}
  }
  const _vKey = S.ano+'_'+c+'_'+t;
  if (!window._cnVotos) window._cnVotos = {};
  window._cnVotos[_vKey] = _actaSalva.votos || {};
  if (!window._cnEstado) window._cnEstado = {};
  window._cnEstado[_vKey] = _actaSalva;

  // Guardar a lista integral antes dos filtros; a acta não pode depender
  // do filtro visual activo no momento da conclusão/impressão.
  if (!window._cnListaAtual) window._cnListaAtual = {};
  window._cnListaAtual[_vKey] = candidatos;

  // Aplicar filtros adicionais
  let lista = candidatos;
  if (filtNeg) lista = lista.filter(({neg}) => neg === parseInt(filtNeg));
  if (filtDisc) lista = lista.filter(({discsNeg}) => discsNeg.includes(filtDisc));

  if(!lista.length){
    const temActaOuRascunho = Object.keys(_actaSalva).length > 0;
    if (temActaOuRascunho) {
      cont.innerHTML='<div class="card" style="background:#fff;color:#111;border:1px solid #ddd;padding:14px;border-radius:10px">'
        +'<div style="font-weight:700;margin-bottom:8px">📄 Acta do Conselho de Notas</div>'
        +'<div style="font-size:12px;color:#555;margin-bottom:10px">'+((_actaSalva.estado==='concluido'||_actaSalva.status==='concluido'||_actaSalva.concluidoEm)?'🔒 Conselho concluído — decisões oficiais confirmadas.':'Rascunho de votação recuperado do Supabase.')+'</div>'
        +'<pre id="cn-acta-salva-sem-candidatos" style="white-space:pre-wrap;font:12px/1.8 Arial,sans-serif;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;color:#111"></pre>'
        +'<button class="btn btn-p btn-sm" id="btn-print-acta-cn-vazia" style="margin-top:10px">🖨️ Imprimir Acta</button>'
        +'</div>';
      const actaTexto = _sgeTextoActaVisivel(_actaSalva,candidatos,c,t,S.ano,isExame);
      const previewSem = document.getElementById('cn-acta-salva-sem-candidatos');
      if (previewSem) previewSem.textContent = actaTexto;
      const btnSem = document.getElementById('btn-print-acta-cn-vazia');
      if (btnSem) btnSem.addEventListener('click',()=>_imprimirActaCN(c,t,candidatos,isExame));
    } else {
      cont.innerHTML='<div class="empty"><div class="empty-ico">✅</div><h3>Nenhum aluno para este filtro</h3><p>Ajuste os filtros ou todos têm mais de 3 negativas.</p></div>';
    }
    return;
  }

  // Construir cabeçalho igual à Pauta Geral
  let thDisc='<th rowspan="2" style="text-align:center;border:1px solid #999;background:#e5e7eb;font-size:'+_pgFs+';padding:5px 3px">#</th>'
    +'<th rowspan="2" style="border:1px solid #999;background:#e5e7eb;font-size:'+_pgFs+';padding:5px 6px;min-width:140px">NOME DO ALUNO</th>';
  let thSub='';
  dd.forEach(d=>{
    const abbr=d.replace('Língua ','L.').replace('Ed. Física','Ed. Fís.').replace('E.M.C','EMC').replace('E.V.P','EVP').replace('Ed. Laboral','E.Lab.').replace('Matemática','Mat.').replace('Biologia','Bio.').replace('Química','Quím.').replace('Geografia','Geog.').replace('História','Hist.').replace('Física','Fís.').replace('Portuguesa','Port.').replace('Inglesa','Ingl.').replace('Francesa','Franc.');
    thDisc+='<th colspan="4" style="text-align:center;border:1px solid #999;background:#dbeafe;font-size:'+_pgFs+';padding:3px 2px;white-space:nowrap">'+abbr+'</th>';
    if(isExame){
      thSub+='<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MFD</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#fef9c3;font-size:'+_pgFs+';padding:2px;width:28px">NE</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#d1fae5;font-size:'+_pgFs+';padding:2px;width:32px;font-weight:bold">MT</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#fce7f3;font-size:'+_pgFs+';padding:2px;width:28px">REC</th>';
    } else {
      thSub+='<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MT1</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MT2</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MT3</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#dbeafe;font-size:'+_pgFs+';padding:2px;width:32px;font-weight:bold">MFD</th>';
    }
  });
  thDisc+='<th rowspan="2" style="text-align:center;border:1px solid #999;background:#d1fae5;font-size:'+_pgFs+';padding:5px 3px;width:40px">MED.<br><span style="font-size:7px;font-weight:normal">(÷'+(isEJAClass?11:12)+')</span></th>'
    +'<th rowspan="2" style="text-align:center;border:1px solid #999;background:#e5e7eb;font-size:'+_pgFs+';padding:5px 3px;min-width:70px">SITUAÇÃO</th>'
    +'<th rowspan="2" style="text-align:center;border:1px solid #999;background:#fef9c3;font-size:'+_pgFs+';padding:5px 3px;min-width:60px">NEG.</th>';

  let rows='';
  lista.forEach(({a, neg, discsNeg}, idx) => {
    let cellsHtml='';
    if(isExame){
      dd.forEach(d=>{
        const n=getN_map(notasMap,a.id,d,S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const ne=n.ne, rec=n.rec;
        const mt_calc=_sgeNotaFinalOficial(a,d,{...n,rec:null},S.ano,mfd,true);
        const markEfect=(rec!==null&&rec!==undefined&&rec!=='')?Math.round(Number(rec)):mt_calc;
        const isNegDisc=markEfect===null||markEfect===undefined||Number(markEfect)<9.5;
        const mfdClr=(mfd===null||Math.round(mfd||0)<10)?'#dc2626':'#1d4ed8';
        const mtClr=(markEfect===null||markEfect===undefined||Number(markEfect)<9.5)?'#dc2626':'#15803d';
        cellsHtml+='<td style="text-align:center;border:1px solid '+(isNegDisc?'#fca5a5':'#ddd')+';font-size:8px;padding:2px;background:'+(isNegDisc?'#fee2e2':'')+';color:'+mfdClr+'">'+(mfd!=null?Math.round(mfd):'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+(ne!=null?(ne<10?'#dc2626':'#b45309'):'#555')+'">'+(ne!=null?parseFloat(ne).toFixed(2):'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ccc;font-size:9px;font-weight:bold;padding:2px;background:'+(mt_calc!==null&&Math.round(mt_calc)>=10?'#f0fdf4':'#fee2e2')+';color:'+mtClr+'">'+(mt_calc!=null?Math.round(mt_calc):'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ccc;font-size:8px;font-weight:bold;padding:2px;background:'+(rec!==null?'#fdf4ff':'#f9f9f9')+';color:'+(rec!==null&&rec<10?'#dc2626':'#9333ea')+'">'+(rec!=null?parseFloat(rec).toFixed(2):'-')+'</td>';
      });
    } else {
      dd.forEach(d=>{
        const n=getN_map(notasMap,a.id,d,S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const notaOficial=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,false);
        const isNegDisc=discsNeg.includes(d);
        const negD=notaOficial===null||(notaOficial!==null&&Number(notaOficial)<10);
        const clrMfd=(negD)?'#dc2626':'#1d4ed8';
        const t1=n.mt1!=null?parseFloat(n.mt1).toFixed(2):''; const t2=n.mt2!=null?parseFloat(n.mt2).toFixed(2):''; const t3=n.mt3!=null?parseFloat(n.mt3).toFixed(2):'';
        cellsHtml+='<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+(n.mt1!=null?(n.mt1<10?'#dc2626':'#1d4ed8'):'#555')+'">'+(t1||'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+(n.mt2!=null?(n.mt2<10?'#dc2626':'#1d4ed8'):'#555')+'">'+(t2||'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+(n.mt3!=null?(n.mt3<10?'#dc2626':'#1d4ed8'):'#555')+'">'+(t3||'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ccc;font-size:9px;font-weight:bold;padding:2px;background:'+(isNegDisc?'#fee2e2':'#f0fdf4')+';color:'+clrMfd+'">'+(notaOficial!=null?Math.round(notaOficial):'-')+'</td>';
      });
    }
    const media=calcMediaGeral(a,notasMap,S.ano).toFixed(2);
    const mediaClr=parseFloat(media)<10?'#dc2626':'#1d4ed8';
    const sit=isExame?'Recurso':'Não Transita';
    const rowBg=idx%2===0?'#fff':'#f8fafc';
    const discsNegJson = encodeURIComponent(JSON.stringify(discsNeg));
    const notasNegJson = encodeURIComponent(JSON.stringify(
      discsNeg.reduce((acc,d)=>{
        const n2=getN_map(notasMap,a.id,d,S.ano);
        const mfd2=calcMFD(n2.mt1,n2.mt2,n2.mt3);
        const mark2=_sgeNotaFinalOficial(a,d,n2,S.ano,mfd2,isExame);
        acc[d]=mark2!==null&&mark2!==undefined?Math.round(mark2):0; return acc;
      },{})
    ));
    rows+='<tr style="background:'+rowBg+'" id="cn-row-'+a.id+'">'
      +'<td style="text-align:center;border:1px solid #ddd;font-size:'+_pgFs+';padding:3px;color:#666">'+(idx+1)+'</td>'
      +'<td style="border:1px solid #ddd;font-size:'+_pgFsS+';font-weight:600;padding:3px 5px;color:#111">'
        +a.nome
        +'<button class="btn-cn-votado no-print" data-aid="'+a.id+'" data-nome="'+escAttr(a.nome)+'" data-discs="'+discsNegJson+'" data-notas="'+notasNegJson+'" style="margin-left:8px;font-size:10px;padding:2px 8px;background:#2563eb;color:#fff;border:none;border-radius:4px;cursor:pointer;vertical-align:middle">🗳️ Votado</button>'
      +'</td>'
      +cellsHtml
      +'<td style="text-align:center;border:1px solid #ccc;font-size:10px;font-weight:bold;padding:3px;background:#ecfdf5;color:'+mediaClr+'">'+media+'</td>'
      +'<td style="text-align:center;border:1px solid #ccc;font-size:9px;font-weight:bold;padding:3px;color:#dc2626">'+sit+'</td>'
      +'<td style="text-align:center;border:1px solid #ccc;font-size:11px;font-weight:800;padding:3px;background:#fef9c3;color:#92400e">'+neg+'</td>'
      +'</tr>';
  });

  // Manter a lista integral para actas/exportações, independentemente dos filtros visuais.
  if (!window._cnListaAtual) window._cnListaAtual = {};
  window._cnListaAtual[S.ano+'_'+c+'_'+t] = candidatos;

  cont.innerHTML='<div id="cn-print-area" class="print-zone">'
    +gerarCab(false,'pautageral', { classe:c, turma:t, periodo:dt&&dt.periodo?dt.periodo:'', sala:dt&&dt.sala?dt.sala:'', dirTurma:dtN })
    +'<div style="background:white;color:#111;padding:10px 10px 4px 10px;border-radius:10px;border:1px solid #ddd">'
    +'<div style="text-align:center;font-weight:bold;font-size:14px;margin-bottom:4px;letter-spacing:1px;color:#111">PAUTA DO CONSELHO DE NOTAS — Ano Lectivo '+S.ano+'</div>'
    +'<div style="text-align:center;font-size:11px;color:#666;margin-bottom:8px">Alunos com 1 a 3 disciplinas negativas · Total: '+lista.length+' aluno(s)</div>'
    +'<div style="overflow-x:auto">'
    +'<table id="cn-main-table" style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif">'
    +'<thead><tr>'+thDisc+'</tr><tr>'+thSub+'</tr></thead>'
    +'<tbody>'+rows+'</tbody>'
    +'</table></div>'
    +gerarSigs('pautageral')
    +'</div>'
    +'</div>'
    // Secção Acta (fora do print-area da pauta, tem o seu próprio print)
    +'<div id="cn-acta-section" style="margin-top:14px;background:#fff;border:1px solid #ddd;border-radius:10px;padding:14px">'
    +'<div style="font-size:13px;font-weight:700;color:#111;margin-bottom:10px">📄 Acta do Conselho de Notas</div>'
    +'<div id="cn-acta-preview" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;font-family:Arial,sans-serif;font-size:12px;color:#111;min-height:80px;line-height:1.8;white-space:pre-wrap">'
    +(Object.keys(_actaSalva).length?_sgeTextoActaVisivel(_actaSalva,candidatos,c,t,S.ano,isExame):'<span style="color:#aaa">A acta será gerada automaticamente após marcar os alunos como "Votado" e clicar em "Concluir Conselho".</span>')
    +'</div>'
    +'<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap" class="no-print">'
    +'<button class="btn btn-p btn-sm" id="btn-print-acta-cn">🖨️ Imprimir Acta</button>'
    +'</div>'
    +'</div>';

  // Restaurar estado visual dos botões votado
  Object.keys(window._cnVotos[_vKey]).forEach(aid => {
    const btn = cont.querySelector('.btn-cn-votado[data-aid="'+aid+'"]');
    if (btn) { btn.style.background='#16a34a'; btn.textContent='✅ Votado'; }
  });

  // Handler botões Votado. Actas concluídas ficam bloqueadas.
  const _cnFechado = _actaSalva.estado === 'concluido' || _actaSalva.status === 'concluido' || !!_actaSalva.concluidoEm;
  cont.querySelectorAll('.btn-cn-votado').forEach(btn => {
    btn.disabled = _cnFechado;
    if (_cnFechado) { btn.title = 'Conselho concluído; votação bloqueada.'; btn.style.opacity = '.55'; }
    btn.addEventListener('click', () => {
      if (_cnFechado) return;
      const aid = btn.dataset.aid;
      const nome = btn.dataset.nome;
      const discsNeg = JSON.parse(decodeURIComponent(btn.dataset.discs));
      const notasNeg = JSON.parse(decodeURIComponent(btn.dataset.notas));
      _abrirModalVotado(aid, nome, discsNeg, notasNeg, _vKey, c, t, lista, isExame);
    });
  });

  // Botão imprimir acta
  const btnPrintActa = document.getElementById('btn-print-acta-cn');
  if (btnPrintActa) btnPrintActa.addEventListener('click', () => {
    _imprimirActaCN(c, t, lista, isExame);
  });

  // Botões admin (Concluir / Exportar)
  const btnConcluir = document.getElementById('btn-concluir-conselho');
  const btnExportar = document.getElementById('btn-exportar-actas');
  if (currentUser && currentUser.role === 'admin') {
    if (btnConcluir) {
      btnConcluir.style.display='';
      btnConcluir.disabled = _cnFechado;
      btnConcluir.textContent = _cnFechado ? '🔒 Conselho concluído' : 'Concluir Conselho';
      btnConcluir.onclick = () => { if (!_cnFechado) _concluirConselho(c, t, lista, isExame); };
    }
    if (btnExportar) { btnExportar.style.display=''; btnExportar.onclick = _abrirModalExportarActas; }
  }
}

// ── Modal "Votado" ──────────────────────────────────────────────────────────
function _abrirModalVotado(aid, nome, discsNeg, notasNeg, vKey, c, t, lista, isExame) {
  const ex = document.getElementById('mo-cn-votado'); if(ex) ex.remove();
  const votos = window._cnVotos[vKey] || {};
  const jaVotado = votos[aid] || null;

  let checkboxes = discsNeg.map(d => {
    const nota = notasNeg[d] || 0;
    const pts = 10 - nota;
    const checked = jaVotado && jaVotado.discsVotadas && jaVotado.discsVotadas.includes(d);
    return '<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:4px;cursor:pointer">'
      +'<input type="checkbox" class="cv-disc-chk" data-disc="'+escAttr(d)+'" data-pts="'+pts+'" '+(checked?'checked':'')+' style="width:16px;height:16px">'
      +'<span style="font-size:13px;flex:1">'+d+'</span>'
      +'<span style="font-size:11px;color:#666">Nota: <strong>'+nota+'</strong> → Votar <strong style="color:#2563eb">+'+pts+' pts</strong> (para 10)</span>'
      +'</label>';
  }).join('');

  const mo = document.createElement('div');
  mo.id = 'mo-cn-votado';
  mo.className = 'mo';
  mo.style.cssText = 'display:flex;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.55);z-index:9999;align-items:center;justify-content:center';
  mo.innerHTML = '<div style="background:var(--bg1,#fff);border-radius:12px;padding:20px;max-width:480px;width:90%;color:var(--tx1,#111);box-shadow:0 8px 32px rgba(0,0,0,.25)">'
    +'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">'
    +'<div style="font-size:15px;font-weight:700">🗳️ Votação — '+nome+'</div>'
    +'<button onclick="document.getElementById(\'mo-cn-votado\').remove()" style="background:none;border:none;font-size:18px;cursor:pointer;color:#666">✕</button>'
    +'</div>'
    +'<div style="font-size:12px;color:#555;margin-bottom:10px">Seleccione as disciplinas em que o aluno foi votado para aprovação:</div>'
    +checkboxes
    +'<div style="margin-top:14px;padding:10px;background:#eff6ff;border-radius:8px;font-size:12px;color:#1d4ed8" id="cv-resumo">Seleccione as disciplinas acima.</div>'
    +'<div style="display:flex;gap:8px;margin-top:14px;justify-content:flex-end">'
    +(jaVotado?'<button id="cv-btn-remover" style="padding:8px 14px;background:#ef4444;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px">🗑️ Remover Voto</button>':'' )
    +'<button style="padding:8px 14px;background:#ddd;color:#333;border:none;border-radius:6px;cursor:pointer;font-size:13px" onclick="document.getElementById(\'mo-cn-votado\').remove()">Cancelar</button>'
    +'<button id="cv-btn-concluir" style="padding:8px 18px;background:#2563eb;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600">✅ Concluir</button>'
    +'</div>'
    +'</div>';
  document.body.appendChild(mo);

  function _atualizarResumo() {
    const sel = [...mo.querySelectorAll('.cv-disc-chk:checked')];
    const totalPts = sel.reduce((s,i)=>s+parseInt(i.dataset.pts),0);
    const resEl = document.getElementById('cv-resumo');
    if (sel.length===0) { resEl.textContent='Seleccione as disciplinas acima.'; return; }
    const disc_str = sel.map(i=>i.dataset.disc+' (+'+i.dataset.pts+' pts)').join(', ');
    const naoVotadas = discsNeg.filter(d=>!sel.find(i=>i.dataset.disc===d));
    resEl.innerHTML = '<strong>Votado em:</strong> '+disc_str+'<br>'
      +(naoVotadas.length?'<span style="color:#dc2626"><strong>Vai a recurso em:</strong> '+naoVotadas.join(', ')+'</span>':'<span style="color:#16a34a"><strong>Situação:</strong> Apto/a</span>');
  }
  mo.querySelectorAll('.cv-disc-chk').forEach(i=>i.addEventListener('change',_atualizarResumo));
  _atualizarResumo();

  const btnRem = document.getElementById('cv-btn-remover');
  if (btnRem) btnRem.addEventListener('click', async () => {
    btnRem.disabled = true;
    try {
      const salvo = await _sgeGuardarVotoConselho(S.ano, c, t, aid, null);
      window._cnVotos[vKey] = salvo.votos || {};
      window._cnEstado = window._cnEstado || {};
      window._cnEstado[vKey] = salvo;
      mo.remove();
      _atualizarActaPreview(vKey, c, t, lista, isExame);
      const row = document.getElementById('cn-row-'+aid);
      if (row) { const b=row.querySelector('.btn-cn-votado'); if(b){b.style.background='#2563eb';b.textContent='🗳️ Votado';} }
      if(typeof toast==='function') toast('Voto removido e confirmado no Supabase.','info');
    } catch (error) {
      btnRem.disabled = false;
      console.error('[Conselho] Falha ao remover voto:', error);
      if(typeof toast==='function') toast('Não foi possível remover o voto: '+(error.message||error),'error',6000);
    }
  });

  const btnSalvarVoto = document.getElementById('cv-btn-concluir');
  btnSalvarVoto.addEventListener('click', async () => {
    const sel = [...mo.querySelectorAll('.cv-disc-chk:checked')];
    if (sel.length===0) { if(typeof toast==='function') toast('Seleccione pelo menos uma disciplina.','error'); return; }
    const discsVotadas = sel.map(i=>i.dataset.disc);
    const pontosVotados = sel.reduce((acc,i)=>{ acc[i.dataset.disc]=parseInt(i.dataset.pts); return acc; },{});
    const naoVotadas = discsNeg.filter(d=>!discsVotadas.includes(d));
    const situacao = naoVotadas.length===0 ? 'Apto/a' : 'Recurso';
    const voto = { nome, discsVotadas, pontosVotados, naoVotadas, situacao, notasNeg };
    btnSalvarVoto.disabled = true;
    btnSalvarVoto.textContent = 'A guardar...';
    try {
      const salvo = await _sgeGuardarVotoConselho(S.ano, c, t, aid, voto);
      window._cnVotos[vKey] = salvo.votos || {};
      window._cnEstado = window._cnEstado || {};
      window._cnEstado[vKey] = salvo;
      mo.remove();
      const row = document.getElementById('cn-row-'+aid);
      if (row) { const b=row.querySelector('.btn-cn-votado'); if(b){b.style.background='#16a34a';b.textContent='✅ Votado';} }
      _atualizarActaPreview(vKey, c, t, lista, isExame);
      if(typeof toast==='function') toast('Voto de '+nome+' gravado e confirmado no Supabase.','success',4500);
    } catch (error) {
      btnSalvarVoto.disabled = false;
      btnSalvarVoto.textContent = '✅ Tentar novamente';
      console.error('[Conselho] Falha ao persistir voto:', error);
      if(typeof toast==='function') toast('Voto não foi registado. O servidor não confirmou a gravação: '+(error.message||error),'error',7000);
    }
  });
}

function _atualizarActaPreview(vKey, c, t, lista, isExame) {
  const preview = document.getElementById('cn-acta-preview');
  if (!preview) return;
  const votos = window._cnVotos[vKey]||{};
  if (!Object.keys(votos).length) {
    preview.innerHTML='<span style="color:#aaa">A acta será gerada automaticamente após marcar os alunos como "Votado" e clicar em "Concluir Conselho".</span>';
    return;
  }
  const listaCompleta = window._cnListaAtual&&window._cnListaAtual[vKey] || lista;
  preview.textContent = _gerarTextoActa({votos}, listaCompleta, c, t, S.ano, isExame);
}

function _sgeTextoActaVisivel(actaData, lista, c, t, ano, isExame) {
  const concluida = actaData && (
    actaData.estado === 'concluido' ||
    actaData.status === 'concluido' ||
    !!actaData.concluidoEm
  );
  if (concluida && typeof actaData.texto === 'string' && actaData.texto.trim()) {
    return actaData.texto;
  }
  return _gerarTextoActa(actaData || {}, lista || [], c, t, ano, isExame);
}

function _gerarTextoActa(actaData, lista, c, t, ano, isExame) {
  const votos = actaData.votos || actaData || {};
  const escola = S.escola || '';
  const dt = (S.directores||[]).find(x=>x.classe===c&&x.turma===t);
  const dtN = dt?dt.nome:'___________________';
  const linhas = [];
  linhas.push('ACTA DO CONSELHO DE NOTAS');
  linhas.push(escola);
  linhas.push('Ano Lectivo: '+ano+' · Classe: '+cls(c)+' · Turma: '+t);
  linhas.push('');
  linhas.push('Aos _____ dias do mês de _____________ de _________, reuniu o Conselho de Notas da turma acima identificada.');
  linhas.push('');
  linhas.push('ALUNOS VOTADOS:');
  const aidsVotados = Object.keys(votos);
  if (aidsVotados.length===0) { linhas.push('  (nenhum)'); }
  else {
    aidsVotados.forEach(aid => {
      const v = votos[aid];
      linhas.push('');
      linhas.push('  Aluno/a: '+v.nome);
      v.discsVotadas.forEach(d => {
        const pts = v.pontosVotados[d]||0;
        linhas.push('    '+d+': +'+(pts)+' pontos votados (nota: '+(v.notasNeg&&v.notasNeg[d]||'?')+' → 10 valores)');
      });
      if (v.naoVotadas && v.naoVotadas.length) {
        v.naoVotadas.forEach(d => linhas.push('    '+d+': Recurso'));
      }
      linhas.push('  Situação: '+v.situacao);
    });
  }
  linhas.push('');
  linhas.push('ALUNOS NÃO VOTADOS (Reprovados):');
  const reprovados = lista.filter(({a})=>!votos[a.id]);
  if (reprovados.length===0) { linhas.push('  (nenhum)'); }
  else { reprovados.forEach(({a,discsNeg})=>linhas.push('  '+a.nome+' — Negativas em: '+discsNeg.join(', '))); }
  linhas.push('');
  linhas.push('O Director(a) de Turma: '+dtN);
  return linhas.join('\n');
}

async function _concluirConselho(c, t, lista, isExame) {
  if (!currentUser || currentUser.role !== 'admin') {
    if(typeof toast==='function') toast('Apenas o administrador pode concluir o Conselho.','error');
    return;
  }
  const vKey = S.ano+'_'+c+'_'+t;
  const preview = document.getElementById('cn-acta-preview');
  const btn = document.getElementById('btn-concluir-conselho');
  let actaConfirmada = null;
  if (btn) { btn.disabled = true; btn.textContent = 'A concluir e validar...'; }
  try {
    // A acta é preparada a partir da versão mais recente lida directamente
    // do Supabase. A RPC compara este snapshot sob lock antes de gravar.
    const estadoAtual = await _sgeCarregarEstadoConselho(S.ano,c,t,true);
    if (estadoAtual.acta && (estadoAtual.acta.estado==='concluido' || estadoAtual.acta.status==='concluido' || estadoAtual.acta.concluidoEm)) {
      throw new Error('Este Conselho já foi concluído noutro dispositivo. Actualize a página para consultar a acta.');
    }
    if (!estadoAtual.draft || !estadoAtual.draft.votos) {
      throw new Error('Não existe um rascunho de votos confirmado no Supabase.');
    }
    const votos = estadoAtual.draft.votos;
    if (!window._cnVotos) window._cnVotos = {};
    window._cnVotos[vKey] = votos;
    const listaCompleta = window._cnListaAtual&&window._cnListaAtual[vKey] || lista;
    const texto = _gerarTextoActa({votos}, listaCompleta, c, t, S.ano, isExame);
    // Uma única RPC grava as decisões, regista as notas originais/oficiais,
    // guarda a acta e fecha o rascunho na mesma transacção PostgreSQL.
    const acObj = await _sgeConselhoRpc('sge_conselho_concluir', {
      p_ano: String(S.ano),
      p_classe: String(c),
      p_turma: String(t),
      p_texto: texto,
      p_votos_esperados: votos
    });
    if (!acObj || acObj.status !== 'concluido' || !Array.isArray(acObj.decisoes)) {
      throw new Error('O servidor não confirmou a conclusão integral da acta e das decisões.');
    }
    // A partir daqui a transacção PostgreSQL já foi confirmada.
    actaConfirmada = acObj;
    await _sgeIntegrarDecisoesActaLocal(S.ano,acObj.decisoes);
    const cfgObj = { ...acObj, id: '__acta_' + acObj.id };
    const anterior = window.__SGE_SUPPRESS_AUTO_SYNC;
    window.__SGE_SUPPRESS_AUTO_SYNC = true;
    try {
      try { await dbPut('cfg', cfgObj); }
      catch(cacheError) {
        console.warn('[Conselho] Acta confirmada no Supabase; cache local não actualizada:',cacheError);
      }
    } finally { window.__SGE_SUPPRESS_AUTO_SYNC = anterior || false; }
    if (preview) preview.textContent = acObj.texto || texto;
    if (!window._cnEstado) window._cnEstado = {};
    window._cnEstado[vKey] = acObj;
    try { localStorage.setItem(window._sgeProjectStorageKey('cn_acta')+'_'+S.ano+'_'+c+'_'+t, JSON.stringify(acObj)); } catch(e){}
    if (btn) { btn.textContent = '🔒 Conselho concluído'; btn.disabled = true; }
    document.querySelectorAll('#cn-container .btn-cn-votado').forEach(b => { b.disabled = true; b.style.opacity = '.55'; });
    if(typeof toast==='function') toast('Conselho concluído. Acta e '+acObj.totalDisciplinasAprovadas+' decisão(ões) confirmadas no Supabase.','success',6000);
  } catch (error) {
    console.error('[Conselho] Falha ao finalizar a interface do Conselho:', error);
    if (actaConfirmada) {
      // Nunca afirmar que a transacção falhou depois de o Supabase a confirmar.
      if (btn) { btn.disabled = true; btn.textContent = '🔒 Conselho concluído'; }
      if (preview) preview.textContent = actaConfirmada.texto || '';
      if (!window._cnEstado) window._cnEstado = {};
      window._cnEstado[vKey] = actaConfirmada;
      if(typeof toast==='function') toast('Acta e decisões confirmadas no Supabase. Houve apenas uma falha ao actualizar a interface/cache local: '+(error.message||error),'warning',8000);
    } else {
      if (btn) { btn.disabled = false; btn.textContent = 'Concluir Conselho'; }
      if(typeof toast==='function') toast('O Conselho NÃO foi concluído. Nenhuma decisão foi confirmada: '+(error.message||error),'error',8000);
    }
  }
}

function _imprimirActaCN(c, t, lista, isExame) {
  const vKey = S.ano+'_'+c+'_'+t;
  const votos = window._cnVotos&&window._cnVotos[vKey]||{};
  const actaSalva = window._cnEstado&&window._cnEstado[vKey]||{};
  const listaCompleta = window._cnListaAtual&&window._cnListaAtual[vKey] || lista;
  const texto = _sgeTextoActaVisivel({ ...actaSalva, votos }, listaCompleta, c, t, S.ano, isExame);
  const dt = (S.directores||[]).find(x=>x.classe===c&&x.turma===t);
  const dtN = dt?dt.nome:'___________________';
  const escola = S.escola || '';
  _abrirJanelaActaPDF(c, t, texto, dtN, escola);
}

function _abrirJanelaActaPDF(c, t, texto, dtN, escola) {
  const win = window.open('','_blank');
  if (!win) return;
  const linhas = texto.split('\n');
  // Separar secções para formatar como o modelo da imagem
  const dt_str = (S.directores||[]).find(x=>x.classe===c&&x.turma===t);
  const periodo = dt_str&&dt_str.periodo||'';
  // cab disponível se necessário: gerarCab(false,'pautageral',{classe:c,turma:t,periodo,dirTurma:dtN})
  // Construir tabela de votados
  const votos = window._cnVotos&&window._cnVotos[S.ano+'_'+c+'_'+t]||{};
  let tabelaVotados='', tabelaReprovados='';
  let nrActa=1;
  Object.values(votos).forEach((v,i) => {
    const totalDiscs = v.discsVotadas.length + (v.naoVotadas?v.naoVotadas.length:0);
    v.discsVotadas.forEach((d,di) => {
      const pts = v.pontosVotados[d]||0;
      const notaOrig = v.notasNeg&&v.notasNeg[d]||'?';
      tabelaVotados += '<tr>'
        +(di===0?'<td rowspan="'+totalDiscs+'" style="border:1px solid #ccc;padding:4px 8px;font-weight:600;vertical-align:middle">'+(i+1)+'</td>'
            +'<td rowspan="'+totalDiscs+'" style="border:1px solid #ccc;padding:4px 8px;font-weight:600;vertical-align:middle">'+v.nome+'</td>':'')
        +'<td style="border:1px solid #ccc;padding:4px 8px">'+d+'</td>'
        +'<td style="border:1px solid #ccc;padding:4px 8px;text-align:center">'+notaOrig+'</td>'
        +'<td style="border:1px solid #ccc;padding:4px 8px;text-align:center;color:#2563eb;font-weight:700">+'+pts+'</td>'
        +(di===0?'<td rowspan="'+totalDiscs+'" style="border:1px solid #ccc;padding:4px 8px;text-align:center;font-weight:700;color:'+(v.situacao==='Apto/a'?'#16a34a':'#dc2626')+';vertical-align:middle">'+v.situacao+'</td>':'')
        +'</tr>';
    });
    if (v.naoVotadas) v.naoVotadas.forEach((d,di) => {
      const notaOrig = v.notasNeg&&v.notasNeg[d]||'?';
      tabelaVotados += '<tr>'
        +(di===0&&v.discsVotadas.length===0?'<td rowspan="'+(v.naoVotadas.length)+'" style="border:1px solid #ccc;padding:4px 8px;font-weight:600;vertical-align:middle">'+(i+1)+'</td>'
            +'<td rowspan="'+(v.naoVotadas.length)+'" style="border:1px solid #ccc;padding:4px 8px;font-weight:600;vertical-align:middle">'+v.nome+'</td>':'')
        +'<td style="border:1px solid #ccc;padding:4px 8px;color:#dc2626">'+d+' (Recurso)</td>'
        +'<td style="border:1px solid #ccc;padding:4px 8px;text-align:center">'+notaOrig+'</td>'
        +'<td style="border:1px solid #ccc;padding:4px 8px;text-align:center;color:#dc2626">—</td>'
        +'</tr>';
    });
  });
  // Reprovados
  const _lista2 = window._cnListaAtual&&window._cnListaAtual[S.ano+'_'+c+'_'+t]||[];
  _lista2.filter(({a})=>!votos[a.id]).forEach(({a,discsNeg},i)=>{
    tabelaReprovados += '<tr><td style="border:1px solid #ccc;padding:4px 8px">'+(i+1)+'</td><td style="border:1px solid #ccc;padding:4px 8px;font-weight:600">'+a.nome+'</td><td colspan="4" style="border:1px solid #ccc;padding:4px 8px;color:#dc2626">'+discsNeg.join(', ')+'</td></tr>';
  });

  const _actaInsigniaHtml = S.insignia ? `<img src="${S.insignia}" style="height:65px;display:block;margin:0 auto 8px;object-fit:contain">` : '';
  const _nomeEscolaActa = S.escola || '';
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Acta do Conselho</title>
<style>
  body{font-family:Arial,sans-serif;padding:20mm;color:#111;font-size:11pt}
  h2{text-align:center;font-size:14pt;margin:10px 0 6px;letter-spacing:1px;font-weight:800}
  h3{font-size:12pt;margin:10px 0 4px}
  table{width:100%;border-collapse:collapse;margin-bottom:12px;font-size:10pt}
  th{background:#e5e7eb;border:1px solid #ccc;padding:5px 8px;text-align:center}
  td{border:1px solid #ccc;padding:4px 8px}
  /* Cabeçalho: VISTO em posição absoluta, cabeçalho institucional sempre centrado */
  .cab-wrapper{position:relative;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:14px}
  .visto-cab{position:absolute;left:0;top:0;width:155px;font-family:Arial,sans-serif;color:#111;text-align:center}
  .visto-cab .vt{font-size:9pt;font-weight:700;letter-spacing:2px;margin-bottom:5px}
  .visto-cab .vc{font-size:8pt;margin-bottom:24px;line-height:1.4}
  .visto-cab .vl{border-top:1px solid #333;width:100%}
  .cab-inner{text-align:center}
  .cab-inner p{font-size:10.5pt;font-weight:700;line-height:1.8;text-transform:uppercase;margin:0}
  .cab-inner .en{font-size:11.5pt;font-weight:800;margin-top:4px}
  /* Rodapé: data à esq alinhada com título + Conselho à dir */
  .rodape-acta{display:flex;justify-content:space-between;align-items:flex-start;margin-top:40px;font-family:Arial,sans-serif;color:#111;gap:24px}
  .data-col{flex:1;font-size:10pt;color:#333;padding-top:0}
  .conselho-bloco{min-width:240px;text-align:center}
  .conselho-bloco .ct{font-size:10pt;font-weight:700;letter-spacing:1px}
  .conselho-bloco .cl{border-top:1px solid #333;width:100%;margin-top:38px}
  @media print{body{padding:10mm}}
</style>
</head><body>
  <!-- Cabeçalho: VISTO à esquerda + bloco institucional -->
  <div class="cab-wrapper">
    <div class="visto-cab">
      <div class="vt">VISTO</div>
      <div class="vc">O/A Subdirector/a Pedagógico/a</div>
      <div class="vl"></div>
    </div>
    <div class="cab-inner">
      ${_actaInsigniaHtml}
      <p>REPÚBLICA DE ANGOLA</p>
      <p>GOVERNO PROVINCIAL DE BENGUELA</p>
      <p>GABINETE PROVINCIAL DA EDUCAÇÃO</p>
      <p>ADMINISTRAÇÃO MUNICIPAL DA CATUMBELA</p>
      <p class="en">${_nomeEscolaActa}</p>
    </div>
    <!-- Espaço para o VISTO não sobrepor o texto abaixo -->
    <div style="height:70px"></div>
  </div>
  <h2>ACTA DO CONSELHO DE NOTAS Nº ____</h2>
  <div style="text-align:center;font-size:10pt;margin-bottom:10px">
    Ano Lectivo: <strong>${S.ano}</strong> &nbsp;|&nbsp; Classe: <strong>${cls(c)}</strong> &nbsp;|&nbsp; Turma: <strong>${t}</strong> &nbsp;|&nbsp; Período: <strong>${periodo||'___'}</strong>
  </div>
  <p style="font-size:10pt;line-height:1.8">Aos <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u> dias do mês de <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u> de <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u>, reuniu o Conselho de Notas da turma identificada, sob presidência do(a) Director(a) de Turma <strong>${dtN}</strong>, com o objectivo de deliberar sobre a situação escolar dos alunos com negativas.</p>
  <h3>I — ALUNOS VOTADOS PARA APROVAÇÃO</h3>
  ${tabelaVotados ? `<table>
    <thead><tr><th>#</th><th>Nome do Aluno/a</th><th>Disciplina</th><th>Nota</th><th>Pts Votados</th><th>Observação</th></tr></thead>
    <tbody>${tabelaVotados}</tbody>
  </table>` : '<p><em>(Nenhum aluno votado)</em></p>'}
  <h3>II — ALUNOS REPROVADOS (sem votação)</h3>
  ${tabelaReprovados ? `<table>
    <thead><tr><th>#</th><th>Nome do Aluno/a</th><th colspan="4">Disciplinas com Negativa</th></tr></thead>
    <tbody>${tabelaReprovados}</tbody>
  </table>` : '<p><em>(Nenhum aluno reprovado sem votação)</em></p>'}
  <p style="margin-top:16px">Nada mais havendo a tratar, foi encerrada a sessão e lavrada a presente acta, que vai ser assinada pelo(a) Director(a) de Turma e pelos membros presentes.</p>

  <!-- Rodapé: data (esq, mesma linha que título) + O CONSELHO DE NOTAS (dir) -->
  <div class="rodape-acta">
    <div class="data-col">
      ${(()=>{ const l=S.conselhoLocal||"";const d=S.conselhoDia||"";const m=S.conselhoMes||"";const a=S.conselhoAno||"";
        return (l&&d&&m&&a)?(l+", aos "+d+" de "+m+" de "+a+"."):(l||"Catumbela")+", aos "+(d||"_____")+" de "+(m||"_______________")+" de "+(a||"________")+"."; })()}
    </div>
    <div class="conselho-bloco">
      <div class="ct">O CONSELHO DE NOTAS</div>
      <div class="cl"></div>
      <div class="cl"></div>
      <div class="cl"></div>
    </div>
  </div>
</body></html>`);
  win.document.close();
  setTimeout(()=>win.print(),400);
}

// Modal "Exportar Actas" — selecção de turmas
function _abrirModalExportarActas() {
  const ex = document.getElementById('mo-exp-actas'); if(ex) ex.remove();
  // Listar todas as turmas disponíveis
  const turmas = [];
  const anosGrupos = {};
  (async () => {
    const alunos = await getAllAlunosAno(); // OPT-1
    alunos.filter(a=>a.anoLectivo===S.ano).forEach(a=>{ const k=a.classe+'_'+a.turma; if(!anosGrupos[k]) anosGrupos[k]={classe:a.classe,turma:a.turma}; });
    const opts = Object.values(anosGrupos).sort((a,b)=>a.classe.localeCompare(b.classe)||a.turma.localeCompare(b.turma));
    const checks = opts.map(g=>'<label style="display:flex;align-items:center;gap:8px;padding:5px 8px;border:1px solid #ddd;border-radius:6px;margin-bottom:4px;cursor:pointer;background:#f8fafc">'
      +'<input type="checkbox" class="exp-acta-chk" data-cls="'+g.classe+'" data-trm="'+g.turma+'" checked style="width:16px;height:16px">'
      +'<span>'+cls(g.classe)+' — Turma '+g.turma+'</span>'
      +'</label>').join('');
    const mo = document.createElement('div');
    mo.id = 'mo-exp-actas'; mo.className='mo';
    mo.style.cssText='display:flex;position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.55);z-index:9999;align-items:center;justify-content:center';
    mo.innerHTML='<div style="background:var(--bg1,#fff);border-radius:12px;padding:20px;max-width:440px;width:90%;color:var(--tx1,#111);box-shadow:0 8px 32px rgba(0,0,0,.25);max-height:80vh;overflow-y:auto">'
      +'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">'
      +'<div style="font-size:15px;font-weight:700">📄 Exportar Actas</div>'
      +'<button onclick="document.getElementById(\'mo-exp-actas\').remove()" style="background:none;border:none;font-size:18px;cursor:pointer">✕</button>'
      +'</div>'
      +'<div style="font-size:12px;color:#555;margin-bottom:10px">Seleccione as turmas cujas actas quer exportar:</div>'
      +checks
      +'<div style="display:flex;gap:8px;margin-top:14px;justify-content:flex-end">'
      +'<button onclick="document.querySelectorAll(\'.exp-acta-chk\').forEach(c=>c.checked=true)" style="padding:7px 12px;background:#e5e7eb;border:none;border-radius:6px;cursor:pointer;font-size:12px">Selec. Todas</button>'
      +'<button onclick="document.querySelectorAll(\'.exp-acta-chk\').forEach(c=>c.checked=false)" style="padding:7px 12px;background:#e5e7eb;border:none;border-radius:6px;cursor:pointer;font-size:12px">Desmarcar</button>'
      +'<button id="btn-exp-actas-go" style="padding:8px 18px;background:#7c3aed;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600">📄 Exportar PDF</button>'
      +'</div>'
      +'</div>';
    document.body.appendChild(mo);
    document.getElementById('btn-exp-actas-go').addEventListener('click', async () => {
      const sel = [...document.querySelectorAll('.exp-acta-chk:checked')];
      if (!sel.length) { if(typeof toast==='function') toast('Seleccione pelo menos uma turma.','error'); return; }
      mo.remove();
      for (const chk of sel) {
        const cSel=chk.dataset.cls, tSel=chk.dataset.trm;
        // Carregar alunos e notas para esta turma
        const todosA = await getAllAlunosAno(); // OPT-1
        const todasN = await getAllNotasAno(); // OPT-5
        const alunosTurma = window.sgeOrdenarAlunosPorLista(todosA.filter(a=>a.anoLectivo===S.ano&&a.classe===cSel&&a.turma===tSel));
        if (!alunosTurma.length) continue;
        const nMapT = _buildNotasMap(todasN);
        const isExameT=cSel==='9'||cSel==='EJA2';
        const candidatosT=[];
        alunosTurma.forEach(a=>{
          const situacao = calcSit(a,nMapT,S.ano);
          if (situacao !== 'Recurso') return;
          const ddAluno = _sgeDiscsResultado(a);
          const dNeg = [];
          ddAluno.forEach(d=>{
            const n2=getN_map(nMapT,a.id,d,S.ano);
            const mfd2=calcMFD(n2.mt1,n2.mt2,n2.mt3);
            const mark = _sgeNotaFinalOficial(a,d,n2,S.ano,mfd2,true);
            if(mark===null || mark===undefined || Number(mark)<9.5) dNeg.push(d);
          });
          candidatosT.push({a,neg:dNeg.length,discsNeg:dNeg});
        });
        const dtT=(S.directores||[]).find(x=>x.classe===cSel&&x.turma===tSel);
        const dtNT=dtT?dtT.nome:'___________________';
        // As exportações também lêem o estado persistido no Supabase.
        const vKeyT=S.ano+'_'+cSel+'_'+tSel;
        if (!window._cnVotos) window._cnVotos={};
        const estadoT = await _sgeCarregarEstadoConselho(S.ano,cSel,tSel);
        const salvoT = estadoT.acta || estadoT.draft || {};
        window._cnVotos[vKeyT] = salvoT.votos || {};
        if (!window._cnEstado) window._cnEstado={};
        window._cnEstado[vKeyT] = salvoT;
        if(!window._cnListaAtual)window._cnListaAtual={};
        window._cnListaAtual[vKeyT]=candidatosT;
        _abrirJanelaActaPDF(cSel,tSel,_sgeTextoActaVisivel(salvoT,candidatosT,cSel,tSel,S.ano,isExameT),dtNT,S.escola||'');
        await new Promise(r=>setTimeout(r,600));
      }
      if(typeof toast==='function') toast('Actas exportadas!','success');
    });
  })();
}

function imprimirActaConselho(){
  const c=gv('cn-cls'),t=gv('cn-trm');
  _imprimirActaCN(c,t,window._cnListaAtual&&window._cnListaAtual[S.ano+'_'+c+'_'+t]||[],c==='9'||c==='EJA2');
}

// Estado partilhado dos controlos de notas dos alunos desistidos.
window._sgeMostrarNotasDesistidos = window._sgeMostrarNotasDesistidos === true;

function _sgeAlunoDesistidoPorNotas(aluno, disciplinas, notas, ano, usarMapa, trimestre) {
  if (!aluno) return false;
  const tri = Number(trimestre);

  // Na Pauta Trimestral, até quatro disciplinas com MT preenchida
  // classificam o aluno como desistido, independentemente da marcação manual.
  if (Number.isInteger(tri) && tri >= 1 && tri <= 3 && Array.isArray(disciplinas)) {
    let disciplinasComNota = 0;
    for (const disciplina of disciplinas) {
      const nota = usarMapa
        ? getN_map(notas, aluno.id, disciplina, ano)
        : getN(notas, aluno.id, disciplina, ano);
      const raw = nota && nota['mt' + tri];
      if (raw !== null && raw !== undefined && raw !== '' && Number.isFinite(Number(raw))) {
        disciplinasComNota++;
        if (disciplinasComNota > 4) break;
      }
    }
    if (disciplinasComNota <= 4) return true;
  }

  // Manter também a marcação explícita do administrador, respeitando o trimestre.
  if (aluno._desistidoTri === null || aluno._desistidoTri === undefined || aluno._desistidoTri === '') return false;
  const marcado = aluno._desistidoTri === true ? 1 : Number(aluno._desistidoTri);
  return Number.isFinite(marcado) && marcado >= 1 && marcado <= 3
    && (!Number.isFinite(tri) || tri >= marcado);
}
function _sgeClassificarAlunoPautaTrimestral(aluno, notasMap, trimestre, ano, disciplinas) {
  const lista = Array.isArray(disciplinas) ? disciplinas : _sgeDiscsPautaTrimestral(aluno);
  if (_sgeAlunoDesistidoPorNotas(aluno, lista, notasMap, ano, true, trimestre)) return 'dropout';
  let negativas = 0, negativaPortugues = false, negativaMatematica = false;
  lista.forEach(disciplina => {
    const nota = getN_map(notasMap, aluno.id, disciplina, ano);
    const raw = nota['mt' + Number(trimestre)];
    const valor = raw === null || raw === undefined || raw === '' ? null : Number(raw);
    const negativa = valor === null || !Number.isFinite(valor) || valor < 10;
    if (!negativa) return;
    negativas++;
    const nome = _normDisc(disciplina);
    if (nome === 'Língua Portuguesa') negativaPortugues = true;
    if (nome === 'Matemática') negativaMatematica = true;
  });
  return negativas >= 3 || (negativaPortugues && negativaMatematica) ? 'failed' : 'approved';
}
window._sgeAlunoDesistidoPorNotas = _sgeAlunoDesistidoPorNotas;
window._sgeClassificarAlunoPautaTrimestral = _sgeClassificarAlunoPautaTrimestral;
function _sgeLigarBotaoDesistidos(id, recarregar) {
  const actualizar = () => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.textContent = window._sgeMostrarNotasDesistidos ? '🙈 Ocultar notas dos desistidos' : '👁️ Mostrar notas dos desistidos';
    btn.setAttribute('aria-pressed', window._sgeMostrarNotasDesistidos ? 'true' : 'false');
  };
  actualizar();
  // Delegação ao documento: o botão está fora do contentor da pauta e pode
  // existir antes de loadPT terminar ou enquanto a pauta está em cache.
  if (!window._sgeDesistidosClickDelegado) {
    window._sgeDesistidosClickDelegado = true;
    document.addEventListener('click', event => {
      const btn = event.target && event.target.closest
        ? event.target.closest('#btn-toggle-desistidos-pt')
        : null;
      if (!btn) return;
      event.preventDefault();
      window._sgeMostrarNotasDesistidos = !window._sgeMostrarNotasDesistidos;
      actualizar();
      const carregar = typeof window.loadPT === 'function' ? window.loadPT : loadPT;
      Promise.resolve(carregar()).catch(error => {
        console.error('[SGE Pauta Trimestral] Erro ao alternar notas dos desistidos:', error);
        if (typeof toast === 'function') toast('Não foi possível actualizar a pauta. Tente novamente.', 'error');
      });
    });
  }
}

// Instalar o listener logo no arranque, mesmo antes de existir uma pauta carregada.
_sgeLigarBotaoDesistidos('btn-toggle-desistidos-pt', () => loadPT());

async function loadPT(){
  const _tPT=(typeof getDocTypo==='function')?getDocTypo('pautatrim'):{fontFamily:'Arial,sans-serif',fontSize:'10px',fontSizeTable:'9px',fontSizeTitle:'12px'};
  const c=gv('pt-cls'), t=gv('pt-trm'), tri=gv('pt-tri')||'1';
  const cont=$('pt-container');
  if(!c||!t){ cont.innerHTML='<div class="empty"><div class="empty-ico">📈</div><h3>Seleccione Classe e Turma</h3></div>'; return; }
  
  const [alunosTodoPT, notas] = await Promise.all([getAllAlunosAno(), getAllNotasAno()]);
  const notasMap = _buildNotasMap(notas);
  let alunos = alunosTodoPT.filter(a=>a.classe===c && a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  
  if(!alunos.length){ 
    cont.innerHTML='<div class="empty"><div class="empty-ico">📈</div><h3>Nenhum aluno</h3></div>';
    return; 
  }
  const dd = _sgeDiscsPautaTrimestral(alunos[0]);
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';
  
  const _ptFs=_tPT.fontSizeTable||'9px';
  let heads='<th>#</th><th>Nome</th>'+dd.map(d=>'<th style="min-width:80px;font-size:'+_ptFs+'">'+d.slice(0,12)+(d.length>12?'..':'')+'<br>MT'+tri+'</th>').join('')+'<th>Situação</th>';
  
  const triNum = parseInt(tri);

  const tdD = '<td style="text-align:center;vertical-align:middle;padding:4px 2px;color:#ef4444;font-weight:bold;background:#fff5f5;border:1px solid #fca5a5">----</td>';

  let rows='';
  
  for(const a of alunos){
    const isDesistido = _sgeAlunoDesistidoPorNotas(a, dd, notas, S.ano, false, triNum);
    if (isDesistido && !window._sgeMostrarNotasDesistidos) {
      const cellsDesist = dd.map(()=>tdD).join('');
      rows += '<tr style="background:#fff5f5">'
        + '<td style="color:#ef4444;text-align:center">' + (alunos.indexOf(a)+1) + '</td>'
        + '<td style="color:#ef4444;font-weight:600">' + a.nome + '</td>'
        + cellsDesist
        + '<td style="font-weight:bold;color:#dc2626">Desistido/a</td>'
        + '</tr>';
      continue;
    }

    let disciplinasComNota = 0;
    let disciplinasNegativas = 0;
    let negativaPortugues = false;
    let negativaMatematica = false;
    
    const cells = dd.map(d=>{
      const n = getN_map(notasMap, a.id, d, S.ano);
      const mtRaw = n['mt'+tri];
      const mt = mtRaw === null || mtRaw === undefined || mtRaw === '' ? null : Number(mtRaw);
      const temNota = mt !== null && Number.isFinite(mt);
      const mtNegativa = !temNota || mt < 10;
      if (mtNegativa) {
        disciplinasNegativas++;
        if (_normDisc(d) === 'Língua Portuguesa') negativaPortugues = true;
        if (_normDisc(d) === 'Matemática') negativaMatematica = true;
      }
      if (!temNota) {
        return '<td style="text-align:center;vertical-align:middle;padding:4px 2px;color:#dc2626;font-weight:bold">--<\/td>';
      } else {
        disciplinasComNota++;
        if (mt < 10) {
          return '<td style="text-align:center;vertical-align:middle;padding:4px 2px;color:#dc2626;font-weight:bold">'+mt.toFixed(2)+'<\/td>';
        } else {
          return '<td style="text-align:center;vertical-align:middle;padding:4px 2px;color:#1d4ed8;font-weight:bold">'+mt.toFixed(2)+'<\/td>';
        }
      }
    }).join('');
    
    const pautaStatus = _sgeClassificarAlunoPautaTrimestral(a, notasMap, triNum, S.ano, dd);
    const sit = pautaStatus === 'failed' ? 'Não Apto/a' : pautaStatus === 'dropout' ? 'Desistido/a' : 'Apto/a';
    
    const sitC = sit.includes('Não') || sit === 'Desistido/a' ? '#dc2626' : '#16a34a';
    
    rows += '<tr>' +
      '<td style="color:#111;text-align:center">' + (alunos.indexOf(a) + 1) + '<\/td>' +
      '<td style="color:#111;font-weight:500">' + a.nome + '<\/td>' +
      cells +
      '<td style="font-weight:bold;color:' + sitC + '">' + sit + '<\/td>' +
    '<\/tr>';
  }
  
  cont.innerHTML = '<div id="pt-print-area" class="print-zone">' +
    _gerarCabPautaTrimComVisto(gerarCab(true,'pautatrim', { classe:c, turma:t, periodo: dt&&dt.periodo?dt.periodo:'', sala: dt&&dt.sala?dt.sala:'', dirTurma: dtN })) +
    '<div style="background:white;color:#111;border:1px solid #ddd;border-radius:10px;padding:14px 14px 6px 14px">' +
    '<div style="text-align:center;font-weight:bold;font-size:13px;margin-bottom:8px;color:#111">PAUTA TRIMESTRAL · ' + tri + 'º Trimestre</div>' +
    '<div class="tbl-wrap"><table style="color:#111"><thead><tr>' + heads + '</thead><tbody>' + rows + '</tbody></table></div>' +
    gerarSigs('pautatrim') +
    '</div></div>';
  _sgeLigarBotaoDesistidos('btn-toggle-desistidos-pt', () => loadPT());
}

// ========== PAUTA GERAL ==========
async function loadPG(){
  const c=gv('pg-cls'), t=gv('pg-trm');
  const cont=$('pg-container');
  if(!c||!t){ cont.innerHTML='<div class="empty"><div class="empty-ico">🗂️</div><h3>Seleccione Classe e Turma</h3></div>'; return; }
  if (_sgeIsTeacherUser(currentUser) && (!_sgeTeacherCanAccessDirectorTab('pautageral') || !_sgeTeacherIsDirectorOfClass(c, t))) {
    cont.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Turma não autorizada</h3><p>Apenas pode consultar a Pauta Geral das turmas em que é Director de Turma e que lhe foram autorizadas.</p></div>';
    return;
  }
  // Fechar modo edição ao recarregar
  const barraOld = document.getElementById('rec-edit-barra-pg');
  if (barraOld) barraOld.remove();
  const btnEd = document.getElementById('btn-edit-rec-pg');
  if (btnEd) { btnEd.textContent='✏️ Editar Pauta'; btnEd.style.background='#9333ea'; }
  cont.innerHTML='<div class="empty"><div class="empty-ico">⏳</div><h3>A carregar pauta...</h3></div>';
  // Carregar dados em paralelo
  const [alunosTodos, notas] = await Promise.all([getAllAlunosAno(), getAllNotasAno()]);
  let alunos = alunosTodos.filter(a=>a.classe===c && a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  if(!alunos.length){ cont.innerHTML='<div class="empty"><div class="empty-ico">🗂️</div><h3>Nenhum aluno</h3></div>'; return; }
  const _tPG = (typeof getDocTypo==='function') ? getDocTypo('pautageral') : {fontFamily:'Arial,sans-serif',fontSize:'10px',fontSizeTable:'9px',fontSizeTitle:'12px'};
  const notasMap = _buildNotasMap(notas);
  const dd = discs(alunos[0]);
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';
  const isExame = c==='9' || c==='EJA2'; // 9ª Classe e 2º Ano EJA têm colunas especiais

  const _pgFs=_tPG.fontSizeTable||'9px', _pgFsS=_tPG.fontSize||'10px';
  let thDisc='<th rowspan="2" style="text-align:center;border:1px solid #999;background:#e5e7eb;font-size:'+_pgFs+';padding:5px 3px">#</th>'
    +'<th rowspan="2" style="border:1px solid #999;background:#e5e7eb;font-size:'+_pgFs+';padding:5px 6px;min-width:140px">NOME DO ALUNO</th>';
  let thSub='';
  dd.forEach(d=>{
    const abbr=d.replace('Língua ','L.').replace('Ed. Física','Ed. Fís.').replace('E.M.C','EMC').replace('E.V.P','EVP').replace('Ed. Laboral','E.Lab.').replace('Matemática','Mat.').replace('Biologia','Bio.').replace('Química','Quím.').replace('Geografia','Geog.').replace('História','Hist.').replace('Física','Fís.').replace('Portuguesa','Port.').replace('Inglesa','Ingl.').replace('Francesa','Franc.');
    thDisc+='<th colspan="4" style="text-align:center;border:1px solid #999;background:#dbeafe;font-size:'+_pgFs+';padding:3px 2px;white-space:nowrap">'+abbr+'</th>';
    if(isExame){
      thSub+='<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MFD</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#fef9c3;font-size:'+_pgFs+';padding:2px;width:28px">NE</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#d1fae5;font-size:'+_pgFs+';padding:2px;width:32px;font-weight:bold">MT</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#fce7f3;font-size:'+_pgFs+';padding:2px;width:28px">REC</th>';
    } else {
      thSub+='<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MT1</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MT2</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#eff6ff;font-size:'+_pgFs+';padding:2px;width:28px">MT3</th>'
        +'<th style="text-align:center;border:1px solid #bbb;background:#dbeafe;font-size:'+_pgFs+';padding:2px;width:32px;font-weight:bold">MFD</th>';
    }
  });
  thDisc+='<th rowspan="2" style="text-align:center;border:1px solid #999;background:#d1fae5;font-size:'+_pgFs+';padding:5px 3px;width:40px">MED.<br><span style="font-size:7px;font-weight:normal">(÷12)</span></th>'
    +'<th rowspan="2" style="text-align:center;border:1px solid #999;background:#e5e7eb;font-size:'+_pgFs+';padding:5px 3px;min-width:70px">SITUAÇÃO</th>';

  let rows='';
  for(let idx=0;idx<alunos.length;idx++){
    const a=alunos[idx];
    const isDesistidoPG = _sgeAlunoDesistidoPorNotas(a, dd, notasMap, S.ano, true);
    const ocultarNotasDesistido = isDesistidoPG && !window._sgeMostrarNotasDesistidos;
    let neg=0,sem=0;
    let cellsHtml='';
    if(ocultarNotasDesistido){
      const tdD='<td style="text-align:center;border:1px solid #fca5a5;font-size:8px;padding:2px;color:#ef4444;background:#fff5f5">----</td>';
      cellsHtml=dd.map(()=>tdD.repeat(4)).join('');
      sem=dd.length; neg=dd.length;
    } else if(isExame){
      cellsHtml=dd.map(d=>{
        const n=getN_map(notasMap,a.id,d,S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const ne=n.ne; const rec=n.rec;
        const ne_val=(ne!==null&&ne!==undefined)?ne:0;
        const mt_calc=_sgeNotaFinalOficial(a,d,{...n,rec:null},S.ano,mfd,true);
        const markEfect=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,true);
        if(markEfect===null){sem++;neg++;}
        else if(Number(markEfect)<10)neg++;
        const mfdClr=(mfd===null||Math.round(mfd||0)<10)?'#dc2626':'#1d4ed8';
        const mtClr=(mt_calc===null||Math.round(mt_calc||0)<10)?'#dc2626':'#15803d';
        const recClr=(rec===null||Math.round(rec||0)<10)?'#dc2626':'#9333ea';
        return '<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+mfdClr+'">'+(mfd!=null?Math.round(mfd):'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+(ne!=null?(ne<10?'#dc2626':'#b45309'):'#555')+'">'+(ne!=null?parseFloat(ne).toFixed(2):'-')+'</td>'
          +'<td data-final-oficial="'+(markEfect!=null?Math.round(markEfect):'-')+'" style="text-align:center;border:1px solid #ccc;font-size:9px;font-weight:bold;padding:2px;background:'+(mt_calc!==null&&Math.round(mt_calc)>=10?'#f0fdf4':'#fee2e2')+';color:'+mtClr+'">'+(mt_calc!=null?Math.round(mt_calc):'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ccc;font-size:8px;font-weight:bold;padding:2px;background:'+(rec!==null?'#fdf4ff':'#f9f9f9')+';color:'+recClr+'">'+(rec!=null?parseFloat(rec).toFixed(2):'-')+'</td>';
      }).join('');
    } else {
      cellsHtml=dd.map(d=>{
        const n=getN_map(notasMap,a.id,d,S.ano);
        const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
        const notaOficial=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,false);
        const negD=notaOficial===null||(notaOficial!==null&&Number(notaOficial)<10);
        if(notaOficial===null){sem++;neg++;}else if(Number(notaOficial)<10){neg++;}
        const bg=negD?'#fee2e2':'';
        const clrMfd=(notaOficial===null||negD)?'#dc2626':'#1d4ed8';
        const t1=n.mt1!=null?parseFloat(n.mt1).toFixed(2):''; const t2=n.mt2!=null?parseFloat(n.mt2).toFixed(2):''; const t3=n.mt3!=null?parseFloat(n.mt3).toFixed(2):'';
        const clrT1=n.mt1!=null?(n.mt1<10?'#dc2626':'#1d4ed8'):'#555';
        const clrT2=n.mt2!=null?(n.mt2<10?'#dc2626':'#1d4ed8'):'#555';
        const clrT3=n.mt3!=null?(n.mt3<10?'#dc2626':'#1d4ed8'):'#555';
        return '<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+clrT1+'">'+(t1||'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+clrT2+'">'+(t2||'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ddd;font-size:8px;padding:2px;color:'+clrT3+'">'+(t3||'-')+'</td>'
          +'<td style="text-align:center;border:1px solid #ccc;font-size:9px;font-weight:bold;padding:2px;background:'+(bg||'#f0fdf4')+';color:'+clrMfd+'">'+(notaOficial!=null?Math.round(notaOficial):'-')+'</td>';
      }).join('');
    }
    let sit;
    if(isDesistidoPG){ sit='Desistido/a'; }
    else if(sem>=dd.length){ sit='Desistido/a'; }
    else{
      if(neg>0){ sit=isExame?'Não Apto/a':'Não Transita'; }else{ sit=isExame?'Apto/a':'Transita'; }
    }
    const semTodasDisciplinas = sem >= dd.length;
    const media=(ocultarNotasDesistido || semTodasDisciplinas)?'---':calcMediaGeral(a,notasMap,S.ano).toFixed(2);
    const mediaClr=(ocultarNotasDesistido || semTodasDisciplinas)?'#ef4444':(parseFloat(media)<10?'#dc2626':'#1d4ed8');
    const sitClr=sit.includes('Não')||sit==='Desistido/a'?'#dc2626':'#15803d';
    const rowBg=isDesistidoPG?'#fff5f5':(idx%2===0?'#fff':'#f8fafc');
    rows+='<tr style="background:'+rowBg+'">'
      +'<td style="text-align:center;border:1px solid #ddd;font-size:'+_pgFs+';padding:3px;color:#666">'+(idx+1)+'</td>'
      +'<td style="border:1px solid #ddd;font-size:'+_pgFsS+';font-weight:600;padding:3px 5px;color:'+(isDesistidoPG?'#ef4444':'#111')+'">'+a.nome+'</td>'
      +cellsHtml
      +'<td style="text-align:center;border:1px solid #ccc;font-size:10px;font-weight:bold;padding:3px;background:'+(isDesistidoPG?'#fff5f5':'#ecfdf5')+';color:'+mediaClr+'">'+media+'</td>'
      +'<td style="text-align:center;border:1px solid #ccc;font-size:9px;font-weight:bold;padding:3px;color:'+sitClr+'">'+sit+'</td>'
      +'</tr>';
  }

  // Show/hide "Editar Pauta" button based on class
  const btnEditRec = document.getElementById('btn-edit-rec-pg');
  if (btnEditRec) {
    btnEditRec.style.display = isExame ? '' : 'none';
    // Reset modo edição ao recarregar
    btnEditRec.textContent = '✏️ Editar Pauta';
    btnEditRec.style.background = '#9333ea';
    const pgCont2 = document.getElementById('pg-container');
    if (pgCont2) delete pgCont2.dataset.recEditMode;
    const barraOld = document.getElementById('rec-edit-barra-pg');
    if (barraOld) barraOld.remove();
    btnEditRec.onclick = () => _abrirEditRec(c, t, alunos, notas);
  }

  cont.innerHTML='<div id="pg-print-area" class="print-zone">'
    +gerarCab(false,'pautageral', { classe:c, turma:t, periodo: dt&&dt.periodo?dt.periodo:'', sala: dt&&dt.sala?dt.sala:'', dirTurma: dtN, _pautaGeral: true, _isExame: isExame })
    +'<div style="background:white;color:#111;padding:10px 10px 4px 10px;border-radius:10px;border:1px solid #ddd">'
    +(isExame?'<div style="background:#fef9c3;border:1px solid #f59e0b;border-radius:6px;padding:6px 10px;margin-bottom:8px;font-size:11px;color:#92400e;display:none" class="no-print">📝 <strong>Pauta com Exame</strong> — As colunas NE (Nota do Exame) e MT (Média Total) aplicam-se apenas para a '+(c==='9'?'9ª Classe':'2º Ano EJA')+'</div>':''   )
    +'<div style="overflow-x:auto">'
    +'<table style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif">'
    +'<thead><tr>'+thDisc+'</tr><tr>'+thSub+'</tr></thead>'
    +'<tbody>'+rows+'</tbody>'
    +'</table></div>'
    +gerarSigs('pautageral')
    +'</div></div>';
  _sgeLigarBotaoDesistidos('btn-toggle-desistidos-pg', () => loadPG());
}

// ========== BOLETIM ==========
async function loadBol(){
  const _bolSearch=(document.getElementById('bol-search')?.value||'').toLowerCase().trim();
  const c=gv('bol-cls'), t=gv('bol-trm'), tri=gv('bol-tri')||'1';
  const cont=$('bol-container');
  if(!c||!t){ cont.innerHTML='<div class="empty"><div class="empty-ico">📄</div><h3>Seleccione Classe e Turma</h3></div>'; return; }
  
  if (_sgeIsTeacherUser(currentUser) && (!_sgeTeacherCanAccessDirectorTab('boletim') || !_sgeTeacherIsDirectorOfClass(c, t))) {
    cont.innerHTML='<div class="empty"><div class="empty-ico">🔒</div><h3>Acesso negado</h3><p>Apenas o Director de Turma autorizado da classe e turma seleccionadas pode aceder.</p></div>';
    return;
  }
  
  let alunos = await getAllAlunosAno();
  alunos = alunos.filter(a=>
    _sgeNormalizeDirectorClass(a.classe)===_sgeNormalizeDirectorClass(c) &&
    String(a.turma||'').trim().toUpperCase()===String(t||'').trim().toUpperCase()
  );
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  if(!alunos.length){ cont.innerHTML='<div class="empty"><div class="empty-ico">📄</div><h3>Nenhum aluno</h3></div>'; return; }
  // A geração do boletim deve consultar as notas dos alunos seleccionados;
  // não depender de `opts`, que não existe no âmbito desta função.
  const notas = (await Promise.all(alunos.map(a=>dbByIdx('notas','aid',a.id)))).flat();
  const notasMap = _buildNotasMap(notas);
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';

  const tf = (typeof getDocTypo === 'function') ? getDocTypo('boletim') : {fontFamily:'Arial,sans-serif',fontSize:'10px',fontSizeTable:'8px',fontSizeTitle:'11px'};
  const _ff = tf.fontFamily||'Arial,sans-serif';
  const _fs = tf.fontSizeTable||'8px';

  // 9 boletins por página A4 (3 colunas × 3 linhas)
  const POR_PAGINA = 9;
  const COLS = 3;
  const ROWS = 3;
  const grupos = [];
  for(let i=0;i<alunos.length;i+=POR_PAGINA) grupos.push(alunos.slice(i,i+POR_PAGINA));

  let pgs='';
  grupos.forEach((grupo,pageIdx) => {
    // Cada página: sem cabeçalho institucional, apenas cartões
    pgs += '<div style="page-break-after:'+(pageIdx<grupos.length-1?'always':'avoid')+';background:white;padding:4mm;width:202mm;box-sizing:border-box;display:grid;grid-template-columns:repeat('+COLS+',1fr);grid-template-rows:repeat('+ROWS+',1fr);gap:3mm;height:285mm;">';
    
    for(let idx2=0; idx2<POR_PAGINA; idx2++) {
      if(idx2 < grupo.length) {
        const a = grupo[idx2];
        const dd = discs(a);
        let lns='';
        dd.forEach(d => {
          const n = getN_map(notasMap,a.id,d,S.ano);
          const mac=n['mac'+tri], npt=n['npt'+tri], mt=n['mt'+tri];
          const neg = mt!==null && mt<10;
          lns += '<tr style="border-bottom:1px solid #eee">'
            +'<td style="padding:0.8px 2px;font-size:'+_fs+';color:#111;white-space:nowrap;overflow:hidden;max-width:60px">'+d.slice(0,14)+'</td>'
            +'<td style="text-align:center;font-size:'+_fs+';color:#555">'+(mac!=null?parseFloat(mac).toFixed(2):'--')+'</td>'
            +'<td style="text-align:center;font-size:'+_fs+';color:#555">'+(npt!=null?parseFloat(npt).toFixed(2):'--')+'</td>'
            +'<td style="text-align:center;font-weight:bold;font-size:'+_fs+';color:'+(neg?'#dc2626':'#1d4ed8')+'">'+(mt!=null?parseFloat(mt).toFixed(2):'--')+'</td>'
            +'</tr>';
        });

        pgs += '<div style="border:1.5px solid #333;border-radius:2mm;padding:2mm;background:white;color:#111;box-sizing:border-box;overflow:hidden;font-family:'+_ff+';display:flex;flex-direction:column;">';
        // Mini-cabeçalho compacto apenas com nome da escola e título
        pgs += '<div style="text-align:center;border-bottom:1px solid #bbb;padding-bottom:1mm;margin-bottom:1mm;flex-shrink:0;">';
        pgs += '<div style="font-weight:bold;font-size:7px;color:#111;line-height:1.2">'+(S.escola||'')+'</div>';
        pgs += '<div style="font-size:6.5px;font-weight:bold;color:#1e40af;letter-spacing:.3px">BOLETIM — '+tri+'º TRIMESTRE</div>';
        pgs += '</div>';
        // Dados do aluno
        pgs += '<div style="font-size:7px;border-bottom:1px solid #ddd;padding-bottom:1mm;margin-bottom:1mm;flex-shrink:0;line-height:1.4">';
        pgs += '<strong>'+(idx2+1+(pageIdx*POR_PAGINA))+'.</strong> <strong>'+a.nome+'</strong><br>';
        pgs += cls(a.classe)+' T.'+a.turma+' · '+S.ano+' · Nº '+a.processo;
        pgs += '</div>';
        // Tabela de notas
        pgs += '<div style="flex:1;overflow:hidden;">';
        pgs += '<table style="width:100%;border-collapse:collapse;">';
        pgs += '<thead><tr style="background:#dbeafe"><th style="text-align:left;padding:1px 2px;font-size:6.5px">Disciplina</th><th style="text-align:center;font-size:6.5px">MAC</th><th style="text-align:center;font-size:6.5px">NPT</th><th style="text-align:center;font-size:6.5px">MT</th></tr></thead>';
        pgs += '<tbody>'+lns+'</tbody>';
        pgs += '</table>';
        pgs += '</div>';
        if(dtN) pgs += '<div style="font-size:6px;color:#777;border-top:1px dashed #ddd;padding-top:1mm;margin-top:1mm;flex-shrink:0">Dir: '+dtN+'</div>';
        pgs += '</div>';
      } else {
        // Espaço vazio
        pgs += '<div style="border:1.5px dashed #ddd;border-radius:2mm;background:#fafafa;"></div>';
      }
    }
    pgs += '</div>';
  });

  cont.innerHTML='<div id="bol-print-area" class="print-zone" style="color:#111">'+pgs+'</div>'
    +'<div class="alert a-in mt no-print">ℹ️ '+alunos.length+' boletins gerados ('+grupos.length+' página(s) · 9 por página).</div>';
}

// ========== TERMOS ==========
async function loadTermos(){
  _terAidAtivo = null; // Não reutilizar um aluno de uma filtragem anterior.
  if (_sgeIsTeacherUser(currentUser) && !_sgeTeacherCanAccessDirectorTab('termos')) {
    toast('Acesso negado. Os Termos de Frequência estão reservados aos Directores das respectivas turmas.', 'error');
    return;
  }
  // A autorização explícita da aba "termos" no Controlo de Acessos
  // permite consultar a lista de alunos. Não voltar a exigir uma atribuição
  // de Director de Turma aqui: essa condição anulava a permissão da aba e
  // deixava a selecção vazia, sobretudo para professores no mobile.
  let alunos = await getAllAlunosAno();
  const s=gv('ter-search').toLowerCase(), c=gv('ter-cls'), t=gv('ter-trm');
  if(s) alunos = alunos.filter(a=>a.nome.toLowerCase().includes(s)||(a.processo||'').includes(s));
  if(c) alunos = alunos.filter(a=>a.classe===c);
  if(t) alunos = alunos.filter(a=>a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  const lista=$('ter-lista');
  if(!alunos.length){ lista.innerHTML='<div class="empty"><div class="empty-ico">📜</div><h3>Nenhum aluno</h3></div>'; $('ter-preview').innerHTML=''; return; }
  let h='<div class="card"><div class="flex wrap gap" style="gap:6px">';
  alunos.forEach(a=>{
    h+='<button class="btn btn-s btn-sm btn-ter" data-id="'+a.id+'" data-classe="'+a.classe+'">📜 '+a.nome.split(' ')[0]+'</button>';
  });
  h+='</div></div>';
  lista.innerHTML=h;
  lista.querySelectorAll('.btn-ter').forEach(b=>b.addEventListener('click',()=>{
    lista.querySelectorAll('.btn-ter').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    previewTermo(b.dataset.id);
  }));
  if(alunos.length) {
    const primeiro = lista.querySelector('.btn-ter');
    if(primeiro) primeiro.classList.add('active');
    previewTermo(alunos[0].id);
  }
}

async function previewTermo(aid, modoEdicao){
  _terAidAtivo = aid; // Guardar para o botão "Editar Termo"
  const a = await dbGet('alunos',aid); if(!a) return;
  // O acesso a este documento já foi autorizado pela permissão da aba
  // "termos". Não aplicar uma segunda restrição por atribuição de DT.
  await _sgeExigirDecisoesConselhoActualizadas(S.ano);
  const isNoite = a.periodo==='Noite';
  const clsOrdem = isNoite?['EJA1','EJA2']:['7','8','9'];
  // Índice da classe ACTUAL do aluno — só esta coluna tem observação activa
  const idxClsAtual = clsOrdem.indexOf(a.classe);
  const dd = discs(a);
  const escTerm = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const historicoCentral = window.AcademicHistory ? await window.AcademicHistory.getTermData(a) : {students:[],notes:[]};
  const todosAlunos = [...(await getAllAlunosAno()), ...(historicoCentral.students||[])]; // roster actual + histórico central ligado por identidade
  const todasNotas = [...(await getAllNotasAno()), ...(historicoCentral.notes||[])]; // notas operacionais + classificações históricas
  const turmaAlunos = window.sgeOrdenarAlunosPorLista(todosAlunos.filter(x=>x.anoLectivo===S.ano && x.classe===a.classe && x.turma===a.turma));
  const nOrdemAtual = turmaAlunos.findIndex(x=>x.id===a.id)+1;
  let cols='';
  for(let ci=0; ci<clsOrdem.length; ci++){
    const cl = clsOrdem[ci];
    // Uma coluna é "activa" (tem dados) se:
    //   ci <= idxClsAtual  (coluna da classe actual ou de classes já concluídas)
    // Uma coluna é "futura" (sem dados) se:
    //   ci > idxClsAtual
    const eColFutura = ci > idxClsAtual;
    let ddCol;
    let aHist = null;
    if (!eColFutura) {
      if (ci === idxClsAtual) {
        // Coluna ACTUAL: o próprio aluno
        aHist = a;
      } else {
        // Coluna PASSADA (ci < idxClsAtual): buscar registo histórico desta classe
        // DEVE ser um registo de ano lectivo diferente do actual para evitar duplicados
        // Prioridade ao histórico central, já ligado por decisão humana à identidade actual.
        aHist = todosAlunos.find(x=>x._historicoCentral && x.classe===cl) || null;
        // Compatibilidade com registos antigos: só aceitar masterId ou par processo+nome exacto e único.
        if(!aHist && a.masterId) {
          const exactMaster = todosAlunos.filter(x=>!x._historicoCentral && x.masterId===a.masterId && x.classe===cl && x.id!==a.id);
          if(exactMaster.length===1) aHist=exactMaster[0];
        }
        if(!aHist && a.processo) {
          const normName = v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
          const exactPair = todosAlunos.filter(x=>!x._historicoCentral && x.classe===cl && x.id!==a.id && x.processo===a.processo && normName(x.nome)===normName(a.nome));
          if(exactPair.length===1) aHist=exactPair[0];
        }
      }
    }
    if(!aHist && !eColFutura && ci<idxClsAtual){
      aHist={id:'manual-history:'+aid+':'+cl,nome:a.nome,processo:a.processo,ordem:'',classe:cl,anoLectivo:'',turma:'',periodo:a.periodo,lingua:a.lingua,_historicoCentral:true,_historicoStatus:'por_apurar',_manualHistoryMissing:true,_historicoEnrollment:{}};
    }
    const historicLanguageNote=aHist?(historicoCentral.notes||[]).find(note=>note.alunoId===aHist.id&&/^Língua (Francesa|Inglesa)$/.test(String(note.disciplina||''))):null;
    const historicLanguageVariant=aHist?(
      aHist._historicoEnrollment?.foreign_language||
      ((aHist.lingua||'').toLowerCase().includes('fran')?'frances':((aHist.lingua||'').toLowerCase().includes('ingl')?'ingles':''))||
      (historicLanguageNote?.disciplina==='Língua Francesa'?'frances':(historicLanguageNote?.disciplina==='Língua Inglesa'?'ingles':''))
    ):'';
    ddCol=discs({...a,classe:cl,turma:aHist?.turma||a.turma,lingua:historicLanguageVariant==='frances'?'Francês':(historicLanguageVariant==='ingles'?'Inglês':(aHist?.lingua||a.lingua)),_historicalLanguageOverride:ci<idxClsAtual&&historicLanguageVariant?(historicLanguageVariant==='frances'?'Francês':'Inglês'):undefined,periodo:isNoite?'Noite':a.periodo});
    const titulo=isNoite?(ci===0?'1º Ano EJA':'2º Ano EJA'):(cl+'ª Classe');
    let nOrdem='--', anoH='---', trm='--';
    if(aHist){
      anoH = aHist.anoLectivo; trm = aHist.turma;
      if (!aHist._manualHistoryMissing && (!anoH || anoH === '---')) throw new Error('Termo de Frequência cancelado: o registo histórico não identifica o ano lectivo.');
      if (!aHist._historicoCentral) await _sgeExigirDecisoesConselhoActualizadas(anoH);
      const tAlunos = window.sgeOrdenarAlunosPorLista(todosAlunos.filter(x=>x.anoLectivo===aHist.anoLectivo && x.classe===cl && x.turma===aHist.turma));
      const pos = tAlunos.findIndex(x=>x.id===aHist.id);
      nOrdem = aHist._historicoCentral ? String(aHist.ordem||'--') : (pos>=0 ? String(pos+1) : '--');
    }
    const getTermNote = disc => {
      const empty = {mt1:null,mt2:null,mt3:null,ne:null,rec:null};
      if(!aHist || aHist._manualHistoryMissing) return empty;
      if(!aHist._historicoCentral) return getN(todasNotas,aHist.id,disc,anoH);
      const normDisc = value=>String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
      const isLanguageSlot = value=>/^lingua(?:estrangeira|francesa|inglesa)$/.test(normDisc(value));
      return todasNotas.find(n=>n&&n._academicHistory&&n.alunoId===aHist.id&&n.anoLectivo===anoH&&
        (isLanguageSlot(disc)?isLanguageSlot(n.disciplina):normDisc(n.disciplina)===normDisc(disc))) || empty;
    };
    let lns='';
    ddCol.forEach((d,di)=>{
      const n = getTermNote(d);
      const mfdBase = aHist?._historicoCentral ? (n._historicMFD ?? null) : (aHist ? (calcMFD(n.mt1,n.mt2,n.mt3) ?? null) : null);
      const mfd = aHist && aHist.classe!=='9' && aHist.classe!=='EJA2'
        ? _sgeNotaFinalOficial(aHist,d,n,anoH,mfdBase,false)
        : mfdBase;
      const rowDisc = aHist?._historicoCentral && n.disciplina ? n.disciplina : d;
      const neg = mfd!==null && Math.round(mfd)<10;
      const rowId = modoEdicao ? ('ter-inp-'+ci+'-'+di) : '';
      const cellStyle = 'text-align:center;padding:1px;font-size:8px;';
      if (modoEdicao && ci <= idxClsAtual && aHist && (aHist._historicoCentral || aHist._manualHistoryMissing || !aHist._historicoCentral)) {
        const centralEdit=ci<idxClsAtual;
        const editClass=centralEdit?'ter-history-edit-inp':'ter-edit-inp';
        const disciplineCode=(cl==='EJA1'&&['Ed. Laboral','Educação Laboral'].includes(d)?'educacao_laboral_empreendedorismo':({
          'Língua Portuguesa':'lingua_portuguesa','Língua Inglesa':'lingua_estrangeira','Língua Francesa':'lingua_estrangeira',
          'Matemática':'matematica','Biologia':'biologia','Física':'fisica','Química':'quimica','Geografia':'geografia',
          'História':'historia','Ed. Física':'educacao_fisica','Educação Física':'educacao_fisica',
          'E.M.C':'educacao_moral_civica','Educação Moral e Cívica':'educacao_moral_civica',
          'E.V.P':'educacao_visual_plastica','Educação Visual e Plástica':'educacao_visual_plastica',
          'Ed. Laboral':'educacao_laboral','Educação Laboral':'educacao_laboral','Educação Laboral e Empreendedorismo':'educacao_laboral_empreendedorismo'
        })[d]||'');
        const disciplineName=disciplineCode==='lingua_estrangeira'?'Língua Estrangeira':(disciplineCode==='educacao_laboral_empreendedorismo'?'Educação Laboral e Empreendedorismo':d);
        const disciplineVariant=disciplineCode==='lingua_estrangeira'?(historicLanguageVariant||((rowDisc||d).toLowerCase().includes('fran')?'frances':((rowDisc||d).toLowerCase().includes('ingl')?'ingles':''))):'';
        const inputAttrs=' data-disc="'+escTerm(d)+'" data-aid="'+escTerm(aHist.id||'')+'" data-ano="'+escTerm(anoH)+'" data-class-slot="'+escTerm(cl)+'"';
        const centralAttrs=centralEdit?' data-current-student-id="'+escTerm(aid)+'" data-discipline-code="'+escTerm(disciplineCode)+'" data-discipline-name="'+escTerm(disciplineName)+'" data-discipline-variant="'+escTerm(disciplineVariant)+'"':'';
        lns+='<tr style="border-bottom:1px solid #e5e7eb" data-disc="'+escTerm(d)+'" data-aid="'+escTerm(aHist.id||'')+'" data-ano="'+escTerm(anoH)+'">'
          +'<td style="padding:1px 3px;font-size:8px;color:#111">'+escTerm(rowDisc.slice(0,15))+'</td>'
          +'<td style="padding:1px"><input class="'+editClass+'" type="number" min="0" max="20" step="0.1" data-campo="mt1"'+inputAttrs+centralAttrs+' value="'+(n.mt1!==null?n.mt1:'')+'" placeholder="--" style="width:36px;text-align:center;font-size:8px;border:1px solid #93c5fd;border-radius:3px;padding:1px;background:#eff6ff"></td>'
          +'<td style="padding:1px"><input class="'+editClass+'" type="number" min="0" max="20" step="0.1" data-campo="mt2"'+inputAttrs+centralAttrs+' value="'+(n.mt2!==null?n.mt2:'')+'" placeholder="--" style="width:36px;text-align:center;font-size:8px;border:1px solid #93c5fd;border-radius:3px;padding:1px;background:#eff6ff"></td>'
          +'<td style="padding:1px"><input class="'+editClass+'" type="number" min="0" max="20" step="0.1" data-campo="mt3"'+inputAttrs+centralAttrs+' value="'+(n.mt3!==null?n.mt3:'')+'" placeholder="--" style="width:36px;text-align:center;font-size:8px;border:1px solid #93c5fd;border-radius:3px;padding:1px;background:#eff6ff"></td>'
          +'<td id="ter-mfd-'+ci+'-'+di+'" style="'+cellStyle+'font-size:9px;font-weight:bold;color:'+(neg?'#dc2626':'#1d4ed8')+'">'+(mfd!=null?Math.round(mfd):'--')+'</td>'
          +'</tr>';
      } else {
        lns+='<tr style="border-bottom:1px solid #e5e7eb">'
          +'<td style="padding:1px 3px;font-size:8px;color:#111">'+rowDisc.slice(0,15)+'</td>'
          +'<td style="'+cellStyle+'color:#555">'+(n.mt1!=null?parseFloat(n.mt1).toFixed(2):'--')+'</td>'
          +'<td style="'+cellStyle+'color:#555">'+(n.mt2!=null?parseFloat(n.mt2).toFixed(2):'--')+'</td>'
          +'<td style="'+cellStyle+'color:#555">'+(n.mt3!=null?parseFloat(n.mt3).toFixed(2):'--')+'</td>'
          +'<td style="'+cellStyle+'font-size:9px;font-weight:bold;color:'+(neg?'#dc2626':'#1d4ed8')+'">'+(mfd!=null?Math.round(mfd):'--')+'</td>'
          +'</tr>';
      }
    });
    const dtCfg = (S.directores||[]).find(d=>d.classe===cl && d.turma===trm);
    const dtN = dtCfg ? dtCfg.nome : '___________________';
    // OBSERVAÇÃO — mostrar situação em TODAS as colunas com dados (passadas e actual)
    let sitCol = '', sitColColor = '#555';
    if (aHist && !eColFutura) {
      const notasCol = todasNotas.filter(n => n.anoLectivo === anoH);
      // Usar exactamente a mesma lógica da Pauta Geral (considera REC, NE, MFD)
      const sitCalc = aHist._historicoCentral
        ? _sgeHistoricStatusLabel(aHist._historicoStatus,aHist.classe)
        : await calcSit(aHist, notasCol, anoH);
      // A situação arquivada não deve ser recalculada com regras de outro ano lectivo.
      sitCol = sitCalc.toUpperCase();
      sitColColor = (sitCalc.includes('Não') || sitCalc === 'Desistente') ? '#dc2626' : '#15803d';
    }
    const isExameCl_ter = cl==='9' || cl==='EJA2';
    // Construir células de dados com colunas extra para 9ª/EJA2
    let lnsExame = '';
    if (isExameCl_ter && !eColFutura && aHist) {
      lnsExame = '';
      dd.forEach((d,di)=>{
        const n = getTermNote(d);
        const mfdBase = aHist._historicoCentral ? (n._historicMFD ?? null) : (calcMFD(n.mt1,n.mt2,n.mt3) ?? null);
        const mfd = mfdBase;
        const rowDisc = aHist._historicoCentral && n.disciplina ? n.disciplina : d;
        const ne = n.ne; const rec = n.rec;
        const ne_v = (ne!==null&&ne!==undefined)?ne:0;
        // A fórmula 60/40 aceita cada componente isoladamente:
        // MFD sem NE => 60%; NE sem MFD => 40%; ambos ausentes => sem nota.
        const notaExameTermo = {...n,rec:null};
        const mt_calc = _sgeNotaFinalOficial(aHist,d,notaExameTermo,anoH,mfd,true);
        const negMfd = mfd!==null&&Math.round(mfd)<10;
        const negMt  = mt_calc!==null&&Math.round(mt_calc)<10;
        lnsExame+='<tr style="border-bottom:1px solid #e5e7eb">'
          +'<td style="padding:1px 3px;font-size:8px;color:#111">'+rowDisc.slice(0,13)+'</td>'
          +'<td style="text-align:center;padding:1px;font-size:8px;color:#555">'+(n.mt1!=null?parseFloat(n.mt1).toFixed(1):'--')+'</td>'
          +'<td style="text-align:center;padding:1px;font-size:8px;color:#555">'+(n.mt2!=null?parseFloat(n.mt2).toFixed(1):'--')+'</td>'
          +'<td style="text-align:center;padding:1px;font-size:8px;color:#555">'+(n.mt3!=null?parseFloat(n.mt3).toFixed(1):'--')+'</td>'
          +'<td style="text-align:center;padding:1px;font-size:9px;font-weight:bold;color:'+(negMfd?'#dc2626':'#1d4ed8')+'">'+(mfd!=null?Math.round(mfd):'--')+'</td>'
          +'<td style="text-align:center;padding:1px;font-size:8px;color:'+(ne!=null&&ne<10?'#dc2626':'#b45309')+'">'+(ne!=null?parseFloat(ne).toFixed(1):'-')+'</td>'
          +_sgeHtmlCelulaNotaOficial(mt_calc,0,'text-align:center;padding:1px;font-size:9px;font-weight:bold;color:'+(negMt?'#dc2626':'#15803d')+';background:'+(negMt?'#fee2e2':'#f0fdf4'))
          +'<td style="text-align:center;padding:1px;font-size:8px;color:'+(rec!=null&&rec<10?'#dc2626':'#9333ea')+'">'+(rec!=null?parseFloat(rec).toFixed(1):'-')+'</td>'
          +'</tr>';
      });
    }
    const historyHeaderEdit=modoEdicao&&ci<idxClsAtual&&!!aHist;
    const classValue=historyHeaderEdit?(aHist._manualHistoryMissing?cl:(aHist.classe||cl)):cl;
    const headerHtml=historyHeaderEdit
      ? '<div class="ter-history-meta-wrap" data-class-slot="'+escTerm(cl)+'" style="display:flex;flex-wrap:wrap;gap:3px;align-items:center;justify-content:center;font-size:8px;border-bottom:2px solid #555;padding-bottom:4px;margin-bottom:4px;color:#111">'
        +'<label>Nº <input class="ter-history-meta" data-current-student-id="'+escTerm(aid)+'" data-enrollment-id="'+escTerm(aHist._historicoEnrollment?.id||'')+'" data-class-slot="'+escTerm(cl)+'" data-field="order_number" value="'+escTerm(aHist.ordem||'')+'" style="width:34px;font-size:8px;text-align:center"></label>'
        +'<label>Classe <select class="ter-history-meta" data-current-student-id="'+escTerm(aid)+'" data-enrollment-id="'+escTerm(aHist._historicoEnrollment?.id||'')+'" data-class-slot="'+escTerm(cl)+'" data-field="class_code" style="font-size:8px">'
        +clsOrdem.slice(0,idxClsAtual).map(code=>'<option value="'+code+'" '+(classValue===code?'selected':'')+'>'+({'7':'7.ª Classe','8':'8.ª Classe','EJA1':'1.º Ano EJA'}[code])+'</option>').join('')
        +'</select></label>'
        +'<label>Turma <input class="ter-history-meta" data-current-student-id="'+escTerm(aid)+'" data-enrollment-id="'+escTerm(aHist._historicoEnrollment?.id||'')+'" data-class-slot="'+escTerm(cl)+'" data-field="group_name" value="'+escTerm(aHist.turma||'')+'" style="width:34px;font-size:8px"></label>'
        +'<label>Ano <input class="ter-history-meta" data-current-student-id="'+escTerm(aid)+'" data-enrollment-id="'+escTerm(aHist._historicoEnrollment?.id||'')+'" data-class-slot="'+escTerm(cl)+'" data-field="school_year" value="'+escTerm(aHist.anoLectivo||'')+'" placeholder="2024/2025" style="width:72px;font-size:8px"></label>'
        +'<label>Turno <input class="ter-history-meta" data-current-student-id="'+escTerm(aid)+'" data-enrollment-id="'+escTerm(aHist._historicoEnrollment?.id||'')+'" data-class-slot="'+escTerm(cl)+'" data-field="shift" value="'+escTerm(aHist.periodo||a.periodo||'')+'" style="width:44px;font-size:8px"></label>'
        +'<label>Língua <select class="ter-history-meta" data-current-student-id="'+escTerm(aid)+'" data-enrollment-id="'+escTerm(aHist._historicoEnrollment?.id||'')+'" data-class-slot="'+escTerm(cl)+'" data-field="foreign_language" style="font-size:8px">'
        +'<option value="">—</option><option value="frances" '+((historicLanguageVariant||'')==='frances'?'selected':'')+'>Francês</option><option value="ingles" '+((historicLanguageVariant||'')==='ingles'?'selected':'')+'>Inglês</option>'
        +'</select></label></div>'
      : '<div style="text-align:center;font-weight:bold;font-size:9px;border-bottom:2px solid #555;padding-bottom:3px;margin-bottom:3px;color:#111">'
        +'<span style="background:#eee;padding:2px 6px;border-radius:10px">Nº '+(aHist?nOrdem:'--')+'</span> &nbsp;|&nbsp; '
        +titulo+' &nbsp;|&nbsp; Turma '+(aHist?trm:'--')+' &nbsp;|&nbsp; '+(aHist?anoH:'---')+(aHist&&aHist.periodo?' · '+aHist.periodo:'')
        +'</div>';
    cols+='<div style="flex:1;min-width:'+(isExameCl_ter&&!eColFutura?'200px':'150px')+';border:1px solid '+(eColFutura?'#e5e7eb':'#bbb')+';border-radius:4px;padding:5px;'+(eColFutura?'opacity:0.45':'')+'">'
      +headerHtml
      +'<table style="width:100%;border-collapse:collapse"><thead><tr style="background:#f0f4f8">'
      +'<th style="text-align:left;padding:1px 3px;font-size:7px;color:#111">Disciplina</th>'
      +'<th style="color:#111;font-size:7px;text-align:center">MT1</th>'
      +'<th style="color:#111;font-size:7px;text-align:center">MT2</th>'
      +'<th style="color:#111;font-size:7px;text-align:center">MT3</th>'
      +'<th style="color:#111;font-size:7px;text-align:center;background:#dbeafe">MFD</th>'
      +(isExameCl_ter&&!eColFutura
        ? '<th style="color:#111;font-size:7px;text-align:center;background:#fef9c3">NE</th>'
          +'<th style="color:#111;font-size:7px;text-align:center;background:#d1fae5;font-weight:bold">MT</th>'
          +'<th style="color:#111;font-size:7px;text-align:center;background:#fce7f3">REC</th>'
        : '')
      +'</tr></thead><tbody>'+(isExameCl_ter&&!eColFutura?lnsExame:lns)+'</tbody></table>'
      +(sitCol
        ? '<div style="margin-top:6px;padding:3px 5px;background:'+(sitColColor==='#dc2626'?'rgba(220,38,38,.08)':'rgba(21,128,61,.08)')+';border-radius:4px;border:1px solid '+sitColColor+'">'
          +'<div style="font-size:8px;font-weight:bold;color:#555;margin-bottom:1px">OBSERVAÇÃO:</div>'
          +'<div style="font-size:9px;font-weight:800;color:'+sitColColor+';text-align:center">'+sitCol+'</div>'
          +'</div>'
        : '<div style="margin-top:6px;padding:3px 5px;background:#f9f9f9;border-radius:4px;border:1px solid #e5e7eb;min-height:28px">'
          +'<div style="font-size:8px;font-weight:bold;color:#ccc;margin-bottom:1px">OBSERVAÇÃO:</div>'
          +'<div style="font-size:9px;color:#ddd;text-align:center">—</div>'
          +'</div>')
      +'<div style="margin-top:6px;border-top:1px dashed #ccc;padding-top:4px">'
      +'<div style="text-align:center">'
      +'<div style="font-size:7px;margin-bottom:12px;color:#666">Director(a) de Turma</div>'
      +'<div style="border-top:1px solid #333;margin:0 6px;margin-bottom:2px"></div>'
      +'<div style="font-size:7px;color:#111">'+dtN+'</div>'
      +'</div>'
      +'<div style="margin-top:8px;font-size:7px;color:#666;text-align:center">Data: ___/___/______</div>'
      +'</div>'
      +'</div>';
  }  // fim do for loop das classes
  const cab = gerarCab(false,'termo', { classe:a.classe, turma:a.turma, periodo:a.periodo||'', sala: ((S.directores||[]).find(d=>d.classe===a.classe&&d.turma===a.turma)||{}).sala||'', dirTurma: ((S.directores||[]).find(d=>d.classe===a.classe&&d.turma===a.turma)||{}).nome||'' });
  const dadosPessoais=`<div style="border:1px solid #ccc;border-radius:4px;padding:10px 12px;margin-bottom:10px;font-family:Arial,sans-serif;font-size:10px;color:#111;line-height:2.0">
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #ddd;padding:5px 0">
      <span style="flex:2"><strong>Nome do Aluno:</strong> ${a.nome}</span>
      <span style="flex:1;margin-left:10px"><strong>Pai:</strong> ${a.pai||'___________________'}</span>
      <span style="flex:1;margin-left:10px"><strong>Mãe:</strong> ${a.mae||'___________________'}</span>
    </div>
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #ddd;padding:5px 0">
      <span style="flex:1"><strong>Data Nasc.:</strong> ${fmtDate(a.dnasc)}</span>
      <span style="flex:1;margin-left:10px"><strong>Município:</strong> ${a.mun||'______________'}</span>
      <span style="flex:1;margin-left:10px"><strong>Província:</strong> ${a.prov||'______________'}</span>
    </div>
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #ddd;padding:5px 0">
      <span style="flex:1"><strong>Nº BI:</strong> ${a.bi||'_____________________'}</span>
      <span style="flex:1;margin-left:10px"><strong>Data Emissão:</strong> ${fmtDate(a.biDat)}</span>
      <span style="flex:2;margin-left:10px"><strong>Local Emissão:</strong> ${a.biLoc||'_____________________'}</span>
    </div>
    <div style="display:flex;justify-content:space-between;padding:5px 0">
      <span style="flex:2"><strong>Encarregado:</strong> ${a.enc||'___________________'}</span>
      <span style="flex:1;margin-left:10px"><strong>Contacto:</strong> ${a.tel||'______________'}</span>
    </div>
  </div>`;
  const barraEdicao = modoEdicao
    ? '<div style="display:flex;gap:8px;align-items:center;padding:8px 10px;background:#eff6ff;border:1px solid #93c5fd;border-radius:6px;margin-bottom:10px" class="no-print">'
      + '<span style="font-size:12px;color:#1d4ed8;font-weight:600">✏️ Modo de Edição — Altere as MTs e os dados das matrículas históricas</span>'
      + '<button id="btn-ter-salvar" class="btn btn-p btn-sm" style="margin-left:auto">💾 Guardar Alterações</button>'
      + '<button id="btn-ter-cancelar" class="btn btn-s btn-sm">✕ Cancelar</button>'
      + '</div>'
    : '';
  $('ter-preview').innerHTML =
    barraEdicao
    +'<div id="ter-print-area" data-sge-classe="'+escAttr(a.classe)+'" data-sge-turma="'+escAttr(a.turma)+'" class="print-zone" style="background:white;color:#111;padding:14px;border-radius:8px;border:1px solid var(--br)">'
    +cab
    +'<h3 style="text-align:center;font-family:Arial;margin:6px 0 8px;font-size:13px;font-weight:bold;letter-spacing:1px;color:#111">TERMO DE FREQUÊNCIA</h3>'
    +dadosPessoais
    +'<div style="display:flex;gap:6px;margin-bottom:7px">'+cols+'</div>'
    +'<div style="border-top:2px solid #ccc;padding-top:8px;font-family:Arial">'
    +gerarSigs('termo')
    +'</div>'
    +'</div>';

  if (modoEdicao) {
    // Actualizar MFD em tempo real ao editar MTs
    document.querySelectorAll('.ter-edit-inp,.ter-history-edit-inp').forEach(inp => {
      inp.addEventListener('input', () => {
        const row = inp.closest('tr');
        if (!row) return;
        const aid = inp.dataset.aid, ano = inp.dataset.ano, disc = inp.dataset.disc;
        const mt1El = row.querySelector('[data-campo="mt1"]');
        const mt2El = row.querySelector('[data-campo="mt2"]');
        const mt3El = row.querySelector('[data-campo="mt3"]');
        const mt1 = mt1El && mt1El.value !== '' ? parseFloat(mt1El.value) : null;
        const mt2 = mt2El && mt2El.value !== '' ? parseFloat(mt2El.value) : null;
        const mt3 = mt3El && mt3El.value !== '' ? parseFloat(mt3El.value) : null;
        const mfd = calcMFD(mt1, mt2, mt3);
        // Encontrar célula MFD desta linha
        const cells = row.querySelectorAll('td');
        if (cells.length >= 5) {
          const mfdCell = cells[4];
          mfdCell.textContent = mfd != null ? Math.round(mfd) : '--';
          mfdCell.style.color = (mfd !== null && Math.round(mfd) < 10) ? '#dc2626' : '#1d4ed8';
        }
      });
    });

    document.getElementById('btn-ter-cancelar').addEventListener('click', () => {
      previewTermo(aid, false);
    });

    document.getElementById('btn-ter-salvar').addEventListener('click', async () => {
      try{await salvarEdicaoTermo(aid);}catch(error){console.error('[Termos] Falha ao guardar edição:',error);toast(error.message||'Não foi possível guardar o Termo.','error');}
    });
  }
}

// ══ salvarEdicaoTermo: guarda as MTs editadas no termo e propaga ══
async function salvarEdicaoTermo(aid) {
  const inputs = document.querySelectorAll('.ter-edit-inp');
  const historyInputs = Array.from(document.querySelectorAll('.ter-history-edit-inp'));
  const historyMetaInputs = Array.from(document.querySelectorAll('.ter-history-meta'));
  const historySlots = new Map();
  historyMetaInputs.forEach(input=>{
    const slot=input.dataset.classSlot;
    if(!historySlots.has(slot))historySlots.set(slot,{currentStudentId:input.dataset.currentStudentId,enrollmentId:input.dataset.enrollmentId||'',meta:{}});
    historySlots.get(slot).meta[input.dataset.field]=input.value;
  });
  historyInputs.forEach(input=>{
    const slot=input.dataset.classSlot;
    if(!historySlots.has(slot))historySlots.set(slot,{currentStudentId:input.dataset.currentStudentId,meta:{},grades:new Map()});
    const state=historySlots.get(slot);
    if(!state.grades)state.grades=new Map();
    const code=input.dataset.disciplineCode;
    if(!state.grades.has(code))state.grades.set(code,{
      discipline_code:code,discipline_name:input.dataset.disciplineName,
      discipline_variant:input.dataset.disciplineVariant||'',mt1:null,mt2:null,mt3:null
    });
    const grade=state.grades.get(code);
    const value=input.value===''?null:Number(input.value);
    if(value!==null&&(!Number.isFinite(value)||value<0||value>20))throw new Error('Nota inválida em '+grade.discipline_name+': use um valor entre 0 e 20.');
    grade[input.dataset.campo]=value;
  });
  let historicalSaved=0;
  if(historySlots.size){
    if(!window.AcademicHistory||typeof window.AcademicHistory.saveManualTermData!=='function')throw new Error('O módulo do Histórico Escolar ainda não está disponível. Actualize a página.');
    const classCodes=new Set();
    const payloads=[];
    for(const [slot,state] of historySlots){
      const enrollment={
        enrollment_id:state.enrollmentId||null,
        class_code:state.meta.class_code||slot,
        school_year:(state.meta.school_year||'').trim(),
        group_name:(state.meta.group_name||'').trim(),
        order_number:(state.meta.order_number||'').trim(),
        shift:(state.meta.shift||'').trim(),
        foreign_language:state.meta.foreign_language||''
      };
      if(!enrollment.school_year)throw new Error('Indique o ano lectivo da matrícula histórica da classe '+enrollment.class_code+'.');
      if(classCodes.has(enrollment.class_code))throw new Error('A mesma classe foi seleccionada em mais de uma coluna do Termo.');
      classCodes.add(enrollment.class_code);
      const grades=[...(state.grades||new Map()).values()].map(grade=>grade.discipline_code==='lingua_estrangeira'&&enrollment.foreign_language?{...grade,discipline_variant:enrollment.foreign_language}:grade);
      if(!grades.length)throw new Error('Não existem disciplinas para guardar na matrícula histórica '+enrollment.class_code+'.');
      if(grades.some(grade=>grade.discipline_code==='lingua_estrangeira')&&!enrollment.foreign_language)throw new Error('Seleccione Francês ou Inglês na matrícula histórica da classe '+enrollment.class_code+'.');
      payloads.push({
        currentStudentId:state.currentStudentId||aid,
        enrollment,grades,
        reason:'Edição manual no Termo de Frequência; MFD recalculado a partir de MT1, MT2 e MT3.'
      });
    }
    for(const payload of payloads){
      const result=await window.AcademicHistory.saveManualTermData(payload);
      historicalSaved+=Number(result?.grades_updated||payload.grades.length);
    }
    toast('Histórico escolar guardado: '+payloads.length+' matrícula(s), '+historicalSaved+' conjuntos de classificações.','success');
  }
  if (!inputs.length) {
    try{await previewTermo(aid,false);}
    catch(error){console.error('[Termos] Dados guardados, mas a pré-visualização não foi actualizada:',error);toast('As alterações foram guardadas no Supabase, mas a pré-visualização não foi actualizada: '+(error.message||''),'warning');}
    return;
  }

  const alteracoes = {}; // chave: "aid|disc|ano" → {mt1,mt2,mt3}
  inputs.forEach(inp => {
    const key = inp.dataset.aid + '|' + inp.dataset.disc + '|' + inp.dataset.ano;
    if (!alteracoes[key]) alteracoes[key] = { aid: inp.dataset.aid, disc: inp.dataset.disc, ano: inp.dataset.ano };
    const v = inp.value !== '' ? parseFloat(inp.value) : null;
    if (v !== null && (v < 0 || v > 20)) { toast('Nota fora do intervalo 0–20: ' + v, 'error'); return; }
    alteracoes[key][inp.dataset.campo] = v;
  });

  let guardadas = 0;
  for (const k of Object.keys(alteracoes)) {
    const { aid: aId, disc, ano, mt1, mt2, mt3 } = alteracoes[k];
    const id = notaKey(aId, disc, ano);
    let n = await dbGet('notas', id).catch(() => null);
    if (!n || Array.isArray(n) || typeof n !== 'object') n = { id, alunoId: aId, disciplina: disc, anoLectivo: ano,
      mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null };
    // Garantir que campos undefined ficam null
    ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3'].forEach(c => { if (n[c] === undefined) n[c] = null; });
    n.id = id;

    // ── Back-calcular MAC a partir do novo MT ──────────────────────────────
    // Fórmula: MT = (MAC + NPT) / 2  →  MAC_novo = 2 * MT_novo - NPT
    // Se MAC e NPT estiverem ambos vazios, gerar valores aleatórios cuja média = MT
    function _backCalcMAC(mtVal, nptAtual, macAtual) {
      const npt = pNota(nptAtual);
      const mac = pNota(macAtual);
      if (npt !== null) {
        // NPT existe → calcular MAC
        return Math.max(0, Math.min(20, Math.round((2 * mtVal - npt) * 100) / 100));
      } else if (mac !== null) {
        // MAC existe mas NPT não → não mexer no MAC
        return mac;
      } else {
        // Ambos vazios → gerar aleatoriamente para que (mac+npt)/2 = mtVal
        // NPT = random entre max(0, 2*mt-20) e min(20, 2*mt)
        const minNpt = Math.max(0, Math.ceil(2 * mtVal - 20));
        const maxNpt = Math.min(20, Math.floor(2 * mtVal));
        const nptRand = minNpt + Math.round(Math.random() * (maxNpt - minNpt));
        const macRand = Math.round((2 * mtVal - nptRand) * 100) / 100;
        return { mac: Math.max(0, Math.min(20, macRand)), npt: nptRand };
      }
    }
    if (mt1 !== undefined && mt1 !== null) {
      n.mt1 = mt1;
      const res1 = _backCalcMAC(mt1, n.npt1, n.mac1);
      if (typeof res1 === 'object') { n.mac1 = res1.mac; n.npt1 = res1.npt; }
      else n.mac1 = res1;
    }
    if (mt2 !== undefined && mt2 !== null) {
      n.mt2 = mt2;
      const res2 = _backCalcMAC(mt2, n.npt2, n.mac2);
      if (typeof res2 === 'object') { n.mac2 = res2.mac; n.npt2 = res2.npt; }
      else n.mac2 = res2;
    }
    if (mt3 !== undefined && mt3 !== null) {
      n.mt3 = mt3;
      const res3 = _backCalcMAC(mt3, n.npt3, n.mac3);
      if (typeof res3 === 'object') { n.mac3 = res3.mac; n.npt3 = res3.npt; }
      else n.mac3 = res3;
    }
    // ──────────────────────────────────────────────────────────────────────

    n._updatedAt = Date.now();
    n._editadoNoTermo = true; // marca para identificar edições do termo
await dbPut('notas', n);   // IndexedDB cache
    guardadas++;
  }

  scheduleAutoSync();
  logAction('edicao', 'alunos', 'Notas editadas no Termo de Frequência do aluno ID:' + aid);
  toast(guardadas + ' nota(s) guardada(s)! MAC(s) ajustado(s) automaticamente.', 'success');

  // ── Perguntar sobre anos anteriores APENAS se alguma edição foi numa coluna de ano anterior ──
  const alunoActual = await dbGet('alunos', aid);
  if (alunoActual) {
    const todosAlunos = await getAllAlunosAno(); // OPT-1
    // Separar edições: ano actual vs anos anteriores
    const edicoesPorAno = Object.values(alteracoes).reduce((acc, e) => {
      if (e.ano === S.ano) acc.atual.push(e);
      else acc.anterior.push(e);
      return acc;
    }, { atual: [], anterior: [] });

    if (edicoesPorAno.anterior.length > 0) {
      // Há edições em colunas de anos anteriores → perguntar sobre actualizar Mini-Pautas
      if (confirm('Actualizar os dados nas Mini-Pautas dos anos anteriores?')) {
        const anosAnteriores = todosAlunos.filter(x =>
          x.anoLectivo !== S.ano &&
          (x.masterId === alunoActual.masterId || x.processo === alunoActual.processo)
        );
        for (const aHist of anosAnteriores) {
          for (const e of edicoesPorAno.anterior) {
            if (e.ano === aHist.anoLectivo) {
              const id = notaKey(aHist.id, e.disc, aHist.anoLectivo);
              let n = await dbGet('notas', id).catch(() => null);
              if (!n || Array.isArray(n) || typeof n !== 'object') n = { id, alunoId: aHist.id, disciplina: e.disc, anoLectivo: aHist.anoLectivo,
                mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null };
              ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3'].forEach(c => { if (n[c] === undefined) n[c] = null; });
              n.id = id;
              if (e.mt1 !== undefined && e.mt1 !== null) {
                n.mt1 = e.mt1;
                const r1 = _backCalcMAC(e.mt1, n.npt1, n.mac1);
                if (typeof r1 === 'object') { n.mac1 = r1.mac; n.npt1 = r1.npt; } else n.mac1 = r1;
              }
              if (e.mt2 !== undefined && e.mt2 !== null) {
                n.mt2 = e.mt2;
                const r2 = _backCalcMAC(e.mt2, n.npt2, n.mac2);
                if (typeof r2 === 'object') { n.mac2 = r2.mac; n.npt2 = r2.npt; } else n.mac2 = r2;
              }
              if (e.mt3 !== undefined && e.mt3 !== null) {
                n.mt3 = e.mt3;
                const r3 = _backCalcMAC(e.mt3, n.npt3, n.mac3);
                if (typeof r3 === 'object') { n.mac3 = r3.mac; n.npt3 = r3.npt; } else n.mac3 = r3;
              }
              n._updatedAt = Date.now();
await dbPut('notas', n);   // IndexedDB cache
            }
          }
        }
        scheduleAutoSync();
        toast('Mini-Pautas dos anos anteriores actualizadas!', 'success');
      }
    }
    // Edições no ano actual → sem necessidade de perguntar (já foram guardadas acima)
  }

  // Recarregar o preview sem confundir uma falha de leitura com falha de gravação.
  try{await previewTermo(aid,false);}
  catch(error){console.error('[Termos] Dados guardados, mas a pré-visualização não foi actualizada:',error);toast('As alterações foram guardadas, mas a pré-visualização não foi actualizada: '+(error.message||''),'warning');}
  // Recarregar abas abertas que dependem de notas
  const activeTab = document.querySelector('.tab-pane.active');
  if (activeTab) {
    const tabId = activeTab.id.replace('tab-', '');
    if (tabId === 'minipautas') loadMP();
    else if (tabId === 'pautastrim') loadPT();
    else if (tabId === 'pautageral') loadPG();
    else if (tabId === 'conselho') loadConselho();
  }
}

function anoAnt_str(ano) {
  const p = ano.split('/');
  if (p.length === 2) return (parseInt(p[0])-1)+'/'+(parseInt(p[1])-1);
  return String(parseInt(ano)-1);
}

// ========== ESTATÍSTICA ==========
async function loadEst(options){
  const opts=options||{};
  const c=gv('est-cls'), t=gv('est-trm'), tri=gv('est-tri');
  const clearStats=message=>{
    window._estDataAtual=null;
    ['est-tbody','est-dis-tbody','est-risco-lista','est-progress-bars'].forEach(id=>{
      const el=$(id);if(el)el.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>'+message+'</h3></div>';
    });
    ['kpi-total','kpi-taxa-ap','kpi-media','kpi-disc-crit'].forEach(id=>{const el=$(id);if(el)el.textContent='—';});
    const host=$('est-matricula-aproveitamento-list');if(host)host.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>'+message+'</h3></div>';
  };
  if(!c||!t){
    clearStats('Seleccione a classe e a turma para carregar as estatísticas.');
    await loadHonra();
    return;
  }
  if (_sgeIsTeacherUser(currentUser) && (!_sgeTeacherCanAccessDirectorTab('estatistica') || !_sgeTeacherIsDirectorOfClass(c,t))) {
    clearStats('Apenas pode consultar a Estatística das turmas em que é Director de Turma e que lhe foram autorizadas.');
    return;
  }
  if(!opts.skipStatsCache){
    const statsCacheKey='sge_stats_turma_v2|'+String(S.ano||'')+'|'+String(c)+'|'+String(t);
    const statsCache=await dbGet('cfg',statsCacheKey);
    if(statsCache&&statsCache.v&&statsCache.v.year===String(S.ano||'')&&statsCache.v.source&&
       Array.isArray(statsCache.v.source.students)&&Array.isArray(statsCache.v.source.notes)){
      window._estDataAtual={ano:S.ano,classe:c,turma:t,alunos:statsCache.v.source.students,notas:statsCache.v.source.notes};
      await loadEst({skipStatsCache:true,useCachedSource:true});
      if(window.SGEStatistics&&typeof window.SGEStatistics.render==='function')await window.SGEStatistics.render();
      return;
    }
  }
  const loadCharts = window.SGELazy && window.SGELazy.loadCharts;
  if (typeof Chart !== 'function' && typeof loadCharts === 'function') {
    try { await loadCharts(); }
    catch (error) { console.warn('[SGE] Gráficos da Estatística indisponíveis:', error && error.message || error); }
  }
  let alunos = opts.useCachedSource&&window._estDataAtual&&Array.isArray(window._estDataAtual.alunos)
    ?window._estDataAtual.alunos
    :(await getAllAlunosAno()).filter(a=>String(a.classe||'')===String(c)&&String(a.turma||'')===String(t));
  if(!alunos.length){
    window._estDataAtual=null;
    ['est-tbody','est-dis-tbody','est-risco-lista','est-progress-bars'].forEach(id=>{
      const el=$(id); if(el) el.innerHTML='<div class="empty"><div class="empty-ico">📊</div><h3>Nenhum aluno encontrado</h3></div>';
    });
    ['kpi-total','kpi-taxa-ap','kpi-media','kpi-disc-crit'].forEach(id=>{ const el=$(id); if(el) el.textContent='—'; });
    return;
  }
  const notas = opts.useCachedSource&&window._estDataAtual&&Array.isArray(window._estDataAtual.notas)
    ?window._estDataAtual.notas
    :(await Promise.all(alunos.map(a=>dbByIdx('notas','aid',a.id)))).flat();
  const notasMap = _buildNotasMap(notas);

  // A classificação estatística usa o mesmo motor da tabela Matrícula e Aproveitamento.
  function _sgeStatisticsStatus(a, triNum) {
    const api=window.SGEStatistics;
    if(api&&typeof api.classifyStudent==='function'){
      const status=api.classifyStudent(a,triNum,notasMap,S.ano);
      return ({approved:'Apto/a',review:'Recurso',failed:'Não Apto/a',dropout:'Desistido/a',deceased:'Falecido/a',transferred:'Transferido/a'})[status]||'Por Apurar';
    }
    const markedRaw=a._desistidoTri,markedText=String(markedRaw).toLowerCase(),marked=Number(markedRaw);
    if(markedRaw===true||markedText==='true'||(Number.isInteger(marked)&&marked>=1&&marked<=3&&marked<=triNum))return 'Desistido/a';
    return '';
  }
  function _isDesistidoEst(a) {
    return _sgeStatisticsStatus(a,3)==='Desistido/a';
  }
  function _calcSitTriEst(a, triNum) {
    const shared=_sgeStatisticsStatus(a,triNum);
    if(shared)return shared;
    const dd2=_sgeDiscsResultado(a);
    let neg2=0,semNota=0,negativaPortugues=false,negativaMatematica=false;
    dd2.forEach(d2=>{
      const n2=getN_map(notasMap,a.id,d2,S.ano);
      let raw=n2['mt'+triNum];
      if((raw===null||raw===undefined||raw==='')&&(n2['mac'+triNum]!==null&&n2['mac'+triNum]!==undefined&&n2['mac'+triNum]!==''||n2['npt'+triNum]!==null&&n2['npt'+triNum]!==undefined&&n2['npt'+triNum]!==''))raw=calcMT(n2['mac'+triNum],n2['npt'+triNum]);
      const v=raw===null||raw===undefined||raw===''?null:Number(raw);
      const negativa=v===null||!Number.isFinite(v)||v<10;
      if(negativa){neg2++;if(v===null||!Number.isFinite(v))semNota++;}
      if(negativa&&_normDisc(d2)==='Língua Portuguesa')negativaPortugues=true;
      if(negativa&&_normDisc(d2)==='Matemática')negativaMatematica=true;
    });
    if(a.classe!=='9'&&a.classe!=='EJA2'&&dd2.length>0&&semNota>=Math.min(5,dd2.length))return 'Desistido/a';
    return neg2>=3||(negativaPortugues&&negativaMatematica)?'Não Apto/a':'Apto/a';
  }

  // ── 1. Situações — Pauta Trimestral (se filtro activo) ou Pauta Geral ──────
  const count={approved:{M:0,F:0,U:0},review:{M:0,F:0,U:0},failed:{M:0,F:0,U:0},dropout:{M:0,F:0,U:0},deceased:{M:0,F:0,U:0},transferred:{M:0,F:0,U:0}};
  const situacoes={};
  const sexOf=a=>{
    const value=String(a.sexo||a.genero||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
    return value==='F'||value.startsWith('FEM')?'F':value==='M'||value.startsWith('MASC')?'M':'U';
  };
  for(const a of alunos){
    let sit;
    if(tri)sit=_calcSitTriEst(a,parseInt(tri));
    else{
      const shared=_sgeStatisticsStatus(a,3);
      sit=shared||await calcSit(a,notas,S.ano);
    }
    situacoes[a.id]=sit;
    const sex=sexOf(a);
    if(sit==='Apto/a'||sit==='Transita')count.approved[sex]++;
    else if(sit==='Desistido/a')count.dropout[sex]++;
    else if(sit==='Recurso')count.review[sex]++;
    else if(sit==='Falecido/a')count.deceased[sex]++;
    else if(sit==='Transferido/a')count.transferred[sex]++;
    else count.failed[sex]++;
  }
  const sum=o=>o.M+o.F+o.U;
  const mat={M:0,F:0,U:0};
  ['M','F','U'].forEach(sex=>mat[sex]=count.approved[sex]+count.review[sex]+count.failed[sex]+count.dropout[sex]+count.deceased[sex]);
  const matM=mat.M,matF=mat.F,matU=mat.U,total=sum(mat);
  const apM=count.approved.M,apF=count.approved.F,apU=count.approved.U;
  const repM=count.failed.M,repF=count.failed.F,repU=count.failed.U;
  const reviewM=count.review.M,reviewF=count.review.F,reviewU=count.review.U;
  const desM=count.dropout.M,desF=count.dropout.F,desU=count.dropout.U;
  const deadM=count.deceased.M,deadF=count.deceased.F,deadU=count.deceased.U;
  const transferM=count.transferred.M,transferF=count.transferred.F,transferU=count.transferred.U;
  const apTot=sum(count.approved),repTot=sum(count.failed),reviewTot=sum(count.review),desTot=sum(count.dropout);
  const deadTot=sum(count.deceased),transferTot=sum(count.transferred);
  const avalM=apM+repM+reviewM,avalF=apF+repF+reviewF,avalU=apU+repU+reviewU,avalTot=avalM+avalF+avalU;
  const taxaAp = avalTot>0 ? Math.round(apTot/avalTot*100) : 0;

  // ── 2. KPI Cards ──────────────────────────────────────────────────────────
  const _sv=(id,v)=>{ const el=$(id); if(el) el.textContent=v; };
  _sv('kpi-total', total);
  _sv('kpi-genero', 'M: '+matM+' · F: '+matF+' · S/sexo: '+matU);
  _sv('kpi-taxa-ap', taxaAp+'%');
  _sv('kpi-ap-n', apTot+' aprovados de '+avalTot+' avaliados'+(tri?' ('+tri+'º Trim.)':''));

  // Média geral da escola
  let somaMedias=0, nComMedia=0;
  alunos.forEach(a=>{
    if(['Desistido/a','Falecido/a','Transferido/a'].includes(situacoes[a.id])) return;
    const mg=calcMediaGeral(a,notasMap,S.ano);
    if(mg>0){ somaMedias+=mg; nComMedia++; }
  });
  const mediaEscola = nComMedia>0 ? (somaMedias/nComMedia).toFixed(1) : '--';
  _sv('kpi-media', mediaEscola);
  _sv('kpi-media-sub', nComMedia>0 ? (parseFloat(mediaEscola)>=10?'✅ Acima da média':'⚠️ Abaixo da média') : 'sem dados');

  // ── 3. Tabela de resumo ───────────────────────────────────────────────────
  const pct = (n,d) => d>0 ? Math.round(n/d*100)+'%' : '--';
  const tbody=$('est-tbody');
  if(tbody) tbody.innerHTML=[
    ['Matriculados',matM,matF,total,'100%','#2563eb'],
    ['Avaliados',avalM,avalF,avalTot,pct(avalTot,total),'#7c3aed'],
    ['Aprovados',apM,apF,apTot,pct(apTot,avalTot),'#16a34a'],
    ['Em Recurso',reviewM,reviewF,reviewTot,pct(reviewTot,avalTot),'#d97706'],
    ['Reprovados',repM,repF,repTot,pct(repTot,avalTot),'#dc2626'], 
    ['Desistidos',desM,desF,desTot,pct(desTot,total),'#d97706'],
    ['Falecidos',deadM,deadF,deadTot,pct(deadTot,total),'#6b7280'],
    ['Transferidos',transferM,transferF,transferTot,pct(transferTot,total+transferTot),'#0f766e'],
    ['Sexo não identificado',matU,0,matU,pct(matU,total),'#64748b'],
  ].map(([l,m,f,tot,p,cor])=>`<tr>
    <td><strong style="color:${cor}">${l}</strong></td>
    <td class="tc">${m}</td><td class="tc">${f}</td>
    <td class="tc fw7" style="color:${cor}">${tot}</td>
    <td class="tc"><span class="badge" style="background:${cor}22;color:${cor};font-weight:700">${p}</span></td>
  </tr>`).join('');

  // Barras visuais de aprovação por sexo
  const pbEl=$('est-progress-bars');
  if(pbEl){
    const barHtml=(lbl,ap,tot,cor)=>{
      if(!tot) return '';
      const p=Math.round(ap/tot*100);
      return `<div style="margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--tx2);margin-bottom:3px">
          <span>${lbl}</span><span style="font-weight:700;color:${cor}">${p}% aprovados</span>
        </div>
        <div style="height:8px;background:var(--bg2);border-radius:4px;overflow:hidden">
          <div style="height:100%;width:${p}%;background:${cor};border-radius:4px;transition:width .5s"></div>
        </div>
      </div>`;
    };
    pbEl.innerHTML=barHtml('Masculino',apM,avalM,'#3b82f6')+barHtml('Feminino',apF,avalF,'#ec4899')+barHtml('Geral',apTot,avalTot,'#22c55e');
  }

  // ── 4. Gráfico aprovação ──────────────────────────────────────────────────
  destroyChart('est-ch-ap');
  const rawAp=[[apM,reviewM,repM,desM,deadM,transferM],[apF,reviewF,repF,desF,deadF,transferF],[apU,reviewU,repU,desU,deadU,transferU]];
  window._estChApRaw=rawAp;
  const ct1=$('est-ch-ap');
  if(typeof Chart === 'function' && ct1){
    const ch=new Chart(ct1,{
      type:'bar',
      data:{
        labels:['Aprovados','Em Recurso','Reprovados','Desistidos','Falecidos','Transferidos'], 
        datasets:[
          {label:'Masc.',data:rawAp[0],backgroundColor:'rgba(59,130,246,.75)',borderRadius:5},
          {label:'Fem.',data:rawAp[1],backgroundColor:'rgba(236,72,153,.75)',borderRadius:5},
          {label:'Sexo n/d',data:rawAp[2],backgroundColor:'rgba(100,116,139,.75)',borderRadius:5}
        ]
      },
      options:{
        responsive:true,maintainAspectRatio:true,
        plugins:{legend:{position:'bottom'},tooltip:{callbacks:{}}},
        scales:{y:{beginAtZero:true,ticks:{stepSize:1}}}
      }
    });
    charts['est-ch-ap']=ch; window._estChAp=ch;
  }

  // ── 5. Evolução trimestral (linha T1→T2→T3) ───────────────────────────────
  destroyChart('est-ch-evolucao');
  const evolData=[];
  for(let tri_i=1;tri_i<=3;tri_i++){
    let ap_i=0,eval_i=0;
    alunos.forEach(a=>{
      const status=_calcSitTriEst(a,tri_i);
      if(status==='Apto/a')ap_i++;
      if(status==='Apto/a'||status==='Não Apto/a'||status==='Recurso')eval_i++;
    });
    evolData.push(eval_i?Math.round(ap_i/eval_i*100):0);
  }
  const ctEv=$('est-ch-evolucao');
  if(typeof Chart === 'function' && ctEv) charts['est-ch-evolucao']=new Chart(ctEv,{
    type:'line',
    data:{
      labels:['1º Trimestre','2º Trimestre','3º Trimestre'],
      datasets:[{
        label:'Taxa de Aprovação (%)',
        data:evolData,
        borderColor:'#22c55e',backgroundColor:'rgba(34,197,94,.1)',
        borderWidth:2.5,pointRadius:5,pointBackgroundColor:'#22c55e',
        fill:true,tension:0.3
      }]
    },
    options:{
      responsive:true,maintainAspectRatio:true,
      plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>ctx.parsed.y+'%'}}},
      scales:{y:{min:0,max:100,ticks:{callback:v=>v+'%'}}}
    }
  });

  // ── 6. Estatísticas por disciplina ───────────────────────────────────────
  const dd=alunos.length>0?_sgeDiscsResultado(alunos[0]):[...DISC_BASE,'Língua Inglesa'];
  const discStats = dd.map(d=>{
    let valsT1=[],valsT2=[],valsT3=[],valsFin=[];
    let best=null,worst=null,pos=0,neg=0;
    alunos.forEach(a=>{
      if(['Desistido/a','Falecido/a','Transferido/a'].includes(situacoes[a.id])) return;
      const n=getN_map(notasMap,a.id,d,S.ano);
      const markFor=triNum=>{
        let raw=n['mt'+triNum];
        if(raw===null||raw===undefined||raw===''){
          const mac=n['mac'+triNum],npt=n['npt'+triNum];
          if((mac!==null&&mac!==undefined&&mac!=='')||(npt!==null&&npt!==undefined&&npt!==''))raw=calcMT(mac,npt);
        }
        if(raw===null||raw===undefined||raw==='')return null;
        const number=Number(raw);return Number.isFinite(number)?number:null;
      };
      const mt1=markFor(1),mt2=markFor(2),mt3=markFor(3);
      if(mt1!==null)valsT1.push(mt1);
      if(mt2!==null)valsT2.push(mt2);
      if(mt3!==null)valsT3.push(mt3);
      const mfdFinal=calcMFD(mt1,mt2,mt3);
      let v=tri?markFor(Number(tri)):_sgeNotaFinalOficial(a,d,n,S.ano,mfdFinal,a.classe==='9'||a.classe==='EJA2');
      if(v!==null){
        valsFin.push(v);
        if(v>=10) pos++; else neg++;
        if(best===null||v>best.v) best={v,a};
        if(worst===null||v<worst.v) worst={v,a};
      }
    });
    const avg=arr=>arr.length?(arr.reduce((s,x)=>s+x,0)/arr.length).toFixed(1):'--';
    return { d, medT1:avg(valsT1), medT2:avg(valsT2), medT3:avg(valsT3),
      medFin:avg(valsFin), best, worst,
      pct:valsFin.length?Math.round(pos/valsFin.length*100):0, neg,
      medFinNum:valsFin.length?(valsFin.reduce((s,x)=>s+x,0)/valsFin.length):null };
  });

  // Disciplina crítica (menor média)
  const discComMed = discStats.filter(x=>x.medFinNum!==null);
  if(discComMed.length){
    const crit=discComMed.reduce((a,b)=>a.medFinNum<b.medFinNum?a:b);
    _sv('kpi-disc-crit', crit.d.length>18?crit.d.slice(0,16)+'…':crit.d);
    _sv('kpi-disc-crit-sub', 'Média: '+crit.medFinNum.toFixed(1)+' valores');
  }

  // Gráfico médias por disciplina — canvas mantido oculto para preservar o contrato de IDs.
  destroyChart('est-ch-dis');
  const meds=discStats.map(x=>parseFloat(x.medFin)||0);
  const ct2=$('est-ch-dis');
  if(typeof Chart === 'function' && ct2&&!ct2.parentElement?.hasAttribute('hidden')) charts['est-ch-dis']=new Chart(ct2,{
    type:'bar',
    data:{
      labels:dd.map(d=>d.length>10?d.slice(0,10)+'…':d),
      datasets:[{
        data:meds,
        backgroundColor:meds.map(v=>v>=15?'rgba(34,197,94,.8)':v>=10?'rgba(59,130,246,.75)':'rgba(239,68,68,.75)'),
        borderRadius:4
      }]
    },
    options:{
      responsive:true,maintainAspectRatio:true,indexAxis:'y',
      plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>ctx.parsed.x.toFixed(1)+' valores'}}},
      scales:{x:{min:0,max:20,ticks:{stepSize:5}},y:{ticks:{font:{size:9}}}}
    }
  });

  // Tabela detalhada por disciplina
  const dtb=$('est-dis-tbody');
  if(dtb) dtb.innerHTML=discStats.map(x=>{
    const medFc=(v,ref)=>parseFloat(v)<ref&&v!=='--'?'neg-txt':'ok-c';
    return `<tr>
      <td><strong>${x.d}</strong></td>
      <td class="tc ${medFc(x.medT1,10)}">${x.medT1}</td>
      <td class="tc ${medFc(x.medT2,10)}">${x.medT2}</td>
      <td class="tc ${medFc(x.medT3,10)}">${x.medT3}</td>
      <td class="tc fw7 ${medFc(x.medFin,10)}">${x.medFin}</td>
      <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.best?x.best.a.nome:'--'}</td>
      <td class="tc ok-c fw7">${x.best?x.best.v.toFixed(1):'--'}</td>
      <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.worst?x.worst.a.nome:'--'}</td>
      <td class="tc er-c fw7">${x.worst?x.worst.v.toFixed(1):'--'}</td>
      <td class="tc"><span class="badge ${x.pct>=50?'b-ok':'b-er'}">${x.pct}%</span></td>
      <td class="tc ${x.neg>0?'er-c fw7':''}">${x.neg>0?x.neg:'—'}</td>
    </tr>`;
  }).join('');

  // ── 8. Alunos em risco ────────────────────────────────────────────────────
  const riscoEl=$('est-risco-lista');
  const riscoCount=$('est-risco-count');
  const riscoAlunos=[];
  alunos.forEach(a=>{
    if(['Desistido/a','Falecido/a','Transferido/a'].includes(situacoes[a.id])) return;
    const dd2=discs(a); let neg=0;
    dd2.forEach(d=>{
      const n=getN_map(notasMap,a.id,d,S.ano);
      const mfdFinal=calcMFD(n.mt1,n.mt2,n.mt3);
      const v=tri?n['mt'+tri]:_sgeNotaFinalOficial(a,d,n,S.ano,mfdFinal,a.classe==='9'||a.classe==='EJA2');
      if(v!==null&&v<10) neg++;
    });
    if(neg>=2) riscoAlunos.push({a,neg});
  });
  riscoAlunos.sort((a,b)=>b.neg-a.neg);
  if(riscoCount) riscoCount.textContent=riscoAlunos.length+' aluno(s)';
  if(riscoEl){
    if(!riscoAlunos.length){
      riscoEl.innerHTML='<div class="empty" style="padding:20px"><div class="empty-ico">✅</div><h3>Nenhum aluno em risco</h3></div>';
    } else {
      riscoEl.innerHTML='<div class="tbl-wrap"><table><thead><tr><th>Nome</th><th>Classe</th><th>Turma</th><th>Nº Negativas</th><th>Situação</th></tr></thead><tbody>'
        +riscoAlunos.map(({a,neg})=>`<tr>
          <td><strong>${a.nome}</strong></td>
          <td>${cls(a.classe)}</td>
          <td class="tc">Turma ${a.turma}</td>
          <td class="tc"><span class="badge b-er" style="font-weight:800;font-size:12px">${neg}</span></td>
          <td>${sitBadge(situacoes[a.id])}</td>
        </tr>`).join('')+'</tbody></table></div>';
    }
  }

  // Histograma mantido apenas como elemento de compatibilidade; a secção já não é apresentada.
  const ctH=$('est-ch-hist');
  if(typeof Chart === 'function' && ctH&&!ctH.parentElement?.hasAttribute('hidden')){
    destroyChart('est-ch-hist');
    const FAIXAS=[
      {label:'0–4',min:0,max:4.99,cor:'rgba(220,38,38,.75)'},
      {label:'5–9',min:5,max:9.99,cor:'rgba(249,115,22,.75)'},
      {label:'10–12',min:10,max:12.99,cor:'rgba(245,158,11,.75)'},
      {label:'13–14',min:13,max:14.99,cor:'rgba(59,130,246,.75)'},
      {label:'15–17',min:15,max:17.99,cor:'rgba(34,197,94,.75)'},
      {label:'18–20',min:18,max:20,cor:'rgba(16,185,129,.8)'}
    ];
    const histCounts=FAIXAS.map(()=>0);
    alunos.forEach(a=>{
      if(situacoes[a.id]==='Desistido/a')return;
      const mg=calcMediaGeral(a,notasMap,S.ano);
      FAIXAS.forEach((f,i)=>{if(mg>=f.min&&mg<=f.max)histCounts[i]++;});
    });
    charts['est-ch-hist']=new Chart(ctH,{
      type:'bar',
      data:{labels:FAIXAS.map(f=>f.label),datasets:[{label:'Alunos',data:histCounts,backgroundColor:FAIXAS.map(f=>f.cor),borderRadius:5}]},
      options:{responsive:true,maintainAspectRatio:true,plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>ctx.parsed.y+' aluno(s)'}}},scales:{y:{beginAtZero:true,ticks:{stepSize:1}}}}
    });
  }

  // Guardar dados para export/print
  window._estDataAtual={ano:S.ano,classe:c,turma:t,alunos,notas,discStats,taxaAp,apTot,repTot,desTot,mediaEscola,riscoAlunos};

}

function toggleEstChart(mode) {
  const absBtn = document.getElementById('est-ch-abs-btn');
  const pctBtn = document.getElementById('est-ch-pct-btn');
  if (absBtn) absBtn.classList.toggle('active', mode==='abs');
  if (pctBtn) pctBtn.classList.toggle('active', mode==='pct');
  const ch = window._estChAp;
  if (!ch) return;
  const datasets = ch.data.datasets;
  if (!window._estChApRaw) return;
  const raw = window._estChApRaw;
  if (mode === 'pct') {
    const totals = raw[0].map((_,i) => raw.reduce((s,d) => s+d[i], 0) || 1);
    datasets.forEach((ds, di) => { ds.data = raw[di].map((v,i) => Math.round(v/totals[i]*100)); });
    ch.options.plugins.tooltip.callbacks = { label: ctx => ctx.dataset.label+': '+ctx.parsed.y+'%' };
  } else {
    datasets.forEach((ds, di) => { ds.data = raw[di]; });
    ch.options.plugins.tooltip.callbacks = {};
  }
  ch.update();
}


let _honraLoadPromise = null;
function loadHonra(alunos,notas){
  if(_honraLoadPromise)return _honraLoadPromise;
  _honraLoadPromise=_loadHonra(alunos,notas).finally(()=>{_honraLoadPromise=null;});
  return _honraLoadPromise;
}
async function _loadHonra(alunos,notas){
  const cont=$('honra-container');
  const tri=honraTri;

  // O Quadro de Honra é o único conteúdo carregado ao abrir a aba.
  // Reutilizar o snapshot IndexedDB até uma alteração de alunos/notas o invalidar.
  const cacheKey='sge_honra_v1|'+String(S.ano||'')+'|'+String(tri||'geral');
  const cached=await dbGet('cfg',cacheKey).catch(()=>null);
  if(cached&&cached.v&&cached.v.year===String(S.ano||'')&&Array.isArray(cached.v.lista)){
    window._honraDataAtual={lista:cached.v.lista,tri};
    cont.innerHTML=cached.v.html||'<div class="empty"><div class="empty-ico">🏆</div><h3>Nenhum aluno com média ≥ 16</h3></div>';
    const btn=document.getElementById('btn-print-honra');
    if(btn)btn.onclick=()=>_imprimirQuadroHonra();
    const btnDocx=document.getElementById('btn-exp-docx-honra');
    if(btnDocx)btnDocx.onclick=()=>_exportarQuadroHonraDocx();
    return;
  }
  alunos = await getAllAlunosAno();
  notas = await getAllNotasAno();

  // Calcular nº de ordem de cada aluno na sua turma
  const turmasMap = new Map();
  alunos.forEach(a => {
    const key = a.classe + '_' + a.turma;
    if (!turmasMap.has(key)) turmasMap.set(key, []);
    turmasMap.get(key).push(a);
  });
  // Ordenar cada turma uma única vez e criar um índice de posições.
  // Evita executar findIndex para cada aluno (custo quadrático em turmas grandes).
  const ordemPorAluno = new Map();
  turmasMap.forEach((lista,key) => {
    const ordenados = window.sgeOrdenarAlunosPorLista(lista);
    turmasMap.set(key, ordenados);
    ordenados.forEach((aluno,index) => ordemPorAluno.set(String(aluno.id), index + 1));
  });
  // Atribuir nOrdem em tempo constante por aluno.
  alunos.forEach(a => {
    a._nOrdemTurma = ordemPorAluno.get(String(a.id)) || 0;
  });

  const m=alunos.map((a)=>{
    const dd=discs(a);
    let tot=0;
    dd.forEach(d=>{
      const n=getN(notas,a.id,d,S.ano);
      const mfdFinal=calcMFD(n.mt1,n.mt2,n.mt3);
      const v = tri ? n['mt'+tri] : _sgeNotaFinalOficial(a,d,n,S.ano,mfdFinal,a.classe==='9'||a.classe==='EJA2');
      tot += (v !== null ? v : 0);
    });
    return { a, avg: Math.round(tot/12*100)/100 };
  }).filter(x=>Math.round(x.avg)>=16).sort((a,b)=>b.avg-a.avg);

  if(!m.length){
    cont.innerHTML='<div class="empty" style="grid-column:1/-1"><div class="empty-ico">🏆</div><h3>Nenhum aluno com média ≥ 16</h3></div>';
    window._honraDataAtual={lista:[],tri};
    await dbPutRemote('cfg',{k:cacheKey,v:{year:String(S.ano||''),lista:[],html:cont.innerHTML}}).catch(error=>console.warn('[SGE Estatística] Cache do Quadro de Honra não guardada:',error));
    return;
  }

  cont.innerHTML=m.map((it,i)=>{
    const rc=i===0?'hr-g':i===1?'hr-s':i===2?'hr-b':'hr-o';
    const ri=i===0?'🥇':i===1?'🥈':i===2?'🥉':'⭐';
    const fotoHtml = it.a.foto
      ? '<img src="'+it.a.foto+'" style="width:36px;height:44px;object-fit:cover;border-radius:5px;border:1px solid var(--br2);flex-shrink:0">'
      : '<div style="width:36px;height:44px;border-radius:5px;border:1px dashed var(--br2);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;background:var(--bg2)">👤</div>';
    return '<div class="hc">'+fotoHtml+'<div class="hrank '+rc+'" style="margin-left:4px">'+ri+'</div><div style="flex:1"><div style="font-size:13px;font-weight:700">'+it.a.nome+'</div><div style="font-size:11px;color:var(--tx3)">'+cls(it.a.classe)+' · Turma '+it.a.turma+' · Nº '+it.a._nOrdemTurma+'</div></div><div class="h-avg">'+it.avg.toFixed(1)+'</div></div>';
  }).join('');

  // Guardar dados para impressão
  window._honraDataAtual = { lista: m, tri };

  await dbPutRemote('cfg',{k:cacheKey,v:{year:String(S.ano||''),lista:m,html:cont.innerHTML}}).catch(error=>console.warn('[SGE Estatística] Cache do Quadro de Honra não guardada:',error));

  // Ligar botão de impressão
  const btnPrint = document.getElementById('btn-print-honra');
  if (btnPrint) btnPrint.onclick = () => _imprimirQuadroHonra();
  const btnDocx = document.getElementById('btn-exp-docx-honra');
  if (btnDocx) btnDocx.onclick = () => _exportarQuadroHonraDocx();
}

function _imprimirQuadroHonra() {
  const data = window._honraDataAtual;
  if (!data || !data.lista || !data.lista.length) { toast('Nenhum aluno no Quadro de Honra para imprimir.','warning'); return; }
  const { lista, tri } = data;
  const triLabel = tri ? tri+'º Trimestre' : 'Ano Lectivo Completo';
  const escola = S.escola || '';
  const anoLect = S.ano || '';

  const rows = lista.map((it, i) => {
    const fotoCell = it.a.foto
      ? '<td style="padding:5px;border:1px solid #ddd;text-align:center;vertical-align:middle"><img src="'+it.a.foto+'" style="width:38px;height:48px;object-fit:cover;border-radius:4px;display:block;margin:0 auto"></td>'
      : '<td style="padding:5px;border:1px solid #ddd;text-align:center;vertical-align:middle;font-size:22px;color:#bbb">👤</td>';
    const medal = i===0?'🥇':i===1?'🥈':i===2?'🥉':'⭐';
    const avgColor = it.avg>=18?'#15803d':it.avg>=15?'#1d4ed8':'#555';
    const rowBg = i%2===0?'#fff':'#f8fafc';
    return '<tr style="background:'+rowBg+'">'
      +'<td style="padding:5px 8px;border:1px solid #ddd;text-align:center;font-size:12px;font-weight:700;color:#555">'+(i+1)+'º</td>'
      +fotoCell
      +'<td style="padding:5px 8px;border:1px solid #ddd;font-weight:700;font-size:12px">'+it.a.nome+'</td>'
      +'<td style="padding:5px 8px;border:1px solid #ddd;text-align:center;font-size:11px">'+cls(it.a.classe)+'</td>'
      +'<td style="padding:5px 8px;border:1px solid #ddd;text-align:center;font-size:11px;font-weight:600">'+it.a.turma+'</td>'
      +'<td style="padding:5px 8px;border:1px solid #ddd;text-align:center;font-size:11px;color:#555">'+(it.a._nOrdemTurma||'-')+'º</td>'
      +'<td style="padding:5px 8px;border:1px solid #ddd;text-align:center;font-weight:800;font-size:15px;color:'+avgColor+'">'+it.avg.toFixed(1)+'</td>'
      +'<td style="padding:5px 8px;border:1px solid #ddd;text-align:center;font-size:16px">'+medal+'</td>'
      +'</tr>';
  }).join('');

  // Cabeçalho da escola — linhas separadas (cab1 a cab5)
  const cab1 = S.cab1 || '';
  const cab2 = S.cab2 || '';
  const cab3 = S.cab3 || '';
  const cab4 = S.cab4 || '';
  const cab5 = S.escola || '';
  const cabLinhas = [cab1,cab2,cab3,cab4].filter(Boolean)
    .map(l => `<div class="cab-line">${l}</div>`).join('');

  const sigHonra = S.insignia ? `<div style="text-align:center;margin-bottom:6px"><img src="${S.insignia}" style="height:70px;display:inline-block;object-fit:contain"></div>` : '';
  const html = `<!DOCTYPE html><html lang="pt"><head><meta charset="UTF-8">
  <title>Quadro de Honra — ${cab5}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:Arial,sans-serif;color:#111;padding:15mm 20mm;background:#fff;font-size:12px}
    .cab{text-align:center;margin-bottom:12px;border-bottom:2px solid #1d4ed8;padding-bottom:10px}
    .cab-line{font-size:11px;font-weight:600;color:#333;line-height:1.7}
    .cab .escola{font-size:14px;font-weight:800;letter-spacing:1px;color:#111;margin-top:4px}
    .titulo{text-align:center;margin:12px 0 6px;font-size:22px;font-weight:800;letter-spacing:2px;color:#b45309}
    .subtitulo{text-align:center;font-size:11px;font-weight:700;color:#92400e;margin-bottom:14px;padding:5px 10px;background:#fffbeb;border-radius:6px;border:1px solid #f59e0b;display:inline-block;margin-left:auto;margin-right:auto}
    .sub-wrap{text-align:center;margin-bottom:14px}
    table{width:100%;border-collapse:collapse}
    thead th{background:#1d4ed8;color:#fff;padding:8px 6px;font-size:11px;text-align:center;border:1px solid #1d4ed8;white-space:nowrap}
    thead th.nome{text-align:left}
    tbody tr:hover{background:#eff6ff}
    /* A tipografia e o espaçamento são ajustados pela quantidade de alunos
       e pela altura útil da página, sem dividir uma linha de aluno. */
    table{table-layout:auto}
    tbody tr{break-inside:avoid;page-break-inside:avoid}
    tbody td{font-size:var(--honra-font,12px)!important;padding:var(--honra-pad-y,5px) var(--honra-pad-x,8px)!important;line-height:1.25}
    tbody td:nth-child(3){white-space:nowrap}
    thead th{font-size:calc(var(--honra-font,12px)*.78)!important}
    .assinatura{break-inside:avoid;page-break-inside:avoid}
    .rodape{margin-top:24px;text-align:center;font-size:9px;color:#aaa;border-top:1px solid #e5e7eb;padding-top:8px}
    @media print{
      body{padding:0}
      @page{margin:8mm 12mm}
    }
  </style>
  </head><body>
  <div class="cab">
    ${sigHonra}
    ${cabLinhas}
    <div class="escola">${cab5}</div>
    <div style="font-size:10px;color:#555;margin-top:3px">Ano Lectivo ${anoLect}</div>
  </div>
  <div class="titulo">🏆 QUADRO DE HONRA</div>
  <div class="sub-wrap"><div class="subtitulo">📅 ${triLabel} &nbsp;·&nbsp; Total: ${lista.length} aluno(s)</div></div>
  <table>
    <thead><tr>
      <th style="width:36px">Pos.</th>
      <th style="width:52px">Foto</th>
      <th class="nome">Nome Completo do Aluno</th>
      <th style="width:90px">Classe</th>
      <th style="width:55px">Turma</th>
      <th style="width:50px">Nº Ord.</th>
      <th style="width:62px">Média</th>
      <th style="width:40px">🏅</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="assinatura" style="margin:48px auto 0;text-align:center;page-break-inside:avoid;font-size:12px;line-height:1.8"><div style="font-weight:700">O Director do Colégio</div><div style="margin:8px auto 2px;letter-spacing:1px">________________________________________</div><div style="font-weight:700">Dr. Fernando César</div></div>
  <script>
    window.onload=function(){
      setTimeout(function(){
        var root=document.documentElement;
        var font=12, maxFont=26, padY=5, maxPadY=18;
        var target=260*96/25.4;
        var body=document.body;
        // Aumentar primeiro a letra; só depois aumentar o espaço vertical
        // das linhas. Assim, um único aluno não é empurrado para outra página.
        root.style.setProperty('--honra-font',font+'px');
        root.style.setProperty('--honra-pad-y',padY+'px');
        root.style.setProperty('--honra-pad-x','8px');
        while(body.scrollHeight<target && font<maxFont){
          font=Math.min(maxFont,font+0.5);
          root.style.setProperty('--honra-font',font+'px');
        }
        while(body.scrollHeight<target && padY<maxPadY){
          padY=Math.min(maxPadY,padY+1);
          root.style.setProperty('--honra-pad-y',padY+'px');
        }
        // Se ainda houver espaço, distribuí-lo pelas linhas existentes.
        // Uma lista curta (incluindo um único aluno) ocupa assim a folha
        // sem criar linhas artificiais nem dividir o registo entre páginas.
        var rows=Array.prototype.slice.call(document.querySelectorAll('tbody tr'));
        var remaining=target-body.scrollHeight;
        if(remaining>1 && rows.length && body.scrollHeight<=target){
          var extra=remaining/rows.length;
          rows.forEach(function(row){
            row.style.height=(row.getBoundingClientRect().height+extra)+'px';
            row.style.pageBreakInside='avoid';
            row.style.breakInside='avoid';
          });
        }
        window.print();
      },350);
    };
  <\/script>
  </body></html>`;

  const win = window.open('','_blank','width=900,height=700');
  if (win) { win.document.write(html); win.document.close(); }
  else toast('Popup bloqueado. Permita popups para imprimir.','warning');
}


async function _exportarQuadroHonraDocx() {
  const data = window._honraDataAtual;
  if (!data || !Array.isArray(data.lista) || !data.lista.length) {
    toast('Nenhum aluno no Quadro de Honra para exportar.', 'warning');
    return;
  }
  const btn = document.getElementById('btn-exp-docx-honra');
  if (btn) { btn.disabled = true; btn.dataset.originalText = btn.textContent; btn.textContent = '⏳ A preparar...'; }
  const esc = value => String(value == null ? '' : value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  const run = (value, size=20, bold=false, color='222222') =>
    '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="'+size+'"/><w:color w:val="'+color+'"/>'+(bold?'<w:b/>':'')+'</w:rPr><w:t xml:space="preserve">'+esc(value)+'</w:t></w:r>';
  const para = (value, size=20, bold=false, align='left', color='222222', after=60) =>
    '<w:p><w:pPr><w:jc w:val="'+align+'"/><w:spacing w:after="'+after+'"/></w:pPr>'+run(value,size,bold,color)+'</w:p>';
  const cell = (value, width, opts={}) => {
    const fill=opts.fill||'FFFFFF', align=opts.align||'center';
    const content=opts.raw||para(value,opts.size||18,!!opts.bold,align,opts.color||'222222',0);
    return '<w:tc><w:tcPr><w:tcW w:w="'+width+'" w:type="dxa"/><w:shd w:fill="'+fill+'"/><w:vAlign w:val="center"/></w:tcPr>'+content+'</w:tc>';
  };
  const widths=[520,850,4400,1250,700,850,900,650];
  const border='<w:tblBorders><w:top w:val="single" w:sz="5" w:color="B8C4D6"/><w:left w:val="single" w:sz="5" w:color="B8C4D6"/><w:bottom w:val="single" w:sz="5" w:color="B8C4D6"/><w:right w:val="single" w:sz="5" w:color="B8C4D6"/><w:insideH w:val="single" w:sz="4" w:color="D5DCE5"/><w:insideV w:val="single" w:sz="4" w:color="D5DCE5"/></w:tblBorders>';
  const header=['Pos.','Foto','Nome Completo do Aluno','Classe','Turma','Nº Ord.','Média','🏅'];
  const headerRow='<w:tr><w:trPr><w:tblHeader/></w:trPr>'+header.map((v,i)=>cell(v,widths[i],{fill:'1D4ED8',size:17,bold:true,color:'FFFFFF'})).join('')+'</w:tr>';
  const rows=data.lista.map((it,i)=>{
    const a=it.a||{}, fill=i%2===0?'FFFFFF':'F3F6FA';
    const medal=i===0?'🥇':i===1?'🥈':i===2?'🥉':'⭐';
    const avgColor=it.avg>=18?'15803D':it.avg>=15?'1D4ED8':'555555';
    return '<w:tr><w:trPr><w:cantSplit/></w:trPr>'
      +cell((i+1)+'º',widths[0],{fill,size:17,bold:true})
      +cell('👤',widths[1],{fill,size:22})
      +cell(a.nome||'',widths[2],{fill,size:19,bold:true,align:'left'})
      +cell(cls(a.classe),widths[3],{fill,size:17})
      +cell(a.turma||'',widths[4],{fill,size:17,bold:true})
      +cell((a._nOrdemTurma||'-')+'º',widths[5],{fill,size:17})
      +cell(Number(it.avg||0).toFixed(1),widths[6],{fill,size:22,bold:true,color:avgColor})
      +cell(medal,widths[7],{fill,size:21})+'</w:tr>';
  }).join('');
  const cab=[S.cab1,S.cab2,S.cab3,S.cab4].filter(Boolean).map(v=>para(v,17,true,'center','333333',20)).join('');
  const escola=para(S.escola||S.cab5||'',24,true,'center','111111',30);
  const triLabel=data.tri?data.tri+'º Trimestre':'Ano Lectivo Completo';
  const title=para('🏆 QUADRO DE HONRA',34,true,'center','B45309',50);
  const subtitle=para('📅 '+triLabel+' · Total: '+data.lista.length+' aluno(s)',20,true,'center','92400E',140);
  const table='<w:tbl><w:tblPr><w:tblW w:w="10120" w:type="dxa"/><w:tblLayout w:type="fixed"/>'+border+'</w:tblPr><w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+headerRow+rows+'</w:tbl>';
  const signature='<w:p><w:pPr><w:spacing w:before="900" w:after="80"/><w:jc w:val="center"/></w:pPr>'+run('O Director do Colégio',22,true)+'</w:p>'
    +'<w:p><w:pPr><w:jc w:val="center"/></w:pPr>'+run('________________________________________',20)+'</w:p>'
    +'<w:p><w:pPr><w:jc w:val="center"/></w:pPr>'+run('Dr. Fernando César',22,true)+'</w:p>';
  const docXml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    +'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    +cab+escola+para('Ano Lectivo '+(S.ano||''),16,false,'center','555555',100)+title+subtitle+table+signature
    +'<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="480" w:right="480" w:bottom="480" w:left="480" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>'
    +'</w:body></w:document>';
  const contentTypes='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const rootRels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  try {
    const Zip=await ensureBackupZipLibrary();
    const zip=new Zip();
    zip.file('[Content_Types].xml',contentTypes);
    zip.file('_rels/.rels',rootRels);
    zip.file('word/document.xml',docXml);
    const blob=await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
    const url=URL.createObjectURL(blob), link=document.createElement('a');
    link.href=url;
    link.download='quadro_honra_'+String(S.ano||'sge').replace(/[^a-zA-Z0-9_-]/g,'_')+'.docx';
    document.body.appendChild(link);link.click();document.body.removeChild(link);
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Quadro de Honra exportado em DOCX.','success');
  } catch(error) {
    console.error('[SGE Quadro de Honra DOCX]',error);
    toast('Não foi possível exportar o DOCX: '+(error.message||error),'error',7000);
  } finally {
    if(btn){btn.disabled=false;btn.textContent=btn.dataset.originalText||'📄 Exportar DOCX';delete btn.dataset.originalText;}
  }
}

// ========== CONFIRMAR MATRÍCULAS ==========
function anoAnt(ano){
  const p=ano.split('/');
  if(p.length===2) return (parseInt(p[0])-1)+'/'+(parseInt(p[1])-1);
  return String(parseInt(ano)-1);
}

function proxCls(c,sit){
  const aprov = sit==='Transita'||sit==='Apto/a';
  const m={'7':'8','8':'9','9':'9','EJA1':'EJA2','EJA2':'EJA2'};
  return aprov ? (m[c]||c) : c;
}

async function loadConf(){
  const ant = anoAnt(S.ano);
  const todosAlunos = await getAllAlunosAno(); // OPT-1
  let aAnt = todosAlunos.filter(a=>a.anoLectivo===ant);
  const cc=gv('cf-cls'), ct=gv('cf-trm');
  if(cc) aAnt = aAnt.filter(a=>a.classe===cc);
  if(ct) aAnt = aAnt.filter(a=>a.turma===ct);
  const notas = await getAllNotasAno(); // OPT-5
  const notasMapConf = _buildNotasMap(notas);
  const tbody=$('cf-tbody');
  if(!tbody) return;

  // Helper: detectar desistido com heurística IDÊNTICA à Pauta Geral
  function _isDesistidoConf(a) {
    if (a._desistidoTri) return true;
    const dd2 = discs(a);
    for (let t2=1; t2<=3; t2++) {
      let sem2=0;
      dd2.forEach(d2=>{
        const n2=getN_map(notasMapConf,a.id,d2,a.anoLectivo);
        if(n2['mt'+t2]===null && n2['mac'+t2]===null) sem2++;
      });
      if(sem2>=5) return true;
    }
    return false;
  }

  // Helper: calcular situação na Pauta Geral (usando notasMap para performance)
  function _calcSitConfPG(a) {
    return calcSit(a, notasMapConf, a.anoLectivo);
  }

  let rows='';
  for(const a of aAnt){
    const sit = _calcSitConfPG(a);
    const isAprov = sit==='Transita'||sit==='Apto/a';
    const isDes = sit==='Desistido/a';
    if(confirmarTipo==='aprovados' && (!isAprov || isDes)) continue;
    if(confirmarTipo==='reprovados' && (isAprov || isDes)) continue;
    if(confirmarTipo==='desistidos' && !isDes) continue;
    const jaMatric = todosAlunos.find(x=>x.processo===a.processo && x.anoLectivo===S.ano);
    rows+='<tr><td>'+a.processo+'</td><td>'+a.nome+'</td><td>'+a.sexo+'</td><td>'+cls(a.classe)+'</td><td>'+a.turma+'</td><td>'+sitBadge(sit)+'</td>'
      +'<td>'+(jaMatric?'<span class="badge b-ok">✅ Matriculado</span>':'<button class="btn btn-p btn-xs btn-cf" data-id="'+a.id+'" data-proc="'+a.processo+'" data-nome="'+escAttr(a.nome)+'" data-cls="'+a.classe+'" data-sit="'+sit+'">✅ Confirmar</button>')+'</td></tr>';
  }
  tbody.innerHTML=rows||'<tr><td colspan="7"><div class="empty"><div class="empty-ico">📝</div><h3>Nenhum aluno '+confirmarTipo+'</h3></div></td></tr>';
  tbody.querySelectorAll('.btn-cf').forEach(b=>b.addEventListener('click',()=>{
    confirmAlunoData={ id:b.dataset.id, proc:b.dataset.proc, nome:b.dataset.nome, cls:b.dataset.cls, sit:b.dataset.sit };
    const pc = proxCls(b.dataset.cls, b.dataset.sit);
    $('mo-conf-info').innerHTML = '<strong>'+b.dataset.nome+'</strong><br>'+cls(b.dataset.cls)+' → <span style="color:var(--ac2)">'+cls(pc)+'</span>';
    const sel=$('mo-conf-trm');
    sel.innerHTML='<option value="">-- Selec --</option>';
    TURMAS.forEach(t=>sel.innerHTML+='<option value="'+t+'">'+t+'</option>');
    openMo('mo-conf');
  }));
}

async function execConf(){
  if(!confirmAlunoData) return;
  const t=gv('mo-conf-trm'), p=gv('mo-conf-per');
  if(!t){ toast('Seleccione a turma.','error'); return; }
  const aOld = await dbGet('alunos', confirmAlunoData.id); if(!aOld) return;
  const sit = confirmAlunoData.sit;
  const pc = proxCls(confirmAlunoData.cls, sit);
  const masterId = aOld.masterId || uid();
  if(!aOld.masterId){ aOld.masterId=masterId; aOld._updatedAt=Date.now(); fbWrite('alunos',aOld.id,aOld); await dbPut('alunos',aOld); }
  const novo = {...aOld, id:uid(), classe:pc, turma:t, periodo:p, anoLectivo:S.ano, masterId, criadoEm:new Date().toISOString(), _updatedAt:Date.now()};
  // Registar a situação do ano anterior no novo registo para referência
  novo._sitAnoAnterior = sit;
  novo._ordemLista = _sgeNextRosterOrder(await getAllAlunosAno(), pc, t, S.ano);
  novo._clsAnterior = aOld.classe;
  novo._anoAnterior = aOld.anoLectivo;
  novo._updatedAt = Date.now();
  // Se desistido, marcar o trimestre de desistência para bloquear notas posteriores
  if (sit === 'Desistido/a') {
    const _notas4Des = await getAllNotasAno(); // OPT-5
    const _dd4Des = discs(aOld);
    let _desistidoTriNum = null;
    for(let _t=1;_t<=3;_t++){
      let _sem=0;
      _dd4Des.forEach(_d=>{const _n=getN(_notas4Des,aOld.id,_d,aOld.anoLectivo);if(_n['mt'+_t]===null&&_n['mac'+_t]===null)_sem++;});
      if(_sem>=5&&_sem>=_dd4Des.length-1){_desistidoTriNum=_t;break;}
    }
    if(_desistidoTriNum) novo._desistidoTri = _desistidoTriNum;
  }
  fbWrite('alunos', novo.id, novo); // BD primeiro
  await dbPut('alunos', novo);      // IndexedDB cache
  _invalidarCache('alunos'); // OPT-2
  scheduleAutoSync();
  const isAprov = sit==='Transita'||sit==='Apto/a';
  const msg = isAprov
    ? aOld.nome+' promovido/a de '+cls(aOld.classe)+' → '+cls(pc)+' · Turma '+t+' ('+S.ano+')'
    : aOld.nome+' mantido/a em '+cls(pc)+' · Turma '+t+' ('+S.ano+') — '+sit;
  logAction('matricula','alunos',msg);
  toast(aOld.nome+' matriculado/a na '+cls(pc)+' - Turma '+t+'!','success');
  closeMo('mo-conf'); loadConf(); loadDash();
}

async function confTodos(){
  const c=gv('cf-cls');
  if(!c){ toast('Seleccione uma classe.','error'); return; }
  const t=prompt('Turma de destino (A-R):');
  if(!t || !TURMAS.includes(t.toUpperCase())){ toast('Turma inválida.','error'); return; }
  const ant=anoAnt(S.ano);
  const todos = await getAllAlunosAno(); // OPT-1
  const notas = await getAllNotasAno(); // OPT-5
  const notasMapCT = _buildNotasMap(notas);
  let aAnt = todos.filter(a=>a.anoLectivo===ant && a.classe===c);
  const ct=gv('cf-trm'); if(ct) aAnt = aAnt.filter(a=>a.turma===ct);

  function _isDesCT(a) {
    if(a._desistidoTri) return true;
    const dd2=discs(a);
    for(let t2=1;t2<=3;t2++){let s=0;dd2.forEach(d2=>{const n2=getN_map(notasMapCT,a.id,d2,a.anoLectivo);if(n2['mt'+t2]===null&&n2['mac'+t2]===null)s++;});if(s>=5)return true;}
    return false;
  }
  function _calcSitCT(a){
    return calcSit(a, notasMapCT, a.anoLectivo);
  }

  let n=0;
  for(const a of window.sgeOrdenarAlunosPorLista(aAnt)){
    const jaMat = todos.find(x=>x.processo===a.processo && x.anoLectivo===S.ano);
    if(jaMat) continue;
    const sit = _calcSitCT(a);
    const isAprov = sit==='Transita'||sit==='Apto/a';
    const isDes = sit==='Desistido/a';
    if(confirmarTipo==='aprovados' && (!isAprov || isDes)) continue;
    if(confirmarTipo==='reprovados' && (isAprov || isDes)) continue;
    if(confirmarTipo==='desistidos' && !isDes) continue;
    const pc = proxCls(a.classe, sit);
    const masterId = a.masterId || uid();
    if(!a.masterId){ a.masterId=masterId; a._updatedAt=Date.now(); fbWrite('alunos',a.id,a); await dbPut('alunos',a); }
    const _aNY = {...a, _ordemLista:_sgeNextRosterOrder(await getAllAlunosAno(), pc, t.toUpperCase(), S.ano), id:uid(), classe:pc, turma:t.toUpperCase(), anoLectivo:S.ano, masterId, criadoEm:new Date().toISOString(), _updatedAt:Date.now()};
    fbWrite('alunos', _aNY.id, _aNY); // BD primeiro
    await dbPut('alunos', _aNY);
    _invalidarCache('alunos');
    n++;
  }
  _invalidarCache('alunos'); // OPT-2
  scheduleAutoSync();
  toast(n+' alunos matriculados!','success');
  loadConf(); loadDash();
}

// ========== EXPORTAR CONFIRMAÇÃO COMO DOCX ==========
async function exportarConfDocx() {
  const ant = anoAnt(S.ano);
  const todosAlunos = await getAllAlunosAno(); // OPT-1
  const notas = await getAllNotasAno(); // OPT-5
  const notasMapECD = _buildNotasMap(notas);
  let aAnt = todosAlunos.filter(a=>a.anoLectivo===ant);
  const cc=gv('cf-cls'), ct=gv('cf-trm');
  if(cc) aAnt = aAnt.filter(a=>a.classe===cc);
  if(ct) aAnt = aAnt.filter(a=>a.turma===ct);

  function _isDesECD(a){return !!a._desistidoTri;}
  function _calcSitECD(a){return calcSit(a,notasMapECD,a.anoLectivo);}

  const lista = [];
  for(const a of aAnt){
    const sit = _calcSitECD(a);
    const isAprov = sit==='Transita'||sit==='Apto/a';
    const isDes = sit==='Desistido/a';
    if(confirmarTipo==='aprovados' && (!isAprov || isDes)) continue;
    if(confirmarTipo==='reprovados' && (isAprov || isDes)) continue;
    if(confirmarTipo==='desistidos' && !isDes) continue;
    lista.push({ ...a, sit });
  }

  if(!lista.length){ toast('Nenhum aluno para exportar.','warning'); return; }

  const tipoLabel = confirmarTipo === 'aprovados' ? 'Aprovados' : confirmarTipo === 'reprovados' ? 'Reprovados' : 'Desistidos';
  const classeLabel = cc ? cls(cc) : 'Todas as Classes';
  const turmaLabel = ct ? 'Turma ' + ct : 'Todas as Turmas';
  const titulo = `Lista de Alunos ${tipoLabel} — ${classeLabel} · ${turmaLabel} · ${ant}`;

  // Gerar XML Word puro (sem dependências externas) — evita "conteúdo ilegível"
  const rows = lista.map((a,i) => `
    <w:tr>
      <w:tc><w:tcPr><w:tcW w:w="600" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${i+1}</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${(a.nome||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="800" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${a.sexo||''}</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${a.classe||''}</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="800" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${a.turma||''}</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${(a.sit||'').replace(/&/g,'&amp;')}</w:t></w:r></w:p></w:tc>
    </w:tr>`).join('');

  const headerRow = `
    <w:tr>
      <w:trPr><w:tblHeader/></w:trPr>
      <w:tc><w:tcPr><w:tcW w:w="600" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>Nº</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>Nome do Aluno</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="800" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>Sexo</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>Classe</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="800" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>Turma</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:tcW w:w="1600" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>Situação</w:t></w:r></w:p></w:tc>
    </w:tr>`;

  const schoolName = (S.cab1||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const schoolSub  = (S.escola||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const tituloXml  = titulo.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas"
  xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
  xmlns:v="urn:schemas-microsoft-com:vml"
  xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:w10="urn:schemas-microsoft-com:office:word"
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"
  xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"
  xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordprocessingInk"
  xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml"
  xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"
  mc:Ignorable="w14 wp14">
<w:body>
  <w:p><w:pPr><w:jc w:val="center"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:pPr>
    <w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>${schoolName}</w:t></w:r></w:p>
  ${schoolSub ? `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>${schoolSub}</w:t></w:r></w:p>` : ''}
  <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="24"/></w:rPr><w:t>${tituloXml}</w:t></w:r></w:p>
  <w:p><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>
  <w:tbl>
    <w:tblPr>
      <w:tblW w:w="9000" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/>
        <w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/>
        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/>
        <w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>
      </w:tblBorders>
    </w:tblPr>
    ${headerRow}
    ${rows}
  </w:tbl>
  <w:p><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>
  <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>Total: ${lista.length} aluno(s) ${tipoLabel.toLowerCase()}</w:t></w:r></w:p>
  <w:sectPr>
    <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="0" w:footer="0" w:gutter="0"/>
  </w:sectPr>
</w:body>
</w:document>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>
</w:styles>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  // Montar ZIP usando JSZip se disponível, senão usar Blob simples
  try {
    if (typeof JSZip !== 'undefined') {
      const zip = new JSZip();
      zip.file('[Content_Types].xml', contentTypesXml);
      zip.file('_rels/.rels', rootRelsXml);
      zip.file('word/document.xml', docXml);
      zip.file('word/styles.xml', stylesXml);
      zip.file('word/_rels/document.xml.rels', relsXml);
      const blob = await zip.generateAsync({type:'blob', mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `lista_${confirmarTipo}_${cc||'todas'}_T${ct||'todas'}_${ant.replace('/','_')}.docx`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('Lista exportada como DOCX!','success');
    } else {
      // Fallback: usar XLSX para exportar como Excel se JSZip não estiver disponível
      const wb2 = XLSX.utils.book_new();
      const aoa = [['Nº','Nome','Sexo','Classe','Turma','Situação'], ...lista.map((a,i)=>[i+1,a.nome,a.sexo,a.classe,a.turma,a.sit])];
      const ws2 = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb2, ws2, tipoLabel);
      XLSX.writeFile(wb2, `lista_${confirmarTipo}_${ant.replace('/','_')}.xlsx`);
      toast('Exportado como Excel (JSZip não disponível para DOCX).','info');
    }
  } catch(err) {
    toast('Erro ao exportar: '+err.message,'error');
  }
}

// ========== LIMPAR DADOS DE NAVEGAÇÃO (cache local SGE) ==========
async function limparDadosNavegacao() {
  const status = document.getElementById('limpar-nav-status');
  const btn = document.getElementById('btn-limpar-navegacao');

  if (!confirm('⚠️ Limpar a cache local do SGE neste navegador?\n\nSerão removidos apenas os dados locais da aplicação SGE, incluindo a base IndexedDB offline e as caches do Service Worker. A base de dados Supabase, a sessão de autenticação e os dados de outros sites não serão afectados. Será necessário voltar a sincronizar novamente as informações do SGE.')) return;

  if (btn) { btn.disabled = true; btn.textContent = '⏳ A limpar...'; }
  if (status) { status.style.display = 'block'; status.textContent = '⏳ A limpar cache do SGE...'; }
  const log = message => {
    if (status) status.textContent = message;
    console.log('[SGE-CACHE]', message);
  };

  const protectedKeys = new Set([
    'sge_supabase_config', 'sge_active_fb_config', 'sge_lic_state',
    'sge_database_projects_v1', 'sge_active_database_project_id', 'sge_school_id', 'sge_last_project_id',
    'sge_supabase_active_label', 'sge_cfg_k', 'sge_cfg_p',
    'sge_cfg_a', 'sge_cfg_l', 'sge_c_param', 'sge_lic_param'
  ]);
  const dbName = window._sgeIndexedDbName();

  try {
    // Remover apenas chaves pertencentes ao SGE; preservar ligação e licença.
    let localRemoved = 0;
    for (const key of Object.keys(localStorage)) {
      if (window._sgeIsCurrentProjectStorageKey(key) && !protectedKeys.has(key)) {
        localStorage.removeItem(key);
        localRemoved++;
      }
    }
    for (const key of Object.keys(sessionStorage)) {
      if (window._sgeIsCurrentProjectStorageKey(key) && !protectedKeys.has(key)) sessionStorage.removeItem(key);
    }

    // Cookies próprios do SGE. Cookies de autenticação Supabase (sb-*) não são tocados.
    document.cookie.split(';').forEach(cookie => {
      const name = (cookie.trim().split('=')[0] || '');
      if (/^sge/i.test(name) && !protectedKeys.has(name)) {
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Strict';
      }
    });
    log('Dados temporários do SGE removidos (' + localRemoved + ' chaves locais).');

    // Fechar a ligação antes de eliminar exclusivamente a IndexedDB actual do SGE.
    try { if (DB) DB.close(); } catch (error) {}
    DB = null;
    _dbInitPromise = null;
    await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        if (error) reject(error); else resolve();
      };
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = () => finish();
      request.onerror = () => finish(request.error || new Error('Não foi possível eliminar a cache IndexedDB do SGE.'));
      request.onblocked = () => finish(new Error('A cache IndexedDB está aberta noutro separador do SGE. Feche os outros separadores e tente novamente.'));
    });
    log('Base IndexedDB local do SGE removida.');

    // Cache Storage: apagar apenas caches identificadas pelo prefixo exclusivo do SGE.
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      const sgeCaches = cacheNames.filter(name => /^sge-/i.test(name));
      const results = await Promise.all(sgeCaches.map(name => caches.delete(name)));
      if (results.some(deleted => !deleted)) {
        throw new Error('Uma ou mais caches do SGE não puderam ser eliminadas.');
      }
      log(sgeCaches.length + ' cache(s) do Service Worker removida(s).');
    }

    // Não remover o Service Worker, a sessão Supabase, cookies de outros sites,
    // histórico do navegador ou qualquer armazenamento de outra aplicação.
    log('✅ Cache local do SGE limpa. A recarregar a aplicação...');
    if (btn) btn.textContent = '✅ Cache limpa!';
    setTimeout(() => window.location.reload(), 1200);
  } catch (error) {
    log('❌ Não foi possível concluir a limpeza: ' + (error.message || error));
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🧹 Limpar Cache Local (SGE)';
    }
  }
}

// ========== RESET GLOBAL DO SISTEMA (APENAS ADMINISTRADOR) ==========
async function resetarSistemaEscolar() {
  const btn = document.getElementById('btn-resetar-sistema');
  const status = document.getElementById('reset-system-status');
  const user = window.currentUser || currentUser;
  const show = message => {
    if (status) { status.style.display = 'block'; status.textContent = message; }
    console.log('[SGE-RESET]', message);
  };

  if (!user || user.role !== 'admin' || !isVip || String(user.email || '').trim().toLowerCase() !== 'macrinondimba@gmail.com' || window.__SGE_OFFLINE_MODE) {
    toast('Acesso negado. Esta operação é exclusiva do Administrador VIP e exige uma sessão online.', 'error');
    return;
  }

  const primeiraConfirmacao = confirm(
    '☢️ RESETAR TODO O SISTEMA ESCOLAR?\n\n' +
    'Serão apagados do servidor: alunos, notas, históricos, importações, arquivos de arquivo, professores, comunicações e contas dos restantes utilizadores.\n\n' +
    'Serão preservados: a conta do Administrador, as suas permissões, as definições institucionais, os currículos e a insígnia.\n\n' +
    'Esta operação é IRREVERSÍVEL. Não é um simples apagamento de cache.'
  );
  if (!primeiraConfirmacao) return;

  const segundaConfirmacao = prompt('Confirmação de segurança: escreva exactamente RESETAR para autorizar a eliminação.');
  if (segundaConfirmacao !== 'RESETAR') {
    show('Operação cancelada. A confirmação exacta RESETAR não foi introduzida.');
    return;
  }

  const client = window._SB && window._SB.db && window._SB.db._supabaseClient;
  if (!client || !client.functions || typeof client.functions.invoke !== 'function') {
    show('ERRO: ligação autenticada ao Supabase indisponível. Nenhum reset foi solicitado.');
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = '⏳ A validar e executar reset...'; }
  show('A validar a sessão de Administrador e a geração actual no servidor...');

  let generationBefore = null;
  try {
    const before = await client.rpc('sge_get_reset_generation');
    if (before.error) throw before.error;
    generationBefore = Number(before.data);
    if (!Number.isSafeInteger(generationBefore) || generationBefore < 0) {
      throw new Error('Geração de segurança inválida.');
    }

    show('Confirmações aceites. A executar a limpeza transaccional no servidor...');
    const result = await client.functions.invoke('reset-system', { body: { confirmation: 'RESETAR' } });
    if (result.error) throw result.error;
    const data = result.data || {};
    if (!Number.isSafeInteger(Number(data.generation)) || Number(data.generation) <= generationBefore) {
      throw new Error(data.error || 'O servidor não confirmou o incremento da geração. Não é possível confirmar o reset.');
    }

    const counts = data.database && data.database.counts ? data.database.counts : {};
    const lines = [
      data.success === true ? 'RESET CONCLUÍDO.' : 'RESET PARCIAL — existem operações que falharam.',
      'Geração de segurança: ' + data.generation,
      '',
      'Registos eliminados na base de dados:'
    ];
    Object.entries(counts).forEach(([table, count]) => lines.push('• ' + table + ': ' + count));
    lines.push(
      '',
      'Contas de autenticação eliminadas: ' + (data.auth_accounts_deleted ?? 'não confirmado'),
      'Ficheiros de arquivo eliminados: ' + (data.storage_objects_deleted ?? 'não confirmado'),
      '',
      'Preservado: ' + (Array.isArray(data.preserved) ? data.preserved.join('; ') : 'conta do Administrador, definições institucionais, currículos e insígnia')
    );
    if (Array.isArray(data.errors) && data.errors.length) {
      lines.push('', 'Falhas reportadas pelo servidor:');
      data.errors.forEach(error => lines.push('• ' + String(error)));
    }
    show(lines.join('\n') + '\n\nA invalidar agora o cache local e a recarregar a aplicação...');

    // Ao remover o marcador, o arranque seguinte força a limpeza de todos os
    // stores operacionais antes de qualquer sincronização, sem apagar a sessão.
    try { localStorage.removeItem(window._sgeProjectStorageKey('sge_reset_generation')); } catch (e) {}
    try {
      const pendingPrefix = window._sgeProjectStorageKey('sge_sync_pending') + '_';
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(pendingPrefix)) localStorage.removeItem(key);
      }
    } catch (e) {}
    if (btn) btn.textContent = data.success === true ? '✅ Reset concluído' : '⚠️ Reset parcial';
    setTimeout(() => window.location.reload(), 2500);
  } catch (error) {
    // A resposta HTTP pode perder-se depois de a transacção já ter sido
    // confirmada. Consultar novamente a geração antes de permitir nova tentativa.
    let generationAfter = null;
    try {
      const check = await client.rpc('sge_get_reset_generation');
      if (!check.error) generationAfter = Number(check.data);
    } catch (e) {}
    if (Number.isSafeInteger(generationBefore) && Number.isSafeInteger(generationAfter) && generationAfter > generationBefore) {
      show('O servidor avançou a geração para ' + generationAfter + ', pelo que a limpeza da base de dados foi executada. A resposta final perdeu-se; os passos de contas/ficheiros podem necessitar de auditoria. A aplicação será recarregada para invalidar caches antigos.');
      try { localStorage.removeItem(window._sgeProjectStorageKey('sge_reset_generation')); } catch (e) {}
      setTimeout(() => window.location.reload(), 3000);
      return;
    }
    show('ERRO: ' + (error && error.message ? error.message : String(error)) + '\nNão foi possível confirmar que o reset tenha sido executado. Não repita sem verificar o estado do servidor.');
    if (btn) { btn.disabled = false; btn.textContent = '☢️ Resetar Sistema'; }
  }
}

async function showAnos(){
  // Verificar permissão
  if (currentUser && currentUser.role === 'teacher') {
    toast('Acesso negado. Apenas administradores podem ver anos anteriores.', 'error');
    return;
  }
  
  const todos = await getAllAlunosAno(); // OPT-1
  const anos = [...new Set(todos.map(a=>a.anoLectivo))].sort().reverse();
  $('mo-anos-body').innerHTML = anos.map(ano=>'<div class="card mb" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px"><div><strong>'+ano+'</strong> · '+todos.filter(a=>a.anoLectivo===ano).length+' alunos</div><span class="badge '+(ano===S.ano?'b-ok':'b-mu')+'">'+(ano===S.ano?'Activo':'Arquivo')+'</span></div>').join('') || '<div class="empty"><div class="empty-ico">📅</div><h3>Sem histórico</h3></div>';
  openMo('mo-anos');
}

// ========== CONCLUIR ANO LECTIVO ==========
async function mostrarConcluirAno(){
  if ((window.currentUser) && (window.currentUser).role === 'teacher') {
    (window.toast||function(){})('Acesso negado. Apenas administradores podem concluir o ano lectivo.', 'error');
    return;
  }
  const alunos = await (window.dbByIdx?window.dbByIdx('alunos','ano',S.ano):Promise.resolve([]));
  const novas_ano = calcProxAno(S.ano);
  document.getElementById('mo-novo-ano-body').innerHTML =
    '<div class="alert a-in" style="margin-bottom:12px">ℹ️ Antes de concluir o ano lectivo <strong>'+S.ano+'</strong>, recomenda-se exportar todos os dados (clique em <strong>📦 Exportar Tudo</strong>). A exportação é opcional — pode concluir directamente.</div>'
    +'<div style="margin:10px 0;font-size:13px;color:var(--tx2)">'
    +'<div>📊 <strong>'+alunos.length+'</strong> alunos no ano actual</div>'
    +'<div style="margin-top:6px">🗓️ Novo ano lectivo: <strong>'+novas_ano+'</strong></div>'
    +'</div>'
    +'<div class="fg"><label class="fl">Confirmar novo ano lectivo</label>'
    +'<input type="text" class="fc" id="novo-ano-input" value="'+novas_ano+'" placeholder="ex: 2026/2027"></div>';

  // Reset export status
  const expStatus = document.getElementById('mo-novo-ano-export-status');
  if (expStatus) { expStatus.style.display='none'; expStatus.innerHTML=''; }
  // Botão Concluir activo desde o início — exportação é opcional
  const btnExec = document.getElementById('btn-exec-novo-ano');
  if (btnExec) { btnExec.disabled = false; btnExec.title = ''; btnExec.style.background=''; }

  // Wire export button
  const btnExp = document.getElementById('btn-exportar-antes-concluir');
  if (btnExp) {
    const nBtn = btnExp.cloneNode(true);
    btnExp.parentNode.replaceChild(nBtn, btnExp);
    nBtn.addEventListener('click', async () => {
      nBtn.disabled = true;
      nBtn.textContent = '⏳ A exportar...';
      if (expStatus) { expStatus.style.display='block'; expStatus.innerHTML='<div>⏳ A gerar pacote completo do ano '+S.ano+'...</div>'; }
      try {
        await gerarPacoteAnoCompleto(S.ano, expStatus);
        if (btnExec) { btnExec.disabled = false; btnExec.style.background='linear-gradient(135deg,#ca8a04,#854d0e)'; btnExec.title=''; }
        nBtn.textContent = '✅ Exportado!';
        if (expStatus) expStatus.innerHTML += '<div style="color:#22c55e;font-weight:700">✅ Exportação concluída! Pode agora clicar em "2. Concluir Ano".</div>';
      } catch(err) {
        nBtn.disabled = false;
        nBtn.textContent = '📦 1. Exportar Tudo (PDF)';
        if (expStatus) expStatus.innerHTML += '<div style="color:#ef4444">❌ Erro: '+err.message+'</div>';
      }
    });
  }
  (window.openMo||function(){})('mo-novo-ano');
}

function calcProxAno(ano){
  const p=ano.split('/');
  if(p.length===2) return (parseInt(p[0])+1)+'/'+(parseInt(p[1])+1);
  return String(parseInt(ano)+1);
}

async function executarNovoAno(){
  const novoAno = (window.gv||function(id){return (document.getElementById(id)||{}).value||""})('novo-ano-input');
  if(!novoAno){ (window.toast||function(){})('Introduza o novo ano lectivo.','error'); return; }
  const limparDir = confirm('Deseja limpar os Directores de Turma do ano anterior?\n\nOK = Limpar (recomendado)\nCancelar = Manter os directores actuais');
  (window.toast||function(){})('A criar backup automático...','info',2000);
  if(window.backup) await window.backup(true);
  await new Promise(r=>setTimeout(r,600));
  if(window.S) window.S.ano = novoAno;
  if(limparDir && window.S) window.S.directores = [];
  if(window.saveCfg) await window.saveCfg();
  if(window.applySettings) window.applySettings();
  // Reiniciar listener de notas para o novo ano
  if(window._iniciarListenerNotasTempoReal) window._iniciarListenerNotasTempoReal();
  (window.logAction||function(){})('novo_ano','sistema','Novo ano lectivo iniciado: '+novoAno+(limparDir?' (directores limpos)':''));
  (window.closeMo||function(){})('mo-novo-ano');
  (window.toast||function(){})('Ano lectivo iniciado: '+novoAno+'. Todas as configuracoes e logicas foram preservadas.','success',5000);
  if(window.loadDash) window.loadDash();
}

// ========== EXPORTAR ANO LECTIVO COMPLETO (PDF) ==========
async function abrirExpAnoCompleto() {
  // Popular selector de anos
  const sel = document.getElementById('exp-ano-sel');
  if (sel) {
    const todos = await (window.dbAll||function(){return Promise.resolve([])})('alunos');
    const anos = [...new Set(todos.map(a=>a.anoLectivo))].filter(Boolean).sort().reverse();
    sel.innerHTML = '<option value="">-- Selecionar --</option>' + anos.map(a=>`<option value="${a}"${a===S.ano?' selected':''}>${a}</option>`).join('');
  }
  const prog = document.getElementById('exp-ano-progress');
  if (prog) { prog.style.display='none'; prog.innerHTML=''; }
  const btnGerar = document.getElementById('btn-exp-ano-gerar');
  if (btnGerar) {
    const n = btnGerar.cloneNode(true);
    btnGerar.parentNode.replaceChild(n, btnGerar);
    n.addEventListener('click', gerarPacoteAnoPDF);
  }
  (window.openMo||function(){})('mo-exp-ano-completo');
}

// ── Helper reutilizável chamado também pelo "Concluir Ano" ──────────────────
async function gerarPacoteAnoCompleto(anoAlvo, statusEl) {
  const logC = msg => {
    if (statusEl) { statusEl.style.display='block'; statusEl.innerHTML += '<div>'+msg+'</div>'; statusEl.scrollTop=statusEl.scrollHeight; }
  };

  // Preencher os checkboxes para exportar tudo
  const chks = ['lista','pt','pg','mp','ter','cert'];
  chks.forEach(id => {
    const el = document.getElementById('exp-ano-chk-'+id);
    if (el) el.checked = true;
  });

  // Forçar o anoSel
  const selEl = document.getElementById('exp-ano-sel');
  if (selEl) {
    // populate if needed
    const todos = await (window.dbAll||function(){return Promise.resolve([])})('alunos');
    const anos = [...new Set(todos.map(a=>a.anoLectivo))].filter(Boolean).sort().reverse();
    selEl.innerHTML = '<option value="">-- Selecionar --</option>' + anos.map(a=>`<option value="${a}">${a}</option>`).join('');
    selEl.value = anoAlvo;
  }

  // Run the export
  const progEl = document.getElementById('exp-ano-progress') || statusEl;
  return await _gerarPacoteInterno(anoAlvo, true, true, true, true, true, true, progEl);
}

function _sigBlocks(Sv, docId) {
  const cfg = (Sv.docSigs||{})[docId] || {dir:true};
  const nm={dir:Sv.dir, sped:Sv.sped, sadm:Sv.sadm, csec:Sv.csec};
  const cargo={ dir:'O/A Director/a', sped:'O/A Subdir. Pedagógico/a', sadm:'O/A Subdir. Administrativo/a', csec:'O/A Chefe Secretaria' };
  const sigs = [];
  Object.keys(cfg).forEach(k=>{ if(cfg[k]&&nm[k]) sigs.push({cargo:cargo[k],nome:nm[k],key:k}); });

  // ── Pauta Trimestral: VISTO Director/a no canto esquerdo + data ──
  if (docId === 'pautatrim') {
    const local = Sv.pautaLocal || '';
    const dia   = Sv.pautaDia   || '';
    const mes   = Sv.pautaMes   || '';
    const ano   = Sv.pautaAno   || '';
    const linhaData = (local && dia && mes && ano)
      ? (local + ', aos ' + dia + ' de ' + mes + ' de ' + ano)
      : '___________________________, aos _____ de _______________________ de _________';
    const dirSig = sigs.find(s => s.key === 'dir');
    const nomeDir = dirSig ? dirSig.nome : '_________________________________';
    return '<div style="margin-top:10px;font-family:Arial,sans-serif;font-size:8px;color:#111">'
      + '<div style="display:flex;justify-content:flex-start">'
      + '<div style="display:flex;flex-direction:column;align-items:center;min-width:180px">'
      + '<div style="font-weight:700;letter-spacing:2px;margin-bottom:4px;text-align:center;font-size:9px">VISTO</div>'
      + '<div style="margin-bottom:22px;text-align:center">O/A Director/a do Colégio</div>'
      + '<div style="width:200px;border-top:1px solid #333;padding-top:2px;text-align:center;font-weight:700">' + nomeDir + '</div>'
      + '</div></div>'
      + '<div style="margin-top:14px;text-align:center;font-size:8px;color:#333">' + linhaData + '</div>'
      + '</div>';
  }

  if (!sigs.length) return '';
  return sigs.map(s=>`<div class="sig"><div>${s.cargo}</div><div class="sig-line">${s.nome}</div></div>`).join('');
}

async function _gerarPacoteInterno(anoSel, chkLista, chkPT, chkPG, chkMP, chkTer, chkCert, progEl) {
  const logP = msg => { if(progEl){ progEl.style.display='block'; progEl.innerHTML += '<div>'+msg+'</div>'; progEl.scrollTop=progEl.scrollHeight; } };

  logP('📂 A carregar dados do ano lectivo <strong>'+anoSel+'</strong>...');
  const todosAlunos = await (window.dbAll||function(){return Promise.resolve([])})('alunos');
  const todasNotas  = await (window.dbAll||function(){return Promise.resolve([])})('notas');
  // O pacote é gerado a partir do IndexedDB, por isso carrega explicitamente
  // as decisões oficiais do ano antes de calcular pautas, situações e certificados.
  await _sgeExigirDecisoesConselhoActualizadas(anoSel);
  const alunosAno   = todosAlunos.filter(a=>a.anoLectivo===anoSel);
  if (!alunosAno.length) { throw new Error('Nenhum aluno encontrado para o ano '+anoSel); }

  const grupos = {};
  alunosAno.forEach(a => {
    const key = (a.classe||'?')+'_'+(a.turma||'?');
    if (!grupos[key]) grupos[key] = { classe:a.classe, turma:a.turma, alunos:[] };
    grupos[key].alunos.push(a);
  });

  const Sv = window.S || {};
  // cab computado por grupo (dentro do loop) para reflectir classe/turma correcta
  const tf = (Sv.docTipografias)||{};
  const docFF_list  = ((tf.lista||{}).fontFamily)||'Arial, sans-serif';
  const docFF_pt    = ((tf.pautatrim||{}).fontFamily)||'Arial, sans-serif';
  const docFF_pg    = ((tf.pautageral||{}).fontFamily)||'Arial, sans-serif';
  const docFF_ter   = ((tf.termo||{}).fontFamily)||"'Times New Roman', serif";
  const docFF_cert  = ((tf.certificado||{}).fontFamily)||"'Times New Roman', serif";

  let htmlCompleto = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Ano Lectivo ${anoSel} — Pacote Completo</title>
    <style>
      body { margin:0; background:white; font-family:Arial,sans-serif; }
      .page { page-break-after:always; padding:16px 20px; background:white; color:#111; }
      .page:last-child { page-break-after:auto; }
      table { border-collapse:collapse; width:100%; }
      th,td { border:1px solid #ccc; padding:3px 5px; font-size:9px; }
      th { background:#dde; font-weight:700; }
      h2 { font-size:13px; text-align:center; margin:6px 0; }
      h3 { font-size:11px; text-align:center; margin:4px 0; color:#555; }
      .sigs { display:flex; justify-content:space-around; margin-top:8px; }
      .sig { text-align:center; font-size:8px; min-width:100px; }
      .sig-line { border-top:1px solid #333; padding-top:2px; margin-top:18px; font-weight:700; }
      @media print { @page { margin:10mm 10mm 10mm 10mm; } }
    </style></head><body>`;

  const grupoKeys = Object.keys(grupos).sort();
  let totalPages = 0;

  for (const key of grupoKeys) {
    const g = grupos[key];
    const cls_l = (window.cls||function(c){return c})(g.classe);
    const turma_l = g.turma;
    g.alunos = window.sgeOrdenarAlunosPorLista(g.alunos);
    // Computar cab com infoObj para este grupo (classe+turma correctas)
    const _dtGrp = (Sv.directores||[]).find(d=>d.classe===g.classe&&d.turma===g.turma);
    const _cabInfo = { classe:g.classe, turma:g.turma, periodo:g.alunos[0]&&g.alunos[0].periodo||'', sala:_dtGrp&&_dtGrp.sala||'', dirTurma:_dtGrp&&_dtGrp.nome||'' };
    const cab = (window.gerarCab||function(){return ''})(false, 'lista', _cabInfo);

    if (chkLista) {
      logP('📋 Lista: '+cls_l+' T'+turma_l+'...');
      let listaRows = g.alunos.map((a,i)=>`<tr><td style="text-align:center">${i+1}</td><td>${(a.nome||'').replace(/</g,'&lt;')}</td><td style="text-align:center">${a.sexo||''}</td><td style="text-align:center">${(window.idade||function(){return ''})(a.dnasc)||''}</td><td style="text-align:center">${a.periodo||''}</td></tr>`).join('');
      htmlCompleto += `<div class="page" style="font-family:${docFF_list}">
        ${cab}<h2>LISTA DE ALUNOS · ${cls_l} · Turma ${turma_l}</h2>
        <h3>Ano Lectivo ${anoSel} · ${g.alunos.length} Alunos</h3>
        <table style="margin-top:8px"><thead><tr><th style="width:30px">Nº</th><th>Nome Completo</th><th style="width:40px">Sexo</th><th style="width:40px">Idade</th><th style="width:60px">Período</th></tr></thead><tbody>${listaRows}</tbody></table>
        <div class="sigs">${_sigBlocks(Sv,'lista')}</div></div>`;
      totalPages++;
    }

    const dd = (window.discs||function(){return []})(g.alunos[0]);

    if (chkPT) {
      // Aplicar a exclusão apenas às pautas trimestrais do pacote.
      const ddPT = _sgeDiscsPautaTrimestral(g.alunos[0]);
      for (const tri of ['1','2','3']) {
        logP('📈 Pauta T'+tri+': '+cls_l+' T'+turma_l+'...');
        let ptRows = '';
        for (let i=0; i<g.alunos.length; i++) {
          const a=g.alunos[i];
          let neg=0, negativaPortugues=false, negativaMatematica=false;
          const isDesistido=_sgeAlunoDesistidoPorNotas(a,ddPT,todasNotas,anoSel,false);
          const cells=ddPT.map(d=>{
            const n=(window.getN||function(){return {mt1:null,mt2:null,mt3:null}})(todasNotas,a.id,d,anoSel);
            const mt=n['mt'+tri];
            const negativa=mt===null||mt===undefined||mt<10;
            if(negativa){
              neg++;
              if(_normDisc(d)==='Língua Portuguesa')negativaPortugues=true;
              if(_normDisc(d)==='Matemática')negativaMatematica=true;
            }
            if(mt===null||mt===undefined)return '<td style="text-align:center">--</td>';
            return `<td style="text-align:center;color:${mt<10?'#dc2626':'#111'}">${parseFloat(mt).toFixed(2)}</td>`;
          }).join('');
          const sit=isDesistido?'Desistido/a':
            (neg>=3||(negativaPortugues&&negativaMatematica))?'Não Apto/a':'Apto/a';
          const sitC=(sit.includes('Não')||sit==='Desistido/a')?'#dc2626':'#15803d';
          ptRows+=`<tr><td style="text-align:center">${i+1}</td><td>${(a.nome||'').replace(/</g,'&lt;')}</td>${cells}<td style="text-align:center;font-weight:700;color:${sitC};font-size:8px">${sit}</td></tr>`;
        }
        const thD=ddPT.map(d=>`<th style="text-align:center;font-size:7px">${d.slice(0,10)}</th>`).join('');
        const _cabPT = (window.gerarCab||function(){return ''})(true,'pautatrim',_cabInfo);
        const _cabPTComVisto = (typeof _gerarCabPautaTrimComVisto === 'function') ? _gerarCabPautaTrimComVisto(_cabPT) : _cabPT;
        htmlCompleto+=`<div class="page" style="font-family:${docFF_pt}">
          ${_cabPTComVisto}<h2>PAUTA TRIMESTRAL · ${tri}º TRIMESTRE</h2>
          <div style="overflow-x:auto"><table style="font-size:8px"><thead><tr><th style="width:28px">Nº</th><th style="min-width:100px">Nome</th>${thD}<th style="width:70px">Situação</th></tr></thead><tbody>${ptRows}</tbody></table></div>
          <div class="sigs">${_sigBlocks(Sv,'pautatrim')}</div></div>`;
        totalPages++;
      }
    }

    if (chkPG) {
      logP('🗂️ Pauta Geral: '+cls_l+' T'+turma_l+'...');
      let pgRows='';
      for (let i=0; i<g.alunos.length; i++) {
        const a=g.alunos[i]; let neg=0,sem=0;
        const isExamePacote = g.classe==='9'||g.classe==='EJA2';
        const mfds=dd.map(d=>{
          const n=(window.getN||function(){return {mt1:null,mt2:null,mt3:null}})(todasNotas,a.id,d,anoSel);
          const mfd=(window.calcMFD||function(){return null})(n.mt1,n.mt2,n.mt3);
          const oficial=(typeof window._sgeNotaFinalOficial==='function')
            ? window._sgeNotaFinalOficial(a,d,n,anoSel,mfd,isExamePacote)
            : mfd;
          if(oficial===null||oficial===undefined){sem++;return'<td style="text-align:center">--</td>';}
          if(Number(oficial)<10)neg++;
          return _sgeHtmlCelulaNotaOficial(oficial,0,'text-align:center;color:'+(Number(oficial)<10?'#dc2626':'#111'));
        }).join('');
        const sit=(sem>=5)?'Desistido/a':(neg>0)?(isExamePacote?'Não Apto/a':'Não Transita'):(isExamePacote?'Apto/a':'Transita');
        const sitC=(sit.includes('Não')||sit==='Desistido/a')?'#dc2626':'#15803d';
        pgRows+=`<tr><td style="text-align:center">${i+1}</td><td>${(a.nome||'').replace(/</g,'&lt;')}</td>${mfds}<td style="text-align:center;font-weight:700;color:${sitC};font-size:8px">${sit}</td></tr>`;
      }
      const thD=dd.map(d=>`<th style="text-align:center;font-size:7px">${d.slice(0,10)}</th>`).join('');
      const _cabPG = (window.gerarCab||function(){return ''})(false,'pautageral',_cabInfo);
      htmlCompleto+=`<div class="page" style="font-family:${docFF_pg}">
        ${_cabPG}<h2>PAUTA GERAL ANUAL</h2>
        <div style="overflow-x:auto"><table style="font-size:8px"><thead><tr><th style="width:28px">Nº</th><th style="min-width:100px">Nome</th>${thD}<th style="width:70px">Situação</th></tr></thead><tbody>${pgRows}</tbody></table></div>
        <div class="sigs">${_sigBlocks(Sv,'pautageral')}</div></div>`;
      totalPages++;
    }

    if (chkTer) {
      logP('📜 Termos: '+cls_l+' T'+turma_l+'...');
      for (const a of g.alunos) {
        const sit=await (window.calcSit||async function(){return "?"})(a,todasNotas,anoSel);
        const sitC=(sit.includes('Não')||sit==='Desistido/a')?'#dc2626':'#15803d';
        let dRows='';
        dd.forEach(d=>{ const n=(window.getN||function(){return {mt1:null,mt2:null,mt3:null}})(todasNotas,a.id,d,anoSel); const mfd=(window.calcMFD||function(){return null})(n.mt1,n.mt2,n.mt3); const notaOficial=(typeof window._sgeNotaFinalOficial==='function')?window._sgeNotaFinalOficial(a,d,n,anoSel,mfd,a.classe==='9'||a.classe==='EJA2'):mfd; const fmt=v=>v!==null&&v!==undefined?parseFloat(v).toFixed(2):'--'; dRows+=`<tr><td style="text-align:left">${d}</td><td>${fmt(n.mac1)}</td><td>${fmt(n.npt1)}</td><td style="font-weight:700">${fmt(n.mt1)}</td><td>${fmt(n.mac2)}</td><td>${fmt(n.npt2)}</td><td style="font-weight:700">${fmt(n.mt2)}</td><td>${fmt(n.mac3)}</td><td>${fmt(n.npt3)}</td><td style="font-weight:700">${fmt(n.mt3)}</td>${_sgeHtmlCelulaNotaOficial(notaOficial,0,'font-weight:700;color:'+(notaOficial!==null&&notaOficial!==undefined&&notaOficial<10?'#dc2626':'#15803d'))}</tr>`; });
        let dn='';if(a.dnasc){const p=a.dnasc.split('-');dn=p.length===3?p[2]+'/'+p[1]+'/'+p[0]:a.dnasc;}
        htmlCompleto+=`<div class="page" style="font-family:${docFF_ter}">
          ${cab}<h2>TERMO DE FREQUÊNCIA</h2><h3>Ano Lectivo ${anoSel}</h3>
          <table style="margin:6px 0;font-size:9px"><tr><td style="border:none;width:50%"><strong>Nome:</strong> ${(a.nome||'').replace(/</g,'&lt;')}</td><td style="border:none"><strong>Classe:</strong> ${g.classe}</td><td style="border:none"><strong>Turma:</strong> ${g.turma}</td></tr><tr><td style="border:none"><strong>Nasc.:</strong> ${dn}</td><td style="border:none"><strong>Sexo:</strong> ${a.sexo||''}</td><td style="border:none"><strong>Período:</strong> ${a.periodo||''}</td></tr></table>
          <table style="font-size:8px"><thead><tr style="background:#dde"><th rowspan="2" style="text-align:left">Disciplina</th><th colspan="3">1º Trim.</th><th colspan="3">2º Trim.</th><th colspan="3">3º Trim.</th><th rowspan="2">MFD</th></tr><tr style="background:#dde"><th>MAC</th><th>NPT</th><th>MT</th><th>MAC</th><th>NPT</th><th>MT</th><th>MAC</th><th>NPT</th><th>MT</th></tr></thead><tbody>${dRows}</tbody></table>
          <div style="margin-top:6px;font-size:9px"><strong>Situação Final:</strong> <span style="color:${sitC};font-weight:700">${sit}</span></div>
          <div class="sigs">${_sigBlocks(Sv,'termo')}</div></div>`;
        totalPages++;
      }
    }

    if (chkCert) {
      logP('🎓 Certificados: '+cls_l+' T'+turma_l+'...');
      for (const a of g.alunos) {
        try {
          const {ciclo,idxAtual,dd:ddC,npClasse,mFinais,mGeral}=await (window.calcNotasCiclo||calcNotasCiclo)(a);
          const tabela=(window.buildTabela||buildTabela)(ciclo,idxAtual,ddC,npClasse,mFinais,mGeral);
          const colegio=Sv.escola||'____'; const certBBranco=Sv.certBBranco||false;
          const linhab=certBBranco?`b)&nbsp;<span style="display:inline-block;width:380px;border-bottom:1px solid #111">&nbsp;</span>`:`b)&nbsp;<em>${colegio}</em>`;
          let dn='';if(a.dnasc){const p=a.dnasc.split('-');dn=p.length===3?p[2]+'/'+p[1]+'/'+p[0]:a.dnasc;}
          htmlCompleto+=`<div class="page" style="font-family:${docFF_cert}">
            ${cab}<div style="text-align:center;font-size:15px;font-weight:bold;letter-spacing:3px;margin:10px 0 4px">CERTIFICADO</div>
            <div style="display:flex;justify-content:flex-end;margin-bottom:8px"><div style="border:1.5px solid #333;padding:3px 12px;font-size:10px;font-weight:bold">Nº <span style="color:#c00">${Sv.certNum||'____'}</span></div></div>
            <div style="font-size:10px;line-height:2.0;text-align:justify;margin-bottom:8px">a) <strong>${Sv.dir||'____'}</strong>, certifica que <strong style="color:#dc2626">${(a.nome||'').replace(/</g,'&lt;')}</strong>, filho(a) de <u>${(a.pai||'____').replace(/</g,'&lt;')}</u> e de <u>${(a.mae||'____').replace(/</g,'&lt;')}</u>, nascido(a) aos <u>${dn}</u>, concluiu no ano lectivo <u>${anoSel}</u> o <strong>${cicloTitulo(a.classe)}</strong>, com a Média Final de <strong>${mGeral!==null?(window.numExt||function(n){return n.toString();})(mGeral):'__'}</strong> valores.</div>
            ${tabela}
            <div style="font-size:10px;margin:6px 0">Para efeitos legais lhe é passado o presente CERTIFICADO, conforme consta do processo individual n.º <u>${Sv.certProcessoNum||'____'}</u> e do livro de registo n.º <u>${Sv.certLivroNum||'____'}</u>.</div>
            <div style="font-size:10px;margin-bottom:4px">${linhab}</div>
            <div style="font-size:10px;text-align:center;margin-bottom:20px"><u>${Sv.certMunicipioEscola||'____'}</u>, aos <u>${Sv.pautaDia||'__'}</u> de <u>${Sv.pautaMes||'____'}</u> de <u>${Sv.pautaAno||'____'}</u></div>
            <div style="display:flex;justify-content:space-between;margin-top:16px">
              <div style="text-align:center;min-width:160px"><div style="font-size:9px;margin-bottom:22px;color:#555">Conferido por</div><div style="border-top:1px solid #333;padding-top:2px;font-size:9px;font-weight:700">${Sv.certConferido||'____'}</div></div>
              <div style="text-align:center;min-width:160px"><div style="font-size:9px;margin-bottom:22px;color:#555">O/A Director(a)</div><div style="border-top:1px solid #333;padding-top:2px;font-size:9px;font-weight:700">${Sv.dir||'____'}</div></div>
            </div></div>`;
          totalPages++;
        } catch(e){ logP('⚠️ Cert. '+a.nome+': '+e.message); }
      }
    }
  }

  htmlCompleto += '</body></html>';
  logP('✅ '+totalPages+' páginas. A abrir janela de impressão...');

  const blob=new Blob([htmlCompleto],{type:'text/html;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const win=window.open(url,'_blank','width=1000,height=800');
  if (win) { setTimeout(()=>{ try{win.print();}catch(e){} URL.revokeObjectURL(url); }, 1500); }
  return totalPages;
}

async function gerarPacoteAnoPDF() {
  const anoSel = document.getElementById('exp-ano-sel')?.value;
  if (!anoSel) { (window.toast||function(){})('Seleccione o ano lectivo.','error'); return; }

  const chkLista = document.getElementById('exp-ano-chk-lista')?.checked !== false;
  const chkPT    = document.getElementById('exp-ano-chk-pt')?.checked !== false;
  const chkPG    = document.getElementById('exp-ano-chk-pg')?.checked !== false;
  const chkMP    = document.getElementById('exp-ano-chk-mp')?.checked !== false;
  const chkTer   = document.getElementById('exp-ano-chk-ter')?.checked !== false;
  const chkCert  = document.getElementById('exp-ano-chk-cert')?.checked !== false;

  const prog = document.getElementById('exp-ano-progress');
  if (prog) { prog.innerHTML=''; prog.style.display='block'; }

  const btnGerar = document.getElementById('btn-exp-ano-gerar');
  if (btnGerar) { btnGerar.disabled=true; btnGerar.textContent='⏳ A gerar...'; }

  try {
    const totalPages = await _gerarPacoteInterno(anoSel, chkLista, chkPT, chkPG, chkMP, chkTer, chkCert, prog);
    (window.toast||function(){})('Pacote gerado com '+totalPages+' páginas! Use Ctrl+P para guardar como PDF.','success',6000);
  } catch(err) {
    if (prog) prog.innerHTML += '<div style="color:#ef4444">❌ Erro: '+err.message+'</div>';
    (window.toast||function(){})('Erro ao gerar pacote: '+err.message,'error');
    console.error('[ExpAnoCompleto]', err);
  } finally {
    if (btnGerar) { btnGerar.disabled=false; btnGerar.innerHTML='📦 Gerar Pacote PDF'; }
  }
}


// ========== IMPORTAR EXCEL ==========
function abrirImpExcel(){
  cancelarPreviewExcel();
  popClasses('imp-cls',false); popTurmas('imp-trm',false); openMo('mo-imp');
}

// Estado temporário do importador: só contém pré-visualização; não grava dados.
let _impExcelPreview = null;

function _impNormHeader(value){
  return String(value==null?'':value).trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[ºª°]/g,'').replace(/[^a-z0-9]/g,'');
}

function _impFindHeaderIndex(row, aliases){
  for(let i=0;i<(row||[]).length;i++){
    const v=_impNormHeader(row[i]);
    if(v && aliases.includes(v)) return i;
  }
  return -1;
}

function _impParseNumber(value){
  if(value===null||value===undefined||String(value).trim()==='') return null;
  const n=Number(String(value).trim().replace(',','.'));
  return Number.isFinite(n)?Math.trunc(n):null;
}

function _impParseWorkbookRows(rows){
  const groups=[];
  const issues=[];
  let currentGroup=null;
  let map=null;
  let candidateRows=0;
  let declaredTotal=null;
  const aliases={
    order:['numero','ord','ordem','n'],
    name:['nome','nomedoaluno','aluno'],
    age:['idade'],
    gender:['gen','genero','sexo'],
    enrollment:['matricula','nmatricula','mat'],
    language:['opcaodelingua','lingua','linguaestrangeira'],
    turn:['vez'],
    notes:['obs','observacao','observacoes']
  };

  for(let i=0;i<(rows||[]).length;i++){
    const row=rows[i]||[];
    const rowText=row.map(v=>String(v??'')).join(' ').toLowerCase();
    if(declaredTotal===null && /total/.test(rowText) && /(classe|eja|ano)/.test(rowText)){
      const numbers=row.map(v=>_impParseNumber(v)).filter(v=>v!==null);
      if(numbers.length) declaredTotal=numbers[numbers.length-1];
    }
    const nameIdx=_impFindHeaderIndex(row,aliases.name);
    const ageIdx=_impFindHeaderIndex(row,aliases.age);
    const orderIdx=_impFindHeaderIndex(row,aliases.order);
    const hasStudentHeader=nameIdx>=0 && ageIdx>=0;
    if(hasStudentHeader){
      currentGroup={index:groups.length+1,headerRow:i+1,students:[],expectedMale:null,expectedFemale:null};
      for(let back=1;back<=4 && i-back>=0;back++){
        const statRow=rows[i-back]||[];
        const sex=String(statRow[3]??'').trim().toUpperCase();
        const count=_impParseNumber(statRow[4]);
        if(count!==null && sex==='M' && currentGroup.expectedMale===null) currentGroup.expectedMale=count;
        if(count!==null && sex==='F' && currentGroup.expectedFemale===null) currentGroup.expectedFemale=count;
      }
      groups.push(currentGroup);
      map={
        order:orderIdx>=0?orderIdx:0,
        name:nameIdx,
        age:ageIdx,
        gender:_impFindHeaderIndex(row,aliases.gender),
        enrollment:_impFindHeaderIndex(row,aliases.enrollment),
        language:_impFindHeaderIndex(row,aliases.language),
        turn:_impFindHeaderIndex(row,aliases.turn),
        notes:_impFindHeaderIndex(row,aliases.notes)
      };
      // Layout oficial: Ordem=A, Matrícula=B, Nome=C, Idade=D,
      // Género=E, Língua=F, Vez=G e Observações=H.
      if(map.name===2 && map.age===3){
        if(map.order<0) map.order=0;
        if(map.enrollment<0) map.enrollment=1;
        if(map.gender<0) map.gender=4;
        if(map.language<0) map.language=5;
        if(map.turn<0) map.turn=6;
        if(map.notes<0) map.notes=7;
      }
      const next=rows[i+1]||[];
      const nextMat=_impFindHeaderIndex(next,aliases.enrollment);
      if(nextMat>=0) map.enrollment=nextMat;
      continue;
    }

    const matIdx=_impFindHeaderIndex(row,aliases.enrollment);
    if(map && matIdx>=0){
      map.enrollment=matIdx;
      continue;
    }
    if(!map || !currentGroup) continue;

    const name=String(row[map.name]==null?'':row[map.name]).trim();
    if(!name) continue;
    const orderValue=map.order>=0?String(row[map.order]??'').trim():'';
    if(!/^\d+$/.test(orderValue)) continue;
    if(_impNormHeader(name)==='nome' || _impNormHeader(name)==='nomedoaluno') continue;
    candidateRows++;

    const age=_impParseNumber(map.age>=0?row[map.age]:null);
    const rawGender=String(map.gender>=0?(row[map.gender]??''):'').trim().toUpperCase();
    let gender='';
    if(rawGender==='F' || rawGender.startsWith('FEM')) gender='F';
    else if(rawGender==='M' || rawGender.startsWith('MAS')) gender='M';
    else gender=(_detectarSexo(name)||'').toUpperCase();
    const rawLanguage=String(map.language>=0?(row[map.language]??''):'').trim();
    const langNorm=_impNormHeader(rawLanguage);
    const language=langNorm.includes('franc')?'Francês':(langNorm.includes('ingl')?'Inglês':'');
    const enrollment=String(map.enrollment>=0?(row[map.enrollment]??''):'').trim();
    const turn=String(map.turn>=0?(row[map.turn]??''):'').trim();
    const notes=String(map.notes>=0?(row[map.notes]??''):'').trim();
    const warnings=[];
    if(age!==null && (age<3 || age>100)) warnings.push('Idade fora do intervalo habitual');
    if(age===null) warnings.push('Idade não identificada');
    if(!gender) warnings.push('Género não identificado');
    const student={
      sourceRow:i+1,order:Number(orderValue),enrollment,name,age,
      gender:gender||'M',language,turn,notes,warnings,
      _duplicate:false,_fileDuplicate:false,_existingDuplicate:false
    };
    currentGroup.students.push(student);
  }

  const nonEmptyGroups=groups.filter(g=>g.students.length);
  // A coluna de ordem é a referência da lista, mesmo que as linhas físicas do Excel estejam trocadas.
  nonEmptyGroups.forEach((group,index)=>{group.students.sort((a,b)=>a.order-b.order || a.sourceRow-b.sourceRow);group.index=index+1;});
  const students=nonEmptyGroups.flatMap(g=>g.students);
  if(!groups.length) issues.push('Não foi encontrado um cabeçalho reconhecível com Nome e Idade.');
  if(groups.length && !students.length) issues.push('Foram encontrados cabeçalhos, mas nenhuma linha de aluno válida.');
  if(candidateRows>students.length) issues.push((candidateRows-students.length)+' linha(s) foram descartadas na validação.');
  return {groups:nonEmptyGroups,students,issues,headerBlocks:groups.length,candidateRows,declaredTotal};
}
function _impEscapeHtml(value){
  return String(value==null?'':value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

function _impMarkDuplicates(students){
  const seenEnrollment=new Set(),seenName=new Set();
  let duplicateCount=0;
  for(const student of students){
    const mat=String(student.enrollment||'').trim().toLowerCase();
    const name=_normalizarNomeComparacao(student.name);
    if((mat && seenEnrollment.has(mat)) || seenName.has(name)){
      student._duplicate=true;
      student._fileDuplicate=true;
      student.warnings.push('Possível duplicado dentro desta lista');
      duplicateCount++;
    }else{
      if(mat) seenEnrollment.add(mat);
      seenName.add(name);
    }
  }
  return duplicateCount;
}

function _impApplyExistingDuplicates(state){
  const group=state.groups[state.selectedGroupIndex];
  if(!group) return;
  for(const student of group.students){
    student.warnings=student.warnings.filter(w=>w!=='Já existe nesta classe/turma/ano lectivo');
    student._existingDuplicate=false;
    student._duplicate=!!student._fileDuplicate;
    const nameKey=_normalizarNomeComparacao(student.name);
    const matKey=String(student.enrollment||'').trim().toLowerCase();
    if(state.existingNames.has(nameKey) || (matKey && state.existingMats.has(matKey))){
      student._existingDuplicate=true;
      student._duplicate=true;
      student.warnings.push('Já existe nesta classe/turma/ano lectivo');
    }
  }
}
function _impRenderPreview(){
  const state=_impExcelPreview;
  const area=document.getElementById('imp-preview');
  const summary=document.getElementById('imp-preview-summary');
  const table=document.getElementById('imp-preview-table');
  const confirm=document.getElementById('btn-imp-confirm');
  const choose=document.getElementById('btn-imp-go');
  if(!state||!area||!summary||!table||!confirm) return;
  const group=state.groups[state.selectedGroupIndex];
  if(!group) return;
  const students=group.students;
  const valid=students.filter(s=>!s._duplicate);
  const duplicates=students.length-valid.length;
  const warningRows=students.filter(s=>s.warnings.length).length;
  const maleCount=students.filter(s=>s.gender==='M').length;
  const femaleCount=students.filter(s=>s.gender==='F').length;
  const genderMismatch=(group.expectedMale!==null&&group.expectedMale!==maleCount)||(group.expectedFemale!==null&&group.expectedFemale!==femaleCount);
  const groupStats=(group.expectedMale!==null||group.expectedFemale!==null)
    ? '<p style="grid-column:1/-1;margin:0;color:'+(genderMismatch?'var(--wa-c)':'var(--tx2)')+'">Distribuição indicada na lista: Masculino '+(group.expectedMale??'—')+' / detectado '+maleCount+'; Feminino '+(group.expectedFemale??'—')+' / detectado '+femaleCount+(genderMismatch?' — diferença a rever.': ' — coincide.')+'</p>'
    : '';
  const totalCheck=state.declaredTotal!==null
    ? '<p style="grid-column:1/-1;margin:0;color:'+(state.declaredTotal===state.groups.reduce((n,g)=>n+g.students.length,0)?'var(--tx2)':'var(--wa-c)')+'">Total declarado da classe: '+state.declaredTotal+' · Total detectado nos '+state.groups.length+' blocos: '+state.groups.reduce((n,g)=>n+g.students.length,0)+(state.declaredTotal===state.groups.reduce((n,g)=>n+g.students.length,0)?' (coincide)':' (diferença: '+(state.groups.reduce((n,g)=>n+g.students.length,0)-state.declaredTotal)+')')+'.</p>'
    : '';
  const options=state.groups.map(g=>'<option value="'+(g.index-1)+'"'+(g.index-1===state.selectedGroupIndex?' selected':'')+'>Lista '+g.index+' — '+g.students.length+' alunos</option>').join('');
  summary.innerHTML=
    '<label style="grid-column:1/-1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px"><strong>Lista/bloco a importar:</strong><select class="fc" id="imp-bloco-select" style="max-width:320px">'+options+'</select><span style="color:var(--tx2)">Escolha o bloco correspondente à turma seleccionada.</span></label>'+
    '<div><strong>'+students.length+'</strong><span>Alunos neste bloco</span></div>'+
    '<div><strong>'+valid.length+'</strong><span>Elegíveis para importar</span></div>'+
    '<div><strong>'+duplicates+'</strong><span>Possíveis duplicados</span></div>'+
    '<div><strong>'+warningRows+'</strong><span>Com avisos</span></div>'+
    '<p style="grid-column:1/-1;margin:4px 0 0;color:var(--tx2)">Ficheiro: '+_impEscapeHtml(state.fileName)+' · Folha: '+_impEscapeHtml(state.sheetName||'Lista')+' · '+state.groups.length+' listas/blocos detectados · cabeçalho na linha '+group.headerRow+'.</p>'+
    groupStats+totalCheck+
    (state.issues.length?'<p style="grid-column:1/-1;color:var(--wa-c);margin:4px 0 0">'+state.issues.map(_impEscapeHtml).join('<br>')+'</p>':'')+
    (duplicates?'<label style="grid-column:1/-1;display:flex;gap:8px;align-items:center;font-size:12px"><input type="checkbox" id="imp-incluir-duplicados" style="width:16px;height:16px"> Incluir também os possíveis duplicados (requer revisão da lista).</label>':'');
  table.innerHTML='<div class="tbl-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th>Linha</th><th>Matrícula</th><th>Nome</th><th>Idade</th><th>Género</th><th>Língua</th><th>Vez</th><th>Observações</th><th>Estado</th></tr></thead><tbody>'+
    students.map(s=>'<tr'+(s._duplicate?' style="background:rgba(239,68,68,.08)"':'')+'><td>'+s.sourceRow+'</td><td>'+_impEscapeHtml(s.enrollment||'—')+'</td><td>'+_impEscapeHtml(s.name)+'</td><td>'+(s.age??'—')+'</td><td>'+_impEscapeHtml(s.gender||'—')+'</td><td>'+_impEscapeHtml(s.language||'—')+'</td><td>'+_impEscapeHtml(s.turn||'—')+'</td><td>'+_impEscapeHtml(s.notes||'—')+'</td><td>'+_impEscapeHtml(s._duplicate?'Duplicado':(s.warnings.length?s.warnings.join('; '):'OK'))+'</td></tr>').join('')+
    '</tbody></table></div>';
  area.style.display='block';
  const config=document.getElementById('imp-config');
  if(config) config.style.display='none';
  choose.style.display='none';
  confirm.style.display='';
  const blockSelect=document.getElementById('imp-bloco-select');
  if(blockSelect) blockSelect.addEventListener('change',()=>{
    state.selectedGroupIndex=Number(blockSelect.value)||0;
    _impApplyExistingDuplicates(state);
    _impRenderPreview();
  });
  const toggle=document.getElementById('imp-incluir-duplicados');
  const countToImport=valid.length+(toggle&&toggle.checked?duplicates:0);
  if(toggle) toggle.addEventListener('change',()=>{
    const n=valid.length+(toggle.checked?duplicates:0);
    confirm.disabled=!n;
    confirm.textContent=n?'✅ Confirmar importação ('+n+')':'Sem registos elegíveis';
  });
  confirm.disabled=!countToImport;
  confirm.textContent=countToImport?'✅ Confirmar importação ('+countToImport+')':'Sem registos elegíveis';
}
function _impSelectWorksheet(workbook){
  const names=Array.isArray(workbook&&workbook.SheetNames)?workbook.SheetNames:[];
  const candidates=[];
  const ordered=names.map((name,index)=>({name,index}))
    .sort((a,b)=>{
      const an=_impNormHeader(a.name),bn=_impNormHeader(b.name);
      const ap=an==='lista'||an==='listas'?0:1;
      const bp=bn==='lista'||bn==='listas'?0:1;
      return ap-bp||a.index-b.index;
    });
  for(const item of ordered){
    const sheet=workbook.Sheets[item.name];
    if(!sheet) continue;
    const rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
    const result=_impParseWorkbookRows(rows);
    if(result.groups.length){
      candidates.push({sheetName:item.name,rows,result,priority:_impNormHeader(item.name)==='lista'||_impNormHeader(item.name)==='listas'?1:0,index:item.index});
    }
  }
  candidates.sort((a,b)=>b.result.groups.length-a.result.groups.length||
    b.result.students.length-a.result.students.length||b.priority-a.priority||a.index-b.index);
  return candidates[0]||null;
}

async function processarExcel(file){
  cancelarPreviewExcel();
  const c=gv('imp-cls'),t=gv('imp-trm');
  if(!c||!t){(window.toast||function(){})('Seleccione classe e turma.','error');return;}
  const reader=new FileReader();
  reader.onload=async e=>{
    try{
      const wb=XLSX.read(e.target.result,{type:'array',cellDates:false});
      if(!wb.SheetNames.length) throw new Error('O ficheiro não contém folhas de cálculo.');
      const selectedSheet=_impSelectWorksheet(wb);
      if(!selectedSheet) throw new Error('Não foi encontrada nenhuma folha com listas de alunos reconhecíveis (Nome e Idade).');
      const {sheetName,rows,result}=selectedSheet;
      if(!result.groups.length){
        _impExcelPreview={fileName:file.name||'Ficheiro Excel',groups:[],issues:result.issues,headerBlocks:result.headerBlocks};
        (window.toast||function(){})('Não foi possível identificar listas de alunos neste ficheiro.','error');
        return;
      }
      for(const group of result.groups) _impMarkDuplicates(group.students);
      const existing=await getAllAlunosAno();
      const existingNames=new Set(existing
        .filter(a=>a.anoLectivo===S.ano&&a.classe===c&&a.turma===t)
        .map(a=>_normalizarNomeComparacao(a.nome)));
      const existingMats=new Set(existing
        .filter(a=>a.anoLectivo===S.ano&&a.classe===c&&a.turma===t&&a.matricula)
        .map(a=>String(a.matricula).trim().toLowerCase()));
      _impExcelPreview={
        fileName:file.name||'Ficheiro Excel',sheetName,
        classCode:c,turma:t,periodo:gv('imp-per'),lingua:gv('imp-lng'),
        groups:result.groups,issues:result.issues,headerBlocks:result.headerBlocks,
        selectedGroupIndex:0,existingNames,existingMats,declaredTotal:result.declaredTotal
      };
      _impApplyExistingDuplicates(_impExcelPreview);
      _impRenderPreview();
    }catch(err){
      _impExcelPreview=null;
      (window.toast||function(){})('Erro ao analisar Excel: '+err.message,'error');
      console.error('[ImportarLista] Falha na análise:',err);
    }
  };
  reader.onerror=()=> (window.toast||function(){})('Não foi possível ler o ficheiro seleccionado.','error');
  reader.readAsArrayBuffer(file);
}
async function confirmarImportacaoExcel(){
  const state=_impExcelPreview;
  const group=state&&state.groups[state.selectedGroupIndex];
  if(!state || !group || !group.students.length) return;
  const button=document.getElementById('btn-imp-confirm');
  if(button) button.disabled=true;
  try{
    // Revalidar contra os registos já existentes imediatamente antes da gravação.
    const existentes=await getAllAlunosAno();
    const nomesExistentes=new Set(existentes
      .filter(a=>a.anoLectivo===S.ano && a.classe===state.classCode && a.turma===state.turma)
      .map(a=>_normalizarNomeComparacao(a.nome)));
    const matriculasExistentes=new Set(existentes
      .filter(a=>a.anoLectivo===S.ano && a.classe===state.classCode && a.turma===state.turma && a.matricula)
      .map(a=>String(a.matricula).trim().toLowerCase()));
    let cnt=0, skipped=0;
    let ordemLista=_sgeNextRosterOrder(existentes,state.classCode,state.turma,S.ano);
    for(const student of group.students){
      const includeDuplicates=!!document.getElementById('imp-incluir-duplicados')?.checked;
      if(student._duplicate && !includeDuplicates){ skipped++; continue; }
      const nameKey=_normalizarNomeComparacao(student.name);
      const matKey=String(student.enrollment||'').trim().toLowerCase();
      if(!includeDuplicates && (nomesExistentes.has(nameKey) || (matKey && matriculasExistentes.has(matKey)))){
        skipped++;
        continue;
      }
      const age=student.age;
      const proc=await gerarProc();
      const dnasc=age?String(new Date().getFullYear()-age)+'-01-01':'';
      let masterId=uid();
      const aluno={
        id:uid(), processo:proc, nome:student.name, sexo:student.gender||'M',
        dnasc, pai:'', mae:'', enc:'', tel:'', email:'', nat:'', mun:'', prov:'',
        bi:'', biLoc:'', biDat:'', classe:state.classCode, turma:state.turma,
        periodo:state.periodo, lingua:student.language||state.lingua, foto:'',
        anoLectivo:S.ano, masterId, criadoEm:new Date().toISOString(),
        _updatedAt:Date.now(), _ordemLista:ordemLista++, ordemOriginal:Number(student.order)||ordemLista-1,
        matricula:student.enrollment||'', vez:student.turn||'',
        observacoes:student.notes||''
      };
      fbWrite('alunos',aluno.id,aluno);
      await dbPut('alunos',aluno);
      cnt++;
      nomesExistentes.add(nameKey);
      if(matKey) matriculasExistentes.add(matKey);
    }
    if(cnt){
      _invalidarCache('alunos');
      scheduleAutoSync();
    }
    _impExcelPreview=null;
    closeMo('mo-imp');
    const area=document.getElementById('imp-preview');
    if(area) area.style.display='none';
    (window.toast||function(){})(
      cnt+' aluno(s) importado(s)'+(skipped?' · '+skipped+' duplicado(s) ignorado(s)':'')+'.',
      cnt?'success':'info'
    );
    if(cnt){ loadAlunos(); loadDash(); }
  }catch(err){
    (window.toast||function(){})('Erro durante a importação: '+err.message,'error');
    console.error('[ImportarLista] Falha ao gravar:',err);
  }finally{
    if(button && document.getElementById('mo-imp')?.classList.contains('open')) button.disabled=false;
  }
}

function cancelarPreviewExcel(){
  _impExcelPreview=null;
  const area=document.getElementById('imp-preview');
  const choose=document.getElementById('btn-imp-go');
  const confirm=document.getElementById('btn-imp-confirm');
  if(area) area.style.display='none';
  const config=document.getElementById('imp-config');
  if(config) config.style.display='';
  if(choose) choose.style.display='';
  if(confirm){confirm.style.display='none';confirm.disabled=false;}
}
function abrirPasteLista(){
  popClasses('pl-cls',false); popTurmas('pl-trm',false);
  const ta=$('pl-textarea'); if(ta) ta.value='';
  openMo('mo-paste-lista');
}

async function importarPasteLista(){
  const c=gv('pl-cls'), t=gv('pl-trm'), p=gv('pl-per'), l=gv('pl-lng');
  if(!c||!t){ (window.toast||function(){})('Seleccione classe e turma.','error'); return; }
  const txt = ($('pl-textarea').value||'').trim();
  if(!txt){ (window.toast||function(){})('Cole os dados primeiro.','error'); return; }
  const linhas = txt.split('\n').filter(ln=>ln.trim());
  let cnt=0, skip=0;
  const alunosActuais=await getAllAlunosAno();
  let ordemLista=_sgeNextRosterOrder(alunosActuais,c,t,S.ano);
  for(const ln of linhas){
    const cols = ln.split('\t');
    if(cols.length<2) continue;
    const col0 = String(cols[0]||'').trim().toLowerCase();
    if(col0==='nº'||col0==='no'||col0==='#'||col0==='nome'||col0==='número'){ skip++; continue; }
    let nome, idadeV, sexoV;
    const priColIsNum = !isNaN(parseInt(cols[0]));
    if(priColIsNum){ nome=String(cols[1]||'').trim(); idadeV=parseInt(cols[2])||0; sexoV=String(cols[3]||'M').toUpperCase(); }
    else{ nome=String(cols[0]||'').trim(); idadeV=parseInt(cols[1])||0; sexoV=String(cols[2]||'M').toUpperCase(); }
    if(!nome) continue;
    const sx = sexoV.includes('F')?'F':sexoV.includes('M')?'M':(_detectarSexo(nome)||'M');
    // Verificar duplicado rápido (apenas 100% igual, sem modal em importação em massa)
    const _todosAct = await getAllAlunosAno(); // OPT-1
    const _isDup = _todosAct.some(a => _normalizarNomeComparacao(a.nome) === _normalizarNomeComparacao(nome) && a.anoLectivo === S.ano);
    if (_isDup) { skip++; continue; }
    const proc = await gerarProc();
    const dnasc = idadeV ? String(new Date().getFullYear()-idadeV)+'-01-01' : '';
    let masterId = uid();
    const _aPaste = { id:uid(), processo:proc, nome, sexo:sx, dnasc, pai:'', mae:'', enc:'', tel:'', email:'', nat:'', mun:'', prov:'', bi:'', biLoc:'', biDat:'', classe:c, turma:t, periodo:p, lingua:l, foto:'', anoLectivo:S.ano, masterId, criadoEm:new Date().toISOString(), _updatedAt:Date.now(), _ordemLista:ordemLista++ };    fbWrite('alunos', _aPaste.id, _aPaste); // BD primeiro
    await dbPut('alunos', _aPaste);          // IndexedDB cache
    cnt++;
  }
  _invalidarCache('alunos'); // OPT-2
  scheduleAutoSync();
  (window.toast||function(){})(cnt+' alunos importados'+(skip?' ('+skip+' linhas ignoradas)':'')+'!','success');
  closeMo('mo-paste-lista'); loadAlunos(); loadDash();
}

function abrirPasteNotas(){
  const c=gv('mp-cls'), t=gv('mp-trm'), d=gv('mp-dis'), tri=gv('mp-tri')||'1';
  const inf=$('pn-info'), ctx=$('pn-ctx-display'), ta=$('pn-textarea');
  if(ta) ta.value='';
  if(!c||!t||!d){
    if(inf) inf.style.display='flex';
    if(ctx) ctx.innerHTML='<span style="color:var(--wa-c)">⚠️ Seleccione Classe, Turma e Disciplina nas Mini-Pautas primeiro.</span>';
    openMo('mo-paste-notas'); return;
  }
  if(inf) inf.style.display='none';
  if(ctx) ctx.innerHTML='<strong>Contexto:</strong> '+cls(c)+' · Turma '+t+' · '+d+' · '+tri+'º Trimestre';
  openMo('mo-paste-notas');
}

async function importarPasteNotas(){
  const c=gv('mp-cls'),t=gv('mp-trm'),d=gv('mp-dis'),tri=gv('mp-tri')||'1';
  if(!c||!t||!d){toast('Seleccione classe, turma e disciplina nas Mini-Pautas.','error');closeMo('mo-paste-notas');return;}
  const txt=($('pn-textarea').value||'').trim();
  if(!txt){toast('Cole os dados primeiro.','error');return;}
  const alunos=(await dbByIdx('alunos','ano',S.ano)).filter(a=>
    String(a.classe||'').trim()===String(c).trim()&&String(a.turma||'').trim().toUpperCase()===String(t).trim().toUpperCase()
  );
  const byName=new Map(),byProcess=new Map();
  alunos.forEach(a=>{
    const nk=_sgeImportNormText(a.nome),pk=_sgeImportProcessKey(a.processo);
    if(nk){if(!byName.has(nk))byName.set(nk,[]);byName.get(nk).push(a);}
    if(pk){if(!byProcess.has(pk))byProcess.set(pk,[]);byProcess.get(pk).push(a);}
  });
  const linhas=txt.split(/\r?\n/).filter(ln=>ln.trim());
  const primeira=(linhas[0]||'').split('\t').map(_sgeImportNormText);
  const idxNome=primeira.findIndex(x=>['nome','nomedoaluno','aluno'].includes(x));
  const temCabecalho=idxNome>=0;
  let colNome=temCabecalho?idxNome:0;
  let colProc=temCabecalho?primeira.findIndex(x=>['processo','nprocesso','matricula','nmatricula'].includes(x)):-1;
  let colMac=temCabecalho?primeira.findIndex(x=>/^mac(?:[123])?$/.test(x)):-1;
  let colNpt=temCabecalho?primeira.findIndex(x=>/^npt(?:[123])?$/.test(x)):-1;
  if(!temCabecalho){const amostra=(linhas[0]||'').split('\t');colNome=/^\s*\d+\s*$/.test(amostra[0]||'')?1:0;colMac=colNome+1;colNpt=colNome+2;}
  if(colMac<0)colMac=colNome+1;
  if(colNpt<0)colNpt=colMac+1;
  let actualizados=0,campoGuardados=0,naoEncontrados=0,processosNaoEncontrados=0,ambiguos=0,nomeDivergente=0,invalidos=0,duplicados=0;
  const processados=new Set();
  for(let i=temCabecalho?1:0;i<linhas.length;i++){
    const cols=linhas[i].split('\t'),nome=String(cols[colNome]||'').trim();
    if(!nome)continue;
    const processo=colProc>=0?String(cols[colProc]||'').trim():'';
    const match=_sgeMatchImportAluno({nome,processo},alunos,byProcess,byName);
    if(match.processNotFound)processosNaoEncontrados++;
    if(match.status==='process-not-found')continue;
    if(match.status==='name-mismatch'){nomeDivergente++;continue;}
    if(match.status==='ambiguous'){ambiguos++;continue;}
    if(match.status==='missing'||match.status==='notfound'){naoEncontrados++;continue;}
    const aluno=match.aluno;
    if(processados.has(String(aluno.id))){duplicados++;continue;}
    const macRaw=String(cols[colMac]??'').trim(),nptRaw=String(cols[colNpt]??'').trim();
    const mac=macRaw===''?null:_sgeImportReadScore(macRaw),npt=nptRaw===''?null:_sgeImportReadScore(nptRaw);
    if((macRaw!==''&&mac===null)||(nptRaw!==''&&npt===null)){invalidos++;continue;}
    if(mac===null&&npt===null)continue;
    let saved=0;
    if(mac!==null&&await saveNota(aluno.id,d,S.ano,'mac'+tri,mac,{localFirst:true,imported:true}))saved++;
    if(npt!==null&&await saveNota(aluno.id,d,S.ano,'npt'+tri,npt,{localFirst:true,imported:true}))saved++;
    if(saved){actualizados++;campoGuardados+=saved;processados.add(String(aluno.id));}
  }
  closeMo('mo-paste-notas');
  if(campoGuardados){
    _lastNotasSyncAt=0;
    loadMP().catch(error=>console.warn('[Mini-Pauta] Não foi possível actualizar a vista após a importação:',error));
    // As notas importadas permanecem pendentes para o botão da Mini-Pauta,
    // que as envia pela RPC limitada ao trimestre e à pauta seleccionados.
  }
  const msg='Importação local concluída: '+actualizados+' aluno(s), '+campoGuardados+' campo(s) de nota disponíveis imediatamente.'+
    (naoEncontrados?' '+naoEncontrados+' nome(s) não encontrado(s).':'')+
    (processosNaoEncontrados?' '+processosNaoEncontrados+' registo(s) com nº de processo inexistente; foi usada a correspondência pelo nome sempre que possível.':'')+
    (ambiguos?' '+ambiguos+' correspondência(s) ambígua(s) ignorada(s).':'')+
    (nomeDivergente?' '+nomeDivergente+' processo(s) com nome incompatível ignorado(s).':'')+
    (duplicados?' '+duplicados+' linha(s) repetida(s) ignorada(s).':'')+
    (invalidos?' '+invalidos+' registo(s) com nota inválida ignorado(s).':'')+
    (campoGuardados?' A sincronização com a base de dados prossegue em segundo plano.':'');
  toast(msg,campoGuardados?'success':'warning',8000);
}

var _importNotasAssignments = window._importNotasAssignments || [];

function _sgeImportNormText(value){
  return String(value==null?'':value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
}
function _sgeImportProcessKey(value){
  return String(value==null?'':value).trim().toLowerCase().replace(/[^a-z0-9]/g,'');
}
function _sgeImportNameScore(a,b){
  const normalizar=value=>String(value==null?'':value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
  const aa=normalizar(a),bb=normalizar(b);
  if(!aa||!bb)return 0;
  if(aa===bb)return 1;
  const ta=aa.split(' '),tb=bb.split(' ');
  const ca=new Map(),cb=new Map();
  ta.forEach(x=>ca.set(x,(ca.get(x)||0)+1));
  tb.forEach(x=>cb.set(x,(cb.get(x)||0)+1));
  let common=0;
  ca.forEach((n,k)=>common+=Math.min(n,cb.get(k)||0));
  const tokenScore=(2*common)/(ta.length+tb.length||1);
  const compactA=aa.replace(/\s/g,''),compactB=bb.replace(/\s/g,'');
  const grams=x=>{const out=new Set();for(let i=0;i<x.length-1;i++)out.add(x.slice(i,i+2));return out;};
  const ga=grams(compactA),gb=grams(compactB);let same=0;
  ga.forEach(x=>{if(gb.has(x))same++;});
  const bigramScore=ga.size+gb.size?2*same/(ga.size+gb.size):0;
  return Math.max(tokenScore,bigramScore);
}
function _sgeMatchImportByName(nome,alunos,byName){
  const nomeKey=_sgeImportNormText(nome);
  const exact=byName.get(nomeKey)||[];
  if(exact.length===1)return {status:'matched',aluno:exact[0],method:'nome exacto'};
  if(exact.length>1)return {status:'ambiguous'};
  const scored=alunos.map(a=>({a,score:_sgeImportNameScore(nome,a.nome)})).sort((x,y)=>y.score-x.score);
  if(scored.length&&scored[0].score>=0.96&&(!scored[1]||scored[0].score-scored[1].score>=0.12))return {status:'matched',aluno:scored[0].a,method:'nome aproximado de alta confiança'};
  if(scored.length&&scored[0].score>=0.86)return {status:'ambiguous'};
  return {status:'notfound'};
}
function _sgeMatchImportAluno(row,alunos,byProcess,byName){
  const nome=String(row.nome||'').trim(),proc=_sgeImportProcessKey(row.processo);
  if(!nome)return {status:'missing'};
  if(proc){
    if(!byProcess.has(proc)){
      const porNome=_sgeMatchImportByName(nome,alunos,byName);
      if(porNome.status==='matched')return {...porNome,processNotFound:true};
      if(porNome.status==='ambiguous')return {status:'ambiguous',processNotFound:true};
      return {status:'process-not-found',processNotFound:true};
    }
    const scored=byProcess.get(proc).map(a=>({a,score:_sgeImportNameScore(nome,a.nome)})).sort((x,y)=>y.score-x.score);
    if(scored.length===1)return scored[0].score>=0.92?{status:'matched',aluno:scored[0].a,method:'processo+nome'}:{status:'name-mismatch'};
    if(scored.length>1&&scored[0].score>=0.96&&scored[0].score-scored[1].score>=0.15)return {status:'matched',aluno:scored[0].a,method:'processo+nome'};
    return {status:'ambiguous'};
  }
  return _sgeMatchImportByName(nome,alunos,byName);
}
function _sgeImportReadScore(value){
  if(value===null||value===undefined||String(value).trim()==='')return null;
  if(typeof value==='string'&&value.trim().startsWith('='))return null;
  const n=typeof value==='number'?value:Number(String(value).trim().replace(',','.'));
  return Number.isFinite(n)&&n>=0&&n<=20?n:null;
}
function _sgeImportTurmasDaClasse(alunos,classe){
  return [...new Set(alunos.filter(a=>_sgeNormalizeClass(a.classe)===_sgeNormalizeClass(classe)&&a.turma).map(a=>String(a.turma).trim().toUpperCase()))].sort();
}

async function _sgeRenderImportNotasDisciplinas(){
  const classeEl=$('imp-notas-cls'),box=$('imp-notas-disc-config'),info=$('imp-notas-info');
  if(!classeEl||!box)return;
  const classe=classeEl.value;
  let alunos=[];
  try{alunos=await dbByIdx('alunos','ano',S.ano);}catch(error){console.warn('[Importar Notas] Índice de ano indisponível; a usar leitura local de recuperação:',error);}
  if(!Array.isArray(alunos)||!alunos.length){
    try{
      const all=await dbAll('alunos');
      alunos=(all||[]).filter(a=>String(a.anoLectivo||a.ano||'')===String(S.ano||''));
    }catch(error){console.warn('[Importar Notas] Não foi possível recuperar a lista local de alunos:',error);}
  }
  window._sgeImportAlunosClasse=alunos;
  const turmaDisc={};
  let turmas=[];
  let disciplinas=[];
  const isTeacher=!!(currentUser&&currentUser.role==='teacher');
  if(isTeacher){
    const rows=_importNotasAssignments.filter(x=>_sgeNormalizeClass(x.classe)===_sgeNormalizeClass(classe));
    rows.forEach(x=>{
      const turma=String(x.turma||'').trim().toUpperCase();
      const disc=_sgeCanonicalDisc(x.disciplina);
      if(!turma||!disc)return;
      if(!turmaDisc[turma])turmaDisc[turma]=[];
      if(!turmaDisc[turma].includes(disc))turmaDisc[turma].push(disc);
    });
    turmas=Object.keys(turmaDisc).sort();
    disciplinas=[...new Set(turmas.flatMap(t=>turmaDisc[t]))].sort((a,b)=>a.localeCompare(b,'pt'));
  }else{
    turmas=_sgeImportTurmasDaClasse(alunos,classe);
    const configured=(S.discsPorClasse&&S.discsPorClasse[classe]&&S.discsPorClasse[classe].length)
      ?S.discsPorClasse[classe].map(_sgeCanonicalDisc).filter(Boolean):[];
    disciplinas=configured.length?[...new Set(configured)]:['Língua Portuguesa','Língua Inglesa','Língua Francesa',...DISC_BASE.slice(1)];
  }
  if(!turmas.length){
    if(!isTeacher){
      box.innerHTML='<div class="fg"><label class="fl">Disciplina a importar</label><select class="fc" id="imp-notas-disc-single">'+
        disciplinas.map(d=>'<option value="'+escHTML(d)+'">'+escHTML(d)+'</option>').join('')+
        '</select></div><div class="alert a-in">Não foram encontradas turmas com alunos nesta classe na cache local. A disciplina foi disponibilizada; confirme a sincronização/lista de alunos antes de importar.</div>';
      if(info)info.textContent='Seleccione a disciplina. A importação só poderá associar notas a alunos existentes.';
      return;
    }
    box.innerHTML='<div class="alert a-in">Não existem turmas/atribuições disponíveis para esta classe.</div>';
    if(info)info.textContent='Seleccione outra classe ou confirme as atribuições do professor.';
    return;
  }
  if(!isTeacher||disciplinas.length<=1){
    const selected=disciplinas[0]||'';
    box.innerHTML='<div class="fg"><label class="fl">Disciplina a importar</label><select class="fc" id="imp-notas-disc-single">'+
      disciplinas.map(d=>'<option value="'+escHTML(d)+'">'+escHTML(d)+'</option>').join('')+
      '</select></div><div class="alert a-in">As notas serão distribuídas automaticamente pelas turmas através da identificação dos alunos no sistema.</div>';
  }else{
    let rowsHtml='';
    turmas.forEach(t=>{
      const opts=(turmaDisc[t]||disciplinas).map(d=>'<option value="'+escHTML(d)+'">'+escHTML(d)+'</option>').join('');
      const needsChoice=(turmaDisc[t]||disciplinas).length>1;
      rowsHtml+='<div style="display:grid;grid-template-columns:minmax(90px,1fr) minmax(180px,2fr);gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--br)">'+
        '<strong>Turma '+escHTML(t)+'</strong><select class="fc imp-notas-disc-turma" data-turma="'+escHTML(t)+'">'+
        (needsChoice?'<option value="">— Escolher disciplina —</option>':'')+opts+'</select></div>';
    });
    box.innerHTML='<div class="alert a-in">Este professor tem mais de uma disciplina atribuída nesta classe. Defina a disciplina de cada turma antes de seleccionar o ficheiro.</div>'+
      '<div style="max-height:300px;overflow:auto">'+rowsHtml+'</div>';
  }
  if(info)info.textContent=turmas.length+' turma(s) disponíveis. As turmas sem alunos ou sem correspondência no ficheiro não receberão notas.';
}

async function abrirConfiguracaoImportacaoNotas(){
  try{
    const clsEl=$('imp-notas-cls'),triEl=$('imp-notas-tri'),info=$('imp-notas-info');
    if(!clsEl||!triEl){toast('A configuração de importação não está disponível.','error');return;}
    _importNotasAssignments=[];
    let classes=[];
    if(currentUser&&currentUser.role==='teacher'){
      _importNotasAssignments=await _sgeGetOwnMiniPautaAssignments();
      classes=[...new Set(_importNotasAssignments.map(x=>_sgeNormalizeClass(x.classe)))];
      if(!classes.length){toast('Não existem turmas e disciplinas atribuídas ao seu utilizador.','error');return;}
    }else{
      classes=CLASSES_LIST.slice();
    }
    clsEl.innerHTML=classes.map(c=>'<option value="'+escHTML(c)+'">'+escHTML(cls(c))+'</option>').join('');
    const preferred=gv('mp-cls');
    if(preferred&&classes.includes(preferred))clsEl.value=preferred;
    triEl.value=gv('mp-tri')||'1';
    clsEl.onchange=()=>_sgeRenderImportNotasDisciplinas().catch(e=>toast('Erro ao preparar disciplinas: '+e.message,'error'));
    await _sgeRenderImportNotasDisciplinas();
    openMo('mo-import-notas');
  }catch(error){
    console.error('[Importar Notas] Falha ao preparar configuração:',error);
    toast('Não foi possível preparar a importação: '+(error.message||error),'error');
  }
}

function _sgeGetImportNotasConfig(){
  const classe=$('imp-notas-cls')?.value||'',tri=$('imp-notas-tri')?.value||'';
  if(!classe||!['1','2','3'].includes(tri))return null;
  const turmaDisciplina={};
  const isTeacher=!!(currentUser&&currentUser.role==='teacher');
  if(isTeacher){
    const rows=_importNotasAssignments.filter(x=>_sgeNormalizeClass(x.classe)===_sgeNormalizeClass(classe));
    const turmas=[...new Set(rows.map(x=>String(x.turma||'').trim().toUpperCase()).filter(Boolean))];
    const disciplinas=[...new Set(rows.map(x=>_sgeCanonicalDisc(x.disciplina)).filter(Boolean))];
    if(!turmas.length||!disciplinas.length)return null;
    if(disciplinas.length===1){
      turmas.forEach(t=>turmaDisciplina[t]=disciplinas[0]);
    }else{
      const selects=[...document.querySelectorAll('.imp-notas-disc-turma')];
      for(const t of turmas){
        const el=selects.find(x=>String(x.dataset.turma||'').toUpperCase()===t);
        if(!el||!el.value)return null;
        const permitted=rows.filter(x=>String(x.turma||'').trim().toUpperCase()===t).map(x=>_sgeCanonicalDisc(x.disciplina));
        if(!permitted.includes(_sgeCanonicalDisc(el.value)))return null;
        turmaDisciplina[t]=_sgeCanonicalDisc(el.value);
      }
    }
  }else{
    const disc=$('imp-notas-disc-single')?.value||'';
    if(!disc)return null;
    const alunos=window._sgeImportAlunosClasse||[];
    _sgeImportTurmasDaClasse(alunos,classe).forEach(t=>turmaDisciplina[t]=_sgeCanonicalDisc(disc));
  }
  return {classe,tri,turmaDisciplina,ano:S.ano};
}

function iniciarSeleccaoFicheiroNotas(){
  const cfg=_sgeGetImportNotasConfig();
  if(!cfg||!Object.keys(cfg.turmaDisciplina).length){
    toast('Complete a disciplina de todas as turmas antes de seleccionar o ficheiro.','warning');
    return;
  }
  _pendingNotasImportConfig=cfg;
  closeMo('mo-import-notas');
  const input=$('notas-input');
  if(input)input.click();
}

async function importarNotasExcel(file,config){
  if(!file||!config)return;
  if(typeof XLSX==='undefined'){toast('Biblioteca de leitura Excel indisponível.','error');return;}
  try{
    const buffer=await file.arrayBuffer();
    const wb=XLSX.read(buffer,{type:'array',cellDates:false});
    const allRows=[];
    let invalidInput=0;
    const triCols={'1':[3,4],'2':[6,7],'3':[9,10]};
    for(const sheetName of wb.SheetNames){
      const ws=wb.Sheets[sheetName];
      const rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null});
      let inTable=false;
      for(let i=0;i<rows.length;i++){
        const row=rows[i]||[];
        const first=_sgeImportNormText(row[0]);
        const second=_sgeImportNormText(row[1]);
        if(first.startsWith('ord')&&second.includes('matr')){
          inTable=true;
          continue;
        }
        if(!inTable)continue;
        const ordinal=Number(row[0]);
        const nome=String(row[2]||'').trim();
        if(!Number.isFinite(ordinal)||ordinal<=0||!nome)continue;
        const cols=triCols[String(config.tri)];
        const macRaw=row[cols[0]],nptRaw=row[cols[1]];
        const macBlank=macRaw===null||macRaw===undefined||String(macRaw).trim()==='';
        const nptBlank=nptRaw===null||nptRaw===undefined||String(nptRaw).trim()==='';
        const macOriginal=_sgeImportReadScore(macRaw);
        const npt=_sgeImportReadScore(nptRaw);
        // Um valor não vazio mas inválido não pode ser confundido com MAC/NPT em falta.
        if((!macBlank&&macOriginal===null)||(!nptBlank&&npt===null)){
          invalidInput++;
          continue;
        }
        // NPT sem MAC recebe MAC=4; linhas sem ambas as notas são ignoradas.
        const mac=macBlank&&npt!==null?4:macOriginal;
        if(macBlank&&nptBlank)continue;
        allRows.push({sheet:sheetName,row:i+1,nome,processo:row[1],mac,npt});
      }
    }
    if(!allRows.length){
      toast(invalidInput
        ? 'Nenhuma linha válida para importar. '+invalidInput+' registo(s) continham notas MAC/NPT inválidas; nenhuma nota foi alterada.'
        : 'O ficheiro foi lido, mas não contém notas MAC/NPT preenchidas no trimestre seleccionado. Nenhuma nota foi alterada.','warning',6500);
      return;
    }
    const alunos=(await dbByIdx('alunos','ano',config.ano)).filter(a=>_sgeNormalizeClass(a.classe)===_sgeNormalizeClass(config.classe));
    if(!alunos.length){toast('Não existem alunos registados nesta classe no ano lectivo '+config.ano+'.','error');return;}
    const byProcess=new Map(),byName=new Map();
    alunos.forEach(a=>{
      const p=_sgeImportProcessKey(a.processo),n=_sgeImportNormText(a.nome);
      if(p){if(!byProcess.has(p))byProcess.set(p,[]);byProcess.get(p).push(a);}
      if(n){if(!byName.has(n))byName.set(n,[]);byName.get(n).push(a);}
    });
    let matched=0,fieldsSaved=0,notFound=0,processNotFound=0,ambiguous=0,nameMismatch=0,noTurma=0,invalid=invalidInput;
    const processed=new Set(),updatedStudents=new Set();
    for(const row of allRows){
      const match=_sgeMatchImportAluno(row,alunos,byProcess,byName);
      if(match.processNotFound)processNotFound++;
      if(match.status==='process-not-found'){notFound++;continue;}
      if(match.status==='notfound'||match.status==='missing'){notFound++;continue;}
      if(match.status==='name-mismatch'){nameMismatch++;continue;}
      if(match.status==='ambiguous'){ambiguous++;continue;}
      const aluno=match.aluno;
      const turma=String(aluno.turma||'').trim().toUpperCase();
      const disc=config.turmaDisciplina[turma];
      if(!disc){noTurma++;continue;}
      const key=aluno.id+'|'+disc;
      if(processed.has(key)){continue;}
      processed.add(key);
      let savedForStudent=0;
      if(row.mac!==null){
        const result=await saveNota(aluno.id,disc,config.ano,'mac'+config.tri,row.mac,{localFirst:true,imported:true});
        if(result){fieldsSaved++;savedForStudent++;}
      }
      if(row.npt!==null){
        const result=await saveNota(aluno.id,disc,config.ano,'npt'+config.tri,row.npt,{localFirst:true,imported:true});
        if(result){fieldsSaved++;savedForStudent++;}
      }
      if(savedForStudent){matched++;updatedStudents.add(aluno.id);}
      else invalid++;
    }
    const msg='Importação local concluída: '+updatedStudents.size+' aluno(s) actualizado(s), '+fieldsSaved+' campo(s) de nota disponíveis imediatamente.'+
      (notFound?' '+notFound+' aluno(s) não encontrado(s).':'')+
      (processNotFound?' '+processNotFound+' registo(s) com nº de processo inexistente; foi usada a correspondência pelo nome sempre que possível.':'')+
      (ambiguous?' '+ambiguous+' correspondência(s) ambígua(s) ignorada(s).':'')+
      (nameMismatch?' '+nameMismatch+' número(s) de processo com nome incompatível ignorado(s).':'')+
      (noTurma?' '+noTurma+' aluno(s) sem disciplina configurada para a turma.':'')+
      (invalid?' '+invalid+' registo(s) não gravado(s) por validação/permissão.':'')+
      (fieldsSaved?' As notas ficaram guardadas localmente. Use ☁️ Sync para as enviar; o botão da Mini-Pauta envia apenas a turma, disciplina e trimestre seleccionados.':'');
    toast(msg,fieldsSaved?'success':'warning',8000);
    if(gv('mp-cls')===config.classe){
      _lastNotasSyncAt=0;
      loadMP().catch(error=>console.warn('[Mini-Pauta] Não foi possível actualizar a vista após a importação Excel:',error));
    }
    // A importação não envia notas em segundo plano: o botão da Mini-Pauta
    // é responsável pelo envio explícito e limitado ao contexto seleccionado.
    logAction('importacao','notas','Importação Excel de notas: '+updatedStudents.size+' aluno(s), '+fieldsSaved+' campo(s), classe '+config.classe+', trimestre '+config.tri+'.');
  }catch(error){
    console.error('[Importar Notas Excel]',error);
    toast('Erro ao importar o ficheiro: '+(error.message||error),'error',7000);
  }
}



// ── Detecção automática de sexo pelo primeiro nome ─────────────────────────
// Base de dados de primeiros nomes comuns em Angola/Portugal
const _NOMES_F = new Set([
  'adelaide','adélia','adriana','agostinha','albertina','alcinda','alcione','alda','aldina',
  'alessandra','alexandra','alice','aline','alzira','amália','amélia','ana','anabela','anália',
  'anastácia','ângela','angelina','angelita','anita','antónia','araceli','arlete','armanda',
  'aurora','beatriz','benedita','brenda','brígida','carina','carla','carlota','carmen',
  'carolina','catarina','cecília','celeste','célia','céu','cidália','cláudia','conceição',
  'cristiana','cristina','daniela','deolinda','diana','dilma','dina','domingas','dulce',
  'edite','eduarda','eliana','elisa','elisabete','elizete','elvira','emília','eneida',
  'esperança','eugénia','eva','fabiana','fátima','felicidade','fernanda','filomena','flor',
  'florinda','francisca','gabriela','gilberta','glória','graça','helena','henedina','hermínia',
  'ilda','inês','isabel','isaura','ivone','jacinta','jéssica','joana','joaquina','josefa',
  'juliana','júlia','júlide','justina','kamila','katia','laura','laurinda','leandra','letícia',
  'lídia','lilian','liliana','lina','lorena','lúcia','luciana','luísa','lurdes','madalena',
  'manuela','marcelina','margarida','maria','mariana','marilene','marinela','marta','matilde',
  'micaela','mila','míriam','mónica','natália','natali','nelsa','noémia','nora','odete',
  'olga','olivia','orlanda','paula','paulina','perpétua','piedade','rachel','raquel','rebeca',
  'regina','rosa','rosalina','rosário','rosita','ruth','sandra','sara','selma','sílvia',
  'simone','sónia','sofia','susana','tatiana','teresa','tânia','úrsula','valéria','vanessa',
  'vera','victoria','vitória','viviane','wanda','xana','yara','zita','zulmira',
  // Nomes angolanos femininos comuns
  'andresa','chitanda','chianga','kuanga','lueji','lupita','maísa','malaika','malonga',
  'mariza','meijer','muanda','nafissa','ndaia','nela','nganga','ngola','nkossi','ntombi',
  'nzinga','sanza','sengui','simba','talitha','tudia','weza','yolanda','zelda'
]);
const _NOMES_M = new Set([
  'abílio','adão','adelino','adriano','agostinho','alberto','albino','alcides','aldo',
  'alexandre','alfredo','almiro','álvaro','ambrósio','américo','amílcar','ângelo','aniceto',
  'antónio','armando','arnaldo','artur','augusto','aurélico','baltazar','benedito','benjamim',
  'bernardo','bráulio','calisto','caetano','carlos','celestino','cézar','cipriano','cláudio',
  'constâncio','cristiano','danilo','david','delfim','domingos','duarte','edgar','edmundo',
  'eduardo','elias','emídio','emílio','ernesto','estêvão','eugénio','evaristo','ezequiel',
  'fábio','felisberto','félix','fernão','filipe','francisco','frederico','gabriel','gentil',
  'geraldo','gil','gonçalo','graças','gregório','guilherme','gustavo','helder','hélio',
  'herique','humberto','igor','ilídio','ismael','ivan','jacinto','jaime','januário',
  'jerónimo','jesus','joel','jorge','josé','júlio','leandro','leonel','lino','lourenço',
  'lucas','luís','luíz','manuel','marcos','mário','martinho','mateus','miguel','moisés',
  'narciso','nelson','nicolau','nuno','onésimo','orlando','oscar','osvaldo','ovídio',
  'paulo','pedro','quinzinho','rafael','ramiro','reinaldo','renato','ricardo','roberto',
  'rodrigo','roque','rui','salvador','sandro','sérgio','silvestre','simão','tiago',
  'timóteo','tomás','valdemar','valentim','vasco','victor','vitorino','waldo','zacarias',
  // Nomes angolanos masculinos comuns
  'acácio','afonso','agostino','angola','armindo','arnalda','avelino','azevedo','bela',
  'bunga','calisto','cassule','cubango','cunene','damba','dande','dembele','dikembe',
  'diogo','dombele','efraim','ekwensi','fundanga','hapunda','kalumba','kamuanga','kangamba',
  'kaseke','kasule','kavango','kibala','kiluanje','kimbangu','kitoko','kizito','kota',
  'kuando','kuanza','kuito','kwame','lunda','luvualu','malanje','malebo','malembe',
  'mandume','mavinga','mbala','mbanga','muanda','muene','mukanda','mulundu','mussulo',
  'muteba','nambwa','neto','ngola','njinga','nkamba','nkosi','nzau','quibala','samba',
  'sangi','savimbi','sebastião','sousa','tchilemba','tombo','uamba','uige','vunge',
  'zango','zeca','zompa'
]);

function _detectarSexo(nomeCompleto) {
  if (!nomeCompleto || typeof nomeCompleto !== 'string') return '';
  // Normalizar e pegar primeiro nome
  const partes = nomeCompleto.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z ]/g,'').trim().split(/\s+/);
  const primeiro = partes[0] || '';
  if (!primeiro) return '';
  if (_NOMES_F.has(primeiro)) return 'F';
  if (_NOMES_M.has(primeiro)) return 'M';
  // Heurística por terminação: nomes a terminar em 'a' (excepções: luca, nikita, etc.)
  const excepcoes_a_masc = new Set(['luca','nikita','costa','sousa','borba','vieira','silva','pereira','moreira']);
  if (primeiro.endsWith('a') && !excepcoes_a_masc.has(primeiro)) return 'F';
  if (primeiro.endsWith('ina') || primeiro.endsWith('ela') || primeiro.endsWith('ita')) return 'F';
  if (primeiro.endsWith('o') || primeiro.endsWith('os') || primeiro.endsWith('ão')) return 'M';
  return ''; // desconhecido — não assumir
}

// ══════════════════════════════════════════════════════════════════
// MIGRAÇÃO DO SGE EXCEL (.xlsm) → SGE WEB
// Lê: "Lista dos alunos" + folhas de disciplinas (MAC+NPT, 3 trimestres)
// ══════════════════════════════════════════════════════════════════

// Mapeamento: nome da folha no .xlsm → nome da disciplina no SGE Web
const _MIGR_DISC_MAP = {
  'língua portuguesa'    : 'Língua Portuguesa',
  'l. portuguesa'        : 'Língua Portuguesa',
  'l.portuguesa'         : 'Língua Portuguesa',
  'port'                 : 'Língua Portuguesa',
  'língua estrangeira'   : null,          // resolvido dinamicamente (Inglês/Francês)
  'l. estrangeira'       : null,
  'língua inglesa'       : 'Língua Inglesa',
  'l. inglesa'           : 'Língua Inglesa',
  'inglês'               : 'Língua Inglesa',
  'ingles'               : 'Língua Inglesa',
  'língua francesa'      : 'Língua Francesa',
  'l. francesa'          : 'Língua Francesa',
  'francês'              : 'Língua Francesa',
  'frances'              : 'Língua Francesa',
  'matemática'           : 'Matemática',
  'matematica'           : 'Matemática',
  'mat'                  : 'Matemática',
  'biologia'             : 'Biologia',
  'bio'                  : 'Biologia',
  'física'               : 'Física',
  'fisica'               : 'Física',
  'fís'                  : 'Física',
  'química'              : 'Química',
  'quimica'              : 'Química',
  'quím'                 : 'Química',
  'geografia'            : 'Geografia',
  'geo'                  : 'Geografia',
  'história'             : 'História',
  'historia'             : 'História',
  'hist'                 : 'História',
  'educação física'      : 'Ed. Física',
  'educacao fisica'      : 'Ed. Física',
  'ed. física'           : 'Ed. Física',
  'ed. fisica'           : 'Ed. Física',
  'ed.física'            : 'Ed. Física',
  'ed fis'               : 'Ed. Física',
  'emc'                  : 'E.M.C',
  'e.m.c'                : 'E.M.C',
  'e.m.c.'               : 'E.M.C',
  'educação moral'       : 'E.M.C',
  'moral e civica'       : 'E.M.C',
  'evp'                  : 'E.V.P',
  'e.v.p'                : 'E.V.P',
  'e.v.p.'               : 'E.V.P',
  'educação visual'      : 'E.V.P',
  'visual e plastica'    : 'E.V.P',
  'educação laboral'     : 'Ed. Laboral',
  'educacao laboral'     : 'Ed. Laboral',
  'ed. laboral'          : 'Ed. Laboral',
  'ed.laboral'           : 'Ed. Laboral',
  'e. lab'               : 'Ed. Laboral',
  'e.lab'                : 'Ed. Laboral',
};

// Colunas no .xlsm para cada trimestre (índice 0-based dentro da linha de dados)
// Estrutura da folha de disciplina (linha de dados começa na linha 15, índice 14):
// col C(2)=Nº  D(3)=Nome  E(4)=MAC₁  F(5)=NPP₁  G(6)=NPT₁  H(7)=MT₁
// I(8)=MAC₂  J(9)=NPP₂  K(10)=NPT₂  L(11)=MT₂
// M(12)=MAC₃  N(13)=NPT₃  O(14)=MT₃
// ATENÇÃO: índices reais após sheet_to_json header:1 → col A=idx0
const _MIGR_COLS = {
  1: { mac: 4, npt: 6 },   // T1: col E=MAC₁, col G=NPT₁
  2: { mac: 8, npt: 10 },  // T2: col I=MAC₂, col K=NPT₂
  3: { mac: 12, npt: 13 }, // T3: col M=MAC₃, col N=NPT₃
};

function _migLog(msg, tipo) {
  const el = document.getElementById('mig-log');
  if (!el) return;
  el.style.display = 'block';
  const cor = tipo==='ok'?'#22c55e': tipo==='er'?'#ef4444': tipo==='wa'?'#f59e0b':'var(--tx2)';
  el.innerHTML += `<div style="color:${cor}">${msg}</div>`;
  el.scrollTop = el.scrollHeight;
}

function _migClearLog() {
  const el = document.getElementById('mig-log');
  if (el) { el.innerHTML = ''; el.style.display = 'none'; }
}

function _migParseNota(val) {
  if (val === null || val === undefined || val === '' || val === '—' || val === '-') return null;
  if (typeof val === 'string') val = val.replace(',', '.').trim();
  const n = parseFloat(val);
  if (isNaN(n) || n < 0 || n > 20) return null;
  return n;
}

// Normaliza nome para comparação fuzzy
function _migNormNome(s) {
  return String(s||'').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9 ]/g,'').replace(/\s+/g,' ').trim();
}

// Match entre nome do xlsm e nome no SGE Web (primeira palavra ou substring)
function _migMatchAluno(nomeXlsm, listaAlunos) {
  const nx = _migNormNome(nomeXlsm);
  if (!nx) return null;
  // Tentativa 1: match exacto normalizado
  let found = listaAlunos.find(a => _migNormNome(a.nome) === nx);
  if (found) return found;
  // Tentativa 2: nome do xlsm contém o nome do aluno (substring)
  found = listaAlunos.find(a => nx.includes(_migNormNome(a.nome)));
  if (found) return found;
  // Tentativa 3: nome do aluno contém o nome do xlsm
  found = listaAlunos.find(a => _migNormNome(a.nome).includes(nx));
  if (found) return found;
  // Tentativa 4: primeiras duas palavras coincidem
  const nx2 = nx.split(' ').slice(0,2).join(' ');
  found = listaAlunos.find(a => _migNormNome(a.nome).startsWith(nx2));
  if (found) return found;
  return null;
}

// Guardar nota durante migração:
// - ignora silenciosamente alunos desistidos em trimestres anteriores
// - usa saveNota com flag de migração para não mostrar toast de bloqueio
async function _migSaveNota(aid, disc, ano, campo, val) {
  if (!aid || !disc || !ano || !campo) return;
  const id = (window.notaKey||function(a,d,y){return a+'__'+d+'__'+y.replace(/\//g,'_');})(aid, disc, ano);
  let n = await (window.dbGet||async function(){return null})('notas', id).catch(()=>null);
  if (!n || Array.isArray(n) || typeof n !== 'object') {
    n = {id, alunoId:aid, disciplina:disc, anoLectivo:ano,
         mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null,ne:null,rec:null};
  }
  ['mac1','npt1','mt1','mac2','npt2','mt2','mac3','npt3','mt3','ne','rec'].forEach(c=>{if(n[c]===undefined)n[c]=null;});
  n.id = id; n[campo] = val;
  if (campo !== 'ne' && campo !== 'rec') {
    const t = campo.slice(-1);
    n['mt'+t] = (window.calcMT||function(a,b){if(a===null&&b===null)return null;return Math.round(((a||0)+(b||0))/2*100)/100;})(n['mac'+t], n['npt'+t]);
  }
  n._updatedAt = Date.now(); n._syncPending = true;
  (window.fbWrite||function(){})('notas', n.id, n);
  await (window.dbPut||function(){return Promise.resolve();})('notas', n);
}

function abrirMigrarXlsm() {
  _migClearLog();
  const migCls = document.getElementById('mig-cls');
  const migTrm = document.getElementById('mig-trm');
  if (migCls) (window.popClasses||function(){})('mig-cls', false);
  if (migTrm) {
    migTrm.innerHTML = '<option value="">-- Selecionar --</option><option value="TODAS">🔀 Todas (identificar por nome)</option>';
    TURMAS.forEach(t => { migTrm.innerHTML += `<option value="${t}">Turma ${t}</option>`; });
  }
  (window.openMo||function(){})('mo-migrar-xlsm');
}

async function processarMigracaoXlsm(file) {
  const cls_dest  = document.getElementById('mig-cls')?.value;
  const trm_dest  = document.getElementById('mig-trm')?.value;
  const per_dest  = document.getElementById('mig-per')?.value  || 'Manhã';
  const lng_dest  = document.getElementById('mig-lng')?.value  || 'Inglês';
  const optAlunos = document.getElementById('mig-opt-alunos')?.checked !== false;
  const optNotas  = document.getElementById('mig-opt-notas')?.checked !== false;
  const todasTurmas = trm_dest === 'TODAS';

  if (!cls_dest || !trm_dest) {
    (window.toast||function(){})('Seleccione a Classe de destino e a Turma (ou "Todas").', 'error'); return;
  }
  if (!optAlunos && !optNotas) {
    (window.toast||function(){})('Seleccione pelo menos uma opção de importação.', 'error'); return;
  }

  _migClearLog();
  _migLog('📂 A ler o ficheiro…', 'info');
  if (todasTurmas) _migLog('🔀 Modo "Todas as turmas": alunos identificados por nome em qualquer turma da classe ' + cls_dest + '.', 'info');

  // Desabilitar botão durante processamento
  const btnSel = document.getElementById('btn-mig-sel-file');
  if (btnSel) btnSel.disabled = true;

  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellFormula: false });

    _migLog(`✅ Ficheiro carregado. Folhas: ${wb.SheetNames.length}`, 'ok');

    // ── FASE 1: Importar lista de alunos ──────────────────────────
    let alunosImportados = []; // lista de {id, nome} dos alunos criados/existentes
    const anoAtual = (window.S && window.S.ano) ? window.S.ano : '';

    if (optAlunos && !todasTurmas) {
      // Modo turma específica: importa lista de alunos normalmente
      _migLog('', 'info');
      _migLog('👥 A processar Lista dos Alunos…', 'info');

      const wsListaNome = wb.SheetNames.find(n => n.toLowerCase().includes('lista'));
      if (!wsListaNome) {
        _migLog('⚠️ Folha "Lista dos alunos" não encontrada — a saltar.', 'wa');
      } else {
        const wsLista = wb.Sheets[wsListaNome];
        const rowsLista = XLSX.utils.sheet_to_json(wsLista, { header: 1, defval: null });

        let dataStartRow = -1;
        for (let i = 0; i < rowsLista.length; i++) {
          const r = rowsLista[i];
          if (!r) continue;
          const has = r.some(c => c && String(c).toLowerCase().includes('nome'));
          const hasN = r.some(c => c && String(c).toLowerCase().replace(/[^a-z]/g,'') === 'n');
          if (has && hasN) { dataStartRow = i + 1; break; }
          if (r[2] !== null && !isNaN(parseInt(r[2])) && typeof r[3] === 'string' && r[3].length > 3) {
            dataStartRow = i; break;
          }
        }
        if (dataStartRow < 0) dataStartRow = 15;

        let cntA = 0, cntASkip = 0;
        for (let i = dataStartRow; i < rowsLista.length; i++) {
          const row = rowsLista[i];
          if (!row) continue;
          const num  = row[2];
          const nome = row[3];
          if (!nome || typeof nome !== 'string' || nome.trim().length < 3) continue;
          if (!num && isNaN(parseInt(num))) continue;

          const nomeLimpo = nome.trim();
          const idadeVal  = parseInt(row[4]) || 0;
          const sexoRaw   = String(row[5]||'').trim().toUpperCase();
          const sexo      = sexoRaw.startsWith('F') ? 'F' : sexoRaw.startsWith('M') ? 'M' : ((window._detectarSexo||function(){return "M"})(nomeLimpo)||'M');
          const dnasc     = idadeVal ? String(new Date().getFullYear() - idadeVal) + '-01-01' : '';

          const existing = (await (window.dbByIdx||function(){return Promise.resolve([])})("alunos","ano",anoAtual)).find(
            a => a.classe === cls_dest && a.turma === trm_dest &&
                 _migNormNome(a.nome) === _migNormNome(nomeLimpo)
          );
          if (existing) {
            alunosImportados.push({ id: existing.id, nome: existing.nome });
            cntASkip++;
            continue;
          }

          let masterId = null;
          if (!masterId) masterId = (window.uid||function(){return "id_"+Date.now()+"_"+Math.random().toString(36).slice(2)})();
          const proc = await (window.gerarProc||async function(){return "P"+Date.now()})().catch(()=> 'P' + Date.now());

          const novoAluno = {
            id: (window.uid||function(){return "id_"+Date.now()+"_"+Math.random().toString(36).slice(2)})(), processo: proc, nome: nomeLimpo, sexo, dnasc,
            pai:'', mae:'', enc:'', tel:'', email:'', nat:'', mun:'', prov:'', deficiencia:'Não tem',
            bi:'', biLoc:'', biDat:'', classe: cls_dest, turma: trm_dest,
            periodo: per_dest, lingua: lng_dest, foto:'',
            anoLectivo: anoAtual, masterId,
            criadoEm: new Date().toISOString(), _updatedAt: Date.now()
          };
          novoAluno._ordemLista = _sgeNextRosterOrder(await window.dbByIdx('alunos','ano',anoAtual), cls_dest, trm_dest, anoAtual);
          (window.fbWrite||function(){})('alunos', novoAluno.id, novoAluno);
          await (window.dbPut||function(){return Promise.resolve()})('alunos', novoAluno);
          alunosImportados.push({ id: novoAluno.id, nome: novoAluno.nome });
          cntA++;
        }
        _migLog(`✅ Alunos: ${cntA} importados, ${cntASkip} já existiam (ignorados).`, 'ok');
        (window.scheduleAutoSync||function(){})();
        (window.loadAlunos||function(){})();
        (window.loadDash||function(){})();
      }
    } else if (todasTurmas) {
      _migLog('ℹ️ Modo "Todas as turmas": importação de alunos ignorada — apenas notas serão migradas por nome.', 'info');
    }

    // ── FASE 2: Importar notas ────────────────────────────────────
    if (optNotas) {
      _migLog('', 'info');
      _migLog('📊 A processar Mini-Pautas (notas)…', 'info');

      // Para modo "Todas": carregar TODOS os alunos da classe, independentemente da turma
      let listaAlunos = await (window.dbByIdx||function(){return Promise.resolve([])})("alunos","ano",anoAtual);
      if (todasTurmas) {
        listaAlunos = listaAlunos.filter(a => a.classe === cls_dest);
        _migLog(`ℹ️ ${listaAlunos.length} alunos encontrados na classe ${cls_dest} (todas as turmas).`, 'info');
      } else {
        listaAlunos = listaAlunos.filter(a => a.classe === cls_dest && a.turma === trm_dest);
      }

      // Em modo "Todas": se um aluno da pauta não existir no sistema, criar na turma padrão 'A'
      // (o utilizador pode depois mover o aluno para a turma correcta)

      if (listaAlunos.length === 0 && !todasTurmas) {
        _migLog('⚠️ Nenhum aluno encontrado na turma de destino. Importe os alunos primeiro.', 'wa');
      } else {
        const nomeLingEst = lng_dest === 'Francês' ? 'Língua Francesa' : 'Língua Inglesa';

        let totalNotasSalvas = 0;
        let totalNaoEncontrados = 0;

        for (const sheetName of wb.SheetNames) {
          const sheetKey = sheetName.toLowerCase().replace(/\s+/g,' ').trim();
          let discDestino = null;

          if (sheetKey.includes('língua estrangeira') || sheetKey.startsWith('língua estr')) {
            discDestino = nomeLingEst;
          } else {
            for (const [key, val] of Object.entries(_MIGR_DISC_MAP)) {
              if (sheetKey.startsWith(key) || sheetKey === key) {
                discDestino = val;
                break;
              }
            }
          }
          if (!discDestino) continue;

          const ws = wb.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

          let dataStart = -1;
          for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            if (!r) continue;
            if (r[2] !== null && !isNaN(parseInt(r[2])) &&
                typeof r[3] === 'string' && r[3].length > 3 &&
                !r[3].toLowerCase().includes('nome') && !r[3].toLowerCase().includes('aluno')) {
              dataStart = i;
              break;
            }
          }
          if (dataStart < 0) {
            _migLog(`⚠️ ${sheetName}: não encontrei linha de dados — a saltar.`, 'wa');
            continue;
          }

          let cntN = 0, cntNF = 0;
          for (let i = dataStart; i < rows.length; i++) {
            const row = rows[i];
            if (!row) continue;
            const numOrdem = row[2];
            const nomeXlsm = row[3];
            if (!nomeXlsm || typeof nomeXlsm !== 'string' || nomeXlsm.trim().length < 3) continue;
            if (numOrdem === null || isNaN(parseInt(numOrdem))) continue;

            let aluno = _migMatchAluno(nomeXlsm.trim(), listaAlunos);

            // Se não encontrou e estamos em modo "Todas", criar o aluno automaticamente
            if (!aluno && todasTurmas) {
              // Sem BI nem data de nascimento exacta, não associar automaticamente a registos de outros anos apenas pelo nome.
              let masterIdNovo = (window.uid||function(){return "id_"+Date.now()+"_"+Math.random().toString(36).slice(2)})();
              const procNovo = await (window.gerarProc||async function(){return "P"+Date.now()})().catch(()=> 'P' + Date.now());
              const sexoNovo = (window._detectarSexo||function(){return "M"})(nomeXlsm.trim()) || 'M';
              const novoAlunoMig = {
                id: (window.uid||function(){return "id_"+Date.now()+"_"+Math.random().toString(36).slice(2)})(), processo: procNovo, nome: nomeXlsm.trim(), sexo: sexoNovo, dnasc: '',
                pai:'', mae:'', enc:'', tel:'', email:'', nat:'', mun:'', prov:'', deficiencia:'Não tem',
                bi:'', biLoc:'', biDat:'', classe: cls_dest, turma: 'A',
                periodo: per_dest, lingua: lng_dest, foto:'',
                anoLectivo: anoAtual, masterId: masterIdNovo,
                criadoEm: new Date().toISOString(), _updatedAt: Date.now()
              };
              novoAlunoMig._ordemLista = _sgeNextRosterOrder(await window.dbByIdx('alunos','ano',anoAtual), cls_dest, 'A', anoAtual);
              (window.fbWrite||function(){})('alunos', novoAlunoMig.id, novoAlunoMig);
              await (window.dbPut||function(){return Promise.resolve()})('alunos', novoAlunoMig);
              listaAlunos.push(novoAlunoMig);
              aluno = novoAlunoMig;
              _migLog(`  ➕ Aluno criado automaticamente: ${nomeXlsm.trim()} → ${cls_dest}ª T.A`, 'info');
            }

            if (!aluno) {
              cntNF++;
              continue;
            }

            for (const [tri, cols] of Object.entries(_MIGR_COLS)) {
              const macVal = _migParseNota(row[cols.mac]);
              const nptVal = _migParseNota(row[cols.npt]);

              // Importar sempre as notas do Excel tal como estão.
              // A lógica de "desistido" aplica-se apenas na visualização
              // (Pauta Geral / Pauta Trimestral) — nunca durante a importação,
              // pois quando se importa uma disciplina as restantes ainda não foram
              // carregadas, o que causaria falsos positivos de desistência.
              if (macVal !== null) {
                await _migSaveNota(aluno.id, discDestino, anoAtual, 'mac' + tri, macVal);
                cntN++;
              }
              if (nptVal !== null) {
                await _migSaveNota(aluno.id, discDestino, anoAtual, 'npt' + tri, nptVal);
                cntN++;
              }
            }
          }

          totalNotasSalvas += cntN;
          totalNaoEncontrados += cntNF;
          const cor = cntN > 0 ? 'ok' : 'wa';
          _migLog(`  📖 ${discDestino}: ${cntN} notas salvas${cntNF > 0 ? ` (${cntNF} alunos não cruzados)` : ''}.`, cor);
        }

        (window.scheduleAutoSync||function(){})();
        _migLog('', 'info');
        _migLog(`✅ Total: ${totalNotasSalvas} notas importadas.${totalNaoEncontrados > 0 ? ` ⚠️ ${totalNaoEncontrados} alunos não cruzados (verificar nomes).` : ''}`, 'ok');
        (window.loadMP||function(){})();
      }
    }

    _migLog('', 'info');
    _migLog('🎉 Migração concluída!', 'ok');
    (window.toast||function(){})('Migração concluída!', 'success');

  } catch(err) {
    _migLog('❌ Erro: ' + err.message, 'er');
    (window.toast||function(){})('Erro na migração: ' + err.message, 'error');
    console.error('[Migração]', err);
  } finally {
    if (btnSel) btnSel.disabled = false;
  }
}

async function exportarExcel(){
  const c=gv('al-cls'), t=gv('al-trm');
  let alunos = await dbByIdx('alunos','ano',S.ano);
  if(c) alunos = alunos.filter(a=>a.classe===c);
  if(t) alunos = alunos.filter(a=>a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  const _porTurma = new Map();
  const data = alunos.map((a)=>{const k=a.classe+'|'+a.turma;const n=(_porTurma.get(k)||0)+1;_porTurma.set(k,n);return [n, a.processo, a.nome, a.sexo, idade(a.dnasc), cls(a.classe), 'Turma '+a.turma, a.periodo||''];});
  const ws = XLSX.utils.aoa_to_sheet([['Nº','Processo','Nome','Sexo','Idade','Classe','Turma','Período'], ...data]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Alunos');
  XLSX.writeFile(wb, 'lista_alunos_'+S.ano.replace('/','_')+'.xlsx');
  (window.toast||function(){})('Exportado!','success');
}

// ========== EXPORTAR EXCEL — PAUTA TRIMESTRAL ==========
async function exportarExcelPT(){
  const c=gv('pt-cls'), t=gv('pt-trm'), tri=gv('pt-tri')||'1';
  if(!c||!t){ (window.toast||function(){})('Seleccione Classe e Turma primeiro.','warning'); return; }
  let alunos = await dbByIdx('alunos','ano',S.ano);
  alunos = alunos.filter(a=>a.classe===c && a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  if(!alunos.length){ (window.toast||function(){})('Nenhum aluno encontrado.','warning'); return; }
  const notas = await getAllNotasAno(); // OPT-5
  const dd = _sgeDiscsPautaTrimestral(alunos[0]);
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';

  const wb = XLSX.utils.book_new();
  // Cabeçalho da escola
  const aoa = [];
  aoa.push([S.cab1||'']);
  aoa.push([S.cab2||'']);
  aoa.push([S.cab3||'']);
  aoa.push([S.cab4||'']);
  aoa.push([S.escola||'']);
  aoa.push([]);
  aoa.push(['PAUTA TRIMESTRAL — '+tri+'º Trimestre']);
  aoa.push([cls(c)+' · Turma '+t+(dtN?' · Dir. Turma: '+dtN:'')]);
  aoa.push([]);
  // Cabeçalho das colunas
  aoa.push(['#','Nome do Aluno',...dd.map(d=>d+' (MT'+tri+')'),'Situação']);
  // Linhas de alunos — mesma regra da pauta trimestral apresentada no ecrã.
  for(let i=0;i<alunos.length;i++){
    const a=alunos[i];
    let negD=0, negativaPortugues=false, negativaMatematica=false;
    const isDesistido=_sgeAlunoDesistidoPorNotas(a,dd,notas,S.ano,false);
    const cells=dd.map(d=>{
      const n=getN(notas,a.id,d,S.ano);
      const mt=n['mt'+tri];
      const negativa=mt===null||mt===undefined||mt<10;
      if(negativa){
        negD++;
        if(_normDisc(d)==='Língua Portuguesa')negativaPortugues=true;
        if(_normDisc(d)==='Matemática')negativaMatematica=true;
      }
      if(mt===null||mt===undefined)return '--';
      return parseFloat(mt).toFixed(2);
    });
    const sit=isDesistido?'Desistido/a':
      (negD>=3||(negativaPortugues&&negativaMatematica))?'Não Apto/a':'Apto/a';
    aoa.push([i+1,a.nome,...cells,sit]);
  }
  // Assinaturas
  aoa.push([]);
  (S.signatarios||[]).forEach(s=>aoa.push([s.cargo+': '+s.nome]));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // Larguras de coluna
  ws['!cols'] = [{wch:4},{wch:30},...dd.map(()=>({wch:12})),{wch:14}];
  // Estilos de cabeçalho (xls não suporta styles no xlsx.full.min.js gratuito, mas aplicamos merges)
  ws['!merges'] = [
    {s:{r:0,c:0},e:{r:0,c:dd.length+2}},
    {s:{r:1,c:0},e:{r:1,c:dd.length+2}},
    {s:{r:2,c:0},e:{r:2,c:dd.length+2}},
    {s:{r:3,c:0},e:{r:3,c:dd.length+2}},
    {s:{r:4,c:0},e:{r:4,c:dd.length+2}},
    {s:{r:6,c:0},e:{r:6,c:dd.length+2}},
    {s:{r:7,c:0},e:{r:7,c:dd.length+2}},
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Pauta T'+tri);
  XLSX.writeFile(wb, 'pauta_trimestral_T'+tri+'_'+cls(c)+'_'+t+'_'+S.ano.replace('/','_')+'.xlsx');
  (window.toast||function(){})('Pauta Trimestral exportada!','success');
}

// ========== EXPORTAR EXCEL — PAUTA GERAL ==========
async function exportarExcelPG(){
  const c=gv('pg-cls'), t=gv('pg-trm');
  if(!c||!t){ (window.toast||function(){})('Seleccione Classe e Turma primeiro.','warning'); return; }
  await _sgeExigirDecisoesConselhoActualizadas(S.ano);
  let alunos = await dbByIdx('alunos','ano',S.ano);
  alunos = alunos.filter(a=>a.classe===c && a.turma===t);
  alunos = window.sgeOrdenarAlunosPorLista(alunos);
  if(!alunos.length){ (window.toast||function(){})('Nenhum aluno encontrado.','warning'); return; }
  const notas = await getAllNotasAno(); // OPT-5
  const dd = discs(alunos[0]);
  const dt=(S.directores||[]).find(x=>x.classe===c && x.turma===t);
  const dtN=dt?dt.nome:'';
  // Mapa pré-construído para lookups O(1) em turmas grandes
  const notasMap = _buildNotasMap(notas);
  aoa.push(['Classe: '+cls(c)+'   Turma: '+t+'   Ano Lectivo: '+S.ano+'   Total Alunos: '+alunos.length+(dtN?'   Dir. Turma: '+dtN:'')]);
  aoa.push([]);
  // Cabeçalho — linha 1: disciplinas
  const hRow1=['#','Nome do Aluno'];
  dd.forEach(d=>{ hRow1.push(d,'','',''); });
  hRow1.push('Média','Situação');
  aoa.push(hRow1);
  // Cabeçalho — linha 2: MT1/MT2/MT3/MFD
  const hRow2=['',''];
  dd.forEach(()=>{ hRow2.push('MT1','MT2','MT3','MFD'); });
  hRow2.push('','');
  aoa.push(hRow2);
  // Merges para disciplinas no cabeçalho
  const merges=[
    {s:{r:0,c:0},e:{r:0,c:dd.length*4+3}},
    {s:{r:1,c:0},e:{r:1,c:dd.length*4+3}},
    {s:{r:2,c:0},e:{r:2,c:dd.length*4+3}},
    {s:{r:3,c:0},e:{r:3,c:dd.length*4+3}},
    {s:{r:5,c:0},e:{r:5,c:dd.length*4+3}},
    {s:{r:6,c:0},e:{r:6,c:dd.length*4+3}},
    {s:{r:8,c:0},e:{r:9,c:0}}, // # rowspan
    {s:{r:8,c:1},e:{r:9,c:1}}, // Nome rowspan
  ];
  dd.forEach((d,i)=>{
    const col=2+i*4;
    merges.push({s:{r:8,c:col},e:{r:8,c:col+3}});
  });
  merges.push({s:{r:8,c:dd.length*4+2},e:{r:9,c:dd.length*4+2}});
  merges.push({s:{r:8,c:dd.length*4+3},e:{r:9,c:dd.length*4+3}});

  // Linhas de alunos
  for(let i=0;i<alunos.length;i++){
    const a=alunos[i];
    let neg=0, sem=0;
    const cells=[];
    dd.forEach(d=>{
      const n=getN_map(notasMap,a.id,d,S.ano);
      const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
      const notaOficial=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,a.classe==='9'||a.classe==='EJA2');
      if(notaOficial===null) sem++; else if(Number(notaOficial)<10) neg++;
      cells.push(
        n.mt1!=null?parseFloat(n.mt1).toFixed(2):'',
        n.mt2!=null?parseFloat(n.mt2).toFixed(2):'',
        n.mt3!=null?parseFloat(n.mt3).toFixed(2):'',
        notaOficial!=null?parseFloat(notaOficial).toFixed(2):''
      );
    });
    let sit;
    if(sem>=5) sit='Desistido/a';
    else{ const term=a.classe==='9'||a.classe==='EJA2'; sit=neg>0?(term?'Não Apto/a':'Não Transita'):(term?'Apto/a':'Transita'); }
    const media=calcMediaGeral(a,notasMap,S.ano).toFixed(2);
    aoa.push([i+1, a.nome, ...cells, media, sit]);
  }
  // Assinaturas
  aoa.push([]);
  (S.signatarios||[]).forEach(s=>aoa.push([s.cargo+': '+s.nome]));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols']=[{wch:4},{wch:30},...dd.flatMap(()=>[{wch:7},{wch:7},{wch:7},{wch:8}]),{wch:8},{wch:12}];
  ws['!merges']=merges;
  XLSX.utils.book_append_sheet(wb, ws, 'Pauta Geral');
  XLSX.writeFile(wb, 'pauta_geral_'+cls(c)+'_'+t+'_'+S.ano.replace('/','_')+'.xlsx');
  (window.toast||function(){})('Pauta Geral exportada!','success');
}

// ========== EXPORTAR EXCEL — TERMO DE FREQUÊNCIA ==========
async function exportarExcelTermo(){
  if(!_terAidAtivo){ (window.toast||function(){})('Seleccione um aluno primeiro.','warning'); return; }
  const aid=_terAidAtivo;
  const alunos = await dbByIdx('alunos','ano',S.ano);
  const a=alunos.find(x=>x.id===aid);
  if(!a){ (window.toast||function(){})('Aluno não encontrado.','error'); return; }
  await _sgeExigirDecisoesConselhoActualizadas(S.ano);
  const notas = await getAllNotasAno(); // OPT-5
  const dd = discs(a);

  const wb = XLSX.utils.book_new();
  const aoa = [];
  // Cabeçalho da escola
  aoa.push([S.cab1||'']);
  aoa.push([S.cab2||'']);
  aoa.push([S.cab3||'']);
  aoa.push([S.cab4||'']);
  aoa.push([S.escola||'']);
  aoa.push([]);
  aoa.push(['TERMO DE FREQUÊNCIA']);
  aoa.push([]);
  // Dados do aluno
  aoa.push(['Nome:', a.nome, '', 'Nº Processo:', a.processo||'']);
  aoa.push(['Classe:', cls(a.classe), '', 'Turma:', a.turma]);
  aoa.push(['Sexo:', a.sexo==='M'?'Masculino':'Feminino', '', 'Data Nasc.:', a.dnasc||'']);
  aoa.push(['Ano Lectivo:', S.ano]);
  aoa.push([]);
  // Tabela de notas
  aoa.push(['Disciplina','MT1','MT2','MT3','MFD']);
  dd.forEach(d=>{
    const n=getN(notas,a.id,d,S.ano);
    const mfd=calcMFD(n.mt1,n.mt2,n.mt3);
    const notaOficial=_sgeNotaFinalOficial(a,d,n,S.ano,mfd,a.classe==='9'||a.classe==='EJA2');
    aoa.push([
      d,
      n.mt1!=null?parseFloat(n.mt1).toFixed(2):'',
      n.mt2!=null?parseFloat(n.mt2).toFixed(2):'',
      n.mt3!=null?parseFloat(n.mt3).toFixed(2):'',
      notaOficial!=null?parseFloat(notaOficial).toFixed(2):''
    ]);
  });
  aoa.push([]);
  // Média geral e situação
  const media=calcMediaGeral(a,notas,S.ano);
  const notas2=dd.map(d=>{ const n=getN(notas,a.id,d,S.ano); const mfd=calcMFD(n.mt1,n.mt2,n.mt3); return _sgeNotaFinalOficial(a,d,n,S.ano,mfd,a.classe==='9'||a.classe==='EJA2'); });
  const neg=notas2.filter(x=>x!==null&&x<10).length;
  const sem=notas2.filter(x=>x===null).length;
  let sit;
  if(sem>=5) sit='Desistido/a';
  else{ const term=a.classe==='9'||a.classe==='EJA2'; sit=neg>0?(term?'Não Apto/a':'Não Transita'):(term?'Apto/a':'Transita'); }
  aoa.push(['Média Geral:', media.toFixed(2), '', 'Situação:', sit]);
  aoa.push([]);
  // Assinaturas
  (S.signatarios||[]).forEach(s=>aoa.push([s.cargo+': '+s.nome]));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols']=[{wch:30},{wch:8},{wch:8},{wch:8},{wch:10}];
  ws['!merges']=[
    {s:{r:0,c:0},e:{r:0,c:4}},
    {s:{r:1,c:0},e:{r:1,c:4}},
    {s:{r:2,c:0},e:{r:2,c:4}},
    {s:{r:3,c:0},e:{r:3,c:4}},
    {s:{r:5,c:0},e:{r:5,c:4}},
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Termo de Frequência');
  XLSX.writeFile(wb, 'termo_'+a.nome.replace(/\s+/g,'_')+'_'+S.ano.replace('/','_')+'.xlsx');
  (window.toast||function(){})('Termo de Frequência exportado!','success');
}

// ========== BACKUP ==========
async function ensureBackupZipLibrary(){
 if(window.JSZip)return window.JSZip;
 if(window.SGELazy&&typeof window.SGELazy.loadFeature==='function'){
  await window.SGELazy.loadFeature('backup-zip',['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js']);
 }
 if(!window.JSZip)throw new Error('A biblioteca ZIP não está disponível. Verifique a ligação e tente novamente.');
 return window.JSZip;
}
async function backup(auto){
  // O backup manual usa o ZIP integral; o backup automático do encerramento
  // anual mantém o fluxo legado e não altera o processo de encerramento.
  if(!auto) {
    if(!window.SGEIntegralBackup||typeof window.SGEIntegralBackup.exportBackup!=='function') {
      toast('O módulo de backup integral não está carregado. Backup cancelado para evitar criar um ZIP incompleto.','error',10000);
      return false;
    }
    try { return await window.SGEIntegralBackup.exportBackup(false); }
    catch(error) { (window.toast||function(){})('Não foi possível criar um backup integral: '+(error&&error.message||error),'error',10000); return false; }
  }
  const JSZipLib=await ensureBackupZipLibrary();
  const alunos = await dbAll('alunos'), notas = await dbAll('notas'), users = await dbAll('users');
  const data = { v:4, ts:new Date().toISOString(), ano:S.ano, settings:S, alunos, notas, users };
  const payload=JSON.stringify(data,null,2);
  const digestBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
  const sha256=Array.from(new Uint8Array(digestBytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  const zip=new JSZipLib();
  zip.file('backup.json',payload);
  zip.file('manifest.json',JSON.stringify({format:'SGE_BACKUP_ZIP',schema_version:'1.0.0',created_at:data.ts,school_year:data.ano,payload:'backup.json',sha256,records:{alunos:alunos.length,notas:notas.length,users:users.length}},null,2));
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:6}});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const suffix = auto?'_auto_anoletivo':'';
  a.download = 'sge_backup'+suffix+'_'+new Date().toISOString().slice(0,10)+'.zip';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  S.bkpDate = new Date().toISOString(); await saveCfg();
  if(!auto) { logAction('backup','sistema','Backup ZIP local realizado'); (window.toast||function(){})('Backup ZIP realizado!','success'); }
  return true;
}

async function restaurar(file){
  if(!file) return;
  if(window.SGEIntegralBackup&&typeof window.SGEIntegralBackup.importBackup==='function'){
    try{return await window.SGEIntegralBackup.importBackup(file);}
    catch(err){(window.toast||function(){})('Erro: '+(err&&err.message||err),'error',8000);return;}
  }
  if(!file) return;
  try{
    const JSZipLib=await ensureBackupZipLibrary();
    if(!/\.zip$/i.test(file.name||''))throw new Error('Seleccione um ficheiro ZIP de backup do SGE.');
    const zip=await JSZipLib.loadAsync(file,{checkCRC32:true});
    const manifestFile=zip.file('manifest.json'),payloadFile=zip.file('backup.json');
    if(!manifestFile||!payloadFile)throw new Error('O ZIP não contém o manifesto e os dados do backup.');
    const manifest=JSON.parse(await manifestFile.async('string'));
    if(manifest.format!=='SGE_BACKUP_ZIP'||manifest.schema_version!=='1.0.0'||manifest.payload!=='backup.json'||!/^[0-9a-f]{64}$/.test(String(manifest.sha256||'')))throw new Error('Formato ou manifesto do backup incompatível.');
    const payload=await payloadFile.async('string');
    const digestBytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
    const sha256=Array.from(new Uint8Array(digestBytes),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(sha256!==manifest.sha256)throw new Error('A integridade SHA-256 do backup não foi confirmada.');
    const data=JSON.parse(payload);
    if(!data||data.v!==4||!Array.isArray(data.alunos)||!Array.isArray(data.notas)||!Array.isArray(data.users))throw new Error('O conteúdo do backup não corresponde ao formato SGE esperado.');
    if(!confirm('⚠️ Restaurar irá adicionar os dados do backup ZIP ao sistema. Continua?'))return;
    for(const a of data.alunos) await dbPut('alunos', a);
    for(const n of data.notas) await dbPut('notas', n);
    for(const u of data.users) await dbPut('users', u);
    if(data.settings){ S={...S,...data.settings}; await saveCfg(); applySettings(); }
    scheduleAutoSync();
    (window.toast||function(){})('Backup ZIP restaurado com sucesso!','success',5000);
    loadDash();
  }catch(err){ (window.toast||function(){})('Erro: '+err.message,'error'); }
}

async function retomarRestauroPendente(){
  const api=window.SGEIntegralBackup;
  if(!api||typeof api.listRecoveryArchives!=='function'||typeof api.resumeRemoteRestore!=='function'){
    toast('A recuperação integral ainda não está disponível. Actualize a página e tente novamente.','error',10000);
    return false;
  }
  try{
    const archives=await api.listRecoveryArchives();
    const resumableStatuses=new Set(['staging','staging_preserved','ready_to_commit','cancelled_after_diagnosis','failed_or_needs_status_check','blocked']);
    const pending=(Array.isArray(archives)?archives:[])
      .filter(item=>item&&item.id&&item.restoreId&&resumableStatuses.has(String(item.remoteRestore||'').toLowerCase()))
      .sort((a,b)=>{
        const aDate=Date.parse(a.updatedAt||a.createdAt||'')||0;
        const bDate=Date.parse(b.updatedAt||b.createdAt||'')||0;
        return bDate-aDate;
      });
    if(!pending.length){
      toast('Não existe nenhum restauro remoto pendente neste navegador.','info',7000);
      return false;
    }
    let selected=pending[0];
    if(pending.length>1){
      const choices=pending.map((item,index)=>{
        const date=item.createdAt?new Date(item.createdAt).toLocaleString('pt-PT'):'data não disponível';
        return (index+1)+'. '+date+' · '+item.remoteRestore+' · '+item.restoreId;
      }).join('\n');
      const requested=window.prompt('Existem vários restauros pendentes. Para evitar aplicar um ZIP diferente do pretendido, introduza o ID exacto do processo que deseja retomar:\n\n'+choices);
      if(requested===null)return false;
      selected=pending.find(item=>String(item.restoreId)===String(requested).trim());
      if(!selected){
        toast('O ID indicado não corresponde a nenhum dos restauros pendentes. Nenhum dado foi alterado.','warning',9000);
        return false;
      }
    }
    const created=selected.createdAt?new Date(selected.createdAt).toLocaleString('pt-PT'):'data não disponível';
    if(!confirm('Retomar o restauro remoto pendente?\n\nArquivo: '+created+'\nEstado: '+selected.remoteRestore+'\nID: '+selected.restoreId+'\n\nO sistema voltará a validar os dados e pedirá confirmação antes de os aplicar.'))return false;
    const result=await api.resumeRemoteRestore(selected.id,selected.restoreId);
    if(result&&['committed','committed_with_asset_errors'].includes(result.status)){
      toast('Restauro remoto concluído. Os dados da base de destino foram actualizados.','success',8000);
    }else if(result&&result.status==='blocked'){
      const issues=Array.isArray(result.diagnostic&&result.diagnostic.issues)?result.diagnostic.issues:[];
      const details=issues.slice(0,6).map(item=>String(item.code||'incompatibilidade')+(item.table?' · '+item.table:'')).join('; ');
      toast('O diagnóstico bloqueou o restauro. Nenhum dado remoto foi aplicado.'+(details?' Causas: '+details+'.':' Consulte o diagnóstico completo.'),
        'warning',12000);
    }else{
      toast('Restauro não concluído. Estado: '+String(result&&result.status||'desconhecido')+'. A preparação permanece disponível para retoma.','warning',10000);
    }
    return result;
  }catch(error){
    toast('Não foi possível retomar o restauro remoto: '+(error&&error.message||error),'error',10000);
    return false;
  }
}


async function cancelarPreparacaoRemota(){
  const api=window.SGEIntegralBackup;
  if(!api||typeof api.abortRemoteRestore!=='function'){
    toast('O cancelamento remoto ainda não está disponível. Actualize a página e confirme se a migração de segurança foi aplicada.','error',10000);
    return false;
  }
  const requested=window.prompt('Introduza o ID exacto da preparação remota que pretende cancelar:');
  if(requested===null)return false;
  const restoreId=String(requested).trim();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restoreId)){
    toast('ID de restauro inválido. Nenhum processo foi alterado.','warning',8000);
    return false;
  }
  if(!window.confirm('Cancelar exclusivamente a preparação remota '+restoreId+'?\\n\\nO servidor recusará o cancelamento se algum bloco já tiver sido aplicado.')){
    return false;
  }
  try{
    const result=await api.abortRemoteRestore(restoreId);
    toast('Preparação remota cancelada. Os blocos temporários foram eliminados; os dados operacionais não foram alterados.','success',9000);
    return result;
  }catch(error){
    toast('Não foi possível cancelar a preparação remota: '+(error&&error.message||error),'error',10000);
    return false;
  }
}

// ========== CABEÇALHO E ASSINATURAS ==========
// gerarCab(compact, docIdOverride, infoObj)
// infoObj = { classe, turma, periodo, sala, dirTurma } — gera linha de info justificada
function gerarCab(compact, docIdOverride, infoObj){
  const _docId = docIdOverride || 'pautageral';
  const _tf = (typeof getDocTypo === 'function')
    ? getDocTypo(_docId)
    : { fontFamily:'Arial,sans-serif', fontSize:'10px', fontSizeTable:'9px', fontSizeTitle:'13px' };
  const _ff  = _tf.fontFamily    || 'Arial,sans-serif';
  // BUG2-FIX: TODAS as linhas do cabeçalho usam a mesma fonte da tipografia
  // cab1–cab4 usam fontSize (texto corrido), cab5 usa fontSizeTitle (títulos/cabeçalhos)
  const _fst = _tf.fontSizeTitle || (compact ? '11px' : '13px'); // cab5 — nome da escola
  const _fs  = _tf.fontSize      || (compact ? '8px'  : '9px');  // cab1–cab4 — linhas institucionais

  const hSig = compact ? '36px' : '50px';
  const sig = S.insignia
    ? '<div style="text-align:center;margin-bottom:'+(compact?'3px':'5px')+'"><img src="'+S.insignia+'" style="height:'+hSig+';display:inline-block"></div>'
    : '<div style="text-align:center;font-size:'+(compact?'28px':'36px')+';margin-bottom:4px">🏫</div>';

  let html = '<div style="text-align:center;font-family:'+_ff+';border-bottom:2px solid #333;padding-bottom:'+(compact?'6px':'10px')+';margin-bottom:'+(compact?'6px':'10px')+';background:white;color:#111">'
    + sig
    // BUG2-FIX: cab1–cab4 agora usam _fs (fontSize da tipografia), não hardcoded
    + '<div style="font-size:'+_fs+';line-height:1.6;font-weight:bold;color:#111">'+(S.cab1||'')+'</div>'
    + '<div style="font-size:'+_fs+';line-height:1.6;font-weight:600;color:#333">'+(S.cab2||'')+'</div>'
    + '<div style="font-size:'+_fs+';line-height:1.6;font-weight:600;color:#333">'+(S.cab3||'')+'</div>'
    + '<div style="font-size:'+_fs+';line-height:1.6;font-weight:600;color:#333">'+(S.cab4||'')+'</div>'
    + '<div style="font-size:'+_fst+';font-weight:bold;margin-top:3px;letter-spacing:.5px;color:#111;border-bottom:1px solid #ccc;padding-bottom:3px">'+(S.escola||'')+'</div>'
    + '</div>';

  // ── Cabeçalho especial para Pauta Geral ──────────────────────────────────
  if (infoObj && infoObj._pautaGeral) {
    const isExamePG = infoObj._isExame;
    const tipoPauta = isExamePG
      ? 'PAUTA DAS CLASSES DE EXAME DO ENSINO SECUNDÁRIO GERAL'
      : 'PAUTA DAS CLASSES DE TRANSIÇÃO DO ENSINO SECUNDÁRIO GERAL';
    const numPauta = (S.pautaNumero || '_____');
    const anoLect = (S.ano || '____/____').toUpperCase();
    const periodo  = (infoObj.periodo || '').toUpperCase();
    const classeStr = cls(infoObj.classe).toUpperCase();
    const turmaStr  = ('TURMA ' + infoObj.turma).toUpperCase();
    const salaStr   = infoObj.sala ? ('SALA ' + infoObj.sala).toUpperCase() : '';
    const _fsInfo = _tf.fontSize || '10px';

    html += '<div style="background:white;color:#111;padding:0 0 6px 0;font-family:'+_ff+'">'
      // Linha 1: tipo de pauta + número
      + '<div style="text-align:center;font-weight:800;font-size:12px;letter-spacing:.6px;color:#111;margin-bottom:2px;text-transform:uppercase">'
        + tipoPauta + ' NÚMERO &nbsp; ' + numPauta + ' &nbsp;/ &nbsp;' + anoLect
      + '</div>'
      // Linha 2: nome da escola (cab5)
      + '<div style="text-align:center;font-weight:700;font-size:11px;letter-spacing:.4px;color:#111;margin-bottom:4px;border-bottom:1px solid #ccc;padding-bottom:4px;">'
        + (S.escola||'')
      + '</div>'
      // Linha 3: info da turma justificada
      + '<div style="display:flex;justify-content:space-between;align-items:center;font-size:'+_fsInfo+';font-weight:600;color:#111;padding:3px 0;flex-wrap:nowrap;gap:4px;text-transform:uppercase">'
        + '<span>ANO LECTIVO: <strong>'+anoLect+'</strong></span>'
        + (periodo?'<span>PERÍODO: <strong>'+periodo+'</strong></span>':'')
        + '<span><strong>'+classeStr+'</strong></span>'
        + '<span><strong>'+turmaStr+'</strong></span>'
        + (salaStr?'<span><strong>'+salaStr+'</strong></span>':'')
      + '</div>'
    + '</div>';
    return html;
  }

  // BUG1-FIX: linha de info da turma justificada horizontalmente, com tipografia do doc
  // Para 'termo': omitir linha de info (classe/turma/ano/período já constam no cabeçalho interno)
  if (infoObj && _docId !== 'termo') {
    const _fsInfo = _tf.fontSize || '10px';
    const itens = [];
    if (infoObj.classe)   itens.push('<span><strong>'+cls(infoObj.classe)+'</strong></span>');
    if (infoObj.turma)    itens.push('<span>Turma <strong>'+infoObj.turma+'</strong></span>');
    if (S.ano)            itens.push('<span>Ano Lectivo: <strong>'+S.ano+'</strong></span>');
    if (infoObj.periodo)  itens.push('<span>'+infoObj.periodo+'</span>');
    if (infoObj.sala)     itens.push('<span>Sala <strong>'+infoObj.sala+'</strong></span>');
    if (infoObj.dirTurma) itens.push('<span>Dir. Turma: <strong>'+infoObj.dirTurma+'</strong></span>');
    if (itens.length) {
      html += '<div style="display:flex;justify-content:space-between;align-items:center;'
        + 'font-family:'+_ff+';font-size:'+_fsInfo+';color:#333;background:#f8fafc;'
        + 'padding:5px 10px;border-bottom:1px solid #ddd;margin-bottom:6px;flex-wrap:nowrap;gap:4px">'
        + itens.join('')
        + '</div>';
    }
  }

  return html;
}
window.gerarCab = gerarCab;

// ── Pauta Trimestral: VISTO em posição relativa, cabeçalho sempre centrado ──
function _gerarCabPautaTrimComVisto(htmlCab) {
  const nomeDir = S.dir || '_________________________________';
  // O VISTO fica em posição absoluta no canto esq, o cabeçalho mantém-se centrado
  const vistoHtml =
    '<div style="position:absolute;left:0;top:0;display:flex;flex-direction:column;align-items:center;width:160px;font-family:Arial,sans-serif;color:#111">'
    + '<div style="font-size:8px;font-weight:700;letter-spacing:2px;margin-bottom:5px;text-align:center">VISTO</div>'
    + '<div style="font-size:7.5px;margin-bottom:22px;text-align:center">O/A Director/a do Colégio</div>'
    + '<div style="width:155px;border-top:1px solid #333;padding-top:2px;text-align:center;font-size:7px;font-weight:600">' + nomeDir + '</div>'
    + '</div>';
  return '<div style="position:relative;background:white">'
    + vistoHtml
    + htmlCab
    + '</div>';
}

function gerarSigs(docId){
  const cfg = (S.docSigs||{})[docId] || {dir:true};
  const sigs=[];
  const nm={dir:S.dir, sped:S.sped, sadm:S.sadm, csec:S.csec};
  const cargo={ dir:'O/A Director/a', sped:'O/A Subdir. Pedagógico/a', sadm:'O/A Subdir. Administrativo/a', csec:'O/A Chefe Secretaria' };
  Object.keys(cfg).forEach(k=>{ if(cfg[k] && nm[k]) sigs.push({ cargo:cargo[k], nome:nm[k], key:k }); });
  if(!sigs.length) return '';

  // ── Pauta Geral: layout especial fixo ──
  if (docId === 'pautageral') {
    return _gerarSigsPautaGeral(sigs);
  }

  // ── Pauta Trimestral: data por cima da assinatura ──
  if (docId === 'pautatrim') {
    return _gerarSigsPautaTrim(sigs);
  }

  // ── Data para todas as outras pautas ──
  const local = S.pautaLocal || '';
  const dia   = S.pautaDia   || '';
  const mes   = S.pautaMes   || '';
  const ano   = S.pautaAno   || '';
  let linhaData = '';
  if (local || dia || mes || ano) {
    linhaData = (local && dia && mes && ano)
      ? local + ', aos ' + dia + ' de ' + mes + ' de ' + ano
      : '___________________________, aos _____ de _______________________ de _________';
  }

  // Bloco: data por cima → cargo → linha → nome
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

  // Director (key=dir) recebe a data; os restantes não
  if(sigs.length===1){
    return '<div style="display:flex;justify-content:center;margin-top:8px">' + sigHtmlComData(sigs[0]) + '</div>';
  } else if(sigs.length===2){
    return '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;width:100%">'
      + sigHtmlComData(sigs[0])
      + sigHtml(sigs[1])
      + '</div>';
  } else {
    return '<div style="display:flex;justify-content:space-around;align-items:flex-end;margin-top:8px">'
      + sigHtmlComData(sigs[0])
      + sigs.slice(1).map(sigHtml).join('')
      + '</div>';
  }
}

// ── Pauta Geral: assinaturas com posições fixas + Júris + Data ──
function _gerarSigsPautaGeral(sigs) {
  const dirSig  = sigs.find(s => s.key === 'dir');
  const spedSig = sigs.find(s => s.key === 'sped');

  // Bloco Júris: título centrado + 3 linhas com espaço para assinar
  const blocoJuris =
    '<div style="display:flex;flex-direction:column;align-items:center;min-width:200px;max-width:220px">'
    + '<div style="font-size:10px;font-weight:700;color:#111;margin-bottom:10px;font-family:Arial;text-align:center;width:200px">O Júri</div>'
    + '<div style="width:200px;border-top:1px solid #333;margin-bottom:36px"></div>'
    + '<div style="width:200px;border-top:1px solid #333;margin-bottom:36px"></div>'
    + '<div style="width:200px;border-top:1px solid #333;margin-bottom:4px"></div>'
    + '</div>';

  // Data formatada
  const local = S.pautaLocal || '';
  const dia   = S.pautaDia   || '';
  const mes   = S.pautaMes   || '';
  const ano   = S.pautaAno   || '';
  let linhaData;
  if (local && dia && mes && ano) {
    linhaData = local + ', aos ' + dia + ' de ' + mes + ' de ' + ano;
  } else {
    linhaData = '___________________________, aos _____ de _______________________ de _________';
  }

  // Bloco assinatura com data por cima (data → cargo → linha → nome)
  const sigBlockComData = (s) =>
    '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;min-width:150px;color:#111">'
    + '<div style="font-size:9px;color:#333;margin-bottom:6px">' + linhaData + '</div>'
    + '<div style="margin-bottom:30px;font-size:8px;color:#444">' + s.cargo + '</div>'
    + '<div style="border-top:1px solid #333;padding-top:4px;font-weight:700">' + s.nome + '</div>'
    + '</div>';

  // Bloco assinatura simples sem data (outros signatários)
  const sigBlock = (s) =>
    '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;min-width:150px;color:#111">'
    + '<div style="margin-bottom:30px;font-size:8px;color:#444">' + s.cargo + '</div>'
    + '<div style="border-top:1px solid #333;padding-top:4px;font-weight:700">' + s.nome + '</div>'
    + '</div>';

  return '<div style="margin-top:8px;font-family:Arial,sans-serif;color:#111">'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:16px">'
    + blocoJuris
    + (dirSig  ? sigBlockComData(dirSig)  : '<div style="min-width:150px"></div>')
    + (spedSig ? sigBlock(spedSig) : '<div style="min-width:150px"></div>')
    + '</div>'
    + '</div>';
}

// ── Pauta Trimestral: data por cima da assinatura do Director/a ──
function _gerarSigsPautaTrim(sigs) {
  const local = S.pautaLocal || '';
  const dia   = S.pautaDia   || '';
  const mes   = S.pautaMes   || '';
  const ano   = S.pautaAno   || '';
  let linhaData;
  if (local && dia && mes && ano) {
    linhaData = local + ', aos ' + dia + ' de ' + mes + ' de ' + ano;
  } else {
    linhaData = '___________________________, aos _____ de _______________________ de _________';
  }

  // Bloco assinatura com data por cima — centrado
  const sigBlockComData = (s) =>
    '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;color:#111;display:inline-block">'
    + '<div style="font-size:9px;color:#333;margin-bottom:6px">' + linhaData + '</div>'
    + '<div style="margin-bottom:26px;font-size:8px;color:#444">' + s.cargo + '</div>'
    + '<div style="border-top:1px solid #333;padding-top:3px;font-weight:600">' + s.nome + '</div>'
    + '</div>';

  const sigSimples = (s) =>
    '<div style="text-align:center;font-family:Arial,sans-serif;font-size:9px;color:#111;display:inline-block">'
    + '<div style="margin-bottom:26px;font-size:8px;color:#444">' + s.cargo + '</div>'
    + '<div style="border-top:1px solid #333;padding-top:3px;font-weight:600">' + s.nome + '</div>'
    + '</div>';

  if (sigs.length === 1) {
    return '<div style="margin-top:14px;display:flex;justify-content:center">' + sigBlockComData(sigs[0]) + '</div>';
  }
  // Múltiplas assinaturas: data por cima do Director (primeiro), restantes sem data
  return '<div style="margin-top:14px;display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:16px">'
    + sigBlockComData(sigs[0])
    + sigs.slice(1).map(sigSimples).join('')
    + '</div>';
}

// ════════════════════════════════════════════════════════════════
// FUNÇÃO printArea COMPLETA (substituir a existente)
// ════════════════════════════════════════════════════════════════

function _sgeTeacherCanPrintArea(id) {
  if (!_sgeIsTeacherUser(currentUser)) return false;
  const allowed = tab => _sgeTeacherCanAccessDirectorTab(tab);
  const isDirector = (classe,turma) => _sgeTeacherIsDirectorOfClass(classe,turma);
  const el = document.getElementById(id);
  if (id === 'mp-print-area') return allowed('minipautas') && window._sgePrintMpAuthorized === true;
  if (id === 'pt-print-area') return allowed('pautastrim');
  if (id === 'al-tbody') return allowed('alunos');
  if (id === 'cart-print-area') return allowed('cartao');
  if (id === 'pg-print-area') return allowed('pautageral') && isDirector(gv('pg-cls'),gv('pg-trm'));
  if (id === 'bol-print-area') return allowed('boletim') && isDirector(gv('bol-cls'),gv('bol-trm'));
  if (id === 'ter-print-area') return allowed('termos') && isDirector(el?.dataset.sgeClasse,el?.dataset.sgeTurma);
  if (id === 'cert-print-area') return allowed('certificados') && isDirector(el?.dataset.sgeClasse,el?.dataset.sgeTurma);
  if (id === 'cn-print-area') {
    const c=gv('cn-cls'),t=gv('cn-trm');
    const classes=String(currentUser.conselhoClasse||'');
    const turmas=Array.isArray(currentUser.conselhoTurmas)?currentUser.conselhoTurmas:[];
    return allowed('conselho') && !!c && !!t && (!classes||classes===c) && (!turmas.length||turmas.includes(t));
  }
  return false;
}
function printArea(id){
    const isAdmin = !!currentUser && [currentUser.role,currentUser.profileRole].some(role=>String(role||'').toLowerCase()==='admin');
    if (currentUser && !isAdmin && !_sgeTeacherCanPrintArea(id)) {
        if (typeof toast === 'function') toast('A impressão desta secção não foi autorizada ou não pertence a uma turma da sua Direcção.','error');
        return;
    }
    if (window.SGEPrint78 && window.SGEPrint78.handles(id)) {
        window.SGEPrint78.print(id);
        return;
    }
    const el = $(id); 
    if(!el){ 
        if (typeof toast === 'function') toast('Nada para imprimir.', 'warning'); 
        return; 
    }
    
    // ══ ESTILOS ESPECÍFICOS PARA PAUTA TRIMESTRAL ══
    if (id === 'pt-print-area') {
        // Abrir janela de impressão com orientação paisagem
        const win = window.open('', '_blank', 'width=1100,height=800');
        if (!win) {
            if (typeof toast === 'function') toast('Permita pop-ups para imprimir.', 'warning');
            return;
        }
        
        const mg = S.margens || { top:'8mm', bot:'8mm', left:'10mm', right:'10mm' };
        
        win.document.write(`<!DOCTYPE html><html><head>
            <meta charset="UTF-8">
            <title></title>
            <style>
                @page { 
                    margin: ${mg.top} ${mg.right} ${mg.bot} ${mg.left}; 
                    size: A4 landscape;
                }
                * { 
                    box-sizing: border-box;
                    margin: 0;
                    padding: 0;
                }
                body { 
                    margin: 0; 
                    padding: 8mm; 
                    font-family: Arial, sans-serif; 
                    background: white;
                    color: #111;
                }
                .print-zone {
                    background: white;
                    padding: 5mm;
                }
                .no-print, .btn, button, [class*="no-print"] { 
                    display: none !important; 
                }
                table { 
                    border-collapse: collapse; 
                    width: 100%; 
                    font-size: 9pt;
                }
                th, td { 
                    border: 1px solid #999; 
                    padding: 4px 5px; 
                }
                th { 
                    background: #e8e8e8; 
                    font-weight: bold;
                }
                .tbl-wrap {
                    overflow-x: visible;
                }
                @media print {
                    body { margin: 0; padding: 0; }
                    .print-zone { padding: 0; }
                }
            </style>
        </head><body>${el.outerHTML}</body></html>`);
        
        win.document.close();
        win.focus();
        
        setTimeout(() => {
            win.print();
            win.onafterprint = function() {
                win.close();
            };
        }, 500);
        return;
    }
    
    // ══ PARA OS OUTROS DOCUMENTOS (usar o método normal com iframe) ══
    const mg = S.margens || { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
    
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:absolute;width:0;height:0;border:none;';
    document.body.appendChild(iframe);
    
    const iframeDoc = iframe.contentWindow.document;
    iframeDoc.open();
    
    // Clonar o conteúdo e remover elementos não imprimíveis
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.no-print, .btn, button').forEach(x => x.remove());
    
    iframeDoc.write(`<!DOCTYPE html><html><head>
        <meta charset="UTF-8">
        <title></title>
        <style>
            @page { margin: 0; size: A4; }
            body { margin: 0; padding: ${mg.top} ${mg.right} ${mg.bot} ${mg.left}; font-family: Arial, sans-serif; background: white; color: #111; }
            * { color: #111 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .no-print, .btn, button { display: none !important; }
            table { border-collapse: collapse; width: 100%; }
            th, td { border: 1px solid #ccc; padding: 4px 6px; }
        </style>
    </head><body>${clone.outerHTML}</body></html>`);
    iframeDoc.close();
    
    iframe.contentWindow.focus();
    setTimeout(() => {
        iframe.contentWindow.print();
        setTimeout(() => { 
            try { document.body.removeChild(iframe); } catch(e){} 
        }, 1500);
    }, 350);
}

function _executarImpressao(id, el) {
  const mg = S.margens||{top:'10mm',bot:'10mm',left:'10mm',right:'10mm'};
  const orient = document.querySelector('input[name="print-orient"]:checked')?.value || 'portrait';
  const paper  = document.getElementById('print-paper')?.value || 'A4';
  const fScale = parseInt(document.getElementById('print-font-scale')?.value || 100) / 100;

  const _docIdMap = {
    'al-tbody':'lista','mp-print-area':'minipauta','pt-print-area':'pautatrim',
    'pg-print-area':'pautageral','bol-print-area':'boletim','ter-print-area':'termo',
    'cert-print-area':'certificado','cart-print-area':'cartao',
  };
  const docId = _docIdMap[id] || 'lista';
  const tf = (typeof getDocTypo === 'function') ? getDocTypo(docId) : {
    fontFamily:'Arial,sans-serif',fontSize:'10px',fontSizeTable:'9px',fontSizeTitle:'12px'
  };

  // Scale font sizes
  const scalePx = px => { const v = parseFloat(px); return isNaN(v) ? px : (v*fScale).toFixed(1)+'px'; };
  const _ff  = tf.fontFamily;
  const _fs  = scalePx(tf.fontSize);
  const _fst = scalePx(tf.fontSizeTitle);
  const _fstbl = scalePx(tf.fontSizeTable);

  let bodyHtml = '';
  if (id === 'al-tbody') {
    const _S = S;
    const rows = Array.from(el.querySelectorAll('tr'));
    let tableRows = '', nRow = 0;
    rows.forEach(tr => {
      const cells = tr.querySelectorAll('td');
      if (!cells.length) return;
      nRow++;
      const tdData = [];
      for (let c = 0; c < Math.min(cells.length, 9); c++) {
        let txt = cells[c].innerText || cells[c].textContent || '';
        if (c === 3) txt = txt.replace(/[👨👩]/g,'').trim();
        if (c === 8) txt = cells[c].querySelector('.badge') ? cells[c].querySelector('.badge').textContent : txt;
        tdData.push('<td style="padding:3px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">'+txt+'</td>');
      }
      tableRows += '<tr style="background:'+(nRow%2===0?'#f9f9f9':'#fff')+'">'+tdData.join('')+'</tr>';
    });
    const cab = gerarCab(false,'lista', (function(){
      const _clsV = (typeof gv==='function'?gv('al-cls'):'') || '';
      const _trmV = (typeof gv==='function'?gv('al-trm'):'') || '';
      const _dt = (_clsV && _trmV && S.directores) ? S.directores.find(function(d){return d.classe===_clsV&&d.turma===_trmV;}) : null;
      if (!_clsV && !_trmV) return null;
      return { classe:_clsV||'', turma:_trmV||'', periodo:_dt&&_dt.periodo?_dt.periodo:'', sala:_dt&&_dt.sala?_dt.sala:'', dirTurma:_dt?_dt.nome:'' };
    })());
    bodyHtml = cab + '<table style="width:100%;border-collapse:collapse"><thead><tr style="background:#e8e8e8"><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">#</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Processo</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Nome</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Sexo</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Idade</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Classe</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Turma</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Período</th><th style="padding:4px 5px;border:1px solid #ccc;font-size:'+_fstbl+'">Situação</th></tr></thead><tbody>'+tableRows+'</tbody></table>';
  } else {
    // Clone and scale fonts
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.no-print,.btn,button').forEach(x=>x.remove());
    if (fScale !== 1) {
      clone.querySelectorAll('*').forEach(e => {
        if (e.style && e.style.fontSize && e.style.fontSize.includes('px')) {
          const v = parseFloat(e.style.fontSize);
          if (!isNaN(v)) e.style.fontSize = (v*fScale).toFixed(1)+'px';
        }
      });
    }
    bodyHtml = clone.innerHTML || el.innerHTML;
  }

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:absolute;width:0;height:0;border:none;';
  document.body.appendChild(iframe);
  const iframeDoc = iframe.contentWindow.document;
  iframeDoc.open();
  iframeDoc.write(`<!DOCTYPE html><html><head>
    <meta charset="UTF-8"><title>SGE Escolar</title>
    <style>
    @page { margin:${mg.top} ${mg.right} ${mg.bot} ${mg.left}; size:${paper} ${orient}; }
    body { margin:0;padding:6px;font-family:${_ff};color:#111;font-size:${_fs};background:#fff; }
    table { width:100%;border-collapse:collapse;font-size:${_fstbl}; }
    th,td { border:1px solid #ccc;padding:3px 5px; }
    th { background:#e8e8e8;font-size:${_fstbl}; }
    h1,h2,h3,h4 { font-size:${_fst}; }
    *{ color:#111!important;-webkit-print-color-adjust:exact;print-color-adjust:exact; }
    .no-print,.btn,button{ display:none!important; }
    </style>
  </head><body>${bodyHtml}</body></html>`);
  iframeDoc.close();
  iframe.contentWindow.focus();
  setTimeout(() => {
    iframe.contentWindow.print();
    setTimeout(() => { try { document.body.removeChild(iframe); } catch(e){} }, 1500);
  }, 350);
}

function printCart(){
  const el = $('cart-print-area'); if(!el){ (window.toast||function(){})('Nada para imprimir.','warning'); return; }
  if (currentUser && currentUser.role !== 'admin') {
    (window.toast||function(){})('Apenas administradores podem imprimir.', 'error');
    return;
  }
  const mg = S.margens || {top:'5mm',bot:'5mm',left:'5mm',right:'5mm'};
  const w = window.open('','_blank');
  w.document.write(`<!DOCTYPE html><html><head>
    <meta charset="UTF-8">
    <style>
      @page { 
        size: A4; 
        margin: ${mg.top} ${mg.right} ${mg.bot} ${mg.left};
        @top-center { content: ""; }
        @bottom-center { content: ""; }
      }
      * { 
        box-sizing: border-box; 
        margin: 0; 
        padding: 0; 
        color: #111 !important; 
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      body { 
        font-family: Arial, Helvetica, sans-serif; 
        background: white; 
        margin: 0;
        padding: 0;
      }
      .cartao-grid-page {
        width: 210mm;
        min-height: 297mm;
        padding: 5mm;
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 4mm;
        page-break-after: always;
        margin: 0 auto;
        grid-auto-rows: minmax(85mm, auto);
      }
      .cartao-grid-page:last-child { 
        page-break-after: avoid; 
      }
      .cartao-item {
        border: 1.5px solid #333;
        border-radius: 2mm;
        padding: 3mm;
        background: white;
        font-family: Arial, Helvetica, sans-serif;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        height: fit-content;
        break-inside: avoid;
      }
      .cartao-item.empty-slot { 
        border: 1.5px dashed #ccc; 
        background: #f9f9f9; 
      }
      .cartao-top { 
        text-align: center; 
        border-bottom: 1px solid #bbb; 
        padding-bottom: 2mm; 
        margin-bottom: 2mm;
        flex-shrink: 0;
      }
      .sig-img { 
        height: 10mm; 
        display: block; 
        margin: 0 auto 1mm auto; 
      }
      .cab-line { 
        font-size: 6px; 
        line-height: 1.4; 
        font-weight: 600; 
        color: #111; 
      }
      .escola-line { 
        font-size: 7px; 
        font-weight: 800; 
        color: #111; 
        margin-top: 1mm;
      }
      .tipo-line { 
        font-size: 6.5px; 
        font-weight: 700; 
        color: #1e40af; 
        letter-spacing: 0.5px; 
        margin-top: 1mm;
      }
      .cartao-body { 
        display: flex; 
        flex-direction: row-reverse;
        gap: 3mm; 
        align-items: flex-start; 
        margin-bottom: 0;
        flex: 0;
      }
      .cartao-foto { 
        width: 22mm; 
        height: 28mm; 
        border: 1px solid #999; 
        border-radius: 1mm; 
        object-fit: cover; 
        flex-shrink: 0; 
      }
      .cartao-foto-ph { 
        width: 22mm; 
        height: 28mm; 
        border: 1px dashed #ccc; 
        border-radius: 1mm; 
        display: flex; 
        align-items: center; 
        justify-content: center; 
        font-size: 14px; 
        flex-shrink: 0; 
        background: #f5f5f5;
        color: #999;
      }
      .cartao-info { 
        flex: 1; 
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
        font-size: 8px; 
        line-height: 1.5; 
        overflow: hidden;
        padding-right: 1mm;
        height: 28mm;
      }
      .cartao-info .nome { 
        font-weight: 800; 
        font-size: 10px; 
        color: #111; 
        line-height: 1.3; 
        margin-bottom: 2mm;
        word-break: break-word;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .cartao-info .classe-info { 
        font-size: 8.5px; 
        color: #333; 
        font-weight: 600; 
        margin-bottom: 1.5mm;
        word-break: break-word;
      }
      .cartao-info .detalhe { 
        color: #333; 
        font-size: 8px;
        line-height: 1.4; 
        word-break: break-word;
        margin-bottom: 1mm;
      }
      .cartao-footer { 
        border-top: 1px dashed #aaa; 
        margin-top: 2mm; 
        padding-top: 1.5mm; 
        text-align: center; 
        flex-shrink: 0;
      }
      .assin-label { 
        font-size: 6px; 
        color: #666; 
        margin-bottom: 2mm; 
      }
      .assin-linha { 
        border-top: 0.5px solid #333; 
        margin: 0 8mm; 
      }
      @media print {
        body { margin: 0; }
        .cartao-grid-page { 
          box-shadow: none; 
          margin: 0; 
          padding: 5mm;
        }
       /* Adicione no final do bloco de estilos (por volta da linha 1800) */
#def-sub-sistema {
  display: none !important;
}

#def-sub-sistema[style*="display: block"] {
  display: block !important;
}
      }
    </style>
  </head><body>`);
  w.document.write(el.outerHTML);
  w.document.write('</body></html>');
  w.document.close();
  
  setTimeout(() => {
    w.print();
    w.onafterprint = () => w.close();
  }, 300);
}

// ========== BIND EVENTS ==========
function _sgeInitGlobalSearch() {
  const input=document.getElementById('sge-global-search'),box=document.getElementById('sge-global-results');
  if(!input||!box||input.dataset.bound==='1')return;
  input.dataset.bound='1';
  let timer=null,studentCache=null,studentCacheAt=0;
  const hide=()=>{box.style.display='none';box.innerHTML='';};
  const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const render=(items)=>{
    if(!items.length){box.innerHTML='<div style="padding:12px;color:var(--tx3);font-size:12px">Nenhum resultado encontrado.</div>';box.style.display='block';return;}
    box.innerHTML=items.slice(0,30).map((x,i)=>'<button type="button" class="sge-search-result" data-i="'+i+'" style="display:block;width:100%;text-align:left;padding:9px 12px;border:0;border-bottom:1px solid var(--br);background:transparent;color:var(--tx);cursor:pointer"><span style="font-size:10px;color:var(--ac2);font-weight:700">'+escHTML(x.type)+'</span><div style="font-size:13px;font-weight:600">'+escHTML(x.title)+'</div><div style="font-size:11px;color:var(--tx3)">'+escHTML(x.detail||'')+'</div></button>').join('');
    box.style.display='block';
    box.querySelectorAll('.sge-search-result').forEach(btn=>btn.addEventListener('click',()=>{
      const x=items[+btn.dataset.i];hide();input.value=x.title;
      if(x.kind==='teacher')_sgeOpenTeacherDetail(x.data);
      else if(x.kind==='student'){showTab('alunos');const f=document.getElementById('al-search');if(f){f.value=x.title;loadAlunos();}}
      else if(x.kind==='class'){showTab('alunos');toast('Classe encontrada: '+x.title,'info');}
      else if(x.kind==='discipline'){showTab('minipautas');toast('Disciplina encontrada: '+x.title,'info');}
    }));
  };
  const search=async()=>{
    const q=input.value.trim();if(q.length<2){hide();return;}
    const nq=norm(q),items=[];
    try{
      const [roster,students]=await Promise.all([
        _sgeGetTeacherRoster(false).catch(()=>null),
        (studentCache&&Date.now()-studentCacheAt<30000)?Promise.resolve(studentCache):getAllAlunosAno()
      ]);
      if(Array.isArray(students)){studentCache=students;studentCacheAt=Date.now();}
      (students||[]).forEach(a=>{
        const name=a.nome||a.nomeCompleto||a.aluno||'',detail=[a.processo?'N.º '+a.processo:'',a.classe||a.classeId||'',a.turma?'Turma '+a.turma:''].filter(Boolean).join(' · ');
        if(norm([name,a.processo,a.classe,a.turma].join(' ')).includes(nq))items.push({kind:'student',type:'ALUNO',title:name||'Aluno',detail,data:a});
      });
      (roster?.profs||[]).forEach(p=>{
        if(norm([p.nome,p.ag,p.ss,(p.ds||[]).join(' ')].join(' ')).includes(nq))items.push({kind:'teacher',type:'PROFESSOR',title:p.nome,detail:(p.ds||[]).join(', ')+' · '+(p.turno||''),data:p});
      });
      const discList=[...new Set([...(DISC_BASE||[]),...Object.values(S.discsPorClasse||{}).flat()])];
      discList.forEach(d=>{if(norm(d).includes(nq))items.push({kind:'discipline',type:'DISCIPLINA',title:d,detail:'Disciplina configurada no sistema'});});
      Object.entries(CLASSES_MAP).forEach(([k,v])=>{if(norm(v+' '+k).includes(nq))items.push({kind:'class',type:'CLASSE',title:v,detail:'Código '+k});});
      render(items);
    }catch(e){box.innerHTML='<div style="padding:12px;color:#dc2626;font-size:12px">Erro na pesquisa: '+escHTML(e.message)+'</div>';box.style.display='block';}
  };
  input.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(search,220);});
  input.addEventListener('focus',()=>{if(input.value.trim().length>=2)search();});
  document.addEventListener('click',e=>{if(!box.contains(e.target)&&e.target!==input)hide();});
  input.addEventListener('keydown',e=>{if(e.key==='Escape')hide();});
}
function bindEvents(){
  // Instalação idempotente: pode ser chamada pelo arranque normal ou como fallback após Auth.
  if (window._sgeEventsBound) return;
  window._sgeEventsBound = true;
  _sgeInitGlobalSearch();
  // Autenticação e atalho Enter são geridos exclusivamente por js/sge-auth.js.
  // O registo público foi removido; não instalar handlers antigos de login.

  // Logout
  // Botão actualizar professores nas definições (VIP)
  const btnRefreshProfs = document.getElementById('btn-refresh-profs-discs');
  if (btnRefreshProfs) btnRefreshProfs.addEventListener('click', () => loadDefProfDiscs(true));
  const btnExportLancamentosProfs = document.getElementById('btn-exportar-lancamentos-profs');
  if (btnExportLancamentosProfs) btnExportLancamentosProfs.addEventListener('click', exportarEstadoLancamentosProfessores);
  const btnSalvarDiscsClasse = document.getElementById('btn-salvar-discs-classe');
  if (btnSalvarDiscsClasse) btnSalvarDiscsClasse.addEventListener('click', () => {
    // Use window version to pick up the VIP override if loaded
    const fn = window.saveDiscsPorClasse || saveDiscsPorClasse;
    fn();
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    if (typeof window._sgeLimparCachePautas === 'function') window._sgeLimparCachePautas();
    currentUser = null;
    isVip = false;
    localStorage.removeItem(window._sgeProjectStorageKey('sge_adm_session_id'));
    document.getElementById('login-email').value = '';
    document.getElementById('login-password').value = '';
    document.getElementById('login-error').textContent = '';
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('main-system').style.display = 'none';
  });
  
  document.querySelectorAll('.nav-btn').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.tab)));
  
  // Histórico
  const btnHistFiltrar = document.getElementById('btn-hist-filtrar');
  if (btnHistFiltrar) btnHistFiltrar.addEventListener('click', applyHistFilters);
  const btnLimparHist = document.getElementById('btn-limpar-hist');
  if (btnLimparHist) btnLimparHist.addEventListener('click', limparHistorico);
  const btnExportHist = document.getElementById('btn-export-hist');
  if (btnExportHist) btnExportHist.addEventListener('click', exportHistorico);
  document.querySelectorAll('.tdot').forEach(d=>d.addEventListener('click',()=>setTheme(d.dataset.theme)));
  
  const btnBackup = document.getElementById('btn-backup');
  if (btnBackup) btnBackup.addEventListener('click',()=>backup(false));
  
  const btnAnosAnt = document.getElementById('btn-anos-ant');
  if (btnAnosAnt) btnAnosAnt.addEventListener('click', showAnos);
  
  const btnGotoDef = document.getElementById('btn-goto-def');
  if (btnGotoDef) btnGotoDef.addEventListener('click',()=>showTab('definicoes'));
  
  const btnConcluirAno = document.getElementById('btn-concluir-ano');
  if (btnConcluirAno) btnConcluirAno.addEventListener('click', mostrarConcluirAno);

  const btnGerirProfessores = document.getElementById('btn-gerir-professores');
  if (btnGerirProfessores) btnGerirProfessores.addEventListener('click', () => {
    if (!currentUser || ![currentUser.role,currentUser.profileRole].some(role => String(role || '').toLowerCase() === 'admin')) { toast('Apenas o Administrador pode gerir professores.', 'error'); return; }
    window.open(encodeURIComponent('Sistema_Gestao_Professores (11).html').replace(/\(/g, '%28').replace(/\)/g, '%29') + '?_sge_refresh=1', '_blank', 'noopener');
  });
  
  const btnConcluirAnoDef = document.getElementById('btn-concluir-ano-def');
  if (btnConcluirAnoDef) btnConcluirAnoDef.addEventListener('click', mostrarConcluirAno);
  
  const btnExecNovoAno = document.getElementById('btn-exec-novo-ano');
  if (btnExecNovoAno) btnExecNovoAno.addEventListener('click', executarNovoAno);

  // BD sync buttons
  const btnSyncCloud = document.getElementById('btn-sync-cloud');
  if (btnSyncCloud) btnSyncCloud.addEventListener('click', async () => {
    await syncToSupabase(false);
    // O roster de professores é um recurso separado das tabelas alunos/notas.
    // Só o descarregar após o clique explícito em Sync, guardando-o para uso offline.
    if (currentUser && currentUser.role === 'admin' && navigator.onLine !== false && !window.__SGE_OFFLINE_MODE) {
      try { await _sgeGetTeacherRoster(true); }
      catch(error) { console.warn('[SGE] Roster de professores não actualizado na cache offline:', error); }
    }
  });
  
  const btnSyncUp = document.getElementById('btn-sync-up');
  if (btnSyncUp) btnSyncUp.addEventListener('click',()=>syncToSupabase(false));
  
  const btnSyncDown = document.getElementById('btn-sync-down');
  if (btnSyncDown) btnSyncDown.addEventListener('click', syncFromSupabase);

  // Mudar Base de Dados — botão principal e mini-botão
  const _abrirMudarBD = () => {
    if (!isVip) { (window.toast||function(){})('🔒 Apenas o administrador VIP pode mudar a base de dados.', 'error'); return; }
   if (typeof _escolherBaseDados === 'function') {
    _escolherBaseDados();
  } else {
    (window.toast||function(){})('Função de mudança de BD não disponível', 'error');
  }
};
  const btnTrocarBD = document.getElementById('btn-trocar-bd');
  if (btnTrocarBD) btnTrocarBD.addEventListener('click', _abrirMudarBD);
  const btnTrocarBDMini = document.getElementById('btn-trocar-bd-mini');
  if (btnTrocarBDMini) btnTrocarBDMini.addEventListener('click', _abrirMudarBD);

  // Mostrar label da BD activa na tab de definições
  _actualizarLabelBDActiva();

  // Matrícula
  const mPai = document.getElementById('m-pai');
  if (mPai) mPai.addEventListener('input', autoEnc);
  
  const mMae = document.getElementById('m-mae');
  if (mMae) mMae.addEventListener('input', autoEnc);
  
  const mEnc = document.getElementById('m-enc');
  if (mEnc) mEnc.addEventListener('input',()=>{ const e=$('m-enc'); if(e) e._manual=true; });
  
  const mFotoArea = document.getElementById('m-foto-area');
  if (mFotoArea) mFotoArea.addEventListener('click',()=>$('m-foto-input').click());
  
  const mFotoInput = document.getElementById('m-foto-input');
  if (mFotoInput) mFotoInput.addEventListener('change',()=>loadFoto('m-foto-input','m-foto-area','m-foto-data'));
  
  const btnMatricular = document.getElementById('btn-matricular');
  if (btnMatricular) btnMatricular.addEventListener('click', matricular);
  
  const btnLimparMat = document.getElementById('btn-limpar-mat');
  if (btnLimparMat) btnLimparMat.addEventListener('click', limparMat);
  
  // m-cls: sem turma obrigatória na matrícula (turma vem depois)

  document.querySelectorAll('[data-group="mat"]').forEach(b=>{
    b.addEventListener('click',()=>{
      document.querySelectorAll('[data-group="mat"]').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      const matNova = document.getElementById('mat-nova');
      const matConfirmar = document.getElementById('mat-confirmar');
      if (matNova) matNova.style.display = b.dataset.sub==='nova'?'block':'none';
      if (matConfirmar) matConfirmar.style.display = b.dataset.sub==='confirmar'?'block':'none';
      if(b.dataset.sub==='confirmar') loadConf();
    });
  });

  document.querySelectorAll('[data-conf]').forEach(b=>{
    b.addEventListener('click',()=>{
      document.querySelectorAll('[data-conf]').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      confirmarTipo = b.dataset.conf;
      window._confirmarTipo = confirmarTipo;
      // Esconder "Confirmar Todos" para desistidos
      const btnCT = document.getElementById('btn-conf-todos');
      if (btnCT) btnCT.style.display = confirmarTipo === 'desistidos' ? 'none' : '';
      loadConf();
    });
  });
  
  const btnConfTodos = document.getElementById('btn-conf-todos');
  if (btnConfTodos) btnConfTodos.addEventListener('click', confTodos);

  // Exportar lista da confirmação como DOCX
  const btnExpConfDocx = document.getElementById('btn-exp-conf-docx');
  if (btnExpConfDocx) btnExpConfDocx.addEventListener('click', exportarConfDocx);
  
  const cfCls = document.getElementById('cf-cls');
  if (cfCls) cfCls.addEventListener('change', loadConf);
  
  const cfTrm = document.getElementById('cf-trm');
  if (cfTrm) cfTrm.addEventListener('change', loadConf);

  // Lista alunos
  // Exportar Excel — Dados Alunos
  document.getElementById('btn-exp-dados-excel')?.addEventListener('click', async () => {
    if (_sgeIsTeacherUser(currentUser) && !_sgeTeacherCanAccessDirectorTab('dados')) { toast('A exportação dos Dados dos Alunos não foi autorizada.','error'); return; }
    if (typeof XLSX==='undefined') { toast('Biblioteca XLSX não disponível.','error'); return; }
    let lista = await dbByIdx('alunos','ano',S.ano);
    if (_sgeIsTeacherUser(currentUser)) lista = _sgeFilterStudentsForDirector(lista);
    const notas = await getAllNotasAno(); // OPT-5
    const rows = [];
    for (const a of lista) {
      const sit = typeof _calcSitDA==='function'
        ? _calcSitDA(a)
        : (await calcSit(a,notas,S.ano));
      rows.push({'Processo':a.processo,'Nome':a.nome,'Sexo':a.sexo,'Classe':cls(a.classe),'Turma':a.turma,'Período':a.periodo,'Situação':sit,'D.Nascimento':a.dnasc||''});
    }
    const ws=XLSX.utils.json_to_sheet(rows);
    const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Dados');
    XLSX.writeFile(wb,`dados_alunos_${S.ano||'sge'}.xlsx`);
    toast('Excel exportado!','success');
  });
  document.getElementById('btn-print-dados')?.addEventListener('click', () => {
    if (_sgeIsTeacherUser(currentUser) && !_sgeTeacherCanAccessDirectorTab('dados')) { toast('A impressão dos Dados dos Alunos não foi autorizada.','error'); return; }
    window.print();
  });
  // Guardar config cartão
  document.getElementById('btn-salvar-cartao-cfg')?.addEventListener('click', () => {
    S.cartaoCor    = document.getElementById('d-cartao-cor')?.value    || '#1e3a5f';
    S.cartaoCorTxt = document.getElementById('d-cartao-cor-txt')?.value || '#ffffff';
    S.cartaoBi     = document.getElementById('d-cartao-bi')?.checked    || false;
    S.cartaoQr     = document.getElementById('d-cartao-qr')?.checked !== false;
    saveCfg(); toast('Configuração do cartão guardada!', 'success');
  });

  document.getElementById('btn-print-est')?.addEventListener('click', () => {
    const d = window._estDataAtual;
    const escola = (window.S && window.S.escola) || '';
    const cab1 = window.S?.cab1||''; const cab2 = window.S?.cab2||''; const cab3 = window.S?.cab3||'';
    const ano    = (window.S && window.S.ano) || '';
    const clsV   = document.getElementById('est-cls')?.value || '';
    const trmV   = document.getElementById('est-trm')?.value || '';
    const triV   = document.getElementById('est-tri')?.value || '';
    if (_sgeIsTeacherUser(currentUser) && (!_sgeTeacherCanAccessDirectorTab('estatistica') || !_sgeTeacherIsDirectorOfClass(clsV,trmV))) { toast('Só pode imprimir a Estatística das turmas em que é Director de Turma e que lhe foram autorizadas.','error'); return; }
    const clsLabel = clsV ? ('Classe: ' + clsV) : 'Todas as Classes';
    const trmLabel = trmV ? ('Turma: ' + trmV) : 'Todas as Turmas';
    const triLabel = triV ? (triV + 'º Trimestre') : 'Geral (Ano Lectivo)';
    const sig = (window.S && window.S.insignia) ? '<img src="'+window.S.insignia+'" style="height:60px;display:block;margin:0 auto 6px">' : '';
    const tbody   = document.getElementById('est-tbody');
    const tdisc   = document.getElementById('est-dis-tbody');
    const rankEl  = document.getElementById('est-ranking-turmas');
    const riscoEl = document.getElementById('est-risco-lista');
    const resumoHTML = tbody  ? tbody.innerHTML  : '';
    const discHTML   = tdisc  ? tdisc.innerHTML  : '';
    const rankHTML   = rankEl ? rankEl.innerHTML : '';
    const riscoHTML  = riscoEl? riscoEl.innerHTML: '';

    // KPI values
    const kpiTotal  = document.getElementById('kpi-total')?.textContent  || '—';
    const kpiTaxa   = document.getElementById('kpi-taxa-ap')?.textContent || '—';
    const kpiMedia  = document.getElementById('kpi-media')?.textContent   || '—';
    const kpiCrit   = document.getElementById('kpi-disc-crit')?.textContent|| '—';
    const kpiCritSub= document.getElementById('kpi-disc-crit-sub')?.textContent||'';

    const win = window.open('','_blank');
    if (!win) { toast('Permite pop-ups para imprimir.','warning'); return; }
    win.document.write(`<!DOCTYPE html><html lang="pt"><head><meta charset="UTF-8">
<title>Relatório Estatístico — ${escola}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Arial,sans-serif;font-size:10pt;color:#111;padding:12mm 18mm;background:#fff}
  .cab{text-align:center;border-bottom:2.5px solid #1d4ed8;padding-bottom:10px;margin-bottom:14px}
  .cab-line{font-size:9pt;font-weight:600;color:#444;line-height:1.7}
  .cab .escola{font-size:13pt;font-weight:800;letter-spacing:.5px}
  .cab p{font-size:9pt;color:#555;margin-top:4px}
  h2{font-size:11pt;font-weight:800;margin:14px 0 6px;color:#1d4ed8;border-bottom:1px solid #e5e7eb;padding-bottom:3px}
  .kpi-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}
  .kpi{border:1.5px solid #e5e7eb;border-radius:8px;padding:8px 10px;text-align:center}
  .kpi-lbl{font-size:8pt;color:#555;font-weight:600;text-transform:uppercase;letter-spacing:.3px}
  .kpi-val{font-size:18pt;font-weight:800;color:#1d4ed8;margin:2px 0}
  .kpi-sub{font-size:8pt;color:#888}
  table{width:100%;border-collapse:collapse;margin-bottom:10px;font-size:9pt}
  th{background:#1d4ed8;color:#fff;padding:5px 6px;text-align:center;border:1px solid #1d4ed8;white-space:nowrap}
  th.left{text-align:left}
  td{border:1px solid #ddd;padding:4px 6px}
  td:first-child{font-weight:600}
  tr:nth-child(even){background:#f8fafc}
  .tc{text-align:center}
  .fw7{font-weight:700}
  .neg-txt{color:#dc2626;font-weight:700}
  .ok-c{color:#16a34a;font-weight:700}
  .er-c{color:#dc2626;font-weight:700}
  .ac-c{color:#2563eb;font-weight:700}
  .badge{padding:2px 7px;border-radius:10px;font-size:8pt;font-weight:600}
  .b-ok{background:#dcfce7;color:#16a34a;border:1px solid #bbf7d0}
  .b-er{background:#fee2e2;color:#dc2626;border:1px solid #fecaca}
  .sit-ap{background:#dcfce7;color:#166534;padding:2px 6px;border-radius:6px;font-size:8pt;font-weight:700}
  .sit-rep{background:#fee2e2;color:#991b1b;padding:2px 6px;border-radius:6px;font-size:8pt;font-weight:700}
  .sit-des{background:#fef9c3;color:#713f12;padding:2px 6px;border-radius:6px;font-size:8pt;font-weight:700}
  .page-break{page-break-before:always}
  .rodape{margin-top:20px;text-align:center;font-size:8pt;color:#aaa;border-top:1px solid #e5e7eb;padding-top:6px}
  @media print{body{padding:8mm 12mm} @page{margin:8mm 10mm} .page-break{page-break-before:always}}
</style></head><body>
<div class="cab">
  ${sig}
  ${cab1?`<div class="cab-line">${cab1}</div>`:''}
  ${cab2?`<div class="cab-line">${cab2}</div>`:''}
  ${cab3?`<div class="cab-line">${cab3}</div>`:''}
  <div class="escola">${escola}</div>
  <p>Ano Lectivo <strong>${ano}</strong> &nbsp;·&nbsp; ${clsLabel} &nbsp;·&nbsp; ${trmLabel} &nbsp;·&nbsp; ${triLabel}</p>
  <p style="margin-top:3px;font-size:8pt;color:#888">Relatório gerado em ${new Date().toLocaleString('pt-AO')} · SGE Escolar</p>
</div>

<h2>📊 Indicadores Gerais</h2>
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-lbl">Matriculados</div><div class="kpi-val">${kpiTotal}</div><div class="kpi-sub">total de alunos</div></div>
  <div class="kpi"><div class="kpi-lbl">Taxa de Aprovação</div><div class="kpi-val" style="color:#16a34a">${kpiTaxa}</div><div class="kpi-sub">dos avaliados</div></div>
  <div class="kpi"><div class="kpi-lbl">Média Geral</div><div class="kpi-val" style="color:#d97706">${kpiMedia}</div><div class="kpi-sub">valores</div></div>
  <div class="kpi"><div class="kpi-lbl">Disc. Crítica</div><div class="kpi-val" style="font-size:12pt;color:#dc2626">${kpiCrit}</div><div class="kpi-sub">${kpiCritSub}</div></div>
</div>

<h2>📋 Resumo por Género</h2>
<table>
  <thead><tr><th class="left">Indicador</th><th>Masculino</th><th>Feminino</th><th>Total</th><th>%</th></tr></thead>
  <tbody>${resumoHTML}</tbody>
</table>

<h2 class="page-break">📚 Desempenho por Disciplina</h2>
<table>
  <thead><tr>
    <th class="left">Disciplina</th>
    <th>Média T1</th><th>Média T2</th><th>Média T3</th><th>Média Final</th>
    <th class="left">Melhor Aluno</th><th>Nota</th>
    <th class="left">Pior Aluno</th><th>Nota</th>
    <th>% Positivos</th><th>Negativas</th>
  </tr></thead>
  <tbody>${discHTML}</tbody>
</table>

<h2>🏫 Ranking de Turmas</h2>
${rankHTML}

<h2>🚨 Alunos em Risco (2+ Negativas)</h2>
${riscoHTML}

<div class="rodape">SGE Escolar · Relatório Estatístico · ${new Date().toLocaleDateString('pt-AO')}</div>
<script>window.onload=function(){setTimeout(function(){window.print()},500)}<\/script>
</body></html>`);
    win.document.close();
  });

    const alSearch = document.getElementById('al-search');
  if (alSearch) alSearch.addEventListener('input', loadAlunos);
  
  const alCls = document.getElementById('al-cls');
  if (alCls) alCls.addEventListener('change',()=>{ popTurmas('al-trm',true); loadAlunos(); });
  
  const alTrm = document.getElementById('al-trm');
  if (alTrm) alTrm.addEventListener('change', loadAlunos);
  
  const alPer = document.getElementById('al-per');
  if (alPer) alPer.addEventListener('change', loadAlunos);
  
  const alAnomalia = document.getElementById('al-anomalia');
  if (alAnomalia) alAnomalia.addEventListener('change', loadAlunos);

  const btnImpExcel = document.getElementById('btn-imp-excel');
  if (btnImpExcel) btnImpExcel.addEventListener('click', abrirImpExcel);

  // ── Botão de migração do SGE Excel (.xlsm) ──
  const btnMigrarXlsm = document.getElementById('btn-migrar-xlsm');
  if (btnMigrarXlsm) btnMigrarXlsm.addEventListener('click', abrirMigrarXlsm);

  const migFileInput = document.getElementById('mig-file-input');
  if (migFileInput) migFileInput.addEventListener('change', e => {
    if (e.target.files[0]) processarMigracaoXlsm(e.target.files[0]);
    e.target.value = '';
  });

  const btnMigSelFile = document.getElementById('btn-mig-sel-file');
  if (btnMigSelFile) btnMigSelFile.addEventListener('click', () => {
    const c = document.getElementById('mig-cls')?.value;
    const t = document.getElementById('mig-trm')?.value;
    if (!c || !t) { (window.toast||function(){})('Seleccione Classe e Turma antes de continuar.', 'error'); return; }
    document.getElementById('mig-file-input')?.click();
  });

  const migCls = document.getElementById('mig-cls');
  if (migCls) migCls.addEventListener('change', () => popTurmas('mig-trm', false));
  
  const btnPasteLista = document.getElementById('btn-paste-lista');
  if (btnPasteLista) btnPasteLista.addEventListener('click', abrirPasteLista);
  
  const btnImpGo = document.getElementById('btn-imp-go');
  if (btnImpGo) btnImpGo.addEventListener('click',()=>{ $('excel-input').click(); });
  
  const excelInput = document.getElementById('excel-input');
  if (excelInput) excelInput.addEventListener('change',e=>{ if(e.target.files[0]) processarExcel(e.target.files[0]); e.target.value=''; });
  const btnImpConfirm = document.getElementById('btn-imp-confirm');
  if (btnImpConfirm) btnImpConfirm.addEventListener('click', confirmarImportacaoExcel);
  const btnImpCancelPreview = document.getElementById('btn-imp-cancel-preview');
  if (btnImpCancelPreview) btnImpCancelPreview.addEventListener('click', cancelarPreviewExcel);
  
  const btnExpExcel = document.getElementById('btn-exp-excel');
  if (btnExpExcel) btnExpExcel.addEventListener('click', exportarExcel);
  
  const btnRelatorioAnomalias = document.getElementById('btn-relatorio-anomalias');
  if (btnRelatorioAnomalias) btnRelatorioAnomalias.addEventListener('click', exportarRelatorioAnomaliasAlunos);

  const btnPrintLista = document.getElementById('btn-print-lista');
  if (btnPrintLista) btnPrintLista.addEventListener('click',()=>printArea('al-tbody'));
  
  const btnPlImport = document.getElementById('btn-pl-import');
  if (btnPlImport) btnPlImport.addEventListener('click', importarPasteLista);
  
  const plCls = document.getElementById('pl-cls');
  if (plCls) plCls.addEventListener('change',()=>popTurmas('pl-trm',false));
  
  // Limpar Lista button
  const btnLimparLista = document.getElementById('btn-limpar-lista');
  if (btnLimparLista) btnLimparLista.addEventListener('click', limparLista);
  const btnApagarTodasListas = document.getElementById('btn-apagar-todas-listas');
  if (btnApagarTodasListas) btnApagarTodasListas.addEventListener('click', apagarTodasListas);

  // Limpar dados de navegação
  const btnLimparNav = document.getElementById('btn-limpar-navegacao');
  if (btnLimparNav) btnLimparNav.addEventListener('click', limparDadosNavegacao);
  const btnResetSistema = document.getElementById('btn-resetar-sistema');
  if (btnResetSistema) {
    btnResetSistema.style.display = (window.currentUser && window.currentUser.role === 'admin' && window.currentUser.isVip === true && !window.__SGE_OFFLINE_MODE) ? '' : 'none';
    btnResetSistema.addEventListener('click', resetarSistemaEscolar);
  }
  window.addEventListener('sge-login-ok', event => {
    const user = (event.detail && event.detail.user) || window.currentUser;
    if (btnResetSistema) btnResetSistema.style.display = (user && user.role === 'admin' && user.isVip === true && !window.__SGE_OFFLINE_MODE) ? '' : 'none';
  });

  // Sub-abas de alunos + sem turma
  initAlSubtabs();

  // Filtros da sub-aba sem turma
  const stSearch = document.getElementById('st-search');
  if (stSearch) stSearch.addEventListener('input', loadSemTurma);
  const stCls = document.getElementById('st-cls');
  if (stCls) stCls.addEventListener('change', loadSemTurma);
  const stPer = document.getElementById('st-per');
  if (stPer) stPer.addEventListener('change', loadSemTurma);

  // Colar lista sem turma
  const btnPasteListaST = document.getElementById('btn-paste-lista-st');
  if (btnPasteListaST) btnPasteListaST.addEventListener('click', () => {
    popClasses('pst-cls', false);
    openMo('mo-paste-st');
  });
  const btnPstImport = document.getElementById('btn-pst-import');
  if (btnPstImport) btnPstImport.addEventListener('click', importarPasteSTLista);

  // Seleccionar alunos
  const btnSelAlunosST = document.getElementById('btn-sel-alunos-st');
  if (btnSelAlunosST) btnSelAlunosST.addEventListener('click', () => {
    _modoSelST = !_modoSelST;
    _selST.clear();
    actualizarBtnAddSel();
    btnSelAlunosST.classList.toggle('btn-p', _modoSelST);
    btnSelAlunosST.classList.toggle('btn-yl', !_modoSelST);
    btnSelAlunosST.textContent = _modoSelST ? '✕ Cancelar Selecção' : '☑️ Seleccionar Alunos';
    const stca = document.getElementById('st-check-all');
    if (stca) stca.style.display = _modoSelST ? '' : 'none';
    loadSemTurma();
  });

  // Adicionar seleccionados
  const btnAddSelST = document.getElementById('btn-add-sel-st');
  if (btnAddSelST) btnAddSelST.addEventListener('click', abrirAddSelTurma);

  // Confirmar add 1
  const btnAdd1Conf = document.getElementById('btn-add1-confirmar');
  if (btnAdd1Conf) btnAdd1Conf.addEventListener('click', confirmarAdd1Turma);

  // Confirmar add seleccionados
  const btnAddSelConf = document.getElementById('btn-addsel-confirmar');
  if (btnAddSelConf) btnAddSelConf.addEventListener('click', confirmarAddSelTurma);

  // Distribuir em turmas
  const btnDistTurmas = document.getElementById('btn-add-turmas-st');
  if (btnDistTurmas) btnDistTurmas.addEventListener('click', abrirDistTurmas);
  const btnDistAleatoria = document.getElementById('btn-dist-aleatoria-st');
  if (btnDistAleatoria) btnDistAleatoria.addEventListener('click', () => {
    // Open distribution modal pre-configured for random
    abrirDistTurmas();
  });
  const distCls = document.getElementById('dist-cls');
  if (distCls) distCls.addEventListener('change', actualizarDistPreview);
  const distNpt = document.getElementById('dist-npt');
  if (distNpt) distNpt.addEventListener('input', actualizarDistPreview);
  const btnDistConf = document.getElementById('btn-dist-confirmar');
  if (btnDistConf) btnDistConf.addEventListener('click', confirmarDistTurmas);

  // Dados
  const daSearch = document.getElementById('da-search');
  if (daSearch) daSearch.addEventListener('input', loadDados);
  
  const daCls = document.getElementById('da-cls');
  if (daCls) daCls.addEventListener('change',()=>{ popTurmas('da-trm',true); loadDados(); });
  
  const daTrm = document.getElementById('da-trm');
  if (daTrm) daTrm.addEventListener('change', loadDados);

  // Mini-pautas
  const mpCls = document.getElementById('mp-cls');
  if (mpCls) mpCls.addEventListener('change',()=>{ _lastNotasSyncAt=0; popTurmas('mp-trm',false); popDiscs('mp-dis', mpCls.value); loadMP(); });
  
  const mpTrm = document.getElementById('mp-trm');
  if (mpTrm) mpTrm.addEventListener('change', ()=>{ _lastNotasSyncAt=0; loadMP(); });
  
  const mpDis = document.getElementById('mp-dis');
  if (mpDis) mpDis.addEventListener('change', ()=>{ _lastNotasSyncAt=0; loadMP(); });
  
  const mpTri = document.getElementById('mp-tri');
  if (mpTri) mpTri.addEventListener('change', ()=>{ _lastNotasSyncAt=0; loadMP(); });
  
  const btnImpNotas = document.getElementById('btn-imp-notas');
  if (btnImpNotas) btnImpNotas.addEventListener('click',abrirConfiguracaoImportacaoNotas);
  const btnEscolherNotas = document.getElementById('btn-imp-notas-escolher');
  if (btnEscolherNotas) btnEscolherNotas.addEventListener('click', iniciarSeleccaoFicheiroNotas);
  
  const btnPasteNotas = document.getElementById('btn-paste-notas');
  if (btnPasteNotas) btnPasteNotas.addEventListener('click', abrirPasteNotas);
  
  const notasInput = document.getElementById('notas-input');
  if (notasInput) notasInput.addEventListener('change',e=>{ const file=e.target.files&&e.target.files[0]; const cfg=_pendingNotasImportConfig; _pendingNotasImportConfig=null; if(file&&cfg) importarNotasExcel(file,cfg); e.target.value=''; });
  
  const btnPrintMp = document.getElementById('btn-print-mp');
  if (btnPrintMp) btnPrintMp.addEventListener('click', async (event)=>{
    if (event) event.preventDefault();
    const utilizador = currentUser;
    if (!utilizador) {
      (window.toast||function(){})('Inicie sessão para imprimir a Mini-Pauta.', 'error'); return;
    }
    if (utilizador.role === 'teacher') {
      // Dupla autorização: acesso à aba Mini-Pautas E permissão específica de impressão.
      const temAcessoAba = getPermTabsAcesso().includes('minipautas');
      const temPermissaoImpressao = getPermBtns().includes('btn-print-mp');
      if (!temAcessoAba || !temPermissaoImpressao) {
        (window.toast||function(){})('Impressão não autorizada. É necessário que o administrador conceda acesso às Mini-Pautas e à acção Imprimir Mini-Pauta.', 'error');
        return;
      }
      const classe = gv('mp-cls'), turma = gv('mp-trm'), disciplina = gv('mp-dis');
      if (!classe || !turma || !disciplina) {
        (window.toast||function(){})('Seleccione a classe, a turma e a disciplina antes de imprimir.', 'warning'); return;
      }
      try {
        // Não basta ter acesso à aba: a combinação exacta tem de constar
        // das atribuições do professor no horário/mapa de planificação.
        const atribuicoes = await _sgeGetMiniPautaTeachers(classe, turma, disciplina);
        // Confirmar novamente a permissão após a consulta remota das atribuições.
        if (!getPermTabsAcesso().includes('minipautas') || !getPermBtns().includes('btn-print-mp') ||
            !document.getElementById('tab-minipautas')?.classList.contains('active')) {
          (window.toast||function(){})('A autorização de impressão já não está activa. A impressão foi cancelada.', 'error'); return;
        }
        if (!Array.isArray(atribuicoes) || !atribuicoes.some(a =>
          _sgeNormalizeClass(a.classe) === _sgeNormalizeClass(classe) &&
          String(a.turma).trim().toUpperCase() === String(turma).trim().toUpperCase() &&
          _sgeCanonicalDisc(a.disciplina) === _sgeCanonicalDisc(disciplina)
        )) {
          (window.toast||function(){})('Impressão bloqueada: esta classe, turma e disciplina não constam das suas atribuições.', 'error'); return;
        }
      } catch(error) {
        console.error('[SGE] Falha ao validar atribuição para impressão:', error);
        (window.toast||function(){})('Não foi possível confirmar a sua atribuição. Por segurança, a impressão foi bloqueada.', 'error'); return;
      }
    }
    const area = document.getElementById('mp-print-area');
    if (!area || !area.innerHTML.trim()) {
      (window.toast||function(){})('Não há mini-pauta carregada para imprimir. Seleccione a turma e a disciplina e aguarde o carregamento.', 'warning'); return;
    }
    window._sgePrintMpAuthorized = true;
    try { printArea('mp-print-area'); } finally { window._sgePrintMpAuthorized = false; }
  });

  // ══════════════════════════════════════════════════════════════════════
  // BLOQUEIO GLOBAL DA EDIÇÃO DAS MINI-PAUTAS — exclusivo do Admin VIP
  // Estado persistente em public.cfg e propagado por Supabase Realtime.
  // ══════════════════════════════════════════════════════════════════════
  (function _initBloqueioEdicaoMiniPautas() {
    if (window.__sgeBloqueioEdicaoMiniPautasBooted) return;
    window.__sgeBloqueioEdicaoMiniPautasBooted = true;
    let listenerStarted = false, listenerStarting = false, listenerFailed = false, unsubscribe = null, authSubscription = null, authRevision = 0, saving = false, serverStateReceived = false;
    const cfgId = 'minipautas_edicao_bloqueada';
    const btn = document.getElementById('btn-bloquear-edicao-mini-pautas');

    function _isVipAdmin() {
      return !!(currentUser && currentUser.role === 'admin' && isVip === true);
    }
    function _renderBtn() {
      if (btn) {
        btn.style.display = _isVipAdmin() ? '' : 'none';
        btn.disabled = saving || !isOnline || navigator.onLine === false || !!window.__SGE_OFFLINE_MODE;
        btn.title = btn.disabled && !saving
          ? 'É necessária uma ligação ao Supabase para alterar o bloqueio.'
          : 'Apenas o Admin VIP pode bloquear ou desbloquear a edição global.';
        if (window._mpEdicaoGlobalBloqueada) {
          btn.textContent = '🔓 Desbloquear edição das Mini-Pautas';
          btn.style.background = '#dc2626'; btn.style.color = '#fff';
        } else {
          btn.textContent = '🔒 Bloquear edição das Mini-Pautas';
          btn.style.background = '#f59e0b'; btn.style.color = '#fff';
        }
      }
      const bloqueadoParaMim = !!window._mpEdicaoGlobalBloqueada && !_isVipAdmin();
      ['btn-imp-notas','btn-paste-notas','btn-pn-import','notas-input'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = bloqueadoParaMim;
        if (bloqueadoParaMim) el.title = 'A edição das Mini-Pautas está bloqueada pelo Admin VIP.';
        else if (el.title === 'A edição das Mini-Pautas está bloqueada pelo Admin VIP.') el.title = '';
      });
    }
    function _aplicarEstado(bloqueado, rerender, versao) {
      window._mpEdicaoGlobalBloqueada = !!bloqueado;
      const versaoValida = Number(versao);
      if (Number.isSafeInteger(versaoValida) && versaoValida >= 0) window._mpEdicaoGlobalVersao = versaoValida;
      _renderBtn();
      if (rerender) {
        const activePane = document.querySelector('.tab-pane.active');
        if (activePane && activePane.id === 'tab-minipautas' && typeof loadMP === 'function') {
          loadMP().catch(error => console.warn('[Mini-Pautas] Falha ao aplicar bloqueio:', error));
        }
      }
    }
    async function _persistirNoServidor(novoEstado) {
      if (!_isVipAdmin()) throw new Error('Só o Admin VIP pode alterar o bloqueio global das Mini-Pautas.');
      if (!SB || !isOnline || navigator.onLine === false || window.__SGE_OFFLINE_MODE) {
        throw new Error('É necessária uma ligação ao Supabase para alterar o bloqueio global.');
      }
      const { db: _db, doc: _doc, collection: _col, setDoc: _setDoc } = SB;
      if (typeof _setDoc !== 'function') throw new Error('O serviço de gravação do Supabase não está disponível.');
      const cfgObj = { k: cfgId, bloqueado: !!novoEstado, versao: Number(window._mpEdicaoGlobalVersao || 0) + 1, _updatedAt: Date.now(), updatedBy: String(currentUser.id || '') };
      await _setDoc(_doc(_col(_db, 'cfg'), cfgId), cfgObj);
      await dbPutRemote('cfg', cfgObj);
      return cfgObj.versao;
    }
    if (btn) btn.addEventListener('click', async () => {
      if (saving || !_isVipAdmin()) return;
      const novoEstado = !window._mpEdicaoGlobalBloqueada;
      saving = true; _renderBtn();
      try {
        const novaVersao = await _persistirNoServidor(novoEstado);
        _aplicarEstado(novoEstado, true, novaVersao);
        toast(novoEstado
          ? '🔒 Edição de todas as Mini-Pautas bloqueada para professores e administradores não VIP.'
          : '🔓 Edição das Mini-Pautas desbloqueada. As permissões habituais foram repostas.',
          novoEstado ? 'error' : 'success', 6000);
      } catch (error) {
        toast('Não foi possível alterar o bloqueio das Mini-Pautas: ' + (error.message || error), 'error', 7000);
      } finally { saving = false; _renderBtn(); }
    });

    dbGet('cfg', cfgId).then(cfg => { if (!serverStateReceived) _aplicarEstado(!!(cfg && cfg.bloqueado), false, cfg && cfg.versao); })
      .catch(error => { console.warn('[Mini-Pautas] Não foi possível ler o bloqueio local:', error); _aplicarEstado(false, false); });

    async function _iniciarListener() {
      if (listenerFailed || listenerStarted || listenerStarting || navigator.onLine === false || window.__SGE_OFFLINE_MODE) return;
      if (!SB || typeof SB.onSnapshot !== 'function') return;
      const client = SB.db && SB.db._supabaseClient;
      if (!client || !client.auth || typeof client.auth.getSession !== 'function') return;

      // Não abrir REST/Realtime como anon durante o arranque antes do login.
      // A sessão é confirmada antes de qualquer pedido à tabela cfg.
      if (!authSubscription && typeof client.auth.onAuthStateChange === 'function') {
        const authState = client.auth.onAuthStateChange((event, session) => {
          authRevision++;
          if (!session) {
            if (typeof unsubscribe === 'function') {
              try { unsubscribe(); } catch (_) {}
            }
            unsubscribe = null;
            listenerStarted = false;
            listenerStarting = false;
            return;
          }
          if (!listenerStarted && !listenerFailed) {
            listenerStarting = false;
            setTimeout(_iniciarListener, 0);
          }
        });
        authSubscription = authState && authState.data && authState.data.subscription;
      }
      if (listenerStarted || listenerStarting) return;
      listenerStarting = true;
      const attemptRevision = authRevision;

      let session = null;
      try {
        const result = await client.auth.getSession();
        if (result.error) throw result.error;
        session = result.data && result.data.session;
      } catch (error) {
        if (attemptRevision === authRevision) listenerStarting = false;
        console.warn('[Mini-Pautas] Não foi possível confirmar a sessão para o listener:', error.message || error);
        return;
      }
      // Um logout/login ocorrido enquanto getSession aguardava invalida esta tentativa.
      if (attemptRevision !== authRevision) return;
      if (!session) {
        listenerStarting = false;
        return;
      }

      listenerStarted = true;
      listenerStarting = false;
      try {
        const { db: _db, doc: _doc, collection: _col, onSnapshot: _onSnap } = SB;
        unsubscribe = _onSnap(_doc(_col(_db, 'cfg'), cfgId), async snap => {
          try {
            let cfgData = null;
            if (typeof snap.exists === 'function') {
              if (snap.exists()) cfgData = typeof snap.data === 'function' ? snap.data() : null;
            } else if (snap && typeof snap.data === 'function') cfgData = snap.data();
            serverStateReceived = true;
            if (cfgData) await dbPutRemote('cfg', { ...cfgData, k: cfgId }).catch(() => {});
            _aplicarEstado(!!(cfgData && cfgData.bloqueado), true, cfgData && cfgData.versao);
          } catch (error) { console.warn('[Mini-Pautas] Erro ao aplicar estado Realtime:', error); }
        }, error => {
          listenerFailed = true;
          if (typeof unsubscribe === 'function') { try { unsubscribe(); } catch (_) {} }
          unsubscribe = null;
          listenerStarted = false;
          console.warn('[Mini-Pautas] Listener do bloqueio global desactivado:', error && (error.message || error));
        });
      } catch (error) {
        listenerStarting = false;
        listenerStarted = false;
        listenerFailed = true;
        console.warn('[Mini-Pautas] Não foi possível iniciar listener do bloqueio global:', error);
      }
    }
    // A identidade do utilizador é definida durante o login, depois da inicialização
    // deste módulo. Reavaliar a visibilidade quando a sessão fica disponível.
    window.addEventListener('sge-login-ok', _renderBtn);
    window.addEventListener('sge-login-ok', _iniciarListener);
    window.addEventListener('supabase-ready', _iniciarListener);
    window.addEventListener('online', _iniciarListener);
    _renderBtn();
    _iniciarListener();
  })();

  // ══════════════════════════════════════════════════════════════════════
  // BLOQUEIO DE DESISTIDOS — botão manual, tempo real, admin + professores
  // ══════════════════════════════════════════════════════════════════════
  (function _initBloqueioDesistidos() {
    // Este bloco pode ser alcançado novamente durante re-inicializações da UI.
    // Garantir um único listener por sessão e nunca iniciar Realtime offline.
    if (window.__sgeBloqueioDesistidosBooted) return;
    window.__sgeBloqueioDesistidosBooted = true;
    let listenerStarted = false;
    let listenerStarting = false;
    let listenerFailed = false;
    let unsubscribeBloqueioDesistidos = null;
    let authSubscription = null;

    const btn = document.getElementById('btn-editar-desistidos');

    // ── Actualiza o texto/cor do botão conforme o estado global ──
    function _renderBtn() {
      if (!btn) return;
      if (window._mpDesistidosBloqueados) {
        btn.textContent = '🔓 Desbloquear edição dos Desistidos';
        btn.style.background = '#dc2626';
        btn.style.color = '#fff';
      } else {
        btn.textContent = '🔒 Bloquear edição dos Desistidos';
        btn.style.background = '#f59e0b';
        btn.style.color = '#fff';
      }
    }

    // ── Aplica novo estado: actualiza global + botão + mini-pauta ──
    function _aplicarEstado(bloqueado, rerender) {
      window._mpDesistidosBloqueados = !!bloqueado;
      _renderBtn();
      if (rerender) {
        // Re-renderizar a mini-pauta activa em tempo real para todos
        const activePane = document.querySelector('.tab-pane.active');
        if (activePane && activePane.id === 'tab-minipautas') {
          if (typeof loadMP === 'function') loadMP();
        }
      }
    }

    // ── Mostrar botão só para admins ──
    if (btn) {
      btn.style.display = (currentUser && currentUser.role === 'admin') ? '' : 'none';
    }

    // ── Ler estado inicial do IDB ──
    dbGet('cfg', 'desistidos_bloqueio').then(cfg => {
      _aplicarEstado(!!(cfg && cfg.bloqueado), false);
    }).catch(() => { _aplicarEstado(false, false); });

    // ── Persistir no Supabase ──
    async function _persistirNaBD(novoEstado) {
      const cfgObj = {
        k: 'desistidos_bloqueio',
        bloqueado: novoEstado,
        _updatedAt: Date.now(),
        updatedBy: (currentUser && currentUser.id) || 'admin'
      };
      // IDB local
      try { await dbPut('cfg', cfgObj); } catch(e) {}
      // Supabase Realtime
      if (SB && isOnline && navigator.onLine !== false && !window.__SGE_OFFLINE_MODE) {
        try {
          const { db: _db, doc: _doc, collection: _col, setDoc: _setDoc } = SB;
          await _setDoc(_doc(_col(_db, 'cfg'), 'desistidos_bloqueio'), cfgObj);
        } catch(e) {
          console.warn('[SGE] Erro ao persistir bloqueio desistidos:', e.message || e);
        }
      }
    }

    // ── Click do botão: toggling imediato + persistência ──
    if (btn) {
      btn.addEventListener('click', async () => {
        const novoEstado = !window._mpDesistidosBloqueados;
        _aplicarEstado(novoEstado, true); // aplicar IMEDIATAMENTE na UI
        toast(
          novoEstado ? '🔒 Edição dos desistidos BLOQUEADA para todos.' : '🔓 Edição dos desistidos DESBLOQUEADA.',
          novoEstado ? 'error' : 'success', 3500
        );
        await _persistirNaBD(novoEstado);
      });
    }

    // ── Listener em tempo real (Supabase Realtime / onSnapshot) ──
    // Aguarda até SB estar disponível (pode ser assíncrono)
    async function _iniciarListener() {
      if (listenerFailed || listenerStarted || listenerStarting) return;
      // Sem rede: o estado local já foi carregado do IndexedDB; não criar
      // subscrições nem ciclos de espera/repetição em segundo plano.
      if (navigator.onLine === false || window.__SGE_OFFLINE_MODE) return;
      if (!SB || typeof SB.onSnapshot !== 'function') return;
      const client = SB.db && SB.db._supabaseClient;
      if (!client || !client.auth || typeof client.auth.getSession !== 'function') return;

      // O listener é registado antes do login em alguns arranques. Não fazer
      // GET/Realtime como anon: aguardar uma sessão autenticada sem polling.
      if (!authSubscription && typeof client.auth.onAuthStateChange === 'function') {
        const authState = client.auth.onAuthStateChange((event, session) => {
          if (!session) {
            if (typeof unsubscribeBloqueioDesistidos === 'function') {
              try { unsubscribeBloqueioDesistidos(); } catch (_) {}
            }
            unsubscribeBloqueioDesistidos = null;
            listenerStarted = false;
            listenerStarting = false;
            return;
          }
          if (!listenerStarted && !listenerStarting && !listenerFailed) setTimeout(_iniciarListener, 0);
        });
        authSubscription = authState && authState.data && authState.data.subscription;
      }
      if (listenerStarted || listenerStarting) return;
      listenerStarting = true;

      let session = null;
      try {
        const result = await client.auth.getSession();
        if (result.error) throw result.error;
        session = result.data && result.data.session;
      } catch (error) {
        listenerStarting = false;
        console.warn('[SGE] Não foi possível confirmar a sessão para o listener de desistidos:', error.message || error);
        return;
      }
      if (!session) {
        listenerStarting = false;
        return;
      }

      listenerStarted = true;
      listenerStarting = false;
      try {
        const { db: _db, doc: _doc, collection: _col, onSnapshot: _onSnap } = SB;
        unsubscribeBloqueioDesistidos = _onSnap(_doc(_col(_db, 'cfg'), 'desistidos_bloqueio'), async (snap) => {
          try {
            let cfgData = null;
            // Compatível com Supabase onSnapshot
            if (typeof snap.exists === 'function') {
              if (snap.exists()) cfgData = (typeof snap.data === 'function') ? snap.data() : null;
            } else if (snap && typeof snap.data === 'function') {
              cfgData = snap.data();
            }
            const novoValor = !!(cfgData && cfgData.bloqueado);
            // Persistir localmente
            if (cfgData) {
              await dbPut('cfg', { ...cfgData, k: 'desistidos_bloqueio' }).catch(() => {});
            }
            // Aplicar estado e re-renderizar SEMPRE (para professores e admins noutros dispositivos)
            _aplicarEstado(novoValor, true);
          } catch(e) {
            console.warn('[SGE] Listener bloqueio desistidos erro interno:', e.message || e);
          }
        }, (err) => {
          // A falha de Realtime encerra esta tentativa; não voltar a registar
          // listeners a cada re-render/abertura de separador.
          listenerFailed = true;
          if (typeof unsubscribeBloqueioDesistidos === 'function') {
            try { unsubscribeBloqueioDesistidos(); } catch (_) {}
          }
          if (navigator.onLine !== false && !window.__SGE_OFFLINE_MODE) {
            console.warn('[SGE] Listener bloqueio desistidos desactivado:', err.message || err);
          }
        });
      } catch(e) {
        listenerStarting = false;
        listenerStarted = false;
        listenerFailed = true;
        console.warn('[SGE] _iniciarListener bloqueio desistidos:', e.message || e);
      }
    }

    // Aguardar inicialização real do Supabase ou regresso da ligação, sem polling.
    window.addEventListener('supabase-ready', _iniciarListener);
    window.addEventListener('online', _iniciarListener);
    _iniciarListener();
  })();
  
  const btnPnImport = document.getElementById('btn-pn-import');
  if (btnPnImport) btnPnImport.addEventListener('click', importarPasteNotas);

  // Pautas
  const ptCls = document.getElementById('pt-cls');
  if (ptCls) ptCls.addEventListener('change',()=>{ popTurmas('pt-trm',false); loadPT(); });
  
  const ptTrm = document.getElementById('pt-trm');
  if (ptTrm) ptTrm.addEventListener('change', loadPT);
  
  const ptTri = document.getElementById('pt-tri');
  if (ptTri) ptTri.addEventListener('change', loadPT);
  
  const btnPrintPt = document.getElementById('btn-print-pt');
  if (btnPrintPt) btnPrintPt.addEventListener('click',()=>printArea('pt-print-area'));
  
  const btnExpExcelPt = document.getElementById('btn-exp-excel-pt');
  if (btnExpExcelPt) btnExpExcelPt.addEventListener('click', ()=>{ if(window.SGEPrint78&&window.SGEPrint78.exportExcel) window.SGEPrint78.exportExcel('pt-print-area'); else exportarExcelPT(); });
  
  const pgCls = document.getElementById('pg-cls');
  if (pgCls) pgCls.addEventListener('change',()=>{ popTurmas('pg-trm',false); loadPG(); });
  const cnCls = document.getElementById('cn-cls');
  if (cnCls) cnCls.addEventListener('change',()=>{ popTurmas('cn-trm',false); loadConselho(); });
  const cnTrm = document.getElementById('cn-trm');
  if (cnTrm) cnTrm.addEventListener('change', loadConselho);
  const cnNeg = document.getElementById('cn-neg');
  if (cnNeg) cnNeg.addEventListener('change', loadConselho);
  const cnDisc = document.getElementById('cn-disc');
  if (cnDisc) cnDisc.addEventListener('change', loadConselho);

  // Botões admin do Conselho
  const btnConcluirConselho = document.getElementById('btn-concluir-conselho');
  const btnExportarActas = document.getElementById('btn-exportar-actas');
  if (currentUser && currentUser.role === 'admin') {
    if (btnConcluirConselho) { btnConcluirConselho.style.display=''; }
    if (btnExportarActas) { btnExportarActas.style.display=''; btnExportarActas.addEventListener('click', _abrirModalExportarActas); }
  }
  
  const pgTrm = document.getElementById('pg-trm');
  if (pgTrm) pgTrm.addEventListener('change', loadPG);
  
  const btnPrintPg = document.getElementById('btn-print-pg');
  if (btnPrintPg) btnPrintPg.addEventListener('click',()=>printArea('pg-print-area'));

  const btnPrintConselho = document.getElementById('btn-print-conselho');
  if (btnPrintConselho) btnPrintConselho.addEventListener('click',()=>printArea('cn-print-area'));

  const btnExpExcelPg = document.getElementById('btn-exp-excel-pg');
  if (btnExpExcelPg) btnExpExcelPg.addEventListener('click', ()=>{ if(window.SGEPrint78&&window.SGEPrint78.exportExcel) window.SGEPrint78.exportExcel('pg-print-area'); else exportarExcelPG(); });

  // Boletim
  const bolCls = document.getElementById('bol-cls');
  if (bolCls) bolCls.addEventListener('change',()=>{ popTurmas('bol-trm',false); loadBol(); });
  
  const bolTrm = document.getElementById('bol-trm');
  if (bolTrm) bolTrm.addEventListener('change', loadBol);
  
  const bolTri = document.getElementById('bol-tri');
  if (bolTri) bolTri.addEventListener('change', loadBol);
  
  const btnPrintBol = document.getElementById('btn-print-bol');
  if (btnPrintBol) btnPrintBol.addEventListener('click',()=>printArea('bol-print-area'));

  // Termos
  const terSearch = document.getElementById('ter-search');
  if (terSearch) terSearch.addEventListener('input', loadTermos);
  
  const terCls = document.getElementById('ter-cls');
  if (terCls) terCls.addEventListener('change',()=>{ popTurmas('ter-trm',true); loadTermos(); });
  
  const terTrm = document.getElementById('ter-trm');
  if (terTrm) terTrm.addEventListener('change', loadTermos);
  
  const btnEditTer = document.getElementById('btn-edit-ter');
  if (btnEditTer) btnEditTer.addEventListener('click', () => {
    if (!_terAidAtivo) { (window.toast||function(){})('Seleccione um aluno primeiro.', 'warning'); return; }
    previewTermo(_terAidAtivo, true); // true = modoEdicao
  });
  const btnPrintTer = document.getElementById('btn-print-ter');
  if (btnPrintTer) btnPrintTer.addEventListener('click',()=>printArea('ter-print-area'));

  const btnExpExcelTer = document.getElementById('btn-exp-excel-ter');
  if (btnExpExcelTer) btnExpExcelTer.addEventListener('click', () => {
    const exporter = window.SGETermosXLSM;
    if (exporter && typeof exporter.exportSelected === 'function') exporter.exportSelected(_terAidAtivo);
    else (window.toast || function(){})('O exportador XLSM dos Termos ainda não está carregado. Tente novamente.', 'error');
  });
  const btnExpExcelTerAll = document.getElementById('btn-exp-excel-ter-all');
  if (btnExpExcelTerAll) btnExpExcelTerAll.addEventListener('click', () => {
    const exporter = window.SGETermosXLSM;
    if (exporter && typeof exporter.exportAll === 'function') exporter.exportAll();
    else (window.toast || function(){})('O exportador XLSM dos Termos ainda não está carregado. Tente novamente.', 'error');
  });

  // Cartão (custom print)
  const cartSearch = document.getElementById('cart-search');
  if (cartSearch) cartSearch.addEventListener('input', loadCart);
  
  const cartCls = document.getElementById('cart-cls');
  if (cartCls) cartCls.addEventListener('change',()=>{ popTurmas('cart-trm',true); loadCart(); });
  
  const cartTrm = document.getElementById('cart-trm');
  if (cartTrm) cartTrm.addEventListener('change', loadCart);
  
  const btnPrintCart = document.getElementById('btn-print-cart');
  if (btnPrintCart) btnPrintCart.addEventListener('click', printCart);

  // Estatística: os filtros classe/turma e o carregamento selectivo são
  // geridos pelo módulo statistics-school-report.js sob pedido.
  
  const estTri = document.getElementById('est-tri');
  if (estTri) estTri.addEventListener('change', ()=>{ if(gv('est-cls')&&gv('est-trm'))loadEst(); else loadHonra(); });

  document.querySelectorAll('[data-honra]').forEach(b=>{
    b.addEventListener('click',()=>{
      document.querySelectorAll('[data-honra]').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      honraTri = b.dataset.honra;
      if(gv('est-cls')&&gv('est-trm'))loadEst(); else loadHonra();
    });
  });

  // Users management
  const btnRefreshUsers = document.getElementById('btn-refresh-users');
  if (btnRefreshUsers) btnRefreshUsers.addEventListener('click', async () => {
    if (isVip && window.SGEUserAdmin && typeof window.SGEUserAdmin.loadUsers === 'function') {
      (window.toast||function(){})('A actualizar utilizadores da nuvem...', 'info', 1500);
      await window.SGEUserAdmin.loadUsers();
      return;
    }
    // Administradores não VIP mantêm apenas a vista local permitida.
    loadUsers();
  });

  const btnSalvarControloReg = document.getElementById('btn-salvar-controlo-reg');
  if (btnSalvarControloReg) btnSalvarControloReg.addEventListener('click', async () => {
    if (!isVip) { (window.toast||function(){})('🔒 Apenas o Admin VIP pode alterar esta configuração.', 'error'); return; }
    const chk = document.getElementById('d-bloquear-admin-reg');
    S.bloquearAdminReg = chk ? chk.checked : false;
    await saveCfg();
    aplicarBloqueioAdminReg();
    (window.toast||function(){})(S.bloquearAdminReg ? '🔒 Registo de Admins bloqueado!' : '🔓 Registo de Admins desbloqueado!', 'success');
  });

  // Sub-abas das Definições
document.querySelectorAll('[data-defsub]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-defsub]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const sub = btn.dataset.defsub;
    
    // Escola - sempre visível para quem pode ver definições
    document.getElementById('def-sub-escola').style.display = sub === 'escola' ? 'block' : 'none';
    
    // Sistema - apenas para admins VIP
    const sistemaDiv = document.getElementById('def-sub-sistema');
    if (sistemaDiv) {
      const podeVerSistema = (currentUser && currentUser.role === 'admin' && isVip);
      // Usar classe 'visible' — o CSS controla o display em conjunto com #tab-definicoes.active
      if (sub === 'sistema' && podeVerSistema) {
        sistemaDiv.classList.add('visible');
      } else {
        sistemaDiv.classList.remove('visible');
      }
    }
  });
});

  // Definições
  const btnSalvarDef = document.getElementById('btn-salvar-def');
  if (btnSalvarDef) btnSalvarDef.addEventListener('click', saveSettings);
  
  const dEmoji = document.getElementById('d-emoji');
  if (dEmoji) dEmoji.addEventListener('input',()=>{ S.emoji=gv('d-emoji'); const sn=$('s-name'); if(sn) sn.textContent=S.emoji+' '+S.sname; });
  
  const dSname = document.getElementById('d-sname');
  if (dSname) dSname.addEventListener('input',()=>{ S.sname=gv('d-sname'); const sn=$('s-name'); if(sn) sn.textContent=S.emoji+' '+S.sname; });
  
  const btnSigLoad = document.getElementById('btn-sig-load');
  if (btnSigLoad) btnSigLoad.addEventListener('click',()=>$('sig-input').click());
  
  const sigInput = document.getElementById('sig-input');
  if (sigInput) sigInput.addEventListener('change',e=>{ loadSig(e.target); });
  
  const btnSigRm = document.getElementById('btn-sig-rm');
  if (btnSigRm) btnSigRm.addEventListener('click', async ()=>{
    const insigniaAnterior = S.insignia;
    S.insignia = null;
    updateSig();
    try {
      const sincronizada = await saveCfg();
      (window.toast||function(){})(
        sincronizada ? 'Insígnia removida e alteração confirmada no Supabase.' : 'Insígnia removida localmente; a sincronização ficará pendente.',
        sincronizada ? 'success' : 'warning'
      );
    } catch (error) {
      S.insignia = insigniaAnterior;
      updateSig();
      (window.toast||function(){})('Não foi possível remover a insígnia na base de dados: ' + (error.message || error), 'error', 9000);
    }
  });
  
  const btnAddDt = document.getElementById('btn-add-dt');
if (btnAddDt) btnAddDt.addEventListener('click', async ()=>{
  if(!S.directores) S.directores=[];
  S.directores.push({classe:'7', turma:'A', nome:'', professorId:null});
  await renderDT();
});
  
  const btnBkpNow = document.getElementById('btn-bkp-now');
  if (btnBkpNow) btnBkpNow.addEventListener('click',()=>backup(false));

  // Auto-sync interval setting
  const btnSalvarAutoSync = document.getElementById('btn-salvar-autosync');
  if (btnSalvarAutoSync) {
    btnSalvarAutoSync.addEventListener('click', () => {
      const sel = document.getElementById('d-autosync-interval');
      if (!sel) return;
      const val = parseInt(sel.value);
      _setAutoSyncInterval(val);
      iniciarAutoSyncPeriodico();
      _atualizarStatusAutoSync();
      (window.toast||function(){})('✅ Intervalo de sincronização actualizado!', 'success');
    });
  }
  
  const btnRestore = document.getElementById('btn-restore');
  if (btnRestore) btnRestore.addEventListener('click',()=>$('restore-input').click());

  const btnResumeRestore = document.getElementById('btn-resume-restore');
  if (btnResumeRestore) btnResumeRestore.addEventListener('click',retomarRestauroPendente);

  const btnAbortRestore = document.getElementById('btn-abort-restore');
  if (btnAbortRestore) btnAbortRestore.addEventListener('click',cancelarPreparacaoRemota);
  
  const restoreInput = document.getElementById('restore-input');
  if (restoreInput) restoreInput.addEventListener('change',e=>{ if(e.target.files[0]) restaurar(e.target.files[0]); e.target.value=''; });
  
  const btnSalvarEdit = document.getElementById('btn-salvar-edit');
  if (btnSalvarEdit) btnSalvarEdit.addEventListener('click', salvarEdit);
  
  const btnExecConf = document.getElementById('btn-exec-conf');
  if (btnExecConf) btnExecConf.addEventListener('click', execConf);

  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>closeMo(b.dataset.close)));
  document.querySelectorAll('.mo').forEach(m=>m.addEventListener('click',e=>{ if(e.target===m) m.classList.remove('open'); }));

  // Populate selects
  const clsSels = ['m-cls','al-cls','da-cls','pt-cls','pg-cls','cn-cls','bol-cls','ter-cls','cert-cls','cart-cls','est-cls','cf-cls','mp-cls','imp-cls','pl-cls','st-cls','pst-cls'];
  clsSels.forEach(id=>popClasses(id, ['al-cls','da-cls','ter-cls','cert-cls','cart-cls','est-cls','cf-cls'].includes(id)));
  const trmSels = ['al-trm','da-trm','pt-trm','pg-trm','cn-trm','bol-trm','ter-trm','cert-trm','cart-trm','est-trm','cf-trm','pl-trm'];
  trmSels.forEach(id=>popTurmas(id, true));
  popDiscs('mp-dis');

  // Certificados — eventos de filtro
  const certCls = document.getElementById('cert-cls');
  if (certCls) certCls.addEventListener('change', () => { popTurmas('cert-trm', true); const fn = window.loadCertificados; if(fn) fn(); });
  const certTrm = document.getElementById('cert-trm');
  if (certTrm) certTrm.addEventListener('change', () => { const fn = window.loadCertificados; if(fn) fn(); });
  const certSearch = document.getElementById('cert-search');
  if (certSearch) certSearch.addEventListener('input', () => { const fn = window.loadCertificados; if(fn) fn(); });

  // Certificados — botões imprimir/exportar
  const btnPrintCert = document.getElementById('btn-print-cert');
  if (btnPrintCert) btnPrintCert.addEventListener('click', () => printArea('cert-print-area'));
  const btnExpExcelCert = document.getElementById('btn-exp-excel-cert');
  if (btnExpExcelCert) btnExpExcelCert.addEventListener('click', async () => {
    const fn = window.exportarCertExcel;
    if (!fn) { console.error('exportarCertExcel not loaded'); toast('O módulo de certificados ainda não está disponível. Abra novamente a aba Certificados.','error'); return; }
    btnExpExcelCert.disabled = true;
    try { await fn(); }
    catch (error) { console.error('[Certificados] Exportação Excel falhou:',error); toast('Não foi possível exportar o modelo de certificados: '+(error.message||error),'error'); }
    finally { btnExpExcelCert.disabled = false; }
  });
}


// ═══════════════════════════════════════════════════════════════════════════
// NOVAS FUNCIONALIDADES v2 – Limpeza, Anos Anteriores, Controlo de Acessos
// ═══════════════════════════════════════════════════════════════════════════

// ── PERMISSÕES DINÂMICAS (ACESSO vs EDIÇÃO) ───────────────────────────────



// Funções para obter permissões
function getPermTabsAcesso() {
  try {
    const raw = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_acesso'));
    if (raw) return JSON.parse(raw);
  } catch(e) {}
  return [...DEFAULT_TEACHER_TABS_ACESSO];
}

function _sgeIsTeacherUser(user) {
  if (!user) return false;
  const roles = [user.role, user.profileRole].map(role => String(role || '').toLowerCase());
  if (roles.includes('admin')) return false;
  return roles.includes('teacher');
}
function _sgeNormalizeDirectorClass(value) {
  const raw = String(value || '').trim().toUpperCase();
  const match = raw.match(/^(?:([789])(?:ª|A)?(?:\s*CLASSE)?|EJA\s*([12])|([12])º?\s*ANO\s*EJA)$/);
  if (!match) return raw;
  return match[1] || ('EJA' + (match[2] || match[3]));
}
function _sgeNormalizeDirectorName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function _sgeGetTeacherDirectorAssignments(user) {
  const target = user || currentUser;
  if (!_sgeIsTeacherUser(target)) return [];
  const name = _sgeNormalizeDirectorName(target.nome);
  const ids = new Set([target.professorId,target.professor_id,target.operacionalProfessorId,target.operacional_professor_id,target.teacherId,target.teacher_id].map(x=>String(x||'').trim()).filter(Boolean));
  try {
    const roster=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2'))||'null');
    (Array.isArray(roster&&roster.profs)?roster.profs:[]).forEach(prof=>{
      if(prof&&((String(prof.authUserId||prof.auth_user_id||'')&&String(prof.authUserId||prof.auth_user_id)===String(target.id||''))||(_sgeNormalizeDirectorName(prof.nome)===name&&name)))ids.add(String(prof.id||''));
    });
  } catch(_) {}
  const fromSettings=(Array.isArray(S.directores) ? S.directores : []).filter(item => {
    if (!item || !String(item.classe || '').trim() || !String(item.turma || '').trim()) return false;
    const assignedId = String(item.professorId || item.professor_id || '').trim();
    if (assignedId && ids.has(assignedId)) return true;
    // IDs Auth e IDs operacionais podem divergir; usar nome normalizado exacto
    // como fallback de ligação, nunca correspondência parcial/aproximada.
    return !!name && _sgeNormalizeDirectorName(item.nome) === name;
  }).map(item => ({
    classe: _sgeNormalizeDirectorClass(item.classe),
    turma: String(item.turma || '').trim().toUpperCase()
  }));
  const fromRoster=[];
  try {
    const roster=JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('rh_prof_v2'))||'null');
    const dtm=roster&&roster.dtm&&typeof roster.dtm==='object'&&!Array.isArray(roster.dtm)?roster.dtm:{};
    Object.entries(dtm).forEach(([label,assigned])=>{
      const key=String(label||'').trim();
      let match=key.match(/^([789])ª?\s*(?:Classe\s*)?([A-R])$/i);
      let classe=match?match[1]:null,turma=match?match[2].toUpperCase():null;
      if(!match){match=key.match(/^([12])º?\s*Ano\s*EJA\s*-?\s*([A-R])$/i);if(match){classe='EJA'+match[1];turma=match[2].toUpperCase();}}
      if(!classe||!turma)return;
      const assignedId=String(assigned&&typeof assigned==='object'?(assigned.id||assigned.professorId||assigned.teacher_id||''):assigned||'').trim();
      const assignedName=String(assigned&&typeof assigned==='object'?(assigned.nome||assigned.name||''):'').trim();
      if((assignedId&&ids.has(assignedId))||(assignedName&&name&&_sgeNormalizeDirectorName(assignedName)===name))fromRoster.push({classe:_sgeNormalizeDirectorClass(classe),turma});
    });
  } catch(_) {}
  const unique=new Map();
  [...fromSettings,...fromRoster].forEach(item=>{if(item.classe&&item.turma)unique.set(item.classe+'|'+item.turma,item);});
  return [...unique.values()];
}
function _sgeTeacherIsDirectorOfClass(classe, turma, user) {
  const wantedClass = _sgeNormalizeDirectorClass(classe);
  const wantedTurma = String(turma || '').trim().toUpperCase();
  if (!wantedClass || !wantedTurma) return false;
  return _sgeGetTeacherDirectorAssignments(user).some(item => item.classe === wantedClass && item.turma === wantedTurma);
}
function _sgeTeacherCanAccessDirectorTab(tab, user) {
  const target = user || currentUser;
  if (!_sgeIsTeacherUser(target)) return true;
  // O Controlo de Acessos é a autoridade para disponibilizar abas aos
  // professores. A atribuição de Director de Turma limita os dados e filtros
  // da turma, mas não pode anular uma autorização explícita de acesso à aba.
  return getPermTabsAcesso().includes(tab);
}
function _sgeFilterStudentsForDirector(students, user) {
  if (!_sgeIsTeacherUser(user || currentUser)) return Array.isArray(students) ? students : [];
  return (Array.isArray(students) ? students : []).filter(student =>
    _sgeTeacherIsDirectorOfClass(student && student.classe, student && student.turma, user)
  );
}
window._sgeGetTeacherDirectorAssignments = _sgeGetTeacherDirectorAssignments;
window._sgeTeacherIsDirectorOfClass = _sgeTeacherIsDirectorOfClass;
window._sgeTeacherCanAccessDirectorTab = _sgeTeacherCanAccessDirectorTab;
window._sgeFilterStudentsForDirector = _sgeFilterStudentsForDirector;

function getPermTabsEdicao() {
  try {
    const raw = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_edicao'));
    if (raw) return JSON.parse(raw);
  } catch(e) {}
  return [...DEFAULT_TEACHER_TABS_EDICAO];
}

function catalogarBotoesConfiguraveis() {
  if (typeof document !== 'undefined') {
    document.querySelectorAll('button,input[type="button"],input[type="submit"],input[type="reset"],[role="button"]').forEach((el, index) => {
      if (!el.id) {
        const scope = el.closest('[id]')?.id || 'global';
        const position = Array.prototype.indexOf.call(el.parentElement ? el.parentElement.children : [], el);
        el.id = 'sge-perm-auto-' + scope.replace(/[^a-z0-9_-]/gi, '-') + '-' + position + '-' + index;
      }
      if (!ALL_BTNS.some(item => item.id === el.id)) {
        const label = (el.textContent || el.value || el.getAttribute('aria-label') || el.title || el.id).replace(/\s+/g, ' ').trim();
        ALL_BTNS.push({ id: el.id, label: label || el.id });
      }
    });
  }
  const unicos = new Set();
  for (let i = ALL_BTNS.length - 1; i >= 0; i--) {
    const id = String(ALL_BTNS[i] && ALL_BTNS[i].id || '').trim();
    if (!id || unicos.has(id)) ALL_BTNS.splice(i, 1);
    else unicos.add(id);
  }
}
function getPermBtns() {
  catalogarBotoesConfiguraveis();
  try {
    const raw = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_permissoes_btns'));
    if (raw) return JSON.parse(raw);
  } catch(e) {}
  // Acções administrativas críticas ficam ocultas por padrão para professores.
  return ALL_BTNS.map(b=>b.id).filter(id => !['btn-concluir-ano','btn-anos-ant','btn-gerir-professores'].includes(id));
}

function setPermTabsAcesso(arr) {
  localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_acesso'), JSON.stringify(arr));
}

function setPermTabsEdicao(arr) {
  localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_edicao'), JSON.stringify(arr));
}

function setPermBtns(arr) {
  localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_btns'), JSON.stringify(arr));
}

// Carregar permissões da BD
async function carregarPermissoesDoSupabase() {
  const sb = window._SB; // usar sempre o cliente Supabase autenticado criado pelo adaptador oficial
  if (navigator.onLine === false || window.__SGE_OFFLINE_MODE) return false;
  if (!sb || !sb.db || !sb.doc || !sb.collection || !sb.getDoc) {
    console.warn('[SGE] Cliente Supabase ainda não está pronto para ler as permissões.');
    return false;
  }
  try {
    const permRef = sb.doc(sb.collection(sb.db, 'config'), 'permissoes_professores');
    const snap = await sb.getDoc(permRef);
    if (!snap || !snap.exists || !snap.exists()) {
      console.warn('[SGE] O registo permissoes_professores ainda não existe no Supabase.');
      return false;
    }
    const data = snap.data ? snap.data() : {};
    if (!Array.isArray(data.tabsAcesso) || !Array.isArray(data.tabsEdicao) || !Array.isArray(data.btns)) {
      throw new Error('O registo de permissões existe, mas tem uma estrutura incompleta.');
    }
    localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_acesso'), JSON.stringify(data.tabsAcesso));
    localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_edicao'), JSON.stringify(data.tabsEdicao));
    localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_btns'), JSON.stringify(data.btns));
    if (typeof data.pautasNormaisAtivas === 'boolean') localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_normais'), String(data.pautasNormaisAtivas));
    if (typeof data.pautasVetadasAtivas === 'boolean') localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_vetadas'), String(data.pautasVetadasAtivas));
    if (typeof data.vetacaoFinanceiraAtiva === 'boolean') localStorage.setItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira'), String(data.vetacaoFinanceiraAtiva));
    return true;
  } catch(e) {
    console.error('[SGE] Erro ao carregar permissões do Supabase:', e);
    (window.toast||function(){})('Não foi possível carregar as permissões guardadas: ' + (e.message || e), 'error', 7000);
    return false;
  }
}

// Carregar aba de Controlo
async function loadControlTab() {
  catalogarBotoesConfiguraveis();
  if (!currentUser || currentUser.role !== 'admin') {
    (window.toast||function(){})('Apenas administradores podem aceder ao Controlo de Acessos.','error');
    return;
  }

  // Desenhar a partir das permissões locais. A consulta remota é manual.
  const permTabsAcesso = getPermTabsAcesso();
  const permTabsEdicao = getPermTabsEdicao();
  const permBtns = getPermBtns();
  const pautaNormalCb = document.getElementById('controlo-pautas-normais');
  const pautaVetadaCb = document.getElementById('controlo-pautas-vetadas');
  if (pautaNormalCb) pautaNormalCb.checked = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_pautas_normais')) !== 'false';
  if (pautaVetadaCb) pautaVetadaCb.checked = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_pautas_vetadas')) === 'true';
  const vetacaoBtns = ['btn-toggle-vetacao-financeira','btn-toggle-vetacao-financeira-def'].map(id => document.getElementById(id)).filter(Boolean);
  const vetacaoAtiva = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira')) !== 'false';
  vetacaoBtns.forEach(vetacaoBtn => { vetacaoBtn.dataset.active = String(vetacaoAtiva); vetacaoBtn.setAttribute('aria-pressed', String(vetacaoAtiva)); vetacaoBtn.textContent = vetacaoAtiva ? '🔒 Vetar: Activado' : '🔓 Vetar: Desactivado'; vetacaoBtn.style.background = vetacaoAtiva ? '#b45309' : '#64748b'; });
  const vetacaoStatus = document.getElementById('vetacao-financeira-status');
  if (vetacaoStatus) { vetacaoStatus.textContent = vetacaoAtiva ? 'Vetação activa' : 'Vetação desactivada'; vetacaoStatus.style.background = vetacaoAtiva ? '#dcfce7' : '#f1f5f9'; vetacaoStatus.style.color = vetacaoAtiva ? '#166534' : '#475569'; }
  
  const TAB_LABELS = {
    dashboard:'Menu Principal', matricula:'Nova Matrícula', alunos:'Lista dos Alunos',
    dados:'Dados dos Alunos', minipautas:'Mini-Pautas', pautastrim:'Pautas Trimestrais',
    pautageral:'Pauta Geral', conselho:'Conselho de Notas', boletim:'Boletim do Aluno',
    termos:'Termos de Frequência', certificados:'Certificados',
    cartao:'Cartão do Aluno', estatistica:'Estatística', users:'Gestão de Utilizadores',
    definicoes:'Definições'
  };

  // Grid de abas ACESSÍVEIS
  const gAcesso = document.getElementById('controlo-tabs-acesso-grid');
  if (gAcesso) {
    gAcesso.innerHTML = ALL_TABS.map(tab => {
      const restritaAdmin = ['users','definicoes'].includes(tab);
      const checked = !restritaAdmin && permTabsAcesso.includes(tab) ? 'checked' : '';
      return `<label style="display:flex;align-items:center;gap:8px;background:var(--bg2);padding:10px 12px;border-radius:8px;cursor:${restritaAdmin ? 'not-allowed' : 'pointer'};user-select:none;opacity:${restritaAdmin ? '0.5' : '1'}">
        <input type="checkbox" class="tab-acesso-cb" data-tab="${tab}" ${checked} ${restritaAdmin ? 'disabled' : ''} style="width:16px;height:16px;cursor:${restritaAdmin ? 'not-allowed' : 'pointer'}">
        <span style="font-size:13px">${TAB_LABELS[tab]||tab}</span>
      </label>`;
    }).join('');
  }

  // Grid de abas EDITÁVEIS
  const gEdicao = document.getElementById('controlo-tabs-edicao-grid');
  if (gEdicao) {
    gEdicao.innerHTML = ALL_TABS.map(tab => {
      // Só pode ser editável se for acessível
      const disabled = !permTabsAcesso.includes(tab) ? 'disabled' : '';
      const checked = permTabsEdicao.includes(tab) ? 'checked' : '';
      return `<label style="display:flex;align-items:center;gap:8px;background:var(--bg2);padding:10px 12px;border-radius:8px;cursor:${disabled ? 'not-allowed' : 'pointer'};user-select:none;opacity:${disabled ? '0.5' : '1'}">
        <input type="checkbox" class="tab-edicao-cb" data-tab="${tab}" ${checked} ${disabled} style="width:16px;height:16px;cursor:${disabled ? 'not-allowed' : 'pointer'}">
        <span style="font-size:13px">${TAB_LABELS[tab]||tab}</span>
      </label>`;
    }).join('');
    
    // Adicionar evento para desabilitar checkboxes quando a aba de acesso é desmarcada
    document.querySelectorAll('.tab-acesso-cb').forEach(cb => {
      cb.addEventListener('change', function() {
        const tab = this.dataset.tab;
        const edicaoCb = document.querySelector(`.tab-edicao-cb[data-tab="${tab}"]`);
        const edicaoLabel = edicaoCb?.closest('label');
        
        if (!this.checked) {
          // Se não tem acesso, não pode editar
          if (edicaoCb) {
            edicaoCb.checked = false;
            edicaoCb.disabled = true;
            if (edicaoLabel) {
              edicaoLabel.style.opacity = '0.5';
              edicaoLabel.style.cursor = 'not-allowed';
            }
          }
        } else {
          // Se tem acesso, pode escolher editar
          if (edicaoCb) {
            edicaoCb.disabled = false;
            if (edicaoLabel) {
              edicaoLabel.style.opacity = '1';
              edicaoLabel.style.cursor = 'pointer';
            }
          }
        }
      });
    });
  }

  // Grid de botões
  const gB = document.getElementById('controlo-btns-grid');
  if (gB) {
    gB.innerHTML = ALL_BTNS.map(b => {
      const checked = (permBtns.includes(b.id) || (b.id === 'btn-exp-excel-ter-all' && permBtns.includes('btn-exp-excel-ter'))) ? 'checked' : '';
      return `<label style="display:flex;align-items:center;gap:8px;background:var(--bg2);padding:10px 12px;border-radius:8px;cursor:pointer;user-select:none">
        <input type="checkbox" class="btn-cb" data-btn="${b.id}" ${checked} style="width:16px;height:16px;cursor:pointer">
        <span style="font-size:13px">${b.label}</span>
      </label>`;
    }).join('');
  }
  // Carregar a secção de Júris do Conselho
  loadJurisConselho();
}

// ── Júris do Conselho de Notas: carregar e renderizar ──────────────────────
async function loadJurisConselho() {
  const container = document.getElementById('controlo-juris-lista');
  const emptyEl   = document.getElementById('controlo-juris-empty');
  if (!container) return;

  container.innerHTML = '<div style="font-size:12px;color:var(--tx2);padding:8px">A carregar professores...</div>';

  const allUsers = await dbAll('users');
  let roster=null;
  try{roster=await _sgeGetTeacherRoster(false);}catch(error){console.warn('[SGE] Não foi possível validar a lista de professores para os júris:',error.message);}
  const removedIds=new Set((Array.isArray(roster&&roster.removedTeacherAccountIds)?roster.removedTeacherAccountIds:[]).map(String));
  const rosterTeachers=_sgeActiveTeacherRoster(roster);
  const profs = allUsers.filter(u=>{
    if(u.status!=='approved'||u.role!=='teacher'||!roster||removedIds.has(String(u.id)))return false;
    const linked=rosterTeachers.filter(p=>String(p.authUserId||'')===String(u.id));
    const matches=linked.length?linked:rosterTeachers.filter(p=>_sgeNormTeacherName(p.nome)===_sgeNormTeacherName(u.nome));
    return matches.length===1&&(!matches[0].authUserId||String(matches[0].authUserId)===String(u.id));
  }).map(u=>{
    const linked=rosterTeachers.filter(p=>String(p.authUserId||'')===String(u.id));
    const matches=linked.length?linked:rosterTeachers.filter(p=>_sgeNormTeacherName(p.nome)===_sgeNormTeacherName(u.nome));
    return {...u,nome:matches.length===1?matches[0].nome:u.nome};
  });

  if (!profs.length) {
    container.innerHTML = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  container.innerHTML = profs.map(prof => {
    const cn = prof.conselhoClasse || '';
    const ct = prof.conselhoTurmas || [];

    // Select de classe (1 única)
    const clsOpts = '<option value="">-- Nenhuma --</option>' +
      CLASSES_LIST.map(c => `<option value="${c}" ${cn === c ? 'selected' : ''}>${CLASSES_MAP[c]||c}</option>`).join('');

    // Checkboxes de turmas (máx 6) — grid 3×3
    const trmChecks = TURMAS.map(t => {
      const chk = ct.includes(t) ? 'checked' : '';
      return `<label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;padding:2px 6px;background:var(--bg1);border:1px solid var(--br);border-radius:5px;user-select:none">
        <input type="checkbox" class="juris-trm-chk" data-uid="${prof.id}" value="${t}" ${chk} style="width:13px;height:13px;cursor:pointer"> ${t}
      </label>`;
    }).join('');

    return `<div style="background:var(--bg2);border:1px solid var(--br);border-radius:10px;padding:12px 14px;margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">
        <div style="font-weight:700;font-size:13px;flex:1">🎓 ${prof.nome}</div>
        <span style="font-size:10px;color:var(--tx3)">${prof.email}</span>
      </div>
      <div style="display:grid;grid-template-columns:auto 1fr;gap:10px 16px;align-items:start">
        <div>
          <div style="font-size:11px;font-weight:600;color:var(--tx2);margin-bottom:5px">Classe</div>
          <select class="fc juris-cls-sel" data-uid="${prof.id}" style="font-size:12px;padding:5px 8px;min-width:140px">
            ${clsOpts}
          </select>
        </div>
        <div>
          <div style="font-size:11px;font-weight:600;color:var(--tx2);margin-bottom:5px">Turmas (máx. 6)
            <span id="juris-count-${prof.id}" style="font-size:10px;color:var(--tx3);margin-left:6px">${ct.length}/6</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:4px">${trmChecks}</div>
        </div>
      </div>
      <div id="juris-status-${prof.id}" style="font-size:10px;color:#22c55e;margin-top:6px;display:none">✅ Guardado</div>
    </div>`;
  }).join('');

  // Eventos: guardar automaticamente ao alterar, em tempo real na BD
  container.querySelectorAll('.juris-cls-sel').forEach(sel => {
    sel.addEventListener('change', () => _guardarJuriProf(sel.dataset.uid));
  });

  container.querySelectorAll('.juris-trm-chk').forEach(chk => {
    chk.addEventListener('change', () => {
      const uid = chk.dataset.uid;
      // Limitar a 6 turmas
      const checked = [...container.querySelectorAll(`.juris-trm-chk[data-uid="${uid}"]:checked`)];
      if (checked.length > 6) {
        chk.checked = false;
        toast('Máximo de 6 turmas por professor.', 'warning');
        return;
      }
      const countEl = document.getElementById('juris-count-' + uid);
      if (countEl) countEl.textContent = checked.length + '/6';
      _guardarJuriProf(uid);
    });
  });
}

async function _guardarJuriProf(uid) {
  const container = document.getElementById('controlo-juris-lista');
  if (!container) return;
  const clsSel = container.querySelector(`.juris-cls-sel[data-uid="${uid}"]`);
  const trmChks = [...container.querySelectorAll(`.juris-trm-chk[data-uid="${uid}"]:checked`)];
  const classe = clsSel ? clsSel.value : '';
  const turmas = trmChks.map(c => c.value);

  // Guardar no user object
  const user = await dbGet('users', uid);
  if (!user) return;
  user.conselhoClasse = classe;
  user.conselhoTurmas = turmas;
  user._updatedAt = Date.now();

  // Guardar imediatamente na BD (tempo real)
  if (SB && isOnline) {
    try {
      const { db, doc: _doc, setDoc, collection: _col } = SB;
      await setDoc(_doc(_col(db, 'users'), uid), user);
    } catch(e) {
      fbWrite('users', uid, user);
    }
  } else {
    fbWrite('users', uid, user);
  }
  await dbPut('users', user);

  // Flash de confirmação
  const statusEl = document.getElementById('juris-status-' + uid);
  if (statusEl) {
    statusEl.style.display = 'block';
    clearTimeout(statusEl._t);
    statusEl._t = setTimeout(() => { statusEl.style.display = 'none'; }, 2000);
  }
}

// Salvar todas as permissões
async function salvarControlo() {
  const btn = document.getElementById('btn-salvar-controlo');
  if (btn) { btn.disabled = true; btn.dataset.oldText = btn.textContent; btn.textContent = '⏳ A guardar...'; }
  try {
    if (!currentUser || currentUser.role !== 'admin') {
      (window.toast||function(){})('Apenas o administrador pode alterar o controlo de acessos.', 'error');
      return false;
    }

    const tabsAcesso = ALL_TABS.filter(t => {
      const el = document.querySelector(`.tab-acesso-cb[data-tab="${t}"]`);
      return !['users','definicoes'].includes(t) && el && el.checked && !el.disabled;
    });
    const tabsEdicao = ALL_TABS.filter(t => {
      const el = document.querySelector(`.tab-edicao-cb[data-tab="${t}"]`);
      return el && el.checked && !el.disabled;
    });
    const btns = ALL_BTNS.map(b => b.id).filter(id => {
      const el = document.querySelector(`.btn-cb[data-btn="${id}"]`);
      return el && el.checked;
    });
    const pautasVetadasAtivas = !!document.getElementById('controlo-pautas-vetadas')?.checked;
    const vetacaoFinanceiraAtiva = document.getElementById('btn-toggle-vetacao-financeira')?.dataset.active !== 'false';
    ['btn-print-pt-vetado','btn-gerar-pauta-xlsm-vetada'].forEach(id => {
      const index = btns.indexOf(id);
      if (pautasVetadasAtivas && index < 0) btns.push(id);
      if (!pautasVetadasAtivas && index >= 0) btns.splice(index, 1);
    });
    if (!tabsAcesso.includes('dashboard')) tabsAcesso.unshift('dashboard');

    const permissoes = {
      id: 'permissoes_professores',
      tabsAcesso,
      tabsEdicao: tabsEdicao.filter(t => tabsAcesso.includes(t)),
      btns,
      pautasNormaisAtivas: !!document.getElementById('controlo-pautas-normais')?.checked,
      pautasVetadasAtivas,
      vetacaoFinanceiraAtiva,
      updatedAt: new Date().toISOString(),
      _updatedAt: Date.now(),
      updatedBy: currentUser.id
    };

    // Usar o adaptador oficial do projecto (supabase-init.js), tal como
    // as restantes gravações do SGE. O adaptador converte o documento em
    // { id, data } e utiliza a sessão autenticada, respeitando o RLS.
    const sb = window._SB;
    const online = navigator.onLine !== false && !window.__SGE_OFFLINE_MODE;
    if (online && sb && sb.setDoc && sb.getDoc && sb.doc && sb.collection) {
      const ref = sb.doc(sb.collection(sb.db, 'config'), 'permissoes_professores');
      await sb.setDoc(ref, permissoes);

      // Ler novamente do servidor: só considerar guardado quando os dados
      // devolvidos coincidem com os que o administrador acabou de seleccionar.
      const confirmacao = await sb.getDoc(ref);
      if (!confirmacao || !confirmacao.exists || !confirmacao.exists()) {
        throw new Error('O Supabase não devolveu o registo de permissões depois da gravação.');
      }
      const gravado = confirmacao.data();
      const iguais = JSON.stringify(gravado.tabsAcesso || []) === JSON.stringify(permissoes.tabsAcesso) &&
        JSON.stringify(gravado.tabsEdicao || []) === JSON.stringify(permissoes.tabsEdicao) &&
        JSON.stringify(gravado.btns || []) === JSON.stringify(permissoes.btns || []) &&
        gravado.pautasNormaisAtivas === permissoes.pautasNormaisAtivas &&
        gravado.pautasVetadasAtivas === permissoes.pautasVetadasAtivas &&
        gravado.vetacaoFinanceiraAtiva === permissoes.vetacaoFinanceiraAtiva;
      if (!iguais) throw new Error('A confirmação do Supabase não corresponde às permissões seleccionadas.');

      setPermTabsAcesso(permissoes.tabsAcesso);
      setPermTabsEdicao(permissoes.tabsEdicao);
      setPermBtns(permissoes.btns);
      localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_normais'), String(permissoes.pautasNormaisAtivas));
      localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_vetadas'), String(permissoes.pautasVetadasAtivas));
      localStorage.setItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira'), String(permissoes.vetacaoFinanceiraAtiva));
      aplicarPermissoesParaProfessor();
      if (!window.__SGE_PERM_AUTO_SAVING) loadControlTab();
      (window.toast||function(){})('✅ Permissões guardadas e verificadas no Supabase.', 'success');
      return true;
    }

    // Sem ligação: persistir localmente e colocar na fila durável.
    if (window.SGESync && typeof window.SGESync.registarConfigPendente === 'function') {
      const aceite = window.SGESync.registarConfigPendente('config', 'permissoes_professores', permissoes);
      if (!aceite) throw new Error('Não foi possível guardar as permissões na fila local.');
      setPermTabsAcesso(permissoes.tabsAcesso);
      setPermTabsEdicao(permissoes.tabsEdicao);
      setPermBtns(permissoes.btns);
      localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_normais'), String(permissoes.pautasNormaisAtivas));
      localStorage.setItem(window._sgeProjectStorageKey('sge_adm_pautas_vetadas'), String(permissoes.pautasVetadasAtivas));
      localStorage.setItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira'), String(permissoes.vetacaoFinanceiraAtiva));
      aplicarPermissoesParaProfessor();
      if (!window.__SGE_PERM_AUTO_SAVING) loadControlTab();
      (window.toast||function(){})('💾 Permissões guardadas neste dispositivo. Serão enviadas ao Supabase quando a ligação regressar.', 'warning');
      return true;
    }
    throw new Error('Sem ligação ao Supabase e a fila local de sincronização não está disponível.');
  } catch (error) {
    console.error('[SGE] Falha ao guardar controlo de acessos:', error);
    (window.toast||function(){})('❌ Não foi possível guardar as permissões: ' + (error.message || error), 'error', 7000);
    return false;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = btn.dataset.oldText || '💾 Guardar Permissões'; delete btn.dataset.oldText; }
  }
}
// Configurar listener em tempo real
let _unsubPermissoesListener = null;
function setupPermissoesListener() {
  // O sge-sync.js já gere o listener de permissões com broadcast completo.
  // Esta função mantém o listener local como fallback caso o sge-sync.js não esteja carregado.
  if (!SB || !SB.db) return;
  if (_sbManualPaused || _isQuotaExcedida()) return;
  // O modo Local-First não mantém listeners remotos em segundo plano.
  if (window.SGESync) {
    console.log('[SGE] setupPermissoesListener: actualização reservada a ☁️ Sync.');
    return;
  }
  // Cancelar listener anterior se existir
  if (_unsubPermissoesListener) { try { _unsubPermissoesListener(); } catch(e) {} _unsubPermissoesListener = null; }
  
  try {
    const { db, doc, collection, onSnapshot } = SB;
    const permRef = doc(collection(db, 'config'), 'permissoes_professores');
    
    _unsubPermissoesListener = onSnapshot(permRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        console.log('🔄 Permissões atualizadas:', data);
        
        if (data.tabsAcesso) {
          localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_acesso'), JSON.stringify(data.tabsAcesso));
        }
        if (data.tabsEdicao) {
          localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_tabs_edicao'), JSON.stringify(data.tabsEdicao));
        }
        if (data.btns) {
          localStorage.setItem(window._sgeProjectStorageKey('sge_adm_permissoes_btns'), JSON.stringify(data.btns));
        }
        
        // Aplicar em tempo real a professores activos
        if (currentUser && currentUser.role === 'teacher') {
          aplicarPermissoesUI(data.tabsAcesso||[], data.tabsEdicao||[], data.btns||[]);
          if (typeof toast === 'function') toast('Permissões actualizadas pelo administrador.', 'info');
        }
        // Se for admin, atualizar a interface
        if (currentUser && currentUser.role === 'admin') {
          loadControlTab();
        }
        // Se for professor, aplicar novas permissões imediatamente
        if (currentUser && currentUser.role === 'teacher') {
          aplicarPermissoesParaProfessor();
          (window.toast||function(){})('🔄 Permissões actualizadas pelo administrador', 'info', 3000);
        }
      }
    }, (error) => {
      console.warn('Erro no listener de permissões:', error);
    });
    
    console.log('👂 Listener de permissões ativado');
  } catch(e) {
    console.warn('Erro no listener:', e);
  }
}

// (Funções de permissões consolidadas acima)

// Função melhorada para aplicar permissões ao professor
function aplicarPermissoesParaProfessor() {
  if (!_sgeIsTeacherUser(currentUser)) return;

  // Os módulos podem criar botões depois do início da sessão. Observá-los
  // garante que também recebem a permissão configurada, sem exigir recarga.
  // ATENÇÃO: o observador só pode alterar atributos/estilos. Se chamar esta função
  // completa (que reescreve listas), volta a disparar-se a si próprio e bloqueia o navegador.
  if (!window._sgeTeacherButtonObserver && typeof MutationObserver !== 'undefined' && document.body) {
    const seletor = 'button,input[type="button"],input[type="submit"],input[type="reset"],[role="button"]';
    let agendado = null;
    window._sgeTeacherButtonObserver = new MutationObserver(registos => {
      const haBotoesNovos = registos.some(registo => Array.from(registo.addedNodes).some(no =>
        no.nodeType === 1 && (no.matches(seletor) || !!no.querySelector(seletor))));
      if (!haBotoesNovos || agendado) return;
      agendado = setTimeout(() => {
        agendado = null;
        if (_sgeIsTeacherUser(currentUser)) _sgeAplicarPermissoesBotoes(getPermBtns());
      }, 100);
    });
    window._sgeTeacherButtonObserver.observe(document.body, { childList: true, subtree: true });
  }

  const permTabs = getPermTabsAcesso();
  const permBtns = getPermBtns();
  
  console.log('Aplicando permissões para professor:', { permTabs, permBtns });
  
  // 1. Esconder/mostrar abas na navegação lateral.
  document.querySelectorAll('.nav-btn[data-tab]').forEach(btn => {
    const tab = btn.dataset.tab;
    const permitido = !['controlo','historico','users','definicoes'].includes(tab) && _sgeTeacherCanAccessDirectorTab(tab);
    btn.style.display = permitido ? '' : 'none';
    btn.classList.toggle('disabled', !permitido);
  });

  // Esconder secções da navegação que ficaram sem qualquer aba acessível.
  document.querySelectorAll('.nav-section').forEach(section => {
    if (section.classList.contains('admin-only')) {
      section.style.display = 'none';
      return;
    }
    const children = [...section.querySelectorAll('.nav-btn[data-tab]')];
    section.style.display = children.some(btn => btn.style.display !== 'none') ? '' : 'none';
  });

  // Aplicar exactamente as mesmas permissões à barra inferior do telemóvel.
  document.querySelectorAll('#mobile-bottom-nav .mob-nav-btn[data-mob-tab]').forEach(btn => {
    const tab = btn.dataset.mobTab;
    if (tab === '__menu__') { btn.style.display = ''; return; }
    const permitido = _sgeTeacherCanAccessDirectorTab(tab);
    btn.style.display = permitido ? '' : 'none';
    btn.disabled = !permitido;
  });

  // Se a permissão foi retirada enquanto o professor estava nessa aba,
  // regressar ao painel principal sem deixar o conteúdo restrito visível.
  const activePane = document.querySelector('.tab-pane.active');
  const activeTab = activePane ? activePane.id.replace('tab-', '') : '';
  if (activeTab && activeTab !== 'dashboard' &&
      (!_sgeTeacherCanAccessDirectorTab(activeTab) || ['controlo','historico','users','definicoes'].includes(activeTab))) {
    if (typeof showTab === 'function') showTab('dashboard');
  }
  
  // 2 a 4. Botões
  _sgeAplicarPermissoesBotoes(permBtns);

  // Repopular selectores de classe com as classes atribuídas a este professor
  const clsSels = ['mp-cls','pt-cls','pg-cls','cn-cls','bol-cls','ter-cls','cert-cls','cart-cls','est-cls','al-cls','da-cls','cf-cls','pst-cls','pl-cls'];
  clsSels.forEach(id => popClasses(id, ['al-cls','da-cls','cart-cls','est-cls','cf-cls'].includes(id)));
  _sgeRefreshDirectorFilters();
  popDiscs('mp-dis');
  // Espelhar imediatamente as permissões na gaveta móvel já criada.
  if (typeof atualizarVisibilidadeSecoesNav === 'function') atualizarVisibilidadeSecoesNav();
}

// Botões sem os quais o professor não consegue entrar, sair, sincronizar ou navegar.
// A navegação é controlada pelas permissões das abas, não pela lista de botões.
function _sgeBotaoEssencial(el) {
  // Controlos de navegação, instalação, actualização e sincronização são
  // infraestrutura da aplicação, não acções configuráveis de cada professor.
  // catalogarBotoesConfiguraveis() também os encontra quando são criados
  // depois do login; sem esta exclusão seriam ocultados/desactivados pelo
  // catálogo de permissões que só contém os botões de negócio.
  return [
    'btn-login','btn-forgot-pw','logout-btn','btn-sync-cloud',
    'sge-invite-save','sge-invite-cancel',
    'sge-mob-menu-btn','sge-mob-install-btn','sge-mob-refresh-btn',
    'sge-mobile-sync-btn','sge-mob-logout-btn','sge-desktop-refresh-btn',
    'sge-pwa-install-btn','sge-pwa-dismiss-btn'
  ].includes(el.id) ||
    el.matches('.nav-btn,.mob-nav-btn,.msid-item,.mo-close,#sge-connection-status-close');
}

function _sgeAplicarPermissoesBotoes(permBtns) {
  ALL_BTNS.forEach(b => {
    const el = document.getElementById(b.id);
    if (!el || _sgeBotaoEssencial(el)) return;
    const permitido = permBtns.includes(b.id) || (b.id === 'btn-exp-excel-ter-all' && permBtns.includes('btn-exp-excel-ter'));
    el.style.display = permitido ? '' : 'none';
    el.disabled = !permitido;
    el.title = permitido ? '' : 'Acesso restrito pelo administrador';
    el.style.opacity = permitido ? '' : '0.4';
    el.style.cursor = permitido ? '' : 'not-allowed';
    el.style.pointerEvents = permitido ? '' : 'none';
  });
  
  const pautasNormaisAtivas = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_pautas_normais')) !== 'false';
  const pautasVetadasAtivas = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_pautas_vetadas')) === 'true';
  ['btn-print-pt','btn-print-all-pt','btn-exp-excel-pt','btn-gerar-pauta-xlsm','btn-exp-excel-pg','btn-print-pg','btn-pg-pdf','btn-pg-pdf-all'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !pautasNormaisAtivas) { el.style.display = 'none'; el.disabled = true; el.title = 'Pautas normais desactivadas pelo Administrador VIP'; }
  });
  if (pautasNormaisAtivas) ['btn-pg-pdf','btn-pg-pdf-all'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.style.display = ''; el.disabled = false; el.title = ''; }
  });
  ['btn-print-pt-vetado','btn-gerar-pauta-xlsm-vetada'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !pautasVetadasAtivas) { el.style.display = 'none'; el.disabled = true; el.title = 'Pautas vetadas desactivadas pelo Administrador VIP'; }
  });
  const triVetada = document.getElementById('pg-vetado-tri');
  if (triVetada) triVetada.style.display = pautasVetadasAtivas ? '' : 'none';

  // 3. Bloquear botões específicos no dashboard
  const btnConcluirAno = document.getElementById('btn-concluir-ano');
  if (btnConcluirAno) btnConcluirAno.style.display = permBtns.includes('btn-concluir-ano') ? '' : 'none';

  const btnAnosAnt = document.getElementById('btn-anos-ant');
  if (btnAnosAnt) btnAnosAnt.style.display = permBtns.includes('btn-anos-ant') ? '' : 'none';

  // O atalho para Definições permanece exclusivo dos administradores.
  const btnGotoDef = document.getElementById('btn-goto-def');
  if (btnGotoDef) btnGotoDef.style.display = 'none';
  
  // 4. Bloquear botões de backup/sync/print
  const btnBackup = document.getElementById('btn-backup');
  if (btnBackup) {
    if (!permBtns.includes('btn-backup')) {
      btnBackup.disabled = true;
      btnBackup.style.opacity = '0.5';
      btnBackup.style.pointerEvents = 'none';
    }
  }
  
  const btnSyncCloud = document.getElementById('btn-sync-cloud');
  // O Sync é uma operação de leitura autorizada por RLS para professores:
  // não pode ficar dependente da lista de botões de edição configurada pelo admin.
  if (btnSyncCloud && !(currentUser && currentUser.role === 'teacher') &&
      !permBtns.includes('btn-sync-cloud')) {
    btnSyncCloud.disabled = true;
    btnSyncCloud.style.opacity = '0.5';
    btnSyncCloud.style.pointerEvents = 'none';
  }
  
  document.querySelectorAll('[id^="btn-print"]').forEach(btn => {
    if (!permBtns.includes(btn.id)) {
      btn.disabled = true;
      btn.style.opacity = '0.5';
      btn.style.pointerEvents = 'none';
    }
  });
}

// ── LIMPEZA DE DADOS ──────────────────────────────────────────────────────

async function confirmarLimpeza(mensagem) {
  return new Promise(resolve => {
    const r = window.confirm(mensagem + '\n\nEsta acção NÃO pode ser desfeita!');
    resolve(r);
  });
}

async function limparIDBStore(store) {
  return new Promise((res, rej) => {
    const t = DB.transaction(store, 'readwrite');
    const r = t.objectStore(store).clear();
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}

// Gestão de base de dados e limpeza central: instalação dedicada a uma escola.
// Mantêm-se apenas stubs compatíveis com chamadas antigas; não há troca de projectos.
async function abrirModalLimpeza() {
  if (typeof window.toast === 'function') window.toast('A limpeza de dados deve ser feita por um administrador autorizado.', 'info');
}
async function acaoClearLocal() { return; }
async function acaoClearSupabase() { return; }
function abrirResetSistema() {
  if (typeof window.toast === 'function') window.toast('A base de dados desta escola é fixa; a opção de reset foi removida.', 'info');
}
function _resetConfirmacao() { abrirResetSistema(); }
async function _executarResetTotal() { abrirResetSistema(); }
function _perguntarRecomecar() { abrirResetSistema(); }
function _escolherBaseDados() {
  if (typeof window.toast === 'function') window.toast('Esta instalação utiliza uma única base de dados Supabase.', 'info');
}
function _inserirBaseDadosPersonalizada() { _escolherBaseDados(); }
function _aplicarBaseDados() { _escolherBaseDados(); }
function _actualizarLabelBDActiva() {
  const el = document.getElementById('bd-activa-label');
  const project = document.getElementById('bd-activa-project');
  if (el) el.textContent = 'Supabase — base de dados exclusiva da escola';
  if (project) project.textContent = (window._SB && window._SB._schoolId) || (window._SGE_ACTIVE_CFG && window._SGE_ACTIVE_CFG.projectId) || 'Projecto Supabase';
}
function _quotaOpsToday() { return 0; }
// Compatibilidade com chamadas antigas: a instalação actual não contabiliza quota no cliente.
function _quotaAddOps(_quantidade) { return 0; }
function _actualizarBarraQuota() { return; }
function bindClearButtons() {
  const reset = document.getElementById('btn-reset-sistema');
  if (reset) reset.remove();
  _atualizarStatusAutoSync();
}
// ── ANOS LECTIVOS ANTERIORES (HISTÓRICO CENTRAL — CONSULTA) ───────────────

let _anoDetalheAtual = null;
let _alunosAnoDetalhe = [];
let _notasAnoDetalhe  = [];

async function abrirConsultaAnos() {
  if (!currentUser || currentUser.role !== 'admin') {
    (window.toast||function(){})('Apenas administradores podem consultar anos anteriores.','error'); return;
  }
  if (!window.AcademicHistory || typeof window.AcademicHistory.listSchoolYears !== 'function') {
    throw new Error('O Histórico Escolar central ainda não está disponível. Actualize a página e tente novamente.');
  }
  let years;
  try {
    years = await window.AcademicHistory.listSchoolYears();
  } catch (error) {
    (window.toast||function(){})('Não foi possível consultar o Histórico Escolar central: '+(error.message||String(error)),'error');
    return;
  }
  const anos = years.map(item=>item.year);
  const anteriores = anos.filter(a => a !== S.ano);

  let html = '';
  if (!anteriores.length) {
    html = '<div class="empty" style="padding:30px"><div class="empty-ico">📅</div><h3>Sem anos anteriores registados</h3></div>';
  } else {
    html = anteriores.map(ano => {
      const count = years.find(item=>item.year===ano)?.count || 0;
      return `<div class="card mb" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px">
        <div>
          <strong>${ano}</strong>
          <span style="color:var(--tx2);font-size:12px;margin-left:8px">· ${count} alunos</span>
        </div>
        <button class="btn btn-p btn-sm btn-abrir-ano" data-ano="${ano}">📂 Consultar</button>
      </div>`;
    }).join('');
  }

  // Mostrar também o ano actual para poder voltar
  html += `<div class="card" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-color:var(--ac)">
    <div><strong>${S.ano}</strong> <span class="badge b-ok" style="margin-left:6px">Activo</span></div>
    <button class="btn btn-g btn-sm" id="btn-fechar-anos">✅ Já está no ano actual</button>
  </div>`;

  const body = document.getElementById('mo-anos-body');
  body.innerHTML = html;

  // Event listeners em vez de onclick inline
  body.querySelectorAll('.btn-abrir-ano').forEach(btn => {
    btn.addEventListener('click', () => abrirAnoDetalhe(btn.dataset.ano));
  });
  const btnFechar = body.querySelector('#btn-fechar-anos');
  if (btnFechar) btnFechar.addEventListener('click', () => closeMo('mo-anos'));

  openMo('mo-anos');
}

async function abrirAnoDetalhe(ano) {
  _anoDetalheAtual = ano;
  document.getElementById('mo-ano-detalhe-title').textContent = '📁 Ano Lectivo: ' + ano;
  document.getElementById('mo-ano-detalhe-body').innerHTML = '<div style="padding:20px;text-align:center;color:var(--tx2)">⏳ A carregar dados...</div>';
  openMo('mo-ano-detalhe');

  if (!window.AcademicHistory || typeof window.AcademicHistory.getYearData !== 'function') {
    throw new Error('O Histórico Escolar central ainda não está disponível. Actualize a página e tente novamente.');
  }
  let archived;
  try {
    archived = await window.AcademicHistory.getYearData(ano);
  } catch (error) {
    const body = document.getElementById('mo-ano-detalhe-body');
    if (body) body.innerHTML = '<div class="empty"><div class="empty-ico">⚠️</div><h3>Não foi possível carregar o arquivo</h3><p>'+escHTML(error.message||String(error))+'</p></div>';
    (window.toast||function(){})('Não foi possível consultar o ano arquivado.','error');
    return;
  }
  const todasNotas = archived.notes || [];
  _alunosAnoDetalhe = archived.students || [];
  window._alunosAnoDetalhe = _alunosAnoDetalhe;
  _notasAnoDetalhe = todasNotas;
  window._notasAnoDetalhe = _notasAnoDetalhe;

  // Os registos do Histórico Escolar central são imutáveis nesta vista.
  // Correcções devem passar pela importação de substituição auditada.
  const isVipUser = false;
  const btnSalvar = document.getElementById('btn-ano-detalhe-salvar');
  const btnVoltar = document.getElementById('btn-ano-voltar-actual');
  const btnTermo  = document.getElementById('btn-ano-detalhe-termo');
  if (btnSalvar) btnSalvar.style.display = 'none';
  if (btnVoltar) btnVoltar.style.display = 'none';
  if (btnTermo)  { btnTermo.style.display = 'inline-flex'; btnTermo.onclick = () => imprimirTermoAnoAnt(ano); }

  let html = `<div class="alert a-in" style="margin-bottom:12px">
    📊 <strong>${_alunosAnoDetalhe.length}</strong> alunos · <strong>${_notasAnoDetalhe.length}</strong> registos de notas
    <div style="font-size:11px;margin-top:4px">Arquivo central em modo de consulta. Correcções são efectuadas por reimportação auditada.</div>
  </div>`;

  html += `<div style="overflow-y:auto;max-height:420px">
    <table style="width:100%;font-size:12px;border-collapse:collapse">
      <thead><tr style="background:var(--bg2)">
        <th style="padding:6px 8px;text-align:left;position:sticky;top:0;background:var(--bg2);z-index:2">Nº</th>
        <th style="padding:6px 8px;text-align:left;position:sticky;top:0;background:var(--bg2);z-index:2">Nome</th>
        <th style="padding:6px 8px;text-align:left;position:sticky;top:0;background:var(--bg2);z-index:2">Classe</th>
        <th style="padding:6px 8px;text-align:left;position:sticky;top:0;background:var(--bg2);z-index:2">Turma</th>
        <th style="padding:6px 8px;text-align:left;position:sticky;top:0;background:var(--bg2);z-index:2">Período</th>
        <th style="padding:6px 8px;text-align:left;position:sticky;top:0;background:var(--bg2);z-index:2">Situação</th>
        <th style="padding:6px 8px;text-align:center;position:sticky;top:0;background:var(--bg2);z-index:2">Acções</th>
      </tr></thead>
      <tbody>`;

  for (let i = 0; i < _alunosAnoDetalhe.length; i++) {
    const a = _alunosAnoDetalhe[i];
    const sit = a._historicoCentral
      ? _sgeHistoricStatusLabel(a._historicoStatus,a.classe)
      : await calcSit(a, todasNotas, ano);
    const sitColor = (sit.includes('Não') || sit === 'Desistido/a') ? '#ef4444' : '#22c55e';
    html += `<tr style="border-bottom:1px solid var(--br)">
      <td style="padding:6px 8px">${i+1}</td>
      <td style="padding:6px 8px;font-weight:600">${a.nome||''}</td>
      <td style="padding:6px 8px">${a.classe||''}</td>
      <td style="padding:6px 8px">${a.turma||''}</td>
      <td style="padding:6px 8px">${a.periodo||''}</td>
      <td style="padding:6px 8px;font-size:11px;font-weight:700;color:${sitColor}">${sit}</td>
      <td style="padding:6px 8px;text-align:center">
        <button class="btn btn-s btn-xs btn-termo-aluno-ant" data-id="${a.id}" title="Ver Termo de Frequência" style="background:linear-gradient(135deg,#0ea5e9,#0369a1);color:#fff;border:none;font-size:10px;padding:2px 6px">📜 Termo</button>
        ${isVipUser ? `<button class="btn btn-p btn-xs btn-editar-aluno-ant" data-id="${a.id}" title="Editar dados e notas" style="margin-left:2px">✏️</button>` : ''}
      </td>
    </tr>`;
  }
  html += '</tbody></table></div>';

  const detalheBody = document.getElementById('mo-ano-detalhe-body');
  detalheBody.innerHTML = html;

  // Wire Termo buttons (all users)
  detalheBody.querySelectorAll('.btn-termo-aluno-ant').forEach(btn => {
    btn.addEventListener('click', () => imprimirTermoUnicoAnoAnt(btn.dataset.id, ano));
  });
  if (isVipUser) {
    detalheBody.querySelectorAll('.btn-editar-aluno-ant').forEach(btn => {
      btn.addEventListener('click', () => editarAlunoAnoAnt(btn.dataset.id));
    });
  }
}

async function imprimirTermoUnicoAnoAnt(alunoId, ano) {
  const _alunosAnt = window._alunosAnoDetalhe || [];
  const a = _alunosAnt.find(x => x.id === alunoId);
  if (!a) { (window.toast||function(){})('Aluno não encontrado.','error'); return; }

  if (!a._academicStudentId || !window.AcademicHistory?.getStudentHistoryByAcademicId) {
    throw new Error('A identidade histórica permanente deste aluno não está disponível para emitir o Termo.');
  }
  const studentHistory = await window.AcademicHistory.getStudentHistoryByAcademicId(a._academicStudentId);
  const todasNotas = studentHistory.notes || [];
  const todosAlunos = studentHistory.students || [];
  const Sv = window.S || {};
  const tf = (Sv.docTipografias && Sv.docTipografias['termo']) || {};
  const docFF = tf.fontFamily || "'Times New Roman', Times, serif";
  const docFS = tf.fontSize   || '8.5px';
  const mg    = Sv.margens    || { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };

  // Determinar ordem de classes igual ao loadTer
  const isNoite = a.periodo === 'Noite';
  const clsOrdem = isNoite ? ['EJA1','EJA2'] : ['7','8','9'];
  const idxClsAtual = clsOrdem.indexOf(a.classe);
  const dd = (window.discs||function(){return []})(a);

  const getN = window.getN || function(){ return {mt1:null,mt2:null,mt3:null,mac1:null,npt1:null,mac2:null,npt2:null,mac3:null,npt3:null}; };
  const calcMFD = window.calcMFD || function(){ return null; };
  const cls_fn = window.cls || function(c){ return c+'ª'; };
  const gerarCab_fn = window.gerarCab || function(){ return ''; };

  // Número de ordem na turma
  const turmaAlunos = window.sgeOrdenarAlunosPorLista(todosAlunos.filter(x => x.anoLectivo===ano && x.classe===a.classe && x.turma===a.turma));
  const nOrdemAtual = turmaAlunos.findIndex(x=>x.id===a.id)+1;

  // Build columns (same logic as loadTer)
  let colsHtml = '';
  for (let ci = 0; ci < clsOrdem.length; ci++) {
    const cl = clsOrdem[ci];
    const eColFutura = ci > idxClsAtual;
    let aHist = null;
    if (!eColFutura) {
      if (ci === idxClsAtual) {
        aHist = a;
      } else {
        const anteriores = todosAlunos.filter(x =>
          x._academicStudentId===a._academicStudentId && x.classe===cl && String(x.anoLectivo)<String(ano)
        );
        anteriores.sort((x,y)=>{
          const aprovado=v=>v._historicoStatus==='aprovado'?1:0;
          return aprovado(y)-aprovado(x) ||
            String(y.anoLectivo).localeCompare(String(x.anoLectivo)) ||
            Number(y._historicoEnrollment?.attempt_number||0)-Number(x._historicoEnrollment?.attempt_number||0);
        });
        aHist = anteriores[0] || null;
      }
    }
    const titulo = isNoite ? (ci===0?'1º Ano EJA':'2º Ano EJA') : (cl+'ª Classe');
    let nOrdem='--', anoH='---', trm='--';
    if (aHist) {
      anoH = aHist.anoLectivo || ano;
      trm  = aHist.turma;
      if (!anoH || anoH === '---') throw new Error('Termo de Frequência cancelado: o registo histórico não identifica o ano lectivo.');
      if (!aHist._historicoCentral) await _sgeExigirDecisoesConselhoActualizadas(anoH);
      const tAlunos = window.sgeOrdenarAlunosPorLista(todosAlunos.filter(x=>x.anoLectivo===anoH && x.classe===cl && x.turma===aHist.turma));
      const pos = tAlunos.findIndex(x=>x.id===aHist.id);
      nOrdem = aHist._historicoCentral ? String(aHist.ordem||'--') : (pos>=0 ? String(pos+1) : '--');
    }
    let lns='';
    dd.forEach(d => {
      const n = aHist ? getN(todasNotas, aHist.id, d, anoH) : {mt1:null,mt2:null,mt3:null};
      const mfdBase = aHist?._historicoCentral ? (n._historicMFD??null) : calcMFD(n.mt1,n.mt2,n.mt3);
      const mfd = aHist?._historicoCentral ? mfdBase
        : (aHist ? _sgeNotaFinalOficial(aHist,d,n,anoH,mfdBase,aHist.classe==='9'||aHist.classe==='EJA2') : mfdBase);
      const neg = mfd!==null && Math.round(mfd)<10;
      const fmt = v => v!==null ? parseFloat(v).toFixed(1) : '--';
      lns += '<tr style="border-bottom:1px solid #e5e7eb">'
        +'<td style="padding:1px 3px;font-size:'+docFS+';color:#111">'+d.slice(0,15)+'</td>'
        +'<td style="text-align:center;padding:1px;font-size:'+docFS+';color:#555">'+fmt(n.mt1)+'</td>'
        +'<td style="text-align:center;padding:1px;font-size:'+docFS+';color:#555">'+fmt(n.mt2)+'</td>'
        +'<td style="text-align:center;padding:1px;font-size:'+docFS+';color:#555">'+fmt(n.mt3)+'</td>'
        +'<td style="text-align:center;padding:1px;font-size:9px;font-weight:bold;color:'+(neg?'#dc2626':'#1d4ed8')+'">'+(mfd!=null?Math.round(mfd):'--')+'</td>'
        +'</tr>';
    });

    // Situação final para esta coluna
    let sitTxt = '', sitColor = '#111';
    if (aHist && !eColFutura) {
      if (aHist._historicoCentral) {
        sitTxt = _sgeHistoricStatusLabel(aHist._historicoStatus,aHist.classe);
        sitColor = (sitTxt.includes('Não') || sitTxt==='Desistente') ? '#dc2626' : '#15803d';
      } else {
        const mfds = dd.map(d => { const n=getN(todasNotas,aHist.id,d,anoH); const mfd=calcMFD(n.mt1,n.mt2,n.mt3); return _sgeNotaFinalOficial(aHist,d,n,anoH,mfd,aHist.classe==='9'||aHist.classe==='EJA2'); });
        const semNota = mfds.filter(v=>v===null).length;
        const negCnt  = mfds.filter(v=>v!==null&&v<10).length;
        if (semNota>=5) { sitTxt='Desistido/a'; sitColor='#dc2626'; }
        else if (negCnt>0) { sitTxt=(cl==='9'||cl==='EJA2')?'Não Apto/a':'Não Transita'; sitColor='#dc2626'; }
        else { sitTxt=(cl==='9'||cl==='EJA2')?'Apto/a':'Transita'; sitColor='#15803d'; }
      }
    }

    const bgHeader = eColFutura ? '#f3f4f6' : (ci===idxClsAtual ? '#dbeafe' : '#e0f2fe');
    const colW = clsOrdem.length===2 ? '48%' : '32%';
    colsHtml += '<div style="width:'+colW+';border:1.5px solid #ccc;border-radius:4px;overflow:hidden;font-family:'+docFF+'">';
    colsHtml += '<div style="background:'+bgHeader+';padding:3px 5px;border-bottom:1px solid #ccc;">';
    colsHtml += '<div style="font-size:9px;font-weight:bold;color:#111">'+titulo+'</div>';
    if (!eColFutura && aHist) {
      colsHtml += '<div style="font-size:7.5px;color:#555">Ano: '+anoH+' · Turma '+trm+' · Nº '+nOrdem+'</div>';
    } else {
      colsHtml += '<div style="font-size:7.5px;color:#aaa">—</div>';
    }
    colsHtml += '</div>';
    colsHtml += '<table style="width:100%;border-collapse:collapse">';
    colsHtml += '<thead><tr style="background:#f9fafb"><th style="text-align:left;padding:1px 3px;font-size:7.5px">Disciplina</th>'
      +'<th style="text-align:center;font-size:7.5px">1ºT</th><th style="text-align:center;font-size:7.5px">2ºT</th>'
      +'<th style="text-align:center;font-size:7.5px">3ºT</th><th style="text-align:center;font-size:7.5px">MFD</th></tr></thead>';
    colsHtml += '<tbody>'+lns+'</tbody>';
    colsHtml += '</table>';
    if (sitTxt) colsHtml += '<div style="padding:2px 5px;font-size:8px;font-weight:bold;color:'+sitColor+'">'+sitTxt+'</div>';
    colsHtml += '</div>';
  }

  // Dados pessoais
  let dnascFmt = '___/___/______';
  if (a.dnasc) { const p=a.dnasc.split('-'); dnascFmt = p.length===3?p[2]+'/'+p[1]+'/'+p[0]:a.dnasc; }
  const dt_dir = (Sv.directores||[]).find(x=>x.classe===a.classe && x.turma===a.turma);
  const dtNome = dt_dir ? dt_dir.nome : '______________________';

  const cab = gerarCab_fn(false,'termo', { classe:a.classe, turma:a.turma||'', periodo:a.periodo||'', sala:dt_dir&&dt_dir.sala?dt_dir.sala:'', dirTurma:dtNome!=='______________________'?dtNome:'' });

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>Termo de Frequência — ${a.nome} — ${ano}</title>
    <style>
      @page { margin:${mg.top||'10mm'} ${mg.right||'10mm'} ${mg.bot||'10mm'} ${mg.left||'10mm'} }
      body { margin:0; background:white; font-family:${docFF}; color:#111; }
      @media print { .no-print { display:none !important } }
    </style>
  </head><body>
    <div style="padding:12px 16px;color:#111">
      ${cab}
      <div style="text-align:center;font-size:13px;font-weight:bold;margin:8px 0 3px;letter-spacing:1px">TERMO DE FREQUÊNCIA</div>
      <div style="text-align:center;font-size:10px;margin-bottom:8px">Ano Lectivo consultado: <strong>${ano}</strong></div>
      <div style="border:1px solid #ccc;border-radius:4px;padding:8px 10px;margin-bottom:8px;font-size:${docFS};line-height:1.9">
        <div style="display:flex;flex-wrap:wrap;gap:0 20px">
          <span><strong>Nome:</strong> ${a.nome||''}</span>
          <span><strong>Classe:</strong> ${a.classe||''}</span>
          <span><strong>Turma:</strong> ${a.turma||''}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:0 20px">
          <span><strong>Nasc.:</strong> ${dnascFmt}</span>
          <span><strong>Sexo:</strong> ${a.sexo||''}</span>
          <span><strong>Período:</strong> ${a.periodo||''}</span>
          <span><strong>Processo:</strong> ${a.processo||''}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:0 20px">
          <span><strong>Pai:</strong> ${a.pai||'___________________'}</span>
          <span><strong>Mãe:</strong> ${a.mae||'___________________'}</span>
        </div>
      </div>
      <div style="display:flex;gap:8px;justify-content:space-between;margin-bottom:10px">${colsHtml}</div>
      <div style="display:flex;justify-content:space-between;margin-top:16px;padding-top:8px;border-top:1px solid #ccc">
        <div style="text-align:center">
          <div style="font-size:9px;margin-bottom:24px;color:#555">O/A Director(a) de Turma</div>
          <div style="border-top:1px solid #333;width:180px;padding-top:2px;font-size:9px">${dtNome}</div>
        </div>
        <div style="text-align:center">
          <div style="font-size:9px;margin-bottom:24px;color:#555">O/A Director(a)</div>
          <div style="border-top:1px solid #333;width:180px;padding-top:2px;font-size:9px">${Sv.dir||'____________________'}</div>
        </div>
      </div>
    </div>
    <div class="no-print" style="text-align:center;padding:14px;background:#f5f5f5">
      <button onclick="window.print()" style="padding:10px 24px;font-size:14px;background:#1d4ed8;color:white;border:none;border-radius:6px;cursor:pointer">🖨️ Imprimir / Guardar PDF</button>
      <button onclick="window.close()" style="margin-left:10px;padding:10px 18px;font-size:14px;border:1px solid #ccc;border-radius:6px;cursor:pointer;background:#fff">✕ Fechar</button>
    </div>
  </body></html>`;

  const win = window.open('','_blank','width=1000,height=750');
  if (win) { win.document.write(html); win.document.close(); }
}

async function imprimirTermoAnoAnt(ano) {
  // A emissão oficial exige confirmação remota das decisões do Conselho de Notas.
  if (typeof window._sgeExigirDecisoesConselhoActualizadas !== 'function') {
    throw new Error('Não foi possível validar as decisões oficiais do Conselho no servidor.');
  }
  await window._sgeExigirDecisoesConselhoActualizadas(ano);
  // Abre uma janela de impressão com o Termo de Frequência do ano lectivo consultado
  if (!_alunosAnoDetalhe || !_alunosAnoDetalhe.length) {
    (window.toast||function(){})('Nenhum dado carregado para este ano.','warning'); return;
  }
  // As classificações e decisões dos anos arquivados já estão fotografadas no Histórico Escolar.
  const todasNotas = _notasAnoDetalhe || [];
  const Sv = window.S || {};
  const tf = (Sv.docTipografias && Sv.docTipografias['termo']) || {};
  const docFF = tf.fontFamily || "'Times New Roman', Times, serif";
  const docFS = tf.fontSize   || '11px';
  // cab gerado por aluno dentro do loop (para infoObj correcto)

  // Gerar o mesmo HTML do Termo de Frequência mas para os alunos do ano anterior
  let termoHtml = '';
  for (const a of _alunosAnoDetalhe) {
    const dd = (window.discs||function(){return []})(a);
    const notas = _notasAnoDetalhe || todasNotas.filter(n => n.anoLectivo === ano);
    const sit = a._historicoCentral
      ? _sgeHistoricStatusLabel(a._historicoStatus,a.classe)
      : await (window.calcSit||async function(){return "?"})(a, todasNotas, ano);
    const sitColor = (sit.includes('Não') || sit === 'Desistido/a') ? '#dc2626' : '#15803d';

    let discRows = '';
    dd.forEach(disc => {
      const n = (window.getN||function(){return {mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null}})(todasNotas, a.id, disc, ano);
      const mfdBase = a._historicoCentral ? (n._historicMFD??null) : calcMFD(n.mt1,n.mt2,n.mt3);
      const mfd = a._historicoCentral ? mfdBase
        : _sgeNotaFinalOficial(a,disc,n,ano,mfdBase,a.classe==='9'||a.classe==='EJA2');
      const neg = mfd !== null && mfd < 10;
      const fmt = v => v !== null ? parseFloat(v).toFixed(2) : '--';
      discRows += `<tr>
        <td style="border:1px solid #999;padding:2px 4px;font-size:${docFS}">${disc}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.mac1)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.npt1)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.mt1)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.mac2)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.npt2)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.mt2)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.mac3)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.npt3)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS}">${fmt(n.mt3)}</td>
        <td style="border:1px solid #999;padding:2px 4px;text-align:center;font-size:${docFS};font-weight:700;color:${neg?'#dc2626':'#15803d'}">${mfd !== null && mfd !== undefined && Number.isFinite(Number(mfd)) ? String(Math.round(Number(mfd))) : '--'}</td>
      </tr>`;
    });

    const anoAntLabel = ano || a.anoLectivo || '___';
    const dt = (Sv.directores||[]).find(x=>x.classe===a.classe && x.turma===a.turma);
    const dtNome = dt ? dt.nome : '______________________';
    let dnascFmt = '___/___/______';
    if (a.dnasc) { const p = a.dnasc.split('-'); dnascFmt = p.length===3 ? p[2]+'/'+p[1]+'/'+p[0] : a.dnasc; }
    const cab = (window.gerarCab||function(){return ''})(false,'termo', { classe:a.classe, turma:a.turma||'', periodo:a.periodo||'', sala:dt&&dt.sala||'', dirTurma:dt&&dt.nome||'' });

    termoHtml += `
      <div style="page-break-after:always;font-family:${docFF};background:white;color:#111;padding:18px 22px">
        ${cab}
        <div style="text-align:center;font-size:14px;font-weight:bold;margin:10px 0 4px">TERMO DE FREQUÊNCIA</div>
        <div style="text-align:center;font-size:12px;margin-bottom:10px">Ano Lectivo: <strong>${anoAntLabel}</strong></div>
        <table style="width:100%;border-collapse:collapse;font-size:${docFS};margin-bottom:8px">
          <tr>
            <td style="padding:3px;width:50%"><strong>Nome:</strong> ${a.nome||''}</td>
            <td style="padding:3px;width:25%"><strong>Classe:</strong> ${a.classe||''}</td>
            <td style="padding:3px;width:25%"><strong>Turma:</strong> ${a.turma||''}</td>
          </tr>
          <tr>
            <td style="padding:3px"><strong>Nascido(a):</strong> ${dnascFmt}</td>
            <td style="padding:3px"><strong>Sexo:</strong> ${a.sexo||''}</td>
            <td style="padding:3px"><strong>Período:</strong> ${a.periodo||''}</td>
          </tr>
        </table>
        <table style="width:100%;border-collapse:collapse;margin-bottom:8px">
          <thead>
            <tr style="background:#dde">
              <th style="border:1px solid #999;padding:3px 4px;font-size:${docFS};text-align:left" rowspan="2">Disciplina</th>
              <th style="border:1px solid #999;padding:3px 4px;font-size:${docFS};text-align:center" colspan="3">1º Trimestre</th>
              <th style="border:1px solid #999;padding:3px 4px;font-size:${docFS};text-align:center" colspan="3">2º Trimestre</th>
              <th style="border:1px solid #999;padding:3px 4px;font-size:${docFS};text-align:center" colspan="3">3º Trimestre</th>
              <th style="border:1px solid #999;padding:3px 4px;font-size:${docFS};text-align:center" rowspan="2">MFD</th>
            </tr>
            <tr style="background:#dde">
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">MAC</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">NPT</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">MT</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">MAC</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">NPT</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">MT</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">MAC</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">NPT</th>
              <th style="border:1px solid #999;padding:2px;font-size:${docFS};text-align:center">MT</th>
            </tr>
          </thead>
          <tbody>${discRows}</tbody>
        </table>
        <div style="font-size:${docFS};margin-bottom:16px">
          <strong>Situação Final:</strong> <span style="font-weight:bold;color:${sitColor}">${sit}</span>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:20px">
          <div style="text-align:center">
            <div style="font-size:10px;margin-bottom:28px">O/A Director(a) de Turma</div>
            <div style="border-top:1px solid #333;width:180px;padding-top:3px;font-size:10px">${dtNome}</div>
          </div>
          <div style="text-align:center">
            <div style="font-size:10px;margin-bottom:28px">O/A Director(a)</div>
            <div style="border-top:1px solid #333;width:180px;padding-top:3px;font-size:10px">${Sv.dir||'____________________'}</div>
          </div>
        </div>
      </div>`;
  }

  const mg = Sv.margens || { top:'10mm', bot:'10mm', left:'10mm', right:'10mm' };
  const win = window.open('','_blank','width=900,height=700');
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Termos de Frequência — ${ano}</title>
    <style>@page{margin:${mg.top||'10mm'} ${mg.right||'10mm'} ${mg.bot||'10mm'} ${mg.left||'10mm'}}body{margin:0;background:white}@media print{.no-print{display:none!important}}</style>
    </head><body>${termoHtml}
    <div class="no-print" style="text-align:center;padding:16px"><button onclick="window.print()" style="padding:10px 24px;font-size:14px;cursor:pointer">🖨️ Imprimir</button></div>
    </body></html>`);
  win.document.close();
}

async function editarAlunoAnoAnt(alunoId) {
  const aluno = _alunosAnoDetalhe.find(a => a.id === alunoId);
  if (!aluno) return;

  const todasNotas = await getAllNotasAno(); // OPT-5
  const dd = discs(aluno);

  // Construir linhas de notas editáveis
  let notasHtml = '';
  dd.forEach(disc => {
    const n = getN(todasNotas, aluno.id, disc, _anoDetalheAtual);
    const f = (campo, val) => `<input type="number" min="0" max="20" step="0.01"
      style="width:52px;padding:3px 4px;background:var(--inp);border:1px solid var(--br);border-radius:4px;color:var(--tx);font-size:11px;text-align:center"
      data-disc="${disc}" data-campo="${campo}" value="${val !== null ? val : ''}">`;
    const mfd = calcMFD(n.mt1, n.mt2, n.mt3);
    const neg = mfd !== null && mfd < 10;
    notasHtml += `<tr style="border-bottom:1px solid var(--br)">
      <td style="padding:4px 6px;font-size:11px">${disc.slice(0,18)}</td>
      <td style="padding:4px 2px;text-align:center">${f('mac1', n.mac1)}</td>
      <td style="padding:4px 2px;text-align:center">${f('npt1', n.npt1)}</td>
      <td style="padding:4px 2px;text-align:center">${f('mac2', n.mac2)}</td>
      <td style="padding:4px 2px;text-align:center">${f('npt2', n.npt2)}</td>
      <td style="padding:4px 2px;text-align:center">${f('mac3', n.mac3)}</td>
      <td style="padding:4px 2px;text-align:center">${f('npt3', n.npt3)}</td>
      <td style="padding:4px 6px;text-align:center;font-weight:700;font-size:12px;color:${neg?'#ef4444':'#22c55e'}" class="mfd-cel" data-disc="${disc}">
        ${mfd != null && Number.isFinite(Number(mfd)) ? String(Math.round(Number(mfd))) : '--'}
      </td>
    </tr>`;
  });

  // Modal de edição completo
  const moEdit = document.createElement('div');
  moEdit.className = 'mo open';
  moEdit.id = 'mo-edit-ano-ant';
  moEdit.style.zIndex = '10000';
  moEdit.innerHTML = `
    <div class="mo-box xl" style="max-height:90vh;overflow-y:auto">
      <div class="mo-hd">
        <div class="mo-title">✏️ Editar: ${aluno.nome} · ${aluno.classe}ª · ${_anoDetalheAtual}</div>
        <button class="mo-close" id="btn-close-edit-ant">✕</button>
      </div>

      <!-- Dados Pessoais -->
      <div style="margin-bottom:14px">
        <div style="font-size:11px;font-weight:700;color:var(--tx2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">👤 Dados Pessoais</div>
        <div class="g2">
          <div class="fg"><label class="fl">Nome Completo</label><input class="fc" id="ea-nome" value="${aluno.nome||''}"></div>
          <div class="fg"><label class="fl">Sexo</label>
            <select class="fc" id="ea-sexo">
              <option value="M" ${aluno.sexo==='M'?'selected':''}>Masculino</option>
              <option value="F" ${aluno.sexo==='F'?'selected':''}>Feminino</option>
            </select>
          </div>
          <div class="fg"><label class="fl">Data de Nascimento</label><input type="date" class="fc" id="ea-dnasc" value="${aluno.dnasc||''}"></div>
          <div class="fg"><label class="fl">Naturalidade</label><input class="fc" id="ea-nat" value="${aluno.nat||''}"></div>
          <div class="fg"><label class="fl">Município</label><input class="fc" id="ea-mun" value="${aluno.mun||''}"></div>
          <div class="fg"><label class="fl">Província</label><input class="fc" id="ea-prov" value="${aluno.prov||''}"></div>
          <div class="fg"><label class="fl">Nome do Pai</label><input class="fc" id="ea-pai" value="${aluno.pai||''}"></div>
          <div class="fg"><label class="fl">Nome da Mãe</label><input class="fc" id="ea-mae" value="${aluno.mae||''}"></div>
          <div class="fg"><label class="fl">Encarregado</label><input class="fc" id="ea-enc" value="${aluno.enc||''}"></div>
          <div class="fg"><label class="fl">Contacto</label><input class="fc" id="ea-tel" value="${aluno.tel||''}"></div>
          <div class="fg"><label class="fl">Nº BI</label><input class="fc" id="ea-bi" value="${aluno.bi||''}"></div>
          <div class="fg"><label class="fl">Local Emissão BI</label><input class="fc" id="ea-biloc" value="${aluno.biLoc||''}"></div>
        </div>
      </div>

      <!-- Notas -->
      <div>
        <div style="font-size:11px;font-weight:700;color:var(--tx2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px">📊 Notas — ${_anoDetalheAtual}</div>
        <div style="overflow-x:auto">
          <table style="width:100%;font-size:11px;border-collapse:collapse">
            <thead>
              <tr style="background:var(--bg2)">
                <th style="padding:5px 6px;text-align:left">Disciplina</th>
                <th style="padding:5px 2px;text-align:center;color:#60a5fa">MAC1</th>
                <th style="padding:5px 2px;text-align:center;color:#60a5fa">NPT1</th>
                <th style="padding:5px 2px;text-align:center;color:#34d399">MAC2</th>
                <th style="padding:5px 2px;text-align:center;color:#34d399">NPT2</th>
                <th style="padding:5px 2px;text-align:center;color:#f472b6">MAC3</th>
                <th style="padding:5px 2px;text-align:center;color:#f472b6">NPT3</th>
                <th style="padding:5px 6px;text-align:center">MFD</th>
              </tr>
            </thead>
            <tbody id="ea-notas-tbody">${notasHtml}</tbody>
          </table>
        </div>
        <div style="font-size:10px;color:var(--tx3);margin-top:6px">💡 MAC = Média das Avaliações Contínuas · NPT = Nota da Prova Trimestral · MFD actualiza automaticamente</div>
      </div>

      <div class="mo-ft" style="margin-top:16px">
        <button class="btn btn-s" id="btn-cancel-edit-ant">Cancelar</button>
        <button class="btn btn-p" id="btn-salvar-edit-ant">💾 Guardar Tudo</button>
      </div>
    </div>`;

  document.body.appendChild(moEdit);

  // Actualizar MFD em tempo real ao digitar
  moEdit.querySelectorAll('input[data-disc]').forEach(inp => {
    inp.addEventListener('input', () => {
      const disc = inp.dataset.disc;
      const row = moEdit.querySelector(`td.mfd-cel[data-disc="${disc}"]`);
      if (!row) return;
      const get = c => {
        const el = moEdit.querySelector(`input[data-disc="${disc}"][data-campo="${c}"]`);
        return el ? pNota(el.value) : null;
      };
      const mt1 = calcMT(get('mac1'), get('npt1'));
      const mt2 = calcMT(get('mac2'), get('npt2'));
      const mt3 = calcMT(get('mac3'), get('npt3'));
      const mfd = calcMFD(mt1, mt2, mt3);
      row.textContent = mfd != null && Number.isFinite(Number(mfd)) ? String(Math.round(Number(mfd))) : '--';
      row.style.color = (mfd !== null && mfd < 10) ? '#ef4444' : '#22c55e';
    });
  });

  const fechar = () => { moEdit.remove(); };
  moEdit.querySelector('#btn-close-edit-ant').addEventListener('click', fechar);
  moEdit.querySelector('#btn-cancel-edit-ant').addEventListener('click', fechar);
  moEdit.addEventListener('click', e => { if (e.target === moEdit) fechar(); });

  moEdit.querySelector('#btn-salvar-edit-ant').addEventListener('click', async () => {
    const btn = moEdit.querySelector('#btn-salvar-edit-ant');
    btn.disabled = true; btn.textContent = '⏳ A guardar...';

    // 1. Guardar dados pessoais
    aluno.nome   = moEdit.querySelector('#ea-nome').value.trim()   || aluno.nome;
    aluno.sexo   = moEdit.querySelector('#ea-sexo').value          || aluno.sexo;
    aluno.dnasc  = moEdit.querySelector('#ea-dnasc').value         || aluno.dnasc;
    aluno.nat    = moEdit.querySelector('#ea-nat').value.trim();
    aluno.mun    = moEdit.querySelector('#ea-mun').value.trim();
    aluno.prov   = moEdit.querySelector('#ea-prov').value.trim();
    aluno.pai    = moEdit.querySelector('#ea-pai').value.trim();
    aluno.mae    = moEdit.querySelector('#ea-mae').value.trim();
    aluno.enc    = moEdit.querySelector('#ea-enc').value.trim();
    aluno.tel    = moEdit.querySelector('#ea-tel').value.trim();
    aluno.bi     = moEdit.querySelector('#ea-bi').value.trim();
    aluno.biLoc  = moEdit.querySelector('#ea-biloc').value.trim();
    aluno._updatedAt = Date.now();
    fbWrite('alunos', aluno.id, aluno); // BD primeiro
    await dbPut('alunos', aluno);

    // Propagar dados pessoais ao registo do ano actual (se tiver masterId)
    if (aluno.masterId) {
      const todosAgora = await getAllAlunosAno(); // OPT-1
      const registoActual = todosAgora.find(x => x.masterId === aluno.masterId && x.anoLectivo === S.ano);
      if (registoActual) {
        registoActual.nome  = aluno.nome;
        registoActual.sexo  = aluno.sexo;
        registoActual.dnasc = aluno.dnasc;
        registoActual.nat   = aluno.nat;
        registoActual.mun   = aluno.mun;
        registoActual.prov  = aluno.prov;
        registoActual.pai   = aluno.pai;
        registoActual.mae   = aluno.mae;
        registoActual.enc   = aluno.enc;
        registoActual.tel   = aluno.tel;
        registoActual.bi    = aluno.bi;
        registoActual.biLoc = aluno.biLoc;
        registoActual._updatedAt = Date.now();
        fbWrite('alunos', registoActual.id, registoActual); // BD primeiro
        await dbPut('alunos', registoActual);                  // IndexedDB cache
      }
    }

    // 2. Guardar notas
    for (const disc of dd) {
      const get = c => {
        const el = moEdit.querySelector(`input[data-disc="${disc}"][data-campo="${c}"]`);
        return el ? pNota(el.value) : null;
      };
      const mac1=get('mac1'), npt1=get('npt1');
      const mac2=get('mac2'), npt2=get('npt2');
      const mac3=get('mac3'), npt3=get('npt3');
      const id = notaKey(aluno.id, disc, _anoDetalheAtual);
      let n = await dbGet('notas', id);
      if (!n) n = {id, alunoId:aluno.id, disciplina:disc, anoLectivo:_anoDetalheAtual,
                   mac1:null,npt1:null,mt1:null,mac2:null,npt2:null,mt2:null,mac3:null,npt3:null,mt3:null};
      n.mac1=mac1; n.npt1=npt1; n.mt1=calcMT(mac1,npt1);
      n.mac2=mac2; n.npt2=npt2; n.mt2=calcMT(mac2,npt2);
      n.mac3=mac3; n.npt3=npt3; n.mt3=calcMT(mac3,npt3);
      n._updatedAt = Date.now();
await dbPut('notas', n);
    }

    scheduleAutoSync();
    logAction('edicao','alunos','Editado (ano ant. '+_anoDetalheAtual+'): '+aluno.nome+' · dados pessoais + notas');
    (window.toast||function(){})('Dados e notas guardados com sucesso!', 'success');
    fechar();
    await abrirAnoDetalhe(_anoDetalheAtual);
  });
}

async function salvarAlteracoesAnoAnt() {
  // Força sincronização dos alunos modificados
  for (const a of _alunosAnoDetalhe) {
    a._updatedAt = a._updatedAt || Date.now();
    fbWrite('alunos', a.id, a); // BD primeiro
    await dbPut('alunos', a);
  }
  scheduleAutoSync && scheduleAutoSync();
  logAction('edicao','alunos','Guardadas alterações do ano anterior: '+_anoDetalheAtual+' ('+_alunosAnoDetalhe.length+' alunos)');
  (window.toast||function(){})('Alterações guardadas e a sincronizar...','success');
}

async function voltarParaAnoActual() {
  closeMo('mo-ano-detalhe');
  closeMo('mo-anos');
  (window.toast||function(){})('A trabalhar no ano activo: ' + S.ano,'info');
  loadDash && loadDash();
}

function bindAnosAnteriores() {
  const btnConsultar = document.getElementById('btn-consultar-anos');
  if (btnConsultar) btnConsultar.addEventListener('click', abrirConsultaAnos);

  const btnExpAnoCompleto = document.getElementById('btn-exp-ano-completo');
  if (btnExpAnoCompleto) btnExpAnoCompleto.addEventListener('click', abrirExpAnoCompleto);

  const btnAnoSalvar = document.getElementById('btn-ano-detalhe-salvar');
  if (btnAnoSalvar) btnAnoSalvar.addEventListener('click', salvarAlteracoesAnoAnt);

  const btnAnoVoltar = document.getElementById('btn-ano-voltar-actual');
  if (btnAnoVoltar) btnAnoVoltar.addEventListener('click', voltarParaAnoActual);

  // Substituir a função showAnos original (botão "Anos Anteriores" no dashboard)
  const btnAnosAnt2 = document.getElementById('btn-anos-ant');
  if (btnAnosAnt2) {
    // Remover listener antigo clonando
    const clone = btnAnosAnt2.cloneNode(true);
    btnAnosAnt2.parentNode.replaceChild(clone, btnAnosAnt2);
    clone.addEventListener('click', abrirConsultaAnos);
  }
}

let _sgePermAutoSaveTimer = null;
let _sgePermAutoSaveBusy = false;
let _sgePermAutoSaveQueued = false;

function _sgeAgendarAutoSavePermissoes() {
  clearTimeout(_sgePermAutoSaveTimer);
  _sgePermAutoSaveTimer = setTimeout(async function() {
    if (_sgePermAutoSaveBusy) {
      _sgePermAutoSaveQueued = true;
      return;
    }
    _sgePermAutoSaveBusy = true;
    window.__SGE_PERM_AUTO_SAVING = true;
    try {
      // Usar a função global para manter activo o hook de sincronização central.
      const guardar = (typeof window.salvarControlo === 'function') ? window.salvarControlo : salvarControlo;
      const resultado = await guardar();
      if (resultado !== true) console.warn('[SGE] A gravação automática das permissões não foi confirmada.');
    } catch(error) {
      console.error('[SGE] Erro na gravação automática das permissões:', error);
      (window.toast||function(){})('Erro ao guardar automaticamente: ' + (error.message || error), 'error', 7000);
    } finally {
      window.__SGE_PERM_AUTO_SAVING = false;
      _sgePermAutoSaveBusy = false;
      if (_sgePermAutoSaveQueued) {
        _sgePermAutoSaveQueued = false;
        _sgeAgendarAutoSavePermissoes();
      }
    }
  }, 400);
}

function bindControlTab() {
  const vetacaoInicial = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira')) !== 'false';
  ['btn-toggle-vetacao-financeira','btn-toggle-vetacao-financeira-def'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.dataset.active = String(vetacaoInicial);
    el.setAttribute('aria-pressed', String(vetacaoInicial));
    el.textContent = vetacaoInicial ? '🔒 Vetar: Activado' : '🔓 Vetar: Desactivado';
    el.style.background = vetacaoInicial ? '#b45309' : '#64748b';
  });
  const btnSalvarCtrl = document.getElementById('btn-salvar-controlo');
  if (btnSalvarCtrl) {
    // O botão fica como alternativa manual; a gravação normal é automática.
    btnSalvarCtrl.onclick = async function(event) {
      event.preventDefault();
      const guardar = (typeof window.salvarControlo === 'function') ? window.salvarControlo : salvarControlo;
      try {
        const resultado = await guardar();
        if (resultado !== true) console.warn('[SGE] A gravação das permissões não foi confirmada.');
      } catch(error) {
        console.error('[SGE] Erro no botão Guardar Permissões:', error);
        (window.toast||function(){})('Erro ao guardar permissões: ' + (error.message || error), 'error');
      }
    };
  }

  const btnVetacao = document.getElementById('btn-toggle-vetacao-financeira');
  if (btnVetacao && btnVetacao.dataset.sgeBound !== '1') {
    btnVetacao.dataset.sgeBound = '1';
    btnVetacao.addEventListener('click', async function(event) {
      event.preventDefault();
      if (!currentUser || currentUser.role !== 'admin' || currentUser.isVip !== true) {
        (window.toast||function(){})('Apenas o Admin VIP pode activar ou desactivar a vetação financeira.', 'error');
        return;
      }
      // Recarregar os controlos a partir da configuração local antes de guardar,
      // para não substituir permissões de professores por checkboxes ainda não preenchidas.
      if (typeof loadControlTab === 'function') await loadControlTab();
      const anterior = btnVetacao.dataset.active !== 'false';
      btnVetacao.dataset.active = String(!anterior);
      btnVetacao.setAttribute('aria-pressed', String(!anterior));
      btnVetacao.textContent = !anterior ? '🔒 Vetar: Activado' : '🔓 Vetar: Desactivado';
      btnVetacao.style.background = !anterior ? '#b45309' : '#64748b';
      const guardar = (typeof window.salvarControlo === 'function') ? window.salvarControlo : salvarControlo;
      const ok = await guardar();
      if (ok !== true) {
        [btnVetacao, document.getElementById('btn-toggle-vetacao-financeira-def')].filter(Boolean).forEach(el => {
          el.dataset.active = String(anterior);
          el.setAttribute('aria-pressed', String(anterior));
          el.textContent = anterior ? '🔒 Vetar: Activado' : '🔓 Vetar: Desactivado';
          el.style.background = anterior ? '#b45309' : '#64748b';
        });
      }
    });
  }

  const btnVetacaoDef = document.getElementById('btn-toggle-vetacao-financeira-def');
  const btnVetacaoControlo = document.getElementById('btn-toggle-vetacao-financeira');
  if (btnVetacaoDef && btnVetacaoDef.dataset.sgeBound !== '1' && btnVetacaoControlo) {
    btnVetacaoDef.dataset.sgeBound = '1';
    btnVetacaoDef.addEventListener('click', event => {
      event.preventDefault();
      btnVetacaoControlo.click();
    });
  }

  // Delegação no document: continua a funcionar mesmo quando os grids são recriados.
  if (!window._sgePermAutoSaveListener) {
    window._sgePermAutoSaveListener = true;
    document.addEventListener('change', function(event) {
      const alvo = event.target;
      if (!alvo || !alvo.matches || !alvo.matches('.tab-acesso-cb, .tab-edicao-cb, .btn-cb, .pauta-export-cb')) return;
      if (!currentUser || currentUser.role !== 'admin') return;
      _sgeAgendarAutoSavePermissoes();
    }, true);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// FIM NOVAS FUNCIONALIDADES v2
// ═══════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════
// NAVEGAÇÃO POR SECÇÕES (Melhoria 3)
// ═══════════════════════════════════════════════════════════════════════════

function toggleNavSection(section) {
  const body = document.getElementById('nav-body-' + section);
  const arr  = document.getElementById('nav-arr-'  + section);
  if (!body) return;
  body.classList.toggle('collapsed');
  if (arr) arr.textContent = body.classList.contains('collapsed') ? '▸' : '▾';
  try {
    const states = JSON.parse(localStorage.getItem('sge_nav_sections') || '{}');
    states[section] = body.classList.contains('collapsed');
    localStorage.setItem('sge_nav_sections', JSON.stringify(states));
  } catch(e) {}
}

function restoreNavSectionStates() {
  try {
    const states = JSON.parse(localStorage.getItem('sge_nav_sections') || '{}');
    Object.entries(states).forEach(([section, collapsed]) => {
      if (collapsed) {
        const body = document.getElementById('nav-body-' + section);
        const arr  = document.getElementById('nav-arr-'  + section);
        if (body) body.classList.add('collapsed');
        if (arr) arr.textContent = '▸';
      }
    });
  } catch(e) {}
}

function atualizarVisibilidadeSecoesNav() {
  document.querySelectorAll('#s-nav .nav-section[data-section]').forEach(section => {
    const body = section.querySelector('.nav-section-body');
    const botoes = body ? Array.from(body.querySelectorAll(':scope > .nav-btn[data-tab]')) : [];
    const temAbaVisivel = botoes.some(btn => btn.style.display !== 'none' && getComputedStyle(btn).display !== 'none');
    const eAdministracaoSemPermissao = section.classList.contains('admin-only') && !(currentUser && [currentUser.role,currentUser.profileRole].some(role=>String(role||'').toLowerCase()==='admin'));
    section.style.display = temAbaVisivel && !eAdministracaoSemPermissao ? '' : 'none';
  });

  // A gaveta móvel é uma cópia do menu: espelhar nela as permissões aplicadas ao menu principal.
  document.querySelectorAll('#sge-mob-sidebar .msid-item[data-tab]').forEach(item => {
    const original = document.querySelector('#s-nav .nav-btn[data-tab="' + item.dataset.tab + '"]');
    item.style.display = original && original.style.display !== 'none' && getComputedStyle(original).display !== 'none' ? '' : 'none';
  });
  document.querySelectorAll('#sge-mob-sidebar .msid-sec[data-section]').forEach(heading => {
    const original = document.querySelector('#s-nav .nav-section[data-section="' + heading.dataset.section + '"]');
    heading.style.display = original && original.style.display !== 'none' ? '' : 'none';
  });
}

function abrirSeccaoDoTab(tabName) {
  const MAP = {
    matricula:'secretaria', alunos:'secretaria', dados:'secretaria',
    minipautas:'avaliacao', pautastrim:'avaliacao', pautageral:'avaliacao', conselho:'avaliacao',
    boletim:'documentos', termos:'documentos', certificados:'documentos', cartao:'documentos',
    estatistica:'relatorios',
    definicoes:'administracao', users:'administracao', controlo:'administracao', historico:'administracao'
  };
  const section = MAP[tabName];
  if (section) {
    const body = document.getElementById('nav-body-' + section);
    if (body && body.classList.contains('collapsed')) toggleNavSection(section);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// SISTEMA DE PRAZO DE LANÇAMENTO DE NOTAS
// ═══════════════════════════════════════════════════════════════════════════

// O timer do prazo é declarado no topo para evitar Temporal Dead Zone no arranque.

// Retorna { dataTs, diasRestantes, expirado, encerradoOntem } ou null
function _getPrazoInfo() {
  const prazo = S.prazoLancamento;
  if (!prazo) return null;
  const prazoTs = new Date(prazo + 'T23:59:59').getTime();
  const agora = Date.now();
  const msRestantes = prazoTs - agora;
  const diasRestantes = Math.ceil(msRestantes / (1000 * 60 * 60 * 24));
  const expirado = diasRestantes < 0;
  // "Prazo encerrado" mostra por 1 dia (no dia seguinte ao prazo)
  const encerradoOntem = diasRestantes === -1;
  return { dataTs: prazoTs, diasRestantes, expirado, encerradoOntem };
}

function atualizarBannerPrazo() {
  const banner = document.getElementById('prazo-countdown-banner');
  if (!banner) return;

  // Só mostrar para admins no dashboard
  const isDash = document.getElementById('tab-dashboard')?.classList.contains('active');

  const info = _getPrazoInfo();

  if (!info) {
    banner.style.display = 'none';
    return;
  }

  const { diasRestantes, expirado, encerradoOntem } = info;

  // Depois de 1 dia do prazo: limpar completamente
  if (diasRestantes < -1) {
    banner.style.display = 'none';
    return;
  }

  banner.style.display = 'flex';

  if (encerradoOntem || diasRestantes === 0 && expirado) {
    banner.style.background = 'rgba(239,68,68,.15)';
    banner.style.border = '1px solid rgba(239,68,68,.4)';
    banner.style.color = '#fca5a5';
    banner.innerHTML = '🔒 Prazo encerrado';
    return;
  }

  if (diasRestantes === 0) {
    banner.style.background = 'rgba(239,68,68,.15)';
    banner.style.border = '1px solid rgba(239,68,68,.4)';
    banner.style.color = '#fca5a5';
    banner.innerHTML = '🚨 Último dia para lançamento de notas!';
  } else if (diasRestantes <= 3) {
    banner.style.background = 'rgba(239,68,68,.12)';
    banner.style.border = '1px solid rgba(239,68,68,.35)';
    banner.style.color = '#fca5a5';
    banner.innerHTML = `⚠️ ${diasRestantes} dia${diasRestantes !== 1 ? 's' : ''} para o fim do lançamento de notas`;
  } else {
    banner.style.background = 'rgba(245,158,11,.12)';
    banner.style.border = '1px solid rgba(245,158,11,.4)';
    banner.style.color = '#fde68a';
    banner.innerHTML = `⏰ ${diasRestantes} dias para o fim do lançamento de notas`;
  }
}

// Bloquear/desbloquear Mini-Pautas dos professores automaticamente
async function _aplicarBloqueioMiniPautasPorPrazo() {
  const info = _getPrazoInfo();
  const deveBloquear = info && info.expirado;

  const permTabsAcesso = getPermTabsAcesso();
  const jaEstaBloquado = !permTabsAcesso.includes('minipautas');

  if (deveBloquear && !jaEstaBloquado) {
    // Remover minipautas do acesso dos professores
    const novasTabsAcesso = permTabsAcesso.filter(t => t !== 'minipautas');
    setPermTabsAcesso(novasTabsAcesso);
    // Também guardar na BD
    if (SB && isOnline) {
      try {
        const permRef = SB.doc(SB.collection(SB.db, 'config'), 'permissoes_professores');
        const snap = await SB.getDoc(permRef);
        const data = snap.exists() ? snap.data() : {};
        data.tabsAcesso = novasTabsAcesso;
        data.miniPautasBloqueadasPorPrazo = true;
        data.lastUpdated = new Date().toISOString();
        await SB.setDoc(permRef, data);
      } catch(e) { console.warn('[prazo] Erro ao bloquear Mini-Pautas:', e); }
    }
    logAction('edicao', 'sistema', 'Mini-Pautas bloqueadas automaticamente — prazo de lançamento expirado');
    console.log('[prazo] Mini-Pautas bloqueadas por expiração do prazo');
  }
}

function atualizarPreviewPrazo() {
  const preview = document.getElementById('prazo-status-preview');
  if (!preview) return;
  const info = _getPrazoInfo();
  if (!info) {
    preview.style.background = 'var(--bg2)';
    preview.style.color = 'var(--tx3)';
    preview.innerHTML = '📅 Sem prazo definido. As Mini-Pautas ficam sempre acessíveis.';
    return;
  }
  const dt = new Date(info.dataTs).toLocaleDateString('pt-AO');
  if (info.expirado) {
    preview.style.background = 'rgba(239,68,68,.1)';
    preview.style.color = '#fca5a5';
    preview.innerHTML = `🔒 Prazo expirado em ${dt}. Mini-Pautas bloqueadas para professores.`;
  } else if (info.diasRestantes === 0) {
    preview.style.background = 'rgba(239,68,68,.1)';
    preview.style.color = '#fca5a5';
    preview.innerHTML = `🚨 Último dia! Prazo: ${dt}`;
  } else {
    preview.style.background = 'rgba(245,158,11,.08)';
    preview.style.color = '#fde68a';
    preview.innerHTML = `⏰ Prazo activo: <strong>${dt}</strong> — restam <strong>${info.diasRestantes} dia(s)</strong>`;
  }
}

function bindPrazoButtons() {
  const btnDef = document.getElementById('btn-def-prazo');
  const btnLimpar = document.getElementById('btn-limpar-prazo');
  const inputData = document.getElementById('d-prazo-data');
  const inputDias = document.getElementById('d-prazo-dias');

  if (btnDef) btnDef.addEventListener('click', async () => {
    let dataFinal = inputData ? inputData.value : '';
    const dias = inputDias ? parseInt(inputDias.value) : NaN;
    if (!dataFinal && !isNaN(dias) && dias > 0) {
      const d = new Date();
      d.setDate(d.getDate() + dias);
      dataFinal = d.toISOString().slice(0, 10);
    }
    if (!dataFinal) {
      (window.toast||function(){})('Preencha a data ou o número de dias.', 'warning');
      return;
    }
    S.prazoLancamento = dataFinal;
    await saveCfg();
    atualizarBannerPrazo();
    atualizarPreviewPrazo();
    await _aplicarBloqueioMiniPautasPorPrazo();
    verificarNotificacoes();
    logAction('edicao', 'sistema', 'Prazo de lançamento definido: ' + dataFinal);
    (window.toast||function(){})('✅ Prazo definido: ' + new Date(dataFinal + 'T12:00:00').toLocaleDateString('pt-AO'), 'success');
  });

  if (btnLimpar) btnLimpar.addEventListener('click', async () => {
    if (!confirm('Remover o prazo de lançamento? As Mini-Pautas voltarão a estar acessíveis para professores.')) return;
    S.prazoLancamento = null;
    // Re-activar minipautas nas permissões
    const tabs = getPermTabsAcesso();
    if (!tabs.includes('minipautas')) tabs.push('minipautas');
    setPermTabsAcesso(tabs);
    if (SB && isOnline) {
      try {
        const permRef = SB.doc(SB.collection(SB.db, 'config'), 'permissoes_professores');
        const snap = await SB.getDoc(permRef);
        const data = snap.exists() ? snap.data() : {};
        data.tabsAcesso = tabs;
        data.miniPautasBloqueadasPorPrazo = false;
        await SB.setDoc(permRef, data);
      } catch(e) {}
    }
    await saveCfg();
    atualizarBannerPrazo();
    atualizarPreviewPrazo();
    verificarNotificacoes();
    logAction('edicao', 'sistema', 'Prazo de lançamento removido');
    (window.toast||function(){})('Prazo removido. Mini-Pautas acessíveis novamente.', 'info');
  });

  // Quando o user muda os dias, actualizar a data automaticamente
  if (inputDias) inputDias.addEventListener('input', () => {
    const dias = parseInt(inputDias.value);
    if (!isNaN(dias) && dias > 0) {
      const d = new Date();
      d.setDate(d.getDate() + dias);
      if (inputData) inputData.value = d.toISOString().slice(0, 10);
    }
  });
  // Quando muda a data, limpar dias
  if (inputData) inputData.addEventListener('input', () => {
    if (inputDias) inputDias.value = '';
  });
}

function _iniciarCheckerPrazo() {
  if (_prazoCheckTimer) clearInterval(_prazoCheckTimer);
  atualizarBannerPrazo();
  _aplicarBloqueioMiniPautasPorPrazo();
  // Verificar a cada hora (e a cada mudança de dia)
  _prazoCheckTimer = setInterval(() => {
    atualizarBannerPrazo();
    _aplicarBloqueioMiniPautasPorPrazo();
  }, 60 * 60 * 1000);
}

// ═══════════════════════════════════════════════════════════════════════════
// SISTEMA DE NOTIFICAÇÕES (Melhoria 4 — corrigido e expandido)
// ═══════════════════════════════════════════════════════════════════════════


function _carregarNotifLidas() {
  try {
    const raw = localStorage.getItem(window._sgeProjectStorageKey('sge_notif_lidas'));
    _notifLidas = raw ? new Set(JSON.parse(raw)) : new Set();
  } catch(e) { _notifLidas = new Set(); }
}

function _guardarNotifLidas() {
  try {
    localStorage.setItem(window._sgeProjectStorageKey('sge_notif_lidas'), JSON.stringify([..._notifLidas]));
  } catch(e) {}
}

function marcarTodasLidas() {
  _notificacoes.forEach(n => _notifLidas.add(n.id));
  _guardarNotifLidas();
  renderNotifPanel();
  atualizarBadgeNotif();
}

function atualizarBadgeNotif() {
  const badge = document.getElementById('notif-badge');
  const naoLidas = _notificacoes.filter(n => !_notifLidas.has(n.id)).length;
  if (badge) {
    badge.textContent = naoLidas;
    badge.style.display = naoLidas > 0 ? 'flex' : 'none';
  }
}

function _toggleNotifPanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  const isOpen = panel.style.display !== 'none';
  panel.style.display = isOpen ? 'none' : 'block';
  if (!isOpen) {
    renderNotifPanel();
    // Auto-marcar como lidas após 2s de visualização
    setTimeout(() => {
      if (panel.style.display !== 'none') {
        marcarTodasLidas();
      }
    }, 2000);
    // Parar piscar o título
    if (window._sgeFlashTitleTimer) {
      clearInterval(window._sgeFlashTitleTimer);
      window._sgeFlashTitleTimer = null;
    }
    if (window._sgeOriginalTitle) document.title = window._sgeOriginalTitle;
  }
}

function _setupNotifBellListener() {
  const bell = document.getElementById('btn-notif-bell');
  if (bell) {
    bell.addEventListener('click', (e) => {
      e.stopPropagation();
      _toggleNotifPanel();
    });
  }
  const markAll = document.getElementById('btn-notif-mark-all');
  if (markAll) {
    markAll.addEventListener('click', (e) => {
      e.stopPropagation();
      marcarTodasLidas();
    });
  }
  // Fechar painel ao clicar fora
  document.addEventListener('click', (e) => {
    const panel = document.getElementById('notif-panel');
    const bellEl = document.getElementById('btn-notif-bell');
    if (panel && panel.style.display !== 'none' && bellEl) {
      if (!panel.contains(e.target) && !bellEl.contains(e.target)) {
        panel.style.display = 'none';
      }
    }
  });
}

function renderNotifPanel() {
  const list = document.getElementById('notif-panel-list');
  if (!list) return;

  _carregarNotifLidas();

  if (!_notificacoes.length) {
    list.innerHTML = '<div style="color:var(--tx3);font-size:12px;padding:20px;text-align:center">✅ Sem notificações pendentes</div>';
    return;
  }

  const naoLidas = _notificacoes.filter(n => !_notifLidas.has(n.id));
  const lidas    = _notificacoes.filter(n =>  _notifLidas.has(n.id));

  const renderItem = (n) => {
    const lida = _notifLidas.has(n.id);
    const borderColors = { error:'#ef4444', warn:'#f59e0b', success:'#22c55e', info:'#3b82f6' };
    const bgColors     = { error:'rgba(239,68,68,.07)', warn:'rgba(245,158,11,.07)', success:'rgba(34,197,94,.07)', info:'rgba(59,130,246,.07)' };
    const bc  = borderColors[n.tipo||'info'] || '#3b82f6';
    const bg  = bgColors[n.tipo||'info']     || 'rgba(59,130,246,.07)';
    const opac = lida ? '0.55' : '1';
    const ts = n.ts ? new Date(n.ts).toLocaleString('pt-AO', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
    return `<div class="notif-item-dyn" data-nid="${n.id}" style="padding:10px 12px;border-radius:10px;margin-bottom:6px;border-left:3px solid ${bc};background:${bg};cursor:pointer;transition:.2s;opacity:${opac}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:6px">
        <div style="display:flex;gap:8px;align-items:flex-start;flex:1">
          <span style="font-size:16px;flex-shrink:0">${n.icone||'🔔'}</span>
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--tx);margin-bottom:2px">${n.titulo}</div>
            <div style="font-size:11px;color:var(--tx2);line-height:1.4">${n.corpo}</div>
            ${ts ? `<div style="font-size:10px;color:var(--tx3);margin-top:4px">${ts}</div>` : ''}
          </div>
        </div>
        ${!lida ? `<span style="width:8px;height:8px;border-radius:50%;background:${bc};flex-shrink:0;margin-top:4px"></span>` : ''}
      </div>
    </div>`;
  };

  let html = '';
  if (naoLidas.length) {
    html += `<div style="font-size:10px;font-weight:700;color:var(--tx3);text-transform:uppercase;letter-spacing:.6px;margin-bottom:6px;padding:0 2px">Novas (${naoLidas.length})</div>`;
    html += naoLidas.map(renderItem).join('');
  }
  if (lidas.length) {
    if (naoLidas.length) html += `<div style="height:1px;background:var(--br);margin:8px 0"></div>`;
    html += `<div style="font-size:10px;font-weight:700;color:var(--tx3);text-transform:uppercase;letter-spacing:.6px;margin-bottom:6px;padding:0 2px">Lidas (${lidas.length})</div>`;
    html += lidas.map(renderItem).join('');
  }

  list.innerHTML = html;

  // Clicar em notificação: abrir modal de detalhe
  list.querySelectorAll('.notif-item-dyn').forEach(el => {
    el.addEventListener('click', () => {
      const nid = el.dataset.nid;
      const notif = _notificacoes.find(n => n.id === nid);
      if (!notif) return;

      // Marcar como lida no momento em que é aberta. O painel fecha logo a seguir,
      // pelo que depender apenas do temporizador de visualização deixava-a pendente.
      _notifLidas.add(nid);
      _guardarNotifLidas();
      atualizarBadgeNotif();
      // Fechar painel
      const panel = document.getElementById('notif-panel');
      if (panel) panel.style.display = 'none';

      // Preencher modal
      const moTitulo  = document.getElementById('mo-notif-d-titulo');
      const moCorpo   = document.getElementById('mo-notif-d-corpo');
      const moDetalhe = document.getElementById('mo-notif-d-detalhe');
      if (moTitulo)  moTitulo.textContent  = (notif.icone||'🔔') + ' ' + notif.titulo;
      if (moCorpo)   moCorpo.textContent   = notif.corpo || '';
      if (moDetalhe) {
        if (notif.detalhe) {
          moDetalhe.textContent = notif.detalhe;
          moDetalhe.style.display = 'block';
        } else {
          moDetalhe.textContent = '';
          moDetalhe.style.display = 'none';
        }
      }

      // Guardar ID para marcar como lida ao fechar
      const mo = document.getElementById('mo-notif-detalhe');
      if (mo) mo.dataset.notifId = nid;

      openMo('mo-notif-detalhe');
    });
  });

  // Botão OK e fechar: marcar como lida
  const _marcarEFechar = () => {
    const mo = document.getElementById('mo-notif-detalhe');
    if (mo && mo.dataset.notifId) {
      _notifLidas.add(mo.dataset.notifId);
      _guardarNotifLidas();
      atualizarBadgeNotif();
      renderNotifPanel();
    }
    closeMo('mo-notif-detalhe');
  };

  // Religa sempre os botões para evitar duplicados
  ['btn-notif-d-ok', 'btn-notif-d-close'].forEach(id => {
    const btn = document.getElementById(id);
    if (!btn) return;
    const novo = btn.cloneNode(true);
    btn.parentNode.replaceChild(novo, btn);
    novo.addEventListener('click', _marcarEFechar);
  });
}

// Verificar notificações
async function verificarNotificacoes() {
  if (!currentUser) return;
  // O histórico é lido exclusivamente da cache IndexedDB; não depende da ligação.
  _carregarNotifLidas();
  const novas = [];
  const agora = Date.now();
  const isAdmin = currentUser.role === 'admin';

  try {
    // ════════════════════════════════════════════════════════════
    // ADMIN: Novas mensagens + novos acessos + edições de notas/dados
    // ════════════════════════════════════════════════════════════
    if (isAdmin) {
      const historico = await _sgeGetAdminHistoryWindow();
      const ultimoLogin = (() => {
        const h = historico.filter(x => x.utilizadorId === currentUser.id && x.tipo === 'login');
        return h.length > 1 ? h[1].timestamp : (agora - 24*60*60*1000);
      })();

      // 1. Novos acessos ao sistema desde o último login
      const novosAcessos = historico.filter(h =>
        h.tipo === 'login' &&
        h.utilizadorId !== currentUser.id &&
        (h.timestamp||0) > ultimoLogin
      );
      if (novosAcessos.length) {
        const nomes = [...new Set(novosAcessos.map(h => h.utilizadorNome||'?'))];
        novas.push({
          id: 'adm_acessos_' + Math.floor(ultimoLogin/60000),
          tipo: 'info', icone: '🔐',
          titulo: `${novosAcessos.length} novo${novosAcessos.length>1?'s':''} acesso${novosAcessos.length>1?'s':''} ao sistema`,
          corpo: nomes.slice(0,5).join(', ') + (nomes.length>5?'...':''),
          detalhe: novosAcessos.slice(0,20).map(h =>
            `• ${h.utilizadorNome||'?'} — ${h.descricao||'login'} — ${new Date(h.timestamp||0).toLocaleString('pt-AO')}`
          ).join('\n'),
          ts: Math.max(...novosAcessos.map(h=>h.timestamp||0))
        });
      }

      // 2. Edições de notas desde o último login
      const edicoesNotas = historico.filter(h =>
        h.area === 'alunos' && h.tipo === 'edicao' &&
        (h.descricao||'').toLowerCase().includes('nota') &&
        (h.timestamp||0) > ultimoLogin &&
        h.utilizadorId !== currentUser.id
      );
      if (edicoesNotas.length) {
        const profs = [...new Set(edicoesNotas.map(h => h.utilizadorNome||'?'))];
        novas.push({
          id: 'adm_notas_' + Math.floor(ultimoLogin/60000),
          tipo: 'warn', icone: '📝',
          titulo: `${edicoesNotas.length} edição${edicoesNotas.length>1?'ções':''} de notas`,
          corpo: 'Por: ' + profs.slice(0,4).join(', ') + (profs.length>4?'...':''),
          detalhe: edicoesNotas.slice(0,20).map(h =>
            `• ${h.utilizadorNome||'?'} — ${h.descricao||''} — ${new Date(h.timestamp||0).toLocaleString('pt-AO')}`
          ).join('\n'),
          ts: Math.max(...edicoesNotas.map(h=>h.timestamp||0))
        });
      }

      // 3. Edições de dados de alunos (matrículas, perfis) desde o último login
      const edicoesAlunos = historico.filter(h =>
        h.area === 'alunos' && h.tipo === 'edicao' &&
        !(h.descricao||'').toLowerCase().includes('nota') &&
        (h.timestamp||0) > ultimoLogin &&
        h.utilizadorId !== currentUser.id
      );
      if (edicoesAlunos.length) {
        novas.push({
          id: 'adm_dados_alunos_' + Math.floor(ultimoLogin/60000),
          tipo: 'info', icone: '👤',
          titulo: `${edicoesAlunos.length} alteração${edicoesAlunos.length>1?'ões':''} em dados de alunos`,
          corpo: [...new Set(edicoesAlunos.map(h=>h.utilizadorNome||'?'))].slice(0,4).join(', '),
          detalhe: edicoesAlunos.slice(0,20).map(h =>
            `• ${h.utilizadorNome||'?'} — ${h.descricao||''} — ${new Date(h.timestamp||0).toLocaleString('pt-AO')}`
          ).join('\n'),
          ts: Math.max(...edicoesAlunos.map(h=>h.timestamp||0))
        });
      }

    }



  } catch(e) { console.warn('[notificações]', e); }

  _notificacoes = novas;
  renderNotifPanel();
  atualizarBadgeNotif();
}

function iniciarVerificacaoNotificacoes() {
  if (_notifCheckTimer) clearInterval(_notifCheckTimer);
  _notifCheckTimer = null;
  // Uma leitura local por sessão. A actualização não consulta a nuvem em ciclo.
  verificarNotificacoes();
}

let _sgeFlashTitleTimer = null;
function _sgeFlashTitle(msg) {
  if (_sgeFlashTitleTimer) return;
  const orig = window._sgeOriginalTitle || document.title;
  window._sgeOriginalTitle = orig;
  let count = 0;
  _sgeFlashTitleTimer = setInterval(() => {
    document.title = count++ % 2 === 0 ? (msg || '🔔 Nova mensagem!') : orig;
    if (count >= 12) { clearInterval(_sgeFlashTitleTimer); _sgeFlashTitleTimer = null; document.title = orig; }
  }, 600);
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
      if (localStorage.getItem(window._sgeProjectStorageKey('sge_licence_revoked')) === '1') {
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
    
    // ── ISOLAMENTO DA INDEXEDDB POR PROJECTO ───────────────────────────────
    // Cada projecto usa a sua própria base local. Nunca apagar a cache do
    // projecto anterior ao alternar: filas offline e sessões ficam preservadas.
    try {
      const currentProjectId = String(window._SGE_ACTIVE_CFG && window._SGE_ACTIVE_CFG.projectId || localStorage.getItem('sge_school_id') || '');
      if (currentProjectId) localStorage.setItem('sge_last_project_id', currentProjectId);
    } catch (error) {
      console.warn('[SGE] Não foi possível registar o projecto local activo:', error);
    }

    await initDB();
    // Persistir localmente qualquer evento de arranque; sem envio remoto.
    await _flushLogQueue();
    await loadCfg();
    initSupabase();
    // Não iniciar listeners remotos durante o arranque.
    bindEvents();
    bindClearButtons();
    bindAnosAnteriores();
    bindControlTab();
    startClock();
    // As permissões locais são usadas até ao próximo Sync manual.

    // Sincronização automática desactivada por política Local-First.
    if (typeof iniciarAutoSyncPeriodico === 'function') {
      iniciarAutoSyncPeriodico();
    }

    // ── Restaurar sessão ao recarregar a página ──────────────────────────
    // Validação SEMPRE feita no Supabase (nunca só IDB). sge_adm_session_id é
    // apenas uma pista de qual user buscar; a validação final vem da BD.
    const savedSessionId = localStorage.getItem(window._sgeProjectStorageKey('sge_adm_session_id'));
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
          isVip = await calcIsVip(user); user.isVip = isVip;
          await iniciarSessaoUI(user);
          // Aplicar permissoes dinamicas se professor
          if (currentUser.role === 'teacher') {
            aplicarPermissoesParaProfessor();
          }
          return; // Sessao restaurada, nao mostrar ecra de login
        } else {
          localStorage.removeItem(window._sgeProjectStorageKey('sge_adm_session_id'));
        }
      } catch(e) {
        console.warn('Erro ao restaurar sessao:', e);
        localStorage.removeItem(window._sgeProjectStorageKey('sge_adm_session_id'));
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
  if (localStorage.getItem(window._sgeProjectStorageKey('sge_sb_manual_paused')) === '1') {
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
        localStorage.setItem(window._sgeProjectStorageKey('sge_settings'), JSON.stringify(S));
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
      const cached = JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('sge_offline_profile')) || 'null');
      if (cached && cached.userId === uid && cached.profile) {
        cached.profile.avatar_emoji = emoji;
        localStorage.setItem(window._sgeProjectStorageKey('sge_offline_profile'), JSON.stringify(cached));
      }
      if (!online) localStorage.setItem(window._sgeProjectStorageKey('sge_pending_profile_emoji') + '_' + uid, emoji);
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
      try { localStorage.removeItem(window._sgeProjectStorageKey('sge_pending_profile_emoji') + '_' + uid); } catch(e) {}
      (window.toast || function(){})('Emoji do perfil guardado na conta.', 'success');
    } else {
      (window.toast || function(){})('Emoji guardado neste dispositivo. Será sincronizado quando a ligação voltar.', 'success');
    }
  } catch(error) {
    console.error('[SGE] Erro ao guardar emoji do perfil:', error);
    const mensagem = String(error && (error.message || error) || '');
    const falhaRede = navigator.onLine === false || /fetch|network|timeout|offline|connection|load failed|failed to fetch/i.test(mensagem);
    if (falhaRede) {
      try { localStorage.setItem(window._sgeProjectStorageKey('sge_pending_profile_emoji') + '_' + uid, emoji); } catch(e) {}
      (window.toast || function(){})('Ligação interrompida. O emoji ficou guardado localmente e será sincronizado quando a ligação voltar.', 'warning', 7000);
    } else {
      currentUser = { ...currentUser, emojiPerfil: emojiAnterior };
      window.currentUser = currentUser;
      _applySidebarProfileAvatar(currentUser.fotoPerfil || '', emojiAnterior);
      const trigger = document.getElementById('sge-profile-emoji-btn');
      if (trigger) trigger.textContent = emojiAnterior + ' Emoji do perfil';
      try {
        const cached = JSON.parse(localStorage.getItem(window._sgeProjectStorageKey('sge_offline_profile')) || 'null');
        if (cached && cached.userId === uid && cached.profile) {
          cached.profile.avatar_emoji = emojiAnterior;
          localStorage.setItem(window._sgeProjectStorageKey('sge_offline_profile'), JSON.stringify(cached));
        }
        localStorage.removeItem(window._sgeProjectStorageKey('sge_pending_profile_emoji') + '_' + uid);
      } catch(e) {}
      (window.toast || function(){})('Não foi possível guardar o emoji: ' + mensagem, 'error', 7000);
    }
  }
}
async function sincronizarEmojiPerfilPendente() {
  if (!currentUser || !currentUser.id || navigator.onLine === false || window.__SGE_OFFLINE_MODE) return false;
  const key = window._sgeProjectStorageKey('sge_pending_profile_emoji') + '_' + String(currentUser.id);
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
  if (!pane || !currentUser || currentUser.role !== 'admin' || !isVip) return;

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



/* ═══════════════════════════════════════════════════════════════════════
   CACHE DE PAUTAS POR UTILIZADOR
   Mantém os nós DOM e os eventos ligados ao formulário entre mudanças de
   turma/separador. Apenas as turmas afectadas por alterações de alunos/notas
   são invalidadas; as permissões dos professores são revalidadas ao regressar
   o foco à aplicação.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  const caches={mp:new Map(),pt:new Map(),pg:new Map()};
  const current={mp:null,pt:null,pg:null};
  const LIMIT=48;
  const pendingNoteRefresh = new Set();
  const refreshingNotePautas = new Set();
  let noteRefreshTimer = null;

  // Uma nota recebida altera a cache da pauta, mas a vista activa também tem
  // de ser redesenhada. Agrupar eventos próximos evita recarregar por cada nota.
  function scheduleNoteRefresh(type){
    if(type!=='pt'&&type!=='pg')return;
    const tabId=type==='pt'?'tab-pautastrim':'tab-pautageral';
    const tab=document.getElementById(tabId);
    if(!tab||!tab.classList.contains('active'))return;
    pendingNoteRefresh.add(type);
    if(noteRefreshTimer!==null)clearTimeout(noteRefreshTimer);
    noteRefreshTimer=setTimeout(()=>{
      noteRefreshTimer=null;
      const targets=[...pendingNoteRefresh];
      pendingNoteRefresh.clear();
      targets.forEach(target=>{
        const activeTab=document.getElementById(target==='pt'?'tab-pautastrim':'tab-pautageral');
        if(!activeTab||!activeTab.classList.contains('active'))return;
        if(refreshingNotePautas.has(target)){
          pendingNoteRefresh.add(target);
          return;
        }
        const fn=target==='pt'?window.loadPT:window.loadPG;
        if(typeof fn!=='function')return;
        refreshingNotePautas.add(target);
        Promise.resolve().then(()=>fn()).catch(error=>
          console.warn('[SGE Pauta] Não foi possível actualizar a pauta após receber notas:',error)
        ).finally(()=>{
          refreshingNotePautas.delete(target);
          if(pendingNoteRefresh.has(target))scheduleNoteRefresh(target);
        });
      });
    },350);
  }

  function keyFor(type){
    const user=currentUser&&currentUser.id?String(currentUser.id):'';
    if(!user)return null;
    const c=type==='mp'?gv('mp-cls'):type==='pt'?gv('pt-cls'):gv('pg-cls');
    const t=type==='mp'?gv('mp-trm'):type==='pt'?gv('pt-trm'):gv('pg-trm');
    const d=type==='mp'?gv('mp-dis'):'';
    const tri=type==='mp'?gv('mp-tri')||'1':type==='pt'?gv('pt-tri')||'1':'';
    const viewState=type==='mp'?String(!!window._mpDesistidosBloqueados):String(!!window._sgeMostrarNotasDesistidos);
    if(!c||!t||(type==='mp'&&!d))return null;
    return [user,String(currentUser.role||''),String(S.ano||''),c,t,d,tri,viewState].join('|');
  }
  function containerFor(type){
    return document.getElementById(type==='mp'?'mp-container':type==='pt'?'pt-container':'pg-container');
  }
  function detach(container){
    const fragment=document.createDocumentFragment();
    while(container.firstChild)fragment.appendChild(container.firstChild);
    return fragment;
  }
  function storeCurrent(type){
    const oldKey=current[type],container=containerFor(type);
    if(!oldKey||!container||!container.childNodes.length)return;
    const record=caches[type].get(oldKey)||{};
    record.fragment=detach(container);
    caches[type].set(oldKey,record);
    current[type]=null;
    while(caches[type].size>LIMIT)caches[type].delete(caches[type].keys().next().value);
  }
  async function metadata(key){
    const [user,role,ano,classe,turma,disc,tri]=key.split('|');
    let studentIds=[];
    try{
      const all=await getAllAlunosAno();
      studentIds=all.filter(a=>String(a.classe||'')===classe&&String(a.turma||'')===turma).map(a=>String(a.id));
    }catch(_){}
    return {user,role,ano,classe,turma,disc,tri,studentIds};
  }
  async function renderCached(type,original){
    const key=keyFor(type),container=containerFor(type);
    if(!container)return original.call(this);
    if(!key){storeCurrent(type);current[type]=null;return original.call(this);}
    if(type==='mp'&&window.__SGE_PAUTA_FORCE_PERMISSION_CHECK&&currentUser&&currentUser.role==='teacher'){
      window.__SGE_PAUTA_FORCE_PERMISSION_CHECK=false;
      try{
        const assignments=await _sgeGetOwnMiniPautaAssignments(true);
        const valid=assignments.some(x=>
          _sgeNormalizeClass(x.classe)===_sgeNormalizeClass(gv('mp-cls'))&&
          String(x.turma||'').trim().toUpperCase()===String(gv('mp-trm')||'').trim().toUpperCase()&&
          _sgeCanonicalDisc(x.disciplina)===_sgeCanonicalDisc(gv('mp-dis'))
        );
        if(!valid){caches.mp.delete(key);if(current.mp===key)current.mp=null;}
      }catch(_){caches.mp.delete(key);if(current.mp===key)current.mp=null;}
    }else if(type==='mp'){
      window.__SGE_PAUTA_FORCE_PERMISSION_CHECK=false;
    }
    if(current[type]===key)return;
    storeCurrent(type);
    const cached=caches[type].get(key);
    if(cached&&cached.fragment){
      while(container.firstChild)container.removeChild(container.firstChild);
      container.appendChild(cached.fragment);
      current[type]=key;
      return;
    }
    await original.call(this);
    current[type]=key;
    caches[type].set(key,{meta:await metadata(key)});
    while(caches[type].size>LIMIT)caches[type].delete(caches[type].keys().next().value);
  }

  const originalMP=loadMP,originalPT=loadPT,originalPG=loadPG;
  loadMP=function(){return renderCached('mp',originalMP);};
  loadPT=function(){return renderCached('pt',originalPT);};
  loadPG=function(){return renderCached('pg',originalPG);};
  window.loadMP=loadMP;window.loadPT=loadPT;window.loadPG=loadPG;

  window._sgeInvalidarPautasPorRegisto=function(store,record){
    if(store!=='alunos'&&store!=='notas')return;
    const id=String(store==='notas'?(record&&(record.alunoId||record.studentId)||''):(record&&record.id||''));
    if(!id)return;
    const changedClass=store==='alunos'?String(record.classe||''):'';
    const changedTurma=store==='alunos'?String(record.turma||''):'';
    for(const type of ['mp','pt','pg']){
      // Depois da primeira invalidação, a entrada sai da cache. Continuar a
      // reagendar enquanto chegam notas permite redesenhar a pauta já com o lote completo.
      if(store==='notas'&&(pendingNoteRefresh.has(type)||refreshingNotePautas.has(type))){
        scheduleNoteRefresh(type);
      }
      for(const [key,entry] of caches[type]){
        const meta=entry.meta||{};
        const sameStudent=(meta.studentIds||[]).includes(id);
        const sameDestination=store==='alunos'&&changedClass&&changedTurma&&
          meta.ano===String(record.anoLectivo||S.ano||'')&&meta.classe===changedClass&&meta.turma===changedTurma;
        const sameDiscipline=store!=='notas'||type!=='mp'||
          !record.disciplina||_sgeCanonicalDisc(meta.disc)===_sgeCanonicalDisc(record.disciplina);
        if((sameStudent||sameDestination)&&sameDiscipline){
          caches[type].delete(key);
          if(current[type]===key){
            current[type]=null;
            if(store==='notas'){
              // A Mini-Pauta não é redesenhada durante o próprio Sync.
              // As pautas trimestral e geral activas recebem a versão local nova.
              scheduleNoteRefresh(type);
            }else if(store==='alunos'&&document.getElementById(type==='mp'?'tab-minipautas':type==='pt'?'tab-pautastrim':'tab-pautageral')?.classList.contains('active')){
              window.__SGE_PAUTA_REFRESH_PENDING=window.__SGE_PAUTA_REFRESH_PENDING||false;
              if(!window.__SGE_PAUTA_REFRESH_PENDING){
                window.__SGE_PAUTA_REFRESH_PENDING=true;
                setTimeout(()=>{
                  window.__SGE_PAUTA_REFRESH_PENDING=false;
                  const fn=type==='mp'?window.loadMP:type==='pt'?window.loadPT:window.loadPG;
                  if(typeof fn==='function')fn();
                },0);
              }
            }
          }
        }
      }
    }
  };
  window._sgeLimparCachePautas=function(){
    Object.keys(caches).forEach(type=>{caches[type].clear();current[type]=null;});
  };
})();

/* Aba Professores: estado de lançamento de notas e bloqueio da edição das Mini-Pautas.
 * O estado é guardado em public.cfg (id "bloqueio_notas") e, no servidor, é aplicado
 * pela migração 20261221120000_bloqueio_notas_professores.sql. */
(function () {
  'use strict';
  const ID = 'bloqueio_notas';
  const cacheKey = () => window._sgeProjectStorageKey('sge_bloqueio_notas');
  const VALIDADE = 10000;
  let estado = normalizar(null);
  let lidoEm = 0;
  let versaoDesenho = 0;

  function normalizar(d) {
    const lista = v => Array.isArray(v) ? v.map(String) : [];
    return { todos: !!(d && d.todos), bloqueados: lista(d && d.bloqueados), desbloqueados: lista(d && d.desbloqueados) };
  }
  function bloqueado(uid, e = estado) {
    if (!uid) return e.todos;
    return e.todos ? !e.desbloqueados.includes(String(uid)) : e.bloqueados.includes(String(uid));
  }
  function alterar(e, uid, bloquear) {
    const sem = lista => lista.filter(x => x !== String(uid));
    const novo = { todos: e.todos, bloqueados: sem(e.bloqueados), desbloqueados: sem(e.desbloqueados) };
    if (bloquear && !e.todos) novo.bloqueados.push(String(uid));
    if (!bloquear && e.todos) novo.desbloqueados.push(String(uid));
    return novo;
  }
  function cliente() {
    const c = window._SB;
    const raw = c && (c._clientWrite || c._client);
    return raw && typeof raw.from === 'function' && !window.__SGE_OFFLINE_MODE && navigator.onLine !== false ? raw : null;
  }
  function lerCache() {
    try { return normalizar(JSON.parse(localStorage.getItem(cacheKey()) || 'null')); } catch (_) { return normalizar(null); }
  }
  function guardarCache() {
    try { localStorage.setItem(cacheKey(), JSON.stringify(estado)); } catch (_) { /* sem armazenamento */ }
  }
  async function ler(forcar) {
    if (!forcar && lidoEm && Date.now() - lidoEm < VALIDADE) return estado;
    const raw = cliente();
    if (!raw || !raw.auth || typeof raw.auth.getSession !== 'function') { estado = lerCache(); return estado; }
    try {
      // Não consultar cfg como anon: além de falhar por privilégios, gera logs repetidos.
      if (typeof window._sgeAssertAuthenticatedCfgRead !== 'function') {
        const guardError = new Error('A validação de sessão para ler cfg ainda não está disponível.');
        guardError.code = 'SGE_AUTH_REQUIRED';
        throw guardError;
      }
      await window._sgeAssertAuthenticatedCfgRead('cfg');
      if (typeof window._sgeTraceSupabaseRead === 'function') {
        window._sgeTraceSupabaseRead('direct-select', 'cfg', { id: ID, purpose: 'mini-pauta-edit-lock' }, 'network');
      }
      const { data, error } = await raw.from('cfg').select('data').eq('id', ID).maybeSingle();
      if (error) {
        if (typeof window._sgeReportCfgPermissionDenied === 'function') window._sgeReportCfgPermissionDenied(error);
        throw error;
      }
      estado = normalizar(data && data.data);
      lidoEm = Date.now();
      guardarCache();
    } catch (e) {
      console.warn('[SGE] Não foi possível ler o bloqueio de notas:', e.message || e);
      estado = lerCache();
    }
    return estado;
  }
  async function gravar(novo) {
    const raw = cliente();
    if (!raw) throw new Error('É necessária ligação à Internet para bloquear ou desbloquear notas.');
    if (typeof window._sgeAssertAuthenticatedCfgRead !== 'function') {
      const guardError = new Error('A validação de sessão para gravar cfg ainda não está disponível.');
      guardError.code = 'SGE_AUTH_REQUIRED';
      throw guardError;
    }
    await window._sgeAssertAuthenticatedCfgRead('cfg');
    if (typeof window._sgeTraceSupabaseRead === 'function') {
      window._sgeTraceSupabaseRead('direct-upsert', 'cfg', { id: ID, purpose: 'mini-pauta-edit-lock' }, 'network');
    }
    const dados = { k: ID, ...novo, _updatedAt: Date.now() };
    const { data, error } = await raw.from('cfg').upsert({ id: ID, data: dados }, { onConflict: 'id' }).select('data').single();
    if (error) {
      if (typeof window._sgeReportCfgPermissionDenied === 'function') window._sgeReportCfgPermissionDenied(error);
      throw new Error(error.message);
    }
    if (typeof window._sgeInvalidateSupabaseReadCache === 'function') window._sgeInvalidateSupabaseReadCache('cfg', 'direct-write');
    estado = normalizar(data && data.data);
    lidoEm = Date.now();
    guardarCache();
  }

  const souAdmin = () => !!currentUser && [currentUser.role,currentUser.profileRole].some(role => String(role || '').toLowerCase() === 'admin');
  const souProfessor = () => !!currentUser && !souAdmin() &&
    String(currentUser.profileRole || currentUser.role || '').toLowerCase() === 'teacher';
  async function bloqueadoParaMim() {
    if (!souProfessor()) return false;
    await ler(false);
    return bloqueado(currentUser.id);
  }
  async function recusarSeBloqueado() {
    if (!(await bloqueadoParaMim())) return false;
    toast('🔒 A edição das suas notas está bloqueada pelo administrador.', 'error', 5000);
    return true;
  }

  // ── Estado de lançamento ────────────────────────────────────────────
  function resumo(estados, tri) {
    if (!estados.length) return { cor: 'var(--tx3)', texto: '— Sem turmas atribuídas no horário' };
    const contagem = x => tri ? x.contagemTrimestres[tri] : x.comNotas;
    const nome = x => x.classeLabel + ' ' + x.turma + ' · ' + (x.disciplina || 'sem disciplina');
    const lancadas = estados.filter(x => contagem(x) > 0);
    if (lancadas.length === estados.length) {
      return { cor: '#22c55e', texto: 'Notas lançadas em todas as turmas (' + lancadas.length + '/' + estados.length + ')' };
    }
    const emFalta = estados.filter(x => contagem(x) === 0).map(x => nome(x));
    const nada = lancadas.length === 0;
    return {
      cor: nada ? '#ef4444' : '#f59e0b',
      texto: (nada ? 'Ainda não lançou. ' : 'Notas lançadas em ' + lancadas.length + ' de ' + estados.length + ' turmas. ') + 'Em falta: ' + emFalta.join('; ')
    };
  }

  function actualizarBotaoTodos() {
    const b = document.getElementById('btn-bloquear-todos-profs');
    if (!b) return;
    const tudo = estado.todos && !estado.desbloqueados.length;
    b.textContent = tudo ? '🔓 Desbloquear notas de todos' : '🔒 Bloquear notas de todos';
    b.dataset.accao = tudo ? 'desbloquear' : 'bloquear';
  }

  async function decorar(el, profs) {
    const versao = ++versaoDesenho;
    // A cache de 10 s é suficiente para a apresentação; o servidor continua a impor o bloqueio.
    await ler(false);
    if (versao !== versaoDesenho) return;
    actualizarBotaoTodos();

    const tri = Number(document.getElementById('prof-status-tri')?.value || 0);
    const links = Array.from(el.querySelectorAll('.btn-open-teacher'));
    const professores = new Map();

    links.forEach(link => {
      const p = profs.find(x => String(x.id || x.nome) === link.dataset.teacher);
      if (p) professores.set(String(p.id || p.nome), p);
    });

    const dadosLocais = await _sgeTeacherLocalData();
    if (versao !== versaoDesenho) return;

    const estadosPorProfessor = new Map(await Promise.all(
      Array.from(professores.entries()).map(async ([key, p]) => [
        key,
        await _sgeTeacherLaunchStatus(p, dadosLocais)
      ])
    ));

    const lancaram = Array.from(estadosPorProfessor.values()).filter(estados =>
      estados.some(x => (tri ? x.contagemTrimestres[tri] : x.comNotas) > 0)
    ).length;

    let totalBox = el.querySelector('.prof-launch-total');
    if (!totalBox) {
      totalBox = document.createElement('div');
      totalBox.className = 'prof-launch-total';
      totalBox.style.cssText = 'font-size:13px;font-weight:600;margin:8px 0 12px;padding:9px;border-radius:6px;background:var(--bg2)';
      el.prepend(totalBox);
    }
    totalBox.textContent = 'Professores que lançaram notas: ' + lancaram + ' / ' + professores.size;

    for (const link of links) {
      const p = profs.find(x => String(x.id || x.nome) === link.dataset.teacher);
      const linha = Array.from(el.children).find(c => c.contains(link));
      if (!p || !linha) continue;
      const estados = estadosPorProfessor.get(String(p.id || p.nome)) || [];
      const lancou = estados.some(x => (tri ? x.contagemTrimestres[tri] : x.comNotas) > 0);
      const filtroLancamento = (window._sgeDiscProfFilters || {}).launch || '';
      linha.style.display = (filtroLancamento === 'lancou' && !lancou || filtroLancamento === 'nao-lancou' && lancou) ? 'none' : '';

      const obs = document.createElement('div');
      obs.className = 'prof-obs';
      obs.style.cssText = 'font-size:11px;margin-top:4px;color:var(--tx3)';
      obs.textContent = 'A verificar notas...';
      (linha.firstElementChild || linha).appendChild(obs);

      const botao = document.createElement('button');
      botao.type = 'button';
      botao.className = 'btn btn-xs prof-lock';

      if (p._uid) {
        const esta = bloqueado(p._uid);
        botao.classList.add(esta ? 'btn-g' : 'btn-d');
        botao.textContent = esta ? 'Desbloquear notas' : 'Bloquear notas';
        botao.addEventListener('click', () => aplicar(botao, alterar(estado, p._uid, !esta),
          (esta ? 'Edição desbloqueada: ' : 'Edição bloqueada: ') + p.nome));
      } else {
        botao.classList.add('btn-s');
        botao.disabled = true;
        botao.textContent = 'Sem conta';
        botao.title = 'Este professor não tem conta aprovada no sistema.';
      }

      linha.appendChild(botao);

      const r = resumo(estados, tri);
      obs.textContent = r.texto;
      obs.style.color = r.cor;
    }
  }

  async function aplicar(botao, novo, mensagem) {
    botao.disabled = true;
    try {
      await gravar(novo);
      toast(mensagem, 'success');
    } catch (e) {
      toast('Não foi possível alterar o bloqueio: ' + e.message, 'error', 6000);
    }
    botao.disabled = false;
    actualizarBotaoTodos();
    await loadDefProfDiscs();
  }

  document.getElementById('btn-bloquear-todos-profs')?.addEventListener('click', ev => {
    if (!souAdmin()) return;
    const bloquear = ev.currentTarget.dataset.accao !== 'desbloquear';
    if (!confirm((bloquear ? 'Bloquear' : 'Desbloquear') + ' a edição de notas de TODOS os professores?')) return;
    aplicar(ev.currentTarget, { todos: bloquear, bloqueados: [], desbloqueados: [] },
      bloquear ? 'Edição bloqueada para todos os professores.' : 'Edição desbloqueada para todos os professores.');
  });
  document.getElementById('prof-status-tri')?.addEventListener('change', () => loadDefProfDiscs());

  window.sgeProfessores = { decorar, bloqueadoParaMim, recusarSeBloqueado, ler, _teste: { bloqueado, alterar, normalizar, resumo } };
})();

})();
