import React, { useEffect, useRef, useState } from 'react';
import { Eye, Save, RotateCcw, Palette, Sparkles, MonitorSmartphone, Store, Utensils, Scissors, Stethoscope, BriefcaseBusiness, Layers3 } from 'lucide-react';

import PhotoField from './PhotoField.jsx';
import './experience-studio.css';

const scenes = { hybrid:'/assets/HYBRID.jpg', showroom:'/assets/SHOWROOM.jpg', lobby:'/assets/LOBBY.jpg' };
const profiles = {
 retail:{ label:'Comercio / tienda', icon:Store, presets:[
  {id:'showroom',name:'Showroom + asesor',title:'Descubrí tu próximo favorito',subtitle:'Explorá productos y encontrá lo que estás buscando.',categories:'NOVEDADES, PRODUCTOS, OFERTAS',assistant:'Asesor de tienda'},
  {id:'catalog',name:'Catálogo comercial',title:'Todo lo que buscás, en un solo lugar',subtitle:'Conocé nuestros productos y consultá disponibilidad.',categories:'CATÁLOGO, DESTACADOS, NOVEDADES',assistant:'Asesor de tienda'}]},
 restaurant:{label:'Restaurante / gastronomía',icon:Utensils,presets:[
  {id:'showroom',name:'Salón y experiencia',title:'Una experiencia para disfrutar',subtitle:'Conocé nuestra propuesta, explorá el salón y prepará tu visita.',categories:'NUESTRA CARTA, EL SALÓN, RESERVAS',assistant:'Anfitrión'},
  {id:'catalog',name:'Carta digital',title:'Sabores para cada momento',subtitle:'Explorá la carta y consultanos por platos y disponibilidad.',categories:'ENTRADAS, PRINCIPALES, BEBIDAS',assistant:'Anfitrión'}]},
 hair:{label:'Peluquería / barbería',icon:Scissors,presets:[
  {id:'showroom',name:'Estudio de belleza',title:'Tu próximo look empieza acá',subtitle:'Conocé el equipo, explorá los servicios y encontrá tu estilo.',categories:'SERVICIOS, PROFESIONALES, INSPIRACIÓN',assistant:'Recepción'},
  {id:'catalog',name:'Servicios y estilos',title:'Encontrá tu próximo estilo',subtitle:'Explorá cortes, color y tratamientos.',categories:'CORTES, COLOR, TRATAMIENTOS',assistant:'Recepción'}]},
 appointments:{label:'Citas / consultas',icon:Stethoscope,presets:[
  {id:'showroom',name:'Centro de atención',title:'Encontrá el espacio para tu consulta',subtitle:'Explorá especialidades, profesionales y cómo prepararte.',categories:'ESPECIALIDADES, PROFESIONALES, TU VISITA',assistant:'Recepción'},
  {id:'catalog',name:'Especialidades',title:'Conocé nuestras áreas de atención',subtitle:'Encontrá información para elegir tu consulta.',categories:'ESPECIALIDADES, PROFESIONALES, INFORMACIÓN',assistant:'Recepción'}]},
 services:{label:'Servicios profesionales',icon:BriefcaseBusiness,presets:[
  {id:'showroom',name:'Estudio profesional',title:'Conocé lo que podemos hacer juntos',subtitle:'Recorré nuestros servicios y proyectos.',categories:'SERVICIOS, PROYECTOS, CONTACTO',assistant:'Asesor'},
  {id:'catalog',name:'Servicios y portfolio',title:'Soluciones para tu próximo proyecto',subtitle:'Explorá nuestras áreas de trabajo y experiencia.',categories:'CONSULTORÍA, PROYECTOS, PRESUPUESTOS',assistant:'Asesor'}]},
 other:{label:'Otro rubro',icon:Layers3,presets:[
  {id:'showroom',name:'Experiencia comercial',title:'Descubrí todo lo que tenemos para vos',subtitle:'Explorá nuestras opciones y hablá con el equipo.',categories:'CONOCENOS, OPCIONES, CONTACTO',assistant:'Asesor'},
  {id:'catalog',name:'Catálogo de opciones',title:'Conocé nuestras propuestas',subtitle:'Explorá la información disponible.',categories:'PROPUESTAS, DESTACADOS, CONSULTAS',assistant:'Asesor'}]}
};
const base={enabled:true,template:'showroom',retailStyle:'general',primaryColor:'#09BCEB',secondaryColor:'#90FF46',backgroundColor:'#0A0420',logoUrl:'',sceneImageUrl:'',heroEyebrow:'',heroTitle:'',heroSubtitle:'',assistantLabel:'Asesor FLOWY',categories:'',assistantWelcome:'¡Hola! ¿En qué podemos ayudarte hoy?'};
const brandPresets=[
 {id:'clean',name:'Claro y moderno',description:'Limpio, luminoso y versátil.',primaryColor:'#2563EB',secondaryColor:'#0F766E',backgroundColor:'#F5F7FB'},
 {id:'premium',name:'Premium oscuro',description:'Elegante, sobrio y de alto contraste.',primaryColor:'#D6B36A',secondaryColor:'#F1D9A5',backgroundColor:'#17191F'},
 {id:'natural',name:'Natural',description:'Cálido, orgánico y cercano.',primaryColor:'#496B45',secondaryColor:'#A6BD79',backgroundColor:'#F3F4E9'},
 {id:'tech',name:'Tecnológico',description:'Actual, digital y energético.',primaryColor:'#4F46E5',secondaryColor:'#06B6D4',backgroundColor:'#F1F5F9'},
 {id:'warm',name:'Cálido y artesanal',description:'Amable, humano y acogedor.',primaryColor:'#B45336',secondaryColor:'#E7A75B',backgroundColor:'#FBF4EA'}
];

export default function ExperienceStudio({business,supabase,notify,businessCategory='other'}) {
 const [settings,setSettings]=useState(base),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[previewDevice,setPreviewDevice]=useState('desktop');
 const healthyPresets=[{id:'showroom',name:'Tienda saludable',title:'Bienestar que empieza en tu mesa',subtitle:'Descubrí alimentos naturales, opciones nutritivas y productos para cada momento.',categories:'FRUTOS SECOS, SEMILLAS, SUPLEMENTOS',assistant:'Asesor de tienda'},{id:'catalog',name:'Catálogo saludable',title:'Todo lo natural, en un solo lugar',subtitle:'Explorá productos, categorías y opciones para tu día a día.',categories:'FRUTOS SECOS, ALMACÉN, NUTRICIÓN',assistant:'Asesor de tienda'}];
 const generalPresets=[{id:'showroom',name:'Local interactivo',title:'Bienvenido a nuestra tienda',subtitle:'Explorá productos, conocé nuestras propuestas y encontrá lo que necesitás.',categories:'PRODUCTOS, DESTACADOS, CONTACTO',assistant:'Asesor de tienda'},{id:'catalog',name:'Catálogo comercial',title:'Todo lo que buscás, en un solo lugar',subtitle:'Conocé nuestros productos y consultá opciones y disponibilidad.',categories:'CATÁLOGO, DESTACADOS, NOVEDADES',assistant:'Asesor de tienda'}];
 const profile=businessCategory==='retail'&&settings.retailStyle==='healthy'?{...profiles.retail,label:'Dietética / tienda saludable',presets:healthyPresets}:businessCategory==='retail'&&settings.retailStyle==='general'?{...profiles.retail,label:'Comercio / tienda',presets:generalPresets}:profiles[businessCategory]||profiles.other;
 const selected=profile.presets.find(p=>p.id===settings.template)||profile.presets[0];
 // Solo se reemplazan textos vacíos o de fábrica; lo escrito por el comercio se conserva.
 const sceneFor=(id,current,style=settings.retailStyle)=>style==='healthy'||style==='general'?(current||''):current&&(businessCategory==='retail'||!Object.values(scenes).includes(current))?current:(businessCategory==='retail'?scenes[id]:'');
 const applyPreset=(id,force)=>{const preset=profile.presets.find(p=>p.id===id)||profile.presets[0];setSettings(s=>{const pick=(value,key)=>force||!value||value===base.assistantLabel||Object.values(profiles).some(p=>p.presets.some(x=>x[key]===value))?preset[key]:value;return {...s,template:preset.id,heroTitle:pick(s.heroTitle,'title'),heroSubtitle:pick(s.heroSubtitle,'subtitle'),categories:pick(s.categories,'categories'),assistantLabel:pick(s.assistantLabel,'assistant'),sceneImageUrl:sceneFor(preset.id,s.sceneImageUrl)}})};
 useEffect(()=>{let alive=true;(async()=>{if(!business?.id)return;setLoading(true);const {data,error}=await supabase.from('business_lupi_settings').select('profile,special_dates').eq('business_id',business.id).maybeSingle();if(!alive)return;if(error)notify('No se pudo cargar la experiencia: '+error.message);else{const saved=data?.profile?.experience||{};const savedRetailStyle=saved.retailStyle||(saved.sceneImageUrl||saved.template==='showroom'?'fashion':'general');const savedProfile=businessCategory==='retail'&&savedRetailStyle==='healthy'?{...profiles.retail,presets:healthyPresets}:businessCategory==='retail'&&savedRetailStyle==='general'?{...profiles.retail,presets:generalPresets}:businessCategory==='retail'?profiles.retail:profile;const savedTemplate=saved.template==='lobby'?'showroom':saved.template;const preset=savedProfile.presets.find(p=>p.id===savedTemplate)||savedProfile.presets[0];setSettings({...base,...saved,retailStyle:savedRetailStyle,template:preset.id,heroTitle:saved.heroTitle||preset.title,heroSubtitle:saved.heroSubtitle||preset.subtitle,categories:saved.categories||preset.categories,assistantLabel:saved.assistantLabel||preset.assistant,sceneImageUrl:sceneFor(preset.id,saved.sceneImageUrl,savedRetailStyle)});}setLoading(false)})();return()=>{alive=false}},[business?.id,businessCategory]);
 const update=(key,value)=>setSettings(s=>({...s,[key]:value}));
 const applyBrandPreset=id=>{const preset=brandPresets.find(item=>item.id===id);if(!preset)return;setSettings(s=>({...s,primaryColor:preset.primaryColor,secondaryColor:preset.secondaryColor,backgroundColor:preset.backgroundColor}))};
 const changeRetailStyle=value=>{const presets=value==='healthy'?healthyPresets:value==='general'?generalPresets:profiles.retail.presets;const preset=presets[0];setSettings(s=>({...s,retailStyle:value,template:preset.id,heroTitle:preset.title,heroSubtitle:preset.subtitle,categories:preset.categories,assistantLabel:preset.assistant,sceneImageUrl:value==='fashion'?scenes.showroom:''}))};
 const save=async()=>{if(!business?.id||saving)return;for(const url of [settings.logoUrl,settings.sceneImageUrl,settings.entryPhotoUrl,settings.receptionPhotoUrl,settings.hallPhotoUrl,settings.ambientSoundUrl])if(url&&!/^https:\/\//i.test(url.trim())&&!url.startsWith('/assets/')){notify('Usá una URL pública HTTPS o una ruta local /assets/.');return}setSaving(true);try{const {data,error:readError}=await supabase.from('business_lupi_settings').select('profile,special_dates').eq('business_id',business.id).maybeSingle();if(readError)throw readError;const profileData={...(data?.profile||{}),experience:settings};const {error}=await supabase.from('business_lupi_settings').upsert({business_id:business.id,profile:profileData,special_dates:data?.special_dates||[],updated_at:new Date().toISOString()},{onConflict:'business_id'});if(error)throw error;notify('Plantilla guardada. Abrí el enlace público para revisar el local virtual.')}catch(error){notify('No se pudo guardar la experiencia: '+error.message)}finally{setSaving(false)}};
 const [stage,setStage]=useState('entry'),[rooms,setRooms]=useState([]),[professionals,setProfessionals]=useState([]),frame=useRef(null);
 useEffect(()=>{if(!business?.id)return;supabase.from('business_booking_resources').select('name,capacity,resource_type').eq('business_id',business.id).eq('is_active',true).then(({data})=>{setRooms((data||[]).filter(x=>x.resource_type==='room'));setProfessionals((data||[]).filter(x=>x.resource_type==='person'))})},[business?.id]);
 const send=()=>frame.current?.contentWindow?.postMessage({type:'preview',experience:settings,category:businessCategory,businessName:business?.name||'Mi negocio',rooms,professionals,stage},window.location.origin);
 useEffect(()=>{send();const ready=e=>{if(e.origin===window.location.origin&&e.data?.type==='preview-ready')send()};window.addEventListener('message',ready);return()=>window.removeEventListener('message',ready)});
 const reset=()=>{if(window.confirm('¿Reemplazar tus textos por los de la plantilla?'))applyPreset(profile.presets[0].id,true)};
 if(loading)return <div className="panel experience-loading">Cargando plantillas de {profile.label.toLowerCase()}…</div>;
 const tour=['restaurant','hair','appointments'].includes(businessCategory);
 const photos=[['entry','Foto de la entrada','La fachada o la puerta de tu local.'],['reception','Foto de recepción','Quien recibe o el mostrador, con la persona centrada.'],['hall',businessCategory==='restaurant'?'Foto del salón':businessCategory==='hair'?'Foto del salón':'Foto de la sala de espera',businessCategory==='restaurant'?'Sin foto, el salón se muestra en 3D.':'Un lugar amplio: encima va la lista de turnos.']];
 const checks=tour?[...photos.map(([n,l])=>[Boolean(settings[n+'PhotoUrl']),l]),businessCategory==='restaurant'?[rooms.length>0,'Salón con capacidad (se carga en Reservas)']:[professionals.length>0,'Profesionales como recurso "persona" (se cargan en Reservas)']]:[];
 const field=(key,label,max)=><label>{label}<input maxLength={max} value={settings[key]||''} onChange={e=>update(key,e.target.value)}/></label>;
 let step=0; const title=text=><h3><i>{++step}</i>{text}</h3>;
 return <div className="experience-studio">
  <div className="page-heading"><div><h1>Tu local virtual</h1><p>{profile.label}. Completá los pasos y mirá el resultado en el teléfono.</p></div><div className="xs-row">{business?.slug&&<a className="outline-btn" href={'/c/'+business.slug} target="_blank" rel="noreferrer">Ver mi página</a>}<button className="primary-btn" onClick={save} disabled={saving}><Save size={16}/>{saving?'Guardando…':'Guardar'}</button></div></div>
  <div className="xs">
   <div className="xs-steps">
    {tour&&<section className="panel xs-step"><b>Para que quede completa</b><ul className="xs-check">{checks.map(([ok,label])=><li key={label}>{ok?'✅':'⬜'} {label}</li>)}</ul></section>}
    {businessCategory==='retail'&&<section className="panel xs-step"><b>Tipo de comercio</b><p>Elegí la identidad visual que mejor representa tu tienda. Esto no cambia tu inventario ni tus pedidos.</p><label>Estilo de tienda<select value={settings.retailStyle||'fashion'} onChange={e=>changeRetailStyle(e.target.value)}><option value="fashion">Indumentaria / showroom</option><option value="healthy">Dietética / tienda saludable</option><option value="general">Comercio general</option></select></label></section>}
    {tour?<section className="panel xs-step">{title('Tus fotos')}<p>Mejor en vertical. Se achican solas al subirlas.</p>
      {photos.map(([name,label,help])=><div key={name} onClick={()=>setStage(name==='reception'?'host':name)}><PhotoField name={name} label={label} settings={settings} update={update} supabase={supabase} businessId={business.id} notify={notify}/><small>{help}</small></div>)}
     </section>:<section className="panel xs-step">{title('Diseño')}<p>Elegí una de las dos formas de presentar tu negocio. El rubro adapta los textos y la identidad visual.</p><div className="xs-row">{profile.presets.map(p=><button type="button" className="outline-btn" key={p.id} aria-pressed={settings.template===p.id} onClick={()=>applyPreset(p.id)}>{p.name}</button>)}</div>{field('sceneImageUrl','Imagen de fondo (enlace HTTPS)')}</section>}
    <section className="panel xs-step" onFocus={()=>setStage('entry')}>{title('La entrada')}
     {tour&&<div className="xs-row"><small>Textos sugeridos:</small>{profile.presets.map(p=><button type="button" className="outline-btn" key={p.id} onClick={()=>{if(window.confirm('¿Reemplazar título y subtítulo?')){update('heroTitle',p.title);update('heroSubtitle',p.subtitle)}}}>{p.name}</button>)}</div>}
     {field('heroTitle','Título',90)}{field('heroSubtitle','Subtítulo',160)}
     {!tour&&field('categories','Secciones (separadas por coma)',180)}
    </section>
    <section className="panel xs-step" onFocus={()=>setStage('host')}>{title('La recepción')}<p>Quién saluda y qué dice.</p>{field('assistantLabel','Nombre',40)}{field('assistantWelcome','Saludo',300)}</section>
    <section className="panel xs-step"><b>Configuraciones predefinidas</b><p>Elegí una identidad visual lista para usar. Después podés ajustar cada color manualmente.</p><div className="xs-preset-grid">{brandPresets.map(p=><button type="button" key={p.id} className="outline-btn xs-brand-preset" onClick={()=>applyBrandPreset(p.id)}><span className="xs-brand-swatches"><i style={{background:p.primaryColor}}/><i style={{background:p.secondaryColor}}/><i style={{background:p.backgroundColor,border:'1px solid #9ca3af'}}/></span><strong>{p.name}</strong><small>{p.description}</small></button>)}</div></section>
    <section className="panel xs-step">{title('Tu marca')}{field('logoUrl','Logo (enlace HTTPS, opcional)')}
     <div className="xs-row"><label>Color de botones<input type="color" value={settings.primaryColor} onChange={e=>update('primaryColor',e.target.value)}/></label><label>Color de fondo<input type="color" value={settings.backgroundColor} onChange={e=>update('backgroundColor',e.target.value)}/></label>{(!tour||businessCategory==='restaurant')&&<label>Color secundario<input type="color" value={settings.secondaryColor} onChange={e=>update('secondaryColor',e.target.value)}/></label>}</div>
     {tour&&field('ambientSoundUrl','Sonido ambiente (enlace a MP3, opcional)')}
    </section>
    <div className="xs-row"><button className="outline-btn" onClick={reset}><RotateCcw size={14}/> Restaurar textos</button><button className="primary-btn" onClick={save} disabled={saving}><Save size={15}/> Guardar</button></div>
   </div>
   <aside className="xs-preview"><b><Eye size={16}/> Así lo ve tu cliente</b>
    {tour&&<div className="xs-row">{[['entry','Entrada'],['host','Recepción'],['hall',businessCategory==='restaurant'?'Salón':'Turnos']].map(([id,l])=><button type="button" className="outline-btn" key={id} aria-pressed={stage===id} onClick={()=>setStage(id)}>{l}</button>)}</div>}
    <div className="xs-phone"><iframe ref={frame} src="/preview" title="Vista previa"/></div>
    <small>Incluye los cambios sin guardar. El chat no responde acá.</small>
   </aside>
  </div>
 </div>;
}
