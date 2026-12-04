# CLAUDE.md
## Meetware POS — Contexto del Proyecto

---

## ¿Qué es esto?

Meetware es un sistema de punto de venta (POS) de escritorio diseñado exclusivamente para carnicerías mexicanas. Resuelve el problema que ningún POS genérico resuelve bien: el manejo de inventario de carne — compras de piezas enteras (medias reses, cuartos), transformación en cortes, ventas por kilogramo, control de mermas y reportes de qué cortes generan más dinero.

La app corre localmente en Windows (desde Windows 7), sin internet, sin mensualidades. La base de datos es SQLite — todo vive en la computadora del negocio. El usuario principal es el dueño de una carnicería familiar con 1-4 empleados que actualmente usa Microsip o papel.

---

## Stack

| Capa | Tecnología |
|---|---|
| Desktop | Electron 22.x (Windows 7+) |
| UI | React 18 + Tailwind CSS |
| Base de datos | SQLite via `better-sqlite3` |
| Estado | Zustand |
| Básculas | `serialport` (RS-232 / USB-Serial) |
| Impresión | `electron-pos-printer` (ESC/POS) |
| Gráficas | `recharts` |
| Build | `electron-builder` → instalador `.exe` |

---

## Comandos Clave

```bash
# Instalar dependencias
npm install
npx electron-rebuild   # recompila módulos nativos (serialport, better-sqlite3)

# Desarrollo
npm run dev            # inicia Vite + Electron en modo desarrollo

# Tests
npm test               # servicios de Electron (node:test) con el Node de Electron — tests/*.test.js
npm run test:e2e       # vite build + Playwright sobre la app real con BD temporal (scripts/e2e.js)

# Build
npm run build          # genera dist/ con instalador .exe para Windows

# Migraciones de BD
npm run db:migrate     # aplica migraciones pendientes de electron/db/migrations/

# Sucursales
npm run relay:local    # relevo de sucursales en http://localhost:8787 (sin Cloudflare); instalar el real: relay/README.md
```

---

## Estructura del Proyecto

```
meetware/
├── electron/
│   ├── main.js          — proceso principal, ventana, IPC handlers
│   ├── preload.js       — API segura expuesta al renderer
│   ├── db/
│   │   ├── migrations/  — archivos .sql versionados (001_, 002_, 003_...); migrate.js los aplica
│   │   └── database.js  — conexión SQLite
│   └── services/
│       ├── inventory.js — kardex (applyMovement), existencias, alertas, ajustes, mermas
│       ├── sales.js     — órdenes pendientes, cobro, cancelación con motivo
│       ├── roles.js / access.js — puestos, qué abre cada uno y permisos de cada llamada IPC
│       ├── printQueue.js — fila de impresión de las órdenes de las tablas, por caja
│       ├── purchases.js — entradas capturadas a mano y costo promedio
│       ├── cashSession.js / registers.js — cajas, apertura con PIN, cierre por forma de pago
│       ├── priceLists.js — listas de precios, precio por lista, claves (principal + alternas)
│       ├── microsipImport.js + microsip/fdbReader.js — importa catálogo de Microsip (.FDB, Firebird 2.x) sin servidor
│       ├── reports.js, customers.js, products.js, usersService.js, settingsService.js
│       ├── printer.js   — impresión de tickets HTML (58/80 mm) en ventana oculta
│       ├── branchSync.js — foto de la sucursal, envío al relevo (https de Node), lectura de la matriz
│       └── helpers.js   — fecha local desde SQLite, round3
├── relay/               — relevo de sucursales: Cloudflare Worker (src/core.js lógica, src/worker.js adaptador) + D1 (schema.sql)
├── src/
│   ├── stores/          — Zustand: posStore (caja + carrito), appStore (config + alertas), catalogStore
│   ├── screens/
│   │   ├── Login/       — quién eres → PIN → qué vas a abrir; TablaFrame (tabla dentro de la app)
│   │   ├── POS/         — apertura de caja + pantalla de venta (uso principal)
│   │   ├── Orders/      — órdenes de venta (fecha/hora, folio, referencia)
│   │   ├── Sales/       — ventas de mostrador (cobradas, por día y forma de pago)
│   │   ├── CashClose/   — cierres de caja y reporte en formato ticket
│   │   ├── Inventory/   — existencias, entradas de mercancía, movimientos (kardex)
│   │   ├── Reports/     — ventas, utilidad por corte, mermas
│   │   ├── Branches/    — matriz: ventas, cierres y existencias de cada sucursal (solo admin, menú solo si sync_views)
│   │   ├── Catalog/, Customers/, Settings/
│   ├── components/      — ui.jsx, icons.jsx, PaymentModal, SaleDetail, dialogs (ticket, motivo)
│   └── utils/           — format.js (dinero, fechas, reloj corregido), tickets.js, session.js
├── tests/               — services.test.js
└── scripts/             — run-tests.js, e2e.js, start-electron.js, relay-local.js
```

---

## Conceptos del Dominio

| Término | Significado en este sistema |
|---|---|
| **Corte** | Un producto vendible con precio por kg o por pieza. Ej: "Diezmillo", "Molida especial", "Costilla". |
| **Entrada** | Mercancía que llega, capturada a mano: producto, kilos o piezas y costo opcional (sin costo, conserva el que tenía). |
| **Merma** | Producto que se pierde (echado a perder, recortes). Se registra en Inventario con su motivo. `purchases.waste_kg` solo existe en entradas viejas (despiece). |
| **Caja** | La sesión activa de ventas de un cajero. Se abre al inicio del día y se cierra con el cierre de caja. |
| **Cierre** | Proceso de fin de día: el dueño cuadra el efectivo físico contra las ventas registradas y confirma el cierre del día. |
| **Báscula** | Dispositivo conectado por serial que envía el peso. Si está conectada, el peso se auto-completa en caja. |
| **PIN** | Con él entra cada persona: 4 a 6 números, 6 a 8 el dueño (los anteriores sirven hasta cambiarse). Hash bcrypt. |
| **Puesto** | `users.role`: `admin` (Dueño), `encargado` (registra entradas sin ver costos ni existencias), `cajero` (caja), `secretaria` (pedidos: toma, cobra y hace su corte), `carnicero` (tabla → caja), `carnicero_pedidos` (tabla → pedidos y preparación). Reglas en `services/roles.js`. |

---

## Enfoque Actual

<!-- UPDATE THIS cuando empieces un feature nuevo -->
**Hecho (v0.2.0):** flujo de `punto de venta baltazar.txt` (varias cajas, apertura con PIN, órdenes con referencia, ventas de mostrador, cierre por efectivo/transferencia/tarjeta/crédito con ticket) + inventario automático (kardex, costo por corte, rendimiento aprendido, alertas de stock).

**Hecho (v0.3.0):** claves de artículo (se teclean en caja), listas de precios (general + Mayoreo, Medio mayoreo, Restaurantes...; se elige en caja y se guarda en `sales.price_list_id`), e importador de catálogo de Microsip en Configuración → Datos (idempotente: reconoce por `source_ref` `microsip:<id>`, clave o nombre; no toca existencias ni costos).

**Hecho (v0.4.0):** tablas de carniceros (`stations`, rol `carnicero`): página web `tabla.html` servida en la red local por `electron/server/tablaServer.js` (puerto `tablas_port`, 4500); cada tabla manda órdenes solo a su caja asignada (`sales.register_id`, `station_id`, `prepared_by`); la caja las ve en "Por cobrar" (`OrderQueue.jsx`). Cajas `mostrador` o `pedidos` (pedidos exigen domicilio/recoger + contacto). Solo admin cambia catálogo, precios, importación y configuración: `admin()` en `main.js` + `AdminSessions` (PIN, 10 min por ventana).

**Hecho (v0.5.0):** pedidos por web y preparación (migración 006). La cajera de una caja `pedidos` levanta pedidos desde `tabla.html` con teléfono y hora de entrega (en mostrador no puede). Las tablas son `despacho` o `preparacion` (`stations.kind`). La de preparación (`src/tabla/Preparacion.jsx`, rutas `/api/tabla/prep*`) muestra los pedidos por preparar en orden de entrega, los marca como hechos con el peso real (`sales.prep_status` `pendiente`/`listo`, `ready_at`, `ready_by`; se puede deshacer) e imprime la comanda sin precios (`services/comanda.js`, impresora `comanda_printer`, vacío = la de tickets).

**Hecho (v0.6.0):** sucursales remotas, solo de ida (migración 007, `services/branchSync.js`, `relay/`). Decidido en nov 2026 contra VPN (Tailscale pide Win10+, ZeroTier dejó Win7 en la 1.8). Cada sucursal arma una foto (`buildSnapshot`, `version: 1`): ventas de los últimos 31 días por forma de pago (`reports.dailyBreakdown`), cajas abiertas, cierres con esperado/declarado/diferencia y existencias con alertas. La sube con `PUT /v1/snapshot` a un relevo Cloudflare Workers + D1 cada 5 min (`startSchedule`) y al cerrar caja (`pushSoon` en `cash:close`). Es una foto completa, no una cola: si no hubo internet, el siguiente envío lleva todo. Usa `https` de Node con su propio TLS (sirve en Win7 y detrás de CGNAT). La matriz guarda la `ADMIN_KEY` del relevo, da de alta sucursales (clave `mws_…` que se muestra una vez, guardada en el relevo como SHA-256) y las ve en el menú **Sucursales** (`src/screens/Branches/`, solo admin; aparece si `sync_views`). Configuración → Sucursales. Instalar el relevo: `relay/README.md`.

**Hecho (nov 2026, sin versión todavía):**
- Entradas a mano. Se quitó el desglose por canal y el rendimiento aprendido (el dueño lo quiere estudiar antes de retomarlo).
- Puestos y acceso (migración 008): persona → PIN → qué abrir; si solo hay una opción, se abre sola. Permisos en el proceso principal (`access.js`): lo que no está en la lista del puesto es solo del dueño. Solo quien abrió la caja (o el dueño) la usa, la cierra o cancela sus ventas.
- Impresión automática (migración 009): toda orden o pedido de una tabla guarda su `print_jobs` en la misma transacción y sale en la impresora de su caja (`registers.printer_name`; vacía = la general). Cinco intentos, uno cada 10 s. Si falla, la caja muestra "Imprimir de nuevo". Si el programa se cierra a media impresión, avisa y no la repite sola. Lo ya cobrado o cancelado se omite. Los tickets de venta y las comandas usan la misma impresora (las comandas, `comanda_printer` si está configurada).
- Crédito: solo lo autoriza el dueño (`customers.credit_allowed`; límite 0 = sin límite). Cajera y secretaria no ven costos y solo ven sus ventas y las órdenes de su tipo de caja (`access.salesViewer`, `saleFor`).
- Teclado: `utils/shortcuts.js` (un solo escucha) y `components/Kbd.jsx` (la tecla en el botón; no sale en pantallas táctiles). F2 buscar o nuevo, F4 acción principal (cobrar, mandar, guardar), F6 siguiente orden, F7 cierre, F8 guardar orden (en tablas, datos del cliente), F9 órdenes o imprimir, Ctrl+1–9 menú. En el cobro: F5–F8 forma de pago, F9 exacto, Enter cobrar. Cerrar la caja se confirma con clic.
- Tablas: el buscador queda listo al abrir, tras cada corte y tras cada orden. Clave → Enter → peso → Enter → F4. Sin la caja destino abierta no se mandan órdenes ni pedidos (`createStationOrder` lo rechaza; `/api/tabla/me` manda `register_open`) y la orden a medias se conserva.
- Entradas: `ProductPicker` busca por nombre o clave. `utils/search.js` se usa también en caja y tablas (sin acentos, clave exacta primero; con Enter no elige si hay duda).

**Hecho (dic 2026, sin versión todavía):** varias computadoras por sucursal (migración 010). Una **principal** guarda la base; las **terminales** no usan la suya: guardan `terminal.json` (dirección, puerto, clave) en su carpeta de datos y cada canal IPC lo mandan a la principal (`/api/terminal/s` → `/call`, `electron/server/terminalApi.js`), que lo atiende con los mismos `handlers` y permisos que sus ventanas, con llave `t<terminal>:<arranque>:<ventana>`. Se conectan una vez con un código de 6 números (Configuración → Computadoras; `services/terminals.js`, la clave se guarda como SHA-256) y encuentran a la principal por UDP 4501 (`server/discovery.js`, por `lan_id`; si cambia de IP la vuelven a buscar). Mismo servidor y puerto que las tablas (`lan_enabled` y/o `tablas_enabled`). Cada caja dice qué computadora imprime sus órdenes (`registers.print_terminal_id`, NULL = principal); la terminal pide sus trabajos cada 2 s (`/print/claim`, `/print/done`) y la principal arma el HTML. `print_jobs` ahora tiene `kind` (`orden`/`comanda`) y `next_try_ms`. Tickets de cobro y reimpresiones salen en la impresora de la computadora donde se pulsa. Respaldo e importación de Microsip solo en la principal (`LOCAL_ONLY`). Sin conexión: aviso rojo (`NetBanner`) con opciones de dirección y de desconectar (PIN admin de la base propia). Falta probar en Windows 7 real (firewall pedirá permiso para TCP 4500 y UDP 4501).

**Hecho (dic 2026, sin versión todavía):** uso fijo de una computadora (Jira SCRUM-44, SCRUM-45). Los carniceros ya no salen en "¿quién eres?" de la app (`auth:users` los quita; el dueño vio que en Windows se trababa al entrar con uno, causa sin confirmar). Configuración → Computadoras → "Uso fijo": `uso-fijo.json` en la carpeta de datos de cada computadora (`services/fixedUse.js`; en pruebas, junto a `MEETWARE_DB_PATH`). **Tabla**: la app abre `tabla.html#fijo=<id>` en pantalla completa y la tabla muestra solo esa (sin la app de por medio). **Caja**: "¿quién atiende hoy?" solo con los puestos que abren esa caja y abre esa caja directo. Al ponerlo, el dueño sale de la ventana; se quita con su PIN (`fixedUse:clear` → `auth:checkAdminPin`, 5 intentos por minuto). Opción de abrir al prender Windows (`setLoginItemSettings`, solo empaquetada). Canales `fixedUse:*` en `LOCAL_ONLY` y como `local` en la terminal.

**Siguiente (pedido por el dueño, 30 nov 2026):** 3 sucursales en lugares distintos, cada una con internet y su POS; la matriz también vende.
2. Primer arranque en la principal de la matriz: registrar sucursales, matriz y empleados. Las sucursales se conectan con un código corto, no con claves largas, y reciben empleados, productos y precios (iguales en todas, solo se cambian en la matriz).
3. Envíos de la matriz (los registra el encargado o el dueño) con fecha, hora, kilos o piezas y quién los mandó. Entran solos y una sola vez. Botón "Llegó diferente": avisa al dueño, no cambia el inventario.
4. Merma: el carnicero avisa y la aprueba el dueño o el encargado (hoy solo la registra el dueño). Conteos: cuenta el encargado u otra persona de confianza y el dueño aprueba los ajustes. Conteo completo el día que se revisa cada sucursal (los rápidos son opcionales), sin ver lo esperado. Diferencia en kilos y pesos por sucursal y fecha. El objetivo es detectar robos dentro de la sucursal. Hoy cajera y secretaria ven existencias al vender: ocultarlas al hacer esto (la API de tablas también las manda).
5. El dueño usa otra computadora y el celular (solo consulta) por internet, sin depender de que la matriz esté prendida. Ve cortes de caja, inventario, envíos y faltantes.

**Pendiente:** importar clientes/saldos y existencias desde la base principal de Microsip (la `_EXP` solo trae catálogo), báscula serial (`serialport` no instalado; `scale:weight` ya se escucha en caja), respaldo automático al cerrar caja.

## Trampas conocidas

- **Hora:** Electron 22 trae tzdata 2022e y cree que México tiene horario de verano (se adelanta 1 h de abril a octubre). La hora de pared sale de SQLite (`helpers.localDate/localDateTime`) y en el renderer de `now()` en `src/utils/format.js`, nunca de `new Date()` ni `toISOString()`.
- **Inventario:** nunca escribir `products.stock` directo; siempre `inventory.applyMovement()` dentro de la transacción del servicio.
- **Tests:** `better-sqlite3` está compilado para Electron; `npm test` corre con `ELECTRON_RUN_AS_NODE=1`. `node:test` de Node 16 no tiene `beforeEach`.
- **Permisos:** un canal IPC nuevo queda solo para el dueño hasta agregarlo en `access.js`. En `main.js`, toma a la persona de `me(event)`, nunca del `user_id` que mande la pantalla. `cash.open` solo omite el PIN con su segundo parámetro (`{ authenticated: true }`), que la pantalla no puede mandar.
- **Atajos:** no agregues `keydown` sueltos; usa `useShortcuts` (o `keys` en `Modal`). Con un cuadro abierto solo responde ese cuadro. Si un Enter abre otro cuadro, usa `e.preventDefault()` para que el mismo Enter no lo confirme. Para capturar cantidades usa `useNumberPad`: el primer número reemplaza el valor anterior. Evita F10 (menú de Windows), F11 y F12.
- **`dist/` y la app abierta:** la app abierta sirve la tabla desde `dist/`. Si recompilas, reiníciala: una tabla nueva con el servidor anterior puede fallar.
- **Datos del dueño:** los servicios regresan costos. Toda respuesta nueva para empleados debe quitarlos en `main.js` (`access.saleFor`, `hideCosts`), y lo que escriban se limita con una lista de campos (`access.customerData`).
- **Impresión en pruebas:** `MEETWARE_PRINT_DIR` guarda los tickets como HTML en vez de imprimirlos. Windows puede aceptar un trabajo con la impresora apagada o sin papel: en ese caso queda como impreso.
- **Terminales:** un canal IPC nuevo funciona solo en terminales (se reenvía a la principal); si depende de esta computadora (diálogos, archivos, impresoras, ventanas) agrégalo a `LOCAL_ONLY` en `main.js` y a `local` en `serveTerminalIPC`. Lo que regresa debe ser JSON. En pruebas, `MEETWARE_DB_PATH` fuerza modo principal y `MEETWARE_NO_RELAUNCH` evita que se reinicie sola al conectar/desconectar. Las dos computadoras deben tener la misma versión (se avisa si no). Todo entre terminal y principal va cifrado con AES-256-GCM (`electron/net/secureChannel.js`, endpoint único `/api/terminal/s`): la llave es `sha256(clave)`, la clave nunca viaja, cada respuesta lleva el número de su petición y la principal rechaza peticiones repetidas o con más de 15 min de diferencia de reloj. El emparejamiento usa ECDH + el código (que tampoco viaja); queda el riesgo de un impostor activo justo durante esos 10 minutos (podría adivinar el código sin conexión; cerrarlo pide un PAKE o comparar un número en las dos pantallas). `terminals.token_hash` equivale a la llave del canal: quien tenga `meetware.db` podría hacerse pasar por una terminal, pero ese archivo ya trae todos los datos sin cifrar. La respuesta UDP no se cree sola: una dirección nueva se acepta solo si contesta un sobre cifrado (`/ping`). Los marcos (`iframe`) solo cargan de `localhost` o de la principal (`webRequest` en `createWindow`). Las tablets (`tabla.html`) siguen en HTTP sin cifrar.
- **Tabla en la app:** va en un `iframe` (sin preload), recibe su token en `#t=` y avisa con `postMessage('meetware:salir')`. Requiere `frame-src http://localhost:* http:` en el CSP de `index.html` (en una terminal la tabla viene de la IP de la principal).
- **Tailwind:** `INPUT` trae `w-full`; para otro ancho usa `!w-*`.
- **Sucursales:** los ajustes `sync_*` (URL, claves, estado del envío) solo los escribe `branchSync` con `settingsService.savePrivate`. `settings:get` regresa `publicGet()` (sin claves, con `sync_sends`/`sync_views`) y `settings:save` ignora `sync_*`. Electron 22 no trae `fetch`: usa `https` de Node. `relay/src/core.js` es ESM y no usa `Request`/`Response` para que `npm test` lo pruebe. Si cambia la forma de la foto, sube `SNAPSHOT_VERSION` en los dos lados y redespliega el relevo antes de repartir la app. Las horas de la foto son de la sucursal; la edad ("hace 3 min") se mide con el reloj del relevo (`server_now`).
- **iCloud:** el proyecto está en iCloud y `node_modules` puede quedar "dataless" (vite/electron-builder se congelan). Compila con `bash scripts/build-local.sh dist|win`, que trabaja en `$TMPDIR/meetware-build`. `win` deja `release/Meetware-<ver>-win-x64.zip` con `LEEME.txt` (plantilla en `scripts/win/`); baja `better-sqlite3` precompilado para Windows y sin Wine el `.exe` sale con ícono genérico. `asarUnpack: **/*.node` es obligatorio.
- **Skills del proyecto:** `.claude/skills/meetware-run` (correr la app y pruebas), `meetware-build` (zip/instalador y prueba de humo), `meetware-feature` (receta migración → servicio → IPC → pantalla → pruebas).

---

## Patrones de Código a Seguir

- Toda escritura a SQLite va por `ipcMain.handle` en `main.js` — nunca acceso directo a BD desde el renderer.
- Los handlers IPC se nombran `domain:action`: `sale:register`, `products:getAll`, `scale:read`.
- Los stores de Zustand solo tienen estado + setters simples — la lógica de negocio va en los servicios de Electron.
- Tailwind utility classes directamente en JSX — no crear clases CSS custom salvo que sean componentes muy reutilizables.
- Los precios siempre se manejan en centavos (entero) internamente para evitar errores de punto flotante. Se formatean a pesos en la UI.

---

## Comandos Slash Personalizados

```
/nueva-venta     → abre pantalla POS limpia
/cierre          → inicia flujo de cierre de caja
/entrada         → abre formulario de nueva entrada de mercancía
/reporte-hoy     → muestra reporte del día actual
```

---

## Notas de Distribución

- El instalador se genera con `electron-builder` como un `.exe` NSIS para Windows.
- Requiere Windows 7 SP1 con Visual C++ Redistributable 2015-2022 (incluido en el instalador).
- La base de datos SQLite se crea en `%APPDATA%/Meetware/meetware.db` en el primer arranque.
- Para respaldo: copiar `meetware.db` a USB. La app tiene botón de "Exportar respaldo" en Settings.
- Electron fijado en `22.3.27` — **no actualizar** sin verificar compatibilidad con Windows 7.
