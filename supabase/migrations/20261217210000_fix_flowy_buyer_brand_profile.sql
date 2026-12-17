-- FLOWY · Remove product names incorrectly stored as buyer brands.
-- This corrects profiles created by the earlier "marcas de botines" extractor.

update public.customers
set buyer_profile = jsonb_set(
  coalesce(buyer_profile, '{}'::jsonb),
  '{brands}',
  coalesce((
    select jsonb_agg(to_jsonb(value) order by ord)
    from jsonb_array_elements_text(coalesce(buyer_profile -> 'brands', '[]'::jsonb))
      with ordinality as brand(value, ord)
    where lower(trim(value)) not in (
      'botin','botines','zapatilla','zapatillas','zapa','zapas','remera','remeras',
      'camiseta','camisetas','musculosa','musculosas','short','shorts','media','medias',
      'pantalon','pantalones','buzo','buzos','campera','camperas','mochila','mochilas',
      'gorra','gorras','pelota','pelotas'
    )
  ), '[]'::jsonb),
  true
)
where buyer_profile ? 'brands';

update public.opportunities
set buyer_profile = jsonb_set(
  coalesce(buyer_profile, '{}'::jsonb),
  '{brands}',
  coalesce((
    select jsonb_agg(to_jsonb(value) order by ord)
    from jsonb_array_elements_text(coalesce(buyer_profile -> 'brands', '[]'::jsonb))
      with ordinality as brand(value, ord)
    where lower(trim(value)) not in (
      'botin','botines','zapatilla','zapatillas','zapa','zapas','remera','remeras',
      'camiseta','camisetas','musculosa','musculosas','short','shorts','media','medias',
      'pantalon','pantalones','buzo','buzos','campera','camperas','mochila','mochilas',
      'gorra','gorras','pelota','pelotas'
    )
  ), '[]'::jsonb),
  true
)
where buyer_profile ? 'brands';
