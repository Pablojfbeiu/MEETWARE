const { getDB } = require('../db/database')
const { applyMovement } = require('./inventory')
const { round3 } = require('./helpers')

// Las entradas se capturan a mano, producto por producto. Las viejas (media res, canal...)
// conservan su piece_type y su merma para poder consultarlas.
const MANUAL = 'Entrada'

/**
 * items: [{ product_id, quantity, unit_cost_cents }]
 * quantity va en la unidad del producto (kg o piezas). El costo es opcional:
 * sin costo, el producto conserva el que ya tenía.
 */
function register({ supplier = null, notes = null, created_by = null, items = [] }) {
  const db = getDB()
  if (!Array.isArray(items) || items.length === 0) throw new Error('Agrega al menos un producto')

  const getProduct = db.prepare('SELECT * FROM products WHERE id = ?')
  const lines = items.map(item => {
    const p = getProduct.get(item.product_id)
    if (!p || !p.active) throw new Error('Uno de los productos ya no existe en el catálogo')

    const quantity = round3(item.quantity)
    if (!(quantity > 0)) throw new Error(`Escribe cuánto entró de ${p.name}`)
    if (p.unit !== 'kg' && !Number.isInteger(quantity)) throw new Error(`${p.name} se captura en piezas completas`)

    let unitCost = null
    if (item.unit_cost_cents != null && item.unit_cost_cents !== '') {
      unitCost = Math.round(Number(item.unit_cost_cents))
      if (!Number.isFinite(unitCost) || unitCost < 0) throw new Error(`El costo de ${p.name} no es válido`)
      if (unitCost === 0) unitCost = null
    }
    return {
      product_id: p.id, unit: p.unit, quantity, unitCost,
      cost_cents: unitCost == null ? 0 : Math.round(quantity * unitCost),
    }
  })

  const total = lines.reduce((s, l) => s + l.cost_cents, 0)
  const kilos = round3(lines.reduce((s, l) => s + (l.unit === 'kg' ? l.quantity : 0), 0))

  const insertItem = db.prepare(
    'INSERT INTO purchase_items (purchase_id, product_id, weight_kg, cost_cents) VALUES (?, ?, ?, ?)'
  )
  const setCost = db.prepare('UPDATE products SET cost_cents = ? WHERE id = ?')

  const purchaseId = db.transaction(() => {
    const id = db.prepare(`
      INSERT INTO purchases (supplier, piece_type, gross_weight_kg, total_cost_cents, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      supplier ? String(supplier).trim() || null : null,
      MANUAL, kilos, total,
      notes ? String(notes).trim() || null : null, created_by
    ).lastInsertRowid

    for (const line of lines) {
      insertItem.run(id, line.product_id, line.quantity, line.cost_cents)

      if (line.unitCost != null) {
        // Costo promedio ponderado con la existencia que ya había.
        const p = getProduct.get(line.product_id)
        const onHand = Math.max(0, p.stock)
        setCost.run(
          onHand > 0 && p.cost_cents > 0
            ? Math.round((onHand * p.cost_cents + line.cost_cents) / (onHand + line.quantity))
            : line.unitCost,
          line.product_id
        )
      }

      applyMovement(db, {
        product_id: line.product_id, quantity: line.quantity, type: 'entrada',
        ref_type: 'purchase', ref_id: id, unit_cost_cents: line.unitCost, user_id: created_by,
      })
    }

    return id
  })()

  return getById(purchaseId)
}

// purchase_items.weight_kg guarda la cantidad en la unidad del producto (kg o piezas).
const ITEMS_SQL = `
  SELECT pi.*, pi.weight_kg AS quantity, pr.name AS product_name, pr.unit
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

module.exports = { register, getAll, getById }
