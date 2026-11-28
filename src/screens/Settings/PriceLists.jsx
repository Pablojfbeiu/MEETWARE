import { useEffect, useState } from 'react'
import { INPUT, BTN_PRIMARY } from '../../components/ui'

// Listas de precios adicionales al precio general (Mayoreo, Restaurantes...).
export default function PriceLists() {
  const [lists, setLists] = useState([])
  const [name, setName]   = useState('')
  const [error, setError] = useState('')

  useEffect(() => { load() }, [])

  async function load() {
    setLists(await window.electronAPI.getPriceLists({ includeInactive: true }))
  }

  async function run(fn) {
    setError('')
    try { await fn(); await load() } catch (err) { setError(err.message) }
  }

  const create = () => name.trim() && run(async () => { await window.electronAPI.createPriceList({ name }); setName('') })

  return (
    <>
      <p className="text-[#555] text-sm">
        El precio general (menudeo) es el del catálogo. Cada lista puede tener precios distintos por corte;
        si un corte no tiene precio en la lista, se cobra el general. En caja se elige la lista antes de cobrar.
      </p>
      <div className="flex gap-2">
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && create()}
          placeholder="Nombre de la lista (ej. Mayoreo)" className={INPUT} />
        <button onClick={create} disabled={!name.trim()} className={`${BTN_PRIMARY} px-4 py-2 text-sm whitespace-nowrap`}>
          Agregar lista
        </button>
      </div>
      {error && <p className="text-[#E5533D] text-sm">{error}</p>}
      <div className="space-y-2">
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg px-4 py-3">
          <p className="text-white font-medium">General (menudeo)</p>
          <p className="text-xs text-[#555] mt-0.5">Precio del catálogo · siempre activa</p>
        </div>
        {lists.map(l => (
          <div key={l.id} className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg px-4 py-3 flex items-center justify-between">
            <div>
              <p className={`font-medium ${l.active ? 'text-white' : 'text-[#555] line-through'}`}>{l.name}</p>
              <p className="text-xs text-[#555] mt-0.5">
                {l.product_count} cortes con precio en esta lista{l.active ? '' : ' · deshabilitada'}
              </p>
            </div>
            <button onClick={() => run(() => window.electronAPI.updatePriceList(l.id, { active: !l.active }))}
              className="text-xs text-[#C0392B] hover:text-[#E5533D]">
              {l.active ? 'Deshabilitar' : 'Habilitar'}
            </button>
          </div>
        ))}
      </div>
      <p className="text-xs text-[#555]">Los precios de cada corte se capturan en Catálogo → Editar corte.</p>
    </>
  )
}
