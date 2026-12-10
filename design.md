# Sistema de diseño — Inbox WhatsApp

Guía visual para el inbox conversacional (estilo WhatsApp Web) de la plataforma. Documento de referencia para la implementación; no incluye código de producción.

**Principios:** tema oscuro por defecto con tema claro opcional · acento verde lima · transparencias sutiles (glass) · tarjetas bento de distintos tamaños · bordes moderados.

**Vetado:** gradientes morados/violeta, terracota (y naranjas tierra), bordes exageradamente redondeados (nada de `border-radius` tipo píldora en tarjetas o contenedores grandes).

---

## 1. Tipografía

Fuente única: **Space Grotesk** (Google Fonts) para toda la interfaz, incluidos números. Fallback: `ui-sans-serif, system-ui, sans-serif`.

```
--font-sans: "Space Grotesk", ui-sans-serif, system-ui, sans-serif;
```

| Rol | Tamaño / interlineado | Peso | Uso |
| --- | --- | --- | --- |
| Display | 28 / 34 | 700 | Títulos de pantalla, vacíos grandes |
| H1 | 22 / 28 | 600 | Encabezado del hilo (nombre del contacto) |
| H2 | 18 / 24 | 600 | Secciones, títulos de tarjeta bento |
| Body | 15 / 22 | 400 | Texto de mensajes y contenido general |
| Body-strong | 15 / 22 | 600 | Nombre en la lista, énfasis |
| Small | 13 / 18 | 400–500 | Último mensaje, metadatos |
| Caption | 12 / 16 | 500 | Horas, estados de entrega, etiquetas |

- Tracking: `-0.01em` de H2 hacia arriba; 0 en body. Space Grotesk ya es ancho, no apretar más.
- Números de métricas (bento): usar `font-variant-numeric: tabular-nums`.

---

## 2. Color

Dos temas con los mismos tokens semánticos. **Oscuro es el default** (`:root`); claro se activa con `:root[data-theme="light"]` o `.theme-light`. El acento lima es idéntico en ambos.

### Acento (ambos temas)

```
--accent:          #B5F23D;   /* verde lima — marca */
--accent-hover:    #C6FF57;   /* hover (más claro) */
--accent-pressed:  #9FD92F;   /* pressed (más oscuro) */
--accent-contrast: #0B0C0B;   /* texto/icono SOBRE lima: siempre oscuro */
--accent-weak:     rgba(181, 242, 61, 0.14); /* relleno translúcido */
--accent-ring:     rgba(181, 242, 61, 0.45); /* focus ring */
```

Regla: el lima nunca lleva texto blanco encima; siempre `--accent-contrast`. El lima es un acento, no un color de fondo de áreas grandes.

### Tema oscuro (default)

```
--bg:            #0B0C0B;   /* lienzo base (negro con matiz verde neutro) */
--surface-1:     #121413;   /* tarjetas, lista */
--surface-2:     #191C1A;   /* fila seleccionada, hover, burbujas entrantes */
--surface-3:     #22251F;   /* elevado */
--glass:         rgba(255, 255, 255, 0.04);  /* vidrio sutil */
--glass-strong:  rgba(255, 255, 255, 0.07);
--border:        rgba(255, 255, 255, 0.08);
--border-strong: rgba(255, 255, 255, 0.14);
--text-primary:   #F1F4EF;
--text-secondary: #A6ADA3;
--text-muted:     #6B716A;
--overlay:       rgba(0, 0, 0, 0.55);  /* fondo de modales/drawer móvil */
```

### Tema claro

```
--bg:            #F3F5F0;
--surface-1:     #FFFFFF;
--surface-2:     #ECEFE8;
--surface-3:     #E3E7DD;
--glass:         rgba(13, 15, 13, 0.03);
--glass-strong:  rgba(13, 15, 13, 0.05);
--border:        rgba(13, 15, 13, 0.10);
--border-strong: rgba(13, 15, 13, 0.16);
--text-primary:   #12140F;
--text-secondary: #51564D;
--text-muted:     #878C80;
--overlay:       rgba(13, 15, 13, 0.35);
```

### Estados semánticos de entrega/feedback (independientes de los 6 estados del inbox)

```
--success: #3FB950;   /* entregado/leído OK */
--warning: #F5B944;   /* ámbar — atención */
--danger:  #E5484D;   /* envío fallido, destructivo */
--info:    #56C2F0;   /* cian — informativo */
```

Ninguno es morado ni terracota. El ámbar es amarillo-dorado, no naranja tierra.

### Transparencias (glass)

Uso sutil, solo en capas superpuestas: header del hilo, composer, badges, overlay del panel bento.

```
background: var(--glass);
backdrop-filter: blur(14px) saturate(120%);
border: 1px solid var(--border);
```

No aplicar blur a listas largas ni a burbujas (coste de render); reservarlo a barras fijas y tarjetas destacadas.

---

## 3. Espaciado, radios y elevación

Escala base **4px**:

```
--space-1: 4px;   --space-2: 8px;   --space-3: 12px;  --space-4: 16px;
--space-5: 24px;  --space-6: 32px;  --space-7: 48px;  --space-8: 64px;
```

Radios **moderados** (tope 16px en contenedores; la píldora solo para badges/toggles pequeños):

```
--radius-sm: 6px;    /* inputs, botones chicos, chips */
--radius-md: 10px;   /* botones, burbujas, campos */
--radius-lg: 14px;   /* tarjetas, paneles */
--radius-xl: 16px;   /* tarjeta bento grande (máximo) */
--radius-pill: 999px;/* SOLO badges de estado, unread, toggle */
```

Elevación (sombra discreta; en oscuro casi imperceptible, el relieve lo da la superficie):

```
--shadow-1: 0 1px 2px rgba(0,0,0,0.30);
--shadow-2: 0 6px 20px rgba(0,0,0,0.35);
```

- Gutter entre tarjetas bento: `--space-4` (16px).
- Padding interno de tarjeta: `--space-5` (24px) desktop, `--space-4` móvil.

---

## 4. Botones

Altura: 40px desktop, 44px móvil (área táctil). Radio `--radius-md`. Padding horizontal `--space-4`. Peso 600, tamaño 14–15. Transición 120ms.

| Variante | Fondo | Texto | Borde | Hover / Pressed |
| --- | --- | --- | --- | --- |
| **Primario** | `--accent` | `--accent-contrast` | — | `--accent-hover` / `--accent-pressed` |
| **Secundario** | `--surface-2` | `--text-primary` | `--border-strong` | fondo `--surface-3` |
| **Fantasma** | transparente | `--text-secondary` | — | fondo `--glass`, texto `--text-primary` |
| **Destructivo** | transparente | `--danger` | `1px --danger` | fondo `rgba(229,72,77,0.12)` |
| **Icono** | transparente | `--text-secondary` | — | fondo `--glass`, 36×36, radio `--radius-sm` |

- **Focus visible** (todas): `box-shadow: 0 0 0 3px var(--accent-ring)` + borde `--accent`.
- **Deshabilitado:** opacidad 0.45, sin hover, cursor `not-allowed`.
- **Cargando:** spinner que hereda el color del texto; mantener el ancho (sin saltos).
- El **botón de enviar** del composer es primario, cuadrado-redondeado 40×40 (`--radius-md`), ícono de avión; se deshabilita si el campo está vacío.

---

## 5. Lista de conversaciones

Columna izquierda. Ancho **360px** (fijo) en desktop; a pantalla completa en móvil.

- **Barra superior de la lista** (glass, fija): título "Conversaciones", buscador (input `--surface-2`, radio `--radius-md`, ícono lupa `--text-muted`), filtro por estado (chips).
- **Fila de conversación** — alto 72px, padding `--space-3 --space-4`, separador `1px --border`:
  - Avatar circular 40px (inicial sobre `--surface-3` si no hay imagen).
  - **Línea 1:** nombre (Body-strong) a la izquierda · hora del último mensaje (Caption, `--text-muted`) a la derecha.
  - **Línea 2:** último mensaje (Small, `--text-secondary`, truncado a 1 línea con `…`) · a la derecha, el **punto de estado** (ver §8) y, si hay no leídos, el **badge unread** (píldora lima, número en `--accent-contrast`, mín. 20px).
  - Prefijo del último mensaje según emisor: `Tú:` (humano), `IA:` (bot) antes del texto saliente.
- **Estados de fila:**
  - Hover: fondo `--glass`.
  - **Seleccionada:** fondo `--surface-2` + **barra lateral izquierda 3px** `--accent` (no usar fondo lima).
  - No leída: nombre y texto en `--text-primary`, badge unread visible.
- **Vacío:** ilustración mínima + "Aún no hay conversaciones. Aparecerán aquí cuando un contacto escriba."
- **Carga:** skeleton de 6–8 filas (barras `--surface-2` animadas).
- Orden: `last_message_at DESC`. Paginación por scroll (límite duro server-side).

---

## 6. Hilo de conversación

Columna central/derecha, ancho flexible. Fondo `--bg` con un patrón de puntos muy tenue opcional (`--text-muted` al 3%).

- **Header del hilo** (glass, fijo arriba): avatar + nombre (H1) + teléfono (Caption, `--text-muted`) · **badge de estado** (§8) · **toggle IA/Humano** (ver abajo) · menú de acciones (icono ⋯: pausar, cerrar, ver contacto).
- **Toggle IA:** interruptor tipo switch. Encendido = pista lima (`--accent`), apagado = `--surface-3`. Etiqueta a la izquierda: "IA activa" / "IA en pausa". Cambio con UI optimista; revierte si falla.
- **Burbujas de mensaje** (máx. ancho 72% del área, radio `--radius-md`, padding `--space-3 --space-4`, gap vertical `--space-2`):

| Emisor | Alineación | Fondo | Texto | Etiqueta |
| --- | --- | --- | --- | --- |
| Contacto (entrante) | izquierda | `--surface-2` | `--text-primary` | — |
| IA (saliente) | derecha | `--accent-weak` + borde `rgba(181,242,61,0.25)` | `--text-primary` | chip "IA" (Caption, lima) |
| Humano (saliente) | derecha | `--surface-3` | `--text-primary` | chip con nombre del agente |
| Sistema | centrado | transparente | `--text-muted`, Caption | texto centrado, sin burbuja |

- **Metadatos bajo la burbuja saliente** (Caption, `--text-muted`): hora + ícono de estado de entrega:
  - queued → reloj · sent → ✓ · delivered → ✓✓ · read → ✓✓ en `--accent` · failed → ✕ en `--danger` + "Reintentar".
- Separadores de fecha centrados (chip `--surface-2`, Caption): "Hoy", "Ayer", fecha.
- Auto-scroll al último mensaje; mensajes nuevos entran por Realtime con un fade-in de 150ms.
- **Vacío:** "Sin mensajes todavía". **Carga:** skeleton de burbujas alternadas.

---

## 7. Cuadro de respuesta (composer)

Barra inferior fija (glass, borde superior `--border`), padding `--space-3 --space-4`.

- **Campo:** textarea auto-expandible (1 a 6 líneas), fondo `--surface-2`, radio `--radius-md`, borde `--border` → `--accent` en foco. Placeholder "Escribe un mensaje…".
- A la izquierda: botón icono de adjuntar (📎). A la derecha: botón **Enviar** (primario, 40×40).
- Teclado: **Enter** envía, **Shift+Enter** salta de línea. Se limpia tras enviar con éxito.
- Contador discreto solo si se acerca a un límite; errores de envío marcan la burbuja en rojo, no bloquean el campo.
- **Variantes según estado** (ver §8): el composer cambia de forma — editable, de solo lectura con aviso, o reemplazado por un botón de plantilla.

---

## 8. Los seis estados del inbox

Cada estado tiene un color propio (ninguno morado ni terracota), un punto en la lista, un badge en el header y un comportamiento del composer/toggle. El **punto** es un círculo de 8px; el **badge** es una píldora (`--radius-pill`) con punto + etiqueta en Caption.

| Estado (enum) | Etiqueta | Color | Punto / Badge | Composer | Toggle IA |
| --- | --- | --- | --- | --- | --- |
| `ai_active` | IA activa | `--accent` #B5F23D | relleno lima | Solo lectura, aviso: "La IA está respondiendo. Toma el control para escribir." | ON |
| `awaiting_reply` | Esperando respuesta | `--info` #56C2F0 | relleno cian | Solo lectura, mismo aviso (la IA respondió y espera al cliente) | ON |
| `handoff_pending` | Pendiente | `--warning` #F5B944 | ámbar **con pulso** | Editable y resaltado; CTA "Tomar conversación" | ON (en silencio) |
| `human_active` | Humano | #4F8EF7 (azul) | relleno azul | Editable (foco por defecto) + chip del agente | OFF |
| `paused` | Pausado | `--text-muted` | gris hueco (solo borde) | Deshabilitado, aviso "Conversación pausada". Acción "Reanudar". | OFF |
| `closed` | Cerrado | `#5C625B` (gris atenuado) | gris atenuado, fila al 70% opacidad | Deshabilitado; CTA "Reabrir" | OFF |

Notas:
- `handoff_pending` es el único con **animación** (pulso suave del punto, 1.6s) para captar atención; además, badge con fondo `rgba(245,185,68,0.14)`.
- El color del estado se usa en el punto/badge, **no** como fondo de la fila ni de la burbuja.
- La ventana 24h de Meta es un guardrail **aparte** del estado: cuando esté fuera de ventana (fase posterior), el composer de un estado editable se reemplaza por el bloque "Fuera de la ventana de 24h — envía una plantilla aprobada" con botón de plantillas. Documentado aquí para que el componente del composer contemple la variante.

---

## 9. Layout y tarjetas bento

### Escritorio (≥1024px)

- **Dos paneles:** Lista 360px (fija) + Hilo (flexible). Opcional tercer panel derecho de 320px (datos del contacto / CRM) que se abre y cierra.
- El panel derecho y las pantallas de resumen usan **bento**: rejilla de 12 columnas, gutter 16px, tarjetas de tamaños distintos que combinan `--surface-1` con una tarjeta destacada en `--glass-strong`:
  - `1×1` métrica simple (p. ej. "Conversaciones abiertas").
  - `2×1` lista corta (últimos handoffs).
  - `2×2` tarjeta destacada (actividad / gráfico) con tratamiento glass y acento lima en la cifra principal.
- Radios de tarjeta `--radius-lg`/`--radius-xl`; nunca mayores. Borde `--border`, sombra `--shadow-1`.

### Móvil (<768px)

- **Un panel a la vez (navegación por pila):**
  1. Lista a pantalla completa (barra de búsqueda arriba, filtros en scroll horizontal de chips).
  2. Al tocar una conversación → el hilo ocupa toda la pantalla con **header con botón atrás** (←), nombre, badge de estado y menú ⋯ (el toggle IA y acciones pasan al menú para ahorrar ancho).
  3. Composer anclado abajo respetando `env(safe-area-inset-bottom)`.
- El panel de datos/bento se abre como **drawer** inferior sobre `--overlay`, con las mismas tarjetas apiladas a 1 columna.
- Objetivos táctiles ≥44px; filas de lista a 76px; tipografía body mínima 15px (sin reducir).

### Tablet (768–1023px)

- Lista reducida a 300px + hilo; sin tercer panel (se abre como drawer).

---

## 10. Movimiento y accesibilidad

- Transiciones 120–180ms, `ease-out`. Entrada de mensajes: fade + 4px de desplazamiento. Respetar `prefers-reduced-motion` (desactivar pulso y fades).
- Contraste: texto primario ≥ 7:1; lima sobre fondo oscuro para texto es brillante (válido), pero el lima **nunca** se usa como texto pequeño sobre claro — en claro va como relleno con texto oscuro.
- Focus siempre visible (ring lima). Estados nunca se comunican solo por color: siempre punto **+** etiqueta de texto.
- Íconos con `aria-label`; el toggle IA y el estado se anuncian a lectores de pantalla.
