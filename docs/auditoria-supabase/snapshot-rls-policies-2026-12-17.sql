-- SNAPSHOT RLS — SGE Ndimbástico
-- Origem: catálogo Supabase produção, 17/12/2026.
-- Snapshot documental; NÃO aplicar directamente sem rever grants, owners,
-- funções referenciadas, dependências e compatibilidade com o esquema alvo.
-- Não contém dados operacionais.

-- RLS activo nas tabelas próprias (36; a tabela de backup privada mantém RLS desligado).
ALTER TABLE private.conselho_decisoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_curricula ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_curriculum_disciplines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_import_row_archive ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_student_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_history_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_archives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_identity_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_test_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_year_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alunos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificado_medias_ciclo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cfg ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_comunicados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comunicados_store ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversas_privadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estatisticas_escolares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historico ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.msgs_conversas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sge_system_reset_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.typing_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- Políticas existentes (86)
CREATE POLICY conselho_decisoes_delete_admin ON private.conselho_decisoes AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY conselho_decisoes_insert_admin ON private.conselho_decisoes AS permissive FOR INSERT TO authenticated WITH CHECK ((private.is_admin() AND (aprovado_por = ( SELECT auth.uid() AS uid))));
CREATE POLICY conselho_decisoes_read_staff ON private.conselho_decisoes AS permissive FOR SELECT TO authenticated USING ((private.is_active_staff() AND (private.is_admin() OR (COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text) OR private.teacher_has_assignment(classe, turma, disciplina) OR private.teacher_has_council(classe, turma))));
CREATE POLICY conselho_decisoes_update_admin ON private.conselho_decisoes AS permissive FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK ((private.is_admin() AND (aprovado_por = ( SELECT auth.uid() AS uid))));
CREATE POLICY academic_history_audit_log_admin_all ON public.academic_history_audit_log AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_curricula_admin_all ON public.academic_history_curricula AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_curriculum_disciplines_admin_all ON public.academic_history_curriculum_disciplines AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_enrollments_admin_all ON public.academic_history_enrollments AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_grades_admin_all ON public.academic_history_grades AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_import_row_archive_admin_select ON public.academic_history_import_row_archive AS permissive FOR SELECT TO authenticated USING (private.can_manage_academic_history());
CREATE POLICY academic_history_import_rows_admin_all ON public.academic_history_import_rows AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_imports_admin_all ON public.academic_history_imports AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_student_links_admin_all ON public.academic_history_student_links AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_history_students_admin_all ON public.academic_history_students AS permissive FOR ALL TO authenticated USING (private.can_manage_academic_history()) WITH CHECK (private.can_manage_academic_history());
CREATE POLICY academic_year_archives_admin_all ON public.academic_year_archives AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY academic_year_audit_admin_insert ON public.academic_year_audit_log AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_admin());
CREATE POLICY academic_year_audit_admin_read ON public.academic_year_audit_log AS permissive FOR SELECT TO authenticated USING (private.is_admin());
CREATE POLICY academic_year_closures_admin_all ON public.academic_year_closures AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY academic_year_identity_reviews_admin_all ON public.academic_year_identity_reviews AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY academic_year_results_admin_all ON public.academic_year_results AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY academic_year_test_snapshots_admin_all ON public.academic_year_test_snapshots AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY academic_year_transitions_admin_all ON public.academic_year_transitions AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY active_staff_insert ON public.alunos AS permissive FOR INSERT TO authenticated WITH CHECK ((private.is_active_staff() AND (COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text)));
CREATE POLICY active_staff_read ON public.alunos AS permissive FOR SELECT TO authenticated USING ((private.is_active_staff() AND ((COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text) OR private.teacher_has_assignment((data ->> 'classe'::text), (data ->> 'turma'::text), NULL::text) OR private.teacher_has_council((data ->> 'classe'::text), (data ->> 'turma'::text)))));
CREATE POLICY active_staff_update ON public.alunos AS permissive FOR UPDATE TO authenticated USING ((private.is_active_staff() AND (COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text))) WITH CHECK ((private.is_active_staff() AND (COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text)));
CREATE POLICY admin_delete ON public.alunos AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY certificado_medias_insert_admin ON public.certificado_medias_ciclo AS permissive FOR INSERT TO authenticated WITH CHECK ((private.is_admin() AND (salvo_por = auth.uid())));
CREATE POLICY certificado_medias_read_admin ON public.certificado_medias_ciclo AS permissive FOR SELECT TO authenticated USING (private.is_admin());
CREATE POLICY certificado_medias_update_admin ON public.certificado_medias_ciclo AS permissive FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY active_staff_insert ON public.cfg AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.cfg AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.cfg AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.cfg AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY active_staff_insert ON public.chat_comunicados AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.chat_comunicados AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.chat_comunicados AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.chat_comunicados AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY active_staff_insert ON public.comunicados_store AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.comunicados_store AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.comunicados_store AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.comunicados_store AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY active_staff_insert ON public.config AS permissive FOR INSERT TO authenticated WITH CHECK (((private.is_active_staff() AND (id <> 'permissoes_professores'::text)) OR private.is_admin()));
CREATE POLICY active_staff_read ON public.config AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.config AS permissive FOR UPDATE TO authenticated USING (((private.is_active_staff() AND (id <> 'permissoes_professores'::text)) OR private.is_admin())) WITH CHECK (((private.is_active_staff() AND (id <> 'permissoes_professores'::text)) OR private.is_admin()));
CREATE POLICY admin_delete ON public.config AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY active_staff_insert ON public.conversas_privadas AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.conversas_privadas AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.conversas_privadas AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.conversas_privadas AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY "Admin pode eliminar estatísticas escolares" ON public.estatisticas_escolares AS permissive FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.status = 'active'::text) AND (p.role = 'admin'::text)))));
CREATE POLICY "Administração pode actualizar estatísticas escolares" ON public.estatisticas_escolares AS permissive FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.status = 'active'::text) AND (p.role = ANY (ARRAY['admin'::text, 'director'::text, 'subdirector_pedagogico'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.status = 'active'::text) AND (p.role = ANY (ARRAY['admin'::text, 'director'::text, 'subdirector_pedagogico'::text]))))));
CREATE POLICY "Administração pode inserir estatísticas escolares" ON public.estatisticas_escolares AS permissive FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.status = 'active'::text) AND (p.role = ANY (ARRAY['admin'::text, 'director'::text, 'subdirector_pedagogico'::text]))))));
CREATE POLICY "Direcção pode consultar estatísticas escolares" ON public.estatisticas_escolares AS permissive FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.status = 'active'::text) AND (p.role = ANY (ARRAY['admin'::text, 'director'::text, 'subdirector_pedagogico'::text, 'subdirector_administrativo'::text, 'chefe_secretaria'::text, 'secretario_administrativo'::text, 'secretario_pedagogico'::text]))))));
CREATE POLICY active_staff_insert ON public.historico AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.historico AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.historico AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.historico AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY active_staff_insert ON public.msgs_conversas AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.msgs_conversas AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.msgs_conversas AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.msgs_conversas AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY active_staff_insert ON public.notas AS permissive FOR INSERT TO authenticated WITH CHECK ((private.is_active_staff() AND ((COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text) OR (EXISTS ( SELECT 1
   FROM alunos a
  WHERE ((a.id = (notas.data ->> 'alunoId'::text)) AND private.teacher_has_assignment((a.data ->> 'classe'::text), (a.data ->> 'turma'::text), (notas.data ->> 'disciplina'::text))))))));
CREATE POLICY active_staff_read ON public.notas AS permissive FOR SELECT TO authenticated USING ((private.is_active_staff() AND ((COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text) OR (EXISTS ( SELECT 1
   FROM alunos a
  WHERE ((a.id = (notas.data ->> 'alunoId'::text)) AND (private.teacher_has_assignment((a.data ->> 'classe'::text), (a.data ->> 'turma'::text), (notas.data ->> 'disciplina'::text)) OR private.teacher_has_council((a.data ->> 'classe'::text), (a.data ->> 'turma'::text)))))))));
CREATE POLICY active_staff_update ON public.notas AS permissive FOR UPDATE TO authenticated USING ((private.is_active_staff() AND ((COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text) OR (EXISTS ( SELECT 1
   FROM alunos a
  WHERE ((a.id = (notas.data ->> 'alunoId'::text)) AND private.teacher_has_assignment((a.data ->> 'classe'::text), (a.data ->> 'turma'::text), (notas.data ->> 'disciplina'::text)))))))) WITH CHECK ((private.is_active_staff() AND ((COALESCE(( SELECT p.role
   FROM profiles p
  WHERE (p.id = ( SELECT auth.uid() AS uid))), ''::text) <> 'teacher'::text) OR (EXISTS ( SELECT 1
   FROM alunos a
  WHERE ((a.id = (notas.data ->> 'alunoId'::text)) AND private.teacher_has_assignment((a.data ->> 'classe'::text), (a.data ->> 'turma'::text), (notas.data ->> 'disciplina'::text))))))));
CREATE POLICY admin_delete ON public.notas AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY profiles_admin_insert ON public.profiles AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_admin());
CREATE POLICY profiles_read_self_or_admin ON public.profiles AS permissive FOR SELECT TO authenticated USING (((id = ( SELECT auth.uid() AS uid)) OR private.is_admin()));
CREATE POLICY profiles_update_self_limited ON public.profiles AS permissive FOR UPDATE TO authenticated USING (((id = ( SELECT auth.uid() AS uid)) OR private.is_admin())) WITH CHECK (((id = ( SELECT auth.uid() AS uid)) OR private.is_admin()));
CREATE POLICY active_staff_insert ON public.school_settings AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.school_settings AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.school_settings AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.school_settings AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY sge_system_reset_state_read_authenticated ON public.sge_system_reset_state AS permissive FOR SELECT TO authenticated USING (true);
CREATE POLICY teacher_permissions_admin_delete ON public.teacher_permissions AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY teacher_permissions_admin_insert ON public.teacher_permissions AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_admin());
CREATE POLICY teacher_permissions_admin_update ON public.teacher_permissions AS permissive FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY teacher_permissions_read_admin_or_self ON public.teacher_permissions AS permissive FOR SELECT TO authenticated USING ((private.is_admin() OR (user_id = ( SELECT auth.uid() AS uid))));
CREATE POLICY teachers_admin_all ON public.teachers AS permissive FOR ALL TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY active_staff_insert ON public.typing_indicators AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_active_staff());
CREATE POLICY active_staff_read ON public.typing_indicators AS permissive FOR SELECT TO authenticated USING (private.is_active_staff());
CREATE POLICY active_staff_update ON public.typing_indicators AS permissive FOR UPDATE TO authenticated USING (private.is_active_staff()) WITH CHECK (private.is_active_staff());
CREATE POLICY admin_delete ON public.typing_indicators AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY users_admin_delete ON public.users AS permissive FOR DELETE TO authenticated USING (private.is_admin());
CREATE POLICY users_admin_insert ON public.users AS permissive FOR INSERT TO authenticated WITH CHECK (private.is_admin());
CREATE POLICY users_admin_update ON public.users AS permissive FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
CREATE POLICY users_read_admin_or_self ON public.users AS permissive FOR SELECT TO authenticated USING ((private.is_admin() OR (id = (( SELECT auth.uid() AS uid))::text)));
