'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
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
  assert.match(handler, /await refreshRemote\(\)/);
  assert.ok(handler.indexOf('await refreshRemote()') < handler.indexOf('await saveRemote({manual:true})'),
    'A lista central deve ser consultada antes de enviar dados locais.');
  assert.equal((html.match(/await validateRemoteAccess\(\)/g) || []).length, 1);
  assert.ok(startAt >= 0);
});

test('o envio bloqueia listas locais vazias ou inválidas', () => {
  assert.match(html, /if\(!Array\.isArray\(DB\.profs\)\|\|DB\.profs\.length===0\)throw new Error/);
});

test('save_teacher_roster exige a versão consultada e rejeita snapshots locais obsoletos', () => {
  const at = edge.indexOf('if(action==="save_teacher_roster")');
  const end = edge.indexOf('if(action==="sync_teachers")', at);
  assert.ok(at >= 0 && end > at, 'Acção save_teacher_roster não encontrada.');
  const fn = edge.slice(at, end);
  const read = fn.indexOf('select("data,updated_at")');
  const version = fn.indexOf('const expectedUpdatedAt=str(b.expectedUpdatedAt,80)');
  const write = fn.indexOf('saveTeacherRosterVersioned(db,roster,old?.updated_at??null)');
  assert.ok(read >= 0 && version > read && write > version,
    'A versão enviada pelo browser tem de ser validada antes de qualquer escrita.');
  assert.match(fn, /old&&\(!expectedUpdatedAt\|\|!sameTimestamp\(old\.updated_at,expectedUpdatedAt\)\)/);
  assert.match(fn, /!old&&expectedUpdatedAt/);
  assert.match(html, /const expectedUpdatedAt=cloudRosterReady\?DB\._cloudUpdatedAt:remoteUpdatedAt/);
  assert.match(html, /invoke\('save_teacher_roster',\{roster:DB,expectedUpdatedAt:expectedUpdatedAt\|\|null\}\)/);
  assert.match(html, /remoteUpdatedAt=result\.updated_at\|\|null/);
});

test('refreshRemote comunica falha e impede o envio subsequente', () => {
  const at = html.indexOf('async function refreshRemote(){');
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

test('as operações administrativas exigem tokens de versão exactos e rejeitam versões diferentes', () => {
  const sameTimestamp = (a, b) => typeof a === 'string' && typeof b === 'string' && a === b;
  assert.equal(sameTimestamp('2026-12-23T21:41:17.353Z', '2026-12-23T21:41:17.353Z'), true);
  assert.equal(sameTimestamp('2026-12-23T21:41:17.353Z', '2026-12-23T21:41:17.353+00:00'), false);
  assert.equal(sameTimestamp('2026-12-23T21:41:17.353Z', '2026-12-23T21:41:17.353999Z'), false);
  const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  assert.match(source, /function sameTimestamp\(a:unknown,b:unknown\)\{return typeof a==="string"&&typeof b==="string"&&a===b/);
  assert.match(source, /function nextTeacherRosterUpdatedAt\(previous:unknown\)/);
  assert.match(source, /Math\.max\(now,previousMs\+1\)/);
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
  const at = app.indexOf('async function loadDefProfDiscs(forceServer=false)');
  const end = app.indexOf('/**\n * Exporta o estado dos lançamentos por professor', at);
  assert.ok(at >= 0 && end > at, 'loadDefProfDiscs(forceServer) não encontrada.');
  const fn = app.slice(at, end);
  assert.match(fn, /const renderVisible=async\(\)=>/);
  assert.match(fn, /if\(k==='filter'\)c\.oninput=update/);
  assert.match(fn, /filterState\[k\]=c\.value;renderVisible\(\)/);
  assert.match(fn, /const previousFilter=document\.getElementById\('discprof-filter'\)/);
  assert.match(fn, /newFilter\.replaceWith\(previousFilter\)/);
  assert.match(fn, /previousFilterFocused/);
  assert.match(fn, /_sgeGetTeacherRoster\(!!forceServer\)/);
  assert.doesNotMatch(fn, /c\.onchange=c\.oninput=.*loadDefProfDiscs\(\)/);
});

test('as abas que usam Directores de Turma actualizam os nomes a partir do roster local', () => {
  assert.match(app, /function _sgeApplyLocalTeacherRosterDirectors\(\)/);
  assert.match(app, /_sgeApplyLocalTeacherRosterDirectors\(\);/);
  assert.match(app, /nome:prof\?prof\.nome:'Sem professor'/);
  assert.ok(app.includes("key.match(/^([789])ª?\\s*(?:Classe\\s*)?([A-R])$/i)"));
  assert.ok(app.includes("key.match(/^([12])º?\\s*Ano\\s*EJA\\s*-?\\s*([A-R])$/i)"));
  assert.match(app, /if\s*\(rosterRaw !== _sgeTeacherDashboardStatsSourceRaw\)[\s\S]*?_sgeApplyLocalTeacherRosterDirectors\(\)/);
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
  assert.match(app, /if\(!roster\)return false/);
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

test('a actualização manual da lista de professores consulta o roster central e ignora caches locais', () => {
  const at = app.indexOf('async function _sgeGetTeacherRoster(force)');
  const end = app.indexOf('window.sgeCacheTeacherRosterOffline', at);
  assert.ok(at >= 0 && end > at, '_sgeGetTeacherRoster() não encontrada.');
  const fn = app.slice(at, end);
  assert.match(fn, /if \(!force && _sgeTeacherRosterCache/);
  assert.match(fn, /if\(!force\)\{[\s\S]*?localStorage\.getItem/);
  assert.match(fn, /if\(!force\)return null/);
  assert.match(app, /loadDefProfDiscs\(true\)\.catch/);
});

test('a leitura forçada preserva alterações locais pendentes e aplica apenas remoções confirmadas pelo servidor', () => {
  const at = app.indexOf('function _sgeMergeAuthoritativeTeacherRemovals(');
  const end = app.indexOf('async function _sgeGetTeacherRoster(force)', at);
  assert.ok(at >= 0 && end > at, 'Função de reconciliação local não encontrada.');
  const fn = app.slice(at, end);
  assert.match(fn, /local\.profs=local\.profs\.filter/);
  assert.match(fn, /remoteRoster\.removedTeacherIds/);
  assert.match(fn, /remoteRoster\.removedTeacherAccountIds/);
  assert.doesNotMatch(fn, /\.\.\.\(Array\.isArray\(local\.removedTeacherIds\)/);
  assert.doesNotMatch(fn, /\.\.\.\(Array\.isArray\(local\.removedTeacherAccountIds\)/);
  assert.match(fn, /local\.planificacaoDocente=local\.planificacaoDocente\.map/);
  assert.match(fn, /professorNome:'Sem professor',nomeExcel:'Sem professor'/);
  assert.match(fn, /remoteRoster\.hs/);
  const getterEnd = app.indexOf('window.sgeCacheTeacherRosterOffline', end);
  const getter = app.slice(end, getterEnd);
  assert.match(getter, /rh_prof_v2_pending_rqmkhnzuovpcgrsbbcdm/);
  assert.match(getter, /rh_prof_v2_local_dirty_rqmkhnzuovpcgrsbbcdm/);
  assert.match(getter, /if\(pending\|\|localDirty\)/);
  assert.match(getter, /_sgeMergeAuthoritativeTeacherRemovals\(localRoster,remoteRoster\)/);
});

test('a regularização de referências antigas exige VIP, versão actual e ausência de professor/conta activos', () => {
  const at = edge.indexOf('if(action==="reconcile_deleted_teacher")');
  const end = edge.indexOf('if(action==="delete_teacher")', at);
  assert.ok(at >= 0 && end > at, 'Acção de regularização não encontrada.');
  const fn = edge.slice(at, end);
  assert.match(fn, /if\(!isVip\)/);
  assert.match(edge, /"reconcile_deleted_teacher"/);
  assert.match(fn, /sameTimestamp\(old\.updated_at,expectedUpdatedAt\)/);
  assert.match(fn, /old\.data\.profs\.some/);
  assert.match(fn, /from\("profiles"\).*eq\("teacher_id",teacherId\)/);
  assert.match(fn, /removedTeacherIds/);
  assert.match(fn, /professorId:null,professorNome:"Sem professor",nomeExcel:"Sem professor"/);
  assert.match(fn, /if\(planificationReferences===0\)return response\(404/);
  assert.match(fn, /saveTeacherRosterVersioned\(db,next,old\.updated_at\)/);
  assert.match(fn, /if\(rosterWrite\.conflict\)return response\(409/);
  assert.doesNotMatch(fn, /\.upsert\(/);
});

test('a regularização rejeita IDs sem referências históricas antes de criar tombstones', () => {
  const at = edge.indexOf('if(action==="reconcile_deleted_teacher")');
  const end = edge.indexOf('if(action==="delete_teacher")', at);
  const fn = edge.slice(at, end);
  const evidence = fn.indexOf('if(planificationReferences===0)');
  const tombstone = fn.indexOf('next.removedTeacherIds=');
  const write = fn.indexOf('saveTeacherRosterVersioned(db,next,old.updated_at)');
  assert.ok(evidence >= 0 && tombstone > evidence && write > tombstone,
    'A ausência de referência histórica deve ser verificada antes de qualquer mutação.');
  assert.match(fn, /return response\(404,\{error:"Não foi encontrada qualquer referência histórica/);
});

test('a regularização usa compare-and-swap e não sobrescreve uma alteração concorrente', () => {
  const at = edge.indexOf('if(action==="reconcile_deleted_teacher")');
  const end = edge.indexOf('if(action==="delete_teacher")', at);
  const fn = edge.slice(at, end);
  assert.match(fn, /saveTeacherRosterVersioned\(db,next,old\.updated_at\)/);
  assert.match(fn, /if\(rosterWrite\.conflict\)return response\(409/);
  assert.doesNotMatch(fn, /\.upsert\(/);
});

test('todos os escritores do roster usam compare-and-swap e nenhum rollback grava versões antigas incondicionalmente', () => {
  assert.doesNotMatch(edge, /\.from\("teachers"\)\.upsert\(/);
  assert.match(edge, /saveTeacherRosterVersioned\(db,next,old\.updated_at\)/);
  assert.match(edge, /saveTeacherRosterVersioned\(db,roster,old\?\.updated_at\?\?null\)/);
  assert.match(edge, /saveTeacherRosterVersioned\(db,roster,rosterRow\.updated_at\)/);
  assert.match(edge, /saveTeacherRosterVersioned\(db,roster,row\.updated_at\)/);
  assert.match(edge, /saveTeacherRosterVersioned\(db,old\.data,updatedAt\)/);
  assert.match(edge, /deleteTeacherRosterVersioned\(db,updatedAt\)/);
  assert.match(edge, /\.eq\("updated_at",String\(expectedUpdatedAt\)\)/);
  assert.match(edge, /\.eq\("updated_at",String\(expectedUpdatedAt\)\)\s*\.select\("id"\)/);
});

test('a versão monotónica evita colisões no mesmo milissegundo e rejeita escritores concorrentes obsoletos', async () => {
  const vm = require('node:vm');
  const extract = name => {
    const asyncAt = edge.indexOf('async function ' + name + '(');
    const at = asyncAt >= 0 ? asyncAt : edge.indexOf('function ' + name + '(');
    assert.ok(at >= 0, name + ' não encontrada.');
    const end = edge.indexOf('\n}', at);
    assert.ok(end > at, 'Fim de ' + name + ' não encontrado.');
    return edge.slice(at, end + 2).replace(/(previous|db|roster|expectedUpdatedAt):(?:unknown|any)/g, '$1');
  };
  const code = extract('nextTeacherRosterUpdatedAt') + '\n' + extract('saveTeacherRosterVersioned') + '\n' + extract('deleteTeacherRosterVersioned') + '\n({nextTeacherRosterUpdatedAt,saveTeacherRosterVersioned,deleteTeacherRosterVersioned})';
  const api = vm.runInNewContext(code);
  const initial = { id: 'main', data: { marker: 'initial' }, updated_at: '2099-01-01T00:00:00.123456Z' };
  let row = { ...initial };
  const db = {
    from(table) {
      assert.equal(table, 'teachers');
      let operation = '', payload = null, filters = {};
      const builder = {
        update(value) { operation = 'update'; payload = value; return builder; },
        insert(value) { operation = 'insert'; payload = value; return builder; },
        delete() { operation = 'delete'; return builder; },
        eq(key, value) { filters[key] = value; return builder; },
        select() { return builder; },
        async maybeSingle() {
          if (operation === 'update') {
            if (!row || row.id !== filters.id || row.updated_at !== filters.updated_at) return { data: null, error: null };
            row = { ...row, ...payload };
            return { data: { ...row }, error: null };
          }
          if (operation === 'insert') {
            if (row) return { data: null, error: { code: '23505' } };
            row = { ...payload };
            return { data: { ...row }, error: null };
          }
          if (operation === 'delete') {
            if (!row || row.id !== filters.id || row.updated_at !== filters.updated_at) return { data: null, error: null };
            const deleted = { id: row.id };
            row = null;
            return { data: deleted, error: null };
          }
          throw new Error('Operação inesperada: ' + operation);
        }
      };
      return builder;
    }
  };
  const next = api.nextTeacherRosterUpdatedAt(initial.updated_at);
  assert.ok(Date.parse(next) > Date.parse(initial.updated_at), 'A nova versão tem de ser estritamente posterior, mesmo quando o timestamp anterior tem microssegundos.');
  const results = await Promise.all([
    api.saveTeacherRosterVersioned(db, { marker: 'A' }, initial.updated_at),
    api.saveTeacherRosterVersioned(db, { marker: 'B' }, initial.updated_at)
  ]);
  assert.equal(results.filter(x => !x.conflict).length, 1, 'Só um escritor pode vencer com a mesma versão inicial.');
  assert.equal(results.filter(x => x.conflict).length, 1, 'O escritor concorrente deve receber conflito.');
  assert.notEqual(row.updated_at, initial.updated_at);
  const stale = await api.saveTeacherRosterVersioned(db, { marker: 'stale' }, initial.updated_at);
  assert.equal(stale.conflict, true, 'Uma gravação atrasada não pode substituir a versão mais recente.');
  assert.notEqual(row.data.marker, 'stale');
  const staleDelete = await api.deleteTeacherRosterVersioned(db, initial.updated_at);
  assert.equal(staleDelete.conflict, true, 'Uma eliminação atrasada não pode apagar a versão mais recente.');
  assert.ok(row, 'O roster mais recente deve continuar presente após uma eliminação obsoleta.');
  const currentVersion = row.updated_at;
  const currentDelete = await api.deleteTeacherRosterVersioned(db, currentVersion);
  assert.equal(currentDelete.deleted, true, 'A eliminação com a versão actual deve ser aceite.');
  assert.equal(row, null, 'A eliminação condicional deve remover apenas a versão esperada.');
});

test('a eliminação e a sincronização futura convertem referências de planificação em Sem professor', () => {
  const at = edge.indexOf('if(action==="delete_teacher")');
  const end = edge.indexOf('if(action==="clear_teacher_schedules")', at);
  assert.ok(at >= 0 && end > at);
  assert.match(edge.slice(at, end), /next\.planificacaoDocente=next\.planificacaoDocente\.map/);
  const saveAt = edge.indexOf('if(action==="save_teacher_roster")');
  const saveEnd = edge.indexOf('if(action==="sync_teachers")', saveAt);
  assert.ok(saveAt >= 0 && saveEnd > saveAt);
  assert.match(edge.slice(saveAt, saveEnd), /roster\.planificacaoDocente=roster\.planificacaoDocente\.map/);
});

test('a interface de Professores disponibiliza regularização autenticada sem apagar horários', () => {
  assert.match(app, /btn-reconcile-deleted-teacher/);
  assert.match(app, /action:'reconcile_deleted_teacher'/);
  assert.match(app, /Existem alterações locais por sincronizar/);
  assert.match(app, /_sgeApplyLocalTeacherRosterDirectors\(\)/);
});


test('a reconciliação repõe os perfis quando a gravação CAS do roster falha', () => {
  const at = edge.indexOf('if(action==="reconcile_generated_accounts")');
  const end = edge.indexOf('if(action==="generate_teacher_accounts")', at);
  assert.ok(at >= 0 && end > at, 'Acção de reconciliação não encontrada.');
  const fn = edge.slice(at, end);
  assert.match(fn, /const accountChanges:any\[\]=\[\]/);
  assert.match(fn, /readAccountSnapshots\(db,accountId\)/);
  assert.match(fn, /accountChanges\.push\(\{id:accountId,snapshots,createdAuth:false\}\)/);
  assert.match(fn, /rollbackGeneratedAccountChanges\(db,accountChanges,db\.auth\.admin\)/);
  assert.match(fn, /response\(409,\{error:"O roster foi alterado durante a reconciliação/);
});

test('a geração de contas reverte perfis e elimina apenas contas Auth recém-criadas em conflito', () => {
  const at = edge.indexOf('if(action==="generate_teacher_accounts")');
  const end = edge.indexOf('if(action==="', at + 10);
  assert.ok(at >= 0 && end > at, 'Acção de geração de contas não encontrada.');
  const fn = edge.slice(at, end);
  assert.match(fn, /accountChanges:any\[\]=\[\]/);
  assert.match(fn, /createdAuth:false/);
  assert.match(fn, /createdAuth:true/);
  assert.match(fn, /rollbackGeneratedAccountChanges\(db,accountChanges,db\.auth\.admin\)/);
  assert.match(fn, /response\(409,\{created:0,[\s\S]*?credentials:\[\]/);
  assert.doesNotMatch(fn, /As contas criadas foram preservadas/);
});

test('o rollback tenta repor todos os perfis e apagar as contas novas mesmo quando uma compensação falha', () => {
  const at = edge.indexOf('async function rollbackGeneratedAccountChanges(');
  const end = edge.indexOf('\n}', at);
  assert.ok(at >= 0 && end > at, 'Helper de rollback não encontrado.');
  const fn = edge.slice(at, end);
  assert.match(fn, /\[\.\.\.changes\]\.reverse\(\)/);
  assert.match(fn, /try\{[\s\S]*?restoreAccountSnapshots/);
  assert.match(fn, /if\(change\.createdAuth\)/);
  assert.match(fn, /authAdmin\.deleteUser\(change\.id\)/);
  assert.match(fn, /catch\(error\)/);
  assert.match(fn, /return failures/);
});
