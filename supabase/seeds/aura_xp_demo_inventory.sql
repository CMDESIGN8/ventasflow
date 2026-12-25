-- AURA XP · Inventario de demostración para showroom y asesor FLOWY
-- Comercio objetivo: aura-xp-c45d5122
-- Seguro para re-ejecutar: inserta solo variantes que todavía no existan.
-- Precios quedan NULL para no publicar precios ficticios. Stock inicial: 2 por variante.

do $$
declare
  v_business_id uuid;
  v_matches integer;
begin
  select count(*) into v_matches
  from public.businesses where slug = 'aura-xp-c45d5122';

  if v_matches = 1 then
    select id into v_business_id
    from public.businesses
    where slug = 'aura-xp-c45d5122';
  end if;

  if v_matches <> 1 or v_business_id is null then
    raise exception 'Se esperaba exactamente un comercio con slug aura-xp-c45d5122; encontrados: %', v_matches;
  end if;

  insert into public.business_inventory
    (business_id, category, product_name, brand, model, color, size, quantity, price)
  select v_business_id, seed.category, seed.product_name, seed.brand, seed.model,
         seed.color, seed.size, seed.quantity, null
  from (values
    ('Calzado','Botines futsal','AURA XP','VORTEX','Negro','36',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Azul','37',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Blanco','38',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Rojo','39',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Gris','40',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Verde','41',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Negro','42',2),
    ('Calzado','Botines futsal','AURA XP','VORTEX','Azul','43',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Negro','36',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Azul','37',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Blanco','38',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Rojo','39',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Gris','40',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Verde','41',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Negro','42',2),
    ('Calzado','Botines sintéticos','AURA XP','STRIKE','Azul','43',2),
    ('Indumentaria','Remera','AURA XP','CORE','Negro','S',2),
    ('Indumentaria','Remera','AURA XP','CORE','Azul','M',2),
    ('Indumentaria','Remera','AURA XP','CORE','Blanco','L',2),
    ('Indumentaria','Remera','AURA XP','CORE','Rojo','XL',2),
    ('Indumentaria','Remera','AURA XP','CORE','Gris','XXL',2),
    ('Indumentaria','Remera','AURA XP','CORE','Verde','XXXL',2),
    ('Indumentaria','Musculosa','AURA XP','CORE','Negro','S',2),
    ('Indumentaria','Musculosa','AURA XP','CORE','Azul','M',2),
    ('Indumentaria','Musculosa','AURA XP','CORE','Blanco','L',2),
    ('Indumentaria','Musculosa','AURA XP','CORE','Rojo','XL',2),
    ('Indumentaria','Musculosa','AURA XP','CORE','Gris','XXL',2),
    ('Indumentaria','Musculosa','AURA XP','CORE','Verde','XXXL',2),
    ('Indumentaria','Buzo','AURA XP','SHIELD','Negro','S',2),
    ('Indumentaria','Buzo','AURA XP','SHIELD','Azul','M',2),
    ('Indumentaria','Buzo','AURA XP','SHIELD','Blanco','L',2),
    ('Indumentaria','Buzo','AURA XP','SHIELD','Rojo','XL',2),
    ('Indumentaria','Buzo','AURA XP','SHIELD','Gris','XXL',2),
    ('Indumentaria','Buzo','AURA XP','SHIELD','Verde','XXXL',2),
    ('Indumentaria','Campera','AURA XP','SHIELD','Negro','S',2),
    ('Indumentaria','Campera','AURA XP','SHIELD','Azul','M',2),
    ('Indumentaria','Campera','AURA XP','SHIELD','Blanco','L',2),
    ('Indumentaria','Campera','AURA XP','SHIELD','Rojo','XL',2),
    ('Indumentaria','Campera','AURA XP','SHIELD','Gris','XXL',2),
    ('Indumentaria','Campera','AURA XP','SHIELD','Verde','XXXL',2),
    ('Indumentaria','Short','AURA XP','MOTION','Negro','S',2),
    ('Indumentaria','Short','AURA XP','MOTION','Azul','M',2),
    ('Indumentaria','Short','AURA XP','MOTION','Blanco','L',2),
    ('Indumentaria','Short','AURA XP','MOTION','Rojo','XL',2),
    ('Indumentaria','Short','AURA XP','MOTION','Gris','XXL',2),
    ('Indumentaria','Short','AURA XP','MOTION','Verde','XXXL',2),
    ('Indumentaria','Bermuda','AURA XP','MOTION','Negro','S',2),
    ('Indumentaria','Bermuda','AURA XP','MOTION','Azul','M',2),
    ('Indumentaria','Bermuda','AURA XP','MOTION','Blanco','L',2),
    ('Indumentaria','Bermuda','AURA XP','MOTION','Rojo','XL',2),
    ('Indumentaria','Bermuda','AURA XP','MOTION','Gris','XXL',2),
    ('Indumentaria','Bermuda','AURA XP','MOTION','Verde','XXXL',2),
    ('Accesorios','Gorra','AURA XP','GEAR','Negro',null,2),
    ('Accesorios','Canilleras','AURA XP','GEAR','Azul',null,2),
    ('Accesorios','Medias','AURA XP','GEAR','Blanco',null,2),
    ('Accesorios','Kit de entrenamiento','AURA XP','GEAR','Verde',null,2)
  ) as seed(category, product_name, brand, model, color, size, quantity)
  where not exists (
    select 1 from public.business_inventory existing
    where existing.business_id = v_business_id
      and lower(existing.category) = lower(seed.category)
      and lower(existing.product_name) = lower(seed.product_name)
      and lower(coalesce(existing.brand,'')) = lower(seed.brand)
      and lower(coalesce(existing.model,'')) = lower(seed.model)
      and lower(coalesce(existing.color,'')) = lower(seed.color)
      and lower(coalesce(existing.size,'')) = lower(coalesce(seed.size,''))
  );
end;
$$;
