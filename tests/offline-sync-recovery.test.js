import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const sync = fs.readFileSync(new URL('../js/sge-sync.js', import.meta.url), 'utf8');
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const init = fs.readFileSync(new URL('../js/supabase-init.js', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const teachers = fs.readFileSync(new URL('../Sistema_Gestao_Professores (11).html', import.meta.url), 'utf8');

test('falhas transitórias de rede não activam bloqueio permanente da geração', () => {
  assert.match(sync, /function _isTransientGenerationError\(error\)/);
  assert.match(sync, /navigator\.onLine === false/);
  assert.match(sync, /failed to fetch\|fetch failed\|network\|timeout/);
  assert.match(sync, /\[0,408,425,429,500,502,503,504\]/);
  // Tolerar CRLF e pequenas variações de espaços sem enfraquecer os limites do bloco.
  const catchMatch = sync.match(/\}\)\(\)\.catch\(error\s*=>\s*\{\s*_resetGenerationCheckedAt\s*=\s*0;/);
  const catchStart = catchMatch ? catchMatch.index : -1;
  const tail = catchStart >= 0 ? sync.slice(catchStart) : '';
  const finallyMatch = tail.match(/\}\)\.finally\s*\(\s*\(\)\s*=>\s*\{/);
  const catchEnd = finallyMatch ? catchStart + finallyMatch.index : -1;
  assert.ok(catchStart >= 0 && catchEnd > catchStart, 'bloco de tratamento da validação encontrado');
  const handler = sync.slice(catchStart, catchEnd);
  const transient = handler.indexOf('if (_isTransientGenerationError(error))');
  const permanent = handler.indexOf('_resetGenerationBlocked = true');
  assert.ok(transient >= 0 && permanent > transient, 'só erros não transitórios bloqueiam a sincronização');
  assert.match(handler, /_scheduleResetGenerationRetry\(\)/);
});

test('a recuperação tenta validar a geração antes de reenviar dados pendentes', () => {
  const onlineStart = sync.indexOf("window.addEventListener('online', () => {", sync.indexOf('// Reconexão automática: validar primeiro'));
  const onlineEnd = sync.indexOf('\n  });', onlineStart);
  const handler = sync.slice(onlineStart, onlineEnd);
  assert.match(handler, /_resetGenerationCheckedAt = 0/);
  assert.match(handler, /await _ensureResetGeneration\(\)/);
  assert.ok(handler.indexOf('await _ensureResetGeneration()') < handler.indexOf('await _flushPendingDeletes()'));
  assert.match(handler, /if \(!_inicializado\)\s*\{\s*await _arrancar\(\)/);
});

test('as alterações e eliminações continuam persistidas localmente para recuperação', () => {
  assert.match(sync, /_prepareLocalWrite[\s\S]*?_syncPending: true/);
  assert.match(sync, /sync_deletions/);
  assert.match(sync, /_flushPendingDeletes\(\)/);
  assert.match(sync, /_dbAll\('sync_deletions'\)/);
});

test('o Service Worker publica uma nova versão para renovar a cache dos scripts', () => {
  assert.match(sw, /sge-v6\.10-offline-cache-query-fix-20261220/);
});

test('a instalação principal aponta exclusivamente para a MCN', () => {
  assert.match(init, /https:\/\/rqmkhnzuovpcgrsbbcdm\.supabase\.co/);
  assert.match(init, /projectId: 'rqmkhnzuovpcgrsbbcdm'/);
  assert.doesNotMatch(init, /fffnlfuaivihjyychffy/);
  assert.match(init, /storageKey: 'sb-rqmkhnzuovpcgrsbbcdm-auth-token'/);
  assert.match(app, /indexedDB\.open\('SGEv4_MCN_rqmkhnzuovpcgrsbbcdm'/);
  assert.doesNotMatch(app, /indexedDB\.open\('SGEv4'/);
});

test('as filas e marcadores locais são separados por projecto', () => {
  assert.match(sync, /sge_reset_generation_rqmkhnzuovpcgrsbbcdm/);
  assert.match(sync, /sge_sync_pending_rqmkhnzuovpcgrsbbcdm_/);
  assert.match(sync, /sge_adm_permissoes_tabs_acesso_rqmkhnzuovpcgrsbbcdm/);
  assert.match(app, /sge_adm_lastSyncAt_rqmkhnzuovpcgrsbbcdm/);
});

test('o módulo de professores não reutiliza nem publica o roster antigo', () => {
  assert.match(teachers, /rh_prof_v2_rqmkhnzuovpcgrsbbcdm/);
  assert.match(teachers, /profs:\[\],hs:\[\],extra:\[\]/);
  assert.doesNotMatch(teachers, /\bD0\b/);
  assert.doesNotMatch(teachers, /fffnlfuaivihjyychffy|sb-fffnlfuaivihjyychffy/);
  assert.match(teachers, /sb-rqmkhnzuovpcgrsbbcdm-auth-token/);
  assert.match(teachers, /addEventListener\('online'/);
  assert.match(teachers, /Sessão administrativa previamente validada/);
  assert.match(teachers, /'x-sge-generation':String\(remoteGeneration\)/);
  assert.match(teachers, /sb-rqmkhnzuovpcgrsbbcdm-auth-token/);
});

test('o Service Worker disponibiliza o módulo de professores e a navegação exacta offline', () => {
  assert.match(sw, /Sistema_Gestao_Professores%20\(11\)\.html/);
  assert.match(sw, /mammoth@1\.6\.0/);
  assert.match(sw, /caches\.match\(req, \\{ ignoreSearch: true \\}\\)/);
});

test('os scripts inline do módulo de professores mantêm sintaxe JavaScript válida', () => {
  const scripts = [...teachers.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length >= 2, 'scripts inline encontrados');
  scripts.forEach((source, index) => new vm.Script(source, { filename: 'teachers-inline-' + index + '.js' }));
});


test('o módulo de professores bloqueia bootstrap e envio local sem confirmação explícita', () => {
  assert.match(teachers, /const ROSTER_STATE_KEY='rh_prof_v2_ready_rqmkhnzuovpcgrsbbcdm'/);
  assert.match(teachers, /if\(!booted\|\|!cloudRosterReady\)return/);
  assert.match(teachers, /if\(!cloudRosterReady\)[\s\S]*?if\(!manual\)throw new Error/);
  assert.match(teachers, /saveRemote\(\{manual:true\}\)/);
  assert.match(teachers, /Ainda não foi possível confirmar se a MCN já tem uma lista central/);
  assert.match(teachers, /A primeira publicação exige confirmação no botão/);
  assert.doesNotMatch(teachers, /await saveRemote\(\);\s*show\(\);\s*status\('✓ Primeira lista enviada/);
});

test('alterações locais não validadas são preservadas e não entram na fila automática', () => {
  assert.match(teachers, /LOCAL_DIRTY_KEY='rh_prof_v2_local_dirty_rqmkhnzuovpcgrsbbcdm'/);
  assert.match(teachers, /else if\(!c\)\{?localStorage\.setItem\(LOCAL_DIRTY_KEY,'1'\)/);
  assert.match(teachers, /else if\(!cloudRosterReady\&\&\(pending\|\|localDirty\)\)/);
  assert.match(teachers, /Nada foi enviado nem substituído/);
});

test('mudança de geração arquiva dados locais antes de os isolar', () => {
  assert.match(teachers, /_archive_generation_/);
  assert.match(teachers, /localStorage\.setItem\(archiveKey,oldData\)/);
  assert.match(teachers, /não foi possível arquivar os dados locais anteriores/);
  assert.match(teachers, /localStorage\.removeItem\(ROSTER_STATE_KEY\)/);
});


test('a geração anterior é comparada antes de actualizar o marcador local', () => {
  const comparison = teachers.indexOf('if(remoteGeneration!==localGeneration)');
  const marker = teachers.indexOf('localStorage.setItem(GENERATION_KEY,String(remoteGeneration))');
  assert.ok(comparison >= 0 && marker > comparison, 'a comparação deve ocorrer antes da escrita da nova geração');
  assert.equal(teachers.match(/localStorage\.setItem\(GENERATION_KEY,String\(remoteGeneration\)\)/g)?.length, 1);
});


test('o Service Worker não exclui o domínio Netlify da aplicação do cache offline', () => {
  const start = sw.indexOf('const BYPASS_DOMAINS = [');
  const end = sw.indexOf('];', start);
  assert.ok(start >= 0 && end > start, 'lista de domínios excluídos encontrada');
  const bypassSource = sw.slice(start, sw.indexOf('function _isApiRequest', start));
  assert.doesNotMatch(bypassSource, /'netlify\.app'/);
  const sandbox = { URL };
  vm.runInNewContext(bypassSource + '\nthis.shouldBypass = _shouldBypass;', sandbox);
  assert.equal(sandbox.shouldBypass('https://sge152515unificado.netlify.app/index.html'), false);
  assert.equal(sandbox.shouldBypass('https://rqmkhnzuovpcgrsbbcdm.supabase.co/rest/v1/profiles'), true);
  assert.equal(sandbox.shouldBypass('https://evil-supabase.co/rest/v1/profiles'), false);
  assert.ok(sw.includes("caches.match(req, { ignoreSearch: true })"));
  assert.ok(sw.includes("caches.match('/index.html', { ignoreSearch: true })"));
});

test('as bibliotecas do módulo de professores usam URLs incluídas no pré-cache', () => {
  const precache = sw.slice(sw.indexOf('const PRECACHE_ASSETS'), sw.indexOf('// Domínios que NUNCA'));
  for (const url of [
    'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js'
  ]) {
    assert.ok(teachers.includes(url), 'o módulo declara ' + url);
    assert.ok(precache.includes(url), 'o Service Worker pré-cacheia ' + url);
  }
});

test('Força de Trabalho respeita a opção global de desligar a sincronização automática', () => {
  assert.ok(teachers.includes('function autoSyncInterval(){'));
  assert.ok(teachers.includes('function autoSyncEnabled(){return autoSyncInterval()>0;}'));
  assert.ok(teachers.includes("localStorage.getItem('sge_autosync_interval')"));
  assert.ok(teachers.includes('const allowed=[300000,1800000,3600000,86400000,0]'));
  assert.ok(teachers.includes('if(!booted||!cloudRosterReady||!autoSyncEnabled())return;'));
  assert.ok(teachers.includes('const delay=autoSyncInterval();'));
  assert.ok(teachers.includes('},delay);'));
  assert.ok(teachers.includes('if(autoSyncEnabled()){'));
  assert.ok(teachers.includes('A sincronização automática está desligada; nada foi enviado.'));
  assert.ok(teachers.includes('saveRemote({manual:true})'));
});
