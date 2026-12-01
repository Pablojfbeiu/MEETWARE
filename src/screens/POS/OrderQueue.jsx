import { useEffect, useRef, useState } from 'react'
import Kbd from '../../components/Kbd'
import { useShortcuts } from '../../utils/shortcuts'
import usePosStore from '../../stores/posStore'
import { fmt, fmtTime, fmtDeliver } from '../../utils/format'

const TYPE = { domicilio: 'Domicilio', recoger: 'Recoger' }

function beep() {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    o.frequency.value = 880
    o.connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.15)
  } catch {}
}

// Órdenes que mandan las tablas (y las guardadas) a esta caja. Tocar una la carga para cobrarla.
export default function OrderQueue({ registerId }) {
  const { loadOrder, editingOrder, cart } = usePosStore()
  const [queue, setQueue] = useState([])
  const [printing, setPrinting] = useState(null)
  const seen = useRef(null)

  useEffect(() => {
    let alive = true
    async function poll() {
      try {
        const q = await window.electronAPI.getOrderQueue(registerId)
        if (!alive) return
        const ids = new Set(q.map(o => o.id))
        if (seen.current && q.some(o => !seen.current.has(o.id))) beep()
        seen.current = ids
        setQueue(q)
      } catch {}
    }
    poll()
    const id = setInterval(poll, 4000)
    return () => { alive = false; clearInterval(id) }
  }, [registerId])

  async function take(order) {
    if (cart.length && !editingOrder && !window.confirm('Hay una venta en curso. ¿Dejarla y abrir esta orden?')) return
    loadOrder(await window.electronAPI.getSale(order.id))
  }

  async function reprint(order) {
    setPrinting(order.id)
    try {
      await window.electronAPI.printOrder(order.id)
      setQueue(await window.electronAPI.getOrderQueue(registerId))
    } catch (err) {
      alert(err.message)
    } finally {
      setPrinting(null)
    }
  }

  // F6 abre la primera orden que no esté ya en pantalla.
  const next = queue.find(o => o.id !== editingOrder?.id)
  useShortcuts({ F6: next ? () => take(next) : null })

  if (!queue.length) return null
  const unprinted = queue.filter(o => o.print_status === 'error')

  return (
    <>
    {unprinted.map(o => (
      <div key={o.id} className="shrink-0 bg-[#3A1A1A] px-4 py-2 flex items-center gap-3 text-sm text-white">
        <span className="flex-1">La orden <b className="font-mono">{o.folio.slice(-3)}</b> no se imprimió. {o.print_error}</span>
        <button onClick={() => reprint(o)} disabled={printing === o.id}
          className="shrink-0 px-4 py-1.5 rounded bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-50 font-semibold">
          {printing === o.id ? 'Imprimiendo...' : 'Imprimir de nuevo'}
        </button>
      </div>
    ))}
    <div className="shrink-0 border-b border-[#2A2A2A] bg-[#1C1710] px-4 py-2 flex items-center gap-2 overflow-x-auto">
      <span className="text-xs font-semibold text-[#E0A030] uppercase tracking-wider whitespace-nowrap">Por cobrar ({queue.length})</span>
      {queue.map(o => (
        <button key={o.id} onClick={() => take(o)}
          className={`shrink-0 text-left rounded-lg px-3 py-1.5 border transition-colors ${
            editingOrder?.id === o.id ? 'border-[#E0A030] bg-[#3A2E12]' : 'border-[#3A2E12] bg-[#241D12] hover:border-[#E0A030]'
          }`}>
          <span className="font-mono font-bold text-white">{o.folio.slice(-3)}</span>
          <span className="text-white font-mono ml-2">{fmt(o.total_cents)}</span>
          {o.id === next?.id && <Kbd>F6</Kbd>}
          {o.prep_status && (
            <span className={`ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
              o.prep_status === 'listo' ? 'bg-[#1A3A2A] text-[#4CAF50]' : 'bg-[#3A2E12] text-[#E0A030]'
            }`}>
              {o.prep_status === 'listo' ? 'Listo' : 'Preparando'}
            </span>
          )}
          <span className="block text-[11px] text-[#AA9]">
            {TYPE[o.order_type] ? `${TYPE[o.order_type]} · ${o.contact_name}` : o.station_name || 'Caja'}
            {o.prepared_by_name ? ` · ${o.prepared_by_name}` : ''} · {o.deliver_at ? fmtDeliver(o.deliver_at) : fmtTime(o.created_at)}
          </span>
        </button>
      ))}
    </div>
    </>
  )
}
