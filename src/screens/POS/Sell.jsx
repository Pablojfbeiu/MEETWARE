import { useEffect, useState } from 'react'
import usePosStore from '../../stores/posStore'
import useAppStore from '../../stores/appStore'
import PaymentModal from '../../components/PaymentModal'
import { printTicket } from '../../components/dialogs'
import { Modal, Field, ErrorText, INPUT, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'
import {
  SearchIcon, XIcon, CartIcon, BackspaceIcon, CheckIcon, SwapIcon, LockIcon, PrinterIcon, ClipboardIcon, AlertIcon,
} from '../../components/icons'
import { fmt, fmtQty, fmtTime } from '../../utils/format'
import { saleTicketHtml } from '../../utils/tickets'
import OrderQueue from './OrderQueue'
import { refreshAlerts } from '../../utils/session'

const STOCK_TONE = {
  agotado: 'text-[#E5533D]',
  bajo:    'text-[#E0A030]',
  ok:      'text-[#555]',
}

export default function Sell({ navigate }) {
  const {
    session, setSession, cart, addItem, removeItem, clearCart, editingOrder, priceListId, setPriceListId,
  } = usePosStore()
  const settings = useAppStore(s => s.settings)

  const [products, setProducts]   = useState([])
  const [customers, setCustomers] = useState([])
  const [priceLists, setPriceLists] = useState([])
  const [catFilter, setCatFilter] = useState('all')
  const [search, setSearch]       = useState('')

  const [qtyModal, setQtyModal]   = useState(null)  // { product, value }
  const [payOpen, setPayOpen]     = useState(false)
  const [orderOpen, setOrderOpen] = useState(false)
  const [done, setDone]           = useState(null)  // { sale, kind: 'sale' | 'order' }

  useEffect(() => {
    loadProducts()
    loadCustomers()
    window.electronAPI.getPriceLists().then(setPriceLists).catch(() => {})
  }, [])

  // Báscula: el peso llega solo mientras está abierto el modal de cantidad
  useEffect(() => {
    if (!qtyModal || !window.electronAPI?.onScaleWeight) return
    return window.electronAPI.onScaleWeight((w) => setQtyModal(m => m && ({ ...m, value: String(w) })))
  }, [!!qtyModal])

  async function loadProducts() {
    try { setProducts(await window.electronAPI.getStock()) } catch {}
  }

  async function loadCustomers() {
    try { setCustomers(await window.electronAPI.getCustomers()) } catch {}
  }

  const byId = Object.fromEntries(products.map(p => [p.id, p]))
  const total = cart.reduce((s, i) => s + i.subtotal_cents, 0)
  const itemsPayload = () => cart.map(i => ({ product_id: i.product.id, quantity: i.quantity }))

  // Precio del corte en la lista elegida; si no tiene precio ahí, el general (igual que el backend).
  const priceIn = (listId) => (product) => {
    const full = byId[product.id] || product
    return listId != null && full.prices?.[listId] != null ? full.prices[listId] : full.price_cents
  }
  const priceOf = priceIn(priceListId)
  const currentList = priceLists.find(l => l.id === priceListId)

  function changeList(value) {
    const id = value ? Number(value) : null
    setPriceListId(id, priceIn(id))
  }

  // Enter en la búsqueda: clave exacta (principal o alterna) o único resultado → pedir cantidad.
  function searchEnter(e) {
    const q = search.trim()
    if (!q) return
    const byCode = products.find(p => p.code === q || p.alt_codes?.includes(q))
    const target = byCode || (filtered.length === 1 ? filtered[0] : null)
    if (target) { e?.target?.blur(); openQty(target); setSearch('') }
  }

  // ─── Cantidad / peso ─────────────────────────────────────────────
  function openQty(product) {
    const existing = cart.find(i => i.product.id === product.id)
    setQtyModal({ product, value: existing ? String(existing.quantity) : '' })
  }

  function confirmQty() {
    const qty = parseFloat(qtyModal.value)
    if (qty > 0) addItem(qtyModal.product, qtyModal.product.unit === 'pieza' ? Math.round(qty) : qty, priceOf(qtyModal.product))
    else removeItem(qtyModal.product.id)
    setQtyModal(null)
  }

  // ─── Cobro ───────────────────────────────────────────────────────
  async function handlePay(payment) {
    let sale
    if (editingOrder) {
      await window.electronAPI.updateOrder(editingOrder.id, { items: itemsPayload(), price_list_id: priceListId })
      sale = await window.electronAPI.completeOrder(editingOrder.id, { cash_session_id: session.id, ...payment })
    } else {
      sale = await window.electronAPI.registerSale({
        cash_session_id: session.id, items: itemsPayload(), price_list_id: priceListId, ...payment,
      })
    }
    afterSave(sale, 'sale')
    if (settings.auto_print === '1') printTicket(saleTicketHtml(sale, settings)).catch(() => {})
  }

  async function handleSaveOrder({ reference, customer_id, notes }) {
    const data = { items: itemsPayload(), reference, customer_id: customer_id || null, notes, price_list_id: priceListId }
    const sale = editingOrder
      ? await window.electronAPI.updateOrder(editingOrder.id, data)
      : await window.electronAPI.createOrder({ cash_session_id: session.id, ...data })
    afterSave(sale, 'order')
  }

  function afterSave(sale, kind) {
    clearCart()
    setPayOpen(false)
    setOrderOpen(false)
    setDone({ sale, kind })
    loadProducts()
    loadCustomers()
    refreshAlerts()
  }

  // ─── Derivados ───────────────────────────────────────────────────
  const categories = ['all', ...new Set(products.map(p => p.category).filter(Boolean))]
  const q = search.trim().toLowerCase()
  const filtered = products.filter(p =>
    (catFilter === 'all' || p.category === catFilter) &&
    (!q || p.name.toLowerCase().includes(q) || (p.code || '').toLowerCase().startsWith(q) ||
      (p.alt_codes || []).some(c => c.toLowerCase() === q))
  )

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A] overflow-hidden">

      {/* ─── Barra de sesión ─────────────────────────── */}
      <div className="h-12 shrink-0 border-b border-[#2A2A2A] px-4 flex items-center gap-4 bg-[#161616]">
        <span className="flex items-center gap-2 text-sm">
          <span className="w-2 h-2 rounded-full bg-[#4CAF50]" />
          <span className="text-white font-semibold">{session.register_name}</span>
        </span>
        <span className="text-[#666] text-xs">
          {session.user_name} · abierta {fmtTime(session.opened_at)} · fondo {fmt(session.opening_amount_cents)}
        </span>
        <div className="flex-1" />
        <button onClick={() => navigate('orders')} className="text-xs text-[#888] hover:text-white flex items-center gap-1.5 px-2 py-1.5 rounded hover:bg-[#222]">
          <ClipboardIcon className="w-4 h-4" /> Órdenes
        </button>
        <button onClick={() => setSession(null)} title="Trabajar con otra caja (no la cierra)"
          className="text-xs text-[#888] hover:text-white flex items-center gap-1.5 px-2 py-1.5 rounded hover:bg-[#222]">
          <SwapIcon className="w-4 h-4" /> Cambiar caja
        </button>
        <button onClick={() => navigate('closings')}
          className="text-xs text-[#E5533D] hover:text-white flex items-center gap-1.5 px-2 py-1.5 rounded hover:bg-[#3A1A1A]">
          <LockIcon className="w-4 h-4" /> Cierre de caja
        </button>
      </div>

      <OrderQueue registerId={session.register_id} />

      <div className="flex-1 flex min-h-0">
        {/* ─── Cortes ─────────────────────────────────── */}
        <div className="flex-1 flex flex-col border-r border-[#2A2A2A] min-w-0">
          <div className="px-4 py-3 border-b border-[#2A2A2A] shrink-0">
            <div className="relative">
              <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#555]" />
              <input
                type="text" placeholder="Buscar corte o clave (Enter para agregar)..." value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && searchEnter(e)}
                className="w-full bg-[#222] border border-[#2A2A2A] rounded pl-9 pr-3 py-2 text-sm text-white placeholder-[#555] focus:outline-none focus:border-[#C0392B]"
              />
            </div>
          </div>

          {categories.length > 2 && (
            <div className="flex gap-1 px-4 py-2 border-b border-[#2A2A2A] overflow-x-auto shrink-0">
              {categories.map(cat => (
                <button key={cat} onClick={() => setCatFilter(cat)}
                  className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                    catFilter === cat ? 'bg-[#C0392B] text-white' : 'bg-[#222] text-[#777] hover:text-white'
                  }`}>
                  {cat === 'all' ? 'Todos' : cat}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4">
            {products.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[#444] gap-2">
                <p className="text-sm">Sin productos en catálogo</p>
                <button onClick={() => navigate('catalog')} className="text-xs text-[#C0392B] hover:underline">Agregar cortes en Catálogo</button>
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-center text-[#444] text-sm pt-10">Sin resultados para "{search}"</p>
            ) : (
              <div className="grid grid-cols-3 xl:grid-cols-4 gap-3">
                {filtered.map(product => {
                  const inCart = cart.find(i => i.product.id === product.id)
                  return (
                    <button
                      key={product.id}
                      onClick={() => openQty(product)}
                      className={`relative bg-[#1E1E1E] border rounded-lg p-4 text-left transition-all group min-h-[112px] ${
                        inCart ? 'border-[#C0392B] bg-[#241515]' : 'border-[#2A2A2A] hover:border-[#C0392B] hover:bg-[#1F1616]'
                      }`}
                    >
                      {inCart && <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#C0392B]" />}
                      <div className="flex items-center gap-2">
                        <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                          product.unit === 'kg' ? 'bg-[#1A3A2A] text-[#4CAF50]' : 'bg-[#1A2A3A] text-[#42A5F5]'
                        }`}>
                          {product.unit}
                        </span>
                        {product.code && <span className="text-xs font-mono text-[#666]">#{product.code}</span>}
                      </div>
                      <p className="text-white text-sm font-medium mt-2 leading-snug group-hover:text-[#E5533D] transition-colors">
                        {product.name}
                      </p>
                      <p className="text-[#C0392B] text-sm font-mono mt-1">
                        {fmt(priceOf(product))}<span className="text-[#555] text-xs">/{product.unit}</span>
                      </p>
                      <p className={`text-xs mt-1 font-mono ${product.has_activity ? STOCK_TONE[product.status] : 'text-[#555]'}`}>
                        {!product.has_activity && product.stock === 0 ? 'sin inventario' : product.status === 'agotado' ? 'Agotado' : fmtQty(product.stock, product.unit)}
                        {product.status === 'bajo' && ' · poco'}
                      </p>
                      {inCart && (
                        <p className="text-[#888] text-xs mt-0.5">{fmtQty(inCart.quantity, product.unit)} en orden</p>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* ─── Orden ──────────────────────────────────── */}
        <div className="w-80 shrink-0 flex flex-col bg-[#161616]">
          <div className="px-4 py-3 border-b border-[#2A2A2A] flex items-center justify-between shrink-0 gap-2">
            {editingOrder ? (
              <div className="min-w-0">
                <h2 className="text-[#E0A030] font-semibold text-sm truncate">Orden {editingOrder.folio}</h2>
                {editingOrder.reference && <p className="text-[#666] text-xs truncate">{editingOrder.reference}</p>}
              </div>
            ) : (
              <h2 className="text-white font-semibold text-sm">Nueva venta</h2>
            )}
            {cart.length > 0 && (
              <button onClick={clearCart} className="text-xs text-[#555] hover:text-[#C0392B] transition-colors shrink-0">
                {editingOrder ? 'Soltar orden' : 'Limpiar'}
              </button>
            )}
          </div>

          {priceLists.length > 0 && (
            <div className="px-4 py-2 border-b border-[#2A2A2A] flex items-center gap-2 shrink-0">
              <label htmlFor="price-list" className="text-xs text-[#666]">Precio</label>
              <select id="price-list" value={priceListId ?? ''} onChange={e => changeList(e.target.value)}
                className={`flex-1 bg-[#141414] border rounded px-2 py-1.5 text-sm focus:outline-none focus:border-[#C0392B] ${
                  currentList ? 'border-[#E0A030] text-[#E0A030]' : 'border-[#2A2A2A] text-white'
                }`}>
                <option value="">General (menudeo)</option>
                {priceLists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[#333] gap-2 pb-8">
                <CartIcon className="w-10 h-10" />
                <p className="text-sm">Orden vacía</p>
                <p className="text-xs">Toca un corte para agregar</p>
              </div>
            ) : (
              <div className="divide-y divide-[#222]">
                {cart.map(item => (
                  <div key={item.product.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <button onClick={() => openQty(byId[item.product.id] || item.product)}
                        className="text-white text-sm font-medium text-left hover:text-[#C0392B] transition-colors flex-1 min-w-0 truncate">
                        {item.product.name}
                      </button>
                      <button onClick={() => removeItem(item.product.id)} aria-label={`Quitar ${item.product.name}`}
                        className="text-[#444] hover:text-[#C0392B] transition-colors shrink-0">
                        <XIcon className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-[#555] text-xs">
                        {fmtQty(item.quantity, item.product.unit)} × {fmt(item.unit_price_cents)}
                      </span>
                      <span className="text-white text-sm font-mono">{fmt(item.subtotal_cents)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#2A2A2A] shrink-0">
            <div className="px-4 py-3 flex items-center justify-between">
              <span className="text-[#666] text-sm">Total</span>
              <span className="text-white text-2xl font-bold font-mono">{fmt(total)}</span>
            </div>
            <div className="px-4 pb-4 space-y-2">
              <button onClick={() => setPayOpen(true)} disabled={cart.length === 0}
                className={`${BTN_PRIMARY} w-full py-3 text-base font-bold`}>
                {cart.length === 0 ? 'Cobrar' : `Cobrar ${fmt(total)}`}
              </button>
              <button onClick={() => setOrderOpen(true)} disabled={cart.length === 0}
                className={`${BTN_SECONDARY} w-full py-2.5 text-sm`}>
                {editingOrder ? 'Guardar cambios de la orden' : 'Guardar como orden (pedido)'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {qtyModal && (
        <QtyModal
          product={qtyModal.product}
          price={priceOf(qtyModal.product)}
          stock={byId[qtyModal.product.id]}
          value={qtyModal.value}
          setValue={(v) => setQtyModal(m => ({ ...m, value: typeof v === 'function' ? v(m.value) : v }))}
          onCancel={() => setQtyModal(null)}
          onConfirm={confirmQty}
        />
      )}

      {payOpen && (
        <PaymentModal
          total={total}
          customers={customers}
          defaultCustomerId={editingOrder?.customer_id}
          subtitle={editingOrder ? `Orden ${editingOrder.folio}` : `${cart.length} producto(s)`}
          onClose={() => setPayOpen(false)}
          onConfirm={handlePay}
        />
      )}

      {orderOpen && (
        <SaveOrderModal
          editing={editingOrder}
          customers={customers}
          total={total}
          onClose={() => setOrderOpen(false)}
          onSave={handleSaveOrder}
        />
      )}

      {done && (
        <DoneModal
          {...done}
          onPrint={() => printTicket(saleTicketHtml(done.sale, settings))}
          onClose={() => setDone(null)}
        />
      )}
    </div>
  )
}

// ─── Modal de cantidad / peso (teclado en pantalla + teclado físico) ──
function QtyModal({ product, price, stock, value, setValue, onCancel, onConfirm }) {
  const isKg = product.unit === 'kg'

  function key(k) {
    setValue(v => {
      if (k === '←') return v.slice(0, -1)
      if (k === '.' && (v.includes('.') || !isKg)) return v
      if (v === '0' && k !== '.') return k
      return v + k
    })
  }

  useEffect(() => {
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) key(e.key)
      else if (e.key === '.' || e.key === ',') key('.')
      else if (e.key === 'Backspace') key('←')
      else if (e.key === 'Enter') { e.preventDefault(); if (parseFloat(value) > 0) onConfirm() }
      else if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [value])

  const qty = parseFloat(value) || 0
  const available = stock ? stock.stock : null
  const short = available != null && qty > available

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-xl w-72 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#2A2A2A]">
          <p className="text-white font-semibold">{product.name}</p>
          <div className="flex items-center justify-between mt-0.5">
            <p className="text-[#C0392B] text-sm">{fmt(price)}/{product.unit}</p>
            {available != null && (
              <p className={`text-xs font-mono ${available <= 0 ? 'text-[#E5533D]' : 'text-[#666]'}`}>
                hay {fmtQty(available, product.unit)}
              </p>
            )}
          </div>
        </div>

        <div className="px-5 py-4 bg-[#141414] text-right">
          <span className="text-4xl font-mono text-white">{value || '0'}</span>
          <span className="text-[#555] ml-1">{product.unit}</span>
          {qty > 0 && (
            <p className="text-[#C0392B] text-sm font-mono mt-0.5">= {fmt(Math.round(qty * price))}</p>
          )}
        </div>

        {short && (
          <p className="mx-3 mt-3 text-xs text-[#E0A030] bg-[#3A2E12] rounded px-2.5 py-1.5 flex items-start gap-1.5">
            <AlertIcon className="w-4 h-4 shrink-0" />
            Hay menos en inventario. La venta procede; revisa la entrada de mercancía.
          </p>
        )}

        {isKg && (
          <div className="grid grid-cols-4 gap-1 px-3 pt-3">
            {[0.25, 0.5, 0.75, 1].map(v => (
              <button key={v} onClick={() => setValue(String(v))}
                className="bg-[#2A2A2A] hover:bg-[#333] text-[#888] hover:text-white text-xs py-2 rounded transition-colors">
                {v} kg
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-3 gap-1 p-3">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', '0'].map(k => (
            <button key={k} onClick={() => key(k)}
              className="bg-[#252525] hover:bg-[#333] text-white font-semibold text-xl py-3.5 rounded transition-colors">
              {k}
            </button>
          ))}
          {isKg ? (
            <button onClick={() => key('.')} className="bg-[#252525] hover:bg-[#333] text-white font-semibold text-xl py-3.5 rounded transition-colors">.</button>
          ) : <div />}
          <button onClick={() => key('←')} aria-label="Borrar"
            className="bg-[#252525] hover:bg-[#333] text-[#888] hover:text-white py-3.5 rounded transition-colors flex items-center justify-center">
            <BackspaceIcon className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 px-3 pb-3">
          <button onClick={onCancel} className={`${BTN_SECONDARY} py-3 text-sm`}>Cancelar</button>
          <button onClick={onConfirm} disabled={!(qty > 0)} className={`${BTN_PRIMARY} py-3 text-sm`}>Agregar</button>
        </div>
      </div>
    </div>
  )
}

// ─── Guardar como orden pendiente (pedido a domicilio, apartado) ──────
function SaveOrderModal({ editing, customers, total, onClose, onSave }) {
  const [reference, setReference]   = useState(editing?.reference || '')
  const [customerId, setCustomerId] = useState(editing?.customer_id ? String(editing.customer_id) : '')
  const [notes, setNotes]           = useState(editing?.notes || '')
  const [busy, setBusy]             = useState(false)
  const [error, setError]           = useState('')

  async function save() {
    setBusy(true)
    setError('')
    try {
      await onSave({ reference, customer_id: customerId ? Number(customerId) : null, notes })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={editing ? `Orden ${editing.folio}` : 'Guardar como orden'}
      subtitle="Queda pendiente de cobro. El inventario se descuenta al cobrarla."
      onClose={busy ? null : onClose}
      footer={
        <button onClick={save} disabled={busy} className={`${BTN_PRIMARY} w-full py-3 font-semibold`}>
          {busy ? 'Guardando...' : `Guardar orden · ${fmt(total)}`}
        </button>
      }
    >
      <div className="p-5 space-y-4">
        <Field label="Referencia" hint="Para pedidos a domicilio: número de comanda, nombre o dirección.">
          <input autoFocus value={reference} onChange={e => setReference(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && save()}
            placeholder="Ej. Comanda 15 · Sra. Pérez, calle Juárez 12" className={INPUT} />
        </Field>
        <Field label="Cliente (opcional)">
          <select value={customerId} onChange={e => setCustomerId(e.target.value)} className={INPUT}>
            <option value="">Sin cliente</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Notas (opcional)">
          <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)}
            placeholder="Cortar en bisteces delgados, entregar a las 2pm..." className={`${INPUT} resize-none`} />
        </Field>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}

// ─── Confirmación: muestra el cambio en grande ────────────────────────
function DoneModal({ sale, kind, onPrint, onClose }) {
  const [printing, setPrinting] = useState(false)

  useEffect(() => {
    const onKey = (e) => (e.key === 'Enter' || e.key === 'Escape') && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function print() {
    setPrinting(true)
    try { await onPrint() } catch (err) { alert(err.message) } finally { setPrinting(false) }
  }

  const isOrder = kind === 'order'
  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-xl w-96 p-6 text-center shadow-2xl">
        <div className={`w-16 h-16 rounded-full border-2 flex items-center justify-center mx-auto mb-3 ${
          isOrder ? 'bg-[#3A2E12] border-[#E0A030]' : 'bg-[#1A3A2A] border-[#4CAF50]'
        }`}>
          {isOrder
            ? <ClipboardIcon className="w-8 h-8 text-[#E0A030]" />
            : <CheckIcon className="w-8 h-8 text-[#4CAF50]" />}
        </div>
        <p className="text-white text-xl font-bold">{isOrder ? 'Orden guardada' : 'Venta registrada'}</p>
        <p className="text-[#888] text-sm font-mono mt-1">{sale.folio}{sale.reference ? ` · ${sale.reference}` : ''}</p>

        {!isOrder && sale.payment_method === 'efectivo' && (
          <div className="mt-4 bg-[#1A3A2A] rounded-lg py-3">
            <p className="text-[#4CAF50] text-xs uppercase tracking-wider">Cambio</p>
            <p className="text-[#4CAF50] text-4xl font-bold font-mono">{fmt(sale.change_cents)}</p>
          </div>
        )}
        {!isOrder && sale.payment_method === 'credito' && (
          <div className="mt-4 bg-[#3A2E12] rounded-lg py-3">
            <p className="text-[#E0A030] text-xs uppercase tracking-wider">Fiado a {sale.customer_name}</p>
            <p className="text-[#E0A030] text-3xl font-bold font-mono">{fmt(sale.total_cents - sale.paid_cents)}</p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 mt-5">
          <button onClick={print} disabled={printing} className={`${BTN_SECONDARY} py-3 text-sm flex items-center justify-center gap-2`}>
            <PrinterIcon className="w-4 h-4" /> {printing ? 'Imprimiendo...' : 'Imprimir ticket'}
          </button>
          <button onClick={onClose} className={`${BTN_PRIMARY} py-3 text-sm`}>
            {isOrder ? 'Listo' : 'Nueva venta'}
          </button>
        </div>
      </div>
    </div>
  )
}
