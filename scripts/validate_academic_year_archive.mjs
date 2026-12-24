import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261214233000_register_academic_year_archive.sql', import.meta.url), 'utf8');
const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
const localMigration = readFileSync(new URL('../supabase/migrations/20261223131951_academic_year_local_zip_only.sql', import.meta.url), 'utf8');
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const lazy = readFileSync(new URL('../js/sge-lazy-loader.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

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
assert.doesNotMatch(js, /storage\.from\('academic-year-archives'\)\.upload/, 'Nenhum backup novo pode ser enviado para o Storage.');
assert.ok(js.includes("storage.from('academic-year-archives').download"), 'O upload deve ser descarregado para verificação.');
assert.ok(js.includes('await inspectArchiveByMeta({closure_id:lastClosureId,sha256:archiveSha,file_size_bytes:blob.size,manifest},blob)'), 'O ZIP anual deve ser verificado localmente antes do registo.');
assert.ok(js.includes("rpc('register_academic_year_archive_local'"), 'O registo final deve guardar apenas metadados no Supabase.');
assert.ok(js.includes('downloadArchiveCopy'), 'O arquivo deve continuar descarregável depois de recarregar a página.');
assert.ok(js.includes('new Set(actualPaths).size!==actualPaths.length'), 'A validação deve rejeitar ficheiros duplicados no ZIP.');
assert.ok(js.includes('Este arquivo ZIP é descarregado localmente e não é enviado para o Supabase Storage.'), 'O LEIA-ME deve identificar o arquivo como local.');
assert.ok(js.includes('parsed.length!==Number(entry.records)'), 'A validação deve confirmar as contagens dos JSON.');
assert.ok(js.includes("rpc('begin_academic_year_restore_local'") && js.includes("rpc('commit_academic_year_restore_local'"), 'O restauro anual deve usar as RPCs locais.');
assert.ok(js.includes("rpc('begin_academic_year_preventive_recovery_local'") && js.includes("rpc('commit_academic_year_preventive_recovery_local'"), 'A recuperação preventiva deve usar as RPCs locais.');
assert.ok(js.includes('await inspectPreventiveSnapshot({backup_manifest:manifest,backup_file_size_bytes:blob.size,backup_sha256:digest,closure_id:meta.closure_id},blob)'), 'A salvaguarda preventiva deve ser validada antes do download.');
assert.ok(js.includes('data-ayl-preventive-file') && js.includes('recoverPreventiveBackup(run,button,file)'), 'A recuperação preventiva deve permitir seleccionar o ZIP local.');
assert.ok(js.includes("storage.from('academic-year-archives').download"), 'Os arquivos antigos no Storage devem continuar descarregáveis.');
assert.ok(localMigration.includes('register_academic_year_archive_local') && localMigration.includes('begin_academic_year_restore_local') && localMigration.includes('commit_academic_year_restore_local'), 'A migração deve disponibilizar registo e restauro locais.');
assert.ok(localMigration.includes('begin_academic_year_preventive_recovery_local') && localMigration.includes('commit_academic_year_preventive_recovery_local'), 'A migração deve disponibilizar recuperação preventiva local.');
assert.ok(localMigration.includes("jsonb_array_length(case when jsonb_typeof(p_manifest->'files')='array' then p_manifest->'files' else '[]'::jsonb end)<>38"), 'O registo deve exigir os 38 ficheiros do arquivo anual.');
assert.ok(localMigration.includes("jsonb_array_length(case when jsonb_typeof(p_safety_manifest->'files')='array' then p_safety_manifest->'files' else '[]'::jsonb end)<>34"), 'A recuperação deve exigir os 34 ficheiros preventivos.');
assert.ok(localMigration.includes("('historico/auditoria-importacoes.json','academic_history_audit_log')"), 'A auditoria do Histórico Escolar deve ser reposta.');
assert.ok(localMigration.includes("and source_kind='annual_archive'"), 'O commit anual deve rejeitar processos preventivos.');
assert.ok(localMigration.includes("set status='archived',archived_at=coalesce(archived_at,now())"), 'O encerramento deve regressar ao estado archived após restauro.');
assert.ok(localMigration.includes('revoke all on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) from public,anon,authenticated;'), 'A RPC antiga de upload deve ficar revogada.');
assert.ok(localMigration.includes('drop policy if exists academic_year_archives_storage_admin_insert on storage.objects;') && localMigration.includes('drop policy if exists academic_year_archives_storage_admin_update on storage.objects;'), 'O Storage deve bloquear novos uploads e substituições.');
assert.doesNotMatch(localMigration, /drop policy if exists academic_year_archives_storage_admin_select/i, 'A leitura de arquivos antigos deve permanecer activa.');
assert.doesNotMatch(localMigration, /from\s+storage\.objects/i, 'As RPCs locais não podem depender de ficheiros no Storage.');
assert.ok(app.includes("zip.file('backup.json',payload)") && app.includes("format:'SGE_BACKUP_ZIP'"), 'O backup geral deve ser um ZIP com manifesto.');
assert.ok(app.includes("a.download = 'sge_backup'+suffix+'_'+new Date().toISOString().slice(0,10)+'.zip'"), 'O backup geral deve descarregar com extensão ZIP.');
assert.ok(app.includes('ensureBackupZipLibrary') && app.includes("loadFeature('backup-zip'"), 'O backup geral deve carregar JSZip sob-demanda.');
assert.ok(app.includes('JSZipLib.loadAsync(file,{checkCRC32:true})'), 'A importação deve validar o CRC do ZIP.');
assert.ok(index.includes('Criar Backup ZIP') && index.includes('Importar Backup ZIP') && index.includes('accept=".zip,application/zip"'), 'A interface deve aceitar e identificar ZIP.');
assert.ok(index.includes('js/app.js?v=local-backup-zip-20261224-main1898c29'), 'A cache do módulo principal deve ser invalidada.');
assert.ok(index.includes('js/sge-lazy-loader.js?v=tab-modules-v6-local-zip-20261224-main1898c29'), 'A cache do carregador lazy deve ser invalidada.');
assert.ok(lazy.includes('js/academic-year-lifecycle.js?v=local-zip-20261223-v2'), 'A cache do módulo anual deve ser invalidada.');
assert.ok(index.includes('js/sge-sync.js?v=vip-startup-cache-v2-minipauta-lock-20261223') && index.includes('js/mobile.js?v=20261222-partial-sync-notices'), 'As referências actuais dos módulos sync/mobile devem ser preservadas.');
assert.equal((localMigration.match(/create or replace function public\./g)||[]).length,5, 'A migração deve definir as cinco RPCs locais.');
assert.ok(localMigration.includes('alter column storage_path drop not null') && localMigration.includes('alter column backup_storage_path drop not null'), 'Os registos locais devem permitir ausência de caminhos Storage.');

console.log('PASS — ZIP local geral e anual, SHA-256, restauro, compatibilidade histórica e bloqueios Storage.');
