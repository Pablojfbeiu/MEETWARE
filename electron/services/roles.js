// Puestos y qué puede abrir cada uno. Sin base de datos: lo usan los demás servicios.
const ROLES = {
  admin: 'Dueño',
  encargado: 'Encargado',
  cajero: 'Cajera de caja',
  secretaria: 'Secretaria de pedidos',
  carnicero: 'Carnicero de caja',
  carnicero_pedidos: 'Carnicero de pedidos',
}

const isButcher = (role) => role === 'carnicero' || role === 'carnicero_pedidos'

// La cajera abre cajas de mostrador; la secretaria, cajas de pedidos.
function canOpenRegister(role, kind) {
  if (role === 'admin') return true
  return role === (kind === 'pedidos' ? 'secretaria' : 'cajero')
}

// El carnicero de caja manda órdenes solo a la caja; el de pedidos, solo a pedidos.
function stationRoles({ kind, register_kind }) {
  if (kind === 'preparacion') return ['carnicero_pedidos', 'admin']
  if (register_kind === 'pedidos') return ['carnicero_pedidos', 'secretaria', 'admin']
  return ['carnicero', 'admin']
}

module.exports = { ROLES, isButcher, canOpenRegister, stationRoles }
