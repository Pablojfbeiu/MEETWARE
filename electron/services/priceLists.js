const { getDB } = require('../db/database')

// ─── Listas de precios ──────────────────────────────────────────────
// El precio general vive en products.price_cents; cada lista adicional (Mayoreo,
// Restaurantes...) guarda sus precios en product_prices. Si un corte no tiene precio
// en la lista elegida, se cobra al precio general.

function getAll({ includeInactive = false } = {}) {
  return getDB().prepare(`
    SELECT pl.*, (SELECT COUNT(*) FROM product_prices pp WHERE pp.price_list_id = pl.id) AS product_count
    FROM price_lists pl
    ${includeInactive ? '' : 'WHERE pl.active = 1'}
    ORDER BY pl.sort, pl.name
  `).all()
}

function create({ name }) {
  const n = String(name || '').trim()
  if (!n) throw new Error('Escribe el nombre de la lista')
  const db = getDB()
  if (db.prepare('SELECT 1 FROM price_lists WHERE name = ?').get(n)) throw new Error('Ya existe una lista con ese nombre')
  const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM price_lists').get().s
  const id = db.prepare('INSERT INTO price_lists (name, sort) VALUES (?, ?)').run(n, sort).lastInsertRowid
  return db.prepare('SELECT * FROM price_lists WHERE id = ?').get(id)
}

function update(id, { name, active }) {
  const db = getDB()
  if (!db.prepare('SELECT 1 FROM price_lists WHERE id = ?').get(id)) throw new Error('Lista no encontrada')
  if (name !== undefined) {
    const n = String(name).trim()
    if (!n) throw new Error('Escribe el nombre de la lista')
    if (db.prepare('SELECT 1 FROM price_lists WHERE name = ? AND id <> ?').get(n, id)) {
      throw new Error('Ya existe una lista con ese nombre')
    }
    db.prepare('UPDATE price_lists SET name = ? WHERE id = ?').run(n, id)
  }
  if (active !== undefined) db.prepare('UPDATE price_lists SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
  return db.prepare('SELECT * FROM price_lists WHERE id = ?').get(id)
}

function requireActiveList(db, listId) {
  if (listId == null) return null
  const list = db.prepare('SELECT * FROM price_lists WHERE id = ?').get(listId)
  if (!list || !list.active) throw new Error('La lista de precios no está disponible')
  return list
}

// Precio unitario de un corte en una lista (o el general si no tiene precio ahí).
function priceFor(db, product, listId) {
  if (listId == null) return product.price_cents
  const row = db.prepare('SELECT price_cents FROM product_prices WHERE product_id = ? AND price_list_id = ?')
    .get(product.id, listId)
  return row ? row.price_cents : product.price_cents
}

// Agrega { prices: { [listId]: cents }, alt_codes: [] } a cada corte.
function attachPricing(db, rows) {
  if (!rows.length) return rows
  const prices = {}
  for (const r of db.prepare('SELECT product_id, price_list_id, price_cents FROM product_prices').all()) {
    (prices[r.product_id] ||= {})[r.price_list_id] = r.price_cents
  }
  const alts = {}
  for (const r of db.prepare('SELECT product_id, code FROM product_alt_codes ORDER BY code').all()) {
    (alts[r.product_id] ||= []).push(r.code)
  }
  return rows.map(r => ({ ...r, prices: prices[r.id] || {}, alt_codes: alts[r.id] || [] }))
}

// ─── Claves ─────────────────────────────────────────────────────────

const cleanCode = (c) => {
  const s = c == null ? '' : String(c).trim()
  return s || null
}

// Una clave (principal o alterna) solo puede pertenecer a un corte.
function assertCodeFree(db, code, productId) {
  if (!code) return
  const owner =
    db.prepare('SELECT id, name FROM products WHERE code = ? AND id <> ?').get(code, productId ?? -1) ||
    db.prepare(`
      SELECT p.id, p.name FROM product_alt_codes a JOIN products p ON p.id = a.product_id
      WHERE a.code = ? AND a.product_id <> ?
    `).get(code, productId ?? -1)
  if (owner) throw new Error(`La clave ${code} ya es de ${owner.name}`)
}

function setPricesAndCodes(db, productId, { code, alt_codes, prices }) {
  if (code !== undefined) {
    const c = cleanCode(code)
    assertCodeFree(db, c, productId)
    db.prepare('UPDATE products SET code = ? WHERE id = ?').run(c, productId)
  }
  if (alt_codes !== undefined) {
    const codes = [...new Set((alt_codes || []).map(cleanCode).filter(Boolean))]
    const own = db.prepare('SELECT code FROM products WHERE id = ?').get(productId)?.code
    db.prepare('DELETE FROM product_alt_codes WHERE product_id = ?').run(productId)
    for (const c of codes) {
      if (c === own) continue
      assertCodeFree(db, c, productId)
      db.prepare('INSERT INTO product_alt_codes (code, product_id) VALUES (?, ?)').run(c, productId)
    }
  }
  if (prices !== undefined) {
    const upsert = db.prepare(`
      INSERT INTO product_prices (product_id, price_list_id, price_cents) VALUES (?, ?, ?)
      ON CONFLICT(product_id, price_list_id) DO UPDATE SET price_cents = excluded.price_cents
    `)
    const del = db.prepare('DELETE FROM product_prices WHERE product_id = ? AND price_list_id = ?')
    for (const [listId, cents] of Object.entries(prices || {})) {
      if (cents == null || cents === '') { del.run(productId, Number(listId)); continue }
      const v = Math.round(Number(cents))
      if (!Number.isFinite(v) || v < 0) throw new Error('Precio inválido en lista de precios')
      upsert.run(productId, Number(listId), v)
    }
  }
}

module.exports = {
  getAll, create, update, requireActiveList, priceFor, attachPricing, setPricesAndCodes, assertCodeFree, cleanCode,
}
