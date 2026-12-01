const { BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

/**
 * Imprime un ticket HTML en una ventana oculta.
 * Con impresora configurada imprime directo (silent); sin ella abre el diálogo del sistema
 * (ahí se puede elegir "Microsoft Print to PDF").
 */
async function printHtml(html, { deviceName = '' } = {}) {
  if (process.env.MEETWARE_PRINT_DIR) { // solo pruebas: guarda el ticket en vez de imprimirlo
    const n = String(fs.readdirSync(process.env.MEETWARE_PRINT_DIR).length + 1).padStart(3, '0')
    fs.writeFileSync(path.join(process.env.MEETWARE_PRINT_DIR, `${n}__${deviceName || 'dialogo'}.html`), html)
    return { ok: true }
  }
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, contextIsolation: true, nodeIntegration: false },
  })

  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    return await new Promise((resolve, reject) => {
      win.webContents.print(
        {
          silent: !!deviceName,
          deviceName: deviceName || undefined,
          printBackground: true,
          margins: { marginType: 'none' },
        },
        (success, reason) => {
          if (success) resolve({ ok: true })
          else if (reason === 'cancelled') resolve({ ok: false, cancelled: true })
          else reject(new Error(`No se pudo imprimir: ${reason}`))
        }
      )
    })
  } finally {
    if (!win.isDestroyed()) win.close()
  }
}

async function getPrinters(win) {
  const contents = win.webContents
  const list = contents.getPrintersAsync ? await contents.getPrintersAsync() : contents.getPrinters()
  return list.map(p => ({ name: p.name, displayName: p.displayName || p.name, isDefault: !!p.isDefault }))
}

module.exports = { printHtml, getPrinters }
