'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'Sistema_Gestao_Professores (11).html'), 'utf8');
const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'manage-users', 'index.ts'), 'utf8');

function section(source, start, end) {
  const at = source.indexOf(start);
  const stop = source.indexOf(end, at);
  assert.ok(at >= 0 && stop > at, 'Não foi possível localizar a secção ' + start);
  return source.slice(at, stop);
}

test('a recuperação automática é iniciada depois do arranque do módulo', () => {
  assert.match(html, /start\(\)\.then\(\(\)=>autoRestoreTeacherRosterFromMCN\(\)\)/);
  const restore = section(html, 'async function autoRestoreTeacherRosterFromMCN()', 'async function saveRemote(options)');
  assert.match(restore, /ACTIVE_PROJECT_ID===TEACHER_MCN_PROJECT_ID/);
});

test('a origem da recuperação é sempre a base principal MCN', () => {
  assert.match(html, /TEACHER_MCN_PROJECT_ID='rqmkhnzuovpcgrsbbcdm'/);
  assert.match(html, /https:\/\/rqmkhnzuovpcgrsbbcdm\.supabase\.co/);
  assert.match(html, /sb-'\+TEACHER_MCN_PROJECT_ID\+'-auth-token/);
});

test('a leitura da MCN exige sessão VIP activa e usa apenas get_teacher_roster', () => {
  const source = section(html, 'async function readMcnTeacherRoster()', 'async function autoRestoreTeacherRosterFromMCN()');
  assert.match(source, /assertTeacherVipSession\(sourceClient,'base MCN'\)/);
  assert.match(source, /functions\.invoke\('manage-users',\{body:\{action:'get_teacher_roster'\}\}\)/);
  assert.doesNotMatch(source, /save_teacher_roster|delete_teacher|update\(/);
  assert.match(html, /assertTeacherVipSession\(client,'base de destino'\)/);
});

test('a versão interna e a data do backup não bloqueiam um roster vazio', () => {
  const detectorStart = html.indexOf('function rosterHasOperationalData(roster)');
  const detectorEnd = html.indexOf('const TEACHER_MCN_PROJECT_ID', detectorStart);
  assert.ok(detectorStart >= 0 && detectorEnd > detectorStart);
  const detectorSource = html.slice(detectorStart, detectorEnd);
  const detector = new Function('HORARIOS_PADRAO', detectorSource + '; return rosterHasOperationalData;')([
    '7:30/8:15','8:20/9:05','9:10/9:55','10:05/10:50','10:55/11:40','11:45/12:30'
  ]);
  assert.equal(detector({ano:'2026/2027',ver:4,lastBackup:Date.now(),cfg:{},profs:[],forcaTrabalho:[],hs:[],extra:[],dtm:{},hr:[
    '7:30/8:15','8:20/9:05','9:10/9:55','10:05/10:50','10:55/11:40','11:45/12:30'
  ]}), false);
  assert.equal(detector({profs:[],dtm:['referência inesperada']}), true);
  assert.equal(detector({profs:[],hr:{manha:['08:00/08:45']}}), true);
});

test('a recuperação não substitui dados locais, pendentes ou um roster de destino preenchido', () => {
  const restore = section(html, 'async function autoRestoreTeacherRosterFromMCN()', 'async function saveRemote(options)');
  assert.match(restore, /if\(pending\|\|localDirty\|\|rosterHasOperationalData\(DB\)\)/);
  assert.match(restore, /targetRoster\.profs\.length>0\|\|rosterHasOperationalData\(targetRoster\)/);
  assert.match(restore, /if\(!Array\.isArray\(targetRoster\.profs\)\)throw new Error/);
});

test('a importação mantém os dados operacionais e remove apenas vínculos Auth específicos da MCN', () => {
  const restore = section(html, 'async function autoRestoreTeacherRosterFromMCN()', 'async function saveRemote(options)');
  assert.match(restore, /const imported=JSON\.parse\(JSON\.stringify\(sourceRoster\)\)/);
  assert.match(restore, /delete copy\.authUserId/);
  assert.match(restore, /delete imported\.removedTeacherAccountIds/);
  assert.match(restore, /delete imported\.removedTeacherIds/);
  assert.match(restore, /roster:imported/);
  assert.match(restore, /saved\.restoredFromMcn!==true/);
});

test('o servidor só aceita o bootstrap MCN do Administrador VIP e com professores', () => {
  const save = section(edge, 'if(action==="restore_mcn_teacher_roster"||action==="save_teacher_roster")', 'if(action==="sync_teachers")');
  assert.match(save, /if\(action==="restore_mcn_teacher_roster"\)/);
  assert.match(edge, /action==="save_teacher_roster" \|\| action==="restore_mcn_teacher_roster"/);
  assert.match(edge, /str\(b\.action,30\)/);
  assert.ok('restore_mcn_teacher_roster'.length <= 30, 'A acção tem de caber no limite do campo action.');
  assert.match(save, /if\(!isVip\)return response\(403/);
  assert.match(save, /if\(!roster\.profs\.length\)return response\(400/);
  assert.match(save, /t\.authUserId/);
});

test('o servidor recusa substituir qualquer dado operacional já existente no destino', () => {
  const save = section(edge, 'if(action==="restore_mcn_teacher_roster"||action==="save_teacher_roster")', 'if(action==="sync_teachers")');
  assert.match(save, /destinationHasTeacherData/);
  assert.match(save, /if\(destinationHasTeacherData\)return response\(409/);
  assert.match(save, /unknownData/);
  assert.match(save, /!knownFields\.has\(key\)/);
  for (const field of ['profs','forcaTrabalho','hs','planificacaoDocente','extra','dtm','removedTeacherIds','removedTeacherAccountIds']) {
    assert.ok(save.includes('existing.' + field), 'O campo ' + field + ' deve proteger o destino.');
  }
});

test('o bootstrap usa escrita condicional e não sincroniza contas Auth entre projectos', () => {
  const save = section(edge, 'if(action==="restore_mcn_teacher_roster"||action==="save_teacher_roster")', 'if(action==="sync_teachers")');
  assert.match(save, /\.eq\("updated_at",old\.updated_at\)/);
  assert.match(save, /\.insert\(\{id:"main",data:roster,updated_at:updatedAt\}\)/);
  assert.match(save, /restoredFromMcn:true/);
  assert.match(save, /synced:0/);
  const bootstrap = section(save, 'if(action==="restore_mcn_teacher_roster"){', 'if(old?.data?.profs?.length');
  assert.doesNotMatch(bootstrap, /syncTeacherRoster|sync_teachers/);
});
