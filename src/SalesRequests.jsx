import React, { useCallback, useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { Check, ClipboardList, RefreshCw, ShieldCheck } from 'lucide-react'
import './sales-requests.css'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null

const statuses = {
  received: 'Solicitud recibida',
  verifying: 'Verificando stock',
  stock_verified: 'Stock verificado',
  awaiting_customer: 'Pendiente del cliente',
  confirmed: 'Pedido confirmado',
  unavailable: 'Sin disponibilidad',
  cancelled: 'Cancelada',
}
const dateLabel = value => new Date(value).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' })
const money = value => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(Number(value) || 0)

export default function SalesRequests({ business }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [drafts, setDrafts] = useState({})
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!supabase || !business?.id) { setLoading(false); return }
    setLoading(true)
    setError('')
    try {
      const { data, error: requestError } = await supabase.from('sales_requests')
        .select('id,customer_id,opportunity_id,items,status,source,preferred_contact_channel,stock_verified,stock_verified_at,confirmed_total,currency,vendor_notes,created_at')
        .eq('business_id', business.id).order('created_at', { ascending: false }).limit(100)
      if (requestError) throw requestError
      const rows = data || []
      const customerIds = [...new Set(rows.map(row => row.customer_id).filter(Boolean))]
      let customers = []
      if (customerIds.length) {
        const { data: customerRows, error: customerError } = await supabase.from('customers')
          .select('id,name,email,phone').eq('business_id', business.id).in('id', customerIds)
        if (customerError) throw customerError
        customers = customerRows || []
      }
      const byId = new Map(customers.map(customer => [customer.id, customer]))
      setRequests(rows.map(row => ({ ...row, customer: byId.get(row.customer_id) || { name: 'Cliente' } })))
      setDrafts(Object.fromEntries(rows.map(row => [row.id, {
        total: row.confirmed_total == null ? '' : String(row.confirmed_total),
        notes: row.vendor_notes || '',
      }])))
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las solicitudes.')
    } finally {
      setLoading(false)
    }
  }, [business?.id])

  useEffect(() => { load() }, [load])

  const update = async (row, patch) => {
    if (!supabase || busyId) return
    setBusyId(row.id)
    try {
      const { error: updateError } = await supabase.from('sales_requests').update({
        ...patch, updated_at: new Date().toISOString(),
      }).eq('business_id', business.id).eq('id', row.id)
      if (updateError) throw updateError
      await load()
    } catch (err) {
      setError(err.message || 'No se pudo actualizar la solicitud.')
    } finally {
      setBusyId('')
    }
  }

  const saveVendorDetails = row => update(row, {
    confirmed_total: drafts[row.id]?.total === '' ? null : Number(drafts[row.id]?.total),
    vendor_notes: drafts[row.id]?.notes || null,
  })

  const verifyStock = async row => {
    const { data } = await supabase.auth.getUser()
    await update(row, {
      stock_verified: true,
      stock_verified_at: new Date().toISOString(),
      verified_by: data?.user?.id || null,
      status: 'stock_verified',
    })
  }

  const startVerification = row => update(row, { status: 'verifying' })
  const contactPending = row => update(row, { status: 'awaiting_customer' })
  const confirm = row => update(row, { status: 'confirmed' })
  const unavailable = row => update(row, { status: 'unavailable' })

  const openContact = row => {
    const phone = String(row.customer?.phone || '').replace(/\D/g, '')
    if (phone) window.open('https://wa.me/' + phone, '_blank', 'noopener,noreferrer')
    else if (row.customer?.email) window.location.href = 'mailto:' + row.customer.email
  }

  return <div className="sales-requests-page">
    <div className="page-heading">
      <div>
        <div className="eyebrow">GESTIÓN COMERCIAL</div>
        <h1>Pedidos y solicitudes</h1>
        <p>Revisá las compras que FLOWY recibió y completá la validación antes de confirmar una venta.</p>
      </div>
      <button type="button" className="outline-btn" onClick={load} disabled={loading}><RefreshCw size={15}/> Actualizar</button>
    </div>
    <section className="panel sales-request-intro">
      <div className="sales-request-icon"><ClipboardList size={20}/></div>
      <div><b>Solicitudes pendientes de validación</b><p>El stock mostrado es una referencia del inventario al momento de la solicitud. Verificá las unidades reales con el comercio antes de contactar al cliente. FLOWY no reserva ni descuenta inventario.</p></div>
    </section>
    {error && <div className="sales-request-error" role="alert">{error}</div>}
    {loading ? <div className="inbox-empty">Cargando solicitudes…</div> : requests.length ? <div className="sales-request-list">
      {requests.map(row => <article className="panel sales-request-card" key={row.id}>
        <div className="sales-request-head">
          <div><div className="eyebrow">SOLICITUD · {row.id.slice(0, 8).toUpperCase()}</div><h2>{row.customer?.name || 'Cliente'}</h2><p>{row.customer?.email || row.customer?.phone || 'Sin dato de contacto'} · {dateLabel(row.created_at)}</p></div>
          <div className="sales-request-head-meta"><span className={'sales-request-status status-' + row.status}>{statuses[row.status] || row.status}</span><span className="sales-request-contact-channel">Contacto preferido: {row.preferred_contact_channel === 'whatsapp' ? 'WhatsApp' : row.preferred_contact_channel === 'email' ? 'Email' : 'Chat web'}</span></div>
        </div>
        <div className="sales-request-items">
          {(row.items || []).map((item, index) => <div className="sales-request-item" key={row.id + '-' + index}>
            <div><b>{[item.product_name, item.brand, item.model].filter(Boolean).join(' · ')}</b><span>{[item.color, item.size ? 'Talle ' + item.size : ''].filter(Boolean).join(' · ') || 'Variante no especificada'}</span></div>
            <div className="sales-request-item-meta"><b>{item.quantity || 1} u.</b><small>Stock registrado: {item.listed_stock == null ? 'Sin coincidencia exacta' : item.listed_stock}</small><small>Precio registrado: {item.listed_price == null ? 'Sin confirmar' : money(item.listed_price)}</small></div>
          </div>)}
        </div>
        <div className="sales-request-details">
          <label>Precio / total confirmado (ARS)<input type="number" min="0" step="0.01" value={drafts[row.id]?.total ?? ''} onChange={event => setDrafts(prev => ({ ...prev, [row.id]: { ...prev[row.id], total: event.target.value } }))} placeholder="A confirmar"/></label>
          <label>Notas del vendedor<textarea rows="2" value={drafts[row.id]?.notes ?? ''} onChange={event => setDrafts(prev => ({ ...prev, [row.id]: { ...prev[row.id], notes: event.target.value } }))} placeholder="Stock revisado, plazo, entrega o condiciones…"/></label>
        </div>
        <div className="sales-request-footer">
          <span><ShieldCheck size={14}/> {row.stock_verified ? 'Stock verificado por el comercio' : 'Stock pendiente de verificación'} · Origen: {row.source}</span>
          <div className="sales-request-actions">
            <button type="button" className="outline-btn" disabled={busyId === row.id} onClick={() => saveVendorDetails(row)}>Guardar datos</button>
            <button type="button" className="outline-btn" disabled={busyId === row.id} onClick={() => openContact(row)}>Contactar cliente</button>
            {!row.stock_verified && row.status === 'received' && <button type="button" className="outline-btn" disabled={busyId === row.id} onClick={() => startVerification(row)}>Comenzar verificación</button>}{!row.stock_verified && <button type="button" className="primary-btn" disabled={busyId === row.id} onClick={() => verifyStock(row)}><Check size={15}/> Verificar stock</button>}
            {row.stock_verified && row.status !== 'confirmed' && <button type="button" className="primary-btn" disabled={busyId === row.id} onClick={() => contactPending(row)}>Esperando respuesta</button>}
            {row.stock_verified && row.status !== 'confirmed' && <button type="button" className="outline-btn" disabled={busyId === row.id} onClick={() => confirm(row)}>Confirmar pedido</button>}
            {!row.stock_verified && <button type="button" className="outline-btn" disabled={busyId === row.id} onClick={() => unavailable(row)}>Sin disponibilidad</button>}
          </div>
        </div>
      </article>)}
    </div> : <section className="panel sales-request-empty"><ClipboardList size={28}/><h2>Todavía no hay solicitudes de compra</h2><p>Cuando un cliente de una tienda o comercio manifieste intención de compra y comparta sus datos de contacto, FLOWY generará una ficha para el vendedor.</p></section>}
  </div>
}
