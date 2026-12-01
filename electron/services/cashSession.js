const { getDB } = require('../db/database')
const bcrypt = require('bcryptjs')
const { ROLES, isButcher, canOpenRegister } = require('./roles')

const SESSION_SELECT = `
  SELECT cs.*, r.name AS register_name, r.kind AS register_kind, u.name AS user_name, cb.name AS closed_by_name
  FROM cash_sessions cs
  LEFT JOIN registers r ON r.id  = cs.register_id
  LEFT JOIN users u     ON u.id  = cs.user_id
  LEFT JOIN users cb    ON cb.id = cs.closed_by
`

function getById(id) {
  const s = getDB().prepare(`${SESSION_SELECT} WHERE cs.id = ?`).get(id)
  if (!s) throw new Error('Sesión de caja no encontrada')
  return withSummary(s)
}

function getOpen() {
  return getDB().prepare(`${SESSION_SELECT} WHERE cs.status = 'open' ORDER BY r.name, cs.id`).all()
}

// Compatibilidad: la sesión abierta más reciente.
function getActive() {
  return getDB().prepare(`${SESSION_SELECT} WHERE cs.status = 'open' ORDER BY cs.id DESC LIMIT 1`).get() || null
}

function getAll(filters = {}) {
  const db = getDB()
  const { from, to, register_id, user_id, status, limit = 200 } = filters
  const where = []
  const params = []
  if (from && to)  { where.push('date(cs.opened_at) BETWEEN date(?) AND date(?)'); params.push(from, to) }
  if (register_id) { where.push('cs.register_id = ?'); params.push(register_id) }
  if (user_id)     { where.push('cs.user_id = ?'); params.push(user_id) }
  if (status)      { where.push('cs.status = ?'); params.push(status) }
  params.push(limit)

  return db.prepare(`
    ${SESSION_SELECT}
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY cs.opened_at DESC, cs.id DESC
    LIMIT ?
  `).all(...params).map(withSummary)
}

// authenticated: main.js ya comprobó el PIN al entrar (va aparte de los datos que manda la pantalla).
function open({ register_id, user_id, pin, opening_amount_cents = 0 }, { authenticated = false } = {}) {
  const db = getDB()

  const register = db.prepare('SELECT * FROM registers WHERE id = ? AND active = 1').get(register_id)
  if (!register) throw new Error('Selecciona una caja habilitada')

  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(user_id)
  if (!user) throw new Error('Selecciona el cajero')
  if (isButcher(user.role)) throw new Error('Un carnicero no puede abrir caja: entra desde su tabla')
  if (!canOpenRegister(user.role, register.kind)) {
    throw new Error(`${ROLES[user.role]} no puede abrir una caja de ${register.kind}`)
  }
  if (!authenticated && (!pin || !bcrypt.compareSync(String(pin), user.pin_hash))) throw new Error('PIN incorrecto')

  const opening = Math.round(Number(opening_amount_cents) || 0)
  if (opening < 0) throw new Error('El fondo inicial no puede ser negativo')

  const id = db.transaction(() => {
    const existing = db.prepare(
      "SELECT id FROM cash_sessions WHERE register_id = ? AND status = 'open'"
    ).get(register_id)
    if (existing) throw new Error(`${register.name} ya está abierta`)

    return db.prepare(
      'INSERT INTO cash_sessions (register_id, user_id, opening_amount_cents) VALUES (?, ?, ?)'
    ).run(register_id, user_id, opening).lastInsertRowid
  })()

  return getById(id)
}

const METHODS = ['efectivo', 'tarjeta', 'transferencia', 'credito']
const zeroes = () => Object.fromEntries(METHODS.map(m => [m, 0]))

/**
 * Lo que debería haber en caja, por forma de pago:
 *  efectivo      = fondo inicial + ventas en efectivo + anticipos de ventas a crédito + abonos en efectivo
 *  tarjeta       = ventas con tarjeta + abonos con tarjeta
 *  transferencia = ventas por transferencia + abonos por transferencia
 *  credito       = lo que quedó fiado en ventas a crédito
 */
function computeSummary(db, session) {
  const salesRows = db.prepare(`
    SELECT payment_method, COUNT(*) AS n, SUM(total_cents) AS total, SUM(paid_cents) AS paid
    FROM sales
    WHERE cash_session_id = ? AND status = 'completed'
    GROUP BY payment_method
  `).all(session.id)

  const paymentRows = db.prepare(`
    SELECT method, COUNT(*) AS n, SUM(amount_cents) AS total
    FROM customer_payments
    WHERE cash_session_id = ?
    GROUP BY method
  `).all(session.id)

  const counts = db.prepare(`
    SELECT
      COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled,
      COUNT(*) FILTER (WHERE status = 'pending')   AS pending
    FROM sales WHERE cash_session_id = ?
  `).get(session.id)

  const sales = zeroes()
  let tickets = 0
  let creditDown = 0
  for (const r of salesRows) {
    sales[r.payment_method] = r.total
    tickets += r.n
    if (r.payment_method === 'credito') creditDown = r.paid
  }

  const abonos = zeroes()
  for (const r of paymentRows) abonos[r.method] = r.total

  const expected = {
    efectivo:      session.opening_amount_cents + sales.efectivo + creditDown + abonos.efectivo,
    tarjeta:       sales.tarjeta + abonos.tarjeta,
    transferencia: sales.transferencia + abonos.transferencia,
    credito:       sales.credito - creditDown,
  }

  return {
    opening_cents: session.opening_amount_cents,
    sales_by_method: sales,
    credit_down_payments_cents: creditDown,
    customer_payments: abonos,
    expected,
    expected_total: METHODS.reduce((s, m) => s + expected[m], 0),
    total_sales_cents: METHODS.reduce((s, m) => s + sales[m], 0),
    tickets_count: tickets,
    cancelled_count: counts.cancelled,
    pending_count: counts.pending,
  }
}

// Las sesiones cerradas usan la foto guardada al cerrar; las abiertas se calculan al momento.
function withSummary(session) {
  if (session.summary_json) return { ...session, summary: JSON.parse(session.summary_json) }
  return { ...session, summary: computeSummary(getDB(), session) }
}

function summary(sessionId) {
  return getById(sessionId).summary
}

/**
 * declared: lo que el cajero cuenta / reporta por forma de pago.
 * El efectivo declarado incluye el fondo inicial (es todo lo que hay en el cajón).
 */
function close({ session_id, declared = {}, notes = null, user_id = null }) {
  const db = getDB()

  const id = db.transaction(() => {
    const session = db.prepare("SELECT * FROM cash_sessions WHERE id = ? AND status = 'open'").get(session_id)
    if (!session) throw new Error('La caja no existe o ya fue cerrada')

    const base = computeSummary(db, session)
    const decl = Object.fromEntries(METHODS.map(m => [m, Math.max(0, Math.round(Number(declared[m]) || 0))]))
    const difference = Object.fromEntries(METHODS.map(m => [m, decl[m] - base.expected[m]]))
    const declaredTotal = METHODS.reduce((s, m) => s + decl[m], 0)

    const now = db.prepare("SELECT datetime('now', 'localtime') AS now").get().now
    const snapshot = {
      ...base,
      declared: decl,
      declared_total: declaredTotal,
      difference,
      difference_total: declaredTotal - base.expected_total,
      closed_at: now,
    }

    db.prepare(`
      UPDATE cash_sessions
      SET status = 'closed', closed_at = ?, closed_by = ?,
          closing_amount_cents = ?, expected_amount_cents = ?, difference_cents = ?,
          notes = ?, summary_json = ?
      WHERE id = ?
    `).run(
      now, user_id ?? session.user_id,
      declaredTotal, base.expected_total, snapshot.difference_total,
      notes ? String(notes).trim() || null : null, JSON.stringify(snapshot), session_id
    )
    return session_id
  })()

  return getById(id)
}

module.exports = { getActive, getOpen, getAll, getById, open, close, summary }
