const { getDB } = require('../db/database')

// Tablas de la red del local. Dos tipos:
//  - despacho: manda órdenes a su caja. Si la caja es de pedidos, levanta pedidos (domicilio / recoger).
//  - preparacion: lista los pedidos de su caja de pedidos para prepararlos e imprimir la comanda.
const KINDS = ['despacho', 'preparacion']

const SELECT = `
  SELECT st.*, r.name AS register_name, r.kind AS register_kind, r.active AS register_active
  FROM stations st
  JOIN registers r ON r.id = st.register_id
`

// Quién puede entrar a cada tabla con su PIN.
function allowedRoles(station) {
  if (station.kind === 'preparacion') return ['carnicero', 'admin']
  if (station.register_kind === 'pedidos') return ['carnicero', 'cajero', 'admin'] // la cajera de pedidos
  return ['carnicero', 'admin']
}

function getAll({ includeInactive = false } = {}) {
  return getDB().prepare(`${SELECT} ${includeInactive ? '' : 'WHERE st.active = 1'} ORDER BY st.name`).all()
}

function getById(id) {
  const st = getDB().prepare(`${SELECT} WHERE st.id = ?`).get(id)
  if (!st) throw new Error('Tabla no encontrada')
  return st
}

function requireRegister(db, registerId, kind) {
  const reg = db.prepare('SELECT * FROM registers WHERE id = ?').get(registerId)
  if (!reg) throw new Error('Elige la caja a la que manda órdenes esta tabla')
  if (!reg.active) throw new Error('Esa caja está deshabilitada')
  if (kind === 'preparacion' && reg.kind !== 'pedidos') {
    throw new Error('Una tabla de preparación necesita una caja de pedidos')
  }
  return reg
}

function requireKind(kind) {
  if (!KINDS.includes(kind)) throw new Error('Tipo de tabla inválido')
  return kind
}

function create({ name, register_id, kind = 'despacho' }) {
  const n = String(name || '').trim()
  if (!n) throw new Error('Escribe el nombre de la tabla')
  const db = getDB()
  requireKind(kind)
  requireRegister(db, register_id, kind)
  if (db.prepare('SELECT 1 FROM stations WHERE name = ?').get(n)) throw new Error('Ya existe una tabla con ese nombre')
  const id = db.prepare('INSERT INTO stations (name, register_id, kind) VALUES (?, ?, ?)').run(n, register_id, kind).lastInsertRowid
  return getById(id)
}

function update(id, { name, register_id, active, kind }) {
  const db = getDB()
  const current = getById(id)
  if (name !== undefined) {
    const n = String(name).trim()
    if (!n) throw new Error('Escribe el nombre de la tabla')
    if (db.prepare('SELECT 1 FROM stations WHERE name = ? AND id <> ?').get(n, id)) throw new Error('Ya existe una tabla con ese nombre')
    db.prepare('UPDATE stations SET name = ? WHERE id = ?').run(n, id)
  }
  if (register_id !== undefined || kind !== undefined) {
    const k = requireKind(kind ?? current.kind)
    const reg = register_id ?? current.register_id
    requireRegister(db, reg, k)
    db.prepare('UPDATE stations SET register_id = ?, kind = ? WHERE id = ?').run(reg, k, id)
  }
  if (active !== undefined) db.prepare('UPDATE stations SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
  return getById(id)
}

module.exports = { KINDS, allowedRoles, getAll, getById, create, update }
