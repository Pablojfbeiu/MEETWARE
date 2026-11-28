---
name: meetware-build
description: Genera el zip portable de Windows x64 de Meetware (o el instalador) desde esta Mac, o recompila dist/. Úsala cuando pidan "haz el zip", "build para Windows", "instalador", "llévalo a otra PC", "empaquétalo", release, package o electron-builder. Incluye cómo verificar el paquete y una prueba de humo del modo empaquetado.
---

# Build de Meetware

Todo se compila en una copia fuera de iCloud con `scripts/build-local.sh` (carpeta de trabajo `$TMPDIR/meetware-build`, o `MEETWARE_BUILD_DIR`). Desde la Mac no se compila C++ para Windows: el script baja el binario precompilado de `better-sqlite3` para Windows.

## Zip de Windows

1. Si es una versión nueva, sube `version` en `package.json` y la etiqueta `vX.Y.Z` de la barra lateral en `src/App.jsx` (está escrita a mano).
2. Corre:
   ```bash
   bash scripts/build-local.sh win
   ```
   Tarda ~1 min. La primera vez baja Electron para Windows (~97 MB, queda en `~/Library/Caches/electron`).
3. Resultado: `release/Meetware-<ver>-win-x64.zip` con la carpeta `Meetware-<ver>/` (`Meetware.exe`, `LEEME.txt` desde `scripts/win/LEEME.txt`).
4. Entrega: muestra el zip con `reveal_path` y recuerda al usuario: descomprimir antes de abrir, aviso de SmartScreen (sin firma), Firewall en redes privadas, PIN admin `1234`, catálogo vacío (importar Microsip en Configuración → Datos).

El script ya falla si `better_sqlite3.node` dentro de `app.asar.unpacked` no es un binario de Windows.

## Verificar el paquete

- Contenido del asar (migraciones, dist, servidor de tablas):
  ```bash
  npx @electron/asar list "$TMPDIR/meetware-build/release/win-unpacked/resources/app.asar" | grep -E "migrations/|dist/index.html|tablaServer"
  ```
- Prueba de humo del modo empaquetado (`app.isPackaged`), con una build de Mac del mismo código:
  1. En `$TMPDIR/meetware-build/node_modules/better-sqlite3`: `npx prebuild-install --runtime electron --target 22.3.27 --arch arm64 --platform darwin`.
  2. En `$TMPDIR/meetware-build`: `npx electron-builder --mac dir --arm64 -c.npmRebuild=false -c.mac.identity=null`.
  3. Arranca en segundo plano `release/mac-arm64/Meetware.app/Contents/MacOS/Meetware` con `MEETWARE_DB_PATH=<temporal>` y `MEETWARE_TABLAS_PORT=4599`.
  4. Debe registrar las migraciones aplicadas, crear `Admin` y `Caja 1` en la base temporal, y `curl http://localhost:4599/tabla.html` debe dar `200`.
  5. Ciérrala con `pkill -f "meetware-build/release/mac-arm64/Meetware.app"`.
  La siguiente corrida de `build-local.sh win` vuelve a bajar el binario de Windows, así que no hay que restaurar nada.

## Reglas y trampas

- `asarUnpack: ["**/*.node"]` en `package.json` es obligatorio. Sin él, el módulo SQLite queda dentro del asar y Windows tendría que extraerlo en cada arranque.
- `-c.win.signAndEditExecutable=false`: sin Wine no se puede editar el `.exe`, así que sale con el ícono y los metadatos genéricos de Electron. Para el instalador final con ícono: compilar en Windows, o instalar Wine y quitar esa bandera.
- Instalador NSIS (`--win nsis`) desde la Mac: no probado todavía. Pruébalo con la misma receta y verifica igual.
- Solo x64. Para Windows de 32 bits: `prebuild-install --arch ia32` y `--ia32`.
- Electron fijo en `22.3.27` (último con Windows 7). No lo actualices.
- La skill `electron-builder` instalada documenta la v26; este proyecto usa la 24.13.3. Antes de usar una opción, confirma que existe en `node_modules/app-builder-lib/scheme.json` del proyecto.

## Solo recompilar dist/

```bash
bash scripts/build-local.sh dist
```
Úsalo antes de correr la app (skill `meetware-run`) o el E2E.
