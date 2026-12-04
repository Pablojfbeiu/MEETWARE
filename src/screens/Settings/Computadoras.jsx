import { useEffect, useState } from 'react'
import useAppStore from '../../stores/appStore'
import { INPUT, BTN_PRIMARY, BTN_SECONDARY, ErrorText, Spinner } from '../../components/ui'
import { fmtDateTime } from '../../utils/format'

// Varias computadoras en la sucursal: una principal guarda los datos y las demás se conectan a ella.
export default function Computadoras() {
  const net = useAppStore(s => s.net)
  if (!net) return <Spinner />
  return net.mode === 'terminal' ? <TerminalPanel status={net} /> : <PrincipalPanel />
}

const Section = ({ title, children }) => (
  <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4 space-y-3">
    <p className="text-white font-medium">{title}</p>
    {children}
  </div>
)

const Note = ({ children }) => <p className="text-[#888] text-sm">{children}</p>

// ─── En la principal ───────────────────────────────────────────────

function PrincipalPanel() {
  const [status, setStatus]       = useState(null)
  const [list, setList]           = useState([])
  const [pairing, setPairing]     = useState(null) // { code, until }
  const [left, setLeft]           = useState(0)
  const [error, setError]         = useState('')
  const [editing, setEditing]     = useState(null) // { id, name }

  useEffect(() => {
    load()
    const id = setInterval(load, 5000) // quién está conectado y si ya se usó el código
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!pairing) return
    const tick = () => {
      const s = Math.max(0, Math.round((pairing.until - Date.now()) / 1000))
      setLeft(s)
      if (!s) setPairing(null)
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [pairing])

  async function load() {
    try {
      const [st, terms] = await Promise.all([window.electronAPI.getNetStatus(), window.electronAPI.getTerminals()])
      setStatus(st)
      setList(prev => {
        if (terms.filter(t => t.active).length > prev.filter(t => t.active).length) setPairing(null) // ya se conectó
        return terms
      })
    } catch (err) { setError(err.message) }
  }

  async function run(fn) {
    setError('')
    try { await fn(); await load() } catch (err) { setError(err.message) }
  }

  const active = list.filter(t => t.active)

  async function toggle(enabled) {
    if (!enabled && active.length && !window.confirm(`Las ${active.length} computadoras conectadas dejarán de funcionar hasta que lo vuelvas a activar. ¿Continuar?`)) return
    await run(() => window.electronAPI.saveSettings({ lan_enabled: enabled ? '1' : '0' }))
    if (!enabled) setPairing(null)
  }

  const startPairing = () => run(async () => {
    const r = await window.electronAPI.startPairing()
    setPairing({ code: r.code, until: Date.now() + r.expires_in_s * 1000 })
  })

  const cancelPairing = () => run(async () => { await window.electronAPI.cancelPairing(); setPairing(null) })

  const revoke = (t) => window.confirm(`¿Quitar "${t.name}"? Ya no podrá usar los datos de esta computadora y sus cajas imprimirán aquí.`)
    && run(() => window.electronAPI.revokeTerminal(t.id))

  const rename = () => editing.name.trim() && run(async () => { await window.electronAPI.renameTerminal(editing.id, editing.name); setEditing(null) })

  if (!status) return <><Spinner /><ErrorText>{error}</ErrorText></>

  return (
    <div className="space-y-4">
      <Note>
        Esta es la computadora <b className="text-white">principal</b>: guarda todos los datos. Las demás computadoras de la
        sucursal (otra caja, pedidos, tablas) se conectan a ella por cable o wifi y trabajan con los mismos datos.
      </Note>

      <FixedUseSection />

      <Section title="Conexión en la red">
        <label className="flex items-center gap-3 text-sm text-[#CCC]">
          <input type="checkbox" checked={status.enabled} onChange={e => toggle(e.target.checked)} className="accent-[#C0392B] w-4 h-4" />
          Otras computadoras se pueden conectar a esta
        </label>
        {status.enabled && (status.error
          ? <p className="text-[#E5533D] text-sm">{status.error}</p>
          : (
            <p className="text-sm text-[#AAA]">
              Dirección de esta computadora:{' '}
              <span className="text-white font-mono">{status.addresses.join(' · ') || 'sin red'}</span>
              <span className="text-[#666]"> · puerto {status.port}</span>
              {!status.discovery && <span className="block text-[#E0A030] mt-1">No se pudo anunciar en la red: en las otras computadoras escribe la dirección.</span>}
            </p>
          ))}
      </Section>

      <Section title="Conectar otra computadora">
        {pairing ? (
          <div className="text-center space-y-2">
            <p className="text-[#AAA] text-sm">En la otra computadora: Configuración → Computadoras → <b>Usar los datos de otra computadora</b>, y escribe:</p>
            <p data-pair-code className="text-white text-5xl font-mono tracking-[0.3em] py-2">{pairing.code}</p>
            <p className="text-[#666] text-xs">Sirve una vez · vence en {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
            <button onClick={cancelPairing} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>Cancelar</button>
          </div>
        ) : (
          <>
            <Note>Genera un código de 6 números y escríbelo en la otra computadora. Ahí también se busca esta en la red, o se escribe su dirección.</Note>
            <button onClick={startPairing} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>Generar código</button>
          </>
        )}
      </Section>

      <ErrorText>{error}</ErrorText>

      {active.length > 0 && (
        <div className="space-y-2">
          <p className="text-[#666] text-xs uppercase tracking-wider">Computadoras conectadas</p>
          {active.map(t => (
            <div key={t.id} data-terminal={t.name} className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg px-4 py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                {editing?.id === t.id ? (
                  <input autoFocus value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setEditing(null) }}
                    className={`${INPUT} !w-48`} aria-label="Nombre de la computadora" />
                ) : (
                  <p className="text-white font-medium flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${t.online ? 'bg-[#4CAF50]' : 'bg-[#555]'}`} title={t.online ? 'Conectada' : 'Sin conexión'} />
                    {t.name}
                  </p>
                )}
                <p className="text-xs text-[#666] mt-1">
                  {t.online ? 'Conectada' : t.last_seen ? `Última vez ${fmtDateTime(t.last_seen)}` : 'Todavía no se conecta'}
                  {t.address && ` · ${t.address.replace(/^::ffff:/, '')}`}
                </p>
                <p className="text-xs text-[#666]">Imprime las órdenes de: {t.prints_for || 'ninguna caja (se elige en Cajas)'}</p>
                {t.version && t.version !== status.version && (
                  <p className="text-xs text-[#E0A030] mt-1">Tiene Meetware {t.version} y esta {status.version}: instala la misma versión en las dos.</p>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {editing?.id === t.id
                  ? <button onClick={rename} className="text-xs text-white">Guardar</button>
                  : <button onClick={() => setEditing({ id: t.id, name: t.name })} className="text-xs text-[#888] hover:text-white">Cambiar nombre</button>}
                <button onClick={() => revoke(t)} className="text-xs text-[#C0392B] hover:text-[#E5533D]">Quitar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConnectToOther />
    </div>
  )
}

// Convertir esta computadora en una que usa los datos de otra (solo al instalar una caja nueva).
function ConnectToOther() {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ host: '', port: '4500', code: '', name: '' })
  const [found, setFound] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  async function search() {
    setBusy('search'); setError('')
    try {
      const list = await window.electronAPI.discoverPrincipals()
      setFound(list)
      if (list.length === 1) setForm(f => ({ ...f, host: list[0].host, port: String(list[0].port) }))
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  async function connect() {
    if (!window.confirm('Esta computadora dejará de usar sus propios datos y trabajará con los de la principal. Sus datos actuales se quedan guardados, pero no se verán. Meetware se va a reiniciar. ¿Continuar?')) return
    setBusy('connect'); setError('')
    try {
      await window.electronAPI.connectToPrincipal({ ...form, port: Number(form.port) })
    } catch (err) { setError(err.message); setBusy('') }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-sm text-[#888] hover:text-white">
        Usar los datos de otra computadora…
      </button>
    )
  }

  return (
    <Section title="Usar los datos de otra computadora">
      <Note>Solo para una computadora nueva de la sucursal (otra caja, pedidos o tablas). La principal te da el código de 6 números.</Note>
      <AddressFields form={form} set={set} found={found} onPick={p => setForm(f => ({ ...f, host: p.host, port: String(p.port) }))}
        onSearch={search} searching={busy === 'search'} />
      <div className="grid grid-cols-2 gap-2">
        <input value={form.code} onChange={set('code')} placeholder="Código (6 números)" inputMode="numeric" maxLength={6} className={`${INPUT} font-mono`} aria-label="Código" />
        <input value={form.name} onChange={set('name')} placeholder='Nombre: "Caja 2", "Pedidos"…' className={INPUT} aria-label="Nombre de esta computadora" />
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button onClick={connect} disabled={!!busy || !form.host || form.code.length !== 6 || !form.name.trim()} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
          {busy === 'connect' ? 'Conectando…' : 'Conectar'}
        </button>
        <button onClick={() => setOpen(false)} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>Cancelar</button>
      </div>
    </Section>
  )
}

function AddressFields({ form, set, found, onPick, onSearch, searching }) {
  return (
    <>
      <div className="flex gap-2">
        <button onClick={onSearch} disabled={searching} className={`${BTN_SECONDARY} px-4 py-2 text-sm whitespace-nowrap`}>
          {searching ? 'Buscando…' : 'Buscar en la red'}
        </button>
        <input value={form.host} onChange={set('host')} placeholder="Dirección, ej. 192.168.1.10" className={`${INPUT} font-mono`} aria-label="Dirección de la principal" />
        <input value={form.port} onChange={set('port')} placeholder="4500" className={`${INPUT} !w-20 font-mono`} aria-label="Puerto" />
      </div>
      {found && (found.length === 0
        ? <p className="text-[#E0A030] text-sm">No se encontró ninguna. Revisa que la principal esté prendida y con la conexión activada, o escribe su dirección.</p>
        : (
          <div className="flex flex-wrap gap-2">
            {found.map(p => (
              <button key={p.id} onClick={() => onPick(p)}
                className={`px-3 py-1.5 rounded text-sm ${form.host === p.host ? 'bg-[#C0392B] text-white' : 'bg-[#252525] text-[#CCC] hover:bg-[#333]'}`}>
                {p.name} · <span className="font-mono">{p.host}</span>
              </button>
            ))}
          </div>
        ))}
    </>
  )
}

// ─── En una terminal ───────────────────────────────────────────────
// También se muestra en el aviso de "sin conexión" (components/NetBanner.jsx), antes de entrar con PIN.

export function TerminalPanel({ status }) {
  const [form, setForm] = useState({ host: status.host, port: String(status.port) })
  const [found, setFound] = useState(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [pin, setPin] = useState('')
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  async function act(kind, fn) {
    setBusy(kind); setError(''); setMsg('')
    try { await fn() } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  const search = () => act('search', async () => {
    const list = await window.electronAPI.discoverPrincipals()
    setFound(list)
    if (list.length === 1) setForm({ host: list[0].host, port: String(list[0].port) })
  })
  const save = () => act('save', async () => {
    useAppStore.getState().setNet(await window.electronAPI.setPrincipalAddress({ host: form.host, port: Number(form.port) }))
    setMsg('Conectada')
  })
  const disconnect = () => window.confirm('Esta computadora dejará de usar los datos de la principal y volverá a los suyos. Meetware se va a reiniciar. ¿Continuar?')
    && act('disconnect', () => window.electronAPI.disconnectTerminal(pin))

  return (
    <div className="space-y-4">
      <Note>
        Esta computadora (<b className="text-white">{status.name}</b>) usa los datos de{' '}
        <b className="text-white">{status.principal_name || 'la computadora principal'}</b>{' '}
        (<span className="font-mono">{status.host}:{status.port}</span>). Precios, cajas y usuarios se cambian aquí o allá: son los mismos.
      </Note>
      <p className={`text-sm ${status.connected && status.authorized ? 'text-[#4CAF50]' : 'text-[#E5533D]'}`}>
        {status.connected && status.authorized ? '● Conectada' : `● ${status.error || 'Conectando…'}`}
      </p>
      {status.version_mismatch && (
        <p className="text-sm text-[#E0A030]">Esta tiene Meetware {status.version} y la principal {status.principal_version}: instala la misma versión en las dos.</p>
      )}

      <FixedUseSection />

      <Section title="Dirección de la principal">
        <Note>Si cambió de dirección y no se encontró sola, búscala o escríbela.</Note>
        <AddressFields form={form} set={set} found={found} onPick={p => setForm({ host: p.host, port: String(p.port) })}
          onSearch={search} searching={busy === 'search'} />
        <button onClick={save} disabled={!!busy || !form.host} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
          {busy === 'save' ? 'Probando…' : 'Usar esta dirección'}
        </button>
        {msg && <span className="text-[#4CAF50] text-sm ml-3">{msg}</span>}
      </Section>

      <Section title="Dejar de usar la principal">
        <Note>Vuelve a trabajar con los datos guardados en esta computadora. Escribe el PIN de administrador de esta computadora (no el de la principal).</Note>
        <div className="flex gap-2">
          <input type="password" inputMode="numeric" value={pin} onChange={e => setPin(e.target.value)} placeholder="PIN" className={`${INPUT} !w-32 font-mono`} aria-label="PIN de administrador de esta computadora" />
          <button onClick={disconnect} disabled={!!busy || pin.length < 4} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>Desconectar</button>
        </div>
      </Section>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

// ─── Uso fijo de esta computadora (en la principal y en las terminales) ───

const stationLabel = (s) =>
  s.kind === 'preparacion' ? `prepara pedidos de ${s.register_name}`
  : s.register_kind === 'pedidos' ? `toma pedidos para ${s.register_name}` : `manda a ${s.register_name}`

function FixedUseSection() {
  const [lists, setLists] = useState(null) // { stations, registers }
  const [form, setForm]   = useState({ choice: '', open_at_login: false })
  const [error, setError] = useState('')
  const [busy, setBusy]   = useState(false)

  useEffect(() => {
    Promise.all([window.electronAPI.getStations(), window.electronAPI.getRegisters(), window.electronAPI.getFixedUse()])
      .then(([stations, registers, fixed]) => {
        setLists({ stations: stations.filter(s => s.register_active), registers: registers.filter(r => r.active) })
        if (fixed) setForm({ choice: fixed.use === 'tabla' ? `tabla:${fixed.station.id}` : `caja:${fixed.register.id}`, open_at_login: !!fixed.open_at_login })
      })
      .catch(err => setError(err.message))
  }, [])

  async function save() {
    if (!form.choice) return
    const [use, id] = form.choice.split(':')
    setBusy(true)
    setError('')
    try {
      await window.electronAPI.setFixedUse({ use, [use === 'tabla' ? 'station_id' : 'register_id']: Number(id), open_at_login: form.open_at_login })
      window.location.reload() // arranca ya en su uso fijo
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <Section title="Uso fijo de esta computadora">
      <Note>
        Si esta computadora siempre es la misma tabla o la misma caja, al prenderla abre directo eso. Una tabla entra en pantalla
        completa y el carnicero escribe su PIN en ella. Una caja pregunta qué cajera o secretaria atiende ese día y abre esa caja.
        Para quitarlo se pide el PIN del dueño.
      </Note>
      {!lists ? <ErrorText>{error}</ErrorText> : (
        <>
          <select value={form.choice} onChange={e => setForm(f => ({ ...f, choice: e.target.value }))} className={`${INPUT} !w-96`} aria-label="Uso fijo">
            <option value="">Normal: cada quien elige qué abrir</option>
            {lists.registers.length > 0 && (
              <optgroup label="Caja">
                {lists.registers.map(r => <option key={r.id} value={`caja:${r.id}`}>{r.name} ({r.kind === 'pedidos' ? 'pedidos' : 'mostrador'})</option>)}
              </optgroup>
            )}
            {lists.stations.length > 0 && (
              <optgroup label="Tabla">
                {lists.stations.map(s => <option key={s.id} value={`tabla:${s.id}`}>{s.name} ({stationLabel(s)})</option>)}
              </optgroup>
            )}
          </select>
          {form.choice && (
            <label className="flex items-center gap-3 text-sm text-[#CCC]">
              <input type="checkbox" checked={form.open_at_login} onChange={e => setForm(f => ({ ...f, open_at_login: e.target.checked }))} className="accent-[#C0392B] w-4 h-4" />
              Abrir Meetware al prender la computadora
            </label>
          )}
          <ErrorText>{error}</ErrorText>
          <button onClick={save} disabled={!form.choice || busy} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
            {busy ? 'Guardando…' : 'Usar así esta computadora'}
          </button>
        </>
      )}
    </Section>
  )
}
