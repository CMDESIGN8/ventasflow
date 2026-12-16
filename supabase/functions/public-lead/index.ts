// VENTA FLOW · Public web lead endpoint
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (provided by Supabase Edge Functions)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'content-type': 'application/json; charset=utf-8',
  'vary': 'origin',
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders })
}

async function hashIp(ip: string, secret: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip || 'unknown'))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return json({ error: 'Endpoint is not configured' }, 503)

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (req.method === 'GET') {
    const slug = new URL(req.url).searchParams.get('slug')?.trim().toLowerCase()
    if (!slug || slug.length > 100) return json({ error: 'Comercio no encontrado' }, 404)

    const { data, error } = await supabase
      .from('businesses')
      .select('name')
      .eq('slug', slug)
      .maybeSingle()

    if (error) {
      console.error('Public form lookup failed:', {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      })
      return json({ error: 'No se pudo cargar el formulario' }, 500)
    }
    if (!data) return json({ error: 'Comercio no encontrado' }, 404)
    return json({ businessName: data.name })
  }

  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  let payload: Record<string, unknown>
  try {
    const raw = await req.text()
    if (raw.length > 10000) return json({ error: 'La consulta es demasiado extensa' }, 413)
    payload = JSON.parse(raw)
  } catch {
    return json({ error: 'Solicitud inválida' }, 400)
  }

  // Honeypot: bots that fill this hidden field receive a neutral success response.
  if (typeof payload.website === 'string' && payload.website.trim()) {
    return json({ ok: true })
  }

  const slug = typeof payload.slug === 'string' ? payload.slug.trim().toLowerCase() : ''
  const name = typeof payload.name === 'string' ? payload.name.trim() : ''
  const phone = typeof payload.phone === 'string' ? payload.phone.trim() : ''
  const title = typeof payload.title === 'string' ? payload.title.trim() : ''
  const notes = typeof payload.notes === 'string' ? payload.notes.trim() : ''

  if (!slug || !name || !phone || !title || name.length > 100 || phone.length > 40 || title.length > 180 || notes.length > 2000) {
    return json({ error: 'Revisá los datos ingresados.' }, 400)
  }

  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = req.headers.get('cf-connecting-ip')?.trim() || forwarded || 'unknown'
  const ipHash = await hashIp(ip, serviceKey)

  const { data, error } = await supabase.rpc('ingest_public_form_submission', {
    p_slug: slug,
    p_name: name,
    p_phone: phone,
    p_title: title,
    p_notes: notes || null,
    p_ip_hash: ipHash,
  })

  if (error) {
    console.error('Public form ingestion failed:', error.message)
    return json({ error: 'No pudimos recibir tu consulta. Intentá nuevamente.' }, 500)
  }

  if (data?.status === 'not_found') return json({ error: 'No encontramos este comercio.' }, 404)
  if (data?.status === 'invalid') return json({ error: 'Revisá el nombre, teléfono y consulta.' }, 400)
  if (data?.status === 'rate_limited') return json({ error: 'Recibimos varias consultas desde este dispositivo. Probá nuevamente en unos minutos.' }, 429)

  return json({ ok: true })
})
