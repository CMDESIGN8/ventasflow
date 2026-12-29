import React, { useEffect, useRef, useState } from 'react';
import { buildTables, own } from './FloorPlan.jsx';
import './restaurant-tour.css';

const https = url => /^https:\/\//i.test(String(url || '').trim()) ? url.trim() : '';

// Campanita de puerta generada en el navegador, sin archivos de audio.
function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [1318, 1046].forEach((freq, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.18;
      o.frequency.value = freq; o.connect(g).connect(ctx.destination);
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      o.start(t); o.stop(t + 0.9);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch {}
}

// Las mesas se apoyan sobre la foto del salón, inclinadas para seguir su perspectiva.
function HallTables({ rooms, onReserve }) {
  const [index, setIndex] = useState(0);
  const room = rooms[index] || rooms[0];
  if (!room) return <div className="hall-plan"><p>El salón todavía no está configurado. Podés consultar en recepción.</p></div>;
  return <div className="hall-plan">
    <p>{room.name}: tocá una mesa para reservar</p>
    {rooms.length > 1 && <nav>{rooms.map((r, i) => <button key={r.name + i} type="button" aria-pressed={r === room} onClick={() => setIndex(i)}>{r.name}</button>)}</nav>}
    <div className="hall-scroll">
      <div className="hall-floor">
        {buildTables(room.capacity).map((t, n) => <button key={t.id} type="button" className={`hall-table seats-${t.seats}`} style={{ '--delay': `${Math.min(n, 20) * 60 + 350}ms` }} onClick={() => onReserve(t.seats)} aria-label={`Mesa ${t.id}: reservar para ${t.seats} ${t.seats === 1 ? 'persona' : 'personas'}`}>
          {Array.from({ length: t.seats }, (_, i) => <span key={i} className="hall-seat" style={{ '--a': `${(360 / t.seats) * i}deg` }} />)}
          <b>{t.seats}</b>
        </button>)}
      </div>
    </div>
  </div>;
}

export default function RestaurantTour(props) {
  const { rooms = [], businessName, experience = {}, welcome, host, onAsk, onTalk, onReserve } = props;
  const [stage, setStage] = useState('entry');
  const [typing, setTyping] = useState(false);
  const [sound, setSound] = useState(true);
  const root = useRef(null), audio = useRef(null), tilting = useRef(null);
  const photos = { entry: https(experience.entryPhotoUrl), host: https(experience.receptionPhotoUrl), hall: https(experience.hallPhotoUrl) };
  const ambient = https(experience.ambientSoundUrl);
  const title = own(experience.heroTitle) || businessName;
  const categories = own(experience.categories).split(',').map(x => x.trim()).filter(Boolean);

  const pan = x => root.current?.style.setProperty('--pan', Math.max(-1, Math.min(1, x)).toFixed(2));
  const stopTilt = () => { if (tilting.current) window.removeEventListener('deviceorientation', tilting.current); tilting.current = null; };
  // iPhone solo entrega el giroscopio si se pide desde un toque.
  const startTilt = async () => {
    if (tilting.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
      if (window.DeviceOrientationEvent?.requestPermission && await window.DeviceOrientationEvent.requestPermission() !== 'granted') return;
      tilting.current = e => { if (e.gamma != null) pan(e.gamma / 25); };
      window.addEventListener('deviceorientation', tilting.current);
    } catch {}
  };
  useEffect(() => stopTilt, []);
  useEffect(() => {
    if (stage !== 'host') return;
    setTyping(true); const timer = setTimeout(() => setTyping(false), 1400);
    return () => clearTimeout(timer);
  }, [stage]);

  const enter = () => { setStage('host'); if (sound) { chime(); audio.current?.play().catch(() => {}); } startTilt(); };
  const toggleSound = () => { const next = !sound; setSound(next); if (!audio.current) return; if (next && stage !== 'entry') audio.current.play().catch(() => {}); else audio.current.pause(); };

  return <section ref={root} className={`tour is-${stage}`} aria-label="Recorrido del restaurante" onPointerMove={e => { if (e.buttons || e.pointerType === 'mouse') pan((e.clientX / window.innerWidth) * 2 - 1); }}>
      {['entry', 'host', 'hall'].map(name => <div key={name} className={`tour-photo ${name === stage ? 'on' : ''}`} style={photos[name] ? { backgroundImage: `url("${photos[name]}")` } : undefined} />)}
      <div className="tour-shade" />
      {ambient && <audio ref={audio} src={ambient} loop preload="none" />}
      <header>
        {experience.logoUrl ? <img src={experience.logoUrl} alt={businessName} /> : <b>{businessName}</b>}
        <button type="button" onClick={toggleSound} aria-pressed={!sound}>{sound ? 'Silenciar' : 'Activar sonido'}</button>
      </header>
      {stage === 'entry' && <div className="tour-title"><h1>{title}</h1>{own(experience.heroSubtitle) && <p>{own(experience.heroSubtitle)}</p>}</div>}
      {stage === 'hall' && <HallTables rooms={rooms} onReserve={onReserve} />}
      <footer>
        {stage === 'host' && <p aria-live="polite"><b>{host}</b>{typing ? 'escribiendo…' : welcome}</p>}
        {stage === 'entry' && <button type="button" className="tour-cta" onClick={enter}>Entrar</button>}
        {stage === 'host' && <>
          <button type="button" className="tour-cta" onClick={onTalk}>Hablar con {host}</button>
          <button type="button" onClick={() => setStage('hall')}>Pasar al salón</button>
          {categories.map(c => <button key={c} type="button" onClick={() => onAsk(c)}>{c}</button>)}
        </>}
        {stage === 'hall' && <>
          <button type="button" onClick={() => setStage('host')}>Volver a la recepción</button>
        </>}
      </footer>
    </section>;
}
