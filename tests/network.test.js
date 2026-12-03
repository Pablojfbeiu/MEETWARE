// Varias computadoras por sucursal: emparejamiento, llamadas de una terminal, impresión por computadora,
// sin conexión y descubrimiento en la red. Correr con: npm test
const nodeTest = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')

const { initDB, getDB } = require('../electron/db/database')
const { runMigrations } = require('../electron/db/migrate')
const products = require('../electron/services/products')
const sales = require('../electron/services/sales')
const cash = require('../electron/services/cashSession')
const registers = require('../electron/services/registers')
const stations = require('../electron/services/stations')
const terminals = require('../electron/services/terminals')
const printQueue = require('../electron/services/printQueue')
const access = require('../electron/services/access')
const { Logins } = require('../electron/services/auth')
const { createTablaServer } = require('../electron/server/tablaServer')
const { createTerminalRoutes } = require('../electron/server/terminalApi')
const { createResponder, discover } = require('../electron/server/discovery')
const client = require('../electron/net/terminalClient')

const quiet = (fn) => {
  const log = console.log
  console.log = () => {}
  try { return fn() } finally { console.log = log }
}

function freshDB() {
  initDB(':memory:')
  quiet(runMigrations)
  getDB().prepare("INSERT INTO users (name, role, pin_hash) VALUES ('Admin', 'admin', ?)").run(bcrypt.hashSync('1234', 4))
}
const test = (name, fn) => nodeTest(name, () => { freshDB(); return fn() })
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'meetware-term-'))

// Una principal de prueba: mismos permisos que main.js (access.check + Logins por llave de ventana).
async function principal() {
  const logins = new Logins()
  const handlers = {
    'auth:login': (key, userId, pin) => logins.login(key, userId, pin),
    'auth:current': (key) => logins.current(key),
    'registers:getAll': () => registers.getAll(),
  }
  const routes = createTerminalRoutes({
    dispatch: async (channel, args, key) => {
      if (channel === 'settings:backup') throw new Error('Esto se hace en la computadora principal')
      access.check(channel, logins.current(key))
      return handlers[channel](key, ...args)
    },
    renderJob: (job) => ({ html: `<p>${job.kind} ${job.sale_id}</p>`, deviceName: registers.printerFor(job.register_id) }),
    onJobDone: (job) => job.kind === 'comanda' && sales.markComandaPrinted(job.sale_id),
    onHello: (t, boot) => logins.forget(k => k.startsWith(`t${t.id}:`) && !k.startsWith(`t${t.id}:${boot}:`)),
    principalInfo: () => ({ id: 'abc123', name: 'Carnicería Prueba', version: '9.9.9' }),
  })
  const srv = createTablaServer({ staticDir: null, tablas: false, extraRoutes: routes })
  const port = await srv.listen(0, '127.0.0.1')
  return { srv, port, logins }
}

const PRINTERS = [{ name: 'EPSON Caja 2', displayName: 'EPSON Caja 2' }]

async function pairedClient(port, extra = {}) {
  const { code } = terminals.startPairing()
  const cfg = await client.pairWith({ host: '127.0.0.1', port, code, name: 'Caja 2' })
  const dir = tmpDir()
  client.saveConfig(dir, cfg)
  const printed = []
  const make = () => client.createTerminalClient({
    dir, version: '9.9.9', getPrinters: async () => PRINTERS,
    printHtml: async (html, opts) => { printed.push([html, opts.deviceName]); return { ok: true } },
    discoverFn: async () => [], ...extra,
  })
  return { t: make(), make, cfg, dir, printed }
}

test('el código de 6 números sirve una vez, vence y se bloquea tras 5 intentos', () => {
  assert.throws(() => terminals.pair({ code: '000000', name: 'Caja 2' }), /No hay un código vigente/)
  const { code } = terminals.startPairing({ now: 1000 })
  assert.match(code, /^\d{6}$/)
  const wrong = (c) => (c === '111111' ? '222222' : '111111')
  assert.throws(() => terminals.pair({ code, name: ' ' }, { now: 1000 }), /nombre/)
  for (let i = 0; i < 4; i++) assert.throws(() => terminals.pair({ code: wrong(code), name: 'Caja 2' }, { now: 1000 }), /Código incorrecto/)
  const r = terminals.pair({ code, name: 'Caja 2' }, { now: 1000 })
  assert.match(r.token, /^[0-9a-f]{64}$/)
  assert.equal(terminals.authenticate(r.token).name, 'Caja 2')
  assert.equal(getDB().prepare('SELECT token_hash FROM terminals').get().token_hash, terminals.sha256(r.token)) // no se guarda la clave
  assert.throws(() => terminals.pair({ code, name: 'Otra' }, { now: 1000 }), /No hay un código vigente/) // ya se usó

  const again = terminals.startPairing({ now: 1000 })
  assert.throws(() => terminals.pair({ code: again.code, name: 'Caja 2' }, { now: 1000 }), /ese nombre/)
  for (let i = 0; i < 5; i++) assert.throws(() => terminals.pair({ code: wrong(again.code), name: 'X' }, { now: 1000 }))
  assert.throws(() => terminals.pair({ code: again.code, name: 'X' }, { now: 1000 }), /No hay un código vigente/) // bloqueado

  const late = terminals.startPairing({ now: 1000 })
  assert.throws(() => terminals.pair({ code: late.code, name: 'X' }, { now: 1000 + 11 * 60000 }), /No hay un código vigente/)

  terminals.revoke(1)
  assert.throws(() => terminals.authenticate(r.token), /ya no está autorizada/)
})

test('una terminal entra con PIN y llama a la principal con los mismos permisos', async () => {
  const { srv, port, logins } = await principal()
  try {
    const { t, make, cfg } = await pairedClient(port)
    assert.equal(cfg.principal_name, 'Carnicería Prueba')
    assert.equal(cfg.principal_id, 'abc123')
    await t.hello()
    assert.equal(t.status().connected, true)
    assert.equal(t.status().version_mismatch, false)
    assert.deepEqual(terminals.printersOf(1).map(p => p.name), ['EPSON Caja 2'])

    await assert.rejects(t.call('registers:getAll', [], 1), /Entra con tu PIN/)
    await assert.rejects(t.call('auth:login', [1, '0000'], 1), /PIN incorrecto/)
    assert.equal((await t.call('auth:login', [1, '1234'], 1)).name, 'Admin')
    assert.ok((await t.call('registers:getAll', [], 1)).length >= 1)
    await assert.rejects(t.call('registers:getAll', [], 2), /Entra con tu PIN/) // otra ventana, otra sesión
    await assert.rejects(t.call('settings:backup', [], 1), /computadora principal/)

    // Si la terminal arranca de nuevo, las sesiones del arranque anterior ya no sirven.
    const t2 = make()
    await t2.hello()
    assert.equal(logins.current(`t1:${t.boot}:1`), null)
    await assert.rejects(t2.call('registers:getAll', [], 1), /Entra con tu PIN/)

    // Quitada en la principal: ya no entra.
    terminals.revoke(1)
    await assert.rejects(t2.call('auth:current', [], 1), /ya no está autorizada/)
    assert.equal(t2.status().authorized, false)
  } finally { await srv.close() }
})

test('cada caja imprime sus órdenes en su computadora; la principal no las toma', async () => {
  const { srv, port } = await principal()
  try {
    const { t, printed } = await pairedClient(port)
    await t.hello()
    const p = products.create({ name: 'Bistec', category: 'Res', unit: 'kg', price_cents: 20000, stock: 10 })
    const caja2 = registers.create({ name: 'Caja 2' })
    registers.update(caja2.id, { print_terminal_id: 1, printer_name: 'EPSON Caja 2' })
    assert.throws(() => registers.update(caja2.id, { print_terminal_id: 99 }), /no está conectada/)
    const tablaUno = stations.create({ name: 'Tabla 1', register_id: 1 })
    const tablaDos = stations.create({ name: 'Tabla 2', register_id: caja2.id })
    cash.open({ register_id: 1, user_id: 1, pin: '1234', opening_amount_cents: 0 })
    cash.open({ register_id: caja2.id, user_id: 1, pin: '1234', opening_amount_cents: 0 })
    const items = [{ product_id: p.id, quantity: 1 }]
    const aqui = sales.createStationOrder({ station_id: tablaUno.id, user_id: 1, items })
    const alla = sales.createStationOrder({ station_id: tablaDos.id, user_id: 1, items })

    const atPrincipal = []
    const queue = printQueue.createPrintQueue({ retryMs: 999999, print: async (job) => { atPrincipal.push(job.sale_id); return { ok: true } } })
    await queue.run()
    queue.stop()
    assert.deepEqual(atPrincipal, [aqui.id])

    await t.printPending()
    assert.deepEqual(printed, [[`<p>orden ${alla.id}</p>`, 'EPSON Caja 2']])
    assert.equal(getDB().prepare("SELECT status FROM print_jobs WHERE sale_id = ? AND kind = 'orden'").get(alla.id).status, 'impreso')
    await t.printPending()
    assert.equal(printed.length, 1) // una sola vez

    // Comanda de preparación de una caja que imprime en otra computadora: va a la fila y se marca al salir.
    printQueue.enqueueComanda(alla.id, caja2.id)
    printQueue.enqueueComanda(alla.id, caja2.id) // pedirla dos veces no duplica
    await t.printPending()
    assert.deepEqual(printed[1], [`<p>comanda ${alla.id}</p>`, 'EPSON Caja 2'])
    assert.ok(sales.getById(alla.id).comanda_printed_at)

    // Se cayó a media impresión: al volver a conectarse se avisa y no se repite sola.
    const tercera = sales.createStationOrder({ station_id: tablaDos.id, user_id: 1, items })
    assert.equal(printQueue.claimFor(1).length, 1)
    await t.hello()
    const stuck = getDB().prepare("SELECT * FROM print_jobs WHERE sale_id = ? AND kind = 'orden'").get(tercera.id)
    assert.equal(stuck.status, 'error')
    assert.match(stuck.error, /Revisa si salió/)
    assert.equal(sales.getQueue(caja2.id).find(o => o.id === tercera.id).print_status, 'error')

    // Quitar la computadora: su caja vuelve a imprimir en la principal.
    terminals.revoke(1)
    assert.equal(registers.getAll().find(r => r.id === caja2.id).print_terminal_id, null)
  } finally { await srv.close() }
})

test('sin conexión la terminal lo dice claro y la vuelve a buscar en la red', async () => {
  const { srv, port } = await principal()
  // La principal "se muda" a otro puerto (misma base); también contesta un impostor con el mismo identificador.
  const moved = await principal()
  const impostor = require('http').createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      seenByImpostor.push({ path: req.url, raw: body + JSON.stringify(req.headers) })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ proof: 'f'.repeat(64), result: null }))
    })
  })
  const seenByImpostor = []
  await new Promise(r => impostor.listen(0, '127.0.0.1', r))
  const fakePort = impostor.address().port
  const asked = []
  try {
    const { t, dir } = await pairedClient(port, {
      discoverFn: async () => {
        asked.push(1)
        return [
          { id: 'abc123', name: 'Falsa', host: '127.0.0.1', port: fakePort },
          { id: 'abc123', name: 'Carnicería Prueba', host: '127.0.0.1', port: moved.port },
        ]
      },
    })
    await t.hello()
    await srv.close()
    await assert.rejects(t.call('auth:current', [], 1), /Sin conexión con Carnicería Prueba/)
    assert.equal(t.status().connected, false)
    await new Promise(r => setTimeout(r, 300))
    assert.equal(asked.length, 1)
    assert.equal(client.loadConfig(dir).port, moved.port, 'se cambia a la que comprobó ser su principal, no al impostor')
    const token = client.loadConfig(dir).token
    assert.ok(seenByImpostor.length > 0 && seenByImpostor.every(r => !r.raw.includes(token)), 'al impostor nunca le llega la clave')
    await assert.rejects(t.setAddress({ host: '127.0.0.1', port: fakePort }), /no está la computadora principal/)
    assert.ok(seenByImpostor.every(r => !r.raw.includes(token)))
    await assert.rejects(t.setAddress({ host: '127.0.0.1', port: 1 }), /no está la computadora principal/)
  } finally { await moved.srv.close(); await new Promise(r => impostor.close(r)) }
})

test('si la principal cambia de dirección, la terminal la acepta solo tras comprobar que es ella', async () => {
  const { srv, port } = await principal()
  const { t, dir, cfg } = await pairedClient(port)
  await srv.close()
  const again = await principal() // misma base (misma terminal registrada), otro puerto
  try {
    assert.equal(await client.verifyPrincipal({ host: '127.0.0.1', port: again.port }, cfg), true)
    assert.equal(await client.verifyPrincipal({ host: '127.0.0.1', port: again.port }, { ...cfg, token: 'e'.repeat(64) }), false)
    await t.setAddress({ host: '127.0.0.1', port: again.port })
    assert.equal(client.loadConfig(dir).port, again.port)
    await t.hello()
    assert.equal(t.status().connected, true)
  } finally { await again.srv.close() }
})

test('la conexión de la terminal se guarda en disco y se valida', async () => {
  const dir = tmpDir()
  assert.equal(client.loadConfig(dir), null)
  client.saveConfig(dir, { host: '10.0.0.5', port: 4500, token: 'a'.repeat(64), name: 'Caja 2', terminal_id: 1 })
  assert.equal(client.loadConfig(dir).host, '10.0.0.5')
  client.saveConfig(dir, { host: '10.0.0.5', port: 4500, token: 'corta' })
  assert.equal(client.loadConfig(dir), null)
  client.removeConfig(dir)
  assert.equal(client.cleanHost(' http://192.168.1.10:4500/tabla.html '), '192.168.1.10')
  assert.throws(() => client.cleanHost('mal host'), /dirección/)
  await assert.rejects(client.pairWith({ host: '127.0.0.1', port: 1, code: '12', name: 'x' }), /6 números/)
  await assert.rejects(client.pairWith({ host: '127.0.0.1', port: 1, code: '123456', name: 'x' }), /No se encontró Meetware/)
})

test('con las tablas apagadas el servidor solo atiende a las computadoras', async () => {
  const { srv, port } = await principal()
  try {
    const r = await client.request({ host: '127.0.0.1', port }, '/api/tabla/login', {}).catch(e => e)
    assert.equal(r.status, 404)
    assert.match(r.message, /tablas están apagadas/)
    const bad = await client.request({ host: '127.0.0.1', port }, '/api/terminal/s', {}, { headers: { 'X-Meetware-Terminal': '99' } }).catch(e => e)
    assert.equal(bad.status, 401)
  } finally { await srv.close() }
})

test('la principal contesta cuando la buscan en la red', async () => {
  const port = 45000 + Math.floor(Math.random() * 1000)
  const responder = createResponder({ port, info: () => ({ id: 'abc123', name: 'Carnicería Prueba', port: 4500 }) })
  assert.equal(await responder.start(), null)
  try {
    const found = await discover({ port, targets: ['127.0.0.1'], timeout: 400 })
    assert.deepEqual(found, [{ id: 'abc123', name: 'Carnicería Prueba', host: '127.0.0.1', port: 4500 }])
  } finally { await responder.close() }
})

test('la migración 010 conserva la fila de impresión anterior', () => {
  initDB(':memory:')
  const db = getDB()
  const dir = path.join(__dirname, '../electron/db/migrations')
  db.exec('CREATE TABLE _migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL UNIQUE, applied_at TEXT)')
  db.pragma('foreign_keys = OFF')
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql') && f < '010').sort()) {
    db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
    db.prepare('INSERT INTO _migrations (filename) VALUES (?)').run(f)
  }
  db.exec(`
    INSERT INTO users (id, name, role, pin_hash) VALUES (1, 'Admin', 'admin', 'x');
    INSERT INTO sales (id, folio, total_cents, register_id) VALUES (7, 'O-1', 100, 1);
    INSERT INTO print_jobs (sale_id, register_id, status, attempts, error) VALUES (7, 1, 'error', 5, 'Sin papel');
  `)
  db.pragma('foreign_keys = ON')
  quiet(runMigrations)
  const job = db.prepare('SELECT * FROM print_jobs').get()
  assert.equal(job.kind, 'orden')
  assert.equal(job.error, 'Sin papel')
  assert.equal(job.attempts, 5)
  assert.match(db.prepare("SELECT value FROM settings WHERE key = 'lan_id'").get().value, /^[0-9a-f]{16}$/)
})

test('lo que viaja por la red va cifrado: ni la clave, ni el PIN, ni el código se ven, y no se puede repetir', async () => {
  const { srv, port } = await principal()
  // Un "espía" entre la terminal y la principal: reenvía todo y guarda lo que ve.
  const seen = []
  let last = null
  const spy = require('http').createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      if (req.url === '/api/terminal/s') last = { body, headers: { 'Content-Type': 'application/json', 'X-Meetware-Terminal': req.headers['x-meetware-terminal'] } }
      const fwd = require('http').request({ host: '127.0.0.1', port, path: req.url, method: 'POST', headers: { 'Content-Type': 'application/json', ...(req.headers['x-meetware-terminal'] ? { 'X-Meetware-Terminal': req.headers['x-meetware-terminal'] } : {}) } }, (r2) => {
        let out = ''
        r2.on('data', c => { out += c })
        r2.on('end', () => { seen.push(body, out); res.writeHead(r2.statusCode, { 'Content-Type': 'application/json' }); res.end(out) })
      })
      fwd.end(body)
    })
  })
  await new Promise(r => spy.listen(0, '127.0.0.1', r))
  try {
    const { code } = terminals.startPairing()
    const cfg = await client.pairWith({ host: '127.0.0.1', port: spy.address().port, code, name: 'Caja 2' })
    const dir = tmpDir()
    client.saveConfig(dir, cfg)
    const t = client.createTerminalClient({ dir, version: '9.9.9', discoverFn: async () => [] })
    await t.hello()
    assert.equal((await t.call('auth:login', [1, '1234'], 1)).name, 'Admin')
    const wire = seen.join('\n')
    assert.ok(!wire.includes(cfg.token), 'la clave no viaja')
    assert.ok(!wire.includes(code), 'el código no viaja')
    assert.ok(!wire.includes('"1234"') && !wire.includes('Admin'), 'ni el PIN ni las respuestas se ven')

    // Repetir una petición capturada no sirve.
    const replay = await new Promise((resolve) => {
      const r = require('http').request({ host: '127.0.0.1', port, path: '/api/terminal/s', method: 'POST', headers: last.headers }, (res) => {
        let out = ''; res.on('data', c => { out += c }); res.on('end', () => resolve({ status: res.statusCode, out }))
      })
      r.end(last.body)
    })
    assert.equal(replay.status, 401)
    assert.match(replay.out, /repetida/)

    // Código equivocado: no se entrega ninguna clave.
    terminals.startPairing()
    await assert.rejects(client.pairWith({ host: '127.0.0.1', port, code: '000001' === code ? '000002' : '000001', name: 'Caja 3' }), /Código incorrecto/)
  } finally { await srv.close(); await new Promise(r => spy.close(r)) }
})

test('un sobre con la firma recortada o alterada no se acepta', () => {
  const channel = require('../electron/net/secureChannel')
  const key = channel.keyFromToken('a'.repeat(64))
  const env = channel.seal(key, { hola: 1 })
  assert.deepEqual(channel.open(key, env), { hola: 1 })
  const short = { ...env, tag: Buffer.from(env.tag, 'base64').subarray(0, 4).toString('base64') }
  assert.throws(() => channel.open(key, short), /Sobre inválido/)
  const flipped = Buffer.from(env.data, 'base64'); flipped[0] ^= 1
  assert.throws(() => channel.open(key, { ...env, data: flipped.toString('base64') }))
  assert.throws(() => channel.open(channel.keyFromToken('b'.repeat(64)), env))
})
