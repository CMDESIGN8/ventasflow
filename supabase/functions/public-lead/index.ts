// VENTA FLOW · Public web chat endpoint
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

    if (error) return json({ error: 'No se pudo cargar el comercio' }, 500)
    if (!data) return json({ error: 'Comercio no encontrado' }, 404)
    return json({ businessName: data.name })
  }

  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  let payload: Record<string, unknown>
  try {
    const raw = await req.text()
    if (raw.length > 5000) return json({ error: 'El mensaje es demasiado extenso' }, 413)
    payload = JSON.parse(raw)
  } catch {
    return json({ error: 'Solicitud inválida' }, 400)
  }

  // Honeypot: bots that fill this hidden field receive a neutral success response.
  if (typeof payload.website === 'string' && payload.website.trim()) {
    return json({ ok: true })
  }

  const slug = typeof payload.slug === 'string' ? payload.slug.trim().toLowerCase() : ''
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : ''
  const message = typeof payload.message === 'string' ? payload.message.trim() : ''
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (!slug || slug.length > 100 || !uuidPattern.test(sessionId) || !message || message.length > 1800) {
    return json({ error: 'No pudimos validar el mensaje.' }, 400)
  }

  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = req.headers.get('cf-connecting-ip')?.trim() || forwarded || 'unknown'
  const ipHash = await hashIp(ip, serviceKey)

  const { data, error } = await supabase.rpc('ingest_public_chat_message', {
    p_slug: slug,
    p_session_id: sessionId,
    p_message: message,
    p_ip_hash: ipHash,
  })

  if (error) {
    console.error('Public chat ingestion failed:', error.message)
    return json({ error: 'No pudimos guardar tu mensaje. Intentá nuevamente.' }, 500)
  }

  if (data?.status === 'not_found') return json({ error: 'No encontramos este comercio.' }, 404)
  if (data?.status === 'invalid') return json({ error: 'Revisá el mensaje e intentá nuevamente.' }, 400)
  if (data?.status === 'rate_limited') return json({ error: 'Recibimos muchos mensajes desde este dispositivo. Probá nuevamente en unos minutos.' }, 429)

  return json({ ok: true, conversationId: data?.conversation_id })
})
