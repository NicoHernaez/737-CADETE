-- 101_business_config_mp_qr.sql — Cobrar con QR al entregar (camino A estático).
-- Campo para la imagen del QR de la cuenta MP del negocio (por tenant). NULL = pendiente
-- de cargar (el modal muestra "QR del negocio pendiente de cargar" y deja solo el camino B).
-- Pieza self-service: candidata al tab Perfil como campo futuro (roadmap).

alter table public.business_config add column if not exists mercadopago_qr_static_url text;
comment on column public.business_config.mercadopago_qr_static_url is
  'URL de la imagen del QR estatico de la cuenta MP del negocio (cobro al entregar, camino A). Self-service: candidata al tab Perfil.';
