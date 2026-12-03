import { useState } from 'react'
import useAppStore from '../stores/appStore'
import { Modal } from './ui'
import { TerminalPanel } from '../screens/Settings/Computadoras'

// En una terminal sin conexión con la principal: aviso arriba de todo, con la opción de cambiar la
// dirección o dejar de usar la principal sin tener que entrar (sin conexión no se puede entrar con PIN).
export default function NetBanner() {
  const net = useAppStore(s => s.net)
  const [open, setOpen] = useState(false)
  if (net?.mode !== 'terminal') return null
  const ok = net.connected && net.authorized
  if (ok && !net.version_mismatch && !open) return null

  return (
    <>
      {!ok ? (
        <div data-net-banner className="fixed top-0 inset-x-0 z-[60] bg-[#7A1F17] text-white text-sm px-4 py-2 flex items-center justify-between gap-4">
          <span>{net.error || `Conectando con ${net.principal_name || 'la computadora principal'}…`} Se reintenta solo.</span>
          <button onClick={() => setOpen(true)} className="underline whitespace-nowrap">Opciones</button>
        </div>
      ) : net.version_mismatch && (
        <div className="fixed bottom-0 inset-x-0 z-[60] bg-[#3A2E12] text-[#E0A030] text-xs px-4 py-1.5 text-center">
          Esta computadora tiene Meetware {net.version} y la principal {net.principal_version}: instala la misma versión en las dos.
        </div>
      )}
      {open && (
        <Modal title="Conexión con la computadora principal" onClose={() => setOpen(false)} width="max-w-xl">
          <div className="p-5"><TerminalPanel status={net} /></div>
        </Modal>
      )}
    </>
  )
}
