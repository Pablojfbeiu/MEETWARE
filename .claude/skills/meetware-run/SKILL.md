---
name: meetware-run
description: Arranca Meetware POS en esta Mac para probarlo (ventana de Electron y página de tablas en el puerto 4500) y verifica que levantó. Úsala cuando pidan "corre la app", "ábrela", "pruébalo en la app", run/start/launch the app, o para confirmar un cambio en la app real en vez de solo en pruebas. También dice cómo correr npm test y el E2E sin tocar los datos del usuario.
---

# Correr Meetware

El proyecto vive en iCloud (`~/Documents`). `npm run dev` y `vite` en la carpeta del proyecto se congelan porque `node_modules` queda "dataless". Por eso la app se corre desde el build `dist/` con el binario de Electron del proyecto.

## Arrancar

1. Si cambió algo en `src/`, `index.html` o `tabla.html` desde el último build, recompila fuera de iCloud:
   ```bash
   bash scripts/build-local.sh dist
   ```
   Tarda unos segundos. Reemplaza `dist/` del proyecto.
2. Revisa que no esté corriendo ya:
   ```bash
   pgrep -fl "Electron.app/Contents/MacOS/Electron \."
   ```
   Si corre y hay que recargar cambios, ciérrala (solo una pestaña que tú abriste; si la abrió el usuario, pídele que la cierre).
3. Arráncala en una pestaña del panel Terminal (`run_in_terminal`, título "Meetware") para que el usuario la vea y la pueda detener:
   ```bash
   MEETWARE_LOAD_DIST=1 ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .
   ```
4. Verifica. El primer arranque tarda 10-20 s mientras iCloud baja archivos.
   - `read_terminal` con espera: debe salir `[DB] Sin migraciones pendientes` o `[DB] Migración aplicada: ...`.
   - `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:4500/tabla.html` → `200`.

## Datos

- La base del usuario está en `~/Library/Application Support/meetware/meetware.db` (ahí está su catálogo importado de Microsip). No la borres ni la uses para pruebas automáticas.
- Para una prueba con base desechable y sin chocar con el puerto de la app abierta:
  ```bash
  MEETWARE_DB_PATH=/ruta/temporal/test.db MEETWARE_TABLAS_PORT=4599 MEETWARE_LOAD_DIST=1 ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .
  ```
- Admin inicial: PIN `1234` (seed de la migración 001).

## Pruebas

- Unitarias de servicios: `npm test` (corre con el Node de Electron, `ELECTRON_RUN_AS_NODE=1`, porque `better-sqlite3` está compilado para Electron).
- E2E con Playwright sobre la app real y base temporal:
  ```bash
  bash scripts/build-local.sh dist && node scripts/e2e.js
  ```
  `npm run test:e2e` hace `vite build` en el proyecto y se congela por iCloud: no lo uses aquí.

## Problemas conocidos

- Ventana en blanco o "Cannot find module": falta `dist/`; corre `bash scripts/build-local.sh dist`.
- Error de `better_sqlite3.node` con otra versión de módulo: el binario del proyecto se cambió por el de Windows. Recupera el de Mac con `npx electron-rebuild` (o `prebuild-install --runtime electron --target 22.3.27 --platform darwin --arch arm64` dentro de `node_modules/better-sqlite3`).
- Puerto 4500 ocupado: otra instancia sigue abierta, o usa `MEETWARE_TABLAS_PORT`.
- La hora sale 1 h adelantada en algún lado: ver "Trampas conocidas → Hora" en CLAUDE.md.
