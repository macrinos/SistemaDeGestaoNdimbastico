'use strict';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync('index.html','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const version='20261217-roster-reconcile4';
for(const asset of ['js/app.js','js/academic-history.js']){
  const url=asset+'?v='+version;
  assert.ok(html.includes(url),'index.html must load '+url);
  assert.ok(sw.includes('/'+url),'Service Worker must precache /'+url);
}
const importUrl='js/academic-operational-import.js?v=20261217-import11-roster6';
assert.ok(html.includes(importUrl),'index.html must load '+importUrl);
assert.ok(sw.includes('/'+importUrl),'Service Worker must precache /'+importUrl);
const importUiUrl='js/academic-operational-import-ui.js?v=20261217-ui9-roster7';
assert.ok(html.includes(importUiUrl),'index.html must load '+importUiUrl);
assert.ok(sw.includes('/'+importUiUrl),'Service Worker must precache /'+importUiUrl);
const swVersion=sw.match(/const SW_VERSION = '([^']+)'/)?.[1]||'';
assert.ok(swVersion.includes('roster-reconcile-20261217-11'),'Service Worker cache version must include the roster reconciliation version marker.');
console.log('PASS: index.html and Service Worker precache the same version of the retroactive-history modules and session lifecycle.');
