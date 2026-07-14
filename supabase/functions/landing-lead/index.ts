// Edge Function: landing-lead
// Recibe el form de la lista de espera de la landing cadeteok.com → inserta en landing_leads.
//
// Deploy: supabase functions deploy landing-lead --no-verify-jwt
// Público (verify_jwt=false): lo llama la landing estática con el anon key como apikey.
// Escribe con SERVICE ROLE (bypassa RLS) — la tabla tiene RLS ON sin policies (fail-closed).
//
// Defensas: honeypot, validación de campos, rate-limit por hash de IP (5/hora), dedupe por
// (whatsapp) en las últimas 24h para no duplicar si el usuario reenvía.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const j = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const digits = (s: string) => (s || '').replace(/\D/g, '')

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return j({ ok: false, error: 'method' }, 405)

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE)

    let body: Record<string, unknown> = {}
    try { body = await req.json() } catch { return j({ ok: false, error: 'json' }, 400) }

    // Honeypot: un campo oculto que un humano nunca llena. Si viene lleno → bot, respondemos ok fake.
    if (typeof body.website === 'string' && body.website.trim() !== '') return j({ ok: true })

    const business_name = String(body.business_name ?? '').trim()
    const city = String(body.city ?? '').trim()
    const whatsapp = String(body.whatsapp ?? '').trim()

    if (business_name.length < 2 || business_name.length > 100) return j({ ok: false, error: 'Nombre del negocio inválido.' }, 422)
    if (city.length < 2 || city.length > 80) return j({ ok: false, error: 'Ciudad inválida.' }, 422)
    const waDigits = digits(whatsapp)
    if (waDigits.length < 8 || waDigits.length > 15) return j({ ok: false, error: 'WhatsApp inválido.' }, 422)

    // Hash del IP (no guardamos el IP crudo).
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    const ip_hash = await sha256Hex('cadeteok-lead:' + ip)
    const user_agent = (req.headers.get('user-agent') || '').slice(0, 300)

    // Rate-limit: máx 5 leads/hora por hash de IP.
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { count: recentFromIp } = await supabase
      .from('landing_leads').select('id', { count: 'exact', head: true })
      .eq('ip_hash', ip_hash).gte('created_at', oneHourAgo)
    if ((recentFromIp ?? 0) >= 5) return j({ ok: false, error: 'Demasiados intentos. Probá más tarde.' }, 429)

    // Dedupe: mismo WhatsApp en las últimas 24h → no duplicar, responder ok.
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: dupe } = await supabase
      .from('landing_leads').select('id').eq('whatsapp', waDigits).gte('created_at', oneDayAgo).limit(1)
    if (dupe && dupe.length) return j({ ok: true, deduped: true })

    const { error } = await supabase.from('landing_leads').insert({
      business_name, city, whatsapp: waDigits, source: 'cadeteok.com', user_agent, ip_hash,
    })
    if (error) {
      console.error('[landing-lead] insert error', error.message)
      return j({ ok: false, error: 'No pudimos guardar. Probá de nuevo.' }, 500)
    }

    return j({ ok: true })
  } catch (e) {
    console.error('[landing-lead] error', e)
    return j({ ok: false, error: 'error' }, 500)
  }
})
