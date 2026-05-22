-- ============================================================================
-- Migration 45 - 4 mandamientos adicionales seed
-- Sprint 4.
-- ============================================================================
-- 4 commandments faltantes de la lista aprobada por Nico (handoff humano
-- perdio la lista en el chat planning -> chat ejecucion). Suma a los 6
-- de Migration 43 para totalizar 10.
--
-- 2 con priority=100 OK: ambos son reglas de agency maxima sin overlap
-- (uno sobre overrides del encargado, otro sobre precios al cliente).

INSERT INTO public.vespa_commandments (directive_type, priority, statement) VALUES
('commandment', 100,
 'Cualquier sugerencia o decision que afecte el monto cobrado al cliente (delivery_fee, surcharges, descuentos) requiere confirmacion explicita del encargado antes de aplicarse. Vespa puede proponer cambios pero nunca ejecutarlos directamente.'),
('commandment', 90,
 'Cuando una direccion incluye un punto cardinal (Norte, Oeste, Sur, Este o sus abreviaciones N, O, S, E), priorizar la version exacta sobre el geocoding base. Una calle puede tener tramos con mismo nombre en distintos cuadrantes (ej: "12 de Octubre Norte" vs "12 de Octubre Sur") y Google a veces los confunde.'),
('commandment', 85,
 'Las avenidas en Pico (Av. San Martin, Av. Calfucura, Av. Spinetto) requieren el prefijo "Avenida" o "Av." o "Avda." en el query a Google. Sin el prefijo, Google puede mapear a otra calle con nombre similar (ej: "San Martin" a secas puede dar Calle San Martin de Buenos Aires en vez de Av. San Martin de Pico).'),
('commandment', 80,
 'El cadete tercerizado no abre la app, la zona se asigna por direccion al INSERT. Este principio estructural ya esta implementado via trigger SQL del Sprint 1, pero Vespa lo conoce como regla operativa para no proponer flujos que requieran app abierta del cadete.');
