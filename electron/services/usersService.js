const { getDB } = require('../db/database')
const bcrypt = require('bcryptjs')

const ROLES = ['admin', 'cajero', 'carnicero']

function getAll() {
  return getDB()
    .prepare('SELECT id, name, role, active, created_at FROM users ORDER BY id')
    .all()
}

function validatePin(pin) {
  if (!/^\d{4,8}$/.test(String(pin || ''))) throw new Error('El PIN debe tener de 4 a 8 dígitos')
}

function create({ name, role = 'cajero', pin }) {
  const n = String(name || '').trim()
  if (!n) throw new Error('Escribe el nombre del usuario')
  if (!ROLES.includes(role)) throw new Error('Rol inválido')
  validatePin(pin)

  const db = getDB()
  const id = db.prepare('INSERT INTO users (name, role, pin_hash) VALUES (?, ?, ?)')
    .run(n, role, bcrypt.hashSync(String(pin), 10)).lastInsertRowid
  return db.prepare('SELECT id, name, role, active, created_at FROM users WHERE id = ?').get(id)
}

function update(id, { name, role, active }) {
  const db = getDB()
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) throw new Error('Usuario no encontrado')

  if (name !== undefined) {
    const n = String(name).trim()
    if (!n) throw new Error('Escribe el nombre del usuario')
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(n, id)
  }
  if (role !== undefined) {
    if (!ROLES.includes(role)) throw new Error('Rol inválido')
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id)
  }
  if (active !== undefined) {
    if (!active) {
      const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(id).n
      if (user.role === 'admin' && admins === 0) throw new Error('Debe quedar al menos un administrador activo')
      if (db.prepare("SELECT 1 FROM cash_sessions WHERE user_id = ? AND status = 'open'").get(id)) {
        throw new Error('El usuario tiene una caja abierta')
      }
    }
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
  }

  return db.prepare('SELECT id, name, role, active, created_at FROM users WHERE id = ?').get(id)
}

function changePin(id, newPin) {
  validatePin(newPin)
  const hash = bcrypt.hashSync(String(newPin), 10)
  getDB().prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hash, id)
  return { ok: true }
}

module.exports = { getAll, create, update, changePin }
