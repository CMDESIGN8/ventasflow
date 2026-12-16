# VENTA FLOW · Memoria comercial

## Objetivo

Crear una memoria propia por comercio, separada por `business_id`, que pueda consultarse desde Supabase y que conserve trazabilidad hacia las conversaciones que originaron cada dato.

## Qué incorpora esta primera base

- `business_knowledge`: hechos/conocimientos candidatos con categoría, contenido, clave normalizada, confianza, estado y vigencia opcional.
- `business_knowledge_sources`: relación auditable entre cada conocimiento y los mensajes/conversaciones que lo respaldan.
- RLS por comercio mediante `is_business_member(business_id)`.
- `search_business_knowledge(...)`: búsqueda full-text por comercio. Devuelve únicamente conocimientos confirmados por defecto; los sugeridos son opt-in.
- Vigencia temporal para que precios, disponibilidad y condiciones no se traten como permanentes.

## Estados

- `suggested`: candidato pendiente de revisión; nunca se considera respuesta confirmada por defecto.
- `confirmed`: dato revisado y utilizable como conocimiento del comercio.
- `rejected`: dato descartado.
- `archived`: dato histórico que ya no debe utilizarse.

## Importante: límite deliberado de esta etapa

Esta migración **no extrae conocimiento automáticamente**. Sin un modelo o un extractor explícito no es correcto afirmar que el sistema entiende conversaciones o puede decidir qué afirmaciones son hechos. Esta entrega prepara el almacenamiento, la procedencia, los permisos y la recuperación. El siguiente componente será un proceso de extracción desacoplado del proveedor de IA, que leerá mensajes nuevos, propondrá registros en estado `suggested` y nunca confirmará precios/stock/políticas por sí solo.

Tampoco se cambia el formulario público, los webhooks, la bandeja de entrada ni las oportunidades.

## Aplicación

Revisar y ejecutar manualmente en Supabase SQL Editor:

`supabase/migrations/20261216_business_memory_foundation.sql`

No se despliega ninguna Edge Function ni se modifica el proyecto Supabase desde este cambio.
