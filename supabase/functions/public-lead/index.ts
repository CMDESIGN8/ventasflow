// FLOWY · Public web chat with conversation context and confirmed business memory.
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
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function normalize(value: string) {
  return value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\b(?:negors|negrosr|nergros|nergos)\b/g, 'negros').replace(/\b(?:envioss?|enviio|envioo)\b/g, 'envio').replace(/\b(?:trasferencia|tranferencia)\b/g, 'transferencia').replace(/\b(?:targeta|tarjetta)\b/g, 'tarjeta').replace(/\befetivo\b/g, 'efectivo').replace(/\b(?:presio|prezio|precios)\b/g, 'precio').replace(/\b(?:orario|horaro)\b/g, 'horario').replace(/\s+/g, ' ').trim()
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
  const waitingForName = /dec[ií]s tu nombre|me dec[ií]s tu nombre|c[oó]mo te llam[aá]s|tu nombre|con quien tengo el gusto/i.test(normalize(lastAssistant))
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
  return { name, phone, email }
}
function productMention(value: string) {
  const text = normalize(value)
  const match = text.match(/\b(zapatos?|zapatillas?|zapas|remeras?|camisetas?|musculosas?|shorts?|medias?|botines?|pantalones?|buzos?|camperas?|mochilas?|gorras?|productos?|servicios?)\b(?:\s+(?:blancas?|blancos?|negras?|negros?|azules?|rojas?|verdes?|grises?|deportivas?|deportivos?|urbanas?|urbanos?)){0,3}/)
  if (!match) return ''
  return match[0].replace(/\b(productos?|servicios?)\b/g, '').trim()
}
function findProductContext(input: string, messages: Array<{direction?: string; body?: string}> = []) {
  const direct = productMention(input)
  if (direct && !['producto', 'productos', 'servicio', 'servicios'].includes(direct)) return direct
  const normalizedInput = normalize(input)
  const variantOnly = /\b(blancos?|blancas?|negros?|negras?|azules?|rojos?|rojas?|verdes?|grises?)\b/.test(normalizedInput)
  if (variantOnly) {
    for (const message of [...messages].reverse()) {
      if (message.direction !== 'inbound' || !message.body) continue
      const previousProduct = productMention(message.body)
      if (!previousProduct || ['producto', 'productos', 'servicio', 'servicios'].includes(previousProduct)) continue
      const base = previousProduct.replace(/\b(blancos?|blancas?|negros?|negras?|azules?|rojos?|rojas?|verdes?|grises?)\b/g, '').trim()
      const variant = normalizedInput.match(/\b(blancos?|blancas?|negros?|negras?|azules?|rojos?|rojas?|verdes?|grises?)\b/)?.[1]
      if (base && variant) return base + ' ' + variant
    }
  }
  for (const message of [...messages].reverse()) {
    if (message.direction !== 'inbound' || !message.body) continue
    const found = productMention(message.body)
    if (found && !['producto', 'productos', 'servicio', 'servicios'].includes(found)) return found
  }
  return ''
}
function findKnowledge(query: string, _messages: Array<{direction?: string; body?: string}> = [], facts: Array<Record<string, string>> = []) {
  const current = normalize(query)
    .replace(/\b(envios|envian|entregan|entrega|delivery|despachan|mandan|mandar)\b/g, 'envio')
    .replace(/\b(pagos|pagar|tarjeta|transferencia|cuotas|mercadopago)\b/g, 'pago')
    .replace(/\b(abren|abierto|atienden|atencion|hora)\b/g, 'horario')
    .replace(/\b(precios|cuesta|sale|valor|vale|presupuesto)\b/g, 'precio');
  const intent = detectIntent(query);
  const category = intent === 'general' ? null : intent;
  const aliasGroups = [
    ['envio','envios','envian','entrega','entregan','delivery','despacho','despachan','mandan','mandar','retiro'],
    ['pago','pagos','pagar','tarjeta','transferencia','efectivo','cuotas','mercadopago','mercado'],
    ['horario','horarios','abren','abierto','atienden','atencion','hora','horas'],
    ['precio','precios','cuanto','cuesta','cuestan','sale','salen','valor','vale','presupuesto'],
    ['stock','disponible','disponibilidad','talle','talles','color','colores','modelo','modelos'],
  ];
  const queryWords = [...new Set(current.split(' ').filter(word => word.length >= 3))];
  const expanded = new Set(queryWords);
  for (const group of aliasGroups) if (group.some(word => queryWords.includes(word))) group.forEach(word => expanded.add(word));
  const variantGroups: Record<string,string[]> = {
    white:['blanco','blanca','blancos','blancas'],
    black:['negro','negra','negros','negras','nergos','nergros'],
    blue:['azul','azules'], red:['rojo','roja','rojos','rojas'],
    green:['verde','verdes'], grey:['gris','grises'],
  };
  const requestedVariant = Object.entries(variantGroups).find(([,variants])=>variants.some(word=>expanded.has(word)))?.[0]||null;
  const productWords = [...new Set([...expanded].filter(word=>/^(zapato|zapatos|zapatilla|zapatillas|zapa|zapas|remera|remeras|camiseta|camisetas|musculosa|musculosas|short|shorts|media|medias|botin|botines|pantalon|pantalones|buzo|buzos|campera|camperas|mochila|mochilas|gorra|gorras)$/.test(word)).map(word => canonicalProduct(word)))];

  const ranked = facts.map(fact => {
    const haystack = canonicalProduct([fact.title,fact.content,fact.normalized_key,fact.category].join(' '));
    const candidateWords = new Set(haystack.split(' '));
    const candidateVariant = Object.entries(variantGroups).find(([,variants])=>variants.some(word=>candidateWords.has(word)))?.[0]||null;
    if (requestedVariant && candidateVariant !== requestedVariant) return {fact,score:-1};
    if (category && fact.category !== category && fact.category !== 'faq') return {fact,score:-1};
    if (productWords.length && !productWords.some(word=>candidateWords.has(word))) return {fact,score:-1};
    const matched = [...expanded].filter(word=>candidateWords.has(word)).length;
    const categoryBoost = category && fact.category === category ? 3 : 0;
    const variantBoost = requestedVariant && candidateVariant === requestedVariant ? 4 : 0;
    return {fact,score:matched+categoryBoost+variantBoost};
  }).filter(item=>item.score >= (category ? 4 : 2)).sort((a,b)=>b.score-a.score);
  return ranked[0]?.fact || null;
}
function detectIntent(value: string): 'shipping'|'payments'|'hours'|'pricing'|'product'|'general' {
  const text = normalize(value)
    .replace(/\b(envioss?|enviio|envioo)\b/g, 'envio')
    .replace(/\b(prezio|presio|presioos)\b/g, 'precio')
    .replace(/\b(pagosss?|pgao)\b/g, 'pago')
    .replace(/\b(horaro|orario)\b/g, 'horario')
  if (/\b(precio|precios|cuesta|cuestan|sale|salen|valor|vale|presupuesto)\b/.test(text) || /\bcuanto (?:sale|cuesta|vale)\b/.test(text)) return 'pricing'
  if (/\b(envio|envios|delivery|entrega|domicilio|despacho|retirar|retiro|localidad|zona)\b/.test(text)) return 'shipping'
  if (/\b(pago|pagar|tarjeta|transferencia|efectivo|cuotas|mercado pago|uala|debito|credito)\b/.test(text)) return 'payments'
  if (/\b(horario|abren|abierto|cierran|atienden|hora|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(text)) return 'hours'
  if (/\b(precio|precios|cuesta|cuestan|sale|salen|valor|vale|presupuesto)\b/.test(text) || /\bcuanto (?:sale|cuesta|vale)\b/.test(text)) return 'pricing'
  if (productMention(text) || /\b(stock|disponible|disponibilidad|talle|color|modelo|producto)\b/.test(text)) return 'product'
  return 'general'
}
function isCustomerQuestion(value: string) {
  const text = normalize(value)
  const intent = detectIntent(value)
  if (intent === 'general') return false
  return /[?¿]/.test(value) || /\b(hacen|hace|tienen|tenes|tienes|envian|mandan|cuanto|como|donde|cuando|cual|hay|se puede|pueden|aceptan|trabajan|venden|ofrecen)\b/.test(text)
}
function hasVariantMismatch(query: string, candidate: string) {
  const groups = [
    ['blanco','blanca','blancos','blancas'],
    ['negro','negra','negros','negras','nergos','nergros'],
    ['azul','azules'],['rojo','roja','rojos','rojas'],
    ['verde','verdes'],['gris','grises'],
  ]
  const q = normalize(query), c = normalize(candidate)
  const qVariant = groups.find(group => group.some(word => new RegExp('\\b'+word+'\\b').test(q)))
  const cVariant = groups.find(group => group.some(word => new RegExp('\\b'+word+'\\b').test(c)))
  return Boolean(qVariant && (!cVariant || qVariant !== cVariant))
}
function canonicalProduct(value: string) {
  return normalize(value)
    .replace(/\\bcamisetas?\\b/g, 'camiseta')
    .replace(/\\bremeras?\\b/g, 'remera')
    .replace(/\\bmusculosas?\\b/g, 'musculosa')
    .replace(/\\bshorts?\\b/g, 'short')
    .replace(/\\bmedias?\\b/g, 'media')
    .replace(/\\bbotines?\\b/g, 'botin')
    .replace(/\\bzapatillas?\\b/g, 'zapatilla')
    .replace(/\\bzapatos?\\b/g, 'zapato')
    .replace(/\\bzapas?\\b/g, 'zapa')
    .replace(/\\bpantalones?\\b/g, 'pantalon')
    .replace(/\\bbuzos?\\b/g, 'buzo')
    .replace(/\\bcamperas?\\b/g, 'campera')
    .replace(/\\bmochilas?\\b/g, 'mochila')
    .replace(/\\bgorras?\\b/g, 'gorra')
}
function hasProductMismatch(query: string, candidate: string) {
  const requested = productMention(query)
  const stored = productMention(candidate)
  return Boolean(requested && stored && canonicalProduct(requested) !== canonicalProduct(stored))
}
function compactConfiguredReply(input: string, field: string, raw: string) {
  const text = normalize(input)
  const content = String(raw || '').replace(/\r/g, '').trim()
  if (!content) return ''
  const lines = content.split(/\n+/).map(line => line.trim()).filter(Boolean)
  const bullets = lines.filter(line => /^[-•*]/.test(line)).map(line => line.replace(/^[-•*]\s*/, '').replace(/[.;]$/, '').trim()).filter(Boolean)
  const plain = lines.filter(line => !/^[-•*]/.test(line))
  const firstSentence = (value: string) => value.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim() || value.trim()
  const shortList = (items: string[]) => {
    const selected = items.slice(0, 4)
    return selected.length > 1 ? selected.slice(0, -1).join(', ') + ' y ' + selected[selected.length - 1] : selected[0] || ''
  }

  if (field === 'payments') {
    const methods = bullets.length ? shortList(bullets) : ''
    const source = methods || firstSentence(content)
    const methodText = source.replace(/^medios de pago (?:de referencia|disponibles):?\s*/i, '').replace(/^lupi store utiliza medios de pago digitales para facilitar las compras online\.?\s*/i, '').replace(/^[-•*]\s*/, '').trim()
    const extras: string[] = []
    if (/cuotas|promociones|descuentos/i.test(content)) extras.push('Las cuotas y promos dependen de las condiciones vigentes')
    if (/pedido.{0,55}confirmad[oa]|confirmad[oa].{0,55}acredit/i.test(content)) extras.push('el pedido se confirma al acreditarse el pago')
    const cleanMethods = methodText.replace(/[.;]$/, '')
    return [cleanMethods ? 'Podés pagar con ' + cleanMethods.toLowerCase() + '.' : 'Podés consultar por transferencia, Mercado Pago y tarjetas.', ...extras].join(' ').slice(0, 175)
  }

  if (field === 'shipping') {
    const hasHome = /domicilio/i.test(content)
    const hasPickup = /sucursal|punto de retiro|retirar/i.test(content)
    const prep = content.match(/preparaci[oó]n.{0,90}(?:h[aá]biles|d[ií]as)/i)?.[0]
    const details = [
      hasHome ? 'Hacemos envíos a domicilio' : 'Tenemos opciones de envío',
      hasPickup ? 'según disponibilidad, también a sucursal o punto de retiro' : '',
      prep ? prep.replace(/[.;]$/, '').toLowerCase() : '',
      /costo.{0,80}(?:localidad|ubicaci[oó]n)|depende.{0,60}localidad/i.test(content) ? 'El costo depende de tu localidad' : '',
    ].filter(Boolean)
    let reply = details.join('. ')
    if (/(cu[aá]nto cuesta|costo|cu[aá]ndo llega|demora|llega)/.test(text)) reply += '. ¿A qué localidad sería?'
    return (reply.endsWith('.') || reply.endsWith('?') ? reply : reply + '.').slice(0, 175)
  }

  if (field === 'description') {
    const clean = content.replace(/\s+/g, ' ')
    const sentence = firstSentence(clean)
    const normalized = sentence.replace(/^lupi store es una tienda online especializada en/i, 'Somos una tienda online especializada en').replace(/^lupi store es/i, 'Somos').trim()
    return normalized || 'Somos una tienda online especializada en futsal, indumentaria deportiva y equipamiento para entrenamiento.'
  }

  if (field === 'products_services') {
    if (bullets.length) {
      const list = shortList(bullets)
      return list ? ('Tenemos ' + list.charAt(0).toLowerCase() + list.slice(1) + '.').slice(0, 175) : ''
    }
    const clean = content.replace(/^lupi store comercializa/i, 'Tenemos').replace(/^comercializamos/i, 'Tenemos').replace(/\s+/g, ' ')
    return firstSentence(clean).slice(0, 175)
  }

  if (field === 'hours') {
    if (/24 horas|24 hs|todo el d[ií]a/i.test(content) && /todos los d[ií]as/i.test(content)) return 'Somos una tienda online y podés escribirnos por nuestros canales digitales las 24 horas, todos los días.'
    return firstSentence(content).slice(0, 175)
  }

  if (field === 'policies') {
    const sentence = firstSentence(content)
    return sentence.length <= 175 ? sentence : 'Tenemos condiciones de cambios y devoluciones. Si me contás tu caso, te orientamos.'
  }

  if (field === 'location') {
    const sentence = firstSentence(content)
    return sentence.length <= 175 ? sentence : 'Trabajamos en distintas localidades. Decime de dónde nos escribís y te confirmo la cobertura.'
  }

  const clean = [...plain, ...bullets].join(' ').replace(/\s+/g, ' ').trim()
  const sentence = firstSentence(clean)
  return sentence.length <= 175 ? sentence : sentence.slice(0, 171).replace(/\s+\S*$/, '') + '…'
}

function buildConfiguredBusinessReply(input: string, config: Record<string, unknown> | null) {
  if (!config) return ''
  const profile = config.profile && typeof config.profile === 'object' ? config.profile as Record<string, string> : {}
  const specialDates = Array.isArray(config.special_dates) ? config.special_dates as Array<{title?: string; start_date?: string; end_date?: string; details?: string}> : []
  const text = normalize(input)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const relevantDate = specialDates.find(item => {
    if (!item.start_date || !item.end_date || !item.details) return false
    const activeToday = item.start_date <= today && item.end_date >= today
    const namedByCustomer = item.title ? text.includes(normalize(item.title)) : false
    return activeToday || namedByCustomer
  })
  const asksAboutSchedule = /\b(horario|abren|abierto|abierta|abren|cierran|cerrado|cerrada|atienden|atencion|feriado|feriados|festivo|festivos|navidad|ano nuevo|hoy|manana)\b/.test(text)
  if (relevantDate && (asksAboutSchedule || (relevantDate.title && text.includes(normalize(relevantDate.title))))) {
    return compactConfiguredReply(input, 'special_dates', String(relevantDate.details).trim())
  }
  const fields: Array<[string, RegExp]> = [
    ['hours', /\b(horario|abren|abierto|abierta|cierran|cerrado|cerrada|atienden|atencion)\b/],
    ['shipping', /\b(envio|envios|envian|delivery|domicilio|entrega|retirar|retiro)\b/],
    ['payments', /\b(pago|pagar|tarjeta|transferencia|efectivo|cuotas|mercado pago)\b/],
    ['policies', /\b(cambio|cambios|devolucion|devoluciones|garantia|garantía|politica|politicas)\b/],
    ['location', /\b(direccion|ubicacion|donde|localidad|zona|sucursal)\b/],
    ['products_services', /\b(producto|productos|servicio|servicios|venden|ofrecen|trabajan|catalogo)\b/],
    ['description', /\b(negocio|comercio|local|quienes son|a que se dedican)\b/],
  ]
  const matched = fields.find(([key, pattern]) => profile[key]?.trim() && pattern.test(text))
  return matched ? compactConfiguredReply(input, matched[0], String(profile[matched[0]]).trim()) : ''
}

function buildContextualReply(input: string, messages: Array<{direction?: string; body?: string}> = [], facts: Array<Record<string, string>> = [], approvedAnswer = '') {
  const text = normalize(input)
  const product = findProductContext(input, messages)
  const knowledge = findKnowledge(product || input, messages, facts)
  const has = (...terms: string[]) => terms.some((term) => text.includes(term))
  if (/^(hola|holi|buen dia|buenas|buenas tardes|buenas noches|que tal|como estas|como andas|todo bien|hey|hello)$/.test(text)) {
    return product ? '¡Hola de nuevo! 😊 Seguimos con ' + product + '. ¿Qué querías saber?' : '¡Hola! 😊 ¿Qué estás buscando? Contame y vemos cómo ayudarte.'
  }
  if (/^(gracias|muchas gracias|genial gracias|dale gracias)$/.test(text)) return '¡De nada! 😊 Cuando quieras, seguimos.'
  if (knowledge?.content) return compactConfiguredReply(input, 'knowledge', String(knowledge.content).trim().replace(/^sí,\s*te cuento:\s*/i, ''))
  if (approvedAnswer) return compactConfiguredReply(input, 'approved', approvedAnswer.trim().replace(/^sí,\s*te cuento:\s*/i, ''))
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
    const url = new URL(req.url)
    const slug = url.searchParams.get('slug')?.trim().toLowerCase()
    const sessionId = url.searchParams.get('sessionId')?.trim() || ''
    if (!slug || slug.length > 100) return json({ error: 'Comercio no encontrado' }, 404)
    const { data, error } = await supabase.from('businesses').select('name').eq('slug', slug).maybeSingle()
    if (error) return json({ error: 'No se pudo cargar el comercio' }, 500)
    if (!data) return json({ error: 'Comercio no encontrado' }, 404)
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
      return json({ businessName: data.name, messages, humanTakeover: Boolean(context?.human_takeover) })
    }
    return json({ businessName: data.name, messages: [] })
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
    p_slug: slug, p_session_id: sessionId, p_query: message,
  })
  const previousMessages = Array.isArray(previousContext?.messages) ? previousContext.messages : []
  const contact = extractContact(message, previousMessages)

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

  const { data: context, error: contextError } = await supabase.rpc('get_public_chat_context', {
    p_slug: slug, p_session_id: sessionId, p_query: message,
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

  // get_public_chat_context reads human_takeover from the same conversation
  // addressed by this session. Do not fall through to the bot after handoff.
  if (context.human_takeover) {
    // Keep collecting unanswered customer questions while the merchant is
    // handling the conversation. The next human reply can then be linked to
    // the most recent question instead of an older, unrelated one.
    if (isCustomerQuestion(message)) {
      const { error: pendingError } = await supabase.rpc('create_pending_chat_question', {
        p_slug: slug, p_session_id: sessionId, p_question: message, p_category: detectIntent(message),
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
  const currentMessages = Array.isArray(context?.messages) ? context.messages : []
  const customerHistory = Array.isArray(context?.customer_history) ? context.customer_history : currentMessages
  const conversationMessages = currentMessages
  const hasPreviousCustomerHistory = customerHistory.length > currentMessages.length
  const intent = detectIntent(message)
  const businessFacts = Array.isArray(context?.knowledge) ? context.knowledge : []
  const productContext = findProductContext(message, conversationMessages)
  const matchedBusinessFact = findKnowledge(productContext || message, conversationMessages, businessFacts)
  let approvedAnswer = ''
  let compositeReply = ''
  let compositeMissing: string[] = []

  // A single customer message can contain multiple independent questions
  // (for example, price + sizes). Search each intent separately so the
  // strongest intent does not hide the other confirmed facts.
  const normalizedForComposite = normalize(message)
  const asksPrice = /\\b(precio|precios|cuanto|cuesta|cuestan|sale|salen|valor|vale)\\b/.test(normalizedForComposite)
  const asksProductDetails = /\\b(talle|talles|stock|disponible|disponibilidad|modelo|modelos|color|colores)\\b/.test(normalizedForComposite)
  const compositeRequests: Array<{ category: 'pricing' | 'product'; query: string; label: string }> = []
  if (productContext && asksPrice && asksProductDetails) {
    compositeRequests.push({ category: 'pricing', query: productContext + ' precio', label: 'precio' })
    compositeRequests.push({ category: 'product', query: productContext + ' talles disponibilidad', label: 'talles y disponibilidad' })
  }

  if (compositeRequests.length >= 2) {
    const confirmedReplies: string[] = []
    for (const request of compositeRequests) {
      let answer = ''
      const fact = findKnowledge(request.query, conversationMessages, businessFacts)
      if (fact?.content) answer = String(fact.content).trim()
      if (!answer && context?.business_id) {
        const { data: answers, error: answerError } = await supabase.rpc('search_approved_chat_answers', {
          p_business_id: context.business_id, p_query: request.query, p_category: request.category, p_limit: 5,
        })
        if (answerError) console.error('Composite approved answer search failed:', request.category, answerError.message)
        const best = Array.isArray(answers) ? answers.find((item: {score?: number; question?: string; answer?: string; category?: string}) =>
          Number(item.score || 0) >= 0.48 && item.answer && item.category === request.category &&
          !hasVariantMismatch(request.query, (item.question || '') + ' ' + (item.answer || '')) &&
          !hasProductMismatch(productContext, item.question || '')
        ) : null
        if (best) answer = String(best.answer)
      }
      if (answer) confirmedReplies.push(compactConfiguredReply(request.query, 'knowledge', answer.replace(/^sí,\\s*te cuento:\\s*/i, '')))
      else compositeMissing.push(request.label)
    }
    if (confirmedReplies.length) {
      compositeReply = confirmedReplies.join(' ')
      if (compositeMissing.length) {
        compositeReply += ' Sobre ' + compositeMissing.join(' y ') + ', todavía no tengo ese dato confirmado.'
      }
    }
  }

  if (!compositeReply && context?.business_id) {
    const { data: answers, error: answerError } = await supabase.rpc('search_approved_chat_answers', {
      p_business_id: context.business_id, p_query: message, p_category: intent, p_limit: 5,
    })
    if (answerError) console.error('Approved answer search failed:', answerError.message)
    const best = Array.isArray(answers) ? answers.find((item: {score?: number; question?: string; answer?: string; category?: string}) =>
      Number(item.score || 0) >= 0.48 && item.answer && item.category === intent && !hasVariantMismatch(message, (item.question || '') + ' ' + (item.answer || '')) && !hasProductMismatch(message, item.question || '')
    ) : null
    if (best) approvedAnswer = String(best.answer)
  }
  let reply = compositeReply || buildContextualReply(
    message,
    conversationMessages,
    businessFacts,
    approvedAnswer,
  )
  // The merchant's current setup is the primary source for business operations.
  // Read it for each incoming turn so edits and temporary exceptions take effect immediately.
  // Resolve the business from the public slug instead of relying on the RPC context.
  // Some context payloads may omit business_id; the slug is already the public-chat tenant key.
  const { data: lupiBusiness, error: lupiBusinessError } = await supabase
    .from('businesses')
    .select('id')
    .eq('slug', slug)
    .maybeSingle()
  if (lupiBusinessError) {
    console.error('FLOWY business lookup failed:', lupiBusinessError.message)
  }
  let lupiSettings: { profile?: Record<string, unknown>; special_dates?: unknown[] } | null = null
  if (lupiBusiness?.id) {
    const { data, error } = await supabase
      .from('business_lupi_settings')
      .select('profile,special_dates')
      .eq('business_id', lupiBusiness.id)
      .maybeSingle()
    if (error) {
      console.error('FLOWY business configuration lookup failed:', {
        businessId: lupiBusiness.id,
        message: error.message,
      })
    } else {
      lupiSettings = data as typeof lupiSettings
    }
  } else {
    console.error('FLOWY business configuration skipped: no business id resolved for public slug', slug)
  }
  const configuredReply = buildConfiguredBusinessReply(message, lupiSettings as Record<string, unknown> | null)
  if (configuredReply) {
    reply = configuredReply
    console.log('FLOWY configured reply matched:', {
      businessId: lupiBusiness?.id,
      field: ['hours', 'shipping', 'payments', 'policies', 'location', 'products_services', 'description']
        .find((key) => Boolean(lupiSettings?.profile?.[key])),
    })
  }

  const normalizedMessage = normalize(message)
  const isGreetingOrThanks = /^(hola|holi|buen dia|buenas|buenas tardes|buenas noches|que tal|como estas|como andas|todo bien|hey|hello|gracias|muchas gracias|genial gracias|dale gracias|un gusto)$/.test(normalizedMessage)
  if (ingested?.identity_conflict) {
    reply = 'Veo que el teléfono y el email podrían corresponder a registros distintos. Para no mezclar consultas, ¿me confirmás cuál de esos datos querés usar para identificarte?'
  } else if (ingested?.identified && (contact.email || contact.phone)) {
    const rememberedProduct = findProductContext(message, customerHistory)
    if (hasPreviousCustomerHistory && rememberedProduct) {
      reply = '¡Qué bueno tenerte de nuevo! 😊 Ya te asocié con tu consulta anterior por ' + rememberedProduct + '. ¿Seguimos con eso?'
    } else if (rememberedProduct) {
      reply = '¡Perfecto! Ya quedó asociada tu consulta por ' + rememberedProduct + ' a tus datos. ¿Querés que avancemos con el talle, modelo o disponibilidad?'
    } else if (hasPreviousCustomerHistory) {
      reply = '¡Qué bueno tenerte de nuevo! 😊 Ya recuperé el contexto de tu consulta anterior. ¿Querés continuar con eso o consultar algo nuevo?'
    } else {
      reply = '¡Perfecto! Ya asocié esta consulta a tus datos. 😊 ¿Qué estás buscando hoy?'
    }
  } else if (ingested?.identified && contact.name) {
    const rememberedProduct = findProductContext(message, conversationMessages)
    reply = rememberedProduct
      ? '¡Gracias, ' + contact.name + '! 😊 Ya dejé asociada tu consulta por ' + rememberedProduct + '. ¿Qué más te gustaría saber?'
      : '¡Gracias, ' + contact.name + '! 😊 Ya dejé tu consulta asociada a tus datos.'
  } else if (ingested?.has_name && !ingested?.has_contact) {
    const displayName = contact.name || String(ingested?.customer_name || '')
    reply = '¡Gracias' + (displayName ? ', ' + displayName : '') + '! 😊 Para que puedan responderte, ¿preferís dejar un teléfono o un email de contacto?'
  } else if (ingested?.has_contact && !ingested?.has_name) {
    reply = 'Perfecto, ya tengo un medio para contactarte. 😊 ¿Me decís tu nombre así dejamos la consulta a tu nombre?'
  } else if (contact.name) {
    reply = '¡Gracias, ' + contact.name + '! 😊 Para que puedan responderte, ¿preferís dejar un teléfono o un email de contacto?'
  } else if (contact.email || contact.phone) {
    reply = 'Perfecto, ya tengo un medio para contactarte. 😊 ¿Me decís tu nombre así dejamos la consulta a tu nombre?'
  } else if (!isGreetingOrThanks) {
    const alreadyIdentified = Boolean(ingested?.identified || (ingested?.has_name && ingested?.has_contact))
    const alreadyAskedForName = /dec[ií]s tu nombre|me dec[ií]s tu nombre|c[oó]mo te llam[aá]s|tu nombre|con quien tengo el gusto/i.test(
      normalize([...conversationMessages].reverse().find((item: {direction?: string; body?: string}) => item.direction === 'outbound')?.body || '')
    )
    const inboundTurns = conversationMessages.filter((item: {direction?: string}) => item.direction === 'inbound').length
    if (!configuredReply && !compositeReply && !approvedAnswer && !matchedBusinessFact && !ingested?.identity_conflict) {
      const { error: pendingError } = await supabase.rpc('create_pending_chat_question', {
        p_slug: slug, p_session_id: sessionId, p_question: message, p_category: intent,
      })
      if (pendingError) console.error('Could not create pending chat question:', pendingError.message)
      reply = 'No tengo ese dato confirmado ahora mismo y prefiero no inventarte una respuesta. Ya dejé tu consulta pendiente para que alguien del local te responda por acá. 😊'
    } else if (compositeMissing.length && compositeReply && !ingested?.identity_conflict) {
      const missingQuestion = productContext + ' - consulta sobre ' + compositeMissing.join(' y ')
      const { error: pendingError } = await supabase.rpc('create_pending_chat_question', {
        p_slug: slug, p_session_id: sessionId, p_question: missingQuestion, p_category: compositeMissing.includes('precio') ? 'pricing' : 'product',
      })
      if (pendingError) console.error('Could not create partial composite pending question:', pendingError.message)
    }
    if (!configuredReply && !approvedAnswer && !matchedBusinessFact && !alreadyIdentified && !ingested?.has_name && !alreadyAskedForName && inboundTurns >= 4) {
      reply += ' Y si te parece, ¿me decís tu nombre para que podamos seguir la consulta?'
    }
  }

  const chatTone = String(context?.chat_tone || 'cercano')
  if (chatTone === 'formal') {
    reply = reply.replace(/😊|🙂/g, '').replace(/Dale,/g, 'Claro,').replace(/¿Querés/g, '¿Desea').replace(/¿Qué estás buscando hoy\?/g, '¿Qué producto o servicio está buscando?').replace(/te cuento:/gi, 'le cuento:')
  } else if (chatTone === 'directo') {
    reply = reply.replace(/😊|🙂/g, '').replace(/Te sigo/g, 'Entiendo').replace(/Dale,/g, 'Claro,').trim()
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
