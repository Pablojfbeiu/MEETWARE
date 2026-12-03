const { getDB } = require('../db/database')
const bcrypt = require('bcryptjs')

const ADMIN_MINUTES = 10
const MAX_FAILS = 5
const LOCK_MS = 60000
const ADMIN_REQUIRED = 'Solo el administrador puede hacer esto. Desbloquea con el PIN de administrador.'

function verifyUserPin(userId, pin, roles) {
  const user = getDB().prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(userId)
  if (!user) throw new Error('Usuario no encontrado')
  if (roles && !roles.includes(user.role)) throw new Error('Este usuario no tiene permiso aquí')
  if (!pin || !bcrypt.compareSync(String(pin), user.pin_hash)) throw new Error('PIN incorrecto')
  return { id: user.id, name: user.name, role: user.role }
}

// El PIN basta para identificar al administrador (no hay que elegir usuario).
function verifyAdminPin(pin) {
  const admins = getDB().prepare("SELECT * FROM users WHERE role = 'admin' AND active = 1").all()
  const admin = admins.find(a => pin && bcrypt.compareSync(String(pin), a.pin_hash))
  if (!admin) throw new Error('PIN de administrador incorrecto')
  return { id: admin.id, name: admin.name }
}

/**
 * Desbloqueo de administrador por ventana (cada BrowserWindow tiene su propio permiso).
 * Expira tras ADMIN_MINUTES sin usarse; cada operación protegida lo renueva.
 */
class AdminSessions {
  constructor({ minutes = ADMIN_MINUTES, now = () => Date.now() } = {}) {
    this.ttl = minutes * 60000
    this.now = now
    this.sessions = new Map()
  }

  unlock(key, pin) {
    return this.grant(key, verifyAdminPin(pin))
  }

  // El dueño que ya entró con su PIN no tiene que volver a escribirlo.
  grant(key, { id, name }) {
    this.sessions.set(key, { id, name, until: this.now() + this.ttl })
    return this.status(key)
  }

  lock(key) {
    this.sessions.delete(key)
  }

  // Olvida las ventanas cuya llave cumpla la condición (las de una terminal que se reinició o se quitó).
  forget(test) {
    for (const key of [...this.sessions.keys()]) if (test(String(key))) this.sessions.delete(key)
  }

  status(key) {
    const s = this.sessions.get(key)
    if (!s || s.until < this.now()) {
      this.sessions.delete(key)
      return null
    }
    return { id: s.id, name: s.name, until: s.until }
  }

  require(key) {
    const s = this.status(key)
    if (!s) throw new Error(ADMIN_REQUIRED)
    this.sessions.get(key).until = this.now() + this.ttl
    return s
  }
}

/**
 * Quién entró en cada ventana. Tras varios PIN equivocados, esa persona espera un minuto.
 * current() vuelve a leer al usuario: si el dueño lo desactiva o le cambia el puesto, aplica al momento.
 */
class Logins {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now
    this.users = new Map() // ventana → id de usuario
    this.fails = new Map() // id de usuario → { count, until }
  }

  login(key, userId, pin) {
    const id = Number(userId)
    const f = this.fails.get(id)
    if (f && f.until > this.now()) throw new Error('Demasiados intentos. Espera un minuto.')
    let user
    try {
      user = verifyUserPin(id, pin)
    } catch (err) {
      const count = (f && !f.until ? f.count : 0) + 1
      this.fails.set(id, { count, until: count >= MAX_FAILS ? this.now() + LOCK_MS : 0 })
      throw err
    }
    this.fails.delete(id)
    this.users.set(key, id)
    return user
  }

  logout(key) {
    this.users.delete(key)
  }

  forget(test) {
    for (const key of [...this.users.keys()]) if (test(String(key))) this.users.delete(key)
  }

  current(key) {
    const id = this.users.get(key)
    if (id === undefined) return null
    const user = getDB().prepare('SELECT id, name, role FROM users WHERE id = ? AND active = 1').get(id)
    if (!user) this.users.delete(key)
    return user || null
  }
}

module.exports = { verifyUserPin, verifyAdminPin, AdminSessions, Logins, ADMIN_REQUIRED }
