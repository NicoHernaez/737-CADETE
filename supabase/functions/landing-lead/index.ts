// Edge Function: landing-lead
// Recibe los forms de la landing cadeteok.com → inserta en landing_leads.
// DOS tipos (mig 103): type='business' (Sumá tu negocio) y type='courier' (¿Sos cadete?).
//
// Deploy: supabase functions deploy landing-lead --no-verify-jwt
// Público (verify_jwt=false). Escribe con SERVICE ROLE (bypassa RLS; tabla RLS ON sin policies).
// Defensas: honeypot, validación por tipo, rate-limit por hash de IP (5/hora), dedupe 24h por (whatsapp,type).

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

    // Honeypot: campo oculto que un humano no llena. Si viene lleno → bot, ok fake.
    if (typeof body.website === 'string' && body.website.trim() !== '') return j({ ok: true })

    const type = body.type === 'courier' ? 'courier' : 'business'

    // Comunes a ambos tipos
    const city = String(body.city ?? '').trim()
    const whatsapp = String(body.whatsapp ?? '').trim()
    if (city.length < 2 || city.length > 80) return j({ ok: false, error: 'Ciudad inválida.' }, 422)
    const waDigits = digits(whatsapp)
    if (waDigits.length < 8 || waDigits.length > 15) return j({ ok: false, error: 'WhatsApp inválido.' }, 422)

    // Específicos por tipo
    let business_name: string | null = null
    let name: string | null = null
    let work_mode: string | null = null
    if (type === 'business') {
      business_name = String(body.business_name ?? '').trim()
      if (business_name.length < 2 || business_name.length > 100) return j({ ok: false, error: 'Nombre del negocio inválido.' }, 422)
    } else {
      name = String(body.name ?? '').trim()
      if (name.length < 2 || name.length > 100) return j({ ok: false, error: 'Nombre inválido.' }, 422)
      const wm = String(body.work_mode ?? '').trim().toLowerCase()
      if (wm && !['solo', 'grupo', 'ambos'].includes(wm)) return j({ ok: false, error: 'Modalidad inválida.' }, 422)
      work_mode = wm || null
    }

    // Hash del IP (no guardamos el IP crudo)
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
    const ip_hash = await sha256Hex('cadeteok-lead:' + ip)
    const user_agent = (req.headers.get('user-agent') || '').slice(0, 300)

    // Rate-limit: máx 5 leads/hora por hash de IP
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { count: recentFromIp } = await supabase
      .from('landing_leads').select('id', { count: 'exact', head: true })
      .eq('ip_hash', ip_hash).gte('created_at', oneHourAgo)
    if ((recentFromIp ?? 0) >= 5) return j({ ok: false, error: 'Demasiados intentos. Probá más tarde.' }, 429)

    // Dedupe: mismo WhatsApp y mismo tipo en las últimas 24h → no duplicar
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: dupe } = await supabase
      .from('landing_leads').select('id').eq('whatsapp', waDigits).eq('type', type).gte('created_at', oneDayAgo).limit(1)
    if (dupe && dupe.length) return j({ ok: true, deduped: true })

    const { error } = await supabase.from('landing_leads').insert({
      type, business_name, name, city, whatsapp: waDigits, work_mode, source: 'cadeteok.com', user_agent, ip_hash,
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
