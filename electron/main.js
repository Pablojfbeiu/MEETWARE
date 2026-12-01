const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { initDB } = require('./db/database')
const { runMigrations } = require('./db/migrate')

// MEETWARE_LOAD_DIST=1 carga el build de dist/ sin empaquetar (pruebas E2E).
const isDev = !app.isPackaged && !process.env.MEETWARE_LOAD_DIST

// Pruebas con la caja real abierta: perfil propio (localStorage, caché) para no compartir el suyo.
if (process.env.MEETWARE_USER_DATA) app.setPath('userData', process.env.MEETWARE_USER_DATA)

let mainWindow = null

// Solo el administrador cambia precios, catálogo y configuración: se desbloquea por ventana con PIN.
const { AdminSessions, Logins } = require('./services/auth')
const adminSessions = new AdminSessions()

// Quién entró en cada ventana. Las acciones se guardan a su nombre, nunca con el que mande la pantalla.
const logins = new Logins()
const me = (event) => logins.current(event.sender.id)
const admin = (fn) => (event, ...args) => {
  adminSessions.require(event.sender.id)
  return fn(event, ...args)
}

// ─── Comandas de pedidos ─────────────────────────────────────────────
// Salen en la impresora de comandas (o la de tickets). Desde una tablet no hay diálogo que contestar,
// así que sin impresora configurada se avisa; desde la caja (allowDialog) se abre el diálogo del sistema.
async function printComanda(saleId, { allowDialog = false } = {}) {
  const settings = require('./services/settingsService').get()
  const sales = require('./services/sales')
  const { comandaHtml } = require('./services/comanda')
  const { localDateTime } = require('./services/helpers')
  const sale = sales.getById(saleId)
  const deviceName = String(settings.comanda_printer || '').trim() || require('./services/registers').printerFor(sale.register_id)
  if (!deviceName && !allowDialog) {
    throw new Error('No hay impresora para comandas. El dueño la elige en Configuración → Cajas.')
  }
  const now = localDateTime()
  const html = comandaHtml(sale, settings, {
    today: now.slice(0, 10), tomorrow: localDateTime('+1 day').slice(0, 10), printedAt: now,
  })
  const result = await require('./services/printer').printHtml(html, { deviceName })
  if (result.ok) sales.markComandaPrinted(saleId)
  return result
}

// ─── Órdenes de las tablas: se imprimen solas en la impresora de su caja ───
async function printOrder(saleId, { allowDialog = false } = {}) {
  const sale = require('./services/sales').getById(saleId)
  const deviceName = require('./services/registers').printerFor(sale.register_id)
  if (!deviceName && !allowDialog) {
    throw new Error(`${sale.register_name} no tiene impresora. El dueño la elige en Configuración → Cajas.`)
  }
  const { localDateTime } = require('./services/helpers')
  const now = localDateTime()
  const html = require('./services/comanda').comandaHtml(sale, require('./services/settingsService').get(), {
    today: now.slice(0, 10), tomorrow: localDateTime('+1 day').slice(0, 10), printedAt: now, prices: true,
  })
  return require('./services/printer').printHtml(html, { deviceName })
}

async function reprintOrder(saleId) {
  const queue = require('./services/printQueue')
  const job = queue.startManual(saleId)
  try {
    const r = await printOrder(saleId, { allowDialog: true })
    queue.finish(job, r.ok ? null : 'No se imprimió')
    return r
  } catch (err) {
    queue.finish(job, err.message)
    throw err
  }
}

let printQueue = null

// ─── Servidor de tablas (red local) ──────────────────────────────────
const tabla = { server: null, port: null, error: null }

async function startTablaServer() {
  if (tabla.server) { await tabla.server.close(); tabla.server = null }
  tabla.port = null
  tabla.error = null
  const settings = require('./services/settingsService').get()
  if (settings.tablas_enabled !== '1') return
  const port = process.env.MEETWARE_TABLAS_PORT !== undefined
    ? Number(process.env.MEETWARE_TABLAS_PORT)
    : Number(settings.tablas_port) || 4500
  const { createTablaServer } = require('./server/tablaServer')
  const srv = createTablaServer({ staticDir: path.join(__dirname, '../dist'), printComanda: (id) => printComanda(id),
    onOrder: () => printQueue?.run().catch(() => {}),
  })
  try {
    tabla.port = await srv.listen(port)
    tabla.server = srv
  } catch (err) {
    tabla.error = err.code === 'EADDRINUSE' ? `El puerto ${port} ya está ocupado por otro programa` : err.message
  }
}

const restartTablaServer = () => startTablaServer().catch(err => { tabla.error = err.message })

const localTablaUrl = () =>
  isDev ? 'http://localhost:5173/tabla.html' : tabla.port ? `http://localhost:${tabla.port}/tabla.html` : null

function tablaInfo() {
  const { lanUrls } = require('./server/tablaServer')
  return { running: !!tabla.server, port: tabla.port, error: tabla.error, urls: tabla.port ? lanUrls(tabla.port) : [], local: localTablaUrl() }
}

// Tabla en esta misma computadora (segundo monitor). Sin preload: no tiene acceso a la API de caja.
function openTablaWindow() {
  const url = localTablaUrl()
  if (!url) throw new Error('Las tablas están apagadas. Actívalas en Configuración → Tablas.')
  const win = new BrowserWindow({
    width: 1280, height: 800, title: 'Meetware · Tabla', backgroundColor: '#1A1A1A',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  })
  win.loadURL(url)
  return { ok: true }
}

function setupDB() {
  const dbPath = process.env.MEETWARE_DB_PATH || path.join(app.getPath('userData'), 'meetware.db')
  initDB(dbPath)
  runMigrations()
  ensureDefaultUser()
}

function ensureDefaultUser() {
  const { getDB } = require('./db/database')
  const db = getDB()
  const { count } = db.prepare('SELECT COUNT(*) as count FROM users').get()
  if (count === 0) {
    const bcrypt = require('bcryptjs')
    const hash = bcrypt.hashSync('1234', 10)
    db.prepare("INSERT INTO users (name, role, pin_hash) VALUES ('Admin', 'admin', ?)").run(hash)
  }
}

function registerIPC() {
  const access = require('./services/access')
  // Toda llamada pasa por los permisos del puesto (services/access.js).
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
    access.check(channel, me(event))
    return fn(event, ...args)
  })

  const products    = require('./services/products')
  const sales       = require('./services/sales')
  const purchases   = require('./services/purchases')
  const cash        = require('./services/cashSession')
  const registers   = require('./services/registers')
  const inventory   = require('./services/inventory')
  const reports     = require('./services/reports')
  const settings    = require('./services/settingsService')
  const customers   = require('./services/customers')
  const users       = require('./services/usersService')
  const printer     = require('./services/printer')
  const branchSync  = require('./services/branchSync')

  // Products / Catalog
  handle('products:getAll',    (e, opts)     => me(e).role === 'admin' ? products.getAll(opts)
    : products.getAll(opts).map(({ cost_cents, stock, ...p }) => (me(e).role === 'encargado' ? p : { ...p, stock })))
  handle('products:create',    admin((_, data)    => products.create(data)))
  handle('products:update',    admin((_, id, data)=> products.update(id, data)))
  handle('products:delete',    admin((_, id)      => products.remove(id)))

  // Sales / Órdenes
  const inMySession = (e, data) => {
    const user = me(e)
    access.requireOwnSession(user, data?.cash_session_id)
    return { ...data, user_id: user.id }
  }
  const mySale = (e, id) => { access.requireSale(me(e), id); return id }
  handle('sale:register',      (e, data)          => access.saleFor(me(e), sales.register(inMySession(e, data))))
  handle('sale:createOrder',   (e, data)          => access.saleFor(me(e), sales.createOrder(inMySession(e, data))))
  handle('sale:updateOrder',   (e, id, data)      => access.saleFor(me(e), sales.updateOrder(mySale(e, id), data)))
  handle('sale:complete',      (e, id, data)      => access.saleFor(me(e), sales.complete(mySale(e, id), inMySession(e, data))))
  handle('sale:getAll',        (e, filters)       => sales.getAll(filters, access.salesViewer(me(e))))
  handle('sale:getById',       (e, id)            => access.saleFor(me(e), sales.getById(mySale(e, id))))
  handle('sale:cancel',        (e, id, reason)     => access.saleFor(me(e), sales.cancel(mySale(e, id), reason, me(e).id)))
  handle('sale:countPending',  (e)                => sales.countPending(access.salesViewer(me(e))))

  // Customers / Crédito
  handle('customers:getAll',    ()           => customers.getAll())
  handle('customers:create',    (e, data)    => customers.create({
    ...access.customerData(me(e), data), ...(me(e).role === 'admin' ? {} : { credit_allowed: false }),
  }))
  handle('customers:update',    (e, id, data)=> customers.update(id, access.customerData(me(e), data)))
  handle('customers:delete',    (_, id)      => customers.remove(id))
  handle('customers:addPayment',(e, data)    => {
    const user = me(e)
    access.requireOwnSession(user, data?.cash_session_id)
    return customers.addPayment({ ...data, created_by: user.id })
  })
  handle('customers:statement', (_, id)      => customers.getStatement(id))

  // Purchases / Inventory
  // El encargado captura cantidades, nunca costos, y tampoco los ve.
  const hideCosts = ({ total_cost_cents, items, ...p }) => ({ ...p, items: items.map(({ cost_cents, ...i }) => i) })
  handle('purchase:register',  (e, data)    => {
    const user = me(e)
    if (user.role === 'admin') return purchases.register({ ...data, created_by: user.id })
    const items = (data?.items || []).map(({ product_id, quantity }) => ({ product_id, quantity }))
    return hideCosts(purchases.register({ ...data, items, created_by: user.id }))
  })
  handle('purchase:getAll',    (e, filters) => {
    const list = purchases.getAll(filters)
    return me(e).role === 'admin' ? list : list.map(hideCosts)
  })

  // Los costos son solo del dueño.
  handle('inventory:getStock',     (e)          => me(e).role === 'admin' ? inventory.getStock()
    : inventory.getStock().map(({ cost_cents, cost_value_cents, ...p }) => p))
  handle('inventory:getAlerts',    ()           => inventory.getAlerts())
  handle('inventory:getMovements', (_, filters) => inventory.getMovements(filters))
  handle('inventory:adjust',       (e, data)    => inventory.adjust({ ...data, user_id: me(e).id }))
  handle('inventory:waste',        (e, data)    => inventory.registerWaste({ ...data, user_id: me(e).id }))

  // Cajas y sesiones
  handle('registers:getAll',   ()            => registers.getAll())
  handle('registers:create',   admin((_, data)     => registers.create(data)))
  handle('registers:update',   admin((_, id, data) => registers.update(id, data)))

  handle('cash:open',          (e, data)    => cash.open({ ...data, user_id: me(e).id }, { authenticated: true }))
  // Al cerrar caja la sucursal manda su foto a la matriz (si está configurado).
  handle('cash:close',         (e, data)    => {
    const user = me(e)
    access.requireOwnSession(user, data?.session_id)
    const r = cash.close({ ...data, user_id: user.id })
    branchSync.pushSoon()
    return r
  })
  handle('cash:getActive',     ()           => cash.getActive())
  handle('cash:getOpen',       (e)          => cash.getOpen().filter(s => me(e).role === 'admin' || s.user_id === me(e).id))
  handle('cash:getById',       (e, id)      => { access.requireOwnSession(me(e), id); return cash.getById(id) })
  handle('cash:getAll',        (e, filters) => cash.getAll(me(e).role === 'admin' ? filters : { ...filters, user_id: me(e).id }))
  handle('cash:summary',       (e, id)      => { access.requireOwnSession(me(e), id); return cash.summary(id) })

  // Reports
  handle('reports:daily',      (_, date)        => reports.daily(date))
  handle('reports:range',      (_, from, to)    => reports.range(from, to))

  // Settings
  handle('settings:get',    ()        => settings.publicGet()) // sin claves de sucursales
  handle('settings:save',   admin((_, data) => { const r = settings.save(data); restartTablaServer(); return r }))
  handle('settings:backup', async () => {
    const { dialog } = require('electron')
    const { getDB }  = require('./db/database')
    const { localDate } = require('./services/helpers')
    const { filePath, canceled } = await dialog.showSaveDialog({
      defaultPath: `meetware-backup-${localDate()}.db`,
      filters: [{ name: 'Base de datos', extensions: ['db'] }],
    })
    if (canceled || !filePath) return { ok: false }
    await getDB().backup(filePath)
    return { ok: true, path: filePath }
  })

  // Users
  handle('users:getAll',    ()             => users.getAll())
  handle('users:create',    admin((_, data)      => users.create(data)))
  handle('users:update',    admin((_, id, data)  => users.update(id, data)))
  handle('users:changePin', admin((_, id, pin)   => users.changePin(id, pin)))

  // Listas de precios
  const priceLists = require('./services/priceLists')
  handle('priceLists:getAll', (_, opts)     => priceLists.getAll(opts))
  handle('priceLists:create', admin((_, data)     => priceLists.create(data)))
  handle('priceLists:update', admin((_, id, data) => priceLists.update(id, data)))

  // Importar catálogo de Microsip. La ruta la elige el usuario en el diálogo y se queda
  // en el proceso principal: el renderer no puede pedir leer archivos arbitrarios.
  const microsip = require('./services/microsipImport')
  let microsipFile = null
  handle('import:pickMicrosip', admin(async () => {
    if (process.env.MEETWARE_E2E_IMPORT_FILE) { // solo pruebas E2E (no hay diálogo nativo que manejar)
      microsipFile = process.env.MEETWARE_E2E_IMPORT_FILE
      return { name: path.basename(microsipFile) }
    }
    const { dialog } = require('electron')
    const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
      title: 'Base de Microsip',
      filters: [{ name: 'Base Firebird de Microsip', extensions: ['fdb', 'FDB'] }],
      properties: ['openFile'],
    })
    if (canceled || !filePaths[0]) return null
    microsipFile = filePaths[0]
    return { name: path.basename(microsipFile) }
  }))
  handle('import:microsipPreview', admin(() => {
    if (!microsipFile) throw new Error('Primero elige el archivo de Microsip')
    return microsip.preview(microsipFile)
  }))
  handle('import:microsipApply', admin((_, options) => {
    if (!microsipFile) throw new Error('Primero elige el archivo de Microsip')
    return microsip.apply(microsipFile, options)
  }))

  // Entrada: persona → PIN → qué va a abrir
  handle('auth:users',   ()  => users.getActive())
  handle('auth:current', (e) => me(e))
  handle('auth:login',   (e, userId, pin) => {
    const user = logins.login(e.sender.id, userId, pin)
    adminSessions.lock(e.sender.id)
    if (user.role === 'admin') adminSessions.grant(e.sender.id, user)
    return user
  })
  handle('auth:logout',  (e) => {
    logins.logout(e.sender.id)
    adminSessions.lock(e.sender.id)
    return null
  })
  handle('auth:places',  (e) => access.places(me(e)))
  handle('auth:openTabla', (e, stationId) => {
    const url = localTablaUrl()
    if (!tabla.server || !url) throw new Error(tabla.error || 'Las tablas están apagadas. El dueño las activa en Configuración → Tablas.')
    return `${url}#t=${tabla.server.openFor(me(e), stationId)}`
  })

  // Administrador: desbloqueo por ventana con PIN (precios, catálogo, configuración)
  handle('auth:unlockAdmin', (e, pin) => adminSessions.unlock(e.sender.id, pin))
  handle('auth:lockAdmin',   (e)      => { adminSessions.lock(e.sender.id); return null })
  handle('auth:adminStatus', (e)      => adminSessions.status(e.sender.id))

  // Tablas de carniceros
  const stations = require('./services/stations')
  handle('stations:getAll', (_, opts)     => stations.getAll(opts))
  handle('stations:create', admin((_, data)     => stations.create(data)))
  handle('stations:update', admin((_, id, data) => stations.update(id, data)))
  handle('sale:getQueue',   (e, registerId) => { access.requireRegister(me(e), registerId); return sales.getQueue(registerId) })
  handle('tablas:info',     () => tablaInfo())
  handle('tablas:openWindow', () => openTablaWindow())

  // Sucursales: esta caja manda su foto al relevo; la matriz ve las de todas (solo admin).
  handle('sync:status',       ()             => branchSync.getStatus())
  handle('sync:configure',    admin((_, data) => branchSync.configure(data)))
  handle('sync:pushNow',      ()             => branchSync.push())
  handle('sync:testBranch',   admin(()        => branchSync.testBranch()))
  handle('sync:branches',     admin(()        => branchSync.listBranches()))
  handle('sync:createBranch', admin((_, name) => branchSync.createBranch(name)))
  handle('sync:rotateKey',    admin((_, id)   => branchSync.rotateKey(id)))
  handle('sync:removeBranch', admin((_, id)   => branchSync.removeBranch(id)))

  // Hora del sistema operativo (ver helpers.js: el reloj de Electron 22 se adelanta en México)
  handle('app:now', () => require('./services/helpers').localDateTime())

  // Impresión de tickets
  handle('print:html',      (_, html, registerId) => printer.printHtml(html, { deviceName: registers.printerFor(registerId) }))
  handle('print:order',     (e, id)    => reprintOrder(mySale(e, id)))
  handle('print:comanda',   (e, id)    => printComanda(mySale(e, id), { allowDialog: true }))
  handle('print:printers',  ()         => printer.getPrinters(mainWindow))
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1280,
    minHeight: 800,
    title: 'Meetware',
    backgroundColor: '#1A1A1A',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  setupDB()
  registerIPC()
  const queue = require('./services/printQueue')
  queue.recover()
  printQueue = queue.createPrintQueue({ print: (id) => printOrder(id) })
  printQueue.run().catch(() => {})
  restartTablaServer()
  require('./services/branchSync').startSchedule() // cada 5 min, si esta caja envía a la matriz
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
