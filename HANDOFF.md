# HANDOFF — Coordinación Claude ↔ Codex

**Actualizado:** 2026-12-11 · por Claude
**Objetivo del usuario:** un bot que venda por WhatsApp para Monaco (colecciones / reparación de crédito) y bajar costos reemplazando GoHighLevel (GHL, ~$100/mes) y Stape con esta app, **sin romper** cómo llegan hoy los mensajes ni las campañas.

## Estado actual

| Pieza | Estado |
| --- | --- |
| **Inbox (Epic 1)** | En producción en Vercel: login, lista, hilo, tiempo real, botón de IA, respuesta manual y reintento. Webhook YCloud y respuesta con IA (OpenRouter) probados en local con simuladores. |
| **Embudo + envío de conversiones a Meta (reemplazo de Stape/automatización de Victor)** | Código terminado, `npm run build` y `npm run lint` OK. **Probado en el servidor con simulador de Meta: 23/23 comprobaciones.** Commit en la rama `claude/embudo-meta-capi` (sin push). Falta publicarlo. |
| **Base de datos (Supabase `osgblsseusowomjogmvq`)** | Migraciones 0001, 0002, 0003 y 0004 **ya aplicadas**. Solo agregan objetos; los 5 contactos existentes no se tocaron. No queda ningún dato de prueba de conversiones. |
| **Número +1 786-761-7419 en YCloud** | **No vinculado.** Meta lo rechazó porque el número ya está compartido con otro socio. No se desconectó nada. |
| **Webhook en YCloud** | Registrado e **inactivo**: `https://agente-ia-nuevo.vercel.app/api/webhooks/ycloud/2da595cd-7760-427c-bbb6-4e4763c93a67`, eventos `whatsapp.inbound_message.received` y `whatsapp.message.updated`. |
| **Campañas de Meta** | Sin cambios. Los 9 anuncios activos (MONACO Presentación / Evaluación, Nov26) ya llevan al +1 786-761-7419 vía la página Monaco Consulting. |

## Qué hace el embudo (en la rama)

- El webhook guarda en el contacto el clic del anuncio (`ctwa_clid`, `ad_source_id`, `ad_source_url`, `ad_clicked_at`).
- Panel de embudo en cada conversación (`funnel-panel.tsx`): etapa, «Llegó por anuncio», **Marcar venta** con monto, **Reintentar envío**.
- Al pasar a **Calificado** envía `QualifiedLead` una vez por contacto; **Marcar venta** envía `Purchase` con monto (pasa el contacto a Cliente).
- Envío a `POST {META_GRAPH_BASE}/v27.0/{META_DATASET_ID}/events` con `action_source: business_messaging`, `messaging_channel: whatsapp`, `user_data {whatsapp_business_account_id, ctwa_clid}`.
- Meta **no** deduplica estos eventos: `conversion_events` tiene clave única y un reclamo atómico (`attempts` + `claimed_at`) para que nunca se envíe dos veces, ni con clics repetidos ni con solicitudes simultáneas. Envío colgado >2 min se puede reintentar.
- Contacto sin anuncio y sin `META_PAGE_ID` → `skipped` (no se manda a Meta).
- Tablero `/pipeline` con columnas por etapa, conteos y totales.
- Recuperación de contraseña en `/login/recuperar`.

## ⚠️ Dato nuevo del usuario (sin verificar)

El usuario dice que **GHL usa otro número de WhatsApp, distinto** del +1 786-761-7419. Entonces el «socio» que Meta dice que ya tiene conectado el 786 **podría no ser GHL** (puede ser la automatización de Victor u otra herramienta). **Antes de desconectar nada:** abrir WhatsApp Business del celular del 786 → Configuración → Herramientas para la empresa y ver qué plataforma está conectada; y confirmar con Victor qué envía hoy a Meta desde ese número.

## Pasos pendientes, en orden

1. **Publicar:** revisar y fusionar la rama `claude/embudo-meta-capi` en `main` y hacer push para que Vercel despliegue (Git lo gestiona Codex).
2. **Variables de Meta en Vercel (Production, Sensitive):** `META_WABA_ID`, `META_DATASET_ID` (se obtiene con `GET /v27.0/{WABA_ID}/dataset`), `META_CAPI_ACCESS_TOKEN` (permisos `whatsapp_business_management` y `whatsapp_business_manage_events`; lo pega el usuario). Opcionales: `META_PAGE_ID`, `META_TEST_EVENT_CODE` (para probar en «Probar eventos» sin afectar campañas), `META_PARTNER_AGENT`. **No** poner `META_GRAPH_BASE`, `OPENROUTER_API_BASE` ni `YCLOUD_API_BASE` en Vercel (en local apuntan a simuladores).
3. **Comparar con la automatización de Victor:** qué eventos manda hoy a Meta y en qué momento del embudo, para que las campañas reciban la misma señal al cambiar.
4. **Instrucciones de venta para la IA:** hoy usa un prompt genérico (no vende, se presenta como «Workspace Demo»). Definir `AI_SYSTEM_PROMPT` (o `workspaces.settings.ai_system_prompt`) y renombrar el workspace a Monaco.
5. **Probar pantallas** `/pipeline` y el panel del embudo con una sesión iniciada.
6. **Claves de YCloud/OpenRouter en Vercel:** `YCLOUD_WEBHOOK_SECRET`, `YCLOUD_API_KEY`, `OPENROUTER_API_KEY` (las pega el usuario), luego `YCLOUD_FROM_NUMBER`, redeploy y activar el webhook.
7. **Al final, el cambio del número a YCloud** (una sola movida, con todo probado) y dar de baja GHL y Stape.

## Notas de entorno local

- `.env.local` tiene `SUPABASE_SECRET_KEY` como marcador; las pruebas se hicieron pasando la clave solo en memoria (pedida a la CLI de Supabase). No escribir claves en archivos.
- Simuladores de desarrollo dentro de la app: `/api/dev/openrouter`, `/api/dev/ycloud` (devuelven 404 en producción).
- El repo pertenece a otro usuario de Windows: los comandos git requieren `git -c safe.directory="C:/Users/david/Downloads/agente IA Nuevo" …`.

## Datos útiles

- Supabase: `osgblsseusowomjogmvq` · Workspace Demo, slug `demo`, UUID `2da595cd-7760-427c-bbb6-4e4763c93a67`.
- Vercel: proyecto `agente-ia-nuevo` · `https://agente-ia-nuevo.vercel.app`.
- Website del negocio para YCloud/Meta: `https://b.gersonsayagos.com/usuarios` (página en GHL, fuera de este repo).
