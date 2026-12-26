'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/sge-backup-integral/index.ts'), 'utf8');
const client = fs.readFileSync(path.join(root, 'js/sge-backup-integral.js'), 'utf8');

test('a exportação em lote pagina até à contagem total mesmo quando PostgREST limita cada resposta', () => {
  const batchAt = edge.indexOf('if(body.action==="export_batch")');
  const batchEnd = edge.indexOf('if(body.action!=="export_page")', batchAt);
  assert.ok(batchAt >= 0 && batchEnd > batchAt);
  const batch = edge.slice(batchAt, batchEnd);
  assert.match(batch, /let pageSize=cursor\?Number\(cursor\.page_size\|\|1000\):1000/);
  assert.match(batch, /let pageLimit=pageSize/);
  assert.match(batch, /query\.range\(offset,offset\+pageLimit-1\)/);
  assert.match(batch, /offset\+=pageRows\.length/);
  assert.match(batch, /pageRows\.length<pageLimit&&offset<Number\(total\)\)pageSize=pageRows\.length/);
  assert.match(batch, /if\(!pageRows\.length&&offset<Number\(total\)\)/);
  assert.match(batch, /offset===Number\(total\)/);
  assert.doesNotMatch(batch, /pageRows\.length\s*<\s*pageLimit\s*\)\s*break/);

  // Simula max-rows=350 com bloco pedido de 1000: nenhum offset é saltado.
  const total = 2407, serverMaxRows = 350;
  let offset = 0, calls = 0, pageSize = 1000;
  while (offset < total) {
    const returned = Math.min(serverMaxRows, pageSize, total - offset);
    assert.ok(returned > 0);
    offset += returned;
    if (returned < pageSize && offset < total) pageSize = returned;
    calls++;
  }
  assert.equal(offset, total);
  assert.equal(calls, 7);
});

test('cada invocação limita páginas, bytes e tempo e devolve cursor de continuação', () => {
  const batchAt = edge.indexOf('if(body.action==="export_batch")');
  const batchEnd = edge.indexOf('if(body.action!=="export_page")', batchAt);
  const batch = edge.slice(batchAt, batchEnd);
  assert.match(batch, /Math\.min\(12,Number\(body\.max_pages\)\|\|8\)/);
  assert.match(batch, /Math\.min\(8\*1024\*1024,Number\(body\.max_bytes\)\|\|5\*1024\*1024\)/);
  assert.match(batch, /Math\.min\(10000,Number\(body\.max_ms\)\|\|8500\)/);
  assert.match(batch, /AbortSignal\.timeout/);
  assert.match(batch, /signal\.aborted&&pages>0/);
  assert.match(batch, /pageTimedOut\|\|batchBudgetReached/);
  assert.match(batch, /next_cursor:complete\?null:\{table,offset,total,page_size:pageSize\}/);
  assert.match(batch, /complete,next_cursor/);
  assert.match(client, /max_pages:12/);
});

test('uma falha a meio ou uma resposta parcial impede a criação do ZIP', () => {
  assert.match(client, /if \(error \|\| !data \|\| data\.error\)/);
  assert.match(client, /exportação parcial/);
  assert.match(client, /a contagem total mudou durante a exportação/);
  assert.match(client, /cursor de continuação inválido ou sem progresso/);
  assert.match(client, /data\.next_cursor\.page_size/);
  assert.match(client, /Backup interrompido: não foi possível garantir a recolha integral/);
});

test('a exportação valida chaves primárias e completude antes de adicionar a tabela ao ZIP', () => {
  assert.match(client, /const seenKeys = new Set\(\)/);
  assert.match(client, /foi detectada uma chave primária repetida/);
  assert.match(client, /rows\.length !== expectedCount/);
  assert.match(client, /files\[path\] = JSON\.stringify\(rows\)/);
});

test('há um bloqueio exclusivo entre separadores e contra duplo clique', () => {
  assert.match(client, /_backupExportActive/);
  assert.match(client, /navigator\.locks\.request\('sge-backup-integral-export'/);
  assert.match(client, /ifAvailable:true/);
  assert.match(client, /Já existe uma exportação integral em curso noutro separador/);
});

test('a autenticação VIP e a validação da sessão continuam a ocorrer uma vez por invocação', () => {
  assert.equal((edge.match(/await requireVip\(req\)/g) || []).length, 1);
  assert.match(edge, /caller\.auth\.getUser\(token\)/);
  assert.match(edge, /data\.user\.email/);
  assert.match(edge, /profile\.role!==\"admin\"\|\|profile\.status!==\"active\"/);
});

test('o formato ZIP e os blocos de restauro de 500 linhas permanecem compatíveis com backups antigos', () => {
  assert.match(client, /const CHUNK = 500/);
  assert.match(client, /rows\.slice\(index\*500,\(index\+1\)\*500\)/);
  assert.match(client, /manifest\.format!=='SGE_BACKUP_INTEGRAL'/);
  assert.match(client, /\['2\.0\.0','3\.0\.0'\]/);
  assert.match(client, /p_chunk_index:task\.index/);
});
