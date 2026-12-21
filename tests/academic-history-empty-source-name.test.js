const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname,'../js/academic-history.js'),'utf8');
const reportMigration = fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261215180000_academic_history_archive_report_transition_statuses.sql'),'utf8');

test('nome de origem vazio é rejeitado automaticamente sem ficar pendente',()=>{
  const start = source.indexOf('async function autoReviewImport(');
  const end = source.indexOf('\nfunction rowStatusLabel(',start);
  assert.ok(start>=0 && end>start,'autoReviewImport deve existir');
  const body = source.slice(start,end);
  const missingName = body.indexOf('if(!name){');
  const laterReturn = body.indexOf('if(row.parser_duplicate||nameCounts.get(name)>1)return;');
  assert.ok(missingName>=0 && laterReturn>missingName,'a rejeição de nome vazio deve ocorrer antes dos filtros que deixam linhas pendentes');
  const rejection = body.slice(missingName,laterReturn);
  assert.match(rejection,/action:'rejected'/);
  assert.match(rejection,/Nome do aluno ausente no ficheiro de origem/);
  assert.match(rejection,/Ignorado automaticamente: aluno não encontrado na lista actual do sistema/);
});

test('nome ausente mantém-se no relatório de alunos não encontrados e nas excepções',()=>{
  assert.match(reportMigration,/r\.match_status='rejected'[\s\S]*?r\.review_note ilike '%Ignorado automaticamente: aluno não encontrado na lista actual do sistema%'/);
  assert.match(reportMigration,/coalesce\(nullif\(btrim\(r\.source_full_name\),''\),'Nome não registado'\)/);
  assert.match(reportMigration,/where r\.match_status is distinct from 'committed'/);
});

test('a correcção não introduz criação nem associação manual para nomes vazios',()=>{
  const start = source.indexOf('async function autoReviewImport(');
  const end = source.indexOf('\nfunction rowStatusLabel(',start);
  const body = source.slice(start,end);
  const missingName = body.indexOf('if(!name){');
  const rejectionEnd = body.indexOf('\n  }',missingName);
  assert.ok(missingName>=0 && rejectionEnd>missingName);
  assert.doesNotMatch(body.slice(missingName,rejectionEnd),/create_new|confirmed_existing|student_id/);
});
