// Comanda de un pedido para el carnicero que lo prepara (y para la bolsa que sale a entregar).
// Sin precios: lo que importa es qué cortar, cuánto, para quién y para cuándo.

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const qty = (q, unit) => (unit === 'kg' ? `${Number(q).toFixed(3)} kg` : `${Number(q).toFixed(0)} pza`)

// '14:30' → '2:30 pm'
function hour12(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

// 'YYYY-MM-DD HH:MM' → 'Hoy 2:30 pm' / 'Mañana 9:00 am' / '07/11 1:00 pm'. Otro texto se deja igual.
function deliverLabel(value, { today, tomorrow } = {}) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(value || '')
  if (!m) return value || ''
  const day = m[1] === today ? 'Hoy' : m[1] === tomorrow ? 'Mañana' : `${m[1].slice(8, 10)}/${m[1].slice(5, 7)}`
  return `${day} ${hour12(m[2])}`
}

const TYPE = { domicilio: 'A DOMICILIO', recoger: 'PARA RECOGER', mostrador: 'MOSTRADOR' }

const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

// prices: ticket de la orden de venta para cobrarla (sale solo en la caja al mandarla una tabla).
function comandaHtml(sale, settings = {}, { today, tomorrow, printedAt, prices = false } = {}) {
  const width = settings.ticket_width === '80' ? 80 : 58
  const row = (l, r) => `<tr><td class="l">${l}</td><td>${r}</td></tr>`
  const items = (sale.items || []).map(i =>
    `<tr class="item"><td class="q">${esc(qty(i.quantity, i.unit))}</td><td>${esc(i.product_name)}${prices ? `<div class="p">${money(i.unit_price_cents)} = ${money(i.subtotal_cents)}</div>` : ''}</td></tr>`).join('')
  const when = deliverLabel(sale.deliver_at, { today, tomorrow })
  const paid = sale.status === 'completed'

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${width}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 3mm; width: ${width}mm; font-family: 'Courier New', monospace;
           font-size: ${width === 80 ? 12 : 10.5}px; line-height: 1.35; color: #000; background: #fff; }
    .c { text-align: center; }
    .b { font-weight: bold; }
    .folio { font-size: 3.2em; font-weight: bold; text-align: center; line-height: 1; margin: 2px 0; }
    .tipo { background: #000; color: #fff; text-align: center; font-weight: bold; font-size: 1.3em; padding: 3px; margin: 4px 0; }
    .when { text-align: center; font-weight: bold; font-size: 1.35em; margin: 4px 0; }
    hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    table { width: 100%; border-collapse: collapse; }
    td { vertical-align: top; padding: 0; }
    td.l { white-space: nowrap; padding-right: 6px; }
    .item td { padding: 3px 0; font-size: 1.2em; }
    .item td.q { font-weight: bold; white-space: nowrap; padding-right: 8px; }
    .p { font-size: .85em; text-align: right; white-space: nowrap; }
    .total { text-align: right; font-weight: bold; font-size: 1.5em; margin: 4px 0; }
    .notes { border: 2px solid #000; padding: 3px; margin: 4px 0; font-weight: bold; }
    .pay { border: 2px solid #000; text-align: center; font-weight: bold; padding: 2px; margin: 4px 0; }
  </style></head><body>
    <div class="c b">${esc(settings.business_name || 'Mi Carnicería')}</div>
    <div class="c">${prices ? 'ORDEN DE VENTA' : 'COMANDA'}</div>
    <div class="folio">${esc(String(sale.folio).slice(-3))}</div>
    <div class="c">${esc(sale.folio)}</div>
    <div class="tipo">${TYPE[sale.order_type] || ''}</div>
    ${when ? `<div class="when">Entregar: ${esc(when)}</div>` : ''}
    <table>
      ${sale.contact_name ? row('Cliente', `<span class="b">${esc(sale.contact_name)}</span>`) : ''}
      ${sale.contact_phone ? row('Tel.', esc(sale.contact_phone)) : ''}
      ${sale.contact_address ? row('Dirección', esc(sale.contact_address)) : ''}
      ${prices && sale.reference ? row('Seña', `<span class="b">${esc(sale.reference)}</span>`) : ''}
    </table>
    <hr>
    <table>${items}</table>
    <hr>
    ${prices ? `<div class="total">TOTAL ${money(sale.total_cents)}</div>` : ''}
    ${sale.notes ? `<div class="notes">${esc(sale.notes)}</div>` : ''}
    <div class="pay">${paid ? 'PAGADO' : 'POR COBRAR'}</div>
    <table>
      ${sale.prepared_by_name ? row(sale.order_type === 'mostrador' ? 'Despachó' : 'Tomó', esc(sale.prepared_by_name)) : ''}
      ${sale.register_name ? row('Caja', esc(sale.register_name)) : ''}
      ${printedAt ? row('Impresa', esc(String(printedAt).slice(0, 16))) : ''}
    </table>
  </body></html>`
}

module.exports = { comandaHtml, deliverLabel }
