/**
 * Terminal: una computadora de la sucursal que usa la base de la principal por la red local.
 * Guarda su conexión en terminal.json (carpeta de datos de la app): dirección, puerto y clave.
 * Cada llamada de la pantalla se manda a la principal (/api/terminal/call), que aplica los mismos permisos.
 * También pide e imprime aquí las órdenes de las cajas que tienen su impresora en esta computadora.
 * Si la principal cambia de dirección (DHCP), la vuelve a buscar en la red por su identificador.
 */
const http = require('http')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { discover } = require('../server/discovery')

const FILE = 'terminal.json'
const CALL_TIMEOUT = 20000
const PRINT_EVERY_MS = 2000
const HELLO_RETRY_MS = 5000
const REDISCOVER_MS = 15000

// ─── Configuración en disco ───

function loadConfig(dir) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'))
    if (!c.host || !c.port || !/^[0-9a-f]{64}$/.test(c.token || '')) return null
    return c
  } catch { return null }
}

function saveConfig(dir, cfg) {
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(dir, FILE + '.tmp')
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2))
  fs.renameSync(tmp, path.join(dir, FILE))
}

function removeConfig(dir) {
  try { fs.unlinkSync(path.join(dir, FILE)) } catch {}
}

// ─── HTTP ───

function cleanHost(host) {
  const h = String(host || '').trim().replace(/^https?:\/\//i, '').replace(/[/:].*$/, '')
  if (!/^[\w.-]+$/.test(h)) throw new Error('Escribe la dirección de la computadora principal (por ejemplo 192.168.1.10)')
  return h
}

function cleanPort(port) {
  const p = Number(port || 4500)
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('Puerto inválido')
  return p
}

function offline(cause) {
  const err = new Error(cause?.code === 'ETIMEDOUT' ? 'La computadora principal no contestó a tiempo' : 'No se pudo llegar a la computadora principal')
  err.offline = true
  err.code = cause?.code
  return err
}

/**
 * POST JSON a la principal. Sin respuesta → error con offline = true.
 * Respuesta con error → error con su mensaje y status (401 = la clave ya no sirve).
 */
function request({ host, port }, pathname, body = {}, { token = null, timeout = CALL_TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = http.request({
      host, port, path: pathname, method: 'POST', timeout,
      headers: {
        'Content-Type': 'application/json', 'Content-Length': data.length,
        ...(token ? { Authorization: `Terminal ${token}` } : {}),
      },
    }, (res) => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        let json = null
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {}
        if (res.statusCode === 200 && json) return resolve(json)
        const err = new Error(json?.error || `La computadora principal respondió ${res.statusCode}`)
        err.status = res.statusCode
        reject(err)
      })
      res.on('error', (e) => reject(offline(e)))
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
    req.on('error', (e) => reject(offline(e)))
    req.end(data)
  })
}

/**
 * ¿Es de verdad la principal con la que se emparejó esta terminal? Se manda un reto al azar y la
 * principal contesta HMAC(sha256(clave), reto); la clave nunca viaja. Una computadora cualquiera de la
 * red puede contestar al aviso UDP con el identificador de la principal, pero no puede calcular esto.
 */
async function verifyPrincipal(target, cfg) {
  if (!cfg.terminal_id) return false
  const nonce = crypto.randomBytes(16).toString('hex')
  try {
    const { proof } = await request(target, '/api/terminal/prove', { terminal_id: cfg.terminal_id, nonce }, { timeout: 5000 })
    const expected = crypto.createHmac('sha256', crypto.createHash('sha256').update(cfg.token).digest('hex')).update(nonce).digest('hex')
    return typeof proof === 'string' && proof.length === expected.length
      && crypto.timingSafeEqual(Buffer.from(proof), Buffer.from(expected))
  } catch { return false }
}

// Conectarse por primera vez con el código de 6 números.
async function pairWith({ host, port, code, name }) {
  const target = { host: cleanHost(host), port: cleanPort(port) }
  if (!/^\d{6}$/.test(String(code || '').trim())) throw new Error('El código tiene 6 números')
  let r
  try {
    r = await request(target, '/api/terminal/pair', { code: String(code).trim(), name }, { timeout: 10000 })
  } catch (err) {
    if (err.offline) throw new Error(`No se encontró Meetware en ${target.host}:${target.port}. Revisa la dirección y que la principal esté prendida.`)
    if (err.status === 404) throw new Error('Esa computadora no acepta conexiones. En la principal: Configuración → Computadoras.')
    throw err
  }
  return {
    host: target.host, port: target.port, token: r.token, name: r.terminal.name, terminal_id: r.terminal.id,
    principal_id: r.principal?.id || null, principal_name: r.principal?.name || '',
  }
}

// ─── Cliente ───

/**
 * dir          carpeta donde vive terminal.json
 * version      versión de esta app (se compara con la de la principal)
 * getPrinters  async () → impresoras de esta computadora
 * printHtml    async (html, { deviceName }) → { ok }
 * onStatus     (status) → se llama cada vez que cambia la conexión
 */
function createTerminalClient({ dir, version, getPrinters = async () => [], printHtml, onStatus = () => {}, discoverFn = discover }) {
  let cfg = loadConfig(dir)
  if (!cfg) throw new Error('Esta computadora no está conectada a una principal')
  const boot = crypto.randomBytes(8).toString('hex')
  const state = { connected: false, authorized: true, error: null, principal_version: null, said_hello: false }
  let timer = null
  let stopped = true
  let lastDiscovery = 0

  const status = () => ({
    mode: 'terminal', name: cfg.name, host: cfg.host, port: cfg.port, principal_name: cfg.principal_name,
    connected: state.connected, authorized: state.authorized, error: state.error,
    version, principal_version: state.principal_version,
    version_mismatch: !!state.principal_version && state.principal_version !== version,
  })

  function set(changes) {
    const before = JSON.stringify(status())
    Object.assign(state, changes)
    if (JSON.stringify(status()) !== before) onStatus(status())
  }

  // La principal pudo cambiar de dirección: se busca en la red por su identificador.
  async function rediscover() {
    if (!cfg.principal_id || Date.now() - lastDiscovery < REDISCOVER_MS) return
    lastDiscovery = Date.now()
    const candidates = (await discoverFn()).filter(p => p.id === cfg.principal_id && (p.host !== cfg.host || p.port !== cfg.port))
    let found = null
    for (const p of candidates) if (await verifyPrincipal(p, cfg)) { found = p; break }
    if (found) {
      cfg = { ...cfg, host: found.host, port: found.port }
      saveConfig(dir, cfg)
      onStatus(status())
    }
  }

  async function send(pathname, body, opts) {
    try {
      const r = await request(cfg, pathname, body, { token: cfg.token, ...opts })
      set({ connected: true, authorized: true, error: null })
      return r
    } catch (err) {
      if (err.offline) {
        set({ connected: false, said_hello: false, error: `Sin conexión con ${cfg.principal_name || 'la computadora principal'} (${cfg.host}). Revisa el cable o el wifi.` })
        rediscover().catch(() => {})
        throw new Error(state.error)
      }
      if (err.status === 401) set({ connected: true, authorized: false, error: err.message })
      throw err
    }
  }

  async function hello() {
    let printers = []
    try { printers = await getPrinters() } catch {}
    const r = await send('/api/terminal/hello', { boot, printers, version })
    set({ said_hello: true, principal_version: r.principal?.version || null })
    if (r.principal?.name && r.principal.name !== cfg.principal_name) {
      cfg = { ...cfg, principal_name: r.principal.name }
      saveConfig(dir, cfg)
    }
  }

  async function call(channel, args, windowId) {
    const r = await send('/api/terminal/call', { boot, window: String(windowId), channel, args })
    return r.result
  }

  // Imprime aquí lo que le toca a esta computadora.
  async function printPending() {
    const { jobs } = await send('/api/terminal/print/claim', {})
    for (const job of jobs) {
      let error = null
      try {
        const r = await printHtml(job.html, { deviceName: job.deviceName })
        if (!r?.ok) error = 'La impresora no imprimió'
      } catch (err) { error = err.message }
      await send('/api/terminal/print/done', { id: job.id, error }).catch(() => {})
    }
  }

  async function tick() {
    try {
      if (!state.said_hello) await hello()
      else await printPending()
    } catch {}
    if (stopped) return
    timer = setTimeout(tick, state.said_hello ? PRINT_EVERY_MS : HELLO_RETRY_MS)
    timer.unref?.()
  }

  // Cambiar a mano la dirección de la principal (misma clave).
  async function setAddress({ host, port }) {
    const next = { ...cfg, host: cleanHost(host), port: cleanPort(port) }
    // Antes de mandarle la clave, que demuestre que es la principal de esta terminal.
    if (!(await verifyPrincipal(next, cfg))) {
      throw new Error(`En ${next.host}:${next.port} no está la computadora principal de esta terminal (o no contesta)`)
    }
    cfg = next
    saveConfig(dir, cfg)
    set({ said_hello: false })
    if (!stopped) { clearTimeout(timer); tick() }
    return status()
  }

  return {
    boot, status, call, setAddress, hello, printPending,
    config: () => ({ ...cfg }),
    baseUrl: () => `http://${cfg.host}:${cfg.port}`,
    start: () => { if (stopped) { stopped = false; tick() } },
    stop: () => { stopped = true; clearTimeout(timer) },
  }
}

module.exports = { createTerminalClient, loadConfig, saveConfig, removeConfig, pairWith, request, cleanHost, verifyPrincipal }
