-- 102_vespa_reputacion.sql — Item 1 tempo 2: umbral dinámico por tipo (palanca DURA).
-- "Rechazos repetidos del mismo TIPO (recommended_action) suben el umbral de confianza que
-- ese tipo necesita para llegar a la bandeja." 3 cerrojos:
--   1. muestra mínima ≥5 resoluciones del tipo (si no, umbral base 0.5)
--   2. techo 0.85 (un 0.9 de un tipo "malo" IGUAL pasa — ningún tipo queda mudo)
--   3. ventana móvil (últimas 20 O 30 días, lo más restrictivo) → decay, el tipo se recupera solo
-- CONDICIÓN INNEGOCIABLE: nada de descarte silencioso. Lo suprimido se PERSISTE con
-- status='suppressed' + surface_threshold (umbral enfrentado) + suppressed_reason.
-- (La palanca BLANDA —reputación en el prompt— queda diseñada pero NO activa: un experimento
--  por vez, se suma solo si el ruido persiste.)

alter table public.vespa_suggestions add column if not exists surface_threshold numeric;
alter table public.vespa_suggestions add column if not exists suppressed_reason text;
comment on column public.vespa_suggestions.surface_threshold is
  'Umbral de confianza que enfrentó esta sugerencia al crearse (auditar sobre-supresión).';
comment on column public.vespa_suggestions.suppressed_reason is
  'Motivo si status=suppressed: below_type_threshold | reformat_noop.';

-- Fuente ÚNICA del umbral vigente por tipo (la respuesta a "¿por qué Vespa no sugiere más X?").
create or replace view public.v_vespa_reputacion as
with resueltas as (
  select recommended_action as tipo, status, resolved_at,
         row_number() over (partition by recommended_action order by resolved_at desc nulls last) as rn
  from vespa_suggestions
  where status in ('accepted','rejected') and recommended_action is not null and resolved_at is not null
),
ventana as (   -- últimas 20 Y dentro de 30 días = lo más restrictivo ("lo que llegue primero")
  select tipo, status from resueltas
  where rn <= 20 and resolved_at >= now() - interval '30 days'
)
select tipo,
  count(*) filter (where status='accepted')::int as aceptadas,
  count(*) filter (where status='rejected')::int as rechazadas,
  count(*)::int                                   as resueltas_ventana,
  round((count(*) filter (where status='rejected'))::numeric / nullif(count(*),0), 3) as tasa_rechazo,
  (count(*) >= 5)                                 as muestra_ok,
  case when count(*) >= 5
       then least(0.85, round(0.5 + 0.35 * (count(*) filter (where status='rejected'))::numeric / nullif(count(*),0), 3))
       else 0.5 end                               as umbral_vigente
from ventana group by tipo;

grant select on public.v_vespa_reputacion to anon, authenticated;

-- Backfill: unificar low_signal (tempo 1a) → suppressed/reformat_noop.
update vespa_suggestions
   set status='suppressed', suppressed_reason='reformat_noop', surface_threshold=coalesce(surface_threshold,0.5)
 where status='low_signal';

-- Backfill: reclasificar las pending existentes con el umbral por tipo vigente (default 0.5).
update vespa_suggestions s
   set status='suppressed', suppressed_reason='below_type_threshold',
       surface_threshold = coalesce((select umbral_vigente from v_vespa_reputacion r where r.tipo=s.recommended_action), 0.5)
 where s.status='pending'
   and coalesce(s.confidence,0) < coalesce((select umbral_vigente from v_vespa_reputacion r where r.tipo=s.recommended_action), 0.5);
