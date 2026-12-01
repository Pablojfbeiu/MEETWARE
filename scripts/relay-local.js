/**
 * Relevo de sucursales en esta computadora, para probar sin Cloudflare.
 *
 *   npm run relay:local     → http://localhost:8787
 *
 * Variables: RELAY_PORT (8787), RELAY_DB (archivo SQLite; por defecto en la carpeta temporal),
 * ADMIN_KEY (por defecto una de prueba, que se imprime al arrancar).
 * Usa la misma lógica que Cloudflare (relay/src/core.js) con una D1 simulada sobre better-sqlite3.
 * También lo usan las pruebas (tests/services.test.js).
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const http = require('http')
const { pathToFileURL } = require('url')
const { webcrypto } = require('crypto')

const SCHEMA = path.join(__dirname, '..', 'relay', 'schema.sql')
const CORE = pathToFileURL(path.join(__dirname, '..', 'relay', 'src', 'core.js')).href

// D1 de Cloudflare simulada: mismo SQL, API asíncrona (prepare → bind → run/first/all).
function d1(db) {
  db.exec(fs.readFileSync(SCHEMA, 'utf8'))
  return {
    prepare(sql) {
      const st = db.prepare(sql)
      const bound = (args) => ({
        bind: (...a) => bound(a),
        run: async () => { st.run(...args); return { success: true } },
        first: async () => st.get(...args) ?? null,
        all: async () => ({ results: st.all(...args) }),
      })
      return bound([])
    },
  }
}

// Servidor HTTP con la lógica del relevo. env = { DB, ADMIN_KEY }.
async function createRelayServer(env) {
  const { handle, MAX_SNAPSHOT_BYTES } = await import(CORE)
  return http.createServer((req, res) => {
    const chunks = []
    let size = 0
    req.on('data', c => {
      size += c.length
      if (size <= MAX_SNAPSHOT_BYTES + 1) chunks.push(c)
    })
    req.on('end', async () => {
      const out = await handle({
        method: req.method,
        path: new URL(req.url, 'http://x').pathname,
        headers: req.headers,
        bodyText: Buffer.concat(chunks).toString('utf8'),
      }, env, { crypto: webcrypto })
      res.writeHead(out.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(out.body))
    })
  })
}

async function main() {
  const Database = require('better-sqlite3')
  const port = Number(process.env.RELAY_PORT || 8787)
  const file = process.env.RELAY_DB || path.join(os.tmpdir(), 'meetware-relay-local.db')
  const adminKey = process.env.ADMIN_KEY || 'clave-admin-local-de-prueba-000'
  const server = await createRelayServer({ DB: d1(new Database(file)), ADMIN_KEY: adminKey })
  server.listen(port, '127.0.0.1', () => {
    console.log(`Relevo local en http://localhost:${port}`)
    console.log(`Clave de administrador: ${adminKey}`)
    console.log(`Datos: ${file}`)
  })
}

if (require.main === module) {
  if (!process.versions.electron) {
    // better-sqlite3 está compilado para Electron: se vuelve a lanzar con su Node.
    const { spawn } = require('child_process')
    const child = spawn(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig)) // que no quede vivo el hijo
    child.on('exit', code => process.exit(code ?? 0))
  } else {
    main().catch(err => { console.error(err); process.exit(1) })
  }
}

module.exports = { d1, createRelayServer }
