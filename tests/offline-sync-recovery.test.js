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

test('recuperar a ligação não inicia sincronização remota automática', () => {
  const marker = sync.indexOf('// Reconexão automática: validar primeiro');
  const onlineStart = sync.indexOf("window.addEventListener('online', () => {", marker);
  const onlineEnd = sync.indexOf('\n  });', onlineStart);
  assert.ok(marker >= 0 && onlineStart > marker && onlineEnd > onlineStart, 'listener online encontrado');
  const handler = sync.slice(onlineStart, onlineEnd);
  assert.match(handler, /Ligação restaurada\. Os dados locais permanecem intactos/);
  assert.doesNotMatch(handler, /_ensureResetGeneration|_flushPendingDeletes|sincronizarTudo|sincronizacaoInicial|_arrancar/);
});

test('as alterações e eliminações continuam persistidas localmente para recuperação', () => {
  assert.match(sync, /_prepareLocalWrite[\s\S]*?_syncPending: true/);
  assert.match(sync, /sync_deletions/);
  assert.match(sync, /_flushPendingDeletes\(\)/);
  assert.match(sync, /_dbAll\('sync_deletions'\)/);
});

test('o Service Worker publica uma nova versão para renovar a cache dos scripts', () => {
  // A versão muda em cada publicação; o que importa é existir uma versão datada
  // que dá nome às caches, para que os scripts novos substituam os antigos.
  const version = sw.match(/const SW_VERSION = '(sge-[a-z0-9.-]+)'/);
  assert.ok(version, 'SW_VERSION deve identificar a versão activa das caches do Service Worker');
  assert.match(sw, /const CACHE_STATIC = SW_VERSION \+ '-static'/);
  assert.match(sw, /const CACHE_PAGES = SW_VERSION \+ '-pages'/);
  assert.match(sw, /const CACHE_API = SW_VERSION \+ '-api'/);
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
  assert.doesNotMatch(teachers, /addEventListener\(['"]online['"]/);
  // A confiança local só é gravada depois de validar a sessão e o perfil de administrador activo.
  assert.match(teachers, /TRUST_KEY='sge_teachers_admin_session_rqmkhnzuovpcgrsbbcdm'/);
  assert.match(teachers, /profile\.role!=='admin'\|\|profile\.status!=='active'/);
  assert.ok(teachers.indexOf("profile.role!=='admin'") < teachers.indexOf('localStorage.setItem(TRUST_KEY'),
    'o perfil de administrador deve ser validado antes de gravar a confiança local');
  assert.match(teachers, /'x-sge-generation':String\(remoteGeneration\)/);
  assert.match(teachers, /sb-rqmkhnzuovpcgrsbbcdm-auth-token/);
});

test('o Service Worker guarda páginas e recursos do módulo de professores depois de os carregar', () => {
  assert.match(app, /encodeURIComponent\('Sistema_Gestao_Professores \(11\)\.html'\)/);
  assert.match(teachers, /mammoth@1\.6\.0/);
  assert.match(sw, /req\.mode === 'navigate'[\s\S]*?caches\.open\(CACHE_PAGES\)\.then\(function\(c\) \{ c\.put\(req, clone\); \}\)/);
  assert.ok(sw.includes('const isStatic = /\\.(js|css|woff2?'));
  assert.match(sw, /caches\.open\(CACHE_STATIC\)\.then\(function\(c\) \{ c\.put\(req, clone\); \}\)/);
});

test('os scripts inline do módulo de professores mantêm sintaxe JavaScript válida', () => {
  const scripts = [...teachers.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length >= 2, 'scripts inline encontrados');
  scripts.forEach((source, index) => new vm.Script(source, { filename: 'teachers-inline-' + index + '.js' }));
});


test('o módulo de professores bloqueia bootstrap e envio local sem confirmação explícita', () => {
  assert.match(teachers, /const ROSTER_STATE_KEY='rh_prof_v2_ready_rqmkhnzuovpcgrsbbcdm'/);
  assert.match(teachers, /if\(!cloudRosterReady\)[\s\S]*?if\(!manual\)throw new Error/);
  assert.match(teachers, /if\(!cloudRosterReady\)[\s\S]*?if\(!manual\)throw new Error/);
  assert.match(teachers, /saveRemote\(\{manual:true\}\)/);
  assert.match(teachers, /Ainda não foi possível confirmar se a MCN já tem uma lista central/);
  assert.match(teachers, /A primeira publicação exige confirmação no botão/);
  assert.doesNotMatch(teachers, /await saveRemote\(\);\s*show\(\);\s*status\('✓ Primeira lista enviada/);
});

test('alterações locais ficam guardadas e aguardam sincronização manual', () => {
  assert.match(teachers, /LOCAL_DIRTY_KEY='rh_prof_v2_local_dirty_rqmkhnzuovpcgrsbbcdm'/);
  assert.match(teachers, /localStorage\.setItem\(KEY,JSON\.stringify\(DB\)\)/);
  assert.match(teachers, /else if\(!c\)\{localStorage\.setItem\(LOCAL_DIRTY_KEY,'1'\)\}/);
  // save() nunca agenda operações remotas: o gancho de fila é uma função vazia.
  assert.ok(teachers.includes('window.__SGE_TEACHERS_QUEUE_SYNC=function(){};'));
  assert.match(teachers, /A sincronização automática está desligada; nada foi enviado\. Use ☁️ Sync para sincronizar manualmente\./);
  assert.match(teachers, /Nenhum dado foi enviado\./);
  assert.match(teachers, /Nenhum dado local foi enviado ou substituído\./);
});

test('mudança de geração arquiva dados locais antes de os isolar', () => {
  assert.match(teachers, /_archive_generation_/);
  assert.match(teachers, /localStorage\.setItem\(archiveKey,oldData\)/);
  assert.match(teachers, /não foi possível arquivar os dados locais anteriores/);
  assert.match(teachers, /localStorage\.removeItem\(ROSTER_STATE_KEY\)/);
});


test('a geração anterior é comparada antes de actualizar o marcador local', () => {
  const comparison = teachers.indexOf('if(generation!==localGeneration)');
  const archive = teachers.indexOf("archiveKey=KEY+'_archive_generation_'+localGeneration");
  const marker = teachers.indexOf('localStorage.setItem(GENERATION_KEY,String(generation))');
  assert.ok(comparison >= 0 && marker > comparison, 'a comparação deve ocorrer antes da escrita da nova geração');
  assert.ok(archive > comparison && archive < marker, 'os dados locais devem ser arquivados antes de actualizar o marcador');
  assert.equal(teachers.match(/localStorage\.setItem\(GENERATION_KEY,String\(generation\)\)/g)?.length, 1);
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
  assert.ok(sw.includes("async function _matchOfflinePage(request)"));
  assert.ok(sw.includes("const pages = await caches.open(CACHE_PAGES)"));
  assert.ok(sw.includes("return staticCache.match(request, { ignoreSearch: true })"));
  assert.ok(sw.includes("caches.match(req, { ignoreSearch: true })"));
});

test('as bibliotecas do módulo de professores são elegíveis para cache após carregamento online', () => {
  for (const url of [
    'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js'
  ]) {
    assert.ok(teachers.includes(url), 'o módulo declara ' + url);
  }
  assert.ok(sw.includes('const isStatic = /\\.(js|css|woff2?'));
  assert.match(sw, /caches\.open\(CACHE_STATIC\)\.then\(function\(c\) \{ c\.put\(req, clone\); \}\)/);
});

test('Força de Trabalho mantém a sincronização automática permanentemente desligada', () => {
  assert.ok(teachers.includes('function autoSyncEnabled(){return false;}'));
  assert.ok(teachers.includes('saveRemote({manual:true})'));
  // A consulta remota só existe dentro do clique em ☁️ Sync (uma definição e uma chamada).
  assert.equal(teachers.match(/refreshRemote\(/g)?.length, 2);
  assert.ok(teachers.indexOf("syncButton.addEventListener('click'") < teachers.indexOf('await refreshRemote()'),
    'refreshRemote só pode ser chamado pelo botão Sync');
  assert.doesNotMatch(teachers, /addEventListener\(['"](online|offline|focus|visibilitychange|pageshow)['"]/);
  assert.doesNotMatch(teachers, /setInterval\s*\(/);
  assert.match(teachers, /Não foram feitas consultas ao Supabase\. A validação e sincronização remotas só acontecem quando carregar em ☁️ Sync\./);
});
