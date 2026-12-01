const { getDB } = require('../db/database')

// Claves y estado del envío a sucursales (sync_*): solo los maneja branchSync.js.
// La pantalla nunca los recibe ni los puede pisar al guardar la configuración.
const PRIVATE = /^sync_/

function get() {
  const rows = getDB().prepare('SELECT key, value FROM settings').all()
  return Object.fromEntries(rows.map(r => [r.key, r.value]))
}

// Lo que ve el renderer: sin claves, con banderas de si esta caja envía o ve sucursales.
function publicGet() {
  const all = get()
  const out = Object.fromEntries(Object.entries(all).filter(([k]) => !PRIVATE.test(k)))
  out.sync_sends = all.sync_url && all.sync_branch_key ? '1' : '0'
  out.sync_views = all.sync_url && all.sync_admin_key ? '1' : '0'
  return out
}

function upsertAll(entries) {
  const db = getDB()
  const upsert = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, datetime('now', 'localtime'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `)
  db.transaction(() => {
    for (const [key, value] of entries) upsert.run(key, String(value ?? ''))
  })()
}

function save(data) {
  upsertAll(Object.entries(data || {}).filter(([k]) => !PRIVATE.test(k)))
  return publicGet()
}

function savePrivate(data) {
  const entries = Object.entries(data || {})
  if (entries.some(([k]) => !PRIVATE.test(k))) throw new Error('savePrivate solo guarda ajustes sync_*')
  upsertAll(entries)
}

module.exports = { get, publicGet, save, savePrivate }
