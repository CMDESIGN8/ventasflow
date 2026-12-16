// VENTA FLOW · Public web chat with conversation context and confirmed business memory.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'content-type': 'application/json; charset=utf-8',
  'vary': 'origin',
}
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: corsHeaders }) }
async function hashIp(ip: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip || 'unknown'))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
function normalize(value: string) {
  return value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}
function productMention(value: string) {
  const text = normalize(value)
  const match = text.match(/\b(zapatillas?|zapas|remeras?|camisetas?|musculosas?|shorts?|medias?|botines?|pantalones?|buzos?|camperas?|mochilas?|gorras?|productos?|servicios?)\b(?:\s+(?:blancas?|blancos?|negras?|negros?|azules?|rojas?|verdes?|grises?|deportivas?|deportivos?|urbanas?|urbanos?)){0,3}/)
  if (!match) return ''
  return match[0].replace(/\b(productos?|servicios?)\b/g, '').trim()
}
function findProductContext(input: string, messages: Array<{direction?: string; body?: string}> = []) {
  const direct = productMention(input)
  if (direct && !['producto', 'productos', 'servicio', 'servicios'].includes(direct)) return direct
  for (const message of [...messages].reverse()) {
    if (message.direction !== 'inbound' || !message.body) continue
    const found = productMention(message.body)
    if (found && !['producto', 'productos', 'servicio', 'servicios'].includes(found)) return found
  }
  return ''
}
function findKnowledge(query: string, messages: Array<{direction?: string; body?: string}> = [], facts: Array<Record<string, string>> = []) {
  const context = normalize([query, ...messages.slice(-8).map((m) => m.body || '')].join(' '))
  const tokens = [...new Set(context.split(' ').filter((word) => word.length >= 4))]
  const ranked = facts.map((fact) => {
    const haystack = normalize([fact.title, fact.content, fact.normalized_key, fact.category].join(' '))
    return { fact, score: tokens.reduce((sum, token) => sum + (haystack.includes(token) ? 1 : 0), 0) }
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score)
  return ranked[0]?.fact || null
}
function buildContextualReply(input: string, messages: Array<{direction?: string; body?: string}> = [], facts: Array<Record<string, string>> = []) {
  const text = normalize(input)
  const product = findProductContext(input, messages)
  const knowledge = findKnowledge(input, messages, facts)
  const has = (...terms: string[]) => terms.some((term) => text.includes(term))
  if (/^(hola|holi|buen dia|buenas|buenas tardes|buenas noches|que tal|hey|hello)$/.test(text)) {
    return product ? '¡Hola de nuevo! 😊 Seguimos con ' + product + '. ¿Qué querías saber?' : '¡Hola! 😊 ¿Qué estás buscando? Contame y vemos cómo ayudarte.'
  }
  if (/^(gracias|muchas gracias|genial gracias|dale gracias)$/.test(text)) return '¡De nada! 😊 Cuando quieras, seguimos.'
  if (knowledge?.content) return 'Sí, te cuento: ' + String(knowledge.content).trim()
  if (has('precio', 'precios', 'cuanto sale', 'cuanto cuesta', 'valor', 'sale?') || /\bcuanto\b/.test(text)) {
    return product ? 'Dale, por ' + product + '. No tengo un precio confirmado en la información del comercio y prefiero no inventarte uno. ¿Querés que deje esta consulta para que te lo confirmen?' : 'Sí, te averiguo eso. ¿De qué producto o modelo querés saber el precio?'
  }
  if (has('stock', 'disponible', 'disponibilidad', 'tenes', 'tienen', 'hay')) {
    return product ? 'Ahí va, estás buscando ' + product + '. No tengo el stock actualizado para confirmártelo. ¿Qué talle o variante necesitás?' : 'Dale, ¿qué producto estás buscando? Si tenés el modelo o un enlace, pasámelo y lo ubicamos.'
  }
  if (has('envio', 'envian', 'delivery', 'domicilio', 'retirar', 'retiro', 'entrega')) return 'Sí, vemos eso. ¿A qué localidad o zona sería? Así te puedo orientar con la entrega o el retiro.'
  if (has('pago', 'pagar', 'tarjeta', 'transferencia', 'efectivo', 'cuotas', 'mercado pago')) return 'Claro. ¿Cómo pensabas pagar? No tengo confirmadas las opciones de este comercio, pero puedo dejarlo anotado para que te respondan bien.'
  if (product) return 'Ah, estás buscando ' + product + ' 😊 ¿Viste algún modelo en particular en la web o querés que te ayuden a encontrar uno?'
  if (has('horario', 'abren', 'abierto', 'hasta que hora', 'cierran')) return 'Sí, claro. ¿Querés saber el horario de hoy o el de otro día? No tengo el horario confirmado y prefiero no pasarte un dato equivocado.'
  if (has('pedido', 'compra', 'seguimiento', 'demora', 'no llego')) return 'Dale, te ayudo con eso. ¿Tenés el número de pedido o el nombre con el que hiciste la compra? No compartas datos de tarjetas ni contraseñas.'
  if (has('producto', 'servicio', 'informacion')) return 'Claro, contame cuál es el producto o servicio y qué querés saber.'
  return 'Te sigo 🙂 ¿Me contás un poquito más qué necesitás resolver?'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders })
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return json({ error: 'Endpoint is not configured' }, 503)
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  if (req.method === 'GET') {
    const slug = new URL(req.url).searchParams.get('slug')?.trim().toLowerCase()
    if (!slug || slug.length > 100) return json({ error: 'Comercio no encontrado' }, 404)
    const { data, error } = await supabase.from('businesses').select('name').eq('slug', slug).maybeSingle()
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
  } catch { return json({ error: 'Solicitud inválida' }, 400) }
  if (typeof payload.website === 'string' && payload.website.trim()) return json({ ok: true })

  const slug = typeof payload.slug === 'string' ? payload.slug.trim().toLowerCase() : ''
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : ''
  const message = typeof payload.message === 'string' ? payload.message.trim() : ''
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  if (!slug || slug.length > 100 || !uuidPattern.test(sessionId) || !message || message.length > 1800) return json({ error: 'No pudimos validar el mensaje.' }, 400)

  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = req.headers.get('cf-connecting-ip')?.trim() || forwarded || 'unknown'
  const ipHash = await hashIp(ip, serviceKey)
  const { data: ingested, error: ingestError } = await supabase.rpc('ingest_public_chat_message', {
    p_slug: slug, p_session_id: sessionId, p_message: message, p_ip_hash: ipHash,
  })
  if (ingestError) {
    console.error('Public chat ingestion failed:', ingestError.message)
    return json({ error: 'No pudimos guardar tu mensaje. Intentá nuevamente.' }, 500)
  }
  if (ingested?.status === 'not_found') return json({ error: 'No encontramos este comercio.' }, 404)
  if (ingested?.status === 'invalid') return json({ error: 'Revisá el mensaje e intentá nuevamente.' }, 400)
  if (ingested?.status === 'rate_limited') return json({ error: 'Recibimos muchos mensajes desde este dispositivo. Probá nuevamente en unos minutos.' }, 429)

  const { data: context, error: contextError } = await supabase.rpc('get_public_chat_context', {
    p_slug: slug, p_session_id: sessionId, p_query: message,
  })
  if (contextError) console.error('Public chat context lookup failed:', contextError.message)
  const reply = buildContextualReply(
    message,
    Array.isArray(context?.messages) ? context.messages : [],
    Array.isArray(context?.knowledge) ? context.knowledge : [],
  )
  const { data: saved, error: saveError } = await supabase.rpc('save_public_chat_reply', {
    p_slug: slug, p_session_id: sessionId, p_reply: reply,
  })
  if (saveError || saved?.status !== 'saved') {
    console.error('Public chat reply persistence failed:', saveError?.message || 'Reply not saved')
    return json({ error: 'Tu mensaje quedó registrado, pero no pudimos preparar la respuesta.' }, 500)
  }
  return json({ ok: true, conversationId: ingested?.conversation_id, reply })
})
