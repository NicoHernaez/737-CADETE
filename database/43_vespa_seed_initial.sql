-- ============================================================================
-- Migration 43 - Seed inicial Vespa
-- Sprint 4.
-- ============================================================================
-- 6 mandamientos (reglas inmutables del sistema + decisiones operativas).
-- 4 lecciones seed con confidence=0.50, source_correction_ids vacio
-- (no provienen de correcciones organicas — son patrones documentados a priori
-- en database/README_vespa_learnings.md).
--
-- created_by NULL = "sistema/Sprint 4 init". El encargado puede editarlos
-- via tab Vespa o soft-delete con is_active=false.

INSERT INTO public.vespa_commandments (directive_type, priority, statement) VALUES
('commandment', 100,
 'Re-geocoding manual del encargado SIEMPRE overridea al automatico. Su decision es la verdad. Vespa nunca contradice ni revierte una correccion manual.'),
('commandment', 95,
 'Las zonas de delivery son circulos concentricos desde el local (Calle 18 N 737). Hay 5 zonas (0/1/2/3/4) con radios 1000/1500/2200/2800/3500 metros. La zona se determina por haversine al local, eligiendo la mas chica que contenga el punto.'),
('commandment', 90,
 'Delivery fee se cobra al cliente. Bonus de zona se paga al cadete como propina interna del local. No se mezclan: el cliente paga lo mismo independiente de que cadete reparta.'),
('commandment', 90,
 'Si una direccion cae fuera del radio maximo (3500m, Zona 4), NO se asume una zona automatica. El encargado decide caso por caso si se hace excepcion.'),
('commandment', 85,
 'Pedidos sin coordenadas geocodeadas nunca se asignan a una zona. La cola geocode_queue los resuelve via Google -> fallback Nominatim. Si falla, queda needs_review y el encargado interviene.'),
('commandment', 85,
 'address_notes (hint del cliente, ej. "entre 5 y 7", "PAMI", "depto 3") es informacion prioritaria sobre el geocoding automatico. Si dicen "entre X y Y", interpolar antes que asumir coords exactas.');

INSERT INTO public.vespa_lessons (skill_type, summary, confidence) VALUES
('zones',
 'Direcciones tipo "Calle X entre Y y Z" sin numero de altura fallan en Google Geocoding (found=false). Cuando Vespa vea found=false con patron "entre" sin numero: pedir altura al encargado, o interpolar coords del segmento entre las dos calles cruzantes con result_confidence<0.5 para marcar como dudoso.',
 0.50),
('zones',
 'Placeholders tipo "calle AVENIDA NNN" o variantes (el cliente tipeo "AVENIDA" pensando completar el nombre y nunca lo hizo). Detectar regex ^(calle|av|diagonal)\s+(AVENIDA|CALLE|AV|DIAGONAL)\s+\d+, marcar inmediato como needs_review (no reintentar Google), preguntar al encargado el nombre real de la calle.',
 0.50),
('zones',
 'Direcciones tipo "X Entre Y y Z Num NNN" fallan porque "Num" confunde al parser de Google aunque la altura este presente. Reordenar a "calle X N°NNN entre Y y Z" antes de re-geocoding. Si igual falla, marcar needs_review.',
 0.50),
('zones',
 'Direcciones que geocodean OK pero caen fuera del radius max (>3500m) reciben Zona 4 fallback con outside_max_radius=true. Si distancia <=5250m (1.5x radius max): alertar al encargado "Cliente a XXm, confirmas envio?". Si >5250m: marcar failed y avisar fuera de cobertura.',
 0.50);
