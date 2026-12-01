const { getDB } = require('../db/database')
const { localDate, PAYMENT_METHODS } = require('./helpers')

// Las ventas cuentan el día en que se cobraron (una orden puede crearse antes).
const SALE_DAY = 'date(COALESCE(s.completed_at, s.created_at))'

function summary(db, from, to) {
  const totals = db.prepare(`
    SELECT
      COUNT(*) FILTER (WHERE s.status = 'completed') AS sales_count,
      COUNT(*) FILTER (WHERE s.status = 'cancelled') AS cancelled_count,
      COALESCE(SUM(s.total_cents) FILTER (WHERE s.status = 'completed'), 0) AS total_cents
    FROM sales s
    WHERE ${SALE_DAY} BETWEEN date(?) AND date(?)
  `).get(from, to)

  const cost = db.prepare(`
    SELECT COALESCE(SUM(ROUND(si.quantity * si.unit_cost_cents)), 0) AS cost_cents
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'completed' AND ${SALE_DAY} BETWEEN date(?) AND date(?)
  `).get(from, to)

  const byPayment = db.prepare(`
    SELECT s.payment_method, SUM(s.total_cents) AS total_cents, COUNT(*) AS count
    FROM sales s
    WHERE s.status = 'completed' AND ${SALE_DAY} BETWEEN date(?) AND date(?)
    GROUP BY s.payment_method
    ORDER BY total_cents DESC
  `).all(from, to)

  // Utilidad = venta − costo promedio al momento de vender. Si algún renglón no tenía costo,
  // la utilidad de ese corte no es confiable y se marca.
  const topProducts = db.prepare(`
    SELECT
      si.product_id,
      si.product_name,
      si.unit,
      SUM(si.quantity)       AS total_qty,
      SUM(si.subtotal_cents) AS total_cents,
      SUM(ROUND(si.quantity * si.unit_cost_cents)) AS cost_cents,
      MIN(si.unit_cost_cents) > 0 AS cost_known
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'completed' AND ${SALE_DAY} BETWEEN date(?) AND date(?)
    GROUP BY si.product_id
    ORDER BY total_cents DESC
    LIMIT 15
  `).all(from, to).map(p => ({
    ...p,
    cost_known: !!p.cost_known,
    profit_cents: p.total_cents - p.cost_cents,
  }))

  const purchases = db.prepare(`
    SELECT COUNT(*) AS count,
           COALESCE(SUM(gross_weight_kg - waste_kg), 0) AS kg,
           COALESCE(SUM(total_cost_cents), 0)           AS cost_cents
    FROM purchases
    WHERE date(created_at) BETWEEN date(?) AND date(?)
  `).get(from, to)

  const waste = db.prepare(`
    SELECT COALESCE(SUM(-m.quantity), 0) AS kg,
           COALESCE(SUM(ROUND(-m.quantity * COALESCE(m.unit_cost_cents, 0))), 0) AS cost_cents
    FROM inventory_movements m
    WHERE m.type = 'merma' AND date(m.created_at) BETWEEN date(?) AND date(?)
  `).get(from, to)

  return {
    ...totals,
    cost_cents: cost.cost_cents,
    profit_cents: totals.total_cents - cost.cost_cents,
    by_payment: byPayment,
    top_products: topProducts,
    purchases,
    manual_waste: waste,
  }
}

function daily(date) {
  const d = date || localDate()
  return { date: d, from: d, to: d, ...summary(getDB(), d, d) }
}

function range(from, to) {
  const db = getDB()

  const byDay = db.prepare(`
    SELECT
      ${SALE_DAY}        AS day,
      COUNT(*)           AS sales_count,
      SUM(s.total_cents) AS total_cents
    FROM sales s
    WHERE ${SALE_DAY} BETWEEN date(?) AND date(?) AND s.status = 'completed'
    GROUP BY day
    ORDER BY day
  `).all(from, to)

  return { from, to, ...summary(db, from, to), by_day: byDay }
}

// Ventas por día y forma de pago (la foto que cada sucursal manda a la matriz).
// Solo trae los días con movimiento; los totales cuadran con summary().
function dailyBreakdown(from, to) {
  const rows = getDB().prepare(`
    SELECT ${SALE_DAY} AS day, s.status, s.payment_method, COUNT(*) AS n, COALESCE(SUM(s.total_cents), 0) AS total
    FROM sales s
    WHERE s.status IN ('completed', 'cancelled') AND ${SALE_DAY} BETWEEN date(?) AND date(?)
    GROUP BY day, s.status, s.payment_method
    ORDER BY day
  `).all(from, to)

  const days = new Map()
  for (const r of rows) {
    if (!days.has(r.day)) {
      days.set(r.day, {
        date: r.day, total_cents: 0, sales_count: 0, cancelled_count: 0,
        by_payment: Object.fromEntries(PAYMENT_METHODS.map(m => [m, 0])),
      })
    }
    const d = days.get(r.day)
    if (r.status === 'cancelled') { d.cancelled_count += r.n; continue }
    d.total_cents += r.total
    d.sales_count += r.n
    if (r.payment_method) d.by_payment[r.payment_method] = (d.by_payment[r.payment_method] || 0) + r.total
  }
  return [...days.values()]
}

module.exports = { daily, range, dailyBreakdown }
