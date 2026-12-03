// Pruebas de los servicios de Electron contra una BD SQLite en memoria.
// Correr con: npm test  (usa el Node de Electron porque better-sqlite3 está compilado para él)
const nodeTest = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const { initDB, getDB } = require('../electron/db/database')
const { runMigrations } = require('../electron/db/migrate')
const bcrypt = require('bcryptjs')

const products  = require('../electron/services/products')
const sales     = require('../electron/services/sales')
const purchases = require('../electron/services/purchases')
const cash      = require('../electron/services/cashSession')
const registers = require('../electron/services/registers')
const inventory = require('../electron/services/inventory')
const customers = require('../electron/services/customers')
const reports   = require('../electron/services/reports')
const priceLists = require('../electron/services/priceLists')
const microsip  = require('../electron/services/microsipImport')
const stations  = require('../electron/services/stations')
const users     = require('../electron/services/usersService')
const { AdminSessions, Logins } = require('../electron/services/auth')
const access = require('../electron/services/access')
const printQueue = require('../electron/services/printQueue')
const { createTablaServer } = require('../electron/server/tablaServer')
const http = require('http')
const os = require('os')
const { localDate } = require('../electron/services/helpers')
const { comandaHtml } = require('../electron/services/comanda')

const silence = (fn) => {
  const log = console.log
  console.log = () => {}
  try { return fn() } finally { console.log = log }
}

function freshDB() {
  initDB(':memory:')
  silence(runMigrations)
  getDB().prepare("INSERT INTO users (name, role, pin_hash) VALUES ('Admin', 'admin', ?)")
    .run(bcrypt.hashSync('1234', 4))
}

const kg = (name, price, extra = {}) =>
  products.create({ name, category: 'Res', unit: 'kg', price_cents: price, ...extra })

const openCaja = (register_id = 1, opening = 50000) =>
  cash.open({ register_id, user_id: 1, pin: '1234', opening_amount_cents: opening })

const stockOf = (id) => products.getById(id).stock

// node:test de Electron 22 (Node 16) no tiene beforeEach: cada prueba arranca con BD nueva.
const test = (name, fn) => nodeTest(name, () => { freshDB(); return fn() })

// ─── Migración ──────────────────────────────────────────────────────

test('la migración 003 conserva ventas, abonos y existencias de una BD anterior', () => {
  initDB(':memory:')
  const db = getDB()
  const dir = path.join(__dirname, '../electron/db/migrations')
  db.exec('CREATE TABLE _migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL UNIQUE, applied_at TEXT)')
  for (const f of ['001_initial.sql', '002_customer_payments.sql']) {
    db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
    db.prepare('INSERT INTO _migrations (filename) VALUES (?)').run(f)
  }
  db.exec(`
    INSERT INTO users (id, name, role, pin_hash) VALUES (1, 'Admin', 'admin', 'x');
    INSERT INTO customers (id, name, balance_cents) VALUES (1, 'Doña Lupe', 5000);
    INSERT INTO products (id, name, unit, price_cents, stock) VALUES (1, 'Diezmillo', 'kg', 18000, 7.5);
    INSERT INTO cash_sessions (id, user_id, opening_amount_cents) VALUES (1, 1, 10000);
    INSERT INTO sales (id, cash_session_id, customer_id, folio, total_cents, payment_method, paid_cents, created_at)
      VALUES (1, 1, 1, 'V-20260601-001', 9000, 'credito', 4000, '2026-06-01 10:00:00');
    INSERT INTO sale_items (sale_id, product_id, product_name, unit, quantity, unit_price_cents, subtotal_cents)
      VALUES (1, 1, 'Diezmillo', 'kg', 0.5, 18000, 9000);
    INSERT INTO customer_payments (customer_id, amount_cents, method) VALUES (1, 1000, 'efectivo');
  `)

  silence(runMigrations)

  const sale = sales.getById(1)
  assert.equal(sale.folio, 'V-20260601-001')
  assert.equal(sale.user_id, 1)
  assert.equal(sale.completed_at, '2026-06-01 10:00:00')
  assert.equal(sale.items.length, 1)
  assert.equal(sale.register_name, 'Caja 1')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM customer_payments').get().n, 1)
  assert.deepEqual(db.pragma('foreign_key_check'), [])

  const kardex = inventory.getMovements({ product_id: 1 })
  assert.equal(kardex.length, 1)
  assert.equal(kardex[0].type, 'inicial')
  assert.equal(kardex[0].stock_after, 7.5)
})

// ─── Cajas ──────────────────────────────────────────────────────────

test('abrir caja exige PIN correcto y una sola sesión por caja', () => {
  assert.throws(() => cash.open({ register_id: 1, user_id: 1, pin: '0000' }), /PIN incorrecto/)
  const s = openCaja()
  assert.equal(s.register_name, 'Caja 1')
  assert.equal(s.user_name, 'Admin')
  assert.throws(() => openCaja(), /ya está abierta/)

  const caja2 = registers.create({ name: 'Caja 2' })
  openCaja(caja2.id, 0)
  assert.equal(cash.getOpen().length, 2)
  assert.throws(() => registers.update(caja2.id, { active: false }), /Cierra la caja/)
})

// ─── Ventas ─────────────────────────────────────────────────────────

test('la venta descuenta inventario, usa el precio del catálogo y deja kardex', () => {
  const p = kg('Arrachera', 22000, { stock: 10 })
  const s = openCaja()

  const sale = sales.register({
    cash_session_id: s.id,
    items: [{ product_id: p.id, quantity: 1.25, unit_price_cents: 1 }], // precio del renderer se ignora
    payment_method: 'efectivo',
    paid_cents: 30000,
  })

  assert.equal(sale.total_cents, 27500)
  assert.equal(sale.change_cents, 2500)
  assert.equal(sale.status, 'completed')
  assert.match(sale.folio, new RegExp(`^V-${localDate().replace(/-/g, '')}-001$`))
  assert.equal(stockOf(p.id), 8.75)

  const [mov] = inventory.getMovements({ product_id: p.id, type: 'venta' })
  assert.equal(mov.quantity, -1.25)
  assert.equal(mov.stock_after, 8.75)
  assert.equal(mov.ref_label, sale.folio)
})

test('efectivo insuficiente y piezas fraccionadas se rechazan', () => {
  const p = kg('Bistec', 19000, { stock: 5 })
  const chorizo = products.create({ name: 'Chorizo', unit: 'pieza', price_cents: 3500, stock: 10 })
  const s = openCaja()

  assert.throws(() => sales.register({
    cash_session_id: s.id, items: [{ product_id: p.id, quantity: 1 }],
    payment_method: 'efectivo', paid_cents: 100,
  }), /no cubre/)
  assert.throws(() => sales.register({
    cash_session_id: s.id, items: [{ product_id: chorizo.id, quantity: 1.5 }],
    payment_method: 'tarjeta',
  }), /pieza completa/)
  assert.equal(stockOf(p.id), 5)
})

test('el folio sigue contando después de 999', () => {
  const p = kg('Molida', 14500, { stock: 5 })
  const s = openCaja()
  const prefix = `V-${localDate().replace(/-/g, '')}-`
  getDB().prepare("INSERT INTO sales (cash_session_id, folio, total_cents, status) VALUES (?, ?, 0, 'cancelled')")
    .run(s.id, prefix + '999')
  const sale = sales.register({
    cash_session_id: s.id, items: [{ product_id: p.id, quantity: 1 }], payment_method: 'tarjeta',
  })
  assert.equal(sale.folio, prefix + '1000')
})

test('la orden pendiente no toca inventario hasta cobrarse, y se cobra en la caja actual', () => {
  const p = kg('Costilla', 12000, { stock: 4 })
  const s1 = openCaja()
  const order = sales.createOrder({
    cash_session_id: s1.id, reference: 'Comanda 15 · Calle Juárez',
    items: [{ product_id: p.id, quantity: 2 }],
  })
  assert.equal(order.status, 'pending')
  assert.equal(order.reference, 'Comanda 15 · Calle Juárez')
  assert.equal(stockOf(p.id), 4)
  assert.equal(sales.countPending(), 1)

  const edited = sales.updateOrder(order.id, { items: [{ product_id: p.id, quantity: 2.5 }] })
  assert.equal(edited.total_cents, 30000)

  // Se cierra la caja original; la orden se cobra al día siguiente en otra caja.
  cash.close({ session_id: s1.id, declared: { efectivo: 50000 } })
  const caja2 = registers.create({ name: 'Caja 2' })
  const s2 = openCaja(caja2.id, 0)
  const done = sales.complete(order.id, { cash_session_id: s2.id, payment_method: 'transferencia' })

  assert.equal(done.status, 'completed')
  assert.equal(done.cash_session_id, s2.id)
  assert.equal(done.paid_cents, 30000)
  assert.equal(stockOf(p.id), 1.5)
  assert.throws(() => sales.complete(order.id, { cash_session_id: s2.id, payment_method: 'efectivo', paid_cents: 99999 }), /ya fue cobrada/)
})

test('cancelar exige motivo; cancelar cobrada regresa inventario y saldo de crédito', () => {
  const p = kg('Cecina', 21000, { stock: 3 })
  const c = customers.create({ name: 'Restaurante El Güero' })
  const s = openCaja()

  const sale = sales.register({
    cash_session_id: s.id, items: [{ product_id: p.id, quantity: 1 }],
    payment_method: 'credito', customer_id: c.id, paid_cents: 5000,
  })
  assert.equal(customers.getById(c.id).balance_cents, 16000)
  assert.equal(stockOf(p.id), 2)

  assert.throws(() => sales.cancel(sale.id, '   '), /motivo/)
  sales.cancel(sale.id, 'Cliente se arrepintió')

  const after = sales.getById(sale.id)
  assert.equal(after.status, 'cancelled')
  assert.equal(after.cancel_reason, 'Cliente se arrepintió')
  assert.equal(stockOf(p.id), 3)
  assert.equal(customers.getById(c.id).balance_cents, 0)
  assert.equal(inventory.getMovements({ product_id: p.id, type: 'cancelacion' }).length, 1)
})

test('no se puede cancelar una venta de una caja ya cerrada', () => {
  const p = kg('Retazo', 8500, { stock: 3 })
  const s = openCaja()
  const sale = sales.register({ cash_session_id: s.id, items: [{ product_id: p.id, quantity: 1 }], payment_method: 'tarjeta' })
  cash.close({ session_id: s.id, declared: {} })
  assert.throws(() => sales.cancel(sale.id, 'Error'), /ya se cerró/)
})

test('crédito respeta el límite del cliente', () => {
  const p = kg('Lomo', 16000, { stock: 10 })
  const c = customers.create({ name: 'Taquería', credit_limit_cents: 20000 })
  const s = openCaja()
  assert.throws(() => sales.register({
    cash_session_id: s.id, items: [{ product_id: p.id, quantity: 2 }],
    payment_method: 'credito', customer_id: c.id,
  }), /límite de crédito/)
  assert.equal(stockOf(p.id), 10)
})

// ─── Entradas de mercancía ──────────────────────────────────────────

test('la entrada se captura a mano: kilos y piezas, costo opcional y costo promedio', () => {
  const filete = kg('Filete', 30000)
  const molida = kg('Molida', 15000, { stock: 10, cost_cents: 9000 })
  const chorizo = products.create({ name: 'Chorizo', category: 'Cerdo', unit: 'pieza', price_cents: 3800, cost_cents: 2000 })

  const p = purchases.register({
    supplier: 'Rancho San José', created_by: 1,
    items: [
      { product_id: filete.id, quantity: 20.5, unit_cost_cents: 18000 },
      { product_id: molida.id, quantity: 30, unit_cost_cents: 11000 },
      { product_id: chorizo.id, quantity: 40 }, // sin costo
    ],
  })

  assert.equal(p.total_cost_cents, 369000 + 330000)
  assert.equal(p.gross_weight_kg, 50.5) // las piezas no se suman como kilos
  assert.equal(p.waste_kg, 0)
  assert.deepEqual(p.items.map(i => [i.quantity, i.unit]), [[20.5, 'kg'], [30, 'kg'], [40, 'pieza']])
  assert.deepEqual([stockOf(filete.id), stockOf(molida.id), stockOf(chorizo.id)], [20.5, 40, 40])

  assert.equal(products.getById(filete.id).cost_cents, 18000)
  assert.equal(products.getById(molida.id).cost_cents, 10500) // 10 kg a $90 + 30 kg a $110
  assert.equal(products.getById(chorizo.id).cost_cents, 2000) // sin costo: conserva el que tenía

  const mov = inventory.getMovements({ product_id: chorizo.id, type: 'entrada' })[0]
  assert.equal(mov.ref_label, 'Rancho San José')
  assert.equal(mov.unit_cost_cents, 2000)
})

test('una entrada con un renglón inválido no guarda nada', () => {
  const filete = kg('Filete', 30000)
  const chorizo = products.create({ name: 'Chorizo', category: 'Cerdo', unit: 'pieza', price_cents: 3800 })
  const bad = (item, msg) => assert.throws(
    () => purchases.register({ items: [{ product_id: filete.id, quantity: 5 }, item] }), msg)

  bad({ product_id: chorizo.id, quantity: 1.5 }, /piezas completas/)
  bad({ product_id: chorizo.id, quantity: 0 }, /cuánto entró de Chorizo/)
  bad({ product_id: chorizo.id, quantity: 1, unit_cost_cents: -1 }, /costo de Chorizo/)
  bad({ product_id: 999, quantity: 1 }, /ya no existe/)
  assert.throws(() => purchases.register({ items: [] }), /al menos un producto/)
  assert.equal(stockOf(filete.id), 0)
  assert.equal(purchases.getAll().length, 0)
})

// ─── Existencias ────────────────────────────────────────────────────

test('ajuste por conteo físico y merma quedan en kardex', () => {
  const p = kg('Pierna', 11000, { stock: 5 })
  const r = inventory.adjust({ product_id: p.id, counted: 4.2 })
  assert.equal(r.difference, -0.8)
  assert.equal(stockOf(p.id), 4.2)
  assert.equal(inventory.adjust({ product_id: p.id, counted: 4.2 }).difference, 0)

  assert.throws(() => inventory.registerWaste({ product_id: p.id, quantity: 1, reason: '' }), /motivo/)
  inventory.registerWaste({ product_id: p.id, quantity: 0.2, reason: 'Se echó a perder' })
  assert.equal(stockOf(p.id), 4)

  const types = inventory.getMovements({ product_id: p.id }).map(m => m.type)
  assert.deepEqual(types, ['merma', 'ajuste', 'inicial'])
})

test('estado de existencias: agotado, bajo (manual y automático) y ok', () => {
  const agotado = kg('Agotado', 10000)
  inventory.adjust({ product_id: agotado.id, counted: 0 })
  getDB().prepare('INSERT INTO inventory_movements (product_id, type, quantity, stock_after) VALUES (?, ?, 0, 0)')
    .run(agotado.id, 'ajuste')
  const bajo = kg('Bajo', 10000, { stock: 1, min_stock: 2 })
  const auto = kg('Auto', 10000, { stock: 3 })
  const ok = kg('Ok', 10000, { stock: 50 })

  // Venta de 2 kg/día de "Auto" en el día → mínimo automático = 2 días × 2 kg = 4 kg > 1 kg restante.
  const s = openCaja()
  sales.register({ cash_session_id: s.id, items: [{ product_id: auto.id, quantity: 2 }], payment_method: 'tarjeta' })

  const st = Object.fromEntries(inventory.getStock().map(p => [p.id, p]))
  assert.equal(st[agotado.id].status, 'agotado')
  assert.equal(st[bajo.id].status, 'bajo')
  assert.equal(st[auto.id].status, 'bajo')
  assert.equal(st[auto.id].min_is_auto, true)
  assert.equal(st[auto.id].avg_daily, 2)
  assert.equal(st[auto.id].days_left, 0.5)
  assert.equal(st[ok.id].status, 'ok')

  const alerts = inventory.getAlerts()
  assert.deepEqual(alerts.items.map(i => i.name).sort(), ['Agotado', 'Auto', 'Bajo'])
})

test('cambiar el stock desde catálogo genera ajuste', () => {
  const p = kg('Suadero', 15000, { stock: 2 })
  products.update(p.id, { stock: 3.5 })
  const [mov] = inventory.getMovements({ product_id: p.id, type: 'ajuste' })
  assert.equal(mov.quantity, 1.5)
  assert.equal(mov.reason, 'Ajuste desde catálogo')
})

// ─── Cierre de caja ─────────────────────────────────────────────────

test('el cierre calcula lo esperado por forma de pago y el faltante/sobrante', () => {
  const p = kg('Diezmillo', 10000, { stock: 100 })
  const c = customers.create({ name: 'Don Beto' })
  const s = openCaja(1, 50000) // fondo $500

  const sell = (method, qty, extra = {}) => sales.register({
    cash_session_id: s.id, items: [{ product_id: p.id, quantity: qty }], payment_method: method, ...extra,
  })
  sell('efectivo', 2, { paid_cents: 20000 })            // $200
  sell('tarjeta', 1)                                      // $100
  sell('transferencia', 3)                                // $300
  sell('credito', 4, { customer_id: c.id, paid_cents: 10000 }) // $400: $100 anticipo efectivo, $300 fiado
  const cancelada = sell('efectivo', 1, { paid_cents: 10000 })
  sales.cancel(cancelada.id, 'Error de captura')
  customers.addPayment({ customer_id: c.id, amount_cents: 5000, method: 'efectivo', cash_session_id: s.id })

  const sum = cash.summary(s.id)
  assert.deepEqual(sum.expected, {
    efectivo: 50000 + 20000 + 10000 + 5000,
    tarjeta: 10000,
    transferencia: 30000,
    credito: 30000,
  })
  assert.equal(sum.total_sales_cents, 100000)
  assert.equal(sum.tickets_count, 4)
  assert.equal(sum.cancelled_count, 1)

  // Falta $20 en efectivo.
  const closed = cash.close({
    session_id: s.id,
    declared: { efectivo: 83000, tarjeta: 10000, transferencia: 30000, credito: 30000 },
  })
  assert.equal(closed.status, 'closed')
  assert.equal(closed.summary.difference.efectivo, -2000)
  assert.equal(closed.summary.difference_total, -2000)
  assert.equal(closed.difference_cents, -2000)
  assert.equal(closed.summary.declared_total, 153000)

  assert.throws(() => cash.close({ session_id: s.id, declared: {} }), /ya fue cerrada/)
  assert.throws(() => customers.addPayment({ customer_id: c.id, amount_cents: 100, cash_session_id: s.id }), /cerrada/)
})

// ─── Reportes ───────────────────────────────────────────────────────

test('el reporte del día incluye utilidad por corte con costo de la entrada', () => {
  const p = kg('Arrachera', 30000)
  purchases.register({
    items: [{ product_id: p.id, quantity: 10, unit_cost_cents: 20000 }],
  }) // costo $200/kg
  const s = openCaja()
  sales.register({ cash_session_id: s.id, items: [{ product_id: p.id, quantity: 2 }], payment_method: 'transferencia' })

  const r = reports.daily()
  assert.equal(r.date, localDate())
  assert.equal(r.total_cents, 60000)
  assert.equal(r.cost_cents, 40000)
  assert.equal(r.profit_cents, 20000)
  assert.equal(r.by_payment[0].payment_method, 'transferencia')
  assert.equal(r.top_products[0].profit_cents, 20000)
  assert.equal(r.top_products[0].cost_known, true)
  assert.equal(r.purchases.count, 1)
  assert.equal(r.purchases.kg, 10)
  assert.equal(r.purchases.cost_cents, 200000)
})

// ─── Listas de precios y claves ─────────────────────────────────────

test('la venta usa el precio de la lista elegida y, si no hay, el general', () => {
  const mayoreo = priceLists.create({ name: 'Mayoreo' })
  const bistec = kg('Bistec', 20000, { stock: 10, prices: { [mayoreo.id]: 18000 } })
  const molida = kg('Molida', 15000, { stock: 10 })
  const s = openCaja()

  const sale = sales.register({
    cash_session_id: s.id, price_list_id: mayoreo.id, payment_method: 'tarjeta',
    items: [{ product_id: bistec.id, quantity: 1 }, { product_id: molida.id, quantity: 1 }],
  })
  assert.equal(sale.price_list_name, 'Mayoreo')
  assert.deepEqual(sale.items.map(i => i.unit_price_cents), [18000, 15000])
  assert.equal(sale.total_cents, 33000)

  // Cambiar la lista de una orden pendiente recalcula sus precios.
  const order = sales.createOrder({ cash_session_id: s.id, items: [{ product_id: bistec.id, quantity: 2 }] })
  assert.equal(order.total_cents, 40000)
  assert.equal(sales.updateOrder(order.id, { price_list_id: mayoreo.id }).total_cents, 36000)

  priceLists.update(mayoreo.id, { active: false })
  assert.throws(() => sales.createOrder({
    cash_session_id: s.id, price_list_id: mayoreo.id, items: [{ product_id: bistec.id, quantity: 1 }],
  }), /no está disponible/)
})

test('una clave (principal o alterna) solo puede ser de un corte', () => {
  const a = kg('Pollo surtido', 10500, { code: '10', alt_codes: ['7501'] })
  assert.equal(products.getById(a.id).code, '10')
  assert.deepEqual(products.getById(a.id).alt_codes, ['7501'])
  assert.throws(() => kg('Otro', 100, { code: '10' }), /ya es de Pollo surtido/)
  assert.throws(() => kg('Otro', 100, { code: '7501' }), /ya es de Pollo surtido/)
  const b = kg('Pierna', 11000, { code: '11' })
  assert.throws(() => products.update(b.id, { alt_codes: ['10'] }), /ya es de Pollo surtido/)
})

// ─── Importación desde Microsip (datos sintéticos) ──────────────────

const MICROSIP = {
  VERSION_DB_EXP: [{ VERSION_DB: 1081 }],
  MAPEO_IDS: [
    { TIPO_OBJETO: 'LINART', OBJETO_ID: 1, NOMBRE: 'RES' },
    { TIPO_OBJETO: 'LINART', OBJETO_ID: 2, NOMBRE: 'CREMERIA' },
    { TIPO_OBJETO: 'ROLCVEART', OBJETO_ID: 17, NOMBRE: 'Clave principal' },
    { TIPO_OBJETO: 'ROLCVEART', OBJETO_ID: 18, NOMBRE: 'Clave alterna' },
    { TIPO_OBJETO: 'PRECIO_EMP', OBJETO_ID: 42, NOMBRE: 'Precio de lista' },
    { TIPO_OBJETO: 'PRECIO_EMP', OBJETO_ID: 44, NOMBRE: 'Mayoreo' },
    { TIPO_OBJETO: 'PRECIO_EMP', OBJETO_ID: 45, NOMBRE: 'Precio restaurantes' },
  ],
  ARTICULOS: [
    { ARTICULO_ID: 1, NOMBRE: 'BISTEC  DE RES ', ESTATUS: 'A', LINEA_ARTICULO_ID: 1, UNIDAD_VENTA: 'KG ', ES_PESO_VARIABLE: 'S' },
    { ARTICULO_ID: 2, NOMBRE: 'QUESO FRESCO', ESTATUS: 'A', LINEA_ARTICULO_ID: 2, UNIDAD_VENTA: 'pz', ES_PESO_VARIABLE: 'N' },
    { ARTICULO_ID: 3, NOMBRE: 'TACO DORADO', ESTATUS: 'A', LINEA_ARTICULO_ID: 2, UNIDAD_VENTA: '', ES_PESO_VARIABLE: 'N' },
    { ARTICULO_ID: 4, NOMBRE: 'X', ESTATUS: 'A', LINEA_ARTICULO_ID: 1, UNIDAD_VENTA: 'KG', ES_PESO_VARIABLE: 'S' },
    { ARTICULO_ID: 5, NOMBRE: 'JOCOQUE', ESTATUS: 'B', LINEA_ARTICULO_ID: 2, UNIDAD_VENTA: 'KG', ES_PESO_VARIABLE: 'S' },
  ],
  CLAVES_ARTICULOS: [
    { ARTICULO_ID: 1, CLAVE_ARTICULO: '302', ROL_CLAVE_ART_ID: 17 },
    { ARTICULO_ID: 1, CLAVE_ARTICULO: '9302', ROL_CLAVE_ART_ID: 18 },
    { ARTICULO_ID: 2, CLAVE_ARTICULO: '403', ROL_CLAVE_ART_ID: 17 },
    { ARTICULO_ID: 3, CLAVE_ARTICULO: '510', ROL_CLAVE_ART_ID: 17 },
    { ARTICULO_ID: 5, CLAVE_ARTICULO: '420', ROL_CLAVE_ART_ID: 17 },
  ],
  PRECIOS_ARTICULOS: [
    { ARTICULO_ID: 1, PRECIO_EMPRESA_ID: 42, PRECIO: 235 },
    { ARTICULO_ID: 1, PRECIO_EMPRESA_ID: 44, PRECIO: 230 },
    { ARTICULO_ID: 1, PRECIO_EMPRESA_ID: 45, PRECIO: 0 },
    { ARTICULO_ID: 2, PRECIO_EMPRESA_ID: 42, PRECIO: 40 },
    { ARTICULO_ID: 2, PRECIO_EMPRESA_ID: 44, PRECIO: 45 },
    { ARTICULO_ID: 3, PRECIO_EMPRESA_ID: 42, PRECIO: 12.5 },
    { ARTICULO_ID: 5, PRECIO_EMPRESA_ID: 42, PRECIO: 90 },
  ],
}

test('el plan de Microsip normaliza unidades, líneas, claves y marca lo dudoso', () => {
  const plan = microsip.buildPlan(MICROSIP)
  const by = Object.fromEntries(plan.items.map(i => [i.source_ref, i]))

  assert.deepEqual(plan.priceLists, ['Mayoreo'])
  assert.deepEqual(by['microsip:1'], {
    source_ref: 'microsip:1', name: 'BISTEC DE RES', category: 'Res', unit: 'kg', price_cents: 23500,
    code: '302', alt_codes: ['9302'], prices: { Mayoreo: 23000 }, active: true,
  })
  assert.equal(by['microsip:2'].unit, 'pieza')
  assert.equal(by['microsip:2'].category, 'Cremería')
  assert.equal(by['microsip:3'].unit, 'pieza')          // unidad vacía, no se pesa → pieza
  assert.equal(by['microsip:3'].price_cents, 1250)
  assert.equal(by['microsip:4'].active, false)          // "X" sin precio
  assert.equal(by['microsip:5'].active, false)          // dado de baja

  const kinds = plan.issues.map(i => `${i.articulo}:${i.kind}`)
  for (const k of ['QUESO FRESCO:precio_mayor', 'TACO DORADO:unidad', 'X:sin_precio', 'X:nombre', 'JOCOQUE:baja', 'BISTEC DE RES:precio_cero']) {
    assert.ok(kinds.includes(k), `falta aviso ${k}`)
  }
})

test('importar de Microsip crea listas y cortes, y reimportar actualiza sin duplicar', () => {
  // Corte dado de alta a mano con la misma clave que en Microsip: es el mismo artículo, se actualiza.
  const manual = kg('Queso de la casa', 9000, { code: '403', stock: 3 })
  const plan = microsip.buildPlan(MICROSIP)

  const first = microsip.applyPlan(plan)
  assert.equal(first.created, 4)
  assert.equal(first.updated, 1)
  assert.equal(first.priceListsCreated, 1)
  assert.deepEqual(first.codeConflicts, [])
  const queso = products.getById(manual.id)
  assert.equal(queso.name, 'QUESO FRESCO')
  assert.equal(queso.source_ref, 'microsip:2')
  assert.equal(queso.stock, 3)

  const bistec = getDB().prepare("SELECT * FROM products WHERE source_ref = 'microsip:1'").get()
  const mayoreo = priceLists.getAll().find(l => l.name === 'Mayoreo')
  assert.equal(bistec.code, '302')
  assert.equal(products.getById(bistec.id).prices[mayoreo.id], 23000)
  assert.equal(bistec.stock, 0)

  // Ya vendido algo: reimportar no toca existencias.
  inventory.adjust({ product_id: bistec.id, counted: 12 })
  const second = microsip.applyPlan(plan)
  assert.equal(second.created, 0)
  assert.equal(second.updated, 5)
  assert.equal(products.getById(bistec.id).stock, 12)
  assert.equal(getDB().prepare('SELECT COUNT(*) n FROM products').get().n, 5)
})

test('si la clave de Microsip ya es de otro corte, se omite y se reporta en vez de abortar', () => {
  const plan = microsip.buildPlan(MICROSIP)
  microsip.applyPlan(plan)
  // Alguien reasignó a mano la clave 302 a otro corte después de importar.
  const bistec = getDB().prepare("SELECT id FROM products WHERE source_ref = 'microsip:1'").get()
  products.update(bistec.id, { code: null })
  const otro = kg('Arrachera', 30000, { code: '302' })

  const again = microsip.applyPlan(plan)
  assert.deepEqual(again.codeConflicts, [{ articulo: 'BISTEC DE RES', clave: '302' }])
  assert.equal(products.getById(otro.id).code, '302')
  assert.equal(products.getById(bistec.id).code, null)
})

// ─── Tablas de carniceros ───────────────────────────────────────────

test('la tabla manda órdenes solo a su caja y la cajera las cobra', () => {
  const p = kg('Bistec', 20000, { stock: 10 })
  const caja2 = registers.create({ name: 'Caja 2' })
  const tabla = stations.create({ name: 'Tabla 1', register_id: 1 })
  const juan = users.create({ name: 'Juan', role: 'carnicero', pin: '5555' })

  // Sin abrir su caja no se manda nada (aunque otra caja sí esté abierta).
  openCaja(caja2.id)
  assert.throws(() => sales.createStationOrder({
    station_id: tabla.id, user_id: juan.id, items: [{ product_id: p.id, quantity: 1.5 }],
  }), /Caja 1 está cerrada/)
  assert.equal(sales.getQueue(1).length, 0)
  assert.equal(getDB().prepare('SELECT COUNT(*) AS n FROM print_jobs').get().n, 0)

  const s = openCaja()
  const order = sales.createStationOrder({
    station_id: tabla.id, user_id: juan.id, items: [{ product_id: p.id, quantity: 1.5 }],
    register_id: caja2.id, // se ignora: la tabla solo manda a su caja
  })
  assert.equal(order.status, 'pending')
  assert.equal(order.cash_session_id, s.id)
  assert.equal(order.register_name, 'Caja 1')
  assert.equal(order.station_name, 'Tabla 1')
  assert.equal(order.prepared_by_name, 'Juan')
  assert.equal(stockOf(p.id), 10)
  assert.equal(sales.getQueue(1).length, 1)
  assert.equal(sales.getQueue(caja2.id).length, 0)
  assert.equal(sales.getStationOrders(tabla.id).length, 1)

  assert.throws(() => cash.open({ register_id: 1, user_id: juan.id, pin: '5555' }), /carnicero no puede abrir caja/)

  const done = sales.complete(order.id, { cash_session_id: s.id, payment_method: 'tarjeta' })
  assert.equal(done.status, 'completed')
  assert.equal(done.user_name, 'Admin')
  assert.equal(done.prepared_by_name, 'Juan')
  assert.equal(stockOf(p.id), 8.5)
  assert.equal(sales.getQueue(1).length, 0)
})

test('una tabla de pedidos exige domicilio o para recoger con sus datos', () => {
  const p = kg('Costilla', 12000)
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const tabla = stations.create({ name: 'Tabla pedidos', register_id: pedidos.id })
  openCaja(pedidos.id)
  const items = [{ product_id: p.id, quantity: 2 }]
  const send = (extra) => sales.createStationOrder({ station_id: tabla.id, user_id: 1, items, ...extra })

  assert.throws(() => send({}), /domicilio o para recoger/)
  assert.throws(() => send({ order_type: 'domicilio', contact_name: 'Sra. Pérez' }), /dirección/)
  assert.throws(() => send({ order_type: 'recoger' }), /nombre/)
  const o = send({ order_type: 'domicilio', contact_name: 'Sra. Pérez', contact_phone: '3312345678', contact_address: 'Juárez 12', deliver_at: '14:00' })
  assert.equal(o.order_type, 'domicilio')
  assert.equal(o.contact_address, 'Juárez 12')
  assert.equal(sales.getQueue(pedidos.id)[0].contact_name, 'Sra. Pérez')

  cash.close({ session_id: cash.getOpen()[0].id, declared: {} })
  assert.throws(() => send(pedidoOk()), /Pedidos está cerrada/)
  assert.throws(() => registers.update(pedidos.id, { active: false }), /tablas que mandan órdenes/)
})

function request(port, method, url, { body, token } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null
    const req = http.request({
      host: '127.0.0.1', port, method, path: url,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }, res => {
      let raw = ''
      res.on('data', c => { raw += c })
      res.on('end', () => {
        let parsed = raw
        try { parsed = JSON.parse(raw) } catch {}
        resolve({ status: res.statusCode, body: parsed })
      })
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

test('servidor de tablas: PIN, cortes, orden y nada fuera de la página de la tabla', async () => {
  const p = kg('Arrachera', 30000, { stock: 5, code: '20' })
  const tabla = stations.create({ name: 'Tabla 1', register_id: 1 })
  const juan = users.create({ name: 'Juan', role: 'carnicero', pin: '5555' })
  const lupita = users.create({ name: 'Lupita', role: 'cajero', pin: '7777' })

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetware-tabla-'))
  fs.writeFileSync(path.join(dir, 'tabla.html'), '<h1>tabla</h1>')
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>caja</h1>')
  const srv = createTablaServer({ staticDir: dir })
  const port = await srv.listen(0, '127.0.0.1')
  try {
    const setup = await request(port, 'GET', '/api/tabla/setup')
    assert.deepEqual(setup.body.stations.map(s => s.name), ['Tabla 1'])
    assert.deepEqual(setup.body.stations[0].roles, ['carnicero', 'admin']) // la cajera no despacha en mostrador
    assert.equal(setup.body.users.some(u => u.name === 'Lupita'), false) // la cajera no usa tablas
    const denied = await request(port, 'POST', '/api/tabla/login', { body: { station_id: tabla.id, user_id: lupita.id, pin: '7777' } })
    assert.equal(denied.status, 401)
    assert.match(denied.body.error, /no tiene permiso/)

    assert.equal((await request(port, 'GET', '/api/tabla/products')).status, 401)
    const bad = await request(port, 'POST', '/api/tabla/login', { body: { station_id: tabla.id, user_id: juan.id, pin: '0000' } })
    assert.equal(bad.status, 401)
    const ok = await request(port, 'POST', '/api/tabla/login', { body: { station_id: tabla.id, user_id: juan.id, pin: '5555' } })
    const token = ok.body.token
    assert.ok(token)

    const prods = await request(port, 'GET', '/api/tabla/products', { token })
    assert.equal(prods.body.find(x => x.id === p.id).code, '20')

    const order = { token, body: { items: [{ product_id: p.id, quantity: 0.5 }] } }
    assert.equal((await request(port, 'GET', '/api/tabla/me', { token })).body.register_open, false)
    assert.match((await request(port, 'POST', '/api/tabla/orders', order)).body.error, /Caja 1 está cerrada/)
    openCaja()
    assert.equal((await request(port, 'GET', '/api/tabla/me', { token })).body.register_open, true)
    const sent = await request(port, 'POST', '/api/tabla/orders', order)
    assert.equal(sent.status, 200)
    assert.equal(sent.body.register_name, 'Caja 1')
    assert.equal(sent.body.total_cents, 15000)
    assert.equal((await request(port, 'GET', '/api/tabla/orders', { token })).body[0].folio, sent.body.folio)

    // No se pueden cambiar precios ni ver la app de caja desde la red.
    assert.equal((await request(port, 'POST', '/api/products/update', { token, body: { price_cents: 1 } })).status, 404)
    assert.equal((await request(port, 'GET', '/tabla.html')).status, 200)
    assert.equal((await request(port, 'GET', '/index.html')).status, 404)
    assert.equal((await request(port, 'GET', '/assets/../index.html')).status, 404)

    // 5 PIN fallidos bloquean un minuto.
    for (let i = 0; i < 5; i++) {
      await request(port, 'POST', '/api/tabla/login', { body: { station_id: tabla.id, user_id: juan.id, pin: '1111' } })
    }
    const locked = await request(port, 'POST', '/api/tabla/login', { body: { station_id: tabla.id, user_id: juan.id, pin: '5555' } })
    assert.equal(locked.status, 429)
  } finally {
    await srv.close()
  }
})

test('el desbloqueo de administrador pide PIN de admin y vence', () => {
  users.create({ name: 'Lupita', role: 'cajero', pin: '7777' })
  let clock = 0
  const admin = new AdminSessions({ minutes: 10, now: () => clock })
  assert.throws(() => admin.require('ventana-1'), /Solo el administrador/)
  assert.throws(() => admin.unlock('ventana-1', '7777'), /PIN de administrador incorrecto/)
  assert.equal(admin.unlock('ventana-1', '1234').name, 'Admin')
  assert.equal(admin.require('ventana-1').name, 'Admin')
  assert.throws(() => admin.require('ventana-2'), /Solo el administrador/)
  clock += 11 * 60000
  assert.throws(() => admin.require('ventana-1'), /Solo el administrador/)
})

// ─── Pedidos por web y preparación ──────────────────────────────────

test('la migración 006 manda a preparación los pedidos que seguían por cobrar', () => {
  initDB(':memory:')
  const db = getDB()
  const dir = path.join(__dirname, '../electron/db/migrations')
  db.exec('CREATE TABLE _migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL UNIQUE, applied_at TEXT)')
  for (const f of fs.readdirSync(dir).filter(f => f < '006').sort()) {
    db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
    db.prepare('INSERT INTO _migrations (filename) VALUES (?)').run(f)
  }
  db.exec(`
    INSERT INTO stations (id, name, register_id) VALUES (1, 'Tabla 1', 1);
    INSERT INTO sales (id, register_id, folio, order_type, contact_name, total_cents, status)
      VALUES (1, 1, 'V-1', 'recoger', 'Ana', 100, 'pending'),
             (2, 1, 'V-2', 'domicilio', 'Beto', 100, 'completed'),
             (3, 1, 'V-3', 'mostrador', NULL, 100, 'pending');
  `)

  silence(runMigrations)

  const prep = db.prepare('SELECT id, prep_status FROM sales ORDER BY id').all().map(r => r.prep_status)
  assert.deepEqual(prep, ['pendiente', null, null])
  assert.equal(stations.getById(1).kind, 'despacho')
  assert.deepEqual(db.pragma('foreign_key_check'), [])
})

const pedidoOk = (extra = {}) => ({
  order_type: 'domicilio', contact_name: 'Sra. Pérez', contact_phone: '3312345678',
  contact_address: 'Juárez 12', deliver_at: '2026-11-05 14:30', ...extra,
})

test('la secretaria levanta pedidos por web con teléfono y hora; en mostrador no puede', () => {
  const p = kg('Bistec', 20000)
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const web = stations.create({ name: 'Pedidos web', register_id: pedidos.id })
  const mostrador = stations.create({ name: 'Tabla 1', register_id: 1 })
  const lupita = users.create({ name: 'Lupita', role: 'secretaria', pin: '7777' })
  const juan = users.create({ name: 'Juan', role: 'carnicero', pin: '5555' })
  const items = [{ product_id: p.id, quantity: 1 }]
  openCaja()
  openCaja(pedidos.id)

  assert.deepEqual(stations.allowedRoles(stations.getById(web.id)), ['carnicero_pedidos', 'secretaria', 'admin'])
  assert.throws(() => sales.createStationOrder({ station_id: web.id, user_id: juan.id, items, ...pedidoOk() }), /sin permiso/) // el de caja no manda a pedidos
  assert.throws(() => sales.createStationOrder({ station_id: mostrador.id, user_id: lupita.id, items }), /sin permiso/)
  const send = (extra) => sales.createStationOrder({ station_id: web.id, user_id: lupita.id, items, ...pedidoOk(extra) })
  assert.throws(() => send({ contact_phone: '' }), /teléfono/)
  assert.throws(() => send({ deliver_at: '' }), /hora de entrega/)

  const o = send({ notes: 'Bisteces delgados' })
  assert.equal(o.prep_status, 'pendiente')
  assert.equal(o.prepared_by_name, 'Lupita')
  assert.equal(o.deliver_at, '2026-11-05 14:30')
  assert.equal(o.notes, 'Bisteces delgados')
  assert.equal(sales.getStationOrders(web.id)[0].prep_status, 'pendiente')

  const counter = sales.createStationOrder({ station_id: mostrador.id, user_id: juan.id, items })
  assert.equal(counter.prep_status, null) // mostrador no pasa por preparación

  assert.throws(() => stations.create({ name: 'Prep', register_id: 1, kind: 'preparacion' }), /caja de pedidos/)
  const prep = stations.create({ name: 'Preparación', register_id: pedidos.id, kind: 'preparacion' })
  assert.throws(() => sales.createStationOrder({ station_id: prep.id, user_id: juan.id, items, ...pedidoOk() }), /preparación/)
  assert.throws(() => registers.update(pedidos.id, { kind: 'mostrador' }), /tablas de preparación/)
  assert.throws(() => stations.update(prep.id, { register_id: 1 }), /caja de pedidos/)
})

test('preparación: orden de entrega, peso real, cobrados sin cambios, deshacer y cancelados fuera', () => {
  const bistec = kg('Bistec', 20000, { stock: 20 })
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const web = stations.create({ name: 'Pedidos web', register_id: pedidos.id })
  const pedro = users.create({ name: 'Pedro', role: 'carnicero_pedidos', pin: '6666' })
  const turno = openCaja(pedidos.id)
  const make = (deliver_at, quantity = 1) => sales.createStationOrder({
    station_id: web.id, user_id: 1, items: [{ product_id: bistec.id, quantity }], ...pedidoOk({ deliver_at }),
  })
  const late = make('2026-11-05 15:00')
  const early = make('2026-11-05 11:00')
  const loose = make('2 pm')

  assert.deepEqual(sales.getPrepQueue(pedidos.id).map(o => o.id), [early.id, late.id, loose.id])
  assert.equal(sales.getPrepQueue(pedidos.id)[0].items[0].product_name, 'Bistec')

  // Pesó 1.2 kg en vez de 1: el pedido sin cobrar se recalcula.
  const itemId = early.items[0].id
  const ready = sales.markReady(early.id, { user_id: pedro.id, items: [{ item_id: itemId, quantity: 1.2 }] })
  assert.equal(ready.prep_status, 'listo')
  assert.equal(ready.ready_by_name, 'Pedro')
  assert.equal(ready.total_cents, 24000)
  assert.equal(ready.items[0].quantity, 1.2)
  assert.equal(stockOf(bistec.id), 20) // el inventario se descuenta al cobrar, no al preparar
  assert.deepEqual(sales.getPrepQueue(pedidos.id).map(o => o.id), [late.id, loose.id])
  assert.deepEqual(sales.getPrepDone(pedidos.id).map(o => o.id), [early.id])
  assert.throws(() => sales.markReady(early.id, { user_id: pedro.id }), /ya está marcado/)

  assert.equal(sales.reopenPrep(early.id).prep_status, 'pendiente')
  assert.throws(() => sales.reopenPrep(early.id), /todavía no está marcado/)
  assert.equal(sales.markReady(early.id, { user_id: pedro.id }).prep_status, 'listo')

  // Ya cobrado: se puede marcar hecho, pero no cambiar cantidades.
  const s = turno
  sales.complete(late.id, { cash_session_id: s.id, payment_method: 'transferencia' })
  const lateItem = late.items[0].id
  assert.throws(() => sales.markReady(late.id, { items: [{ item_id: lateItem, quantity: 2 }] }), /ya se cobró/)
  assert.equal(sales.markReady(late.id, { items: [{ item_id: lateItem, quantity: 1 }] }).prep_status, 'listo')

  assert.throws(() => sales.markReady(loose.id, { items: [{ item_id: loose.items[0].id, quantity: 0 }] }), /sin cortes/)
  assert.throws(() => sales.markReady(loose.id, { items: [{ item_id: loose.items[0].id, quantity: -1 }] }), /Cantidad inválida/)
  sales.cancel(loose.id, 'El cliente ya no quiso')
  assert.equal(sales.getPrepQueue(pedidos.id).length, 0)
  assert.throws(() => sales.markReady(loose.id), /cancelado/)
})

test('la comanda lleva folio, tipo, hora, cliente y cortes, sin precios', () => {
  const p = kg('Arrachera <marinada>', 30000)
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const web = stations.create({ name: 'Pedidos web', register_id: pedidos.id })
  openCaja(pedidos.id)
  const o = sales.createStationOrder({
    station_id: web.id, user_id: 1, items: [{ product_id: p.id, quantity: 1.5 }],
    ...pedidoOk({ notes: 'Sin grasa' }),
  })
  const html = comandaHtml(o, { business_name: 'Carnicería Ejemplo' }, { today: '2026-11-05', tomorrow: '2026-11-06' })
  assert.match(html, />\d{3}</)
  assert.match(html, /A DOMICILIO/)
  assert.match(html, /Entregar: Hoy 2:30 pm/)
  assert.match(html, /Sra\. Pérez/)
  assert.match(html, /Juárez 12/)
  assert.match(html, /1\.500 kg/)
  assert.match(html, /Arrachera &lt;marinada&gt;/)
  assert.match(html, /Sin grasa/)
  assert.match(html, /POR COBRAR/)
  assert.doesNotMatch(html, /\$/)
  assert.match(comandaHtml({ ...o, deliver_at: '2026-11-06 09:05' }, {}, { today: '2026-11-05', tomorrow: '2026-11-06' }), /Mañana 9:05 am/)
})

test('servidor: la secretaria levanta el pedido y el carnicero de preparación lo imprime y lo marca hecho', async () => {
  const p = kg('Costilla', 12000, { stock: 10 })
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const web = stations.create({ name: 'Pedidos web', register_id: pedidos.id })
  const prep = stations.create({ name: 'Preparación', register_id: pedidos.id, kind: 'preparacion' })
  const mostrador = stations.create({ name: 'Tabla 1', register_id: 1 })
  const lupita = users.create({ name: 'Lupita', role: 'secretaria', pin: '7777' })
  const pedro = users.create({ name: 'Pedro', role: 'carnicero_pedidos', pin: '6666' })

  const printed = []
  const srv = createTablaServer({ staticDir: null, printComanda: async (id) => { printed.push(id); sales.markComandaPrinted(id) } })
  const port = await srv.listen(0, '127.0.0.1')
  const login = async (station, user, pin) =>
    request(port, 'POST', '/api/tabla/login', { body: { station_id: station.id, user_id: user.id, pin } })
  try {
    const setup = await request(port, 'GET', '/api/tabla/setup')
    const prepInfo = setup.body.stations.find(s => s.id === prep.id)
    assert.equal(prepInfo.kind, 'preparacion')
    assert.deepEqual(prepInfo.roles, ['carnicero_pedidos', 'admin'])

    openCaja()
    openCaja(pedidos.id)
    const cajera = (await login(web, lupita, '7777')).body.token
    assert.ok(cajera)
    const me = await request(port, 'GET', '/api/tabla/me', { token: cajera })
    assert.match(me.body.today, /^\d{4}-\d{2}-\d{2}$/)
    const sent = await request(port, 'POST', '/api/tabla/orders', {
      token: cajera, body: { items: [{ product_id: p.id, quantity: 2 }], ...pedidoOk() },
    })
    assert.equal(sent.status, 200)
    assert.equal(sent.body.contact_name, 'Sra. Pérez')
    assert.equal((await request(port, 'GET', '/api/tabla/prep', { token: cajera })).status, 403)

    assert.equal((await login(prep, lupita, '7777')).status, 401) // la cajera no prepara
    const carnicero = (await login(prep, pedro, '6666')).body.token
    const noOrders = await request(port, 'POST', '/api/tabla/orders', {
      token: carnicero, body: { items: [{ product_id: p.id, quantity: 1 }], ...pedidoOk() },
    })
    assert.match(noOrders.body.error, /preparación/)

    const list = await request(port, 'GET', '/api/tabla/prep', { token: carnicero })
    assert.equal(list.status, 200)
    assert.equal(list.body.pending.length, 1)
    assert.equal(list.body.pending[0].taken_by_name, 'Lupita')
    assert.equal(list.body.pending[0].items[0].quantity, 2)
    assert.match(list.body.now, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)

    const id = sent.body.id
    assert.equal((await request(port, 'POST', '/api/tabla/prep/print', { token: carnicero, body: { id } })).status, 200)
    assert.deepEqual(printed, [id])
    assert.ok(sales.getById(id).comanda_printed_at)

    const itemId = list.body.pending[0].items[0].id
    const ready = await request(port, 'POST', '/api/tabla/prep/ready', {
      token: carnicero, body: { id, items: [{ item_id: itemId, quantity: 1.85 }] },
    })
    assert.equal(ready.body.prep_status, 'listo')
    assert.equal(ready.body.total_cents, 22200)
    const after = await request(port, 'GET', '/api/tabla/prep', { token: carnicero })
    assert.equal(after.body.pending.length, 0)
    assert.equal(after.body.done[0].ready_by_name, 'Pedro')
    assert.equal(sales.getQueue(pedidos.id)[0].prep_status, 'listo')

    // Un pedido de otra caja no se toca desde esta tabla.
    const other = sales.createStationOrder({ station_id: mostrador.id, user_id: 1, items: [{ product_id: p.id, quantity: 1 }] })
    const foreign = await request(port, 'POST', '/api/tabla/prep/ready', { token: carnicero, body: { id: other.id } })
    assert.equal(foreign.status, 403)
  } finally {
    await srv.close()
  }
})

// ─── Puestos y acceso ───────────────────────────────────────────────

test('cada puesto abre solo lo suyo y lo que no está permitido es del dueño', () => {
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  stations.create({ name: 'Tabla caja', register_id: 1 })
  stations.create({ name: 'Tabla pedidos', register_id: pedidos.id })
  stations.create({ name: 'Preparación', register_id: pedidos.id, kind: 'preparacion' })
  const mk = (name, role, pin) => users.create({ name, role, pin })
  const rosa = mk('Rosa', 'cajero', '1111')
  const lupita = mk('Lupita', 'secretaria', '2222')
  const juan = mk('Juan', 'carnicero', '3333')
  const pedro = mk('Pedro', 'carnicero_pedidos', '4444')
  const dueno = users.getActive().find(u => u.role === 'admin')

  const names = (u) => {
    const p = access.places(u)
    return [p.office, p.registers.map(r => r.name), p.stations.map(s => s.name)]
  }
  assert.deepEqual(names(rosa), [false, ['Caja 1'], []])
  assert.deepEqual(names(lupita), [false, ['Pedidos'], ['Tabla pedidos']])
  assert.deepEqual(names(juan), [false, [], ['Tabla caja']])
  assert.deepEqual(names(pedro), [false, [], ['Preparación', 'Tabla pedidos']])
  const beto = mk('Beto', 'encargado', '5555')
  assert.deepEqual(names(beto), [true, [], []])
  access.check('purchase:register', beto)
  for (const channel of ['sale:register', 'inventory:adjust', 'inventory:getStock', 'products:update', 'cash:open', 'reports:daily']) {
    assert.throws(() => access.check(channel, beto), /no tiene permiso/, channel)
  }
  assert.throws(() => cash.open({ register_id: 1, user_id: beto.id, pin: '5555' }), /Encargado no puede abrir/)
  assert.deepEqual(names(dueno), [true, ['Caja 1', 'Pedidos'], ['Preparación', 'Tabla caja', 'Tabla pedidos']])

  access.check('auth:users', null)
  assert.throws(() => access.check('sale:register', null), /Entra con tu PIN/)
  access.check('sale:register', rosa)
  access.check('cash:close', lupita)
  assert.throws(() => access.check('sale:register', juan), /no tiene permiso/)
  for (const channel of ['inventory:adjust', 'inventory:waste', 'purchase:register', 'reports:daily', 'settings:backup', 'auth:unlockAdmin', 'users:getAll', 'algo:nuevo']) {
    assert.throws(() => access.check(channel, rosa), /no tiene permiso/, channel)
    access.check(channel, dueno)
  }

  assert.throws(() => cash.open({ register_id: pedidos.id, user_id: rosa.id, pin: '1111' }), /no puede abrir/)
  assert.throws(() => cash.open({ register_id: 1, user_id: lupita.id, pin: '2222' }), /no puede abrir/)
  assert.throws(() => cash.open({ register_id: 1, user_id: pedro.id, pin: '4444' }), /carnicero/)
  assert.throws(() => cash.open({ register_id: 1, user_id: rosa.id, authenticated: true }), /PIN incorrecto/) // la pantalla no lo puede mandar
  assert.equal(cash.open({ register_id: 1, user_id: rosa.id }, { authenticated: true }).user_name, 'Rosa')
})

test('solo quien abrió la caja (o el dueño) la usa, la cierra y cancela sus ventas', () => {
  const p = kg('Bistec', 20000, { stock: 10 })
  const rosa = users.create({ name: 'Rosa', role: 'cajero', pin: '1111' })
  const ana = users.create({ name: 'Ana', role: 'cajero', pin: '2222' })
  const dueno = { id: 1, role: 'admin' }
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const s = cash.open({ register_id: 1, user_id: rosa.id, pin: '1111' })

  access.requireOwnSession(rosa, s.id)
  access.requireOwnSession(dueno, s.id)
  assert.throws(() => access.requireOwnSession(ana, s.id), /otra persona/)
  assert.throws(() => access.requireOwnSession(rosa, undefined), /otra persona/)
  assert.equal(access.places(ana).registers[0].available, false)
  assert.equal(access.places(rosa).registers[0].available, true)

  const items = [{ product_id: p.id, quantity: 1 }]
  const sale = sales.register({ cash_session_id: s.id, items, payment_method: 'tarjeta' })
  access.requireSale(rosa, sale.id)
  assert.throws(() => access.requireSale(ana, sale.id), /otra persona/)

  const web = stations.create({ name: 'Tabla pedidos', register_id: pedidos.id })
  openCaja(pedidos.id)
  const order = sales.createStationOrder({ station_id: web.id, user_id: 1, items, ...pedidoOk() })
  assert.throws(() => access.requireSale(rosa, order.id), /otra caja/)

  assert.equal(cash.getAll({ user_id: ana.id }).length, 0)
  assert.equal(cash.getAll({ user_id: rosa.id }).length, 1)
})

test('empleadas: sin costos, solo sus ventas, y el crédito lo autoriza el dueño', () => {
  const p = kg('Bistec', 20000, { stock: 20, cost_cents: 12000 })
  const rosa = users.create({ name: 'Rosa', role: 'cajero', pin: '1111' })
  const ana = users.create({ name: 'Ana', role: 'cajero', pin: '2222' })
  const lupita = users.create({ name: 'Lupita', role: 'secretaria', pin: '3333' })
  const dueno = { id: 1, role: 'admin' }
  const caja2 = registers.create({ name: 'Caja 2' })
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const items = [{ product_id: p.id, quantity: 1 }]
  const s1 = cash.open({ register_id: 1, user_id: rosa.id, pin: '1111' })
  const s2 = cash.open({ register_id: caja2.id, user_id: ana.id, pin: '2222' })
  const mine = sales.register({ cash_session_id: s1.id, items, payment_method: 'tarjeta' })
  const other = sales.register({ cash_session_id: s2.id, items, payment_method: 'tarjeta' })
  const order = sales.createOrder({ cash_session_id: s2.id, items })
  const web = stations.create({ name: 'Tabla pedidos', register_id: pedidos.id })
  openCaja(pedidos.id)
  const pedido = sales.createStationOrder({ station_id: web.id, user_id: 1, items, ...pedidoOk() })

  const seen = (u) => sales.getAll({}, access.salesViewer(u)).map(x => x.id).sort((a, b) => a - b)
  assert.deepEqual(seen(rosa), [mine.id, order.id])
  assert.deepEqual(seen(lupita), [pedido.id])
  assert.deepEqual(seen(dueno), [mine.id, other.id, order.id, pedido.id])
  assert.equal(sales.countPending(access.salesViewer(rosa)), 1)

  // Lo cancelado en el turno de otra persona tampoco se ve, ni en la lista ni por su número.
  const otherCancelled = sales.register({ cash_session_id: s2.id, items, payment_method: 'tarjeta' })
  sales.cancel(otherCancelled.id, 'Error', ana.id)
  const mineCancelled = sales.register({ cash_session_id: s1.id, items, payment_method: 'tarjeta' })
  sales.cancel(mineCancelled.id, 'Error', rosa.id)
  assert.deepEqual(seen(rosa), [mine.id, order.id, mineCancelled.id])
  assert.deepEqual(seen(ana), [other.id, order.id, otherCancelled.id])
  assert.throws(() => access.requireSale(rosa, otherCancelled.id), /otra persona/)
  access.requireSale(rosa, mineCancelled.id)
  access.requireSale(dueno, otherCancelled.id)

  // Rosa sí puede cancelar una orden pendiente de su tipo de caja; después ya es del turno de Ana.
  const pending = sales.createOrder({ cash_session_id: s2.id, items })
  access.requireSale(rosa, pending.id)
  assert.equal(sales.cancel(pending.id, 'Se fue', rosa.id).status, 'cancelled')
  assert.throws(() => access.requireSale(rosa, pending.id), /otra persona/)
  assert.equal(sales.countPending(), 2)
  assert.throws(() => access.requireSale(rosa, other.id), /otra persona/)
  assert.throws(() => access.requireRegister(rosa, pedidos.id), /no es de tu puesto/)
  access.requireRegister(lupita, pedidos.id)

  assert.equal('unit_cost_cents' in access.saleFor(rosa, mine).items[0], false)
  assert.equal(access.saleFor(dueno, mine).items[0].unit_cost_cents, 12000)

  const sent = { name: 'Amiga', phone: '33', credit_limit_cents: 999999, credit_allowed: true, active: 1 }
  assert.deepEqual(access.customerData(rosa, sent), { name: 'Amiga', phone: '33', address: undefined })
  assert.equal(access.customerData(dueno, sent).credit_limit_cents, 999999)
  assert.throws(() => access.check('customers:delete', rosa), /no tiene permiso/)

  // Límite 0 = sin límite, por eso hace falta que el dueño autorice el crédito.
  const amiga = customers.create({ name: 'Amiga', credit_allowed: false })
  const fiar = () => sales.register({ cash_session_id: s1.id, items, payment_method: 'credito', customer_id: amiga.id })
  assert.throws(fiar, /no ha autorizado crédito/)
  customers.update(amiga.id, { credit_allowed: true })
  assert.equal(fiar().payment_method, 'credito')
})

test('entrar con PIN: se bloquea tras 5 errores y aplica los cambios del dueño al momento', () => {
  const rosa = users.create({ name: 'Rosa', role: 'cajero', pin: '1111' })
  let clock = 1
  const logins = new Logins({ now: () => clock })
  assert.equal(logins.current('v1'), null)
  assert.equal(logins.login('v1', rosa.id, '1111').name, 'Rosa')
  assert.equal(logins.current('v1').role, 'cajero')
  assert.equal(logins.current('v2'), null)

  for (let i = 0; i < 5; i++) assert.throws(() => logins.login('v2', rosa.id, '0000'), /PIN incorrecto/)
  assert.throws(() => logins.login('v2', rosa.id, '1111'), /Espera un minuto/)
  clock += 60001
  assert.throws(() => logins.login('v2', rosa.id, '0000'), /PIN incorrecto/) // vuelve a tener 5 intentos
  assert.equal(logins.login('v2', rosa.id, '1111').name, 'Rosa')

  users.update(rosa.id, { role: 'secretaria' })
  assert.equal(logins.current('v1').role, 'secretaria')
  users.update(rosa.id, { active: false })
  assert.equal(logins.current('v1'), null)
  assert.equal(users.getActive().some(u => u.pin_hash !== undefined || u.name === 'Rosa'), false)
})

test('PIN de 4 a 6 para empleados y de 6 a 8 para el dueño; siempre queda un dueño', () => {
  assert.throws(() => users.create({ name: 'A', role: 'cajero', pin: '123' }), /4 a 6/)
  assert.throws(() => users.create({ name: 'A', role: 'cajero', pin: '1234567' }), /4 a 6/)
  assert.throws(() => users.create({ name: 'A', role: 'admin', pin: '1234' }), /dueño .*6 a 8/)
  assert.throws(() => users.create({ name: 'A', role: 'toString', pin: '1234' }), /Puesto inválido/)
  assert.throws(() => users.changePin(1, '4321'), /6 a 8/)
  users.changePin(1, '987654')
  assert.throws(() => users.update(1, { role: 'cajero' }), /al menos un administrador/)

  const rosa = users.create({ name: 'Rosa', role: 'cajero', pin: '1111' })
  assert.throws(() => users.update(rosa.id, { role: 'admin' }), /crea un usuario nuevo/)
  cash.open({ register_id: 1, user_id: rosa.id, pin: '1111' })
  assert.throws(() => users.update(rosa.id, { role: 'secretaria' }), /caja abierta/)
})

test('abrir la tabla desde la app respeta el puesto y la sesión termina si se desactiva a la persona', async () => {
  const tabla = stations.create({ name: 'Tabla 1', register_id: 1 })
  const juan = users.create({ name: 'Juan', role: 'carnicero', pin: '3333' })
  const pedro = users.create({ name: 'Pedro', role: 'carnicero_pedidos', pin: '4444' })
  const srv = createTablaServer({ staticDir: null })
  const port = await srv.listen(0, '127.0.0.1')
  try {
    assert.throws(() => srv.openFor(pedro, tabla.id), /no usa esa tabla/)
    const token = srv.openFor(juan, tabla.id)
    assert.equal((await request(port, 'GET', '/api/tabla/me', { token })).body.user.name, 'Juan')
    users.update(juan.id, { active: false })
    assert.equal((await request(port, 'GET', '/api/tabla/me', { token })).status, 401)
  } finally {
    await srv.close()
  }
})

test('la migración 008 pasa a pedidos a quien ya trabajaba con pedidos y conserva PIN y ventas', () => {
  initDB(':memory:')
  const db = getDB()
  const dir = path.join(__dirname, '../electron/db/migrations')
  db.exec('CREATE TABLE _migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL UNIQUE, applied_at TEXT)')
  for (const f of fs.readdirSync(dir).filter(f => f < '008').sort()) {
    db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
    db.prepare('INSERT INTO _migrations (filename) VALUES (?)').run(f)
  }
  db.exec(`
    INSERT INTO users (id, name, role, pin_hash, active) VALUES
      (11, 'Rosa', 'cajero', 'h1', 1), (12, 'Lupita', 'cajero', 'h2', 1), (13, 'Juan', 'carnicero', 'h3', 1), (14, 'Pedro', 'carnicero', 'h4', 0);
    INSERT INTO registers (id, name, kind) VALUES (50, 'Pedidos', 'pedidos');
    INSERT INTO cash_sessions (id, register_id, user_id, opening_amount_cents) VALUES (1, 1, 11, 0), (2, 50, 12, 0);
    INSERT INTO sales (id, register_id, cash_session_id, user_id, folio, total_cents, ready_by) VALUES (1, 50, 2, 12, 'V-1', 100, 14);
  `)
  silence(runMigrations)
  const roles = Object.fromEntries(db.prepare('SELECT name, role FROM users WHERE id > 10').all().map(u => [u.name, u.role]))
  assert.deepEqual(roles, { Rosa: 'cajero', Lupita: 'secretaria', Juan: 'carnicero', Pedro: 'carnicero_pedidos' })
  assert.deepEqual(db.prepare('SELECT pin_hash, active FROM users WHERE id = 14').get(), { pin_hash: 'h4', active: 0 })
  assert.equal(sales.getById(1).user_name, 'Lupita')
  assert.equal(db.pragma('foreign_key_check').length, 0)
})

test('buscar productos: clave exacta primero, sin acentos y sin elegir cuando hay duda', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/utils/search.js'), 'utf8')
  const { matchProducts, pickProduct } = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src))
  const list = [
    { id: 1, name: 'Bistec 10 piezas', code: '101', alt_codes: [] },
    { id: 2, name: 'Jamón', code: '10', alt_codes: ['JAM'] },
    { id: 3, name: 'Costilla de res', code: null, alt_codes: [] },
    { id: 4, name: 'Costilla de cerdo', code: '205' },
  ]
  assert.deepEqual(matchProducts(list, '10').map(p => p.id), [2, 1])
  assert.equal(pickProduct(list, ' 10 ').id, 2)
  assert.equal(pickProduct(list, 'jam').id, 2)
  assert.equal(pickProduct(list, 'JAMON').id, 2)
  assert.equal(pickProduct(list, 'costilla'), null)
  assert.equal(pickProduct(list, 'costilla de c').id, 4)
  assert.equal(pickProduct(list, ''), null)
  assert.equal(pickProduct([list[0]], ''), null)
  assert.equal(matchProducts(list, '').length, 4)
})

// ─── Impresión automática de órdenes ────────────────────────────────

const jobOf = (saleId, kind = 'orden') => getDB().prepare('SELECT * FROM print_jobs WHERE sale_id = ? AND kind = ?').get(saleId, kind)
// Reloj de prueba: cada lectura avanza más que el tiempo de espera entre reintentos.
const fastClock = () => { let t = 0; return () => (t += printQueue.RETRY_MS + 1) }

function printSetup() {
  const p = kg('Bistec', 20000, { stock: 10 })
  const pedidos = registers.create({ name: 'Pedidos', kind: 'pedidos' })
  const caja = stations.create({ name: 'Tabla caja', register_id: 1 })
  const web = stations.create({ name: 'Tabla pedidos', register_id: pedidos.id })
  const items = [{ product_id: p.id, quantity: 1.5 }]
  openCaja()
  openCaja(pedidos.id)
  return {
    pedidos,
    toCaja: (extra) => sales.createStationOrder({ station_id: caja.id, user_id: 1, items, ...extra }),
    toPedidos: () => sales.createStationOrder({ station_id: web.id, user_id: 1, items, ...pedidoOk() }),
  }
}

test('cada orden se imprime una vez en la impresora de su caja y una impresora no detiene a la otra', async () => {
  const { pedidos, toCaja, toPedidos } = printSetup()
  settingsService.save({ printer_name: 'General' })
  assert.equal(registers.printerFor(pedidos.id), 'General')
  registers.update(1, { printer_name: 'EPSON Caja' })
  registers.update(pedidos.id, { printer_name: 'POS Pedidos' })

  const a = toCaja(), b = toPedidos(), c = toCaja()
  const printed = []
  let cajaOk = false
  const queue = printQueue.createPrintQueue({
    retryMs: 999999, now: fastClock(),
    print: async ({ sale_id: id }) => {
      const printer = registers.printerFor(sales.getById(id).register_id)
      if (printer === 'EPSON Caja' && !cajaOk) throw new Error('Sin papel')
      printed.push([id, printer])
      return { ok: true }
    },
  })
  await Promise.all([queue.run(), queue.run()]) // dos avisos juntos no duplican
  assert.deepEqual(printed, [[b.id, 'POS Pedidos']])
  assert.equal(jobOf(a.id).status, 'pendiente')
  assert.equal(jobOf(a.id).error, 'Sin papel')

  cajaOk = true
  await queue.run()
  await queue.run()
  queue.stop()
  assert.deepEqual(printed, [[b.id, 'POS Pedidos'], [a.id, 'EPSON Caja'], [c.id, 'EPSON Caja']])
  assert.equal(jobOf(a.id).status, 'impreso')
})

test('si no se puede imprimir se avisa en la caja; lo cobrado o cancelado ya no se imprime', async () => {
  const { toCaja } = printSetup()
  const failing = toCaja()
  const cancelled = toCaja()
  sales.cancel(cancelled.id, 'Se fue el cliente', 1)
  let calls = 0
  const queue = printQueue.createPrintQueue({ retryMs: 999999, now: fastClock(), print: async () => { calls++; return { ok: false } } })
  for (let i = 0; i < printQueue.MAX_ATTEMPTS + 2; i++) await queue.run()
  queue.stop()
  assert.equal(calls, printQueue.MAX_ATTEMPTS)
  assert.equal(jobOf(cancelled.id).status, 'omitido')
  const shown = sales.getQueue(1).find(o => o.id === failing.id)
  assert.equal(shown.print_status, 'error')
  assert.match(shown.print_error, /no imprimió/)

  const job = printQueue.startManual(failing.id)
  assert.throws(() => printQueue.startManual(failing.id), /ya se está imprimiendo/)
  printQueue.recover() // se cerró el programa a media impresión: avisa, no reimprime sola
  assert.match(jobOf(failing.id).error, /Revisa si salió/)
  await queue.run()
  assert.equal(calls, printQueue.MAX_ATTEMPTS)
  printQueue.finish(job)
  assert.equal(sales.getQueue(1)[0].print_status, 'impreso')
})

test('una orden que no se guarda no deja nada por imprimir; el ticket de la orden sí lleva precios', () => {
  const { toCaja, toPedidos } = printSetup()
  assert.throws(() => toCaja({ items: [] }))
  assert.equal(getDB().prepare('SELECT COUNT(*) AS n FROM print_jobs').get().n, 0)

  const html = comandaHtml(toCaja({ reference: 'Gorra <roja>' }), {}, { prices: true })
  assert.match(html, /ORDEN DE VENTA/)
  assert.match(html, /\$200\.00 = \$300\.00/)
  assert.match(html, /TOTAL \$300\.00/)
  assert.match(html, /Gorra &lt;roja&gt;/)
  assert.match(html, /POR COBRAR/)
  assert.doesNotMatch(comandaHtml(toPedidos(), {}), /\$\d/)
})

// ─── Sucursales ─────────────────────────────────────────────────────

const branchSync = require('../electron/services/branchSync')
const settingsService = require('../electron/services/settingsService')
const Database = require('better-sqlite3')
const { pathToFileURL } = require('url')
const { webcrypto } = require('crypto')
const { d1, createRelayServer } = require('../scripts/relay-local')

const ADMIN_KEY = 'clave-admin-de-prueba-0123456789'
const loadRelay = () => import(pathToFileURL(path.join(__dirname, '../relay/src/core.js')).href)
const fakeD1 = () => d1(new Database(':memory:'))

// El relevo servido en un puerto local, como lo serviría Cloudflare.
async function startRelay(env) {
  const srv = await createRelayServer(env)
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise(resolve => srv.close(resolve)) }
}

test('la foto de la sucursal trae ventas del día por forma de pago, cierres con diferencia y alertas', () => {
  const p = kg('Diezmillo', 20000, { stock: 10 })
  const c = kg('Costilla', 15000, { stock: 1 })
  const s = openCaja(1, 50000)
  sales.register({ cash_session_id: s.id, items: [{ product_id: p.id, quantity: 1 }], payment_method: 'efectivo', paid_cents: 20000 })
  sales.register({ cash_session_id: s.id, items: [{ product_id: c.id, quantity: 1 }], payment_method: 'tarjeta' })
  cash.close({ session_id: s.id, declared: { efectivo: 69000, tarjeta: 15000 } }) // faltan $10 de efectivo

  const caja2 = registers.create({ name: 'Caja 2' })
  const s2 = openCaja(caja2.id, 0)
  sales.register({ cash_session_id: s2.id, items: [{ product_id: p.id, quantity: 0.5 }], payment_method: 'efectivo', paid_cents: 10000 })

  const snap = branchSync.buildSnapshot()
  assert.equal(snap.version, 1)
  assert.equal(snap.today, localDate())
  assert.match(snap.generated_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)

  const day = snap.days.find(d => d.date === localDate())
  assert.equal(day.total_cents, 45000)
  assert.equal(day.sales_count, 3)
  assert.deepEqual(day.by_payment, { efectivo: 30000, tarjeta: 15000, transferencia: 0, credito: 0 })
  assert.equal(day.total_cents, reports.daily().total_cents) // cuadra con el reporte del día

  assert.equal(snap.closings.length, 1)
  assert.equal(snap.closings[0].total_sales_cents, 35000)
  assert.equal(snap.closings[0].tickets_count, 2)
  assert.equal(snap.closings[0].difference.efectivo, -1000)
  assert.equal(snap.closings[0].difference_total, -1000)

  assert.equal(snap.open_registers.length, 1)
  assert.equal(snap.open_registers[0].register_name, 'Caja 2')
  assert.equal(snap.open_registers[0].total_sales_cents, 10000)

  const costilla = snap.stock.find(x => x.name === 'Costilla')
  assert.equal(costilla.status, 'agotado')
  assert.equal(costilla.alert, true)
  assert.equal(snap.stock.find(x => x.name === 'Diezmillo').stock, 8.5)
  assert.ok(snap.alerts_count >= 1)
})

test('relevo: solo la matriz da de alta sucursales y cada sucursal sube solo su foto', async () => {
  const { handle } = await loadRelay()
  let clock = '2026-11-28T16:00:00.000Z'
  const env = { DB: fakeD1(), ADMIN_KEY }
  const call = (method, p, { key, body, raw } = {}) => handle({
    method, path: p, headers: key ? { authorization: `Bearer ${key}` } : {},
    bodyText: raw ?? (body ? JSON.stringify(body) : ''),
  }, env, { crypto: webcrypto, now: () => clock })
  const snap = (extra = {}) => ({
    version: 1, generated_at: '2026-11-28 10:00:00', today: '2026-11-28', days: [], closings: [], stock: [], ...extra,
  })

  assert.equal((await call('GET', '/v1/health')).status, 200)
  assert.equal((await call('POST', '/v1/branches', { body: { name: 'Centro' } })).status, 401)
  assert.equal((await call('POST', '/v1/branches', { key: 'otra-clave-cualquiera-000000000', body: { name: 'Centro' } })).status, 401)
  const created = await call('POST', '/v1/branches', { key: ADMIN_KEY, body: { name: 'Centro' } })
  assert.equal(created.status, 201)
  assert.match(created.body.key, /^mws_[a-f0-9]{40}$/)
  assert.equal((await call('POST', '/v1/branches', { key: ADMIN_KEY, body: { name: 'centro' } })).status, 409)
  assert.equal((await call('POST', '/v1/branches', { key: ADMIN_KEY, body: { name: '  ' } })).status, 400)
  const key = created.body.key

  assert.equal((await call('GET', '/v1/me', { key })).body.name, 'Centro')
  assert.equal((await call('GET', '/v1/branches', { key })).status, 401) // una sucursal no ve a las demás
  const up = await call('PUT', '/v1/snapshot', { key, body: snap({ days: [{ date: '2026-11-28', total_cents: 45000 }] }) })
  assert.equal(up.status, 200)
  assert.equal(up.body.received_at, clock)
  assert.equal((await call('PUT', '/v1/snapshot', { key, body: snap({ version: 2 }) })).status, 400)
  assert.equal((await call('PUT', '/v1/snapshot', { key, body: { version: 1 } })).status, 400)
  assert.equal((await call('PUT', '/v1/snapshot', { key, raw: 'x'.repeat(600 * 1024) })).status, 413)
  assert.equal((await call('PUT', '/v1/snapshot', { body: snap() })).status, 401)

  clock = '2026-11-28T16:05:00.000Z'
  const list = await call('GET', '/v1/branches', { key: ADMIN_KEY })
  assert.equal(list.body.server_now, clock)
  assert.equal(list.body.branches[0].received_at, '2026-11-28T16:00:00.000Z')
  assert.equal(list.body.branches[0].snapshot.days[0].total_cents, 45000)
  assert.equal(list.body.branches[0].key_hash, undefined)

  // Clave nueva: la anterior deja de servir.
  const id = created.body.id
  const rotated = await call('POST', `/v1/branches/${id}/key`, { key: ADMIN_KEY })
  assert.notEqual(rotated.body.key, key)
  assert.equal((await call('GET', '/v1/me', { key })).status, 401)
  assert.equal((await call('GET', '/v1/me', { key: rotated.body.key })).status, 200)

  assert.equal((await call('DELETE', `/v1/branches/${id}`, { key: ADMIN_KEY })).status, 200)
  assert.deepEqual((await call('GET', '/v1/branches', { key: ADMIN_KEY })).body.branches, [])
  assert.equal((await call('DELETE', `/v1/branches/${id}`, { key: ADMIN_KEY })).status, 404)
  assert.equal((await call('GET', '/v1/otra-cosa')).status, 404)

  const weak = await handle({ method: 'GET', path: '/v1/branches', headers: { authorization: 'Bearer corta' }, bodyText: '' },
    { DB: env.DB, ADMIN_KEY: 'corta' }, { crypto: webcrypto })
  assert.equal(weak.status, 500)
  assert.match(weak.body.error, /ADMIN_KEY/)
})

test('la sucursal manda su foto al relevo por HTTP y la matriz la lee; las claves no llegan a la pantalla', async () => {
  const relay = await startRelay({ DB: fakeD1(), ADMIN_KEY })
  try {
    assert.throws(() => branchSync.configure({ url: 'http://ejemplo.com' }), /https/)
    await assert.rejects(branchSync.push(), /Falta la dirección/)
    await assert.rejects(branchSync.listBranches(), /Falta la dirección/)

    branchSync.configure({ url: relay.url + '/', admin_key: ADMIN_KEY })
    assert.equal(branchSync.getStatus().url, relay.url)
    const created = await branchSync.createBranch('Centro')
    assert.throws(() => branchSync.configure({ branch_key: 'clave-mal' }), /mws_/)
    // Clave pegada en el campo equivocado: el mensaje dice dónde va.
    assert.throws(() => branchSync.configure({ branch_key: ADMIN_KEY }), /Matriz: ver las sucursales/)
    assert.throws(() => branchSync.configure({ admin_key: created.key }), /Clave de esta sucursal/)
    assert.throws(() => branchSync.configure({ branch_key: created.key.slice(0, 20) }), /incompleta/)
    branchSync.configure({ branch_key: created.key })
    assert.equal((await branchSync.testBranch()).name, 'Centro')

    const p = kg('Arrachera', 30000, { stock: 5 })
    const s = openCaja()
    sales.register({ cash_session_id: s.id, items: [{ product_id: p.id, quantity: 0.5 }], payment_method: 'efectivo', paid_cents: 15000 })

    const sent = await branchSync.push()
    assert.equal(sent.ok, true)
    assert.equal(branchSync.getStatus().last_ok_at, sent.generated_at)
    assert.equal(branchSync.getStatus().last_error, null)

    const { branches } = await branchSync.listBranches()
    assert.equal(branches.length, 1)
    assert.equal(branches[0].name, 'Centro')
    assert.equal(branches[0].snapshot.days.find(d => d.date === localDate()).total_cents, 15000)

    const pub = settingsService.publicGet()
    assert.equal(pub.sync_branch_key, undefined)
    assert.equal(pub.sync_admin_key, undefined)
    assert.equal(pub.sync_sends, '1')
    assert.equal(pub.sync_views, '1')
    settingsService.save({ ...pub, sync_admin_key: '', business_name: 'Carnicería Centro' }) // la pantalla no puede borrar claves
    assert.equal(branchSync.getStatus().views, true)
    assert.equal(settingsService.get().business_name, 'Carnicería Centro')
    assert.throws(() => settingsService.savePrivate({ business_name: 'x' }), /sync_/)

    // Con la clave dada de baja, el error se guarda para mostrarlo en Configuración.
    await branchSync.rotateKey(created.id)
    await assert.rejects(branchSync.push(), /incorrecta/)
    assert.match(branchSync.getStatus().last_error, /incorrecta/)
    await assert.rejects(branchSync.rotateKey('../../x'), /no válida/)
  } finally {
    await relay.close()
  }
  await assert.rejects(branchSync.push(), /No se pudo conectar/)
})
