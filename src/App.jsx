import { useEffect, useState } from 'react'
import POS from './screens/POS'
import Orders from './screens/Orders'
import Sales from './screens/Sales'
import CashClose from './screens/CashClose'
import Inventory from './screens/Inventory'
import Reports from './screens/Reports'
import Catalog from './screens/Catalog'
import Customers from './screens/Customers'
import Settings from './screens/Settings'
import usePosStore from './stores/posStore'
import useAppStore from './stores/appStore'
import { restoreSession, refreshAlerts, refreshSettings } from './utils/session'
import { refreshAdmin } from './components/AdminGate'
import { fmtTime, syncClock } from './utils/format'
import {
  CashIcon, ClipboardIcon, ReceiptIcon, LockIcon, BoxIcon, UsersIcon, ChartIcon, MeatIcon, GearIcon,
} from './components/icons'

const NAV = [
  { id: 'pos',       label: 'Caja',          icon: CashIcon },
  { id: 'orders',    label: 'Órdenes',       icon: ClipboardIcon, badge: 'pendingOrders' },
  { id: 'sales',     label: 'Ventas',        icon: ReceiptIcon },
  { id: 'closings',  label: 'Cierres',       icon: LockIcon },
  { id: 'inventory', label: 'Inventario',    icon: BoxIcon, badge: 'lowStock', warn: true },
  { id: 'customers', label: 'Clientes',      icon: UsersIcon },
  { id: 'reports',   label: 'Reportes',      icon: ChartIcon },
  { id: 'catalog',   label: 'Catálogo',      icon: MeatIcon },
  { id: 'settings',  label: 'Configuración', icon: GearIcon },
]

const SCREENS = {
  pos: POS, orders: Orders, sales: Sales, closings: CashClose, inventory: Inventory,
  customers: Customers, reports: Reports, catalog: Catalog, settings: Settings,
}

export default function App() {
  const [screen, setScreen] = useState('pos')
  const [ready, setReady]   = useState(false)
  const session = usePosStore(s => s.session)
  const alerts  = useAppStore(s => s.alerts)
  const Screen = SCREENS[screen]

  useEffect(() => {
    const sync = () => window.electronAPI.getNow().then(syncClock).catch(() => {})
    Promise.all([sync(), restoreSession().catch(() => {}), refreshSettings(), refreshAlerts()])
      .finally(() => setReady(true))
    const id = setInterval(() => { sync(); refreshAlerts() }, 60000)
    return () => clearInterval(id)
  }, [])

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
          {NAV.map(({ id, label, icon: Icon, badge, warn }) => {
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
              </button>
            )
          })}
        </nav>

        <div className="px-4 py-3 border-t border-[#2A2A2A]">
          {session ? (
            <div className="text-xs">
              <p className="text-[#4CAF50] flex items-center gap-1.5 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[#4CAF50]" />
                {session.register_name}
              </p>
              <p className="text-[#666] mt-0.5 truncate">{session.user_name} · desde {fmtTime(session.opened_at)}</p>
            </div>
          ) : (
            <p className="text-[#555] text-xs">Sin caja abierta</p>
          )}
          <p className="text-[#333] text-[10px] mt-2">v0.4.0</p>
        </div>
      </aside>

      <main className="flex-1 overflow-hidden">
        {ready ? <Screen navigate={navigate} /> : null}
      </main>
    </div>
  )
}
