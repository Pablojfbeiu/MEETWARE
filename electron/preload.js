const { contextBridge, ipcRenderer } = require('electron')

// Electron envuelve los errores como "Error invoking remote method 'x': Error: mensaje".
// Al cajero solo se le muestra "mensaje".
async function invoke(channel, ...args) {
  try {
    return await ipcRenderer.invoke(channel, ...args)
  } catch (err) {
    const msg = String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    throw new Error(msg)
  }
}

contextBridge.exposeInMainWorld('electronAPI', {
  // Products / Catalog
  getProducts:    (opts)       => invoke('products:getAll', opts),
  createProduct:  (data)       => invoke('products:create', data),
  updateProduct:  (id, data)   => invoke('products:update', id, data),
  deleteProduct:  (id)         => invoke('products:delete', id),

  // Sales / Órdenes
  registerSale:   (data)       => invoke('sale:register', data),
  createOrder:    (data)       => invoke('sale:createOrder', data),
  updateOrder:    (id, data)   => invoke('sale:updateOrder', id, data),
  completeOrder:  (id, data)   => invoke('sale:complete', id, data),
  getSales:       (filters)    => invoke('sale:getAll', filters),
  getSale:        (id)         => invoke('sale:getById', id),
  cancelSale:     (id, reason) => invoke('sale:cancel', id, reason),
  countPendingOrders: ()       => invoke('sale:countPending'),

  // Customers / Crédito
  getCustomers:     ()         => invoke('customers:getAll'),
  createCustomer:   (data)     => invoke('customers:create', data),
  updateCustomer:   (id, data) => invoke('customers:update', id, data),
  deleteCustomer:   (id)       => invoke('customers:delete', id),
  addCustomerPayment: (data)   => invoke('customers:addPayment', data),
  getCustomerStatement: (id)   => invoke('customers:statement', id),

  // Purchases / Inventory
  registerPurchase: (data)     => invoke('purchase:register', data),
  getPurchases:     (filters)  => invoke('purchase:getAll', filters),
  getStock:         ()         => invoke('inventory:getStock'),
  getStockAlerts:   ()         => invoke('inventory:getAlerts'),
  getMovements:     (filters)  => invoke('inventory:getMovements', filters),
  adjustStock:      (data)     => invoke('inventory:adjust', data),
  registerWaste:    (data)     => invoke('inventory:waste', data),

  // Cajas y sesiones
  getRegisters:     ()         => invoke('registers:getAll'),
  createRegister:   (data)     => invoke('registers:create', data),
  updateRegister:   (id, data) => invoke('registers:update', id, data),

  openCashSession:  (data)     => invoke('cash:open', data),
  closeCashSession: (data)     => invoke('cash:close', data),
  getActiveCashSession: ()     => invoke('cash:getActive'),
  getOpenCashSessions:  ()     => invoke('cash:getOpen'),
  getCashSession:   (id)       => invoke('cash:getById', id),
  getCashSessions:  (filters)  => invoke('cash:getAll', filters),
  getCashSummary:   (id)       => invoke('cash:summary', id),

  // Reports
  getDailyReport:   (date)     => invoke('reports:daily', date),
  getRangeReport:   (from, to) => invoke('reports:range', from, to),

  // Scale — push-based: Electron sends weight events when scale data arrives
  onScaleWeight: (callback) => {
    const handler = (_event, weight) => callback(weight)
    ipcRenderer.on('scale:weight', handler)
    return () => ipcRenderer.removeListener('scale:weight', handler)
  },

  // Settings
  getSettings:    ()     => invoke('settings:get'),
  saveSettings:   (data) => invoke('settings:save', data),
  exportBackup:   ()     => invoke('settings:backup'),

  // Sucursales (relevo en internet)
  getSyncStatus:    ()     => invoke('sync:status'),
  configureSync:    (data) => invoke('sync:configure', data),
  pushSyncNow:      ()     => invoke('sync:pushNow'),
  testSyncBranch:   ()     => invoke('sync:testBranch'),
  getBranches:      ()     => invoke('sync:branches'),
  createBranch:     (name) => invoke('sync:createBranch', name),
  rotateBranchKey:  (id)   => invoke('sync:rotateKey', id),
  removeBranch:     (id)   => invoke('sync:removeBranch', id),

  // Users
  getUsers:       ()           => invoke('users:getAll'),
  createUser:     (data)       => invoke('users:create', data),
  updateUser:     (id, data)   => invoke('users:update', id, data),
  changePin:      (id, newPin) => invoke('users:changePin', id, newPin),

  // Listas de precios
  getPriceLists:    (opts)     => invoke('priceLists:getAll', opts),
  createPriceList:  (data)     => invoke('priceLists:create', data),
  updatePriceList:  (id, data) => invoke('priceLists:update', id, data),

  // Importación desde Microsip
  pickMicrosipFile:   ()        => invoke('import:pickMicrosip'),
  previewMicrosip:    ()        => invoke('import:microsipPreview'),
  applyMicrosip:      (options) => invoke('import:microsipApply', options),

  // Entrada con PIN
  getLoginUsers:    ()            => invoke('auth:users'),
  getCurrentUser:   ()            => invoke('auth:current'),
  login:            (userId, pin) => invoke('auth:login', userId, pin),
  logout:           ()            => invoke('auth:logout'),
  getPlaces:        ()            => invoke('auth:places'),
  openTabla:        (stationId)   => invoke('auth:openTabla', stationId),

  // Administrador (precios, catálogo, configuración)
  unlockAdmin:      (pin)      => invoke('auth:unlockAdmin', pin),
  lockAdmin:        ()         => invoke('auth:lockAdmin'),
  getAdminStatus:   ()         => invoke('auth:adminStatus'),

  // Tablas de carniceros y cola de cobro
  getStations:      (opts)     => invoke('stations:getAll', opts),
  createStation:    (data)     => invoke('stations:create', data),
  updateStation:    (id, data) => invoke('stations:update', id, data),
  getOrderQueue:    (registerId) => invoke('sale:getQueue', registerId),
  getTablasInfo:    ()         => invoke('tablas:info'),
  openTablaWindow:  ()         => invoke('tablas:openWindow'),

  // Varias computadoras en la sucursal (principal y terminales)
  getNetStatus:     ()         => invoke('net:status'),
  onNetStatus: (callback) => {
    const handler = (_event, status) => callback(status)
    ipcRenderer.on('net:status', handler)
    return () => ipcRenderer.removeListener('net:status', handler)
  },
  getTerminals:     ()         => invoke('net:terminals'),
  startPairing:     ()         => invoke('net:startPairing'),
  cancelPairing:    ()         => invoke('net:cancelPairing'),
  renameTerminal:   (id, name) => invoke('net:renameTerminal', id, name),
  revokeTerminal:   (id)       => invoke('net:revokeTerminal', id),
  getComputerPrinters: (terminalId) => invoke('net:printers', terminalId),
  discoverPrincipals: ()       => invoke('net:discover'),
  connectToPrincipal: (data)   => invoke('net:connect', data),
  setPrincipalAddress: (data)  => invoke('net:setAddress', data),
  disconnectTerminal: (pin)    => invoke('net:disconnect', pin),

  // Uso fijo de esta computadora: siempre tabla o siempre caja
  getFixedUse:      ()         => invoke('fixedUse:get'),
  setFixedUse:      (data)     => invoke('fixedUse:set', data),
  clearFixedUse:    (pin)      => invoke('fixedUse:clear', pin),

  // Reloj del sistema operativo ('YYYY-MM-DD HH:MM:SS')
  getNow:         ()           => invoke('app:now'),

  // Impresión
  printHtml:      (html, registerId) => invoke('print:html', html, registerId),
  printOrder:     (saleId)     => invoke('print:order', saleId),
  printComanda:   (saleId)     => invoke('print:comanda', saleId),
  getPrinters:    ()           => invoke('print:printers'),
})
