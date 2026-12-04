const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { initDB } = require('./db/database')
const { runMigrations } = require('./db/migrate')

// MEETWARE_LOAD_DIST=1 carga el build de dist/ sin empaquetar (pruebas E2E).
const isDev = !app.isPackaged && !process.env.MEETWARE_LOAD_DIST

// Pruebas con la caja real abierta: perfil propio (localStorage, caché) para no compartir el suyo.
if (process.env.MEETWARE_USER_DATA) app.setPath('userData', process.env.MEETWARE_USER_DATA)

let mainWindow = null
const { version } = require('../package.json')

// Terminal: esta computadora usa la base de la principal por la red (electron/net/terminalClient.js).
const terminalClient = require('./net/terminalClient')
let terminal = null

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

// ─── Impresión ───────────────────────────────────────────────────────
// Lo que se imprime se arma aquí (con la base) y se imprime en la computadora de la caja:
// en esta misma si es la principal, o en la terminal que tiene la impresora (print_jobs).
// Desde una tablet no hay diálogo que contestar: sin impresora configurada se avisa; desde la caja
// (allowDialog) se abre el diálogo del sistema.
function printDate() {
  const { localDateTime } = require('./services/helpers')
  const now = localDateTime()
  return { today: now.slice(0, 10), tomorrow: localDateTime('+1 day').slice(0, 10), printedAt: now }
}

// Comanda de preparación (sin precios): impresora de comandas o la de su caja.
function renderComanda(saleId, { allowDialog = false } = {}) {
  const settings = require('./services/settingsService').get()
  const sale = require('./services/sales').getById(saleId)
  const deviceName = String(settings.comanda_printer || '').trim() || require('./services/registers').printerFor(sale.register_id)
  if (!deviceName && !allowDialog) {
    throw new Error('No hay impresora para comandas. El dueño la elige en Configuración → Cajas.')
  }
  return { html: require('./services/comanda').comandaHtml(sale, settings, printDate()), deviceName }
}

// Orden de una tabla (con precios): impresora de su caja.
function renderOrder(saleId, { allowDialog = false } = {}) {
  const sale = require('./services/sales').getById(saleId)
  const deviceName = require('./services/registers').printerFor(sale.register_id)
  if (!deviceName && !allowDialog) {
    throw new Error(`${sale.register_name} no tiene impresora. El dueño la elige en Configuración → Cajas.`)
  }
  const html = require('./services/comanda').comandaHtml(sale, require('./services/settingsService').get(), { ...printDate(), prices: true })
  return { html, deviceName }
}

const renderJob = (job) => (job.kind === 'comanda' ? renderComanda(job.sale_id) : renderOrder(job.sale_id))

async function printHere({ html, deviceName }) {
  return require('./services/printer').printHtml(html, { deviceName })
}

// Comanda pedida desde la caja o la tabla de preparación. Si su caja imprime en otra computadora,
// se manda a la fila y sale allá.
async function printComanda(saleId, { allowDialog = false } = {}) {
  const sales = require('./services/sales')
  const sale = sales.getById(saleId)
  const where = require('./db/database').getDB().prepare('SELECT print_terminal_id FROM registers WHERE id = ?').get(sale.register_id)
  if (!allowDialog && where?.print_terminal_id) {
    require('./services/printQueue').enqueueComanda(saleId, sale.register_id)
    return { ok: true, queued: true }
  }
  const result = await printHere(renderComanda(saleId, { allowDialog }))
  if (result.ok) sales.markComandaPrinted(saleId)
  return result
}

async function reprintOrder(saleId) {
  const queue = require('./services/printQueue')
  const job = queue.startManual(saleId)
  try {
    const r = await printHere(renderOrder(saleId, { allowDialog: true }))
    queue.finish(job, r.ok ? null : 'No se imprimió')
    return r
  } catch (err) {
    queue.finish(job, err.message)
    throw err
  }
}

let printQueue = null

// ─── Servidor de tablas (red local) ──────────────────────────────────
// El mismo servidor atiende las tablas (si están activas) y las otras computadoras (si lan_enabled).
const tabla = { server: null, port: null, error: null, tablas: false, lan: false, discovery: null }

const principalInfo = () => {
  const s = require('./services/settingsService').get()
  return { id: s.lan_id, name: s.business_name || 'Meetware', version }
}

async function startTablaServer() {
  if (tabla.server) { await tabla.server.close(); tabla.server = null }
  if (tabla.discovery) { await tabla.discovery.close(); tabla.discovery = null }
  tabla.port = null
  tabla.error = null
  const settings = require('./services/settingsService').get()
  tabla.tablas = settings.tablas_enabled === '1'
  tabla.lan = settings.lan_enabled === '1'
  if (!tabla.tablas && !tabla.lan) return
  const port = process.env.MEETWARE_TABLAS_PORT !== undefined
    ? Number(process.env.MEETWARE_TABLAS_PORT)
    : Number(settings.tablas_port) || 4500
  const { createTablaServer } = require('./server/tablaServer')
  const { createTerminalRoutes } = require('./server/terminalApi')
  const extraRoutes = tabla.lan ? createTerminalRoutes({
    dispatch: dispatchRemote, renderJob, principalInfo,
    onJobDone: (job) => { if (job.kind === 'comanda') require('./services/sales').markComandaPrinted(job.sale_id) },
    onHello: (t, boot) => forgetTerminal(t.id, boot),
  }) : {}
  const srv = createTablaServer({ staticDir: path.join(__dirname, '../dist'), printComanda: (id) => printComanda(id),
    onOrder: () => printQueue?.run().catch(() => {}), tablas: tabla.tablas, extraRoutes,
  })
  try {
    tabla.port = await srv.listen(port)
    tabla.server = srv
  } catch (err) {
    tabla.error = err.code === 'EADDRINUSE' ? `El puerto ${port} ya está ocupado por otro programa` : err.message
    return
  }
  if (tabla.lan && !process.env.MEETWARE_NO_DISCOVERY) {
    const { createResponder } = require('./server/discovery')
    const responder = createResponder({ info: () => ({ ...principalInfo(), port: tabla.port }) })
    if (!(await responder.start())) tabla.discovery = responder // si el puerto UDP no se pudo usar, se escribe la dirección a mano
  }
}

// Una terminal arrancó de nuevo (boot distinto) o se quitó: sus ventanas anteriores ya no tienen sesión.
function forgetTerminal(terminalId, keepBoot = null) {
  const prefix = `t${terminalId}:`
  const test = (k) => k.startsWith(prefix) && (keepBoot === null || !k.startsWith(`${prefix}${keepBoot}:`))
  logins.forget(test)
  adminSessions.forget(test)
}

const restartTablaServer = () => startTablaServer().catch(err => { tabla.error = err.message })

const localTablaUrl = () =>
  isDev ? 'http://localhost:5173/tabla.html' : tabla.port && tabla.tablas ? `http://localhost:${tabla.port}/tabla.html` : null

function tablaInfo() {
  const { lanUrls } = require('./server/tablaServer')
  const running = !!tabla.server && tabla.tablas
  return { running, port: running ? tabla.port : null, error: tabla.error, urls: running ? lanUrls(tabla.port) : [], local: running ? localTablaUrl() : null }
}

// Tabla en esta misma computadora (segundo monitor). Sin preload: no tiene acceso a la API de caja.
function openTablaWindow(url = localTablaUrl()) {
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

// Canales de la pantalla → función. La principal los atiende para sus ventanas y para las de las terminales.
const handlers = new Map()

// Lo que depende de esta computadora (diálogos, archivos, ventanas, impresoras) no se atiende para otra.
const LOCAL_ONLY = new Set([
  'settings:backup', 'import:pickMicrosip', 'import:microsipPreview', 'import:microsipApply',
  'tablas:openWindow', 'print:printers', 'print:html', 'print:order', 'print:comanda',
  'net:discover', 'net:connect', 'fixedUse:get', 'fixedUse:set', 'fixedUse:clear',
])

// Llamada de una ventana de una terminal: se atiende como si fuera una ventana de aquí, con su propia llave.
async function dispatchRemote(channel, args, key) {
  const fn = handlers.get(channel)
  if (!fn) throw new Error('Esta computadora principal no tiene esa función. Actualiza Meetware en las dos.')
  if (LOCAL_ONLY.has(channel)) throw new Error('Esto se hace en la computadora principal')
  return fn({ sender: { id: key } }, ...args)
}

function registerIPC() {
  const access = require('./services/access')
  // Toda llamada pasa por los permisos del puesto (services/access.js).
  const handle = (channel, fn) => handlers.set(channel, (event, ...args) => {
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
  // Los carniceros entran en las tablas, no en la app (SCRUM-44).
  handle('auth:users',   ()  => users.getActive().filter(u => !require('./services/roles').isButcher(u.role)))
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
    if (!tabla.server || !tabla.tablas || !url) throw new Error(tabla.error || 'Las tablas están apagadas. El dueño las activa en Configuración → Tablas.')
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

  // Impresión desde una terminal: la principal arma el ticket y la terminal lo imprime en su impresora.
  handle('print:target',      (_, registerId) => registers.printerFor(registerId))
  handle('print:orderJob',    (e, id) => {
    const queue = require('./services/printQueue')
    const job = queue.startManual(mySale(e, id))
    try { return { job_id: job, ...renderOrder(id, { allowDialog: true }) } } catch (err) { queue.finish(job, err.message); throw err }
  })
  handle('print:orderDone',   (e, jobId, error) => {
    const job = require('./db/database').getDB()
      .prepare("SELECT id, sale_id FROM print_jobs WHERE id = ? AND kind = 'orden' AND status = 'imprimiendo' AND terminal_id IS NULL").get(Number(jobId))
    if (!job) return null
    mySale(e, job.sale_id) // solo quien puede ver esa orden
    require('./services/printQueue').finish(job.id, error ? String(error).slice(0, 300) : null)
    return null
  })
  handle('print:comandaJob',  (e, id) => renderComanda(mySale(e, id), { allowDialog: true }))
  handle('print:comandaDone', (e, id) => { sales.markComandaPrinted(mySale(e, id)); return null })

  // Otras computadoras de la sucursal (Configuración → Computadoras)
  const terminals = require('./services/terminals')
  handle('net:status',        () => ({
    mode: 'principal', enabled: tabla.lan, port: tabla.lan ? tabla.port : null, error: tabla.lan ? tabla.error : null,
    addresses: tabla.lan && tabla.port ? require('./server/tablaServer').lanUrls(tabla.port).map(u => new URL(u).hostname) : [],
    discovery: !!tabla.discovery, version,
  }))
  handle('net:terminals',     admin(() => terminals.getAll()))
  handle('net:startPairing',  admin(async () => {
    if (settings.get().lan_enabled !== '1') { settings.save({ lan_enabled: '1' }); await startTablaServer() }
    if (!tabla.server) throw new Error(tabla.error || 'No se pudo abrir la conexión en la red')
    return terminals.startPairing()
  }))
  handle('net:cancelPairing', admin(() => { terminals.cancelPairing(); return null }))
  handle('net:renameTerminal', admin((_, id, name) => { terminals.rename(id, name); return terminals.getAll() }))
  handle('net:revokeTerminal', admin((_, id) => { terminals.revoke(id); forgetTerminal(id); return terminals.getAll() }))
  handle('net:printers',      admin((_, terminalId) => (terminalId ? terminals.printersOf(terminalId) : printer.getPrinters(mainWindow))))
  handle('net:discover',      admin(() => require('./server/discovery').discover()))
  // Convertir esta computadora en terminal de otra principal. Sus datos se quedan en el disco, sin usarse.
  handle('net:connect',       admin(async (_, data) => {
    const open = require('./db/database').getDB().prepare("SELECT COUNT(*) AS n FROM cash_sessions WHERE status = 'open'").get().n
    if (open) throw new Error('Hay cajas abiertas en esta computadora. Haz su corte antes de conectarla a otra.')
    if (terminals.isOwnCode(data?.code)) throw new Error('Ese código lo está mostrando esta misma computadora')
    const cfg = await terminalClient.pairWith(data || {})
    if (cfg.principal_id && cfg.principal_id === settings.get().lan_id) throw new Error('Esa es esta misma computadora')
    terminalClient.saveConfig(app.getPath('userData'), cfg)
    restartApp()
    return { ok: true }
  }))

  // PIN del dueño sin haber entrado (para quitar el uso fijo de una computadora). Pocos intentos para todas.
  handle('auth:checkAdminPin', (_, pin) => checkAdminPin(pin))

  // Uso fijo de esta computadora (tabla o caja). Solo para sus propias ventanas: LOCAL_ONLY.
  handle('fixedUse:get',   () => fixedUseInfo(localTablaUrl()))
  // Al ponerlo, el dueño sale: la ventana empieza en la entrada de su uso fijo.
  handle('fixedUse:set',   admin((e, data) => {
    const fixed = setFixedUse(data, { stations: require('./services/stations').getAll(), registers: require('./services/registers').getAll() })
    logins.logout(e.sender.id)
    adminSessions.lock(e.sender.id)
    return fixed
  }))
  handle('fixedUse:clear', (_, pin) => { checkAdminPin(pin); return setFixedUse(null) })
}

// ─── Uso fijo de esta computadora ─────────────────────────────────────
const fixedUse = require('./services/fixedUse')
// En pruebas (MEETWARE_DB_PATH) junto a la base de prueba, para no tocar la configuración real.
const dataDir = () => (process.env.MEETWARE_DB_PATH ? path.dirname(process.env.MEETWARE_DB_PATH) : app.getPath('userData'))

function fixedUseInfo(tablaUrl) {
  const fixed = fixedUse.load(dataDir())
  if (!fixed) return null
  const url = fixed.use === 'tabla' && tablaUrl ? `${tablaUrl}#fijo=${fixed.station.id}` : null
  return { ...fixed, roles: fixedUse.roles(fixed), url }
}

// data null = uso normal. Al cambiar, la ventana pasa a pantalla completa (tabla) o normal.
function setFixedUse(data, lists) {
  const dir = dataDir()
  const fixed = data ? fixedUse.save(dir, fixedUse.build(data, lists)) : (fixedUse.clear(dir), null)
  if (app.isPackaged && process.platform !== 'linux') app.setLoginItemSettings({ openAtLogin: !!fixed?.open_at_login })
  applyFixedWindow(fixed)
  return fixed
}

function applyFixedWindow(fixed = fixedUse.load(dataDir())) {
  if (!mainWindow) return
  mainWindow.setFullScreen(fixed?.use === 'tabla')
  if (fixed?.use === 'caja') mainWindow.maximize()
}

const adminPinFails = { count: 0, until: 0 }
function checkAdminPin(pin) {
  if (adminPinFails.until > Date.now()) throw new Error('Demasiados intentos. Espera un minuto.')
  try {
    require('./services/auth').verifyAdminPin(pin)
  } catch (err) {
    if (++adminPinFails.count >= 5) Object.assign(adminPinFails, { count: 0, until: Date.now() + 60000 })
    throw err
  }
  adminPinFails.count = 0
  return { ok: true }
}

// En la principal: cada canal se atiende aquí.
function serveIPC() {
  for (const [channel, fn] of handlers) ipcMain.handle(channel, fn)
}

// En una terminal: cada canal se manda a la principal, salvo lo que depende de esta computadora.
function serveTerminalIPC() {
  const printer = require('./services/printer')
  const remote = (e, channel, ...args) => terminal.call(channel, args, e.sender.id)
  const toPrincipal = (url) => url && url.replace(/^http:\/\/localhost:\d+/, terminal.baseUrl())
  const onPrincipal = (what) => () => { throw new Error(`${what} se hace en la computadora principal (${terminal.config().principal_name || terminal.config().host})`) }

  const local = {
    'print:printers': () => printer.getPrinters(mainWindow),
    'print:html': async (e, html, registerId) =>
      printer.printHtml(html, { deviceName: await remote(e, 'print:target', registerId) }),
    'print:order': async (e, saleId) => {
      const job = await remote(e, 'print:orderJob', saleId)
      try {
        const r = await printer.printHtml(job.html, { deviceName: job.deviceName })
        await remote(e, 'print:orderDone', job.job_id, r.ok ? null : 'No se imprimió')
        return r
      } catch (err) {
        await remote(e, 'print:orderDone', job.job_id, err.message).catch(() => {})
        throw err
      }
    },
    'print:comanda': async (e, saleId) => {
      const job = await remote(e, 'print:comandaJob', saleId)
      const r = await printer.printHtml(job.html, { deviceName: job.deviceName })
      if (r.ok) await remote(e, 'print:comandaDone', saleId)
      return r
    },
    'settings:backup': onPrincipal('El respaldo'),
    'import:pickMicrosip': onPrincipal('La importación de Microsip'),
    'import:microsipPreview': onPrincipal('La importación de Microsip'),
    'import:microsipApply': onPrincipal('La importación de Microsip'),
    'auth:openTabla': async (e, stationId) => toPrincipal(await remote(e, 'auth:openTabla', stationId)),
    'tablas:info': async (e) => {
      const info = await remote(e, 'tablas:info')
      return { ...info, local: toPrincipal(info.local) }
    },
    'tablas:openWindow': async (e) => {
      const info = await remote(e, 'tablas:info')
      return openTablaWindow(toPrincipal(info.local))
    },
    // Configuración → Computadoras en la terminal
    'net:status': () => terminal.status(),
    'net:discover': () => require('./server/discovery').discover(),
    'net:setAddress': (_, data) => terminal.setAddress(data || {}),
    'net:disconnect': (_, pin) => disconnectTerminal(pin),
    // Uso fijo: se guarda en esta computadora; las tablas y cajas, y el PIN del dueño, los da la principal.
    'fixedUse:get': () => fixedUseInfo(`${terminal.baseUrl()}/tabla.html`), // antes de entrar: sin preguntar a la principal
    'fixedUse:set': async (e, data) => {
      if (!(await remote(e, 'auth:adminStatus'))) throw new Error('Solo el administrador puede hacer esto. Desbloquea con el PIN de administrador.')
      const [stations, registers] = await Promise.all([remote(e, 'stations:getAll'), remote(e, 'registers:getAll')])
      const fixed = setFixedUse(data, { stations, registers })
      await remote(e, 'auth:logout')
      return fixed
    },
    'fixedUse:clear': async (e, pin) => { await remote(e, 'auth:checkAdminPin', pin); return setFixedUse(null) },
  }

  for (const channel of new Set([...handlers.keys(), ...Object.keys(local)])) {
    ipcMain.handle(channel, (e, ...args) => (local[channel] ? local[channel](e, ...args) : remote(e, channel, ...args)))
  }
}

// Se reinicia para arrancar en el otro modo (en pruebas solo se cierra: MEETWARE_NO_RELAUNCH).
function restartApp() {
  setTimeout(() => {
    if (!process.env.MEETWARE_NO_RELAUNCH) app.relaunch()
    app.exit(0)
  }, 300)
}

// Dejar de usar la principal: se pide el PIN de administrador de esta computadora (su propia base).
const disconnectFails = { count: 0, until: 0 }

async function disconnectTerminal(pin) {
  if (disconnectFails.until > Date.now()) throw new Error('Demasiados intentos. Espera un minuto.')
  setupDB()
  try {
    require('./services/auth').verifyAdminPin(pin)
  } catch (err) {
    if (++disconnectFails.count >= 5) Object.assign(disconnectFails, { count: 0, until: Date.now() + 60000 })
    throw err
  }
  terminal.stop()
  terminalClient.removeConfig(app.getPath('userData'))
  restartApp()
  return { ok: true }
}

function startTerminal() {
  const printer = require('./services/printer')
  terminal = terminalClient.createTerminalClient({
    dir: app.getPath('userData'), version,
    getPrinters: () => (mainWindow ? printer.getPrinters(mainWindow) : []),
    printHtml: (html, opts) => printer.printHtml(html, opts),
    onStatus: (status) => mainWindow?.webContents.send('net:status', status),
  })
  serveTerminalIPC()
  terminal.start()
}

function startPrincipal() {
  setupDB()
  serveIPC()
  const queue = require('./services/printQueue')
  queue.recover()
  printQueue = queue.createPrintQueue({ print: (job) => printHere(renderJob(job)).then(r => {
    if (r.ok && job.kind === 'comanda') require('./services/sales').markComandaPrinted(job.sale_id)
    return r
  }) })
  printQueue.run().catch(() => {})
  restartTablaServer()
  require('./services/branchSync').startSchedule() // cada 5 min, si esta caja envía a la matriz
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

  // La tabla va en un iframe: solo se permite cargarla de esta computadora o de su principal.
  mainWindow.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, done) => {
    if (details.resourceType !== 'subFrame') return done({})
    let origin = ''
    try { origin = new URL(details.url).origin } catch {}
    const allowed = /^http:\/\/localhost(:\d+)?$/.test(origin) || (terminal && origin === terminal.baseUrl())
    done({ cancel: !allowed })
  })

  applyFixedWindow()

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(() => {
  registerIPC()
  // terminal.json existe → esta computadora usa la base de otra (MEETWARE_DB_PATH en pruebas la ignora).
  if (!process.env.MEETWARE_DB_PATH && terminalClient.loadConfig(app.getPath('userData'))) startTerminal()
  else startPrincipal()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
