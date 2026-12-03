/**
 * API para las otras computadoras de la sucursal (terminales), servida por el mismo servidor de la red
 * local que las tablas. Cada terminal se identifica con la clave que recibió al conectarse; cada ventana
 * de la terminal entra con su PIN como en la principal y pasa por los mismos permisos (access.js).
 *
 *   POST /api/terminal/pair         { code, name }            → { token, terminal, principal }
 *   POST /api/terminal/prove        { terminal_id, nonce }    → { proof }  (sin clave: la terminal comprueba
 *                                   que habla con su principal antes de mandarle la clave)
 *   POST /api/terminal/hello        { boot, printers, version } → { terminal, principal }
 *   POST /api/terminal/call         { boot, window, channel, args } → { result }
 *   POST /api/terminal/print/claim  {}                        → { jobs: [{ id, kind, sale_id, html, deviceName }] }
 *   POST /api/terminal/print/done   { id, error }             → { ok }
 */
const terminals = require('../services/terminals')
const printQueue = require('../services/printQueue')
const { getDB } = require('../db/database')

const AUTH = /^Terminal\s+([0-9a-f]{64})$/i

/**
 * dispatch(channel, args, key)  atiende la llamada como si viniera de una ventana de la principal.
 * renderJob(job)                → { html, deviceName } del trabajo de impresión (lanza si no hay impresora).
 * onJobDone(job)                se llama cuando un trabajo salió bien (marca la comanda como impresa).
 * onHello(terminal, boot)       la terminal arrancó: se olvidan las sesiones de su arranque anterior.
 * principalInfo()               → { id, name, version }
 */
function createTerminalRoutes({ dispatch, renderJob, onJobDone = () => {}, onHello = () => {}, principalInfo }) {
  const auth = (req) => {
    const m = AUTH.exec(String(req.headers.authorization || ''))
    const t = terminals.authenticate(m && m[1])
    terminals.touch(t.id, { address: req.socket.remoteAddress })
    return t
  }
  const cleanId = (v) => String(v ?? '').replace(/[^\w-]/g, '').slice(0, 40)

  return {
    'POST /api/terminal/pair': (req, body) => ({ ...terminals.pair(body || {}), principal: principalInfo() }),

    'POST /api/terminal/prove': (req, body) => ({ proof: terminals.prove(body.terminal_id, body.nonce) }),

    'POST /api/terminal/hello': (req, body) => {
      const t = auth(req)
      terminals.touch(t.id, { printers: body.printers || [], version: body.version })
      printQueue.recoverTerminal(t.id)
      onHello(t, cleanId(body.boot))
      return { terminal: t, principal: principalInfo() }
    },

    'POST /api/terminal/call': async (req, body) => {
      const t = auth(req)
      const channel = String(body.channel || '')
      const args = Array.isArray(body.args) ? body.args : []
      const key = `t${t.id}:${cleanId(body.boot)}:${cleanId(body.window)}`
      return { result: (await dispatch(channel, args, key)) ?? null }
    },

    'POST /api/terminal/print/claim': (req) => {
      const t = auth(req)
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

    'POST /api/terminal/print/done': (req, body) => {
      const t = auth(req)
      const job = getDB().prepare("SELECT * FROM print_jobs WHERE id = ? AND terminal_id = ? AND status = 'imprimiendo'")
        .get(Number(body.id), t.id)
      if (!job) return { ok: false } // ya se resolvió de otro modo (la quitaron o se reimprimió a mano)
      const error = body.error ? String(body.error).slice(0, 300) : null
      printQueue.finish(job.id, error, { retry: true })
      if (!error) onJobDone(job)
      return { ok: true }
    },
  }
}

module.exports = { createTerminalRoutes }
