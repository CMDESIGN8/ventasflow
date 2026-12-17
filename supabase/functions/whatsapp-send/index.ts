// VENTA FLOW · Authenticated official WhatsApp Cloud API sender
// Secrets: META_ACCESS_TOKEN, META_GRAPH_API_VERSION, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'content-type': 'application/json; charset=utf-8',
  'vary': 'origin',
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const metaToken = Deno.env.get('META_ACCESS_TOKEN')
  const graphVersion = Deno.env.get('META_GRAPH_API_VERSION')

  if (!supabaseUrl || !serviceKey || !metaToken || !graphVersion || !/^v\d+\.\d+$/.test(graphVersion)) {
    return json({ error: 'El envío oficial de WhatsApp no está configurado en el servidor.' }, 503)
  }

  const authorization = req.headers.get('authorization') || ''
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  if (!match) return json({ error: 'Necesitás iniciar sesión para enviar mensajes.' }, 401)

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: authData, error: authError } = await supabase.auth.getUser(match[1])
  const user = authData?.user
  if (authError || !user) return json({ error: 'La sesión no es válida. Volvé a iniciar sesión.' }, 401)

  let payload: Record<string, unknown>
  try {
    const raw = await req.text()
    if (raw.length > 12000) return json({ error: 'El mensaje es demasiado extenso.' }, 413)
    payload = JSON.parse(raw)
  } catch {
    return json({ error: 'Solicitud inválida.' }, 400)
  }

  const businessId = typeof payload.business_id === 'string' ? payload.business_id : ''
  const conversationId = typeof payload.conversation_id === 'string' ? payload.conversation_id : ''
  const body = typeof payload.text === 'string' ? payload.text.trim() : ''

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conversationId)
    || !body || body.length > 4096) {
    return json({ error: 'Revisá el comercio, la conversación y el texto (máximo 4096 caracteres).' }, 400)
  }

  // The authenticated user must be the owner of the requested tenant.
  const { data: membership, error: membershipError } = await supabase
    .from('business_members')
    .select('business_id')
    .eq('business_id', businessId)
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .maybeSingle()

  if (membershipError || !membership) return json({ error: 'No tenés permiso para enviar mensajes desde este comercio.' }, 403)

  const { data: conversation, error: conversationError } = await supabase
    .from('conversations')
    .select('id, business_id, customer_id, channel, status')
    .eq('id', conversationId)
    .eq('business_id', businessId)
    .maybeSingle()

  if (conversationError || !conversation) return json({ error: 'No encontramos esta conversación en tu comercio.' }, 404)
  if (conversation.channel !== 'whatsapp') return json({ error: 'El envío oficial solo está disponible para conversaciones de WhatsApp.' }, 400)
  if (conversation.status !== 'open') return json({ error: 'Esta conversación está cerrada. Abrila nuevamente antes de responder.' }, 409)

  const [{ data: customer, error: customerError }, { data: channel, error: channelError }, { data: lastInbound, error: inboundError }] = await Promise.all([
    supabase.from('customers').select('id,name,phone').eq('id', conversation.customer_id).eq('business_id', businessId).maybeSingle(),
    supabase.from('whatsapp_channels').select('phone_number_id,is_active').eq('business_id', businessId).eq('is_active', true).maybeSingle(),
    supabase.from('messages').select('received_at').eq('business_id', businessId).eq('conversation_id', conversationId).eq('direction', 'inbound').order('received_at', { ascending: false }).limit(1).maybeSingle(),
  ])

  if (customerError || !customer) return json({ error: 'No encontramos el contacto asociado.' }, 404)
  if (channelError || !channel?.phone_number_id) return json({ error: 'Este comercio no tiene un número de WhatsApp activo.' }, 409)
  if (inboundError) return json({ error: 'No pudimos validar la ventana de atención de WhatsApp.' }, 500)

  const lastInboundAt = lastInbound?.received_at ? new Date(lastInbound.received_at).getTime() : 0
  if (!lastInboundAt || Number.isNaN(lastInboundAt) || Date.now() - lastInboundAt > 24 * 60 * 60 * 1000) {
    return json({
      error: 'La ventana de atención de 24 horas venció. Para volver a contactar al cliente necesitás enviar una plantilla aprobada por Meta.',
      code: 'template_required',
    }, 409)
  }

  const recipient = String(customer.phone || '').replace(/\D/g, '')
  if (recipient.length < 8 || recipient.length > 15) return json({ error: 'El teléfono del cliente no tiene un formato internacional válido.' }, 400)

  // Create a pending local record before calling Meta to avoid sending without an audit trail.
  const sentAt = new Date().toISOString()
  const { data: pendingMessage, error: insertError } = await supabase
    .from('messages')
    .insert({
      business_id: businessId,
      conversation_id: conversationId,
      direction: 'outbound',
      author: 'human',
      message_type: 'text',
      body,
      status: 'pending',
      received_at: sentAt,
    })
    .select('id,direction,author,message_type,body,status,received_at')
    .single()

  if (insertError || !pendingMessage) {
    console.error('Could not create pending WhatsApp message:', insertError?.message)
    return json({ error: 'No pudimos preparar el mensaje para enviarlo. Intentá nuevamente.' }, 500)
  }

  let metaResponse: Response
  let metaData: any
  try {
    metaResponse = await fetch(`https://graph.facebook.com/${graphVersion}/${channel.phone_number_id}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${metaToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient,
        type: 'text',
        text: { preview_url: false, body },
      }),
    })
    metaData = await metaResponse.json()
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Network error'
    await supabase.from('messages').update({ status: 'failed', error_detail: detail.slice(0, 1000) }).eq('id', pendingMessage.id).eq('business_id', businessId)
    return json({ error: 'No pudimos conectar con WhatsApp. El mensaje no fue enviado.' }, 502)
  }

  if (!metaResponse.ok || !metaData?.messages?.[0]?.id) {
    const detail = String(metaData?.error?.message || 'Meta rechazó el mensaje').slice(0, 1000)
    await supabase.from('messages').update({ status: 'failed', error_detail: detail }).eq('id', pendingMessage.id).eq('business_id', businessId)
    const providerCode = metaData?.error?.code ? String(metaData.error.code) : undefined
    return json({
      error: providerCode === '131047'
        ? 'Meta rechazó el mensaje porque venció la ventana de atención de 24 horas. Usá una plantilla aprobada.'
        : 'WhatsApp no aceptó el mensaje. Revisá la conexión del número y los permisos de Meta.',
      code: providerCode || 'provider_rejected',
    }, 502)
  }

  const externalMessageId = String(metaData.messages[0].id)
  const { data: savedMessage, error: saveError } = await supabase
    .from('messages')
    .update({ external_message_id: externalMessageId, status: 'sent', error_detail: null })
    .eq('id', pendingMessage.id)
    .eq('business_id', businessId)
    .select('id,direction,author,message_type,body,status,received_at')
    .single()

  await supabase.from('conversations')
    .update({ last_message_at: sentAt, updated_at: sentAt })
    .eq('id', conversationId)
    .eq('business_id', businessId)

  if (saveError || !savedMessage) {
    console.error('WhatsApp accepted message but local status update failed:', saveError?.message)
    return json({ ok: true, message: pendingMessage, warning: 'WhatsApp aceptó el mensaje, pero no pudimos actualizar su estado local.' })
  }

  return json({ ok: true, message: savedMessage })
})
