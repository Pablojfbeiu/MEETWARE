import { useEffect, useRef } from 'react'

/**
 * Atajos de teclado. Un solo escucha para toda la app:
 *  - con un cuadro abierto (modal) solo responde el último que se abrió;
 *  - sin cuadros, responde la pantalla y después el menú.
 * keys: { F4: fn, Enter: fn, 'Ctrl+1': fn, '*': (tecla, evento) => true si la usó }.
 * Una tecla con valor null se apaga: no hace nada ni llega al navegador.
 */
const layers = []

export const isField = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)

function keyName(e) {
  // El teclado numérico escribe números aunque Bloq Num esté apagado.
  const pad = /^Numpad(\d)$/.exec(e.code)
  if (pad && !e.ctrlKey) return pad[1]
  if (e.code === 'NumpadDecimal') return '.'
  const digit = /^Digit(\d)$/.exec(e.code)
  if (e.ctrlKey) return `Ctrl+${digit ? digit[1] : e.key}`
  return e.key
}

function onKeyDown(e) {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey) return
  const key = keyName(e)
  if (e.repeat && key !== 'Backspace') return // dejar presionada una tecla no repite la acción

  const modals = layers.filter(l => l.modal)
  const overlay = document.querySelector('.fixed.inset-0') // cuadros que no usan atajos
  const active = modals.length ? [modals[modals.length - 1]] : overlay ? [] : [...layers]

  for (const layer of active) {
    const keys = layer.keys.current
    if (key in keys) {
      e.preventDefault()
      keys[key]?.(e)
      return
    }
    if (keys['*']?.(key, e)) {
      e.preventDefault()
      return
    }
  }
}

export function useShortcuts(keys, { modal = false } = {}) {
  const ref = useRef(keys)
  ref.current = keys
  useEffect(() => {
    const layer = { keys: ref, modal }
    if (layers.length === 0) window.addEventListener('keydown', onKeyDown)
    layers.push(layer)
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      if (layers.length === 0) window.removeEventListener('keydown', onKeyDown)
    }
  }, [modal])
}

// Con mouse. En tablets no se enfoca solo: abriría el teclado en pantalla.
const hasMouse = () => window.matchMedia('(pointer: fine)').matches

/**
 * Deja el buscador listo para escribir: al abrir, al cerrar un cuadro (busy pasa a false)
 * y al volver a la ventana. typeAnywhere va en '*': si se teclea fuera de un campo, cae en el buscador.
 */
export function useSearchFocus(busy) {
  const ref = useRef(null)
  useEffect(() => {
    const focus = () => { if (!busy && hasMouse() && !isField(document.activeElement)) ref.current?.focus() }
    focus()
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [busy])

  const typeAnywhere = (key, e) => {
    if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !isField(e.target)) ref.current?.focus()
    return false // la tecla se escribe en el buscador
  }
  const select = () => { ref.current?.focus(); ref.current?.select() }
  return { ref, typeAnywhere, select }
}

/**
 * Teclado para capturar kilos o piezas. El primer número reemplaza lo que había
 * (corregir 2 por 1.5 no da 21.5). Regresa press(tecla), preset(valor) y '*' para useShortcuts.
 */
export function useNumberPad(setValue, { decimals }) {
  const typed = useRef(false)
  function press(k) {
    const replace = !typed.current && k !== '←'
    typed.current = true
    setValue(v => {
      const cur = replace ? '' : v
      if (k === '←') return cur.slice(0, -1)
      if (k === '.') return !decimals || cur.includes('.') ? v : (cur || '0') + '.'
      return cur === '0' ? k : cur + k
    })
  }
  const preset = (v) => { typed.current = false; setValue(() => String(v)) }
  const anyKey = (key) => {
    if (/^\d$/.test(key)) press(key)
    else if (key === '.' || key === ',' || key === 'Decimal') press('.')
    else if (key === 'Backspace') press('←')
    else return false
    return true
  }
  return { press, preset, anyKey }
}
