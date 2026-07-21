-- =============================================================================
-- Migración 116 — ENLACES CORTOS CON NOMBRE para el intake + atribución de referidos
--
-- *** APLICADA 21-jul-2026 (dale de Nico al diseño completo). ***
--
-- DISEÑO (aprobado): el alias NO traduce a la intake_key (que vive HASHEADA por
-- decisión de la mig 109 y nunca se expone) — es una SEGUNDA CREDENCIAL DE
-- SOLO-CARGA que apunta a la INTEGRACIÓN:
--   · app.cadeteok.com/envio-para-manuel → intake-form del tenant (rewrite Vercel).
--   · El form postea el SLUG al edge merchant-intake, que resuelve alias→integración
--     server-side. La key jamás aparece (ni en URL ni en el HTML).
--   · El slug es público y adivinable POR DISEÑO: solo permite CARGAR un pedido a
--     ese tenant (lo mismo que la key vía form), nunca leer datos.
--   · Rotación de key futura: el alias apunta a integration_id, no al valor → inmune.
--   · CAMBIO DE NOMBRE futuro (agregado de Nico): integration_id NO es único →
--     N alias activos por integración = PERÍODO DE GRACIA nativo (alias nuevo +
--     viejo conviven; el viejo se apaga con is_active=false cuando se decida).
--
-- PIEZAS: tabla intake_aliases (RLS cerrada, cero policies) · resolver público
-- mínimo (SOLO business_name, para el header "{X} usa Cadete OK") · generador con
-- colisiones-nunca-error + nombres reservados · columna business_config.
-- referred_by_business_id (atribución: semilla de "Manuel trajo 3 negocios") ·
-- insert_cadete_solo v2 (genera alias + acepta ref_slug + devuelve intake_alias) ·
-- insert_merchant v5 (acepta ref_slug). Hoy el alias se genera SOLO para cadete
-- solo; negocios/grupos adoptan después (mismo molde).
-- ROLLBACK: DROP TABLE intake_aliases CASCADE; DROP FUNCTION resolve_intake_alias,
-- fn_generar_intake_alias; ALTER TABLE business_config DROP COLUMN
-- referred_by_business_id; re-aplicar migs 113/114 (funciones previas).
-- =============================================================================

-- ── 1. Tabla de alias ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.intake_aliases (
  slug           text PRIMARY KEY,
  integration_id uuid NOT NULL REFERENCES public.merchant_integrations(id) ON DELETE CASCADE,
  business_id    uuid NOT NULL REFERENCES public.business_config(id) ON DELETE CASCADE,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_intake_alias_formato CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  CONSTRAINT chk_intake_alias_reservado CHECK (slug NOT IN (
    'despacho','onboard','intake-form','index','reset','app','api','admin','login',
    'assets','lib','docs','database','screenshots','manifest','sw','offline',
    'envio','envios','pedido','pedidos','cadete','cadetes','grupo','grupos','soporte'
  ))
);
CREATE INDEX IF NOT EXISTS idx_intake_aliases_business ON public.intake_aliases (business_id);
ALTER TABLE public.intake_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intake_aliases FROM anon, authenticated;
COMMENT ON TABLE public.intake_aliases IS
  'Enlaces cortos del intake (app.cadeteok.com/<slug>). Alias = credencial pública de SOLO-CARGA que apunta a la integración (nunca a la key). N alias activos por integración = período de gracia en renombres.';

-- ── 2. Resolver público MÍNIMO (header del form) ─────────────────────────────
-- Devuelve SOLO el nombre a mostrar. Ni key, ni ids, ni lectura de datos.
CREATE OR REPLACE FUNCTION public.resolve_intake_alias(p_slug text)
RETURNS TABLE (display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.business_name
  FROM intake_aliases a
  JOIN business_config b ON b.id = a.business_id
  JOIN merchant_integrations mi ON mi.id = a.integration_id
  WHERE a.slug = lower(trim(p_slug)) AND a.is_active AND mi.activo AND b.is_active;
$$;
REVOKE ALL ON FUNCTION public.resolve_intake_alias(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_intake_alias(text) TO anon, authenticated;

-- ── 3. Generador (interno, definer; SIN grant a clientes) ────────────────────
-- Normaliza "Envío para {nombre}" (minúsculas, sin tildes, guiones). Colisión →
-- NUNCA error seco: sufijo -1..-9 → hash. Reservados → variante con hash.
CREATE OR REPLACE FUNCTION public.fn_generar_intake_alias(
  p_business uuid, p_integration uuid, p_nombre text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare v_base text; v_try text; i int;
begin
  v_base := lower(coalesce(p_nombre, ''));
  v_base := translate(v_base, 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc');
  v_base := regexp_replace(v_base, '[^a-z0-9]+', '-', 'g');
  v_base := trim(both '-' from v_base);
  v_base := trim(both '-' from left('envio-para-' || v_base, 40));
  if v_base = 'envio-para' or length(v_base) < 12 then
    v_base := 'envio-para-' || substr(md5(p_business::text), 1, 6);
  end if;
  for i in 0..9 loop
    v_try := case when i = 0 then v_base else v_base || '-' || i end;
    begin
      insert into intake_aliases (slug, integration_id, business_id)
      values (v_try, p_integration, p_business);
      return v_try;
    exception
      when unique_violation then null;  -- probar la siguiente variante
      when check_violation then
        v_base := 'envio-para-' || substr(md5(p_business::text), 1, 6);
    end;
  end loop;
  begin
    v_try := 'envio-para-' || substr(md5(gen_random_uuid()::text), 1, 8);
    insert into intake_aliases (slug, integration_id, business_id)
    values (v_try, p_integration, p_business);
    return v_try;
  exception when others then
    return null;  -- fail-soft: el alta sigue; el link largo existe igual
  end;
end; $$;
REVOKE ALL ON FUNCTION public.fn_generar_intake_alias(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- ── 4. Atribución (extensión aprobada): de qué link vino un alta ─────────────
ALTER TABLE public.business_config
  ADD COLUMN IF NOT EXISTS referred_by_business_id uuid REFERENCES public.business_config(id);
COMMENT ON COLUMN public.business_config.referred_by_business_id IS
  'Atribución de alta: tenant cuyo enlace de intake (?ref=<slug>) trajo este registro. Solo dato, sin programa de referidos (21-jul).';

-- ── 5/6. insert_cadete_solo v2 + insert_merchant v5 ──────────────────────────
-- Re-emitidas completas en la migración aplicada (cambios: ref_slug fail-soft →
-- referred_by_business_id; cadete solo además genera alias y lo devuelve como
-- 'intake_alias'). Cuerpos = migs 113/114 + los bloques nuevos marcados MIG 116.
-- (Ver la migración aplicada en Supabase: `intake_aliases_y_referidos`.)
