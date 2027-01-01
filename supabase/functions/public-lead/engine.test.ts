import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decide, purchaseItemsFromMessages } from './engine.ts'
const none = async () => []
const ask = (message: string, o: any = {}) => decide({ message, messages: [], facts: [], config: null, search: none, today: '2026-12-17', ...o })
const profile = (p: any) => ({ config: { profile: p } })

test('no invierte negaciones', async () => {
  for (const [q, key, value] of [['hacen envios?', 'shipping', 'No hacemos envíos a domicilio.'], ['aceptan tarjeta?', 'payments', 'No aceptamos tarjeta.']])
    assert.equal((await ask(q, profile({ [key]: value }))).reply, value)
})
test('responde dos preguntas juntas', async () => {
  const r = await ask('hacen envios y aceptan efectivo?', profile({ shipping: 'Envíos a CABA.', payments: 'Solo efectivo.' }))
  assert.equal(r.reply, 'Envíos a CABA.\nSolo efectivo.')
})
test('charla sin datos no deja pendientes', async () => {
  for (const q of ['dale', 'busco botines negros']) assert.equal((await ask(q)).pending.length, 0)
})
test('pregunta sin dato queda pendiente', async () => {
  assert.equal((await ask('aceptan tarjeta?')).pending[0].category, 'payments')
})
test('recuerda el producto', async () => {
  const facts = [{ category: 'product', title: 'Botines', content: 'Botines negros: talles 39 a 44.' }]
  const messages = [{ direction: 'inbound', body: 'tienen botines blancos?' }]
  assert.match((await ask('y en negro?', { facts, messages })).reply, /39 a 44/)
})
test('no mezcla colores', async () => {
  const facts = [{ category: 'product', title: 'Botines', content: 'Botines blancos: talle 40.' }]
  assert.equal((await ask('tienen botines negros?', { facts })).pending.length, 1)
})
test('entiende "llegan a"', async () => {
  const search = async () => [{ score: 0.9, category: 'shipping', question: 'hacen envios a Lanus?', answer: 'Sí, a Lanús llegamos.' }]
  assert.equal((await ask('llegan a Lanus?', { search, ...profile({ shipping: 'Envíos a CABA.' }) })).reply, 'Sí, a Lanús llegamos.')
})
test('excepción por fecha primero', async () => {
  const config = { profile: { hours: '10 a 19' }, special_dates: [{ start_date: '2026-12-17', end_date: '2026-12-17', details: 'Hoy cerrado.' }] }
  assert.equal((await ask('a que hora abren?', { config })).reply, 'Hoy cerrado.')
})

test('resuelve precio y talles con búsquedas independientes para un mensaje compuesto', async () => {
  const searched: Array<[string, string]> = []
  const search = async (query: string, category: string) => {
    searched.push([query, category])
    if (category === 'pricing' && /precio.*camiseta|cuanto cuesta.*camiseta|camiseta/.test(query))
      return [{ score: 0.72, category, question: '¿Cuánto cuesta la camiseta?', answer: 'La camiseta cuesta $18.000.' }]
    if (category === 'product' && /talles.*camiseta|stock.*camiseta|camiseta/.test(query))
      return [{ score: 0.72, category, question: '¿Qué talles tienen de camiseta?', answer: 'Tenemos talles S, M y L.' }]
    return []
  }
  const r = await ask('Quiero comprar una camiseta. ¿Cuánto cuesta y qué talles tienen?', { search })
  assert.equal(r.reply, 'La camiseta cuesta $18.000.\nTenemos talles S, M y L.')
  assert.deepEqual(r.pending, [])
  assert.ok(searched.some(([q, category]) => category === 'pricing' && q === 'precio camiseta'))
  assert.ok(searched.some(([q, category]) => category === 'product' && q === 'talles camiseta'))
})

test('entrega el dato conocido y deja pendiente solo la parte sin respuesta', async () => {
  const search = async (_query: string, category: string) => category === 'pricing'
    ? [{ score: 0.8, category, question: 'Precio camiseta', answer: 'Cuesta $18.000.' }]
    : []
  const r = await ask('Quiero comprar una camiseta. ¿Cuánto cuesta y qué talles tienen?', { search })
  assert.match(r.reply, /Cuesta \$18\.000/)
  assert.match(r.reply, /talles y stock tengo que consultarlo/)
  assert.deepEqual(r.pending.map((item) => item.category), ['product'])
})

test('compacta el encabezado redundante de horarios sin perder días y franjas', async () => {
  const value = 'La atención comercial personalizada y la gestión de pedidos se realizan de lunes a viernes de 9 a 18 hs. Los sábados atendemos de 9 a 13 hs.'
  const r = await ask('que horarios atienden?', profile({ hours: value }))
  assert.equal(r.reply, 'Atención y pedidos: de lunes a viernes de 9 a 18 hs. Los sábados atendemos de 9 a 13 hs.')
  assert.match(r.reply, /lunes a viernes de 9 a 18/)
  assert.match(r.reply, /sábados.*9 a 13/)
})


test('una respuesta compuesta que ya incluye precio y talles no deja talles pendientes', async () => {
  const search = async (_query: string, category: string) => category === 'pricing'
    ? [{ score: 0.8, category, question: '¿Cuánto cuesta la remera deportiva y qué talles tienen?', answer: 'Las remeras deportivas tienen un precio de $8.300 y están disponibles en talles XS, S, M, L, XL y XXL.' }]
    : []
  const r = await ask('Quiero comprar una remera deportiva. ¿Cuánto cuesta y qué talles tienen?', { search })
  assert.match(r.reply, /\$8\.300/)
  assert.match(r.reply, /talles XS, S, M, L, XL y XXL/)
  assert.deepEqual(r.pending, [])
})


test('una consulta por marcas no se confunde con talles y stock', async () => {
  const r = await ask('¿Qué marcas de botines tienen disponibles?')
  assert.deepEqual(r.pending.map((item) => item.category), ['brands'])
  assert.match(r.reply, /marcas disponibles/)
})

test('recupera una respuesta aprobada de marcas guardada en categoría producto', async () => {
  const search = async (_query: string, category: string) => category === 'brands'
    ? [{ score: 0.8, category: 'product', question: '¿Qué marcas de botines tienen?', answer: 'Tenemos botines Adidas y Nike.' }]
    : []
  const r = await ask('¿Qué marcas de botines tienen disponibles?', { search })
  assert.equal(r.reply, 'Tenemos botines Adidas y Nike.')
  assert.deepEqual(r.pending, [])
})

test('ofrece consultar cuando el talle pedido no existe y no crea pendiente todavía', async () => {
  const inventory = [
    { product_name: 'Botines', brand: 'Nike', size: '40', quantity: 1 },
    { product_name: 'Botines', brand: 'Adidas', size: null, quantity: 1 },
  ]
  const r = await ask('¿Tienen botines Nike talle 42?', { inventory })
  assert.match(r.reply, /no tenemos botines Nike en talle 42/i)
  assert.match(r.reply, /querés que consultemos si podemos conseguirlo/i)
  assert.deepEqual(r.pending, [])
  assert.equal(r.slots.marca, 'Nike')
})

test('si el comprador acepta consultar, genera una demanda pendiente con producto, marca y talle', async () => {
  const messages = [
    { direction: 'inbound', body: '¿Tienen botines Nike talle 42?' },
    { direction: 'outbound', body: 'Por el momento no tenemos botines Nike en talle 42. Los talles disponibles son: 40. ¿Querés que consultemos si podemos conseguirlo o que te avisemos cuando ingrese?' },
  ]
  const r = await ask('Sí', { messages, inventory: [{ product_name: 'Botines', brand: 'Nike', size: '40', quantity: 1 }] })
  assert.match(r.reply, /voy a consultar/i)
  assert.deepEqual(r.pending.map((item) => item.category), ['product'])
  assert.equal(r.slots.producto, 'botines')
  assert.equal(r.slots.marca, 'Nike')
  assert.equal(r.slots.talle, '42')
})

test('si el comprador rechaza el aviso, no genera demanda pendiente', async () => {
  const messages = [
    { direction: 'inbound', body: '¿Tienen botines Nike talle 42?' },
    { direction: 'outbound', body: '¿Querés que consultemos si podemos conseguirlo?' },
  ]
  const r = await ask('No, gracias', { messages })
  assert.deepEqual(r.pending, [])
})

test('acepta confirmaciones naturales para consultar un talle faltante', async () => {
  const messages = [
    { direction: 'inbound', body: '¿Tienen botines Nike talle 42?' },
    { direction: 'outbound', body: 'Por el momento no tenemos botines Nike en talle 42. ¿Querés que consultemos si podemos conseguirlo o que te avisemos cuando ingrese?' },
  ]
  for (const message of ['Sí, avisame', 'Sí, por favor, avisame', 'Dale, avisame']) {
    const r = await ask(message, { messages, inventory: [{ product_name: 'Botines', brand: 'Nike', size: '40', quantity: 1 }] })
    assert.deepEqual(r.pending.map((item) => item.category), ['product'], message)
    assert.equal(r.slots.marca, 'Nike', message)
    assert.equal(r.slots.talle, '42', message)
  }
})


test('evalúa todos los colores solicitados y ofrece consultar solo los faltantes', async () => {
  const message = 'Estoy buscando botines Nike talle 42. ¿Tienen disponibles en azul, negro, blanco y gris?'
  const inventory = [{ product_name: 'Botines', brand: 'Nike', size: '42', color: 'Azul', quantity: 1 }]
  const first = await ask(message, { inventory })
  assert.match(first.reply, /Tenemos: Nike · Azul · talle 42 \(1 disp\.\)/)
  assert.match(first.reply, /No tenemos confirmados en Negro, Blanco, Gris/)
  assert.match(first.reply, /querés que consultemos/i)
  assert.deepEqual(first.pending, [])
  assert.deepEqual(first.slots.colores, ['Azul', 'Negro', 'Blanco', 'Gris'])
})

test('al aceptar el aviso conserva todos los colores pedidos en la demanda', async () => {
  const original = 'Estoy buscando botines Nike talle 42. ¿Tienen disponibles en azul, negro, blanco y gris?'
  const prompt = 'Tenemos: Nike · Azul · talle 42 (1 disp.). No tenemos confirmados en Negro, Blanco, Gris para ese talle. ¿Querés que consultemos si podemos conseguirlos o que te avisemos cuando ingresen?'
  const r = await ask('Sí, por favor', {
    messages: [{ direction: 'inbound', body: original }, { direction: 'outbound', body: prompt }],
    inventory: [{ product_name: 'Botines', brand: 'Nike', size: '42', color: 'Azul', quantity: 1 }],
  })
  assert.deepEqual(r.pending.map((item) => item.category), ['product'])
  assert.deepEqual(r.slots.colores, ['Azul', 'Negro', 'Blanco', 'Gris'])
  assert.match(r.reply, /colores Azul, Negro, Blanco, Gris/)
})

test('limpia puntuación final al detectar una marca', async () => {
  const messages = [{ direction: 'inbound', body: 'Estoy buscando botines Adidas. talle 40 en rojo y negro.' }]
  const r = await ask('Sí, por favor', {
    messages: [...messages, { direction: 'outbound', body: '¿Querés que consultemos si podemos conseguirlo?' }],
  })
  assert.equal(r.slots.marca, 'Adidas')
  assert.deepEqual(r.slots.colores, ['Rojo', 'Negro'])
})


test('precio sin importe cargado no responde con stock como si fuera el precio', async () => {
  const inventory = [{ product_name: 'Buzo', brand: 'AURA XP', model: 'SHIELD', color: 'Azul', size: 'M', price: null, quantity: 2 }]
  const r = await ask('¿Cuánto cuesta el buzo AURA XP SHIELD azul talle M?', { inventory })
  assert.match(r.reply, /precio.*no está cargado o confirmado/i)
  assert.doesNotMatch(r.reply, /^¡Sí! Tenemos disponible:/)
})

test('una intención explícita de compra explica el siguiente paso sin afirmar que creó un pedido', async () => {
  const inventory = [{ product_name: 'Buzo', brand: 'AURA XP', model: 'SHIELD', color: 'Negro', size: 'S', price: null, quantity: 2 }]
  const r = await ask('Quiero comprar un buzo AURA XP SHIELD negro talle S. ¿Cómo hago el pedido?', { inventory })
  assert.match(r.reply, /AURA XP.*SHIELD.*Negro.*talle S.*2 disp/i)
  assert.match(r.reply, /asesor.*confirmar el proceso de compra/i)
  assert.deepEqual(r.pending, [])
})


test('resuelve cada producto con su propio color, talle y modelo en una consulta compuesta', async () => {
  const inventory = [
    { product_name: 'Remera', brand: 'AURA XP', model: 'CORE', color: 'Rojo', size: 'XL', quantity: 2 },
    { product_name: 'Short', brand: 'AURA XP', model: 'MOTION', color: 'Negro', size: 'S', quantity: 3 },
  ]
  const r = await ask('¿Tienen remera CORE roja XL y short MOTION negro S?', { inventory })
  assert.match(r.reply, /Remera:.*CORE.*Rojo.*talle XL.*2 disp/i)
  assert.match(r.reply, /Short:.*MOTION.*Negro.*talle S.*3 disp/i)
  assert.deepEqual(r.pending, [])
})

test('un producto nuevo no hereda colores ni talles de la consulta anterior', async () => {
  const messages = [
    { direction: 'inbound', body: '¿Tienen buzo azul talle M?' },
    { direction: 'outbound', body: 'Sí, tenemos azul talle M.' },
  ]
  const inventory = [
    { product_name: 'Buzo', color: 'Azul', size: 'M', quantity: 2 },
    { product_name: 'Buzo', color: 'Negro', size: 'S', quantity: 1 },
  ]
  const r = await ask('¿Tienen buzo negro talle S?', { messages, inventory })
  assert.match(r.reply, /Negro.*talle S.*1 disp/i)
  assert.doesNotMatch(r.reply, /Azul/)
  assert.deepEqual(r.slots.colores, ['Negro'])
  assert.equal(r.slots.talle, 's')
})

test('enumera variantes disponibles cuando el cliente pide alternativas de talle', async () => {
  const messages = [
    { direction: 'inbound', body: '¿Tienen buzo azul talle S?' },
    { direction: 'outbound', body: 'No tenemos esa variante.' },
  ]
  const inventory = [
    { product_name: 'Buzo', color: 'Negro', size: 'S', quantity: 2 },
    { product_name: 'Buzo', color: 'Rojo', size: 'S', quantity: 1 },
    { product_name: 'Buzo', color: 'Azul', size: 'M', quantity: 4 },
  ]
  const r = await ask('Mostrame alternativas de buzos talle S', { messages, inventory })
  assert.match(r.reply, /Negro/)
  assert.match(r.reply, /Rojo/)
  assert.doesNotMatch(r.reply, /Azul/)
  assert.deepEqual(r.pending, [])
})


test('reconoce el modelo cuando el cliente omite la marca', async () => {
  const inventory = [
    { product_name: 'Buzo', brand: 'AURA XP', model: 'SHIELD', color: 'Azul', size: 'M', quantity: 2 },
  ]
  const r = await ask('¿Tienen buzo SHIELD azul talle M?', { inventory })
  assert.match(r.reply, /AURA XP.*SHIELD.*Azul.*talle M.*2 disp/i)
  assert.deepEqual(r.pending, [])
  assert.equal(r.slots.modelo, 'SHIELD')
  assert.equal(r.slots.marca, undefined)
})

test('builds a structured purchase item from the purchase turn, not earlier product questions', () => {
  const messages = [
    { direction: 'inbound', body: '¿Tienen buzo azul talle M?' },
    { direction: 'outbound', body: 'Sí, tenemos azul talle M.' },
    { direction: 'inbound', body: 'Quiero comprar un buzo AURA XP SHIELD negro talle S. ¿Cómo hago el pedido?' },
    { direction: 'outbound', body: 'Un asesor confirma el proceso.' },
    { direction: 'inbound', body: 'Soy Juan Pérez.' },
    { direction: 'inbound', body: 'juan.perez@example.com' },
  ]
  const inventory = [
    { id: 'blue-m', product_name: 'Buzo', brand: 'AURA XP', model: 'SHIELD', color: 'Azul', size: 'M', quantity: 4, price: null },
    { id: 'black-s', product_name: 'Buzo', brand: 'AURA XP', model: 'SHIELD', color: 'Negro', size: 'S', quantity: 2, price: null },
  ]
  const items = purchaseItemsFromMessages(messages, inventory, {
    producto: 'buzo', marca: 'AURA XP', modelo: 'SHIELD', color: 'Negro', talle: 'S',
  })
  assert.equal(items.length, 1)
  assert.equal(items[0].inventory_id, 'black-s')
  assert.equal(items[0].model, 'SHIELD')
  assert.equal(items[0].color, 'Negro')
  assert.equal(items[0].size, 'S')
  assert.equal(items[0].listed_stock, 2)
  assert.equal(items[0].stock_verified, false)
})

test('does not attach stock from a different requested variant', () => {
  const messages = [
    { direction: 'inbound', body: 'Quiero comprar buzo SHIELD negro talle S.' },
  ]
  const inventory = [
    { id: 'blue-m', product_name: 'Buzo', brand: 'AURA XP', model: 'SHIELD', color: 'Azul', size: 'M', quantity: 4 },
  ]
  const items = purchaseItemsFromMessages(messages, inventory, {
    producto: 'buzo', marca: 'AURA XP', modelo: 'SHIELD', color: 'Negro', talle: 'S',
  })
  assert.equal(items.length, 1)
  assert.equal(items[0].inventory_id, null)
  assert.equal(items[0].listed_stock, null)
  assert.equal(items[0].color, 'Negro')
  assert.equal(items[0].size, 'S')
})

test('acepta el contacto después de una intención explícita de compra y pide datos', async () => {
  const messages = [
    { direction: 'inbound', body: 'Quiero comprar un buzo AURA XP SHIELD negro talle S. ¿Cómo hago el pedido?' },
    { direction: 'outbound', body: 'Tenemos disponible. Para avanzar con el pedido, un asesor del comercio tiene que confirmar el proceso de compra. ¿Querés que te contacte por este medio?' },
  ]
  for (const message of ['Sí', 'Sí, quiero que me contacten', 'Dale, por favor', 'Claro']) {
    const r = await ask(message, { messages })
    assert.match(r.reply, /asesor te contacte/i, message)
    assert.match(r.reply, /nombre y un teléfono o email/i, message)
    assert.deepEqual(r.pending, [], message)
  }
})

test('rechazar el contacto de compra no inicia captura de datos', async () => {
  const messages = [
    { direction: 'inbound', body: 'Quiero comprar un buzo AURA XP SHIELD negro talle S.' },
    { direction: 'outbound', body: '¿Querés que te contacte por este medio?' },
  ]
  const r = await ask('No, gracias', { messages })
  assert.match(r.reply, /no hay problema/i)
  assert.deepEqual(r.pending, [])
})


test('si el cliente rechaza el chat web y elige WhatsApp, solicita el número', async () => {
  const messages = [
    { direction: 'inbound', body: 'Quiero comprar un buzo negro talle S.' },
    { direction: 'outbound', body: '¿Querés que te contacte por este medio?' },
  ]
  const r = await ask('no, por whatsapp por favor', { messages })
  assert.match(r.reply, /contactamos por WhatsApp/i)
  assert.match(r.reply, /número/i)
})

test('si el cliente ya eligió WhatsApp, vuelve a pedir el número cuando falta', async () => {
  const messages = [
    { direction: 'outbound', body: '¿A qué número de WhatsApp podemos escribirte?' },
  ]
  const r = await ask('chri@gmail.com', { messages })
  assert.match(r.reply, /número con característica/i)
})


test('se despide después de una solicitud de compra registrada sin reabrir la conversación', async () => {
  const { postPurchaseClosingReply } = await import('./engine.ts')
  const messages = [
    { direction: 'outbound', body: '¡Gracias! Tu solicitud de compra quedó registrada. Un asesor revisará el stock y te contactará por WhatsApp.' },
  ]
  for (const message of ['no, gracias', 'eso es todo', 'nada más', 'listo, gracias', 'chau']) {
    assert.match(postPurchaseClosingReply(message, messages) || '', /Gracias por tu compra.*asesor.*WhatsApp/i)
  }
  assert.equal(postPurchaseClosingReply('¿Cuándo me contactan?', messages), null)
  assert.equal(postPurchaseClosingReply('no, gracias', [{ direction: 'outbound', body: '¿Querés que te contacte un asesor?' }]), null)
})
