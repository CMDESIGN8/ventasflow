// FLOWY · Public web chat with conversation context and confirmed business memory.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { decide, intentsOf, isQuestion, normalize, postPurchaseClosingReply, purchaseItemsFromMessages, type Config } from './engine.ts'
import { handlePublicBooking } from './reservations.ts'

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
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const pairCategory = (value?: string) => ['shipping', 'payments', 'hours', 'pricing', 'product', 'brands'].includes(value || '') ? (value === 'brands' ? 'product' : value!) : 'general'
function extractBuyerSignals(messages: Array<{direction?: string; body?: string}> = []) {
  const profile: Record<string, string[]> = {
    products: [], brands: [], models: [], sports: [], colors: [], sizes: [], categories: [], budgets: [], purchase_intents: [], quantities: [],
  }
  const add = (key: string, value?: string) => {
    const clean = value?.trim().replace(/^[,.;:!?\s]+|[,.;:!?\s]+$/g, '')
    if (clean && clean.length >= 2 && clean.length <= 80 && !profile[key].some((item) => normalize(item) === normalize(clean))) profile[key].push(clean)
  }
  for (const message of messages) {
    if (message.direction !== 'inbound' || !message.body) continue
    const raw = message.body
    const text = normalize(raw)
    const product = text.match(/\b(botines?|zapatillas?|zapas|remeras?|camisetas?|musculosas?|shorts?|medias?|pantalones?|buzos?|camperas?|mochilas?|gorras?|pelotas?)\b/)?.[0]
    if (product) add('products', product)
    if (/\bfutsal\b/.test(text)) add('sports', 'futsal')
    if (/\bfutbol( 11)?\b/.test(text)) add('sports', 'fútbol')
    // "¿Qué marcas de botines...?" asks for brands; "botines" is the product,
    // not a brand. Capture only explicit brand declarations ("marca Adidas"
    // or "marcas: Adidas y Nike"), never the word following "marcas de".
    const brandStopWords = new Set(['de','del','el','la','los','las','un','una','unos','unas',
      'botin','botines','zapatilla','zapatillas','zapa','zapas','remera','remeras','camiseta','camisetas',
      'musculosa','musculosas','short','shorts','media','medias','pantalon','pantalones','buzo','buzos',
      'campera','camperas','mochila','mochilas','gorra','gorras','pelota','pelotas'])
    const explicitBrands = [
      ...[...raw.matchAll(/\bmarca\s*(?::|=)\s*([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9&.-]{2,30})/gi)].map((m) => m[1]),
      ...[...raw.matchAll(/\bmarca\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9&.-]{2,30})/gi)].map((m) => m[1]),
      ...[...raw.matchAll(/\bmarcas\s*:\s*([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9&., -]{2,100})/gi)]
        .flatMap((m) => m[1].split(/\s*(?:,|\by\b)\s*/i)),
    ]
    for (const brand of explicitBrands) {
      if (!brandStopWords.has(normalize(brand))) add('brands', brand)
    }
    const model = raw.match(/\bmodelo\s+([A-Za-zÁÉÍÓÚÜÑ0-9][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 ._-]{1,35})/i)?.[1]?.split(/[,.!?]/)[0]
    if (model) add('models', model)
    const colors: Array<[RegExp, string]> = [
      [/\bnegr[oa]s?\b/i, 'Negro'], [/\bblanc[oa]s?\b/i, 'Blanco'],
      [/\broj[oa]s?\b/i, 'Rojo'], [/\bazules?\b/i, 'Azul'],
      [/\bverdes?\b/i, 'Verde'], [/\bgrises?\b/i, 'Gris'],
      [/\bamarill[oa]s?\b/i, 'Amarillo'], [/\brosas?\b/i, 'Rosa'],
      [/\bvioletas?\b/i, 'Violeta'], [/\bbord[oó]s?\b/i, 'Bordó'],
    ]
    for (const [pattern, canonical] of colors) if (pattern.test(text)) add('colors', canonical)
    const sizes = [...raw.matchAll(/\b(?:talle|talles|numero|número)\s*(?:nro\.?\s*)?([0-9]{2}|XXS|XS|S|M|L|XL|XXL|XXXL)\b/gi)].map((m) => m[1].toUpperCase())
    for (const size of sizes) add('sizes', size)
    const budgets = [...raw.matchAll(/\b(?:presupuesto|hasta|aproximadamente|aprox\.?|alrededor de)\s*(?:de|:)?\s*\$?\s*([0-9][0-9.,]*)/gi)].map((m) => 'ARS ' + m[1])
    for (const budget of budgets) add('budgets', budget)
    if (/\b(quiero comprar|voy a comprar|me interesa comprar|estoy buscando|busco para comprar)\b/i.test(text)) add('purchase_intents', 'Compra activa')
    else if (/\b(estoy comparando|comparar|viendo opciones|averiguando)\b/i.test(text)) add('purchase_intents', 'Comparando opciones')
    const quantities = [...raw.matchAll(/\b([1-9][0-9]?)\s*(pares|unidades|productos|remeras|camisetas|botines|zapatillas)\b/gi)].map((m) => m[1] + ' ' + m[2])
    for (const quantity of quantities) add('quantities', quantity)
  }
  return Object.fromEntries(Object.entries(profile).filter(([, values]) => values.length)) as Record<string, string[]>
}
function extractContact(value: string, priorMessages: Array<{direction?: string; body?: string}> = []) {
  const email = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() || null
  const phoneMatch = value.match(/(?:\+?\d[\d\s().-]{6,}\d)/)
  const phoneDigits = phoneMatch?.[0].replace(/\D/g, '') || ''
  const phone = phoneDigits.length >= 8 && phoneDigits.length <= 16 ? phoneDigits : null
  let name: string | null = null
  const greetingName = value.match(/^\s*(?:hola|buenas)[!,.:;…\s-]*([a-záéíóúüñ]+)(?:\s*[,!?.…-]*\s*)(?:mi nombre|un gusto|mucho gusto)\b/i)
  const explicit = value.match(/\b(?:me llamo|mi nombre es|soy|nombre es)\s+([a-záéíóúüñ]+(?:\s+[a-záéíóúüñ]+){0,3})/i)
  const nameBeforePhrase = value.match(/\b([a-záéíóúüñ]+)\s+(?:es\s+mi\s+nombre|mi\s+nombre)\b/i)
  if (greetingName) name = greetingName[1].trim()
  else if (explicit) name = explicit[1].trim()
  else if (nameBeforePhrase) name = nameBeforePhrase[1].trim()
  const lastAssistant = [...priorMessages].reverse().find((item) => item.direction === 'outbound')?.body || ''
  const waitingForName = /dec[ií]s tu nombre|me dec[ií]s tu nombre|c[oó]mo te llam[aá]s|tu nombre|con quien tengo el gusto|a nombre de quien|nombre y apellido/i.test(normalize(lastAssistant))
  if (!name && waitingForName && !email && !phone) {
    const candidate = value.trim()
    const normalizedCandidate = normalize(candidate)
    const looksLikeProductOrVariant = /\b(zapatos?|zapatillas?|zapas|remeras?|camisetas?|musculosas?|shorts?|medias?|botines?|negros?|negras?|blancos?|blancas?|azules?|rojos?|verdes?|grises?)\b/i.test(normalizedCandidate)
    const looksLikeQuestion = /[?¿]|^(y|los|las|el|la|quiero|busco|tenes|tienen)\b/i.test(candidate)
    if (candidate.length >= 2 && candidate.length <= 60 && candidate.split(/\s+/).length <= 4 &&
        !/\d|@/.test(candidate) && !looksLikeProductOrVariant && !looksLikeQuestion &&
        !/^(hola|buenas|gracias|dale|ok|si|no|perfecto)$/i.test(normalizedCandidate)) {
      name = candidate
    }
  }
  // "soy de Lanús" no es un nombre.
  if (name) name = name.split(/\s+(?:de|del|y)\s+/i)[0]
  if (name && /^(de|del|un|una|el|la)(\s|$)/i.test(name)) name = null
  const invalidEmail = value.includes('@') && !email
  return { name, phone, email, invalidEmail }
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders })
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return json({ error: 'Endpoint is not configured' }, 503)
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  if (req.method === 'GET') {
    const url = new URL(req.url)
    const slug = url.searchParams.get('slug')?.trim().toLowerCase()
    const sessionId = url.searchParams.get('sessionId')?.trim() || ''
    if (!slug || slug.length > 100) return json({ error: 'Comercio no encontrado' }, 404)
    const { data, error } = await supabase.from('businesses').select('id,name').eq('slug', slug).maybeSingle()
    if (error) return json({ error: 'No se pudo cargar el comercio' }, 500)
    if (!data) return json({ error: 'Comercio no encontrado' }, 404)
    const { data: assistantSettings, error: assistantSettingsError } = await supabase.from('business_lupi_settings')
      .select('profile').eq('business_id', data.id).maybeSingle()
    if (assistantSettingsError) console.error('Assistant identity lookup failed:', assistantSettingsError.message)
    const assistantName = String(assistantSettings?.profile?.experience?.assistantLabel || assistantSettings?.profile?.assistant_name || 'FLOWY').trim().slice(0, 40) || 'FLOWY'
    const assistantWelcome = String(assistantSettings?.profile?.assistant_welcome || '').trim().slice(0, 300)
    const experience = assistantSettings?.profile?.experience && typeof assistantSettings.profile.experience === 'object' ? assistantSettings.profile.experience : null
    const businessCategory = String(assistantSettings?.profile?.business_category || '')
    let rooms: Array<Record<string, unknown>> = []
    if (businessCategory === 'restaurant') {
      const { data: roomRows, error: roomError } = await supabase.from('business_booking_resources')
        .select('name,capacity').eq('business_id', data.id).eq('resource_type', 'room').eq('is_active', true).order('name')
      if (roomError) console.error('Room lookup failed:', roomError.message)
      rooms = roomRows || []
    }
    let professionals: Array<Record<string, unknown>> = []
    if (businessCategory === 'hair' || businessCategory === 'appointments') {
      const { data: people, error: peopleError } = await supabase.from('business_booking_resources')
        .select('name').eq('business_id', data.id).eq('resource_type', 'person').eq('is_active', true).order('name')
      if (peopleError) console.error('Professional lookup failed:', peopleError.message)
      professionals = people || []
    }
    let showroomInventory: Array<Record<string, unknown>> = []
    if (experience?.template === 'showroom') {
      const { data: stockRows, error: stockError } = await supabase.from('business_inventory')
        .select('id,product_name,category,brand,model,color,size,price,quantity')
        .eq('business_id', data.id).gt('quantity', 0).order('product_name').limit(120)
      if (stockError) console.error('Showroom inventory lookup failed:', stockError.message)
      showroomInventory = (stockRows || []).map((row: Record<string, unknown>) => ({
        id: row.id, product_name: row.product_name, category: row.category, brand: row.brand,
        model: row.model, color: row.color, size: row.size, price: row.price, quantity: row.quantity,
      }))
    }
    if (uuidPattern.test(sessionId)) {
      const { data: context, error: contextError } = await supabase.rpc('get_public_chat_context', {
        p_slug: slug, p_session_id: sessionId, p_query: '',
      })
      if (contextError) {
        console.error('Public chat history lookup failed:', contextError.message)
        return json({ error: 'No pudimos recuperar la conversación.' }, 500)
      }
      const messages = Array.isArray(context?.messages) ? context.messages.map((item: {direction?: string; author?: string; body?: string; received_at?: string}) => ({
        text: item.body || '',
        time: item.received_at ? new Date(item.received_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '',
        direction: item.direction === 'inbound' ? 'visitor' : 'merchant',
        author: item.author || (item.direction === 'inbound' ? 'customer' : 'unknown'),
      })) : []
      return json({ businessName: data.name, assistantName, assistantWelcome, experience, businessCategory, rooms, professionals, showroomInventory, messages, humanTakeover: Boolean(context?.human_takeover) })
    }
    return json({ businessName: data.name, assistantName, assistantWelcome, experience, businessCategory, rooms, professionals, showroomInventory, messages: [] })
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
    if (!slug || slug.length > 100 || !uuidPattern.test(sessionId) || !message || message.length > 1800) return json({ error: 'No pudimos validar el mensaje.' }, 400)

  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = req.headers.get('cf-connecting-ip')?.trim() || forwarded || 'unknown'
  const ipHash = await hashIp(ip, serviceKey)
  // Read the previous turn before ingesting this one so a short reply like "Ana"
  // can be understood as the answer to the assistant's last contact question.
  const { data: previousContext } = await supabase.rpc('get_public_chat_context', {
    p_slug: slug, p_session_id: sessionId, p_query: '',
  })
  const previousMessages = Array.isArray(previousContext?.messages) ? previousContext.messages : []
  const contact = extractContact(message, previousMessages)
  const buyerSignals = extractBuyerSignals([...previousMessages, { direction: 'inbound', body: message }])

  const { data: ingested, error: ingestError } = await supabase.rpc('ingest_public_chat_message_with_contact', {
    p_slug: slug,
    p_session_id: sessionId,
    p_message: message,
    p_ip_hash: ipHash,
    p_name: contact.name,
    p_phone: contact.phone,
    p_email: contact.email,
  })
  if (ingestError) {
    console.error('Public chat ingestion failed:', ingestError.message)
    return json({ error: 'No pudimos guardar tu mensaje. Intentá nuevamente.' }, 500)
  }
  if (ingested?.status === 'not_found') return json({ error: 'No encontramos este comercio.' }, 404)
  if (ingested?.status === 'invalid') return json({ error: 'Revisá el mensaje e intentá nuevamente.' }, 400)
  if (ingested?.status === 'rate_limited') return json({ error: 'Recibimos muchos mensajes desde este dispositivo. Probá nuevamente en unos minutos.' }, 429)

  if (Object.keys(buyerSignals).length) {
    const { error: profileError } = await supabase.rpc('merge_public_buyer_profile', {
      p_slug: slug, p_session_id: sessionId, p_profile: buyerSignals,
    })
    if (profileError) console.error('Could not update buyer profile:', profileError.message)
  }

  const { data: context, error: contextError } = await supabase.rpc('get_public_chat_context', {
    p_slug: slug, p_session_id: sessionId, p_query: '',
  })

  // Fail closed: if we cannot verify the conversation state, never let the bot
  // send an automatic answer. The visitor message was already persisted.
  if (contextError) {
    console.error('Public chat context lookup failed; automatic reply suppressed:', contextError.message)
    return json({
      ok: true,
      conversationId: ingested?.conversation_id,
      reply: null,
      humanTakeover: Boolean(previousContext?.human_takeover),
      replySuppressed: true,
    })
  }

  if (!context?.business_id || !context?.conversation_id) {
    console.error('Public chat context is incomplete; automatic reply suppressed')
    return json({
      ok: true,
      conversationId: ingested?.conversation_id,
      reply: null,
      humanTakeover: Boolean(previousContext?.human_takeover),
      replySuppressed: true,
    })
  }

  // Limpia duplicados históricos de la bandeja: una misma pregunta y
  // categoría debe tener una sola fila abierta por comercio, aunque haya llegado
  // desde varias sesiones o antes de activar esta protección.
  const { data: openQuestions, error: openQuestionsError } = await supabase
    .from('business_answer_pairs')
    .select('id,question,category,status')
    .eq('business_id', context.business_id)
    .in('status', ['awaiting_human', 'needs_review'])
    .order('created_at', { ascending: true })
  if (openQuestionsError) {
    console.error('Could not inspect open questions for duplicates:', openQuestionsError.message)
  } else {
    const grouped = new Map<string, Array<{ id: string; status: string }>>()
    for (const row of openQuestions || []) {
      const key = `${row.category || 'general'}:${normalize(String(row.question || ''))}`
      grouped.set(key, [...(grouped.get(key) || []), { id: row.id, status: row.status }])
    }
    const duplicateIds: string[] = []
    for (const rows of grouped.values()) {
      // Nunca descartar una respuesta que el comercio ya escribió y espera aprobar.
      const answered = rows.filter((row) => row.status === 'needs_review')
      const unanswered = rows.filter((row) => row.status === 'awaiting_human')
      duplicateIds.push(...(answered.length ? unanswered : unanswered.slice(1)).map((row) => row.id))
    }
    if (duplicateIds.length) {
      const { error: cleanupError } = await supabase.from('business_answer_pairs')
        .update({ status: 'dismissed' }).in('id', duplicateIds)
      if (cleanupError) console.error('Could not clean historical duplicate questions:', cleanupError.message)
    }
  }

  // get_public_chat_context reads human_takeover from the same conversation
  // addressed by this session. Do not fall through to the bot after handoff.
  if (context.human_takeover) {
    // Keep collecting unanswered customer questions while the merchant is
    // handling the conversation. The next human reply can then be linked to
    // the most recent question instead of an older, unrelated one.
    if (isQuestion(message)) {
      const { error: pendingError } = await supabase.rpc('create_pending_chat_question', {
        p_slug: slug, p_session_id: sessionId, p_question: message, p_category: pairCategory(intentsOf(message)[0]),
      })
      if (pendingError) console.error('Could not register question during human takeover:', pendingError.message)
    }
    return json({
      ok: true,
      conversationId: context.conversation_id,
      reply: null,
      humanTakeover: true,
    })
  }
  const { data: business } = await supabase.from('businesses').select('id').eq('slug', slug).maybeSingle()
  const { data: settings, error: settingsError } = await supabase.from('business_lupi_settings')
    .select('profile,special_dates').eq('business_id', business?.id || context.business_id).maybeSingle()
  if (settingsError) console.error('Business configuration lookup failed:', settingsError.message)

  const { data: conversationStats } = await supabase.from('conversations')
    .select('customer_message_count')
    .eq('business_id', context.business_id)
    .eq('id', context.conversation_id)
    .maybeSingle()
  const customerMessageCount = Number(conversationStats?.customer_message_count) ||
    previousMessages.filter((item: { direction?: string }) => item.direction === 'inbound').length + 1
  const lastContactPromptIndex = previousMessages.reduce((last: number, item: { direction?: string; body?: string }, index: number) =>
    item.direction === 'outbound' && /decime tu nombre|dejame un telefono|dejame tu telefono|avisamos cuando/i.test(normalize(item.body || '')) ? index : last, -1)
  const inboundSinceContactPrompt = previousMessages.slice(lastContactPromptIndex + 1)
    .filter((item: { direction?: string }) => item.direction === 'inbound').length + 1
  const contactPromptDue = lastContactPromptIndex < 0 || inboundSinceContactPrompt >= 2
  const { data: inventoryRows, error: inventoryError } = await supabase.from('business_inventory')
    .select('id,product_name,category,brand,model,color,size,price,quantity')
    .eq('business_id', context.business_id)
    .limit(2000)
  if (inventoryError) console.error('Inventory lookup failed:', inventoryError.message)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
  const bookingReply = await handlePublicBooking({
    supabase,
    businessId: context.business_id,
    messages: Array.isArray(context.messages) ? context.messages : [],
    message,
    contact,
    today,
  })
  let result: Awaited<ReturnType<typeof decide>>
  if (bookingReply !== null) {
    result = { reply: bookingReply, pending: [], slots: {} }
  } else {
    result = await decide({

    message,
    messages: Array.isArray(context.messages) ? context.messages : [],
    facts: Array.isArray(context.knowledge) ? context.knowledge : [],
    inventory: Array.isArray(inventoryRows) ? inventoryRows : [],
    config: settings as Config,
    tone: String(context.chat_tone || 'cercano'),
    today: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()),
    search: async (query, category) => {
      const { data, error } = await supabase.rpc('search_approved_chat_answers', {
        p_business_id: context.business_id, p_query: query, p_category: pairCategory(category), p_limit: 5,
      })
      if (error) console.error('Approved answer search failed:', error.message)
      // La tabla solo admite algunas categorías; el resto se guarda como "general".
      return (data || []).map((row: { category?: string }) => ({ ...row, category: row.category === 'general' ? category : row.category }))
    },
    })
  }
  // Close politely when the buyer declines further help after a purchase request
  // has already been registered. Do not reopen contact capture or create new pending questions.
  const closingReply = postPurchaseClosingReply(message, previousMessages)
  if (closingReply) result = { ...result, reply: closingReply, pending: [], slots: {} }

  // When the buyer accepts a no-stock follow-up, enrich the profile with the
  // product context recovered from the conversation (the latest message may be only "Sí").
  // This records demand signals only; it never changes inventory or stock quantities.
  if (result.pending.some((item) => item.category === 'product')) {
    const slots = result.slots || {}
    const contextualSignals: Record<string, string[]> = {}
    if (slots.producto) contextualSignals.products = [slots.producto]
    if (slots.marca) contextualSignals.brands = [slots.marca]
    if (slots.talle) contextualSignals.sizes = [slots.talle]
    if (slots.colores?.length) contextualSignals.colors = slots.colores
    else if (slots.color) contextualSignals.colors = [slots.color]
    if (Object.keys(contextualSignals).length) {
      const { error: contextualProfileError } = await supabase.rpc('merge_public_buyer_profile', {
        p_slug: slug, p_session_id: sessionId, p_profile: contextualSignals,
      })
      if (contextualProfileError) console.error('Could not merge contextual buyer demand:', contextualProfileError.message)
    }
  }
  // Si FLOWY pudo resolver una pregunta con inventario, cerrar cualquier
  // pendiente antiguo idéntico que haya quedado abierto por versiones previas.
  // Solo se archivan filas sin respuesta del comercio (awaiting_human); nunca
  // se descartan respuestas que esperan aprobación (needs_review).
  if (!result.pending.length && result.reply && isQuestion(message)) {
    const questionKey = normalize(message)
    const { data: resolvedCandidates, error: resolvedLookupError } = await supabase
      .from('business_answer_pairs')
      .select('id,question,status')
      .eq('business_id', context.business_id)
      .eq('status', 'awaiting_human')
    if (resolvedLookupError) {
      console.error('Could not inspect resolved pending questions:', resolvedLookupError.message)
    } else {
      const resolvedIds = (resolvedCandidates || [])
        .filter((row: { id: string; question: string }) => normalize(String(row.question || '')) === questionKey)
        .map((row: { id: string }) => row.id)
      if (resolvedIds.length) {
        const { error: dismissError } = await supabase.from('business_answer_pairs')
          .update({ status: 'dismissed' }).in('id', resolvedIds)
        if (dismissError) console.error('Could not dismiss questions answered by inventory:', dismissError.message)
      }
    }
  }


  // A purchase request is created only after the customer has shared a usable
  // contact. It is a seller-facing request, never a confirmed order or a stock
  // deduction. Restaurant and appointment bookings continue through the agenda.
  const businessCategory = String(settings?.profile?.business_category || '')
  if (!bookingReply && ['retail', 'other'].includes(businessCategory) && ingested?.has_contact && ingested?.has_name) {
    // The context RPC may return a query-focused message window for the
    // latest email/phone turn. Preserve the earlier explicit purchase message
    // from the pre-ingestion conversation so contact capture does not erase it.
    const chatMessages = [
      ...(Array.isArray(previousMessages) ? previousMessages : []),
      { direction: 'inbound', body: message },
    ]
    const purchaseMessage = [...chatMessages].reverse().find((item: { direction?: string; body?: string }) =>
      item.direction === 'inbound' && /\b(quiero comprar|voy a comprar|me interesa comprar|quiero pedir|quiero hacer el pedido|como hago (?:el )?pedido|como puedo comprar|encargar)\b/.test(normalize(item.body || ''))
    )
    if (purchaseMessage) {
      const items = purchaseItemsFromMessages(chatMessages, Array.isArray(inventoryRows) ? inventoryRows : [], result.slots || {})
      if (items.length) {
        const { data: conversationRow, error: conversationLookupError } = await supabase.from('conversations')
          .select('id,customer_id,opportunity_id,channel')
          .eq('business_id', context.business_id).eq('id', context.conversation_id).maybeSingle()
        if (conversationLookupError) {
          console.error('Could not load purchase conversation:', conversationLookupError.message)
        } else if (conversationRow?.customer_id) {
          const source = conversationRow.channel === 'whatsapp' ? 'WhatsApp'
            : conversationRow.channel === 'instagram' ? 'Instagram'
              : conversationRow.channel === 'web' ? 'Chat web' : 'Otro'
          const itemLabel = (item: (typeof items)[number]) =>
            [item.product_name, item.brand, item.model, item.color, item.size ? 'talle ' + item.size : ''].filter(Boolean).join(' · ')
          const title = items.map(itemLabel).join(' + ').slice(0, 180)
          const marker = '[SOLICITUD DE COMPRA FLOWY]'
          const note = marker + '\n' + items.map((item) =>
            '- ' + itemLabel(item) + ' · Cantidad: ' + item.quantity +
            ' · Stock registrado: ' + (item.listed_stock == null ? 'sin coincidencia exacta' : item.listed_stock) +
            ' · Precio registrado: ' + (item.listed_price == null ? 'sin confirmar' : item.listed_price)
          ).join('\n') + '\nPendiente de verificación del comercio. No es una venta confirmada.'
          let opportunityId = conversationRow.opportunity_id as string | null
          if (opportunityId) {
            const { data: currentOpportunity, error: opportunityReadError } = await supabase.from('opportunities')
              .select('id,notes').eq('business_id', context.business_id).eq('id', opportunityId).maybeSingle()
            if (opportunityReadError) console.error('Could not inspect purchase opportunity:', opportunityReadError.message)
            const existingNotes = String(currentOpportunity?.notes || '')
            const mergedNotes = existingNotes.includes(marker) ? existingNotes : [existingNotes, note].filter(Boolean).join('\n\n')
            const { error: opportunityUpdateError } = await supabase.from('opportunities').update({
              title, source, notes: mergedNotes, updated_at: new Date().toISOString(),
            }).eq('business_id', context.business_id).eq('id', opportunityId)
            if (opportunityUpdateError) console.error('Could not enrich purchase opportunity:', opportunityUpdateError.message)
          } else {
            const { data: createdOpportunity, error: opportunityCreateError } = await supabase.from('opportunities')
              .insert({
                business_id: context.business_id, customer_id: conversationRow.customer_id,
                title, amount: 0, status: 'new', source, notes: note,
              }).select('id').single()
            if (opportunityCreateError) {
              console.error('Could not create purchase opportunity:', opportunityCreateError.message)
            } else {
              opportunityId = createdOpportunity.id
              const { error: linkError } = await supabase.from('conversations')
                .update({ opportunity_id: opportunityId })
                .eq('business_id', context.business_id).eq('id', context.conversation_id)
              if (linkError) console.error('Could not link purchase opportunity:', linkError.message)
            }
          }
          const preferredContactChannel = chatMessages.some((item: { direction?: string; body?: string }) =>
            item.direction === 'inbound' && /\b(?:por|preferentemente por|contactame por|contactar por)\s+(?:whatsapp|wsp|wpp)\b/i.test(item.body || '')
          ) ? 'whatsapp' : chatMessages.some((item: { direction?: string; body?: string }) =>
            item.direction === 'inbound' && /\b(?:por|preferentemente por)\s+(?:email|correo|mail)\b/i.test(item.body || '')
          ) ? 'email' : 'web'
          const requestKey = String(purchaseMessage.id || purchaseMessage.received_at || purchaseMessage.body || 'purchase').slice(0, 240)
          const { error: requestError } = await supabase.from('sales_requests').upsert({
            business_id: context.business_id,
            customer_id: conversationRow.customer_id,
            opportunity_id: opportunityId,
            conversation_id: context.conversation_id,
            request_key: context.conversation_id + ':' + requestKey,
            source,
            preferred_contact_channel: preferredContactChannel,
            status: 'received',
            items,
            stock_verified: false,
            currency: 'ARS',
            updated_at: new Date().toISOString(),
          }, { onConflict: 'business_id,request_key', ignoreDuplicates: true })
          if (requestError) console.error('Could not create commercial purchase request:', requestError.message)
        } else {
          console.error('Purchase request was not created because the conversation has no linked customer.')
        }
      }
    }
  }

  let reply = result.reply
  // Los datos de contacto nunca pisan la respuesta a una pregunta.
  const onlyContact = !bookingReply && Boolean(contact.name || contact.email || contact.phone) && !isQuestion(message) && !intentsOf(message).length
  if (ingested?.identity_conflict) {
    reply = 'El teléfono y el email parecen de registros distintos. ¿Cuál querés que usemos?'
  } else if (contact.invalidEmail && !ingested?.has_contact) {
    reply = 'Ese email parece estar incompleto. ¿Podés revisarlo o dejarme un teléfono para que podamos responderte?'
  } else if (onlyContact) {
    reply = !ingested?.has_name ? 'Perfecto, ya tengo tu contacto. ¿Me decís tu nombre?'
      : !ingested?.has_contact ? 'Gracias. ¿Me dejás un teléfono o email para responderte?'
      : '¡Gracias! Tu solicitud de compra quedó registrada. Un asesor revisará el stock y te contactará por WhatsApp para coordinar la compra. ¿Querés consultar algo más sobre el producto o el pedido?'
  } else {
    // The purchase-contact confirmation already asks for name and contact.
    // Do not append the generic restock/contact invitation to that reply.
    const isPurchaseContactCapture = /para que un asesor te contacte|para que un asesor se comunique/i.test(result.reply || '')
    // Pedir un dato de contacto por mensaje: si la respuesta ya solicita teléfono,
    // email o nombre, no agregar debajo una invitación que pida otro dato distinto.
    const isContactDataPrompt = /(?:a que numero|que numero|telefono|numero de whatsapp|email|correo|mail|decime tu nombre|me decis tu nombre|como te llamas|nombre y apellido)/i.test(normalize(result.reply || ''))
    const shouldInviteContact = !isPurchaseContactCapture && !isContactDataPrompt &&
      !ingested?.has_contact && contactPromptDue &&
      (result.pending.some((item) => item.category === 'product' || item.category === 'brands') || customerMessageCount % 2 === 0)
    if (!bookingReply && shouldInviteContact && !contact.name && !contact.email && !contact.phone) {
      const invitation = !ingested?.has_name
        ? 'Si querés, decime tu nombre y te avisamos cuando tengamos novedades.'
        : 'Si querés, dejame un teléfono o email y te avisamos cuando ingrese.'
      reply = reply ? `${reply}\n\n${invitation}` : invitation
    }
    for (const item of result.pending) {
      const category = pairCategory(item.category)
      const slots = result.slots || {}
      const productContext = [slots.producto, slots.marca ? 'marca ' + slots.marca : ''].filter(Boolean).join(' ')
      // Preserve the buyer's product/brand context when the missing detail arrives
      // in a short follow-up such as "talle 41". The merchant needs this context
      // to answer, and the approval trigger uses it to create the right variants.
      const pendingQuestion = slots.producto && ['product', 'pricing', 'brands'].includes(category)
        ? category === 'brands'
          ? '¿Qué marcas tienen disponibles de ' + slots.producto + '?'
          : category === 'pricing'
            ? '¿Qué precio tiene ' + productContext + '?'
            : '¿Qué disponibilidad tienen de ' + productContext + '?' +
              (slots.talle || slots.colores?.length || slots.color
                ? ' El comprador busca' + (slots.talle ? ' talle ' + slots.talle : '') +
                  (slots.talle && (slots.colores?.length || slots.color) ? ' y' : '') +
                  (slots.colores?.length ? ' colores ' + slots.colores.join(', ') : slots.color ? ' color ' + slots.color : '') + '.'
                : '')
        : message
      // No crear otra fila si esta misma consulta ya está esperando respuesta
      // o revisión. También compacta duplicados históricos exactos.
      const normalizePendingKey = (value: string) => normalize(value).replace(/\s+/g, ' ').trim()
      const { data: candidates, error: lookupError } = await supabase
        .from('business_answer_pairs')
        .select('id,status,question')
        .eq('business_id', context.business_id)
        .eq('category', category)
        .in('status', ['awaiting_human', 'needs_review'])
        .order('created_at', { ascending: true })
      const existing = (candidates || []).filter((row: { question: string }) =>
        normalizePendingKey(row.question || '') === normalizePendingKey(pendingQuestion))
      if (lookupError) {
        console.error('Could not check existing pending question:', lookupError.message)
      } else if (existing?.length) {
        const answered = existing.some((row: { status: string }) => row.status === 'needs_review')
        const duplicateIds = existing
          .filter((row: { id: string; status: string }, index: number) =>
            row.status === 'awaiting_human' && (answered || index > 0))
          .map((row: { id: string }) => row.id)
        if (duplicateIds.length) {
          const { error: cleanupError } = await supabase.from('business_answer_pairs')
            .update({ status: 'dismissed' }).in('id', duplicateIds)
          if (cleanupError) console.error('Could not collapse duplicate pending questions:', cleanupError.message)
        }
        continue
      }
      const { error } = await supabase.rpc('create_pending_chat_question', {
        p_slug: slug, p_session_id: sessionId, p_question: message,
        p_category: category, p_context_question: pendingQuestion,
      })
      if (error) console.error('Could not create pending question:', error.message)
    }
  }

  const { data: saved, error: saveError } = await supabase.rpc('save_public_chat_reply', {
    p_slug: slug, p_session_id: sessionId, p_reply: reply,
  })
  if (saveError || saved?.status !== 'saved') {
    console.error('Public chat reply persistence failed:', saveError?.message || 'Reply not saved')
    return json({ error: 'Tu mensaje quedó registrado, pero no pudimos preparar la respuesta.' }, 500)
  }
  return json({ ok: true, conversationId: ingested?.conversation_id, reply, replyParts: Array.isArray(saved?.reply_parts) ? saved.reply_parts : [reply] })
})
