const { BrowserWindow } = require('electron')

/**
 * Imprime un ticket HTML en una ventana oculta.
 * Con impresora configurada imprime directo (silent); sin ella abre el diálogo del sistema
 * (ahí se puede elegir "Microsoft Print to PDF").
 */
async function printHtml(html, { deviceName = '' } = {}) {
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
