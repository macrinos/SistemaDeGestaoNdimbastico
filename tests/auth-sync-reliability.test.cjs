'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = file => fs.readFileSync(require.resolve('../' + file), 'utf8');
const auth = read('js/sge-auth.js');
const app = read('js/app.js');
const sync = read('js/sge-sync.js');
const html = read('index.html');

test('falha ou demora do Realtime não bloqueia a abertura de uma sessão já validada', () => {
  const start = auth.indexOf('function startAccessWatch(userId, user)');
  const end = auth.indexOf('const OFFLINE_CREDENTIAL_KEY', start);
  const watch = auth.slice(start, end);
  assert.match(watch, /return Promise\.resolve\(true\)/);
  assert.match(watch, /startAccessFallbackWatch\(id, user, 5000\)/);
  const failure = watch.slice(watch.indexOf("status === 'CHANNEL_ERROR'"));
  assert.match(failure, /fallback\(\)/);
  assert.doesNotMatch(failure, /revokeCurrentAccess/);
});

test('quando Realtime falha, as permissões continuam a ser revalidadas por REST', () => {
  const start = auth.indexOf('async function verifyAccessSnapshot');
  const end = auth.indexOf('function startAccessWatch', start);
  const fallback = auth.slice(start, end);
  assert.match(fallback, /from\('profiles'\)/);
  assert.match(fallback, /from\('teacher_permissions'\)/);
  assert.match(fallback, /Tempo limite ao revalidar/);
  assert.match(fallback, /Falhas de transporte não equivalem a revogação/);
  assert.match(fallback, /startAccessFallbackWatch\(userId, user, 60000\)/);
});

test('a sincronização manual drena automaticamente lotes incrementais restantes', () => {
  assert.match(app, /const maxLotes = 8/);
  assert.match(app, /while \(recebido && recebido\.partial && recebido\.reason === 'change-log-backlog'/);
  assert.match(app, /A receber alterações restantes/);
});

test('a sincronização repete apenas falhas transitórias e não contorna erros de autorização', () => {
  assert.match(app, /const isTransient = error =>/);
  assert.match(app, /\[0,408,425,429,500,502,503,504\]/);
  assert.match(app, /if \(code === '42501' \|\| status === 401 \|\| status === 403\) return false/);
  assert.match(app, /401\/403\/42501 e restantes erros/);
  assert.match(app, /const semPermissao = erros\.some/);
  assert.match(app, /Os dados continuam guardados neste dispositivo/);
});

test('o HTML força o browser a carregar os módulos corrigidos', () => {
  assert.match(html, /js\/app\.js\?v=first-login-recovery-v3-20270102/);
  assert.match(html, /js\/sge-auth\.js\?v=first-login-recovery-v3-20270102/);
});

test('o serviço expõe os detalhes das falhas sem perder a contagem de operações', () => {
  assert.match(sync, /falhasDetalhe: result\.falhas/);
  assert.match(app, /Array\.isArray\(resultado\.falhasDetalhe\)/);
  assert.match(app, /const numeroFalhasEnvio = Number\(resultado && resultado\.falhas \|\| 0\)/);
});

test('a subscrição Realtime activa mantém também um heartbeat REST de permissões', () => {
  const start = auth.indexOf('function startAccessWatch(userId, user)');
  const end = auth.indexOf('const OFFLINE_CREDENTIAL_KEY', start);
  const watch = auth.slice(start, end);
  assert.match(watch, /startAccessFallbackWatch\(id, user, 60000\)/);
  assert.ok(watch.indexOf("status === 'SUBSCRIBED'") < watch.lastIndexOf('startAccessFallbackWatch(id, user, 60000)'));
});

test('a sincronização manual aguarda e repete quando outra sincronização já está em curso', () => {
  assert.match(app, /resultado\.reason === 'sync-in-progress'/);
  assert.match(app, /Outra sincronização está a terminar\. A aguardar/);
  assert.match(app, /tentativa < 5/);
});


test('a aba Professores inclui professores registados na planificação mesmo sem horário', () => {
  const start = app.indexOf('async function loadDefProfDiscs');
  const end = app.indexOf('\n}', start);
  const loader = app.slice(start, end);
  assert.match(loader, /roster\.planificacaoDocente/);
  assert.match(loader, /row\.professorNome\|\|row\.nomeExcel\|\|row\.nome/);
  assert.match(loader, /teacherCandidates\.push/);
  assert.doesNotMatch(loader, /\.filter\(p=>_sgeTeacherHasClassOrSchedule/);
});

test('a inclusão pela planificação respeita professores eliminados e evita duplicados', () => {
  const start = app.indexOf('async function loadDefProfDiscs');
  const end = app.indexOf('\n}', start);
  const loader = app.slice(start, end);
  assert.match(loader, /removedTeacherIds\.has\(id\)/);
  assert.match(loader, /const same=teacherCandidates\.find\(p=>\(id&&String\(p\.id\|\|'\'\)===id\)\|\|_sgeNormTeacherName\(p\.nome\)===_sgeNormTeacherName\(name\)\)/);
  assert.match(loader, /if\(same\)\{/);
  assert.match(loader, /knownTeacherIds\.add\(id\)/);
  assert.match(loader, /knownTeacherNames\.add\(_sgeNormTeacherName\(name\)\)/);
});


test('o primeiro acesso docente só revela a interface depois de proteger a cache local', () => {
  const start = app.indexOf('async function iniciarSessaoUI(user, authGeneration)');
  const end = app.indexOf('\nwindow._sgeStartSession', start);
  const startup = app.slice(start, end);
  const restrict = startup.indexOf('() => _sgeRestrictTeacherLocalCache()');
  const reveal = startup.indexOf("document.getElementById('login-screen').style.display = 'none'");
  assert.ok(start >= 0 && end > start && restrict >= 0 && reveal > restrict);
  assert.ok(startup.includes('protecção da cache local do professor'));
});

test('a quarentena de notas no primeiro acesso tem limite e mantém o acesso fechado em caso de falha', () => {
  const marker = auth.indexOf('Validação da autorização pedagógica antes de abrir a sessão');
  const end = auth.indexOf("if (typeof window._sgeStartSession !== 'function')", marker);
  const block = auth.slice(marker - 500, end);
  assert.ok(block.includes('await withTimeout('));
  assert.ok(block.includes('15000'));
  assert.ok(block.includes('window.__SGE_ACCESS_REVOKED = true'));
  assert.ok(!block.includes('await revokeCurrentAccess'));
});

test('a eliminação em lote preserva apenas registos ambíguos e continua nos restantes', () => {
  const fs = require('node:fs');
  const manage = fs.readFileSync(require('node:path').join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const start = manage.indexOf('if(action==="delete_generated_accounts")');
  const end = manage.indexOf('if(action==="generate_teacher_accounts")', start);
  const block = manage.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(block.includes('staffKeyCounts'));
  assert.ok(block.includes('reportedDuplicateStaff'));
  assert.ok(block.includes('if(matches.length>1)'));
  assert.ok(block.includes('failed.push'));
  assert.ok(block.includes('continue'));
});


test('os módulos de arranque alterados mantêm sintaxe JavaScript válida', () => {
  assert.doesNotThrow(() => new Function(app), 'js/app.js');
  assert.doesNotThrow(() => new Function(auth), 'js/sge-auth.js');
});


test('o dashboard não bloqueia a libertação do ecrã de autenticação', () => {
  const start = app.indexOf('async function iniciarSessaoUI(user, authGeneration)');
  const end = app.indexOf('\nwindow._sgeStartSession', start);
  const startup = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(startup, /setTimeout\(\(\) => \{[\s\S]*?onLoad\('dashboard'\)[\s\S]*?\}, 0\)/);
});


test('a restauração inicial da sessão tem limite global e recupera o ecrã de login', () => {
  assert.match(auth, /initialAuthWatchdog = setTimeout/);
  assert.match(auth, /\}, 50000\)/);
  assert.match(auth, /withTimeout\(\s*enterWithSession\(data\.session, entryGeneration\),\s*45000/);
  assert.match(auth, /invalidateSessionEntry\(entryGeneration\)/);
  assert.match(auth, /function beginSessionEntry\(\)/);
});

test('uma sessão atrasada não pode abrir a interface depois de ser cancelada', () => {
  assert.match(auth, /window\.__SGE_AUTH_ENTRY_GENERATION = sessionEntryGeneration/);
  assert.match(app, /async function iniciarSessaoUI\(user, authGeneration\)/);
  assert.match(app, /if \(!authEntryIsCurrent\(\)\) throw new Error/);
  assert.match(app, /window\._sgeStartSession = async function\(user, authGeneration\)/);
});

test('a quarentena docente não executa o backfill geral no primeiro acesso móvel', () => {
  const start = sync.indexOf('async function _quarentenarNotasSemAcesso');
  const end = sync.indexOf('// ════════════════════════════════════════════════════════════════', start);
  const block = sync.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(block, /await _ensurePendingQueueLoaded\(\)/);
  assert.match(block, /window\.dbAllStrict\('sync_queue'\)/);
  assert.match(block, /window\.dbAllStrict\('sync_deletions'\)/);
  assert.match(block, /window\.dbAllStrict\('notas'\)/);
  assert.match(block, /note\._syncPending/);
  const earlyReturn = block.indexOf('if (!queueById.size && !pendingDeletes.length)');
  const studentsRead = block.indexOf("window.dbAllStrict('alunos')");
  const usersRead = block.indexOf("window.dbAllStrict('users')");
  assert.ok(earlyReturn >= 0 && studentsRead > earlyReturn && usersRead > earlyReturn);
});


test('definir a palavra-passe inicial continua a sessão sem obrigar um segundo login', () => {
  const start = auth.indexOf("modal.querySelector('#sge-invite-save')");
  const end = auth.indexOf('\n  }\n\n  function isNetworkFailure', start);
  const block = auth.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /withTimeout\(\s*client\.auth\.updateUser/);
  assert.match(block, /client\.auth\.getSession\(\)/);
  assert.match(block, /enterWithSession\(sessionResult\.session, entryGeneration\)/);
  assert.doesNotMatch(block, /await client\.auth\.signOut\(\)/);
});
