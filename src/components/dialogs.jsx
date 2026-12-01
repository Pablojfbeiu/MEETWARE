import useAppStore from '../stores/appStore'
import { useState } from 'react'
import { Modal, ErrorText, INPUT, BTN_PRIMARY, BTN_SECONDARY } from './ui'
import { PrinterIcon } from './icons'

export async function printTicket(html) {
  return window.electronAPI.printHtml(html, useAppStore.getState().place?.register?.id)
}

// Vista previa del ticket tal como sale en la térmica. iframe sandbox: sin scripts.
export function TicketModal({ title = 'Ticket', html, onClose, children }) {
  const [state, setState] = useState('idle') // idle | printing | done | error
  const [error, setError] = useState('')

  async function handlePrint() {
    setState('printing')
    setError('')
    try {
      const r = await printTicket(html)
      setState(r?.ok ? 'done' : 'idle')
    } catch (err) {
      setError(err.message)
      setState('error')
    }
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      width="max-w-sm"
      footer={
        <div className="flex gap-2">
          <button onClick={onClose} className={`${BTN_SECONDARY} flex-1 py-2.5 text-sm`}>Cerrar</button>
          <button onClick={handlePrint} disabled={state === 'printing'} className={`${BTN_PRIMARY} flex-1 py-2.5 text-sm flex items-center justify-center gap-2`}>
            <PrinterIcon className="w-4 h-4" />
            {state === 'printing' ? 'Imprimiendo...' : state === 'done' ? 'Impreso ✓' : 'Imprimir'}
          </button>
        </div>
      }
    >
      <div className="p-4 space-y-3">
        {children}
        <div className="bg-[#2A2A2A] rounded-lg p-3 flex justify-center">
          <iframe
            title="Vista previa del ticket"
            sandbox=""
            srcDoc={html}
            className="bg-white rounded shadow w-[240px] h-[440px]"
          />
        </div>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}

const DEFAULT_REASONS = ['Error de captura', 'Cliente ya no lo quiso', 'Producto no disponible', 'Precio incorrecto']

// Cancelar nunca borra: siempre pide el motivo.
export function ReasonModal({ title, subtitle, confirmLabel = 'Cancelar orden', reasons = DEFAULT_REASONS, onClose, onConfirm }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function confirm() {
    if (!reason.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm(reason.trim())
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={busy ? null : onClose}
      footer={
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} disabled={busy} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>Volver</button>
          <button onClick={confirm} disabled={!reason.trim() || busy} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
            {busy ? 'Guardando...' : confirmLabel}
          </button>
        </div>
      }
    >
      <div className="p-5 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {reasons.map(r => (
            <button key={r} onClick={() => setReason(r)}
              className={`px-2.5 py-1 rounded text-xs transition-colors ${
                reason === r ? 'bg-[#C0392B] text-white' : 'bg-[#252525] text-[#888] hover:text-white'
              }`}>
              {r}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="block text-xs text-[#666] mb-1.5 uppercase tracking-wider">Motivo</span>
          <textarea
            autoFocus rows={3} value={reason} onChange={e => setReason(e.target.value)}
            placeholder="Escribe por qué se cancela..."
            className={`${INPUT} resize-none`}
          />
        </label>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  )
}
