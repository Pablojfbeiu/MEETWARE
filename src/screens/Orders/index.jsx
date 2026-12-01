import { useEffect, useState } from 'react'
import useAppStore from '../../stores/appStore'
import SaleDetail from '../../components/SaleDetail'
import Kbd from '../../components/Kbd'
import { useShortcuts } from '../../utils/shortcuts'
import { Spinner, Empty, StatusBadge, PayBadge, Tabs, INPUT, BTN_PRIMARY } from '../../components/ui'
import { ClipboardIcon, PlusIcon, SearchIcon } from '../../components/icons'
import { fmt, fmtDate, fmtTime, today } from '../../utils/format'

const STATUS_TABS = [
  { id: '',          label: 'Todas' },
  { id: 'pending',   label: 'Pendientes' },
  { id: 'completed', label: 'Cobradas' },
  { id: 'cancelled', label: 'Canceladas' },
]

// Órdenes de venta: todo lo que se crea en caja, con fecha y hora, folio, referencia y total.
export default function Orders({ navigate }) {
  const pendingTotal = useAppStore(s => s.alerts.pendingOrders)
  const [filters, setFilters] = useState({ date: today(), time_from: '', time_to: '', status: '', search: '' })
  const [orders, setOrders]   = useState(null)
  const [openId, setOpenId]   = useState(null)

  useEffect(() => { load() }, [filters])

  async function load() {
    const { date, time_from, time_to, status, search } = filters
    setOrders(await window.electronAPI.getSales({
      date: date || undefined,
      time_from: time_from || undefined,
      time_to: time_to || undefined,
      status: status || undefined,
      search: search.trim() || undefined,
    }))
  }

  const set = (k, v) => setFilters(f => ({ ...f, [k]: v }))

  // Las pendientes de días anteriores también importan: al elegir la pestaña se quitan las fechas.
  function selectStatus(status) {
    setFilters(f => ({ ...f, status, ...(status === 'pending' ? { date: '', time_from: '', time_to: '' } : {}) }))
  }

  const live = (orders || []).filter(o => o.status !== 'cancelled')
  const sum = live.reduce((s, o) => s + o.total_cents, 0)

  useShortcuts({ F2: () => navigate('pos') })

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <div className="px-6 py-4 border-b border-[#2A2A2A] shrink-0">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-white font-bold text-lg">Órdenes de venta</h1>
            <p className="text-[#555] text-xs mt-0.5">
              {filters.date ? `Del ${fmtDate(filters.date)}` : 'Todas las fechas'}
              {(filters.time_from || filters.time_to) && ` · de ${filters.time_from || '00:00'} a ${filters.time_to || '23:59'}`}
            </p>
          </div>
          <button onClick={() => navigate('pos')} className={`${BTN_PRIMARY} flex items-center gap-2 text-sm px-4 py-2`}>
            <PlusIcon className="w-4 h-4" /> Nueva orden<Kbd>F2</Kbd>
          </button>
        </div>

        <div className="flex items-center gap-3 mt-4 flex-wrap">
          <Tabs
            tabs={STATUS_TABS.map(t => ({ ...t, count: t.id === 'pending' ? pendingTotal : 0 }))}
            value={filters.status}
            onChange={selectStatus}
          />
          <div className="flex items-center gap-2 ml-auto">
            <input type="date" value={filters.date} onChange={e => set('date', e.target.value)}
              aria-label="Fecha" className={`${INPUT} !w-auto !py-1.5`} />
            <input type="time" value={filters.time_from} onChange={e => set('time_from', e.target.value)}
              aria-label="Desde la hora" className={`${INPUT} !w-auto !py-1.5`} />
            <span className="text-[#555] text-xs">a</span>
            <input type="time" value={filters.time_to} onChange={e => set('time_to', e.target.value)}
              aria-label="Hasta la hora" className={`${INPUT} !w-auto !py-1.5`} />
            {(filters.date !== today() || filters.time_from || filters.time_to) && (
              <button onClick={() => setFilters(f => ({ ...f, date: today(), time_from: '', time_to: '' }))}
                className="text-xs text-[#C0392B] hover:underline whitespace-nowrap">Hoy</button>
            )}
            <div className="relative">
              <SearchIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#555]" />
              <input value={filters.search} onChange={e => set('search', e.target.value)}
                placeholder="Folio, referencia, cliente" className={`${INPUT} pl-8 !py-1.5 !w-56`} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-6 py-4">
        {!orders ? <Spinner /> : orders.length === 0 ? (
          <Empty icon={ClipboardIcon} title="Sin órdenes con estos filtros" />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left pb-3 font-medium">Fecha y hora</th>
                <th className="text-left pb-3 font-medium">Folio</th>
                <th className="text-left pb-3 font-medium">Referencia</th>
                <th className="text-left pb-3 font-medium">Cliente</th>
                <th className="text-left pb-3 font-medium">Caja</th>
                <th className="text-left pb-3 font-medium">Estado</th>
                <th className="text-right pb-3 font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F1F1F]">
              {orders.map(o => (
                <tr key={o.id} onClick={() => setOpenId(o.id)} className="hover:bg-[#1F1F1F] cursor-pointer">
                  <td className="py-3 text-[#888] whitespace-nowrap">
                    {fmtDate(o.created_at)} <span className="text-white font-mono ml-1">{fmtTime(o.created_at)}</span>
                  </td>
                  <td className="py-3 font-mono text-white">{o.folio}</td>
                  <td className="py-3 text-[#CCC] max-w-[220px] truncate">{o.reference || <span className="text-[#444]">—</span>}</td>
                  <td className="py-3 text-[#888]">{o.customer_name || '—'}</td>
                  <td className="py-3 text-[#666]">{o.register_name}</td>
                  <td className="py-3">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={o.status} />
                      {o.payment_method === 'credito' && <PayBadge method="credito" />}
                    </div>
                  </td>
                  <td className={`py-3 text-right font-mono ${o.status === 'cancelled' ? 'text-[#555] line-through' : 'text-white'}`}>
                    {fmt(o.total_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {orders && orders.length > 0 && (
        <div className="px-6 py-3 border-t border-[#2A2A2A] flex justify-between text-sm shrink-0 bg-[#161616]">
          <span className="text-[#666]">{orders.length} órdenes · {orders.length - live.length} canceladas</span>
          <span className="text-[#888]">Total (sin canceladas) <span className="text-white font-mono font-bold ml-2">{fmt(sum)}</span></span>
        </div>
      )}

      {openId && (
        <SaleDetail saleId={openId} navigate={navigate} onClose={() => setOpenId(null)} onChanged={load} />
      )}
    </div>
  )
}
