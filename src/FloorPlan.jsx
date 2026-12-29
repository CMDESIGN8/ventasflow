import React, { useState } from 'react';
import './floor-plan.css';

// Mesas ilustrativas de 2, 4 y 6 que suman exactamente la capacidad configurada.
export function buildTables(capacity) {
  const pattern = [4, 2, 4, 6, 4, 2];
  const total = Math.max(0, Math.min(1000, Math.floor(Number(capacity) || 0)));
  const tables = [];
  for (let left = total, i = 0; left > 0; i++) {
    const seats = Math.min(pattern[i % pattern.length], left);
    tables.push({ id: i + 1, seats });
    left -= seats;
  }
  return tables;
}

// Los textos de fábrica de AURA XP no deben aparecer en un restaurante.
const factory = ['ENTRÁ EN EL UNIVERSO AURA XP', 'FUTSAL × GAMING × STREETWEAR', 'BOTINES, TRAINING, STREETWEAR', '¡Buenas! Bienvenido a AURA XP. ¿Qué estás buscando hoy?'];
export const own = value => { const text = String(value || '').trim(); return factory.includes(text) ? '' : text; };
const ink = hex => { const n = parseInt(String(hex).slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 145 ? '#1b120c' : '#fff'; };

export default function FloorPlan({ rooms = [], businessName, experience = {}, welcome, host, onAsk, onTalk, onReserve, planOnly }) {
  const [index, setIndex] = useState(0);
  const room = rooms[index] || rooms[0];
  const primary = experience.primaryColor || '#c8963e', secondary = experience.secondaryColor || '#f2d7a0', bg = experience.backgroundColor || '#3a1512';
  const scene = experience.sceneImageUrl || '';
  const photo = /^https:\/\//i.test(scene) ? scene : '';
  const categories = own(experience.categories).split(',').map(x => x.trim()).filter(Boolean);
  const style = { '--bg': bg, '--on-bg': ink(bg), '--p': primary, '--on-p': ink(primary), '--s': secondary, '--on-s': ink(secondary) };
  return <div className="floor" style={style}>
    {!planOnly && <section className="lobby" aria-label="Recepción" style={photo ? { backgroundImage: `linear-gradient(#0008,#000b),url("${photo}")`, color: '#fff' } : undefined}>
      <div className="lobby-awning" />
      <div className="lobby-sign">
        {experience.logoUrl ? <img src={experience.logoUrl} alt={businessName} /> : <b>{businessName}</b>}
        <h1>{own(experience.heroTitle) || 'Bienvenidos, pasen y siéntense'}</h1>
        {own(experience.heroSubtitle) && <p>{own(experience.heroSubtitle)}</p>}
      </div>
      {categories.length > 0 && <div className="lobby-menu">{categories.map(c => <button key={c} type="button" onClick={() => onAsk(c)}>{c}</button>)}</div>}
      <div className="lobby-host">
        <blockquote><b>{host}</b>{welcome}</blockquote>
        <button type="button" className="lobby-stand" onClick={onTalk}>Hablar en recepción</button>
      </div>
      <a href="#salon">Pasar al salón</a>
    </section>}
    <section id="salon" aria-label="Plano del salón">
      {!room ? <p className="floor-empty">El salón todavía no está configurado. Podés consultar en recepción.</p> : <>
      <header>
        <h2>{room.name}</h2>
        <p>Hasta {room.capacity} personas. Tocá una mesa para reservar.</p>
        {rooms.length > 1 && <nav>{rooms.map((r, i) => <button key={r.name + i} type="button" aria-pressed={r === room} onClick={() => setIndex(i)}>{r.name}</button>)}</nav>}
      </header>
    <div className="floor-room">
      <div className="floor-bar">Barra</div>
      <div className="floor-tables">
        {buildTables(room.capacity).map(t => <button key={t.id} type="button" className={`floor-table seats-${t.seats}`} onClick={() => onReserve(t.seats)} aria-label={`Mesa ${t.id}: reservar para ${t.seats} ${t.seats === 1 ? 'persona' : 'personas'}`}>
          {Array.from({ length: t.seats }, (_, i) => <i key={i} style={{ '--a': `${(360 / t.seats) * i}deg` }} />)}
          <span>{t.seats}</span>
        </button>)}
      </div>
      <div className="floor-door">Entrada</div>
    </div>
    <footer>Distribución ilustrativa. La disponibilidad se confirma al reservar.</footer>
      </>}
    </section>
  </div>;
}
