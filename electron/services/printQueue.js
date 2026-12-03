/**
 * Fila de impresión. Las órdenes de las tablas (kind 'orden') se guardan en la misma transacción que la
 * orden; las comandas de preparación (kind 'comanda') cuando la tabla de preparación pide imprimir.
 * Cada caja imprime en la computadora que tiene su impresora (registers.print_terminal_id; NULL = la
 * principal). La principal imprime lo suyo con createPrintQueue; cada terminal pide lo suyo con claimFor.
 */
const { getDB } = require('../db/database')

const MAX_ATTEMPTS = 5
const RETRY_MS = 10000

function enqueue(db, saleId, registerId, kind = 'orden') {
  db.prepare('INSERT INTO print_jobs (sale_id, register_id, kind) VALUES (?, ?, ?)').run(saleId, registerId, kind)
}

// Comanda de preparación: se puede pedir otra vez (se reinicia el trabajo).
function enqueueComanda(saleId, registerId) {
  getDB().prepare(`
    INSERT INTO print_jobs (sale_id, register_id, kind) VALUES (?, ?, 'comanda')
    ON CONFLICT(sale_id, kind) DO UPDATE SET status = 'pendiente', attempts = 0, error = NULL,
      terminal_id = NULL, next_try_ms = 0, register_id = excluded.register_id
  `).run(saleId, registerId)
}

// Al arrancar: si el programa se cerró a media impresión no se sabe si salió.
// No se repite sola, para no duplicar la orden: la caja avisa y se reimprime a mano.
const CLOSED_WHILE_PRINTING = 'El programa se cerró mientras imprimía. Revisa si salió.'

function recover() {
  getDB().prepare(`
    UPDATE print_jobs SET status = 'error', error = ? WHERE status = 'imprimiendo' AND terminal_id IS NULL
  `).run(CLOSED_WHILE_PRINTING)
}

// Lo mismo para una terminal que se volvió a conectar: lo que había tomado quedó a medias.
function recoverTerminal(terminalId) {
  getDB().prepare(`
    UPDATE print_jobs SET status = 'error', error = ? WHERE status = 'imprimiendo' AND terminal_id = ?
  `).run(CLOSED_WHILE_PRINTING, terminalId)
}

// Reimpresión a mano: aparta el trabajo para que la fila no lo imprima al mismo tiempo.
function startManual(saleId) {
  const db = getDB()
  const job = db.prepare("SELECT * FROM print_jobs WHERE sale_id = ? AND kind = 'orden'").get(saleId)
  if (!job) throw new Error('Esta orden no llegó de una tabla')
  if (job.status === 'imprimiendo') throw new Error('Esta orden ya se está imprimiendo')
  db.prepare("UPDATE print_jobs SET status = 'imprimiendo', terminal_id = NULL WHERE id = ?").run(job.id)
  return job.id
}

function finish(id, error = null, { retry = false, now = Date.now() } = {}) {
  const db = getDB()
  if (!error) {
    db.prepare("UPDATE print_jobs SET status = 'impreso', error = NULL, printed_at = datetime('now', 'localtime') WHERE id = ?").run(id)
  } else {
    db.prepare(`
      UPDATE print_jobs
      SET status = CASE WHEN ? AND attempts + 1 < ? THEN 'pendiente' ELSE 'error' END,
          attempts = attempts + 1, error = ?, terminal_id = NULL, next_try_ms = ?
      WHERE id = ?
    `).run(retry ? 1 : 0, MAX_ATTEMPTS, error, now + RETRY_MS, id)
  }
}

// Trabajos listos para la computadora indicada (null = la principal).
function readyJobs(db, terminalId, now) {
  return db.prepare(`
    SELECT j.id, j.sale_id, j.kind, j.register_id
    FROM print_jobs j JOIN registers r ON r.id = j.register_id
    WHERE j.status = 'pendiente' AND j.next_try_ms <= ? AND r.print_terminal_id IS ?
    ORDER BY j.id
  `).all(now, terminalId)
}

/**
 * Aparta un trabajo para imprimirlo. Si la venta ya se cobró o se canceló, una orden por cobrar solo
 * confundiría y se omite; una comanda se omite solo si la venta se canceló.
 */
function claim(db, job, terminalId) {
  const status = db.prepare('SELECT status FROM sales WHERE id = ?').get(job.sale_id)?.status
  const wanted = job.kind === 'comanda' ? !!status && status !== 'cancelled' : status === 'pending'
  const claimed = db.prepare("UPDATE print_jobs SET status = ?, terminal_id = ? WHERE id = ? AND status = 'pendiente'")
    .run(wanted ? 'imprimiendo' : 'omitido', terminalId, job.id).changes
  return claimed > 0 && wanted
}

// Lo que le toca imprimir a una terminal; quedan apartados a su nombre.
function claimFor(terminalId, { now = Date.now() } = {}) {
  const db = getDB()
  return db.transaction(() => readyJobs(db, terminalId, now).filter(job => claim(db, job, terminalId)))()
}

/**
 * Fila de la principal. print(job) imprime y regresa { ok }. Cada pasada intenta una vez cada trabajo
 * pendiente, así la impresora de una caja no detiene a la otra; lo que falle se reintenta después.
 */
function createPrintQueue({ print, retryMs = RETRY_MS, now = Date.now }) {
  let running = null
  let again = false
  let timer = null

  async function pass() {
    const db = getDB()
    for (const job of readyJobs(db, null, now())) {
      if (!claim(db, job, null)) continue
      try {
        const r = await print(job)
        finish(job.id, r?.ok ? null : 'La impresora no imprimió', { retry: true, now: now() })
      } catch (err) {
        finish(job.id, err.message, { retry: true, now: now() })
      }
    }
  }

  function run() {
    if (running) { again = true; return running }
    clearTimeout(timer)
    running = (async () => {
      do { again = false; await pass() } while (again)
    })().finally(() => {
      running = null
      const waiting = getDB().prepare(`
        SELECT 1 FROM print_jobs j JOIN registers r ON r.id = j.register_id
        WHERE j.status = 'pendiente' AND r.print_terminal_id IS NULL
      `).get()
      if (waiting) {
        timer = setTimeout(() => run().catch(() => {}), retryMs)
        timer.unref?.()
      }
    })
    return running
  }

  return { run, stop: () => clearTimeout(timer) }
}

module.exports = {
  enqueue, enqueueComanda, recover, recoverTerminal, startManual, finish, claimFor, createPrintQueue,
  MAX_ATTEMPTS, RETRY_MS,
}
