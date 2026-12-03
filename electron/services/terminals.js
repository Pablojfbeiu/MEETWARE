/**
 * Computadoras de la sucursal que usan la base de esta (terminales).
 * El dueño genera un código de 6 números en la principal; la terminal lo escribe una vez y recibe
 * una clave larga que guarda en su disco. Aquí solo se guarda el SHA-256 de esa clave.
 */
const crypto = require('crypto')
const { getDB } = require('../db/database')

const CODE_MINUTES = 10
const CODE_TRIES = 5
const ONLINE_MS = 30000

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')

let pairing = null              // { code, expires, tries }
const seen = new Map()          // id de terminal → último contacto (ms)

function startPairing({ now = Date.now() } = {}) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
  pairing = { code, expires: now + CODE_MINUTES * 60000, tries: 0 }
  return { code, expires_in_s: CODE_MINUTES * 60 }
}

function cancelPairing() { pairing = null }

function cleanName(name) {
  const n = String(name || '').trim().slice(0, 40)
  if (!n) throw new Error('Escribe el nombre de esta computadora (por ejemplo "Caja 2" o "Pedidos")')
  return n
}

// La terminal escribe el código. Tras 5 intentos o 10 minutos, el código deja de servir.
function pair({ code, name }, { now = Date.now() } = {}) {
  const n = cleanName(name)
  if (!pairing || pairing.expires < now) {
    pairing = null
    throw new Error('No hay un código vigente. Genera uno nuevo en la computadora principal.')
  }
  if (String(code || '').trim() !== pairing.code) {
    if (++pairing.tries >= CODE_TRIES) pairing = null
    throw new Error('Código incorrecto')
  }
  const db = getDB()
  if (db.prepare('SELECT 1 FROM terminals WHERE name = ? AND active = 1').get(n)) {
    throw new Error('Ya hay una computadora conectada con ese nombre')
  }
  pairing = null
  const token = crypto.randomBytes(32).toString('hex')
  const id = db.prepare('INSERT INTO terminals (name, token_hash) VALUES (?, ?)').run(n, sha256(token)).lastInsertRowid
  return { token, terminal: { id: Number(id), name: n } }
}

function authenticate(token) {
  const t = token && getDB().prepare('SELECT id, name FROM terminals WHERE token_hash = ? AND active = 1').get(sha256(token))
  if (!t) {
    const err = new Error('Esta computadora ya no está autorizada. Conéctala otra vez con un código nuevo.')
    err.status = 401
    throw err
  }
  return t
}

const cleanPrinters = (list) => (Array.isArray(list) ? list : []).slice(0, 50).map(p => ({
  name: String(p?.name || '').slice(0, 200), displayName: String(p?.displayName || p?.name || '').slice(0, 200), isDefault: !!p?.isDefault,
})).filter(p => p.name)

// Cada llamada cuenta como contacto; en la base se anota cuando mucho cada 20 s o si trae datos nuevos.
// Prueba de identidad de la principal: solo quien guardó el SHA-256 de la clave puede calcularla.
// La terminal la pide antes de confiar en una dirección nueva (sin mandar su clave).
const proofFor = (tokenHash, nonce) => crypto.createHmac('sha256', tokenHash).update(String(nonce)).digest('hex')

function prove(id, nonce) {
  if (!/^[0-9a-f]{32}$/.test(String(nonce || ''))) throw new Error('Reto inválido')
  const t = getDB().prepare('SELECT token_hash FROM terminals WHERE id = ? AND active = 1').get(Number(id))
  if (!t) { const err = new Error('Computadora no encontrada'); err.status = 404; throw err }
  return proofFor(t.token_hash, nonce)
}

function touch(id, { address, printers, version } = {}, { now = Date.now() } = {}) {
  const before = seen.get(id) || 0
  seen.set(id, now)
  if (!printers && !version && now - before < 20000) return
  const db = getDB()
  db.prepare("UPDATE terminals SET last_seen = datetime('now', 'localtime'), address = COALESCE(?, address) WHERE id = ?")
    .run(address ?? null, id)
  if (printers) db.prepare('UPDATE terminals SET printers = ? WHERE id = ?').run(JSON.stringify(cleanPrinters(printers)), id)
  if (version) db.prepare('UPDATE terminals SET version = ? WHERE id = ?').run(String(version).slice(0, 20), id)
}

function getAll({ now = Date.now() } = {}) {
  return getDB().prepare(`
    SELECT t.id, t.name, t.active, t.version, t.address, t.last_seen, t.created_at, t.printers,
           (SELECT group_concat(r.name, ', ') FROM registers r WHERE r.print_terminal_id = t.id) AS prints_for
    FROM terminals t ORDER BY t.active DESC, t.name
  `).all().map(t => ({ ...t, printers: JSON.parse(t.printers || '[]'), online: now - (seen.get(t.id) || 0) < ONLINE_MS }))
}

function printersOf(id) {
  const t = getDB().prepare('SELECT printers FROM terminals WHERE id = ? AND active = 1').get(id)
  if (!t) throw new Error('Computadora no encontrada')
  return JSON.parse(t.printers || '[]')
}

function rename(id, name) {
  const n = cleanName(name)
  const db = getDB()
  if (db.prepare('SELECT 1 FROM terminals WHERE name = ? AND active = 1 AND id <> ?').get(n, id)) {
    throw new Error('Ya hay una computadora conectada con ese nombre')
  }
  db.prepare('UPDATE terminals SET name = ? WHERE id = ?').run(n, id)
}

// Quitar una computadora: su clave deja de servir y sus cajas vuelven a imprimir en la principal.
function revoke(id) {
  const db = getDB()
  db.transaction(() => {
    db.prepare('UPDATE terminals SET active = 0 WHERE id = ?').run(id)
    db.prepare('UPDATE registers SET print_terminal_id = NULL WHERE print_terminal_id = ?').run(id)
    db.prepare("UPDATE print_jobs SET terminal_id = NULL, status = 'pendiente' WHERE terminal_id = ? AND status = 'imprimiendo'").run(id)
  })()
  seen.delete(id)
}

module.exports = {
  startPairing, cancelPairing, pair, authenticate, prove, proofFor, touch, getAll, printersOf, rename, revoke, sha256,
}
