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
│       ├── inventory.js — kardex (applyMovement), existencias, alertas, ajustes, mermas, rendimiento
│       ├── sales.js     — órdenes pendientes, cobro, cancelación con motivo
│       ├── purchases.js — entradas: reparto de costo por corte y costo promedio
│       ├── cashSession.js / registers.js — cajas, apertura con PIN, cierre por forma de pago
│       ├── priceLists.js — listas de precios, precio por lista, claves (principal + alternas)
│       ├── microsipImport.js + microsip/fdbReader.js — importa catálogo de Microsip (.FDB, Firebird 2.x) sin servidor
│       ├── reports.js, customers.js, products.js, usersService.js, settingsService.js
│       ├── printer.js   — impresión de tickets HTML (58/80 mm) en ventana oculta
│       └── helpers.js   — fecha local desde SQLite, round3
├── src/
│   ├── stores/          — Zustand: posStore (caja + carrito), appStore (config + alertas), catalogStore
│   ├── screens/
│   │   ├── POS/         — apertura de caja + pantalla de venta (uso principal)
│   │   ├── Orders/      — órdenes de venta (fecha/hora, folio, referencia)
│   │   ├── Sales/       — ventas de mostrador (cobradas, por día y forma de pago)
│   │   ├── CashClose/   — cierres de caja y reporte en formato ticket
│   │   ├── Inventory/   — existencias, entradas de mercancía, movimientos (kardex)
│   │   ├── Reports/     — ventas, utilidad por corte, mermas
│   │   ├── Catalog/, Customers/, Settings/
│   ├── components/      — ui.jsx, icons.jsx, PaymentModal, SaleDetail, dialogs (ticket, motivo)
│   └── utils/           — format.js (dinero, fechas, reloj corregido), tickets.js, session.js
├── tests/               — services.test.js
└── scripts/             — run-tests.js, e2e.js, start-electron.js
```

---

## Conceptos del Dominio

| Término | Significado en este sistema |
|---|---|
| **Corte** | Un producto vendible con precio por kg o por pieza. Ej: "Diezmillo", "Molida especial", "Costilla". |
| **Entrada** | Compra de una pieza de carne (media res, cuarto, etc.) que se desglosa en cortes y actualiza el inventario. |
| **Merma** | Peso perdido en la transformación de una pieza en cortes (hueso, grasa, recortes). Se registra en `purchase_items.waste_kg`. |
| **Caja** | La sesión activa de ventas de un cajero. Se abre al inicio del día y se cierra con el cierre de caja. |
| **Cierre** | Proceso de fin de día: el dueño cuadra el efectivo físico contra las ventas registradas y confirma el cierre del día. |
| **Báscula** | Dispositivo conectado por serial que envía el peso. Si está conectada, el peso se auto-completa en caja. |
| **PIN** | Contraseña de 4 dígitos para autenticar cajeros. Guardada como hash bcrypt. |

---

## Enfoque Actual

<!-- UPDATE THIS cuando empieces un feature nuevo -->
**Hecho (v0.2.0):** flujo de `punto de venta baltazar.txt` (varias cajas, apertura con PIN, órdenes con referencia, ventas de mostrador, cierre por efectivo/transferencia/tarjeta/crédito con ticket) + inventario automático (kardex, costo por corte, rendimiento aprendido, alertas de stock).

**Hecho (v0.3.0):** claves de artículo (se teclean en caja), listas de precios (general + Mayoreo, Medio mayoreo, Restaurantes...; se elige en caja y se guarda en `sales.price_list_id`), e importador de catálogo de Microsip en Configuración → Datos (idempotente: reconoce por `source_ref` `microsip:<id>`, clave o nombre; no toca existencias ni costos).

**Hecho (v0.4.0):** tablas de carniceros (`stations`, rol `carnicero`): página web `tabla.html` servida en la red local por `electron/server/tablaServer.js` (puerto `tablas_port`, 4500); cada tabla manda órdenes solo a su caja asignada (`sales.register_id`, `station_id`, `prepared_by`); la caja las ve en "Por cobrar" (`OrderQueue.jsx`). Cajas `mostrador` o `pedidos` (pedidos exigen domicilio/recoger + contacto). Solo admin cambia catálogo, precios, importación y configuración: `admin()` en `main.js` + `AdminSessions` (PIN, 10 min por ventana).

**Siguiente (pedido por el dueño, oct 2026):**
1. Cajera de pedidos toma pedidos por web (celular/tablet) igual que la tabla del carnicero, con datos de contacto.
2. Carniceros de pedidos: pantalla web con los pedidos que faltan por preparar, marcarlos como hechos e imprimir su ticket/comanda.
3. Admin ve las sucursales extra de forma remota (requiere internet o VPN: hoy todo es local; decidir sincronización vs. acceso remoto antes de construir).

**Pendiente:** importar clientes/saldos y existencias desde la base principal de Microsip (la `_EXP` solo trae catálogo), báscula serial (`serialport` no instalado; `scale:weight` ya se escucha en caja), permisos por rol (cajero vs admin), respaldo automático al cerrar caja.

## Trampas conocidas

- **Hora:** Electron 22 trae tzdata 2022e y cree que México tiene horario de verano (se adelanta 1 h de abril a octubre). La hora de pared sale de SQLite (`helpers.localDate/localDateTime`) y en el renderer de `now()` en `src/utils/format.js`, nunca de `new Date()` ni `toISOString()`.
- **Inventario:** nunca escribir `products.stock` directo; siempre `inventory.applyMovement()` dentro de la transacción del servicio.
- **Tests:** `better-sqlite3` está compilado para Electron; `npm test` corre con `ELECTRON_RUN_AS_NODE=1`. `node:test` de Node 16 no tiene `beforeEach`.
- **Tailwind:** `INPUT` trae `w-full`; para otro ancho usa `!w-*`.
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
