/**
 * Importa el catálogo de artículos de una base de exportación de Microsip (.FDB):
 * artículos, claves (principal y alternas), línea → categoría, unidad y listas de precios.
 * No toca existencias ni costos (la exportación de Microsip no los trae).
 */
const { getDB } = require('../db/database')
const { readTables } = require('./microsip/fdbReader')
const { setPricesAndCodes, assertCodeFree } = require('./priceLists')

const TABLES = ['ARTICULOS', 'CLAVES_ARTICULOS', 'PRECIOS_ARTICULOS', 'MAPEO_IDS', 'VERSION_DB_EXP']
const BASE_LIST = 'Precio de lista'
const PRINCIPAL = 'Clave principal'
const HIGH_PRICE_CENTS = 100000 // $1,000: arriba de esto probablemente es precio por pieza

const CATEGORY_NAMES = { CREMERIA: 'Cremería', CARNICERIA: 'Carnicería', SALCHICHONERIA: 'Salchichonería' }

const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase())
const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim()
const cents = (v) => Math.round(Number(v || 0) * 100)

function normalizeUnit(raw, weighed) {
  const u = String(raw || '').trim().toUpperCase()
  if (['KG', 'KGS', 'KILO', 'KILOS'].includes(u)) return { unit: 'kg', guessed: false }
  if (['PZ', 'PZA', 'PZAS', 'PIEZA', 'PIEZAS', 'PAQ', 'PQ'].includes(u)) return { unit: 'pieza', guessed: false }
  return { unit: weighed ? 'kg' : 'pieza', guessed: true }
}

/** Convierte las tablas de Microsip en artículos listos para Meetware + avisos. Función pura. */
function buildPlan(tables) {
  const mapeo = new Map((tables.MAPEO_IDS || []).map(m => [`${m.TIPO_OBJETO}:${m.OBJETO_ID}`, cleanName(m.NOMBRE)]))
  const name = (tipo, id) => mapeo.get(`${tipo}:${id}`)

  const codesBy = new Map()
  for (const c of tables.CLAVES_ARTICULOS || []) {
    const code = cleanName(c.CLAVE_ARTICULO)
    if (!code) continue
    if (!codesBy.has(c.ARTICULO_ID)) codesBy.set(c.ARTICULO_ID, [])
    codesBy.get(c.ARTICULO_ID).push({ code, principal: name('ROLCVEART', c.ROL_CLAVE_ART_ID) === PRINCIPAL })
  }

  const pricesBy = new Map()
  for (const p of tables.PRECIOS_ARTICULOS || []) {
    const list = name('PRECIO_EMP', p.PRECIO_EMPRESA_ID) || `Lista ${p.PRECIO_EMPRESA_ID}`
    if (!pricesBy.has(p.ARTICULO_ID)) pricesBy.set(p.ARTICULO_ID, {})
    pricesBy.get(p.ARTICULO_ID)[list] = cents(p.PRECIO)
  }

  const issues = []
  const items = []
  const listNames = new Set()

  for (const a of tables.ARTICULOS || []) {
    const nombre = cleanName(a.NOMBRE)
    const codes = codesBy.get(a.ARTICULO_ID) || []
    const code = (codes.find(c => c.principal) || codes[0])?.code || cleanName(a.CLAVE_PPAL) || null
    const altCodes = codes.map(c => c.code).filter(c => c !== code)
    const prices = pricesBy.get(a.ARTICULO_ID) || {}
    const base = prices[BASE_LIST] || 0
    const { unit, guessed } = normalizeUnit(a.UNIDAD_VENTA, a.ES_PESO_VARIABLE === 'S')
    const linea = name('LINART', a.LINEA_ARTICULO_ID)
    const ref = { articulo: nombre || `(sin nombre #${a.ARTICULO_ID})`, clave: code }
    const warn = (kind, message, level = 'warn') => issues.push({ level, kind, message, ...ref })

    let active = a.ESTATUS !== 'B'
    if (!active) warn('baja', 'Dado de baja en Microsip: se importa inactivo', 'info')
    if (nombre.length < 2) { active = false; warn('nombre', 'Nombre vacío o de relleno: se importa inactivo') }
    if (!base) { active = false; warn('sin_precio', 'Sin precio de lista: se importa inactivo para no venderlo en $0') }
    if (guessed) warn('unidad', `Unidad "${a.UNIDAD_VENTA ?? ''}" no reconocida: se tomó ${unit === 'kg' ? 'kg (se pesa)' : 'pieza'}`)
    if (!guessed && unit === 'pieza' && a.ES_PESO_VARIABLE === 'S') warn('unidad', 'Va por pieza pero Microsip lo marca como "se pesa"', 'info')
    if (!code) warn('clave', 'Sin clave', 'info')
    if (base > HIGH_PRICE_CENTS && unit === 'kg') warn('precio_alto', `Precio de $${(base / 100).toFixed(2)} por kg: ¿es por pieza?`)

    const extra = {}
    for (const [list, value] of Object.entries(prices)) {
      if (list === BASE_LIST) continue
      if (!value) { warn('precio_cero', `"${list}" en $0: no se importa ese precio`, 'info'); continue }
      if (base && value > base && list !== 'Precio mínimo') {
        warn('precio_mayor', `"${list}" ($${(value / 100).toFixed(2)}) es mayor que el precio de lista ($${(base / 100).toFixed(2)})`)
      }
      extra[list] = value
      listNames.add(list)
    }

    items.push({
      source_ref: `microsip:${a.ARTICULO_ID}`,
      name: nombre || `Artículo ${a.ARTICULO_ID}`,
      category: linea ? CATEGORY_NAMES[linea.toUpperCase()] || titleCase(linea) : null,
      unit,
      price_cents: base,
      code,
      alt_codes: altCodes,
      prices: extra,
      active,
    })
  }

  return {
    version: tables.VERSION_DB_EXP?.[0]?.VERSION_DB ?? null,
    items,
    priceLists: [...listNames].sort(),
    issues,
  }
}

// ─── Contra la BD de Meetware ───────────────────────────────────────

function findExisting(db, item) {
  return (
    db.prepare('SELECT * FROM products WHERE source_ref = ?').get(item.source_ref) ||
    (item.code && db.prepare('SELECT * FROM products WHERE code = ?').get(item.code)) ||
    db.prepare('SELECT * FROM products WHERE lower(name) = lower(?) AND source_ref IS NULL').get(item.name) ||
    null
  )
}

function summarize(plan, db) {
  const existingLists = new Set(db.prepare('SELECT name FROM price_lists').all().map(r => r.name))
  let create = 0, update = 0
  for (const it of plan.items) (findExisting(db, it) ? update++ : create++)
  const byCategory = {}
  for (const it of plan.items) byCategory[it.category || 'Sin línea'] = (byCategory[it.category || 'Sin línea'] || 0) + 1
  return {
    version: plan.version,
    total: plan.items.length,
    active: plan.items.filter(i => i.active).length,
    create,
    update,
    byCategory,
    byUnit: plan.items.reduce((acc, i) => ({ ...acc, [i.unit]: (acc[i.unit] || 0) + 1 }), {}),
    priceLists: plan.priceLists.map(n => ({
      name: n, exists: existingLists.has(n), products: plan.items.filter(i => n in i.prices).length,
    })),
    issues: plan.issues,
  }
}

function loadPlan(path) {
  const { tables } = readTables(path, TABLES)
  if (!tables.ARTICULOS) throw new Error('Este archivo no tiene la tabla ARTICULOS de Microsip')
  return buildPlan(tables)
}

function preview(path) {
  return summarize(loadPlan(path), getDB())
}

const codeIsFree = (db, code, productId) => {
  try { assertCodeFree(db, code, productId); return true } catch { return false }
}

/**
 * Aplica el plan en una sola transacción. Reimportar es seguro: los artículos se
 * reconocen por su id de Microsip, su clave o su nombre, y se actualizan.
 * No modifica existencias ni costos.
 */
function applyPlan(plan, { updateExisting = true } = {}) {
  const db = getDB()
  const result = { created: 0, updated: 0, skipped: 0, priceListsCreated: 0, codeConflicts: [] }

  db.transaction(() => {
    const listIds = {}
    for (const n of plan.priceLists) {
      let row = db.prepare('SELECT id FROM price_lists WHERE name = ?').get(n)
      if (!row) {
        const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM price_lists').get().s
        row = { id: db.prepare('INSERT INTO price_lists (name, sort) VALUES (?, ?)').run(n, sort).lastInsertRowid }
        result.priceListsCreated++
      }
      listIds[n] = row.id
    }

    for (const it of plan.items) {
      const prices = Object.fromEntries(Object.entries(it.prices).map(([n, v]) => [listIds[n], v]))
      const existing = findExisting(db, it)
      let id
      if (existing) {
        if (!updateExisting) { result.skipped++; continue }
        id = existing.id
        db.prepare(`
          UPDATE products SET name = ?, category = ?, unit = ?, price_cents = ?, active = ?, source_ref = ?,
                 updated_at = datetime('now', 'localtime')
          WHERE id = ?
        `).run(it.name, it.category, it.unit, it.price_cents, it.active ? 1 : 0, it.source_ref, id)
        result.updated++
      } else {
        id = db.prepare(`
          INSERT INTO products (name, category, unit, price_cents, stock, active, source_ref)
          VALUES (?, ?, ?, ?, 0, ?, ?)
        `).run(it.name, it.category, it.unit, it.price_cents, it.active ? 1 : 0, it.source_ref).lastInsertRowid
        result.created++
      }

      // Si una clave ya la usa otro corte de Meetware, se omite (y se reporta) en vez de abortar todo.
      const code = codeIsFree(db, it.code, id) ? it.code : null
      if (it.code && !code) result.codeConflicts.push({ articulo: it.name, clave: it.code })
      const altCodes = it.alt_codes.filter(c => codeIsFree(db, c, id))
      // Sin clave utilizable: un corte existente conserva la que ya tenía.
      setPricesAndCodes(db, id, { code: code || (existing ? undefined : null), alt_codes: altCodes, prices })
    }
  })()

  return result
}

function apply(path, options) {
  return applyPlan(loadPlan(path), options)
}

module.exports = { buildPlan, normalizeUnit, preview, apply, applyPlan, summarize }
