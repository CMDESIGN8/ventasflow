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

function buildGenericReply(input: string) {
  const text = input.toLocaleLowerCase('es').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').trim()
  const has = (...terms: string[]) => terms.some((term) => text.includes(term))

  if (/^(hola|holi|buen dia|buenas|buenas tardes|buenas noches|que tal|hey|hello)([!.,? ]|$)/.test(text)) {
    return '¡Hola! 😊 Gracias por escribirnos. Soy el asistente virtual del comercio. ¿En qué podemos ayudarte?'
  }
  if (has('gracias', 'muchas gracias')) {
    return '¡De nada! 😊 Estamos para ayudarte. Si te queda alguna duda, escribinos cuando quieras.'
  }
  if (has('horario', 'abren', 'abierto', 'abren hoy', 'hasta que hora', 'cierran')) {
    return '¡Claro! 😊 Para no pasarte un horario incorrecto, el equipo del comercio tiene que confirmártelo. ¿Querés consultar por el horario de hoy o por otro día?'
  }
  if (has('pago', 'pagar', 'tarjeta', 'transferencia', 'efectivo', 'cuotas', 'mercado pago')) {
    return '¡Buena consulta! 😊 Los medios de pago y las opciones de cuotas pueden variar según el comercio. ¿Qué forma de pago tenías en mente? El equipo te confirma las opciones disponibles.'
  }
  if (has('envio', 'envian', 'envian a', 'delivery', 'domicilio', 'retirar', 'retiro', 'entrega')) {
    return '¡Por supuesto! 😊 Para orientarte mejor, ¿a qué localidad o zona sería el envío o retiro? El comercio te confirma las opciones disponibles.'
  }
  if (has('precio', 'cuanto sale', 'cuanto cuesta', 'valor', 'presupuesto', 'cotizacion')) {
    return '¡Claro! 😊 ¿Me contás qué producto o servicio te interesa y, si corresponde, qué modelo o variante buscás? Así el comercio puede confirmarte el precio correcto.'
  }
  if (has('stock', 'disponible', 'disponibilidad', 'tienen', 'hay')) {
    return '¡Dale! 😊 ¿Qué producto estás buscando? Si podés, indicame también modelo, talle, color o alguna característica. El comercio podrá confirmarte la disponibilidad.'
  }
  if (has('pedido', 'compra', 'seguimiento', 'demora', 'no llego', 'no llego')) {
    return '¡Claro, te ayudamos! 😊 ¿Tenés un número de pedido o el nombre con el que realizaste la compra? No compartas datos de tarjetas ni contraseñas.'
  }
  if (has('producto', 'servicio', 'informacion', 'informacion')) {
    return '¡Por supuesto! 😊 Contanos qué producto o servicio te interesa y qué te gustaría saber. Vamos a ayudarte a encaminar la consulta.'
  }
  return '¡Gracias por escribirnos! 😊 Contanos un poquito más sobre lo que necesitás y te orientamos. Si hace falta confirmar un dato específico, el equipo del comercio podrá responderte desde VENTA FLOW.'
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

  const reply = buildGenericReply(message)

  // Save the automatic response in the same conversation so the merchant can
  // see the complete exchange in the VENTA FLOW inbox.
  const { data: conversation, error: conversationError } = await supabase
    .from('conversations')
    .select('business_id')
    .eq('id', data?.conversation_id)
    .maybeSingle()

  if (conversationError || !conversation?.business_id) {
    console.error('Public chat conversation lookup failed:', conversationError?.message)
    return json({ error: 'Tu mensaje quedó registrado, pero no pudimos preparar la respuesta.' }, 500)
  }

  const { error: replyError } = await supabase.from('messages').insert({
    business_id: conversation.business_id,
    conversation_id: data?.conversation_id,
    direction: 'outbound',
    message_type: 'text',
    body: reply,
    received_at: new Date().toISOString(),
  })

  if (replyError) {
    console.error('Public chat reply persistence failed:', replyError.message)
    return json({ error: 'Tu mensaje quedó registrado, pero no pudimos responder automáticamente.' }, 500)
  }

  return json({ ok: true, conversationId: data?.conversation_id, reply })
})
