import { useEffect, useState } from 'react'
import Login from './screens/Login'
import TablaFrame from './screens/Login/TablaFrame'
import { FixedTabla } from './screens/Login/Fixed'
import Kbd from './components/Kbd'
import NetBanner from './components/NetBanner'
import { useShortcuts } from './utils/shortcuts'
import POS from './screens/POS'
import Orders from './screens/Orders'
import Sales from './screens/Sales'
import CashClose from './screens/CashClose'
import Inventory from './screens/Inventory'
import Reports from './screens/Reports'
import Catalog from './screens/Catalog'
import Customers from './screens/Customers'
import Settings from './screens/Settings'
import Branches from './screens/Branches'
import usePosStore from './stores/posStore'
import useAppStore from './stores/appStore'
import { changePlace, signOut, refreshAlerts, refreshSettings } from './utils/session'
import { refreshAdmin } from './components/AdminGate'
import { fmtTime, syncClock, ROLE_LABELS } from './utils/format'
import {
  CashIcon, ClipboardIcon, ReceiptIcon, LockIcon, BoxIcon, UsersIcon, ChartIcon, MeatIcon, GearIcon, StoreIcon,
} from './components/icons'
import { version } from '../package.json'

// staff = también cajera y secretaria; manager = también el encargado (el sistema lo hace valer en services/access.js).
// register = solo cuando se abrió una caja.
const NAV = [
  { id: 'pos',       label: 'Caja',          icon: CashIcon, staff: true, register: true },
  { id: 'orders',    label: 'Órdenes',       icon: ClipboardIcon, badge: 'pendingOrders', staff: true },
  { id: 'sales',     label: 'Ventas',        icon: ReceiptIcon, staff: true },
  { id: 'closings',  label: 'Cierres',       icon: LockIcon, staff: true },
  { id: 'inventory', label: 'Inventario',    icon: BoxIcon, badge: 'lowStock', warn: true, manager: true },
  { id: 'customers', label: 'Clientes',      icon: UsersIcon, staff: true },
  { id: 'reports',   label: 'Reportes',      icon: ChartIcon },
  { id: 'catalog',   label: 'Catálogo',      icon: MeatIcon },
  // Solo en la matriz (tiene la clave de administrador del relevo).
  { id: 'branches',  label: 'Sucursales',    icon: StoreIcon, needs: 'sync_views' },
  { id: 'settings',  label: 'Configuración', icon: GearIcon },
]

const SCREENS = {
  pos: POS, orders: Orders, sales: Sales, closings: CashClose, inventory: Inventory,
  customers: Customers, reports: Reports, catalog: Catalog, branches: Branches, settings: Settings,
}

// Sin entrar o sin elegir qué abrir → entrada. Carniceros → su tabla. Los demás → caja o administración.
export default function App() {
  const [ready, setReady] = useState(false)
  const user  = useAppStore(s => s.user)
  const place = useAppStore(s => s.place)
  const fixed = useAppStore(s => s.fixed)

  useEffect(() => {
    const sync = () => window.electronAPI.getNow().then(syncClock).catch(() => {})
    const current = window.electronAPI.getCurrentUser().then(useAppStore.getState().setUser).catch(() => {})
    const net = window.electronAPI.getNetStatus().then(useAppStore.getState().setNet).catch(() => {})
    const fixedUse = window.electronAPI.getFixedUse().then(useAppStore.getState().setFixed).catch(() => {})
    Promise.all([sync(), refreshSettings(), current, net, fixedUse]).finally(() => setReady(true))
    // Terminal: al volver la conexión con la principal se recarga la configuración (nombre del negocio, etc.).
    const offNet = window.electronAPI.onNetStatus((status) => {
      const before = useAppStore.getState().net
      useAppStore.getState().setNet(status)
      if (status.connected && !before?.connected) { refreshSettings(); sync() }
    })
    const id = setInterval(() => { sync(); refreshAlerts() }, 60000)
    return () => { clearInterval(id); offNet() }
  }, [])

  if (!ready) return <div className="h-screen bg-[#1A1A1A]" />
  return (
    <>
      <NetBanner />
      {fixed?.use === 'tabla' ? <FixedTabla fixed={fixed} />
        : !user || !place ? <Login />
        : place.type === 'tabla' ? <TablaFrame url={place.url} />
        : <Shell key={`${user.id}-${place.type}-${place.register?.id}`} user={user} place={place} />}
    </>
  )
}

function Shell({ user, place }) {
  const [screen, setScreen] = useState(place.type === 'caja' ? 'pos' : user.role === 'encargado' ? 'inventory' : 'closings')
  const session = usePosStore(s => s.session)
  const alerts  = useAppStore(s => s.alerts)
  const settings = useAppStore(s => s.settings)
  const Screen = SCREENS[screen]
  const nav = NAV.filter(n =>
    (user.role === 'admin' || (user.role === 'encargado' ? n.manager : n.staff)) && (!n.register || place.type === 'caja') && (!n.needs || settings[n.needs] === '1'))

  useEffect(() => { refreshAdmin(); refreshAlerts() }, [])
  useShortcuts(Object.fromEntries(nav.slice(0, 9).map((n, i) => [`Ctrl+${i + 1}`, () => navigate(n.id)])))

  function navigate(id) {
    setScreen(id)
    refreshAdmin()
    refreshAlerts()
  }

  return (
    <div className="flex h-screen w-full bg-[#1A1A1A] overflow-hidden">
      <aside className="w-52 shrink-0 bg-[#111] flex flex-col border-r border-[#2A2A2A]">
        <div className="px-5 pt-5 pb-4 border-b border-[#2A2A2A]">
          <div className="flex items-center gap-2">
            <span className="text-[#C0392B] text-xl font-black">M</span>
            <span className="text-white font-bold text-base tracking-wide">eetware</span>
          </div>
          <p className="text-[#555] text-xs mt-0.5">Carnicería POS</p>
        </div>

        <nav className="flex flex-col gap-0.5 flex-1 px-2 py-3 overflow-y-auto">
          {nav.map(({ id, label, icon: Icon, badge, warn }, i) => {
            const count = badge ? alerts[badge] : 0
            const active = screen === id
            return (
              <button
                key={id}
                onClick={() => navigate(id)}
                className={`flex items-center gap-3 w-full px-3 py-2.5 rounded text-sm text-left transition-colors ${
                  active ? 'bg-[#C0392B] text-white font-medium' : 'text-[#888] hover:bg-[#222] hover:text-[#CCC]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1">{label}</span>
                {count > 0 && (
                  <span
                    title={warn ? 'Cortes con stock bajo o agotados' : 'Órdenes pendientes de cobro'}
                    className={`text-[11px] font-semibold min-w-[20px] text-center px-1.5 py-0.5 rounded-full ${
                      active ? 'bg-white/25 text-white' : warn ? 'bg-[#3A2E12] text-[#E0A030]' : 'bg-[#3A1A1A] text-[#E5533D]'
                    }`}
                  >
                    {count}
                  </span>
                )}
                {i < 9 && <span title={`Ctrl + ${i + 1}`} className="-ml-2"><Kbd>Ctrl {i + 1}</Kbd></span>}
              </button>
            )
          })}
        </nav>

        <div className="px-4 py-3 border-t border-[#2A2A2A]">
          <p className="text-white text-sm font-medium truncate">{user.name}</p>
          <p className="text-[#888] text-xs">{ROLE_LABELS[user.role]}</p>
          {place.type === 'caja' && (
            <p className={`text-xs mt-1 ${session ? 'text-[#4CAF50]' : 'text-[#888]'}`}>
              {place.register.name} · {session ? `abierta ${fmtTime(session.opened_at)}` : 'cerrada'}
            </p>
          )}
          <div className="flex gap-2 mt-3">
            {user.role === 'admin' && (
              <button onClick={changePlace} className="flex-1 py-2 rounded bg-[#222] hover:bg-[#333] text-[#CCC] text-sm">Cambiar</button>
            )}
            <button onClick={signOut} className="flex-1 py-2 rounded bg-[#222] hover:bg-[#333] text-[#CCC] text-sm">Salir</button>
          </div>
          <p className="text-[#333] text-[10px] mt-2">v{version}</p>
        </div>
      </aside>

      <main className="flex-1 overflow-hidden">
        <Screen navigate={navigate} />
      </main>
    </div>
  )
}
