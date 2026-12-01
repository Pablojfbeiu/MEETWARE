// Formato compartido por todas las pantallas. Precios en centavos, pesos en kg con 3 decimales.

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' })
export const fmt = (cents) => money.format((cents || 0) / 100)

export const fmtQty = (qty, unit) =>
  unit === 'kg' ? `${Number(qty).toFixed(3)} kg` : `${Number(qty).toFixed(0)} pza`

export const fmtKg = (kg, digits = 2) => `${Number(kg || 0).toFixed(digits)} kg`

// SQLite guarda 'YYYY-MM-DD HH:MM:SS' en hora local.
const parse = (str) => new Date(String(str).replace(' ', 'T'))

export const fmtDate = (str) =>
  str ? parse(str.length === 10 ? str + 'T00:00:00' : str)
    .toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export const fmtDateTime = (str) =>
  str ? parse(str).toLocaleString('es-MX', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  }) : '—'

export const fmtTime = (str) =>
  str ? parse(str).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '—'

// ─── Reloj ───────────────────────────────────────────────────────────
// Electron 22 trae tzdata 2022e: cree que México sigue con horario de verano y adelanta
// una hora entre abril y octubre. Al arrancar se mide la diferencia contra el reloj del
// sistema operativo (vía SQLite) y now() la corrige. Los campos "locales" del Date que
// devuelve now() son la hora de pared que ve el usuario en Windows.
let skewMs = 0

export function syncClock(osNow) {
  if (osNow) skewMs = parse(osNow).getTime() - Date.now()
}

export const now = () => new Date(Date.now() + skewMs)

// "Martes, 13 de octubre de 2026, 16:28:45"
export const fmtLongDateTime = (d = now()) => {
  const s = (d instanceof Date ? d : parse(d)).toLocaleString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const pad = (n) => String(n).padStart(2, '0')

// Fecha local (no UTC): toISOString() cambia de día a las 18:00 en México.
export const localDate = (d = now()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const localDateTime = (d = now()) =>
  `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

export const today = () => localDate()

export const daysAgo = (n) => {
  const d = now()
  d.setDate(d.getDate() - n)
  return localDate(d)
}

// ─── Entrega de pedidos ──────────────────────────────────────────────
const hour12 = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`
}

// 'YYYY-MM-DD HH:MM' → 'Hoy 2:30 pm' / 'Mañana 9:00 am' / '07/11 1:00 pm'.
// Los pedidos viejos traen la hora escrita a mano: se muestra tal cual.
// days = { today, tomorrow } del servidor (tablets); sin él, el reloj corregido de la caja.
export function fmtDeliver(value, days) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(value || '')
  if (!m) return value || ''
  const { today: t, tomorrow } = days || { today: localDate(), tomorrow: daysAgo(-1) }
  const day = m[1] === t ? 'Hoy' : m[1] === tomorrow ? 'Mañana' : `${m[1].slice(8, 10)}/${m[1].slice(5, 7)}`
  return `${day} ${hour12(m[2])}`
}

// ─── Sucursales ──────────────────────────────────────────────────────
// Minutos entre dos horas ISO del relevo (su reloj, no el de esta computadora).
export const minutesBetween = (fromIso, toIso) =>
  fromIso && toIso ? Math.max(0, (Date.parse(toIso) - Date.parse(fromIso)) / 60000) : Infinity

export function fmtAgo(fromIso, toIso) {
  const min = minutesBetween(fromIso, toIso)
  if (min === Infinity) return 'nunca'
  if (min < 1) return 'hace un momento'
  if (min < 60) return `hace ${Math.round(min)} min`
  const h = Math.round(min / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}

// "123.45" → 12345 centavos
export const toCents = (str) => Math.round((parseFloat(str) || 0) * 100)

// Mismos puestos que electron/services/roles.js
export const ROLE_LABELS = {
  admin: 'Dueño',
  encargado: 'Encargado',
  cajero: 'Cajera de caja',
  secretaria: 'Secretaria de pedidos',
  carnicero: 'Carnicero de caja',
  carnicero_pedidos: 'Carnicero de pedidos',
}

export const PAY_LABELS = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  credito: 'Crédito',
}

export const PAY_COLORS = {
  efectivo: '#4CAF50',
  tarjeta: '#42A5F5',
  transferencia: '#AB47BC',
  credito: '#FFA726',
}

export const STATUS_LABELS = {
  pending: 'Pendiente',
  completed: 'Cobrada',
  cancelled: 'Cancelada',
}
