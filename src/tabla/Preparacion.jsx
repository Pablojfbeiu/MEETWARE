// Pantalla del carnicero de pedidos: lo que falta por preparar, en orden de entrega.
// Imprime la comanda en la impresora de la caja y marca el pedido como hecho con el peso real.
import { useEffect, useRef, useState } from 'react'
import { fmtQty, fmtTime, fmtDeliver } from '../utils/format'
import { api, beep, GREEN, GRAY, Cantidad, Header } from './shared'

const STRUCTURED = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
const toMs = (s) => new Date(s.replace(' ', 'T')).getTime()

// Minutos que faltan para la entrega (negativo = atrasado); null si la hora se escribió a mano.
const minutesLeft = (o, now) => (now && STRUCTURED.test(o.deliver_at || '') ? Math.round((toMs(o.deliver_at) - toMs(now)) / 60000) : null)

const TYPE = { domicilio: ['A domicilio', 'bg-[#1A2A3A] text-[#42A5F5]'], recoger: ['Para recoger', 'bg-[#3A2E12] text-[#E0A030]'] }

export default function Preparacion({ me, onLogout, onExpired }) {
  const { station, user } = me
  const [data, setData]       = useState(null) // { now, today, tomorrow, pending, done }
  const [tab, setTab]         = useState('pending')
  const [marking, setMarking] = useState(null) // pedido que se está marcando como hecho
  const [busy, setBusy]       = useState(null) // `${id}:print` | `${id}:reopen`
  const [notice, setNotice]   = useState(null) // { ok, text }
  const seen = useRef(null)

  const handle = (err) => (err.status === 401 ? onExpired() : setNotice({ ok: false, text: err.message }))

  async function load() {
    try {
      const d = await api('prep')
      const ids = new Set(d.pending.map(o => o.id))
      if (seen.current && d.pending.some(o => !seen.current.has(o.id))) beep()
      seen.current = ids
      setData(d)
    } catch (err) { handle(err) }
  }

  useEffect(() => {
    load()
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!notice?.ok) return
    const id = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(id)
  }, [notice])

  async function print(o) {
    setBusy(`${o.id}:print`)
    try {
      await api('prep/print', { method: 'POST', body: { id: o.id } })
      setNotice({ ok: true, text: `Comanda ${o.folio.slice(-3)} enviada a la impresora` })
      load()
    } catch (err) { handle(err) } finally { setBusy(null) }
  }

  async function reopen(o) {
    setBusy(`${o.id}:reopen`)
    try {
      await api('prep/reopen', { method: 'POST', body: { id: o.id } })
      setTab('pending')
      load()
    } catch (err) { handle(err) } finally { setBusy(null) }
  }

  const days = data ? { today: data.today, tomorrow: data.tomorrow } : null
  const list = data ? (tab === 'pending' ? data.pending : data.done) : []

  return (
    <div className="h-screen flex flex-col bg-[#1A1A1A] text-white">
      <Header title={station.name} subtitle={`Preparación · ${station.register_name}`} user={user} onLogout={onLogout} />

      <div className="shrink-0 px-4 pt-3 flex items-center gap-2">
        {[['pending', `Por preparar${data ? ` (${data.pending.length})` : ''}`], ['done', `Hechos hoy${data ? ` (${data.done.length})` : ''}`]].map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold ${tab === v ? 'bg-[#C0392B] text-white' : 'bg-[#222] text-[#888]'}`}>{l}</button>
        ))}
        {data && <span className="ml-auto text-xs text-[#555]">Se actualiza solo · {fmtDeliver(data.now, days)}</span>}
      </div>

      {notice && (
        <p className={`mx-4 mt-3 text-sm rounded-lg px-3 py-2 ${notice.ok ? 'bg-[#1A3A2A] text-[#4CAF50]' : 'bg-[#3A1A1A] text-[#E5533D]'}`}
          onClick={() => setNotice(null)}>{notice.text}</p>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {data && list.length === 0 && (
          <p className="text-[#555] text-center py-16">
            {tab === 'pending'
              ? 'No hay pedidos por preparar. Los nuevos aparecen solos y suena un aviso.'
              : 'Todavía no hay pedidos hechos hoy.'}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 items-start">
          {list.map(o => (
            <PedidoCard key={o.id} o={o} now={data.now} days={days} done={tab === 'done'} busy={busy}
              onPrint={() => print(o)} onReady={() => setMarking(o)} onReopen={() => reopen(o)} />
          ))}
        </div>
      </div>

      {marking && (
        <MarcarHecho order={marking} onClose={() => setMarking(null)}
          onDone={(r) => { setMarking(null); setNotice({ ok: true, text: `Pedido ${r.folio.slice(-3)} listo` }); load() }}
          onError={handle} />
      )}
    </div>
  )
}

function PedidoCard({ o, now, days, done, busy, onPrint, onReady, onReopen }) {
  const left = done ? null : minutesLeft(o, now)
  const late = left != null && left < 0
  const soon = left != null && left >= 0 && left <= 60
  const [typeLabel, typeColor] = TYPE[o.order_type] || ['Pedido', 'bg-[#222] text-[#AAA]']

  return (
    <article className={`rounded-xl border p-4 flex flex-col gap-3 bg-[#1E1E1E] ${late ? 'border-[#E5533D]' : soon ? 'border-[#E0A030]' : 'border-[#2A2A2A]'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="font-mono font-bold text-4xl leading-none">{o.folio.slice(-3)}</span>
          <span className={`ml-2 align-middle text-xs font-semibold px-2 py-0.5 rounded ${typeColor}`}>{typeLabel}</span>
        </div>
        <div className="text-right">
          <p className={`font-semibold ${late ? 'text-[#E5533D]' : soon ? 'text-[#E0A030]' : 'text-white'}`}>{fmtDeliver(o.deliver_at, days) || 'Sin hora'}</p>
          {left != null && (
            <p className={`text-xs ${late ? 'text-[#E5533D]' : 'text-[#888]'}`}>
              {late ? `Atrasado ${-left} min` : left < 60 ? `En ${left} min` : `En ${Math.floor(left / 60)} h ${left % 60} min`}
            </p>
          )}
        </div>
      </div>

      <div className="text-sm">
        <p className="font-semibold">{o.contact_name}</p>
        {o.contact_phone && <p className="text-[#AAA]">Tel. {o.contact_phone}</p>}
        {o.contact_address && <p className="text-[#AAA]">{o.contact_address}</p>}
      </div>

      <ul className="space-y-1 border-y border-[#2A2A2A] py-2">
        {o.items.map(i => (
          <li key={i.id} className="flex gap-3 text-base">
            <span className="font-mono font-bold whitespace-nowrap">{fmtQty(i.quantity, i.unit)}</span>
            <span>{i.product_name}</span>
          </li>
        ))}
      </ul>

      {o.notes && <p className="text-sm bg-[#3A2E12] text-[#F0C060] rounded-lg px-3 py-2">{o.notes}</p>}

      <p className="text-xs text-[#666]">
        Tomó {o.taken_by_name || '—'} · {fmtTime(o.created_at)}
        {' · '}<span className={o.status === 'completed' ? 'text-[#4CAF50]' : 'text-[#E0A030]'}>{o.status === 'completed' ? 'Pagado' : 'Por cobrar'}</span>
        {o.comanda_printed_at ? ` · comanda impresa ${fmtTime(o.comanda_printed_at)}` : ''}
        {done && o.ready_at ? ` · hecho ${fmtTime(o.ready_at)}${o.ready_by_name ? ` por ${o.ready_by_name}` : ''}` : ''}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={onPrint} disabled={busy === `${o.id}:print`} className={`${GRAY} py-3`}>
          {busy === `${o.id}:print` ? 'Imprimiendo...' : o.comanda_printed_at ? 'Reimprimir comanda' : 'Imprimir comanda'}
        </button>
        {done ? (
          <button onClick={onReopen} disabled={busy === `${o.id}:reopen`} className={`${GRAY} py-3`}>Deshacer</button>
        ) : (
          <button onClick={onReady} className={`${GREEN} py-3`}>Marcar como hecho</button>
        )}
      </div>
    </article>
  )
}

// Confirma el pedido con lo que pesó de verdad. Si ya está pagado, se entrega tal cual.
function MarcarHecho({ order, onClose, onDone, onError }) {
  const paid = order.status === 'completed'
  const [real, setReal]       = useState(() => Object.fromEntries(order.items.map(i => [i.id, String(i.quantity)])))
  const [editing, setEditing] = useState(null)
  const [saving, setSaving]   = useState(false)

  async function confirm() {
    setSaving(true)
    try {
      const items = order.items.map(i => ({ item_id: i.id, quantity: parseFloat(real[i.id]) || 0 }))
      onDone(await api('prep/ready', { method: 'POST', body: { id: order.id, items: paid ? undefined : items } }))
    } catch (err) {
      onError(err)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/80 flex items-end sm:items-center justify-center z-30 p-0 sm:p-4">
      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-t-2xl sm:rounded-2xl w-full sm:max-w-md p-4 space-y-3">
        <div>
          <p className="text-white font-semibold text-lg">Pedido {order.folio.slice(-3)} · {order.contact_name}</p>
          <p className="text-sm text-[#888]">
            {paid ? 'Ya está pagado: se entrega con lo que se cobró.' : 'Si pesó distinto, toca el corte y escribe el peso real. El total se ajusta en caja.'}
          </p>
        </div>
        <div className="space-y-2">
          {order.items.map(i => {
            const q = parseFloat(real[i.id]) || 0
            const changed = q !== i.quantity
            return (
              <button key={i.id} disabled={paid} onClick={() => setEditing(i)}
                className="w-full flex items-center justify-between gap-3 bg-[#141414] rounded-lg px-3 py-3 text-left disabled:cursor-default">
                <span>
                  <span className="block font-medium text-white">{i.product_name}</span>
                  <span className="text-xs text-[#666]">Pidieron {fmtQty(i.quantity, i.unit)}</span>
                </span>
                <span className={`font-mono font-bold ${q === 0 ? 'text-[#E5533D]' : changed ? 'text-[#E0A030]' : 'text-white'}`}>
                  {q === 0 ? 'No hubo' : fmtQty(q, i.unit)}
                </span>
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onClose} className={`${GRAY} py-4`}>Cancelar</button>
          <button onClick={confirm} disabled={saving} className={`${GREEN} py-4`}>{saving ? 'Guardando...' : 'Listo, ya está hecho'}</button>
        </div>
      </div>

      {editing && (
        <Cantidad product={{ name: editing.product_name, unit: editing.unit }} value=""
          title={`Pidieron ${fmtQty(editing.quantity, editing.unit)}. Escribe lo que pesó (0 si no hubo).`} confirmLabel="Usar este peso"
          onCancel={() => setEditing(null)}
          onConfirm={(v) => { setReal(r => ({ ...r, [editing.id]: v === '' ? r[editing.id] : v })); setEditing(null) }} />
      )}
    </div>
  )
}
