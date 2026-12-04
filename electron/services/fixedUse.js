/**
 * Uso fijo de esta computadora: siempre es una tabla o siempre es una caja.
 * Se guarda en un archivo de su carpeta de datos (no en la base): una terminal no tiene base propia
 * y cada computadora decide lo suyo. Lo cambia el dueño en Configuración → Computadoras.
 *
 *   { use: 'tabla', station: { id, name, kind, register_name, register_kind }, open_at_login }
 *   { use: 'caja',  register: { id, name, kind }, open_at_login }
 */
const fs = require('fs')
const path = require('path')
const { stationRoles, canOpenRegister, ROLES } = require('./roles')

const FILE = 'uso-fijo.json'

function load(dir) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'))
    if (data.use === 'tabla' && data.station?.id) return data
    if (data.use === 'caja' && data.register?.id) return data
  } catch {}
  return null
}

// data = { use, station_id | register_id, open_at_login }; stations y registers, como los regresa la principal.
function build(data, { stations = [], registers = [] }) {
  const open_at_login = !!data?.open_at_login
  if (data?.use === 'tabla') {
    const s = stations.find(x => x.id === Number(data.station_id))
    if (!s) throw new Error('Elige la tabla')
    if (!s.register_active) throw new Error('La caja de esa tabla está desactivada')
    return {
      use: 'tabla', open_at_login,
      station: { id: s.id, name: s.name, kind: s.kind, register_name: s.register_name, register_kind: s.register_kind },
    }
  }
  if (data?.use === 'caja') {
    const r = registers.find(x => x.id === Number(data.register_id))
    if (!r) throw new Error('Elige la caja')
    if (!r.active) throw new Error('Esa caja está desactivada')
    return { use: 'caja', open_at_login, register: { id: r.id, name: r.name, kind: r.kind } }
  }
  throw new Error('Elige si esta computadora es tabla o caja')
}

function save(dir, data) {
  fs.writeFileSync(path.join(dir, FILE), JSON.stringify(data, null, 2))
  return data
}

function clear(dir) {
  try { fs.unlinkSync(path.join(dir, FILE)) } catch {}
}

// Puestos que entran en esta computadora (sin el dueño: él la cambia con su PIN).
function roles(fixed) {
  if (!fixed) return null
  if (fixed.use === 'tabla') return stationRoles(fixed.station).filter(r => r !== 'admin')
  return Object.keys(ROLES).filter(r => r !== 'admin' && canOpenRegister(r, fixed.register.kind))
}

module.exports = { load, build, save, clear, roles }
