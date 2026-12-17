import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decide } from './engine.ts'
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
