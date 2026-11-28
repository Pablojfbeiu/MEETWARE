import { useEffect, useState } from 'react'
import { Kpi, Spinner, Empty, INPUT } from '../../components/ui'
import { ChartIcon } from '../../components/icons'
import { fmt, fmtDate, fmtKg, today, daysAgo, PAY_COLORS, PAY_LABELS } from '../../utils/format'

const RANGES = [
  { id: 'today',  label: 'Hoy' },
  { id: 'week',   label: '7 días' },
  { id: 'month',  label: '30 días' },
  { id: 'custom', label: 'Personalizado' },
]

const pct = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0)

export default function Reports() {
  const [rangeId, setRangeId] = useState('today')
  const [customFrom, setFrom] = useState(daysAgo(7))
  const [customTo, setTo]     = useState(today())
  const [report, setReport]   = useState(null)
  const [loading, setLoading] = useState(false)
  const [sortBy, setSortBy]   = useState('total') // total | profit

  useEffect(() => { load() }, [rangeId, customFrom, customTo])

  async function load() {
    setLoading(true)
    try {
      if (rangeId === 'today') {
        setReport(await window.electronAPI.getDailyReport(today()))
      } else {
        const from = rangeId === 'week' ? daysAgo(6) : rangeId === 'month' ? daysAgo(29) : customFrom
        const to = rangeId === 'custom' ? customTo : today()
        setReport(await window.electronAPI.getRangeReport(from, to))
      }
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  const totalCents  = report?.total_cents     ?? 0
  const profitCents = report?.profit_cents    ?? 0
  const salesCount  = report?.sales_count     ?? 0
  const cancelCount = report?.cancelled_count ?? 0
  const avgCents    = salesCount > 0 ? Math.round(totalCents / salesCount) : 0
  const byPayment   = report?.by_payment      ?? []
  const byDay       = report?.by_day          ?? []
  const purchases   = report?.purchases
  const manualWaste = report?.manual_waste
  const topProducts = [...(report?.top_products ?? [])]
    .sort((a, b) => (sortBy === 'profit' ? b.profit_cents - a.profit_cents : b.total_cents - a.total_cents))
  const maxBar = Math.max(1, ...topProducts.map(p => (sortBy === 'profit' ? p.profit_cents : p.total_cents)))
  const costKnown = report?.top_products?.every(p => p.cost_known)

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <div className="px-6 py-4 border-b border-[#2A2A2A] shrink-0">
        <h1 className="text-white font-bold text-lg">Reportes</h1>
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          {RANGES.map(r => (
            <button key={r.id} onClick={() => setRangeId(r.id)}
              className={`px-3 py-1.5 rounded text-sm transition-colors ${
                rangeId === r.id ? 'bg-[#C0392B] text-white font-medium' : 'bg-[#222] text-[#777] hover:text-white'
              }`}>
              {r.label}
            </button>
          ))}
          {rangeId === 'custom' && (
            <div className="flex items-center gap-2 ml-2">
              <input type="date" value={customFrom} onChange={e => setFrom(e.target.value)} aria-label="Desde" className={`${INPUT} !w-auto !py-1`} />
              <span className="text-[#555] text-sm">a</span>
              <input type="date" value={customTo} onChange={e => setTo(e.target.value)} aria-label="Hasta" className={`${INPUT} !w-auto !py-1`} />
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        {loading && !report ? <Spinner /> : (
          <div className="space-y-6 max-w-6xl">
            <div className="grid grid-cols-4 gap-4">
              <Kpi label="Ventas totales" value={fmt(totalCents)} sub={`${salesCount} tickets`} accent />
              <Kpi
                label="Utilidad bruta"
                value={fmt(profitCents)}
                sub={totalCents > 0 ? `${pct(profitCents, totalCents).toFixed(1)}% de margen${costKnown === false ? ' · hay cortes sin costo' : ''}` : '—'}
                tone={profitCents < 0 ? 'bad' : profitCents > 0 ? 'good' : undefined}
              />
              <Kpi label="Ticket promedio" value={fmt(avgCents)} sub={salesCount > 0 ? 'por venta' : '—'} />
              <Kpi
                label="Canceladas"
                value={cancelCount}
                sub={salesCount + cancelCount > 0 ? `${pct(cancelCount, salesCount + cancelCount).toFixed(1)}% del total` : '—'}
                tone={cancelCount > 0 ? 'bad' : undefined}
              />
            </div>

            {byPayment.length > 0 && (
              <Section title="Forma de pago">
                <div className="grid grid-cols-4 gap-4">
                  {byPayment.map(p => {
                    const color = PAY_COLORS[p.payment_method] || '#888'
                    const share = pct(p.total_cents, totalCents).toFixed(0)
                    return (
                      <div key={p.payment_method} className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                          <span className="text-[#888] text-sm">{PAY_LABELS[p.payment_method] || p.payment_method}</span>
                        </div>
                        <p className="text-white text-xl font-bold font-mono">{fmt(p.total_cents)}</p>
                        <div className="mt-2 w-full bg-[#2A2A2A] rounded-full h-1">
                          <div className="h-1 rounded-full" style={{ width: `${share}%`, backgroundColor: color }} />
                        </div>
                        <p className="text-[#555] text-xs mt-1">{p.count} ventas · {share}%</p>
                      </div>
                    )
                  })}
                </div>
              </Section>
            )}

            {topProducts.length > 0 && (
              <Section
                title="Cortes que más dejan"
                action={
                  <div className="flex gap-1">
                    {[['total', 'Por venta'], ['profit', 'Por utilidad']].map(([id, label]) => (
                      <button key={id} onClick={() => setSortBy(id)}
                        className={`px-2 py-0.5 rounded text-xs ${sortBy === id ? 'bg-[#333] text-white' : 'text-[#666] hover:text-white'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                }
              >
                <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                        <th className="text-left px-4 py-3 font-medium">#</th>
                        <th className="text-left px-4 py-3 font-medium">Corte</th>
                        <th className="text-right px-4 py-3 font-medium">Cantidad</th>
                        <th className="text-right px-4 py-3 font-medium">Venta</th>
                        <th className="text-right px-4 py-3 font-medium">Costo</th>
                        <th className="text-right px-4 py-3 font-medium">Utilidad</th>
                        <th className="text-right px-4 py-3 font-medium">Margen</th>
                        <th className="px-4 py-3 w-32" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222]">
                      {topProducts.map((p, i) => {
                        const bar = pct(sortBy === 'profit' ? Math.max(0, p.profit_cents) : p.total_cents, maxBar)
                        return (
                          <tr key={p.product_id} className="hover:bg-[#222]">
                            <td className="px-4 py-3 text-[#555] font-mono text-xs">{i + 1}</td>
                            <td className="px-4 py-3">
                              <span className="text-white font-medium">{p.product_name}</span>
                              <span className="ml-2 text-xs text-[#555]">{p.unit}</span>
                            </td>
                            <td className="px-4 py-3 text-right text-[#888] font-mono text-xs">
                              {p.unit === 'kg' ? `${Number(p.total_qty).toFixed(3)} kg` : `${Number(p.total_qty).toFixed(0)} pza`}
                            </td>
                            <td className="px-4 py-3 text-right text-white font-mono">{fmt(p.total_cents)}</td>
                            <td className="px-4 py-3 text-right text-[#888] font-mono">{p.cost_known ? fmt(p.cost_cents) : <span className="text-xs text-[#555]">sin costo</span>}</td>
                            <td className={`px-4 py-3 text-right font-mono ${!p.cost_known ? 'text-[#555]' : p.profit_cents < 0 ? 'text-[#E5533D]' : 'text-[#4CAF50]'}`}>
                              {p.cost_known ? fmt(p.profit_cents) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right text-[#888] text-xs">
                              {p.cost_known ? `${pct(p.profit_cents, p.total_cents).toFixed(0)}%` : '—'}
                            </td>
                            <td className="px-4 py-3">
                              <div className="w-full bg-[#2A2A2A] rounded-full h-1.5">
                                <div className="h-1.5 rounded-full bg-[#C0392B]" style={{ width: `${bar}%` }} />
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {costKnown === false && (
                  <p className="text-xs text-[#555] mt-2">
                    "Sin costo": cortes vendidos antes de registrar su entrada de mercancía. El costo se calcula solo al registrar entradas.
                  </p>
                )}
              </Section>
            )}

            {(purchases?.count > 0 || manualWaste?.kg > 0) && (
              <Section title="Compras y mermas">
                <div className="grid grid-cols-4 gap-4">
                  <Kpi label="Entradas" value={purchases.count} sub={`${fmtKg(purchases.gross_kg, 1)} brutos`} />
                  <Kpi label="Costo de compras" value={fmt(purchases.cost_cents)} />
                  <Kpi label="Merma en despiece" value={fmtKg(purchases.waste_kg, 1)}
                    sub={`${pct(purchases.waste_kg, purchases.gross_kg).toFixed(1)}% del peso bruto`} tone={purchases.waste_kg > 0 ? 'warn' : undefined} />
                  <Kpi label="Merma en mostrador" value={fmtKg(manualWaste.kg, 2)}
                    sub={manualWaste.cost_cents ? `${fmt(manualWaste.cost_cents)} a costo` : 'producto echado a perder, recortes'} tone={manualWaste.kg > 0 ? 'bad' : undefined} />
                </div>
              </Section>
            )}

            {rangeId !== 'today' && byDay.length > 0 && (
              <Section title="Ventas por día">
                <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                        <th className="text-left px-4 py-3 font-medium">Fecha</th>
                        <th className="text-right px-4 py-3 font-medium">Ventas</th>
                        <th className="text-right px-4 py-3 font-medium">Total</th>
                        <th className="px-4 py-3 w-40" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222]">
                      {byDay.map(d => {
                        const maxCents = Math.max(...byDay.map(x => x.total_cents))
                        return (
                          <tr key={d.day} className="hover:bg-[#222]">
                            <td className="px-4 py-3 text-[#888]">{fmtDate(d.day)}</td>
                            <td className="px-4 py-3 text-right text-[#666]">{d.sales_count}</td>
                            <td className="px-4 py-3 text-right text-white font-mono">{fmt(d.total_cents)}</td>
                            <td className="px-4 py-3">
                              <div className="w-full bg-[#2A2A2A] rounded-full h-1.5">
                                <div className="h-1.5 rounded-full bg-[#C0392B]" style={{ width: `${pct(d.total_cents, maxCents)}%` }} />
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Section>
            )}

            {salesCount === 0 && cancelCount === 0 && !purchases?.count && (
              <Empty icon={ChartIcon} title="Sin movimientos en este período" />
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Section({ title, action, children }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-[#666] text-xs uppercase tracking-wider">{title}</h2>
        {action}
      </div>
      {children}
    </div>
  )
}
