const { getDB } = require('../db/database')
const { applyMovement } = require('./inventory')
const { attachPricing, setPricesAndCodes } = require('./priceLists')
const { round3 } = require('./helpers')

function getAll({ includeInactive = false } = {}) {
  const db = getDB()
  const where = includeInactive ? '' : 'WHERE active = 1'
  return attachPricing(db, db.prepare(`SELECT * FROM products ${where} ORDER BY active DESC, category, name`).all())
}

function getById(id) {
  const db = getDB()
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id)
  return p ? attachPricing(db, [p])[0] : undefined
}

function validate({ name, unit, price_cents }, partial = false) {
  if (!partial || name !== undefined) {
    if (!name || !String(name).trim()) throw new Error('Escribe el nombre del corte')
  }
  if (!partial || unit !== undefined) {
    if (!['kg', 'pieza'].includes(unit)) throw new Error('Unidad inválida')
  }
  if (!partial || price_cents !== undefined) {
    if (!Number.isInteger(price_cents) || price_cents < 0) throw new Error('Precio inválido')
  }
}

function create(data) {
  validate(data)
  const db = getDB()
  const {
    name, category = null, unit, price_cents, stock = 0, min_stock = 0, cost_cents = 0,
    code, alt_codes, prices, source_ref = null, active = 1,
  } = data

  const id = db.transaction(() => {
    const newId = db.prepare(`
      INSERT INTO products (name, category, unit, price_cents, stock, min_stock, cost_cents, source_ref, active)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(String(name).trim(), category, unit, price_cents, Math.max(0, round3(min_stock)),
      Math.max(0, Math.round(cost_cents)), source_ref, active ? 1 : 0).lastInsertRowid

    setPricesAndCodes(db, newId, { code, alt_codes, prices })

    // La existencia inicial también queda en el kardex.
    const initial = round3(stock)
    if (initial !== 0) {
      applyMovement(db, { product_id: newId, quantity: initial, type: 'inicial', reason: 'Alta en catálogo' })
    }
    return newId
  })()

  return getById(id)
}

function update(id, data) {
  validate(data, true)
  const db = getDB()
  const {
    name, category, unit, price_cents, stock, min_stock, cost_cents, active, user_id = null,
    code, alt_codes, prices,
  } = data

  const fields = []
  const values = []

  if (name        !== undefined) { fields.push('name = ?');        values.push(String(name).trim()) }
  if (category    !== undefined) { fields.push('category = ?');    values.push(category) }
  if (unit        !== undefined) { fields.push('unit = ?');        values.push(unit) }
  if (price_cents !== undefined) { fields.push('price_cents = ?'); values.push(price_cents) }
  if (min_stock   !== undefined) { fields.push('min_stock = ?');   values.push(Math.max(0, round3(min_stock))) }
  if (cost_cents  !== undefined) { fields.push('cost_cents = ?');  values.push(Math.max(0, Math.round(cost_cents))) }
  if (active      !== undefined) { fields.push('active = ?');      values.push(active) }

  db.transaction(() => {
    if (fields.length) {
      fields.push("updated_at = datetime('now', 'localtime')")
      db.prepare(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`).run(...values, id)
    }

    setPricesAndCodes(db, id, { code, alt_codes, prices })

    // Cambiar la existencia a mano se registra como ajuste, nunca se sobrescribe en silencio.
    if (stock !== undefined) {
      const current = getById(id)
      const diff = round3(Number(stock) - current.stock)
      if (diff !== 0) {
        applyMovement(db, {
          product_id: id, quantity: diff, type: 'ajuste', reason: 'Ajuste desde catálogo', user_id,
        })
      }
    }
  })()

  return getById(id)
}

function remove(id) {
  getDB()
    .prepare("UPDATE products SET active = 0, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(id)
  return { ok: true }
}

module.exports = { getAll, getById, create, update, remove }
