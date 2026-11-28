const { getDB } = require('../db/database')
const { applyMovement } = require('./inventory')
const { round3 } = require('./helpers')

/**
 * Reparte el costo total de la pieza entre los cortes según su valor de venta
 * (kg × precio). Así el filete absorbe más costo que el hueso, y la merma
 * queda incluida en el costo de lo que sí se vende.
 * Método de residuo mayor: la suma siempre cuadra al centavo.
 */
function allocateCost(totalCents, lines) {
  const weights = lines.map(l => l.weight_kg * l.price_cents)
  const base = weights.reduce((s, w) => s + w, 0)
  const shares = base > 0 ? weights : lines.map(l => l.weight_kg)
  const shareTotal = shares.reduce((s, w) => s + w, 0)
  if (shareTotal <= 0) return lines.map(() => 0)

  const exact = shares.map(w => (totalCents * w) / shareTotal)
  const floors = exact.map(Math.floor)
  let remainder = totalCents - floors.reduce((s, v) => s + v, 0)
  const order = exact
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac)
  for (const { i } of order) {
    if (remainder <= 0) break
    floors[i] += 1
    remainder -= 1
  }
  return floors
}

function register(data) {
  const db = getDB()
  const {
    supplier = null,
    piece_type,
    gross_weight_kg,
    total_cost_cents,
    notes = null,
    created_by = null,
    items = [],
  } = data

  const gross = round3(gross_weight_kg)
  const cost = Math.round(Number(total_cost_cents))
  if (!piece_type || !String(piece_type).trim()) throw new Error('Indica el tipo de pieza')
  if (!(gross > 0)) throw new Error('El peso bruto debe ser mayor a cero')
  if (!Number.isFinite(cost) || cost < 0) throw new Error('El costo no es válido')
  if (!Array.isArray(items) || items.length === 0) throw new Error('Agrega al menos un corte')

  const getProduct = db.prepare('SELECT * FROM products WHERE id = ?')
  const lines = items.map(item => {
    const p = getProduct.get(item.product_id)
    if (!p || !p.active) throw new Error('Uno de los cortes ya no existe en el catálogo')
    const weight = round3(item.weight_kg)
    if (!(weight > 0)) throw new Error(`Peso inválido para ${p.name}`)
    return {
      product_id: p.id,
      price_cents: p.price_cents,
      weight_kg: weight,
      waste_kg: Math.max(0, round3(item.waste_kg ?? 0)),
    }
  })

  const net = round3(lines.reduce((s, l) => s + l.weight_kg, 0))
  if (net > gross + 0.01) throw new Error('Los cortes suman más que el peso bruto de la pieza')
  const waste = round3(Math.max(0, gross - net))
  const costs = allocateCost(cost, lines)

  const insertPurchase = db.prepare(`
    INSERT INTO purchases (supplier, piece_type, gross_weight_kg, total_cost_cents, waste_kg, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
  const insertItem = db.prepare(`
    INSERT INTO purchase_items (purchase_id, product_id, weight_kg, waste_kg, cost_cents)
    VALUES (?, ?, ?, ?, ?)
  `)
  const setCost = db.prepare('UPDATE products SET cost_cents = ? WHERE id = ?')

  const purchaseId = db.transaction(() => {
    const id = insertPurchase.run(
      supplier ? String(supplier).trim() || null : null,
      String(piece_type).trim(), gross, cost, waste,
      notes ? String(notes).trim() || null : null, created_by
    ).lastInsertRowid

    lines.forEach((line, idx) => {
      const lineCost = costs[idx]
      insertItem.run(id, line.product_id, line.weight_kg, line.waste_kg, lineCost)

      // Costo promedio ponderado con la existencia que ya había.
      const p = getProduct.get(line.product_id)
      const unitCost = Math.round(lineCost / line.weight_kg)
      const onHand = Math.max(0, p.stock)
      const avgCost = onHand > 0 && p.cost_cents > 0
        ? Math.round((onHand * p.cost_cents + lineCost) / (onHand + line.weight_kg))
        : unitCost
      setCost.run(avgCost, line.product_id)

      applyMovement(db, {
        product_id: line.product_id, quantity: line.weight_kg, type: 'entrada',
        ref_type: 'purchase', ref_id: id, unit_cost_cents: unitCost, user_id: created_by,
      })
    })

    return id
  })()

  return getById(purchaseId)
}

const ITEMS_SQL = `
  SELECT pi.*, pr.name AS product_name, pr.unit
  FROM purchase_items pi
  JOIN products pr ON pr.id = pi.product_id
  WHERE pi.purchase_id = ?
  ORDER BY pi.id
`

function getById(id) {
  const db = getDB()
  const purchase = db.prepare(`
    SELECT p.*, u.name AS created_by_name
    FROM purchases p LEFT JOIN users u ON u.id = p.created_by
    WHERE p.id = ?
  `).get(id)
  if (!purchase) throw new Error('Entrada no encontrada')
  return { ...purchase, items: db.prepare(ITEMS_SQL).all(id) }
}

function getAll(filters = {}) {
  const db = getDB()
  const { date, from, to } = filters
  const conditions = []
  const params = []

  if (date) {
    conditions.push('date(p.created_at) = date(?)')
    params.push(date)
  } else if (from && to) {
    conditions.push('date(p.created_at) BETWEEN date(?) AND date(?)')
    params.push(from, to)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const purchases = db.prepare(`
    SELECT p.*, u.name AS created_by_name
    FROM purchases p
    LEFT JOIN users u ON u.id = p.created_by
    ${where}
    ORDER BY p.created_at DESC, p.id DESC
  `).all(...params)

  const getItems = db.prepare(ITEMS_SQL)
  return purchases.map(p => ({ ...p, items: getItems.all(p.id) }))
}

module.exports = { register, getAll, getById, allocateCost }
