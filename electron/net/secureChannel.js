/**
 * Canal cifrado entre una terminal y la principal, sobre HTTP en la red del local.
 * Llave = SHA-256 de la clave de la terminal (la principal guarda ese mismo SHA-256): la clave nunca viaja.
 * Cada mensaje va con AES-256-GCM (cifrado + firma): quien no tiene la llave no puede leerlo ni falsificarlo.
 *
 * Emparejamiento (código de 6 números): ECDH P-256. La llave del sobre se deriva del secreto ECDH y del código,
 * así que la clave nueva no viaja legible y quien no sabe el código no puede completar el emparejamiento.
 * El código tampoco viaja: la terminal manda una firma con él.
 */
const crypto = require('crypto')

const keyFromToken = (token) => crypto.createHash('sha256').update(String(token)).digest()
const keyFromHash = (hex) => Buffer.from(String(hex), 'hex')

function seal(key, obj) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()])
  return { iv: iv.toString('base64'), data: data.toString('base64'), tag: c.getAuthTag().toString('base64') }
}

// Lanza si el sobre no se hizo con esta llave o se alteró.
function open(key, env) {
  if (!env || typeof env.iv !== 'string' || typeof env.data !== 'string' || typeof env.tag !== 'string') throw new Error('Sobre inválido')
  const iv = Buffer.from(env.iv, 'base64')
  const tag = Buffer.from(env.tag, 'base64')
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Sobre inválido') // una firma recortada sería fácil de falsificar
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  d.setAuthTag(tag)
  const text = Buffer.concat([d.update(Buffer.from(env.data, 'base64')), d.final()]).toString('utf8')
  return JSON.parse(text)
}

// ─── Emparejamiento ───

function ecdh() {
  const e = crypto.createECDH('prime256v1')
  const pub = e.generateKeys('base64')
  return { pub, secret: (otherPub) => e.computeSecret(Buffer.from(String(otherPub), 'base64')) }
}

const pairKey = (shared, code) => crypto.createHash('sha256').update(shared).update('|meetware-pair|').update(String(code)).digest()

// Firma de la terminal: prueba que sabe el código sin mandarlo.
const pairMac = (key, name, pub) => crypto.createHmac('sha256', key).update(`${name}|${pub}`).digest('hex')

function sameHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'), y = Buffer.from(String(b || ''), 'utf8')
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

module.exports = { keyFromToken, keyFromHash, seal, open, ecdh, pairKey, pairMac, sameHex }
