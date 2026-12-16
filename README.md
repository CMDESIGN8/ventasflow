# VENTA FLOW · MVP 0.3

CRM liviano para comercios minoristas: consultas, oportunidades, clientes, seguimiento y captación mediante formulario público. Incluye el endpoint inicial de recepción automática de WhatsApp Cloud API.

## Requisitos
- Node.js 20 o superior
- npm
- Para el webhook: proyecto Supabase nuevo y Supabase CLI

## Ejecutar la demo local
```bash
npm install
npm run dev
```
Abrir la URL local que muestra Vite. La demo guarda sus oportunidades en `localStorage`.

## Supabase: base de datos
1. Crear un proyecto nuevo en Supabase.
2. Ejecutar `supabase/schema.sql` completo en SQL Editor.
3. Crear el comercio y su primer owner mediante un flujo backend confiable. El alta de comercios no se habilita desde el navegador en esta versión.
4. Copiar `.env.example` como `.env.local` y completar únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` para la futura conexión frontend.

## WhatsApp Cloud API · recepción automática
El webhook recibe mensajes entrantes de WhatsApp Cloud API, verifica el challenge de Meta, valida `X-Hub-Signature-256`, identifica el comercio usando `phone_number_id`, crea/actualiza el cliente, crea una oportunidad para la primera conversación abierta y guarda los mensajes siguientes en la misma conversación. Los IDs externos se deduplican para tolerar reintentos.

### 1. Preparar Supabase CLI
Instalar y autenticar Supabase CLI. Desde la carpeta del proyecto:
```bash
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase functions deploy whatsapp-webhook --no-verify-jwt
```

### 2. Configurar secretos de la función
En Supabase Dashboard > Edge Functions > Secrets, o mediante CLI:
```bash
supabase secrets set META_APP_SECRET="TU_META_APP_SECRET" META_VERIFY_TOKEN="UN_TOKEN_LARGO_ELEGIDO_POR_VOS"
```
`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` se inyectan como secretos estándar del entorno Edge Functions de Supabase. Nunca colocar el App Secret, Verify Token ni service role key en `.env` del frontend, Git o el navegador.

### 3. Registrar el número de WhatsApp
En Meta for Developers:
- Crear/configurar una app con WhatsApp y vincular el WhatsApp Business Account.
- Configurar el callback URL como `https://TU_PROJECT_REF.supabase.co/functions/v1/whatsapp-webhook`.
- Ingresar exactamente el mismo `META_VERIFY_TOKEN` configurado en Supabase.
- Suscribirse al campo `messages`.
- Completar el proceso de permisos, acceso y revisión que corresponda a la cuenta/app.

Después, registrar el `phone_number_id` para el comercio. La inserción debe realizarse desde SQL Editor como administrador durante el onboarding inicial, usando el UUID real del comercio:
```sql
insert into public.whatsapp_channels (business_id, phone_number_id, display_phone_number)
values ('UUID_REAL_DEL_COMERCIO', 'PHONE_NUMBER_ID_DE_META', '+54...');
```
No usar el número visible del teléfono en lugar del `phone_number_id` que entrega Meta.

### 4. Probar la integración
- Meta debe poder acceder al endpoint público HTTPS.
- El GET de verificación debe responder el `hub.challenge` cuando el verify token coincide.
- Los POST se aceptan únicamente si la firma HMAC SHA-256 del cuerpo original coincide con `X-Hub-Signature-256`.
- Enviar un mensaje desde un teléfono de prueba y comprobar `customers`, `opportunities`, `conversations` y `messages`.

## Seguridad y límites
- La Edge Function nunca confía en un `business_id` enviado por el usuario: resuelve el comercio por `phone_number_id` registrado.
- El webhook valida la firma del cuerpo sin parsearlo previamente.
- La RPC de ingesta solo es ejecutable por `service_role`.
- Los mensajes duplicados se descartan por `external_message_id`; los eventos se serializan por comercio/contacto para evitar conversaciones duplicadas.
- Esta versión solo recibe y almacena mensajes. No envía respuestas por WhatsApp, no conecta Instagram y no incluye OAuth/autoservicio para vincular números.
- La demo React continúa en modo `localStorage`; la sincronización completa del frontend con Supabase, autenticación y onboarding multi-comercio siguen pendientes. No presentar como SaaS productivo hasta completar y probar esos módulos.

## Estructura
- `src/`: aplicación React/Vite.
- `supabase/schema.sql`: esquema y políticas RLS, canales WhatsApp y RPC de ingesta.
- `supabase/functions/whatsapp-webhook/`: endpoint Meta GET/POST.
