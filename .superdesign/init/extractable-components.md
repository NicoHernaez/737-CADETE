# Extractable components — Cadete OK (onboard.html)

## OnboardHeader
- Source: `onboard.html:80:84` (modo equipo) / `onboard.html:174:178` (modo local)
- Category: layout
- Description: header fino con el wordmark blanco de Cadete OK a la izquierda y un link tenue a la derecha
- Extractable props: linkText (string, default: "Abrir la app →"), linkHref (string, default: "/")
- Hardcoded: wordmark `wordmark-v2-trans.png` (Brand Asset — logo invariant), padding 18px 18px 8px, color del link #737373 12px

## StepDots
- Source: `onboard.html:85:88`
- Category: layout
- Description: barra de progreso de N puntos-barra (26×4px) con el activo en rojo
- Extractable props: total (number, default: 5), active (number, default: 0)
- Hardcoded: gap 6px, padding 6px 18px 14px, colores `.step-dot`/`.on`

## StepFooterNav
- Source: patrón repetido (p.ej. `onboard.html:115:118`)
- Category: basic
- Description: par Atrás (ghost 90px) + acción primaria (flex 1)
- Extractable props: backLabel (string, "Atrás"), nextLabel (string), nextDisabled (boolean, false)
- Hardcoded: gap 10px, margin-top 14px, clases `.btn-ghost`/`.btn-primary`

## MascotAvatar
- Source: `onboard.html:92` (casco circular 110px) y `onboard.html:414:420` (festejo con glow)
- Category: basic
- Description: mascota casco en círculo; variante festejo con glow rojo
- Extractable props: variant ("plain" | "celebrate"), size (number, 110)
- Hardcoded: assets `mascot-casco-v2.webp` / `mascot-moto-v2.webp` (Brand Assets)

Primitivas (NO extraer, van inline): `.card`, `.btn-primary`, `.btn-ghost`, `.inp`+`.lbl`, `.eq-chip`, `.eq-row`, `.diagrama`+`.tgl`, `.ruta`, `.paso-num`, paso de checklist.
