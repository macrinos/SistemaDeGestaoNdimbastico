import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261214210000_academic_year_lifecycle_foundation.sql', import.meta.url), 'utf8');
assert.match(sql, /council_decisions_snapshot jsonb not null default '\[\]'::jsonb/i, 'A fotografia das decisões oficiais do Conselho deve ficar persistida no processo anual.');

assert.match(sql, /unique \(school_year, closure_version\)/i,
  'Cada versão do encerramento deve ser única por ano.');
assert.match(sql, /where status in \('draft','validating','blocked','results_consolidated','reviewing','transition_ready','reopened'\)/i,
  'Apenas um processo activo pode existir por ano.');
assert.doesNotMatch(sql, /where status\s*<>\s*'superseded'/i,
  'Versões arquivadas anteriores não podem ser bloqueadas pela unicidade do processo activo.');
assert.match(sql, /previous_version_id uuid references public\.academic_year_closures\(id\) on delete restrict/i,
  'A versão anterior deve permanecer referenciada e protegida contra eliminação.');
assert.match(sql, /alter table public\.academic_year_audit_log enable row level security/i,
  'A auditoria deve manter RLS.');
assert.match(sql, /create policy academic_year_audit_admin_read[\s\S]*for select to authenticated using \(private\.is_admin\(\)\)/i,
  'A leitura da auditoria deve ser exclusiva do administrador.');
assert.match(sql, /create policy academic_year_archive_objects_admin_select[\s\S]*bucket_id='academic-year-archives' and private\.is_admin\(\)/i,
  'Os arquivos no Storage devem ser privados e apenas legíveis pelo administrador.');

console.log('PASS — versões de encerramento, RLS, auditoria e arquivo privado.');
