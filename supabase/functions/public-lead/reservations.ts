import { normalize } from './engine.ts'

type ChatMessage = { direction?: string; body?: string }
type Service = { id: string; name: string; duration_minutes: number; buffer_minutes: number; is_active: boolean; requires_party_size: boolean }
type Resource = { id: string; name: string; is_active: boolean; capacity: number }
type Hour = { service_id: string | null; resource_id: string; weekday: number; opens_at: string; closes_at: string }
type Exception = { service_id: string | null; resource_id: string; is_closed: boolean; opens_at: string | null; closes_at: string | null }
type Contact = { name?: string | null; phone?: string | null; email?: string | null }

const weekdays: Record<string, number> = {
  domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6,
}
const pad = (n: number) => String(n).padStart(2, '0')
const dateKey = (y: number, m: number, d: number) => y + '-' + pad(m) + '-' + pad(d)
const plusDays = (date: string, amount: number) => {
  const [y,m,d] = date.split('-').map(Number)
  const x = new Date(Date.UTC(y,m-1,d+amount,12))
  return dateKey(x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate())
}
const weekdayOf = (date: string) => {
  const [y,m,d] = date.split('-').map(Number)
  return new Date(Date.UTC(y,m-1,d,12)).getUTCDay()
}
const minutes = (time: string) => {
  const [h,m] = time.slice(0,5).split(':').map(Number)
  return h*60+m
}
const clock = (n: number) => pad(Math.floor(n/60))+':'+pad(n%60)
const localIso = (date: string, time: string) => new Date(date+'T'+time+':00-03:00').toISOString()
const overlaps = (a: number,b: number,c: number,d: number) => a < d && c < b

function extractDate(messages: ChatMessage[], today: string) {
  const inbound = messages.filter(x=>x.direction==='inbound').map(x=>({raw:x.body||'',text:normalize(x.body||'')}))
  let result: string | null = null
  for (const item of inbound) {
    const {raw,text}=item
    if (/\bpasado manana\b/.test(text)) result=plusDays(today,2)
    else if (/\bmanana\b/.test(text)) result=plusDays(today,1)
    else if (/\bhoy\b/.test(text)) result=today
    const numeric=raw.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/)
    if(numeric){
      let year=numeric[3]?Number(numeric[3]):Number(today.slice(0,4))
      if(year<100)year+=2000
      const candidate=dateKey(year,Number(numeric[2]),Number(numeric[1]))
      const check=new Date(Date.UTC(year,Number(numeric[2])-1,Number(numeric[1]),12))
      if(check.getUTCFullYear()===year&&check.getUTCMonth()+1===Number(numeric[2])&&check.getUTCDate()===Number(numeric[1])){
        result=candidate
        if(!numeric[3]&&result<today)result=dateKey(year+1,Number(numeric[2]),Number(numeric[1]))
      }
    }
    for(const [name,day] of Object.entries(weekdays)){
      if(new RegExp('\\b(?:el )?'+name+'\\b').test(text)){
        let delta=(day-weekdayOf(today)+7)%7
        if(delta===0)delta=7
        if(/\b(proximo|que viene)\b/.test(text)&&delta<7)delta+=7
        result=plusDays(today,delta)
      }
    }
  }
  return result
}
function extractTime(messages: ChatMessage[]) {
  let result: string | null = null
  for(const item of messages.filter(x=>x.direction==='inbound')){
    const text=item.body||''
    const match=text.match(/\b(?:a las?\s*)?(\d{1,2})(?::|\.)(\d{2})\s*(?:hs?|horas?)?\b/) ||
      text.match(/\b(?:a las?\s*)(\d{1,2})\s*(?:hs?|horas?)?\b/) ||
      text.match(/\b(\d{1,2})\s*(?:hs|horas)\b/)
    if(match){
      const h=Number(match[1]),m=Number(match[2]||0)
      if(h>=0&&h<=23&&m>=0&&m<=59)result=pad(h)+':'+pad(m)
    }
  }
  return result
}
function hasBookingIntent(message: string, messages: ChatMessage[]) {
  const text=normalize(message)
  if(/\b(reserv(ar|a|as|o|ame)|turno(s)?|citas?|agendar|agenda(r|me)|sacar turno|pedir turno|hacer una reserva|reservame|reserven|alquilar|alquiler de (cancha|sala)|cortarme el pelo|cortar el pelo|cortarme la barba|arreglo de barba|teñirme)\b/.test(text))return true
  // Recognize natural availability questions even when the visitor does not
  // explicitly say "reservar": e.g. "¿tenés disponible para 3 personas...?"
  // or "¿hay mesa disponible?". Requiring a party size or a table reference
  // avoids hijacking ordinary product availability questions.
  const asksAvailability = /\b(disponible|disponibilidad|hay lugar|tenes lugar|tienen lugar|queda lugar)\b/.test(text)
  const mentionsPartySize = /\b\d{1,2}\s*(personas?|comensales?|cubiertos?)\b/.test(text) ||
    /\b(somos|seremos|mesa para)\s*\d{1,2}\b/.test(text)
  const mentionsTable = /\b(mesa|mesas)\b/.test(text)
  if (asksAvailability && (mentionsPartySize || mentionsTable)) return true
  const lastAssistant=[...messages].reverse().find(x=>x.direction==='outbound')?.body||''
  const lastAssistantNormalized = normalize(lastAssistant)
  if(/reserva.{0,50}confirmada|quedo confirmada/i.test(lastAssistantNormalized))return false
  // Keep the booking flow active when the visitor answers the optional contact
  // question. Without this, a phone/email reply falls through to generic contact
  // handling and the reservation is never inserted.
  const askingForBookingContact = /telefono o email|dato de contacto|contacto.*opcional|sin contacto/.test(lastAssistantNormalized)
  const hasEarlierBookingStep = messages.some(x => x.direction === 'outbound' &&
    /a nombre de quien|nombre y apellido|horario esta disponible|confirmar la reserva/.test(normalize(x.body || '')))
  if (askingForBookingContact && hasEarlierBookingStep) return true
  const askingForService = /que servicio|servicio o actividad|cual servicio|que queres reservar|que queres agendar/.test(lastAssistantNormalized)
  if (askingForService) return true
  return /reserva|turno|cita|disponibilidad|horario disponible|a nombre de quien|que dia|que fecha|que horario|consultar otra fecha/i.test(lastAssistantNormalized)
}
function extractPartySize(messages: ChatMessage[]): number | null {
  const inbound = messages.filter(x => x.direction === 'inbound')
  for (const item of [...inbound].reverse()) {
    const text = normalize(item.body || '')
    const match = text.match(/\b(\d{1,2})\s*(?:personas?|comensales?|cubiertos?|adultos?)\b/) ||
      text.match(/\b(?:somos|seremos|mesa para|reserva para)\s*(\d{1,2})\b/)
    if (match) {
      const size = Number(match[1])
      if (size >= 1 && size <= 100) return size
    }
  }
  const lastAssistant = normalize([...messages].reverse().find(x => x.direction === 'outbound')?.body || '')
  if (/cuantas personas|cantidad de personas|para cuantas/.test(lastAssistant)) {
    const lastInbound = [...inbound].reverse().find(x => x.body?.trim())
    const bare = (lastInbound?.body || '').trim().match(/^(\d{1,2})$/)
    if (bare && Number(bare[1]) >= 1 && Number(bare[1]) <= 100) return Number(bare[1])
  }
  return null
}
function extractGuestName(messages: ChatMessage[], contact: Contact) {
  if (contact.name?.trim()) return contact.name.trim()
  let promptIndex = -1
  for (let i = 0; i < messages.length; i++) {
    const item = messages[i]
    if (item.direction === 'outbound' && /a nombre de quien|nombre y apellido/.test(normalize(item.body || ''))) promptIndex = i
  }
  if (promptIndex >= 0) {
    const answer = messages.slice(promptIndex + 1).find(x => x.direction === 'inbound' && x.body?.trim() && !/@/.test(x.body || '') && !/\d{7,}/.test(x.body || '') && !/^(sin contacto|no gracias|prefiero no)$/i.test(normalize(x.body || '')))
    if (answer) return answer.body!.trim()
  }
  return null
}
function extractService(messages: ChatMessage[], services: Service[]) {
  const text=' '+normalize(messages.filter(x=>x.direction==='inbound').map(x=>x.body||'').join(' '))+' '
  const direct=services.find(s=>text.includes(normalize(s.name)))
  if(direct)return direct

  // Common ways customers describe a service without using its configured name.
  const aliases:Array<{service:RegExp;phrases:RegExp}>=[
    {service:/corte|peluqueria/,phrases:/\b(cortarme el pelo|cortar el pelo|corte de cabello|peluqueria)\b/},
    {service:/barba/,phrases:/\b(cortarme la barba|arreglarme la barba|arreglo de barba|afeitarme)\b/},
    {service:/coloracion|color/,phrases:/\b(tenirme|tintura|tenir el pelo|coloracion)\b/},
  ]
  for(const alias of aliases){
    if(alias.phrases.test(text)){
      const match=services.find(s=>alias.service.test(normalize(s.name)))
      if(match)return match
    }
  }
  return null
}

export async function handlePublicBooking(input: {
  supabase: any; businessId: string; messages: ChatMessage[]; message: string; contact: Contact; today: string
}): Promise<string | null> {
  const {supabase,businessId,messages,message,contact,today}=input
  if(!hasBookingIntent(message,messages))return null

  const {data:serviceRows,error:serviceError}=await supabase.from('business_services')
    .select('id,name,duration_minutes,buffer_minutes,is_active,requires_party_size').eq('business_id',businessId).eq('is_active',true).order('name')
  if(serviceError){console.error('Booking services lookup failed:',serviceError.message);return 'En este momento no puedo consultar las reservas. ¿Podés intentar nuevamente más tarde?'}
  const services=(serviceRows||[]) as Service[]
  if(!services.length)return 'Todavía no tenemos servicios o actividades habilitados para reservar. Si querés, puedo tomar tu consulta para que el comercio te responda.'

  const lastAssistantText=normalize([...messages].reverse().find(x=>x.direction==='outbound')?.body||'')
  if(/consultar otra fecha/.test(lastAssistantText)&&/^(si|dale|claro|por supuesto)$/.test(normalize(message)))return 'Dale. ¿Qué otra fecha te queda bien?'
  const selectedService=extractService(messages,services)||(services.length===1?services[0]:null)
  if(!selectedService){
    return '¡Claro! ¿Qué servicio o actividad querés reservar? Tenemos: '+services.map(x=>x.name).join(', ')+'.'
  }

  const {data:resourceRows,error:resourceError}=await supabase.from('business_booking_resources')
    .select('id,name,is_active,capacity').eq('business_id',businessId).eq('is_active',true).order('name')
  if(resourceError){console.error('Booking resources lookup failed:',resourceError.message);return 'No pude consultar los recursos disponibles en este momento. ¿Probamos nuevamente?'}
  const resources=(resourceRows||[]) as Resource[]
  if(!resources.length)return 'Todavía no hay profesionales, espacios o recursos habilitados para tomar reservas. El comercio tiene que configurarlos primero.'

  const {data:mappings,error:mappingError}=await supabase.from('business_service_resources')
    .select('resource_id').eq('business_id',businessId).eq('service_id',selectedService.id)
  if(mappingError){console.error('Booking service mapping lookup failed:',mappingError.message);return 'No pude consultar la disponibilidad en este momento.'}
  const allowedIds=(mappings||[]).length?(mappings||[]).map((x:any)=>x.resource_id):resources.map(x=>x.id)
  let eligible=resources.filter(x=>allowedIds.includes(x.id))
  // Si el cliente nombra a un profesional, se ofrecen solo sus horarios.
  const words=(value:string)=>' '+normalize(value).replace(/[.,;:!?¡¿]/g,' ').replace(/\s+/g,' ').trim()+' '
  const named=[...messages].reverse().filter(x=>x.direction==='inbound')
    .map(m=>eligible.filter(x=>words(m.body||'').includes(words(x.name)))).find(x=>x.length)
  if(named)eligible=named
  if(!eligible.length)return 'No hay recursos habilitados para ese servicio. El comercio tiene que revisar su configuración.'

  const date=extractDate(messages,today)
  if(!date)return '¿Para qué día querés '+(/mesa/i.test(selectedService.name)?'tu mesa':'reservar '+selectedService.name)+'? Podés decirme, por ejemplo, mañana o el viernes.'
  if(date<=today)return 'Para reservar necesito una fecha futura. ¿Qué otro día te queda bien?'

  // Ask for the party size before checking availability. Restaurants need this
  // detail to continue the booking flow, and missing data must not look like a
  // fully booked day.
  const partySize=selectedService.requires_party_size?extractPartySize(messages):1
  if(selectedService.requires_party_size&&!partySize)return '¿Para cuántas personas sería la reserva?'

  const weekday=weekdayOf(date)
  const ids=eligible.map(x=>x.id)
  const [{data:hourRows,error:hourError},{data:exceptionRows,error:exceptionError}]=await Promise.all([
    supabase.from('business_booking_hours').select('service_id,resource_id,weekday,opens_at,closes_at').eq('business_id',businessId).in('resource_id',ids).eq('weekday',weekday),
    supabase.from('business_booking_exceptions').select('service_id,resource_id,is_closed,opens_at,closes_at').eq('business_id',businessId).in('resource_id',ids).eq('exception_date',date),
  ])
  if(hourError||exceptionError){console.error('Booking schedule lookup failed:',hourError?.message||exceptionError?.message);return 'No pude consultar los horarios disponibles. ¿Intentamos nuevamente?'}
  const hours=hourRows as Hour[]
  const exceptions=exceptionRows as Exception[]
  const dateStart=localIso(date,'00:00')
  const dateEnd=localIso(plusDays(date,1),'00:00')
  const {data:busyRows,error:busyError}=await supabase.from('business_reservations')
    .select('resource_id,starts_at,ends_at,status,party_size').eq('business_id',businessId).in('resource_id',ids)
    .in('status',['pending','confirmed']).lt('starts_at',dateEnd).gt('ends_at',dateStart)
  if(busyError){console.error('Booking occupancy lookup failed:',busyError.message);return 'No pude verificar los turnos ocupados. ¿Probamos nuevamente?'}
  const occupied=(busyRows||[]) as Array<{resource_id:string;starts_at:string;ends_at:string;party_size:number}>
  const duration=Number(selectedService.duration_minutes)+Number(selectedService.buffer_minutes||0)
  const options:Array<{time:string;resource:Resource;start:number;end:number}>=[]
  const windowTimes = new Map<string, Set<string>>()
  for(const resource of eligible){
    const serviceException=exceptions.find(x=>x.resource_id===resource.id&&x.service_id===selectedService.id)
    const legacyException=exceptions.find(x=>x.resource_id===resource.id&&x.service_id===null)
    const exception=serviceException||legacyException
    if(exception?.is_closed)continue
    const serviceHours=hours.filter(x=>x.resource_id===resource.id&&x.service_id===selectedService.id)
    const legacyHours=hours.filter(x=>x.resource_id===resource.id&&x.service_id===null)
    const applicableHours=serviceHours.length?serviceHours:legacyHours
    const windows=exception
      ? [{opens_at:exception.opens_at!,closes_at:exception.closes_at!}]
      : applicableHours.map(x=>({opens_at:x.opens_at,closes_at:x.closes_at}))
    for(const window of windows){
      const open=minutes(window.opens_at),close=minutes(window.closes_at)
      for(let start=open;start+duration<=close;start+=30){
        const end=start+duration
        const occupiedCapacity=occupied.filter(x=>x.resource_id===resource.id&&overlaps(start,end,minutes(new Date(x.starts_at).toLocaleTimeString('en-GB',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})),minutes(new Date(x.ends_at).toLocaleTimeString('en-GB',{timeZone:'America/Argentina/Buenos_Aires',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})))).reduce((sum,x)=>sum+(Number(x.party_size)||1),0)
        const requestedCapacity=selectedService.requires_party_size?(partySize||1):1
        if(occupiedCapacity+requestedCapacity<=(Number(resource.capacity)||1)){
          options.push({time:clock(start),resource,start,end})
          const key=clock(open)+'–'+clock(close)
          if(!windowTimes.has(key))windowTimes.set(key,new Set())
          windowTimes.get(key)!.add(clock(start))
        }
      }
    }
  }
  options.sort((a,b)=>a.start-b.start||a.resource.name.localeCompare(b.resource.name,'es'))
  const uniqueTimes=[...new Set(options.map(x=>x.time))]
  if(!uniqueTimes.length)return 'Para '+date+' no tenemos horarios disponibles para '+selectedService.name+'. ¿Querés consultar otra fecha?'
  const suggestedByWindow=[...windowTimes.entries()].map(([range,set])=>{
    const times=[...set].sort()
    const picks=[times[0],times[Math.floor((times.length-1)/2)],times[times.length-1]].filter((x,i,a)=>x&&a.indexOf(x)===i)
    return range+': '+picks.join(', ')
  })
  const suggestedText=suggestedByWindow.slice(0,3).join(' · ')

  const requestedTime=extractTime(messages)
  if(!requestedTime){
    return 'Para '+selectedService.name+' el '+date+' tengo disponibilidad en estas franjas: '+suggestedText+'. ¿Qué horario preferís?'
  }
  const chosen=options.find(x=>x.time===requestedTime)
  if(!chosen){
    // When the requested time is unavailable, prioritize the closest actual
    // slots across all eligible resources instead of showing the first/middle/
    // last slot of each opening window (which can be far from the requested time).
    const requestedMinutes=minutes(requestedTime)
    const nearestTimes=[...new Set(options
      .map(x=>x.time)
      .sort((a,b)=>{
        const distanceA=Math.abs(minutes(a)-requestedMinutes)
        const distanceB=Math.abs(minutes(b)-requestedMinutes)
        return distanceA-distanceB||minutes(a)-minutes(b)
      }))]
      .slice(0,5)
    return 'A las '+requestedTime+' no tengo disponibilidad para '+selectedService.name+'. Los horarios más cercanos disponibles son: '+nearestTimes.join(', ')+'. ¿Cuál te sirve?'
  }
  const guestName=extractGuestName(messages,contact)
  const lastAssistant=normalize([...messages].reverse().find(x=>x.direction==='outbound')?.body||'')
  if(!guestName){
    if(!/nombre|a nombre/.test(lastAssistant))return 'Ese horario está disponible. ¿A nombre de quién registro la reserva?'
    return 'Perfecto. Para confirmar la reserva, ¿me decís tu nombre y apellido?'
  }
  const hasContact=Boolean(contact.phone||contact.email)
  const contactWasRequested=/telefono o email|dato de contacto|contacto.*opcional|sin contacto/.test(lastAssistant)
  const declinedContact=/^(no|no gracias|prefiero no|sin contacto|no quiero|paso)$/i.test(normalize(message))
  if(!hasContact&&!contactWasRequested)return 'Gracias, '+guestName+'. ¿Querés dejar un teléfono o email de contacto? Es opcional; si preferís no compartirlo, decime "sin contacto".'
  if(!hasContact&&contactWasRequested&&!declinedContact)return 'No llegué a identificar un teléfono o email. Si preferís no dejarlo, decime "sin contacto" y confirmo la reserva.'
  const startAt=localIso(date,requestedTime)
  const endAt=localIso(date,clock(chosen.end))
  const {error:insertError}=await supabase.from('business_reservations').insert({
    business_id:businessId,service_id:selectedService.id,resource_id:chosen.resource.id,
    guest_name:guestName,guest_phone:contact.phone||null,guest_email:contact.email||null,party_size:partySize,
    starts_at:startAt,ends_at:endAt,status:'confirmed',source:'web',
  })
  if(insertError){
    if(insertError.code==='23P01')return 'Ese horario acaba de ocuparse. Los horarios que siguen disponibles son: '+uniqueTimes.filter(x=>x!==requestedTime).slice(0,6).join(', ')+'. ¿Cuál preferís?'
    console.error('Public booking insert failed:',insertError.message)
    return 'No pude confirmar la reserva en este momento. ¿Querés que lo intentemos nuevamente?'
  }
  return '¡Listo, '+guestName+'! Tu reserva de '+selectedService.name+' para '+partySize+' '+(partySize===1?'persona':'personas')+' quedó confirmada para el '+date+' a las '+requestedTime+'.'
}
