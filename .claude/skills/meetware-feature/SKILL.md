---
name: meetware-feature
description: Receta para agregar o cambiar una función de Meetware de punta a punta (migración SQLite, servicio de Electron, IPC, preload, pantalla React, tabla web, pruebas y documentación) siguiendo las reglas del proyecto. Úsala al construir cualquier cosa que toque base de datos y UI, por ejemplo pedidos web, comandas de carniceros, báscula, reportes, permisos, respaldos o sucursales.
---

# Función nueva en Meetware

Recorre las capas en este orden. Cada paso dice dónde va el código y la regla que no se puede romper. Lee primero CLAUDE.md ("Trampas conocidas" y "Patrones de código").

## 1. Migración

- Archivo nuevo `electron/db/migrations/00N_descripcion.sql`, con el número siguiente al último. Nunca edites una migración ya aplicada: la base del usuario ya la tiene.
- `migrate.js` corre cada archivo en una transacción con `foreign_keys = OFF` y revisa `foreign_key_check` al final.
- Columna simple: `ALTER TABLE x ADD COLUMN ...`.
- Cambiar un `CHECK` o una restricción: reconstruye la tabla (`CREATE TABLE x_new`, `INSERT INTO x_new SELECT ...`, `DROP TABLE x`, `ALTER TABLE x_new RENAME TO x`) y vuelve a crear sus índices. Ejemplo: `005_tablas_pedidos_roles.sql`.
- Fechas por defecto: `datetime('now', 'localtime')`.
- Ajustes nuevos: `INSERT OR IGNORE INTO settings (key, value) VALUES (...)`.

## 2. Servicio (`electron/services/<dominio>.js`)

- Funciones que reciben datos simples, validan y lanzan `Error` con un mensaje en español que se muestra tal cual al usuario.
- Toda escritura de varios pasos dentro de `db.transaction(...)`.
- Dinero en centavos enteros (`*_cents`). Kilos con `round3` de `helpers.js`.
- Existencias: nunca `UPDATE products SET stock`. Siempre `inventory.applyMovement(db, { product_id, quantity, type, ref_type, ref_id, reason, user_id })` dentro de la misma transacción.
- Hora de pared: `helpers.localDate()` / `helpers.localDateTime()` (SQLite). Nunca `new Date()` ni `toISOString()`: Electron 22 adelanta 1 h en México.
- Ventas: si agregas campos, revisa los `JOIN` de `getAll`/`getById` en `sales.js` y el ticket en `src/utils/tickets.js`.

## 3. IPC (`electron/main.js`) y preload (`electron/preload.js`)

- Nombre `dominio:accion`: `ipcMain.handle('pedidos:getPending', (_, opts) => pedidos.getPending(opts))`.
- Si cambia catálogo, precios, configuración, usuarios, cajas o tablas, envuélvelo en `admin(...)` (exige el PIN de admin desbloqueado, 10 min por ventana).
- En preload: `getPendingPedidos: (opts) => invoke('pedidos:getPending', opts)`. `invoke` ya limpia el prefijo "Error invoking remote method".

## 4. Pantalla (`src/screens/<Area>/`)

- Componentes de `src/components/ui.jsx` (`INPUT`, `BTN_PRIMARY`, `BTN_SECONDARY`, `Modal`, `Field`, `MoneyInput`, `Empty`, `Kpi`, `Tabs`...). Tailwind directo en el JSX, con la paleta oscura existente (fondo `#1A1A1A`, acento `#C0392B`).
- `INPUT` trae `w-full`: para otro ancho usa `!w-*`.
- Dinero con `fmt()`, kilos con `fmtKg()`, fechas con `fmtDateTime()` / `now()` de `src/utils/format.js`.
- Pantallas o botones de admin: `AdminGate` e `isAdminError` de `src/components/AdminGate.jsx`.
- Zustand solo guarda estado y setters; la lógica va en el servicio.
- Si la pantalla nueva va en el menú, agrégala a `NAV` y `SCREENS` en `src/App.jsx`.

## 5. Web para celular o tablet (tabla de carniceros y pedidos)

- Página: `tabla.html` + `src/tabla/`. No tiene preload: habla por HTTP JSON con `electron/server/tablaServer.js` bajo `/api/tabla/*`, con token de sesión (12 h) y bloqueo de 1 min tras 5 PIN fallidos.
- Endpoints nuevos: en `tablaServer.js`, validando el token y llamando al servicio (no SQL directo).
- Para una página web nueva, agrégala en `rollupOptions.input` de `vite.config.js` y en la lista blanca de archivos que sirve `tablaServer.js`.

## 6. Pruebas

- `tests/services.test.js`: usa el `test(name, fn)` del archivo, que llama `freshDB()` antes de cada prueba (el `node:test` de Node 16 no tiene `beforeEach`). Cubre el caso feliz y los errores con mensaje.
- Corre `npm test`.
- Flujos de pantalla: agrega pasos a `scripts/e2e.js` y corre `bash scripts/build-local.sh dist && node scripts/e2e.js`.
- Revisa en la app real con la skill `meetware-run`.

## 7. Documentación

- CLAUDE.md: mueve la función a "Hecho (vX.Y)" y actualiza "Siguiente", "Pendiente" o "Trampas conocidas".
- Si cambia algo que ve el usuario, actualiza la guía publicada (artifact "Guía de Meetware", https://claude.ai/artifact/7XtCME2BC3xWTfbYCFNuXU). Léela antes con `Artifact` `action: "read"`.
