'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html'), 'utf8');

test('o módulo identifica a base activa do SGE e não fixa a ligação à MCN', () => {
  assert.match(html, /function readActiveTeacherProject\(\)/);
  assert.match(html, /sge_active_database_project_id/);
  assert.match(html, /sge_database_projects_v1/);
  assert.match(html, /ACTIVE_PROJECT_CONFIG\.supabaseUrl/);
  assert.match(html, /ACTIVE_PROJECT_CONFIG\.supabaseAnonKey/);
  assert.match(html, /storageKey:'sb-'\+ACTIVE_PROJECT_ID\+'-auth-token'/);
  assert.doesNotMatch(html, /https:\/\/rqmkhnzuovpcgrsbbcdm\.supabase\.co/);
  assert.doesNotMatch(html, /sb_publishable_aXz9XD6Q-1yOeqgmMhKR4w_Q4jRiAGo/);
});

test('os dados locais e os marcadores de sincronização são isolados por base activa', () => {
  assert.match(html, /projectStorageKey\('rh_prof_v2'\)/);
  assert.match(html, /projectStorageKey\('rh_prof_v2_pending'\)/);
  assert.match(html, /projectStorageKey\('rh_prof_v2_local_dirty'\)/);
  assert.match(html, /projectStorageKey\('rh_prof_v2_ready'\)/);
  assert.match(html, /if\(!nextConfig\|\|String\(nextConfig\.projectId\)!==ACTIVE_PROJECT_ID[\s\S]*?location\.reload\(\)/);
});

test('as definições são editadas no DB.cfg e guardadas localmente através do mesmo fluxo', () => {
  const at = html.indexOf('function defs(){');
  const end = html.indexOf('\nfunction imp(', at);
  assert.ok(at >= 0 && end > at, 'A aba Definições não foi encontrada.');
  const defs = html.slice(at, end);
  assert.match(defs, /DB\.cfg/);
  assert.match(defs, /data-e=/);
  assert.match(html, /document\.addEventListener\('change',[\s\S]*?E\[i\]\(e\.target\.value\);save\(\);show\(\)/);
});

test('o Sync envia o roster completo, incluindo cfg, para a base activa', () => {
  const at = html.indexOf('async function saveRemote(options)');
  const end = html.indexOf('async function refreshRemote(options)', at);
  assert.ok(at >= 0 && end > at, 'saveRemote() não encontrada.');
  const save = html.slice(at, end);
  assert.match(save, /DB\.cfg=DB\.cfg&&typeof DB\.cfg==='object'&&!Array\.isArray\(DB\.cfg\)\?DB\.cfg:\{\}/);
  assert.match(save, /invoke\('save_teacher_roster',\{roster:DB\}\)/);
  assert.match(save, /registos e definições sincronizados/);
});

test('as definições centrais são reaplicadas ao abrir/sincronizar o roster', () => {
  assert.match(html, /DB\.cfg=settingsOnlyLocalChange\?Object\.assign\(\{\},remoteSettings,localSettings\)/);
  assert.match(html, /syncI4\(\);/);
});

test('um roster vazio só bloqueia a sincronização se o servidor ainda tiver professores', () => {
  assert.match(html, /if\(!Array\.isArray\(DB\.profs\)\)throw new Error/);
  assert.match(html, /if\(DB\.profs\.length===0&&remoteRosterHasOperationalData&&!allowSettingsOnlyForThisSave\)throw new Error/);
  assert.match(html, /function rosterHasOperationalData\(roster\)/);
});

test('o arranque continua sem consultas remotas e a validação ocorre apenas no Sync manual', () => {
  const startAt = html.indexOf('async function start(){');
  const endAt = html.indexOf('const syncButton=btn();', startAt);
  assert.ok(startAt >= 0 && endAt > startAt);
  const start = html.slice(startAt, endAt);
  assert.doesNotMatch(start, /client\.from\(|client\.functions\.invoke\(|client\.auth\.getSession\(/);
  const handler = html.slice(endAt, html.indexOf('start().catch', endAt));
  assert.match(handler, /await validateRemoteAccess\(\)/);
  assert.match(handler, /await refreshRemote\(\{manual:true\}\)/);
  assert.match(handler, /await saveRemote\(\{manual:true\}\)/);
});

test('Guardar dados persiste apenas ano lectivo e definições no Supabase, sem substituir o roster', () => {
  assert.match(html, /onclick="window\.__SGE_SAVE_TEACHER_SETTINGS\(\)">Guardar dados/);
  assert.match(html, /invoke\('save_teacher_settings',\{settings\}\)/);
  assert.match(html, /await validateRemoteAccess\(\)/);
  assert.match(html, /As definições continuam guardadas neste navegador, mas não foi possível persistir na base de dados/);
  const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');
  const at = edge.indexOf('if(action==="save_teacher_settings"){');
  const end = edge.indexOf('if(action==="reconcile_deleted_teacher"){', at);
  assert.ok(at >= 0 && end > at, 'Acção save_teacher_settings não encontrada.');
  const action = edge.slice(at, end);
  assert.match(action, /next\.ano=nextYear/);
  assert.match(action, /next\.cfg=nextCfg/);
  assert.match(action, /if\(cfg\.col==="Colégio Nº 4016 BLA Raúl David - Catumbela"&&currentCfg\.col\)nextCfg\.col=currentCfg\.col/);
  assert.match(action, /ano==="2026\/2027"&&currentYear\?currentYear:ano/);
  assert.match(action, /settings:\{ano:next\.ano,cfg:next\.cfg\}/);
  assert.match(html, /if\(result\.settings\.cfg&&typeof result\.settings\.cfg==='object'/);
  assert.match(action, /JSON\.parse\(JSON\.stringify\(old\.data\)\)/);
  assert.match(action, /\.eq\("updated_at",old\.updated_at\)/);
  assert.doesNotMatch(action, /syncTeacherRoster|next\.profs\s*=/);
  const restoreAt = edge.indexOf('if(action==="restore_mcn_teacher_roster"||action==="save_teacher_roster"){');
  const restoreEnd = edge.indexOf('if(action==="sync_teachers"){', restoreAt);
  assert.ok(restoreAt >= 0 && restoreEnd > restoreAt, 'Fluxo de recuperação inicial da MCN não encontrado.');
  const restore = edge.slice(restoreAt, restoreEnd);
  assert.match(restore, /destinationCfg=existing\?\.cfg/);
  assert.match(restore, /roster\.cfg=Object\.assign\(\{\},roster\.cfg/);
  assert.match(restore, /if\(destinationYear\)roster\.ano=destinationYear/);
});

test('a exportação conjunta inclui todos os mapas e fichas individuais num único livro Excel', () => {
  assert.match(html, /async function xAllMaps\(\)/);
  assert.match(html, /fill\(wb,ft,'Força de Trabalho'\)/);
  assert.match(html, /mk\(wb,\{key:'hor',list:schedules\},C\)/);
  assert.match(html, /\[3,4,5,6,7,8,9\]\.forEach/);
  assert.match(html, /fichaWb\(p,wb,name\)/);
  assert.match(html, /Todos_os_Mapas_dos_Professores_/);
  assert.match(html, /finally\{filtro=previous\.filtro;FTF=previous\.FTF;FTQ=previous\.FTQ;fsel=previous\.fsel;fhor=previous\.fhor;E=previous\.E\}/);
  assert.match(html, /function fichaWb\(professor,workbook,sheetName\)/);
  assert.match(html, /onclick="xAllMaps\(\)">Exportar todos os mapas e fichas \(Excel\)/);
  assert.match(html, /const raw=\('Ficha - '/);
  assert.match(html, /\.replace\(\/\\s\+\/g,' '\)/);
});

test('Guardar dados não activa consultas remotas no arranque do módulo', () => {
  const startAt = html.indexOf('async function start(){');
  const endAt = html.indexOf('const syncButton=btn();', startAt);
  assert.ok(startAt >= 0 && endAt > startAt);
  const start = html.slice(startAt, endAt);
  assert.doesNotMatch(start, /client\.from\(|client\.functions\.invoke\(|client\.auth\.getSession\(/);
});

test('o Sync manual não provoca dois envios consecutivos quando há alterações pendentes', () => {
  assert.match(html, /async function refreshRemote\(options\)/);
  assert.match(html, /if\(!\(options&&options\.manual\)&&autoSyncEnabled\(\)\)/);
  assert.match(html, /refreshRemote\(\{manual:true\}\)/);
});

test('alterações apenas às definições preservam o roster remoto quando a lista local está vazia', () => {
  assert.match(html, /!rosterHasOperationalData\(DB\)/);
  assert.match(html, /settingsOnlyLocalChange[\s\S]*?Object\.assign\(\{\},DB\.cfg/);
  assert.match(html, /if\(localYear&&\(localYear!=='2026\/2027'\|\|!DB\.ano\)\)DB\.ano=localYear/);
});

test('ao carregar um roster sem alterações locais, as definições remotas prevalecem sobre defaults locais', () => {
  const at = html.indexOf('async function refreshRemote(options){');
  const end = html.indexOf('window.__SGE_TEACHERS_QUEUE_SYNC', at);
  const fn = html.slice(at, end);
  assert.match(fn, /DB\.cfg=settingsOnlyLocalChange\?Object\.assign\(\{\},remoteSettings,localSettings\):remoteSettings/);
  assert.match(fn, /const localSettings=settingsOnlyLocalChange&&/);
});

test('o merge settings-only não deixa o nome de escola por defeito substituir o nome remoto', () => {
  assert.match(html, /if\(localSettings\.col==='Colégio Nº 4016 BLA Raúl David - Catumbela'&&remoteSettings\.col\)delete localSettings\.col/);
  assert.match(html, /localYear!=='2026\/2027'\|\|!DB\.ano/);
});

test('o detector de dados locais protege horários e metadados operacionais', () => {
  assert.match(html, /JSON\.stringify\(roster\.hr\)!==JSON\.stringify\(HORARIOS_PADRAO\)/);
  assert.match(html, /forcaTrabalhoMeta/);
  assert.match(html, /planificacaoDocenteMeta/);
  assert.match(html, /mapasComplementaresMeta/);
});
