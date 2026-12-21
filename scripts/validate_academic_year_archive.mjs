import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261214233000_register_academic_year_archive.sql', import.meta.url), 'utf8');
const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const restoreMigration = readFileSync(new URL('../supabase/migrations/20261221162000_academic_year_archive_restore.sql', import.meta.url), 'utf8');

assert.equal(migration.split('$$').length - 1, 2, 'A RPC de arquivo deve ter delimitadores SQL completos.');
assert.ok(migration.includes('security invoker'), 'A RPC deve respeitar RLS.');
assert.ok(migration.includes('auth.uid() is null or not private.is_admin()'), 'Só o administrador pode registar o arquivo.');
assert.ok(migration.includes("p_storage_path not like 'closures/'"), 'O caminho deve ficar limitado à pasta da versão.');
assert.ok(migration.includes("p_sha256 !~ '^[0-9a-f]{64}$'"), 'O SHA-256 tem de ser validado.');
assert.ok(migration.includes("v_pending_identities>0 or v_unlinked_results>0"), 'Identidades pendentes devem bloquear o arquivo.');
assert.ok(migration.includes('v_pending_transitions>0 or v_unresolved_results>0'), 'Revisões e resultados por apurar devem bloquear o arquivo.');
assert.ok(migration.indexOf('Bloqueia primeiro a versão anual') < migration.indexOf('select * into v_existing'), 'O registo deve serializar tentativas concorrentes.');
assert.ok(migration.includes('jsonb_typeof(p_manifest->\'files\') is distinct from \'array\''), 'O manifesto deve conter a lista de ficheiros.');
assert.ok(migration.includes('storage.objects o'), 'A RPC deve confirmar que o objecto existe no bucket privado.');
assert.ok(migration.includes("archive_status='verified'"), 'Só deve registar arquivo verificado.');
assert.ok(migration.includes('archive_uploaded_verified'), 'O registo do arquivo deve ser auditado.');
assert.ok(migration.includes("set status='archived'"), 'O arquivo concluído deve fechar a versão anual.');

assert.ok(js.includes('new JSZip()'), 'A cópia exportável deve ser criada em ZIP.');
assert.ok(js.includes('async function fetchAllRows'), 'A exportação deve paginar os dados sem truncar no limite REST.');
assert.ok(js.includes('allHistoryLinks'), 'O arquivo deve preservar ligações históricas de todos os anos para as identidades incluídas.');
assert.ok(js.includes('nextYearStudents') && js.includes('transicao/alunos-novo-ano.json'), 'O arquivo final deve incluir os registos operacionais criados para o novo ano.');
assert.match(restoreMigration, /elsif v_table = 'alunos' then[\s\S]*?item\.value -> 'data' ->> 'anoLectivo' = v_year/, 'O restauro não pode repor alunos criados para anos lectivos seguintes.');
assert.match(restoreMigration, /if v_table in \\([\\s\\S]*?'users','profiles','teacher_permissions','teachers'[\\s\\S]*?then\\s+v_count := 0;/,
  'O restauro deve preservar contas, perfis, permissões e professores globais.');
assert.match(restoreMigration, /where item\\.value ->> 'id' = '__cn_decisoes_' \\|\\| v_year/,
  'A reposição de cfg deve limitar-se às decisões do ano seleccionado.');
assert.match(restoreMigration, /'academic_history_students','academic_history_curricula','academic_history_curriculum_disciplines'[\\s\\S]*?do nothing/,
  'Identidades e currículos existentes não podem ser sobrescritos por uma fotografia antiga.');
assert.ok(js.includes('academic_history_enrollments'), 'O arquivo deve incluir o histórico de matrículas.');
assert.ok(js.includes('academic_history_grades'), 'O arquivo deve incluir classificações históricas.');
assert.ok(js.includes('academic_history_import_rows'), 'O arquivo deve incluir linhas de importação interpretadas.');
assert.ok(js.includes('sge_conselho_decisoes_ano') && js.includes('closure.council_decisions_snapshot') && js.includes('decisoes-conselho.json'), 'O arquivo deve preservar exactamente as decisões oficiais fotografadas na consolidação.');
assert.ok(js.includes('academic_year_audit_log'), 'O arquivo deve incluir auditoria do encerramento.');

assert.match(js, /fetchAllRows\(client,'cfg',q=>q\.eq\('id','main'\)\)/,
  'O arquivo deve incluir o registo canónico cfg/main, onde vive a configuração v.ano.');
assert.doesNotMatch(js, /fetchAllRows\(client,'cfg',q=>q\.filter\('data->>ano'/,
  'A exportação não pode procurar o ano no nível errado do JSON cfg.');

assert.ok(js.includes('original_excel_files_included:false'), 'A limitação dos binários Excel originais deve ser declarada.');
assert.ok(js.includes("storage.from('academic-year-archives').upload"), 'O ZIP deve ser enviado para o bucket privado.');
assert.ok(js.includes("storage.from('academic-year-archives').download"), 'O upload deve ser descarregado para verificação.');
assert.ok(js.includes('verifiedSha!==archiveSha'), 'O SHA-256 do ZIP descarregado deve ser comparado.');
assert.ok(js.includes("rpc('register_academic_year_archive'"), 'O registo final deve ser transaccional no Supabase.');
assert.ok(js.includes('async function downloadArchiveRecord'), 'O arquivo deve continuar descarregável depois de recarregar a página.');
assert.ok(index.includes('academic-year-lifecycle.js?v=20261221-backup-restore4'), 'A referência do script deve invalidar a cache.');

console.log('PASS — arquivo ZIP integral, paginação, SHA-256, Storage privado, bloqueios e auditoria.');
