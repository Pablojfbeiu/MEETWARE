// Tickets en HTML para impresora térmica (58 / 80 mm). El mismo HTML se usa
// para la vista previa en pantalla (iframe sandbox) y para imprimir.
import { fmt, fmtQty, fmtDeliver, PAY_LABELS } from './format'

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const fmtStamp = (str) => {
  if (!str) return ''
  const d = new Date(String(str).replace(' ', 'T'))
  return d.toLocaleString('es-MX', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

const row = (left, right = '', cls = '') =>
  `<tr class="${cls}"><td>${left}</td><td class="r">${right}</td></tr>`

function page(body, settings = {}) {
  const width = settings.ticket_width === '80' ? 80 : 58
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${width}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 3mm; width: ${width}mm; font-family: 'Courier New', monospace;
           font-size: ${width === 80 ? 12 : 10.5}px; line-height: 1.35; color: #000; background: #fff; }
    h1 { font-size: 1.35em; margin: 0; text-align: center; }
    .c { text-align: center; }
    .r { text-align: right; white-space: nowrap; }
    .b { font-weight: bold; }
    .big td { font-size: 1.25em; font-weight: bold; }
    .muted { color: #333; }
    hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; }
    td { vertical-align: top; padding: 0; }
    .item td { padding-top: 2px; }
    .sub td { padding-left: 6px; }
    .stamp { border: 2px solid #000; text-align: center; font-weight: bold; padding: 3px; margin: 4px 0; }
    .sign { margin-top: 22px; border-top: 1px solid #000; text-align: center; font-size: .9em; }
  </style></head><body>${body}</body></html>`
}

function header(settings, title) {
  return `
    <h1>${esc(settings.business_name || 'Mi Carnicería')}</h1>
    ${settings.business_address ? `<div class="c muted">${esc(settings.business_address)}</div>` : ''}
    ${settings.business_phone ? `<div class="c muted">Tel. ${esc(settings.business_phone)}</div>` : ''}
    ${title ? `<hr><div class="c b">${esc(title)}</div>` : ''}
    <hr>`
}

export function saleTicketHtml(sale, settings = {}) {
  const items = (sale.items || []).map(i => `
    ${row(esc(i.product_name), '', 'item')}
    ${row(`${esc(fmtQty(i.quantity, i.unit))} × ${fmt(i.unit_price_cents)}`, fmt(i.subtotal_cents), 'sub')}
  `).join('')

  const owed = sale.payment_method === 'credito' ? sale.total_cents - sale.paid_cents : 0
  let payment = ''
  if (sale.status === 'completed') {
    payment += row('Forma de pago', esc(PAY_LABELS[sale.payment_method] || sale.payment_method))
    if (sale.payment_method === 'efectivo') {
      payment += row('Recibido', fmt(sale.paid_cents)) + row('Cambio', fmt(sale.change_cents), 'b')
    }
    if (sale.payment_method === 'credito') {
      if (sale.paid_cents > 0) payment += row('Anticipo', fmt(sale.paid_cents))
      payment += row('A crédito', fmt(owed), 'b')
    }
  }

  const stamp =
    sale.status === 'cancelled' ? `<div class="stamp">CANCELADA</div>
      ${sale.cancel_reason ? `<div>Motivo: ${esc(sale.cancel_reason)}</div>` : ''}`
    : sale.status === 'pending' ? '<div class="stamp">ORDEN PENDIENTE DE PAGO</div>'
    : ''

  return page(`
    ${header(settings, sale.status === 'pending' ? 'ORDEN DE VENTA' : null)}
    <table>
      ${row('Folio', `<span class="b">${esc(sale.folio)}</span>`)}
      ${row('Fecha', fmtStamp(sale.completed_at || sale.created_at))}
      ${sale.register_name ? row('Caja', esc(sale.register_name)) : ''}
      ${sale.user_name ? row('Atendió', esc(sale.user_name)) : ''}
      ${sale.customer_name ? row('Cliente', esc(sale.customer_name)) : ''}
      ${sale.reference ? row('Referencia', esc(sale.reference)) : ''}
      ${sale.price_list_name ? row('Precio', esc(sale.price_list_name)) : ''}
      ${sale.order_type && sale.order_type !== 'mostrador' ? row('Pedido', sale.order_type === 'domicilio' ? 'A domicilio' : 'Para recoger') : ''}
      ${sale.contact_name ? row('Para', esc(sale.contact_name)) : ''}
      ${sale.contact_phone ? row('Tel.', esc(sale.contact_phone)) : ''}
      ${sale.contact_address ? row('Dirección', esc(sale.contact_address)) : ''}
      ${sale.deliver_at ? row('Entrega', esc(fmtDeliver(sale.deliver_at))) : ''}
      ${sale.prepared_by_name ? row(sale.order_type && sale.order_type !== 'mostrador' ? 'Tomó' : 'Despachó', esc(sale.prepared_by_name)) : ''}
      ${sale.ready_by_name ? row('Preparó', esc(sale.ready_by_name)) : ''}
    </table>
    <hr>
    <table>${items}</table>
    <hr>
    <table>
      ${row('TOTAL', fmt(sale.total_cents), 'big')}
      ${payment}
    </table>
    ${stamp}
    ${sale.notes ? `<hr><div>Nota: ${esc(sale.notes)}</div>` : ''}
    <hr>
    <div class="c">${esc(settings.ticket_footer || '¡Gracias por su compra!')}</div>
  `, settings)
}

const METHODS = ['efectivo', 'transferencia', 'tarjeta', 'credito']

export function closingTicketHtml(session, settings = {}) {
  const s = session.summary || {}
  const decl = s.declared || {}
  const exp = s.expected || {}
  const diff = s.difference || {}
  const total = s.difference_total ?? 0
  const verdict = total === 0 ? 'CAJA CUADRADA'
    : total < 0 ? `FALTANTE ${fmt(-total)}`
    : `SOBRANTE ${fmt(total)}`
  const sign = (c) => (c > 0 ? '+' : '') + fmt(c)

  const abonos = s.customer_payments || {}
  const abonosTotal = (abonos.efectivo || 0) + (abonos.tarjeta || 0) + (abonos.transferencia || 0)

  return page(`
    ${header(settings, 'CIERRE DE CAJA')}
    <table>
      ${row('Caja', `<span class="b">${esc(session.register_name)}</span>`)}
      ${row('Cajero', esc(session.user_name))}
      ${row('Apertura', fmtStamp(session.opened_at))}
      ${row('Cierre', fmtStamp(session.closed_at))}
    </table>
    <hr>
    <table>${row('Fondo inicial', fmt(s.opening_cents), 'b')}</table>
    <hr>
    <div class="b">FONDO FINAL DECLARADO</div>
    <table>
      ${METHODS.map(m => row(PAY_LABELS[m], fmt(decl[m]))).join('')}
      ${row('Total declarado', fmt(s.declared_total), 'b')}
    </table>
    <hr>
    <div class="b">VENTAS DEL TURNO</div>
    <table>
      ${METHODS.map(m => row(PAY_LABELS[m], fmt(s.sales_by_method?.[m]))).join('')}
      ${row('Total de ventas', fmt(s.total_sales_cents), 'big')}
      ${row('Tickets generados', s.tickets_count ?? 0, 'b')}
      ${s.cancelled_count ? row('Cancelados', s.cancelled_count) : ''}
      ${s.credit_down_payments_cents ? row('Anticipos en crédito', fmt(s.credit_down_payments_cents)) : ''}
      ${abonosTotal ? row('Abonos de clientes', fmt(abonosTotal)) : ''}
    </table>
    <hr>
    <div class="b">ESPERADO vs DECLARADO</div>
    <table>
      ${METHODS.map(m => `
        ${row(PAY_LABELS[m], '', 'item')}
        ${row(`esp. ${fmt(exp[m])}`, diff[m] ? sign(diff[m]) : 'ok', 'sub')}
      `).join('')}
      ${row('Total esperado', fmt(s.expected_total), 'b')}
    </table>
    <div class="stamp">${verdict}</div>
    ${session.notes ? `<div>Notas: ${esc(session.notes)}</div>` : ''}
    ${s.pending_count ? `<div class="muted">Órdenes pendientes sin cobrar: ${s.pending_count}</div>` : ''}
    <div class="sign">Firma cajero</div>
    <div class="sign">Firma encargado</div>
  `, settings)
}
