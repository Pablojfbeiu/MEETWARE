/**
 * Permisos de la app de escritorio. main.js revisa cada llamada aquí antes de atenderla:
 * lo que no está en estas listas es solo del dueño.
 */
const { getDB } = require('../db/database')
const registers = require('./registers')
const stations = require('./stations')
const { canOpenRegister, isButcher } = require('./roles')

// Antes de entrar con PIN.
const PUBLIC = new Set(['app:now', 'settings:get', 'auth:users', 'auth:login', 'auth:logout', 'auth:current'])

// Cualquiera que ya entró.
const LOGGED = new Set(['auth:places', 'auth:openTabla', 'auth:adminStatus', 'auth:lockAdmin'])

// Cajera y secretaria: vender, cobrar, clientes y su propio corte.
const SELLERS = new Set([
  'products:getAll', 'inventory:getStock', 'priceLists:getAll', 'registers:getAll',
  'sale:register', 'sale:createOrder', 'sale:updateOrder', 'sale:complete', 'sale:cancel',
  'sale:getAll', 'sale:getById', 'sale:getQueue', 'sale:countPending',
  'customers:getAll', 'customers:create', 'customers:update', 'customers:delete',
  'customers:addPayment', 'customers:statement',
  'cash:open', 'cash:close', 'cash:getOpen', 'cash:getById', 'cash:getAll', 'cash:summary',
  'print:html', 'print:comanda',
])

function check(channel, user) {
  if (PUBLIC.has(channel)) return
  if (!user) throw new Error('Entra con tu PIN para continuar')
  if (user.role === 'admin' || LOGGED.has(channel)) return
  if (!isButcher(user.role) && SELLERS.has(channel)) return
  throw new Error('Tu puesto no tiene permiso para hacer esto')
}

// Solo quien abrió la caja (o el dueño) puede usarla, verla o cerrarla.
function requireOwnSession(user, sessionId) {
  if (user.role === 'admin') return
  const s = getDB().prepare('SELECT user_id FROM cash_sessions WHERE id = ?').get(sessionId ?? null)
  if (!s || s.user_id !== user.id) throw new Error('Esa caja la abrió otra persona')
}

// Una venta cobrada es de quien abrió esa caja; una orden pendiente, del tipo de caja de su puesto.
function requireSale(user, saleId) {
  if (user.role === 'admin') return
  const sale = getDB().prepare(`
    SELECT s.status, s.cash_session_id, r.kind AS register_kind
    FROM sales s LEFT JOIN registers r ON r.id = s.register_id WHERE s.id = ?
  `).get(saleId)
  if (!sale) return // el servicio contesta que no existe
  if (sale.status === 'completed') return requireOwnSession(user, sale.cash_session_id)
  if (sale.register_kind && !canOpenRegister(user.role, sale.register_kind)) {
    throw new Error('Esa orden es de otra caja')
  }
}

// Qué puede abrir esta persona al entrar.
function places(user) {
  return {
    office: user.role === 'admin',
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

module.exports = { check, requireOwnSession, requireSale, places }
