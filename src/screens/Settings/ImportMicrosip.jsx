import { useState } from 'react'
import { Modal, Spinner, ErrorText, BTN_PRIMARY, BTN_SECONDARY } from '../../components/ui'
import { AlertIcon, CheckIcon } from '../../components/icons'
import { refreshAlerts } from '../../utils/session'

const LEVEL = {
  warn: { label: 'Revisar', cls: 'bg-[#3A2E12] text-[#E0A030]' },
  info: { label: 'Info',    cls: 'bg-[#2A2A2A] text-[#888]' },
}

// Importa artículos, claves y listas de precios desde una base de Microsip (.FDB).
export default function ImportMicrosip({ onDone }) {
  const [file, setFile]       = useState(null)
  const [preview, setPreview] = useState(null)
  const [result, setResult]   = useState(null)
  const [busy, setBusy]       = useState(false)
  const [error, setError]     = useState('')
  const [onlyWarn, setOnlyWarn] = useState(true)

  async function pick() {
    setError('')
    const picked = await window.electronAPI.pickMicrosipFile()
    if (!picked) return
    setFile(picked)
    setPreview(null)
    setResult(null)
    setBusy(true)
    try {
      setPreview(await window.electronAPI.previewMicrosip())
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function apply() {
    setBusy(true)
    setError('')
    try {
      setResult(await window.electronAPI.applyMicrosip({ updateExisting: true }))
      refreshAlerts()
      onDone?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const close = () => { setFile(null); setPreview(null); setResult(null); setError('') }
  const issues = (preview?.issues || []).filter(i => !onlyWarn || i.level === 'warn')

  return (
    <>
      <button onClick={pick}
        className="flex items-center gap-3 w-full bg-[#1E1E1E] border border-[#2A2A2A] hover:border-[#C0392B] hover:bg-[#1F1616] rounded-lg p-4 text-left transition-all group">
        <div className="w-10 h-10 rounded-lg bg-[#2A2A2A] group-hover:bg-[#3A1A1A] flex items-center justify-center shrink-0 font-bold text-[#888] group-hover:text-[#C0392B]">
          M
        </div>
        <div>
          <p className="text-white text-sm font-medium">Importar catálogo de Microsip</p>
          <p className="text-[#555] text-xs mt-0.5">Artículos, claves y listas de precios desde un archivo .FDB</p>
        </div>
      </button>

      {file && (
        <Modal
          title="Importar de Microsip"
          subtitle={`${file.name}${preview?.version ? ` · versión de base ${preview.version}` : ''}`}
          onClose={busy ? null : close}
          width="max-w-3xl"
          footer={result ? (
            <button onClick={close} className={`${BTN_PRIMARY} w-full py-2.5 text-sm`}>Listo</button>
          ) : (
            <div className="flex items-center gap-3">
              <p className="text-xs text-[#666] flex-1">
                No se importan existencias ni costos (la exportación de Microsip no los trae). Reimportar actualiza sin duplicar.
              </p>
              <button onClick={close} disabled={busy} className={`${BTN_SECONDARY} px-4 py-2 text-sm`}>Cancelar</button>
              <button onClick={apply} disabled={busy || !preview} className={`${BTN_PRIMARY} px-4 py-2 text-sm whitespace-nowrap`}>
                {busy && preview ? 'Importando...' : `Importar ${preview?.total ?? ''} artículos`}
              </button>
            </div>
          )}
        >
          <div className="p-5 space-y-5">
            <ErrorText>{error}</ErrorText>
            {busy && !preview && <Spinner className="h-32" />}

            {result && (
              <div className="bg-[#1A3A2A] rounded-lg p-4 flex gap-3">
                <CheckIcon className="w-6 h-6 text-[#4CAF50] shrink-0" />
                <div className="text-sm text-[#CFE9D0] space-y-1">
                  <p className="font-semibold text-white">Importación terminada</p>
                  <p>{result.created} cortes nuevos · {result.updated} actualizados · {result.priceListsCreated} listas de precios nuevas</p>
                  {result.codeConflicts.length > 0 && (
                    <p className="text-[#E0A030]">
                      Claves ya usadas por otro corte (no se asignaron): {result.codeConflicts.map(c => `${c.clave} (${c.articulo})`).join(', ')}
                    </p>
                  )}
                  <p className="text-[#8FBF91]">Los cortes inactivos se ven en Catálogo → Mostrar inactivos.</p>
                </div>
              </div>
            )}

            {preview && !result && (
              <>
                <div className="grid grid-cols-4 gap-3">
                  <Stat label="Artículos" value={preview.total} sub={`${preview.active} activos`} />
                  <Stat label="Nuevos" value={preview.create} />
                  <Stat label="Ya existen" value={preview.update} sub="se actualizan" />
                  <Stat label="Avisos" value={preview.issues.filter(i => i.level === 'warn').length} sub="para revisar" warn />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-[#666] uppercase tracking-wider mb-2">Líneas → categorías</p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(preview.byCategory).map(([c, n]) => (
                        <span key={c} className="text-xs bg-[#252525] text-[#CCC] px-2 py-1 rounded">{c} · {n}</span>
                      ))}
                    </div>
                    <p className="text-xs text-[#555] mt-2">
                      Unidades: {Object.entries(preview.byUnit).map(([u, n]) => `${n} por ${u}`).join(' · ')}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#666] uppercase tracking-wider mb-2">Listas de precios</p>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between text-[#888]"><span>Precio de lista → precio general</span></div>
                      {preview.priceLists.map(l => (
                        <div key={l.name} className="flex justify-between">
                          <span className="text-white">{l.name}</span>
                          <span className="text-[#666] text-xs">{l.products} cortes · {l.exists ? 'ya existe' : 'nueva'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs text-[#666] uppercase tracking-wider flex items-center gap-1.5">
                      <AlertIcon className="w-4 h-4" /> Avisos ({issues.length})
                    </p>
                    <label className="flex items-center gap-2 text-xs text-[#888] cursor-pointer select-none">
                      <input type="checkbox" checked={onlyWarn} onChange={e => setOnlyWarn(e.target.checked)} className="accent-[#C0392B]" />
                      Solo los que hay que revisar
                    </label>
                  </div>
                  <div className="rounded border border-[#2A2A2A] max-h-64 overflow-y-auto">
                    <table className="w-full text-sm">
                      <tbody className="divide-y divide-[#222]">
                        {issues.map((i, n) => (
                          <tr key={n}>
                            <td className="px-3 py-2 w-20"><span className={`text-[10px] px-1.5 py-0.5 rounded ${LEVEL[i.level].cls}`}>{LEVEL[i.level].label}</span></td>
                            <td className="px-3 py-2 text-[#888] font-mono w-16">{i.clave || '—'}</td>
                            <td className="px-3 py-2 text-white">{i.articulo}</td>
                            <td className="px-3 py-2 text-[#AAA]">{i.message}</td>
                          </tr>
                        ))}
                        {issues.length === 0 && (
                          <tr><td className="px-3 py-4 text-center text-[#555]">Sin avisos</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

function Stat({ label, value, sub, warn }) {
  return (
    <div className="bg-[#141414] rounded-lg px-4 py-3">
      <p className="text-[#666] text-xs uppercase tracking-wider">{label}</p>
      <p className={`text-xl font-bold font-mono ${warn && value ? 'text-[#E0A030]' : 'text-white'}`}>{value}</p>
      {sub && <p className="text-[#555] text-xs">{sub}</p>}
    </div>
  )
}
