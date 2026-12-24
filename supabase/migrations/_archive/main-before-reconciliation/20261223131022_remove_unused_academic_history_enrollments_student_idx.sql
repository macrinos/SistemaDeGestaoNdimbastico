-- Índice não utilizado e redundante: o índice único abaixo já cobre
-- exactamente (academic_student_id, school_year, class_code).
-- Remover reduz manutenção de índices nas gravações de matrículas.
DROP INDEX IF EXISTS public.academic_history_enrollments_student_idx;
