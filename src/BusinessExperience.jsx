import React from 'react';
import { ArrowUpRight, Compass, MessageCircle, Scissors, Sparkles, Stethoscope, BriefcaseBusiness, Store, Clock3, MapPin, Leaf, ShoppingBasket, Sprout, Wheat, Heart, Package } from 'lucide-react';
import './business-experience.css';

const profiles = {
  hair: {
    eyebrow: 'TU ESPACIO DE BELLEZA', title: 'Tu próximo look empieza acá',
    subtitle: 'Conocé el equipo, explorá los servicios y encontrá el momento ideal para vos.',
    icon: Scissors, label: 'ESTUDIO DE BELLEZA',
    zones: [['Servicios','Cortes, color y tratamientos','Quiero conocer los servicios'],['Nuestro equipo','Profesionales y especialidades','Quiero conocer al equipo'],['Inspiración','Estilos y trabajos realizados','Quiero ver estilos']],
    action: 'RESERVAR TURNO', prompt: 'Quiero reservar un turno. ¿Qué días y horarios tienen disponibles?'
  },
  appointments: {
    eyebrow: 'ATENCIÓN PERSONALIZADA', title: 'Encontrá el espacio para tu consulta',
    subtitle: 'Explorá las especialidades, conocé a los profesionales y coordiná tu cita.',
    icon: Stethoscope, label: 'CENTRO DE ATENCIÓN',
    zones: [['Especialidades','Áreas y tipos de consulta','Quiero conocer las especialidades'],['Profesionales','Conocé quién puede atenderte','Quiero conocer los profesionales'],['Prepará tu visita','Información útil antes de venir','¿Qué necesito para mi consulta?']],
    action: 'SOLICITAR TURNO', prompt: 'Quiero solicitar un turno. ¿Qué disponibilidad tienen?'
  },
  services: {
    eyebrow: 'SOLUCIONES PARA VOS', title: 'Conocé lo que podemos hacer juntos',
    subtitle: 'Recorré nuestros servicios, trabajos y formas de empezar un proyecto.',
    icon: BriefcaseBusiness, label: 'ESTUDIO PROFESIONAL',
    zones: [['Servicios','Qué hacemos y cómo trabajamos','Quiero conocer sus servicios'],['Proyectos','Experiencia y trabajos realizados','Quiero ver proyectos'],['Empezar','Contanos qué necesitás','Quiero solicitar un presupuesto']],
    action: 'SOLICITAR PROPUESTA', prompt: 'Quiero contarles lo que necesito y solicitar una propuesta.'
  },
  retail: {
    eyebrow: 'TU TIENDA, A TU MANERA', title: 'Encontrá lo que estás buscando',
    subtitle: 'Explorá productos, conocé las opciones y consultá con nuestro equipo.',
    icon: Store, label: 'TIENDA / COMERCIO',
    zones: [['Productos','Conocé todo lo que tenemos','Quiero conocer los productos'],['Novedades','Descubrí las últimas incorporaciones','Quiero ver las novedades'],['Asesoramiento','Te ayudamos a elegir','Quiero hablar con un asesor']],
    action: 'EXPLORAR PRODUCTOS', prompt: 'Quiero conocer los productos y las opciones disponibles.'
  },
  healthy: {
    eyebrow: 'ALIMENTACIÓN CONSCIENTE', title: 'Bienestar que empieza en tu mesa',
    subtitle: 'Descubrí alimentos naturales, opciones nutritivas y productos para cada momento.',
    icon: Leaf, label: 'DIETÉTICA · ALIMENTOS NATURALES',
    zones: [['Frutos secos y semillas','Energía natural para todos los días','Quiero conocer frutos secos y semillas'],['Suplementos y nutrición','Opciones para acompañar tu bienestar','Quiero conocer suplementos'],['Almacén saludable','Harinas, legumbres, cereales y más','Quiero explorar el almacén saludable']],
    action: 'EXPLORAR LA TIENDA', prompt: 'Quiero explorar los productos de la dietética.'
  },
  other: {
    eyebrow: 'BIENVENIDO A TU ESPACIO', title: 'Descubrí todo lo que tenemos para vos',
    subtitle: 'Explorá el negocio, conocé nuestras opciones y hablá con una persona cuando lo necesites.',
    icon: Sparkles, label: 'EXPERIENCIA DIGITAL',
    zones: [['Conocenos','Quiénes somos y cómo podemos ayudarte','Quiero conocer el negocio'],['Opciones','Explorá productos y servicios','Quiero conocer las opciones'],['Contacto','Estamos para ayudarte','Quiero hablar con el equipo']],
    action: 'HABLAR CON FLOWY', prompt: 'Hola, quiero conocer más sobre el negocio.'
  }
};

const healthyVisuals = [ShoppingBasket, Sprout, Wheat];
const validHex = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
const luminance = hex => {
  const channels = hex.slice(1).match(/.{2}/g).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
};

export default function BusinessExperience({ category='other', businessName, experience={}, onAsk=()=>{}, onTalk=()=>{} }) {
  const retailStyle = experience.retailStyle || 'fashion';
  const profileKey = category === 'retail' && retailStyle === 'healthy' ? 'healthy' : category;
  const profile = profiles[profileKey] || profiles.other;
  const Icon = profile.icon;
  const custom = (experience.categories || '').split(',').map(x=>x.trim()).filter(Boolean);
  const zones = custom.length ? custom.slice(0,3).map((name,i)=>[name,profile.zones[i]?.[1] || 'Conocé más información',profile.zones[i]?.[2] || `Quiero conocer más sobre ${name}`]) : profile.zones;
  const title = experience.heroTitle || profile.title;
  const subtitle = experience.heroSubtitle || profile.subtitle;
  const isCatalog = experience.template === 'catalog';
  const isHealthy = profileKey === 'healthy';
  const isFashion = category === 'retail' && retailStyle === 'fashion';
  const primaryAction = isCatalog ? (isHealthy ? 'VER CATEGORÍAS' : 'VER CATÁLOGO') : profile.action;
  const primary = validHex(experience.primaryColor, '#09BCEB');
  const secondary = validHex(experience.secondaryColor, '#90FF46');
  const background = validHex(experience.backgroundColor, '#F3F4EF');
  const isLightBackground = luminance(background) > .42;
  const foreground = isLightBackground ? '#1D2B25' : '#F5F8FF';
  const muted = isLightBackground ? '#637168' : '#C2CAD5';
  const brandStyle = {
    '--world-scene': experience.sceneImageUrl ? `url("${experience.sceneImageUrl}")` : 'none',
    '--world-primary': primary,
    '--world-secondary': secondary,
    '--world-background': background,
    '--world-text': foreground,
    '--world-muted': muted,
    '--world-surface': isLightBackground ? '#FFFFFF' : '#182536',
    '--world-border': isLightBackground ? '#DCE4DC' : '#FFFFFF35',
    '--world-primary-contrast': luminance(primary) > .42 ? '#17231D' : '#FFFFFF',
    '--world-secondary-contrast': luminance(secondary) > .42 ? '#17231D' : '#FFFFFF'
  };
  return <main className={`business-world business-world-${category} ${isHealthy?'business-world-healthy':''} ${isFashion?'business-world-fashion':''} business-world-style-${isHealthy?'healthy':isFashion?'fashion':'general'} ${isCatalog?'business-world-catalog':'business-world-interactive'}`} style={brandStyle}>
    <div className="business-world-backdrop"/>
    <header className="business-world-header">
      <div className="business-world-brand">{experience.logoUrl ? <img src={experience.logoUrl} alt={businessName}/> : <span className="business-world-mark"><Icon size={20}/></span>}<div><b>{businessName || 'Tu negocio'}</b><small>{profile.label}</small></div></div>
      <span className="business-world-live"><i/> EXPERIENCIA EN VIVO</span>
    </header>
    <section className="business-world-hero">
      <div className="business-world-hero-copy">
        <span className="business-world-eyebrow"><i/> {experience.heroEyebrow || profile.eyebrow}</span>
        <h1>{title}</h1><p>{subtitle}</p>
        <div className="business-world-hero-actions">
          <button className="business-world-primary" onClick={()=>onAsk(profile.prompt)}>{primaryAction} <ArrowUpRight size={17}/></button>
          <span className="business-world-trust"><i/> Atención personalizada</span>
        </div>
      </div>
      <div className="business-world-hero-art" aria-hidden="true">
        <div className="business-world-art-orbit"/>
        <div className="business-world-art-card business-world-art-card-main">
          <span>{isHealthy?'SELECCIÓN NATURAL':'SELECCIÓN DESTACADA'}</span>
          <strong>{isHealthy?'Elegí mejor,\nviví mejor':'Encontrá tu\npróximo favorito'}</strong>
          <i>{isHealthy?'NATURAL · SIMPLE · REAL':'CALIDAD · ESTILO · DETALLE'}</i>
        </div>
        <div className="business-world-art-card business-world-art-card-float"><b>{isHealthy?'100%':'01'}</b><span>{isHealthy?'A TU RITMO':'HECHO PARA VOS'}</span></div>
        <div className="business-world-art-stamp">{isHealthy?<Sprout size={28}/>:<Sparkles size={28}/>}</div>
      </div>
    </section>
    <section className="business-world-explore">
      <div className="business-world-section-heading"><div><small>{isCatalog?'RECORRÉ EL CATÁLOGO':'EXPLORÁ EL ESPACIO'}</small><h2>{isCatalog?'¿Qué te gustaría encontrar?':'¿Por dónde querés empezar?'}</h2></div><span>01 — 0{zones.length}</span></div>
      <div className={`business-world-zones ${isCatalog?'is-catalog':''}`}>
        {zones.map(([name,description,prompt],i)=>{const ZoneIcon=isHealthy?healthyVisuals[i%healthyVisuals.length]:i===0?Compass:i===1?Sparkles:MessageCircle;return <button key={name} className={`business-world-zone zone-${i+1}`} onClick={()=>onAsk(prompt)}>
          <span className="business-world-zone-number">0{i+1}</span><span className="business-world-zone-icon"><ZoneIcon size={22}/></span><b>{name}</b><small>{description}</small><em>{isCatalog?'EXPLORAR CATEGORÍA':'EXPLORAR'} <ArrowUpRight size={14}/></em>
        </button>})}
      </div>
      {isHealthy&&<div className="business-world-healthy-note"><Heart size={16}/><span>Elegí lo que necesitás y consultá a nuestro equipo por ingredientes, presentaciones y disponibilidad.</span></div>}
    </section>
    <footer className="business-world-footer"><span><MapPin size={14}/> {businessName || 'Tu negocio'} · Experiencia digital</span><button onClick={onTalk}><MessageCircle size={16}/> HABLAR CON {experience.assistantLabel || 'FLOWY'}</button><span><Clock3 size={14}/> Atención personalizada</span></footer>
  </main>;
}
