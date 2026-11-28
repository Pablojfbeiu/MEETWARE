import { useEffect, useState } from 'react'
import SaleDetail from '../../components/SaleDetail'
import { Spinner, Empty, PayBadge, Kpi, INPUT } from '../../components/ui'
import { ReceiptIcon, SearchIcon } from '../../components/icons'
import { fmt, fmtDate, today, daysAgo, PAY_LABELS } from '../../utils/format'

const RANGES = [
  { id: 'today',     label: 'Hoy',     from: () => today(),     to: () => today() },
  { id: 'yesterday', label: 'Ayer',    from: () => daysAgo(1),  to: () => daysAgo(1) },
  { id: 'week',      label: '7 días',  from: () => daysAgo(6),  to: () => today() },
  { id: 'month',     label: '30 días', from: () => daysAgo(29), to: () => today() },
]

// Ventas de mostrador: lo cobrado (incluye crédito), sumado por día y forma de pago.
export default function Sales({ navigate }) {
  const [from, setFrom]       = useState(today())
  const [to, setTo]           = useState(today())
  const [method, setMethod]   = useState('')
  const [search, setSearch]   = useState('')
  const [sales, setSales]     = useState(null)
  const [openId, setOpenId]   = useState(null)

  useEffect(() => { load() }, [from, to, search])

  async function load() {
    setSales(await window.electronAPI.getSales({
      from, to, date_field: 'completed', status: 'completed', search: search.trim() || undefined,
    }))
  }

  function pickRange(r) {
    setFrom(r.from())
    setTo(r.to())
  }

  const all = sales || []
  const rows = method ? all.filter(s => s.payment_method === method) : all
  const byMethod = Object.fromEntries(Object.keys(PAY_LABELS).map(m => [
    m, all.filter(s => s.payment_method === m).reduce((t, s) => t + s.total_cents, 0),
  ]))
  const total = all.reduce((t, s) => t + s.total_cents, 0)
  const activeRange = RANGES.find(r => r.from() === from && r.to() === to)?.id

  // Totales por día (para rangos de varios días)
  const days = {}
  for (const s of rows) {
    const d = (s.completed_at || s.created_at).slice(0, 10)
    days[d] = (days[d] || 0) + s.total_cents
  }

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <div className="px-6 py-4 border-b border-[#2A2A2A] shrink-0">
        <h1 className="text-white font-bold text-lg">Ventas de mostrador</h1>
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          {RANGES.map(r => (
            <button key={r.id} onClick={() => pickRange(r)}
              className={`px-3 py-1.5 rounded text-sm transition-colors ${
                activeRange === r.id ? 'bg-[#C0392B] text-white font-medium' : 'bg-[#222] text-[#777] hover:text-white'
              }`}>
              {r.label}
            </button>
          ))}
          <div className="flex items-center gap-2 ml-2">
            <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} aria-label="Desde" className={`${INPUT} !w-auto !py-1.5`} />
            <span className="text-[#555] text-sm">a</span>
            <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} aria-label="Hasta" className={`${INPUT} !w-auto !py-1.5`} />
          </div>
          <div className="relative ml-auto">
            <SearchIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#555]" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Folio, referencia, cliente" className={`${INPUT} pl-8 !py-1.5 !w-56`} />
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
        <div className="grid grid-cols-5 gap-3">
          <Kpi label="Total vendido" value={fmt(total)} sub={`${all.length} tickets`} accent />
          {Object.entries(PAY_LABELS).map(([m, label]) => (
            <button key={m} onClick={() => setMethod(method === m ? '' : m)} className="text-left">
              <div className={`rounded-lg p-4 border bg-[#1E1E1E] transition-colors ${method === m ? 'border-white/40' : 'border-[#2A2A2A] hover:border-[#444]'}`}>
                <p className="text-[#666] text-xs uppercase tracking-wider mb-1">{label}</p>
                <p className={`text-xl font-bold font-mono ${m === 'credito' && byMethod[m] ? 'text-[#E0A030]' : 'text-white'}`}>{fmt(byMethod[m])}</p>
                <p className="text-[#555] text-xs mt-1">{all.filter(s => s.payment_method === m).length} ventas</p>
              </div>
            </button>
          ))}
        </div>

        {!sales ? <Spinner /> : rows.length === 0 ? (
          <Empty icon={ReceiptIcon} title="Sin ventas en este periodo" />
        ) : (
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                  <th className="text-left px-4 py-3 font-medium">Fecha</th>
                  <th className="text-left px-4 py-3 font-medium">Folio</th>
                  <th className="text-left px-4 py-3 font-medium">Referencia</th>
                  <th className="text-left px-4 py-3 font-medium">Cliente</th>
                  <th className="text-left px-4 py-3 font-medium">Forma de pago</th>
                  <th className="text-right px-4 py-3 font-medium">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#222]">
                {rows.map(s => (
                  <tr key={s.id} onClick={() => setOpenId(s.id)} className="hover:bg-[#222] cursor-pointer">
                    <td className="px-4 py-2.5 text-[#888]">{fmtDate(s.completed_at || s.created_at)}</td>
                    <td className="px-4 py-2.5 font-mono text-white">{s.folio}</td>
                    <td className="px-4 py-2.5 text-[#CCC] max-w-[220px] truncate">{s.reference || <span className="text-[#444]">—</span>}</td>
                    <td className="px-4 py-2.5 text-[#888]">{s.customer_name || '—'}</td>
                    <td className="px-4 py-2.5"><PayBadge method={s.payment_method} /></td>
                    <td className="px-4 py-2.5 text-right font-mono text-white">{fmt(s.total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {from !== to && Object.keys(days).length > 1 && (
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4">
            <h2 className="text-[#666] text-xs uppercase tracking-wider mb-3">Total por día</h2>
            <div className="grid grid-cols-4 gap-x-6 gap-y-1.5 text-sm">
              {Object.entries(days).sort().reverse().map(([d, cents]) => (
                <div key={d} className="flex justify-between">
                  <span className="text-[#888]">{fmtDate(d)}</span>
                  <span className="text-white font-mono">{fmt(cents)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="px-6 py-3 border-t border-[#2A2A2A] flex justify-between text-sm shrink-0 bg-[#161616]">
        <span className="text-[#666]">
          {rows.length} ventas{method ? ` con ${PAY_LABELS[method].toLowerCase()}` : ''}
          {from === to ? ` · ${fmtDate(from)}` : ` · ${fmtDate(from)} – ${fmtDate(to)}`}
        </span>
        <span className="text-[#888]">
          Suma <span className="text-white font-mono font-bold ml-2">{fmt(rows.reduce((t, s) => t + s.total_cents, 0))}</span>
        </span>
      </div>

      {openId && <SaleDetail saleId={openId} navigate={navigate} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  )
}
