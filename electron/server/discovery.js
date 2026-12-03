/**
 * Buscar la computadora principal en la red local sin escribir su dirección.
 * La terminal manda un aviso UDP a toda la red ("¿hay un Meetware?") y cada principal contesta
 * con su nombre, su identificador y el puerto de su servidor. Funciona en Windows 7 (dgram de Node).
 */
const dgram = require('dgram')
const os = require('os')

const DISCOVERY_PORT = 4501
const ASK = 'MEETWARE?1'

// Direcciones de difusión de cada red de esta computadora (ej. 192.168.1.255), más la general.
function broadcastAddresses() {
  const out = new Set(['255.255.255.255'])
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || !a.netmask) continue
      const ip = a.address.split('.').map(Number)
      const mask = a.netmask.split('.').map(Number)
      out.add(ip.map((b, i) => (b | (~mask[i] & 255))).join('.'))
    }
  }
  return [...out]
}

// En la principal: contesta a quien pregunte. info() → { id, name, port }.
function createResponder({ info, port = DISCOVERY_PORT }) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  socket.on('message', (msg, rinfo) => {
    if (msg.toString() !== ASK) return
    let reply
    try { reply = Buffer.from(JSON.stringify({ meetware: 1, ...info() })) } catch { return }
    socket.send(reply, rinfo.port, rinfo.address)
  })
  socket.on('error', () => {}) // sin red o puerto ocupado: las terminales escriben la dirección a mano
  return {
    start: () => new Promise((resolve) => {
      socket.once('error', (err) => resolve(err))
      socket.bind(port, () => resolve(null))
    }),
    close: () => new Promise(resolve => { try { socket.close(resolve) } catch { resolve() } }),
  }
}

// En la terminal: pregunta y junta las respuestas durante `timeout` ms.
function discover({ timeout = 1500, port = DISCOVERY_PORT, targets = broadcastAddresses() } = {}) {
  return new Promise((resolve) => {
    const found = new Map()
    const socket = dgram.createSocket('udp4')
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      try { socket.close() } catch {}
      resolve([...found.values()])
    }
    socket.on('error', done)
    socket.on('message', (msg, rinfo) => {
      try {
        const r = JSON.parse(msg.toString())
        if (r.meetware !== 1 || !r.id) return
        found.set(r.id, { id: String(r.id), name: String(r.name || 'Meetware'), host: rinfo.address, port: Number(r.port) })
      } catch {}
    })
    socket.bind(0, () => {
      socket.setBroadcast(true)
      for (const t of targets) socket.send(ASK, port, t, () => {})
      setTimeout(done, timeout)
    })
  })
}

module.exports = { createResponder, discover, broadcastAddresses, DISCOVERY_PORT }
