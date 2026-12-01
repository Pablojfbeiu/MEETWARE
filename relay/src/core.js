// Relevo de sucursales de Meetware (Cloudflare Worker + D1).
// Cada sucursal sube su foto (ventas por día, cierres de caja, existencias) con su propia clave;
// la matriz las lee con la clave de administrador. Solo de ida: nada baja a las sucursales.
//
// handle() no depende de Request/Response para poder probarse con el Node de Electron 22
// (Node 16, sin fetch). worker.js lo adapta a Cloudflare.

export const MAX_SNAPSHOT_BYTES = 512 * 1024
export const SNAPSHOT_VERSION = 1

const BRANCH_PATH = /^\/v1\/branches\/([a-f0-9]{12})(\/key)?$/
const LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')

async function sha256(crypto, text) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

function randomHex(crypto, bytes) {
  const a = new Uint8Array(bytes)
  crypto.getRandomValues(a)
  return hex(a)
}

// Comparación en tiempo constante (sobre hashes del mismo largo).
function sameText(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const bearer = (headers) => {
  const m = /^Bearer\s+(\S+)$/i.exec(headers.authorization || '')
  return m ? m[1] : ''
}

async function requireAdmin(req, env, crypto) {
  const expected = String(env.ADMIN_KEY || '')
  if (expected.length < 24) throw new HttpError(500, 'El relevo no tiene clave de administrador (ADMIN_KEY de 24 caracteres o más)')
  const given = bearer(req.headers)
  if (!given || !sameText(await sha256(crypto, given), await sha256(crypto, expected))) {
    throw new HttpError(401, 'Clave de administrador incorrecta')
  }
}

async function requireBranch(req, env, crypto) {
  const given = bearer(req.headers)
  if (!given) throw new HttpError(401, 'Falta la clave de la sucursal')
  const row = await env.DB.prepare('SELECT id, name FROM branches WHERE key_hash = ?')
    .bind(await sha256(crypto, given)).first()
  if (!row) throw new HttpError(401, 'Clave de sucursal incorrecta o dada de baja')
  return row
}

function readJson(req) {
  const text = req.bodyText || ''
  if (new TextEncoder().encode(text).length > MAX_SNAPSHOT_BYTES) throw new HttpError(413, 'Datos demasiado grandes')
  if (!text) return {}
  try { return JSON.parse(text) } catch { throw new HttpError(400, 'JSON inválido') }
}

function checkSnapshot(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new HttpError(400, 'Foto de sucursal inválida')
  if (s.version !== SNAPSHOT_VERSION) throw new HttpError(400, 'Versión de datos no soportada: actualiza Meetware o el relevo')
  if (!LOCAL_DATETIME.test(String(s.generated_at || ''))) throw new HttpError(400, 'La foto no trae su fecha y hora')
  for (const k of ['days', 'closings', 'stock']) {
    if (!Array.isArray(s[k])) throw new HttpError(400, `La foto no trae ${k}`)
  }
}

function cleanName(name) {
  const n = String(name ?? '').trim()
  if (!n) throw new HttpError(400, 'Escribe el nombre de la sucursal')
  if (n.length > 60) throw new HttpError(400, 'El nombre de la sucursal es demasiado largo')
  return n
}

const newKey = (crypto) => `mws_${randomHex(crypto, 20)}`

async function findBranch(env, id) {
  const row = await env.DB.prepare('SELECT id, name FROM branches WHERE id = ?').bind(id).first()
  if (!row) throw new HttpError(404, 'Sucursal no encontrada')
  return row
}

/**
 * req: { method, path, headers (en minúsculas), bodyText }
 * env: { DB (D1), ADMIN_KEY }
 * deps: { crypto, now } — en Cloudflare salen de globalThis; en pruebas se pasan.
 * Devuelve { status, body }.
 */
export async function handle(req, env, deps = {}) {
  const crypto = deps.crypto || globalThis.crypto
  const now = deps.now || (() => new Date().toISOString())
  const ok = (body, status = 200) => ({ status, body })

  try {
    const { method, path } = req

    if (method === 'GET' && path === '/v1/health') return ok({ ok: true })

    // ─── Sucursal ───
    if (method === 'GET' && path === '/v1/me') {
      const b = await requireBranch(req, env, crypto)
      return ok({ id: b.id, name: b.name })
    }
    if (method === 'PUT' && path === '/v1/snapshot') {
      const b = await requireBranch(req, env, crypto)
      const snapshot = readJson(req)
      checkSnapshot(snapshot)
      const at = now()
      await env.DB.prepare('UPDATE branches SET payload = ?, received_at = ? WHERE id = ?')
        .bind(JSON.stringify(snapshot), at, b.id).run()
      return ok({ ok: true, received_at: at })
    }

    // ─── Matriz ───
    if (path === '/v1/branches') {
      await requireAdmin(req, env, crypto)
      if (method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT id, name, created_at, received_at, payload FROM branches ORDER BY name COLLATE NOCASE'
        ).all()
        const branches = results.map(({ payload, ...b }) => ({ ...b, snapshot: payload ? JSON.parse(payload) : null }))
        return ok({ server_now: now(), branches })
      }
      if (method === 'POST') {
        const name = cleanName(readJson(req).name)
        const dup = await env.DB.prepare('SELECT id FROM branches WHERE name = ? COLLATE NOCASE').bind(name).first()
        if (dup) throw new HttpError(409, 'Ya hay una sucursal con ese nombre')
        const id = randomHex(crypto, 6)
        const key = newKey(crypto)
        await env.DB.prepare('INSERT INTO branches (id, name, key_hash, created_at) VALUES (?, ?, ?, ?)')
          .bind(id, name, await sha256(crypto, key), now()).run()
        return ok({ id, name, key }, 201)
      }
    }

    const m = BRANCH_PATH.exec(path)
    if (m) {
      await requireAdmin(req, env, crypto)
      const b = await findBranch(env, m[1])
      if (m[2] && method === 'POST') { // clave nueva: la anterior deja de servir
        const key = newKey(crypto)
        await env.DB.prepare('UPDATE branches SET key_hash = ? WHERE id = ?').bind(await sha256(crypto, key), b.id).run()
        return ok({ id: b.id, name: b.name, key })
      }
      if (!m[2] && method === 'DELETE') {
        await env.DB.prepare('DELETE FROM branches WHERE id = ?').bind(b.id).run()
        return ok({ ok: true })
      }
    }

    throw new HttpError(404, 'No encontrado')
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.message } }
    return { status: 500, body: { error: 'Error interno del relevo' } }
  }
}
