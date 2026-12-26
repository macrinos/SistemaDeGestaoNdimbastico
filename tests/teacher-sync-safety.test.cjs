'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
const userAdmin = fs.readFileSync(path.join(__dirname, '..', 'js', 'sge-user-admin.js'), 'utf8');
const authConfig = html.match(/auth:\{[^}]+\}/);
assert.ok(authConfig, 'Configuração de autenticação Supabase não encontrada.');

test('o arranque não executa consultas nem refresh automático ao Supabase', () => {
  const startAt = html.indexOf('async function start(){');
  const endAt = html.indexOf('const syncButton=btn();', startAt);
  assert.ok(startAt >= 0 && endAt > startAt, 'Função start() não encontrada.');
  const start = html.slice(startAt, endAt);
  assert.doesNotMatch(start, /client\.from\(|client\.functions\.invoke\(|client\.auth\.getSession\(/);
  assert.match(authConfig[0], /autoRefreshToken:false/);
  assert.match(authConfig[0], /detectSessionInUrl:false/);
});

test('a validação remota só é chamada pelo botão de sincronização manual', () => {
  const handlerAt = html.indexOf('const syncButton=btn();');
  const startAt = html.indexOf('async function start(){');
  const handler = html.slice(handlerAt, html.indexOf('start().catch', handlerAt));
  assert.match(handler, /await validateRemoteAccess\(\)/);
  assert.match(handler, /await refreshRemote\(\{manual:true\}\)/);
  assert.ok(handler.indexOf('await refreshRemote({manual:true})') < handler.indexOf('await saveRemote({manual:true})'),
    'A lista central deve ser consultada antes de enviar dados locais.');
  assert.equal((html.match(/await validateRemoteAccess\(\)/g) || []).length, 1);
  assert.ok(startAt >= 0);
});

test('o envio bloqueia listas locais vazias ou inválidas', () => {
  assert.match(html, /if\(!Array\.isArray\(DB\.profs\)\)throw new Error/);
  assert.match(html, /if\(DB\.profs\.length===0&&remoteRosterHasOperationalData&&!allowSettingsOnlyForThisSave\)throw new Error/);
});

test('refreshRemote comunica falha e impede o envio subsequente', () => {
  const at = html.indexOf('async function refreshRemote(options){');
  const end = html.indexOf('window.__SGE_TEACHERS_QUEUE_SYNC', at);
  assert.ok(at >= 0 && end > at, 'refreshRemote() não encontrada.');
  const fn = html.slice(at, end);
  assert.match(fn, /return true;/);
  assert.match(fn, /return false;/);
});

test('a eliminação de professor exige VIP, versão actual e vínculo exacto da conta', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  assert.match(source, /"delete_teacher","clear_teacher_schedules"/);
  assert.ok(source.includes('if(!isVip)return response(403,{error:"Apenas o Administrador VIP pode eliminar professores."}'));
  assert.match(source, /if\(!authUserId\)\{[\s\S]*?\.eq\("teacher_id",teacherId\)\.maybeSingle\(\)/);
  assert.ok(source.includes('profile.role!=="teacher"||String(profile.teacher_id||"")!==teacherId'));
  assert.match(source, /auth\.admin\.getUserById\(authUserId\)/);
  assert.match(source, /auth\.admin\.deleteUser\(authUserId\)/);
  assert.match(source, /restoreAccountSnapshots\(db,snapshots,authUserId\)/);
});

test('as operações administrativas aceitam timestamps equivalentes e rejeitam versões diferentes', () => {
  const sameTimestamp = (a, b) => {
    const left = Date.parse(String(a ?? ''));
    const right = Date.parse(String(b ?? ''));
    return Number.isFinite(left) && Number.isFinite(right) && left === right;
  };
  assert.equal(sameTimestamp('2026-12-23T21:41:17.353Z', '2026-12-23T21:41:17.353+00:00'), true);
  assert.equal(sameTimestamp('2026-12-23T21:41:17.353Z', '2026-12-23T21:41:18.353+00:00'), false);
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  assert.match(source, /function sameTimestamp\(a:unknown,b:unknown\)/);
  assert.equal((source.match(/if\(!sameTimestamp\(old\.updated_at,expectedUpdatedAt\)\)/g) || []).length, 3);
});

test('a eliminação preserva o horário como Sem professor e remove referências operacionais', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  assert.match(source, /nome:"Sem professor"/);
  assert.match(source, /next\.profs=next\.profs\.filter/);
  assert.match(source, /next\.forcaTrabalho=.*operacionalProfessorId/);
  assert.match(source, /next\.dtm\[key\]=null/);
  assert.match(source, /next\.removedTeacherAccountIds=\[\.\.\.new Set/);
  assert.match(source, /next\.removedTeacherIds=\[\.\.\.new Set/);
  assert.match(source, /removedTeacherIds\.has\(String\(t\.id\)\)/);
  assert.match(source, /h\.removedTeacherId/);
  assert.match(source, /old\?\.data\?\.removedTeacherAccountIds/);
  assert.match(source, /old\?\.data\?\.removedTeacherIds/);
});

test('a limpeza global remove horários atribuídos e horários sem professor sem eliminar docentes', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const at = source.indexOf('if(action==="clear_teacher_schedules")');
  const end = source.indexOf('if(action==="save_teacher_roster")', at);
  assert.ok(at >= 0 && end > at, 'Acção de limpeza global não encontrada.');
  const action = source.slice(at, end);
  assert.match(action, /teacher\.hor=Array\.from\(\{length:6\}/);
  assert.match(action, /next\.hs=\[\]/);
  assert.doesNotMatch(action, /next\.profs=next\.profs\.filter|deleteUser/);
});

test('os dois botões estão disponíveis nas abas correctas e exigem operação remota explícita', () => {
  assert.match(html, /Eliminar professor e conta/);
  assert.match(html, /Limpar todos os horários/);
  assert.match(html, /window\.__SGE_DELETE_TEACHER/);
  assert.match(html, /window\.__SGE_CLEAR_TEACHER_SCHEDULES/);
  assert.match(html, /Existem alterações locais por sincronizar/);
});

test('a pesquisa de professores filtra sem recarregar nem recriar o campo a cada letra', () => {
  const at = app.indexOf('async function loadDefProfDiscs(forceServer=true)');
  const end = app.indexOf('/**\n * Exporta o estado dos lançamentos por professor', at);
  assert.ok(at >= 0 && end > at, 'loadDefProfDiscs() não encontrada.');
  const fn = app.slice(at, end);
  assert.match(fn, /const renderVisible=async\(\)=>/);
  assert.match(fn, /if\(k==='filter'\)c\.oninput=update/);
  assert.match(fn, /filterState\[k\]=c\.value;renderVisible\(\)/);
  assert.doesNotMatch(fn, /c\.onchange=c\.oninput=.*loadDefProfDiscs\(\)/);
});

test('as abas que usam Directores de Turma actualizam os nomes a partir do roster local', () => {
  assert.match(app, /function _sgeApplyLocalTeacherRosterDirectors\(\)/);
  assert.match(app, /_sgeApplyLocalTeacherRosterDirectors\(\);/);
  assert.match(app, /nome:prof\?prof\.nome:'Sem professor'/);
  assert.ok(app.includes("key.match(/^([789])ª?\\s*(?:Classe\\s*)?([A-R])$/i)"));
  assert.ok(app.includes("key.match(/^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$/i)"));
  assert.match(app, /function _sgeApplyLocalTeacherRosterDirectors\(\)[\s\S]*?_sgeApplyTeacherRosterDirectors\(roster\)/);
  assert.match(app, /function _sgeHandleLocalTeacherRosterChange\(\)[\s\S]*?_sgeApplyLocalTeacherRosterDirectors\(\)/);
});

test('a lista de júris exclui contas de professores eliminadas e fora do roster operacional', () => {
  const at = app.indexOf('async function loadJurisConselho()');
  const end = app.indexOf('async function _guardarJuriProf', at);
  assert.ok(at >= 0 && end > at, 'loadJurisConselho() não encontrada.');
  const fn = app.slice(at, end);
  assert.match(fn, /removedIds\.has\(String\(u\.id\)\)/);
  assert.match(fn, /matches\.length===1/);
});

test('os horários órfãos usam a disciplina guardada quando as células não a repetem', () => {
  assert.ok(app.includes("String(t&&t.disc||'').split(/[;,]/)"));
  assert.match(edge, /ds:Array\.isArray\(nextTeacher\.ds\)\?nextTeacher\.ds\.filter\(Boolean\):\[\]/);
});

test('o sistema principal não recupera professores eliminados a partir de contas locais e identifica horários órfãos', () => {
  assert.doesNotMatch(app, /if\(!roster\)profs=accountUsers\.map/);
  assert.doesNotMatch(app, /if\(!professores\.length && !roster\)/);
  assert.match(app, /A lista central de professores não está disponível/);
  assert.match(app, /const professores=roster\?rosterTeachers\.map/);
  assert.match(app, /if\(!roster\|\|!roster\.dtm\|\|typeof roster\.dtm!==\'object\'\|\|Array\.isArray\(roster\.dtm\)\)\{clearAutomatic\(\);return false;\}/);
  assert.match(app, /removedTeacherAccountIds/);
  assert.match(app, /removedTeacherIds/);
  assert.match(app, /function _sgeActiveTeacherRoster\(roster\)/);
  assert.match(app, /_sgeActiveTeacherRoster\(roster\)/);
  assert.match(app, /matches\.length===1&&\(!matches\[0\]\.authUserId\|\|String\(matches\[0\]\.authUserId\)===String\(u\.id\)\)/);
  assert.match(app, /Array\.isArray\(roster\.hs\)/);
  assert.match(app, /nome:'Sem professor'/);
  assert.match(app, /Professor: Sem professor/);
  assert.match(app, /prof\?prof\.nome:'Sem professor'/);
});

test('sincronização antiga não reintroduz professores eliminados nem perde os horários preservados', () => {
  const at = edge.indexOf('if(action==="save_teacher_roster")');
  const end = edge.indexOf('if(action==="sync_teachers")', at);
  assert.ok(at >= 0 && end > at, 'save_teacher_roster não encontrada.');
  const fn = edge.slice(at, end);
  assert.match(fn, /removedTeacherIds\.has\(String\(t\.id\)\)/);
  assert.match(fn, /roster\.forcaTrabalho=roster\.forcaTrabalho\.filter/);
  assert.match(fn, /roster\.dtm\[key\]=null/);
  assert.match(fn, /old\?\.data\?\.hs/);
  assert.match(fn, /roster\.hs=incoming/);
});

test('o painel não apresenta como sem professor uma atribuição que continua activa', () => {
  assert.match(app, /const assignedScheduleKeys=new Set/);
  assert.match(app, /!assignedScheduleKeys\.has\(assignmentKey\)/);
  assert.match(app, /Array\.isArray\(roster&&roster\.hs\)/);
});

test('os tombstones de professores são definidos apenas a partir do estado guardado no servidor', () => {
  const at = edge.indexOf('if(action==="save_teacher_roster")');
  const end = edge.indexOf('if(action==="sync_teachers")', at);
  const fn = edge.slice(at, end);
  assert.match(fn, /const removedTeacherIds=new Set\(\(Array\.isArray\(old\?\.data\?\.removedTeacherIds\)/);
  assert.match(fn, /roster\.removedTeacherIds=\[\.\.\.removedTeacherIds\]/);
  assert.match(fn, /roster\.removedTeacherAccountIds=\[\.\.\.removedAccountIds\]/);
  assert.doesNotMatch(fn, /Array\.isArray\(roster\.removedTeacherIds\)/);
});


test('a reconciliação repõe os perfis quando a gravação do roster falha', () => {
  const at = edge.indexOf('if(action==="reconcile_generated_accounts")');
  const end = edge.indexOf('if(action==="generate_teacher_accounts")', at);
  assert.ok(at >= 0 && end > at, 'Acção de reconciliação não encontrada.');
  const fn = edge.slice(at, end);
  assert.match(fn, /const accountChanges:any\[\]=\[\]/);
  assert.match(fn, /readAccountSnapshots\(db,accountId\)/);
  assert.match(fn, /accountChanges\.push\(\{id:accountId,snapshots,createdAuth:false\}\)/);
  assert.match(fn, /rollbackGeneratedAccountChanges\(db,accountChanges,db\.auth\.admin\)/);
  assert.match(fn, /Os perfis foram repostos/);
});

test('a geração de contas reverte perfis e elimina apenas contas Auth recém-criadas quando o roster falha', () => {
  const at = edge.indexOf('if(action==="generate_teacher_accounts")');
  const end = edge.indexOf('if(action==="list")', at);
  assert.ok(at >= 0 && end > at, 'Acção de geração de contas não encontrada.');
  const fn = edge.slice(at, end);
  assert.match(fn, /accountChanges:any\[\]=\[\]/);
  assert.match(fn, /createdAuth:false/);
  assert.match(fn, /createdAuth:true/);
  assert.match(fn, /rollbackGeneratedAccountChanges\(db,accountChanges,db\.auth\.admin\)/);
  assert.match(fn, /credentials:\[\]/);
  assert.doesNotMatch(fn, /As contas criadas foram preservadas/);
});

test('o rollback continua a compensação dos restantes registos se uma compensação individual falhar', () => {
  const at = edge.indexOf('async function rollbackGeneratedAccountChanges(');
  const end = edge.indexOf('\nfunction authUserIsBanned', at);
  assert.ok(at >= 0 && end > at, 'Helper de rollback não encontrado.');
  const fn = edge.slice(at, end);
  assert.match(fn, /\[\.\.\.changes\]\.reverse\(\)/);
  assert.match(fn, /restoreAccountSnapshots/);
  assert.match(fn, /if\(change\.createdAuth\)/);
  assert.match(fn, /authAdmin\.deleteUser\(change\.id\)/);
  assert.match(fn, /catch\(error\)/);
  assert.match(fn, /return failures/);
});

test('a aba Professores ignora a cache local ao actualizar a lista central', () => {
  const rosterAt = app.indexOf('async function _sgeGetTeacherRoster(force)');
  const rosterEnd = app.indexOf('window.sgeCacheTeacherRosterOffline', rosterAt);
  assert.ok(rosterAt >= 0 && rosterEnd > rosterAt);
  const getter = app.slice(rosterAt, rosterEnd);
  assert.match(getter, /if \(!force && _sgeTeacherRosterCache/);
  assert.match(getter, /if\(!force\)\{/);
  assert.match(app, /async function loadDefProfDiscs\(forceServer=true\)/);
  assert.match(app, /addEventListener\('click', \(\) => loadDefProfDiscs\(true\)\)/);
});

test('a regularização histórica exige VIP, versão exacta, ausência de conta ligada e gravação CAS', () => {
  assert.match(edge, /"reconcile_deleted_teacher"/);
  const at = edge.indexOf('if(action==="reconcile_deleted_teacher")');
  const end = edge.indexOf('if(action==="delete_teacher")', at);
  assert.ok(at >= 0 && end > at);
  const action = edge.slice(at, end);
  assert.match(action, /if\(!isVip\)/);
  assert.match(action, /sameTimestamp\(old\.updated_at,expectedUpdatedAt\)/);
  assert.match(action, /\.eq\("teacher_id",teacherId\)/);
  assert.match(action, /professorNome:"Sem professor",nomeExcel:"Sem professor"/);
  assert.match(action, /removedTeacherIds=\[\.\.\.new Set/);
  assert.match(action, /\.eq\("updated_at",old\.updated_at\)\.select\("updated_at"\)\.maybeSingle\(\)/);
  assert.match(app, /_sgeReconcileDeletedTeacherReferences/);
  assert.match(app, /btn-reconcile-deleted-teacher/);
});

test('a aba Professores exclui docentes sem turma e sem horário', () => {
  const at = app.indexOf('function _sgeTeacherHasClassOrSchedule(p, assignments)');
  const end = app.indexOf('function _sgeTeacherFilterAndSort', at);
  assert.ok(at >= 0 && end > at, 'Filtro de turma/horário não encontrado.');
  const helper = app.slice(at, end);
  assert.match(app, /\.filter\(p=>_sgeTeacherHasClassOrSchedule\(p,p\._assignments\)\)/);
  assert.match(helper, /const hasTurma=/);
  assert.match(helper, /const hasSchedule=/);
  assert.match(helper, /sem horario/);
});

test('a gestão de utilizadores aplica o nome actual do roster pelo authUserId sem nova consulta remota', () => {
  const start = userAdmin.indexOf('function applyTeacherRosterNames()');
  const end = userAdmin.indexOf('\n  const sb', start);
  assert.ok(start >= 0 && end > start, 'Helper local de actualização de nomes não encontrado.');
  const sandbox = {
    cache: [
      { id: 'auth-1', role: 'teacher', nome: 'Nome Antigo' },
      { id: 'auth-2', role: 'teacher', nome: 'Outro' },
      { id: 'auth-3', role: 'admin', nome: 'Administrador' }
    ],
    localStorage: {
      getItem() {
        return JSON.stringify({ profs: [
          { id: 7, authUserId: 'auth-1', nome: 'Nome Actualizado' },
          { id: 8, authUserId: 'auth-2', nome: 'Nome Duplicado A' },
          { id: 9, authUserId: 'auth-2', nome: 'Nome Duplicado B' }
        ] });
      }
    }
  };
  vm.runInNewContext(userAdmin.slice(start, end) + '\nthis.refresh=applyTeacherRosterNames;this.getCache=()=>cache;', sandbox);
  sandbox.refresh();
  const users = sandbox.getCache();
  assert.equal(users[0].nome, 'Nome Actualizado');
  assert.equal(users[1].nome, 'Outro', 'Vínculo Auth duplicado não deve escolher um professor arbitrariamente.');
  assert.equal(users[2].nome, 'Administrador', 'Contas que não são de professores não devem ser alteradas.');
  assert.match(userAdmin, /refreshLocalRoster:function\(\)\{applyTeacherRosterNames\(\);renderCached\(\);\}/);
  assert.doesNotMatch(userAdmin.slice(start, end), /functions\.invoke|\.from\(/);
});

test('o sistema principal actualiza os mapas locais quando o módulo sincroniza noutra janela', () => {
  const at = app.indexOf("window.addEventListener('storage',event=>");
  const end = app.indexOf('\nfunction _carregarTab(n)', at);
  assert.ok(at >= 0 && end > at, 'Listener de alterações do roster não encontrado.');
  const listener = app.slice(at, end);
  assert.match(listener, /event\.key!==window\._sgeProjectStorageKey\('rh_prof_v2'\)/);
  assert.match(listener, /_sgeHandleLocalTeacherRosterChange\(\)/);
  const refreshAt = app.indexOf('function _sgeHandleLocalTeacherRosterChange()');
  const refreshEnd = app.indexOf("\nwindow.addEventListener('storage'", refreshAt);
  assert.ok(refreshAt >= 0 && refreshEnd > refreshAt);
  const refresh = app.slice(refreshAt, refreshEnd);
  assert.match(refresh, /_sgeTeacherRosterCache=null;_sgeTeacherRosterCacheAt=0/);
  assert.match(refresh, /_sgeTeacherDashboardStatsDirty=true/);
  assert.match(refresh, /_sgeApplyLocalTeacherRosterDirectors\(\)/);
  assert.match(refresh, /loadDefProfDiscs\(false\)/);
  assert.match(refresh, /Promise\.resolve\(renderDT\(\)\)/);
  assert.match(refresh, /controlo-juris-lista/);
  assert.match(refresh, /loadJurisConselho\(\)/);
  assert.match(refresh, /SGEUserAdmin\.refreshLocalRoster\(\)/);
  assert.match(refresh, /_sgeLoadTeacherDashboardStats\(\)/);
  assert.match(app, /loadDefProfDiscs\(false\)/);
  assert.match(app, /refreshFromServer:false/);
  assert.match(app, /SGEUserAdmin\.refreshLocalRoster\(\)/);
  const focusAt = app.indexOf("window.addEventListener('focus',()=>{");
  const focusEnd = app.indexOf("\nfunction _sgeMergeAuthoritativeTeacherRemovals", focusAt);
  assert.ok(focusAt >= 0 && focusEnd > focusAt);
  const focus = app.slice(focusAt, focusEnd);
  assert.doesNotMatch(focus, /loadDefProfDiscs\(\);|SGEUserAdmin\.loadUsers\(\)|else loadUsers\(\)/);
  assert.match(app, /options\.refreshFromServer !== false/);
  assert.match(app, /String\(p\.authUserId\|\|''\)===String\(u\.id\)/);
  assert.doesNotMatch(refresh, /functions\.invoke|\.from\(/,
    'A propagação entre janelas não deve iniciar consultas Supabase.');
});

test('o Sync manual não dispara uma segunda gravação automática durante refreshRemote', () => {
  const at = html.indexOf('async function refreshRemote(options){');
  const end = html.indexOf('window.__SGE_TEACHERS_QUEUE_SYNC', at);
  const fn = html.slice(at, end);
  assert.match(fn, /if\(!\(options&&options\.manual\)&&autoSyncEnabled\(\)\)/);
  const handlerAt = html.indexOf('const syncButton=btn();');
  const handler = html.slice(handlerAt, html.indexOf('start().catch', handlerAt));
  assert.match(handler, /refreshRemote\(\{manual:true\}\)/);
});

test('definições locais podem ser sincronizadas sem substituir um roster central quando a lista local está vazia', () => {
  const at = html.indexOf('async function refreshRemote(options){');
  const end = html.indexOf('window.__SGE_TEACHERS_QUEUE_SYNC', at);
  const fn = html.slice(at, end);
  assert.match(fn, /!rosterHasOperationalData\(DB\)/);
  assert.match(fn, /DB=remote;[\s\S]*?DB\.cfg=settingsOnlyLocalChange\?Object\.assign\(\{\},remoteSettings,localSettings\)/);
  assert.match(fn, /if\(localYear&&\(localYear!=='2026\/2027'\|\|!DB\.ano\)\)DB\.ano=localYear/);
  assert.match(fn, /localStorage\.setItem\(PENDING_KEY,'1'\)/);
  assert.match(fn, /DB\.cfg=settingsOnlyLocalChange\?Object\.assign\(\{\},remoteSettings,localSettings\):remoteSettings/);
  assert.match(html, /if\(DB\.profs\.length===0&&remoteRosterHasOperationalData&&!allowSettingsOnlyForThisSave\)throw new Error/);
});

test('a autorização para sincronizar apenas definições é consumida numa única tentativa', () => {
  assert.match(html, /const allowSettingsOnlyForThisSave=settingsOnlySyncAllowed/);
  assert.match(html, /settingsOnlySyncAllowed=false/);
  assert.match(html, /!allowSettingsOnlyForThisSave/);
});
