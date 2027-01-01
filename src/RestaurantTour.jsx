import React, { useEffect, useRef, useState } from 'react';
import { buildTables, own } from './FloorPlan.jsx';
import './restaurant-tour.css';
const Hall3D = React.lazy(() => import('./Hall3D.jsx'));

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

// Sin foto del salón se muestra en 3D; si el equipo no soporta 3D, las mesas planas.
function Hall({ photo, rooms, experience, onReserve }) {
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const room = rooms[index] || rooms[0];
  if (photo || failed || !room) return <HallTables rooms={rooms} onReserve={onReserve} />;
  return <>
    <React.Suspense fallback={<p className="hall-hint">Abriendo el salón…</p>}>
      <Hall3D capacity={room.capacity} wall={experience.backgroundColor || '#5a1d18'} accent={experience.secondaryColor || '#f2d7a0'} onReserve={onReserve} onFail={() => setFailed(true)} />
    </React.Suspense>
    <p className="hall-hint">{room.name}: arrastrá para mirar y tocá una mesa para reservar</p>
    {rooms.length > 1 && <nav className="hall-rooms">{rooms.map((r, i) => <button key={r.name + i} type="button" aria-pressed={r === room} onClick={() => setIndex(i)}>{r.name}</button>)}</nav>}
  </>;
}

// Peluquería y citas: la pantalla de turnos que se mira desde la sala de espera.
function Pros({ category, professionals, onPick }) {
  const hair = category === 'hair';
  const list = professionals.length ? professionals : [{ name: '' }];
  const now = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
  return <div className="wait">
    <div className="wait-screen">
      <header><b><i />{hair ? 'En el salón' : 'Sala de espera'}</b><span>{now}</span></header>
      <p>{professionals.length ? (hair ? '¿Con quién querés atenderte?' : '¿Con quién es tu consulta?') : 'Elegí el día y la hora que te queden bien'}</p>
      <div className="wait-list">
        {list.map((x, i) => <button key={x.name + i} type="button" style={{ '--delay': `${i * 90 + 250}ms` }} onClick={() => onPick(x.name)}>
          <span className="wait-face">{x.name ? x.name.replace(/^(dra?|lic)\.?\s+/i, '').charAt(0).toUpperCase() : '✓'}</span>
          <b>{x.name || 'Turnos disponibles'}<small>Ver horarios</small></b>
          <span aria-hidden="true">›</span>
        </button>)}
      </div>
    </div>
  </div>;
}

export default function RestaurantTour(props) {
  const { category = 'restaurant', professionals = [], onPick, rooms = [], businessName, experience = {}, welcome, host, onTalk, onReserve } = props;
  const goLabel = category === 'restaurant' ? 'Reservar mesa' : 'Sacar turno';
  const [stage, setStage] = useState(props.initialStage || 'entry');
  const [typing, setTyping] = useState(false);
  const [sound, setSound] = useState(true);
  const root = useRef(null), audio = useRef(null), tilting = useRef(null);
  const photos = { entry: https(experience.entryPhotoUrl), host: https(experience.receptionPhotoUrl), hall: https(experience.hallPhotoUrl) };
  // Encuadre elegido por el comercio; sin elección rige el de la hoja de estilos.
  const focus = name => { const key = name === 'host' ? 'reception' : name, x = experience[`${key}FocusX`], y = experience[`${key}FocusY`];
    return x == null && y == null ? {} : { backgroundPosition: `${x ?? 50}% ${y ?? (key === 'reception' ? 15 : 50)}%` }; };
  const ambient = https(experience.ambientSoundUrl);
  const title = own(experience.heroTitle) || businessName;
  const color = /^#[0-9a-f]{6}$/i.test(experience.primaryColor || '') ? experience.primaryColor : '#ffffff';
  const rgb = parseInt(color.slice(1), 16);
  const ink = ((rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114) / 1000 > 145 ? '#161009' : '#ffffff';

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

  return <section ref={root} className={`tour is-${stage}`} style={{ '--cta': color, '--cta-ink': ink }} aria-label="Recorrido del local" onPointerMove={e => { if (e.buttons || e.pointerType === 'mouse') pan((e.clientX / window.innerWidth) * 2 - 1); }}>
      {['entry', 'host', 'hall'].map(name => <div key={name} className={`tour-photo ${name === stage ? 'on' : ''}`} style={photos[name] ? { backgroundImage: `url("${photos[name]}")`, ...focus(name) } : undefined} />)}
      <div className="tour-shade" />
      {ambient && <audio ref={audio} src={ambient} loop preload="none" />}
      <header>
        {experience.logoUrl ? <img src={experience.logoUrl} alt={businessName} /> : <b>{businessName}</b>}
        <button type="button" onClick={toggleSound} aria-pressed={!sound}>{sound ? 'Silenciar' : 'Activar sonido'}</button>
      </header>
      {stage === 'entry' && <div className="tour-title"><h1>{title}</h1>{own(experience.heroSubtitle) && <p>{own(experience.heroSubtitle)}</p>}</div>}
      {stage === 'hall' && (category === 'restaurant' ? <Hall photo={photos.hall} rooms={rooms} experience={experience} onReserve={onReserve} /> : <Pros category={category} professionals={professionals} onPick={onPick} />)}
      <footer>
        {stage === 'entry' && <>
          <button type="button" className="tour-cta tour-enter" onClick={enter}>Entrar <span aria-hidden="true">→</span></button>
          <small>Tocá para pasar</small>
        </>}
        {stage === 'host' && <div className="tour-desk">
          <div className="tour-who"><span>{String(host || 'R').charAt(0)}</span><div><b>{host}</b><small>{typing ? 'escribiendo…' : 'En recepción'}</small></div></div>
          <p aria-live="polite">{typing ? '• • •' : welcome}</p>
          <button type="button" className="tour-cta" onClick={() => setStage('hall')}>{goLabel}</button>
          <button type="button" className="tour-link" onClick={onTalk}>Tengo una consulta</button>
        </div>}
        {stage === 'hall' && <button type="button" className="tour-link" onClick={() => setStage('host')}>← Volver a la recepción</button>}
      </footer>
    </section>;
}
