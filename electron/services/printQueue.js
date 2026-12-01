/**
 * Fila de impresión de las órdenes que mandan las tablas. El trabajo se guarda en la misma
 * transacción que la orden y sale en la impresora de su caja.
 */
const { getDB } = require('../db/database')

const MAX_ATTEMPTS = 5
const RETRY_MS = 10000

function enqueue(db, saleId, registerId) {
  db.prepare('INSERT INTO print_jobs (sale_id, register_id) VALUES (?, ?)').run(saleId, registerId)
}

// Al arrancar: si el programa se cerró a media impresión no se sabe si salió.
// No se repite sola, para no duplicar la orden: la caja avisa y se reimprime a mano.
function recover() {
  getDB().prepare(`
    UPDATE print_jobs SET status = 'error', error = 'El programa se cerró mientras imprimía. Revisa si salió.'
    WHERE status = 'imprimiendo'
  `).run()
}

// Reimpresión a mano: aparta el trabajo para que la fila no lo imprima al mismo tiempo.
function startManual(saleId) {
  const db = getDB()
  const job = db.prepare('SELECT * FROM print_jobs WHERE sale_id = ?').get(saleId)
  if (!job) throw new Error('Esta orden no llegó de una tabla')
  if (job.status === 'imprimiendo') throw new Error('Esta orden ya se está imprimiendo')
  db.prepare("UPDATE print_jobs SET status = 'imprimiendo' WHERE id = ?").run(job.id)
  return job.id
}

function finish(id, error = null, { retry = false } = {}) {
  const db = getDB()
  if (!error) {
    db.prepare("UPDATE print_jobs SET status = 'impreso', error = NULL, printed_at = datetime('now', 'localtime') WHERE id = ?").run(id)
  } else {
    db.prepare(`
      UPDATE print_jobs
      SET status = CASE WHEN ? AND attempts + 1 < ? THEN 'pendiente' ELSE 'error' END, attempts = attempts + 1, error = ?
      WHERE id = ?
    `).run(retry ? 1 : 0, MAX_ATTEMPTS, error, id)
  }
}

/**
 * print(saleId) imprime y regresa { ok }. Cada pasada intenta una vez cada trabajo pendiente,
 * así la impresora de una caja no detiene a la otra; lo que falle se reintenta después.
 */
function createPrintQueue({ print, retryMs = RETRY_MS }) {
  let running = null
  let again = false
  let timer = null

  async function pass() {
    const db = getDB()
    const jobs = db.prepare(`
      SELECT j.id, j.sale_id, s.status AS sale_status
      FROM print_jobs j JOIN sales s ON s.id = j.sale_id
      WHERE j.status = 'pendiente' ORDER BY j.id
    `).all()

    for (const job of jobs) {
      // Si ya se cobró o se canceló, imprimir la orden por cobrar solo confundiría.
      const status = db.prepare('SELECT status FROM sales WHERE id = ?').get(job.sale_id).status
      const claimed = db.prepare("UPDATE print_jobs SET status = ? WHERE id = ? AND status = 'pendiente'")
        .run(status === 'pending' ? 'imprimiendo' : 'omitido', job.id).changes
      if (!claimed || status !== 'pending') continue
      try {
        const r = await print(job.sale_id)
        finish(job.id, r?.ok ? null : 'La impresora no imprimió la orden', { retry: true })
      } catch (err) {
        finish(job.id, err.message, { retry: true })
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
      if (getDB().prepare("SELECT 1 FROM print_jobs WHERE status = 'pendiente'").get()) {
        timer = setTimeout(() => run().catch(() => {}), retryMs)
        timer.unref?.()
      }
    })
    return running
  }

  return { run, stop: () => clearTimeout(timer) }
}

module.exports = { enqueue, recover, startManual, finish, createPrintQueue, MAX_ATTEMPTS }
