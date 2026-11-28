import { Fragment, useEffect, useState } from 'react'
import usePosStore from '../../stores/posStore'
import { Modal, Field, ErrorText, Spinner, Empty, INPUT, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'
import { PlusIcon, XIcon, BoxIcon, ChevronIcon, SparkIcon } from '../../components/icons'
import { fmt, fmtDate, fmtKg } from '../../utils/format'
import { refreshAlerts } from '../../utils/session'

// ─── Terminología real del negocio ───────────────────────────────────
const RES_TYPES   = ['Media res', 'Pera', 'Pistola', 'Chaleco']
const CERDO_TYPES = ['Canal de cerdo']

// Plantilla estándar de un canal de cerdo (piezas bilaterales = 2 filas)
const CERDO_CANAL_TEMPLATE = [
  { hint: 'Lomo 1',        keywords: ['lomo'] },
  { hint: 'Lomo 2',        keywords: ['lomo'] },
  { hint: 'Tocinilla 1',   keywords: ['tocinilla', 'tocino', 'panceta'] },
  { hint: 'Tocinilla 2',   keywords: ['tocinilla', 'tocino', 'panceta'] },
  { hint: 'Espaldilla 1',  keywords: ['espaldilla'] },
  { hint: 'Espaldilla 2',  keywords: ['espaldilla'] },
  { hint: 'Pierna 1',      keywords: ['pierna'] },
  { hint: 'Pierna 2',      keywords: ['pierna'] },
  { hint: 'Costilla 1',    keywords: ['costilla'] },
  { hint: 'Costilla 2',    keywords: ['costilla'] },
  { hint: 'Espinazo',      keywords: ['espinazo'] },
  { hint: 'Cabeza',        keywords: ['cabeza'] },
  { hint: 'Tripas',        keywords: ['tripa', 'organo', 'órgano', 'menudo'] },
  { hint: 'Patas',         keywords: ['pata'] },
  { hint: 'Cuero',         keywords: ['cuero'] },
  { hint: 'Cara',          keywords: ['cara'] },
  { hint: 'Cachete 1',     keywords: ['cachete'] },
  { hint: 'Cachete 2',     keywords: ['cachete'] },
  { hint: 'Lonja',         keywords: ['lonja'] },
]

const findProduct = (products, keywords) =>
  products.find(p => keywords.some(kw => p.name.toLowerCase().includes(kw)))

const buildTemplate = (products) => CERDO_CANAL_TEMPLATE.map(({ hint, keywords }) => {
  const match = findProduct(products, keywords)
  return { hint, product_id: match ? String(match.id) : '', weight_kg: '', waste_kg: '0' }
})

const EMPTY_FORM = { supplier: '', piece_type: 'Media res', gross_weight_kg: '', total_cost: '', notes: '', items: [] }
const EMPTY_ITEM = { hint: '', product_id: '', weight_kg: '', waste_kg: '0' }

const r3 = (n) => String(Math.round(n * 1000) / 1000)

/**
 * Reparte el peso bruto según el rendimiento aprendido.
 * Si hay filas de plantilla (cerdo: Lomo 1 / Lomo 2), el peso del corte se divide entre ellas.
 */
function distribute(items, suggestion, gross) {
  const target = Object.fromEntries(suggestion.items.map(s => [String(s.product_id), s.pct * gross]))
  const rowsPer = {}
  for (const it of items) if (it.product_id in target) rowsPer[it.product_id] = (rowsPer[it.product_id] || 0) + 1

  const kept = items
    .filter(it => it.hint || it.product_id)
    .map(it => it.product_id in target ? { ...it, weight_kg: r3(target[it.product_id] / rowsPer[it.product_id]) } : it)

  const missing = suggestion.items
    .filter(s => !rowsPer[String(s.product_id)])
    .map(s => ({ ...EMPTY_ITEM, product_id: String(s.product_id), weight_kg: r3(s.pct * gross) }))

  return [...kept, ...missing]
}

// Misma regla que el backend: el costo se reparte por valor de venta (kg × precio).
function costPreview(items, products, totalCents) {
  const byId = Object.fromEntries(products.map(p => [String(p.id), p]))
  const lines = items.map(i => ({ w: parseFloat(i.weight_kg) || 0, price: byId[i.product_id]?.price_cents || 0 }))
  const base = lines.reduce((s, l) => s + l.w * l.price, 0)
  if (!(totalCents > 0)) return lines.map(() => null)
  return lines.map(l => (base > 0 && l.w > 0 ? Math.round((totalCents * (l.w * l.price) / base) / l.w) : null))
}

export default function Entries({ autoOpen = false, onAutoOpened }) {
  const userId = usePosStore(s => s.session?.user_id ?? null)
  const [products, setProducts]     = useState([])
  const [purchases, setPurchases]   = useState(null)
  const [showModal, setShowModal]   = useState(false)
  const [form, setForm]             = useState(EMPTY_FORM)
  const [suggestion, setSuggestion] = useState(null)
  const [saving, setSaving]         = useState(false)
  const [error, setError]           = useState('')
  const [expandedId, setExpandedId] = useState(null)

  useEffect(() => { loadData() }, [])
  useEffect(() => {
    if (autoOpen) { openModal(); onAutoOpened?.() }
  }, [autoOpen])
  useEffect(() => {
    if (!showModal) return
    window.electronAPI.suggestYield(form.piece_type).then(setSuggestion).catch(() => setSuggestion(null))
  }, [showModal, form.piece_type])

  async function loadData() {
    const [ps, prods] = await Promise.all([window.electronAPI.getPurchases({}), window.electronAPI.getProducts()])
    setPurchases(ps)
    setProducts(prods)
  }

  function openModal() {
    setForm({ ...EMPTY_FORM, items: [{ ...EMPTY_ITEM }] })
    setError('')
    setShowModal(true)
  }

  const setField = (field, value) => setForm(f => ({ ...f, [field]: value }))

  function changePieceType(type) {
    const hasData = form.items.some(i => i.weight_kg)
    if (hasData && !window.confirm('¿Cambiar tipo de pieza borrará el desglose actual?')) return
    setForm(f => ({
      ...f, piece_type: type,
      items: type === 'Canal de cerdo' ? buildTemplate(products) : [{ ...EMPTY_ITEM }],
    }))
  }

  const addItem = () => setForm(f => ({ ...f, items: [...f.items, { ...EMPTY_ITEM }] }))
  const removeItem = (idx) => setForm(f => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))
  const updateItem = (idx, field, value) =>
    setForm(f => ({ ...f, items: f.items.map((item, i) => i === idx ? { ...item, [field]: value } : item) }))

  function autoDistribute() {
    setForm(f => ({ ...f, items: distribute(f.items, suggestion, parseFloat(f.gross_weight_kg) || 0) }))
  }

  async function handleSave() {
    const validItems = form.items.filter(i => i.product_id && parseFloat(i.weight_kg) > 0)
    setSaving(true)
    setError('')
    try {
      await window.electronAPI.registerPurchase({
        supplier:         form.supplier.trim() || null,
        piece_type:       form.piece_type,
        gross_weight_kg:  parseFloat(form.gross_weight_kg),
        total_cost_cents: Math.round(parseFloat(form.total_cost) * 100),
        notes:            form.notes.trim() || null,
        created_by:       userId,
        items: validItems.map(i => ({
          product_id: parseInt(i.product_id, 10),
          weight_kg:  parseFloat(i.weight_kg),
          waste_kg:   parseFloat(i.waste_kg) || 0,
        })),
      })
      setShowModal(false)
      await loadData()
      refreshAlerts()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  // ─── Derivados ──────────────────────────────────────────────────────
  const grossKg   = parseFloat(form.gross_weight_kg) || 0
  const netKg     = form.items.reduce((s, i) => s + (parseFloat(i.weight_kg) || 0), 0)
  const wasteKg   = Math.max(0, grossKg - netKg)
  const over      = netKg - grossKg > 0.01
  const netPct    = grossKg > 0 ? Math.min(100, (netKg / grossKg) * 100) : 0
  const costCents = Math.round((parseFloat(form.total_cost) || 0) * 100)
  const perKg     = costPreview(form.items, products, costCents)
  const isCerdo   = form.piece_type === 'Canal de cerdo'
  const kgProducts = products.filter(p => p.unit === 'kg')
  const canSave = grossKg > 0 && costCents >= 0 && form.total_cost !== '' && !over &&
    form.items.some(i => i.product_id && parseFloat(i.weight_kg) > 0)
  const cols = isCerdo ? 'grid-cols-[100px_1fr_96px_84px_80px_24px]' : 'grid-cols-[1fr_110px_90px_90px_24px]'

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[#555] text-sm">{purchases ? `${purchases.length} entradas registradas` : ''}</p>
        <button onClick={openModal} className={`${BTN_PRIMARY} flex items-center gap-2 text-sm px-4 py-2`}>
          <PlusIcon className="w-4 h-4" /> Nueva entrada
        </button>
      </div>

      {!purchases ? <Spinner /> : purchases.length === 0 ? (
        <Empty icon={BoxIcon} title="Sin entradas registradas">
          <button onClick={openModal} className="text-[#C0392B] text-sm hover:underline">Registrar primera entrada</button>
        </Empty>
      ) : (
        <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A]">
                <th className="text-left px-4 py-3 font-medium">Fecha</th>
                <th className="text-left px-4 py-3 font-medium">Pieza</th>
                <th className="text-left px-4 py-3 font-medium">Proveedor</th>
                <th className="text-right px-4 py-3 font-medium">Peso bruto</th>
                <th className="text-right px-4 py-3 font-medium">Merma</th>
                <th className="text-right px-4 py-3 font-medium">Costo</th>
                <th className="text-right px-4 py-3 font-medium">Costo/kg neto</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {purchases.map(p => {
                const net = p.gross_weight_kg - p.waste_kg
                return (
                  <Fragment key={p.id}>
                    <tr className="border-b border-[#222] hover:bg-[#222] cursor-pointer"
                      onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}>
                      <td className="px-4 py-3 text-[#888]">{fmtDate(p.created_at)}</td>
                      <td className="px-4 py-3">
                        <span className="text-white font-medium">{p.piece_type}</span>
                        <span className="ml-2 text-xs text-[#555]">{p.items.length} cortes</span>
                      </td>
                      <td className="px-4 py-3 text-[#666]">{p.supplier || '—'}</td>
                      <td className="px-4 py-3 text-right text-white font-mono">{fmtKg(p.gross_weight_kg)}</td>
                      <td className="px-4 py-3 text-right font-mono text-[#E5533D]">
                        {fmtKg(p.waste_kg)} <span className="text-[#555] text-xs">{p.gross_weight_kg > 0 ? ((p.waste_kg / p.gross_weight_kg) * 100).toFixed(1) : 0}%</span>
                      </td>
                      <td className="px-4 py-3 text-right text-white font-mono">{fmt(p.total_cost_cents)}</td>
                      <td className="px-4 py-3 text-right text-[#888] font-mono">{net > 0 ? fmt(Math.round(p.total_cost_cents / net)) : '—'}</td>
                      <td className="px-4 py-3">
                        <ChevronIcon className={`w-4 h-4 text-[#555] transition-transform ${expandedId === p.id ? 'rotate-180' : ''}`} />
                      </td>
                    </tr>
                    {expandedId === p.id && (
                      <tr>
                        <td colSpan={8} className="bg-[#161616] px-4 pb-3">
                          <table className="w-full text-xs mt-2 rounded border border-[#2A2A2A]">
                            <thead>
                              <tr className="text-[#444] border-b border-[#2A2A2A] uppercase tracking-wider">
                                <th className="text-left px-3 py-2 font-medium">Corte</th>
                                <th className="text-right px-3 py-2 font-medium">Peso neto</th>
                                <th className="text-right px-3 py-2 font-medium">Merma del corte</th>
                                <th className="text-right px-3 py-2 font-medium">Costo asignado</th>
                                <th className="text-right px-3 py-2 font-medium">Costo/kg</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1F1F1F]">
                              {p.items.map(item => (
                                <tr key={item.id} className="text-[#888]">
                                  <td className="px-3 py-2 text-[#CCC]">{item.product_name}</td>
                                  <td className="px-3 py-2 text-right font-mono">{Number(item.weight_kg).toFixed(3)} kg</td>
                                  <td className="px-3 py-2 text-right font-mono text-[#E5533D]">{Number(item.waste_kg).toFixed(3)} kg</td>
                                  <td className="px-3 py-2 text-right font-mono text-white">{fmt(item.cost_cents)}</td>
                                  <td className="px-3 py-2 text-right font-mono">{item.weight_kg > 0 ? fmt(Math.round(item.cost_cents / item.weight_kg)) : '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {p.notes && <p className="text-xs text-[#666] mt-2">Notas: {p.notes}</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── Modal Nueva Entrada ──────────────────────────────── */}
      {showModal && (
        <Modal
          title="Nueva entrada de mercancía"
          subtitle="Registra la pieza comprada y en qué cortes se convierte. El inventario y el costo por corte se actualizan solos."
          onClose={saving ? null : () => setShowModal(false)}
          width="max-w-3xl"
          footer={
            <div className="flex items-center justify-end gap-3">
              <ErrorText>{error}</ErrorText>
              <button onClick={() => setShowModal(false)} disabled={saving} className="px-4 py-2 text-sm text-[#888] hover:text-white">Cancelar</button>
              <button onClick={handleSave} disabled={!canSave || saving} className={`${BTN_PRIMARY} px-5 py-2 text-sm`}>
                {saving ? 'Registrando...' : 'Registrar entrada'}
              </button>
            </div>
          }
        >
          <div className="px-6 py-5 space-y-5">
            <div>
              <span className="block text-xs text-[#666] uppercase tracking-wider mb-2">Tipo de pieza</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[#444] text-xs mr-1">Res</span>
                {RES_TYPES.map(t => <TypeButton key={t} t={t} active={form.piece_type === t} onClick={changePieceType} />)}
                <span className="text-[#444] text-xs ml-3 mr-1">Cerdo</span>
                {CERDO_TYPES.map(t => <TypeButton key={t} t={t} active={form.piece_type === t} onClick={changePieceType} />)}
                <span className="ml-3" />
                <TypeButton t="Otro" active={form.piece_type === 'Otro'} onClick={changePieceType} />
              </div>
            </div>

            <div className="grid grid-cols-[1fr_140px_140px] gap-4">
              <Field label="Proveedor (opcional)">
                <input value={form.supplier} onChange={e => setField('supplier', e.target.value)} placeholder="Rancho, nombre..." className={INPUT} />
              </Field>
              <Field label="Peso bruto (kg)">
                <input type="number" step="0.01" min="0" value={form.gross_weight_kg}
                  onChange={e => setField('gross_weight_kg', e.target.value)} placeholder="0.00" className={`${INPUT} font-mono`} />
              </Field>
              <Field label="Costo total ($)">
                <input type="number" step="0.01" min="0" value={form.total_cost}
                  onChange={e => setField('total_cost', e.target.value)} placeholder="0.00" className={`${INPUT} font-mono`} />
              </Field>
            </div>

            {suggestion?.samples > 0 && (
              <div className="flex items-center justify-between gap-3 bg-[#1A2A3A]/50 border border-[#1A2A3A] rounded-lg px-4 py-3">
                <p className="text-sm text-[#9CC7EE] flex items-start gap-2">
                  <SparkIcon className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    Rendimiento aprendido de tus últimas {suggestion.samples} entradas de {form.piece_type}:
                    {' '}{suggestion.items.length} cortes, merma promedio {(suggestion.waste_pct * 100).toFixed(1)}%.
                  </span>
                </p>
                <button onClick={autoDistribute} disabled={!(grossKg > 0)}
                  title={grossKg > 0 ? '' : 'Captura primero el peso bruto'}
                  className={`${BTN_SECONDARY} px-3 py-1.5 text-xs whitespace-nowrap`}>
                  Distribuir {grossKg > 0 ? fmtKg(grossKg, 1) : ''} automáticamente
                </button>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-[#666] uppercase tracking-wider">
                  Desglose de cortes {isCerdo && <span className="ml-2 text-[#C0392B] normal-case">• plantilla canal de cerdo</span>}
                </span>
                <button onClick={addItem} className="text-xs text-[#C0392B] hover:text-[#E5533D] flex items-center gap-1">
                  <PlusIcon className="w-3 h-3" /> Agregar corte
                </button>
              </div>

              <div className="space-y-1.5">
                <div className={`grid gap-2 text-[#444] text-xs uppercase tracking-wider px-1 ${cols}`}>
                  {isCerdo && <span>Pieza</span>}
                  <span>Corte en catálogo</span>
                  <span className="text-right">Neto (kg)</span>
                  <span className="text-right">Merma (kg)</span>
                  <span className="text-right">Costo/kg</span>
                  <span />
                </div>
                {form.items.map((item, idx) => (
                  <div key={idx} className={`grid gap-2 items-center ${cols}`}>
                    {isCerdo && <span className={`text-xs truncate px-1 ${item.weight_kg ? 'text-[#888]' : 'text-[#444]'}`}>{item.hint || '—'}</span>}
                    <select value={item.product_id} onChange={e => updateItem(idx, 'product_id', e.target.value)}
                      className={`${INPUT} ${!item.product_id ? 'text-[#555]' : ''}`}>
                      <option value="">— Seleccionar —</option>
                      {kgProducts.map(p => <option key={p.id} value={String(p.id)}>{p.name}{p.category ? ` (${p.category})` : ''}</option>)}
                    </select>
                    <input type="number" step="0.001" min="0" value={item.weight_kg}
                      onChange={e => updateItem(idx, 'weight_kg', e.target.value)} placeholder="0.000"
                      className={`${INPUT} text-right font-mono`} />
                    <input type="number" step="0.001" min="0" value={item.waste_kg}
                      onChange={e => updateItem(idx, 'waste_kg', e.target.value)} placeholder="0.000"
                      title="Opcional: hueso o grasa que salió de este corte"
                      className={`${INPUT} text-right font-mono text-[#E5533D]`} />
                    <span className="text-right font-mono text-xs text-[#888]">{perKg[idx] != null ? fmt(perKg[idx]) : '—'}</span>
                    <button onClick={() => removeItem(idx)} aria-label="Quitar renglón" className="text-[#444] hover:text-[#C0392B] flex justify-center">
                      <XIcon className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {grossKg > 0 && (
                <div className="mt-4 p-3 bg-[#141414] rounded-lg space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#888]">
                      Neto en cortes <span className="text-white font-mono">{netKg.toFixed(3)} kg</span>
                      <span className="mx-2 text-[#333]">|</span>
                      Merma calculada <span className="text-[#E5533D] font-mono">{wasteKg.toFixed(3)} kg ({((wasteKg / grossKg) * 100).toFixed(1)}%)</span>
                    </span>
                    {over && <span className="text-[#E5533D]">Los cortes exceden el peso bruto por {(netKg - grossKg).toFixed(3)} kg</span>}
                  </div>
                  <div className="w-full bg-[#3A1A1A] rounded-full h-1.5">
                    <div className={`h-1.5 rounded-full transition-all ${over ? 'bg-[#E5533D]' : 'bg-[#4CAF50]'}`} style={{ width: `${netPct}%` }} />
                  </div>
                </div>
              )}
            </div>

            <Field label="Notas (opcional)">
              <textarea rows={2} value={form.notes} onChange={e => setField('notes', e.target.value)}
                placeholder="Calidad, observaciones..." className={`${INPUT} resize-none`} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  )
}

function TypeButton({ t, active, onClick }) {
  return (
    <button onClick={() => onClick(t)}
      className={`px-3 py-1.5 rounded text-sm transition-colors ${active ? 'bg-[#C0392B] text-white font-medium' : 'bg-[#252525] text-[#888] hover:text-white'}`}>
      {t}
    </button>
  )
}
