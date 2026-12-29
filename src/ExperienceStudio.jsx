import React, { useEffect, useState } from 'react';
import { Eye, Save, RotateCcw, Palette, Sparkles, MonitorSmartphone } from 'lucide-react';

const templateSceneImages = { hybrid: '/assets/HYBRID.jpg', showroom: '/assets/SHOWROOM.jpg', lobby: '/assets/LOBBY.jpg' };

const defaults = {
  enabled: true,
  template: 'hybrid',
  primaryColor: '#09BCEB',
  secondaryColor: '#90FF46',
  backgroundColor: '#0A0420',
  logoUrl: '',
  sceneImageUrl: '',
  heroTitle: 'ENTRÁ EN EL UNIVERSO AURA XP',
  heroSubtitle: 'FUTSAL × GAMING × STREETWEAR',
  assistantLabel: 'Asesor AURA',
  categories: 'BOTINES, TRAINING, STREETWEAR',
  assistantWelcome: '¡Buenas! Bienvenido a AURA XP. ¿Qué estás buscando hoy?'
};

export default function ExperienceStudio({ business, supabase, notify }) {
  const defaultSceneImage = templateSceneImages[defaults.template];
  const [settings, setSettings] = useState({ ...defaults, sceneImageUrl: defaultSceneImage });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewDevice, setPreviewDevice] = useState('desktop');

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!business?.id) return;
      setLoading(true);
      const { data, error } = await supabase.from('business_lupi_settings')
        .select('profile,special_dates').eq('business_id', business.id).maybeSingle();
      if (!alive) return;
      if (error) notify('No se pudo cargar la experiencia: ' + error.message);
      else { const saved = data?.profile?.experience || {}; const savedScene = saved.sceneImageUrl === '/assets/aura-xp-showroom-bg.svg' ? '' : saved.sceneImageUrl; const template = saved.template || defaults.template; setSettings({ ...defaults, ...saved, sceneImageUrl: savedScene || templateSceneImages[template] || defaultSceneImage }); }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [business?.id]);

  const update = (key, value) => setSettings(current => key === 'template' ? ({ ...current, template: value, sceneImageUrl: templateSceneImages[value] || current.sceneImageUrl }) : ({ ...current, [key]: value }));
  const save = async () => {
    if (!business?.id || saving) return;
    if ([settings.logoUrl, settings.sceneImageUrl, settings.entryPhotoUrl, settings.receptionPhotoUrl, settings.hallPhotoUrl, settings.ambientSoundUrl].some(url => url && !/^https:\/\//i.test(url.trim()) && !url.startsWith('/assets/'))) { notify('El logo debe tener URL pública HTTPS y el ambiente HTTPS o una ruta local /assets/.'); return; }
    setSaving(true);
    try {
      const { data, error: readError } = await supabase.from('business_lupi_settings')
        .select('profile,special_dates').eq('business_id', business.id).maybeSingle();
      if (readError) throw readError;
      const profile = { ...(data?.profile || {}), experience: settings };
      const { error } = await supabase.from('business_lupi_settings').upsert({
        business_id: business.id, profile, special_dates: data?.special_dates || [], updated_at: new Date().toISOString()
      }, { onConflict: 'business_id' });
      if (error) throw error;
      notify('Experiencia visual guardada. Ya podés abrir el enlace público para verla.');
    } catch (error) {
      notify('No se pudo guardar la experiencia: ' + error.message);
    } finally { setSaving(false); }
  };
  const reset = () => setSettings({ ...defaults, sceneImageUrl: defaultSceneImage });

  if (loading) return <div className="panel experience-loading">Cargando editor de experiencias…</div>;

  return <div className="experience-studio">
    <div className="page-heading">
      <div><div className="eyebrow">FLOWY IMMERSIVE · TEMPLATE STUDIO</div><h1>Experiencia de atención</h1><p>Diseñá un local digital que refleje la identidad de {business?.name || 'tu comercio'}.</p></div>
      <button className="primary-btn" onClick={save} disabled={saving}><Save size={16}/>{saving ? 'Guardando…' : 'Guardar experiencia'}</button>
    </div>
    <div className="experience-studio-grid">
      <section className="panel experience-editor">
        <div className="experience-section-title"><Palette size={18}/><div><b>Identidad visual</b><small>Personalizá la marca y el ambiente.</small></div></div>
        <label>Plantilla<select value={settings.template} onChange={e=>update('template',e.target.value)}><option value="hybrid">Híbrida · Showroom + conversación</option><option value="showroom">Showroom digital</option><option value="lobby">Lobby interactivo</option></select></label>
        <label>URL del logo<input value={settings.logoUrl} onChange={e=>update('logoUrl',e.target.value)} placeholder="https://…/logo.png"/></label>
        <small className="experience-help">Usá una imagen pública HTTPS. Si lo dejás vacío, se muestra el nombre del comercio.</small>
        <label>Imagen del local / ambiente<input value={settings.sceneImageUrl} onChange={e=>update('sceneImageUrl',e.target.value)} placeholder="https://…/showroom.jpg"/></label>
        <small className="experience-help">Fondo automático según plantilla: HYBRID.jpg, SHOWROOM.jpg o LOBBY.jpg. Podés reemplazarlo por una URL HTTPS pública.</small>
        <div className="experience-section-title"><Eye size={18}/><div><b>Fotos del restaurante</b><small>Solo para el rubro Restaurante con la plantilla Showroom digital.</small></div></div>
        {[['entryPhotoUrl','Foto de la entrada'],['receptionPhotoUrl','Foto de recepción'],['hallPhotoUrl','Foto del salón'],['ambientSoundUrl','Sonido ambiente (opcional, MP3)']].map(([key,label])=><label key={key}>{label}<input value={settings[key]||''} onChange={ev=>update(key,ev.target.value)} placeholder="https://…"/></label>)}
        <div className="experience-color-grid">
          <label>Color principal<input type="color" value={settings.primaryColor} onChange={e=>update('primaryColor',e.target.value)}/></label>
          <label>Color secundario<input type="color" value={settings.secondaryColor} onChange={e=>update('secondaryColor',e.target.value)}/></label>
          <label>Fondo<input type="color" value={settings.backgroundColor} onChange={e=>update('backgroundColor',e.target.value)}/></label>
        </div>
        <div className="experience-section-title"><Sparkles size={18}/><div><b>Escena de bienvenida</b><small>La primera impresión del cliente.</small></div></div>
        <label>Título principal<input maxLength="70" value={settings.heroTitle} onChange={e=>update('heroTitle',e.target.value)}/></label>
        <label>Subtítulo<input maxLength="100" value={settings.heroSubtitle} onChange={e=>update('heroSubtitle',e.target.value)}/></label>
        <label>Categorías visibles (separadas por coma)<input maxLength="160" value={settings.categories} onChange={e=>update('categories',e.target.value)}/></label>
        <div className="experience-section-title"><MonitorSmartphone size={18}/><div><b>Asistente del comercio</b><small>Una atención cercana y transparente.</small></div></div>
        <label>Nombre del asesor<input maxLength="40" value={settings.assistantLabel} onChange={e=>update('assistantLabel',e.target.value)}/></label>
        <label>Mensaje de bienvenida<textarea rows="3" maxLength="300" value={settings.assistantWelcome} onChange={e=>update('assistantWelcome',e.target.value)}/></label>
        <div className="experience-editor-actions"><button className="outline-btn" onClick={reset}><RotateCcw size={14}/> Restaurar AURA XP</button><button className="primary-btn" onClick={save} disabled={saving}><Save size={15}/> Guardar cambios</button></div>
      </section>
      <section className="experience-preview-column">
        <div className="experience-preview-toolbar"><div><b><Eye size={16}/> Vista previa</b><small>Los cambios se reflejan mientras editás.</small></div><div><button className={previewDevice==='desktop'?'selected':''} onClick={()=>setPreviewDevice('desktop')}>Desktop</button><button className={previewDevice==='mobile'?'selected':''} onClick={()=>setPreviewDevice('mobile')}>Móvil</button></div></div>
        <div className={`experience-preview-frame ${previewDevice} template-${settings.template}`} style={{'--exp-primary':settings.primaryColor,'--exp-secondary':settings.secondaryColor,'--exp-bg':settings.backgroundColor,'--exp-scene':settings.sceneImageUrl ? `url("${settings.sceneImageUrl}")` : 'none'}}>
          <div className="experience-preview-top"><span>{settings.logoUrl ? <img src={settings.logoUrl} alt="Logo del comercio"/> : business?.name || 'AURA XP'}</span><small>● ONLINE</small></div>
          <div className="experience-preview-hero"><div className="experience-orbit orbit-one"/><div className="experience-orbit orbit-two"/><span className="experience-kicker">WELCOME TO THE EXPERIENCE</span><h2>{settings.heroTitle}</h2><p>{settings.heroSubtitle}</p><div className="experience-preview-tags">{(settings.categories||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=><span key={x}>{x}</span>)}</div></div>
          <div className="experience-preview-bottom"><div className="experience-preview-avatar">✦</div><div><b>{settings.assistantLabel}</b><p>{settings.assistantWelcome}</p></div><span>↗</span></div>
        </div>
        <div className="experience-preview-note">Vista conceptual. El catálogo real y las variantes de stock se conectarán en la siguiente iteración; esta plantilla no inventa productos ni disponibilidad.</div>
      </section>
    </div>
  </div>;
}
