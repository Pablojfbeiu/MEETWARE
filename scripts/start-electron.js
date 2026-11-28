/**
 * Polls http://localhost:5173 until Vite is ready, then spawns `electron .`
 * Avoids shell `&&` quirks inside concurrently.
 */
const { spawn } = require('child_process')
const http = require('http')
const path = require('path')

const VITE_URL = 'http://localhost:5173'
const ROOT = path.join(__dirname, '..')

function waitForVite(cb) {
  http.get(VITE_URL, () => cb()).on('error', () => setTimeout(() => waitForVite(cb), 500))
}

waitForVite(() => {
  const electron = spawn('electron', ['.'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: true,
  })
  electron.on('close', (code) => process.exit(code ?? 0))
})
