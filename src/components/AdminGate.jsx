import { useEffect, useState } from 'react'
import useAppStore from '../stores/appStore'
import { Modal, ErrorText, INPUT, BTN_PRIMARY, BTN_SECONDARY } from './ui'
import { LockIcon } from './icons'

// Estado de administrador de esta ventana (el proceso principal es quien lo hace valer).
export async function refreshAdmin() {
  try {
    useAppStore.getState().setAdmin(await window.electronAPI.getAdminStatus())
  } catch {
    useAppStore.getState().setAdmin(null)
  }
}

export const isAdminError = (err) => /Solo el administrador/.test(err?.message || '')

/**
 * Banner de modo administrador. Sin desbloquear, la pantalla queda en solo consulta.
 * `blocking` = la pantalla completa requiere administrador (Configuración).
 */
export default function AdminGate({ what = 'cambiar precios y datos de los cortes', blocking = false, children }) {
  const admin = useAppStore(s => s.admin)
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    refreshAdmin()
    const id = setInterval(refreshAdmin, 30000)
    return () => clearInterval(id)
  }, [])

  async function lock() {
    await window.electronAPI.lockAdmin()
    refreshAdmin()
  }

  const banner = admin ? (
    <div className="flex items-center justify-between gap-3 bg-[#1A3A2A]/50 border border-[#1A3A2A] rounded-lg px-4 py-2 text-sm">
      <span className="text-[#8FBF91]">Modo administrador · {admin.name} · se bloquea solo tras 10 min sin uso</span>
      <button onClick={lock} className="text-xs text-[#CCC] hover:text-white flex items-center gap-1.5">
        <LockIcon className="w-4 h-4" /> Bloquear
      </button>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-3 bg-[#3A2E12]/40 border border-[#3A2E12] rounded-lg px-4 py-2 text-sm">
      <span className="text-[#E0A030]">Solo consulta. Para {what} se necesita el PIN de administrador.</span>
      <button onClick={() => setAsking(true)} className={`${BTN_PRIMARY} px-3 py-1.5 text-xs whitespace-nowrap`}>Desbloquear</button>
    </div>
  )

  return (
    <>
      {blocking && !admin ? (
        <div className="h-full flex items-center justify-center bg-[#1A1A1A] p-6">
          <div className="text-center max-w-sm">
            <div className="w-14 h-14 rounded-full bg-[#3A2E12] flex items-center justify-center mx-auto mb-4">
              <LockIcon className="w-7 h-7 text-[#E0A030]" />
            </div>
            <h2 className="text-white font-bold text-lg">Solo administrador</h2>
            <p className="text-[#777] text-sm mt-1 mb-5">Para {what} desbloquea con el PIN de administrador.</p>
            <button onClick={() => setAsking(true)} className={`${BTN_PRIMARY} px-5 py-2.5 text-sm`}>Desbloquear</button>
          </div>
        </div>
      ) : (
        children ? children(banner) : banner
      )}
      {asking && <UnlockModal onClose={() => setAsking(false)} />}
    </>
  )
}

export function UnlockModal({ onClose }) {
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function unlock() {
    if (pin.length < 4 || busy) return
    setBusy(true)
    setError('')
    try {
      await window.electronAPI.unlockAdmin(pin)
      await refreshAdmin()
      onClose()
    } catch (err) {
      setError(err.message)
      setPin('')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Desbloquear administrador"
      subtitle="Cambios de precios, cortes y configuración"
      onClose={busy ? null : onClose}
      width="max-w-xs"
      footer={
        <div className="flex gap-2">
          <button onClick={onClose} className={`${BTN_SECONDARY} flex-1 py-2.5 text-sm`}>Cancelar</button>
          <button onClick={unlock} disabled={pin.length < 4 || busy} className={`${BTN_PRIMARY} flex-1 py-2.5 text-sm`}>
            {busy ? 'Verificando...' : 'Desbloquear'}
          </button>
        </div>
      }
    >
      <div className="p-5 space-y-3">
        <input
          autoFocus type="password" inputMode="numeric" maxLength={8} autoComplete="off"
          value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setError('') }}
          onKeyDown={e => e.key === 'Enter' && unlock()}
          placeholder="PIN de administrador"
          className={`${INPUT} text-center font-mono tracking-[0.3em] text-lg`}
        />
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}
