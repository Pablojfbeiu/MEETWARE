/**
 * Permisos de la app de escritorio. main.js revisa cada llamada aquí antes de atenderla:
 * lo que no está en estas listas es solo del dueño.
 */
const { getDB } = require('../db/database')
const registers = require('./registers')
const stations = require('./stations')
const { canOpenRegister } = require('./roles')

// Antes de entrar con PIN.
const PUBLIC = new Set([
  'app:now', 'settings:get', 'auth:users', 'auth:login', 'auth:logout', 'auth:current', 'net:status',
  // Uso fijo de esta computadora: se lee antes de entrar; se quita con el PIN del dueño.
  'auth:checkAdminPin', 'fixedUse:get', 'fixedUse:clear',
])

// Cualquiera que ya entró.
const LOGGED = new Set(['auth:places', 'auth:openTabla', 'auth:adminStatus', 'auth:lockAdmin'])

// Cajera y secretaria: vender, cobrar, clientes y su propio corte.
const SELLERS = new Set([
  'products:getAll', 'inventory:getStock', 'priceLists:getAll', 'registers:getAll',
  'sale:register', 'sale:createOrder', 'sale:updateOrder', 'sale:complete', 'sale:cancel',
  'sale:getAll', 'sale:getById', 'sale:getQueue', 'sale:countPending',
  'customers:getAll', 'customers:create', 'customers:update',
  'customers:addPayment', 'customers:statement',
  'cash:open', 'cash:close', 'cash:getOpen', 'cash:getById', 'cash:getAll', 'cash:summary',
  'print:html', 'print:comanda', 'print:order',
  // Desde una terminal: la principal arma el ticket y la terminal lo imprime.
  'print:target', 'print:orderJob', 'print:orderDone', 'print:comandaJob', 'print:comandaDone',
])

// Encargado: registrar lo que llega. main.js le quita los costos.
const MANAGER = new Set(['products:getAll', 'purchase:register', 'purchase:getAll'])

const BY_ROLE = { cajero: SELLERS, secretaria: SELLERS, encargado: MANAGER }

function check(channel, user) {
  if (PUBLIC.has(channel)) return
  if (!user) throw new Error('Entra con tu PIN para continuar')
  if (user.role === 'admin' || LOGGED.has(channel)) return
  if (BY_ROLE[user.role]?.has(channel)) return
  throw new Error('Tu puesto no tiene permiso para hacer esto')
}

// Solo quien abrió la caja (o el dueño) puede usarla, verla o cerrarla.
function requireOwnSession(user, sessionId) {
  if (user.role === 'admin') return
  const s = getDB().prepare('SELECT user_id FROM cash_sessions WHERE id = ?').get(sessionId ?? null)
  if (!s || s.user_id !== user.id) throw new Error('Esa caja la abrió otra persona')
}

// Lo cobrado o cancelado es de quien abrió esa caja; una orden pendiente, del tipo de caja de su puesto.
function requireSale(user, saleId) {
  if (user.role === 'admin') return
  const sale = getDB().prepare(`
    SELECT s.status, s.cash_session_id, r.kind AS register_kind
    FROM sales s
    LEFT JOIN cash_sessions cs ON cs.id = s.cash_session_id
    LEFT JOIN registers r      ON r.id  = COALESCE(s.register_id, cs.register_id)
    WHERE s.id = ?
  `).get(saleId)
  if (!sale) return // el servicio contesta que no existe
  if (sale.status !== 'pending') return requireOwnSession(user, sale.cash_session_id)
  if (!canOpenRegister(user.role, sale.register_kind)) {
    throw new Error('Esa orden es de otra caja')
  }
}

function requireRegister(user, registerId) {
  if (user.role === 'admin') return
  const r = getDB().prepare('SELECT kind FROM registers WHERE id = ?').get(registerId ?? null)
  if (!r || !canOpenRegister(user.role, r.kind)) throw new Error('Esa caja no es de tu puesto')
}

// Lo que ve de las ventas: null = todas (dueño).
const salesViewer = (user) =>
  user.role === 'admin' ? null : { user_id: user.id, kind: user.role === 'secretaria' ? 'pedidos' : 'mostrador' }

// El costo de cada renglón es solo del dueño.
function saleFor(user, sale) {
  if (user.role === 'admin' || !sale?.items) return sale
  return { ...sale, items: sale.items.map(({ unit_cost_cents, ...i }) => i) }
}

// Datos de cliente que puede guardar cada quien: el crédito lo decide el dueño.
function customerData(user, { name, phone, address, ...rest } = {}) {
  return user.role === 'admin' ? { name, phone, address, ...rest } : { name, phone, address }
}

// Qué puede abrir esta persona al entrar.
function places(user) {
  return {
    office: user.role === 'admin' || user.role === 'encargado',
    registers: registers.getAll()
      .filter(r => r.active && canOpenRegister(user.role, r.kind))
      .map(r => ({
        id: r.id, name: r.name, kind: r.kind, session_id: r.session_id, user_name: r.user_name, opened_at: r.opened_at,
        available: !r.session_id || user.role === 'admin' || r.session_user_id === user.id,
      })),
    stations: stations.getAll()
      .filter(s => s.register_active && stations.allowedRoles(s).includes(user.role))
      .map(s => ({ id: s.id, name: s.name, kind: s.kind, register_name: s.register_name, register_kind: s.register_kind })),
  }
}

module.exports = {
  check, requireOwnSession, requireSale, requireRegister, salesViewer, saleFor, customerData, places,
}
