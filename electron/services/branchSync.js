/**
 * Sucursales: esta caja manda su foto (ventas por día, cierres y existencias) a un relevo en internet
 * (relay/, Cloudflare Workers + D1) y la matriz lee las fotos de todas. Solo de ida: nada que venga
 * de la nube cambia esta base.
 *
 * Electron 22 (Node 16) no trae fetch: se usa https de Node, con su propio TLS y certificados raíz,
 * así que funciona igual en Windows 7.
 */
const http = require('http')
const https = require('https')
const settings = require('./settingsService')
const reports = require('./reports')
const cash = require('./cashSession')
const inventory = require('./inventory')
const { localDate, localDateTime } = require('./helpers')
const { version: APP_VERSION } = require('../../package.json')

const SNAPSHOT_VERSION = 1
const HISTORY_DAYS = 31
const TIMEOUT_MS = 20000
const MAX_RESPONSE = 4 * 1024 * 1024
const BRANCH_KEY = /^mws_[a-f0-9]{40}$/

// ─── Configuración ───────────────────────────────────────────────────

function config() {
  const s = settings.get()
  return { url: s.sync_url || '', branchKey: s.sync_branch_key || '', adminKey: s.sync_admin_key || '' }
}

function getStatus() {
  const s = settings.get()
  return {
    url: s.sync_url || '',
    sends: !!(s.sync_url && s.sync_branch_key),
    views: !!(s.sync_url && s.sync_admin_key),
    last_try_at: s.sync_last_try_at || null,
    last_ok_at: s.sync_last_ok_at || null,
    last_error: s.sync_last_error || null,
  }
}

function cleanUrl(raw) {
  const text = String(raw ?? '').trim().replace(/\/+$/, '')
  if (!text) return ''
  let u
  try { u = new URL(text) } catch { throw new Error('La dirección del relevo no es válida') }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    throw new Error('La dirección del relevo debe empezar con https://')
  }
  return text
}

// Los dos campos de clave están en la misma pantalla: si se pega una en el lugar de la otra, decir dónde va.
function cleanBranchKey(raw) {
  const key = String(raw ?? '').trim()
  if (!key || BRANCH_KEY.test(key)) return key
  if (key.startsWith('mws_')) throw new Error('La clave de sucursal está incompleta: copia toda la clave mws_… (44 caracteres)')
  throw new Error('Esa no es una clave de sucursal (empiezan con mws_ y las da la matriz). Si es la clave de administrador del relevo, va abajo, en "Matriz: ver las sucursales".')
}

function cleanAdminKey(raw) {
  const key = String(raw ?? '').trim()
  if (key.startsWith('mws_')) throw new Error('Esa es la clave de una sucursal: va arriba, en "Clave de esta sucursal".')
  if (key && key.length < 24) throw new Error('La clave de administrador del relevo tiene al menos 24 caracteres')
  return key
}

// Cada campo: undefined = no cambiar, '' = borrar.
function configure({ url, branch_key, admin_key } = {}) {
  const data = {}
  if (url !== undefined) data.sync_url = cleanUrl(url)
  if (branch_key !== undefined) data.sync_branch_key = cleanBranchKey(branch_key)
  if (admin_key !== undefined) data.sync_admin_key = cleanAdminKey(admin_key)
  if ('sync_url' in data || 'sync_branch_key' in data) data.sync_last_error = ''
  settings.savePrivate(data)
  return getStatus()
}

// ─── Foto de esta sucursal ───────────────────────────────────────────

function closingOf(c) {
  const sm = c.summary || {}
  return {
    id: c.id,
    register_name: c.register_name,
    user_name: c.user_name,
    closed_by_name: c.closed_by_name,
    opened_at: c.opened_at,
    closed_at: c.closed_at,
    opening_cents: sm.opening_cents ?? c.opening_amount_cents,
    total_sales_cents: sm.total_sales_cents ?? 0,
    tickets_count: sm.tickets_count ?? 0,
    cancelled_count: sm.cancelled_count ?? 0,
    sales_by_method: sm.sales_by_method || {},
    expected: sm.expected || {},
    declared: sm.declared || {},
    difference: sm.difference || {},
    expected_total: sm.expected_total ?? c.expected_amount_cents,
    declared_total: sm.declared_total ?? c.closing_amount_cents,
    difference_total: sm.difference_total ?? c.difference_cents,
    notes: c.notes || null,
  }
}

function buildSnapshot() {
  const today = localDate()
  const from = localDateTime(`-${HISTORY_DAYS - 1} days`).slice(0, 10)
  const s = settings.get()
  const alertIds = new Set(inventory.getAlerts().items.map(p => p.id))

  return {
    version: SNAPSHOT_VERSION,
    app_version: APP_VERSION,
    generated_at: localDateTime(),
    today,
    business_name: s.business_name || '',
    days: reports.dailyBreakdown(from, today),
    open_registers: cash.getOpen().map(o => {
      const sm = cash.summary(o.id)
      return {
        id: o.id,
        register_name: o.register_name,
        user_name: o.user_name,
        opened_at: o.opened_at,
        opening_cents: sm.opening_cents,
        total_sales_cents: sm.total_sales_cents,
        tickets_count: sm.tickets_count,
        pending_count: sm.pending_count,
        sales_by_method: sm.sales_by_method,
      }
    }),
    closings: cash.getAll({ status: 'closed', from, to: today, limit: 100 }).map(closingOf),
    stock: inventory.getStock().map(p => ({
      code: p.code || null,
      name: p.name,
      category: p.category || null,
      unit: p.unit,
      stock: p.stock,
      status: p.status,
      effective_min: p.effective_min,
      days_left: p.days_left,
      alert: alertIds.has(p.id),
    })),
    alerts_count: alertIds.size,
  }
}

// ─── HTTP ────────────────────────────────────────────────────────────

function friendlyNetError(err) {
  const code = err.code || ''
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return new Error('Sin internet o no se encuentra el relevo')
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE'].includes(code)) {
    return new Error('No se pudo conectar con el relevo')
  }
  if (/CERT|certificate/i.test(code + ' ' + err.message)) {
    return new Error('El certificado del relevo no es válido: revisa la fecha y hora de la computadora')
  }
  return err
}

function requestJson(baseUrl, method, path, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    let u
    try { u = new URL(baseUrl.replace(/\/+$/, '') + path) } catch { return reject(new Error('La dirección del relevo no es válida')) }
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body))
    const lib = u.protocol === 'https:' ? https : http
    const req = lib.request(u, {
      method,
      timeout: TIMEOUT_MS,
      headers: {
        Accept: 'application/json',
        'User-Agent': `Meetware/${APP_VERSION}`,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}),
      },
    }, res => {
      const chunks = []
      let size = 0
      res.on('data', c => {
        size += c.length
        if (size > MAX_RESPONSE) req.destroy(new Error('La respuesta del relevo es demasiado grande'))
        else chunks.push(c)
      })
      res.on('end', () => {
        let parsed = null
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {}
        if (res.statusCode >= 200 && res.statusCode < 300 && parsed) return resolve(parsed)
        reject(new Error(parsed?.error || `El relevo respondió con error ${res.statusCode}`))
      })
    })
    req.on('timeout', () => req.destroy(Object.assign(new Error('El relevo no contestó a tiempo'), { code: 'TIMEOUT' })))
    req.on('error', err => reject(err.code === 'TIMEOUT' ? err : friendlyNetError(err)))
    if (data) req.write(data)
    req.end()
  })
}

// ─── Envío (sucursal) ────────────────────────────────────────────────

async function testBranch() {
  const { url, branchKey } = config()
  if (!url || !branchKey) throw new Error('Falta la dirección del relevo o la clave de esta sucursal')
  return requestJson(url, 'GET', '/v1/me', { token: branchKey })
}

let inFlight = null

// Una sola subida a la vez; si ya hay una en curso, se espera esa.
function push() {
  if (inFlight) return inFlight
  inFlight = (async () => {
    const { url, branchKey } = config()
    if (!url || !branchKey) throw new Error('Falta la dirección del relevo o la clave de esta sucursal')
    settings.savePrivate({ sync_last_try_at: localDateTime() })
    try {
      const snapshot = buildSnapshot()
      const r = await requestJson(url, 'PUT', '/v1/snapshot', { token: branchKey, body: snapshot })
      settings.savePrivate({ sync_last_ok_at: snapshot.generated_at, sync_last_error: '' })
      return { ok: true, generated_at: snapshot.generated_at, received_at: r.received_at }
    } catch (err) {
      settings.savePrivate({ sync_last_error: err.message })
      throw err
    }
  })().finally(() => { inFlight = null })
  return inFlight
}

// Para el cierre de caja y el reloj: si está configurado, sube sin esperar y sin lanzar
// (el error queda en sync_last_error y se ve en Configuración → Sucursales).
function pushSoon() {
  if (!getStatus().sends) return
  push().catch(() => {})
}

let timers = null

function startSchedule({ everyMs = 5 * 60000, firstMs = 30000 } = {}) {
  stopSchedule()
  timers = { first: setTimeout(pushSoon, firstMs), every: setInterval(pushSoon, everyMs) }
}

function stopSchedule() {
  if (!timers) return
  clearTimeout(timers.first)
  clearInterval(timers.every)
  timers = null
}

// ─── Matriz ──────────────────────────────────────────────────────────

async function adminCall(method, path, body) {
  const { url, adminKey } = config()
  if (!url || !adminKey) throw new Error('Falta la dirección del relevo o la clave de administrador')
  return requestJson(url, method, path, { token: adminKey, body })
}

const BRANCH_ID = /^[a-f0-9]{12}$/
const branchId = (id) => {
  if (!BRANCH_ID.test(String(id))) throw new Error('Sucursal no válida')
  return String(id)
}

const listBranches = () => adminCall('GET', '/v1/branches')

async function createBranch(name) {
  const n = String(name ?? '').trim()
  if (!n) throw new Error('Escribe el nombre de la sucursal')
  return adminCall('POST', '/v1/branches', { name: n })
}

const rotateKey = async (id) => adminCall('POST', `/v1/branches/${branchId(id)}/key`)
const removeBranch = async (id) => adminCall('DELETE', `/v1/branches/${branchId(id)}`)

module.exports = {
  getStatus, configure, buildSnapshot, testBranch, push, pushSoon, startSchedule, stopSchedule,
  listBranches, createBranch, rotateKey, removeBranch,
}
