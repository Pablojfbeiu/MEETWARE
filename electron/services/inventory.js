const { getDB } = require('../db/database')
const { localDateTime, round3 } = require('./helpers')
const { attachPricing } = require('./priceLists')

// Días de venta promedio que debe cubrir el stock cuando el corte no tiene mínimo manual.
const AUTO_MIN_DAYS = 2
// Ventana para calcular la venta diaria promedio.
const AVG_WINDOW_DAYS = 14

/**
 * Único punto que modifica products.stock. Debe llamarse dentro de una transacción
 * del servicio que origina el movimiento (venta, entrada, cancelación, ajuste, merma).
 * quantity es con signo: + entra, − sale.
 */
function applyMovement(db, {
  product_id, quantity, type,
  ref_type = null, ref_id = null, reason = null, user_id = null, unit_cost_cents = null,
}) {
  const product = db.prepare('SELECT id, stock, cost_cents FROM products WHERE id = ?').get(product_id)
  if (!product) throw new Error(`Corte ${product_id} no encontrado`)

  const qty = round3(quantity)
  const after = round3(product.stock + qty)

  db.prepare("UPDATE products SET stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?")
    .run(after, product_id)

  db.prepare(`
    INSERT INTO inventory_movements
      (product_id, type, quantity, stock_after, unit_cost_cents, ref_type, ref_id, reason, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    product_id, type, qty, after,
    unit_cost_cents ?? product.cost_cents, ref_type, ref_id, reason, user_id
  )

  return after
}

// Días de historial para el promedio: 14, o menos si el negocio empezó a vender hace poco.
function windowDays(db) {
  const { elapsed } = db.prepare(`
    SELECT julianday('now', 'localtime') - julianday(MIN(completed_at)) AS elapsed
    FROM sales WHERE status = 'completed'
  `).get()
  if (elapsed == null) return AVG_WINDOW_DAYS
  return Math.min(AVG_WINDOW_DAYS, Math.max(1, Math.ceil(elapsed)))
}

function getStock() {
  const db = getDB()
  const days = windowDays(db)
  const since = localDateTime(`-${days} days`)

  const rows = db.prepare(`
    SELECT p.id, p.code, p.name, p.category, p.unit, p.price_cents, p.cost_cents, p.stock, p.min_stock,
           COALESCE(v.qty, 0)  AS sold_window,
           e.last_entry_at,
           EXISTS (SELECT 1 FROM inventory_movements m WHERE m.product_id = p.id) AS has_activity
    FROM products p
    LEFT JOIN (
      SELECT si.product_id, SUM(si.quantity) AS qty
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.status = 'completed' AND s.completed_at >= ?
      GROUP BY si.product_id
    ) v ON v.product_id = p.id
    LEFT JOIN (
      SELECT product_id, MAX(created_at) AS last_entry_at
      FROM inventory_movements
      WHERE type = 'entrada'
      GROUP BY product_id
    ) e ON e.product_id = p.id
    WHERE p.active = 1
    ORDER BY p.category, p.name
  `).all(since)

  return attachPricing(db, rows).map(r => {
    const avgDaily = round3(r.sold_window / days)
    const autoMin = round3(avgDaily * AUTO_MIN_DAYS)
    const effectiveMin = r.min_stock > 0 ? r.min_stock : autoMin
    const status =
      r.stock <= 0 ? 'agotado'
      : effectiveMin > 0 && r.stock <= effectiveMin ? 'bajo'
      : 'ok'
    const onHand = Math.max(0, r.stock)
    return {
      ...r,
      has_activity: !!r.has_activity,
      avg_daily: avgDaily,
      effective_min: effectiveMin,
      min_is_auto: !(r.min_stock > 0),
      days_left: avgDaily > 0 ? Math.round((onHand / avgDaily) * 10) / 10 : null,
      status,
      value_cents: Math.round(onHand * r.price_cents),
      cost_value_cents: Math.round(onHand * r.cost_cents),
    }
  })
}

function getAlerts() {
  const items = getStock().filter(p =>
    p.status !== 'ok' && (p.has_activity || p.stock !== 0)
  )
  return { count: items.length, items }
}

function getMovements(filters = {}) {
  const db = getDB()
  const { product_id, type, from, to, limit = 500 } = filters
  const where = []
  const params = []

  if (product_id) { where.push('m.product_id = ?'); params.push(product_id) }
  if (type)       { where.push('m.type = ?');       params.push(type) }
  if (from)       { where.push('date(m.created_at) >= date(?)'); params.push(from) }
  if (to)         { where.push('date(m.created_at) <= date(?)'); params.push(to) }

  params.push(limit)
  return db.prepare(`
    SELECT m.*, p.name AS product_name, p.unit, u.name AS user_name,
           CASE m.ref_type
             WHEN 'sale'     THEN (SELECT folio FROM sales WHERE id = m.ref_id)
             WHEN 'purchase' THEN (SELECT piece_type FROM purchases WHERE id = m.ref_id)
           END AS ref_label
    FROM inventory_movements m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN users u ON u.id = m.user_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT ?
  `).all(...params)
}

// Conteo físico: el usuario captura lo que realmente hay y el sistema registra la diferencia.
function adjust({ product_id, counted, reason = null, user_id = null }) {
  const db = getDB()
  const value = Number(counted)
  if (!Number.isFinite(value) || value < 0) throw new Error('La existencia contada debe ser 0 o mayor')

  const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(product_id)
  if (!product) throw new Error('Corte no encontrado')

  const diff = round3(value - product.stock)
  if (diff === 0) return { product_id, stock: product.stock, difference: 0 }

  const stock = db.transaction(() => applyMovement(db, {
    product_id, quantity: diff, type: 'ajuste',
    reason: reason || 'Conteo físico', user_id,
  }))()

  return { product_id, stock, difference: diff }
}

// Merma fuera de una entrada: carne que se echó a perder, recortes, devoluciones, etc.
function registerWaste({ product_id, quantity, reason, user_id = null }) {
  const db = getDB()
  const qty = round3(quantity)
  if (!(qty > 0)) throw new Error('La merma debe ser mayor a cero')
  if (!reason || !String(reason).trim()) throw new Error('Indica el motivo de la merma')

  const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(product_id)
  if (!product) throw new Error('Corte no encontrado')

  const stock = db.transaction(() => applyMovement(db, {
    product_id, quantity: -qty, type: 'merma', reason: String(reason).trim(), user_id,
  }))()

  return { product_id, stock }
}

/**
 * Rendimiento aprendido: cómo se han repartido en cortes las últimas entradas
 * del mismo tipo de pieza. pct = kg del corte / kg brutos (ponderado por peso).
 */
function suggestYield(pieceType, limit = 5) {
  const db = getDB()
  const purchases = db.prepare(`
    SELECT id, gross_weight_kg FROM purchases
    WHERE piece_type = ? AND gross_weight_kg > 0
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(pieceType, limit)

  if (purchases.length === 0) return { piece_type: pieceType, samples: 0, waste_pct: 0, items: [] }

  const grossTotal = purchases.reduce((s, p) => s + p.gross_weight_kg, 0)
  const ids = purchases.map(p => p.id)
  const rows = db.prepare(`
    SELECT pi.product_id, pr.name AS product_name, SUM(pi.weight_kg) AS kg
    FROM purchase_items pi
    JOIN products pr ON pr.id = pi.product_id
    WHERE pi.purchase_id IN (${ids.map(() => '?').join(',')})
      AND pr.active = 1 AND pr.unit = 'kg'
    GROUP BY pi.product_id
    ORDER BY kg DESC
  `).all(...ids)

  const netTotal = rows.reduce((s, r) => s + r.kg, 0)
  return {
    piece_type: pieceType,
    samples: purchases.length,
    waste_pct: Math.max(0, 1 - netTotal / grossTotal),
    items: rows.map(r => ({
      product_id: r.product_id,
      product_name: r.product_name,
      pct: r.kg / grossTotal,
    })),
  }
}

module.exports = {
  applyMovement, getStock, getAlerts, getMovements, adjust, registerWaste, suggestYield,
  AUTO_MIN_DAYS,
}
