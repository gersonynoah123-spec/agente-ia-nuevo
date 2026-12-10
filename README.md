# Dashboard SaaS para WhatsApp

Panel web SaaS para gestionar WhatsApp.

> **Estado:** configuración inicial. Las funciones de la aplicación se definirán en la etapa de planeación, a partir de `BRIEF.md` y `ARQUITECTURA-OBJETIVO.md`.

## Stack

| Capa | Tecnología |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript |
| Estilos | Tailwind CSS 4 |
| Autenticación y backend | Supabase (Auth, Postgres, Storage, Edge Functions) |
| Despliegue | Vercel |

## Requisitos

- Node.js 20.9 o superior y npm
- Una cuenta en [Supabase](https://supabase.com) (para conectar la base de datos)
- Una cuenta en [Vercel](https://vercel.com) (para el despliegue)

## Arranque en local

1. Instala las dependencias:

   ```bash
   npm install
   ```

2. Crea tu archivo de variables de entorno a partir de la plantilla:

   ```bash
   cp .env.example .env.local
   ```

   Llénalo con los datos de tu proyecto, que encuentras en Supabase › Project Settings › API Keys. Mientras no exista el proyecto, puedes dejar los marcadores de posición: la página de inicio carga igual, pero la autenticación no funcionará.

3. Inicia el servidor de desarrollo:

   ```bash
   npm run dev
   ```

   Abre <http://localhost:3000>.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo con Turbopack |
| `npm run build` | Compilación de producción (incluye la revisión de tipos) |
| `npm run start` | Sirve la compilación de producción |
| `npm run lint` | ESLint |

## Variables de entorno

| Variable | Dónde se usa |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Navegador y servidor |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Navegador y servidor (clave pública `sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | Solo servidor (`sb_secret_…`); nunca con prefijo `NEXT_PUBLIC_` |

`.env.local` está en `.gitignore`. Solo se sube la plantilla `.env.example`.

## Conexión con Supabase vía MCP (pendiente)

`.mcp.json` ya registra el servidor MCP oficial de Supabase, pero la conexión está pendiente. Para activarla:

1. Crea el proyecto en Supabase y copia su *project ref* (el identificador que aparece en la URL del panel).
2. En `.mcp.json`, reemplaza `<SUPABASE_PROJECT_REF>` por ese identificador.
3. En Claude Code, ejecuta `/mcp`, elige **supabase** e inicia sesión desde el navegador. La autenticación es por OAuth, así que no se guarda ningún token en el archivo.

## Despliegue en Vercel

1. Si todavía no existe un repositorio, crea uno privado y vacío en [GitHub › New repository](https://github.com/new). Después vincula y sube el código local.
2. En [Vercel › New Project](https://vercel.com/new), importa el repositorio. Usa el preset **Next.js** y la raíz del repositorio, donde está `package.json`.
3. En **Environment Variables**, configura `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY`. Para WhatsApp agrega `YCLOUD_API_KEY`, `YCLOUD_WEBHOOK_SECRET` y, si necesitas un número predeterminado, `YCLOUD_FROM_NUMBER`. Si habilitas las respuestas de IA, agrega `OPENROUTER_API_KEY`. Usa `.env.example` como referencia para los nombres.
4. Para usar los endpoints predeterminados de los proveedores, deja `YCLOUD_API_BASE` y `OPENROUTER_API_BASE` sin definir. Las rutas del simulador local están deshabilitadas en producción.

## Estructura

```
src/
  app/              Rutas (App Router)
  lib/supabase/     Clientes de Supabase: navegador, servidor y renovación de sesión
  proxy.ts          Se ejecuta antes de cada petición y renueva la sesión de Supabase
.mcp.json           Servidor MCP de Supabase (pendiente de conectar)
.env.example        Plantilla de variables de entorno
```
