// Utilidades compartidas por los servicios.
const { getDB } = require('../db/database')

// La hora de pared sale de SQLite ('localtime' = reloj del sistema operativo), nunca de Date:
// Electron 22 trae tzdata 2022e, que todavía aplica horario de verano en México
// (abolido en octubre 2022) y adelanta una hora entre abril y octubre.
// Tampoco toISOString(): es UTC y cambia de día a las 18:00 en CDMX.
function localDate() {
  return getDB().prepare("SELECT date('now', 'localtime') AS d").get().d
}

function localDateTime(modifier = '+0 days') {
  return getDB().prepare("SELECT datetime('now', 'localtime', ?) AS t").get(modifier).t
}

// Pesos con 3 decimales (gramos) — evita arrastre de punto flotante en el stock.
const round3 = (n) => Math.round(Number(n) * 1000) / 1000

const PAYMENT_METHODS = ['efectivo', 'tarjeta', 'transferencia', 'credito']

module.exports = { localDate, localDateTime, round3, PAYMENT_METHODS }
