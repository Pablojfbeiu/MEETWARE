const { getDB } = require('../db/database')

// Cajas con su sesión abierta (si la tienen) para el apartado de "cajas habilitadas".
function getAll() {
  return getDB().prepare(`
    SELECT r.*,
           cs.id AS session_id, cs.opened_at, cs.opening_amount_cents,
           cs.user_id AS session_user_id, u.name AS user_name
    FROM registers r
    LEFT JOIN cash_sessions cs ON cs.register_id = r.id AND cs.status = 'open'
    LEFT JOIN users u          ON u.id = cs.user_id
    ORDER BY r.name
  `).all()
}

// Impresora de una caja; si no tiene una propia, la general.
function printerFor(registerId) {
  const db = getDB()
  const own = db.prepare('SELECT printer_name FROM registers WHERE id = ?').get(registerId ?? null)?.printer_name
  const general = db.prepare("SELECT value FROM settings WHERE key = 'printer_name'").get()?.value
  return String(own || general || '').trim()
}

// mostrador = gente que llega al local; pedidos = domicilio o para recoger.
const KINDS = ['mostrador', 'pedidos']

function create({ name, kind = 'mostrador' }) {
  const n = String(name || '').trim()
  if (!n) throw new Error('Escribe el nombre de la caja')
  if (!KINDS.includes(kind)) throw new Error('Tipo de caja inválido')
  const db = getDB()
  if (db.prepare('SELECT 1 FROM registers WHERE name = ?').get(n)) throw new Error('Ya existe una caja con ese nombre')
  const id = db.prepare('INSERT INTO registers (name, kind) VALUES (?, ?)').run(n, kind).lastInsertRowid
  return db.prepare('SELECT * FROM registers WHERE id = ?').get(id)
}

function update(id, { name, active, kind, printer_name, print_terminal_id }) {
  const db = getDB()
  const reg = db.prepare('SELECT * FROM registers WHERE id = ?').get(id)
  if (!reg) throw new Error('Caja no encontrada')

  if (name !== undefined) {
    const n = String(name).trim()
    if (!n) throw new Error('Escribe el nombre de la caja')
    if (db.prepare('SELECT 1 FROM registers WHERE name = ? AND id <> ?').get(n, id)) {
      throw new Error('Ya existe una caja con ese nombre')
    }
    db.prepare('UPDATE registers SET name = ? WHERE id = ?').run(n, id)
  }

  if (printer_name !== undefined) {
    db.prepare('UPDATE registers SET printer_name = ? WHERE id = ?').run(String(printer_name ?? '').trim(), id)
  }

  // Computadora que imprime sus órdenes (null = la principal). Cambiarla no cambia la impresora elegida.
  if (print_terminal_id !== undefined) {
    const t = print_terminal_id === null || print_terminal_id === '' ? null : Number(print_terminal_id)
    if (t !== null && !db.prepare('SELECT 1 FROM terminals WHERE id = ? AND active = 1').get(t)) {
      throw new Error('Esa computadora no está conectada')
    }
    db.prepare('UPDATE registers SET print_terminal_id = ? WHERE id = ?').run(t, id)
  }

  if (kind !== undefined) {
    if (!KINDS.includes(kind)) throw new Error('Tipo de caja inválido')
    if (kind !== 'pedidos' && db.prepare("SELECT 1 FROM stations WHERE register_id = ? AND kind = 'preparacion' AND active = 1").get(id)) {
      throw new Error('Esta caja tiene tablas de preparación de pedidos: cámbialas antes de quitarle los pedidos')
    }
    db.prepare('UPDATE registers SET kind = ? WHERE id = ?').run(kind, id)
  }

  if (active !== undefined) {
    if (!active && db.prepare("SELECT 1 FROM cash_sessions WHERE register_id = ? AND status = 'open'").get(id)) {
      throw new Error('Cierra la caja antes de deshabilitarla')
    }
    if (!active && db.prepare('SELECT 1 FROM stations WHERE register_id = ? AND active = 1').get(id)) {
      throw new Error('Hay tablas que mandan órdenes a esta caja: asígnalas a otra antes de deshabilitarla')
    }
    db.prepare('UPDATE registers SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
  }

  return db.prepare('SELECT * FROM registers WHERE id = ?').get(id)
}

module.exports = { printerFor, getAll, create, update }
