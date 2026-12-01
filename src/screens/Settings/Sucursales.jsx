import { useEffect, useState } from 'react'
import { INPUT, BTN_PRIMARY, BTN_SECONDARY, ErrorText, Modal } from '../../components/ui'
import { fmtDateTime, fmtAgo } from '../../utils/format'
import { refreshSettings } from '../../utils/session'

const LABEL = 'block text-xs text-[#666] uppercase tracking-wider mb-1.5'

// Configuración → Sucursales: dirección del relevo, la clave con la que esta caja manda su foto
// y, en la matriz, la clave de administrador para dar de alta sucursales y verlas.
// Las claves nunca regresan a la pantalla: solo se escriben.
export default function Sucursales() {
  const [status, setStatus]       = useState(null)
  const [url, setUrl]             = useState('')
  const [branchKey, setBranchKey] = useState('')
  const [adminKey, setAdminKey]   = useState('')
  const [list, setList]           = useState(null) // { server_now, branches }
  const [newName, setNewName]     = useState('')
  const [shown, setShown]         = useState(null) // { id, name, key }: clave recién hecha, se muestra una vez
  const [busy, setBusy]           = useState('')
  const [error, setError]         = useState('')
  const [notice, setNotice]       = useState('')

  useEffect(() => { load() }, [])

  async function load() {
    const s = await window.electronAPI.getSyncStatus()
    setStatus(s)
    setUrl(s.url)
    if (s.views) loadBranches()
  }

  async function loadBranches() {
    try { setList(await window.electronAPI.getBranches()) } catch (err) { setList(null); setError(err.message) }
  }

  async function run(name, fn) {
    setBusy(name)
    setError('')
    setNotice('')
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
      try { setStatus(await window.electronAPI.getSyncStatus()) } catch {}
      refreshSettings()
    }
  }

  const saveUrl = () => run('url', async () => {
    const s = await window.electronAPI.configureSync({ url })
    setUrl(s.url)
    setNotice(s.url ? 'Dirección guardada' : 'Dirección borrada: esta caja ya no manda ni ve sucursales')
  })

  async function connectAndSend(key) {
    await window.electronAPI.configureSync({ url, branch_key: key })
    setBranchKey('')
    const me = await window.electronAPI.testSyncBranch()
    await window.electronAPI.pushSyncNow()
    setNotice(`Conectada como “${me.name}”. Datos enviados.`)
  }

  const saveBranchKey = () => branchKey.trim() && run('branch', () => connectAndSend(branchKey))
  const sendNow = () => run('push', async () => {
    await window.electronAPI.pushSyncNow()
    setNotice('Datos enviados')
    if (list) await loadBranches()
  })
  const stopSending = () => confirm('¿Dejar de mandar los datos de esta caja a la matriz?') && run('branch', async () => {
    await window.electronAPI.configureSync({ branch_key: '' })
    setNotice('Esta caja ya no manda sus datos')
  })

  const saveAdminKey = () => adminKey.trim() && run('admin', async () => {
    await window.electronAPI.configureSync({ url, admin_key: adminKey })
    setAdminKey('')
    setList(await window.electronAPI.getBranches())
    setNotice('Clave de administrador guardada')
  })
  const stopViewing = () => confirm('¿Quitar la clave de administrador de esta caja? Ya no podrá ver las sucursales.') && run('admin', async () => {
    await window.electronAPI.configureSync({ admin_key: '' })
    setList(null)
  })

  const addBranch = () => newName.trim() && run('add', async () => {
    const b = await window.electronAPI.createBranch(newName)
    setNewName('')
    setShown(b)
    await loadBranches()
  })
  const newKey = (b) =>
    confirm(`¿Hacer una clave nueva para ${b.name}? La anterior deja de servir y habrá que escribir la nueva en esa caja.`) &&
    run(`key:${b.id}`, async () => setShown(await window.electronAPI.rotateBranchKey(b.id)))
  const remove = (b) =>
    confirm(`¿Quitar ${b.name}? Se borran sus datos del relevo y su clave deja de servir. La base de esa caja no se toca.`) &&
    run(`del:${b.id}`, async () => {
      await window.electronAPI.removeBranch(b.id)
      await loadBranches()
    })
  const useHere = () => run('branch', async () => {
    await connectAndSend(shown.key)
    setShown(null)
    await loadBranches()
  })

  if (!status) return null

  return (
    <div className="space-y-7">
      <p className="text-sm text-[#888]">
        Cada sucursal manda a un relevo en internet sus ventas del día, sus cierres de caja y sus existencias.
        La matriz los ve en el menú <span className="text-white">Sucursales</span>. Nada de lo que hay en internet
        cambia los datos de esta caja.
      </p>

      <ErrorText>{error}</ErrorText>
      {notice && <p className="text-sm text-[#4CAF50] bg-[#1A3A2A]/50 rounded px-3 py-2">{notice}</p>}

      <Section title="Relevo en internet">
        <label className="block">
          <span className={LABEL}>Dirección</span>
          <input
            value={url} onChange={e => setUrl(e.target.value)} spellCheck={false}
            placeholder="https://meetware-relay.tu-cuenta.workers.dev"
            className={`${INPUT} font-mono`}
          />
          <span className="block text-xs text-[#555] mt-1">La da quien instaló el relevo. Es la misma en todas las sucursales.</span>
        </label>
        <button
          onClick={saveUrl} disabled={!!busy || url.trim().replace(/\/+$/, '') === status.url}
          className={`${BTN_SECONDARY} px-4 py-2 text-sm`}
        >
          {busy === 'url' ? 'Guardando…' : 'Guardar dirección'}
        </button>
      </Section>

      <Section title="Esta caja manda sus datos">
        <p className="text-xs text-[#666]">
          Cada 5 minutos y al cerrar caja. Si no hay internet lo vuelve a intentar solo, y cada envío lleva los últimos 31 días.
        </p>
        <SendStatus status={status} />
        <label className="block">
          <span className={LABEL}>Clave de esta sucursal</span>
          <input
            type="password" autoComplete="off" spellCheck={false}
            value={branchKey} onChange={e => setBranchKey(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && saveBranchKey()}
            placeholder={status.sends ? '•••••••• guardada · escribe otra para cambiarla' : 'mws_… (la da la matriz)'}
            className={`${INPUT} font-mono`}
          />
          <span className="block text-xs text-[#555] mt-1">
            Empieza con mws_. En la matriz sale al agregar la sucursal. La clave de administrador no va aquí, va abajo.
          </span>
        </label>
        <div className="flex items-center gap-2">
          <button onClick={saveBranchKey} disabled={!branchKey.trim() || !!busy} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
            {busy === 'branch' ? 'Conectando…' : 'Guardar y probar'}
          </button>
          {status.sends && (
            <button onClick={sendNow} disabled={!!busy} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>
              {busy === 'push' ? 'Enviando…' : 'Enviar ahora'}
            </button>
          )}
          {status.sends && (
            <button onClick={stopSending} disabled={!!busy} className="ml-auto text-xs text-[#777] hover:text-[#E5533D]">
              Dejar de enviar
            </button>
          )}
        </div>
      </Section>

      <Section title="Matriz: ver las sucursales">
        <p className="text-xs text-[#666]">
          Solo en la computadora del dueño. Con la clave de administrador del relevo se dan de alta las sucursales
          y aparece el menú Sucursales.
        </p>
        <label className="block">
          <span className={LABEL}>Clave de administrador del relevo</span>
          <input
            type="password" autoComplete="off" spellCheck={false}
            value={adminKey} onChange={e => setAdminKey(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && saveAdminKey()}
            placeholder={status.views ? '•••••••• guardada · escribe otra para cambiarla' : 'La misma ADMIN_KEY con la que se instaló el relevo'}
            className={`${INPUT} font-mono`}
          />
        </label>
        <div className="flex items-center gap-2">
          <button onClick={saveAdminKey} disabled={!adminKey.trim() || !!busy} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
            {busy === 'admin' ? 'Revisando…' : 'Guardar clave'}
          </button>
          {status.views && (
            <button onClick={stopViewing} disabled={!!busy} className="ml-auto text-xs text-[#777] hover:text-[#E5533D]">
              Quitar clave de esta caja
            </button>
          )}
        </div>

        {status.views && list && (
          <div className="space-y-2 pt-2">
            <p className={LABEL}>Sucursales dadas de alta</p>
            {list.branches.length === 0 && <p className="text-sm text-[#666]">Todavía no hay sucursales.</p>}
            {list.branches.map(b => (
              <div key={b.id} className="flex items-center gap-3 bg-[#141414] border border-[#2A2A2A] rounded px-3 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm truncate">{b.name}</p>
                  <p className="text-xs text-[#666]">
                    {b.received_at ? `Último dato ${fmtAgo(b.received_at, list.server_now)}` : 'Todavía no manda datos'}
                  </p>
                </div>
                <button onClick={() => newKey(b)} disabled={!!busy} className="text-xs text-[#888] hover:text-white">Clave nueva</button>
                <button onClick={() => remove(b)} disabled={!!busy} className="text-xs text-[#888] hover:text-[#E5533D]">Quitar</button>
              </div>
            ))}
            <div className="flex gap-2 pt-1">
              <input
                value={newName} onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addBranch()}
                placeholder="Nombre de la sucursal nueva" maxLength={60} className={INPUT}
              />
              <button onClick={addBranch} disabled={!newName.trim() || !!busy} className={`${BTN_PRIMARY} px-4 py-2 text-sm whitespace-nowrap`}>
                {busy === 'add' ? 'Agregando…' : 'Agregar'}
              </button>
            </div>
          </div>
        )}
      </Section>

      {shown && <KeyModal branch={shown} busy={!!busy} onUseHere={useHere} onClose={() => setShown(null)} />}
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="space-y-3">
      <h3 className="text-white text-sm font-semibold border-b border-[#2A2A2A] pb-2">{title}</h3>
      {children}
    </section>
  )
}

function SendStatus({ status }) {
  if (!status.sends) return <p className="text-sm text-[#666]">Esta caja no manda sus datos.</p>
  return (
    <div className="text-sm space-y-1">
      <p className={status.last_ok_at ? 'text-[#4CAF50]' : 'text-[#888]'}>
        {status.last_ok_at ? `✓ Último envío: ${fmtDateTime(status.last_ok_at)}` : 'Todavía no se ha enviado nada'}
      </p>
      {status.last_error && (
        <p className="text-[#E5533D]">
          Último intento{status.last_try_at ? ` (${fmtDateTime(status.last_try_at)})` : ''}: {status.last_error}
        </p>
      )}
    </div>
  )
}

function KeyModal({ branch, busy, onUseHere, onClose }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(branch.key); setCopied(true) } catch {}
  }
  return (
    <Modal
      title={`Clave de ${branch.name}`}
      subtitle="Se muestra solo esta vez"
      onClose={onClose}
      footer={(
        <div className="flex gap-2 justify-end">
          <button onClick={onUseHere} disabled={busy} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>
            Esta caja es {branch.name}
          </button>
          <button onClick={onClose} className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>Listo</button>
        </div>
      )}
    >
      <div className="p-5 space-y-3">
        <p className="text-sm text-[#AAA]">
          En la caja de {branch.name}, entra a Configuración → Sucursales, escribe la misma dirección del relevo
          y pega esta clave en “Clave de esta sucursal”.
        </p>
        <div className="flex gap-2">
          <code className="flex-1 bg-[#141414] border border-[#2A2A2A] rounded px-3 py-2 text-xs text-white font-mono break-all select-all">
            {branch.key}
          </code>
          <button onClick={copy} className={`${BTN_SECONDARY} px-3 text-xs`}>{copied ? 'Copiada' : 'Copiar'}</button>
        </div>
        <p className="text-xs text-[#666]">Si se pierde, haz una clave nueva desde la lista de sucursales.</p>
      </div>
    </Modal>
  )
}
