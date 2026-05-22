-- ============================================================================
-- Migration 42 - RLS strategy para las 4 tablas vespa_*
-- Sprint 4.
-- ============================================================================
-- SELECT abierto a anon (encargado.js lee con anon key).
-- INSERT/UPDATE/DELETE: sin policies -> bloqueado para anon. service_role
-- (edge functions) bypassea RLS por design de Supabase.
--
-- encargado.js NUNCA escribe directo a estas tablas. Siempre via edge
-- functions: vespa-ask, vespa-learn, vespa-mandate, etc.

ALTER TABLE public.vespa_commandments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vespa_corrections  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vespa_lessons      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vespa_questions    ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow SELECT for all" ON public.vespa_commandments FOR SELECT USING (true);
CREATE POLICY "Allow SELECT for all" ON public.vespa_corrections  FOR SELECT USING (true);
CREATE POLICY "Allow SELECT for all" ON public.vespa_lessons      FOR SELECT USING (true);
CREATE POLICY "Allow SELECT for all" ON public.vespa_questions    FOR SELECT USING (true);
