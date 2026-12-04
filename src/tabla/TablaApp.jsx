// Pantallas web de la red del local (tablet, celular u otra PC):
//  - Tabla de despacho: el carnicero arma la orden y la manda a su caja.
//  - Toma de pedidos: en una tabla de caja de pedidos, la cajera (o el carnicero) levanta el pedido
//    con los datos del cliente y la hora de entrega.
//  - Preparación: el carnicero de pedidos ve lo que falta por preparar (Preparacion.jsx).
// Nada de aquí puede cambiar precios.
import { useEffect, useRef, useState } from 'react'
import Kbd from '../components/Kbd'
import { useShortcuts, useSearchFocus } from '../utils/shortcuts'
import { matchProducts, pickProduct } from '../utils/search'
import { fmt, fmtQty, fmtTime, fmtDeliver, ROLE_LABELS } from '../utils/format'
import { api, store, TOKEN, LAST_STATION, BTN, RED, GRAY, INPUT, Cantidad, Header } from './shared'
import Preparacion from './Preparacion'

// Computadora que siempre es esta tabla (#fijo=<id>): la entrada muestra solo esa tabla
// y al salir se regresa a ella, como en una tablet.
const FIXED_STATION = Number(/^#fijo=(\d+)$/.exec(window.location.hash)?.[1]) || null

// Dentro de la app de escritorio la persona ya entró con su PIN: llega un token en #t= y,
// al salir, se avisa a la app para que regrese a su entrada.
const EMBEDDED = window.parent !== window && !FIXED_STATION
const tokenInUrl = /^#t=([a-f0-9]+)$/.exec(window.location.hash)
if (tokenInUrl) {
  store.set(TOKEN, tokenInUrl[1])
  window.history.replaceState(null, '', window.location.pathname)
}

export default function TablaApp() {
  const [me, setMe] = useState(null)       // { user, station, now, today, tomorrow }
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    if (!store.get(TOKEN)) { leave(); setChecking(false); return }
    api('me').then(setMe).catch(leave).finally(() => setChecking(false))
  }, [])

  async function logout() {
    try { await api('logout', { method: 'POST' }) } catch {}
    leave()
  }

  function leave() {
    store.set(TOKEN, null)
    setMe(null)
    if (EMBEDDED) window.parent.postMessage('meetware:salir', '*')
  }

  if (checking || (!me && EMBEDDED)) return <div className="h-screen bg-[#1A1A1A]" />
  if (!me) return <Entrar onLogin={setMe} />
  return me.station.kind === 'preparacion'
    ? <Preparacion me={me} onLogout={logout} onExpired={leave} />
    : <Despacho me={me} onLogout={logout} onExpired={leave} />
}

const stationUse = (st) =>
  st.kind === 'preparacion' ? `Prepara los pedidos de ${st.register_name}`
  : st.register_kind === 'pedidos' ? `Toma pedidos para ${st.register_name}`
  : `Manda a ${st.register_name}`

// ─── Entrar: persona → tabla → PIN ───────────────────────────────────
function Entrar({ onLogin }) {
  const [setup, setSetup]     = useState(null)
  const [station, setStation] = useState(null)
  const [user, setUser]       = useState(null)
  const [pin, setPin]         = useState('')
  const [error, setError]     = useState('')
  const [busy, setBusy]       = useState(false)

  useEffect(() => {
    api('setup').then(setSetup).catch(err => setError(err.message))
  }, [])

  async function enter() {
    setBusy(true)
    setError('')
    try {
      const r = await api('login', { method: 'POST', body: { station_id: station.id, user_id: user.id, pin } })
      store.set(TOKEN, r.token)
      store.set(LAST_STATION, String(station.id))
      onLogin(await api('me'))
    } catch (err) {
      setError(err.message)
      setPin('')
      setBusy(false)
    }
  }

  const key = (k) => setPin(p => (k === '←' ? p.slice(0, -1) : (p + k).slice(0, 8)))
  const tablesFor = (u) => setup.stations.filter(st => (st.roles || []).includes(u.role) && (!FIXED_STATION || st.id === FIXED_STATION))
  const people = setup ? setup.users.filter(u => tablesFor(u).length > 0) : []
  const tables = user ? tablesFor(user) : []

  // Si solo tiene una tabla, o ya usó una en este equipo, pasa directo al PIN.
  function pickUser(u) {
    const own = tablesFor(u)
    setUser(u)
    setStation(own.length === 1 ? own[0] : own.find(st => String(st.id) === store.get(LAST_STATION)) || null)
  }

  function back() {
    setPin('')
    setError('')
    if (station && tables.length > 1) setStation(null)
    else { setUser(null); setStation(null) }
  }

  return (
    <div className="h-screen overflow-y-auto bg-[#1A1A1A] flex p-4">
      <div className="w-full max-w-md m-auto">
        <p className="text-center text-[#C0392B] text-sm font-bold tracking-wider uppercase">{setup?.business_name || 'Meetware'}</p>
        <h1 className="text-center text-white text-2xl font-bold mt-1 mb-6">Tablas y pedidos</h1>
        {error && <p className="mb-4 text-center text-sm text-[#E5533D] bg-[#3A1A1A] rounded-lg px-3 py-2">{error}</p>}

        {!setup ? null : !user ? (
          <Step title={FIXED_STATION ? `${setup.stations.find(st => st.id === FIXED_STATION)?.name || 'Tabla'} · ¿Quién eres?` : '¿Quién eres?'}>
            {people.length === 0 && <p className="text-[#777] text-center text-sm">
              {FIXED_STATION && !setup.stations.some(st => st.id === FIXED_STATION)
                ? 'Esta tabla ya no existe o su caja está desactivada. Pide al dueño que cambie esta computadora.'
                : 'El dueño aún no agrega tablas o personas que las usen.'}
            </p>}
            {people.map(u => (
              <button key={u.id} onClick={() => pickUser(u)} className={`${GRAY} w-full py-4 text-left px-5`}>
                <span className="text-lg">{u.name}</span>
                <span className="block text-xs text-[#888] font-normal">{ROLE_LABELS[u.role]}</span>
              </button>
            ))}
          </Step>
        ) : !station ? (
          <Step title={`${user.name}, ¿qué tabla vas a usar?`} back={back}>
            {tables.map(st => (
              <button key={st.id} onClick={() => setStation(st)} className={`${GRAY} w-full py-4 text-left px-5`}>
                <span className="text-lg">{st.name}</span>
                <span className="block text-xs text-[#888] font-normal">{stationUse(st)}</span>
              </button>
            ))}
          </Step>
        ) : (
          <Step title={`${user.name}, escribe tu PIN para ${station.name}`} back={back}>
            <div className="text-center text-4xl tracking-[0.5em] text-white font-mono h-12">{'•'.repeat(pin.length) || ' '}</div>
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0'].map(k => (
                <button key={k} onClick={() => key(k)} className={`${GRAY} py-5 text-2xl`}>{k}</button>
              ))}
              <button onClick={enter} disabled={pin.length < 4 || busy} className={`${RED} py-5 text-lg`}>
                {busy ? '...' : 'Entrar'}
              </button>
            </div>
          </Step>
        )}
      </div>
    </div>
  )
}

function Step({ title, back, children }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[#AAA] text-sm">{title}</p>
        {back && <button onClick={back} className="text-sm text-[#888] hover:text-white">← Atrás</button>}
      </div>
      {children}
    </div>
  )
}

// ─── Despacho de órdenes y toma de pedidos ───────────────────────────
const EMPTY_PEDIDO = {
  order_type: 'recoger', contact_name: '', contact_phone: '', contact_address: '', day: 'today', time: '', notes: '',
}

// 'YYYY-MM-DD HH:MM' + minutos → { date, time } redondeado a 5 min.
function addMinutes(now, minutes) {
  const d = new Date(now.replace(' ', 'T'))
  d.setMinutes(Math.ceil((d.getMinutes() + minutes) / 5) * 5, 0, 0)
  const p = (n) => String(n).padStart(2, '0')
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` }
}

function Despacho({ me, onLogout, onExpired }) {
  const { station, user } = me
  const isPedidos = station.register_kind === 'pedidos'
  const [clock, setClock]       = useState({ now: me.now, today: me.today, tomorrow: me.tomorrow })
  const [products, setProducts] = useState([])
  const [orders, setOrders]     = useState([])
  const [search, setSearch]     = useState('')
  const [cat, setCat]           = useState('all')
  const [cart, setCart]         = useState([])
  const [qty, setQty]           = useState(null)  // { product, value }
  const [reference, setReference] = useState('')
  const [pedido, setPedido]     = useState(EMPTY_PEDIDO)
  const [sending, setSending]   = useState(false)
  const [error, setError]       = useState('')
  const [sent, setSent]         = useState(null)
  const [registerOpen, setRegisterOpen] = useState(me.register_open) // ¿está abierta la caja a la que manda?
  const [searchMsg, setSearchMsg] = useState('')
  const clientInput = useRef(null)

  const handle = (err) => (err.status === 401 ? onExpired() : setError(err.message))
  const loadProducts = () => api('products').then(setProducts).catch(handle)
  const loadOrders = () => api('orders').then(setOrders).catch(handle)
  const loadStatus = () => api('me').then(m => {
    setClock({ now: m.now, today: m.today, tomorrow: m.tomorrow })
    setRegisterOpen(m.register_open)
  }).catch(() => {})

  useEffect(() => {
    loadProducts()
    loadOrders()
    const a = setInterval(loadOrders, 10000)
    const b = setInterval(loadProducts, 60000)
    const c = setInterval(loadStatus, 4000)
    return () => { clearInterval(a); clearInterval(b); clearInterval(c) }
  }, [])

  const total = cart.reduce((s, i) => s + Math.round(i.quantity * i.product.price_cents), 0)
  const categories = ['all', ...new Set(products.map(p => p.category).filter(Boolean))]
  const filtered = matchProducts(products.filter(p => cat === 'all' || p.category === cat), search)
  const finder = useSearchFocus(!!qty || !!sent)

  function open(product) {
    const existing = cart.find(i => i.product.id === product.id)
    setQty({ product, value: existing ? String(existing.quantity) : '' })
  }

  function searchKey(e) {
    if (e.key === 'Escape') { setSearch(''); setSearchMsg('') }
    if (e.key !== 'Enter') return
    e.preventDefault() // que este mismo Enter no confirme el peso
    if (e.repeat || !search.trim()) return
    const target = pickProduct(products, search, filtered)
    if (!target) return setSearchMsg(filtered.length ? 'Hay varios: escribe la clave completa o toca uno' : `No hay ningún corte con "${search.trim()}"`)
    e.target.blur()
    open(target)
    setSearch('')
    setSearchMsg('')
  }

  function setQuantity(product, value) {
    const n = parseFloat(value)
    setCart(c => {
      const rest = c.filter(i => i.product.id !== product.id)
      return n > 0 ? [...rest, { product, quantity: product.unit === 'pieza' ? Math.round(n) : n }] : rest
    })
    setQty(null)
  }

  const setP = (k, v) => setPedido(p => ({ ...p, [k]: v }))

  function quickTime(minutes) {
    if (!clock.now) return
    const t = addMinutes(clock.now, minutes)
    setPedido(p => ({ ...p, day: t.date === clock.today ? 'today' : 'tomorrow', time: t.time }))
  }

  async function send() {
    if (!canSend) return
    setSending(true)
    setError('')
    try {
      let extra = { order_type: 'mostrador' }
      if (isPedidos) {
        const c = await api('me') // el día sale del reloj de la caja, no de la tablet
        setClock({ now: c.now, today: c.today, tomorrow: c.tomorrow })
        const { day, time, ...rest } = pedido
        extra = { ...rest, deliver_at: `${day === 'today' ? c.today : c.tomorrow} ${time}` }
      }
      const body = {
        items: cart.map(i => ({ product_id: i.product.id, quantity: i.quantity })),
        reference: isPedidos ? null : reference || null,
        ...extra,
      }
      const r = await api('orders', { method: 'POST', body })
      setSent(r)
      setCart([])
      setReference('')
      setPedido(EMPTY_PEDIDO)
      loadOrders()
    } catch (err) {
      handle(err)
      loadStatus()
    } finally {
      setSending(false)
    }
  }

  const pedidoOk = !isPedidos || (
    pedido.contact_name.trim() && pedido.contact_phone.trim() && pedido.time &&
    (pedido.order_type === 'recoger' || pedido.contact_address.trim())
  )
  const canSend = cart.length > 0 && !sending && pedidoOk && registerOpen

  useShortcuts({
    F2: finder.select,
    F4: canSend ? send : null,
    F8: () => clientInput.current?.focus(),
    '*': finder.typeAnywhere,
  })

  return (
    <div className="h-screen flex flex-col bg-[#1A1A1A] text-white">
      <Header title={station.name} subtitle={isPedidos ? `Toma de pedidos · ${station.register_name}` : `→ ${station.register_name}`}
        user={user} onLogout={onLogout} />

      {!registerOpen && (
        <p role="alert" className="shrink-0 bg-[#3A1A1A] text-white text-center text-lg font-semibold px-4 py-3">
          {station.register_name} está cerrada. Pide que la abran para poder mandar.
        </p>
      )}

      <div className="flex-1 flex min-h-0 flex-col lg:flex-row">
        {/* Cortes */}
        <section className="flex-1 flex flex-col min-h-0 border-r border-[#2A2A2A]">
          <div className="p-3 shrink-0 space-y-2">
            <div className="relative">
              <input ref={finder.ref} value={search} onChange={e => { setSearch(e.target.value); setSearchMsg('') }} onKeyDown={searchKey}
                placeholder="Escribe la clave o el nombre y presiona Enter" aria-label="Buscar corte o clave" autoComplete="off"
                className={`${INPUT} !pr-16`} inputMode="search" />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[#AAA]"><Kbd>F2</Kbd></span>
            </div>
            {searchMsg && <p className="text-sm text-[#E0A030]">{searchMsg}</p>}
            {categories.length > 2 && (
              <div className="flex gap-1.5 overflow-x-auto">
                {categories.map(c => (
                  <button key={c} onClick={() => setCat(c)}
                    className={`px-3 py-1.5 rounded text-sm whitespace-nowrap ${cat === c ? 'bg-[#C0392B] text-white' : 'bg-[#222] text-[#888]'}`}>
                    {c === 'all' ? 'Todos' : c}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-3 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2 content-start">
            {filtered.map(p => {
              const inCart = cart.find(i => i.product.id === p.id)
              return (
                <button key={p.id} onClick={() => open(p)}
                  className={`text-left rounded-lg p-3 border min-h-[96px] ${inCart ? 'border-[#C0392B] bg-[#241515]' : 'border-[#2A2A2A] bg-[#1E1E1E]'}`}>
                  <span className="text-xs text-[#666] font-mono">{p.code ? `#${p.code} · ` : ''}{p.unit}</span>
                  <span className="block font-medium leading-snug mt-1">{p.name}</span>
                  <span className="block text-sm text-[#C0392B] font-mono mt-1">{fmt(p.price_cents)}/{p.unit}</span>
                  {inCart && <span className="block text-xs text-[#AAA]">{fmtQty(inCart.quantity, p.unit)}</span>}
                </button>
              )
            })}
          </div>
        </section>

        {/* Orden o pedido */}
        <aside className="w-full lg:w-96 shrink-0 flex flex-col bg-[#161616] max-h-[55vh] lg:max-h-none">
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            <p className="text-sm text-[#888]">{isPedidos ? 'Nuevo pedido' : `Orden para ${station.register_name}`}</p>
            {cart.length === 0 && <p className="text-[#444] text-sm py-6 text-center">Toca un corte para agregarlo</p>}
            {cart.map(i => (
              <button key={i.product.id} onClick={() => open(i.product)} className="w-full flex justify-between text-left bg-[#1E1E1E] rounded-lg px-3 py-2">
                <span>
                  <span className="block font-medium">{i.product.name}</span>
                  <span className="text-xs text-[#888]">{fmtQty(i.quantity, i.product.unit)} × {fmt(i.product.price_cents)}</span>
                </span>
                <span className="font-mono">{fmt(Math.round(i.quantity * i.product.price_cents))}</span>
              </button>
            ))}

            {isPedidos ? (
              <div className="space-y-2 pt-2">
                <div className="grid grid-cols-2 gap-2">
                  {[['recoger', 'Para recoger'], ['domicilio', 'A domicilio']].map(([v, l]) => (
                    <button key={v} onClick={() => setP('order_type', v)}
                      className={`${BTN} py-3 ${pedido.order_type === v ? 'bg-[#C0392B] text-white' : 'bg-[#252525] text-[#AAA]'}`}>{l}</button>
                  ))}
                </div>
                <input ref={clientInput} value={pedido.contact_name} onChange={e => setP('contact_name', e.target.value)} placeholder="Nombre de quien pide * (F8)" className={INPUT} />
                <input value={pedido.contact_phone} onChange={e => setP('contact_phone', e.target.value)} placeholder="Teléfono *" inputMode="tel" className={INPUT} />
                {pedido.order_type === 'domicilio' && (
                  <input value={pedido.contact_address} onChange={e => setP('contact_address', e.target.value)} placeholder="Dirección de entrega *" className={INPUT} />
                )}

                <p className="text-xs text-[#888] pt-1">{pedido.order_type === 'domicilio' ? 'Entregar' : 'Pasa a recoger'} *</p>
                <div className="grid grid-cols-[1fr_1fr_1.3fr] gap-2">
                  {[['today', 'Hoy'], ['tomorrow', 'Mañana']].map(([v, l]) => (
                    <button key={v} onClick={() => setP('day', v)}
                      className={`${BTN} py-3 ${pedido.day === v ? 'bg-[#C0392B] text-white' : 'bg-[#252525] text-[#AAA]'}`}>{l}</button>
                  ))}
                  <input type="time" value={pedido.time} onChange={e => setP('time', e.target.value)} aria-label="Hora de entrega"
                    className={`${INPUT} !py-2 text-center`} />
                </div>
                <div className="flex gap-2">
                  {[[30, 'En 30 min'], [60, 'En 1 h'], [120, 'En 2 h']].map(([m, l]) => (
                    <button key={m} onClick={() => quickTime(m)} className={`${GRAY} flex-1 py-2 text-sm`}>{l}</button>
                  ))}
                </div>
                <textarea value={pedido.notes} onChange={e => setP('notes', e.target.value)} rows={2}
                  placeholder="Indicaciones para el carnicero (ej. bisteces delgados)" className={INPUT} />
              </div>
            ) : (
              <input ref={clientInput} value={reference} onChange={e => setReference(e.target.value)} placeholder="Seña del cliente, opcional (F8)" className={`${INPUT} mt-2`} />
            )}
            {error && <p className="text-sm text-[#E5533D] bg-[#3A1A1A] rounded-lg px-3 py-2">{error}</p>}
          </div>
          <div className="p-3 border-t border-[#2A2A2A] shrink-0">
            <button onClick={send} disabled={!canSend} className={`${RED} w-full py-4 text-lg`}>
              {sending ? 'Guardando...' : isPedidos ? `Guardar pedido · ${fmt(total)}` : `Mandar a ${station.register_name} · ${fmt(total)}`}
              <Kbd>F4</Kbd>
            </button>
          </div>
          <div className="border-t border-[#2A2A2A] p-3 max-h-48 overflow-y-auto shrink-0">
            <p className="text-xs text-[#666] uppercase tracking-wider mb-1">{isPedidos ? 'Mis pedidos de hoy' : 'Mis órdenes de hoy'}</p>
            {orders.map(o => <OrderRow key={o.id} o={o} clock={clock} />)}
          </div>
        </aside>
      </div>

      {qty && (
        <Cantidad {...qty} onCancel={() => setQty(null)} onConfirm={(v) => setQuantity(qty.product, v)}
          onRemove={cart.some(i => i.product.id === qty.product.id) ? () => setQuantity(qty.product, '0') : undefined} />
      )}

      {sent && <Enviada sent={sent} clock={clock} onClose={() => setSent(null)} />}
    </div>
  )
}

function Enviada({ sent, clock, onClose }) {
  useShortcuts({ Enter: onClose, Escape: onClose }, { modal: true })
  return (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center z-50 p-4" onClick={onClose}>
          <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-2xl p-8 text-center max-w-sm w-full">
            <p className="text-[#4CAF50] text-sm uppercase tracking-wider">
              {sent.order_type === 'mostrador' ? `Orden enviada a ${sent.register_name}` : 'Pedido guardado'}
            </p>
            <p className="text-white text-7xl font-bold font-mono my-4">{sent.folio.slice(-3)}</p>
            <p className="text-[#AAA] text-sm">
              {sent.order_type === 'mostrador'
                ? `Dile al cliente que pase a ${sent.register_name} con el número ${sent.folio.slice(-3)}.`
                : `${sent.order_type === 'domicilio' ? 'A domicilio' : 'Para recoger'} · ${sent.contact_name} · ${fmtDeliver(sent.deliver_at, clock)}. Ya está en la lista de preparación.`}
            </p>
            <p className="text-white font-mono text-xl mt-2">{fmt(sent.total_cents)}</p>
            <button onClick={e => { e.stopPropagation(); onClose() }} className={`${RED} w-full py-4 mt-6 text-lg`}>
              {sent.order_type === 'mostrador' ? 'Siguiente cliente' : 'Nuevo pedido'}
              <Kbd>Enter</Kbd>
            </button>
          </div>
        </div>
  )
}

function OrderRow({ o, clock }) {
  const pedido = o.order_type !== 'mostrador'
  const [label, color] =
    o.status === 'cancelled' ? ['Cancelado', 'text-[#E5533D]']
    : pedido ? [
        `${o.prep_status === 'listo' ? 'Listo' : 'Por preparar'}${o.status === 'completed' ? ' · pagado' : ''}`,
        o.prep_status === 'listo' ? 'text-[#4CAF50]' : 'text-[#E0A030]',
      ]
    : o.status === 'completed' ? ['Cobrada', 'text-[#4CAF50]'] : ['En caja', 'text-[#E0A030]']
  return (
    <div className="flex justify-between gap-2 text-sm py-1">
      <span className="text-[#AAA] truncate">
        <span className="font-mono text-white">{o.folio.slice(-3)}</span>
        {' · '}{pedido && o.deliver_at ? fmtDeliver(o.deliver_at, clock) : fmtTime(o.created_at)}
        {o.contact_name ? ` · ${o.contact_name}` : ''}
      </span>
      <span className={`${color} whitespace-nowrap`}>{label} · {fmt(o.total_cents)}</span>
    </div>
  )
}
