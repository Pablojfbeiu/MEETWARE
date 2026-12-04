/**
 * Prueba de punta a punta sobre la app real de Electron (build de dist/) con una BD temporal.
 * Recorre: apertura de caja → venta en efectivo → orden con referencia → cobro de la orden →
 * inventario (entrada capturada a mano) → cierre de caja → reportes.
 *
 *   npm run test:e2e
 *
 * Variables opcionales: MEETWARE_APP_DIR (raíz de la app), ELECTRON_PATH, E2E_SHOTS (carpeta de capturas).
 */
const path = require('path')
const os = require('os')
const fs = require('fs')
const { _electron } = require('@playwright/test')

const APP_DIR = process.env.MEETWARE_APP_DIR || path.join(__dirname, '..')
const SHOTS = process.env.E2E_SHOTS || path.join(os.tmpdir(), 'meetware-e2e')
const DB = path.join(os.tmpdir(), `meetware-e2e-${Date.now()}.db`)
fs.mkdirSync(SHOTS, { recursive: true })

const PRINTS = fs.mkdtempSync(path.join(os.tmpdir(), 'meetware-prints-'))

let step = 0
async function shot(page, name) {
  const file = path.join(SHOTS, `${String(++step).padStart(2, '0')}-${name}.png`)
  await page.screenshot({ path: file })
  console.log('  📸', path.basename(file))
}

function check(cond, msg) {
  if (!cond) throw new Error('Falló: ' + msg)
  console.log('  ✓', msg)
}

async function main() {
  const app = await _electron.launch({
    executablePath: process.env.ELECTRON_PATH || require(path.join(APP_DIR, 'node_modules', 'electron')),
    args: [APP_DIR],
    env: {
      ...process.env, MEETWARE_DB_PATH: DB, MEETWARE_LOAD_DIST: '1', MEETWARE_TABLAS_PORT: '0', MEETWARE_PRINT_DIR: PRINTS,
      ...(process.env.E2E_MICROSIP_FDB ? { MEETWARE_E2E_IMPORT_FILE: process.env.E2E_MICROSIP_FDB } : {}),
    },
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', e => errors.push(e.message))
  const enter = async (name, pin, place) => {
    await page.click(`[data-person="${name}"]`)
    await page.keyboard.type(pin)
    await page.keyboard.press('Enter')
    if (place) await page.click(`[data-place="${place}"]`)
  }
  await page.waitForSelector('text=¿Quién eres?')
  const noLogin = await page.evaluate(() => window.electronAPI.getSales({}).then(() => 'permitido', e => e.message))
  check(/Entra con tu PIN/.test(noLogin), 'sin entrar con PIN no se puede consultar nada')

  // ─── Datos de catálogo y una entrada previa ───
  await page.evaluate(async () => {
    const api = window.electronAPI
    const [dueno] = await api.getLoginUsers()
    await api.login(dueno.id, '1234') // dar de alta cortes y precios es solo del dueño
    const mk =(name, price, unit = 'kg', category = 'Res') => api.createProduct({ name, category, unit, price_cents: price * 100 })
    const diezmillo = await mk('Diezmillo', 180)
    const molida = await mk('Molida especial', 145)
    const costilla = await mk('Costilla', 120)
    await api.updateProduct(costilla.id, { code: '105' })
    await api.updateProduct(molida.id, { code: '104' })
    await mk('Arrachera', 220)
    await mk('Chorizo', 35, 'pieza', 'Cerdo')
    await api.createCustomer({ name: 'Taquería El Güero', credit_limit_cents: 500000 })
    await api.registerPurchase({
      supplier: 'Rancho San José',
      items: [
        { product_id: diezmillo.id, quantity: 20, unit_cost_cents: 12000 },
        { product_id: molida.id, quantity: 40, unit_cost_cents: 9000 },
        { product_id: costilla.id, quantity: 25, unit_cost_cents: 8000 },
      ],
    })
  })

  // ─── Apertura de caja ───
  console.log('Apertura de caja')
  await page.evaluate(() => window.electronAPI.logout())
  await page.reload()
  await page.waitForSelector('text=¿Quién eres?')
  const fullWidth = (target) => target.evaluate(() => document.querySelector('#root > *').getBoundingClientRect().width >= window.innerWidth - 1)
  check(await fullWidth(page), 'la entrada ocupa todo el ancho')
  await shot(page, 'quien-eres')
  await page.click('[data-person="Admin"]')
  await page.keyboard.type('0000')
  await page.keyboard.press('Enter')
  await page.waitForSelector('text=PIN incorrecto')
  await shot(page, 'pin')
  await page.keyboard.press('Escape')
  await enter('Admin', '1234')
  await page.waitForSelector('text=¿Qué vas a abrir?')
  await shot(page, 'que-abrir')
  await page.click('[data-place="Caja 1"]')
  await page.waitForSelector('text=Apertura de caja')
  // El reloj de pantalla debe coincidir con el del sistema operativo (Electron 22 se adelanta en México).
  const hh = String(new Date().getHours()).padStart(2, '0')
  const clock = await page.textContent('[data-clock]')
  check(clock.includes(`${hh}:`), `reloj de apertura en hora del sistema (${clock})`)
  await page.fill('input[placeholder="0.00"]', '500')
  await shot(page, 'apertura')
  await page.click('button:has-text("Abrir caja")')
  await page.waitForSelector('text=Nueva venta')
  check(await page.isVisible('text=Caja 1'), 'caja abierta y pantalla de venta visible')

  // ─── Venta en efectivo con teclado ───
  console.log('Venta en efectivo')
  await page.click('button:has-text("Diezmillo")')
  await page.keyboard.type('1.5')
  await page.keyboard.press('Enter')
  await page.click('button:has-text("Cobrar $270.00")')
  await page.fill('input[placeholder="270.00"]', '300')
  await shot(page, 'cobro-efectivo')
  await page.click('button:has-text("Cobrar $270.00") >> nth=-1')
  await page.waitForSelector('text=Venta registrada')
  check(await page.isVisible('text=$30.00'), 'cambio de $30.00 mostrado')
  await shot(page, 'venta-registrada')
  await page.keyboard.press('Enter')

  // ─── Orden con referencia (pedido a domicilio) ───
  console.log('Orden pendiente')
  await page.click('button:has-text("Molida especial")')
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await page.click('button:has-text("Guardar como orden")')
  await page.fill('input[placeholder^="Ej. Comanda"]', 'Comanda 15 · Sra. Pérez')
  await page.click('button:has-text("Guardar orden")')
  await page.waitForSelector('text=Orden guardada')
  await page.click('button:has-text("Listo")')

  await page.click('nav >> text=Órdenes')
  await page.waitForSelector('text=Órdenes de venta')
  check(await page.isVisible('text=Comanda 15 · Sra. Pérez'), 'orden con referencia en la lista')
  await shot(page, 'ordenes')

  await page.click('text=Comanda 15 · Sra. Pérez')
  await page.waitForSelector('button:has-text("Cobrar $290.00")')
  await shot(page, 'detalle-orden')
  await page.click('button:has-text("Cobrar $290.00")')
  await page.click('button:has-text("Transferencia")')
  await page.click('button:has-text("Cobrar $290.00") >> nth=-1')
  await page.waitForSelector('button:has-text("Cobrar $290.00")', { state: 'detached' })
  const orders = await page.evaluate(() => window.electronAPI.getSales({ search: 'Comanda 15' }))
  check(orders[0].status === 'completed' && orders[0].payment_method === 'transferencia', 'orden cobrada por transferencia')
  await page.keyboard.press('Escape')

  // ─── Ventas de mostrador ───
  console.log('Ventas de mostrador')
  await page.click('nav >> text=Ventas')
  await page.waitForSelector('text=Ventas de mostrador')
  check(await page.isVisible('text=$560.00'), 'total vendido del día $560.00')
  await shot(page, 'ventas-mostrador')

  // ─── Inventario automático ───
  console.log('Inventario')
  await page.click('nav >> text=Inventario')
  await page.waitForSelector('text=Existencias')
  const stock = await page.evaluate(() => window.electronAPI.getStock())
  const by = Object.fromEntries(stock.map(p => [p.name, p]))
  check(by['Diezmillo'].stock === 18.5, 'diezmillo: 20 kg − 1.5 kg vendidos = 18.5 kg')
  check(by['Molida especial'].stock === 38, 'molida: 40 kg − 2 kg = 38 kg')
  check(by['Diezmillo'].cost_cents > 0, 'costo por kg calculado desde la entrada')
  await shot(page, 'existencias')

  await page.click('button:has-text("Entradas")')
  await page.click('button:has-text("Nueva entrada")')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Producto')
  await page.keyboard.type('arra') // por nombre, con el buscador ya listo
  await shot(page, 'entrada-buscador')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Cuánto llegó')
  await page.keyboard.type('12.5')
  await page.fill('input[aria-label="Costo por kilo o pieza"]', '150')
  check(await page.isVisible('text=$1,875.00'), 'entrada a mano: 12.5 kg × $150 = $1,875.00')
  await shot(page, 'entrada-a-mano')
  await page.click('button:has-text("Registrar entrada")')
  await page.waitForSelector('text=Nueva entrada de mercancía', { state: 'detached' })
  const arrachera = (await page.evaluate(() => window.electronAPI.getStock())).find(p => p.name === 'Arrachera')
  check(arrachera.stock === 12.5 && arrachera.cost_cents === 15000, 'arrachera: 12.5 kg y costo de $150')

  await page.click('button:has-text("Movimientos")')
  await page.waitForSelector('text=Quedó')
  await shot(page, 'kardex')

  // ─── Cierre de caja ───
  // Esperado en efectivo: $500 de fondo + $270 de venta = $770. Se declaran $750 → falta $20.
  console.log('Cierre de caja')
  await page.click('nav >> text=Cierres')
  await page.click('button:has-text("Nuevo cierre")')
  const inputs = page.locator('input[placeholder="0.00"]')
  await inputs.nth(0).fill('750')   // efectivo
  await inputs.nth(1).fill('290')   // transferencia
  await shot(page, 'cierre-modal')
  await page.click('button:has-text("Guardar cierre")')
  await page.click('button:has-text("Sí, cerrar caja")')
  await page.waitForSelector('text=Cierre · Caja 1')
  check(await page.isVisible('text=Falta $20.00'), 'cierre detecta faltante de $20.00')
  await shot(page, 'cierre-ticket')
  await page.click('button:has-text("Cerrar")')

  // ─── Reportes ───
  await page.click('nav >> text=Reportes')
  await page.waitForSelector('text=Utilidad bruta')
  await shot(page, 'reportes')

  // ─── Catálogo y configuración ───
  await page.click('nav >> text=Catálogo')
  await page.waitForSelector('text=Catálogo de Cortes')
  await shot(page, 'catalogo')
  await page.click('nav >> text=Configuración')
  await page.click('button:has-text("Cajas")')
  await page.fill('input[placeholder="Nombre de la nueva caja"]', 'Pedidos a domicilio')
  await page.click('button:has-text("Agregar caja")')
  await page.waitForSelector('text=Pedidos a domicilio')
  const regs = await page.evaluate(() => window.electronAPI.getRegisters())
  check(regs.length === 2, 'segunda caja agregada desde Configuración')
  await shot(page, 'config-cajas')
  await page.click('button:has-text("Impresora")')
  await page.waitForSelector('text=Ancho del papel')
  await shot(page, 'config-impresora')

  // ─── Importar de Microsip (opcional: E2E_MICROSIP_FDB=ruta/al/archivo.FDB) ───
  if (process.env.E2E_MICROSIP_FDB) {
    console.log('Importar de Microsip')
    await page.click('button:has-text("Datos")')
    await page.click('text=Importar catálogo de Microsip')
    await page.waitForSelector('text=Líneas → categorías')
    await shot(page, 'microsip-vista-previa')
    await page.click('button:has-text("artículos") >> nth=-1')
    await page.waitForSelector('text=Importación terminada')
    await shot(page, 'microsip-resultado')
    const imported = await page.evaluate(async () => (await window.electronAPI.getProducts()).filter(p => p.source_ref))
    check(imported.length > 0, `${imported.length} cortes activos importados`)
    await page.click('button:has-text("Listo")')

    // Vender tecleando la clave, con otra lista de precios.
    const lists = await page.evaluate(() => window.electronAPI.getPriceLists())
    const sample = imported.find(p => p.code && lists.some(l => p.prices[l.id] != null))
    const list = lists.find(l => sample.prices[l.id] != null)
    const expected = sample.prices[list.id] // 1 kg o 1 pieza
    const money = '$' + (expected / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })

    await page.click('nav >> text=Caja')
    await page.waitForSelector('text=Apertura de caja')
    await page.click('button:has-text("Abrir caja")')
    await page.waitForSelector('text=Nueva venta')
    await page.selectOption('#price-list', String(list.id))
    await page.fill('input[placeholder^="Buscar corte o clave"]', sample.code)
    await page.keyboard.press('Enter')
    await page.keyboard.type('1')
    await page.keyboard.press('Enter')
    check(await page.isVisible(`button:has-text("Cobrar ${money}")`),
      `clave ${sample.code} (${sample.name}) con lista ${list.name} cobra ${money}`)
    await shot(page, 'venta-con-lista')
    await page.click(`button:has-text("Cobrar ${money}")`)
    await page.click('button:has-text("Tarjeta")')
    await page.click(`button:has-text("Cobrar ${money}") >> nth=-1`)
    await page.waitForSelector('text=Venta registrada')
    const last = await page.evaluate(async () => (await window.electronAPI.getSales({ status: 'completed' }))[0])
    check(last.price_list_name === list.name && last.total_cents === expected, `venta guardada con lista ${list.name}`)
    await page.keyboard.press('Enter')

    await page.click('nav >> text=Catálogo')
    await page.waitForSelector('text=Catálogo de Cortes')
    await shot(page, 'catalogo-importado')
  }

  // ─── Tabla de carnicero → caja ───
  console.log('Tabla de carnicero')
  await page.evaluate(async () => {
    const api = window.electronAPI
    await api.unlockAdmin('1234')
    await api.createUser({ name: 'Juan', role: 'carnicero', pin: '5555' })
    await api.createUser({ name: 'Rosa', role: 'cajero', pin: '1111' })
    await api.createUser({ name: 'Beto', role: 'encargado', pin: '4444' })
    await api.createStation({ name: 'Tabla 1', register_id: 1 })
    await api.updateRegister(1, { printer_name: 'EPSON Caja 1' })
  })
  const [tablaPage] = await Promise.all([
    app.waitForEvent('window'),
    page.evaluate(() => window.electronAPI.openTablaWindow()),
  ])
  tablaPage.on('pageerror', e => errors.push('tabla: ' + e.message))
  await tablaPage.waitForSelector('text=¿Quién eres?')
  check(await fullWidth(tablaPage), 'la entrada de las tablas ocupa todo el ancho')
  await tablaPage.click('button:has-text("Juan")') // solo tiene una tabla: pasa directo al PIN
  for (const d of '5555') await tablaPage.click(`button:text-is("${d}")`)
  await tablaPage.click('button:has-text("Entrar")')
  await tablaPage.waitForSelector('text=Orden para Caja 1')
  await tablaPage.waitForSelector('text=Caja 1 está cerrada')
  const searching = (target) => target.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Buscar corte o clave')
  await searching(tablaPage)
  check(true, 'al abrir la tabla el buscador queda listo')
  const kb = tablaPage.keyboard
  await kb.type('104')
  await kb.press('Enter')
  await tablaPage.waitForSelector('button:has-text("Cancelar")')
  for (const k of ['Numpad2', 'Enter']) await kb.press(k)
  await searching(tablaPage)
  check(await tablaPage.isVisible('text=2.000 kg ×'), 'clave + Enter + peso con el teclado numérico + Enter')
  await kb.type('104')
  await kb.press('Enter')
  await tablaPage.waitForSelector('text=Quitar de la orden')
  check(await tablaPage.isVisible('text=2.000 kg ×'), 'el Enter del buscador no confirma el peso anterior')
  for (const k of ['Numpad1', 'NumpadDecimal', 'Numpad0', 'Enter']) await kb.press(k)
  await searching(tablaPage)
  check(await tablaPage.isVisible('text=1.000 kg ×'), 'al corregir, el primer número reemplaza el peso anterior (2 → 1.0)')
  await kb.press('F4')
  await shot(tablaPage, 'tabla-caja-cerrada')
  check(await tablaPage.isDisabled('button:has-text("Mandar a Caja 1")') &&
    (await page.evaluate(() => window.electronAPI.getOrderQueue(1))).length === 0, 'con la caja cerrada no se manda la orden, ni con F4')

  // ─── Rosa (cajera) abre su caja: la tabla se entera sola y conserva la orden ───
  console.log('Puestos')
  await page.click('button:text-is("Salir")')
  await enter('Rosa', '1111', 'Caja 1')
  await page.waitForSelector('text=Apertura de caja')
  await page.keyboard.press('Enter')
  await page.waitForSelector('text=Nueva venta')
  await tablaPage.waitForSelector('text=Caja 1 está cerrada', { state: 'detached' })
  await shot(tablaPage, 'tabla-orden')
  await kb.press('F4')
  await tablaPage.waitForSelector('text=Orden enviada a Caja 1')
  await shot(tablaPage, 'tabla-enviada')
  await kb.press('Enter')
  await searching(tablaPage)
  check(true, 'F4 manda la orden y Enter deja el buscador listo para el siguiente cliente')
  const fromTabla = await page.evaluate(async () => (await window.electronAPI.getOrderQueue(1))[0])
  check(fromTabla && fromTabla.prepared_by_name === 'Juan' && fromTabla.total_cents === 14500, 'orden de la tabla llega a la cola de Caja 1')

  const tickets = () => fs.readdirSync(PRINTS).filter(f => f.endsWith('EPSON Caja 1.html'))
  for (let i = 0; i < 20 && tickets().length === 0; i++) await page.waitForTimeout(250)
  const ticket = tickets().length === 1 ? fs.readFileSync(path.join(PRINTS, tickets()[0]), 'utf8') : ''
  check(/ORDEN DE VENTA/.test(ticket) && /TOTAL \$145\.00/.test(ticket), 'la orden de la tabla se imprimió sola, una vez, en la impresora de Caja 1')
  await page.waitForSelector('text=Por cobrar (1)')
  await shot(page, 'caja-por-cobrar')
  await page.keyboard.press('F6') // siguiente orden
  await page.waitForSelector('button:has-text("Cobrar $145.00")')
  await page.keyboard.press('F4')
  await page.waitForSelector('text=Forma de pago')
  await page.keyboard.press('Control+2')
  await page.keyboard.press('F8') // con el cobro abierto es Crédito, no "Guardar como orden"
  await shot(page, 'cobro-atajos')
  check(await page.isVisible('text=Forma de pago') && !(await page.isVisible('text=Queda pendiente de cobro')), 'con el cobro abierto, los atajos de atrás no responden')
  await page.keyboard.press('F6')
  await page.keyboard.press('Enter')
  await page.waitForSelector('text=Venta registrada')
  await page.keyboard.press('Enter')
  await searching(page)
  check(true, 'orden cobrada solo con el teclado: F6, F4, F6, Enter')
  const paid = await page.evaluate(id => window.electronAPI.getSale(id), fromTabla.id)
  check(paid.status === 'completed' && paid.prepared_by_name === 'Juan', 'la cajera cobró la orden despachada por Juan')

  // Cancelar desde la pantalla: el detalle muestra la venta ya cancelada.
  await page.click('nav >> text=Ventas')
  await page.click(`text=${fromTabla.folio}`)
  await page.click('button:has-text("Cancelar venta")')
  await page.fill('textarea', 'Prueba de cancelación')
  await page.click('button:has-text("Cancelar venta") >> nth=-1')
  await page.waitForSelector(`h3:has-text("Venta ${fromTabla.folio}")`)
  await page.waitForSelector('text=Prueba de cancelación')
  await shot(page, 'venta-cancelada')
  check(await page.locator('button:has-text("Cancelar venta")').count() === 0, 'al cancelar, el detalle muestra la venta cancelada y su motivo')
  await page.keyboard.press('Escape')

  const menu = await page.innerText('nav')
  check(!/Inventario|Reportes|Catálogo|Configuración/.test(menu), 'la cajera no ve inventario, reportes, catálogo ni configuración')
  const denied = await page.evaluate(async () => {
    const api = window.electronAPI
    const tries = {
      precio: () => api.updateProduct(1, { price_cents: 1 }), conteo: () => api.adjustStock({ product_id: 1, counted: 0 }),
      merma: () => api.registerWaste({ product_id: 1, quantity: 1, reason: 'x' }), entrada: () => api.registerPurchase({ items: [] }),
      desbloquear: () => api.unlockAdmin('1234'), reporte: () => api.getDailyReport(), usuarios: () => api.getUsers(),
    }
    const open = []
    for (const [name, fn] of Object.entries(tries)) {
      try { await fn(); open.push(name) } catch (e) { if (!/no tiene permiso/.test(e.message)) open.push(`${name}: ${e.message}`) }
    }
    const stock = await api.getStock()
    if (stock.some(p => 'cost_cents' in p)) open.push('costos')
    const [session] = await api.getOpenCashSessions()
    const [product] = await api.getProducts()
    const sale = await api.registerSale({ cash_session_id: session.id, payment_method: 'tarjeta', items: [{ product_id: product.id, quantity: 1 }] })
    if (/unit_cost_cents/.test(JSON.stringify(await api.getSale(sale.id)))) open.push('costos en la venta')
    const friend = await api.createCustomer({ name: 'Amiga', credit_limit_cents: 999999, credit_allowed: true })
    const changed = await api.updateCustomer(friend.id, { credit_allowed: true, credit_limit_cents: 5 })
    if (changed.credit_allowed || changed.credit_limit_cents) open.push('crédito')
    try { await api.deleteCustomer(friend.id); open.push('borrar cliente') } catch {}
    return open
  })
  check(denied.length === 0, `el sistema rechaza lo que no es de la cajera${denied.length ? ': ' + denied.join(', ') : ''}`)
  await shot(page, 'cajera')

  // ─── Los carniceros no entran por la app: usan su tabla ───
  await page.click('button:text-is("Salir")')
  await page.waitForSelector('text=¿Quién eres?')
  check(await page.locator('[data-person="Juan"]').count() === 0, 'los carniceros no aparecen en la entrada de la app')

  // ─── Esta computadora como tabla fija: abre la tabla y el carnicero entra en ella ───
  const exitFixed = async () => {
    await page.click('[data-exit-fixed]')
    await page.fill('input[aria-label="PIN del dueño"]', '0000')
    await page.click('button:has-text("Quitar uso fijo")')
    await page.waitForSelector('text=PIN de administrador incorrecto')
    await page.fill('input[aria-label="PIN del dueño"]', '1234')
    await page.click('button:has-text("Quitar uso fijo")')
    await page.waitForSelector('text=¿Quién eres?')
  }
  await enter('Admin', '1234', 'Administración')
  await page.evaluate(async () => {
    const [st] = (await window.electronAPI.getStations()).filter(s => s.name === 'Tabla 1')
    await window.electronAPI.setFixedUse({ use: 'tabla', station_id: st.id })
  })
  await page.reload()
  const frame = page.frameLocator('iframe[title="Tabla"]')
  await frame.locator('text=/Orden para Caja 1|Tabla 1 · ¿Quién eres\\?/').first().waitFor()
  if (await frame.locator('text=Orden para Caja 1').count()) await frame.locator('button:text-is("Salir")').click() // sesión de la ventana de tabla anterior
  await frame.locator('text=Tabla 1 · ¿Quién eres?').waitFor()
  check(await page.evaluate(() => window.electronAPI.getCurrentUser()) === null, 'al poner el uso fijo, el dueño sale de la app')
  await frame.locator('button:has-text("Juan")').click()
  for (const d of '5555') await frame.locator(`button:text-is("${d}")`).click()
  await frame.locator('button:has-text("Entrar")').click()
  await frame.locator('button:has-text("Molida especial")').click()
  await frame.locator('button:text-is("2")').click()
  await frame.locator('button:has-text("Agregar")').click()
  const inner = page.frames().find(f => f.url().includes('/tabla.html'))
  check(await fullWidth(inner), 'la tabla fija ocupa toda la ventana')
  await shot(page, 'tabla-fija')
  await frame.locator('button:has-text("Mandar a Caja 1")').click()
  await frame.locator('text=Orden enviada a Caja 1').waitFor()
  await page.reload()
  await frame.locator('text=Orden para Caja 1').waitFor()
  await frame.locator('button:text-is("Salir")').click()
  await frame.locator('text=Tabla 1 · ¿Quién eres?').waitFor()
  check(true, 'al recargar sigue en su tabla y al salir regresa a la entrada de la tabla')
  await exitFixed()
  check(true, 'el uso fijo se quita solo con el PIN del dueño')

  // ─── Esta computadora como caja fija: pregunta quién atiende y abre esa caja ───
  await enter('Admin', '1234', 'Administración')
  await page.evaluate(() => window.electronAPI.setFixedUse({ use: 'caja', register_id: 1 }))
  await page.reload()
  await page.waitForSelector('text=Caja 1 · ¿Quién atiende hoy?')
  const people = await page.$$eval('[data-person]', els => els.map(e => e.dataset.person))
  check(people.join() === 'Rosa', `caja fija: solo aparecen las cajeras (${people.join(', ')})`)
  await shot(page, 'caja-fija')
  await enter('Rosa', '1111')
  await page.waitForSelector('text=Nueva venta')
  check(true, 'la cajera entra directo a su caja')
  await page.click('button:text-is("Salir")')
  await page.waitForSelector('text=Caja 1 · ¿Quién atiende hoy?')
  await exitFixed()

  // ─── Beto (encargado) registra lo que llega sin ver costos ───
  await enter('Beto', '4444')
  await page.waitForSelector('h1:has-text("Entradas de mercancía")')
  await page.click('button:has-text("Nueva entrada")')
  await page.keyboard.type('105') // por código
  await page.keyboard.press('Enter')
  await page.keyboard.type('5')
  check(await page.inputValue('input[aria-label="Producto"]') === '105 · Costilla', 'la entrada encuentra el producto por su código')
  await shot(page, 'encargado')
  check(!/costo/i.test(await page.innerText('#root')), 'el encargado no ve costos en pantalla')
  await page.click('button:has-text("Registrar entrada")')
  await page.waitForSelector('text=Nueva entrada de mercancía', { state: 'detached' })
  const manager = await page.evaluate(async () => {
    const [last] = await window.electronAPI.getPurchases({})
    const products = await window.electronAPI.getProducts()
    return { by: last.created_by_name, leaks: /cost_cents/.test(JSON.stringify([last, products])) || products.some(p => 'stock' in p) }
  })
  check(manager.by === 'Beto' && !manager.leaks, 'la entrada queda a nombre del encargado y no recibe costos ni existencias')

  check(errors.length === 0, `sin errores en consola${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await app.close()
  console.log(`\nE2E OK · capturas en ${SHOTS}`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
