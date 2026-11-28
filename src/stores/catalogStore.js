import { create } from 'zustand'

const useCatalogStore = create((set) => ({
  products: [],
  loading: false,
  error: null,

  setProducts: (products) => set({ products }),
  setLoading:  (loading)  => set({ loading }),
  setError:    (error)    => set({ error }),
}))

export default useCatalogStore
