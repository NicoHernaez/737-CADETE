# Fase 2 — Modelo de asociación negocio↔cadete↔merchant (BSUID-ready)

> Diseño EN PAPEL (no aplicado). Referencia para cuando se construya Fase 2.
> Mapea "quién le escribe al bot → merchant → cadete", listo para el cambio de WhatsApp a
> usernames + BSUID (Business-Scoped User ID). Ref: developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids

## Por qué BSUID desde el día uno
WhatsApp saca usernames + BSUID: un negocio que escriba al bot puede venir identificado por
**BSUID en vez de teléfono** (si adoptó username / no comparte número). Calendario: BSUID en
webhooks desde ~abril 2026, usernames desde ~junio 2026. Si la asociación se hace solo por
número, se rompe cuando el negocio venga con BSUID → deuda evitable (barato ahora, caro migrar
todos los comercios después).

## Tabla nueva `business_wa_identities` (adaptador de canal → merchant)
NO toca `cadete_business_terms` (se reusa para cadete↔business).

| columna | tipo | nota |
|---|---|---|
| `id` | uuid PK | |
| `business_id` | uuid FK `business_config` | el merchant que representa este emisor |
| `waba_id` | text | **scope del BSUID** (nuestra WhatsApp Business Account que recibió). Requerido. |
| `identifier_type` | text CHECK `('phone'\|'bsuid')` | genérico, NO asume teléfono |
| `identifier_value` | text | E.164 (phone) o el BSUID |
| `display_name` | text | perfil WA al primer contacto |
| `status` | text `('pending'\|'verified'\|'revoked')` | control de alta |
| `first_seen_at` / `verified_at` / `created_at` | timestamptz | |
| UNIQUE `(waba_id, identifier_type, identifier_value)` | | un identificador dentro de una WABA → un business |

## Claves del diseño
1. **Genérico**: `identifier_type`+`value`, nunca asume teléfono. Se guardan **AMBOS** (phone Y bsuid) como filas separadas con el mismo `business_id` → la vinculación sobrevive si el negocio adopta username. 1 business → N identidades.
2. **BSUID scoped por WABA** (`waba_id` en el UNIQUE) → múltiples WABAs no cruzan.
3. **Reusa** `cadete_business_terms` para cadete↔business (no paralelo).
4. **Encaja con D**: tenant canónico = `business_config.id`. Apps resuelven tenant por login (`staff.business_id`); el bot por esta tabla. Ambos → mismo `business_id` del RLS de D.
5. **Poblado**: emisor se provisiona en onboarding (negocio registra tel → `pending` → verificado por código WA). BSUID se auto-captura en el primer inbound y se liga al business si WA da la correlación con el phone; si no → cola de verificación. Emisor desconocido → NO auto-crea business (seguridad) → responde onboarding.

## Consulta del bot ("me escribió X → cadete Y del merchant Z")
```sql
-- 1) identificador entrante → merchant
SELECT business_id FROM business_wa_identities
WHERE waba_id=$1 AND identifier_type=$2 AND identifier_value=$3 AND status='verified';
-- 2) merchant → cadete(s) (tabla EXISTENTE)
SELECT s.* FROM cadete_business_terms t JOIN staff s ON s.id=t.cadete_id
WHERE t.business_id=$business AND s.is_active;
```

## 🔴 Decisión que presupone (Nico)
Confirmar `business_config.id` como clave de tenant canónica de todo el sistema (ya lo es de
hecho) y que D resolverá el tenant en apps vía claim `business_id` del login. Esta tabla es el
equivalente de ese claim para el canal WhatsApp.
