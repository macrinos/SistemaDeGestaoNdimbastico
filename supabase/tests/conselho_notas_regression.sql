-- Testes de regressão do Conselho de Notas.
-- Executar num ambiente Supabase com pelo menos um administrador activo.
-- Todo o cenário decorre numa única transacção e termina em ROLLBACK:
-- não deixa alunos, notas, votos, actas ou decisões de teste na base de dados.

begin;

select set_config(
  'request.jwt.claims',
  json_build_object(
    'sub', (
      select id::text
      from public.profiles
      where role = 'admin' and status = 'active'
      order by created_at
      limit 1
    ),
    'role', 'authenticated'
  )::text,
  true
);

set local role authenticated;

do $cn$
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'É necessário um administrador activo para executar estes testes.';
  end if;
end;
$cn$;

-- 1) Aprovação normal: só a disciplina votada passa a 10.
insert into public.alunos(id, data) values
('TEST_CN_OK_2098', jsonb_build_object(
  'id','TEST_CN_OK_2098','nome','TESTE CN OK',
  'anoLectivo','2098/2099','classe','8','turma','Y'
)),
('TEST_CN_OTHER_2098', jsonb_build_object(
  'id','TEST_CN_OTHER_2098','nome','TESTE CN OUTRO',
  'anoLectivo','2098/2099','classe','8','turma','Y'
));

insert into public.notas(id, data) values
('TEST_CN_OK_2098__Matemática__2098_2099', jsonb_build_object(
  'id','TEST_CN_OK_2098__Matemática__2098_2099',
  'alunoId','TEST_CN_OK_2098','disciplina','Matemática',
  'anoLectivo','2098/2099','mt1',5,'mt2',6,'mt3',7
)),
('TEST_CN_OK_2098__Língua Portuguesa__2098_2099', jsonb_build_object(
  'id','TEST_CN_OK_2098__Língua Portuguesa__2098_2099',
  'alunoId','TEST_CN_OK_2098','disciplina','Língua Portuguesa',
  'anoLectivo','2098/2099','mt1',12,'mt2',13,'mt3',14
)),
('TEST_CN_OTHER_2098__Matemática__2098_2099', jsonb_build_object(
  'id','TEST_CN_OTHER_2098__Matemática__2098_2099',
  'alunoId','TEST_CN_OTHER_2098','disciplina','Matemática',
  'anoLectivo','2098/2099','mt1',5,'mt2',6,'mt3',7
));

select public.sge_conselho_guardar_voto(
  '2098/2099','8','Y','TEST_CN_OK_2098',
  jsonb_build_object(
    'nome','TESTE CN OK',
    'discsVotadas',jsonb_build_array('Matemática'),
    'pontosVotados',jsonb_build_object('Matemática',4),
    'naoVotadas','[]'::jsonb,
    'situacao','Apto/a',
    'notasNeg',jsonb_build_object('Matemática',6)
  )
);

do $cn$
declare v_votos jsonb;
begin
  select data->'votos' into v_votos from public.cfg
   where id='__cn_votos_2098/2099_8_Y';
  perform public.sge_conselho_concluir(
    '2098/2099','8','Y','ACTA DE TESTE — NÃO UTILIZAR',v_votos
  );
end;
$cn$;

do $cn$
declare
  v_original numeric;
  v_oficial numeric;
  v_nota jsonb;
  v_qtd integer;
  v_acta jsonb;
  v_decisoes jsonb;
begin
  select nota_original, nota_oficial
    into v_original, v_oficial
    from private.conselho_decisoes
   where ano='2098/2099'
     and aluno_id='TEST_CN_OK_2098'
     and disciplina='Matemática';

  if v_original <> 6 or v_oficial <> 10 then
    raise exception 'Aprovação incorrecta: original %, oficial %.', v_original, v_oficial;
  end if;

  select data into v_nota
    from public.notas
   where id='TEST_CN_OK_2098__Matemática__2098_2099';

  if (v_nota->>'mt1')::numeric <> 5
     or (v_nota->>'mt2')::numeric <> 6
     or (v_nota->>'mt3')::numeric <> 7 then
    raise exception 'As notas originais do professor foram alteradas.';
  end if;

  select count(*) into v_qtd
    from private.conselho_decisoes
   where ano='2098/2099';

  if v_qtd <> 1 then
    raise exception 'A decisão afectou outro aluno ou outra disciplina: % decisões.', v_qtd;
  end if;

  v_decisoes := public.sge_conselho_decisoes_ano('2098/2099');
  if jsonb_array_length(v_decisoes) <> 1
     or not (v_decisoes @> jsonb_build_array(jsonb_build_object(
       'alunoId','TEST_CN_OK_2098',
       'disciplina','Matemática',
       'notaOficial',10
     ))) then
    raise exception 'A consulta de decisões devolveu resultados fora do âmbito: %.', v_decisoes;
  end if;

  select data into v_acta
    from public.cfg
   where id='__acta_acta_2098/2099_8_Y';

  if v_acta->>'status' <> 'concluido' then
    raise exception 'A acta não foi concluída na mesma transacção.';
  end if;

  -- Repetir a conclusão não pode duplicar decisões.
  perform public.sge_conselho_concluir(
    '2098/2099','8','Y','ACTA DE TESTE — NÃO UTILIZAR',
    (select data->'votos' from public.cfg where id='__cn_votos_2098/2099_8_Y')
  );

  select count(*) into v_qtd
    from private.conselho_decisoes
   where ano='2098/2099';

  if v_qtd <> 1 then
    raise exception 'A conclusão repetida duplicou decisões.';
  end if;
end;
$cn$;

-- 2) 9.ª/EJA2: a nota original auditada tem de respeitar a fórmula MFED.
-- MFD=6, NE=12 => round(6*0.6 + 12*0.4) = 8; nota oficial após Conselho = 10.
insert into public.alunos(id, data) values (
  'TEST_CN_EJA2_2098', jsonb_build_object(
    'id','TEST_CN_EJA2_2098','nome','TESTE CN EJA2',
    'anoLectivo','2098/2099','classe','EJA2','turma','E'
  )
);

insert into public.notas(id, data) values (
  'TEST_CN_EJA2_2098__Matemática__2098_2099', jsonb_build_object(
    'id','TEST_CN_EJA2_2098__Matemática__2098_2099',
    'alunoId','TEST_CN_EJA2_2098','disciplina','Matemática',
    'anoLectivo','2098/2099','mt1',5,'mt2',6,'mt3',7,'ne',12
  )
);

select public.sge_conselho_guardar_voto(
  '2098/2099','EJA2','E','TEST_CN_EJA2_2098',
  jsonb_build_object(
    'nome','TESTE CN EJA2',
    'discsVotadas',jsonb_build_array('Matemática'),
    'pontosVotados',jsonb_build_object('Matemática',2),
    'naoVotadas','[]'::jsonb,
    'situacao','Apto/a',
    'notasNeg',jsonb_build_object('Matemática',8)
  )
);

do $cn$
declare v_votos jsonb;
begin
  select data->'votos' into v_votos from public.cfg
   where id='__cn_votos_2098/2099_EJA2_E';
  perform public.sge_conselho_concluir(
    '2098/2099','EJA2','E','ACTA DE TESTE — NÃO UTILIZAR',v_votos
  );
end;
$cn$;

do $cn$
declare
  v_original numeric;
  v_oficial numeric;
  v_nota jsonb;
begin
  select nota_original, nota_oficial
    into v_original, v_oficial
    from private.conselho_decisoes
   where ano='2098/2099'
     and aluno_id='TEST_CN_EJA2_2098'
     and disciplina='Matemática';

  if v_original <> 8 or v_oficial <> 10 then
    raise exception 'Fórmula EJA2 incorrecta: original %, oficial %.', v_original, v_oficial;
  end if;

  select data into v_nota
    from public.notas
   where id='TEST_CN_EJA2_2098__Matemática__2098_2099';

  if (v_nota->>'mt1')::numeric <> 5 or (v_nota->>'ne')::numeric <> 12 then
    raise exception 'As notas originais do exame foram alteradas.';
  end if;
end;
$cn$;

-- 3) Professor membro do júri sem atribuição lectiva na turma:
-- consegue consultar alunos/notas e votar, mas não consegue editar classificações.
do $cn$
declare
  v_teacher uuid;
  v_admin uuid;
  v_alunos integer;
  v_notas integer;
  v_alteradas integer;
  v_conclusao_bloqueada boolean := false;
  v_original numeric;
  v_oficial numeric;
  v_decisoes jsonb;
begin
  select p.id into v_teacher
    from public.profiles p
    join public.users u on u.id=p.id::text
   where p.role='teacher' and p.status='active'
   order by p.created_at
   limit 1;

  select p.id into v_admin
    from public.profiles p
   where p.role='admin' and p.status='active'
   order by p.created_at
   limit 1;

  if v_teacher is null or v_admin is null then
    raise exception 'O teste de júri requer um professor e um administrador activos.';
  end if;

  update public.users
     set data=data||jsonb_build_object(
       'role','teacher','conselhoClasse','8','conselhoTurmas',jsonb_build_array('J')
     )
   where id=v_teacher::text;

  update public.teacher_permissions
     set data=data||jsonb_build_object('assignments','[]'::jsonb)
   where user_id=v_teacher;

  insert into public.alunos(id,data) values (
    'TEST_CN_JURY_2098',jsonb_build_object(
      'id','TEST_CN_JURY_2098','nome','TESTE JÚRI',
      'anoLectivo','2098/2099','classe','8','turma','J'
    )
  );

  insert into public.notas(id,data) values (
    'TEST_CN_JURY_2098__Matemática__2098_2099',jsonb_build_object(
      'id','TEST_CN_JURY_2098__Matemática__2098_2099',
      'alunoId','TEST_CN_JURY_2098','disciplina','Matemática',
      'anoLectivo','2098/2099','mt1',5,'mt2',6,'mt3',7
    )
  );

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub',v_teacher::text,'role','authenticated')::text,
    true
  );

  if private.teacher_has_assignment('8','J','Matemática') then
    raise exception 'O cenário de teste não isolou o professor das atribuições lectivas.';
  end if;

  select count(*) into v_alunos
    from public.alunos where id='TEST_CN_JURY_2098';
  select count(*) into v_notas
    from public.notas where id='TEST_CN_JURY_2098__Matemática__2098_2099';

  if v_alunos<>1 or v_notas<>1 then
    raise exception 'O júri não consegue consultar a turma: alunos %, notas %.',v_alunos,v_notas;
  end if;

  update public.notas
     set data=data||jsonb_build_object('mt1',19)
   where id='TEST_CN_JURY_2098__Matemática__2098_2099';
  get diagnostics v_alteradas = row_count;

  if v_alteradas<>0 then
    raise exception 'O membro do júri recebeu permissão indevida para alterar classificações.';
  end if;

  perform public.sge_conselho_guardar_voto(
    '2098/2099','8','J','TEST_CN_JURY_2098',
    jsonb_build_object(
      'nome','TESTE JÚRI',
      'discsVotadas',jsonb_build_array('Matemática'),
      'pontosVotados',jsonb_build_object('Matemática',4),
      'naoVotadas','[]'::jsonb,
      'situacao','Apto/a',
      'notasNeg',jsonb_build_object('Matemática',6)
    )
  );

  begin
    perform public.sge_conselho_concluir(
      '2098/2099','8','J','ACTA DE TESTE — NÃO UTILIZAR',
      (select data->'votos' from public.cfg where id='__cn_votos_2098/2099_8_J')
    );
  exception when insufficient_privilege then
    v_conclusao_bloqueada := true;
  end;
  if not v_conclusao_bloqueada then
    raise exception 'Um professor membro do júri conseguiu concluir a acta sem ser administrador.';
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub',v_admin::text,'role','authenticated')::text,
    true
  );

  perform public.sge_conselho_concluir(
    '2098/2099','8','J','ACTA DE TESTE — NÃO UTILIZAR',
    (select data->'votos' from public.cfg where id='__cn_votos_2098/2099_8_J')
  );

  select nota_original,nota_oficial into v_original,v_oficial
    from private.conselho_decisoes
   where ano='2098/2099' and aluno_id='TEST_CN_JURY_2098'
     and disciplina='Matemática';

  if v_original<>6 or v_oficial<>10 then
    raise exception 'O voto do júri não foi concluído correctamente: original %, oficial %.',
      v_original,v_oficial;
  end if;

  -- O mesmo professor deve conseguir consultar a decisão oficial da turma do júri.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub',v_teacher::text,'role','authenticated')::text,
    true
  );
  select public.sge_conselho_decisoes_ano('2098/2099') into v_decisoes;
  if jsonb_array_length(v_decisoes)<>1
     or not (v_decisoes @> jsonb_build_array(jsonb_build_object(
       'alunoId','TEST_CN_JURY_2098','disciplina','Matemática','notaOficial',10
     ))) then
    raise exception 'O júri não conseguiu consultar a decisão oficial da sua turma: %.',v_decisoes;
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub',v_admin::text,'role','authenticated')::text,
    true
  );
end;
$cn$;

-- 4) Validação preventiva: não permitir votos para alunos inexistentes/noutra turma
-- nem objectos sem disciplinas votadas.
do $cn$
declare
  v_aluno_rejeitado boolean := false;
  v_voto_rejeitado boolean := false;
begin
  begin
    perform public.sge_conselho_guardar_voto(
      '2098/2099','8','Y','TEST_CN_ALUNO_INEXISTENTE',
      jsonb_build_object('nome','INVÁLIDO','discsVotadas',jsonb_build_array('Matemática'))
    );
  exception when foreign_key_violation then
    v_aluno_rejeitado := true;
  end;

  begin
    perform public.sge_conselho_guardar_voto(
      '2098/2099','8','Y','TEST_CN_OK_2098',
      jsonb_build_object('nome','INVÁLIDO','discsVotadas','[]'::jsonb)
    );
  exception when invalid_parameter_value then
    v_voto_rejeitado := true;
  end;

  if not v_aluno_rejeitado or not v_voto_rejeitado then
    raise exception 'A validação preventiva de aluno/voto não bloqueou dados inválidos.';
  end if;
end;
$cn$;

-- 5) Atomicidade: se uma nota muda depois do voto, nenhuma parte da acta
-- pode ser gravada, nem mesmo uma decisão anterior ao aluno inválido.
insert into public.alunos(id, data) values
('TEST_CN_ROLLBACK_A', jsonb_build_object(
  'id','TEST_CN_ROLLBACK_A','nome','TESTE ROLLBACK A',
  'anoLectivo','2098/2099','classe','8','turma','X'
)),
('TEST_CN_ROLLBACK_B', jsonb_build_object(
  'id','TEST_CN_ROLLBACK_B','nome','TESTE ROLLBACK B',
  'anoLectivo','2098/2099','classe','8','turma','X'
));

insert into public.notas(id, data) values
('TEST_CN_ROLLBACK_A__Matemática__2098_2099', jsonb_build_object(
  'id','TEST_CN_ROLLBACK_A__Matemática__2098_2099',
  'alunoId','TEST_CN_ROLLBACK_A','disciplina','Matemática',
  'anoLectivo','2098/2099','mt1',4,'mt2',5,'mt3',6
)),
('TEST_CN_ROLLBACK_B__Matemática__2098_2099', jsonb_build_object(
  'id','TEST_CN_ROLLBACK_B__Matemática__2098_2099',
  'alunoId','TEST_CN_ROLLBACK_B','disciplina','Matemática',
  'anoLectivo','2098/2099','mt1',4,'mt2',5,'mt3',6
));

select public.sge_conselho_guardar_voto(
  '2098/2099','8','X','TEST_CN_ROLLBACK_A',
  jsonb_build_object('nome','A','discsVotadas',jsonb_build_array('Matemática'),
    'pontosVotados',jsonb_build_object('Matemática',5),'naoVotadas','[]'::jsonb,
    'situacao','Apto/a','notasNeg',jsonb_build_object('Matemática',5))
);
select public.sge_conselho_guardar_voto(
  '2098/2099','8','X','TEST_CN_ROLLBACK_B',
  jsonb_build_object('nome','B','discsVotadas',jsonb_build_array('Matemática'),
    'pontosVotados',jsonb_build_object('Matemática',5),'naoVotadas','[]'::jsonb,
    'situacao','Apto/a','notasNeg',jsonb_build_object('Matemática',5))
);

-- Guardar um snapshot e simular uma segunda gravação concorrente.
do $cn$
declare
  v_snapshot_antigo jsonb;
  v_rejeitada boolean := false;
  v_decisoes integer;
  v_actas integer;
begin
  select data->'votos' into v_snapshot_antigo
    from public.cfg where id='__cn_votos_2098/2099_8_X';

  perform public.sge_conselho_guardar_voto(
    '2098/2099','8','X','TEST_CN_ROLLBACK_B',
    jsonb_build_object('nome','B','discsVotadas',jsonb_build_array('Matemática'),
      'pontosVotados',jsonb_build_object('Matemática',4),'naoVotadas','[]'::jsonb,
      'situacao','Apto/a','notasNeg',jsonb_build_object('Matemática',5))
  );

  begin
    perform public.sge_conselho_concluir(
      '2098/2099','8','X','ACTA DE TESTE — NÃO UTILIZAR',v_snapshot_antigo
    );
  exception when serialization_failure then
    v_rejeitada := true;
  end;

  if not v_rejeitada then
    raise exception 'A conclusão devia rejeitar um snapshot de votos desactualizado.';
  end if;

  select count(*) into v_decisoes
    from private.conselho_decisoes
   where ano='2098/2099'
     and aluno_id in ('TEST_CN_ROLLBACK_A','TEST_CN_ROLLBACK_B');
  select count(*) into v_actas
    from public.cfg where id='__acta_acta_2098/2099_8_X';

  if v_decisoes <> 0 or v_actas <> 0 then
    raise exception 'O snapshot desactualizado deixou decisões ou acta gravadas.';
  end if;
end;
$cn$;

-- Mesmo com o snapshot actualizado, uma nota positiva entretanto alterada
-- invalida a conclusão completa e não deixa decisões parciais.
update public.notas
   set data = data || jsonb_build_object('mt1',12,'mt2',12,'mt3',12)
 where id='TEST_CN_ROLLBACK_B__Matemática__2098_2099';

do $cn$
declare
  v_rejeitada boolean := false;
  v_decisoes integer;
  v_actas integer;
  v_snapshot jsonb;
begin
  select data->'votos' into v_snapshot
    from public.cfg where id='__cn_votos_2098/2099_8_X';

  begin
    perform public.sge_conselho_concluir(
      '2098/2099','8','X','ACTA DE TESTE — NÃO UTILIZAR',v_snapshot
    );
  exception when check_violation then
    v_rejeitada := true;
  end;

  if not v_rejeitada then
    raise exception 'A conclusão devia ser rejeitada após a alteração da nota.';
  end if;

  select count(*) into v_decisoes
    from private.conselho_decisoes
   where ano='2098/2099'
     and aluno_id in ('TEST_CN_ROLLBACK_A','TEST_CN_ROLLBACK_B');

  select count(*) into v_actas
    from public.cfg
   where id='__acta_acta_2098/2099_8_X';

  if v_decisoes <> 0 or v_actas <> 0 then
    raise exception 'Falha de atomicidade: % decisões e % actas ficaram gravadas.',
      v_decisoes, v_actas;
  end if;
end;
$cn$;

rollback;
