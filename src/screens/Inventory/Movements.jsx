import { useEffect, useState } from 'react'
import { Spinner, Empty, INPUT } from '../../components/ui'
import { BoxIcon } from '../../components/icons'
import { fmtQty, fmtDateTime, daysAgo, today } from '../../utils/format'

const TYPES = {
  inicial:     { label: 'Inicial',     cls: 'bg-[#2A2A2A] text-[#888]' },
  entrada:     { label: 'Entrada',     cls: 'bg-[#1A3A2A] text-[#4CAF50]' },
  venta:       { label: 'Venta',       cls: 'bg-[#1A2A3A] text-[#42A5F5]' },
  cancelacion: { label: 'Cancelación', cls: 'bg-[#2A1F3A] text-[#B39DDB]' },
  ajuste:      { label: 'Ajuste',      cls: 'bg-[#3A2E12] text-[#E0A030]' },
  merma:       { label: 'Merma',       cls: 'bg-[#3A1A1A] text-[#E5533D]' },
}

// Kardex: cada cambio de existencia, de dónde vino y cómo quedó.
export default function Movements() {
  const [products, setProducts] = useState([])
  const [filters, setFilters]   = useState({ product_id: '', type: '', from: daysAgo(6), to: today() })
  const [rows, setRows]         = useState(null)

  useEffect(() => { window.electronAPI.getProducts().then(setProducts) }, [])
  useEffect(() => { load() }, [filters])

  async function load() {
    setRows(await window.electronAPI.getMovements({
      product_id: filters.product_id ? Number(filters.product_id) : undefined,
      type: filters.type || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
    }))
  }

  const set = (k, v) => setFilters(f => ({ ...f, [k]: v }))

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <select value={filters.product_id} onChange={e => set('product_id', e.target.value)} className={`${INPUT} !w-56`}>
          <option value="">Todos los cortes</option>
          {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={filters.type} onChange={e => set('type', e.target.value)} className={`${INPUT} !w-52`}>
          <option value="">Todos los movimientos</option>
          {Object.entries(TYPES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
        </select>
        <input type="date" value={filters.from} max={filters.to} onChange={e => set('from', e.target.value)} aria-label="Desde" className={`${INPUT} !w-auto`} />
        <span className="text-[#555] text-sm">a</span>
        <input type="date" value={filters.to} min={filters.from} onChange={e => set('to', e.target.value)} aria-label="Hasta" className={`${INPUT} !w-auto`} />
      </div>

      {!rows ? <Spinner /> : rows.length === 0 ? (
        <Empty icon={BoxIcon} title="Sin movimientos en este periodo" />
      ) : (
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left px-4 py-3 font-medium">Fecha y hora</th>
                <th className="text-left px-4 py-3 font-medium">Corte</th>
                <th className="text-left px-4 py-3 font-medium">Movimiento</th>
                <th className="text-right px-4 py-3 font-medium">Cantidad</th>
                <th className="text-right px-4 py-3 font-medium">Quedó</th>
                <th className="text-left px-4 py-3 font-medium">Referencia / motivo</th>
                <th className="text-left px-4 py-3 font-medium">Usuario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222]">
              {rows.map(m => (
                <tr key={m.id} className="hover:bg-[#222]">
                  <td className="px-4 py-2.5 text-[#888] whitespace-nowrap">{fmtDateTime(m.created_at)}</td>
                  <td className="px-4 py-2.5 text-white">{m.product_name}</td>
                  <td className="px-4 py-2.5">
                    <span className={`text-xs px-2 py-0.5 rounded font-medium ${TYPES[m.type]?.cls}`}>{TYPES[m.type]?.label || m.type}</span>
                  </td>
                  <td className={`px-4 py-2.5 text-right font-mono ${m.quantity < 0 ? 'text-[#E5533D]' : 'text-[#4CAF50]'}`}>
                    {m.quantity > 0 ? '+' : ''}{fmtQty(m.quantity, m.unit)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-white">{fmtQty(m.stock_after, m.unit)}</td>
                  <td className="px-4 py-2.5 text-[#888] max-w-[260px] truncate">
                    {[m.ref_label, m.reason].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td className="px-4 py-2.5 text-[#666]">{m.user_name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
