import { useEffect, useState } from 'react'
import Kbd from '../../components/Kbd'
import { useShortcuts } from '../../utils/shortcuts'
import usePosStore from '../../stores/posStore'
import useAppStore from '../../stores/appStore'
import { TicketModal, printTicket } from '../../components/dialogs'
import { Modal, Field, MoneyInput, ErrorText, Spinner, Empty, INPUT, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'
import { LockIcon, AlertIcon, PrinterIcon } from '../../components/icons'
import { fmt, fmtDateTime, fmtTime, fmtLongDateTime, toCents, daysAgo, today, now, PAY_LABELS } from '../../utils/format'
import { closingTicketHtml } from '../../utils/tickets'
import { refreshAlerts } from '../../utils/session'

const METHODS = ['efectivo', 'transferencia', 'tarjeta', 'credito']

function DiffChip({ cents }) {
  if (cents == null) return <span className="text-[#444]">—</span>
  if (cents === 0) return <span className="text-xs px-2 py-0.5 rounded bg-[#1A3A2A] text-[#4CAF50]">Cuadra</span>
  return cents < 0
    ? <span className="text-xs px-2 py-0.5 rounded bg-[#3A1A1A] text-[#E5533D] font-mono">Falta {fmt(-cents)}</span>
    : <span className="text-xs px-2 py-0.5 rounded bg-[#1A2A3A] text-[#42A5F5] font-mono">Sobra {fmt(cents)}</span>
}

export default function CashClose() {
  const settings = useAppStore(s => s.settings)
  const [open, setOpen]         = useState(null)
  const [history, setHistory]   = useState(null)
  const [from, setFrom]         = useState(daysAgo(29))
  const [to, setTo]             = useState(today())
  const [closing, setClosing]   = useState(null) // session id preseleccionada | 'new'
  const [ticket, setTicket]     = useState(null)

  useEffect(() => { loadOpen() }, [])
  useShortcuts({ F2: open?.length ? () => setClosing('new') : null })
  useEffect(() => { loadHistory() }, [from, to])

  async function loadOpen() {
    const sessions = await window.electronAPI.getCashSessions({ status: 'open' })
    setOpen(sessions)
  }

  async function loadHistory() {
    setHistory(await window.electronAPI.getCashSessions({ status: 'closed', from, to }))
  }

  function onClosed(session) {
    setClosing(null)
    setTicket(session)
    loadOpen()
    loadHistory()
    refreshAlerts()
    if (settings.auto_print === '1') printTicket(closingTicketHtml(session, settings)).catch(() => {})
  }

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-white font-bold text-lg">Cierres de caja</h1>
          <p className="text-[#555] text-xs mt-0.5">Cuadra el efectivo y los demás pagos contra lo registrado.</p>
        </div>
        <button onClick={() => setClosing('new')} disabled={!open?.length}
          className={`${BTN_PRIMARY} flex items-center gap-2 text-sm px-4 py-2`}>
          <LockIcon className="w-4 h-4" /> Nuevo cierre<Kbd>F2</Kbd>
        </button>
      </div>

      <div className="flex-1 overflow-auto px-6 py-5 space-y-6">
        {/* ─── Cajas abiertas ─────────────────────────── */}
        <section>
          <h2 className="text-[#666] text-xs uppercase tracking-wider mb-3">Cajas abiertas</h2>
          {!open ? <Spinner className="h-20" /> : open.length === 0 ? (
            <p className="text-[#555] text-sm">No hay cajas abiertas.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {open.map(s => (
                <div key={s.id} className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-white font-semibold">{s.register_name}</span>
                    <span className="text-xs text-[#4CAF50]">Abierta {fmtTime(s.opened_at)}</span>
                  </div>
                  <p className="text-[#666] text-xs mt-1">{s.user_name} · fondo {fmt(s.opening_amount_cents)}</p>
                  <div className="flex items-end justify-between mt-3">
                    <div>
                      <p className="text-white font-mono text-lg font-bold">{fmt(s.summary.total_sales_cents)}</p>
                      <p className="text-[#555] text-xs">{s.summary.tickets_count} tickets</p>
                    </div>
                    <button onClick={() => setClosing(s.id)} className={`${BTN_SECONDARY} px-3 py-1.5 text-xs`}>Cerrar caja</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ─── Historial ──────────────────────────────── */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[#666] text-xs uppercase tracking-wider">Cierres anteriores</h2>
            <div className="flex items-center gap-2">
              <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} aria-label="Desde" className={`${INPUT} !w-auto !py-1`} />
              <span className="text-[#555] text-xs">a</span>
              <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} aria-label="Hasta" className={`${INPUT} !w-auto !py-1`} />
            </div>
          </div>
          {!history ? <Spinner /> : history.length === 0 ? (
            <Empty icon={LockIcon} title="Sin cierres en este periodo" />
          ) : (
            <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                    <th className="text-left px-4 py-3 font-medium">Caja</th>
                    <th className="text-left px-4 py-3 font-medium">Cajero</th>
                    <th className="text-left px-4 py-3 font-medium">Apertura</th>
                    <th className="text-left px-4 py-3 font-medium">Cierre</th>
                    <th className="text-right px-4 py-3 font-medium">Fondo</th>
                    <th className="text-right px-4 py-3 font-medium">Ventas</th>
                    <th className="text-right px-4 py-3 font-medium">Tickets</th>
                    <th className="text-right px-4 py-3 font-medium">Resultado</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222]">
                  {history.map(s => (
                    <tr key={s.id} className="hover:bg-[#222]">
                      <td className="px-4 py-2.5 text-white font-medium">{s.register_name}</td>
                      <td className="px-4 py-2.5 text-[#888]">{s.user_name}</td>
                      <td className="px-4 py-2.5 text-[#888]">{fmtDateTime(s.opened_at)}</td>
                      <td className="px-4 py-2.5 text-[#888]">{fmtDateTime(s.closed_at)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#888]">{fmt(s.opening_amount_cents)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-white">{fmt(s.summary.total_sales_cents)}</td>
                      <td className="px-4 py-2.5 text-right text-[#888]">{s.summary.tickets_count}</td>
                      <td className="px-4 py-2.5 text-right"><DiffChip cents={s.difference_cents} /></td>
                      <td className="px-4 py-2.5 text-right">
                        <button onClick={() => setTicket(s)} className="text-[#888] hover:text-white p-1" title="Ver reporte">
                          <PrinterIcon className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {closing && open && (
        <CloseModal
          sessions={open}
          initialId={closing === 'new' ? null : closing}
          onClose={() => setClosing(null)}
          onClosed={onClosed}
        />
      )}

      {ticket && (
        <TicketModal title={`Cierre · ${ticket.register_name}`} html={closingTicketHtml(ticket, settings)} onClose={() => setTicket(null)}>
          <ClosingSummary session={ticket} />
        </TicketModal>
      )}
    </div>
  )
}

function ClosingSummary({ session }) {
  const s = session.summary
  return (
    <div className="bg-[#141414] rounded-lg p-3 space-y-1 text-sm">
      <div className="flex justify-between"><span className="text-[#888]">Total de ventas</span><span className="text-white font-mono">{fmt(s.total_sales_cents)}</span></div>
      <div className="flex justify-between"><span className="text-[#888]">Tickets</span><span className="text-white">{s.tickets_count}</span></div>
      <div className="flex justify-between items-center pt-1"><span className="text-[#888]">Resultado</span><DiffChip cents={s.difference_total} /></div>
    </div>
  )
}

// ─── Modal de cierre ─────────────────────────────────────────────────
// La fecha y hora no se editan; los montos se capturan sin ver lo esperado (conteo a ciegas).
function CloseModal({ sessions, initialId, onClose, onClosed }) {
  const { session: current, setSession } = usePosStore()
  const [sessionId, setSessionId] = useState(String(initialId || current?.id || sessions[0]?.id || ''))
  const [declared, setDeclared]   = useState({ efectivo: '', transferencia: '', tarjeta: '', credito: '' })
  const [notes, setNotes]         = useState('')
  const [clock, setClock]         = useState(now())
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy]           = useState(false)
  const [error, setError]         = useState('')

  useEffect(() => {
    const id = setInterval(() => setClock(now()), 1000)
    return () => clearInterval(id)
  }, [])

  const session = sessions.find(s => String(s.id) === sessionId)
  const totalDeclared = METHODS.reduce((t, m) => t + toCents(declared[m]), 0)

  async function save() {
    setBusy(true)
    setError('')
    try {
      const closed = await window.electronAPI.closeCashSession({
        session_id: session.id,
        declared: Object.fromEntries(METHODS.map(m => [m, toCents(declared[m])])),
        notes,
      })
      if (current?.id === closed.id) setSession(null)
      onClosed(closed)
    } catch (err) {
      setError(err.message)
      setBusy(false)
      setConfirming(false)
    }
  }

  return (
    <Modal
      title="Cierre de caja"
      subtitle={fmtLongDateTime(clock)}
      onClose={busy ? null : onClose}
      width="max-w-lg"
      keys={{ F4: !confirming && session ? () => setConfirming(true) : null }} // cerrar la caja se confirma con clic
      footer={confirming ? (
        <div className="space-y-3">
          <p className="text-sm text-[#E0A030]">
            ¿Cerrar {session?.register_name}? Después ya no se podrán registrar ni cancelar ventas de este turno.
          </p>
          <div className="flex gap-2">
            <button onClick={() => setConfirming(false)} disabled={busy} className={`${BTN_SECONDARY} flex-1 py-2.5 text-sm`}>Revisar</button>
            <button onClick={save} disabled={busy} className={`${BTN_PRIMARY} flex-1 py-2.5 text-sm font-semibold`}>
              {busy ? 'Cerrando...' : 'Sí, cerrar caja'}
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setConfirming(true)} disabled={!session} className={`${BTN_PRIMARY} w-full py-3 font-semibold`}>
          Guardar cierre · {fmt(totalDeclared)}<Kbd>F4</Kbd>
        </button>
      )}
    >
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha y hora del cierre">
            <input readOnly value={clock.toLocaleString('es-MX')} className={`${INPUT} text-[#888] cursor-not-allowed`} />
          </Field>
          <Field label="Caja">
            <select value={sessionId} onChange={e => setSessionId(e.target.value)} disabled={confirming} className={INPUT}>
              {sessions.map(s => <option key={s.id} value={s.id}>{s.register_name} — {s.user_name}</option>)}
            </select>
          </Field>
        </div>

        {session && (
          <div className="bg-[#141414] rounded-lg px-4 py-3 grid grid-cols-3 gap-2 text-sm">
            <div><p className="text-[#555] text-xs">Cajero</p><p className="text-white">{session.user_name}</p></div>
            <div><p className="text-[#555] text-xs">Apertura</p><p className="text-white">{fmtDateTime(session.opened_at)}</p></div>
            <div><p className="text-[#555] text-xs">Fondo inicial</p><p className="text-white font-mono">{fmt(session.opening_amount_cents)}</p></div>
          </div>
        )}

        <div>
          <p className="text-xs text-[#666] uppercase tracking-wider mb-2">Fondo final</p>
          <div className="space-y-2">
            {METHODS.map((m, i) => (
              <div key={m} className="grid grid-cols-[1fr_180px] items-center gap-3">
                <div>
                  <p className="text-white text-sm">{PAY_LABELS[m]}</p>
                  <p className="text-[#555] text-xs">
                    {m === 'efectivo' && 'Todo el efectivo del cajón (incluye el fondo inicial)'}
                    {m === 'transferencia' && 'Suma de transferencias recibidas'}
                    {m === 'tarjeta' && 'Suma de vouchers de la terminal'}
                    {m === 'credito' && 'Notas de clientes que pagarán después'}
                  </p>
                </div>
                <MoneyInput autoFocus={i === 0} value={declared[m]} disabled={confirming}
                  onChange={v => setDeclared(d => ({ ...d, [m]: v }))} />
              </div>
            ))}
          </div>
          <div className="flex justify-between mt-3 pt-3 border-t border-[#2A2A2A] text-sm">
            <span className="text-[#888]">Total declarado</span>
            <span className="text-white font-mono font-bold">{fmt(totalDeclared)}</span>
          </div>
        </div>

        {session?.summary.pending_count > 0 && (
          <p className="text-xs text-[#E0A030] bg-[#3A2E12] rounded px-3 py-2 flex gap-2">
            <AlertIcon className="w-4 h-4 shrink-0" />
            Hay {session.summary.pending_count} orden(es) pendientes en esta caja. No entran al cierre; se pueden cobrar después en otra caja.
          </p>
        )}

        <Field label="Notas (opcional)">
          <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} disabled={confirming}
            placeholder="Retiros, gastos pagados de caja, observaciones..." className={`${INPUT} resize-none`} />
        </Field>

        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}
