/**
 * API para las otras computadoras de la sucursal (terminales), servida por el mismo servidor de la red
 * local que las tablas. Todo va cifrado (electron/net/secureChannel.js): la clave de la terminal nunca viaja.
 *
 *   POST /api/terminal/pair/start   { pub }                         → { session, pub }   (ECDH)
 *   POST /api/terminal/pair/finish  { session, name, pub, mac }     → { box }  (mac hecho con el código; box = clave cifrada)
 *   POST /api/terminal/s     encabezado X-Meetware-Terminal: <id>, cuerpo = sobre cifrado con
 *                            { path, body, ts, nonce } → sobre cifrado con { nonce, status, body | error }
 *
 * Rutas dentro del sobre:
 *   /ping                                   → { ok }         (la terminal comprueba que es su principal)
 *   /hello        { boot, printers, version } → { terminal, principal }
 *   /call         { boot, window, channel, args } → resultado
 *   /print/claim  {}                        → { jobs: [{ id, kind, sale_id, html, deviceName }] }
 *   /print/done   { id, error }             → { ok }
 *
 * Cada ventana de la terminal entra con su PIN como en la principal y pasa por los mismos permisos (access.js).
 */
const terminals = require('../services/terminals')
const printQueue = require('../services/printQueue')
const channel = require('../net/secureChannel')
const { getDB } = require('../db/database')

const MAX_SKEW_MS = 15 * 60000   // diferencia de reloj tolerada entre computadoras
const NONCE_MS = 2 * MAX_SKEW_MS // cuánto se recuerda cada petición para no aceptarla dos veces

/**
 * dispatch(channel, args, key)  atiende la llamada como si viniera de una ventana de la principal.
 * renderJob(job)                → { html, deviceName } del trabajo de impresión (lanza si no hay impresora).
 * onJobDone(job)                se llama cuando un trabajo salió bien (marca la comanda como impresa).
 * onHello(terminal, boot)       la terminal arrancó: se olvidan las sesiones de su arranque anterior.
 * principalInfo()               → { id, name, version }
 */
function createTerminalRoutes({ dispatch, renderJob, onJobDone = () => {}, onHello = () => {}, principalInfo, now = Date.now }) {
  const seenNonces = new Map() // `${terminal}:${nonce}` → vence (ms)
  const cleanId = (v) => String(v ?? '').replace(/[^\w-]/g, '').slice(0, 40)

  function remember(key) {
    const t = now()
    if (seenNonces.size > 5000) for (const [k, until] of seenNonces) if (until < t) seenNonces.delete(k)
    if (seenNonces.has(key)) return false
    seenNonces.set(key, t + NONCE_MS)
    return true
  }

  const inner = {
    '/ping': () => ({ ok: true }),

    '/hello': (t, body) => {
      terminals.touch(t.id, { printers: body.printers || [], version: body.version })
      printQueue.recoverTerminal(t.id)
      onHello(t, cleanId(body.boot))
      return { terminal: t, principal: principalInfo() }
    },

    '/call': async (t, body) => {
      const key = `t${t.id}:${cleanId(body.boot)}:${cleanId(body.window)}`
      const args = Array.isArray(body.args) ? body.args : []
      return (await dispatch(String(body.channel || ''), args, key)) ?? null
    },

    '/print/claim': (t) => {
      const jobs = []
      for (const job of printQueue.claimFor(t.id)) {
        try {
          jobs.push({ id: job.id, kind: job.kind, sale_id: job.sale_id, ...renderJob(job) })
        } catch (err) {
          printQueue.finish(job.id, err.message, { retry: true })
        }
      }
      return { jobs }
    },

    '/print/done': (t, body) => {
      const job = getDB().prepare("SELECT * FROM print_jobs WHERE id = ? AND terminal_id = ? AND status = 'imprimiendo'")
        .get(Number(body.id), t.id)
      if (!job) return { ok: false } // ya se resolvió de otro modo (la quitaron o se reimprimió a mano)
      const error = body.error ? String(body.error).slice(0, 300) : null
      printQueue.finish(job.id, error, { retry: true })
      if (!error) onJobDone(job)
      return { ok: true }
    },
  }

  const unauthorized = (msg = 'No autorizada') => Object.assign(new Error(msg), { status: 401 })

  return {
    'POST /api/terminal/pair/start': (req, body) => terminals.startPairSession(body.pub),
    'POST /api/terminal/pair/finish': (req, body) => {
      const r = terminals.finishPair(body || {})
      return { box: channel.seal(r.key, { token: r.token, terminal: r.terminal, principal: principalInfo() }) }
    },

    'POST /api/terminal/s': async (req, envelope) => {
      const id = Number(req.headers['x-meetware-terminal'])
      const key = terminals.keyFor(id) // 401 si ya no está autorizada
      let msg
      try { msg = channel.open(key, envelope) } catch { throw unauthorized() }
      const nonce = String(msg.nonce || '')
      const reply = (status, payload) => channel.seal(key, { nonce, status, ...payload })
      if (!/^[0-9a-f]{32}$/.test(nonce) || !remember(`${id}:${nonce}`)) throw unauthorized('Petición repetida')
      if (Math.abs(now() - Number(msg.ts)) > MAX_SKEW_MS) {
        return reply(400, { error: 'La hora de esta computadora no coincide con la de la principal. Corrígela en Windows.' })
      }
      const handler = inner[msg.path]
      if (!handler) return reply(404, { error: 'Esta computadora principal no tiene esa función. Actualiza Meetware en las dos.' })
      const t = terminals.get(id)
      terminals.touch(t.id, { address: req.socket.remoteAddress })
      try {
        return reply(200, { body: await handler(t, msg.body || {}) })
      } catch (err) {
        return reply(err.status || 400, { error: err.message })
      }
    },
  }
}

module.exports = { createTerminalRoutes }
