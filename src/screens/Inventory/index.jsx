import { useState } from 'react'
import useAppStore from '../../stores/appStore'
import { Tabs } from '../../components/ui'
import Stock from './Stock'
import Entries from './Entries'
import Movements from './Movements'

export default function Inventory() {
  const role = useAppStore(s => s.user.role)
  return role === 'encargado' ? <ManagerEntries /> : <FullInventory />
}

// El encargado solo registra lo que llega: no ve existencias ni costos.
function ManagerEntries() {
  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <div className="px-6 py-4 border-b border-[#2A2A2A] shrink-0">
        <h1 className="text-white font-bold text-lg">Entradas de mercancía</h1>
        <p className="text-[#888] text-xs mt-0.5">Registra cada producto que llega y cuánto llegó.</p>
      </div>
      <div className="flex-1 overflow-auto px-6 py-5"><Entries /></div>
    </div>
  )
}

function FullInventory() {
  const lowStock = useAppStore(s => s.alerts.lowStock)
  const [tab, setTab] = useState('stock')
  const [openEntry, setOpenEntry] = useState(false)

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-white font-bold text-lg">Inventario</h1>
          <p className="text-[#555] text-xs mt-0.5">Se actualiza solo con cada venta, entrada, cancelación y merma.</p>
        </div>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'stock', label: 'Existencias', count: lowStock },
            { id: 'entries', label: 'Entradas' },
            { id: 'movements', label: 'Movimientos' },
          ]}
        />
      </div>
      <div className="flex-1 overflow-auto px-6 py-5">
        {tab === 'stock' && <Stock onNewEntry={() => { setTab('entries'); setOpenEntry(true) }} />}
        {tab === 'entries' && <Entries autoOpen={openEntry} onAutoOpened={() => setOpenEntry(false)} />}
        {tab === 'movements' && <Movements />}
      </div>
    </div>
  )
}
