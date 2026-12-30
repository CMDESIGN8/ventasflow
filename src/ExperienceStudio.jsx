import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Save, RotateCcw, Palette, Sparkles, MonitorSmartphone, Store, Utensils, Scissors, Stethoscope, BriefcaseBusiness, Layers3 } from 'lucide-react';

import PhotoField from './PhotoField.jsx';

const scenes = { hybrid:'/assets/HYBRID.jpg', showroom:'/assets/SHOWROOM.jpg', lobby:'/assets/LOBBY.jpg' };
const profiles = {
 retail:{ label:'Comercio / tienda', icon:Store, presets:[
  {id:'showroom',name:'Showroom + asesor',title:'Descubrí tu próximo favorito',subtitle:'Explorá productos y encontrá lo que estás buscando.',categories:'NOVEDADES, PRODUCTOS, OFERTAS',assistant:'Asesor de tienda'},
  {id:'catalog',name:'Catálogo comercial',title:'Todo lo que buscás, en un solo lugar',subtitle:'Conocé nuestros productos y consultá disponibilidad.',categories:'CATÁLOGO, DESTACADOS, NOVEDADES',assistant:'Asesor de tienda'},
  {id:'lobby',name:'Local interactivo',title:'Bienvenido a nuestra tienda',subtitle:'Recorré el espacio y descubrí nuestras propuestas.',categories:'EXPLORAR, DESTACADOS, CONTACTO',assistant:'Asesor de tienda'}]},
 restaurant:{label:'Restaurante / gastronomía',icon:Utensils,presets:[
  {id:'showroom',name:'Salón y experiencia',title:'Una experiencia para disfrutar',subtitle:'Conocé nuestra propuesta, explorá el salón y prepará tu visita.',categories:'NUESTRA CARTA, EL SALÓN, RESERVAS',assistant:'Anfitrión'},
  {id:'catalog',name:'Carta digital',title:'Sabores para cada momento',subtitle:'Explorá la carta y consultanos por platos y disponibilidad.',categories:'ENTRADAS, PRINCIPALES, BEBIDAS',assistant:'Anfitrión'},
  {id:'lobby',name:'Restaurante inmersivo',title:'Tu próxima mesa te espera',subtitle:'Conocé el ambiente y coordiná tu visita.',categories:'AMBIENTE, EXPERIENCIA, RESERVAS',assistant:'Anfitrión'}]},
 hair:{label:'Peluquería / barbería',icon:Scissors,presets:[
  {id:'showroom',name:'Estudio de belleza',title:'Tu próximo look empieza acá',subtitle:'Conocé el equipo, explorá los servicios y encontrá tu estilo.',categories:'SERVICIOS, PROFESIONALES, INSPIRACIÓN',assistant:'Recepción'},
  {id:'catalog',name:'Servicios y estilos',title:'Encontrá tu próximo estilo',subtitle:'Explorá cortes, color y tratamientos.',categories:'CORTES, COLOR, TRATAMIENTOS',assistant:'Recepción'},
  {id:'lobby',name:'Estudio inmersivo',title:'Bienvenido a nuestro estudio',subtitle:'Conocé el espacio y coordiná tu visita.',categories:'EL ESTUDIO, EL EQUIPO, TURNOS',assistant:'Recepción'}]},
 appointments:{label:'Citas / consultas',icon:Stethoscope,presets:[
  {id:'showroom',name:'Centro de atención',title:'Encontrá el espacio para tu consulta',subtitle:'Explorá especialidades, profesionales y cómo prepararte.',categories:'ESPECIALIDADES, PROFESIONALES, TU VISITA',assistant:'Recepción'},
  {id:'catalog',name:'Especialidades',title:'Conocé nuestras áreas de atención',subtitle:'Encontrá información para elegir tu consulta.',categories:'ESPECIALIDADES, PROFESIONALES, INFORMACIÓN',assistant:'Recepción'},
  {id:'lobby',name:'Centro inmersivo',title:'Te damos la bienvenida',subtitle:'Conocé el centro y solicitá información para tu cita.',categories:'EL CENTRO, ATENCIÓN, TURNOS',assistant:'Recepción'}]},
 services:{label:'Servicios profesionales',icon:BriefcaseBusiness,presets:[
  {id:'showroom',name:'Estudio profesional',title:'Conocé lo que podemos hacer juntos',subtitle:'Recorré nuestros servicios y proyectos.',categories:'SERVICIOS, PROYECTOS, CONTACTO',assistant:'Asesor'},
  {id:'catalog',name:'Servicios y portfolio',title:'Soluciones para tu próximo proyecto',subtitle:'Explorá nuestras áreas de trabajo y experiencia.',categories:'CONSULTORÍA, PROYECTOS, PRESUPUESTOS',assistant:'Asesor'},
  {id:'lobby',name:'Estudio inmersivo',title:'Bienvenido a nuestro espacio',subtitle:'Conocé nuestro trabajo y contanos qué necesitás.',categories:'CONOCENOS, PROPUESTAS, CONTACTO',assistant:'Asesor'}]},
 other:{label:'Otro rubro',icon:Layers3,presets:[
  {id:'showroom',name:'Experiencia comercial',title:'Descubrí todo lo que tenemos para vos',subtitle:'Explorá nuestras opciones y hablá con el equipo.',categories:'CONOCENOS, OPCIONES, CONTACTO',assistant:'Asesor'},
  {id:'catalog',name:'Catálogo de opciones',title:'Conocé nuestras propuestas',subtitle:'Explorá la información disponible.',categories:'PROPUESTAS, DESTACADOS, CONSULTAS',assistant:'Asesor'},
  {id:'lobby',name:'Espacio inmersivo',title:'Bienvenido a tu espacio',subtitle:'Recorré el negocio y descubrí cómo podemos ayudarte.',categories:'EXPLORAR, INFORMACIÓN, CONTACTO',assistant:'Asesor'}]}
};
const base={enabled:true,template:'showroom',primaryColor:'#09BCEB',secondaryColor:'#90FF46',backgroundColor:'#0A0420',logoUrl:'',sceneImageUrl:'',heroEyebrow:'',heroTitle:'',heroSubtitle:'',assistantLabel:'Asesor FLOWY',categories:'',assistantWelcome:'¡Hola! ¿En qué podemos ayudarte hoy?'};

export default function ExperienceStudio({business,supabase,notify,businessCategory='other'}) {
 const profile=profiles[businessCategory]||profiles.other;
 const [settings,setSettings]=useState(base),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[previewDevice,setPreviewDevice]=useState('desktop');
 const selected=profile.presets.find(p=>p.id===settings.template)||profile.presets[0];
 // Solo se reemplazan textos vacíos o de fábrica; lo escrito por el comercio se conserva.
 const sceneFor=(id,current)=>current&&(businessCategory==='retail'||!Object.values(scenes).includes(current))?current:(businessCategory==='retail'?scenes[id]:'');
 const applyPreset=(id,force)=>{const preset=profile.presets.find(p=>p.id===id)||profile.presets[0];setSettings(s=>{const pick=(value,key)=>force||!value||value===base.assistantLabel||Object.values(profiles).some(p=>p.presets.some(x=>x[key]===value))?preset[key]:value;return {...s,template:preset.id,heroTitle:pick(s.heroTitle,'title'),heroSubtitle:pick(s.heroSubtitle,'subtitle'),categories:pick(s.categories,'categories'),assistantLabel:pick(s.assistantLabel,'assistant'),sceneImageUrl:sceneFor(preset.id,s.sceneImageUrl)}})};
 useEffect(()=>{let alive=true;(async()=>{if(!business?.id)return;setLoading(true);const {data,error}=await supabase.from('business_lupi_settings').select('profile,special_dates').eq('business_id',business.id).maybeSingle();if(!alive)return;if(error)notify('No se pudo cargar la experiencia: '+error.message);else{const saved=data?.profile?.experience||{};const preset=profile.presets.find(p=>p.id===saved.template)||profile.presets[0];setSettings({...base,...saved,template:preset.id,heroTitle:saved.heroTitle||preset.title,heroSubtitle:saved.heroSubtitle||preset.subtitle,categories:saved.categories||preset.categories,assistantLabel:saved.assistantLabel||preset.assistant,sceneImageUrl:sceneFor(preset.id,saved.sceneImageUrl)});}setLoading(false)})();return()=>{alive=false}},[business?.id,businessCategory]);
 const update=(key,value)=>setSettings(s=>({...s,[key]:value}));
 const save=async()=>{if(!business?.id||saving)return;for(const url of [settings.logoUrl,settings.sceneImageUrl,settings.entryPhotoUrl,settings.receptionPhotoUrl,settings.hallPhotoUrl,settings.ambientSoundUrl])if(url&&!/^https:\/\//i.test(url.trim())&&!url.startsWith('/assets/')){notify('Usá una URL pública HTTPS o una ruta local /assets/.');return}setSaving(true);try{const {data,error:readError}=await supabase.from('business_lupi_settings').select('profile,special_dates').eq('business_id',business.id).maybeSingle();if(readError)throw readError;const profileData={...(data?.profile||{}),experience:settings};const {error}=await supabase.from('business_lupi_settings').upsert({business_id:business.id,profile:profileData,special_dates:data?.special_dates||[],updated_at:new Date().toISOString()},{onConflict:'business_id'});if(error)throw error;notify('Plantilla guardada. Abrí el enlace público para revisar el local virtual.')}catch(error){notify('No se pudo guardar la experiencia: '+error.message)}finally{setSaving(false)}};
 const reset=()=>{if(window.confirm('¿Reemplazar tus textos por los de la plantilla?'))applyPreset(profile.presets[0].id,true)};
 if(loading)return <div className="panel experience-loading">Cargando plantillas de {profile.label.toLowerCase()}…</div>;
 const Icon=profile.icon;
 return <div className="experience-studio">
  <div className="page-heading"><div><div className="eyebrow">FLOWY IMMERSIVE · TEMPLATE STUDIO</div><h1>Tu local virtual</h1><p>Elegí una plantilla estándar para {business?.name||'tu negocio'} y personalizá su identidad. La plantilla no inventa productos, servicios, precios ni disponibilidad.</p></div><button className="primary-btn" onClick={save} disabled={saving}><Save size={16}/>{saving?'Guardando…':'Guardar experiencia'}</button></div>
  <div className="experience-studio-grid">
   <section className="panel experience-editor">
    <div className="experience-section-title"><Layers3 size={18}/><div><b>Plantillas para {profile.label.toLowerCase()}</b><small>La estructura inicial cambia según el rubro.</small></div></div>
    <div className="experience-template-grid">{profile.presets.map(p=><button type="button" key={p.id} className={'experience-template-card '+(settings.template===p.id?'selected':'')} onClick={()=>applyPreset(p.id)}><span>{p.id==='showroom'?'01':p.id==='catalog'?'02':'03'}</span><b>{p.name}</b><small>{p.categories.replaceAll(',', ' · ')}</small></button>)}</div>
    <div className="experience-section-title"><Palette size={18}/><div><b>Identidad visual</b><small>Personalizá marca, ambiente y colores.</small></div></div>
    <label>URL del logo<input value={settings.logoUrl||''} onChange={e=>update('logoUrl',e.target.value)} placeholder="https://…/logo.png"/></label>
    <label>Imagen del local / ambiente<input value={settings.sceneImageUrl||''} onChange={e=>update('sceneImageUrl',e.target.value)} placeholder="https://…/ambiente.jpg"/></label>
    {['restaurant','hair','appointments'].includes(businessCategory)&&<>
      {[['entry','Foto de la entrada'],['reception','Foto de recepción'],['hall',businessCategory==='restaurant'?'Foto del salón (sin foto se muestra en 3D)':businessCategory==='hair'?'Foto del salón':'Foto de la sala de espera']].map(([name,label])=><PhotoField key={name} name={name} label={label} settings={settings} update={update} supabase={supabase} businessId={business.id} notify={notify}/>)}
      <label>Sonido ambiente (opcional, enlace a MP3)<input value={settings.ambientSoundUrl||''} onChange={ev=>update('ambientSoundUrl',ev.target.value)} placeholder="https://…"/></label>
    </>}
    <div className="experience-color-grid"><label>Color principal<input type="color" value={settings.primaryColor} onChange={e=>update('primaryColor',e.target.value)}/></label><label>Color secundario<input type="color" value={settings.secondaryColor} onChange={e=>update('secondaryColor',e.target.value)}/></label><label>Fondo<input type="color" value={settings.backgroundColor} onChange={e=>update('backgroundColor',e.target.value)}/></label></div>
    <div className="experience-section-title"><Sparkles size={18}/><div><b>Contenido de bienvenida</b><small>Editable; los datos reales se completan desde la configuración del negocio.</small></div></div>
    <label>Antetítulo<input maxLength="70" value={settings.heroEyebrow||''} onChange={e=>update('heroEyebrow',e.target.value)} placeholder={profile.label.toUpperCase()}/></label>
    <label>Título principal<input maxLength="90" value={settings.heroTitle||''} onChange={e=>update('heroTitle',e.target.value)}/></label>
    <label>Subtítulo<input maxLength="160" value={settings.heroSubtitle||''} onChange={e=>update('heroSubtitle',e.target.value)}/></label>
    <label>Secciones visibles (separadas por coma)<input maxLength="180" value={settings.categories||''} onChange={e=>update('categories',e.target.value)}/></label>
    <div className="experience-section-title"><MonitorSmartphone size={18}/><div><b>Asistente FLOWY</b><small>Personalizá cómo se presenta el asesor.</small></div></div>
    <label>Nombre del asesor<input maxLength="40" value={settings.assistantLabel||''} onChange={e=>update('assistantLabel',e.target.value)}/></label>
    <label>Mensaje de bienvenida<textarea rows="3" maxLength="300" value={settings.assistantWelcome||''} onChange={e=>update('assistantWelcome',e.target.value)}/></label>
    <div className="experience-editor-actions"><button className="outline-btn" onClick={reset}><RotateCcw size={14}/> Restaurar plantilla del rubro</button><button className="primary-btn" onClick={save} disabled={saving}><Save size={15}/> Guardar cambios</button></div>
   </section>
   <section className="experience-preview-column"><div className="experience-preview-toolbar"><div><b><Eye size={16}/> Vista previa</b><small>Vista conceptual de la plantilla seleccionada.</small></div><div><button className={previewDevice==='desktop'?'selected':''} onClick={()=>setPreviewDevice('desktop')}>Desktop</button><button className={previewDevice==='mobile'?'selected':''} onClick={()=>setPreviewDevice('mobile')}>Móvil</button></div></div>
    <div className={'experience-preview-frame '+previewDevice+' template-'+settings.template} style={{'--exp-primary':settings.primaryColor,'--exp-secondary':settings.secondaryColor,'--exp-bg':settings.backgroundColor,'--exp-scene':settings.sceneImageUrl? 'url("'+settings.sceneImageUrl+'")':'none'}}>
     <div className="experience-preview-top"><span>{settings.logoUrl?<img src={settings.logoUrl} alt="Logo del comercio"/>:<><Icon size={17}/>{business?.name||'Mi negocio'}</>}</span><small>● EXPERIENCIA ACTIVA</small></div>
     <div className="experience-preview-hero"><div className="experience-orbit orbit-one"/><div className="experience-orbit orbit-two"/><span className="experience-kicker">{settings.heroEyebrow||profile.label.toUpperCase()}</span><h2>{settings.heroTitle||selected.title}</h2><p>{settings.heroSubtitle||selected.subtitle}</p><div className="experience-preview-tags">{(settings.categories||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=><span key={x}>{x}</span>)}</div></div>
     <div className="experience-preview-bottom"><div className="experience-preview-avatar">✦</div><div><b>{settings.assistantLabel||selected.assistant}</b><p>{settings.assistantWelcome}</p></div><span>↗</span></div>
    </div><div className="experience-preview-note">La plantilla define el diseño y las secciones. Productos, carta, servicios, profesionales, turnos y contenido real deben configurarse en sus módulos correspondientes.</div>
   </section>
  </div>
 </div>;
}
