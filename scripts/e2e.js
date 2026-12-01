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
      ...process.env, MEETWARE_DB_PATH: DB, MEETWARE_LOAD_DIST: '1', MEETWARE_TABLAS_PORT: '0',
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
  await page.selectOption('select[aria-label="Producto"]', { label: 'Arrachera' })
  await page.fill('input[aria-label="Cuánto llegó"]', '12.5')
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
    await api.createStation({ name: 'Tabla 1', register_id: 1 })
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
  await tablaPage.click('button:has-text("Molida especial")')
  await tablaPage.click('button:text-is("1")')
  await tablaPage.click('button:has-text("Agregar")')
  await shot(tablaPage, 'tabla-orden')
  await tablaPage.click('button:has-text("Mandar a Caja 1")')
  await tablaPage.waitForSelector('text=Orden enviada a Caja 1')
  await shot(tablaPage, 'tabla-enviada')
  const fromTabla = await page.evaluate(async () => (await window.electronAPI.getOrderQueue(1))[0])
  check(fromTabla && fromTabla.prepared_by_name === 'Juan' && fromTabla.total_cents === 14500, 'orden de la tabla llega a la cola de Caja 1')

  // ─── Rosa (cajera) entra, elige su caja y no ve lo del dueño ───
  console.log('Puestos')
  await page.click('button:text-is("Salir")')
  await enter('Rosa', '1111', 'Caja 1')
  await page.waitForSelector('text=Apertura de caja')
  await page.click('button:has-text("Abrir caja")')
  await page.waitForSelector('text=Por cobrar (1)')
  await shot(page, 'caja-por-cobrar')
  await page.click(`button:has-text("${fromTabla.folio.slice(-3)}")`)
  await page.click('button:has-text("Cobrar $145.00")')
  await page.click('button:has-text("Tarjeta")')
  await page.click('button:has-text("Cobrar $145.00") >> nth=-1')
  await page.waitForSelector('text=Venta registrada')
  await page.keyboard.press('Enter')
  const paid = await page.evaluate(id => window.electronAPI.getSale(id), fromTabla.id)
  check(paid.status === 'completed' && paid.prepared_by_name === 'Juan', 'la cajera cobró la orden despachada por Juan')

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
    return open
  })
  check(denied.length === 0, `el sistema rechaza lo que no es de la cajera${denied.length ? ': ' + denied.join(', ') : ''}`)
  await shot(page, 'cajera')

  // ─── Juan (carnicero de caja) entra a su tabla dentro de la app ───
  await page.click('button:text-is("Salir")')
  await enter('Juan', '5555')
  const frame = page.frameLocator('iframe[title="Tabla"]')
  await frame.locator('button:has-text("Molida especial")').click()
  await frame.locator('button:text-is("2")').click()
  await frame.locator('button:has-text("Agregar")').click()
  const inner = page.frames().find(f => f.url().includes('/tabla.html'))
  check(await fullWidth(page) && await fullWidth(inner), 'la tabla ocupa toda la ventana')
  await shot(page, 'tabla-en-la-app')
  await frame.locator('button:has-text("Mandar a Caja 1")').click()
  await frame.locator('text=Orden enviada a Caja 1').waitFor()
  const butcher = await page.evaluate(() => window.electronAPI.getSales({}).then(() => 'permitido', e => e.message))
  check(/no tiene permiso/.test(butcher), 'el carnicero manda órdenes a la caja y no puede ver ventas')
  await page.reload()
  await frame.locator('button:text-is("Salir")').click()
  await page.waitForSelector('text=¿Quién eres?')
  check(true, 'al recargar sigue en su tabla y al salir regresa a la entrada')

  check(errors.length === 0, `sin errores en consola${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await app.close()
  console.log(`\nE2E OK · capturas en ${SHOTS}`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
