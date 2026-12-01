// Búsqueda de productos por nombre (sin importar acentos) o por clave, igual en caja, tablas y entradas.
const norm = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const codesOf = (p) => [p.code, ...(p.alt_codes || [])].filter(Boolean).map(norm)

export function matchProducts(products, text) {
  const q = norm(text)
  if (!q) return products
  const rank = (p) => {
    const codes = codesOf(p)
    if (codes.includes(q)) return 0
    if (codes.some(c => c.startsWith(q))) return 1
    const name = norm(p.name)
    return name.startsWith(q) ? 2 : name.includes(q) ? 3 : -1
  }
  return products.map(p => [rank(p), p]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).map(([, p]) => p)
}

// Lo que se elige con Enter: la clave exacta o el único resultado. Si hay duda, nada.
export function pickProduct(products, text, shown = matchProducts(products, text)) {
  const q = norm(text)
  if (!q) return null
  return products.find(p => codesOf(p).includes(q)) || (shown.length === 1 ? shown[0] : null)
}
