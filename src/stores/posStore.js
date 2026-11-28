import { create } from 'zustand'

const SESSION_KEY = 'meetware.session_id'

const lineFor = (product, quantity, unitPrice = product.price_cents) => ({
  product,
  quantity,
  unit_price_cents: unitPrice,
  subtotal_cents: Math.round(quantity * unitPrice),
})

const usePosStore = create((set, get) => ({
  // Sesión de caja con la que trabaja esta computadora.
  session: null,
  setSession: (session) => {
    try {
      if (session) localStorage.setItem(SESSION_KEY, String(session.id))
      else localStorage.removeItem(SESSION_KEY)
    } catch {}
    set({ session })
  },
  rememberedSessionId: () => {
    try { return Number(localStorage.getItem(SESSION_KEY)) || null } catch { return null }
  },

  cart: [],

  // Lista de precios de la venta en curso (null = precio general).
  priceListId: null,
  setPriceListId: (priceListId, priceOf) => set({
    priceListId,
    cart: get().cart.map(i => lineFor(i.product, i.quantity, priceOf(i.product))),
  }),

  addItem: (product, quantity, unitPrice = product.price_cents) => {
    const { cart } = get()
    const existing = cart.find(i => i.product.id === product.id)
    if (existing) {
      // reemplaza, no acumula — quien llama decide la cantidad final
      set({ cart: cart.map(i => i.product.id === product.id ? lineFor(i.product, quantity, i.unit_price_cents) : i) })
    } else {
      set({ cart: [...cart, lineFor(product, quantity, unitPrice)] })
    }
  },

  removeItem: (productId) => set({ cart: get().cart.filter(i => i.product.id !== productId) }),

  clearCart: () => set({ cart: [], editingOrder: null, priceListId: null }),

  // Orden pendiente cargada en caja para editarla o cobrarla.
  editingOrder: null,
  loadOrder: (order) => set({
    editingOrder: {
      id: order.id, folio: order.folio, reference: order.reference,
      customer_id: order.customer_id, notes: order.notes,
    },
    priceListId: order.price_list_id ?? null,
    cart: order.items.map(i => lineFor(
      { id: i.product_id, name: i.product_name, unit: i.unit, price_cents: i.unit_price_cents },
      i.quantity, i.unit_price_cents
    )),
  }),
}))

export default usePosStore
