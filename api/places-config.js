// /api/places-config — entrega al navegador la clave de Google de NAVEGADOR (pública por
// naturaleza: la protegen la restricción HTTP referrer + la API restriction en Google Cloud).
// Lee SOLO `PLACES_BROWSER_KEY`. NUNCA leer acá GOOGLE_MAPS_KEY ni otra llave de servidor:
// esa vive en secrets de Supabase y la usan las edges (geocode, places-lookup, routes-eta…).
// Vacía → { key: '' } y el onboarding avisa VISIBLE + cae a carga manual (falla ruidosa).
module.exports = (req, res) => {
  const key = (process.env.PLACES_BROWSER_KEY || '').trim();
  if (!key) console.error('[places-config] PLACES_BROWSER_KEY no configurada en Vercel');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ key, configured: !!key });
};
