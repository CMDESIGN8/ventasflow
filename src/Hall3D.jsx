import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildTables } from './FloorPlan.jsx';

// Salón 3D para elegir mesa cuando el comercio no cargó una foto.
export default function Hall3D({ capacity, wall, accent, onReserve, onFail }) {
  const holder = useRef(null), actions = useRef({});
  actions.current = { onReserve, onFail };

  useEffect(() => {
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { actions.current.onFail(); return; }
    const el = holder.current, canvas = renderer.domElement;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(canvas);
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#120c14');
    const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 200); camera.rotation.order = 'YXZ';

    const tables = buildTables(capacity).slice(0, 60);
    const cols = Math.max(3, Math.ceil(Math.sqrt(tables.length * 1.2)));
    const W = cols * 3 + 3, D = Math.max(2, Math.ceil(tables.length / cols)) * 3 + 6;
    const mats = {};
    const mat = (color, glow) => mats[color + glow] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...(glow ? { emissive: color, emissiveIntensity: 1.3 } : {}) });
    const add = (geo, material, x, y, z, parent = scene) => { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); parent.add(m); return m; };
    const box = (w, h, d, color, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), mat(color), x, y, z, parent);

    for (let i = 0; i < W * 2; i++) box(0.49, 0.1, D, i % 2 ? '#8a5a36' : '#7b4e2e', -W / 2 + 0.25 + i * 0.5, -0.05, -D / 2);
    box(W, 4, 0.2, wall, 0, 2, -D);
    [-1, 1].forEach(s => { box(0.2, 4, D, wall, s * W / 2, 2, -D / 2); box(0.1, 1.1, D, '#4a2c1a', s * (W / 2 - 0.14), 0.55, -D / 2); });
    box(W * 0.55, 1.1, 0.7, '#4a2c1a', 0, 0.55, -D + 1.4);
    box(W * 0.57, 0.08, 0.85, accent, 0, 1.14, -D + 1.4);

    const clickable = tables.map((t, i) => {
      const g = new THREE.Group();
      g.position.set((i % cols - (cols - 1) / 2) * 3, 0, -4 - Math.floor(i / cols) * 3);
      const r = t.seats > 4 ? 0.8 : t.seats > 2 ? 0.65 : 0.5;
      add(new THREE.CylinderGeometry(r, r, 0.06, 32), mat('#f4ead8'), 0, 0.76, 0, g);
      add(new THREE.CylinderGeometry(0.07, 0.25, 0.75, 12), mat('#2b180d'), 0, 0.38, 0, g);
      add(new THREE.SphereGeometry(0.06, 8, 8), mat('#ffb347', true), 0, 0.93, 0, g);
      for (let k = 0; k < t.seats; k++) {
        const chair = new THREE.Group(); chair.rotation.y = (k / t.seats) * Math.PI * 2; g.add(chair);
        box(0.42, 0.08, 0.42, '#3d5a50', 0, 0.46, r + 0.28, chair);
        box(0.42, 0.55, 0.07, '#3d5a50', 0, 0.76, r + 0.47, chair);
      }
      add(new THREE.SphereGeometry(0.16, 16, 12), mat('#ffd59a', true), 0, 2.9, 0, g);
      g.traverse(o => { o.userData.seats = t.seats; });
      scene.add(g); return g;
    });

    scene.add(new THREE.HemisphereLight('#ffe8c8', '#2a1a20', 1.5));
    [-D * 0.3, -D * 0.7].forEach(z => { const l = new THREE.PointLight('#ffb45e', 30, 18); l.position.set(0, 3.2, z); scene.add(l); });

    const target = new THREE.Vector3(0, 2.7, 0); camera.position.copy(target);
    let yaw = 0, pitch = -0.32, drag = null;
    const ray = new THREE.Raycaster();
    canvas.style.touchAction = 'none';
    canvas.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      yaw += dx * 0.004; pitch = Math.max(-0.7, Math.min(0.4, pitch + dy * 0.003));
      drag = { x: e.clientX, y: e.clientY, moved: true };
    };
    canvas.onpointercancel = () => { drag = null; };
    canvas.onpointerup = e => {
      const tap = drag && !drag.moved; drag = null;
      if (!tap) return;
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), camera);
      const table = ray.intersectObjects(clickable, true)[0];
      if (table) return actions.current.onReserve(table.object.userData.seats);
      const floor = ray.intersectObjects(scene.children, true)[0];
      if (floor && floor.point.y < 0.3) target.set(Math.max(-W / 2 + 0.8, Math.min(W / 2 - 0.8, floor.point.x)), 2.2, Math.max(-D + 3, Math.min(0, floor.point.z + 1.5)));
    };

    const resize = () => { renderer.setSize(el.clientWidth, el.clientHeight); camera.aspect = el.clientWidth / el.clientHeight; camera.updateProjectionMatrix(); };
    const observer = new ResizeObserver(resize); observer.observe(el); resize();
    renderer.setAnimationLoop(() => { camera.position.lerp(target, 0.05); camera.rotation.set(pitch, yaw, 0); renderer.render(scene, camera); });

    return () => {
      observer.disconnect(); renderer.setAnimationLoop(null);
      scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    };
  }, [capacity, wall, accent]);

  return <div className="hall-3d" ref={holder} aria-label="Salón en 3D. Para reservar sin usar el 3D, hablá con la recepción." />;
}
