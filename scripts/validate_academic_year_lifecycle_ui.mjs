import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../js/academic-year-lifecycle.js', import.meta.url), 'utf8');
assert.match(js, /client\.rpc\('begin_academic_year_closure'/, 'A UI deve iniciar/recuperar o processo anual no Supabase.');
assert.match(js, /client\.rpc\('consolidate_academic_year_results'/, 'A UI deve chamar a consolidação transaccional.');
assert.match(js, /status==='Recurso'\?'recurso'/, 'Recurso não pode ser classificado como aprovado.');
assert.match(js, /status==='Desistido\/a'\?'desistente'/, 'Desistências devem manter situação própria.');
assert.match(js, /result\.key==='finalist'/, 'Finalistas devem ser explicitamente identificados.');
assert.match(js, /academic_student_id:null[\s\S]*identity_status:'pending'/, 'A identidade histórica não pode ser presumida nem confundida com masterId.');
assert.match(js, /Nenhuma matrícula foi criada/, 'A consolidação não pode criar matrículas.');
console.log('PASS — integração da interface com as RPCs e preservação das regras de transição.');
