import { useEffect, useRef, useState } from 'react'
import { INPUT } from './ui'
import { matchProducts, pickProduct } from '../utils/search'

const MAX = 8
const label = (p) => `${p.code ? `${p.code} · ` : ''}${p.name}`

/**
 * Buscador de producto por nombre o clave. Enter elige la clave exacta o el renglón marcado;
 * las flechas cambian el renglón. onPick(producto | null).
 */
export default function ProductPicker({ products, value, onPick, autoFocus = false }) {
  const selected = products.find(p => String(p.id) === String(value)) || null
  const [text, setText]     = useState(null) // null = muestra el producto elegido
  const [cursor, setCursor] = useState(0)
  const list = useRef(null)

  const open = text !== null
  const results = open ? matchProducts(products, text).slice(0, MAX) : []

  useEffect(() => {
    if (open) list.current?.children[cursor]?.scrollIntoView({ block: 'nearest' })
  }, [open, cursor])

  function choose(p) {
    setText(null)
    onPick(p)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setText(''); setCursor(0) }
      else setCursor(c => Math.max(0, Math.min(results.length - 1, c + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (!open) { if (selected) onPick(selected); return }
      // Con texto vacío no se elige nada por accidente, salvo que se haya movido con las flechas.
      const target = cursor === 0 ? pickProduct(products, text) || (text.trim() ? results[0] : null) : results[cursor]
      if (target) choose(target)
    } else if (e.key === 'Escape' && open) {
      e.preventDefault() // cierra la lista, no el cuadro
      e.stopPropagation()
      setText(null)
    }
  }

  return (
    <div className="relative">
      <input
        autoFocus={autoFocus} autoComplete="off" spellCheck={false} role="combobox" aria-expanded={open}
        aria-label="Producto" placeholder="Nombre o código"
        value={open ? text : selected ? label(selected) : ''}
        onFocus={e => e.target.select()}
        onChange={e => { setText(e.target.value); setCursor(0) }}
        onKeyDown={onKeyDown}
        onClick={() => { if (!open) { setText(''); setCursor(0) } }}
        onBlur={() => setText(null)}
        className={`${INPUT} ${!open && selected ? '' : 'border-[#555]'}`}
      />
      {open && (
        <ul ref={list} role="listbox" className="absolute z-10 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded border border-[#444] bg-[#222] shadow-2xl">
          {results.map((p, i) => (
            <li
              key={p.id} role="option" aria-selected={i === cursor}
              onMouseDown={e => { e.preventDefault(); choose(p) }} // antes de que el campo pierda el foco
              onMouseEnter={() => setCursor(i)}
              className={`px-3 py-2 text-sm cursor-pointer flex gap-3 ${i === cursor ? 'bg-[#C0392B] text-white' : 'text-[#DDD]'}`}
            >
              <span className="font-mono w-14 shrink-0 opacity-80">{p.code || '—'}</span>
              <span>{p.name}</span>
            </li>
          ))}
          {results.length === 0 && <li className="px-3 py-2 text-sm text-[#E0A030]">Ningún producto coincide</li>}
        </ul>
      )}
    </div>
  )
}
