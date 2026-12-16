// VENTA FLOW · WhatsApp Cloud API webhook (Supabase Edge Function)
// Secrets required: META_APP_SECRET, META_VERIFY_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = { 'content-type': 'text/plain; charset=utf-8' }
const jsonHeaders = { 'content-type': 'application/json; charset=utf-8' }

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let out = 0
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return out === 0
}

async function verifySignature(rawBody: string, signature: string | null, secret: string) {
  if (!signature?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody))
  const expected = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return safeEqual(expected, signature.slice(7).toLowerCase())
}

Deno.serve(async (req) => {
  const verifyToken = Deno.env.get('META_VERIFY_TOKEN')
  const appSecret = Deno.env.get('META_APP_SECRET')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (req.method === 'GET') {
    const url = new URL(req.url)
    const mode = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const challenge = url.searchParams.get('hub.challenge')
    if (mode === 'subscribe' && verifyToken && token && safeEqual(token, verifyToken) && challenge) {
      return new Response(challenge, { status: 200, headers: corsHeaders })
    }
    return new Response('Forbidden', { status: 403, headers: corsHeaders })
  }

  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders })
  if (!appSecret || !supabaseUrl || !serviceKey) return new Response('Webhook is not configured', { status: 503, headers: corsHeaders })

  const rawBody = await req.text()
  const valid = await verifySignature(rawBody, req.headers.get('x-hub-signature-256'), appSecret)
  if (!valid) return new Response('Invalid signature', { status: 401, headers: corsHeaders })

  let payload: any
  try { payload = JSON.parse(rawBody) } catch { return new Response('Invalid JSON', { status: 400, headers: corsHeaders }) }
  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
    return new Response(JSON.stringify({ received: true, ignored: true }), { status: 200, headers: jsonHeaders })
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const results: Array<{ id: string; status: string }> = []

  for (const entry of payload.entry) {
    for (const change of (entry.changes ?? [])) {
      if (change.field !== 'messages') continue
      const value = change.value ?? {}
      const phoneNumberId = value.metadata?.phone_number_id
      if (!phoneNumberId) continue

      // The phone_number_id mapping identifies the tenant. No tenant ID is trusted from the webhook body.
      const { data: channel, error: channelError } = await supabase
        .from('whatsapp_channels').select('business_id').eq('phone_number_id', phoneNumberId).eq('is_active', true).maybeSingle()
      if (channelError) throw channelError
      if (!channel) { results.push({ id: phoneNumberId, status: 'unmapped_channel' }); continue }

      // Delivery receipts for messages sent by VENTA FLOW.
      for (const status of (value.statuses ?? [])) {
        if (!status.id || !['sent', 'delivered', 'read', 'failed'].includes(status.status)) continue
        const providerError = status.errors?.length ? JSON.stringify(status.errors).slice(0, 1000) : null
        const { data, error } = await supabase.rpc('apply_whatsapp_message_status', {
          p_business_id: channel.business_id,
          p_external_message_id: status.id,
          p_status: status.status,
          p_error_detail: providerError,
        })
        if (error) throw error
        results.push({ id: status.id, status: data ? status.status : 'status_unmatched' })
      }

      for (const message of (value.messages ?? [])) {
        if (!message.id || !message.from) continue
        const contact = (value.contacts ?? []).find((c: any) => c.wa_id === message.from)
        const profileName = contact?.profile?.name ?? null
        const body = message.text?.body ?? message.button?.text ?? message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title ?? `[${message.type ?? 'mensaje'}]`
        const { data, error } = await supabase.rpc('ingest_whatsapp_message', {
          p_business_id: channel.business_id,
          p_phone: message.from,
          p_customer_name: profileName,
          p_message_body: String(body).slice(0, 5000),
          p_external_message_id: message.id,
          p_external_conversation_id: message.from,
          p_received_at: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : new Date().toISOString(),
          p_message_type: message.type ?? 'unknown',
        })
        if (error) throw error
        results.push({ id: message.id, status: data?.status ?? 'stored' })
      }
    }
  }

  return new Response(JSON.stringify({ received: true, processed: results.length }), { status: 200, headers: jsonHeaders })
})
