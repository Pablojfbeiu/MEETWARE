import { useEffect, useState } from 'react'
import { CashIcon, MeatIcon } from '../../components/icons'
import PriceLists from './PriceLists'
import ImportMicrosip from './ImportMicrosip'
import Tablas from './Tablas'
import Sucursales from './Sucursales'
import Computadoras from './Computadoras'
import useAppStore from '../../stores/appStore'
import AdminGate from '../../components/AdminGate'
import { ClipboardIcon, SwapIcon, ComputerIcon } from '../../components/icons'
import { printTicket } from '../../components/dialogs'
import { saleTicketHtml } from '../../utils/tickets'
import { refreshSettings } from '../../utils/session'
import { localDateTime, ROLE_LABELS } from '../../utils/format'

const BAUD_RATES = ['1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200']

const TABS = [
  { id: 'general',   label: 'General',    icon: StoreIcon },
  { id: 'registers', label: 'Cajas',      icon: CashIcon },
  { id: 'prices',    label: 'Listas de precios', icon: MeatIcon },
  { id: 'tablas',    label: 'Tablas', icon: ClipboardIcon },
  { id: 'computadoras', label: 'Computadoras', icon: ComputerIcon },
  { id: 'sucursales', label: 'Sucursales', icon: SwapIcon },
  { id: 'scale',     label: 'Báscula',    icon: ScaleIcon },
  { id: 'printer',   label: 'Impresora',  icon: PrinterIcon },
  { id: 'users',     label: 'Usuarios',   icon: UsersIcon },
  { id: 'data',      label: 'Datos',      icon: DatabaseIcon },
]

const SAMPLE_SALE = {
  folio: 'V-PRUEBA-001', status: 'completed', created_at: null, completed_at: null,
  register_name: 'Caja 1', user_name: 'Prueba', payment_method: 'efectivo',
  total_cents: 9000, paid_cents: 10000, change_cents: 1000,
  items: [{ product_name: 'Diezmillo', unit: 'kg', quantity: 0.5, unit_price_cents: 18000, subtotal_cents: 9000 }],
}

export default function Settings() {
  const [tab, setTab]           = useState('general')
  const [settings, setSettings] = useState(null)
  const [users, setUsers]       = useState([])
  const [saved, setSaved]       = useState(false)
  const [saving, setSaving]     = useState(false)

  useEffect(() => { loadAll() }, [])

  async function loadAll() {
    try {
      const [s, u] = await Promise.all([
        window.electronAPI.getSettings(),
        window.electronAPI.getUsers(),
      ])
      setSettings(s)
      setUsers(u)
    } catch {}
  }

  function setSetting(key, value) {
    setSettings(s => ({ ...s, [key]: value }))
  }

  async function handleSave() {
    setSaving(true)
    try {
      const updated = await window.electronAPI.saveSettings(settings)
      setSettings(updated)
      refreshSettings()
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      alert('Error al guardar: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleBackup() {
    try {
      const result = await window.electronAPI.exportBackup()
      if (result.ok) alert(`Respaldo guardado en:\n${result.path}`)
    } catch (err) {
      alert('Error: ' + err.message)
    }
  }

  const admin = useAppStore(s => s.admin)
  if (!admin) return <AdminGate blocking what="ver y cambiar la configuración" />

  if (!settings) {
    return (
      <div className="h-full flex items-center justify-center bg-[#1A1A1A]">
        <div className="w-6 h-6 border-2 border-[#C0392B] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="h-full flex bg-[#1A1A1A]">

      {/* ─── Sidebar tabs ────────────────────────────── */}
      <div className="w-44 shrink-0 border-r border-[#2A2A2A] pt-4 flex flex-col">
        <p className="text-[#444] text-xs uppercase tracking-wider px-4 mb-3">Configuración</p>
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-3 px-4 py-2.5 text-sm text-left transition-colors ${
              tab === id
                ? 'text-white bg-[#222] border-r-2 border-[#C0392B]'
                : 'text-[#666] hover:text-[#AAA] hover:bg-[#1E1E1E]'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      {/* ─── Content ─────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-lg px-8 py-6">

          {/* ── General ── */}
          {tab === 'general' && (
            <TabSection title="General">
              <Field label="Nombre del negocio">
                <input
                  type="text"
                  value={settings.business_name || ''}
                  onChange={e => setSetting('business_name', e.target.value)}
                  placeholder="Mi Carnicería"
                  className={INPUT}
                />
              </Field>
              <Field label="Dirección (aparece en el ticket)">
                <input
                  type="text"
                  value={settings.business_address || ''}
                  onChange={e => setSetting('business_address', e.target.value)}
                  placeholder="Av. Hidalgo 123, Col. Centro"
                  className={INPUT}
                />
              </Field>
              <Field label="Teléfono (aparece en el ticket)">
                <input
                  type="text"
                  value={settings.business_phone || ''}
                  onChange={e => setSetting('business_phone', e.target.value)}
                  placeholder="33 1234 5678"
                  className={INPUT}
                />
              </Field>
              <Field label="Símbolo de moneda">
                <input
                  type="text"
                  value={settings.currency_symbol || '$'}
                  onChange={e => setSetting('currency_symbol', e.target.value)}
                  maxLength={3}
                  className={INPUT + ' !w-20'}
                />
              </Field>
              <Field label="Impuesto (IVA)">
                <label className="flex items-center gap-3 cursor-pointer">
                  <div
                    onClick={() => setSetting('tax_enabled', settings.tax_enabled === '1' ? '0' : '1')}
                    className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${
                      settings.tax_enabled === '1' ? 'bg-[#C0392B]' : 'bg-[#333]'
                    }`}
                  >
                    <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                      settings.tax_enabled === '1' ? 'translate-x-5' : 'translate-x-0.5'
                    }`} />
                  </div>
                  <span className="text-[#888] text-sm">
                    {settings.tax_enabled === '1' ? 'Habilitado (16%)' : 'Deshabilitado'}
                  </span>
                </label>
              </Field>
              <SaveRow saving={saving} saved={saved} onSave={handleSave} />
            </TabSection>
          )}

          {/* ── Báscula ── */}
          {tab === 'scale' && (
            <TabSection title="Báscula RS-232 / USB-Serial">
              <p className="text-[#555] text-sm mb-5">
                Conecta la báscula por cable serial. La app leerá el peso automáticamente en la pantalla de Caja.
              </p>
              <Field label="Puerto serial">
                <input
                  type="text"
                  value={settings.scale_port || ''}
                  onChange={e => setSetting('scale_port', e.target.value)}
                  placeholder="COM3  o  /dev/ttyUSB0"
                  className={INPUT}
                />
                <p className="text-[#444] text-xs mt-1">En Windows: COM1, COM2... · En Linux: /dev/ttyUSB0</p>
              </Field>
              <Field label="Velocidad (baud rate)">
                <select
                  value={settings.scale_baud || '9600'}
                  onChange={e => setSetting('scale_baud', e.target.value)}
                  className={INPUT + ' !w-40'}
                >
                  {BAUD_RATES.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
                <p className="text-[#444] text-xs mt-1">Consulta el manual de tu báscula. La mayoría usa 9600.</p>
              </Field>
              <div className="bg-[#1A2A1A] border border-[#2A4A2A] rounded-lg p-3 mt-2">
                <p className="text-[#4CAF50] text-xs font-medium">Sin báscula conectada</p>
                <p className="text-[#555] text-xs mt-0.5">El peso se captura manualmente en el numpad de Caja.</p>
              </div>
              <SaveRow saving={saving} saved={saved} onSave={handleSave} />
            </TabSection>
          )}

          {/* ── Impresora ── */}
          {tab === 'printer' && (
            <TabSection title="Impresora de Tickets ESC/POS">
              <PrinterSettings settings={settings} setSetting={setSetting} />
              <SaveRow saving={saving} saved={saved} onSave={handleSave} />
            </TabSection>
          )}

          {/* ── Cajas ── */}
          {tab === 'registers' && (
            <TabSection title="Cajas">
              <RegistersSettings />
            </TabSection>
          )}

          {/* ── Listas de precios ── */}
          {tab === 'tablas' && (
            <TabSection title="Tablas de carniceros">
              <Tablas />
            </TabSection>
          )}

          {tab === 'computadoras' && (
            <TabSection title="Computadoras de la sucursal">
              <Computadoras />
            </TabSection>
          )}

          {tab === 'sucursales' && (
            <TabSection title="Sucursales">
              <Sucursales />
            </TabSection>
          )}

          {tab === 'prices' && (
            <TabSection title="Listas de precios">
              <PriceLists />
            </TabSection>
          )}

          {/* ── Usuarios ── */}
          {tab === 'users' && (
            <TabSection title="Usuarios">
              <p className="text-[#555] text-sm mb-5">
                Cada persona entra con su nombre y su PIN, y solo ve lo de su puesto. El PIN es de 4 a 6 números; el del dueño, de 6 a 8.
              </p>
              <NewUserForm onCreated={() => loadAll()} />
              <div className="space-y-3">
                {users.map(u => (
                  <UserRow
                    key={u.id}
                    user={u}
                    onChangePinSuccess={() => loadAll()}
                  />
                ))}
              </div>
              {users.length === 0 && (
                <p className="text-[#444] text-sm">Sin usuarios registrados.</p>
              )}
            </TabSection>
          )}

          {/* ── Datos ── */}
          {tab === 'data' && (
            <TabSection title="Datos y Respaldo">
              <p className="text-[#555] text-sm mb-6">
                La base de datos se guarda localmente en este equipo.
                Haz respaldos regulares en USB o disco externo.
              </p>

              <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4 mb-4">
                <p className="text-xs text-[#555] uppercase tracking-wider mb-1">Ubicación de la BD</p>
                <p className="text-[#888] text-sm font-mono break-all">
                  %APPDATA%\Meetware\meetware.db
                </p>
              </div>

              <div className="mb-4">
                <ImportMicrosip />
              </div>

              <button
                onClick={handleBackup}
                className="flex items-center gap-3 w-full bg-[#1E1E1E] border border-[#2A2A2A] hover:border-[#C0392B] hover:bg-[#1F1616] rounded-lg p-4 text-left transition-all group"
              >
                <div className="w-10 h-10 rounded-lg bg-[#2A2A2A] group-hover:bg-[#3A1A1A] flex items-center justify-center shrink-0 transition-colors">
                  <DownloadIcon className="w-5 h-5 text-[#888] group-hover:text-[#C0392B]" />
                </div>
                <div>
                  <p className="text-white text-sm font-medium">Exportar respaldo</p>
                  <p className="text-[#555] text-xs mt-0.5">
                    Guarda una copia de la BD en la ubicación que elijas
                  </p>
                </div>
              </button>

              <div className="mt-6 p-4 bg-[#1A1A1A] border border-[#2A2A2A] rounded-lg">
                <p className="text-[#444] text-xs uppercase tracking-wider mb-2">Meetware</p>
                <p className="text-[#555] text-xs">Versión 0.2.0</p>
                <p className="text-[#555] text-xs mt-0.5">Electron 22 · SQLite · React 18</p>
              </div>
            </TabSection>
          )}

        </div>
      </div>
    </div>
  )
}

// ─── Sub-components ─────────────────────────────────────────────────

function UserRow({ user, onChangePinSuccess }) {
  const [open, setOpen]     = useState(false)
  const [pin, setPin]       = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy]     = useState(false)
  const [err, setErr]       = useState('')

  async function handleChange() {
    if (!pin) { setErr('Escribe el nuevo PIN'); return }
    if (pin !== confirm)  { setErr('Los PINs no coinciden'); return }
    setBusy(true)
    try {
      await window.electronAPI.changePin(user.id, pin)
      setOpen(false); setPin(''); setConfirm(''); setErr('')
      onChangePinSuccess()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-white font-medium">{user.name}</p>
          <div className="flex items-center gap-2 mt-0.5">
            {user.role === 'admin' ? (
              <span className="text-xs text-[#AAA] bg-[#252525] px-2 py-0.5 rounded">{ROLE_LABELS.admin}</span>
            ) : (
              <select
                value={user.role} aria-label={`Puesto de ${user.name}`}
                onChange={async (e) => {
                  setErr('')
                  try { await window.electronAPI.updateUser(user.id, { role: e.target.value }); onChangePinSuccess() }
                  catch (ex) { setErr(ex.message) }
                }}
                className="text-xs text-[#CCC] bg-[#252525] px-2 py-1 rounded"
              >
                {Object.entries(ROLE_LABELS).filter(([r]) => r !== 'admin').map(([r, label]) => <option key={r} value={r}>{label}</option>)}
              </select>
            )}
            {!user.active && <span className="text-xs text-[#C0392B]">Inactivo</span>}
          </div>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={async () => {
              try { await window.electronAPI.updateUser(user.id, { active: !user.active }); onChangePinSuccess() }
              catch (e) { setErr(e.message) }
            }}
            className="text-xs text-[#888] hover:text-white transition-colors"
          >
            {user.active ? 'Desactivar' : 'Activar'}
          </button>
          <button
            onClick={() => { setOpen(!open); setErr('') }}
            className="text-xs text-[#C0392B] hover:text-[#E5533D] transition-colors"
          >
            {open ? 'Cancelar' : 'Cambiar PIN'}
          </button>
        </div>
      </div>
      {!open && err && <p className="text-[#C0392B] text-xs mt-2">{err}</p>}

      {open && (
        <div className="mt-4 pt-4 border-t border-[#2A2A2A] space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#555] mb-1">Nuevo PIN</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={e => { setPin(e.target.value); setErr('') }}
                placeholder="••••"
                className={INPUT}
              />
            </div>
            <div>
              <label className="block text-xs text-[#555] mb-1">Confirmar PIN</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={confirm}
                onChange={e => { setConfirm(e.target.value); setErr('') }}
                placeholder="••••"
                className={INPUT}
              />
            </div>
          </div>
          {err && <p className="text-[#C0392B] text-xs">{err}</p>}
          <button
            onClick={handleChange}
            disabled={busy}
            className="px-4 py-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 text-white text-sm rounded transition-colors"
          >
            {busy ? 'Guardando...' : 'Guardar PIN'}
          </button>
        </div>
      )}
    </div>
  )
}

function PrinterSettings({ settings, setSetting }) {
  const [printers, setPrinters] = useState(null)
  const [test, setTest]         = useState('')

  useEffect(() => {
    window.electronAPI.getPrinters().then(setPrinters).catch(() => setPrinters([]))
  }, [])

  async function printTest() {
    setTest('Imprimiendo...')
    try {
      const sample = { ...SAMPLE_SALE, completed_at: localDateTime() }
      const r = await printTicket(saleTicketHtml(sample, settings))
      setTest(r?.ok ? 'Ticket de prueba enviado ✓' : 'Impresión cancelada')
    } catch (err) {
      setTest(err.message)
    }
  }

  const known = printers?.some(p => p.name === settings.printer_name)

  return (
    <>
      <p className="text-[#555] text-sm">
        Térmicas de 58 u 80 mm instaladas en Windows (Epson, Bixolon, Star, genéricas POS-58).
      </p>
      <Field label="Impresora de tickets">
        <select
          value={known || !settings.printer_name ? settings.printer_name || '' : '__manual'}
          onChange={e => setSetting('printer_name', e.target.value === '__manual' ? settings.printer_name || ' ' : e.target.value)}
          className={INPUT}
        >
          <option value="">Preguntar cada vez (diálogo de impresión)</option>
          {(printers || []).map(p => (
            <option key={p.name} value={p.name}>{p.displayName}{p.isDefault ? ' (predeterminada)' : ''}</option>
          ))}
          <option value="__manual">Escribir nombre…</option>
        </select>
        {settings.printer_name && !known && (
          <input
            type="text"
            value={settings.printer_name.trim()}
            onChange={e => setSetting('printer_name', e.target.value)}
            placeholder="Nombre exacto en Windows → Dispositivos e impresoras"
            className={INPUT + ' mt-2'}
          />
        )}
        <p className="text-[#444] text-xs mt-1">
          Con impresora elegida, los tickets salen directo sin preguntar.
        </p>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Ancho del papel">
          <select value={settings.ticket_width || '58'} onChange={e => setSetting('ticket_width', e.target.value)} className={INPUT}>
            <option value="58">58 mm</option>
            <option value="80">80 mm</option>
          </select>
        </Field>
        <Field label="Imprimir automáticamente">
          <label className="flex items-center gap-3 cursor-pointer h-[38px]">
            <input type="checkbox" checked={settings.auto_print === '1'}
              onChange={e => setSetting('auto_print', e.target.checked ? '1' : '0')} className="accent-[#C0392B] w-4 h-4" />
            <span className="text-[#888] text-sm">Al cobrar y al cerrar caja</span>
          </label>
        </Field>
      </div>
      <Field label="Mensaje al pie del ticket">
        <input type="text" value={settings.ticket_footer || ''} onChange={e => setSetting('ticket_footer', e.target.value)}
          placeholder="¡Gracias por su compra!" className={INPUT} />
      </Field>
      <div className="flex items-center gap-3">
        <button onClick={printTest} className="px-4 py-2 bg-[#252525] hover:bg-[#333] text-[#CCC] text-sm rounded">
          Imprimir ticket de prueba
        </button>
        {test && <span className="text-xs text-[#888]">{test}</span>}
      </div>
    </>
  )
}

function RegistersSettings() {
  const [registers, setRegisters] = useState([])
  const [computers, setComputers] = useState([])  // terminales conectadas
  const [printers, setPrinters]   = useState({})  // computadora ('' = principal) → impresoras instaladas ahí
  const [kind, setKind]           = useState('mostrador')
  const [name, setName]           = useState('')
  const [error, setError]         = useState('')

  useEffect(() => { load() }, [])

  // Las impresoras de cada caja son las de la computadora que la imprime (la principal o una terminal).
  async function load() {
    const [regs, terms] = await Promise.all([
      window.electronAPI.getRegisters(),
      window.electronAPI.getTerminals().catch(() => []),
    ])
    const active = terms.filter(t => t.active)
    setRegisters(regs)
    setComputers(active)
    const lists = await Promise.all(['', ...active.map(t => t.id)].map(id =>
      window.electronAPI.getComputerPrinters(id || null).then(list => [id, list]).catch(() => [id, []])))
    setPrinters(Object.fromEntries(lists))
  }

  async function run(fn) {
    setError('')
    try { await fn(); await load() } catch (err) { setError(err.message) }
  }

  return (
    <>
      <p className="text-[#555] text-sm">
        Cada caja se abre y se cierra por separado. Las órdenes que mandan sus tablas se imprimen solas en su impresora.
      </p>
      <div className="flex gap-2">
        <select value={kind} onChange={e => setKind(e.target.value)} className={INPUT + " !w-44"} aria-label="Tipo de caja">
          <option value="mostrador">Mostrador</option>
          <option value="pedidos">Pedidos</option>
        </select>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Nombre de la nueva caja" className={INPUT}
          onKeyDown={e => e.key === 'Enter' && name.trim() && run(async () => { await window.electronAPI.createRegister({ name, kind }); setName('') })} />
        <button disabled={!name.trim()}
          onClick={() => run(async () => { await window.electronAPI.createRegister({ name, kind }); setName('') })}
          className="px-4 py-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 text-white text-sm rounded whitespace-nowrap">
          Agregar caja
        </button>
      </div>
      {error && <p className="text-[#E5533D] text-sm">{error}</p>}
      <div className="space-y-2">
        {registers.map(r => (
          <div key={r.id} className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg px-4 py-3 flex items-center justify-between">
            <div>
              <p className={`font-medium ${r.active ? 'text-white' : 'text-[#555] line-through'}`}>{r.name}</p>
              <p className="text-xs text-[#555] mt-0.5">
                {r.kind === 'pedidos' ? 'Pedidos (domicilio / recoger)' : 'Mostrador'} · {r.session_id ? `abierta por ${r.user_name}` : r.active ? 'habilitada' : 'deshabilitada'}
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {computers.length > 0 && (
                  <select value={r.print_terminal_id || ''} aria-label={`Computadora que imprime ${r.name}`}
                    onChange={e => run(() => window.electronAPI.updateRegister(r.id, { print_terminal_id: e.target.value ? Number(e.target.value) : null }))}
                    className="text-xs text-[#CCC] bg-[#252525] px-2 py-1 rounded max-w-[200px]">
                    <option value="">Imprime en: la principal</option>
                    {computers.map(t => <option key={t.id} value={t.id}>Imprime en: {t.name}</option>)}
                  </select>
                )}
                <RegisterPrinter register={r} printers={printers[r.print_terminal_id || ''] || []}
                  onChange={(printer_name) => run(() => window.electronAPI.updateRegister(r.id, { printer_name }))} />
              </div>
            </div>
            <div className="flex items-center gap-4">
            <button onClick={() => run(() => window.electronAPI.updateRegister(r.id, { kind: r.kind === "pedidos" ? "mostrador" : "pedidos" }))}
              className="text-xs text-[#888] hover:text-white">
              {r.kind === "pedidos" ? "Cambiar a mostrador" : "Cambiar a pedidos"}
            </button>
            <button
              onClick={() => run(() => window.electronAPI.updateRegister(r.id, { active: !r.active }))}
              className="text-xs text-[#C0392B] hover:text-[#E5533D]">
              {r.active ? 'Deshabilitar' : 'Habilitar'}
            </button>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function RegisterPrinter({ register: r, printers, onChange }) {
  return (
    <select value={r.printer_name} aria-label={`Impresora de ${r.name}`} onChange={e => onChange(e.target.value)}
      className="text-xs text-[#CCC] bg-[#252525] px-2 py-1 rounded max-w-[220px]">
      <option value="">Impresora general</option>
      {r.printer_name && !printers.some(p => p.name === r.printer_name) && (
        <option value={r.printer_name}>{r.printer_name} (no se encuentra)</option>
      )}
      {printers.map(p => <option key={p.name} value={p.name}>{p.displayName}</option>)}
    </select>
  )
}

function NewUserForm({ onCreated }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', role: 'cajero', pin: '' })
  const [error, setError] = useState('')

  async function create() {
    setError('')
    try {
      await window.electronAPI.createUser(form)
      setForm({ name: '', role: 'cajero', pin: '' })
      setOpen(false)
      onCreated()
    } catch (err) {
      setError(err.message)
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-sm text-[#C0392B] hover:text-[#E5533D]">+ Nuevo usuario</button>
    )
  }

  return (
    <div className="bg-[#1E1E1E] border border-[#2A2A2A] rounded-lg p-4 space-y-3">
      <div className="grid grid-cols-[1fr_190px_110px] gap-3">
        <input autoFocus value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Nombre" className={INPUT} />
        <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} className={INPUT}>
          {Object.entries(ROLE_LABELS).map(([r, label]) => <option key={r} value={r}>{label}</option>)}
        </select>
        <input type="password" inputMode="numeric" maxLength={8} value={form.pin} placeholder="PIN"
          onChange={e => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })} className={INPUT} />
      </div>
      {error && <p className="text-[#E5533D] text-xs">{error}</p>}
      <div className="flex gap-2">
        <button onClick={create} disabled={!form.name.trim() || form.pin.length < 4}
          className="px-4 py-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-40 text-white text-sm rounded">Crear usuario</button>
        <button onClick={() => setOpen(false)} className="px-4 py-2 text-sm text-[#888] hover:text-white">Cancelar</button>
      </div>
    </div>
  )
}

function TabSection({ title, children }) {
  return (
    <div>
      <h2 className="text-white font-semibold text-base mb-5">{title}</h2>
      <div className="space-y-5">{children}</div>
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div>
      <label className="block text-xs text-[#666] uppercase tracking-wider mb-1.5">{label}</label>
      {children}
    </div>
  )
}

function SaveRow({ saving, saved, onSave }) {
  return (
    <div className="flex items-center gap-3 pt-2">
      <button
        onClick={onSave}
        disabled={saving}
        className="px-5 py-2 bg-[#C0392B] hover:bg-[#A93226] disabled:opacity-50 text-white text-sm font-medium rounded transition-colors"
      >
        {saving ? 'Guardando...' : 'Guardar cambios'}
      </button>
      {saved && <span className="text-[#4CAF50] text-sm">✓ Guardado</span>}
    </div>
  )
}

const INPUT = 'w-full bg-[#141414] border border-[#2A2A2A] rounded px-3 py-2 text-sm text-white placeholder-[#444] focus:outline-none focus:border-[#C0392B]'

// ─── Icons ───────────────────────────────────────────────────────────

function StoreIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 21v-7.5a.75.75 0 01.75-.75h3a.75.75 0 01.75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349m-16.5 11.65V9.35m0 0a3.001 3.001 0 003.75-.615A2.993 2.993 0 009.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 002.25 1.016c.896 0 1.7-.393 2.25-1.016a3.001 3.001 0 003.75.614m-16.5 0a3.004 3.004 0 01-.621-4.72L4.318 3.44A1.5 1.5 0 015.378 3h13.243a1.5 1.5 0 011.06.44l1.19 1.189a3 3 0 01-.621 4.72m-13.5 8.65h3.75a.75.75 0 00.75-.75V13.5a.75.75 0 00-.75-.75H6.75a.75.75 0 00-.75.75v3.75c0 .415.336.75.75.75z" />
    </svg>
  )
}
function ScaleIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0012 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 01-2.031.352 5.988 5.988 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.97zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 01-2.031.352 5.989 5.989 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 5.49z" />
    </svg>
  )
}
function PrinterIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0110.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0l.229 2.523a1.125 1.125 0 01-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0021 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 00-1.913-.247M6.34 18H5.25A2.25 2.25 0 013 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 011.913-.247m10.5 0a48.536 48.536 0 00-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5zm-3 0h.008v.008H15V10.5z" />
    </svg>
  )
}
function UsersIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
    </svg>
  )
}
function DatabaseIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 6.375c0 2.278-3.694 4.125-8.25 4.125S3.75 8.653 3.75 6.375m16.5 0c0-2.278-3.694-4.125-8.25-4.125S3.75 4.097 3.75 6.375m16.5 0v11.25c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125V6.375m16.5 0v3.75m-16.5-3.75v3.75m16.5 0v3.75C20.25 16.153 16.556 18 12 18s-8.25-1.847-8.25-4.125v-3.75m16.5 0c0 2.278-3.694 4.125-8.25 4.125s-8.25-1.847-8.25-4.125" />
    </svg>
  )
}
function DownloadIcon({ className }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
    </svg>
  )
}
