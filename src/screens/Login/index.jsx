import { useEffect, useState } from 'react'
import useAppStore from '../../stores/appStore'
import { ErrorText, Spinner } from '../../components/ui'
import { CashIcon, ClipboardIcon, ChartIcon } from '../../components/icons'
import { ROLE_LABELS, fmtTime } from '../../utils/format'
import { openPlace, signOut } from '../../utils/session'
import { ExitFixed } from './Fixed'

const BIG = 'w-full rounded-xl bg-[#252525] hover:bg-[#333] disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors'

// Entrada en tres pasos: quién eres → tu PIN → qué vas a abrir.
// Si solo hay una cosa que abrir, se abre sola.
export default function Login() {
  const user = useAppStore(s => s.user)
  const business = useAppStore(s => s.settings.business_name)
  const [picked, setPicked] = useState(null)

  return (
    <div className="h-screen bg-[#1A1A1A] overflow-y-auto flex p-6">
      <div className="w-full max-w-2xl m-auto">
        <p className="text-center text-[#E5533D] text-sm font-bold tracking-wider uppercase mb-1">{business || 'Meetware'}</p>
        {user ? <Places user={user} />
          : picked ? <Pin person={picked} onBack={() => setPicked(null)} />
          : <People onPick={setPicked} />}
      </div>
    </div>
  )
}

function Title({ children, back }) {
  return (
    <div className="mb-6">
      {back && <button onClick={back} className="block py-2 text-base text-[#AAA] hover:text-white">← Atrás</button>}
      <h1 className="text-center text-white text-3xl font-bold">{children}</h1>
    </div>
  )
}

function People({ onPick }) {
  const fixed = useAppStore(s => s.fixed)
  const [people, setPeople] = useState(null)
  const [error, setError]   = useState('')
  const connected = useAppStore(s => s.net?.mode !== 'terminal' || s.net.connected) // terminal: se vuelve a pedir al reconectar

  useEffect(() => {
    if (!connected) return
    setError('')
    window.electronAPI.getLoginUsers()
      .then(list => setPeople(fixed?.roles ? list.filter(p => fixed.roles.includes(p.role)) : list)) // caja fija: solo quien la puede abrir
      .catch(err => setError(err.message))
  }, [connected])

  return (
    <>
      <Title>{fixed ? `${fixed.register.name} · ¿Quién atiende hoy?` : '¿Quién eres?'}</Title>
      <ErrorText>{error}</ErrorText>
      {fixed && people?.length === 0 && (
        <p className="text-center text-[#E0A030] text-lg mb-6">Todavía no hay personas que puedan abrir {fixed.register.name}. El dueño las agrega en Configuración.</p>
      )}
      {!people ? !error && <Spinner /> : (
        <div className="grid grid-cols-2 gap-3">
          {people.map(p => (
            <button key={p.id} data-person={p.name} onClick={() => onPick(p)} className={`${BIG} py-5 px-4`}>
              <span className="block text-xl font-semibold">{p.name}</span>
              <span className="block text-sm text-[#AAA] mt-1">{ROLE_LABELS[p.role]}</span>
            </button>
          ))}
        </div>
      )}
      {fixed && <div className="mt-8 text-center"><ExitFixed fixed={fixed} /></div>}
    </>
  )
}

function Pin({ person, onBack }) {
  const setUser = useAppStore(s => s.setUser)
  const [pin, setPin]     = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy]   = useState(false)

  const press = (k) => { setError(''); setPin(p => (k === '←' ? p.slice(0, -1) : (p + k).slice(0, 8))) }

  async function enter() {
    if (pin.length < 4 || busy) return
    setBusy(true)
    try {
      setUser(await window.electronAPI.login(person.id, pin))
    } catch (err) {
      setError(err.message)
      setPin('')
      setBusy(false)
    }
  }

  // También con el teclado de la computadora.
  useEffect(() => {
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('←')
      else if (e.key === 'Enter') { e.preventDefault(); enter() }
      else if (e.key === 'Escape') onBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="max-w-sm mx-auto">
      <Title back={onBack}>{person.name}</Title>
      <p className="text-center text-[#AAA] text-base -mt-4 mb-3">Escribe tu PIN</p>
      <div data-pin className="text-center text-4xl tracking-[0.4em] text-white font-mono h-12">{'•'.repeat(pin.length) || ' '}</div>
      <div className="h-10 mb-1 text-center"><ErrorText>{error}</ErrorText></div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0'].map(k => (
          <button key={k} onClick={() => press(k)} tabIndex={-1} aria-label={k === '←' ? 'Borrar' : k} className={`${BIG} py-4 text-2xl`}>{k}</button>
        ))}
        <button onClick={enter} disabled={pin.length < 4 || busy} tabIndex={-1}
          className="rounded-xl bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 text-white text-lg font-semibold">
          {busy ? '...' : 'Entrar'}
        </button>
      </div>
    </div>
  )
}

const registerHint = (r, user) =>
  !r.session_id ? 'Está cerrada: se abre con su fondo'
  : !r.available ? `La abrió ${r.user_name}: tiene que hacer su corte`
  : `Abierta ${r.user_name === user.name ? '' : `por ${r.user_name} `}desde las ${fmtTime(r.opened_at)}`

const stationHint = (s) =>
  s.kind === 'preparacion' ? `Pedidos por preparar de ${s.register_name}`
  : s.register_kind === 'pedidos' ? `Manda pedidos a ${s.register_name}`
  : `Manda órdenes a ${s.register_name}`

function Places({ user }) {
  const autoOpen = useAppStore(s => s.autoOpen)
  const fixed = useAppStore(s => s.fixed)
  const [options, setOptions] = useState(null)
  const [error, setError]     = useState('')

  useEffect(() => { load() }, [])

  async function load() {
    try {
      const p = await window.electronAPI.getPlaces()
      const all = [
        ...(p.office ? [user.role === 'admin'
          ? { type: 'oficina', name: 'Administración', hint: 'Cortes, inventario, reportes y configuración', icon: ChartIcon, available: true }
          : { type: 'oficina', name: 'Entradas', hint: 'Registrar la mercancía que llega', icon: ChartIcon, available: true }] : []),
        ...p.registers.map(r => ({ type: 'caja', register: r, name: r.name, hint: registerHint(r, user), icon: CashIcon, available: r.available })),
        ...p.stations.map(s => ({ type: 'tabla', station: s, name: s.name, hint: stationHint(s), icon: ClipboardIcon, available: true })),
      ]
      // Caja fija: solo esa caja.
      const list = fixed ? all.filter(o => o.type === 'caja' && o.register.id === fixed.register.id) : all
      setOptions(list)
      if (autoOpen && list.length === 1 && list[0].available) await open(list[0])
    } catch (err) {
      setError(err.message)
      setOptions(o => o || [])
    }
  }

  async function open(option) {
    setError('')
    try { await openPlace(option) } catch (err) { setError(err.message) }
  }

  if (!options) return <Spinner />

  return (
    <>
      <Title>Hola, {user.name}</Title>
      <p className="text-center text-[#AAA] text-base -mt-4 mb-5">¿Qué vas a abrir?</p>
      <div className="mb-3 text-center"><ErrorText>{error}</ErrorText></div>
      {options.length === 0 && !error && (
        <p className="text-center text-[#E0A030] text-lg mb-6">
          Todavía no hay nada para tu puesto ({ROLE_LABELS[user.role]}). Pídele al dueño que lo agregue en Configuración.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {options.map(o => (
          <button key={`${o.type}-${o.register?.id ?? o.station?.id ?? ''}`} data-place={o.name}
            onClick={() => open(o)} disabled={!o.available} className={`${BIG} p-5 text-left flex items-start gap-4`}>
            <o.icon className="w-8 h-8 text-[#E5533D] shrink-0" />
            <span>
              <span className="block text-xl font-semibold">{o.name}</span>
              <span className="block text-sm text-[#AAA] mt-1">{o.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <button onClick={signOut} className="block mx-auto mt-8 text-base text-[#AAA] hover:text-white">Salir: no soy {user.name}</button>
    </>
  )
}
