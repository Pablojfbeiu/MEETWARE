/**
 * Computadoras de la sucursal que usan la base de esta (terminales).
 * El dueño genera un código de 6 números en la principal; la terminal lo escribe una vez y recibe
 * una clave larga que guarda en su disco. Aquí solo se guarda el SHA-256 de esa clave.
 */
const crypto = require('crypto')
const { getDB } = require('../db/database')
const channel = require('../net/secureChannel')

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

/**
 * Emparejamiento por la red, en dos pasos (ECDH P-256):
 *  1. startPairSession(pub): la terminal manda su llave pública; la principal contesta la suya.
 *  2. finishPair({ session, name, mac }): la terminal firma con una llave derivada del secreto ECDH y del
 *     código (el código no viaja). Si la firma cuadra, la clave nueva sale cifrada con esa llave.
 */
const sessions = new Map() // session → { secret, expires }

function startPairSession(pub, { now = Date.now() } = {}) {
  if (!pairing || pairing.expires < now) throw new Error('No hay un código vigente. Genera uno nuevo en la computadora principal.')
  for (const [k, v] of sessions) if (v.expires < now) sessions.delete(k)
  if (sessions.size >= 20) throw new Error('Demasiados intentos. Espera un minuto.')
  const server = channel.ecdh()
  let shared
  try { shared = server.secret(pub) } catch { throw new Error('Solicitud inválida') }
  const session = crypto.randomBytes(16).toString('hex')
  sessions.set(session, { shared, expires: now + 60000 })
  return { session, pub: server.pub }
}

function finishPair({ session, name, mac, pub }, { now = Date.now() } = {}) {
  const s = sessions.get(String(session || ''))
  sessions.delete(String(session || ''))
  if (!s || s.expires < now) throw new Error('Se tardó demasiado. Vuelve a intentar.')
  const n = cleanName(name)
  if (!pairing || pairing.expires < now) {
    pairing = null
    throw new Error('No hay un código vigente. Genera uno nuevo en la computadora principal.')
  }
  const key = channel.pairKey(s.shared, pairing.code)
  if (!channel.sameHex(mac, channel.pairMac(key, n, pub))) {
    if (++pairing.tries >= CODE_TRIES) pairing = null
    throw new Error('Código incorrecto')
  }
  return { key, ...pair({ code: pairing.code, name: n }, { now }) }
}

// ¿Este código lo está mostrando esta misma computadora? (para no conectarla consigo misma)
const isOwnCode = (code) => !!pairing && pairing.code === String(code || '').trim()

// Llave del canal cifrado de una terminal (SHA-256 de su clave).
function keyFor(id) {
  const t = getDB().prepare('SELECT token_hash FROM terminals WHERE id = ? AND active = 1').get(Number(id))
  if (!t) {
    const err = new Error('Esta computadora ya no está autorizada. Conéctala otra vez con un código nuevo.')
    err.status = 401
    throw err
  }
  return channel.keyFromHash(t.token_hash)
}

function get(id) {
  return getDB().prepare('SELECT id, name FROM terminals WHERE id = ? AND active = 1').get(Number(id))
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
  startPairing, cancelPairing, pair, startPairSession, finishPair, isOwnCode, keyFor, get, authenticate, cleanName, touch, getAll, printersOf, rename, revoke, sha256,
}
