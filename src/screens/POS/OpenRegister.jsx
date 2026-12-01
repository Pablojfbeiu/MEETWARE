import { useEffect, useState } from 'react'
import usePosStore from '../../stores/posStore'
import useAppStore from '../../stores/appStore'
import { Field, MoneyInput, ErrorText, BTN_PRIMARY } from '../../components/ui'
import Kbd from '../../components/Kbd'
import { CashIcon } from '../../components/icons'
import { fmtLongDateTime, toCents, now } from '../../utils/format'
import { refreshAlerts } from '../../utils/session'

// Apertura de caja: la persona y la caja ya se eligieron al entrar; solo falta el fondo inicial.
export default function OpenRegister() {
  const setSession = usePosStore(s => s.setSession)
  const user = useAppStore(s => s.user)
  const register = useAppStore(s => s.place.register)
  const [opening, setOpening] = useState('')
  const [clock, setClock]     = useState(now())
  const [busy, setBusy]       = useState(false)
  const [error, setError]     = useState('')

  useEffect(() => {
    const id = setInterval(() => setClock(now()), 1000)
    return () => clearInterval(id)
  }, [])

  async function handleOpen() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setSession(await window.electronAPI.openCashSession({
        register_id: register.id,
        opening_amount_cents: toCents(opening),
      }))
      refreshAlerts()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-[#1A1A1A] flex items-center justify-center p-6">
      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-xl p-6 shadow-2xl w-full max-w-md">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-11 h-11 rounded-full bg-[#C0392B]/10 flex items-center justify-center">
            <CashIcon className="w-6 h-6 text-[#C0392B]" />
          </div>
          <div>
            <h2 className="text-white font-bold text-lg">Apertura de caja</h2>
            <p data-clock className="text-[#888] text-xs">{fmtLongDateTime(clock)}</p>
          </div>
        </div>

        <div className="space-y-4">
          <p className="text-base text-[#AAA]">
            <span className="text-white font-semibold">{user.name}</span> va a abrir{' '}
            <span className="text-white font-semibold">{register.name}</span>
          </p>
          <Field label="Fondo inicial" hint="Efectivo con el que arranca la caja (para dar cambio).">
            <MoneyInput autoFocus value={opening} onChange={setOpening} onEnter={handleOpen} className="!py-3 !text-lg" />
          </Field>
          <ErrorText>{error}</ErrorText>
          <button onClick={handleOpen} disabled={busy} className={`${BTN_PRIMARY} w-full py-3 text-base font-semibold`}>
            {busy ? 'Abriendo...' : 'Abrir caja'}<Kbd>Enter</Kbd>
          </button>
        </div>
      </div>
    </div>
  )
}
