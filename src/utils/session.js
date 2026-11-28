import usePosStore from '../stores/posStore'
import useAppStore from '../stores/appStore'

// Recupera la caja con la que trabajaba esta computadora (si sigue abierta).
export async function restoreSession() {
  const { rememberedSessionId, setSession } = usePosStore.getState()
  const open = await window.electronAPI.getOpenCashSessions()
  const remembered = rememberedSessionId()
  const pick = open.find(s => s.id === remembered) || (open.length === 1 ? open[0] : null)
  setSession(pick)
  return { session: pick, open }
}

// Contadores de la barra lateral: órdenes pendientes y cortes con stock bajo.
export async function refreshAlerts() {
  try {
    const [stock, pending] = await Promise.all([
      window.electronAPI.getStockAlerts(),
      window.electronAPI.countPendingOrders(),
    ])
    useAppStore.getState().setAlerts({ lowStock: stock.count, pendingOrders: pending })
  } catch {}
}

export async function refreshSettings() {
  try {
    useAppStore.getState().setSettings(await window.electronAPI.getSettings())
  } catch {}
}
