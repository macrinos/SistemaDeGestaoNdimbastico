'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('sincronização inicial e verificação da cache usam RPC e fallback RLS apenas quando a RPC falta', () => {
  const sync = read('js/sge-sync.js');
  assert.match(sync, /client\.rpc\('sge_sync_visible_notes', \{ p_ano_lectivo: ano \|\| null \}\)/);
  assert.match(sync, /_fetchNotasVisiveis\(ano\)/);
  assert.match(sync, /useScopedRpc = item\.table === 'notas' && typeof client\.rpc === 'function'/);\n  assert.match(sync, /useScopedRpc && _isMissingNotesSyncRpc\(error\)/);
  assert.match(sync, /client\.from\('notas'\)\.select\('id'\)/);
  assert.match(sync, /useScopedRpc && _isMissingNotesSyncRpc\(error\)/);
  assert.match(sync, /client\.from\('notas'\)\.select\('id,data'\)/);
  assert.match(sync, /error\.code === 'PGRST202'/);
});

test('auditoria mobile conta apenas as notas acessíveis ao utilizador autenticado', () => {
  const mobile = read('js/mobile.js');
  const audit = mobile.slice(mobile.indexOf('async function _sgeMobileSyncAudit()'), mobile.indexOf('window._sgeMobileSyncAudit ='));
  assert.match(audit, /client\.rpc\('sge_sync_visible_notes'/);
  assert.match(audit, /p_ano_lectivo: byYear \? \(ano \|\| null\) : null/);
  assert.match(audit, /select\('id', \{ count: 'exact', head: true \}\)/);
  assert.match(audit, /result\.error\.code === 'PGRST202'/);
  assert.match(audit, /client\.from\('notas'\)\.select\('id', \{ count: 'exact', head: true \}\)/);
  assert.doesNotMatch(audit, /countRemote\('notas', false\)[\s\S]{0,120}client\.from\('notas'\)/);
});

test('RPC de leitura em lote valida identidade activa e replica atribuições e conselho de turma', () => {
  const migration = read('supabase/migrations/20261227195847_move_scoped_note_sync_rpc_to_private.sql');
  assert.match(migration, /FUNCTION private\.sge_sync_visible_notes\(p_ano_lectivo text\)/);
  assert.match(migration, /SECURITY DEFINER/);
  assert.match(migration, /FUNCTION public\.sge_sync_visible_notes\(p_ano_lectivo text\)[\s\S]*?SECURITY INVOKER/);
  assert.match(migration, /SET search_path TO ''/);
  assert.match(migration, /p\.id = \(SELECT auth\.uid\(\)\)/);
  assert.match(migration, /p\.status = 'active'/);
  assert.match(migration, /p\.role IN \([\s\S]*?'teacher'/);
  assert.match(migration, /public\.teacher_permissions/);
  assert.match(migration, /jsonb_array_elements\(/);
  assert.match(migration, /private\.normalize_teacher_disc/);
  assert.match(migration, /council_assignments/);
  assert.match(migration, /allowed_student_disciplines/);
  assert.match(migration, /allowed\.disciplina IS NULL/);
  assert.match(migration, /p_ano_lectivo IS NULL OR n\.data->>'anoLectivo' = p_ano_lectivo/);
  assert.match(migration, /REVOKE ALL ON FUNCTION private\.sge_sync_visible_notes\(text\) FROM PUBLIC, anon/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION private\.sge_sync_visible_notes\(text\) TO authenticated/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.sge_sync_visible_notes\(text\) FROM PUBLIC, anon/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.sge_sync_visible_notes\(text\) TO authenticated/);
  assert.doesNotMatch(migration, /service_role|EXECUTE IMMEDIATE/i);
});

test('RLS original continua como invoker e as novas rotas não abrem acesso directo à tabela', () => {
  const migration = read('supabase/migrations/20261227195242_add_scoped_note_sync_rpc.sql');
  assert.match(migration, /FUNCTION private\.can_write_note[\s\S]*?SECURITY INVOKER/);
  assert.match(migration, /FUNCTION private\.can_read_note[\s\S]*?SECURITY INVOKER/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.sge_sync_visible_notes\(text\) FROM PUBLIC, anon/);
  assert.doesNotMatch(migration, /GRANT SELECT ON TABLE public\.notas/);
});

test('índices de notas cobrem o ano lectivo e a junção por aluno sem alterar os dados', () => {
  const yearIndex = read('supabase/migrations/20261227194203_index_notas_ano_lectivo_for_sync.sql');
  const studentIndex = read('supabase/migrations/20261227194346_index_notas_student_year_sync.sql');
  const dropUnused = read('supabase/migrations/20261227195743_drop_unused_notas_year_index.sql');
  assert.match(yearIndex, /CREATE INDEX IF NOT EXISTS notas_ano_lectivo_id_idx ON public\.notas \(\(data->>'anoLectivo'\), id\)/);
  assert.match(studentIndex, /CREATE INDEX IF NOT EXISTS notas_aluno_ano_id_idx ON public\.notas \(\(data->>'alunoId'\), \(data->>'anoLectivo'\), id\)/);
  assert.match(dropUnused, /DROP INDEX IF EXISTS public\.notas_ano_lectivo_id_idx/);
  assert.doesNotMatch(yearIndex + studentIndex + dropUnused, /UPDATE public\.notas|DELETE FROM public\.notas|TRUNCATE/i);
});
