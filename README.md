# FLOWY · Plataforma comercial

Nombre interno del repositorio: `ventasflow`.

CRM liviano para comercios minoristas: consultas, oportunidades, clientes, seguimiento y captación mediante formulario público. Incluye el endpoint inicial de recepción automática de WhatsApp Cloud API.

## Requisitos
- Node.js 20 o superior
- npm
- Para el webhook: proyecto Supabase nuevo y Supabase CLI

## Ejecutar la aplicación
1. Crear el archivo `.env.local` tomando como referencia `.env.example`.
2. Completar `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Instalar y ejecutar:
```bash
npm install
npm run dev
```
La aplicación requiere Supabase configurado para iniciar sesión y crear el primer comercio. Las oportunidades se leen y escriben en Supabase; no se cargan datos ficticios.

## Supabase: base de datos
1. Crear un proyecto nuevo en Supabase.
2. Ejecutar `supabase/schema.sql` completo en SQL Editor.
3. Ejecutar `supabase/migrations/20261216_auth_onboarding.sql` en SQL Editor. Esta migración crea la RPC segura `create_business_for_current_user(text)`, que usa `auth.uid()` y crea el comercio y su primer owner en una operación.
4. Configurar Authentication > URL Configuration con la URL local/de producción y sus redirect URLs.
5. En Authentication > Providers > Email, decidir si se requiere confirmación de correo. Si está activa, el usuario debe confirmar el email antes de iniciar sesión.
6. Configurar en el hosting las variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. La publishable/anon key puede estar en frontend; nunca usar service_role.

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

### 4. Habilitar la bandeja de conversaciones

Revisar y aplicar manualmente en Supabase SQL Editor:

`supabase/migrations/20261216_whatsapp_inbox_read_access.sql`

La migración concede solo lectura a usuarios autenticados sobre `conversations`, `messages` y `whatsapp_channels`. Las escrituras siguen reservadas al backend y a `service_role`, con RLS por comercio.

Después de vincular el número, la pestaña **Conversaciones** muestra los mensajes recibidos por WhatsApp y formulario web. En esta versión, el botón **Abrir WhatsApp** permite responder desde WhatsApp; el envío oficial desde el CRM todavía no está incluido.

### 5. Probar la integración
- Meta debe poder acceder al endpoint público HTTPS.
- El GET de verificación debe responder el `hub.challenge` cuando el verify token coincide.
- Los POST se aceptan únicamente si la firma HMAC SHA-256 del cuerpo original coincide con `X-Hub-Signature-256`.
- Enviar un mensaje desde un teléfono de prueba y comprobar `customers`, `opportunities`, `conversations` y `messages`.
- Abrir **Conversaciones** en FLOWY y verificar que aparezca el contacto y el mensaje recibido.

## Formulario web público

Cada comercio tiene un formulario público en `/c/SLUG`, donde `SLUG` es el valor de `businesses.slug`. El visitante no necesita crear una cuenta. El formulario consulta el nombre público del comercio y envía la consulta al endpoint `public-lead`.

### 1. Aplicar la migración

Revisar y ejecutar manualmente en Supabase SQL Editor:

`supabase/migrations/20261216_secure_public_web_form.sql`

La migración crea el rate limit privado y la RPC `ingest_public_form_submission`. La RPC solo puede ejecutarse con `service_role`; no se habilitan escrituras anónimas directas sobre las tablas del CRM.

### 2. Desplegar la Edge Function

Desde la carpeta del proyecto:

```bash
supabase functions deploy public-lead --no-verify-jwt
```

La función usa los secretos estándar `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. No agregar la service role key al frontend ni a variables `VITE_*`.

### 3. Probar el formulario

Abrir `https://TU_DOMINIO/c/SLUG` y enviar una consulta de prueba. El resultado esperado es:
- Un cliente asociado al comercio correcto.
- Una oportunidad con origen `Formulario web`.
- Una conversación del canal `web`.
- Un mensaje entrante con la consulta del visitante.

El endpoint valida campos y longitudes, incorpora honeypot y limita a cinco envíos por IP hash y comercio cada 15 minutos. Los datos se guardan dentro del tenant resuelto por slug; el navegador nunca envía un `business_id`.

## Seguridad y límites
- La Edge Function nunca confía en un `business_id` enviado por el usuario: resuelve el comercio por `phone_number_id` registrado.
- El webhook valida la firma del cuerpo sin parsearlo previamente.
- La RPC de ingesta solo es ejecutable por `service_role`.
- Los mensajes duplicados se descartan por `external_message_id`; los eventos se serializan por comercio/contacto para evitar conversaciones duplicadas.
- Esta versión solo recibe y almacena mensajes. No envía respuestas por WhatsApp, no conecta Instagram y no incluye OAuth/autoservicio para vincular números.
- El frontend ya incorpora registro, inicio/cierre de sesión, recuperación de sesión, onboarding del primer comercio y lectura/escritura de oportunidades bajo RLS. El formulario público requiere aplicar la migración `20261216_secure_public_web_form.sql` y desplegar la Edge Function `public-lead`. WhatsApp debe vincularse después de crear el primer comercio y registrar su `phone_number_id`. No considerar producción validada hasta probar ambos recorridos completos.

## Estructura
- `src/`: aplicación React/Vite.
- `supabase/schema.sql`: esquema y políticas RLS, canales WhatsApp y RPC de ingesta.
- `supabase/migrations/20261216_auth_onboarding.sql`: RPC segura para crear el primer comercio y asignar el owner.
- `supabase/functions/whatsapp-webhook/`: endpoint Meta GET/POST.
