import React, { useEffect, useState } from 'react';
import RestaurantTour from './RestaurantTour.jsx';
import BusinessExperience from './BusinessExperience.jsx';
import ShowroomAvatar from './ShowroomAvatar.jsx';

// Se carga dentro del editor y dibuja la página real con los cambios sin guardar.
export default function PreviewPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    const receive = e => { if (e.origin === window.location.origin && e.data?.type === 'preview') setData(e.data); };
    window.addEventListener('message', receive);
    window.parent.postMessage({ type: 'preview-ready' }, window.location.origin);
    return () => window.removeEventListener('message', receive);
  }, []);
  if (!data) return null;
  const { experience, category, businessName, rooms, professionals, stage } = data;
  const tour = ['restaurant', 'hair', 'appointments'].includes(category);
  const vars = { '--exp-primary': experience.primaryColor, '--exp-secondary': experience.secondaryColor, '--exp-bg': experience.backgroundColor };
  const nothing = () => {};
  return <div className={`public-chat-page immersive-experience template-${tour ? 'showroom restaurant-page' : experience.template}`} style={vars}>
    <section className="immersive-showroom">
      {tour ? <RestaurantTour key={stage} initialStage={stage} category={category} businessName={businessName} experience={experience} rooms={rooms} professionals={professionals} host={experience.assistantLabel} welcome={experience.assistantWelcome} onTalk={nothing} onPick={nothing} onReserve={nothing} />
        : category === 'retail' && (experience.retailStyle||'fashion') === 'fashion' && experience.template === 'showroom' ? <ShowroomAvatar inventory={[]} onAsk={nothing} experience={experience} />
        : <BusinessExperience category={category} businessName={businessName} experience={experience} onAsk={nothing} />}
    </section>
  </div>;
}
