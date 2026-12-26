'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const lifecycle=read('js/academic-year-lifecycle.js');
const terms=read('js/termos-xlsm-engine.js');
const history=read('js/academic-history.js');
const migration=read('supabase/migrations/20261226110000_academic_history_director_name.sql');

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

test('Termos históricos usam o nome guardado e não recorrem à lista actual como fallback',()=>{
 assert.match(terms,/const directorName=hist\?txt\(a\._historicoEnrollment\?\.director_name\):txt\(director\(cl,group\)\.nome\)/);
 assert.match(terms,/if\(directorName\)w\.set\(block\[7\]\+dr,directorName\)/);
});

test('consultas e materialização mantêm o campo da matrícula histórica',()=>{
 assert.doesNotMatch(history,/foreign_language,director_name,attempt_number/);
 assert.match(history,/_historicoEnrollment:e/);
 assert.match(history,/function invalidateStudentHistoryCache\(\)/);
 assert.match(history,/refreshOnline\?\{force:true,fallbackToCache:true\}:undefined/);
 assert.match(history,/fallbackToCache=force&&/);
 assert.match(history,/if\(fallbackRecords\)return fallbackRecords/);
 assert.match(history,/if\(force&&fallbackToCache\)fallbackRecords=local\.records/);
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
