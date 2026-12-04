import { useState } from 'react'
import { Modal, INPUT, BTN_PRIMARY, BTN_SECONDARY, ErrorText } from '../../components/ui'
import TablaFrame from './TablaFrame'

// Computadora que siempre es una tabla: la tabla ocupa toda la pantalla y el carnicero entra en ella.
export function FixedTabla({ fixed }) {
  if (!fixed.url) {
    return (
      <div className="h-screen bg-[#1A1A1A] flex flex-col items-center justify-center gap-6 p-6">
        <p className="text-[#E0A030] text-lg text-center">Las tablas están apagadas. El dueño las activa en Configuración → Tablas.</p>
        <ExitFixed fixed={fixed} />
      </div>
    )
  }
  return (
    <div className="relative">
      <TablaFrame url={fixed.url} />
      <div className="fixed bottom-2 left-3 opacity-40 hover:opacity-100"><ExitFixed fixed={fixed} small /></div>
    </div>
  )
}

const label = (fixed) => (fixed.use === 'tabla' ? fixed.station.name : fixed.register.name)

// Solo el dueño, con su PIN, regresa la computadora a uso normal.
export function ExitFixed({ fixed, small }) {
  const [open, setOpen] = useState(false)
  const [pin, setPin]   = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function exit() {
    if (pin.length < 4 || busy) return
    setBusy(true)
    setError('')
    try {
      await window.electronAPI.clearFixedUse(pin)
      window.location.reload()
    } catch (err) {
      setError(err.message)
      setPin('')
      setBusy(false)
    }
  }

  const close = () => { setOpen(false); setPin(''); setError('') }

  return (
    <>
      <button data-exit-fixed onClick={() => setOpen(true)}
        className={small ? 'text-xs text-[#AAA] bg-[#111] rounded px-2 py-1' : 'text-sm text-[#888] hover:text-white'}>
        Esta computadora es {label(fixed)} · Cambiar
      </button>
      {open && (
        <Modal title="Usar esta computadora para otra cosa" subtitle="Solo el dueño" onClose={close} keys={{ Enter: exit }}
          footer={<div className="flex justify-end gap-2">
            <button onClick={close} className={BTN_SECONDARY}>Cancelar</button>
            <button onClick={exit} disabled={pin.length < 4 || busy} className={BTN_PRIMARY}>{busy ? '...' : 'Quitar uso fijo'}</button>
          </div>}>
          <div className="p-5 space-y-3">
            <p className="text-[#AAA] text-sm">Deja de ser {label(fixed)} y vuelve a mostrar la entrada normal de Meetware.</p>
            <input type="password" inputMode="numeric" autoFocus value={pin} placeholder="PIN del dueño" aria-label="PIN del dueño"
              onChange={e => { setError(''); setPin(e.target.value.replace(/\D/g, '').slice(0, 8)) }} className={INPUT} />
            <ErrorText>{error}</ErrorText>
          </div>
        </Modal>
      )}
    </>
  )
}
