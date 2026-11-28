import { useEffect, useState } from 'react'
import useCatalogStore from '../../stores/catalogStore'
import useAppStore from '../../stores/appStore'
import AdminGate from '../../components/AdminGate'

const BASE_CATEGORIES = ['Res', 'Cerdo', 'Pollo', 'Borrego', 'Cremería', 'Abarrotes', 'Varios', 'Otro']

const fmt = (cents) =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100)

const EMPTY_FORM = {
  name: '', category: 'Res', unit: 'kg', price: '', stock: '0', min_stock: '', code: '', alt_codes: '', prices: {}, active: true,
}

export default function Catalog() {
  const { products, loading, setProducts, setLoading } = useCatalogStore()
  const admin = useAppStore(s => s.admin)
  const [priceLists, setPriceLists] = useState([])
  const [search, setSearch]   = useState('')
  const [modal, setModal]     = useState(null) // null | 'create' | 'edit'
  const [editing, setEditing] = useState(null) // product being edited
  const [form, setForm]       = useState(EMPTY_FORM)
  const [saving, setSaving]   = useState(false)
  const [confirmDel, setConfirmDel] = useState(null) // product to delete
  const [error, setError]     = useState('')
  const [showInactive, setShowInactive] = useState(false)

  useEffect(() => {
    window.electronAPI.getPriceLists().then(setPriceLists).catch(() => {})
  }, [])
  useEffect(() => { loadProducts() }, [showInactive])

  // Categorías base + las que ya existen (ej. las líneas importadas de Microsip).
  const categories = [...new Set([...BASE_CATEGORIES, ...products.map(p => p.category).filter(Boolean)])]

  async function loadProducts() {
    setLoading(true)
    try {
      const data = await window.electronAPI.getProducts({ includeInactive: showInactive })
      setProducts(data)
    } finally {
      setLoading(false)
    }
  }

  function openCreate() {
    setForm(EMPTY_FORM)
    setEditing(null)
    setModal('create')
  }

  function openEdit(product) {
    setForm({
      name:     product.name,
      category: product.category || 'Res',
      unit:     product.unit,
      price:    (product.price_cents / 100).toFixed(2),
      stock:    String(product.stock),
      min_stock: product.min_stock > 0 ? String(product.min_stock) : '',
      code:     product.code || '',
      active:   !!product.active,
      alt_codes: (product.alt_codes || []).join(', '),
      prices:   Object.fromEntries(Object.entries(product.prices || {}).map(([id, c]) => [id, (c / 100).toFixed(2)])),
    })
    setEditing(product)
    setModal('edit')
  }

  function closeModal() {
    setModal(null)
    setEditing(null)
    setSaving(false)
    setError('')
  }

  async function handleSave() {
    if (!form.name.trim() || !form.price) return
    setSaving(true)
    const payload = {
      name:        form.name.trim(),
      category:    form.category,
      unit:        form.unit,
      price_cents: Math.round(parseFloat(form.price) * 100),
      stock:       parseFloat(form.stock) || 0,
      min_stock:   parseFloat(form.min_stock) || 0,
      active:      form.active ? 1 : 0,
      code:        form.code.trim() || null,
      alt_codes:   form.alt_codes.split(',').map(c => c.trim()).filter(Boolean),
      // Lista vacía = sin precio especial (se cobra el general).
      prices: Object.fromEntries(priceLists.map(l => {
        const v = form.prices[l.id]
        return [l.id, v === undefined || v === '' ? null : Math.round(parseFloat(v) * 100)]
      })),
    }
    setError('')
    try {
      if (modal === 'create') {
        const created = await window.electronAPI.createProduct(payload)
        setProducts([...products, created])
      } else {
        const updated = await window.electronAPI.updateProduct(editing.id, payload)
        setProducts(products.map(p => p.id === editing.id ? updated : p))
      }
      closeModal()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(product) {
    await window.electronAPI.deleteProduct(product.id)
    setProducts(products.filter(p => p.id !== product.id))
    setConfirmDel(null)
  }

  const q = search.trim().toLowerCase()
  const filtered = products.filter(p =>
    p.name.toLowerCase().includes(q) ||
    (p.category || '').toLowerCase().includes(q) ||
    (p.code || '').toLowerCase().startsWith(q) ||
    (p.alt_codes || []).some(c => c.toLowerCase() === q)
  )

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      {/* Header */}
      <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-white font-bold text-lg">Catálogo de Cortes</h1>
          <p className="text-[#555] text-xs mt-0.5">{products.length} cortes registrados</p>
        </div>
        <button
          onClick={openCreate} disabled={!admin} title={admin ? '' : 'Requiere administrador'}
          className="flex items-center gap-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium px-4 py-2 rounded transition-colors"
        >
          <PlusIcon className="w-4 h-4" />
          Nuevo Corte
        </button>
      </div>

      <div className="px-6 pt-3 shrink-0"><AdminGate /></div>

      {/* Search */}
      <div className="px-6 py-3 border-b border-[#2A2A2A] shrink-0">
        <div className="relative max-w-xs">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#555]" />
          <input
            type="text"
            placeholder="Buscar corte, clave o categoría..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-[#222] border border-[#2A2A2A] rounded pl-9 pr-3 py-2 text-sm text-white placeholder-[#555] focus:outline-none focus:border-[#C0392B]"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-[#888] cursor-pointer select-none mt-2">
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} className="accent-[#C0392B]" />
          Mostrar inactivos (dados de baja o sin precio)
        </label>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto px-6 py-4">
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-6 h-6 border-2 border-[#C0392B] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 text-[#444]">
            <TagIcon className="w-10 h-10 mb-3" />
            <p className="text-sm">{search ? 'Sin resultados' : 'Sin cortes registrados'}</p>
            {!search && (
              <button onClick={openCreate} className="mt-3 text-[#C0392B] text-sm hover:underline">
                Agregar primer corte
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left pb-3 font-medium w-20">Clave</th>
                <th className="text-left pb-3 font-medium">Nombre</th>
                <th className="text-left pb-3 font-medium">Categoría</th>
                <th className="text-left pb-3 font-medium">Unidad</th>
                <th className="text-right pb-3 font-medium">Precio</th>
                <th className="text-right pb-3 font-medium">Stock</th>
                <th className="text-right pb-3 font-medium">Mínimo</th>
                <th className="text-right pb-3 font-medium">Costo prom.</th>
                <th className="pb-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222]">
              {filtered.map(product => (
                <tr key={product.id} className={`hover:bg-[#1F1F1F] group ${product.active ? '' : 'opacity-50'}`}>
                  <td className="py-3 text-[#888] font-mono">{product.code || '—'}</td>
                  <td className="py-3 text-white font-medium">
                    {product.name}
                    {!product.active && (
                      <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#2A2A2A] text-[#888]">Inactivo</span>
                    )}
                    {Object.keys(product.prices || {}).length > 0 && (
                      <span className="ml-2 text-[10px] uppercase text-[#E0A030]" title="Tiene precios especiales por lista">
                        {Object.keys(product.prices).length} {Object.keys(product.prices).length === 1 ? 'lista' : 'listas'}
                      </span>
                    )}
                  </td>
                  <td className="py-3">
                    <span className="px-2 py-0.5 rounded text-xs bg-[#2A2A2A] text-[#888]">
                      {product.category || '—'}
                    </span>
                  </td>
                  <td className="py-3">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                      product.unit === 'kg'
                        ? 'bg-[#1A3A2A] text-[#4CAF50]'
                        : 'bg-[#1A2A3A] text-[#42A5F5]'
                    }`}>
                      {product.unit}
                    </span>
                  </td>
                  <td className="py-3 text-right text-white font-mono">{fmt(product.price_cents)}</td>
                  <td className="py-3 text-right text-[#888] font-mono">
                    {product.unit === 'kg'
                      ? `${Number(product.stock).toFixed(2)} kg`
                      : `${Number(product.stock).toFixed(0)} pza`}
                  </td>
                  <td className="py-3 text-right text-[#666] font-mono">
                    {product.min_stock > 0 ? `${product.min_stock} ${product.unit === 'kg' ? 'kg' : 'pza'}` : <span className="text-xs">auto</span>}
                  </td>
                  <td className="py-3 text-right text-[#666] font-mono">
                    {product.cost_cents > 0 ? fmt(product.cost_cents) : '—'}
                  </td>
                  <td className="py-3">
                    <div className={`flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity ${admin ? '' : 'hidden'}`}>
                      <button
                        onClick={() => openEdit(product)}
                        className="p-1.5 rounded hover:bg-[#2A2A2A] text-[#888] hover:text-white transition-colors"
                        title="Editar"
                      >
                        <PencilIcon className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setConfirmDel(product)}
                        className="p-1.5 rounded hover:bg-[#3A1A1A] text-[#888] hover:text-[#C0392B] transition-colors"
                        title="Desactivar"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modal && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg w-full max-w-lg shadow-2xl max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between shrink-0">
              <h2 className="text-white font-semibold">
                {modal === 'create' ? 'Nuevo Corte' : 'Editar Corte'}
              </h2>
              <button onClick={closeModal} className="text-[#555] hover:text-white transition-colors">
                <XIcon className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div className="grid grid-cols-[110px_1fr] gap-4">
                <Field label="Clave">
                  <input
                    type="text"
                    value={form.code}
                    onChange={e => setForm({ ...form, code: e.target.value })}
                    placeholder="Ej: 10"
                    className={INPUT + ' font-mono'}
                  />
                </Field>
                <Field label="Nombre del corte">
                  <input
                    autoFocus
                    type="text"
                    value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })}
                    placeholder="Ej: Diezmillo, Molida especial..."
                    className={INPUT}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Categoría">
                  <select
                    value={form.category}
                    onChange={e => setForm({ ...form, category: e.target.value })}
                    className={INPUT}
                  >
                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>

                <Field label="Unidad de venta">
                  <select
                    value={form.unit}
                    onChange={e => setForm({ ...form, unit: e.target.value })}
                    className={INPUT}
                  >
                    <option value="kg">Kilogramo (kg)</option>
                    <option value="pieza">Pieza</option>
                  </select>
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field label={`Precio general por ${form.unit}`}>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#555] text-sm">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={form.price}
                      onChange={e => setForm({ ...form, price: e.target.value })}
                      placeholder="0.00"
                      className={INPUT + ' pl-6'}
                    />
                  </div>
                </Field>

                <Field label={`Stock actual (${form.unit})`}>
                  <input
                    type="number"
                    step={form.unit === 'kg' ? '0.01' : '1'}
                    min="0"
                    value={form.stock}
                    onChange={e => setForm({ ...form, stock: e.target.value })}
                    className={INPUT}
                  />
                </Field>
              </div>

              <Field label={`Stock mínimo (${form.unit})`}>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={form.min_stock}
                  onChange={e => setForm({ ...form, min_stock: e.target.value })}
                  placeholder="Automático (2 días de venta)"
                  className={INPUT}
                />
              </Field>

              <Field label="Claves alternas (separadas por coma)">
                <input
                  type="text"
                  value={form.alt_codes}
                  onChange={e => setForm({ ...form, alt_codes: e.target.value })}
                  placeholder="Códigos de barras, claves viejas..."
                  className={INPUT + ' font-mono'}
                />
              </Field>

              {priceLists.length > 0 && (
                <div>
                  <p className="block text-xs text-[#666] mb-1.5 uppercase tracking-wider">Precios por lista</p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                    {priceLists.map(l => (
                      <label key={l.id} className="flex items-center gap-2">
                        <span className="text-sm text-[#AAA] flex-1 truncate">{l.name}</span>
                        <div className="relative w-28">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#555] text-sm">$</span>
                          <input
                            type="number" step="0.01" min="0"
                            value={form.prices[l.id] ?? ''}
                            onChange={e => setForm({ ...form, prices: { ...form.prices, [l.id]: e.target.value } })}
                            placeholder={form.price || 'general'}
                            className={INPUT + ' pl-5 font-mono'}
                          />
                        </div>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-[#555] mt-1">Vacío = se cobra el precio general.</p>
                </div>
              )}

              {modal === 'edit' && (
                <>
                  <label className="flex items-center gap-2 text-sm text-[#AAA] cursor-pointer select-none">
                    <input type="checkbox" checked={form.active} onChange={e => setForm({ ...form, active: e.target.checked })}
                      className="accent-[#C0392B]" />
                    Activo (aparece en caja)
                  </label>
                  <p className="text-xs text-[#555]">
                    Cambiar el stock aquí queda registrado como ajuste en el kardex. Para conteos usa Inventario → Existencias.
                  </p>
                </>
              )}
              {error && <p className="text-sm text-[#E5533D] bg-[#3A1A1A] rounded px-3 py-2">{error}</p>}
            </div>

            <div className="px-6 py-4 border-t border-[#2A2A2A] flex justify-end gap-3">
              <button
                onClick={closeModal}
                className="px-4 py-2 text-sm text-[#888] hover:text-white transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSave}
                disabled={!form.name.trim() || !form.price || saving}
                className="px-5 py-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded transition-colors"
              >
                {saving ? 'Guardando...' : modal === 'create' ? 'Crear Corte' : 'Guardar Cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDel && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg w-full max-w-sm shadow-2xl p-6">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 rounded-full bg-[#3A1A1A] flex items-center justify-center shrink-0">
                <TrashIcon className="w-5 h-5 text-[#C0392B]" />
              </div>
              <div>
                <h3 className="text-white font-semibold mb-1">Desactivar corte</h3>
                <p className="text-[#666] text-sm">
                  <span className="text-[#AAA]">{confirmDel.name}</span> dejará de aparecer en catálogo y caja. El historial de ventas se conserva.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-5">
              <button
                onClick={() => setConfirmDel(null)}
                className="px-4 py-2 text-sm text-[#888] hover:text-white transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={() => handleDelete(confirmDel)}
                className="px-4 py-2 bg-[#C0392B] hover:bg-[#A93226] text-white text-sm font-medium rounded transition-colors"
              >
                Desactivar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const INPUT = 'w-full bg-[#141414] border border-[#2A2A2A] rounded px-3 py-2 text-sm text-white placeholder-[#444] focus:outline-none focus:border-[#C0392B]'

function Field({ label, children }) {
  return (
    <div>
      <label className="block text-xs text-[#666] mb-1.5 uppercase tracking-wider">{label}</label>
      {children}
    </div>
  )
}

function PlusIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
    </svg>
  )
}
function SearchIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
    </svg>
  )
}
function PencilIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
    </svg>
  )
}
function TrashIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
    </svg>
  )
}
function XIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
  )
}
function TagIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L9.568 3z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6z" />
    </svg>
  )
}
