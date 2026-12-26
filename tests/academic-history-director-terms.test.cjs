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
 assert.match(history,/director_name,attempt_number/);
 assert.match(history,/_historicoEnrollment:e/);
 assert.match(history,/function invalidateStudentHistoryCache\(\)/);
});

test('migração aditiva preenche a matrícula pelo resultado do encerramento sem apagar nomes existentes',()=>{
 assert.match(migration,/add column if not exists director_name text/i);
 assert.match(migration,/r\.result_data->>'director_name'/);
 assert.match(migration,/new\.source_record_key =/);
 assert.match(migration,/if v_director_name is not null then\s+new\.director_name := v_director_name;/);
 assert.match(migration,/before insert or update of source_record_key/i);
 assert.match(migration,/grant execute on function public\.set_academic_history_enrollment_director_name\(\) to authenticated/i);
});
