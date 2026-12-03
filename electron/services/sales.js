const { getDB } = require('../db/database')
const { enqueue } = require('./printQueue')
const { applyMovement } = require('./inventory')
const { requireActiveList, priceFor } = require('./priceLists')
const { localDate, round3, PAYMENT_METHODS } = require('./helpers')
const { allowedRoles } = require('./stations')

// ─── Internos ────────────────────────────────────────────────────────

function generateFolio(db) {
  const prefix = `V-${localDate().replace(/-/g, '')}-`
  const last = db.prepare(
    'SELECT folio FROM sales WHERE folio LIKE ? ORDER BY id DESC LIMIT 1'
  ).get(prefix + '%')
  const num = last ? parseInt(last.folio.slice(prefix.length), 10) + 1 : 1
  return prefix + String(num).padStart(3, '0')
}

function requireOpenSession(db, sessionId) {
  const session = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(sessionId)
  if (!session) throw new Error('Caja no encontrada')
  if (session.status !== 'open') throw new Error('La caja está cerrada. Ábrela para continuar.')
  return session
}

// Los precios salen del catálogo (lista elegida o precio general), nunca del renderer.
function buildLines(db, items, priceListId = null) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('La orden no tiene productos')
  const getProduct = db.prepare('SELECT * FROM products WHERE id = ?')

  return items.map(item => {
    const p = getProduct.get(item.product_id)
    if (!p || !p.active) throw new Error(`Corte no disponible: ${item.product_name || item.product_id}`)

    const raw = Number(item.quantity)
    if (p.unit === 'pieza' && !Number.isInteger(raw)) throw new Error(`${p.name} se vende por pieza completa`)
    const quantity = p.unit === 'kg' ? round3(raw) : raw
    if (!(quantity > 0)) throw new Error(`Cantidad inválida para ${p.name}`)

    const price = priceFor(db, p, priceListId)
    return {
      product_id: p.id,
      product_name: p.name,
      unit: p.unit,
      quantity,
      unit_price_cents: price,
      unit_cost_cents: p.cost_cents,
      subtotal_cents: Math.round(quantity * price),
    }
  })
}

function insertLines(db, saleId, lines) {
  const insert = db.prepare(`
    INSERT INTO sale_items
      (sale_id, product_id, product_name, unit, quantity, unit_price_cents, unit_cost_cents, subtotal_cents)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const l of lines) {
    insert.run(saleId, l.product_id, l.product_name, l.unit, l.quantity,
      l.unit_price_cents, l.unit_cost_cents, l.subtotal_cents)
  }
  return lines.reduce((s, l) => s + l.subtotal_cents, 0)
}

// Cambia los cortes o cantidades de una orden pendiente y recalcula el total.
function replaceLines(db, saleId, items, priceListId) {
  const lines = buildLines(db, items, priceListId)
  db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(saleId)
  const total = insertLines(db, saleId, lines)
  db.prepare('UPDATE sales SET total_cents = ? WHERE id = ?').run(total, saleId)
}

function resolvePayment(db, total, { payment_method, paid_cents = 0, customer_id = null }) {
  if (!PAYMENT_METHODS.includes(payment_method)) throw new Error('Forma de pago inválida')
  const paid = Math.max(0, Math.round(Number(paid_cents) || 0))

  if (payment_method === 'efectivo') {
    if (paid < total) throw new Error('El efectivo recibido no cubre el total')
    return { payment_method, paid_cents: paid, change_cents: paid - total, customer_id, owed_cents: 0 }
  }

  if (payment_method === 'credito') {
    if (!customer_id) throw new Error('Una venta a crédito requiere cliente')
    const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND active = 1').get(customer_id)
    if (!customer) throw new Error('Cliente no encontrado')
    const abono = Math.min(paid, total)
    const owed = total - abono
    if (owed > 0 && !customer.credit_allowed) throw new Error('El dueño no ha autorizado crédito para este cliente')
    if (customer.credit_limit_cents > 0 && customer.balance_cents + owed > customer.credit_limit_cents) {
      throw new Error('La venta excede el límite de crédito del cliente')
    }
    return { payment_method, paid_cents: abono, change_cents: 0, customer_id, owed_cents: owed }
  }

  // tarjeta / transferencia: se cobra exacto
  return { payment_method, paid_cents: total, change_cents: 0, customer_id, owed_cents: 0 }
}

const ORDER_TYPES = ['mostrador', 'domicilio', 'recoger']

// Domicilio y para recoger necesitan a quién; domicilio además la dirección.
// En una caja de pedidos también el teléfono y cuándo se entrega.
function orderFields(d, { requirePedido = false } = {}) {
  const type = d.order_type || (requirePedido ? null : 'mostrador')
  if (requirePedido && !['domicilio', 'recoger'].includes(type)) {
    throw new Error('Esta caja es de pedidos: elige domicilio o para recoger')
  }
  if (!ORDER_TYPES.includes(type)) throw new Error('Tipo de orden inválido')
  const f = {
    order_type: type,
    contact_name: cleanText(d.contact_name),
    contact_phone: cleanText(d.contact_phone),
    contact_address: cleanText(d.contact_address),
    deliver_at: cleanText(d.deliver_at),
  }
  if (type !== 'mostrador' && !f.contact_name) throw new Error('Escribe el nombre de quien hace el pedido')
  if (type === 'domicilio' && !f.contact_address) throw new Error('Escribe la dirección de entrega')
  if (requirePedido && !f.contact_phone) throw new Error('Escribe el teléfono de quien hace el pedido')
  if (requirePedido && !f.deliver_at) throw new Error('Elige el día y la hora de entrega')
  return f
}

const isPedido = (orderType) => orderType === 'domicilio' || orderType === 'recoger'

function insertSale(db, base, lines) {
  const result = db.prepare(`
    INSERT INTO sales (cash_session_id, register_id, station_id, customer_id, user_id, prepared_by, folio, reference,
                       order_type, contact_name, contact_phone, contact_address, deliver_at,
                       total_cents, status, notes, price_list_id, prep_status)
    VALUES (@cash_session_id, @register_id, @station_id, @customer_id, @user_id, @prepared_by, @folio, @reference,
            @order_type, @contact_name, @contact_phone, @contact_address, @deliver_at,
            0, 'pending', @notes, @price_list_id, @prep_status)
  `).run({
    station_id: null, prepared_by: null, ...base, folio: generateFolio(db),
    prep_status: isPedido(base.order_type) ? 'pendiente' : null, // los pedidos van a la lista de preparación
  })
  const saleId = result.lastInsertRowid
  const total = insertLines(db, saleId, lines)
  db.prepare('UPDATE sales SET total_cents = ? WHERE id = ?').run(total, saleId)
  return saleId
}

function insertOrder(db, {
  cash_session_id, items, reference = null, customer_id = null, notes = null, user_id = null, price_list_id = null,
  ...rest
}) {
  const session = requireOpenSession(db, cash_session_id)
  const list = requireActiveList(db, price_list_id || null)
  const lines = buildLines(db, items, list?.id ?? null)
  return insertSale(db, {
    cash_session_id: session.id, register_id: session.register_id, customer_id: customer_id || null,
    user_id: user_id ?? session.user_id, reference: cleanText(reference), notes: cleanText(notes),
    price_list_id: list?.id ?? null, ...orderFields(rest),
  }, lines)
}

// ─── Tablas de carniceros y toma de pedidos ─────────────────────────

/**
 * El carnicero despacha la orden en su tabla y la manda a SU caja asignada.
 * En una tabla de caja de pedidos, la cajera (o el carnicero) levanta el pedido con los datos del cliente.
 * La caja no tiene que estar abierta: la orden espera en la cola y se cobra al abrir.
 */
function createStationOrder({ station_id, user_id, items, reference = null, notes = null, ...rest }) {
  const db = getDB()
  const id = db.transaction(() => {
    const station = db.prepare(`
      SELECT st.*, r.name AS register_name, r.kind AS register_kind, r.active AS register_active
      FROM stations st JOIN registers r ON r.id = st.register_id WHERE st.id = ?
    `).get(station_id)
    if (!station || !station.active) throw new Error('Tabla no disponible')
    if (station.kind === 'preparacion') throw new Error('Esta tabla es de preparación: no levanta pedidos')
    if (!station.register_active) throw new Error('La caja de esta tabla está deshabilitada')
    const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(user_id)
    if (!user || !allowedRoles(station).includes(user.role)) throw new Error('Usuario sin permiso para despachar')

    const session = db.prepare("SELECT id FROM cash_sessions WHERE register_id = ? AND status = 'open'").get(station.register_id)
    if (!session) throw new Error(`${station.register_name} está cerrada. Pide que la abran para poder mandar.`)
    const saleId = insertSale(db, {
      cash_session_id: session.id, register_id: station.register_id, station_id: station.id,
      customer_id: null, user_id: null, prepared_by: user.id, reference: cleanText(reference), notes: cleanText(notes),
      price_list_id: null, ...orderFields(rest, { requirePedido: station.register_kind === 'pedidos' }),
    }, buildLines(db, items))
    enqueue(db, saleId, station.register_id) // se imprime sola en la impresora de su caja
    return saleId
  })()
  return getById(id)
}

// Órdenes por cobrar de una caja (las de sus tablas y las que se guardaron en ella).
function getQueue(registerId) {
  return getDB().prepare(`
    SELECT s.*, st.name AS station_name, pb.name AS prepared_by_name, rb.name AS ready_by_name, cu.name AS customer_name,
           pj.status AS print_status, pj.error AS print_error,
           (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
    FROM sales s
    LEFT JOIN stations st ON st.id = s.station_id
    LEFT JOIN print_jobs pj ON pj.sale_id = s.id AND pj.kind = 'orden'
    LEFT JOIN users pb    ON pb.id = s.prepared_by
    LEFT JOIN users rb    ON rb.id = s.ready_by
    LEFT JOIN customers cu ON cu.id = s.customer_id
    WHERE s.status = 'pending' AND s.register_id = ?
    ORDER BY s.created_at, s.id
  `).all(registerId)
}

// Lo que ha despachado una tabla hoy, para que el carnicero vea si ya se cobró
// (y la cajera de pedidos si ya está preparado).
function getStationOrders(stationId, limit = 30) {
  return getDB().prepare(`
    SELECT s.id, s.folio, s.status, s.total_cents, s.order_type, s.contact_name, s.reference, s.created_at,
           s.completed_at, s.cancel_reason, s.deliver_at, s.prep_status, s.ready_at, pb.name AS prepared_by_name
    FROM sales s LEFT JOIN users pb ON pb.id = s.prepared_by
    WHERE s.station_id = ? AND date(s.created_at) = date('now', 'localtime')
    ORDER BY s.id DESC LIMIT ?
  `).all(stationId, limit)
}

// ─── Preparación de pedidos ─────────────────────────────────────────

const PREP_SELECT = `
  SELECT s.id, s.folio, s.status, s.order_type, s.contact_name, s.contact_phone, s.contact_address, s.deliver_at,
         s.notes, s.reference, s.total_cents, s.created_at, s.prep_status, s.ready_at, s.comanda_printed_at,
         pb.name AS taken_by_name, rb.name AS ready_by_name, st.name AS station_name
  FROM sales s
  LEFT JOIN users pb    ON pb.id = s.prepared_by
  LEFT JOIN users rb    ON rb.id = s.ready_by
  LEFT JOIN stations st ON st.id = s.station_id
`
// Primero los que tienen día y hora ('YYYY-MM-DD HH:MM'), por hora; luego los de hora escrita a mano.
const BY_DELIVERY = `
  ORDER BY (s.deliver_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]') DESC,
           s.deliver_at, s.created_at, s.id
`

function withItems(db, rows) {
  const items = db.prepare('SELECT id, product_id, product_name, unit, quantity FROM sale_items WHERE sale_id = ? ORDER BY id')
  return rows.map(r => ({ ...r, items: items.all(r.id) }))
}

// Pedidos de una caja de pedidos que faltan por preparar (cobrados o no), en orden de entrega.
function getPrepQueue(registerId) {
  const db = getDB()
  return withItems(db, db.prepare(`
    ${PREP_SELECT}
    WHERE s.register_id = ? AND s.prep_status = 'pendiente' AND s.status <> 'cancelled'
    ${BY_DELIVERY}
  `).all(registerId))
}

// Los que se marcaron como hechos hoy.
function getPrepDone(registerId, limit = 40) {
  const db = getDB()
  return withItems(db, db.prepare(`
    ${PREP_SELECT}
    WHERE s.register_id = ? AND s.prep_status = 'listo' AND s.status <> 'cancelled'
      AND date(s.ready_at) = date('now', 'localtime')
    ORDER BY s.ready_at DESC, s.id DESC LIMIT ?
  `).all(registerId, limit))
}

function requirePrepOrder(db, id) {
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id)
  if (!sale || !sale.prep_status) throw new Error('Pedido no encontrado')
  if (sale.status === 'cancelled') throw new Error('Este pedido fue cancelado')
  return sale
}

/**
 * El carnicero de pedidos lo marca como hecho. items = [{ item_id, quantity }] con lo que pesó de verdad:
 * si el pedido no se ha cobrado, el total se recalcula; si ya se cobró, las cantidades no cambian.
 * Cantidad 0 quita el corte (no había).
 */
function markReady(id, { user_id = null, items } = {}) {
  const db = getDB()
  db.transaction(() => {
    const sale = requirePrepOrder(db, id)
    if (sale.prep_status === 'listo') throw new Error('Este pedido ya está marcado como hecho')

    if (Array.isArray(items) && items.length) {
      const current = db.prepare('SELECT id, product_id, quantity FROM sale_items WHERE sale_id = ?').all(id)
      const real = new Map()
      for (const i of items) {
        const q = Number(i.quantity)
        if (!Number.isFinite(q) || q < 0) throw new Error('Cantidad inválida')
        real.set(Number(i.item_id), round3(q))
      }
      const changed = current.some(c => real.has(c.id) && real.get(c.id) !== c.quantity)
      if (changed) {
        if (sale.status !== 'pending') throw new Error('El pedido ya se cobró: no se pueden cambiar las cantidades')
        const next = current
          .map(c => ({ product_id: c.product_id, quantity: real.has(c.id) ? real.get(c.id) : c.quantity }))
          .filter(i => i.quantity > 0)
        if (!next.length) throw new Error('El pedido se quedaría sin cortes. Cancélalo desde la caja.')
        replaceLines(db, id, next, sale.price_list_id)
      }
    }

    db.prepare(`
      UPDATE sales SET prep_status = 'listo', ready_at = datetime('now', 'localtime'), ready_by = ? WHERE id = ?
    `).run(user_id, id)
  })()
  return getById(id)
}

// Por si se marcó como hecho por error.
function reopenPrep(id) {
  const db = getDB()
  const sale = requirePrepOrder(db, id)
  if (sale.prep_status !== 'listo') throw new Error('Este pedido todavía no está marcado como hecho')
  db.prepare("UPDATE sales SET prep_status = 'pendiente', ready_at = NULL, ready_by = NULL WHERE id = ?").run(id)
  return getById(id)
}

function markComandaPrinted(id) {
  getDB().prepare("UPDATE sales SET comanda_printed_at = datetime('now', 'localtime') WHERE id = ?").run(id)
}

function completeOrder(db, id, data) {
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id)
  if (!sale) throw new Error('Orden no encontrada')
  if (sale.status !== 'pending') throw new Error('La orden ya fue cobrada o cancelada')

  // La orden se cobra en la caja donde se completa (puede venir de un turno anterior).
  const session = requireOpenSession(db, data.cash_session_id ?? sale.cash_session_id)
  const pay = resolvePayment(db, sale.total_cents, {
    ...data,
    customer_id: data.customer_id ?? sale.customer_id,
  })

  const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(id)
  const costOf = db.prepare('SELECT cost_cents FROM products WHERE id = ?')
  const setCost = db.prepare('UPDATE sale_items SET unit_cost_cents = ? WHERE id = ?')
  const userId = data.user_id ?? session.user_id

  for (const item of items) {
    setCost.run(costOf.get(item.product_id)?.cost_cents ?? 0, item.id)
    applyMovement(db, {
      product_id: item.product_id, quantity: -item.quantity, type: 'venta',
      ref_type: 'sale', ref_id: id, user_id: userId,
    })
  }

  if (pay.owed_cents > 0) {
    db.prepare('UPDATE customers SET balance_cents = balance_cents + ? WHERE id = ?')
      .run(pay.owed_cents, pay.customer_id)
  }

  db.prepare(`
    UPDATE sales
    SET status = 'completed', cash_session_id = ?, customer_id = ?, user_id = COALESCE(user_id, ?),
        payment_method = ?, paid_cents = ?, change_cents = ?,
        completed_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(session.id, pay.customer_id || null, userId, pay.payment_method, pay.paid_cents, pay.change_cents, id)
}

function cleanText(v) {
  const s = v == null ? '' : String(v).trim()
  return s || null
}

// ─── API ─────────────────────────────────────────────────────────────

// Venta de mostrador directa: crea y cobra en un solo paso.
function register(data) {
  const db = getDB()
  const id = db.transaction(() => {
    const saleId = insertOrder(db, data)
    completeOrder(db, saleId, data)
    return saleId
  })()
  return getById(id)
}

// Orden pendiente (pedido a domicilio, apartado): no descuenta inventario hasta cobrarse.
function createOrder(data) {
  const db = getDB()
  const id = db.transaction(() => insertOrder(db, data))()
  return getById(id)
}

function updateOrder(id, { items, reference, customer_id, notes, price_list_id, ...contact }) {
  const db = getDB()
  db.transaction(() => {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id)
    if (!sale) throw new Error('Orden no encontrada')
    if (sale.status !== 'pending') throw new Error('Solo se pueden editar órdenes pendientes')

    // Cambiar de lista vuelve a calcular los precios de la orden.
    const listChanged = price_list_id !== undefined && (price_list_id || null) !== sale.price_list_id
    if (listChanged) {
      const list = requireActiveList(db, price_list_id || null)
      db.prepare('UPDATE sales SET price_list_id = ? WHERE id = ?').run(list?.id ?? null, id)
      items = items || db.prepare('SELECT product_id, quantity FROM sale_items WHERE sale_id = ?').all(id)
    }

    if (items) {
      const listId = db.prepare('SELECT price_list_id FROM sales WHERE id = ?').get(id).price_list_id
      replaceLines(db, id, items, listId)
    }
    if (reference !== undefined)   db.prepare('UPDATE sales SET reference = ? WHERE id = ?').run(cleanText(reference), id)
    if (notes !== undefined)       db.prepare('UPDATE sales SET notes = ? WHERE id = ?').run(cleanText(notes), id)
    if (customer_id !== undefined) db.prepare('UPDATE sales SET customer_id = ? WHERE id = ?').run(customer_id || null, id)

    const keys = ['order_type', 'contact_name', 'contact_phone', 'contact_address', 'deliver_at']
    if (keys.some(k => contact[k] !== undefined)) {
      const merged = Object.fromEntries(keys.map(k => [k, contact[k] !== undefined ? contact[k] : sale[k]]))
      const f = orderFields(merged)
      db.prepare(`
        UPDATE sales SET order_type = ?, contact_name = ?, contact_phone = ?, contact_address = ?, deliver_at = ?
        WHERE id = ?
      `).run(f.order_type, f.contact_name, f.contact_phone, f.contact_address, f.deliver_at, id)
    }
  })()
  return getById(id)
}

function complete(id, data) {
  const db = getDB()
  db.transaction(() => completeOrder(db, id, data))()
  return getById(id)
}

// Nunca se borra: queda con motivo. Si ya estaba cobrada, regresa inventario y saldo de crédito.
function cancel(id, reason, user_id = null) {
  const db = getDB()
  const motivo = cleanText(reason)
  if (!motivo) throw new Error('Indica el motivo de la cancelación')

  db.transaction(() => {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id)
    if (!sale) throw new Error('Venta no encontrada')
    if (sale.status === 'cancelled') throw new Error('La venta ya está cancelada')

    if (sale.status === 'completed') {
      const session = db.prepare('SELECT status FROM cash_sessions WHERE id = ?').get(sale.cash_session_id)
      if (session?.status !== 'open') {
        throw new Error('No se puede cancelar: la caja de esta venta ya se cerró')
      }

      const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(id)
      for (const item of items) {
        applyMovement(db, {
          product_id: item.product_id, quantity: item.quantity, type: 'cancelacion',
          ref_type: 'sale', ref_id: id, reason: motivo, user_id,
        })
      }

      if (sale.payment_method === 'credito' && sale.customer_id) {
        const owed = sale.total_cents - sale.paid_cents
        if (owed > 0) {
          db.prepare('UPDATE customers SET balance_cents = MAX(0, balance_cents - ?) WHERE id = ?')
            .run(owed, sale.customer_id)
        }
      }
    }

    db.prepare(`
      UPDATE sales SET status = 'cancelled', cancel_reason = ?, cancelled_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(motivo, id)
  })()

  return getById(id)
}

/**
 * filters:
 *  date | from,to       — día o rango (YYYY-MM-DD)
 *  time_from, time_to   — rango de hora (HH:MM) dentro de esos días
 *  date_field           — 'created' (órdenes) | 'completed' (ventas de mostrador)
 *  status | statuses[]  — pending / completed / cancelled
 *  cash_session_id, search (folio, referencia o cliente)
 */
// viewer ({ user_id, kind }) lo pone main.js: lo cobrado o cancelado en sus turnos
// y las órdenes pendientes de su tipo de caja.
function getAll(filters = {}, viewer = null) {
  const db = getDB()
  const {
    date, from, to, time_from, time_to, date_field = 'created',
    status, statuses, cash_session_id, search, limit = 1000,
  } = filters
  const col = date_field === 'completed' ? 'COALESCE(s.completed_at, s.created_at)' : 's.created_at'
  const where = []
  const params = []

  if (date)            { where.push(`date(${col}) = date(?)`); params.push(date) }
  else if (from && to) { where.push(`date(${col}) BETWEEN date(?) AND date(?)`); params.push(from, to) }
  if (time_from)       { where.push(`time(${col}) >= time(?)`); params.push(time_from) }
  if (time_to)         { where.push(`time(${col}) <= time(?)`); params.push(time_to.length === 5 ? time_to + ':59' : time_to) }

  if (status) { where.push('s.status = ?'); params.push(status) }
  else if (Array.isArray(statuses) && statuses.length) {
    where.push(`s.status IN (${statuses.map(() => '?').join(',')})`)
    params.push(...statuses)
  }

  if (cash_session_id) { where.push('s.cash_session_id = ?'); params.push(cash_session_id) }
  if (viewer) {
    where.push("((s.status <> 'pending' AND cs.user_id = ?) OR (s.status = 'pending' AND r.kind = ?))")
    params.push(viewer.user_id, viewer.kind)
  }
  if (search) {
    where.push('(s.folio LIKE ? OR s.reference LIKE ? OR cu.name LIKE ?)')
    const like = `%${search}%`
    params.push(like, like, like)
  }

  params.push(limit)
  return db.prepare(`
    SELECT s.*, cu.name AS customer_name, u.name AS user_name, r.name AS register_name, pl.name AS price_list_name, st.name AS station_name, pb.name AS prepared_by_name,
           rb.name AS ready_by_name,
           (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count
    FROM sales s
    LEFT JOIN cash_sessions cs ON cs.id = s.cash_session_id
    LEFT JOIN registers r      ON r.id  = COALESCE(s.register_id, cs.register_id)
    LEFT JOIN stations st      ON st.id = s.station_id
    LEFT JOIN users pb         ON pb.id = s.prepared_by
    LEFT JOIN users rb         ON rb.id = s.ready_by
    LEFT JOIN customers cu     ON cu.id = s.customer_id
    LEFT JOIN users u          ON u.id  = s.user_id
    LEFT JOIN price_lists pl   ON pl.id = s.price_list_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${col} DESC, s.id DESC
    LIMIT ?
  `).all(...params)
}

function getById(id) {
  const db = getDB()
  const sale = db.prepare(`
    SELECT s.*, cu.name AS customer_name, cu.balance_cents AS customer_balance_cents,
           u.name AS user_name, r.name AS register_name, r.kind AS register_kind, pl.name AS price_list_name,
           st.name AS station_name, pb.name AS prepared_by_name, rb.name AS ready_by_name
    FROM sales s
    LEFT JOIN cash_sessions cs ON cs.id = s.cash_session_id
    LEFT JOIN registers r      ON r.id  = COALESCE(s.register_id, cs.register_id)
    LEFT JOIN stations st      ON st.id = s.station_id
    LEFT JOIN users pb         ON pb.id = s.prepared_by
    LEFT JOIN users rb         ON rb.id = s.ready_by
    LEFT JOIN customers cu     ON cu.id = s.customer_id
    LEFT JOIN users u          ON u.id  = s.user_id
    LEFT JOIN price_lists pl   ON pl.id = s.price_list_id
    WHERE s.id = ?
  `).get(id)
  if (!sale) throw new Error('Venta no encontrada')
  sale.items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id').all(id)
  return sale
}

function countPending(viewer = null) {
  return getDB().prepare(`
    SELECT COUNT(*) AS n FROM sales s
    LEFT JOIN cash_sessions cs ON cs.id = s.cash_session_id
    LEFT JOIN registers r      ON r.id  = COALESCE(s.register_id, cs.register_id)
    WHERE s.status = 'pending' AND (? IS NULL OR r.kind = ?)
  `).get(viewer?.kind ?? null, viewer?.kind ?? null).n
}

module.exports = {
  register, createOrder, updateOrder, complete, cancel, getAll, getById, countPending,
  createStationOrder, getQueue, getStationOrders,
  getPrepQueue, getPrepDone, markReady, reopenPrep, markComandaPrinted,
}
