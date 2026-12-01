const { getDB } = require('../db/database')

function getAll() {
  return getDB()
    .prepare('SELECT * FROM customers WHERE active = 1 ORDER BY name')
    .all()
}

function getById(id) {
  return getDB().prepare('SELECT * FROM customers WHERE id = ?').get(id)
}

function create(data) {
  const db = getDB()
  const { name, phone = null, address = null, credit_limit_cents = 0, credit_allowed = true } = data
  const result = db.prepare(
    'INSERT INTO customers (name, phone, address, credit_limit_cents, credit_allowed) VALUES (?, ?, ?, ?, ?)'
  ).run(name, phone, address, credit_limit_cents, credit_allowed ? 1 : 0)
  return getById(result.lastInsertRowid)
}

function update(id, data) {
  const db = getDB()
  const { name, phone, address, credit_limit_cents, credit_allowed, active } = data

  const fields = []
  const values = []

  if (name               !== undefined) { fields.push('name = ?');               values.push(name) }
  if (phone              !== undefined) { fields.push('phone = ?');              values.push(phone) }
  if (address            !== undefined) { fields.push('address = ?');            values.push(address) }
  if (credit_limit_cents !== undefined) { fields.push('credit_limit_cents = ?'); values.push(credit_limit_cents) }
  if (credit_allowed     !== undefined) { fields.push('credit_allowed = ?');     values.push(credit_allowed ? 1 : 0) }
  if (active             !== undefined) { fields.push('active = ?');             values.push(active) }

  if (!fields.length) return getById(id)

  values.push(id)
  db.prepare(`UPDATE customers SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  return getById(id)
}

function remove(id) {
  const db = getDB()
  const c = getById(id)
  if (c && c.balance_cents > 0) throw new Error('No se puede eliminar: el cliente tiene saldo pendiente')
  db.prepare('UPDATE customers SET active = 0 WHERE id = ?').run(id)
  return { ok: true }
}

// Registrar un abono (pago a cuenta de crédito) — baja el saldo
function addPayment(data) {
  const db = getDB()
  const {
    customer_id, amount_cents, method = 'efectivo', notes = null, created_by = null,
    cash_session_id = null,
  } = data

  if (!amount_cents || amount_cents <= 0) throw new Error('El monto del abono debe ser mayor a cero')
  if (!['efectivo', 'tarjeta', 'transferencia'].includes(method)) throw new Error('Forma de pago inválida')

  const customer = getById(customer_id)
  if (!customer) throw new Error('Cliente no encontrado')
  if (amount_cents > customer.balance_cents) throw new Error('El abono es mayor que el saldo del cliente')

  // El abono entra al cierre de la caja donde se recibió.
  if (cash_session_id) {
    const s = db.prepare("SELECT id FROM cash_sessions WHERE id = ? AND status = 'open'").get(cash_session_id)
    if (!s) throw new Error('La caja seleccionada está cerrada')
  }

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO customer_payments (customer_id, cash_session_id, amount_cents, method, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(customer_id, cash_session_id, amount_cents, method, notes, created_by)

    const newBalance = Math.max(0, customer.balance_cents - amount_cents)
    db.prepare('UPDATE customers SET balance_cents = ? WHERE id = ?').run(newBalance, customer_id)
  })

  tx()
  return getById(customer_id)
}

// Estado de cuenta: ventas a crédito + abonos como movimientos cronológicos
function getStatement(id) {
  const db = getDB()
  const customer = getById(id)
  if (!customer) throw new Error('Cliente no encontrado')

  const charges = db.prepare(`
    SELECT id, folio, total_cents AS amount_cents, paid_cents, created_at, status
    FROM sales
    WHERE customer_id = ? AND payment_method = 'credito'
    ORDER BY created_at DESC
  `).all(id)

  const payments = db.prepare(`
    SELECT id, amount_cents, method, notes, created_at
    FROM customer_payments
    WHERE customer_id = ?
    ORDER BY created_at DESC
  `).all(id)

  const entries = [
    ...charges.map(c => ({
      type: 'cargo',
      ref: c.folio,
      amount_cents: c.amount_cents - c.paid_cents, // monto fiado
      cancelled: c.status === 'cancelled',
      created_at: c.created_at,
    })),
    ...payments.map(p => ({
      type: 'abono',
      ref: p.method,
      amount_cents: p.amount_cents,
      notes: p.notes,
      created_at: p.created_at,
    })),
  ].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))

  return { customer, entries }
}

module.exports = { getAll, getById, create, update, remove, addPayment, getStatement }
