import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Plus, Clock3, Users, BriefcaseBusiness, Trash2, Check, X, RefreshCw } from 'lucide-react';

const weekdays = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
const types = [['general','General'],['person','Persona'],['room','Sala'],['table','Mesa'],['court','Cancha'],['equipment','Equipo'],['other','Otro']];
const statuses = {pending:'Pendiente',confirmed:'Confirmada',cancelled:'Cancelada',completed:'Completada',no_show:'Ausente',rejected:'Rechazada'};
const localDate = d => { const x=new Date(d); return new Date(x.getTime()-x.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const timePart = d => new Date(d).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'});
const datePart = d => new Date(d).toLocaleDateString('es-AR',{weekday:'short',day:'2-digit',month:'short'});
const blankService = {name:'',description:'',duration_minutes:60,buffer_minutes:0,price:'',currency:'ARS',requires_party_size:false};
const blankResource = {name:'',resource_type:'general',capacity:1};

export default function Reservations({business,businessCategory='other',supabase,notify}) {
 const [section,setSection]=useState('agenda');
 const [services,setServices]=useState([]);
 const [resources,setResources]=useState([]);
 const [hours,setHours]=useState([]);
 const [exceptions,setExceptions]=useState([]);
 const [reservations,setReservations]=useState([]);
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [serviceDraft,setServiceDraft]=useState({...blankService,id:null});
 const [resourceDraft,setResourceDraft]=useState({...blankResource,id:null});
 const [booking,setBooking]=useState({service_id:'',resource_id:'',guest_name:'',guest_phone:'',guest_email:'',party_size:2,date:localDate(new Date()),time:'10:00',notes:''});
 const [hourResource,setHourResource]=useState('');
 const [hourService,setHourService]=useState('');
 const [templateType,setTemplateType]=useState(businessCategory==='restaurant'?'restaurant':businessCategory==='hair'?'hair':'appointments');
 const categoryTemplate=businessCategory==='restaurant'?'restaurant':businessCategory==='hair'?'hair':'appointments';
 useEffect(()=>{setTemplateType(categoryTemplate)},[categoryTemplate]);
 const [exceptionDraft,setExceptionDraft]=useState({service_id:'',resource_id:'',exception_date:localDate(new Date()),is_closed:true,opens_at:'09:00',closes_at:'18:00',note:''});
 const [filterDate,setFilterDate]=useState(localDate(new Date()));
 const [weekStart,setWeekStart]=useState(()=>{const d=new Date();const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);d.setHours(0,0,0,0);return d});
 const [error,setError]=useState('');

 const load=async()=>{
  if(!business?.id)return;
  setLoading(true);setError('');
  try{
   const [s,r,h,e,b]=await Promise.all([
    supabase.from('business_services').select('*').eq('business_id',business.id).order('name'),
    supabase.from('business_booking_resources').select('*').eq('business_id',business.id).order('name'),
    supabase.from('business_booking_hours').select('*').eq('business_id',business.id).order('weekday').order('opens_at'),
    supabase.from('business_booking_exceptions').select('*').eq('business_id',business.id).order('exception_date',{ascending:false}).limit(60),
    supabase.from('business_reservations').select('*').eq('business_id',business.id).order('starts_at',{ascending:false}).limit(100)
   ]);
   for(const x of [s,r,h,e,b])if(x.error)throw x.error;
   setServices(s.data||[]);setResources(r.data||[]);setHours(h.data||[]);setExceptions(e.data||[]);setReservations(b.data||[]);
   if((!hourResource||!r.data?.some(x=>x.id===hourResource&&x.is_active))&&r.data?.find(x=>x.is_active))setHourResource(r.data.find(x=>x.is_active).id);
   if((!hourService||!s.data?.some(x=>x.id===hourService&&x.is_active))&&s.data?.find(x=>x.is_active))setHourService(s.data.find(x=>x.is_active).id);
   if(!booking.service_id&&s.data?.[0])setBooking(p=>({...p,service_id:s.data[0].id}));
   if(!booking.resource_id&&r.data?.[0])setBooking(p=>({...p,resource_id:r.data[0].id}));
   if(!exceptionDraft.resource_id&&r.data?.[0])setExceptionDraft(p=>({...p,resource_id:r.data[0].id}));
   if(!exceptionDraft.service_id&&s.data?.[0])setExceptionDraft(p=>({...p,service_id:s.data[0].id}));
  }catch(err){setError(err.message||'No se pudieron cargar las reservas')}
  finally{setLoading(false)}
 };
 useEffect(()=>{load()},[business?.id]);
 const activeServices=services.filter(x=>x.is_active);
 useEffect(()=>{if(!activeServices.some(x=>x.id===hourService))setHourService(activeServices[0]?.id||'');},[services,hourService]);
 useEffect(()=>{if(!activeServices.some(x=>x.id===exceptionDraft.service_id))setExceptionDraft(p=>({...p,service_id:activeServices[0]?.id||''}));},[services]);
 const activeResources=resources.filter(x=>x.is_active);
 useEffect(()=>{if(!activeResources.some(x=>x.id===hourResource))setHourResource(activeResources[0]?.id||'');},[resources,hourResource]);
 const selectedService=activeServices.find(x=>x.id===booking.service_id);
 const visibleBookings=useMemo(()=>reservations.filter(x=>localDate(x.starts_at)===filterDate),[reservations,filterDate]);
 const weekDays=useMemo(()=>Array.from({length:7},(_,i)=>{const d=new Date(weekStart);d.setDate(d.getDate()+i);return d}),[weekStart]);
 const weekEnd=weekDays[6];
 const weekLabel=weekStart.toLocaleDateString('es-AR',{day:'numeric',month:'short'})+' – '+weekEnd.toLocaleDateString('es-AR',{day:'numeric',month:'short',year:'numeric'});
 const weekBookings=useMemo(()=>reservations.filter(x=>{const d=localDate(x.starts_at);return d>=localDate(weekStart)&&d<=localDate(weekEnd)}),[reservations,weekStart,weekEnd]);
 const weekConfirmed=weekBookings.filter(x=>x.status==='confirmed').length;
 const weekPending=weekBookings.filter(x=>x.status==='pending').length;
 const bookingsForDate=date=>reservations.filter(x=>localDate(x.starts_at)===date);
 const currentWeekStart=useMemo(()=>{const d=new Date();d.setDate(d.getDate()-((d.getDay()+6)%7));d.setHours(0,0,0,0);return d},[]);
 const previousWeekStart=new Date(currentWeekStart);previousWeekStart.setDate(previousWeekStart.getDate()-7);
 const shiftWeek=amount=>setWeekStart(prev=>{const next=new Date(prev);next.setDate(next.getDate()+amount*7);const target=next<previousWeekStart?previousWeekStart:next;setFilterDate(localDate(target));return target});
 const goToCurrentWeek=()=>{setWeekStart(new Date(currentWeekStart));setFilterDate(localDate(new Date()))};

 const saveService=async e=>{
  e.preventDefault();if(!serviceDraft.name.trim())return;setBusy(true);
  const payload={name:serviceDraft.name.trim(),description:serviceDraft.description.trim()||null,duration_minutes:Number(serviceDraft.duration_minutes),buffer_minutes:Number(serviceDraft.buffer_minutes)||0,price:serviceDraft.price===''?null:Number(serviceDraft.price),currency:serviceDraft.currency||'ARS',requires_party_size:!!serviceDraft.requires_party_size,updated_at:new Date().toISOString()};
  const result=serviceDraft.id
   ? await supabase.from('business_services').update(payload).eq('business_id',business.id).eq('id',serviceDraft.id)
   : await supabase.from('business_services').insert({business_id:business.id,...payload});
  setBusy(false);if(result.error){notify('No se pudo guardar el servicio: '+result.error.message);return}
  setServiceDraft({...blankService,id:null});notify(serviceDraft.id?'Servicio actualizado':'Servicio creado');load();
 };
 const editService=row=>setServiceDraft({id:row.id,name:row.name,description:row.description||'',duration_minutes:row.duration_minutes,buffer_minutes:row.buffer_minutes||0,price:row.price??'',currency:row.currency||'ARS',requires_party_size:!!row.requires_party_size});
 const toggleService=async row=>{
  const {error}=await supabase.from('business_services').update({is_active:!row.is_active,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',row.id);
  if(error){notify('No se pudo actualizar el servicio: '+error.message);return}load();
 };
 const saveResource=async e=>{
  e.preventDefault();if(!resourceDraft.name.trim())return;setBusy(true);
  const payload={name:resourceDraft.name.trim(),resource_type:resourceDraft.resource_type,capacity:Math.max(1,Math.min(1000,Number(resourceDraft.capacity)||1)),updated_at:new Date().toISOString()};
  const result=resourceDraft.id
   ? await supabase.from('business_booking_resources').update(payload).eq('business_id',business.id).eq('id',resourceDraft.id)
   : await supabase.from('business_booking_resources').insert({business_id:business.id,...payload});
  setBusy(false);if(result.error){notify('No se pudo guardar el recurso: '+result.error.message);return}
  setResourceDraft({...blankResource,id:null});notify(resourceDraft.id?'Recurso actualizado':'Recurso creado');load();
 };
 const editResource=row=>setResourceDraft({id:row.id,name:row.name,resource_type:row.resource_type||'general',capacity:row.capacity||1});
 const toggleResource=async row=>{
  const {error}=await supabase.from('business_booking_resources').update({is_active:!row.is_active,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',row.id);
  if(error){notify('No se pudo actualizar el recurso: '+error.message);return}load();
 };
 const applyTemplate=async()=>{
  const templates={
   restaurant:{resource:{name:'Salón principal',resource_type:'room',capacity:40},services:[{name:'Reserva de mesa',description:'Reserva de mesa en el salón.',duration_minutes:90,buffer_minutes:0,requires_party_size:true}]},
   hair:{resource:{name:'Profesional 1',resource_type:'person'},services:[{name:'Corte de pelo',description:'Servicio de corte.',duration_minutes:30,buffer_minutes:0,requires_party_size:false},{name:'Barba',description:'Arreglo de barba.',duration_minutes:30,buffer_minutes:0,requires_party_size:false},{name:'Coloración',description:'Servicio de coloración.',duration_minutes:90,buffer_minutes:0,requires_party_size:false}]},
   appointments:{resource:{name:'Profesional 1',resource_type:'person'},services:[{name:'Cita / consulta',description:'Turno de consulta o atención.',duration_minutes:30,buffer_minutes:0,requires_party_size:false}]}
  };
  const selected=templates[templateType];if(!selected)return;
  setBusy(true);
  try{
   let resource=resources.find(x=>x.name.toLocaleLowerCase('es')===selected.resource.name.toLocaleLowerCase('es'));
   if(resource){
    const {error}=await supabase.from('business_booking_resources').update({resource_type:selected.resource.resource_type,is_active:true,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',resource.id);
    if(error)throw error;
   }else{
    const {data,error}=await supabase.from('business_booking_resources').insert({business_id:business.id,...selected.resource}).select('*').single();
    if(error)throw error;resource=data;
   }
   const desiredNames=selected.services.map(x=>x.name.toLocaleLowerCase('es'));
   const allTemplateNames=['reserva de mesa','corte de pelo','barba','coloración','cita / consulta'];
   const obsolete=services.filter(x=>allTemplateNames.includes((x.name||'').toLocaleLowerCase('es'))&&!desiredNames.includes((x.name||'').toLocaleLowerCase('es'))&&x.is_active);
   for(const old of obsolete){
    const {error}=await supabase.from('business_services').update({is_active:false,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',old.id);
    if(error)throw error;
   }
   const saved=[];
   for(const item of selected.services){
    const existing=services.find(x=>(x.name||'').toLocaleLowerCase('es')===item.name.toLocaleLowerCase('es'));
    let row;
    if(existing){
     const {data,error}=await supabase.from('business_services').update({...item,is_active:true,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',existing.id).select('*').single();
     if(error)throw error;row=data;
    }else{
     const {data,error}=await supabase.from('business_services').insert({business_id:business.id,...item}).select('*').single();
     if(error)throw error;row=data;
    }
    saved.push(row);
   }
   const {data:existingMappings,error:mappingReadError}=await supabase.from('business_service_resources').select('service_id,resource_id').eq('business_id',business.id);
   if(mappingReadError)throw mappingReadError;
   const missing=saved.filter(service=>!(existingMappings||[]).some(x=>x.service_id===service.id&&x.resource_id===resource.id)).map(service=>({business_id:business.id,service_id:service.id,resource_id:resource.id}));
   if(missing.length){const {error}=await supabase.from('business_service_resources').insert(missing);if(error)throw error}
   setHourResource(resource.id);setHourService(saved[0]?.id||'');
   notify('Plantilla actualizada. Se conservaron tus reservas y servicios personalizados; revisá los horarios.');
   setSection('hours');await load();
  }catch(err){notify('No se pudo actualizar la plantilla: '+err.message);await load()}
  finally{setBusy(false)}
 };
 const saveHours=async e=>{
  e.preventDefault();if(!hourResource||!hourService)return;setBusy(true);
  const {error:delError}=await supabase.from('business_booking_hours').delete().eq('business_id',business.id).eq('resource_id',hourResource).eq('service_id',hourService);
  if(delError){setBusy(false);notify('No se pudo reemplazar el horario: '+delError.message);return}
  const rows=weekdays.map((_,weekday)=>({weekday,enabled:weekday>=1&&weekday<=5,opens_at:'09:00',closes_at:'18:00'}));
  const selected=rows.filter(x=>x.enabled).map(x=>({business_id:business.id,service_id:hourService,resource_id:hourResource,weekday:x.weekday,opens_at:x.opens_at,closes_at:x.closes_at}));
  const {error}=selected.length?await supabase.from('business_booking_hours').insert(selected):{error:null};
  setBusy(false);if(error){notify('No se pudo guardar el horario: '+error.message);return}notify('Horario semanal guardado');load();
 };
 const [hoursDraft,setHoursDraft]=useState({});
 useEffect(()=>{const next={};for(let d=0;d<7;d++){const rows=hours.filter(x=>x.resource_id===hourResource&&x.service_id===hourService&&x.weekday===d);next[d]={enabled:rows.length>0,intervals:rows.length?rows.map(row=>({opens_at:row.opens_at.slice(0,5),closes_at:row.closes_at.slice(0,5)})):[{opens_at:'09:00',closes_at:'18:00'}]}}setHoursDraft(next)},[hours,hourResource,hourService]);
 const updateDay=(weekday,index,field,value)=>setHoursDraft(prev=>({...prev,[weekday]:{...prev[weekday],intervals:prev[weekday].intervals.map((item,i)=>i===index?{...item,[field]:value}:item)}}));
 const addInterval=weekday=>setHoursDraft(prev=>({...prev,[weekday]:{...prev[weekday],enabled:true,intervals:[...prev[weekday].intervals,{opens_at:'20:00',closes_at:'23:59'}]}}));
 const removeInterval=(weekday,index)=>setHoursDraft(prev=>({...prev,[weekday]:{...prev[weekday],intervals:prev[weekday].intervals.filter((_,i)=>i!==index)}}));
 const persistHours=async e=>{
  e.preventDefault();if(!hourResource||!hourService)return;
  const rows=Object.entries(hoursDraft).filter(([,v])=>v.enabled).flatMap(([day,v])=>v.intervals.map(interval=>({business_id:business.id,service_id:hourService,resource_id:hourResource,weekday:Number(day),opens_at:interval.opens_at,closes_at:interval.closes_at})));
  if(rows.some(x=>x.closes_at<=x.opens_at)){notify('Cada franja debe cerrar después de su apertura');return}
  const grouped={};for(const row of rows){const key=row.weekday;(grouped[key]??=[]).push(row)}
  if(Object.values(grouped).some(list=>list.some((x,i)=>list.some((y,j)=>i!==j&&x.opens_at<y.closes_at&&y.opens_at<x.closes_at)))){notify('Las franjas de un mismo día no pueden superponerse');return}
  setBusy(true);const {error:delError}=await supabase.from('business_booking_hours').delete().eq('business_id',business.id).eq('resource_id',hourResource).eq('service_id',hourService);
  if(delError){setBusy(false);notify('No se pudo guardar el horario: '+delError.message);return}
  const {error}=rows.length?await supabase.from('business_booking_hours').insert(rows):{error:null};setBusy(false);
  if(error){notify('No se pudo guardar el horario: '+error.message);return}notify('Disponibilidad semanal actualizada');load();
 };
 const saveException=async e=>{
  e.preventDefault();setBusy(true);
  const payload={business_id:business.id,service_id:exceptionDraft.service_id,resource_id:exceptionDraft.resource_id,exception_date:exceptionDraft.exception_date,is_closed:exceptionDraft.is_closed,opens_at:exceptionDraft.is_closed?null:exceptionDraft.opens_at,closes_at:exceptionDraft.is_closed?null:exceptionDraft.closes_at,note:exceptionDraft.note.trim()||null};
  const {error:deleteError}=await supabase.from('business_booking_exceptions').delete().eq('business_id',business.id).eq('service_id',exceptionDraft.service_id).eq('resource_id',exceptionDraft.resource_id).eq('exception_date',exceptionDraft.exception_date);
  if(deleteError){setBusy(false);notify('No se pudo actualizar la excepción: '+deleteError.message);return}
  const {error}=await supabase.from('business_booking_exceptions').insert(payload);
  setBusy(false);if(error){notify('No se pudo guardar la excepción: '+error.message);return}notify('Excepción de agenda guardada');load();
 };
 const createBooking=async e=>{
  e.preventDefault();if(!selectedService||!booking.resource_id||!booking.guest_name.trim())return;
  const start=new Date(booking.date+'T'+booking.time+':00');
  const end=new Date(start.getTime()+Number(selectedService.duration_minutes)*60000);
  if(Number.isNaN(start.getTime())){notify('Revisá la fecha y la hora');return}
  setBusy(true);
  const {error}=await supabase.from('business_reservations').insert({business_id:business.id,service_id:booking.service_id,resource_id:booking.resource_id,guest_name:booking.guest_name.trim(),guest_phone:booking.guest_phone.trim()||null,guest_email:booking.guest_email.trim()||null,party_size:Number(booking.party_size)||1,starts_at:start.toISOString(),ends_at:end.toISOString(),status:'confirmed',source:'dashboard',notes:booking.notes.trim()||null});
  setBusy(false);if(error){notify(error.code==='23P01'?'Ese recurso ya tiene una reserva en ese horario. Elegí otro horario.':'No se pudo crear la reserva: '+error.message);return}
  setBooking(p=>({...p,guest_name:'',guest_phone:'',guest_email:'',party_size:2,notes:''}));notify('Reserva confirmada');load();
 };
 const setStatus=async(row,status)=>{
  const {error}=await supabase.from('business_reservations').update({status,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',row.id);
  if(error){notify('No se pudo actualizar la reserva: '+error.message);return}notify('Reserva actualizada');load();
 };
 const serviceName=id=>services.find(x=>x.id===id)?.name||'Servicio';
 const resourceName=id=>resources.find(x=>x.id===id)?.name||'Recurso';
 const tabs=[['agenda','Agenda'],['services','Servicios'],['resources','Recursos'],['hours','Horarios'],['exceptions','Excepciones']];
 return <div className="reservations-page">
  <div className="page-heading"><div><div className="eyebrow">GESTIÓN DE TURNOS Y DISPONIBILIDAD</div><h1>Reservas</h1><p>Configurá servicios, recursos y horarios para administrar reservas de tu comercio.</p></div><button className="outline-btn" onClick={load}><RefreshCw size={14}/> Actualizar</button></div>
  <section className="panel settings-card reservation-template"><div className="settings-section-heading"><div className="settings-icon"><BriefcaseBusiness/></div><div><h2>Plantillas por rubro</h2><p>Elegí una base de servicios y recursos. Podés volver a aplicarla cuando cambies el rubro.</p></div></div><div className="reservation-template-controls"><label>Plantilla<select value={templateType} onChange={e=>setTemplateType(e.target.value)}><option value="restaurant">Restaurante</option><option value="hair">Peluquería</option><option value="appointments">Citas / consultas</option></select></label><button className="primary-btn" type="button" disabled={busy||loading} onClick={applyTemplate}>{busy?'Actualizando…':services.length||resources.length?'Aplicar / actualizar plantilla':'Crear configuración inicial'}</button></div><small className="help-text">Al cambiar de plantilla, FLOWY actualiza los servicios estándar, desactiva los estándar que ya no correspondan y conserva servicios personalizados, reservas e historial. Después revisá los horarios.</small></section>
  <div className="reservation-tabs">{tabs.map(([id,label])=><button key={id} className={section===id?'active':''} onClick={()=>setSection(id)}>{label}</button>)}</div>
  {error&&<div className="reservation-error">{error}</div>}
  {loading&&<div className="inbox-empty">Cargando configuración de reservas…</div>}
  {!loading&&section==='agenda'&&<div className="reservation-grid">
   <section className="panel settings-card"><div className="settings-icon"><Plus/></div><h2>Nueva reserva</h2><p>Las reservas creadas desde el panel quedan confirmadas.</p>
    {!activeServices.length||!activeResources.length?<div className="reservation-error">Primero necesitás crear al menos un servicio y un recurso.</div>:<form className="reservation-form" onSubmit={createBooking}>
     <label>Servicio<select value={booking.service_id} onChange={e=>setBooking(p=>({...p,service_id:e.target.value}))}>{activeServices.map(x=><option key={x.id} value={x.id}>{x.name} · {x.duration_minutes} min</option>)}</select></label>
     <label>Recurso<select value={booking.resource_id} onChange={e=>setBooking(p=>({...p,resource_id:e.target.value}))}>{activeResources.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     <div className="reservation-two"><label>Fecha<input type="date" required value={booking.date} onChange={e=>setBooking(p=>({...p,date:e.target.value}))}/></label><label>Hora<input type="time" required value={booking.time} onChange={e=>setBooking(p=>({...p,time:e.target.value}))}/></label></div>
     <label>Nombre del cliente<input required maxLength="120" value={booking.guest_name} onChange={e=>setBooking(p=>({...p,guest_name:e.target.value}))} placeholder="Nombre y apellido"/></label>{selectedService?.requires_party_size&&<label>Cantidad de personas<input type="number" min="1" max="100" required value={booking.party_size} onChange={e=>setBooking(p=>({...p,party_size:e.target.value}))}/></label>}
     <label>Teléfono<input value={booking.guest_phone} onChange={e=>setBooking(p=>({...p,guest_phone:e.target.value}))} placeholder="Opcional"/></label>
     <label>Email<input type="email" value={booking.guest_email} onChange={e=>setBooking(p=>({...p,guest_email:e.target.value}))} placeholder="Opcional"/></label>
     <label>Notas<textarea rows="2" value={booking.notes} onChange={e=>setBooking(p=>({...p,notes:e.target.value}))}/></label>
     {selectedService&&<div className="reservation-hint"><Clock3 size={14}/> Duración: {selectedService.duration_minutes} minutos</div>}
     <button className="primary-btn" disabled={busy}><Plus size={15}/> Confirmar reserva</button>
    </form>}
   </section>
   <section className="panel reservation-calendar-panel">
    <div className="panel-head"><div><h2>Agenda semanal</h2><p>Tu semana activa, con acceso a la semana anterior y las próximas.</p></div><CalendarDays size={18}/></div>
    <div className="calendar-toolbar"><button className="outline-btn" onClick={()=>shiftWeek(-1)} disabled={localDate(weekStart)<=localDate(previousWeekStart)} aria-label="Semana anterior">‹</button><h3>{weekLabel}</h3><button className="outline-btn" onClick={()=>shiftWeek(1)} aria-label="Semana siguiente">›</button><button className="outline-btn calendar-today" onClick={goToCurrentWeek}>Semana actual</button></div>
    <div className="calendar-summary"><span><b>{weekBookings.length}</b> reservas de la semana</span><span><b>{weekConfirmed}</b> confirmadas</span><span><b>{weekPending}</b> pendientes</span></div>
    <div className="week-calendar">
     {weekDays.map(day=>{const key=localDate(day);const items=bookingsForDate(key);const isSelected=key===filterDate;const isToday=key===localDate(new Date());return <button type="button" key={key} className={'week-day'+(isSelected?' selected':'')+(isToday?' today':'')} onClick={()=>setFilterDate(key)}><span className="week-day-name">{day.toLocaleDateString('es-AR',{weekday:'short'})}</span><strong className="week-day-number">{day.getDate()}</strong><span className="week-day-count">{items.length?items.length+' '+(items.length===1?'reserva':'reservas'):'Libre'}</span>{items.length>0&&<span className="calendar-dots">{items.slice(0,5).map(item=><i key={item.id} className={item.status==='confirmed'?'confirmed':item.status==='pending'?'pending':'other'}/>)}</span>}</button>})}
    </div>
    <div className="calendar-legend"><span><i className="confirmed"/> Confirmadas</span><span><i className="pending"/> Pendientes</span><span><i className="other"/> Otros estados</span></div>
    <div className="calendar-day-detail"><div className="panel-head"><div><h2>Reservas del día</h2><p>{new Date(filterDate+'T12:00:00').toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</p></div></div>
     <div className="reservation-list">{visibleBookings.length?visibleBookings.map(row=><article className="reservation-row" key={row.id}><div className="reservation-time">{timePart(row.starts_at)}</div><div className="reservation-detail"><b>{row.guest_name}</b><small>{serviceName(row.service_id)} · {resourceName(row.resource_id)}</small><small>{row.party_size||1} {(row.party_size||1)===1?'persona':'personas'}</small><small>{row.guest_phone||row.guest_email||'Sin datos de contacto'}</small><span className={'status-chip '+(row.status==='confirmed'?'ready':'')}>{statuses[row.status]||row.status}</span></div><div className="reservation-actions">{row.status==='pending'&&<button className="icon-btn" title="Confirmar" onClick={()=>setStatus(row,'confirmed')}><Check size={16}/></button>}{['pending','confirmed'].includes(row.status)&&<button className="icon-btn" title="Cancelar" onClick={()=>setStatus(row,'cancelled')}><X size={16}/></button>}{row.status==='confirmed'&&<button className="icon-btn" title="Completar" onClick={()=>setStatus(row,'completed')}><Check size={16}/></button>}</div></article>):<div className="inbox-empty">No hay reservas para esta fecha.</div>}</div>
    </div>
   </section>
  </div>}
  {!loading&&section==='services'&&<div className="reservation-grid"><section className="panel settings-card"><div className="settings-icon"><BriefcaseBusiness/></div><h2>{serviceDraft.id?'Editar servicio':'Nuevo servicio'}</h2><p>Ejemplos: corte de pelo, consulta, alquiler de cancha o mesa.</p><form className="reservation-form" onSubmit={saveService}><label>Nombre *<input required value={serviceDraft.name} onChange={e=>setServiceDraft(p=>({...p,name:e.target.value}))} placeholder="Ej. Corte clásico"/></label><label>Descripción<textarea rows="2" value={serviceDraft.description} onChange={e=>setServiceDraft(p=>({...p,description:e.target.value}))}/></label><div className="reservation-two"><label>Duración (min)<input type="number" min="5" max="1440" value={serviceDraft.duration_minutes} onChange={e=>setServiceDraft(p=>({...p,duration_minutes:e.target.value}))}/></label><label>Descanso (min)<input type="number" min="0" max="240" value={serviceDraft.buffer_minutes} onChange={e=>setServiceDraft(p=>({...p,buffer_minutes:e.target.value}))}/></label></div><label>Precio (opcional)<input type="number" min="0" step="0.01" value={serviceDraft.price} onChange={e=>setServiceDraft(p=>({...p,price:e.target.value}))}/></label><label className="hours-enabled"><input type="checkbox" checked={!!serviceDraft.requires_party_size} onChange={e=>setServiceDraft(p=>({...p,requires_party_size:e.target.checked}))}/> Solicitar cantidad de personas (restaurantes)</label><div className="reservation-two"><button className="primary-btn" disabled={busy}>{serviceDraft.id?'Guardar cambios':<><Plus size={15}/> Agregar servicio</>}</button>{serviceDraft.id&&<button type="button" className="outline-btn" onClick={()=>setServiceDraft({...blankService,id:null})}>Cancelar</button>}</div></form></section><section className="panel"><h2>Servicios configurados</h2><div className="reservation-list">{services.map(row=><article className="reservation-row" key={row.id}><div className="reservation-detail"><b>{row.name}</b><small>{row.duration_minutes} min · {row.price==null?'Precio a consultar':new Intl.NumberFormat('es-AR',{style:'currency',currency:row.currency||'ARS'}).format(row.price)} · {row.is_active?'Activo':'Inactivo'}</small>{row.description&&<small>{row.description}</small>}{row.requires_party_size&&<small>Solicita cantidad de personas</small>}</div><div className="reservation-actions"><button className="outline-btn" type="button" onClick={()=>editService(row)}>Editar</button><button className="outline-btn" onClick={()=>toggleService(row)}>{row.is_active?'Desactivar':'Activar'}</button></div></article>)}</div></section></div>}
  {!loading&&section==='resources'&&<div className="reservation-grid"><section className="panel settings-card"><div className="settings-icon"><Users/></div><h2>{resourceDraft.id?'Editar recurso':'Nuevo recurso'}</h2><p>El recurso representa quién o qué se reserva: profesional, sala, cancha, mesa o equipo.</p><form className="reservation-form" onSubmit={saveResource}><label>Nombre *<input required value={resourceDraft.name} onChange={e=>setResourceDraft(p=>({...p,name:e.target.value}))} placeholder="Ej. Cancha 1"/></label><label>Tipo<select value={resourceDraft.resource_type} onChange={e=>setResourceDraft(p=>({...p,resource_type:e.target.value}))}>{types.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>Capacidad simultánea (personas)<input type="number" min="1" max="1000" required value={resourceDraft.capacity} onChange={e=>setResourceDraft(p=>({...p,capacity:e.target.value}))}/><small className="help-text">Cantidad máxima de personas que este recurso puede recibir al mismo tiempo. Para un salón, indicá el total de cubiertos.</small></label><div className="reservation-two"><button className="primary-btn" disabled={busy}>{resourceDraft.id?'Guardar cambios':<><Plus size={15}/> Agregar recurso</>}</button>{resourceDraft.id&&<button type="button" className="outline-btn" onClick={()=>setResourceDraft({...blankResource,id:null})}>Cancelar</button>}</div></form></section><section className="panel"><h2>Recursos configurados</h2><div className="reservation-list">{resources.map(row=><article className="reservation-row" key={row.id}><div className="reservation-detail"><b>{row.name}</b><small>{types.find(x=>x[0]===row.resource_type)?.[1]||'Otro'} · Capacidad: {row.capacity||1} personas · {row.is_active?'Activo':'Inactivo'}</small></div><div className="reservation-actions"><button className="outline-btn" type="button" onClick={()=>editResource(row)}>Editar</button><button className="outline-btn" onClick={()=>toggleResource(row)}>{row.is_active?'Desactivar':'Activar'}</button></div></article>)}</div></section></div>}
  {!loading&&section==='hours'&&<div className="reservation-grid"><section className="panel settings-card"><div className="settings-icon"><Clock3/></div><h2>Disponibilidad semanal</h2><p>Definí horarios independientes para cada combinación de servicio y recurso.</p><form className="reservation-form" onSubmit={persistHours}><label>Servicio<select value={hourService} onChange={e=>setHourService(e.target.value)}>{activeServices.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Recurso activo<select value={hourResource} onChange={e=>setHourResource(e.target.value)}>{activeResources.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>{weekdays.map((day,d)=><div className="hours-day" key={day}><label className="hours-enabled"><input type="checkbox" checked={!!hoursDraft[d]?.enabled} onChange={e=>setHoursDraft(prev=>({...prev,[d]:{...prev[d],enabled:e.target.checked}}))}/>{day}</label><div className="hours-intervals">{(hoursDraft[d]?.intervals||[]).map((interval,index)=><div className="hours-interval" key={index}><input type="time" disabled={!hoursDraft[d]?.enabled} value={interval.opens_at} onChange={e=>updateDay(d,index,'opens_at',e.target.value)}/><span>a</span><input type="time" disabled={!hoursDraft[d]?.enabled} value={interval.closes_at} onChange={e=>updateDay(d,index,'closes_at',e.target.value)}/>{hoursDraft[d].intervals.length>1&&<button type="button" className="icon-btn" onClick={()=>removeInterval(d,index)} aria-label={'Quitar franja de '+day}><X size={14}/></button>}</div>)}<button type="button" className="outline-btn" onClick={()=>addInterval(d)}>+ Agregar franja</button></div></div>)}<button className="primary-btn" disabled={busy||!hourResource||!hourService||!activeResources.some(x=>x.id===hourResource)}>Guardar horarios</button></form></section><section className="panel"><h2>Cómo se calcula la disponibilidad</h2><p className="reservation-copy">FLOWY utilizará los horarios específicos del servicio y recurso seleccionados para ofrecer turnos. Las reservas confirmadas y pendientes consumen capacidad durante el intervalo correspondiente. FLOWY suma las personas ya reservadas y ofrece el horario mientras no se supere la capacidad del recurso. El descanso configurado en cada servicio también se considera.</p></section></div>}
  {!loading&&section==='exceptions'&&<div className="reservation-grid"><section className="panel settings-card"><div className="settings-icon"><CalendarDays/></div><h2>Excepción de agenda</h2><p>Registrá feriados, cierres o cambios de horario para una fecha puntual.</p><form className="reservation-form" onSubmit={saveException}><label>Servicio<select required value={exceptionDraft.service_id} onChange={e=>setExceptionDraft(p=>({...p,service_id:e.target.value}))}>{activeServices.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Recurso activo<select required value={exceptionDraft.resource_id} onChange={e=>setExceptionDraft(p=>({...p,resource_id:e.target.value}))}>{activeResources.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Fecha<input type="date" required value={exceptionDraft.exception_date} onChange={e=>setExceptionDraft(p=>({...p,exception_date:e.target.value}))}/></label><label className="hours-enabled"><input type="checkbox" checked={exceptionDraft.is_closed} onChange={e=>setExceptionDraft(p=>({...p,is_closed:e.target.checked}))}/> Cerrado todo el día</label>{!exceptionDraft.is_closed&&<div className="reservation-two"><label>Desde<input type="time" required value={exceptionDraft.opens_at} onChange={e=>setExceptionDraft(p=>({...p,opens_at:e.target.value}))}/></label><label>Hasta<input type="time" required value={exceptionDraft.closes_at} onChange={e=>setExceptionDraft(p=>({...p,closes_at:e.target.value}))}/></label></div>}<label>Nota<input value={exceptionDraft.note} onChange={e=>setExceptionDraft(p=>({...p,note:e.target.value}))} placeholder="Ej. Feriado"/></label><button className="primary-btn" disabled={busy||!resources.length||!activeServices.length}><Plus size={15}/> Guardar excepción</button></form></section><section className="panel"><h2>Excepciones registradas</h2><div className="reservation-list">{exceptions.map(row=><article className="reservation-row" key={row.id}><div className="reservation-detail"><b>{datePart(row.exception_date+'T12:00:00')} · {serviceName(row.service_id)} · {resourceName(row.resource_id)}</b><small>{row.is_closed?'Cerrado':row.opens_at?.slice(0,5)+' a '+row.closes_at?.slice(0,5)}</small><small>{row.note||''}</small></div><button className="icon-btn" title="Eliminar excepción" onClick={async()=>{const {error}=await supabase.from('business_booking_exceptions').delete().eq('business_id',business.id).eq('id',row.id);if(error)notify('No se pudo eliminar: '+error.message);else{notify('Excepción eliminada');load()}}}><Trash2 size={15}/></button></article>)}</div></section></div>}
 </div>;
}
