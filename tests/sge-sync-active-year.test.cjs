'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pathModule = require('node:path');

const root = pathModule.resolve(__dirname, '..');
const sync = fs.readFileSync(pathModule.join(root, 'js/sge-sync.js'), 'utf8');

function loadYearRefresh(mock) {
  const start = sync.indexOf('  async function _syncRefreshOfficialSchoolYear(');
  const end = sync.indexOf('\n  async function _readSyncChangeWatermark(', start);
  assert.ok(start >= 0 && end > start, 'helper do ano lectivo encontrado');
  const source = sync.slice(start, end);
  return new Function('window', '_dbPut', 'console', source + '\nreturn _syncRefreshOfficialSchoolYear;')(
    mock.window, mock.dbPut, { log() {} }
  );
}

test('A sincronização aplica e persiste o ano oficial antes de usar o ano local antigo', async () => {
  const writes = [];
  const invalidations = [];
  const window = {
    S: { ano: '2025/2026', escola: 'Escola antiga' },
    _sgeInvalidateSupabaseReadCache(table, reason) { invalidations.push({ table, reason }); },
    _sgeGetCachedSupabaseDoc: async () => ({
      exists: () => true,
      data: () => ({
        k: 'main',
        id: 'main',
        v: { ano: '2026/2027', escola: 'Escola oficial' },
        _updatedAt: 123
      })
    }),
    _sgeApplyRemoteSettings(settings) {
      this.S = { ...this.S, ...settings };
    }
  };
  const refresh = loadYearRefresh({ window, dbPut: async (store, record) => writes.push({ store, record }) });

  const year = await refresh(null);

  assert.equal(year, '2026/2027');
  assert.equal(window.S.ano, '2026/2027');
  assert.equal(window.S.escola, 'Escola oficial');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].store, 'cfg');
  assert.equal(writes[0].record.k, 'main');
  assert.equal(writes[0].record.v.ano, '2026/2027');
  assert.deepEqual(invalidations, [{ table: 'cfg', reason: 'official-school-year-sync' }]);
});

test('O helper não reescreve a configuração quando o ano local já está actualizado', async () => {
  let writes = 0;
  let applies = 0;
  const window = {
    S: { ano: '2026/2027' },
    _sgeInvalidateSupabaseReadCache() {},
    _sgeGetCachedSupabaseDoc: async () => ({
      exists: () => true,
      data: () => ({ k: 'main', v: { ano: '2026/2027' } })
    }),
    _sgeApplyRemoteSettings() { applies++; }
  };
  const refresh = loadYearRefresh({ window, dbPut: async () => { writes++; } });

  assert.equal(await refresh(null), '2026/2027');
  assert.equal(writes, 0);
  assert.equal(applies, 0);
});

test('O helper interrompe a sincronização se o servidor não fornecer um ano oficial válido', async () => {
  const invalidConfigs = [
    { exists: () => false, data: () => null },
    { exists: () => true, data: () => ({ k: 'main', v: {} }) },
    { exists: () => true, data: () => ({ k: 'main', v: { ano: ' ' } }) }
  ];

  for (const remoteDoc of invalidConfigs) {
    const window = {
      S: { ano: '2025/2026' },
      _sgeInvalidateSupabaseReadCache() {},
      _sgeGetCachedSupabaseDoc: async () => remoteDoc
    };
    const refresh = loadYearRefresh({ window, dbPut: async () => {} });
    await assert.rejects(refresh(), /ano lectivo oficial|configuração oficial/i);
    assert.equal(window.S.ano, '2025/2026');
  }
});

test('A sincronização inicial e a incremental actualizam o ano antes de calcular o cursor', () => {
  const initial = sync.indexOf('async function sincronizacaoInicial(');
  const initialRefresh = sync.indexOf('await _syncRefreshOfficialSchoolYear()', initial);
  const initialCursor = sync.indexOf('const cursorKey = _syncChangeCursorKey()', initial);
  assert.ok(initial >= 0 && initialRefresh > initial && initialCursor > initialRefresh);

  const incremental = sync.indexOf('async function sincronizarNotasIncremental(');
  const incrementalRefresh = sync.indexOf('await _syncRefreshOfficialSchoolYear()', incremental);
  const incrementalCursor = sync.indexOf('const cursorKey = _syncChangeCursorKey()', incremental);
  assert.ok(incremental >= 0 && incrementalRefresh > incremental && incrementalCursor > incrementalRefresh);
});
