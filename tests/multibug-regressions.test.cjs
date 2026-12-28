const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('administradores não VIP só ficam bloqueados nas Definições da Escola', () => {
  const app = read('js/app.js');
  assert.match(app, /secaoAdministracao\.style\.display = isAdmin \? '' : 'none'/);
  assert.match(app, /isAdmin && !isVip && tab === 'definicoes'/);
  assert.match(app, /isAdmin && !isVip && name === 'definicoes'/);
  assert.match(app, /isAdmin && !isVip && n === 'definicoes'/);
  assert.match(app, /if \(name === 'log-consumption' && !isAdmin\)/);
  assert.doesNotMatch(app, /log-consumption' && \(!isAdmin \|\| !isVip\)/);
  const userAdmin = read('js/sge-user-admin.js');
  const edge = read('supabase/functions/manage-users/index.ts');
  assert.match(userAdmin, /async function loadUsers\(\) \{\s*ensureInviteButton\(\);\s*if\(!isAdmin\(\)\)return;/);
  assert.doesNotMatch(edge, /vipOnlyActions=new Set\(\["list"/);
  const logs = read('js/sge-log-controls.js');
  const migration = read('supabase/migrations/20261228120000_allow_non_vip_admin_read_log_controls.sql');
  assert.match(logs, /if \(!isAdmin\(\)\)/);
  assert.match(logs, /!isVip\(\) \? ' disabled title=/);
  assert.match(migration, /p\.role = 'admin'/);
  assert.match(migration, /p\.status = 'active'/);
});

test('importação de notas mantém a selecção da disciplina na base MILCA', () => {
  const app = read('js/app.js');
  const start = app.indexOf('async function _sgeRenderImportNotasDisciplinas()');
  const end = app.indexOf('async function abrirConfiguracaoImportacaoNotas()', start);
  const body = app.slice(start, end);
  assert.match(body, /dbAll\('alunos'\)/);
  assert.match(body, /const configured=/);
  assert.match(body, /id="imp-notas-disc-single"/);
  assert.match(body, /Não foram encontradas turmas com alunos nesta classe/);
});

test('exportação DOCX carrega JSZip sob pedido e liga o botão de credenciais', () => {
  const admin = read('js/sge-user-admin.js');
  assert.match(admin, /async function exportCredentialsDocx\(\)/);
  assert.match(admin, /jszip\/3\.10\.1\/jszip\.min\.js/);
  assert.match(admin, /closest\('#btn-mapa-credenciais-professores'\)/);
  assert.match(admin, /exportCredentialsDocx\(\)/);
});

test('exportação Excel de certificados tem um único handler e reporta erros', () => {
  const app = read('js/app.js');
  const cert = read('js/certificados.js');
  assert.match(app, /btnExpExcelCert\.addEventListener\('click', async/);
  assert.match(app, /await fn\(\)/);
  assert.doesNotMatch(cert, /if \(t\.id === 'btn-exp-excel-cert'\) \{ exportarCertExcel\(\); \}/);
  assert.match(cert, /XLSX\.writeFile\(wb, 'Certificados_/);
});

test('estatísticas são calculadas por turma, guardadas em IndexedDB e invalidadas após alterações', () => {
  const app = read('js/app.js');
  const report = read('js/statistics-school-report.js');
  assert.match(app, /dbByIdx\('notas','aid',a\.id\)/);
  assert.match(app, /dbGet\('cfg',statsCacheKey\)/);
  assert.match(app, /async function _sgeInvalidateStatisticsCache\(\)/);
  assert.match(report, /async function computeSelected\(classCode,turma\)/);
  assert.match(report, /sge_stats_turma_v2\|/);
  assert.match(report, /window\.dbPutRemote\('cfg',\{k:key,v:data\}\)/);
  assert.match(report, /sge-statistics-cache-invalidated/);
});

test('Sync confirma cfg/main directamente no Supabase após falha do snapshot cacheado', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /confirmar directamente no Supabase/);
  assert.match(sync, /client\.from\('cfg'\)\.select\('id,data'\)\.eq\('id','main'\)\.limit\(1\)/);
});
