const { getDB } = require('../db/database')
const bcrypt = require('bcryptjs')

const { ROLES } = require('./roles')

const isRole = (role) => Object.prototype.hasOwnProperty.call(ROLES, role)

function getAll() {
  return getDB()
    .prepare('SELECT id, name, role, active, created_at FROM users ORDER BY id')
    .all()
}

// Nombres para la pantalla de entrada: nunca incluye el PIN.
function getActive() {
  return getDB().prepare('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE').all()
}

// El PIN del dueño es más largo. Los PIN anteriores siguen sirviendo hasta que se cambien.
function validatePin(pin, role) {
  const [min, max] = role === 'admin' ? [6, 8] : [4, 6]
  if (!new RegExp(`^\\d{${min},${max}}$`).test(String(pin || ''))) {
    throw new Error(`El PIN ${role === 'admin' ? 'del dueño ' : ''}debe tener de ${min} a ${max} números`)
  }
}

function create({ name, role = 'cajero', pin }) {
  const n = String(name || '').trim()
  if (!n) throw new Error('Escribe el nombre del usuario')
  if (!isRole(role)) throw new Error('Puesto inválido')
  validatePin(pin, role)

  const db = getDB()
  const id = db.prepare('INSERT INTO users (name, role, pin_hash) VALUES (?, ?, ?)')
    .run(n, role, bcrypt.hashSync(String(pin), 10)).lastInsertRowid
  return db.prepare('SELECT id, name, role, active, created_at FROM users WHERE id = ?').get(id)
}

function requireOtherAdmin(db, user) {
  if (user.role !== 'admin') return
  if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(user.id)) {
    throw new Error('Debe quedar al menos un administrador activo')
  }
}

function requireNoOpenRegister(db, id) {
  if (db.prepare("SELECT 1 FROM cash_sessions WHERE user_id = ? AND status = 'open'").get(id)) {
    throw new Error('El usuario tiene una caja abierta')
  }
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
    if (!isRole(role)) throw new Error('Puesto inválido')
    if (role === 'admin' && user.role !== 'admin') {
      throw new Error('Para agregar otro dueño crea un usuario nuevo: su PIN debe ser más largo')
    }
    if (role !== user.role) {
      requireOtherAdmin(db, user)
      requireNoOpenRegister(db, id)
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id)
  }
  if (active !== undefined) {
    if (!active) {
      requireOtherAdmin(db, user)
      requireNoOpenRegister(db, id)
    }
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
  }

  return db.prepare('SELECT id, name, role, active, created_at FROM users WHERE id = ?').get(id)
}

function changePin(id, newPin) {
  const user = getDB().prepare('SELECT role FROM users WHERE id = ?').get(id)
  if (!user) throw new Error('Usuario no encontrado')
  validatePin(newPin, user.role)
  const hash = bcrypt.hashSync(String(newPin), 10)
  getDB().prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hash, id)
  return { ok: true }
}

module.exports = { getAll, getActive, create, update, changePin }
