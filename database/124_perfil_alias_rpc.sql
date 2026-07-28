-- Migration 124 — Recuperar el link de pedidos del Perfil desde cualquier dispositivo
--
-- Problema (28-jul, reporte de Nico): el alias del intake vivía SOLO en el
-- localStorage del navegador donde se hizo el alta (onboard.html lo persiste como
-- 'cadeteok_intake_alias'). Al entrar a la cuenta cadete desde otro dispositivo,
-- el Perfil quedaba sin "Tu link de pedidos" (— + cartel de Soporte) y no había
-- forma de mandarlo. intake_aliases tiene RLS cerrada a propósito, así que el
-- browser no puede leerla directo.
--
-- Fix: RPC SECURITY DEFINER que devuelve el alias activo del tenant dado su
-- business_id. Exposición baja y deliberada: el alias es un link PENSADO para
-- compartirse (está en el QR del comercio) y el business_id es un UUID que solo
-- tiene quien ya está adentro del tenant. Los slugs reservados (mig 118) nunca
-- matchean porque no pertenecen a un business real activo.

CREATE OR REPLACE FUNCTION get_intake_alias_for_business(p_business_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT slug
  FROM intake_aliases
  WHERE business_id = p_business_id
    AND is_active = true
  ORDER BY created_at DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION get_intake_alias_for_business(uuid) FROM public;
GRANT EXECUTE ON FUNCTION get_intake_alias_for_business(uuid) TO anon, authenticated, service_role;
