import React, { useState } from 'react';

// Achica la foto en el celular antes de subirla, para que la página cargue rápido.
async function compress(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('No se pudo procesar la imagen.');
  return blob;
}

export default function PhotoField({ label, name, settings, update, supabase, businessId, notify }) {
  const [busy, setBusy] = useState(false);
  const url = settings[`${name}PhotoUrl`] || '';
  const x = settings[`${name}FocusX`] ?? 50;
  const y = settings[`${name}FocusY`] ?? (name === 'reception' ? 15 : 50);
  const upload = async event => {
    const input = event.target, file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const blob = await compress(file);
      const path = `${businessId}/${name}-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from('experience').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (error) throw error;
      update(`${name}PhotoUrl`, supabase.storage.from('experience').getPublicUrl(path).data.publicUrl);
      notify?.('Foto subida. Tocá Guardar para publicarla.');
    } catch (error) {
      notify?.(`No se pudo subir la foto: ${error.message}`);
    } finally { setBusy(false); input.value = ''; }
  };
  const view = (width, height) => <div style={{ width, height, borderRadius: 8, background: `#0002 url("${url}") ${x}% ${y}% / cover no-repeat` }} />;
  return <div style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
    <b>{label}</b>
    <label>{busy ? 'Subiendo…' : url ? 'Cambiar foto' : 'Subir foto'}<input type="file" accept="image/*" disabled={busy} onChange={upload} /></label>
    {url && <>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>{view(90, 160)}{view(192, 108)}</div>
      <small>Así se recorta en celular y en computadora.</small>
      <label>Encuadre horizontal<input type="range" min="0" max="100" value={x} onChange={e => update(`${name}FocusX`, Number(e.target.value))} /></label>
      <label>Encuadre vertical<input type="range" min="0" max="100" value={y} onChange={e => update(`${name}FocusY`, Number(e.target.value))} /></label>
      <button type="button" onClick={() => update(`${name}PhotoUrl`, '')}>Quitar foto</button>
    </>}
  </div>;
}
