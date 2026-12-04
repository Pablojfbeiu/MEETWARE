import { create } from 'zustand'

// Quién entró, qué abrió, configuración del negocio y contadores de la barra lateral.
const useAppStore = create((set) => ({
  settings: {},
  setSettings: (settings) => set({ settings }),

  // Persona que entró con su PIN ({ id, name, role } | null).
  user: null,
  setUser: (user) => set({ user }),

  // Lo que abrió: { type: 'oficina' } | { type: 'caja', register } | { type: 'tabla', url }
  place: null,
  setPlace: (place) => set({ place }),

  // Al entrar, si solo hay una cosa que abrir, se abre sola; con "Cambiar" se muestra la lista.
  autoOpen: true,
  setAutoOpen: (autoOpen) => set({ autoOpen }),

  alerts: { lowStock: 0, pendingOrders: 0 },
  setAlerts: (alerts) => set({ alerts }),

  // Administrador desbloqueado en esta ventana ({ id, name, until } | null).
  admin: null,
  setAdmin: (admin) => set({ admin }),

  // Red de la sucursal: { mode: 'principal' | 'terminal', connected, ... } (ver electron/net/terminalClient.js).
  net: null,
  setNet: (net) => set({ net }),

  // Uso fijo de esta computadora (electron/services/fixedUse.js): null = normal.
  fixed: null,
  setFixed: (fixed) => set({ fixed }),
}))

export default useAppStore
