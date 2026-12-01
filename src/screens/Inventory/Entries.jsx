import { Fragment, useEffect, useRef, useState } from 'react'
import Kbd from '../../components/Kbd'
import ProductPicker from '../../components/ProductPicker'
import { useShortcuts } from '../../utils/shortcuts'
import useAppStore from '../../stores/appStore'
import { Modal, Field, ErrorText, Spinner, Empty, MoneyInput, INPUT, BTN_PRIMARY } from '../../components/ui'
import { PlusIcon, XIcon, BoxIcon, ChevronIcon } from '../../components/icons'
import { fmt, fmtDateTime, fmtKg, fmtQty, toCents } from '../../utils/format'
import { refreshAlerts } from '../../utils/session'

let lastKey = 0
const newItem = () => ({ key: ++lastKey, product_id: '', quantity: '', cost: '' })
const emptyForm = () => ({ supplier: '', notes: '', items: [newItem()] })

// "32.5 kg · 40 pza": kilos y piezas no se suman entre sí.
function amounts(items) {
  const sum = (isKg) => items.reduce((s, i) => s + ((i.unit === 'kg') === isKg ? Number(i.quantity) || 0 : 0), 0)
  const kg = sum(true)
  const pieces = sum(false)
  return [kg > 0 && fmtKg(kg), pieces > 0 && `${pieces} pza`].filter(Boolean).join(' · ') || '—'
}

// Entradas de mercancía: cada producto se captura a mano con lo que llegó.
export default function Entries({ autoOpen = false, onAutoOpened }) {
  const costs = useAppStore(s => s.user.role === 'admin') // los costos son solo del dueño
  const COLS = costs ? 'grid-cols-[1fr_130px_130px_100px_24px]' : 'grid-cols-[1fr_160px_24px]'
  const [products, setProducts]     = useState([])
  const [purchases, setPurchases]   = useState(null)
  const [showModal, setShowModal]   = useState(false)
  const [form, setForm]             = useState(emptyForm)
  const [saving, setSaving]         = useState(false)
  const [error, setError]           = useState('')
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => { loadData() }, [])
  useEffect(() => {
    if (autoOpen) { openModal(); onAutoOpened?.() }
  }, [autoOpen])

  async function loadData() {
    const [ps, prods] = await Promise.all([window.electronAPI.getPurchases({}), window.electronAPI.getProducts()])
    setPurchases(ps)
    setProducts(prods)
  }

  function openModal() {
    setForm(emptyForm())
    setError('')
    setShowModal(true)
  }

  const qtyInputs = useRef({})
  useShortcuts({ F2: openModal })

  // Enter en el último renglón agrega otro y deja listo su buscador.
  function nextRow(e, idx) {
    if (e.key !== 'Enter' || e.repeat) return
    e.preventDefault()
    const it = form.items[idx]
    if (it.product_id && parseFloat(it.quantity) > 0 && idx === form.items.length - 1) addItem()
  }

  const setField = (field, value) => setForm(f => ({ ...f, [field]: value }))
  const addItem = () => setForm(f => ({ ...f, items: [...f.items, newItem()] }))
  const removeItem = (idx) => setForm(f => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))
  const updateItem = (idx, field, value) =>
    setForm(f => ({ ...f, items: f.items.map((item, i) => i === idx ? { ...item, [field]: value } : item) }))

  const byId = Object.fromEntries(products.map(p => [String(p.id), p]))
  const lines = form.items.map(i => ({
    ...i,
    unit: byId[i.product_id]?.unit,
    total: Math.round((parseFloat(i.quantity) || 0) * toCents(i.cost)),
  }))
  // Un renglón vacío se ignora; uno a medias no deja guardar, para que no se pierda nada.
  const filled = lines.filter(i => i.product_id || i.quantity || i.cost)
  const incomplete = filled.some(i => !i.product_id || !(parseFloat(i.quantity) > 0))
  const canSave = filled.length > 0 && !incomplete

  async function handleSave() {
    setSaving(true)
    setError('')
    try {
      await window.electronAPI.registerPurchase({
        supplier: form.supplier,
        notes: form.notes,
        items: filled.map(i => ({
          product_id: Number(i.product_id),
          quantity: parseFloat(i.quantity),
          unit_cost_cents: i.cost === '' ? null : toCents(i.cost),
        })),
      })
      setShowModal(false)
      await loadData()
      refreshAlerts()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[#555] text-sm">{purchases ? `${purchases.length} entradas registradas` : ''}</p>
        <button onClick={openModal} className={`${BTN_PRIMARY} flex items-center gap-2 text-sm px-4 py-2`}>
          <PlusIcon className="w-4 h-4" /> Nueva entrada<Kbd>F2</Kbd>
        </button>
      </div>

      {!purchases ? <Spinner /> : purchases.length === 0 ? (
        <Empty icon={BoxIcon} title="Sin entradas registradas">
          <button onClick={openModal} className="text-[#C0392B] text-sm hover:underline">Registrar primera entrada</button>
        </Empty>
      ) : (
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left px-4 py-3 font-medium">Fecha</th>
                <th className="text-left px-4 py-3 font-medium">Proveedor</th>
                <th className="text-left px-4 py-3 font-medium">Registró</th>
                <th className="text-right px-4 py-3 font-medium">Productos</th>
                <th className="text-right px-4 py-3 font-medium">Cantidad</th>
                {costs && <th className="text-right px-4 py-3 font-medium">Costo</th>}
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {purchases.map(p => (
                <Fragment key={p.id}>
                  <tr className="border-b border-[#222] hover:bg-[#222] cursor-pointer"
                    onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}>
                    <td className="px-4 py-3 text-[#888]">{fmtDateTime(p.created_at)}</td>
                    <td className="px-4 py-3 text-white">
                      {p.supplier || '—'}
                      {p.piece_type !== 'Entrada' && <span className="ml-2 text-xs text-[#555]">{p.piece_type}</span>}
                    </td>
                    <td className="px-4 py-3 text-[#666]">{p.created_by_name || '—'}</td>
                    <td className="px-4 py-3 text-right text-[#888]">{p.items.length}</td>
                    <td className="px-4 py-3 text-right text-white font-mono">{amounts(p.items)}</td>
                    {costs && <td className="px-4 py-3 text-right text-white font-mono">{p.total_cost_cents > 0 ? fmt(p.total_cost_cents) : '—'}</td>}
                    <td className="px-4 py-3">
                      <ChevronIcon className={`w-4 h-4 text-[#555] transition-transform ${expandedId === p.id ? 'rotate-180' : ''}`} />
                    </td>
                  </tr>
                  {expandedId === p.id && (
                    <tr>
                      <td colSpan={costs ? 7 : 6} className="bg-[#161616] px-4 pb-3">
                        <table className="w-full text-xs mt-2 rounded border border-[#2A2A2A]">
                          <tbody className="divide-y divide-[#1F1F1F]">
                            {p.items.map(item => (
                              <tr key={item.id} className="text-[#888]">
                                <td className="px-3 py-2 text-[#CCC]">{item.product_name}</td>
                                <td className="px-3 py-2 text-right font-mono text-white">{fmtQty(item.quantity, item.unit)}</td>
                                {costs && <td className="px-3 py-2 text-right font-mono">
                                  {item.cost_cents > 0
                                    ? `${fmt(Math.round(item.cost_cents / item.quantity))} por ${item.unit === 'kg' ? 'kg' : 'pieza'}`
                                    : 'Sin costo'}
                                </td>}
                                {costs && <td className="px-3 py-2 text-right font-mono text-white">{item.cost_cents > 0 ? fmt(item.cost_cents) : '—'}</td>}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {p.waste_kg > 0 && <p className="text-xs text-[#666] mt-2">Merma registrada: {fmtKg(p.waste_kg)}</p>}
                        {p.notes && <p className="text-xs text-[#666] mt-2">Notas: {p.notes}</p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <Modal
          title="Nueva entrada de mercancía"
          subtitle="Escribe cada producto que llegó y cuánto llegó. El inventario se actualiza solo."
          onClose={saving ? null : () => setShowModal(false)}
          width="max-w-3xl"
          keys={{ F2: addItem, F4: canSave && !saving ? handleSave : null }}
          footer={
            <div className="flex items-center justify-end gap-3">
              <ErrorText>{error}</ErrorText>
              {!error && incomplete && <span className="text-xs text-[#E0A030]">A un renglón le falta el producto o la cantidad</span>}
              <button onClick={() => setShowModal(false)} disabled={saving} className="px-4 py-2 text-sm text-[#888] hover:text-white">Cancelar</button>
              <button onClick={handleSave} disabled={!canSave || saving} className={`${BTN_PRIMARY} px-5 py-2 text-sm`}>
                {saving ? 'Registrando...' : 'Registrar entrada'}<Kbd>F4</Kbd>
              </button>
            </div>
          }
        >
          <div className="px-6 py-5 space-y-5">
            <Field label="Proveedor (opcional)">
              <input value={form.supplier} onChange={e => setField('supplier', e.target.value)} placeholder="Rancho, nombre..." className={INPUT} />
            </Field>

            <div className="space-y-1.5">
              <div className={`grid gap-2 text-[#666] text-xs uppercase tracking-wider px-1 ${COLS}`}>
                <span>Producto</span>
                <span className="text-right">Cuánto llegó</span>
                {costs && <span className="text-right">Costo (opcional)</span>}
                {costs && <span className="text-right">Total</span>}
                <span />
              </div>
              {lines.map((item, idx) => {
                const isKg = item.unit !== 'pieza'
                return (
                  <div key={item.key} className={`grid gap-2 items-center ${COLS}`}>
                    <ProductPicker autoFocus products={products} value={item.product_id}
                      onPick={p => { updateItem(idx, 'product_id', String(p.id)); qtyInputs.current[item.key]?.focus() }} />
                    <div className="relative">
                      <input type="number" step={isKg ? '0.001' : '1'} min="0" value={item.quantity}
                        ref={el => { qtyInputs.current[item.key] = el }} onKeyDown={e => nextRow(e, idx)}
                        aria-label="Cuánto llegó" placeholder={isKg ? '0.000' : '0'}
                        onChange={e => updateItem(idx, 'quantity', e.target.value)}
                        className={`${INPUT} text-right font-mono !pr-10`} />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#666]">
                        {item.unit ? (isKg ? 'kg' : 'pza') : ''}
                      </span>
                    </div>
                    {costs && <MoneyInput value={item.cost} onChange={v => updateItem(idx, 'cost', v)} aria-label="Costo por kilo o pieza" />}
                    {costs && <span className="text-right font-mono text-sm text-[#CCC]">{item.total > 0 ? fmt(item.total) : '—'}</span>}
                    <button onClick={() => removeItem(idx)} aria-label="Quitar renglón" className="text-[#555] hover:text-[#C0392B] flex justify-center">
                      <XIcon className="w-4 h-4" />
                    </button>
                  </div>
                )
              })}
              <button onClick={addItem} className="text-sm text-[#E5533D] hover:text-white flex items-center gap-1 pt-2">
                <PlusIcon className="w-4 h-4" /> Agregar otro producto<Kbd>F2</Kbd>
              </button>
            </div>

            <div className="flex items-center justify-between p-3 bg-[#141414] rounded-lg text-sm">
              <span className="text-[#888]">Llegó en total <span className="text-white font-mono">{amounts(filled)}</span></span>
              {costs && <span className="text-[#888]">Costo <span className="text-white font-mono">{fmt(filled.reduce((s, i) => s + i.total, 0))}</span></span>}
            </div>
            {costs && <p className="text-xs text-[#666]">
              El costo es por kilo o por pieza. Si lo dejas vacío, se queda el costo que ya tenía el producto.
            </p>}

            <Field label="Notas (opcional)">
              <textarea rows={2} value={form.notes} onChange={e => setField('notes', e.target.value)}
                placeholder="Calidad, observaciones..." className={`${INPUT} resize-none`} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
