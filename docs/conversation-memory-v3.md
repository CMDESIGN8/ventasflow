# VENTA FLOW · Memoria conversacional v3

## Qué cambia

- Cada mensaje tiene un autor: `customer`, `bot`, `human` o `unknown`.
- Los mensajes outbound históricos se migran a `unknown`: no se presume que los haya escrito una persona.
- Las nuevas respuestas automáticas de Lupi se guardan como `bot`; las respuestas desde el inbox web y WhatsApp se guardan como `human`.
- El extractor de conocimiento comercial procesa únicamente mensajes `outbound` de autor `human`.
- El análisis de conversaciones usa un cursor persistente por comercio y procesa solo mensajes posteriores al último cursor.
- Las consultas sin respuesta aprobada generan una pregunta pendiente.
- Cuando una persona responde desde el inbox web, se guarda el par pregunta/respuesta como `needs_review`.
- El comercio puede aprobar el par para que Lupi lo recupere con similitud trigram y búsqueda de texto de PostgreSQL.
- El primer mensaje de una persona del comercio activa la atención humana y pausa las respuestas automáticas. El operador puede reactivar Lupi desde la bandeja.
- Cada comercio puede elegir el tono cercano, formal o directo.

## Aplicación en un proyecto existente

1. No vuelvas a ejecutar las migraciones antiguas desde SQL Editor.
2. Ejecutá una sola vez el contenido de `supabase/migrations/20261217183000_conversation_memory_v3.sql` en Supabase SQL Editor.
3. Desplegá `public-lead` y `whatsapp-send`.
4. Publicá el frontend.
5. Probá una consulta sin respuesta, responderla desde Conversaciones, aprobar el par en Conocimiento y repetir una pregunta parecida.

La migración v3 es forward-only y vuelve a definir las funciones que habían quedado sobrescritas por migraciones anteriores.

## Historial de migraciones y Supabase CLI

Los archivos anteriores tenían versiones repetidas de 8 dígitos. En esta rama se normalizaron a versiones de 14 dígitos únicas y se ordenaron para que `public_chat_context_memory` corra antes de `public_chat_contact_memory`.

**No ejecutar `supabase db push` a ciegas en un proyecto que ya recibió SQL manualmente.** Primero comparar el historial local/remoto con:

```bash
supabase migration list
```

Si las migraciones ya se aplicaron manualmente, reconciliar el historial remoto con `supabase migration repair --status applied` únicamente para las versiones que estén verificadas como aplicadas. No marcar como aplicadas migraciones que no se hayan ejecutado. Si el historial remoto tiene las versiones antiguas de 8 dígitos, revisar ese estado antes de reparar o hacer push.

Para un proyecto nuevo, ejecutar primero `supabase/schema.sql` y después las migraciones en orden.

## Límites deliberados

- No usa OpenAI ni otro proveedor externo de IA.
- La búsqueda recupera respuestas aprobadas parecidas; no comprende semánticamente cualquier frase.
- Si la similitud no supera el umbral, Lupi no inventa una respuesta: crea una pregunta pendiente.
- El extractor no aprende precios ni stock como hechos comerciales permanentes. Las respuestas aprobadas de producto/talle/stock/precio vencen a las 24 horas; el siguiente paso es conectarlas a un catálogo estructurado con vigencia.
- Los mensajes outbound antiguos quedan como `unknown` porque la base no permite distinguir retrospectivamente bot y humano con certeza. Se pueden revisar y reclasificar manualmente si se necesita volver a analizarlos.
