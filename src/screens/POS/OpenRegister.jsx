import { useEffect, useState } from 'react'
import usePosStore from '../../stores/posStore'
import { Field, MoneyInput, ErrorText, INPUT, BTN_PRIMARY, BTN_SECONDARY, Spinner } from '../../components/ui'
import { CashIcon } from '../../components/icons'
import { fmt, fmtTime, fmtLongDateTime, toCents, now } from '../../utils/format'
import { refreshAlerts } from '../../utils/session'

// Apertura de caja: fecha y hora, caja, cajero (con PIN) y fondo inicial,
// más el apartado de cajas habilitadas para retomar una que ya está abierta.
export default function OpenRegister() {
  const setSession = usePosStore(s => s.setSession)
  const [registers, setRegisters] = useState(null)
  const [users, setUsers]         = useState([])
  const [form, setForm]           = useState({ register_id: '', user_id: '', pin: '', opening: '' })
  const [clock, setClock]         = useState(now())
  const [busy, setBusy]           = useState(false)
  const [error, setError]         = useState('')

  useEffect(() => {
    load()
    const id = setInterval(() => setClock(now()), 1000)
    return () => clearInterval(id)
  }, [])

  async function load() {
    const [regs, us] = await Promise.all([window.electronAPI.getRegisters(), window.electronAPI.getUsers()])
    setRegisters(regs)
    const activeUsers = us.filter(u => u.active)
    setUsers(activeUsers)
    const firstFree = regs.find(r => r.active && !r.session_id)
    setForm(f => ({
      ...f,
      register_id: f.register_id || (firstFree ? String(firstFree.id) : ''),
      user_id: f.user_id || (activeUsers.length === 1 ? String(activeUsers[0].id) : ''),
    }))
  }

  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); setError('') }

  async function handleOpen() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const s = await window.electronAPI.openCashSession({
        register_id: Number(form.register_id),
        user_id: Number(form.user_id),
        pin: form.pin,
        opening_amount_cents: toCents(form.opening),
      })
      setSession(s)
      refreshAlerts()
    } catch (err) {
      setError(err.message)
      setForm(f => ({ ...f, pin: '' }))
    } finally {
      setBusy(false)
    }
  }

  async function resumeSession(reg) {
    setSession(await window.electronAPI.getCashSession(reg.session_id))
  }

  if (!registers) return <Spinner className="h-full" />

  const available = registers.filter(r => r.active && !r.session_id)
  const canOpen = form.register_id && form.user_id && form.pin.length >= 4

  return (
    <div className="h-full overflow-y-auto bg-[#1A1A1A] flex items-center justify-center p-6">
      <div className="grid grid-cols-[minmax(0,400px)_minmax(0,360px)] gap-6 w-full max-w-4xl justify-center">

        {/* ─── Apertura ─────────────────────────────── */}
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-xl p-6 shadow-2xl">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-11 h-11 rounded-full bg-[#C0392B]/10 flex items-center justify-center">
              <CashIcon className="w-6 h-6 text-[#C0392B]" />
            </div>
            <div>
              <h2 className="text-white font-bold text-lg">Apertura de caja</h2>
              <p data-clock className="text-[#666] text-xs">{fmtLongDateTime(clock)}</p>
            </div>
          </div>

          <div className="space-y-4">
            <Field label="Caja a abrir">
              <select value={form.register_id} onChange={e => set('register_id', e.target.value)} className={INPUT}>
                <option value="">{available.length ? 'Seleccionar caja...' : 'Todas las cajas están abiertas'}</option>
                {available.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>

            <div className="grid grid-cols-[1fr_120px] gap-3">
              <Field label="Cajero">
                <select value={form.user_id} onChange={e => set('user_id', e.target.value)} className={INPUT}>
                  <option value="">Seleccionar...</option>
                  {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </Field>
              <Field label="PIN">
                <input
                  type="password" inputMode="numeric" maxLength={8} autoComplete="off"
                  value={form.pin}
                  onChange={e => set('pin', e.target.value.replace(/\D/g, ''))}
                  onKeyDown={e => e.key === 'Enter' && canOpen && handleOpen()}
                  placeholder="••••"
                  className={`${INPUT} font-mono tracking-[0.3em] text-center`}
                />
              </Field>
            </div>

            <Field label="Fondo inicial" hint="Efectivo con el que arranca la caja (para dar cambio).">
              <MoneyInput value={form.opening} onChange={v => set('opening', v)} onEnter={() => canOpen && handleOpen()} className="py-2.5" />
            </Field>

            <ErrorText>{error}</ErrorText>

            <button onClick={handleOpen} disabled={!canOpen || busy} className={`${BTN_PRIMARY} w-full py-3 font-semibold`}>
              {busy ? 'Abriendo...' : 'Abrir caja'}
            </button>
          </div>
        </div>

        {/* ─── Cajas habilitadas ─────────────────────── */}
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-xl p-5 self-start">
          <h3 className="text-white font-semibold text-sm">Cajas habilitadas</h3>
          <p className="text-[#555] text-xs mt-0.5 mb-4">Agrega o deshabilita cajas en Configuración → Cajas.</p>
          <div className="space-y-2">
            {registers.filter(r => r.active).map(r => (
              <div key={r.id} className="bg-[#161616] border border-[#262626] rounded-lg px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-white text-sm font-medium">{r.name}</span>
                  {r.session_id ? (
                    <span className="text-xs px-2 py-0.5 rounded bg-[#1A3A2A] text-[#4CAF50]">Abierta</span>
                  ) : (
                    <span className="text-xs px-2 py-0.5 rounded bg-[#2A2A2A] text-[#888]">Cerrada</span>
                  )}
                </div>
                {r.session_id && (
                  <div className="flex items-end justify-between mt-2 gap-2">
                    <p className="text-[#777] text-xs leading-relaxed">
                      {r.user_name} · desde {fmtTime(r.opened_at)}<br />
                      Fondo {fmt(r.opening_amount_cents)}
                    </p>
                    <button onClick={() => resumeSession(r)} className={`${BTN_SECONDARY} px-3 py-1.5 text-xs shrink-0`}>
                      Usar esta caja
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
