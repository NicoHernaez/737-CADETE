-- ============================================================================
-- Migration 49 - Policy UPDATE anon con header x-encargado-id en vespa_questions
-- Sprint 4.1 - fix bug detectado en smoke E2E real
-- ============================================================================
-- Bug original: encargado.js usa cliente anon (dbEncargado) para responder
-- preguntas. Migration 42 dejó vespa_questions con RLS enabled + solo policy
-- SELECT para public. UPDATE bloqueado silenciosamente.
--
-- Síntoma: Nico apretó "Responder", UPDATE falló, alert con error message
-- (que cerró sin leer), la lista se refrescó (sin cambios reales), Nico creyó
-- que la respuesta se envió. Pipeline vespa-learn nunca disparó.
--
-- Fix Opción A (granular MVP): policy UPDATE for anon con condición de que
-- la request traiga header x-encargado-id (que solo el cliente dbEncargado de
-- encargado.js setea, no Caja/Online/mobile).
--
-- Endurecer en Sprint 6 con auth real (JWT claim staff_id + validación
-- role IN ('encargado','encargada')).

CREATE POLICY "vespa_questions_anon_answer" ON public.vespa_questions
FOR UPDATE
TO anon
USING (
  NULLIF(current_setting('request.header.x-encargado-id', true), '') IS NOT NULL
)
WITH CHECK (
  NULLIF(current_setting('request.header.x-encargado-id', true), '') IS NOT NULL
);

COMMENT ON POLICY "vespa_questions_anon_answer" ON public.vespa_questions IS
  'Sprint 4.1 - Permite UPDATE desde cliente anon cuando viene con header x-encargado-id. Habilita _handleVespaQuestionAction en encargado.js para responder/descartar preguntas. Endurecer en Sprint 6 con auth real (JWT claim staff_id) y validacion role=encargado.';
