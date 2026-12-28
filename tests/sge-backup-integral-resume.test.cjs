'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const backup = fs.readFileSync(path.join(root, 'js/sge-backup-integral.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extractFunction(source, name) {
  const marker = 'async function ' + name + '(){';
  const start = source.indexOf(marker);
  assert.ok(start >= 0, 'A função ' + name + ' deve existir.');
  let depth = 0;
  for (let index = source.indexOf('{', start); index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('A função ' + name + ' não foi fechada.');
}

function extractFunctionWithArgs(source, name) {
  const marker = 'async function ' + name + '(';
  const start = source.indexOf(marker);
  assert.ok(start >= 0, 'A função ' + name + ' deve existir.');
  let depth = 0;
  for (let index = source.indexOf('{', start); index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('A função ' + name + ' não foi fechada.');
}

function createResumeAction(archives, resume, confirmResult, messages, requestedId = null) {
  const api = {
    async listRecoveryArchives() { return archives; },
    async resumeRemoteRestore(archiveId, restoreId) { return resume(archiveId, restoreId); }
  };
  const actionSource = extractFunction(app, 'retomarRestauroPendente');
  return new Function('window', 'toast', 'confirm',
    actionSource + '; return retomarRestauroPendente;'
  )(
    { SGEIntegralBackup: api, prompt: () => requestedId },
    (message, type) => messages.push({ message, type }),
    () => confirmResult
  );
}

test('a interface disponibiliza a retoma e liga o botão à acção', () => {
  assert.match(html, /id="btn-resume-restore"/);
  assert.match(app, /getElementById\('btn-resume-restore'\)/);
  assert.match(app, /addEventListener\('click',retomarRestauroPendente\)/);
});

test('retoma o único processo pendente e ignora arquivos concluídos ou cancelados', async () => {
  const archives = [
    { id: 'done', restoreId: 'restore-done', remoteRestore: 'committed', createdAt: '2026-12-25T10:00:00Z' },
    { id: 'pending-new', restoreId: 'restore-new', remoteRestore: 'ready_to_commit', createdAt: '2026-12-26T17:00:00Z' },
    { id: 'aborted', restoreId: 'restore-aborted', remoteRestore: 'aborted', createdAt: '2026-12-27T10:00:00Z' }
  ];
  const calls = [];
  const messages = [];
  const action = createResumeAction(archives, async (archiveId, restoreId) => {
    calls.push([archiveId, restoreId]);
    return { status: 'committed' };
  }, true, messages);

  const result = await action();

  assert.deepEqual(calls, [['pending-new', 'restore-new']]);
  assert.equal(result.status, 'committed');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'success');
  assert.match(messages[0].message, /Restauro remoto concluído/);
});

test('quando existem vários processos pendentes exige o ID exacto e não escolhe automaticamente', async () => {
  const archives = [
    { id: 'pending-old', restoreId: 'restore-old', remoteRestore: 'staging', createdAt: '2026-12-25T11:00:00Z' },
    { id: 'pending-new', restoreId: 'restore-new', remoteRestore: 'ready_to_commit', createdAt: '2026-12-26T17:00:00Z' }
  ];
  const calls = [];
  const messages = [];
  const action = createResumeAction(archives, async (archiveId, restoreId) => {
    calls.push([archiveId, restoreId]);
    return { status: 'committed' };
  }, true, messages, 'restore-old');

  const result = await action();

  assert.deepEqual(calls, [['pending-old', 'restore-old']]);
  assert.equal(result.status, 'committed');
});

test('um ID inválido entre vários processos pendentes não inicia qualquer restauro', async () => {
  const messages = [];
  let resumeCalled = false;
  const action = createResumeAction([
    { id: 'pending-old', restoreId: 'restore-old', remoteRestore: 'staging', createdAt: '2026-12-25T11:00:00Z' },
    { id: 'pending-new', restoreId: 'restore-new', remoteRestore: 'ready_to_commit', createdAt: '2026-12-26T17:00:00Z' }
  ], async () => { resumeCalled = true; }, true, messages, 'wrong-id');

  const result = await action();

  assert.equal(result, false);
  assert.equal(resumeCalled, false);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'warning');
  assert.match(messages[0].message, /ID indicado não corresponde/);
});

test('um restauro bloqueado pelo diagnóstico continua disponível para nova validação', async () => {
  const calls = [];
  const messages = [];
  const action = createResumeAction([
    { id: 'blocked', restoreId: 'restore-blocked', remoteRestore: 'blocked', createdAt: '2026-12-26T17:00:00Z' }
  ], async (archiveId, restoreId) => {
    calls.push([archiveId, restoreId]);
    return { status: 'blocked', diagnostic: { compatible: false, issues: [{ code: 'trigger_mismatch', table: 'academic_history_enrollments' }] } };
  }, true, messages);

  const result = await action();

  assert.deepEqual(calls, [['blocked', 'restore-blocked']]);
  assert.equal(result.status, 'blocked');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'warning');
  assert.match(messages[0].message, /Nenhum dado remoto foi aplicado/);
  assert.match(messages[0].message, /trigger_mismatch/);
});

test('não tenta retomar quando não existem processos pendentes', async () => {
  const messages = [];
  let resumeCalled = false;
  const action = createResumeAction([
    { id: 'done', restoreId: 'restore-done', remoteRestore: 'committed', createdAt: '2026-12-25T10:00:00Z' }
  ], async () => { resumeCalled = true; }, true, messages);

  const result = await action();

  assert.equal(result, false);
  assert.equal(resumeCalled, false);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, 'info');
  assert.match(messages[0].message, /Não existe nenhum restauro remoto pendente/);
});

test('respeita o cancelamento antes de retomar o processo remoto', async () => {
  const messages = [];
  let resumeCalled = false;
  const action = createResumeAction([
    { id: 'pending', restoreId: 'restore-pending', remoteRestore: 'staging', createdAt: '2026-12-26T17:00:00Z' }
  ], async () => { resumeCalled = true; }, false, messages);

  const result = await action();

  assert.equal(result, false);
  assert.equal(resumeCalled, false);
  assert.equal(messages.length, 0);
});
test('o commit remoto continua por lotes até receber estado committed', async () => {
  const responses = [
    { data: { status: 'in_progress', applied_chunks: 10, total_chunks: 473, applied_rows: 5000, total_rows: 171338 } },
    { data: { status: 'in_progress', applied_chunks: 20, total_chunks: 473, applied_rows: 10000, total_rows: 171338 } },
    { data: { status: 'committed', restore_id: 'restore-batched', affected_rows: 171338 } }
  ];
  const calls = [];
  const progress = [];
  const sb = {
    async rpc(name, args) {
      calls.push([name, args]);
      return responses.shift();
    }
  };
  const source = extractFunctionWithArgs(backup, 'commitRemoteRestoreInBatches');
  const commitBatches = new Function(source + '; return commitRemoteRestoreInBatches;')();

  const result = await commitBatches(sb, 'restore-batched',
    (title, message, percent) => progress.push({ title, message, percent }));

  assert.equal(result.result.status, 'committed');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(([name, args]) => name === 'sge_backup_restore_commit' && args.p_restore_id === 'restore-batched'));
  assert.equal(progress.length, 2);
  assert.match(progress[0].message, /10\/473 blocos/);
  assert.match(progress[1].message, /20\/473 blocos/);
  assert.ok(progress[1].percent > progress[0].percent);
});

test('se a resposta do commit se perder mas o estado remoto já estiver committed, confirma pelo status', async () => {
  const calls = [];
  const sb = {
    async rpc(name, args) {
      calls.push(name);
      if (name === 'sge_backup_restore_commit') return { error: { message: 'resposta perdida' } };
      return { data: { status: 'committed', result: { affected_rows: 171338 }, diagnostic: { compatible: true } } };
    }
  };
  const source = extractFunctionWithArgs(backup, 'commitRemoteRestoreInBatches');
  const commitBatches = new Function(source + '; return commitRemoteRestoreInBatches;')();

  const result = await commitBatches(sb, 'restore-batched', () => {});

  assert.equal(result.result.status, 'committed');
  assert.equal(result.result.affected_rows, 171338);
  assert.deepEqual(calls, ['sge_backup_restore_commit', 'sge_backup_restore_status']);
  assert.equal(result.diagnostic.compatible, true);
});

test('o cancelamento remoto valida o UUID e usa a RPC autenticada sem expor operações directas', async () => {
  const source = backup;
  assert.match(source, /async function abortRemoteRestore\(restoreId\)/);
  assert.match(source, /sge_backup_restore_abort/);
  assert.match(source, /response\.data\.status !== 'aborted'/);
  assert.match(source, /abortRemoteRestore,listRecoveryArchives/);
});


test('a interface liga o cancelamento remoto a uma acção com validação e confirmação', () => {
  assert.match(html, /id="btn-abort-restore"/);
  assert.match(app, /getElementById\('btn-abort-restore'\)/);
  assert.match(app, /addEventListener\('click',cancelarPreparacaoRemota\)/);
  assert.match(app, /async function cancelarPreparacaoRemota\(\)/);
  assert.match(app, /api\.abortRemoteRestore\(restoreId\)/);
});
