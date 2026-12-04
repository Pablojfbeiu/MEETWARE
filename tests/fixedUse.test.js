// Uso fijo de una computadora (siempre tabla o siempre caja) y entrada sin carniceros. Correr con: npm test
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const fixedUse = require('../electron/services/fixedUse')
const access = require('../electron/services/access')

const lists = {
  registers: [
    { id: 1, name: 'Caja 1', kind: 'mostrador', active: 1 },
    { id: 2, name: 'Pedidos', kind: 'pedidos', active: 1 },
    { id: 3, name: 'Vieja', kind: 'mostrador', active: 0 },
  ],
  stations: [
    { id: 7, name: 'Tabla 1', kind: 'despacho', register_name: 'Caja 1', register_kind: 'mostrador', register_active: 1 },
    { id: 8, name: 'Prep', kind: 'preparacion', register_name: 'Pedidos', register_kind: 'pedidos', register_active: 1 },
    { id: 9, name: 'Sin caja', kind: 'despacho', register_name: 'Vieja', register_kind: 'mostrador', register_active: 0 },
  ],
}

test('caja fija: guarda la caja y solo entra quien la puede abrir', () => {
  const mostrador = fixedUse.build({ use: 'caja', register_id: 1, open_at_login: true }, lists)
  assert.deepEqual(mostrador, { use: 'caja', open_at_login: true, register: { id: 1, name: 'Caja 1', kind: 'mostrador' } })
  assert.deepEqual(fixedUse.roles(mostrador), ['cajero'])
  assert.deepEqual(fixedUse.roles(fixedUse.build({ use: 'caja', register_id: '2' }, lists)), ['secretaria'])
})

test('tabla fija: guarda la tabla y sus puestos, sin el dueño', () => {
  const tabla = fixedUse.build({ use: 'tabla', station_id: 7 }, lists)
  assert.equal(tabla.station.name, 'Tabla 1')
  assert.equal(tabla.open_at_login, false)
  assert.deepEqual(fixedUse.roles(tabla), ['carnicero'])
  assert.deepEqual(fixedUse.roles(fixedUse.build({ use: 'tabla', station_id: 8 }, lists)), ['carnicero_pedidos'])
})

test('rechaza lo que no existe o está desactivado', () => {
  assert.throws(() => fixedUse.build({ use: 'caja', register_id: 99 }, lists), /Elige la caja/)
  assert.throws(() => fixedUse.build({ use: 'caja', register_id: 3 }, lists), /desactivada/)
  assert.throws(() => fixedUse.build({ use: 'tabla', station_id: 9 }, lists), /desactivada/)
  assert.throws(() => fixedUse.build({ use: 'otra' }, lists), /tabla o caja/)
  assert.throws(() => fixedUse.build(null, lists), /tabla o caja/)
})

test('se guarda en la carpeta de datos y se quita', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetware-fijo-'))
  assert.equal(fixedUse.load(dir), null)
  fixedUse.save(dir, fixedUse.build({ use: 'caja', register_id: 2 }, lists))
  assert.equal(fixedUse.load(dir).register.name, 'Pedidos')
  fs.writeFileSync(path.join(dir, 'uso-fijo.json'), '{"use":"caja"}') // archivo incompleto: uso normal
  assert.equal(fixedUse.load(dir), null)
  fixedUse.clear(dir)
  fixedUse.clear(dir) // sin archivo no falla
  assert.equal(fixedUse.load(dir), null)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('antes de entrar se puede leer el uso fijo y quitarlo con PIN; ponerlo es del dueño', () => {
  assert.doesNotThrow(() => access.check('fixedUse:get', null))
  assert.doesNotThrow(() => access.check('fixedUse:clear', null))
  assert.doesNotThrow(() => access.check('auth:checkAdminPin', null))
  assert.throws(() => access.check('fixedUse:set', null), /Entra con tu PIN/)
  assert.throws(() => access.check('fixedUse:set', { role: 'cajero' }), /no tiene permiso/)
  assert.doesNotThrow(() => access.check('fixedUse:set', { role: 'admin' }))
})
