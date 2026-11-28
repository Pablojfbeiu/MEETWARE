const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { initDB } = require('./db/database')
const { runMigrations } = require('./db/migrate')

// MEETWARE_LOAD_DIST=1 carga el build de dist/ sin empaquetar (pruebas E2E).
const isDev = !app.isPackaged && !process.env.MEETWARE_LOAD_DIST

let mainWindow = null

// Solo el administrador cambia precios, catálogo y configuración: se desbloquea por ventana con PIN.
const { AdminSessions } = require('./services/auth')
const adminSessions = new AdminSessions()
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
  const deviceName = String(settings.comanda_printer || settings.printer_name || '').trim()
  if (!deviceName && !allowDialog) {
    throw new Error('No hay impresora para comandas. Elígela en la caja: Configuración → Impresora.')
  }
  const sale = sales.getById(saleId)
  const now = localDateTime()
  const html = comandaHtml(sale, settings, {
    today: now.slice(0, 10), tomorrow: localDateTime('+1 day').slice(0, 10), printedAt: now,
  })
  const result = await require('./services/printer').printHtml(html, { deviceName })
  if (result.ok) sales.markComandaPrinted(saleId)
  return result
}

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
  const srv = createTablaServer({ staticDir: path.join(__dirname, '../dist'), printComanda: (id) => printComanda(id) })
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

  // Products / Catalog
  ipcMain.handle('products:getAll',    (_, opts)     => products.getAll(opts))
  ipcMain.handle('products:create',    admin((_, data)    => products.create(data)))
  ipcMain.handle('products:update',    admin((_, id, data)=> products.update(id, data)))
  ipcMain.handle('products:delete',    admin((_, id)      => products.remove(id)))

  // Sales / Órdenes
  ipcMain.handle('sale:register',      (_, data)          => sales.register(data))
  ipcMain.handle('sale:createOrder',   (_, data)          => sales.createOrder(data))
  ipcMain.handle('sale:updateOrder',   (_, id, data)      => sales.updateOrder(id, data))
  ipcMain.handle('sale:complete',      (_, id, data)      => sales.complete(id, data))
  ipcMain.handle('sale:getAll',        (_, filters)       => sales.getAll(filters))
  ipcMain.handle('sale:getById',       (_, id)            => sales.getById(id))
  ipcMain.handle('sale:cancel',        (_, id, reason, userId) => sales.cancel(id, reason, userId))
  ipcMain.handle('sale:countPending',  ()                 => sales.countPending())

  // Customers / Crédito
  ipcMain.handle('customers:getAll',    ()           => customers.getAll())
  ipcMain.handle('customers:create',    (_, data)    => customers.create(data))
  ipcMain.handle('customers:update',    (_, id, data)=> customers.update(id, data))
  ipcMain.handle('customers:delete',    (_, id)      => customers.remove(id))
  ipcMain.handle('customers:addPayment',(_, data)    => customers.addPayment(data))
  ipcMain.handle('customers:statement', (_, id)      => customers.getStatement(id))

  // Purchases / Inventory
  ipcMain.handle('purchase:register',  (_, data)    => purchases.register(data))
  ipcMain.handle('purchase:getAll',    (_, filters) => purchases.getAll(filters))

  ipcMain.handle('inventory:getStock',     ()           => inventory.getStock())
  ipcMain.handle('inventory:getAlerts',    ()           => inventory.getAlerts())
  ipcMain.handle('inventory:getMovements', (_, filters) => inventory.getMovements(filters))
  ipcMain.handle('inventory:adjust',       (_, data)    => inventory.adjust(data))
  ipcMain.handle('inventory:waste',        (_, data)    => inventory.registerWaste(data))
  ipcMain.handle('inventory:suggestYield', (_, type)    => inventory.suggestYield(type))

  // Cajas y sesiones
  ipcMain.handle('registers:getAll',   ()            => registers.getAll())
  ipcMain.handle('registers:create',   admin((_, data)     => registers.create(data)))
  ipcMain.handle('registers:update',   admin((_, id, data) => registers.update(id, data)))

  ipcMain.handle('cash:open',          (_, data)    => cash.open(data))
  ipcMain.handle('cash:close',         (_, data)    => cash.close(data))
  ipcMain.handle('cash:getActive',     ()           => cash.getActive())
  ipcMain.handle('cash:getOpen',       ()           => cash.getOpen())
  ipcMain.handle('cash:getById',       (_, id)      => cash.getById(id))
  ipcMain.handle('cash:getAll',        (_, filters) => cash.getAll(filters))
  ipcMain.handle('cash:summary',       (_, id)      => cash.summary(id))

  // Reports
  ipcMain.handle('reports:daily',      (_, date)        => reports.daily(date))
  ipcMain.handle('reports:range',      (_, from, to)    => reports.range(from, to))

  // Settings
  ipcMain.handle('settings:get',    ()        => settings.get())
  ipcMain.handle('settings:save',   admin((_, data) => { const r = settings.save(data); restartTablaServer(); return r }))
  ipcMain.handle('settings:backup', async () => {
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
  ipcMain.handle('users:getAll',    ()             => users.getAll())
  ipcMain.handle('users:create',    admin((_, data)      => users.create(data)))
  ipcMain.handle('users:update',    admin((_, id, data)  => users.update(id, data)))
  ipcMain.handle('users:changePin', admin((_, id, pin)   => users.changePin(id, pin)))

  // Listas de precios
  const priceLists = require('./services/priceLists')
  ipcMain.handle('priceLists:getAll', (_, opts)     => priceLists.getAll(opts))
  ipcMain.handle('priceLists:create', admin((_, data)     => priceLists.create(data)))
  ipcMain.handle('priceLists:update', admin((_, id, data) => priceLists.update(id, data)))

  // Importar catálogo de Microsip. La ruta la elige el usuario en el diálogo y se queda
  // en el proceso principal: el renderer no puede pedir leer archivos arbitrarios.
  const microsip = require('./services/microsipImport')
  let microsipFile = null
  ipcMain.handle('import:pickMicrosip', admin(async () => {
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
  ipcMain.handle('import:microsipPreview', admin(() => {
    if (!microsipFile) throw new Error('Primero elige el archivo de Microsip')
    return microsip.preview(microsipFile)
  }))
  ipcMain.handle('import:microsipApply', admin((_, options) => {
    if (!microsipFile) throw new Error('Primero elige el archivo de Microsip')
    return microsip.apply(microsipFile, options)
  }))

  // Administrador: desbloqueo por ventana con PIN (precios, catálogo, configuración)
  ipcMain.handle('auth:unlockAdmin', (e, pin) => adminSessions.unlock(e.sender.id, pin))
  ipcMain.handle('auth:lockAdmin',   (e)      => { adminSessions.lock(e.sender.id); return null })
  ipcMain.handle('auth:adminStatus', (e)      => adminSessions.status(e.sender.id))

  // Tablas de carniceros
  const stations = require('./services/stations')
  ipcMain.handle('stations:getAll', (_, opts)     => stations.getAll(opts))
  ipcMain.handle('stations:create', admin((_, data)     => stations.create(data)))
  ipcMain.handle('stations:update', admin((_, id, data) => stations.update(id, data)))
  ipcMain.handle('sale:getQueue',   (_, registerId) => sales.getQueue(registerId))
  ipcMain.handle('tablas:info',     () => tablaInfo())
  ipcMain.handle('tablas:openWindow', () => openTablaWindow())

  // Hora del sistema operativo (ver helpers.js: el reloj de Electron 22 se adelanta en México)
  ipcMain.handle('app:now', () => require('./services/helpers').localDateTime())

  // Impresión de tickets
  ipcMain.handle('print:html',      (_, html)  => printer.printHtml(html, { deviceName: settings.get().printer_name }))
  ipcMain.handle('print:comanda',   (_, id)    => printComanda(id, { allowDialog: true }))
  ipcMain.handle('print:printers',  ()         => printer.getPrinters(mainWindow))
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
  restartTablaServer()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
