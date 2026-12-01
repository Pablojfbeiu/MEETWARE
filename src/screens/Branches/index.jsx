// Matriz: lo último que mandó cada sucursal al relevo (ventas por día, cierres, existencias).
// La edad de los datos se mide con el reloj del relevo; las horas de la foto son las de la sucursal.
import { Fragment, useEffect, useState } from 'react'
import useAppStore from '../../stores/appStore'
import AdminGate from '../../components/AdminGate'
import { Kpi, Tabs, Empty, Spinner, ErrorText, PayBadge, INPUT, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'
import { StoreIcon, AlertIcon } from '../../components/icons'
import { fmt, fmtQty, fmtDate, fmtDateTime, fmtTime, fmtAgo, minutesBetween, today } from '../../utils/format'

const FRESH_MIN = 15 // la sucursal manda cada 5 min: más de 15 sin datos = atrasada
const METHODS = ['efectivo', 'transferencia', 'tarjeta', 'credito']
const LABEL = 'text-xs text-[#666] uppercase tracking-wider mb-2'
const STOCK_STATUS = {
  ok:      ['Bien', 'text-[#4CAF50]'],
  bajo:    ['Bajo', 'text-[#E0A030]'],
  agotado: ['Agotado', 'text-[#E5533D]'],
}

const emptyDay = (date) => ({ date, total_cents: 0, sales_count: 0, cancelled_count: 0, by_payment: {} })
const dayOf = (snap, date) => snap.days.find(d => d.date === date) || emptyDay(date)

function freshness(b, serverNow) {
  if (!b.snapshot) return { tone: 'none', label: 'Sin datos' }
  return minutesBetween(b.received_at, serverNow) <= FRESH_MIN
    ? { tone: 'ok', label: 'Al día' }
    : { tone: 'late', label: `Atrasada · ${fmtAgo(b.received_at, serverNow)}` }
}

export default function Branches({ navigate }) {
  const admin = useAppStore(s => s.admin)
  const views = useAppStore(s => s.settings?.sync_views === '1')
  const [data, setData]             = useState(null) // { server_now, branches }
  const [error, setError]           = useState('')
  const [loading, setLoading]       = useState(false)
  const [selectedId, setSelectedId] = useState(null)

  async function load() {
    setLoading(true)
    try {
      setData(await window.electronAPI.getBranches())
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!admin || !views) return
    load()
    const id = setInterval(load, 60000)
    return () => clearInterval(id)
  }, [!!admin, views])

  if (!admin) return <AdminGate blocking what="ver las sucursales" />

  if (!views) {
    return (
      <div className="h-full flex items-center justify-center bg-[#1A1A1A]">
        <Empty icon={StoreIcon} title="Esta caja no está configurada como matriz">
          <button onClick={() => navigate('settings')} className={`${BTN_PRIMARY} px-4 py-2 text-sm mt-3`}>
            Ir a Configuración → Sucursales
          </button>
        </Empty>
      </div>
    )
  }

  const t = today()
  const branches = data?.branches || []
  const selected = branches.find(b => b.id === selectedId) || branches[0] || null
  const todays = branches.filter(b => b.snapshot?.today === t).map(b => dayOf(b.snapshot, t))
  const fresh = data ? branches.filter(b => freshness(b, data.server_now).tone === 'ok').length : 0
  const alerts = branches.reduce((s, b) => s + (b.snapshot?.alerts_count || 0), 0)

  return (
    <div className="h-full flex flex-col bg-[#1A1A1A]">
      <header className="px-6 py-4 border-b border-[#2A2A2A] flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-white font-bold text-lg">Sucursales</h1>
          <p className="text-[#666] text-xs">Lo último que mandó cada sucursal · se actualiza cada minuto</p>
        </div>
        <button onClick={load} disabled={loading} className={`${BTN_SECONDARY} px-3 py-1.5 text-sm`}>
          {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
        <ErrorText>{error}</ErrorText>

        {!data ? (error ? null : <Spinner />) : branches.length === 0 ? (
          <Empty icon={StoreIcon} title="Todavía no hay sucursales">
            <button onClick={() => navigate('settings')} className={`${BTN_SECONDARY} px-4 py-2 text-sm mt-3`}>
              Agregarlas en Configuración → Sucursales
            </button>
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-3">
              <Kpi
                label="Vendido hoy (todas)" accent
                value={fmt(todays.reduce((s, d) => s + d.total_cents, 0))}
                sub={`${todays.length} de ${branches.length} con datos de hoy`}
              />
              <Kpi label="Tickets de hoy" value={todays.reduce((s, d) => s + d.sales_count, 0)} />
              <Kpi
                label="Al día" value={`${fresh} / ${branches.length}`}
                tone={fresh < branches.length ? 'warn' : 'good'} sub={`mandaron datos en los últimos ${FRESH_MIN} min`}
              />
              <Kpi label="Alertas de existencias" value={alerts} tone={alerts ? 'warn' : undefined} />
            </div>

            <div className="grid grid-cols-3 gap-3">
              {branches.map(b => (
                <BranchCard
                  key={b.id} b={b} serverNow={data.server_now} today={t}
                  active={selected?.id === b.id} onClick={() => setSelectedId(b.id)}
                />
              ))}
            </div>

            {selected?.snapshot && <BranchDetail key={selected.id} b={selected} today={t} />}
          </>
        )}
      </div>
    </div>
  )
}

function BranchCard({ b, serverNow, today: t, active, onClick }) {
  const f = freshness(b, serverNow)
  const snap = b.snapshot
  const day = snap ? dayOf(snap, snap.today) : null
  const dot = f.tone === 'ok' ? 'bg-[#4CAF50]' : f.tone === 'late' ? 'bg-[#E0A030]' : 'bg-[#555]'

  return (
    <button
      onClick={onClick}
      className={`text-left rounded-lg p-4 border transition-colors ${
        active ? 'border-[#C0392B] bg-[#221A1A]' : 'border-[#2A2A2A] bg-[#1E1E1E] hover:border-[#444]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-white font-semibold truncate">{b.name}</p>
        <span className="flex items-center gap-1.5 text-xs text-[#888] whitespace-nowrap">
          <span className={`w-2 h-2 rounded-full ${dot}`} />
          {f.label}
        </span>
      </div>
      {snap ? (
        <>
          <p className="text-2xl font-bold font-mono text-white mt-2">{fmt(day.total_cents)}</p>
          <p className="text-xs text-[#666]">
            {snap.today === t ? 'Vendido hoy' : `Último día con datos: ${fmtDate(snap.today)}`} · {day.sales_count} tickets
          </p>
          <div className="flex gap-3 mt-2 text-xs">
            <span className="text-[#888]">
              {snap.open_registers.length} {snap.open_registers.length === 1 ? 'caja abierta' : 'cajas abiertas'}
            </span>
            {snap.alerts_count > 0 && (
              <span className="text-[#E0A030]">{snap.alerts_count} {snap.alerts_count === 1 ? 'alerta' : 'alertas'}</span>
            )}
          </div>
        </>
      ) : (
        <p className="text-sm text-[#666] mt-3">Todavía no manda datos: pon su clave en su caja.</p>
      )}
    </button>
  )
}

function BranchDetail({ b, today: t }) {
  const snap = b.snapshot
  const [tab, setTab] = useState('ventas')
  const alertCount = snap.stock.filter(p => p.alert).length

  return (
    <section className="rounded-lg border border-[#2A2A2A] bg-[#1E1E1E]">
      <div className="px-5 py-3 border-b border-[#2A2A2A] flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-white font-semibold truncate">
            {b.name}
            {snap.business_name && snap.business_name !== b.name && (
              <span className="text-[#666] font-normal"> · {snap.business_name}</span>
            )}
          </h2>
          <p className="text-xs text-[#666]">Datos del {fmtDateTime(snap.generated_at)}, hora de la sucursal</p>
        </div>
        <Tabs
          value={tab} onChange={setTab}
          tabs={[
            { id: 'ventas', label: 'Ventas' },
            { id: 'cierres', label: 'Cierres' },
            { id: 'existencias', label: 'Existencias', count: alertCount },
          ]}
        />
      </div>
      <div className="p-5">
        {tab === 'ventas' && <SalesTab snap={snap} today={t} />}
        {tab === 'cierres' && <ClosingsTab snap={snap} />}
        {tab === 'existencias' && <StockTab snap={snap} />}
      </div>
    </section>
  )
}

function SalesTab({ snap, today: t }) {
  const [date, setDate] = useState(snap.today)
  const days = [...snap.days].reverse()
  if (!days.some(d => d.date === snap.today)) days.unshift(emptyDay(snap.today))
  const day = dayOf(snap, date)
  const dayLabel = (d) => (d === t ? 'Hoy' : fmtDate(d))

  return (
    <div className="grid grid-cols-[1fr_220px] gap-5">
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <Kpi label={date === t ? 'Vendido hoy' : `Vendido el ${fmtDate(date)}`} value={fmt(day.total_cents)} accent />
          <Kpi label="Tickets" value={day.sales_count} />
          <Kpi label="Canceladas" value={day.cancelled_count} tone={day.cancelled_count ? 'warn' : undefined} />
        </div>

        <div className="rounded-lg border border-[#2A2A2A] divide-y divide-[#2A2A2A]">
          {METHODS.map(m => (
            <div key={m} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <PayBadge method={m} />
              <span className="font-mono text-white">{fmt(day.by_payment[m] || 0)}</span>
            </div>
          ))}
        </div>

        {date === snap.today && snap.open_registers.length > 0 && (
          <div>
            <p className={LABEL}>Cajas abiertas</p>
            <div className="space-y-1.5">
              {snap.open_registers.map(r => (
                <div key={r.id} className="flex items-center justify-between text-sm px-4 py-2 bg-[#141414] rounded">
                  <span className="text-white">
                    {r.register_name}
                    <span className="text-[#666]"> · {r.user_name} · desde {fmtTime(r.opened_at)}</span>
                  </span>
                  <span className="font-mono text-[#CCC]">{fmt(r.total_sales_cents)} · {r.tickets_count} tickets</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <p className={LABEL}>Últimos 31 días</p>
        <div className="max-h-80 overflow-y-auto rounded border border-[#2A2A2A] divide-y divide-[#222]">
          {days.map(d => (
            <button
              key={d.date} onClick={() => setDate(d.date)}
              className={`w-full flex justify-between px-3 py-2 text-sm ${
                d.date === date ? 'bg-[#2A1A1A] text-white' : 'text-[#AAA] hover:bg-[#222]'
              }`}
            >
              <span>{dayLabel(d.date)}</span>
              <span className="font-mono">{fmt(d.total_cents)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function Diff({ cents }) {
  if (!cents) return <span className="font-mono text-[#4CAF50]">Cuadra</span>
  return cents < 0
    ? <span className="font-mono text-[#E5533D]">Faltan {fmt(-cents)}</span>
    : <span className="font-mono text-[#E0A030]">Sobran {fmt(cents)}</span>
}

function ClosingsTab({ snap }) {
  const [open, setOpen] = useState(null)
  if (!snap.closings.length) return <Empty title="Sin cierres de caja en los últimos 31 días" />

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-[#666] text-xs uppercase tracking-wider">
          <th className="text-left font-medium pb-2">Caja</th>
          <th className="text-left font-medium pb-2">Cajero</th>
          <th className="text-left font-medium pb-2">Cierre</th>
          <th className="text-right font-medium pb-2">Ventas</th>
          <th className="text-right font-medium pb-2">Esperado</th>
          <th className="text-right font-medium pb-2">Declarado</th>
          <th className="text-right font-medium pb-2">Diferencia</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[#2A2A2A]">
        {snap.closings.map(c => (
          <Fragment key={c.id}>
            <tr onClick={() => setOpen(open === c.id ? null : c.id)} className="text-[#CCC] cursor-pointer hover:bg-[#222]">
              <td className="py-2 text-white">{c.register_name}</td>
              <td>{c.user_name}</td>
              <td>{fmtDateTime(c.closed_at)}</td>
              <td className="text-right font-mono">{fmt(c.total_sales_cents)}</td>
              <td className="text-right font-mono">{fmt(c.expected_total)}</td>
              <td className="text-right font-mono">{fmt(c.declared_total)}</td>
              <td className="text-right"><Diff cents={c.difference_total} /></td>
            </tr>
            {open === c.id && (
              <tr className="bg-[#141414]">
                <td colSpan={7} className="px-4 py-3">
                  <div className="grid grid-cols-4 gap-3 text-xs">
                    {METHODS.map(m => (
                      <div key={m} className="space-y-1">
                        <PayBadge method={m} />
                        <p className="text-[#888]">Esperado <span className="font-mono text-[#CCC]">{fmt(c.expected[m])}</span></p>
                        <p className="text-[#888]">Declarado <span className="font-mono text-[#CCC]">{fmt(c.declared[m])}</span></p>
                        <p><Diff cents={c.difference[m]} /></p>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-[#666] mt-3">
                    Abrió {fmtDateTime(c.opened_at)} con {fmt(c.opening_cents)} · {c.tickets_count} tickets
                    {c.cancelled_count ? ` · ${c.cancelled_count} ${c.cancelled_count === 1 ? 'cancelada' : 'canceladas'}` : ''}
                    {c.notes ? ` · Nota: ${c.notes}` : ''}
                  </p>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

function StockTab({ snap }) {
  const [q, setQ] = useState('')
  const alerts = snap.stock.filter(p => p.alert)
  const needle = q.trim().toLowerCase()
  const rows = needle
    ? snap.stock.filter(p => p.name.toLowerCase().includes(needle) || String(p.code || '').toLowerCase().includes(needle))
    : snap.stock

  return (
    <div className="space-y-4">
      {alerts.length > 0 && (
        <div className="rounded-lg border border-[#3A2E12] bg-[#3A2E12]/20 p-3">
          <p className="text-[#E0A030] text-sm font-medium mb-2 flex items-center gap-2">
            <AlertIcon className="w-4 h-4" /> {alerts.length} {alerts.length === 1 ? 'corte bajo o agotado' : 'cortes bajos o agotados'}
          </p>
          <div className="flex flex-wrap gap-2">
            {alerts.map((p, i) => (
              <span
                key={i}
                className={`text-xs px-2 py-1 rounded ${p.status === 'agotado' ? 'bg-[#3A1A1A] text-[#E5533D]' : 'bg-[#3A2E12] text-[#E0A030]'}`}
              >
                {p.name} · {fmtQty(p.stock, p.unit)}
              </span>
            ))}
          </div>
        </div>
      )}

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar corte o clave" className={`${INPUT} !w-64`} />

      <table className="w-full text-sm">
        <thead>
          <tr className="text-[#666] text-xs uppercase tracking-wider">
            <th className="text-left font-medium pb-2">Clave</th>
            <th className="text-left font-medium pb-2">Corte</th>
            <th className="text-left font-medium pb-2">Línea</th>
            <th className="text-right font-medium pb-2">Existencia</th>
            <th className="text-right font-medium pb-2">Mínimo</th>
            <th className="text-right font-medium pb-2">Alcanza para</th>
            <th className="text-right font-medium pb-2">Estado</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#222]">
          {rows.map((p, i) => {
            const [label, color] = STOCK_STATUS[p.status] || [p.status, 'text-[#888]']
            return (
              <tr key={i} className="text-[#CCC]">
                <td className="py-1.5 font-mono text-[#777]">{p.code || '—'}</td>
                <td className="text-white">{p.name}</td>
                <td className="text-[#888]">{p.category || '—'}</td>
                <td className="text-right font-mono">{fmtQty(p.stock, p.unit)}</td>
                <td className="text-right font-mono text-[#888]">{p.effective_min > 0 ? fmtQty(p.effective_min, p.unit) : '—'}</td>
                <td className="text-right text-[#888]">{p.days_left != null ? `${p.days_left} días` : '—'}</td>
                <td className={`text-right ${color}`}>{label}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rows.length === 0 && <p className="text-sm text-[#666]">Ningún corte coincide.</p>}
    </div>
  )
}
