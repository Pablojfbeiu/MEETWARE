import { create } from 'zustand'

// Configuración del negocio y contadores de la barra lateral.
const useAppStore = create((set) => ({
  settings: {},
  setSettings: (settings) => set({ settings }),

  alerts: { lowStock: 0, pendingOrders: 0 },
  setAlerts: (alerts) => set({ alerts }),

  // Administrador desbloqueado en esta ventana ({ id, name, until } | null).
  admin: null,
  setAdmin: (admin) => set({ admin }),
}))

export default useAppStore
