'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const lifecycle=read('js/academic-year-lifecycle.js');
const terms=read('js/termos-xlsm-engine.js');
const pauta=read('js/pauta-xlsm-engine.js');
const history=read('js/academic-history.js');
const app=read('js/app.js');
const auth=read('js/sge-auth.js');
const statistics=read('js/statistics-school-report.js');
const migration=read('supabase/migrations/20261226110000_academic_history_director_name.sql');
const backupClient=read('js/sge-backup-integral.js');
const backupFunction=read('supabase/functions/sge-backup-integral/index.ts');
const backupRestore=read('supabase/migrations/20261225120000_sge_integral_backup_restore.sql');
const annualSchema=read('supabase/migrations/20261214210000_academic_year_lifecycle_foundation.sql');

test('encerramento guarda apenas um Director de Turma exacto por classe e turma',()=>{
 assert.match(lifecycle,/function directorNameFor\(student\)/);
 assert.match(lifecycle,/if\(!classCode\.trim\(\)\|\|!groupName\.trim\(\)\)return null/);
 assert.match(lifecycle,/matches\.length!==1\)return null/);
 assert.match(lifecycle,/String\(matches\[0\]\?\.nome\?\?''\)\.trim\(\)\|\|null/);
 assert.match(lifecycle,/directors:Array\.isArray\(window\.S\?\.directores\)/);
 assert.match(lifecycle,/director_name:directorName\|\|null/);
 assert.match(lifecycle,/function invalidateAcademicHistoryCache\(\)/);
 assert.equal((lifecycle.match(/invalidateAcademicHistoryCache\(\);/g)||[]).length,2);
});

test('Termos históricos preferem o nome guardado e recorrem ao mapa da turma quando falta',()=>{
 assert.ok(terms.includes('const directorName=hist?(txt(a._historicoEnrollment?.director_name)||txt(director(cl,group).nome)):txt(director(cl,group).nome);'));
 assert.match(terms,/if\(directorName\)w\.set\(block\[7\]\+dr,directorName\)/);
});

test('Pauta Geral prefere o Director guardado na matrícula histórica e usa S.directores como fallback',()=>{
 assert.ok(pauta.includes("const directorName = String(historic._historicoEnrollment?.director_name || '').trim() || String(director?.nome || '').trim();"));
 assert.match(pauta,/if \(directorName\) put\(block\.directorCol \+ \(35 \+ offset\), directorName, 'text'\)/);
});

test('consultas e materialização mantêm o campo da matrícula histórica',()=>{
 assert.doesNotMatch(history,/foreign_language,director_name,attempt_number/);
 assert.match(history,/_historicoEnrollment:e/);
 assert.match(history,/function invalidateStudentHistoryCache\(\)/);
 assert.match(history,/getStudentHistory\(student\.id,\{force:true,fallbackToCache:true\}\)/);
 assert.doesNotMatch(history.slice(history.indexOf('async function getTermData'),history.indexOf('async function fetchHistoryRows')),/const refreshOnline|navigator\.onLine\s*!==\s*false/);
 assert.match(history,/normalizeTermClassCode\(student\.classe\)/);
 assert.match(history,/window\._sgeTeacherIsDirectorOfClass\(normalizeTermClassCode\(student\.classe\),student\.turma\)/);
 assert.match(history,/fallbackToCache=force&&/);
 assert.match(history,/if\(fallbackRecords\)return fallbackRecords/);
 assert.match(history,/if\(force&&fallbackToCache\)fallbackRecords=local\.records/);
});


test('a identidade operacional do professor é carregada do perfil Supabase e usada na autorização DT',()=>{
 assert.match(auth,/select\('id,full_name,email,role,status,disciplinas,permissions,avatar_url,avatar_emoji,created_at,teacher_id'\)/);
 assert.match(auth,/teacherId: data\.teacher_id \|\| data\.teacherId \|\| teacherExtra\.teacherId \|\| teacherExtra\.teacher_id \|\| null/);
 assert.match(auth,/teacher_id: data\.teacher_id \|\| data\.teacherId \|\| teacherExtra\.teacherId \|\| teacherExtra\.teacher_id \|\| null/);
 assert.match(app,/target\.teacherId,target\.teacher_id/);
});

test('filtros das seis abas DT são reconstruídos sem manter opções antigas e após sync do roster',()=>{
 const start=app.indexOf('function _sgeRefreshDirectorFilters(){');
 const end=app.indexOf('window._sgeRefreshDirectorFilters',start);
 assert.notEqual(start,-1);
 assert.notEqual(end,-1);
 const refresh=app.slice(start,end);
 assert.doesNotMatch(refresh,/if\s*\(!assignments\.length\)\s*return/);
 assert.match(refresh,/classSelect\.disabled=!availableClasses\.length/);
 assert.match(refresh,/turmaSelect\.disabled=!availableTurmas\.length/);
 for(const id of ['da-cls','bol-cls','ter-cls','cert-cls','pg-cls','est-cls'])assert.ok(refresh.includes("['"+id+"'"));
 const rosterStart=app.indexOf('function _sgeHandleLocalTeacherRosterChange');
 const rosterEnd=app.indexOf('function _carregarTab',rosterStart);
 assert.match(app.slice(rosterStart,rosterEnd),/_sgeRefreshDirectorFilters\(\)/);
});

test('Estatística filtra turmas DT pela atribuição e selecciona automaticamente a primeira opção válida',()=>{
 const start=statistics.indexOf('async function ensureFilterOptions(){');
 const end=statistics.indexOf('async function computeSelected',start);
 assert.notEqual(start,-1);
 assert.notEqual(end,-1);
 const filters=statistics.slice(start,end);
 assert.match(filters,/const scopedRoster=isTeacher\?\(rosterCache\|\|\[\]\)\.filter\(a=>teacherOwns\(a\.classe,a\.turma\)\)/);
 assert.match(filters,/classFilter\.value=isTeacher&&classes\.length\?classes\[0\]:''/);
 assert.match(filters,/turmaFilter\.value=isTeacher&&turmas\.length\?turmas\[0\]:''/);
 const init=statistics.slice(statistics.indexOf('function init(){'));
 assert.doesNotMatch(init,/rosterCache\|\|\[\]\)\.filter\(a=>String\(a\.classe\|\|''\)\.trim\(\)===code\)/);
});

test('consulta histórica obtém o Director a partir do resultado do encerramento',()=>{
 assert.match(migration,/create or replace function public\.get_student_academic_history\(p_current_student_id text\)/i);
 assert.match(migration,/create or replace function private\.academic_history_director_name\(p_source_record_key text\)/i);
 assert.match(migration,/security definer/i);
 assert.match(migration,/private\.can_manage_academic_history\(\)/);
 assert.match(migration,/alter function private\.academic_history_director_name\(text\) owner to postgres/i);
 assert.match(migration,/grant execute on function private\.academic_history_director_name\(text\) to authenticated/i);
 assert.match(migration,/security invoker/i);
 assert.match(migration,/private\.can_manage_academic_history\(\)/);
 assert.match(migration,/to_jsonb\(e\) \|\| jsonb_build_object\(/);
 assert.match(migration,/'director_name'/);
 assert.match(migration,/r\.result_data->>'director_name'/);
 assert.match(migration,/p_source_record_key =/);
 assert.match(migration,/'academic-year-closure:'/);
});

test('correcção mantém compatibilidade com restauros integrais antigos',()=>{
 assert.doesNotMatch(migration,/alter table public\.academic_history_enrollments/i);
 assert.doesNotMatch(migration,/create trigger/i);
 assert.doesNotMatch(migration,/drop trigger/i);
 assert.doesNotMatch(history,/foreign_language,director_name,attempt_number/);
});

test('o ZIP integral exporta e restaura a fotografia anual que contém o Director',()=>{
 assert.match(annualSchema,/result_data jsonb/i);
 assert.match(backupClient,/\['academic_year_results',\['id'\]\]/);
 assert.match(backupFunction,/\["academic_year_results",\["id"\]\]/);
 assert.match(backupFunction,/admin\.from\(table\)\.select\("\*"/);
 assert.match(backupRestore,/'academic_year_results'/);
});
