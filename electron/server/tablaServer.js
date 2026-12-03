/**
 * Servidor de la red local: tablas de carniceros y pedidos (si están activas) y, con extraRoutes,
 * la API de las otras computadoras de la sucursal (server/terminalApi.js).
 * Las tablas (tablet, celular u otra PC) abren http://<ip-de-la-caja>:<puerto>/tabla.html.
 * Solo expone lo que una tabla necesita: entrar con PIN, ver cortes, mandar órdenes o pedidos a su caja
 * y, en una tabla de preparación, ver los pedidos por preparar, marcarlos como hechos e imprimir la comanda.
 * Nada de precios ni configuración se puede modificar desde aquí.
 */
const http = require('http')
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const sales = require('../services/sales')
const stations = require('../services/stations')
const inventory = require('../services/inventory')
const { verifyUserPin } = require('../services/auth')
const { localDateTime } = require('../services/helpers')
const { getDB } = require('../db/database')

const SESSION_HOURS = 12
const MAX_FAILS = 5
const LOCK_MS = 60000
const MAX_BODY = 100 * 1024
const MAX_TERMINAL_BODY = 2 * 1024 * 1024 // una terminal manda órdenes y configuración completas

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

function lanUrls(port) {
  const urls = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) urls.push(`http://${a.address}:${port}/tabla.html`)
    }
  }
  return urls
}

// Hora de pared del local (de SQLite), para que la tablet no dependa de su propio reloj.
function clock() {
  const now = localDateTime()
  return { now: now.slice(0, 16), today: now.slice(0, 10), tomorrow: localDateTime('+1 day').slice(0, 10) }
}

/**
 * printComanda(saleId) imprime la comanda en la impresora de la caja (lo pasa main.js;
 * en pruebas se sustituye). Sin ella, imprimir comandas responde que no está disponible.
 */
function createTablaServer({ staticDir, printComanda = null, onOrder = null, tablas = true, extraRoutes = {} }) {
  const tokens = new Map()   // token → { station_id, user_id, user_name, expires }
  const fails = new Map()    // ip → { count, until }
  const root = staticDir ? path.resolve(staticDir) : null

  const json = (res, status, body) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(JSON.stringify(body))
  }

  const readBody = (req, limit = MAX_BODY) => new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', c => {
      size += c.length
      if (size > limit) { reject(new HttpError(413, 'Solicitud demasiado grande')); req.destroy() } else chunks.push(c)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new HttpError(400, 'JSON inválido')) }
    })
    req.on('error', reject)
  })

  // Si el dueño desactiva a la persona o la tabla, o les cambia el puesto, la sesión deja de servir.
  const stillAllowed = ({ station_id, user_id }) => {
    const user = getDB().prepare('SELECT role FROM users WHERE id = ? AND active = 1').get(user_id)
    const station = stations.getAll().find(st => st.id === station_id)
    return !!user && !!station && stations.allowedRoles(station).includes(user.role)
  }

  function issueToken(station, user) {
    const token = crypto.randomBytes(24).toString('hex')
    tokens.set(token, { station_id: station.id, user_id: user.id, user_name: user.name, expires: Date.now() + SESSION_HOURS * 3600000 })
    return token
  }

  // Para quien ya entró con su PIN en la app de escritorio.
  function openFor(user, stationId) {
    const station = stations.getById(Number(stationId))
    if (!station.active || !station.register_active) throw new Error('Tabla no disponible')
    if (!stations.allowedRoles(station).includes(user.role)) throw new Error('Tu puesto no usa esa tabla')
    return issueToken(station, user)
  }

  const session = (req) => {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    const s = tokens.get(token)
    if (!s || s.expires < Date.now() || !stillAllowed(s)) {
      tokens.delete(token)
      throw new HttpError(401, 'Vuelve a entrar con tu PIN')
    }
    return { token, ...s }
  }

  function login(ip, { station_id, user_id, pin }) {
    const f = fails.get(ip)
    if (f && f.until > Date.now()) throw new HttpError(429, 'Demasiados intentos. Espera un minuto.')
    const station = stations.getById(Number(station_id))
    if (!station.active) throw new HttpError(400, 'Tabla no disponible')
    let user
    try {
      user = verifyUserPin(Number(user_id), pin, stations.allowedRoles(station))
    } catch (err) {
      const n = (f && f.until && f.until <= Date.now() ? 0 : f?.count || 0) + 1
      fails.set(ip, { count: n, until: n >= MAX_FAILS ? Date.now() + LOCK_MS : 0 })
      throw new HttpError(401, err.message)
    }
    fails.delete(ip)
    return { token: issueToken(station, user), user, station }
  }

  // Tabla de preparación de la sesión, y que el pedido sea de su caja de pedidos.
  const prepStation = (req) => {
    const s = session(req)
    const station = stations.getById(s.station_id)
    if (station.kind !== 'preparacion') throw new HttpError(403, 'Esta tabla no es de preparación de pedidos')
    return { s, station }
  }
  const ownOrder = (station, id) => {
    const sale = sales.getById(Number(id))
    if (sale.register_id !== station.register_id) throw new HttpError(403, 'Ese pedido es de otra caja')
    return sale
  }
  const prepSummary = (sale) => ({ id: sale.id, folio: sale.folio, prep_status: sale.prep_status, total_cents: sale.total_cents })

  const routes = {
    'GET /api/tabla/setup': () => ({
      business_name: getDB().prepare("SELECT value FROM settings WHERE key = 'business_name'").get()?.value || 'Meetware',
      stations: stations.getAll().filter(s => s.register_active).map(s => ({
        id: s.id, name: s.name, kind: s.kind, register_name: s.register_name, register_kind: s.register_kind,
        roles: stations.allowedRoles(s),
      })),
      users: getDB().prepare("SELECT id, name, role FROM users WHERE active = 1 AND role NOT IN ('cajero', 'encargado') ORDER BY name").all(),
    }),
    'POST /api/tabla/login': (req, body) => login(req.socket.remoteAddress, body),
    'POST /api/tabla/logout': (req) => { tokens.delete(session(req).token); return { ok: true } },
    'GET /api/tabla/me': (req) => {
      const s = session(req)
      const station = stations.getById(s.station_id)
      const registerOpen = !!getDB().prepare("SELECT 1 FROM cash_sessions WHERE register_id = ? AND status = 'open'").get(station.register_id)
      return { user: { id: s.user_id, name: s.user_name }, station, register_open: registerOpen, ...clock() }
    },
    'GET /api/tabla/products': (req) => {
      session(req)
      return inventory.getStock().map(p => ({
        id: p.id, code: p.code, alt_codes: p.alt_codes, name: p.name, category: p.category, unit: p.unit,
        price_cents: p.price_cents, stock: p.stock, status: p.status, has_activity: p.has_activity,
      }))
    },
    'GET /api/tabla/orders': (req) => sales.getStationOrders(session(req).station_id),
    'POST /api/tabla/orders': (req, body) => {
      const s = session(req)
      const sale = sales.createStationOrder({ ...body, station_id: s.station_id, user_id: s.user_id })
      onOrder?.() // avisa a la fila de impresión; la orden ya quedó guardada
      return {
        id: sale.id, folio: sale.folio, total_cents: sale.total_cents, register_name: sale.register_name,
        order_type: sale.order_type, contact_name: sale.contact_name, deliver_at: sale.deliver_at,
      }
    },

    // ─── Preparación de pedidos ───
    'GET /api/tabla/prep': (req) => {
      const { station } = prepStation(req)
      return { ...clock(), pending: sales.getPrepQueue(station.register_id), done: sales.getPrepDone(station.register_id) }
    },
    'POST /api/tabla/prep/ready': (req, body) => {
      const { s, station } = prepStation(req)
      ownOrder(station, body.id)
      return prepSummary(sales.markReady(Number(body.id), { user_id: s.user_id, items: body.items }))
    },
    'POST /api/tabla/prep/reopen': (req, body) => {
      const { station } = prepStation(req)
      ownOrder(station, body.id)
      return prepSummary(sales.reopenPrep(Number(body.id)))
    },
    'POST /api/tabla/prep/print': async (req, body) => {
      const { station } = prepStation(req)
      const sale = ownOrder(station, body.id)
      if (!printComanda) throw new HttpError(503, 'La impresión de comandas no está disponible')
      return { ok: true, ...(await printComanda(sale.id)) }
    },
  }

  function serveStatic(req, res) {
    if (!root || !tablas) return json(res, 404, { error: 'No encontrado' })
    let url
    try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname) } catch { return json(res, 400, { error: 'Ruta inválida' }) }
    if (url === '/' || url === '') url = '/tabla.html'
    // Solo la página de la tabla y sus recursos; nunca la app de caja.
    if (url !== '/tabla.html' && !url.startsWith('/assets/')) return json(res, 404, { error: 'No encontrado' })
    const file = path.resolve(root, '.' + url)
    if (!file.startsWith(root + path.sep)) return json(res, 403, { error: 'Prohibido' })
    fs.readFile(file, (err, data) => {
      if (err) return json(res, 404, { error: 'No encontrado' })
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' })
      res.end(data)
    })
  }

  const server = http.createServer(async (req, res) => {
    let pathname
    try { pathname = new URL(req.url, 'http://x').pathname } catch { return json(res, 400, { error: 'Ruta inválida' }) }
    if (!pathname.startsWith('/api/')) return serveStatic(req, res)
    const route = `${req.method} ${pathname}`
    const handler = extraRoutes[route] || (tablas && routes[route])
    if (!handler) return json(res, 404, { error: tablas ? 'No encontrado' : 'Las tablas están apagadas' })
    try {
      const limit = pathname.startsWith('/api/terminal/') ? MAX_TERMINAL_BODY : MAX_BODY
      const body = req.method === 'POST' ? await readBody(req, limit) : {}
      json(res, 200, await handler(req, body))
    } catch (err) {
      json(res, err.status || 400, { error: err.message })
    }
  })

  return {
    server,
    openFor,
    listen: (port, host = '0.0.0.0') => new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, () => { server.off('error', reject); resolve(server.address().port) })
    }),
    close: () => new Promise(resolve => server.close(() => resolve())),
  }
}

module.exports = { createTablaServer, lanUrls }
