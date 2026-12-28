const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const sw = fs.readFileSync(require.resolve('../sw.js'), 'utf8');

function createCacheStorage(initial) {
  const stores = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
  const cacheApi = {
    async keys() { return [...stores.keys()]; },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        async keys() { return [...entries.keys()]; },
        async match(request) { return entries.get(typeof request === 'string' ? request : request.url); },
        async put(request, response) {
          entries.set(typeof request === 'string' ? request : request.url, response);
        }
      };
    },
    async delete(name) { return stores.delete(name); }
  };
  return { api: cacheApi, stores };
}

async function activateWorker(cacheStorage) {
  const listeners = {};
  const self = {
    addEventListener(type, callback) { listeners[type] = callback; },
    registration: { active: {} },
    clients: { async claim() {} },
    async skipWaiting() {}
  };
  vm.runInNewContext(sw, { self, caches: cacheStorage.api, console });
  let activation;
  listeners.activate({ waitUntil(promise) { activation = promise; } });
  await activation;
}

test('a activação migra páginas e recursos estáticos antes de apagar caches antigas', async () => {
  const oldStatic = 'sge-old-static';
  const oldPages = 'sge-old-pages';
  const newerStatic = 'sge-newer-static';
  const oldApi = 'sge-old-api';
  const storage = createCacheStorage({
    [oldStatic]: { '/js/app.js?v=old': 'app-js-old', '/css/styles.css': 'styles-css' },
    [newerStatic]: { '/js/app.js?v=old': 'app-js-newest' },
    [oldPages]: { '/index.html': 'offline-index' },
    [oldApi]: { '/api/temporary': 'temporary-api' }
  });
  await activateWorker(storage);

  const version = sw.match(/const SW_VERSION = '([^']+)'/)[1];
  const newStatic = storage.stores.get(version + '-static');
  const newPages = storage.stores.get(version + '-pages');
  assert.equal(newStatic.get('/js/app.js?v=old'), 'app-js-newest');
  assert.equal(newStatic.get('/css/styles.css'), 'styles-css');
  assert.equal(newPages.get('/index.html'), 'offline-index');
  assert.equal(storage.stores.has(oldStatic), false);
  assert.equal(storage.stores.has(newerStatic), false);
  assert.equal(storage.stores.has(oldPages), false);
  assert.equal(storage.stores.has(oldApi), false);
});

test('se a migração de recursos falhar, as caches antigas não são apagadas', async () => {
  const listeners = {};
  const self = {
    addEventListener(type, callback) { listeners[type] = callback; },
    registration: { active: {} },
    clients: { async claim() {} },
    async skipWaiting() {}
  };
  const caches = {
    async keys() { return ['sge-old-static']; },
    async open(name) {
      if (name === 'sge-old-static') return {
        async keys() { return ['/js/app.js']; },
        async match() { return 'old-app'; }
      };
      return {
        async match() { return undefined; },
        async put() { throw new Error('quota'); }
      };
    },
    async delete() { throw new Error('cache antiga não deve ser apagada'); }
  };
  vm.runInNewContext(sw, { self, caches, console });
  let activation;
  listeners.activate({ waitUntil(promise) { activation = promise; } });
  await assert.rejects(activation, /quota/);
});

test('a navegação Offline prefere o HTML migrado ao shell novo com scripts ainda não cacheados', async () => {
  const listeners = {};
  const calls = [];
  const version = sw.match(/const SW_VERSION = '([^']+)'/)[1];
  const oldPage = { marker: 'old-html-with-matching-cached-scripts' };
  const newShell = { marker: 'new-html-with-new-script-versions' };
  const caches = {
    async open(name) {
      calls.push(name);
      return {
        async match() {
          if (name === version + '-pages') return oldPage;
          if (name === version + '-static') return newShell;
          return undefined;
        },
        async put() {}
      };
    },
    async match() {
      throw new Error('a navegação não deve procurar globalmente entre caches');
    },
    async keys() { return []; },
    async delete() { return true; }
  };
  const self = {
    location: { origin: 'https://sge.example.test' },
    registration: { active: {} },
    clients: { async claim() {} },
    addEventListener(type, callback) { listeners[type] = callback; },
    async skipWaiting() {}
  };
  new Function('self', 'caches', 'URL', 'Request', 'Response', 'fetch', 'console', sw)(
    self, caches, URL, Request, Response,
    async () => { throw new Error('não deve ir à rede'); },
    { log() {}, warn() {}, error() {} }
  );
  let responsePromise;
  listeners.fetch({
    request: { url: 'https://sge.example.test/index.html', method: 'GET', mode: 'navigate' },
    respondWith(promise) { responsePromise = promise; }
  });
  const response = await responsePromise;
  assert.equal(response, oldPage);
  assert.deepEqual(calls.slice(0, 1), [version + '-pages']);
});

test('uma actualização forçada sem rede regressa à página previamente guardada', async () => {
  const listeners = {};
  const version = sw.match(/const SW_VERSION = '([^']+)'/)[1];
  const oldPage = { marker: 'previous-offline-page' };
  const self = {
    location: { origin: 'https://sge.example.test' },
    registration: { active: {} },
    clients: { async claim() {} },
    addEventListener(type, callback) { listeners[type] = callback; },
    async skipWaiting() {}
  };
  const caches = {
    async open(name) {
      return {
        async match() { return name === version + '-pages' ? oldPage : undefined; },
        async put() {}
      };
    },
    async match() { throw new Error('não deve procurar globalmente'); },
    async keys() { return []; },
    async delete() { return true; }
  };
  new Function('self', 'caches', 'URL', 'Request', 'Response', 'fetch', 'console', sw)(
    self, caches, URL, Request, Response,
    async () => { throw new Error('offline'); },
    { log() {}, warn() {}, error() {} }
  );
  let responsePromise;
  listeners.fetch({
    request: { url: 'https://sge.example.test/index.html?_sge_refresh=1', method: 'GET', mode: 'navigate' },
    respondWith(promise) { responsePromise = promise; }
  });
  assert.equal(await responsePromise, oldPage);
});

test('sem página migrada, a navegação usa o shell estático guardado', async () => {
  const listeners = {};
  const version = sw.match(/const SW_VERSION = '([^']+)'/)[1];
  const shell = { marker: 'cached-minimal-shell' };
  const self = {
    location: { origin: 'https://sge.example.test' },
    registration: { active: {} },
    clients: { async claim() {} },
    addEventListener(type, callback) { listeners[type] = callback; },
    async skipWaiting() {}
  };
  const caches = {
    async open(name) {
      return {
        async match() { return name === version + '-static' ? shell : undefined; },
        async put() {}
      };
    },
    async match() { throw new Error('não deve procurar globalmente'); },
    async keys() { return []; },
    async delete() { return true; }
  };
  new Function('self', 'caches', 'URL', 'Request', 'Response', 'fetch', 'console', sw)(
    self, caches, URL, Request, Response,
    async () => { throw new Error('offline'); },
    { log() {}, warn() {}, error() {} }
  );
  let responsePromise;
  listeners.fetch({
    request: { url: 'https://sge.example.test/index.html', method: 'GET', mode: 'navigate' },
    respondWith(promise) { responsePromise = promise; }
  });
  assert.equal(await responsePromise, shell);
});
