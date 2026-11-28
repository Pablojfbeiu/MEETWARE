/**
 * Corre las pruebas de tests/*.test.js con el Node que trae Electron.
 * better-sqlite3 se recompila para Electron (npx electron-rebuild), así que
 * el Node del sistema no puede cargarlo.
 */
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const electron = require('electron') // en Node devuelve la ruta al binario

const dir = path.join(__dirname, '..', 'tests')
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort()

let failed = 0
for (const file of files) {
  console.log(`\n▶ ${file}`)
  const r = spawnSync(electron, ['--no-warnings', path.join(dir, file)], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  })
  if (r.status !== 0) failed++
}

process.exit(failed ? 1 : 0)
