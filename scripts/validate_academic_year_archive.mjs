import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261214233000_register_academic_year_archive.sql', import.meta.url), 'utf8');
const localMigration = readFileSync(new URL('../supabase/migrations/20261223050000_academic_year_local_zip_only.sql', import.meta.url), 'utf8');
const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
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
assert.ok(!js.includes("storage.from('academic-year-archives').upload"), 'Nenhum backup novo pode ser enviado para o Storage.');
assert.ok(js.includes('downloadLocalZip(blob,fileName)'), 'O arquivo anual deve ser descarregado localmente.');
assert.ok(js.includes('await inspectArchiveByMeta({closure_id:lastClosureId,sha256:archiveSha,file_size_bytes:blob.size,manifest},blob)'), 'O ZIP deve ser integralmente verificado antes de ser registado como arquivo final.');
assert.ok(js.includes("rpc('register_academic_year_archive_local'"), 'O registo local deve guardar apenas metadados.');
assert.ok(js.includes("rpc('begin_academic_year_restore_local'"), 'A restauração anual deve usar a RPC local.');
assert.ok(js.includes("rpc('commit_academic_year_restore_local'"), 'A restauração anual deve concluir pela RPC local.');
assert.ok(js.includes("rpc('begin_academic_year_preventive_recovery_local'"), 'A recuperação preventiva deve usar a RPC local.');
assert.ok(js.includes("rpc('commit_academic_year_preventive_recovery_local'"), 'A recuperação preventiva deve concluir pela RPC local.');
assert.ok(js.includes('accept=".zip,application/zip"'), 'A interface deve permitir seleccionar ZIPs locais.');
assert.ok(localMigration.includes('register_academic_year_archive_local'), 'A migração deve registar arquivos locais.');
assert.ok(localMigration.includes("p_manifest->>'schema_version' is distinct from '1.1.0'") && localMigration.includes("jsonb_array_length(case when jsonb_typeof(p_manifest->'files')='array' then p_manifest->'files' else '[]'::jsonb end)<>38"), 'O registo local deve exigir o manifesto e os 38 ficheiros do arquivo anual.');
assert.ok(localMigration.includes('begin_academic_year_restore_local') && localMigration.includes('commit_academic_year_restore_local'), 'A migração deve suportar restauro local.');
assert.ok(localMigration.includes('begin_academic_year_preventive_recovery_local') && localMigration.includes('commit_academic_year_preventive_recovery_local'), 'A migração deve suportar recuperação preventiva local.');
assert.doesNotMatch(localMigration, /from\\s+storage\\.objects/i, 'As novas RPCs locais não podem consultar objectos no Storage.');
assert.ok(localMigration.includes('revoke all on function public.register_academic_year_archive(uuid,text,text,text,bigint,jsonb) from public,anon,authenticated;'), 'O registo antigo de arquivos remotos deve ficar desactivado.');
assert.ok(localMigration.includes('drop policy if exists academic_year_archives_storage_admin_insert on storage.objects;') && localMigration.includes('drop policy if exists academic_year_archives_storage_admin_update on storage.objects;'), 'O Storage não deve aceitar novos uploads ou substituições de backups.');
assert.ok(!localMigration.includes('drop policy if exists academic_year_archives_storage_admin_select'), 'A leitura dos arquivos históricos deve continuar disponível.');
assert.ok(localMigration.includes("r->'data'->>'anoLectivo' is distinct from v_run.school_year"), 'O restauro deve impedir alunos e notas de outro ano lectivo.');
assert.ok(localMigration.includes("r->'data'->>'anoLectivo' is distinct from v_next_year"), 'O restauro deve validar os alunos do ano seguinte.');
assert.ok(localMigration.includes("('historico/auditoria-importacoes.json','academic_history_audit_log')"), 'O restauro deve reaplicar a auditoria do Histórico Escolar.');
assert.ok(localMigration.includes("and source_kind='annual_archive'"), 'O commit anual não pode aceitar processos de recuperação preventiva.');
assert.ok(localMigration.includes("set status='archived',archived_at=coalesce(archived_at,now())"), 'O restauro deve repor o encerramento no estado arquivado compatível com o arquivo verificado.');
assert.ok(js.includes('new Set(actualPaths).size!==actualPaths.length'), 'A validação deve rejeitar caminhos duplicados no manifesto anual.');
assert.ok(js.includes('parsed.length!==Number(entry.records)'), 'A validação deve confirmar a contagem de registos em cada JSON.');
assert.ok(js.includes('await inspectPreventiveSnapshot({backup_manifest:manifest,backup_file_size_bytes:blob.size,backup_sha256:digest,closure_id:meta.closure_id},blob)'), 'A salvaguarda preventiva deve ser verificada antes do download.');
assert.ok(js.includes("button.addEventListener('click',()=>{\n    const file=section.querySelector('[data-ayl-preventive-file"), 'A recuperação deve ler o ZIP depois de o utilizador o seleccionar.');
assert.ok(js.indexOf("const file=section.querySelector('[data-ayl-preventive-file") > js.indexOf("section.querySelectorAll('[data-ayl-preventive-recover]')"), 'O ficheiro preventivo deve ser lido dentro do handler de clique, depois da selecção.');
assert.ok(js.includes('downloadArchiveCopy'), 'O arquivo deve continuar descarregável depois de recarregar a página.');
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
assert.ok(app.includes("id:'btn-backup',         label:'Fazer Backup ZIP'"), 'O botão principal deve identificar o backup ZIP.');
assert.ok(app.includes("zip.file('backup.json',payload)"), 'O backup local deve guardar os dados dentro de um ZIP.');
assert.ok(app.includes("format:'SGE_BACKUP_ZIP'"), 'O backup ZIP deve identificar o seu formato.');
assert.ok(app.includes("a.download = 'sge_backup'+suffix+'_'+new Date().toISOString().slice(0,10)+'.zip'"), 'O ficheiro exportado deve ter extensão ZIP.');
assert.ok(app.includes("if(!/\\.zip$/i.test(file.name||''))"), 'A restauração local deve aceitar apenas ficheiros ZIP.');
assert.ok(app.includes("if(sha256!==manifest.sha256)"), 'A restauração deve validar SHA-256 antes de importar dados.');
assert.ok(index.includes('Criar Backup ZIP') && index.includes('Importar Backup ZIP'), 'A interface deve apresentar exclusivamente operações ZIP.');
assert.ok(index.includes('accept=".zip,application/zip"'), 'O selector de ficheiros deve aceitar apenas ZIP.');
assert.ok(index.includes('js/sge-sync.js?v=notes-queue-cursor-20261222') && index.includes('js/mobile.js?v=20261222-partial-sync-notices'), 'As referências recentes dos módulos de sincronização e mobile devem ser preservadas.');
assert.ok(index.includes('js/app.js?v=backup-zip-only-20261222'), 'O módulo principal deve invalidar a cache após a alteração ZIP.');
assert.ok(index.includes('20261222-local-zip-0.7.1'), 'O módulo de ciclo anual deve invalidar a cache após a alteração ZIP local.');

console.log('PASS — arquivo ZIP integral local, paginação, SHA-256, restauro, bloqueios e auditoria.');
