// Piezas comunes de las pantallas web (tabla de despacho, toma de pedidos y preparación).
import { useState } from 'react'
import Kbd from '../components/Kbd'
import { useShortcuts, useNumberPad } from '../utils/shortcuts'
import { fmt } from '../utils/format'

export const TOKEN = 'meetware.tabla.token'
export const LAST_STATION = 'meetware.tabla.station'
export const store = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch {} },
}

export async function api(path, { method = 'GET', body } = {}) {
  const token = store.get(TOKEN)
  const res = await fetch(`/api/tabla/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || 'Sin conexión con la caja')
    err.status = res.status
    throw err
  }
  return data
}

export function beep() {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    o.frequency.value = 880
    o.connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.15)
  } catch {}
}

export const BTN = 'rounded-lg font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed'
export const RED = `${BTN} bg-[#C0392B] hover:bg-[#A93226] text-white`
export const GREEN = `${BTN} bg-[#2E7D32] hover:bg-[#276C2B] text-white`
export const GRAY = `${BTN} bg-[#252525] hover:bg-[#333] text-[#DDD]`
export const INPUT = 'w-full bg-[#141414] border border-[#2A2A2A] rounded-lg px-3 py-3 text-base text-white placeholder-[#555] focus:outline-none focus:border-[#C0392B]'

// Teclado numérico para kilos o piezas. Sin price_cents (preparación) no muestra precios.
// onRemove (opcional): quitar el producto con Supr.
export function Cantidad({ product, value: initial, title, confirmLabel, onCancel, onConfirm, onRemove }) {
  const [value, setValue] = useState(initial)
  const isKg = product.unit === 'kg'
  const n = parseFloat(value) || 0
  const priced = product.price_cents != null
  const pad = useNumberPad(setValue, { decimals: isKg })
  useShortcuts({
    Enter: n > 0 ? () => onConfirm(value) : null,
    Escape: onCancel,
    ...(onRemove ? { Delete: onRemove } : {}),
    '*': pad.anyKey,
  }, { modal: true })

  return (
    <div className="fixed inset-0 bg-black/80 flex items-end sm:items-center justify-center z-40">
      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-t-2xl sm:rounded-2xl w-full sm:w-96 p-4">
        <p className="text-white font-semibold text-lg">{product.name}</p>
        {title && <p className="text-[#888] text-sm">{title}</p>}
        {priced && <p className="text-[#C0392B] text-sm">{fmt(product.price_cents)}/{product.unit}</p>}
        <div className="bg-[#141414] rounded-lg my-3 px-4 py-3 text-right">
          <span className="text-5xl font-mono text-white">{value || '0'}</span>
          <span className="text-[#666] ml-1">{product.unit}</span>
          {priced && n > 0 && <p className="text-[#C0392B] font-mono">= {fmt(Math.round(n * product.price_cents))}</p>}
        </div>
        {isKg && (
          <div className="grid grid-cols-4 gap-2 mb-2">
            {['0.25', '0.5', '0.75', '1'].map(v => <button key={v} onClick={() => pad.preset(v)} className={`${GRAY} py-3 text-sm`}>{v} kg</button>)}
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', isKg ? '.' : '', '0', '←'].map((k, i) => (
            k ? <button key={i} onClick={() => pad.press(k)} className={`${GRAY} py-4 text-2xl`}>{k}</button> : <div key={i} />
          ))}
        </div>
        {onRemove && (
          <button onClick={onRemove} className="w-full mt-3 py-2 text-sm text-[#E5533D]">Quitar de la orden<Kbd>Supr</Kbd></button>
        )}
        <div className="grid grid-cols-2 gap-2 mt-3">
          <button onClick={onCancel} className={`${GRAY} py-4`}>Cancelar<Kbd>Esc</Kbd></button>
          <button onClick={() => onConfirm(value)} className={`${RED} py-4`}>{confirmLabel || (n > 0 ? 'Agregar' : 'Quitar')}{n > 0 && <Kbd>Enter</Kbd>}</button>
        </div>
      </div>
    </div>
  )
}

export function Header({ title, subtitle, user, onLogout, children }) {
  return (
    <header className="h-14 shrink-0 bg-[#111] border-b border-[#2A2A2A] px-4 flex items-center gap-3">
      <span className="font-bold whitespace-nowrap">{title}</span>
      {subtitle && <span className="text-sm text-[#E0A030] truncate">{subtitle}</span>}
      {children}
      <span className="text-sm text-[#777] ml-auto whitespace-nowrap">{user.name}</span>
      <button onClick={onLogout} className="text-sm text-[#888] hover:text-white px-2 py-1">Salir</button>
    </header>
  )
}
