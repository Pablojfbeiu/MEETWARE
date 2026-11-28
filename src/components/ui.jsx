import { useEffect } from 'react'
import { XIcon } from './icons'
import { PAY_LABELS, PAY_COLORS, STATUS_LABELS } from '../utils/format'

export const INPUT =
  'w-full bg-[#141414] border border-[#2A2A2A] rounded px-3 py-2 text-sm text-white placeholder-[#444] focus:outline-none focus:border-[#C0392B] disabled:opacity-50'

export const BTN_PRIMARY =
  'bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium rounded transition-colors'

export const BTN_SECONDARY =
  'bg-[#252525] hover:bg-[#333] disabled:opacity-40 disabled:cursor-not-allowed text-[#CCC] hover:text-white font-medium rounded transition-colors'

export function Modal({ title, subtitle, onClose, children, footer, width = 'max-w-md' }) {
  useEffect(() => {
    if (!onClose) return
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className={`bg-[#1E1E1E] border border-[#2A2A2A] rounded-xl w-full ${width} shadow-2xl flex flex-col max-h-[92vh]`}>
        <div className="px-5 py-4 border-b border-[#2A2A2A] flex items-start justify-between shrink-0 gap-4">
          <div className="min-w-0">
            <h3 className="text-white font-semibold">{title}</h3>
            {subtitle && <p className="text-[#666] text-xs mt-0.5">{subtitle}</p>}
          </div>
          {onClose && (
            <button onClick={onClose} aria-label="Cerrar" className="text-[#555] hover:text-white transition-colors shrink-0">
              <XIcon className="w-5 h-5" />
            </button>
          )}
        </div>
        <div className="overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-5 py-4 border-t border-[#2A2A2A] shrink-0">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-xs text-[#666] mb-1.5 uppercase tracking-wider">{label}</span>
      {children}
      {hint && <span className="block text-xs text-[#555] mt-1">{hint}</span>}
    </label>
  )
}

export function MoneyInput({ value, onChange, autoFocus, placeholder = '0.00', onEnter, className = '', ...rest }) {
  return (
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555] text-sm">$</span>
      <input
        type="number" step="0.01" min="0"
        autoFocus={autoFocus}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && onEnter?.()}
        placeholder={placeholder}
        className={`${INPUT} pl-6 font-mono ${className}`}
        {...rest}
      />
    </div>
  )
}

export function Spinner({ className = 'h-40' }) {
  return (
    <div className={`flex items-center justify-center ${className}`}>
      <div className="w-6 h-6 border-2 border-[#C0392B] border-t-transparent rounded-full animate-spin" />
    </div>
  )
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-[#444] gap-2">
      {Icon && <Icon className="w-10 h-10" />}
      <p className="text-sm">{title}</p>
      {children}
    </div>
  )
}

export function PayBadge({ method }) {
  if (!method) return <span className="text-[#444]">—</span>
  const color = PAY_COLORS[method] || '#888'
  return (
    <span className="inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded font-medium"
      style={{ backgroundColor: color + '1F', color }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
      {PAY_LABELS[method] || method}
    </span>
  )
}

const STATUS_STYLES = {
  pending:   'bg-[#3A2E12] text-[#E0A030]',
  completed: 'bg-[#1A3A2A] text-[#4CAF50]',
  cancelled: 'bg-[#3A1A1A] text-[#E5533D]',
}

export function StatusBadge({ status }) {
  return (
    <span className={`text-xs px-2 py-0.5 rounded font-medium ${STATUS_STYLES[status] || 'bg-[#2A2A2A] text-[#888]'}`}>
      {STATUS_LABELS[status] || status}
    </span>
  )
}

export function ErrorText({ children }) {
  if (!children) return null
  return <p className="text-sm text-[#E5533D] bg-[#3A1A1A] rounded px-3 py-2">{children}</p>
}

export function Kpi({ label, value, sub, accent, tone }) {
  const color = tone === 'bad' ? 'text-[#E5533D]' : tone === 'warn' ? 'text-[#E0A030]' : tone === 'good' ? 'text-[#4CAF50]' : 'text-white'
  return (
    <div className={`rounded-lg p-4 border bg-[#1E1E1E] ${accent ? 'border-[#C0392B]/40' : 'border-[#2A2A2A]'}`}>
      <p className="text-[#666] text-xs uppercase tracking-wider mb-1">{label}</p>
      <p className={`text-2xl font-bold font-mono ${color}`}>{value}</p>
      {sub && <p className="text-[#555] text-xs mt-1">{sub}</p>}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex gap-1">
      {tabs.map(t => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`px-3 py-1.5 rounded text-sm transition-colors flex items-center gap-2 ${
            value === t.id ? 'bg-[#C0392B] text-white font-medium' : 'bg-[#222] text-[#888] hover:text-white'
          }`}
        >
          {t.label}
          {t.count > 0 && (
            <span className={`text-xs px-1.5 rounded-full ${value === t.id ? 'bg-white/20' : 'bg-[#333] text-[#CCC]'}`}>
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
