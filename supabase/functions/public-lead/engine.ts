// Motor de decisión sin IA externa: entender → buscar → decidir → redactar.
export type Msg = { direction?: string; body?: string }
export type Fact = { category?: string; title?: string; content?: string }
export type Config = { profile?: Record<string, unknown>; special_dates?: unknown[] } | null
export type Search = (query: string, category: string) => Promise<Array<{ score?: number; question?: string; answer?: string; category?: string }>>
export type Slots = { producto?: string; color?: string; colores?: string[]; talle?: string; zona?: string; marca?: string; modelo?: string }

export function normalize(value: string) {
  return value.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(trasferencia|tranferencia)\b/g, 'transferencia').replace(/\b(targeta|tarjetta)\b/g, 'tarjeta')
    .replace(/\b(enviio|envioo|envioss)\b/g, 'envio').replace(/\b(presio|prezio)\b/g, 'precio')
    .replace(/\b(orario|horaro)\b/g, 'horario').replace(/\b(nergos|nergros|negors)\b/g, 'negros').replace(/\s+/g, ' ').trim()
}

const INTENTS: Array<[string, RegExp]> = [
  ['brands', /\b(marcas?|fabricantes?)\b/],
  ['pricing', /\b(precios?|cuesta|cuestan|sale|salen|valor|vale|presupuesto)\b/],
  ['purchase', /\b(comprar|compra|pedido|pedir|encargar)\b/],
  ['product', /\b(stock|disponible|disponibilidad|talles?|modelos?|color(es)?|alternativas?|opciones|mostrame|mostrarme)\b/],
  ['shipping', /\b(envios?|envian|mandan|llegan|delivery|domicilio|entregan?|despachan|retiro|retirar)\b/],
  ['payments', /\b(pagos?|pagar|tarjetas?|transferencia|efectivo|cuotas|mercado ?pago|debito|credito|uala)\b/],
  ['hours', /\b(horarios?|abren|abierto|cierran|cerrado|atienden|feriados?)\b/],
  ['policies', /\b(cambios?|devolucion(es)?|garantia)\b/],
  ['location', /\b(direccion|ubicacion|donde estan|sucursal)\b/],
  ['products_services', /\b(venden|ofrecen|catalogo|servicios)\b/],
  ['description', /\b(quienes son|a que se dedican|que es (este|el) (local|negocio))\b/],
]
export function intentsOf(value: string) {
  const text = normalize(value)
  const found = INTENTS.filter(([, re]) => re.test(text)).map(([name]) => name)
  // Una consulta por marcas ya cubre "qué marcas tienen disponibles"; no confundirla con talles/stock.
  if (found.includes('brands') && !/\b(stock|talles?|modelos?|colores?)\b/.test(text)) return found.filter((name) => name !== 'product')
  // "¿Tenés botines negros?" es una consulta de stock.
  if (!found.length && /\b(tienen|tenes|hay)\b/.test(text) && PRODUCT.test(text)) found.push('product')
  return found
}
const PRODUCT = /\b(botin(es)?|zapatillas?|zapas|zapatos?|remeras?|camisetas?|musculosas?|shorts?|medias?|pantalon(es)?|buzos?|camperas?|mochilas?|gorras?|pelotas?)\b/
const COLOR = /\b(negr|blanc|roj)[oa]s?\b|\b(azul(es)?|verdes?|gris(es)?)\b/
const root = (word: string) => normalize(word).replace(/(es|s)$/, '').replace(/[oa]$/, '')

export function slotsOf(messages: Msg[]): Slots {
  let slots: Slots = {}
  for (const m of messages) {
    if (m.direction !== 'inbound' || !m.body) continue
    const text = normalize(m.body)
    const producto = text.match(PRODUCT)?.[0]
    if (producto) {
      // Cada mensaje que nombra un producto inicia una consulta nueva. Los
      // atributos de productos anteriores no deben contaminar esta variante.
      slots = { zona: slots.zona }
      slots.producto = producto
    }
    const colors = [...text.matchAll(new RegExp(COLOR.source, 'g'))].map((match) => match[0])
    if (colors.length) {
      const canonical = (value: string) => {
        const key = root(value)
        return ({ azul: 'Azul', negr: 'Negro', blanc: 'Blanco', roj: 'Rojo', verd: 'Verde', gri: 'Gris' } as Record<string, string>)[key] || value
      }
      slots.colores = [...new Set([...(slots.colores || []), ...colors.map(canonical)])]
      slots.color = canonical(colors[0])
    }
    const explicitBrand = m.body.match(/\bmarca\s+([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9&.-]{2,30})/i)?.[1]
    const naturalBrand = m.body.match(/\b(?:botines?|zapatillas?|zapas|zapatos?|remeras?|camisetas?|musculosas?|shorts?|medias?|buzos?|camperas?)\s+([A-ZÁÉÍÓÚÜÑ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9&.-]{1,30})\b/)?.[1]
    const brand = explicitBrand || naturalBrand
    if (brand) {
      const cleanBrand = brand.trim().replace(/[.,;:!?]+$/g, '').trim()
      if (cleanBrand) slots.marca = cleanBrand
    }
    const talle = text.match(/\b(?:talle|numero)\s*(\d{2}|x{0,2}[sl]|m)\b/)?.[1]
      || text.match(/\b(x{0,2}[sl]|m)\b(?=\s*(?:y|,|\.|$))/)?.[1]
    if (talle) slots.talle = talle
    const zona = text.match(/\b(?:soy de|estoy en|vivo en|(?:envios?|envian|mandan|llegan) (?:a|hasta))\s+([a-z]{3,}(?: [a-z]{3,})?)/)?.[1]
    if (zona && !/^(domicilio|todo|toda|sucursal|que|donde|cualquier)\b/.test(zona)) slots.zona = zona
  }
  return slots
}


export function postPurchaseClosingReply(message: string, messages: Msg[]) {
  const text = normalize(message)
  const isClosing = /^(?:no gracias|no muchas gracias|nada mas|eso es todo|listo gracias|perfecto gracias|muchas gracias|gracias|chau|adios|hasta luego|por ahora nada)$/.test(text)
  if (!isClosing) return null
  const purchaseWasRegistered = [...messages].reverse().some((item) =>
    item.direction === 'outbound' && /solicitud de compra quedo registrada|pedido quedo registrado|solicitud.*registrada/i.test(normalize(item.body || ''))
  )
  return purchaseWasRegistered
    ? '¡Perfecto! Gracias por tu compra. Un asesor se comunicará con vos por WhatsApp para coordinar el pedido. ¡Que tengas un excelente día!'
    : null
}

export function isQuestion(value: string) {
  return /[?¿]/.test(value) || /^(y )?(hacen|tienen|tenes|envian|mandan|llegan|cuanto|como|donde|cuando|cual|hay|se puede|aceptan|venden|ofrecen|a que)\b/.test(normalize(value))
}

// Un dato sirve solo si no contradice el producto ni el color pedidos.
function fits(text: string, slots: Slots, strict: boolean) {
  const product = text.match(PRODUCT)?.[0]
  if (slots.producto && (strict || product) && (!product || root(product) !== root(slots.producto))) return false
  const color = text.match(COLOR)?.[0]
  return !(strict && slots.color && (!color || root(color) !== root(slots.color)))
}

async function lookup(intent: string, message: string, slots: Slots, facts: Fact[], config: Config, search: Search, today: string) {
  const strict = intent === 'pricing' || intent === 'product' || intent === 'brands'
  const text = normalize(message)
  // 1. Excepción por fecha.
  if (intent === 'hours') {
    const dates = (config?.special_dates || []) as Array<{ title?: string; start_date?: string; end_date?: string; details?: string }>
    const special = dates.find((d) => d.details && ((d.title && text.includes(normalize(d.title))) ||
      (d.start_date && d.end_date && d.start_date <= today && d.end_date >= today)))
    if (special) return special.details!.trim()
  }
  const query = [intent === 'shipping' ? 'hacen envios' : message, strict ? [slots.producto, slots.color].join(' ') : slots.zona || ''].join(' ').trim()
  // Buscar cada intención con consultas cortas y específicas. La búsqueda SQL
  // usa trigramas/FTS sobre la pregunta aprobada: enviarle todo el mensaje
  // compuesto ("quiero comprar..., cuánto cuesta y qué talles...") puede no
  // devolver candidatos aunque exista una respuesta aprobada.
  const product = [slots.producto, slots.color].filter(Boolean).join(' ').trim()
  const intentTerms: Record<string, string[]> = {
    pricing: ['precio', 'cuanto cuesta'],
    product: ['talles', 'stock', 'disponibilidad'],
    brands: ['marcas', 'marcas de'],
    shipping: ['hacen envios'],
    payments: ['medios de pago', 'como pagar'],
    hours: ['horarios', 'atencion'],
    policies: ['cambios', 'devoluciones'],
    location: ['direccion', 'ubicacion'],
    products_services: ['productos', 'servicios'],
    description: ['informacion del comercio'],
  }
  const queries = [...new Set([
    ...(intentTerms[intent] || [] ).map((term) => [term, strict ? product : slots.zona || ''].filter(Boolean).join(' ')),
    ...(strict && product ? [product] : []),
    intent === 'shipping' ? 'hacen envios' : '',
    query,
    message,
  ].map((q) => q.trim()).filter(Boolean))]
  const approved = async () => {
    for (const q of queries) {
      const candidates = await search(q, intent)
      const hit = candidates.find((a) => {
        const source = normalize((a.question || '') + ' ' + (a.answer || ''))
        return a.answer && (a.category === intent || (intent === 'brands' && a.category === 'product')) && Number(a.score) >= 0.48 && fits(source, slots, strict) &&
          (intent !== 'shipping' || !slots.zona || source.includes(slots.zona))
      })
      if (hit) return hit.answer!.trim()
    }
    return ''
  }
  // Una respuesta aprobada para esa zona es más específica que el texto general.
  if (intent === 'shipping' && slots.zona) { const hit = await approved(); if (hit) return hit }
  // 2. Configuración del comercio, tal cual la escribieron.
  const configured = String(config?.profile?.[intent] || '').trim()
  if (configured && !strict) {
    // Evita cortes artificiales del RPC de persistencia (>260 caracteres),
    // especialmente en horarios. Compacta frases redundantes sin quitar días,
    // franjas horarias ni excepciones cargadas por el comercio.
    if (intent === 'hours') {
      return configured
        .replace(/\\s+/g, ' ')
        .replace(/La atención comercial personalizada y la gestión de pedidos se realizan/gi, 'Atención y pedidos:')
        .replace(/El horario de atención es/gi, 'Atendemos:')
        .replace(/Nuestro horario de atención es/gi, 'Atendemos:')
        .replace(/Los horarios de atención son/gi, 'Atendemos:')
        .trim()
    }
    return configured
  }
  // 3. Dato confirmado. 4. Respuesta aprobada.
  const words = [...text.split(' '), ...(slots.zona?.split(' ') || [])].filter((w) => w.length > 3)
  const ranked = facts.filter((f) => f.category === intent && f.content && fits(normalize(f.title + ' ' + f.content), slots, strict))
    .map((f) => ({ f, score: words.filter((w) => normalize(f.title + ' ' + f.content).includes(w)).length }))
    .sort((a, b) => b.score - a.score)
  if (ranked.length) return ranked.filter((r) => r.score === ranked[0].score).slice(0, 2).map((r) => r.f.content!.trim()).join('\n')
  return approved()
}

const LABEL: Record<string, string> = { purchase: 'cómo realizar el pedido', brands: 'las marcas disponibles', pricing: 'el precio', product: 'talles y stock', shipping: 'el envío', payments: 'los medios de pago', hours: 'el horario', policies: 'cambios y devoluciones', location: 'la ubicación', products_services: 'qué ofrecemos', description: 'el comercio' }

type InventoryItem = { id?: string; product_name: string; category?: string; brand?: string | null; model?: string | null; color?: string | null; size?: string | null; price?: number | null; quantity: number };
function inventoryAnswer(intent: string, slots: Slots, inventory: InventoryItem[]) {
  if (!slots.producto) return '';
  const norm = (v: unknown) => normalize(String(v || ''));
  const productKey = norm(slots.producto).replace(/s$/, '');
  let rows = inventory.filter(row => Number(row.quantity) > 0 &&
    (norm(row.product_name).includes(productKey) || productKey.includes(norm(row.product_name).replace(/s$/, ''))));
  if (!rows.length) return '';
  if (slots.marca) rows = rows.filter(row => norm(row.brand) === norm(slots.marca));
  if (slots.modelo) rows = rows.filter(row => norm(row.model) === norm(slots.modelo));
  if (!rows.length) return '';
  if (intent === 'brands') {
    const brands = [...new Set(rows.map(row => row.brand).filter(Boolean))];
    return brands.length ? 'Para ' + slots.producto + ' trabajamos con: ' + brands.join(', ') + '.' : '';
  }
  const bySize = slots.talle ? rows.filter(row => norm(row.size) === norm(slots.talle)) : rows;
  if (slots.talle && !bySize.length) {
    const availableSizes = [...new Set(rows.map(row => row.size).filter(Boolean))];
    const requestedProduct = [slots.producto, slots.marca].filter(Boolean).join(' ');
    const availability = availableSizes.length ? ' Los talles disponibles son: ' + availableSizes.join(', ') + '.' : '';
    return 'Por el momento no tenemos ' + requestedProduct + ' en talle ' + slots.talle + '.' + availability + ' ¿Querés que consultemos si podemos conseguirlo o que te avisemos cuando ingrese?';
  }
  const render = (row: InventoryItem) => {
    const details = [row.brand, row.model, row.color, row.size ? 'talle ' + row.size : ''].filter(Boolean).join(' · ');
    const price = row.price != null ? ' · ' + new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(row.price)) : '';
    return details + ' (' + row.quantity + ' disp.)' + price;
  };
  if ((slots.colores?.length || 0) > 1) {
    const requested = slots.colores || []
    const available = bySize.filter(row => requested.some(color => norm(color) === norm(row.color)))
    const missing = requested.filter(color => !bySize.some(row => norm(row.color) === norm(color)))
    if (missing.length) {
      const availableText = available.length ? 'Tenemos: ' + available.map(render).join('; ') + '. ' : ''
      return availableText + 'No tenemos confirmados en ' + missing.join(', ') + ' para ese talle. ¿Querés que consultemos si podemos conseguirlos o que te avisemos cuando ingresen?'
    }
    return '¡Sí! Tenemos disponibles: ' + available.map(render).join('; ') + '.'
  }
  const exact = slots.color ? bySize.filter(row => norm(row.color) === norm(slots.color)) : bySize;
  if (slots.color && !exact.length) {
    const alternatives = bySize.filter(row => row.color && norm(row.color) !== norm(slots.color));
    if (alternatives.length) return 'En ' + slots.color + ' no tenemos ' + slots.producto + (slots.talle ? ' talle ' + slots.talle : '') + ', pero sí tenemos estas alternativas: ' + alternatives.map(render).join('; ') + '. ¿Querés que te muestre alguna?';
    return '';
  }
  const available = exact.length ? exact : bySize;
  if (!available.length) return '';
  if (intent === 'pricing') {
    const prices = [...new Set(available.map(row => row.price).filter(price => price != null))];
    if (prices.length) return prices.length === 1 ? 'El precio de ' + slots.producto + ' es ' + new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(prices[0])) + '.' : 'Los precios disponibles para ' + slots.producto + ' van desde ' + new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Math.min(...prices.map(Number))) + '.';
    return 'El precio de ' + slots.producto + ' todavía no está cargado o confirmado. Sí puedo confirmar la disponibilidad: ' + available.slice(0, 4).map(render).join('; ') + '.';
  }
  if (slots.color || slots.talle) return '¡Sí! Tenemos disponible: ' + available.slice(0, 4).map(render).join('; ') + '.';
  const variants = [...new Set(available.map(row => [row.color, row.size ? 'talle ' + row.size : ''].filter(Boolean).join(' · ')).filter(Boolean))];
  if (!variants.length) return 'Tenemos ' + slots.producto + ' registrado, pero todavía no hay talles o colores detallados cargados. ¿Qué talle o color estás buscando?';
  return 'Tenemos ' + slots.producto + ' disponible. Variantes cargadas: ' + variants.slice(0, 6).join(', ') + '. ¿Qué talle o color estás buscando?';
}


export function productRequestsIn(message: string, inventory: InventoryItem[]) {
  const text = normalize(message)
  const matches = [...text.matchAll(new RegExp(PRODUCT.source, 'g'))]
  const knownBrands = [...new Set(inventory.map((row) => String(row.brand || '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
  const knownModels = [...new Set(inventory.map((row) => String(row.model || '').trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
  const brandInMessage = knownBrands.find((item) => text.includes(normalize(item)))
  const canonical = (value: string) => {
    const key = root(value)
    return ({ azul: 'Azul', negr: 'Negro', blanc: 'Blanco', roj: 'Rojo', verd: 'Verde', gri: 'Gris' } as Record<string, string>)[key] || value
  }
  return matches.map((match, index) => {
    const start = index === 0 ? 0 : (match.index || 0)
    const end = index + 1 < matches.length ? (matches[index + 1].index || text.length) : text.length
    const segment = text.slice(start, end)
    const colors = [...segment.matchAll(new RegExp(COLOR.source, 'g'))].map((item) => canonical(item[0]))
    const size = segment.match(/\b(?:talle|numero)\s*(\d{2}|x{0,2}[sl]|m)\b/)?.[1]
      || segment.match(/\b(x{0,2}[sl]|m)\b(?=\s*(?:y|,|\.|$))/)?.[1]
    const brand = knownBrands.find((item) => segment.includes(normalize(item))) || brandInMessage
    const model = knownModels.find((item) => segment.includes(normalize(item)))
    return {
      producto: match[0],
      ...(colors.length ? { color: colors[0], colores: [...new Set(colors)] } : {}),
      ...(size ? { talle: size } : {}),
      ...(brand ? { marca: brand } : {}),
      ...(model ? { modelo: model } : {}),
    } as Slots
  })
}


export function purchaseItemsFromMessages(messages: Msg[], inventory: InventoryItem[], fallbackSlots: Slots = {}) {
  const purchaseMessage = [...messages].reverse().find((item) =>
    item.direction === 'inbound' && /\b(quiero comprar|voy a comprar|me interesa comprar|quiero pedir|quiero hacer el pedido|como hago (?:el )?pedido|como puedo comprar|encargar)\b/.test(normalize(item.body || ''))
  )
  if (!purchaseMessage) return []
  const parsed = productRequestsIn(purchaseMessage.body || '', inventory)
  const requests = parsed.length ? parsed : (fallbackSlots.producto ? [fallbackSlots] : [])
  const norm = (value: unknown) => normalize(String(value || ''))
  return requests.filter((slots) => Boolean(slots.producto)).map((slots) => {
    const candidates = inventory.filter((row) =>
      Number(row.quantity) >= 0 &&
      (norm(row.product_name).includes(norm(slots.producto).replace(/s$/, '')) ||
        norm(slots.producto).replace(/s$/, '').includes(norm(row.product_name).replace(/s$/, ''))) &&
      (!slots.marca || norm(row.brand) === norm(slots.marca)) &&
      (!slots.modelo || norm(row.model) === norm(slots.modelo))
    )
    const exact = candidates.find((row) =>
      (!slots.color || norm(row.color) === norm(slots.color)) &&
      (!slots.talle || norm(row.size) === norm(slots.talle))
    )
    const selected = exact || (!slots.color && !slots.talle && candidates.length === 1 ? candidates[0] : undefined)
    return {
      inventory_id: selected?.id || null,
      product_name: selected?.product_name || slots.producto,
      brand: selected?.brand || slots.marca || null,
      model: selected?.model || slots.modelo || null,
      color: slots.color || selected?.color || null,
      size: slots.talle ? String(slots.talle).toUpperCase() : selected?.size || null,
      quantity: 1,
      listed_stock: selected ? Number(selected.quantity) : null,
      listed_price: selected?.price == null ? null : Number(selected.price),
      stock_verified: false,
    }
  })
}

function inventoryAnswerForEachProduct(intent: string, message: string, inventory: InventoryItem[]) {
  const requests = productRequestsIn(message, inventory)
  if (requests.length < 2) return ''
  const answers = requests.map((slots) => {
    const answer = inventoryAnswer(intent, slots, inventory)
    const label = slots.producto!.replace(/^./, (letter) => letter.toLocaleUpperCase('es'))
    return label + ': ' + (answer || 'No tengo una variante confirmada con esos datos; un asesor puede verificarlo.')
  })
  return answers.join('\n')
}

export async function decide(input: { message: string; messages: Msg[]; facts: Fact[]; config: Config; search: Search; inventory?: InventoryItem[]; tone?: string; today: string }) {
  const { message, messages, facts, config, search, inventory = [], tone, today } = input
  const say = (informal: string, formal: string) => input.tone === 'formal' ? formal : informal
  const text = normalize(message)
  const history = messages.at(-1)?.body === message ? messages : [...messages, { direction: 'inbound', body: message }]
  const slots = slotsOf(history)
  // Recover a brand mentioned naturally (e.g. "botines Nike") from the merchant's own inventory.
  if (slots.producto) {
    // Prefer the exact brand stored in inventory over a partial natural-language
    // capture (e.g. "AURA" must resolve to the catalog brand "AURA XP").
    const productTurn = [...history].reverse().find((item) => item.direction === 'inbound' && PRODUCT.test(normalize(item.body || '')))
    const customerText = ' ' + normalize(productTurn?.body || message) + ' '
    const knownBrands = [...new Set(inventory.map((row) => String(row.brand || '').trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length)
    const knownModels = [...new Set(inventory.map((row) => String(row.model || '').trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length)
    // A capitalized word after the product noun can be either a brand or a
    // model. If it exactly matches a model in this merchant's inventory,
    // classify it as model before attempting brand resolution.
    const capturedModel = knownModels.find((model) => normalize(model) === normalize(slots.marca || ''))
    if (capturedModel) {
      slots.modelo = capturedModel
      slots.marca = undefined
    }
    const exactBrand = knownBrands.find((brand) => customerText.includes(' ' + normalize(brand) + ' '))
    const partialBrand = slots.marca
      ? knownBrands.find((brand) => normalize(brand).startsWith(normalize(slots.marca!)))
      : undefined
    if (exactBrand) slots.marca = exactBrand
    else if (partialBrand) slots.marca = partialBrand
  }
  if (!slots.modelo) {
    const currentText = normalize(message)
    const knownModels = [...new Set(inventory.map((row) => String(row.model || '').trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length)
    slots.modelo = knownModels.find((model) => currentText.includes(normalize(model)))
  }
  const done = (reply: string, pending: Array<{ category: string }> = []) => ({ reply: reply.slice(0, 1800), pending, slots })

  // The assistant may save one answer as multiple outbound bubbles (answer + contact invitation).
  // Check every assistant message in the immediately preceding customer turn, not only the
  // last bubble: messages can share the same received_at timestamp and arrive in either order.
  const previousTurn = history.slice(0, -1)
  let previousInboundIndex = -1
  for (let index = previousTurn.length - 1; index >= 0; index--) {
    if (previousTurn[index].direction === 'inbound') {
      previousInboundIndex = index
      break
    }
  }
  const previousTurnAssistantMessages = previousTurn.slice(previousInboundIndex + 1)
    .filter((item) => item.direction === 'outbound')
  const awaitingRestockConfirmation = previousTurnAssistantMessages.some((item) =>
    /quer[eé]s que consultemos|quer[eé]s que te avisemos|consultemos si podemos conseguirlo|te avisamos cuando (?:tengamos novedades|ingrese|ingresen|haya)/i.test(item.body || '')
  )
  // A purchase-contact offer is a separate conversational state from a restock notice.
  // A short affirmative must advance to contact capture instead of falling through
  // to the generic help response.
  const awaitingPurchaseContact = previousTurnAssistantMessages.some((item) =>
    /quer[eé]s que te contacte por este medio|quer[eé]s que te contactemos|asesor.{0,50}contacte/i.test(item.body || '')
  )
  const acceptsPurchaseContact = /^(?:si|si por favor|si quiero|si quiero que me contacten|si quiero que me contactes|dale|dale por favor|claro|obvio|ok|oka|perfecto|por supuesto|me interesa|quiero que me contacten|quiero que me contactes)$/.test(text)
  if (awaitingPurchaseContact && acceptsPurchaseContact) {
    return done(say(
      '¡Perfecto! Para que un asesor te contacte, ¿me decís tu nombre y un teléfono o email?',
      'Perfecto. Para que un asesor se comunique, ¿podría indicarnos su nombre y un teléfono o correo electrónico?'
    ))
  }
  const awaitingWhatsappNumber = previousTurnAssistantMessages.some((item) =>
    /(?:n[uú]mero|tel[eé]fono).{0,35}whatsapp|whatsapp.{0,35}(?:n[uú]mero|tel[eé]fono)/i.test(item.body || '')
  )
  if (awaitingWhatsappNumber && message.replace(/\D/g, '').length < 8) {
    return done(say('Para contactarte por WhatsApp, necesito un número con característica. ¿Me lo compartís?', 'Para comunicarnos por WhatsApp, ¿podría indicarnos un número con característica?'))
  }
  if (awaitingPurchaseContact && /\bwhatsapp\b|\bpor wsp\b|\bpor wpp\b/.test(text) && /^(?:no|no gracias|mejor no|por whatsapp|no por whatsapp|no por whatsapp por favor|no gracias por whatsapp|no,? por whatsapp(?: por favor)?)$/.test(text)) {
    return done(say('¡Claro! Te contactamos por WhatsApp. ¿A qué número de WhatsApp podemos escribirte?', 'Por supuesto. ¿A qué número de WhatsApp podemos comunicarnos?'))
  }
  if (awaitingPurchaseContact && /^(?:no|no gracias|mejor no|ahora no)$/.test(text)) {
    return done(say('¡No hay problema! Si cambiás de idea, escribime.', 'De acuerdo. Quedamos a su disposición si cambia de opinión.'))
  }
  // El comprador puede aceptar el aviso con una frase completa y negativa
  // respecto de las alternativas ("No, avisame cuando ingrese el rojo").
  // En ese contexto, "no" rechaza ver alternativas, no recibir la notificación.
  const acceptsRestockNotice = /^(?:(?:no[, ]*)?(?:por ahora no|ninguna|ninguno|no gracias)?[, ]*)?(?:pero[, ]*)?(?:si[, ]*)?(?:avisame|av[ií]same|avisenme|avis[aá]me|quiero que me avisen|quiero que me avises|me pueden avisar|pod[eé]s avisarme|pueden avisarme)(?:\s+(?:cuando|si)\b.*)?$/.test(text) ||
    /^(?:si[, ]*)?(?:por favor[, ]*)?(?:avisame|av[ií]same|avisenme|avis[aá]me)(?:\s+(?:cuando|si)\b.*)?$/.test(text) ||
    /^(?:si|si por favor|si quiero|si avisame|si por favor avisame|dale|dale por favor|dale avisame|dale por favor avisame|ok|oka|por favor|me interesa|claro|obvio|avisame|consultalo|consultalo por favor)$/.test(text)
  // An explicit request to be notified when the exact missing variant returns is
  // sufficient on its own; do not depend on chat-history ordering to infer consent.
  const explicitRestockRequest = /\b(avisame|avisenme|avis[aá]me|quiero que me avisen|quiero que me avises|me pueden avisar|pod[eé]s avisarme|pueden avisarme)\b.*\b(cuando|si)\b.*\b(ingrese|ingresen|haya|tengan|vuelva|vuelvan|entre|entren|llegue|lleguen)\b/.test(text) ||
    /\b(cuando|si)\b.*\b(ingrese|ingresen|haya|tengan|vuelva|vuelvan|entre|entren|llegue|lleguen)\b.*\b(avisame|avisenme|avis[aá]me)\b/.test(text)
  if ((awaitingRestockConfirmation || explicitRestockRequest) && acceptsRestockNotice) {
    const requested = slots.colores?.length ? slots.colores.join(', ') : slots.color || ''
    return done(say('¡Perfecto! Voy a consultar si podemos conseguir ' + [slots.producto, slots.marca ? 'marca ' + slots.marca : '', slots.talle ? 'talle ' + slots.talle : '', requested ? 'colores ' + requested : ''].filter(Boolean).join(' ') + ' y te avisamos por acá.', 'Perfecto. Consultaremos si podemos conseguir el producto solicitado y le responderemos por este medio.'), [{ category: 'product' }])
  }
  if (awaitingRestockConfirmation && /^(no|no gracias|mejor no)$/.test(text)) {
    return done(say('¡No hay problema! Si más adelante lo necesitás, escribime.', 'De acuerdo. Quedamos a su disposición.'))
  }
  if (/^(hola|holi|buen dia|buenas|buenas tardes|buenas noches)$/.test(text)) return done(say('¡Hola! ¿Qué estás buscando?', 'Hola. ¿En qué podemos ayudarle?'))
  if (/^(gracias|muchas gracias|dale gracias)$/.test(text)) return done(say('¡De nada!', 'De nada.'))
  if (/^(ok|oka|dale|perfecto|listo|bien|genial)$/.test(text)) return done(say('Dale. Cualquier cosa, escribime.', 'Perfecto. Quedamos a su disposición.'))

  let intents = intentsOf(message)
  // Una mención exploratoria de un producto ("busco botines negros") no
  // constituye una pregunta ni debe abrir una consulta pendiente.
  if (!intents.length && !isQuestion(message) && PRODUCT.test(text)) {
    return done(say(`Buenísimo, ${slots.producto}. ¿Qué talle y color buscás?`, `Perfecto, ${slots.producto}. ¿Qué talle y color busca?`))
  }
  // "Quiero comprar" acompaña una consulta informativa, pero si el cliente
  // pregunta explícitamente cómo hacer el pedido, hay que explicar el paso
  // siguiente además de confirmar la variante disponible.
  const asksPurchaseProcess = /\bcomo hago (?:el )?pedido\b|\bcomo puedo (?:hacer )?(?:el )?pedido\b|\bcomo (?:puedo )?comprar\b/.test(text)
  if (intents.includes('purchase') && !asksPurchaseProcess && intents.some((intent) => ['pricing', 'product', 'brands', 'shipping', 'payments'].includes(intent))) {
    intents = intents.filter((intent) => intent !== 'purchase')
  }
  // "¿Y en negro?" o "talle 41" retoman la última consulta sobre el producto.
  if (!intents.length && slots.producto && (COLOR.test(text) || /^(y )?(en )?talle\b/.test(text))) {
    intents = [[...history].slice(0, -1).reverse().flatMap((m) => m.direction === 'inbound' ? intentsOf(m.body || '') : []).find((i) => i === 'pricing' || i === 'product') || 'product']
  }
  // En una repregunta de un solo color ("¿y en rojo?"), responder solo por
  // ese color. El perfil acumulado conserva todos los colores que pidió.
  const currentColorMatches = [...text.matchAll(new RegExp(COLOR.source, 'g'))]
  const currentColor = currentColorMatches.length === 1
    ? ({ negr: 'Negro', blanc: 'Blanco', roj: 'Rojo', azul: 'Azul', verd: 'Verde', gris: 'Gris' } as Record<string, string>)[root(currentColorMatches[0][0])] || currentColorMatches[0][0]
    : undefined
  // Un seguimiento explícito "y en <color>" debe filtrar la respuesta
  // aunque el historial/perfil ya acumule otros colores.
  const isSingleColorFollowUp = Boolean(currentColor) && /^(y\s+)?en\s+/.test(text)
  const responseSlots: Slots = isSingleColorFollowUp
    ? { ...slots, color: currentColor, colores: [currentColor!] }
    : slots
  if (!intents.length) {
    if (isQuestion(message)) return done(say('Eso lo tengo que consultar. Ya dejé tu pregunta para que te respondan por acá.', 'Debemos consultarlo. Su pregunta quedó registrada para que le respondan por aquí.'), [{ category: 'general' }])
    if (PRODUCT.test(text)) return done(say(`Buenísimo, ${slots.producto}. ¿Qué talle y color buscás?`, `Perfecto, ${slots.producto}. ¿Qué talle y color busca?`))
    return done(say('Contame un poco más, ¿qué querés saber?', '¿Podría darnos más detalles de su consulta?'))
  }
  const answers: string[] = []
  const missing: string[] = []
  if (intents.includes('purchase') && !intents.some((intent) => ['pricing', 'brands', 'shipping', 'payments'].includes(intent))) {
    const multiProductStock = inventoryAnswerForEachProduct('product', message, inventory)
    const stock = multiProductStock || inventoryAnswer('product', responseSlots, inventory)
    if (stock) answers.push(stock)
    answers.push('Para avanzar con el pedido, un asesor del comercio tiene que confirmar el proceso de compra. ¿Querés que te contacte por este medio?')
    return done(answers.join('\n'))
  }
  for (const intent of intents) {
    if ((intent === 'pricing' || intent === 'product') && !slots.producto) {
      answers.push(say('¿De qué producto me hablás?', '¿Sobre qué producto consulta?'))
      continue
    }
    const multiProductStock = ['product', 'pricing', 'brands'].includes(intent)
      ? inventoryAnswerForEachProduct(intent, message, inventory)
      : ''
    const stock = multiProductStock || (['product','pricing','brands'].includes(intent) ? inventoryAnswer(intent, responseSlots, inventory) : '')
    // When this business has inventory for the requested product/brand, an
    // unconfirmed size or color must not be answered with a generic knowledge pair.
    const productKey = normalize(slots.producto || '').replace(/s$/, '');
    const hasRelevantInventory = Boolean(slots.producto) && inventory.some((row) =>
      Number(row.quantity) >= 0 &&
      (normalize(row.product_name).includes(productKey) || productKey.includes(normalize(row.product_name).replace(/s$/, ''))) &&
      (!slots.marca || normalize(row.brand || '') === normalize(slots.marca))
    );
    const needsExactVariant = intent === 'product' && Boolean(slots.talle || slots.color) && (hasRelevantInventory || Boolean(slots.marca)) && !stock;
    const answer = stock || (needsExactVariant ? '' : await lookup(intent, message, responseSlots, facts, config, search, today))
    if (answer) answers.push(answer)
    else missing.push(intent)
  }
  // Una respuesta compuesta puede cubrir más de una intención aunque la
  // búsqueda la haya encontrado bajo una sola categoría (p. ej. precio y talles).
  const covered = (category: string) => {
    const combined = normalize(answers.join(' '))
    if (category === 'pricing') return /\b(precio|cuesta|cuestan|sale|salen|valor)\b/.test(combined) || /\$\s?\d/.test(answers.join(' '))
    if (category === 'product') return /\b(talles?|stock|disponible|disponibilidad)\b/.test(combined)
    if (category === 'shipping') return /\b(envio|envios|entrega|retiro)\b/.test(combined)
    if (category === 'payments') return /\b(pago|pagos|transferencia|tarjeta|efectivo)\b/.test(combined)
    if (category === 'hours') return /\b(horario|horarios|atienden|atencion)\b/.test(combined)
    return false
  }
  const unresolved = missing.filter((category) => !covered(category))
  if (unresolved.length) {
    const what = unresolved.map((i) => LABEL[i]).join(' y ')
    answers.push(say(`Sobre ${what} tengo que consultarlo. Ya lo dejé anotado para que te respondan por acá.`, `Debemos consultar sobre ${what}. Quedó registrado para que le respondan por aquí.`))
  }
  return done([...new Set(answers)].join('\n'), unresolved.map((category) => ({ category })))
}
