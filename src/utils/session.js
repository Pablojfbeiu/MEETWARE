import usePosStore from '../stores/posStore'
import useAppStore from '../stores/appStore'

// Abre lo que la persona eligió al entrar. Si la caja ya estaba abierta, sigue con ese turno.
export async function openPlace({ type, register, station }) {
  const { setPlace } = useAppStore.getState()
  if (type === 'tabla') return setPlace({ type, url: await window.electronAPI.openTabla(station.id) })

  const session = type === 'caja' && register.session_id
    ? await window.electronAPI.getCashSession(register.session_id)
    : null
  usePosStore.getState().setSession(session)
  setPlace(type === 'caja' ? { type, register } : { type })
}

function leavePlace() {
  usePosStore.getState().clearCart()
  usePosStore.getState().setSession(null)
  useAppStore.getState().setPlace(null)
}

// No se pierde una venta a medias sin avisar.
const canLeave = () =>
  usePosStore.getState().cart.length === 0 || window.confirm('Hay una venta sin cobrar. ¿Salir y borrarla?')

// Volver a "¿Qué vas a abrir?" sin cerrar la caja.
export function changePlace() {
  if (!canLeave()) return
  useAppStore.getState().setAutoOpen(false)
  leavePlace()
}

// Salir: la caja sigue abierta hasta que se haga el corte.
export async function signOut() {
  if (!canLeave()) return
  await window.electronAPI.logout()
  leavePlace()
  const app = useAppStore.getState()
  app.setAutoOpen(true)
  app.setAdmin(null)
  app.setUser(null)
}

// Contadores de la barra lateral: órdenes pendientes y (solo el dueño) cortes con stock bajo.
export async function refreshAlerts() {
  const { user, setAlerts } = useAppStore.getState()
  if (!['admin', 'cajero', 'secretaria'].includes(user?.role)) return
  try {
    const [stock, pending] = await Promise.all([
      user.role === 'admin' ? window.electronAPI.getStockAlerts() : { count: 0 },
      window.electronAPI.countPendingOrders(),
    ])
    setAlerts({ lowStock: stock.count, pendingOrders: pending })
  } catch {}
}

export async function refreshSettings() {
  try {
    useAppStore.getState().setSettings(await window.electronAPI.getSettings())
  } catch {}
}
