import React, { useEffect, useMemo, useState } from 'react';
import { Footprints, Shirt, Sparkles, Package, MessageCircle, ShoppingBag, Tag, Zap, WandSparkles, Search, RotateCcw } from 'lucide-react';
import './aura-sport-store.css';

const colorMap = {
  negro:'#171923', black:'#171923', azul:'#1676d2', blue:'#1676d2', celeste:'#32b9e8',
  rojo:'#df3d4b', red:'#df3d4b', blanco:'#f1f2f4', white:'#f1f2f4',
  verde:'#3aa875', gris:'#9299a7', gray:'#9299a7', amarillo:'#e6c94c',
  naranja:'#e98a39', violeta:'#8761c5', rosa:'#e78ba8', bordo:'#87364a',
};
const normalize = value => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const itemColor = value => {
  const key = normalize(value);
  const match = Object.keys(colorMap).find(name => key.includes(name));
  return match ? colorMap[match] : '#09BCEB';
};
const slotFor = item => {
  const text = normalize([item.category,item.product_name,item.model].join(' '));
  if (/accesorio|media|medias|canillera|guante|vincha|munequera|muneguera|gorra|protector|tobillera|headband|sock/.test(text)) return 'accessories';
  if (/calzado|botin|zapatilla|zapat|shoe|boot/.test(text)) return 'boots';
  if (/short|pantalon|jogger|calza|bermuda/.test(text)) return 'bottom';
  if (/camiseta|remera|jersey|camisa|buzo|campera|top|indumentaria/.test(text)) return 'top';
  return 'top';
};
const slotMeta = {
  top:{label:'Camisetas',icon:Shirt,empty:'Elegí una camiseta del inventario'},
  bottom:{label:'Shorts',icon:Package,empty:'Elegí un short o pantalón del inventario'},
  boots:{label:'Botines',icon:Footprints,empty:'Elegí un par de botines del inventario'},
  accessories:{label:'Accesorios',icon:WandSparkles,empty:'Todavía no hay accesorios disponibles'}
};
const money = value => value == null ? '' : new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}).format(Number(value)||0);

function EquippedAvatar({ outfit }) {
  const top = itemColor(outfit.top?.color);
  const bottom = itemColor(outfit.bottom?.color);
  const boots = itemColor(outfit.boots?.color);
  const accessory = itemColor(outfit.accessories?.color);
  const accessoryName = normalize([outfit.accessories?.category,outfit.accessories?.product_name,outfit.accessories?.model].join(' '));
  return <svg className="aura-avatar-art" viewBox="0 0 360 540" role="img" aria-label="Maniquí AURA XP con prendas equipadas">
    <defs>
      <linearGradient id="mannequinSkin" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#e7c6a9"/><stop offset="1" stopColor="#9d7868"/></linearGradient>
      <linearGradient id="avatarShadow" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#17243c" stopOpacity=".08"/><stop offset="1" stopColor="#020611" stopOpacity=".65"/></linearGradient>
      <filter id="avatarGlow"><feGaussianBlur stdDeviation="10"/></filter>
    </defs>
    <g stroke="#7f665b" strokeWidth="1.4" strokeLinejoin="round">
      <circle cx="180" cy="62" r="34" fill="url(#mannequinSkin)"/>
      <path d="M165 93 L195 93 L198 119 L162 119 Z" fill="url(#mannequinSkin)"/>
      <path d="M160 111 Q180 102 200 111 L224 137 L213 258 L147 258 L136 137 Z" fill="#b18d79"/>
      <path d="M143 130 Q124 135 116 164 L91 260 Q88 274 102 279 Q116 282 122 266 L154 190 Z" fill="url(#mannequinSkin)"/>
      <path d="M217 130 Q236 135 244 164 L269 260 Q272 274 258 279 Q244 282 238 266 L206 190 Z" fill="url(#mannequinSkin)"/>
      <path d="M158 248 L202 248 L207 364 L194 456 L166 456 L153 364 Z" fill="#b18d79"/>
      <path d="M166 444 L194 444 L193 490 L165 490 Z" fill="url(#mannequinSkin)"/>
      <path d="M150 255 L210 255 L207 351 L153 351 Z" fill="var(--aura-avatar-base, #25334a)"/>
      <path d="M153 350 L207 350 L199 445 L181 453 L180 390 L173 453 L160 445 Z" fill="var(--aura-avatar-base, #25334a)"/>
      <path d="M160 488 Q176 482 193 488 L207 502 Q209 510 198 513 L154 513 Q146 509 151 502 Z" fill="#141d2e"/>
      <path d="M169 488 Q180 483 191 488 L200 500 L158 500 Z" fill="#26384d"/>
    </g>
    {outfit.top&&<g stroke="#061225" strokeWidth="2" strokeLinejoin="round">
      <path d="M143 126 L160 111 L180 124 L200 111 L217 126 L233 167 L213 180 L204 155 L208 255 L152 255 L156 155 L147 180 L127 167 Z" fill={top}/>
      <path d="M160 112 L180 130 L200 112 L194 145 L166 145 Z" fill="#ffffff" opacity=".2"/>
      <path d="M180 146 L180 238" stroke="#fff" opacity=".18" strokeWidth="2"/>
      <path d="M165 183 L195 183" stroke="#90FF46" strokeWidth="3" opacity=".9"/>
    </g>}
    {outfit.bottom&&<g stroke="#061225" strokeWidth="2" strokeLinejoin="round">
      <path d="M150 251 L210 251 L207 352 L181 360 L180 310 L173 360 L153 352 Z" fill={bottom}/>
      <path d="M180 260 L180 345" stroke="#fff" opacity=".22"/>
      <path d="M154 350 L181 354 L179 363 L150 358 Z" fill="#ffffff" opacity=".14"/>
    </g>}
    {outfit.accessories&&<g stroke="#061225" strokeWidth="2" strokeLinejoin="round">
      {/media|sock|media deportiva/.test(accessoryName)?<><path d="M157 400 L177 400 L177 469 L160 476 L151 466 Z" fill={accessory}/><path d="M183 400 L203 400 L209 466 L198 476 L183 469 Z" fill={accessory}/><path d="M157 410 L177 410 M184 410 L204 410" stroke="#fff" strokeWidth="3" opacity=".8"/></>:null}
      {/canillera|protector/.test(accessoryName)?<><path d="M157 365 Q168 357 177 366 L174 420 Q166 427 158 418 Z" fill={accessory}/><path d="M183 366 Q192 357 203 365 L202 418 Q194 427 186 420 Z" fill={accessory}/></>:null}
      {/vincha|headband|gorra/.test(accessoryName)?<path d="M145 55 Q180 28 215 55 L211 68 Q180 48 149 68 Z" fill={accessory}/>:null}
      {!/media|sock|canillera|protector|vincha|headband|gorra/.test(accessoryName)?<><path d="M128 155 Q112 163 108 180 L120 190 L138 172 Z" fill={accessory}/><path d="M232 155 Q248 163 252 180 L240 190 L222 172 Z" fill={accessory}/></>:null}
    </g>}
    {outfit.boots&&<g stroke="#061225" strokeWidth="2" strokeLinejoin="round">
      <path d="M158 451 L180 451 L179 486 L164 496 L146 498 Q137 497 141 488 L155 469 Z" fill={boots}/>
      <path d="M181 451 L202 451 L210 471 L225 488 Q230 498 218 500 L184 498 L180 486 Z" fill={boots}/>
      <path d="M144 489 L178 489 M184 489 L224 491" stroke="#90FF46" strokeWidth="3"/>
    </g>}
    <g fill="#90FF46"><circle cx="180" cy="24" r="3"/><path d="M180 9 L182 17 L190 19 L182 21 L180 29 L178 21 L170 19 L178 17 Z"/></g>
  </svg>;
}

export default function ShowroomAvatar({ inventory = [], onAsk, experience = {} }) {
  const grouped = useMemo(() => {
    const result = {top:[],bottom:[],boots:[],accessories:[]};
    inventory.filter(item => Number(item.quantity) > 0).forEach(item => result[slotFor(item)].push(item));
    return result;
  },[inventory]);
  const firstAvailableSlot = ['top','bottom','boots','accessories'].find(slot => grouped[slot].length) || 'top';
  const [activeSlot,setActiveSlot] = useState(firstAvailableSlot);
  const [equipped,setEquipped] = useState({});
  const [search,setSearch] = useState('');
  const [lastAction,setLastAction] = useState('');
  useEffect(() => {
    if (!grouped[activeSlot]?.length && grouped[firstAvailableSlot]?.length) setActiveSlot(firstAvailableSlot);
  }, [activeSlot, firstAvailableSlot, grouped]);
  const activeItems = grouped[activeSlot] || [];
  const visibleItems = useMemo(() => {
    const term = normalize(search.trim());
    if (!term) return activeItems;
    return activeItems.filter(item => normalize([item.brand,item.product_name,item.model,item.color,item.size].join(' ')).includes(term));
  },[activeItems,search]);
  const outfit = useMemo(() => ({
    top:Object.prototype.hasOwnProperty.call(equipped,'top') ? equipped.top : grouped.top[0] || null,
    bottom:Object.prototype.hasOwnProperty.call(equipped,'bottom') ? equipped.bottom : grouped.bottom[0] || null,
    boots:Object.prototype.hasOwnProperty.call(equipped,'boots') ? equipped.boots : grouped.boots[0] || null,
    accessories:Object.prototype.hasOwnProperty.call(equipped,'accessories') ? equipped.accessories : grouped.accessories[0] || null
  }),[equipped,grouped]);
  const totalItems = Object.values(grouped).reduce((sum,rows)=>sum+rows.length,0);
  const askAdvisor = () => {
    const selected = Object.entries(outfit).filter(([,item])=>item).map(([slot,item])=>
      [slotMeta[slot].label,item.brand,item.product_name,item.color,item.size].filter(Boolean).join(' ')
    );
    onAsk?.(selected.length ? 'Estoy armando este conjunto: '+selected.join(' / ')+'. ¿Me pueden asesorar sobre talles, colores y disponibilidad?' : 'Quiero que me asesoren para armar un conjunto de futsal.');
  };
  return <section className="aura-equip-room" aria-label="Probador virtual AURA XP" style={{
    '--aura-brand-primary': /^#[0-9a-f]{6}$/i.test(experience.primaryColor || '') ? experience.primaryColor : '#09BCEB',
    '--aura-brand-secondary': /^#[0-9a-f]{6}$/i.test(experience.secondaryColor || '') ? experience.secondaryColor : '#90FF46',
    '--aura-brand-background': /^#[0-9a-f]{6}$/i.test(experience.backgroundColor || '') ? experience.backgroundColor : '#0A0420',
    '--aura-brand-ink': (() => { const hex = /^#[0-9a-f]{6}$/i.test(experience.backgroundColor || '') ? experience.backgroundColor : '#0A0420'; const rgb = hex.slice(1).match(/.{2}/g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4); return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.42?'#172331':'#F3F8FF'; })()
  }}>
    <div className="aura-equip-heading aura-store-heading"><div><span className="aura-store-kicker"><Zap size={13}/> AURA XP / SPORT STORE</span><h2>Encontrá tu próximo outfit</h2><p>Explorá la colección, probá tus prendas y armá tu equipo.</p></div><div className="aura-item-count"><ShoppingBag size={15}/>{totalItems} productos</div></div>
    <div className="aura-equip-layout">
      <div className="aura-avatar-stage aura-store-display">
        <div className="aura-stage-grid"/>
        <div className="aura-stage-scanline"/>
        <div className="aura-stage-topline"><span>LIVE FITTING ROOM</span><b>PLAYER / 001 <i>ONLINE</i></b></div>
        <div className="aura-avatar-halo"/><div className="aura-avatar-grid"/>
        <div className="aura-avatar-caption"><span>VESTUARIO / PROBADOR</span><b>ARMÁ TU EQUIPAMIENTO</b></div>
        <EquippedAvatar outfit={outfit}/>
        <div className="aura-equipped-labels">{Object.entries(outfit).filter(([,item])=>item).map(([slot,item])=><span key={slot}>{slotMeta[slot].label}: {item.brand || item.product_name}</span>)}</div>
        <div className="aura-stage-footnote"><Sparkles size={13}/> TU OUTFIT SE ACTUALIZA AL PROBAR CADA PRENDA</div>
      </div>
      <div className="aura-locker aura-store-rack">
        <div className="aura-locker-tabs">{Object.entries(slotMeta).map(([slot,meta])=>{const Icon=meta.icon;return <button type="button" key={slot} className={activeSlot===slot?'active':''} onClick={()=>setActiveSlot(slot)}><Icon size={15}/><span>{meta.label}</span><i>{grouped[slot].length}</i></button>})}</div>
        <div className="aura-locker-title aura-store-section-title"><div><span>01 / RECORRÉ LOS ESTANTES</span><b>{slotMeta[activeSlot].label.toUpperCase()}</b></div><div className="aura-rack-tools"><label className="aura-rack-search"><Search size={14}/><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Buscar marca, modelo, talle..." aria-label="Buscar productos"/></label><button type="button" className="aura-rack-reset" onClick={()=>{setEquipped({top:null,bottom:null,boots:null,accessories:null});setLastAction('Probador limpio. Elegí nuevas prendas para armar tu look.')}}><RotateCcw size={12}/> LIMPIAR LOOK</button></div></div>
        <div className="aura-rack-feedback" aria-live="polite">{lastAction || `${visibleItems.length} ${visibleItems.length===1?'artículo disponible':'artículos disponibles'} · Tocá una pieza para probarla`}</div>
        <div className="aura-locker-items">
          {visibleItems.length ? visibleItems.map(item=>{const selected=outfit[activeSlot]?.id===item.id;return <button type="button" key={item.id} aria-pressed={selected} className={`aura-locker-item ${selected?'equipped':''}`} onClick={()=>{setEquipped(current=>({...current,[activeSlot]:item}));setLastAction(`${item.brand || 'Producto'} ${item.product_name} agregado al outfit`)}}> 
            <span className="aura-item-swatch aura-store-product-art" style={{'--item-color':itemColor(item.color)}}><span className="aura-product-art-shine"/>{activeSlot==='boots'?<Footprints size={27}/>:activeSlot==='top'?<Shirt size={27}/>:activeSlot==='accessories'?<WandSparkles size={27}/>:<Package size={25}/>}<i>AURA</i></span>
            <span className="aura-item-info"><small className="aura-product-brand">{item.brand || 'AURA XP'} / {item.model || 'SPORT'}</small><b>{item.product_name}</b><small>{[item.color,item.size].filter(Boolean).join(' · ') || 'Variante registrada'} · Stock {item.quantity}</small><em>{money(item.price) || 'Consultar precio'}</em></span>
            <span className="aura-equip-state">{selected?'EN TU OUTFIT':<><Tag size={12}/> PROBAR</>}</span>
          </button>}) : <div className="aura-locker-empty"><Package size={24}/><b>{activeItems.length ? 'No encontramos ese producto' : slotMeta[activeSlot].empty}</b><p>{activeItems.length ? 'Probá con otra marca, modelo, color o talle.' : 'Esta sección se completa desde el inventario real del comercio.'}</p></div>}
        </div>
        <div className="aura-locker-footer aura-store-footer"><button type="button" onClick={askAdvisor}><MessageCircle size={15}/> CONSULTAR AL ASESOR</button><span><i/> STOCK REAL DEL COMERCIO</span></div>
      </div>
    </div>
    {!totalItems&&<div className="aura-inventory-empty">Todavía no hay variantes con stock para probar. Cargá productos en Inventario para activar el probador.</div>}
  </section>;
}
