import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import { LayoutDashboard, KanbanSquare, Users, CalendarClock, Settings, Plus, Search, MessageCircle, TrendingUp, CircleDollarSign, ClipboardList, X, ChevronDown, ExternalLink, Menu, ArrowUpRight, Check, Clock3, Filter, Sparkles, Store, Link as LinkIcon, Radio, Instagram, Globe, QrCode, Copy, ShieldCheck, Webhook, BookOpen } from 'lucide-react';
import './style.css';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const stages = [{id:'new',label:'Nueva consulta',color:'#7c8da8'},{id:'quoted',label:'Presupuesto enviado',color:'#5b8def'},{id:'negotiation',label:'En negociación',color:'#d89b45'},{id:'won',label:'Venta cerrada',color:'#28a879'},{id:'lost',label:'Venta perdida',color:'#d66c75'}];
const today = new Date().toISOString().slice(0,10);
const initial = []; /* Demo records removed: each workspace starts with its own real data. */
const demoRecordsRemoved = [];
const money = n => new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}).format(Number(n)||0);
function CRMApp({business,user}){
 const [tab,setTab]=useState('Dashboard'); const [items,setItems]=useState([]);
 const [customers,setCustomers]=useState([]); const [query,setQuery]=useState(''); const [modal,setModal]=useState(false); const [editing,setEditing]=useState(null); const [toast,setToast]=useState(''); const [mobile,setMobile]=useState(false); const [filter,setFilter]=useState('all'); const [form,setForm]=useState({name:'',phone:'',title:'',amount:'',source:'WhatsApp',next:'',notes:''});
 const [conversations,setConversations]=useState([]); const [messages,setMessages]=useState([]); const [selectedConversation,setSelectedConversation]=useState(null); const [inboxLoading,setInboxLoading]=useState(false); const [messagesLoading,setMessagesLoading]=useState(false); const [whatsappChannel,setWhatsappChannel]=useState(null); const [replyText,setReplyText]=useState(''); const [sendingMessage,setSendingMessage]=useState(false);
 const [knowledgeItems,setKnowledgeItems]=useState([]); const [conversationInsights,setConversationInsights]=useState([]); const [answerPairs,setAnswerPairs]=useState([]); const [answerEdits,setAnswerEdits]=useState({}); const [chatTone,setChatTone]=useState('cercano'); const [knowledgeLoading,setKnowledgeLoading]=useState(false); const [knowledgeBusy,setKnowledgeBusy]=useState(false); const [knowledgeDraft,setKnowledgeDraft]=useState({category:'faq',title:'',content:''});
 useEffect(()=>{let alive=true;(async()=>{if(!supabase||!business?.id)return;const {data,error}=await supabase.from('opportunities').select('id,customer_id,title,amount,status,source,next_follow_up,notes,customers!opportunities_customer_id_fkey(id,name,phone)').eq('business_id',business.id).order('created_at',{ascending:false});if(error){notify('No se pudieron cargar las oportunidades: '+error.message);return}if(alive)setItems((data||[]).map(o=>({id:o.id,customer_id:o.customer_id,name:o.customers?.name||'Cliente',phone:o.customers?.phone||'',title:o.title,amount:Number(o.amount)||0,status:o.status,source:o.source,next:o.next_follow_up||'',notes:o.notes||''})));})();return()=>{alive=false}},[business?.id]);
 useEffect(()=>{const map=new Map();items.forEach(x=>{if(x.name)map.set(x.name,{name:x.name,phone:x.phone})});setCustomers([...map.values()]);},[items]);
 const active=items.filter(x=>!['won','lost'].includes(x.status)); const won=items.filter(x=>x.status==='won'); const overdue=active.filter(x=>x.next && x.next<=today);
 const stats={total:items.length,active:active.length,won:won.length,revenue:won.reduce((a,x)=>a+Number(x.amount||0),0)};
 const publicFormUrl=business?.slug?`${window.location.origin}/c/${business.slug}`:'';
 const qrImageUrl=publicFormUrl?`https://api.qrserver.com/v1/create-qr-code/?size=640x640&format=png&data=${encodeURIComponent(publicFormUrl)}`:'';
 const notify=t=>{setToast(t);setTimeout(()=>setToast(''),2600)};
 const openQr=()=>{if(!qrImageUrl){notify('No hay un enlace público disponible');return}window.open(qrImageUrl,'_blank','noopener,noreferrer')};
 const loadConversations=async()=>{
  if(!business?.id)return;
  setInboxLoading(true);
  try{
   const {data,error}=await supabase.from('conversations').select('id,customer_id,opportunity_id,channel,status,last_message_at,human_takeover').eq('business_id',business.id).order('last_message_at',{ascending:false}).limit(100);
   if(error)throw error;
   const rows=data||[];
   const ids=[...new Set(rows.map(c=>c.customer_id).filter(Boolean))];
   let people=[];
   if(ids.length){
    const {data:customerRows,error:customerError}=await supabase.from('customers').select('id,name,phone').eq('business_id',business.id).in('id',ids);
    if(customerError)throw customerError;
    people=customerRows||[];
   }
   const byId=new Map(people.map(c=>[c.id,c]));
   const mapped=rows.map(c=>({...c,customer:byId.get(c.customer_id)||{name:'Cliente',phone:''}}));
   setConversations(mapped);
   if(selectedConversation){
    const current=mapped.find(c=>c.id===selectedConversation.id);
    if(current)setSelectedConversation(current);
    else{setSelectedConversation(null);setMessages([])}
   }
  }catch(err){notify('No se pudieron cargar las conversaciones: '+err.message)}
  finally{setInboxLoading(false)}
 };
 const openConversation=async conversation=>{
  setSelectedConversation(conversation);setMessages([]);setMessagesLoading(true);
  try{
   const {data,error}=await supabase.from('messages').select('id,direction,author,message_type,body,status,received_at').eq('business_id',business.id).eq('conversation_id',conversation.id).order('received_at',{ascending:true}).limit(200);
   if(error)throw error;
   setMessages(data||[]);
  }catch(err){notify('No se pudieron cargar los mensajes: '+err.message)}
  finally{setMessagesLoading(false)}
 };
 const sendWebChatMessage=async()=>{
  if(!selectedConversation||selectedConversation.channel!=='web'||!replyText.trim()||sendingMessage)return;
  setSendingMessage(true);
  try{
   const {data,error}=await supabase.rpc('send_web_chat_human_reply',{p_business_id:business.id,p_conversation_id:selectedConversation.id,p_body:replyText.trim()});
   if(error)throw error;
   if(data?.status!=='sent')throw new Error('No se pudo guardar la respuesta.');
   const {data:created,error:messageError}=await supabase.from('messages').select('id,direction,author,message_type,body,status,received_at').eq('business_id',business.id).eq('id',data.message_id).single();
   if(messageError)throw messageError;
   setMessages(prev=>[...prev,created]);
   setReplyText('');
   notify('Respuesta enviada al chat web');
   loadConversations();
  }catch(err){notify(err.message||'No se pudo responder al chat web')}
  finally{setSendingMessage(false)}
 };
 const sendWhatsAppMessage=async()=>{
  if(!selectedConversation||selectedConversation.channel!=='whatsapp'||!replyText.trim()||sendingMessage)return;
  setSendingMessage(true);
  try{
   const {data:sessionData,error:sessionError}=await supabase.auth.getSession();
   if(sessionError||!sessionData?.session?.access_token)throw new Error('Tu sesión venció. Volvé a iniciar sesión.');
   const response=await fetch(`${supabaseUrl.replace(/\/$/,'')}/functions/v1/whatsapp-send`,{
    method:'POST',
    headers:{'content-type':'application/json',apikey:supabaseKey,authorization:`Bearer ${sessionData.session.access_token}`},
    body:JSON.stringify({business_id:business.id,conversation_id:selectedConversation.id,text:replyText.trim()})
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error||'No se pudo enviar el mensaje.');
   if(data.message)setMessages(prev=>[...prev.filter(m=>m.id!==data.message.id),data.message]);
   setReplyText('');
   notify(data.warning||'Mensaje enviado por WhatsApp');
   loadConversations();
  }catch(err){notify(err.message||'No se pudo enviar el mensaje.')}
  finally{setSendingMessage(false)}
 };
 const toggleWebHandoff=async()=>{
  if(!selectedConversation||selectedConversation.channel!=='web')return;
  const enabled=!selectedConversation.human_takeover;
  const {data,error}=await supabase.rpc('set_web_chat_human_takeover',{p_business_id:business.id,p_conversation_id:selectedConversation.id,p_enabled:enabled});
  if(error){notify('No se pudo actualizar la atención: '+error.message);return}
  setSelectedConversation(prev=>prev?{...prev,human_takeover:enabled}:prev);
  setConversations(prev=>prev.map(item=>item.id===selectedConversation.id?{...item,human_takeover:enabled}:item));
  notify(enabled?'La atención humana está activa. Lupi quedó en pausa.':'Lupi volvió a responder automáticamente.');
 };
 const openWhatsAppConversation=conversation=>{
  const phone=(conversation.customer?.phone||'').replace(/\D/g,'');
  if(!phone){notify('Este contacto no tiene un teléfono válido');return}
  window.open(`https://wa.me/${phone}`,'_blank','noopener,noreferrer');
 };
 useEffect(()=>{if(tab==='Conversaciones')loadConversations()},[tab,business?.id]);
 useEffect(()=>{
  if(tab!=='Conversaciones'||!business?.id)return;
  const timer=window.setInterval(()=>loadConversations(),7000);
  return()=>window.clearInterval(timer);
 },[tab,business?.id]);
 useEffect(()=>{
  if(tab!=='Conversaciones'||!selectedConversation?.id)return;
  let active=true;
  const refresh=async()=>{
   const {data,error}=await supabase.from('messages').select('id,direction,author,message_type,body,status,received_at').eq('business_id',business.id).eq('conversation_id',selectedConversation.id).order('received_at',{ascending:true}).limit(200);
   if(!error&&active)setMessages(data||[]);
  };
  const timer=window.setInterval(refresh,3500);
  return()=>{active=false;window.clearInterval(timer)};
 },[tab,business?.id,selectedConversation?.id]);
 useEffect(()=>{let alive=true;(async()=>{
  if(!business?.id)return;
  const {data,error}=await supabase.from('whatsapp_channels').select('display_phone_number,is_active').eq('business_id',business.id).maybeSingle();
  if(alive)setWhatsappChannel(error?null:data);
 })();return()=>{alive=false}},[business?.id]);
 useEffect(()=>{let alive=true;(async()=>{if(!business?.id)return;const {data,error}=await supabase.from('businesses').select('chat_tone').eq('id',business.id).maybeSingle();if(alive&&!error)setChatTone(data?.chat_tone||'cercano')})();return()=>{alive=false}},[business?.id]);
 const updateChatTone=async value=>{setChatTone(value);const {error}=await supabase.from('businesses').update({chat_tone:value}).eq('id',business.id);if(error){notify('No se pudo guardar el tono: '+error.message);return}notify('Estilo de conversación actualizado')};
 const loadKnowledge=async()=>{if(!business?.id)return;setKnowledgeLoading(true);try{const [{data,error},{data:insights,error:insightsError},{data:pairs,error:pairsError}]=await Promise.all([supabase.from('business_knowledge').select('id,category,title,content,status,confidence,updated_at').eq('business_id',business.id).in('status',['suggested','confirmed']).order('updated_at',{ascending:false}).limit(100),supabase.from('business_conversation_insights').select('id,category,title,content,occurrences,status,last_seen_at').eq('business_id',business.id).eq('status','new').order('occurrences',{ascending:false}).order('last_seen_at',{ascending:false}).limit(100),supabase.from('business_answer_pairs').select('id,question,answer,category,status,created_at,updated_at').eq('business_id',business.id).in('status',['awaiting_human','needs_review']).order('updated_at',{ascending:false}).limit(100)]);if(error)throw error;if(insightsError)throw insightsError;if(pairsError)throw pairsError;setKnowledgeItems(data||[]);setConversationInsights(insights||[]);setAnswerPairs([...(pairs||[])].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at)))}catch(err){notify('No se pudo cargar la memoria del comercio: '+err.message)}finally{setKnowledgeLoading(false)}};
 const processKnowledge=async()=>{if(!business?.id||knowledgeBusy)return;setKnowledgeBusy(true);try{const {data,error}=await supabase.rpc('analyze_business_conversations',{p_business_id:business.id,p_limit:500});if(error)throw error;notify('Analizamos '+(data?.messages_reviewed||0)+' mensajes nuevos: '+(data?.business_facts_created||0)+' datos comerciales y '+(data?.customer_insights_pending||0)+' señales de clientes. '+(data?.has_more?'Hay más mensajes; volvé a ejecutar el análisis.':'Estás al día.'));await loadKnowledge()}catch(err){notify('No se pudo analizar el historial: '+err.message)}finally{setKnowledgeBusy(false)}};
 const saveKnowledge=async e=>{e.preventDefault();if(!knowledgeDraft.title.trim()||!knowledgeDraft.content.trim())return;setKnowledgeBusy(true);try{const normalizedKey=(knowledgeDraft.category+':'+knowledgeDraft.title).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().slice(0,180);const {error}=await supabase.from('business_knowledge').insert({business_id:business.id,category:knowledgeDraft.category,title:knowledgeDraft.title.trim(),content:knowledgeDraft.content.trim(),normalized_key:normalizedKey,status:'confirmed',confidence:1,metadata:{source:'manual'}});if(error)throw error;setKnowledgeDraft({category:'faq',title:'',content:''});notify('Información agregada a la memoria del comercio');await loadKnowledge()}catch(err){notify('No se pudo guardar la información: '+err.message)}finally{setKnowledgeBusy(false)}};
 const reviewKnowledge=async(id,status)=>{const {error}=await supabase.from('business_knowledge').update({status,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',id);if(error){notify('No se pudo actualizar el dato: '+error.message);return}notify(status==='confirmed'?'Dato confirmado':'Dato descartado');await loadKnowledge()};
 const reviewAnswerPair=async(id,status)=>{const pair=answerPairs.find(item=>item.id===id);const edit=answerEdits[id]||{};const question=(edit.question??pair?.question??'').trim();const answer=(edit.answer??pair?.answer??'').trim();if(status==='approved'&&(!question||!answer)){notify('Completá la pregunta y la respuesta antes de aprobar');return}const volatile=['pricing','product'].includes(pair?.category);const update={status,updated_at:new Date().toISOString(),...(status==='approved'?{question,answer,approved_at:new Date().toISOString(),valid_until:volatile?new Date(Date.now()+24*60*60*1000).toISOString():null}:{valid_until:null})};const {error}=await supabase.from('business_answer_pairs').update(update).eq('business_id',business.id).eq('id',id);if(error){notify('No se pudo revisar la respuesta: '+error.message);return}setAnswerEdits(prev=>{const next={...prev};delete next[id];return next});notify(status==='approved'?'Pregunta y respuesta corregidas y aprobadas':'Respuesta descartada');await loadKnowledge()};
 const reviewConversationInsight=async(id,status)=>{const {error}=await supabase.from('business_conversation_insights').update({status}).eq('business_id',business.id).eq('id',id);if(error){notify('No se pudo actualizar el análisis: '+error.message);return}notify(status==='reviewed'?'Interés marcado como revisado':'Análisis descartado');await loadKnowledge()};
 useEffect(()=>{if(tab==='Conocimiento')loadKnowledge()},[tab,business?.id]);
 const openNew=()=>{setEditing(null);setForm({name:'',phone:'',title:'',amount:'',source:'WhatsApp',next:'',notes:''});setModal(true)};
 const openEdit=x=>{setEditing(x.id);setForm({...x,amount:String(x.amount||'')});setModal(true)};
 const save=async e=>{e.preventDefault();if(!form.name.trim()||!form.title.trim()||!business?.id)return;try{let customerId;if(editing){const current=items.find(x=>x.id===editing);customerId=current?.customer_id;if(!customerId)throw new Error('No se encontró el cliente asociado');const {error:ce}=await supabase.from('customers').update({name:form.name.trim(),phone:form.phone||null,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',customerId);if(ce)throw ce;const {error}=await supabase.from('opportunities').update({title:form.title,amount:Number(form.amount)||0,status:form.status||'new',source:form.source,next_follow_up:form.next||null,notes:form.notes||null,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',editing);if(error)throw error;}else{let customer=null;const phone=form.phone.trim();if(phone){const {data:existing,error:findError}=await supabase.from('customers').select('id').eq('business_id',business.id).eq('phone',phone).maybeSingle();if(findError)throw findError;customer=existing;}if(customer){customerId=customer.id;const {error:customerError}=await supabase.from('customers').update({name:form.name.trim(),updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',customerId);if(customerError)throw customerError;}else{const {data:created,error:customerError}=await supabase.from('customers').insert({business_id:business.id,name:form.name.trim(),phone:phone||null}).select('id').single();if(customerError){if(customerError.code==='23505'&&phone){const {data:existing,error:retryError}=await supabase.from('customers').select('id').eq('business_id',business.id).eq('phone',phone).maybeSingle();if(retryError||!existing)throw customerError;customerId=existing.id;}else throw customerError;}else customerId=created.id;}const {error}=await supabase.from('opportunities').insert({business_id:business.id,customer_id:customerId,title:form.title,amount:Number(form.amount)||0,status:form.status||'new',source:form.source,next_follow_up:form.next||null,notes:form.notes||null});if(error)throw error;}const {data,error}=await supabase.from('opportunities').select('id,customer_id,title,amount,status,source,next_follow_up,notes,customers!opportunities_customer_id_fkey(id,name,phone)').eq('business_id',business.id).order('created_at',{ascending:false});if(error)throw error;setItems((data||[]).map(o=>({id:o.id,customer_id:o.customer_id,name:o.customers?.name||'Cliente',phone:o.customers?.phone||'',title:o.title,amount:Number(o.amount)||0,status:o.status,source:o.source,next:o.next_follow_up||'',notes:o.notes||''})));setModal(false);notify(editing?'Oportunidad actualizada':'Oportunidad creada');}catch(err){notify('No se pudo guardar: '+err.message)}};
 const move=async(id,status)=>{const {error}=await supabase.from('opportunities').update({status,updated_at:new Date().toISOString()}).eq('business_id',business.id).eq('id',id);if(error){notify('No se pudo actualizar: '+error.message);return}setItems(prev=>prev.map(x=>x.id===id?{...x,status}:x));notify('Etapa actualizada')};
 const whatsapp=x=>{if(!x.phone){notify('Este contacto no tiene teléfono cargado');return}const msg=encodeURIComponent(`Hola ${x.name.split(' ')[0]}, ¿cómo estás? Te escribo por tu consulta sobre ${x.title}.`);window.open(`https://wa.me/${x.phone.replace(/\D/g,'')}?text=${msg}`,'_blank','noopener,noreferrer')};
 const filtered=items.filter(x=>(x.name+' '+x.title+' '+x.source).toLowerCase().includes(query.toLowerCase())&&(filter==='all'||x.status===filter));
 return <div className="app-shell">
  <aside className={`sidebar ${mobile?'show':''}`}><div className="brand"><div className="brand-mark">V</div><div><b>VENTA FLOW</b><small>GESTIÓN COMERCIAL</small></div><button className="close-mobile" onClick={()=>setMobile(false)}><X size={18}/></button></div>
   <div className="workspace"><div className="store-icon"><Store size={18}/></div><div><b>{business?.name||'Mi comercio'}</b><small>Espacio de trabajo</small></div><ChevronDown size={15}/></div>
   <div className="nav-label">ESPACIO DE TRABAJO</div><nav>{[[LayoutDashboard,'Dashboard'],[MessageCircle,'Conversaciones'],[KanbanSquare,'Oportunidades'],[Users,'Clientes'],[CalendarClock,'Seguimientos'],[Radio,'Canales'],[BookOpen,'Conocimiento']].map(([Icon,label])=><button key={label} className={`nav-item ${tab===label?'active':''}`} onClick={()=>{setTab(label);setMobile(false)}}><Icon size={18}/>{label}{label==='Seguimientos'&&overdue.length>0&&<span className="nav-count">{overdue.length}</span>}</button>)}</nav>
   <div className="sidebar-bottom"><button className={`nav-item ${tab==='Configuración'?'active':''}`} onClick={()=>setTab('Configuración')}><Settings size={18}/>Configuración</button><div className="profile"><div className="avatar">{initials(user?.email||'U')}</div><div><b>{user?.email||'Usuario'}</b><small>Propietario</small></div><button className="icon-btn" title="Cerrar sesión" onClick={async()=>{await supabase.auth.signOut()}}>Salir</button></div></div>
  </aside>
  <main className="main"><header className="topbar"><button className="mobile-menu" onClick={()=>setMobile(true)}><Menu/></button><div className="breadcrumb">{business?.name||'Mi comercio'} <span>/</span> <b>{tab}</b></div><div className="top-actions"><span className="demo-pill"><span/> CUENTA ACTIVA</span><button className="icon-btn" title="Buscar" onClick={()=>document.getElementById('global-search')?.focus()}><Search size={18}/></button><div className="avatar small-avatar">{initials(user?.email||'U')}</div></div></header>
   <div className="content">
    {tab==='Dashboard'&&<><div className="page-heading"><div><div className="eyebrow">{new Date().toLocaleDateString('es-AR',{weekday:'long',day:'2-digit',month:'long'}).toUpperCase()}</div><h1>Buen día <span>✦</span></h1><p>Este es el resumen de la actividad de {business?.name||'tu comercio'}.</p></div><button className="primary-btn" onClick={openNew}><Plus size={17}/> Nueva consulta</button></div>
      <div className="stat-grid"><Stat icon={ClipboardList} label="Consultas registradas" value={stats.total} hint="En total"/><Stat icon={TrendingUp} label="Oportunidades abiertas" value={stats.active} hint="En seguimiento"/><Stat icon={Check} label="Ventas cerradas" value={stats.won} hint="Convertidas"/><Stat icon={CircleDollarSign} label="Importe vendido" value={money(stats.revenue)} hint="Ventas confirmadas"/></div>
      <div className="dashboard-grid"><section className="panel pipeline-panel"><div className="panel-head"><div><h2>Oportunidades recientes</h2><p>Seguí el avance de tus consultas.</p></div><button className="text-btn" onClick={()=>setTab('Oportunidades')}>Ver todas <ArrowUpRight size={15}/></button></div><div className="mini-pipeline">{stages.slice(0,4).map(s=><div key={s.id}><span className="dot" style={{background:s.color}}/>{s.label}<b>{items.filter(x=>x.status===s.id).length}</b></div>)}</div><div className="table-wrap"><table><thead><tr><th>CLIENTE</th><th>OPORTUNIDAD</th><th>ETAPA</th><th>IMPORTE</th><th></th></tr></thead><tbody>{items.slice(0,5).map(x=><tr key={x.id}><td><div className="customer-cell"><div className="avatar customer-avatar">{initials(x.name)}</div><b>{x.name}</b></div></td><td>{x.title}</td><td><Stage status={x.status}/></td><td className="amount">{money(x.amount)}</td><td><button className="more-btn" onClick={()=>openEdit(x)}>•••</button></td></tr>)}</tbody></table></div></section>
      <section className="panel follow-panel"><div className="panel-head"><div><h2>Seguimientos</h2><p>Contactos que requieren atención.</p></div><span className="counter-alert">{overdue.length}</span></div><div className="follow-list">{overdue.slice(0,4).map(x=><div className="follow-row" key={x.id}><div className="follow-clock"><Clock3 size={17}/></div><div className="follow-info"><b>{x.name}</b><small>{x.title}</small><em>{x.next===today?'Para hoy':'Vencido'}</em></div><button className="whatsapp-btn" onClick={()=>whatsapp(x)}><MessageCircle size={16}/></button></div>)}{!overdue.length&&<div className="empty-small">No tenés seguimientos pendientes para hoy.</div>}</div><button className="outline-btn full" onClick={()=>setTab('Seguimientos')}>Ver seguimientos</button></section></div>
      <section className="tip-banner"><div className="tip-icon"><Sparkles size={20}/></div><div><b>Una oportunidad atendida a tiempo puede convertirse en una venta.</b><p>Registrá cada consulta y definí siempre cuál es el próximo paso.</p></div><button onClick={openNew}>Registrar consulta <ArrowUpRight size={15}/></button></section>
    </>}
    {tab==='Oportunidades'&&<><div className="page-heading"><div><div className="eyebrow">GESTIÓN COMERCIAL</div><h1>Oportunidades</h1><p>Organizá cada consulta desde el primer contacto hasta el cierre.</p></div><button className="primary-btn" onClick={openNew}><Plus size={17}/> Nueva consulta</button></div><div className="toolbar"><div className="searchbox"><Search size={17}/><input id="global-search" placeholder="Buscar cliente u oportunidad..." value={query} onChange={e=>setQuery(e.target.value)}/></div><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Todas las etapas</option>{stages.map(s=><option value={s.id} key={s.id}>{s.label}</option>)}</select><span className="result-count">{filtered.length} oportunidades</span></div><div className="kanban">{stages.map(s=><div className="kanban-col" key={s.id}><div className="kanban-head"><span className="dot" style={{background:s.color}}/><b>{s.label}</b><span>{filtered.filter(x=>x.status===s.id).length}</span></div>{filtered.filter(x=>x.status===s.id).map(x=><article className="opp-card" key={x.id} onClick={()=>openEdit(x)}><div className="opp-top"><span className="source-tag">{x.source}</span><button className="more-btn">•••</button></div><b>{x.name}</b><p>{x.title}</p><div className="opp-bottom"><strong>{money(x.amount)}</strong>{x.next&&<span><Clock3 size={12}/> {x.next===today?'Hoy':formatDate(x.next)}</span>}</div><div className="card-actions"><button onClick={e=>{e.stopPropagation();whatsapp(x)}}><MessageCircle size={14}/> WhatsApp</button><select value={x.status} onClick={e=>e.stopPropagation()} onChange={e=>{e.stopPropagation();move(x.id,e.target.value)}}>{stages.map(st=><option value={st.id} key={st.id}>{st.label}</option>)}</select></div></article>)}<button className="add-card" onClick={()=>{setForm(f=>({...f}));openNew()}}><Plus size={15}/> Agregar oportunidad</button></div>)}</div></>}
    {tab==='Conversaciones'&&<><div className="page-heading"><div><div className="eyebrow">BANDEJA DE ENTRADA</div><h1>Conversaciones</h1><p>Mensajes recibidos por WhatsApp y formulario web.</p></div><button className="outline-btn" onClick={loadConversations} disabled={inboxLoading}>{inboxLoading?'Actualizando…':'Actualizar'}</button></div><div className="inbox-layout"><section className="panel inbox-list"><div className="inbox-list-head"><b>Recientes</b><span>{conversations.length}</span></div>{conversations.map(c=><button key={c.id} className={`inbox-item ${selectedConversation?.id===c.id?'active':''}`} onClick={()=>openConversation(c)}><span className="inbox-avatar">{initials(c.customer?.name||'C')}</span><span className="inbox-item-main"><b>{c.customer?.name||'Cliente'}</b><small>{c.customer?.phone||'Sin teléfono'}</small><em>{c.channel==='whatsapp'?'WhatsApp':c.channel==='web'?'Chat web':c.channel}</em></span><span className="inbox-item-date">{c.last_message_at?new Date(c.last_message_at).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit'}):''}</span></button>)}{!inboxLoading&&!conversations.length&&<div className="inbox-empty">Todavía no hay conversaciones.<br/>Cuando llegue una consulta por WhatsApp o formulario web, aparecerá acá.</div>}{inboxLoading&&!conversations.length&&<div className="inbox-empty">Cargando conversaciones…</div>}</section><section className="panel inbox-thread">{selectedConversation?<><div className="inbox-thread-head"><div><b>{selectedConversation.customer?.name||'Cliente'}</b><small>{selectedConversation.customer?.phone||'Sin teléfono'} · {selectedConversation.channel==='whatsapp'?'WhatsApp':selectedConversation.channel==='web'?'Chat web':selectedConversation.channel}</small></div>{selectedConversation.channel==='whatsapp'&&<span className="status-chip ready">WhatsApp oficial</span>}{selectedConversation.channel==='web'&&<div className="inbox-handoff"><span className={'status-chip '+(selectedConversation.human_takeover?'ready':'planned')}>{selectedConversation.human_takeover?'Atención humana activa':'Lupi activo'}</span><button className="outline-btn" onClick={toggleWebHandoff}>{selectedConversation.human_takeover?'Reactivar Lupi':'Tomar conversación'}</button></div>}</div><div className="message-list">{messagesLoading?<div className="inbox-empty">Cargando mensajes…</div>:messages.map(m=><div key={m.id} className={`message-row ${m.direction==='outbound'?'outbound':''}`}><div className="message-bubble"><p>{m.body||`[Mensaje ${m.message_type||'adjunto'}]`}</p><small>{m.author==='bot'?'Lupi · Asistente virtual':m.author==='human'?'Comercio':m.direction==='outbound'?'Enviado':'Cliente'} · {m.received_at?new Date(m.received_at).toLocaleString('es-AR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):''}{m.direction==='outbound'&&m.status&&<span className={`message-status ${m.status}`}>{({pending:' · Enviando',sent:' · Enviado',delivered:' · Entregado',read:' · Leído',failed:' · Error'})[m.status]||''}</span>}</small></div></div>)}{!messagesLoading&&!messages.length&&<div className="inbox-empty">No hay mensajes guardados en esta conversación.</div>}</div>{selectedConversation.channel==='whatsapp'?<div className="message-composer"><textarea rows="2" maxLength="4096" placeholder="Escribí tu respuesta…" value={replyText} onChange={e=>setReplyText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendWhatsAppMessage()}}}/><div className="message-composer-footer"><small>Envío oficial por WhatsApp Cloud API · Dentro de la ventana de atención de 24 horas.</small><button className="primary-btn" onClick={sendWhatsAppMessage} disabled={sendingMessage||!replyText.trim()}>{sendingMessage?'Enviando…':<>Enviar <ArrowUpRight size={15}/></>}</button></div></div>:selectedConversation.channel==='web'?<div className="message-composer"><textarea rows="2" maxLength="4096" placeholder="Respondé como el comercio…" value={replyText} onChange={e=>setReplyText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendWebChatMessage()}}}/><div className="message-composer-footer"><small>La respuesta aparecerá en el chat web como mensaje del comercio. También quedará disponible para aprobarla como respuesta reutilizable.</small><button className="primary-btn" onClick={sendWebChatMessage} disabled={sendingMessage||!replyText.trim()}>{sendingMessage?'Enviando…':<>Responder <ArrowUpRight size={15}/></>}</button></div></div>:<div className="inbox-reply-note">Este canal todavía no admite respuestas desde la bandeja.</div>}</>:<div className="inbox-empty inbox-empty-large"><MessageCircle size={28}/><b>Elegí una conversación</b><span>Seleccioná un contacto para ver los mensajes recibidos.</span></div>}</section></div></>}
    {tab==='Clientes'&&<><div className="page-heading"><div><div className="eyebrow">RELACIONES</div><h1>Clientes</h1><p>Todos tus contactos y su actividad comercial.</p></div><button className="primary-btn" onClick={openNew}><Plus size={17}/> Nueva consulta</button></div><div className="panel"><div className="toolbar inside"><div className="searchbox"><Search size={17}/><input placeholder="Buscar cliente..." value={query} onChange={e=>setQuery(e.target.value)}/></div><span className="result-count">{customers.length} clientes</span></div><div className="table-wrap"><table><thead><tr><th>CLIENTE</th><th>TELÉFONO</th><th>OPORTUNIDADES</th><th>VENTAS</th><th>IMPORTE VENDIDO</th></tr></thead><tbody>{customers.filter(c=>c.name.toLowerCase().includes(query.toLowerCase())).map(c=>{const its=items.filter(x=>x.name===c.name),sales=its.filter(x=>x.status==='won');return <tr key={c.name}><td><div className="customer-cell"><div className="avatar customer-avatar">{initials(c.name)}</div><b>{c.name}</b></div></td><td>{c.phone||'—'}</td><td>{its.length}</td><td>{sales.length}</td><td className="amount">{money(sales.reduce((a,x)=>a+x.amount,0))}</td></tr>})}</tbody></table></div></div></>}
    {tab==='Seguimientos'&&<><div className="page-heading"><div><div className="eyebrow">PRÓXIMAS ACCIONES</div><h1>Seguimientos</h1><p>No dejes conversaciones importantes sin respuesta.</p></div><button className="primary-btn" onClick={openNew}><Plus size={17}/> Nueva consulta</button></div><div className="follow-cards">{[['Vencidos',active.filter(x=>x.next&&x.next<today)],['Para hoy',active.filter(x=>x.next===today)],['Próximos',active.filter(x=>x.next&&x.next>today)]].map(([label,list])=><section className="panel" key={label}><div className="panel-head"><h2>{label}</h2><span className="count-bubble">{list.length}</span></div>{list.length?list.map(x=><div className="task-row" key={x.id}><div className="avatar customer-avatar">{initials(x.name)}</div><div className="task-main"><b>{x.name}</b><small>{x.title} · {x.next}</small></div><button className="whatsapp-btn" onClick={()=>whatsapp(x)}><MessageCircle size={16}/></button><button className="icon-btn" onClick={()=>openEdit(x)}>↗</button></div>):<p className="muted-empty">No hay tareas en esta sección.</p>}</section>)}</div></>}
    {tab==='Canales'&&<>
     <div className="page-heading">
      <div><div className="eyebrow">CAPTACIÓN DE CONSULTAS</div><h1>Canales de entrada</h1><p>Compartí un enlace o código QR para que tus clientes contacten a {business?.name||'tu comercio'}.</p></div>
      <button className="primary-btn" onClick={()=>{if(!publicFormUrl){notify('No hay un enlace público disponible');return}navigator.clipboard?.writeText(publicFormUrl);notify('Enlace del formulario copiado')}}><Copy size={16}/> Copiar formulario</button>
     </div>
     <div className="channel-grid">
      <section className="panel channel-card">
       <div className="channel-icon whatsapp-channel"><MessageCircle/></div>
       <div className="channel-title"><h2>WhatsApp Business</h2><span className={`status-chip ${whatsappChannel?.is_active?'ready':'planned'}`}>{whatsappChannel?.is_active?'Número vinculado':'Pendiente de vincular'}</span></div>
       <p>{whatsappChannel?.is_active?`Recepción activa para ${whatsappChannel.display_phone_number||'tu número de WhatsApp'}.`:'La conexión oficial queda pendiente hasta registrar el número real de WhatsApp Business.'}</p>
       <div className="channel-meta"><span><ShieldCheck size={15}/> Firma Meta validada</span><span><Webhook size={15}/> Supabase Edge Function</span></div>
       <button className="outline-btn" onClick={()=>notify('La conexión se retoma cuando tengas el chip del comercio')}>Conexión en pausa</button>
      </section>
      <section className="panel channel-card">
       <div className="channel-icon instagram-channel"><Instagram/></div>
       <div className="channel-title"><h2>Instagram Direct</h2><span className="status-chip planned">Integración pendiente</span></div>
       <p>En una próxima etapa podremos convertir mensajes recibidos en Instagram en oportunidades comerciales.</p>
       <div className="channel-meta"><span><ShieldCheck size={15}/> Cuenta profesional</span><span><Webhook size={15}/> Permisos Meta</span></div>
       <button className="outline-btn" onClick={()=>notify('La conexión de Instagram se habilitará en una próxima etapa')}>Próximamente</button>
      </section>
      <section className="panel channel-card connected">
       <div className="channel-icon web-channel"><Globe/></div>
       <div className="channel-title"><h2>Chat web</h2><span className={`status-chip ${publicFormUrl?'ready':'planned'}`}>{publicFormUrl?'Activo':'No disponible'}</span></div>
       <p>Recibí mensajes desde un enlace público. Cada conversación queda registrada en la bandeja de este comercio, sin exigir datos de contacto para empezar.</p>
       <div className="public-link"><span>{publicFormUrl||'Enlace no disponible'}</span><button title="Copiar enlace" onClick={()=>{if(publicFormUrl){navigator.clipboard?.writeText(publicFormUrl);notify('Enlace copiado')}}}><Copy size={15}/></button></div>
       <span className="channel-action"><ShieldCheck size={14}/> Captura segura con validación y protección contra envíos abusivos.</span>
       {publicFormUrl&&<a className="channel-action public-open-link" href={publicFormUrl} target="_blank" rel="noreferrer">Abrir chat <ArrowUpRight size={14}/></a>}
      </section>
      <section className="panel channel-card qr-channel-card">
       <div className="channel-icon qr-channel"><QrCode/></div>
       <div className="channel-title"><h2>QR del comercio</h2><span className={`status-chip ${publicFormUrl?'ready':'planned'}`}>{publicFormUrl?'Disponible':'No disponible'}</span></div>
       <p>El QR abre directamente el chat de {business?.name||'tu comercio'}. Podés colocarlo en el mostrador, vidriera, packaging o tarjetas.</p>
       {publicFormUrl?<div className="qr-preview-wrap"><img className="qr-preview" src={qrImageUrl} alt={`Código QR del formulario de ${business?.name||'tu comercio'}`} loading="lazy"/><span>Escaneá para abrir el chat</span></div>:<div className="inbox-empty">Primero necesitás un enlace público para este comercio.</div>}
       <div className="qr-actions">
        <button className="outline-btn" onClick={openQr} disabled={!publicFormUrl}><ExternalLink size={15}/> Abrir QR para guardar</button>
        <button className="outline-btn" onClick={()=>{if(publicFormUrl){navigator.clipboard?.writeText(publicFormUrl);notify('Enlace del QR copiado')}}} disabled={!publicFormUrl}><Copy size={15}/> Copiar enlace</button>
       </div>
       <small className="help-text">Al abrir el QR en una pestaña nueva, podés guardarlo como imagen e imprimirlo.</small>
      </section>
     </div>
     <section className="channel-note"><div className="settings-icon"><Sparkles/></div><div><b>Una sola bandeja para tus consultas</b><p>Los mensajes del chat web ingresan como conversaciones y oportunidades del comercio. Cuando conectemos WhatsApp real, los mensajes de ambos canales convivirán en la misma bandeja, separados por su origen.</p></div></section>
    </>}
    {tab==='Conocimiento'&&<><div className="page-heading"><div><div className="eyebrow">MEMORIA DEL COMERCIO</div><h1>Conocimiento</h1><p>Administrá las respuestas y los datos que Lupi puede usar para atender consultas.</p></div><button className="primary-btn" onClick={processKnowledge} disabled={knowledgeBusy}>{knowledgeBusy?'Analizando…':'Analizar conversaciones'}</button></div><section className="panel settings-card answer-review-panel"><div className="knowledge-section-heading"><div><div className="eyebrow">SEGUIMIENTO</div><h2>Consultas que Lupi no pudo responder</h2><p>Respondé cada consulta desde acá. Al guardar y aprobar, Lupi incorporará la pregunta y la respuesta a su memoria para futuras conversaciones.</p></div><span className="answer-review-count">{answerPairs.filter(item=>item.status==='awaiting_human').length} pendientes</span></div>{knowledgeLoading?<div className="inbox-empty">Cargando consultas…</div>:answerPairs.filter(item=>item.status==='awaiting_human').length?answerPairs.filter(item=>item.status==='awaiting_human').map(item=><article className="answer-approval-card" key={item.id}><div className="answer-approval-question"><label>Pregunta del cliente<textarea rows="2" value={answerEdits[item.id]?.question??item.question??''} onChange={e=>setAnswerEdits(prev=>({...prev,[item.id]:{...prev[item.id],question:e.target.value}}))} placeholder="Escribí o corregí la consulta original…"/></label></div><div className="answer-approval-response"><label>Respuesta del comercio para que Lupi aprenda<textarea rows="4" value={answerEdits[item.id]?.answer??item.answer??''} onChange={e=>setAnswerEdits(prev=>({...prev,[item.id]:{...prev[item.id],answer:e.target.value}}))} placeholder="Escribí la respuesta completa que Lupi deberá reutilizar…"/></label><small>Al aprobar, esta pregunta y su respuesta quedarán autorizadas en la memoria de Lupi.</small></div><div className="answer-approval-footer"><small>{({shipping:'Envíos',product:'Productos',pricing:'Precios',general:'Consulta general'})[item.category]||'Consulta'}</small><div className="qr-actions"><button className="primary-btn" disabled={knowledgeBusy} onClick={()=>reviewAnswerPair(item.id,'approved')}>Guardar y aprobar para Lupi</button></div></div></article>):<div className="knowledge-empty-state"><b>No hay consultas pendientes</b><p>Cuando Lupi derive una consulta porque no tiene información suficiente, aparecerá acá.</p></div>}</section><section className="panel settings-card answer-review-panel">
       <div className="knowledge-section-heading"><div><div className="eyebrow">REVISIÓN MANUAL</div><h2>Respuestas para aprobar</h2><p>Acá aparecen únicamente las respuestas que el comercio ya escribió y que Lupi todavía no tiene autorizadas para reutilizar.</p></div><span className="answer-review-count">{answerPairs.length} pendientes</span></div>
       {knowledgeLoading?<div className="inbox-empty">Cargando respuestas…</div>:answerPairs.filter(item=>item.status==='needs_review').length?answerPairs.filter(item=>item.status==='needs_review').map(item=><article className="answer-approval-card" key={item.id}><div className="answer-approval-question"><label>Pregunta que debe reconocer Lupi<textarea rows="2" value={answerEdits[item.id]?.question??item.question} onChange={e=>setAnswerEdits(prev=>({...prev,[item.id]:{...prev[item.id],question:e.target.value}}))}/></label></div><div className="answer-approval-response"><label>Respuesta corregida para reutilizar<textarea rows="4" value={answerEdits[item.id]?.answer??item.answer??""} onChange={e=>setAnswerEdits(prev=>({...prev,[item.id]:{...prev[item.id],answer:e.target.value}}))}/></label><small>Podés corregir errores, completar detalles y dejar una respuesta clara para futuros clientes.</small></div><div className="answer-approval-footer"><small>{({shipping:'Envíos',product:'Productos',pricing:'Precios',general:'Consulta general'})[item.category]||'Consulta'} · {['pricing','product'].includes(item.category)?'Al aprobar, vence a las 24 horas':'Sin vencimiento automático'}</small><div className="qr-actions"><button className="outline-btn" onClick={()=>reviewAnswerPair(item.id,'dismissed')}>Descartar</button><button className="primary-btn" onClick={()=>reviewAnswerPair(item.id,'approved')}>Aprobar respuesta</button></div></div></article>):<div className="knowledge-empty-state"><b>No hay respuestas para aprobar</b><p>Cuando Lupi no pueda responder, vas a poder escribir la respuesta del comercio y autorizarla directamente desde esta sección.</p></div>}
      </section><div className="settings-grid knowledge-layout"><section className="panel settings-card knowledge-editor"><div className="settings-icon"><BookOpen/></div><h2>Agregar información</h2><p>Podés cargar datos confirmados sobre productos, precios, envíos, pagos, horarios o políticas.</p><form onSubmit={saveKnowledge}><label>Categoría<select value={knowledgeDraft.category} onChange={e=>setKnowledgeDraft({...knowledgeDraft,category:e.target.value})}><option value="product">Producto</option><option value="pricing">Precios</option><option value="shipping">Envíos</option><option value="payments">Medios de pago</option><option value="hours">Horarios</option><option value="policy">Políticas</option><option value="faq">Preguntas frecuentes</option><option value="other">Otro</option></select></label><label>Título<input required maxLength="160" value={knowledgeDraft.title} onChange={e=>setKnowledgeDraft({...knowledgeDraft,title:e.target.value})} placeholder="Ej. Envíos a domicilio"/></label><label>Información<textarea required rows="5" maxLength="4000" value={knowledgeDraft.content} onChange={e=>setKnowledgeDraft({...knowledgeDraft,content:e.target.value})} placeholder="Escribí el dato tal como debe comunicarse al cliente…"/></label><button className="primary-btn full" disabled={knowledgeBusy||!knowledgeDraft.title.trim()||!knowledgeDraft.content.trim()}>{knowledgeBusy?'Guardando…':'Guardar como confirmado'}</button></form></section><section className="panel settings-card knowledge-review">
       <div className="settings-icon"><Sparkles/></div><h2>Sugerencias para revisar</h2><p>Datos que el sistema encontró en conversaciones. No se usan hasta que los confirmes.</p>
       {knowledgeLoading?<div className="inbox-empty">Cargando sugerencias…</div>:knowledgeItems.filter(item=>item.status==='suggested').length?knowledgeItems.filter(item=>item.status==='suggested').map(item=><article className="knowledge-item suggested-knowledge-item" key={item.id}><div className="channel-title"><span className="status-chip planned">{item.category}</span><span className="status-chip planned">Requiere confirmación</span></div><h3>{item.title}</h3><p>{item.content}</p><div className="qr-actions"><button className="outline-btn" onClick={()=>reviewKnowledge(item.id,'rejected')}>Descartar</button><button className="primary-btn" onClick={()=>reviewKnowledge(item.id,'confirmed')}>Confirmar dato</button></div></article>):<div className="knowledge-empty-state"><b>No hay sugerencias para revisar</b><p>Cuando el análisis detecte información comercial nueva, la vas a encontrar acá.</p></div>}
      </section></div><details className="knowledge-secondary-section"><summary><span><b>Información confirmada</b><small>Datos que Lupi ya puede utilizar para responder.</small></span><span className="secondary-count">{knowledgeItems.filter(item=>item.status==='confirmed').length} datos</span></summary><div className="knowledge-confirmed-list">{knowledgeItems.filter(item=>item.status==='confirmed').map(item=><article className="knowledge-confirmed-row" key={item.id}><div><b>{item.title}</b><p>{item.content}</p></div><span className="status-chip ready">{item.category}</span></article>)}{!knowledgeItems.some(item=>item.status==='confirmed')&&<p className="help-text">Todavía no hay información confirmada.</p>}</div></details><details className="knowledge-secondary-section"><summary><span><b>Intereses y consultas de clientes</b><small>Señales de demanda; no son respuestas ni datos confirmados.</small></span><span className="secondary-count">{conversationInsights.length} señales</span></summary><div className="knowledge-secondary-content"><div className="settings-icon"><MessageCircle/></div><h2>Intereses y consultas de clientes</h2><p>Señales detectadas en los mensajes de clientes. No son datos confirmados del comercio y no se usan como respuestas de stock, precio o disponibilidad.</p>{knowledgeLoading?<div className="inbox-empty">Analizando intereses…</div>:conversationInsights.length?conversationInsights.map(item=><article className="knowledge-item" key={item.id}><div className="channel-title"><span className="status-chip planned">{({product_interest:'Producto buscado',purchase_intent:'Intención de compra',frequent_question:'Pregunta frecuente',objection:'Objeción'})[item.category]||'Consulta'}</span><span className="status-chip ready">{item.occurrences} {item.occurrences===1?'mención':'menciones'}</span></div><h3>{item.title}</h3><p>{item.content}</p><div className="qr-actions"><button className="outline-btn" onClick={()=>reviewConversationInsight(item.id,'reviewed')}>Marcar revisado</button><button className="outline-btn" onClick={()=>reviewConversationInsight(item.id,'dismissed')}>Descartar</button></div></article>):<div className="inbox-empty">Todavía no detectamos intereses o consultas. Cuando haya mensajes de clientes con productos, preguntas o intención de compra, aparecerán acá.</div>}</div></details></>}
    {tab==='Configuración'&&<><div className="page-heading"><div><div className="eyebrow">TU ESPACIO</div><h1>Configuración</h1><p>Personalizá cómo tu comercio recibe y gestiona consultas.</p></div></div><div className="settings-grid"><section className="panel settings-card"><div className="settings-icon"><Store/></div><h2>Datos del comercio</h2><p>{business?.name||'Tu comercio'}</p><label>Nombre visible</label><input value={business?.name||''} readOnly/><label>Estilo de conversación<select value={chatTone} onChange={e=>updateChatTone(e.target.value)}><option value="cercano">Cercano y cálido</option><option value="formal">Formal y profesional</option><option value="directo">Directo y breve</option></select></label><small className="help-text">Lupi mantiene visible que es un asistente virtual y adapta el tono a tu comercio.</small><label>Captación pública</label><div className="copy-field"><span>{publicFormUrl||'Enlace no disponible'}</span></div><small className="help-text">El enlace estará operativo después de aplicar la migración y desplegar la Edge Function public-lead.</small></section><section className="panel settings-card"><div className="settings-icon"><Settings/></div><h2>Conexión Supabase</h2><p>Tu espacio está conectado a Supabase. Los datos comerciales se guardan en tu cuenta.</p><div className="connection-status"><span/> Sesión autenticada · datos en Supabase</div><small className="help-text">Las oportunidades y clientes se consultan y guardan dentro de este comercio.</small></section></div></>}
   </div>
   <footer className="app-footer">VENTA FLOW <span>·</span> Espacio privado <span>·</span> Datos protegidos por Supabase</footer>
  </main>
  {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(false)}}><form className="modal" onSubmit={save}><div className="modal-head"><div><div className="eyebrow">GESTIÓN COMERCIAL</div><h2>{editing?'Editar oportunidad':'Nueva consulta'}</h2></div><button type="button" className="icon-btn" onClick={()=>setModal(false)}><X/></button></div><div className="form-grid"><label>Nombre del cliente *<input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Ej. Ana Pérez"/></label><label>WhatsApp<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="54911..."/></label><label className="span-2">Producto o servicio *<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="¿Qué está buscando?"/></label><label>Importe estimado<input type="number" min="0" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0"/></label><label>Origen<select value={form.source} onChange={e=>setForm({...form,source:e.target.value})}>{['WhatsApp','Instagram','Local','Formulario web','Otro'].map(x=><option key={x}>{x}</option>)}</select></label><label>Próximo contacto<input type="date" value={form.next||''} onChange={e=>setForm({...form,next:e.target.value})}/></label><label>Etapa<select value={form.status||'new'} onChange={e=>setForm({...form,status:e.target.value})}>{stages.map(x=><option value={x.id} key={x.id}>{x.label}</option>)}</select></label><label className="span-2">Notas<textarea rows="3" value={form.notes||''} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Detalles importantes de la consulta..."/></label></div><div className="modal-foot"><button type="button" className="outline-btn" onClick={()=>setModal(false)}>Cancelar</button><button className="primary-btn" type="submit"><Check size={16}/> {editing?'Guardar cambios':'Crear oportunidad'}</button></div></form></div>}
  {toast&&<div className="toast"><Check size={17}/>{toast}</div>}
 </div>
}
function Stat({icon:Icon,label,value,hint}){return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={18}/></div></div><strong>{value}</strong><small>{hint}</small></div>}
function Stage({status}){const s=stages.find(x=>x.id===status)||stages[0];return <span className="stage-pill"><i style={{background:s.color}}/>{s.label}</span>}
function initials(n=''){return n.split(' ').slice(0,2).map(x=>x[0]).join('').toUpperCase()}
function formatDate(d){return new Date(d+'T12:00:00').toLocaleDateString('es-AR',{day:'2-digit',month:'short'})}
function PublicForm({slug}) {
 const [businessName,setBusinessName]=useState('');
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [sentMessages,setSentMessages]=useState([]);
 const [error,setError]=useState('');
 const [draft,setDraft]=useState('');
 const [sessionId]=useState(()=>{
  const key=`ventasflow:public-chat:${slug}:session`;
  try{
   const saved=window.localStorage.getItem(key);
   if(saved&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved))return saved;
   const created=crypto.randomUUID();
   window.localStorage.setItem(key,created);
   return created;
  }catch{return crypto.randomUUID()}
 });
 const [conversationStarted,setConversationStarted]=useState(false);
 const [humanTakeover,setHumanTakeover]=useState(false);
 const scrollRef=React.useRef(null);
 useEffect(()=>{
  let active=true;
  (async()=>{
   if(!supabaseUrl||!supabaseKey){if(active){setError('El canal de consultas no está configurado.');setLoading(false)}return}
   try{
    const response=await fetch(`${supabaseUrl.replace(/\/$/,'')}/functions/v1/public-lead?slug=${encodeURIComponent(slug)}&sessionId=${encodeURIComponent(sessionId)}`,{headers:{apikey:supabaseKey}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||'No encontramos este comercio.');
    if(active){setBusinessName(data.businessName||'');setHumanTakeover(Boolean(data.humanTakeover));setSentMessages(Array.isArray(data.messages)?data.messages:[]);if(Array.isArray(data.messages)&&data.messages.length)setConversationStarted(true)}
   }catch(err){if(active)setError(err.message||'No pudimos cargar el comercio.')}
   finally{if(active)setLoading(false)}
  })();
  return()=>{active=false};
 },[slug]);
 useEffect(()=>{if(scrollRef.current)scrollRef.current.scrollTop=scrollRef.current.scrollHeight},[sentMessages]);
 useEffect(()=>{
  if(!conversationStarted)return;
  let active=true;
  const refresh=async()=>{
   try{
    const response=await fetch(`${supabaseUrl.replace(/\/$/,'')}/functions/v1/public-lead?slug=${encodeURIComponent(slug)}&sessionId=${encodeURIComponent(sessionId)}`,{headers:{apikey:supabaseKey}});
    if(!response.ok)return;
    const data=await response.json().catch(()=>({}));
    if(active&&Array.isArray(data.messages)){setSentMessages(data.messages);setHumanTakeover(Boolean(data.humanTakeover))}
   }catch{}
  };
  const timer=window.setInterval(refresh,4000);
  return()=>{active=false;window.clearInterval(timer)};
 },[conversationStarted,slug,sessionId]);
 const sendMessage=async(value=draft)=>{
  const message=value.trim();
  if(!message||busy)return;
  setBusy(true);setError('');
  try{
   const response=await fetch(`${supabaseUrl.replace(/\/$/,'')}/functions/v1/public-lead`,{
    method:'POST',headers:{'content-type':'application/json',apikey:supabaseKey},
    body:JSON.stringify({slug,sessionId,message,website:''})
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error||'No pudimos guardar tu mensaje. Intentá nuevamente.');
   setHumanTakeover(Boolean(data.humanTakeover));
   await new Promise(resolve=>window.setTimeout(resolve,450));
   const time=new Date().toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'});
   setSentMessages(prev=>[
    ...prev,
    {text:message,time,direction:'visitor'},
    ...(Array.isArray(data.replyParts)?data.replyParts.map(part=>({text:part,time,direction:'merchant',author:'bot'})):data.reply?[{text:data.reply,time,direction:'merchant',author:'bot'}]:[])
   ]);
   setDraft('');
   if(!conversationStarted)setConversationStarted(true);
  }catch(err){setError(err.message||'No pudimos enviar tu mensaje.')}
  finally{setBusy(false)}
 };
 if(loading)return <div className="public-page"><div className="public-brand"><div className="brand-mark">V</div><b>VENTA FLOW</b></div><div className="public-card">Conectando con {businessName||'el comercio'}…</div></div>;
 return <div className="public-chat-page">
  <div className="public-chat-shell">
   <header className="public-chat-header">
    <div className="public-chat-avatar">{(businessName||'C').slice(0,1).toUpperCase()}</div>
    <div className="public-chat-heading"><b>{businessName||'Mi comercio'}</b><span><i/> Asistente virtual{humanTakeover?' · Atención humana activa':''} · Canal de consultas</span></div>
    <span className="public-chat-brand">VENTA FLOW</span>
   </header>
   <div className="public-chat-thread" ref={scrollRef}>
    <div className="chat-day-label">HOY</div>
    <div className="public-chat-row"><div className="public-chat-bubble merchant"><p>¡Hola! 👋 Mi nombre es Lupi, representante de {businessName||'este comercio'}. ¿En qué puedo ayudarte hoy?</p><small>Ahora · Asistente virtual</small></div></div>
    {sentMessages.map((m,i)=><div className={`public-chat-row ${m.direction==='visitor'?'visitor':''}`} key={m.id||i}><div className={`public-chat-bubble ${m.direction==='visitor'?'visitor':'merchant'}`}><p>{m.text}</p><small>{m.time}{m.direction==='visitor'?' ✓✓':m.author==='human'?' · Comercio':' · Asistente virtual'}</small></div></div>)}
    {busy&&<div className="public-chat-row"><div className="public-chat-bubble merchant typing-indicator"><p>{humanTakeover?'El comercio está atendiendo tu consulta…':'Lupi está escribiendo…'}</p></div></div>}
   </div>
   {error&&<div className="public-chat-error" role="alert">{error}</div>}
   <form className="public-chat-composer" onSubmit={e=>{e.preventDefault();sendMessage()}}>
    <input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Escribí tu mensaje…" aria-label="Escribí tu mensaje" maxLength="1800" disabled={busy}/>
    <button className="public-chat-send" type="submit" disabled={!draft.trim()||busy}>{busy?'…':<ArrowUpRight size={18}/>}</button>
   </form>
   <div className="public-chat-privacy">Tus mensajes se guardan para que {businessName||'el comercio'} pueda atender tu consulta.</div>
  </div>
  <div className="public-chat-footer">Una conversación de <b>{businessName||'tu comercio'}</b> · Organizado con <b>VENTA FLOW</b></div>
 </div>
}

function App(){
 const isPublicPath=window.location.pathname.startsWith('/c/');
 const publicSlug=isPublicPath?decodeURIComponent(window.location.pathname.slice(3).split('/')[0]||''):'';
 const [session,setSession]=useState(null),[business,setBusiness]=useState(null),[loading,setLoading]=useState(true),[authMode,setAuthMode]=useState('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[businessName,setBusinessName]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{if(!supabase){setLoading(false);return}supabase.auth.getSession().then(({data})=>{setSession(data.session);setLoading(false)});const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>{setSession(next);if(!next)setBusiness(null)});return()=>subscription.unsubscribe()},[]);
 useEffect(()=>{let active=true;(async()=>{if(!session?.user){setBusiness(null);return}const {data,error}=await supabase.from('business_members').select('business_id,role,businesses(id,name,slug)').eq('user_id',session.user.id).limit(1).maybeSingle();if(!active)return;if(error){setMessage(error.message);return}setBusiness(data?.businesses||null)})();return()=>{active=false}},[session?.user?.id]);
 const submitAuth=async e=>{e.preventDefault();setBusy(true);setMessage('');try{if(authMode==='register'){const {data,error}=await supabase.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:window.location.origin}});if(error)throw error;if(!data.session){setMessage('Cuenta creada. Revisá tu correo para confirmar el registro y después iniciá sesión.');setAuthMode('login')}else setMessage('Cuenta creada correctamente.')}else{const {error}=await supabase.auth.signInWithPassword({email:email.trim(),password});if(error)throw error}}catch(err){setMessage(err.message)}finally{setBusy(false)}};
 const createBusiness=async e=>{e.preventDefault();setBusy(true);setMessage('');try{const {data,error}=await supabase.rpc('create_business_for_current_user',{p_business_name:businessName.trim()});if(error)throw error;setBusiness(Array.isArray(data)?data[0]:data)}catch(err){setMessage(err.message)}finally{setBusy(false)}};
 if(isPublicPath)return <PublicForm slug={publicSlug}/>;
 if(loading)return <div className="auth-screen"><div className="auth-card">Cargando VENTA FLOW…</div></div>;
 if(!supabase)return <div className="auth-screen"><div className="auth-card"><div className="brand-mark">V</div><h1>Falta configurar Supabase</h1><p>Definí VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en las variables de entorno del proyecto.</p></div></div>;
 if(!session)return <div className="auth-screen"><form className="auth-card" onSubmit={submitAuth}><div className="auth-brand"><div className="brand-mark">V</div><div><b>VENTA FLOW</b><small>GESTIÓN COMERCIAL</small></div></div><div className="eyebrow">TU ESPACIO DE TRABAJO</div><h1>{authMode==='register'?'Crear tu cuenta':'Bienvenido de nuevo'}</h1><p>Accedé a tu espacio comercial seguro.</p><label>Correo electrónico<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="tu@comercio.com"/></label><label>Contraseña<input type="password" required minLength="6" autoComplete={authMode==='register'?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo 6 caracteres"/></label>{message&&<div className="auth-message">{message}</div>}<button className="primary-btn full" disabled={busy}>{busy?'Procesando…':authMode==='register'?'Crear cuenta':'Iniciar sesión'}</button><button type="button" className="auth-switch" onClick={()=>{setAuthMode(authMode==='login'?'register':'login');setMessage('')}}>{authMode==='login'?'¿Todavía no tenés cuenta? Crear una':'Ya tengo cuenta. Iniciar sesión'}</button></form></div>;
 if(!business)return <div className="auth-screen"><form className="auth-card" onSubmit={createBusiness}><div className="auth-brand"><div className="brand-mark">V</div><div><b>VENTA FLOW</b><small>PRIMEROS PASOS</small></div></div><div className="eyebrow">CONFIGURÁ TU ESPACIO</div><h1>¿Cómo se llama tu comercio?</h1><p>Este será tu espacio privado para organizar clientes, consultas y ventas.</p><label>Nombre del comercio<input required minLength="2" maxLength="80" value={businessName} onChange={e=>setBusinessName(e.target.value)} placeholder="Ej. Casa Norte"/></label>{message&&<div className="auth-message">{message}</div>}<button className="primary-btn full" disabled={busy}>{busy?'Creando comercio…':'Crear mi comercio'}</button><button type="button" className="auth-switch" onClick={()=>supabase.auth.signOut()}>Cerrar sesión</button></form></div>;
 return <CRMApp business={business} user={session.user}/>;
}

createRoot(document.getElementById('root')).render(<App/>);
