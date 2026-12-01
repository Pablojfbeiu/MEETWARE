import { useState } from 'react'
import Kbd from './Kbd'
import { Modal, MoneyInput, ErrorText, BTN_PRIMARY, INPUT } from './ui'
import { fmt, toCents, PAY_LABELS } from '../utils/format'

const DENOMINATIONS = [2000, 5000, 10000, 20000, 50000, 100000] // centavos
const METHODS = ['efectivo', 'tarjeta', 'transferencia', 'credito']
const METHOD_KEYS = { efectivo: 'F5', tarjeta: 'F6', transferencia: 'F7', credito: 'F8' }

/**
 * Cobro de una venta u orden. onConfirm({ payment_method, paid_cents, customer_id })
 * debe lanzar error si el backend rechaza; el mensaje se muestra aquí.
 */
export default function PaymentModal({ total, customers = [], defaultCustomerId = '', subtitle, onClose, onConfirm }) {
  const [method, setMethod]         = useState('efectivo')
  const [paidStr, setPaidStr]       = useState('')
  const [customerId, setCustomerId] = useState(defaultCustomerId ? String(defaultCustomerId) : '')
  const [busy, setBusy]             = useState(false)
  const [error, setError]           = useState('')

  const paid = toCents(paidStr)
  const change = Math.max(0, paid - total)
  const customer = customers.find(c => String(c.id) === String(customerId)) || null
  const creditPaid = method === 'credito' ? Math.min(paid, total) : 0
  const owed = method === 'credito' ? total - creditPaid : 0
  const overLimit = customer && customer.credit_limit_cents > 0 &&
    customer.balance_cents + owed > customer.credit_limit_cents

  const canPay =
    method === 'efectivo' ? paid >= total :
    method === 'credito'  ? !!customer && !overLimit :
    true

  function selectMethod(m) {
    setMethod(m)
    setPaidStr('')
    setError('')
  }

  function addDenomination(cents) {
    setPaidStr(((paid + cents) / 100).toFixed(2))
  }

  async function confirm() {
    if (!canPay || busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm({
        payment_method: method,
        paid_cents: method === 'efectivo' ? paid : method === 'credito' ? creditPaid : total,
        customer_id: customer ? customer.id : null,
      })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const label = busy ? 'Registrando...'
    : method === 'credito'
      ? (creditPaid > 0 ? `Fiar ${fmt(owed)} · cobrar ${fmt(creditPaid)}` : `Fiar ${fmt(total)}`)
      : `Cobrar ${fmt(total)}`

  return (
    <Modal
      title="Cobro"
      subtitle={subtitle}
      onClose={busy ? null : onClose}
      keys={{
        ...Object.fromEntries(METHODS.map(m => [METHOD_KEYS[m], busy ? null : () => selectMethod(m)])),
        F9: method === 'efectivo' && !busy ? () => setPaidStr((total / 100).toFixed(2)) : null,
        Enter: confirm,
      }}
      footer={
        <button onClick={confirm} disabled={!canPay || busy} className={`${BTN_PRIMARY} w-full py-3 text-base font-bold`}>
          {label}<Kbd>Enter</Kbd>
        </button>
      }
    >
      <div className="p-5 space-y-4">
        <div className="bg-[#141414] rounded-lg px-4 py-3 text-center">
          <p className="text-[#555] text-xs mb-1 uppercase tracking-wider">Total</p>
          <p className="text-white text-3xl font-bold font-mono">{fmt(total)}</p>
        </div>

        <div>
          <p className="text-xs text-[#555] uppercase tracking-wider mb-2">Forma de pago</p>
          <div className="grid grid-cols-4 gap-2">
            {METHODS.map(m => (
              <button
                key={m}
                onClick={() => selectMethod(m)}
                className={`py-2 rounded text-sm font-medium transition-colors ${
                  method === m ? 'bg-[#C0392B] text-white' : 'bg-[#252525] text-[#888] hover:text-white'
                }`}
              >
                <span className="block">{PAY_LABELS[m]}</span>
                <Kbd>{METHOD_KEYS[m]}</Kbd>
              </button>
            ))}
          </div>
        </div>

        {method === 'efectivo' && (
          <div>
            <p className="text-xs text-[#555] uppercase tracking-wider mb-2">Recibido</p>
            <MoneyInput autoFocus value={paidStr} onChange={setPaidStr}
              placeholder={(total / 100).toFixed(2)} className="py-2.5" />
            <div className="grid grid-cols-4 gap-1.5 mt-3">
              {DENOMINATIONS.map(d => (
                <button key={d} onClick={() => addDenomination(d)}
                  className="bg-[#252525] hover:bg-[#333] text-[#888] hover:text-white text-xs py-2 rounded transition-colors font-mono">
                  ${d / 100}
                </button>
              ))}
              <button onClick={() => setPaidStr((total / 100).toFixed(2))}
                className="col-span-2 bg-[#252525] hover:bg-[#333] text-[#888] hover:text-white text-xs py-2 rounded transition-colors">
                Exacto<Kbd>F9</Kbd>
              </button>
            </div>
            {paid >= total && (
              <div className="mt-3 bg-[#1A3A2A] rounded-lg px-4 py-2.5 flex items-center justify-between">
                <span className="text-[#4CAF50] text-sm">Cambio</span>
                <span className="text-[#4CAF50] font-bold font-mono text-xl">{fmt(change)}</span>
              </div>
            )}
          </div>
        )}

        {(method === 'tarjeta' || method === 'transferencia') && (
          <p className="text-[#888] text-sm bg-[#141414] rounded px-3 py-2.5">
            {method === 'tarjeta'
              ? 'Cobra en la terminal bancaria y confirma cuando pase el pago.'
              : 'Confirma cuando veas la transferencia reflejada.'}
          </p>
        )}

        {method === 'credito' && (
          <div className="space-y-3">
            <div>
              <p className="text-xs text-[#555] uppercase tracking-wider mb-2">Cliente</p>
              {customers.length === 0 ? (
                <p className="text-[#888] text-sm bg-[#141414] rounded px-3 py-2.5">
                  Sin clientes. Regístralos en la sección Clientes.
                </p>
              ) : (
                <select autoFocus value={customerId} onChange={e => setCustomerId(e.target.value)} className={`${INPUT} py-2.5`}>
                  <option value="">Seleccionar cliente...</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}{c.balance_cents > 0 ? ` — debe ${fmt(c.balance_cents)}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {customer && (
              <>
                <div>
                  <p className="text-xs text-[#555] uppercase tracking-wider mb-2">Anticipo en efectivo (opcional)</p>
                  <MoneyInput value={paidStr} onChange={setPaidStr} max={(total / 100).toFixed(2)} />
                </div>
                <div className={`rounded-lg px-4 py-2.5 flex items-center justify-between ${overLimit ? 'bg-[#3A1A1A]' : 'bg-[#141414]'}`}>
                  <span className="text-[#888] text-sm">Queda a deber</span>
                  <span className={`font-bold font-mono text-xl ${overLimit ? 'text-[#C0392B]' : 'text-[#E0A030]'}`}>{fmt(owed)}</span>
                </div>
                {customer.credit_limit_cents > 0 && (
                  <p className={`text-xs ${overLimit ? 'text-[#C0392B]' : 'text-[#555]'}`}>
                    {overLimit
                      ? `Excede el límite de crédito (${fmt(customer.credit_limit_cents)})`
                      : `Saldo tras venta: ${fmt(customer.balance_cents + owed)} de ${fmt(customer.credit_limit_cents)}`}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}
