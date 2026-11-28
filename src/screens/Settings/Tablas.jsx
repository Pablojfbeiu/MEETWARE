import { useEffect, useState } from 'react'
import { INPUT, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'

const KIND_LABELS = { despacho: 'Despacho / toma de pedidos', preparacion: 'Preparación de pedidos' }

const stationUse = (st) =>
  st.kind === 'preparacion' ? `Prepara los pedidos de ${st.register_name}`
  : st.register_kind === 'pedidos' ? `Toma pedidos para ${st.register_name} (cajera o carnicero)`
  : `Manda órdenes a ${st.register_name}`

// Tablas de la red del local: despachan órdenes a su caja, levantan pedidos o preparan pedidos.
export default function Tablas() {
  const [info, setInfo]           = useState(null)
  const [stations, setStations]   = useState([])
  const [registers, setRegisters] = useState([])
  const [form, setForm]           = useState({ name: '', register_id: '', kind: 'despacho' })
  const [port, setPort]           = useState('')
  const [error, setError]         = useState('')

  useEffect(() => { load() }, [])

  async function load() {
    const [i, st, regs, settings] = await Promise.all([
      window.electronAPI.getTablasInfo(),
      window.electronAPI.getStations({ includeInactive: true }),
      window.electronAPI.getRegisters(),
      window.electronAPI.getSettings(),
    ])
    setInfo({ ...i, enabled: settings.tablas_enabled === '1' })
    setStations(st)
    setRegisters(regs.filter(r => r.active))
    setPort(settings.tablas_port || '4500')
    setForm(f => ({ ...f, register_id: f.register_id || String(regs.find(r => r.active)?.id || '') }))
  }

  async function run(fn) {
    setError('')
    try { await fn(); await load() } catch (err) { setError(err.message) }
  }

  // Una tabla de preparación solo puede ser de una caja de pedidos.
  const registersFor = (kind) => (kind === 'preparacion' ? registers.filter(r => r.kind === 'pedidos') : registers)

  function setKind(kind) {
    const options = registersFor(kind)
    setForm(f => ({
      ...f, kind,
      register_id: options.some(r => String(r.id) === f.register_id) ? f.register_id : String(options[0]?.id || ''),
    }))
  }

  const saveServer = (enabled) => run(() => window.electronAPI.saveSettings({ tablas_enabled: enabled ? '1' : '0', tablas_port: port }))
  const create = () => form.name.trim() && form.register_id && run(async () => {
    await window.electronAPI.createStation({ name: form.name, register_id: Number(form.register_id), kind: form.kind })
    setForm(f => ({ ...f, name: '' }))
  })

  if (!info) return null
  const formRegisters = registersFor(form.kind)

  return (
    <>
      <div className="text-[#555] text-sm space-y-1">
        <p>Cada tablet o celular entra a una tabla con el PIN de quien la usa:</p>
        <ul className="list-disc pl-5 space-y-0.5">
          <li><span className="text-[#888]">Despacho a una caja de mostrador:</span> el carnicero arma la orden y la cajera la cobra en "Por cobrar".</li>
          <li><span className="text-[#888]">Despacho a una caja de pedidos:</span> la cajera de pedidos (o el carnicero) levanta pedidos a domicilio o para recoger, con teléfono y hora de entrega.</li>
          <li><span className="text-[#888]">Preparación de pedidos:</span> el carnicero ve los pedidos por preparar, imprime la comanda y los marca como hechos.</li>
        </ul>
        <p>Desde las tablas no se pueden cambiar precios.</p>
      </div>

      <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-white text-sm font-medium">Tablas en la red del local</p>
            <p className={`text-xs mt-0.5 ${info.running ? 'text-[#4CAF50]' : info.error ? 'text-[#E5533D]' : 'text-[#666]'}`}>
              {info.running ? `Activas en el puerto ${info.port}` : info.error || 'Apagadas'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input value={port} onChange={e => setPort(e.target.value.replace(/\D/g, ''))} aria-label="Puerto"
              className={INPUT + ' !w-20 text-center font-mono'} />
            <button onClick={() => saveServer(!info.enabled)} className={`${BTN_SECONDARY} px-3 py-2 text-xs`}>
              {info.enabled ? 'Apagar' : 'Encender'}
            </button>
            {info.enabled && (
              <button onClick={() => saveServer(true)} className={`${BTN_SECONDARY} px-3 py-2 text-xs`}>Aplicar puerto</button>
            )}
          </div>
        </div>
        {info.running && (
          <div className="text-sm space-y-1">
            <p className="text-[#888]">En la tablet o celular de cada tabla abre en el navegador:</p>
            {info.urls.length ? info.urls.map(u => (
              <p key={u} className="font-mono text-white bg-[#141414] rounded px-3 py-1.5 select-all">{u}</p>
            )) : <p className="text-[#E0A030] text-xs">Esta computadora no está conectada a una red.</p>}
            <p className="text-xs text-[#555]">
              Si Windows pregunta por el firewall, permite el acceso en redes privadas.
            </p>
          </div>
        )}
        <button onClick={() => run(() => window.electronAPI.openTablaWindow())} disabled={!info.running}
          className={`${BTN_SECONDARY} px-3 py-2 text-xs`}>
          Abrir tabla en esta computadora
        </button>
      </div>

      <div className="flex gap-2">
        <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
          onKeyDown={e => e.key === 'Enter' && create()} placeholder="Nombre (ej. Tabla 1, Pedidos web)" className={INPUT} />
        <select value={form.kind} onChange={e => setKind(e.target.value)} aria-label="Tipo de tabla" className={INPUT + ' !w-56'}>
          {Object.entries(KIND_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={form.register_id} onChange={e => setForm({ ...form, register_id: e.target.value })}
          aria-label="Caja asignada" className={INPUT + ' !w-48'}>
          {formRegisters.length === 0 && <option value="">Sin cajas de pedidos</option>}
          {formRegisters.map(r => <option key={r.id} value={r.id}>→ {r.name}{r.kind === 'pedidos' ? ' (pedidos)' : ''}</option>)}
        </select>
        <button onClick={create} disabled={!form.name.trim() || !form.register_id}
          className={`${BTN_PRIMARY} px-4 py-2 text-sm whitespace-nowrap`}>Agregar tabla</button>
      </div>
      {form.kind === 'preparacion' && formRegisters.length === 0 && (
        <p className="text-[#E0A030] text-xs">Primero crea una caja de tipo "pedidos" en la pestaña Cajas.</p>
      )}
      {error && <p className="text-[#E5533D] text-sm">{error}</p>}

      <div className="space-y-2">
        {stations.length === 0 && <p className="text-[#555] text-sm">Sin tablas todavía.</p>}
        {stations.map(st => (
          <div key={st.id} className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className={`font-medium ${st.active ? 'text-white' : 'text-[#555] line-through'}`}>
                {st.name}
                {st.kind === 'preparacion' && (
                  <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#1A3A2A] text-[#4CAF50] align-middle">Preparación</span>
                )}
              </p>
              <p className="text-xs text-[#555] mt-0.5">{stationUse(st)}</p>
            </div>
            <div className="flex items-center gap-3">
              <select value={st.register_id} aria-label={`Caja de ${st.name}`}
                onChange={e => run(() => window.electronAPI.updateStation(st.id, { register_id: Number(e.target.value) }))}
                className={INPUT + ' !w-44 !py-1 text-xs'}>
                {registersFor(st.kind).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <button onClick={() => run(() => window.electronAPI.updateStation(st.id, { active: !st.active }))}
                className="text-xs text-[#C0392B] hover:text-[#E5533D]">
                {st.active ? 'Deshabilitar' : 'Habilitar'}
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-[#555]">
        Los carniceros se dan de alta en Usuarios con el rol "Carnicero". La cajera de pedidos entra con su usuario de cajero.
      </p>
    </>
  )
}
