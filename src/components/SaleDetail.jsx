import Kbd from './Kbd'
import { useEffect, useState } from 'react'
import usePosStore from '../stores/posStore'
import useAppStore from '../stores/appStore'
import PaymentModal from './PaymentModal'
import { TicketModal, ReasonModal } from './dialogs'
import { Modal, Spinner, StatusBadge, PayBadge, ErrorText, BTN_PRIMARY, BTN_SECONDARY } from './ui'
import { PrinterIcon, PencilIcon, XIcon } from './icons'
import { fmt, fmtQty, fmtDateTime, fmtTime, fmtDeliver } from '../utils/format'
import { saleTicketHtml } from '../utils/tickets'
import { refreshAlerts } from '../utils/session'

export default function SaleDetail({ saleId, onClose, onChanged, navigate }) {
  const { session, loadOrder } = usePosStore()
  const settings = useAppStore(s => s.settings)
  const [sale, setSale]           = useState(null)
  const [customers, setCustomers] = useState([])
  const [view, setView]           = useState(null) // pay | cancel | ticket
  const [error, setError]         = useState('')
  const [printing, setPrinting]   = useState(false)

  useEffect(() => { load() }, [saleId])

  async function load() {
    try {
      setSale(await window.electronAPI.getSale(saleId))
    } catch (err) {
      setError(err.message)
    }
  }

  // Usa la venta que regresa el sistema: una orden de otro turno, ya cancelada, no se puede volver a consultar.
  async function changed(updated) {
    setSale(updated)
    setView(null)
    refreshAlerts()
    onChanged?.()
  }

  async function handlePay(payment) {
    await changed(await window.electronAPI.completeOrder(sale.id, { cash_session_id: session.id, ...payment }))
  }

  async function handleCancel(reason) {
    await changed(await window.electronAPI.cancelSale(sale.id, reason))
  }

  async function openPay() {
    setCustomers(await window.electronAPI.getCustomers())
    setView('pay')
  }

  async function printComanda() {
    setPrinting(true)
    setError('')
    try {
      await window.electronAPI.printComanda(sale.id)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setPrinting(false)
    }
  }

  function editInPOS() {
    loadOrder(sale)
    onClose()
    navigate('pos')
  }

  if (!sale) {
    return (
      <Modal title="Cargando..." onClose={onClose}>
        {error ? <div className="p-5"><ErrorText>{error}</ErrorText></div> : <Spinner />}
      </Modal>
    )
  }

  if (view === 'pay') {
    return (
      <PaymentModal
        total={sale.total_cents}
        customers={customers}
        defaultCustomerId={sale.customer_id}
        subtitle={`Orden ${sale.folio}${sale.reference ? ' · ' + sale.reference : ''}`}
        onClose={() => setView(null)}
        onConfirm={handlePay}
      />
    )
  }
  if (view === 'cancel') {
    return (
      <ReasonModal
        title={sale.status === 'pending' ? `Cancelar orden ${sale.folio}` : `Cancelar venta ${sale.folio}`}
        subtitle={sale.status === 'completed'
          ? 'Se regresa el inventario y, si fue a crédito, el saldo del cliente. La venta queda registrada como cancelada.'
          : 'La orden no se borra: queda como cancelada con el motivo.'}
        confirmLabel={sale.status === 'pending' ? 'Cancelar orden' : 'Cancelar venta'}
        onClose={() => setView(null)}
        onConfirm={handleCancel}
      />
    )
  }
  if (view === 'ticket') {
    return <TicketModal title={`Ticket ${sale.folio}`} html={saleTicketHtml(sale, settings)} onClose={() => setView(null)} />
  }

  const owed = sale.payment_method === 'credito' ? sale.total_cents - sale.paid_cents : 0
  const isPedido = sale.order_type === 'domicilio' || sale.order_type === 'recoger'

  return (
    <Modal
      title={`${sale.status === 'pending' ? 'Orden' : 'Venta'} ${sale.folio}`}
      subtitle={`Creada ${fmtDateTime(sale.created_at)}${sale.completed_at ? ` · cobrada ${fmtDateTime(sale.completed_at)}` : ''}`}
      onClose={onClose}
      width="max-w-lg"
      keys={{ F4: sale.status === 'pending' && session ? openPay : null, F9: () => setView('ticket') }}
      footer={
        <div className="flex gap-2 flex-wrap">
          {sale.status !== 'cancelled' && (
            <button onClick={() => setView('cancel')} className="px-3 py-2 text-sm text-[#E5533D] hover:bg-[#3A1A1A] rounded flex items-center gap-1.5">
              <XIcon className="w-4 h-4" /> {sale.status === 'pending' ? 'Cancelar orden' : 'Cancelar venta'}
            </button>
          )}
          <div className="flex-1" />
          {isPedido && sale.status !== 'cancelled' && (
            <button onClick={printComanda} disabled={printing} className={`${BTN_SECONDARY} px-3 py-2 text-sm flex items-center gap-1.5`}>
              <PrinterIcon className="w-4 h-4" /> {printing ? 'Imprimiendo...' : 'Comanda'}
            </button>
          )}
          <button onClick={() => setView('ticket')} className={`${BTN_SECONDARY} px-3 py-2 text-sm flex items-center gap-1.5`}>
            <PrinterIcon className="w-4 h-4" /> Ticket<Kbd>F9</Kbd>
          </button>
          {sale.status === 'pending' && (
            <>
              <button onClick={editInPOS} className={`${BTN_SECONDARY} px-3 py-2 text-sm flex items-center gap-1.5`}>
                <PencilIcon className="w-4 h-4" /> Editar en caja
              </button>
              <button onClick={openPay} disabled={!session} title={session ? '' : 'Abre una caja para cobrar'}
                className={`${BTN_PRIMARY} px-4 py-2 text-sm`}>
                Cobrar {fmt(sale.total_cents)}<Kbd>F4</Kbd>
              </button>
            </>
          )}
        </div>
      }
    >
      <div className="p-5 space-y-4">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusBadge status={sale.status} />
          {sale.payment_method && <PayBadge method={sale.payment_method} />}
          {sale.price_list_name && (
            <span className="text-xs px-2 py-0.5 rounded bg-[#3A2E12] text-[#E0A030]">{sale.price_list_name}</span>
          )}
          {sale.register_name && <span className="text-xs text-[#666]">{sale.register_name}</span>}
          {sale.user_name && <span className="text-xs text-[#666]">· {sale.user_name}</span>}
        </div>

        {isPedido && (
          <div className="rounded border border-[#2A2A2A] bg-[#181818] p-3 text-sm space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[#1A2A3A] text-[#42A5F5]">
                {sale.order_type === 'domicilio' ? 'A domicilio' : 'Para recoger'}
              </span>
              {sale.deliver_at && <span className="text-white font-medium">{fmtDeliver(sale.deliver_at)}</span>}
              {sale.prep_status && (
                <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                  sale.prep_status === 'listo' ? 'bg-[#1A3A2A] text-[#4CAF50]' : 'bg-[#3A2E12] text-[#E0A030]'
                }`}>
                  {sale.prep_status === 'listo'
                    ? `Listo ${fmtTime(sale.ready_at)}${sale.ready_by_name ? ` · ${sale.ready_by_name}` : ''}`
                    : 'Por preparar'}
                </span>
              )}
            </div>
            <p className="text-white">{sale.contact_name}{sale.contact_phone ? ` · ${sale.contact_phone}` : ''}</p>
            {sale.contact_address && <p className="text-[#AAA]">{sale.contact_address}</p>}
            {(sale.prepared_by_name || sale.comanda_printed_at) && (
              <p className="text-xs text-[#666]">
                {sale.prepared_by_name ? `Tomó ${sale.prepared_by_name}${sale.station_name ? ` en ${sale.station_name}` : ''}` : ''}
                {sale.comanda_printed_at ? ` · comanda impresa ${fmtTime(sale.comanda_printed_at)}` : ''}
              </p>
            )}
          </div>
        )}
        {error && <ErrorText>{error}</ErrorText>}

        {(sale.reference || sale.customer_name || sale.notes) && (
          <dl className="grid grid-cols-[90px_1fr] gap-y-1 text-sm">
            {sale.reference && <><dt className="text-[#666]">Referencia</dt><dd className="text-white">{sale.reference}</dd></>}
            {sale.customer_name && <><dt className="text-[#666]">Cliente</dt><dd className="text-white">{sale.customer_name}</dd></>}
            {sale.notes && <><dt className="text-[#666]">Notas</dt><dd className="text-[#CCC]">{sale.notes}</dd></>}
          </dl>
        )}

        {sale.status === 'cancelled' && (
          <p className="text-sm bg-[#3A1A1A] text-[#E5533D] rounded px-3 py-2">
            Cancelada {fmtDateTime(sale.cancelled_at)} — {sale.cancel_reason}
          </p>
        )}
        {sale.status === 'pending' && !session && (
          <p className="text-sm bg-[#3A2E12] text-[#E0A030] rounded px-3 py-2">
            Para cobrar esta orden abre una caja en la pantalla Caja.
          </p>
        )}

        <div className="rounded border border-[#2A2A2A] overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[#555] text-xs uppercase tracking-wider border-b border-[#2A2A2A] bg-[#181818]">
                <th className="text-left px-3 py-2 font-medium">Corte</th>
                <th className="text-right px-3 py-2 font-medium">Cantidad</th>
                <th className="text-right px-3 py-2 font-medium">Precio</th>
                <th className="text-right px-3 py-2 font-medium">Importe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222]">
              {sale.items.map(i => (
                <tr key={i.id}>
                  <td className="px-3 py-2 text-white">{i.product_name}</td>
                  <td className="px-3 py-2 text-right font-mono text-[#888]">{fmtQty(i.quantity, i.unit)}</td>
                  <td className="px-3 py-2 text-right font-mono text-[#888]">{fmt(i.unit_price_cents)}</td>
                  <td className="px-3 py-2 text-right font-mono text-white">{fmt(i.subtotal_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-white font-bold text-lg">
            <span>Total</span><span className="font-mono">{fmt(sale.total_cents)}</span>
          </div>
          {sale.payment_method === 'efectivo' && (
            <>
              <div className="flex justify-between text-[#888]"><span>Recibido</span><span className="font-mono">{fmt(sale.paid_cents)}</span></div>
              <div className="flex justify-between text-[#888]"><span>Cambio</span><span className="font-mono">{fmt(sale.change_cents)}</span></div>
            </>
          )}
          {sale.payment_method === 'credito' && (
            <>
              {sale.paid_cents > 0 && <div className="flex justify-between text-[#888]"><span>Anticipo</span><span className="font-mono">{fmt(sale.paid_cents)}</span></div>}
              <div className="flex justify-between text-[#E0A030]"><span>A crédito</span><span className="font-mono">{fmt(owed)}</span></div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
