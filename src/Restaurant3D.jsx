import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import FloorPlan, { buildTables, own } from './FloorPlan.jsx';

// Texto dibujado sobre un lienzo, para el cartel de la fachada.
function signTexture(title, subtitle, bg, fg) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(16, 16, 992, 224);
  g.fillStyle = fg; g.textAlign = 'center';
  g.font = '600 92px Georgia, serif'; g.fillText(title, 512, subtitle ? 130 : 160, 940);
  g.font = '40px Georgia, serif'; g.fillText(subtitle, 512, 200, 940);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function buildScene(el, { capacity, title, subtitle, primary, secondary, wall }, events) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#120c14');
  const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 200);
  camera.rotation.order = 'YXZ';

  const tables = buildTables(capacity).slice(0, 60);
  const cols = Math.max(3, Math.ceil(Math.sqrt(tables.length * 1.2)));
  const rows = Math.max(2, Math.ceil(tables.length / cols));
  const W = cols * 3 + 3, D = rows * 3 + 7;

  const mats = {};
  const mat = (color, extra) => mats[color + JSON.stringify(extra || {})] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
  const add = (geo, material, x, y, z, parent = scene) => {
    const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  };
  const box = (w, h, d, color, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), mat(color), x, y, z, parent);
  const glow = color => mat(color, { emissive: color, emissiveIntensity: 1.4 });

  // Salón: piso de tablas, vereda y paredes con zócalo de madera y ventanas.
  for (let i = 0; i < W * 2; i++) box(0.49, 0.1, D, i % 2 ? '#8a5a36' : '#7b4e2e', -W / 2 + 0.25 + i * 0.5, -0.05, -D / 2);
  box(W + 8, 0.1, 9, '#3a3a40', 0, -0.06, 4.5);
  box(W, 4, 0.2, wall, 0, 2, -D);
  [-1, 1].forEach(s => {
    box(0.2, 4, D, wall, s * W / 2, 2, -D / 2);
    box(0.1, 1.1, D, '#4a2c1a', s * (W / 2 - 0.14), 0.55, -D / 2);
    for (let z = -3; z > -D + 2; z -= 4) {
      box(0.08, 1.5, 2, '#3b2415', s * (W / 2 - 0.13), 2.3, z);
      add(new THREE.BoxGeometry(0.1, 1.3, 1.8), mat('#27406b', { emissive: '#1b2c52' }), s * (W / 2 - 0.14), 2.3, z);
    }
  });

  // Fachada: puerta doble, toldo y cartel con la marca del comercio.
  const side = (W - 2.6) / 2;
  [-1, 1].forEach(s => box(side, 4, 0.25, wall, s * (1.3 + side / 2), 2, 0));
  box(2.6, 1.2, 0.25, wall, 0, 3.4, 0);
  const doors = [-1, 1].map(s => {
    const hinge = new THREE.Group(); hinge.position.set(s * 1.3, 0, 0); scene.add(hinge);
    box(1.28, 2.8, 0.1, '#5a3218', -s * 0.65, 1.4, 0, hinge);
    add(new THREE.BoxGeometry(0.8, 1.3, 0.12), mat('#f6c56b', { emissive: '#8a5a1c' }), -s * 0.65, 1.8, 0, hinge);
    return { hinge, s };
  });
  for (let i = -5; i < 5; i++) box(0.5, 0.08, 1.2, i % 2 ? primary : secondary, i * 0.5 + 0.25, 3, 0.65).rotation.x = 0.28;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 1.2), new THREE.MeshBasicMaterial({ map: signTexture(title, subtitle, wall, secondary) }));
  sign.position.set(0, 3.95, 0.2); scene.add(sign);

  // Barra con botellas al fondo.
  box(W * 0.55, 1.1, 0.7, '#4a2c1a', 0, 0.55, -D + 1.6);
  box(W * 0.57, 0.08, 0.85, secondary, 0, 1.14, -D + 1.6);
  [1.7, 2.4].forEach(y => {
    box(W * 0.55, 0.06, 0.3, '#2b180d', 0, y, -D + 0.3);
    for (let x = -W * 0.25, i = 0; x < W * 0.25; x += 0.35, i++)
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.42, 8), mat(['#2f6b45', '#8c2f2f', '#c99a3b'][i % 3], { roughness: 0.2 }), x, y + 0.24, -D + 0.3);
  });

  // Atril de recepción con anfitrión.
  const host = new THREE.Group(); host.position.set(-2.1, 0, -2.4); host.rotation.y = 0.5; scene.add(host);
  box(0.9, 1.1, 0.5, primary, 0, 0.55, 0, host);
  add(new THREE.CapsuleGeometry(0.26, 0.6, 4, 12), mat('#202028'), 0, 1.15, -0.55, host);
  add(new THREE.SphereGeometry(0.2, 20, 16), mat('#d9a883'), 0, 1.9, -0.55, host);
  // Cara, pelo, moño y brazos, para que de cerca se lea como una persona.
  add(new THREE.SphereGeometry(0.215, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2.3), mat('#2a1a12'), 0, 1.93, -0.57, host);
  [-0.07, 0.07].forEach(x => add(new THREE.SphereGeometry(0.025, 8, 8), mat('#1b120c'), x, 1.93, -0.36, host));
  add(new THREE.TorusGeometry(0.06, 0.012, 8, 16, Math.PI), mat('#7a2a2a'), 0, 1.85, -0.36, host).rotation.z = Math.PI;
  box(0.16, 0.3, 0.04, '#f4f1ea', 0, 1.48, -0.3, host);
  box(0.17, 0.07, 0.05, secondary, 0, 1.64, -0.28, host);
  [-1, 1].forEach(s => { add(new THREE.CapsuleGeometry(0.075, 0.5, 4, 8), mat('#202028'), s * 0.32, 1.3, -0.48, host).rotation.z = s * 0.25; });
  host.traverse(o => { o.userData = { type: 'host' }; });
  const spot = new THREE.SpotLight('#fff1d6', 0, 9, 0.42, 0.6, 1);
  spot.position.set(-1.3, 3.8, -1.3); spot.target.position.set(-2.3, 1.4, -2.8); scene.add(spot, spot.target);

  // Mesas con mantel, vela, sillas y lámpara colgante.
  const clickable = [host];
  tables.forEach((t, i) => {
    const g = new THREE.Group();
    g.position.set((i % cols - (cols - 1) / 2) * 3, 0, -5 - Math.floor(i / cols) * 3);
    const r = t.seats > 4 ? 0.8 : t.seats > 2 ? 0.65 : 0.5;
    add(new THREE.CylinderGeometry(r, r, 0.06, 32), mat('#f4ead8'), 0, 0.76, 0, g);
    add(new THREE.CylinderGeometry(0.07, 0.25, 0.75, 12), mat('#2b180d'), 0, 0.38, 0, g);
    add(new THREE.SphereGeometry(0.05, 8, 8), glow('#ffb347'), 0, 0.92, 0, g);
    for (let k = 0; k < t.seats; k++) {
      const chair = new THREE.Group(); chair.rotation.y = (k / t.seats) * Math.PI * 2; g.add(chair);
      box(0.42, 0.08, 0.42, '#3d5a50', 0, 0.46, r + 0.28, chair);
      box(0.42, 0.55, 0.07, '#3d5a50', 0, 0.76, r + 0.47, chair);
      box(0.06, 0.45, 0.06, '#2b180d', 0, 0.22, r + 0.28, chair);
    }
    add(new THREE.SphereGeometry(0.18, 16, 12), glow('#ffd59a'), 0, 2.8, 0, g);
    box(0.02, 1.2, 0.02, '#111111', 0, 3.5, 0, g);
    g.traverse(o => { o.userData = { type: 'table', seats: t.seats }; });
    scene.add(g); clickable.push(g);
  });

  const hemi = new THREE.HemisphereLight('#ffe8c8', '#2a1a20', 1.3); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffd9a0', 1.2); sun.position.set(4, 10, 6); sun.castShadow = true; scene.add(sun);
  const lamps = [-D * 0.3, -D * 0.7].map(z => { const l = new THREE.PointLight('#ffb45e', 30, 18); l.position.set(0, 3.2, z); scene.add(l); return l; });
  const bulbs = Object.values(mats).filter(m => m.emissiveIntensity === 1.4);
  let light = 1, greeting = false;

  // Cámara: afuera frente a la puerta; arrastrar para mirar, tocar para caminar.
  // En pantallas angostas la cámara arranca más lejos para que entre el cartel.
  const target = new THREE.Vector3(0, 1.9, el.clientWidth < el.clientHeight ? 8.6 : 6.5);
  camera.position.copy(target);
  let yaw = 0, pitch = 0, open = false, drag = null;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ray = new THREE.Raycaster();
  const pick = e => {
    const b = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), camera);
    return ray.intersectObjects(scene.children, true)[0];
  };
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  canvas.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    yaw += dx * 0.004; pitch = Math.max(-0.6, Math.min(0.5, pitch + dy * 0.003));
    drag = { x: e.clientX, y: e.clientY, moved: true };
  };
  canvas.onpointercancel = () => { drag = null; };
  canvas.onpointerup = e => {
    const clicked = drag && !drag.moved; drag = null;
    if (!clicked) return;
    if (!open) return events.enter();
    const hit = pick(e); if (!hit) return;
    const { type, seats } = hit.object.userData;
    if (type === 'table') return events.table(seats);
    if (type === 'host') return events.host();
    if (!greeting && hit.point.y < 0.3) target.set(Math.max(-W / 2 + 0.8, Math.min(W / 2 - 0.8, hit.point.x)), 1.7, Math.max(-D + 2.8, Math.min(-1, hit.point.z)));
  };

  const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const observer = new ResizeObserver(resize); observer.observe(el); resize();
  renderer.setAnimationLoop(() => {
    const k = calm ? 1 : 0.04;
    camera.position.lerp(target, k);
    camera.rotation.set(pitch, yaw, 0);
    light += ((greeting ? 0.12 : 1) - light) * (calm ? 1 : 0.05);
    hemi.intensity = 1.3 * light; sun.intensity = 1.2 * light;
    lamps.forEach(l => { l.intensity = 30 * light; });
    bulbs.forEach(m => { m.emissiveIntensity = 1.4 * light; });
    spot.intensity = 45 * (1 - light);
    doors.forEach(({ hinge, s }) => { hinge.rotation.y += ((open ? s * 1.7 : 0) - hinge.rotation.y) * (calm ? 1 : 0.07); });
    renderer.render(scene, camera);
  });

  return {
    // Recepción: de frente al anfitrión, con el salón a media luz.
    enter() { open = true; greeting = true; yaw = 0.5; pitch = -0.2; target.set(-0.95, 1.75, -0.3); },
    salon() { greeting = false; yaw = 0; pitch = -0.12; target.set(0, 1.9, -1.8); },
    dispose() {
      observer.disconnect(); renderer.setAnimationLoop(null);
      scene.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    }
  };
}

export default function Restaurant3D(props) {
  const { rooms = [], businessName, experience = {}, welcome, host, onAsk, onTalk, onReserve } = props;
  const holder = useRef(null), api = useRef(null), actions = useRef({});
  const [stage, setStage] = useState('out'), [flat, setFlat] = useState(false), [index, setIndex] = useState(0);
  const room = rooms[index] || rooms[0];
  const capacity = room?.capacity || 0;
  const title = own(experience.heroTitle) || businessName || 'Bienvenidos';
  const subtitle = own(experience.heroSubtitle);
  const primary = experience.primaryColor || '#c8963e', secondary = experience.secondaryColor || '#f2d7a0', wall = experience.backgroundColor || '#5a1d18';
  const categories = own(experience.categories).split(',').map(x => x.trim()).filter(Boolean);
  const enter = () => { setStage('greet'); api.current?.enter(); };
  const walkIn = () => { setStage('salon'); api.current?.salon(); };
  const talk = () => { enter(); onTalk(); };
  actions.current = { enter, table: onReserve, host: talk };

  // Solo se reconstruye si cambian datos visibles, no en cada refresco del chat.
  useEffect(() => {
    if (flat) return;
    try {
      api.current = buildScene(holder.current, { capacity, title, subtitle, primary, secondary, wall }, {
        enter: () => actions.current.enter(), table: n => actions.current.table(n), host: () => actions.current.host()
      });
    } catch { setFlat(true); return; }
    setStage('out');
    return () => { api.current?.dispose(); api.current = null; };
  }, [flat, capacity, title, subtitle, primary, secondary, wall]);

  if (flat) return <div><button type="button" className="vr-back" onClick={() => setFlat(false)}>Volver al recorrido 3D</button><FloorPlan {...props} /></div>;

  return <section className="vr" aria-label="Recorrido del restaurante">
    <div className="vr-canvas" ref={holder} />
    <div className="vr-top">
      {experience.logoUrl ? <img src={experience.logoUrl} alt={businessName} /> : <b>{title}</b>}
      <button type="button" onClick={() => setFlat(true)}>Ver plano</button>
    </div>
    <div className="vr-bottom">
      {stage !== 'out' && <p><b>{host}{stage === 'greet' ? ', en la recepción' : ''}:</b> {welcome}</p>}
      <div>
        {stage === 'out' && <button type="button" className="vr-main" onClick={enter}>Entrar al restaurante</button>}
        {stage === 'greet' && <>
          <button type="button" className="vr-main" onClick={onTalk}>Hablar con {host}</button>
          <button type="button" onClick={walkIn}>Pasar al salón</button>
          {categories.map(c => <button key={c} type="button" onClick={() => onAsk(c)}>{c}</button>)}
        </>}
        {stage === 'salon' && <>
          <button type="button" className="vr-main" onClick={enter}>Volver a la recepción</button>
          {rooms.length > 1 && rooms.map((r, i) => <button key={r.name + i} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}>{r.name}</button>)}
        </>}
      </div>
      <small>{stage === 'out' ? 'Tocá la puerta para entrar.' : stage === 'greet' ? 'Estás en la recepción.' : 'Arrastrá para mirar. Tocá el piso para caminar o una mesa para reservar.'}</small>
    </div>
  </section>;
}
