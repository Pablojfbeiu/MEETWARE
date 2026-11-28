import { useEffect, useState } from 'react'
import usePosStore from '../../stores/posStore'
import { Modal, Field, ErrorText, Spinner, Empty, Kpi, INPUT, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'
import { BoxIcon, SearchIcon, ScaleIcon, TrashIcon } from '../../components/icons'
import { fmt, fmtQty, fmtKg, fmtDateTime } from '../../utils/format'
import { refreshAlerts } from '../../utils/session'

const STATUS = {
  ok:      { label: 'OK',         cls: 'bg-[#1A3A2A] text-[#4CAF50]' },
  bajo:    { label: 'Stock bajo', cls: 'bg-[#3A2E12] text-[#E0A030]' },
  agotado: { label: 'Agotado',    cls: 'bg-[#3A1A1A] text-[#E5533D]' },
}

// Existencias en tiempo real: cada venta, entrada, cancelación y ajuste las mueve solas.
export default function Stock({ onNewEntry }) {
  const userId = usePosStore(s => s.session?.user_id ?? null)
  const [rows, setRows]       = useState(null)
  const [search, setSearch]   = useState('')
  const [onlyAlerts, setOnlyAlerts] = useState(false)
  const [modal, setModal]     = useState(null) // { kind: 'count' | 'waste' | 'min', product }

  useEffect(() => { load() }, [])

  async function load() {
    setRows(await window.electronAPI.getStock())
  }

  async function done() {
    setModal(null)
    await load()
    refreshAlerts()
  }

  if (!rows) return <Spinner />

  const alerts = rows.filter(r => r.status !== 'ok' && (r.has_activity || r.stock !== 0))
  const visible = rows.filter(r =>
    (!onlyAlerts || alerts.includes(r)) &&
    (r.name.toLowerCase().includes(search.toLowerCase()) || (r.category || '').toLowerCase().includes(search.toLowerCase()))
  )
  const inStock = rows.filter(r => r.stock > 0)
  const kgOnHand = inStock.filter(r => r.unit === 'kg').reduce((s, r) => s + r.stock, 0)
  const costValue = rows.reduce((s, r) => s + r.cost_value_cents, 0)
  const saleValue = rows.reduce((s, r) => s + r.value_cents, 0)
  const lastEntry = rows.map(r => r.last_entry_at).filter(Boolean).sort().pop()

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-4">
        <Kpi label="Cortes con existencia" value={`${inStock.length}`} sub={`de ${rows.length} en catálogo`} />
        <Kpi label="Por surtir" value={alerts.length} sub="agotados o con stock bajo" tone={alerts.length ? 'warn' : 'good'} />
        <Kpi label="Kg en inventario" value={fmtKg(kgOnHand, 1)} sub={`valor venta ~${fmt(saleValue)}`} />
        <Kpi label="Valor a costo" value={fmt(costValue)} sub={lastEntry ? `última entrada ${fmtDateTime(lastEntry)}` : 'sin entradas aún'} accent />
      </div>

      <div className="flex items-center gap-3">
        <div className="relative w-72">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#555]" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar corte o categoría..."
            className={`${INPUT} pl-9`} />
        </div>
        <label className="flex items-center gap-2 text-sm text-[#888] cursor-pointer select-none">
          <input type="checkbox" checked={onlyAlerts} onChange={e => setOnlyAlerts(e.target.checked)} className="accent-[#C0392B]" />
          Solo por surtir
        </label>
        <p className="text-[#555] text-xs ml-auto">
          Mínimo <span className="text-[#888]">auto</span> = 2 días de venta promedio. Ajústalo tocando el valor.
        </p>
      </div>

      {visible.length === 0 ? (
        <Empty icon={BoxIcon} title={rows.length ? 'Nada que mostrar con estos filtros' : 'Sin cortes en catálogo'}>
          {!rows.length ? null : onlyAlerts && <p className="text-xs text-[#4CAF50]">Todo surtido ✓</p>}
        </Empty>
      ) : (
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left px-4 py-3 font-medium">Corte</th>
                <th className="text-right px-4 py-3 font-medium">Existencia</th>
                <th className="text-right px-4 py-3 font-medium">Mínimo</th>
                <th className="text-right px-4 py-3 font-medium">Venta / día</th>
                <th className="text-right px-4 py-3 font-medium">Alcanza</th>
                <th className="text-right px-4 py-3 font-medium">Costo</th>
                <th className="text-right px-4 py-3 font-medium">Valor</th>
                <th className="text-center px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222]">
              {visible.map(p => (
                <tr key={p.id} className="hover:bg-[#222]">
                  <td className="px-4 py-2.5">
                    <span className="text-white font-medium">{p.name}</span>
                    {p.category && <span className="ml-2 text-xs text-[#555]">{p.category}</span>}
                  </td>
                  <td className={`px-4 py-2.5 text-right font-mono ${p.stock < 0 ? 'text-[#E5533D]' : 'text-white'}`}>
                    {fmtQty(p.stock, p.unit)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button onClick={() => setModal({ kind: 'min', product: p })} className="font-mono text-[#888] hover:text-white hover:underline">
                      {p.effective_min > 0 ? fmtQty(p.effective_min, p.unit) : '—'}
                    </button>
                    {p.min_is_auto && p.effective_min > 0 && <span className="ml-1 text-[10px] text-[#555] uppercase">auto</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[#888]">
                    {p.avg_daily > 0 ? fmtQty(p.avg_daily, p.unit) : '—'}
                  </td>
                  <td className={`px-4 py-2.5 text-right whitespace-nowrap ${p.days_left != null && p.days_left < 1 ? 'text-[#E5533D]' : 'text-[#888]'}`}>
                    {p.days_left == null ? '—' : p.days_left < 1 ? 'hoy' : `~${p.days_left} días`}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[#888]">
                    {p.cost_cents > 0 ? `${fmt(p.cost_cents)}/${p.unit}` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-white">
                    {fmt(p.cost_cents > 0 ? p.cost_value_cents : p.value_cents)}
                  </td>
                  <td className="px-4 py-2.5 text-center whitespace-nowrap">
                    {p.status === 'agotado' && !p.has_activity ? (
                      <span className="text-xs px-2 py-0.5 rounded font-medium bg-[#2A2A2A] text-[#888]" title="Aún sin entradas ni ventas">Sin registrar</span>
                    ) : (
                      <span className={`text-xs px-2 py-0.5 rounded font-medium ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      <button onClick={() => setModal({ kind: 'count', product: p })} title="Conteo físico"
                        className="p-1.5 rounded text-[#888] hover:text-white hover:bg-[#2A2A2A]">
                        <ScaleIcon className="w-4 h-4" />
                      </button>
                      <button onClick={() => setModal({ kind: 'waste', product: p })} title="Registrar merma"
                        className="p-1.5 rounded text-[#888] hover:text-[#E5533D] hover:bg-[#3A1A1A]">
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {alerts.length > 0 && !onlyAlerts && (
        <div className="flex items-center justify-between bg-[#3A2E12]/40 border border-[#3A2E12] rounded-lg px-4 py-3">
          <p className="text-sm text-[#E0A030]">
            {alerts.length} corte(s) por surtir: {alerts.slice(0, 5).map(a => a.name).join(', ')}{alerts.length > 5 ? '…' : ''}
          </p>
          <button onClick={onNewEntry} className={`${BTN_SECONDARY} px-3 py-1.5 text-xs`}>Registrar entrada</button>
        </div>
      )}

      {modal?.kind === 'count' && <CountModal product={modal.product} userId={userId} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'waste' && <WasteModal product={modal.product} userId={userId} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'min' && <MinModal product={modal.product} onClose={() => setModal(null)} onDone={done} />}
    </div>
  )
}

function useSubmit(onDone) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(fn) {
    setBusy(true)
    setError('')
    try { await fn(); await onDone() } catch (err) { setError(err.message); setBusy(false) }
  }
  return { busy, error, run }
}

function CountModal({ product, userId, onClose, onDone }) {
  const [counted, setCounted] = useState('')
  const [reason, setReason]   = useState('')
  const { busy, error, run }  = useSubmit(onDone)
  const value = parseFloat(counted)
  const diff = Number.isFinite(value) ? Math.round((value - product.stock) * 1000) / 1000 : null

  return (
    <Modal title={`Conteo físico · ${product.name}`} subtitle={`El sistema dice: ${fmtQty(product.stock, product.unit)}`}
      onClose={busy ? null : onClose}
      footer={
        <button disabled={busy || counted === '' || !(value >= 0)} className={`${BTN_PRIMARY} w-full py-2.5 text-sm`}
          onClick={() => run(() => window.electronAPI.adjustStock({ product_id: product.id, counted: value, reason, user_id: userId }))}>
          {busy ? 'Guardando...' : 'Ajustar existencia'}
        </button>
      }>
      <div className="p-5 space-y-4">
        <Field label={`Existencia real (${product.unit})`} hint="Pesa o cuenta lo que hay en la vitrina y cámara.">
          <input autoFocus type="number" step={product.unit === 'kg' ? '0.001' : '1'} min="0" value={counted}
            onChange={e => setCounted(e.target.value)} className={`${INPUT} font-mono text-lg`} placeholder="0.000" />
        </Field>
        {diff != null && diff !== 0 && (
          <p className={`text-sm rounded px-3 py-2 ${diff < 0 ? 'bg-[#3A1A1A] text-[#E5533D]' : 'bg-[#1A2A3A] text-[#42A5F5]'}`}>
            Diferencia: {diff > 0 ? '+' : ''}{fmtQty(diff, product.unit)}
            {product.cost_cents > 0 && ` (${fmt(Math.round(Math.abs(diff) * product.cost_cents))} a costo)`}
          </p>
        )}
        <Field label="Motivo (opcional)">
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Conteo físico" className={INPUT} />
        </Field>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}

const WASTE_REASONS = ['Se echó a perder', 'Recorte / limpieza', 'Devolución de cliente', 'Consumo interno']

function WasteModal({ product, userId, onClose, onDone }) {
  const [qty, setQty]       = useState('')
  const [reason, setReason] = useState('')
  const { busy, error, run } = useSubmit(onDone)
  const value = parseFloat(qty)

  return (
    <Modal title={`Merma · ${product.name}`} subtitle={`Existencia actual: ${fmtQty(product.stock, product.unit)}`}
      onClose={busy ? null : onClose}
      footer={
        <button disabled={busy || !(value > 0) || !reason.trim()} className={`${BTN_PRIMARY} w-full py-2.5 text-sm`}
          onClick={() => run(() => window.electronAPI.registerWaste({ product_id: product.id, quantity: value, reason, user_id: userId }))}>
          {busy ? 'Guardando...' : 'Registrar merma'}
        </button>
      }>
      <div className="p-5 space-y-4">
        <Field label={`Cantidad perdida (${product.unit})`}>
          <input autoFocus type="number" step={product.unit === 'kg' ? '0.001' : '1'} min="0" value={qty}
            onChange={e => setQty(e.target.value)} className={`${INPUT} font-mono text-lg`} placeholder="0.000" />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {WASTE_REASONS.map(r => (
            <button key={r} onClick={() => setReason(r)}
              className={`px-2.5 py-1 rounded text-xs ${reason === r ? 'bg-[#C0392B] text-white' : 'bg-[#252525] text-[#888] hover:text-white'}`}>
              {r}
            </button>
          ))}
        </div>
        <Field label="Motivo">
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="¿Qué pasó?" className={INPUT} />
        </Field>
        {value > 0 && product.cost_cents > 0 && (
          <p className="text-xs text-[#888]">Pérdida estimada a costo: <span className="text-[#E5533D] font-mono">{fmt(Math.round(value * product.cost_cents))}</span></p>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}

function MinModal({ product, onClose, onDone }) {
  const [min, setMin] = useState(product.min_stock > 0 ? String(product.min_stock) : '')
  const { busy, error, run } = useSubmit(onDone)

  return (
    <Modal title={`Stock mínimo · ${product.name}`}
      subtitle={product.avg_daily > 0 ? `Se vende en promedio ${fmtQty(product.avg_daily, product.unit)} al día` : 'Aún sin historial de venta'}
      onClose={busy ? null : onClose}
      footer={
        <button disabled={busy} className={`${BTN_PRIMARY} w-full py-2.5 text-sm`}
          onClick={() => run(() => window.electronAPI.updateProduct(product.id, { min_stock: parseFloat(min) || 0 }))}>
          {busy ? 'Guardando...' : 'Guardar'}
        </button>
      }>
      <div className="p-5 space-y-4">
        <Field label={`Mínimo (${product.unit})`} hint="Déjalo vacío o en 0 para que el sistema lo calcule solo con la venta promedio.">
          <input autoFocus type="number" step="0.5" min="0" value={min} onChange={e => setMin(e.target.value)}
            className={`${INPUT} font-mono`} placeholder="automático" />
        </Field>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}
