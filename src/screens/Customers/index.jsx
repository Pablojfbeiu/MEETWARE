import useAppStore from '../../stores/appStore'
import { useEffect, useState } from 'react'
import usePosStore from '../../stores/posStore'

const fmt = (cents) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100)

const fmtDateTime = (str) =>
  new Date(str.replace(' ', 'T')).toLocaleString('es-MX', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  })

const EMPTY_FORM = { name: '', phone: '', address: '', credit_limit: '', credit_allowed: true }

export default function Customers() {
  const owner = useAppStore(s => s.user.role === 'admin') // crédito y borrar clientes: solo el dueño
  const [customers, setCustomers] = useState([])
  const [loading, setLoading]     = useState(true)
  const [search, setSearch]       = useState('')
  const [modal, setModal]         = useState(null) // null | 'create' | 'edit'
  const [editing, setEditing]     = useState(null)
  const [form, setForm]           = useState(EMPTY_FORM)
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const [confirmDel, setConfirmDel] = useState(null)
  const [payFor, setPayFor]       = useState(null)   // customer receiving abono
  const [statement, setStatement] = useState(null)   // { customer, entries }

  useEffect(() => { loadCustomers() }, [])

  async function loadCustomers() {
    setLoading(true)
    try {
      setCustomers(await window.electronAPI.getCustomers())
    } finally {
      setLoading(false)
    }
  }

  function openCreate() {
    setForm(EMPTY_FORM); setEditing(null); setError(''); setModal('create')
  }

  function openEdit(c) {
    setForm({
      name:         c.name,
      phone:        c.phone || '',
      address:      c.address || '',
      credit_limit: c.credit_limit_cents ? (c.credit_limit_cents / 100).toFixed(2) : '',
      credit_allowed: !!c.credit_allowed,
    })
    setEditing(c); setError(''); setModal('edit')
  }

  function closeModal() { setModal(null); setEditing(null); setSaving(false); setError('') }

  async function handleSave() {
    if (!form.name.trim()) return
    setSaving(true); setError('')
    const payload = {
      name:               form.name.trim(),
      phone:              form.phone.trim() || null,
      address:            form.address.trim() || null,
      credit_allowed:     form.credit_allowed,
      credit_limit_cents: form.credit_limit ? Math.round(parseFloat(form.credit_limit) * 100) : 0,
    }
    try {
      if (modal === 'create') {
        const created = await window.electronAPI.createCustomer(payload)
        setCustomers([...customers, created].sort((a, b) => a.name.localeCompare(b.name)))
      } else {
        const updated = await window.electronAPI.updateCustomer(editing.id, payload)
        setCustomers(customers.map(c => c.id === editing.id ? updated : c))
      }
      closeModal()
    } catch (e) {
      setError(e.message || 'Error al guardar'); setSaving(false)
    }
  }

  async function handleDelete(c) {
    try {
      await window.electronAPI.deleteCustomer(c.id)
      setCustomers(customers.filter(x => x.id !== c.id))
      setConfirmDel(null)
    } catch (e) {
      setConfirmDel(null)
      alert(e.message || 'No se pudo eliminar')
    }
  }

  function onPaymentDone(updated) {
    setCustomers(customers.map(c => c.id === updated.id ? updated : c))
    setPayFor(null)
    if (statement && statement.customer.id === updated.id) openStatement(updated)
  }

  async function openStatement(c) {
    const data = await window.electronAPI.getCustomerStatement(c.id)
    setStatement(data)
  }

  const filtered = customers.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    (c.phone || '').includes(search)
  )

  const totalOwed = customers.reduce((s, c) => s + c.balance_cents, 0)

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      {/* Header */}
      <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-white font-bold text-lg">Clientes y Crédito</h1>
          <p className="text-[#555] text-xs mt-0.5">
            {customers.length} clientes · Por cobrar:{' '}
            <span className={totalOwed > 0 ? 'text-[#E0A030]' : 'text-[#4CAF50]'}>{fmt(totalOwed)}</span>
          </p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 bg-[#C0392B] hover:bg-[#A93226] text-white text-sm font-medium px-4 py-2 rounded transition-colors"
        >
          <PlusIcon className="w-4 h-4" />
          Nuevo Cliente
        </button>
      </div>

      {/* Search */}
      <div className="px-6 py-3 border-b border-[#2A2A2A] shrink-0">
        <div className="relative max-w-xs">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#555]" />
          <input
            type="text"
            placeholder="Buscar nombre o teléfono..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-[#222] border border-[#2A2A2A] rounded pl-9 pr-3 py-2 text-sm text-white placeholder-[#555] focus:outline-none focus:border-[#C0392B]"
          />
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto px-6 py-4">
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-6 h-6 border-2 border-[#C0392B] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 text-[#444]">
            <UserIcon className="w-10 h-10 mb-3" />
            <p className="text-sm">{search ? 'Sin resultados' : 'Sin clientes registrados'}</p>
            {!search && (
              <button onClick={openCreate} className="mt-3 text-[#C0392B] text-sm hover:underline">
                Agregar primer cliente
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left pb-3 font-medium">Cliente</th>
                <th className="text-left pb-3 font-medium">Teléfono</th>
                <th className="text-right pb-3 font-medium">Límite crédito</th>
                <th className="text-right pb-3 font-medium">Saldo</th>
                <th className="pb-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222]">
              {filtered.map(c => {
                const over = c.credit_limit_cents > 0 && c.balance_cents >= c.credit_limit_cents
                return (
                  <tr key={c.id} className="hover:bg-[#1F1F1F] group">
                    <td className="py-3">
                      <button onClick={() => openStatement(c)} className="text-white font-medium hover:text-[#C0392B] transition-colors text-left">
                        {c.name}
                      </button>
                      {c.address && <p className="text-[#555] text-xs mt-0.5 truncate max-w-[200px]">{c.address}</p>}
                    </td>
                    <td className="py-3 text-[#888] font-mono">{c.phone || '—'}</td>
                    <td className="py-3 text-right text-[#888] font-mono">
                      {!c.credit_allowed ? 'Sin crédito' : c.credit_limit_cents > 0 ? fmt(c.credit_limit_cents) : 'Sin límite'}
                    </td>
                    <td className="py-3 text-right font-mono font-medium">
                      <span className={c.balance_cents > 0 ? (over ? 'text-[#C0392B]' : 'text-[#E0A030]') : 'text-[#4CAF50]'}>
                        {fmt(c.balance_cents)}
                      </span>
                    </td>
                    <td className="py-3">
                      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {c.balance_cents > 0 && (
                          <button
                            onClick={() => setPayFor(c)}
                            className="px-2 py-1 rounded text-xs bg-[#1A3A2A] text-[#4CAF50] hover:bg-[#1F4A35] transition-colors font-medium"
                            title="Registrar abono"
                          >
                            Abonar
                          </button>
                        )}
                        <button
                          onClick={() => openEdit(c)}
                          className="p-1.5 rounded hover:bg-[#2A2A2A] text-[#888] hover:text-white transition-colors"
                          title="Editar"
                        >
                          <PencilIcon className="w-4 h-4" />
                        </button>
                        {owner && <button
                          onClick={() => setConfirmDel(c)}
                          className="p-1.5 rounded hover:bg-[#3A1A1A] text-[#888] hover:text-[#C0392B] transition-colors"
                          title="Eliminar"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modal && (
        <Overlay>
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg w-full max-w-md shadow-2xl">
            <ModalHeader title={modal === 'create' ? 'Nuevo Cliente' : 'Editar Cliente'} onClose={closeModal} />
            <div className="px-6 py-5 space-y-4">
              <Field label="Nombre">
                <input autoFocus type="text" value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                  placeholder="Nombre del cliente" className={INPUT} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Teléfono">
                  <input type="tel" value={form.phone}
                    onChange={e => setForm({ ...form, phone: e.target.value })}
                    placeholder="55 1234 5678" className={INPUT} />
                </Field>
                {owner && <Field label="Límite de crédito">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555] text-sm">$</span>
                    <input type="number" step="0.01" min="0" value={form.credit_limit}
                      onChange={e => setForm({ ...form, credit_limit: e.target.value })}
                      placeholder="0 = sin límite" className={INPUT + ' pl-6'} />
                  </div>
                  <label className="flex items-center gap-2 mt-2 text-sm text-[#AAA] cursor-pointer">
                    <input type="checkbox" checked={form.credit_allowed} className="accent-[#C0392B] w-4 h-4"
                      onChange={e => setForm({ ...form, credit_allowed: e.target.checked })} />
                    Puede comprar a crédito
                  </label>
                </Field>}
              </div>
              <Field label="Dirección (referencia para pedidos a domicilio)">
                <textarea rows={2} value={form.address}
                  onChange={e => setForm({ ...form, address: e.target.value })}
                  placeholder="Calle, número, referencias..." className={INPUT + ' resize-none'} />
              </Field>
              {error && <p className="text-[#C0392B] text-sm">{error}</p>}
            </div>
            <ModalFooter
              onClose={closeModal} onSave={handleSave}
              disabled={!form.name.trim() || saving}
              label={saving ? 'Guardando...' : modal === 'create' ? 'Crear Cliente' : 'Guardar Cambios'}
            />
          </div>
        </Overlay>
      )}

      {/* Abono Modal */}
      {payFor && <PaymentModal customer={payFor} onClose={() => setPayFor(null)} onDone={onPaymentDone} />}

      {/* Statement Panel */}
      {statement && <StatementPanel data={statement} onClose={() => setStatement(null)} onAbonar={() => setPayFor(statement.customer)} />}

      {/* Delete Confirmation */}
      {confirmDel && (
        <Overlay>
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg w-full max-w-sm shadow-2xl p-6">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#3A1A1A] flex items-center justify-center shrink-0">
                <TrashIcon className="w-5 h-5 text-[#C0392B]" />
              </div>
              <div>
                <h3 className="text-white font-semibold mb-1">Eliminar cliente</h3>
                <p className="text-[#666] text-sm">
                  <span className="text-[#AAA]">{confirmDel.name}</span> dejará de aparecer. El historial de ventas se conserva.
                  {confirmDel.balance_cents > 0 && (
                    <span className="block mt-2 text-[#C0392B]">Tiene saldo pendiente de {fmt(confirmDel.balance_cents)} — no se podrá eliminar.</span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-5">
              <button onClick={() => setConfirmDel(null)} className="px-4 py-2 text-sm text-[#888] hover:text-white transition-colors">Cancelar</button>
              <button onClick={() => handleDelete(confirmDel)} className="px-4 py-2 bg-[#C0392B] hover:bg-[#A93226] text-white text-sm font-medium rounded transition-colors">Eliminar</button>
            </div>
          </div>
        </Overlay>
      )}
    </div>
  )
}

function PaymentModal({ customer, onClose, onDone }) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('efectivo')
  const [notes, setNotes]   = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState('')

  async function submit() {
    const cents = Math.round(parseFloat(amount) * 100)
    if (!cents || cents <= 0) { setError('Ingresa un monto válido'); return }
    setSaving(true); setError('')
    try {
      // El abono entra al cierre de la caja abierta en esta computadora.
      const session = usePosStore.getState().session
      const updated = await window.electronAPI.addCustomerPayment({
        customer_id: customer.id, amount_cents: cents, method, notes: notes.trim() || null,
        cash_session_id: session?.id ?? null,
      })
      onDone(updated)
    } catch (e) {
      setError(e.message || 'Error al registrar abono'); setSaving(false)
    }
  }

  function setFull() { setAmount((customer.balance_cents / 100).toFixed(2)) }

  return (
    <Overlay>
      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg w-full max-w-sm shadow-2xl">
        <ModalHeader title="Registrar Abono" onClose={onClose} />
        <div className="px-6 py-5 space-y-4">
          <div className="bg-[#141414] rounded p-3 flex items-center justify-between">
            <span className="text-[#888] text-sm">{customer.name}</span>
            <span className="text-[#E0A030] font-mono font-medium">Debe {fmt(customer.balance_cents)}</span>
          </div>
          <Field label="Monto del abono">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555] text-sm">$</span>
              <input autoFocus type="number" step="0.01" min="0" value={amount}
                onChange={e => setAmount(e.target.value)} placeholder="0.00"
                className={INPUT + ' pl-6 font-mono'} />
              <button onClick={setFull} className="absolute right-2 top-1/2 -translate-y-1/2 text-[#C0392B] text-xs hover:underline">Saldar todo</button>
            </div>
          </Field>
          <Field label="Forma de pago">
            <div className="flex gap-2">
              {['efectivo', 'tarjeta', 'transferencia'].map(m => (
                <button key={m} onClick={() => setMethod(m)}
                  className={`flex-1 py-2 rounded text-sm capitalize transition-colors ${
                    method === m ? 'bg-[#C0392B] text-white' : 'bg-[#222] text-[#888] hover:text-white'
                  }`}>{m}</button>
              ))}
            </div>
          </Field>
          <Field label="Nota (opcional)">
            <input type="text" value={notes} onChange={e => setNotes(e.target.value)}
              placeholder="Referencia..." className={INPUT} />
          </Field>
          {error && <p className="text-[#C0392B] text-sm">{error}</p>}
        </div>
        <ModalFooter onClose={onClose} onSave={submit} disabled={saving || !amount}
          label={saving ? 'Registrando...' : 'Registrar Abono'} />
      </div>
    </Overlay>
  )
}

function StatementPanel({ data, onClose, onAbonar }) {
  const { customer, entries } = data
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-md bg-[#1A1A1A] border-l border-[#2A2A2A] h-full flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-start justify-between shrink-0">
          <div>
            <h2 className="text-white font-semibold">{customer.name}</h2>
            {customer.phone && <p className="text-[#555] text-xs mt-0.5 font-mono">{customer.phone}</p>}
          </div>
          <button onClick={onClose} className="text-[#555] hover:text-white transition-colors"><XIcon className="w-5 h-5" /></button>
        </div>

        <div className="px-6 py-4 border-b border-[#2A2A2A] shrink-0 flex items-center justify-between">
          <div>
            <p className="text-[#555] text-xs uppercase tracking-wider">Saldo actual</p>
            <p className={`text-2xl font-mono font-bold mt-1 ${customer.balance_cents > 0 ? 'text-[#E0A030]' : 'text-[#4CAF50]'}`}>
              {fmt(customer.balance_cents)}
            </p>
          </div>
          {customer.balance_cents > 0 && (
            <button onClick={onAbonar} className="bg-[#1A3A2A] text-[#4CAF50] hover:bg-[#1F4A35] text-sm font-medium px-4 py-2 rounded transition-colors">
              Registrar Abono
            </button>
          )}
        </div>

        <div className="flex-1 overflow-auto px-6 py-4">
          <p className="text-[#555] text-xs uppercase tracking-wider mb-3">Movimientos</p>
          {entries.length === 0 ? (
            <p className="text-[#444] text-sm py-8 text-center">Sin movimientos de crédito</p>
          ) : (
            <div className="space-y-2">
              {entries.map((e, i) => (
                <div key={i} className={`flex items-center justify-between py-2.5 px-3 rounded bg-[#1E1E1E] ${e.cancelled ? 'opacity-40' : ''}`}>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                        e.type === 'cargo' ? 'bg-[#3A1A1A] text-[#C0392B]' : 'bg-[#1A3A2A] text-[#4CAF50]'
                      }`}>{e.type === 'cargo' ? 'Cargo' : 'Abono'}</span>
                      <span className="text-[#888] text-xs">{e.ref}{e.cancelled ? ' (cancelado)' : ''}</span>
                    </div>
                    {e.notes && <p className="text-[#555] text-xs mt-1">{e.notes}</p>}
                    <p className="text-[#444] text-xs mt-0.5">{fmtDateTime(e.created_at)}</p>
                  </div>
                  <span className={`font-mono text-sm font-medium ${e.type === 'cargo' ? 'text-[#C0392B]' : 'text-[#4CAF50]'}`}>
                    {e.type === 'cargo' ? '+' : '−'}{fmt(e.amount_cents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---- shared bits ---- */
const INPUT = 'w-full bg-[#141414] border border-[#2A2A2A] rounded px-3 py-2 text-sm text-white placeholder-[#444] focus:outline-none focus:border-[#C0392B]'

function Overlay({ children }) {
  return <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">{children}</div>
}
function ModalHeader({ title, onClose }) {
  return (
    <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between">
      <h2 className="text-white font-semibold">{title}</h2>
      <button onClick={onClose} className="text-[#555] hover:text-white transition-colors"><XIcon className="w-5 h-5" /></button>
    </div>
  )
}
function ModalFooter({ onClose, onSave, disabled, label }) {
  return (
    <div className="px-6 py-4 border-t border-[#2A2A2A] flex justify-end gap-3">
      <button onClick={onClose} className="px-4 py-2 text-sm text-[#888] hover:text-white transition-colors">Cancelar</button>
      <button onClick={onSave} disabled={disabled}
        className="px-5 py-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded transition-colors">
        {label}
      </button>
    </div>
  )
}
function Field({ label, children }) {
  return (
    <div>
      <label className="block text-xs text-[#666] mb-1.5 uppercase tracking-wider">{label}</label>
      {children}
    </div>
  )
}

function PlusIcon({ className }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
}
function SearchIcon({ className }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>
}
function PencilIcon({ className }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" /></svg>
}
function TrashIcon({ className }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" /></svg>
}
function XIcon({ className }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
}
function UserIcon({ className }) {
  return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>
}
